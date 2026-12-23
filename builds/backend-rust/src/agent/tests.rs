use std::{
    collections::{BTreeMap, BTreeSet},
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    body::Body,
    extract::{ConnectInfo, State},
    http::{header, HeaderMap, Method, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use chrono::{Duration as ChronoDuration, Utc};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use tower::ServiceExt;

use super::{
    table::{self, Access, ROUTES},
    Session, BLOCKED_MESSAGE, SESSION,
};
use crate::{
    app::{self, AppState},
    config::{Config, ScrimBackendMode},
    db,
    discord_broker::ReqwestDiscordRoleBroker,
};

const PATIENCE: Duration = Duration::from_secs(30);
const DEAD_BASE: &str = "http://127.0.0.1:1";
const DISCORD_ID: &str = "262959000000000000";
const SESSION_ID: &str = "0b7f3a52-0f0e-4f43-9a53-2f6f0c1f9a11";
const MODES: [ScrimBackendMode; 3] = [
    ScrimBackendMode::Legacy,
    ScrimBackendMode::Proxy,
    ScrimBackendMode::Maintenance,
];

#[derive(Clone, Default)]
struct Stub {
    validations: Arc<Mutex<Vec<(String, Value)>>>,
    events: Arc<Mutex<Vec<Value>>>,
    arrived: Arc<tokio::sync::Notify>,
    refusal: Arc<Mutex<Option<StatusCode>>>,
}

fn active_reply(expires_in: ChronoDuration) -> Value {
    json!({
        "active": true,
        "session_id": SESSION_ID,
        "label": "test",
        "issued_at": Utc::now(),
        "expires_at": Utc::now() + expires_in,
        "identity": {
            "twitch_user_id": "1",
            "twitch_login": "earlysalty",
            "discord_user_id": DISCORD_ID,
            "display_name": "EarlySalty",
        },
    })
}

async fn stub_validate(
    State(stub): State<Stub>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let internal = headers
        .get("x-internal-token")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let token = body["token"].as_str().unwrap_or_default().to_string();
    stub.validations
        .lock()
        .expect("validations")
        .push((internal, body));
    match token.as_str() {
        "agt_active" => Json(active_reply(ChronoDuration::minutes(45))).into_response(),
        "agt_expired" => Json(active_reply(ChronoDuration::seconds(-1))).into_response(),
        "agt_broken" => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        "agt_garbage" => "kein json".into_response(),
        "agt_noidentity" => {
            Json(json!({ "active": true, "session_id": SESSION_ID })).into_response()
        }
        "agt_slow" => {
            tokio::time::sleep(Duration::from_millis(250)).await;
            Json(active_reply(ChronoDuration::minutes(45))).into_response()
        }
        _ => Json(json!({ "active": false, "reason": "expired" })).into_response(),
    }
}

async fn stub_events(State(stub): State<Stub>, Json(body): Json<Value>) -> Response {
    let events = body["events"].as_array().cloned().unwrap_or_default();
    let accepted = events.len();
    stub.events.lock().expect("events").extend(events);
    stub.arrived.notify_one();
    if let Some(status) = stub.refusal.lock().expect("refusal").take() {
        return status.into_response();
    }
    Json(json!({ "accepted": accepted })).into_response()
}

async fn start_stub() -> (Stub, String) {
    let stub = Stub::default();
    let router = Router::new()
        .route("/internal/agent/v1/validate", post(stub_validate))
        .route("/internal/agent/v1/events", post(stub_events))
        .with_state(stub.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("stub listener");
    let base = format!("http://{}", listener.local_addr().expect("stub address"));
    tokio::spawn(async move {
        axum::serve(listener, router).await.expect("stub server");
    });
    (stub, base)
}

struct Harness {
    db: dl_central_db::TestDb,
    state: AppState,
    stub: Stub,
    app: Router,
}

fn isolated_config(issuer_base: &str, mode: ScrimBackendMode) -> Config {
    std::env::set_var("AUTH_SESSION_SECRET", "test-session-secret");
    let mut cfg = Config::from_env();
    cfg.dashboard_internal_api_base = issuer_base.to_string();
    cfg.master_broker_token = Some("test-internal".to_string());
    cfg.master_broker_base = DEAD_BASE.to_string();
    cfg.twitch_internal_api_base = DEAD_BASE.to_string();
    cfg.discord_api_base = DEAD_BASE.to_string();
    cfg.deadlock_api_base = DEAD_BASE.to_string();
    cfg.scrim_turnier_base = DEAD_BASE.to_string();
    cfg.scrim_ai_base = DEAD_BASE.to_string();
    cfg.twitch_analytics_dsn = None;
    cfg.scrim_backend_mode = mode;
    cfg
}

fn state_for(pool: PgPool, cfg: Config) -> AppState {
    let broker = Arc::new(ReqwestDiscordRoleBroker::from_config(&cfg).expect("broker"));
    AppState::for_test_pool_with_broker(pool, cfg, broker)
}

async fn harness_with(configure: impl FnOnce(&mut Config)) -> Harness {
    let (stub, base) = start_stub().await;
    let db = dl_central_db::testing::test_pool()
        .await
        .expect("central test pool");
    db::init(db.pool()).await.expect("website migrations");
    let mut cfg = isolated_config(&base, ScrimBackendMode::Legacy);
    configure(&mut cfg);
    let state = state_for(db.pool().clone(), cfg);
    let app = app::router(state.clone());
    Harness {
        db,
        state,
        stub,
        app,
    }
}

async fn harness() -> Harness {
    harness_with(|_| {}).await
}

struct Call {
    method: Method,
    uri: String,
    headers: Vec<(&'static str, String)>,
    peer: Option<SocketAddr>,
}

impl Call {
    fn new(method: Method, uri: &str) -> Self {
        Self {
            method,
            uri: uri.to_string(),
            headers: Vec::new(),
            peer: Some(SocketAddr::from(([127, 0, 0, 1], 40000))),
        }
    }

    fn header(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.headers.push((name, value.into()));
        self
    }

    fn agent(method: Method, uri: &str) -> Self {
        Self::new(method, uri)
            .header("cookie", "agent_dash_session=agt_active")
            .header("x-ddc-client-ip", "203.0.113.7")
    }

    async fn send(self, app: &Router) -> (StatusCode, HeaderMap, Vec<u8>) {
        let mut builder = Request::builder().method(self.method).uri(self.uri);
        for (name, value) in self.headers {
            builder = builder.header(name, value);
        }
        let mut request = builder.body(Body::empty()).expect("request");
        if let Some(peer) = self.peer {
            request.extensions_mut().insert(ConnectInfo(peer));
        }
        let response = app.clone().oneshot(request).await.expect("response");
        let status = response.status();
        let headers = response.headers().clone();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        (status, headers, body.to_vec())
    }
}

fn parsed(body: &[u8]) -> Value {
    serde_json::from_slice(body).unwrap_or(Value::Null)
}

fn mounted_routes(mode: ScrimBackendMode) -> BTreeSet<(String, String)> {
    let debug = format!("{:?}", app::routes(mode));
    let section = debug
        .split("fallback_router")
        .next()
        .expect("path router section");
    let (route_map, node) = section.split_once("node: Node").expect("path node");

    let mut paths = BTreeMap::new();
    for entry in node.split("RouteId(").skip(1) {
        let (id, rest) = entry.split_once("): \"").expect("path entry");
        let (path, _) = rest.split_once('"').expect("path end");
        paths.insert(id.to_string(), path.to_string());
    }

    let mut routes = BTreeSet::new();
    for entry in route_map.split("RouteId(").skip(1) {
        let (id, rest) = entry.split_once("): ").expect("route entry");
        let allow = rest
            .rsplit_once("allow_header: Bytes(b\"")
            .and_then(|(_, tail)| tail.split_once('"'))
            .map(|(allow, _)| allow)
            .expect("allow header");
        let path = paths.get(id).expect("route path");
        for method in allow.split(',').filter(|method| *method != "HEAD") {
            routes.insert((method.to_string(), path.clone()));
        }
    }
    routes
}

fn sample_uri(route: &str) -> String {
    route
        .split('/')
        .map(|segment| {
            if segment.starts_with('{') {
                "1"
            } else {
                segment
            }
        })
        .collect::<Vec<_>>()
        .join("/")
}

#[test]
fn every_mounted_route_is_classified() {
    let mut all = BTreeSet::new();
    for mode in MODES {
        all.extend(mounted_routes(mode));
    }
    assert!(all.len() >= 150, "route parser found only {}", all.len());

    let listed: BTreeSet<(String, String)> = ROUTES
        .iter()
        .map(|(method, route, _)| (method.to_string(), route.to_string()))
        .collect();
    assert_eq!(listed.len(), ROUTES.len(), "duplicate table entry");

    let missing: Vec<_> = all.difference(&listed).collect();
    let stale: Vec<_> = listed.difference(&all).collect();
    assert!(missing.is_empty(), "unclassified routes: {missing:?}");
    assert!(stale.is_empty(), "table entries without route: {stale:?}");
}

#[test]
fn unlisted_requests_are_blocked_and_head_follows_get() {
    let blocked = Access::Blocked("other");
    assert_eq!(table::access(&Method::GET, "unmatched"), blocked);
    assert_eq!(table::access(&Method::DELETE, "/api/builds"), blocked);
    assert_eq!(table::access(&Method::HEAD, "/api/builds"), Access::Read);
    assert_eq!(table::access(&Method::OPTIONS, "/api/builds"), Access::Read);
    assert_eq!(
        table::access(&Method::HEAD, "/linked-role/{provider}"),
        Access::Blocked("oauth")
    );
}

#[tokio::test]
async fn every_blocked_route_is_rejected_before_the_handler() {
    let harness = harness().await;
    for mode in MODES {
        let cfg = isolated_config(&harness.state.cfg.dashboard_internal_api_base, mode);
        let app = app::router(state_for(harness.db.pool().clone(), cfg));
        let mounted = mounted_routes(mode);
        for (method, route, access) in ROUTES {
            let Access::Blocked(category) = access else {
                continue;
            };
            if !mounted.contains(&(method.to_string(), route.to_string())) {
                continue;
            }
            let method: Method = method.parse().expect("method");
            let (status, headers, body) = Call::agent(method.clone(), &sample_uri(route))
                .send(&app)
                .await;
            let body = parsed(&body);
            assert_eq!(status, StatusCode::FORBIDDEN, "{method} {route}");
            assert_eq!(body["error"], "agent_action_blocked", "{method} {route}");
            assert_eq!(body["category"], *category, "{method} {route}");
            assert_eq!(headers[header::CACHE_CONTROL], "no-store");
        }
        for (method, uri) in [
            (Method::DELETE, "/api/builds"),
            (Method::POST, "/api/unknown"),
            (Method::GET, "/api/unknown"),
        ] {
            let (status, _, body) = Call::agent(method, uri).send(&app).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{uri}");
            assert_eq!(parsed(&body)["category"], "other");
        }
    }
}

#[tokio::test]
async fn rejection_reaches_the_issuer_log() {
    let harness = harness().await;
    let (status, _, body) = Call::agent(Method::POST, "/api/builds")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let body = parsed(&body);
    assert_eq!(body["message"], BLOCKED_MESSAGE);
    assert_eq!(body["detail"], body["message"]);

    let (internal, validation) = harness.stub.validations.lock().expect("validations")[0].clone();
    assert_eq!(internal, "test-internal");
    assert_eq!(
        validation,
        json!({ "token": "agt_active", "client_ip": "203.0.113.7", "service": "website" })
    );

    tokio::time::timeout(PATIENCE, harness.stub.arrived.notified())
        .await
        .expect("reject event");
    let events = harness.stub.events.lock().expect("events").clone();
    let event = &events[0];
    assert_eq!(event["kind"], "reject");
    assert_eq!(event["session_id"], SESSION_ID);
    assert_eq!(event["service"], "website");
    assert_eq!(event["method"], "POST");
    assert_eq!(event["route"], "/api/builds");
    assert_eq!(event["category"], "social");
    assert_eq!(event["event_id"].as_str().map(str::len), Some(36));
    assert!(!event.to_string().contains("agt_"));
}

#[tokio::test]
async fn navigation_gets_a_styled_refusal_page_for_every_status() {
    let harness = harness().await;
    let cases = [
        (
            "401",
            Call::new(Method::GET, "/api/auth/discord/login")
                .header("cookie", "agent_dash_session=agt_revoked")
                .header("x-ddc-client-ip", "203.0.113.7")
                .header("accept", "text/html"),
            StatusCode::UNAUTHORIZED,
            "Die Agenten-Sitzung ist abgelaufen oder ungültig.",
            false,
        ),
        (
            "403",
            Call::agent(Method::GET, "/api/auth/discord/login").header("accept", "text/html"),
            StatusCode::FORBIDDEN,
            BLOCKED_MESSAGE,
            true,
        ),
        (
            "503",
            Call::new(Method::GET, "/api/auth/discord/login")
                .header("cookie", "agent_dash_session=agt_broken")
                .header("x-ddc-client-ip", "203.0.113.7")
                .header("accept", "text/html"),
            StatusCode::SERVICE_UNAVAILABLE,
            "Die Agenten-Sitzung kann gerade nicht geprüft werden.",
            true,
        ),
    ];

    for (label, call, expected_status, expected_message, expect_home_link) in cases {
        let (status, headers, body) = call.send(&harness.app).await;
        let html = String::from_utf8_lossy(&body);
        assert_eq!(status, expected_status, "{label}");
        assert_eq!(
            headers[header::CONTENT_TYPE],
            "text/html; charset=utf-8",
            "{label}"
        );
        assert_eq!(headers[header::CACHE_CONTROL], "no-store", "{label}");
        assert_eq!(headers["x-robots-tag"], "noindex, nofollow", "{label}");
        assert!(
            headers[header::CONTENT_SECURITY_POLICY]
                .to_str()
                .expect("csp")
                .contains("style-src 'unsafe-inline'"),
            "{label}"
        );
        assert!(!headers.contains_key(header::SET_COOKIE), "{label}");
        assert!(
            html.contains(
                "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
            ),
            "{label}"
        );
        assert!(
            html.contains("<meta name=\"robots\" content=\"noindex, nofollow\">"),
            "{label}"
        );
        assert!(html.contains("<h1>Agenten-Sitzung</h1>"), "{label}");
        assert!(html.contains(expected_message), "{label}");
        assert!(html.contains("class=\"guidance\""), "{label}");
        assert!(
            html.contains(
                "href=\"https://deutsche-deadlock-community.de/agent-login\">Agenten-Sitzung beenden</a>"
            ),
            "{label}"
        );
        assert_eq!(
            html.contains("href=\"/\">Zur Startseite</a>"),
            expect_home_link,
            "{label}"
        );
        assert!(!html.contains("<script"), "{label}");
        assert!(!html.contains("<link"), "{label}");
        assert!(!html.contains("<img"), "{label}");
        assert!(!html.contains("url("), "{label}");
        assert!(!html.contains('—'), "{label}");
        assert!(!html.contains('–'), "{label}");
    }
}

#[tokio::test]
async fn json_refusals_always_include_detail_matching_message() {
    let harness = harness().await;
    for (token, expected, code, message) in [
        (
            "agt_revoked",
            StatusCode::UNAUTHORIZED,
            "agent_session_invalid",
            "Die Agenten-Sitzung ist abgelaufen oder ungültig.",
        ),
        (
            "agt_active",
            StatusCode::FORBIDDEN,
            "agent_action_blocked",
            BLOCKED_MESSAGE,
        ),
        (
            "agt_broken",
            StatusCode::SERVICE_UNAVAILABLE,
            "agent_session_unavailable",
            "Die Agenten-Sitzung kann gerade nicht geprüft werden.",
        ),
    ] {
        let (status, headers, body) = Call::new(Method::POST, "/api/builds")
            .header("cookie", format!("agent_dash_session={token}"))
            .header("x-ddc-client-ip", "203.0.113.7")
            .send(&harness.app)
            .await;
        let json = parsed(&body);
        assert_eq!(status, expected, "{token}");
        assert_eq!(json["error"], code, "{token}");
        assert_eq!(json["message"], message, "{token}");
        assert_eq!(json["detail"], message, "{token}");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store", "{token}");
        assert!(!headers.contains_key(header::SET_COOKIE), "{token}");
    }
}

#[tokio::test]
async fn free_text_headers_with_agt_prefix_pass_while_credential_headers_fail() {
    let harness = harness().await;
    for (header_name, header_value) in [
        ("x-actor-display-name", "agt_smith"),
        ("x-display-name", "agt_smith"),
        ("user-agent", "agt_smith/1.0"),
        (
            "referer",
            "https://deutsche-deadlock-community.de/u/agt_smith",
        ),
    ] {
        let (status, _, _) = Call::new(Method::GET, "/api/health")
            .header(header_name, header_value)
            .send(&harness.app)
            .await;
        assert_eq!(status, StatusCode::OK, "{header_name}: {header_value}");
    }

    for (header_name, header_value) in [
        ("authorization", "Bearer agt_active"),
        ("proxy-authorization", "Basic agt_active"),
        ("x-internal-token", "agt_active"),
        ("x-bot-token", "agt_active"),
        ("x-api-key", "agt_active"),
        ("x-admin-user", "agt_active"),
        ("x-admin-validated", "agt_active"),
    ] {
        let (status, _, body) = Call::new(Method::GET, "/api/health")
            .header(header_name, header_value)
            .send(&harness.app)
            .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{header_name}");
        assert_eq!(
            parsed(&body)["error"],
            "agent_session_invalid",
            "{header_name}"
        );
    }
}

#[tokio::test]
async fn unavailable_logs_the_cause_and_never_a_token() {
    use std::io::Write;
    use tracing_subscriber::fmt::MakeWriter;

    #[derive(Clone, Default)]
    struct LogBuffer(Arc<Mutex<Vec<u8>>>);

    impl<'a> MakeWriter<'a> for LogBuffer {
        type Writer = BufferWriter;
        fn make_writer(&'a self) -> Self::Writer {
            BufferWriter(self.0.clone())
        }
    }

    struct BufferWriter(Arc<Mutex<Vec<u8>>>);

    impl Write for BufferWriter {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0.lock().expect("log lock").extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    let harness = harness().await;
    let capture = LogBuffer::default();
    let subscriber = tracing_subscriber::fmt()
        .with_writer(capture.clone())
        .with_ansi(false)
        .with_max_level(tracing::Level::WARN)
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);

    let take_logs = || {
        let mut buf = capture.0.lock().expect("log lock");
        let text = String::from_utf8_lossy(&buf).to_string();
        buf.clear();
        text
    };

    let (status, _, _) = Call::new(Method::GET, "/api/auth/me")
        .header("cookie", "agent_dash_session=agt_broken")
        .header("x-ddc-client-ip", "203.0.113.7")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let logs = take_logs();
    assert!(logs.contains("cause=\"status\""), "logs: {logs}");
    assert!(logs.contains("status=500"), "logs: {logs}");
    assert!(!logs.contains("agt_"), "logs: {logs}");
    assert!(!logs.contains("test-internal"), "logs: {logs}");

    for token in ["agt_garbage", "agt_noidentity"] {
        let (status, _, _) = Call::new(Method::GET, "/api/auth/me")
            .header("cookie", format!("agent_dash_session={token}"))
            .header("x-ddc-client-ip", "203.0.113.7")
            .send(&harness.app)
            .await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        let logs = take_logs();
        assert!(
            logs.contains("cause=\"unreadable_body\""),
            "{token}: {logs}"
        );
        assert!(!logs.contains("agt_"), "{token}: {logs}");
        assert!(!logs.contains("test-internal"), "{token}: {logs}");
    }

    let mut timeout_cfg = isolated_config(
        &harness.state.cfg.dashboard_internal_api_base,
        ScrimBackendMode::Legacy,
    );
    timeout_cfg.agent_issuer_timeout_ms = 50;
    let timeout_app = app::router(state_for(harness.db.pool().clone(), timeout_cfg));
    let (status, _, _) = Call::new(Method::GET, "/api/auth/me")
        .header("cookie", "agent_dash_session=agt_slow")
        .header("x-ddc-client-ip", "203.0.113.7")
        .send(&timeout_app)
        .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let logs = take_logs();
    assert!(logs.contains("cause=\"timeout\""), "logs: {logs}");
    assert!(!logs.contains("agt_"), "logs: {logs}");
    assert!(!logs.contains("test-internal"), "logs: {logs}");

    let mut net_cfg = isolated_config(DEAD_BASE, ScrimBackendMode::Legacy);
    net_cfg.master_broker_token = Some("test-internal".to_string());
    let net_app = app::router(state_for(harness.db.pool().clone(), net_cfg));
    let (status, _, _) = Call::agent(Method::GET, "/api/auth/me")
        .send(&net_app)
        .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let logs = take_logs();
    assert!(logs.contains("cause=\"network\""), "logs: {logs}");
    assert!(!logs.contains("agt_"), "logs: {logs}");
    assert!(!logs.contains("test-internal"), "logs: {logs}");

    let mut no_token_cfg = isolated_config(
        &harness.state.cfg.dashboard_internal_api_base,
        ScrimBackendMode::Legacy,
    );
    no_token_cfg.master_broker_token = None;
    let no_token_app = app::router(state_for(harness.db.pool().clone(), no_token_cfg));
    let (status, _, _) = Call::agent(Method::GET, "/api/auth/me")
        .send(&no_token_app)
        .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    let logs = take_logs();
    assert!(logs.contains("cause=\"missing_token\""), "logs: {logs}");
    assert!(!logs.contains("agt_"), "logs: {logs}");

    for (cause, values) in [
        ("client_ip_missing", vec![]),
        ("client_ip_doubled", vec!["203.0.113.7", "203.0.113.7"]),
        ("client_ip_unreadable", vec!["unbekannt"]),
    ] {
        let app = app::router(harness.state.clone());
        let call = || {
            values.iter().fold(
                Call::new(Method::GET, "/api/auth/me")
                    .header("cookie", "agent_dash_session=agt_active"),
                |call, value| call.header("x-ddc-client-ip", *value),
            )
        };
        let (status, _, _) = call().send(&app).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{cause}");
        let logs = take_logs();
        assert!(
            logs.contains(&format!("cause=\"{cause}\"")),
            "{cause}: {logs}"
        );
        assert!(logs.contains("x-ddc-client-ip"), "{cause}: {logs}");
        assert!(!logs.contains("agt_"), "{cause}: {logs}");
        call().send(&app).await;
        assert_eq!(take_logs(), "", "{cause}: repeated within a minute");
    }
}

#[tokio::test]
async fn missing_local_proof_never_reaches_the_issuer() {
    let harness = harness().await;
    let base = || Call::new(Method::GET, "/api/auth/me");
    let cookie = || base().header("cookie", "agent_dash_session=agt_active");
    let with_ip = |call: Call| call.header("x-ddc-client-ip", "203.0.113.7");
    let mut outside = with_ip(cookie());
    outside.peer = Some(SocketAddr::from(([192, 0, 2, 9], 40000)));
    let mut no_peer = with_ip(cookie());
    no_peer.peer = None;

    let calls = [
        with_ip(base().header("cookie", "agent_dash_session=")),
        with_ip(base().header("cookie", "agent_dash_session")),
        with_ip(base().header("cookie", "agent_dash_session=nope")),
        with_ip(base().header(
            "cookie",
            "agent_dash_session=agt_active; agent_dash_session=agt_active",
        )),
        with_ip(cookie().header("cookie", "agent_dash_session=agt_active")),
        with_ip(base().header(
            "cookie",
            format!("agent_dash_session=agt_{}", "a".repeat(200)),
        )),
        cookie(),
        cookie().header("x-ddc-client-ip", "unbekannt"),
        cookie().header("x-ddc-client-ip", "203.0.113.7, 127.0.0.1"),
        with_ip(with_ip(cookie())),
        cookie().header("x-forwarded-for", "203.0.113.7"),
        outside,
        no_peer,
    ];
    for (index, call) in calls.into_iter().enumerate() {
        let (status, _, body) = call.send(&harness.app).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "case {index}");
        assert_eq!(parsed(&body)["error"], "agent_session_invalid");
    }
    assert!(harness
        .stub
        .validations
        .lock()
        .expect("validations")
        .is_empty());
}

fn login_cookie(state: &AppState) -> String {
    let secret = state
        .cfg
        .auth_session_secret
        .as_ref()
        .expect("session secret");
    let token = jsonwebtoken::encode(
        &jsonwebtoken::Header::new(jsonwebtoken::Algorithm::HS256),
        &json!({
            "sub": "4242",
            "username": "mensch",
            "iat": Utc::now().timestamp(),
            "exp": (Utc::now() + ChronoDuration::hours(1)).timestamp(),
        }),
        &jsonwebtoken::EncodingKey::from_secret(secret.as_bytes()),
    )
    .expect("jwt");
    format!("{}={token}", state.auth.session_cookie_name())
}

#[tokio::test]
async fn issuer_answers_never_fall_back_to_the_real_login() {
    let harness = harness().await;
    let login = login_cookie(&harness.state);
    for (token, expected, error) in [
        ("agt_revoked", 401, "agent_session_invalid"),
        ("agt_expired", 401, "agent_session_invalid"),
        ("agt_broken", 503, "agent_session_unavailable"),
        ("agt_garbage", 503, "agent_session_unavailable"),
        ("agt_noidentity", 503, "agent_session_unavailable"),
    ] {
        let (status, headers, body) = Call::new(Method::GET, "/api/auth/me")
            .header("cookie", format!("{login}; agent_dash_session={token}"))
            .header("x-ddc-client-ip", "203.0.113.7")
            .header("x-admin-validated", "1")
            .send(&harness.app)
            .await;
        assert_eq!(status.as_u16(), expected, "{token}");
        assert_eq!(parsed(&body)["error"], error, "{token}");
        assert!(!headers.contains_key(header::SET_COOKIE));
    }

    for configure in [
        (|cfg: &mut Config| cfg.dashboard_internal_api_base = DEAD_BASE.to_string())
            as fn(&mut Config),
        |cfg: &mut Config| cfg.master_broker_token = None,
    ] {
        let mut cfg = isolated_config(
            &harness.state.cfg.dashboard_internal_api_base,
            ScrimBackendMode::Legacy,
        );
        configure(&mut cfg);
        let app = app::router(state_for(harness.db.pool().clone(), cfg));
        let (status, _, _) = Call::agent(Method::GET, "/api/auth/me").send(&app).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    }
}

#[tokio::test]
async fn agent_token_outside_its_cookie_is_rejected() {
    let harness = harness().await;
    let session = harness.state.auth.session_cookie_name().to_string();
    let issued_body = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklm01-_";
    assert_eq!(issued_body.len(), 43);
    let issued = format!("agt_{issued_body}");
    let encoded_issued = format!("%61gt_{issued_body}");
    let get = || Call::new(Method::GET, "/api/auth/me");
    let calls = [
        get().header("cookie", format!("{session}=agt_active")),
        get().header("cookie", "auth_token=agt_active"),
        get().header("cookie", "auth_token=\"agt_active\""),
        get().header("authorization", "Bearer agt_active"),
        get().header("x-internal-token", "agt_active"),
        get().header("x-admin-user", "agt_active"),
        Call::new(Method::GET, &format!("/api/auth/me?token={issued}")),
        Call::new(Method::GET, &format!("/api/auth/me?token={encoded_issued}")),
        Call::new(Method::GET, &format!("/api/builds/{issued}")),
        Call::new(Method::GET, &format!("/api/builds/{encoded_issued}")),
        Call::agent(Method::GET, "/api/auth/me").header("authorization", "Bearer agt_active"),
    ];
    for (index, call) in calls.into_iter().enumerate() {
        let (status, _, _) = call.send(&harness.app).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "case {index}");
    }
    assert!(harness
        .stub
        .validations
        .lock()
        .expect("validations")
        .is_empty());
}

#[tokio::test]
async fn short_agt_text_in_query_and_path_passes_for_normal_users() {
    let harness = harness().await;
    let short_42 = format!("agt_{}", "a".repeat(42));
    for uri in [
        "/api/health?q=agt_smith",
        "/api/health?q=agt_",
        &format!("/api/health?q={short_42}"),
        "/api/builds/agt_smith",
        "/api/builds/agt_",
        &format!("/api/builds/{short_42}"),
    ] {
        let (status, _, body) = Call::new(Method::GET, uri).send(&harness.app).await;
        assert_ne!(
            status,
            StatusCode::UNAUTHORIZED,
            "{uri}: {:?}",
            parsed(&body)
        );
        assert_ne!(parsed(&body)["error"], "agent_session_invalid", "{uri}");
    }
    assert!(harness
        .stub
        .validations
        .lock()
        .expect("validations")
        .is_empty());
}

#[tokio::test]
async fn agent_issuer_timeout_config_controls_guard_timeout() {
    let harness = harness_with(|cfg| cfg.agent_issuer_timeout_ms = 50).await;

    let (status, _, body) = Call::new(Method::GET, "/api/auth/me")
        .header("cookie", "agent_dash_session=agt_slow")
        .header("x-ddc-client-ip", "203.0.113.7")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(parsed(&body)["error"], "agent_session_unavailable");
}

#[tokio::test]
async fn existing_login_is_unchanged() {
    let harness = harness().await;
    let login = login_cookie(&harness.state);

    let (status, headers, body) = Call::new(Method::GET, "/api/auth/me")
        .header("cookie", login.clone())
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(parsed(&body)["user"]["username"], "mensch");
    assert!(!headers.contains_key(header::CACHE_CONTROL));

    let (status, headers, _) = Call::new(Method::POST, "/api/auth/logout")
        .header("cookie", login)
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(headers.contains_key(header::SET_COOKIE));

    let (status, _, body) = Call::new(Method::GET, "/api/auth/me")
        .header("x-admin-validated", "1")
        .header("x-admin-user", "betrieb")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(parsed(&body)["user"]["username"], "betrieb");

    assert!(harness
        .stub
        .validations
        .lock()
        .expect("validations")
        .is_empty());
}

#[tokio::test]
async fn agent_identity_wins_over_every_other_login() {
    let harness = harness().await;
    let login = login_cookie(&harness.state);
    let (status, headers, body) = Call::new(Method::GET, "/api/auth/me")
        .header("cookie", format!("{login}; agent_dash_session=agt_active"))
        .header("x-ddc-client-ip", "203.0.113.7")
        .header("x-admin-validated", "1")
        .header("x-admin-user", "betrieb")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    let user = &parsed(&body)["user"];
    assert_eq!(user["id"], DISCORD_ID);
    assert_eq!(user["username"], "earlysalty");
    assert_eq!(user["role"], "admin");
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert!(!headers.contains_key(header::SET_COOKIE));
}

#[tokio::test]
async fn login_lookup_outside_the_guard_fails_closed() {
    let harness = harness().await;
    let mut headers = HeaderMap::new();
    headers.insert(
        header::COOKIE,
        "agent_dash_session=agt_active".parse().expect("cookie"),
    );
    headers.insert("x-admin-validated", "1".parse().expect("header"));
    let peer = Some(SocketAddr::from(([127, 0, 0, 1], 40000)));
    assert!(crate::auth::current_user(&harness.state, &headers, peer)
        .await
        .is_err());
}

#[tokio::test]
async fn upstream_writes_are_refused_inside_an_agent_session() {
    use crate::scrim_upstream::{
        ScrimActorAssertion, ScrimUpstreamClient, ScrimUpstreamError, ScrimUpstreamKind,
        ScrimUpstreamRequest,
    };

    let harness = harness().await;
    let upstream = ScrimUpstreamClient::new(&harness.state.cfg, &harness.state.scrim_http);
    let session = Session {
        id: SESSION_ID.to_string(),
        discord_user_id: DISCORD_ID.to_string(),
        twitch_login: "earlysalty".to_string(),
        display_name: "EarlySalty".to_string(),
    };
    for method in [Method::POST, Method::PUT, Method::PATCH, Method::DELETE] {
        let request = ScrimUpstreamRequest {
            kind: ScrimUpstreamKind::Turnier,
            method,
            path_and_query: "/internal/scrim/v1/teams".to_string(),
            request_id: "test".to_string(),
            actor: ScrimActorAssertion {
                discord_id: DISCORD_ID.to_string(),
                display_name: "EarlySalty".to_string(),
            },
            idempotency_key: None,
            body: None,
        };
        let result = SESSION.scope(session.clone(), upstream.send(request)).await;
        assert!(matches!(result, Err(ScrimUpstreamError::AgentWrite)));
    }
}

async fn snapshot(pool: &PgPool) -> BTreeMap<String, String> {
    let tables = sqlx::query(
        "SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables \
         WHERE schemaname NOT IN ('pg_catalog', 'information_schema') \
         AND schemaname NOT LIKE '%timescaledb%'",
    )
    .fetch_all(pool)
    .await
    .expect("tables");
    let mut state = BTreeMap::new();
    for table in tables {
        let name: String = table.get("name");
        let digest: String = sqlx::query_scalar(&format!(
            "SELECT md5(coalesce(string_agg(t::text, ',' ORDER BY t::text), '')) FROM {name} t"
        ))
        .fetch_one(pool)
        .await
        .expect("table digest");
        state.insert(name, digest);
    }
    state
}

#[tokio::test]
async fn agent_reads_change_no_row() {
    let harness = harness().await;
    sqlx::query(
        "INSERT INTO coaching.sessions (id, discord_user_id, discord_username, status, created_at) \
         VALUES ('1', 4242, 'mensch', 'completed', now())",
    )
    .execute(harness.db.pool())
    .await
    .expect("session seed");
    let before = snapshot(harness.db.pool()).await;

    let mounted = mounted_routes(ScrimBackendMode::Legacy);
    for (method, route, access) in ROUTES {
        if *access != Access::Read || !mounted.contains(&(method.to_string(), route.to_string())) {
            continue;
        }
        let (status, headers, _) = Call::agent(Method::GET, &sample_uri(route))
            .send(&harness.app)
            .await;
        eprintln!("agent read {status} {route}");
        assert_ne!(status, StatusCode::UNAUTHORIZED, "{route}");
        assert!(!headers.contains_key(header::SET_COOKIE), "{route}");
    }
    let after = snapshot(harness.db.pool()).await;
    let changed: Vec<_> = after
        .iter()
        .filter(|(name, digest)| before.get(*name) != Some(*digest))
        .map(|(name, _)| name)
        .collect();
    assert!(changed.is_empty(), "agent reads changed {changed:?}");

    let (status, _, _) = Call::new(Method::GET, "/api/coaching/platform/coachees")
        .header("x-admin-validated", "1")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_ne!(
        snapshot(harness.db.pool()).await,
        before,
        "control: the seeded row must trigger a write for a real admin"
    );
}

#[tokio::test]
async fn agent_sees_session_players_without_a_stored_profile() {
    let harness = harness().await;
    let pool = harness.db.pool();
    for statement in [
        "INSERT INTO coaching.coachees \
         (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
         VALUES ('stored', 4241, 'alt', 'alt', now(), now())",
        "INSERT INTO coaching.sessions \
         (id, discord_user_id, discord_username, status, created_at) \
         VALUES ('s-old', 4241, 'alt', 'completed', now()), \
                ('s-new', 4242, 'neu', 'completed', now()), \
                ('s-new-2', 4242, 'neu', 'active', now() - interval '1 day'), \
                ('s-other', 4243, 'weiter', 'active', now()), \
                ('s-none', NULL, NULL, 'active', now())",
        "INSERT INTO coaching.session_notes \
         (id, session_id, content, visibility, created_at, updated_at) \
         VALUES ('n1', 's-new', 'Lane halten', 'shared_with_user', now(), now())",
    ] {
        sqlx::query(statement).execute(pool).await.expect("seed");
    }
    let before = snapshot(pool).await;
    let read = |uri: &'static str| {
        let app = harness.app.clone();
        async move {
            let (status, _, body) = Call::agent(Method::GET, uri).send(&app).await;
            assert_eq!(status, StatusCode::OK, "{uri}");
            parsed(&body)
        }
    };

    let agent_list = read("/api/coaching/platform/coachees").await;
    let detail = read("/api/coaching/platform/coach/coachings/s-new").await;
    assert_eq!(detail["player"]["coachee_id"], Value::Null);
    assert_eq!(detail["player"]["profile_missing"], true);
    assert_eq!(detail["takeaways"][0]["content"], "Lane halten");
    let stored = read("/api/coaching/platform/coach/coachings/s-old").await;
    assert_eq!(stored["player"]["coachee_id"], "stored");
    assert!(stored["player"].get("profile_missing").is_none());
    let nobody = read("/api/coaching/platform/coach/coachings/s-none").await;
    assert_eq!(nobody["player"]["coachee_id"], Value::Null);
    assert!(nobody["player"].get("profile_missing").is_none());
    assert_eq!(snapshot(pool).await, before, "agent reads wrote rows");

    let (status, _, body) = Call::new(Method::GET, "/api/coaching/platform/coachees")
        .header("x-admin-validated", "1")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    let owner_list = parsed(&body);
    let comparable = |list: &Value| {
        list["coachees"]
            .as_array()
            .expect("coachees")
            .iter()
            .map(|entry| {
                let mut entry = entry.as_object().expect("coachee").clone();
                entry.remove("id");
                entry.remove("profile_missing");
                entry
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(comparable(&agent_list), comparable(&owner_list));
    let marked: Vec<_> = agent_list["coachees"]
        .as_array()
        .expect("coachees")
        .iter()
        .map(|entry| {
            (
                entry["id"].is_null(),
                entry.get("profile_missing").is_some(),
            )
        })
        .collect();
    assert_eq!(marked, [(true, true), (true, true), (false, false)]);
    assert!(!body
        .windows(b"profile_missing".len())
        .any(|part| part == b"profile_missing"));
}

async fn seed_activity(pool: &PgPool, discord_id: i64) {
    sqlx::query("INSERT INTO core.users (discord_id, global_name) VALUES ($1, 'EarlySalty')")
        .bind(discord_id)
        .execute(pool)
        .await
        .expect("user");
    sqlx::query(
        "INSERT INTO activity.voice_session_log \
         (id, user_id, guild_id, channel_id, channel_name, started_at, ended_at, duration_seconds, points) \
         VALUES (1, $1, $2, 2, 'Lobby', '2026-06-01 10:00+00', '2026-06-01 11:00+00', 3600, 0)",
    )
    .bind(discord_id)
    .bind(crate::routes::platform::COMMUNITY_GUILD_ID as i64)
    .execute(pool)
    .await
    .expect("voice session");
}

#[tokio::test]
async fn agent_wrapped_view_leaves_the_cache_alone() {
    let harness = harness().await;
    let discord_id: i64 = DISCORD_ID.parse().expect("discord id");
    let pool = harness.db.pool();
    seed_activity(pool, discord_id).await;
    let before = snapshot(pool).await;

    let (status, _, _) = Call::agent(Method::GET, "/api/wrapped/me?year=2026")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(snapshot(pool).await, before);

    sqlx::query("INSERT INTO core.user_privacy (user_id, opted_out) VALUES ($1, true)")
        .bind(discord_id)
        .execute(pool)
        .await
        .expect("opt-out");
    sqlx::query(
        "INSERT INTO website_wrapped.payloads (discord_id, year, payload) VALUES ($1, 2026, '{}')",
    )
    .bind(discord_id)
    .execute(pool)
    .await
    .expect("stale payload");
    let before = snapshot(pool).await;
    let (status, _, body) = Call::agent(Method::GET, "/api/wrapped/me?year=2026")
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(parsed(&body)["state"], "opted_out");
    assert_eq!(snapshot(pool).await, before);

    let token = harness
        .state
        .auth
        .create_session_jwt(DISCORD_ID, "mensch", "user", Some("Mensch"), None)
        .expect("session");
    let cookie = format!("{}={token}", harness.state.auth.session_cookie_name());
    let (status, _, _) = Call::new(Method::GET, "/api/wrapped/me?year=2026")
        .header("cookie", cookie)
        .send(&harness.app)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_ne!(snapshot(pool).await, before, "control: a real view writes");
}

#[tokio::test]
async fn refused_event_batch_does_not_block_later_events() {
    let harness = harness().await;
    *harness.stub.refusal.lock().expect("refusal") = Some(StatusCode::BAD_REQUEST);
    for _ in 0..2 {
        Call::agent(Method::POST, "/api/builds")
            .send(&harness.app)
            .await;
        tokio::time::timeout(PATIENCE, harness.stub.arrived.notified())
            .await
            .expect("event batch");
    }
    let events = harness.stub.events.lock().expect("events").clone();
    assert_eq!(events.len(), 2);
    assert_ne!(events[0]["event_id"], events[1]["event_id"]);
}
