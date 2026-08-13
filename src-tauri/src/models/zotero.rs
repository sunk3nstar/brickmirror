use serde::Serialize;

/// Zotero 集合节点（用于集合树展示）
#[derive(Debug, Clone, Serialize)]
pub struct ZoteroCollection {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
}

/// Zotero 标签
#[derive(Debug, Clone, Serialize)]
pub struct ZoteroTag {
    pub name: String,
    pub color: Option<String>,
}

/// 从 Zotero 解析出的结构化文献条目
#[derive(Debug, Clone, Serialize)]
pub struct ZoteroItem {
    pub item_id: i64,
    pub item_type: String,
    pub title: String,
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
    pub tags: Vec<ZoteroTag>,
    /// 挂在条目下的子笔记内容
    pub child_notes: Vec<String>,
}

/// 重复条目说明
#[derive(Debug, Clone, Serialize)]
pub struct ZoteroDuplicate {
    pub item: ZoteroItem,
    /// 去重依据："doi" 或 "fingerprint"
    pub reason: String,
}

/// 导入预览结果
#[derive(Debug, Clone, Serialize)]
pub struct ZoteroImportPreview {
    pub total: usize,
    pub items: Vec<ZoteroItem>,
    pub duplicates: Vec<ZoteroDuplicate>,
    /// 被跳过的独立笔记标题列表
    pub standalone_notes: Vec<String>,
}
