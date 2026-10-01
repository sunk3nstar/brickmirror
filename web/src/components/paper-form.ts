import Alpine from "alpinejs";
import { api, Lens, Paper, Tag, PaperFormData } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";
import { emit, formatDateTime } from "../utils";

interface PaperFormState {
  form: PaperFormData;
  editingId: number | null;
  allTags: Tag[];
  allLenses: Lens[];
  saving: boolean;
  init(): void;
  loadTags(): Promise<void>;
  loadLenses(): Promise<void>;
  selectedTags: number[];
  isTagSelected(id: number): boolean;
  isLensSelected(id: number): boolean;
  reset(): void;
  fill(paper: Paper, editingId: number | null): void;
  toggleTag(id: number): void;
  toggleLens(id: number): void;
  selectAllTags(): void;
  clearTags(): void;
  save(): Promise<void>;
  remove(): Promise<void>;
  filledFields: number;
  // 只读的来源信息（外部收录入库的文献才有）；不参与提交给后端的载荷
  sourceMeta: { source: string; ingestedAt: string } | null;
  formatIngestedAt(iso: string): string;
}

function toggleIdIn(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id];
}

Alpine.data("paperForm", function(): AlpineData<PaperFormState> {
  return asAlpine({
    form: {
      title: "",
      authors: "",
      editors: "",
      year: "",
      item_type: "journalArticle",
      container_title: "",
      volume: "",
      issue: "",
      pages: "",
      doi: "",
      isbn: "",
      url: "",
      abstract_text: "",
      publisher: "",
      place: "",
      edition: "",
      institution: "",
      read_status: "0",
      notes: "",
      tag_ids: [] as number[],
      lens_ids: [] as number[],
    },
    editingId: null as number | null,
    allTags: [] as Tag[],
    allLenses: [] as Lens[],
    saving: false,
    sourceMeta: null as { source: string; ingestedAt: string } | null,

    init() {
      this.loadTags();
      this.loadLenses();
      window.addEventListener("brickmirror:load-tags", () => this.loadTags());
      window.addEventListener("brickmirror:load-lenses", () =>
        this.loadLenses()
      );
      window.addEventListener("brickmirror:reset-form", () => this.reset());
      window.addEventListener("brickmirror:fill-form", (e: Event) => {
        const detail = (e as CustomEvent).detail as {
          paper: Paper;
          editingId: number | null;
        };
        this.fill(detail.paper, detail.editingId);
      });
    },

    // 标签是全局实体，不随透镜过滤（lensId = null 返回全部标签）
    async loadTags() {
      try {
        this.allTags = await api.listTags(null);
      } catch {
        // ignore
      }
    },

    async loadLenses() {
      try {
        this.allLenses = await api.listLenses();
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

    isLensSelected(id: number): boolean {
      return this.form.lens_ids.includes(id);
    },

    reset() {
      this.editingId = null;
      this.sourceMeta = null;
      // 新建文献默认归入当前活跃透镜（全景下不预设任何透镜）
      const active = activeLensId();
      this.form = {
        title: "",
        authors: "",
        editors: "",
        year: "",
        item_type: "journalArticle",
        container_title: "",
        volume: "",
        issue: "",
        pages: "",
        doi: "",
        isbn: "",
        url: "",
        abstract_text: "",
        publisher: "",
        place: "",
        edition: "",
        institution: "",
        read_status: "0",
        notes: "",
        tag_ids: [],
        lens_ids: active !== null ? [active] : [],
      };
    },

    fill(paper: Paper, editingId: number | null) {
      this.editingId = editingId;
      this.form = {
        title: paper.title || "",
        authors: paper.authors || "",
        editors: paper.editors || "",
        year: paper.year?.toString() || "",
        item_type: paper.item_type || "journalArticle",
        container_title: paper.container_title || "",
        volume: paper.volume || "",
        issue: paper.issue || "",
        pages: paper.pages || "",
        doi: paper.doi || "",
        isbn: paper.isbn || "",
        url: paper.url || "",
        abstract_text: paper.abstract_text || "",
        publisher: paper.publisher || "",
        place: paper.place || "",
        edition: paper.edition || "",
        institution: paper.institution || "",
        read_status: paper.read_status.toString() || "0",
        notes: paper.notes || "",
        tag_ids: paper.tags?.map((t) => t.id) || [],
        lens_ids: paper.lens_ids || [],
      };
      // 来源信息只读展示：仅在已记录 source 时保留（ingested_at 可能缺失）
      this.sourceMeta = paper.source
        ? { source: paper.source, ingestedAt: paper.ingested_at || "" }
        : null;
    },

    toggleTag(id: number) {
      this.form.tag_ids = toggleIdIn(this.form.tag_ids, id);
    },

    toggleLens(id: number) {
      this.form.lens_ids = toggleIdIn(this.form.lens_ids, id);
    },

    selectAllTags() {
      this.form.tag_ids = this.allTags.map((t: Tag) => t.id);
    },

    clearTags() {
      this.form.tag_ids = [];
    },

    // 元数据区已填字段数（折叠标题提示）。item_type 恒有默认值，不计入。
    get filledFields(): number {
      const keys = [
        "title",
        "authors",
        "editors",
        "year",
        "container_title",
        "volume",
        "issue",
        "pages",
        "doi",
        "isbn",
        "url",
        "publisher",
        "place",
        "edition",
        "institution",
      ];
      return keys.filter((k) => {
        const v = (this.form as Record<string, unknown>)[k];
        return v !== "" && v != null;
      }).length;
    },

    // 模板入口（index.html x-text 直接调用）：委托给共享的 formatDateTime
    formatIngestedAt(iso: string): string {
      return formatDateTime(iso);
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
        } else {
          await api.createPaper(this.form);
        }
        toast("已保存");
        // 透镜成员关系可能变化：刷新托盘中的 paper_count
        emit("load-lenses");
        emit("paper-saved");
      } catch (e) {
        toast("保存失败：" + e, "error");
      } finally {
        this.saving = false;
      }
    },

    async remove() {
      if (!this.editingId) return;
      if (!confirm("确定要删除这篇文献吗？此操作不可恢复。")) return;
      try {
        await api.deletePaper(this.editingId);
        toast("已删除");
        emit("load-lenses");
        emit("paper-deleted", this.editingId);
      } catch (e) {
        toast("删除失败：" + e, "error");
      }
    },
  });
});
