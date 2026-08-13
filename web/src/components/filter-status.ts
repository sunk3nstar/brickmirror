import Alpine from "alpinejs";
import { api } from "../api";
import { asAlpine, listStore, toast } from "../stores/list-store";

interface FilterStatusState {
  counts: { total: number; unread: number; reading: number; read: number };
  init(): void;
  loadCounts(): Promise<void>;
  setFilter(status: number | null): void;
}

Alpine.data("filterStatus", function (): AlpineData<FilterStatusState> {
  return asAlpine({
    counts: { total: 0, unread: 0, reading: 0, read: 0 },

    init() {
      this.loadCounts();
      this.$watch(
        () => listStore().papers,
        () => this.loadCounts()
      );
    },

    async loadCounts() {
      try {
        const papers = await api.getPapers({ limit: 0, offset: 0 }); // limit 0 = 无上限，统计全部文献
        this.counts = {
          total: papers.length,
          unread: papers.filter((p) => p.read_status === 0).length,
          reading: papers.filter((p) => p.read_status === 1).length,
          read: papers.filter((p) => p.read_status === 2).length,
        };
      } catch (e) {
        toast("加载统计失败：" + e, "error");
      }
    },

    setFilter(status: number | null) {
      listStore().readStatus = status;
    },
  });
});
