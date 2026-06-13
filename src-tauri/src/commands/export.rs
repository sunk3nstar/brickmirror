use serde::Deserialize;

use crate::db;
use crate::models::paper::Paper;

#[derive(Debug, Clone, Deserialize)]
pub enum ExportFormat {
    BibTeX,
    RIS,
}

#[tauri::command]
pub fn export_papers(ids: Vec<i64>, format: ExportFormat) -> Result<String, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let mut papers: Vec<Paper> = Vec::new();
    for id in ids {
        match db::paper::get_by_id(&conn, id) {
            Ok(paper) => papers.push(paper),
            Err(_) => continue,
        }
    }

    match format {
        ExportFormat::BibTeX => Ok(crate::export::bibtex::render(&papers)),
        ExportFormat::RIS => Ok(crate::export::ris::render(&papers)),
    }
}
