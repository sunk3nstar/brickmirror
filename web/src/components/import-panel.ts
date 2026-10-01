import Alpine from "alpinejs";
import { api, ImportResult } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";
import { emitDataChanged } from "../utils";

interface ImportPanelState {
  content: string;
  importing: boolean;
  result: Pick<ImportResult, "total" | "imported" | "failed"> | null;
  doImport(): Promise<void>;
  importFromExample(): Promise<void>;
}

Alpine.data("importPanel", function (): AlpineData<ImportPanelState> {
  return asAlpine({
    content: "",
    importing: false,
    result: null,

    async doImport() {
      if (!this.content.trim()) return;
      this.importing = true;
      this.result = null;
      try {
        // 导入的文献归入当前活跃透镜（全景 = null，不归入任何透镜）
        const res = await api.importBibTeX(this.content, activeLensId());
        this.result = {
          total: res.total,
          imported: res.imported,
          failed: res.failed,
        };
        toast(`成功导入 ${res.imported} 篇文献`);
        emitDataChanged({ lenses: false });
        this.content = "";
      } catch (e) {
        toast("导入失败，请检查 BibTeX 内容：" + e, "error");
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
