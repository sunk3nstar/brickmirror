use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Lens {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub created_at: String,
    pub paper_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateLens {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateLens {
    pub name: String,
    pub color: String,
}
