use serde_json::Value;
use sqlx::PgPool;
use tokio::sync::Semaphore;

use crate::{app::AppState, error::AppResult};

const PERSONAL: &str = include_str!("sql/twitch_personal.sql");
const COMMUNITY: &str = include_str!("sql/twitch_community.sql");

static TWITCH_SLOT: Semaphore = Semaphore::const_new(1);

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

pub async fn personal(
    state: &AppState,
    link: Option<&TwitchLink>,
    year: i32,
) -> AppResult<Option<Value>> {
    let (Some(link), Some(twitch_pool)) = (link, state.twitch_pool.as_ref()) else {
        return Ok(None);
    };
    let excluded = excluded_logins(&state.pool).await?;
    let _slot = TWITCH_SLOT.acquire().await.ok();
    let mut tx = super::read_only_tx(twitch_pool).await?;
    let block: Value = sqlx::query_scalar(PERSONAL)
        .bind(&link.login)
        .bind(year)
        .bind(&excluded)
        .bind(&link.user_id)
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

fn shown_logins(block: &Value) -> Vec<String> {
    let channels = block.pointer("/top_channels").and_then(Value::as_array);
    let chatters = block
        .pointer("/as_streamer/top_chatters")
        .and_then(Value::as_array);
    channels
        .into_iter()
        .chain(chatters)
        .flatten()
        .filter_map(|entry| entry.get("name").and_then(Value::as_str))
        .map(str::to_lowercase)
        .collect()
}
