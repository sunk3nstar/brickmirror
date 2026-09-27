use crate::db;
use crate::ingest;
use crate::models::ingest::{
    IngestCommitResult, IngestPreview, IngestSource, IngestStatus, SaveIngestSource,
};

#[tauri::command]
pub fn ingest_list_sources() -> Result<Vec<IngestSource>, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::ingest_source::list_all(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ingest_save_source(payload: SaveIngestSource) -> Result<IngestSource, String> {
    validate_source(&payload)?;

    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;

    match payload.id {
        Some(id) => db::ingest_source::update(&conn, id, &payload).map_err(|e| e.to_string()),
        None => db::ingest_source::create(&conn, &payload).map_err(|e| e.to_string()),
    }
}

#[tauri::command]
pub fn ingest_remove_source(id: i64) -> Result<(), String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::ingest_source::delete(&conn, id).map_err(|e| e.to_string())
}

/// 拉取 + dry-run 分类（不写库）。`collection_ids`/`recursive` 仅对 Zotero 源有效，
/// 缺省时回退到源配置中的值。
#[tauri::command]
pub async fn ingest_pull(
    source_id: i64,
    collection_ids: Option<Vec<i64>>,
    recursive: Option<bool>,
    lens_id: Option<i64>,
) -> Result<IngestPreview, String> {
    let source = {
        let pool = db::pool().map_err(|e| e.to_string())?;
        let conn = pool.get().map_err(|e| e.to_string())?;
        db::ingest_source::get_by_id(&conn, source_id).map_err(|e| e.to_string())?
    };

    match source.kind.as_str() {
        "zotero" => {
            let path = ingest::config_str(&source.config, "path")
                .ok_or_else(|| "该 Zotero 源未配置数据库路径".to_string())?;
            let ids = collection_ids
                .unwrap_or_else(|| ingest::config_i64_list(&source.config, "collection_ids"));
            let recursive = recursive
                .or_else(|| ingest::config_bool(&source.config, "recursive"))
                .unwrap_or(true);

            let (parsed, standalone_notes) = ingest::pull_zotero(&path, &ids, recursive)?;

            let pool = db::pool().map_err(|e| e.to_string())?;
            let conn = pool.get().map_err(|e| e.to_string())?;
            ingest::stage_batch(
                &conn,
                source.id,
                &source.name,
                ingest::PROVIDER_ZOTERO,
                parsed,
                lens_id,
                standalone_notes,
            )
        }
        "sync" => {
            let base_url = ingest::config_str(&source.config, "base_url")
                .ok_or_else(|| "该 HTTP 源未配置 base_url".to_string())?;
            let token = ingest::config_str(&source.config, "token");

            let fetched =
                ingest::http::fetch_all(&base_url, token.as_deref(), source.cursor.as_deref())
                    .await;

            let pool = db::pool().map_err(|e| e.to_string())?;
            let conn = pool.get().map_err(|e| e.to_string())?;
            match fetched {
                Ok(parsed) => {
                    let provider = parsed
                        .provider
                        .clone()
                        .unwrap_or_else(|| source.name.clone());
                    ingest::stage_batch(
                        &conn,
                        source.id,
                        &source.name,
                        &provider,
                        parsed,
                        lens_id,
                        vec![],
                    )
                }
                Err(error) => {
                    let _ = db::ingest_source::mark_error(&conn, source.id, &error);
                    Err(error)
                }
            }
        }
        other => Err(format!("未知的来源类型：{}", other)),
    }
}

/// 提交选中的条目（`selection` 为空 = 提交全部非重复候选）并推进游标。
#[tauri::command]
pub fn ingest_commit(source_id: i64, selection: Vec<String>) -> Result<IngestCommitResult, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    ingest::commit(&conn, source_id, &selection)
}

/// 启动时的后台拉取：只处理 `enabled` 的 HTTP 源，并遵守 1h 节流（无周期 timer）。
/// 返回本次实际拉到、且含可提交条目的源预览（供底栏计数角标）。
#[tauri::command]
pub async fn ingest_auto_pull(lens_id: Option<i64>) -> Result<Vec<IngestPreview>, String> {
    let sources = {
        let pool = db::pool().map_err(|e| e.to_string())?;
        let conn = pool.get().map_err(|e| e.to_string())?;
        db::ingest_source::list_all(&conn)
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|s| s.enabled && s.kind == "sync")
            .collect::<Vec<_>>()
    };

    let mut previews = Vec::new();
    for source in sources {
        if ingest::is_fresh(
            source.last_synced_at.as_deref(),
            ingest::AUTO_PULL_THROTTLE_SECS,
        ) {
            continue;
        }
        let Some(base_url) = ingest::config_str(&source.config, "base_url") else {
            continue;
        };
        let token = ingest::config_str(&source.config, "token");

        let fetched =
            ingest::http::fetch_all(&base_url, token.as_deref(), source.cursor.as_deref()).await;

        let pool = db::pool().map_err(|e| e.to_string())?;
        let conn = pool.get().map_err(|e| e.to_string())?;
        match fetched {
            Ok(parsed) => {
                let provider = parsed
                    .provider
                    .clone()
                    .unwrap_or_else(|| source.name.clone());
                if let Ok(preview) = ingest::stage_batch(
                    &conn,
                    source.id,
                    &source.name,
                    &provider,
                    parsed,
                    lens_id,
                    vec![],
                ) {
                    if preview
                        .candidates
                        .iter()
                        .any(|c| c.status != IngestStatus::Duplicate)
                    {
                        previews.push(preview);
                    }
                }
            }
            Err(error) => {
                let _ = db::ingest_source::mark_error(&conn, source.id, &error);
            }
        }
    }

    Ok(previews)
}

fn validate_source(payload: &SaveIngestSource) -> Result<(), String> {
    let name = payload.name.trim();
    if name.is_empty() {
        return Err("来源名称不能为空".to_string());
    }
    if name.chars().count() > 32 {
        return Err("来源名称不能超过 32 个字符".to_string());
    }

    match payload.kind.trim() {
        "sync" => {
            if ingest::config_str(&payload.config, "base_url").is_none() {
                return Err("HTTP 源需要填写 base_url".to_string());
            }
        }
        "zotero" => {
            if ingest::config_str(&payload.config, "path").is_none() {
                return Err("Zotero 源需要填写 zotero.sqlite 路径".to_string());
            }
        }
        other => return Err(format!("未知的来源类型：{}", other)),
    }

    Ok(())
}
