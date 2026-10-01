import {
  api,
  IngestCandidate,
  IngestCommitResult,
  IngestPreview,
  IngestStatus,
} from "../api";
import { toast } from "../stores/list-store";
import { emit, emitDataChanged } from "../utils";

// ---------------------------------------------------------------------------
// 收录 dry-run 预览的共享状态与流程：收录中心与 zotero 子面板经 withIngestPreview
// 合并进各自 Alpine.data。待确认列表由 app 持有并经「ingest-pending」广播，
// 这里只保存一份模块级快照，组件不再各自维护镜像。
// ---------------------------------------------------------------------------

/** 待确认条数口径：所有候选里「非疑似重复」的数量（与默认勾选一致） */
export function actionableCount(previews: IngestPreview[]): number {
  return previews.reduce(
    (sum, p) =>
      sum + p.candidates.filter((c) => c.status !== "duplicate").length,
    0
  );
}

let pendingSnapshot: IngestPreview[] = [];

window.addEventListener("brickmirror:ingest-pending", (e: Event) => {
  pendingSnapshot = (e as CustomEvent).detail as IngestPreview[];
});

/** 某源是否有待确认候选（收录中心左栏小圆点） */
export function hasPendingPreview(sourceId: number): boolean {
  return pendingSnapshot.some(
    (p) => p.source_id === sourceId && p.candidates.length > 0
  );
}

/** 取某源的待确认预览（sync 源免重复拉取的短路显示） */
export function pendingPreviewFor(
  sourceId: number
): IngestPreview | undefined {
  return pendingSnapshot.find((p) => p.source_id === sourceId);
}

export interface IngestPreviewSelection {
  preview: IngestPreview | null;
  selected: string[];
  result: IngestCommitResult | null;
  pulling: boolean;
  committing: boolean;
  showRejected: boolean;
  showStandaloneNotes: boolean;
  readonly selectedCount: number;
  readonly previewActionableCount: number;
  readonly rejectedCount: number;
  readonly newCount: number;
  readonly fillCount: number;
  readonly duplicateCount: number;
  /** 当前预览所属源；组件各自实现（无源可提交时返回 null） */
  previewSourceId(): number | null;
  countBy(status: IngestStatus): number;
  isCandidateSelected(externalId: string): boolean;
  toggleCandidate(externalId: string): void;
  applyPreview(preview: IngestPreview): void;
  commit(): Promise<void>;
  commitAll(): Promise<void>;
  doCommit(sourceId: number, selection: string[]): Promise<void>;
}

// previewSourceId 由使用方各自实现（收录中心看选中源，zotero 面板看自身 sourceId）
type IngestPreviewSelectionCore = Omit<IngestPreviewSelection, "previewSourceId">;

function ingestPreviewSelection(): IngestPreviewSelectionCore {
  return {
    preview: null as IngestPreview | null,
    selected: [] as string[],
    result: null as IngestCommitResult | null,
    pulling: false,
    committing: false,
    showRejected: false,
    showStandaloneNotes: false,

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

    get rejectedCount(): number {
      return this.preview?.rejected.length ?? 0;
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

    countBy(status: IngestStatus): number {
      return (
        this.preview?.candidates.filter(
          (c: IngestCandidate) => c.status === status
        ).length ?? 0
      );
    },

    isCandidateSelected(externalId: string): boolean {
      return this.selected.includes(externalId);
    },

    toggleCandidate(externalId: string): void {
      const idx = this.selected.indexOf(externalId);
      if (idx >= 0) {
        this.selected.splice(idx, 1);
      } else {
        this.selected.push(externalId);
      }
    },

    // 接受一份预览：默认勾选全部非「疑似重复」候选，并登记为待确认（同步角标）
    applyPreview(preview: IngestPreview): void {
      this.preview = preview;
      this.result = null;
      this.showRejected = false;
      this.showStandaloneNotes = false;
      this.selected = preview.candidates
        .filter((c: IngestCandidate) => c.status !== "duplicate")
        .map((c: IngestCandidate) => c.external_id);
      emit("ingest-preview", preview);
    },

    async commit(): Promise<void> {
      const sourceId = this.previewSourceId();
      if (sourceId === null || !this.preview) return;
      if (this.selected.length === 0) {
        toast("请至少勾选一条", "error");
        return;
      }
      await this.doCommit(sourceId, [...this.selected]);
    },

    async commitAll(): Promise<void> {
      const sourceId = this.previewSourceId();
      if (sourceId === null || !this.preview) return;
      const all = this.preview.candidates
        .filter((c: IngestCandidate) => c.status !== "duplicate")
        .map((c: IngestCandidate) => c.external_id);
      if (all.length === 0) {
        toast("没有可提交的条目", "error");
        return;
      }
      await this.doCommit(sourceId, all);
    },

    // 提交后不重新拉取：后端已在入库时推进游标。待确认列表由 app 听到
    // ingest-committed 后移除该源并重算广播，这里不再做本地记账。
    async doCommit(sourceId: number, selection: string[]): Promise<void> {
      this.committing = true;
      try {
        const result = await api.ingestCommit(sourceId, selection);
        this.result = result;
        this.preview = null;
        this.selected = [];
        toast(`已入库：新增 ${result.inserted}，填充 ${result.filled}`);
        emitDataChanged();
        emit("ingest-committed", sourceId);
      } catch (e) {
        toast("提交失败：" + e, "error");
      } finally {
        this.committing = false;
      }
    },
  };
}

// 把共享块合并进组件状态。不能用对象展开：展开会立即求值 getter 并拷走结果，
// 必须用属性描述符把访问器安装到组件对象上，求值时 this 才是组件。
export function withIngestPreview<T extends object>(
  state: T
): T & IngestPreviewSelection {
  return Object.defineProperties(
    state,
    Object.getOwnPropertyDescriptors(ingestPreviewSelection())
  ) as T & IngestPreviewSelection;
}
