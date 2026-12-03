use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct Term {
    pub id: i64,
    pub name: String,
    pub definition: String,
    pub aliases: Vec<String>,
    pub category: Option<String>,
    pub source: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TermPayload {
    pub name: String,
    pub definition: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    pub category: Option<String>,
    pub source: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TermQuery {
    pub keyword: Option<String>,
    pub category: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ExportedTerm {
    pub name: String,
    pub definition: String,
    pub aliases: Vec<String>,
    pub category: Option<String>,
    pub source: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl From<Term> for ExportedTerm {
    fn from(term: Term) -> Self {
        Self {
            name: term.name,
            definition: term.definition,
            aliases: term.aliases,
            category: term.category,
            source: term.source,
            note: term.note,
            created_at: term.created_at,
            updated_at: term.updated_at,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct TermExport {
    pub format: String,
    pub version: u32,
    pub exported_at: String,
    pub terms: Vec<ExportedTerm>,
}
