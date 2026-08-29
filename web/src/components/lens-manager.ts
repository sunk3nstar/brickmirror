import Alpine from "alpinejs";
import { api, Lens } from "../api";
import { asAlpine, toast } from "../stores/list-store";

// 新建透镜且用户未选色时，按名称 hash 从色板取默认色
const LENS_PALETTE = [
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#06b6d4",
  "#f97316",
  "#6366f1",
];

function defaultColorFor(name: string): string {
  let h = 0;
  for (const ch of name) {
    h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return LENS_PALETTE[h % LENS_PALETTE.length];
}

const MAX_NAME_CHARS = 16; // 与后端 validate_lens_name 一致（按 chars 计）

interface LensManagerState {
  lenses: Lens[];
  palette: string[];
  newLensName: string;
  newLensColor: string; // 空串 = 未选色，创建时按名称 hash 取色
  editingId: number | null;
  editName: string;
  editColor: string;
  load(): Promise<void>;
  refresh(): Promise<void>;
  previewColor(): string;
  lensInitial(name: string): string;
  createLens(): Promise<void>;
  startEdit(lens: Lens): void;
  cancelEdit(): void;
  updateLens(): Promise<void>;
  deleteLens(lens: Lens): Promise<void>;
  notifyLensChange(): void;
}

Alpine.data("lensManager", function (): AlpineData<LensManagerState> {
  return asAlpine({
    lenses: [] as Lens[],
    palette: LENS_PALETTE,
    newLensName: "",
    newLensColor: "",
    editingId: null as number | null,
    editName: "",
    editColor: LENS_PALETTE[0],

    async load() {
      await this.refresh();
    },

    async refresh() {
      this.lenses = await api.listLenses();
    },

    // 新建表单色板预览：未选色时展示名称 hash 得到的默认色
    previewColor(): string {
      return this.newLensColor || defaultColorFor(this.newLensName || "透镜");
    },

    // 列表行镜片上的首字符（CJK 取首字，拉丁取首字母大写）
    lensInitial(name: string): string {
      const first = Array.from(name.trim())[0] ?? "?";
      return first.toUpperCase();
    },

    validateName(name: string): string | null {
      const trimmed = name.trim();
      if (!trimmed) return "透镜名称不能为空";
      if (Array.from(trimmed).length > MAX_NAME_CHARS)
        return `透镜名称不能超过 ${MAX_NAME_CHARS} 个字符`;
      return null;
    },

    async createLens() {
      const err = this.validateName(this.newLensName);
      if (err) {
        toast(err, "error");
        return;
      }
      const name = this.newLensName.trim();
      try {
        await api.createLens(name, this.newLensColor || defaultColorFor(name));
        this.newLensName = "";
        this.newLensColor = "";
        await this.refresh();
        this.notifyLensChange();
        toast("透镜已创建");
      } catch (e) {
        toast("创建透镜失败：" + e, "error");
      }
    },

    startEdit(lens: Lens) {
      this.editingId = lens.id;
      this.editName = lens.name;
      this.editColor = lens.color;
    },

    cancelEdit() {
      this.editingId = null;
      this.editName = "";
      this.editColor = LENS_PALETTE[0];
    },

    async updateLens() {
      if (!this.editingId) return;
      const err = this.validateName(this.editName);
      if (err) {
        toast(err, "error");
        return;
      }
      try {
        await api.updateLens(this.editingId, this.editName.trim(), this.editColor);
        this.cancelEdit();
        await this.refresh();
        this.notifyLensChange();
        toast("透镜已更新");
      } catch (e) {
        toast("更新透镜失败：" + e, "error");
      }
    },

    async deleteLens(lens: Lens) {
      if (
        !confirm(`确定删除透镜「${lens.name}」吗？文献不会被删除，仅移出该透镜。`)
      )
        return;
      try {
        await api.deleteLens(lens.id);
        if (this.editingId === lens.id) {
          this.cancelEdit();
        }
        await this.refresh();
        this.notifyLensChange();
        toast("透镜已删除");
      } catch (e) {
        toast("删除透镜失败：" + e, "error");
      }
    },

    // 成员关系可能变化：除刷新透镜列表外，同步刷新文献列表与标签计数
    notifyLensChange() {
      window.dispatchEvent(new CustomEvent("brickmirror:load-lenses"));
      window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
      window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
    },
  });
});
