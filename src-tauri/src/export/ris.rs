use crate::models::paper::Paper;

pub fn render(papers: &[Paper]) -> String {
    papers.iter().map(render_one).collect::<Vec<_>>().join("\n\n")
}

fn render_one(paper: &Paper) -> String {
    let mut lines = vec!["TY  - JOUR".to_string()];

    add_field(&mut lines, "TI", &paper.title);
    if let Some(authors) = &paper.authors {
        for author in authors.split(';') {
            add_field(&mut lines, "AU", author.trim());
        }
    }
    if let Some(year) = paper.year {
        add_field(&mut lines, "PY", &format!("{}//", year));
    }
    if let Some(journal) = &paper.journal {
        add_field(&mut lines, "JO", journal);
        add_field(&mut lines, "T2", journal);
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
    if let Some(abstract_text) = &paper.abstract_text {
        add_field(&mut lines, "AB", abstract_text);
    }

    lines.push("ER  - ".to_string());
    lines.join("\n")
}

fn add_field(lines: &mut Vec<String>, key: &str, value: &str) {
    lines.push(format!("{}  - {}", key, value));
}
