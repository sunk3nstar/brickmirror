pub mod classify;
pub mod http;

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use rusqlite::Connection;
use serde_json::Value;

use crate::db;
use crate::models::ingest::{
    trimmed_non_empty, IngestCandidate, IngestCommitResult, IngestItem, IngestPreview,
    IngestSource, IngestStatus, IngestTag, ParsedEnvelope,
};
use crate::models::paper::{CreatePaper, Paper, PaperFill};
use crate::models::zotero::ZoteroItem;

/// 本地 Zotero 库使用的固定来源命名空间
pub const PROVIDER_ZOTERO: &str = "zotero";
/// 启动后台拉取的节流窗口（秒）
pub const AUTO_PULL_THROTTLE_SECS: i64 = 3600;

/// 拉取结果的内存暂存（不入库、不建收件箱表）。
/// 应用关闭后暂存丢失，游标未推进，下次重新拉取即可（at-least-once）。
struct PendingBatch {
    provider: String,
    items: Vec<IngestItem>,
    next_cursor: Option<String>,
    lens_id: Option<i64>,
}

static PENDING: OnceLock<Mutex<HashMap<i64, PendingBatch>>> = OnceLock::new();

fn pending() -> &'static Mutex<HashMap<i64, PendingBatch>> {
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 是否处于节流窗口内（用于启动后台拉取；手动同步不受限）。
pub fn is_fresh(last_synced_at: Option<&str>, throttle_secs: i64) -> bool {
    let Some(raw) = last_synced_at else {
        return false;
    };
    match chrono::DateTime::parse_from_rfc3339(raw) {
        Ok(dt) => {
            let elapsed = chrono::Utc::now().signed_duration_since(dt.with_timezone(&chrono::Utc));
            elapsed.num_seconds() < throttle_secs
        }
        Err(_) => false,
    }
}

pub fn config_str(config: &Value, key: &str) -> Option<String> {
    trimmed_non_empty(config.get(key).and_then(Value::as_str))
}

pub fn config_bool(config: &Value, key: &str) -> Option<bool> {
    config.get(key).and_then(Value::as_bool)
}

pub fn config_i64_list(config: &Value, key: &str) -> Vec<i64> {
    config
        .get(key)
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default()
}

/// dry-run 分类并暂存，返回预览；不写 papers 表。
pub fn stage_batch(
    conn: &Connection,
    source_id: i64,
    source_name: &str,
    provider: &str,
    parsed: ParsedEnvelope,
    lens_id: Option<i64>,
    standalone_notes: Vec<String>,
) -> Result<IngestPreview, String> {
    let mut candidates = Vec::with_capacity(parsed.items.len());
    for item in &parsed.items {
        let classification = classify::classify(conn, provider, item).map_err(|e| e.to_string())?;
        candidates.push(to_candidate(item, classification));
    }

    let preview = IngestPreview {
        source_id,
        source_name: source_name.to_string(),
        provider: provider.to_string(),
        total: candidates.len(),
        candidates,
        rejected: parsed.rejected.clone(),
        standalone_notes,
    };

    pending()
        .lock()
        .map_err(|_| "收录暂存不可用".to_string())?
        .insert(
            source_id,
            PendingBatch {
                provider: provider.to_string(),
                items: parsed.items,
                next_cursor: parsed.next_cursor,
                lens_id,
            },
        );

    Ok(preview)
}

fn to_candidate(item: &IngestItem, classification: classify::Classification) -> IngestCandidate {
    let (status, reason, target) = match classification {
        classify::Classification::New => (IngestStatus::New, None, None),
        classify::Classification::Fill {
            paper_id,
            reason,
            title,
        } => (
            IngestStatus::Fill,
            Some(reason.to_string()),
            Some((paper_id, title)),
        ),
        classify::Classification::Duplicate { paper_id, title } => (
            IngestStatus::Duplicate,
            Some("fingerprint".to_string()),
            Some((paper_id, title)),
        ),
    };

    IngestCandidate {
        external_id: item.external_id.clone(),
        title: item.title.clone(),
        authors: item.authors.clone(),
        year: item.year,
        status,
        reason,
        target_paper_id: target.as_ref().map(|(paper_id, _)| *paper_id),
        target_title: target.map(|(_, title)| title),
    }
}

/// 提交选中的条目：入库 / 填充式 upsert，并按需推进游标。
/// `selection` 为空表示提交全部非重复候选；否则只提交列出的 `external_id`。
pub fn commit(
    conn: &Connection,
    source_id: i64,
    selection: &[String],
) -> Result<IngestCommitResult, String> {
    let batch = take_pending(source_id)?;
    let source = db::ingest_source::get_by_id(conn, source_id).map_err(|e| e.to_string())?;
    let use_selection = !selection.is_empty();
    let selected: HashSet<&str> = selection.iter().map(String::as_str).collect();

    let mut counters = CommitCounters::default();
    let mut papers = Vec::new();

    for item in &batch.items {
        if use_selection && !selected.contains(item.external_id.as_str()) {
            continue;
        }
        commit_item(
            conn,
            &batch.provider,
            item,
            batch.lens_id,
            &mut counters,
            &mut papers,
        )?;
    }

    persist_sync_state(
        conn,
        &source,
        source_id,
        counters.failed,
        batch.next_cursor.as_deref(),
    )?;

    let refreshed = db::ingest_source::get_by_id(conn, source_id).map_err(|e| e.to_string())?;

    Ok(IngestCommitResult {
        source_id,
        inserted: counters.inserted,
        filled: counters.filled,
        skipped: counters.skipped,
        failed: counters.failed,
        papers,
        cursor: refreshed.cursor,
    })
}

fn take_pending(source_id: i64) -> Result<PendingBatch, String> {
    pending()
        .lock()
        .map_err(|_| "收录暂存不可用".to_string())?
        .remove(&source_id)
        .ok_or_else(|| "没有待提交的预览，请先拉取".to_string())
}

#[derive(Default)]
struct CommitCounters {
    inserted: usize,
    filled: usize,
    skipped: usize,
    failed: usize,
}

fn commit_item(
    conn: &Connection,
    provider: &str,
    item: &IngestItem,
    lens_id: Option<i64>,
    counters: &mut CommitCounters,
    papers: &mut Vec<Paper>,
) -> Result<(), String> {
    match classify::classify(conn, provider, item).map_err(|e| e.to_string())? {
        classify::Classification::Duplicate { .. } => counters.skipped += 1,
        classify::Classification::Fill { paper_id, .. } => {
            match build_fill(conn, provider, item, lens_id) {
                Ok(fill) => match db::paper::fill_missing(conn, paper_id, &fill) {
                    Ok(_) => {
                        counters.filled += 1;
                        if let Ok(paper) = db::paper::get_by_id(conn, paper_id) {
                            papers.push(paper);
                        }
                    }
                    Err(_) => counters.failed += 1,
                },
                Err(_) => counters.failed += 1,
            }
        }
        classify::Classification::New => match build_create(conn, provider, item, lens_id) {
            Ok(payload) => match db::paper::create(conn, &payload) {
                Ok(paper) => {
                    counters.inserted += 1;
                    papers.push(paper);
                }
                Err(_) => counters.failed += 1,
            },
            Err(_) => counters.failed += 1,
        },
    }
    Ok(())
}

/// 仅当全部成功时才推进游标；有失败则保留旧游标，失败条目下次重新拉取。
fn persist_sync_state(
    conn: &Connection,
    source: &IngestSource,
    source_id: i64,
    failed: usize,
    next_cursor: Option<&str>,
) -> Result<(), String> {
    if source.kind == "sync" && failed == 0 {
        db::ingest_source::mark_synced(conn, source_id, next_cursor).map_err(|e| e.to_string())
    } else {
        db::ingest_source::touch_synced(conn, source_id).map_err(|e| e.to_string())
    }
}

/// 把本地 Zotero 条目映射为协议条目（provider = "zotero"）。
pub fn item_from_zotero(item: &ZoteroItem) -> IngestItem {
    let notes = if item.child_notes.is_empty() {
        None
    } else {
        Some(item.child_notes.join("\n\n"))
    };

    IngestItem {
        external_id: item.item_id.to_string(),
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
        notes,
        tags: item
            .tags
            .iter()
            .map(|tag| IngestTag::Detailed {
                name: tag.name.clone(),
                color: tag.color.clone(),
            })
            .collect(),
        lens: vec![],
    }
}

/// 读取本地 Zotero 库并转换为协议信封（同步路径，不走 HTTP）。
pub fn pull_zotero(
    path: &str,
    collection_ids: &[i64],
    recursive: bool,
) -> Result<(ParsedEnvelope, Vec<String>), String> {
    let zconn = crate::import::zotero::open_readonly(path)?;
    let items = crate::import::zotero::read_items(&zconn, collection_ids, recursive)?;
    let standalone_notes = crate::import::zotero::read_standalone_notes(&zconn)?;

    let parsed = ParsedEnvelope {
        provider: Some(PROVIDER_ZOTERO.to_string()),
        next_cursor: None,
        items: items.iter().map(item_from_zotero).collect(),
        rejected: vec![],
    };
    Ok((parsed, standalone_notes))
}

/// build_create / build_fill 共用的字段映射（title、item_type、read_status 仅 create 有）。
struct ItemFields {
    authors: Option<String>,
    editors: Option<String>,
    year: Option<i32>,
    container_title: Option<String>,
    volume: Option<String>,
    issue: Option<String>,
    pages: Option<String>,
    doi: Option<String>,
    isbn: Option<String>,
    url: Option<String>,
    abstract_text: Option<String>,
    publisher: Option<String>,
    place: Option<String>,
    edition: Option<String>,
    institution: Option<String>,
    notes: Option<String>,
    tag_ids: Vec<i64>,
    lens_ids: Vec<i64>,
}

impl ItemFields {
    fn resolve(
        conn: &Connection,
        item: &IngestItem,
        lens_id: Option<i64>,
    ) -> Result<ItemFields, String> {
        Ok(ItemFields {
            authors: item.authors.clone(),
            editors: item.editors.clone(),
            year: item.year,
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
            notes: item.notes.clone(),
            tag_ids: resolve_tags(conn, item)?,
            lens_ids: resolve_lenses(conn, item, lens_id)?,
        })
    }
}

fn build_create(
    conn: &Connection,
    source: &str,
    item: &IngestItem,
    lens_id: Option<i64>,
) -> Result<CreatePaper, String> {
    let fields = ItemFields::resolve(conn, item, lens_id)?;

    Ok(CreatePaper {
        title: item.title.clone(),
        authors: fields.authors,
        editors: fields.editors,
        year: fields.year,
        item_type: item.item_type.clone(),
        container_title: fields.container_title,
        volume: fields.volume,
        issue: fields.issue,
        pages: fields.pages,
        doi: fields.doi,
        isbn: fields.isbn,
        url: fields.url,
        abstract_text: fields.abstract_text,
        publisher: fields.publisher,
        place: fields.place,
        edition: fields.edition,
        institution: fields.institution,
        read_status: Some(0),
        notes: fields.notes,
        source: Some(source.to_string()),
        external_id: Some(item.external_id.clone()),
        tag_ids: fields.tag_ids,
        lens_ids: fields.lens_ids,
    })
}

fn build_fill(
    conn: &Connection,
    source: &str,
    item: &IngestItem,
    lens_id: Option<i64>,
) -> Result<PaperFill, String> {
    let fields = ItemFields::resolve(conn, item, lens_id)?;

    Ok(PaperFill {
        source: Some(source.to_string()),
        external_id: Some(item.external_id.clone()),
        authors: fields.authors,
        editors: fields.editors,
        year: fields.year,
        container_title: fields.container_title,
        volume: fields.volume,
        issue: fields.issue,
        pages: fields.pages,
        doi: fields.doi,
        isbn: fields.isbn,
        url: fields.url,
        abstract_text: fields.abstract_text,
        publisher: fields.publisher,
        place: fields.place,
        edition: fields.edition,
        institution: fields.institution,
        notes: fields.notes,
        tag_ids: fields.tag_ids,
        lens_ids: fields.lens_ids,
    })
}

fn resolve_tags(conn: &Connection, item: &IngestItem) -> Result<Vec<i64>, String> {
    let mut ids = Vec::new();
    for tag in &item.tags {
        let id =
            db::tag::find_or_create(conn, tag.name(), tag.color()).map_err(|e| e.to_string())?;
        if let Some(id) = id {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
    }
    Ok(ids)
}

fn resolve_lenses(
    conn: &Connection,
    item: &IngestItem,
    active_lens_id: Option<i64>,
) -> Result<Vec<i64>, String> {
    let mut ids = Vec::new();
    if let Some(active) = active_lens_id {
        ids.push(active);
    }
    for name in &item.lens {
        let id = db::lens::find_or_create(conn, name, None).map_err(|e| e.to_string())?;
        if let Some(id) = id {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use crate::db::test_conn;
    use crate::models::ingest::SaveIngestSource;

    use super::*;

    fn make_source(conn: &Connection, kind: &str) -> IngestSource {
        db::ingest_source::create(
            conn,
            &SaveIngestSource {
                id: None,
                name: format!("src-{}", kind),
                kind: kind.to_string(),
                config: serde_json::json!({}),
                enabled: true,
            },
        )
        .unwrap()
    }

    fn base_item(external_id: &str, title: &str) -> IngestItem {
        IngestItem {
            external_id: external_id.to_string(),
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
            notes: None,
            tags: vec![],
            lens: vec![],
        }
    }

    fn envelope(provider: &str, items: Vec<IngestItem>, next: Option<&str>) -> ParsedEnvelope {
        ParsedEnvelope {
            provider: Some(provider.to_string()),
            next_cursor: next.map(str::to_string),
            items,
            rejected: vec![],
        }
    }

    fn paper_payload(title: &str, doi: Option<&str>, notes: Option<&str>) -> CreatePaper {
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
            doi: doi.map(str::to_string),
            isbn: None,
            url: None,
            abstract_text: None,
            publisher: None,
            place: None,
            edition: None,
            institution: None,
            read_status: Some(0),
            notes: notes.map(str::to_string),
            source: None,
            external_id: None,
            tag_ids: vec![],
            lens_ids: vec![],
        }
    }

    #[test]
    fn stage_then_commit_inserts_with_source_tags_and_lens() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");

        let mut item = base_item("ext-1", "Paper One");
        item.authors = Some("Doe, J.".to_string());
        item.tags = vec![
            IngestTag::Name("ml".to_string()),
            IngestTag::Detailed {
                name: "nlp".to_string(),
                color: Some("#123456".to_string()),
            },
        ];
        item.lens = vec!["cv".to_string()];

        let preview = stage_batch(
            &conn,
            source.id,
            &source.name,
            "arxiv",
            envelope("arxiv", vec![item], Some("7")),
            None,
            vec![],
        )
        .unwrap();
        assert_eq!(preview.provider, "arxiv");
        assert_eq!(preview.total, 1);
        assert_eq!(preview.candidates[0].status, IngestStatus::New);

        let result = commit(&conn, source.id, &[]).unwrap();
        assert_eq!(result.inserted, 1);
        assert_eq!(result.filled, 0);
        assert_eq!(result.failed, 0);

        let paper = &result.papers[0];
        assert_eq!(paper.source.as_deref(), Some("arxiv"));
        assert_eq!(paper.external_id.as_deref(), Some("ext-1"));
        assert!(paper.ingested_at.is_some());
        assert_eq!(paper.tags.len(), 2);
        assert_eq!(paper.lens_ids.len(), 1);

        // sync 源提交后游标推进到 next_cursor
        let refreshed = db::ingest_source::get_by_id(&conn, source.id).unwrap();
        assert_eq!(refreshed.cursor.as_deref(), Some("7"));
        assert!(refreshed.last_synced_at.is_some());
    }

    #[test]
    fn doi_hit_fills_missing_fields_without_overwriting_user_content() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");

        let existing = db::paper::create(
            &conn,
            &paper_payload(
                "User Title",
                Some("https://doi.org/10.1/X"),
                Some("我的笔记"),
            ),
        )
        .unwrap();

        let mut item = base_item("ext-9", "Remote Title");
        item.doi = Some("doi:10.1/x".to_string());
        item.authors = Some("Doe, J.".to_string());
        item.abstract_text = Some("Abstract".to_string());
        item.notes = Some("remote note".to_string());

        let preview = stage_batch(
            &conn,
            source.id,
            &source.name,
            "arxiv",
            envelope("arxiv", vec![item], None),
            None,
            vec![],
        )
        .unwrap();
        assert_eq!(preview.candidates[0].status, IngestStatus::Fill);
        assert_eq!(preview.candidates[0].reason.as_deref(), Some("doi"));

        let result = commit(&conn, source.id, &[]).unwrap();
        assert_eq!(result.filled, 1);
        assert_eq!(result.inserted, 0);

        let paper = &result.papers[0];
        assert_eq!(paper.id, existing.id);
        // 用户已有内容不被覆盖
        assert_eq!(paper.title, "User Title");
        assert_eq!(paper.notes.as_deref(), Some("我的笔记"));
        // 空字段被补齐，且来源标记补上
        assert_eq!(paper.authors.as_deref(), Some("Doe, J."));
        assert_eq!(paper.abstract_text.as_deref(), Some("Abstract"));
        assert_eq!(paper.source.as_deref(), Some("arxiv"));
        assert_eq!(paper.external_id.as_deref(), Some("ext-9"));
    }

    #[test]
    fn fingerprint_match_is_skipped_by_default() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");

        let mut existing = paper_payload("Same Title", None, None);
        existing.authors = Some("Doe, J.".to_string());
        existing.year = Some(2020);
        db::paper::create(&conn, &existing).unwrap();

        let mut item = base_item("ext-2", "Same Title");
        item.authors = Some("Doe, J.".to_string());
        item.year = Some(2020);

        let preview = stage_batch(
            &conn,
            source.id,
            &source.name,
            "arxiv",
            envelope("arxiv", vec![item], None),
            None,
            vec![],
        )
        .unwrap();
        assert_eq!(preview.candidates[0].status, IngestStatus::Duplicate);
        assert_eq!(
            preview.candidates[0].target_title.as_deref(),
            Some("Same Title")
        );

        let result = commit(&conn, source.id, &[]).unwrap();
        assert_eq!(result.skipped, 1);
        assert_eq!(result.inserted, 0);
        assert!(result.papers.is_empty());
    }

    #[test]
    fn duplicate_external_id_within_batch_becomes_fill() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");

        let items = vec![
            base_item("ext-3", "First Version"),
            base_item("ext-3", "First Version"),
        ];
        let preview = stage_batch(
            &conn,
            source.id,
            &source.name,
            "arxiv",
            envelope("arxiv", items, None),
            None,
            vec![],
        )
        .unwrap();
        assert_eq!(preview.candidates[0].status, IngestStatus::New);
        assert_eq!(preview.candidates[1].status, IngestStatus::New);

        // 第一条入库后，第二条在提交时命中幂等键
        let result = commit(&conn, source.id, &[]).unwrap();
        assert_eq!(result.inserted, 1);
        assert_eq!(result.filled, 1);
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM papers", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn commit_selection_filters_items() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");

        let items = vec![base_item("keep", "Keep Me"), base_item("drop", "Drop Me")];
        stage_batch(
            &conn,
            source.id,
            &source.name,
            "arxiv",
            envelope("arxiv", items, None),
            None,
            vec![],
        )
        .unwrap();

        let result = commit(&conn, source.id, &["keep".to_string()]).unwrap();
        assert_eq!(result.inserted, 1);
        assert_eq!(result.papers[0].external_id.as_deref(), Some("keep"));

        // 未选中的条目仍留在库外
        assert!(db::paper::list(&conn, &Default::default())
            .unwrap()
            .iter()
            .all(|p| p.external_id.as_deref() != Some("drop")));
    }

    #[test]
    fn commit_without_pending_preview_errors() {
        let conn = test_conn();
        let source = make_source(&conn, "sync");
        assert!(commit(&conn, source.id, &[]).is_err());
    }

    #[test]
    fn zotero_source_commit_does_not_create_cursor() {
        let conn = test_conn();
        let source = make_source(&conn, "zotero");

        stage_batch(
            &conn,
            source.id,
            &source.name,
            PROVIDER_ZOTERO,
            envelope(PROVIDER_ZOTERO, vec![base_item("42", "From Zotero")], None),
            None,
            vec!["Standalone Note".to_string()],
        )
        .unwrap();

        let result = commit(&conn, source.id, &[]).unwrap();
        assert_eq!(result.inserted, 1);
        assert!(result.cursor.is_none());
        assert_eq!(result.papers[0].source.as_deref(), Some(PROVIDER_ZOTERO));
    }

    #[test]
    fn is_fresh_throttles_for_one_hour() {
        let now = chrono::Utc::now().to_rfc3339();
        assert!(is_fresh(Some(&now), AUTO_PULL_THROTTLE_SECS));
        assert!(!is_fresh(None, AUTO_PULL_THROTTLE_SECS));

        let old = (chrono::Utc::now() - chrono::Duration::hours(2)).to_rfc3339();
        assert!(!is_fresh(Some(&old), AUTO_PULL_THROTTLE_SECS));
    }
}
