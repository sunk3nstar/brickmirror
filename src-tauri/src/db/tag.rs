use rusqlite::{params, Connection, Result};

use crate::models::tag::{CreateTag, Tag, UpdateTag};

use super::now_rfc3339;

pub fn create(conn: &Connection, payload: &CreateTag) -> Result<Tag> {
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO tags (name, color, created_at) VALUES (?1, ?2, ?3)",
        params![payload.name.trim(), payload.color.trim(), now],
    )?;

    let id = conn.last_insert_rowid();
    get_by_id(conn, id)
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<Tag> {
    conn.query_row(
        "SELECT id, name, color, created_at FROM tags WHERE id = ?1",
        [id],
        |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                created_at: row.get(3)?,
            })
        },
    )
}

pub fn list_all(conn: &Connection) -> Result<Vec<Tag>> {
    let mut stmt =
        conn.prepare("SELECT id, name, color, created_at FROM tags ORDER BY name ASC")?;

    let tags = stmt
        .query_map([], |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(tags)
}

pub fn update(conn: &Connection, id: i64, payload: &UpdateTag) -> Result<Tag> {
    conn.execute(
        "UPDATE tags SET name = ?1, color = ?2 WHERE id = ?3",
        params![payload.name.trim(), payload.color.trim(), id],
    )?;
    get_by_id(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM tags WHERE id = ?1", [id])?;
    Ok(())
}

pub fn get_by_paper_id(conn: &Connection, paper_id: i64) -> Result<Vec<Tag>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT t.id, t.name, t.color, t.created_at
        FROM tags t
        JOIN paper_tags pt ON pt.tag_id = t.id
        WHERE pt.paper_id = ?1
        ORDER BY t.name ASC
        "#,
    )?;

    let tags = stmt
        .query_map([paper_id], |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(tags)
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

    fn tag_payload(name: &str, color: &str) -> CreateTag {
        CreateTag {
            name: name.to_string(),
            color: color.to_string(),
        }
    }

    fn paper_payload(title: &str, tag_ids: Vec<i64>) -> CreatePaper {
        CreatePaper {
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
            tag_ids,
        }
    }

    #[test]
    fn test_create_and_get() {
        let conn = test_conn();
        let tag = create(&conn, &tag_payload("  ai  ", "#3b82f6")).unwrap();
        assert_eq!(tag.name, "ai");
        assert_eq!(tag.color, "#3b82f6");
        assert!(!tag.created_at.is_empty());

        let fetched = get_by_id(&conn, tag.id).unwrap();
        assert_eq!(fetched.id, tag.id);
        assert_eq!(fetched.name, "ai");
    }

    #[test]
    fn test_update() {
        let conn = test_conn();
        let tag = create(&conn, &tag_payload("old", "#000000")).unwrap();
        let updated = update(
            &conn,
            tag.id,
            &UpdateTag {
                name: "new".to_string(),
                color: "#ffffff".to_string(),
            },
        )
        .unwrap();
        assert_eq!(updated.name, "new");
        assert_eq!(updated.color, "#ffffff");
    }

    #[test]
    fn test_delete() {
        let conn = test_conn();
        let tag = create(&conn, &tag_payload("gone", "#000000")).unwrap();
        delete(&conn, tag.id).unwrap();
        assert!(get_by_id(&conn, tag.id).is_err());
    }

    #[test]
    fn test_list_all_sorted() {
        let conn = test_conn();
        create(&conn, &tag_payload("beta", "#000000")).unwrap();
        create(&conn, &tag_payload("alpha", "#000000")).unwrap();
        let tags = list_all(&conn).unwrap();
        assert_eq!(tags.len(), 2);
        assert_eq!(tags[0].name, "alpha");
        assert_eq!(tags[1].name, "beta");
    }

    #[test]
    fn test_unique_name_constraint() {
        let conn = test_conn();
        create(&conn, &tag_payload("dup", "#000000")).unwrap();
        let dup = create(&conn, &tag_payload("dup", "#111111"));
        assert!(dup.is_err());
    }

    #[test]
    fn test_get_by_paper_id() {
        let conn = test_conn();
        let tag = create(&conn, &tag_payload("paper-tag", "#000000")).unwrap();
        let paper =
            crate::db::paper::create(&conn, &paper_payload("Tagged", vec![tag.id])).unwrap();

        let tags = get_by_paper_id(&conn, paper.id).unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0].name, "paper-tag");
    }

    #[test]
    fn test_delete_cascades_paper_tags() {
        let conn = test_conn();
        let tag = create(&conn, &tag_payload("cascade", "#000000")).unwrap();
        crate::db::paper::create(&conn, &paper_payload("Cascade", vec![tag.id])).unwrap();

        delete(&conn, tag.id).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM paper_tags", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
