import Alpine from "alpinejs";
import { asAlpine, listStore } from "../stores/list-store";

interface PaperListState {
  clickTimer: ReturnType<typeof setTimeout> | null;
  onCardClick(id: number): void;
  onCardDblClick(id: number): void;
  clearFilters(): void;
  statusDotClass(status: number): string;
  statusBarClass(status: number): string;
}

// 单击/双击区分：浏览器双击会先触发两次 click，用 250ms 延迟区分
const CLICK_DELAY = 250;

Alpine.data("paperList", function (): AlpineData<PaperListState> {
  return asAlpine({
    clickTimer: null as ReturnType<typeof setTimeout> | null,

    onCardClick(id: number) {
      if (this.clickTimer !== null) {
        // 双击的第二次 click：取消待执行的单击选中
        clearTimeout(this.clickTimer);
        this.clickTimer = null;
        return;
      }
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        window.dispatchEvent(
          new CustomEvent("brickmirror:select-paper", { detail: id })
        );
      }, CLICK_DELAY);
    },

    onCardDblClick(id: number) {
      if (this.clickTimer !== null) {
        clearTimeout(this.clickTimer);
        this.clickTimer = null;
      }
      window.dispatchEvent(new CustomEvent("brickmirror:edit-paper", { detail: id }));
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
