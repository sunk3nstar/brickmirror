use rusqlite::OptionalExtension;

use crate::commands::import::ImportResult;
use crate::db;
use crate::models::paper::{CreatePaper, Paper};
use crate::models::tag::CreateTag;
use crate::models::zotero::{ZoteroCollection, ZoteroDuplicate, ZoteroImportPreview, ZoteroItem};

#[tauri::command]
pub fn zotero_list_collections(path: String) -> Result<Vec<ZoteroCollection>, String> {
    let conn = crate::import::zotero::open_readonly(&path)?;
    crate::import::zotero::list_collections(&conn)
}

#[tauri::command]
pub fn zotero_preview_import(
    path: String,
    collection_ids: Vec<i64>,
    recursive: bool,
) -> Result<ZoteroImportPreview, String> {
    let zconn = crate::import::zotero::open_readonly(&path)?;
    let items = crate::import::zotero::read_items(&zconn, &collection_ids, recursive)?;
    let standalone_notes = crate::import::zotero::read_standalone_notes(&zconn)?;

    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let mut duplicates = Vec::new();
    let mut clean_items = Vec::new();
    for item in items {
        match check_duplicate(&conn, &item)? {
            Some(reason) => duplicates.push(ZoteroDuplicate { item, reason }),
            None => clean_items.push(item),
        }
    }

    Ok(ZoteroImportPreview {
        total: clean_items.len() + duplicates.len(),
        items: clean_items,
        duplicates,
        standalone_notes,
    })
}

#[tauri::command]
pub fn zotero_import(
    path: String,
    collection_ids: Vec<i64>,
    recursive: bool,
    skip_duplicates: bool,
    lens_id: Option<i64>,
) -> Result<ImportResult, String> {
    let zconn = crate::import::zotero::open_readonly(&path)?;
    let items = crate::import::zotero::read_items(&zconn, &collection_ids, recursive)?;

    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    let mut to_import = Vec::new();
    for item in items {
        if skip_duplicates && check_duplicate(&conn, &item)?.is_some() {
            continue;
        }
        to_import.push(item);
    }

    let total = to_import.len();
    let mut imported = Vec::new();
    let mut failed = 0;
    for item in &to_import {
        match import_one(&conn, item) {
            Ok(paper) => imported.push(paper),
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

fn check_duplicate(
    conn: &rusqlite::Connection,
    item: &ZoteroItem,
) -> Result<Option<String>, String> {
    if let Some(doi) = &item.doi {
        if !doi.trim().is_empty() {
            let exists: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM papers WHERE doi = ?1)",
                    [doi],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if exists {
                return Ok(Some("doi".to_string()));
            }
        }
    }

    let fingerprint_exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM papers WHERE title = ?1 AND year IS ?2 AND authors IS ?3)",
            rusqlite::params![item.title, item.year, item.authors],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if fingerprint_exists {
        return Ok(Some("fingerprint".to_string()));
    }

    Ok(None)
}

fn import_one(conn: &rusqlite::Connection, item: &ZoteroItem) -> Result<Paper, String> {
    let mut tag_ids = Vec::new();
    for tag in &item.tags {
        let tag_id = find_or_create_tag(conn, &tag.name, tag.color.as_deref())?;
        tag_ids.push(tag_id);
    }

    let notes = if item.child_notes.is_empty() {
        None
    } else {
        Some(item.child_notes.join("\n\n"))
    };

    let payload = CreatePaper {
        title: item.title.clone(),
        authors: item.authors.clone(),
        editors: item.editors.clone(),
        year: item.year,
        item_type: Some(item.item_type.clone()),
        container_title: item.container_title.clone(),
        volume: item.volume.clone(),
        issue: item.issue.clone(),
        pages: item.pages.clone(),
        doi: item.doi.clone(),
        isbn: item.isbn.clone(),
        url: item.url.clone(),
        abstract_text: item.abstract_text.clone(),
        publisher: item.publisher.clone(),
        place: item.place.clone(),
        edition: item.edition.clone(),
        institution: item.institution.clone(),
        read_status: Some(0),
        notes,
        tag_ids,
        lens_ids: vec![],
    };

    db::paper::create(conn, &payload).map_err(|e| e.to_string())
}

fn find_or_create_tag(
    conn: &rusqlite::Connection,
    name: &str,
    color: Option<&str>,
) -> Result<i64, String> {
    let existing: Option<i64> = conn
        .query_row("SELECT id FROM tags WHERE name = ?1", [name], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(id) = existing {
        return Ok(id);
    }

    let payload = CreateTag {
        name: name.to_string(),
        color: color.unwrap_or("#3b82f6").to_string(),
    };
    let tag = db::tag::create(conn, &payload).map_err(|e| e.to_string())?;
    Ok(tag.id)
}
