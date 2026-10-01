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

    let scalar_fields = [
        ("VL", paper.volume.as_deref()),
        ("IS", paper.issue.as_deref()),
        ("SP", paper.pages.as_deref()),
        ("DO", paper.doi.as_deref()),
        ("SN", paper.isbn.as_deref()),
        ("UR", paper.url.as_deref()),
        ("PB", paper.publisher.as_deref()),
        ("CY", paper.place.as_deref()),
        ("ET", paper.edition.as_deref()),
        ("AB", paper.abstract_text.as_deref()),
    ];
    for (tag, value) in scalar_fields {
        if let Some(value) = value {
            add_field(&mut lines, tag, value);
        }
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
