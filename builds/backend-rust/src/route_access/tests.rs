use std::{
    collections::BTreeSet,
    net::{Ipv4Addr, SocketAddr},
    sync::Arc,
};

use axum::{
    body::{to_bytes, Body},
    extract::{ConnectInfo, Request},
    http::{header, Method, StatusCode},
    response::IntoResponse,
    Router,
};
use serde_json::Value;
use sqlx::{postgres::PgPoolOptions, PgPool};
use tower::ServiceExt;

use super::{Access, ROUTES};
use crate::{
    app::{router, routes, AppState},
    config::{Config, ScrimBackendMode},
    discord_broker::ReqwestDiscordRoleBroker,
};

const HOST: &str = "deutsche-deadlock-community.de";
const MODES: [ScrimBackendMode; 2] = [ScrimBackendMode::Legacy, ScrimBackendMode::Proxy];
const METHODS: [Method; 7] = [
    Method::GET,
    Method::POST,
    Method::PUT,
    Method::PATCH,
    Method::DELETE,
    Method::OPTIONS,
    Method::TRACE,
];
const REGISTERED: u16 = 299;
const CLOSED_UPSTREAM: &str = "http://127.0.0.1:9";

fn state(pool: PgPool, mode: ScrimBackendMode) -> AppState {
    std::env::set_var("TWITCH_INTERNAL_API_TOKEN", "test-secret-xyz");
    std::env::set_var("AUTH_SESSION_SECRET", "test-session-secret");
    let mut cfg = Config::from_env();
    cfg.scrim_backend_mode = mode;
    cfg.ddc_cookie_domain = HOST.to_string();
    cfg.ddl_creator_role_id = None;
    cfg.discord_bot_token = None;
    for base in [
        &mut cfg.dashboard_internal_api_base,
        &mut cfg.twitch_internal_api_base,
        &mut cfg.master_broker_base,
        &mut cfg.scrim_turnier_base,
        &mut cfg.scrim_ai_base,
    ] {
        *base = CLOSED_UPSTREAM.to_string();
    }
    let broker = Arc::new(ReqwestDiscordRoleBroker::from_config(&cfg).expect("broker client"));
    AppState::for_test_pool_with_broker(pool, cfg, broker)
}

fn concrete(template: &str) -> String {
    template
        .split('/')
        .map(|part| match part {
            "{provider}" => "steam",
            part if part.starts_with('{') => "1",
            part => part,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn templates(router: &Router<AppState>) -> BTreeSet<String> {
    format!("{router:?}")
        .split('"')
        .filter(|part| part.starts_with('/'))
        .map(str::to_string)
        .collect()
}

async fn registered(mode: ScrimBackendMode) -> BTreeSet<(String, String)> {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://route-access@127.0.0.1:1/none")
        .expect("lazy pool");
    let probe = routes(mode)
        .route_layer(axum::middleware::from_fn(
            |_request: Request, _next: axum::middleware::Next| async {
                StatusCode::from_u16(REGISTERED)
                    .expect("probe status")
                    .into_response()
            },
        ))
        .method_not_allowed_fallback(|| async { StatusCode::METHOD_NOT_ALLOWED })
        .with_state(state(pool, mode));
    let mut found = BTreeSet::new();
    for template in templates(&routes(mode)) {
        for method in METHODS {
            let request = Request::builder()
                .method(method.clone())
                .uri(concrete(&template))
                .body(Body::empty())
                .expect("probe request");
            let response = probe.clone().oneshot(request).await.expect("probe");
            if response.status().as_u16() == REGISTERED {
                found.insert((method.to_string(), template.clone()));
            }
        }
    }
    found
}

#[tokio::test]
async fn every_route_declares_its_access_level() {
    let declared: BTreeSet<(String, String)> = ROUTES
        .iter()
        .map(|(method, route, _)| (method.to_string(), route.to_string()))
        .collect();
    assert_eq!(declared.len(), ROUTES.len(), "duplicate route declaration");

    let mut found = BTreeSet::new();
    for mode in MODES {
        found.extend(registered(mode).await);
    }

    let undeclared: Vec<_> = found.difference(&declared).collect();
    let stale: Vec<_> = declared.difference(&found).collect();
    assert!(
        undeclared.is_empty() && stale.is_empty(),
        "routes without a declared level: {undeclared:?}\ndeclared but not registered: {stale:?}"
    );
}

fn request(method: &str, path: &str, session: Option<&str>, body: &str) -> Request {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header(header::HOST, HOST)
        .header(header::ORIGIN, format!("https://{HOST}"))
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(cookie) = session {
        builder = builder.header(header::COOKIE, cookie);
    }
    let mut request = builder.body(Body::from(body.to_string())).expect("request");
    request
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::from((Ipv4Addr::LOCALHOST, 40000))));
    request
}

async fn send(app: &Router, request: Request) -> (StatusCode, Value) {
    let response = app.clone().oneshot(request).await.expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1 << 20).await.expect("body");
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn database() -> dl_central_db::TestDb {
    let db = dl_central_db::testing::test_pool()
        .await
        .expect("central test pool");
    crate::db::init(db.pool())
        .await
        .expect("website migrations");
    db
}

async fn session(state: &AppState, id: i64, role: &str) -> String {
    sqlx::query("INSERT INTO core.meta_users(id,username,display_name,role) VALUES($1,$2,$2,$3)")
        .bind(id)
        .bind(format!("route-access-{role}"))
        .bind(role)
        .execute(&state.pool)
        .await
        .expect("test user");
    let token = state
        .auth
        .create_session_jwt(&id.to_string(), "route-access", role, None, None)
        .expect("session");
    format!("{}={token}", state.auth.session_cookie_name())
}

fn valid_input(method: &str, route: &str) -> (&'static str, &'static str) {
    match (method, route) {
        ("POST", "/api/videos/channels") => ("", r#"{"channel":"x"}"#),
        ("PUT", "/api/videos/{id}/tags") => ("", r#"{"taxonomy_ids":[]}"#),
        ("POST", "/api/videos/playlists") | ("PUT", "/api/videos/playlists/{id}") => {
            ("", r#"{"title":"x"}"#)
        }
        ("POST", "/api/admin/videos/taxonomy") | ("PUT", "/api/admin/videos/taxonomy/{id}") => {
            ("", r#"{"dimension":"type","name":"x","slug":"x"}"#)
        }
        ("PATCH", "/api/coaching/requests/{request_id}/match") => ("?coach_id=1", "{}"),
        ("PATCH", "/api/coaching/admin/applications/{application_id}") => {
            ("?status=approved", "{}")
        }
        ("POST", "/api/scrim/teams") => ("", r#"{"name":"x"}"#),
        ("POST", "/api/scrim/teams/{id}/substitute") => (
            "",
            r#"{"participant_id":1,"window":{"day":"mon","from":0,"to":60}}"#,
        ),
        ("POST", "/api/scrim/teams/{id}/lagebild/corrections")
        | ("PATCH", "/api/scrim/matches/{id}/result-refs/{ref_id}") => ("", r#"{"message":"x"}"#),
        ("POST", "/api/scrim/match-request-batches") => (
            "",
            r#"{"deadline_at":"2027-01-01T00:00:00Z","pairings":[{"team_a_id":"1","slots":[{"day":"mon","from_minute":0,"to_minute":60},{"day":"tue","from_minute":0,"to_minute":60}]}]}"#,
        ),
        ("POST", "/api/scrims/match-requests") => (
            "",
            r#"{"deadline":"2027-01-01T00:00:00Z","matches":[{"team_a_id":"1","slots":[{"day":"mon","from":0,"to":60},{"day":"tue","from":0,"to":60}]}]}"#,
        ),
        ("PUT", "/api/scrim/matches/{id}/lobby-code") => ("", r#"{"lobby_code":"x"}"#),
        ("POST", "/api/scrims/matches/{id}/lobby-code") => ("", r#"{"code":"x"}"#),
        ("POST", "/api/scrim/matches/{id}/match-ids")
        | ("POST", "/api/scrims/matches/{id}/match-ids") => ("", r#"{"match_ids":["1"]}"#),
        _ => ("", "{}"),
    }
}

#[tokio::test]
async fn every_non_public_route_rejects_callers_without_the_level() {
    let db = database().await;
    let mut open = Vec::new();
    for mode in MODES {
        let state = state(db.pool().clone(), mode);
        let user = session(
            &state,
            940_100 + i64::from(mode == ScrimBackendMode::Proxy),
            "user",
        )
        .await;
        let available = registered(mode).await;
        let app = router(state);
        for (method, route, access) in ROUTES {
            if *access == Access::Public
                || !available.contains(&(method.to_string(), route.to_string()))
            {
                continue;
            }
            let (query, body) = valid_input(method, route);
            let path = format!("{}{query}", concrete(route));
            let (status, _) = send(&app, request(method, &path, None, body)).await;
            if !matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
                open.push(format!("{mode:?} anonymous {method} {route} -> {status}"));
            }
            if matches!(access, Access::Session | Access::BotOrSession) {
                continue;
            }
            let (status, _) = send(&app, request(method, &path, Some(&user), body)).await;
            if !matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
                open.push(format!("{mode:?} user {method} {route} -> {status}"));
            }
        }
    }
    assert!(open.is_empty(), "unprotected routes:\n{}", open.join("\n"));
}

#[tokio::test]
async fn non_public_data_stays_behind_the_level() {
    let db = database().await;
    let state = state(db.pool().clone(), ScrimBackendMode::Proxy);
    let admin = session(&state, 940_200, "admin").await;
    for sql in [
        "INSERT INTO tierlist.meta_tier_lists(id,name,owner_id,is_public,secret_code,tiers) \
         VALUES('public-list','Offen','admin',TRUE,'left-over-code','{}'::jsonb)",
        "INSERT INTO tierlist.meta_tier_lists(id,name,owner_id,is_public,secret_code,tiers) \
         VALUES('private-list','Privat','admin',FALSE,'private-code','{}'::jsonb)",
        "INSERT INTO coaching.coaches(id,discord_user_id,discord_username,display_name,status) \
         VALUES('pending-coach',940201,'pending','Pending','pending')",
        "INSERT INTO coaching.coaches(id,discord_user_id,discord_username,display_name,status) \
         VALUES('active-coach',940202,'active','Active','active')",
    ] {
        sqlx::query(sql)
            .execute(&state.pool)
            .await
            .expect("fixture");
    }
    let app = router(state);
    let get = |path: &'static str, cookie: Option<&'static str>| request("GET", path, cookie, "");

    let (status, users) = send(&app, request("GET", "/api/admin/users", Some(&admin), "")).await;
    assert_eq!(status, StatusCode::OK);
    let mut fields: Vec<_> = users[0].as_object().expect("user row").keys().collect();
    fields.sort();
    assert_eq!(
        fields,
        ["avatar_url", "display_name", "id", "role", "username"]
    );

    let (status, lists) = send(&app, get("/api/tierlists", None)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!lists.to_string().contains("secret_code"), "{lists}");
    let (status, list) = send(&app, get("/api/tierlists/public-list", None)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!list.to_string().contains("left-over-code"), "{list}");
    let (status, _) = send(&app, get("/api/tierlists/private-list", None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, list) = send(
        &app,
        get("/api/tierlists/private-list?secret=private-code", None),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["secret_code"], "private-code");

    let (status, _) = send(&app, get("/api/coaching/coaches/pending-coach", None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(&app, get("/api/coaching/coaches/active-coach", None)).await;
    assert_eq!(status, StatusCode::OK);

    let mut forged = get("/api/admin/users", None);
    forged
        .headers_mut()
        .insert("X-Admin-Validated", "1".parse().expect("header"));
    forged
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::from((
            Ipv4Addr::new(203, 0, 113, 7),
            40000,
        ))));
    let (status, _) = send(&app, forged).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _) = send(&app, request("HEAD", "/api/admin/users", None, "")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn inactive_owner_profile_save_returns_the_saved_row() {
    let db = database().await;
    let state = state(db.pool().clone(), ScrimBackendMode::Legacy);
    let admin = session(&state, 940_300, "admin").await;
    sqlx::query(
        "INSERT INTO coaching.coaches(id,discord_user_id,discord_username,display_name,status) \
         VALUES('inactive-coach',940300,'inactive','Alt','inactive')",
    )
    .execute(&state.pool)
    .await
    .expect("fixture");
    let app = router(state);

    let body = r#"{"discord_user_id":940300,"display_name":"Neu"}"#;
    let (status, saved) = send(
        &app,
        request("POST", "/api/coaching/coaches/profile", Some(&admin), body),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["display_name"], "Neu");
    assert_eq!(saved["status"], "inactive");

    let path = "/api/coaching/coaches/inactive-coach";
    let (status, _) = send(&app, request("GET", path, None, "")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn reviews_of_inactive_coaches_are_not_public() {
    let db = database().await;
    let state = state(db.pool().clone(), ScrimBackendMode::Legacy);
    for sql in [
        "INSERT INTO coaching.coaches(id,discord_user_id,discord_username,display_name,status) \
         VALUES('gone-coach',940401,'gone','Gone','inactive'), \
               ('here-coach',940402,'here','Here','active')",
        "INSERT INTO coaching.coach_reviews(id,coach_id,rating,feedback_text,created_at) \
         VALUES('gone-review','gone-coach',1,'weg',now()), \
               ('here-review','here-coach',5,'da',now())",
    ] {
        sqlx::query(sql)
            .execute(&state.pool)
            .await
            .expect("fixture");
    }
    let app = router(state);
    let reviews = |id: &str| {
        let path = format!("/api/coaching/coaches/{id}/reviews");
        request("GET", &path, None, "")
    };

    let unknown = send(&app, reviews("no-such-coach")).await;
    assert_eq!(send(&app, reviews("gone-coach")).await, unknown);
    let (status, list) = send(&app, reviews("here-coach")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list.as_array().map(Vec::len), Some(1), "{list}");
}

#[tokio::test]
async fn unlisted_method_on_a_listed_path_is_not_allowed() {
    let db = database().await;
    let app = router(state(db.pool().clone(), ScrimBackendMode::Legacy));
    let (status, _) = send(&app, request("PATCH", "/api/admin/users", None, "")).await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
}
