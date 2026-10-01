use crate::db;
use crate::models::tag::{CreateTag, Tag, UpdateTag};

#[tauri::command]
pub fn list_tags(lens_id: Option<i64>) -> Result<Vec<Tag>, String> {
    let conn = db::conn()?;
    db::tag::list_all(&conn, lens_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_tag(payload: CreateTag) -> Result<Tag, String> {
    if payload.name.trim().is_empty() {
        return Err("Tag name cannot be empty".to_string());
    }
    let conn = db::conn()?;
    db::tag::create(&conn, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_tag(id: i64, payload: UpdateTag) -> Result<Tag, String> {
    if payload.name.trim().is_empty() {
        return Err("Tag name cannot be empty".to_string());
    }
    let conn = db::conn()?;
    db::tag::update(&conn, id, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_tag(id: i64) -> Result<(), String> {
    let conn = db::conn()?;
    db::tag::delete(&conn, id).map_err(|e| e.to_string())
}
