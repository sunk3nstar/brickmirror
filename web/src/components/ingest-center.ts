import Alpine from "alpinejs";
import { api, IngestSource, IngestStatus } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";
import { emit, strConfig } from "../utils";
import {
  hasPendingPreview,
  IngestPreviewSelection,
  pendingPreviewFor,
  withIngestPreview,
} from "./ingest-preview";

// ---------------------------------------------------------------------------
// 共享工具：收录中心、zotero 子面板与外层 app 三方共用，避免口径分叉
// ---------------------------------------------------------------------------

// app 的待确认条数口径复用这里实现（app.ts 从本模块导入）
export { actionableCount } from "./ingest-preview";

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
    path: strConfig(cfg, "path"),
    collectionIds: Array.isArray(cfg.collection_ids)
      ? cfg.collection_ids.filter((v): v is number => typeof v === "number")
      : [],
    recursive: typeof cfg.recursive === "boolean" ? cfg.recursive : true,
  };
}

// ---------------------------------------------------------------------------

interface IngestCenterState extends IngestPreviewSelection {
  // 源列表
  loading: boolean;
  sources: IngestSource[];
  selectedSourceId: number | null;
  // app 每次广播待确认列表时 +1，模板经 sourceHasPending 间接依赖它刷新小圆点
  pendingStamp: number;
  // 派生状态
  readonly selectedSource: IngestSource | null;
  readonly selectedKind: "sync" | "zotero" | null;
  // 生命周期与动作
  init(): void;
  open(): Promise<void>;
  close(): void;
  loadSources(): Promise<void>;
  selectSource(id: number): void;
  pull(): Promise<void>;
  // 模板别名：候选勾选（共享实现为 toggleCandidate / isCandidateSelected）
  toggle(externalId: string): void;
  isSelected(externalId: string): boolean;
  statusLabel(status: IngestStatus): string;
  statusClass(status: IngestStatus): string;
  sourceHasPending(id: number): boolean;
  zoteroInfo(source: IngestSource): ZoteroSourceInfo;
}

Alpine.data("ingestCenter", function(): AlpineData<IngestCenterState> {
  // 先存中间变量：若直接嵌进 asAlpine，返回位推断会把上下文类型灌进 withIngestPreview
  const state = withIngestPreview({
    loading: false,
    sources: [] as IngestSource[],
    selectedSourceId: null as number | null,
    pendingStamp: 0,

    get selectedSource(): IngestSource | null {
      return (
        this.sources.find(
          (s: IngestSource) => s.id === this.selectedSourceId
        ) ?? null
      );
    },

    get selectedKind(): "sync" | "zotero" | null {
      return this.selectedSource?.kind ?? null;
    },

    previewSourceId(): number | null {
      return this.selectedSource?.id ?? null;
    },

    init() {
      // 待确认数据在 ingest-preview 的模块级快照里，这里只订阅广播节拍
      window.addEventListener("brickmirror:ingest-pending", () => {
        this.pendingStamp++;
      });
      // 数据源 CRUD 后刷新左栏源列表
      window.addEventListener("brickmirror:load-sources", () => {
        void this.loadSources();
      });
      // app 打开模态时（重新）初始化
      window.addEventListener("brickmirror:ingest-opened", () => {
        void this.open();
      });
      // 主动索取一次：app 的监听器同步回广播，避免打开时序竞态
      emit("request-ingest-pending");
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
      emit("close-ingest");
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
        const pending = pendingPreviewFor(id);
        if (pending) this.applyPreview(pending);
      } else {
        // 通知已挂载的 zotero 子面板切到新源（同一实例连续切换 zotero 源时）
        emit("ingest-source-activated", zoteroSourceInfo(source));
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

    toggle(externalId: string): void {
      this.toggleCandidate(externalId);
    },

    isSelected(externalId: string): boolean {
      return this.isCandidateSelected(externalId);
    },

    statusLabel(status: IngestStatus): string {
      return ingestStatusLabel(status);
    },

    statusClass(status: IngestStatus): string {
      return ingestStatusClass(status);
    },

    sourceHasPending(id: number): boolean {
      // 模块级快照非响应式，碰一下节拍让模板在广播到达时重算
      void this.pendingStamp;
      return hasPendingPreview(id);
    },

    zoteroInfo(source: IngestSource): ZoteroSourceInfo {
      return zoteroSourceInfo(source);
    },
  });
  return asAlpine(state);
});
