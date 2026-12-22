mod issuer;
mod table;
#[cfg(test)]
mod tests;

use std::net::{IpAddr, SocketAddr};

use axum::{
    extract::{ConnectInfo, MatchedPath, Request, State},
    http::{
        header::{ACCEPT, AUTHORIZATION, CACHE_CONTROL, CONTENT_TYPE, COOKIE, SET_COOKIE},
        HeaderMap, HeaderName, HeaderValue, Method, StatusCode,
    },
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;
use url::form_urlencoded;

use crate::{app::AppState, auth::User};
use issuer::{Issuer, Outbox, Validation};
use table::Access;

const COOKIE_NAME: &str = "agent_dash_session";
const TOKEN_PREFIX: &str = "agt_";
const MAX_TOKEN_LENGTH: usize = 128;
const CLIENT_IP_HEADER: &str = "x-ddc-client-ip";
const BLOCKED_MESSAGE: &str = "Diese Aktion ist in Agenten-Sitzungen gesperrt.";

tokio::task_local! {
    static SESSION: Session;
}

#[derive(Clone, Debug)]
struct Session {
    id: String,
    discord_user_id: String,
    twitch_login: String,
    display_name: String,
}

#[derive(Clone)]
pub struct AgentGuard {
    issuer: Issuer,
    outbox: Outbox,
}

impl AgentGuard {
    pub fn new(state: &AppState) -> Self {
        let issuer = Issuer::new(&state.cfg, state.scrim_http.clone());
        Self {
            outbox: Outbox::new(issuer.clone()),
            issuer,
        }
    }
}

pub fn is_agent() -> bool {
    SESSION.try_with(|_| ()).is_ok()
}

pub fn current_user() -> Option<User> {
    SESSION
        .try_with(|session| User {
            id: session.discord_user_id.clone(),
            username: session.twitch_login.clone(),
            display_name: session.display_name.clone(),
            avatar_url: None,
            role: "admin".to_string(),
            sub: session.discord_user_id.clone(),
        })
        .ok()
}

pub fn has_agent_cookie(headers: &HeaderMap) -> bool {
    !agent_cookies(headers).is_empty()
}

#[derive(Clone, Copy)]
enum Refusal {
    SessionInvalid,
    SessionUnavailable,
    Blocked(&'static str),
}

pub async fn guard(State(guard): State<AgentGuard>, mut request: Request, next: Next) -> Response {
    if carries_foreign_agent_token(&request) {
        return refuse(&request, Refusal::SessionInvalid);
    }
    let cookies = agent_cookies(request.headers());
    if cookies.is_empty() {
        return next.run(request).await;
    }
    let Some((token, client_ip)) = local_proof(&request, &cookies) else {
        return refuse(&request, Refusal::SessionInvalid);
    };
    let session = match guard.issuer.validate(&token, client_ip).await {
        Validation::Active(session) => session,
        Validation::Inactive => return refuse(&request, Refusal::SessionInvalid),
        Validation::Unavailable => return refuse(&request, Refusal::SessionUnavailable),
    };
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map_or("unmatched", MatchedPath::as_str)
        .to_string();
    if let Access::Blocked(category) = table::access(request.method(), &route) {
        guard
            .outbox
            .rejected(&session.id, request.method(), &route, category);
        return refuse(&request, Refusal::Blocked(category));
    }
    strip_identity_headers(request.headers_mut());
    let mut response = SESSION.scope(session, next.run(request)).await;
    response.headers_mut().remove(SET_COOKIE);
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn cookie_pairs(headers: &HeaderMap) -> Vec<(String, String)> {
    headers
        .get_all(COOKIE)
        .iter()
        .flat_map(|header| {
            String::from_utf8_lossy(header.as_bytes())
                .split(';')
                .map(|part| {
                    let (name, value) = part.split_once('=').unwrap_or((part, ""));
                    (
                        name.trim().to_string(),
                        value.trim().trim_matches('"').to_string(),
                    )
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

fn agent_cookies(headers: &HeaderMap) -> Vec<String> {
    cookie_pairs(headers)
        .into_iter()
        .filter(|(name, _)| name == COOKIE_NAME)
        .map(|(_, value)| value)
        .collect()
}

fn carries_foreign_agent_token(request: &Request) -> bool {
    let in_cookie = cookie_pairs(request.headers())
        .iter()
        .any(|(name, value)| name != COOKIE_NAME && value.starts_with(TOKEN_PREFIX));
    let in_header = request
        .headers()
        .iter()
        .filter(|(name, _)| **name != COOKIE)
        .any(|(_, value)| {
            String::from_utf8_lossy(value.as_bytes())
                .split(|c: char| c.is_whitespace() || c == ',')
                .any(|word| word.trim_matches('"').starts_with(TOKEN_PREFIX))
        });
    let uri = request.uri();
    let in_parameter = uri
        .path()
        .split('/')
        .chain(uri.query())
        .flat_map(|part| form_urlencoded::parse(part.as_bytes()))
        .any(|(key, value)| key.starts_with(TOKEN_PREFIX) || value.starts_with(TOKEN_PREFIX));
    in_cookie || in_header || in_parameter
}

fn local_proof(request: &Request, cookies: &[String]) -> Option<(String, IpAddr)> {
    let [token] = cookies else {
        return None;
    };
    if !token.starts_with(TOKEN_PREFIX) || token.len() > MAX_TOKEN_LENGTH {
        return None;
    }
    let ConnectInfo(peer) = request.extensions().get::<ConnectInfo<SocketAddr>>()?;
    if !peer.ip().to_canonical().is_loopback() {
        return None;
    }
    let mut client_ips = request.headers().get_all(CLIENT_IP_HEADER).iter();
    let client_ip = client_ips.next()?.to_str().ok()?.parse().ok()?;
    if client_ips.next().is_some() {
        return None;
    }
    Some((token.clone(), client_ip))
}

fn strip_identity_headers(headers: &mut HeaderMap) {
    let admin: Vec<HeaderName> = headers
        .keys()
        .filter(|name| name.as_str().starts_with("x-admin-"))
        .cloned()
        .collect();
    for name in admin {
        headers.remove(name);
    }
    headers.remove(COOKIE);
    headers.remove(AUTHORIZATION);
    headers.remove("x-internal-token");
    headers.remove("x-bot-token");
}

fn refuse(request: &Request, refusal: Refusal) -> Response {
    let (status, error, message, category) = match refusal {
        Refusal::SessionInvalid => (
            StatusCode::UNAUTHORIZED,
            "agent_session_invalid",
            "Die Agenten-Sitzung ist abgelaufen oder ungültig.",
            None,
        ),
        Refusal::SessionUnavailable => (
            StatusCode::SERVICE_UNAVAILABLE,
            "agent_session_unavailable",
            "Die Agenten-Sitzung kann gerade nicht geprüft werden.",
            None,
        ),
        Refusal::Blocked(category) => (
            StatusCode::FORBIDDEN,
            "agent_action_blocked",
            BLOCKED_MESSAGE,
            Some(category),
        ),
    };
    let mut response = if is_navigation(request) {
        let page = format!(
            "<!doctype html><html lang=\"de\"><meta charset=\"utf-8\">\
             <title>Agenten-Sitzung</title><p>{message}</p></html>"
        );
        (status, [(CONTENT_TYPE, "text/html; charset=utf-8")], page).into_response()
    } else {
        let mut body = json!({ "error": error, "message": message, "detail": message });
        if let Some(category) = category {
            body["category"] = json!(category);
        }
        (status, Json(body)).into_response()
    };
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn is_navigation(request: &Request) -> bool {
    matches!(*request.method(), Method::GET | Method::HEAD)
        && request
            .headers()
            .get(ACCEPT)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|accept| accept.contains("text/html"))
}
