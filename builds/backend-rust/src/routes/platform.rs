use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Postgres, QueryBuilder};

use crate::{
    agent,
    app::AppState,
    auth,
    coaching_domain::request_steam_linked,
    discord_broker,
    error::{AppError, AppResult},
    ids,
    routes::{
        coach_profile,
        coaching::{
            request_of_coach, require_bot_token, session_coachee, session_completed,
            session_of_coach, session_of_coachee, SESSION_FINISHED_STATUSES,
        },
    },
    rows,
};

#[derive(Deserialize)]
pub struct AppointmentQuery {
    scope: Option<String>,
}

pub async fn platform_sync(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    require_bot_token(&headers)?;
    let bot_request_id = optional_i32_body(&body, "bot_request_id")?;
    let website_request_id = body_string(&body, "website_request_id").map(str::to_string);
    validate_website_request_id(website_request_id.as_deref())?;
    let explicit_request_uid = body_string(&body, "request_uid").map(str::to_string);
    if bot_request_id.is_none() && website_request_id.is_none() && explicit_request_uid.is_none() {
        return Err(AppError::bad_request("Es fehlt eine Anfrage-ID."));
    }
    let discord_user_id = body
        .get("discord_user_id")
        .and_then(Value::as_i64)
        .ok_or_else(|| AppError::bad_request("Die Discord-ID fehlt."))?;
    let discord_username = body.get("discord_username").and_then(Value::as_str);
    let assigned_id = body
        .get("assigned_coach_discord_id")
        .and_then(Value::as_i64)
        .map(|id| id.to_string())
        .or_else(|| {
            body.get("assigned_coach_id")
                .and_then(Value::as_str)
                .map(str::to_string)
        });
    let status = body
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("analyzed");
    let reserved_until = optional_datetime_body(&body, "reserved_until")?;
    let coachee_id = upsert_coachee(&state, discord_user_id, discord_username, true).await?;
    let existing_request = find_request_by_references(
        &state,
        website_request_id.as_deref(),
        bot_request_id,
        explicit_request_uid.as_deref(),
    )
    .await?;
    let request_uid_for_insert = if website_request_id.is_none() && bot_request_id.is_none() {
        explicit_request_uid.as_deref()
    } else {
        None
    };
    let request_uid = existing_request
        .as_ref()
        .map(|row| rows::required_string(row, "request_uid"))
        .unwrap_or_else(|| {
            new_request_uid(
                website_request_id.as_deref(),
                bot_request_id,
                request_uid_for_insert,
            )
        });
    let stored_website_request_id = existing_request
        .as_ref()
        .and_then(|row| rows::string(row, "website_request_id"))
        .or_else(|| website_request_id.clone());
    let stored_bot_request_id = existing_request
        .as_ref()
        .and_then(|row| rows::i64(row, "bot_request_id"))
        .and_then(|value| i32::try_from(value).ok())
        .or(bot_request_id);
    let ai_insights = json_body_value_opt(&body, &["ai_insights_json", "ai_insights"]);

    if existing_request.is_some() {
        sqlx::query(
            "UPDATE coaching.requests \
             SET bot_request_id=COALESCE( \
                     bot_request_id, \
                     CASE WHEN $1 IS NOT NULL AND NOT EXISTS ( \
                         SELECT 1 FROM coaching.requests other \
                         WHERE other.bot_request_id=$1 \
                           AND other.request_uid<>coaching.requests.request_uid \
                     ) THEN $1 ELSE NULL END \
                 ), \
                 website_request_id=COALESCE( \
                     website_request_id, \
                     CASE WHEN $2 IS NOT NULL AND NOT EXISTS ( \
                         SELECT 1 FROM coaching.requests other \
                         WHERE other.website_request_id=$2 \
                           AND other.request_uid<>coaching.requests.request_uid \
                     ) THEN $2 ELSE NULL END \
                 ), \
                 discord_user_id=$3, discord_username=$4, rank=$5, subrank=$6, hero=$7, \
                 games_played=$8, hours_played=$9, availability=$10, current_problems=$11, \
                 ai_summary=$12, ai_insights_json=COALESCE($13, ai_insights_json), \
                 status=$14, assigned_coach_id=$15, assigned_coach_username=$16, \
                 reserved_until=$17, coachee_id=$18, updated_at=now() \
             WHERE request_uid=$19",
        )
        .bind(stored_bot_request_id)
        .bind(stored_website_request_id.as_deref())
        .bind(discord_user_id)
        .bind(discord_username)
        .bind(body.get("rank").and_then(Value::as_str).unwrap_or(""))
        .bind(body.get("subrank").and_then(Value::as_str).unwrap_or(""))
        .bind(body.get("hero").and_then(Value::as_str))
        .bind(body.get("games_played").and_then(Value::as_str))
        .bind(body.get("hours_played").and_then(Value::as_str))
        .bind(body.get("availability").and_then(Value::as_str))
        .bind(body.get("current_problems").and_then(Value::as_str))
        .bind(body.get("ai_summary").and_then(Value::as_str))
        .bind(ai_insights.clone())
        .bind(status)
        .bind(assigned_id.as_deref())
        .bind(body.get("assigned_coach_username").and_then(Value::as_str))
        .bind(reserved_until)
        .bind(&coachee_id)
        .bind(&request_uid)
        .execute(&state.pool)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, bot_request_id, website_request_id, discord_user_id, discord_username, \
              rank, subrank, hero, games_played, hours_played, availability, current_problems, \
              ai_summary, ai_insights_json, status, assigned_coach_id, assigned_coach_username, \
              reserved_until, coachee_id, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, \
                     $15, $16, $17, $18, $19, now(), now())",
        )
        .bind(&request_uid)
        .bind(stored_bot_request_id)
        .bind(stored_website_request_id.as_deref())
        .bind(discord_user_id)
        .bind(discord_username)
        .bind(body.get("rank").and_then(Value::as_str).unwrap_or(""))
        .bind(body.get("subrank").and_then(Value::as_str).unwrap_or(""))
        .bind(body.get("hero").and_then(Value::as_str))
        .bind(body.get("games_played").and_then(Value::as_str))
        .bind(body.get("hours_played").and_then(Value::as_str))
        .bind(body.get("availability").and_then(Value::as_str))
        .bind(body.get("current_problems").and_then(Value::as_str))
        .bind(body.get("ai_summary").and_then(Value::as_str))
        .bind(ai_insights)
        .bind(status)
        .bind(assigned_id.as_deref())
        .bind(body.get("assigned_coach_username").and_then(Value::as_str))
        .bind(reserved_until)
        .bind(&coachee_id)
        .execute(&state.pool)
        .await?;
    }

    let canonical_request = sqlx::query(
        "SELECT request_uid, website_request_id, bot_request_id \
         FROM coaching.requests \
         WHERE request_uid=$1",
    )
    .bind(&request_uid)
    .fetch_one(&state.pool)
    .await?;
    let stored_website_request_id = rows::string(&canonical_request, "website_request_id");
    let stored_bot_request_id =
        rows::i64(&canonical_request, "bot_request_id").and_then(|value| i32::try_from(value).ok());

    if let (Some(coach_discord_id), Some(session_status)) = (
        body.get("coach_discord_id").and_then(Value::as_i64),
        body.get("session_status").and_then(Value::as_str),
    ) {
        let coach_id = upsert_coach(
            &state,
            coach_discord_id,
            body.get("coach_username").and_then(Value::as_str),
        )
        .await?;
        let finished = SESSION_FINISHED_STATUSES.contains(&session_status);
        let bot_session_id = body.get("bot_session_id").and_then(Value::as_str);
        let existing = find_session_by_references(
            &state,
            stored_website_request_id.as_deref(),
            stored_bot_request_id,
            Some(&request_uid),
            bot_session_id,
            finished,
        )
        .await?;
        if let Some(row) = existing {
            sqlx::query(
                "UPDATE coaching.sessions \
                 SET request_uid=$1, bot_request_id=$2, website_request_id=$3, \
                     bot_session_id=COALESCE($4, bot_session_id), coach_id=$5, \
                     coachee_id=$6, discord_user_id=$7, discord_username=$8, status=$9, \
                     completed_at=CASE \
                         WHEN NOT $11 THEN completed_at \
                         WHEN status = ANY($12) THEN COALESCE(completed_at, now()) \
                         ELSE now() \
                     END \
                 WHERE id=$10 AND ($11 OR NOT COALESCE(status, '') = ANY($12))",
            )
            .bind(&request_uid)
            .bind(stored_bot_request_id)
            .bind(stored_website_request_id.as_deref())
            .bind(bot_session_id)
            .bind(&coach_id)
            .bind(&coachee_id)
            .bind(discord_user_id)
            .bind(discord_username)
            .bind(session_status)
            .bind(rows::required_string(&row, "id"))
            .bind(finished)
            .bind(&SESSION_FINISHED_STATUSES[..])
            .execute(&state.pool)
            .await?;
        } else {
            let completed = finished.then(Utc::now);
            sqlx::query(
                "INSERT INTO coaching.sessions \
                 (id, request_uid, bot_request_id, website_request_id, bot_session_id, coach_id, \
                  coachee_id, discord_user_id, discord_username, status, started_at, completed_at, created_at) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), $11, now())",
            )
                .bind(ids::id12())
                .bind(&request_uid)
                .bind(stored_bot_request_id)
                .bind(stored_website_request_id.as_deref())
                .bind(bot_session_id)
                .bind(&coach_id)
                .bind(&coachee_id)
                .bind(discord_user_id)
                .bind(discord_username)
                .bind(session_status)
                .bind(completed)
                .execute(&state.pool)
                .await?;
        }
    }

    Ok(Json(json!({ "ok": true, "coachee_id": coachee_id })))
}

pub async fn platform_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let coaches = sqlx::query(concat!(
        "SELECT c.id, c.display_name, c.discord_username, \
                COUNT(*) FILTER (WHERE s.status='active') AS active, \
                COUNT(*) FILTER (WHERE ",
        session_completed!(),
        ") AS completed, \
                COUNT(s.id) AS total \
         FROM coaching.coaches c \
         LEFT JOIN coaching.sessions s ON ",
        session_of_coach!(),
        " WHERE c.status='active' AND ($1::text[] IS NULL OR c.id = ANY($1)) \
         GROUP BY c.id \
         ORDER BY total DESC, c.display_name",
    ))
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    let recent = sqlx::query(concat!(
        "SELECT s.id, s.status, s.started_at, s.completed_at, s.discord_username, \
                co.id AS coachee_id, co.display_name AS coachee_display, \
                c.display_name AS coach_display \
         FROM coaching.sessions s \
         LEFT JOIN coaching.coaches c ON ",
        session_of_coach!(),
        " ",
        session_coachee!(),
        " WHERE ($1::text[] IS NULL OR s.coach_id = ANY($1)) \
         ORDER BY COALESCE(s.started_at, s.created_at) DESC NULLS LAST, s.id \
         LIMIT 40",
    ))
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(json!({
        "coaches": coaches.iter().map(rows::row_json).collect::<Vec<_>>(),
        "recent_sessions": recent.iter().map(rows::row_json).collect::<Vec<_>>(),
    })))
}

pub async fn platform_queue(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let user = auth::require_coach_user(&state, &headers, Some(peer)).await?;
    let queue = sqlx::query(concat!(
        "SELECT COALESCE(r.website_request_id, r.bot_request_id::text, r.request_uid) AS id, r.*, \
                mine.reserved_for_me \
         FROM coaching.requests r \
         CROSS JOIN LATERAL (SELECT (COALESCE(r.assigned_coach_id = $1, FALSE) OR EXISTS ( \
             SELECT 1 FROM coaching.coaches c \
             WHERE c.discord_user_id::text = $1 AND ",
        request_of_coach!(),
        ")) AS reserved_for_me) mine \
         WHERE r.status='analyzed' \
           AND (r.assigned_coach_id IS NULL OR mine.reserved_for_me) \
         ORDER BY r.created_at DESC NULLS LAST \
         LIMIT 50",
    ))
    .bind(&user.sub)
    .fetch_all(&state.pool)
    .await?;
    let now = Utc::now().timestamp();
    let mut requests = Vec::new();
    for row in &queue {
        let mut obj = rows::row_json(row).as_object().cloned().unwrap_or_default();
        let assigned = rows::string(row, "assigned_coach_id");
        let reserved_until = rows::i64(row, "reserved_until");
        obj.insert(
            "reserved_for_me".to_string(),
            json!(rows::bool(row, "reserved_for_me").unwrap_or(false)),
        );
        obj.insert(
            "is_open".to_string(),
            json!(assigned.is_none() || reserved_until.is_some_and(|v| v <= now)),
        );
        obj.insert("reserved_until".to_string(), json!(reserved_until));
        requests.push(Value::Object(obj));
    }
    Ok(Json(json!({ "requests": requests })))
}

pub async fn list_coachees(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let unsaved = session_players_without_profile(&state, actor.visible_ids()).await?;
    let rows = sqlx::query(concat!(
        "SELECT co.id, co.discord_username, co.display_name, co.rank, co.current_focus, \
                (SELECT COUNT(*) FROM coaching.goals g \
                 WHERE g.coachee_id=co.id AND g.status IN ('open','active') \
                   AND ($1::text[] IS NULL OR g.coach_id = ANY($1))) AS open_goals, \
                own.sessions \
         FROM coaching.coachees co \
         CROSS JOIN LATERAL ( \
             SELECT COUNT(*) AS sessions FROM coaching.sessions s \
             WHERE ",
        session_of_coachee!(),
        " AND ($1::text[] IS NULL OR s.coach_id = ANY($1))) own \
         WHERE $1::text[] IS NULL OR own.sessions > 0 \
         ORDER BY co.updated_at DESC NULLS LAST \
         LIMIT 200",
    ))
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    let coachees: Vec<Value> = unsaved
        .iter()
        .rev()
        .map(coachee_without_profile)
        .chain(rows.iter().map(rows::row_json))
        .take(200)
        .collect();
    Ok(Json(json!({ "coachees": coachees })))
}

fn coachee_without_profile(row: &rows::DbRow) -> Value {
    json!({
        "id": null,
        "discord_username": rows::value_from_row(row, "discord_username"),
        "display_name": rows::value_from_row(row, "discord_username"),
        "rank": null,
        "current_focus": null,
        "open_goals": 0,
        "sessions": rows::value_from_row(row, "sessions"),
        "profile_missing": true,
    })
}

pub async fn get_coachee(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(coachee_id): Path<String>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_coachee(&state, &actor, &coachee_id).await?;
    let coachee = sqlx::query("SELECT * FROM coaching.coachees WHERE id=$1")
        .bind(&coachee_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Coachee nicht gefunden"))?;
    let goals = goals_with_milestones(&state, &coachee_id, actor.visible_ids()).await?;
    let notes = sqlx::query(
        "SELECT * FROM coaching.session_notes \
             WHERE coachee_id=$1 AND ($2::text[] IS NULL OR coach_id = ANY($2)) \
             ORDER BY created_at DESC NULLS LAST",
    )
    .bind(&coachee_id)
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    let sessions = sqlx::query(concat!(
        "SELECT s.*, c.display_name AS coach_display \
         FROM coaching.coachees co \
         JOIN coaching.sessions s ON ",
        session_of_coachee!(),
        " LEFT JOIN coaching.coaches c ON ",
        session_of_coach!(),
        " WHERE co.id=$1 AND ($2::text[] IS NULL OR s.coach_id = ANY($2)) \
         ORDER BY COALESCE(s.started_at, s.created_at) DESC NULLS LAST, s.id",
    ))
    .bind(&coachee_id)
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    let appointments = sqlx::query(
        "SELECT a.id, a.scheduled_at, a.duration_minutes, a.title, a.note, a.status, \
                a.created_at, COALESCE(c.display_name, c.discord_username) AS coach_display \
         FROM coaching.appointments a \
         LEFT JOIN coaching.coaches c ON a.coach_id=c.id \
         WHERE a.coachee_id=$1 AND ($2::text[] IS NULL OR a.coach_id = ANY($2)) \
         ORDER BY a.scheduled_at DESC",
    )
    .bind(&coachee_id)
    .bind(actor.visible_ids())
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(json!({
        "profile": rows::row_json(&coachee),
        "goals": goals,
        "notes": notes.iter().map(rows::row_json).collect::<Vec<_>>(),
        "sessions": sessions.iter().map(rows::row_json).collect::<Vec<_>>(),
        "appointments": appointments.iter().map(rows::row_json).collect::<Vec<_>>(),
    })))
}

pub async fn update_coachee(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(coachee_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_coachee(&state, &actor, &coachee_id).await?;
    update_known_fields(
        &state,
        PlatformTable::Coachees,
        IdColumn::Id,
        UpdateId::Text(&coachee_id),
        &body,
        &[
            UpdateColumn::DisplayName,
            UpdateColumn::Rank,
            UpdateColumn::MainHeroesJson,
            UpdateColumn::CurrentFocus,
            UpdateColumn::Notes,
        ],
        true,
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn create_goal(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(coachee_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let author_coach_id = actor.author_coach_id()?;
    ensure_coachee(&state, &actor, &coachee_id).await?;
    let session_id = body_string(&body, "session_id");
    ensure_session_of_coachee(&state, &actor, &coachee_id, session_id).await?;
    let id = ids::id12();
    let target_date = optional_date_body(&body, "target_date")?;
    sqlx::query(
        "INSERT INTO coaching.goals \
         (id, coachee_id, coach_id, session_id, title, description, target_date, status, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', now(), now())",
    )
        .bind(&id)
        .bind(&coachee_id)
        .bind(author_coach_id)
        .bind(session_id)
        .bind(body.get("title").and_then(Value::as_str).unwrap_or_default())
        .bind(body.get("description").and_then(Value::as_str))
        .bind(target_date)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn update_goal(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(goal_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_goal(&state, &actor, &goal_id).await?;
    let mut values = Vec::new();
    for key in [
        ("title", UpdateColumn::Title),
        ("description", UpdateColumn::Description),
        ("status", UpdateColumn::Status),
        ("sort_order", UpdateColumn::SortOrder),
        ("target_date", UpdateColumn::TargetDate),
    ] {
        if let Some(value) = body.get(key.0).filter(|v| !v.is_null()) {
            values.push(UpdateAssignment::body(key.1, value.clone()));
        }
    }
    if values.is_empty() {
        return Ok(Json(json!({ "ok": true })));
    }
    if let Some(status) = body.get("status").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::completion_time(
            UpdateColumn::CompletedAt,
            CompletionState::GoalDone,
            status.as_str() == Some("done"),
        ));
    }
    values.push(UpdateAssignment::now(UpdateColumn::UpdatedAt));
    run_update(
        &state,
        PlatformTable::Goals,
        IdColumn::Id,
        UpdateId::Text(&goal_id),
        values,
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn delete_goal(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(goal_id): Path<String>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_goal(&state, &actor, &goal_id).await?;
    sqlx::query("DELETE FROM coaching.milestones WHERE goal_id=$1")
        .bind(&goal_id)
        .execute(&state.pool)
        .await?;
    sqlx::query("DELETE FROM coaching.goals WHERE id=$1")
        .bind(goal_id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn create_milestone(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(goal_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_goal(&state, &actor, &goal_id).await?;
    let id = ids::id12();
    sqlx::query(
        "INSERT INTO coaching.milestones \
         (id, goal_id, title, description, achieved, created_at) \
         VALUES ($1, $2, $3, $4, false, now())",
    )
    .bind(&id)
    .bind(goal_id)
    .bind(
        body.get("title")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    )
    .bind(body.get("description").and_then(Value::as_str))
    .execute(&state.pool)
    .await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn update_milestone(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(milestone_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_milestone(&state, &actor, &milestone_id).await?;
    let mut values = Vec::new();
    if let Some(value) = body.get("title").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(UpdateColumn::Title, value.clone()));
    }
    if let Some(value) = body.get("sort_order").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(
            UpdateColumn::SortOrder,
            value.clone(),
        ));
    }
    if let Some(achieved) = body.get("achieved").and_then(Value::as_bool) {
        values.push(UpdateAssignment::body(
            UpdateColumn::Achieved,
            json!(achieved),
        ));
        values.push(UpdateAssignment::completion_time(
            UpdateColumn::AchievedAt,
            CompletionState::MilestoneAchieved,
            achieved,
        ));
    }
    if values.is_empty() {
        return Ok(Json(json!({ "ok": true })));
    }
    run_update(
        &state,
        PlatformTable::Milestones,
        IdColumn::Id,
        UpdateId::Text(&milestone_id),
        values,
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn delete_milestone(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(milestone_id): Path<String>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_milestone(&state, &actor, &milestone_id).await?;
    sqlx::query("DELETE FROM coaching.milestones WHERE id=$1")
        .bind(milestone_id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn create_note(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(coachee_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let author_coach_id = actor.author_coach_id()?;
    ensure_coachee(&state, &actor, &coachee_id).await?;
    let session_id = body_string(&body, "session_id");
    let visibility = match requested_visibility(&body) {
        Some(SHARED_VISIBILITY) => SHARED_VISIBILITY,
        _ => "coach_only",
    };
    if visibility == SHARED_VISIBILITY {
        ensure_shared_note_session(&state, &actor, &coachee_id, session_id).await?;
    } else {
        ensure_session_of_coachee(&state, &actor, &coachee_id, session_id).await?;
    }
    let id = ids::id12();
    sqlx::query(
        "INSERT INTO coaching.session_notes \
         (id, session_id, coachee_id, coach_id, content, visibility, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, now(), now())",
    )
    .bind(&id)
    .bind(session_id)
    .bind(&coachee_id)
    .bind(author_coach_id)
    .bind(
        body.get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    )
    .bind(visibility)
    .execute(&state.pool)
    .await?;
    Ok(Json(json!({ "id": id })))
}

pub async fn update_note(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(note_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_note(&state, &actor, &note_id).await?;
    let stored = stored_note(&state, &note_id).await?;
    let mut values = Vec::new();
    if let Some(content) = body.get("content").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(
            UpdateColumn::Content,
            content.clone(),
        ));
    }
    if let Some(next) = requested_visibility(&body) {
        stored.check_visibility_change(next)?;
        values.push(UpdateAssignment::body(
            UpdateColumn::Visibility,
            json!(next),
        ));
    }
    if values.is_empty() {
        return Ok(Json(json!({ "ok": true })));
    }
    values.push(UpdateAssignment::now(UpdateColumn::UpdatedAt));
    run_update(
        &state,
        PlatformTable::SessionNotes,
        IdColumn::Id,
        UpdateId::Text(&note_id),
        values,
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn delete_note(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(note_id): Path<String>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_note(&state, &actor, &note_id).await?;
    if stored_note(&state, &note_id).await?.is_shared() {
        return Err(AppError::forbidden(SHARED_NOTE_DELETE_MESSAGE));
    }
    let deleted = sqlx::query(
        "DELETE FROM coaching.session_notes \
         WHERE id=$1 AND visibility IS DISTINCT FROM 'shared_with_user'",
    )
    .bind(note_id)
    .execute(&state.pool)
    .await?;
    if deleted.rows_affected() == 0 {
        return Err(AppError::forbidden(SHARED_NOTE_DELETE_MESSAGE));
    }
    Ok(Json(json!({ "ok": true })))
}

pub async fn delete_my_note(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(note_id): Path<String>,
) -> AppResult<Json<Value>> {
    let user = auth::require_authenticated_user(&state, &headers, Some(peer)).await?;
    let Ok(discord_id) = user.sub.parse::<i64>() else {
        return Err(AppError::not_found("Notiz nicht gefunden"));
    };
    let deleted = sqlx::query(
        "DELETE FROM coaching.session_notes n \
         USING coaching.coachees co \
         WHERE n.id=$1 AND n.coachee_id=co.id AND co.discord_user_id=$2 \
           AND n.visibility='shared_with_user'",
    )
    .bind(note_id)
    .bind(discord_id)
    .execute(&state.pool)
    .await?;
    if deleted.rows_affected() == 0 {
        return Err(AppError::not_found("Notiz nicht gefunden"));
    }
    Ok(Json(json!({ "ok": true })))
}

pub async fn my_coaching(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let user = auth::require_authenticated_user(&state, &headers, Some(peer)).await?;
    let Ok(discord_id) = user.sub.parse::<i64>() else {
        return Ok(Json(empty_my_coaching()));
    };
    let requests = my_requests(&state, discord_id).await?;
    let sessions = my_sessions(&state, discord_id).await?;
    let coachee = sqlx::query(
        "SELECT id, discord_user_id, discord_username, display_name, rank, main_heroes_json, \
                current_focus, created_at, updated_at \
         FROM coaching.coachees \
         WHERE discord_user_id=$1",
    )
    .bind(discord_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some(coachee) = coachee else {
        let mut empty = empty_my_coaching();
        empty["requests"] = json!(requests);
        empty["sessions"] = json!(sessions);
        return Ok(Json(empty));
    };
    let coachee_id = rows::required_string(&coachee, "id");
    let goals = goals_with_milestones(&state, &coachee_id, None).await?;
    let notes = sqlx::query(
        "SELECT * FROM coaching.session_notes \
         WHERE coachee_id=$1 AND visibility='shared_with_user' \
         ORDER BY created_at DESC NULLS LAST",
    )
    .bind(&coachee_id)
    .fetch_all(&state.pool)
    .await?;
    let cutoff = Utc::now() - Duration::hours(6);
    let appts = sqlx::query(
        "SELECT a.id, a.scheduled_at, a.duration_minutes, a.title, a.status, \
                c.display_name AS coach_display \
         FROM coaching.appointments a \
         LEFT JOIN coaching.coaches c ON a.coach_id=c.id \
         WHERE a.coachee_id=$1 \
           AND ((a.status='scheduled' AND a.scheduled_at >= $2) OR a.status IN ('done','cancelled')) \
         ORDER BY CASE WHEN a.status='scheduled' THEN 0 ELSE 1 END, a.scheduled_at ASC \
         LIMIT 50",
    )
        .bind(&coachee_id)
        .bind(cutoff)
        .fetch_all(&state.pool)
        .await?;
    let all: Vec<Value> = appts.iter().map(rows::row_json).collect();
    let mut scheduled: Vec<Value> = all
        .iter()
        .filter(|v| v.get("status").and_then(Value::as_str) == Some("scheduled"))
        .cloned()
        .collect();
    let mut closed: Vec<Value> = all
        .into_iter()
        .filter(|v| {
            matches!(
                v.get("status").and_then(Value::as_str),
                Some("done" | "cancelled")
            )
        })
        .collect();
    if closed.len() > 5 {
        closed = closed.split_off(closed.len() - 5);
    }
    scheduled.extend(closed);
    Ok(Json(json!({
        "profile": rows::row_json(&coachee),
        "goals": goals,
        "notes": notes.iter().map(rows::row_json).collect::<Vec<_>>(),
        "requests": requests,
        "sessions": sessions,
        "appointments": scheduled,
    })))
}

pub async fn coaches_sync(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    require_bot_token(&headers)?;
    let coaches = body
        .get("coaches")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if coaches.is_empty() {
        return Ok(Json(json!({ "ok": true, "skipped": true })));
    }
    let mut incoming = Vec::new();
    for entry in coaches {
        let Some(discord_id) = entry.get("discord_user_id").and_then(Value::as_i64) else {
            continue;
        };
        incoming.push(discord_id);
        let row = sqlx::query("SELECT id FROM coaching.coaches WHERE discord_user_id=$1")
            .bind(discord_id)
            .fetch_optional(&state.pool)
            .await?;
        if row.is_some() {
            sqlx::query(
                "UPDATE coaching.coaches \
                 SET discord_username=COALESCE($1, discord_username), \
                     display_name=COALESCE($2, display_name), \
                     avatar_url=COALESCE($3, avatar_url), \
                     status='active', updated_at=now() \
                 WHERE discord_user_id=$4",
            )
            .bind(entry.get("discord_username").and_then(Value::as_str))
            .bind(entry.get("display_name").and_then(Value::as_str))
            .bind(entry.get("avatar_url").and_then(Value::as_str))
            .bind(discord_id)
            .execute(&state.pool)
            .await?;
        } else {
            sqlx::query(
                "INSERT INTO coaching.coaches \
                 (id, discord_user_id, discord_username, display_name, avatar_url, status, created_at, updated_at) \
                 VALUES ($1, $2, $3, $4, $5, 'active', now(), now())",
            )
                .bind(ids::id12())
                .bind(discord_id)
                .bind(entry.get("discord_username").and_then(Value::as_str))
                .bind(entry.get("display_name").and_then(Value::as_str))
                .bind(entry.get("avatar_url").and_then(Value::as_str))
                .execute(&state.pool)
                .await?;
        }
    }
    let mut query = QueryBuilder::<Postgres>::new(
        "UPDATE coaching.coaches \
         SET status='inactive', updated_at=now() \
         WHERE status='active' AND discord_user_id NOT IN (",
    );
    {
        let mut separated = query.separated(", ");
        for id in &incoming {
            separated.push_bind(id);
        }
    }
    query.push(")");
    let result = query.build().execute(&state.pool).await?;
    Ok(Json(
        json!({ "ok": true, "active": incoming.len(), "deactivated": result.rows_affected() }),
    ))
}

pub async fn create_appointment(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let author_coach_id = actor.author_coach_id()?;
    let scheduled_at = body
        .get("scheduled_at")
        .and_then(Value::as_str)
        .unwrap_or_default();
    validate_iso(scheduled_at)?;
    let coachee_id = body
        .get("coachee_id")
        .and_then(Value::as_str)
        .unwrap_or_default();
    ensure_coachee(&state, &actor, coachee_id).await?;
    let id = ids::id12();
    let scheduled_at = parse_datetime_utc(scheduled_at)?;
    let duration_minutes = i32_body_or_default(&body, "duration_minutes", 60)?;
    sqlx::query(
        "INSERT INTO coaching.appointments \
         (id, coach_id, coachee_id, scheduled_at, duration_minutes, title, note, status, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'scheduled', now(), now())",
    )
        .bind(&id)
        .bind(author_coach_id)
        .bind(coachee_id)
        .bind(scheduled_at)
        .bind(duration_minutes)
        .bind(body.get("title").and_then(Value::as_str))
        .bind(body.get("note").and_then(Value::as_str))
        .execute(&state.pool)
        .await?;
    discord_broker::spawn_coaching_notifications_nudge(
        state.http.clone(),
        state.cfg.master_broker_base.clone(),
        state.cfg.master_broker_token.clone(),
    );
    Ok(Json(json!({ "id": id })))
}

pub async fn list_appointments(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Query(query): Query<AppointmentQuery>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    let cutoff = Utc::now() - Duration::days(7);
    let rows = if query.scope.as_deref().unwrap_or("mine") == "mine" || !actor.is_owner {
        sqlx::query(
            "SELECT a.id, a.coach_id, a.coachee_id, a.scheduled_at, a.duration_minutes, \
                    a.title, a.note, a.status, a.created_at, \
                    COALESCE(co.display_name, co.discord_username) AS coachee_display, \
                    COALESCE(c.display_name, c.discord_username) AS coach_display \
             FROM coaching.appointments a \
             LEFT JOIN coaching.coachees co ON a.coachee_id=co.id \
             LEFT JOIN coaching.coaches c ON a.coach_id=c.id \
             WHERE a.coach_id = ANY($1) AND a.scheduled_at >= $2 \
             ORDER BY a.scheduled_at ASC",
        )
        .bind(&actor.own_ids)
        .bind(cutoff)
        .fetch_all(&state.pool)
        .await?
    } else {
        sqlx::query(
            "SELECT a.id, a.coach_id, a.coachee_id, a.scheduled_at, a.duration_minutes, \
                    a.title, a.note, a.status, a.created_at, \
                    COALESCE(co.display_name, co.discord_username) AS coachee_display, \
                    COALESCE(c.display_name, c.discord_username) AS coach_display \
             FROM coaching.appointments a \
             LEFT JOIN coaching.coachees co ON a.coachee_id=co.id \
             LEFT JOIN coaching.coaches c ON a.coach_id=c.id \
             WHERE a.scheduled_at >= $1 \
             ORDER BY a.scheduled_at ASC",
        )
        .bind(cutoff)
        .fetch_all(&state.pool)
        .await?
    };
    Ok(Json(
        json!({ "appointments": rows.iter().map(rows::row_json).collect::<Vec<_>>() }),
    ))
}

pub async fn update_appointment(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(appointment_id): Path<String>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    if let Some(status) = body.get("status").and_then(Value::as_str) {
        if !matches!(status, "scheduled" | "done" | "cancelled") {
            return Err(AppError::bad_request(
                "Ein Termin kann nur geplant, erledigt oder abgesagt sein.",
            ));
        }
    }
    if let Some(scheduled_at) = body.get("scheduled_at").and_then(Value::as_str) {
        validate_iso(scheduled_at)?;
    }
    let appt = sqlx::query("SELECT coach_id, status FROM coaching.appointments WHERE id=$1")
        .bind(&appointment_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Termin nicht gefunden"))?;
    let previous_status = rows::string(&appt, "status");
    if !actor.may_touch(rows::string(&appt, "coach_id").as_deref()) {
        return Err(AppError::forbidden(
            "Nur der zuständige Coach darf diesen Termin ändern",
        ));
    }
    let mut values = Vec::new();
    for key in [
        ("scheduled_at", UpdateColumn::ScheduledAt),
        ("duration_minutes", UpdateColumn::DurationMinutes),
        ("title", UpdateColumn::Title),
        ("note", UpdateColumn::Note),
        ("status", UpdateColumn::Status),
    ] {
        if let Some(value) = body.get(key.0).filter(|v| !v.is_null()) {
            values.push(UpdateAssignment::body(key.1, value.clone()));
        }
    }
    if values.is_empty() {
        return Ok(Json(json!({ "ok": true })));
    }
    if body.get("scheduled_at").is_some() {
        values.push(UpdateAssignment::datetime(
            UpdateColumn::NotifyCreatedAt,
            None,
        ));
        values.push(UpdateAssignment::datetime(
            UpdateColumn::NotifyReminderAt,
            None,
        ));
    }
    values.push(UpdateAssignment::now(UpdateColumn::UpdatedAt));
    run_update(
        &state,
        PlatformTable::Appointments,
        IdColumn::Id,
        UpdateId::Text(&appointment_id),
        values,
    )
    .await?;
    if (body.get("status").and_then(Value::as_str) == Some("cancelled")
        && previous_status.as_deref() != Some("cancelled"))
        || body.get("scheduled_at").is_some()
    {
        discord_broker::spawn_coaching_notifications_nudge(
            state.http.clone(),
            state.cfg.master_broker_base.clone(),
            state.cfg.master_broker_token.clone(),
        );
    }
    Ok(Json(json!({ "ok": true })))
}

pub async fn notifications_due(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> AppResult<Json<Value>> {
    require_bot_token(&headers)?;
    let now = Utc::now();
    let in_2h = now + Duration::hours(2);
    let rows = sqlx::query(
        "SELECT 'created' AS type, a.id AS appointment_id, co.discord_user_id, \
                COALESCE(co.display_name, co.discord_username) AS coachee_display, \
                COALESCE(c.display_name, c.discord_username) AS coach_display, \
                a.scheduled_at, a.duration_minutes, a.title, a.note \
         FROM coaching.appointments a \
         JOIN coaching.coachees co ON a.coachee_id=co.id \
         JOIN coaching.coaches c ON a.coach_id=c.id \
         WHERE a.status='scheduled' AND a.notify_created_at IS NULL \
         UNION ALL \
         SELECT 'reminder' AS type, a.id, co.discord_user_id, \
                COALESCE(co.display_name, co.discord_username), \
                COALESCE(c.display_name, c.discord_username), \
                a.scheduled_at, a.duration_minutes, a.title, a.note \
         FROM coaching.appointments a \
         JOIN coaching.coachees co ON a.coachee_id=co.id \
         JOIN coaching.coaches c ON a.coach_id=c.id \
         WHERE a.status='scheduled' AND a.notify_reminder_at IS NULL \
           AND a.notify_created_at IS NOT NULL AND a.scheduled_at BETWEEN $1 AND $2 \
         UNION ALL \
         SELECT 'cancelled' AS type, a.id, co.discord_user_id, \
                COALESCE(co.display_name, co.discord_username), \
                COALESCE(c.display_name, c.discord_username), \
                a.scheduled_at, a.duration_minutes, a.title, a.note \
         FROM coaching.appointments a \
         JOIN coaching.coachees co ON a.coachee_id=co.id \
         JOIN coaching.coaches c ON a.coach_id=c.id \
         WHERE a.status='cancelled' AND a.notify_cancelled_at IS NULL \
           AND a.notify_created_at IS NOT NULL",
    )
    .bind(now)
    .bind(in_2h)
    .fetch_all(&state.pool)
    .await?;
    let mut notifications: Vec<Value> = rows.iter().map(rows::row_json).collect();

    let reqs = sqlx::query(concat!(
        "SELECT r.website_request_id AS request_id, \
                r.discord_user_id, r.discord_username, r.rank, r.subrank, r.hero, \
                r.games_played, r.hours_played, r.availability, r.current_problems, \
                r.preferred_coach_id, r.experience_key, \
                COALESCE(to_jsonb(r.time_keys), '[]'::jsonb) AS time_keys, ",
        request_steam_linked!(),
        " AS steam_linked \
         FROM coaching.requests r \
         WHERE r.website_request_id IS NOT NULL \
           AND r.notify_discord_at IS NULL \
           AND r.status IN ('pending', 'analyzed', 'open', 'new') \
         ORDER BY r.created_at ASC NULLS LAST"
    ))
    .fetch_all(&state.pool)
    .await?;
    for row in &reqs {
        let coachee_id = upsert_coachee(
            &state,
            rows::i64(row, "discord_user_id").unwrap_or_default(),
            rows::string(row, "discord_username").as_deref(),
            true,
        )
        .await?;
        notifications.push(json!({
            "type": "request_created",
            "request_id": rows::required_string(row, "request_id"),
            "coachee_id": coachee_id,
            "discord_user_id": rows::i64(row, "discord_user_id").unwrap_or_default(),
            "discord_username": rows::value_from_row(row, "discord_username"),
            "rank": rows::string(row, "rank").unwrap_or_default(),
            "subrank": rows::string(row, "subrank").unwrap_or_default(),
            "hero": rows::value_from_row(row, "hero"),
            "games_played": rows::value_from_row(row, "games_played"),
            "hours_played": rows::value_from_row(row, "hours_played"),
            "availability": rows::value_from_row(row, "availability"),
            "current_problems": rows::value_from_row(row, "current_problems"),
            "preferred_coach_id": rows::value_from_row(row, "preferred_coach_id"),
            "experience_key": rows::value_from_row(row, "experience_key"),
            "time_keys": rows::json_or(row, &["time_keys"], json!([])),
            "steam_linked": rows::bool(row, "steam_linked").unwrap_or(false),
        }));
    }
    Ok(Json(json!({ "notifications": notifications })))
}

pub async fn notifications_ack(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    require_bot_token(&headers)?;
    let mut acked: u64 = 0;
    for item in body
        .get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(col) = item
            .get("type")
            .and_then(Value::as_str)
            .and_then(|kind| match kind {
                "created" => Some(AppointmentNotifyColumn::Created),
                "reminder" => Some(AppointmentNotifyColumn::Reminder),
                "cancelled" => Some(AppointmentNotifyColumn::Cancelled),
                _ => None,
            })
        else {
            continue;
        };
        let mut query = QueryBuilder::<Postgres>::new("UPDATE coaching.appointments SET ");
        query
            .push(col.sql())
            .push("=")
            .push_bind(Utc::now())
            .push(" WHERE id=")
            .push_bind(
                item.get("appointment_id")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            );
        query.build().execute(&state.pool).await?;
        acked += 1;
    }
    for request_id in body
        .get("request_ids")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some(id) = request_id.as_str() {
            let res = sqlx::query(
                "UPDATE coaching.requests \
                 SET notify_discord_at=$1 \
                 WHERE website_request_id=$2 \
                   AND notify_discord_at IS NULL",
            )
            .bind(Utc::now())
            .bind(id)
            .execute(&state.pool)
            .await?;
            acked += res.rows_affected();
        }
    }
    Ok(Json(json!({ "ok": true, "acked": acked })))
}

pub async fn get_my_coach_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Json<Value>> {
    let user = auth::require_coach_user(&state, &headers, Some(peer)).await?;
    let discord_id = user
        .sub
        .parse::<i64>()
        .map_err(|_| AppError::not_found("Coach-Profil nicht gefunden"))?;
    Ok(Json(coach_profile::profile_json(&state, discord_id).await?))
}

pub async fn update_my_coach_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Json(body): Json<Value>,
) -> AppResult<Json<Value>> {
    let user = auth::require_coach_user(&state, &headers, Some(peer)).await?;
    let discord_id = user
        .sub
        .parse::<i64>()
        .map_err(|_| AppError::not_found("Coach-Profil nicht gefunden"))?;
    let exists: Option<String> =
        sqlx::query_scalar("SELECT id FROM coaching.coaches WHERE discord_user_id=$1")
            .bind(discord_id)
            .fetch_optional(&state.pool)
            .await?;
    if exists.is_none() {
        return Err(AppError::not_found("Coach-Profil nicht gefunden"));
    }
    validate_twitch_url(body.get("twitch_url"))?;
    coach_profile::apply_profile_patch(&state, discord_id, &body).await?;
    let mut values = Vec::new();
    if let Some(v) = body.get("bio").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(UpdateColumn::Bio, v.clone()));
    }
    if let Some(v) = body.get("specialties").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(
            UpdateColumn::SpecialtiesJson,
            v.clone(),
        ));
    }
    if let Some(v) = body.get("twitch_url").filter(|v| !v.is_null()) {
        values.push(UpdateAssignment::body(UpdateColumn::TwitchUrl, v.clone()));
    }
    if !values.is_empty() {
        values.push(UpdateAssignment::now(UpdateColumn::UpdatedAt));
        run_update(
            &state,
            PlatformTable::Coaches,
            IdColumn::DiscordUserId,
            UpdateId::I64(discord_id),
            values,
        )
        .await?;
    }
    let mut profile = coach_profile::profile_json(&state, discord_id).await?;
    if let Some(obj) = profile.as_object_mut() {
        obj.insert("ok".to_string(), Value::Bool(true));
    }
    Ok(Json(profile))
}

const TWITCH_URL_MESSAGE: &str = "Der Twitch-Link muss mit http:// oder https:// beginnen.";

fn validate_twitch_url(value: Option<&Value>) -> AppResult<()> {
    match value {
        None | Some(Value::Null) => Ok(()),
        Some(Value::String(url)) if url.trim().is_empty() || is_web_url(url.trim()) => Ok(()),
        Some(_) => Err(AppError::bad_request(TWITCH_URL_MESSAGE)),
    }
}

fn is_web_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    ["http://", "https://"]
        .iter()
        .any(|scheme| lower.starts_with(scheme) && lower.len() > scheme.len())
}

async fn find_request_by_references(
    state: &AppState,
    website_request_id: Option<&str>,
    bot_request_id: Option<i32>,
    request_uid: Option<&str>,
) -> AppResult<Option<rows::DbRow>> {
    let matches = sqlx::query(
        "SELECT * \
         FROM coaching.requests \
         WHERE ($1::text IS NOT NULL AND website_request_id=$1) \
            OR ($2::integer IS NOT NULL AND bot_request_id=$2) \
            OR ($3::text IS NOT NULL AND request_uid=$3) \
         ORDER BY CASE \
             WHEN $1::text IS NOT NULL AND website_request_id=$1 THEN 0 \
             WHEN $2::integer IS NOT NULL AND bot_request_id=$2 THEN 1 \
             ELSE 2 \
         END",
    )
    .bind(website_request_id)
    .bind(bot_request_id)
    .bind(request_uid)
    .fetch_all(&state.pool)
    .await
    .map_err(AppError::from)?;

    let has_external_reference = website_request_id.is_some() || bot_request_id.is_some();
    let mut matched_external_reference = false;
    let mut first_request_uid = None;
    for row in &matches {
        let row_request_uid = rows::required_string(row, "request_uid");
        let matches_website = website_request_id
            .is_some_and(|id| rows::string(row, "website_request_id").as_deref() == Some(id));
        let matches_bot = bot_request_id
            .is_some_and(|id| rows::i64(row, "bot_request_id") == Some(i64::from(id)));
        matched_external_reference |= matches_website || matches_bot;
        if let Some(first_request_uid) = &first_request_uid {
            if first_request_uid != &row_request_uid {
                return Err(AppError::http(
                    StatusCode::CONFLICT,
                    "Die Anfrage-IDs gehören zu verschiedenen Anfragen.",
                ));
            }
        } else {
            first_request_uid = Some(row_request_uid);
        }
    }
    if has_external_reference && !matches.is_empty() && !matched_external_reference {
        return Err(AppError::http(
            StatusCode::CONFLICT,
            "Die Anfrage-IDs gehören zu verschiedenen Anfragen.",
        ));
    }

    Ok(matches.into_iter().next())
}

async fn find_session_by_references(
    state: &AppState,
    website_request_id: Option<&str>,
    bot_request_id: Option<i32>,
    request_uid: Option<&str>,
    bot_session_id: Option<&str>,
    incoming_finished: bool,
) -> AppResult<Option<rows::DbRow>> {
    sqlx::query(
        "SELECT id \
         FROM coaching.sessions \
         WHERE ($4::text IS NOT NULL AND (id=$4 OR bot_session_id=$4)) \
            OR ((($1::text IS NOT NULL AND website_request_id=$1) \
                 OR ($2::integer IS NOT NULL AND bot_request_id=$2) \
                 OR ($3::text IS NOT NULL AND request_uid=$3)) \
                AND ($4::text IS NULL \
                     OR (bot_session_id IS NULL \
                         AND ($5 OR NOT COALESCE(status, '') = ANY($6))))) \
         ORDER BY CASE \
             WHEN $4::text IS NOT NULL AND (id=$4 OR bot_session_id=$4) THEN 0 \
             ELSE 1 \
         END, created_at DESC NULLS LAST \
         LIMIT 1",
    )
    .bind(website_request_id)
    .bind(bot_request_id)
    .bind(request_uid)
    .bind(bot_session_id)
    .bind(incoming_finished)
    .bind(&SESSION_FINISHED_STATUSES[..])
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::from)
}

fn new_request_uid(
    website_request_id: Option<&str>,
    bot_request_id: Option<i32>,
    explicit_request_uid: Option<&str>,
) -> String {
    if let Some(website_request_id) = website_request_id {
        return website_request_id.to_string();
    }
    if let Some(bot_request_id) = bot_request_id {
        return format!("bot:{bot_request_id}");
    }
    explicit_request_uid.unwrap_or_default().to_string()
}

fn validate_website_request_id(website_request_id: Option<&str>) -> AppResult<()> {
    if website_request_id.is_some_and(|value| value.starts_with("bot:")) {
        return Err(AppError::bad_request("Die Anfrage-ID ist ungültig."));
    }
    Ok(())
}

async fn upsert_coach(
    state: &AppState,
    discord_user_id: i64,
    username: Option<&str>,
) -> AppResult<String> {
    let row = sqlx::query("SELECT id FROM coaching.coaches WHERE discord_user_id=$1")
        .bind(discord_user_id)
        .fetch_optional(&state.pool)
        .await?;
    if let Some(row) = row {
        return Ok(rows::required_string(&row, "id"));
    }
    let id = ids::id12();
    sqlx::query(
        "INSERT INTO coaching.coaches \
         (id, discord_user_id, discord_username, display_name, status, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, 'active', now(), now())",
    )
    .bind(&id)
    .bind(discord_user_id)
    .bind(username)
    .bind(username)
    .execute(&state.pool)
    .await?;
    Ok(id)
}

pub(crate) async fn upsert_coachee(
    state: &AppState,
    discord_user_id: i64,
    username: Option<&str>,
    refresh_username: bool,
) -> AppResult<String> {
    let id: String = sqlx::query_scalar(
        "INSERT INTO coaching.coachees \
         (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
         VALUES ($1, $2, $3, $3, now(), now()) \
         ON CONFLICT (discord_user_id) DO UPDATE SET \
           discord_username = CASE WHEN $4 AND EXCLUDED.discord_username IS NOT NULL \
             THEN EXCLUDED.discord_username ELSE coaching.coachees.discord_username END, \
           updated_at = CASE WHEN $4 AND EXCLUDED.discord_username IS NOT NULL \
             THEN now() ELSE coaching.coachees.updated_at END \
         RETURNING id",
    )
    .bind(ids::id12())
    .bind(discord_user_id)
    .bind(username)
    .bind(refresh_username)
    .fetch_one(&state.pool)
    .await?;
    Ok(id)
}

async fn session_players_without_profile(
    state: &AppState,
    visible_ids: Option<&[String]>,
) -> AppResult<Vec<rows::DbRow>> {
    let missing = sqlx::query(concat!(
        "SELECT DISTINCT ON (s.discord_user_id) s.discord_user_id, s.discord_username, \
                (SELECT COUNT(*) FROM coaching.sessions own \
                 WHERE own.discord_user_id = s.discord_user_id \
                   AND ($1::text[] IS NULL OR own.coach_id = ANY($1))) AS sessions \
         FROM coaching.sessions s \
         WHERE s.discord_user_id IS NOT NULL \
           AND ($1::text[] IS NULL OR s.coach_id = ANY($1)) \
           AND NOT EXISTS (SELECT 1 FROM coaching.coachees co WHERE ",
        session_of_coachee!(),
        ") ORDER BY s.discord_user_id, s.created_at DESC NULLS LAST",
    ))
    .bind(visible_ids)
    .fetch_all(&state.pool)
    .await?;
    if agent::is_agent() {
        return Ok(missing);
    }
    for row in &missing {
        if let Some(discord_user_id) = rows::i64(row, "discord_user_id") {
            let username = rows::string(row, "discord_username");
            upsert_coachee(state, discord_user_id, username.as_deref(), false).await?;
        }
    }
    Ok(Vec::new())
}

pub(crate) struct CoachActor {
    is_owner: bool,
    pub(crate) coach_id: Option<String>,
    pub(crate) own_ids: Vec<String>,
}

impl CoachActor {
    pub(crate) fn visible_ids(&self) -> Option<&[String]> {
        (!self.is_owner).then_some(self.own_ids.as_slice())
    }

    pub(crate) fn may_touch(&self, coach_id: Option<&str>) -> bool {
        self.is_owner || coach_id.is_some_and(|id| self.own_ids.iter().any(|own| own == id))
    }

    pub(crate) fn can_author(&self) -> bool {
        self.author_coach_id().is_ok()
    }

    fn author_coach_id(&self) -> AppResult<Option<&str>> {
        match (self.coach_id.as_deref(), self.own_ids.is_empty()) {
            (Some(id), _) => Ok(Some(id)),
            (None, true) => Ok(None),
            (None, false) => Err(AppError::forbidden(NO_COACH_PROFILE_MESSAGE)),
        }
    }
}

const NO_COACH_PROFILE_MESSAGE: &str =
    "Dafür brauchst du ein eigenes Coach-Profil. Für dein Konto ist kein Coach eingetragen.";

pub(crate) async fn coach_actor(
    state: &AppState,
    headers: &HeaderMap,
    peer: SocketAddr,
) -> AppResult<CoachActor> {
    let user = auth::require_coach_user(state, headers, Some(peer)).await?;
    let is_owner = auth::is_owner(state, &user);
    let Ok(discord_id) = auth::parse_discord_user_id(&user.sub) else {
        return Ok(CoachActor {
            is_owner,
            coach_id: None,
            own_ids: Vec::new(),
        });
    };
    let coach_id: Option<String> =
        sqlx::query_scalar("SELECT id FROM coaching.coaches WHERE discord_user_id=$1")
            .bind(discord_id)
            .fetch_optional(&state.pool)
            .await?;
    let mut own_ids = vec![discord_id.to_string()];
    own_ids.extend(coach_id.clone());
    Ok(CoachActor {
        is_owner,
        coach_id,
        own_ids,
    })
}

async fn ensure_coachee(state: &AppState, actor: &CoachActor, coachee_id: &str) -> AppResult<()> {
    let visible: Option<i32> = sqlx::query_scalar(concat!(
        "SELECT 1 FROM coaching.coachees co \
         WHERE co.id=$1 \
           AND ($2::text[] IS NULL OR EXISTS ( \
               SELECT 1 FROM coaching.sessions s WHERE ",
        session_of_coachee!(),
        " AND s.coach_id = ANY($2)))",
    ))
    .bind(coachee_id)
    .bind(actor.visible_ids())
    .fetch_optional(&state.pool)
    .await?;
    visible
        .map(|_| ())
        .ok_or_else(|| AppError::not_found("Coachee nicht gefunden"))
}

async fn ensure_session_of_coachee(
    state: &AppState,
    actor: &CoachActor,
    coachee_id: &str,
    session_id: Option<&str>,
) -> AppResult<()> {
    let Some(session_id) = session_id else {
        return Ok(());
    };
    if session_belongs_to_coachee(state, actor, coachee_id, session_id).await? {
        Ok(())
    } else {
        Err(AppError::not_found("Session nicht gefunden"))
    }
}

async fn ensure_shared_note_session(
    state: &AppState,
    actor: &CoachActor,
    coachee_id: &str,
    session_id: Option<&str>,
) -> AppResult<()> {
    let Some(session_id) = session_id else {
        return Err(AppError::bad_request(SHARED_NOTE_SESSION_MESSAGE));
    };
    if session_belongs_to_coachee(state, actor, coachee_id, session_id).await? {
        Ok(())
    } else {
        Err(AppError::bad_request(SHARED_NOTE_SESSION_MESSAGE))
    }
}

async fn session_belongs_to_coachee(
    state: &AppState,
    actor: &CoachActor,
    coachee_id: &str,
    session_id: &str,
) -> AppResult<bool> {
    let visible: Option<i32> = sqlx::query_scalar(concat!(
        "SELECT 1 FROM coaching.sessions s \
         JOIN coaching.coachees co ON co.id=$2 \
         WHERE s.id=$1 AND ",
        session_of_coachee!(),
        " AND ($3::text[] IS NULL OR s.coach_id = ANY($3))",
    ))
    .bind(session_id)
    .bind(coachee_id)
    .bind(actor.visible_ids())
    .fetch_optional(&state.pool)
    .await?;
    Ok(visible.is_some())
}

async fn ensure_goal(state: &AppState, actor: &CoachActor, goal_id: &str) -> AppResult<()> {
    let visible: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM coaching.goals \
         WHERE id=$1 AND ($2::text[] IS NULL OR coach_id = ANY($2))",
    )
    .bind(goal_id)
    .bind(actor.visible_ids())
    .fetch_optional(&state.pool)
    .await?;
    visible
        .map(|_| ())
        .ok_or_else(|| AppError::not_found("Ziel nicht gefunden"))
}

async fn ensure_milestone(
    state: &AppState,
    actor: &CoachActor,
    milestone_id: &str,
) -> AppResult<()> {
    let visible: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM coaching.milestones m \
         JOIN coaching.goals g ON g.id=m.goal_id \
         WHERE m.id=$1 AND ($2::text[] IS NULL OR g.coach_id = ANY($2))",
    )
    .bind(milestone_id)
    .bind(actor.visible_ids())
    .fetch_optional(&state.pool)
    .await?;
    visible
        .map(|_| ())
        .ok_or_else(|| AppError::not_found("Meilenstein nicht gefunden"))
}

async fn ensure_note(state: &AppState, actor: &CoachActor, note_id: &str) -> AppResult<()> {
    let visible: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM coaching.session_notes \
         WHERE id=$1 AND ($2::text[] IS NULL OR coach_id = ANY($2))",
    )
    .bind(note_id)
    .bind(actor.visible_ids())
    .fetch_optional(&state.pool)
    .await?;
    visible
        .map(|_| ())
        .ok_or_else(|| AppError::not_found("Notiz nicht gefunden"))
}

const SHARED_VISIBILITY: &str = "shared_with_user";
const SHARED_NOTE_SESSION_MESSAGE: &str =
    "Eine Notiz für den Spieler gehört immer zu einer Session dieses Spielers.";
const SHARED_NOTE_UNSHARE_MESSAGE: &str =
    "Eine geteilte Notiz bleibt für den Spieler sichtbar. Du kannst nur ihren Text ändern.";
const SHARED_NOTE_DELETE_MESSAGE: &str = "Eine geteilte Notiz kann nur der Spieler selbst löschen.";

struct StoredNote {
    visibility: Option<String>,
    session_id: Option<String>,
}

impl StoredNote {
    fn is_shared(&self) -> bool {
        self.visibility.as_deref() == Some(SHARED_VISIBILITY)
    }

    fn has_session(&self) -> bool {
        self.session_id
            .as_deref()
            .is_some_and(|id| !id.trim().is_empty())
    }

    fn check_visibility_change(&self, next: &str) -> AppResult<()> {
        if self.is_shared() && next != SHARED_VISIBILITY {
            return Err(AppError::forbidden(SHARED_NOTE_UNSHARE_MESSAGE));
        }
        if next == SHARED_VISIBILITY && !self.is_shared() && !self.has_session() {
            return Err(AppError::bad_request(SHARED_NOTE_SESSION_MESSAGE));
        }
        Ok(())
    }
}

async fn stored_note(state: &AppState, note_id: &str) -> AppResult<StoredNote> {
    let row = sqlx::query("SELECT visibility, session_id FROM coaching.session_notes WHERE id=$1")
        .bind(note_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::not_found("Notiz nicht gefunden"))?;
    Ok(StoredNote {
        visibility: rows::string(&row, "visibility"),
        session_id: rows::string(&row, "session_id"),
    })
}

fn requested_visibility(body: &Value) -> Option<&'static str> {
    match body.get("visibility").and_then(Value::as_str) {
        Some(SHARED_VISIBILITY) => Some(SHARED_VISIBILITY),
        Some("coach_only") => Some("coach_only"),
        _ => None,
    }
}

pub(crate) async fn goals_with_milestones(
    state: &AppState,
    coachee_id: &str,
    coach_ids: Option<&[String]>,
) -> AppResult<Vec<Value>> {
    let goals = sqlx::query(
        "SELECT * FROM coaching.goals \
         WHERE coachee_id=$1 AND ($2::text[] IS NULL OR coach_id = ANY($2)) \
         ORDER BY sort_order NULLS LAST, created_at",
    )
    .bind(coachee_id)
    .bind(coach_ids)
    .fetch_all(&state.pool)
    .await?;
    let mut out = Vec::new();
    for goal in goals {
        let mut obj = rows::row_json(&goal)
            .as_object()
            .cloned()
            .unwrap_or_default();
        let ms = sqlx::query(
            "SELECT * FROM coaching.milestones \
             WHERE goal_id=$1 \
             ORDER BY sort_order NULLS LAST, created_at",
        )
        .bind(rows::required_string(&goal, "id"))
        .fetch_all(&state.pool)
        .await?;
        obj.insert(
            "milestones".to_string(),
            Value::Array(ms.iter().map(rows::row_json).collect()),
        );
        out.push(Value::Object(obj));
    }
    Ok(out)
}

async fn update_known_fields(
    state: &AppState,
    table: PlatformTable,
    id_column: IdColumn,
    id: UpdateId<'_>,
    body: &Value,
    allowed: &[UpdateColumn],
    updated_at: bool,
) -> AppResult<()> {
    let mut values = Vec::new();
    for column in allowed {
        if let Some(value) = body.get(column.body_key()).filter(|v| !v.is_null()) {
            values.push(UpdateAssignment::body(*column, value.clone()));
        }
    }
    if values.is_empty() {
        return Ok(());
    }
    if updated_at {
        values.push(UpdateAssignment::now(UpdateColumn::UpdatedAt));
    }
    run_update(state, table, id_column, id, values).await
}

async fn run_update(
    state: &AppState,
    table: PlatformTable,
    id_column: IdColumn,
    id: UpdateId<'_>,
    values: Vec<UpdateAssignment>,
) -> AppResult<()> {
    if values.is_empty() {
        return Ok(());
    }

    let mut query = QueryBuilder::<Postgres>::new("UPDATE ");
    query.push(table.sql()).push(" SET ");
    for (idx, assignment) in values.into_iter().enumerate() {
        if idx > 0 {
            query.push(", ");
        }
        if !table.allows(assignment.column) {
            return Err(AppError::bad_request(
                "Dieses Feld kann hier nicht geändert werden.",
            ));
        }
        query.push(assignment.column.sql()).push("=");
        bind_update_value(&mut query, assignment)?;
    }
    query.push(" WHERE ").push(id_column.sql()).push("=");
    match id {
        UpdateId::Text(value) => {
            query.push_bind(value);
        }
        UpdateId::I64(value) => {
            query.push_bind(value);
        }
    }
    query.build().execute(&state.pool).await?;
    Ok(())
}

#[derive(Clone, Copy)]
enum PlatformTable {
    Coachees,
    Goals,
    Milestones,
    SessionNotes,
    Appointments,
    Coaches,
}

impl PlatformTable {
    fn sql(self) -> &'static str {
        match self {
            Self::Coachees => "coaching.coachees",
            Self::Goals => "coaching.goals",
            Self::Milestones => "coaching.milestones",
            Self::SessionNotes => "coaching.session_notes",
            Self::Appointments => "coaching.appointments",
            Self::Coaches => "coaching.coaches",
        }
    }

    fn allows(self, column: UpdateColumn) -> bool {
        matches!(
            (self, column),
            (
                Self::Coachees,
                UpdateColumn::DisplayName
                    | UpdateColumn::Rank
                    | UpdateColumn::MainHeroesJson
                    | UpdateColumn::CurrentFocus
                    | UpdateColumn::Notes
                    | UpdateColumn::UpdatedAt
            ) | (
                Self::Goals,
                UpdateColumn::Title
                    | UpdateColumn::Description
                    | UpdateColumn::Status
                    | UpdateColumn::SortOrder
                    | UpdateColumn::TargetDate
                    | UpdateColumn::CompletedAt
                    | UpdateColumn::UpdatedAt
            ) | (
                Self::Milestones,
                UpdateColumn::Title
                    | UpdateColumn::Description
                    | UpdateColumn::SortOrder
                    | UpdateColumn::Achieved
                    | UpdateColumn::AchievedAt
            ) | (
                Self::SessionNotes,
                UpdateColumn::Content | UpdateColumn::Visibility | UpdateColumn::UpdatedAt
            ) | (
                Self::Appointments,
                UpdateColumn::ScheduledAt
                    | UpdateColumn::DurationMinutes
                    | UpdateColumn::Title
                    | UpdateColumn::Note
                    | UpdateColumn::Status
                    | UpdateColumn::NotifyCreatedAt
                    | UpdateColumn::NotifyReminderAt
                    | UpdateColumn::UpdatedAt
            ) | (
                Self::Coaches,
                UpdateColumn::Bio
                    | UpdateColumn::SpecialtiesJson
                    | UpdateColumn::TwitchUrl
                    | UpdateColumn::UpdatedAt
            )
        )
    }
}

#[derive(Clone, Copy)]
enum IdColumn {
    Id,
    DiscordUserId,
}

impl IdColumn {
    fn sql(self) -> &'static str {
        match self {
            Self::Id => "id",
            Self::DiscordUserId => "discord_user_id",
        }
    }
}

enum UpdateId<'a> {
    Text(&'a str),
    I64(i64),
}

#[derive(Clone, Copy)]
enum AppointmentNotifyColumn {
    Created,
    Reminder,
    Cancelled,
}

impl AppointmentNotifyColumn {
    fn sql(self) -> &'static str {
        match self {
            Self::Created => "notify_created_at",
            Self::Reminder => "notify_reminder_at",
            Self::Cancelled => "notify_cancelled_at",
        }
    }
}

#[derive(Clone, Copy)]
enum UpdateColumn {
    DisplayName,
    Rank,
    MainHeroesJson,
    CurrentFocus,
    Notes,
    Title,
    Description,
    Status,
    SortOrder,
    TargetDate,
    CompletedAt,
    Achieved,
    AchievedAt,
    Content,
    Visibility,
    ScheduledAt,
    DurationMinutes,
    Note,
    NotifyCreatedAt,
    NotifyReminderAt,
    Bio,
    SpecialtiesJson,
    TwitchUrl,
    UpdatedAt,
}

impl UpdateColumn {
    fn sql(self) -> &'static str {
        match self {
            Self::DisplayName => "display_name",
            Self::Rank => "rank",
            Self::MainHeroesJson => "main_heroes_json",
            Self::CurrentFocus => "current_focus",
            Self::Notes => "notes",
            Self::Title => "title",
            Self::Description => "description",
            Self::Status => "status",
            Self::SortOrder => "sort_order",
            Self::TargetDate => "target_date",
            Self::CompletedAt => "completed_at",
            Self::Achieved => "achieved",
            Self::AchievedAt => "achieved_at",
            Self::Content => "content",
            Self::Visibility => "visibility",
            Self::ScheduledAt => "scheduled_at",
            Self::DurationMinutes => "duration_minutes",
            Self::Note => "note",
            Self::NotifyCreatedAt => "notify_created_at",
            Self::NotifyReminderAt => "notify_reminder_at",
            Self::Bio => "bio",
            Self::SpecialtiesJson => "specialties_json",
            Self::TwitchUrl => "twitch_url",
            Self::UpdatedAt => "updated_at",
        }
    }

    fn body_key(self) -> &'static str {
        match self {
            Self::SpecialtiesJson => "specialties",
            other => other.sql(),
        }
    }
}

struct UpdateAssignment {
    column: UpdateColumn,
    value: UpdateValue,
}

impl UpdateAssignment {
    fn body(column: UpdateColumn, value: Value) -> Self {
        Self {
            column,
            value: UpdateValue::Body(value),
        }
    }

    fn datetime(column: UpdateColumn, value: Option<DateTime<Utc>>) -> Self {
        Self {
            column,
            value: UpdateValue::DateTime(value),
        }
    }

    fn now(column: UpdateColumn) -> Self {
        Self {
            column,
            value: UpdateValue::Now,
        }
    }

    fn completion_time(column: UpdateColumn, state: CompletionState, finished: bool) -> Self {
        Self {
            column,
            value: UpdateValue::CompletionTime { state, finished },
        }
    }
}

#[derive(Clone, Copy)]
enum CompletionState {
    GoalDone,
    MilestoneAchieved,
}

impl CompletionState {
    fn stored_is_finished_sql(self) -> &'static str {
        match self {
            Self::GoalDone => "status='done'",
            Self::MilestoneAchieved => "achieved IS TRUE",
        }
    }
}

enum UpdateValue {
    Body(Value),
    DateTime(Option<DateTime<Utc>>),
    Now,
    CompletionTime {
        state: CompletionState,
        finished: bool,
    },
}

fn body_string<'a>(body: &'a Value, key: &str) -> Option<&'a str> {
    body.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn optional_i32_body(body: &Value, key: &str) -> AppResult<Option<i32>> {
    let Some(value) = body.get(key).filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let raw = match value {
        Value::Number(number) => number
            .as_i64()
            .ok_or_else(|| AppError::bad_request("Bitte gib eine gültige ganze Zahl ein."))?,
        Value::String(raw) => raw
            .trim()
            .parse::<i64>()
            .map_err(|_| AppError::bad_request("Bitte gib eine gültige ganze Zahl ein."))?,
        _ => {
            return Err(AppError::bad_request(
                "Bitte gib eine gültige ganze Zahl ein.",
            ))
        }
    };
    i32::try_from(raw)
        .map(Some)
        .map_err(|_| AppError::bad_request("Bitte gib eine gültige ganze Zahl ein."))
}

fn i32_body_or_default(body: &Value, key: &str, default: i32) -> AppResult<i32> {
    optional_i32_body(body, key).map(|value| value.unwrap_or(default))
}

fn optional_date_body(body: &Value, key: &str) -> AppResult<Option<NaiveDate>> {
    match body.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(raw)) if raw.trim().is_empty() => Ok(None),
        Some(Value::String(raw)) => NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
            .map(Some)
            .map_err(|_| AppError::bad_request("Bitte gib ein gültiges Datum ein.")),
        _ => Err(AppError::bad_request("Bitte gib ein gültiges Datum ein.")),
    }
}

fn optional_datetime_body(body: &Value, key: &str) -> AppResult<Option<DateTime<Utc>>> {
    match body.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => datetime_from_value(value),
    }
}

fn datetime_from_value(value: &Value) -> AppResult<Option<DateTime<Utc>>> {
    match value {
        Value::Null => Ok(None),
        Value::String(raw) if raw.trim().is_empty() => Ok(None),
        Value::String(raw) => parse_datetime_utc(raw).map(Some),
        Value::Number(number) => {
            let Some(timestamp) = number.as_i64() else {
                return Err(AppError::bad_request(
                    "Bitte gib einen gültigen Zeitpunkt ein.",
                ));
            };
            DateTime::from_timestamp(timestamp, 0)
                .ok_or_else(|| AppError::bad_request("Bitte gib einen gültigen Zeitpunkt ein."))
                .map(Some)
        }
        _ => Err(AppError::bad_request(
            "Bitte gib einen gültigen Zeitpunkt ein.",
        )),
    }
}

fn json_body_value_opt(body: &Value, keys: &[&str]) -> Option<Value> {
    keys.iter()
        .find_map(|key| body.get(*key).filter(|value| !value.is_null()).cloned())
}

fn bind_update_value(
    query: &mut QueryBuilder<'_, Postgres>,
    assignment: UpdateAssignment,
) -> AppResult<()> {
    match assignment.value {
        UpdateValue::Now => {
            query.push("now()");
        }
        UpdateValue::DateTime(value) => {
            query.push_bind(value);
        }
        UpdateValue::CompletionTime { state, finished } => {
            if finished {
                query
                    .push("CASE WHEN ")
                    .push(state.stored_is_finished_sql())
                    .push(" THEN COALESCE(")
                    .push(assignment.column.sql())
                    .push(", now()) ELSE now() END");
            } else {
                query.push("NULL");
            }
        }
        UpdateValue::Body(value) => match assignment.column {
            UpdateColumn::MainHeroesJson | UpdateColumn::SpecialtiesJson => {
                query.push_bind(jsonb_from_value(value)?);
            }
            UpdateColumn::Achieved => {
                query.push_bind(bool_from_value(value)?);
            }
            UpdateColumn::TargetDate => {
                query.push_bind(date_from_value(value)?);
            }
            UpdateColumn::ScheduledAt
            | UpdateColumn::CompletedAt
            | UpdateColumn::AchievedAt
            | UpdateColumn::NotifyCreatedAt
            | UpdateColumn::NotifyReminderAt
            | UpdateColumn::UpdatedAt => {
                query.push_bind(datetime_from_value(&value)?);
            }
            UpdateColumn::SortOrder | UpdateColumn::DurationMinutes => {
                query.push_bind(i32_from_value(value)?);
            }
            _ => {
                query.push_bind(string_from_value(value)?);
            }
        },
    }
    Ok(())
}

fn jsonb_from_value(value: Value) -> AppResult<Option<Value>> {
    match value {
        Value::Null => Ok(None),
        Value::String(raw) if raw.trim().is_empty() => Ok(None),
        Value::String(raw) => serde_json::from_str::<Value>(&raw)
            .map(Some)
            .map_err(|_| AppError::bad_request("Die Angaben haben ein ungültiges Format.")),
        other => Ok(Some(other)),
    }
}

fn bool_from_value(value: Value) -> AppResult<Option<bool>> {
    match value {
        Value::Null => Ok(None),
        Value::Bool(v) => Ok(Some(v)),
        Value::String(raw) => match raw.to_ascii_lowercase().as_str() {
            "true" | "t" | "1" | "yes" => Ok(Some(true)),
            "false" | "f" | "0" | "no" => Ok(Some(false)),
            _ => Err(AppError::bad_request("Bitte wähle Ja oder Nein.")),
        },
        _ => Err(AppError::bad_request("Bitte wähle Ja oder Nein.")),
    }
}

fn date_from_value(value: Value) -> AppResult<Option<NaiveDate>> {
    match value {
        Value::Null => Ok(None),
        Value::String(raw) if raw.trim().is_empty() => Ok(None),
        Value::String(raw) => NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d")
            .map(Some)
            .map_err(|_| AppError::bad_request("Bitte gib ein gültiges Datum ein.")),
        _ => Err(AppError::bad_request("Bitte gib ein gültiges Datum ein.")),
    }
}

fn i32_from_value(value: Value) -> AppResult<Option<i32>> {
    match value {
        Value::Null => Ok(None),
        Value::Number(number) => number
            .as_i64()
            .and_then(|value| i32::try_from(value).ok())
            .map(Some)
            .ok_or_else(|| AppError::bad_request("Bitte gib eine gültige ganze Zahl ein.")),
        Value::String(raw) if raw.trim().is_empty() => Ok(None),
        Value::String(raw) => raw
            .trim()
            .parse::<i32>()
            .map(Some)
            .map_err(|_| AppError::bad_request("Bitte gib eine gültige ganze Zahl ein.")),
        _ => Err(AppError::bad_request(
            "Bitte gib eine gültige ganze Zahl ein.",
        )),
    }
}

fn string_from_value(value: Value) -> AppResult<Option<String>> {
    match value {
        Value::Null => Ok(None),
        Value::String(raw) => Ok(Some(raw)),
        _ => Err(AppError::bad_request("Bitte gib einen gültigen Text ein.")),
    }
}

fn parse_datetime_utc(value: &str) -> AppResult<DateTime<Utc>> {
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| AppError::bad_request("Bitte gib einen gültigen Zeitpunkt ein."))
}

fn validate_iso(value: &str) -> AppResult<()> {
    chrono::DateTime::parse_from_rfc3339(&value.replace('Z', "+00:00"))
        .map(|_| ())
        .map_err(|_| AppError::bad_request("Bitte gib einen gültigen Termin-Zeitpunkt ein."))
}

fn empty_my_coaching() -> Value {
    json!({
        "profile": null,
        "goals": [],
        "notes": [],
        "requests": [],
        "sessions": [],
        "appointments": [],
    })
}

pub(crate) const COMMUNITY_GUILD_ID: u64 = 1_289_721_245_281_292_288;

pub(crate) fn thread_url(thread_id: Option<i64>) -> Value {
    thread_id.filter(|id| *id > 0).map_or(Value::Null, |id| {
        json!(format!(
            "https://discord.com/channels/{COMMUNITY_GUILD_ID}/{id}"
        ))
    })
}

async fn my_requests(state: &AppState, discord_id: i64) -> AppResult<Vec<Value>> {
    let rows = sqlx::query(concat!(
        "SELECT COALESCE(r.website_request_id, r.bot_request_id::text, r.request_uid) AS id, \
                r.bot_request_id, r.status, r.hero, r.rank, r.created_at, \
                COALESCE(c.display_name, c.discord_username) AS coach_display, \
                COALESCE( \
                    CASE WHEN r.thread_id ~ '^[0-9]+$' THEN r.thread_id END, \
                    (SELECT s.discord_thread_id::text FROM coaching.sessions s \
                     WHERE s.discord_thread_id IS NOT NULL \
                       AND (s.request_uid = r.request_uid \
                            OR (r.bot_request_id IS NOT NULL AND s.bot_request_id = r.bot_request_id)) \
                     ORDER BY s.created_at DESC NULLS LAST LIMIT 1) \
                ) AS thread_id \
         FROM coaching.requests r \
         LEFT JOIN coaching.coaches c ON ",
        request_of_coach!(),
        " WHERE r.discord_user_id = $1 \
         ORDER BY r.created_at DESC NULLS LAST, r.request_uid \
         LIMIT 50",
    ))
    .bind(discord_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(rows
        .iter()
        .map(|row| {
            json!({
                "id": rows::value_from_row(row, "id"),
                "bot_request_id": rows::value_from_row(row, "bot_request_id"),
                "status": rows::value_from_row(row, "status"),
                "hero": rows::value_from_row(row, "hero"),
                "rank": rows::value_from_row(row, "rank"),
                "created_at": rows::value_from_row(row, "created_at"),
                "coach_display": rows::value_from_row(row, "coach_display"),
                "thread_url": thread_url(rows::i64(row, "thread_id")),
            })
        })
        .collect())
}

async fn my_sessions(state: &AppState, discord_id: i64) -> AppResult<Vec<Value>> {
    let rows = sqlx::query(concat!(
        "SELECT s.id, s.status, s.started_at, s.completed_at, s.created_at, \
                COALESCE(c.display_name, c.discord_username) AS coach_display \
         FROM coaching.sessions s \
         LEFT JOIN coaching.coaches c ON ",
        session_of_coach!(),
        " WHERE s.discord_user_id = $1 \
         ORDER BY COALESCE(s.started_at, s.created_at) DESC NULLS LAST, s.id",
    ))
    .bind(discord_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(rows.iter().map(rows::row_json).collect())
}
