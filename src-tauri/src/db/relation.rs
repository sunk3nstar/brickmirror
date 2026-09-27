use rusqlite::{params, Connection, Result};

use crate::models::relation::{CreateRelation, PaperRelation, RelationView};

use super::now_rfc3339;

pub fn create(conn: &Connection, payload: &CreateRelation) -> Result<PaperRelation> {
    let now = now_rfc3339();
    let display = payload.display_name.as_ref().map(|s| s.trim().to_string());
    let is_directed = payload
        .is_directed
        .unwrap_or_else(|| payload.relation_type.trim() == "cites");

    conn.execute(
        "INSERT INTO paper_relations (source_paper_id, target_paper_id, relation_type, display_name, is_directed, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            payload.source_paper_id,
            payload.target_paper_id,
            payload.relation_type.trim(),
            display,
            is_directed as i32,
            now,
        ],
    )?;

    let id = conn.last_insert_rowid();
    get_by_id(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM paper_relations WHERE id = ?1", [id])?;
    Ok(())
}

pub fn list_for_paper(conn: &Connection, paper_id: i64) -> Result<RelationView> {
    let mut stmt = conn.prepare(
        r#"
        SELECT
            pr.id,
            pr.source_paper_id,
            pr.target_paper_id,
            pr.relation_type,
            pr.display_name,
            pr.is_directed,
            pr.created_at,
            sp.title AS source_title,
            tp.title AS target_title
        FROM paper_relations pr
        JOIN papers sp ON sp.id = pr.source_paper_id
        JOIN papers tp ON tp.id = pr.target_paper_id
        WHERE pr.source_paper_id = ?1
        ORDER BY pr.created_at DESC
        "#,
    )?;

    let outgoing = stmt
        .query_map([paper_id], |row| {
            Ok(PaperRelation {
                id: row.get(0)?,
                source_paper_id: row.get(1)?,
                target_paper_id: row.get(2)?,
                relation_type: row.get(3)?,
                display_name: row.get(4)?,
                is_directed: row.get::<_, i32>(5)? != 0,
                created_at: row.get(6)?,
                source_title: row.get(7)?,
                target_title: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut stmt = conn.prepare(
        r#"
        SELECT
            pr.id,
            pr.source_paper_id,
            pr.target_paper_id,
            pr.relation_type,
            pr.display_name,
            pr.is_directed,
            pr.created_at,
            sp.title AS source_title,
            tp.title AS target_title
        FROM paper_relations pr
        JOIN papers sp ON sp.id = pr.source_paper_id
        JOIN papers tp ON tp.id = pr.target_paper_id
        WHERE pr.target_paper_id = ?1
        ORDER BY pr.created_at DESC
        "#,
    )?;

    let incoming = stmt
        .query_map([paper_id], |row| {
            Ok(PaperRelation {
                id: row.get(0)?,
                source_paper_id: row.get(1)?,
                target_paper_id: row.get(2)?,
                relation_type: row.get(3)?,
                display_name: row.get(4)?,
                is_directed: row.get::<_, i32>(5)? != 0,
                created_at: row.get(6)?,
                source_title: row.get(7)?,
                target_title: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(RelationView { outgoing, incoming })
}

fn get_by_id(conn: &Connection, id: i64) -> Result<PaperRelation> {
    conn.query_row(
        r#"
        SELECT
            pr.id,
            pr.source_paper_id,
            pr.target_paper_id,
            pr.relation_type,
            pr.display_name,
            pr.is_directed,
            pr.created_at,
            sp.title AS source_title,
            tp.title AS target_title
        FROM paper_relations pr
        JOIN papers sp ON sp.id = pr.source_paper_id
        JOIN papers tp ON tp.id = pr.target_paper_id
        WHERE pr.id = ?1
        "#,
        [id],
        |row| {
            Ok(PaperRelation {
                id: row.get(0)?,
                source_paper_id: row.get(1)?,
                target_paper_id: row.get(2)?,
                relation_type: row.get(3)?,
                display_name: row.get(4)?,
                is_directed: row.get::<_, i32>(5)? != 0,
                created_at: row.get(6)?,
                source_title: row.get(7)?,
                target_title: row.get(8)?,
            })
        },
    )
}

pub fn list_all_relations(conn: &Connection) -> Result<Vec<PaperRelation>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT
            pr.id,
            pr.source_paper_id,
            pr.target_paper_id,
            pr.relation_type,
            pr.display_name,
            pr.is_directed,
            pr.created_at,
            sp.title AS source_title,
            tp.title AS target_title
        FROM paper_relations pr
        JOIN papers sp ON sp.id = pr.source_paper_id
        JOIN papers tp ON tp.id = pr.target_paper_id
        ORDER BY pr.id ASC
        "#,
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(PaperRelation {
            id: row.get(0)?,
            source_paper_id: row.get(1)?,
            target_paper_id: row.get(2)?,
            relation_type: row.get(3)?,
            display_name: row.get(4)?,
            is_directed: row.get::<_, i32>(5)? != 0,
            created_at: row.get(6)?,
            source_title: row.get(7)?,
            target_title: row.get(8)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>()
}

#[cfg(test)]
mod tests {
    use crate::db::migrations;
    use crate::models::paper::CreatePaper;

    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    fn create_paper(conn: &Connection, title: &str) -> i64 {
        crate::db::paper::create(
            conn,
            &CreatePaper {
                title: title.to_string(),
                authors: None,
                editors: None,
                year: None,
                item_type: None,
                container_title: None,
                volume: None,
                issue: None,
                pages: None,
                doi: None,
                isbn: None,
                url: None,
                abstract_text: None,
                publisher: None,
                place: None,
                edition: None,
                institution: None,
                read_status: Some(0),
                notes: None,
                source: None,
                external_id: None,
                tag_ids: vec![],
                lens_ids: vec![],
            },
        )
        .unwrap()
        .id
    }

    fn relation_payload(source: i64, target: i64, rel_type: &str) -> CreateRelation {
        CreateRelation {
            source_paper_id: source,
            target_paper_id: target,
            relation_type: rel_type.to_string(),
            display_name: None,
            is_directed: None,
        }
    }

    #[test]
    fn test_create_and_list() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");

        let rel = create(
            &conn,
            &CreateRelation {
                source_paper_id: a,
                target_paper_id: b,
                relation_type: " cites ".to_string(),
                display_name: Some(" 引用了 ".to_string()),
                is_directed: None,
            },
        )
        .unwrap();
        assert_eq!(rel.relation_type, "cites");
        assert_eq!(rel.display_name.as_deref(), Some("引用了"));
        assert_eq!(rel.source_title, "Paper A");
        assert_eq!(rel.target_title, "Paper B");

        let view = list_for_paper(&conn, a).unwrap();
        assert_eq!(view.outgoing.len(), 1);
        assert_eq!(view.outgoing[0].id, rel.id);
        assert!(view.incoming.is_empty());
    }

    #[test]
    fn test_incoming_relations() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        create(&conn, &relation_payload(b, a, "cites")).unwrap();

        let view = list_for_paper(&conn, a).unwrap();
        assert!(view.outgoing.is_empty());
        assert_eq!(view.incoming.len(), 1);
        assert_eq!(view.incoming[0].source_title, "Paper B");
        assert_eq!(view.incoming[0].target_title, "Paper A");
    }

    #[test]
    fn test_delete_relation() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        let rel = create(&conn, &relation_payload(a, b, "cites")).unwrap();

        delete(&conn, rel.id).unwrap();
        let view = list_for_paper(&conn, a).unwrap();
        assert!(view.outgoing.is_empty());
        assert!(view.incoming.is_empty());
    }

    #[test]
    fn test_cascade_delete_paper() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        create(&conn, &relation_payload(a, b, "cites")).unwrap();

        crate::db::paper::delete(&conn, a).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM paper_relations", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn test_unique_constraint() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        create(&conn, &relation_payload(a, b, "cites")).unwrap();

        let dup = create(&conn, &relation_payload(a, b, "cites"));
        assert!(dup.is_err());
    }

    #[test]
    fn test_is_directed_backfill_and_default() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        let c = create_paper(&conn, "Paper C");

        // cites 默认有向
        let cites = create(
            &conn,
            &CreateRelation {
                source_paper_id: a,
                target_paper_id: b,
                relation_type: "cites".to_string(),
                display_name: None,
                is_directed: None,
            },
        )
        .unwrap();
        assert!(cites.is_directed);

        // custom 默认无向
        let custom = create(
            &conn,
            &CreateRelation {
                source_paper_id: a,
                target_paper_id: c,
                relation_type: "custom".to_string(),
                display_name: Some("相关".to_string()),
                is_directed: None,
            },
        )
        .unwrap();
        assert!(!custom.is_directed);

        // custom 可显式设为 true
        let custom_directed = create(
            &conn,
            &CreateRelation {
                source_paper_id: b,
                target_paper_id: c,
                relation_type: "custom".to_string(),
                display_name: None,
                is_directed: Some(true),
            },
        )
        .unwrap();
        assert!(custom_directed.is_directed);

        // list_for_paper 也能读到 is_directed
        let view = list_for_paper(&conn, a).unwrap();
        assert_eq!(view.outgoing.len(), 2);
        assert!(view.outgoing.iter().any(|r| !r.is_directed));
    }

    #[test]
    fn test_list_all_relations() {
        let conn = test_conn();
        let a = create_paper(&conn, "Paper A");
        let b = create_paper(&conn, "Paper B");
        let c = create_paper(&conn, "Paper C");
        create(&conn, &relation_payload(a, b, "cites")).unwrap();
        create(&conn, &relation_payload(b, c, "custom")).unwrap();

        let all = list_all_relations(&conn).unwrap();
        assert_eq!(all.len(), 2);
        assert!(all
            .iter()
            .any(|r| r.relation_type == "cites" && r.is_directed));
        assert!(all
            .iter()
            .any(|r| r.relation_type == "custom" && !r.is_directed));
    }
}
