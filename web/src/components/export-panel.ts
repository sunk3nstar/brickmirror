import Alpine from "alpinejs";
import { api, Paper } from "../api";
import { activeLensId, asAlpine, listStore, toast } from "../stores/list-store";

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
      window.addEventListener("brickmirror:refresh-export", () => this.refresh());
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
        this.output = await api.exportPapers(ids, this.format, activeLensId());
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
