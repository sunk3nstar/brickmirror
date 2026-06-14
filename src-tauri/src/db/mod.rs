use std::sync::Arc;

use anyhow::{Context, Result};
use once_cell::sync::OnceCell;
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use tauri::{AppHandle, Manager};

pub mod migrations;
pub mod paper;
pub mod paper_tag;
pub mod relation;
pub mod tag;

pub type DbPool = Pool<SqliteConnectionManager>;

static POOL: OnceCell<Arc<DbPool>> = OnceCell::new();

pub fn init(app_handle: &AppHandle) -> Result<()> {
    let app_dir = app_handle
        .path()
        .app_local_data_dir()
        .context("Failed to get app local data dir")?;

    std::fs::create_dir_all(&app_dir)
        .with_context(|| format!("Failed to create app dir: {:?}", app_dir))?;

    let db_path = app_dir.join("litman.db");
    let manager = SqliteConnectionManager::file(&db_path);
    let pool = Pool::builder()
        .max_size(5)
        .build(manager)
        .context("Failed to create database pool")?;

    // Initialize connection settings and run migrations
    let conn = pool
        .get()
        .context("Failed to get database connection")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;

    migrations::run(&conn)?;

    POOL.set(Arc::new(pool))
        .map_err(|_| anyhow::anyhow!("Database pool already initialized"))?;

    Ok(())
}

pub fn pool() -> Result<Arc<DbPool>> {
    POOL.get()
        .cloned()
        .context("Database pool not initialized")
}

pub fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}
