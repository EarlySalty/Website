mod cache;
mod discord;
mod matches;
mod payload;
mod twitch;

use std::net::SocketAddr;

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

const SUPPORTED_YEAR: i32 = 2026;
const COLD_BUILD_LIMIT: usize = 2;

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
    let year = query.year.unwrap_or(SUPPORTED_YEAR);
    if year != SUPPORTED_YEAR {
        return Err(AppError::not_found("Für dieses Jahr gibt es kein Wrapped."));
    }
    let body = wrapped_for(&state, &user, discord_id, year).await?;
    let mut response = Json(body).into_response();
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    Ok(response)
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
    let _permit = COLD_BUILDS
        .acquire()
        .await
        .map_err(|_| AppError::service_unavailable("Wrapped ist gerade nicht verfügbar."))?;
    if let Some(cached) = cache::fresh_payload(&state.pool, discord_id, year).await? {
        return Ok(cached);
    }
    let built = build(state, user, discord_id, year).await?.ok_or_else(|| {
        AppError::not_found("Für dieses Jahr liegen zu wenig Aktivitätsdaten vor.")
    })?;
    cache::store_payload(
        &state.pool,
        discord_id,
        year,
        &built.payload,
        &built.person_ids,
    )
    .await?;
    Ok(built.payload)
}

async fn build(
    state: &AppState,
    user: &User,
    discord_id: i64,
    year: i32,
) -> AppResult<Option<payload::Built>> {
    let twitch_link = twitch::link(&state.pool, discord_id).await?;
    let steam_account = matches::steam_account(&state.pool, discord_id).await?;
    let (discord, community, twitch, deadlock) = tokio::join!(
        discord::load(&state.pool, discord_id, year),
        cache::community(state, year),
        twitch::personal(state, twitch_link.as_ref(), year),
        matches::deadlock_block(state, steam_account, year),
    );
    let twitch = twitch?;
    let twitch_person_ids = match &twitch {
        Some(block) => twitch::linked_discord_ids(&state.pool, block).await?,
        None => Vec::new(),
    };
    Ok(payload::assemble(payload::Parts {
        discord_id,
        session_name: &user.display_name,
        session_avatar: user.avatar_url.as_deref(),
        discord: discord?,
        community: community?,
        twitch,
        twitch_person_ids,
        deadlock: deadlock?,
        links: payload::Links {
            twitch: twitch_link.is_some(),
            steam: steam_account.is_some(),
        },
    }))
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
