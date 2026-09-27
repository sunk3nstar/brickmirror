use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::{anyhow, Context, Result};
use once_cell::sync::OnceCell;
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use tauri::{AppHandle, Manager};

pub mod config;
pub mod ingest_source;
pub mod lens;
pub mod migrations;
pub mod paper;
pub mod paper_tag;
pub mod relation;
pub mod tag;

pub type DbPool = Pool<SqliteConnectionManager>;

const DB_FILE_NAME: &str = "brickmirror.db";

static POOL: OnceCell<Arc<DbPool>> = OnceCell::new();
// 启动降级警告：自定义数据目录不可用时回退默认目录，并记录原因供前端强弹提示
static STORAGE_WARNING: OnceCell<String> = OnceCell::new();

/// 供前端查询的启动降级警告；仅在本次会话发生过回退时非空。
pub fn take_storage_warning() -> Option<String> {
    STORAGE_WARNING.get().cloned()
}

fn open_pool(db_path: &Path) -> Result<DbPool> {
    let manager = SqliteConnectionManager::file(db_path);
    let pool = Pool::builder()
        .max_size(5)
        .build(manager)
        .with_context(|| format!("Failed to create database pool at {:?}", db_path))?;

    // Initialize connection settings and run migrations
    let conn = pool.get().context("Failed to get database connection")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;

    migrations::run(&conn)?;

    Ok(pool)
}

fn init_pool_in_dir(data_dir: &Path) -> Result<DbPool> {
    std::fs::create_dir_all(data_dir)
        .with_context(|| format!("Failed to create data dir: {:?}", data_dir))?;
    open_pool(&data_dir.join(DB_FILE_NAME))
}

/// 解析当前生效的数据目录（自定义或默认），与 `is_custom` 标志一起返回。
pub fn resolve_data_dir(app_handle: &AppHandle) -> (PathBuf, bool) {
    let cfg = config::StorageConfig::load(app_handle);
    if let Some(dir) = cfg
        .data_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return (PathBuf::from(dir), true);
    }
    match app_handle.path().app_local_data_dir() {
        Ok(dir) => (dir, false),
        Err(_) => (PathBuf::new(), false),
    }
}

pub fn init(app_handle: &AppHandle) -> Result<()> {
    let app_dir = app_handle
        .path()
        .app_local_data_dir()
        .context("Failed to get app local data dir")?;
    std::fs::create_dir_all(&app_dir)
        .with_context(|| format!("Failed to create app dir: {:?}", app_dir))?;

    let (custom_dir, is_custom) = resolve_data_dir(app_handle);
    if is_custom && custom_dir != app_dir {
        match init_pool_in_dir(&custom_dir) {
            Ok(pool) => {
                POOL.set(Arc::new(pool))
                    .map_err(|_| anyhow!("Database pool already initialized"))?;
                return Ok(());
            }
            Err(e) => {
                // 回退默认目录，保证界面可用；记录警告由前端启动时强弹提示，
                // 用户可在设置中改选有效位置。
                let msg = format!(
                    "自定义数据目录不可用：{}（{}）\n已临时回退到默认数据目录，请前往「设置 → 存储」重新选择有效位置。",
                    custom_dir.display(),
                    e
                );
                let _ = STORAGE_WARNING.set(msg);
            }
        }
    }

    let pool = init_pool_in_dir(&app_dir)?;
    POOL.set(Arc::new(pool))
        .map_err(|_| anyhow!("Database pool already initialized"))?;

    Ok(())
}

pub fn pool() -> Result<Arc<DbPool>> {
    POOL.get().cloned().context("Database pool not initialized")
}

pub fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}
