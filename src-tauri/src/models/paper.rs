use serde::{Deserialize, Serialize};

use super::tag::Tag;

#[derive(Debug, Clone, Serialize)]
pub struct Paper {
    pub id: i64,
    pub title: String,
    pub authors: Option<String>,
    pub editors: Option<String>,
    pub year: Option<i32>,
    pub item_type: String,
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
    pub read_status: i32,
    pub notes: Option<String>,
    /// 收录来源标识（手动录入为 None）
    pub source: Option<String>,
    /// 来源命名空间内的稳定外部标识（手动录入为 None）
    pub external_id: Option<String>,
    /// 进入本地库的时间（仅当 source 非空时写入）
    pub ingested_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub tags: Vec<Tag>,
    pub lens_ids: Vec<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePaper {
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
    pub read_status: Option<i32>,
    pub notes: Option<String>,
    /// 收录来源标识；BibTeX 导入传 "bibtex"，手动创建留空
    #[serde(default)]
    pub source: Option<String>,
    /// 来源侧稳定外部标识；手动创建留空
    #[serde(default)]
    pub external_id: Option<String>,
    pub tag_ids: Vec<i64>,
    pub lens_ids: Vec<i64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
pub struct UpdatePaper {
    pub title: Option<String>,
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
    pub read_status: Option<i32>,
    pub notes: Option<String>,
    pub tag_ids: Option<Vec<i64>>,
    pub lens_ids: Option<Vec<i64>>,
}

/// 收录填充式 upsert 的载荷：只用于补齐目标文献中仍为空的字段。
/// 与 `UpdatePaper` 的「合并但无法清空」语义一致，因此永不破坏用户已编辑的内容。
#[derive(Debug, Clone, Default)]
pub struct PaperFill {
    pub source: Option<String>,
    pub external_id: Option<String>,
    pub authors: Option<String>,
    pub editors: Option<String>,
    pub year: Option<i32>,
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
    /// 需要并入的标签（已解析为本地 tag id，只增不删）
    pub tag_ids: Vec<i64>,
    /// 需要并入的透镜（只增不删）
    pub lens_ids: Vec<i64>,
}
