import Alpine from "alpinejs";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, IngestPreview, Lens, Tag } from "../api";
import { activeLensId, asAlpine, listStore } from "../stores/list-store";
import { actionableCount } from "./ingest-center";
import { emit, emitDataChanged, UNSAVED_NOTE_CONFIRM } from "../utils";
import { themeState } from "./theme";
import type { ThemeState } from "./theme";
import { storageSettingsState } from "./storage-settings";
import type { StorageSettingsState } from "./storage-settings";
import { ingestSourcesState } from "./ingest-sources";
import type { IngestSourcesState } from "./ingest-sources";
import { windowControlsState } from "./window-controls";
import type { WindowControlsState } from "./window-controls";

interface SettingsTab {
  id: string;
  name: string;
  icon: string;
}

interface AppState
  extends ThemeState,
    WindowControlsState,
    StorageSettingsState,
    IngestSourcesState {
  modalOpen: Record<string, boolean>;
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
  mainView: "list" | "graph" | "terms";
  appVersion: string;
  allTags: Tag[];
  // 收录：启动后台拉取产生的待确认预览 + 底栏角标（源 CRUD 在 ingest-sources.ts）
  pendingPreviews: IngestPreview[];
  ingestPendingCount: number;
  initApp(): void;
  loadTags(): Promise<void>;
  loadLenses(): Promise<void>;
  setActiveLens(id: number | null): void;
  triggerRefocus(): void;
  openModal(name: string): void;
  closeModal(name: string): void;
  closeAllModals(): void;
  openCreate(): void;
  editPaper(id: number): void;
  openExport(): void;
  openIngest(): void;
  openSettings(): void;
  broadcastPendingPreviews(): void;
  ingestPendingChanged(count: number): void;
  focusSearch(): void;
  selectPaper(id: number): void;
  toggleMainView(): void;
  setMainView(view: "list" | "graph" | "terms"): void;
  toggleSidebarLeft(): void;
  toggleSidebarRight(): void;
  startRightResize(e: PointerEvent): void;
  handleEscape(): void;
  handleSaveShortcut(): void;
  toast(message: string, type?: "info" | "error"): void;
}

// ---- brickmirror:* 事件目录（按域分组，见 initApp 注册处） ----

function setupLensEvents(app: AppState): void {
  window.addEventListener("brickmirror:load-lenses", () => app.loadLenses());
  // 透镜切换：刷新文献列表与标签（loadTags 会顺带清理失效的已选标签）
  window.addEventListener("brickmirror:lens-changed", () => {
    void app.loadTags();
    emitDataChanged({ lenses: false });
  });
  window.addEventListener("brickmirror:open-lens-manager", () =>
    app.openModal("lensManager")
  );
}

function setupPaperEvents(app: AppState): void {
  window.addEventListener("brickmirror:open-term", () => app.setMainView("terms"));
  window.addEventListener("brickmirror:edit-paper", (e: Event) => {
    app.editPaper((e as CustomEvent).detail as number);
  });
  window.addEventListener("brickmirror:open-create", () => app.openCreate());
  window.addEventListener("brickmirror:open-tag-manager", () =>
    app.openModal("tagManager")
  );
  window.addEventListener("brickmirror:paper-saved", () => {
    app.closeModal("paper");
    // 刷新后同步右栏笔记面板头部（标题/作者/年份/摘要可能已变更）；
    // 笔记编辑态下不打扰，避免销毁未保存的编辑器
    void listStore()
      .refresh()
      .then(() => {
        if (app.selectedPaperId && !app.noteEditing) {
          emit("paper-selected", app.selectedPaperId);
        }
      });
  });
  window.addEventListener("brickmirror:refresh-list", () =>
    listStore().refresh()
  );
  window.addEventListener("brickmirror:load-tags", () => app.loadTags());
  window.addEventListener("brickmirror:select-paper", (e: Event) => {
    app.selectPaper((e as CustomEvent).detail as number);
  });
  // 图谱节点双击：打开元数据编辑弹窗（与列表视图的双击行为统一，不切视图）
  window.addEventListener("brickmirror:graph-open-paper", (e: Event) => {
    app.editPaper((e as CustomEvent).detail as number);
  });
  window.addEventListener("brickmirror:note-edit-state", (e: Event) => {
    const detail = (e as CustomEvent).detail as {
      editing: boolean;
      dirty: boolean;
    };
    app.noteEditing = detail.editing;
    app.noteDirty = detail.dirty;
  });
  window.addEventListener("brickmirror:paper-deleted", (e: Event) => {
    const id = (e as CustomEvent).detail as number;
    app.closeModal("paper");
    if (app.selectedPaperId === id) {
      app.selectedPaperId = null;
      emit("paper-selected", null);
    }
    listStore().refresh();
  });
}

function setupIngestEvents(app: AppState): void {
  window.addEventListener("brickmirror:open-ingest", () => app.openIngest());
  window.addEventListener("brickmirror:close-ingest", () =>
    app.closeModal("ingest")
  );
  window.addEventListener("brickmirror:load-sources", () => {
    void app.loadIngestSources();
  });
  // 收录中心或 zotero 子面板拉取出新预览（dry-run）：并入待确认列表并重算角标
  window.addEventListener("brickmirror:ingest-preview", (e: Event) => {
    const preview = (e as CustomEvent).detail as IngestPreview;
    const others = app.pendingPreviews.filter(
      (p: IngestPreview) => p.source_id !== preview.source_id
    );
    app.pendingPreviews = [...others, preview];
    app.ingestPendingCount = actionableCount(app.pendingPreviews);
    app.broadcastPendingPreviews();
  });
  // 收录中心或 zotero 子面板提交后：移除该源的待确认预览，重算角标并广播
  window.addEventListener("brickmirror:ingest-committed", (e: Event) => {
    const sourceId = (e as CustomEvent).detail as number;
    app.pendingPreviews = app.pendingPreviews.filter(
      (p: IngestPreview) => p.source_id !== sourceId
    );
    app.ingestPendingCount = actionableCount(app.pendingPreviews);
    emit("ingest-pending-changed", app.ingestPendingCount);
    app.broadcastPendingPreviews();
  });
  window.addEventListener(
    "brickmirror:ingest-pending-changed",
    (e: Event) => {
      app.ingestPendingChanged((e as CustomEvent).detail as number);
    }
  );
  // 收录中心/zotero 子面板主动索取当前待确认预览（同步回广播，避免时序竞态）
  window.addEventListener("brickmirror:request-ingest-pending", () =>
    app.broadcastPendingPreviews()
  );
}

Alpine.data("app", function (): AlpineData<AppState> {
  return asAlpine({
    // 主题 / 窗口控制 / 存储设置 / 数据源四个内聚状态组（见各模块）
    ...themeState(),
    ...storageSettingsState(),
    ...ingestSourcesState(),
    ...windowControlsState(),
    modalOpen: {} as Record<string, boolean>,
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
    mainView: "list" as "list" | "graph" | "terms",
    appVersion: "",
    allTags: [] as Tag[],
    pendingPreviews: [] as IngestPreview[],
    ingestPendingCount: 0,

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

      // 列表过滤 / 排序条件变化即重载（六个 watcher 语义一致，集中注册）
      const filterKeys = [
        "keyword",
        "sortBy",
        "sortOrder",
        "selectedTags",
        "tagMode",
        "readStatus",
      ] as const;
      for (const key of filterKeys) {
        this.$watch(
          () => listStore()[key],
          () => listStore().load()
        );
      }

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

      setupLensEvents(this);
      setupPaperEvents(this);
      setupIngestEvents(this);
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
      emit("lens-changed", id);
      this.triggerRefocus();
    },

    // “重新对焦”签名动效：主区域一次短暂的光圈式过渡（prefers-reduced-motion 时 CSS 侧禁用）
    triggerRefocus() {
      this.refocusing = true;
      window.setTimeout(() => {
        this.refocusing = false;
      }, 260);
    },

    openModal(name: string) {
      this.modalOpen[name] = true;
    },

    // 关闭指定模态；文献编辑弹窗关闭即复位编辑态
    closeModal(name: string) {
      this.modalOpen[name] = false;
      if (name === "paper") this.editingId = null;
    },

    // 关闭全部模态（文献编辑 / 标签 / 透镜 / 导入 / 收录 / 导出 / 设置）并复位编辑态
    closeAllModals() {
      for (const name of Object.keys(this.modalOpen)) {
        this.modalOpen[name] = false;
      }
      this.editingId = null;
    },

    openCreate() {
      this.editingId = null;
      this.openModal("paper");
      this.$nextTick(() => {
        emit("reset-form");
      });
    },

    editPaper(id: number) {
      this.editingId = id;
      this.openModal("paper");
      this.$nextTick(async () => {
        try {
          const paper = await api.getPaper(id);
          emit("fill-form", { paper, editingId: id });
          emit("load-relations", id);
        } catch (e) {
          this.toast("加载文献失败：" + e, "error");
          this.closeModal("paper");
        }
      });
    },

    openExport() {
      this.openModal("export");
      this.$nextTick(() => {
        emit("refresh-export");
      });
    },

    openIngest() {
      this.openModal("ingest");
      // 通知收录中心刷新源列表、默认选中有待确认预览的源
      emit("ingest-opened");
    },

    openSettings() {
      this.openModal("settings");
      this.settingsTab = this.settingsTabs[0]?.id ?? "appearance";
      void this.loadStorageInfo();
      void this.loadIngestSources();
    },

    // 把 app 持有的待确认预览广播给收录中心与 zotero 子面板
    broadcastPendingPreviews() {
      emit("ingest-pending", this.pendingPreviews);
    },

    ingestPendingChanged(count: number) {
      this.ingestPendingCount = Number.isFinite(count) ? count : 0;
    },

    focusSearch() {
      (this.$refs.searchInput as HTMLInputElement | undefined)?.focus();
    },

    // 单击选中：笔记编辑态且有未保存修改时先确认
    selectPaper(id: number) {
      if (
        this.noteEditing &&
        this.noteDirty &&
        !confirm(UNSAVED_NOTE_CONFIRM)
      ) {
        return;
      }
      this.selectedPaperId = id;
      emit("paper-selected", id);
    },

    toggleMainView() {
      this.setMainView(this.mainView === "list" ? "graph" : "list");
    },

    setMainView(view) {
      if (this.noteEditing) {
        if (this.noteDirty && !confirm(UNSAVED_NOTE_CONFIRM)) return;
        emit("note-exit-edit");
      }
      this.mainView = view;
      emit("close-term-picker");
      if (view === "terms") {
        emit("terms-changed");
        this.$nextTick(() => document.querySelector<HTMLInputElement>('[x-ref="termSearch"]')?.focus());
      }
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
        if (this.noteDirty && !confirm(UNSAVED_NOTE_CONFIRM)) return;
        emit("note-exit-edit");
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
        emit("cancel-note");
        return;
      }
      if (this.storageWarningOpen) return;
      this.closeAllModals();
    },

    // Ctrl+S：仅在笔记编辑态下保存笔记
    handleSaveShortcut() {
      if (this.noteEditing) {
        emit("save-note");
      }
    },

    toast(message, type = "info") {
      this.$dispatch("toast", { message, type });
    },
  });
});
