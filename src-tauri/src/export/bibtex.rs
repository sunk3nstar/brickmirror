use crate::models::paper::Paper;

pub fn render(papers: &[Paper]) -> String {
    papers.iter().map(render_one).collect::<Vec<_>>().join("\n\n")
}

fn render_one(paper: &Paper) -> String {
    let key = cite_key(paper);
    let mut lines = vec![format!("@article{{{}}},", key)];

    add_field(&mut lines, "title", &paper.title);
    if let Some(authors) = &paper.authors {
        add_field(&mut lines, "author", authors);
    }
    if let Some(year) = paper.year {
        add_field(&mut lines, "year", &year.to_string());
    }
    if let Some(journal) = &paper.journal {
        add_field(&mut lines, "journal", journal);
    }
    if let Some(volume) = &paper.volume {
        add_field(&mut lines, "volume", volume);
    }
    if let Some(issue) = &paper.issue {
        add_field(&mut lines, "number", issue);
    }
    if let Some(pages) = &paper.pages {
        add_field(&mut lines, "pages", pages);
    }
    if let Some(doi) = &paper.doi {
        add_field(&mut lines, "doi", doi);
    }
    if let Some(url) = &paper.url {
        add_field(&mut lines, "url", url);
    }
    if let Some(publisher) = &paper.publisher {
        add_field(&mut lines, "publisher", publisher);
    }
    if let Some(abstract_text) = &paper.abstract_text {
        add_field(&mut lines, "abstract", abstract_text);
    }

    lines.join("\n")
}

fn add_field(lines: &mut Vec<String>, key: &str, value: &str) {
    let escaped = value.replace('{', "\\{").replace('}', "\\}").replace('"', "\\\"");
    lines.push(format!("    {} = {{{}}},", key, escaped));
}

fn cite_key(paper: &Paper) -> String {
    let author_part = paper
        .authors
        .as_deref()
        .and_then(|s| s.split(';').next())
        .map(|s| s.trim().split_whitespace().last().unwrap_or("").to_lowercase())
        .unwrap_or_else(|| "unknown".to_string());
    let year_part = paper.year.map(|y| y.to_string()).unwrap_or_else(|| "0000".to_string());
    format!("{}{}", author_part, year_part)
}
