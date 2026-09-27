use serde::Deserialize;

use crate::db;
use crate::models::paper::Paper;

#[derive(Debug, Clone, Deserialize)]
pub enum ExportFormat {
    BibTeX,
    RIS,
}

#[tauri::command]
pub fn export_papers(
    ids: Vec<i64>,
    format: ExportFormat,
    lens_id: Option<i64>,
) -> Result<String, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let papers = select_papers(&conn, &ids, lens_id);

    match format {
        ExportFormat::BibTeX => Ok(crate::export::bibtex::render(&papers)),
        ExportFormat::RIS => Ok(crate::export::ris::render(&papers)),
    }
}

/// 按 id 取文献；`lens_id` 为 Some 时只保留属于该 lens 的文献。
fn select_papers(conn: &rusqlite::Connection, ids: &[i64], lens_id: Option<i64>) -> Vec<Paper> {
    let mut papers: Vec<Paper> = Vec::new();
    for id in ids {
        match db::paper::get_by_id(conn, *id) {
            Ok(paper) => papers.push(paper),
            Err(_) => continue,
        }
    }

    if let Some(lens_id) = lens_id {
        papers.retain(|p| p.lens_ids.contains(&lens_id));
    }

    papers
}

#[cfg(test)]
mod tests {
    use crate::db::migrations;
    use crate::models::lens::CreateLens;
    use crate::models::paper::CreatePaper;

    use super::*;

    fn test_conn() -> rusqlite::Connection {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrations::run(&conn).unwrap();
        conn
    }

    fn paper_payload(title: &str, lens_ids: Vec<i64>) -> CreatePaper {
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
            lens_ids,
        }
    }

    #[test]
    fn test_select_papers_lens_filter() {
        let conn = test_conn();
        let lens = crate::db::lens::create(
            &conn,
            &CreateLens {
                name: "cv".to_string(),
                color: "#000000".to_string(),
            },
        )
        .unwrap();

        let in_lens = db::paper::create(&conn, &paper_payload("In", vec![lens.id])).unwrap();
        let out_lens = db::paper::create(&conn, &paper_payload("Out", vec![])).unwrap();
        let ids = vec![in_lens.id, out_lens.id];

        // None 不过滤，返回全部
        let all = select_papers(&conn, &ids, None);
        assert_eq!(all.len(), 2);

        // Some 只保留该 lens 内文献
        let filtered = select_papers(&conn, &ids, Some(lens.id));
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].title, "In");
    }
}
