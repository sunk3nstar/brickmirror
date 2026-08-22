import Alpine from "alpinejs";
import { api, Paper, PaperRelation, RelationView } from "../api";
import { asAlpine, toast } from "../stores/list-store";

interface PaperRelationsState {
  paperId: number | null;
  relations: RelationView;
  allPapers: Paper[];
  targetId: string;
  relationType: "cites" | "custom";
  customName: string;
  isDirected: boolean;
  loading: boolean;
  init(): void;
  loadAllPapers(): Promise<void>;
  load(paperId: number): Promise<void>;
  createRelation(): Promise<void>;
  deleteRelation(id: number): Promise<void>;
  relationLabel(relation: PaperRelation, direction: "outgoing" | "incoming"): string;
}

Alpine.data("paperRelations", function (): AlpineData<PaperRelationsState> {
  return asAlpine({
    paperId: null as number | null,
    relations: { outgoing: [] as PaperRelation[], incoming: [] as PaperRelation[] },
    allPapers: [] as Paper[],
    targetId: "",
    relationType: "cites" as "cites" | "custom",
    customName: "",
    isDirected: false,
    loading: false,

    init() {
      this.loadAllPapers();
      window.addEventListener("brickmirror:load-relations", (e: Event) => {
        const id = (e as CustomEvent).detail as number;
        this.load(id);
      });
    },

    async loadAllPapers() {
      try {
        this.allPapers = await api.getPapers({ limit: 0, offset: 0 }); // limit 0 = 无上限，目标文献下拉需全部
      } catch (e) {
        toast("加载文献列表失败：" + e, "error");
      }
    },

    async load(paperId: number) {
      this.paperId = paperId;
      this.loading = true;
      try {
        this.relations = await api.getRelations(paperId);
      } catch (e) {
        toast("加载关系失败：" + e, "error");
        this.relations = { outgoing: [], incoming: [] };
      } finally {
        this.loading = false;
      }
    },

    async createRelation() {
      if (!this.paperId || !this.targetId) {
        toast("请选择目标文献", "error");
        return;
      }

      const targetId = parseInt(this.targetId, 10);
      if (Number.isNaN(targetId)) {
        toast("目标文献无效", "error");
        return;
      }
      if (this.paperId === targetId) {
        toast("不能将文献与自身建立关系", "error");
        return;
      }

      const type = this.relationType;
      const displayName = type === "custom" ? this.customName.trim() || "自定义" : undefined;
      const isDirected = type === "custom" ? this.isDirected : undefined;

      try {
        await api.createRelation(this.paperId, targetId, type, displayName, isDirected);
        toast("关系已添加");
        this.targetId = "";
        this.customName = "";
        this.isDirected = false;
        if (this.paperId) {
          await this.load(this.paperId);
        }
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
      } catch (e) {
        toast("添加关系失败：" + e, "error");
      }
    },

    async deleteRelation(id: number) {
      if (!confirm("确定删除此关系吗？")) return;
      try {
        await api.deleteRelation(id);
        toast("关系已删除");
        if (this.paperId) {
          await this.load(this.paperId);
        }
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
      } catch (e) {
        toast("删除关系失败：" + e, "error");
      }
    },

    relationLabel(relation: PaperRelation, direction: "outgoing" | "incoming"): string {
      if (relation.relation_type === "cites") {
        return direction === "outgoing" ? "引用" : "被引用";
      }
      const name = relation.display_name?.trim() || "相关";
      if (!relation.is_directed) {
        return name;
      }
      return direction === "outgoing" ? name : `被${name}`;
    },
  });
});
