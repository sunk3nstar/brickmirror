use serde::Deserialize;

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
pub struct PaperQuery {
    pub keyword: Option<String>,
    pub tag_ids: Vec<i64>,
    pub tag_mode: String, // "any" (OR) or "all" (AND)
    pub lens_id: Option<i64>, // None = 全景（不过滤）
    pub read_status: Option<i32>,
    pub sort_by: String, // created_at, updated_at, year, title, rating
    pub sort_order: String, // asc, desc
    pub limit: i64,
    pub offset: i64,
}
