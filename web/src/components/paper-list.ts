import Alpine from "alpinejs";
import { api } from "../api";
import { asAlpine, listStore, toast } from "../stores/list-store";

interface PaperListState {
  editPaper(id: number): void;
  deletePaper(id: number): Promise<void>;
  clearFilters(): void;
  statusDotClass(status: number): string;
  statusBarClass(status: number): string;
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

    // 空状态“清除筛选条件”：重置后由 $watch 自动刷新列表
    clearFilters() {
      const store = listStore();
      store.keyword = "";
      store.selectedTags = [];
      store.readStatus = null;
    },

    // 阅读状态边注（M2 签名）：未读=淡点 / 在读=accent / 已读=success
    statusDotClass(status: number): string {
      return ["bg-muted/40", "bg-accent", "bg-success"][status] ?? "bg-muted/40";
    },

    statusBarClass(status: number): string {
      return (
        ["bg-muted/20", "bg-accent/50", "bg-success/60"][status] ??
        "bg-muted/20"
      );
    },
  });
});
