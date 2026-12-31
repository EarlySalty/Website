use std::net::SocketAddr;

use axum::{
    extract::{ConnectInfo, Query, State},
    http::{header, HeaderMap, HeaderName, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    app::AppState,
    auth, config,
    error::{AppError, AppResult},
    http, ids, upstream_log,
};

const DEFAULT_DELEGATED_LOGIN_TTL_SECONDS: i64 = 6 * 60 * 60;
const MAX_OPEN_LOGIN_ATTEMPTS: usize = 10;
const CENTRAL_AUTH_SOURCE: &str = "central auth";
const LOGIN_PAGE_CSP: &str = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

#[derive(Deserialize)]
pub struct LoginQuery {
    next: Option<String>,
}

#[derive(Deserialize)]
pub struct CallbackQuery {
    state_id: Option<String>,
}

struct AttemptCookie {
    cookie_name: String,
    state_id: String,
    browser_token: String,
    next: String,
    iat: i64,
    order: usize,
}

enum ConsumeFailure {
    BrowserMismatch,
    TooManyAttempts,
    Cancelled { origin_state_id: Option<String> },
    ExpiredOrUsed,
    OAuthFailed { origin_state_id: Option<String> },
    ServiceUnavailable,
}

fn verified_attempts(state: &AppState, headers: &HeaderMap, fallback: &str) -> Vec<AttemptCookie> {
    let prefix = state.auth.pre_auth_cookie_name();
    let mut attempts = Vec::new();
    for (order, (cookie_name, token)) in auth::cookie_pairs(headers).into_iter().enumerate() {
        if !auth::is_attempt_cookie_name(&cookie_name, prefix) {
            continue;
        }
        let Some(claims) = state.auth.decode_jwt(&token) else {
            continue;
        };
        if claims.kind.as_deref() != Some("pre_auth") {
            continue;
        }
        let Some(browser_token) = claims
            .browser_token
            .as_deref()
            .map(str::trim)
            .filter(|value| auth::is_browser_token(value))
            .map(str::to_string)
        else {
            continue;
        };
        let Some(state_id) = claims
            .state_id
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
        else {
            continue;
        };
        if auth::attempt_cookie_name(prefix, &state_id) != cookie_name {
            continue;
        }
        let next = auth::normalize_redirect_path(claims.next.as_deref(), fallback);
        attempts.push(AttemptCookie {
            cookie_name,
            state_id,
            browser_token,
            next,
            iat: claims.iat,
            order,
        });
    }
    attempts.sort_by(|a, b| b.iat.cmp(&a.iat).then_with(|| b.order.cmp(&a.order)));
    attempts
}

fn collect_browser_tokens(attempts: &[AttemptCookie]) -> Vec<String> {
    let mut tokens = Vec::new();
    for attempt in attempts {
        if !tokens
            .iter()
            .any(|existing| existing == &attempt.browser_token)
        {
            tokens.push(attempt.browser_token.clone());
        }
    }
    tokens
}

fn callback_return_path(
    attempts: &[AttemptCookie],
    origin_state_id: Option<&str>,
    service_next: Option<&str>,
    fallback: &str,
) -> String {
    let attempt_path = origin_state_id
        .and_then(|origin| attempts.iter().find(|entry| entry.state_id == origin))
        .or_else(|| attempts.first())
        .map(|entry| entry.next.as_str())
        .unwrap_or(fallback);
    auth::normalize_redirect_path(service_next, attempt_path)
}

fn stale_attempt_cookies_to_clear(
    state: &AppState,
    headers: &HeaderMap,
    fallback: &str,
    new_cookie_name: &str,
) -> Vec<String> {
    let all_names: Vec<String> = attempt_cookie_names(state, headers)
        .into_iter()
        .filter(|name| name != new_cookie_name)
        .collect();
    if all_names.len() < MAX_OPEN_LOGIN_ATTEMPTS {
        return Vec::new();
    }
    let mut verified_names = Vec::new();
    for attempt in verified_attempts(state, headers, fallback) {
        if attempt.cookie_name != new_cookie_name
            && !verified_names
                .iter()
                .any(|existing| existing == &attempt.cookie_name)
        {
            verified_names.push(attempt.cookie_name);
        }
    }
    let mut to_clear: Vec<String> = all_names
        .into_iter()
        .filter(|name| !verified_names.iter().any(|verified| verified == name))
        .collect();
    let keep = MAX_OPEN_LOGIN_ATTEMPTS - 1;
    if verified_names.len() > keep {
        to_clear.extend(verified_names.into_iter().skip(keep));
    }
    to_clear
}

fn attempt_cookie_names(state: &AppState, headers: &HeaderMap) -> Vec<String> {
    let prefix = state.auth.pre_auth_cookie_name();
    let mut names = Vec::new();
    for (name, _) in auth::cookie_pairs(headers) {
        if auth::is_attempt_cookie_name(&name, prefix)
            && !names.iter().any(|existing| existing == &name)
        {
            names.push(name);
        }
    }
    names
}

fn clear_origin_cookie(
    state: &AppState,
    request_headers: &HeaderMap,
    mut response: Response,
    origin_state_id: Option<&str>,
) -> Response {
    if let Some(origin) = origin_state_id
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let name = auth::attempt_cookie_name(state.auth.pre_auth_cookie_name(), origin);
        for cookie in auth::clear_cookie_variants(state, request_headers, &name) {
            auth::append_cookie(response.headers_mut(), cookie);
        }
    }
    response
}

fn login_retry_href(next_path: &str) -> String {
    let encoded: String = url::form_urlencoded::byte_serialize(next_path.as_bytes()).collect();
    format!("/api/auth/discord/login?next={encoded}")
}

fn html_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn login_error_page(status: StatusCode, heading: &str, message: &str, next_path: &str) -> Response {
    let safe_next = auth::normalize_redirect_path(Some(next_path), "/");
    let retry_href = html_escape(&login_retry_href(&safe_next));
    let back_href = html_escape(&safe_next);
    let heading = html_escape(heading);
    let message = html_escape(message);
    let html = format!(
        "<!doctype html>\
<html lang=\"de\">\
<head>\
<meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
<meta name=\"robots\" content=\"noindex, nofollow\">\
<title>{heading} | Deutsche Deadlock Community</title>\
<style>\
:root{{--ink:#0b0b0b;--panel:#161616;--bone:#f2eee6;--bone-dim:#b5aea2;--gold:#c8a86b;--gold-bright:#efd49d;--line:rgba(201,168,106,.34)}}\
*,*::before,*::after{{box-sizing:border-box}}\
html,body{{margin:0;min-height:100vh;background:radial-gradient(100% 60% at 50% -5%,rgba(201,168,106,.12),transparent 60%),linear-gradient(180deg,#0e0d0c,#0b0b0b 45%,#080808);color:var(--bone);font-family:\"Manrope\",\"Segoe UI\",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}}\
body{{display:flex;align-items:center;justify-content:center;padding:1.25rem;line-height:1.55}}\
main{{width:100%;max-width:34rem;background:rgba(22,22,22,.94);border:1px solid var(--line);border-radius:14px;padding:1.75rem 1.5rem;box-shadow:0 26px 70px rgba(0,0,0,.56);overflow-wrap:anywhere}}\
.kicker{{margin:0 0 .5rem;font-size:.75rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--gold)}}\
h1{{margin:0 0 1rem;font-family:'Manrope','Segoe UI',system-ui,sans-serif;font-size:clamp(1.45rem,4.5vw,1.9rem);line-height:1.2;color:var(--bone)}}\
.message{{margin:0 0 1.5rem;font-size:1rem;color:var(--bone-dim)}}\
.actions{{display:flex;flex-wrap:wrap;gap:.75rem}}\
.btn{{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.65rem 1.15rem;border-radius:9px;font-size:.92rem;font-weight:700;text-decoration:none;border:1px solid transparent;transition:background-color .15s ease,border-color .15s ease,color .15s ease}}\
.btn.primary{{background:var(--gold);color:#0b0b0b}}\
.btn.primary:hover{{background:var(--gold-bright)}}\
.btn.secondary{{background:transparent;color:var(--bone);border-color:var(--line)}}\
.btn.secondary:hover{{border-color:var(--gold);color:var(--gold-bright)}}\
.btn:focus-visible{{outline:2px solid var(--gold-bright);outline-offset:2px}}\
@media (min-width:640px){{main{{padding:2.25rem 2.25rem}}}}\
@media (max-width:440px){{.actions{{flex-direction:column}}.btn{{width:100%}}}}\
</style>\
</head>\
<body>\
<main>\
<p class=\"kicker\">Deutsche Deadlock Community</p>\
<h1>{heading}</h1>\
<p class=\"message\">{message}</p>\
<div class=\"actions\">\
<a class=\"btn primary\" href=\"{retry_href}\">Erneut anmelden</a>\
<a class=\"btn secondary\" href=\"{back_href}\">Zurück zur Seite</a>\
</div>\
</main>\
</body>\
</html>"
    );
    (
        status,
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, LOGIN_PAGE_CSP),
            (HeaderName::from_static("x-robots-tag"), "noindex, nofollow"),
        ],
        html,
    )
        .into_response()
}

pub async fn discord_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<LoginQuery>,
) -> AppResult<Response> {
    let fallback = auth::default_redirect_path(&headers);
    let next_path = auth::normalize_redirect_path(query.next.as_deref(), &fallback);
    let Ok(callback_url) = auth::build_callback_url(&state, &headers) else {
        return Ok(login_error_page(
            StatusCode::SERVICE_UNAVAILABLE,
            "Anmeldung nicht eingerichtet",
            "Die Anmeldung ist gerade nicht vollständig eingerichtet. Bitte versuche es später erneut.",
            &next_path,
        ));
    };

    let browser_token = ids::token_urlsafe(32);

    let Ok(data) = call_dashboard_api(
        &state,
        "/internal/v1/discord/initiate",
        json!({
            "scope": "identify",
            "redirect_after": callback_url,
            "requesting_service": "builds",
            "browser_token": browser_token,
            "metadata": { "site": "builds", "next": next_path },
        }),
    )
    .await
    else {
        return Ok(login_error_page(
            StatusCode::SERVICE_UNAVAILABLE,
            "Anmeldung gerade nicht erreichbar",
            "Der Anmeldedienst ist kurzzeitig nicht erreichbar. Bitte versuche es gleich noch einmal.",
            &next_path,
        ));
    };

    let Some(authorize_url) = data
        .get("authorize_url")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
    else {
        return Ok(login_error_page(
            StatusCode::SERVICE_UNAVAILABLE,
            "Anmeldung fehlgeschlagen",
            "Der Anmeldedienst hat eine unvollständige Antwort geliefert. Bitte versuche es erneut.",
            &next_path,
        ));
    };
    let Some(state_id) = data
        .get("state_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
    else {
        return Ok(login_error_page(
            StatusCode::SERVICE_UNAVAILABLE,
            "Anmeldung fehlgeschlagen",
            "Der Anmeldedienst hat eine unvollständige Antwort geliefert. Bitte versuche es erneut.",
            &next_path,
        ));
    };

    let ttl_seconds = data
        .get("state_ttl_seconds")
        .and_then(Value::as_i64)
        .filter(|&ttl| ttl > 0)
        .unwrap_or(DEFAULT_DELEGATED_LOGIN_TTL_SECONDS);
    let Ok(token) =
        state
            .auth
            .create_login_browser_jwt(state_id, &browser_token, &next_path, ttl_seconds)
    else {
        return Ok(login_error_page(
            StatusCode::SERVICE_UNAVAILABLE,
            "Anmeldung nicht eingerichtet",
            "Die Anmeldung ist gerade nicht vollständig eingerichtet. Bitte versuche es später erneut.",
            &next_path,
        ));
    };
    let cookie_name = auth::attempt_cookie_name(state.auth.pre_auth_cookie_name(), state_id);
    let mut response_headers = HeaderMap::new();
    for stale in stale_attempt_cookies_to_clear(&state, &headers, &fallback, &cookie_name) {
        for cookie in auth::clear_cookie_variants(&state, &headers, &stale) {
            auth::append_cookie(&mut response_headers, cookie);
        }
    }
    auth::append_cookie(
        &mut response_headers,
        auth::set_cookie(&state, &headers, &cookie_name, &token, ttl_seconds),
    );
    Ok(http::redirect(authorize_url, response_headers))
}

pub async fn discord_callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CallbackQuery>,
) -> AppResult<Response> {
    let fallback = auth::default_redirect_path(&headers);
    let attempts = verified_attempts(&state, &headers, &fallback);
    let browser_tokens = collect_browser_tokens(&attempts);
    let default_return_path = callback_return_path(&attempts, None, None, &fallback);

    let state_id = query.state_id.unwrap_or_default().trim().to_string();
    if state_id.is_empty() {
        return Ok(login_error_page(
            StatusCode::BAD_REQUEST,
            "Anmeldung abgelaufen",
            "Der Anmeldelink ist unvollständig oder ungültig. Bitte starte die Anmeldung neu.",
            &default_return_path,
        ));
    }
    if browser_tokens.is_empty() {
        tracing::warn!("Discord-Login ohne Anmelde-Cookie dieses Browsers abgewiesen");
        return Ok(login_error_page(
            StatusCode::BAD_REQUEST,
            "Anmeldung nicht abgeschlossen",
            "Dein Browser hat kein gültiges Anmelde-Cookie mitgeschickt. Das passiert, wenn der Link in einem anderen Browser geöffnet wurde, Cookies blockiert sind oder die Anmeldung abgelaufen ist. Bitte starte die Anmeldung hier neu.",
            &default_return_path,
        ));
    }
    if browser_tokens.len() > auth::MAX_BROWSER_TOKENS {
        tracing::warn!(
            count = browser_tokens.len(),
            "Discord-Login wegen zu vieler offener Anmelde-Cookies abgewiesen"
        );
        return Ok(login_error_page(
            StatusCode::BAD_REQUEST,
            "Zu viele offene Anmeldeversuche",
            "In diesem Browser sind zu viele offene Anmelde-Cookies gespeichert. Bitte melde dich einmal ab oder lösche die Cookies für diese Seite und starte die Anmeldung neu.",
            &default_return_path,
        ));
    }

    let data = match consume_dashboard_result(&state, &state_id, &browser_tokens).await {
        Ok(data) => data,
        Err(ConsumeFailure::BrowserMismatch) => {
            tracing::warn!("Discord-Login gehört nicht zu diesem Browser und wurde abgewiesen");
            return Ok(login_error_page(
                StatusCode::BAD_REQUEST,
                "Anmeldung aus anderem Browser",
                "Diese Anmeldung wurde nicht in diesem Browser gestartet. Zu deiner Sicherheit wurde niemand angemeldet. Bitte starte die Anmeldung hier neu.",
                &default_return_path,
            ));
        }
        Err(ConsumeFailure::TooManyAttempts) => {
            return Ok(login_error_page(
                StatusCode::BAD_REQUEST,
                "Zu viele offene Anmeldeversuche",
                "In diesem Browser sind zu viele offene Anmelde-Cookies gespeichert. Bitte melde dich einmal ab oder lösche die Cookies für diese Seite und starte die Anmeldung neu.",
                &default_return_path,
            ));
        }
        Err(ConsumeFailure::Cancelled { origin_state_id }) => {
            let next_path =
                callback_return_path(&attempts, origin_state_id.as_deref(), None, &fallback);
            return Ok(clear_origin_cookie(
                &state,
                &headers,
                login_error_page(
                    StatusCode::BAD_REQUEST,
                    "Anmeldung abgebrochen",
                    "Du hast die Anmeldung über Discord abgebrochen. Du bist nicht angemeldet.",
                    &next_path,
                ),
                origin_state_id.as_deref(),
            ));
        }
        Err(ConsumeFailure::ExpiredOrUsed) => {
            return Ok(login_error_page(
                StatusCode::BAD_REQUEST,
                "Anmeldung abgelaufen",
                "Dieser Anmeldelink ist abgelaufen oder wurde bereits verwendet. Bitte starte die Anmeldung neu.",
                &default_return_path,
            ));
        }
        Err(ConsumeFailure::OAuthFailed { origin_state_id }) => {
            let next_path =
                callback_return_path(&attempts, origin_state_id.as_deref(), None, &fallback);
            return Ok(clear_origin_cookie(
                &state,
                &headers,
                login_error_page(
                    StatusCode::BAD_GATEWAY,
                    "Anmeldung fehlgeschlagen",
                    "Die Anmeldung über Discord hat nicht geklappt. Bitte versuche es erneut.",
                    &next_path,
                ),
                origin_state_id.as_deref(),
            ));
        }
        Err(ConsumeFailure::ServiceUnavailable) => {
            return Ok(login_error_page(
                StatusCode::SERVICE_UNAVAILABLE,
                "Anmeldung gerade nicht erreichbar",
                "Der Anmeldedienst ist kurzzeitig nicht erreichbar. Bitte versuche es gleich noch einmal.",
                &default_return_path,
            ));
        }
    };

    if data.get("browser_bound").and_then(Value::as_bool) != Some(true) {
        tracing::warn!("Discord-Login ohne bestätigte Browser-Bindung abgewiesen");
        return Ok(login_error_page(
            StatusCode::BAD_REQUEST,
            "Anmeldung nicht bestätigt",
            "Die Anmeldung konnte diesem Browser nicht sicher zugeordnet werden. Bitte starte die Anmeldung neu.",
            &default_return_path,
        ));
    }

    let origin_state_id = data
        .get("origin_state_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let service_next = data
        .get("service_metadata")
        .and_then(|meta| meta.get("next"))
        .and_then(Value::as_str);
    let final_next = callback_return_path(&attempts, origin_state_id, service_next, &fallback);

    let discord_id = data
        .get("discord_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_string();
    let discord_name = data
        .get("discord_name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_string();
    if discord_id.is_empty() || discord_name.is_empty() {
        return Ok(clear_origin_cookie(
            &state,
            &headers,
            login_error_page(
                StatusCode::BAD_GATEWAY,
                "Anmeldung fehlgeschlagen",
                "Dein Discord-Profil konnte nicht geladen werden. Bitte melde dich erneut an.",
                &final_next,
            ),
            origin_state_id,
        ));
    }
    let Ok(discord_user_id) = auth::parse_discord_user_id(&discord_id) else {
        return Ok(clear_origin_cookie(
            &state,
            &headers,
            login_error_page(
                StatusCode::BAD_GATEWAY,
                "Anmeldung fehlgeschlagen",
                "Dein Discord-Profil konnte nicht geladen werden. Bitte melde dich erneut an.",
                &final_next,
            ),
            origin_state_id,
        ));
    };
    let avatar = data.get("discord_avatar").and_then(Value::as_str);
    let role = match auth::upsert_meta_user(
        &state,
        discord_user_id,
        &discord_name,
        &discord_name,
        avatar,
    )
    .await
    {
        Ok(role) => role,
        Err(err) => {
            tracing::error!(?err, "Discord-Login konnte Nutzerprofil nicht speichern");
            return Ok(clear_origin_cookie(
                &state,
                &headers,
                login_error_page(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Anmeldung fehlgeschlagen",
                    "Deine Anmeldung konnte gerade nicht gespeichert werden. Bitte versuche es gleich noch einmal.",
                    &final_next,
                ),
                origin_state_id,
            ));
        }
    };
    let Ok(session) = state.auth.create_session_jwt(
        &discord_id,
        &discord_name,
        &role,
        Some(&discord_name),
        avatar,
    ) else {
        return Ok(clear_origin_cookie(
            &state,
            &headers,
            login_error_page(
                StatusCode::SERVICE_UNAVAILABLE,
                "Anmeldung fehlgeschlagen",
                "Deine Sitzung konnte gerade nicht erstellt werden. Bitte versuche es erneut.",
                &final_next,
            ),
            origin_state_id,
        ));
    };
    let mut response_headers = HeaderMap::new();
    auth::append_cookie(
        &mut response_headers,
        auth::set_cookie(
            &state,
            &headers,
            state.auth.session_cookie_name(),
            &session,
            state.cfg.session_ttl_seconds,
        ),
    );
    for legacy in ["auth_token"] {
        for cookie in auth::clear_cookie_variants(&state, &headers, legacy) {
            auth::append_cookie(&mut response_headers, cookie);
        }
    }
    Ok(clear_origin_cookie(
        &state,
        &headers,
        http::redirect(&final_next, response_headers),
        origin_state_id,
    ))
}

pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
) -> AppResult<Response> {
    let Some(user) = auth::current_user(&state, &headers, Some(peer)).await? else {
        return Ok(http::json(json!({ "user": null })));
    };
    let is_owner = auth::is_owner(&state, &user);
    let is_coach = user.role == "admin" || auth::is_active_coach(&state, &user.sub).await?;
    Ok(http::json(
        json!({ "user": auth::json_user(user, is_coach, is_owner) }),
    ))
}

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> AppResult<Response> {
    let mut response_headers = HeaderMap::new();
    for name in [
        state.auth.session_cookie_name(),
        state.auth.pre_auth_cookie_name(),
        &state.cfg.discord_role_connection_cookie_name,
        "auth_token",
    ] {
        for cookie in auth::clear_cookie_variants(&state, &headers, name) {
            auth::append_cookie(&mut response_headers, cookie);
        }
    }
    for name in attempt_cookie_names(&state, &headers) {
        for cookie in auth::clear_cookie_variants(&state, &headers, &name) {
            auth::append_cookie(&mut response_headers, cookie);
        }
    }
    Ok(http::no_content(response_headers))
}

fn internal_dashboard_token() -> Option<String> {
    config::first_env(&[
        "WEBSITE_INTERNAL_API_TOKEN",
        "TURNIER_INTERNAL_API_TOKEN",
        "MAIN_BOT_INTERNAL_TOKEN",
        "TWITCH_INTERNAL_API_TOKEN",
    ])
}

async fn consume_dashboard_result(
    state: &AppState,
    state_id: &str,
    browser_tokens: &[String],
) -> Result<Value, ConsumeFailure> {
    let Some(token) = internal_dashboard_token() else {
        return Err(ConsumeFailure::ServiceUnavailable);
    };
    let url = format!(
        "{}/internal/v1/discord/consume-result",
        state.cfg.dashboard_internal_api_base.trim_end_matches('/')
    );
    let response = state
        .http
        .post(url)
        .header("X-Internal-Token", token)
        .json(&json!({
            "state_id": state_id,
            "requesting_service": "builds",
            "browser_tokens": browser_tokens,
        }))
        .send()
        .await
        .map_err(|err| {
            upstream_log::warn_request_failed(CENTRAL_AUTH_SOURCE, err);
            ConsumeFailure::ServiceUnavailable
        })?;
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let parsed = serde_json::from_str::<Value>(&body).ok();
    if status != StatusCode::OK {
        upstream_log::warn_unexpected_status(CENTRAL_AUTH_SOURCE, status);
        let code = parsed
            .as_ref()
            .and_then(|v| v.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let origin_state_id = parsed
            .as_ref()
            .and_then(|v| v.get("origin_state_id"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string);
        return Err(match (status, code) {
            (StatusCode::FORBIDDEN, "browser_mismatch" | "service_mismatch") => {
                ConsumeFailure::BrowserMismatch
            }
            (StatusCode::BAD_REQUEST, "too_many_browser_tokens") => ConsumeFailure::TooManyAttempts,
            (StatusCode::BAD_REQUEST, "access_denied") => {
                ConsumeFailure::Cancelled { origin_state_id }
            }
            (StatusCode::NOT_FOUND | StatusCode::CONFLICT | StatusCode::ACCEPTED, _) => {
                ConsumeFailure::ExpiredOrUsed
            }
            (StatusCode::BAD_REQUEST, "missing_state_id") => ConsumeFailure::ExpiredOrUsed,
            (StatusCode::BAD_REQUEST | StatusCode::BAD_GATEWAY, _) => {
                ConsumeFailure::OAuthFailed { origin_state_id }
            }
            _ => ConsumeFailure::ServiceUnavailable,
        });
    }
    parsed
        .filter(Value::is_object)
        .ok_or(ConsumeFailure::ServiceUnavailable)
}

async fn call_dashboard_api(state: &AppState, path: &str, payload: Value) -> AppResult<Value> {
    let token = internal_dashboard_token().ok_or_else(|| {
        AppError::service_unavailable("Internal dashboard auth token is not configured")
    })?;

    let url = format!(
        "{}{}",
        state.cfg.dashboard_internal_api_base.trim_end_matches('/'),
        path
    );
    let response = state
        .http
        .post(url)
        .header("X-Internal-Token", token)
        .json(&payload)
        .send()
        .await
        .map_err(|err| {
            upstream_log::warn_request_failed(CENTRAL_AUTH_SOURCE, err);
            AppError::service_unavailable("Central auth service is not reachable")
        })?;

    if response.status() != StatusCode::OK {
        upstream_log::warn_unexpected_status(CENTRAL_AUTH_SOURCE, response.status());
        let detail = response
            .text()
            .await
            .unwrap_or_else(|_| "Central auth service rejected the request".to_string());
        let detail = detail.trim();
        return Err(AppError::service_unavailable(
            detail.chars().take(300).collect::<String>(),
        ));
    }
    response.json::<Value>().await.map_err(|err| {
        upstream_log::warn_request_failed(CENTRAL_AUTH_SOURCE, err);
        AppError::service_unavailable("Central auth service returned invalid payload")
    })
}
