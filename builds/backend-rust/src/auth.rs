use std::net::{IpAddr, SocketAddr};

use axum::http::{
    header::{COOKIE, SET_COOKIE},
    HeaderMap, HeaderValue,
};
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;
use url::Url;

use crate::{
    agent,
    app::AppState,
    config::Config,
    error::{AppError, AppResult},
};

const LEGACY_SESSION_COOKIE_NAMES: [&str; 1] = ["auth_token"];

#[derive(Clone)]
pub struct Auth {
    cfg: Config,
}

#[derive(Clone, Debug, Serialize)]
pub struct User {
    pub id: String,
    pub username: String,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(rename = "avatarUrl")]
    pub avatar_url: Option<String>,
    pub role: String,
    pub sub: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Claims {
    pub sub: Option<String>,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    pub role: Option<String>,
    pub iss: Option<String>,
    pub aud: Option<Value>,
    pub iat: i64,
    pub exp: i64,
    pub kind: Option<String>,
    pub state_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub browser_token: Option<String>,
    pub next: Option<String>,
}

impl Auth {
    pub fn new(cfg: Config) -> Self {
        Self { cfg }
    }

    pub fn create_session_jwt(
        &self,
        user_id: &str,
        username: &str,
        role: &str,
        display_name: Option<&str>,
        avatar_url: Option<&str>,
    ) -> AppResult<String> {
        self.create_jwt(Claims {
            sub: Some(user_id.to_string()),
            username: Some(username.to_string()),
            display_name: Some(display_name.unwrap_or(username).to_string()),
            avatar_url: avatar_url.map(str::to_string),
            role: Some(role.to_string()),
            iss: Some(self.cfg.session_issuer.clone()),
            aud: Some(Value::String(self.cfg.session_audience.clone())),
            iat: Utc::now().timestamp(),
            exp: (Utc::now() + Duration::seconds(self.cfg.session_ttl_seconds)).timestamp(),
            kind: None,
            state_id: None,
            browser_token: None,
            next: None,
        })
    }

    pub fn create_pre_auth_jwt(&self, state_id: &str, next: &str) -> AppResult<String> {
        self.create_pre_auth_jwt_for(state_id, next, self.cfg.pre_auth_ttl_seconds)
    }

    pub fn create_pre_auth_jwt_for(
        &self,
        state_id: &str,
        next: &str,
        ttl_seconds: i64,
    ) -> AppResult<String> {
        self.create_jwt(Claims {
            sub: None,
            username: None,
            display_name: None,
            avatar_url: None,
            role: None,
            iss: Some(self.cfg.session_issuer.clone()),
            aud: Some(Value::String(self.cfg.session_audience.clone())),
            iat: Utc::now().timestamp(),
            exp: (Utc::now() + Duration::seconds(ttl_seconds)).timestamp(),
            kind: Some("pre_auth".to_string()),
            state_id: Some(state_id.to_string()),
            browser_token: None,
            next: Some(next.to_string()),
        })
    }

    pub fn create_login_browser_jwt(
        &self,
        browser_token: &str,
        next: &str,
        ttl_seconds: i64,
    ) -> AppResult<String> {
        self.create_jwt(Claims {
            sub: None,
            username: None,
            display_name: None,
            avatar_url: None,
            role: None,
            iss: Some(self.cfg.session_issuer.clone()),
            aud: Some(Value::String(self.cfg.session_audience.clone())),
            iat: Utc::now().timestamp(),
            exp: (Utc::now() + Duration::seconds(ttl_seconds)).timestamp(),
            kind: Some("pre_auth".to_string()),
            state_id: None,
            browser_token: Some(browser_token.to_string()),
            next: Some(next.to_string()),
        })
    }

    pub fn decode_jwt(&self, token: &str) -> Option<Claims> {
        let secret = self.cfg.auth_session_secret.as_ref()?;
        if token.trim().is_empty() {
            return None;
        }
        let key = DecodingKey::from_secret(secret.as_bytes());
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_audience(&[self.cfg.session_audience.as_str()]);
        validation.set_issuer(&[self.cfg.session_issuer.as_str()]);
        validation.set_required_spec_claims(&["exp", "iss", "aud"]);
        decode::<Claims>(token, &key, &validation)
            .ok()
            .map(|data| data.claims)
    }

    fn create_jwt(&self, claims: Claims) -> AppResult<String> {
        let Some(secret) = self.cfg.auth_session_secret.as_ref() else {
            return Err(AppError::service_unavailable(
                "Auth session secret is not configured",
            ));
        };
        encode(
            &Header::new(Algorithm::HS256),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .map_err(|_| AppError::service_unavailable("Auth session secret is not configured"))
    }

    pub fn pre_auth_cookie_name(&self) -> &str {
        &self.cfg.pre_auth_cookie_name
    }

    pub fn session_cookie_name(&self) -> &str {
        &self.cfg.auth_cookie_name
    }
}

pub async fn current_user(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> AppResult<Option<User>> {
    if let Some(user) = agent::current_user() {
        return Ok(Some(user));
    }
    if agent::has_agent_cookie(headers) {
        return Err(AppError::unauthorized(
            "Die Agenten-Sitzung ist abgelaufen oder ungültig.",
        ));
    }
    if headers
        .get("X-Admin-Validated")
        .and_then(|v| v.to_str().ok())
        == Some("1")
        && trusted_loopback(peer)
    {
        let username = headers
            .get("X-Admin-User")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("admin")
            .to_string();
        return Ok(Some(User {
            id: "caddy-validated-admin".to_string(),
            username: username.clone(),
            display_name: username,
            avatar_url: None,
            role: "admin".to_string(),
            sub: "caddy-validated-admin".to_string(),
        }));
    }

    let token = session_cookie_value(state, headers);
    let Some(payload) = state.auth.decode_jwt(&token) else {
        return Ok(None);
    };
    let user_id = payload.sub.unwrap_or_default().trim().to_string();
    let username = payload.username.unwrap_or_default().trim().to_string();
    if user_id.is_empty() || username.is_empty() {
        return Ok(None);
    }
    let role = load_user_role(state, &user_id, payload.role.as_deref().unwrap_or("user")).await?;
    let display_name = payload
        .display_name
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| username.clone());
    Ok(Some(User {
        id: user_id.clone(),
        username,
        display_name,
        avatar_url: payload.avatar_url,
        role,
        sub: user_id,
    }))
}

pub async fn require_authenticated_user(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> AppResult<User> {
    current_user(state, headers, peer)
        .await?
        .ok_or_else(|| AppError::unauthorized("Not authenticated"))
}

pub async fn require_admin_user(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> AppResult<User> {
    let user = require_authenticated_user(state, headers, peer).await?;
    if user.role != "admin" {
        return Err(AppError::forbidden("Nur für Admins."));
    }
    Ok(user)
}

pub fn is_owner(state: &AppState, user: &User) -> bool {
    user.role == "admin"
        || user
            .sub
            .parse::<i64>()
            .is_ok_and(|id| state.cfg.coaching_owner_discord_ids.contains(&id))
}

pub async fn is_coach(state: &AppState, user: &User) -> AppResult<bool> {
    if is_owner(state, user) {
        return Ok(true);
    }
    if parse_discord_user_id(&user.sub).is_err() {
        return Ok(false);
    }
    is_active_coach(state, &user.sub).await
}

pub async fn require_owner_user(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> AppResult<User> {
    let user = require_authenticated_user(state, headers, peer).await?;
    if is_owner(state, &user) {
        return Ok(user);
    }
    Err(AppError::forbidden("Nur für die Coaching-Leitung."))
}

pub async fn require_coach_user(
    state: &AppState,
    headers: &HeaderMap,
    peer: Option<SocketAddr>,
) -> AppResult<User> {
    let user = require_authenticated_user(state, headers, peer).await?;
    if is_coach(state, &user).await? {
        return Ok(user);
    }
    Err(AppError::forbidden(
        "Nur für aktive Coaches und die Coaching-Leitung.",
    ))
}

pub async fn is_active_coach(state: &AppState, user_id: &str) -> AppResult<bool> {
    let discord_id = parse_discord_user_id(user_id)?;
    let exists: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM coaching.coaches WHERE discord_user_id=$1 AND status='active'",
    )
    .bind(discord_id)
    .fetch_optional(&state.pool)
    .await?;
    Ok(exists.is_some())
}

pub async fn upsert_meta_user(
    state: &AppState,
    user_id: i64,
    username: &str,
    display_name: &str,
    avatar_url: Option<&str>,
) -> AppResult<String> {
    let role = sqlx::query_scalar(
        "INSERT INTO core.meta_users (id, username, display_name, avatar_url, role) \
         VALUES ($1, $2, $3, $4, 'user') \
         ON CONFLICT (id) DO UPDATE SET \
             username=EXCLUDED.username, \
             display_name=EXCLUDED.display_name, \
             avatar_url=EXCLUDED.avatar_url \
         RETURNING role",
    )
    .bind(user_id)
    .bind(username)
    .bind(display_name)
    .bind(avatar_url)
    .fetch_one(&state.pool)
    .await?;
    Ok(role)
}

pub fn parse_discord_user_id(value: &str) -> AppResult<i64> {
    let value = value.trim();
    if value.is_empty() || !value.chars().all(|ch| ch.is_ascii_digit()) {
        return Err(AppError::bad_request("Die Discord-ID ist ungültig."));
    }
    let id = value
        .parse::<i64>()
        .map_err(|_| AppError::bad_request("Die Discord-ID ist ungültig."))?;
    if id <= 0 {
        return Err(AppError::bad_request("Die Discord-ID ist ungültig."));
    }
    Ok(id)
}

pub fn session_cookie_value(state: &AppState, headers: &HeaderMap) -> String {
    if let Some(value) = cookie(headers, state.auth.session_cookie_name()) {
        return value;
    }
    for legacy in LEGACY_SESSION_COOKIE_NAMES {
        if let Some(value) = cookie(headers, legacy) {
            return value;
        }
    }
    String::new()
}

pub fn is_browser_token(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

pub fn cookies(headers: &HeaderMap, name: &str) -> Vec<String> {
    headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|raw| raw.to_str().ok())
        .flat_map(|raw| raw.split(';'))
        .filter_map(|part| {
            let mut pieces = part.trim().splitn(2, '=');
            let key = pieces.next()?.trim();
            let value = pieces.next().unwrap_or("").trim();
            (key == name && !value.is_empty()).then(|| value.to_string())
        })
        .collect()
}

pub fn cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    cookies(headers, name).into_iter().next()
}

pub fn append_cookie(headers: &mut HeaderMap, value: String) {
    if let Ok(value) = HeaderValue::from_str(&value) {
        headers.append(SET_COOKIE, value);
    }
}

pub fn set_cookie(
    state: &AppState,
    request_headers: &HeaderMap,
    name: &str,
    value: &str,
    max_age: i64,
) -> String {
    let mut parts = vec![
        format!("{name}={value}"),
        "Path=".to_string() + &state.cfg.cookie_path,
        "HttpOnly".to_string(),
        format!("SameSite={}", state.cfg.cookie_samesite.label()),
        format!("Max-Age={max_age}"),
    ];
    if cookie_secure(state.cfg.cookie_secure, request_headers) {
        parts.push("Secure".to_string());
    }
    if let Some(domain) = cookie_domain(state, request_headers) {
        parts.push(format!("Domain={domain}"));
    }
    parts.join("; ")
}

pub fn clear_cookie_variants(
    state: &AppState,
    request_headers: &HeaderMap,
    name: &str,
) -> Vec<String> {
    let secure = if cookie_secure(state.cfg.cookie_secure, request_headers) {
        "; Secure"
    } else {
        ""
    };
    let cleared = format!(
        "{name}=; Path={}; HttpOnly; SameSite={}; Max-Age=0{secure}",
        state.cfg.cookie_path,
        state.cfg.cookie_samesite.label()
    );
    let mut variants = vec![cleared.clone()];
    if let Some(domain) = cookie_domain(state, request_headers) {
        variants.push(format!("{cleared}; Domain={domain}"));
    }
    variants
}

pub fn request_host(headers: &HeaderMap) -> String {
    let raw = headers
        .get("X-Forwarded-Host")
        .or_else(|| headers.get("Host"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .split(',')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    bare_host(&raw)
}

pub fn build_callback_url(state: &AppState, headers: &HeaderMap) -> AppResult<String> {
    if let Some(url) = state.cfg.auth_public_callback_url.as_ref() {
        return Ok(url.clone());
    }
    let scheme = headers
        .get("X-Forwarded-Proto")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("http")
        .split(',')
        .next()
        .unwrap_or("http")
        .trim();
    let host = headers
        .get("X-Forwarded-Host")
        .or_else(|| headers.get("Host"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .split(',')
        .next()
        .unwrap_or_default()
        .trim();
    if scheme.is_empty() || host.is_empty() {
        return Err(AppError::service_unavailable(
            "Cannot determine external auth callback URL",
        ));
    }
    Ok(format!("{scheme}://{host}/api/auth/discord/callback"))
}

pub fn normalize_redirect_path(value: Option<&str>, fallback: &str) -> String {
    let raw = value.unwrap_or("").trim();
    if raw.is_empty() || raw.chars().any(|ch| matches!(ch, '\r' | '\n' | '\0')) {
        return fallback.to_string();
    }
    if raw.starts_with("//") || !raw.starts_with('/') {
        return fallback.to_string();
    }
    let parsed = match Url::parse(&format!("http://local{raw}")) {
        Ok(parsed) => parsed,
        Err(_) => return fallback.to_string(),
    };
    if parsed
        .path_segments()
        .is_some_and(|mut s| s.any(|p| p == ".."))
    {
        return fallback.to_string();
    }
    let mut normalized = parsed.path().to_string();
    if let Some(query) = parsed.query() {
        normalized.push('?');
        normalized.push_str(query);
    }
    if let Some(fragment) = parsed.fragment() {
        normalized.push('#');
        normalized.push_str(fragment);
    }
    normalized
}

pub fn default_redirect_path(headers: &HeaderMap) -> String {
    let host = request_host(headers);
    if host == "deutsche-deadlock-community.de" || host.ends_with(".deutsche-deadlock-community.de")
    {
        "/coaching/".to_string()
    } else {
        "/".to_string()
    }
}

fn trusted_loopback(peer: Option<SocketAddr>) -> bool {
    matches!(
        peer.map(|p| p.ip()),
        Some(IpAddr::V4(ip)) if ip.is_loopback()
    ) || matches!(peer.map(|p| p.ip()), Some(IpAddr::V6(ip)) if ip.is_loopback())
}

async fn load_user_role(state: &AppState, user_id: &str, fallback: &str) -> AppResult<String> {
    let user_id = parse_discord_user_id(user_id)?;
    let row = sqlx::query("SELECT role FROM core.meta_users WHERE id=$1")
        .bind(user_id)
        .fetch_optional(&state.pool)
        .await?;
    Ok(row
        .and_then(|row| row.try_get::<Option<String>, _>("role").ok().flatten())
        .unwrap_or_else(|| fallback.to_string()))
}

fn cookie_domain(state: &AppState, headers: &HeaderMap) -> Option<String> {
    if state.cfg.cookie_domain.is_some() {
        return state.cfg.cookie_domain.clone();
    }
    let host = request_host(headers);
    if host == state.cfg.ddc_cookie_domain
        || host.ends_with(&format!(".{}", state.cfg.ddc_cookie_domain))
    {
        Some(state.cfg.ddc_cookie_domain.clone())
    } else {
        None
    }
}

fn cookie_secure(setting: Option<bool>, headers: &HeaderMap) -> bool {
    if let Some(secure) = setting {
        return secure;
    }
    let host = request_host(headers);
    if matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1") {
        return false;
    }
    headers
        .get("X-Forwarded-Proto")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(',')
        .next()
        .unwrap_or("")
        .trim()
        == "https"
}

fn bare_host(value: &str) -> String {
    if let Some(stripped) = value.strip_prefix('[') {
        return stripped.split(']').next().unwrap_or(stripped).to_string();
    }
    if value.matches(':').count() == 1 {
        value
            .rsplit_once(':')
            .map(|(host, _)| host)
            .unwrap_or(value)
            .to_string()
    } else {
        value.to_string()
    }
}

pub fn json_user(user: User, is_coach: bool, is_owner: bool) -> Value {
    json!({
        "id": user.id,
        "username": user.username,
        "displayName": user.display_name,
        "avatarUrl": user.avatar_url,
        "role": user.role,
        "is_coach": is_coach,
        "is_owner": is_owner,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jwt_needs_our_issuer_and_audience() {
        let mut cfg = Config::from_env();
        cfg.auth_session_secret = Some("claims-secret".into());
        cfg.session_issuer = "test-issuer".into();
        cfg.session_audience = "test-audience".into();
        cfg.pre_auth_ttl_seconds = 60;
        let auth = Auth::new(cfg);
        let exp = Utc::now().timestamp() + 60;
        let accepted = |claims: Value| {
            let token = encode(
                &Header::new(Algorithm::HS256),
                &claims,
                &EncodingKey::from_secret(b"claims-secret"),
            )
            .expect("token");
            auth.decode_jwt(&token).is_some()
        };
        let with = |iss: Option<&str>, aud: Option<&str>| {
            let mut claims = json!({ "sub": "1", "iat": 0, "exp": exp });
            if let Some(iss) = iss {
                claims["iss"] = json!(iss);
            }
            if let Some(aud) = aud {
                claims["aud"] = json!(aud);
            }
            claims
        };

        assert!(accepted(with(Some("test-issuer"), Some("test-audience"))));
        assert!(!accepted(with(Some("foreign"), Some("test-audience"))));
        assert!(!accepted(with(Some("test-issuer"), Some("foreign"))));
        assert!(!accepted(with(None, Some("test-audience"))));
        assert!(!accepted(with(Some("test-issuer"), None)));
        assert!(!accepted(with(None, None)));

        let pre_auth = auth.create_pre_auth_jwt("state", "/").expect("pre auth");
        assert!(auth.decode_jwt(&pre_auth).is_some());
    }

    #[test]
    fn session_jwt_round_trip_rejects_wrong_key() {
        let mut cfg = Config::from_env();
        cfg.auth_session_secret = Some("round-trip-secret".into());
        cfg.session_issuer = "test-issuer".into();
        cfg.session_audience = "test-audience".into();
        cfg.session_ttl_seconds = 60;

        let auth = Auth::new(cfg.clone());
        let token = auth
            .create_session_jwt("user-123", "tester", "user", None, None)
            .expect("HS256 session token should encode");
        let claims = auth
            .decode_jwt(&token)
            .expect("HS256 session token should decode");

        assert_eq!(claims.sub.as_deref(), Some("user-123"));
        assert_eq!(claims.username.as_deref(), Some("tester"));
        assert_eq!(claims.role.as_deref(), Some("user"));

        cfg.auth_session_secret = Some("wrong-secret".into());
        assert!(Auth::new(cfg).decode_jwt(&token).is_none());
    }
}
