import Alpine from "alpinejs";
import { api } from "../api";
import { activeLensId, asAlpine, listStore, toast } from "../stores/list-store";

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
        // 阅读状态统计随当前透镜过滤；列表数据（papers）变化时本函数会重新执行
        const papers = await api.getPapers({
          lens_id: activeLensId(),
          limit: 0,
          offset: 0,
        }); // limit 0 = 无上限，统计当前透镜下全部文献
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
