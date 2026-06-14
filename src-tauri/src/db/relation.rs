use rusqlite::{params, Connection, Result};

use crate::models::relation::{CreateRelation, PaperRelation, RelationView};

use super::now_rfc3339;

pub fn create(conn: &Connection, payload: &CreateRelation) -> Result<PaperRelation> {
    let now = now_rfc3339();
    let display = payload.display_name.as_ref().map(|s| s.trim().to_string());

    conn.execute(
        "INSERT INTO paper_relations (source_paper_id, target_paper_id, relation_type, display_name, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            payload.source_paper_id,
            payload.target_paper_id,
            payload.relation_type.trim(),
            display,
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
                created_at: row.get(5)?,
                source_title: row.get(6)?,
                target_title: row.get(7)?,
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
                created_at: row.get(5)?,
                source_title: row.get(6)?,
                target_title: row.get(7)?,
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
                created_at: row.get(5)?,
                source_title: row.get(6)?,
                target_title: row.get(7)?,
            })
        },
    )
}
