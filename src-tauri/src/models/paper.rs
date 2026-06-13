use serde::{Deserialize, Serialize};

use super::tag::Tag;

#[derive(Debug, Clone, Serialize)]
pub struct Paper {
    pub id: i64,
    pub title: String,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub journal: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub publisher: Option<String>,
    pub language: String,
    pub read_status: i32,
    pub rating: Option<i32>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePaper {
    pub title: String,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub journal: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub read_status: Option<i32>,
    pub rating: Option<i32>,
    pub notes: Option<String>,
    pub tag_ids: Vec<i64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
pub struct UpdatePaper {
    pub title: Option<String>,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub journal: Option<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    pub publisher: Option<String>,
    pub language: Option<String>,
    pub read_status: Option<i32>,
    pub rating: Option<i32>,
    pub notes: Option<String>,
    pub tag_ids: Option<Vec<i64>>,
}
