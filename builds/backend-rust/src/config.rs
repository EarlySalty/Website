use std::{collections::BTreeSet, env, fmt::Debug, net::IpAddr, str::FromStr, sync::Mutex};

use anyhow::{bail, Context};
use tracing_subscriber::{filter::LevelFilter, EnvFilter};
use url::Url;

const DEFAULT_LOG_FILTER: &str = "info,sqlx=warn,reqwest=warn";
const MAX_TTL_SECONDS: i64 = 10 * 365 * 24 * 60 * 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SameSite {
    Lax,
    Strict,
    None,
}

impl SameSite {
    fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "lax" => Some(Self::Lax),
            "strict" => Some(Self::Strict),
            "none" => Some(Self::None),
            _ => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Lax => "Lax",
            Self::Strict => "Strict",
            Self::None => "None",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScrimBackendMode {
    Legacy,
    Proxy,
    Maintenance,
}

impl ScrimBackendMode {
    pub(crate) fn from_env_value(value: Option<String>) -> anyhow::Result<Self> {
        match value
            .as_deref()
            .unwrap_or("legacy")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "" | "legacy" => Ok(Self::Legacy),
            "proxy" => Ok(Self::Proxy),
            "maintenance" => Ok(Self::Maintenance),
            value => bail!("unknown SCRIM_BACKEND_MODE: {value}"),
        }
    }
}

/// Eine Discord-Application, die als Linked-Role-Provider auftritt.
///
/// Es gibt zwei davon: die Steam-App (Steam-Verknuepfung und Deadlock-Rang) und
/// die Creator-App (Twitch-Autorisierung im Creator-Programm). Beide haben
/// eigene Client-Credentials, ein eigenes Bot-Token und einen eigenen Callback.
///
/// `Debug` ist von Hand geschrieben: Secret und Bot-Token erscheinen nur als
/// vorhanden oder fehlend. Ein `?app` oder `?cfg` in einem kuenftigen
/// `tracing!`-Aufruf wuerde sie sonst ins Log schreiben.
#[derive(Clone, Default)]
pub struct DiscordLinkedRoleApp {
    pub client_id: Option<String>,
    pub client_secret: Option<String>,
    pub application_id: Option<String>,
    pub bot_token: Option<String>,
    pub callback_url: Option<String>,
}

impl std::fmt::Debug for DiscordLinkedRoleApp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DiscordLinkedRoleApp")
            .field("client_id", &self.client_id)
            .field(
                "client_secret",
                &self.client_secret.as_ref().map(|_| "<redacted>"),
            )
            .field("application_id", &self.application_id)
            .field("bot_token", &self.bot_token.as_ref().map(|_| "<redacted>"))
            .field("callback_url", &self.callback_url)
            .finish()
    }
}

impl DiscordLinkedRoleApp {
    /// Reicht fuer den OAuth-Flow: Login, Callback, Token-Tausch.
    pub fn is_configured(&self) -> bool {
        self.client_id.is_some() && self.client_secret.is_some() && self.application_id.is_some()
    }

    /// Reicht zusaetzlich fuer die Metadata-Registrierung — die laeuft mit dem
    /// Bot-Token der App. Ohne diese Unterscheidung meldet der Sammel-Endpunkt
    /// eine App ohne Bot-Token als "konfiguriert" und scheitert dann mit 503,
    /// obwohl schlicht ein Wert fehlt.
    pub fn can_register_metadata(&self) -> bool {
        self.is_configured() && self.bot_token.is_some()
    }
}

#[derive(Clone, Debug)]
pub struct Config {
    pub host: String,
    pub port: u16,
    pub auth_cookie_name: String,
    pub pre_auth_cookie_name: String,
    pub session_ttl_seconds: i64,
    pub pre_auth_ttl_seconds: i64,
    pub session_audience: String,
    pub session_issuer: String,
    pub cookie_secure: Option<bool>,
    pub cookie_domain: Option<String>,
    pub ddc_cookie_domain: String,
    pub cookie_path: String,
    pub cookie_samesite: SameSite,
    pub auth_public_callback_url: Option<String>,
    pub dashboard_internal_api_base: String,
    pub twitch_internal_api_base: String,
    pub twitch_internal_api_timeout_ms: u64,
    pub master_broker_base: String,
    pub master_broker_token: Option<String>,
    pub scrim_guild_id: u64,
    pub scrim_signup_role_id: Option<i64>,
    pub scrim_reserve_role_id: Option<i64>,
    pub ddl_creator_role_id: Option<u64>,
    pub youtube_api_key: Option<String>,
    pub auth_session_secret: Option<String>,
    pub discord_api_base: String,
    pub discord_oauth_authorize_base: String,
    /// Bot-Token des Hauptbots — von der Video-Ingest-Pipeline genutzt.
    pub discord_bot_token: Option<String>,
    pub discord_steam_app: DiscordLinkedRoleApp,
    pub discord_creator_app: DiscordLinkedRoleApp,
    pub linked_role_steam_link_url: String,
    pub linked_role_twitch_auth_url: String,
    pub linked_role_creator_info_url: String,
    pub twitch_analytics_dsn: Option<String>,
    pub twitch_analytics_acquire_timeout_ms: u64,
    pub twitch_analytics_statement_timeout_ms: u64,
    pub brain_pg_socket_dir: String,
    pub brain_pg_port: u16,
    pub brain_pg_user: String,
    pub brain_pg_acquire_timeout_ms: u64,
    pub brain_pg_statement_timeout_ms: u64,
    pub discord_role_connection_cookie_name: String,
    pub discord_role_connection_sync_worker_enabled: bool,
    pub discord_role_connection_sync_interval_seconds: u64,
    /// Abstand, in dem der Worker die aktiven Creator-Tokens von selbst zum
    /// Abgleich einstellt. Fuer Creator gibt es keinen DB-Trigger, weil die
    /// Quelldaten in der Twitch-Datenbank liegen.
    pub discord_role_connection_creator_reconcile_seconds: u64,
    pub db_master_key_v1: Option<String>,
    pub scrim_backend_mode: ScrimBackendMode,
    pub scrim_turnier_base: String,
    pub scrim_turnier_token: Option<String>,
    pub scrim_ai_base: String,
    pub scrim_ai_token: Option<String>,
    pub scrim_upstream_timeout_ms: u64,
    pub scrim_substitute_sweep_interval_seconds: u64,
    pub scrim_announce_channel_id: u64,
    pub coaching_owner_discord_ids: Vec<i64>,
    pub deadlock_api_base: String,
    pub deadlock_api_timeout_ms: u64,
    pub agent_issuer_timeout_ms: u64,
}

impl Config {
    #[cfg(test)]
    pub fn from_env() -> Self {
        Self::try_from_env().expect("valid environment configuration")
    }

    pub fn try_from_env() -> anyhow::Result<Self> {
        let scrim_backend_mode =
            ScrimBackendMode::from_env_value(required_env("SCRIM_BACKEND_MODE")?)?;
        let coaching_owner_discord_ids =
            owner_discord_ids(required_env("COACHING_OWNER_DISCORD_IDS")?.as_deref())?;
        required_env("DEADLOCK_CENTRAL_DSN")?;
        let scrim_turnier_base = scrim_base(
            scrim_backend_mode,
            "TURNIER_INTERNAL_API_BASE_URL",
            env::var("TURNIER_INTERNAL_API_BASE_URL"),
            "http://127.0.0.1:8900",
        )?;
        let scrim_ai_base = scrim_base(
            scrim_backend_mode,
            "DL_SCRIM_LAGEBILD_INTERNAL_BASE_URL",
            env::var("DL_SCRIM_LAGEBILD_INTERNAL_BASE_URL"),
            "http://127.0.0.1:8770",
        )?;
        let cookie_secure = cookie_secure_setting(
            env::var("AUTH_COOKIE_SECURE"),
            env::var("AUTH_INSECURE_COOKIE"),
        );
        Self {
            host: env_or("WEBSITE_BACKEND_HOST", "127.0.0.1"),
            port: positive_env("WEBSITE_BACKEND_PORT", 8772),
            auth_cookie_name: cookie_name_env("AUTH_COOKIE_NAME", "ddc_session"),
            pre_auth_cookie_name: cookie_name_env("AUTH_PRE_AUTH_COOKIE_NAME", "ddc_pre_auth"),
            session_ttl_seconds: ttl_env("AUTH_SESSION_TTL_SECONDS", 30 * 24 * 60 * 60),
            pre_auth_ttl_seconds: ttl_env("AUTH_PRE_AUTH_TTL_SECONDS", 600),
            session_audience: env_or("AUTH_SESSION_AUDIENCE", "ddc-web"),
            session_issuer: env_or("AUTH_SESSION_ISSUER", "ddc-auth"),
            cookie_secure,
            cookie_domain: cookie_domain_setting(
                "AUTH_COOKIE_DOMAIN",
                env_text("AUTH_COOKIE_DOMAIN"),
            ),
            ddc_cookie_domain: cookie_domain_setting(
                "AUTH_DDC_COOKIE_DOMAIN",
                env_text("AUTH_DDC_COOKIE_DOMAIN"),
            )
            .unwrap_or_else(|| "deutsche-deadlock-community.de".to_string()),
            cookie_path: accepted(
                "AUTH_COOKIE_PATH",
                first_env(&["AUTH_COOKIE_PATH"]),
                is_cookie_path,
            )
            .unwrap_or_else(|| "/".to_string()),
            cookie_samesite: same_site_setting(env::var("AUTH_COOKIE_SAMESITE"), cookie_secure),
            auth_public_callback_url: url_from(&first_env, &["AUTH_PUBLIC_CALLBACK_URL"]),
            dashboard_internal_api_base: url_env(
                "DASHBOARD_INTERNAL_API_BASE",
                "http://127.0.0.1:8766",
            ),
            twitch_internal_api_base: url_env("TWITCH_INTERNAL_API_BASE", "http://127.0.0.1:8776"),
            twitch_internal_api_timeout_ms: positive_env("TWITCH_INTERNAL_API_TIMEOUT_MS", 8_000),
            master_broker_base: url_env("MASTER_BROKER_BASE", "http://127.0.0.1:8770"),
            master_broker_token: first_env(&[
                "MASTER_BROKER_TOKEN",
                "MAIN_BOT_INTERNAL_TOKEN",
                "TWITCH_INTERNAL_API_TOKEN",
            ]),
            scrim_guild_id: positive_env("SCRIM_GUILD_ID", 1_289_721_245_281_292_288),
            scrim_signup_role_id: switchable_id(
                "SCRIM_SIGNUP_ROLE_ID",
                env::var("SCRIM_SIGNUP_ROLE_ID"),
                1_520_849_762_851_618_817,
            ),
            scrim_reserve_role_id: switchable_id(
                "SCRIM_RESERVE_ROLE_ID",
                env::var("SCRIM_RESERVE_ROLE_ID"),
                1_523_803_562_306_703_430,
            ),
            ddl_creator_role_id: env_value(
                "DDL_CREATOR_ROLE_ID",
                env::var("DDL_CREATOR_ROLE_ID"),
                None,
                |v| positive(v).map(Some),
            ),
            youtube_api_key: first_env(&["YOUTUBE_API_KEY"]),
            auth_session_secret: first_env(&[
                "AUTH_SESSION_SECRET",
                "JWT_SECRET",
                "SESSIONS_ENCRYPTION_KEY",
            ]),
            discord_api_base: url_env("DISCORD_API_BASE", "https://discord.com/api/v10"),
            discord_oauth_authorize_base: url_from(
                &first_env,
                &["DISCORD_OAUTH_AUTHORIZE_BASE", "DISCORD_AUTHORIZE_BASE"],
            )
            .unwrap_or_else(|| "https://discord.com/oauth2/authorize".to_string()),
            discord_bot_token: first_env(&[
                "DISCORD_ROLE_CONNECTION_BOT_TOKEN",
                "DISCORD_BOT_TOKEN",
                "DISCORD_TOKEN",
                "BOT_TOKEN",
            ]),
            discord_steam_app: steam_app_from_env(),
            // Creator-App: bewusst ohne Fallback. Fehlen die Werte, meldet der
            // Provider "nicht konfiguriert" statt versehentlich die Steam-App zu
            // benutzen.
            discord_creator_app: DiscordLinkedRoleApp {
                client_id: first_env(&["DISCORD_CREATOR_CLIENT_ID", "DISCORD_CREATOR_APP_ID"]),
                client_secret: first_env(&["DISCORD_CREATOR_CLIENT_SECRET"]),
                application_id: first_env(&["DISCORD_CREATOR_APP_ID", "DISCORD_CREATOR_CLIENT_ID"]),
                bot_token: first_env(&["DISCORD_CREATOR_BOT_TOKEN"]),
                callback_url: url_from(&first_env, &["DISCORD_CREATOR_CALLBACK_URL"]),
            },
            linked_role_steam_link_url: url_env(
                "LINKED_ROLE_STEAM_LINK_URL",
                "https://discord.com/channels/1289721245281292288/1398021105339334666",
            ),
            linked_role_twitch_auth_url: url_env(
                "LINKED_ROLE_TWITCH_AUTH_URL",
                "https://deutsche-deadlock-community.de/twitch/raid/auth",
            ),
            // Wer im Creator-Programm noch gar nicht auftaucht, kann den
            // Partner-Flow des Twitch-Bots nicht betreten: dessen Login-Gate
            // laesst nur eingetragene Partner durch und schickt alle anderen
            // im Kreis. Deshalb geht dieser Fall auf die Streamer-Seite, die
            // den Weg ins Programm erklaert.
            linked_role_creator_info_url: url_env(
                "LINKED_ROLE_CREATOR_INFO_URL",
                "https://deutsche-deadlock-community.de/streamer",
            ),
            twitch_analytics_dsn: first_env(&["TWITCH_ANALYTICS_DSN"]),
            twitch_analytics_acquire_timeout_ms: positive_env(
                "TWITCH_ANALYTICS_ACQUIRE_TIMEOUT_MS",
                5_000,
            ),
            twitch_analytics_statement_timeout_ms: positive_env(
                "TWITCH_ANALYTICS_STATEMENT_TIMEOUT_MS",
                5_000,
            ),
            brain_pg_socket_dir: env_or("BRAIN_PG_SOCKET_DIR", "/run/deadlock-brain-postgresql"),
            brain_pg_port: positive_env("BRAIN_PG_PORT", 5446),
            brain_pg_user: env_or("BRAIN_PG_READONLY_USER", "brain_readonly"),
            brain_pg_acquire_timeout_ms: positive_env("BRAIN_PG_ACQUIRE_TIMEOUT_MS", 5_000),
            brain_pg_statement_timeout_ms: positive_env("BRAIN_PG_STATEMENT_TIMEOUT_MS", 5_000),
            discord_role_connection_cookie_name: cookie_name_env(
                "DISCORD_ROLE_CONNECTION_STATE_COOKIE_NAME",
                "ddc_role_connection_state",
            ),
            discord_role_connection_sync_worker_enabled: env_value(
                "DISCORD_ROLE_CONNECTION_SYNC_WORKER_ENABLED",
                env::var("DISCORD_ROLE_CONNECTION_SYNC_WORKER_ENABLED"),
                true,
                flag,
            ),
            discord_role_connection_sync_interval_seconds: positive_env(
                "DISCORD_ROLE_CONNECTION_SYNC_INTERVAL_SECONDS",
                30,
            ),
            discord_role_connection_creator_reconcile_seconds: positive_env(
                "DISCORD_ROLE_CONNECTION_CREATOR_RECONCILE_SECONDS",
                3600,
            ),
            db_master_key_v1: first_env(&["DB_MASTER_KEY_V1"]),
            scrim_backend_mode,
            scrim_turnier_base,
            scrim_turnier_token: first_env(&["TURNIER_INTERNAL_API_TOKEN"]),
            scrim_ai_base,
            scrim_ai_token: first_env(&["TURNIER_INTERNAL_API_TOKEN"]),
            scrim_upstream_timeout_ms: positive_env("SCRIM_UPSTREAM_TIMEOUT_MS", 3_000),
            scrim_substitute_sweep_interval_seconds: positive_env(
                "SCRIM_SUBSTITUTE_SWEEP_INTERVAL_SECONDS",
                600,
            ),
            scrim_announce_channel_id: positive_env(
                "SCRIM_ANNOUNCE_CHANNEL_ID",
                1_520_842_755_037_855_975,
            ),
            coaching_owner_discord_ids,
            deadlock_api_base: url_env("DEADLOCK_API_BASE", "http://127.0.0.1:8794/website/v1"),
            deadlock_api_timeout_ms: positive_env("DEADLOCK_API_TIMEOUT_MS", 8_000),
            agent_issuer_timeout_ms: positive_env("AGENT_ISSUER_TIMEOUT_MS", 3_000),
        }
        .tap_validate()
    }

    fn tap_validate(self) -> anyhow::Result<Self> {
        self.validate_startup()?;
        Ok(self)
    }

    pub fn validate_startup(&self) -> anyhow::Result<()> {
        if self.scrim_backend_mode == ScrimBackendMode::Proxy {
            self.validate_scrim_proxy()?;
        }
        Ok(())
    }

    pub fn validate_scrim_proxy(&self) -> anyhow::Result<()> {
        validate_loopback_http_origin("TURNIER_INTERNAL_API_BASE_URL", &self.scrim_turnier_base)?;
        validate_loopback_http_origin("DL_SCRIM_LAGEBILD_INTERNAL_BASE_URL", &self.scrim_ai_base)?;
        require_token(
            "TURNIER_INTERNAL_API_TOKEN",
            self.scrim_turnier_token.as_deref(),
        )?;
        require_token("TURNIER_INTERNAL_API_TOKEN", self.scrim_ai_token.as_deref())?;
        Ok(())
    }
}

fn validate_loopback_http_origin(name: &str, value: &str) -> anyhow::Result<()> {
    let url = Url::parse(value).with_context(|| format!("{name} is not a valid URL"))?;
    if url.scheme() != "http" {
        bail!("{name} must use http for loopback-only internal traffic");
    }
    if !url.username().is_empty() || url.password().is_some() {
        bail!("{name} must not include credentials");
    }
    if url.query().is_some() || url.fragment().is_some() || !matches!(url.path(), "" | "/") {
        bail!("{name} must be an origin without path, query, or fragment");
    }
    let host = url
        .host_str()
        .ok_or_else(|| anyhow::anyhow!("{name} must include a host"))?;
    if host.eq_ignore_ascii_case("localhost") {
        return Ok(());
    }
    let ip: IpAddr = host
        .parse()
        .with_context(|| format!("{name} host must be localhost or a loopback IP"))?;
    if !ip.is_loopback() {
        bail!("{name} host must be loopback");
    }
    Ok(())
}

fn require_token(name: &str, value: Option<&str>) -> anyhow::Result<()> {
    if value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .is_none()
    {
        bail!("{name} is required in SCRIM_BACKEND_MODE=proxy");
    }
    Ok(())
}

/// Zugangsdaten der Steam-Application: entweder ganz aus den eigenen
/// `DISCORD_STEAM_*`-Variablen oder ganz aus der alten Master-Application.
///
/// Keine Mischung pro Feld. Wer beim Anlegen der dedizierten App nur die
/// Application-ID hinterlegt, bekaeme sonst die Client-ID der neuen App mit dem
/// Secret der alten: jeder Token-Tausch scheitert dann mit `invalid_client`, und
/// die bereits live laufende Steam-Verknuepfung ist tot. Lieber laut unvollstaendig
/// ("nicht konfiguriert") als leise falsch.
fn steam_app_from_env() -> DiscordLinkedRoleApp {
    steam_app_with(first_env)
}

fn steam_app_with(lookup: impl Fn(&[&str]) -> Option<String>) -> DiscordLinkedRoleApp {
    // Nur Identitaets-Variablen loesen den Wechsel aus. Die Callback-URL gehoert
    // nicht dazu: sie sagt nichts darueber, welche Application gemeint ist, wird
    // aber vom Startskript immer gesetzt — als Ausloeser wuerde sie die Steam-App
    // auf eine leere "eigene App" umschalten und den live laufenden Flow toeten.
    const IDENTITY: [&str; 4] = [
        "DISCORD_STEAM_CLIENT_ID",
        "DISCORD_STEAM_APP_ID",
        "DISCORD_STEAM_CLIENT_SECRET",
        "DISCORD_STEAM_BOT_TOKEN",
    ];
    // Die Callback-URL steht ausserhalb der Fallunterscheidung: sie haengt an der
    // oeffentlichen Route, nicht an den Zugangsdaten.
    let callback_url = url_from(
        &lookup,
        &[
            "DISCORD_STEAM_CALLBACK_URL",
            "DISCORD_ROLE_CONNECTION_CALLBACK_URL",
        ],
    );
    if IDENTITY.iter().any(|name| lookup(&[name]).is_some()) {
        return DiscordLinkedRoleApp {
            client_id: lookup(&["DISCORD_STEAM_CLIENT_ID", "DISCORD_STEAM_APP_ID"]),
            client_secret: lookup(&["DISCORD_STEAM_CLIENT_SECRET"]),
            application_id: lookup(&["DISCORD_STEAM_APP_ID", "DISCORD_STEAM_CLIENT_ID"]),
            bot_token: lookup(&["DISCORD_STEAM_BOT_TOKEN"]),
            callback_url,
        };
    }
    // Solange keine eigene App hinterlegt ist, laeuft der Steam-Provider
    // unveraendert auf der alten Application weiter.
    DiscordLinkedRoleApp {
        client_id: lookup(&["DISCORD_OAUTH_CLIENT_ID", "DISCORD_CLIENT_ID"]),
        client_secret: lookup(&["DISCORD_OAUTH_CLIENT_SECRET", "DISCORD_CLIENT_SECRET"]),
        application_id: lookup(&[
            "DISCORD_APPLICATION_ID",
            "DISCORD_OAUTH_CLIENT_ID",
            "DISCORD_CLIENT_ID",
        ]),
        bot_token: lookup(&[
            "DISCORD_ROLE_CONNECTION_BOT_TOKEN",
            "DISCORD_BOT_TOKEN",
            "DISCORD_TOKEN",
            "BOT_TOKEN",
        ]),
        callback_url,
    }
}

pub fn first_env(names: &[&str]) -> Option<String> {
    names.iter().find_map(|name| {
        env_text(name)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    })
}

pub fn env_text(name: &str) -> Option<String> {
    readable(name, env::var(name))
}

fn readable(name: &str, raw: Result<String, env::VarError>) -> Option<String> {
    static REPORTED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
    match raw {
        Ok(value) => Some(value),
        Err(env::VarError::NotPresent) => None,
        Err(env::VarError::NotUnicode(_)) => {
            let first = REPORTED
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .insert(name.to_string());
            if first {
                tracing::warn!(key = name, "Konfigurationswert unlesbar und wird ignoriert");
            }
            None
        }
    }
}

fn required_env(name: &str) -> anyhow::Result<Option<String>> {
    required(name, env::var(name))
}

fn required(name: &str, raw: Result<String, env::VarError>) -> anyhow::Result<Option<String>> {
    match raw {
        Ok(value) => Ok(Some(value)),
        Err(env::VarError::NotPresent) => Ok(None),
        Err(env::VarError::NotUnicode(_)) => bail!("{name} is not valid UTF-8"),
    }
}

fn accepted(name: &str, value: Option<String>, valid: fn(&str) -> bool) -> Option<String> {
    let value = value?;
    if valid(&value) {
        return Some(value);
    }
    tracing::warn!(key = name, "Konfigurationswert ungültig und wird ignoriert");
    None
}

fn url_from(lookup: &impl Fn(&[&str]) -> Option<String>, names: &[&str]) -> Option<String> {
    let (name, value) = names
        .iter()
        .find_map(|name| lookup(&[name]).map(|value| (*name, value)))?;
    accepted(name, Some(value), is_http_url)
}

fn url_env(name: &str, default: &str) -> String {
    url_from(&first_env, &[name]).unwrap_or_else(|| default.to_string())
}

fn scrim_base(
    mode: ScrimBackendMode,
    name: &str,
    raw: Result<String, env::VarError>,
    default: &str,
) -> anyhow::Result<String> {
    let proxy = mode == ScrimBackendMode::Proxy;
    let raw = if proxy {
        required(name, raw)?
    } else {
        readable(name, raw)
    };
    let value = raw
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let value = if proxy {
        value
    } else {
        accepted(name, value, is_http_url)
    };
    Ok(value.unwrap_or_else(|| default.to_string()))
}

fn is_http_url(value: &str) -> bool {
    Url::parse(value)
        .is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
}

fn is_cookie_name(value: &str) -> bool {
    value
        .bytes()
        .all(|byte| byte.is_ascii_graphic() && !b"()<>@,;:\\\"/[]?={}".contains(&byte))
}

fn is_cookie_path(value: &str) -> bool {
    value.starts_with('/')
        && value
            .bytes()
            .all(|byte| byte != b';' && (byte == b' ' || byte.is_ascii_graphic()))
}

fn is_cookie_domain(value: &str) -> bool {
    value.split('.').all(|label| {
        !label.is_empty()
            && label
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    })
}

fn cookie_name_env(name: &str, default: &str) -> String {
    accepted(name, first_env(&[name]), is_cookie_name).unwrap_or_else(|| default.to_string())
}

fn cookie_domain_setting(name: &str, raw: Option<String>) -> Option<String> {
    let raw = raw.filter(|value| !value.trim().is_empty())?;
    accepted(name, Some(normalized_domain(&raw)), is_cookie_domain)
}

fn same_site_setting(raw: Result<String, env::VarError>, cookie_secure: Option<bool>) -> SameSite {
    let same_site = env_value("AUTH_COOKIE_SAMESITE", raw, SameSite::Lax, SameSite::parse);
    if same_site == SameSite::None && cookie_secure == Some(false) {
        tracing::warn!(
            key = "AUTH_COOKIE_SAMESITE",
            "SameSite=None ohne Secure: Browser verwerfen das Cookie"
        );
    }
    same_site
}

pub fn log_filter(raw: Result<String, env::VarError>) -> (EnvFilter, bool) {
    let parse = |directives: &str| {
        EnvFilter::builder()
            .with_default_directive(LevelFilter::ERROR.into())
            .parse(directives)
    };
    let fallback = || EnvFilter::new(DEFAULT_LOG_FILTER);
    match raw {
        Ok(raw) if raw.trim().is_empty() => (fallback(), false),
        Ok(raw) => match parse(&raw) {
            Ok(filter) => (filter, false),
            Err(_) => (fallback(), true),
        },
        Err(env::VarError::NotPresent) => (fallback(), false),
        Err(env::VarError::NotUnicode(_)) => (fallback(), true),
    }
}

const DEFAULT_COACHING_OWNER_DISCORD_IDS: &str = "662995601738170389";

fn owner_discord_ids(raw: Option<&str>) -> anyhow::Result<Vec<i64>> {
    discord_id_list(raw.unwrap_or(DEFAULT_COACHING_OWNER_DISCORD_IDS))
}

fn discord_id_list(raw: &str) -> anyhow::Result<Vec<i64>> {
    raw.split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(|part| {
            part.parse::<i64>()
                .ok()
                .filter(|id| *id > 0)
                .ok_or_else(|| {
                    anyhow::anyhow!("COACHING_OWNER_DISCORD_IDS: invalid Discord id {part:?}")
                })
        })
        .collect()
}

fn env_or(name: &str, fallback: &str) -> String {
    first_env(&[name]).unwrap_or_else(|| fallback.to_string())
}

fn normalized_domain(value: &str) -> String {
    value.trim().trim_start_matches('.').to_ascii_lowercase()
}

fn flag(value: &str) -> Option<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn cookie_secure_setting(
    explicit: Result<String, env::VarError>,
    insecure: Result<String, env::VarError>,
) -> Option<bool> {
    let explicit = env_value("AUTH_COOKIE_SECURE", explicit, None, |v| flag(v).map(Some));
    let insecure = env_value("AUTH_INSECURE_COOKIE", insecure, false, flag);
    explicit.or(insecure.then_some(false))
}

fn positive<T: FromStr + PartialOrd + Default>(value: &str) -> Option<T> {
    value
        .trim()
        .parse()
        .ok()
        .filter(|number| *number > T::default())
}

fn ttl(value: &str) -> Option<i64> {
    positive(value).filter(|seconds| *seconds <= MAX_TTL_SECONDS)
}

fn ttl_env(name: &str, default: i64) -> i64 {
    env_value(name, env::var(name), default, ttl)
}

fn positive_env<T: FromStr + PartialOrd + Default + Debug>(name: &str, default: T) -> T {
    env_value(name, env::var(name), default, positive)
}

fn env_value<T: Debug>(
    name: &str,
    raw: Result<String, env::VarError>,
    default: T,
    accept: impl FnOnce(&str) -> Option<T>,
) -> T {
    match raw {
        Err(env::VarError::NotPresent) => default,
        Err(env::VarError::NotUnicode(_)) => {
            tracing::warn!(
                key = name,
                ?default,
                "Konfigurationswert unlesbar, Standard wird genutzt"
            );
            default
        }
        Ok(raw) if raw.trim().is_empty() => default,
        Ok(raw) => accept(&raw).unwrap_or_else(|| {
            tracing::warn!(
                key = name,
                ?default,
                "Konfigurationswert ungültig, Standard wird genutzt"
            );
            default
        }),
    }
}

fn switchable_id(name: &str, raw: Result<String, env::VarError>, default: i64) -> Option<i64> {
    match raw {
        Ok(raw) if raw.trim().is_empty() => None,
        Ok(raw) => {
            let id = positive(&raw);
            if id.is_none() {
                tracing::warn!(key = name, "Konfigurationswert ungültig, Rolle deaktiviert");
            }
            id
        }
        unset => env_value(name, unset, Some(default), |_| None),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::{
        cookie_domain_setting, cookie_secure_setting, env_value, flag, is_cookie_name,
        is_cookie_path, log_filter, owner_discord_ids, positive, readable, required,
        same_site_setting, scrim_base, steam_app_with, switchable_id, ttl, url_from, Config,
        EnvFilter, SameSite, ScrimBackendMode, DEFAULT_LOG_FILTER,
    };
    use serial_test::serial;

    /// Nachschlag aus einer festen Tabelle statt aus der Prozess-Umgebung — die
    /// Tests laufen parallel, und `set_var` waere ein Rennen mit allen anderen.
    fn lookup_from<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&[&str]) -> Option<String> + 'a {
        move |names: &[&str]| {
            names.iter().find_map(|name| {
                pairs
                    .iter()
                    .find(|(key, _)| key == name)
                    .map(|(_, value)| (*value).to_string())
            })
        }
    }

    #[test]
    fn owner_ids_default_only_when_the_variable_is_unset() {
        assert_eq!(owner_discord_ids(None).ok(), Some(vec![662995601738170389]));
        assert_eq!(owner_discord_ids(Some("")).ok(), Some(Vec::new()));
        assert_eq!(owner_discord_ids(Some("  ")).ok(), Some(Vec::new()));
        assert_eq!(owner_discord_ids(Some(",")).ok(), Some(Vec::new()));
        assert_eq!(owner_discord_ids(Some(" 7, 8 ")).ok(), Some(vec![7, 8]));
        assert!(owner_discord_ids(Some("abc")).is_err());
        assert!(owner_discord_ids(Some("0")).is_err());
    }

    #[test]
    fn steam_app_mischt_die_eigene_app_nie_mit_der_master_app() {
        // Der gefaehrliche Zwischenzustand: die eigene Application ist angelegt,
        // aber noch nicht vollstaendig hinterlegt. Wuerde das Secret dabei aus der
        // Master-App kommen, waere die Kombination Client-ID neu + Secret alt —
        // jeder Token-Tausch scheitert mit invalid_client, und die live laufende
        // Steam-Verknuepfung ist tot. Also lieber unvollstaendig.
        let halb = steam_app_with(lookup_from(&[
            ("DISCORD_STEAM_APP_ID", "neu-1"),
            ("DISCORD_OAUTH_CLIENT_ID", "alt-1"),
            ("DISCORD_OAUTH_CLIENT_SECRET", "alt-secret"),
            ("DISCORD_TOKEN", "alt-bot"),
        ]));
        assert_eq!(halb.client_id.as_deref(), Some("neu-1"));
        assert_eq!(
            halb.client_secret, None,
            "das Secret der Master-App darf nicht zur neuen Client-ID gemischt werden"
        );
        assert!(
            !halb.is_configured(),
            "unvollstaendig muss unvollstaendig bleiben"
        );

        // Ohne jede eigene Variable bleibt der live laufende Steam-Flow auf der
        // alten Application.
        let master = steam_app_with(lookup_from(&[
            ("DISCORD_OAUTH_CLIENT_ID", "alt-1"),
            ("DISCORD_OAUTH_CLIENT_SECRET", "alt-secret"),
            ("DISCORD_TOKEN", "alt-bot"),
        ]));
        assert_eq!(master.client_id.as_deref(), Some("alt-1"));
        assert_eq!(master.client_secret.as_deref(), Some("alt-secret"));
        assert_eq!(master.bot_token.as_deref(), Some("alt-bot"));
        assert!(master.can_register_metadata());

        // Die Belegung, die das Startskript heute erzeugt: nur die Callback-URL.
        // Sie darf den Wechsel nicht ausloesen, sonst waere die Steam-App leer und
        // der live laufende Flow nach dem Restart tot — 503 im Login, NotConfigured
        // in jedem Push, und kein Dienst sieht dabei ungesund aus.
        let nur_callback = steam_app_with(lookup_from(&[
            ("DISCORD_STEAM_CALLBACK_URL", "https://example.test/steam"),
            ("DISCORD_OAUTH_CLIENT_ID", "alt-1"),
            ("DISCORD_OAUTH_CLIENT_SECRET", "alt-secret"),
            ("DISCORD_TOKEN", "alt-bot"),
        ]));
        assert_eq!(nur_callback.client_id.as_deref(), Some("alt-1"));
        assert_eq!(nur_callback.client_secret.as_deref(), Some("alt-secret"));
        assert_eq!(
            nur_callback.callback_url.as_deref(),
            Some("https://example.test/steam"),
            "die Callback-URL wirkt in beiden Zweigen"
        );
        assert!(
            nur_callback.can_register_metadata(),
            "eine gesetzte Callback-URL darf die Master-App nicht entwerten"
        );

        // Vollstaendig eigene App: kein Wert kommt mehr von der Master-App.
        let eigen = steam_app_with(lookup_from(&[
            ("DISCORD_STEAM_CLIENT_ID", "neu-1"),
            ("DISCORD_STEAM_APP_ID", "neu-1"),
            ("DISCORD_STEAM_CLIENT_SECRET", "neu-secret"),
            ("DISCORD_STEAM_BOT_TOKEN", "neu-bot"),
            ("DISCORD_OAUTH_CLIENT_SECRET", "alt-secret"),
            ("DISCORD_TOKEN", "alt-bot"),
        ]));
        assert_eq!(eigen.client_secret.as_deref(), Some("neu-secret"));
        assert_eq!(eigen.bot_token.as_deref(), Some("neu-bot"));
        assert!(eigen.can_register_metadata());
    }

    #[test]
    fn scrim_backend_mode_defaults_to_legacy_when_unset_or_empty() {
        assert_eq!(
            ScrimBackendMode::from_env_value(None).expect("unset mode"),
            ScrimBackendMode::Legacy
        );
        assert_eq!(
            ScrimBackendMode::from_env_value(Some("  ".into())).expect("empty mode"),
            ScrimBackendMode::Legacy
        );
    }

    #[test]
    #[serial]
    fn lagebild_token_uses_turnier_internal_api_token() {
        let previous_mode = std::env::var_os("SCRIM_BACKEND_MODE");
        let previous_token = std::env::var_os("TURNIER_INTERNAL_API_TOKEN");
        std::env::set_var("SCRIM_BACKEND_MODE", "legacy");
        std::env::set_var("TURNIER_INTERNAL_API_TOKEN", "shared-test-token");

        let config = Config::try_from_env();

        match previous_mode {
            Some(value) => std::env::set_var("SCRIM_BACKEND_MODE", value),
            None => std::env::remove_var("SCRIM_BACKEND_MODE"),
        }
        match previous_token {
            Some(value) => std::env::set_var("TURNIER_INTERNAL_API_TOKEN", value),
            None => std::env::remove_var("TURNIER_INTERNAL_API_TOKEN"),
        }

        let config = config.expect("valid legacy configuration");
        assert!(config.scrim_ai_token.as_deref() == Some("shared-test-token"));
    }

    #[derive(Clone, Default)]
    struct LogBuf(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);

    impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for LogBuf {
        type Writer = LogBuf;
        fn make_writer(&'a self) -> Self::Writer {
            self.clone()
        }
    }

    impl std::io::Write for LogBuf {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0.lock().expect("log lock").extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    pub(crate) fn logged<T>(run: impl FnOnce() -> T) -> (T, Vec<String>) {
        let capture = LogBuf::default();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(capture.clone())
            .with_ansi(false)
            .with_max_level(tracing::Level::WARN)
            .finish();
        let value = tracing::subscriber::with_default(subscriber, run);
        let bytes = capture.0.lock().expect("log lock");
        let lines = String::from_utf8_lossy(&bytes)
            .lines()
            .map(str::to_string)
            .collect();
        (value, lines)
    }

    fn check_form<T: PartialEq + std::fmt::Debug>(
        parse: impl Fn(Result<String, std::env::VarError>) -> T,
        cases: [(Option<&str>, T, bool); 6],
    ) {
        for (input, expected, warns) in cases {
            let raw = input
                .map(str::to_string)
                .ok_or(std::env::VarError::NotPresent);
            let (value, lines) = logged(|| parse(raw));
            assert_eq!(value, expected, "input={input:?}");
            assert_eq!(
                lines.len(),
                usize::from(warns),
                "input={input:?}: {lines:?}"
            );
            for line in lines {
                assert!(line.contains("TEST_SETTING"), "input={input:?}: {line}");
                if let Some(secret) = input.filter(|value| value.starts_with("bad")) {
                    assert!(!line.contains(secret), "input={input:?}: {line}");
                }
                if let Some(secret) = input.filter(|value| value.starts_with("-98")) {
                    assert!(!line.contains(secret), "input={input:?}: {line}");
                }
            }
        }
    }

    #[test]
    fn positive_values_warn_once_on_invalid_input() {
        check_form(
            |raw| env_value("TEST_SETTING", raw, 3_000_u64, positive),
            [
                (None, 3_000, false),
                (Some(" "), 3_000, false),
                (Some("bad_value"), 3_000, true),
                (Some("0"), 3_000, true),
                (Some("-98765"), 3_000, true),
                (Some(" 1250 "), 1_250, false),
            ],
        );
    }

    #[test]
    fn lifetimes_accept_only_positive_values_up_to_the_limit() {
        check_form(
            |raw| env_value("TEST_SETTING", raw, 600_i64, ttl),
            [
                (None, 600, false),
                (Some(""), 600, false),
                (Some("bad_value"), 600, true),
                (Some("0"), 600, true),
                (Some("315360001"), 600, true),
                (Some(" 315360000 "), 315_360_000, false),
            ],
        );
    }

    #[test]
    fn optional_ids_stay_unset_on_invalid_input() {
        check_form(
            |raw| env_value("TEST_SETTING", raw, None::<u64>, |v| positive(v).map(Some)),
            [
                (None, None, false),
                (Some(""), None, false),
                (Some("bad_value"), None, true),
                (Some("0"), None, true),
                (Some("-98765"), None, true),
                (Some(" 8 "), Some(8), false),
            ],
        );
    }

    #[test]
    fn switchable_ids_turn_off_on_empty_or_invalid_input() {
        check_form(
            |raw| switchable_id("TEST_SETTING", raw, 7),
            [
                (None, Some(7), false),
                (Some(" "), None, false),
                (Some("bad_value"), None, true),
                (Some("0"), None, true),
                (Some("-98765"), None, true),
                (Some(" 8 "), Some(8), false),
            ],
        );
    }

    #[test]
    fn flags_keep_their_words_and_warn_on_others() {
        check_form(
            |raw| env_value("TEST_SETTING", raw, true, flag),
            [
                (None, true, false),
                (Some(""), true, false),
                (Some("bad_value"), true, true),
                (Some("0"), false, false),
                (Some("-98765"), true, true),
                (Some(" Off "), false, false),
            ],
        );
    }

    #[test]
    fn invalid_cookie_settings_warn_and_leave_the_secure_flag_to_the_request() {
        let read = |explicit: Option<&str>, insecure: Option<&str>| {
            let raw = |value: Option<&str>| {
                value
                    .map(str::to_string)
                    .ok_or(std::env::VarError::NotPresent)
            };
            logged(|| cookie_secure_setting(raw(explicit), raw(insecure)))
        };
        for (explicit, insecure, expected, warnings) in [
            (None, None, None, 0),
            (Some("bad_value"), None, None, 1),
            (Some("bad_value"), Some("bad_value"), None, 2),
            (Some(""), None, None, 0),
            (Some("off"), None, Some(false), 0),
            (Some("1"), Some("1"), Some(true), 0),
            (None, Some("yes"), Some(false), 0),
            (None, Some("0"), None, 0),
        ] {
            let (value, lines) = read(explicit, insecure);
            assert_eq!(value, expected, "{explicit:?} {insecure:?}");
            assert_eq!(
                lines.len(),
                warnings,
                "{explicit:?} {insecure:?}: {lines:?}"
            );
        }
    }

    fn set(value: &str) -> Result<String, std::env::VarError> {
        Ok(value.to_string())
    }

    fn not_utf8() -> Result<String, std::env::VarError> {
        use std::os::unix::ffi::OsStringExt;
        Err(std::env::VarError::NotUnicode(
            std::ffi::OsString::from_vec(b"hidden\xff".to_vec()),
        ))
    }

    #[test]
    fn same_site_keeps_valid_values_and_warns_on_others() {
        for (input, expected) in [
            ("lax", SameSite::Lax),
            (" Strict ", SameSite::Strict),
            ("NONE", SameSite::None),
        ] {
            let (value, lines) = logged(|| same_site_setting(set(input), None));
            assert_eq!(value, expected, "{input}");
            assert!(lines.is_empty(), "{input}: {lines:?}");
        }
        let (value, lines) = logged(|| same_site_setting(set("strikt"), None));
        assert_eq!(value, SameSite::Lax);
        assert_eq!(lines.len(), 1, "{lines:?}");
        assert!(lines[0].contains("AUTH_COOKIE_SAMESITE"), "{lines:?}");
        assert!(!lines[0].contains("strikt"), "{lines:?}");

        let (value, lines) = logged(|| same_site_setting(set("none"), Some(false)));
        assert_eq!(value, SameSite::None);
        assert_eq!(lines.len(), 1, "{lines:?}");
    }

    #[test]
    fn urls_are_kept_as_written_and_others_are_dropped_without_the_value() {
        let read = |value: &str| {
            let pairs = [("TEST_URL", value)];
            logged(|| url_from(&lookup_from(&pairs), &["TEST_URL", "TEST_URL_ALIAS"]))
        };
        for valid in [
            "http://127.0.0.1:8766",
            "https://user:hidden@example.test/api?x=1",
        ] {
            let (value, lines) = read(valid);
            assert_eq!(value.as_deref(), Some(valid));
            assert!(lines.is_empty(), "{valid}: {lines:?}");
        }
        for invalid in [
            "localhost:8766",
            "ftp://user:hidden@example.test",
            "https://user:hidden@[broken",
        ] {
            let (value, lines) = read(invalid);
            assert_eq!(value, None, "{invalid}");
            assert_eq!(lines.len(), 1, "{lines:?}");
            assert!(lines[0].contains("TEST_URL"), "{lines:?}");
            assert!(!lines[0].contains("hidden"), "{lines:?}");
        }
    }

    #[test]
    fn values_that_would_break_a_cookie_header_are_refused() {
        assert!(is_cookie_name("ddc_session.v2-__Host"));
        for name in ["a;b", "a=b", "a b", "a\n", "sitzung-ä"] {
            assert!(!is_cookie_name(name), "{name:?}");
        }
        assert!(is_cookie_path("/coaching/api"));
        for path in ["coaching", "/a;b", "/a\r", "/ä"] {
            assert!(!is_cookie_path(path), "{path:?}");
        }
        assert_eq!(
            cookie_domain_setting("TEST_DOMAIN", Some(" .Example.Test ".into())).as_deref(),
            Some("example.test")
        );
        for domain in [".", "a..b", "https://example.test", "a.test; Secure"] {
            let (value, lines) =
                logged(|| cookie_domain_setting("TEST_DOMAIN", Some(domain.into())));
            assert_eq!(value, None, "{domain}");
            assert_eq!(lines.len(), 1, "{domain}: {lines:?}");
        }
    }

    #[test]
    fn unreadable_values_warn_once_or_stop_the_start() {
        let (values, lines) = logged(|| {
            (
                readable("TEST_UNREADABLE", not_utf8()),
                readable("TEST_UNREADABLE", not_utf8()),
            )
        });
        assert_eq!(values, (None, None));
        assert_eq!(lines.len(), 1, "{lines:?}");
        assert!(!lines[0].contains("hidden"), "{lines:?}");

        let error = required("TEST_REQUIRED", not_utf8()).expect_err("unreadable");
        assert_eq!(format!("{error:#}"), "TEST_REQUIRED is not valid UTF-8");
    }

    #[test]
    #[serial]
    fn scrim_bases_fail_closed_in_proxy_mode_and_fall_back_elsewhere() {
        let read = |mode, raw| {
            logged(|| scrim_base(mode, "TEST_SCRIM_BASE", raw, "http://127.0.0.1:8900"))
        };

        let (value, lines) = read(ScrimBackendMode::Proxy, set("ftp://x"));
        let value = value.expect("kept for the startup check");
        assert_eq!(value, "ftp://x");
        assert!(lines.is_empty(), "{lines:?}");
        let mut cfg = Config::from_env();
        cfg.scrim_turnier_base = value;
        cfg.scrim_ai_base = "http://127.0.0.1:8770".into();
        cfg.scrim_turnier_token = Some("test".into());
        cfg.scrim_ai_token = Some("test".into());
        assert!(cfg.validate_scrim_proxy().is_err());

        assert!(read(ScrimBackendMode::Proxy, not_utf8()).0.is_err());

        let (value, lines) = read(ScrimBackendMode::Legacy, set("ftp://x"));
        assert_eq!(value.expect("default"), "http://127.0.0.1:8900");
        assert_eq!(lines.len(), 1, "{lines:?}");
    }

    #[test]
    fn log_filter_reports_a_rejected_value() {
        let default = EnvFilter::new(DEFAULT_LOG_FILTER).to_string();
        for (raw, rejected, filter) in [
            (set("debug"), false, "debug"),
            (set(" "), false, default.as_str()),
            (set("info,sqlx=loud"), true, default.as_str()),
            (not_utf8(), true, default.as_str()),
        ] {
            let shown = format!("{raw:?}");
            let (value, was_rejected) = log_filter(raw);
            assert_eq!(was_rejected, rejected, "{shown}");
            assert_eq!(value.to_string(), filter, "{shown}");
        }
    }
}
