use crate::db;
use crate::models::paper::Paper;

#[tauri::command]
pub fn search_papers(keyword: String, lens_id: Option<i64>) -> Result<Vec<Paper>, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let query = crate::models::query::PaperQuery {
        keyword: Some(keyword),
        lens_id,
        limit: 100,
        offset: 0,
        ..Default::default()
    };

    db::paper::list(&conn, &query).map_err(|e| e.to_string())
}
