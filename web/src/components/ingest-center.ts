import Alpine from "alpinejs";
import {
  api,
  IngestCandidate,
  IngestCommitResult,
  IngestPreview,
  IngestSource,
  IngestStatus,
} from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";

// ---------------------------------------------------------------------------
// 共享工具：收录中心、zotero 子面板与外层 app 三方共用，避免口径分叉
// ---------------------------------------------------------------------------

/** 待确认条数口径：所有候选里「非疑似重复」的数量（与默认勾选一致） */
export function actionableCount(previews: IngestPreview[]): number {
  return previews.reduce(
    (sum, p) =>
      sum + p.candidates.filter((c) => c.status !== "duplicate").length,
    0
  );
}

/** 候选状态的中文标签 */
export function ingestStatusLabel(status: IngestStatus): string {
  switch (status) {
    case "new":
      return "新建";
    case "fill":
      return "填充";
    case "duplicate":
      return "疑似重复";
  }
}

/** 候选状态徽章配色（只用语义 token） */
export function ingestStatusClass(status: IngestStatus): string {
  switch (status) {
    case "new":
      return "border-accent/30 bg-accent/10 text-accent";
    case "fill":
      return "border-success/30 bg-success/10 text-success";
    case "duplicate":
      return "border-warning/30 bg-warning/10 text-warning";
  }
}

/** Zotero 子面板的初始化参数（由源配置解出，也用于激活事件） */
export interface ZoteroSourceInfo {
  sourceId: number;
  path: string;
  collectionIds: number[];
  recursive: boolean;
}

/** 从源配置解出 Zotero 通道参数；缺字段时回退到「无路径 / 全部集合 / 包含子集合」 */
export function zoteroSourceInfo(source: IngestSource): ZoteroSourceInfo {
  const cfg = source.config ?? {};
  return {
    sourceId: source.id,
    path: typeof cfg.path === "string" ? cfg.path : "",
    collectionIds: Array.isArray(cfg.collection_ids)
      ? (cfg.collection_ids.filter((v) => typeof v === "number") as number[])
      : [],
    recursive: typeof cfg.recursive === "boolean" ? cfg.recursive : true,
  };
}

// ---------------------------------------------------------------------------

interface IngestCenterState {
  // 源列表
  loading: boolean;
  sources: IngestSource[];
  selectedSourceId: number | null;
  // 当前预览（仅 sync 源在此渲染；zotero 源由子面板自行渲染）
  preview: IngestPreview | null;
  selected: string[];
  pulling: boolean;
  committing: boolean;
  result: IngestCommitResult | null;
  showRejected: boolean;
  showStandaloneNotes: boolean;
  // app 启动后台拉取的广播结果（用于源列表小圆点与默认选中）
  pendingPreviews: IngestPreview[];
  // 派生状态
  selectedSource: IngestSource | null;
  selectedKind: "sync" | "zotero" | null;
  newCount: number;
  fillCount: number;
  duplicateCount: number;
  rejectedCount: number;
  selectedCount: number;
  previewActionableCount: number;
  // 生命周期与动作
  init(): void;
  open(): Promise<void>;
  close(): void;
  loadSources(): Promise<void>;
  selectSource(id: number): void;
  pull(): Promise<void>;
  applyPreview(preview: IngestPreview): void;
  toggle(externalId: string): void;
  isSelected(externalId: string): boolean;
  countBy(status: IngestStatus): number;
  statusLabel(status: IngestStatus): string;
  statusClass(status: IngestStatus): string;
  sourceHasPending(id: number): boolean;
  zoteroInfo(source: IngestSource): ZoteroSourceInfo;
  commit(): Promise<void>;
  commitAll(): Promise<void>;
  doCommit(sourceId: number, selection: string[]): Promise<void>;
}

Alpine.data("ingestCenter", function(): AlpineData<IngestCenterState> {
  return asAlpine({
    loading: false,
    sources: [] as IngestSource[],
    selectedSourceId: null as number | null,
    preview: null as IngestPreview | null,
    selected: [] as string[],
    pulling: false,
    committing: false,
    result: null as IngestCommitResult | null,
    showRejected: false,
    showStandaloneNotes: false,
    pendingPreviews: [] as IngestPreview[],

    get selectedSource(): IngestSource | null {
      return (
        this.sources.find((s: IngestSource) => s.id === this.selectedSourceId) ??
        null
      );
    },

    get selectedKind(): "sync" | "zotero" | null {
      return this.selectedSource?.kind ?? null;
    },

    get selectedCount(): number {
      return this.selected.length;
    },

    get previewActionableCount(): number {
      return (
        this.preview?.candidates.filter(
          (c: IngestCandidate) => c.status !== "duplicate"
        ).length ?? 0
      );
    },

    get newCount(): number {
      return this.countBy("new");
    },

    get fillCount(): number {
      return this.countBy("fill");
    },

    get duplicateCount(): number {
      return this.countBy("duplicate");
    },

    get rejectedCount(): number {
      return this.preview?.rejected.length ?? 0;
    },

    init() {
      // app 广播的待确认预览（启动后台拉取 / 提交后重算都会走这里）
      window.addEventListener("brickmirror:ingest-pending", (e: Event) => {
        this.pendingPreviews = (e as CustomEvent).detail as IngestPreview[];
      });
      // 数据源 CRUD 后刷新左栏源列表
      window.addEventListener("brickmirror:load-sources", () => {
        void this.loadSources();
      });
      // app 打开模态时（重新）初始化
      window.addEventListener("brickmirror:ingest-opened", () => {
        void this.open();
      });
      // zotero 子面板拉取完成：登记为待确认预览，供左栏小圆点与重新打开时的默认选中
      window.addEventListener("brickmirror:ingest-preview", (e: Event) => {
        const preview = (e as CustomEvent).detail as IngestPreview;
        const idx = this.pendingPreviews.findIndex(
          (p: IngestPreview) => p.source_id === preview.source_id
        );
        if (idx >= 0) {
          this.pendingPreviews.splice(idx, 1, preview);
        } else {
          this.pendingPreviews.push(preview);
        }
      });
      // 主动索取一次：app 的监听器同步回广播，避免打开时序竞态
      window.dispatchEvent(
        new CustomEvent("brickmirror:request-ingest-pending")
      );
    },

    async open() {
      this.selectedSourceId = null;
      this.preview = null;
      this.selected = [];
      this.result = null;
      this.showRejected = false;
      this.showStandaloneNotes = false;
      await this.loadSources();
      // 默认选中第一个已有待确认预览的源（启动后台拉取的结果直接可见）
      const withPending = this.sources.find((s: IngestSource) =>
        this.sourceHasPending(s.id)
      );
      if (withPending) this.selectSource(withPending.id);
    },

    close() {
      // 模态显隐由 app 的 ingestOpen 控制，这里走事件让 app 关
      window.dispatchEvent(new CustomEvent("brickmirror:close-ingest"));
    },

    async loadSources() {
      this.loading = true;
      try {
        this.sources = await api.ingestListSources();
        // 当前选中的源已被删除：清空右栏
        if (
          this.selectedSourceId !== null &&
          !this.sources.some(
            (s: IngestSource) => s.id === this.selectedSourceId
          )
        ) {
          this.selectedSourceId = null;
          this.preview = null;
          this.selected = [];
        }
      } catch (e) {
        toast("加载数据源失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    selectSource(id: number) {
      if (this.selectedSourceId === id) return;
      this.selectedSourceId = id;
      this.preview = null;
      this.selected = [];
      this.result = null;
      this.showRejected = false;
      this.showStandaloneNotes = false;
      const source = this.selectedSource;
      if (!source) return;
      // 已有启动后台拉取的预览且是 sync 源：直接展示，省一次拉取
      if (source.kind === "sync") {
        const pending = this.pendingPreviews.find(
          (p: IngestPreview) => p.source_id === id
        );
        if (pending) this.applyPreview(pending);
      } else {
        // 通知已挂载的 zotero 子面板切到新源（同一实例连续切换 zotero 源时）
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-source-activated", {
            detail: zoteroSourceInfo(source),
          })
        );
      }
    },

    async pull() {
      const source = this.selectedSource;
      if (!source) return;
      if (source.kind === "zotero") {
        toast("Zotero 源请在下方选择集合后点「拉取预览」", "error");
        return;
      }
      this.pulling = true;
      try {
        const preview = await api.ingestPull(source.id, {
          lensId: activeLensId(),
        });
        this.applyPreview(preview);
        if (preview.candidates.length === 0 && preview.rejected.length === 0) {
          toast("没有新条目");
        }
      } catch (e) {
        toast("拉取失败：" + e, "error");
      } finally {
        this.pulling = false;
      }
    },

    // 接受一份预览：默认勾选全部非「疑似重复」候选，并登记为待确认（同步角标）
    applyPreview(preview: IngestPreview) {
      this.preview = preview;
      this.result = null;
      this.showRejected = false;
      this.showStandaloneNotes = false;
      this.selected = preview.candidates
        .filter((c: IngestCandidate) => c.status !== "duplicate")
        .map((c: IngestCandidate) => c.external_id);
      window.dispatchEvent(
        new CustomEvent("brickmirror:ingest-preview", { detail: preview })
      );
    },

    toggle(externalId: string) {
      const idx = this.selected.indexOf(externalId);
      if (idx >= 0) {
        this.selected.splice(idx, 1);
      } else {
        this.selected.push(externalId);
      }
    },

    isSelected(externalId: string): boolean {
      return this.selected.includes(externalId);
    },

    countBy(status: IngestStatus): number {
      return (
        this.preview?.candidates.filter(
          (c: IngestCandidate) => c.status === status
        ).length ?? 0
      );
    },

    statusLabel(status: IngestStatus): string {
      return ingestStatusLabel(status);
    },

    statusClass(status: IngestStatus): string {
      return ingestStatusClass(status);
    },

    sourceHasPending(id: number): boolean {
      return this.pendingPreviews.some(
        (p: IngestPreview) => p.source_id === id && p.candidates.length > 0
      );
    },

    zoteroInfo(source: IngestSource): ZoteroSourceInfo {
      return zoteroSourceInfo(source);
    },

    async commit() {
      const source = this.selectedSource;
      if (!source || !this.preview) return;
      if (this.selected.length === 0) {
        toast("请至少勾选一条", "error");
        return;
      }
      await this.doCommit(source.id, [...this.selected]);
    },

    async commitAll() {
      const source = this.selectedSource;
      if (!source || !this.preview) return;
      const all = this.preview.candidates
        .filter((c: IngestCandidate) => c.status !== "duplicate")
        .map((c: IngestCandidate) => c.external_id);
      if (all.length === 0) {
        toast("没有可提交的条目", "error");
        return;
      }
      await this.doCommit(source.id, all);
    },

    async doCommit(sourceId: number, selection: string[]) {
      this.committing = true;
      try {
        const result = await api.ingestCommit(sourceId, selection);
        this.result = result;
        // 提交后不重新拉取：后端已在入库时推进游标
        this.preview = null;
        this.selected = [];
        toast(`已入库：新增 ${result.inserted}，填充 ${result.filled}`);
        window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
        window.dispatchEvent(new CustomEvent("brickmirror:load-lenses"));
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
        // 移除本源的待确认预览并通知 app 更新角标
        this.pendingPreviews = this.pendingPreviews.filter(
          (p: IngestPreview) => p.source_id !== sourceId
        );
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-pending-changed", {
            detail: actionableCount(this.pendingPreviews),
          })
        );
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-committed", { detail: sourceId })
        );
      } catch (e) {
        toast("提交失败：" + e, "error");
      } finally {
        this.committing = false;
      }
    },
  });
});
