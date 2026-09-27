import Alpine from "alpinejs";
import { open } from "@tauri-apps/plugin-dialog";
import {
  api,
  IngestCandidate,
  IngestCommitResult,
  IngestPreview,
  IngestStatus,
  ZoteroCollection,
} from "../api";
import { activeLensId, asAlpine, toast } from "../stores/list-store";
import {
  actionableCount,
  ingestStatusClass,
  ingestStatusLabel,
  ZoteroSourceInfo,
} from "./ingest-center";

// 收录中心内的 Zotero 源子面板：集合树选择 + dry-run 预览 + 提交入库。
// 集合勾选持久化到 localStorage（键 brickmirror-zotero-collections-<sourceId>），
// 下次打开同一源时优先沿用上次勾选，其次回退到源配置里的 collection_ids。
interface ZoteroSourcePanelState {
  sourceId: number;
  path: string;
  collections: ZoteroCollection[];
  selectedCollectionIds: number[];
  recursive: boolean;
  loading: boolean;
  pulling: boolean;
  committing: boolean;
  preview: IngestPreview | null;
  selected: string[];
  result: IngestCommitResult | null;
  showRejected: boolean;
  showStandaloneNotes: boolean;
  // app 广播的待确认预览镜像：提交后用于计算剩余角标数
  pendingPreviews: IngestPreview[];
  // 派生状态
  selectedCount: number;
  previewActionableCount: number;
  newCount: number;
  fillCount: number;
  duplicateCount: number;
  rejectedCount: number;
  standaloneNoteCount: number;
  init(): void;
  persistenceKey(): string;
  readPersisted(): number[] | null;
  persistSelection(): void;
  activate(info: ZoteroSourceInfo): void;
  chooseFile(): Promise<void>;
  loadCollections(quiet?: boolean): Promise<void>;
  toggleCollection(id: number): void;
  isSelected(id: number): boolean;
  collectionLevel(id: number): number;
  pull(): Promise<void>;
  toggleCandidate(externalId: string): void;
  isCandidateSelected(externalId: string): boolean;
  countBy(status: IngestStatus): number;
  statusLabel(status: IngestStatus): string;
  statusClass(status: IngestStatus): string;
  commit(): Promise<void>;
  commitAll(): Promise<void>;
  doCommit(selection: string[]): Promise<void>;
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

  return asAlpine({
    sourceId: initial.sourceId,
    path: initial.path,
    collections: [] as ZoteroCollection[],
    selectedCollectionIds: [] as number[],
    recursive: initial.recursive,
    loading: false,
    pulling: false,
    committing: false,
    preview: null as IngestPreview | null,
    selected: [] as string[],
    result: null as IngestCommitResult | null,
    showRejected: false,
    showStandaloneNotes: false,
    pendingPreviews: [] as IngestPreview[],

    get selectedCount(): number {
      return this.selected.length;
    },

    get previewActionableCount(): number {
      return (
        this.preview?.candidates.filter(
          (c: IngestCandidate) => c.status !== "duplicate"
        ).length ?? 0
      );
    },

    get newCount(): number {
      return this.countBy("new");
    },

    get fillCount(): number {
      return this.countBy("fill");
    },

    get duplicateCount(): number {
      return this.countBy("duplicate");
    },

    get rejectedCount(): number {
      return this.preview?.rejected.length ?? 0;
    },

    get standaloneNoteCount(): number {
      return this.preview?.standalone_notes.length ?? 0;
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
      // 镜像 app 的待确认预览，供提交后计算剩余角标数
      window.addEventListener("brickmirror:ingest-pending", (e: Event) => {
        this.pendingPreviews = (e as CustomEvent).detail as IngestPreview[];
      });
      window.dispatchEvent(
        new CustomEvent("brickmirror:request-ingest-pending")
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
      try {
        const selected = await open({
          multiple: false,
          directory: false,
          filters: [{ name: "SQLite", extensions: ["sqlite"] }],
        });
        if (selected && typeof selected === "string") {
          this.path = selected;
          this.collections = [];
          this.preview = null;
        }
      } catch (e) {
        toast("选择文件失败：" + e, "error");
      }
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

    // dry-run 拉取：不写库，结果交给本面板渲染（同时派发事件让左栏点亮小圆点）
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
        this.preview = preview;
        this.result = null;
        this.showRejected = false;
        this.showStandaloneNotes = false;
        // 默认勾选全部非「疑似重复」候选
        this.selected = preview.candidates
          .filter((c) => c.status !== "duplicate")
          .map((c) => c.external_id);
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-preview", { detail: preview })
        );
        if (preview.candidates.length === 0 && preview.rejected.length === 0) {
          toast("没有新条目");
        }
      } catch (e) {
        toast("拉取失败：" + e, "error");
      } finally {
        this.pulling = false;
      }
    },

    toggleCandidate(externalId: string) {
      const idx = this.selected.indexOf(externalId);
      if (idx >= 0) {
        this.selected.splice(idx, 1);
      } else {
        this.selected.push(externalId);
      }
    },

    isCandidateSelected(externalId: string): boolean {
      return this.selected.includes(externalId);
    },

    countBy(status: IngestStatus): number {
      return (
        this.preview?.candidates.filter(
          (c: IngestCandidate) => c.status === status
        ).length ?? 0
      );
    },

    statusLabel(status: IngestStatus): string {
      return ingestStatusLabel(status);
    },

    statusClass(status: IngestStatus): string {
      return ingestStatusClass(status);
    },

    async commit() {
      if (this.selected.length === 0) {
        toast("请至少勾选一条", "error");
        return;
      }
      await this.doCommit([...this.selected]);
    },

    async commitAll() {
      if (!this.preview) return;
      const all = this.preview.candidates
        .filter((c: IngestCandidate) => c.status !== "duplicate")
        .map((c: IngestCandidate) => c.external_id);
      if (all.length === 0) {
        toast("没有可提交的条目", "error");
        return;
      }
      await this.doCommit(all);
    },

    async doCommit(selection: string[]) {
      this.committing = true;
      try {
        const result = await api.ingestCommit(this.sourceId, selection);
        this.result = result;
        // 提交后不重新拉取：后端已在入库时推进游标
        this.preview = null;
        this.selected = [];
        toast(`已入库：新增 ${result.inserted}，填充 ${result.filled}`);
        window.dispatchEvent(new CustomEvent("brickmirror:load-tags"));
        window.dispatchEvent(new CustomEvent("brickmirror:load-lenses"));
        window.dispatchEvent(new CustomEvent("brickmirror:refresh-list"));
        // 通知 app 更新角标（app 会重算并广播最新待确认预览）
        const remaining = actionableCount(
          this.pendingPreviews.filter(
            (p: IngestPreview) => p.source_id !== this.sourceId
          )
        );
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-pending-changed", {
            detail: remaining,
          })
        );
        window.dispatchEvent(
          new CustomEvent("brickmirror:ingest-committed", {
            detail: this.sourceId,
          })
        );
      } catch (e) {
        toast("提交失败：" + e, "error");
      } finally {
        this.committing = false;
      }
    },
  });
}

Alpine.data("zoteroSourcePanel", zoteroSourcePanel);
