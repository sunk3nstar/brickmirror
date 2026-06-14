import Alpine from "alpinejs";
import {
  api,
  Paper,
  Tag,
  PaperFormData,
  PaperQuery,
  PaperRelation,
  RelationView,
} from "./src/api";

// Centralized list state store
interface ListStore {
  papers: Paper[];
  loading: boolean;
  keyword: string;
  sortBy: string;
  sortOrder: string;
  selectedTags: number[];
  tagMode: "any" | "all";
  readStatus: number | null;
  query(): PaperQuery;
  load(): Promise<void>;
  refresh(): Promise<void>;
}

function asAlpine<T>(data: T): AlpineData<T> {
  return data as unknown as AlpineData<T>;
}

function listStore(): ListStore {
  return Alpine.store<ListStore>("list");
}

function toast(message: string, type: "info" | "error" = "info") {
  window.dispatchEvent(
    new CustomEvent("toast", { detail: { message, type } })
  );
}

Alpine.store(
  "list",
  asAlpine({
    papers: [] as Paper[],
    loading: false,
    keyword: "",
    sortBy: "updated_at",
    sortOrder: "desc",
    selectedTags: [] as number[],
    tagMode: "any" as "any" | "all",
    readStatus: null as number | null,

    query(): PaperQuery {
      return {
        keyword: this.keyword || undefined,
        tag_ids: this.selectedTags.length ? this.selectedTags : undefined,
        tag_mode: this.tagMode,
        read_status: this.readStatus ?? undefined,
        sort_by: this.sortBy,
        sort_order: this.sortOrder,
        limit: 200,
        offset: 0,
      };
    },

    async load() {
      this.loading = true;
      try {
        this.papers = await api.getPapers(this.query());
      } catch (e) {
        toast("加载文献失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    refresh() {
      return this.load();
    },
  }) as ListStore
);

// App state
interface AppState {
  modalOpen: boolean;
  tagManagerOpen: boolean;
  exportOpen: boolean;
  importOpen: boolean;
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
    editingId: null,
    allTags: [] as Tag[],
    isDark: false,

    initApp() {
      this.loadTheme();
      this.loadTags();

      // Watch list filters and reload papers whenever they change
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

      // Initial load
      listStore().load();

      // Listen for child component actions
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
        // Remove selected tag filters that no longer exist (e.g. after deletion).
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

// Paper list
interface PaperListState {
  editPaper(id: number): void;
  deletePaper(id: number): Promise<void>;
  readStatusText(status: number): string;
}

Alpine.data("paperList", function (): AlpineData<PaperListState> {
  return asAlpine({
    editPaper(id: number) {
      window.dispatchEvent(new CustomEvent("litman:edit-paper", { detail: id }));
    },

    async deletePaper(id: number) {
      if (!confirm("确定要删除这篇文献吗？此操作不可恢复。")) return;
      try {
        await api.deletePaper(id);
        toast("已删除");
        await listStore().refresh();
      } catch (e) {
        toast("删除失败：" + e, "error");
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
  editingId: number | null;
  allTags: Tag[];
  saving: boolean;
  init(): void;
  loadTags(): Promise<void>;
  selectedTags: number[];
  isTagSelected(id: number): boolean;
  reset(): void;
  fill(paper: Paper, editingId: number | null): void;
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
    editingId: null as number | null,
    allTags: [] as Tag[],
    saving: false,

    init() {
      this.loadTags();
      window.addEventListener("litman:load-tags", () => this.loadTags());
      window.addEventListener("litman:reset-form", () => this.reset());
      window.addEventListener("litman:fill-form", (e: Event) => {
        const detail = (e as CustomEvent).detail as {
          paper: Paper;
          editingId: number | null;
        };
        this.fill(detail.paper, detail.editingId);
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

    isTagSelected(id: number): boolean {
      return this.form.tag_ids.includes(id);
    },

    reset() {
      this.editingId = null;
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

    fill(paper: Paper, editingId: number | null) {
      this.editingId = editingId;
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
      const ids = this.form.tag_ids;
      const idx = ids.indexOf(id);
      if (idx >= 0) {
        ids.splice(idx, 1);
      } else {
        ids.push(id);
      }
      // Reassign to ensure Alpine reactivity picks up the mutation
      this.form.tag_ids = [...ids];
    },

    async save() {
      if (!this.form.title.trim()) {
        toast("请输入标题", "error");
        return;
      }

      this.saving = true;
      try {
        if (this.editingId) {
          await api.updatePaper(this.editingId, this.form);
          toast("已更新");
        } else {
          await api.createPaper(this.form);
          toast("已创建");
        }
        window.dispatchEvent(new CustomEvent("litman:paper-saved"));
      } catch (e) {
        toast("保存失败：" + e, "error");
      } finally {
        this.saving = false;
      }
    },
  });
});

// Filter status
interface FilterStatusState {
  counts: { total: number; unread: number; reading: number; read: number };
  init(): void;
  loadCounts(): Promise<void>;
  setFilter(status: number | null): void;
}

Alpine.data("filterStatus", function (): AlpineData<FilterStatusState> {
  return asAlpine({
    counts: { total: 0, unread: 0, reading: 0, read: 0 },

    init() {
      this.loadCounts();
      // Reload counts whenever the filtered paper list changes (import/save/delete/refresh)
      this.$watch(
        () => listStore().papers,
        () => this.loadCounts()
      );
    },

    async loadCounts() {
      try {
        // Counts must reflect the total across the whole library, independent of any filter.
        const papers = await api.getPapers({ limit: 10000, offset: 0 });
        this.counts = {
          total: papers.length,
          unread: papers.filter((p) => p.read_status === 0).length,
          reading: papers.filter((p) => p.read_status === 1).length,
          read: papers.filter((p) => p.read_status === 2).length,
        };
      } catch (e) {
        toast("加载统计失败：" + e, "error");
      }
    },

    setFilter(status: number | null) {
      listStore().readStatus = status;
    },
  });
});

// Filter tags
interface FilterTagsState {
  tags: Tag[];
  init(): void;
  load(): Promise<void>;
  toggleTag(id: number): void;
  openTagManager(): void;
}

Alpine.data("filterTags", function (): AlpineData<FilterTagsState> {
  return asAlpine({
    tags: [] as Tag[],

    init() {
      this.load();
      window.addEventListener("litman:load-tags", () => this.load());
    },

    async load() {
      this.tags = await api.listTags();
    },

    toggleTag(id: number) {
      const selected = listStore().selectedTags;
      const idx = selected.indexOf(id);
      if (idx >= 0) {
        selected.splice(idx, 1);
      } else {
        selected.push(id);
      }
    },

    openTagManager() {
      window.dispatchEvent(new CustomEvent("litman:open-tag-manager"));
    },
  });
});

// Tag manager
interface TagManagerState {
  tags: Tag[];
  newTagName: string;
  newTagColor: string;
  editingId: number | null;
  editName: string;
  editColor: string;
  load(): Promise<void>;
  refresh(): Promise<void>;
  createTag(): Promise<void>;
  startEdit(tag: Tag): void;
  cancelEdit(): void;
  updateTag(): Promise<void>;
  deleteTag(id: number): Promise<void>;
}

Alpine.data("tagManager", function (): AlpineData<TagManagerState> {
  return asAlpine({
    tags: [] as Tag[],
    newTagName: "",
    newTagColor: "#3b82f6",
    editingId: null as number | null,
    editName: "",
    editColor: "#3b82f6",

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
        this.notifyTagChange();
        toast("标签已创建");
      } catch (e) {
        toast("创建标签失败：" + e, "error");
      }
    },

    startEdit(tag: Tag) {
      this.editingId = tag.id;
      this.editName = tag.name;
      this.editColor = tag.color;
    },

    cancelEdit() {
      this.editingId = null;
      this.editName = "";
      this.editColor = "#3b82f6";
    },

    async updateTag() {
      if (!this.editingId || !this.editName.trim()) return;
      try {
        await api.updateTag(this.editingId, this.editName.trim(), this.editColor);
        this.editingId = null;
        this.editName = "";
        this.editColor = "#3b82f6";
        await this.refresh();
        this.notifyTagChange();
        toast("标签已更新");
      } catch (e) {
        toast("更新标签失败：" + e, "error");
      }
    },

    async deleteTag(id: number) {
      if (!confirm("确定删除此标签吗？")) return;
      try {
        await api.deleteTag(id);
        if (this.editingId === id) {
          this.cancelEdit();
        }
        await this.refresh();
        this.notifyTagChange();
        toast("标签已删除");
      } catch (e) {
        toast("删除标签失败：" + e, "error");
      }
    },

    notifyTagChange() {
      window.dispatchEvent(new CustomEvent("litman:load-tags"));
      window.dispatchEvent(new CustomEvent("litman:refresh-list"));
    },
  });
});

// Paper relations
interface PaperRelationsState {
  paperId: number | null;
  relations: RelationView;
  allPapers: Paper[];
  targetId: string;
  relationType: "cites" | "custom";
  customName: string;
  loading: boolean;
  init(): void;
  loadAllPapers(): Promise<void>;
  load(paperId: number): Promise<void>;
  createRelation(): Promise<void>;
  deleteRelation(id: number): Promise<void>;
  relationLabel(relation: PaperRelation, direction: "outgoing" | "incoming"): string;
}

Alpine.data("paperRelations", function (): AlpineData<PaperRelationsState> {
  return asAlpine({
    paperId: null as number | null,
    relations: { outgoing: [] as PaperRelation[], incoming: [] as PaperRelation[] },
    allPapers: [] as Paper[],
    targetId: "",
    relationType: "cites" as "cites" | "custom",
    customName: "",
    loading: false,

    init() {
      this.loadAllPapers();
      window.addEventListener("litman:load-relations", (e: Event) => {
        const id = (e as CustomEvent).detail as number;
        this.load(id);
      });
    },

    async loadAllPapers() {
      try {
        this.allPapers = await api.getPapers({ limit: 10000, offset: 0 });
      } catch (e) {
        toast("加载文献列表失败：" + e, "error");
      }
    },

    async load(paperId: number) {
      this.paperId = paperId;
      this.loading = true;
      try {
        this.relations = await api.getRelations(paperId);
      } catch (e) {
        toast("加载关系失败：" + e, "error");
        this.relations = { outgoing: [], incoming: [] };
      } finally {
        this.loading = false;
      }
    },

    async createRelation() {
      if (!this.paperId || !this.targetId) {
        toast("请选择目标文献", "error");
        return;
      }

      const targetId = parseInt(this.targetId, 10);
      if (Number.isNaN(targetId)) {
        toast("目标文献无效", "error");
        return;
      }
      if (this.paperId === targetId) {
        toast("不能将文献与自身建立关系", "error");
        return;
      }

      const type = this.relationType;
      const displayName = type === "custom" ? this.customName.trim() || "自定义" : undefined;

      try {
        await api.createRelation(this.paperId, targetId, type, displayName);
        toast("关系已添加");
        this.targetId = "";
        this.customName = "";
        if (this.paperId) {
          await this.load(this.paperId);
        }
        window.dispatchEvent(new CustomEvent("litman:refresh-list"));
      } catch (e) {
        toast("添加关系失败：" + e, "error");
      }
    },

    async deleteRelation(id: number) {
      if (!confirm("确定删除此关系吗？")) return;
      try {
        await api.deleteRelation(id);
        toast("关系已删除");
        if (this.paperId) {
          await this.load(this.paperId);
        }
        window.dispatchEvent(new CustomEvent("litman:refresh-list"));
      } catch (e) {
        toast("删除关系失败：" + e, "error");
      }
    },

    relationLabel(relation: PaperRelation, direction: "outgoing" | "incoming"): string {
      if (relation.relation_type === "cites") {
        return direction === "outgoing" ? "引用" : "被引用";
      }
      const name = relation.display_name?.trim() || "相关";
      return direction === "outgoing" ? name : `被${name}`;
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
      window.addEventListener("litman:refresh-export", () => this.refresh());
      this.$watch("format", () => this.refresh());
    },

    async refresh() {
      let ids: number[] = [];
      if (this.selectAll) {
        ids = listStore().papers.map((p: Paper) => p.id);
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
        toast("已复制到剪贴板");
      } catch (e) {
        toast("复制失败：" + e, "error");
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
        this.result = {
          total: res.total,
          imported: res.imported,
          failed: res.failed,
        };
        toast(`成功导入 ${res.imported} 篇文献`);
        window.dispatchEvent(new CustomEvent("litman:refresh-list"));
        this.content = "";
      } catch (e) {
        toast("导入失败：" + e, "error");
      } finally {
        this.importing = false;
      }
    },

    async importFromExample() {
      try {
        this.content = await api.loadExampleBibTeX();
        toast("已加载示例文件");
      } catch (e) {
        toast("加载示例失败：" + e, "error");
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
      const toast = {
        id,
        message: detail.message,
        type: detail.type || "info",
        visible: true,
      };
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
