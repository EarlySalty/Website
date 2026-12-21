use std::{collections::HashMap, time::Duration};

use anyhow::Context;
use serde::Deserialize;
use serde_json::Value;
use sqlx::PgPool;
use tokio::sync::Semaphore;

use crate::{app::AppState, config, error::AppResult};

use super::cache;

const PERSONAL: &str = include_str!("sql/twitch_personal.sql");
const COMMUNITY: &str = include_str!("sql/twitch_community.sql");
const CHANNELS: &str = include_str!("sql/twitch_channels.sql");

static TWITCH_SLOT: Semaphore = Semaphore::const_new(1);
const AVATAR_LISTS: [&str; 2] = ["/top_channels", "/as_streamer/top_chatters"];

#[derive(Deserialize)]
struct AvatarsResponse {
    avatars: HashMap<String, String>,
}

pub struct TwitchLink {
    login: String,
    user_id: String,
}

pub async fn link(pool: &PgPool, discord_id: i64) -> AppResult<Option<TwitchLink>> {
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT lower(platform_login), platform_user_id FROM core.discord_platform_connections \
         WHERE discord_id = $1 AND platform = 'twitch' AND verified",
    )
    .bind(discord_id)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|(login, user_id)| TwitchLink { login, user_id }))
}

async fn channels(
    twitch_pool: &PgPool,
    logins: &[String],
    user_ids: &[String],
    year: i32,
    timeout: &str,
) -> AppResult<Vec<(String, Value)>> {
    let mut tx = super::read_only_tx(twitch_pool).await?;
    sqlx::query("SELECT set_config('statement_timeout', $1, true)")
        .bind(timeout)
        .execute(&mut *tx)
        .await?;
    let rows: Vec<(String, Value)> = sqlx::query_as(CHANNELS)
        .bind(logins)
        .bind(user_ids)
        .bind(year)
        .fetch_all(&mut *tx)
        .await?;
    tx.rollback().await?;
    Ok(rows)
}

async fn personal_channels(
    state: &AppState,
    twitch_pool: &PgPool,
    discord_id: i64,
    link: &TwitchLink,
    year: i32,
) -> AppResult<Value> {
    if let Some(stored) = cache::fresh_channels(&state.pool, discord_id, year, &link.login).await? {
        return Ok(stored);
    }
    let _slot = TWITCH_SLOT.acquire().await.ok();
    let computed = channels(
        twitch_pool,
        std::slice::from_ref(&link.login),
        std::slice::from_ref(&link.user_id),
        year,
        "20s",
    )
    .await?;
    let Some((_, computed)) = computed.into_iter().next() else {
        return Ok(Value::Array(Vec::new()));
    };
    cache::store_channels(&state.pool, discord_id, year, &link.login, &computed).await?;
    Ok(computed)
}

pub async fn precompute(state: &AppState, year: i32) -> AppResult<()> {
    let Some(twitch_pool) = state.twitch_pool.as_ref() else {
        return Ok(());
    };
    let members = linked_members(&state.pool).await?;
    let logins: Vec<String> = members.iter().map(|(_, login, _)| login.clone()).collect();
    let user_ids: Vec<String> = members.iter().map(|(_, _, id)| id.clone()).collect();
    let computed: HashMap<String, Value> = channels(twitch_pool, &logins, &user_ids, year, "60s")
        .await?
        .into_iter()
        .collect();
    for (discord_id, login, _) in &members {
        if let Some(entries) = computed.get(login) {
            cache::store_channels(&state.pool, *discord_id, year, login, entries).await?;
        }
    }
    Ok(())
}

async fn linked_members(pool: &PgPool) -> AppResult<Vec<(i64, String, String)>> {
    let members: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT c.discord_id, lower(c.platform_login), c.platform_user_id \
         FROM core.discord_platform_connections c \
         WHERE c.platform = 'twitch' AND c.verified \
           AND NOT EXISTS (SELECT 1 FROM core.user_privacy p \
                           WHERE p.user_id = c.discord_id \
                             AND (p.opted_out OR p.deleted_at IS NOT NULL))",
    )
    .fetch_all(pool)
    .await?;
    Ok(members)
}

pub async fn personal(
    state: &AppState,
    discord_id: i64,
    link: Option<&TwitchLink>,
    year: i32,
) -> AppResult<Option<Value>> {
    let (Some(link), Some(twitch_pool)) = (link, state.twitch_pool.as_ref()) else {
        return Ok(None);
    };
    let excluded = excluded_logins(&state.pool).await?;
    let per_channel = personal_channels(state, twitch_pool, discord_id, link, year).await?;
    let _slot = TWITCH_SLOT.acquire().await.ok();
    let mut tx = super::read_only_tx(twitch_pool).await?;
    let block: Value = sqlx::query_scalar(PERSONAL)
        .bind(&link.login)
        .bind(year)
        .bind(&excluded)
        .bind(&link.user_id)
        .bind(&per_channel)
        .fetch_one(&mut *tx)
        .await?;
    tx.rollback().await?;
    if block
        .get("opted_out")
        .and_then(Value::as_bool)
        .unwrap_or(true)
    {
        return Ok(None);
    }
    Ok(Some(block))
}

pub async fn community(state: &AppState, year: i32) -> AppResult<Option<Value>> {
    let Some(twitch_pool) = state.twitch_pool.as_ref() else {
        return Ok(None);
    };
    let _slot = TWITCH_SLOT.acquire().await.ok();
    let mut tx = super::read_only_tx(twitch_pool).await?;
    let block: Value = sqlx::query_scalar(COMMUNITY)
        .bind(year)
        .fetch_one(&mut *tx)
        .await?;
    tx.rollback().await?;
    Ok(Some(block))
}

pub async fn linked_discord_ids(pool: &PgPool, block: &Value) -> AppResult<Vec<i64>> {
    let logins = shown_logins(block);
    if logins.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT discord_id FROM core.discord_platform_connections \
         WHERE platform = 'twitch' AND lower(platform_login) = ANY($1)",
    )
    .bind(&logins)
    .fetch_all(pool)
    .await?;
    Ok(ids)
}

async fn excluded_logins(pool: &PgPool) -> AppResult<Vec<String>> {
    let logins: Vec<String> = sqlx::query_scalar(
        "SELECT lower(c.platform_login) FROM core.discord_platform_connections c \
         JOIN core.user_privacy p ON p.user_id = c.discord_id \
         WHERE c.platform = 'twitch' AND (p.opted_out OR p.deleted_at IS NOT NULL)",
    )
    .fetch_all(pool)
    .await?;
    Ok(logins)
}

pub async fn attach_avatars(state: &AppState, block: &mut Value) {
    let mut logins = shown_logins(block);
    logins.sort();
    logins.dedup();
    if logins.is_empty() {
        return;
    }
    match fetch_avatars(state, &logins).await {
        Ok(avatars) => set_avatars(block, &avatars),
        Err(error) => {
            tracing::warn!(error = %format!("{error:#}"), "wrapped twitch avatars unavailable")
        }
    }
}

async fn fetch_avatars(
    state: &AppState,
    logins: &[String],
) -> anyhow::Result<HashMap<String, String>> {
    let token = config::first_env(&["TWITCH_INTERNAL_API_TOKEN"])
        .context("TWITCH_INTERNAL_API_TOKEN is not configured")?;
    let url = format!(
        "{}/internal/twitch/v1/users/avatars",
        state.cfg.twitch_internal_api_base.trim_end_matches('/')
    );
    let response = state
        .http
        .get(url)
        .query(&[("logins", logins.join(","))])
        .header("X-Internal-Token", token)
        .timeout(Duration::from_millis(
            state.cfg.twitch_internal_api_timeout_ms,
        ))
        .send()
        .await
        .context("avatar request failed")?
        .error_for_status()
        .context("avatar request rejected")?;
    let body: AvatarsResponse = response.json().await.context("avatar response invalid")?;
    Ok(body.avatars)
}

fn set_avatars(block: &mut Value, avatars: &HashMap<String, String>) {
    for pointer in AVATAR_LISTS {
        let Some(entries) = block.pointer_mut(pointer).and_then(Value::as_array_mut) else {
            continue;
        };
        for entry in entries.iter_mut() {
            let url = entry
                .get("name")
                .and_then(Value::as_str)
                .and_then(|name| avatars.get(&name.to_lowercase()))
                .cloned();
            if let (Some(url), Some(fields)) = (url, entry.as_object_mut()) {
                fields.insert("avatar_url".into(), Value::String(url));
            }
        }
    }
}

fn shown_logins(block: &Value) -> Vec<String> {
    AVATAR_LISTS
        .iter()
        .filter_map(|pointer| block.pointer(pointer).and_then(Value::as_array))
        .flatten()
        .filter_map(|entry| entry.get("name").and_then(Value::as_str))
        .map(str::to_lowercase)
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn avatars_land_on_every_shown_login_regardless_of_case() {
        let mut block = json!({
            "top_channels": [{"name": "LuckyMakkyDead"}, {"name": "unknown"}],
            "as_streamer": {"top_chatters": [{"name": "earlysalty"}]},
        });
        assert_eq!(
            shown_logins(&block),
            ["luckymakkydead", "unknown", "earlysalty"]
        );
        let avatars = HashMap::from([
            (
                "luckymakkydead".to_string(),
                "https://static-cdn.jtvnw.net/l.png".to_string(),
            ),
            (
                "earlysalty".to_string(),
                "https://static-cdn.jtvnw.net/e.png".to_string(),
            ),
        ]);
        set_avatars(&mut block, &avatars);
        assert_eq!(
            block["top_channels"][0]["avatar_url"],
            "https://static-cdn.jtvnw.net/l.png"
        );
        assert!(block["top_channels"][1].get("avatar_url").is_none());
        assert_eq!(
            block["as_streamer"]["top_chatters"][0]["avatar_url"],
            "https://static-cdn.jtvnw.net/e.png"
        );
    }
}
