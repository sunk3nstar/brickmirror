import Alpine from "alpinejs";
import { api, Tag } from "../api";
import { asAlpine, toast } from "../stores/list-store";

interface TagManagerState {
  tags: Tag[];
  newTagName: string;
  newTagColor: string;
  editingId: number | null;
  editName: string;
  editColor: string;
  load(): Promise<void>;
  refresh(): Promise<void>;
  createTag(): Promise<void>;
  startEdit(tag: Tag): void;
  cancelEdit(): void;
  updateTag(): Promise<void>;
  deleteTag(id: number): Promise<void>;
}

Alpine.data("tagManager", function (): AlpineData<TagManagerState> {
  return asAlpine({
    tags: [] as Tag[],
    newTagName: "",
    newTagColor: "#3b82f6",
    editingId: null as number | null,
    editName: "",
    editColor: "#3b82f6",

    async load() {
      await this.refresh();
    },

    async refresh() {
      // 标签管理面向全局标签实体，不随透镜过滤
      this.tags = await api.listTags(null);
    },

    async createTag() {
      if (!this.newTagName.trim()) return;
      try {
        await api.createTag(this.newTagName.trim(), this.newTagColor);
        this.newTagName = "";
        await this.refresh();
        this.notifyTagChange();
        toast("标签已创建");
      } catch (e) {
        toast("创建标签失败：" + e, "error");
      }
    },

    startEdit(tag: Tag) {
      this.editingId = tag.id;
      this.editName = tag.name;
      this.editColor = tag.color;
    },

    cancelEdit() {
      this.editingId = null;
      this.editName = "";
      this.editColor = "#3b82f6";
    },

    async updateTag() {
      if (!this.editingId || !this.editName.trim()) return;
      try {
        await api.updateTag(this.editingId, this.editName.trim(), this.editColor);
        this.editingId = null;
        this.editName = "";
        this.editColor = "#3b82f6";
        await this.refresh();
        this.notifyTagChange();
        toast("标签已更新");
      } catch (e) {
        toast("更新标签失败：" + e, "error");
      }
    },

    async deleteTag(id: number) {
      if (!confirm("确定删除此标签吗？")) return;
      try {
        await api.deleteTag(id);
        if (this.editingId === id) {
          this.cancelEdit();
        }
        await this.refresh();
        this.notifyTagChange();
        toast("标签已删除");
      } catch (e) {
        toast("删除标签失败：" + e, "error");
      }
    },

    notifyTagChange() {
      window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
      window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
    },
  });
});
