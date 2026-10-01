import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "./stores/list-store";

// 事件名统一带 brickmirror: 前缀，调用方只传短名
export function emit<T = unknown>(name: string, detail?: T): void {
  window.dispatchEvent(new CustomEvent("brickmirror:" + name, { detail }));
}

export interface DataChangedOptions {
  tags?: boolean;
  lenses?: boolean;
}

// 数据变更后的固定组合：文献列表必刷，标签/透镜按 flags 刷
export function emitDataChanged(opts: DataChangedOptions = {}): void {
  const { tags = true, lenses = true } = opts;
  if (tags) emit("load-tags");
  if (lenses) emit("load-lenses");
  emit("refresh-list");
}

// 后端存 RFC 3339；无法解析时原样返回
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

// SQLite 库文件选择；用户取消返回 null；对话框异常 toast 提示后返回 null
export async function pickZoteroDb(): Promise<string | null> {
  try {
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "SQLite", extensions: ["sqlite"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch (e) {
    toast("选择文件失败：" + e, "error");
    return null;
  }
}

// 圆形镜片上的首字符（CJK 取首字，拉丁取首字母大写）
export function lensInitial(name: string): string {
  const first = Array.from(name.trim())[0] ?? "?";
  return first.toUpperCase();
}

// 数据源 config 等未知形状 JSON 的字符串字段安全读取
export function strConfig(cfg: unknown, key: string, fallback = ""): string {
  if (cfg !== null && typeof cfg === "object") {
    const value = (cfg as Record<string, unknown>)[key];
    if (typeof value === "string") return value;
  }
  return fallback;
}

export const DEFAULT_TAG_COLOR = "#3b82f6";
export const UNSAVED_NOTE_CONFIRM = "放弃未保存的笔记？";
export const CLICK_DELAY_MS = 250;

export interface ClickScheduler {
  /** 单击入口：双击会先触发两次 click，首次挂起 single，窗口期内的第二次 click 取消它 */
  onClick(single: () => void): void;
  /** 双击入口：取消挂起的 single，然后执行 double */
  onDoubleClick(double: () => void): void;
  /** 离开视图/组件销毁时取消挂起的 single */
  cancel(): void;
}

export function createClickScheduler(opts: {
  delayMs?: number;
} = {}): ClickScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: (() => void) | null = null;
  const delay = opts.delayMs ?? CLICK_DELAY_MS;

  function clearPending() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pending = null;
  }

  return {
    onClick(single) {
      if (timer !== null) {
        clearPending();
        return;
      }
      pending = single;
      timer = setTimeout(() => {
        timer = null;
        const run = pending;
        pending = null;
        run?.();
      }, delay);
    },
    onDoubleClick(double) {
      clearPending();
      double();
    },
    cancel() {
      clearPending();
    },
  };
}
