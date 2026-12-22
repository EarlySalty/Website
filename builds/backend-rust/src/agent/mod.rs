mod issuer;
mod table;
#[cfg(test)]
mod tests;

use std::{
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex, PoisonError},
    time::{Duration, Instant},
};

use axum::{
    extract::{ConnectInfo, MatchedPath, Request, State},
    http::{
        header::{
            ACCEPT, AUTHORIZATION, CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, COOKIE,
            SET_COOKIE,
        },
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
const MIN_ISSUED_TOKEN_BODY: usize = 43;
const MAX_TOKEN_LENGTH: usize = 128;
const CLIENT_IP_HEADER: &str = "x-ddc-client-ip";
const PROXY_WARNING_INTERVAL: Duration = Duration::from_secs(60);
const BLOCKED_MESSAGE: &str = "Diese Aktion ist in Agenten-Sitzungen gesperrt.";
const AGENT_END_URL: &str = "https://deutsche-deadlock-community.de/agent-login";
const REFUSAL_CSP: &str =
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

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
    proxy_warning: ProxyWarning,
}

#[derive(Clone, Default)]
struct ProxyWarning(Arc<Mutex<Option<Instant>>>);

impl ProxyWarning {
    fn report(&self, cause: &'static str) {
        let mut last = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if last.is_some_and(|at| at.elapsed() < PROXY_WARNING_INTERVAL) {
            return;
        }
        *last = Some(Instant::now());
        tracing::warn!(
            cause,
            header = CLIENT_IP_HEADER,
            "Agenten-Sitzung abgewiesen, der Proxy liefert keine eindeutige Client-IP"
        );
    }
}

impl AgentGuard {
    pub fn new(state: &AppState) -> Self {
        let issuer = Issuer::new(&state.cfg, state.scrim_http.clone());
        Self {
            outbox: Outbox::new(issuer.clone()),
            issuer,
            proxy_warning: ProxyWarning::default(),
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
    let Some(token) = local_token(&request, &cookies) else {
        return refuse(&request, Refusal::SessionInvalid);
    };
    let client_ip = match client_ip(request.headers()) {
        Ok(client_ip) => client_ip,
        Err(cause) => {
            guard.proxy_warning.report(cause);
            return refuse(&request, Refusal::SessionInvalid);
        }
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

fn is_credential_header(name: &HeaderName) -> bool {
    let name = name.as_str();
    matches!(
        name,
        "authorization" | "proxy-authorization" | "x-internal-token" | "x-bot-token" | "x-api-key"
    ) || name.starts_with("x-admin-")
}

fn is_issued_token_shape(value: &str) -> bool {
    value
        .trim_matches('"')
        .strip_prefix(TOKEN_PREFIX)
        .is_some_and(|rest| {
            rest.len() >= MIN_ISSUED_TOKEN_BODY
                && rest
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        })
}

fn contains_issued_token(text: &str) -> bool {
    text.split(|c: char| c.is_whitespace() || c == ',')
        .any(is_issued_token_shape)
}

fn carries_foreign_agent_token(request: &Request) -> bool {
    let in_cookie = cookie_pairs(request.headers())
        .iter()
        .any(|(name, value)| name != COOKIE_NAME && value.starts_with(TOKEN_PREFIX));
    let in_header = request
        .headers()
        .iter()
        .filter(|(name, _)| is_credential_header(name))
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
        .any(|(key, value)| contains_issued_token(&key) || contains_issued_token(&value));
    in_cookie || in_header || in_parameter
}

fn local_token(request: &Request, cookies: &[String]) -> Option<String> {
    let [token] = cookies else {
        return None;
    };
    if !token.starts_with(TOKEN_PREFIX) || token.len() > MAX_TOKEN_LENGTH {
        return None;
    }
    let ConnectInfo(peer) = request.extensions().get::<ConnectInfo<SocketAddr>>()?;
    peer.ip()
        .to_canonical()
        .is_loopback()
        .then(|| token.clone())
}

fn client_ip(headers: &HeaderMap) -> Result<IpAddr, &'static str> {
    let mut values = headers.get_all(CLIENT_IP_HEADER).iter();
    let value = values.next().ok_or("client_ip_missing")?;
    if values.next().is_some() {
        return Err("client_ip_doubled");
    }
    value
        .to_str()
        .ok()
        .and_then(|text| text.parse().ok())
        .ok_or("client_ip_unreadable")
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
        let page = refusal_page(status, message);
        (
            status,
            [
                (CONTENT_TYPE, "text/html; charset=utf-8"),
                (CONTENT_SECURITY_POLICY, REFUSAL_CSP),
                (HeaderName::from_static("x-robots-tag"), "noindex, nofollow"),
            ],
            page,
        )
            .into_response()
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

fn refusal_guidance(status: StatusCode) -> &'static str {
    match status {
        StatusCode::UNAUTHORIZED => {
            "Beende die Agenten-Sitzung zuerst, bevor du dich normal anmeldest oder weiterarbeitest."
        }
        StatusCode::FORBIDDEN => {
            "Du kannst auf der Website weiterlesen oder die Agenten-Sitzung beenden, um dich normal anzumelden."
        }
        StatusCode::SERVICE_UNAVAILABLE => {
            "Warte einen Moment und lade die Seite neu, oder beende die Agenten-Sitzung."
        }
        _ => "Beende die Agenten-Sitzung oder versuche es später erneut.",
    }
}

fn refusal_page(status: StatusCode, message: &str) -> String {
    let guidance = refusal_guidance(status);
    let home_link = if status == StatusCode::UNAUTHORIZED {
        ""
    } else {
        "<a class=\"btn secondary\" href=\"/\">Zur Startseite</a>"
    };
    format!(
        "<!doctype html>\
<html lang=\"de\">\
<head>\
<meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
<meta name=\"robots\" content=\"noindex, nofollow\">\
<title>Agenten-Sitzung | Deutsche Deadlock Community</title>\
<style>\
:root{{--ink:#0b0b0b;--panel:#161616;--bone:#f2eee6;--bone-dim:#b5aea2;--gold:#c8a86b;--gold-bright:#efd49d;--line:rgba(201,168,106,.34)}}\
*,*::before,*::after{{box-sizing:border-box}}\
html,body{{margin:0;min-height:100vh;background:radial-gradient(100% 60% at 50% -5%,rgba(201,168,106,.12),transparent 60%),linear-gradient(180deg,#0e0d0c,#0b0b0b 45%,#080808);color:var(--bone);font-family:\"Manrope\",\"Segoe UI\",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}}\
body{{display:flex;align-items:center;justify-content:center;padding:1.25rem;line-height:1.55}}\
main{{width:100%;max-width:34rem;background:rgba(22,22,22,.94);border:1px solid var(--line);border-radius:14px;padding:1.75rem 1.5rem;box-shadow:0 26px 70px rgba(0,0,0,.56)}}\
.kicker{{margin:0 0 .5rem;font-size:.75rem;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--gold)}}\
h1{{margin:0 0 1rem;font-family:\"Sora\",Georgia,serif;font-size:clamp(1.45rem,4.5vw,1.9rem);line-height:1.2;color:var(--bone)}}\
.message{{margin:0 0 .85rem;font-size:1.05rem;font-weight:600;color:var(--bone)}}\
.guidance{{margin:0 0 1.5rem;font-size:.95rem;color:var(--bone-dim)}}\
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
<h1>Agenten-Sitzung</h1>\
<p class=\"message\">{message}</p>\
<p class=\"guidance\">{guidance}</p>\
<div class=\"actions\">\
<a class=\"btn primary\" href=\"{AGENT_END_URL}\">Agenten-Sitzung beenden</a>\
{home_link}\
</div>\
</main>\
</body>\
</html>"
    )
}

fn is_navigation(request: &Request) -> bool {
    matches!(*request.method(), Method::GET | Method::HEAD)
        && request
            .headers()
            .get(ACCEPT)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|accept| accept.contains("text/html"))
}
