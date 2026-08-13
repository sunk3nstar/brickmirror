import Alpine from "alpinejs";
import { api, Paper, PaperQuery } from "../api";

interface ListStore {
  papers: Paper[];
  loading: boolean;
  keyword: string;
  sortBy: string;
  sortOrder: string;
  selectedTags: number[];
  tagMode: "any" | "all";
  readStatus: number | null;
  query(): PaperQuery;
  load(): Promise<void>;
  refresh(): Promise<void>;
}

export function asAlpine<T>(data: T): AlpineData<T> {
  return data as unknown as AlpineData<T>;
}

export function listStore(): ListStore {
  return Alpine.store<ListStore>("list");
}

export function toast(message: string, type: "info" | "error" = "info") {
  window.dispatchEvent(
    new CustomEvent("toast", { detail: { message, type } })
  );
}

Alpine.store(
  "list",
  asAlpine({
    papers: [] as Paper[],
    loading: false,
    keyword: "",
    sortBy: "updated_at",
    sortOrder: "desc",
    selectedTags: [] as number[],
    tagMode: "any" as "any" | "all",
    readStatus: null as number | null,

    query(): PaperQuery {
      return {
        keyword: this.keyword || undefined,
        tag_ids: this.selectedTags.length ? this.selectedTags : undefined,
        tag_mode: this.tagMode,
        read_status: this.readStatus ?? undefined,
        sort_by: this.sortBy,
        sort_order: this.sortOrder,
        limit: 0, // 0 = 无上限，后端 LIMIT -1 返回全部
        offset: 0,
      };
    },

    async load() {
      this.loading = true;
      try {
        this.papers = await api.getPapers(this.query());
      } catch (e) {
        toast("加载文献失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    refresh() {
      return this.load();
    },
  }) as ListStore
);
