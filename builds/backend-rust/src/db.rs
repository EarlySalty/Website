use anyhow::Context;
use sqlx::PgPool;

const REQUIRED_CENTRAL_MIGRATIONS: [i64; 5] = [
    2_026_071_601,
    2_026_071_602,
    2_026_071_603,
    2_026_071_662,
    20_261_130_120_000,
];

fn missing_required_central_migrations(applied: &[i64]) -> Vec<i64> {
    REQUIRED_CENTRAL_MIGRATIONS
        .into_iter()
        .filter(|version| !applied.contains(version))
        .collect()
}

async fn verify_central_schema(pool: &PgPool) -> anyhow::Result<()> {
    let applied = sqlx::query_scalar::<_, i64>(
        "SELECT version FROM _sqlx_migrations WHERE success AND version = ANY($1)",
    )
    .bind(REQUIRED_CENTRAL_MIGRATIONS.as_slice())
    .fetch_all(pool)
    .await
    .context("zentrale Migrationshistorie lesen")?;
    let missing = missing_required_central_migrations(&applied);
    if !missing.is_empty() {
        anyhow::bail!(
            "zentrales Schema für Scrims und Coaching ist veraltet; fehlende Deadlock-Bots-Migrationen: {missing:?}. Zuerst Deadlock-Bots/rust/target/release/dl-central-migrate ausführen"
        );
    }
    Ok(())
}

const WEBSITE_MIGRATIONS: [(i64, &str); 4] = [
    (
        2_026_071_999,
        include_str!("../migrations/2026071999_video_library.sql"),
    ),
    (
        2_026_072_000,
        include_str!("../migrations/2026072000_video_action_audit.sql"),
    ),
    (
        2_026_121_001,
        include_str!("../migrations/2026121001_wrapped_cache.sql"),
    ),
    (
        2_026_122_101,
        include_str!("../migrations/2026122101_wrapped_twitch_channels.sql"),
    ),
];

async fn apply_website_migration(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    version: i64,
    sql: &str,
) -> anyhow::Result<()> {
    let applied: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM public.website_backend_migrations WHERE version=$1)",
    )
    .bind(version)
    .fetch_one(&mut **tx)
    .await?;
    if applied {
        return Ok(());
    }
    sqlx::raw_sql(sql).execute(&mut **tx).await?;
    sqlx::query("INSERT INTO public.website_backend_migrations(version) VALUES($1)")
        .bind(version)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

pub async fn connect() -> anyhow::Result<PgPool> {
    let dsn = dl_central_db::dsn_from_env()
        .context("DEADLOCK_CENTRAL_DSN ist fuer das Rust-Website-Backend erforderlich")?;
    dl_central_db::connect_pool(&dsn)
        .await
        .context("zentrale Website-Datenbank verbinden")
}

pub async fn init(pool: &PgPool) -> anyhow::Result<()> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .context("zentrale Website-Datenbank Smoke-Check")?;
    verify_central_schema(pool).await?;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(8_773_202_607_199_i64)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS public.website_backend_migrations (\
         version BIGINT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    )
    .execute(&mut *tx)
    .await?;
    for (version, sql) in WEBSITE_MIGRATIONS {
        apply_website_migration(&mut tx, version, sql).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fehlende_zentrale_migrationen_werden_vollstaendig_gemeldet() {
        assert_eq!(
            missing_required_central_migrations(&[2_026_071_601, 2_026_071_603]),
            vec![2_026_071_602, 2_026_071_662, 20_261_130_120_000]
        );
        assert_eq!(
            missing_required_central_migrations(&[
                2_026_071_601,
                2_026_071_602,
                2_026_071_603,
                2_026_071_662,
            ]),
            vec![20_261_130_120_000]
        );
        assert_eq!(
            missing_required_central_migrations(&[]),
            REQUIRED_CENTRAL_MIGRATIONS.to_vec()
        );
        assert!(missing_required_central_migrations(&[
            2_026_071_601,
            2_026_071_602,
            2_026_071_603,
            2_026_071_662,
            20_261_130_120_000,
        ])
        .is_empty());
    }

    #[tokio::test]
    #[ignore = "braucht die migrierte Wegwerf-DB aus central_test_db.sh"]
    async fn migrierte_zentrale_db_erfuellt_den_schema_vertrag() {
        let pool = connect().await.expect("Wegwerf-DB verbinden");
        verify_central_schema(&pool)
            .await
            .expect("zentraler Schema-Vertrag");
    }
}
