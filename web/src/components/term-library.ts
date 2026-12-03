import Alpine from "alpinejs";
import MarkdownIt from "markdown-it";
import { save } from "@tauri-apps/plugin-dialog";
import { api, Paper, Term } from "../api";
import { asAlpine, toast } from "../stores/list-store";
import { emit } from "../utils";

const md = new MarkdownIt({ html: false });

interface TermLibraryState {
  terms: Term[];
  categories: string[];
  selected: Term | null;
  papers: Paper[];
  keyword: string;
  category: string;
  loading: boolean;
  init(): void;
  load(): Promise<void>;
  select(term: Term): Promise<void>;
  create(): void;
  edit(): void;
  remove(): Promise<void>;
  unlink(paperId: number): Promise<void>;
  openPaper(paperId: number): void;
  exportJson(): Promise<void>;
  render(text: string | null): string;
  summary(text: string): string;
}

Alpine.data("termLibrary", function (): AlpineData<TermLibraryState> {
  return asAlpine({
    terms: [] as Term[], categories: [] as string[], selected: null as Term | null,
    papers: [] as Paper[], keyword: "", category: "", loading: false,
    init() {
      this.$watch("keyword", () => this.load());
      this.$watch("category", () => this.load());
      window.addEventListener("brickmirror:terms-changed", () => this.load());
      window.addEventListener("brickmirror:open-term", (event) => {
        const term = (event as CustomEvent<Term>).detail;
        this.selected = term;
        void this.select(term);
      });
    },
    async load() {
      this.loading = true;
      try {
        [this.terms, this.categories] = await Promise.all([
          api.listTerms(this.keyword, this.category), api.listTermCategories(),
        ]);
        if (this.selected) {
          const current = this.terms.find((term: Term) => term.id === this.selected?.id) ?? null;
          this.selected = current;
          this.papers = current ? await api.listTermPapers(current.id) : [];
        }
      } catch (error) { toast("加载术语失败：" + error, "error"); }
      finally { this.loading = false; }
    },
    async select(term) {
      this.selected = term;
      this.papers = await api.listTermPapers(term.id);
    },
    create() { emit("edit-term", null); },
    edit() { if (this.selected) emit("edit-term", this.selected); },
    async remove() {
      if (!this.selected || !confirm(`删除术语「${this.selected.name}」？关联的 ${this.papers.length} 篇文献不会被删除。`)) return;
      try {
        await api.deleteTerm(this.selected.id);
        this.selected = null; this.papers = [];
        emit("terms-changed"); toast("术语已删除");
      } catch (error) { toast("删除失败：" + error, "error"); }
    },
    async unlink(paperId) {
      if (!this.selected) return;
      await api.unlinkTerm(this.selected.id, paperId);
      this.papers = this.papers.filter((paper: Paper) => paper.id !== paperId);
    },
    openPaper(paperId) { emit("select-paper", paperId); emit("edit-paper", paperId); },
    async exportJson() {
      try {
        const path = await save({ defaultPath: "brickmirror-terms.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await api.saveTermExport(path, await api.exportTerms());
        toast("术语库已导出");
      } catch (error) { toast("导出失败：" + error, "error"); }
    },
    render(text) { return text ? md.render(text) : ""; },
    summary(text) {
      const container = document.createElement("div");
      container.innerHTML = md.render(text);
      return container.textContent ?? "";
    },
  });
});
