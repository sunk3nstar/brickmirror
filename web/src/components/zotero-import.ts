import Alpine from "alpinejs";
import { api, IngestStatus, ZoteroCollection } from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";
import { pickZoteroDb } from "../utils";
import {
  ingestStatusClass,
  ingestStatusLabel,
  ZoteroSourceInfo,
} from "./ingest-center";
import { IngestPreviewSelection, withIngestPreview } from "./ingest-preview";

// 收录中心内的 Zotero 源子面板：集合树选择 + dry-run 预览 + 提交入库。
// 集合勾选持久化到 localStorage（键 brickmirror-zotero-collections-<sourceId>），
// 下次打开同一源时优先沿用上次勾选，其次回退到源配置里的 collection_ids。
interface ZoteroSourcePanelState extends IngestPreviewSelection {
  sourceId: number;
  path: string;
  collections: ZoteroCollection[];
  selectedCollectionIds: number[];
  recursive: boolean;
  loading: boolean;
  readonly standaloneNoteCount: number;
  init(): void;
  persistenceKey(): string;
  readPersisted(): number[] | null;
  persistSelection(): void;
  activate(info: ZoteroSourceInfo): void;
  chooseFile(): Promise<void>;
  loadCollections(quiet?: boolean): Promise<void>;
  toggleCollection(id: number): void;
  /** 集合勾选（候选勾选走共享的 isCandidateSelected / toggleCandidate） */
  isSelected(id: number): boolean;
  collectionLevel(id: number): number;
  pull(): Promise<void>;
  statusLabel(status: IngestStatus): string;
  statusClass(status: IngestStatus): string;
}

function zoteroSourcePanel(
  opts?: ZoteroSourceInfo
): AlpineData<ZoteroSourcePanelState> {
  const initial: ZoteroSourceInfo = {
    sourceId: opts?.sourceId ?? 0,
    path: opts?.path ?? "",
    collectionIds: opts?.collectionIds ?? [],
    recursive: opts?.recursive ?? true,
  };

  // 先存中间变量：若直接嵌进 asAlpine，返回位推断会把上下文类型灌进 withIngestPreview
  const state = withIngestPreview({
    sourceId: initial.sourceId,
    path: initial.path,
    collections: [] as ZoteroCollection[],
    selectedCollectionIds: [] as number[],
    recursive: initial.recursive,
    loading: false,

    get standaloneNoteCount(): number {
      return this.preview?.standalone_notes.length ?? 0;
    },

    previewSourceId(): number | null {
      return this.sourceId;
    },

    init() {
      // localStorage 优先，其次源配置里的 collection_ids
      const stored = this.readPersisted();
      this.selectedCollectionIds = stored ?? [...initial.collectionIds];
      // 同一子面板实例上连续切换 zotero 源（x-if 不会重建）时，由该事件重新指向
      window.addEventListener(
        "brickmirror:ingest-source-activated",
        (e: Event) => {
          this.activate((e as CustomEvent).detail as ZoteroSourceInfo);
        }
      );
      // 路径已配置时静默预读集合，省一次点击
      if (this.path.trim()) void this.loadCollections(true);
    },

    persistenceKey(): string {
      return `brickmirror-zotero-collections-${this.sourceId}`;
    },

    readPersisted(): number[] | null {
      try {
        const raw = localStorage.getItem(this.persistenceKey());
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return null;
        return parsed.filter((v): v is number => typeof v === "number");
      } catch {
        return null;
      }
    },

    persistSelection() {
      try {
        localStorage.setItem(
          this.persistenceKey(),
          JSON.stringify(this.selectedCollectionIds)
        );
      } catch {
        // 隐私模式等写入失败时忽略
      }
    },

    // 切到另一个 zotero 源：重置预览并恢复该源自己的持久化勾选
    activate(info: ZoteroSourceInfo) {
      if (info.sourceId === this.sourceId) return;
      this.sourceId = info.sourceId;
      this.path = info.path;
      this.recursive = info.recursive;
      this.collections = [];
      this.preview = null;
      this.result = null;
      this.selected = [];
      this.showRejected = false;
      this.showStandaloneNotes = false;
      const stored = this.readPersisted();
      this.selectedCollectionIds = stored ?? [...info.collectionIds];
      if (this.path.trim()) void this.loadCollections(true);
    },

    // 备用：临时挑选数据库文件（源配置的持久修改走「设置 → 数据源」）
    async chooseFile() {
      // 用户取消与对话框失败都返回 null；失败 toast 由 pickZoteroDb 负责
      const selected = await pickZoteroDb();
      if (selected === null) return;
      this.path = selected;
      this.collections = [];
      this.preview = null;
    },

    async loadCollections(quiet = false) {
      if (!this.path.trim()) {
        if (!quiet) {
          toast("Zotero 数据库路径为空，请在「设置 → 数据源」中配置", "error");
        }
        return;
      }
      this.loading = true;
      try {
        this.collections = await api.zoteroListCollections(this.path.trim());
        this.preview = null;
        this.result = null;
        this.showRejected = false;
        this.showStandaloneNotes = false;
        // 丢弃已不存在的集合勾选（集合被删或换了数据库）
        const valid = new Set(
          this.collections.map((c: ZoteroCollection) => c.id)
        );
        this.selectedCollectionIds = this.selectedCollectionIds.filter(
          (id: number) => valid.has(id)
        );
        if (!quiet) toast(`已读取 ${this.collections.length} 个集合`);
      } catch (e) {
        if (!quiet) toast("读取集合失败：" + e, "error");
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
      this.selectedCollectionIds = [...this.selectedCollectionIds];
      this.persistSelection();
      // 集合范围变了，旧预览作废
      this.preview = null;
      this.selected = [];
    },

    isSelected(id: number): boolean {
      return this.selectedCollectionIds.includes(id);
    },

    collectionLevel(id: number): number {
      const collections: ZoteroCollection[] = this.collections;
      const visited = new Set<number>();
      let level = 0;
      let current = collections.find((c) => c.id === id);
      while (
        current &&
        current.parent_id !== null &&
        !visited.has(current.id)
      ) {
        visited.add(current.id);
        level++;
        const parentId = current.parent_id;
        current = collections.find((c) => c.id === parentId);
      }
      return level;
    },

    // dry-run 拉取：不写库；applyPreview 渲染结果、默认勾选非重复候选，
    // 并登记为待确认预览（app 并入列表，点亮左栏小圆点）
    async pull() {
      if (!this.path.trim()) {
        toast("Zotero 数据库路径为空，请在「设置 → 数据源」中配置", "error");
        return;
      }
      if (this.selectedCollectionIds.length === 0) {
        toast("请至少选择一个集合", "error");
        return;
      }
      this.pulling = true;
      this.persistSelection();
      try {
        const preview = await api.ingestPull(this.sourceId, {
          collectionIds: this.selectedCollectionIds,
          recursive: this.recursive,
          lensId: activeLensId(),
        });
        this.applyPreview(preview);
        if (preview.candidates.length === 0 && preview.rejected.length === 0) {
          toast("没有新条目");
        }
      } catch (e) {
        toast("拉取失败：" + e, "error");
      } finally {
        this.pulling = false;
      }
    },

    statusLabel(status: IngestStatus): string {
      return ingestStatusLabel(status);
    },

    statusClass(status: IngestStatus): string {
      return ingestStatusClass(status);
    },
  });
  return asAlpine(state);
}

Alpine.data("zoteroSourcePanel", zoteroSourcePanel);
