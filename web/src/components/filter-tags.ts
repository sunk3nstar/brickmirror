import Alpine from "alpinejs";
import { api, Tag } from "../api";
import { activeLensId, asAlpine, listStore } from "../stores/list-store";

interface FilterTagsState {
  tags: Tag[];
  init(): void;
  load(): Promise<void>;
  toggleTag(id: number): void;
  openTagManager(): void;
}

Alpine.data("filterTags", function (): AlpineData<FilterTagsState> {
  return asAlpine({
    tags: [] as Tag[],

    init() {
      this.load();
      window.addEventListener("brickmirror:load-tags", () => this.load());
    },

    // 侧边栏标签列表随当前透镜过滤（lens-changed 后由 brickmirror:load-tags 触发重载）
    async load() {
      this.tags = await api.listTags(activeLensId());
    },

    toggleTag(id: number) {
      const selected = listStore().selectedTags;
      const idx = selected.indexOf(id);
      if (idx >= 0) {
        selected.splice(idx, 1);
      } else {
        selected.push(id);
      }
    },

    openTagManager() {
      window.dispatchEvent(new CustomEvent("brickmirror:open-tag-manager"));
    },
  });
});
