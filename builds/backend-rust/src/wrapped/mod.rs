mod cache;
mod discord;
mod matches;
mod payload;
mod twitch;

use std::{net::SocketAddr, time::Duration};

use chrono::{DateTime, Datelike, Utc};
use chrono_tz::{Europe::Berlin, Tz};

use axum::{
    extract::{ConnectInfo, Query, State},
    http::{header, HeaderMap, HeaderValue},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};
use tokio::sync::Semaphore;

use crate::{
    app::AppState,
    auth::{self, User},
    error::{AppError, AppResult},
};

const FIRST_YEAR: i32 = 2026;
const OPENS_IN_MONTH: u32 = 11;
const COLD_BUILD_LIMIT: usize = 2;
const COLD_BUILD_WAIT: Duration = Duration::from_secs(20);
const PURGE_INTERVAL: Duration = Duration::from_secs(5 * 60);
const PRECOMPUTE_INTERVAL: Duration = Duration::from_secs(10 * 60);

static COLD_BUILDS: Semaphore = Semaphore::const_new(COLD_BUILD_LIMIT);

#[derive(Deserialize)]
pub struct WrappedQuery {
    year: Option<i32>,
}

pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Query(query): Query<WrappedQuery>,
) -> AppResult<Response> {
    let user = auth::require_authenticated_user(&state, &headers, Some(peer)).await?;
    let discord_id = auth::parse_discord_user_id(&user.id)
        .map_err(|_| AppError::unauthorized("Not authenticated"))?;
    let latest = latest_year(Utc::now().with_timezone(&Berlin));
    let Some(year) = resolve_year(query.year, latest) else {
        return Err(AppError::not_found("Für dieses Jahr gibt es kein Wrapped."));
    };
    let body = wrapped_for(&state, &user, discord_id, year).await?;
    let mut response = Json(body).into_response();
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    Ok(response)
}

fn latest_year(now: DateTime<Tz>) -> i32 {
    if now.month() >= OPENS_IN_MONTH {
        now.year()
    } else {
        now.year() - 1
    }
}

fn resolve_year(requested: Option<i32>, latest: i32) -> Option<i32> {
    let year = requested.unwrap_or(latest);
    (FIRST_YEAR..=latest).contains(&year).then_some(year)
}

async fn wrapped_for(
    state: &AppState,
    user: &User,
    discord_id: i64,
    year: i32,
) -> AppResult<Value> {
    if cache::subject_opted_out(&state.pool, discord_id).await? {
        cache::forget_subject(&state.pool, discord_id).await?;
        return Ok(payload::opted_out(year));
    }
    if let Some(cached) = cache::fresh_payload(&state.pool, discord_id, year).await? {
        return Ok(cached);
    }
    let _permit = tokio::time::timeout(COLD_BUILD_WAIT, COLD_BUILDS.acquire())
        .await
        .ok()
        .and_then(Result::ok)
        .ok_or_else(|| {
            AppError::service_unavailable(
                "Gerade öffnen sehr viele ihr Wrapped. Versuch es gleich nochmal.",
            )
        })?;
    if let Some(cached) = cache::fresh_payload(&state.pool, discord_id, year).await? {
        return Ok(cached);
    }
    let (built, complete) = build(state, user, discord_id, year).await?;
    let built = match (built, complete) {
        (Some(built), _) => built,
        (None, true) => {
            return Err(AppError::not_found(
                "Für dieses Jahr liegen zu wenig Aktivitätsdaten vor.",
            ))
        }
        (None, false) => {
            return Err(AppError::service_unavailable(
                "Dein Wrapped konnte gerade nicht vollständig geladen werden.",
            ))
        }
    };
    if complete {
        cache::store_payload(
            &state.pool,
            discord_id,
            year,
            &built.payload,
            &built.person_ids,
        )
        .await?;
    }
    Ok(built.payload)
}

async fn build(
    state: &AppState,
    user: &User,
    discord_id: i64,
    year: i32,
) -> AppResult<(Option<payload::Built>, bool)> {
    let twitch_link = twitch::link(&state.pool, discord_id).await?;
    let steam_account = matches::steam_account(&state.pool, discord_id).await?;
    let (discord, community, twitch, deadlock) = tokio::join!(
        discord::load(&state.pool, discord_id, year),
        cache::community(state, year),
        personal_twitch(state, discord_id, twitch_link.as_ref(), year),
        matches::deadlock_block(state, steam_account, year),
    );
    let community = community?;
    let deadlock = deadlock?;
    let complete = community.complete && twitch.complete && deadlock.complete;
    let built = payload::assemble(payload::Parts {
        year,
        discord_id,
        session_name: &user.display_name,
        session_avatar: user.avatar_url.as_deref(),
        discord: discord?,
        community: community.payload,
        twitch: twitch.block,
        twitch_person_ids: twitch.person_ids,
        deadlock: deadlock.block,
        links: payload::Links {
            twitch: twitch_link.is_some(),
            steam: steam_account.is_some(),
        },
    });
    Ok((built, complete))
}

struct PersonalTwitch {
    block: Option<Value>,
    person_ids: Vec<i64>,
    complete: bool,
}

async fn personal_twitch(
    state: &AppState,
    discord_id: i64,
    link: Option<&twitch::TwitchLink>,
    year: i32,
) -> PersonalTwitch {
    let shown = match twitch::personal(state, discord_id, link, year).await {
        Ok(Some(mut block)) => {
            twitch::attach_avatars(state, &mut block).await;
            twitch::linked_discord_ids(&state.pool, &block)
                .await
                .map(|person_ids| (Some(block), person_ids))
        }
        Ok(None) => Ok((None, Vec::new())),
        Err(error) => Err(error),
    };
    match shown {
        Ok((block, person_ids)) => PersonalTwitch {
            block,
            person_ids,
            complete: true,
        },
        Err(error) => {
            tracing::warn!(?error, "wrapped personal twitch failed");
            PersonalTwitch {
                block: None,
                person_ids: Vec::new(),
                complete: false,
            }
        }
    }
}

pub async fn purge_cache(pool: &PgPool) -> AppResult<()> {
    cache::purge(pool).await
}

pub fn spawn_cache_purge(pool: PgPool) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(PURGE_INTERVAL);
        loop {
            interval.tick().await;
            if let Err(error) = purge_cache(&pool).await {
                tracing::warn!(?error, "wrapped cache purge failed");
            }
        }
    });
}

pub fn spawn_precompute(state: AppState) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(PRECOMPUTE_INTERVAL);
        loop {
            interval.tick().await;
            let year = latest_year(Utc::now().with_timezone(&Berlin));
            if let Err(error) = cache::refresh_community(&state, year).await {
                tracing::warn!(?error, "wrapped community precompute failed");
            }
            if let Err(error) = twitch::precompute(&state, year).await {
                tracing::warn!(?error, "wrapped twitch precompute failed");
            }
        }
    });
}

async fn read_only_tx(pool: &PgPool) -> AppResult<Transaction<'static, Postgres>> {
    let mut tx = pool.begin().await?;
    for statement in [
        "SET TRANSACTION READ ONLY",
        "SET LOCAL TIME ZONE 'Europe/Berlin'",
        "SET LOCAL statement_timeout = '20s'",
    ] {
        sqlx::query(statement).execute(&mut *tx).await?;
    }
    Ok(tx)
}

#[cfg(test)]
mod tests {
    use super::{latest_year, resolve_year};
    use chrono::TimeZone;
    use chrono_tz::Europe::Berlin;

    fn berlin(y: i32, m: u32, d: u32, h: u32) -> chrono::DateTime<chrono_tz::Tz> {
        Berlin
            .with_ymd_and_hms(y, m, d, h, 0, 0)
            .single()
            .expect("valid Berlin time")
    }

    #[test]
    fn a_year_opens_on_the_first_of_november_berlin_time() {
        assert_eq!(latest_year(berlin(2027, 10, 31, 23)), 2026);
        assert_eq!(latest_year(berlin(2027, 11, 1, 0)), 2027);
        assert_eq!(latest_year(berlin(2027, 12, 31, 23)), 2027);
        assert_eq!(latest_year(berlin(2028, 1, 1, 0)), 2027);
    }

    #[test]
    fn earlier_years_stay_open_and_others_are_refused() {
        assert_eq!(resolve_year(None, 2027), Some(2027));
        assert_eq!(resolve_year(Some(2026), 2027), Some(2026));
        assert_eq!(resolve_year(Some(2028), 2027), None);
        assert_eq!(resolve_year(Some(2025), 2027), None);
        assert_eq!(resolve_year(Some(0), 2026), None);
        assert_eq!(resolve_year(None, 2025), None);
    }
}
