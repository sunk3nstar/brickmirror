import Alpine from "alpinejs";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, IngestPreview, IngestSource, Lens, StorageInfo, Tag } from "../api";
import { activeLensId, asAlpine, listStore } from "../stores/list-store";
import { actionableCount } from "./ingest-center";
import { defaultThemeId, themes } from "../themes";
import type { ThemeDef } from "../themes";

interface SettingsTab {
  id: string;
  name: string;
  icon: string;
}

// 「设置 → 数据源」新建/编辑表单的草稿（kind 决定哪些字段生效）
interface SourceDraft {
  id: number | null;
  name: string;
  kind: "sync" | "zotero";
  baseUrl: string;
  token: string;
  path: string;
  enabled: boolean;
}

interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  lensManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
  ingestOpen: boolean;
  settingsOpen: boolean;
  settingsTab: string;
  settingsTabs: SettingsTab[];
  editingId: number | null;
  selectedPaperId: number | null;
  activeLensId: number | null;
  lenses: Lens[];
  activeLens: Lens | null;
  activeLensName: string;
  activeLensColor: string | null;
  refocusing: boolean;
  sidebarLeftOpen: boolean;
  sidebarRightOpen: boolean;
  sidebarRightWidth: number;
  rightResizing: boolean;
  noteEditing: boolean;
  noteDirty: boolean;
  mainView: "list" | "graph";
  windowControlsHint: "tiling" | "stacking";
  isMaximized: boolean;
  appVersion: string;
  allTags: Tag[];
  isDark: boolean;
  themeId: string;
  themes: ThemeDef[];
  storageInfo: StorageInfo | null;
  migrateOnSwitch: boolean;
  storageWarning: string | null;
  storageWarningOpen: boolean;
  // 收录：源列表 + 启动后台拉取产生的待确认预览 + 底栏角标
  ingestSources: IngestSource[];
  pendingPreviews: IngestPreview[];
  ingestPendingCount: number;
  loadingSources: boolean;
  sourceDraft: SourceDraft;
  sourceDraftOpen: boolean;
  savingSource: boolean;
  initApp(): void;
  loadTags(): Promise<void>;
  loadLenses(): Promise<void>;
  setActiveLens(id: number | null): void;
  triggerRefocus(): void;
  openLensManager(): void;
  closeLensManager(): void;
  openCreate(): void;
  editPaper(id: number): void;
  closeModal(): void;
  closeAllModals(): void;
  openTagManager(): void;
  closeTagManager(): void;
  openExport(): void;
  closeExport(): void;
  openImport(): void;
  closeImport(): void;
  openIngest(): void;
  closeIngest(): void;
  loadIngestSources(): Promise<void>;
  broadcastPendingPreviews(): void;
  ingestPendingChanged(count: number): void;
  newSourceDraft(): void;
  editSourceDraft(source: IngestSource): void;
  saveSource(): Promise<void>;
  removeSource(source: IngestSource): Promise<void>;
  chooseSourceZoteroDb(): Promise<void>;
  sourceSummary(source: IngestSource): string;
  formatTime(iso: string | null): string;
  openSettings(): void;
  closeSettings(): void;
  focusSearch(): void;
  selectPaper(id: number): void;
  toggleMainView(): void;
  toggleSidebarLeft(): void;
  toggleSidebarRight(): void;
  startRightResize(e: PointerEvent): void;
  handleEscape(): void;
  handleSaveShortcut(): void;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  loadTheme(): void;
  toggleTheme(): void;
  setTheme(id: string): void;
  applyTheme(): void;
  loadStorageInfo(): Promise<void>;
  pickDataDir(): Promise<void>;
  resetDataDir(): Promise<void>;
  openDataDir(): Promise<void>;
  dismissStorageWarning(): void;
  goStorageSettings(): void;
  toast(message: string, type?: "info" | "error"): void;
}

Alpine.data("app", function(): AlpineData<AppState> {
  return asAlpine({
    modalOpen: false,
    tagManagerOpen: false,
    lensManagerOpen: false,
    exportOpen: false,
    importOpen: false,
    ingestOpen: false,
    settingsOpen: false,
    settingsTab: "appearance",
    settingsTabs: [
      {
        id: "appearance",
        name: "外观",
        icon: "M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z",
      },
      {
        id: "sources",
        name: "数据源",
        icon: "M12 9.75v6.75m0 0l-3-3m3 3l3-3m-8.25 6a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z",
      },
      {
        id: "storage",
        name: "存储",
        icon: "M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 5.625c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125",
      },
      {
        id: "about",
        name: "关于",
        icon: "M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z",
      }
    ],
    editingId: null,
    selectedPaperId: null as number | null,
    // 透镜：null = 全景（不过滤）；启动时从 localStorage 恢复，loadLenses 校验是否仍存在
    activeLensId: activeLensId(),
    lenses: [] as Lens[],
    refocusing: false,
    sidebarLeftOpen: true,
    sidebarRightOpen: true,
    sidebarRightWidth: 320,
    rightResizing: false,
    noteEditing: false,
    noteDirty: false,
    mainView: "list" as "list" | "graph",
    windowControlsHint: "stacking" as "tiling" | "stacking",
    isMaximized: false,
    appVersion: "",
    allTags: [] as Tag[],
    isDark: false,
    themeId: defaultThemeId,
    themes,
    storageInfo: null,
    migrateOnSwitch: true,
    storageWarning: null as string | null,
    storageWarningOpen: false,
    ingestSources: [] as IngestSource[],
    pendingPreviews: [] as IngestPreview[],
    ingestPendingCount: 0,
    loadingSources: false,
    sourceDraft: {
      id: null,
      name: "",
      kind: "sync" as "sync" | "zotero",
      baseUrl: "",
      token: "",
      path: "",
      enabled: true,
    },
    sourceDraftOpen: false,
    savingSource: false,

    get activeLens(): Lens | null {
      return (
        this.lenses.find((l: Lens) => l.id === this.activeLensId) ?? null
      );
    },

    get activeLensName(): string {
      return this.activeLens?.name ?? "全景";
    },

    get activeLensColor(): string | null {
      return this.activeLens?.color ?? null;
    },

    async initApp() {
      this.loadTheme();
      this.loadTags();
      try {
        this.windowControlsHint = await api.getWindowControlsHint();
        this.isMaximized = await getCurrentWindow().isMaximized();
        this.appVersion = await api.getAppVersion();
        // 启动降级警告：自定义数据目录不可用已回退默认时强弹提示
        const warning = await api.getStorageWarning();
        if (warning) {
          this.storageWarning = warning;
          this.storageWarningOpen = true;
        }
      } catch {
        // 在浏览器环境或非 Tauri 运行时静默回退
        this.windowControlsHint = "stacking";
        this.isMaximized = false;
        this.appVersion = "开发模式";
      }
      this.sidebarLeftOpen =
        localStorage.getItem("brickmirror-sidebar-left") !== "false";
      this.sidebarRightOpen =
        localStorage.getItem("brickmirror-sidebar-right") !== "false";
      const savedRightWidth = parseInt(
        localStorage.getItem("brickmirror-sidebar-right-width") ?? "",
        10
      );
      if (!Number.isNaN(savedRightWidth) && savedRightWidth >= 100) {
        this.sidebarRightWidth = savedRightWidth;
      }

      this.$watch(() => listStore().keyword, () => listStore().load());
      this.$watch(() => listStore().sortBy, () => listStore().load());
      this.$watch(
        () => listStore().sortOrder,
        () => listStore().load()
      );
      this.$watch(
        () => listStore().selectedTags,
        () => listStore().load()
      );
      this.$watch(
        () => listStore().tagMode,
        () => listStore().load()
      );
      this.$watch(
        () => listStore().readStatus,
        () => listStore().load()
      );

      // 透镜列表需在首次列表加载前就绪：校验持久化的 activeLensId 是否仍存在
      await this.loadLenses();
      listStore().load();

      // 数据源列表（设置页展示用）与启动后台拉取：均不阻塞首屏
      void this.loadIngestSources();
      // 后端对 HTTP 源有 1h 节流；失败静默，只在底栏留下待确认角标
      void api
        .ingestAutoPull(this.activeLensId)
        .then((previews: IngestPreview[]) => {
          this.pendingPreviews = previews;
          this.ingestPendingCount = actionableCount(previews);
          this.broadcastPendingPreviews();
        })
        .catch(() => {
          // 后台拉取失败不打扰用户
        });

      window.addEventListener("brickmirror:load-lenses", () =>
        this.loadLenses()
      );
      // 透镜切换：刷新文献列表与标签（loadTags 会顺带清理失效的已选标签）
      window.addEventListener("brickmirror:lens-changed", () => {
        void this.loadTags();
        window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
        void listStore().refresh();
      });
      window.addEventListener("brickmirror:open-lens-manager", () =>
        this.openLensManager()
      );

      window.addEventListener("brickmirror:edit-paper", (e: Event) => {
        this.editPaper((e as CustomEvent).detail as number);
      });
      window.addEventListener("brickmirror:open-create", () => this.openCreate());
      window.addEventListener("brickmirror:open-tag-manager", () =>
        this.openTagManager()
      );
      window.addEventListener("brickmirror:paper-saved", () => {
        this.closeModal();
        // 刷新后同步右栏笔记面板头部（标题/作者/年份/摘要可能已变更）；
        // 笔记编辑态下不打扰，避免销毁未保存的编辑器
        void listStore()
          .refresh()
          .then(() => {
            if (this.selectedPaperId && !this.noteEditing) {
              window.dispatchEvent(
                new CustomEvent("brickmirror:paper-selected", {
                  detail: this.selectedPaperId,
                })
              );
            }
          });
      });
      window.addEventListener("brickmirror:refresh-list", () =>
        listStore().refresh()
      );
      window.addEventListener("brickmirror:load-tags", () => this.loadTags());
      window.addEventListener("brickmirror:select-paper", (e: Event) => {
        this.selectPaper((e as CustomEvent).detail as number);
      });
      // 图谱节点双击：打开元数据编辑弹窗（与列表视图的双击行为统一，不切视图）
      window.addEventListener("brickmirror:graph-open-paper", (e: Event) => {
        const id = (e as CustomEvent).detail as number;
        this.editPaper(id);
      });
      window.addEventListener("brickmirror:note-edit-state", (e: Event) => {
        const detail = (e as CustomEvent).detail as {
          editing: boolean;
          dirty: boolean;
        };
        this.noteEditing = detail.editing;
        this.noteDirty = detail.dirty;
      });
      window.addEventListener("brickmirror:paper-deleted", (e: Event) => {
        const id = (e as CustomEvent).detail as number;
        this.closeModal();
        if (this.selectedPaperId === id) {
          this.selectedPaperId = null;
          window.dispatchEvent(
            new CustomEvent("brickmirror:paper-selected", { detail: null })
          );
        }
        listStore().refresh();
      });
      // 收录：打开收录中心 / 关闭 / 刷新源列表 / 待确认角标同步
      window.addEventListener("brickmirror:open-ingest", () =>
        this.openIngest()
      );
      window.addEventListener("brickmirror:close-ingest", () =>
        this.closeIngest()
      );
      window.addEventListener("brickmirror:load-sources", () => {
        void this.loadIngestSources();
      });
      // 收录中心或 zotero 子面板拉取出新预览（dry-run）：并入待确认列表并重算角标
      window.addEventListener("brickmirror:ingest-preview", (e: Event) => {
        const preview = (e as CustomEvent).detail as IngestPreview;
        const others = this.pendingPreviews.filter(
          (p: IngestPreview) => p.source_id !== preview.source_id
        );
        this.pendingPreviews = [...others, preview];
        this.ingestPendingCount = actionableCount(this.pendingPreviews);
        this.broadcastPendingPreviews();
      });
      // 收录中心或 zotero 子面板提交后：移除该源的待确认预览，重算角标并广播
      window.addEventListener("brickmirror:ingest-committed", (e: Event) => {
        const sourceId = (e as CustomEvent).detail as number;
        this.pendingPreviews = this.pendingPreviews.filter(
          (p: IngestPreview) => p.source_id !== sourceId
        );
        this.ingestPendingCount = actionableCount(this.pendingPreviews);
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-pending-changed", {
            detail: this.ingestPendingCount,
          })
        );
        this.broadcastPendingPreviews();
      });
      window.addEventListener(
        "brickmirror:ingest-pending-changed",
        (e: Event) => {
          this.ingestPendingChanged((e as CustomEvent).detail as number);
        }
      );
      // 收录中心/zotero 子面板主动索取当前待确认预览（同步回广播，避免时序竞态）
      window.addEventListener("brickmirror:request-ingest-pending", () =>
        this.broadcastPendingPreviews()
      );
    },

    async loadTags() {
      try {
        this.allTags = await api.listTags(this.activeLensId);
        const validIds = new Set(this.allTags.map((t: Tag) => t.id));
        const store = listStore();
        const cleaned = store.selectedTags.filter((id) => validIds.has(id));
        if (cleaned.length !== store.selectedTags.length) {
          store.selectedTags = cleaned;
        }
      } catch (e) {
        this.toast("加载标签失败：" + e, "error");
      }
    },

    async loadLenses() {
      try {
        this.lenses = await api.listLenses();
        // 持久化的透镜已被删除：回退全景（setActiveLens 会触发刷新）
        if (
          this.activeLensId !== null &&
          !this.lenses.some((l: Lens) => l.id === this.activeLensId)
        ) {
          this.setActiveLens(null);
        }
      } catch (e) {
        this.toast("加载透镜失败：" + e, "error");
      }
    },

    setActiveLens(id: number | null) {
      if (this.activeLensId === id) return;
      this.activeLensId = id;
      if (id === null) {
        localStorage.removeItem("brickmirror-lens");
      } else {
        localStorage.setItem("brickmirror-lens", String(id));
      }
      window.dispatchEvent(
        new CustomEvent("brickmirror:lens-changed", { detail: id })
      );
      this.triggerRefocus();
    },

    // “重新对焦”签名动效：主区域一次短暂的光圈式过渡（prefers-reduced-motion 时 CSS 侧禁用）
    triggerRefocus() {
      this.refocusing = true;
      window.setTimeout(() => {
        this.refocusing = false;
      }, 260);
    },

    openLensManager() {
      this.lensManagerOpen = true;
    },

    closeLensManager() {
      this.lensManagerOpen = false;
    },

    openCreate() {
      this.editingId = null;
      this.modalOpen = true;
      this.$nextTick(() => {
        window.dispatchEvent(new CustomEvent("brickmirror:reset-form"));
      });
    },

    editPaper(id: number) {
      this.editingId = id;
      this.modalOpen = true;
      this.$nextTick(async () => {
        try {
          const paper = await api.getPaper(id);
          window.dispatchEvent(
            new CustomEvent("brickmirror:fill-form", {
              detail: { paper, editingId: id },
            })
          );
          window.dispatchEvent(
            new CustomEvent("brickmirror:load-relations", { detail: id })
          );
        } catch (e) {
          this.toast("加载文献失败：" + e, "error");
          this.closeModal();
        }
      });
    },

    closeModal() {
      this.modalOpen = false;
      this.editingId = null;
    },

    // 全局 Esc：关闭所有模态（编辑 / 标签 / 透镜管理 / 导入导出 / 设置）
    closeAllModals() {
      this.modalOpen = false;
      this.tagManagerOpen = false;
      this.lensManagerOpen = false;
      this.exportOpen = false;
      this.importOpen = false;
      this.ingestOpen = false;
      this.settingsOpen = false;
      this.editingId = null;
    },

    openTagManager() {
      this.tagManagerOpen = true;
    },

    closeTagManager() {
      this.tagManagerOpen = false;
    },

    openExport() {
      this.exportOpen = true;
      this.$nextTick(() => {
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-export"));
      });
    },

    closeExport() {
      this.exportOpen = false;
    },

    openImport() {
      this.importOpen = true;
    },

    closeImport() {
      this.importOpen = false;
    },

    openIngest() {
      this.ingestOpen = true;
      // 通知收录中心刷新源列表、默认选中有待确认预览的源
      window.dispatchEvent(new CustomEvent("brickmirror:ingest-opened"));
    },

    closeIngest() {
      this.ingestOpen = false;
    },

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

    // 把 app 持有的待确认预览广播给收录中心与 zotero 子面板
    broadcastPendingPreviews() {
      window.dispatchEvent(
        new CustomEvent("brickmirror:ingest-pending", {
          detail: this.pendingPreviews,
        })
      );
    },

    ingestPendingChanged(count: number) {
      this.ingestPendingCount = Number.isFinite(count) ? count : 0;
    },

    newSourceDraft() {
      this.sourceDraft = {
        id: null,
        name: "",
        kind: "sync",
        baseUrl: "",
        token: "",
        path: "",
        enabled: true,
      };
      this.sourceDraftOpen = true;
    },

    editSourceDraft(source: IngestSource) {
      const cfg = source.config ?? {};
      this.sourceDraft = {
        id: source.id,
        name: source.name,
        kind: source.kind,
        baseUrl: typeof cfg.base_url === "string" ? cfg.base_url : "",
        token: typeof cfg.token === "string" ? cfg.token : "",
        path: typeof cfg.path === "string" ? cfg.path : "",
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
        window.dispatchEvent(new CustomEvent("brickmirror:load-sources"));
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
        window.dispatchEvent(new CustomEvent("brickmirror:load-sources"));
      } catch (e) {
        this.toast("删除数据源失败：" + e, "error");
      }
    },

    async chooseSourceZoteroDb() {
      try {
        const selected = await open({
          multiple: false,
          directory: false,
          filters: [{ name: "SQLite", extensions: ["sqlite"] }],
        });
        if (selected && typeof selected === "string") {
          this.sourceDraft.path = selected;
        }
      } catch (e) {
        this.toast("选择文件失败：" + e, "error");
      }
    },

    // 源配置摘要（设置页只读展示）：HTTP 取 base_url，Zotero 取库文件路径
    sourceSummary(source: IngestSource): string {
      const cfg = source.config ?? {};
      if (source.kind === "sync") {
        return typeof cfg.base_url === "string"
          ? cfg.base_url
          : "（未配置服务地址）";
      }
      return typeof cfg.path === "string" ? cfg.path : "（未配置数据库路径）";
    },

    formatTime(iso: string | null): string {
      if (!iso) return "未知";
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
    },

    openSettings() {
      this.settingsOpen = true;
      this.settingsTab = this.settingsTabs[0]?.id ?? "appearance";
      void this.loadStorageInfo();
      void this.loadIngestSources();
    },

    closeSettings() {
      this.settingsOpen = false;
    },

    focusSearch() {
      (this.$refs.searchInput as HTMLInputElement | undefined)?.focus();
    },

    // 单击选中：笔记编辑态且有未保存修改时先确认
    selectPaper(id: number) {
      if (
        this.noteEditing &&
        this.noteDirty &&
        !confirm("放弃未保存的笔记？")
      ) {
        return;
      }
      this.selectedPaperId = id;
      window.dispatchEvent(
        new CustomEvent("brickmirror:paper-selected", { detail: id })
      );
    },

    toggleMainView() {
      if (this.noteEditing) {
        // 切换主栏视图 = 离开笔记编辑态；有 dirty 时统一确认
        if (this.noteDirty && !confirm("放弃未保存的笔记？")) return;
        window.dispatchEvent(new CustomEvent("brickmirror:note-exit-edit"));
      }
      this.mainView = this.mainView === "list" ? "graph" : "list";
    },

    toggleSidebarLeft() {
      this.sidebarLeftOpen = !this.sidebarLeftOpen;
      localStorage.setItem(
        "brickmirror-sidebar-left",
        String(this.sidebarLeftOpen)
      );
    },

    toggleSidebarRight() {
      if (this.sidebarRightOpen && this.noteEditing) {
        // 折叠右栏 = 离开编辑态；有 dirty 时统一确认
        if (this.noteDirty && !confirm("放弃未保存的笔记？")) return;
        window.dispatchEvent(new CustomEvent("brickmirror:note-exit-edit"));
      }
      this.sidebarRightOpen = !this.sidebarRightOpen;
      localStorage.setItem(
        "brickmirror-sidebar-right",
        String(this.sidebarRightOpen)
      );
    },

    // 右栏拖拽调宽：下限 = 文献区的 1/3 宽（即右栏 ≥ 可用宽度的 1/4），
    // 上限 = 文献区只剩垂直滚动条
    startRightResize(e: PointerEvent) {
      if (!this.sidebarRightOpen) return;
      const handle = e.currentTarget as HTMLElement;
      const row = handle.closest("aside")?.parentElement;
      if (!row) return;
      const rect = row.getBoundingClientRect();
      const leftW = this.sidebarLeftOpen ? 256 : 0; // 左栏 w-64
      const available = rect.width - leftW;
      const LIST_MIN = 14; // 文献区只保留垂直滚动条
      const clamp = (w: number) =>
        Math.round(Math.min(Math.max(w, available / 4), available - LIST_MIN));
      this.rightResizing = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";
      handle.setPointerCapture(e.pointerId);
      const onMove = (ev: PointerEvent) => {
        this.sidebarRightWidth = clamp(rect.right - ev.clientX);
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener(
        "pointerup",
        () => {
          handle.removeEventListener("pointermove", onMove);
          this.rightResizing = false;
          document.body.style.userSelect = "";
          document.body.style.cursor = "";
          localStorage.setItem(
            "brickmirror-sidebar-right-width",
            String(this.sidebarRightWidth)
          );
        },
        { once: true }
      );
    },

    // 全局 Esc：笔记编辑态优先取消编辑，存储警告次之（强制显式确认），否则关闭所有模态
    handleEscape() {
      if (this.noteEditing) {
        window.dispatchEvent(new CustomEvent("brickmirror:cancel-note"));
        return;
      }
      if (this.storageWarningOpen) return;
      this.closeAllModals();
    },

    // Ctrl+S：仅在笔记编辑态下保存笔记
    handleSaveShortcut() {
      if (this.noteEditing) {
        window.dispatchEvent(new CustomEvent("brickmirror:save-note"));
      }
    },

    loadTheme() {
      const savedTheme = localStorage.getItem("brickmirror-theme");
      const savedMode = localStorage.getItem("brickmirror-theme-mode");

      if (savedTheme === "light" || savedTheme === "dark") {
        // 迁移旧版语义：brickmirror-theme 曾存 "light" | "dark"
        this.isDark = savedTheme === "dark";
        this.themeId = defaultThemeId;
        localStorage.setItem("brickmirror-theme-mode", savedTheme);
        localStorage.setItem("brickmirror-theme", defaultThemeId);
      } else {
        this.themeId =
          savedTheme && this.themes.some((t: ThemeDef) => t.id === savedTheme)
            ? savedTheme
            : defaultThemeId;
        this.isDark =
          savedMode === "dark" ||
          (!savedMode &&
            window.matchMedia("(prefers-color-scheme: dark)").matches);
      }

      this.applyTheme();
    },

    toggleTheme() {
      this.isDark = !this.isDark;
      localStorage.setItem("brickmirror-theme-mode", this.isDark ? "dark" : "light");
      this.applyTheme();
    },

    setTheme(id: string) {
      if (!this.themes.some((t: ThemeDef) => t.id === id)) return;
      this.themeId = id;
      localStorage.setItem("brickmirror-theme", id);
      this.applyTheme();
    },

    applyTheme() {
      const theme: ThemeDef =
        this.themes.find((t: ThemeDef) => t.id === this.themeId) ??
        this.themes[0];
      const palette: Record<string, string> = this.isDark
        ? theme.dark
        : theme.light;
      const root = document.documentElement;

      for (const [key, value] of Object.entries(palette)) {
        root.style.setProperty(`--brickmirror-${key}`, value);
      }
      root.classList.toggle("dark", this.isDark);
      root.dataset.theme = theme.id;
    },

    async loadStorageInfo() {
      try {
        this.storageInfo = await api.getStorageInfo();
      } catch {
        // 非 Tauri 运行时静默回退
      }
    },

    async pickDataDir() {
      try {
        const selected = await open({
          directory: true,
          title: "选择数据目录",
          multiple: false,
        });
        if (!selected || typeof selected !== "string") return;

        const check = await api.checkDataDir(selected);
        if (check.same_as_current) {
          this.toast("新目录与当前数据目录相同，无需更改", "error");
          return;
        }
        if (!check.creatable) {
          this.toast("目录不可创建或不可写", "error");
          return;
        }

        let proceed = false;
        if (check.has_db && check.db_valid) {
          proceed = confirm(
            "目标位置已存在数据库，切换后将直接使用它（不会覆盖任何文件）。\n\n" +
            selected +
            "\n\n重启应用后生效。确认更改？"
          );
        } else if (this.migrateOnSwitch) {
          proceed = confirm(
            "将把现有数据迁移到新目录（原目录文件保留）。\n\n" +
            selected +
            "\n\n重启应用后生效。确认更改？"
          );
        } else {
          proceed = confirm(
            "将在新目录创建空数据库（不迁移现有数据）。\n\n" +
            selected +
            "\n\n重启应用后生效。确认更改？"
          );
        }
        if (!proceed) return;

        await api.setDataDir(selected, this.migrateOnSwitch && !check.has_db);
        this.toast("数据目录已更新，重启应用后生效", "info");
        await this.loadStorageInfo();
      } catch (e) {
        this.toast("更改数据目录失败：" + e, "error");
      }
    },

    async resetDataDir() {
      try {
        await api.setDataDir(null, false);
        this.toast("已恢复默认数据目录，重启应用后生效", "info");
        await this.loadStorageInfo();
      } catch (e) {
        this.toast("恢复默认失败：" + e, "error");
      }
    },

    async openDataDir() {
      try {
        await api.openDataDir();
      } catch (e) {
        this.toast("打开数据目录失败：" + e, "error");
      }
    },

    dismissStorageWarning() {
      this.storageWarningOpen = false;
    },

    goStorageSettings() {
      this.storageWarningOpen = false;
      this.settingsOpen = true;
      const storageTab = this.settingsTabs.find((t: { id: string }) => t.id === "storage");
      this.settingsTab = storageTab?.id ?? this.settingsTabs[0]?.id ?? "appearance";
      void this.loadStorageInfo();
    },

    async minimizeWindow() {
      try {
        await getCurrentWindow().minimize();
      } catch {
        // ignore
      }
    },

    async toggleMaximizeWindow() {
      try {
        await getCurrentWindow().toggleMaximize();
        this.isMaximized = await getCurrentWindow().isMaximized();
      } catch {
        // ignore
      }
    },

    async closeWindow() {
      try {
        await getCurrentWindow().close();
      } catch {
        // ignore
      }
    },

    toast(message, type = "info") {
      this.$dispatch("toast", { message, type });
    },
  });
});
