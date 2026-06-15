import Alpine from "alpinejs";
import { api } from "../api";
import { asAlpine, listStore, toast } from "../stores/list-store";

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
