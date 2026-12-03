import Alpine from "alpinejs";
import { api, Term, TermPayload } from "../api";
import { asAlpine, toast } from "../stores/list-store";
import { emit } from "../utils";

interface TermEditorState {
  open: boolean;
  saving: boolean;
  id: number | null;
  paperId: number | null;
  error: string;
  form: TermPayload & { aliasText: string };
  init(): void;
  save(): Promise<void>;
}

Alpine.data("termEditor", function (): AlpineData<TermEditorState> {
  return asAlpine({
    open: false, saving: false, id: null as number | null, paperId: null as number | null, error: "",
    form: { name: "", definition: "", aliasText: "", aliases: [], category: null, source: null, note: null },
    init() {
      window.addEventListener("brickmirror:edit-term", (event) => {
        const detail = (event as CustomEvent<{ term: Term | null; name?: string; paperId?: number }>).detail;
        const term = typeof detail === "object" && detail && "term" in detail ? detail.term : detail as Term | null;
        this.id = term?.id ?? null;
        this.paperId = typeof detail === "object" && detail && "paperId" in detail ? detail.paperId ?? null : null;
        this.form = {
          name: term?.name ?? (typeof detail === "object" && detail && "name" in detail ? detail.name ?? "" : ""),
          definition: term?.definition ?? "", aliasText: term?.aliases.join("\n") ?? "", aliases: [],
          category: term?.category ?? null, source: term?.source ?? null, note: term?.note ?? null,
        };
        this.error = ""; this.open = true;
      });
    },
    async save() {
      if (this.saving) return;
      this.saving = true; this.error = "";
      const payload: TermPayload = {
        name: this.form.name, definition: this.form.definition,
        aliases: this.form.aliasText.split(/[\n,]/).map((alias: string) => alias.trim()).filter(Boolean),
        category: this.form.category, source: this.form.source, note: this.form.note,
      };
      try {
        const term = this.id ? await api.updateTerm(this.id, payload) : await api.createTerm(payload);
        if (this.paperId) await api.linkTerm(term.id, this.paperId);
        this.open = false; emit("terms-changed"); emit("open-term", term); toast("术语已保存");
      } catch (error) { this.error = String(error); }
      finally { this.saving = false; }
    },
  });
});
