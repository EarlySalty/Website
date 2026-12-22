use serde_json::Value;
use sqlx::PgPool;
use tokio::sync::Mutex;

use crate::{agent, app::AppState, error::AppResult};

use super::{discord, matches, twitch};

const PAYLOAD_TTL: &str = "15 minutes";
const MATCH_RETENTION: &str = "7 days";
const CHANNELS_TTL: &str = "1 hour";

static COMMUNITY_REFRESH: Mutex<()> = Mutex::const_new(());

pub async fn subject_opted_out(pool: &PgPool, discord_id: i64) -> AppResult<bool> {
    let opted_out: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM core.user_privacy \
         WHERE user_id = $1 AND (opted_out OR deleted_at IS NOT NULL))",
    )
    .bind(discord_id)
    .fetch_one(pool)
    .await?;
    Ok(opted_out)
}

pub async fn forget_subject(pool: &PgPool, discord_id: i64) -> AppResult<()> {
    if agent::is_agent() {
        return Ok(());
    }
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM website_wrapped.payloads WHERE discord_id = $1")
        .bind(discord_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM website_wrapped.twitch_channels WHERE discord_id = $1")
        .bind(discord_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(&format!(
        "DELETE FROM website_wrapped.match_history \
         WHERE account_id IN (SELECT a.account_id FROM ({}) a WHERE a.discord_id = $1)",
        matches::STEAM_ACCOUNTS
    ))
    .bind(discord_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn purge(pool: &PgPool) -> AppResult<()> {
    sqlx::query(&format!(
        "DELETE FROM website_wrapped.payloads w \
         WHERE w.computed_at < now() - interval '{PAYLOAD_TTL}' \
            OR EXISTS (SELECT 1 FROM core.user_privacy p \
                       WHERE (p.user_id = w.discord_id OR p.user_id = ANY(w.person_ids)) \
                         AND (p.opted_out OR p.deleted_at IS NOT NULL))"
    ))
    .execute(pool)
    .await?;
    sqlx::query(&format!(
        "DELETE FROM website_wrapped.match_history m \
         WHERE m.fetched_at < now() - interval '{MATCH_RETENTION}' \
            OR m.account_id IN (SELECT a.account_id FROM ({}) a \
                                JOIN core.user_privacy p ON p.user_id = a.discord_id \
                                WHERE p.opted_out OR p.deleted_at IS NOT NULL)",
        matches::STEAM_ACCOUNTS
    ))
    .execute(pool)
    .await?;
    sqlx::query(&format!(
        "DELETE FROM website_wrapped.twitch_channels t \
         WHERE t.computed_at < now() - interval '{CHANNELS_TTL}' \
            OR EXISTS (SELECT 1 FROM core.user_privacy p \
                       WHERE p.user_id = t.discord_id \
                         AND (p.opted_out OR p.deleted_at IS NOT NULL))"
    ))
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn fresh_channels(
    pool: &PgPool,
    discord_id: i64,
    year: i32,
    login: &str,
) -> AppResult<Option<Value>> {
    let channels: Option<Value> = sqlx::query_scalar(&format!(
        "SELECT channels FROM website_wrapped.twitch_channels \
         WHERE discord_id = $1 AND year = $2 AND login = $3 \
           AND computed_at > now() - interval '{CHANNELS_TTL}'"
    ))
    .bind(discord_id)
    .bind(year)
    .bind(login)
    .fetch_optional(pool)
    .await?;
    Ok(channels)
}

pub async fn store_channels(
    pool: &PgPool,
    discord_id: i64,
    year: i32,
    login: &str,
    channels: &Value,
) -> AppResult<()> {
    if agent::is_agent() {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO website_wrapped.twitch_channels (discord_id, year, login, channels, computed_at) \
         VALUES ($1, $2, $3, $4, now()) \
         ON CONFLICT (discord_id, year) DO UPDATE \
         SET login = EXCLUDED.login, channels = EXCLUDED.channels, computed_at = now()",
    )
    .bind(discord_id)
    .bind(year)
    .bind(login)
    .bind(channels)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn fresh_payload(pool: &PgPool, discord_id: i64, year: i32) -> AppResult<Option<Value>> {
    let payload: Option<Value> = sqlx::query_scalar(&format!(
        "SELECT w.payload FROM website_wrapped.payloads w \
         WHERE w.discord_id = $1 AND w.year = $2 \
           AND w.computed_at > now() - interval '{PAYLOAD_TTL}' \
           AND NOT EXISTS (SELECT 1 FROM core.user_privacy p \
                           WHERE p.user_id = ANY(w.person_ids) \
                             AND (p.opted_out OR p.deleted_at IS NOT NULL))"
    ))
    .bind(discord_id)
    .bind(year)
    .fetch_optional(pool)
    .await?;
    Ok(payload)
}

pub async fn store_payload(
    pool: &PgPool,
    discord_id: i64,
    year: i32,
    payload: &Value,
    person_ids: &[i64],
) -> AppResult<()> {
    if agent::is_agent() {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO website_wrapped.payloads (discord_id, year, payload, person_ids, computed_at) \
         VALUES ($1, $2, $3, $4, now()) \
         ON CONFLICT (discord_id, year) DO UPDATE \
         SET payload = EXCLUDED.payload, person_ids = EXCLUDED.person_ids, computed_at = now()",
    )
    .bind(discord_id)
    .bind(year)
    .bind(payload)
    .bind(person_ids)
    .execute(pool)
    .await?;
    Ok(())
}

pub struct Community {
    pub payload: Value,
    pub complete: bool,
}

pub async fn community(state: &AppState, year: i32) -> AppResult<Community> {
    if let Some(cached) = fresh_community(&state.pool, year).await? {
        return Ok(Community {
            payload: cached,
            complete: true,
        });
    }
    let _guard = COMMUNITY_REFRESH.lock().await;
    if let Some(cached) = fresh_community(&state.pool, year).await? {
        return Ok(Community {
            payload: cached,
            complete: true,
        });
    }
    build_community(state, year).await
}

pub async fn refresh_community(state: &AppState, year: i32) -> AppResult<()> {
    let _guard = COMMUNITY_REFRESH.lock().await;
    build_community(state, year).await?;
    Ok(())
}

async fn build_community(state: &AppState, year: i32) -> AppResult<Community> {
    let mut community = discord::community(&state.pool, year).await?;
    let twitch = match twitch::community(state, year).await {
        Ok(twitch) => twitch,
        Err(error) => {
            tracing::warn!(?error, "wrapped twitch community failed");
            return Ok(Community {
                payload: community,
                complete: false,
            });
        }
    };
    if let (Some(target), Some(Value::Object(extra))) = (community.as_object_mut(), twitch) {
        target.extend(extra);
    }
    if !agent::is_agent() {
        sqlx::query(
        "INSERT INTO website_wrapped.community (year, payload, computed_at) VALUES ($1, $2, now()) \
         ON CONFLICT (year) DO UPDATE SET payload = EXCLUDED.payload, computed_at = now()",
    )
    .bind(year)
    .bind(&community)
    .execute(&state.pool)
    .await?;
    }
    Ok(Community {
        payload: community,
        complete: true,
    })
}

async fn fresh_community(pool: &PgPool, year: i32) -> AppResult<Option<Value>> {
    let payload: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM website_wrapped.community \
         WHERE year = $1 AND computed_at > now() - interval '15 minutes'",
    )
    .bind(year)
    .fetch_optional(pool)
    .await?;
    Ok(payload)
}

pub struct CachedMatches {
    pub matches: Value,
    pub fresh: bool,
}

pub async fn matches(
    pool: &PgPool,
    account_id: i64,
    year: i32,
) -> AppResult<Option<CachedMatches>> {
    let row: Option<(Value, bool)> = sqlx::query_as(
        "SELECT matches, fetched_at > now() - interval '6 hours' FROM website_wrapped.match_history \
         WHERE account_id = $1 AND year = $2",
    )
    .bind(account_id)
    .bind(year)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|(matches, fresh)| CachedMatches { matches, fresh }))
}

pub async fn store_matches(
    pool: &PgPool,
    account_id: i64,
    year: i32,
    matches: &Value,
) -> AppResult<()> {
    if agent::is_agent() {
        return Ok(());
    }
    sqlx::query(
        "INSERT INTO website_wrapped.match_history (account_id, year, matches, fetched_at) \
         VALUES ($1, $2, $3, now()) \
         ON CONFLICT (account_id, year) DO UPDATE SET matches = EXCLUDED.matches, fetched_at = now()",
    )
    .bind(account_id)
    .bind(year)
    .bind(matches)
    .execute(pool)
    .await?;
    Ok(())
}
