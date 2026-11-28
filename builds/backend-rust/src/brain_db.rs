use std::time::Duration;

use anyhow::Context;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgConnection, PgPool};

use crate::config::Config;

pub const BRAIN_DATABASE: &str = "brain";
const BRAIN_PASSWORD_ENV: &str = "BRAIN_PG_READONLY_PASSWORD";

pub fn connect(cfg: &Config) -> anyhow::Result<PgPool> {
    let password = std::env::var(BRAIN_PASSWORD_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .with_context(|| {
            format!("{BRAIN_PASSWORD_ENV} fehlt; Patchdaten der Brain-Datenbank nicht lesbar")
        })?;
    let options = PgConnectOptions::new()
        .socket(&cfg.brain_pg_socket_dir)
        .port(cfg.brain_pg_port)
        .database(BRAIN_DATABASE)
        .username(&cfg.brain_pg_user)
        .password(&password);
    let expected_port = cfg.brain_pg_port;
    let statement_timeout = format!("{}ms", cfg.brain_pg_statement_timeout_ms);
    Ok(PgPoolOptions::new()
        .max_connections(4)
        .acquire_timeout(Duration::from_millis(cfg.brain_pg_acquire_timeout_ms))
        .after_connect(move |conn, _meta| {
            let statement_timeout = statement_timeout.clone();
            Box::pin(async move {
                sqlx::query("SET default_transaction_read_only = on")
                    .execute(&mut *conn)
                    .await?;
                sqlx::query("SELECT set_config('statement_timeout', $1, false)")
                    .bind(statement_timeout)
                    .execute(&mut *conn)
                    .await?;
                verify_target(conn, expected_port).await
            })
        })
        .connect_lazy_with(options))
}

async fn verify_target(conn: &mut PgConnection, expected_port: u16) -> Result<(), sqlx::Error> {
    let (database, port): (String, String) =
        sqlx::query_as("SELECT current_database()::text, current_setting('port')")
            .fetch_one(&mut *conn)
            .await?;
    if target_matches(&database, &port, expected_port) {
        return Ok(());
    }
    Err(sqlx::Error::Configuration(
        format!(
            "Patchdatenquelle ist {database}:{port}, erwartet {BRAIN_DATABASE}:{expected_port}"
        )
        .into(),
    ))
}

fn target_matches(database: &str, port: &str, expected_port: u16) -> bool {
    database == BRAIN_DATABASE && port == expected_port.to_string()
}

#[cfg(test)]
mod tests {
    use super::target_matches;

    #[test]
    fn only_the_brain_database_on_its_port_is_accepted() {
        assert!(target_matches("brain", "5446", 5446));
        assert!(!target_matches("deadlock", "5432", 5446));
        assert!(!target_matches("deadlock", "5446", 5446));
        assert!(!target_matches("brain", "5432", 5446));
    }
}
