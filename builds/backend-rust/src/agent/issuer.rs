use std::{
    net::IpAddr,
    sync::{Arc, OnceLock},
    time::Duration,
};

use axum::http::Method;
use chrono::{DateTime, SecondsFormat, Utc};
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::mpsc;

use super::Session;
use crate::{auth, config::Config};

const SERVICE: &str = "website";
const RETRY_DELAY: Duration = Duration::from_secs(5);
const DELIVERY_ATTEMPTS: u32 = 120;
const QUEUE_CAPACITY: usize = 1024;
const BATCH_SIZE: usize = 50;

#[derive(Clone)]
pub(super) struct Issuer {
    base: String,
    token: Option<String>,
    timeout: Duration,
    http: Client,
}

enum PostError {
    MissingToken,
    Timeout,
    Network,
    Status(StatusCode),
    UnreadableBody,
}

pub(super) enum Validation {
    Active(Session),
    Inactive,
    Unavailable,
}

#[derive(Deserialize)]
struct Reply {
    active: bool,
    session_id: Option<String>,
    expires_at: Option<DateTime<Utc>>,
    identity: Option<Identity>,
}

#[derive(Deserialize)]
struct Identity {
    twitch_login: String,
    discord_user_id: String,
    display_name: String,
}

impl Issuer {
    pub(super) fn new(cfg: &Config, http: Client) -> Self {
        Self {
            base: cfg
                .dashboard_internal_api_base
                .trim_end_matches('/')
                .to_string(),
            token: cfg.master_broker_token.clone(),
            timeout: Duration::from_millis(cfg.agent_issuer_timeout_ms),
            http,
        }
    }

    pub(super) async fn validate(&self, token: &str, client_ip: IpAddr) -> Validation {
        let body = json!({ "token": token, "client_ip": client_ip, "service": SERVICE });
        let reply = match self.post("validate", &body).await {
            Ok(reply) => reply,
            Err(error) => {
                log_unavailable(error);
                return Validation::Unavailable;
            }
        };
        match serde_json::from_value::<Reply>(reply) {
            Ok(reply) => reply.into_validation(),
            Err(_) => {
                log_unavailable(PostError::UnreadableBody);
                Validation::Unavailable
            }
        }
    }

    async fn deliver(&self, events: &[Value]) -> Result<(), PostError> {
        let body = json!({ "service": SERVICE, "events": events });
        self.post("events", &body).await.map(drop)
    }

    async fn post(&self, endpoint: &str, body: &Value) -> Result<Value, PostError> {
        let token = self.token.as_deref().ok_or(PostError::MissingToken)?;
        let response = self
            .http
            .post(format!("{}/internal/agent/v1/{endpoint}", self.base))
            .timeout(self.timeout)
            .header("X-Internal-Token", token)
            .json(body)
            .send()
            .await
            .map_err(|err| {
                if err.is_timeout() {
                    PostError::Timeout
                } else {
                    PostError::Network
                }
            })?;
        if response.status() != StatusCode::OK {
            return Err(PostError::Status(response.status()));
        }
        response.json().await.map_err(|_| PostError::UnreadableBody)
    }
}

fn log_unavailable(error: PostError) {
    match error {
        PostError::MissingToken => tracing::warn!(
            cause = "missing_token",
            "Agenten-Sitzung konnte nicht geprüft werden"
        ),
        PostError::Timeout => tracing::warn!(
            cause = "timeout",
            "Agenten-Sitzung konnte nicht geprüft werden"
        ),
        PostError::Network => tracing::warn!(
            cause = "network",
            "Agenten-Sitzung konnte nicht geprüft werden"
        ),
        PostError::Status(status) => tracing::warn!(
            cause = "status",
            status = status.as_u16(),
            "Agenten-Sitzung konnte nicht geprüft werden"
        ),
        PostError::UnreadableBody => tracing::warn!(
            cause = "unreadable_body",
            "Agenten-Sitzung konnte nicht geprüft werden"
        ),
    }
}

impl Reply {
    fn into_validation(self) -> Validation {
        if !self.active {
            return Validation::Inactive;
        }
        let (Some(id), Some(expires_at), Some(identity)) =
            (self.session_id, self.expires_at, self.identity)
        else {
            log_unavailable(PostError::UnreadableBody);
            return Validation::Unavailable;
        };
        if expires_at <= Utc::now() {
            return Validation::Inactive;
        }
        if auth::parse_discord_user_id(&identity.discord_user_id).is_err() {
            log_unavailable(PostError::UnreadableBody);
            return Validation::Unavailable;
        }
        Validation::Active(Session {
            id,
            discord_user_id: identity.discord_user_id,
            twitch_login: identity.twitch_login,
            display_name: identity.display_name,
        })
    }
}

#[derive(Clone)]
pub(super) struct Outbox {
    issuer: Issuer,
    queue: Arc<OnceLock<mpsc::Sender<Value>>>,
}

impl Outbox {
    pub(super) fn new(issuer: Issuer) -> Self {
        Self {
            issuer,
            queue: Arc::new(OnceLock::new()),
        }
    }

    pub(super) fn rejected(&self, session_id: &str, method: &Method, route: &str, category: &str) {
        tracing::warn!(session_id, %method, route, category, "Agenten-Aktion abgewiesen");
        let event = json!({
            "event_id": event_id(),
            "session_id": session_id,
            "service": SERVICE,
            "kind": "reject",
            "at": Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
            "method": method.as_str(),
            "route": route,
            "result": "blocked",
            "category": category,
        });
        if self.sender().try_send(event).is_err() {
            tracing::error!(session_id, "Agenten-Protokoll voll, Eintrag verworfen");
        }
    }

    fn sender(&self) -> &mpsc::Sender<Value> {
        self.queue.get_or_init(|| {
            let (sender, receiver) = mpsc::channel(QUEUE_CAPACITY);
            tokio::spawn(drain(self.issuer.clone(), receiver));
            sender
        })
    }
}

async fn drain(issuer: Issuer, mut receiver: mpsc::Receiver<Value>) {
    while let Some(first) = receiver.recv().await {
        let mut batch = vec![first];
        while batch.len() < BATCH_SIZE {
            let Ok(event) = receiver.try_recv() else {
                break;
            };
            batch.push(event);
        }
        send_batch(&issuer, &batch).await;
    }
}

async fn send_batch(issuer: &Issuer, batch: &[Value]) {
    for _ in 0..DELIVERY_ATTEMPTS {
        match issuer.deliver(batch).await {
            Ok(()) => return,
            Err(PostError::Status(status)) if is_permanent(status) => {
                tracing::warn!(
                    status = status.as_u16(),
                    events = batch.len(),
                    "Agenten-Protokoll abgelehnt, Stapel verworfen"
                );
                return;
            }
            Err(_) => tokio::time::sleep(RETRY_DELAY).await,
        }
    }
    tracing::error!(
        events = batch.len(),
        "Agenten-Protokoll nicht zustellbar, Stapel verworfen"
    );
}

fn is_permanent(status: StatusCode) -> bool {
    status.is_client_error()
        && status != StatusCode::REQUEST_TIMEOUT
        && status != StatusCode::TOO_MANY_REQUESTS
}

fn event_id() -> String {
    let mut bytes: [u8; 16] = rand::random();
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    )
}
