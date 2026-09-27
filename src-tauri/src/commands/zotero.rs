use crate::models::zotero::ZoteroCollection;

/// 只读列出本地 Zotero 库的集合树，供收录中心的 Zotero 子面板勾选层级使用。
#[tauri::command]
pub fn zotero_list_collections(path: String) -> Result<Vec<ZoteroCollection>, String> {
    let conn = crate::import::zotero::open_readonly(&path)?;
    crate::import::zotero::list_collections(&conn)
}
