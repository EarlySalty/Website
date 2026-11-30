use std::collections::HashMap;

use serde_json::{json, Value};

use crate::{
    app::AppState,
    error::AppResult,
    routes::coaching::{session_completed, session_of_coach},
};

pub const WINDOW: &str = "interval '30 days'";

pub type PerCoach = HashMap<String, i64>;

type NumberField = fn(&mut CoachNumbers) -> &mut i64;

#[derive(Default, Clone, Copy)]
pub struct CoachNumbers {
    pub suggestions: i64,
    pub claimed: i64,
    pub no_time: i64,
    pub no_reaction: i64,
    pub assignments: i64,
    pub releases: i64,
    pub completions: i64,
    pub completions_with_takeaways: i64,
}

impl CoachNumbers {
    pub fn to_json(self) -> Value {
        json!({
            "suggestions": self.suggestions,
            "claimed": self.claimed,
            "no_time": self.no_time,
            "no_reaction": self.no_reaction,
            "assignments": self.assignments,
            "releases": self.releases,
            "completions": self.completions,
            "completions_with_takeaways": self.completions_with_takeaways,
        })
    }
}

async fn log_count(
    state: &AppState,
    condition: &str,
    coach_id: Option<&str>,
) -> AppResult<PerCoach> {
    let sql = format!(
        "SELECT c.id, COUNT(l.id)::bigint AS n \
         FROM coaching.coaches c \
         JOIN coaching.suggestion_log l ON l.coach_discord_id = c.discord_user_id::text \
         WHERE l.kind <> 'owner_fallback' AND l.sent_at >= now() - {WINDOW} \
           AND ({condition}) \
           AND ($1::text IS NULL OR c.id = $1) \
         GROUP BY c.id"
    );
    per_coach(state, &sql, coach_id).await
}

async fn session_count(
    state: &AppState,
    condition: &str,
    coach_id: Option<&str>,
) -> AppResult<PerCoach> {
    let sql = format!(
        concat!(
            "SELECT c.id, COUNT(DISTINCT s.id)::bigint AS n \
             FROM coaching.coaches c \
             JOIN coaching.sessions s ON ",
            session_of_coach!(),
            " WHERE ",
            session_completed!(),
            " AND s.completed_at >= now() - {window} AND ({condition}) \
               AND ($1::text IS NULL OR c.id = $1) \
             GROUP BY c.id"
        ),
        window = WINDOW,
        condition = condition,
    );
    per_coach(state, &sql, coach_id).await
}

async fn per_coach(state: &AppState, sql: &str, coach_id: Option<&str>) -> AppResult<PerCoach> {
    let rows: Vec<(String, i64)> = sqlx::query_as(sql)
        .bind(coach_id)
        .fetch_all(&state.pool)
        .await?;
    Ok(rows.into_iter().collect())
}

pub async fn suggestions(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(state, "l.kind IN ('suggestion', 'wish')", coach_id).await
}

pub async fn claimed(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(state, "l.reaction = 'claimed'", coach_id).await
}

pub async fn no_time(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(state, "l.reaction = 'no_time'", coach_id).await
}

pub async fn no_reaction(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(
        state,
        "l.reaction IS NULL AND ((l.respond_by IS NOT NULL AND l.respond_by < now()) \
         OR (l.respond_by IS NULL AND l.sent_at < now() - interval '24 hours'))",
        coach_id,
    )
    .await
}

pub async fn assignments(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(state, "l.kind IN ('assignment', 'handoff')", coach_id).await
}

pub async fn releases(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    log_count(state, "l.reaction = 'released'", coach_id).await
}

pub async fn completions(state: &AppState, coach_id: Option<&str>) -> AppResult<PerCoach> {
    session_count(state, "TRUE", coach_id).await
}

pub async fn completions_with_takeaways(
    state: &AppState,
    coach_id: Option<&str>,
) -> AppResult<PerCoach> {
    session_count(
        state,
        "EXISTS (SELECT 1 FROM coaching.session_notes n \
         WHERE n.session_id = s.id AND n.visibility = 'shared_with_user')",
        coach_id,
    )
    .await
}

pub async fn coach_numbers(
    state: &AppState,
    coach_id: Option<&str>,
) -> AppResult<HashMap<String, CoachNumbers>> {
    let mut out: HashMap<String, CoachNumbers> = HashMap::new();
    let columns: [(PerCoach, NumberField); 8] = [
        (suggestions(state, coach_id).await?, |n| &mut n.suggestions),
        (claimed(state, coach_id).await?, |n| &mut n.claimed),
        (no_time(state, coach_id).await?, |n| &mut n.no_time),
        (no_reaction(state, coach_id).await?, |n| &mut n.no_reaction),
        (assignments(state, coach_id).await?, |n| &mut n.assignments),
        (releases(state, coach_id).await?, |n| &mut n.releases),
        (completions(state, coach_id).await?, |n| &mut n.completions),
        (completions_with_takeaways(state, coach_id).await?, |n| {
            &mut n.completions_with_takeaways
        }),
    ];
    for (counts, field) in columns {
        for (coach, count) in counts {
            *field(out.entry(coach).or_default()) = count;
        }
    }
    Ok(out)
}

pub async fn open_requests(state: &AppState) -> AppResult<Value> {
    let (count, oldest): (i64, Option<chrono::DateTime<chrono::Utc>>) = sqlx::query_as(
        "SELECT COUNT(*)::bigint, MIN(created_at) FROM coaching.requests WHERE status = 'analyzed'",
    )
    .fetch_one(&state.pool)
    .await?;
    Ok(json!({
        "open_requests": count,
        "oldest_open_at": oldest.map(|at| at.to_rfc3339()),
    }))
}

pub async fn median_claim_hours(state: &AppState) -> AppResult<Option<f64>> {
    let sql = format!(
        "SELECT percentile_cont(0.5) WITHIN GROUP ( \
                    ORDER BY EXTRACT(EPOCH FROM (claimed_at - created_at)) / 3600.0)::float8 \
         FROM coaching.requests \
         WHERE NOT is_legacy AND claimed_at IS NOT NULL AND created_at IS NOT NULL \
           AND claimed_at >= now() - {WINDOW}"
    );
    Ok(sqlx::query_scalar(&sql).fetch_one(&state.pool).await?)
}

pub async fn assignment_share(state: &AppState) -> AppResult<Option<f64>> {
    let sql = format!(
        "SELECT COUNT(*)::bigint, \
                COUNT(*) FILTER (WHERE EXISTS ( \
                    SELECT 1 FROM coaching.suggestion_log l \
                    WHERE l.bot_request_id = r.bot_request_id AND l.reaction = 'claimed' \
                      AND l.kind IN ('assignment', 'handoff') \
                      AND l.reacted_at = ( \
                          SELECT MAX(l2.reacted_at) FROM coaching.suggestion_log l2 \
                          WHERE l2.bot_request_id = r.bot_request_id \
                            AND l2.reaction = 'claimed')))::bigint \
         FROM coaching.requests r \
         WHERE NOT r.is_legacy AND r.claimed_at IS NOT NULL \
           AND r.claimed_at >= now() - {WINDOW}"
    );
    let (total, assigned): (i64, i64) = sqlx::query_as(&sql).fetch_one(&state.pool).await?;
    Ok(share(assigned, total))
}

pub fn share(part: i64, total: i64) -> Option<f64> {
    (total > 0).then(|| part as f64 / total as f64)
}
