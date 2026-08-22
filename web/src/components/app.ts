import Alpine from "alpinejs";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, Tag } from "../api";
import { asAlpine, listStore } from "../stores/list-store";
import { defaultThemeId, themes } from "../themes";
import type { ThemeDef } from "../themes";

interface SettingsTab {
  id: string;
  name: string;
  icon: string;
}

interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
  zoteroOpen: boolean;
  settingsOpen: boolean;
  settingsTab: string;
  settingsTabs: SettingsTab[];
  editingId: number | null;
  selectedPaperId: number | null;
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
  initApp(): void;
  loadTags(): Promise<void>;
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
  openZotero(): void;
  closeZotero(): void;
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
  toast(message: string, type?: "info" | "error"): void;
}

Alpine.data("app", function (): AlpineData<AppState> {
  return asAlpine({
    modalOpen: false,
    tagManagerOpen: false,
    exportOpen: false,
    importOpen: false,
    zoteroOpen: false,
    settingsOpen: false,
    settingsTab: "appearance",
    settingsTabs: [
      {
        id: "appearance",
        name: "外观",
        icon: "M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z",
      },
      {
        id: "about",
        name: "关于",
        icon: "M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z",
      }
    ],
    editingId: null,
    selectedPaperId: null as number | null,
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

    async initApp() {
      this.loadTheme();
      this.loadTags();
      try {
        this.windowControlsHint = await api.getWindowControlsHint();
        this.isMaximized = await getCurrentWindow().isMaximized();
        this.appVersion = await api.getAppVersion();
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

      listStore().load();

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
    },

    async loadTags() {
      try {
        this.allTags = await api.listTags();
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

    // 全局 Esc：关闭所有模态（编辑 / 标签管理 / 导入导出 / 设置）
    closeAllModals() {
      this.modalOpen = false;
      this.tagManagerOpen = false;
      this.exportOpen = false;
      this.importOpen = false;
      this.zoteroOpen = false;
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

    openZotero() {
      this.zoteroOpen = true;
    },

    closeZotero() {
      this.zoteroOpen = false;
    },

    openSettings() {
      this.settingsOpen = true;
      this.settingsTab = this.settingsTabs[0]?.id ?? "appearance";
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

    // 全局 Esc：笔记编辑态优先取消编辑，否则关闭所有模态
    handleEscape() {
      if (this.noteEditing) {
        window.dispatchEvent(new CustomEvent("brickmirror:cancel-note"));
        return;
      }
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
