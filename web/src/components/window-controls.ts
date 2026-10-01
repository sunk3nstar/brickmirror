import { getCurrentWindow } from "@tauri-apps/api/window";
import { asAlpine } from "../stores/list-store";
import type { WindowControlsHint } from "../api";

export interface WindowControlsState {
  windowControlsHint: WindowControlsHint;
  isMaximized: boolean;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;
}

export function windowControlsState() {
  return asAlpine({
    windowControlsHint: "stacking" as WindowControlsHint,
    isMaximized: false,

    async minimizeWindow() {
      try {
        await getCurrentWindow().minimize();
      } catch {
        // 浏览器等非 Tauri 运行时下窗口 API 不可用
      }
    },

    async toggleMaximizeWindow() {
      try {
        await getCurrentWindow().toggleMaximize();
        this.isMaximized = await getCurrentWindow().isMaximized();
      } catch {
        // 浏览器等非 Tauri 运行时下窗口 API 不可用
      }
    },

    async closeWindow() {
      try {
        await getCurrentWindow().close();
      } catch {
        // 浏览器等非 Tauri 运行时下窗口 API 不可用
      }
    },
  });
}
