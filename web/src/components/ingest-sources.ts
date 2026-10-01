import { api } from "../api";
import type { IngestSource } from "../api";
import { asAlpine } from "../stores/list-store";
import { emit, formatDateTime, pickZoteroDb, strConfig } from "../utils";

// 「设置 → 数据源」新建/编辑表单的草稿（kind 决定哪些字段生效）
export interface SourceDraft {
  id: number | null;
  name: string;
  kind: "sync" | "zotero";
  baseUrl: string;
  token: string;
  path: string;
  enabled: boolean;
}

export interface IngestSourcesState {
  ingestSources: IngestSource[];
  loadingSources: boolean;
  sourceDraft: SourceDraft;
  sourceDraftOpen: boolean;
  savingSource: boolean;
  loadIngestSources(): Promise<void>;
  newSourceDraft(): void;
  editSourceDraft(source: IngestSource): void;
  saveSource(): Promise<void>;
  removeSource(source: IngestSource): Promise<void>;
  chooseSourceZoteroDb(): Promise<void>;
  sourceSummary(source: IngestSource): string;
  formatTime(iso: string | null): string;
  // 宿主组件（app.ts）提供的成员
  toast(message: string, type?: "info" | "error"): void;
}

function emptyDraft(): SourceDraft {
  return {
    id: null,
    name: "",
    kind: "sync",
    baseUrl: "",
    token: "",
    path: "",
    enabled: true,
  };
}

export function ingestSourcesState() {
  return asAlpine({
    ingestSources: [] as IngestSource[],
    loadingSources: false,
    sourceDraft: emptyDraft(),
    sourceDraftOpen: false,
    savingSource: false,

    async loadIngestSources() {
      this.loadingSources = true;
      try {
        this.ingestSources = await api.ingestListSources();
      } catch {
        // 非 Tauri 运行时 / 数据库未就绪时静默，不阻断启动与设置页
        this.ingestSources = [];
      } finally {
        this.loadingSources = false;
      }
    },

    newSourceDraft() {
      this.sourceDraft = emptyDraft();
      this.sourceDraftOpen = true;
    },

    editSourceDraft(source: IngestSource) {
      const cfg = source.config ?? {};
      this.sourceDraft = {
        id: source.id,
        name: source.name,
        kind: source.kind,
        baseUrl: strConfig(cfg, "base_url"),
        token: strConfig(cfg, "token"),
        path: strConfig(cfg, "path"),
        enabled: source.enabled,
      };
      this.sourceDraftOpen = true;
    },

    async saveSource() {
      const draft = this.sourceDraft;
      if (!draft.name.trim()) {
        this.toast("请填写数据源名称", "error");
        return;
      }
      if (draft.kind === "sync" && !draft.baseUrl.trim()) {
        this.toast("请填写服务地址", "error");
        return;
      }
      if (draft.kind === "zotero" && !draft.path.trim()) {
        this.toast("请选择 Zotero 数据库文件", "error");
        return;
      }
      const config: Record<string, unknown> =
        draft.kind === "sync"
          ? {
              base_url: draft.baseUrl.trim(),
              ...(draft.token.trim() ? { token: draft.token.trim() } : {}),
            }
          : { path: draft.path.trim() };

      this.savingSource = true;
      try {
        await api.ingestSaveSource({
          id: draft.id,
          name: draft.name.trim(),
          kind: draft.kind,
          config,
          enabled: draft.enabled,
        });
        this.toast("已保存数据源");
        this.sourceDraftOpen = false;
        // 派发后由 app 自身与收录中心各自的监听器刷新源列表
        emit("load-sources");
      } catch (e) {
        this.toast("保存数据源失败：" + e, "error");
      } finally {
        this.savingSource = false;
      }
    },

    async removeSource(source: IngestSource) {
      if (
        !confirm(
          `确定删除数据源「${source.name}」？已入库的文献不受影响。`
        )
      ) {
        return;
      }
      try {
        await api.ingestRemoveSource(source.id);
        this.toast("已删除数据源");
        if (this.sourceDraft.id === source.id) {
          this.sourceDraftOpen = false;
        }
        emit("load-sources");
      } catch (e) {
        this.toast("删除数据源失败：" + e, "error");
      }
    },

    async chooseSourceZoteroDb() {
      const selected = await pickZoteroDb();
      if (selected) {
        this.sourceDraft.path = selected;
      }
    },

    // 源配置摘要（设置页只读展示）：HTTP 取 base_url，Zotero 取库文件路径
    sourceSummary(source: IngestSource): string {
      const cfg = source.config ?? {};
      if (source.kind === "sync") {
        return strConfig(cfg, "base_url") || "（未配置服务地址）";
      }
      return strConfig(cfg, "path") || "（未配置数据库路径）";
    },

    // 模板入口（index.html x-text 直接调用）：null 显示「未知」，其余委托共享格式化
    formatTime(iso: string | null): string {
      return iso ? formatDateTime(iso) : "未知";
    },
  });
}
