use rusqlite::{Connection, OptionalExtension, Result};

use crate::models::ingest::IngestItem;

/// DOI 规范化：去除 `https://doi.org/`、`http://doi.org/`、`dx.doi.org` 前缀与
/// `doi:` 前缀，去除首尾空白，统一小写。空串返回 None。
pub fn normalize_doi(raw: &str) -> Option<String> {
    let lowered = raw.trim().to_ascii_lowercase();
    if lowered.is_empty() {
        return None;
    }
    let stripped = [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
        "doi:",
    ]
    .iter()
    .find_map(|prefix| lowered.strip_prefix(prefix))
    .unwrap_or(&lowered);

    let normalized = stripped.trim().to_string();
    if normalized.is_empty() {
        None
    } else {
        Some(normalized)
    }
}

/// 判重命中的已有文献
#[derive(Debug, Clone)]
pub struct Match {
    pub paper_id: i64,
    pub paper_title: String,
}

/// 逐条判定结果
#[derive(Debug, Clone, PartialEq)]
pub enum Classification {
    /// 库中无对应文献，将新建
    New,
    /// 命中已有同一实体，将填充缺失字段
    Fill {
        paper_id: i64,
        reason: &'static str,
        title: String,
    },
    /// 疑似重复，默认跳过并报 duplicate_of
    Duplicate { paper_id: i64, title: String },
}

/// 两级判重：先看 `(source, external_id)` 幂等命中，再看内容层。
/// 内容层 DOI 命中视为同一实体（填充），指纹命中视为疑似重复（跳过）。
pub fn classify(conn: &Connection, source: &str, item: &IngestItem) -> Result<Classification> {
    if let Some(m) = find_by_external_id(conn, source, &item.external_id)? {
        return Ok(Classification::Fill {
            paper_id: m.paper_id,
            reason: "external_id",
            title: m.paper_title,
        });
    }

    if let Some(doi) = item.doi.as_deref().and_then(normalize_doi) {
        if let Some(m) = find_by_normalized_doi(conn, &doi)? {
            return Ok(Classification::Fill {
                paper_id: m.paper_id,
                reason: "doi",
                title: m.paper_title,
            });
        }
    }

    if let Some(m) = find_by_fingerprint(conn, item)? {
        return Ok(Classification::Duplicate {
            paper_id: m.paper_id,
            title: m.paper_title,
        });
    }

    Ok(Classification::New)
}

fn find_by_external_id(
    conn: &Connection,
    source: &str,
    external_id: &str,
) -> Result<Option<Match>> {
    conn.query_row(
        "SELECT id, title FROM papers WHERE source = ?1 AND external_id = ?2 LIMIT 1",
        [source, external_id],
        match_from_row,
    )
    .optional()
}

fn find_by_normalized_doi(conn: &Connection, normalized: &str) -> Result<Option<Match>> {
    // 存储侧同样做「小写 + 去前缀 + trim」，保证两侧口径一致
    conn.query_row(
        r#"
        SELECT id, title FROM papers
        WHERE doi IS NOT NULL AND TRIM(doi) <> ''
          AND LOWER(TRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                LOWER(TRIM(doi)),
                'https://doi.org/', ''), 'http://doi.org/', ''),
                'https://dx.doi.org/', ''), 'http://dx.doi.org/', ''),
                'doi:', ''))) = ?1
        LIMIT 1
        "#,
        [normalized],
        match_from_row,
    )
    .optional()
}

fn find_by_fingerprint(conn: &Connection, item: &IngestItem) -> Result<Option<Match>> {
    conn.query_row(
        "SELECT id, title FROM papers WHERE title = ?1 AND year IS ?2 AND authors IS ?3 LIMIT 1",
        rusqlite::params![item.title, item.year, item.authors],
        match_from_row,
    )
    .optional()
}

fn match_from_row(row: &rusqlite::Row) -> Result<Match> {
    Ok(Match {
        paper_id: row.get(0)?,
        paper_title: row.get(1)?,
    })
}

#[cfg(test)]
mod tests {
    use crate::db;
    use crate::models::paper::CreatePaper;

    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        db::migrations::run(&conn).unwrap();
        conn
    }

    fn insert_paper(
        conn: &Connection,
        title: &str,
        doi: Option<&str>,
        authors: Option<&str>,
        year: Option<i32>,
    ) -> i64 {
        let paper = db::paper::create(
            conn,
            &CreatePaper {
                title: title.to_string(),
                authors: authors.map(str::to_string),
                editors: None,
                year,
                item_type: None,
                container_title: None,
                volume: None,
                issue: None,
                pages: None,
                doi: doi.map(str::to_string),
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
        .unwrap();
        paper.id
    }

    fn item(external_id: &str, title: &str) -> IngestItem {
        IngestItem {
            external_id: external_id.to_string(),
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
            notes: None,
            tags: vec![],
            lens: vec![],
        }
    }

    #[test]
    fn test_normalize_doi() {
        assert_eq!(
            normalize_doi("https://doi.org/10.1000/ABC"),
            Some("10.1000/abc".to_string())
        );
        assert_eq!(normalize_doi("  doi:10.1/x  "), Some("10.1/x".to_string()));
        assert_eq!(
            normalize_doi("http://dx.doi.org/10.2/Y"),
            Some("10.2/y".to_string())
        );
        assert_eq!(normalize_doi("   "), None);
    }

    #[test]
    fn test_classify_new() {
        let conn = test_conn();
        assert_eq!(
            classify(&conn, "arxiv", &item("a:1", "Unknown")).unwrap(),
            Classification::New
        );
    }

    #[test]
    fn test_classify_external_id_hit_is_fill() {
        let conn = test_conn();
        let id = insert_paper(&conn, "Existing", None, None, None);
        conn.execute(
            "UPDATE papers SET source = 'arxiv', external_id = 'a:1' WHERE id = ?1",
            [id],
        )
        .unwrap();

        match classify(&conn, "arxiv", &item("a:1", "Changed title")).unwrap() {
            Classification::Fill {
                paper_id, reason, ..
            } => {
                assert_eq!(paper_id, id);
                assert_eq!(reason, "external_id");
            }
            other => panic!("expected fill, got {:?}", other),
        }
    }

    #[test]
    fn test_classify_doi_hit_ignores_prefix_and_case() {
        let conn = test_conn();
        let id = insert_paper(
            &conn,
            "Paper",
            Some("https://doi.org/10.1000/AbC"),
            None,
            None,
        );

        let mut incoming = item("a:9", "Paper");
        incoming.doi = Some("DOI:10.1000/abc".to_string());

        match classify(&conn, "arxiv", &incoming).unwrap() {
            Classification::Fill {
                paper_id, reason, ..
            } => {
                assert_eq!(paper_id, id);
                assert_eq!(reason, "doi");
            }
            other => panic!("expected fill, got {:?}", other),
        }
    }

    #[test]
    fn test_classify_fingerprint_hit_is_duplicate() {
        let conn = test_conn();
        let id = insert_paper(&conn, "Same Title", None, Some("Doe, J."), Some(2020));

        let mut incoming = item("a:10", "Same Title");
        incoming.authors = Some("Doe, J.".to_string());
        incoming.year = Some(2020);

        match classify(&conn, "arxiv", &incoming).unwrap() {
            Classification::Duplicate { paper_id, .. } => assert_eq!(paper_id, id),
            other => panic!("expected duplicate, got {:?}", other),
        }
    }
}
