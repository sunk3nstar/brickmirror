use std::env;

#[derive(Debug, Clone, serde::Serialize)]
pub struct WindowControlsHint {
    pub hint: String,
}

const TILING_DESKTOPS: &[&str] = &[
    "niri", "sway", "i3", "hyprland", "river", "dwm", "bspwm", "awesome", "qtile", "xmonad",
];

#[tauri::command]
pub fn get_window_controls_hint() -> WindowControlsHint {
    // 允许通过环境变量强制指定，便于手动测试
    if let Some(force) = env::var("BRICKMIRROR_WINDOW_CONTROLS")
        .ok()
        .as_deref()
        .filter(|s| !s.is_empty())
    {
        return WindowControlsHint {
            hint: if force.eq_ignore_ascii_case("tiling") {
                "tiling".to_string()
            } else {
                "stacking".to_string()
            },
        };
    }

    // Windows / macOS 默认按堆叠式窗口管理器处理，显示完整按钮
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        return WindowControlsHint {
            hint: "stacking".to_string(),
        };
    }

    // Linux / BSD：根据桌面环境名称判断常见平铺 WM
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let desktop = env::var("XDG_CURRENT_DESKTOP")
            .ok()
            .unwrap_or_default()
            .to_lowercase();
        let session = env::var("XDG_SESSION_DESKTOP")
            .ok()
            .unwrap_or_default()
            .to_lowercase();
        let combined = format!("{};{}", desktop, session);

        let tiling = TILING_DESKTOPS.iter().any(|name| combined.contains(name));

        WindowControlsHint {
            hint: if tiling { "tiling" } else { "stacking" }.to_string(),
        }
    }
}
