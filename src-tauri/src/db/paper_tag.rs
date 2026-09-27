use rusqlite::{Connection, Result};

pub fn set_tags(conn: &Connection, paper_id: i64, tag_ids: &[i64]) -> Result<()> {
    conn.execute("DELETE FROM paper_tags WHERE paper_id = ?1", [paper_id])?;

    for tag_id in tag_ids {
        conn.execute(
            "INSERT INTO paper_tags (paper_id, tag_id) VALUES (?1, ?2)",
            [paper_id, *tag_id],
        )?;
    }

    Ok(())
}

/// 并入标签（只增不删），已存在的关联忽略。返回是否新增了关联。
pub fn add_tags(conn: &Connection, paper_id: i64, tag_ids: &[i64]) -> Result<bool> {
    let mut changed = false;
    for tag_id in tag_ids {
        let inserted = conn.execute(
            "INSERT OR IGNORE INTO paper_tags (paper_id, tag_id) VALUES (?1, ?2)",
            [paper_id, *tag_id],
        )?;
        changed |= inserted > 0;
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use crate::db::migrations;
    use crate::models::paper::CreatePaper;
    use crate::models::tag::CreateTag;

    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    fn create_tag(conn: &Connection, name: &str) -> crate::models::tag::Tag {
        crate::db::tag::create(
            conn,
            &CreateTag {
                name: name.to_string(),
                color: "#000000".to_string(),
            },
        )
        .unwrap()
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
            source: None,
            external_id: None,
            tag_ids,
            lens_ids: vec![],
        }
    }

    #[test]
    fn test_set_tags_replaces_existing() {
        let conn = test_conn();
        let tag_a = create_tag(&conn, "a");
        let tag_b = create_tag(&conn, "b");
        let tag_c = create_tag(&conn, "c");

        let paper =
            crate::db::paper::create(&conn, &paper_payload("P", vec![tag_a.id, tag_b.id])).unwrap();

        set_tags(&conn, paper.id, &[tag_a.id, tag_c.id]).unwrap();

        let tags = crate::db::tag::get_by_paper_id(&conn, paper.id).unwrap();
        let names: Vec<String> = tags.iter().map(|t| t.name.clone()).collect();
        assert_eq!(names, vec!["a", "c"]);
    }

    #[test]
    fn test_set_tags_empty_clears() {
        let conn = test_conn();
        let tag_a = create_tag(&conn, "a");
        let paper = crate::db::paper::create(&conn, &paper_payload("P", vec![tag_a.id])).unwrap();

        set_tags(&conn, paper.id, &[]).unwrap();

        let tags = crate::db::tag::get_by_paper_id(&conn, paper.id).unwrap();
        assert!(tags.is_empty());
    }
}
