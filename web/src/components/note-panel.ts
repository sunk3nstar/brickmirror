import Alpine from "alpinejs";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import MarkdownIt from "markdown-it";
import { api, Paper } from "../api";
import { asAlpine, listStore, toast } from "../stores/list-store";
import { emit, UNSAVED_NOTE_CONFIRM } from "../utils";

interface NotePanelState {
  paper: Paper | null;
  mode: "preview" | "edit";
  saving: boolean;
  dirty: boolean;
  hasNotes: boolean;
  init(): void;
  onPaperSelected(id: number | null): void;
  enterEdit(): void;
  saveNote(): Promise<void>;
  cancelEdit(): void;
  exitEdit(): void;
  renderPreview(): void;
  selectTerm(event: MouseEvent): void;
}

// CodeMirror 实例不能进入 Alpine 响应式代理（会破坏内部状态），
// 且右栏全局只有一个，放模块级变量管理生命周期。
let cmView: EditorView | null = null;

// markdown-it：html:false 防 XSS，渲染结果写入预览容器 innerHTML
const md = new MarkdownIt({ html: false });

// 编辑器配色全部走 --brickmirror-* CSS 变量，随 app.ts 的 applyTheme() 自动适配明暗
const cmTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--brickmirror-surface)",
    color: "var(--brickmirror-text)",
    fontSize: "13px",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily:
      'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, "Noto Sans Mono CJK SC", monospace',
    lineHeight: "1.6",
  },
  ".cm-content": {
    padding: "12px 14px",
    caretColor: "var(--brickmirror-accent)",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--brickmirror-accent)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: "var(--brickmirror-accent)33",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--brickmirror-muted)14",
  },
});

// 语法高亮：token 颜色同样走 --brickmirror-* 变量，随主题/明暗自动适配
const cmHighlight = HighlightStyle.define([
  { tag: tags.heading, color: "var(--brickmirror-accent)", fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--brickmirror-accent)", textDecoration: "underline" },
  { tag: tags.url, color: "var(--brickmirror-muted)", textDecoration: "underline" },
  { tag: tags.quote, color: "var(--brickmirror-muted)", fontStyle: "italic" },
  { tag: tags.monospace, color: "var(--brickmirror-success)" },
  // 标记符号（# * > ` - 等）与分隔符弱化，突出正文
  {
    tag: [tags.processingInstruction, tags.contentSeparator],
    color: "var(--brickmirror-muted)",
  },
]);

function destroyEditor() {
  if (cmView) {
    cmView.destroy();
    cmView = null;
  }
}

Alpine.data("notePanel", function (): AlpineData<NotePanelState> {
  return asAlpine({
    paper: null as Paper | null,
    mode: "preview" as "preview" | "edit",
    saving: false,
    dirty: false,

    get hasNotes(): boolean {
      return !!(this.paper?.notes && this.paper.notes.trim());
    },

    init() {
      window.addEventListener("brickmirror:paper-selected", (e: Event) => {
        this.onPaperSelected((e as CustomEvent).detail as number | null);
      });
      // app.ts 已确认放弃修改后发出的强制退出（折叠右栏）
      window.addEventListener("brickmirror:note-exit-edit", () => this.exitEdit());
      window.addEventListener("brickmirror:cancel-note", () => this.cancelEdit());
      window.addEventListener("brickmirror:save-note", () => {
        void this.saveNote();
      });
    },

    // 单击选中即同步预览：列表接口已返回 notes / abstract_text，无需额外请求
    onPaperSelected(id: number | null) {
      destroyEditor();
      this.mode = "preview";
      this.dirty = false;
      this.paper = id
        ? (listStore().papers.find((p: Paper) => p.id === id) ?? null)
        : null;
      this.renderPreview();
    },

    renderPreview() {
      this.$nextTick(() => {
        const el = this.$refs.preview as HTMLElement | undefined;
        if (el) {
          el.innerHTML = this.paper?.notes ? md.render(this.paper.notes) : "";
        }
      });
    },

    selectTerm(event: MouseEvent) {
      if (!this.paper || this.mode !== "preview") return;
      const selection = window.getSelection();
      const text = selection?.toString().trim() ?? "";
      if (!text || !selection?.rangeCount) return;
      const container = event.currentTarget as HTMLElement;
      if (!container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) return;
      emit("term-selection", { text, paperId: this.paper.id, x: event.clientX, y: event.clientY });
    },

    enterEdit() {
      if (!this.paper || this.mode === "edit") return;
      this.mode = "edit";
      this.dirty = false;
      emit("note-edit-state", { editing: true, dirty: false });
      this.$nextTick(() => {
        const parent = this.$refs.editor as HTMLElement | undefined;
        if (!parent || !this.paper) return;
        destroyEditor();
        cmView = new EditorView({
          parent,
          state: EditorState.create({
            doc: this.paper.notes ?? "",
            extensions: [
              history(),
              keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
              markdown({ base: markdownLanguage }),
              EditorView.lineWrapping,
              cmTheme,
              syntaxHighlighting(cmHighlight),
              EditorView.updateListener.of((update) => {
                if (update.docChanged && !this.dirty) {
                  this.dirty = true;
                  emit("note-edit-state", { editing: true, dirty: true });
                }
              }),
            ],
          }),
        });
        cmView.focus();
      });
    },

    async saveNote() {
      if (!this.paper || this.mode !== "edit" || !cmView || this.saving) return;
      const notes = cmView.state.doc.toString();
      this.saving = true;
      try {
        await api.updateNotes(this.paper.id, notes);
        this.paper.notes = notes;
        destroyEditor();
        this.mode = "preview";
        this.dirty = false;
        emit("note-edit-state", { editing: false, dirty: false });
        this.renderPreview();
        toast("已保存");
        // update 会写 updated_at，按「最近更新」排序时该文献跳到顶部
        await listStore().refresh();
      } catch (e) {
        toast("保存失败：" + e, "error");
      } finally {
        this.saving = false;
      }
    },

    cancelEdit() {
      if (this.mode !== "edit") return;
      if (this.dirty && !confirm(UNSAVED_NOTE_CONFIRM)) return;
      this.exitEdit();
    },

    // 无确认退出编辑态：销毁编辑器并回到预览
    exitEdit() {
      if (this.mode !== "edit") return;
      destroyEditor();
      this.mode = "preview";
      this.dirty = false;
      emit("note-edit-state", { editing: false, dirty: false });
      this.renderPreview();
    },
  });
});
