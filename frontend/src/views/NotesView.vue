<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import NotesFolderTreeNode from "@/components/notes/NotesFolderTreeNode.vue";
import { useRoute, useRouter } from "vue-router";
import { NoteApi } from "@/api/endpoints";
import type { Note, NoteFolder } from "@/types";
import { useUiStore } from "@/stores/ui";
import { renderMarkdown, slugifyHeading } from "@/utils/markdown";
import {
  aiChatStream,
  aiInlineStream,
  uploadFile,
  getAllModels,
  type ChatMessage,
  type ChatResult,
  type ModelConfig,
} from "@/composables/useDeepSeekAi";

/* ═══════════════════════════════════════════════════════════
   Types
   ═══════════════════════════════════════════════════════════ */
interface AiChatRow {
  id: string;
  role: "user" | "bot";
  text: string;
  model?: string;
  provider?: string;
  streaming?: boolean;
}
type AiOptionSection = "context" | "model" | "skills" | null;
type SkillPreset = { key: string; label: string; prompt: string };
type TreeCreateDraft = {
  kind: "folder" | "note";
  parentId: string | null;
  value: string;
  noteType?: "markdown" | "latex";
};
type TreeMenuAction =
  | "new-child-folder"
  | "new-child-note"
  | "new-child-latex"
  | "rename-folder"
  | "rename-note"
  | "delete-folder"
  | "move-folder-root"
  | "open-note"
  | "delete-note"
  | "export-note";
type TreeContextMenuState = {
  visible: boolean;
  x: number;
  y: number;
  folder?: NoteFolder | null;
  note?: Note | null;
};
type TreeDragPayload = {
  kind: "folder" | "note";
  id: string;
  parentId?: string | null;
};
type TreeDropPayload = {
  targetType: "folder" | "note" | "root";
  targetId?: string;
  targetParentId: string | null;
  targetIndex: number;
};
interface UploadedFile {
  id: string;
  url: string;
  name: string;
  size: number;
}
type EditorLayout = "single" | "dual";
type NoteType = "markdown" | "latex";

/* ═══════════════════════════════════════════════════════════
   Refs & State
   ═══════════════════════════════════════════════════════════ */
const route = useRoute();
const router = useRouter();
const ui = useUiStore();

const notes = ref<Note[]>([]);
const folders = ref<NoteFolder[]>([]);
const active = ref<Note | null>(null);
const selectedFolderId = ref("");
const title = ref("");
const content = ref("");
const saving = ref(false);
// 保存状态机：把保存失败/并发冲突显式暴露给用户，杜绝静默丢数据
type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";
const saveStatus = ref<SaveStatus>("idle");
const saveError = ref("");
// 乐观并发：记录本地最后一次与服务端同步到的 updatedAt，保存时回传后端检测冲突
const lastSyncedUpdatedAt = ref<string>("");
// 并发冲突详情（服务端最新版本），供用户选择保留哪一份
const conflict = ref<{
  serverUpdatedAt: string;
  serverContentMarkdown: string;
  serverTitle: string;
} | null>(null);
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/* Editor refs */
const editorWrapRef = ref<HTMLElement | null>(null);
const editorRef = ref<HTMLDivElement | null>(null);
const sourceEditorRef = ref<HTMLTextAreaElement | null>(null);
const lineNumberGutterRef = ref<HTMLDivElement | null>(null);
const previewRef = ref<HTMLDivElement | null>(null);
const leftSidebar = ref<HTMLElement | null>(null);
const rightPanel = ref<HTMLElement | null>(null);
const isEditorComposing = ref(false);
const aiMessagesWrap = ref<HTMLElement | null>(null);
const aiFileInput = ref<HTMLInputElement | null>(null);
const inlineTextareaRef = ref<HTMLTextAreaElement | null>(null);
const inlineFileInputRef = ref<HTMLInputElement | null>(null);

/* AI state */
const aiInput = ref("");
const aiMessages = ref<AiChatRow[]>([]);
const aiLoading = ref(false);
const aiOptionSection = ref<AiOptionSection>(null);
const aiOptionFilter = ref("");
const selectedModel = ref("deepseek-chat");
const referCurrentFile = ref(true);
const selectedSkill = ref<string | null>(null);
const uploadedFiles = ref<UploadedFile[]>([]);

/* Layout state */
const leftCollapsed = ref(false);
const rightCollapsed = ref(false);
const leftWidth = ref(200);
const rightWidth = ref(280);
const showToc = ref(true);
const tocActiveId = ref("");
const editorLayout = ref<EditorLayout>("single");
const showLineNumbers = ref(false);
const sourceScrollTop = ref(0);

/* Note type */
const noteType = computed<NoteType>(() => {
  if (!active.value) return "markdown";
  return (active.value.tags || []).includes("__type:latex")
    ? "latex"
    : "markdown";
});


/* Inline AI state */
const inlinePopupVisible = ref(false);
const inlinePrompt = ref("");
const inlineSelection = ref("");
const inlineBusy = ref(false);
const inlineUploading = ref(false);
let inlineAbortCtrl: AbortController | null = null;
const inlineStyle = ref<Record<string, string>>({});
let savedSelectionRange: Range | null = null;
const inlineIsSelectionMode = ref(false);
/** Block index to highlight while inline AI popup is open (rich mode) */
const inlineHighlightBlockIdx = ref<number | null>(null);
const inlineStage = ref<"input" | "result">("input");
const inlineResult = ref("");
const inlinePreviewText = ref("");
const inlinePreviewBlockIdx = ref<number | null>(null);
const inlinePreviewOffset = ref(0);
const inlinePreviewDisplayMode = ref<"inline" | "line">("inline");
const inlineAccepted = ref(false);
const inlineUploadedFiles = ref<UploadedFile[]>([]);
const inlineHistory = ref<{ role: "user" | "assistant"; content: string }[]>([]);
const inlineErr = ref("");
/** Cursor position snapshot for no-selection mode */
interface InlineCursorSnapshot {
  kind: "source" | "rich" | "none";
  selStart?: number;
  selEnd?: number;
  blockIndex?: number;
  blockOffset?: number;
  lineNumber?: number;
}
interface InlinePreviewAnchor {
  kind: "source" | "rich" | "none";
  start: number;
  end: number;
  blockIndex?: number;
  originalText: string;
  originalBlockRaw?: string;
  fromRenderedSelection?: boolean;
}
interface InlineAcceptedRange {
  kind: "source" | "rich";
  start: number;
  end: number;
  blockIndex?: number;
  text: string;
}
let inlineCursorSnap: InlineCursorSnapshot = { kind: "none" };
let inlinePreviewAnchor: InlinePreviewAnchor = { kind: "none", start: 0, end: 0, originalText: "" };
let inlineAcceptedRange: InlineAcceptedRange | null = null;

/* Focused block (Typora-style: focused block shows source) */
const focusedBlockIndex = ref<number | null>(null);

/* Tree state */
const pendingTreeCreate = ref<TreeCreateDraft | null>(null);
const treeMenu = ref<TreeContextMenuState>({
  visible: false,
  x: 0,
  y: 0,
  folder: null,
  note: null,
});
const draggingTreeItem = ref<TreeDragPayload | null>(null);
const dragOverTreeKey = ref<string | null>(null);
let treeCreateConfirming = false;

/* Skill presets */
const skillPresets: SkillPreset[] = [
  {
    key: "code-review",
    label: "Code Review",
    prompt: "请对当前内容进行代码审查，指出潜在问题并给出改进建议。",
  },
  {
    key: "summarize",
    label: "Summarize",
    prompt: "请总结当前内容的核心观点，并给出结构化摘要。",
  },
  {
    key: "translate",
    label: "Translate",
    prompt: "请将当前内容翻译为专业中文，保留术语准确性。",
  },
  {
    key: "rewrite",
    label: "Rewrite",
    prompt: "请基于当前内容进行润色，保持专业、清晰、紧凑。",
  },
];

/* Model list */
const allModels = ref<ModelConfig[]>(getAllModels());
const activeModelLabel = computed(
  () =>
    allModels.value.find((m) => m.id === selectedModel.value)?.label ||
    selectedModel.value,
);
const filteredModels = computed(() => {
  const kw = aiOptionFilter.value.trim().toLowerCase();
  if (!kw) return allModels.value;
  return allModels.value.filter((m) =>
    `${m.label} ${m.id} ${m.provider}`.toLowerCase().includes(kw),
  );
});
const filteredSkills = computed(() => {
  const kw = aiOptionFilter.value.trim().toLowerCase();
  if (!kw) return skillPresets;
  return skillPresets.filter((s) =>
    `${s.label} ${s.prompt}`.toLowerCase().includes(kw),
  );
});

/* Timers */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let blockRenderTimer: ReturnType<typeof setTimeout> | null = null;
let outsideClickHandler: ((e: MouseEvent) => void) | null = null;
let cleanupResize: (() => void) | null = null;
let suppressAutoSave = false;

/* ═══════════════════════════════════════════════════════════
   Undo / Redo (content-level snapshots)
   ═══════════════════════════════════════════════════════════ */
interface UndoSnapshot {
  title: string;
  content: string;
}

const UNDO_MAX = 200;
const undoStack: UndoSnapshot[] = [];
const redoStack: UndoSnapshot[] = [];
let undoLastPushedContent = "";
let undoLastPushedTitle = "";
let isUndoRedoApplying = false;
let undoDebounceTimer: ReturnType<typeof setTimeout> | null = null;

/** Reset undo/redo stacks (called when switching notes) */
function resetUndoHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  undoLastPushedContent = content.value;
  undoLastPushedTitle = title.value;
  if (undoDebounceTimer) {
    clearTimeout(undoDebounceTimer);
    undoDebounceTimer = null;
  }
}

/** Push a snapshot onto the undo stack (debounced to avoid flooding during fast typing) */
function pushUndoSnapshot(immediate = false) {
  if (isUndoRedoApplying) return;
  const currentContent = content.value;
  const currentTitle = title.value;
  // Skip if nothing changed since last push
  if (currentContent === undoLastPushedContent && currentTitle === undoLastPushedTitle) return;

  const doPush = () => {
    // Double-check after debounce
    if (content.value === undoLastPushedContent && title.value === undoLastPushedTitle) return;
    undoStack.push({ title: undoLastPushedTitle, content: undoLastPushedContent });
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack.length = 0; // clear redo on new edit
    undoLastPushedContent = content.value;
    undoLastPushedTitle = title.value;
  };

  if (immediate) {
    if (undoDebounceTimer) {
      clearTimeout(undoDebounceTimer);
      undoDebounceTimer = null;
    }
    doPush();
  } else {
    if (undoDebounceTimer) clearTimeout(undoDebounceTimer);
    undoDebounceTimer = setTimeout(doPush, 400);
  }
}

/** Apply undo: restore previous snapshot */
function applyUndo() {
  // Flush any pending debounced snapshot first
  if (undoDebounceTimer) {
    clearTimeout(undoDebounceTimer);
    undoDebounceTimer = null;
  }
  // If current state differs from last pushed, push it before undo
  if (content.value !== undoLastPushedContent || title.value !== undoLastPushedTitle) {
    undoStack.push({ title: undoLastPushedTitle, content: undoLastPushedContent });
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    undoLastPushedContent = content.value;
    undoLastPushedTitle = title.value;
  }
  if (undoStack.length === 0) return;
  const snapshot = undoStack.pop()!;
  redoStack.push({ title: title.value, content: content.value });
  isUndoRedoApplying = true;
  title.value = snapshot.title;
  content.value = snapshot.content;
  undoLastPushedContent = snapshot.content;
  undoLastPushedTitle = snapshot.title;
  // In rich mode, rebuild blocks from restored content
  if (isRichSingleMode.value) {
    focusedBlockIndex.value = null;
    rebuildBlocks();
  }
  nextTick(() => {
    isUndoRedoApplying = false;
    // Sync source textarea if in source mode
    if (!isRichSingleMode.value && sourceEditorRef.value) {
      sourceEditorRef.value.value = content.value;
    }
  });
}

/** Apply redo: restore next snapshot */
function applyRedo() {
  if (redoStack.length === 0) return;
  const snapshot = redoStack.pop()!;
  undoStack.push({ title: title.value, content: content.value });
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  isUndoRedoApplying = true;
  title.value = snapshot.title;
  content.value = snapshot.content;
  undoLastPushedContent = snapshot.content;
  undoLastPushedTitle = snapshot.title;
  if (isRichSingleMode.value) {
    focusedBlockIndex.value = null;
    rebuildBlocks();
  }
  nextTick(() => {
    isUndoRedoApplying = false;
    if (!isRichSingleMode.value && sourceEditorRef.value) {
      sourceEditorRef.value.value = content.value;
    }
  });
}

/* ═══════════════════════════════════════════════════════════
   Helpers
   ═══════════════════════════════════════════════════════════ */
function sortFoldersByTree(items: NoteFolder[]) {
  return [...items].sort(
    (a, b) =>
      (a.orderIndex || 0) - (b.orderIndex || 0) ||
      (a.createdAt || "").localeCompare(b.createdAt || ""),
  );
}
function sortNotesByTree(items: Note[]) {
  return [...items].sort(
    (a, b) =>
      (a.orderIndex || 0) - (b.orderIndex || 0) ||
      (b.updatedAt || "").localeCompare(a.updatedAt || ""),
  );
}
function getSnippet(source: string, max = 140) {
  if (!source.trim()) return "空白笔记";
  return source.replace(/\s+/g, " ").slice(0, max);
}
function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getNoteType(note: Note): NoteType {
  return (note.tags || []).includes("__type:latex") ? "latex" : "markdown";
}

function getDefaultNoteTitle(type: NoteType) {
  return type === "latex" ? "新 LaTeX 文档" : "新笔记";
}

function escapeLatexTitle(value: string) {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([#$%&_{}])/g, "\\$1")
  .replace(/~/g, "\\textasciitilde{}")
  .replace(/\^/g, "\\textasciicircum{}");
}

function buildLatexStarter() {

  return `\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage[UTF8]{ctex}\n\n\\begin{document}\n\n\n\\end{document}`;
}

/* ═══════════════════════════════════════════════════════════
   Computed
   ═══════════════════════════════════════════════════════════ */
const rootFolders = computed(() =>
  sortFoldersByTree(folders.value.filter((f) => !f.parentId)),
);
const uncategorizedNotes = computed(() =>
  sortNotesByTree(notes.value.filter((n) => !n.folderId)),
);
const folderMap = computed(
  () => new Map(folders.value.map((f) => [f.id, f] as const)),
);
// Pre-grouped maps for sidebar tree performance (avoids per-node filter)
const folderChildrenMap = computed(() => {
  const map = new Map<string, NoteFolder[]>();
  for (const f of folders.value) {
    if (f.parentId) {
      const arr = map.get(f.parentId);
      if (arr) arr.push(f);
      else map.set(f.parentId, [f]);
    }
  }
  // Sort each group
  for (const arr of map.values()) {
    arr.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
  }
  return map;
});
const folderNotesMap = computed(() => {
  const map = new Map<string, Note[]>();
  for (const n of notes.value) {
    if (n.folderId) {
      const arr = map.get(n.folderId);
      if (arr) arr.push(n);
      else map.set(n.folderId, [n]);
    }
  }
  // Sort each group
  for (const arr of map.values()) {
    arr.sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
  return map;
});
const wordCount = computed(() =>
  content.value.trim() ? content.value.trim().replace(/\s+/g, "").length : 0,
);
const sourceLineCount = computed(() =>
  Math.max(content.value.split("\n").length, 1),
);
const sourceLineNumbers = computed(() =>
  Array.from({ length: sourceLineCount.value }, (_, i) => i + 1),
);
const isRichSingleMode = computed(
  () => editorLayout.value === "single" && noteType.value === "markdown",
);

/* ═══════════════════════════════════════════════════════════
   TOC (Table of Contents)
   ═══════════════════════════════════════════════════════════ */
interface TocItem {
  id: string;
  level: number;
  text: string;
  index: number;
  line: number;
}
function normalizeTocText(text: string) {
  return (text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildHeadingId(level: number, text: string) {
  return `heading-${level}-${slugifyHeading(normalizeTocText(text))}`;
}

function extractHeadingFromLine(line: string) {
  const markdownHeading = line.match(/^\s*(#{1,3})\s+(.+?)\s*$/);
  if (markdownHeading) {
    return {
      level: markdownHeading[1].length,
      text: normalizeTocText(markdownHeading[2]),
    };
  }

  const htmlHeading = line.match(
    /^\s*<h([1-3])\b[^>]*>(.*?)\s*(?:<\/h\1\s*>|<h\1\s*>?)?\s*$/i,
  );
  if (htmlHeading) {
    return {
      level: Number(htmlHeading[1]),
      text: normalizeTocText(htmlHeading[2]),
    };
  }

  // LaTeX: \title{...} → level 1 (document title)
  const latexTitle = line.match(/\\title\*?\s*\{([^{}]+)\}/);
  if (latexTitle) {
    return { level: 1, text: normalizeTocText(latexTitle[1]) };
  }
  // LaTeX: \section{...} / \subsection{...} / \subsubsection{...}
  const latexSection = line.match(
    /\\(section|subsection|subsubsection|chapter|part)\*?\s*\{([^{}]+)\}/,
  );
  if (latexSection) {
    const levelMap: Record<string, number> = {
      part: 1,
      chapter: 1,
      section: 1,
      subsection: 2,
      subsubsection: 3,
    };
    return {
      level: levelMap[latexSection[1]] || 2,
      text: normalizeTocText(latexSection[2]),
    };
  }

  return null;
}

const tocItems = computed<TocItem[]>(() => {
  const items: TocItem[] = [];
  const lines = content.value.split("\n");

  lines.forEach((line, lineIdx) => {
    const heading = extractHeadingFromLine(line);
    if (!heading?.text) return;
    items.push({
      id: buildHeadingId(heading.level, heading.text),
      level: heading.level,
      text: heading.text,
      index: items.length,
      line: lineIdx,
    });
  });

  return items;
});

function scrollTextareaToLine(ta: HTMLTextAreaElement, lineNumber: number) {
  const lineHeight = 13 * 1.7; // matches .source-textarea line-height (13px font, 1.7)
  const targetTop = Math.max(0, lineNumber * lineHeight - ta.clientHeight / 3);
  ta.scrollTop = targetTop;
  // Place caret at the start of that line for visual feedback
  const lines = ta.value.split("\n");
  const offset = lines.slice(0, lineNumber).reduce((sum, l) => sum + l.length + 1, 0);
  ta.focus();
  ta.setSelectionRange(offset, offset);
  sourceScrollTop.value = ta.scrollTop;
}

function scrollToHeading(item: TocItem) {
  tocActiveId.value = item.id;

  // Dual mode: try the rendered preview on the right
  if (editorLayout.value === "dual") {
    const container = previewRef.value;
    if (container) {
      const escapedId =
        typeof CSS !== "undefined" && CSS.escape ? CSS.escape(item.id) : item.id;
      const targetById = container.querySelector(`#${escapedId}`);
      if (targetById) {
        targetById.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        const headings = container.querySelectorAll("h1, h2, h3");
        if (item.index >= 0 && headings[item.index]) {
          headings[item.index].scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }
      }
    }
    // Also scroll the source textarea so both sides stay aligned
    if (sourceEditorRef.value) {
      scrollTextareaToLine(sourceEditorRef.value, item.line);
    }
    return;
  }

  // Single mode – rich markdown (block editor)
  if (isRichSingleMode.value) {
    const container = editorRef.value;
    if (!container) return;
    const escapedId =
      typeof CSS !== "undefined" && CSS.escape ? CSS.escape(item.id) : item.id;
    const targetById = container.querySelector(`#${escapedId}`);
    if (targetById) {
      targetById.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const headings = container.querySelectorAll("h1, h2, h3");
    if (item.index >= 0 && headings[item.index]) {
      headings[item.index].scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
    return;
  }

  // Single mode – source textarea (LaTeX or markdown source view)
  if (sourceEditorRef.value) {
    scrollTextareaToLine(sourceEditorRef.value, item.line);
  }
}

/* ═══════════════════════════════════════════════════════════
   Markdown / LaTeX Rendering
   ═══════════════════════════════════════════════════════════ */
/**
 * Convert a LaTeX document into Markdown-with-math that renderMarkdown()
 * (marked + KaTeX) can handle. Preserves math integrity by replacing
 * math environments BEFORE collapsing general LaTeX syntax.
 */
function renderLatexPreview(input: string) {
  const raw = input || "";

  // Extract title/author/date from preamble for rendering above the body
  const preamble = raw.split(/\\begin\{document\}/)[0] || "";
  const bodyMatch = raw.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  let body = bodyMatch ? bodyMatch[1] : raw;

  const titleFromPreamble =
    preamble.match(/\\title\*?\s*\{([^{}]+)\}/)?.[1] || "";
  const authorFromPreamble =
    preamble.match(/\\author\*?\s*\{([^{}]+)\}/)?.[1] || "";
  const dateFromPreamble =
    preamble.match(/\\date\*?\s*\{([^{}]+)\}/)?.[1] || "";

  // Protect math environments & display math BEFORE any other transformation
  interface Slot { kind: "display" | "inline" | "verbatim"; content: string }
  const slots: Slot[] = [];
  const slot = (kind: Slot["kind"], content: string) => {
    const idx = slots.length;
    slots.push({ kind, content });
    return `\uE000MATH${idx}\uE000`;
  };

  // \begin{equation}...\end{equation} and common display-math environments
  body = body.replace(
    /\\begin\{(equation\*?|align\*?|aligned|gather\*?|multline\*?|displaymath|split|cases)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, inner: string) => {
      const normalized = env.replace(/\*$/, "");
      // Some envs map to KaTeX-supported "aligned" context
      const body = inner.trim();
      let texSrc: string;
      switch (normalized) {
        case "equation":
          texSrc = body;
          break;
        case "displaymath":
          texSrc = body;
          break;
        case "align":
        case "aligned":
          texSrc = `\\begin{aligned}${body}\\end{aligned}`;
          break;
        case "gather":
          texSrc = `\\begin{gathered}${body}\\end{gathered}`;
          break;
        case "multline":
          texSrc = `\\begin{aligned}${body}\\end{aligned}`;
          break;
        case "cases":
          texSrc = `\\begin{cases}${body}\\end{cases}`;
          break;
        case "split":
          texSrc = `\\begin{aligned}${body}\\end{aligned}`;
          break;
        default:
          texSrc = body;
      }
      return slot("display", texSrc);
    },
  );

  // \[ ... \] display math
  body = body.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) =>
    slot("display", inner.trim()),
  );
  // $$ ... $$ display math
  body = body.replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) =>
    slot("display", inner.trim()),
  );
  // \( ... \) inline math
  body = body.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) =>
    slot("inline", inner.trim()),
  );
  // $...$ inline math (single-line, unescaped)
  body = body.replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_m, pre: string, inner: string) =>
    pre + slot("inline", inner.trim()),
  );

  // Protect verbatim / lstlisting
  body = body.replace(
    /\\begin\{(verbatim|lstlisting)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, _env: string, inner: string) => slot("verbatim", inner),
  );

  // Now safe to transform the text portion
  let md = body
    // Structural commands
    .replace(/\\maketitle/g, "")
    .replace(/\\tableofcontents/g, "")
    .replace(/\\newpage|\\clearpage|\\pagebreak/g, "\n\n")
    .replace(/\\noindent/g, "")
    .replace(/\\par\b/g, "\n\n")
    .replace(/\\label\s*\{[^{}]*\}/g, "")
    // Headings
    .replace(/\\(?:part|chapter)\*?\s*\{([^{}]+)\}/g, "\n# $1\n")
    .replace(/\\section\*?\s*\{([^{}]+)\}/g, "\n# $1\n")
    .replace(/\\subsection\*?\s*\{([^{}]+)\}/g, "\n## $1\n")
    .replace(/\\subsubsection\*?\s*\{([^{}]+)\}/g, "\n### $1\n")
    .replace(/\\paragraph\*?\s*\{([^{}]+)\}/g, "\n**$1**\n")
    .replace(/\\subparagraph\*?\s*\{([^{}]+)\}/g, "\n**$1**\n")
    // Typography
    .replace(/\\textbf\s*\{([^{}]+)\}/g, "**$1**")
    .replace(/\\textit\s*\{([^{}]+)\}/g, "*$1*")
    .replace(/\\emph\s*\{([^{}]+)\}/g, "*$1*")
    .replace(/\\underline\s*\{([^{}]+)\}/g, "<u>$1</u>")
    .replace(/\\texttt\s*\{([^{}]+)\}/g, "`$1`")
    .replace(/\\textsc\s*\{([^{}]+)\}/g, "$1")
    .replace(/\\textsuperscript\s*\{([^{}]+)\}/g, "<sup>$1</sup>")
    .replace(/\\textsubscript\s*\{([^{}]+)\}/g, "<sub>$1</sub>")
    // Links
    .replace(/\\href\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "[$2]($1)")
    .replace(/\\url\s*\{([^{}]+)\}/g, "<$1>")
    // References (render as plain text placeholders)
    .replace(/\\(?:eqref|ref|pageref)\s*\{([^{}]+)\}/g, "[$1]")
    .replace(/\\cite(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g, "[$1]")
    .replace(/\\footnote\s*\{([^{}]+)\}/g, " _($1)_ ")
    // Lists
    .replace(/\\begin\{itemize\}/g, "\n")
    .replace(/\\end\{itemize\}/g, "\n")
    .replace(/\\begin\{enumerate\}/g, "\n")
    .replace(/\\end\{enumerate\}/g, "\n")
    .replace(/\\begin\{description\}/g, "\n")
    .replace(/\\end\{description\}/g, "\n")
    .replace(/\\item\s*\[([^\]]+)\]\s*/g, "\n- **$1** ")
    .replace(/\\item\s+/g, "\n- ")
    // Figure/table captions → blockquote
    .replace(/\\begin\{figure\}\[?[^\]]*\]?/g, "\n")
    .replace(/\\end\{figure\}/g, "\n")
    .replace(/\\begin\{table\}\[?[^\]]*\]?/g, "\n")
    .replace(/\\end\{table\}/g, "\n")
    .replace(/\\centering/g, "")
    .replace(/\\caption\s*\{([^{}]+)\}/g, "\n> **图表：** $1\n")
    .replace(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g, "_（图片：$1）_")
    // Quote / abstract
    .replace(/\\begin\{(quote|quotation|abstract)\}/g, "\n> ")
    .replace(/\\end\{(quote|quotation|abstract)\}/g, "\n")
    // Spacing / line breaks
    .replace(/\\\\(?:\[[^\]]*\])?/g, "  \n")
    .replace(/\\vspace\s*\{[^{}]*\}/g, "")
    .replace(/\\hspace\s*\{[^{}]*\}/g, " ")
    .replace(/\\hfill/g, " ")
    .replace(/\\smallskip|\\medskip|\\bigskip/g, "\n\n")
    // Remove remaining unknown preamble/pkg commands (conservative: only one-arg form)
    .replace(/\\(usepackage|documentclass|setlength|renewcommand|newcommand|providecommand|setcounter|pagestyle|thispagestyle|bibliographystyle|bibliography|input|include|AtBeginDocument|AtEndDocument|geometry)(\[[^\]]*\])?\s*\{[^{}]*\}/g, "")
    // Escapes
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/\\#/g, "#")
    .replace(/\\\$/g, "$")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/~/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Prepend title / author / date from preamble
  const header: string[] = [];
  if (titleFromPreamble) header.push(`# ${titleFromPreamble.trim()}`);
  if (authorFromPreamble) header.push(`*${authorFromPreamble.trim()}*`);
  if (dateFromPreamble) header.push(`${dateFromPreamble.trim()}`);
  if (header.length) md = `${header.join("\n\n")}\n\n${md}`;

  // Re-inject math/verbatim slots using the forms renderMarkdown understands
  md = md.replace(/\uE000MATH(\d+)\uE000/g, (_m, idxStr: string) => {
    const s = slots[Number(idxStr)];
    if (!s) return "";
    if (s.kind === "display") return `\n\n$$\n${s.content}\n$$\n\n`;
    if (s.kind === "inline") return `$${s.content}$`;
    // verbatim
    return `\n\n\`\`\`\n${s.content}\n\`\`\`\n\n`;
  });

  // When md is empty after processing, show a helpful hint instead of
  // falling back to the raw input (which would display preamble commands).
  if (!md) {
    const hint = bodyMatch
      ? "文档内容为空\uff0c请在 `\\begin{document}` 和 `\\end{document}` 之间添加内容"
      : "请添加 `\\begin{document}` ... `\\end{document}` 并在其中编写内容";
    return `<p style="color:var(--tx3);font-style:italic">${hint}</p>`;
  }
  return cachedRenderMarkdown(md);
}

const renderedPreview = computed(() => {
  if (!content.value) return "";
  return noteType.value === "latex"
    ? renderLatexPreview(content.value)
    : cachedRenderMarkdown(content.value);
});

function getRenderedBlockClass(block: EditorBlock) {
  return [
    "block-rendered",
    `block-${block.type}`,
    ...(block.type === "heading" ? ["block-heading", `block-h${Math.min(block.level || 1, 3)}`] : []),
  ];
}

function getSourceBlockClass(block: EditorBlock) {
  return [
    "block-source",
    ...(block.type === "code" ? ["block-source--code"] : []),
    ...(block.type === "heading" ? ["block-source--heading"] : []),
    ...(block.type === "math" ? ["block-source--math"] : []),
  ];
}

/* ═══════════════════════════════════════════════════════════
   Block-level WYSIWYG (Typora-style)
   ═══════════════════════════════════════════════════════════ */
interface EditorBlock {
  id: string; // stable unique ID for v-for key
  type:
    | "heading"
    | "code"
    | "paragraph"
    | "list"
    | "blockquote"
    | "math"
    | "hr"
    | "table"
    | "image"
    | "empty";
  raw: string;
  level?: number; // heading level
  lang?: string; // code language
  rendered?: string; // pre-rendered HTML
}

let blockIdCounter = 0;
function nextBlockId(): string {
  return `blk-${++blockIdCounter}`;
}

// Markdown render cache: avoid re-rendering identical content
const renderCache = new Map<string, string>();
const RENDER_CACHE_MAX = 200;
function cachedRenderMarkdown(raw: string): string {
  if (!raw.trim()) return "";
  const cached = renderCache.get(raw);
  if (cached) return cached;
  const html = renderMarkdown(raw);
  if (renderCache.size >= RENDER_CACHE_MAX) {
    // Evict oldest entries (first 50)
    const keys = [...renderCache.keys()].slice(0, 50);
    keys.forEach((k) => renderCache.delete(k));
  }
  renderCache.set(raw, html);
  return html;
}

/* ═══════════════════════════════════════════════════════════
   Rich-focus mode (Typora-style inline marker reveal)
   ───────────────────────────────────────────────────────────
   When a paragraph / heading block is focused, instead of
   replacing the visible content with raw markdown, we keep
   the rendered HTML and inject zero-display marker spans
   around each inline-formatted element. Only the marker
   group containing (or immediately adjacent to) the caret
   reveals its `**`/`*`/`` ` `` markers; all other formatted
   spans stay clean. On input we serialise the contenteditable
   DOM back to markdown so block.raw stays authoritative.
   ═══════════════════════════════════════════════════════════ */

const RICH_FOCUS_BLOCK_TYPES = new Set<EditorBlock["type"]>([
  "paragraph",
  "heading",
]);

function isRichFocusBlock(block: EditorBlock | undefined | null): boolean {
  if (!block) return false;
  if (!RICH_FOCUS_BLOCK_TYPES.has(block.type)) return false;
  return true;
}

/** Build the augmented HTML that goes into the contenteditable: rendered HTML
 *  + a `.md-group` wrapper around every inline-formatted element holding the
 *  paired markdown markers. Wrappers are display-collapsed unless the group
 *  has `data-near-caret="true"`. */
function augmentMdHtmlForRichFocus(raw: string, blockType?: EditorBlock["type"]): string {
  const html = cachedRenderMarkdown(raw);
  if (!html) return "";
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const root = tpl.content;

  // Keep markdown-it's outer wrappers (`<p>` for paragraph, `<h1>…<h6>` for
  // heading). Backspace-at-start and Enter are pre-empted by our keydown
  // handler so the browser never gets a chance to do block-level surgery on
  // them. Matching the rendered DOM shape also keeps focused / blurred block
  // heights identical, which avoids arrow-key navigation jumps.
  void blockType;

  const wrap = (el: Element, openText: string, closeText: string, kind: string) => {
    if (!el.parentNode) return;
    const group = document.createElement("span");
    group.className = `md-group md-group--${kind}`;
    group.setAttribute("data-near-caret", "false");
    const open = document.createElement("span");
    open.className = "md-marker md-marker--open";
    open.setAttribute("contenteditable", "false");
    open.textContent = openText;
    const close = document.createElement("span");
    close.className = "md-marker md-marker--close";
    close.setAttribute("contenteditable", "false");
    close.textContent = closeText;
    el.parentNode.insertBefore(group, el);
    group.appendChild(open);
    group.appendChild(el);
    group.appendChild(close);
  };

  // Order matters: process leaf-like elements (code/img) first so they aren't
  // re-wrapped when their parents are handled.
  Array.from(root.querySelectorAll("code")).forEach((el) => {
    if (el.closest("pre")) return; // skip fenced code
    wrap(el, "`", "`", "code");
  });
  Array.from(root.querySelectorAll("img")).forEach((el) => {
    const alt = el.getAttribute("alt") || "";
    const src = el.getAttribute("src") || "";
    // Open marker stays empty so the rendered image sits first; the full
    // `![alt](src)` is revealed after it when the caret approaches.
    wrap(el, "", ` ![${alt}](${src})`, "image");
  });
  Array.from(root.querySelectorAll("a")).forEach((el) => {
    const href = el.getAttribute("href") || "";
    wrap(el, "[", `](${href})`, "link");
  });
  Array.from(root.querySelectorAll("strong, b")).forEach((el) => wrap(el, "**", "**", "bold"));
  Array.from(root.querySelectorAll("em, i")).forEach((el) => wrap(el, "*", "*", "em"));
  Array.from(root.querySelectorAll("del, s")).forEach((el) => wrap(el, "~~", "~~", "del"));

  return tpl.innerHTML;
}

/** Walk a contenteditable DOM (or document fragment) and emit equivalent
 *  markdown source. Inline format markers come from the inner element tag,
 *  not from `.md-marker` text nodes (those are decoration only). */
/**
 * 判断一个 <br> 是否是「contenteditable 自动塞进来的挂载位」：
 * 它后面再没有真正的可见内容（只有空白文本 / 仅含 <br> 的兄弟 / 注释等），
 * 这种 <br> 不应该被当成换行序列化，否则按 ↑/↓ 时浏览器塞的 <br> 会变成
 * \n 进入 block.raw，重新解析后产生空段落。
 */
function isTrailingPlaceholderBr(br: Element): boolean {
  let node: Node | null = br.nextSibling;
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if ((node.textContent || "").trim().length > 0) return false;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.tagName.toLowerCase() === "br") {
        // 连续的 <br> 也认为是占位
      } else if ((el.textContent || "").trim().length > 0) {
        return false;
      }
    }
    node = node.nextSibling;
  }
  return true;
}

function serializeRichDom(root: Element | DocumentFragment): string {
  let out = "";
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent || "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.classList.contains("md-marker")) return; // decoration only
    if (el.classList.contains("md-group")) {
      el.childNodes.forEach(visit);
      return;
    }
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case "strong":
      case "b":
        out += "**";
        el.childNodes.forEach(visit);
        out += "**";
        return;
      case "em":
      case "i":
        out += "*";
        el.childNodes.forEach(visit);
        out += "*";
        return;
      case "code":
        if (el.closest("pre")) {
          out += el.textContent || "";
          return;
        }
        out += "`" + (el.textContent || "") + "`";
        return;
      case "del":
      case "s":
        out += "~~";
        el.childNodes.forEach(visit);
        out += "~~";
        return;
      case "a": {
        const href = (el as HTMLAnchorElement).getAttribute("href") || "";
        out += "[";
        el.childNodes.forEach(visit);
        out += `](${href})`;
        return;
      }
      case "img": {
        const alt = (el as HTMLImageElement).getAttribute("alt") || "";
        const src = (el as HTMLImageElement).getAttribute("src") || "";
        out += `![${alt}](${src})`;
        return;
      }
      case "br":
        // 占位 <br>（contenteditable 自动在块尾塞的挂载位）忽略，
        // 真正的硬换行才序列化。
        if (isTrailingPlaceholderBr(el)) return;
        out += "\n";
        return;
      default:
        el.childNodes.forEach(visit);
        return;
    }
  };
  Array.from(root.childNodes).forEach(visit);
  return out;
}

/** Serialise a focused rich block back to markdown, preserving the source
 *  prefix for headings (`# `, `## ` …). */
function serializeRichBlock(el: Element, block: EditorBlock): string {
  let inner = serializeRichDom(el);
  // If markdown-it wrapped the content in <p>, strip leading/trailing newlines.
  inner = inner.replace(/^\n+|\n+$/g, "");
  if (block.type === "heading" && block.level) {
    return "#".repeat(Math.max(1, Math.min(6, block.level))) + " " + inner;
  }
  return inner;
}

/** Mark exactly one `.md-group` as `data-near-caret="true"` if the collapsed
 *  caret falls inside it or immediately at its open/close boundary. */
function updateMdMarkerProximity(root: Element): void {
  const groups = root.querySelectorAll(".md-group");
  groups.forEach((g) => g.setAttribute("data-near-caret", "false"));
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  // 1. Caret inside a group → mark that group.
  let node: Node | null = range.startContainer;
  while (node && node !== root) {
    if (
      node.nodeType === Node.ELEMENT_NODE &&
      (node as Element).classList.contains("md-group")
    ) {
      (node as Element).setAttribute("data-near-caret", "true");
      return;
    }
    node = node.parentNode;
  }

  // 2. Caret in a text node — check sibling groups within 1 char.
  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    const tn = range.startContainer as Text;
    const off = range.startOffset;
    const len = tn.textContent?.length ?? 0;
    if (off <= 1) {
      const prev = tn.previousSibling;
      if (
        prev?.nodeType === Node.ELEMENT_NODE &&
        (prev as Element).classList.contains("md-group")
      ) {
        (prev as Element).setAttribute("data-near-caret", "true");
        return;
      }
    }
    if (off >= len - 1) {
      const next = tn.nextSibling;
      if (
        next?.nodeType === Node.ELEMENT_NODE &&
        (next as Element).classList.contains("md-group")
      ) {
        (next as Element).setAttribute("data-near-caret", "true");
        return;
      }
    }
    return;
  }

  // 3. Caret between element children — check child at offset and offset-1.
  if (range.startContainer.nodeType === Node.ELEMENT_NODE) {
    const parent = range.startContainer as Element;
    const children = parent.childNodes;
    for (const candidateIdx of [range.startOffset - 1, range.startOffset]) {
      const child = children[candidateIdx];
      if (
        child?.nodeType === Node.ELEMENT_NODE &&
        (child as Element).classList.contains("md-group")
      ) {
        (child as Element).setAttribute("data-near-caret", "true");
        return;
      }
    }
  }
}

const editorBlocks = ref<EditorBlock[]>([]);
const richBlockLineNumbers = computed(() => {
  let currentLine = 1;
  return editorBlocks.value.map((block) => {
    const lineCount = Math.max(block.raw.split("\n").length, 1);
    const numbers = Array.from({ length: lineCount }, (_, offset) => currentLine + offset);
    currentLine += lineCount;
    return numbers;
  });
});

/* Sync blocks from content (only when NOT actively editing a block) */
function rebuildBlocks() {
  editorBlocks.value = parseContentToBlocks(content.value);
}
watch(
  content,
  () => {
    // Only rebuild blocks if no block is currently focused (user not editing)
    if (focusedBlockIndex.value === null) {
      rebuildBlocks();
    }
  },
  { immediate: true },
);

function parseContentToBlocks(md: string): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  const lines = md.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Empty line
    if (!line.trim()) {
      blocks.push({ id: nextBlockId(), type: "empty", raw: "" });
      i++;
      continue;
    }

    // Heading
    const hMatch = line.match(/^(#{1,6})\s+(.+)/);
    if (hMatch) {
      const level = hMatch[1].length;
      blocks.push({
        id: nextBlockId(),
        type: "heading",
        raw: line,
        level,
        rendered: cachedRenderMarkdown(line),
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ id: nextBlockId(), type: "hr", raw: line, rendered: "<hr/>" });
      i++;
      continue;
    }

    // Code block
    const codeMatch = line.match(/^```(\w*)/);
    if (codeMatch) {
      const lang = codeMatch[1] || "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      const raw = "```" + lang + "\n" + codeLines.join("\n") + "\n```";
      blocks.push({ id: nextBlockId(), type: "code", raw, lang, rendered: cachedRenderMarkdown(raw) });
      continue;
    }

    // Math block $$
    if (line.startsWith("$$")) {
      const mathLines: string[] = [line];
      if (!line.endsWith("$$") || line === "$$") {
        i++;
        while (i < lines.length) {
          mathLines.push(lines[i]);
          if (lines[i].trimEnd().endsWith("$$")) {
            i++;
            break;
          }
          i++;
        }
      } else {
        i++;
      }
      const raw = mathLines.join("\n");
      blocks.push({ id: nextBlockId(), type: "math", raw, rendered: cachedRenderMarkdown(raw) });
      continue;
    }

    // Image
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
    if (imgMatch) {
      blocks.push({ id: nextBlockId(), type: "image", raw: line, rendered: cachedRenderMarkdown(line) });
      i++;
      continue;
    }

    // Table (starts with |)
    if (line.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        tableLines.push(lines[i]);
        i++;
      }
      const raw = tableLines.join("\n");
      blocks.push({ id: nextBlockId(), type: "table", raw, rendered: cachedRenderMarkdown(raw) });
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const bqLines: string[] = [];
      while (
        i < lines.length &&
        (lines[i].startsWith(">") ||
          (lines[i].trim() && !lines[i].startsWith("#")))
      ) {
        bqLines.push(lines[i]);
        if (!lines[i].startsWith(">") && lines[i].trim()) {
          i++;
          break;
        }
        i++;
      }
      const raw = bqLines.join("\n");
      blocks.push({ id: nextBlockId(), type: "blockquote", raw, rendered: cachedRenderMarkdown(raw) });
      continue;
    }

    // List (ordered or unordered)
    if (/^(\s*[-*+]|\s*\d+\.)\s/.test(line)) {
      const listLines: string[] = [];
      while (
        i < lines.length &&
        (/^(\s*[-*+]|\s*\d+\.)\s/.test(lines[i]) ||
          (lines[i].startsWith("  ") && lines[i].trim()))
      ) {
        listLines.push(lines[i]);
        i++;
      }
      const raw = listLines.join("\n");
      blocks.push({ id: nextBlockId(), type: "list", raw, rendered: cachedRenderMarkdown(raw) });
      continue;
    }

    // Paragraph (collect until empty line or special block start)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].match(/^#{1,6}\s/) &&
      !lines[i].startsWith("```") &&
      !lines[i].startsWith("$$") &&
      !lines[i].startsWith("|") &&
      !lines[i].startsWith(">") &&
      !/^(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
      !/^(\s*[-*+]|\s*\d+\.)\s/.test(lines[i]) &&
      !lines[i].match(/^!\[/)
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length) {
      const raw = paraLines.join("\n");
      blocks.push({ id: nextBlockId(), type: "paragraph", raw, rendered: cachedRenderMarkdown(raw) });
    }
  }

  return blocks;
}

function blocksToMarkdown(blocks: EditorBlock[]): string {
  return blocks.map((b) => b.raw).join("\n");
}

/**
 * Scroll the target block into the visible area of the editor scroll container
 * only when it is outside the viewport (i.e. not always scrolling on every arrow key).
 * Uses double-nextTick to ensure the DOM has fully updated after focusBlock/focusBlockAtStart.
 */
function scrollBlockIntoView(index: number) {
  // Double nextTick: first tick lets Vue patch the DOM (v-if switch from rendered to source),
  // second tick ensures layout has been recalculated with the new element dimensions.
  nextTick(() => {
    nextTick(() => {
      requestAnimationFrame(() => {
        const blockEl = editorRef.value?.querySelector(
          `[data-block-index="${index}"]`,
        ) as HTMLElement | null;
        if (!blockEl) return;
        // Find the scrollable container (.escr)
        const scrollContainer = blockEl.closest(".escr") as HTMLElement | null;
        if (!scrollContainer) {
          blockEl.scrollIntoView({ block: "nearest" });
          return;
        }
        const containerRect = scrollContainer.getBoundingClientRect();
        const blockRect = blockEl.getBoundingClientRect();
        const margin = 16; // extra breathing room in px
        // Only scroll if the block is outside the visible area of the container
        if (blockRect.bottom > containerRect.bottom - margin) {
          // Block is below the visible area — scroll down just enough
          scrollContainer.scrollTop += blockRect.bottom - containerRect.bottom + margin;
        } else if (blockRect.top < containerRect.top + margin) {
          // Block is above the visible area — scroll up just enough
          scrollContainer.scrollTop -= containerRect.top - blockRect.top + margin;
        }
      });
    });
  });
}

/** Populate a focused block's source element. For rich-focus eligible
 *  blocks (paragraph/heading) we inject augmented rendered HTML so inline
 *  formatting stays visually rendered; otherwise we fall back to the raw
 *  markdown text (code/math/etc.). Returns true if rich mode was used. */
function populateFocusedBlockEl(el: HTMLElement, block: EditorBlock): boolean {
  if (isRichFocusBlock(block)) {
    const augmented = augmentMdHtmlForRichFocus(block.raw, block.type);
    if (augmented) {
      el.innerHTML = augmented;
      return true;
    }
  }
  el.innerText = block.raw || "";
  return false;
}

/** True iff the collapsed caret has no visible text before it within the
 *  block element — meaning Backspace should merge with the previous block
 *  instead of deleting an inner character. Replaces the naive
 *  `range.startOffset === 0` check that misfires whenever the caret lands
 *  at offset 0 of any inner text node (e.g. inside `<strong>`). */
function isCaretAtBlockStart(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!r.collapsed) return false;
  if (!el.contains(r.startContainer)) return false;
  const probe = document.createRange();
  probe.setStart(el, 0);
  try {
    probe.setEnd(r.startContainer, r.startOffset);
  } catch {
    return false;
  }
  // Cheap: rendered text before caret. Empty means we're at visible block start.
  return probe.toString() === "";
}

/** Mirror of isCaretAtBlockStart for Delete — true when nothing comes after
 *  the caret in the current block. */
function isCaretAtBlockEnd(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!r.collapsed) return false;
  if (!el.contains(r.endContainer)) return false;
  const probe = document.createRange();
  try {
    probe.setStart(r.endContainer, r.endOffset);
  } catch {
    return false;
  }
  probe.setEnd(el, el.childNodes.length);
  return probe.toString() === "";
}

/* Focus a block → show source (or rich-augmented HTML); blur → re-render */
function focusBlock(index: number) {
  // When inline AI popup is open, prevent switching blocks to preserve selection highlight
  if (inlinePopupVisible.value) return;
  focusedBlockIndex.value = index;
  nextTick(() => {
    const el = editorRef.value?.querySelector(
      `[data-block-index="${index}"] .block-source`,
    ) as HTMLElement | null;
    const block = editorBlocks.value[index];
    if (el && block) {
      const isRich = populateFocusedBlockEl(el, block);
      el.focus({ preventScroll: true });
      // Place cursor at end
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(el);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
      if (isRich) updateMdMarkerProximity(el);
    }
  });
}

/** Focus a block and place cursor at the start (used for ArrowDown navigation) */
function focusBlockAtStart(index: number) {
  // When inline AI popup is open, prevent switching blocks to preserve selection highlight
  if (inlinePopupVisible.value) return;
  focusedBlockIndex.value = index;
  nextTick(() => {
    const el = editorRef.value?.querySelector(
      `[data-block-index="${index}"] .block-source`,
    ) as HTMLElement | null;
    const block = editorBlocks.value[index];
    if (el && block) {
      const isRich = populateFocusedBlockEl(el, block);
      el.focus({ preventScroll: true });
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(el);
      range.collapse(true); // collapse to start
      sel?.removeAllRanges();
      sel?.addRange(range);
      if (isRich) updateMdMarkerProximity(el);
    }
  });
}

/**
 * Detect whether the caret is on the first line of a contenteditable element.
 * Uses a temporary range at the start of the element to compare vertical positions.
 */
function isCaretOnFirstLine(el: HTMLElement, sel: Selection): boolean {
  const range = sel.getRangeAt(0);
  // Create a range at the very beginning of the element
  const startRange = document.createRange();
  startRange.selectNodeContents(el);
  startRange.collapse(true); // collapse to start
  const startRect = startRange.getBoundingClientRect();
  const caretRect = range.getBoundingClientRect();
  // If both rects have zero height (empty element), consider it first line
  if (caretRect.height === 0 && startRect.height === 0) return true;
  // The caret is on the first line if its top is within one line-height of the start
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return Math.abs(caretRect.top - startRect.top) < lineHeight * 0.8;
}

/**
 * Detect whether the caret is on the last line of a contenteditable element.
 * Uses a temporary range at the end of the element to compare vertical positions.
 */
function isCaretOnLastLine(el: HTMLElement, sel: Selection): boolean {
  const range = sel.getRangeAt(0);
  // Create a range at the very end of the element
  const endRange = document.createRange();
  endRange.selectNodeContents(el);
  endRange.collapse(false); // collapse to end
  const endRect = endRange.getBoundingClientRect();
  const caretRect = range.getBoundingClientRect();
  // If both rects have zero height (empty element), consider it last line
  if (caretRect.height === 0 && endRect.height === 0) return true;
  // The caret is on the last line if its top is within one line-height of the end
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return Math.abs(caretRect.top - endRect.top) < lineHeight * 0.8;
}

function commitBlockToRendered(index: number) {
  if (focusedBlockIndex.value !== index) return;
  syncBlockContent(index, true);
  // Immediately flush content.value so autosave picks up the latest
  flushBlocksToContent();
  focusedBlockIndex.value = null;
  rebuildBlocks();
}

/**
 * 在切换聚焦块前，把当前块的 raw 同步并把 rendered 重算一遍，
 * 避免「焦点切走后旧 block 仍展示陈旧的 rendered HTML」导致高度计算不准。
 */
function refreshBlockRenderedInPlace(index: number) {
  const block = editorBlocks.value[index];
  if (!block) return;
  syncBlockContent(index, true);
}

/**
 * ↑↓ 跨块跳转时，contenteditable ↔ 渲染态切换会让块高度变化，
 * 视觉上「光标行」会被往上/下推。该助手在 swap 前后测量目标块的屏幕
 * Y 位置，并按 delta 调整滚动容器，保证光标落点的视觉位置保持不变。
 */
function focusBlockKeepingPosition(targetIndex: number, atStart: boolean) {
  const scrollContainer = editorRef.value?.closest(".escr") as HTMLElement | null;
  const beforeEl = editorRef.value?.querySelector(
    `[data-block-index="${targetIndex}"]`,
  ) as HTMLElement | null;
  const beforeTop = beforeEl ? beforeEl.getBoundingClientRect().top : null;
  if (atStart) focusBlockAtStart(targetIndex);
  else focusBlock(targetIndex);
  nextTick(() => {
    if (beforeTop == null || !scrollContainer) return;
    const afterEl = editorRef.value?.querySelector(
      `[data-block-index="${targetIndex}"]`,
    ) as HTMLElement | null;
    if (!afterEl) return;
    const afterTop = afterEl.getBoundingClientRect().top;
    const delta = afterTop - beforeTop;
    if (Math.abs(delta) > 0.5) scrollContainer.scrollTop += delta;
  });
}

/* Click on empty editor surface area → focus the last block only if click is below all blocks */
function onEditorSurfaceClick(e: MouseEvent) {
  if (inlinePopupVisible.value) return;
  if (editorBlocks.value.length === 0) return;
  const lastIdx = editorBlocks.value.length - 1;
  const lastBlockEl = editorRef.value?.querySelector(
    `[data-block-index="${lastIdx}"]`,
  ) as HTMLElement | null;
  if (lastBlockEl) {
    const lastRect = lastBlockEl.getBoundingClientRect();
    // Only focus last block if click is below the last block's bottom edge
    if (e.clientY > lastRect.bottom) {
      focusBlock(lastIdx);
    }
  }
}

function blurBlock(index: number) {
  isEditorComposing.value = false;
  if (blockRenderTimer) {
    clearTimeout(blockRenderTimer);
    blockRenderTimer = null;
  }
  // 当 inline AI popup 打开时，不要 commit block（保持选中区域可见）
  if (inlinePopupVisible.value) return;
  if (focusedBlockIndex.value === index) {
    commitBlockToRendered(index);
  }
}

let contentSyncTimer: ReturnType<typeof setTimeout> | null = null;

function flushBlocksToContent() {
  if (contentSyncTimer) {
    clearTimeout(contentSyncTimer);
    contentSyncTimer = null;
  }
  content.value = blocksToMarkdown(editorBlocks.value);
}

function syncBlockContent(
  index: number,
  commitToBlocks = false,
) {
  let newRaw = "";
  const el = editorRef.value?.querySelector(
    `[data-block-index="${index}"] .block-source`,
  ) as HTMLElement | null;
  if (el) {
    const block = editorBlocks.value[index];
    if (block && isRichFocusBlock(block) && el.querySelector(".md-group, strong, em, code, a, img, del, s, b, i")) {
      // Rich-focus mode: serialise DOM (with formatting) back to markdown.
      newRaw = serializeRichBlock(el, block);
    } else {
      newRaw = el.innerText || "";
    }
    // Update block in-place without creating new array
    if (block) {
      block.raw = newRaw;
      if (commitToBlocks) {
        block.rendered = cachedRenderMarkdown(newRaw);
      }
    }
    // Debounce content.value sync to reduce watch triggers during fast typing
    if (contentSyncTimer) clearTimeout(contentSyncTimer);
    contentSyncTimer = setTimeout(flushBlocksToContent, 300);
  }
  return newRaw;
}

function hasBalancedInlineSyntax(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return false;

  const fenceMatches = trimmed.match(/```/g)?.length || 0;
  if (fenceMatches >= 2 && fenceMatches % 2 === 0) return true;

  const mathFenceMatches = trimmed.match(/\$\$/g)?.length || 0;
  if (mathFenceMatches >= 2 && mathFenceMatches % 2 === 0) return true;

  const strikeMatches = trimmed.match(/~~/g)?.length || 0;
  if (strikeMatches >= 2 && strikeMatches % 2 === 0) return true;

  const strongMatches = trimmed.match(/\*\*|__/g)?.length || 0;
  if (strongMatches >= 2 && strongMatches % 2 === 0) return true;

  const codeMatches = trimmed.match(/`/g)?.length || 0;
  if (codeMatches >= 2 && codeMatches % 2 === 0) return true;

  if (/!\[[^\]]*\]\([^\)]+\)$/.test(trimmed)) return true;
  if (/\[[^\]]+\]\([^\)]+\)$/.test(trimmed)) return true;

  return false;
}

function shouldAutoRenderBlock(raw: string, triggerKey = "") {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^```[\s\S]*```\s*$/.test(trimmed)) return true;
  if (/^\$\$[\s\S]*\$\$\s*$/.test(trimmed)) return true;
  if (/^!\[[^\]]*\]\([^\)]+\)$/.test(trimmed)) return true;
  if (/^\|.+\|$/.test(trimmed)) return triggerKey === "|";
  if (/^#{1,6}\s+.+/.test(trimmed)) return triggerKey === " ";
  if (/^(\s*[-*+]\s+.+|\s*\d+\.\s+.+)$/.test(trimmed)) return triggerKey === " ";
  if (/^>\s?.+/.test(trimmed)) return triggerKey === " ";
  if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed))
    return ["-", "*", "_"].includes(triggerKey);
  return hasBalancedInlineSyntax(trimmed);
}

function scheduleBlockAutoRender(index: number, raw: string, triggerKey = "") {
  if (blockRenderTimer) clearTimeout(blockRenderTimer);
  if (!shouldAutoRenderBlock(raw, triggerKey)) return;
  blockRenderTimer = setTimeout(() => {
    blockRenderTimer = null;
    if (isEditorComposing.value || focusedBlockIndex.value !== index) return;
    commitBlockToRendered(index);
  }, 220);
}

function onBlockInput(index: number) {
  if (isEditorComposing.value) return;
  const raw = syncBlockContent(index);
  const block = editorBlocks.value[index];
  if (block && isRichFocusBlock(block)) {
    // Rich-focus mode: don't trigger auto-rerender (that would yank the user
    // out of the rendered view). Instead just refresh marker proximity.
    const el = editorRef.value?.querySelector(
      `[data-block-index="${index}"] .block-source`,
    ) as HTMLElement | null;
    if (el) updateMdMarkerProximity(el);
    return;
  }
  scheduleBlockAutoRender(index, raw);
}

function onEditorCompositionStart() {
  isEditorComposing.value = true;
}

function onBlockCompositionEnd(index: number) {
  isEditorComposing.value = false;
  const raw = syncBlockContent(index);
  scheduleBlockAutoRender(index, raw);
}

function onBlockKeydown(event: KeyboardEvent, index: number) {
  if (event.isComposing || isEditorComposing.value) return;
  if (inlineAccepted.value) clearInlineAcceptedHighlight();
  // Esc: dismiss inline popup
  if (event.key === "Escape") {
    if (inlinePopupVisible.value) {
      event.preventDefault();
      closeInlinePopup();
      return;
    }
  }
  // Alt+I: inline AI
  if (event.altKey && (event.key === "i" || event.key === "I")) {
    event.preventDefault();
    openInlinePopup();
    return;
  }
  // ArrowUp: navigate to previous block when cursor is on the first line
  if (event.key === "ArrowUp" && !event.shiftKey) {
    const el = event.target as HTMLElement;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
      if (isCaretOnFirstLine(el, sel)) {
        // 即使是第一块，也要 preventDefault：在 rich-focus 模式下 contenteditable
        // 内部宿主的是 <p>/<h1> 块级元素，浏览器默认行为可能在末尾追加 <br>，
        // 进而被 serializeRichDom 序列化成 \n，导致 block.raw 末尾意外增长。
        event.preventDefault();
        if (index > 0) {
          // 先把当前块的 rendered 重算一遍，避免它切回展示态时高度变化
          refreshBlockRenderedInPlace(index);
          const target = index - 1;
          focusBlockKeepingPosition(target, false);
          scrollBlockIntoView(target);
        }
        return;
      }
    }
  }
  // ArrowDown: navigate to next block when cursor is on the last line
  if (event.key === "ArrowDown" && !event.shiftKey) {
    const el = event.target as HTMLElement;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
      if (isCaretOnLastLine(el, sel)) {
        // 同样：即使最后一块，也要 preventDefault，避免浏览器在 contenteditable
        // 末尾插入 <br>/<div><br></div>，从而被序列化成空段落。
        event.preventDefault();
        if (index < editorBlocks.value.length - 1) {
          refreshBlockRenderedInPlace(index);
          const target = index + 1;
          focusBlockKeepingPosition(target, true);
          scrollBlockIntoView(target);
        }
        return;
      }
    }
  }
  // Enter: split block or create new
  if (event.key === "Enter" && !event.shiftKey) {
    // Let default behavior for code blocks
    const block = editorBlocks.value[index];
    if (block?.type === "code") return;
    event.preventDefault();
    // Snapshot before structural change so Ctrl+Z can restore
    syncBlockContent(index);
    flushBlocksToContent();
    pushUndoSnapshot(true);
    // Get cursor position and split
    const el = event.target as HTMLElement;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      const isRich = block ? isRichFocusBlock(block) : false;
      let before = "";
      let after = "";
      if (isRich && block) {
        // Clone the DOM on each side of the caret and serialise — innerText
        // would drop `**`/`*` and we'd lose inline formatting on split.
        const beforeRange = document.createRange();
        beforeRange.setStart(el, 0);
        beforeRange.setEnd(range.startContainer, range.startOffset);
        const afterRange = document.createRange();
        afterRange.setStart(range.startContainer, range.startOffset);
        afterRange.setEnd(el, el.childNodes.length);
        before = serializeRichDom(beforeRange.cloneContents()).replace(/^\n+|\n+$/g, "");
        after = serializeRichDom(afterRange.cloneContents()).replace(/^\n+|\n+$/g, "");
        // Preserve heading prefix on the first half (the second half becomes a paragraph)
        if (block.type === "heading" && block.level) {
          before = "#".repeat(Math.max(1, Math.min(6, block.level))) + " " + before;
        }
      } else {
        const preRange = document.createRange();
        preRange.setStart(el, 0);
        preRange.setEnd(range.startContainer, range.startOffset);
        before = preRange.toString();
        after = (el.innerText || "").slice(before.length);
      }
      // Temporarily clear focus to allow rebuild
      focusedBlockIndex.value = null;
      editorBlocks.value[index] = { ...editorBlocks.value[index], raw: before };
      editorBlocks.value.splice(index + 1, 0, {
        type: "paragraph",
        raw: after,
        id: nextBlockId(),
        rendered: cachedRenderMarkdown(after),
      });
      content.value = blocksToMarkdown(editorBlocks.value);
      nextTick(() => focusBlock(index + 1));
    }
  }
  // Backspace at block start: merge with previous block. We use
  // isCaretAtBlockStart instead of `range.startOffset === 0` because in rich
  // mode the DOM has multiple inline text nodes (e.g. inside <strong>), and
  // a literal offset === 0 fires whenever the caret enters any inner text
  // node — which was eating ordinary character deletes.
  if (event.key === "Backspace") {
    const el = event.target as HTMLElement;
    if (index > 0 && isCaretAtBlockStart(el)) {
      event.preventDefault();
      syncBlockContent(index);
      flushBlocksToContent();
      pushUndoSnapshot(true);
      focusedBlockIndex.value = null;
      const prevRaw = editorBlocks.value[index - 1].raw;
      const block = editorBlocks.value[index];
      const currentRaw = block && isRichFocusBlock(block)
        ? serializeRichBlock(el, block)
        : (el.innerText || editorBlocks.value[index].raw);
      editorBlocks.value[index - 1] = {
        ...editorBlocks.value[index - 1],
        raw: prevRaw + currentRaw,
      };
      editorBlocks.value.splice(index, 1);
      content.value = blocksToMarkdown(editorBlocks.value);
      nextTick(() => focusBlock(index - 1));
    }
  }
  // Delete at block end: merge the next block into this one. Symmetric to
  // the Backspace-at-start path so empty lines can be removed from either
  // direction.
  if (event.key === "Delete" && !event.shiftKey) {
    const el = event.target as HTMLElement;
    if (index < editorBlocks.value.length - 1 && isCaretAtBlockEnd(el)) {
      event.preventDefault();
      syncBlockContent(index);
      flushBlocksToContent();
      pushUndoSnapshot(true);
      focusedBlockIndex.value = null;
      const block = editorBlocks.value[index];
      const currentRaw = block && isRichFocusBlock(block)
        ? serializeRichBlock(el, block)
        : (el.innerText || editorBlocks.value[index].raw);
      const nextRaw = editorBlocks.value[index + 1].raw;
      editorBlocks.value[index] = {
        ...editorBlocks.value[index],
        raw: currentRaw + nextRaw,
      };
      editorBlocks.value.splice(index + 1, 1);
      content.value = blocksToMarkdown(editorBlocks.value);
      nextTick(() => focusBlock(index));
    }
  }
}

/* ═══════════════════════════════════════════════════════════
   Source editor (dual mode)
   ═══════════════════════════════════════════════════════════ */
function onBlockKeyup(event: KeyboardEvent, index: number) {
  if (isEditorComposing.value) return;
  const block = editorBlocks.value[index];
  const isRich = block ? isRichFocusBlock(block) : false;
  // In rich mode, refresh marker proximity on every navigation/edit key —
  // selectionchange isn't always reliable for collapsed-caret moves in some
  // engines, so we drive proximity off keyup as well.
  if (isRich) {
    const el = editorRef.value?.querySelector(
      `[data-block-index="${index}"] .block-source`,
    ) as HTMLElement | null;
    if (el) updateMdMarkerProximity(el);
  }
  if (event.key === "Backspace" || event.key === "Delete") {
    const raw = syncBlockContent(index);
    if (!isRich) scheduleBlockAutoRender(index, raw, event.key);
    return;
  }
  if (["*", "_", "`", ")", "]", "$", "~", " ", "|", "-"].includes(event.key)) {
    const raw = syncBlockContent(index);
    if (!isRich) scheduleBlockAutoRender(index, raw, event.key);
  }
}

function onSourceInput() {
  if (isEditorComposing.value) return;
  if (sourceEditorRef.value) {
    content.value = sourceEditorRef.value.value;
  }
  syncSourceScroll();
}

function onSourceKeyup(event: KeyboardEvent) {
  if (isEditorComposing.value) return;
  if (
    sourceEditorRef.value &&
    (event.key === "Backspace" || event.key === "Delete")
  ) {
    content.value = sourceEditorRef.value.value;
  }
}

function onSourceCompositionEnd() {
  isEditorComposing.value = false;
  if (sourceEditorRef.value) {
    content.value = sourceEditorRef.value.value;
  }
  syncSourceScroll();
}

function syncSourceScroll() {
  if (!sourceEditorRef.value) return;
  sourceScrollTop.value = sourceEditorRef.value.scrollTop;
}

/* ═══════════════════════════════════════════════════════════
   Layout toggle
   ═══════════════════════════════════════════════════════════ */
function toggleLayout() {
  editorLayout.value = editorLayout.value === "single" ? "dual" : "single";
  nextTick(() => {
    if (editorLayout.value === "dual" && sourceEditorRef.value) {
      sourceEditorRef.value.value = content.value;
    }
  });
}

/* ═══════════════════════════════════════════════════════════
   Data loading
   ═══════════════════════════════════════════════════════════ */
async function loadFolders() {
  try {
    folders.value = await NoteApi.listFolders();
  } catch {
    folders.value = [];
  }
}

let initialLoadDone = false;

async function loadNotes() {
  try {
    const fetched = await NoteApi.list();
    notes.value = fetched;
  } catch (e) {
    // Only use demo data on first load when notes list is empty
    if (!initialLoadDone && notes.value.length === 0) {
      notes.value = [
        {
          id: "demo",
          title: "GQA 深度解析",
          owner: "me",
          tags: ["attention", "inference"],
          isPublic: false,
          pinned: true,
          contentMarkdown:
            "# 从零实现 LLaMA3 架构：Group Query Attention 深度解析\n\n## 1. 背景与动机\n\n标准的 Multi-Head Attention (MHA) 在推理时需要缓存所有 Key 和 Value 矩阵，随着序列长度增大，KV Cache 的显存占用成为主要瓶颈。GQA 通过多查询头共享少量 KV 头，在不显著损失质量的前提下大幅降低显存。\n\n## 2. 核心实现\n\n```python\nclass GroupQueryAttention(nn.Module):\n    def __init__(self, d_model, n_heads, n_kv_heads):\n        self.n_rep = n_heads // n_kv_heads\n        self.q_proj = nn.Linear(d_model, n_heads * d_model // n_heads)\n```\n\n## 3. 实验结果\n\n在 LLaMA-7B 规模上，GQA (g=8) 相比 MHA 在 A100 上推理吞吐提升约 **2.3×**，MMLU 基准下降不超过 0.5%。\n\n## 4. 总结\n\nGQA 是一种高效的注意力机制优化方案。",
          updatedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        },
      ];
    }
    // If notes already exist (local creates), don't overwrite
  }
  initialLoadDone = true;
  const wanted =
    (route.query.noteId as string | undefined) ||
    (route.params.id as string | undefined);
  const target =
    (wanted && notes.value.find((n) => n.id === wanted)) ||
    notes.value[0] ||
    null;
  if (target && active.value?.id !== target.id) await openNote(target);
}

async function openNote(note: Note) {
  // Flush any pending content sync before switching notes
  if (contentSyncTimer) {
    clearTimeout(contentSyncTimer);
    contentSyncTimer = null;
    flushBlocksToContent();
  }
  // Flush any pending debounced save for the outgoing note so typed changes aren't lost
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (active.value && active.value.id !== note.id) {
      await autoSave();
    }
  }
  suppressAutoSave = true;
  active.value = note;
  // 记录基线 updatedAt 用于并发冲突检测，并清掉上一篇的保存状态
  lastSyncedUpdatedAt.value = note.updatedAt || "";
  conflict.value = null;
  saveStatus.value = "idle";
  saveError.value = "";
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  selectedFolderId.value = note.folderId || "";
  title.value = note.title;
  content.value = note.contentMarkdown;
  focusedBlockIndex.value = null;
  closeInlinePopup();
  aiMessages.value = [];
  aiInput.value = "";
  uploadedFiles.value = [];
  await nextTick();
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  suppressAutoSave = false;
  resetUndoHistory();
  // Do NOT use router.replace here — it causes component remount and state loss
  // URL is only updated on initial load via loadNotes
  nextTick(() => {
    if (editorLayout.value === "dual" && sourceEditorRef.value) {
      sourceEditorRef.value.value = note.contentMarkdown;
    }
  });
}

/* ═══════════════════════════════════════════════════════════
   CRUD
   ═══════════════════════════════════════════════════════════ */
async function createNote(
  preferredTitle?: string,
  folderId?: string | null,
  type: NoteType = "markdown",
) {
  const resolvedTitle = preferredTitle?.trim() || getDefaultNoteTitle(type);
  const tags: string[] = type === "latex" ? ["__type:latex"] : [];
  const defaultContent = type === "latex" ? buildLatexStarter() : "";
  const payload: Partial<Note> = {
    title: resolvedTitle,
    contentMarkdown: defaultContent,
    tags,
    isPublic: false,
    folderId:
      folderId === undefined ? selectedFolderId.value || null : folderId,
  };
  try {
    const created = await NoteApi.create(payload);
    notes.value.unshift(created);
    await openNote(created);
    ui.toast("已创建", "success");
  } catch {
    const localNote: Note = {
      id: `local-${Date.now()}`,
      title: payload.title || getDefaultNoteTitle(type),
      owner: "me",
      tags,
      isPublic: false,
      pinned: false,
      folderId: payload.folderId ?? null,
      contentMarkdown: defaultContent,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    notes.value.unshift(localNote);
    await openNote(localNote);
  }
}

async function createFolder(
  parentId?: string | null,
  preferredName?: string | null,
) {
  const name = preferredName?.trim();
  if (!name) return;
  const siblingCount = folders.value.filter(
    (f) => (f.parentId || null) === (parentId ?? null),
  ).length;
  try {
    const folder = await NoteApi.createFolder({
      name,
      parentId: parentId ?? null,
      orderIndex: siblingCount,
    });
    folders.value.push(folder);
    selectedFolderId.value = folder.id;
    ui.toast("目录已创建", "success", 1600);
  } catch {
    const localFolder: NoteFolder = {
      id: `local-folder-${Date.now()}`,
      name,
      parentId: parentId ?? null,
      orderIndex: siblingCount,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    folders.value.push(localFolder);
    selectedFolderId.value = localFolder.id;
    ui.toast("目录已创建（本地）", "success", 1600);
  }
}

/* ═══════════════════════════════════════════════════════════
   Tree create (new file/folder with type selection)
   ═══════════════════════════════════════════════════════════ */
function beginTreeCreate(
  kind: "folder" | "note",
  parentId: string | null = null,
  noteType: NoteType = "markdown",
) {
  closeTreeMenu();
  treeCreateConfirming = false;
  pendingTreeCreate.value = { kind, parentId, value: "", noteType };
  nextTick(() => {
    const input = document.querySelector(
      ".nf-new-input",
    ) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  });
}

function updateTreeCreateValue(value: string) {
  if (!pendingTreeCreate.value) return;
  pendingTreeCreate.value = { ...pendingTreeCreate.value, value };
}
function cancelTreeCreate() {
  treeCreateConfirming = false;
  pendingTreeCreate.value = null;
}
function handleRootCreateBlur() {
  const draft = pendingTreeCreate.value;
  if (!draft || draft.parentId) return;
  setTimeout(() => {
    if (!treeCreateConfirming && pendingTreeCreate.value?.parentId === null) {
      cancelTreeCreate();
    }
  }, 120);
}
async function confirmTreeCreate(payload: {
  kind: "folder" | "note";
  parentId: string | null;
}) {
  if (treeCreateConfirming) return;
  treeCreateConfirming = true;
  try {
    const draft = pendingTreeCreate.value;
    if (!draft) return;
    pendingTreeCreate.value = null;
    const value =
      draft.value.trim() ||
      (payload.kind === "note"
        ? getDefaultNoteTitle(draft.noteType || "markdown")
        : "新文件夹");
    if (payload.kind === "note")
      await createNote(value, payload.parentId, draft.noteType || "markdown");
    else await createFolder(payload.parentId, value);
  } finally {
    treeCreateConfirming = false;
  }
}

/* ═══════════════════════════════════════════════════════════
   Folder operations
   ═══════════════════════════════════════════════════════════ */
async function renameFolder(folder: NoteFolder) {
  const name = window.prompt("请输入新的目录名称", folder.name)?.trim();
  if (!name || name === folder.name) return;
  try {
    const updated = await NoteApi.updateFolder(folder.id, { name });
    const idx = folders.value.findIndex((f) => f.id === folder.id);
    if (idx >= 0) folders.value[idx] = updated;
    ui.toast("目录已重命名", "success", 1600);
  } catch {
    ui.toast("目录重命名失败", "error");
  }
}

async function removeFolder(folder: NoteFolder) {
  const hasChildren = folders.value.some((f) => f.parentId === folder.id);
  const hasNotes = notes.value.some((n) => n.folderId === folder.id);
  const msg =
    hasChildren || hasNotes
      ? "该目录下仍有子目录或笔记，删除后相关笔记将回到未归档。确定继续吗？"
      : `确定删除目录"${folder.name}"吗？`;
  if (!window.confirm(msg)) return;
  try {
    await NoteApi.removeFolder(folder.id);
    folders.value = folders.value
      .filter((f) => f.id !== folder.id)
      .map((f) =>
        f.parentId === folder.id
          ? { ...f, parentId: folder.parentId ?? null }
          : f,
      );
    notes.value = notes.value.map((n) =>
      n.folderId === folder.id ? { ...n, folderId: null, folder: null } : n,
    );
    ui.toast("目录已删除", "success", 1600);
  } catch {
    ui.toast("目录删除失败", "error");
  }
}

async function renameNote(note: Note) {
  const nextTitle = window.prompt("请输入新的文件名", note.title || "未命名笔记")?.trim();
  if (!nextTitle || nextTitle === note.title) return;
  try {
    const updated = await NoteApi.update(note.id, { title: nextTitle });
    notes.value = notes.value.map((item) =>
      item.id === note.id ? { ...item, ...updated } : item,
    );
    if (active.value?.id === note.id) {
      active.value = { ...active.value, ...updated };
      title.value = updated.title;
    }
    ui.toast("文件已重命名", "success", 1600);
  } catch {
    notes.value = notes.value.map((item) =>
      item.id === note.id ? { ...item, title: nextTitle } : item,
    );
    if (active.value?.id === note.id) {
      active.value = { ...active.value, title: nextTitle };
      title.value = nextTitle;
    }
    ui.toast("文件已重命名（本地）", "success", 1600);
  }
}

async function deleteNote(note: Note) {
  try {
    await NoteApi.remove(note.id);
  } catch {
    /* local fallback */
  }
  notes.value = notes.value.filter((n) => n.id !== note.id);
  if (active.value?.id === note.id) {
    const next = notes.value[0] || null;
    if (next) await openNote(next);
    else {
      active.value = null;
      title.value = "";
      content.value = "";
    }
  }
}

/* ═══════════════════════════════════════════════════════════
   Tree context menu
   ═══════════════════════════════════════════════════════════ */
function closeTreeMenu() {
  treeMenu.value = { visible: false, x: 0, y: 0, folder: null, note: null };
}
function openFolderMenu(payload: { event: MouseEvent; folder: NoteFolder }) {
  pendingTreeCreate.value = null;
  treeMenu.value = {
    visible: true,
    x: Math.min(window.innerWidth - 220, payload.event.clientX),
    y: Math.min(window.innerHeight - 260, payload.event.clientY),
    folder: payload.folder,
    note: null,
  };
}
function openNoteMenu(payload: { event: MouseEvent; note: Note }) {
  pendingTreeCreate.value = null;
  treeMenu.value = {
    visible: true,
    x: Math.min(window.innerWidth - 220, payload.event.clientX),
    y: Math.min(window.innerHeight - 180, payload.event.clientY),
    folder: null,
    note: payload.note,
  };
}
async function executeTreeMenuAction(action: TreeMenuAction) {
  const f = treeMenu.value.folder || null;
  const n = treeMenu.value.note || null;
  closeTreeMenu();
  if (action === "new-child-folder" && f)
    return beginTreeCreate("folder", f.id);
  if (action === "new-child-note" && f)
    return beginTreeCreate("note", f.id, "markdown");
  if (action === "new-child-latex" && f)
    return beginTreeCreate("note", f.id, "latex");
  if (action === "rename-folder" && f) return renameFolder(f);
  if (action === "rename-note" && n) return renameNote(n);
  if (action === "delete-folder" && f) return removeFolder(f);
  if (action === "move-folder-root" && f)
    return moveFolder(
      f,
      null,
      rootFolders.value.filter((x) => x.id !== f.id).length,
    );
  if (action === "open-note" && n) return openNote(n);
  if (action === "delete-note" && n) return deleteNote(n);
  if (action === "export-note" && n) return exportNote(n);
}

/* ═══════════════════════════════════════════════════════════
   Export note
   ═══════════════════════════════════════════════════════════ */
function exportNote(note: Note) {
  const isLatex = (note.tags || []).includes("__type:latex");
  const ext = isLatex ? ".tex" : ".md";
  const mimeType = isLatex ? "application/x-tex" : "text/markdown";
  const content = note.contentMarkdown || "";
  const fileName = (note.title || "无标题").replace(/[/\\:*?"<>|]/g, "_") + ext;

  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  ui.toast(`已导出 ${fileName}`, "success");
}

/* ═══════════════════════════════════════════════════════════
   Drag & drop
   ═══════════════════════════════════════════════════════════ */
function isFolderDescendant(
  sourceId: string,
  candidateParentId?: string | null,
) {
  let cursor = candidateParentId
    ? folderMap.value.get(candidateParentId)
    : undefined;
  while (cursor) {
    if (cursor.id === sourceId) return true;
    cursor = cursor.parentId ? folderMap.value.get(cursor.parentId) : undefined;
  }
  return false;
}
function clearTreeDragState() {
  draggingTreeItem.value = null;
  dragOverTreeKey.value = null;
}
function startTreeDrag(payload: TreeDragPayload) {
  closeTreeMenu();
  pendingTreeCreate.value = null;
  draggingTreeItem.value = payload;
}
function handleTreeDragOver(payload: TreeDropPayload) {
  const source = draggingTreeItem.value;
  if (!source) return;
  if (payload.targetType !== "root" && payload.targetId === source.id) return;
  dragOverTreeKey.value =
    payload.targetType === "root"
      ? "root"
      : `${payload.targetType}:${payload.targetId}`;
}
function applyLocalFolderMove(
  folderId: string,
  targetParentId: string | null,
  targetIndex: number,
) {
  const moving = folderMap.value.get(folderId);
  if (!moving) return;
  const sourceParentId = moving.parentId ?? null;
  const sourceWithout = sortFoldersByTree(
    folders.value.filter(
      (f) => (f.parentId ?? null) === sourceParentId && f.id !== folderId,
    ),
  );
  const targetWithout =
    sourceParentId === targetParentId
      ? sourceWithout
      : sortFoldersByTree(
          folders.value.filter(
            (f) => (f.parentId ?? null) === targetParentId && f.id !== folderId,
          ),
        );
  const insertIndex = Math.max(0, Math.min(targetIndex, targetWithout.length));
  const reordered = [...targetWithout];
  reordered.splice(insertIndex, 0, { ...moving, parentId: targetParentId });
  const updates = new Map<string, Partial<NoteFolder>>();
  reordered.forEach((f, idx) => {
    updates.set(f.id, { parentId: targetParentId, orderIndex: idx });
  });
  if (sourceParentId !== targetParentId)
    sourceWithout.forEach((f, idx) => {
      updates.set(f.id, { parentId: sourceParentId, orderIndex: idx });
    });
  folders.value = folders.value.map((f) =>
    updates.has(f.id) ? { ...f, ...updates.get(f.id)! } : f,
  );
}
function applyLocalNoteMove(
  noteId: string,
  targetFolderId: string | null,
  targetIndex: number,
) {
  const moving = notes.value.find((n) => n.id === noteId);
  if (!moving) return;
  const sourceFolderId = moving.folderId ?? null;
  const sourceSorted = sortNotesByTree(
    notes.value.filter((n) => (n.folderId ?? null) === sourceFolderId),
  );
  const sourceIndex = sourceSorted.findIndex((n) => n.id === noteId);
  const sourceWithout = sourceSorted.filter((n) => n.id !== noteId);
  const targetWithout =
    sourceFolderId === targetFolderId
      ? sourceWithout
      : sortNotesByTree(
          notes.value.filter(
            (n) => (n.folderId ?? null) === targetFolderId && n.id !== noteId,
          ),
        );
  const rawIndex =
    sourceFolderId === targetFolderId &&
    sourceIndex >= 0 &&
    sourceIndex < targetIndex
      ? targetIndex - 1
      : targetIndex;
  const insertIndex = Math.max(0, Math.min(rawIndex, targetWithout.length));
  const targetFolder = targetFolderId
    ? (folderMap.value.get(targetFolderId) ?? null)
    : null;
  const reordered = [...targetWithout];
  reordered.splice(insertIndex, 0, {
    ...moving,
    folderId: targetFolderId,
    folder: targetFolder,
  });
  const updates = new Map<string, Partial<Note>>();
  reordered.forEach((n, idx) => {
    updates.set(n.id, {
      folderId: targetFolderId,
      folder: targetFolder,
      orderIndex: idx,
    });
  });
  if (sourceFolderId !== targetFolderId) {
    const sourceFolder = sourceFolderId
      ? (folderMap.value.get(sourceFolderId) ?? null)
      : null;
    sourceWithout.forEach((n, idx) => {
      updates.set(n.id, {
        folderId: sourceFolderId,
        folder: sourceFolder,
        orderIndex: idx,
      });
    });
  }
  notes.value = notes.value.map((n) =>
    updates.has(n.id) ? { ...n, ...updates.get(n.id)! } : n,
  );
  if (active.value && updates.has(active.value.id)) {
    active.value = { ...active.value, ...updates.get(active.value.id)! };
    selectedFolderId.value = active.value.folderId || "";
  }
}
async function moveFolder(
  folder: NoteFolder,
  parentId: string | null,
  targetIndex?: number,
) {
  const prev = folders.value.map((f) => ({ ...f }));
  const idx =
    targetIndex ??
    folders.value.filter(
      (f) => (f.parentId ?? null) === parentId && f.id !== folder.id,
    ).length;
  applyLocalFolderMove(folder.id, parentId, idx);
  try {
    await NoteApi.reorderFolder({
      folderId: folder.id,
      targetParentId: parentId,
      targetIndex: idx,
    });
  } catch {
    folders.value = prev;
    ui.toast("目录移动失败", "error");
  }
}
async function moveNote(
  note: Note,
  targetFolderId: string | null,
  targetIndex: number,
) {
  const prevNotes = notes.value.map((n) => ({ ...n }));
  const prevActive = active.value ? { ...active.value } : null;
  applyLocalNoteMove(note.id, targetFolderId, targetIndex);
  try {
    await NoteApi.reorder({ noteId: note.id, targetFolderId, targetIndex });
  } catch {
    notes.value = prevNotes;
    active.value = prevActive;
    ui.toast("笔记移动失败", "error");
  }
}
async function handleTreeDrop(payload: TreeDropPayload) {
  const source = draggingTreeItem.value;
  clearTreeDragState();
  if (!source) return;
  if (payload.targetType !== "root" && payload.targetId === source.id) return;
  if (source.kind === "folder") {
    const sf = folderMap.value.get(source.id);
    if (!sf) return;
    if (isFolderDescendant(sf.id, payload.targetParentId)) {
      ui.toast("不能把目录移动到自身或子目录下", "warning");
      return;
    }
    await moveFolder(sf, payload.targetParentId, payload.targetIndex);
    return;
  }
  const sn = notes.value.find((n) => n.id === source.id);
  if (!sn) return;
  await moveNote(sn, payload.targetParentId, payload.targetIndex);
}
async function handleRootTreeDrop() {
  const source = draggingTreeItem.value;
  clearTreeDragState();
  if (!source) return;
  if (source.kind === "folder") {
    const sf = folderMap.value.get(source.id);
    if (!sf || !sf.parentId) return;
    await moveFolder(
      sf,
      null,
      rootFolders.value.filter((f) => f.id !== source.id).length,
    );
    return;
  }
  const sn = notes.value.find((n) => n.id === source.id);
  if (!sn || !sn.folderId) return;
  await moveNote(
    sn,
    null,
    uncategorizedNotes.value.filter((n) => n.id !== source.id).length,
  );
}

/* ═══════════════════════════════════════════════════════════
   Auto save
   ═══════════════════════════════════════════════════════════ */
async function autoSave(opts: { force?: boolean } = {}) {
  if (!active.value) return;
  // 锁定本轮保存目标，避免保存过程中切换笔记导致串改
  const noteId = active.value.id;
  const payloadTitle = title.value;
  const payloadContent = content.value;
  saving.value = true;
  saveStatus.value = "saving";
  saveError.value = "";
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  try {
    const updated = await NoteApi.update(noteId, {
      title: payloadTitle,
      contentMarkdown: payloadContent,
      // force（用户选择"保留我的版本"）时不带基线，直接覆盖服务端
      ...(opts.force
        ? {}
        : { expectedUpdatedAt: lastSyncedUpdatedAt.value || undefined }),
      revisionReason: "autosave",
    } as any);
    // 仅当用户仍停留在同一篇笔记时才回写，避免跨笔记污染
    if (active.value && active.value.id === noteId) {
      active.value = updated;
      lastSyncedUpdatedAt.value = updated.updatedAt || "";
    }
    const idx = notes.value.findIndex((n) => n.id === updated.id);
    if (idx >= 0) notes.value[idx] = updated;
    conflict.value = null;
    saveStatus.value = "saved";
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 409 && err?.response?.data) {
      // 并发冲突：显式暴露，交给用户决定保留哪一份，绝不静默覆盖
      const d = err.response.data;
      conflict.value = {
        serverUpdatedAt: d.serverUpdatedAt || "",
        serverContentMarkdown:
          typeof d.serverContentMarkdown === "string"
            ? d.serverContentMarkdown
            : "",
        serverTitle: typeof d.serverTitle === "string" ? d.serverTitle : "",
      };
      saveStatus.value = "conflict";
    } else {
      // 其它失败（网络/校验/5xx）：暴露错误并 5 秒后自动重试，不再静默吞掉
      saveError.value = err?.message || "保存失败";
      saveStatus.value = "error";
      retryTimer = setTimeout(() => {
        if (active.value && active.value.id === noteId) autoSave();
      }, 5000);
    }
  } finally {
    saving.value = false;
  }
}

// 冲突：保留我的版本 → 强制覆盖服务端
async function resolveConflictKeepMine() {
  conflict.value = null;
  await autoSave({ force: true });
}

// 冲突：采用服务端版本 → 用服务端内容重新打开本篇（复用 openNote 的编辑器重建逻辑）
function resolveConflictUseServer() {
  if (!conflict.value || !active.value) return;
  const merged: Note = {
    ...active.value,
    title: conflict.value.serverTitle,
    contentMarkdown: conflict.value.serverContentMarkdown,
    updatedAt: conflict.value.serverUpdatedAt,
  };
  conflict.value = null;
  void openNote(merged);
}

// 手动立即重试保存
function retrySaveNow() {
  void autoSave();
}

watch([title, content], () => {
  if (!active.value) return;
  if (suppressAutoSave) return;
  pushUndoSnapshot();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(autoSave, 900);
});

watch(
  () => [route.params.id, route.query.noteId],
  async ([id, queryNoteId]) => {
    const wanted =
      (queryNoteId as string | undefined) || (id as string | undefined);
    if (!wanted || !notes.value.length) return;
    if (active.value?.id === wanted) return;
    const found = notes.value.find((n) => n.id === wanted);
    if (found) await openNote(found);
  },
);

/* ═══════════════════════════════════════════════════════════
   Inline AI popup (selection isolation)
   ═══════════════════════════════════════════════════════════ */

/** 重新计算弹窗位置，保证浮层不超出编辑区与视口边界 */
function repositionInlinePopup() {
  const popup = document.querySelector(".inline-ai-popup") as HTMLElement | null;
  if (!popup) return;
  const rect = popup.getBoundingClientRect();
  const host = editorWrapRef.value || document.querySelector(".escr");
  const hostRect = host?.getBoundingClientRect();
  const minLeft = hostRect?.left ?? 0;
  const maxLeft = Math.max(minLeft, (hostRect?.right ?? window.innerWidth) - rect.width);
  const minTop = hostRect?.top ?? 0;
  const maxTop = Math.max(minTop, Math.min(window.innerHeight - rect.height, (hostRect?.bottom ?? window.innerHeight) - rect.height));
  const currentLeft = parseFloat(inlineStyle.value.left || `${rect.left}`);
  const currentTop = parseFloat(inlineStyle.value.top || `${rect.top}`);
  inlineStyle.value = {
    ...inlineStyle.value,
    left: `${Math.min(maxLeft, Math.max(minLeft, currentLeft))}px`,
    top: `${Math.min(maxTop, Math.max(minTop, currentTop))}px`,
  };
}

function escapeInlineHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");
}

// 把"加粗 / 斜体 / 行内代码 / 删除线"等行内 markdown 渲染出来，
// 用于蓝色预显示框中显示 AI 已经按 markdown 语法返回的内容
// （之前直接展示 `**xx**` 字面量给用户）。
function renderInlinePreviewMarkdown(text: string): string {
  // 先 HTML 转义
  let s = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  // 行内代码（先匹配，避免 ** ` 互相干扰）
  s = s.replace(/`([^`\n]+?)`/g, '<code class="ip-code">$1</code>');
  // 加粗 + 斜体（粗斜 > 粗 > 斜）
  s = s.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  // 删除线
  s = s.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
  // 换行
  s = s.replace(/\n/g, "<br>");
  return s;
}

function getFocusedBlockSourceEl(blockIndex?: number) {
  if (typeof blockIndex !== "number") return null;
  return editorRef.value?.querySelector(
    `[data-block-index="${blockIndex}"] .block-source`,
  ) as HTMLElement | null;
}

function setSourceElHtml(el: HTMLElement, html: string) {
  // contentEditable 在末尾是 <br> 或为空时，最后一条空白行光标无法显示，
  // 需要额外的 sentinel <br> 让光标可以落到末行
  let out = html || ""
  if (out === "" || out.endsWith("<br>")) {
    out += "<br>"
  }
  el.innerHTML = out
}

function placeCaretInSourceEl(el: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let node = walker.nextNode() as Text | null;
  while (node) {
    if (remaining <= node.data.length) {
      const range = document.createRange();
      const sel = window.getSelection();
      range.setStart(node, remaining);
      range.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(range);
      return;
    }
    remaining -= node.data.length;
    node = walker.nextNode() as Text | null;
  }
  const range = document.createRange();
  const sel = window.getSelection();
  range.selectNodeContents(el);
  range.collapse(false);
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function restoreInlineSourceDom() {
  if (inlinePreviewAnchor.kind !== "rich") return;
  if (inlinePreviewAnchor.fromRenderedSelection) {
    // Block is in rendered mode; just remove injected highlight spans
    unwrapSelectionHighlight();
    return;
  }
  const blockIdx = inlinePreviewAnchor.blockIndex;
  const el = getFocusedBlockSourceEl(blockIdx);
  if (el === null || typeof blockIdx !== "number") return;
  const block = editorBlocks.value[blockIdx];
  const raw = inlinePreviewAnchor.originalBlockRaw ?? block?.raw ?? "";
  // Re-augment for rich-focus blocks so markers / formatting come back; for
  // source-only blocks just dump raw text as before.
  if (block && isRichFocusBlock(block)) {
    const tmp: EditorBlock = { ...block, raw };
    populateFocusedBlockEl(el, tmp);
    updateMdMarkerProximity(el);
  } else {
    el.innerText = raw;
  }
  placeCaretInSourceEl(el, inlinePreviewAnchor.start);
}

function shouldUseLinePreview(before: string, after: string, preview: string) {
  if (inlineIsSelectionMode.value) return false;
  if (!preview) return false;
  // 用户规则：光标所在行为空（段落首行无字）才采用整行预览，
  // 否则一律 inline。把判断收敛到「当前块为空」即可——
  // 编辑器以 markdown 段落为块，empty block 等价于「光标位于独立空段落」。
  return !before.trim() && !after.trim();
}

let savedRenderedHtml: string | null = null;
let savedRenderedBlockIdx: number | null = null;

/**
 * Inject highlight into block.rendered via Vue reactive data.
 * This ensures the highlight survives Vue's v-html patching.
 */
function wrapSelectionWithHighlight(range: Range) {
  const blockIdx = inlinePreviewAnchor.blockIndex;
  if (typeof blockIdx !== "number") return;
  const block = editorBlocks.value[blockIdx];
  if (!block) return;

  // Save original rendered HTML for restoration
  savedRenderedHtml = block.rendered || "";
  savedRenderedBlockIdx = blockIdx;

  // Get the rendered block element and find the selected text within it
  const blockEl = editorRef.value?.querySelector(
    `[data-block-index="${blockIdx}"] .block-rendered, [data-block-index="${blockIdx}"] .block-heading`,
  ) as HTMLElement | null;

  if (blockEl && blockEl.contains(range.commonAncestorContainer)) {
    // Use the live DOM to wrap selection, then read back the innerHTML
    try {
      const span = document.createElement("span");
      span.className = "inline-selection-lock inline-selection-lock--injected";
      span.style.background = "var(--ad2, rgba(201,120,82,0.22))";
      span.style.color = "inherit";
      const contents = range.extractContents();
      span.appendChild(contents);
      range.insertNode(span);
      // Update block.rendered with the modified HTML so Vue keeps it
      block.rendered = blockEl.innerHTML;
    } catch {
      // Fallback: try string-based injection
      const selectedText = inlineSelection.value;
      if (selectedText && savedRenderedHtml.includes(escapeInlineHtml(selectedText))) {
        block.rendered = savedRenderedHtml.replace(
          escapeInlineHtml(selectedText),
          `<span class="inline-selection-lock inline-selection-lock--injected" style="background:var(--ad2,rgba(201,120,82,0.22));color:inherit">${escapeInlineHtml(selectedText)}</span>`,
        );
      }
    }
  } else {
    // Fallback: string-based injection into rendered HTML
    const selectedText = inlineSelection.value;
    const escapedSelected = escapeInlineHtml(selectedText);
    if (selectedText && savedRenderedHtml.includes(escapedSelected)) {
      block.rendered = savedRenderedHtml.replace(
        escapedSelected,
        `<span class="inline-selection-lock inline-selection-lock--injected" style="background:var(--ad2,rgba(201,120,82,0.22));color:inherit">${escapedSelected}</span>`,
      );
    }
  }
  // Clear browser native selection
  window.getSelection()?.removeAllRanges();
}

/**
 * Restore original rendered HTML, removing injected highlight.
 */
function unwrapSelectionHighlight() {
  if (savedRenderedBlockIdx !== null && savedRenderedHtml !== null) {
    const block = editorBlocks.value[savedRenderedBlockIdx];
    if (block) {
      block.rendered = savedRenderedHtml;
    }
    savedRenderedHtml = null;
    savedRenderedBlockIdx = null;
  }
}

function renderRichInlinePreview() {
  if (inlinePreviewAnchor.kind !== "rich") return;
  const blockIdx = inlinePreviewAnchor.blockIndex;
  const raw = inlinePreviewAnchor.originalBlockRaw ?? editorBlocks.value[blockIdx ?? -1]?.raw ?? "";
  const start = inlinePreviewAnchor.start;
  const end = inlinePreviewAnchor.end;
  const before = raw.slice(0, start);
  const selected = raw.slice(start, end);
  const after = raw.slice(end);
  const preview = inlinePreviewText.value;
  const isLinePreview = shouldUseLinePreview(before, after, preview);
  inlinePreviewDisplayMode.value = isLinePreview ? "line" : "inline";

  if (inlinePreviewAnchor.fromRenderedSelection) {
    // For rendered-mode selections, update block.rendered reactively
    if (typeof blockIdx !== "number" || savedRenderedHtml === null) return;
    const block = editorBlocks.value[blockIdx];
    if (!block) return;
    const previewHtml = preview
      ? `<span class="inline-preview ${isLinePreview ? "inline-preview--line" : "inline-preview--inline"}" aria-label="AI 预显示内容">${renderInlinePreviewMarkdown(preview)}${inlineBusy.value ? '<span class="inline-preview-caret">|</span>' : ""}</span>`
      : "";
    const spacer = isLinePreview && before.trim() && !before.endsWith("\n") ? "<br>" : "";
    const highlightHtml = `<span class="inline-selection-lock inline-selection-lock--injected" style="background:var(--ad2,rgba(201,120,82,0.22));color:inherit">${escapeInlineHtml(selected)}${spacer}${previewHtml}</span>`;
    // Replace the selected text in the original rendered HTML with highlighted version
    const selectedText = inlineSelection.value;
    const escapedSelected = escapeInlineHtml(selectedText);
    if (savedRenderedHtml.includes(escapedSelected)) {
      block.rendered = savedRenderedHtml.replace(escapedSelected, highlightHtml);
    } else {
      // Fallback: try to find in the rendered HTML as-is (for markdown-rendered content)
      block.rendered = savedRenderedHtml.replace(selectedText, highlightHtml);
    }
    return;
  }

  const el = getFocusedBlockSourceEl(blockIdx);
  if (!el) return;
  const selectedHtml = inlineIsSelectionMode.value && selected
    ? `<span class="inline-selection-lock" style="background:var(--ad2,rgba(201,120,82,0.22));color:inherit">${escapeInlineHtml(selected)}</span>`
    : escapeInlineHtml(selected);
  const previewHtml = preview
    ? `<span class="inline-preview ${isLinePreview ? "inline-preview--line" : "inline-preview--inline"}" aria-label="AI 预显示内容">${renderInlinePreviewMarkdown(preview)}${inlineBusy.value ? '<span class="inline-preview-caret">|</span>' : ""}</span>`
    : "";
  const spacer = isLinePreview && before.trim() && !before.endsWith("\n") ? "<br>" : "";
  setSourceElHtml(el, `${escapeInlineHtml(before)}${selectedHtml}${spacer}${previewHtml}${escapeInlineHtml(after)}`);
}

function renderSourceInlinePreview() {
  if (inlinePreviewAnchor.kind !== "source" || !sourceEditorRef.value) return;
  const text = inlinePreviewAnchor.originalText;
  const start = inlinePreviewAnchor.start;
  const end = inlinePreviewAnchor.end;
  const insertAt = inlineIsSelectionMode.value ? end : start;
  sourceEditorRef.value.value = text.slice(0, insertAt) + inlinePreviewText.value + text.slice(insertAt);
  sourceEditorRef.value.setSelectionRange(insertAt, insertAt + inlinePreviewText.value.length);
}

function renderInlinePreview() {
  inlinePreviewBlockIdx.value = inlinePreviewAnchor.blockIndex ?? null;
  inlinePreviewOffset.value = inlineIsSelectionMode.value ? inlinePreviewAnchor.end : inlinePreviewAnchor.start;
  if (inlinePreviewAnchor.kind === "rich") renderRichInlinePreview();
  if (inlinePreviewAnchor.kind === "source") renderSourceInlinePreview();
}

function clearInlinePreview(restoreOriginal = true) {
  inlinePreviewText.value = "";
  inlinePreviewBlockIdx.value = null;
  inlinePreviewOffset.value = 0;
  inlinePreviewDisplayMode.value = "inline";
  if (!restoreOriginal) return;
  if (inlinePreviewAnchor.kind === "rich") {
    restoreInlineSourceDom();
  } else if (inlinePreviewAnchor.kind === "source" && sourceEditorRef.value) {
    sourceEditorRef.value.value = inlinePreviewAnchor.originalText;
    content.value = inlinePreviewAnchor.originalText;
    sourceEditorRef.value.setSelectionRange(inlinePreviewAnchor.start, inlinePreviewAnchor.end);
  }
}

function clearInlineAcceptedHighlight() {
  if (!inlineAccepted.value) return;
  inlineAccepted.value = false;
  if (!inlineAcceptedRange) return;
  if (inlineAcceptedRange.kind === "rich") {
    const blockIdx = inlineAcceptedRange.blockIndex;
    const el = getFocusedBlockSourceEl(blockIdx);
    const raw = typeof blockIdx === "number" ? editorBlocks.value[blockIdx]?.raw || "" : "";
    if (el) {
      el.innerText = raw;
      placeCaretInSourceEl(el, inlineAcceptedRange.end);
    }
  } else if (sourceEditorRef.value) {
    sourceEditorRef.value.value = content.value;
    sourceEditorRef.value.setSelectionRange(inlineAcceptedRange.end, inlineAcceptedRange.end);
  }
  inlineAcceptedRange = null;
}

function renderInlineAcceptedHighlight() {
  if (!inlineAcceptedRange) return;
  inlineAccepted.value = true;
  if (inlineAcceptedRange.kind === "rich") {
    const blockIdx = inlineAcceptedRange.blockIndex;
    const raw = typeof blockIdx === "number" ? editorBlocks.value[blockIdx]?.raw || "" : "";
    const el = getFocusedBlockSourceEl(blockIdx);
    if (!el) return;
    const before = raw.slice(0, inlineAcceptedRange.start);
    const accepted = raw.slice(inlineAcceptedRange.start, inlineAcceptedRange.end);
    const after = raw.slice(inlineAcceptedRange.end);
    setSourceElHtml(
      el,
      `${escapeInlineHtml(before)}<span class="inline-accepted">${escapeInlineHtml(accepted)}</span>${escapeInlineHtml(after)}`,
    );
    placeCaretInSourceEl(el, inlineAcceptedRange.end);
  } else if (sourceEditorRef.value) {
    sourceEditorRef.value.value = content.value;
    sourceEditorRef.value.setSelectionRange(inlineAcceptedRange.start, inlineAcceptedRange.end);
  }
}

function closeInlinePopup() {
  if (inlineAbortCtrl) {
    inlineAbortCtrl.abort();
    inlineAbortCtrl = null;
  }
  clearInlinePreview(true);
  unwrapSelectionHighlight();
  inlinePopupVisible.value = false;
  inlinePrompt.value = "";
  inlineSelection.value = "";
  savedSelectionRange = null;
  inlineIsSelectionMode.value = false;
  inlineHighlightBlockIdx.value = null;
  inlineBusy.value = false;
  inlineUploading.value = false;
  inlineStage.value = "input";
  inlineResult.value = "";
  inlineErr.value = "";
  inlineUploadedFiles.value = [];
  inlinePreviewAnchor = { kind: "none", start: 0, end: 0, originalText: "" };
  if (focusedBlockIndex.value !== null && !inlineAccepted.value) {
    commitBlockToRendered(focusedBlockIndex.value);
  }
  inlineCursorSnap = { kind: "none" };
}

/** Build a simplified summary of the article for low-weight context */
function buildArticleSummary(exclude?: string) {
  let src = content.value || "";
  if (exclude && exclude.trim()) {
    src = src.replace(exclude, "…〔选区〕…");
  }
  return src
    .replace(/```[\s\S]*?```/g, "〔代码块〕")
    .replace(/!\[[^\]]*\]\([^\)]*\)/g, "〔图片〕")
    .replace(/\[([^\]]+)\]\([^\)]*\)/g, "$1")
    .replace(/[#>*`_~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1500);
}

function extractArticleHeadings() {
  return editorBlocks.value
    .map((block) => block.raw.trim())
    .filter((raw) => /^#{1,6}\s+/.test(raw))
    .map((raw) => raw.replace(/^(#{1,6})\s+/, (_m, hashes: string) => `${"  ".repeat(Math.max(0, hashes.length - 1))}- ${raw.replace(/^#{1,6}\s+/, "")}`));
}

function currentSectionHeading(blockIndex?: number) {
  if (typeof blockIndex !== "number") return "";
  for (let i = blockIndex; i >= 0; i--) {
    const raw = editorBlocks.value[i]?.raw.trim() || "";
    if (/^#{1,6}\s+/.test(raw)) return raw.replace(/^#{1,6}\s+/, "");
  }
  return active.value?.title || title.value || "";
}

function computePositionHint(): string {
  if (inlineCursorSnap.kind === "source" && inlineCursorSnap.lineNumber) {
    return `第 ${inlineCursorSnap.lineNumber} 行`;
  }
  if (
    inlineCursorSnap.kind === "rich" &&
    typeof inlineCursorSnap.blockIndex === "number"
  ) {
    const block = editorBlocks.value[inlineCursorSnap.blockIndex];
    return `第 ${inlineCursorSnap.blockIndex + 1} 个段落 (${block?.type || "paragraph"})`;
  }
  if (inlineIsSelectionMode.value) {
    const idx = content.value.indexOf(inlineSelection.value);
    if (idx >= 0) {
      const before = content.value.slice(0, idx);
      const line = before.split("\n").length;
      return `第 ${line} 行（选区）`;
    }
  }
  return "文章末尾";
}

function captureCursorSnapshot() {
  const ta = sourceEditorRef.value;
  if (ta && document.activeElement === ta) {
    const selStart = ta.selectionStart ?? 0;
    const selEnd = ta.selectionEnd ?? selStart;
    const before = ta.value.slice(0, selStart);
    inlineCursorSnap = {
      kind: "source",
      selStart,
      selEnd,
      lineNumber: before.split("\n").length,
    };
    return;
  }
  if (focusedBlockIndex.value !== null) {
    const blockIdx = focusedBlockIndex.value;
    const el = getFocusedBlockSourceEl(blockIdx);
    let offset = 0;
    if (el) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (el.contains(range.startContainer)) {
          const pre = document.createRange();
          pre.selectNodeContents(el);
          pre.setEnd(range.startContainer, range.startOffset);
          offset = pre.toString().length;
        }
      }
    }
    inlineCursorSnap = {
      kind: "rich",
      blockIndex: blockIdx,
      blockOffset: offset,
    };
    return;
  }
  inlineCursorSnap = { kind: "none" };
}

function captureRichSelectionAnchor(sel: Selection) {
  if (!sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const editorRoot = editorWrapRef.value;
  if (!editorRoot || !editorRoot.contains(range.commonAncestorContainer)) return false;
  const blockEl = (range.commonAncestorContainer instanceof HTMLElement
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement
  )?.closest("[data-block-index]") as HTMLElement | null;
  if (!blockEl) return false;
  const blockIdx = Number(blockEl.dataset.blockIndex);
  if (Number.isNaN(blockIdx)) return false;
  const sourceEl = blockEl.querySelector(".block-source") as HTMLElement | null;
  const selectedText = sel.toString();

  if (sourceEl) {
    const preStart = document.createRange();
    preStart.selectNodeContents(sourceEl);
    preStart.setEnd(range.startContainer, range.startOffset);
    const preEnd = document.createRange();
    preEnd.selectNodeContents(sourceEl);
    preEnd.setEnd(range.endContainer, range.endOffset);
    const start = Math.min(preStart.toString().length, preEnd.toString().length);
    const end = Math.max(preStart.toString().length, preEnd.toString().length);
    if (end <= start) return false;
    inlinePreviewAnchor = {
      kind: "rich",
      blockIndex: blockIdx,
      start,
      end,
      originalText: editorBlocks.value[blockIdx]?.raw || sourceEl.innerText || "",
      originalBlockRaw: editorBlocks.value[blockIdx]?.raw || sourceEl.innerText || "",
    };
    inlineCursorSnap = { kind: "rich", blockIndex: blockIdx, blockOffset: end };
    inlinePreviewBlockIdx.value = blockIdx;
    inlinePreviewOffset.value = end;
    return true;
  }

  // If the user selects text while the block is in rendered mode, map the visible
  // sentence back to the raw block where possible, then switch that block into
  // source mode so the locked selection and blue preview can be rendered for real.
  const raw = editorBlocks.value[blockIdx]?.raw || "";
  const normalizedSelection = selectedText.replace(/\s+/g, " ").trim();
  const start = raw.indexOf(selectedText) >= 0
    ? raw.indexOf(selectedText)
    : raw.replace(/\s+/g, " ").indexOf(normalizedSelection);
  if (start < 0 || !normalizedSelection) return false;
  const end = Math.min(raw.length, start + (raw.indexOf(selectedText) >= 0 ? selectedText.length : normalizedSelection.length));
  if (end <= start) return false;
  // Keep block in rendered mode — don't set focusedBlockIndex.
  // Highlight is injected directly into the rendered DOM.
  inlinePreviewAnchor = {
    kind: "rich",
    blockIndex: blockIdx,
    start,
    end,
    originalText: raw,
    originalBlockRaw: raw,
    fromRenderedSelection: true,
  };
  inlineCursorSnap = { kind: "rich", blockIndex: blockIdx, blockOffset: end };
  inlinePreviewBlockIdx.value = blockIdx;
  inlinePreviewOffset.value = end;
  return true;
}

function captureNoSelectionAnchor() {
  captureCursorSnapshot();
  if (inlineCursorSnap.kind === "source" && sourceEditorRef.value) {
    const pos = inlineCursorSnap.selStart ?? 0;
    inlinePreviewAnchor = {
      kind: "source",
      start: pos,
      end: pos,
      originalText: sourceEditorRef.value.value,
    };
    return;
  }
  if (inlineCursorSnap.kind === "rich" && typeof inlineCursorSnap.blockIndex === "number") {
    const blockIdx = inlineCursorSnap.blockIndex;
    const raw = editorBlocks.value[blockIdx]?.raw || "";
    const pos = Math.min(raw.length, Math.max(0, inlineCursorSnap.blockOffset ?? raw.length));
    inlinePreviewAnchor = {
      kind: "rich",
      blockIndex: blockIdx,
      start: pos,
      end: pos,
      originalText: raw,
      originalBlockRaw: raw,
    };
    inlinePreviewBlockIdx.value = blockIdx;
    inlinePreviewOffset.value = pos;
    return;
  }
  const fallback = content.value.length;
  inlinePreviewAnchor = { kind: "source", start: fallback, end: fallback, originalText: content.value };
}

function positionInlinePopup(anchorRect?: DOMRect | null) {
  const editorEl = editorWrapRef.value || document.querySelector(".escr");
  const POPUP_WIDTH = 438;
  const POPUP_EST_HEIGHT = 44;
  let top = 160;
  let left = 120;
  if (editorEl) {
    const rect = editorEl.getBoundingClientRect();

    /* ── Step 1: Try to get a precise caret/selection rect ── */
    let resolved = false;

    // Case A: anchorRect provided (selection mode — from savedSelectionRange or textarea rect)
    if (anchorRect && (anchorRect.width > 0 || anchorRect.height > 0)) {
      top = anchorRect.bottom + 2;
      left = anchorRect.left;
      resolved = true;
    }

    // Case B: Rich mode — use the focused block's .block-source element to get caret position
    if (!resolved && inlineCursorSnap.kind === "rich" && typeof inlineCursorSnap.blockIndex === "number") {
      const blockEl = editorRef.value?.querySelector(
        `[data-block-index="${inlineCursorSnap.blockIndex}"]`,
      ) as HTMLElement | null;
      const sourceEl = blockEl?.querySelector(".block-source") as HTMLElement | null;

      if (sourceEl) {
        // Try to place a zero-width range at the known offset to get precise caret coordinates
        const offset = inlineCursorSnap.blockOffset ?? 0;
        let caretRect: DOMRect | null = null;

        try {
          const walker = document.createTreeWalker(sourceEl, NodeFilter.SHOW_TEXT);
          let remaining = offset;
          let node = walker.nextNode() as Text | null;
          while (node) {
            if (remaining <= node.data.length) {
              const tempRange = document.createRange();
              tempRange.setStart(node, remaining);
              tempRange.collapse(true);
              const rects = tempRange.getClientRects();
              if (rects.length > 0) {
                caretRect = rects[0];
              }
              break;
            }
            remaining -= node.data.length;
            node = walker.nextNode() as Text | null;
          }
          // If offset is beyond all text nodes, use end of last text node
          if (!caretRect && sourceEl.childNodes.length > 0) {
            const lastRange = document.createRange();
            lastRange.selectNodeContents(sourceEl);
            lastRange.collapse(false);
            const lastRects = lastRange.getClientRects();
            if (lastRects.length > 0) caretRect = lastRects[lastRects.length - 1];
          }
        } catch (_) { /* ignore */ }

        if (caretRect && caretRect.height > 0 && caretRect.top > 0) {
          top = caretRect.bottom + 2;
          left = caretRect.left;
          resolved = true;
        } else {
          // Fallback: use block element bottom
          const blockRect = (blockEl as HTMLElement).getBoundingClientRect();
          if (blockRect.height > 0) {
            top = blockRect.bottom + 2;
            left = blockRect.left;
            resolved = true;
          }
        }
      } else if (blockEl) {
        const blockRect = blockEl.getBoundingClientRect();
        if (blockRect.height > 0) {
          top = blockRect.bottom + 2;
          left = blockRect.left;
          resolved = true;
        }
      }
    }

    // Case C: Source mode (textarea)
    if (!resolved && inlineCursorSnap.kind === "source" && sourceEditorRef.value) {
      const ta = sourceEditorRef.value;
      const taRect = ta.getBoundingClientRect();
      // Estimate caret vertical position from line number
      const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      const lineNum = inlineCursorSnap.lineNumber ?? 1;
      const scrollTop = ta.scrollTop;
      const paddingTop = parseFloat(getComputedStyle(ta).paddingTop) || 0;
      top = taRect.top + paddingTop + (lineNum * lineHeight) - scrollTop + 2;
      left = taRect.left + 16;
      resolved = true;
    }

    // Case D: Fallback — center horizontally in editor
    if (!resolved) {
      top = rect.top + 80;
      left = rect.left + Math.max(16, (rect.width - POPUP_WIDTH) / 2);
    }

    /* ── Step 2: Clamp to editor bounds — no clipping ── */
    const minLeft = rect.left;
    const maxLeft = Math.max(minLeft, rect.right - POPUP_WIDTH);
    const minTop = rect.top;
    const maxTop = Math.max(minTop, Math.min(window.innerHeight - POPUP_EST_HEIGHT, rect.bottom - POPUP_EST_HEIGHT));
    top = Math.max(minTop, Math.min(maxTop, top));
    left = Math.max(minLeft, Math.min(maxLeft, left));
  }
  inlineStyle.value = { top: `${top}px`, left: `${left}px`, width: `${POPUP_WIDTH}px` };
}

/** Inline AI assumes the focused block's element contains raw markdown so that
 *  Range.toString() offsets line up with block.raw. When the block is in
 *  rich-focus mode we must transiently swap it to raw-source mode (keeping
 *  caret / selection endpoints in equivalent raw-offset positions). The block
 *  re-enters rich-focus on the next focusBlock cycle after the popup closes. */
function ensureFocusedBlockInSourceMode() {
  const idx = focusedBlockIndex.value;
  if (idx === null) return;
  const block = editorBlocks.value[idx];
  if (!block || !isRichFocusBlock(block)) return;
  const el = editorRef.value?.querySelector(
    `[data-block-index="${idx}"] .block-source`,
  ) as HTMLElement | null;
  if (!el) return;
  if (!el.querySelector(".md-group, strong, b, em, i, code, a, img, del, s")) return;

  const prefix = block.type === "heading" && block.level
    ? "#".repeat(Math.max(1, Math.min(6, block.level))) + " "
    : "";
  const sel = window.getSelection();
  let rawStart = block.raw.length;
  let rawEnd = rawStart;
  if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    const range = sel.getRangeAt(0);
    const r1 = document.createRange();
    r1.setStart(el, 0);
    r1.setEnd(range.startContainer, range.startOffset);
    const r2 = document.createRange();
    r2.setStart(el, 0);
    r2.setEnd(range.endContainer, range.endOffset);
    rawStart = prefix.length + serializeRichDom(r1.cloneContents()).replace(/^\n+|\n+$/g, "").length;
    rawEnd = prefix.length + serializeRichDom(r2.cloneContents()).replace(/^\n+|\n+$/g, "").length;
  }

  el.innerText = block.raw;

  // Walk text nodes of the fresh source DOM to place the equivalent range.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  let remStart = Math.max(0, rawStart);
  let remEnd = Math.max(0, rawEnd);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    if (!startNode && remStart <= len) {
      startNode = node;
      startOff = remStart;
    }
    if (remEnd <= len) {
      endNode = node;
      endOff = remEnd;
      break;
    }
    remStart -= len;
    remEnd -= len;
    node = walker.nextNode() as Text | null;
  }
  const lastText = (el.lastChild?.nodeType === Node.TEXT_NODE ? el.lastChild : null) as Text | null;
  if (!startNode && lastText) { startNode = lastText; startOff = lastText.data.length; }
  if (!endNode && lastText) { endNode = lastText; endOff = lastText.data.length; }
  const newSel = window.getSelection();
  if (startNode && endNode && newSel) {
    try {
      const r = document.createRange();
      r.setStart(startNode, Math.min(startOff, startNode.data.length));
      r.setEnd(endNode, Math.min(endOff, endNode.data.length));
      newSel.removeAllRanges();
      newSel.addRange(r);
    } catch {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      newSel.removeAllRanges();
      newSel.addRange(r);
    }
  }
}

function openInlinePopup() {
  if (inlinePopupVisible.value) return;
  // Immediately cancel any pending auto-render timer to prevent the block from
  // being committed to rendered mode while the inline popup is open.
  if (blockRenderTimer) {
    clearTimeout(blockRenderTimer);
    blockRenderTimer = null;
  }
  // Inline AI works against block.raw offsets — make sure the focused block
  // is in raw-source mode before capturing the selection / caret anchor.
  ensureFocusedBlockInSourceMode();
  clearInlineAcceptedHighlight();
  savedSelectionRange = null;
  inlineIsSelectionMode.value = false;
  inlineHighlightBlockIdx.value = null;
  inlineSelection.value = "";
  inlinePreviewText.value = "";
  inlinePreviewDisplayMode.value = "inline";
  inlineResult.value = "";
  inlineErr.value = "";
  inlineUploadedFiles.value = [];
  inlinePreviewAnchor = { kind: "none", start: 0, end: 0, originalText: "" };

  const ta = sourceEditorRef.value;
  let anchorRect: DOMRect | null = null;
  if (ta && document.activeElement === ta) {
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    inlineCursorSnap = {
      kind: "source",
      selStart: start,
      selEnd: end,
      lineNumber: ta.value.slice(0, start).split("\n").length,
    };
    if (end > start) {
      inlineIsSelectionMode.value = true;
      inlineSelection.value = ta.value.slice(start, end);
    }
    inlinePreviewAnchor = { kind: "source", start, end, originalText: ta.value };
    anchorRect = ta.getBoundingClientRect();
  } else {
    const sel = window.getSelection();
    const selected = sel?.toString() || "";
    if (sel && selected.trim() && captureRichSelectionAnchor(sel)) {
      savedSelectionRange = sel.getRangeAt(0).cloneRange();
      inlineIsSelectionMode.value = true;
      inlineSelection.value = selected;
      inlineHighlightBlockIdx.value = inlinePreviewAnchor.blockIndex ?? null;
      anchorRect = savedSelectionRange.getBoundingClientRect();
      if (inlinePreviewAnchor.fromRenderedSelection) {
        // Block stays in rendered mode. Inject highlight span directly into rendered DOM.
        wrapSelectionWithHighlight(savedSelectionRange);
      } else {
        renderRichInlinePreview();
      }
    }
  }

  if (!inlineIsSelectionMode.value) {
    captureNoSelectionAnchor();
  }

  positionInlinePopup(anchorRect);
  inlineStage.value = "input";
  inlinePopupVisible.value = true;
  nextTick(() => {
    autoResizeInline();
    inlineTextareaRef.value?.focus({ preventScroll: true });
  });
}

function autoResizeInline() {
  const el = inlineTextareaRef.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
}

function getInlineFullContextBounds() {
  if (inlinePreviewAnchor.kind === "source") {
    return {
      fullText: inlinePreviewAnchor.originalText,
      start: inlinePreviewAnchor.start,
      end: inlinePreviewAnchor.end,
      currentParagraph: inlinePreviewAnchor.originalText.slice(
        inlinePreviewAnchor.originalText.lastIndexOf("\n", inlinePreviewAnchor.start - 1) + 1,
        (() => {
          const end = inlinePreviewAnchor.originalText.indexOf("\n", inlinePreviewAnchor.start);
          return end === -1 ? inlinePreviewAnchor.originalText.length : end;
        })(),
      ),
    };
  }
  if (inlinePreviewAnchor.kind === "rich" && typeof inlinePreviewAnchor.blockIndex === "number") {
    const beforeBlocks = editorBlocks.value.slice(0, inlinePreviewAnchor.blockIndex).map((b) => b.raw).join("\n");
    const blockRaw = inlinePreviewAnchor.originalBlockRaw || editorBlocks.value[inlinePreviewAnchor.blockIndex]?.raw || "";
    const prefixLen = beforeBlocks ? beforeBlocks.length + 1 : 0;
    return {
      fullText: blocksToMarkdown(editorBlocks.value),
      start: prefixLen + inlinePreviewAnchor.start,
      end: prefixLen + inlinePreviewAnchor.end,
      currentParagraph: blockRaw,
    };
  }
  return { fullText: content.value, start: content.value.length, end: content.value.length, currentParagraph: "" };
}

async function submitInlineAi() {
  if (!inlinePrompt.value.trim() || inlineBusy.value) return;
  inlineBusy.value = true;
  inlineErr.value = "";
  inlineResult.value = "";
  inlinePreviewText.value = "";
  inlineStage.value = "result";
  renderInlinePreview();

  const positionHint = computePositionHint();
  const articleSummary = buildArticleSummary(
    inlineIsSelectionMode.value ? inlineSelection.value : undefined,
  );
  const bounds = getInlineFullContextBounds();
  const beforeCursor = bounds.fullText.slice(0, bounds.start);
  const afterCursor = bounds.fullText.slice(bounds.end);
  const nearCursorText = `${bounds.fullText.slice(Math.max(0, bounds.start - 50), bounds.start)}▌${bounds.fullText.slice(bounds.end, bounds.end + 50)}`;
  const blockIndex = inlinePreviewAnchor.kind === "rich" ? inlinePreviewAnchor.blockIndex : inlineCursorSnap.blockIndex;

  inlineAbortCtrl = aiInlineStream(
    inlinePrompt.value,
    {
      selection: inlineIsSelectionMode.value ? inlineSelection.value : "",
      articleSummary,
      positionHint,
      beforeCursor: beforeCursor.slice(-100),
      afterCursor: afterCursor.slice(0, 100),
      noteTitle: active.value?.title || title.value,
      articleHeadings: extractArticleHeadings(),
      currentSectionHeading: currentSectionHeading(blockIndex),
      nearCursorText,
      currentParagraph: bounds.currentParagraph,
      history: inlineHistory.value,
      uploadedFiles: inlineUploadedFiles.value.map((file) => ({ name: file.name, url: file.url, size: file.size })),
    },
    (delta) => {
      inlineResult.value += delta;
      inlinePreviewText.value += delta;
      renderInlinePreview();
      nextTick(repositionInlinePopup);
    },
    (fullText) => {
      inlineResult.value = fullText.trim();
      inlinePreviewText.value = inlineResult.value;
      inlineBusy.value = false;
      inlineAbortCtrl = null;
      renderInlinePreview();
      if (!inlineResult.value) {
        inlineErr.value = "AI 未返回内容";
      }
    },
    (errMsg) => {
      inlineErr.value = errMsg || "AI 处理失败，请重试";
      inlineBusy.value = false;
      inlineAbortCtrl = null;
      renderInlinePreview();
    },
    selectedModel.value,
    {
      onAuthRequired: (message) => {
        inlineErr.value = message || "请先登录后再使用 AI 功能。";
        inlineBusy.value = false;
        inlineAbortCtrl = null;
        renderInlinePreview();
        ui.openLogin();
      },
    },
  );
}

function insertAtCursor(text: string) {
  inlinePreviewText.value = text;
  acceptInlineResult();
}

function replaceSelection(text: string) {
  inlinePreviewText.value = text;
  acceptInlineResult();
}

function acceptInlineResult() {
  const text = (inlinePreviewText.value || inlineResult.value).trimEnd();
  if (!text) {
    closeInlinePopup();
    return;
  }
  // Snapshot before AI result is applied so Ctrl+Z can revert
  pushUndoSnapshot(true);
  inlineHistory.value.push({ role: "user", content: inlinePrompt.value.trim() });
  inlineHistory.value.push({ role: "assistant", content: text });
  inlineHistory.value = inlineHistory.value.slice(-8);

  if (inlinePreviewAnchor.kind === "source") {
    const start = inlinePreviewAnchor.start;
    const end = inlinePreviewAnchor.end;
    const replaceStart = inlineIsSelectionMode.value ? start : start;
    const replaceEnd = inlineIsSelectionMode.value ? end : start;
    content.value = inlinePreviewAnchor.originalText.slice(0, replaceStart) + text + inlinePreviewAnchor.originalText.slice(replaceEnd);
    inlineAcceptedRange = { kind: "source", start: replaceStart, end: replaceStart + text.length, text };
    nextTick(() => {
      if (sourceEditorRef.value) sourceEditorRef.value.value = content.value;
      renderInlineAcceptedHighlight();
    });
  } else if (inlinePreviewAnchor.kind === "rich" && typeof inlinePreviewAnchor.blockIndex === "number") {
    // Remove injected highlight spans before modifying block content
    unwrapSelectionHighlight();
    const idx = inlinePreviewAnchor.blockIndex;
    const block = editorBlocks.value[idx];
    const raw = inlinePreviewAnchor.originalBlockRaw ?? block?.raw ?? "";
    const replaceStart = inlineIsSelectionMode.value ? inlinePreviewAnchor.start : inlinePreviewAnchor.start;
    const replaceEnd = inlineIsSelectionMode.value ? inlinePreviewAnchor.end : inlinePreviewAnchor.start;
    const nextRaw = raw.slice(0, replaceStart) + text + raw.slice(replaceEnd);
    if (block) {
      editorBlocks.value[idx] = { ...block, raw: nextRaw, rendered: cachedRenderMarkdown(nextRaw) };
    }
    content.value = blocksToMarkdown(editorBlocks.value);
    inlineAcceptedRange = { kind: "rich", blockIndex: idx, start: replaceStart, end: replaceStart + text.length, text };
    nextTick(renderInlineAcceptedHighlight);
  } else {
    const sep = content.value.endsWith("\n") || !content.value ? "" : "\n\n";
    const start = content.value.length + sep.length;
    content.value = content.value + sep + text;
    inlineAcceptedRange = { kind: "source", start, end: start + text.length, text };
  }
  if (editorLayout.value === "dual" && sourceEditorRef.value) {
    sourceEditorRef.value.value = content.value;
  }
  inlinePreviewText.value = "";
  inlinePreviewDisplayMode.value = "inline";
  inlineResult.value = "";
  inlinePopupVisible.value = false;
  inlinePrompt.value = "";
  inlineBusy.value = false;
  inlineStage.value = "input";
  inlineUploadedFiles.value = [];
  savedSelectionRange = null;
  inlineIsSelectionMode.value = false;
  inlineHighlightBlockIdx.value = null;
  inlinePreviewAnchor = { kind: "none", start: 0, end: 0, originalText: "" };
  inlineCursorSnap = { kind: "none" };
  ui.toast("已采用 AI 结果，按任意键或点击空白可清除蓝色标记", "success", 1600);
}

function backToInput() {
  if (inlineBusy.value && inlineAbortCtrl) {
    inlineAbortCtrl.abort();
    inlineAbortCtrl = null;
  }
  inlineBusy.value = false;
  inlineStage.value = "input";
  inlineErr.value = "";
  clearInlinePreview(true);
  nextTick(() => {
    inlineTextareaRef.value?.focus({ preventScroll: true });
    autoResizeInline();
  });
}

function triggerInlineFileUpload() {
  inlineFileInputRef.value?.click();
}

async function handleInlineFileUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (!files || !files.length) return;
  inlineUploading.value = true;
  for (const file of files) {
    try {
      const result = await NoteApi.uploadAttachmentFile(file);
      inlineUploadedFiles.value.push({
        id: result.id,
        url: result.url,
        name: file.name,
        size: result.size || file.size,
      });
      ui.toast(`已上传：${file.name}`, "success", 1400);
    } catch {
      ui.toast(`上传失败：${file.name}`, "error");
    }
  }
  inlineUploading.value = false;
  input.value = "";
}

function removeInlineUploadedFile(fileId: string) {
  inlineUploadedFiles.value = inlineUploadedFiles.value.filter((file) => file.id !== fileId);
}

function formatInlineFileSize(size: number) {
  if (!Number.isFinite(size)) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/** Handle mousedown inside the popup: prevent default only for non-input areas to keep selection visible */
function onInlinePopupMousedown(event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (target.tagName === "TEXTAREA" || target.tagName === "BUTTON" || target.closest(".iap-file-chip")) {
    event.stopPropagation();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/** Handle key events inside the popup (capture Tab/Esc/Enter) */
function onInlinePopupKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeInlinePopup();
    return;
  }
  if (event.key === "Tab" && (inlinePreviewText.value || inlineResult.value)) {
    event.preventDefault();
    event.stopPropagation();
    acceptInlineResult();
    return;
  }
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (inlineStage.value === "input" || inlineErr.value) submitInlineAi();
  }
}

/* ═══════════════════════════════════════════════════════════
   AI Chat (right panel)
   ═══════════════════════════════════════════════════════════ */
function appendAiMessage(
  role: "user" | "bot",
  text: string,
  result?: ChatResult,
  streaming = false,
) {
  aiMessages.value.push({
    id: `${role}-${uid()}`,
    role,
    text,
    model: result?.model,
    provider: result?.provider,
    streaming,
  });
  nextTick(() => {
    if (aiMessagesWrap.value)
      aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight;
  });
}

function updateLastBotMessage(text: string, streaming = true) {
  const last = [...aiMessages.value]
    .reverse()
    .find((m: AiChatRow) => m.role === "bot");
  if (last) {
    last.text = text;
    last.streaming = streaming;
  }
  nextTick(() => {
    if (aiMessagesWrap.value)
      aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight;
  });
}

let chatAbort: AbortController | null = null;

async function sendAiMessage() {
  const prompt = aiInput.value.trim();
  if (!prompt || aiLoading.value) return;
  appendAiMessage("user", prompt);
  aiInput.value = "";
  aiLoading.value = true;

  const messages: ChatMessage[] = [];
  if (referCurrentFile.value && active.value) {
    messages.push({
      role: "system",
      content: `当前笔记标题：${title.value || active.value.title}\n请保持回答风格专业、简洁。`,
    });
    messages.push({
      role: "system",
      content: `当前笔记内容摘要：${getSnippet(content.value, 1800)}`,
    });
  }
  if (uploadedFiles.value.length) {
    const fileList = uploadedFiles.value
      .map((f) => `- ${f.name} (${(f.size / 1024).toFixed(1)}KB)`)
      .join("\n");
    messages.push({
      role: "system",
      content: `用户附加了以下文件：\n${fileList}`,
    });
  }
  messages.push({ role: "user", content: prompt });

  appendAiMessage("bot", "", undefined, true);

  chatAbort = aiChatStream(
    messages,
    (delta) => {
      updateLastBotMessage(
        ([...aiMessages.value]
          .reverse()
          .find((m: AiChatRow) => m.role === "bot")?.text || "") + delta,
        true,
      );
    },
    (_fullText) => {
      updateLastBotMessage(_fullText, false);
      aiLoading.value = false;
      chatAbort = null;
    },
    (err) => {
      updateLastBotMessage(`错误：${err}`, false);
      aiLoading.value = false;
      chatAbort = null;
    },
    selectedModel.value,
    "chat",
    {
      onAuthRequired: (message) => {
        updateLastBotMessage(message || "请先登录后再使用 AI 功能。", false);
        aiLoading.value = false;
        chatAbort = null;
        ui.openLogin();
      },
    },
  );
}

function applySkill(skill: SkillPreset) {
  selectedSkill.value = skill.key;
  aiInput.value = skill.prompt;
  aiOptionSection.value = null;
}
function toggleOption(section: Exclude<AiOptionSection, null>) {
  aiOptionFilter.value = "";
  aiOptionSection.value = aiOptionSection.value === section ? null : section;
}
function chooseModel(modelId: string) {
  selectedModel.value = modelId;
  aiOptionSection.value = null;
}
function toggleRefCurrent() {
  referCurrentFile.value = !referCurrentFile.value;
}

/* ═══════════════════════════════════════════════════════════
   AI File Upload
   ═══════════════════════════════════════════════════════════ */
function triggerFileUpload() {
  aiFileInput.value?.click();
}

async function handleFileUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (!files || !files.length) return;
  for (const file of files) {
    try {
      const result = await uploadFile(file);
      uploadedFiles.value.push({
        id: result.id,
        url: result.url,
        name: file.name,
        size: result.size,
      });
      ui.toast(`已上传：${file.name}`, "success", 1600);
    } catch {
      ui.toast(`上传失败：${file.name}`, "error");
    }
  }
  input.value = "";
}

function removeUploadedFile(fileId: string) {
  uploadedFiles.value = uploadedFiles.value.filter((f) => f.id !== fileId);
}

/* ═══════════════════════════════════════════════════════════
   Image paste/drop upload
   ═══════════════════════════════════════════════════════════ */
async function handleEditorPaste(event: ClipboardEvent) {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      event.preventDefault();
      const file = item.getAsFile();
      if (!file) continue;
      try {
        const result = await uploadFile(file);
        const imgMd = `![${file.name}](${result.url})`;
        content.value += "\n\n" + imgMd;
        if (editorLayout.value === "dual" && sourceEditorRef.value) {
          sourceEditorRef.value.value = content.value;
        }
        ui.toast("图片已上传", "success", 1600);
      } catch {
        ui.toast("图片上传失败", "error");
      }
    }
  }
}

async function handleEditorDrop(event: DragEvent) {
  const files = event.dataTransfer?.files;
  if (!files || !files.length) return;
  for (const file of files) {
    if (file.type.startsWith("image/")) {
      event.preventDefault();
      try {
        const result = await uploadFile(file);
        const imgMd = `![${file.name}](${result.url})`;
        content.value += "\n\n" + imgMd;
        if (editorLayout.value === "dual" && sourceEditorRef.value) {
          sourceEditorRef.value.value = content.value;
        }
        ui.toast("图片已上传", "success", 1600);
      } catch {
        ui.toast("图片上传失败", "error");
      }
    }
  }
}

/* ═══════════════════════════════════════════════════════════
   Sidebar resize
   ═══════════════════════════════════════════════════════════ */
function toggleLeftSidebar() {
  leftCollapsed.value = !leftCollapsed.value;
}
function toggleRightPanel() {
  rightCollapsed.value = !rightCollapsed.value;
}

function startResize(side: "left" | "right", event: MouseEvent) {
  event.preventDefault();
  const startX = event.clientX;
  const startWidth = side === "left" ? leftWidth.value : rightWidth.value;
  const onMove = (e: MouseEvent) => {
    const delta = e.clientX - startX;
    if (side === "left") {
      leftWidth.value = Math.min(340, Math.max(180, startWidth + delta));
      leftCollapsed.value = false;
    } else {
      rightWidth.value = Math.min(480, Math.max(240, startWidth - delta));
      rightCollapsed.value = false;
    }
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    cleanupResize = null;
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
  cleanupResize = onUp;
}

/* ═══════════════════════════════════════════════════════════
   Global event handlers
   ═══════════════════════════════════════════════════════════ */
function bindOutsideClick() {
  outsideClickHandler = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest(".nai-inp-area")) aiOptionSection.value = null;
    if (inlineAccepted.value && !target.closest(".inline-ai-popup")) {
      clearInlineAcceptedHighlight();
    }
    if (!target.closest(".nfs") && !target.closest(".tree-ctx-menu"))
      closeTreeMenu();
  };
  document.addEventListener("click", outsideClickHandler);
}

function bindGlobalHotkeys() {
  const handler = (event: KeyboardEvent) => {
    // When the inline popup is visible, it owns Tab/Esc/Enter.
    if (inlinePopupVisible.value) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeInlinePopup();
        return;
      }
      if (event.key === "Tab" && (inlinePreviewText.value || inlineResult.value)) {
        event.preventDefault();
        acceptInlineResult();
        return;
      }
    } else if (inlineAccepted.value && event.key.length === 1) {
      clearInlineAcceptedHighlight();
    }
    // Ctrl+Esc: toggle focus between editor and AI input
    if ((event.ctrlKey || event.metaKey) && event.key === "Escape") {
      event.preventDefault();
      const textarea = document.getElementById(
        "naiInput",
      ) as HTMLTextAreaElement | null;
      if (document.activeElement === textarea) editorRef.value?.focus();
      else textarea?.focus();
    }
    // Ctrl+Z / Cmd+Z: Undo
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === "z" || event.key === "Z") && !event.altKey) {
      event.preventDefault();
      // In rich mode, flush current block content before undo
      if (isRichSingleMode.value && focusedBlockIndex.value !== null) {
        flushBlocksToContent();
      }
      applyUndo();
      return;
    }
    // Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y / Cmd+Y: Redo
    if (
      ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === "z" || event.key === "Z")) ||
      ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === "y" || event.key === "Y"))
    ) {
      event.preventDefault();
      applyRedo();
      return;
    }
    // Alt+I global
    if (
      event.altKey &&
      (event.key === "i" || event.key === "I") &&
      !inlinePopupVisible.value
    ) {
      event.preventDefault();
      openInlinePopup();
    }
  };
  window.addEventListener("keydown", handler, true);
  return () => window.removeEventListener("keydown", handler, true);
}

let unbindGlobalHotkeys: (() => void) | null = null;

function autoResizeAiInput(event: Event) {
  const el = event.target as HTMLTextAreaElement;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
}

/** Refresh marker proximity on any selection change while a rich block is focused.
 *  Covers mouse clicks and arrow-key caret moves that don't fire `input`. */
function handleRichSelectionChange() {
  const idx = focusedBlockIndex.value;
  if (idx === null) return;
  const block = editorBlocks.value[idx];
  if (!block || !isRichFocusBlock(block)) return;
  const el = editorRef.value?.querySelector(
    `[data-block-index="${idx}"] .block-source`,
  ) as HTMLElement | null;
  if (el) updateMdMarkerProximity(el);
}

// 关闭/刷新页面前，若有未保存或保存失败/冲突的内容，提示用户，避免直接丢数据
function beforeUnloadGuard(e: BeforeUnloadEvent) {
  const dirty =
    saveStatus.value === "error" ||
    saveStatus.value === "conflict" ||
    saving.value ||
    saveTimer !== null;
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
}

onMounted(async () => {
  await Promise.all([loadNotes(), loadFolders()]);
  bindOutsideClick();
  unbindGlobalHotkeys = bindGlobalHotkeys();
  document.addEventListener("selectionchange", handleRichSelectionChange);
  window.addEventListener("beforeunload", beforeUnloadGuard);
});

onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", beforeUnloadGuard);
  // Flush any pending debounced save so user typing isn't lost on route change
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (active.value) {
      void autoSave();
    }
  }
  if (contentSyncTimer) {
    clearTimeout(contentSyncTimer);
    contentSyncTimer = null;
    flushBlocksToContent();
  }
  if (blockRenderTimer) clearTimeout(blockRenderTimer);
  if (chatAbort) chatAbort.abort();
  if (outsideClickHandler)
    document.removeEventListener("click", outsideClickHandler);
  if (cleanupResize) cleanupResize();
  if (unbindGlobalHotkeys) unbindGlobalHotkeys();
  document.removeEventListener("selectionchange", handleRichSelectionChange);
});
</script>

<template>
  <div
    id="page-notes"
    class="page on"
    :class="{ 'nfs-collapsed': leftCollapsed, 'nai-collapsed': rightCollapsed }"
  >
    <!-- ═══ LEFT FILE TREE SIDEBAR ═══ -->
    <aside
      ref="leftSidebar"
      class="nfs"
      :class="{ collapsed: leftCollapsed }"
      :style="{ width: leftCollapsed ? undefined : leftWidth + 'px' }"
    >
      <div class="nfs-head">
        <span class="nfs-title">文件</span>
        <div class="nfs-acts">
          <button
            class="nfs-btn"
            title="新建文件夹"
            @click="beginTreeCreate('folder', null)"
          >
            📁
          </button>
          <button
            class="nfs-btn nfs-btn--primary"
            title="新建 Markdown"
            @click.stop="beginTreeCreate('note', null, 'markdown')"
          >
            +
          </button>
          <button
            class="nfs-btn"
            title="新建 LaTeX"
            @click.stop="beginTreeCreate('note', null, 'latex')"
          >
            ∑
          </button>

          <button class="nfs-btn" title="折叠" @click="toggleLeftSidebar">
            ‹
          </button>
        </div>
      </div>
      <div
        class="nfs-body"
        @dragover.prevent="
          handleTreeDragOver({
            targetType: 'root',
            targetParentId: null,
            targetIndex: rootFolders.length + uncategorizedNotes.length,
          })
        "
        @drop.prevent="handleRootTreeDrop"
        @dragend="clearTreeDragState"
      >
        <!-- Root folders -->
        <NotesFolderTreeNode
          v-for="folder in rootFolders"
          :key="folder.id"
          :folder="folder"
          :all-folders="folders"
          :all-notes="notes"
          :folder-children-map="folderChildrenMap"
          :folder-notes-map="folderNotesMap"
          :active-note-id="active?.id || ''"
          :pending-create="pendingTreeCreate"
          :drag-over-key="dragOverTreeKey"
          @select-note="openNote"
          @folder-context="openFolderMenu"
          @note-context="openNoteMenu"
          @create-input="updateTreeCreateValue"
          @create-confirm="confirmTreeCreate"
          @create-cancel="cancelTreeCreate"
          @drag-start="startTreeDrag"
          @drag-over="handleTreeDragOver"
          @drop="handleTreeDrop"
        />
        <!-- Uncategorized notes -->
        <div class="nf-children">
          <div
            v-for="note in uncategorizedNotes"
            :key="note.id"
            class="nf-file"
            :class="{ on: active?.id === note.id }"
            draggable="true"
            @click="openNote(note)"
            @contextmenu.prevent="openNoteMenu({ event: $event, note })"
            @dragstart="
              startTreeDrag({ kind: 'note', id: note.id, parentId: null })
            "
            @dragover.prevent="
              handleTreeDragOver({
                targetType: 'note',
                targetId: note.id,
                targetParentId: null,
                targetIndex: uncategorizedNotes.indexOf(note),
              })
            "
            @drop.prevent="
              handleTreeDrop({
                targetType: 'note',
                targetId: note.id,
                targetParentId: null,
                targetIndex: uncategorizedNotes.indexOf(note),
              })
            "
          >
            <span style="font-size: 12px">{{
              getNoteType(note) === "latex" ? "📐" : "📄"
            }}</span>
            <span>{{ note.title || "无标题" }}</span>
          </div>
        </div>
        <!-- Pending create at root -->
        <div
          v-if="pendingTreeCreate && !pendingTreeCreate.parentId"
          class="nf-new-item"
          :class="{ file: pendingTreeCreate.kind === 'note' }"
        >
          <span style="font-size: 12px">{{
            pendingTreeCreate.kind === "folder"
              ? "📁"
              : pendingTreeCreate.noteType === "latex"
                ? "📐"
                : "📄"
          }}</span>
          <input
            class="nf-new-input"
            :value="pendingTreeCreate.value"
            :placeholder="
              pendingTreeCreate.kind === 'folder' ? '文件夹名称' : '文件名'
            "
            @input="
              updateTreeCreateValue(($event.target as HTMLInputElement).value)
            "
            @keydown.enter.prevent="
              confirmTreeCreate({
                kind: pendingTreeCreate!.kind,
                parentId: null,
              })
            "
            @keydown.escape.prevent="cancelTreeCreate"
            @blur="handleRootCreateBlur"
          />
        </div>
      </div>
      <div class="nfs-resizer" @mousedown="startResize('left', $event)"></div>
    </aside>

    <!-- Left expand strip -->
    <div class="nfs-expand-strip" @click="toggleLeftSidebar"></div>

    <!-- ═══ NOTES BODY (TOC + Editor + AI) ═══ -->
    <div class="notes-body">
      <div class="notes-row">
        <!-- ═══ TOC SIDEBAR ═══ -->
        <div
          class="ntoc"
          :class="{
            show: showToc && tocItems.length > 0,
            collapsed: !showToc,
            empty: tocItems.length === 0,
          }"
        >
          <div class="ntoc-head">
            <span class="ntoc-title">目录</span>
            <button
              class="ntoc-toggle"
              :title="showToc ? '折叠目录' : '展开目录'"
              @click="showToc = !showToc"
            >
              {{ showToc ? "‹" : "›" }}
            </button>
          </div>
          <div class="ntoc-body" v-show="showToc">
            <div v-if="tocItems.length === 0" class="ntoc-empty">
              暂无标题
            </div>
            <div
              v-for="item in tocItems"
              :key="item.id"
              class="ntoc-item"
              :class="{
                on: tocActiveId === item.id,
                h2: item.level === 2,
                h3: item.level >= 3,
              }"
              @click="scrollToHeading(item)"
            >
              {{ item.text }}
            </div>
          </div>
        </div>

        <!-- TOC expand strip when collapsed -->
        <div
          v-if="!showToc"
          class="ntoc-expand-strip"
          title="展开目录"
          @click="showToc = true"
        ></div>

        <!-- ═══ EDITOR CENTER ═══ -->
        <div class="ecent" ref="editorWrapRef">
          <div class="ework">
            <!-- Single column: rich Markdown editor (Typora-like) -->
            <div
              v-if="isRichSingleMode"
              class="escr"
              @drop.prevent="handleEditorDrop"
              @dragover.prevent
              @click.self="onEditorSurfaceClick($event)"
            >
              <div class="ein block-editor-surface block-editor-surface--single" ref="editorRef" @click.self="onEditorSurfaceClick($event)">
                <div
                  v-for="(block, index) in editorBlocks"
                  :key="block.id"
                  class="editor-block"
                  :class="{
                    focused: focusedBlockIndex === index,
                    'ai-highlight': inlineHighlightBlockIdx === index,
                    'ai-highlight--selection': inlineHighlightBlockIdx === index && inlineIsSelectionMode,
                    'editor-block--with-lines': showLineNumbers,
                  }"
                  :data-block-index="index"
                >
                  <div v-if="showLineNumbers" class="editor-block-line-gutter">
                    <div
                      v-for="lineNumber in richBlockLineNumbers[index]"
                      :key="`${index}-${lineNumber}`"
                      class="editor-block-line"
                    >
                      {{ lineNumber }}
                    </div>
                  </div>
                  <div class="editor-block-main">
                    <div
                      v-if="focusedBlockIndex === index"
                      :class="getSourceBlockClass(block)"
                      contenteditable="true"
                      spellcheck="false"
                      @input="onBlockInput(index)"
                      @keydown="onBlockKeydown($event, index)"
                      @keyup="onBlockKeyup($event, index)"
                      @blur="blurBlock(index)"
                      @compositionstart="onEditorCompositionStart"
                      @compositionend="onBlockCompositionEnd(index)"
                    ></div>
                    <div
                      v-else-if="block.type === 'empty'"
                      class="block-empty"
                      @click="focusBlock(index)"
                    ></div>
                    <div
                      v-else
                      :class="getRenderedBlockClass(block)"
                      v-html="block.rendered || '&nbsp;'"
                      @click="focusBlock(index)"
                    ></div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Single column: source editor for LaTeX -->
            <div
              v-else-if="editorLayout === 'single'"
              class="escr"
              @drop.prevent="handleEditorDrop"
              @dragover.prevent
            >
              <div class="ein" ref="editorRef">
                <div class="source-editor-shell" :class="{ 'with-lines': showLineNumbers }">
                  <div v-if="showLineNumbers" class="line-number-gutter" ref="lineNumberGutterRef">
                    <div class="line-number-track" :style="{ transform: `translateY(-${sourceScrollTop}px)` }">
                      <div v-for="line in sourceLineNumbers" :key="`single-${line}`" class="line-number-item">{{ line }}</div>
                    </div>
                  </div>
                  <textarea
                    ref="sourceEditorRef"
                    class="source-textarea single-textarea"
                    :class="{ 'with-lines': showLineNumbers }"
                    :value="content"
                    @input="onSourceInput"
                    @scroll="syncSourceScroll"
                    @compositionstart="onEditorCompositionStart"
                    @compositionend="onSourceCompositionEnd"
                    @keyup="onSourceKeyup"
                    @paste="handleEditorPaste"
                    :placeholder="
                      noteType === 'latex'
                        ? '在此输入 LaTeX...'
                        : '在此输入 Markdown...'
                    "
                    spellcheck="false"
                  ></textarea>
                </div>
              </div>
            </div>

            <!-- Dual column: left=source, right=preview -->
            <div v-if="editorLayout === 'dual'" class="dual-container">
              <div class="escr dual-source">
                <div class="ein">
                  <div class="source-editor-shell" :class="{ 'with-lines': showLineNumbers }">
                    <div v-if="showLineNumbers" class="line-number-gutter" ref="lineNumberGutterRef">
                      <div class="line-number-track" :style="{ transform: `translateY(-${sourceScrollTop}px)` }">
                        <div v-for="line in sourceLineNumbers" :key="`dual-${line}`" class="line-number-item">{{ line }}</div>
                      </div>
                    </div>
                    <textarea
                      ref="sourceEditorRef"
                      class="source-textarea"
                      :class="{ 'with-lines': showLineNumbers }"
                      :value="content"
                      @input="onSourceInput"
                      @scroll="syncSourceScroll"
                      @compositionstart="onEditorCompositionStart"
                      @compositionend="onSourceCompositionEnd"
                      @keyup="onSourceKeyup"
                      @paste="handleEditorPaste"
                      :placeholder="
                        noteType === 'latex'
                          ? '在此输入 LaTeX...'
                          : '在此输入 Markdown...'
                      "
                      spellcheck="false"
                    ></textarea>
                  </div>
                </div>
              </div>
              <div class="dual-divider"></div>
              <div class="escr dual-preview" ref="previewRef">
                <div class="ein">
                  <div class="md-body" v-html="renderedPreview"></div>
                </div>
              </div>
            </div>
          </div>

          <!-- Status bar -->
            <div class="ebar">
              <span>字数: {{ wordCount.toLocaleString() }}</span>
              <span>{{ noteType === "latex" ? "LaTeX" : "MD" }}</span>
              <div
                class="line-toggle"
                @click="showLineNumbers = !showLineNumbers"
              >
                <span class="layout-label" :class="{ active: showLineNumbers }">行号</span>
                <div class="layout-switch" :class="{ dual: showLineNumbers }">
                  <div class="layout-switch-thumb"></div>
                </div>
              </div>

            <div class="layout-toggle" @click="toggleLayout">
              <span
                class="layout-label"
                :class="{ active: editorLayout === 'single' }"
                >单栏</span
              >
              <div
                class="layout-switch"
                :class="{ dual: editorLayout === 'dual' }"
              >
                <div class="layout-switch-thumb"></div>
              </div>
              <span
                class="layout-label"
                :class="{ active: editorLayout === 'dual' }"
                >双栏</span
              >
            </div>
            <span>⚡ {{ activeModelLabel }}</span>
            <span
              ><span class="kbd" style="font-size: 9px">Alt+I</span> 唤出
              AI</span
            >
            <span v-if="saveStatus === 'saving'" style="color: var(--amber)"
              >保存中...</span
            >
            <span v-else-if="saveStatus === 'saved'" style="color: var(--tx3)"
              >已保存</span
            >
            <span
              v-else-if="saveStatus === 'error'"
              style="color: #e5534b; cursor: pointer"
              :title="saveError"
              @click="retrySaveNow"
              >保存失败，点此重试 ⟳</span
            >
            <span v-else-if="saveStatus === 'conflict'" style="color: #e5534b">
              笔记在别处被改动：
              <a
                style="cursor: pointer; text-decoration: underline"
                @click="resolveConflictKeepMine"
                >保留我的</a
              >
              /
              <a
                style="cursor: pointer; text-decoration: underline"
                @click="resolveConflictUseServer"
                >用服务器版本</a
              >
            </span>
          </div>
        </div>

        <!-- ═══ RIGHT AI PANEL ═══ -->
        <div
          ref="rightPanel"
          class="nai"
          :class="{ collapsed: rightCollapsed }"
          :style="{ width: rightCollapsed ? undefined : rightWidth + 'px' }"
          style="position: relative"
        >
          <div
            class="nai-resizer"
            @mousedown="startResize('right', $event)"
          ></div>

          <div class="nai-head">
            <span class="nai-title">🤖 AI 助手</span>
            <div class="nai-acts">
              <button class="nai-btn" title="清空对话" @click="aiMessages = []">
                🗑
              </button>
              <button class="nai-btn" title="折叠" @click="toggleRightPanel">
                ›
              </button>
            </div>
          </div>

          <!-- Empty state -->
          <div v-if="!aiMessages.length" class="nai-empty">
            <div class="nai-robot">🤖</div>
            <div class="nai-hint">
              选中编辑器中的文本，按 <span class="kbd">Alt</span>
              <span class="kbd">I</span> 快速提问<br />
              或在下方输入框中直接提问
            </div>
          </div>

          <!-- Messages -->
          <div v-else ref="aiMessagesWrap" class="nai-msgs">
            <div
              v-for="msg in aiMessages"
              :key="msg.id"
              class="nai-msg"
              :class="msg.role"
            >
              <div
                v-if="msg.role === 'bot'"
                v-html="
                  cachedRenderMarkdown(msg.text || (msg.streaming ? '...' : ''))
                "
              ></div>
              <div v-else>{{ msg.text }}</div>
              <span
                v-if="msg.streaming"
                class="stream-cursor"
                style="font-size: 12px"
                >▌</span
              >
            </div>
          </div>

          <!-- Input area -->
          <div class="nai-inp-area">
            <!-- Option panels (model/skills/context) -->
            <div
              class="nai-opt-panel"
              :class="{ show: aiOptionSection !== null }"
            >
              <!-- Model section -->
              <template v-if="aiOptionSection === 'model'">
                <div class="nai-opt-filter">
                  <input v-model="aiOptionFilter" placeholder="搜索模型..." />
                </div>
                <div class="nai-opt-section">
                  <div class="nai-opt-label">模型</div>
                  <div
                    v-for="m in filteredModels"
                    :key="m.id"
                    class="nai-opt-item"
                    :class="{ active: selectedModel === m.id }"
                    @click="chooseModel(m.id)"
                  >
                    <span>{{ m.label }}</span>
                    <span class="nai-opt-item-right">{{ m.provider }}</span>
                  </div>
                </div>
              </template>
              <!-- Skills section -->
              <template v-if="aiOptionSection === 'skills'">
                <div class="nai-opt-filter">
                  <input v-model="aiOptionFilter" placeholder="搜索技能..." />
                </div>
                <div class="nai-opt-section">
                  <div class="nai-opt-label">技能预设</div>
                  <div
                    v-for="s in filteredSkills"
                    :key="s.key"
                    class="nai-opt-item"
                    :class="{ active: selectedSkill === s.key }"
                    @click="applySkill(s)"
                  >
                    <span>{{ s.label }}</span>
                  </div>
                </div>
              </template>
              <!-- Context section -->
              <template v-if="aiOptionSection === 'context'">
                <div class="nai-opt-section">
                  <div class="nai-opt-label">上下文</div>
                  <div class="nai-opt-item" @click="toggleRefCurrent">
                    <span>引用当前文件</span>
                    <div
                      class="nai-opt-toggle"
                      :class="{ on: referCurrentFile }"
                    ></div>
                  </div>
                  <!-- Uploaded files -->
                  <div
                    v-for="f in uploadedFiles"
                    :key="f.id"
                    class="nai-opt-item"
                  >
                    <span
                      style="
                        overflow: hidden;
                        text-overflow: ellipsis;
                        white-space: nowrap;
                      "
                      >📎 {{ f.name }}</span
                    >
                    <span
                      class="nai-opt-item-right"
                      style="cursor: pointer; color: var(--tx3)"
                      @click="removeUploadedFile(f.id)"
                      >✕</span
                    >
                  </div>
                </div>
              </template>
            </div>

            <!-- Composer -->
            <div class="nai-composer">
              <div class="nai-composer-text">
                <textarea
                  id="naiInput"
                  class="nai-composer-textarea"
                  rows="1"
                  v-model="aiInput"
                  placeholder="输入问题或指令..."
                  @keydown.enter.exact.prevent="sendAiMessage"
                  @input="autoResizeAiInput"
                ></textarea>
              </div>
              <div class="nai-composer-divider"></div>
              <div class="nai-composer-bar">
                <button
                  class="nai-cb-btn"
                  title="上传文件"
                  @click="triggerFileUpload"
                >
                  ＋
                </button>
                <button
                  class="nai-cb-btn"
                  :class="{ active: referCurrentFile }"
                  @click="toggleOption('context')"
                >
                  📎 {{ referCurrentFile ? "当前文件" : "上下文" }}
                </button>
                <button
                  class="nai-cb-btn"
                  :class="{ active: selectedSkill }"
                  @click="toggleOption('skills')"
                >
                  ⚡ Skills
                </button>
                <button class="nai-cb-btn" @click="toggleOption('model')">
                  🧠 {{ activeModelLabel }}
                </button>
                <button
                  class="nai-cb-send"
                  :disabled="aiLoading"
                  @click="sendAiMessage"
                >
                  ↑
                </button>
              </div>
            </div>
            <input
              ref="aiFileInput"
              type="file"
              multiple
              style="display: none"
              @change="handleFileUpload"
            />
          </div>
        </div>

        <!-- Right expand strip -->
        <div class="nai-expand-strip" @click="toggleRightPanel"></div>
      </div>
    </div>

    <!-- ═══ INLINE AI POPUP ═══ -->
    <div
      v-show="inlinePopupVisible"
      class="inline-ai-popup"
      :class="{ show: inlinePopupVisible, 'is-streaming': inlineBusy }"
      :style="inlineStyle"
      @keydown="onInlinePopupKeydown"
      @click.stop
      @mousedown="onInlinePopupMousedown"
    >
      <input
        ref="inlineFileInputRef"
        type="file"
        multiple
        hidden
        @change="handleInlineFileUpload"
      />
      <div class="iap-bar">
        <button
          type="button"
          class="iap-plus"
          :disabled="inlineUploading || inlineBusy"
          :title="inlineUploading ? '上传中' : '上传参考文件'"
          @click="triggerInlineFileUpload"
        >
          <span v-if="inlineUploading" class="iap-spin">◐</span>
          <span v-else>+</span>
        </button>
        <textarea
          ref="inlineTextareaRef"
          class="iap-inp"
          rows="1"
          v-model="inlinePrompt"
          :placeholder="
            inlineIsSelectionMode
              ? '告诉 AI 如何处理选中文字...'
              : '告诉 AI 要在光标处插入什么内容...'
          "
          @input="autoResizeInline"
        ></textarea>
        <button
          type="button"
          class="iap-send"
          :disabled="inlineBusy || !inlinePrompt.trim()"
          @click="inlineStage === 'result' && inlineErr ? backToInput() : submitInlineAi()"
          :title="inlineBusy ? '生成中' : '发送 (Enter)'"
        >
          <span v-if="inlineBusy" class="iap-spin">◐</span>
          <span v-else>➤</span>
        </button>
      </div>

      <div v-if="inlineUploadedFiles.length" class="iap-files">
        <span
          v-for="file in inlineUploadedFiles"
          :key="file.id"
          class="iap-file-chip"
          :title="file.name"
        >
          <span class="iap-file-name">{{ file.name }}</span>
          <span class="iap-file-size">{{ formatInlineFileSize(file.size) }}</span>
          <button type="button" @click="removeInlineUploadedFile(file.id)">×</button>
        </span>
      </div>

      <div v-if="inlineErr" class="iap-err">{{ inlineErr }}</div>
      <div class="iap-foot">
        <span class="iap-mode">
          <span class="iap-dot" :class="{ on: inlineIsSelectionMode }"></span>
          {{ inlineIsSelectionMode ? "选中模式" : "非选中模式" }}
        </span>
        <div class="iap-keys">
          <span><span class="iap-kbd">Enter</span> 发送</span>
          <span><span class="iap-kbd">Tab</span> 接受</span>
          <span><span class="iap-kbd">Esc</span> 取消</span>
        </div>
      </div>
    </div>

    <!-- ═══ TREE CONTEXT MENU ═══ -->
    <div
      v-if="treeMenu.visible"
      class="tree-ctx-menu"
      :style="{ left: treeMenu.x + 'px', top: treeMenu.y + 'px' }"
    >
      <template v-if="treeMenu.folder">
        <div
          class="tcm-item"
          @click="executeTreeMenuAction('new-child-folder')"
        >
          📁 新建子文件夹
        </div>
        <div class="tcm-item" @click="executeTreeMenuAction('new-child-note')">
          📄 新建 Markdown
        </div>
        <div class="tcm-item" @click="executeTreeMenuAction('new-child-latex')">
          📐 新建 LaTeX
        </div>
        <div class="tcm-sep"></div>
        <div class="tcm-item" @click="executeTreeMenuAction('rename-folder')">
          ✏️ 重命名
        </div>
        <div
          class="tcm-item"
          @click="executeTreeMenuAction('move-folder-root')"
        >
          📤 移到根目录
        </div>
        <div class="tcm-sep"></div>
        <div
          class="tcm-item tcm-danger"
          @click="executeTreeMenuAction('delete-folder')"
        >
          🗑 删除目录
        </div>
      </template>
      <template v-else-if="treeMenu.note">
        <div class="tcm-item" @click="executeTreeMenuAction('open-note')">
          📝 打开
        </div>
        <div class="tcm-item" @click="executeTreeMenuAction('rename-note')">
          ✏️ 重命名
        </div>
        <div class="tcm-item" @click="executeTreeMenuAction('export-note')">
          📤 导出{{ (treeMenu.note?.tags || []).includes('__type:latex') ? ' .tex' : ' .md' }}
        </div>
        <div class="tcm-sep"></div>
        <div
          class="tcm-item tcm-danger"
          @click="executeTreeMenuAction('delete-note')"
        >
          🗑 删除笔记
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* ═══ AI Input auto-resize helper ═══ */
.nai-composer-textarea {
  overflow: hidden;
}

/* ═══ WYSIWYG Block Editor ═══ */
.block-editor-surface {
  width: 100%;
  min-width: 0;
  height: 100%;
  overflow: auto;
  padding: 2px 10px 28px 8px;
  box-sizing: border-box;
}
.block-editor-surface--single {
  padding-left: 18px;
  padding-right: 14px;
}
.editor-block {
  position: relative;
  cursor: text;
}
.editor-block--with-lines {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  column-gap: 12px;
  align-items: start;
}
.editor-block-line-gutter {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding-top: 2px;
  user-select: none;
}
.editor-block-line {
  height: calc(13px * 1.7);
  color: var(--tx3);
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 12px;
  line-height: 1.7;
  text-align: right;
}
.editor-block-main {
  min-width: 0;
}
.editor-block.focused {
  outline: none;
}
.editor-block.ai-highlight {
  border-radius: 4px;
}
.editor-block.ai-highlight:not(.ai-highlight--selection) {
  background: rgba(212, 132, 74, 0.12);
  outline: 1.5px solid rgba(212, 132, 74, 0.35);
  outline-offset: 1px;
}

/* Source editing mode (monospace) */
.block-source {
  font-family: inherit;
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
  padding: 2px 0;
  outline: none;
  white-space: pre-wrap;
  word-break: break-word;
  min-height: 1.8em;
  background: transparent;
  border-radius: 0;
}
.block-source--code {
  background: var(--s1);
  border-left: 2.5px solid var(--amber);
  border-radius: 7px;
  padding: 14px 16px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--tx);
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
}
.block-source--heading {
  font-size: 15px;
  font-weight: 600;
  color: var(--tx);
}
.block-source--math {
  color: var(--amber);
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
}

/* Rich-focus mode: rendered HTML kept while editing; markdown markers are
   hidden until the caret approaches the formatted span. Targets injected
   elements via :deep() since they live outside the scoped data-v attr. */
/* IMPORTANT: do NOT zero out inner <p> / heading margins here — the rendered
   (.block-rendered / .block-heading) sibling relies on the same browser
   defaults / wrapper margins for its layout. Any divergence causes a height
   jump when focus toggles between rich-focus and blurred state (e.g. arrow
   keys, click). The rules below only enforce shape parity, not reset. */
.block-source :deep(.md-group) {
  display: inline;
}
.block-source :deep(.md-marker) {
  display: none;
  color: var(--tx3, #8895a8);
  font-weight: normal;
  font-style: normal;
  text-decoration: none;
  user-select: none;
  pointer-events: none;
  opacity: 0.85;
}
.block-source :deep(.md-group[data-near-caret="true"] .md-marker) {
  display: inline;
}
.block-source :deep(.md-group--code .md-marker),
.block-source :deep(.md-group--link .md-marker),
.block-source :deep(.md-group--image .md-marker) {
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 0.92em;
}
/* Heading block focused state shares the wrapper margin with .block-heading
   so toggling focus on/off does not shift surrounding blocks vertically. */
.block-source--heading {
  margin: 20px 0 8px;
}
.block-source--heading :deep(h1),
.block-source--heading :deep(h2),
.block-source--heading :deep(h3),
.block-source--heading :deep(h4),
.block-source--heading :deep(h5),
.block-source--heading :deep(h6) {
  margin: 0;
}
/* Mirror the per-level sizing used by the rendered .block-h{1,2,3} so the
   visual transition between focused (rich) and blurred state is seamless. */
.block-source--heading :deep(h1) {
  font-size: 26px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--tx);
}
.block-source--heading :deep(h2) {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
}
.block-source--heading :deep(h3) {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx2);
}
.block-source :deep(.md-group) {
  display: inline;
}
.block-source :deep(.md-marker) {
  display: none;
  color: var(--tx3, #8895a8);
  font-weight: normal;
  font-style: normal;
  text-decoration: none;
  user-select: none;
  pointer-events: none;
  opacity: 0.85;
}
.block-source :deep(.md-group[data-near-caret="true"] .md-marker) {
  display: inline;
}
.block-source :deep(.md-group--code .md-marker),
.block-source :deep(.md-group--link .md-marker),
.block-source :deep(.md-group--image .md-marker) {
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 0.92em;
}

/* Rendered blocks */
.block-rendered {
  border-radius: 0;
  padding: 2px 0;
}
.block-rendered:hover {
  background: transparent;
}
.block-heading {
  margin: 20px 0 8px;
}
.block-h1 {
  font-size: 26px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.35;
}
.block-h2 {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
}
.block-h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx2);
}
.block-empty {
  height: calc(13.5px * 1.8);
  padding: 2px 0;
  cursor: text;
  box-sizing: content-box;
}
.block-list {
  margin: 4px 0;
}
.block-list :deep(ul),
.block-list :deep(ol) {
  padding-left: 20px;
  margin: 4px 0;
}
.block-list :deep(li) {
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
}
.block-blockquote :deep(blockquote) {
  border-left: 3px solid var(--amber);
  padding: 8px 14px;
  margin: 8px 0;
  background: rgba(212, 132, 74, 0.06);
  border-radius: 0 6px 6px 0;
  color: var(--tx2);
  font-size: 13px;
}
.block-image :deep(img) {
  max-width: 100%;
  border-radius: 8px;
  margin: 8px 0;
}
.block-table :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 8px 0;
  font-size: 12.5px;
}
.block-table :deep(th),
.block-table :deep(td) {
  border: 0.5px solid var(--bd);
  padding: 6px 10px;
  text-align: left;
  color: var(--tx2);
}
.block-table :deep(th) {
  background: var(--s1);
  font-weight: 600;
  color: var(--tx);
}
.block-math {
  text-align: center;
  padding: 12px 0;
}

/* ═══ Streaming cursor（AI 对话消息流式输出指示） ═══ */
.stream-cursor {
  color: var(--amber);
  animation: blink 1s step-end infinite;
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}

/* ═══ Dual column mode ═══ */
.dual-container {
  display: flex;
  flex-direction: row;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  height: 100%;
}
.dual-source {
  flex: 1;
  border-right: 0.5px solid var(--bd);
  overflow: auto;
}
.dual-preview {
  flex: 1;
  overflow: auto;
  min-width: 0;
}
.dual-preview .ein {
  overflow: auto;
  height: 100%;
}
.dual-divider {
  width: 0;
}
.source-textarea {
  display: block;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  max-width: none;
  height: 100%;
  min-height: 400px;
  padding: 0 4px 0 2px;
  box-sizing: border-box;
  background: transparent;
  border: none;
  outline: none;
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 13px;
  color: var(--tx);
  line-height: 1.7;
  resize: none;
  tab-size: 2;
}
.source-editor-shell {
  display: flex;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  max-width: none;
  min-height: 100%;
  height: 100%;
}
.source-editor-shell.with-lines {
  gap: 8px;
}
.line-number-gutter {
  flex: 0 0 38px;
  min-width: 38px;
  padding: 0 6px 0 0;
  border-right: 0.5px solid rgba(255, 255, 255, 0.06);
  color: var(--tx3);
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 12px;
  line-height: 1.7;
  text-align: right;
  user-select: none;
  overflow: hidden;
}
.line-number-track {
  will-change: transform;
}
.line-number-item {
  height: calc(13px * 1.7);
}
.source-textarea.with-lines {
  padding-left: 0;
  padding-right: 2px;
}
.source-textarea.single-textarea {
  min-height: 100%;
  height: 100%;
  flex: 1 1 auto;
}
.source-textarea::placeholder {
  color: var(--tx3);
}

.nfs-btn--primary {
  min-width: 28px;
  padding: 0 10px;
  font-size: 16px;
  font-weight: 600;
}

/* ═══ Markdown rendered body ═══ */
.md-body {
  padding: 2px 14px 28px 14px;
  box-sizing: border-box;
  word-wrap: break-word;
  overflow-wrap: break-word;
}
.md-body :deep(h1) {
  font-size: 26px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.35;
  margin: 20px 0 12px;
}
.md-body :deep(h2) {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
  margin: 20px 0 8px;
}
.md-body :deep(h3) {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx2);
  margin: 16px 0 6px;
}
.md-body :deep(p) {
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
  margin-bottom: 12px;
}
.md-body :deep(strong) {
  color: var(--tx);
  font-weight: 600;
}
.md-body :deep(em) {
  font-style: italic;
}
.md-body :deep(code) {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 4px;
  padding: 1px 5px;
  font-family: "Fira Code", monospace;
  font-size: 11.5px;
  color: var(--al);
}
.md-body :deep(pre) {
  background: var(--s1);
  border: 0.5px solid var(--bd);
  border-left: 2.5px solid var(--amber);
  border-radius: 7px;
  padding: 14px 16px;
  font-family: "Fira Code", "Cascadia Code", monospace;
  font-size: 12px;
  line-height: 1.7;
  color: var(--tx2);
  margin: 12px 0;
  overflow-x: auto;
}
.md-body :deep(pre code) {
  background: transparent;
  border: none;
  padding: 0;
  font-size: inherit;
  color: inherit;
}
.md-body :deep(blockquote) {
  border-left: 3px solid var(--amber);
  padding: 8px 14px;
  margin: 8px 0;
  background: rgba(212, 132, 74, 0.06);
  border-radius: 0 6px 6px 0;
  color: var(--tx2);
  font-size: 13px;
}
.md-body :deep(ul),
.md-body :deep(ol) {
  padding-left: 20px;
  margin: 4px 0;
}
.md-body :deep(li) {
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
}
.md-body :deep(img) {
  max-width: 100%;
  border-radius: 8px;
  margin: 8px 0;
}
.md-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 8px 0;
  font-size: 12.5px;
}
.md-body :deep(th),
.md-body :deep(td) {
  border: 0.5px solid var(--bd);
  padding: 6px 10px;
  text-align: left;
  color: var(--tx2);
}
.md-body :deep(th) {
  background: var(--s1);
  font-weight: 600;
  color: var(--tx);
}
.md-body :deep(hr) {
  border: none;
  border-top: 0.5px solid var(--bd);
  margin: 16px 0;
}

/* ═══ Rendered block inline styles ═══ */
.block-rendered :deep(p) {
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
  margin-bottom: 0;
}
.block-rendered :deep(strong) {
  color: var(--al);
  font-weight: 600;
}
.block-rendered :deep(em) {
  font-style: italic;
}
.block-rendered :deep(code) {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 4px;
  padding: 1px 5px;
  font-family: "Fira Code", monospace;
  font-size: 11.5px;
  color: var(--al);
}
.block-rendered :deep(pre) {
  background: var(--s1);
  border: 0.5px solid var(--bd);
  border-left: 2.5px solid var(--amber);
  border-radius: 7px;
  padding: 14px 16px;
  font-family: "Fira Code", "Cascadia Code", monospace;
  font-size: 12px;
  line-height: 1.7;
  color: var(--tx2);
  overflow-x: auto;
}
.block-rendered :deep(pre code) {
  background: transparent;
  border: none;
  padding: 0;
  font-size: inherit;
  color: inherit;
}
.block-heading :deep(h1),
.block-heading :deep(h2),
.block-heading :deep(h3) {
  margin: 0;
}
.block-h1 :deep(h1) {
  font-size: 26px;
  font-weight: 700;
  color: var(--tx);
}
.block-h2 :deep(h2) {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
}
.block-h3 :deep(h3) {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx2);
}

/* ═══ Tree context menu ═══ */
.tree-ctx-menu {
  position: fixed;
  z-index: 500;
  background: var(--s1);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
  padding: 4px 0;
  min-width: 180px;
}
.tcm-item {
  padding: 7px 14px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  transition: background 0.12s;
  display: flex;
  align-items: center;
  gap: 6px;
}
.tcm-item:hover {
  background: var(--s2);
  color: var(--tx);
}
.tcm-danger {
  color: #e55;
}
.tcm-danger:hover {
  background: rgba(238, 85, 85, 0.1);
  color: #f66;
}
.tcm-sep {
  height: 0.5px;
  background: var(--bd);
  margin: 4px 8px;
}

/* ═══ Note type selector menu ═══ */
.note-type-menu {
  position: fixed;
  z-index: 500;
  background: var(--s1);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
  padding: 4px 0;
  min-width: 160px;
}

/* ═══ Layout toggle slider ═══ */
.line-toggle,
.layout-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
.ecent,
.ework,
.escr,
.ein {
  min-height: 0;
  min-width: 0;
  height: 100%;
}
.ecent,
.ework {
  flex: 1 1 auto;
  width: 100%;
  display: flex;
  flex-direction: column;
}
.ntoc {
  flex: 0 0 176px;
  width: 176px;
  min-width: 176px;
  padding: 8px 0 8px 6px;
  box-sizing: border-box;
  transition: width 0.18s ease, min-width 0.18s ease, flex-basis 0.18s ease, padding 0.18s ease;
}
.ntoc.collapsed {
  flex: 0 0 24px;
  width: 24px;
  min-width: 24px;
  padding: 8px 0 8px 4px;
}
.ntoc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 8px 6px 6px;
  font-size: 11px;
  letter-spacing: 0.4px;
  color: var(--tx3);
  text-transform: uppercase;
}
.ntoc.collapsed .ntoc-head {
  justify-content: center;
  padding: 2px 0 6px 0;
}
.ntoc.collapsed .ntoc-title {
  display: none;
}
.ntoc-title {
  font-weight: 600;
}
.ntoc-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  background: transparent;
  border: 0.5px solid var(--bd2, rgba(255, 255, 255, 0.12));
  border-radius: 4px;
  color: var(--tx3);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.12s, border-color 0.12s, background 0.12s;
}
.ntoc-toggle:hover {
  color: var(--amber, #d4844a);
  border-color: var(--amber, #d4844a);
}
.ntoc-expand-strip {
  position: relative;
  flex: 0 0 4px;
  width: 4px;
  cursor: pointer;
  background: transparent;
  transition: background 0.12s;
}
.ntoc-expand-strip::after {
  content: "›";
  position: absolute;
  top: 12px;
  left: -2px;
  width: 12px;
  text-align: center;
  font-size: 11px;
  color: var(--tx3);
  opacity: 0.6;
  transition: opacity 0.12s;
}
.ntoc-expand-strip:hover {
  background: rgba(212, 132, 74, 0.12);
}
.ntoc-expand-strip:hover::after {
  opacity: 1;
  color: var(--amber, #d4844a);
}
.ntoc-empty {
  padding: 6px 10px;
  font-size: 11px;
  color: var(--tx3);
  opacity: 0.7;
  font-style: italic;
}
.ntoc-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 8px;
}
.ntoc-item {
  position: relative;
  padding: 6px 10px 6px 12px;
  border-radius: 8px;
  color: var(--tx3);
  font-size: 12px;
  line-height: 1.45;
  cursor: pointer;
  transition: background 0.18s, color 0.18s;
}
.ntoc-item:hover {
  background: rgba(255, 255, 255, 0.04);
  color: var(--tx2);
}
.ntoc-item.on {
  background: rgba(212, 132, 74, 0.1);
  color: var(--amber);
}
.ntoc-item::before {
  content: "";
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
  width: 2px;
  border-radius: 999px;
  background: transparent;
}
.ntoc-item.on::before {
  background: var(--amber);
}
.ntoc-item.h2 {
  padding-left: 24px;
}
.ntoc-item.h3 {
  padding-left: 36px;
}
.escr,
.ein {
  flex: 1 1 auto;
  width: 100%;
  max-width: none;
}
.layout-label {
  font-size: 10px;
  color: var(--tx3);
  transition: color 0.2s;
}
.layout-label.active {
  color: var(--amber);
  font-weight: 600;
}
.layout-switch {
  position: relative;
  width: 28px;
  height: 14px;
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 7px;
  transition: background 0.2s;
}
.layout-switch.dual {
  background: rgba(212, 132, 74, 0.25);
}
.layout-switch-thumb {
  position: absolute;
  top: 1.5px;
  left: 1.5px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--tx2);
  transition:
    transform 0.2s,
    background 0.2s;
}
.layout-switch.dual .layout-switch-thumb {
  transform: translateX(14px);
  background: var(--amber);
}

/* ═══ AI auto-resize ═══ */

/* ═══ Inline AI Popup (Alt+I) — screenshot-aligned community style ═══ */
.inline-ai-popup {
  position: fixed;
  z-index: 600;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 0.12s ease, transform 0.12s ease;
  pointer-events: none;
  max-width: min(438px, calc(100vw - 16px));
  min-width: min(318px, calc(100vw - 16px));
}
.inline-ai-popup.show {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}
.iap-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 42px;
  padding: 6px 10px;
  background: #faf9f7;
  border: 1px solid rgba(180, 175, 168, 0.6);
  border-radius: 14px;
  box-shadow: none;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.iap-bar:focus-within {
  background: #ffffff;
  border-color: rgba(140, 136, 130, 0.7);
  box-shadow: none;
}
.iap-plus,
.iap-send {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 999px;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: transform 0.1s ease, opacity 0.1s ease, background 0.12s ease, border-color 0.12s ease;
}
.iap-plus {
  background: transparent;
  color: #5a5650;
  border: 1.5px solid rgba(140, 136, 130, 0.6);
  font-size: 16px;
}
.iap-plus:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(100, 96, 90, 0.7);
}
.iap-send {
  background: #c8c5c0;
  color: #ffffff;
  border: none;
  font-size: 0;
  position: relative;
}
.iap-send::before {
  content: "";
  width: 0;
  height: 0;
  border-left: 6px solid #ffffff;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  transform: translateX(1px);
}
.iap-send:hover:not(:disabled) {
  background: #a8a5a0;
}
.iap-plus:disabled,
.iap-send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.iap-inp {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 22px;
  max-height: 82px;
  padding: 2px 0 1px;
  background: transparent;
  border: none;
  outline: none;
  resize: none;
  overflow-y: auto;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  color: #3f3f3d;
}
.iap-inp::placeholder {
  color: rgba(120, 115, 108, 0.55);
}
.iap-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 1px 2px 0;
}
.iap-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 220px;
  padding: 3px 6px;
  background: rgba(255, 251, 246, 0.94);
  border: 1px solid rgba(203, 184, 167, 0.70);
  border-radius: 999px;
  color: #6f6258;
  font-size: 11px;
  box-shadow: none;
}
.iap-file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iap-file-size {
  color: rgba(111, 98, 88, 0.60);
}
.iap-file-chip button {
  width: 15px;
  height: 15px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(119, 98, 83, 0.12);
  color: #6b5b50;
  cursor: pointer;
}
.iap-err {
  padding: 3px 7px;
  color: #b42318;
  background: rgba(254, 242, 242, 0.92);
  border: 1px solid rgba(252, 165, 165, 0.48);
  border-radius: 7px;
  font-size: 11px;
}
.iap-foot {
  display: none;
}
.iap-mode,
.iap-keys {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.iap-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.25);
}
.iap-dot.on {
  background: #75cbd7;
  box-shadow: 0 0 8px rgba(117, 203, 215, 0.45);
}
.iap-kbd {
  display: inline-block;
  padding: 1px 5px;
  margin-right: 2px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.05);
  border: 1px solid rgba(15, 23, 42, 0.10);
  font-family: "Fira Code", "Cascadia Code", "JetBrains Mono", monospace;
  font-size: 10px;
  color: rgba(15, 23, 42, 0.62);
}
.iap-spin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  animation: iap-spin 0.9s linear infinite;
}
.iap-send .iap-spin {
  font-size: 12px;
}
.iap-send:has(.iap-spin)::before {
  display: none;
}
@keyframes iap-spin {
  to { transform: rotate(360deg); }
}
/* Inline AI highlight styles — use :deep() because these spans are injected
   dynamically via innerHTML / setSourceElHtml into contenteditable and v-html
   elements, so they don't carry the Vue scoped data-v attribute. */
.editor-block-main :deep(.inline-preview),
.editor-block-main :deep(.inline-accepted),
.editor-block-main :deep(.inline-selection-lock) {
  border-radius: 0;
  padding: 0 4px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}
.editor-block-main :deep(.inline-preview) {
  background: #9fdce5;
  color: inherit;
  outline: none;
  min-height: 1.35em;
}
.editor-block-main :deep(.inline-preview--inline) {
  display: inline;
}
.editor-block-main :deep(.inline-preview--line) {
  display: inline-block;
  min-width: min(56ch, 100%);
  max-width: 100%;
  padding-top: 2px;
  padding-bottom: 2px;
  white-space: pre-wrap;
  vertical-align: baseline;
}
.editor-block-main :deep(.inline-preview-caret) {
  display: inline-block;
  width: 2px;
  margin-left: 2px;
  color: rgba(42, 77, 83, 0.70);
  font-weight: 700;
  animation: iap-blink 0.7s step-end infinite;
}
/* 预显示框中的行内 markdown 渲染样式：加粗 / 斜体走 <strong>/<em> 默认样式即可，
   行内代码 / 删除线给一点辨识度，但保持与预显示框的蓝色基调协调 */
.editor-block-main :deep(.inline-preview .ip-code) {
  font-family: "Fira Code", "JetBrains Mono", Consolas, monospace;
  font-size: 0.92em;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(42, 77, 83, 0.10);
  border: 0.5px solid rgba(42, 77, 83, 0.18);
}
.editor-block-main :deep(.inline-preview strong) { font-weight: 700; }
.editor-block-main :deep(.inline-preview em) { font-style: italic; }
.editor-block-main :deep(.inline-preview del) { text-decoration: line-through; opacity: 0.78; }
.editor-block-main :deep(.inline-accepted) {
  background: #9fdce5;
  color: inherit;
  outline: none;
}
.editor-block-main :deep(.inline-selection-lock) {
  background: var(--ad2, rgba(201, 120, 82, 0.22));
  color: inherit;
  outline: none;
}
.editor-block.ai-highlight .block-source {
  caret-color: #2f6d76;
}
@keyframes iap-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0; }
}
</style>
