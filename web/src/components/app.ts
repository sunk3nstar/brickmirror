import Alpine from "alpinejs";
import { api, Tag } from "../api";
import { asAlpine, listStore } from "../stores/list-store";

interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
  zoteroOpen: boolean;
  editingId: number | null;
  allTags: Tag[];
  isDark: boolean;
  initApp(): void;
  loadTags(): Promise<void>;
  openCreate(): void;
  editPaper(id: number): void;
  closeModal(): void;
  openTagManager(): void;
  closeTagManager(): void;
  openExport(): void;
  closeExport(): void;
  openImport(): void;
  closeImport(): void;
  openZotero(): void;
  closeZotero(): void;
  focusSearch(): void;
  loadTheme(): void;
  toggleTheme(): void;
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
    editingId: null,
    allTags: [] as Tag[],
    isDark: false,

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

    focusSearch() {
      (this.$refs.searchInput as HTMLInputElement | undefined)?.focus();
    },

    loadTheme() {
      const saved = localStorage.getItem("litman-theme");
      this.isDark =
        saved === "dark" ||
        (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
      this.applyTheme();
    },

    toggleTheme() {
      this.isDark = !this.isDark;
      this.applyTheme();
      localStorage.setItem("litman-theme", this.isDark ? "dark" : "light");
    },

    applyTheme() {
      if (this.isDark) {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    },

    toast(message, type = "info") {
      this.$dispatch("toast", { message, type });
    },
  });
});
