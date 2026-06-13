import Alpine from "alpinejs";
import { api, Paper, Tag, PaperFormData } from "./src/api";

// App state
interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
  editingId: number | null;
  searchKeyword: string;
  sortBy: string;
  sortOrder: string;
  selectedTags: number[];
  readStatusFilter: number | null;
  allTags: Tag[];
  isDark: boolean;
  initApp(): void;
  loadTags(): Promise<void>;
  loadPapers(): void;
  openCreate(): void;
  editPaper(id: number): void;
  closeModal(): void;
  openTagManager(): void;
  closeTagManager(): void;
  openExport(): void;
  closeExport(): void;
  focusSearch(): void;
  loadTheme(): void;
  toggleTheme(): void;
  applyTheme(): void;
  toast(message: string, type?: "info" | "error"): void;
}

function asAlpine<T>(data: T): AlpineData<T> {
  return data as unknown as AlpineData<T>;
}

Alpine.data("app", function (): AlpineData<AppState> {
  return asAlpine({
    modalOpen: false,
    tagManagerOpen: false,
    exportOpen: false,
    importOpen: false,
    editingId: null,
    searchKeyword: "",
    sortBy: "updated_at",
    sortOrder: "desc",
    selectedTags: [] as number[],
    readStatusFilter: null,
    allTags: [] as Tag[],
    isDark: false,

    initApp() {
      this.loadTheme();
      this.loadTags();

      this.$watch("searchKeyword", () => this.loadPapers());
      this.$watch("sortBy", () => this.loadPapers());
      this.$watch("sortOrder", () => this.loadPapers());
      this.$watch("selectedTags", () => this.loadPapers());
      this.$watch("readStatusFilter", () => this.loadPapers());
    },

    async loadTags() {
      try {
        this.allTags = await api.listTags();
      } catch (e) {
        this.toast("加载标签失败：" + e, "error");
      }
    },

    loadPapers() {
      this.$dispatch("load-papers", {
        keyword: this.searchKeyword,
        sortBy: this.sortBy,
        sortOrder: this.sortOrder,
        tagIds: this.selectedTags,
        readStatus: this.readStatusFilter,
      });
    },

    openCreate() {
      this.editingId = null;
      this.modalOpen = true;
      this.$nextTick(() => {
        this.$dispatch("reset-form");
      });
    },

    editPaper(id: number) {
      this.editingId = id;
      this.modalOpen = true;
      this.$nextTick(async () => {
        try {
          const paper = await api.getPaper(id);
          this.$dispatch("fill-form", paper);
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
        this.$dispatch("refresh-export");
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

    focusSearch() {
      (this.$refs.searchInput as HTMLInputElement | undefined)?.focus();
    },

    loadTheme() {
      const saved = localStorage.getItem("litman-theme");
      this.isDark = saved === "dark" || (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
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

// Paper list
interface PaperListState {
  papers: Paper[];
  loading: boolean;
  init(): void;
  load(): Promise<void>;
  doLoad(params: {
    keyword: string;
    sortBy: string;
    sortOrder: string;
    tagIds: number[];
    readStatus: number | null;
  }): Promise<void>;
  editPaper(id: number): void;
  deletePaper(id: number): Promise<void>;
  readStatusText(status: number): string;
}

Alpine.data("paperList", function (): AlpineData<PaperListState> {
  return asAlpine({
    papers: [] as Paper[],
    loading: false,

    init() {
      this.load();
      this.$el.addEventListener("load-papers", (e: Event) => {
        const detail = (e as CustomEvent).detail;
        this.doLoad(detail);
      });
      this.$el.addEventListener("open-create", () => {
        this.$root.openCreate();
      });
    },

    async load() {
      await this.doLoad({
        keyword: this.$root.searchKeyword,
        sortBy: this.$root.sortBy,
        sortOrder: this.$root.sortOrder,
        tagIds: this.$root.selectedTags,
        readStatus: this.$root.readStatusFilter,
      });
    },

    async doLoad(params) {
      this.loading = true;
      try {
        this.papers = await api.getPapers({
          keyword: params.keyword || undefined,
          tag_ids: params.tagIds.length ? params.tagIds : undefined,
          read_status: params.readStatus ?? undefined,
          sort_by: params.sortBy,
          sort_order: params.sortOrder,
          limit: 200,
          offset: 0,
        });
      } catch (e) {
        this.$root.toast("加载文献失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    editPaper(id: number) {
      this.$root.editPaper(id);
    },

    async deletePaper(id: number) {
      if (!confirm("确定要删除这篇文献吗？此操作不可恢复。")) return;
      try {
        await api.deletePaper(id);
        this.$root.toast("已删除");
        await this.load();
      } catch (e) {
        this.$root.toast("删除失败：" + e, "error");
      }
    },

    readStatusText(status: number): string {
      return ["未读", "在读", "已读"][status] ?? "未知";
    },
  });
});

// Paper form
interface PaperFormState {
  form: PaperFormData;
  allTags: Tag[];
  saving: boolean;
  init(): void;
  loadTags(): Promise<void>;
  selectedTags: number[];
  reset(): void;
  fill(paper: Paper): void;
  toggleTag(id: number): void;
  save(): Promise<void>;
}

Alpine.data("paperForm", function (): AlpineData<PaperFormState> {
  return asAlpine({
    form: {
      title: "",
      authors: "",
      year: "",
      journal: "",
      volume: "",
      issue: "",
      pages: "",
      doi: "",
      isbn: "",
      url: "",
      abstract_text: "",
      publisher: "",
      language: "en",
      read_status: "0",
      rating: "",
      notes: "",
      tag_ids: [] as number[],
    },
    allTags: [] as Tag[],
    saving: false,

    init() {
      this.loadTags();
      this.$el.addEventListener("reset-form", () => this.reset());
      this.$el.addEventListener("fill-form", (e: Event) => {
        this.fill((e as CustomEvent).detail as Paper);
      });
    },

    async loadTags() {
      try {
        this.allTags = await api.listTags();
      } catch {
        // ignore
      }
    },

    get selectedTags(): number[] {
      return this.form.tag_ids;
    },

    reset() {
      this.form = {
        title: "",
        authors: "",
        year: "",
        journal: "",
        volume: "",
        issue: "",
        pages: "",
        doi: "",
        isbn: "",
        url: "",
        abstract_text: "",
        publisher: "",
        language: "en",
        read_status: "0",
        rating: "",
        notes: "",
        tag_ids: [],
      };
    },

    fill(paper: Paper) {
      this.form = {
        title: paper.title || "",
        authors: paper.authors || "",
        year: paper.year?.toString() || "",
        journal: paper.journal || "",
        volume: paper.volume || "",
        issue: paper.issue || "",
        pages: paper.pages || "",
        doi: paper.doi || "",
        isbn: paper.isbn || "",
        url: paper.url || "",
        abstract_text: paper.abstract_text || "",
        publisher: paper.publisher || "",
        language: paper.language || "en",
        read_status: paper.read_status?.toString() || "0",
        rating: paper.rating?.toString() || "",
        notes: paper.notes || "",
        tag_ids: paper.tags?.map((t) => t.id) || [],
      };
    },

    toggleTag(id: number) {
      const idx = this.form.tag_ids.indexOf(id);
      if (idx >= 0) {
        this.form.tag_ids.splice(idx, 1);
      } else {
        this.form.tag_ids.push(id);
      }
    },

    async save() {
      if (!this.form.title.trim()) {
        this.$root.toast("请输入标题", "error");
        return;
      }

      this.saving = true;
      try {
        if (this.$root.editingId) {
          await api.updatePaper(this.$root.editingId, this.form);
          this.$root.toast("已更新");
        } else {
          await api.createPaper(this.form);
          this.$root.toast("已创建");
        }
        this.$root.closeModal();
        this.$root.loadPapers();
      } catch (e) {
        this.$root.toast("保存失败：" + e, "error");
      } finally {
        this.saving = false;
      }
    },
  });
});

// Filter status
interface FilterStatusState {
  active: number | null;
  counts: { total: number; unread: number; reading: number; read: number };
  init(): void;
  loadCounts(): Promise<void>;
  setFilter(status: number | null): void;
}

Alpine.data("filterStatus", function (): AlpineData<FilterStatusState> {
  return asAlpine({
    active: null,
    counts: { total: 0, unread: 0, reading: 0, read: 0 },

    init() {
      this.active = this.$root.readStatusFilter;
      this.loadCounts();
      this.$watch("active", (v: number | null) => {
        this.$root.readStatusFilter = v;
      });
    },

    async loadCounts() {
      const papers = await api.getPapers({ limit: 10000, offset: 0 });
      this.counts = {
        total: papers.length,
        unread: papers.filter((p) => p.read_status === 0).length,
        reading: papers.filter((p) => p.read_status === 1).length,
        read: papers.filter((p) => p.read_status === 2).length,
      };
    },

    setFilter(status: number | null) {
      this.active = status;
    },
  });
});

// Filter tags
interface FilterTagsState {
  tags: Tag[];
  selected: number[];
  init(): void;
  load(): Promise<void>;
  toggleTag(id: number): void;
  openTagManager(): void;
}

Alpine.data("filterTags", function (): AlpineData<FilterTagsState> {
  return asAlpine({
    tags: [] as Tag[],
    selected: [] as number[],

    init() {
      this.load();
      this.selected = this.$root.selectedTags;
      this.$watch("selected", (v: number[]) => {
        this.$root.selectedTags = v;
      });
    },

    async load() {
      this.tags = await api.listTags();
    },

    toggleTag(id: number) {
      const idx = this.selected.indexOf(id);
      if (idx >= 0) {
        this.selected.splice(idx, 1);
      } else {
        this.selected.push(id);
      }
    },

    openTagManager() {
      this.$root.openTagManager();
    },
  });
});

// Tag manager
interface TagManagerState {
  tags: Tag[];
  newTagName: string;
  newTagColor: string;
  load(): Promise<void>;
  refresh(): Promise<void>;
  createTag(): Promise<void>;
  deleteTag(id: number): Promise<void>;
}

Alpine.data("tagManager", function (): AlpineData<TagManagerState> {
  return asAlpine({
    tags: [] as Tag[],
    newTagName: "",
    newTagColor: "#3b82f6",

    async load() {
      await this.refresh();
    },

    async refresh() {
      this.tags = await api.listTags();
    },

    async createTag() {
      if (!this.newTagName.trim()) return;
      try {
        await api.createTag(this.newTagName.trim(), this.newTagColor);
        this.newTagName = "";
        await this.refresh();
        await this.$root.loadTags();
      } catch (e) {
        this.$root.toast("创建标签失败：" + e, "error");
      }
    },

    async deleteTag(id: number) {
      if (!confirm("确定删除此标签吗？")) return;
      try {
        await api.deleteTag(id);
        await this.refresh();
        await this.$root.loadTags();
      } catch (e) {
        this.$root.toast("删除标签失败：" + e, "error");
      }
    },
  });
});

// Export panel
interface ExportPanelState {
  format: "BibTeX" | "RIS";
  output: string;
  selectAll: boolean;
  init(): void;
  refresh(): Promise<void>;
  toggleSelectAll(): Promise<void>;
  copyOutput(): Promise<void>;
}

Alpine.data("exportPanel", function (): AlpineData<ExportPanelState> {
  return asAlpine({
    format: "BibTeX",
    output: "",
    selectAll: false,

    init() {
      this.$el.addEventListener("refresh-export", () => this.refresh());
      this.$watch("format", () => this.refresh());
    },

    async refresh() {
      let ids: number[] = [];
      if (this.selectAll) {
        const papers = await api.getPapers({
          keyword: this.$root.searchKeyword || undefined,
          tag_ids: this.$root.selectedTags.length ? this.$root.selectedTags : undefined,
          read_status: this.$root.readStatusFilter ?? undefined,
          limit: 10000,
          offset: 0,
        });
        ids = papers.map((p: Paper) => p.id);
      }

      if (ids.length === 0) {
        this.output = "请选择要导出的文献（勾选“全选当前列表”）。";
        return;
      }

      try {
        this.output = await api.exportPapers(ids, this.format);
      } catch (e) {
        this.output = "导出失败：" + e;
      }
    },

    async toggleSelectAll() {
      await this.refresh();
    },

    async copyOutput() {
      try {
        await navigator.clipboard.writeText(this.output);
        this.$root.toast("已复制到剪贴板");
      } catch (e) {
        this.$root.toast("复制失败：" + e, "error");
      }
    },
  });
});

// Import panel
interface ImportPanelState {
  content: string;
  importing: boolean;
  result: { total: number; imported: number; failed: number } | null;
  init(): void;
  doImport(): Promise<void>;
  importFromExample(): Promise<void>;
}

Alpine.data("importPanel", function (): AlpineData<ImportPanelState> {
  return asAlpine({
    content: "",
    importing: false,
    result: null,

    init() {
      // nothing to init
    },

    async doImport() {
      if (!this.content.trim()) return;
      this.importing = true;
      this.result = null;
      try {
        const res = await api.importBibTeX(this.content);
        this.result = { total: res.total, imported: res.imported, failed: res.failed };
        this.$root.toast(`成功导入 ${res.imported} 篇文献`);
        this.$root.loadPapers();
        this.content = "";
      } catch (e) {
        this.$root.toast("导入失败：" + e, "error");
      } finally {
        this.importing = false;
      }
    },

    async importFromExample() {
      try {
        this.content = await api.loadExampleBibTeX();
        this.$root.toast("已加载示例文件");
      } catch (e) {
        this.$root.toast("加载示例失败：" + e, "error");
      }
    },
  });
});

// Toasts
interface ToastItem {
  id: number;
  message: string;
  type: string;
  visible: boolean;
}

interface ToastsState {
  items: ToastItem[];
  add(event: CustomEvent): void;
}

Alpine.data("toasts", function (): AlpineData<ToastsState> {
  return asAlpine({
    items: [] as ToastItem[],

    add(event: CustomEvent) {
      const detail = event.detail;
      const id = Date.now() + Math.random();
      const toast = { id, message: detail.message, type: detail.type || "info", visible: true };
      this.items.push(toast);
      setTimeout(() => {
        toast.visible = false;
        setTimeout(() => {
          this.items = this.items.filter((t: ToastItem) => t.id !== id);
        }, 300);
      }, 3000);
    },
  });
});

// Utility: expose app helpers
declare global {
  interface Window {
    Alpine: typeof Alpine;
  }
}

window.Alpine = Alpine;
Alpine.start();
