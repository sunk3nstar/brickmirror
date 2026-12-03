import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";

export interface Tag {
  id: number;
  name: string;
  color: string;
  created_at: string;
}

// 透镜（Lens）：与 tag 正交的可见性过滤维度；lensId 为 null 表示「全景」（不过滤）
export interface Lens {
  id: number;
  name: string;
  color: string;
  created_at: string;
  paper_count: number;
}

export interface Term {
  id: number;
  name: string;
  definition: string;
  aliases: string[];
  category: string | null;
  source: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface TermPayload {
  name: string;
  definition: string;
  aliases: string[];
  category: string | null;
  source: string | null;
  note: string | null;
}

export interface Paper {
  id: number;
  title: string;
  authors: string | null;
  editors: string | null;
  year: number | null;
  item_type: string;
  container_title: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  doi: string | null;
  isbn: string | null;
  url: string | null;
  abstract_text: string | null;
  publisher: string | null;
  place: string | null;
  edition: string | null;
  institution: string | null;
  read_status: number;
  notes: string | null;
  source: string | null;
  external_id: string | null;
  ingested_at: string | null;
  created_at: string;
  updated_at: string;
  tags: Tag[];
  lens_ids: number[];
}

export interface PaperQuery {
  keyword?: string;
  tag_ids?: number[];
  tag_mode?: "any" | "all";
  lens_id?: number | null;
  read_status?: number | null;
  sort_by?: string;
  sort_order?: string;
  limit?: number;
  offset?: number;
}

export interface ImportResult {
  total: number;
  imported: number;
  failed: number;
  papers: Paper[];
}

export interface PaperRelation {
  id: number;
  source_paper_id: number;
  target_paper_id: number;
  relation_type: string;
  display_name: string | null;
  is_directed: boolean;
  created_at: string;
  source_title: string;
  target_title: string;
}

export interface RelationView {
  outgoing: PaperRelation[];
  incoming: PaperRelation[];
}

export interface StorageInfo {
  data_dir: string;
  db_path: string;
  is_custom: boolean;
}

export interface DataDirCheck {
  same_as_current: boolean;
  has_db: boolean;
  db_valid: boolean;
  creatable: boolean;
}

export interface PaperFormData {
  title: string;
  authors: string;
  editors: string;
  year: string;
  item_type: string;
  container_title: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  isbn: string;
  url: string;
  abstract_text: string;
  publisher: string;
  place: string;
  edition: string;
  institution: string;
  read_status: string;
  notes: string;
  tag_ids: number[];
  lens_ids: number[];
}

export interface ZoteroCollection {
  id: number;
  name: string;
  parent_id: number | null;
}

// 收录来源（数据源）：kind 决定通道，config 为通道私有配置
export interface IngestSource {
  id: number;
  name: string;
  kind: "sync" | "zotero";
  config: Record<string, unknown>;
  cursor: string | null;
  enabled: boolean;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SaveIngestSource {
  id?: number | null;
  name: string;
  kind: "sync" | "zotero";
  config: Record<string, unknown>;
  enabled: boolean;
}

// dry-run 逐条判定：new = 新建；fill = 命中同一实体、将填充缺失字段；
// duplicate = 指纹疑似重复（可能是 preprint/正式版两版），默认跳过
export type IngestStatus = "new" | "fill" | "duplicate";

export interface IngestCandidate {
  external_id: string;
  title: string;
  authors: string | null;
  year: number | null;
  status: IngestStatus;
  reason: string | null;
  target_paper_id: number | null;
  target_title: string | null;
}

export interface RejectedItem {
  external_id: string | null;
  title: string | null;
  reason: string;
}

export interface IngestPreview {
  source_id: number;
  source_name: string;
  provider: string;
  total: number;
  candidates: IngestCandidate[];
  rejected: RejectedItem[];
  standalone_notes: string[];
}

export interface IngestCommitResult {
  source_id: number;
  inserted: number;
  filled: number;
  skipped: number;
  failed: number;
  papers: Paper[];
  cursor: string | null;
}

export type WindowControlsHint = "tiling" | "stacking";

export const api = {
  async getPapers(query: PaperQuery): Promise<Paper[]> {
    return invoke("get_papers", { query });
  },

  async getPaper(id: number): Promise<Paper> {
    return invoke("get_paper", { id });
  },

  async createPaper(paper: Partial<PaperFormData>): Promise<Paper> {
    return invoke("create_paper", { payload: normalizePaper(paper) });
  },

  async updatePaper(id: number, paper: Partial<PaperFormData>): Promise<Paper> {
    return invoke("update_paper", { id, payload: normalizePaper(paper) });
  },

  // 仅更新笔记：绕过 normalizePaper，避免 read_status 等字段被默认值覆盖
  async updateNotes(id: number, notes: string): Promise<Paper> {
    return invoke("update_paper", { id, payload: { notes } });
  },

  async deletePaper(id: number): Promise<void> {
    return invoke("delete_paper", { id });
  },

  async listTags(lensId: number | null): Promise<Tag[]> {
    return invoke("list_tags", { lensId });
  },

  async createTag(name: string, color: string): Promise<Tag> {
    return invoke("create_tag", { payload: { name, color } });
  },

  async updateTag(id: number, name: string, color: string): Promise<Tag> {
    return invoke("update_tag", { id, payload: { name, color } });
  },

  async deleteTag(id: number): Promise<void> {
    return invoke("delete_tag", { id });
  },

  async listTerms(keyword = "", category = ""): Promise<Term[]> {
    return invoke("list_terms", { query: { keyword, category } });
  },

  async listTermCategories(): Promise<string[]> {
    return invoke("list_term_categories");
  },

  async createTerm(payload: TermPayload): Promise<Term> {
    return invoke("create_term", { payload });
  },

  async updateTerm(id: number, payload: TermPayload): Promise<Term> {
    return invoke("update_term", { id, payload });
  },

  async deleteTerm(id: number): Promise<void> {
    return invoke("delete_term", { id });
  },

  async matchTerms(text: string): Promise<Term[]> {
    return invoke("match_terms", { text });
  },

  async linkTerm(termId: number, paperId: number): Promise<void> {
    return invoke("link_term", { termId, paperId });
  },

  async unlinkTerm(termId: number, paperId: number): Promise<void> {
    return invoke("unlink_term", { termId, paperId });
  },

  async termIsLinked(termId: number, paperId: number): Promise<boolean> {
    return invoke("term_is_linked", { termId, paperId });
  },

  async listTermPapers(termId: number): Promise<Paper[]> {
    return invoke("list_term_papers", { termId });
  },

  async exportTerms(): Promise<string> {
    return invoke("export_terms");
  },

  async saveTermExport(path: string, content: string): Promise<void> {
    return invoke("save_term_export", { path, content });
  },

  async listLenses(): Promise<Lens[]> {
    return invoke("list_lenses");
  },

  async createLens(name: string, color: string): Promise<Lens> {
    return invoke("create_lens", { name, color });
  },

  async updateLens(id: number, name: string, color: string): Promise<Lens> {
    return invoke("update_lens", { id, name, color });
  },

  async deleteLens(id: number): Promise<void> {
    return invoke("delete_lens", { id });
  },

  async exportPapers(
    ids: number[],
    format: "BibTeX" | "RIS",
    lensId: number | null
  ): Promise<string> {
    return invoke("export_papers", { ids, format, lensId });
  },

  async importBibTeX(
    content: string,
    lensId: number | null
  ): Promise<ImportResult> {
    return invoke("import_bibtex", { content, lensId });
  },

  async loadExampleBibTeX(): Promise<string> {
    return invoke("load_example_bibtex", {});
  },

  async zoteroListCollections(path: string): Promise<ZoteroCollection[]> {
    return invoke("zotero_list_collections", { path });
  },

  async ingestListSources(): Promise<IngestSource[]> {
    return invoke("ingest_list_sources");
  },

  async ingestSaveSource(payload: SaveIngestSource): Promise<IngestSource> {
    return invoke("ingest_save_source", { payload });
  },

  async ingestRemoveSource(id: number): Promise<void> {
    return invoke("ingest_remove_source", { id });
  },

  // dry-run 预览（不写库）；collectionIds/recursive 仅对 zotero 源有效
  async ingestPull(
    sourceId: number,
    options: {
      collectionIds?: number[];
      recursive?: boolean;
      lensId: number | null;
    }
  ): Promise<IngestPreview> {
    return invoke("ingest_pull", {
      sourceId,
      collectionIds: options.collectionIds ?? null,
      recursive: options.recursive ?? null,
      lensId: options.lensId,
    });
  },

  // 提交入库；selection 为空表示提交全部非重复候选
  async ingestCommit(
    sourceId: number,
    selection: string[]
  ): Promise<IngestCommitResult> {
    return invoke("ingest_commit", { sourceId, selection });
  },

  // 启动时的后台拉取（仅 enabled 的 HTTP 源，1h 节流）；返回有可提交条目的源预览
  async ingestAutoPull(lensId: number | null): Promise<IngestPreview[]> {
    return invoke("ingest_auto_pull", { lensId });
  },

  async getRelations(paperId: number): Promise<RelationView> {
    return invoke("list_relations", { paperId });
  },

  async createRelation(
    sourcePaperId: number,
    targetPaperId: number,
    relationType: string,
    displayName?: string,
    isDirected?: boolean
  ): Promise<PaperRelation> {
    return invoke("create_relation", {
      payload: {
        source_paper_id: sourcePaperId,
        target_paper_id: targetPaperId,
        relation_type: relationType,
        display_name: displayName || null,
        is_directed: isDirected ?? null,
      },
    });
  },

  async listAllRelations(): Promise<PaperRelation[]> {
    return invoke("list_all_relations");
  },

  async deleteRelation(id: number): Promise<void> {
    return invoke("delete_relation", { id });
  },

  async getWindowControlsHint(): Promise<WindowControlsHint> {
    const result = (await invoke("get_window_controls_hint")) as {
      hint: WindowControlsHint;
    };
    return result.hint;
  },

  async getAppVersion(): Promise<string> {
    return getVersion();
  },

  async getStorageInfo(): Promise<StorageInfo> {
    return invoke("get_storage_info");
  },

  async getStorageWarning(): Promise<string | null> {
    return invoke("get_storage_warning");
  },

  async checkDataDir(path: string): Promise<DataDirCheck> {
    return invoke("check_data_dir", { path });
  },

  async setDataDir(path: string | null, migrate: boolean): Promise<void> {
    return invoke("set_data_dir", { path, migrate });
  },

  async openDataDir(): Promise<void> {
    return invoke("open_data_dir", {});
  },
};

interface NormalizedPaperPayload {
  title?: string;
  authors?: string;
  editors?: string;
  year?: number;
  item_type?: string;
  container_title?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  isbn?: string;
  url?: string;
  abstract_text?: string;
  publisher?: string;
  place?: string;
  edition?: string;
  institution?: string;
  read_status?: number;
  notes?: string;
  tag_ids?: number[];
  lens_ids?: number[];
}

function normalizePaper(form: Partial<PaperFormData>): NormalizedPaperPayload {
  const year = form.year ? parseInt(form.year, 10) : undefined;
  const readStatus = form.read_status ? parseInt(form.read_status, 10) : 0;

  const payload: NormalizedPaperPayload = {
    title: form.title,
    authors: form.authors,
    editors: form.editors,
    item_type: form.item_type,
    container_title: form.container_title,
    volume: form.volume,
    issue: form.issue,
    pages: form.pages,
    doi: form.doi,
    isbn: form.isbn,
    url: form.url,
    abstract_text: form.abstract_text,
    publisher: form.publisher,
    place: form.place,
    edition: form.edition,
    institution: form.institution,
    notes: form.notes,
    tag_ids: form.tag_ids,
    lens_ids: form.lens_ids,
  };

  if (year !== undefined && !Number.isNaN(year)) {
    payload.year = year;
  }
  payload.read_status = readStatus;

  return payload;
}
