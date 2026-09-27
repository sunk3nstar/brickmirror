use std::collections::BTreeMap;

use biblatex::{Bibliography, Chunk, Entry, EntryType, Spanned};

use crate::models::paper::Paper;

pub fn render(papers: &[Paper]) -> String {
    if papers.is_empty() {
        return String::new();
    }

    let mut bibliography = Bibliography::default();
    for paper in papers {
        let entry = paper_to_entry(paper);
        bibliography.insert(entry);
    }

    bibliography.to_bibtex_string()
}

fn paper_to_entry(paper: &Paper) -> Entry {
    let entry_type = determine_entry_type(paper);
    let key = cite_key(paper);

    let mut fields = BTreeMap::new();

    set_verbatim_field(&mut fields, "title", &paper.title);

    if let Some(authors) = &paper.authors {
        // Internal format uses "; " separator, BibTeX expects " and "
        let bibtex_authors = authors.replace("; ", " and ").replace(';', " and ");
        set_normal_field(&mut fields, "author", &bibtex_authors);
    }

    if let Some(editors) = &paper.editors {
        let bibtex_editors = editors.replace("; ", " and ").replace(';', " and ");
        set_normal_field(&mut fields, "editor", &bibtex_editors);
    }

    if let Some(year) = paper.year {
        set_normal_field(&mut fields, "year", &year.to_string());
    }

    if let Some(container_title) = &paper.container_title {
        let field = match paper.item_type.as_str() {
            "bookSection" | "conferencePaper" => "booktitle",
            _ => "journal",
        };
        set_normal_field(&mut fields, field, container_title);
    }

    if let Some(volume) = &paper.volume {
        set_normal_field(&mut fields, "volume", volume);
    }

    if let Some(issue) = &paper.issue {
        set_normal_field(&mut fields, "number", issue);
    }

    if let Some(pages) = &paper.pages {
        // Normalize single dash / en dash to BibTeX double dash
        let normalized = pages
            .replace('–', "--")
            .replace('-', "--")
            .replace("---", "--");
        set_normal_field(&mut fields, "pages", &normalized);
    }

    if let Some(doi) = &paper.doi {
        set_verbatim_field(&mut fields, "doi", doi);
    }

    if let Some(isbn) = &paper.isbn {
        set_verbatim_field(&mut fields, "isbn", isbn);
    }

    if let Some(url) = &paper.url {
        set_verbatim_field(&mut fields, "url", url);
    }

    if let Some(publisher) = &paper.publisher {
        set_normal_field(&mut fields, "publisher", publisher);
    }

    if let Some(place) = &paper.place {
        set_normal_field(&mut fields, "address", place);
    }

    if let Some(edition) = &paper.edition {
        set_normal_field(&mut fields, "edition", edition);
    }

    if let Some(institution) = &paper.institution {
        set_normal_field(&mut fields, "institution", institution);
    }

    if let Some(abstract_text) = &paper.abstract_text {
        set_verbatim_field(&mut fields, "abstract", abstract_text);
    }

    if let Some(notes) = &paper.notes {
        set_verbatim_field(&mut fields, "note", notes);
    }

    Entry {
        key,
        entry_type,
        fields,
    }
}

fn determine_entry_type(paper: &Paper) -> EntryType {
    match paper.item_type.as_str() {
        "journalArticle" => EntryType::Article,
        "book" => EntryType::Book,
        "bookSection" => EntryType::InBook,
        "conferencePaper" => EntryType::InProceedings,
        "thesis" => EntryType::PhdThesis,
        "report" => EntryType::TechReport,
        "webpage" => EntryType::Online,
        "preprint" => EntryType::Unpublished,
        _ => EntryType::Misc,
    }
}

fn set_normal_field(fields: &mut BTreeMap<String, Vec<Spanned<Chunk>>>, key: &str, value: &str) {
    let chunks = vec![Spanned {
        v: Chunk::Normal(value.to_string()),
        span: 0..0,
    }];
    fields.insert(key.to_string(), chunks);
}

fn set_verbatim_field(fields: &mut BTreeMap<String, Vec<Spanned<Chunk>>>, key: &str, value: &str) {
    let chunks = vec![Spanned {
        v: Chunk::Verbatim(value.to_string()),
        span: 0..0,
    }];
    fields.insert(key.to_string(), chunks);
}

fn cite_key(paper: &Paper) -> String {
    let author_part = paper
        .authors
        .as_deref()
        .and_then(|s| s.split(';').next())
        .map(|s| {
            s.trim()
                .split_whitespace()
                .last()
                .unwrap_or("")
                .to_lowercase()
        })
        .unwrap_or_else(|| "unknown".to_string());
    let year_part = paper
        .year
        .map(|y| y.to_string())
        .unwrap_or_else(|| "0000".to_string());
    format!("{}{}", author_part, year_part)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_export_article() {
        let paper = Paper {
            id: 1,
            title: "Brain-inspired computing".to_string(),
            authors: Some("Li, Guoqi; Deng, Lei".to_string()),
            editors: None,
            year: Some(2024),
            item_type: "journalArticle".to_string(),
            container_title: Some("Proceedings of the IEEE".to_string()),
            volume: Some("112".to_string()),
            issue: Some("6".to_string()),
            pages: Some("639-659".to_string()),
            doi: Some("10.1109/test".to_string()),
            isbn: None,
            url: None,
            abstract_text: None,
            publisher: None,
            place: None,
            edition: None,
            institution: None,
            read_status: 0,
            notes: None,
            source: None,
            external_id: None,
            ingested_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            tags: vec![],
            lens_ids: vec![],
        };

        let output = render(&[paper]);
        assert!(output.contains("@article{"));
        assert!(output.contains("title = {{Brain-inspired computing}}"));
        assert!(output.contains("author = {Li, Guoqi and Deng, Lei}"));
        assert!(output.contains("journal = {Proceedings of the IEEE}"));
        assert!(output.contains("pages = {639--659}"));
        assert!(output.contains("doi = {{10.1109/test}}"));
    }

    #[test]
    fn test_export_import_round_trip() {
        let paper = Paper {
            id: 3,
            title: "Round Trip Test".to_string(),
            authors: Some("Smith, John; Doe, Jane".to_string()),
            editors: None,
            year: Some(2023),
            item_type: "journalArticle".to_string(),
            container_title: Some("Test Journal".to_string()),
            volume: Some("10".to_string()),
            issue: Some("2".to_string()),
            pages: Some("100-120".to_string()),
            doi: Some("10.1000/test".to_string()),
            isbn: None,
            url: None,
            abstract_text: Some("A test abstract.".to_string()),
            publisher: None,
            place: None,
            edition: None,
            institution: None,
            read_status: 0,
            notes: None,
            source: None,
            external_id: None,
            ingested_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            tags: vec![],
            lens_ids: vec![],
        };

        let exported = render(&[paper]);
        let imported = crate::import::bibtex::parse_bibtex(&exported).unwrap();
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].title, "Round Trip Test");
        assert_eq!(
            imported[0].authors.as_deref().unwrap(),
            "Smith John; Doe Jane"
        );
        assert_eq!(imported[0].year, Some(2023));
        assert_eq!(
            imported[0].container_title.as_deref().unwrap(),
            "Test Journal"
        );
        assert_eq!(imported[0].volume.as_deref().unwrap(), "10");
        assert_eq!(imported[0].issue.as_deref().unwrap(), "2");
        assert_eq!(imported[0].pages.as_deref().unwrap(), "100–120");
        assert_eq!(imported[0].doi.as_deref().unwrap(), "10.1000/test");
        assert_eq!(
            imported[0].abstract_text.as_deref().unwrap(),
            "A test abstract."
        );
    }

    #[test]
    fn test_export_book() {
        let paper = Paper {
            id: 2,
            title: "Principles of Neural Science".to_string(),
            authors: Some("Kandel, Eric R.".to_string()),
            editors: Some("Smith, John".to_string()),
            year: Some(2021),
            item_type: "book".to_string(),
            container_title: None,
            volume: None,
            issue: None,
            pages: None,
            doi: None,
            isbn: Some("978-1260461149".to_string()),
            url: None,
            abstract_text: None,
            publisher: Some("McGraw-Hill".to_string()),
            place: None,
            edition: None,
            institution: None,
            read_status: 0,
            notes: None,
            source: None,
            external_id: None,
            ingested_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            tags: vec![],
            lens_ids: vec![],
        };

        let output = render(&[paper]);
        assert!(output.contains("@book{"));
        assert!(output.contains("isbn = {{978-1260461149}}"));
        assert!(output.contains("publisher = {McGraw-Hill}"));
        assert!(output.contains("editor = {Smith, John}"));
    }
}
