mod agent;
mod app;
mod auth;
mod brain_db;
mod coaching_domain;
mod config;
mod db;
mod discord_broker;
mod discord_role_connection;
mod error;
mod http;
mod ids;
mod patch_book;
mod read_only_session;
mod route_access;
mod routes;
mod rows;
mod scrim_upstream;
mod upstream_log;
mod video;
mod wrapped;

use anyhow::Context;
use config::Config;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let (filter, rejected) = config::log_filter(std::env::var("RUST_LOG"));
    tracing_subscriber::fmt().with_env_filter(filter).init();
    if rejected {
        tracing::warn!(
            key = "RUST_LOG",
            "Konfigurationswert ungültig, Standard wird genutzt"
        );
    }

    let cfg = Config::try_from_env().context("Konfiguration lesen")?;
    let state = app::AppState::new(cfg.clone())
        .await
        .context("Website-Backend initialisieren")?;
    let router = app::router(state);
    let addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .with_context(|| format!("Port binden: {addr}"))?;

    tracing::info!(%addr, "ddc-website-backend läuft");
    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
    .context("HTTP-Server")?;

    Ok(())
}
