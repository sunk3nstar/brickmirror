use rusqlite::{params, Connection, Result};

use crate::models::paper::{CreatePaper, Paper, PaperFill, UpdatePaper};
use crate::models::query::PaperQuery;

use super::{now_rfc3339, tag};

pub fn create(conn: &Connection, payload: &CreatePaper) -> Result<Paper> {
    let now = now_rfc3339();
    let read_status = payload.read_status.unwrap_or(0);
    let item_type = payload.item_type.as_deref().unwrap_or("journalArticle");
    // 仅当标记了来源（收录/BibTeX 导入）时才记录入库时间
    let ingested_at = payload
        .source
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|_| now.clone());

    conn.execute(
        r#"
        INSERT INTO papers (
            title, authors, editors, year, item_type, container_title, volume, issue, pages, doi, isbn, url,
            abstract, publisher, place, edition, institution, read_status, notes,
            source, external_id, ingested_at, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)
        "#,
        params![
            payload.title.trim(),
            payload.authors.as_deref(),
            payload.editors.as_deref(),
            payload.year,
            item_type,
            payload.container_title.as_deref(),
            payload.volume.as_deref(),
            payload.issue.as_deref(),
            payload.pages.as_deref(),
            payload.doi.as_deref(),
            payload.isbn.as_deref(),
            payload.url.as_deref(),
            payload.abstract_text.as_deref(),
            payload.publisher.as_deref(),
            payload.place.as_deref(),
            payload.edition.as_deref(),
            payload.institution.as_deref(),
            read_status,
            payload.notes.as_deref(),
            payload.source.as_deref(),
            payload.external_id.as_deref(),
            ingested_at.as_deref(),
            &now,
            &now,
        ],
    )?;

    let id = conn.last_insert_rowid();
    if !payload.tag_ids.is_empty() {
        super::paper_tag::set_tags(conn, id, &payload.tag_ids)?;
    }
    if !payload.lens_ids.is_empty() {
        super::lens::set_paper_lenses(conn, id, &payload.lens_ids)?;
    }

    get_by_id(conn, id)
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<Paper> {
    let paper = conn.query_row(
        "SELECT id, title, authors, editors, year, item_type, container_title, volume, issue, pages, doi, isbn, url, abstract, publisher, place, edition, institution, read_status, notes, source, external_id, ingested_at, created_at, updated_at FROM papers WHERE id = ?1",
        [id],
        |row| {
            Ok(Paper {
                id: row.get(0)?,
                title: row.get(1)?,
                authors: row.get(2)?,
                editors: row.get(3)?,
                year: row.get(4)?,
                item_type: row.get(5)?,
                container_title: row.get(6)?,
                volume: row.get(7)?,
                issue: row.get(8)?,
                pages: row.get(9)?,
                doi: row.get(10)?,
                isbn: row.get(11)?,
                url: row.get(12)?,
                abstract_text: row.get(13)?,
                publisher: row.get(14)?,
                place: row.get(15)?,
                edition: row.get(16)?,
                institution: row.get(17)?,
                read_status: row.get(18)?,
                notes: row.get(19)?,
                source: row.get(20)?,
                external_id: row.get(21)?,
                ingested_at: row.get(22)?,
                created_at: row.get(23)?,
                updated_at: row.get(24)?,
                tags: vec![],
                lens_ids: vec![],
            })
        },
    )?;

    Ok(attach_details(conn, paper)?)
}

pub fn list(conn: &Connection, query: &PaperQuery) -> Result<Vec<Paper>> {
    let mut where_clauses: Vec<String> = Vec::new();
    let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(keyword) = &query.keyword {
        if !keyword.trim().is_empty() {
            let pattern = format!("%{}%", keyword.trim());
            where_clauses.push(
                "(title LIKE ? OR authors LIKE ? OR container_title LIKE ? OR abstract LIKE ? OR doi LIKE ? OR publisher LIKE ?)".to_string(),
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

    if let Some(lens_id) = query.lens_id {
        where_clauses
            .push("id IN (SELECT paper_id FROM paper_lenses WHERE lens_id = ?)".to_string());
        params.push(Box::new(lens_id));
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
        "SELECT id, title, authors, editors, year, item_type, container_title, volume, issue, pages, doi, isbn, url, abstract, publisher, place, edition, institution, read_status, notes, source, external_id, ingested_at, created_at, updated_at FROM papers {} ORDER BY {} {} LIMIT ? OFFSET ?",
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
                editors: row.get(3)?,
                year: row.get(4)?,
                item_type: row.get(5)?,
                container_title: row.get(6)?,
                volume: row.get(7)?,
                issue: row.get(8)?,
                pages: row.get(9)?,
                doi: row.get(10)?,
                isbn: row.get(11)?,
                url: row.get(12)?,
                abstract_text: row.get(13)?,
                publisher: row.get(14)?,
                place: row.get(15)?,
                edition: row.get(16)?,
                institution: row.get(17)?,
                read_status: row.get(18)?,
                notes: row.get(19)?,
                source: row.get(20)?,
                external_id: row.get(21)?,
                ingested_at: row.get(22)?,
                created_at: row.get(23)?,
                updated_at: row.get(24)?,
                tags: vec![],
                lens_ids: vec![],
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut result = Vec::with_capacity(papers.len());
    for paper in papers {
        result.push(attach_details(conn, paper)?);
    }
    Ok(result)
}

pub fn update(conn: &Connection, id: i64, payload: &UpdatePaper) -> Result<Paper> {
    let existing = get_by_id(conn, id)?;

    let title = payload.title.as_ref().unwrap_or(&existing.title).clone();
    let authors = payload.authors.clone().or(existing.authors.clone());
    let editors = payload.editors.clone().or(existing.editors.clone());
    let year = payload.year.or(existing.year);
    let item_type = payload
        .item_type
        .clone()
        .unwrap_or(existing.item_type.clone());
    let container_title = payload
        .container_title
        .clone()
        .or(existing.container_title.clone());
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
    let place = payload.place.clone().or(existing.place.clone());
    let edition = payload.edition.clone().or(existing.edition.clone());
    let institution = payload.institution.clone().or(existing.institution.clone());
    let read_status = payload.read_status.unwrap_or(existing.read_status);
    let notes = payload.notes.clone().or(existing.notes.clone());

    let now = now_rfc3339();

    conn.execute(
        r#"
        UPDATE papers SET
            title = ?1, authors = ?2, editors = ?3, year = ?4, item_type = ?5, container_title = ?6,
            volume = ?7, issue = ?8, pages = ?9, doi = ?10, isbn = ?11, url = ?12,
            abstract = ?13, publisher = ?14, place = ?15, edition = ?16, institution = ?17,
            read_status = ?18, notes = ?19, updated_at = ?20
        WHERE id = ?21
        "#,
        params![
            title.trim(),
            authors.as_deref(),
            editors.as_deref(),
            year,
            item_type,
            container_title.as_deref(),
            volume.as_deref(),
            issue.as_deref(),
            pages.as_deref(),
            doi.as_deref(),
            isbn.as_deref(),
            url.as_deref(),
            abstract_text.as_deref(),
            publisher.as_deref(),
            place.as_deref(),
            edition.as_deref(),
            institution.as_deref(),
            read_status,
            notes.as_deref(),
            now,
            id,
        ],
    )?;

    if let Some(tag_ids) = &payload.tag_ids {
        super::paper_tag::set_tags(conn, id, tag_ids)?;
    }
    if let Some(lens_ids) = &payload.lens_ids {
        super::lens::set_paper_lenses(conn, id, lens_ids)?;
    }

    get_by_id(conn, id)
}

/// 填充式 upsert：仅补齐目标文献中为空的字段（含来源标记），并入标签与透镜，
/// 绝不覆盖已有内容，也不清空任何字段。返回是否发生了实际改动。
pub fn fill_missing(conn: &Connection, id: i64, fill: &PaperFill) -> Result<bool> {
    let existing = get_by_id(conn, id)?;

    let blank = |value: &Option<String>| {
        value
            .as_deref()
            .map(str::trim)
            .map_or(true, |v| v.is_empty())
    };
    // 现有为空时采用来值（来值也为空则不动）
    let pick = |current: &Option<String>, incoming: &Option<String>| {
        if blank(current) {
            incoming.clone().filter(|v| !v.trim().is_empty())
        } else {
            None
        }
    };

    let authors = pick(&existing.authors, &fill.authors);
    let editors = pick(&existing.editors, &fill.editors);
    let year = if existing.year.is_none() {
        fill.year
    } else {
        None
    };
    let container_title = pick(&existing.container_title, &fill.container_title);
    let volume = pick(&existing.volume, &fill.volume);
    let issue = pick(&existing.issue, &fill.issue);
    let pages = pick(&existing.pages, &fill.pages);
    let doi = pick(&existing.doi, &fill.doi);
    let isbn = pick(&existing.isbn, &fill.isbn);
    let url = pick(&existing.url, &fill.url);
    let abstract_text = pick(&existing.abstract_text, &fill.abstract_text);
    let publisher = pick(&existing.publisher, &fill.publisher);
    let place = pick(&existing.place, &fill.place);
    let edition = pick(&existing.edition, &fill.edition);
    let institution = pick(&existing.institution, &fill.institution);
    let notes = pick(&existing.notes, &fill.notes);
    let source = pick(&existing.source, &fill.source);
    let external_id = pick(&existing.external_id, &fill.external_id);

    let field_changed = authors.is_some()
        || editors.is_some()
        || year.is_some()
        || container_title.is_some()
        || volume.is_some()
        || issue.is_some()
        || pages.is_some()
        || doi.is_some()
        || isbn.is_some()
        || url.is_some()
        || abstract_text.is_some()
        || publisher.is_some()
        || place.is_some()
        || edition.is_some()
        || institution.is_some()
        || notes.is_some()
        || source.is_some()
        || external_id.is_some();

    let existing_tag_ids: std::collections::HashSet<i64> =
        existing.tags.iter().map(|t| t.id).collect();
    let new_tags = fill
        .tag_ids
        .iter()
        .any(|tag_id| !existing_tag_ids.contains(tag_id));
    let new_lenses = fill
        .lens_ids
        .iter()
        .any(|lens_id| !existing.lens_ids.contains(lens_id));

    if !field_changed && !new_tags && !new_lenses {
        return Ok(false);
    }

    let now = now_rfc3339();
    let has_source = !blank(&existing.source) || !blank(&fill.source);
    let has_external = !blank(&existing.external_id) || !blank(&fill.external_id);
    let ingested_at = if blank(&existing.ingested_at) && has_source && has_external {
        Some(now.clone())
    } else {
        None
    };

    conn.execute(
        r#"
        UPDATE papers SET
            authors = COALESCE(NULLIF(authors, ''), ?1),
            editors = COALESCE(NULLIF(editors, ''), ?2),
            year = COALESCE(year, ?3),
            container_title = COALESCE(NULLIF(container_title, ''), ?4),
            volume = COALESCE(NULLIF(volume, ''), ?5),
            issue = COALESCE(NULLIF(issue, ''), ?6),
            pages = COALESCE(NULLIF(pages, ''), ?7),
            doi = COALESCE(NULLIF(doi, ''), ?8),
            isbn = COALESCE(NULLIF(isbn, ''), ?9),
            url = COALESCE(NULLIF(url, ''), ?10),
            abstract = COALESCE(NULLIF(abstract, ''), ?11),
            publisher = COALESCE(NULLIF(publisher, ''), ?12),
            place = COALESCE(NULLIF(place, ''), ?13),
            edition = COALESCE(NULLIF(edition, ''), ?14),
            institution = COALESCE(NULLIF(institution, ''), ?15),
            notes = COALESCE(NULLIF(notes, ''), ?16),
            source = COALESCE(NULLIF(source, ''), ?17),
            external_id = COALESCE(NULLIF(external_id, ''), ?18),
            ingested_at = COALESCE(NULLIF(ingested_at, ''), ?19),
            updated_at = ?20
        WHERE id = ?21
        "#,
        params![
            authors,
            editors,
            year,
            container_title,
            volume,
            issue,
            pages,
            doi,
            isbn,
            url,
            abstract_text,
            publisher,
            place,
            edition,
            institution,
            notes,
            source,
            external_id,
            ingested_at,
            now,
            id,
        ],
    )?;

    if new_tags {
        super::paper_tag::add_tags(conn, id, &fill.tag_ids)?;
    }
    for lens_id in &fill.lens_ids {
        super::lens::assign_papers_to_lens(conn, *lens_id, &[id])?;
    }

    Ok(true)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM papers WHERE id = ?1", [id])?;
    Ok(())
}

fn attach_details(conn: &Connection, mut paper: Paper) -> Result<Paper> {
    paper.tags = tag::get_by_paper_id(conn, paper.id)?;
    paper.lens_ids = super::lens::get_paper_lens_ids(conn, paper.id)?;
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
            editors: None,
            year,
            item_type: None,
            container_title: Some("Test Journal".to_string()),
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
    fn test_create_with_type_fields() {
        let conn = test_conn();
        let mut payload = create_paper("Typed Paper", Some(2023));
        payload.item_type = Some("book".to_string());
        payload.editors = Some("Editor One; Editor Two".to_string());
        payload.container_title = Some("Edited Volume".to_string());
        payload.place = Some("Beijing".to_string());
        payload.edition = Some("2nd".to_string());
        payload.institution = Some("Test University".to_string());
        let paper = create(&conn, &payload).unwrap();

        assert_eq!(paper.item_type, "book");
        assert_eq!(paper.editors.as_deref(), Some("Editor One; Editor Two"));
        assert_eq!(paper.container_title.as_deref(), Some("Edited Volume"));
        assert_eq!(paper.place.as_deref(), Some("Beijing"));
        assert_eq!(paper.edition.as_deref(), Some("2nd"));
        assert_eq!(paper.institution.as_deref(), Some("Test University"));
    }

    #[test]
    fn test_default_item_type() {
        let conn = test_conn();
        let paper = create(&conn, &create_paper("Default Type", None)).unwrap();
        assert_eq!(paper.item_type, "journalArticle");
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

    fn create_lens(conn: &Connection, name: &str) -> crate::models::lens::Lens {
        crate::db::lens::create(
            conn,
            &crate::models::lens::CreateLens {
                name: name.to_string(),
                color: "#000000".to_string(),
            },
        )
        .unwrap()
    }

    #[test]
    fn test_list_filter_by_lens() {
        let conn = test_conn();
        let lens_a = create_lens(&conn, "lens-a");
        let lens_b = create_lens(&conn, "lens-b");

        let mut p1 = create_paper("In A", None);
        p1.lens_ids = vec![lens_a.id];
        create(&conn, &p1).unwrap();

        let mut p2 = create_paper("In B", None);
        p2.lens_ids = vec![lens_b.id];
        create(&conn, &p2).unwrap();

        // 无 lens（全景）
        create(&conn, &create_paper("No Lens", None)).unwrap();

        // None 返回全部
        let all = list(&conn, &PaperQuery::default()).unwrap();
        assert_eq!(all.len(), 3);

        // Some 只返回该 lens 内文献
        let filtered = list(
            &conn,
            &PaperQuery {
                lens_id: Some(lens_a.id),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].title, "In A");
        assert_eq!(filtered[0].lens_ids, vec![lens_a.id]);
    }

    #[test]
    fn test_create_and_update_with_lens_ids() {
        let conn = test_conn();
        let lens_a = create_lens(&conn, "lens-a");
        let lens_b = create_lens(&conn, "lens-b");

        let mut payload = create_paper("Lens Paper", None);
        payload.lens_ids = vec![lens_a.id, lens_b.id];
        let paper = create(&conn, &payload).unwrap();
        assert_eq!(paper.lens_ids, vec![lens_a.id, lens_b.id]);

        // 更新时全量替换
        let updated = update(
            &conn,
            paper.id,
            &UpdatePaper {
                lens_ids: Some(vec![lens_b.id]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(updated.lens_ids, vec![lens_b.id]);

        // 不传 lens_ids 保持原值
        let untouched = update(
            &conn,
            paper.id,
            &UpdatePaper {
                title: Some("Retitled".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(untouched.lens_ids, vec![lens_b.id]);

        // 详情接口同样返回 lens_ids
        let fetched = get_by_id(&conn, paper.id).unwrap();
        assert_eq!(fetched.lens_ids, vec![lens_b.id]);
    }
}
