use biblatex::{Bibliography, ChunksExt, PermissiveType, Person};

use crate::models::paper::CreatePaper;

pub fn parse_bibtex(input: &str) -> Result<Vec<CreatePaper>, String> {
    let bibliography = Bibliography::parse(input).map_err(|e| format!("BibTeX parse error: {}", e))?;

    let mut papers = Vec::new();
    for entry in bibliography.iter() {
        let paper = convert_entry(entry)?;
        papers.push(paper);
    }

    Ok(papers)
}

fn convert_entry(entry: &biblatex::Entry) -> Result<CreatePaper, String> {
    let title = entry
        .title()
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Entry '{}' missing title", entry.key))?;

    let authors = entry.author().ok().map(|people| format_authors(&people));

    let year = extract_year(entry);

    let journal = entry
        .journal()
        .or_else(|_| entry.book_title())
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());

    let volume = entry
        .get_as::<i64>("volume")
        .ok()
        .map(|v| v.to_string());

    let issue = entry
        .number()
        .or_else(|_| entry.issue())
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());

    let pages = entry
        .get("pages")
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());

    let doi = entry.doi().ok().map(|s| s.trim().to_string());
    let isbn = entry
        .isbn()
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());
    let url = entry.url().ok().map(|s| s.trim().to_string());

    let publisher = entry
        .publisher()
        .ok()
        .map(|chunks| {
            chunks
                .iter()
                .map(|c| c.format_verbatim())
                .collect::<Vec<_>>()
                .join("; ")
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty())
        .or_else(|| {
            entry
                .organization()
                .ok()
                .map(|chunks| {
                    chunks
                        .iter()
                        .map(|c| c.format_verbatim())
                        .collect::<Vec<_>>()
                        .join("; ")
                        .trim()
                        .to_string()
                })
                .filter(|s| !s.is_empty())
        });

    let abstract_text = entry
        .abstract_()
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());

    let notes = entry
        .note()
        .ok()
        .map(|c| c.format_verbatim().trim().to_string())
        .filter(|s| !s.is_empty());

    let language = detect_language(&title, &authors);

    Ok(CreatePaper {
        title,
        authors,
        year,
        journal,
        volume,
        issue,
        pages,
        doi,
        isbn,
        url,
        abstract_text,
        publisher,
        language: Some(language),
        read_status: Some(0),
        rating: None,
        notes,
        tag_ids: vec![],
    })
}

fn format_authors(people: &[Person]) -> String {
    people
        .iter()
        .map(|p| {
            let mut parts = Vec::new();
            if !p.prefix.is_empty() {
                parts.push(p.prefix.clone());
            }
            if !p.name.is_empty() {
                parts.push(p.name.clone());
            }
            if !p.given_name.is_empty() {
                parts.push(p.given_name.clone());
            }
            if !p.suffix.is_empty() {
                parts.push(p.suffix.clone());
            }
            parts.join(" ")
        })
        .collect::<Vec<_>>()
        .join("; ")
}

fn extract_year(entry: &biblatex::Entry) -> Option<i32> {
    // Try date() first, which falls back to year/month/day fields
    if let Ok(PermissiveType::Typed(date)) = entry.date() {
        let year = match date.value {
            biblatex::DateValue::At(dt)
            | biblatex::DateValue::After(dt)
            | biblatex::DateValue::Before(dt) => dt.year,
            biblatex::DateValue::Between(start, _) => start.year,
        };
        return Some(year);
    }

    // Direct year field fallback
    if let Ok(year) = entry.get_as::<i64>("year") {
        return Some(year as i32);
    }

    None
}

fn detect_language(title: &str, authors: &Option<String>) -> String {
    // Simple heuristic: if most characters are CJK, treat as Chinese
    let text = format!(
        "{} {}",
        title,
        authors.as_deref().unwrap_or("")
    );
    let cjk_count: usize = text.chars().filter(|c| is_cjk(*c)).count();
    let alpha_count: usize = text
        .chars()
        .filter(|c| c.is_alphabetic() && !is_cjk(*c))
        .count();
    let total_count = cjk_count + alpha_count;

    if total_count > 0 && cjk_count * 2 > total_count {
        "zh".to_string()
    } else {
        "en".to_string()
    }
}

fn is_cjk(c: char) -> bool {
    // CJK Unified Ideographs and extensions
    ('\u{4E00}'..='\u{9FFF}').contains(&c)
        || ('\u{3400}'..='\u{4DBF}').contains(&c)
        || ('\u{20000}'..='\u{2A6DF}').contains(&c)
        || ('\u{2A700}'..='\u{2B73F}').contains(&c)
        || ('\u{2B740}'..='\u{2B81F}').contains(&c)
        || ('\u{2B820}'..='\u{2CEAF}').contains(&c)
        || ('\u{2CEB0}'..='\u{2EBEF}').contains(&c)
        || ('\u{30000}'..='\u{3134F}').contains(&c)
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;

    use super::*;
    use crate::db;

    #[test]
    fn test_parse_simple() {
        let input = r#"
@article{Li2024BrainInspiredComputing,
  author={Li, Guoqi and Deng, Lei},
  title={Brain-inspired computing: A systematic survey and future trends},
  journal={Proceedings of the IEEE},
  year={2024},
  volume={112},
  number={6},
  pages={639--659},
  doi={10.1109/JPROC.2024.3423050}
}
"#;
        let papers = parse_bibtex(input).unwrap();
        assert_eq!(papers.len(), 1);
        let paper = &papers[0];
        assert_eq!(paper.title, "Brain-inspired computing: A systematic survey and future trends");
        assert_eq!(paper.authors.as_deref().unwrap(), "Li Guoqi; Deng Lei");
        assert_eq!(paper.year, Some(2024));
        assert_eq!(paper.journal.as_deref().unwrap(), "Proceedings of the IEEE");
        assert_eq!(paper.volume.as_deref().unwrap(), "112");
        assert_eq!(paper.issue.as_deref().unwrap(), "6");
        assert_eq!(paper.pages.as_deref().unwrap(), "639–659");
        assert_eq!(paper.doi.as_deref().unwrap(), "10.1109/JPROC.2024.3423050");
    }

    #[test]
    fn test_parse_example_file_and_write_to_db() {
        let input = include_str!("../../../examples/bibtex/reference.bib");
        let papers = parse_bibtex(input).unwrap();

        // The example file should contain 21 entries
        assert_eq!(papers.len(), 21, "Expected 21 entries in reference.bib");

        // Create an in-memory database and run migrations
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        db::migrations::run(&conn).unwrap();

        // Import all papers
        for paper in &papers {
            db::paper::create(&conn, paper).expect("Failed to create paper");
        }

        // Verify count
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM papers", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 21, "Expected 21 papers in database");

        // Verify a specific English entry
        let english = db::paper::list(
            &conn,
            &crate::models::query::PaperQuery {
                keyword: Some("Brain-inspired computing".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(english.len(), 1);
        assert_eq!(english[0].year, Some(2024));
        assert!(english[0].authors.as_deref().unwrap().contains("Li"));
        assert_eq!(english[0].language, "en");

        // Verify a specific Chinese entry
        let chinese = db::paper::list(
            &conn,
            &crate::models::query::PaperQuery {
                keyword: Some("复杂装备".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(chinese.len(), 1);
        assert_eq!(chinese[0].year, Some(2009));
        assert_eq!(chinese[0].language, "zh");

        // Verify a book entry
        let book = db::paper::list(
            &conn,
            &crate::models::query::PaperQuery {
                keyword: Some("Principles of Neural Science".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(book.len(), 1);
        assert_eq!(book[0].year, Some(2021));
        assert_eq!(book[0].isbn.as_deref().unwrap(), "978-1260461149");
    }
}
