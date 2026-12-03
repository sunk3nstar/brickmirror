use rusqlite::{params, Connection, OptionalExtension, Result, Transaction};

use crate::models::{
    paper::Paper,
    term::{Term, TermPayload, TermQuery},
};

use super::now_rfc3339;

fn normalize(value: &str) -> String {
    value.trim().to_lowercase()
}

fn optional(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

fn aliases(payload: &TermPayload) -> Vec<String> {
    let name = normalize(&payload.name);
    let mut seen = vec![name];
    payload
        .aliases
        .iter()
        .filter_map(|alias| {
            let alias = alias.trim();
            let key = normalize(alias);
            if key.is_empty() || seen.contains(&key) {
                return None;
            }
            seen.push(key);
            Some(alias.to_string())
        })
        .collect()
}

fn save_names(tx: &Transaction<'_>, term_id: i64, payload: &TermPayload) -> Result<()> {
    tx.execute("DELETE FROM term_names WHERE term_id = ?1", [term_id])?;
    tx.execute(
        "INSERT INTO term_names (term_id, value, normalized, is_alias) VALUES (?1, ?2, ?3, 0)",
        params![term_id, payload.name.trim(), normalize(&payload.name)],
    )?;
    for alias in aliases(payload) {
        tx.execute(
            "INSERT INTO term_names (term_id, value, normalized, is_alias) VALUES (?1, ?2, ?3, 1)",
            params![term_id, alias, normalize(&alias)],
        )?;
    }
    Ok(())
}

pub fn create(conn: &mut Connection, payload: &TermPayload) -> Result<Term> {
    let tx = conn.transaction()?;
    let now = now_rfc3339();
    tx.execute(
        "INSERT INTO terms (name, definition, category, source, note, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![payload.name.trim(), payload.definition.trim(), optional(&payload.category), optional(&payload.source), optional(&payload.note), now],
    )?;
    let id = tx.last_insert_rowid();
    save_names(&tx, id, payload)?;
    tx.commit()?;
    get_by_id(conn, id)
}

pub fn update(conn: &mut Connection, id: i64, payload: &TermPayload) -> Result<Term> {
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE terms SET name = ?1, definition = ?2, category = ?3, source = ?4, note = ?5, updated_at = ?6 WHERE id = ?7",
        params![payload.name.trim(), payload.definition.trim(), optional(&payload.category), optional(&payload.source), optional(&payload.note), now_rfc3339(), id],
    )?;
    save_names(&tx, id, payload)?;
    tx.commit()?;
    get_by_id(conn, id)
}

fn from_row(row: &rusqlite::Row<'_>) -> Result<Term> {
    Ok(Term {
        id: row.get(0)?,
        name: row.get(1)?,
        definition: row.get(2)?,
        aliases: vec![],
        category: row.get(3)?,
        source: row.get(4)?,
        note: row.get(5)?,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

const SELECT: &str =
    "SELECT id, name, definition, category, source, note, created_at, updated_at FROM terms";

fn load_aliases(conn: &Connection, terms: &mut [Term]) -> Result<()> {
    for term in terms {
        let mut stmt = conn.prepare("SELECT value FROM term_names WHERE term_id = ?1 AND is_alias = 1 ORDER BY value COLLATE NOCASE")?;
        term.aliases = stmt
            .query_map([term.id], |row| row.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
    }
    Ok(())
}

pub fn get_by_id(conn: &Connection, id: i64) -> Result<Term> {
    let mut terms = vec![conn.query_row(&format!("{} WHERE id = ?1", SELECT), [id], from_row)?];
    load_aliases(conn, &mut terms)?;
    Ok(terms.remove(0))
}

pub fn list(conn: &Connection, query: &TermQuery) -> Result<Vec<Term>> {
    let keyword = query
        .keyword
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| format!("%{}%", v.to_lowercase()));
    let category = query
        .category
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let mut stmt = conn.prepare(&format!(
        "{} WHERE (?1 IS NULL OR lower(name) LIKE ?1 OR lower(definition) LIKE ?1 OR lower(COALESCE(note, '')) LIKE ?1 OR EXISTS (SELECT 1 FROM term_names tn WHERE tn.term_id = terms.id AND tn.is_alias = 1 AND tn.normalized LIKE ?1)) AND (?2 IS NULL OR COALESCE(category, '') = ?2) ORDER BY name COLLATE NOCASE", SELECT
    ))?;
    let mut terms = stmt
        .query_map(params![keyword, category], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    load_aliases(conn, &mut terms)?;
    Ok(terms)
}

pub fn categories(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT category FROM terms WHERE category IS NOT NULL ORDER BY category COLLATE NOCASE")?;
    let categories = stmt.query_map([], |row| row.get(0))?.collect();
    categories
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM terms WHERE id = ?1", [id])?;
    Ok(())
}

pub fn find_matches(conn: &Connection, text: &str) -> Result<Vec<Term>> {
    let key = normalize(text);
    let mut stmt = conn.prepare(&format!("{} WHERE id IN (SELECT term_id FROM term_names WHERE normalized = ?1) ORDER BY name COLLATE NOCASE", SELECT))?;
    let mut terms = stmt
        .query_map([key], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    load_aliases(conn, &mut terms)?;
    Ok(terms)
}

pub fn link_paper(conn: &Connection, term_id: i64, paper_id: i64) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO paper_terms (paper_id, term_id) VALUES (?1, ?2)",
        params![paper_id, term_id],
    )?;
    Ok(())
}

pub fn unlink_paper(conn: &Connection, term_id: i64, paper_id: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM paper_terms WHERE term_id = ?1 AND paper_id = ?2",
        params![term_id, paper_id],
    )?;
    Ok(())
}

pub fn linked_papers(conn: &Connection, term_id: i64) -> Result<Vec<Paper>> {
    let mut stmt =
        conn.prepare("SELECT paper_id FROM paper_terms WHERE term_id = ?1 ORDER BY paper_id")?;
    let ids = stmt
        .query_map([term_id], |row| row.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    super::paper::get_many(conn, &ids).map_err(|_| rusqlite::Error::InvalidQuery)
}

pub fn is_linked(conn: &Connection, term_id: i64, paper_id: i64) -> Result<bool> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM paper_terms WHERE term_id = ?1 AND paper_id = ?2",
            params![term_id, paper_id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db::test_conn, models::term::TermExport};

    fn payload(name: &str) -> TermPayload {
        TermPayload {
            name: name.into(),
            definition: "A **definition**".into(),
            aliases: vec!["AI".into(), "ai".into()],
            category: Some("模型".into()),
            source: None,
            note: Some("remember".into()),
        }
    }

    fn paper(conn: &Connection, title: &str) -> i64 {
        conn.execute(
            "INSERT INTO papers (title, created_at, updated_at) VALUES (?1, 'now', 'now')",
            [title],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn create_get_update_and_delete() {
        let mut conn = test_conn();
        let term = create(&mut conn, &payload("  Artificial Intelligence  ")).unwrap();
        assert_eq!(term.name, "Artificial Intelligence");
        assert_eq!(term.aliases, vec!["AI"]);
        assert_eq!(find_matches(&conn, " ai ").unwrap()[0].id, term.id);
        let mut changed = payload("Intelligence");
        changed.definition = "Changed".into();
        assert_eq!(
            update(&mut conn, term.id, &changed).unwrap().definition,
            "Changed"
        );
        delete(&conn, term.id).unwrap();
        assert!(get_by_id(&conn, term.id).is_err());
    }

    #[test]
    fn names_and_aliases_are_unique_case_insensitively() {
        let mut conn = test_conn();
        create(&mut conn, &payload("Model")).unwrap();
        let mut duplicate = payload("Other");
        duplicate.aliases = vec![" model ".into()];
        assert!(create(&mut conn, &duplicate).is_err());
        duplicate.aliases = vec![];
        duplicate.name = "AI".into();
        assert!(create(&mut conn, &duplicate).is_err());
    }

    #[test]
    fn search_filter_and_sort() {
        let mut conn = test_conn();
        create(&mut conn, &payload("Zeta")).unwrap();
        let mut alpha = payload("Alpha");
        alpha.aliases = vec!["needle".into()];
        alpha.category = Some("理论".into());
        create(&mut conn, &alpha).unwrap();
        let query = |keyword: Option<&str>, category: Option<&str>| TermQuery {
            keyword: keyword.map(str::to_string),
            category: category.map(str::to_string),
        };
        assert_eq!(list(&conn, &query(None, None)).unwrap()[0].name, "Alpha");
        assert_eq!(list(&conn, &query(Some("needle"), None)).unwrap().len(), 1);
        assert_eq!(
            list(&conn, &query(Some("definition"), None)).unwrap().len(),
            2
        );
        assert_eq!(list(&conn, &query(None, Some("理论"))).unwrap().len(), 1);
        assert_eq!(categories(&conn).unwrap().len(), 2);
    }

    #[test]
    fn links_are_idempotent_and_cascade_both_ways() {
        let mut conn = test_conn();
        let term = create(&mut conn, &payload("Term")).unwrap();
        let paper_id = paper(&conn, "Paper");
        link_paper(&conn, term.id, paper_id).unwrap();
        link_paper(&conn, term.id, paper_id).unwrap();
        assert!(is_linked(&conn, term.id, paper_id).unwrap());
        assert_eq!(linked_papers(&conn, term.id).unwrap().len(), 1);
        unlink_paper(&conn, term.id, paper_id).unwrap();
        unlink_paper(&conn, term.id, paper_id).unwrap();
        assert!(!is_linked(&conn, term.id, paper_id).unwrap());
        link_paper(&conn, term.id, paper_id).unwrap();
        conn.execute("DELETE FROM papers WHERE id = ?1", [paper_id])
            .unwrap();
        assert!(get_by_id(&conn, term.id).is_ok());
        assert!(!is_linked(&conn, term.id, paper_id).unwrap());
        let other = paper(&conn, "Other");
        link_paper(&conn, term.id, other).unwrap();
        delete(&conn, term.id).unwrap();
        assert_eq!(paper(&conn, "Third"), 3);
    }

    #[test]
    fn export_contains_no_internal_ids_or_links() {
        let mut conn = test_conn();
        let term = create(&mut conn, &payload("Term")).unwrap();
        let exported = serde_json::to_value(TermExport {
            format: "brickmirror-terms".into(),
            version: 1,
            exported_at: "now".into(),
            terms: vec![term.into()],
        })
        .unwrap();
        assert_eq!(exported["format"], "brickmirror-terms");
        assert!(exported["terms"][0].get("id").is_none());
        assert!(exported["terms"][0].get("paper_ids").is_none());
    }
}
