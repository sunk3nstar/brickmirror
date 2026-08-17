use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct PaperRelation {
    pub id: i64,
    pub source_paper_id: i64,
    pub target_paper_id: i64,
    pub relation_type: String,
    pub display_name: Option<String>,
    pub is_directed: bool,
    pub created_at: String,
    pub source_title: String,
    pub target_title: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateRelation {
    pub source_paper_id: i64,
    pub target_paper_id: i64,
    pub relation_type: String,
    pub display_name: Option<String>,
    pub is_directed: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct RelationView {
    pub outgoing: Vec<PaperRelation>,
    pub incoming: Vec<PaperRelation>,
}
