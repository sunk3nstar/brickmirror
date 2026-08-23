use std::fs;
use std::path::PathBuf;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// 引导配置文件名，固定位于默认应用数据目录（app_local_data_dir），
/// 不随数据目录迁移，否则更换目录后将无法定位配置。
pub const CONFIG_FILE_NAME: &str = "settings.json";

/// 存储配置。`data_dir` 为 None 时使用默认应用数据目录。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct StorageConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_dir: Option<String>,
}

impl StorageConfig {
    /// 解析配置文本；内容缺失或损坏时回退默认值。
    pub fn parse_config(text: &str) -> StorageConfig {
        serde_json::from_str(text).unwrap_or_default()
    }

    pub fn load(app_handle: &AppHandle) -> StorageConfig {
        let Ok(path) = config_path(app_handle) else {
            return StorageConfig::default();
        };
        match fs::read_to_string(&path) {
            Ok(text) => Self::parse_config(&text),
            // 文件不存在或不可读均按默认配置处理
            Err(_) => StorageConfig::default(),
        }
    }

    pub fn save(&self, app_handle: &AppHandle) -> Result<()> {
        let path = config_path(app_handle)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .with_context(|| format!("Failed to create config dir: {:?}", parent))?;
        }
        let text =
            serde_json::to_string_pretty(self).context("Failed to serialize storage config")?;
        fs::write(&path, text).with_context(|| format!("Failed to write config: {:?}", path))
    }
}

pub fn config_path(app_handle: &AppHandle) -> Result<PathBuf> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .context("Failed to get app local data dir")?
        .join(CONFIG_FILE_NAME))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_roundtrip() {
        let cfg = StorageConfig {
            data_dir: Some("/tmp/brickmirror-data".into()),
        };
        let text = serde_json::to_string(&cfg).unwrap();
        assert_eq!(StorageConfig::parse_config(&text), cfg);
    }

    #[test]
    fn default_on_empty_object() {
        assert_eq!(
            StorageConfig::parse_config("{}"),
            StorageConfig::default()
        );
    }

    #[test]
    fn default_on_corrupted_json() {
        assert_eq!(
            StorageConfig::parse_config("{not valid json"),
            StorageConfig::default()
        );
    }

    #[test]
    fn default_on_wrong_field_type() {
        assert_eq!(
            StorageConfig::parse_config(r#"{"data_dir": 42}"#),
            StorageConfig::default()
        );
    }

    #[test]
    fn none_is_omitted_when_serialized() {
        let text = serde_json::to_string(&StorageConfig::default()).unwrap();
        assert_eq!(text, "{}");
    }
}
