use serde_json::Value;
use sqlx::PgPool;

use crate::{error::AppResult, routes::platform::COMMUNITY_GUILD_ID};

const VISIBILITY: &str = include_str!("sql/visibility.sql");
const VOICE: &str = include_str!("sql/voice.sql");
const TEXT: &str = include_str!("sql/text.sql");
const PROFILE: &str = include_str!("sql/profile.sql");
const COMMUNITY: &str = include_str!("sql/community.sql");
const COVERAGE: &str = include_str!("sql/coverage.sql");
const LIVE_CAPTURE_START: (i32, u32, u32) = (2026, 7, 2);

pub struct DiscordData {
    pub profile: Value,
    pub voice: Value,
    pub text: Value,
}

pub fn guild_id() -> i64 {
    COMMUNITY_GUILD_ID as i64
}

pub async fn load(pool: &PgPool, discord_id: i64, year: i32) -> AppResult<DiscordData> {
    let mut tx = super::read_only_tx(pool).await?;
    let channels: Vec<(i64, bool)> = sqlx::query_as(VISIBILITY)
        .bind(guild_id())
        .fetch_all(&mut *tx)
        .await?;
    let (public, private) = split_by_visibility(channels);
    let cov = events_cover_year(&mut tx, year).await?;
    let voice: Value = sqlx::query_scalar(VOICE)
        .bind(discord_id)
        .bind(year)
        .bind(guild_id())
        .bind(&private)
        .fetch_one(&mut *tx)
        .await?;
    let text: Value = sqlx::query_scalar(TEXT)
        .bind(discord_id)
        .bind(year)
        .bind(guild_id())
        .bind(&public)
        .bind(cov)
        .fetch_one(&mut *tx)
        .await?;
    let profile: Value = sqlx::query_scalar(PROFILE)
        .bind(discord_id)
        .bind(year)
        .bind(guild_id())
        .bind(cov)
        .fetch_one(&mut *tx)
        .await?;
    tx.rollback().await?;
    Ok(DiscordData {
        profile,
        voice,
        text,
    })
}

pub async fn community(pool: &PgPool, year: i32) -> AppResult<Value> {
    let mut tx = super::read_only_tx(pool).await?;
    let cov = events_cover_year(&mut tx, year).await?;
    let community: Value = sqlx::query_scalar(COMMUNITY)
        .bind(year)
        .bind(guild_id())
        .bind(cov)
        .fetch_one(&mut *tx)
        .await?;
    tx.rollback().await?;
    Ok(community)
}

async fn events_cover_year(tx: &mut sqlx::PgConnection, year: i32) -> AppResult<bool> {
    let backfill_complete: bool = sqlx::query_scalar(COVERAGE)
        .bind(year)
        .bind(guild_id())
        .fetch_one(tx)
        .await?;
    Ok(events_complete(year, backfill_complete))
}

fn events_complete(year: i32, backfill_complete: bool) -> bool {
    (year, 1, 1) >= LIVE_CAPTURE_START || backfill_complete
}

fn split_by_visibility(channels: Vec<(i64, bool)>) -> (Vec<i64>, Vec<i64>) {
    let (public, private): (Vec<_>, Vec<_>) =
        channels.into_iter().partition(|(_, visible)| *visible);
    (
        public.into_iter().map(|(id, _)| id).collect(),
        private.into_iter().map(|(id, _)| id).collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::events_complete;

    #[test]
    fn nur_2026_faellt_ohne_vollstaendigen_backfill_auf_den_zaehler_zurueck() {
        assert!(!events_complete(2026, false));
        assert!(events_complete(2026, true));
        assert!(events_complete(2027, false));
        assert!(events_complete(2027, true));
        assert!(events_complete(2030, false));
    }
}
