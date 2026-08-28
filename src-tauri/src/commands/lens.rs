use crate::db;
use crate::models::lens::{CreateLens, Lens, UpdateLens};

const MAX_NAME_LEN: usize = 16;

#[tauri::command]
pub fn list_lenses() -> Result<Vec<Lens>, String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::lens::list_all(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_lens(name: String, color: String) -> Result<Lens, String> {
    let name = validate_lens_name(&name)?;
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    let payload = CreateLens {
        name,
        color: color.trim().to_string(),
    };
    db::lens::create(&conn, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_lens(id: i64, name: String, color: String) -> Result<Lens, String> {
    let name = validate_lens_name(&name)?;
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    let payload = UpdateLens {
        name,
        color: color.trim().to_string(),
    };
    db::lens::update(&conn, id, &payload).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_lens(id: i64) -> Result<(), String> {
    let pool = db::pool().map_err(|e| e.to_string())?;
    let conn = pool.get().map_err(|e| e.to_string())?;
    db::lens::delete(&conn, id).map_err(|e| e.to_string())
}

/// 校验并返回去空白后的名称；唯一性由数据库 UNIQUE 约束保证（与 tag 一致）。
fn validate_lens_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Lens name cannot be empty".to_string());
    }
    if trimmed.chars().count() > MAX_NAME_LEN {
        return Err(format!("Lens name cannot exceed {} characters", MAX_NAME_LEN));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_name_empty() {
        assert!(validate_lens_name("").is_err());
        assert!(validate_lens_name("   ").is_err());
    }

    #[test]
    fn test_validate_name_too_long() {
        // 17 个字符（按 chars 计，非字节数）
        let long = "abcdefghijklmnopq";
        assert_eq!(long.chars().count(), 17);
        assert!(validate_lens_name(long).is_err());

        // 多字节字符同样按字符数计
        let long_cjk = "这是一个超过十六个字符长度的透镜名";
        assert!(long_cjk.chars().count() > 16);
        assert!(validate_lens_name(long_cjk).is_err());
    }

    #[test]
    fn test_validate_name_ok() {
        assert_eq!(validate_lens_name("  cv  ").unwrap(), "cv");
        let exact = "abcdefghijklmnop";
        assert_eq!(exact.chars().count(), 16);
        assert_eq!(validate_lens_name(exact).unwrap(), exact);
    }
}
