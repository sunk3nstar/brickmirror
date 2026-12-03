import Alpine from "alpinejs";
import { api, Term } from "../api";
import { asAlpine, toast } from "../stores/list-store";
import { emit } from "../utils";

interface TermPickerState {
  open: boolean;
  text: string;
  paperId: number | null;
  matches: Term[];
  linked: Record<number, boolean>;
  x: number;
  y: number;
  init(): void;
  link(termId: number): Promise<void>;
  create(): void;
}

Alpine.data("termPicker", function (): AlpineData<TermPickerState> {
  return asAlpine({
    open: false, text: "", paperId: null as number | null, matches: [] as Term[],
    linked: {} as Record<number, boolean>, x: 0, y: 0,
    init() {
      window.addEventListener("brickmirror:term-selection", async (event) => {
        const detail = (event as CustomEvent<{ text: string; paperId: number; x: number; y: number }>).detail;
        this.text = detail.text; this.paperId = detail.paperId;
        this.x = Math.min(detail.x, window.innerWidth - 340);
        this.y = Math.min(detail.y + 12, window.innerHeight - 280);
        try {
          this.matches = await api.matchTerms(this.text);
          this.linked = {};
          for (const term of this.matches) this.linked[term.id] = await api.termIsLinked(term.id, detail.paperId);
          this.open = true;
        } catch (error) { toast("查询术语失败：" + error, "error"); }
      });
      window.addEventListener("brickmirror:close-term-picker", () => { this.open = false; });
    },
    async link(termId) {
      if (!this.paperId) return;
      try {
        await api.linkTerm(termId, this.paperId); this.linked[termId] = true;
        emit("terms-changed"); toast("已关联当前文献");
      } catch (error) { toast("关联失败：" + error, "error"); }
    },
    create() {
      if (!this.paperId) return;
      emit("edit-term", { term: null, name: this.text, paperId: this.paperId }); this.open = false;
    },
  });
});
