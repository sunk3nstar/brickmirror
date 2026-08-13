use rusqlite::{params, Connection, Result};

use crate::models::paper::{CreatePaper, Paper, UpdatePaper};
use crate::models::query::PaperQuery;

use super::{now_rfc3339, tag};

pub fn create(conn: &Connection, payload: &CreatePaper) -> Result<Paper> {
    let now = now_rfc3339();
    let read_status = payload.read_status.unwrap_or(0);

    conn.execute(
        r#"
        INSERT INTO papers (
            title, authors, year, journal, volume, issue, pages, doi, isbn, url,
            abstract, publisher, read_status, notes, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
        "#,
        params![
            payload.title.trim(),
            payload.authors.as_deref(),
            payload.year,
            payload.journal.as_deref(),
            payload.volume.as_deref(),
            payload.issue.as_deref(),
            payload.pages.as_deref(),
            payload.doi.as_deref(),
            payload.isbn.as_deref(),
            payload.url.as_deref(),
            payload.abstract_text.as_deref(),
            payload.publisher.as_deref(),
            read_status,
            payload.notes.as_deref(),
            &now,
            &now,
        ],
    )?;

    let id = conn.last_insert_rowid();
    if !payload.tag_ids.is_empty() {
        super::paper_tag::set_tags(conn, id, &payload.tag_ids)?;
    }

    get_by_id(conn, id)
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<Paper> {
    let paper = conn.query_row(
        "SELECT id, title, authors, year, journal, volume, issue, pages, doi, isbn, url, abstract, publisher, read_status, notes, created_at, updated_at FROM papers WHERE id = ?1",
        [id],
        |row| {
            Ok(Paper {
                id: row.get(0)?,
                title: row.get(1)?,
                authors: row.get(2)?,
                year: row.get(3)?,
                journal: row.get(4)?,
                volume: row.get(5)?,
                issue: row.get(6)?,
                pages: row.get(7)?,
                doi: row.get(8)?,
                isbn: row.get(9)?,
                url: row.get(10)?,
                abstract_text: row.get(11)?,
                publisher: row.get(12)?,
                read_status: row.get(13)?,
                notes: row.get(14)?,
                created_at: row.get(15)?,
                updated_at: row.get(16)?,
                tags: vec![],
            })
        },
    )?;

    Ok(attach_tags(conn, paper)?)
}

pub fn list(conn: &Connection, query: &PaperQuery) -> Result<Vec<Paper>> {
    let mut where_clauses: Vec<String> = Vec::new();
    let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(keyword) = &query.keyword {
        if !keyword.trim().is_empty() {
            let pattern = format!("%{}%", keyword.trim());
            where_clauses.push(
                "(title LIKE ? OR authors LIKE ? OR journal LIKE ? OR abstract LIKE ? OR doi LIKE ? OR publisher LIKE ?)".to_string(),
            );
            for _ in 0..6 {
                params.push(Box::new(pattern.clone()));
            }
        }
    }

    if !query.tag_ids.is_empty() {
        let placeholders: Vec<String> = query.tag_ids.iter().map(|_| "?".to_string()).collect();
        let tag_sql = if query.tag_mode.eq_ignore_ascii_case("all") {
            format!(
                "id IN (SELECT paper_id FROM paper_tags WHERE tag_id IN ({}) GROUP BY paper_id HAVING COUNT(DISTINCT tag_id) = {})",
                placeholders.join(","),
                query.tag_ids.len()
            )
        } else {
            format!(
                "id IN (SELECT paper_id FROM paper_tags WHERE tag_id IN ({}))",
                placeholders.join(",")
            )
        };
        where_clauses.push(tag_sql);
        for id in &query.tag_ids {
            params.push(Box::new(*id));
        }
    }

    if let Some(status) = query.read_status {
        where_clauses.push("read_status = ?".to_string());
        params.push(Box::new(status));
    }

    let where_sql = if where_clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", where_clauses.join(" AND "))
    };

    // limit <= 0 时传 -1：SQLite 的 LIMIT -1 表示无上限（返回全部行）
    let limit = if query.limit > 0 { query.limit } else { -1 };
    let offset = query.offset.max(0);

    let order_col = match query.sort_by.as_str() {
        "year" => "year",
        "title" => "title",
        "created_at" => "created_at",
        _ => "updated_at",
    };
    let order_dir = if query.sort_order.eq_ignore_ascii_case("asc") {
        "ASC"
    } else {
        "DESC"
    };

    let sql = format!(
        "SELECT id, title, authors, year, journal, volume, issue, pages, doi, isbn, url, abstract, publisher, read_status, notes, created_at, updated_at FROM papers {} ORDER BY {} {} LIMIT ? OFFSET ?",
        where_sql, order_col, order_dir
    );

    params.push(Box::new(limit));
    params.push(Box::new(offset));

    let param_refs: Vec<&dyn rusqlite::ToSql> = params
        .iter()
        .map(|p| &**p as &dyn rusqlite::ToSql)
        .collect();

    let mut stmt = conn.prepare(&sql)?;
    let papers = stmt
        .query_map(param_refs.as_slice(), |row| {
            Ok(Paper {
                id: row.get(0)?,
                title: row.get(1)?,
                authors: row.get(2)?,
                year: row.get(3)?,
                journal: row.get(4)?,
                volume: row.get(5)?,
                issue: row.get(6)?,
                pages: row.get(7)?,
                doi: row.get(8)?,
                isbn: row.get(9)?,
                url: row.get(10)?,
                abstract_text: row.get(11)?,
                publisher: row.get(12)?,
                read_status: row.get(13)?,
                notes: row.get(14)?,
                created_at: row.get(15)?,
                updated_at: row.get(16)?,
                tags: vec![],
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut result = Vec::with_capacity(papers.len());
    for paper in papers {
        result.push(attach_tags(conn, paper)?);
    }
    Ok(result)
}

pub fn update(conn: &Connection, id: i64, payload: &UpdatePaper) -> Result<Paper> {
    let existing = get_by_id(conn, id)?;

    let title = payload.title.as_ref().unwrap_or(&existing.title).clone();
    let authors = payload.authors.clone().or(existing.authors.clone());
    let year = payload.year.or(existing.year);
    let journal = payload.journal.clone().or(existing.journal.clone());
    let volume = payload.volume.clone().or(existing.volume.clone());
    let issue = payload.issue.clone().or(existing.issue.clone());
    let pages = payload.pages.clone().or(existing.pages.clone());
    let doi = payload.doi.clone().or(existing.doi.clone());
    let isbn = payload.isbn.clone().or(existing.isbn.clone());
    let url = payload.url.clone().or(existing.url.clone());
    let abstract_text = payload
        .abstract_text
        .clone()
        .or(existing.abstract_text.clone());
    let publisher = payload.publisher.clone().or(existing.publisher.clone());
    let read_status = payload.read_status.unwrap_or(existing.read_status);
    let notes = payload.notes.clone().or(existing.notes.clone());

    let now = now_rfc3339();

    conn.execute(
        r#"
        UPDATE papers SET
            title = ?1, authors = ?2, year = ?3, journal = ?4, volume = ?5, issue = ?6, pages = ?7,
            doi = ?8, isbn = ?9, url = ?10, abstract = ?11, publisher = ?12,
            read_status = ?13, notes = ?14, updated_at = ?15
        WHERE id = ?16
        "#,
        params![
            title.trim(),
            authors.as_deref(),
            year,
            journal.as_deref(),
            volume.as_deref(),
            issue.as_deref(),
            pages.as_deref(),
            doi.as_deref(),
            isbn.as_deref(),
            url.as_deref(),
            abstract_text.as_deref(),
            publisher.as_deref(),
            read_status,
            notes.as_deref(),
            now,
            id,
        ],
    )?;

    if let Some(tag_ids) = &payload.tag_ids {
        super::paper_tag::set_tags(conn, id, tag_ids)?;
    }

    get_by_id(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM papers WHERE id = ?1", [id])?;
    Ok(())
}

fn attach_tags(conn: &Connection, mut paper: Paper) -> Result<Paper> {
    paper.tags = tag::get_by_paper_id(conn, paper.id)?;
    Ok(paper)
}

#[cfg(test)]
mod tests {
    use crate::db::migrations;
    use crate::models::query::PaperQuery;
    use crate::models::tag::{CreateTag, Tag};

    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    fn create_paper(title: &str, year: Option<i32>) -> CreatePaper {
        CreatePaper {
            title: title.to_string(),
            authors: Some("Test Author".to_string()),
            year,
            journal: Some("Test Journal".to_string()),
            volume: None,
            issue: None,
            pages: None,
            doi: None,
            isbn: None,
            url: None,
            abstract_text: None,
            publisher: None,
            read_status: Some(0),
            notes: None,
            tag_ids: vec![],
        }
    }

    fn create_tag(conn: &Connection, name: &str) -> Tag {
        crate::db::tag::create(
            conn,
            &CreateTag {
                name: name.to_string(),
                color: "#ff0000".to_string(),
            },
        )
        .unwrap()
    }

    #[test]
    fn test_create_and_get() {
        let conn = test_conn();
        let paper = create(&conn, &create_paper("  Rust in Action  ", Some(2021))).unwrap();
        assert_eq!(paper.title, "Rust in Action");
        assert_eq!(paper.authors.as_deref(), Some("Test Author"));
        assert_eq!(paper.year, Some(2021));
        assert_eq!(paper.read_status, 0);
        assert!(!paper.created_at.is_empty());
        assert!(!paper.updated_at.is_empty());
        assert!(paper.tags.is_empty());

        let fetched = get_by_id(&conn, paper.id).unwrap();
        assert_eq!(fetched.id, paper.id);
        assert_eq!(fetched.title, "Rust in Action");
    }

    #[test]
    fn test_get_missing_returns_error() {
        let conn = test_conn();
        assert!(get_by_id(&conn, 999).is_err());
    }

    #[test]
    fn test_create_with_tags_and_update_tags() {
        let conn = test_conn();
        let tag_a = create_tag(&conn, "alpha");
        let tag_b = create_tag(&conn, "beta");

        let mut payload = create_paper("Tagged Paper", Some(2020));
        payload.tag_ids = vec![tag_a.id, tag_b.id];
        let paper = create(&conn, &payload).unwrap();
        assert_eq!(paper.tags.len(), 2);

        let updated = update(
            &conn,
            paper.id,
            &UpdatePaper {
                tag_ids: Some(vec![tag_a.id]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.tags.len(), 1);
        assert_eq!(updated.tags[0].name, "alpha");
    }

    #[test]
    fn test_update_fields() {
        let conn = test_conn();
        let paper = create(&conn, &create_paper("Old Title", Some(2020))).unwrap();

        let updated = update(
            &conn,
            paper.id,
            &UpdatePaper {
                title: Some("New Title".to_string()),
                year: Some(2022),
                read_status: Some(2),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.title, "New Title");
        assert_eq!(updated.year, Some(2022));
        assert_eq!(updated.read_status, 2);
        // 未提供的字段保持原值
        assert_eq!(updated.authors.as_deref(), Some("Test Author"));
        assert!(!updated.updated_at.is_empty());
    }

    #[test]
    fn test_delete() {
        let conn = test_conn();
        let paper = create(&conn, &create_paper("To Delete", None)).unwrap();
        delete(&conn, paper.id).unwrap();
        assert!(get_by_id(&conn, paper.id).is_err());
    }

    #[test]
    fn test_delete_cascades_paper_tags() {
        let conn = test_conn();
        let tag_a = create_tag(&conn, "alpha");
        let mut payload = create_paper("Cascade", None);
        payload.tag_ids = vec![tag_a.id];
        let paper = create(&conn, &payload).unwrap();

        delete(&conn, paper.id).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM paper_tags", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn test_list_keyword_search() {
        let conn = test_conn();
        create(&conn, &create_paper("Machine Learning Basics", Some(2020))).unwrap();
        create(&conn, &create_paper("Deep Learning Advanced", Some(2021))).unwrap();
        create(&conn, &create_paper("Cooking 101", Some(2022))).unwrap();

        let query = PaperQuery {
            keyword: Some("learning".to_string()),
            ..Default::default()
        };
        let papers = list(&conn, &query).unwrap();
        assert_eq!(papers.len(), 2);
    }

    #[test]
    fn test_list_tag_filter_any_and_all() {
        let conn = test_conn();
        let tag_a = create_tag(&conn, "alpha");
        let tag_b = create_tag(&conn, "beta");

        let mut p1 = create_paper("P1", None);
        p1.tag_ids = vec![tag_a.id];
        create(&conn, &p1).unwrap();

        let mut p2 = create_paper("P2", None);
        p2.tag_ids = vec![tag_a.id, tag_b.id];
        create(&conn, &p2).unwrap();

        let mut p3 = create_paper("P3", None);
        p3.tag_ids = vec![tag_b.id];
        create(&conn, &p3).unwrap();

        let any = PaperQuery {
            tag_ids: vec![tag_a.id, tag_b.id],
            tag_mode: "any".to_string(),
            ..Default::default()
        };
        assert_eq!(list(&conn, &any).unwrap().len(), 3);

        let all = PaperQuery {
            tag_ids: vec![tag_a.id, tag_b.id],
            tag_mode: "all".to_string(),
            ..Default::default()
        };
        let papers = list(&conn, &all).unwrap();
        assert_eq!(papers.len(), 1);
        assert_eq!(papers[0].title, "P2");
    }

    #[test]
    fn test_list_filter_read_status() {
        let conn = test_conn();
        let mut unread = create_paper("Unread", None);
        unread.read_status = Some(0);
        create(&conn, &unread).unwrap();

        let mut read = create_paper("Read", None);
        read.read_status = Some(2);
        create(&conn, &read).unwrap();

        let query = PaperQuery {
            read_status: Some(2),
            ..Default::default()
        };
        let papers = list(&conn, &query).unwrap();
        assert_eq!(papers.len(), 1);
        assert_eq!(papers[0].title, "Read");
    }

    #[test]
    fn test_list_sort_year_and_pagination() {
        let conn = test_conn();
        create(&conn, &create_paper("A", Some(2020))).unwrap();
        create(&conn, &create_paper("B", Some(2022))).unwrap();
        create(&conn, &create_paper("C", Some(2021))).unwrap();

        let asc = PaperQuery {
            sort_by: "year".to_string(),
            sort_order: "asc".to_string(),
            limit: 10,
            offset: 0,
            ..Default::default()
        };
        let papers = list(&conn, &asc).unwrap();
        let years: Vec<i32> = papers.iter().filter_map(|p| p.year).collect();
        assert_eq!(years, vec![2020, 2021, 2022]);

        let page = PaperQuery {
            sort_by: "year".to_string(),
            sort_order: "asc".to_string(),
            limit: 1,
            offset: 1,
            ..Default::default()
        };
        let papers = list(&conn, &page).unwrap();
        assert_eq!(papers.len(), 1);
        assert_eq!(papers[0].year, Some(2021));

        let desc = PaperQuery {
            sort_by: "year".to_string(),
            sort_order: "desc".to_string(),
            limit: 10,
            offset: 0,
            ..Default::default()
        };
        let years: Vec<i32> = list(&conn, &desc)
            .unwrap()
            .iter()
            .filter_map(|p| p.year)
            .collect();
        assert_eq!(years, vec![2022, 2021, 2020]);
    }

    #[test]
    fn test_list_zero_limit_returns_all() {
        let conn = test_conn();
        create(&conn, &create_paper("A", Some(2020))).unwrap();
        create(&conn, &create_paper("B", Some(2021))).unwrap();
        create(&conn, &create_paper("C", Some(2022))).unwrap();

        // limit: 0 表示无上限，应返回全部而非被旧行为（0 -> 1000 兜底）影响
        let query = PaperQuery {
            limit: 0,
            offset: 0,
            ..Default::default()
        };
        let papers = list(&conn, &query).unwrap();
        assert_eq!(papers.len(), 3);

        // 负 limit 同样表示无上限
        let query = PaperQuery {
            limit: -1,
            offset: 0,
            ..Default::default()
        };
        let papers = list(&conn, &query).unwrap();
        assert_eq!(papers.len(), 3);

        // 显式正 limit 仍生效
        let query = PaperQuery {
            limit: 2,
            offset: 0,
            ..Default::default()
        };
        let papers = list(&conn, &query).unwrap();
        assert_eq!(papers.len(), 2);
    }
}
