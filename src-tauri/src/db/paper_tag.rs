use rusqlite::{Connection, Result};

pub fn set_tags(conn: &Connection, paper_id: i64, tag_ids: &[i64]) -> Result<()> {
    conn.execute(
        "DELETE FROM paper_tags WHERE paper_id = ?1",
        [paper_id],
    )?;

    for tag_id in tag_ids {
        conn.execute(
            "INSERT INTO paper_tags (paper_id, tag_id) VALUES (?1, ?2)",
            [paper_id, *tag_id],
        )?;
    }

    Ok(())
}
