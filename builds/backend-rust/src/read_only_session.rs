use sqlx::PgConnection;

pub async fn apply(conn: &mut PgConnection, statement_timeout_ms: u64) -> Result<(), sqlx::Error> {
    sqlx::query("SET default_transaction_read_only = on")
        .execute(&mut *conn)
        .await?;
    sqlx::query("SELECT set_config('statement_timeout', $1, false)")
        .bind(format!("{statement_timeout_ms}ms"))
        .execute(&mut *conn)
        .await?;
    Ok(())
}
