import Alpine from "alpinejs";
import { api, Tag } from "../api";
import { asAlpine, listStore } from "../stores/list-store";
import { defaultThemeId, themes } from "../themes";
import type { ThemeDef } from "../themes";

interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
  zoteroOpen: boolean;
  settingsOpen: boolean;
  editingId: number | null;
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
    editingId: null,
    allTags: [] as Tag[],
    isDark: false,
    themeId: defaultThemeId,
    themes,

    initApp() {
      this.loadTheme();
      this.loadTags();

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

      window.addEventListener("litman:edit-paper", (e: Event) => {
        this.editPaper((e as CustomEvent).detail as number);
      });
      window.addEventListener("litman:open-create", () => this.openCreate());
      window.addEventListener("litman:open-tag-manager", () =>
        this.openTagManager()
      );
      window.addEventListener("litman:paper-saved", () => {
        this.closeModal();
        listStore().refresh();
      });
      window.addEventListener("litman:refresh-list", () =>
        listStore().refresh()
      );
      window.addEventListener("litman:load-tags", () => this.loadTags());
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
        window.dispatchEvent(new CustomEvent("litman:reset-form"));
      });
    },

    editPaper(id: number) {
      this.editingId = id;
      this.modalOpen = true;
      this.$nextTick(async () => {
        try {
          const paper = await api.getPaper(id);
          window.dispatchEvent(
            new CustomEvent("litman:fill-form", {
              detail: { paper, editingId: id },
            })
          );
          window.dispatchEvent(
            new CustomEvent("litman:load-relations", { detail: id })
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
        window.dispatchEvent(new CustomEvent("litman:refresh-export"));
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
    },

    closeSettings() {
      this.settingsOpen = false;
    },

    focusSearch() {
      (this.$refs.searchInput as HTMLInputElement | undefined)?.focus();
    },

    loadTheme() {
      const savedTheme = localStorage.getItem("litman-theme");
      const savedMode = localStorage.getItem("litman-theme-mode");

      if (savedTheme === "light" || savedTheme === "dark") {
        // 迁移旧版语义：litman-theme 曾存 "light" | "dark"
        this.isDark = savedTheme === "dark";
        this.themeId = defaultThemeId;
        localStorage.setItem("litman-theme-mode", savedTheme);
        localStorage.setItem("litman-theme", defaultThemeId);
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
      localStorage.setItem("litman-theme-mode", this.isDark ? "dark" : "light");
      this.applyTheme();
    },

    setTheme(id: string) {
      if (!this.themes.some((t: ThemeDef) => t.id === id)) return;
      this.themeId = id;
      localStorage.setItem("litman-theme", id);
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
        root.style.setProperty(`--litman-${key}`, value);
      }
      root.classList.toggle("dark", this.isDark);
      root.dataset.theme = theme.id;
    },

    toast(message, type = "info") {
      this.$dispatch("toast", { message, type });
    },
  });
});
