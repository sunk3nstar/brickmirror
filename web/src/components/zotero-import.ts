import Alpine from "alpinejs";
import { open } from "@tauri-apps/plugin-dialog";
import { api, ZoteroCollection, ZoteroImportPreview } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";

interface ZoteroImportState {
  path: string;
  collections: ZoteroCollection[];
  selectedCollectionIds: number[];
  recursive: boolean;
  loading: boolean;
  preview: ZoteroImportPreview | null;
  importing: boolean;
  result: { total: number; imported: number; failed: number } | null;
  showDuplicates: boolean;
  showStandaloneNotes: boolean;
  init(): void;
  chooseFile(): Promise<void>;
  loadCollections(): Promise<void>;
  toggleCollection(id: number): void;
  isSelected(id: number): boolean;
  collectionLevel(id: number): number;
  previewImport(): Promise<void>;
  doImport(skipDuplicates: boolean): Promise<void>;
  closeDialogs(): void;
}

Alpine.data("zoteroImport", function (): AlpineData<ZoteroImportState> {
  return asAlpine({
    path: "",
    collections: [] as ZoteroCollection[],
    selectedCollectionIds: [] as number[],
    recursive: true,
    loading: false,
    preview: null as ZoteroImportPreview | null,
    importing: false,
    result: null as { total: number; imported: number; failed: number } | null,
    showDuplicates: false,
    showStandaloneNotes: false,

    init() {
      // 面板打开时重置状态
      this.path = "";
      this.collections = [];
      this.selectedCollectionIds = [];
      this.preview = null;
      this.result = null;
      this.showDuplicates = false;
      this.showStandaloneNotes = false;
    },

    async chooseFile() {
      try {
        const selected = await open({
          multiple: false,
          directory: false,
          filters: [{ name: "SQLite", extensions: ["sqlite"] }],
        });
        if (selected && typeof selected === "string") {
          this.path = selected;
        }
      } catch (e) {
        toast("选择文件失败：" + e, "error");
      }
    },

    async loadCollections() {
      if (!this.path.trim()) {
        toast("请先填写 Zotero 数据库路径", "error");
        return;
      }
      this.loading = true;
      try {
        this.collections = await api.zoteroListCollections(this.path.trim());
        this.selectedCollectionIds = [];
        this.preview = null;
        this.result = null;
        toast(`已读取 ${this.collections.length} 个集合`);
      } catch (e) {
        toast("读取集合失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    toggleCollection(id: number) {
      const idx = this.selectedCollectionIds.indexOf(id);
      if (idx >= 0) {
        this.selectedCollectionIds.splice(idx, 1);
      } else {
        this.selectedCollectionIds.push(id);
      }
    },

    isSelected(id: number): boolean {
      return this.selectedCollectionIds.includes(id);
    },

    collectionLevel(id: number): number {
      const collections: ZoteroCollection[] = this.collections;
      let level = 0;
      let current = collections.find((c) => c.id === id);
      const visited = new Set<number>();
      while (current && current.parent_id !== null && !visited.has(current.id)) {
        visited.add(current.id);
        level++;
        current = collections.find((c) => c.id === current!.parent_id);
      }
      return level;
    },

    async previewImport() {
      if (!this.path.trim()) {
        toast("请先填写 Zotero 数据库路径", "error");
        return;
      }
      if (this.selectedCollectionIds.length === 0) {
        toast("请至少选择一个集合", "error");
        return;
      }
      this.loading = true;
      try {
        this.preview = await api.zoteroPreviewImport(
          this.path.trim(),
          this.selectedCollectionIds,
          this.recursive
        );
        this.result = null;
        this.showDuplicates = this.preview.duplicates.length > 0;
        this.showStandaloneNotes = this.preview.standalone_notes.length > 0;
      } catch (e) {
        toast("预览失败：" + e, "error");
      } finally {
        this.loading = false;
      }
    },

    async doImport(skipDuplicates: boolean) {
      if (!this.path.trim() || this.selectedCollectionIds.length === 0) return;
      this.importing = true;
      this.closeDialogs();
      try {
        // 导入的文献归入当前活跃透镜（全景 = null，不归入任何透镜）
        const res = await api.zoteroImport(
          this.path.trim(),
          this.selectedCollectionIds,
          this.recursive,
          skipDuplicates,
          activeLensId()
        );
        this.result = {
          total: res.total,
          imported: res.imported,
          failed: res.failed,
        };
        toast(`成功导入 ${res.imported} 篇文献`);
        window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
        window.dispatchEvent(new CustomEvent("brickmirror:load-lenses"));
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
      } catch (e) {
        toast("导入失败，请确认 Zotero 已关闭且路径正确：" + e, "error");
      } finally {
        this.importing = false;
      }
    },

    closeDialogs() {
      this.showDuplicates = false;
      this.showStandaloneNotes = false;
    },
  });
});
