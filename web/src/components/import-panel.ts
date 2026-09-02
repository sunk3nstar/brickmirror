import Alpine from "alpinejs";
import { api } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";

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
        // 导入的文献归入当前活跃透镜（全景 = null，不归入任何透镜）
        const res = await api.importBibTeX(this.content, activeLensId());
        this.result = {
          total: res.total,
          imported: res.imported,
          failed: res.failed,
        };
        toast(`成功导入 ${res.imported} 篇文献`);
        window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
        window.dispatchEvent(new CustomEvent("brickmirror:load-lenses"));
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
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
