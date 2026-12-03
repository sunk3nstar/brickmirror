use crate::{
    db,
    models::{
        paper::Paper,
        term::{Term, TermExport, TermPayload, TermQuery},
    },
};

fn validate(payload: &TermPayload) -> Result<(), String> {
    let name = payload.name.trim();
    if name.is_empty() {
        return Err("术语名称不能为空".into());
    }
    if name.chars().count() > 100 {
        return Err("术语名称不能超过 100 个字符".into());
    }
    if payload.definition.trim().is_empty() {
        return Err("术语定义不能为空".into());
    }
    if payload.aliases.len() > 20 {
        return Err("每个术语最多 20 个别名".into());
    }
    if payload
        .aliases
        .iter()
        .any(|a| a.trim().chars().count() > 100)
    {
        return Err("别名不能超过 100 个字符".into());
    }
    if payload
        .category
        .as_deref()
        .is_some_and(|v| v.trim().chars().count() > 50)
    {
        return Err("分类不能超过 50 个字符".into());
    }
    Ok(())
}

fn db_error(error: rusqlite::Error) -> String {
    if error.to_string().contains("UNIQUE") {
        "术语名称或别名已存在".into()
    } else {
        error.to_string()
    }
}

#[tauri::command]
pub fn list_terms(query: TermQuery) -> Result<Vec<Term>, String> {
    let conn = db::conn()?;
    db::term::list(&conn, &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_term_categories() -> Result<Vec<String>, String> {
    let conn = db::conn()?;
    db::term::categories(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_term(payload: TermPayload) -> Result<Term, String> {
    validate(&payload)?;
    let mut conn = db::conn()?;
    db::term::create(&mut conn, &payload).map_err(db_error)
}

#[tauri::command]
pub fn update_term(id: i64, payload: TermPayload) -> Result<Term, String> {
    validate(&payload)?;
    let mut conn = db::conn()?;
    db::term::update(&mut conn, id, &payload).map_err(db_error)
}

#[tauri::command]
pub fn delete_term(id: i64) -> Result<(), String> {
    let conn = db::conn()?;
    db::term::delete(&conn, id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn match_terms(text: String) -> Result<Vec<Term>, String> {
    let conn = db::conn()?;
    db::term::find_matches(&conn, &text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn link_term(term_id: i64, paper_id: i64) -> Result<(), String> {
    let conn = db::conn()?;
    db::term::link_paper(&conn, term_id, paper_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn unlink_term(term_id: i64, paper_id: i64) -> Result<(), String> {
    let conn = db::conn()?;
    db::term::unlink_paper(&conn, term_id, paper_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_is_linked(term_id: i64, paper_id: i64) -> Result<bool, String> {
    let conn = db::conn()?;
    db::term::is_linked(&conn, term_id, paper_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_term_papers(term_id: i64) -> Result<Vec<Paper>, String> {
    let conn = db::conn()?;
    db::term::linked_papers(&conn, term_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_term_export(path: String, content: String) -> Result<(), String> {
    std::fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_terms() -> Result<String, String> {
    let conn = db::conn()?;
    let terms = db::term::list(
        &conn,
        &TermQuery {
            keyword: None,
            category: None,
        },
    )
    .map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&TermExport {
        format: "brickmirror-terms".into(),
        version: 1,
        exported_at: db::now_rfc3339(),
        terms: terms.into_iter().map(Into::into).collect(),
    })
    .map_err(|e| e.to_string())
}
