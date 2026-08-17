use crate::db;
use crate::models::relation::{CreateRelation, RelationView};

#[tauri::command]
pub fn create_relation(mut payload: CreateRelation) -> Result<crate::models::relation::PaperRelation, String> {
    if payload.source_paper_id == payload.target_paper_id {
        return Err("不能将文献与自身建立关系".to_string());
    }
    if payload.relation_type.trim().is_empty() {
        return Err("关系类型不能为空".to_string());
    }

    // cites 关系固定有向
    if payload.relation_type.trim() == "cites" {
        payload.is_directed = Some(true);
    }

    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::relation::create(&conn, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_relation(id: i64) -> Result<(), String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::relation::delete(&conn, id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_relations(paper_id: i64) -> Result<RelationView, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::relation::list_for_paper(&conn, paper_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_relations() -> Result<Vec<crate::models::relation::PaperRelation>, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::relation::list_all_relations(&conn).map_err(|e| e.to_string())
}
