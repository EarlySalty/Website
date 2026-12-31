use std::sync::Arc;

use anyhow::Context;

use axum::{
    http::{header, Method},
    routing::{delete, get, patch, post, put},
    Router,
};
use reqwest::Client;
use sqlx::PgPool;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::{
    agent::AgentGuard,
    auth::Auth,
    config::{Config, ScrimBackendMode},
    db,
    discord_broker::{DynDiscordRoleBroker, ReqwestDiscordRoleBroker},
    discord_role_connection::{DynDiscordRoleConnectionClient, ReqwestDiscordRoleConnectionClient},
    patch_book::PatchBookCache,
    routes,
};

#[derive(Clone)]
pub struct AppState {
    inner: Arc<AppInner>,
}

pub struct AppInner {
    pub cfg: Config,
    pub pool: PgPool,
    pub http: Client,
    pub scrim_http: Client,
    pub discord_role_broker: DynDiscordRoleBroker,
    pub discord_role_connections: DynDiscordRoleConnectionClient,
    /// Pool auf die Twitch-Datenbank, per `default_transaction_read_only` auf
    /// Lesen festgelegt. Quelle fuer das Creator-Linked-Role-Profil; ohne
    /// `TWITCH_ANALYTICS_DSN` bleibt er leer und der Creator-Provider meldet
    /// "nicht abrufbar".
    pub twitch_pool: Option<PgPool>,
    pub brain_pool: PgPool,
    pub auth: Auth,
    pub patch_book: PatchBookCache,
}

impl AppState {
    pub async fn new(cfg: Config) -> anyhow::Result<Self> {
        cfg.validate_startup()?;
        let pool = db::connect().await?;
        db::init(&pool).await?;
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()?;
        let scrim_http = scrim_http_client(&cfg)?;
        let discord_role_broker = Arc::new(ReqwestDiscordRoleBroker::from_config(&cfg)?);
        let discord_role_connections =
            Arc::new(ReqwestDiscordRoleConnectionClient::from_config(&cfg)?);
        ensure_role_connection_schema(&pool).await?;
        let twitch_pool = connect_twitch_pool(&cfg);
        crate::discord_role_connection::report_unusable_field_key(&cfg);
        let brain_pool = crate::brain_db::connect(&cfg)?;
        let auth = Auth::new(cfg.clone());
        let state = Self {
            inner: Arc::new(AppInner {
                cfg,
                pool,
                http,
                scrim_http,
                discord_role_broker,
                discord_role_connections,
                twitch_pool,
                brain_pool,
                auth,
                patch_book: PatchBookCache::default(),
            }),
        };
        // Nicht awaiten: der Pool ist lazy, eine nicht erreichbare Twitch-DB
        // kostet hier bis zu acquire_timeout, und der Steam-Provider soll darauf
        // nicht warten. Die Meldung kommt Sekunden nach dem Start ins Journal.
        {
            let state = state.clone();
            tokio::spawn(async move { report_creator_source_health(&state).await });
        }
        crate::discord_role_connection::spawn_sync_worker(state.clone());
        if state.cfg.scrim_backend_mode == ScrimBackendMode::Legacy {
            crate::routes::scrim::spawn_substitute_sweep_worker(state.clone());
        }
        crate::video::spawn_ingest_worker(state.clone());
        crate::wrapped::spawn_cache_purge(state.pool.clone());
        crate::wrapped::spawn_precompute(state.clone());
        Ok(state)
    }

    #[cfg(test)]
    pub(crate) fn for_test_pool_with_broker(
        pool: PgPool,
        cfg: Config,
        discord_role_broker: DynDiscordRoleBroker,
    ) -> Self {
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .expect("test http client");
        let scrim_http = scrim_http_client(&cfg).expect("test scrim http client");
        let auth = Auth::new(cfg.clone());
        let discord_role_connections =
            Arc::new(ReqwestDiscordRoleConnectionClient::from_config(&cfg).expect("role client"));
        Self {
            inner: Arc::new(AppInner {
                cfg,
                brain_pool: pool.clone(),
                pool,
                http,
                scrim_http,
                discord_role_broker,
                discord_role_connections,
                twitch_pool: None,
                auth,
                patch_book: PatchBookCache::default(),
            }),
        }
    }

    #[cfg(test)]
    pub(crate) fn for_test_pool_with_clients(
        pool: PgPool,
        cfg: Config,
        discord_role_broker: DynDiscordRoleBroker,
        discord_role_connections: DynDiscordRoleConnectionClient,
    ) -> Self {
        Self::for_test_pool_with_clients_and_twitch(
            pool,
            cfg,
            discord_role_broker,
            discord_role_connections,
            None,
        )
    }

    #[cfg(test)]
    pub(crate) fn for_test_pool_with_clients_and_twitch(
        pool: PgPool,
        cfg: Config,
        discord_role_broker: DynDiscordRoleBroker,
        discord_role_connections: DynDiscordRoleConnectionClient,
        twitch_pool: Option<PgPool>,
    ) -> Self {
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .expect("test http client");
        let scrim_http = scrim_http_client(&cfg).expect("test scrim http client");
        let auth = Auth::new(cfg.clone());
        Self {
            inner: Arc::new(AppInner {
                cfg,
                brain_pool: pool.clone(),
                pool,
                http,
                scrim_http,
                discord_role_broker,
                discord_role_connections,
                twitch_pool,
                auth,
                patch_book: PatchBookCache::default(),
            }),
        }
    }
}

impl std::ops::Deref for AppState {
    type Target = AppInner;

    fn deref(&self) -> &Self::Target {
        &self.inner
    }
}

pub fn router(state: AppState) -> Router {
    let agent_guard = AgentGuard::new(&state);
    routes(state.cfg.scrim_backend_mode)
        .route_layer(axum::middleware::from_fn_with_state(
            state.clone(),
            crate::route_access::enforce,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            routes::scrim_proxy::scrim_browser_security_middleware,
        ))
        .layer(axum::middleware::from_fn_with_state(
            agent_guard,
            crate::agent::guard,
        ))
        .layer(cors_layer(&state.cfg))
        .with_state(state)
}

pub(crate) fn routes(mode: ScrimBackendMode) -> Router<AppState> {
    Router::new()
        .route("/api/videos", get(crate::video::public_feed))
        .route("/api/videos/taxonomy", get(crate::video::list_taxonomy))
        .route(
            "/api/videos/channels",
            get(crate::video::own_channels).post(crate::video::register_channel),
        )
        .route(
            "/api/videos/channels/{id}",
            delete(crate::video::detach_own_channel),
        )
        .route("/api/videos/mine", get(crate::video::own_videos))
        .route(
            "/api/videos/{id}/approve",
            post(crate::video::approve_video),
        )
        .route("/api/videos/{id}/hide", post(crate::video::hide_video))
        .route("/api/videos/{id}/tags", put(crate::video::tag_video))
        .route(
            "/api/videos/playlists",
            get(crate::video::list_playlists).post(crate::video::create_playlist),
        )
        .route(
            "/api/videos/playlists/{id}",
            get(crate::video::playlist_detail)
                .put(crate::video::update_playlist)
                .delete(crate::video::delete_playlist),
        )
        .route(
            "/api/videos/creators/{id}",
            get(crate::video::creator_profile),
        )
        .route(
            "/api/admin/videos/channels/{id}",
            delete(crate::video::detach_channel),
        )
        .route(
            "/api/admin/videos/taxonomy",
            post(crate::video::create_taxonomy),
        )
        .route(
            "/api/admin/videos/taxonomy/{id}",
            put(crate::video::update_taxonomy).delete(crate::video::delete_taxonomy),
        )
        .route("/api/health", get(routes::health))
        .route(
            "/api/public/patch-timeline",
            get(routes::public::patch_timeline),
        )
        .route(
            "/api/public/patch-timeline/events",
            get(routes::public::patch_timeline_events),
        )
        .route("/api/public/patch-notes", get(routes::public::patch_notes))
        .route("/api/auth/discord/login", get(routes::auth::discord_login))
        .route(
            "/api/auth/discord/callback",
            get(routes::auth::discord_callback),
        )
        .route(
            "/linked-role/{provider}",
            get(routes::linked_role::linked_role_login_for),
        )
        .route(
            "/auth/discord/{provider}/callback",
            get(routes::linked_role::linked_role_callback_for),
        )
        // Die Master-Application zeigt im Dev-Portal auf diese beiden Adressen.
        .route(
            "/api/auth/discord/linked-role/login",
            get(routes::linked_role::legacy_steam_login),
        )
        .route(
            "/api/auth/discord/linked-role/callback",
            get(routes::linked_role::legacy_steam_callback),
        )
        .route("/api/auth/me", get(routes::auth::me))
        .route("/api/wrapped/me", get(crate::wrapped::me))
        .route("/api/auth/logout", post(routes::auth::logout))
        .route(
            "/api/heroes",
            get(routes::meta::list_heroes).post(routes::meta::create_hero),
        )
        .route(
            "/api/heroes/{hero_id}",
            get(routes::meta::get_hero)
                .put(routes::meta::update_hero)
                .delete(routes::meta::delete_hero),
        )
        .route(
            "/api/builds",
            get(routes::meta::list_builds).post(routes::meta::create_build),
        )
        .route(
            "/api/builds/{build_id}",
            get(routes::meta::get_build)
                .put(routes::meta::update_build)
                .delete(routes::meta::delete_build),
        )
        .route(
            "/api/builds/{build_id}/vote",
            post(routes::meta::vote_build),
        )
        .route(
            "/api/builds/{build_id}/report",
            post(routes::meta::report_build),
        )
        .route("/api/items", get(routes::meta::list_items))
        .route("/api/items/{item_id}", get(routes::meta::get_item))
        .route(
            "/api/tierlists",
            get(routes::meta::list_tierlists).post(routes::meta::create_tierlist),
        )
        .route("/api/tierlists/my", get(routes::meta::my_tierlists))
        .route(
            "/api/tierlists/{list_id}",
            get(routes::meta::get_tierlist)
                .put(routes::meta::update_tierlist)
                .delete(routes::meta::delete_tierlist),
        )
        .route(
            "/api/tierlists/{list_id}/fork",
            post(routes::meta::fork_tierlist),
        )
        .route(
            "/api/patchnotes",
            get(routes::meta::list_patchnotes).post(routes::meta::create_patchnote),
        )
        .route(
            "/api/patchnotes/{note_id}",
            delete(routes::meta::delete_patchnote),
        )
        .route("/api/history", get(routes::meta::list_history))
        .route("/api/admin/reports", get(routes::meta::list_reports))
        .route(
            "/api/admin/reports/{report_id}",
            put(routes::meta::update_report),
        )
        .route("/api/admin/votes", get(routes::meta::list_votes))
        .route(
            "/api/admin/votes/{vote_id}",
            delete(routes::meta::delete_vote),
        )
        .route(
            "/api/admin/announcement",
            post(routes::meta::set_announcement),
        )
        .route(
            "/api/admin/announcement/{ann_id}",
            delete(routes::meta::delete_announcement),
        )
        .route("/api/admin/users", get(routes::meta::list_users))
        .route(
            "/api/admin/users/{user_id}/role",
            put(routes::meta::update_user_role),
        )
        .route(
            "/api/admin/discord-role-connections/metadata/{provider}",
            post(routes::linked_role::register_metadata_for),
        )
        .route(
            "/api/admin/discord-role-connections/metadata",
            post(routes::linked_role::register_metadata),
        )
        .route(
            "/api/internal/discord-role-connections/sync",
            post(routes::linked_role::sync_user),
        )
        .route("/api/coaching/coaches", get(routes::coaching::list_coaches))
        .route(
            "/api/coaching/coaches/profile",
            post(routes::coaching::create_or_update_coach_profile),
        )
        .route(
            "/api/coaching/coaches/apply",
            post(routes::coaching::apply_to_be_coach),
        )
        .route(
            "/api/coaching/coaches/{coach_id}",
            get(routes::coaching::get_coach),
        )
        .route(
            "/api/coaching/coaches/{coach_id}/reviews",
            get(routes::coaching::get_coach_reviews),
        )
        .route(
            "/api/coaching/requests",
            get(routes::coaching::list_coaching_requests)
                .post(routes::coaching::create_coaching_request),
        )
        .route(
            "/api/coaching/requests/{request_id}/match",
            patch(routes::coaching::match_coach_to_request),
        )
        .route(
            "/api/coaching/surveys",
            post(routes::coaching::submit_survey),
        )
        .route(
            "/api/coaching/dashboard",
            get(routes::coaching::get_coach_dashboard),
        )
        .route(
            "/api/coaching/sessions/{session_id}/end",
            post(routes::coaching::end_session),
        )
        .route(
            "/api/coaching/admin/applications/{application_id}",
            patch(routes::coaching::review_application),
        )
        .route(
            "/api/coaching/platform/sync",
            post(routes::platform::platform_sync),
        )
        .route(
            "/api/coaching/platform/overview",
            get(routes::platform::platform_overview),
        )
        .route(
            "/api/coaching/platform/queue",
            get(routes::platform::platform_queue),
        )
        .route(
            "/api/coaching/platform/coachees",
            get(routes::platform::list_coachees),
        )
        .route(
            "/api/coaching/platform/coachees/{coachee_id}",
            get(routes::platform::get_coachee).patch(routes::platform::update_coachee),
        )
        .route(
            "/api/coaching/platform/coachees/{coachee_id}/goals",
            post(routes::platform::create_goal),
        )
        .route(
            "/api/coaching/platform/goals/{goal_id}",
            patch(routes::platform::update_goal).delete(routes::platform::delete_goal),
        )
        .route(
            "/api/coaching/platform/goals/{goal_id}/milestones",
            post(routes::platform::create_milestone),
        )
        .route(
            "/api/coaching/platform/milestones/{milestone_id}",
            patch(routes::platform::update_milestone).delete(routes::platform::delete_milestone),
        )
        .route(
            "/api/coaching/platform/coachees/{coachee_id}/notes",
            post(routes::platform::create_note),
        )
        .route(
            "/api/coaching/platform/notes/{note_id}",
            patch(routes::platform::update_note).delete(routes::platform::delete_note),
        )
        .route(
            "/api/coaching/platform/me",
            get(routes::platform::my_coaching),
        )
        .route(
            "/api/coaching/platform/me/notes/{note_id}",
            delete(routes::platform::delete_my_note),
        )
        .route(
            "/api/coaching/platform/requests/{bot_request_id}/precheck",
            get(routes::precheck::coach_precheck),
        )
        .route(
            "/api/coaching/platform/internal/requests/{bot_request_id}/precheck",
            get(routes::precheck::internal_precheck),
        )
        .route(
            "/api/coaching/platform/coaches/sync",
            post(routes::platform::coaches_sync),
        )
        .route(
            "/api/coaching/platform/appointments",
            get(routes::platform::list_appointments).post(routes::platform::create_appointment),
        )
        .route(
            "/api/coaching/platform/appointments/{appointment_id}",
            patch(routes::platform::update_appointment),
        )
        .route(
            "/api/coaching/platform/notifications/due",
            get(routes::platform::notifications_due),
        )
        .route(
            "/api/coaching/platform/notifications/ack",
            post(routes::platform::notifications_ack),
        )
        .route(
            "/api/coaching/platform/coach/summary",
            get(routes::coach_area::coach_summary),
        )
        .route(
            "/api/coaching/platform/coach/coachings",
            get(routes::coach_area::coach_coachings),
        )
        .route(
            "/api/coaching/platform/coach/coachings/{session_id}",
            get(routes::coach_area::coach_coaching_detail),
        )
        .route(
            "/api/coaching/platform/coach/anfragen",
            get(routes::coach_area::coach_anfragen),
        )
        .route(
            "/api/coaching/platform/leitung",
            get(routes::coach_area::leitung),
        )
        .route(
            "/api/coaching/platform/coaches/me",
            get(routes::platform::get_my_coach_profile)
                .patch(routes::platform::update_my_coach_profile),
        )
        .merge(scrim_router(mode))
}

fn scrim_router(mode: ScrimBackendMode) -> Router<AppState> {
    match mode {
        ScrimBackendMode::Legacy => legacy_scrim_router(),
        ScrimBackendMode::Proxy | ScrimBackendMode::Maintenance => routes::scrim_proxy::router(),
    }
}

/// Legt den nur-lesenden Twitch-Pool fuer das Creator-Linked-Role-Profil an.
///
/// Lazy, damit eine beim Start kurz nicht erreichbare Twitch-Datenbank nicht bis
/// zum naechsten Neustart als "nicht vorhanden" haengen bleibt. Jede Verbindung
/// setzt `default_transaction_read_only`; das faengt versehentliche Schreibzugriffe
/// ab, ist aber ein Session-Schalter und keine Rechtegrenze — die gaebe erst ein
/// eigener DB-User ohne Schreibrecht.
fn connect_twitch_pool(cfg: &Config) -> Option<PgPool> {
    let statement_timeout_ms = cfg.twitch_analytics_statement_timeout_ms;
    let Some(dsn) = cfg.twitch_analytics_dsn.as_deref() else {
        // Ohne diese Meldung liesse sich die Creator-Haelfte deployen und taete
        // dauerhaft nichts: der Reconcile-Sweep gibt still 0 zurueck, und nur
        // vereinzelte Callback-Warnungen wuerden es verraten.
        if cfg.discord_creator_app.is_configured() {
            tracing::error!(
                "TWITCH_ANALYTICS_DSN fehlt, die Creator-Application ist aber konfiguriert — \
                 der Creator-Provider kann kein Profil lesen und bleibt wirkungslos."
            );
        } else {
            tracing::info!("TWITCH_ANALYTICS_DSN nicht gesetzt — Creator-Linked-Role ist inaktiv.");
        }
        return None;
    };
    match sqlx::postgres::PgPoolOptions::new()
        .max_connections(3)
        .acquire_timeout(std::time::Duration::from_millis(
            cfg.twitch_analytics_acquire_timeout_ms,
        ))
        .after_connect(move |conn, _meta| {
            Box::pin(async move {
                // Statement-Timeout, weil dieser Pool waehrend einer offenen
                // zentralen Transaktion befragt wird: eine haengende Query wuerde
                // dort sonst unbegrenzt eine Verbindung mit gehaltener Lock binden.
                //
                // Zwei getrennte Statements, nicht eines mit Semikolon: sqlx::query
                // geht auch ohne Bindings durch das Extended-Protocol, und Postgres
                // lehnt zwei Befehle in einem Prepared Statement mit 42601 ab. Das
                // wuerde jede Verbindung dieses Pools scheitern lassen, also den
                // ganzen Creator-Provider.
                crate::read_only_session::apply(conn, statement_timeout_ms).await
            })
        })
        .connect_lazy(dsn)
    {
        Ok(pool) => Some(pool),
        Err(_) => {
            tracing::warn!(
                key = "TWITCH_ANALYTICS_DSN",
                "Twitch-DSN fuer den Creator-Provider nicht verwendbar"
            );
            None
        }
    }
}

/// Meldet beim Start, wie viele Streamer-Identitaeten eine Discord-Verknuepfung
/// tragen. Eine leere Quelle ist der stille Totalausfall des Creator-Providers:
/// jeder Push schreibt "0", jeder Callback landet auf der Info-Seite, und nichts
/// davon sieht nach einem Fehler aus.
async fn report_creator_source_health(state: &AppState) {
    if !state.cfg.discord_creator_app.is_configured() || state.twitch_pool.is_none() {
        return;
    }
    match crate::discord_role_connection::creator_source_health(state).await {
        Ok(0) => tracing::error!(
            "Creator-Quelle leer: keine Zeile in twitch_streamer_identities hat eine \
             discord_user_id. Der Creator-Provider kann niemandem eine Rolle geben."
        ),
        Ok(count) => tracing::info!(verknuepfte_streamer = count, "Creator-Quelle erreichbar"),
        Err(err) => tracing::error!(?err, "Creator-Quelle nicht lesbar"),
    }
}

/// Prueft beim Start, ob Migration 2026081301 aus
/// `Deadlock-Bots/rust/crates/dl-central-db/migrations/` (anderes Repo)
/// vollstaendig eingespielt ist: Spalte `provider` **und** ein Unique-Index auf
/// `(discord_id, provider)` auf beiden Tabellen — genau das setzt jedes
/// `ON CONFLICT (discord_id, provider)` voraus.
///
/// Fehlt etwas davon, bricht der Start ab. Weiterlaufen hiesse: die bereits
/// live laufende Steam-Verknuepfung scheitert bei jedem Callback still, waehrend
/// der Dienst gesund aussieht. Ein Dienst, der nicht startet, ist im Deploy
/// sofort sichtbar — und der Weg zurueck ist genau ein Migrationslauf.
async fn ensure_role_connection_schema(pool: &PgPool) -> anyhow::Result<()> {
    for table in [
        "discord_role_connection_tokens",
        "discord_role_connection_sync_state",
    ] {
        let column: Option<i32> = sqlx::query_scalar(
            "SELECT 1 FROM information_schema.columns \
              WHERE table_schema='core' AND table_name=$1 AND column_name='provider'",
        )
        .bind(table)
        .fetch_optional(pool)
        .await
        .with_context(|| format!("Schema-Pruefung von core.{table} fehlgeschlagen"))?;
        if column.is_none() {
            anyhow::bail!(
                "core.{table}.provider fehlt — Migration 2026081301 aus dl-central-db ist \
                 nicht eingespielt. Erst `dl-central-migrate` laufen lassen, dann diesen \
                 Dienst starten."
            );
        }

        let unique: Option<i32> = sqlx::query_scalar(
            "SELECT 1 \
               FROM pg_constraint con \
               JOIN pg_class cls ON cls.oid = con.conrelid \
               JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace \
              WHERE nsp.nspname='core' AND cls.relname=$1 \
                AND con.contype IN ('p','u') \
                AND (SELECT array_agg(att.attname::text ORDER BY att.attname) \
                       FROM pg_attribute att \
                      WHERE att.attrelid = cls.oid \
                        AND att.attnum = ANY (con.conkey)) \
                    = ARRAY['discord_id','provider']",
        )
        .bind(table)
        .fetch_optional(pool)
        .await
        .with_context(|| format!("Schluessel-Pruefung von core.{table} fehlgeschlagen"))?;
        if unique.is_none() {
            anyhow::bail!(
                "core.{table} hat keinen Unique-Index auf (discord_id, provider) — Migration \
                 2026081301 ist nur halb eingespielt. Jedes ON CONFLICT (discord_id, provider) \
                 wuerde zur Laufzeit scheitern."
            );
        }
    }
    Ok(())
}

fn scrim_http_client(cfg: &Config) -> anyhow::Result<Client> {
    Ok(Client::builder()
        .timeout(std::time::Duration::from_millis(
            cfg.scrim_upstream_timeout_ms,
        ))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()?)
}

fn cors_layer(cfg: &Config) -> CorsLayer {
    let cfg = cfg.clone();
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(move |origin, _parts| {
            origin
                .to_str()
                .ok()
                .is_some_and(|origin| origin_allowed(&cfg, origin))
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE])
        .allow_credentials(true)
}

fn origin_allowed(cfg: &Config, origin: &str) -> bool {
    let Ok(url) = url::Url::parse(origin) else {
        return false;
    };
    if url.path() != "/" || url.query().is_some() || url.fragment().is_some() {
        return false;
    }
    let Some(host) = url.host_str().map(|host| host.to_ascii_lowercase()) else {
        return false;
    };
    if matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1") {
        return matches!(url.scheme(), "http" | "https");
    }
    if url.scheme() != "https" {
        return false;
    }
    let domain = cfg.ddc_cookie_domain.as_str();
    host == domain || host == format!("www.{domain}") || host == format!("admin.{domain}")
}

fn legacy_scrim_router() -> Router<AppState> {
    Router::new()
        .route("/api/scrim/me", get(routes::scrim::get_me))
        .route(
            "/api/scrim/me/availability",
            put(routes::scrim::put_my_availability),
        )
        .route("/api/scrim/signup", post(routes::scrim::signup))
        .route("/api/scrim/pool", get(routes::scrim::pool))
        .route("/api/scrim/coaches", get(routes::scrim::coaches))
        .route(
            "/api/scrim/teams",
            get(routes::scrim::teams).post(routes::scrim::create_team),
        )
        .route("/api/scrim/teams/{id}", patch(routes::scrim::patch_team))
        .route(
            "/api/scrim/teams/{id}/announce",
            post(routes::scrim::announce_team),
        )
        .route(
            "/api/scrim/teams/{id}/board",
            get(routes::scrim::team_board),
        )
        .route(
            "/api/scrim/teams/{id}/suggest",
            post(routes::scrim::suggest_roster),
        )
        .route(
            "/api/scrim/teams/{id}/substitute",
            post(routes::scrim::substitute),
        )
        .route(
            "/api/scrim/participants/{id}/resync-discord",
            post(routes::scrim::resync_participant_discord),
        )
        .route(
            "/api/scrim/participants/{id}",
            patch(routes::scrim::patch_participant),
        )
}

#[cfg(test)]
mod tests {
    use std::{
        net::{IpAddr, Ipv4Addr, SocketAddr},
        sync::{Arc, Mutex},
    };

    use axum::{
        body::{to_bytes, Body},
        extract::connect_info::ConnectInfo,
        http::{HeaderMap, HeaderValue, Method, Request, StatusCode, Uri},
        response::IntoResponse,
        routing::any,
    };
    use chrono::{TimeZone, Utc};
    use serde_json::{json, Value};
    use tower::ServiceExt;

    use super::*;
    use crate::{auth, config::ScrimBackendMode, rows};

    #[derive(Debug, Clone)]
    struct RecordedScrimUpstreamRequest {
        method: Method,
        path_and_query: String,
        internal_token: Option<String>,
        request_id: Option<String>,
        idempotency_key: Option<String>,
        actor_discord_id: Option<String>,
        actor_display_name: Option<String>,
        browser_actor_header: Option<String>,
        body: Value,
    }

    #[derive(Clone)]
    struct MockScrimRoute {
        method: Method,
        path: &'static str,
        status: StatusCode,
        response: Value,
        raw_response: Option<&'static str>,
        retry_after: Option<&'static str>,
        expected_body: Option<Value>,
        delay_ms: Option<u64>,
    }

    impl MockScrimRoute {
        fn new(method: Method, path: &'static str, status: StatusCode, response: Value) -> Self {
            Self {
                method,
                path,
                status,
                response,
                raw_response: None,
                retry_after: None,
                expected_body: None,
                delay_ms: None,
            }
        }

        fn expect_body(mut self, body: Value) -> Self {
            self.expected_body = Some(body);
            self
        }

        fn retry_after(mut self, value: &'static str) -> Self {
            self.retry_after = Some(value);
            self
        }

        fn raw_response(mut self, value: &'static str) -> Self {
            self.raw_response = Some(value);
            self
        }

        fn delay_ms(mut self, value: u64) -> Self {
            self.delay_ms = Some(value);
            self
        }
    }

    async fn spawn_scrim_upstream(
        status: StatusCode,
        response: Value,
    ) -> (String, Arc<Mutex<Vec<RecordedScrimUpstreamRequest>>>) {
        spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/command-center",
                status,
                response.clone(),
            ),
            MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-request-batches",
                status,
                response,
            ),
        ])
        .await
    }

    async fn spawn_scrim_upstream_routes(
        routes: Vec<MockScrimRoute>,
    ) -> (String, Arc<Mutex<Vec<RecordedScrimUpstreamRequest>>>) {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("scrim upstream listener");
        let addr = listener.local_addr().expect("scrim upstream addr");
        let recorded = Arc::new(Mutex::new(Vec::new()));
        let mut app = Router::new();
        for route in routes {
            let recorded_for_route = Arc::clone(&recorded);
            let path = route.path;
            app = app.route(
                path,
                any(
                    move |method: Method, uri: Uri, headers: HeaderMap, body: Body| {
                        let route = route.clone();
                        let recorded = Arc::clone(&recorded_for_route);
                        async move {
                            if method != route.method {
                                return (StatusCode::METHOD_NOT_ALLOWED, axum::Json(json!({})))
                                    .into_response();
                            }
                            if let Some(delay_ms) = route.delay_ms {
                                tokio::time::sleep(std::time::Duration::from_millis(delay_ms))
                                    .await;
                            }
                            let bytes = to_bytes(body, usize::MAX).await.expect("upstream body");
                            let body = if bytes.is_empty() {
                                Value::Null
                            } else {
                                serde_json::from_slice(&bytes).expect("upstream json body")
                            };
                            if let Some(expected) = route.expected_body.as_ref() {
                                assert_eq!(&body, expected);
                            }
                            recorded.lock().expect("record upstream").push(
                                RecordedScrimUpstreamRequest {
                                    method,
                                    path_and_query: uri
                                        .path_and_query()
                                        .map(|value| value.as_str().to_string())
                                        .unwrap_or_else(|| uri.path().to_string()),
                                    internal_token: header_string(&headers, "X-Internal-Token"),
                                    request_id: header_string(&headers, "X-Request-Id"),
                                    idempotency_key: header_string(&headers, "Idempotency-Key"),
                                    actor_discord_id: header_string(&headers, "X-Actor-Discord-Id"),
                                    actor_display_name: header_string(
                                        &headers,
                                        "X-Actor-Display-Name",
                                    ),
                                    browser_actor_header: header_string(&headers, "X-DDC-Actor"),
                                    body,
                                },
                            );
                            let mut headers = HeaderMap::new();
                            if let Some(retry_after) = route.retry_after {
                                headers
                                    .insert("Retry-After", HeaderValue::from_static(retry_after));
                            }
                            if let Some(raw_response) = route.raw_response {
                                return (route.status, headers, raw_response.to_string())
                                    .into_response();
                            }
                            (route.status, headers, axum::Json(route.response)).into_response()
                        }
                    },
                ),
            );
        }
        tokio::spawn(async move {
            axum::serve(listener, app)
                .await
                .expect("scrim upstream server");
        });
        (format!("http://{addr}"), recorded)
    }

    fn header_string(headers: &HeaderMap, name: &str) -> Option<String> {
        headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string)
    }

    fn valid_planning_payload() -> Value {
        serde_json::from_str(include_str!(
            "../tests/fixtures/scrim-turnier-planning-create.json"
        ))
        .expect("planning fixture")
    }

    fn turnier_scrim_read_model() -> Value {
        json!({
            "participants": [
                {
                    "id": "201",
                    "discord_id": "111111111111111111",
                    "display_name": "Main Player",
                    "rank": "Oracle",
                    "rank_source": "self",
                    "rank_verified": false,
                    "roles": "Carry",
                    "availability": "Flexibel",
                    "availability_slots": null,
                    "notes": "Shotcaller",
                    "status": "assigned",
                    "source": "web_form",
                    "created_at": "2026-07-25T10:00:00Z",
                    "updated_at": "2026-07-25T10:00:00Z"
                },
                {
                    "id": "202",
                    "discord_id": null,
                    "display_name": "Confirmed Player",
                    "rank": null,
                    "rank_source": "self",
                    "rank_verified": false,
                    "roles": "Support",
                    "availability": null,
                    "availability_slots": {
                        "mon": { "status": "available", "from": 1140, "to": 1320 },
                        "tue": { "status": "unavailable", "from": null, "to": null }
                    },
                    "notes": null,
                    "status": "assigned",
                    "source": "web_form",
                    "created_at": "2026-07-25T10:01:00Z",
                    "updated_at": "2026-07-25T10:01:00Z"
                },
                {
                    "id": "203",
                    "discord_id": "333333333333333333",
                    "display_name": "Bench Player",
                    "rank": "Ritualist",
                    "rank_source": "self",
                    "rank_verified": false,
                    "roles": "Flex",
                    "availability": "Geht nicht",
                    "availability_slots": null,
                    "notes": "Bench only",
                    "status": "reserve",
                    "source": "web_form",
                    "created_at": "2026-07-25T10:02:00Z",
                    "updated_at": "2026-07-25T10:02:00Z"
                }
            ],
            "teams": [
                {
                    "id": "101",
                    "name": "Team Alpha",
                    "coach": "Coach A",
                    "coach_discord_id": "222222222222222222",
                    "discord_role_id": "444444444444444444",
                    "discord_channel_id": "555555555555555555",
                    "default_from": 1140,
                    "default_to": 1320,
                    "created_at": "2026-07-25T09:00:00Z",
                    "members": [
                        {
                            "team_id": "101",
                            "participant_id": "201",
                            "display_name": "Main Player",
                            "rank": "Oracle",
                            "discord_id": "111111111111111111",
                            "roles": "Carry",
                            "availability": "Flexibel",
                            "availability_slots": null,
                            "notes": "Shotcaller",
                            "role": "Captain",
                            "is_captain": true,
                            "is_bench": false,
                            "substitute_until": null
                        },
                        {
                            "team_id": "101",
                            "participant_id": "202",
                            "display_name": "Confirmed Player",
                            "rank": null,
                            "discord_id": null,
                            "roles": "Support",
                            "availability": null,
                            "availability_slots": {
                                "mon": { "status": "available", "from": 1140, "to": 1320 },
                                "tue": { "status": "unavailable", "from": null, "to": null }
                            },
                            "notes": null,
                            "role": null,
                            "is_captain": false,
                            "is_bench": false,
                            "substitute_until": null
                        },
                        {
                            "team_id": "101",
                            "participant_id": "203",
                            "display_name": "Bench Player",
                            "rank": "Ritualist",
                            "discord_id": "333333333333333333",
                            "roles": "Flex",
                            "availability": "Geht nicht",
                            "availability_slots": null,
                            "notes": "Bench only",
                            "role": "Sub",
                            "is_captain": false,
                            "is_bench": true,
                            "substitute_until": null
                        }
                    ]
                }
            ],
            "matches": [
                {
                    "id": "301",
                    "team_a": { "id": "101", "name": "Team Alpha" },
                    "team_b": { "id": "102", "name": "Team Beta" },
                    "when_text": "Freitag 20 Uhr",
                    "scheduled_at": "2026-08-02T18:00:00Z",
                    "status": "planned"
                }
            ],
            "match_request_batches": [{ "id": "401", "missing_response_count": 1 }],
            "lagebild_refs": [{ "id": "501", "team_id": "101" }]
        })
    }

    async fn proxy_test_state(
        turnier_base: String,
        ai_base: String,
        mode: ScrimBackendMode,
    ) -> (dl_central_db::TestDb, AppState, String) {
        proxy_test_state_with_timeout(turnier_base, ai_base, mode, 3_000).await
    }

    async fn proxy_test_state_with_timeout(
        turnier_base: String,
        ai_base: String,
        mode: ScrimBackendMode,
        scrim_timeout_ms: u64,
    ) -> (dl_central_db::TestDb, AppState, String) {
        let (db, state) = test_state_with(
            move |cfg| {
                cfg.scrim_backend_mode = mode;
                cfg.scrim_turnier_base = turnier_base;
                cfg.scrim_turnier_token = Some("turnier-token".into());
                cfg.scrim_ai_base = ai_base;
                cfg.scrim_ai_token = Some("ai-token".into());
                cfg.scrim_upstream_timeout_ms = scrim_timeout_ms;
            },
            std::time::Duration::from_secs(5),
        )
        .await;
        sqlx::query(
            "INSERT INTO coaching.coaches \
             (id, discord_user_id, discord_username, display_name, status, created_at, updated_at) \
             VALUES ('scrim-bff-coach', 940901, 'scrim_bff_coach', 'Scrim BFF Coach', 'active', now(), now())",
        )
        .execute(&state.pool)
        .await
        .expect("seed active coach");
        let token = state
            .auth
            .create_session_jwt(
                "940901",
                "scrim_bff_coach",
                "user",
                Some("Scrim BFF Coach"),
                None,
            )
            .expect("coach session");
        (db, state, token)
    }

    async fn publish_patch_book(pool: &PgPool) {
        sqlx::raw_sql(
            "CREATE SCHEMA serve; \
             CREATE TABLE serve.patch_page_line_head ( \
                 patch_id bigint NOT NULL, line_no integer NOT NULL, piece integer NOT NULL, \
                 title text NOT NULL, url text NOT NULL, released_at timestamptz NOT NULL, \
                 patch_kind text NOT NULL, section text NOT NULL, entity_type text NOT NULL, \
                 entity_name text, ability_name text, change_type text, line_text text NOT NULL, \
                 old_value text, new_value text, stat_name text, \
                 PRIMARY KEY (patch_id, line_no, piece)); \
             CREATE TABLE public.patch_version (version bigint NOT NULL); \
             INSERT INTO public.patch_version VALUES (1); \
             CREATE VIEW serve.patch_page_version AS SELECT version FROM public.patch_version; \
             INSERT INTO serve.patch_page_line_head \
             SELECT 7, n, 1, 'Patch Test', 'https://forums.playdeadlock.com/threads/7/', \
                    '2026-10-01', 'update', 'Heroes', 'hero', 'Shiv', NULL, 'buff', \
                    'Damage 10%', '9', '10', 'Damage' \
             FROM generate_series(1, 75) n; \
             INSERT INTO serve.patch_page_line_head VALUES \
             (8, 1, 1, 'Patch Neu', 'https://store.steampowered.com/news/8', '2026-11-01', \
              'update', 'Heroes', 'ability', 'Abrams', 'Siphon Life', 'changed', \
              'Siphon Life reworked', NULL, NULL, NULL), \
             (8, 2, 1, 'Patch Neu', 'https://store.steampowered.com/news/8', '2026-11-01', \
              'update', 'Heroes', 'hero', 'Abrams', NULL, 'bugfix', \
              'Fixed Abrams', NULL, NULL, NULL), \
             (8, 2, 2, 'Patch Neu', 'https://store.steampowered.com/news/8', '2026-11-01', \
              'update', 'Map', 'objective', 'Guardian', NULL, 'nerf', \
              'Guardian weaker', NULL, NULL, NULL), \
             (8, 3, 1, 'Patch Neu', 'https://store.steampowered.com/news/8', '2026-11-01', \
              'update', 'General', 'general', NULL, NULL, NULL, \
              'Various things', NULL, NULL, NULL)",
        )
        .execute(pool)
        .await
        .expect("published patch lines");
    }

    async fn change_patch_book(pool: &PgPool, change: &str) {
        sqlx::raw_sql(change)
            .execute(pool)
            .await
            .expect("change published patch lines");
    }

    async fn patch_page(app: &Router, path: &str) -> Value {
        let uri = format!("/api/public/patch-timeline{path}");
        let response = app
            .clone()
            .oneshot(request(Method::GET, &uri, None))
            .await
            .expect("patch page");
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        to_json(response).await
    }

    async fn patch_line_ids(app: &Router, query: &str) -> Vec<String> {
        let page = patch_page(app, &format!("/events?{query}")).await;
        page["events"]
            .as_array()
            .expect("events")
            .iter()
            .map(|event| event["id"].as_str().expect("id").to_owned())
            .collect()
    }

    #[tokio::test]
    async fn patch_timeline_pages_and_reloads_only_on_a_new_version() {
        let (_db, state) = test_state().await;
        publish_patch_book(&state.pool).await;
        let app = router(state.clone());
        let overview = patch_page(&app, "").await;
        assert!(overview.get("events").is_none());
        assert_eq!(overview["summary"]["total_events"], 79);
        assert_eq!(overview["summary"]["total_patches"], 2);
        assert_eq!(overview["summary"]["change_types"]["none"], 1);
        assert_eq!(overview["patches"][0]["patch_id"], "7");
        assert_eq!(overview["patches"][1]["source_kind"], "steam");
        assert_eq!(overview["patches"][1]["hero_events"], 2);
        assert_eq!(overview["patches"][1]["objective_events"], 1);
        let first = patch_page(&app, "/events?entity=Shiv").await;
        assert_eq!(first["events"].as_array().expect("events").len(), 20);
        assert_eq!(first["events"][0]["id"], "7-1-1");
        assert_eq!(first["next_offset"], 20);
        let second = patch_page(&app, "/events?entity=Shiv&offset=20&limit=999").await;
        assert_eq!(second["events"].as_array().expect("events").len(), 50);
        assert_eq!(second["events"][0]["id"], "7-21-1");
        assert_eq!(second["next_offset"], 70);
        let last = patch_page(&app, "/events?entity=Shiv&offset=70&limit=50").await;
        assert_eq!(last["events"].as_array().expect("events").len(), 5);
        assert!(last["next_offset"].is_null());
        assert_eq!(last["has_more"], false);
        change_patch_book(
            &state.pool,
            "DELETE FROM serve.patch_page_line_head WHERE patch_id = 7 AND line_no = 1",
        )
        .await;
        assert_eq!(patch_page(&app, "").await, overview);
        change_patch_book(&state.pool, "UPDATE public.patch_version SET version = 2").await;
        let reloaded = patch_page(&app, "").await;
        assert_eq!(reloaded["summary"]["total_events"], 78);
        assert_eq!(patch_line_ids(&app, "patch=7&limit=1").await, ["7-2-1"]);
    }

    #[tokio::test]
    async fn patch_timeline_filters_follow_the_published_columns() {
        let (_db, state) = test_state().await;
        publish_patch_book(&state.pool).await;
        let app = router(state.clone());
        for (query, expected) in [
            ("patch=8", vec!["8-1-1", "8-2-1", "8-2-2", "8-3-1"]),
            ("patch=patch_8", vec!["8-1-1", "8-2-1", "8-2-2", "8-3-1"]),
            (
                "source=steam&entity_type=all&change_type=all",
                vec!["8-1-1", "8-2-1", "8-2-2", "8-3-1"],
            ),
            ("entity_type=hero&entity=Abrams", vec!["8-1-1", "8-2-1"]),
            ("entity_type=ability&entity=Siphon%20Life", vec!["8-1-1"]),
            ("entity_type=ability", vec!["8-1-1"]),
            ("entity_type=objective", vec!["8-2-2"]),
            ("entity_type=general&entity=General", vec!["8-3-1"]),
            ("change_type=none", vec!["8-3-1"]),
            ("change_type=bugfix", vec!["8-2-1"]),
            ("change_type=fix", vec!["8-2-1"]),
            ("change_type=changed", vec!["8-1-1"]),
            ("change_type=mechanic_change", vec!["8-1-1"]),
            ("change_type=balance_delta", vec!["8-1-1"]),
            ("change_type=change", vec!["8-1-1"]),
            ("search=SIPHON", vec!["8-1-1"]),
            (
                "search=10%25&patch=7&source=forum&change_type=buff&limit=1",
                vec!["7-1-1"],
            ),
            ("search=%25%25", vec![]),
            ("entity_type=item", vec![]),
            ("change_type=rename", vec![]),
            ("source=other", vec![]),
            ("entity=Haze", vec![]),
            ("patch=missing", vec![]),
        ] {
            assert_eq!(patch_line_ids(&app, query).await, expected, "{query}");
        }
        let ability = &patch_page(&app, "/events?entity_type=ability").await["events"][0];
        assert_eq!(ability["entity_name"], "Abrams");
        assert_eq!(ability["ability_name"], "Siphon Life");
        assert_eq!(ability["line_text"], "Siphon Life reworked");
        let untyped = &patch_page(&app, "/events?change_type=none").await["events"][0];
        assert!(untyped["change_type"].is_null());
        assert_eq!(untyped["entity_name"], "General");
    }

    #[tokio::test]
    async fn patch_timeline_never_answers_missing_data_with_an_empty_list() {
        let (_db, state) = test_state().await;
        let app = router(state.clone());
        for path in ["", "/events"] {
            let uri = format!("/api/public/patch-timeline{path}");
            let response = app
                .clone()
                .oneshot(request(Method::GET, &uri, None))
                .await
                .expect("missing serve objects");
            assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        }
        publish_patch_book(&state.pool).await;
        change_patch_book(
            &state.pool,
            "ALTER TABLE serve.patch_page_line_head RENAME TO kept_lines; \
             CREATE TABLE serve.patch_page_line_head (LIKE serve.kept_lines)",
        )
        .await;
        let empty = app
            .clone()
            .oneshot(request(Method::GET, "/api/public/patch-timeline", None))
            .await
            .expect("empty head");
        assert_eq!(empty.status(), StatusCode::SERVICE_UNAVAILABLE);
        change_patch_book(
            &state.pool,
            "INSERT INTO serve.patch_page_line_head SELECT * FROM serve.kept_lines",
        )
        .await;
        let loaded = patch_page(&app, "").await;
        change_patch_book(
            &state.pool,
            "UPDATE public.patch_version SET version = 2; \
             DELETE FROM serve.patch_page_line_head",
        )
        .await;
        assert_eq!(patch_page(&app, "").await, loaded);
        change_patch_book(&state.pool, "DELETE FROM public.patch_version").await;
        assert_eq!(patch_page(&app, "").await, loaded);
        change_patch_book(&state.pool, "DROP VIEW serve.patch_page_version").await;
        assert_eq!(patch_page(&app, "").await, loaded);
        assert_eq!(
            patch_line_ids(&app, "entity_type=objective").await,
            ["8-2-2"]
        );
    }

    #[tokio::test]
    async fn concurrent_patch_requests_share_one_reload() {
        let (_db, state) = test_state().await;
        publish_patch_book(&state.pool).await;
        let stale = state
            .patch_book
            .read(&state.brain_pool)
            .await
            .expect("first load");
        change_patch_book(&state.pool, "UPDATE public.patch_version SET version = 2").await;
        let mut readers = tokio::task::JoinSet::new();
        for _ in 0..12 {
            let state = state.clone();
            readers.spawn(async move { state.patch_book.read(&state.brain_pool).await });
        }
        let books = readers
            .join_all()
            .await
            .into_iter()
            .map(|book| book.expect("reloaded book"))
            .collect::<Vec<_>>();
        assert!(!Arc::ptr_eq(&stale, &books[0]));
        assert!(books.iter().all(|book| Arc::ptr_eq(book, &books[0])));
    }

    #[tokio::test]
    async fn legacy_mode_uses_legacy_router_without_upstream_calls() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "proxied": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "proxied": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Legacy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/pool",
                &token,
                None,
            ))
            .await
            .expect("legacy pool response");

        assert_eq!(response.status(), StatusCode::OK);
        assert!(to_json(response).await.is_array());
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_returns_bad_gateway_when_upstream_is_unreachable() {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("temporary upstream listener");
        let unreachable_base = format!(
            "http://{}",
            listener.local_addr().expect("temporary upstream address")
        );
        drop(listener);
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(unreachable_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("unreachable upstream response");

        assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "Scrim upstream failed");
        assert!(body["request_id"].as_str().is_some());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_command_center_forwards_actor_request_id_and_token() {
        let upstream: Value = serde_json::from_str(include_str!(
            "../tests/fixtures/scrim-turnier-command-center.json"
        ))
        .expect("command center fixture");
        let (turnier_base, turnier_requests) = spawn_scrim_upstream(StatusCode::OK, upstream).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center?team_id=7",
                &token,
                None,
            ))
            .await
            .expect("proxy response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_json(response).await,
            json!({
                "attention": [{ "kind": "missing_responses", "source": "match_request_batch", "id": "401" }],
                "participants": [{ "id": "201", "display_name": "Missing Vote" }],
                "teams": [{ "id": "101" }],
                "matches": [{ "id": "401", "missing_response_count": 1 }],
                "match_request_batches": [{ "id": "401", "missing_response_count": 1 }],
                "operational_matches": [{ "id": "301", "status": "scheduled" }],
                "timeline": [
                    { "kind": "lagebild_ref", "lagebild_ref": { "id": "501", "team_id": "101" } },
                    { "kind": "operational_match", "match": { "id": "301", "status": "scheduled" } }
                ],
                "lagebild_refs": [{ "id": "501", "team_id": "101" }]
            })
        );
        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].method, Method::GET);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/turnier/v1/scrims/command-center?team_id=7"
        );
        assert_eq!(requests[0].internal_token.as_deref(), Some("turnier-token"));
        assert!(requests[0]
            .request_id
            .as_deref()
            .is_some_and(|value| value.starts_with("scrim_bff:v1:")));
        assert!(requests[0].idempotency_key.is_none());
        assert_eq!(requests[0].actor_discord_id.as_deref(), Some("940901"));
        assert_eq!(
            requests[0].actor_display_name.as_deref(),
            Some("Scrim BFF Coach")
        );
        assert!(requests[0].browser_actor_header.is_none());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_mutation_rejects_browser_actor_fields_before_upstream() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-request-batches",
                &token,
                Some(json!({
                    "actor": { "id": "evil" },
                    "technical_template_key": "regular_scrim",
                    "slots": [
                        { "day": "fri", "from_minute": 120, "to_minute": 240 },
                        { "day": "sat", "from_minute": 240, "to_minute": 360 }
                    ],
                    "pairings": [{ "team_a_id": "101", "team_b_id": null, "slots": null }]
                })),
            ))
            .await
            .expect("proxy response");

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_mutation_requires_same_origin_and_rejects_actor_headers() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let mut missing_origin = authenticated_request(
            Method::POST,
            "/api/scrim/match-request-batches",
            &token,
            Some(valid_planning_payload()),
        );
        missing_origin.headers_mut().remove("Origin");
        let response = app
            .clone()
            .oneshot(missing_origin)
            .await
            .expect("missing origin response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let mut evil_origin = authenticated_request(
            Method::POST,
            "/api/scrim/match-request-batches",
            &token,
            Some(valid_planning_payload()),
        );
        evil_origin
            .headers_mut()
            .insert("Origin", HeaderValue::from_static("https://evil.example"));
        let response = app
            .clone()
            .oneshot(evil_origin)
            .await
            .expect("evil origin response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        let mut admin_origin = authenticated_request(
            Method::POST,
            "/api/scrim/match-request-batches",
            &token,
            Some(valid_planning_payload()),
        );
        admin_origin.headers_mut().insert(
            "Host",
            HeaderValue::from_static("admin.deutsche-deadlock-community.de"),
        );
        admin_origin.headers_mut().insert(
            "Origin",
            HeaderValue::from_static("https://admin.deutsche-deadlock-community.de"),
        );
        let response = app
            .clone()
            .oneshot(admin_origin)
            .await
            .expect("admin origin response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        let mut actor_header = authenticated_request(
            Method::POST,
            "/api/scrim/match-request-batches",
            &token,
            Some(valid_planning_payload()),
        );
        actor_header
            .headers_mut()
            .insert("X-Actor-Discord-Id", HeaderValue::from_static("1"));
        let response = app
            .oneshot(actor_header)
            .await
            .expect("actor header response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_preserves_conflict_and_adds_idempotency_key() {
        let payload = valid_planning_payload();
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-request-batches",
                StatusCode::CONFLICT,
                json!({ "detail": "upstream conflict" }),
            )
            .expect_body(payload.clone())])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let request = authenticated_request(
            Method::POST,
            "/api/scrim/match-request-batches",
            &token,
            Some(payload.clone()),
        );
        let response = router(state)
            .oneshot(request)
            .await
            .expect("proxy response");

        assert_eq!(response.status(), StatusCode::CONFLICT);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "upstream conflict");
        assert!(body["request_id"].as_str().is_some());
        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].method, Method::POST);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/turnier/v1/scrims/match-request-batches"
        );
        let key = requests[0]
            .idempotency_key
            .as_deref()
            .expect("idempotency key");
        assert!(key.starts_with("scrim_bff:v1:"));
        assert!(key.len() <= 110);
        assert_ne!(key, "scrim_bff:v1:POST:_match-request-batches:940901:none");
        assert_eq!(requests[0].body, payload);
    }

    #[tokio::test]
    async fn scrim_proxy_planning_forwards_deadline_at_contract_without_deadline() {
        let payload = valid_planning_payload();
        assert!(payload.get("deadline_at").is_some());
        assert!(payload.get("deadline").is_none());
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-request-batches",
                StatusCode::OK,
                json!({ "ok": true }),
            )
            .expect_body(payload.clone())])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-request-batches",
                &token,
                Some(payload.clone()),
            ))
            .await
            .expect("planning response");

        assert_eq!(response.status(), StatusCode::OK);
        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].body, payload);
        assert!(requests[0].body.get("deadline_at").is_some());
        assert!(requests[0].body.get("deadline").is_none());
    }

    #[tokio::test]
    async fn scrim_proxy_planning_rejects_missing_deadline_at_before_upstream() {
        let mut payload = valid_planning_payload();
        payload
            .as_object_mut()
            .expect("planning fixture object")
            .remove("deadline_at");
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-request-batches",
                &token,
                Some(payload),
            ))
            .await
            .expect("missing deadline_at response");

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_planning_accepts_optional_template_and_pairing_slots() {
        let payload = json!({
            "deadline_at": "2026-08-01T18:00:00Z",
            "pairings": [{
                "team_a_id": "101",
                "team_b_id": "102",
                "slots": [
                    { "day": "fri", "from_minute": 120, "to_minute": 240 },
                    { "day": "sat", "from_minute": 240, "to_minute": 360 }
                ]
            }]
        });
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-request-batches",
                StatusCode::OK,
                json!({ "ok": true }),
            )
            .expect_body(payload.clone())])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-request-batches",
                &token,
                Some(payload.clone()),
            ))
            .await
            .expect("planning response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(turnier_requests.lock().expect("turnier requests").len(), 1);
    }

    #[tokio::test]
    async fn scrim_proxy_idempotency_key_is_unique_per_browser_request() {
        let payload = json!({ "message": "ping" });
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-requests/77/reminders",
                StatusCode::OK,
                json!({ "ok": true }),
            )])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        for _ in 0..2 {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    "/api/scrim/match-requests/77/reminders",
                    &token,
                    Some(payload.clone()),
                ))
                .await
                .expect("reminder response");
            assert_eq!(response.status(), StatusCode::OK);
        }

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 2);
        let first = requests[0].idempotency_key.as_deref().expect("first key");
        let second = requests[1].idempotency_key.as_deref().expect("second key");
        assert_ne!(first, second);
        assert!(first.starts_with("scrim_bff:v1:"));
        assert!(second.starts_with("scrim_bff:v1:"));
    }

    #[tokio::test]
    async fn scrim_proxy_rejects_browser_request_and_idempotency_headers() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        for header in ["X-Request-Id", "Idempotency-Key", "X-Idempotency-Key"] {
            let mut request = authenticated_request(
                Method::POST,
                "/api/scrim/match-request-batches",
                &token,
                Some(valid_planning_payload()),
            );
            request
                .headers_mut()
                .insert(header, HeaderValue::from_static("browser-value"));
            let response = router(state.clone())
                .oneshot(request)
                .await
                .expect("header rejection response");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
            assert!(to_json(response).await["request_id"].as_str().is_some());
        }

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_has_no_wildcard_tunnel_and_preserves_rate_limit_status() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/command-center",
                StatusCode::TOO_MANY_REQUESTS,
                json!({ "detail": "slow down" }),
            )
            .retry_after("30"),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/history",
                StatusCode::NOT_IMPLEMENTED,
                json!({ "message": "history not ready" }),
            ),
        ])
        .await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/not-a-real/route",
                &token,
                None,
            ))
            .await
            .expect("unknown route response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert!(response.headers().contains_key("X-Request-Id"));
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/matches/88/history",
                &token,
                None,
            ))
            .await
            .expect("removed generic route response");
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("rate limited response");
        assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            response
                .headers()
                .get("Retry-After")
                .and_then(|value| value.to_str().ok()),
            Some("30")
        );
        let body = to_json(response).await;
        assert_eq!(body["detail"], "slow down");
        assert!(body["request_id"].as_str().is_some());

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/history",
                &token,
                None,
            ))
            .await
            .expect("not implemented response");
        assert_eq!(response.status(), StatusCode::NOT_IMPLEMENTED);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "history not ready");
        assert!(body["request_id"].as_str().is_some());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_enforces_timeout_redirect_and_body_caps() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/command-center",
                StatusCode::OK,
                json!({ "teams": [] }),
            )
            .delay_ms(100),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/history",
                StatusCode::FOUND,
                json!({ "detail": "redirect" }),
            ),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/teams",
                StatusCode::OK,
                json!([{ "blob": "x".repeat(300 * 1024) }]),
            ),
        ])
        .await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state_with_timeout(turnier_base, ai_base, ScrimBackendMode::Proxy, 20).await;
        let app = router(state);

        let timeout = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("timeout response");
        assert_eq!(timeout.status(), StatusCode::GATEWAY_TIMEOUT);
        assert!(to_json(timeout).await["request_id"].as_str().is_some());

        let redirect = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/history",
                &token,
                None,
            ))
            .await
            .expect("redirect response");
        assert_eq!(redirect.status(), StatusCode::SERVICE_UNAVAILABLE);

        let response_cap = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/teams",
                &token,
                None,
            ))
            .await
            .expect("response cap response");
        assert_eq!(response_cap.status(), StatusCode::BAD_GATEWAY);
        assert!(to_json(response_cap).await["request_id"].as_str().is_some());

        let request_cap = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-requests/77/reminders",
                &token,
                Some(json!({ "message": "x".repeat(70 * 1024) })),
            ))
            .await
            .expect("request cap response");
        assert_eq!(request_cap.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert!(to_json(request_cap).await["request_id"].as_str().is_some());

        assert!(ai_requests.lock().expect("ai requests").is_empty());
        assert!(!turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_maps_malformed_success_json_to_bad_gateway() {
        let (turnier_base, _turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/command-center",
                StatusCode::OK,
                json!({}),
            )
            .raw_response("{not json")])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("malformed json response");

        assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "Scrim upstream failed");
        assert!(body["request_id"].as_str().is_some());
    }

    #[tokio::test]
    async fn scrim_proxy_hides_upstream_internal_auth_failure_as_503_with_request_id() {
        let (turnier_base, _turnier_requests) = spawn_scrim_upstream(
            StatusCode::UNAUTHORIZED,
            json!({ "detail": "bad internal token" }),
        )
        .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("proxy response");
        let request_id = response
            .headers()
            .get("X-Request-Id")
            .and_then(|value| value.to_str().ok())
            .map(str::to_string)
            .expect("request id header");

        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body = to_json(response).await;
        assert_eq!(body["request_id"], request_id);
        assert_ne!(body["detail"], "bad internal token");
    }

    #[tokio::test]
    async fn scrim_proxy_preserves_upstream_forbidden_as_user_forbidden() {
        let (turnier_base, _turnier_requests) = spawn_scrim_upstream(
            StatusCode::FORBIDDEN,
            json!({ "detail": "coach cannot release this batch" }),
        )
        .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("forbidden response");

        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "coach cannot release this batch");
        assert!(body["request_id"].as_str().is_some());
    }

    #[tokio::test]
    async fn scrim_proxy_rejects_unknown_force_fields_and_invalid_planning_boundaries() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        for body in [
            json!({
                "technical_template_key": "regular_scrim",
                "deadline_at": "2026-08-01T18:00:00Z",
                "slots": [{ "day": "fri", "from_minute": 120, "to_minute": 240 }],
                "pairings": [{ "team_a_id": "101", "team_b_id": "102", "slots": null }]
            }),
            json!({
                "technical_template_key": "regular_scrim",
                "deadline_at": "2026-08-01T18:00:00Z",
                "slots": [
                    { "day": "fri", "from_minute": 120, "to_minute": 240 },
                    { "day": "sat", "from_minute": 1441, "to_minute": 1441 }
                ],
                "pairings": [{ "team_a_id": "101", "team_b_id": "102", "slots": null }]
            }),
            json!({
                "technical_template_key": "regular_scrim",
                "deadline_at": "2026-08-01T18:00:00Z",
                "slots": [
                    { "day": "fri", "from_minute": 120, "to_minute": 240 },
                    { "day": "sat", "from_minute": 240, "to_minute": 360 }
                ],
                "pairings": [{ "team_a_id": "101", "team_b_id": "102", "slots": null }],
                "force": true
            }),
            json!({
                "technical_template_key": "regular_scrim",
                "deadline_at": "2026-08-01T18:00:00Z",
                "slots": [
                    { "day": "fri", "from_minute": 120, "to_minute": 240 },
                    { "day": "sat", "from_minute": 240, "to_minute": 360 }
                ],
                "pairings": [{ "team_a_id": 101, "team_b_id": "102", "slots": null }]
            }),
            json!({
                "technical_template_key": "regular_scrim",
                "deadline_at": "2026-08-01T18:00:00Z",
                "slots": [
                    { "day": "funday", "from_minute": 120, "to_minute": 240 },
                    { "day": "sat", "from_minute": 240, "to_minute": 360 }
                ],
                "pairings": [{ "team_a_id": "101", "team_b_id": "102", "slots": null }]
            }),
        ] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    "/api/scrim/match-request-batches",
                    &token,
                    Some(body),
                ))
                .await
                .expect("planning boundary response");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        }

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_accepts_decimal_string_ids_and_maps_canonical_methods() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-requests/77/release",
                StatusCode::OK,
                json!({ "released": true }),
            )
            .expect_body(json!({ "slot_index": 0, "reason": null })),
            MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/matches/88/match-ids",
                StatusCode::OK,
                json!({ "match_ids": true }),
            )
            .expect_body(json!({ "match_ids": ["12345"] })),
            MockScrimRoute::new(
                Method::PATCH,
                "/internal/turnier/v1/scrims/matches/88/result-refs/99",
                StatusCode::OK,
                json!({ "patched": true }),
            )
            .expect_body(json!({ "message": "wrong winner" })),
            MockScrimRoute::new(
                Method::PUT,
                "/internal/turnier/v1/scrims/matches/88/lobby-code",
                StatusCode::OK,
                json!({ "lobby": true }),
            )
            .expect_body(json!({ "lobby_code": "ABC12" })),
        ])
        .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-requests/77/release",
                &token,
                Some(json!({ "slot_index": 0, "reason": null })),
            ))
            .await
            .expect("release response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PUT,
                "/api/scrim/matches/88/lobby-code",
                &token,
                Some(json!({ "lobby_code": "ABC12" })),
            ))
            .await
            .expect("lobby response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PATCH,
                "/api/scrim/matches/88/result-refs/99",
                &token,
                Some(json!({ "message": "wrong winner" })),
            ))
            .await
            .expect("result ref patch response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/matches/88/match-ids",
                &token,
                Some(json!({ "match_ids": ["12345"] })),
            ))
            .await
            .expect("match ids response");
        assert_eq!(response.status(), StatusCode::OK);

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 4);
        assert_eq!(requests[0].method, Method::POST);
        assert_eq!(requests[1].method, Method::PUT);
        assert_eq!(requests[2].method, Method::PATCH);
        assert_eq!(requests[3].method, Method::POST);
    }

    #[tokio::test]
    async fn scrim_proxy_canonical_match_ids_reject_numeric_json_ids_before_upstream() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/matches/88/match-ids",
                StatusCode::OK,
                json!({ "ok": true }),
            )])
            .await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/matches/88/match-ids",
                &token,
                Some(json!({ "match_ids": [12345] })),
            ))
            .await
            .expect("numeric match ids response");

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_browser_compat_ids_accept_ui_numbers_and_forward_strings() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/teams/7/substitute",
                StatusCode::OK,
                json!({ "substituted": true }),
            )
            .expect_body(json!({
                "participant_id": "123",
                "window": { "day": "fri", "from": 1200, "to": 1320 }
            })),
            MockScrimRoute::new(
                Method::PATCH,
                "/internal/turnier/v1/scrims/participants/123",
                StatusCode::OK,
                json!({ "patched": true }),
            )
            .expect_body(json!({ "team_id": "7" })),
            MockScrimRoute::new(
                Method::PATCH,
                "/internal/turnier/v1/scrims/participants/124",
                StatusCode::OK,
                json!({ "patched": true }),
            )
            .expect_body(json!({ "team_id": null })),
        ])
        .await;
        let (ai_base, ai_requests) = spawn_scrim_upstream(StatusCode::OK, json!({})).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/substitute",
                &token,
                Some(json!({
                    "participant_id": 123,
                    "window": { "day": "fri", "from": 1200, "to": 1320 }
                })),
            ))
            .await
            .expect("numeric substitute response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PATCH,
                "/api/scrim/participants/123",
                &token,
                Some(json!({ "team_id": 7 })),
            ))
            .await
            .expect("numeric participant patch response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .oneshot(authenticated_request(
                Method::PATCH,
                "/api/scrim/participants/124",
                &token,
                Some(json!({ "team_id": null })),
            ))
            .await
            .expect("null participant patch response");
        assert_eq!(response.status(), StatusCode::OK);

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 3);
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_browser_compat_ids_reject_invalid_numbers_and_strings() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/teams/7/substitute",
                StatusCode::OK,
                json!({ "substituted": true }),
            ),
            MockScrimRoute::new(
                Method::PATCH,
                "/internal/turnier/v1/scrims/participants/123",
                StatusCode::OK,
                json!({ "patched": true }),
            ),
        ])
        .await;
        let (ai_base, ai_requests) = spawn_scrim_upstream(StatusCode::OK, json!({})).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);
        let invalid_ids = vec![
            json!(0),
            json!(-1),
            json!(1.5),
            json!(2_147_483_648_i64),
            json!("abc"),
            json!("1.2"),
        ];

        for invalid_id in &invalid_ids {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    "/api/scrim/teams/7/substitute",
                    &token,
                    Some(json!({
                        "participant_id": invalid_id,
                        "window": { "day": "fri", "from": 1200, "to": 1320 }
                    })),
                ))
                .await
                .expect("invalid substitute response");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{invalid_id}");
        }

        for invalid_id in &invalid_ids {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::PATCH,
                    "/api/scrim/participants/123",
                    &token,
                    Some(json!({ "team_id": invalid_id })),
                ))
                .await
                .expect("invalid participant patch response");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{invalid_id}");
        }

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn legacy_scrims_match_ids_still_converts_numeric_ids() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/matches/88/match-ids",
                StatusCode::OK,
                json!({ "ok": true }),
            )
            .expect_body(json!({ "match_ids": ["12345"] }))])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrims/matches/88/match-ids",
                &token,
                Some(json!({ "match_id": 12345 })),
            ))
            .await
            .expect("legacy numeric match id response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(turnier_requests.lock().expect("turnier requests").len(), 1);
    }

    #[tokio::test]
    async fn legacy_scrims_planning_maps_deadline_to_deadline_at_and_requires_it() {
        let expected = valid_planning_payload();
        let legacy_payload = json!({
            "template": "training",
            "deadline": "2026-08-01T18:00:00Z",
            "slots": [
                { "day": "fri", "from": 1170, "to": 1290 },
                { "day": "sat", "from": 960, "to": 1080 }
            ],
            "matches": [
                { "slots": null, "team_a_id": "1", "team_b_id": null },
                {
                    "slots": [
                        { "day": "sun", "from": 1200, "to": 1320 },
                        { "day": "sun", "from": 1350, "to": 1410 }
                    ],
                    "team_a_id": "2",
                    "team_b_id": "3"
                }
            ]
        });
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-request-batches",
                StatusCode::OK,
                json!({ "ok": true }),
            )
            .expect_body(expected.clone())])
            .await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrims/match-requests",
                &token,
                Some(legacy_payload),
            ))
            .await
            .expect("legacy planning response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrims/match-requests",
                &token,
                Some(json!({
                    "template": "training",
                    "slots": [
                        { "day": "fri", "from": 1170, "to": 1290 },
                        { "day": "sat", "from": 960, "to": 1080 }
                    ],
                    "matches": [{ "team_a_id": "1", "team_b_id": null, "slots": null }]
                })),
            ))
            .await
            .expect("legacy missing deadline response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].body, expected);
        assert!(requests[0].body.get("deadline_at").is_some());
        assert!(requests[0].body.get("deadline").is_none());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn legacy_scrims_summary_maps_match_request_id_to_status_preview() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/match-requests/77/status-preview",
                StatusCode::OK,
                json!({ "id": "77", "status": "draft" }),
            )])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrims/match-requests/77/summary",
                &token,
                None,
            ))
            .await
            .expect("legacy summary response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_json(response).await,
            json!({ "id": "77", "status": "draft" })
        );
        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].method, Method::GET);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/turnier/v1/scrims/match-requests/77/status-preview"
        );
    }

    #[tokio::test]
    async fn scrim_proxy_enforces_login_and_active_coach() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ok": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (db, state, _token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        sqlx::query("DELETE FROM coaching.coaches WHERE discord_user_id = 940901")
            .execute(db.pool())
            .await
            .expect("remove coach");
        let app = router(state.clone());

        let response = app
            .clone()
            .oneshot(request(Method::GET, "/api/scrim/command-center", None))
            .await
            .expect("anonymous response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let token = state
            .auth
            .create_session_jwt("940902", "not_coach", "user", Some("Not Coach"), None)
            .expect("user session");
        let response = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("non coach response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        let response = router(state)
            .oneshot(admin_request(
                Method::GET,
                "/api/scrim/command-center",
                None,
            ))
            .await
            .expect("caddy admin scrim response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_self_service_allows_non_coach_numeric_user_only() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/me",
                StatusCode::OK,
                json!({ "participant": null, "team": null, "next_match": null }),
            )])
            .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, _coach_token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let token = state
            .auth
            .create_session_jwt("940902", "normal_user", "user", Some("Normal User"), None)
            .expect("user session");

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/me",
                &token,
                None,
            ))
            .await
            .expect("self service response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_json(response).await,
            json!({
                "participant": null,
                "team": null,
                "members": [],
                "next_match": null
            })
        );
        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].actor_discord_id.as_deref(), Some("940902"));
    }

    #[tokio::test]
    async fn scrim_proxy_pool_filters_participant_status_from_command_center() {
        let (turnier_base, turnier_requests) = spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
            Method::GET,
            "/internal/turnier/v1/scrims/command-center",
            StatusCode::OK,
            json!({
                "participants": [
                    { "id": "201", "display_name": "New Player", "status": "new", "source": "web_form" },
                    { "id": "202", "display_name": "Assigned Player", "status": "assigned", "source": "web_form" }
                ],
                "teams": [],
                "matches": [],
                "match_request_batches": [],
                "lagebild_refs": []
            }),
        )])
        .await;
        let (ai_base, ai_requests) = spawn_scrim_upstream(StatusCode::OK, json!({})).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/pool?status=new",
                &token,
                None,
            ))
            .await
            .expect("filtered pool response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body.as_array().map(Vec::len), Some(1));
        assert_eq!(body[0]["id"], 201);
        assert_eq!(body[0]["status"], "new");

        let response = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/pool?status=new%21",
                &token,
                None,
            ))
            .await
            .expect("invalid pool query response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/turnier/v1/scrims/command-center?status=new"
        );
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_lagebild_routes_use_ai_upstream_with_actor_headers() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "turnier": true })).await;
        let (ai_base, ai_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::POST,
                "/internal/dl-bots/v1/scrim/lagebilder/7/refresh",
                StatusCode::OK,
                json!({ "refreshed": true }),
            )
            .expect_body(json!({})),
            MockScrimRoute::new(
                Method::POST,
                "/internal/dl-bots/v1/scrim/lagebilder/7/corrections",
                StatusCode::OK,
                json!({ "corrected": true }),
            )
            .expect_body(json!({ "message": "Bitte Teamform korrigieren" })),
        ])
        .await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let refresh = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/lagebild/refresh",
                &token,
                Some(json!({})),
            ))
            .await
            .expect("refresh response");
        assert_eq!(refresh.status(), StatusCode::OK);

        let correction = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/lagebild/corrections",
                &token,
                Some(json!({ "message": "Bitte Teamform korrigieren" })),
            ))
            .await
            .expect("correction response");
        assert_eq!(correction.status(), StatusCode::OK);

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        let requests = ai_requests.lock().expect("ai requests");
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].method, Method::POST);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/dl-bots/v1/scrim/lagebilder/7/refresh"
        );
        assert_eq!(
            requests[1].path_and_query,
            "/internal/dl-bots/v1/scrim/lagebilder/7/corrections"
        );
        for request in requests.iter() {
            assert_eq!(request.internal_token.as_deref(), Some("ai-token"));
            assert_eq!(request.actor_discord_id.as_deref(), Some("940901"));
            assert_eq!(
                request.actor_display_name.as_deref(),
                Some("Scrim BFF Coach")
            );
            assert!(request
                .request_id
                .as_deref()
                .is_some_and(|value| value.starts_with("scrim_bff:v1:")));
            assert!(request
                .idempotency_key
                .as_deref()
                .is_some_and(|value| value.starts_with("scrim_bff:v1:")));
        }
    }

    #[tokio::test]
    async fn scrim_proxy_lagebild_security_blocks_spoofing_admin_origin_and_non_coach() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "turnier": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state.clone());

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/lagebild/corrections",
                &token,
                Some(json!({ "message": "ok", "extra": true })),
            ))
            .await
            .expect("unknown field response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let mut admin_origin = authenticated_request(
            Method::POST,
            "/api/scrim/teams/7/lagebild/refresh",
            &token,
            Some(json!({})),
        );
        admin_origin.headers_mut().insert(
            "Host",
            HeaderValue::from_static("admin.deutsche-deadlock-community.de"),
        );
        admin_origin.headers_mut().insert(
            "Origin",
            HeaderValue::from_static("https://admin.deutsche-deadlock-community.de"),
        );
        let response = app
            .clone()
            .oneshot(admin_origin)
            .await
            .expect("admin origin ai response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        let non_coach_token = state
            .auth
            .create_session_jwt("940912", "viewer", "user", Some("Viewer"), None)
            .expect("non coach session");
        let response = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/lagebild/refresh",
                &non_coach_token,
                Some(json!({})),
            ))
            .await
            .expect("non coach ai response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_lagebild_preserves_ai_501_message_error() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "turnier": true })).await;
        let (ai_base, ai_requests) = spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
            Method::POST,
            "/internal/dl-bots/v1/scrim/lagebilder/7/refresh",
            StatusCode::NOT_IMPLEMENTED,
            json!({ "message": "lagebild refresh disabled" }),
        )])
        .await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/teams/7/lagebild/refresh",
                &token,
                Some(json!({})),
            ))
            .await
            .expect("ai error response");

        assert_eq!(response.status(), StatusCode::NOT_IMPLEMENTED);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "lagebild refresh disabled");
        assert!(body["request_id"].as_str().is_some());
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert_eq!(ai_requests.lock().expect("ai requests").len(), 1);
    }

    #[tokio::test]
    async fn scrim_proxy_turnier_501_mutation_reaches_upstream_and_preserves_capability() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream_routes(vec![MockScrimRoute::new(
                Method::POST,
                "/internal/turnier/v1/scrims/match-requests/77/release",
                StatusCode::NOT_IMPLEMENTED,
                json!({
                    "detail": "release not available",
                    "available": false,
                    "verified": true
                }),
            )])
            .await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/scrim/match-requests/77/release",
                &token,
                Some(json!({ "unexpected_future_field": "kept for upstream" })),
            ))
            .await
            .expect("release 501 response");

        assert_eq!(response.status(), StatusCode::NOT_IMPLEMENTED);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "release not available");
        assert!(body["request_id"].as_str().is_some());
        assert_eq!(body["capability"]["available"], false);
        assert_eq!(body["capability"]["verified"], true);

        let spoofed = authenticated_request(
            Method::POST,
            "/api/scrim/match-requests/77/release",
            &token,
            Some(json!({ "actor": { "id": "evil" } })),
        );
        let response = app
            .clone()
            .oneshot(spoofed)
            .await
            .expect("spoofing response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let mut missing_origin = authenticated_request(
            Method::POST,
            "/api/scrim/match-requests/77/release",
            &token,
            Some(json!({ "reason": "ok" })),
        );
        missing_origin.headers_mut().remove("Origin");
        let response = app
            .oneshot(missing_origin)
            .await
            .expect("missing origin response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let requests = turnier_requests.lock().expect("turnier requests");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].method, Method::POST);
        assert_eq!(
            requests[0].path_and_query,
            "/internal/turnier/v1/scrims/match-requests/77/release"
        );
        assert_eq!(
            requests[0].body,
            json!({ "unexpected_future_field": "kept for upstream" })
        );
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn scrim_proxy_adapts_website_compatibility_responses() {
        let read_model = turnier_scrim_read_model();
        let me_payload = json!({
            "participant": read_model["participants"][0].clone(),
            "team": read_model["teams"][0].clone(),
            "next_match": read_model["matches"][0].clone()
        });
        let (turnier_base, _turnier_requests) = spawn_scrim_upstream_routes(vec![
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/me",
                StatusCode::OK,
                me_payload,
            ),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/teams",
                StatusCode::OK,
                read_model["teams"].clone(),
            ),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/teams/101/board",
                StatusCode::OK,
                json!({ "team": read_model["teams"][0].clone() }),
            ),
            MockScrimRoute::new(
                Method::GET,
                "/internal/turnier/v1/scrims/command-center",
                StatusCode::OK,
                read_model.clone(),
            ),
        ])
        .await;
        let (ai_base, _ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Proxy).await;
        let app = router(state);

        let me = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/me",
                &token,
                None,
            ))
            .await
            .expect("me response");
        let me = to_json(me).await;
        assert_eq!(me["participant"]["id"], 201);
        assert_eq!(me["participant"]["availability_confirmed"], false);
        assert_eq!(
            me["participant"]["availability_slots"]["mon"]["status"],
            "unknown"
        );
        assert_eq!(me["team"]["id"], 101);
        assert_eq!(me["team"]["coach_discord_id"], "222222222222222222");
        assert_eq!(me["team"]["discord_role_id"], "444444444444444444");
        assert!(me["team"].get("members").is_none());
        assert_eq!(me["members"].as_array().map(Vec::len), Some(3));
        assert_eq!(me["members"][0]["participant_id"], 201);
        assert_eq!(me["members"][0]["role"], "Captain");
        assert_eq!(me["members"][2]["is_bench"], true);
        assert_eq!(me["next_match"]["id"], 301);
        assert_eq!(me["next_match"]["opponent_team_name"], "Team Beta");

        let pool = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/pool",
                &token,
                None,
            ))
            .await
            .expect("pool response");
        let pool = to_json(pool).await;
        assert!(pool.is_array());
        assert_eq!(pool.as_array().map(Vec::len), Some(3));
        assert_eq!(pool[0]["id"], 201);
        assert_eq!(pool[0]["discord_linked"], true);
        assert_eq!(pool[0]["team"]["id"], 101);
        assert_eq!(pool[0]["role"], "Captain");
        assert_eq!(pool[0]["is_captain"], true);
        assert_eq!(pool[0]["notes"], "Shotcaller");
        assert_eq!(pool[0]["availability_confirmed"], false);
        assert_eq!(pool[0]["availability_slots"]["sun"]["status"], "unknown");
        assert_eq!(pool[1]["id"], 202);
        assert_eq!(pool[1]["discord_linked"], false);
        assert_eq!(pool[1]["availability_confirmed"], true);
        assert_eq!(pool[1]["availability_slots"]["mon"]["from"], 1140);
        assert_eq!(pool[1]["availability_slots"]["wed"]["status"], "unknown");

        let teams = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/teams",
                &token,
                None,
            ))
            .await
            .expect("teams response");
        let teams = to_json(teams).await;
        assert!(teams.is_array());
        assert_eq!(teams[0]["id"], 101);
        assert_eq!(teams[0]["coach_discord_id"], "222222222222222222");
        assert_eq!(teams[0]["discord_channel_id"], "555555555555555555");
        assert!(teams[0].get("members").is_none());

        let board = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/teams/101/board",
                &token,
                None,
            ))
            .await
            .expect("board response");
        let board = to_json(board).await;
        assert_eq!(board["team"]["id"], 101);
        assert!(board["team"].get("members").is_none());
        assert_eq!(board["members"].as_array().map(Vec::len), Some(3));
        assert_eq!(board["members"][0]["participant_id"], 201);
        assert_eq!(board["members"][0]["roles"], "Carry");
        assert_eq!(board["members"][0]["discord_linked"], true);
        assert_eq!(board["members"][0]["availability_confirmed"], false);
        assert_eq!(
            board["members"][0]["availability"]["sun"]["status"],
            "unknown"
        );
        assert_eq!(board["members"][0]["notes"], "Shotcaller");
        assert_eq!(board["members"][1]["participant_id"], 202);
        assert_eq!(board["members"][1]["availability_confirmed"], true);
        assert_eq!(
            board["members"][1]["availability"]["wed"]["status"],
            "unknown"
        );
        assert_eq!(board["overlap"]["mon"]["available"], 1);
        assert_eq!(board["overlap"]["mon"]["unknown"], 1);
        assert_eq!(board["overlap"]["mon"]["unknown_ids"], json!([201]));
        assert_eq!(board["overlap"]["mon"]["window_from"], 1140);
        assert_eq!(board["overlap"]["mon"]["window_to"], 1320);
        assert_eq!(board["overlap"]["mon"]["full_squad"], false);
        assert_eq!(board["overlap"]["tue"]["unavailable_ids"], json!([202]));
        assert_eq!(board["overlap"]["tue"]["unknown_ids"], json!([201]));
        assert_eq!(board["overlap"]["wed"]["unknown"], 2);
        assert_eq!(board["overlap"]["wed"]["window_from"], Value::Null);

        let legacy = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrims",
                &token,
                None,
            ))
            .await
            .expect("legacy overview response");
        assert_eq!(
            to_json(legacy).await,
            json!({
                "teams": read_model["teams"].clone(),
                "matches": read_model["matches"].clone(),
                "match_request_summaries": read_model["match_request_batches"].clone(),
                "lagebilder": read_model["lagebild_refs"].clone(),
                "suggested_block": null
            })
        );
    }

    #[tokio::test]
    async fn scrim_maintenance_mode_returns_503_without_upstream_call() {
        let (turnier_base, turnier_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "turnier": true })).await;
        let (ai_base, ai_requests) =
            spawn_scrim_upstream(StatusCode::OK, json!({ "ai": true })).await;
        let (_db, state, token) =
            proxy_test_state(turnier_base, ai_base, ScrimBackendMode::Maintenance).await;
        let app = router(state);

        let response = app
            .clone()
            .oneshot(request(Method::GET, "/api/scrim/command-center", None))
            .await
            .expect("anonymous maintenance response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let response = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/scrim/command-center",
                &token,
                None,
            ))
            .await
            .expect("maintenance response");

        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert!(turnier_requests
            .lock()
            .expect("turnier requests")
            .is_empty());
        assert!(ai_requests.lock().expect("ai requests").is_empty());
    }

    #[tokio::test]
    async fn legacy_scrim_mutations_share_origin_and_json_protection() {
        let (_db, state) = test_state().await;
        let token = state
            .auth
            .create_session_jwt("940910", "legacy_user", "user", Some("Legacy User"), None)
            .expect("session");
        let app = router(state);

        let mut missing_origin = authenticated_request(
            Method::POST,
            "/api/scrim/signup",
            &token,
            Some(json!({ "rank": "Initiate" })),
        );
        missing_origin.headers_mut().remove("Origin");
        let response = app
            .clone()
            .oneshot(missing_origin)
            .await
            .expect("missing origin legacy response");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let mut wrong_content_type = authenticated_request(
            Method::POST,
            "/api/scrim/signup",
            &token,
            Some(json!({ "rank": "Initiate" })),
        );
        wrong_content_type
            .headers_mut()
            .insert("content-type", HeaderValue::from_static("text/plain"));
        let response = app
            .oneshot(wrong_content_type)
            .await
            .expect("content type legacy response");
        assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }

    #[test]
    fn scrim_proxy_config_fails_closed_for_unknown_mode_public_base_or_missing_token() {
        assert!(ScrimBackendMode::from_env_value(Some("mystery".into())).is_err());

        let mut cfg = crate::config::Config::from_env();
        cfg.scrim_backend_mode = ScrimBackendMode::Proxy;
        cfg.scrim_turnier_base = "https://turnier.example".into();
        cfg.scrim_turnier_token = Some("turnier-token".into());
        cfg.scrim_ai_base = "http://127.0.0.1:8770".into();
        cfg.scrim_ai_token = Some("ai-token".into());
        assert!(cfg.validate_startup().is_err());

        cfg.scrim_turnier_base = "http://127.0.0.1:8900".into();
        cfg.scrim_ai_base = "https://ai.example".into();
        assert!(cfg.validate_startup().is_err());

        cfg.scrim_ai_base = "http://127.0.0.1:8770".into();
        cfg.scrim_turnier_token = None;
        assert!(cfg.validate_startup().is_err());

        cfg.scrim_turnier_token = Some("turnier-token".into());
        cfg.scrim_ai_token = None;
        assert!(cfg.validate_startup().is_err());

        cfg.scrim_ai_token = Some("ai-token".into());
        assert!(cfg.validate_startup().is_ok());
    }

    #[test]
    fn scrim_proxy_modules_do_not_depend_on_legacy_sql_or_discord_effects() {
        for (path, source) in [
            (
                "src/routes/scrim_proxy.rs",
                include_str!("routes/scrim_proxy.rs"),
            ),
            ("src/scrim_upstream.rs", include_str!("scrim_upstream.rs")),
        ] {
            for banned in [
                "sqlx::",
                "scrim.",
                "discord_broker",
                "DiscordRoleBroker",
                "send_rich_message",
                "create_role",
            ] {
                assert!(
                    !source.contains(banned),
                    "{path} must not contain legacy side-effect dependency {banned}"
                );
            }
        }
    }

    struct DeadlockTags;
    impl crate::video::YoutubeClient for DeadlockTags {
        fn resolve_channel<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, crate::video::YoutubeChannel> {
            Box::pin(async { unreachable!() })
        }
        fn channel_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async { unreachable!() })
        }
        fn playlist_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async { unreachable!() })
        }
        fn video_tags<'a>(&'a self, ids: &'a [String]) -> crate::video::TagFuture<'a> {
            Box::pin(async move {
                Ok(ids
                    .iter()
                    .map(|id| (id.clone(), vec!["Deadlock".into()]))
                    .collect())
            })
        }
        fn backfill<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, Vec<crate::video::FeedVideo>> {
            Box::pin(async { unreachable!() })
        }
    }

    struct NoDeadlockTags;
    impl crate::video::YoutubeClient for NoDeadlockTags {
        fn resolve_channel<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, crate::video::YoutubeChannel> {
            Box::pin(async { unreachable!() })
        }
        fn channel_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async { unreachable!() })
        }
        fn playlist_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async { unreachable!() })
        }
        fn video_tags<'a>(&'a self, ids: &'a [String]) -> crate::video::TagFuture<'a> {
            Box::pin(async move { Ok(ids.iter().map(|id| (id.clone(), Vec::new())).collect()) })
        }
        fn backfill<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, Vec<crate::video::FeedVideo>> {
            Box::pin(async { unreachable!() })
        }
    }

    struct PlaylistFeed(&'static str);
    impl crate::video::YoutubeClient for PlaylistFeed {
        fn resolve_channel<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, crate::video::YoutubeChannel> {
            Box::pin(async { unreachable!() })
        }
        fn channel_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async { unreachable!() })
        }
        fn playlist_feed<'a>(&'a self, _: &'a str) -> crate::video::YoutubeFuture<'a, String> {
            Box::pin(async move { Ok(self.0.to_string()) })
        }
        fn video_tags<'a>(&'a self, _: &'a [String]) -> crate::video::TagFuture<'a> {
            Box::pin(async { unreachable!() })
        }
        fn backfill<'a>(
            &'a self,
            _: &'a str,
        ) -> crate::video::YoutubeFuture<'a, Vec<crate::video::FeedVideo>> {
            Box::pin(async { unreachable!() })
        }
    }

    #[tokio::test]
    async fn rss_fixture_decision_appears_in_public_feed() {
        let (_db, state) = test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCfixture','https://youtube.test/fixture') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let videos = crate::video::parse_feed(include_str!("../tests/fixtures/youtube-feed.xml"))
            .expect("fixture");
        crate::video::ingest_videos(&state, Some(channel_id), videos, "rss", &DeadlockTags)
            .await
            .expect("ingest");

        let response = router(state.clone())
            .oneshot(request(Method::GET, "/api/videos", None))
            .await
            .expect("feed");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body.as_array().map(Vec::len), Some(2));
        assert_eq!(body[0]["status"], "live");
        let decisions: i64 = sqlx::query_scalar("SELECT count(*) FROM video_library.decision_log")
            .fetch_one(&state.pool)
            .await
            .expect("decisions");
        assert_eq!(decisions, 2);
    }

    #[tokio::test]
    async fn video_creator_and_admin_routes_enforce_401_and_403() {
        let (_db, state) = test_state().await;
        let app = router(state.clone());

        let response = app
            .clone()
            .oneshot(request(
                Method::POST,
                "/api/videos/channels",
                Some(json!({ "channel": "UC123" })),
            ))
            .await
            .expect("anonymous creator response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let token = state
            .auth
            .create_session_jwt("940009", "viewer", "user", Some("Viewer"), None)
            .expect("session");
        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/channels",
                &token,
                Some(json!({ "channel": "UC123" })),
            ))
            .await
            .expect("non-creator response");
        assert_eq!(response.status(), StatusCode::FORBIDDEN);

        let response = app
            .oneshot(request(
                Method::DELETE,
                "/api/admin/videos/channels/1",
                None,
            ))
            .await
            .expect("anonymous admin response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn cors_allows_only_configured_same_site_origins() {
        let (_db, state) = test_state().await;
        let app = router(state);

        let allowed = Request::builder()
            .method(Method::OPTIONS)
            .uri("/api/scrim/command-center")
            .header("Host", "deutsche-deadlock-community.de")
            .header("Origin", "https://deutsche-deadlock-community.de")
            .header("Access-Control-Request-Method", "GET")
            .body(Body::empty())
            .expect("allowed cors request");
        let response = app
            .clone()
            .oneshot(allowed)
            .await
            .expect("allowed cors response");
        assert_eq!(
            response
                .headers()
                .get("access-control-allow-origin")
                .and_then(|value| value.to_str().ok()),
            Some("https://deutsche-deadlock-community.de")
        );

        let evil = Request::builder()
            .method(Method::OPTIONS)
            .uri("/api/scrim/command-center")
            .header("Host", "deutsche-deadlock-community.de")
            .header("Origin", "https://evil.example")
            .header("Access-Control-Request-Method", "GET")
            .body(Body::empty())
            .expect("evil cors request");
        let response = app.clone().oneshot(evil).await.expect("evil cors response");
        assert!(response
            .headers()
            .get("access-control-allow-origin")
            .is_none());

        let admin = Request::builder()
            .method(Method::OPTIONS)
            .uri("/api/admin/videos/channels/1")
            .header("Host", "admin.deutsche-deadlock-community.de")
            .header("Origin", "https://admin.deutsche-deadlock-community.de")
            .header("Access-Control-Request-Method", "DELETE")
            .body(Body::empty())
            .expect("admin cors request");
        let response = app.oneshot(admin).await.expect("admin cors response");
        assert_eq!(
            response
                .headers()
                .get("access-control-allow-origin")
                .and_then(|value| value.to_str().ok()),
            Some("https://admin.deutsche-deadlock-community.de")
        );
    }

    #[tokio::test]
    async fn creator_cannot_take_over_another_creators_active_channel() {
        let (_db, state) = creator_test_state().await;
        let channel_id = "UCabcdefghijklmnopqrstuv";
        sqlx::query("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES($1,$2,$3)")
            .bind(940_010_i64)
            .bind(channel_id)
            .bind(format!("https://youtube.test/{channel_id}"))
            .execute(&state.pool)
            .await
            .expect("existing channel");
        let token = state
            .auth
            .create_session_jwt("940011", "creator-b", "user", Some("Creator B"), None)
            .expect("session");

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/channels",
                &token,
                Some(json!({ "channel": channel_id })),
            ))
            .await
            .expect("register response");

        assert_eq!(response.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn poller_preserves_manual_video_approval() {
        let (_db, state) = creator_test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCmanualapproval0000000','https://youtube.test/manual') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video = crate::video::parse_feed(include_str!("../tests/fixtures/youtube-feed.xml"))
            .expect("fixture")
            .into_iter()
            .next()
            .expect("video");
        crate::video::ingest_videos(
            &state,
            Some(channel_id),
            vec![video.clone()],
            "rss",
            &NoDeadlockTags,
        )
        .await
        .expect("first ingest");
        let id: i64 =
            sqlx::query_scalar("SELECT id FROM video_library.videos WHERE yt_video_id=$1")
                .bind(&video.yt_video_id)
                .fetch_one(&state.pool)
                .await
                .expect("video id");
        let token = state
            .auth
            .create_session_jwt("940010", "creator-a", "user", Some("Creator A"), None)
            .expect("session");
        let response = router(state.clone())
            .oneshot(authenticated_request(
                Method::POST,
                &format!("/api/videos/{id}/approve"),
                &token,
                None,
            ))
            .await
            .expect("approve response");
        assert_eq!(response.status(), StatusCode::OK);

        crate::video::ingest_videos(
            &state,
            Some(channel_id),
            vec![video],
            "rss",
            &NoDeadlockTags,
        )
        .await
        .expect("second ingest");

        let status: String =
            sqlx::query_scalar("SELECT status FROM video_library.videos WHERE id=$1")
                .bind(id)
                .fetch_one(&state.pool)
                .await
                .expect("video status");
        assert_eq!(status, "live");
    }

    #[tokio::test]
    async fn identical_ingest_logs_only_the_initial_decision() {
        let (_db, state) = test_state().await;
        let video = crate::video::parse_feed(include_str!("../tests/fixtures/youtube-feed.xml"))
            .expect("fixture")
            .into_iter()
            .next()
            .expect("video");

        for _ in 0..2 {
            crate::video::ingest_videos(&state, None, vec![video.clone()], "rss", &NoDeadlockTags)
                .await
                .expect("ingest");
        }

        let decisions: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM video_library.decision_log WHERE yt_video_id=$1",
        )
        .bind(video.yt_video_id)
        .fetch_one(&state.pool)
        .await
        .expect("decision count");
        assert_eq!(decisions, 1);
    }

    #[tokio::test]
    async fn playlist_sync_links_only_existing_registered_channel_videos() {
        let (_db, state) = test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCplaylistsync000000000','https://youtube.test/sync') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video_id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,'video-001','Known',now(),'','live','rss') RETURNING id")
            .bind(channel_id).fetch_one(&state.pool).await.expect("video");
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source,yt_playlist_id) VALUES('sync-list',940010,'Sync','yt','PLfixture')")
            .execute(&state.pool).await.expect("playlist");

        crate::video::sync_playlist_with_client(
            &state,
            "sync-list",
            "PLfixture",
            &PlaylistFeed(include_str!("../tests/fixtures/youtube-feed.xml")),
        )
        .await
        .expect("sync");

        let videos: i64 = sqlx::query_scalar("SELECT count(*) FROM video_library.videos")
            .fetch_one(&state.pool)
            .await
            .expect("video count");
        let items: Vec<i64> = sqlx::query_scalar(
            "SELECT video_id FROM video_library.playlist_items WHERE playlist_id='sync-list' ORDER BY position",
        )
        .fetch_all(&state.pool)
        .await
        .expect("playlist items");
        assert_eq!(videos, 1);
        assert_eq!(items, vec![video_id]);
    }

    #[tokio::test]
    async fn failed_playlist_sync_preserves_existing_items() {
        let (_db, state) = test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCsyncfailure0000000000','https://youtube.test/sync') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video_id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,'existing-video','Existing',now(),'','live','rss') RETURNING id")
            .bind(channel_id).fetch_one(&state.pool).await.expect("video");
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source,yt_playlist_id) VALUES('stable-list',940010,'Stable','yt','PLfixture')")
            .execute(&state.pool).await.expect("playlist");
        sqlx::query("INSERT INTO video_library.playlist_items(playlist_id,video_id,position) VALUES('stable-list',$1,0)")
            .bind(video_id).execute(&state.pool).await.expect("item");

        let result = crate::video::sync_playlist_with_client(
            &state,
            "stable-list",
            "PLfixture",
            &PlaylistFeed("<invalid"),
        )
        .await;

        assert!(result.is_err());
        let items: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM video_library.playlist_items WHERE playlist_id='stable-list' AND video_id=$1",
        )
        .bind(video_id)
        .fetch_one(&state.pool)
        .await
        .expect("item count");
        assert_eq!(items, 1);
    }

    #[tokio::test]
    async fn playlist_mutation_failed_sync_returns_success_after_create_and_keeps_one_row() {
        let (_db, state, token) = playlist_mutation_test_state().await;

        let response = router(state.clone())
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/playlists",
                &token,
                Some(json!({
                    "title": "Create sync failure",
                    "source": "yt",
                    "yt_playlist_id": "PLcreate-failure"
                })),
            ))
            .await
            .expect("playlist create response");
        let status = response.status();
        let body = to_json(response).await;
        let playlists: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM video_library.playlists WHERE title='Create sync failure'",
        )
        .fetch_one(&state.pool)
        .await
        .expect("playlist count");

        assert_eq!(playlists, 1);
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["sync_failed"], true);
        assert_eq!(
            body["sync_error"],
            "Die YouTube-Playlist konnte nicht geladen werden"
        );
    }

    #[tokio::test]
    async fn playlist_mutation_successful_create_prevents_error_driven_retry_duplicate() {
        let (_db, state, token) = playlist_mutation_test_state().await;
        let app = router(state.clone());
        let payload = json!({
            "title": "Retry sync failure",
            "source": "yt",
            "yt_playlist_id": "PLretry-failure"
        });

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/playlists",
                &token,
                Some(payload.clone()),
            ))
            .await
            .expect("first playlist create response");
        let first_status = response.status();
        let attempts = if first_status.is_success() {
            1
        } else {
            app.oneshot(authenticated_request(
                Method::POST,
                "/api/videos/playlists",
                &token,
                Some(payload),
            ))
            .await
            .expect("retried playlist create response");
            2
        };
        let playlists: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM video_library.playlists WHERE title='Retry sync failure'",
        )
        .fetch_one(&state.pool)
        .await
        .expect("playlist count");

        assert_eq!(first_status, StatusCode::OK);
        assert_eq!(attempts, 1);
        assert_eq!(playlists, 1);
    }

    #[tokio::test]
    async fn playlist_mutation_failed_sync_returns_success_after_update_and_keeps_changes() {
        let (_db, state, token) = playlist_mutation_test_state().await;
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source) VALUES('update-sync-failure',940010,'Before update','manual')")
            .execute(&state.pool)
            .await
            .expect("playlist");

        let response = router(state.clone())
            .oneshot(authenticated_request(
                Method::PUT,
                "/api/videos/playlists/update-sync-failure",
                &token,
                Some(json!({
                    "title": "After update",
                    "description": "Committed despite sync failure",
                    "source": "yt",
                    "yt_playlist_id": "PLupdate-failure"
                })),
            ))
            .await
            .expect("playlist update response");
        let status = response.status();
        let body = to_json(response).await;
        let playlist = sqlx::query(
            "SELECT title,description,source,yt_playlist_id FROM video_library.playlists WHERE id='update-sync-failure'",
        )
        .fetch_one(&state.pool)
        .await
        .expect("updated playlist");

        assert_eq!(rows::required_string(&playlist, "title"), "After update");
        assert_eq!(
            rows::required_string(&playlist, "description"),
            "Committed despite sync failure"
        );
        assert_eq!(rows::required_string(&playlist, "source"), "yt");
        assert_eq!(
            rows::string(&playlist, "yt_playlist_id").as_deref(),
            Some("PLupdate-failure")
        );
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["sync_failed"], true);
        assert_eq!(
            body["sync_error"],
            "Die YouTube-Playlist konnte nicht geladen werden"
        );
    }

    #[tokio::test]
    async fn playlist_mutation_manual_create_reports_sync_not_failed() {
        let (_db, state, token) = playlist_mutation_test_state().await;

        let response = router(state)
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/playlists",
                &token,
                Some(json!({"title": "Manual playlist", "source": "manual"})),
            ))
            .await
            .expect("manual playlist create response");

        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(to_json(response).await["sync_failed"], false);
    }

    #[tokio::test]
    async fn mutating_video_handlers_write_action_audit() {
        let (_db, state) = creator_test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCactionaudit0000000000','https://youtube.test/audit') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video_id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,'audit-video','Audit',now(),'','pending','rss') RETURNING id")
            .bind(channel_id).fetch_one(&state.pool).await.expect("video");
        let taxonomy_id: i64 = sqlx::query_scalar(
            "SELECT id FROM video_library.taxonomy WHERE dimension='type' ORDER BY id LIMIT 1",
        )
        .fetch_one(&state.pool)
        .await
        .expect("taxonomy");
        let token = state
            .auth
            .create_session_jwt("940010", "creator-a", "user", Some("Creator A"), None)
            .expect("session");
        let app = router(state.clone());

        for action in ["approve", "hide"] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    &format!("/api/videos/{video_id}/{action}"),
                    &token,
                    None,
                ))
                .await
                .expect("video mutation");
            assert_eq!(response.status(), StatusCode::OK);
        }
        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PUT,
                &format!("/api/videos/{video_id}/tags"),
                &token,
                Some(json!({"taxonomy_ids":[taxonomy_id],"free_tags":["audit"]})),
            ))
            .await
            .expect("tag response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/videos/playlists",
                &token,
                Some(json!({"title":"Audit","source":"manual","video_ids":[video_id]})),
            ))
            .await
            .expect("playlist create");
        assert_eq!(response.status(), StatusCode::OK);
        let playlist_id = to_json(response).await["id"]
            .as_str()
            .expect("playlist id")
            .to_string();
        let response = app
            .clone()
            .oneshot(admin_request(
                Method::PUT,
                &format!("/api/videos/playlists/{playlist_id}"),
                Some(json!({"title":"Audit","source":"manual","video_ids":[video_id],"featured":true})),
            ))
            .await
            .expect("playlist update");
        assert_eq!(response.status(), StatusCode::OK);
        let response = app
            .clone()
            .oneshot(admin_request(
                Method::DELETE,
                &format!("/api/videos/playlists/{playlist_id}"),
                None,
            ))
            .await
            .expect("playlist delete");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .clone()
            .oneshot(admin_request(
                Method::POST,
                "/api/admin/videos/taxonomy",
                Some(json!({"dimension":"type","name":"Audit","slug":"audit"})),
            ))
            .await
            .expect("taxonomy create");
        assert_eq!(response.status(), StatusCode::OK);
        let created_taxonomy_id = to_json(response).await["id"].as_i64().expect("taxonomy id");
        for method in [Method::PUT, Method::DELETE] {
            let body = (method == Method::PUT)
                .then(|| json!({"dimension":"type","name":"Audit 2","slug":"audit-2"}));
            let response = app
                .clone()
                .oneshot(admin_request(
                    method,
                    &format!("/api/admin/videos/taxonomy/{created_taxonomy_id}"),
                    body,
                ))
                .await
                .expect("taxonomy mutation");
            assert_eq!(response.status(), StatusCode::OK);
        }

        let actions: Vec<String> =
            sqlx::query_scalar("SELECT action FROM video_library.action_audit_log ORDER BY id")
                .fetch_all(&state.pool)
                .await
                .expect("audit actions");
        assert_eq!(
            actions,
            vec![
                "video_approved",
                "video_hidden",
                "video_tagged",
                "playlist_created",
                "playlist_updated",
                "playlist_featured",
                "playlist_deleted",
                "taxonomy_created",
                "taxonomy_updated",
                "taxonomy_deactivated",
            ]
        );
    }

    #[tokio::test]
    async fn creator_cannot_mutate_another_creators_video_or_playlist() {
        let (_db, state) = creator_test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940011,'UCidorowner000000000000','https://youtube.test/idor') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video_id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,'idor-video','IDOR',now(),'','pending','rss') RETURNING id")
            .bind(channel_id).fetch_one(&state.pool).await.expect("video");
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source) VALUES('idor-list',940011,'IDOR','manual')")
            .execute(&state.pool).await.expect("playlist");
        let token = state
            .auth
            .create_session_jwt("940010", "creator-a", "user", Some("Creator A"), None)
            .expect("session");
        let app = router(state);
        let cases = [
            (
                Method::POST,
                format!("/api/videos/{video_id}/approve"),
                None,
            ),
            (Method::POST, format!("/api/videos/{video_id}/hide"), None),
            (
                Method::PUT,
                format!("/api/videos/{video_id}/tags"),
                Some(json!({"taxonomy_ids":[],"free_tags":[]})),
            ),
            (
                Method::PUT,
                "/api/videos/playlists/idor-list".into(),
                Some(json!({"title":"IDOR","source":"manual","video_ids":[]})),
            ),
            (
                Method::DELETE,
                "/api/videos/playlists/idor-list".into(),
                None,
            ),
        ];
        for (method, uri, body) in cases {
            let response = app
                .clone()
                .oneshot(authenticated_request(method, &uri, &token, body))
                .await
                .expect("IDOR response");
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
        }
    }

    #[tokio::test]
    async fn non_live_videos_never_leak_from_public_views() {
        let (_db, state) = test_state().await;
        sqlx::query("INSERT INTO core.meta_users(id,username,display_name,role) VALUES(940010,'creator','Creator','user')")
            .execute(&state.pool).await.expect("creator");
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCstatusleak0000000000','https://youtube.test/status') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let mut ids = Vec::new();
        for status in ["live", "pending", "hidden"] {
            let id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,description,published_at,thumbnail_url,status,source) VALUES($1,$2,$3,'Secret',now(),'',$4,'rss') RETURNING id")
                .bind(channel_id)
                .bind(format!("status-{status}"))
                .bind(format!("Secret {status}"))
                .bind(status)
                .fetch_one(&state.pool)
                .await
                .expect("video");
            ids.push(id);
        }
        let taxonomy_id: i64 = sqlx::query_scalar(
            "SELECT id FROM video_library.taxonomy WHERE dimension='type' AND slug='guide'",
        )
        .fetch_one(&state.pool)
        .await
        .expect("taxonomy");
        for id in &ids {
            sqlx::query(
                "INSERT INTO video_library.video_taxonomy(video_id,taxonomy_id) VALUES($1,$2)",
            )
            .bind(id)
            .bind(taxonomy_id)
            .execute(&state.pool)
            .await
            .expect("video taxonomy");
        }
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source) VALUES('status-list',940010,'Status','manual')")
            .execute(&state.pool).await.expect("playlist");
        for (position, id) in ids.iter().enumerate() {
            sqlx::query("INSERT INTO video_library.playlist_items(playlist_id,video_id,position) VALUES('status-list',$1,$2)")
                .bind(id).bind(position as i32).execute(&state.pool).await.expect("playlist item");
        }
        let app = router(state);
        for uri in [
            "/api/videos?q=Secret&type=guide",
            "/api/videos/playlists/status-list",
            "/api/videos/creators/940010",
        ] {
            let response = app
                .clone()
                .oneshot(request(Method::GET, uri, None))
                .await
                .expect("public response");
            assert_eq!(response.status(), StatusCode::OK, "{uri}");
            let body = to_json(response).await;
            let videos = body
                .as_array()
                .or_else(|| body["videos"].as_array())
                .expect("videos");
            assert_eq!(videos.len(), 1, "{uri}");
            assert_eq!(videos[0]["yt_video_id"], "status-live", "{uri}");
        }
    }

    #[tokio::test]
    async fn playlist_reorder_handler_persists_requested_order() {
        let (_db, state) = creator_test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCreorder00000000000000','https://youtube.test/reorder') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let mut ids = Vec::new();
        for name in ["a", "b", "c"] {
            let id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,$2,$2,now(),'','live','rss') RETURNING id")
                .bind(channel_id).bind(name).fetch_one(&state.pool).await.expect("video");
            ids.push(id);
        }
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source) VALUES('reorder-list',940010,'Reorder','manual')")
            .execute(&state.pool).await.expect("playlist");
        let token = state
            .auth
            .create_session_jwt("940010", "creator-a", "user", Some("Creator A"), None)
            .expect("session");
        let app = router(state);
        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PUT,
                "/api/videos/playlists/reorder-list",
                &token,
                Some(
                    json!({"title":"Reorder","source":"manual","video_ids":[ids[2],ids[0],ids[1]]}),
                ),
            ))
            .await
            .expect("reorder response");
        assert_eq!(response.status(), StatusCode::OK);

        let response = app
            .oneshot(request(
                Method::GET,
                "/api/videos/playlists/reorder-list",
                None,
            ))
            .await
            .expect("playlist response");
        let body = to_json(response).await;
        let order = body["videos"]
            .as_array()
            .expect("videos")
            .iter()
            .map(|video| video["yt_video_id"].as_str().expect("video id"))
            .collect::<Vec<_>>();
        assert_eq!(order, vec!["c", "a", "b"]);
    }

    #[tokio::test]
    async fn creator_lists_only_own_channels() {
        let (_db, state) = creator_test_state().await;
        for (owner, channel) in [
            (940_010_i64, "UCownchannel00000000000"),
            (940_011_i64, "UCforeignchannel0000000"),
        ] {
            sqlx::query("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES($1,$2,$3)")
                .bind(owner).bind(channel).bind(format!("https://youtube.test/{channel}"))
                .execute(&state.pool).await.expect("channel");
        }
        let token = state
            .auth
            .create_session_jwt("940010", "creator-a", "user", Some("Creator A"), None)
            .expect("session");

        let response = router(state)
            .oneshot(authenticated_request(
                Method::GET,
                "/api/videos/channels",
                &token,
                None,
            ))
            .await
            .expect("channels response");

        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body.as_array().map(Vec::len), Some(1));
        assert_eq!(body[0]["youtube_channel_id"], "UCownchannel00000000000");
    }

    #[tokio::test]
    async fn admin_featured_toggle_without_video_ids_preserves_playlist_items() {
        let (_db, state) = test_state().await;
        let channel_id: i64 = sqlx::query_scalar("INSERT INTO video_library.channels(owner_discord_id,youtube_channel_id,youtube_url) VALUES(940010,'UCfeatured0000000000000','https://youtube.test/featured') RETURNING id")
            .fetch_one(&state.pool).await.expect("channel");
        let video_id: i64 = sqlx::query_scalar("INSERT INTO video_library.videos(channel_id,yt_video_id,title,published_at,thumbnail_url,status,source) VALUES($1,'featured-video','Featured',now(),'','live','rss') RETURNING id")
            .bind(channel_id).fetch_one(&state.pool).await.expect("video");
        sqlx::query("INSERT INTO video_library.playlists(id,owner_discord_id,title,source) VALUES('featured-list',940010,'Featured','manual')")
            .execute(&state.pool).await.expect("playlist");
        sqlx::query("INSERT INTO video_library.playlist_items(playlist_id,video_id,position) VALUES('featured-list',$1,0)")
            .bind(video_id).execute(&state.pool).await.expect("item");

        let response = router(state.clone())
            .oneshot(admin_request(
                Method::PUT,
                "/api/videos/playlists/featured-list",
                Some(json!({"title":"Featured","source":"manual","featured":true})),
            ))
            .await
            .expect("featured response");

        assert_eq!(response.status(), StatusCode::OK);
        let item_count: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM video_library.playlist_items WHERE playlist_id='featured-list'",
        )
        .fetch_one(&state.pool)
        .await
        .expect("item count");
        assert_eq!(item_count, 1);
    }

    #[tokio::test]
    async fn auth_upsert_erhaelt_existing_role() {
        let (_db, state) = test_state().await;
        let user_id = 940001_i64;

        sqlx::query(
            "INSERT INTO core.meta_users (id, username, display_name, avatar_url, role) \
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(user_id)
        .bind("old_name")
        .bind("Old Name")
        .bind(Option::<&str>::None)
        .bind("admin")
        .execute(&state.pool)
        .await
        .expect("seed meta user");

        let role = auth::upsert_meta_user(
            &state,
            user_id,
            "new_name",
            "New Name",
            Some("https://example.invalid/avatar.png"),
        )
        .await
        .expect("upsert meta user");

        assert_eq!(role, "admin");
        let row =
            sqlx::query("SELECT username, display_name, role FROM core.meta_users WHERE id=$1")
                .bind(user_id)
                .fetch_one(&state.pool)
                .await
                .expect("meta user row");
        assert_eq!(rows::required_string(&row, "username"), "new_name");
        assert_eq!(rows::required_string(&row, "display_name"), "New Name");
        assert_eq!(rows::required_string(&row, "role"), "admin");
    }

    #[tokio::test]
    async fn hero_build_jsonb_roundtrip_postgres() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let hero = admin_request(
            Method::POST,
            "/api/heroes",
            Some(json!({
                "name": "Json Hero",
                "tier": "A",
                "role": "Flex",
                "abilities": [{"slot": 1, "name": "Dash"}],
                "stats": {"hp": 650, "tags": ["mobile", "test"]}
            })),
        );
        let response = app.clone().oneshot(hero).await.expect("hero response");
        assert_eq!(response.status(), StatusCode::OK);
        let hero_body = to_json(response).await;
        let hero_id = hero_body["id"].as_str().expect("hero id").to_string();
        assert_eq!(hero_body["abilities_json"][0]["name"], "Dash");
        assert_eq!(hero_body["stats_json"]["hp"], 650);

        let build = admin_request(
            Method::POST,
            "/api/builds",
            Some(json!({
                "hero_id": hero_id,
                "name": "Json Build",
                "description": "jsonb test",
                "ability_order": [1, 3, 2, 4],
                "items": [{"id": "item-a", "phase": "early"}]
            })),
        );
        let response = app.oneshot(build).await.expect("build response");
        assert_eq!(response.status(), StatusCode::OK);
        let build_body = to_json(response).await;
        let build_id = build_body["id"].as_str().expect("build id").to_string();
        assert_eq!(build_body["ability_order_json"], json!([1, 3, 2, 4]));
        assert_eq!(build_body["items_json"][0]["id"], "item-a");

        let abilities: Value =
            sqlx::query_scalar("SELECT abilities FROM tierlist.meta_heroes WHERE id=$1")
                .bind(&hero_id)
                .fetch_one(&pool)
                .await
                .expect("hero abilities jsonb");
        let items: Value = sqlx::query_scalar("SELECT items FROM tierlist.meta_builds WHERE id=$1")
            .bind(&build_id)
            .fetch_one(&pool)
            .await
            .expect("build items jsonb");
        assert_eq!(abilities[0]["slot"], 1);
        assert_eq!(items[0]["phase"], "early");
    }

    #[tokio::test]
    async fn website_coaching_request_erzeugt_request_uid_und_website_request_id() {
        let ban_api = spawn_ban_api().await;
        std::env::set_var("DASHBOARD_INTERNAL_API_BASE", ban_api);
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let token = state
            .auth
            .create_session_jwt("940201", "website_user", "user", Some("Website User"), None)
            .expect("session jwt");
        let app = router(state);

        let create = authenticated_request(
            Method::POST,
            "/api/coaching/requests",
            &token,
            Some(json!({
                "rank": "Archon",
                "subrank": "4",
                "hero": "Haze",
                "availability": "abends",
                "experience_key": "veteran",
                "time_keys": ["wochenende_abend", "werktags_abend", "wochenende_abend"]
            })),
        );
        let response = app
            .clone()
            .oneshot(create)
            .await
            .expect("website request response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        let request_id = body["id"].as_str().expect("request id").to_string();

        let row = sqlx::query(
            "SELECT request_uid, website_request_id, bot_request_id, discord_user_id, discord_username, \
                    experience_key, to_jsonb(time_keys) AS time_keys, games_played, availability \
             FROM coaching.requests WHERE website_request_id=$1",
        )
        .bind(&request_id)
        .fetch_one(&pool)
        .await
        .expect("request row");
        assert_eq!(rows::required_string(&row, "request_uid"), request_id);
        assert_eq!(
            rows::required_string(&row, "website_request_id"),
            request_id
        );
        assert!(rows::i64(&row, "bot_request_id").is_none());
        assert_eq!(rows::i64(&row, "discord_user_id"), Some(940201));
        assert_eq!(
            rows::required_string(&row, "discord_username"),
            "website_user"
        );
        assert_eq!(rows::required_string(&row, "experience_key"), "veteran");
        assert_eq!(
            rows::json_or(&row, &["time_keys"], json!(null)),
            json!(["wochenende_abend", "werktags_abend"])
        );
        assert_eq!(
            rows::required_string(&row, "games_played"),
            "Veteran (über 1000 Spiele)"
        );
        assert_eq!(
            rows::required_string(&row, "availability"),
            "Wochenende abends, Werktags abends"
        );

        for (body, needle) in [
            (json!({ "time_keys": ["flexibel"] }), "Spielerfahrung"),
            (
                json!({ "experience_key": "profi", "time_keys": ["flexibel"] }),
                "Spielerfahrung",
            ),
            (json!({ "experience_key": "neu", "time_keys": [] }), "Zeit"),
            (
                json!({ "experience_key": "neu", "time_keys": ["mittags"] }),
                "mittags",
            ),
            (
                json!({
                    "experience_key": "neu",
                    "time_keys": ["flexibel"],
                    "preferred_coach_id": "coach-unknown"
                }),
                "gewünschte Coach",
            ),
        ] {
            let mut payload = body.clone();
            payload["rank"] = json!("Oracle");
            payload["subrank"] = json!("1");
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    "/api/coaching/requests",
                    &token,
                    Some(payload),
                ))
                .await
                .expect("invalid request response");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{body}");
            let error = to_json(response).await;
            assert!(error.to_string().contains(needle), "{body}: {error}");
        }
    }

    #[tokio::test]
    async fn website_request_erscheint_bot_request_nicht_in_notification_queue() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        seed_coach(&pool, "coach-pref-1", 830701, "Wish Coach").await;
        seed_precheck_player(&pool, 8800, 424242, Some(4242)).await;

        let create = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "id": "req-notify-1",
                "discord_user_id": 424242,
                "discord_username": "queue_user",
                "rank": "Archon",
                "subrank": "3",
                "hero": "Haze",
                "games_played": "123",
                "hours_played": "456",
                "availability": "werktags abends",
                "current_problems": "Laning und Teamfights",
                "preferred_coach_id": "coach-pref-1",
                "experience_key": "erfahren",
                "time_keys": ["flexibel"]
            })),
        );
        let response = app.clone().oneshot(create).await.expect("create response");
        assert_eq!(response.status(), StatusCode::OK);

        let create_bot_request = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "bot_request_id": 9001,
                "discord_user_id": 525252,
                "discord_username": "bot_queue_user",
                "rank": "Oracle",
                "subrank": "1",
                "hero": "Pocket",
                "games_played": "321",
                "hours_played": "654",
                "availability": "wochenends",
                "current_problems": "Rotations"
            })),
        );
        let response = app
            .clone()
            .oneshot(create_bot_request)
            .await
            .expect("create bot response");
        assert_eq!(response.status(), StatusCode::OK);

        let due = request(
            Method::GET,
            "/api/coaching/platform/notifications/due",
            None,
        );
        let response = app.oneshot(due).await.expect("due response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        let notifications = body["notifications"].as_array().expect("notifications");
        let request_notification = notifications
            .iter()
            .find(|item| item["type"] == "request_created")
            .expect("request_created");
        assert_eq!(request_notification["request_id"], "req-notify-1");
        assert_eq!(request_notification["discord_user_id"], 424242);
        assert_eq!(request_notification["preferred_coach_id"], "coach-pref-1");
        assert_eq!(request_notification["experience_key"], "erfahren");
        assert_eq!(request_notification["time_keys"], json!(["flexibel"]));
        assert_eq!(request_notification["steam_linked"], true);
        assert_eq!(
            request_notification["games_played"],
            "Erfahren (300 bis 1000 Spiele)"
        );

        let bot_request_notification = notifications
            .iter()
            .find(|item| item["type"] == "request_created" && item["request_id"] == "9001")
            .or_else(|| {
                notifications.iter().find(|item| {
                    item["type"] == "request_created" && item["discord_user_id"] == 525252
                })
            });
        assert!(
            bot_request_notification.is_none(),
            "bot-only requests must not be mirrored back as website request_created notifications"
        );
    }

    #[tokio::test]
    async fn request_created_ack_matcht_nur_website_request_id() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let create_website_request = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "id": "9001",
                "discord_user_id": 626262,
                "discord_username": "website_collision_user",
                "rank": "Archon",
                "subrank": "2"
            })),
        );
        let response = app
            .clone()
            .oneshot(create_website_request)
            .await
            .expect("create website response");
        assert_eq!(response.status(), StatusCode::OK);

        let create_bot_request = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "bot_request_id": 9001,
                "discord_user_id": 727272,
                "discord_username": "bot_collision_user",
                "rank": "Oracle",
                "subrank": "1"
            })),
        );
        let response = app
            .clone()
            .oneshot(create_bot_request)
            .await
            .expect("create bot response");
        assert_eq!(response.status(), StatusCode::OK);

        let ack = request(
            Method::POST,
            "/api/coaching/platform/notifications/ack",
            Some(json!({ "request_ids": ["9001"] })),
        );
        let response = app.oneshot(ack).await.expect("ack response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body["acked"], 1);

        let website_notify: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
            "SELECT notify_discord_at FROM coaching.requests WHERE website_request_id=$1",
        )
        .bind("9001")
        .fetch_one(&pool)
        .await
        .expect("website notify");
        assert!(website_notify.is_some());

        let bot_notify: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
            "SELECT notify_discord_at FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(9001_i32)
        .fetch_one(&pool)
        .await
        .expect("bot notify");
        assert!(bot_notify.is_none());
    }

    #[tokio::test]
    async fn platform_sync_legt_bot_request_kollisionsfrei_an_und_aktualisiert() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let create = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7101,
                "discord_user_id": 810101,
                "discord_username": "sync_bot_user",
                "rank": "Oracle",
                "subrank": "1",
                "hero": "Pocket",
                "status": "analyzed",
                "reserved_until": 1_800_000_000_i64
            })),
        );
        let response = app.clone().oneshot(create).await.expect("sync create");
        assert_eq!(response.status(), StatusCode::OK);

        let update = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7101,
                "discord_user_id": 810101,
                "discord_username": "sync_bot_user_updated",
                "rank": "Phantom",
                "subrank": "4",
                "hero": "Haze",
                "status": "matched",
                "reserved_until": "2027-01-15T10:30:00Z"
            })),
        );
        let response = app.oneshot(update).await.expect("sync update");
        assert_eq!(response.status(), StatusCode::OK);

        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM coaching.requests WHERE bot_request_id=$1")
                .bind(7101_i32)
                .fetch_one(&pool)
                .await
                .expect("request count");
        assert_eq!(count, 1);

        let row = sqlx::query(
            "SELECT request_uid, website_request_id, discord_username, rank, status, reserved_until \
             FROM coaching.requests \
             WHERE bot_request_id=$1",
        )
        .bind(7101_i32)
        .fetch_one(&pool)
        .await
        .expect("request row");
        assert_eq!(rows::required_string(&row, "request_uid"), "bot:7101");
        assert!(rows::string(&row, "website_request_id").is_none());
        assert_eq!(
            rows::required_string(&row, "discord_username"),
            "sync_bot_user_updated"
        );
        assert_eq!(rows::required_string(&row, "rank"), "Phantom");
        assert_eq!(rows::required_string(&row, "status"), "matched");
        assert_eq!(
            rows::i64(&row, "reserved_until"),
            Some(
                Utc.with_ymd_and_hms(2027, 1, 15, 10, 30, 0)
                    .single()
                    .expect("timestamp")
                    .timestamp()
            )
        );
    }

    #[tokio::test]
    async fn platform_sync_verknuepft_website_zeile_mit_neuer_bot_id() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let website = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "id": "sync-union",
                "discord_user_id": 815050,
                "discord_username": "sync_union_website",
                "rank": "Archon",
                "subrank": "3"
            })),
        );
        let response = app.clone().oneshot(website).await.expect("website create");
        assert_eq!(response.status(), StatusCode::OK);

        let sync = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "website_request_id": "sync-union",
                "bot_request_id": 7150,
                "discord_user_id": 815050,
                "discord_username": "sync_union_updated",
                "rank": "Phantom",
                "subrank": "5",
                "status": "matched"
            })),
        );
        let response = app.oneshot(sync).await.expect("union sync");
        assert_eq!(response.status(), StatusCode::OK);

        let request_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM coaching.requests WHERE bot_request_id=$1")
                .bind(7150_i32)
                .fetch_one(&pool)
                .await
                .expect("bot id count");
        assert_eq!(request_count, 1);

        let row = sqlx::query(
            "SELECT request_uid, bot_request_id, discord_username, rank, status \
             FROM coaching.requests WHERE website_request_id=$1",
        )
        .bind("sync-union")
        .fetch_one(&pool)
        .await
        .expect("website request row");
        assert_eq!(rows::required_string(&row, "request_uid"), "sync-union");
        assert_eq!(rows::i64(&row, "bot_request_id"), Some(7150));
        assert_eq!(
            rows::required_string(&row, "discord_username"),
            "sync_union_updated"
        );
        assert_eq!(rows::required_string(&row, "rank"), "Phantom");
        assert_eq!(rows::required_string(&row, "status"), "matched");
    }

    #[tokio::test]
    async fn platform_sync_lehnt_mehrdeutige_request_referenzen_ab() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let website = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "id": "sync-collision",
                "discord_user_id": 815151,
                "discord_username": "sync_collision_website",
                "rank": "Archon",
                "subrank": "3"
            })),
        );
        let response = app.clone().oneshot(website).await.expect("website create");
        assert_eq!(response.status(), StatusCode::OK);

        let bot = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "bot_request_id": 7151,
                "discord_user_id": 825151,
                "discord_username": "sync_collision_bot",
                "rank": "Oracle",
                "subrank": "1"
            })),
        );
        let response = app.clone().oneshot(bot).await.expect("bot create");
        assert_eq!(response.status(), StatusCode::OK);

        let sync = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "website_request_id": "sync-collision",
                "bot_request_id": 7151,
                "discord_user_id": 815151,
                "discord_username": "sync_collision_website",
                "rank": "Phantom",
                "subrank": "5",
                "status": "matched"
            })),
        );
        let response = app.oneshot(sync).await.expect("collision sync");
        assert_eq!(response.status(), StatusCode::CONFLICT);
        let body = to_json(response).await;
        assert_eq!(
            body["detail"],
            "Die Anfrage-IDs gehören zu verschiedenen Anfragen."
        );

        let request_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM coaching.requests \
             WHERE website_request_id=$1 OR bot_request_id=$2",
        )
        .bind("sync-collision")
        .bind(7151_i32)
        .fetch_one(&pool)
        .await
        .expect("request count");
        assert_eq!(request_count, 2);

        let website_bot_id: Option<i32> = sqlx::query_scalar(
            "SELECT bot_request_id FROM coaching.requests WHERE website_request_id=$1",
        )
        .bind("sync-collision")
        .fetch_one(&pool)
        .await
        .expect("website bot id");
        assert!(website_bot_id.is_none());

        let website_status: String =
            sqlx::query_scalar("SELECT status FROM coaching.requests WHERE website_request_id=$1")
                .bind("sync-collision")
                .fetch_one(&pool)
                .await
                .expect("website status");
        assert_eq!(website_status, "pending");

        let bot_username: String = sqlx::query_scalar(
            "SELECT discord_username FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(7151_i32)
        .fetch_one(&pool)
        .await
        .expect("bot username");
        assert_eq!(bot_username, "sync_collision_bot");
    }

    #[tokio::test]
    async fn platform_sync_schuetzt_explizite_request_uid_und_bot_prefixe() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let create_bot = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7301,
                "discord_user_id": 830101,
                "discord_username": "uid_guard_bot",
                "rank": "Oracle",
                "subrank": "1",
                "status": "analyzed"
            })),
        );
        let response = app.clone().oneshot(create_bot).await.expect("bot create");
        assert_eq!(response.status(), StatusCode::OK);

        let explicit_uid_collision = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "website_request_id": "explicit-uid-guard",
                "request_uid": "bot:7301",
                "discord_user_id": 830202,
                "discord_username": "uid_guard_website",
                "rank": "Phantom",
                "subrank": "2",
                "status": "pending"
            })),
        );
        let response = app
            .clone()
            .oneshot(explicit_uid_collision)
            .await
            .expect("explicit uid collision sync");
        assert_eq!(response.status(), StatusCode::CONFLICT);
        let body = to_json(response).await;
        assert_eq!(
            body["detail"],
            "Die Anfrage-IDs gehören zu verschiedenen Anfragen."
        );

        let bot_prefix_sync = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "website_request_id": "bot:7302",
                "discord_user_id": 830303,
                "discord_username": "bad_prefix",
                "rank": "Oracle",
                "subrank": "3"
            })),
        );
        let response = app
            .clone()
            .oneshot(bot_prefix_sync)
            .await
            .expect("bot prefix sync");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_json(response).await;
        assert_eq!(body["detail"], "Die Anfrage-ID ist ungültig.");

        let bot_prefix_create = request(
            Method::POST,
            "/api/coaching/requests",
            Some(json!({
                "id": "bot:public-prefix",
                "discord_user_id": 830404,
                "discord_username": "bad_public_prefix",
                "rank": "Oracle",
                "subrank": "4"
            })),
        );
        let response = app
            .oneshot(bot_prefix_create)
            .await
            .expect("bot prefix public create");
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        let request_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM coaching.requests \
             WHERE bot_request_id=$1 OR website_request_id=$2",
        )
        .bind(7301_i32)
        .bind("explicit-uid-guard")
        .fetch_one(&pool)
        .await
        .expect("request count");
        assert_eq!(request_count, 1);

        let bot_row = sqlx::query(
            "SELECT website_request_id, discord_username \
             FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(7301_i32)
        .fetch_one(&pool)
        .await
        .expect("bot row");
        assert!(rows::string(&bot_row, "website_request_id").is_none());
        assert_eq!(
            rows::required_string(&bot_row, "discord_username"),
            "uid_guard_bot"
        );

        let website_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM coaching.requests WHERE website_request_id=$1",
        )
        .bind("explicit-uid-guard")
        .fetch_one(&pool)
        .await
        .expect("website row count");
        assert_eq!(website_count, 0);
    }

    #[tokio::test]
    async fn website_anfrage_aus_der_sitzung_uebernimmt_keine_bot_felder() {
        let ban_api = spawn_ban_api().await;
        let (_db, state) = test_state_with(
            |cfg| cfg.dashboard_internal_api_base = ban_api,
            std::time::Duration::from_secs(10),
        )
        .await;
        let pool = state.pool.clone();
        let token = state
            .auth
            .create_session_jwt("940202", "session_user", "user", Some("Session User"), None)
            .expect("session jwt");
        let app = router(state);

        let response = app
            .oneshot(authenticated_request(
                Method::POST,
                "/api/coaching/requests",
                &token,
                Some(json!({
                    "id": "chosen-id",
                    "website_request_id": "chosen-website-id",
                    "bot_request_id": i32::MAX,
                    "ai_summary": "chosen summary",
                    "ai_insights": { "chosen": true },
                    "ai_insights_json": { "chosen": true },
                    "rank": "Archon",
                    "subrank": "4",
                    "experience_key": "veteran",
                    "time_keys": ["flexibel"]
                })),
            ))
            .await
            .expect("session request response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        let request_id = body["id"].as_str().expect("request id").to_string();
        assert_ne!(request_id, "chosen-id");
        assert_ne!(request_id, "chosen-website-id");
        assert!(body["ai_summary"].is_null());

        let row = sqlx::query(
            "SELECT request_uid, website_request_id, bot_request_id, ai_summary, \
                    ai_insights_json::text AS ai_insights \
             FROM coaching.requests WHERE discord_user_id=$1",
        )
        .bind(940202_i64)
        .fetch_one(&pool)
        .await
        .expect("request row");
        assert_eq!(rows::required_string(&row, "request_uid"), request_id);
        assert_eq!(
            rows::required_string(&row, "website_request_id"),
            request_id
        );
        assert!(rows::i64(&row, "bot_request_id").is_none());
        assert!(rows::string(&row, "ai_summary").is_none());
        assert!(rows::string(&row, "ai_insights").is_none());
    }

    #[derive(Clone)]
    struct MockBrokerEntry {
        origin_state_id: String,
        browser_token: Option<String>,
        service: String,
        next: Option<String>,
        error: Option<String>,
        consumed: bool,
    }

    async fn spawn_login_broker_api(
        state_ttl_seconds: Option<i64>,
    ) -> (
        String,
        Arc<std::sync::Mutex<std::collections::HashMap<String, MockBrokerEntry>>>,
    ) {
        let store: Arc<std::sync::Mutex<std::collections::HashMap<String, MockBrokerEntry>>> =
            Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let init_store = store.clone();
        let consume_store = store.clone();
        let seq = Arc::new(std::sync::Mutex::new(0_u64));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("broker listener");
        let addr = listener.local_addr().expect("broker addr");
        let app = axum::Router::new()
            .route(
                "/internal/v1/discord/initiate",
                axum::routing::post(move |axum::Json(body): axum::Json<Value>| {
                    let store = init_store.clone();
                    let seq = seq.clone();
                    async move {
                        let id = {
                            let mut guard = seq.lock().expect("seq");
                            *guard += 1;
                            *guard
                        };
                        let state_id = format!("origin-{id}");
                        let result_id = format!("result-{id}");
                        let browser_token = body
                            .get("browser_token")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        let next = body
                            .get("metadata")
                            .and_then(|meta| meta.get("next"))
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        let service = body
                            .get("requesting_service")
                            .and_then(Value::as_str)
                            .unwrap_or("builds")
                            .to_string();
                        store.lock().expect("store").insert(
                            result_id,
                            MockBrokerEntry {
                                origin_state_id: state_id.clone(),
                                browser_token,
                                service,
                                next,
                                error: None,
                                consumed: false,
                            },
                        );
                        let mut result = json!({
                            "authorize_url": format!("https://discord.com/oauth2/authorize?state={state_id}"),
                            "state_id": state_id,
                        });
                        if let Some(ttl) = state_ttl_seconds {
                            result["state_ttl_seconds"] = json!(ttl);
                        }
                        axum::Json(result)
                    }
                }),
            )
            .route(
                "/internal/v1/discord/consume-result",
                axum::routing::post(move |axum::Json(body): axum::Json<Value>| {
                    let store = consume_store.clone();
                    async move {
                        let state_id = body
                            .get("state_id")
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        if state_id == "unbound-broker-reply" {
                            return (
                                StatusCode::OK,
                                axum::Json(json!({
                                    "discord_id": "940301",
                                    "discord_name": "login_user",
                                    "browser_bound": false,
                                })),
                            )
                                .into_response();
                        }
                        let mut guard = store.lock().expect("store");
                        let Some(entry) = guard.get_mut(state_id) else {
                            return (
                                StatusCode::NOT_FOUND,
                                axum::Json(json!({ "error": "state_not_found_or_expired" })),
                            )
                                .into_response();
                        };
                        if entry.consumed {
                            return (
                                StatusCode::CONFLICT,
                                axum::Json(json!({ "error": "state_already_consumed" })),
                            )
                                .into_response();
                        }
                        if let Some(service) =
                            body.get("requesting_service").and_then(Value::as_str)
                        {
                            if service != entry.service {
                                return (
                                    StatusCode::FORBIDDEN,
                                    axum::Json(json!({ "error": "service_mismatch" })),
                                )
                                    .into_response();
                            }
                        }
                        let raw_list = body.get("browser_tokens").and_then(Value::as_array);
                        if raw_list.is_some_and(|list| list.len() > auth::MAX_BROWSER_TOKENS) {
                            return (
                                StatusCode::BAD_REQUEST,
                                axum::Json(json!({ "error": "too_many_browser_tokens" })),
                            )
                                .into_response();
                        }
                        let provided: Vec<&str> = raw_list
                            .map(|list| list.iter().filter_map(Value::as_str).collect())
                            .unwrap_or_default();
                        match entry.browser_token.as_deref() {
                            Some(expected) if !provided.contains(&expected) => {
                                return (
                                    StatusCode::FORBIDDEN,
                                    axum::Json(json!({ "error": "browser_mismatch" })),
                                )
                                    .into_response();
                            }
                            None if !provided.is_empty() => {
                                return (
                                    StatusCode::FORBIDDEN,
                                    axum::Json(json!({ "error": "browser_mismatch" })),
                                )
                                    .into_response();
                            }
                            _ => {}
                        }
                        entry.consumed = true;
                        if let Some(error) = &entry.error {
                            return (
                                StatusCode::BAD_REQUEST,
                                axum::Json(json!({
                                    "error": error,
                                    "origin_state_id": entry.origin_state_id,
                                })),
                            )
                                .into_response();
                        }
                        let mut service_metadata = serde_json::Map::new();
                        if let Some(next) = &entry.next {
                            service_metadata.insert("next".into(), json!(next));
                        }
                        (
                            StatusCode::OK,
                            axum::Json(json!({
                                "discord_id": "940301",
                                "discord_name": "login_user",
                                "origin_state_id": entry.origin_state_id,
                                "service_metadata": service_metadata,
                                "browser_bound": entry.browser_token.is_some(),
                            })),
                        )
                            .into_response()
                    }
                }),
            );
        tokio::spawn(async move {
            axum::serve(listener, app).await.expect("broker server");
        });
        (format!("http://{addr}"), store)
    }

    #[tokio::test]
    async fn discord_login_cookie_lebt_so_lange_wie_der_broker_state() {
        for (broker_ttl, expected) in [(None, 21_600), (Some(600), 600), (Some(43_200), 43_200)] {
            let (broker, _store) = spawn_login_broker_api(broker_ttl).await;
            let (_db, state) = test_state_with(
                |cfg| cfg.dashboard_internal_api_base = broker,
                std::time::Duration::from_secs(10),
            )
            .await;
            let auth_service = state.auth.clone();
            let cookie_name =
                auth::attempt_cookie_name(state.auth.pre_auth_cookie_name(), "origin-1");
            let mut req = Request::builder()
                .method(Method::GET)
                .uri("/api/auth/discord/login")
                .header("Host", "deutsche-deadlock-community.de")
                .body(Body::empty())
                .expect("request");
            req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
                IpAddr::V4(Ipv4Addr::LOCALHOST),
                12345,
            )));
            let response = router(state).oneshot(req).await.expect("login response");
            let cookie = response
                .headers()
                .get_all(axum::http::header::SET_COOKIE)
                .iter()
                .filter_map(|value| value.to_str().ok())
                .find(|value| value.starts_with(&format!("{cookie_name}=")))
                .expect("pre auth cookie")
                .to_string();
            assert!(
                cookie.contains(&format!("Max-Age={expected}")),
                "{broker_ttl:?}: {cookie}"
            );
            let token = cookie
                .split(';')
                .next()
                .and_then(|pair| pair.split_once('='))
                .map(|(_, token)| token.to_string())
                .expect("token");
            let claims = auth_service.decode_jwt(&token).expect("claims");
            assert!(claims.exp >= Utc::now().timestamp() + expected - 60);
            assert_eq!(claims.state_id.as_deref(), Some("origin-1"));
            assert!(claims
                .browser_token
                .as_deref()
                .is_some_and(auth::is_browser_token));
        }
    }

    #[tokio::test]
    async fn platform_sync_haelt_jede_beendete_session_beendet_und_zaehlt_sie_nur_einmal() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        for (number, finished) in (0_i32..).zip(crate::routes::coaching::SESSION_FINISHED_STATUSES)
        {
            let bot_request_id = 7410 + number;
            let old_id = format!("done-{number}");
            sqlx::query(
                "INSERT INTO coaching.sessions \
                 (id, bot_request_id, discord_user_id, status, created_at) \
                 VALUES ($1, $2, 820410, $3, now() - interval '1 hour')",
            )
            .bind(&old_id)
            .bind(bot_request_id)
            .bind(finished)
            .execute(&pool)
            .await
            .expect("finished session");

            let late_id = format!("late-{number}");
            let new_id = format!("new-{number}");
            for (session_status, bot_session_id, sessions) in [
                ("active", None, 1_i64),
                (finished, Some(late_id.as_str()), 1),
                ("active", Some(new_id.as_str()), 2),
            ] {
                let response = app
                    .clone()
                    .oneshot(request(
                        Method::POST,
                        "/api/coaching/platform/sync",
                        Some(json!({
                            "bot_request_id": bot_request_id,
                            "discord_user_id": 820410,
                            "discord_username": "finished_user",
                            "rank": "Archon",
                            "subrank": "2",
                            "status": "matched",
                            "coach_discord_id": 830410,
                            "coach_username": "finished_coach",
                            "session_status": session_status,
                            "bot_session_id": bot_session_id
                        })),
                    ))
                    .await
                    .expect("sync response");
                assert_eq!(response.status(), StatusCode::OK);
                let status: String =
                    sqlx::query_scalar("SELECT status FROM coaching.sessions WHERE id=$1")
                        .bind(&old_id)
                        .fetch_one(&pool)
                        .await
                        .expect("old status");
                assert_eq!(status, finished, "{session_status} {bot_session_id:?}");
                let count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM coaching.sessions WHERE bot_request_id=$1",
                )
                .bind(bot_request_id)
                .fetch_one(&pool)
                .await
                .expect("session count");
                assert_eq!(
                    count, sessions,
                    "{finished} {session_status} {bot_session_id:?}"
                );
            }
        }
    }

    #[tokio::test]
    async fn abschlusszeit_einer_beendeten_session_bleibt_bei_spaeteren_meldungen_stehen() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let send = |uri: String, body: serde_json::Value| {
            let app = app.clone();
            async move {
                let response = app
                    .oneshot(request(Method::POST, &uri, Some(body)))
                    .await
                    .expect("response");
                assert_eq!(response.status(), StatusCode::OK, "{uri}");
            }
        };
        let sync = |status: &str, id: &str, number: i32| {
            json!({
                "bot_request_id": number,
                "discord_user_id": 820420,
                "discord_username": "zeit_user",
                "rank": "Archon",
                "subrank": "2",
                "status": "matched",
                "coach_discord_id": 830420,
                "coach_username": "zeit_coach",
                "session_status": status,
                "bot_session_id": id
            })
        };
        let age_days = |id: String| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, Option<i32>>(
                    "SELECT EXTRACT(DAY FROM now() - completed_at)::int \
                     FROM coaching.sessions WHERE id=$1",
                )
                .bind(id)
                .fetch_one(&pool)
                .await
                .expect("completed_at")
            }
        };

        let mut number = 7430_i32;
        for (stored, stored_age, incoming, expected) in [
            ("completed", Some(40), "survey_completed", Some(40)),
            ("completed", Some(40), "completed", Some(40)),
            ("completed", None, "completed", Some(0)),
            ("completed", Some(40), "aborted", Some(40)),
            ("survey_completed", Some(40), "survey_completed", Some(40)),
            ("survey_completed", None, "survey_completed", Some(0)),
            ("aborted", None, "completed", Some(0)),
            ("active", Some(40), "completed", Some(0)),
            ("active", Some(40), "active", Some(40)),
            ("active", None, "aborted", Some(0)),
            ("active", None, "active", None),
        ] {
            for path in ["sync", "end", "survey"] {
                if path != "sync" && incoming != "completed" {
                    continue;
                }
                number += 1;
                let id = format!("zeit-{number}");
                sqlx::query(
                    "INSERT INTO coaching.sessions \
                     (id, bot_request_id, bot_session_id, coach_id, discord_user_id, status, \
                      completed_at, created_at) \
                     VALUES ($1, $2, $1, 'zeit-coach', 820420, $3, \
                             now() - make_interval(days => $4), now() - interval '50 days')",
                )
                .bind(&id)
                .bind(number)
                .bind(stored)
                .bind(stored_age)
                .execute(&pool)
                .await
                .expect("session");
                match path {
                    "sync" => {
                        send(
                            "/api/coaching/platform/sync".into(),
                            sync(incoming, &id, number),
                        )
                        .await
                    }
                    "end" => send(format!("/api/coaching/sessions/{id}/end"), json!({})).await,
                    _ => {
                        send(
                            "/api/coaching/surveys".into(),
                            json!({"session_id": id, "rating": 5}),
                        )
                        .await
                    }
                }
                assert_eq!(
                    age_days(id).await,
                    expected,
                    "{stored} {stored_age:?} {incoming} {path}"
                );
            }
        }
    }

    #[tokio::test]
    async fn discord_callback_bindet_die_anmeldung_an_den_startenden_browser() {
        let (broker, store) = spawn_login_broker_api(None).await;
        let (_db, state) = test_state_with(
            |cfg| cfg.dashboard_internal_api_base = broker,
            std::time::Duration::from_secs(10),
        )
        .await;
        let pre_auth_prefix = state.auth.pre_auth_cookie_name().to_string();
        let session_prefix = format!("{}=", state.auth.session_cookie_name());
        let auth_helper = state.auth.clone();
        let foreign_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-foreign");
        let foreign = format!(
            "{foreign_name}={}",
            auth_helper
                .create_login_browser_jwt(
                    "origin-foreign",
                    &crate::ids::token_urlsafe(32),
                    "/",
                    600
                )
                .expect("foreign pre auth")
        );
        let app = router(state);
        let send = |method: Method, uri: &str, cookie: Option<&str>| {
            let app = app.clone();
            let uri = uri.to_string();
            let cookie = cookie.map(str::to_string);
            async move {
                let mut builder = Request::builder()
                    .method(method)
                    .uri(&uri)
                    .header("Host", "deutsche-deadlock-community.de")
                    .header("X-Forwarded-Proto", "https");
                if let Some(cookie) = cookie {
                    builder = builder.header("Cookie", cookie);
                }
                let mut req = builder.body(Body::empty()).expect("request");
                req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
                    IpAddr::V4(Ipv4Addr::LOCALHOST),
                    12345,
                )));
                app.oneshot(req).await.expect("response")
            }
        };
        let set_cookies = |response: &axum::response::Response| -> Vec<String> {
            response
                .headers()
                .get_all(axum::http::header::SET_COOKIE)
                .iter()
                .filter_map(|value| value.to_str().ok())
                .map(str::to_string)
                .collect()
        };
        let extract_cookie = |response: &axum::response::Response, name: &str| {
            let prefix = format!("{name}=");
            set_cookies(response)
                .into_iter()
                .find(|value| value.starts_with(&prefix))
                .and_then(|value| value.split(';').next().map(str::to_string))
                .expect("cookie")
        };
        let has_session = |response: &axum::response::Response| {
            set_cookies(response)
                .iter()
                .filter_map(|value| value.strip_prefix(&session_prefix))
                .any(|rest| !rest.starts_with(';'))
        };

        let tab1 = send(
            Method::GET,
            "/api/auth/discord/login?next=%2Fcoaching%2F",
            None,
        )
        .await;
        let tab2 = send(Method::GET, "/api/auth/discord/login?next=%2Fwrapped", None).await;
        assert_eq!(tab1.status(), StatusCode::FOUND);
        assert_eq!(tab2.status(), StatusCode::FOUND);
        let name1 = auth::attempt_cookie_name(&pre_auth_prefix, "origin-1");
        let name2 = auth::attempt_cookie_name(&pre_auth_prefix, "origin-2");
        assert_ne!(name1, name2);
        let cookie1 = extract_cookie(&tab1, &name1);
        let cookie2 = extract_cookie(&tab2, &name2);
        let jar = format!("{cookie1}; {cookie2}");

        for cookie in [None, Some(foreign.as_str())] {
            let denied = send(
                Method::GET,
                "/api/auth/discord/callback?state_id=result-1",
                cookie,
            )
            .await;
            assert_eq!(denied.status(), StatusCode::BAD_REQUEST);
            assert!(!has_session(&denied));
            assert!(set_cookies(&denied).is_empty());
            let html = String::from_utf8(
                axum::body::to_bytes(denied.into_body(), 64 * 1024)
                    .await
                    .expect("body")
                    .to_vec(),
            )
            .expect("utf8");
            assert!(html.contains("Erneut anmelden"), "{html}");
            assert!(html.contains("/api/auth/discord/login?next="), "{html}");
            assert!(!html.contains("Georgia"), "{html}");
            assert!(!html.contains("Sora"), "{html}");
            assert!(
                html.contains("'Manrope','Segoe UI',system-ui,sans-serif"),
                "{html}"
            );
        }

        let finish2 = send(
            Method::GET,
            "/api/auth/discord/callback?state_id=result-2",
            Some(&jar),
        )
        .await;
        assert_eq!(finish2.status(), StatusCode::FOUND);
        assert_eq!(
            finish2
                .headers()
                .get(axum::http::header::LOCATION)
                .and_then(|v| v.to_str().ok()),
            Some("/wrapped")
        );
        assert!(has_session(&finish2));
        let set2 = set_cookies(&finish2);
        assert!(
            set2.iter().any(|v| v.starts_with(&format!("{name2}=;"))
                && v.contains("Max-Age=0")
                && v.contains("Secure")),
            "{set2:?}"
        );
        assert!(
            !set2.iter().any(|v| v.starts_with(&format!("{name1}="))),
            "{set2:?}"
        );

        let finish1 = send(
            Method::GET,
            "/api/auth/discord/callback?state_id=result-1",
            Some(&jar),
        )
        .await;
        assert_eq!(finish1.status(), StatusCode::FOUND);
        assert_eq!(
            finish1
                .headers()
                .get(axum::http::header::LOCATION)
                .and_then(|v| v.to_str().ok()),
            Some("/coaching/")
        );
        assert!(has_session(&finish1));
        let set1 = set_cookies(&finish1);
        assert!(
            set1.iter().any(|v| v.starts_with(&format!("{name1}=;"))
                && v.contains("Max-Age=0")
                && v.contains("Secure")),
            "{set1:?}"
        );
        assert!(
            !set1.iter().any(|v| v.starts_with(&format!("{name2}="))),
            "{set1:?}"
        );

        let cancel_token = crate::ids::token_urlsafe(32);
        let err_token = crate::ids::token_urlsafe(32);
        let cancel_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-cancel");
        let err_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-err");
        let cancel_cookie = format!(
            "{cancel_name}={}",
            auth_helper
                .create_login_browser_jwt("origin-cancel", &cancel_token, "/coaching/?c=1", 600)
                .expect("cancel cookie")
        );
        let err_cookie = format!(
            "{err_name}={}",
            auth_helper
                .create_login_browser_jwt("origin-err", &err_token, "/wrapped?e=1", 600)
                .expect("err cookie")
        );
        let err_jar = format!("{cancel_cookie}; {err_cookie}");

        store.lock().expect("store").insert(
            "cancelled".to_string(),
            MockBrokerEntry {
                origin_state_id: "origin-cancel".to_string(),
                browser_token: Some(cancel_token),
                service: "builds".to_string(),
                next: Some("/coaching/?c=1".to_string()),
                error: Some("access_denied".to_string()),
                consumed: false,
            },
        );
        store.lock().expect("store").insert(
            "oauth-err".to_string(),
            MockBrokerEntry {
                origin_state_id: "origin-err".to_string(),
                browser_token: Some(err_token),
                service: "builds".to_string(),
                next: Some("/wrapped?e=1".to_string()),
                error: Some("token_exchange_failed".to_string()),
                consumed: false,
            },
        );

        for (uri, expected_status, expected_text, expected_clear, kept_name) in [
            (
                "/api/auth/discord/callback",
                StatusCode::BAD_REQUEST,
                "unvollständig",
                None,
                None,
            ),
            (
                "/api/auth/discord/callback?state_id=result-1",
                StatusCode::BAD_REQUEST,
                "abgelaufen",
                None,
                None,
            ),
            (
                "/api/auth/discord/callback?state_id=cancelled",
                StatusCode::BAD_REQUEST,
                "abgebrochen",
                Some(cancel_name.as_str()),
                Some(err_name.as_str()),
            ),
            (
                "/api/auth/discord/callback?state_id=oauth-err",
                StatusCode::BAD_GATEWAY,
                "nicht geklappt",
                Some(err_name.as_str()),
                Some(cancel_name.as_str()),
            ),
            (
                "/api/auth/discord/callback?state_id=unbound-broker-reply",
                StatusCode::BAD_REQUEST,
                "nicht sicher zugeordnet",
                None,
                None,
            ),
        ] {
            let response = send(Method::GET, uri, Some(&err_jar)).await;
            assert_eq!(response.status(), expected_status, "{uri}");
            assert!(!has_session(&response), "{uri}");
            let set = set_cookies(&response);
            if let Some(cleared) = expected_clear {
                assert!(
                    set.iter().any(|v| v.starts_with(&format!("{cleared}=;"))
                        && v.contains("Max-Age=0")
                        && v.contains("Secure")),
                    "{uri}: {set:?}"
                );
            } else {
                assert!(set.is_empty(), "{uri}: {set:?}");
            }
            if let Some(kept) = kept_name {
                assert!(
                    !set.iter().any(|v| v.starts_with(&format!("{kept}="))),
                    "{uri}: {set:?}"
                );
            }
            let html = String::from_utf8(
                axum::body::to_bytes(response.into_body(), 64 * 1024)
                    .await
                    .expect("body")
                    .to_vec(),
            )
            .expect("utf8");
            assert!(html.contains(expected_text), "{uri}: {html}");
            assert!(html.contains("Erneut anmelden"), "{uri}: {html}");
        }

        let too_many_jar: String = (0..=auth::MAX_BROWSER_TOKENS)
            .map(|idx| {
                let state = format!("origin-over-{idx}");
                let cname = auth::attempt_cookie_name(&pre_auth_prefix, &state);
                let jwt = auth_helper
                    .create_login_browser_jwt(&state, &crate::ids::token_urlsafe(32), "/", 600)
                    .expect("jwt");
                format!("{cname}={jwt}")
            })
            .collect::<Vec<_>>()
            .join("; ");
        let over_limit = send(
            Method::GET,
            "/api/auth/discord/callback?state_id=result-1",
            Some(&too_many_jar),
        )
        .await;
        assert_eq!(over_limit.status(), StatusCode::BAD_REQUEST);
        assert!(set_cookies(&over_limit).is_empty());
        let over_html = String::from_utf8(
            axum::body::to_bytes(over_limit.into_body(), 64 * 1024)
                .await
                .expect("body")
                .to_vec(),
        )
        .expect("utf8");
        assert!(
            over_html.contains("Zu viele offene Anmeldeversuche"),
            "{over_html}"
        );

        let logout_resp = send(
            Method::POST,
            "/api/auth/logout",
            Some(&format!("{name1}=v1; {name2}=v2; unrelated_cookie=keep")),
        )
        .await;
        assert_eq!(logout_resp.status(), StatusCode::NO_CONTENT);
        let logout_cookies = set_cookies(&logout_resp);
        for cleared in [
            auth_helper.session_cookie_name(),
            &pre_auth_prefix,
            &name1,
            &name2,
        ] {
            assert!(
                logout_cookies
                    .iter()
                    .any(|v| v.starts_with(&format!("{cleared}=;"))
                        && v.contains("Max-Age=0")
                        && v.contains("HttpOnly")
                        && v.contains("SameSite=Lax")
                        && v.contains("Secure")),
                "{cleared}: {logout_cookies:?}"
            );
        }
        assert!(!logout_cookies
            .iter()
            .any(|v| v.starts_with("unrelated_cookie=")));
    }

    #[tokio::test]
    async fn ziel_und_meilenstein_abschlusszeit_bleibt_erhalten() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let coachee_id = "coachee-completion-time";

        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, rank, created_at, updated_at) \
             VALUES ($1, 930410, 'goal_time_user', 'Goal Time', 'Oracle', now(), now())",
        )
        .bind(coachee_id)
        .execute(&pool)
        .await
        .expect("seed coachee");

        let patch = |uri: String, body: Value| {
            let app = app.clone();
            async move {
                let response = app
                    .oneshot(admin_request(Method::PATCH, &uri, Some(body)))
                    .await
                    .expect("patch response");
                assert_eq!(response.status(), StatusCode::OK, "{uri}");
            }
        };
        let goal_age_days = |id: &str| {
            let pool = pool.clone();
            let id = id.to_string();
            async move {
                sqlx::query_scalar::<_, Option<i32>>(
                    "SELECT EXTRACT(DAY FROM now() - completed_at)::int \
                     FROM coaching.goals WHERE id=$1",
                )
                .bind(id)
                .fetch_one(&pool)
                .await
                .expect("goal completed_at")
            }
        };
        let milestone_age_days = |id: &str| {
            let pool = pool.clone();
            let id = id.to_string();
            async move {
                sqlx::query_scalar::<_, Option<i32>>(
                    "SELECT EXTRACT(DAY FROM now() - achieved_at)::int \
                     FROM coaching.milestones WHERE id=$1",
                )
                .bind(id)
                .fetch_one(&pool)
                .await
                .expect("milestone achieved_at")
            }
        };

        sqlx::query(
            "INSERT INTO coaching.goals \
             (id, coachee_id, title, status, completed_at, created_at, updated_at) \
             VALUES ('goal-done-40', $1, 'Alt', 'done', now() - interval '40 days', \
                     now() - interval '50 days', now() - interval '40 days')",
        )
        .bind(coachee_id)
        .execute(&pool)
        .await
        .expect("seed done goal");

        patch(
            "/api/coaching/platform/goals/goal-done-40".into(),
            json!({ "title": "Neuer Titel" }),
        )
        .await;
        assert_eq!(goal_age_days("goal-done-40").await, Some(40));

        patch(
            "/api/coaching/platform/goals/goal-done-40".into(),
            json!({ "status": "done" }),
        )
        .await;
        assert_eq!(goal_age_days("goal-done-40").await, Some(40));

        patch(
            "/api/coaching/platform/goals/goal-done-40".into(),
            json!({ "status": "open" }),
        )
        .await;
        assert_eq!(goal_age_days("goal-done-40").await, None);

        patch(
            "/api/coaching/platform/goals/goal-done-40".into(),
            json!({ "status": "done" }),
        )
        .await;
        assert_eq!(goal_age_days("goal-done-40").await, Some(0));

        sqlx::query(
            "INSERT INTO coaching.goals \
             (id, coachee_id, title, status, completed_at, created_at, updated_at) \
             VALUES ('goal-done-null', $1, 'Ohne Zeit', 'done', NULL, \
                     now() - interval '10 days', now() - interval '10 days')",
        )
        .bind(coachee_id)
        .execute(&pool)
        .await
        .expect("seed done null goal");

        patch(
            "/api/coaching/platform/goals/goal-done-null".into(),
            json!({ "status": "done" }),
        )
        .await;
        assert_eq!(goal_age_days("goal-done-null").await, Some(0));

        sqlx::query(
            "INSERT INTO coaching.milestones \
             (id, goal_id, title, achieved, achieved_at, created_at) \
             VALUES ('ms-done-40', 'goal-done-40', 'Schritt 1', true, \
                     now() - interval '40 days', now() - interval '50 days')",
        )
        .execute(&pool)
        .await
        .expect("seed achieved milestone");

        patch(
            "/api/coaching/platform/milestones/ms-done-40".into(),
            json!({ "title": "Schritt 1 neu" }),
        )
        .await;
        assert_eq!(milestone_age_days("ms-done-40").await, Some(40));

        patch(
            "/api/coaching/platform/milestones/ms-done-40".into(),
            json!({ "achieved": true }),
        )
        .await;
        assert_eq!(milestone_age_days("ms-done-40").await, Some(40));

        patch(
            "/api/coaching/platform/milestones/ms-done-40".into(),
            json!({ "achieved": false }),
        )
        .await;
        assert_eq!(milestone_age_days("ms-done-40").await, None);

        patch(
            "/api/coaching/platform/milestones/ms-done-40".into(),
            json!({ "achieved": true }),
        )
        .await;
        assert_eq!(milestone_age_days("ms-done-40").await, Some(0));

        sqlx::query(
            "INSERT INTO coaching.milestones \
             (id, goal_id, title, achieved, achieved_at, created_at) \
             VALUES ('ms-done-null', 'goal-done-40', 'Ohne Zeit', true, \
                     NULL, now() - interval '10 days')",
        )
        .execute(&pool)
        .await
        .expect("seed achieved null milestone");

        patch(
            "/api/coaching/platform/milestones/ms-done-null".into(),
            json!({ "achieved": true }),
        )
        .await;
        assert_eq!(milestone_age_days("ms-done-null").await, Some(0));
    }

    #[tokio::test]
    async fn discord_callback_fehlerseiten_behalten_startseite() {
        let (broker, store) = spawn_login_broker_api(None).await;
        let (_db, state) = test_state_with(
            |cfg| cfg.dashboard_internal_api_base = broker,
            std::time::Duration::from_secs(10),
        )
        .await;
        let pre_auth_prefix = state.auth.pre_auth_cookie_name().to_string();
        let auth_helper = state.auth.clone();
        let app = router(state);
        let send = |app: axum::Router, uri: &str, cookie: Option<&str>| {
            let uri = uri.to_string();
            let cookie = cookie.map(str::to_string);
            async move {
                let mut builder = Request::builder()
                    .method(Method::GET)
                    .uri(&uri)
                    .header("Host", "deutsche-deadlock-community.de")
                    .header("X-Forwarded-Proto", "https");
                if let Some(cookie) = cookie {
                    builder = builder.header("Cookie", cookie);
                }
                let mut req = builder.body(Body::empty()).expect("request");
                req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
                    IpAddr::V4(Ipv4Addr::LOCALHOST),
                    12345,
                )));
                app.oneshot(req).await.expect("response")
            }
        };

        let start = send(app.clone(), "/api/auth/discord/login?next=%2Fwrapped", None).await;
        assert_eq!(start.status(), StatusCode::FOUND);
        let cookie_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-1");
        let wrapped_cookie = start
            .headers()
            .get_all(axum::http::header::SET_COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .find(|v| v.starts_with(&format!("{cookie_name}=")))
            .and_then(|v| v.split(';').next())
            .expect("wrapped cookie")
            .to_string();

        store.lock().expect("store").insert(
            "foreign-result".to_string(),
            MockBrokerEntry {
                origin_state_id: "origin-other".to_string(),
                browser_token: Some(crate::ids::token_urlsafe(32)),
                service: "builds".to_string(),
                next: Some("/coaching/".to_string()),
                error: None,
                consumed: false,
            },
        );

        let too_many_jar = {
            let mut entries: Vec<String> = (0..auth::MAX_BROWSER_TOKENS)
                .map(|idx| {
                    let state_id = format!("origin-fill-{idx}");
                    let cname = auth::attempt_cookie_name(&pre_auth_prefix, &state_id);
                    let jwt = auth_helper
                        .create_login_browser_jwt(
                            &state_id,
                            &crate::ids::token_urlsafe(32),
                            "/coaching/",
                            600,
                        )
                        .expect("jwt");
                    format!("{cname}={jwt}")
                })
                .collect();
            let newest_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-newest-wrapped");
            let newest_jwt = auth_helper
                .create_login_browser_jwt(
                    "origin-newest-wrapped",
                    &crate::ids::token_urlsafe(32),
                    "/wrapped",
                    600,
                )
                .expect("newest wrapped jwt");
            entries.push(format!("{newest_name}={newest_jwt}"));
            entries.join("; ")
        };

        for (uri, cookie, expected_status, expected_retry, expected_back) in [
            (
                "/api/auth/discord/callback?state_id=foreign-result",
                Some(wrapped_cookie.as_str()),
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fwrapped\"",
                "href=\"/wrapped\"",
            ),
            (
                "/api/auth/discord/callback?state_id=expired-result",
                Some(wrapped_cookie.as_str()),
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fwrapped\"",
                "href=\"/wrapped\"",
            ),
            (
                "/api/auth/discord/callback",
                Some(wrapped_cookie.as_str()),
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fwrapped\"",
                "href=\"/wrapped\"",
            ),
            (
                "/api/auth/discord/callback?state_id=unbound-broker-reply",
                Some(wrapped_cookie.as_str()),
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fwrapped\"",
                "href=\"/wrapped\"",
            ),
            (
                "/api/auth/discord/callback?state_id=result-1",
                Some(too_many_jar.as_str()),
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fwrapped\"",
                "href=\"/wrapped\"",
            ),
            (
                "/api/auth/discord/callback?state_id=result-1",
                None,
                StatusCode::BAD_REQUEST,
                "href=\"/api/auth/discord/login?next=%2Fcoaching%2F\"",
                "href=\"/coaching/\"",
            ),
        ] {
            let response = send(app.clone(), uri, cookie).await;
            assert_eq!(response.status(), expected_status, "{uri}");
            let html = String::from_utf8(
                to_bytes(response.into_body(), 64 * 1024)
                    .await
                    .expect("body")
                    .to_vec(),
            )
            .expect("utf8");
            assert!(html.contains(expected_retry), "{uri}: {html}");
            assert!(html.contains(expected_back), "{uri}: {html}");
        }

        let closed_listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("closed listener");
        let closed_addr = closed_listener.local_addr().expect("closed addr");
        drop(closed_listener);
        let (_db_down, down_state) = test_state_with(
            |cfg| cfg.dashboard_internal_api_base = format!("http://{closed_addr}"),
            std::time::Duration::from_secs(2),
        )
        .await;
        let down_app = router(down_state);
        let down_response = send(
            down_app,
            "/api/auth/discord/callback?state_id=result-1",
            Some(wrapped_cookie.as_str()),
        )
        .await;
        assert_eq!(down_response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let down_html = String::from_utf8(
            to_bytes(down_response.into_body(), 64 * 1024)
                .await
                .expect("body")
                .to_vec(),
        )
        .expect("utf8");
        assert!(
            down_html.contains("href=\"/api/auth/discord/login?next=%2Fwrapped\""),
            "{down_html}"
        );
        assert!(down_html.contains("href=\"/wrapped\""), "{down_html}");
    }

    #[tokio::test]
    async fn discord_login_begrenzt_offene_anmelde_cookies_auf_zehn() {
        let (broker, _store) = spawn_login_broker_api(None).await;
        let (_db, state) = test_state_with(
            |cfg| cfg.dashboard_internal_api_base = broker,
            std::time::Duration::from_secs(10),
        )
        .await;
        let pre_auth_prefix = state.auth.pre_auth_cookie_name().to_string();
        let cfg_clone = state.cfg.clone();
        let app = router(state);
        let send_login = |cookie: Option<&str>| {
            let app = app.clone();
            let cookie = cookie.map(str::to_string);
            async move {
                let mut builder = Request::builder()
                    .method(Method::GET)
                    .uri("/api/auth/discord/login?next=%2Fwrapped")
                    .header("Host", "deutsche-deadlock-community.de")
                    .header("X-Forwarded-Proto", "https");
                if let Some(cookie) = cookie {
                    builder = builder.header("Cookie", cookie);
                }
                let mut req = builder.body(Body::empty()).expect("request");
                req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
                    IpAddr::V4(Ipv4Addr::LOCALHOST),
                    12345,
                )));
                app.oneshot(req).await.expect("login response")
            }
        };
        let set_cookies = |response: &axum::response::Response| -> Vec<String> {
            response
                .headers()
                .get_all(axum::http::header::SET_COOKIE)
                .iter()
                .filter_map(|v| v.to_str().ok())
                .map(str::to_string)
                .collect()
        };

        let mut jar: Vec<(String, String)> = Vec::new();
        for idx in 1..=10 {
            let cookie_header = (!jar.is_empty()).then(|| {
                jar.iter()
                    .map(|(name, val)| format!("{name}={val}"))
                    .collect::<Vec<_>>()
                    .join("; ")
            });
            let response = send_login(cookie_header.as_deref()).await;
            assert_eq!(response.status(), StatusCode::FOUND);
            let headers = set_cookies(&response);
            assert!(
                !headers.iter().any(|v| v.contains("Max-Age=0")),
                "start {idx} should not clear: {headers:?}"
            );
            let expected_name =
                auth::attempt_cookie_name(&pre_auth_prefix, &format!("origin-{idx}"));
            let pair = headers
                .iter()
                .find(|v| v.starts_with(&format!("{expected_name}=")))
                .and_then(|v| v.split(';').next())
                .and_then(|v| v.split_once('='))
                .expect("new attempt cookie");
            jar.push((pair.0.to_string(), pair.1.to_string()));
        }

        let jar_header = jar
            .iter()
            .map(|(name, val)| format!("{name}={val}"))
            .collect::<Vec<_>>()
            .join("; ");
        let eleventh = send_login(Some(&jar_header)).await;
        assert_eq!(eleventh.status(), StatusCode::FOUND);
        let eleventh_cookies = set_cookies(&eleventh);
        let oldest_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-1");
        let newest_name = auth::attempt_cookie_name(&pre_auth_prefix, "origin-11");
        assert!(
            eleventh_cookies.iter().any(|v| {
                v.starts_with(&format!("{oldest_name}=;"))
                    && v.contains("Max-Age=0")
                    && v.contains("Secure")
            }),
            "{eleventh_cookies:?}"
        );
        for kept_idx in 2..=10 {
            let kept = auth::attempt_cookie_name(&pre_auth_prefix, &format!("origin-{kept_idx}"));
            assert!(
                !eleventh_cookies
                    .iter()
                    .any(|v| v.starts_with(&format!("{kept}="))),
                "kept {kept}: {eleventh_cookies:?}"
            );
        }
        assert!(
            eleventh_cookies
                .iter()
                .any(|v| v.starts_with(&format!("{newest_name}=")) && !v.contains("Max-Age=0")),
            "{eleventh_cookies:?}"
        );

        let broken_name = format!("{pre_auth_prefix}_0123456789abcdef");
        let mut with_broken: Vec<String> = jar[1..]
            .iter()
            .map(|(name, val)| format!("{name}={val}"))
            .collect();
        with_broken.push(format!("{broken_name}=not-a-jwt"));
        let broken_resp = send_login(Some(&with_broken.join("; "))).await;
        assert_eq!(broken_resp.status(), StatusCode::FOUND);
        let broken_cookies = set_cookies(&broken_resp);
        assert!(
            broken_cookies
                .iter()
                .any(|v| v.starts_with(&format!("{broken_name}=;")) && v.contains("Max-Age=0")),
            "{broken_cookies:?}"
        );
        for kept_idx in 2..=10 {
            let kept = auth::attempt_cookie_name(&pre_auth_prefix, &format!("origin-{kept_idx}"));
            assert!(
                !broken_cookies
                    .iter()
                    .any(|v| v.starts_with(&format!("{kept}="))),
                "kept {kept}: {broken_cookies:?}"
            );
        }

        let old_state = "origin-old-iat";
        let old_name = auth::attempt_cookie_name(&pre_auth_prefix, old_state);
        let now = Utc::now().timestamp();
        let old_jwt = jsonwebtoken::encode(
            &jsonwebtoken::Header::new(jsonwebtoken::Algorithm::HS256),
            &auth::Claims {
                sub: None,
                username: None,
                display_name: None,
                avatar_url: None,
                role: None,
                iss: Some(cfg_clone.session_issuer.clone()),
                aud: Some(Value::String(cfg_clone.session_audience.clone())),
                iat: now - 300,
                exp: now + 3600,
                kind: Some("pre_auth".to_string()),
                state_id: Some(old_state.to_string()),
                browser_token: Some(crate::ids::token_urlsafe(32)),
                next: Some("/wrapped".to_string()),
            },
            &jsonwebtoken::EncodingKey::from_secret(
                cfg_clone
                    .auth_session_secret
                    .as_deref()
                    .expect("secret")
                    .as_bytes(),
            ),
        )
        .expect("old jwt");
        let mut with_old_last: Vec<String> = jar[1..]
            .iter()
            .map(|(name, val)| format!("{name}={val}"))
            .collect();
        with_old_last.push(format!("{old_name}={old_jwt}"));
        let old_resp = send_login(Some(&with_old_last.join("; "))).await;
        assert_eq!(old_resp.status(), StatusCode::FOUND);
        let old_cookies = set_cookies(&old_resp);
        assert!(
            old_cookies
                .iter()
                .any(|v| v.starts_with(&format!("{old_name}=;")) && v.contains("Max-Age=0")),
            "{old_cookies:?}"
        );
        for kept_idx in 2..=10 {
            let kept = auth::attempt_cookie_name(&pre_auth_prefix, &format!("origin-{kept_idx}"));
            assert!(
                !old_cookies
                    .iter()
                    .any(|v| v.starts_with(&format!("{kept}="))),
                "kept {kept}: {old_cookies:?}"
            );
        }
    }

    #[tokio::test]
    async fn platform_sync_belebt_bei_neuer_uebernahme_keine_beendete_session() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let sync = |coach: i64, session_status: &str, bot_session_id: Option<&str>| {
            request(
                Method::POST,
                "/api/coaching/platform/sync",
                Some(json!({
                    "bot_request_id": 7401,
                    "website_request_id": "web-reclaim",
                    "discord_user_id": 820401,
                    "discord_username": "reclaim_user",
                    "rank": "Archon",
                    "subrank": "2",
                    "status": "matched",
                    "coach_discord_id": coach,
                    "coach_username": format!("coach_{coach}"),
                    "session_status": session_status,
                    "bot_session_id": bot_session_id
                })),
            )
        };
        let send = |req: Request<Body>| {
            let app = app.clone();
            async move {
                let response = app.oneshot(req).await.expect("sync response");
                assert_eq!(response.status(), StatusCode::OK);
            }
        };
        let claim = |id: &'static str, age_minutes: i32| {
            let pool = pool.clone();
            async move {
                sqlx::query(
                    "INSERT INTO coaching.sessions \
                     (id, bot_request_id, discord_user_id, status, created_at) \
                     VALUES ($1, 7401, 820401, 'active', now() - make_interval(mins => $2))",
                )
                .bind(id)
                .bind(age_minutes)
                .execute(&pool)
                .await
                .expect("bot claim");
            }
        };
        let close = |id: &'static str, status: &'static str| {
            let pool = pool.clone();
            async move {
                sqlx::query("UPDATE coaching.sessions SET status=$2 WHERE id=$1")
                    .bind(id)
                    .bind(status)
                    .execute(&pool)
                    .await
                    .expect("bot close");
            }
        };
        let session = |id: &'static str| {
            let pool = pool.clone();
            async move {
                let row = sqlx::query("SELECT status, coach_id FROM coaching.sessions WHERE id=$1")
                    .bind(id)
                    .fetch_one(&pool)
                    .await
                    .expect("session row");
                (
                    rows::required_string(&row, "status"),
                    rows::string(&row, "coach_id"),
                )
            }
        };

        claim("claim-a", 60).await;
        send(sync(830401, "active", None)).await;
        let first = session("claim-a").await;
        close("claim-a", "aborted").await;

        claim("claim-b", 1).await;
        send(sync(830402, "active", None)).await;
        assert_eq!(
            session("claim-a").await,
            ("aborted".to_string(), first.1.clone())
        );
        let second = session("claim-b").await;
        assert_eq!(second.0, "active");
        assert!(second.1.is_some());
        assert_ne!(second.1, first.1);

        close("claim-b", "completed").await;
        send(sync(830402, "completed", Some("claim-b"))).await;
        send(sync(830402, "active", None)).await;
        assert_eq!(
            session("claim-a").await,
            ("aborted".to_string(), first.1.clone())
        );
        assert_eq!(session("claim-b").await.0, "completed");

        let session_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM coaching.sessions WHERE bot_request_id=7401")
                .fetch_one(&pool)
                .await
                .expect("session count");
        assert_eq!(session_count, 2);
    }

    #[tokio::test]
    async fn platform_sync_erstellt_session_mit_epoch_und_rfc3339_reserved_until() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let create = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7201,
                "discord_user_id": 820101,
                "discord_username": "session_sync_user",
                "rank": "Archon",
                "subrank": "2",
                "status": "matched",
                "reserved_until": 1_800_100_000_i64,
                "coach_discord_id": 830101,
                "coach_username": "session_coach",
                "session_status": "active",
                "bot_session_id": "bot-session-7201"
            })),
        );
        let response = app.clone().oneshot(create).await.expect("session create");
        assert_eq!(response.status(), StatusCode::OK);

        let epoch_reserved: Option<chrono::DateTime<Utc>> = sqlx::query_scalar(
            "SELECT reserved_until FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(7201_i32)
        .fetch_one(&pool)
        .await
        .expect("epoch reserved");
        assert_eq!(epoch_reserved.map(|dt| dt.timestamp()), Some(1_800_100_000));

        let update = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7201,
                "discord_user_id": 820101,
                "discord_username": "session_sync_user",
                "rank": "Archon",
                "subrank": "2",
                "status": "matched",
                "reserved_until": "2027-02-01T12:00:00Z",
                "coach_discord_id": 830101,
                "coach_username": "session_coach",
                "session_status": "completed",
                "bot_session_id": "bot-session-7201"
            })),
        );
        let response = app.oneshot(update).await.expect("session update");
        assert_eq!(response.status(), StatusCode::OK);

        let session_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM coaching.sessions WHERE bot_request_id=$1")
                .bind(7201_i32)
                .fetch_one(&pool)
                .await
                .expect("session count");
        assert_eq!(session_count, 1);

        let session = sqlx::query(
            "SELECT request_uid, bot_request_id, website_request_id, bot_session_id, status, completed_at \
             FROM coaching.sessions \
             WHERE bot_request_id=$1",
        )
        .bind(7201_i32)
        .fetch_one(&pool)
        .await
        .expect("session row");
        assert_eq!(rows::required_string(&session, "request_uid"), "bot:7201");
        assert_eq!(rows::i64(&session, "bot_request_id"), Some(7201));
        assert!(rows::string(&session, "website_request_id").is_none());
        assert_eq!(
            rows::required_string(&session, "bot_session_id"),
            "bot-session-7201"
        );
        assert_eq!(rows::required_string(&session, "status"), "completed");
        assert!(rows::string(&session, "completed_at").is_some());

        let rfc3339_reserved: Option<chrono::DateTime<Utc>> = sqlx::query_scalar(
            "SELECT reserved_until FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(7201_i32)
        .fetch_one(&pool)
        .await
        .expect("rfc3339 reserved");
        assert_eq!(
            rfc3339_reserved.map(|dt| dt.timestamp()),
            Some(
                Utc.with_ymd_and_hms(2027, 2, 1, 12, 0, 0)
                    .single()
                    .expect("timestamp")
                    .timestamp()
            )
        );
    }

    #[tokio::test]
    async fn platform_goals_milestones_notes_appointments_smoke_postgres() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let coachee_id = "coachee-platform-smoke";

        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, rank, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, $5, now(), now())",
        )
        .bind(coachee_id)
        .bind(930101_i64)
        .bind("platform_smoke_user")
        .bind("Platform Smoke")
        .bind("Oracle")
        .execute(&pool)
        .await
        .expect("seed coachee");
        sqlx::query(
            "INSERT INTO coaching.sessions (id, discord_user_id, status, created_at) \
             VALUES ('platform-smoke-s1', 930101, 'completed', now())",
        )
        .execute(&pool)
        .await
        .expect("seed session");

        let goal = admin_request(
            Method::POST,
            &format!("/api/coaching/platform/coachees/{coachee_id}/goals"),
            Some(json!({
                "title": "Wave management",
                "description": "Review first 10 minutes",
                "target_date": "2027-03-01"
            })),
        );
        let response = app.clone().oneshot(goal).await.expect("goal response");
        assert_eq!(response.status(), StatusCode::OK);
        let goal_id = to_json(response).await["id"]
            .as_str()
            .expect("goal id")
            .to_string();

        let milestone = admin_request(
            Method::POST,
            &format!("/api/coaching/platform/goals/{goal_id}/milestones"),
            Some(json!({ "title": "Replay reviewed", "description": "Clip key deaths" })),
        );
        let response = app
            .clone()
            .oneshot(milestone)
            .await
            .expect("milestone response");
        assert_eq!(response.status(), StatusCode::OK);

        let note = admin_request(
            Method::POST,
            &format!("/api/coaching/platform/coachees/{coachee_id}/notes"),
            Some(json!({
                "content": "Shared homework",
                "visibility": "shared_with_user",
                "session_id": "platform-smoke-s1"
            })),
        );
        let response = app.clone().oneshot(note).await.expect("note response");
        assert_eq!(response.status(), StatusCode::OK);

        let appointment = admin_request(
            Method::POST,
            "/api/coaching/platform/appointments",
            Some(json!({
                "coachee_id": coachee_id,
                "scheduled_at": "2027-03-02T18:00:00Z",
                "duration_minutes": 75,
                "title": "Follow-up",
                "note": "Bring replay code"
            })),
        );
        let response = app
            .clone()
            .oneshot(appointment)
            .await
            .expect("appointment response");
        assert_eq!(response.status(), StatusCode::OK);

        let coachee = admin_request(
            Method::GET,
            &format!("/api/coaching/platform/coachees/{coachee_id}"),
            None,
        );
        let response = app.oneshot(coachee).await.expect("coachee response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body["goals"].as_array().expect("goals").len(), 1);
        assert_eq!(body["notes"].as_array().expect("notes").len(), 1);
        assert_eq!(
            body["appointments"].as_array().expect("appointments").len(),
            1
        );
    }

    #[tokio::test]
    async fn appointment_notification_due_ack_roundtrip_postgres() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let coach_id = "appt-notify-coach";
        let coachee_id = "appt-notify-coachee";
        let appointment_id = "appt-notify-t8";
        let scheduled_at = Utc
            .with_ymd_and_hms(2027, 4, 1, 18, 30, 0)
            .single()
            .expect("scheduled timestamp");

        sqlx::query(
            "INSERT INTO coaching.coaches \
             (id, discord_user_id, discord_username, display_name, status, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, 'active', now(), now())",
        )
        .bind(coach_id)
        .bind(940301_i64)
        .bind("appt_notify_coach")
        .bind("Appt Coach")
        .execute(&pool)
        .await
        .expect("seed coach");
        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, now(), now())",
        )
        .bind(coachee_id)
        .bind(940302_i64)
        .bind("appt_notify_user")
        .bind("Appt User")
        .execute(&pool)
        .await
        .expect("seed coachee");
        sqlx::query(
            "INSERT INTO coaching.appointments \
             (id, coach_id, coachee_id, scheduled_at, duration_minutes, title, status, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, 60, $5, 'scheduled', now(), now())",
        )
        .bind(appointment_id)
        .bind(coach_id)
        .bind(coachee_id)
        .bind(scheduled_at)
        .bind("T8 Appointment")
        .execute(&pool)
        .await
        .expect("seed appointment");

        let due = request(
            Method::GET,
            "/api/coaching/platform/notifications/due",
            None,
        );
        let response = app.clone().oneshot(due).await.expect("due response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        let notification = body["notifications"]
            .as_array()
            .expect("notifications")
            .iter()
            .find(|item| item["type"] == "created" && item["appointment_id"] == appointment_id)
            .expect("created notification");
        assert_eq!(notification["discord_user_id"], 940302);
        let expected_scheduled_at = scheduled_at.to_rfc3339();
        assert_eq!(
            notification["scheduled_at"].as_str(),
            Some(expected_scheduled_at.as_str())
        );

        let ack = request(
            Method::POST,
            "/api/coaching/platform/notifications/ack",
            Some(json!({ "items": [{ "type": "created", "appointment_id": appointment_id }] })),
        );
        let response = app.oneshot(ack).await.expect("ack response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body["acked"], 1);

        let notify_created_at: Option<chrono::DateTime<Utc>> =
            sqlx::query_scalar("SELECT notify_created_at FROM coaching.appointments WHERE id=$1")
                .bind(appointment_id)
                .fetch_one(&pool)
                .await
                .expect("notify created at");
        assert!(notify_created_at.is_some());
    }

    #[tokio::test]
    async fn boolean_felder_roundtrippen_postgres_typkonform() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);

        let tierlist = admin_request(
            Method::POST,
            "/api/tierlists",
            Some(json!({
                "name": "Public T8",
                "is_public": true,
                "tiers": {"S": ["hero-a"]}
            })),
        );
        let response = app
            .clone()
            .oneshot(tierlist)
            .await
            .expect("tierlist response");
        assert_eq!(response.status(), StatusCode::OK);
        let tierlist_body = to_json(response).await;
        let tierlist_id = tierlist_body["id"]
            .as_str()
            .expect("tierlist id")
            .to_string();
        assert_eq!(tierlist_body["is_public"], true);

        let coach_id = "bool-coach-t8";
        let session_id = "bool-session-t8";
        sqlx::query(
            "INSERT INTO coaching.coaches \
             (id, discord_user_id, discord_username, display_name, status, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, 'active', now(), now())",
        )
        .bind(coach_id)
        .bind(940401_i64)
        .bind("bool_coach")
        .bind("Bool Coach")
        .execute(&pool)
        .await
        .expect("seed bool coach");
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, coach_id, discord_user_id, discord_username, status, created_at) \
             VALUES ($1, $2, $3, $4, 'active', now())",
        )
        .bind(session_id)
        .bind(coach_id)
        .bind(940402_i64)
        .bind("bool_user")
        .execute(&pool)
        .await
        .expect("seed bool session");

        let survey = request(
            Method::POST,
            "/api/coaching/surveys",
            Some(json!({
                "session_id": session_id,
                "rating": 5,
                "feedback_text": "gut",
                "would_recommend": true
            })),
        );
        let response = app.clone().oneshot(survey).await.expect("survey response");
        assert_eq!(response.status(), StatusCode::OK);

        let coachee_id = "bool-coachee-t8";
        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, now(), now())",
        )
        .bind(coachee_id)
        .bind(940403_i64)
        .bind("bool_coachee")
        .bind("Bool Coachee")
        .execute(&pool)
        .await
        .expect("seed bool coachee");
        let goal = admin_request(
            Method::POST,
            &format!("/api/coaching/platform/coachees/{coachee_id}/goals"),
            Some(json!({ "title": "Bool Goal" })),
        );
        let response = app.clone().oneshot(goal).await.expect("goal response");
        assert_eq!(response.status(), StatusCode::OK);
        let goal_id = to_json(response).await["id"]
            .as_str()
            .expect("goal id")
            .to_string();
        let milestone = admin_request(
            Method::POST,
            &format!("/api/coaching/platform/goals/{goal_id}/milestones"),
            Some(json!({ "title": "Bool Milestone" })),
        );
        let response = app
            .clone()
            .oneshot(milestone)
            .await
            .expect("milestone response");
        assert_eq!(response.status(), StatusCode::OK);
        let milestone_id = to_json(response).await["id"]
            .as_str()
            .expect("milestone id")
            .to_string();
        let update = admin_request(
            Method::PATCH,
            &format!("/api/coaching/platform/milestones/{milestone_id}"),
            Some(json!({ "achieved": true })),
        );
        let response = app.oneshot(update).await.expect("milestone update");
        assert_eq!(response.status(), StatusCode::OK);

        let is_public: bool =
            sqlx::query_scalar("SELECT is_public FROM tierlist.meta_tier_lists WHERE id=$1")
                .bind(&tierlist_id)
                .fetch_one(&pool)
                .await
                .expect("is_public");
        let would_recommend: bool =
            sqlx::query_scalar("SELECT would_recommend FROM coaching.surveys WHERE session_id=$1")
                .bind(session_id)
                .fetch_one(&pool)
                .await
                .expect("would recommend");
        let achieved: bool =
            sqlx::query_scalar("SELECT achieved FROM coaching.milestones WHERE id=$1")
                .bind(&milestone_id)
                .fetch_one(&pool)
                .await
                .expect("achieved");
        assert!(is_public);
        assert!(would_recommend);
        assert!(achieved);
    }

    #[tokio::test]
    async fn reserved_until_und_scheduled_at_sind_echte_zeittypen() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        let scheduled_at = "2027-05-01T16:45:00Z";

        let sync = request(
            Method::POST,
            "/api/coaching/platform/sync",
            Some(json!({
                "bot_request_id": 7501,
                "discord_user_id": 950501,
                "discord_username": "time_type_user",
                "rank": "Oracle",
                "subrank": "2",
                "reserved_until": "2027-05-01T15:00:00Z"
            })),
        );
        let response = app.clone().oneshot(sync).await.expect("sync response");
        assert_eq!(response.status(), StatusCode::OK);

        let coachee_id = "time-type-coachee";
        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, now(), now()) \
             ON CONFLICT (discord_user_id) DO UPDATE SET id=EXCLUDED.id, updated_at=now()",
        )
        .bind(coachee_id)
        .bind(950501_i64)
        .bind("time_type_user")
        .bind("Time Type User")
        .execute(&pool)
        .await
        .expect("seed time coachee");
        let appointment = admin_request(
            Method::POST,
            "/api/coaching/platform/appointments",
            Some(json!({
                "coachee_id": coachee_id,
                "scheduled_at": scheduled_at,
                "duration_minutes": 45,
                "title": "Time Type"
            })),
        );
        let response = app
            .oneshot(appointment)
            .await
            .expect("appointment response");
        assert_eq!(response.status(), StatusCode::OK);
        let appointment_id = to_json(response).await["id"]
            .as_str()
            .expect("appointment id")
            .to_string();

        let reserved_until: Option<chrono::DateTime<Utc>> = sqlx::query_scalar(
            "SELECT reserved_until FROM coaching.requests WHERE bot_request_id=$1",
        )
        .bind(7501_i32)
        .fetch_one(&pool)
        .await
        .expect("reserved_until");
        let scheduled_at_db: chrono::DateTime<Utc> =
            sqlx::query_scalar("SELECT scheduled_at FROM coaching.appointments WHERE id=$1")
                .bind(&appointment_id)
                .fetch_one(&pool)
                .await
                .expect("scheduled_at");
        assert_eq!(
            reserved_until.map(|dt| dt.timestamp()),
            Some(
                Utc.with_ymd_and_hms(2027, 5, 1, 15, 0, 0)
                    .single()
                    .expect("reserved timestamp")
                    .timestamp()
            )
        );
        assert_eq!(
            scheduled_at_db.timestamp(),
            Utc.with_ymd_and_hms(2027, 5, 1, 16, 45, 0)
                .single()
                .expect("scheduled timestamp")
                .timestamp()
        );
    }

    async fn test_state() -> (dl_central_db::TestDb, AppState) {
        test_state_with(|_| {}, std::time::Duration::from_secs(20)).await
    }

    #[tokio::test]
    async fn twitch_pool_gibt_verbindungen_heraus_und_ist_nur_lesend() {
        // Der after_connect-Hook laeuft nur bei einer echten Verbindung, und der
        // Pool ist lazy: ein Fehler darin faellt beim Start nirgends auf, macht aber
        // jede Verbindung unbrauchbar und damit den ganzen Creator-Provider tot.
        // Deshalb hier eine echte Query gegen die Test-Postgres, statt den Pool nur
        // anzulegen. Die uebrigen Creator-Tests injizieren den Pool direkt und
        // umgehen connect_twitch_pool komplett.
        // Keine Wegwerf-DB: dieser Test schreibt nichts, er stellt nur eine
        // Verbindung her und liest zwei Session-Einstellungen.
        let dsn = std::env::var("CENTRAL_TEST_DSN")
            .or_else(|_| std::env::var("DATABASE_URL"))
            .expect("CENTRAL_TEST_DSN oder DATABASE_URL muss auf die Test-Postgres zeigen");
        // Derselbe Schutz, den test_pool() mitbringt: nie gegen die
        // Produktionsdatenbank verbinden, auch nicht lesend.
        assert!(
            !dsn.trim_end_matches('/').ends_with("/deadlock"),
            "der Test-DSN zeigt auf die Produktionsdatenbank"
        );
        let mut cfg = Config::from_env();
        cfg.twitch_analytics_dsn = Some(dsn);
        let pool = connect_twitch_pool(&cfg).expect("twitch pool");

        let eins: i32 = sqlx::query_scalar("SELECT 1")
            .fetch_one(&pool)
            .await
            .expect("der after_connect-Hook muss durchlaufen, sonst gibt der Pool nichts heraus");
        assert_eq!(eins, 1);

        let read_only: String = sqlx::query_scalar("SHOW transaction_read_only")
            .fetch_one(&pool)
            .await
            .expect("read-only-Schalter");
        assert_eq!(read_only, "on", "der Pool darf nicht schreiben duerfen");

        let timeout: String = sqlx::query_scalar("SHOW statement_timeout")
            .fetch_one(&pool)
            .await
            .expect("statement_timeout");
        assert_eq!(
            timeout, "5s",
            "ohne Timeout kann eine haengende Fremd-DB die zentrale Lock halten"
        );
    }

    async fn creator_test_state() -> (dl_central_db::TestDb, AppState) {
        let discord_api_base = spawn_creator_role_api().await;
        test_state_with(
            move |cfg| {
                cfg.ddl_creator_role_id = Some(777);
                cfg.discord_bot_token = Some("test-bot-token".into());
                cfg.discord_api_base = discord_api_base;
            },
            std::time::Duration::from_millis(100),
        )
        .await
    }

    async fn playlist_mutation_test_state() -> (dl_central_db::TestDb, AppState, String) {
        let (db, state) = test_state_with(|_| {}, std::time::Duration::from_nanos(1)).await;
        sqlx::query("INSERT INTO core.meta_users(id,username,display_name,role) VALUES(940010,'playlist-admin','Playlist Admin','admin')")
            .execute(&state.pool)
            .await
            .expect("playlist admin");
        let token = state
            .auth
            .create_session_jwt(
                "940010",
                "playlist-admin",
                "admin",
                Some("Playlist Admin"),
                None,
            )
            .expect("playlist admin session");
        (db, state, token)
    }

    async fn test_state_with(
        configure: impl FnOnce(&mut Config),
        timeout: std::time::Duration,
    ) -> (dl_central_db::TestDb, AppState) {
        std::env::set_var("TWITCH_INTERNAL_API_TOKEN", "test-secret-xyz");
        std::env::set_var("AUTH_SESSION_SECRET", "test-session-secret");

        let db = dl_central_db::testing::test_pool()
            .await
            .expect("central test pool");
        db::init(db.pool()).await.expect("website migrations");
        let mut cfg = Config::from_env();
        configure(&mut cfg);
        let http = reqwest::Client::builder()
            .timeout(timeout)
            .build()
            .expect("http client");
        cfg.validate_startup().expect("test config validation");
        let scrim_http = scrim_http_client(&cfg).expect("scrim http client");
        let discord_role_broker =
            Arc::new(ReqwestDiscordRoleBroker::from_config(&cfg).expect("broker client"));
        let discord_role_connections =
            Arc::new(ReqwestDiscordRoleConnectionClient::from_config(&cfg).expect("role client"));
        let auth = Auth::new(cfg.clone());
        let state = AppState {
            inner: Arc::new(AppInner {
                cfg,
                pool: db.pool().clone(),
                http,
                scrim_http,
                discord_role_broker,
                discord_role_connections,
                twitch_pool: None,
                brain_pool: db.pool().clone(),
                auth,
                patch_book: PatchBookCache::default(),
            }),
        };
        (db, state)
    }

    async fn spawn_creator_role_api() -> String {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("creator role api listener");
        let addr = listener.local_addr().expect("creator role api addr");
        let app = axum::Router::new().route(
            "/guilds/{guild_id}/members/{user_id}",
            axum::routing::get(|| async { axum::Json(json!({ "roles": ["777"] })) }),
        );
        tokio::spawn(async move {
            axum::serve(listener, app)
                .await
                .expect("creator role api server");
        });
        format!("http://{addr}")
    }

    fn request(method: Method, uri: &str, body: Option<Value>) -> Request<Body> {
        let builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("X-Internal-Token", "test-secret-xyz")
            .header("Host", "deutsche-deadlock-community.de")
            .header("content-type", "application/json");
        let bytes = body.map(|v| v.to_string()).unwrap_or_default();
        let mut req = builder.body(Body::from(bytes)).expect("request");
        req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            12345,
        )));
        req
    }

    fn admin_request(method: Method, uri: &str, body: Option<Value>) -> Request<Body> {
        let builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("X-Admin-Validated", "1")
            .header("X-Admin-User", "platform-admin")
            .header("Host", "admin.deutsche-deadlock-community.de")
            .header("content-type", "application/json");
        let bytes = body.map(|v| v.to_string()).unwrap_or_default();
        let mut req = builder.body(Body::from(bytes)).expect("request");
        req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            12345,
        )));
        req
    }

    fn authenticated_request(
        method: Method,
        uri: &str,
        token: &str,
        body: Option<Value>,
    ) -> Request<Body> {
        let builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("Cookie", format!("ddc_session={token}"))
            .header("Host", "deutsche-deadlock-community.de")
            .header("Origin", "https://deutsche-deadlock-community.de")
            .header("content-type", "application/json");
        let bytes = body.map(|v| v.to_string()).unwrap_or_default();
        let mut req = builder.body(Body::from(bytes)).expect("request");
        req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            12345,
        )));
        req
    }

    async fn spawn_ban_api() -> String {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("ban api listener");
        let addr = listener.local_addr().expect("ban api addr");
        let app = axum::Router::new().route(
            "/internal/coaching/v1/no-show-ban",
            axum::routing::post(|| async { axum::Json(json!({ "banned": false })) }),
        );
        tokio::spawn(async move {
            axum::serve(listener, app).await.expect("ban api server");
        });
        format!("http://{addr}")
    }

    async fn to_json(response: axum::response::Response) -> Value {
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        serde_json::from_slice(&bytes).expect("json")
    }

    async fn seed_coach(pool: &sqlx::PgPool, id: &str, discord_id: i64, name: &str) {
        sqlx::query(
            "INSERT INTO coaching.coaches \
             (id, discord_user_id, discord_username, display_name, status, total_sessions, created_at, updated_at) \
             VALUES ($1, $2, $3, $3, 'active', 0, now(), now())",
        )
        .bind(id)
        .bind(discord_id)
        .bind(name)
        .execute(pool)
        .await
        .expect("seed coach");
    }

    async fn seed_coachee(pool: &sqlx::PgPool, id: &str, discord_id: i64, name: &str) {
        sqlx::query(
            "INSERT INTO coaching.coachees \
             (id, discord_user_id, discord_username, display_name, created_at, updated_at) \
             VALUES ($1, $2, $3, $3, now(), now())",
        )
        .bind(id)
        .bind(discord_id)
        .bind(name)
        .execute(pool)
        .await
        .expect("seed coachee");
    }

    struct SeedSession<'a> {
        id: &'a str,
        coach_id: &'a str,
        player: i64,
        coachee_id: Option<&'a str>,
        status: &'a str,
        started_at: Option<&'a str>,
        created_at: &'a str,
    }

    async fn seed_session(pool: &sqlx::PgPool, session: SeedSession<'_>) {
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, coach_id, discord_user_id, coachee_id, status, started_at, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)",
        )
        .bind(session.id)
        .bind(session.coach_id)
        .bind(session.player)
        .bind(session.coachee_id)
        .bind(session.status)
        .bind(session.started_at)
        .bind(session.created_at)
        .execute(pool)
        .await
        .expect("seed session");
    }

    #[tokio::test]
    async fn coach_session_counts_match_both_coach_id_forms_and_completed_statuses() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        seed_coach(&pool, "coach-count-a", 830201, "Count Coach").await;
        for (id, coach_id, status) in [
            ("count-s1", "coach-count-a", "completed"),
            ("count-s2", "830201", "survey_completed"),
            ("count-s3", "830201", "completed"),
            ("count-s4", "830201", "active"),
        ] {
            seed_session(
                &pool,
                SeedSession {
                    id,
                    coach_id,
                    player: 820201,
                    coachee_id: None,
                    status,
                    started_at: None,
                    created_at: "2026-11-01T10:00:00Z",
                },
            )
            .await;
        }

        let list = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/coaches",
                "",
                None,
            ))
            .await
            .expect("coach list");
        assert_eq!(list.status(), StatusCode::OK);
        let list = to_json(list).await;
        let listed = list
            .as_array()
            .and_then(|coaches| coaches.iter().find(|coach| coach["id"] == "coach-count-a"))
            .cloned()
            .expect("seeded coach listed");
        assert_eq!(listed["completed_sessions"], 3);

        let detail = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/coaches/coach-count-a",
                "",
                None,
            ))
            .await
            .expect("coach detail");
        assert_eq!(detail.status(), StatusCode::OK);
        assert_eq!(to_json(detail).await["completed_sessions"], 3);

        let overview = app
            .oneshot(admin_request(
                Method::GET,
                "/api/coaching/platform/overview",
                None,
            ))
            .await
            .expect("overview");
        assert_eq!(overview.status(), StatusCode::OK);
        let overview = to_json(overview).await;
        let row = overview["coaches"]
            .as_array()
            .and_then(|coaches| coaches.iter().find(|coach| coach["id"] == "coach-count-a"))
            .cloned()
            .expect("coach in overview");
        assert_eq!(row["completed"], 3);
        assert_eq!(row["active"], 1);
        assert_eq!(row["total"], 4);
    }

    #[tokio::test]
    async fn public_coach_profile_exposes_profile_fields_but_never_vacation() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let app = router(state);
        seed_coach(&pool, "coach-profile-pub", 830301, "Profile Coach").await;
        sqlx::query(
            "UPDATE coaching.coaches SET main_heroes = ARRAY['Haze','Mo & Krill'], \
             wanted_heroes = ARRAY['Ivy'], rank_min = 'Seeker', rank_max = 'Oracle', \
             coach_experience = 'einige', time_keys = ARRAY['werktags_abend'], \
             vacation_from = CURRENT_DATE, vacation_until = CURRENT_DATE + 3 \
             WHERE id = 'coach-profile-pub'",
        )
        .execute(&pool)
        .await
        .expect("profile fields");

        let list = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/coaches",
                "",
                None,
            ))
            .await
            .expect("coach list");
        let list = to_json(list).await;
        let listed = list
            .as_array()
            .and_then(|coaches| {
                coaches
                    .iter()
                    .find(|coach| coach["id"] == "coach-profile-pub")
            })
            .cloned()
            .expect("coach listed");
        let detail = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/coaches/coach-profile-pub",
                "",
                None,
            ))
            .await
            .expect("coach detail");
        let detail = to_json(detail).await;
        for coach in [&listed, &detail] {
            assert_eq!(coach["main_heroes"], json!(["Haze", "Mo & Krill"]));
            assert_eq!(coach["wanted_heroes"], json!(["Ivy"]));
            assert_eq!(coach["rank_min"], "Seeker");
            assert_eq!(coach["rank_max"], "Oracle");
            assert_eq!(coach["coach_experience"], "einige");
            assert_eq!(coach["time_keys"], json!(["werktags_abend"]));
            let keys = coach.as_object().expect("object");
            assert!(keys.keys().all(|key| !key.contains("vacation")));
        }
    }

    fn player_token(state: &AppState, discord_id: &str) -> String {
        state
            .auth
            .create_session_jwt(discord_id, "player", "user", Some("Player"), None)
            .expect("player session")
    }

    #[tokio::test]
    async fn recent_sessions_order_by_started_or_created_newest_first() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let token = player_token(&state, "820301");
        let app = router(state);
        seed_coach(&pool, "coach-order-a", 830301, "Order Coach").await;
        seed_coachee(&pool, "coachee-order", 820301, "Order Player").await;
        for (id, status, started_at, created_at) in [
            (
                "order-old",
                "completed",
                Some("2026-10-01T10:00:00Z"),
                "2026-10-01T09:00:00Z",
            ),
            ("order-new", "active", None, "2026-11-20T10:00:00Z"),
            (
                "order-mid",
                "cancelled",
                Some("2026-11-10T10:00:00Z"),
                "2026-11-10T09:00:00Z",
            ),
        ] {
            seed_session(
                &pool,
                SeedSession {
                    id,
                    coach_id: "coach-order-a",
                    player: 820301,
                    coachee_id: Some("coachee-order"),
                    status,
                    started_at,
                    created_at,
                },
            )
            .await;
        }
        let expected = vec!["active", "cancelled", "completed"];

        let overview = app
            .clone()
            .oneshot(admin_request(
                Method::GET,
                "/api/coaching/platform/overview",
                None,
            ))
            .await
            .expect("overview");
        assert_eq!(overview.status(), StatusCode::OK);
        let overview = to_json(overview).await;
        let statuses: Vec<&str> = overview["recent_sessions"]
            .as_array()
            .expect("recent sessions")
            .iter()
            .filter_map(|session| session["status"].as_str())
            .collect();
        assert_eq!(statuses, expected);

        let mine = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/me",
                &token,
                None,
            ))
            .await
            .expect("my coaching");
        assert_eq!(mine.status(), StatusCode::OK);
        let mine = to_json(mine).await;
        let statuses: Vec<&str> = mine["sessions"]
            .as_array()
            .expect("my sessions")
            .iter()
            .filter_map(|session| session["status"].as_str())
            .collect();
        assert_eq!(statuses, expected);
    }

    #[tokio::test]
    async fn coach_queue_matches_both_assignment_id_forms() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let token = user_token(&state, "830901");
        let app = router(state);
        seed_coach(&pool, "queue-a", 830901, "Queue A").await;
        seed_coach(&pool, "queue-b", 830902, "Queue B").await;
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, bot_request_id, discord_user_id, rank, subrank, status, \
              assigned_coach_id, created_at) \
             VALUES \
             ('bot:7901', 7901, 820901, 'Archon', '2', 'analyzed', NULL, '2026-11-25T10:00:00Z'), \
             ('bot:7902', 7902, 820902, 'Archon', '2', 'analyzed', 'queue-a', '2026-11-24T10:00:00Z'), \
             ('bot:7903', 7903, 820903, 'Archon', '2', 'analyzed', '830901', '2026-11-23T10:00:00Z'), \
             ('bot:7904', 7904, 820904, 'Archon', '2', 'analyzed', 'queue-b', '2026-11-22T10:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("seed queue requests");

        let (status, body) = get_json(&app, "/api/coaching/platform/queue", &token).await;
        assert_eq!(status, StatusCode::OK);
        let seen: Vec<(String, bool)> = body["requests"]
            .as_array()
            .expect("requests")
            .iter()
            .filter_map(|r| {
                Some((
                    r["id"].as_str()?.to_string(),
                    r["reserved_for_me"].as_bool()?,
                ))
            })
            .filter(|(id, _)| id.starts_with("790"))
            .collect();
        assert_eq!(
            seen,
            vec![
                ("7901".to_string(), false),
                ("7902".to_string(), true),
                ("7903".to_string(), true),
            ]
        );
    }

    #[tokio::test]
    async fn my_coaching_lists_requests_and_sessions_without_coachee_row() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let token = player_token(&state, "820401");
        let app = router(state);
        seed_coach(&pool, "coach-mine-a", 830401, "Mine Coach").await;
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, bot_request_id, discord_user_id, rank, subrank, hero, status, \
              assigned_coach_id, created_at) \
             VALUES \
             ('bot:7401', 7401, 820401, 'Archon', '2', 'Haze', 'matched', '830401', '2026-11-20T10:00:00Z'), \
             ('bot:7402', 7402, 820401, 'Emissary', '1', NULL, 'analyzed', NULL, '2026-11-25T10:00:00Z'), \
             ('bot:7403', 7403, 820401, 'Oracle', '3', 'Ivy', 'matched', 'coach-mine-a', '2026-11-15T10:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("seed requests");
        sqlx::query("UPDATE coaching.requests SET thread_id='1400000000000007499' WHERE bot_request_id=7403")
            .execute(&pool)
            .await
            .expect("request thread");
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, request_uid, bot_request_id, coach_id, discord_user_id, discord_thread_id, status, \
              started_at, completed_at, created_at) \
             VALUES ('mine-s1', 'bot:7401', 7401, '830401', 820401, 1400000000000007401, \
                     'survey_completed', '2026-11-21T10:00:00Z', '2026-11-21T11:00:00Z', \
                     '2026-11-21T09:00:00Z'), \
                    ('mine-s3', 'bot:7403', 7403, 'coach-mine-a', 820401, 1400000000000007403, \
                     'active', NULL, NULL, '2026-11-16T09:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("seed session");

        let response = app
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/me",
                &token,
                None,
            ))
            .await
            .expect("my coaching");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert!(body["profile"].is_null());

        let requests = body["requests"].as_array().expect("requests");
        assert_eq!(requests.len(), 3);
        assert_eq!(requests[2]["bot_request_id"], 7403);
        assert_eq!(requests[2]["coach_display"], "Mine Coach");
        assert_eq!(
            requests[2]["thread_url"],
            "https://discord.com/channels/1289721245281292288/1400000000000007499"
        );
        assert_eq!(requests[0]["bot_request_id"], 7402);
        assert_eq!(requests[0]["status"], "analyzed");
        assert!(requests[0]["coach_display"].is_null());
        assert!(requests[0]["thread_url"].is_null());
        assert_eq!(requests[1]["id"], "7401");
        assert_eq!(requests[1]["bot_request_id"], 7401);
        assert_eq!(requests[1]["status"], "matched");
        assert_eq!(requests[1]["hero"], "Haze");
        assert_eq!(requests[1]["rank"], "Archon");
        assert_eq!(requests[1]["coach_display"], "Mine Coach");
        assert_eq!(
            requests[1]["thread_url"],
            "https://discord.com/channels/1289721245281292288/1400000000000007401"
        );
        assert!(requests[1]["created_at"].is_string());

        let sessions = body["sessions"].as_array().expect("sessions");
        assert_eq!(sessions.len(), 2);
        assert_eq!(sessions[0]["id"], "mine-s1");
        assert_eq!(sessions[0]["status"], "survey_completed");
        assert_eq!(sessions[0]["coach_display"], "Mine Coach");
        assert!(sessions[0]["started_at"].is_string());
        assert!(sessions[0]["completed_at"].is_string());
        assert!(sessions[0]["created_at"].is_string());
    }

    async fn patch_profile(app: &Router, token: &str, body: Value) -> (StatusCode, Value) {
        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::PATCH,
                "/api/coaching/platform/coaches/me",
                token,
                Some(body),
            ))
            .await
            .expect("patch profile");
        let status = response.status();
        (status, to_json(response).await)
    }

    #[tokio::test]
    async fn coach_profile_patch_validates_domains_and_reports_onboarding() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830601");
        let app = router(state);
        seed_coach(&pool, "coach-profile-me", 830601, "Me Coach").await;

        let initial = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/coaches/me",
                &coach,
                None,
            ))
            .await
            .expect("get profile");
        assert_eq!(initial.status(), StatusCode::OK);
        let initial = to_json(initial).await;
        assert_eq!(initial["profile_complete"], false);
        assert_eq!(
            initial["onboarding"],
            json!({
                "profile_complete": false,
                "heroes_set": false,
                "ranks_set": false,
                "experience_set": false,
                "times_set": false
            })
        );
        assert_eq!(initial["main_heroes"], json!([]));

        for (body, needle) in [
            (json!({ "main_heroes": ["Batman"] }), "Batman"),
            (json!({ "rank_min": "Archon" }), "Archon"),
            (
                json!({ "rank_min": "Oracle", "rank_max": "Seeker" }),
                "Mindestrang",
            ),
            (json!({ "coach_experience": "veteran" }), "Coach-Erfahrung"),
            (json!({ "time_keys": ["nachts"] }), "nachts"),
            (json!({ "time_keys": "flexibel" }), "Liste"),
            (json!({ "vacation_from": "2026-12-01" }), "Beginn und Ende"),
            (
                json!({ "vacation_from": "2026-12-10", "vacation_until": "2026-12-01" }),
                "Urlaubsende",
            ),
            (
                json!({ "vacation_from": "01.12.2026", "vacation_until": "2026-12-03" }),
                "JJJJ-MM-TT",
            ),
        ] {
            let (status, error) = patch_profile(&app, &coach, body.clone()).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
            assert!(error.to_string().contains(needle), "{body}: {error}");
        }

        let (status, saved) = patch_profile(
            &app,
            &coach,
            json!({
                "main_heroes": ["Haze", "Haze", "Mo & Krill"],
                "rank_min": "Seeker",
                "rank_max": "Oracle",
                "coach_experience": "einige",
                "time_keys": ["werktags_abend", "flexibel", "werktags_abend"],
                "vacation_from": "2026-12-01",
                "vacation_until": "2026-12-01"
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(saved["main_heroes"], json!(["Haze", "Mo & Krill"]));
        assert_eq!(saved["time_keys"], json!(["werktags_abend", "flexibel"]));
        assert_eq!(saved["vacation_until"], "2026-12-01");
        assert_eq!(saved["profile_complete"], true);
        assert_eq!(saved["onboarding"]["times_set"], true);

        let (status, cleared) = patch_profile(
            &app,
            &coach,
            json!({ "rank_max": null, "vacation_from": null, "vacation_until": null }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(cleared["rank_max"], Value::Null);
        assert_eq!(cleared["vacation_from"], Value::Null);
        assert_eq!(cleared["rank_min"], "Seeker");
        assert_eq!(cleared["profile_complete"], false);
        assert_eq!(cleared["onboarding"]["ranks_set"], false);
        assert_eq!(cleared["onboarding"]["heroes_set"], true);
    }

    async fn seed_stats_request(
        pool: &sqlx::PgPool,
        bot_request_id: i32,
        status: &str,
        created_ago: &str,
        claimed_ago: Option<&str>,
        is_legacy: bool,
    ) {
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, bot_request_id, discord_user_id, rank, subrank, hero, status, \
              created_at, claimed_at, is_legacy) \
             VALUES ($1, $2, 820900, 'Oracle', '1', 'Haze', $3, now() - $4::interval, \
                     now() - $5::interval, $6)",
        )
        .bind(format!("bot:{bot_request_id}"))
        .bind(bot_request_id)
        .bind(status)
        .bind(created_ago)
        .bind(claimed_ago)
        .bind(is_legacy)
        .execute(pool)
        .await
        .expect("seed stats request");
    }

    struct SeedLog<'a> {
        bot_request_id: i32,
        coach: &'a str,
        kind: &'a str,
        sent_ago: &'a str,
        reaction: Option<&'a str>,
        respond_by_in: Option<&'a str>,
    }

    async fn seed_log(pool: &sqlx::PgPool, log: SeedLog<'_>) {
        sqlx::query(
            "INSERT INTO coaching.suggestion_log \
             (bot_request_id, coach_discord_id, kind, sent_at, channel, reaction, reacted_at, respond_by) \
             VALUES ($1, $2, $3, now() - $4::interval, 'dm', $5, \
                     CASE WHEN $5::text IS NULL THEN NULL ELSE now() - $4::interval END, \
                     now() + $6::interval)",
        )
        .bind(log.bot_request_id)
        .bind(log.coach)
        .bind(log.kind)
        .bind(log.sent_ago)
        .bind(log.reaction)
        .bind(log.respond_by_in)
        .execute(pool)
        .await
        .expect("seed suggestion log");
    }

    async fn seed_stats_session(
        pool: &sqlx::PgPool,
        id: &str,
        coach_id: &str,
        status: &str,
        completed_ago: Option<&str>,
        note_visibility: Option<&str>,
    ) {
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, coach_id, discord_user_id, status, completed_at, created_at) \
             VALUES ($1, $2, 820900, $3, now() - $4::interval, now() - interval '60 days')",
        )
        .bind(id)
        .bind(coach_id)
        .bind(status)
        .bind(completed_ago)
        .execute(pool)
        .await
        .expect("seed stats session");
        let Some(visibility) = note_visibility else {
            return;
        };
        sqlx::query(
            "INSERT INTO coaching.session_notes (id, session_id, coach_id, content, visibility, created_at) \
             VALUES ($1, $2, $3, 'Takeaway', $4, now())",
        )
        .bind(format!("note-{id}"))
        .bind(id)
        .bind(coach_id)
        .bind(visibility)
        .execute(pool)
        .await
        .expect("seed note");
    }

    async fn get_json(app: &Router, uri: &str, token: &str) -> (StatusCode, Value) {
        let response = app
            .clone()
            .oneshot(authenticated_request(Method::GET, uri, token, None))
            .await
            .expect("get json");
        let status = response.status();
        (status, to_json(response).await)
    }

    #[tokio::test]
    async fn coach_summary_and_leitung_match_suggestion_log_counts() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830801");
        let coach_b = user_token(&state, "830802");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "stats-a", 830801, "Stats A").await;
        seed_coach(&pool, "stats-b", 830802, "Stats B").await;
        sqlx::query(
            "UPDATE coaching.coaches SET main_heroes = ARRAY['Haze'], rank_min = 'Seeker', \
             rank_max = 'Oracle', coach_experience = 'einige', time_keys = ARRAY['flexibel'], \
             vacation_from = CURRENT_DATE - 1, vacation_until = CURRENT_DATE + 1 \
             WHERE id = 'stats-a'",
        )
        .execute(&pool)
        .await
        .expect("profile a");

        for (id, status, created, claimed, legacy) in [
            (9101, "matched", "30 hours", Some("24 hours"), false),
            (9102, "matched", "3 days", None, false),
            (9103, "matched", "32 days", Some("31 days"), false),
            (9104, "analyzed", "29 days", None, false),
            (9105, "matched", "3 hours", None, false),
            (9106, "matched", "4 days", None, false),
            (9107, "analyzed", "23 hours", None, false),
            (9108, "matched", "26 hours", None, false),
            (9109, "matched", "3 days", None, false),
            (9110, "matched", "6 days", None, false),
            (9111, "matched", "106 hours", Some("96 hours"), false),
            (9112, "matched", "26 hours", Some("24 hours"), false),
            (9120, "matched", "100 hours", Some("1 hour"), true),
        ] {
            seed_stats_request(&pool, id, status, created, claimed, legacy).await;
        }
        let none = None;
        for log in [
            SeedLog {
                bot_request_id: 9101,
                coach: "830801",
                kind: "suggestion",
                sent_ago: "24 hours",
                reaction: Some("claimed"),
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9102,
                coach: "830801",
                kind: "wish",
                sent_ago: "2 days",
                reaction: Some("no_time"),
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9103,
                coach: "830801",
                kind: "suggestion",
                sent_ago: "31 days",
                reaction: Some("claimed"),
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9104,
                coach: "830801",
                kind: "suggestion",
                sent_ago: "29 days",
                reaction: None,
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9105,
                coach: "830801",
                kind: "assignment",
                sent_ago: "2 hours",
                reaction: None,
                respond_by_in: Some("20 hours"),
            },
            SeedLog {
                bot_request_id: 9106,
                coach: "830801",
                kind: "handoff",
                sent_ago: "3 days",
                reaction: None,
                respond_by_in: Some("-2 days"),
            },
            SeedLog {
                bot_request_id: 9107,
                coach: "830801",
                kind: "suggestion",
                sent_ago: "23 hours",
                reaction: None,
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9108,
                coach: "830801",
                kind: "suggestion",
                sent_ago: "25 hours",
                reaction: None,
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9109,
                coach: "830801",
                kind: "owner_fallback",
                sent_ago: "2 days",
                reaction: None,
                respond_by_in: none,
            },
            SeedLog {
                bot_request_id: 9110,
                coach: "830801",
                kind: "assignment",
                sent_ago: "5 days",
                reaction: Some("released"),
                respond_by_in: Some("-4 days"),
            },
            SeedLog {
                bot_request_id: 9111,
                coach: "830801",
                kind: "assignment",
                sent_ago: "96 hours",
                reaction: Some("claimed"),
                respond_by_in: Some("-3 days"),
            },
            SeedLog {
                bot_request_id: 9112,
                coach: "830802",
                kind: "suggestion",
                sent_ago: "24 hours",
                reaction: Some("claimed"),
                respond_by_in: none,
            },
        ] {
            seed_log(&pool, log).await;
        }
        seed_stats_session(
            &pool,
            "stats-s1",
            "stats-a",
            "completed",
            Some("2 days"),
            Some("shared_with_user"),
        )
        .await;
        seed_stats_session(
            &pool,
            "stats-s2",
            "830801",
            "survey_completed",
            Some("3 days"),
            Some("coach_only"),
        )
        .await;
        seed_stats_session(
            &pool,
            "stats-s3",
            "stats-a",
            "completed",
            Some("40 days"),
            Some("shared_with_user"),
        )
        .await;
        seed_stats_session(&pool, "stats-s4", "stats-a", "active", None, None).await;
        seed_stats_session(
            &pool,
            "stats-s5",
            "stats-b",
            "completed",
            Some("1 day"),
            Some("shared_with_user"),
        )
        .await;

        let expected_a = json!({
            "suggestions": 5, "claimed": 2, "no_time": 1, "no_reaction": 3,
            "assignments": 4, "releases": 1, "completions": 2, "completions_with_takeaways": 1
        });
        let expected_b = json!({
            "suggestions": 1, "claimed": 1, "no_time": 0, "no_reaction": 0,
            "assignments": 0, "releases": 0, "completions": 1, "completions_with_takeaways": 1
        });

        let (status, summary) =
            get_json(&app, "/api/coaching/platform/coach/summary", &coach_a).await;
        assert_eq!(status, StatusCode::OK);
        for (key, value) in expected_a.as_object().expect("expected a") {
            assert_eq!(&summary[key], value, "summary {key}");
        }
        assert_eq!(summary["active_coachings"], 1);
        assert_eq!(summary["profile_complete"], true);
        assert_eq!(summary["on_vacation"], true);

        let (_, summary_b) = get_json(&app, "/api/coaching/platform/coach/summary", &coach_b).await;
        for (key, value) in expected_b.as_object().expect("expected b") {
            assert_eq!(&summary_b[key], value, "summary b {key}");
        }
        assert_eq!(summary_b["profile_complete"], false);
        assert_eq!(summary_b["on_vacation"], false);

        let (status, owner_summary) =
            get_json(&app, "/api/coaching/platform/coach/summary", &owner).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(owner_summary["suggestions"], 0);

        let (status, _) = get_json(&app, "/api/coaching/platform/leitung", &coach_a).await;
        assert_eq!(status, StatusCode::FORBIDDEN);

        let (status, leitung) = get_json(&app, "/api/coaching/platform/leitung", &owner).await;
        assert_eq!(status, StatusCode::OK);
        let row = |id: &str| {
            leitung["coaches"]
                .as_array()
                .and_then(|coaches| coaches.iter().find(|coach| coach["coach_id"] == id))
                .cloned()
                .expect("coach row")
        };
        let row_a = row("stats-a");
        let row_b = row("stats-b");
        for (key, value) in expected_a.as_object().expect("expected a") {
            assert_eq!(&row_a[key], value, "leitung a {key}");
            assert_eq!(&row_a[key], &summary[key], "summary equals leitung {key}");
        }
        for (key, value) in expected_b.as_object().expect("expected b") {
            assert_eq!(&row_b[key], value, "leitung b {key}");
        }
        assert_eq!(row_a["display_name"], "Stats A");
        assert_eq!(row_a["profile_complete"], true);
        assert!(row_a["vacation_from"].is_string());
        assert!(row_b["vacation_until"].is_null());

        let oldest: chrono::DateTime<chrono::Utc> = sqlx::query_scalar(
            "SELECT created_at FROM coaching.requests WHERE bot_request_id = 9104",
        )
        .fetch_one(&pool)
        .await
        .expect("oldest");
        let heads = &leitung["heads"];
        assert_eq!(heads["open_requests"], 2);
        assert_eq!(heads["oldest_open_at"], oldest.to_rfc3339());
        let median = heads["median_claim_hours"].as_f64().expect("median");
        assert!((median - 6.0).abs() < 0.01, "median {median}");
        let assignment = heads["assignment_share"]
            .as_f64()
            .expect("assignment share");
        assert!(
            (assignment - 1.0 / 3.0).abs() < 0.001,
            "assignment {assignment}"
        );
        let takeaway = heads["takeaway_share"].as_f64().expect("takeaway share");
        assert!((takeaway - 2.0 / 3.0).abs() < 0.001, "takeaway {takeaway}");
    }

    #[tokio::test]
    async fn coach_area_lists_own_coachings_and_open_requests() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830811");
        let coach_b = user_token(&state, "830812");
        let player = user_token(&state, "820911");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "area-a", 830811, "Area A").await;
        seed_coach(&pool, "area-b", 830812, "Area B").await;
        seed_coachee(&pool, "area-coachee", 820911, "Area Player").await;
        seed_precheck_player(&pool, 9201, 820911, Some(9201)).await;
        seed_precheck_player(&pool, 9202, 820912, None).await;
        sqlx::query(
            "UPDATE coaching.requests SET created_at = now() - interval '2 days', \
             experience_key = 'neu', time_keys = ARRAY['flexibel'], preferred_coach_id = 'area-b', \
             card_channel_id = '1300000000000000001', card_message_id = '1300000000000000002', \
             current_problems = 'Laning' WHERE bot_request_id = 9201",
        )
        .execute(&pool)
        .await
        .expect("open request a");
        sqlx::query(
            "INSERT INTO coaching.request_opt_outs (bot_request_id, coach_discord_id, created_at) \
             VALUES (9201, 830812, now() - interval '1 day'), (9201, 830811, now())",
        )
        .execute(&pool)
        .await
        .expect("opt outs");
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, bot_request_id, discord_user_id, rank, subrank, hero, status, \
              experience_key, time_keys, thread_id, created_at) \
             VALUES ('bot:9203', 9203, 820911, 'Oracle', '2', 'Ivy', 'matched', 'veteran', \
                     ARRAY['werktags_abend'], '1400000000000009203', now() - interval '5 days')",
        )
        .execute(&pool)
        .await
        .expect("matched request");
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, request_uid, bot_request_id, coach_id, discord_user_id, coachee_id, \
              discord_thread_id, status, created_at) \
             VALUES ('area-s1', 'bot:9203', 9203, '830811', 820911, 'area-coachee', \
                     1400000000000000077, 'active', now() - interval '4 days'), \
                    ('area-s2', NULL, NULL, 'area-b', 820911, NULL, NULL, 'completed', \
                     now() - interval '3 days')",
        )
        .execute(&pool)
        .await
        .expect("area sessions");
        sqlx::query(
            "INSERT INTO coaching.session_notes (id, session_id, coachee_id, coach_id, content, visibility, created_at) \
             VALUES ('area-n1', 'area-s1', 'area-coachee', 'area-a', 'Mehr Map schauen', 'shared_with_user', now()), \
                    ('area-n2', 'area-s1', 'area-coachee', 'area-a', 'Intern', 'coach_only', now())",
        )
        .execute(&pool)
        .await
        .expect("area notes");

        let (status, mine) =
            get_json(&app, "/api/coaching/platform/coach/coachings", &coach_a).await;
        assert_eq!(status, StatusCode::OK);
        let mine = mine.as_array().cloned().expect("coachings");
        assert_eq!(mine.len(), 1);
        assert_eq!(mine[0]["session_id"], "area-s1");
        assert_eq!(mine[0]["player_display"], "Area Player");
        assert_eq!(mine[0]["has_takeaways"], true);
        assert_eq!(
            mine[0]["thread_url"],
            "https://discord.com/channels/1289721245281292288/1400000000000009203"
        );
        let (_, all) = get_json(&app, "/api/coaching/platform/coach/coachings", &owner).await;
        assert_eq!(all.as_array().map(Vec::len), Some(2));

        let (status, detail) = get_json(
            &app,
            "/api/coaching/platform/coach/coachings/area-s1",
            &coach_a,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(detail["player"]["coachee_id"], "area-coachee");
        assert_eq!(detail["request"]["bot_request_id"], 9203);
        assert_eq!(detail["request"]["experience_key"], "veteran");
        assert_eq!(detail["request"]["time_keys"], json!(["werktags_abend"]));
        assert_eq!(detail["request"]["steam_linked"], true);
        let takeaways = detail["takeaways"].as_array().cloned().expect("takeaways");
        assert_eq!(takeaways.len(), 1);
        assert_eq!(takeaways[0]["content"], "Mehr Map schauen");
        assert!(detail["thread_url"].is_string());
        let (status, _) = get_json(
            &app,
            "/api/coaching/platform/coach/coachings/area-s1",
            &coach_b,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (status, _) = get_json(&app, "/api/coaching/platform/coach/coachings", &player).await;
        assert_eq!(status, StatusCode::FORBIDDEN);

        let (status, anfragen) =
            get_json(&app, "/api/coaching/platform/coach/anfragen", &coach_b).await;
        assert_eq!(status, StatusCode::OK);
        let anfragen = anfragen.as_array().cloned().expect("anfragen");
        assert_eq!(anfragen.len(), 2);
        let first = &anfragen[0];
        assert_eq!(first["bot_request_id"], 9201);
        assert_eq!(first["experience_key"], "neu");
        assert_eq!(first["time_keys"], json!(["flexibel"]));
        assert_eq!(first["wish_coach_display"], "Area B");
        assert_eq!(first["steam_linked"], true);
        assert_eq!(first["no_time"], json!(["Area B", "Area A"]));
        assert_eq!(
            first["card_url"],
            "https://discord.com/channels/1289721245281292288/1300000000000000001/1300000000000000002"
        );
        assert_eq!(anfragen[1]["bot_request_id"], 9202);
        assert_eq!(anfragen[1]["steam_linked"], false);
        assert!(anfragen[1]["card_url"].is_null());
        assert_eq!(anfragen[1]["no_time"], json!([]));
    }

    #[tokio::test]
    async fn coaching_detail_shows_only_own_private_protocols_and_focus() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830821");
        let coach_b = user_token(&state, "830822");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "proto-a", 830821, "Proto A").await;
        seed_coach(&pool, "proto-b", 830822, "Proto B").await;
        seed_coachee(&pool, "proto-coachee", 820921, "Proto Player").await;
        sqlx::query(
            "UPDATE coaching.coachees SET current_focus = 'Laning' WHERE id = 'proto-coachee'",
        )
        .execute(&pool)
        .await
        .expect("focus");
        sqlx::query(
            "INSERT INTO coaching.sessions (id, coach_id, discord_user_id, coachee_id, status, created_at) \
             VALUES ('proto-sa', '830821', 820921, 'proto-coachee', 'active', now()), \
                    ('proto-sb', 'proto-b', 820921, 'proto-coachee', 'completed', now())",
        )
        .execute(&pool)
        .await
        .expect("proto sessions");
        sqlx::query(
            "INSERT INTO coaching.session_notes (id, session_id, coachee_id, coach_id, content, visibility, created_at) \
             VALUES ('proto-a-private', 'proto-sa', 'proto-coachee', 'proto-a', 'A intern', 'coach_only', now()), \
                    ('proto-a-legacy', NULL, 'proto-coachee', '830821', 'A ohne Session', NULL, now() - interval '1 day'), \
                    ('proto-a-shared', 'proto-sa', 'proto-coachee', 'proto-a', 'A geteilt', 'shared_with_user', now()), \
                    ('proto-b-private', 'proto-sb', 'proto-coachee', 'proto-b', 'B intern', 'coach_only', now())",
        )
        .execute(&pool)
        .await
        .expect("proto notes");

        let contents = |detail: &Value| -> Vec<String> {
            let mut out: Vec<String> = detail["protocols"]
                .as_array()
                .cloned()
                .expect("protocols")
                .iter()
                .map(|note| note["content"].as_str().unwrap_or_default().to_string())
                .collect();
            out.sort();
            out
        };
        let uri_a = "/api/coaching/platform/coach/coachings/proto-sa";
        let uri_b = "/api/coaching/platform/coach/coachings/proto-sb";
        let (status, detail_a) = get_json(&app, uri_a, &coach_a).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(contents(&detail_a), vec!["A intern", "A ohne Session"]);
        assert_eq!(detail_a["protocols"][0]["coach_display"], "Proto A");
        assert_eq!(detail_a["player"]["current_focus"], "Laning");
        let (status, detail_b) = get_json(&app, uri_b, &coach_b).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(contents(&detail_b), vec!["B intern"]);
        let (status, owner_view) = get_json(&app, uri_b, &owner).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            contents(&owner_view),
            vec!["A intern", "A ohne Session", "B intern"]
        );
    }

    #[tokio::test]
    async fn coach_detail_keeps_website_request_without_bot_id_as_null() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830821");
        let app = router(state);
        seed_coach(&pool, "web-area-a", 830821, "Web Area").await;
        seed_coachee(&pool, "web-area-coachee", 820921, "Web Player").await;
        sqlx::query(
            "INSERT INTO coaching.requests \
             (request_uid, website_request_id, discord_user_id, rank, subrank, hero, status, created_at) \
             VALUES ('web:area-w1', 'area-w1', 820921, 'Oracle', '2', 'Ivy', 'pending', now())",
        )
        .execute(&pool)
        .await
        .expect("website request");
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, request_uid, coach_id, discord_user_id, coachee_id, status, created_at) \
             VALUES ('web-area-s1', 'web:area-w1', 'web-area-a', 820921, 'web-area-coachee', \
                     'active', now())",
        )
        .execute(&pool)
        .await
        .expect("website session");

        let (status, detail) = get_json(
            &app,
            "/api/coaching/platform/coach/coachings/web-area-s1",
            &coach,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert!(detail["request"].is_object());
        assert!(detail["request"]["bot_request_id"].is_null());
        assert_eq!(detail["request"]["hero"], "Ivy");
    }

    #[tokio::test]
    async fn coach_detail_resolves_coachee_for_bot_session_so_takeaways_can_be_written() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830831");
        let app = router(state);
        seed_coach(&pool, "bot-area-a", 830831, "Bot Area").await;
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, bot_request_id, coach_id, discord_user_id, discord_username, status, created_at) \
             VALUES ('bot-area-s1', 9331, '830831', 820931, 'bot_player', 'active', now()), \
                    ('bot-area-s2', NULL, 'bot-area-a', NULL, NULL, 'active', now())",
        )
        .execute(&pool)
        .await
        .expect("bot sessions");

        let uri = "/api/coaching/platform/coach/coachings/bot-area-s1";
        let (status, detail) = get_json(&app, uri, &coach).await;
        assert_eq!(status, StatusCode::OK);
        let coachee_id = detail["player"]["coachee_id"]
            .as_str()
            .expect("coachee resolved")
            .to_string();
        let (_, again) = get_json(&app, uri, &coach).await;
        assert_eq!(again["player"]["coachee_id"], coachee_id.as_str());
        let note = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                &format!("/api/coaching/platform/coachees/{coachee_id}/notes"),
                &coach,
                Some(json!({
                    "content": "Takeaway",
                    "visibility": "shared_with_user",
                    "session_id": "bot-area-s1"
                })),
            ))
            .await
            .expect("note response");
        assert_eq!(note.status(), StatusCode::OK);
        let (_, detail) = get_json(&app, uri, &coach).await;
        assert_eq!(detail["takeaways"].as_array().map(Vec::len), Some(1));

        let (status, orphan) = get_json(
            &app,
            "/api/coaching/platform/coach/coachings/bot-area-s2",
            &coach,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert!(orphan["player"]["coachee_id"].is_null());
    }

    #[tokio::test]
    async fn coach_detail_marks_only_own_takeaways_as_editable() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830841");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "own-area-a", 830841, "Own Area A").await;
        seed_coach(&pool, "own-area-b", 830842, "Own Area B").await;
        seed_coachee(&pool, "own-area-coachee", 820941, "Own Player").await;
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, coach_id, discord_user_id, coachee_id, status, created_at) \
             VALUES ('own-area-s1', 'own-area-a', 820941, 'own-area-coachee', 'completed', now())",
        )
        .execute(&pool)
        .await
        .expect("own session");
        sqlx::query(
            "INSERT INTO coaching.session_notes \
             (id, session_id, coachee_id, coach_id, content, visibility, created_at) \
             VALUES ('own-n1', 'own-area-s1', 'own-area-coachee', 'own-area-a', 'Eigen', \
                     'shared_with_user', now()), \
                    ('own-n2', 'own-area-s1', 'own-area-coachee', 'own-area-b', 'Fremd', \
                     'shared_with_user', now() - interval '1 hour'), \
                    ('own-n3', 'own-area-s1', 'own-area-coachee', NULL, 'Ohne Coach', \
                     'shared_with_user', now() - interval '2 hours')",
        )
        .execute(&pool)
        .await
        .expect("own notes");

        let uri = "/api/coaching/platform/coach/coachings/own-area-s1";
        let flags = |detail: &Value| -> Vec<(String, bool)> {
            detail["takeaways"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|n| {
                    (
                        n["id"].as_str().unwrap_or_default().to_string(),
                        n["is_own"].as_bool().unwrap_or_default(),
                    )
                })
                .collect()
        };
        let (_, detail) = get_json(&app, uri, &coach).await;
        assert_eq!(
            flags(&detail),
            vec![
                ("own-n1".to_string(), true),
                ("own-n2".to_string(), false),
                ("own-n3".to_string(), false),
            ]
        );
        let (_, detail) = get_json(&app, uri, &owner).await;
        assert!(flags(&detail).iter().all(|(_, own)| *own));
        let foreign = app
            .clone()
            .oneshot(authenticated_request(
                Method::DELETE,
                "/api/coaching/platform/notes/own-n2",
                &coach,
                None,
            ))
            .await
            .expect("delete response");
        assert_eq!(foreign.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn shared_notes_need_a_session_and_only_the_player_deletes_them() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830861");
        let player = user_token(&state, "820961");
        let other_player = user_token(&state, "820962");
        let app = router(state);
        seed_coach(&pool, "shared-coach", 830861, "Shared Coach").await;
        seed_coachee(&pool, "shared-coachee", 820961, "Shared Player").await;
        seed_coachee(&pool, "shared-other", 820962, "Other Player").await;
        sqlx::query(
            "INSERT INTO coaching.sessions \
             (id, coach_id, discord_user_id, coachee_id, status, created_at) \
             VALUES ('shared-s1', 'shared-coach', 820961, 'shared-coachee', 'completed', now()), \
                    ('shared-s2', 'shared-coach', 820962, 'shared-other', 'completed', now())",
        )
        .execute(&pool)
        .await
        .expect("sessions");
        let notes_uri = "/api/coaching/platform/coachees/shared-coachee/notes";
        let create =
            |body: Value| authenticated_request(Method::POST, notes_uri, &coach, Some(body));

        for session in [
            None,
            Some(Value::Null),
            Some(json!("")),
            Some(json!("   ")),
            Some(json!("shared-unknown")),
            Some(json!("shared-s2")),
        ] {
            let mut body = json!({ "content": "Takeaway", "visibility": "shared_with_user" });
            if let Some(session) = session.clone() {
                body["session_id"] = session;
            }
            assert_eq!(
                status_of(&app, create(body)).await,
                StatusCode::BAD_REQUEST,
                "shared note with session {session:?}"
            );
        }
        let rejected: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM coaching.session_notes")
            .fetch_one(&pool)
            .await
            .expect("count");
        assert_eq!(rejected, 0);

        let created_id = |response: axum::response::Response| async move {
            assert_eq!(response.status(), StatusCode::OK);
            to_json(response).await["id"]
                .as_str()
                .expect("note id")
                .to_string()
        };
        let shared = created_id(
            app.clone()
                .oneshot(create(json!({
                    "content": "Takeaway",
                    "visibility": "shared_with_user",
                    "session_id": "shared-s1"
                })))
                .await
                .expect("shared"),
        )
        .await;
        let private = created_id(
            app.clone()
                .oneshot(create(json!({ "content": "Protokoll" })))
                .await
                .expect("private"),
        )
        .await;
        sqlx::query(
            "INSERT INTO coaching.session_notes \
             (id, session_id, coachee_id, coach_id, content, visibility, created_at) \
             VALUES ('shared-foreign', 'shared-s2', 'shared-other', 'shared-coach', 'Fremd', \
                     'shared_with_user', now())",
        )
        .execute(&pool)
        .await
        .expect("foreign note");

        let note_uri = |id: &str| format!("/api/coaching/platform/notes/{id}");
        let coach_call = |method: Method, id: &str, body: Option<Value>| {
            authenticated_request(method, &note_uri(id), &coach, body)
        };
        assert_eq!(
            status_of(
                &app,
                coach_call(
                    Method::PATCH,
                    &private,
                    Some(json!({ "visibility": "shared_with_user" }))
                )
            )
            .await,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            status_of(
                &app,
                coach_call(
                    Method::PATCH,
                    &shared,
                    Some(json!({ "visibility": "coach_only" }))
                )
            )
            .await,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            status_of(
                &app,
                coach_call(
                    Method::PATCH,
                    &shared,
                    Some(json!({ "content": "Takeaway korrigiert", "visibility": "shared_with_user" }))
                )
            )
            .await,
            StatusCode::OK
        );
        assert_eq!(
            status_of(&app, coach_call(Method::DELETE, &shared, None)).await,
            StatusCode::FORBIDDEN
        );
        let stored: (String, String) =
            sqlx::query_as("SELECT content, visibility FROM coaching.session_notes WHERE id=$1")
                .bind(&shared)
                .fetch_one(&pool)
                .await
                .expect("shared stays");
        assert_eq!(
            stored,
            (
                "Takeaway korrigiert".to_string(),
                "shared_with_user".to_string()
            )
        );

        let my_uri = |id: &str| format!("/api/coaching/platform/me/notes/{id}");
        let player_delete =
            |token: &str, id: &str| authenticated_request(Method::DELETE, &my_uri(id), token, None);
        for id in [private.as_str(), "shared-foreign", "shared-unknown"] {
            assert_eq!(
                status_of(&app, player_delete(&player, id)).await,
                StatusCode::NOT_FOUND,
                "player deletes {id}"
            );
        }
        assert_eq!(
            status_of(&app, player_delete(&other_player, &shared)).await,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            status_of(&app, player_delete(&player, &shared)).await,
            StatusCode::OK
        );
        assert_eq!(
            status_of(&app, player_delete(&player, &shared)).await,
            StatusCode::NOT_FOUND
        );
        let left: Vec<String> =
            sqlx::query_scalar("SELECT id FROM coaching.session_notes ORDER BY id")
                .fetch_all(&pool)
                .await
                .expect("left");
        let mut expected = vec![private.clone(), "shared-foreign".to_string()];
        expected.sort();
        assert_eq!(left, expected);
        assert_eq!(
            status_of(&app, coach_call(Method::DELETE, &private, None)).await,
            StatusCode::OK
        );
    }

    fn user_token(state: &AppState, discord_id: &str) -> String {
        state
            .auth
            .create_session_jwt(discord_id, discord_id, "user", Some("Nutzer"), None)
            .expect("user session")
    }

    async fn status_of(app: &Router, request: Request<Body>) -> StatusCode {
        app.clone()
            .oneshot(request)
            .await
            .expect("response")
            .status()
    }

    #[tokio::test]
    async fn coaching_roles_gate_coach_and_owner_endpoints() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let player = user_token(&state, "820501");
        let coach = user_token(&state, "830501");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "coach-role-a", 830501, "Role Coach").await;

        let coach_paths = [
            (Method::GET, "/api/coaching/platform/overview", None),
            (Method::GET, "/api/coaching/platform/coachees", None),
            (Method::GET, "/api/coaching/platform/appointments", None),
            (
                Method::POST,
                "/api/coaching/coaches/profile",
                Some(json!({ "discord_user_id": 820501, "display_name": "Neu" })),
            ),
        ];
        for (method, path, body) in coach_paths.iter().cloned() {
            let anonymous = Request::builder()
                .method(method.clone())
                .uri(path)
                .header("Host", "deutsche-deadlock-community.de")
                .header("Origin", "https://deutsche-deadlock-community.de")
                .header("content-type", "application/json")
                .body(Body::from(
                    body.clone().map(|v| v.to_string()).unwrap_or_default(),
                ))
                .map(|mut req| {
                    req.extensions_mut().insert(ConnectInfo(SocketAddr::new(
                        IpAddr::V4(Ipv4Addr::LOCALHOST),
                        12345,
                    )));
                    req
                })
                .expect("anonymous request");
            assert_eq!(
                status_of(&app, anonymous).await,
                StatusCode::UNAUTHORIZED,
                "{path} ohne Session"
            );
            assert_eq!(
                status_of(&app, authenticated_request(method, path, &player, body)).await,
                StatusCode::FORBIDDEN,
                "{path} als Spieler"
            );
        }
        let guard = app
            .clone()
            .oneshot(authenticated_request(
                Method::PATCH,
                "/api/coaching/platform/coaches/me",
                &player,
                Some(json!({ "bio": "Neu" })),
            ))
            .await
            .expect("coach guard response");
        assert_eq!(guard.status(), StatusCode::FORBIDDEN);
        assert_eq!(
            to_json(guard).await["detail"],
            "Nur für aktive Coaches und die Coaching-Leitung."
        );
        let profile_rows: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM coaching.coaches WHERE discord_user_id=820501",
        )
        .fetch_one(&pool)
        .await
        .expect("profile rows");
        assert_eq!(profile_rows, 0);

        let owner_paths = [
            (Method::GET, "/api/coaching/requests"),
            (
                Method::PATCH,
                "/api/coaching/admin/applications/role-app?status=approved",
            ),
        ];
        for (method, path) in owner_paths.iter().cloned() {
            for (who, token) in [("Spieler", &player), ("Coach", &coach)] {
                assert_eq!(
                    status_of(
                        &app,
                        authenticated_request(method.clone(), path, token, None)
                    )
                    .await,
                    StatusCode::FORBIDDEN,
                    "{path} als {who}"
                );
            }
        }

        for path in [
            "/api/coaching/platform/overview",
            "/api/coaching/platform/appointments?scope=all",
            "/api/coaching/requests",
        ] {
            assert_eq!(
                status_of(&app, authenticated_request(Method::GET, path, &owner, None)).await,
                StatusCode::OK,
                "{path} als Leitung ohne Coach-Zeile"
            );
        }
        assert_eq!(
            status_of(
                &app,
                authenticated_request(Method::GET, "/api/coaching/platform/overview", &coach, None)
            )
            .await,
            StatusCode::OK
        );

        for (token, is_coach, is_owner) in [
            (&player, false, false),
            (&coach, true, false),
            (&owner, false, true),
        ] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::GET,
                    "/api/auth/me",
                    token,
                    None,
                ))
                .await
                .expect("me");
            assert_eq!(response.status(), StatusCode::OK);
            let body = to_json(response).await;
            assert_eq!(body["user"]["is_coach"], is_coach);
            assert_eq!(body["user"]["is_owner"], is_owner);
        }
    }

    #[tokio::test]
    async fn owner_without_coach_row_cannot_author_appointments_goals_or_notes() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let owner = user_token(&state, "662995601738170389");
        let coach = user_token(&state, "830701");
        let app = router(state);
        seed_coach(&pool, "coach-author-a", 830701, "Author Coach").await;
        seed_coachee(&pool, "coachee-author-x", 820701, "Spieler Author").await;
        seed_session(
            &pool,
            SeedSession {
                id: "author-s1",
                coach_id: "coach-author-a",
                player: 820701,
                coachee_id: Some("coachee-author-x"),
                status: "completed",
                started_at: Some("2026-11-20T10:00:00Z"),
                created_at: "2026-11-20T09:00:00Z",
            },
        )
        .await;

        for (path, body) in [
            (
                "/api/coaching/platform/appointments",
                json!({ "coachee_id": "coachee-author-x", "scheduled_at": "2026-12-10T18:00:00Z" }),
            ),
            (
                "/api/coaching/platform/coachees/coachee-author-x/goals",
                json!({ "title": "Ziel", "session_id": "author-s1" }),
            ),
            (
                "/api/coaching/platform/coachees/coachee-author-x/notes",
                json!({ "content": "Notiz", "session_id": "author-s1", "visibility": "shared_with_user" }),
            ),
        ] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::POST,
                    path,
                    &owner,
                    Some(body),
                ))
                .await
                .expect("owner write");
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{path}");
            let detail = to_json(response).await["detail"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            assert!(detail.contains("Coach-Profil"), "{path}: {detail}");
        }
        let orphans: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM coaching.appointments WHERE coach_id IS NULL) \
                  + (SELECT COUNT(*) FROM coaching.goals WHERE coach_id IS NULL) \
                  + (SELECT COUNT(*) FROM coaching.session_notes WHERE coach_id IS NULL)",
        )
        .fetch_one(&pool)
        .await
        .expect("orphans");
        assert_eq!(orphans, 0);
        let (_, owner_summary) =
            get_json(&app, "/api/coaching/platform/coach/summary", &owner).await;
        assert_eq!(owner_summary["can_author"], false);
        let (_, coach_summary) =
            get_json(&app, "/api/coaching/platform/coach/summary", &coach).await;
        assert_eq!(coach_summary["can_author"], true);
    }

    #[tokio::test]
    async fn bot_session_player_without_coachee_row_appears_in_coach_lists() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830901");
        let app = router(state);
        seed_coach(&pool, "coach-bot-a", 830901, "Bot Coach").await;
        seed_coach(&pool, "coach-bot-b", 830902, "Other Coach").await;
        for (id, coach_id, player) in [
            ("bot-s1", "830901", 820901_i64),
            ("bot-s2", "coach-bot-a", 820901),
            ("bot-s3", "coach-bot-b", 820902),
        ] {
            seed_session(
                &pool,
                SeedSession {
                    id,
                    coach_id,
                    player,
                    coachee_id: None,
                    status: "active",
                    started_at: None,
                    created_at: "2026-11-25T09:00:00Z",
                },
            )
            .await;
        }

        for _ in 0..2 {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::GET,
                    "/api/coaching/platform/coachees",
                    &coach,
                    None,
                ))
                .await
                .expect("coachees");
            assert_eq!(response.status(), StatusCode::OK);
            let coachees = to_json(response).await["coachees"].clone();
            let players = coachees
                .as_array()
                .map(|list| {
                    list.iter()
                        .map(|c| c["sessions"].clone())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            assert_eq!(players, vec![json!(2)], "{coachees}");
        }
        let rows: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM coaching.coachees WHERE discord_user_id IN (820901, 820902)",
        )
        .fetch_one(&pool)
        .await
        .expect("coachee rows");
        assert_eq!(rows, 1);

        let response = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/overview",
                &coach,
                None,
            ))
            .await
            .expect("overview");
        let recent = to_json(response).await["recent_sessions"].clone();
        let linked = recent
            .as_array()
            .map(|list| list.iter().filter(|s| s["coachee_id"].is_string()).count())
            .unwrap_or_default();
        assert_eq!(linked, 2, "{recent}");
    }

    #[tokio::test]
    async fn coach_profile_rejects_twitch_links_that_are_not_web_urls() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830801");
        let app = router(state);
        seed_coach(&pool, "coach-link-a", 830801, "Link Coach").await;

        for bad in [
            json!("javascript:alert(1)"),
            json!("data:text/html,x"),
            json!("twitch.tv/x"),
            json!("https://"),
            json!(7),
        ] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::PATCH,
                    "/api/coaching/platform/coaches/me",
                    &coach,
                    Some(json!({ "twitch_url": bad })),
                ))
                .await
                .expect("patch");
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{bad}");
            let detail = to_json(response).await["detail"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            assert!(detail.contains("Twitch-Link"), "{bad}: {detail}");
        }
        for good in ["https://twitch.tv/link", "HTTP://twitch.tv/link", ""] {
            let response = app
                .clone()
                .oneshot(authenticated_request(
                    Method::PATCH,
                    "/api/coaching/platform/coaches/me",
                    &coach,
                    Some(json!({ "twitch_url": good })),
                ))
                .await
                .expect("patch");
            assert_eq!(response.status(), StatusCode::OK, "{good}");
        }
        let stored: Option<String> =
            sqlx::query_scalar("SELECT twitch_url FROM coaching.coaches WHERE id='coach-link-a'")
                .fetch_one(&pool)
                .await
                .expect("stored");
        assert_eq!(stored.as_deref(), Some(""));
    }

    #[tokio::test]
    async fn coach_sees_only_own_coachee_data_by_id() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830601");
        let coach_b = user_token(&state, "830602");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "coach-own-a", 830601, "Own Coach A").await;
        seed_coach(&pool, "coach-own-b", 830602, "Own Coach B").await;
        seed_coachee(&pool, "coachee-own-x", 820601, "Spieler X").await;
        seed_coachee(&pool, "coachee-own-y", 820602, "Spieler Y").await;
        for (id, coach_id, player, coachee_id) in [
            ("own-sa", "coach-own-a", 820601, Some("coachee-own-x")),
            ("own-sb", "830602", 820602, None),
        ] {
            seed_session(
                &pool,
                SeedSession {
                    id,
                    coach_id,
                    player,
                    coachee_id,
                    status: "completed",
                    started_at: Some("2026-11-20T10:00:00Z"),
                    created_at: "2026-11-20T09:00:00Z",
                },
            )
            .await;
        }

        let goal = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/coaching/platform/coachees/coachee-own-y/goals",
                &coach_b,
                Some(json!({ "title": "Ziel B", "session_id": "own-sb" })),
            ))
            .await
            .expect("goal b");
        assert_eq!(goal.status(), StatusCode::OK);
        let goal_id = to_json(goal).await["id"]
            .as_str()
            .expect("goal id")
            .to_string();
        let milestone = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                &format!("/api/coaching/platform/goals/{goal_id}/milestones"),
                &coach_b,
                Some(json!({ "title": "Schritt B" })),
            ))
            .await
            .expect("milestone b");
        assert_eq!(milestone.status(), StatusCode::OK);
        let milestone_id = to_json(milestone).await["id"]
            .as_str()
            .expect("milestone id")
            .to_string();
        let note = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/coaching/platform/coachees/coachee-own-y/notes",
                &coach_b,
                Some(json!({ "content": "Notiz B" })),
            ))
            .await
            .expect("note b");
        assert_eq!(note.status(), StatusCode::OK);
        let note_id = to_json(note).await["id"]
            .as_str()
            .expect("note id")
            .to_string();
        let appointment = app
            .clone()
            .oneshot(authenticated_request(
                Method::POST,
                "/api/coaching/platform/appointments",
                &coach_b,
                Some(json!({
                    "coachee_id": "coachee-own-y",
                    "scheduled_at": "2027-01-10T18:00:00Z"
                })),
            ))
            .await
            .expect("appointment b");
        assert_eq!(appointment.status(), StatusCode::OK);
        let appointment_id = to_json(appointment).await["id"]
            .as_str()
            .expect("appointment id")
            .to_string();

        let foreign = [
            (
                Method::GET,
                "/api/coaching/platform/coachees/coachee-own-y".to_string(),
                None,
            ),
            (
                Method::PATCH,
                "/api/coaching/platform/coachees/coachee-own-y".to_string(),
                Some(json!({ "notes": "x" })),
            ),
            (
                Method::POST,
                "/api/coaching/platform/coachees/coachee-own-y/goals".to_string(),
                Some(json!({ "title": "fremd" })),
            ),
            (
                Method::POST,
                "/api/coaching/platform/coachees/coachee-own-x/notes".to_string(),
                Some(json!({ "content": "fremde Session", "session_id": "own-sb" })),
            ),
            (
                Method::PATCH,
                format!("/api/coaching/platform/goals/{goal_id}"),
                Some(json!({ "title": "fremd" })),
            ),
            (
                Method::DELETE,
                format!("/api/coaching/platform/goals/{goal_id}"),
                None,
            ),
            (
                Method::POST,
                format!("/api/coaching/platform/goals/{goal_id}/milestones"),
                Some(json!({ "title": "fremd" })),
            ),
            (
                Method::PATCH,
                format!("/api/coaching/platform/milestones/{milestone_id}"),
                Some(json!({ "title": "fremd" })),
            ),
            (
                Method::DELETE,
                format!("/api/coaching/platform/milestones/{milestone_id}"),
                None,
            ),
            (
                Method::PATCH,
                format!("/api/coaching/platform/notes/{note_id}"),
                Some(json!({ "content": "fremd" })),
            ),
            (
                Method::DELETE,
                format!("/api/coaching/platform/notes/{note_id}"),
                None,
            ),
            (
                Method::POST,
                "/api/coaching/platform/appointments".to_string(),
                Some(json!({
                    "coachee_id": "coachee-own-y",
                    "scheduled_at": "2027-01-11T18:00:00Z"
                })),
            ),
        ];
        for (method, path, body) in foreign {
            let status = status_of(
                &app,
                authenticated_request(method.clone(), &path, &coach_a, body),
            )
            .await;
            assert!(
                matches!(status, StatusCode::NOT_FOUND | StatusCode::FORBIDDEN),
                "{method} {path} als fremder Coach: {status}"
            );
        }
        let appointment_patch = status_of(
            &app,
            authenticated_request(
                Method::PATCH,
                &format!("/api/coaching/platform/appointments/{appointment_id}"),
                &coach_a,
                Some(json!({ "status": "cancelled" })),
            ),
        )
        .await;
        assert_eq!(appointment_patch, StatusCode::FORBIDDEN);

        let untouched: (String, i64, i64) = sqlx::query_as(
            "SELECT g.title, \
                    (SELECT COUNT(*) FROM coaching.milestones WHERE goal_id=g.id), \
                    (SELECT COUNT(*) FROM coaching.session_notes WHERE coachee_id='coachee-own-x') \
             FROM coaching.goals g WHERE g.id=$1",
        )
        .bind(&goal_id)
        .fetch_one(&pool)
        .await
        .expect("goal untouched");
        assert_eq!(untouched, ("Ziel B".to_string(), 1, 0));

        let own = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/coachees/coachee-own-x",
                &coach_a,
                None,
            ))
            .await
            .expect("own coachee");
        assert_eq!(own.status(), StatusCode::OK);
        let own = to_json(own).await;
        let own_sessions = own["sessions"].as_array().expect("sessions");
        assert_eq!(own_sessions.len(), 1);
        assert_eq!(own_sessions[0]["id"], "own-sa");

        let overview = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/overview",
                &coach_a,
                None,
            ))
            .await
            .expect("overview a");
        let overview = to_json(overview).await;
        let coaches: Vec<&str> = overview["coaches"]
            .as_array()
            .expect("coaches")
            .iter()
            .filter_map(|c| c["id"].as_str())
            .collect();
        assert_eq!(coaches, vec!["coach-own-a"]);
        let recent: Vec<&str> = overview["recent_sessions"]
            .as_array()
            .expect("recent")
            .iter()
            .filter_map(|s| s["id"].as_str())
            .collect();
        assert_eq!(recent, vec!["own-sa"]);

        let all_for_coach = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/appointments?scope=all",
                &coach_a,
                None,
            ))
            .await
            .expect("appointments a");
        assert_eq!(
            to_json(all_for_coach).await["appointments"]
                .as_array()
                .map(Vec::len),
            Some(0)
        );

        let owner_view = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/coachees/coachee-own-y",
                &owner,
                None,
            ))
            .await
            .expect("owner coachee");
        assert_eq!(owner_view.status(), StatusCode::OK);
        let owner_view = to_json(owner_view).await;
        assert_eq!(owner_view["goals"].as_array().map(Vec::len), Some(1));
        assert_eq!(owner_view["sessions"].as_array().map(Vec::len), Some(1));
        assert_eq!(owner_view["appointments"].as_array().map(Vec::len), Some(1));

        for (method, path, body) in [
            (
                Method::PATCH,
                format!("/api/coaching/platform/appointments/{appointment_id}"),
                json!({ "status": "done" }),
            ),
            (
                Method::PATCH,
                format!("/api/coaching/platform/goals/{goal_id}"),
                json!({ "title": "Ziel B neu" }),
            ),
            (
                Method::PATCH,
                format!("/api/coaching/platform/notes/{note_id}"),
                json!({ "content": "Notiz B neu" }),
            ),
        ] {
            assert_eq!(
                status_of(
                    &app,
                    authenticated_request(method, &path, &coach_b, Some(body))
                )
                .await,
                StatusCode::OK,
                "{path} als eigener Coach"
            );
        }
        let own_changes: (String, String, String) = sqlx::query_as(
            "SELECT (SELECT status FROM coaching.appointments WHERE id=$1), \
                    (SELECT title FROM coaching.goals WHERE id=$2), \
                    (SELECT content FROM coaching.session_notes WHERE id=$3)",
        )
        .bind(&appointment_id)
        .bind(&goal_id)
        .bind(&note_id)
        .fetch_one(&pool)
        .await
        .expect("own changes");
        assert_eq!(
            own_changes,
            (
                "done".to_string(),
                "Ziel B neu".to_string(),
                "Notiz B neu".to_string()
            )
        );
    }

    #[tokio::test]
    async fn coachee_list_shows_coach_only_coachees_with_own_sessions() {
        let (_db, state) = test_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830701");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "coach-list-a", 830701, "List Coach A").await;
        seed_coach(&pool, "coach-list-b", 830702, "List Coach B").await;
        seed_coachee(&pool, "coachee-list-x", 820701, "Liste X").await;
        seed_coachee(&pool, "coachee-list-y", 820702, "Liste Y").await;
        seed_coachee(&pool, "coachee-list-z", 820703, "Liste Z").await;
        for (id, coach_id, player, coachee_id) in [
            ("list-s1", "coach-list-a", 820701, Some("coachee-list-x")),
            ("list-s2", "830701", 820701, None),
            ("list-s3", "coach-list-b", 820701, Some("coachee-list-x")),
            ("list-s4", "830702", 820702, None),
        ] {
            seed_session(
                &pool,
                SeedSession {
                    id,
                    coach_id,
                    player,
                    coachee_id,
                    status: "completed",
                    started_at: Some("2026-11-20T10:00:00Z"),
                    created_at: "2026-11-20T09:00:00Z",
                },
            )
            .await;
        }

        let listed = |body: Value| -> Vec<(String, i64)> {
            let mut rows: Vec<(String, i64)> = body["coachees"]
                .as_array()
                .expect("coachees")
                .iter()
                .map(|c| {
                    (
                        c["id"].as_str().unwrap_or_default().to_string(),
                        c["sessions"].as_i64().unwrap_or(-1),
                    )
                })
                .collect();
            rows.sort();
            rows
        };
        let own = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/coachees",
                &coach_a,
                None,
            ))
            .await
            .expect("coach list");
        assert_eq!(own.status(), StatusCode::OK);
        assert_eq!(
            listed(to_json(own).await),
            vec![("coachee-list-x".to_string(), 2)]
        );

        let all = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/coachees",
                &owner,
                None,
            ))
            .await
            .expect("owner list");
        assert_eq!(all.status(), StatusCode::OK);
        assert_eq!(
            listed(to_json(all).await),
            vec![
                ("coachee-list-x".to_string(), 3),
                ("coachee-list-y".to_string(), 1),
                ("coachee-list-z".to_string(), 0),
            ]
        );
    }

    const PRECHECK_ACCOUNT: i64 = 4242;
    const PRECHECK_THROTTLED_ACCOUNT: i64 = 4243;

    async fn spawn_deadlock_api() -> String {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("deadlock api listener");
        let addr = listener.local_addr().expect("deadlock api addr");
        let app = axum::Router::new()
            .route(
                "/v1/players/{account_id}/match-history",
                axum::routing::get(
                    |axum::extract::Path(account_id): axum::extract::Path<i64>| async move {
                        if account_id == PRECHECK_THROTTLED_ACCOUNT {
                            return (StatusCode::TOO_MANY_REQUESTS, axum::Json(json!([])));
                        }
                        if account_id != PRECHECK_ACCOUNT {
                            return (StatusCode::NOT_FOUND, axum::Json(json!([])));
                        }
                        let entry = |hero_id: i64, start: i64, k: i64, d: i64, a: i64, outcome: i64| {
                            json!({
                                "account_id": PRECHECK_ACCOUNT, "match_id": start, "hero_id": hero_id,
                                "hero_level": 30, "start_time": start, "game_mode": 1, "match_mode": 4,
                                "player_team": 0, "player_kills": k, "player_deaths": d,
                                "player_assists": a, "denies": 0, "net_worth": 0, "last_hits": 0,
                                "match_duration_s": 1800, "match_result": 0,
                                "objectives_mask_team0": 0, "objectives_mask_team1": 0,
                                "player_match_outcome": outcome
                            })
                        };
                        (
                            StatusCode::OK,
                            axum::Json(json!([
                                entry(1, 1_764_000_000, 2, 4, 6, 2),
                                entry(7, 1_764_100_000, 10, 2, 8, 1),
                                entry(7, 1_764_200_000, 6, 3, 9, 5),
                                entry(99, 1_764_300_000, 4, 3, 3, 1)
                            ])),
                        )
                    },
                ),
            )
            .route(
                "/v1/assets/heroes",
                axum::routing::get(|| async {
                    axum::Json(json!([
                        { "id": 1, "name": "Infernus" },
                        { "id": 7, "name": "Wraith" }
                    ]))
                }),
            );
        tokio::spawn(async move {
            axum::serve(listener, app)
                .await
                .expect("deadlock api server");
        });
        format!("http://{addr}/v1")
    }

    async fn seed_precheck_player(
        pool: &sqlx::PgPool,
        bot_request_id: i32,
        discord_id: i64,
        account: Option<i64>,
    ) {
        sqlx::query(
            "INSERT INTO coaching.requests (request_uid, bot_request_id, discord_user_id, rank, subrank, status, created_at) \
             VALUES ($1, $2, $3, 'Archon', '1', 'analyzed', now())",
        )
        .bind(format!("bot:{bot_request_id}"))
        .bind(bot_request_id)
        .bind(discord_id)
        .execute(pool)
        .await
        .expect("seed precheck request");
        let Some(account) = account else {
            return;
        };
        sqlx::query(
            "INSERT INTO core.users (discord_id, username) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        )
        .bind(discord_id)
        .bind(format!("user-{discord_id}"))
        .execute(pool)
        .await
        .expect("core user");
        sqlx::query(
            "INSERT INTO core.steam_links \
             (discord_id, steam_id, steam_id64, verified, primary_account, updated_at) \
             VALUES ($1, $2, $3, TRUE, TRUE, now())",
        )
        .bind(discord_id)
        .bind(format!("steam-{discord_id}"))
        .bind(76_561_197_960_265_728_i64 + account)
        .execute(pool)
        .await
        .expect("steam link");
    }

    async fn precheck_state() -> (dl_central_db::TestDb, AppState) {
        let base = spawn_deadlock_api().await;
        test_state_with(
            move |cfg| {
                cfg.deadlock_api_base = base;
                cfg.deadlock_api_timeout_ms = 5_000;
            },
            std::time::Duration::from_secs(20),
        )
        .await
    }

    #[tokio::test]
    async fn precheck_of_taken_request_is_limited_to_its_coach_and_owner() {
        let (_db, state) = precheck_state().await;
        let pool = state.pool.clone();
        let coach_a = user_token(&state, "830821");
        let coach_b = user_token(&state, "830822");
        let owner = user_token(&state, "662995601738170389");
        let app = router(state);
        seed_coach(&pool, "scope-a", 830821, "Scope A").await;
        seed_coach(&pool, "scope-b", 830822, "Scope B").await;
        seed_precheck_player(&pool, 7811, 820821, None).await;
        seed_precheck_player(&pool, 7812, 820822, None).await;
        sqlx::query("UPDATE coaching.requests SET status = 'matched' WHERE bot_request_id = 7811")
            .execute(&pool)
            .await
            .expect("matched request");
        sqlx::query(
            "INSERT INTO coaching.sessions (id, request_uid, bot_request_id, coach_id, discord_user_id, status, created_at) \
             VALUES ('scope-s1', 'bot:7811', 7811, 'scope-a', 820821, 'active', now())",
        )
        .execute(&pool)
        .await
        .expect("scope session");

        for (uri, token, expected) in [
            (
                "/api/coaching/platform/requests/7811/precheck",
                &coach_a,
                StatusCode::OK,
            ),
            (
                "/api/coaching/platform/requests/7811/precheck",
                &owner,
                StatusCode::OK,
            ),
            (
                "/api/coaching/platform/requests/7811/precheck",
                &coach_b,
                StatusCode::FORBIDDEN,
            ),
            (
                "/api/coaching/platform/requests/7812/precheck",
                &coach_b,
                StatusCode::OK,
            ),
            (
                "/api/coaching/platform/requests/7899/precheck",
                &coach_b,
                StatusCode::NOT_FOUND,
            ),
        ] {
            assert_eq!(
                status_of(&app, authenticated_request(Method::GET, uri, token, None)).await,
                expected,
                "{uri}"
            );
        }
    }

    #[tokio::test]
    async fn precheck_summarises_live_matches_for_coach_and_bot() {
        let (_db, state) = precheck_state().await;
        let pool = state.pool.clone();
        let coach = user_token(&state, "830801");
        let player = user_token(&state, "820801");
        let app = router(state);
        seed_coach(&pool, "coach-pre-a", 830801, "Pre Coach").await;
        seed_precheck_player(&pool, 7801, 820801, Some(PRECHECK_ACCOUNT)).await;
        seed_precheck_player(&pool, 7802, 820802, None).await;
        seed_precheck_player(&pool, 7803, 820803, Some(PRECHECK_THROTTLED_ACCOUNT)).await;

        let coach_view = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/requests/7801/precheck",
                &coach,
                None,
            ))
            .await
            .expect("coach precheck");
        assert_eq!(coach_view.status(), StatusCode::OK);
        let body = to_json(coach_view).await;
        assert_eq!(body["available"], true);
        assert_eq!(body["summary"]["matches"], 4);
        assert_eq!(body["summary"]["win_rate"], 0.667);
        assert_eq!(body["summary"]["avg_kda"], "5.5/3.0/6.5");
        assert_eq!(
            body["summary"]["top_heroes"],
            json!(["Wraith", "Held 99", "Infernus"])
        );
        let matches = body["matches"].as_array().expect("matches");
        assert_eq!(matches.len(), 4);
        assert_eq!(
            matches[0],
            json!({
                "hero": "Held 99",
                "result": "win",
                "kda": "4/3/3",
                "duration_s": 1800,
                "played_at": "2025-11-28T03:20:00+00:00"
            })
        );
        assert_eq!(matches[1]["result"], "not_scored");
        assert_eq!(matches[3]["hero"], "Infernus");
        assert_eq!(matches[3]["result"], "loss");

        let bot_view = app
            .clone()
            .oneshot(request(
                Method::GET,
                "/api/coaching/platform/internal/requests/7801/precheck",
                None,
            ))
            .await
            .expect("bot precheck");
        assert_eq!(bot_view.status(), StatusCode::OK);
        assert_eq!(to_json(bot_view).await, body);

        let unlinked = app
            .clone()
            .oneshot(authenticated_request(
                Method::GET,
                "/api/coaching/platform/requests/7802/precheck",
                &coach,
                None,
            ))
            .await
            .expect("unlinked precheck");
        assert_eq!(unlinked.status(), StatusCode::OK);
        assert_eq!(
            to_json(unlinked).await,
            json!({ "available": false, "summary": null, "matches": [] })
        );

        for (uri, token, expected) in [
            (
                "/api/coaching/platform/requests/7803/precheck",
                &coach,
                StatusCode::BAD_GATEWAY,
            ),
            (
                "/api/coaching/platform/requests/7999/precheck",
                &coach,
                StatusCode::NOT_FOUND,
            ),
            (
                "/api/coaching/platform/requests/7801/precheck",
                &player,
                StatusCode::FORBIDDEN,
            ),
        ] {
            assert_eq!(
                status_of(&app, authenticated_request(Method::GET, uri, token, None)).await,
                expected,
                "{uri}"
            );
        }
        let no_token = Request::builder()
            .method(Method::GET)
            .uri("/api/coaching/platform/internal/requests/7801/precheck")
            .header("Host", "deutsche-deadlock-community.de")
            .body(Body::empty())
            .expect("request");
        assert_ne!(status_of(&app, no_token).await, StatusCode::OK);
    }

    async fn table_writes(
        observer: &mut sqlx::PgConnection,
    ) -> std::collections::BTreeMap<String, (i64, i64, i64)> {
        sqlx::query("SELECT pg_stat_clear_snapshot()")
            .execute(&mut *observer)
            .await
            .expect("clear snapshot");
        sqlx::query_as::<_, (String, i64, i64, i64)>(
            "SELECT schemaname || '.' || relname, n_tup_ins, n_tup_upd, n_tup_del \
             FROM pg_stat_user_tables",
        )
        .fetch_all(&mut *observer)
        .await
        .expect("table stats")
        .into_iter()
        .map(|(table, ins, upd, del)| (table, (ins, upd, del)))
        .collect()
    }

    async fn fresh_pool(pool: &sqlx::PgPool) -> sqlx::PgPool {
        sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect_with((*pool.connect_options()).clone())
            .await
            .expect("fresh pool")
    }

    async fn insert_marker_and_wait(
        pool: &sqlx::PgPool,
        observer: &mut sqlx::PgConnection,
        marker: &str,
        marker_discord_id: i64,
        before: &std::collections::BTreeMap<String, (i64, i64, i64)>,
    ) -> std::collections::BTreeMap<String, (i64, i64, i64)> {
        let writer = fresh_pool(pool).await;
        seed_coachee(&writer, marker, marker_discord_id, marker).await;
        writer.close().await;
        let base = before.get("coaching.coachees").map_or(0, |v| v.0);
        for _ in 0..100 {
            let now = table_writes(observer).await;
            if now.get("coaching.coachees").map_or(0, |v| v.0) > base {
                return now;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        panic!("Kontrollschreibvorgang {marker} taucht nicht in pg_stat_user_tables auf");
    }

    #[tokio::test]
    async fn precheck_writes_nothing_to_the_database() {
        let (_db, state) = precheck_state().await;
        let pool = state.pool.clone();
        seed_coach(&pool, "coach-pre-w", 830901, "Write Coach").await;
        seed_precheck_player(&pool, 7901, 820901, Some(PRECHECK_ACCOUNT)).await;
        let coach = user_token(&state, "830901");
        let cfg = state.cfg.clone();
        let broker = state.discord_role_broker.clone();
        let mut observer =
            <sqlx::PgConnection as sqlx::Connection>::connect_with(&pool.connect_options())
                .await
                .expect("observer");

        let initial = table_writes(&mut observer).await;
        let baseline =
            insert_marker_and_wait(&pool, &mut observer, "marker-before", 829901, &initial).await;
        assert_eq!(
            baseline.get("coaching.coachees").map(|v| v.0),
            initial.get("coaching.coachees").map(|v| v.0 + 1),
            "Positivkontrolle"
        );

        let precheck_pool = fresh_pool(&pool).await;
        let precheck_app = router(AppState::for_test_pool_with_broker(
            precheck_pool.clone(),
            cfg,
            broker,
        ));
        for req in [
            authenticated_request(
                Method::GET,
                "/api/coaching/platform/requests/7901/precheck",
                &coach,
                None,
            ),
            request(
                Method::GET,
                "/api/coaching/platform/internal/requests/7901/precheck",
                None,
            ),
        ] {
            let response = precheck_app.clone().oneshot(req).await.expect("precheck");
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(to_json(response).await["summary"]["matches"], 4);
        }
        precheck_pool.close().await;

        let after =
            insert_marker_and_wait(&pool, &mut observer, "marker-after", 829902, &baseline).await;
        let changed: Vec<(String, (i64, i64, i64))> = after
            .iter()
            .filter_map(|(table, now)| {
                let before = baseline.get(table).copied().unwrap_or((0, 0, 0));
                let delta = (now.0 - before.0, now.1 - before.1, now.2 - before.2);
                (delta != (0, 0, 0)).then(|| (table.clone(), delta))
            })
            .collect();
        println!("pg_stat delta um den Pre-Check: {changed:?}");
        assert_eq!(changed, vec![("coaching.coachees".to_string(), (1, 0, 0))]);
    }

    async fn wrapped_session(state: &AppState, discord_id: i64) -> String {
        state
            .auth
            .create_session_jwt(
                &discord_id.to_string(),
                "wrapped-member",
                "user",
                Some("Wrapped Member"),
                None,
            )
            .expect("wrapped session")
    }

    async fn seed_wrapped_channels(pool: &sqlx::PgPool, guild: i64) {
        let snapshot: i64 = sqlx::query_scalar(
            "INSERT INTO server_config.live_snapshots (guild_id, captured_at, source) \
             VALUES ($1, now(), 'wrapped-test') RETURNING snapshot_id",
        )
        .bind(guild)
        .fetch_one(pool)
        .await
        .expect("snapshot");
        sqlx::query(
            "INSERT INTO server_config.live_snapshot_roles \
             (snapshot_id, captured_at, guild_id, role_id, name, permissions_bitmask, position) \
             VALUES ($1, now(), $2, $2, '@everyone', 1024, 0)",
        )
        .bind(snapshot)
        .bind(guild)
        .execute(pool)
        .await
        .expect("everyone role");
        for (channel, name) in [
            (930_101_i64, "wrapped-oeffentlich"),
            (930_102, "wrapped-geheim"),
        ] {
            sqlx::query(
                "INSERT INTO server_config.live_snapshot_channels \
                 (snapshot_id, captured_at, guild_id, channel_id, name, channel_type, position) \
                 VALUES ($1, now(), $2, $3, $4, 'text', 0)",
            )
            .bind(snapshot)
            .bind(guild)
            .bind(channel)
            .bind(name)
            .execute(pool)
            .await
            .expect("snapshot channel");
        }
        sqlx::query(
            "INSERT INTO server_config.live_snapshot_permission_overwrites \
             (snapshot_id, captured_at, guild_id, channel_id, target_type, target_id, allow_bits, deny_bits) \
             VALUES ($1, now(), $2, 930102, 'role', $2, 0, 1024)",
        )
        .bind(snapshot)
        .bind(guild)
        .execute(pool)
        .await
        .expect("private overwrite");
    }

    async fn seed_wrapped_activity(pool: &sqlx::PgPool, guild: i64) {
        for (id, user, name) in [
            (930_001_i64, 930_001_i64, "Wrapped Member"),
            (930_002, 930_002, "Widerspruch"),
            (930_003, 930_003, "Mitspieler"),
        ] {
            sqlx::query("INSERT INTO core.users (discord_id, global_name) VALUES ($1, $2)")
                .bind(user)
                .bind(name)
                .execute(pool)
                .await
                .expect("user");
            sqlx::query(
                "INSERT INTO activity.voice_session_log \
                 (id, user_id, guild_id, channel_id, channel_name, started_at, ended_at, duration_seconds, points) \
                 VALUES ($1, $2, $3, 930201, 'Wrapped Lobby', '2026-06-01 10:00+00', '2026-06-01 11:00+00', 3600, 0)",
            )
            .bind(id)
            .bind(user)
            .bind(guild)
            .execute(pool)
            .await
            .expect("voice session");
        }
        sqlx::query("INSERT INTO core.user_privacy (user_id, opted_out) VALUES (930002, true)")
            .execute(pool)
            .await
            .expect("buddy opt-out");
        for (id, channel, messages) in [(930_301_i64, 930_101_i64, 5_i32), (930_302, 930_102, 50)] {
            sqlx::query(
                "INSERT INTO activity.text_conversation_log \
                 (id, user_id, guild_id, channel_id, started_at, ended_at, message_count, points) \
                 VALUES ($1, 930001, $2, $3, '2026-06-02 12:00+00', '2026-06-02 12:30+00', $4, 0)",
            )
            .bind(id)
            .bind(guild)
            .bind(channel)
            .bind(messages)
            .execute(pool)
            .await
            .expect("conversation");
        }
        sqlx::query(
            "INSERT INTO activity.message_activity (user_id, guild_id, message_count, last_message_at) \
             VALUES (930001, $1, 55, '2026-06-02 12:30+00')",
        )
        .bind(guild)
        .execute(pool)
        .await
        .expect("message activity");
    }

    #[tokio::test]
    async fn wrapped_me_ohne_session_ist_401() {
        let (_db, state) = test_state().await;
        let response = router(state)
            .oneshot(request(Method::GET, "/api/wrapped/me?year=2026", None))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn wrapped_me_widerspruch_liefert_nur_den_status_und_loescht_den_cache() {
        let (_db, state) = test_state().await;
        sqlx::query("INSERT INTO core.user_privacy (user_id, opted_out) VALUES (930001, true)")
            .execute(&state.pool)
            .await
            .expect("opt-out");
        sqlx::query(
            "INSERT INTO website_wrapped.payloads (discord_id, year, payload) \
             VALUES (930001, 2026, '{\"schema\":2,\"discord\":{}}')",
        )
        .execute(&state.pool)
        .await
        .expect("stale payload");
        let token = wrapped_session(&state, 930_001).await;
        let response = router(state.clone())
            .oneshot(authenticated_request(
                Method::GET,
                "/api/wrapped/me?year=2026",
                &token,
                None,
            ))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_json(response).await,
            json!({ "schema": 2, "year": 2026, "state": "opted_out" })
        );
        let cached: i64 = sqlx::query_scalar("SELECT count(*) FROM website_wrapped.payloads")
            .fetch_one(&state.pool)
            .await
            .expect("cache count");
        assert_eq!(cached, 0);
    }

    #[tokio::test]
    async fn wrapped_cache_purge_loescht_abgelaufenes_und_widersprochene_personen() {
        let (_db, state) = test_state().await;
        sqlx::query("INSERT INTO core.users (discord_id, username) VALUES (930001, 'widerspruch')")
            .execute(&state.pool)
            .await
            .expect("user");
        sqlx::query("INSERT INTO core.user_privacy (user_id, opted_out) VALUES (930001, true)")
            .execute(&state.pool)
            .await
            .expect("opt-out");
        sqlx::query(
            "INSERT INTO core.steam_links \
             (discord_id, steam_id, steam_id64, verified, primary_account, updated_at) \
             VALUES (930001, '76561197960265829', NULL, TRUE, TRUE, now())",
        )
        .execute(&state.pool)
        .await
        .expect("steam link");
        sqlx::query(
            "INSERT INTO website_wrapped.payloads (discord_id, year, payload, person_ids, computed_at) VALUES \
             (930010, 2026, '{}', '{930003}', now()), \
             (930011, 2026, '{}', '{930001}', now()), \
             (930012, 2026, '{}', '{}', now() - interval '1 hour'), \
             (930001, 2026, '{}', '{}', now())",
        )
        .execute(&state.pool)
        .await
        .expect("payloads");
        sqlx::query(
            "INSERT INTO website_wrapped.match_history (account_id, year, matches, fetched_at) VALUES \
             (101, 2026, '[]', now()), (202, 2026, '[]', now()), \
             (303, 2026, '[]', now() - interval '8 days')",
        )
        .execute(&state.pool)
        .await
        .expect("match history");
        sqlx::query(
            "INSERT INTO website_wrapped.twitch_channels (discord_id, year, login, channels, computed_at) VALUES \
             (930010, 2026, 'fresh', '[]', now()), \
             (930012, 2026, 'stale', '[]', now() - interval '2 hours'), \
             (930001, 2026, 'gone', '[]', now())",
        )
        .execute(&state.pool)
        .await
        .expect("twitch channels");
        crate::wrapped::purge_cache(&state.pool)
            .await
            .expect("purge");
        let payloads: Vec<i64> = sqlx::query_scalar(
            "SELECT discord_id FROM website_wrapped.payloads ORDER BY discord_id",
        )
        .fetch_all(&state.pool)
        .await
        .expect("payload ids");
        assert_eq!(payloads, vec![930_010]);
        let channels: Vec<i64> = sqlx::query_scalar(
            "SELECT discord_id FROM website_wrapped.twitch_channels ORDER BY discord_id",
        )
        .fetch_all(&state.pool)
        .await
        .expect("channel ids");
        assert_eq!(channels, vec![930_010]);
        let accounts: Vec<i64> = sqlx::query_scalar(
            "SELECT account_id FROM website_wrapped.match_history ORDER BY account_id",
        )
        .fetch_all(&state.pool)
        .await
        .expect("match accounts");
        assert_eq!(accounts, vec![202]);
    }

    #[tokio::test]
    async fn wrapped_me_ohne_verknuepfungen_zeigt_keine_privaten_kanaele_und_keine_widersprecher() {
        let (_db, state) = test_state().await;
        let guild = crate::routes::platform::COMMUNITY_GUILD_ID as i64;
        seed_wrapped_channels(&state.pool, guild).await;
        seed_wrapped_activity(&state.pool, guild).await;
        let token = wrapped_session(&state, 930_001).await;
        let response = router(state.clone())
            .oneshot(authenticated_request(
                Method::GET,
                "/api/wrapped/me?year=2026",
                &token,
                None,
            ))
            .await
            .expect("response");
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_json(response).await;
        assert_eq!(body["schema"], 2);
        assert_eq!(body["links"], json!({ "twitch": false, "steam": false }));
        assert!(body["twitch"].is_null());
        assert!(body["deadlock"].is_null());
        assert_eq!(body["discord"]["voice"]["seconds"], 3600);
        assert_eq!(body["discord"]["text"]["messages"], 55);
        assert_eq!(
            body["discord"]["text"]["top_channels"],
            json!([{ "name": "wrapped-oeffentlich", "messages": 5 }])
        );
        let buddies: Vec<&str> = body["discord"]["voice"]["buddies"]
            .as_array()
            .expect("buddies")
            .iter()
            .filter_map(|b| b["name"].as_str())
            .collect();
        assert_eq!(buddies, vec!["Mitspieler"]);
        let raw = body.to_string();
        assert!(!raw.contains("wrapped-geheim"), "{raw}");
        assert!(!raw.contains("Widerspruch"), "{raw}");
    }
}
