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

export interface ZoteroTag {
  name: string;
  color: string | null;
}

export interface ZoteroItem {
  item_id: number;
  item_type: string;
  title: string;
  authors: string | null;
  editors: string | null;
  year: number | null;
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
  tags: ZoteroTag[];
  child_notes: string[];
}

export interface ZoteroDuplicate {
  item: ZoteroItem;
  reason: string;
}

export interface ZoteroImportPreview {
  total: number;
  items: ZoteroItem[];
  duplicates: ZoteroDuplicate[];
  standalone_notes: string[];
}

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

  async searchPapers(keyword: string, lensId: number | null): Promise<Paper[]> {
    return invoke("search_papers", { keyword, lensId });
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

  async zoteroPreviewImport(
    path: string,
    collectionIds: number[],
    recursive: boolean
  ): Promise<ZoteroImportPreview> {
    return invoke("zotero_preview_import", { path, collectionIds, recursive });
  },

  async zoteroImport(
    path: string,
    collectionIds: number[],
    recursive: boolean,
    skipDuplicates: boolean,
    lensId: number | null
  ): Promise<ImportResult> {
    return invoke("zotero_import", {
      path,
      collectionIds,
      recursive,
      skipDuplicates,
      lensId,
    });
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

  async getWindowControlsHint(): Promise<"tiling" | "stacking"> {
    const result = (await invoke("get_window_controls_hint")) as {
      hint: "tiling" | "stacking";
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
