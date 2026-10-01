import Alpine from "alpinejs";
import { asAlpine, listStore } from "../stores/list-store";
import { CLICK_DELAY_MS, createClickScheduler, emit } from "../utils";

interface PaperListState {
  onCardClick(id: number): void;
  onCardDblClick(id: number): void;
  clearFilters(): void;
  statusDotClass(status: number): string;
  statusBarClass(status: number): string;
}

const clicks = createClickScheduler({ delayMs: CLICK_DELAY_MS });

Alpine.data("paperList", function (): AlpineData<PaperListState> {
  return asAlpine({
    onCardClick(id: number) {
      clicks.onClick(() => emit("select-paper", id));
    },

    onCardDblClick(id: number) {
      clicks.onDoubleClick(() => emit("edit-paper", id));
    },

    // 空状态“清除筛选条件”：重置后由 $watch 自动刷新列表
    clearFilters() {
      const store = listStore();
      store.keyword = "";
      store.selectedTags = [];
      store.readStatus = null;
    },

    // 阅读状态边注：未读=淡点 / 在读=accent / 已读=success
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
