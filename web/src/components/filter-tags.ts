import Alpine from "alpinejs";
import { api, Tag } from "../api";
import { asAlpine, listStore } from "../stores/list-store";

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

    async load() {
      this.tags = await api.listTags();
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
