use rusqlite::{params, Connection, Result};

use crate::models::ingest::{IngestSource, SaveIngestSource};

use super::now_rfc3339;

const SELECT_SQL: &str = "SELECT id, name, kind, config, cursor, enabled, last_synced_at, last_error, created_at, updated_at FROM ingest_sources";

pub fn list_all(conn: &Connection) -> Result<Vec<IngestSource>> {
    let mut stmt = conn.prepare(&format!("{} ORDER BY name ASC", SELECT_SQL))?;
    let sources = stmt
        .query_map([], source_from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(sources)
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<IngestSource> {
    conn.query_row(
        &format!("{} WHERE id = ?1", SELECT_SQL),
        [id],
        source_from_row,
    )
}

pub fn create(conn: &Connection, payload: &SaveIngestSource) -> Result<IngestSource> {
    let now = now_rfc3339();
    let config = encode_config(&payload.config);
    conn.execute(
        r#"
        INSERT INTO ingest_sources
            (name, kind, config, cursor, enabled, last_synced_at, last_error, created_at, updated_at)
        VALUES (?1, ?2, ?3, NULL, ?4, NULL, NULL, ?5, ?5)
        "#,
        params![
            payload.name.trim(),
            payload.kind.trim(),
            config,
            payload.enabled as i64,
            now,
        ],
    )?;

    get_by_id(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, payload: &SaveIngestSource) -> Result<IngestSource> {
    let now = now_rfc3339();
    let config = encode_config(&payload.config);
    conn.execute(
        r#"
        UPDATE ingest_sources SET
            name = ?1, kind = ?2, config = ?3, enabled = ?4, updated_at = ?5
        WHERE id = ?6
        "#,
        params![
            payload.name.trim(),
            payload.kind.trim(),
            config,
            payload.enabled as i64,
            now,
            id,
        ],
    )?;

    get_by_id(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM ingest_sources WHERE id = ?1", [id])?;
    Ok(())
}

/// 提交入库后推进游标并记录同步时间（清空上次错误）。
pub fn mark_synced(conn: &Connection, id: i64, cursor: Option<&str>) -> Result<()> {
    conn.execute(
        "UPDATE ingest_sources SET cursor = ?1, last_synced_at = ?2, last_error = NULL, updated_at = ?2 WHERE id = ?3",
        params![cursor, now_rfc3339(), id],
    )?;
    Ok(())
}

/// 只刷新同步时间与错误状态，不改动游标（zotero 源、或有失败项保留旧游标时使用）。
pub fn touch_synced(conn: &Connection, id: i64) -> Result<()> {
    conn.execute(
        "UPDATE ingest_sources SET last_synced_at = ?1, last_error = NULL, updated_at = ?1 WHERE id = ?2",
        params![now_rfc3339(), id],
    )?;
    Ok(())
}

/// 拉取失败时记录错误，不改动游标。
pub fn mark_error(conn: &Connection, id: i64, error: &str) -> Result<()> {
    conn.execute(
        "UPDATE ingest_sources SET last_error = ?1, updated_at = ?2 WHERE id = ?3",
        params![error, now_rfc3339(), id],
    )?;
    Ok(())
}

fn encode_config(config: &serde_json::Value) -> String {
    serde_json::to_string(config).unwrap_or_else(|_| "{}".to_string())
}

fn decode_config(raw: &str) -> serde_json::Value {
    serde_json::from_str(raw).unwrap_or(serde_json::Value::Null)
}

fn source_from_row(row: &rusqlite::Row) -> Result<IngestSource> {
    let config: String = row.get(3)?;
    Ok(IngestSource {
        id: row.get(0)?,
        name: row.get(1)?,
        kind: row.get(2)?,
        config: decode_config(&config),
        cursor: row.get(4)?,
        enabled: row.get::<_, i64>(5)? != 0,
        last_synced_at: row.get(6)?,
        last_error: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

#[cfg(test)]
mod tests {
    use crate::db::migrations;

    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    fn payload(name: &str) -> SaveIngestSource {
        SaveIngestSource {
            id: None,
            name: name.to_string(),
            kind: "sync".to_string(),
            config: serde_json::json!({ "base_url": "https://example.org", "token": "t" }),
            enabled: true,
        }
    }

    #[test]
    fn test_create_get_update_delete() {
        let conn = test_conn();
        let created = create(&conn, &payload("  arxiv  ")).unwrap();
        assert_eq!(created.name, "arxiv");
        assert!(created.cursor.is_none());
        assert!(created.last_synced_at.is_none());
        assert_eq!(created.config["base_url"], "https://example.org");

        let mut updated_payload = payload("arxiv-mirror");
        updated_payload.enabled = false;
        updated_payload.config = serde_json::json!({ "base_url": "https://mirror.example.org" });
        let updated = update(&conn, created.id, &updated_payload).unwrap();
        assert_eq!(updated.name, "arxiv-mirror");
        assert!(!updated.enabled);
        assert_eq!(updated.config["base_url"], "https://mirror.example.org");

        delete(&conn, created.id).unwrap();
        assert!(get_by_id(&conn, created.id).is_err());
    }

    #[test]
    fn test_unique_name() {
        let conn = test_conn();
        create(&conn, &payload("dup")).unwrap();
        assert!(create(&conn, &payload("dup")).is_err());
    }

    #[test]
    fn test_cursor_and_error_lifecycle() {
        let conn = test_conn();
        let source = create(&conn, &payload("sync")).unwrap();
        assert!(source.cursor.is_none());

        mark_error(&conn, source.id, "connection refused").unwrap();
        let errored = get_by_id(&conn, source.id).unwrap();
        assert_eq!(errored.last_error.as_deref(), Some("connection refused"));
        assert!(errored.cursor.is_none());

        mark_synced(&conn, source.id, Some("128")).unwrap();
        let synced = get_by_id(&conn, source.id).unwrap();
        assert_eq!(synced.cursor.as_deref(), Some("128"));
        assert!(synced.last_error.is_none());
        assert!(synced.last_synced_at.is_some());
    }
}
