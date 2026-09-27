use rusqlite::{params, Connection, OptionalExtension, Result};

use crate::models::lens::{CreateLens, Lens, UpdateLens};

use super::now_rfc3339;

const LENS_SELECT: &str = r#"
SELECT l.id, l.name, l.color, l.created_at,
       (SELECT COUNT(*) FROM paper_lenses pl WHERE pl.lens_id = l.id) AS paper_count
FROM lenses l
"#;

pub fn create(conn: &Connection, payload: &CreateLens) -> Result<Lens> {
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO lenses (name, color, created_at) VALUES (?1, ?2, ?3)",
        params![payload.name.trim(), payload.color.trim(), now],
    )?;

    let id = conn.last_insert_rowid();
    get_by_id(conn, id)
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<Lens> {
    conn.query_row(
        &format!("{} WHERE l.id = ?1", LENS_SELECT),
        [id],
        lens_from_row,
    )
}

pub fn list_all(conn: &Connection) -> Result<Vec<Lens>> {
    let mut stmt = conn.prepare(&format!("{} ORDER BY l.name ASC", LENS_SELECT))?;

    let lenses = stmt
        .query_map([], lens_from_row)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(lenses)
}

pub fn update(conn: &Connection, id: i64, payload: &UpdateLens) -> Result<Lens> {
    conn.execute(
        "UPDATE lenses SET name = ?1, color = ?2 WHERE id = ?3",
        params![payload.name.trim(), payload.color.trim(), id],
    )?;
    get_by_id(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM lenses WHERE id = ?1", [id])?;
    Ok(())
}

/// 按名称查找透镜 id，不存在则创建（收录时按名称自动创建）。
/// 空名或超过 16 字符（与前端约定一致）的名称返回 None，不创建。
pub fn find_or_create(conn: &Connection, name: &str, color: Option<&str>) -> Result<Option<i64>> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 16 {
        return Ok(None);
    }

    let existing: Option<i64> = conn
        .query_row("SELECT id FROM lenses WHERE name = ?1", [trimmed], |row| {
            row.get(0)
        })
        .optional()?;
    if let Some(id) = existing {
        return Ok(Some(id));
    }

    let color = color
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .unwrap_or("#3b82f6");
    let lens = create(
        conn,
        &CreateLens {
            name: trimmed.to_string(),
            color: color.to_string(),
        },
    )?;
    Ok(Some(lens.id))
}

pub fn get_paper_lens_ids(conn: &Connection, paper_id: i64) -> Result<Vec<i64>> {
    let mut stmt =
        conn.prepare("SELECT lens_id FROM paper_lenses WHERE paper_id = ?1 ORDER BY lens_id ASC")?;

    let ids = stmt
        .query_map([paper_id], |row| row.get(0))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(ids)
}

/// 全量替换一篇文献的 lens 成员关系（保存文献时调用）。
pub fn set_paper_lenses(conn: &Connection, paper_id: i64, lens_ids: &[i64]) -> Result<()> {
    conn.execute("DELETE FROM paper_lenses WHERE paper_id = ?1", [paper_id])?;

    for lens_id in lens_ids {
        conn.execute(
            "INSERT INTO paper_lenses (paper_id, lens_id) VALUES (?1, ?2)",
            [paper_id, *lens_id],
        )?;
    }

    Ok(())
}

/// 把多篇文献加入某个 lens（导入时调用），已存在的成员关系忽略。
pub fn assign_papers_to_lens(conn: &Connection, lens_id: i64, paper_ids: &[i64]) -> Result<()> {
    for paper_id in paper_ids {
        conn.execute(
            "INSERT OR IGNORE INTO paper_lenses (paper_id, lens_id) VALUES (?1, ?2)",
            [*paper_id, lens_id],
        )?;
    }

    Ok(())
}

fn lens_from_row(row: &rusqlite::Row) -> Result<Lens> {
    Ok(Lens {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        created_at: row.get(3)?,
        paper_count: row.get(4)?,
    })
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

    fn lens_payload(name: &str, color: &str) -> CreateLens {
        CreateLens {
            name: name.to_string(),
            color: color.to_string(),
        }
    }

    fn paper_payload(title: &str) -> CreatePaper {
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
            tag_ids: vec![],
            lens_ids: vec![],
        }
    }

    #[test]
    fn test_create_and_get() {
        let conn = test_conn();
        let lens = create(&conn, &lens_payload("  cv  ", "#3b82f6")).unwrap();
        assert_eq!(lens.name, "cv");
        assert_eq!(lens.color, "#3b82f6");
        assert!(!lens.created_at.is_empty());
        assert_eq!(lens.paper_count, 0);

        let fetched = get_by_id(&conn, lens.id).unwrap();
        assert_eq!(fetched.id, lens.id);
        assert_eq!(fetched.name, "cv");
    }

    #[test]
    fn test_update() {
        let conn = test_conn();
        let lens = create(&conn, &lens_payload("old", "#000000")).unwrap();
        let updated = update(
            &conn,
            lens.id,
            &UpdateLens {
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
        let lens = create(&conn, &lens_payload("gone", "#000000")).unwrap();
        delete(&conn, lens.id).unwrap();
        assert!(get_by_id(&conn, lens.id).is_err());
    }

    #[test]
    fn test_list_all_sorted_with_paper_count() {
        let conn = test_conn();
        let beta = create(&conn, &lens_payload("beta", "#000000")).unwrap();
        create(&conn, &lens_payload("alpha", "#000000")).unwrap();

        let p1 = crate::db::paper::create(&conn, &paper_payload("P1")).unwrap();
        let p2 = crate::db::paper::create(&conn, &paper_payload("P2")).unwrap();
        set_paper_lenses(&conn, p1.id, &[beta.id]).unwrap();
        set_paper_lenses(&conn, p2.id, &[beta.id]).unwrap();

        let lenses = list_all(&conn).unwrap();
        assert_eq!(lenses.len(), 2);
        assert_eq!(lenses[0].name, "alpha");
        assert_eq!(lenses[0].paper_count, 0);
        assert_eq!(lenses[1].name, "beta");
        assert_eq!(lenses[1].paper_count, 2);
    }

    #[test]
    fn test_unique_name_constraint() {
        let conn = test_conn();
        create(&conn, &lens_payload("dup", "#000000")).unwrap();
        let dup = create(&conn, &lens_payload("dup", "#111111"));
        assert!(dup.is_err());
    }

    #[test]
    fn test_set_paper_lenses_replaces_existing() {
        let conn = test_conn();
        let lens_a = create(&conn, &lens_payload("a", "#000000")).unwrap();
        let lens_b = create(&conn, &lens_payload("b", "#000000")).unwrap();
        let lens_c = create(&conn, &lens_payload("c", "#000000")).unwrap();

        let paper = crate::db::paper::create(&conn, &paper_payload("P")).unwrap();
        set_paper_lenses(&conn, paper.id, &[lens_a.id, lens_b.id]).unwrap();
        set_paper_lenses(&conn, paper.id, &[lens_a.id, lens_c.id]).unwrap();

        let ids = get_paper_lens_ids(&conn, paper.id).unwrap();
        assert_eq!(ids, vec![lens_a.id, lens_c.id]);
    }

    #[test]
    fn test_set_paper_lenses_empty_clears() {
        let conn = test_conn();
        let lens_a = create(&conn, &lens_payload("a", "#000000")).unwrap();
        let paper = crate::db::paper::create(&conn, &paper_payload("P")).unwrap();
        set_paper_lenses(&conn, paper.id, &[lens_a.id]).unwrap();

        set_paper_lenses(&conn, paper.id, &[]).unwrap();
        assert!(get_paper_lens_ids(&conn, paper.id).unwrap().is_empty());
    }

    #[test]
    fn test_assign_papers_to_lens_idempotent() {
        let conn = test_conn();
        let lens = create(&conn, &lens_payload("import", "#000000")).unwrap();
        let p1 = crate::db::paper::create(&conn, &paper_payload("P1")).unwrap();
        let p2 = crate::db::paper::create(&conn, &paper_payload("P2")).unwrap();

        assign_papers_to_lens(&conn, lens.id, &[p1.id, p2.id]).unwrap();
        // 重复调用不产生重复行
        assign_papers_to_lens(&conn, lens.id, &[p1.id, p2.id]).unwrap();

        assert_eq!(get_by_id(&conn, lens.id).unwrap().paper_count, 2);
        assert_eq!(get_paper_lens_ids(&conn, p1.id).unwrap(), vec![lens.id]);
    }

    #[test]
    fn test_delete_lens_cascades_membership_but_keeps_paper() {
        let conn = test_conn();
        let lens = create(&conn, &lens_payload("cascade", "#000000")).unwrap();
        let paper = crate::db::paper::create(&conn, &paper_payload("Cascade")).unwrap();
        set_paper_lenses(&conn, paper.id, &[lens.id]).unwrap();

        delete(&conn, lens.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM paper_lenses", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
        // 文献本身保留
        assert!(crate::db::paper::get_by_id(&conn, paper.id).is_ok());
    }

    #[test]
    fn test_delete_paper_cascades_paper_lenses() {
        let conn = test_conn();
        let lens = create(&conn, &lens_payload("keep", "#000000")).unwrap();
        let paper = crate::db::paper::create(&conn, &paper_payload("Gone")).unwrap();
        set_paper_lenses(&conn, paper.id, &[lens.id]).unwrap();

        crate::db::paper::delete(&conn, paper.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM paper_lenses", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
        assert_eq!(get_by_id(&conn, lens.id).unwrap().paper_count, 0);
    }
}
