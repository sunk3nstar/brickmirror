use serde::{Deserialize, Deserializer, Serialize};

use super::paper::Paper;

/// 一个收录来源（数据源）：`kind` 决定用哪条通道取数，`config` 为通道私有配置。
/// - `kind = "sync"`：远程 HTTP 源，`config = { "base_url": "...", "token": "...", "provider": "..." }`
/// - `kind = "zotero"`：本地 Zotero 库，`config = { "path": "...", "collection_ids": [...], "recursive": true }`
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IngestSource {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub config: serde_json::Value,
    /// 传输游标（sync 源的整数 seq，字符串形式）；提交入库时才推进
    pub cursor: Option<String>,
    pub enabled: bool,
    pub last_synced_at: Option<String>,
    pub last_error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SaveIngestSource {
    #[serde(default)]
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub config: serde_json::Value,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

/// 协议信封中被拒收的条目
#[derive(Debug, Clone, Serialize)]
pub struct RejectedItem {
    pub external_id: Option<String>,
    pub title: Option<String>,
    pub reason: String,
}

/// 逐条判定结果
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IngestStatus {
    /// 库中不存在，将新建
    New,
    /// 命中同一实体的已有文献，将填充缺失字段
    Fill,
    /// 疑似重复（指纹命中，可能是 preprint / 正式版两版），默认跳过
    Duplicate,
}

/// 预览中的单个候选项
#[derive(Debug, Clone, Serialize)]
pub struct IngestCandidate {
    pub external_id: String,
    pub title: String,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub status: IngestStatus,
    /// 命中依据："external_id" | "doi" | "fingerprint"
    pub reason: Option<String>,
    pub target_paper_id: Option<i64>,
    pub target_title: Option<String>,
}

/// 一次 dry-run 预览结果
#[derive(Debug, Clone, Serialize)]
pub struct IngestPreview {
    pub source_id: i64,
    pub source_name: String,
    /// 本次判定使用的来源命名空间（写库时作为 `papers.source`）
    pub provider: String,
    pub total: usize,
    pub candidates: Vec<IngestCandidate>,
    pub rejected: Vec<RejectedItem>,
    /// Zotero 源中被跳过的独立笔记标题（sync 源恒为空）
    pub standalone_notes: Vec<String>,
}

/// 提交结果
#[derive(Debug, Clone, Serialize)]
pub struct IngestCommitResult {
    pub source_id: i64,
    pub inserted: usize,
    pub filled: usize,
    pub skipped: usize,
    pub failed: usize,
    pub papers: Vec<Paper>,
    /// 提交后持久化的游标（zotero 源为 None）
    pub cursor: Option<String>,
}

// ---------------------------------------------------------------------------
// 收录信封（provider 无关数据契约，见 docs/ingest-protocol-v1.md 第一章）
// ---------------------------------------------------------------------------

/// 信封中每条标签：允许字符串形式，也允许 `{ "name", "color"? }` 对象形式
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum IngestTag {
    Name(String),
    Detailed { name: String, color: Option<String> },
}

impl IngestTag {
    pub fn name(&self) -> &str {
        match self {
            IngestTag::Name(name) => name.as_str(),
            IngestTag::Detailed { name, .. } => name.as_str(),
        }
    }

    pub fn color(&self) -> Option<&str> {
        match self {
            IngestTag::Name(_) => None,
            IngestTag::Detailed { color, .. } => color.as_deref(),
        }
    }
}

/// 原始条目：字段全部宽松解析（缺字段容忍、未知字段忽略）
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct RawIngestItem {
    pub external_id: Option<String>,
    pub title: Option<String>,
    pub authors: Option<String>,
    pub editors: Option<String>,
    #[serde(deserialize_with = "flexible_i32")]
    pub year: Option<i32>,
    pub item_type: Option<String>,
    pub container_title: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    #[serde(rename = "abstract")]
    pub abstract_text: Option<String>,
    pub publisher: Option<String>,
    pub place: Option<String>,
    pub edition: Option<String>,
    pub institution: Option<String>,
    pub notes: Option<String>,
    pub tags: Vec<IngestTag>,
    pub lens: Vec<String>,
}

/// 原始信封：transport 层反序列化后交给核心解析
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct RawIngestEnvelope {
    pub protocol_version: Option<i32>,
    pub provider: Option<String>,
    pub next_cursor: Option<String>,
    pub items: Vec<RawIngestItem>,
}

/// 通过必填校验后的条目
#[derive(Debug, Clone)]
pub struct IngestItem {
    pub external_id: String,
    pub title: String,
    pub authors: Option<String>,
    pub editors: Option<String>,
    pub year: Option<i32>,
    pub item_type: Option<String>,
    pub container_title: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub publisher: Option<String>,
    pub place: Option<String>,
    pub edition: Option<String>,
    pub institution: Option<String>,
    pub notes: Option<String>,
    pub tags: Vec<IngestTag>,
    pub lens: Vec<String>,
}

/// 解析结果：通过校验的条目 + 被拒收的条目
#[derive(Debug, Clone, Default)]
pub struct ParsedEnvelope {
    pub provider: Option<String>,
    pub next_cursor: Option<String>,
    pub items: Vec<IngestItem>,
    pub rejected: Vec<RejectedItem>,
}

/// 解析信封：缺 title 或 external_id 的条目被拒收，其余照收。
pub fn parse_envelope(raw: RawIngestEnvelope) -> ParsedEnvelope {
    let mut items = Vec::new();
    let mut rejected = Vec::new();

    for item in raw.items {
        let external_id = item
            .external_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let title = item
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        match (external_id, title) {
            (Some(external_id), Some(title)) => items.push(IngestItem {
                external_id,
                title,
                authors: item.authors,
                editors: item.editors,
                year: item.year,
                item_type: item.item_type,
                container_title: item.container_title,
                volume: item.volume,
                issue: item.issue,
                pages: item.pages,
                doi: item.doi,
                isbn: item.isbn,
                url: item.url,
                abstract_text: item.abstract_text,
                publisher: item.publisher,
                place: item.place,
                edition: item.edition,
                institution: item.institution,
                notes: item.notes,
                tags: item.tags,
                lens: item.lens,
            }),
            (external_id, title) => rejected.push(RejectedItem {
                external_id,
                title,
                reason: "missing_required_field".to_string(),
            }),
        }
    }

    ParsedEnvelope {
        provider: raw.provider,
        next_cursor: raw.next_cursor,
        items,
        rejected,
    }
}

/// 宽松解析年份：接受整数、数字字符串、含 4 位数字的日期串；无法解析时忽略。
fn flexible_i32<'de, D>(deserializer: D) -> Result<Option<i32>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match value {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::Number(n)) => n.as_i64().map(|v| v as i32),
        Some(serde_json::Value::String(s)) => extract_four_digits(s.trim()),
        Some(_) => None,
    })
}

fn extract_four_digits(text: &str) -> Option<i32> {
    let bytes = text.as_bytes();
    if bytes.len() < 4 {
        return None;
    }
    for i in 0..=bytes.len() - 4 {
        if bytes[i..i + 4].iter().all(|b| b.is_ascii_digit()) {
            if let Ok(year) = text[i..i + 4].parse::<i32>() {
                return Some(year);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_envelope_accepts_minimal_and_full_items() {
        let raw: RawIngestEnvelope = serde_json::from_str(
            r##"{
                "protocol_version": 1,
                "provider": "arxiv",
                "next_cursor": "42",
                "items": [
                    { "external_id": "a:1", "title": "Minimal" },
                    {
                        "external_id": "a:2",
                        "title": "  Full  ",
                        "authors": "Doe, J.",
                        "year": "2024-01-02",
                        "abstract": "hello",
                        "tags": ["ml", { "name": "nlp", "color": "#123456" }],
                        "lens": ["cv"],
                        "unknown_field": true
                    }
                ]
            }"##,
        )
        .unwrap();

        let parsed = parse_envelope(raw);
        assert_eq!(parsed.provider.as_deref(), Some("arxiv"));
        assert_eq!(parsed.next_cursor.as_deref(), Some("42"));
        assert!(parsed.rejected.is_empty());
        assert_eq!(parsed.items.len(), 2);
        assert_eq!(parsed.items[0].title, "Minimal");
        assert_eq!(parsed.items[1].title, "Full");
        assert_eq!(parsed.items[1].year, Some(2024));
        assert_eq!(parsed.items[1].abstract_text.as_deref(), Some("hello"));
        assert_eq!(parsed.items[1].tags.len(), 2);
        assert_eq!(parsed.items[1].tags[0].name(), "ml");
        assert_eq!(parsed.items[1].tags[1].color(), Some("#123456"));
        assert_eq!(parsed.items[1].lens, vec!["cv".to_string()]);
    }

    #[test]
    fn parse_envelope_rejects_missing_title_or_external_id() {
        let raw: RawIngestEnvelope = serde_json::from_str(
            r#"{
                "provider": "crossref",
                "items": [
                    { "external_id": "x:1" },
                    { "title": "No id" },
                    { "external_id": "x:2", "title": "   " },
                    { "external_id": "x:3", "title": "ok" }
                ]
            }"#,
        )
        .unwrap();

        let parsed = parse_envelope(raw);
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].external_id, "x:3");
        assert_eq!(parsed.rejected.len(), 3);
        assert!(parsed
            .rejected
            .iter()
            .all(|r| r.reason == "missing_required_field"));
    }
}
