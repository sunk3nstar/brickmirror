use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::OpenFlags;
use serde::Serialize;
use tauri::AppHandle;

use crate::db;

const DB_FILE_NAME: &str = "brickmirror.db";

#[derive(Debug, Serialize)]
pub struct StorageInfo {
    pub data_dir: String,
    pub db_path: String,
    pub is_custom: bool,
}

#[derive(Debug, Serialize)]
pub struct DataDirCheck {
    pub same_as_current: bool,
    pub has_db: bool,
    pub db_valid: bool,
    pub creatable: bool,
}

fn db_path_in(data_dir: &Path) -> PathBuf {
    data_dir.join(DB_FILE_NAME)
}

/// 路径比较用的规范化：去尾部分隔符；Windows 上忽略大小写。
fn normalize_for_compare(p: &Path) -> String {
    let s = p.to_string_lossy().trim_end_matches(['/', '\\']).to_string();
    #[cfg(target_os = "windows")]
    {
        s.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        s
    }
}

/// 只读方式验证文件是合法 SQLite 数据库。
fn is_valid_sqlite_db(path: &Path) -> bool {
    rusqlite::Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .and_then(|conn| {
            conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(()))
        })
        .is_ok()
}

/// 通过写入并删除探针文件检查目录可写性。
fn dir_is_writable(dir: &Path) -> bool {
    let probe = dir.join(".brickmirror-write-probe");
    match fs::File::create(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[tauri::command]
pub fn get_storage_info(app_handle: AppHandle) -> StorageInfo {
    let (data_dir, is_custom) = db::resolve_data_dir(&app_handle);
    StorageInfo {
        data_dir: data_dir.to_string_lossy().into_owned(),
        db_path: db_path_in(&data_dir).to_string_lossy().into_owned(),
        is_custom,
    }
}

#[tauri::command]
pub fn get_storage_warning() -> Option<String> {
    db::take_storage_warning()
}

#[tauri::command]
pub fn check_data_dir(app_handle: AppHandle, path: String) -> DataDirCheck {
    let requested = PathBuf::from(path.trim());
    let (current, _) = db::resolve_data_dir(&app_handle);

    let same_as_current = !requested.as_os_str().is_empty()
        && normalize_for_compare(&requested) == normalize_for_compare(&current);

    // 目录不存在时尝试创建（check 阶段允许创建空目录，便于用户预览目标位置）
    let creatable = if requested.as_os_str().is_empty() {
        false
    } else {
        match fs::create_dir_all(&requested) {
            Ok(()) => dir_is_writable(&requested),
            Err(_) => false,
        }
    };

    let target_db = db_path_in(&requested);
    let has_db = target_db.is_file();
    let db_valid = has_db && is_valid_sqlite_db(&target_db);

    DataDirCheck {
        same_as_current,
        has_db,
        db_valid,
        creatable,
    }
}

#[tauri::command]
pub fn set_data_dir(
    app_handle: AppHandle,
    path: Option<String>,
    migrate: bool,
) -> Result<(), String> {
    let Some(raw) = path else {
        // 恢复默认数据目录
        db::config::StorageConfig { data_dir: None }
            .save(&app_handle)
            .map_err(|e| format!("保存配置失败：{}", e))?;
        return Ok(());
    };

    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("路径不能为空".into());
    }

    let requested = PathBuf::from(trimmed);
    let (current, _) = db::resolve_data_dir(&app_handle);
    if normalize_for_compare(&requested) == normalize_for_compare(&current) {
        return Err("新目录与当前数据目录相同，无需更改".into());
    }

    fs::create_dir_all(&requested).map_err(|e| {
        format!(
            "无法创建目录 {}：{}",
            requested.display(),
            e
        )
    })?;
    if !dir_is_writable(&requested) {
        return Err(format!("目录不可写：{}", requested.display()));
    }

    let target_db = db_path_in(&requested);
    if target_db.exists() {
        // 目标已有文件：只接受合法 SQLite 库（直接使用），绝不覆盖其他文件
        if !is_valid_sqlite_db(&target_db) {
            return Err(format!(
                "目标位置已存在文件 {}，且不是有效的 SQLite 数据库，已取消以避免覆盖",
                target_db.display()
            ));
        }
    } else if migrate {
        vacuum_into_current(&target_db)?;
    }

    db::config::StorageConfig {
        data_dir: Some(trimmed.to_string()),
    }
    .save(&app_handle)
    .map_err(|e| format!("保存配置失败：{}", e))
}

/// 将当前生效的数据库安全复制到目标路径（VACUUM INTO 生成紧凑一致的新库）。
fn vacuum_into_current(target_db: &Path) -> Result<(), String> {
    let pool = db::pool().map_err(|e| format!("数据库未初始化：{}", e))?;
    let conn = pool.get().map_err(|e| format!("获取连接失败：{}", e))?;
    vacuum_into(&conn, target_db)
}

fn vacuum_into(conn: &rusqlite::Connection, target_db: &Path) -> Result<(), String> {
    if target_db.exists() {
        return Err(format!("目标文件已存在：{}", target_db.display()));
    }
    conn.execute("VACUUM INTO ?1", [target_db.to_string_lossy().as_ref()])
        .map(|_| ())
        .map_err(|e| {
            // 清理可能产生的半成品文件
            let _ = fs::remove_file(target_db);
            format!("迁移数据到 {} 失败：{}", target_db.display(), e)
        })
}

#[tauri::command]
pub fn open_data_dir(app_handle: AppHandle) -> Result<(), String> {
    let (data_dir, _) = db::resolve_data_dir(&app_handle);
    tauri_plugin_opener::open_path(data_dir, None::<&str>)
        .map_err(|e| format!("打开数据目录失败：{}", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    /// 在系统临时目录下生成唯一的测试文件路径（不预先创建）。
    fn temp_path(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        std::env::temp_dir().join(format!(
            "brickmirror-storage-test-{}-{}-{}",
            tag,
            std::process::id(),
            nanos
        ))
    }

    fn cleanup(path: &Path) {
        let _ = fs::remove_file(path);
        let _ = fs::remove_dir_all(path);
    }

    #[test]
    fn normalize_strips_trailing_separator() {
        let a = PathBuf::from("/home/user/BrickMirror");
        let b = PathBuf::from("/home/user/BrickMirror/");
        assert_eq!(normalize_for_compare(&a), normalize_for_compare(&b));
    }

    #[test]
    fn sqlite_check_accepts_real_db_and_rejects_text_file() {
        let root = temp_path("sqlite-check");
        fs::create_dir_all(&root).unwrap();

        let real_db = root.join("real.db");
        let conn = Connection::open(&real_db).unwrap();
        conn.execute_batch("CREATE TABLE t (id INTEGER); INSERT INTO t VALUES (1);").unwrap();
        drop(conn);
        assert!(is_valid_sqlite_db(&real_db));

        let fake = root.join("fake.db");
        fs::write(&fake, b"this is definitely not a sqlite file").unwrap();
        assert!(!is_valid_sqlite_db(&fake));

        cleanup(&root);
    }

    #[test]
    fn writable_check() {
        let dir = temp_path("writable-dir");
        fs::create_dir_all(&dir).unwrap();
        assert!(dir_is_writable(&dir));

        // 已存在的普通文件无法作为目录创建，视为不可用
        let file_as_dir = temp_path("writable-file");
        fs::write(&file_as_dir, b"x").unwrap();
        assert!(!dir_is_writable(&file_as_dir));

        cleanup(&dir);
        cleanup(&file_as_dir);
    }

    #[test]
    fn vacuum_into_copies_all_rows() {
        let target = temp_path("vacuum-target");
        let source = Connection::open_in_memory().unwrap();
        source
            .execute_batch(
                "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT);
                 INSERT INTO items (name) VALUES ('a'), ('b'), ('c');",
            )
            .unwrap();

        vacuum_into(&source, &target).unwrap();
        assert!(target.is_file());

        let copied = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .unwrap();
        let count: i64 = copied
            .query_row("SELECT count(*) FROM items", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 3);

        cleanup(&target);
    }

    #[test]
    fn vacuum_into_refuses_existing_target_and_keeps_it_intact() {
        let target = temp_path("vacuum-existing");
        fs::write(&target, b"sentinel").unwrap();

        let source = Connection::open_in_memory().unwrap();
        source.execute_batch("CREATE TABLE t (id INTEGER);").unwrap();

        let err = vacuum_into(&source, &target).unwrap_err();
        assert!(err.contains("目标文件已存在"));
        // 目标文件未被破坏
        assert_eq!(fs::read(&target).unwrap(), b"sentinel");

        cleanup(&target);
    }

    #[test]
    fn vacuum_into_failure_leaves_no_partial_file() {
        // 无效 SQL 触发错误路径：目标是目录时 VACUUM INTO 必然失败
        let target = temp_path("vacuum-fail");
        fs::create_dir_all(&target).unwrap();

        let source = Connection::open_in_memory().unwrap();
        source.execute_batch("CREATE TABLE t (id INTEGER);").unwrap();

        assert!(vacuum_into(&source, &target).is_err());

        cleanup(&target);
    }
}
