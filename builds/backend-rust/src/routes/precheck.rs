use std::{collections::HashMap, net::SocketAddr, time::Duration};

use axum::{
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    app::AppState,
    error::{AppError, AppResult},
    routes::{coaching::require_bot_token, platform::coach_actor},
};

const STEAM_ID64_BASE: i64 = 76_561_197_960_265_728;
const MATCH_LIMIT: usize = 20;
const TOP_HERO_LIMIT: usize = 3;

#[derive(Deserialize)]
struct HistoryEntry {
    hero_id: i64,
    start_time: i64,
    player_kills: i64,
    player_deaths: i64,
    player_assists: i64,
    match_duration_s: i64,
    player_match_outcome: i64,
}

#[derive(Deserialize)]
struct HeroAsset {
    id: i64,
    name: String,
}

pub async fn coach_precheck(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(bot_request_id): Path<i64>,
) -> AppResult<Json<Value>> {
    let actor = coach_actor(&state, &headers, peer).await?;
    ensure_precheck_scope(&state, actor.visible_ids(), bot_request_id).await?;
    precheck(&state, bot_request_id).await.map(Json)
}

async fn ensure_precheck_scope(
    state: &AppState,
    coach_ids: Option<&[String]>,
    bot_request_id: i64,
) -> AppResult<()> {
    let scope: Option<(bool, bool)> = sqlx::query_as(
        "SELECT COALESCE(r.status = 'analyzed', FALSE), \
                EXISTS (SELECT 1 FROM coaching.sessions s \
                        WHERE (s.request_uid = r.request_uid OR s.bot_request_id = r.bot_request_id) \
                          AND s.coach_id = ANY($2)) \
         FROM coaching.requests r \
         WHERE r.bot_request_id = $1 \
         ORDER BY r.created_at DESC NULLS LAST \
         LIMIT 1",
    )
    .bind(bot_request_id)
    .bind(coach_ids.unwrap_or_default())
    .fetch_optional(&state.pool)
    .await?;
    match scope {
        None => Err(AppError::not_found("Anfrage nicht gefunden")),
        Some(_) if coach_ids.is_none() => Ok(()),
        Some((open, own)) if open || own => Ok(()),
        Some(_) => Err(AppError::forbidden(
            "Den Pre-Check dieser Anfrage sehen nur ihr Coach und die Coaching-Leitung.",
        )),
    }
}

pub async fn internal_precheck(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(bot_request_id): Path<i64>,
) -> AppResult<Json<Value>> {
    require_bot_token(&headers)?;
    precheck(&state, bot_request_id).await.map(Json)
}

async fn precheck(state: &AppState, bot_request_id: i64) -> AppResult<Value> {
    let discord_id = request_player(state, bot_request_id).await?;
    let Some(account_id) = steam_account(state, discord_id).await? else {
        return Ok(json!({ "available": false, "summary": null, "matches": [] }));
    };
    let mut history = match_history(state, account_id).await?;
    history.sort_by_key(|entry| std::cmp::Reverse(entry.start_time));
    history.truncate(MATCH_LIMIT);
    let heroes = hero_names(state).await;
    Ok(precheck_body(&history, &heroes))
}

async fn request_player(state: &AppState, bot_request_id: i64) -> AppResult<Option<i64>> {
    let player: Option<Option<i64>> = sqlx::query_scalar(
        "SELECT discord_user_id FROM coaching.requests \
         WHERE bot_request_id=$1 \
         ORDER BY created_at DESC NULLS LAST \
         LIMIT 1",
    )
    .bind(bot_request_id)
    .fetch_optional(&state.pool)
    .await?;
    player.ok_or_else(|| AppError::not_found("Anfrage nicht gefunden"))
}

async fn steam_account(state: &AppState, discord_id: Option<i64>) -> AppResult<Option<i64>> {
    let Some(discord_id) = discord_id else {
        return Ok(None);
    };
    let steam_id64: Option<i64> = sqlx::query_scalar(
        "SELECT steam_id64 FROM core.steam_links \
         WHERE discord_id=$1 AND verified=TRUE AND steam_id64 IS NOT NULL \
         ORDER BY primary_account DESC, updated_at DESC NULLS LAST \
         LIMIT 1",
    )
    .bind(discord_id)
    .fetch_optional(&state.pool)
    .await?;
    Ok(steam_id64.map(account_from_steam_id64))
}

fn account_from_steam_id64(steam_id64: i64) -> i64 {
    if steam_id64 >= STEAM_ID64_BASE {
        steam_id64 - STEAM_ID64_BASE
    } else {
        steam_id64
    }
}

fn upstream_unavailable() -> AppError {
    AppError::http(
        StatusCode::BAD_GATEWAY,
        "Die Matchdaten sind gerade nicht abrufbar. Bitte versuch es später noch einmal.",
    )
}

fn upstream_timeout(state: &AppState) -> Duration {
    Duration::from_millis(state.cfg.deadlock_api_timeout_ms)
}

async fn match_history(state: &AppState, account_id: i64) -> AppResult<Vec<HistoryEntry>> {
    let url = format!(
        "{}/players/{account_id}/match-history",
        state.cfg.deadlock_api_base.trim_end_matches('/')
    );
    let response = state
        .http
        .get(url)
        .timeout(upstream_timeout(state))
        .send()
        .await
        .map_err(|err| upstream_failed("match-history", &err))?;
    if !response.status().is_success() {
        tracing::warn!(status = %response.status(), "Precheck-Matchhistorie: Upstream-Status");
        return Err(upstream_unavailable());
    }
    response
        .json::<Vec<HistoryEntry>>()
        .await
        .map_err(|err| upstream_failed("match-history", &err))
}

fn upstream_failed(source: &str, err: &reqwest::Error) -> AppError {
    log_upstream_error(source, err);
    upstream_unavailable()
}

fn log_upstream_error(source: &str, err: &reqwest::Error) {
    tracing::warn!(%err, source, "Precheck-Upstream fehlgeschlagen");
}

async fn hero_names(state: &AppState) -> HashMap<i64, String> {
    let url = format!(
        "{}/assets/heroes?language=english",
        state.cfg.deadlock_api_base.trim_end_matches('/')
    );
    let response = match state
        .http
        .get(url)
        .timeout(upstream_timeout(state))
        .send()
        .await
    {
        Ok(response) => response,
        Err(err) => {
            log_upstream_error("heroes", &err);
            return HashMap::new();
        }
    };
    if !response.status().is_success() {
        tracing::warn!(status = %response.status(), "Precheck-Heldennamen: Upstream-Status");
        return HashMap::new();
    }
    match response.json::<Vec<HeroAsset>>().await {
        Ok(heroes) => heroes.into_iter().map(|h| (h.id, h.name)).collect(),
        Err(err) => {
            log_upstream_error("heroes", &err);
            HashMap::new()
        }
    }
}

fn hero_name(heroes: &HashMap<i64, String>, hero_id: i64) -> String {
    heroes
        .get(&hero_id)
        .cloned()
        .unwrap_or_else(|| format!("Held {hero_id}"))
}

fn match_result(outcome: i64) -> &'static str {
    match outcome {
        1 => "win",
        2 => "loss",
        _ => "not_scored",
    }
}

fn played_at(start_time: i64) -> Value {
    DateTime::<Utc>::from_timestamp(start_time, 0)
        .map(|dt| Value::String(dt.to_rfc3339()))
        .unwrap_or(Value::Null)
}

fn precheck_body(history: &[HistoryEntry], heroes: &HashMap<i64, String>) -> Value {
    let matches: Vec<Value> = history
        .iter()
        .map(|entry| {
            json!({
                "hero": hero_name(heroes, entry.hero_id),
                "result": match_result(entry.player_match_outcome),
                "kda": format!(
                    "{}/{}/{}",
                    entry.player_kills, entry.player_deaths, entry.player_assists
                ),
                "duration_s": entry.match_duration_s,
                "played_at": played_at(entry.start_time),
            })
        })
        .collect();
    json!({
        "available": true,
        "summary": summary(history, heroes),
        "matches": matches,
    })
}

fn summary(history: &[HistoryEntry], heroes: &HashMap<i64, String>) -> Value {
    let wins = history
        .iter()
        .filter(|e| e.player_match_outcome == 1)
        .count();
    let losses = history
        .iter()
        .filter(|e| e.player_match_outcome == 2)
        .count();
    let scored = wins + losses;
    let win_rate = if scored == 0 {
        0.0
    } else {
        wins as f64 / scored as f64
    };
    json!({
        "matches": history.len(),
        "win_rate": (win_rate * 1000.0).round() / 1000.0,
        "avg_kda": average_kda(history),
        "top_heroes": top_heroes(history, heroes),
    })
}

fn average_kda(history: &[HistoryEntry]) -> String {
    if history.is_empty() {
        return "0.0/0.0/0.0".to_string();
    }
    let count = history.len() as f64;
    let total = |pick: fn(&HistoryEntry) -> i64| history.iter().map(pick).sum::<i64>() as f64;
    format!(
        "{:.1}/{:.1}/{:.1}",
        total(|e| e.player_kills) / count,
        total(|e| e.player_deaths) / count,
        total(|e| e.player_assists) / count
    )
}

fn top_heroes(history: &[HistoryEntry], heroes: &HashMap<i64, String>) -> Vec<String> {
    let mut counts: HashMap<i64, usize> = HashMap::new();
    for entry in history {
        *counts.entry(entry.hero_id).or_default() += 1;
    }
    let mut ranked: Vec<(String, usize)> = counts
        .into_iter()
        .map(|(id, count)| (hero_name(heroes, id), count))
        .collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    ranked
        .into_iter()
        .take(TOP_HERO_LIMIT)
        .map(|(name, _)| name)
        .collect()
}
