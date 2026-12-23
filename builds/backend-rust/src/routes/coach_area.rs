use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, Path, State},
    http::HeaderMap,
    Json,
};
use serde_json::{json, Value};

use crate::{
    agent,
    app::AppState,
    auth,
    coaching_domain::{coach_on_vacation, coach_profile_complete, request_steam_linked},
    error::{AppError, AppResult},
    routes::{
        coach_stats::{self, CoachNumbers},
        coaching::session_coachee,
        platform::{
            coach_actor, goals_with_milestones, thread_url, upsert_coachee, CoachActor,
            COMMUNITY_GUILD_ID,
        },
    },
    rows,
};

macro_rules! session_request {
    () => {
        "LEFT JOIN LATERAL (SELECT rq.* FROM coaching.requests rq \
          WHERE rq.request_uid = s.request_uid \
             OR (s.bot_request_id IS NOT NULL AND rq.bot_request_id = s.bot_request_id) \
          ORDER BY CASE WHEN rq.request_uid = s.request_uid THEN 0 ELSE 1 END \
          LIMIT 1) r ON TRUE"
    };
}

macro_rules! coaching_columns {
    () => {
        "s.id AS session_id, COALESCE(co.id, s.coachee_id) AS coachee_id, \
         COALESCE(co.display_name, co.discord_username, r.discord_username) AS player_display, \
         s.status, s.started_at, s.completed_at, s.created_at, \
         EXISTS (SELECT 1 FROM coaching.session_notes n \
                 WHERE n.session_id = s.id AND n.visibility = 'shared_with_user') AS has_takeaways, \
         COALESCE(CASE WHEN r.thread_id ~ '^[0-9]+$' THEN r.thread_id END, \
                  s.discord_thread_id::text) AS thread_id"
    };
}

const COACHINGS_SQL: &str = concat!(
    "SELECT ",
    coaching_columns!(),
    " FROM coaching.sessions s ",
    session_request!(),
    " ",
    session_coachee!(),
    " WHERE ($1::text[] IS NULL OR s.coach_id = ANY($1)) \
      ORDER BY COALESCE(s.started_at, s.created_at) DESC NULLS LAST, s.id"
);

const COACHING_DETAIL_SQL: &str = concat!(
    "SELECT ",
    coaching_columns!(),
    ", s.coach_id, co.rank AS player_rank, r.bot_request_id, r.hero, r.rank, r.experience_key, \
       to_jsonb(r.time_keys) AS time_keys, r.current_problems, r.discord_user_id AS request_player, \
       s.discord_user_id AS session_player, s.discord_username AS session_username, ",
    request_steam_linked!(),
    " AS steam_linked FROM coaching.sessions s ",
    session_request!(),
    " ",
    session_coachee!(),
    " WHERE s.id = $2 AND ($1::text[] IS NULL OR s.coach_id = ANY($1))"
);

const ANFRAGEN_SQL: &str = concat!(
    "SELECT r.bot_request_id, r.created_at, r.hero, r.rank, r.experience_key, \
            to_jsonb(r.time_keys) AS time_keys, r.current_problems, \
            (SELECT COALESCE(w.display_name, w.discord_username) FROM coaching.coaches w \
             WHERE w.id = r.preferred_coach_id OR w.discord_user_id::text = r.preferred_coach_id \
             LIMIT 1) AS wish_coach_display, ",
    request_steam_linked!(),
    " AS steam_linked, \
            COALESCE((SELECT jsonb_agg(COALESCE(nc.display_name, nc.discord_username) \
                                       ORDER BY o.created_at, nc.id) \
                      FROM coaching.request_opt_outs o \
                      JOIN coaching.coaches nc ON nc.discord_user_id = o.coach_discord_id \
                      WHERE o.bot_request_id = r.bot_request_id), '[]'::jsonb) AS no_time, \
            r.card_channel_id, r.card_message_id \
     FROM coaching.requests r \
     WHERE r.status = 'analyzed' \
     ORDER BY r.created_at ASC NULLS LAST, r.request_uid"
);

const COACH_STATE_SQL: &str = concat!(
    "SELECT c.id, COALESCE(c.display_name, c.discord_username) AS display_name, c.status, \
            c.vacation_from, c.vacation_until, ",
    coach_profile_complete!(),
    " AS profile_complete, ",
    coach_on_vacation!(),
    " AS on_vacation FROM coaching.coaches c"
);

pub async fn coach_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let Some(coach_id) = actor.coach_id.as_deref() else {
        return Ok(Json(summary_json(
            CoachNumbers::default(),
            0,
            None,
            actor.can_author(),
        )));
    };
    let numbers = coach_stats::coach_numbers(&state, Some(coach_id))
        .await?
        .remove(coach_id)
        .unwrap_or_default();
    let active = active_coachings(&state, &actor.own_ids).await?;
    let coach = sqlx::query(&format!("{COACH_STATE_SQL} WHERE c.id = $1"))
        .bind(coach_id)
        .fetch_optional(&state.pool)
        .await?;
    Ok(Json(summary_json(
        numbers,
        active,
        coach.as_ref(),
        actor.can_author(),
    )))
}

fn summary_json(
    numbers: CoachNumbers,
    active: i64,
    coach: Option<&rows::DbRow>,
    can_author: bool,
) -> Value {
    let mut out = numbers.to_json();
    out["active_coachings"] = json!(active);
    out["can_author"] = json!(can_author);
    out["profile_complete"] = json!(coach
        .and_then(|row| rows::bool(row, "profile_complete"))
        .unwrap_or(false));
    out["on_vacation"] = json!(coach
        .and_then(|row| rows::bool(row, "on_vacation"))
        .unwrap_or(false));
    out
}

async fn active_coachings(state: &AppState, own_ids: &[String]) -> AppResult<i64> {
    Ok(sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM coaching.sessions s \
         WHERE s.coach_id = ANY($1) AND s.status IN ('active', 'waiting_survey')",
    )
    .bind(own_ids)
    .fetch_one(&state.pool)
    .await?)
}

pub async fn coach_coachings(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let rows = sqlx::query(COACHINGS_SQL)
        .bind(actor.visible_ids())
        .fetch_all(&state.pool)
        .await?;
    Ok(Json(Value::Array(
        rows.iter().map(coaching_from_row).collect(),
    )))
}

fn coaching_from_row(row: &rows::DbRow) -> Value {
    json!({
        "session_id": rows::value_from_row(row, "session_id"),
        "coachee_id": rows::value_from_row(row, "coachee_id"),
        "player_display": rows::value_from_row(row, "player_display"),
        "status": rows::value_from_row(row, "status"),
        "started_at": rows::value_from_row(row, "started_at"),
        "completed_at": rows::value_from_row(row, "completed_at"),
        "created_at": rows::value_from_row(row, "created_at"),
        "has_takeaways": rows::bool(row, "has_takeaways").unwrap_or(false),
        "thread_url": thread_url(rows::i64(row, "thread_id")),
    })
}

pub async fn coach_coaching_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(session_id): Path<String>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let row = sqlx::query(COACHING_DETAIL_SQL)
        .bind(actor.visible_ids())
        .bind(&session_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Coaching nicht gefunden"))?;
    let coachee_id = session_coachee_id(&state, &row).await?;
    let takeaways = takeaways(&state, &actor, &session_id).await?;
    let (goals, protocols, focus) = match coachee_id.as_deref() {
        Some(id) => (
            goals_with_milestones(&state, id, actor.visible_ids()).await?,
            protocols(&state, &actor, id).await?,
            current_focus(&state, id).await?,
        ),
        None => (Vec::new(), Vec::new(), None),
    };
    let mut player = json!({
        "coachee_id": coachee_id,
        "display_name": rows::value_from_row(&row, "player_display"),
        "rank": rows::value_from_row(&row, "player_rank"),
        "current_focus": focus,
    });
    if coachee_id.is_none() && rows::i64(&row, "session_player").is_some() {
        player["profile_missing"] = json!(true);
    }
    Ok(Json(json!({
        "session": coaching_from_row(&row),
        "player": player,
        "request": detail_request(&row),
        "takeaways": takeaways,
        "goals": goals,
        "protocols": protocols,
        "thread_url": thread_url(rows::i64(&row, "thread_id")),
    })))
}

async fn session_coachee_id(state: &AppState, row: &rows::DbRow) -> AppResult<Option<String>> {
    if let Some(id) = rows::string(row, "coachee_id") {
        return Ok(Some(id));
    }
    let Some(discord_user_id) = rows::i64(row, "session_player") else {
        return Ok(None);
    };
    if agent::is_agent() {
        return Ok(None);
    }
    let username = rows::string(row, "session_username");
    Ok(Some(
        upsert_coachee(state, discord_user_id, username.as_deref(), false).await?,
    ))
}

fn detail_request(row: &rows::DbRow) -> Value {
    if rows::i64(row, "bot_request_id").is_none() && rows::i64(row, "request_player").is_none() {
        return Value::Null;
    }
    json!({
        "bot_request_id": rows::value_from_row(row, "bot_request_id"),
        "hero": rows::value_from_row(row, "hero"),
        "rank": rows::value_from_row(row, "rank"),
        "experience_key": rows::value_from_row(row, "experience_key"),
        "time_keys": rows::json_or(row, &["time_keys"], json!([])),
        "current_problems": rows::value_from_row(row, "current_problems"),
        "steam_linked": rows::bool(row, "steam_linked").unwrap_or(false),
    })
}

async fn takeaways(
    state: &AppState,
    actor: &CoachActor,
    session_id: &str,
) -> AppResult<Vec<Value>> {
    let notes = sqlx::query(
        "SELECT * FROM coaching.session_notes \
         WHERE session_id = $1 AND visibility = 'shared_with_user' \
         ORDER BY created_at DESC NULLS LAST, id",
    )
    .bind(session_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(notes
        .iter()
        .map(|note| takeaway_json(actor, note))
        .collect())
}

async fn protocols(
    state: &AppState,
    actor: &CoachActor,
    coachee_id: &str,
) -> AppResult<Vec<Value>> {
    let notes = sqlx::query(
        "SELECT n.id, n.session_id, n.content, n.created_at, \
                (SELECT COALESCE(c.display_name, c.discord_username) FROM coaching.coaches c \
                 WHERE c.id = n.coach_id OR c.discord_user_id::text = n.coach_id \
                 ORDER BY CASE WHEN c.id = n.coach_id THEN 0 ELSE 1 END LIMIT 1) AS coach_display \
         FROM coaching.session_notes n \
         WHERE n.coachee_id = $1 AND n.visibility IS DISTINCT FROM 'shared_with_user' \
           AND ($2::text[] IS NULL OR n.coach_id = ANY($2)) \
         ORDER BY n.created_at DESC NULLS LAST, n.id",
    )
    .bind(coachee_id)
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    Ok(notes.iter().map(rows::row_json).collect())
}

async fn current_focus(state: &AppState, coachee_id: &str) -> AppResult<Option<String>> {
    Ok(sqlx::query_scalar::<_, Option<String>>(
        "SELECT current_focus FROM coaching.coachees WHERE id = $1",
    )
    .bind(coachee_id)
    .fetch_optional(&state.pool)
    .await?
    .flatten())
}

fn takeaway_json(actor: &CoachActor, note: &rows::DbRow) -> Value {
    let mut out = rows::row_json(note);
    out["is_own"] = json!(actor.may_touch(rows::string(note, "coach_id").as_deref()));
    out
}

pub async fn coach_anfragen(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    coach_actor(&state, &headers, peer).await?;
    let rows = sqlx::query(ANFRAGEN_SQL).fetch_all(&state.pool).await?;
    Ok(Json(Value::Array(
        rows.iter().map(anfrage_from_row).collect(),
    )))
}

fn anfrage_from_row(row: &rows::DbRow) -> Value {
    json!({
        "bot_request_id": rows::value_from_row(row, "bot_request_id"),
        "created_at": rows::value_from_row(row, "created_at"),
        "hero": rows::value_from_row(row, "hero"),
        "rank": rows::value_from_row(row, "rank"),
        "experience_key": rows::value_from_row(row, "experience_key"),
        "time_keys": rows::json_or(row, &["time_keys"], json!([])),
        "current_problems": rows::value_from_row(row, "current_problems"),
        "wish_coach_display": rows::value_from_row(row, "wish_coach_display"),
        "steam_linked": rows::bool(row, "steam_linked").unwrap_or(false),
        "no_time": rows::json_or(row, &["no_time"], json!([])),
        "card_url": card_url(
            rows::string(row, "card_channel_id").as_deref(),
            rows::string(row, "card_message_id").as_deref(),
        ),
    })
}

fn discord_id(value: Option<&str>) -> Option<&str> {
    value.filter(|id| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit()))
}

fn card_url(channel_id: Option<&str>, message_id: Option<&str>) -> Value {
    match (discord_id(channel_id), discord_id(message_id)) {
        (Some(channel), Some(message)) => json!(format!(
            "https://discord.com/channels/{COMMUNITY_GUILD_ID}/{channel}/{message}"
        )),
        _ => Value::Null,
    }
}

pub async fn leitung(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    auth::require_owner_user(&state, &headers, Some(peer)).await?;
    let mut numbers = coach_stats::coach_numbers(&state, None).await?;
    let coaches = sqlx::query(&format!(
        "{COACH_STATE_SQL} ORDER BY lower(COALESCE(c.display_name, c.discord_username, c.id)), c.id"
    ))
    .fetch_all(&state.pool)
    .await?;
    let completions: i64 = numbers.values().map(|n| n.completions).sum();
    let with_takeaways: i64 = numbers.values().map(|n| n.completions_with_takeaways).sum();
    let mut heads = coach_stats::open_requests(&state).await?;
    heads["median_claim_hours"] = json!(coach_stats::median_claim_hours(&state).await?);
    heads["assignment_share"] = json!(coach_stats::assignment_share(&state).await?);
    heads["takeaway_share"] = json!(coach_stats::share(with_takeaways, completions));
    let rows: Vec<Value> = coaches
        .iter()
        .filter_map(|coach| {
            let id = rows::required_string(coach, "id");
            let counted = numbers.remove(&id);
            let active = rows::string(coach, "status").as_deref() == Some("active");
            (active || counted.is_some())
                .then(|| leitung_row(coach, id, counted.unwrap_or_default()))
        })
        .collect();
    Ok(Json(json!({ "heads": heads, "coaches": rows })))
}

fn leitung_row(coach: &rows::DbRow, coach_id: String, numbers: CoachNumbers) -> Value {
    let mut out = numbers.to_json();
    out["coach_id"] = json!(coach_id);
    out["display_name"] = rows::value_from_row(coach, "display_name");
    out["profile_complete"] = json!(rows::bool(coach, "profile_complete").unwrap_or(false));
    out["vacation_from"] = rows::value_from_row(coach, "vacation_from");
    out["vacation_until"] = rows::value_from_row(coach, "vacation_until");
    out
}
