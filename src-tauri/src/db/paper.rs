use rusqlite::{params, Connection, Result};

use crate::models::paper::{CreatePaper, Paper, UpdatePaper};
use crate::models::query::PaperQuery;

use super::{now_rfc3339, tag};

pub fn create(conn: &Connection, payload: &CreatePaper) -> Result<Paper> {
    let now = now_rfc3339();
    let language = payload.language.clone().unwrap_or_else(|| "en".to_string());
    let read_status = payload.read_status.unwrap_or(0);

    conn.execute(
        r#"
        INSERT INTO papers (
            title, authors, year, journal, volume, issue, pages, doi, isbn, url,
            abstract, publisher, language, read_status, rating, notes, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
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
            language,
            read_status,
            payload.rating,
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
        "SELECT id, title, authors, year, journal, volume, issue, pages, doi, isbn, url, abstract, publisher, language, read_status, rating, notes, created_at, updated_at FROM papers WHERE id = ?1",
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
                language: row.get(13)?,
                read_status: row.get(14)?,
                rating: row.get(15)?,
                notes: row.get(16)?,
                created_at: row.get(17)?,
                updated_at: row.get(18)?,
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

    let limit = if query.limit > 0 { query.limit } else { 1000 };
    let offset = query.offset.max(0);

    let order_col = match query.sort_by.as_str() {
        "year" => "year",
        "title" => "title",
        "rating" => "rating",
        "created_at" => "created_at",
        _ => "updated_at",
    };
    let order_dir = if query.sort_order.eq_ignore_ascii_case("asc") {
        "ASC"
    } else {
        "DESC"
    };

    let sql = format!(
        "SELECT id, title, authors, year, journal, volume, issue, pages, doi, isbn, url, abstract, publisher, language, read_status, rating, notes, created_at, updated_at FROM papers {} ORDER BY {} {} LIMIT ? OFFSET ?",
        where_sql, order_col, order_dir
    );

    params.push(Box::new(limit));
    params.push(Box::new(offset));

    let param_refs: Vec<&dyn rusqlite::ToSql> =
        params.iter().map(|p| &**p as &dyn rusqlite::ToSql).collect();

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
                language: row.get(13)?,
                read_status: row.get(14)?,
                rating: row.get(15)?,
                notes: row.get(16)?,
                created_at: row.get(17)?,
                updated_at: row.get(18)?,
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
    let language = payload.language.clone().unwrap_or(existing.language.clone());
    let read_status = payload.read_status.unwrap_or(existing.read_status);
    let rating = payload.rating.or(existing.rating);
    let notes = payload.notes.clone().or(existing.notes.clone());

    let now = now_rfc3339();

    conn.execute(
        r#"
        UPDATE papers SET
            title = ?1, authors = ?2, year = ?3, journal = ?4, volume = ?5, issue = ?6, pages = ?7,
            doi = ?8, isbn = ?9, url = ?10, abstract = ?11, publisher = ?12, language = ?13,
            read_status = ?14, rating = ?15, notes = ?16, updated_at = ?17
        WHERE id = ?18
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
            language,
            read_status,
            rating,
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
