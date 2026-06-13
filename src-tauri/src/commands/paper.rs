use crate::db;
use crate::models::paper::{CreatePaper, Paper, UpdatePaper};
use crate::models::query::PaperQuery;

#[tauri::command]
pub fn get_papers(query: PaperQuery) -> Result<Vec<Paper>, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::paper::list(&conn, &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_paper(id: i64) -> Result<Paper, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::paper::get_by_id(&conn, id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_paper(payload: CreatePaper) -> Result<Paper, String> {
    if payload.title.trim().is_empty() {
        return Err("Title cannot be empty".to_string());
    }
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::paper::create(&conn, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_paper(id: i64, payload: UpdatePaper) -> Result<Paper, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::paper::update(&conn, id, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_paper(id: i64) -> Result<(), String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::paper::delete(&conn, id).map_err(|e| e.to_string())
}
