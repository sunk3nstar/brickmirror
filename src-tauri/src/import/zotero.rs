use std::collections::HashMap;

use rusqlite::{Connection, OpenFlags};

use crate::models::zotero::{ZoteroCollection, ZoteroItem, ZoteroTag};

/// 本工具支持的 Zotero 条目类型（其余类型跳过）
const SUPPORTED_TYPES: &[&str] = &[
    "journalArticle",
    "conferencePaper",
    "book",
    "bookSection",
    "thesis",
    "preprint",
    "report",
    "webpage",
];

/// 只读打开 Zotero 数据库（要求用户已关闭 Zotero）
pub fn open_readonly(path: &str) -> Result<Connection, String> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("无法打开 Zotero 数据库（请确认 Zotero 已关闭）: {}", e))
}

/// 列出 Zotero 用户库的所有集合（含层级 parent_id）
pub fn list_collections(conn: &Connection) -> Result<Vec<ZoteroCollection>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT collectionID, collectionName, parentCollectionID FROM collections
             WHERE libraryID = (SELECT libraryID FROM libraries WHERE type = 'user' LIMIT 1)
             ORDER BY collectionName",
        )
        .map_err(|e| e.to_string())?;

    let collections = stmt
        .query_map([], |row| {
            Ok(ZoteroCollection {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get::<_, Option<i64>>(2)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(collections)
}

/// 读取指定集合内的文献条目（解析为结构化 ZoteroItem）
pub fn read_items(
    conn: &Connection,
    collection_ids: &[i64],
    recursive: bool,
) -> Result<Vec<ZoteroItem>, String> {
    let expanded = expand_collection_ids(conn, collection_ids, recursive)?;
    let item_ids = collection_item_ids(conn, &expanded)?;

    let mut items = Vec::new();
    for item_id in item_ids {
        if let Some(item) = parse_item(conn, item_id)? {
            items.push(item);
        }
    }
    Ok(items)
}

/// 读取所有独立笔记（parentItemID IS NULL 的 note 条目）标题，用于告警
pub fn read_standalone_notes(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT n.title FROM itemNotes n
             JOIN items i ON i.itemID = n.itemID
             JOIN itemTypes it ON it.itemTypeID = i.itemTypeID
             WHERE n.parentItemID IS NULL AND it.typeName = 'note'
               AND i.libraryID = (SELECT libraryID FROM libraries WHERE type = 'user' LIMIT 1)",
        )
        .map_err(|e| e.to_string())?;

    let titles = stmt
        .query_map([], |row| row.get::<_, Option<String>>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(titles.into_iter().flatten().collect())
}

/// 解析单个 item 为结构化条目；不支持的类型或缺 title 返回 None
pub fn parse_item(conn: &Connection, item_id: i64) -> Result<Option<ZoteroItem>, String> {
    let item_type: String = conn
        .query_row(
            "SELECT it.typeName FROM items i JOIN itemTypes it ON it.itemTypeID = i.itemTypeID WHERE i.itemID = ?1",
            [item_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    if !SUPPORTED_TYPES.contains(&item_type.as_str()) {
        return Ok(None);
    }

    let mut fields = read_fields(conn, item_id)?;
    let (authors, editors) = read_creators(conn, item_id)?;
    let tags = read_tags(conn, item_id)?;
    let child_notes = read_child_notes(conn, item_id)?;

    let title = fields.get("title").cloned().unwrap_or_default();
    if title.trim().is_empty() {
        return Ok(None);
    }

    let year = fields.get("date").and_then(|d| extract_year(d));
    let doi = take_field(&mut fields, "DOI");
    let isbn = take_field(&mut fields, "ISBN");
    let url = take_field(&mut fields, "url");
    let volume = take_field(&mut fields, "volume");
    let issue = take_field(&mut fields, "issue");
    let pages = take_field(&mut fields, "pages");
    let abstract_text = take_field(&mut fields, "abstractNote");
    let publisher = take_field(&mut fields, "publisher");
    let place = take_field(&mut fields, "place");
    let edition = take_field(&mut fields, "edition");

    // 容器题名：按条目类型取对应字段
    let container_title = match item_type.as_str() {
        "journalArticle" => take_field(&mut fields, "publicationTitle"),
        "conferencePaper" => take_field(&mut fields, "proceedingsTitle"),
        "bookSection" => take_field(&mut fields, "bookTitle"),
        "webpage" => take_field(&mut fields, "websiteTitle"),
        _ => None,
    };

    // 机构：按条目类型取对应字段
    let institution = match item_type.as_str() {
        "thesis" => take_field(&mut fields, "university"),
        "preprint" => take_field(&mut fields, "repository"),
        "report" => take_field(&mut fields, "institution"),
        _ => None,
    };

    Ok(Some(ZoteroItem {
        item_id,
        item_type,
        title,
        authors,
        editors,
        year,
        container_title,
        volume,
        issue,
        pages,
        doi,
        isbn,
        url,
        abstract_text,
        publisher,
        place,
        edition,
        institution,
        tags,
        child_notes,
    }))
}

/// 取出字段并 trim；空串视为缺失。
fn take_field(fields: &mut HashMap<String, String>, key: &str) -> Option<String> {
    fields
        .remove(key)
        .map(|value| value.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn read_fields(conn: &Connection, item_id: i64) -> Result<HashMap<String, String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT f.fieldName, idv.value
             FROM itemData id
             JOIN fields f ON f.fieldID = id.fieldID
             JOIN itemDataValues idv ON idv.valueID = id.valueID
             WHERE id.itemID = ?1",
        )
        .map_err(|e| e.to_string())?;

    let mut map = HashMap::new();
    let rows = stmt
        .query_map([item_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;

    for row in rows {
        let (key, value) = row.map_err(|e| e.to_string())?;
        map.insert(key, value);
    }
    Ok(map)
}

fn read_creators(
    conn: &Connection,
    item_id: i64,
) -> Result<(Option<String>, Option<String>), String> {
    let mut stmt = conn
        .prepare(
            "SELECT c.firstName, c.lastName, c.fieldMode, ct.creatorType
             FROM itemCreators ic
             JOIN creators c ON c.creatorID = ic.creatorID
             JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID
             WHERE ic.itemID = ?1
             ORDER BY ic.orderIndex",
        )
        .map_err(|e| e.to_string())?;

    let mut authors = Vec::new();
    let mut editors = Vec::new();

    let rows = stmt
        .query_map([item_id], |row| {
            Ok((
                row.get::<_, String>(0)?, // firstName
                row.get::<_, String>(1)?, // lastName
                row.get::<_, i64>(2)?,    // fieldMode
                row.get::<_, String>(3)?, // creatorType
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in rows {
        let (first, last, field_mode, creator_type) = row.map_err(|e| e.to_string())?;
        let name = format_creator(&first, &last, field_mode);
        match creator_type.as_str() {
            "author" => authors.push(name),
            "editor" => editors.push(name),
            _ => {}
        }
    }

    Ok((
        if authors.is_empty() {
            None
        } else {
            Some(authors.join("; "))
        },
        if editors.is_empty() {
            None
        } else {
            Some(editors.join("; "))
        },
    ))
}

fn read_tags(conn: &Connection, item_id: i64) -> Result<Vec<ZoteroTag>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.name FROM itemTags it JOIN tags t ON t.tagID = it.tagID WHERE it.itemID = ?1",
        )
        .map_err(|e| e.to_string())?;

    let tags = stmt
        .query_map([item_id], |row| {
            Ok(ZoteroTag {
                name: row.get(0)?,
                color: None,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(tags)
}

fn read_child_notes(conn: &Connection, item_id: i64) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare("SELECT note FROM itemNotes WHERE parentItemID = ?1")
        .map_err(|e| e.to_string())?;

    let notes = stmt
        .query_map([item_id], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(notes)
}

fn expand_collection_ids(
    conn: &Connection,
    collection_ids: &[i64],
    recursive: bool,
) -> Result<Vec<i64>, String> {
    let mut result: Vec<i64> = collection_ids.to_vec();
    if !recursive {
        return Ok(result);
    }

    let mut queue: Vec<i64> = collection_ids.to_vec();
    while let Some(parent) = queue.pop() {
        let mut stmt = conn
            .prepare("SELECT collectionID FROM collections WHERE parentCollectionID = ?1")
            .map_err(|e| e.to_string())?;
        let children = stmt
            .query_map([parent], |row| row.get::<_, i64>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        for child in children {
            if !result.contains(&child) {
                result.push(child);
                queue.push(child);
            }
        }
    }
    Ok(result)
}

fn collection_item_ids(conn: &Connection, collection_ids: &[i64]) -> Result<Vec<i64>, String> {
    if collection_ids.is_empty() {
        return Ok(vec![]);
    }

    let placeholders = collection_ids
        .iter()
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(",");
    let sql = format!(
        "SELECT DISTINCT itemID FROM collectionItems WHERE collectionID IN ({})",
        placeholders
    );

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let params: Vec<&dyn rusqlite::ToSql> = collection_ids
        .iter()
        .map(|id| id as &dyn rusqlite::ToSql)
        .collect();

    let ids = stmt
        .query_map(params.as_slice(), |row| row.get::<_, i64>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(ids)
}

fn format_creator(first: &str, last: &str, field_mode: i64) -> String {
    // fieldMode 1 = 单字段（机构名等），内容存于 lastName
    if field_mode == 1 {
        return last.trim().to_string();
    }

    let mut parts = Vec::new();
    if !last.trim().is_empty() {
        parts.push(last.trim().to_string());
    }
    if !first.trim().is_empty() {
        parts.push(first.trim().to_string());
    }
    parts.join(" ")
}

fn extract_year(date: &str) -> Option<i32> {
    let trimmed = date.trim();
    let bytes = trimmed.as_bytes();
    for i in 0..bytes.len().saturating_sub(3) {
        if bytes[i..i + 4].iter().all(|b| b.is_ascii_digit()) {
            if let Ok(year) = trimmed[i..i + 4].parse::<i32>() {
                return Some(year);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_zotero_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE libraries (libraryID INTEGER PRIMARY KEY, type TEXT);
            CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, libraryID INTEGER);
            CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
            CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
            CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
            CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
            CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INTEGER);
            CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, creatorTypeID INTEGER, orderIndex INTEGER);
            CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
            CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT, parentCollectionID INTEGER, libraryID INTEGER);
            CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
            CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
            CREATE TABLE itemTags (itemID INTEGER, tagID INTEGER);
            CREATE TABLE itemNotes (itemID INTEGER, parentItemID INTEGER, note TEXT, title TEXT);

            INSERT INTO libraries VALUES (1, 'user');
            INSERT INTO itemTypes VALUES
                (1, 'journalArticle'), (2, 'book'), (3, 'thesis'), (4, 'note'), (5, 'attachment');
            INSERT INTO creatorTypes VALUES (1, 'author'), (2, 'editor');
            INSERT INTO fields VALUES
                (1, 'title'), (2, 'abstractNote'), (3, 'date'), (4, 'DOI'), (5, 'publicationTitle'),
                (6, 'volume'), (7, 'issue'), (8, 'pages'), (9, 'publisher'), (10, 'place'),
                (11, 'edition'), (12, 'ISBN'), (13, 'url'), (14, 'university');

            INSERT INTO collections VALUES (1, 'Alpha', NULL, 1), (2, 'Beta', 1, 1);

            INSERT INTO items VALUES
                (1, 1, 1), (2, 2, 1), (3, 3, 1), (4, 4, 1), (5, 4, 1), (6, 5, 1);
            INSERT INTO collectionItems VALUES (1, 1), (1, 3), (1, 6), (2, 2);

            INSERT INTO itemDataValues VALUES
                (1, 'Brain-inspired computing'), (2, '2024'), (3, 'Proceedings of the IEEE'),
                (4, '112'), (5, '6'), (6, '639-659'), (7, '10.1109/test'), (8, 'An abstract'),
                (9, 'Principles of Neural Science'), (10, '2021'), (11, 'McGraw-Hill'),
                (12, 'New York'), (13, '6th'), (14, '978-1260461149'),
                (15, 'Thesis Title'), (16, '2020'), (17, 'Test University');

            INSERT INTO itemData VALUES
                (1, 1, 1), (1, 3, 2), (1, 5, 3), (1, 6, 4), (1, 7, 5), (1, 8, 6), (1, 4, 7), (1, 2, 8),
                (2, 1, 9), (2, 3, 10), (2, 9, 11), (2, 10, 12), (2, 11, 13), (2, 12, 14),
                (3, 1, 15), (3, 3, 16), (3, 14, 17);

            INSERT INTO creators VALUES
                (1, 'Guoqi', 'Li', 0), (2, 'Lei', 'Deng', 0), (3, 'One', 'Editor', 0),
                (4, 'Eric R.', 'Kandel', 0), (5, 'John', 'Smith', 0);
            INSERT INTO itemCreators VALUES
                (1, 1, 1, 0), (1, 2, 1, 1), (1, 3, 2, 0),
                (2, 4, 1, 0), (2, 5, 2, 0);

            INSERT INTO tags VALUES (1, 'AI');
            INSERT INTO itemTags VALUES (1, 1);

            INSERT INTO itemNotes VALUES
                (4, NULL, 'standalone content', 'Standalone Note'),
                (5, 1, 'child note content', '');
            "#,
        )
        .unwrap();
        conn
    }

    #[test]
    fn test_list_collections() {
        let conn = setup_zotero_db();
        let collections = list_collections(&conn).unwrap();
        assert_eq!(collections.len(), 2);
        let alpha = collections.iter().find(|c| c.name == "Alpha").unwrap();
        let beta = collections.iter().find(|c| c.name == "Beta").unwrap();
        assert_eq!(alpha.parent_id, None);
        assert_eq!(beta.parent_id, Some(alpha.id));
    }

    #[test]
    fn test_read_items_non_recursive() {
        let conn = setup_zotero_db();
        let items = read_items(&conn, &[1], false).unwrap();
        // collection1 只含 item1(journalArticle) 和 item3(thesis)，item6 是 attachment 被跳过
        let mut ids: Vec<i64> = items.iter().map(|i| i.item_id).collect();
        ids.sort();
        assert_eq!(ids, vec![1, 3]);
    }

    #[test]
    fn test_read_items_recursive() {
        let conn = setup_zotero_db();
        let items = read_items(&conn, &[1], true).unwrap();
        // 递归后含子集合 Beta 的 item2(book)
        let mut ids: Vec<i64> = items.iter().map(|i| i.item_id).collect();
        ids.sort();
        assert_eq!(ids, vec![1, 2, 3]);
    }

    #[test]
    fn test_parse_item_journal_article() {
        let conn = setup_zotero_db();
        let item = parse_item(&conn, 1).unwrap().unwrap();
        assert_eq!(item.item_type, "journalArticle");
        assert_eq!(item.title, "Brain-inspired computing");
        assert_eq!(item.authors.as_deref().unwrap(), "Li Guoqi; Deng Lei");
        assert_eq!(item.editors.as_deref().unwrap(), "Editor One");
        assert_eq!(item.year, Some(2024));
        assert_eq!(
            item.container_title.as_deref().unwrap(),
            "Proceedings of the IEEE"
        );
        assert_eq!(item.volume.as_deref().unwrap(), "112");
        assert_eq!(item.issue.as_deref().unwrap(), "6");
        assert_eq!(item.pages.as_deref().unwrap(), "639-659");
        assert_eq!(item.doi.as_deref().unwrap(), "10.1109/test");
        assert_eq!(item.abstract_text.as_deref().unwrap(), "An abstract");
        assert_eq!(item.tags.len(), 1);
        assert_eq!(item.tags[0].name, "AI");
        assert_eq!(item.child_notes.len(), 1);
        assert_eq!(item.child_notes[0], "child note content");
    }

    #[test]
    fn test_parse_item_book_fields() {
        let conn = setup_zotero_db();
        let item = parse_item(&conn, 2).unwrap().unwrap();
        assert_eq!(item.item_type, "book");
        assert_eq!(item.authors.as_deref().unwrap(), "Kandel Eric R.");
        assert_eq!(item.editors.as_deref().unwrap(), "Smith John");
        assert_eq!(item.publisher.as_deref().unwrap(), "McGraw-Hill");
        assert_eq!(item.place.as_deref().unwrap(), "New York");
        assert_eq!(item.edition.as_deref().unwrap(), "6th");
        assert_eq!(item.isbn.as_deref().unwrap(), "978-1260461149");
    }

    #[test]
    fn test_parse_item_thesis_institution() {
        let conn = setup_zotero_db();
        let item = parse_item(&conn, 3).unwrap().unwrap();
        assert_eq!(item.item_type, "thesis");
        assert_eq!(item.institution.as_deref().unwrap(), "Test University");
    }

    #[test]
    fn test_parse_item_excludes_attachment() {
        let conn = setup_zotero_db();
        assert!(parse_item(&conn, 6).unwrap().is_none());
    }

    #[test]
    fn test_read_standalone_notes() {
        let conn = setup_zotero_db();
        let titles = read_standalone_notes(&conn).unwrap();
        assert_eq!(titles, vec!["Standalone Note"]);
    }
}
