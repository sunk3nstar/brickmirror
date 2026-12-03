use rusqlite::{Connection, Result};

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_initial",
        r#"
CREATE TABLE IF NOT EXISTS papers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    authors TEXT,
    year INTEGER,
    journal TEXT,
    volume TEXT,
    issue TEXT,
    pages TEXT,
    doi TEXT,
    isbn TEXT,
    url TEXT,
    abstract TEXT,
    publisher TEXT,
    read_status INTEGER DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT DEFAULT '#3b82f6',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_tags (
    paper_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY (paper_id, tag_id),
    FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);

CREATE INDEX idx_papers_title ON papers(title);
CREATE INDEX idx_papers_authors ON papers(authors);
CREATE INDEX idx_papers_year ON papers(year);
CREATE INDEX idx_papers_read_status ON papers(read_status);
CREATE INDEX idx_papers_updated_at ON papers(updated_at);
"#,
    ),
    (
        "0002_paper_relations",
        r#"
CREATE TABLE IF NOT EXISTS paper_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_paper_id INTEGER NOT NULL,
    target_paper_id INTEGER NOT NULL,
    relation_type TEXT NOT NULL,
    display_name TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (source_paper_id) REFERENCES papers(id) ON DELETE CASCADE,
    FOREIGN KEY (target_paper_id) REFERENCES papers(id) ON DELETE CASCADE,
    UNIQUE(source_paper_id, target_paper_id, relation_type)
);

CREATE INDEX idx_paper_relations_source ON paper_relations(source_paper_id);
CREATE INDEX idx_paper_relations_target ON paper_relations(target_paper_id);
"#,
    ),
    (
        "0003_add_item_type_fields",
        r#"
ALTER TABLE papers RENAME COLUMN journal TO container_title;
ALTER TABLE papers ADD COLUMN item_type TEXT NOT NULL DEFAULT 'document';
ALTER TABLE papers ADD COLUMN editors TEXT;
ALTER TABLE papers ADD COLUMN place TEXT;
ALTER TABLE papers ADD COLUMN edition TEXT;
ALTER TABLE papers ADD COLUMN institution TEXT;
"#,
    ),
    (
        "0004_relation_directed",
        r#"
ALTER TABLE paper_relations ADD COLUMN is_directed INTEGER NOT NULL DEFAULT 0;
UPDATE paper_relations SET is_directed = 1 WHERE relation_type = 'cites';
"#,
    ),
    (
        "0005_lenses",
        r#"
CREATE TABLE IF NOT EXISTS lenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT DEFAULT '#3b82f6',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_lenses (
    paper_id INTEGER NOT NULL,
    lens_id INTEGER NOT NULL,
    PRIMARY KEY (paper_id, lens_id),
    FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE,
    FOREIGN KEY (lens_id) REFERENCES lenses(id) ON DELETE CASCADE
);

CREATE INDEX idx_paper_lenses_lens ON paper_lenses(lens_id);
"#,
    ),
    (
        "0006_ingest",
        r#"
-- 收录来源标记：source 标识来源通道/provider，external_id 为对端命名空间内的稳定标识，
-- ingested_at 记录进入本地库的时间（仅当 source 非空时写入）。
ALTER TABLE papers ADD COLUMN source TEXT;
ALTER TABLE papers ADD COLUMN external_id TEXT;
ALTER TABLE papers ADD COLUMN ingested_at TEXT;

-- 幂等层：同一来源的同一外部标识只允许一行；手动录入/历史数据 external_id 为 NULL 不受约束。
CREATE UNIQUE INDEX IF NOT EXISTS idx_papers_source_external_id
    ON papers(source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ingest_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    config TEXT NOT NULL DEFAULT '{}',
    cursor TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"#,
    ),
    (
        "0007_terms",
        r#"
CREATE TABLE terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    definition TEXT NOT NULL,
    category TEXT,
    source TEXT,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE term_names (
    term_id INTEGER NOT NULL,
    value TEXT NOT NULL,
    normalized TEXT NOT NULL UNIQUE,
    is_alias INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE
);

CREATE TABLE paper_terms (
    paper_id INTEGER NOT NULL,
    term_id INTEGER NOT NULL,
    PRIMARY KEY (paper_id, term_id),
    FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE,
    FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE CASCADE
);

CREATE INDEX idx_term_names_term ON term_names(term_id);
CREATE INDEX idx_paper_terms_paper ON paper_terms(paper_id);
"#,
    ),
];

pub fn run(conn: &Connection) -> Result<()> {
    let current_version: i32 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;

    for (idx, (_name, sql)) in MIGRATIONS.iter().enumerate() {
        let version = (idx + 1) as i32;
        if version > current_version {
            conn.execute_batch(sql)?;
            conn.execute(&format!("PRAGMA user_version = {}", version), [])?;
        }
    }

    Ok(())
}
