use crate::db;
use crate::import::bibtex;
use crate::models::paper::Paper;

const EXAMPLE_BIBTEX: &str = include_str!("../../../examples/bibtex/reference.bib");

#[tauri::command]
pub fn import_bibtex(content: String, lens_id: Option<i64>) -> Result<ImportResult, String> {
    let papers = bibtex::parse_bibtex(&content)?;
    let total = papers.len();

    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let mut imported = Vec::new();
    let mut failed = 0;

    for paper in papers {
        match db::paper::create(&conn, &paper) {
            Ok(created) => imported.push(created),
            Err(_) => failed += 1,
        }
    }

    // 指定 lens 时，把导入的文献加入该 lens
    if let Some(lens_id) = lens_id {
        let ids: Vec<i64> = imported.iter().map(|p| p.id).collect();
        db::lens::assign_papers_to_lens(&conn, lens_id, &ids).map_err(|e| e.to_string())?;
        for paper in &mut imported {
            paper.lens_ids = vec![lens_id];
        }
    }

    Ok(ImportResult {
        total,
        imported: imported.len(),
        failed,
        papers: imported,
    })
}

#[tauri::command]
pub fn load_example_bibtex() -> Result<String, String> {
    Ok(EXAMPLE_BIBTEX.to_string())
}

#[derive(serde::Serialize)]
pub struct ImportResult {
    pub total: usize,
    pub imported: usize,
    pub failed: usize,
    pub papers: Vec<Paper>,
}
