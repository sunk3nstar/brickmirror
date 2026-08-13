use crate::models::paper::Paper;

pub fn render(papers: &[Paper]) -> String {
    papers
        .iter()
        .map(render_one)
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn render_one(paper: &Paper) -> String {
    let mut lines = vec![format!("TY  - {}", ris_type(&paper.item_type))];

    add_field(&mut lines, "TI", &paper.title);
    if let Some(authors) = &paper.authors {
        for author in authors.split(';') {
            add_field(&mut lines, "AU", author.trim());
        }
    }
    if let Some(editors) = &paper.editors {
        for editor in editors.split(';') {
            add_field(&mut lines, "ED", editor.trim());
        }
    }
    if let Some(year) = paper.year {
        add_field(&mut lines, "PY", &format!("{}//", year));
    }
    if let Some(container_title) = &paper.container_title {
        add_field(&mut lines, "JO", container_title);
        add_field(&mut lines, "T2", container_title);
    }
    if let Some(volume) = &paper.volume {
        add_field(&mut lines, "VL", volume);
    }
    if let Some(issue) = &paper.issue {
        add_field(&mut lines, "IS", issue);
    }
    if let Some(pages) = &paper.pages {
        add_field(&mut lines, "SP", pages);
    }
    if let Some(doi) = &paper.doi {
        add_field(&mut lines, "DO", doi);
    }
    if let Some(isbn) = &paper.isbn {
        add_field(&mut lines, "SN", isbn);
    }
    if let Some(url) = &paper.url {
        add_field(&mut lines, "UR", url);
    }
    if let Some(publisher) = &paper.publisher {
        add_field(&mut lines, "PB", publisher);
    }
    if let Some(place) = &paper.place {
        add_field(&mut lines, "CY", place);
    }
    if let Some(edition) = &paper.edition {
        add_field(&mut lines, "ET", edition);
    }
    if let Some(abstract_text) = &paper.abstract_text {
        add_field(&mut lines, "AB", abstract_text);
    }

    lines.push("ER  - ".to_string());
    lines.join("\n")
}

fn ris_type(item_type: &str) -> &'static str {
    match item_type {
        "journalArticle" => "JOUR",
        "book" => "BOOK",
        "bookSection" => "CHAP",
        "conferencePaper" => "CONF",
        "thesis" => "THES",
        "report" => "RPRT",
        "webpage" => "ELEC",
        "preprint" => "JOUR",
        _ => "GEN",
    }
}

fn add_field(lines: &mut Vec<String>, key: &str, value: &str) {
    lines.push(format!("{}  - {}", key, value));
}
