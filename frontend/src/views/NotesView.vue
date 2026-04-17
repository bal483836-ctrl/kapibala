<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NotesFolderTreeNode from '@/components/notes/NotesFolderTreeNode.vue'
import { useRoute, useRouter } from 'vue-router'
import { NoteApi } from '@/api/endpoints'
import type { Note, NoteFolder } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useLazyMarkdown } from '@/composables/useLazyMarkdown'
import {
  aiChat, aiGhostStream, aiInline, aiChatStream, uploadFile,
  getAllModels, type ChatMessage, type ChatResult, type ModelConfig
} from '@/composables/useDeepSeekAi'

/* ── Types ── */
interface AiChatRow { id: string; role: 'user' | 'bot'; text: string; model?: string; provider?: string; streaming?: boolean }
type AiOptionSection = 'context' | 'model' | 'skills' | null
type SkillPreset = { key: string; label: string; prompt: string }
type TreeCreateDraft = { kind: 'folder' | 'note'; parentId: string | null; value: string }
type TreeMenuAction = 'new-child-folder' | 'new-child-note' | 'rename-folder' | 'delete-folder' | 'move-folder-root' | 'open-note' | 'delete-note'
type TreeContextMenuState = { visible: boolean; x: number; y: number; folder?: NoteFolder | null; note?: Note | null }
type TreeDragPayload = { kind: 'folder' | 'note'; id: string; parentId?: string | null }
type TreeDropPayload = { targetType: 'folder' | 'note' | 'root'; targetId?: string; targetParentId: string | null; targetIndex: number }
interface UploadedFile { id: string; url: string; name: string; size: number }

/* ── Refs ── */
const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const notes = ref<Note[]>([])
const folders = ref<NoteFolder[]>([])
const active = ref<Note | null>(null)
const selectedFolderId = ref('')
const title = ref('')
const content = ref('')
const saving = ref(false)
const editorRef = ref<HTMLDivElement | null>(null)
const titleEditorRef = ref<HTMLDivElement | null>(null)
const leftSidebar = ref<HTMLElement | null>(null)
const rightPanel = ref<HTMLElement | null>(null)
const aiMessagesWrap = ref<HTMLElement | null>(null)
const aiFileInput = ref<HTMLInputElement | null>(null)
const aiInput = ref('')
const aiMessages = ref<AiChatRow[]>([])
const aiLoading = ref(false)
const aiOptionSection = ref<AiOptionSection>(null)
const aiOptionFilter = ref('')
const selectedModel = ref('deepseek-chat')
const referCurrentFile = ref(true)
const selectedSkill = ref<string | null>(null)
const leftCollapsed = ref(false)
const rightCollapsed = ref(false)
const leftWidth = ref(200)
const rightWidth = ref(280)
const showToc = ref(true)
const tocActiveId = ref('')
const uploadedFiles = ref<UploadedFile[]>([])

/* ── Ghost Text state ── */
const ghostText = ref('')
const ghostStreaming = ref(false)
const ghostVisible = ref(false)
let ghostAbort: AbortController | null = null

/* ── Inline AI state ── */
const inlinePopupVisible = ref(false)
const inlinePrompt = ref('')
const inlineSelection = ref('')
const inlineResult = ref('')
const inlineBusy = ref(false)
const inlineStyle = ref<Record<string, string>>({})
let savedSelectionRange: Range | null = null
const inlineIsSelectionMode = ref(false)

/* ── WYSIWYG mode ── */
const wysiwygMode = ref(true) // true = WYSIWYG, false = raw markdown
const renderedHtml = useLazyMarkdown(content, { immediate: true })

/* ── Tree state ── */
const pendingTreeCreate = ref<TreeCreateDraft | null>(null)
const treeMenu = ref<TreeContextMenuState>({ visible: false, x: 0, y: 0, folder: null, note: null })
const draggingTreeItem = ref<TreeDragPayload | null>(null)
const dragOverTreeKey = ref<string | null>(null)
let treeCreateConfirming = false

/* ── Skill presets ── */
const skillPresets: SkillPreset[] = [
  { key: 'code-review', label: 'Code Review', prompt: '请对当前内容进行代码审查，指出潜在问题并给出改进建议。' },
  { key: 'summarize', label: 'Summarize', prompt: '请总结当前内容的核心观点，并给出结构化摘要。' },
  { key: 'translate', label: 'Translate', prompt: '请将当前内容翻译为专业中文，保留术语准确性。' },
  { key: 'rewrite', label: 'Rewrite', prompt: '请基于当前内容进行润色，保持专业、清晰、紧凑。' }
]

/* ── Model list ── */
const allModels = ref<ModelConfig[]>(getAllModels())
const activeModelLabel = computed(() => allModels.value.find(m => m.id === selectedModel.value)?.label || selectedModel.value)
const filteredModels = computed(() => {
  const kw = aiOptionFilter.value.trim().toLowerCase()
  if (!kw) return allModels.value
  return allModels.value.filter(m => `${m.label} ${m.id} ${m.provider}`.toLowerCase().includes(kw))
})
const filteredSkills = computed(() => {
  const kw = aiOptionFilter.value.trim().toLowerCase()
  if (!kw) return skillPresets
  return skillPresets.filter(s => `${s.label} ${s.prompt}`.toLowerCase().includes(kw))
})

/* ── Timers ── */
let saveTimer: ReturnType<typeof setTimeout> | null = null
let ghostTimer: ReturnType<typeof setTimeout> | null = null
let outsideClickHandler: ((e: MouseEvent) => void) | null = null
let cleanupResize: (() => void) | null = null

/* ── Helpers ── */
function sortFoldersByTree(items: NoteFolder[]) {
  return [...items].sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (a.createdAt || '').localeCompare(b.createdAt || ''))
}
function sortNotesByTree(items: Note[]) {
  return [...items].sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || ''))
}
function getSnippet(source: string, max = 140) {
  if (!source.trim()) return '空白笔记'
  return source.replace(/\s+/g, ' ').slice(0, max)
}
function uid() { return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }

/* ── Computed ── */
const rootFolders = computed(() => sortFoldersByTree(folders.value.filter(f => !f.parentId)))
const uncategorizedNotes = computed(() => sortNotesByTree(notes.value.filter(n => !n.folderId)))
const folderMap = computed(() => new Map(folders.value.map(f => [f.id, f] as const)))
const wordCount = computed(() => content.value.trim() ? content.value.trim().replace(/\s+/g, '').length : 0)

/* ── TOC ── */
interface TocItem { id: string; level: number; text: string }
const tocItems = computed<TocItem[]>(() => {
  const items: TocItem[] = []
  const lines = content.value.split('\n')
  let idx = 0
  for (const line of lines) {
    const m = line.match(/^(#{1,3})\s+(.+)/)
    if (m) { items.push({ id: `toc-${idx}`, level: m[1].length, text: m[2] }); idx++ }
  }
  return items
})

function scrollToHeading(item: TocItem) {
  tocActiveId.value = item.id
  if (!editorRef.value) return
  // Find heading in WYSIWYG mode
  const headings = editorRef.value.querySelectorAll('h1, h2, h3')
  const idx = tocItems.value.findIndex(t => t.id === item.id)
  if (idx >= 0 && headings[idx]) headings[idx].scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/* ── WYSIWYG: markdown ↔ HTML sync ── */
function markdownToWysiwyg(md: string): string {
  // Simple markdown → HTML for contenteditable WYSIWYG
  let html = md
  // Code blocks first
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_m, lang, code) => {
    return `<div class="ecb" contenteditable="true"><div class="ecdl">${lang || 'code'}</div><pre class="ecb-code">${escapeHtml(code.trimEnd())}</pre></div>`
  })
  // Headings
  html = html.replace(/^### (.+)$/gm, '<h3 class="eh2-h3">$1</h3>')
  html = html.replace(/^## (.+)$/gm, '<h2 class="eh2">$1</h2>')
  html = html.replace(/^# (.+)$/gm, '<h1 class="eh1-body">$1</h1>')
  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  // Italic
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>')
  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  // Paragraphs: split by double newline
  const blocks = html.split(/\n\n+/)
  html = blocks.map(block => {
    const trimmed = block.trim()
    if (!trimmed) return ''
    if (trimmed.startsWith('<h') || trimmed.startsWith('<div class="ecb"')) return trimmed
    return `<p class="epara">${trimmed.replace(/\n/g, '<br>')}</p>`
  }).filter(Boolean).join('\n')
  return html
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function wysiwygToMarkdown(el: HTMLElement): string {
  const lines: string[] = []
  for (const child of el.children) {
    const tag = child.tagName.toLowerCase()
    if (tag === 'h1') { lines.push(`# ${child.textContent || ''}`); lines.push('') }
    else if (tag === 'h2') { lines.push(`## ${child.textContent || ''}`); lines.push('') }
    else if (tag === 'h3') { lines.push(`### ${child.textContent || ''}`); lines.push('') }
    else if (child.classList.contains('ecb')) {
      const lang = child.querySelector('.ecdl')?.textContent || ''
      const code = child.querySelector('.ecb-code')?.textContent || ''
      lines.push(`\`\`\`${lang}`)
      lines.push(code)
      lines.push('```')
      lines.push('')
    } else if (tag === 'p' || child.classList.contains('epara')) {
      const text = (child as HTMLElement).innerText || ''
      // Restore bold/italic from HTML
      let md = text
      // innerText loses formatting, so we parse innerHTML
      const inner = child.innerHTML || ''
      md = inner
        .replace(/<strong>(.*?)<\/strong>/g, '**$1**')
        .replace(/<em>(.*?)<\/em>/g, '*$1*')
        .replace(/<code>(.*?)<\/code>/g, '`$1`')
        .replace(/<br\s*\/?>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      lines.push(md)
      lines.push('')
    } else {
      // fallback: just grab text
      const text = (child as HTMLElement).innerText || ''
      if (text.trim()) { lines.push(text); lines.push('') }
    }
  }
  // Clean trailing empty lines
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n')
}

function syncFromWysiwyg() {
  if (!editorRef.value || !wysiwygMode.value) return
  const md = wysiwygToMarkdown(editorRef.value)
  if (md !== content.value) content.value = md
}

function syncTitleFromEditor() {
  if (titleEditorRef.value) title.value = titleEditorRef.value.textContent || ''
}

function loadContentToEditor() {
  if (!editorRef.value) return
  if (wysiwygMode.value) {
    const html = markdownToWysiwyg(content.value)
    if (editorRef.value.innerHTML !== html) editorRef.value.innerHTML = html
  } else {
    if (editorRef.value.textContent !== content.value) editorRef.value.textContent = content.value
  }
}

function toggleWysiwygMode() {
  if (wysiwygMode.value) {
    // Switch to raw markdown
    syncFromWysiwyg()
    wysiwygMode.value = false
  } else {
    // Switch to WYSIWYG
    content.value = editorRef.value?.textContent || content.value
    wysiwygMode.value = true
  }
  nextTick(loadContentToEditor)
}

/* ── Data loading ── */
async function loadFolders() {
  try { folders.value = await NoteApi.listFolders() } catch { folders.value = [] }
}

async function loadNotes() {
  try { notes.value = await NoteApi.list() } catch {
    notes.value = [{
      id: 'demo', title: 'GQA 深度解析', owner: 'me', tags: ['attention', 'inference'],
      isPublic: false, pinned: true,
      contentMarkdown: '# 从零实现 LLaMA3 架构：Group Query Attention 深度解析\n\n## 1. 背景与动机\n\n标准的 Multi-Head Attention (MHA) 在推理时需要缓存所有 Key 和 Value 矩阵，随着序列长度增大，KV Cache 的显存占用成为主要瓶颈。GQA 通过多查询头共享少量 KV 头，在不显著损失质量的前提下大幅降低显存。\n\n## 2. 核心实现\n\n```python\nclass GroupQueryAttention(nn.Module):\n    def __init__(self, d_model, n_heads, n_kv_heads):\n        self.n_rep = n_heads // n_kv_heads\n        self.q_proj = nn.Linear(d_model, n_heads * d_model // n_heads)\n```\n\n## 3. 实验结果\n\n在 LLaMA-7B 规模上，GQA (g=8) 相比 MHA 在 A100 上推理吞吐提升约 **2.3×**，MMLU 基准下降不超过 0.5%。',
      updatedAt: new Date().toISOString(), createdAt: new Date().toISOString()
    }]
  }
  const wanted = (route.query.noteId as string | undefined) || (route.params.id as string | undefined)
  const target = (wanted && notes.value.find(n => n.id === wanted)) || notes.value[0] || null
  if (target) await openNote(target)
}

async function openNote(note: Note) {
  active.value = note
  selectedFolderId.value = note.folderId || ''
  title.value = note.title
  content.value = note.contentMarkdown
  dismissGhost()
  closeInlinePopup()
  aiMessages.value = []
  aiInput.value = ''
  uploadedFiles.value = []
  router.replace({ name: 'notes', params: { id: note.id }, query: { noteId: note.id } })
  nextTick(() => {
    if (titleEditorRef.value && titleEditorRef.value.textContent !== note.title) titleEditorRef.value.textContent = note.title
    loadContentToEditor()
  })
}

/* ── CRUD ── */
async function createNote(preferredTitle?: string, folderId?: string | null) {
  const payload: Partial<Note> = {
    title: preferredTitle?.trim() || '新笔记', contentMarkdown: '', tags: [], isPublic: false,
    folderId: folderId === undefined ? (selectedFolderId.value || null) : folderId
  }
  try {
    const created = await NoteApi.create(payload)
    notes.value.unshift(created)
    await openNote(created)
    ui.toast('已创建新笔记', 'success')
  } catch {
    const localNote: Note = {
      id: `local-${Date.now()}`, title: payload.title || '新笔记', owner: 'me', tags: [], isPublic: false,
      pinned: false, folderId: payload.folderId ?? null, contentMarkdown: '',
      updatedAt: new Date().toISOString(), createdAt: new Date().toISOString()
    }
    notes.value.unshift(localNote)
    await openNote(localNote)
  }
}

async function createFolder(parentId?: string | null, preferredName?: string | null) {
  const name = preferredName?.trim()
  if (!name) return
  const siblingCount = folders.value.filter(f => (f.parentId || null) === (parentId ?? null)).length
  try {
    const folder = await NoteApi.createFolder({ name, parentId: parentId ?? null, orderIndex: siblingCount })
    folders.value.push(folder)
    selectedFolderId.value = folder.id
    ui.toast('目录已创建', 'success', 1600)
  } catch {
    // Local fallback
    const localFolder: NoteFolder = {
      id: `local-folder-${Date.now()}`, name, parentId: parentId ?? null, orderIndex: siblingCount,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    }
    folders.value.push(localFolder)
    selectedFolderId.value = localFolder.id
    ui.toast('目录已创建（本地）', 'success', 1600)
  }
}

/* ── Tree create (修复 autofocus/blur 竞态) ── */
function beginTreeCreate(kind: 'folder' | 'note', parentId: string | null = null) {
  closeTreeMenu()
  treeCreateConfirming = false
  pendingTreeCreate.value = { kind, parentId, value: '' }
  // Focus will be handled by nextTick in the template via ref
  nextTick(() => {
    const input = document.querySelector('.nf-new-input') as HTMLInputElement | null
    input?.focus()
    input?.select()
  })
}
function updateTreeCreateValue(value: string) {
  if (!pendingTreeCreate.value) return
  pendingTreeCreate.value = { ...pendingTreeCreate.value, value }
}
function cancelTreeCreate() {
  treeCreateConfirming = false
  pendingTreeCreate.value = null
}
async function confirmTreeCreate(payload: { kind: 'folder' | 'note'; parentId: string | null }) {
  if (treeCreateConfirming) return // Prevent double-fire from blur + enter
  treeCreateConfirming = true
  const draft = pendingTreeCreate.value
  if (!draft) { treeCreateConfirming = false; return }
  pendingTreeCreate.value = null
  const value = draft.value.trim() || (payload.kind === 'note' ? '新笔记' : '新文件夹')
  if (payload.kind === 'note') { await createNote(value, payload.parentId) }
  else { await createFolder(payload.parentId, value) }
  treeCreateConfirming = false
}

/* ── Folder operations ── */
async function renameFolder(folder: NoteFolder) {
  const name = window.prompt('请输入新的目录名称', folder.name)?.trim()
  if (!name || name === folder.name) return
  try {
    const updated = await NoteApi.updateFolder(folder.id, { name })
    const idx = folders.value.findIndex(f => f.id === folder.id)
    if (idx >= 0) folders.value[idx] = updated
    ui.toast('目录已重命名', 'success', 1600)
  } catch { ui.toast('目录重命名失败', 'error') }
}

async function removeFolder(folder: NoteFolder) {
  const hasChildren = folders.value.some(f => f.parentId === folder.id)
  const hasNotes = notes.value.some(n => n.folderId === folder.id)
  const msg = hasChildren || hasNotes
    ? '该目录下仍有子目录或笔记，删除后相关笔记将回到未归档。确定继续吗？'
    : `确定删除目录"${folder.name}"吗？`
  if (!window.confirm(msg)) return
  try {
    await NoteApi.removeFolder(folder.id)
    folders.value = folders.value.filter(f => f.id !== folder.id).map(f => f.parentId === folder.id ? { ...f, parentId: folder.parentId ?? null } : f)
    notes.value = notes.value.map(n => n.folderId === folder.id ? { ...n, folderId: null, folder: null } : n)
    ui.toast('目录已删除', 'success', 1600)
  } catch { ui.toast('目录删除失败', 'error') }
}

async function deleteNote(note: Note) {
  try { await NoteApi.remove(note.id) } catch { /* local fallback */ }
  notes.value = notes.value.filter(n => n.id !== note.id)
  if (active.value?.id === note.id) {
    const next = notes.value[0] || null
    if (next) await openNote(next)
    else { active.value = null; title.value = ''; content.value = ''; router.replace({ name: 'notes' }) }
  }
}

/* ── Tree context menu ── */
function closeTreeMenu() { treeMenu.value = { visible: false, x: 0, y: 0, folder: null, note: null } }
function openFolderMenu(payload: { event: MouseEvent; folder: NoteFolder }) {
  pendingTreeCreate.value = null
  treeMenu.value = { visible: true, x: Math.min(window.innerWidth - 220, payload.event.clientX), y: Math.min(window.innerHeight - 220, payload.event.clientY), folder: payload.folder, note: null }
}
function openNoteMenu(payload: { event: MouseEvent; note: Note }) {
  pendingTreeCreate.value = null
  treeMenu.value = { visible: true, x: Math.min(window.innerWidth - 220, payload.event.clientX), y: Math.min(window.innerHeight - 180, payload.event.clientY), folder: null, note: payload.note }
}
async function executeTreeMenuAction(action: TreeMenuAction) {
  const f = treeMenu.value.folder || null; const n = treeMenu.value.note || null
  closeTreeMenu()
  if (action === 'new-child-folder' && f) return beginTreeCreate('folder', f.id)
  if (action === 'new-child-note' && f) return beginTreeCreate('note', f.id)
  if (action === 'rename-folder' && f) return renameFolder(f)
  if (action === 'delete-folder' && f) return removeFolder(f)
  if (action === 'move-folder-root' && f) return moveFolder(f, null, rootFolders.value.filter(x => x.id !== f.id).length)
  if (action === 'open-note' && n) return openNote(n)
  if (action === 'delete-note' && n) return deleteNote(n)
}

/* ── Drag & drop (unchanged logic) ── */
function isFolderDescendant(sourceId: string, candidateParentId?: string | null) {
  let cursor = candidateParentId ? folderMap.value.get(candidateParentId) : undefined
  while (cursor) { if (cursor.id === sourceId) return true; cursor = cursor.parentId ? folderMap.value.get(cursor.parentId) : undefined }
  return false
}
function clearTreeDragState() { draggingTreeItem.value = null; dragOverTreeKey.value = null }
function startTreeDrag(payload: TreeDragPayload) { closeTreeMenu(); pendingTreeCreate.value = null; draggingTreeItem.value = payload }
function handleTreeDragOver(payload: TreeDropPayload) {
  const source = draggingTreeItem.value; if (!source) return
  if (payload.targetType !== 'root' && payload.targetId === source.id) return
  dragOverTreeKey.value = payload.targetType === 'root' ? 'root' : `${payload.targetType}:${payload.targetId}`
}
function applyLocalFolderMove(folderId: string, targetParentId: string | null, targetIndex: number) {
  const moving = folderMap.value.get(folderId); if (!moving) return
  const sourceParentId = moving.parentId ?? null
  const sourceWithout = sortFoldersByTree(folders.value.filter(f => (f.parentId ?? null) === sourceParentId && f.id !== folderId))
  const targetWithout = sourceParentId === targetParentId ? sourceWithout : sortFoldersByTree(folders.value.filter(f => (f.parentId ?? null) === targetParentId && f.id !== folderId))
  const insertIndex = Math.max(0, Math.min(targetIndex, targetWithout.length))
  const reordered = [...targetWithout]; reordered.splice(insertIndex, 0, { ...moving, parentId: targetParentId })
  const updates = new Map<string, Partial<NoteFolder>>()
  reordered.forEach((f, idx) => { updates.set(f.id, { parentId: targetParentId, orderIndex: idx }) })
  if (sourceParentId !== targetParentId) sourceWithout.forEach((f, idx) => { updates.set(f.id, { parentId: sourceParentId, orderIndex: idx }) })
  folders.value = folders.value.map(f => updates.has(f.id) ? { ...f, ...updates.get(f.id)! } : f)
}
function applyLocalNoteMove(noteId: string, targetFolderId: string | null, targetIndex: number) {
  const moving = notes.value.find(n => n.id === noteId); if (!moving) return
  const sourceFolderId = moving.folderId ?? null
  const sourceSorted = sortNotesByTree(notes.value.filter(n => (n.folderId ?? null) === sourceFolderId))
  const sourceIndex = sourceSorted.findIndex(n => n.id === noteId)
  const sourceWithout = sourceSorted.filter(n => n.id !== noteId)
  const targetWithout = sourceFolderId === targetFolderId ? sourceWithout : sortNotesByTree(notes.value.filter(n => (n.folderId ?? null) === targetFolderId && n.id !== noteId))
  const rawIndex = sourceFolderId === targetFolderId && sourceIndex >= 0 && sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
  const insertIndex = Math.max(0, Math.min(rawIndex, targetWithout.length))
  const targetFolder = targetFolderId ? folderMap.value.get(targetFolderId) ?? null : null
  const reordered = [...targetWithout]; reordered.splice(insertIndex, 0, { ...moving, folderId: targetFolderId, folder: targetFolder })
  const updates = new Map<string, Partial<Note>>()
  reordered.forEach((n, idx) => { updates.set(n.id, { folderId: targetFolderId, folder: targetFolder, orderIndex: idx }) })
  if (sourceFolderId !== targetFolderId) {
    const sourceFolder = sourceFolderId ? folderMap.value.get(sourceFolderId) ?? null : null
    sourceWithout.forEach((n, idx) => { updates.set(n.id, { folderId: sourceFolderId, folder: sourceFolder, orderIndex: idx }) })
  }
  notes.value = notes.value.map(n => updates.has(n.id) ? { ...n, ...updates.get(n.id)! } : n)
  if (active.value && updates.has(active.value.id)) { active.value = { ...active.value, ...updates.get(active.value.id)! }; selectedFolderId.value = active.value.folderId || '' }
}
async function moveFolder(folder: NoteFolder, parentId: string | null, targetIndex?: number) {
  const prev = folders.value.map(f => ({ ...f }))
  const idx = targetIndex ?? folders.value.filter(f => (f.parentId ?? null) === parentId && f.id !== folder.id).length
  applyLocalFolderMove(folder.id, parentId, idx)
  try { await NoteApi.reorderFolder({ folderId: folder.id, targetParentId: parentId, targetIndex: idx }) } catch { folders.value = prev; ui.toast('目录移动失败', 'error') }
}
async function moveNote(note: Note, targetFolderId: string | null, targetIndex: number) {
  const prevNotes = notes.value.map(n => ({ ...n })); const prevActive = active.value ? { ...active.value } : null
  applyLocalNoteMove(note.id, targetFolderId, targetIndex)
  try { await NoteApi.reorder({ noteId: note.id, targetFolderId, targetIndex }) } catch { notes.value = prevNotes; active.value = prevActive; ui.toast('笔记移动失败', 'error') }
}
async function handleTreeDrop(payload: TreeDropPayload) {
  const source = draggingTreeItem.value; clearTreeDragState(); if (!source) return
  if (payload.targetType !== 'root' && payload.targetId === source.id) return
  if (source.kind === 'folder') {
    const sf = folderMap.value.get(source.id); if (!sf) return
    if (isFolderDescendant(sf.id, payload.targetParentId)) { ui.toast('不能把目录移动到自身或子目录下', 'warning'); return }
    await moveFolder(sf, payload.targetParentId, payload.targetIndex); return
  }
  const sn = notes.value.find(n => n.id === source.id); if (!sn) return
  await moveNote(sn, payload.targetParentId, payload.targetIndex)
}
async function handleRootTreeDrop() {
  const source = draggingTreeItem.value; clearTreeDragState(); if (!source) return
  if (source.kind === 'folder') { const sf = folderMap.value.get(source.id); if (!sf || !sf.parentId) return; await moveFolder(sf, null, rootFolders.value.filter(f => f.id !== source.id).length); return }
  const sn = notes.value.find(n => n.id === source.id); if (!sn || !sn.folderId) return
  await moveNote(sn, null, uncategorizedNotes.value.filter(n => n.id !== source.id).length)
}

/* ── Auto save ── */
async function autoSave() {
  if (!active.value) return
  saving.value = true
  try {
    const updated = await NoteApi.update(active.value.id, { title: title.value, contentMarkdown: content.value })
    active.value = updated
    const idx = notes.value.findIndex(n => n.id === updated.id)
    if (idx >= 0) notes.value[idx] = updated
  } catch {
    if (active.value) { active.value.title = title.value; active.value.contentMarkdown = content.value; active.value.updatedAt = new Date().toISOString() }
  } finally { saving.value = false }
}

watch([title, content], () => {
  if (!active.value) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(autoSave, 900)
})

watch(() => [route.params.id, route.query.noteId], async ([id, queryNoteId]) => {
  const wanted = (queryNoteId as string | undefined) || (id as string | undefined)
  if (!wanted || !notes.value.length) return
  if (active.value?.id === wanted) return
  const found = notes.value.find(n => n.id === wanted)
  if (found) await openNote(found)
})

/* ── Ghost Text (流式幽灵续写) ── */
function dismissGhost() {
  ghostText.value = ''
  ghostVisible.value = false
  ghostStreaming.value = false
  if (ghostAbort) { ghostAbort.abort(); ghostAbort = null }
  // Remove ghost span from editor
  if (editorRef.value) {
    const ghostEl = editorRef.value.querySelector('.ghost-text')
    if (ghostEl) ghostEl.remove()
  }
}

function scheduleGhost() {
  dismissGhost()
  if (ghostTimer) clearTimeout(ghostTimer)
  ghostTimer = setTimeout(runGhostStream, 1200)
}

function runGhostStream() {
  if (!content.value.trim() || !editorRef.value) return
  // Get cursor position context
  const sel = window.getSelection()
  let prefix = content.value
  let suffix = ''
  if (sel && sel.rangeCount > 0 && editorRef.value.contains(sel.anchorNode)) {
    // Try to get cursor position in markdown
    syncFromWysiwyg()
    prefix = content.value
  }
  prefix = prefix.slice(-400)
  suffix = ''

  ghostText.value = ''
  ghostVisible.value = true
  ghostStreaming.value = true

  // Insert ghost span at cursor or end of editor
  insertGhostSpan()

  ghostAbort = aiGhostStream(
    prefix, suffix, active.value?.title || '',
    (delta) => {
      ghostText.value += delta
      updateGhostSpan()
    },
    (_fullText) => {
      ghostStreaming.value = false
    },
    (_err) => {
      dismissGhost()
    }
  )
}

function insertGhostSpan() {
  if (!editorRef.value) return
  // Remove existing ghost
  const existing = editorRef.value.querySelector('.ghost-text')
  if (existing) existing.remove()

  const ghostSpan = document.createElement('span')
  ghostSpan.className = 'ghost-text'
  ghostSpan.contentEditable = 'false'
  ghostSpan.setAttribute('data-ghost', 'true')

  const sel = window.getSelection()
  if (sel && sel.rangeCount > 0 && editorRef.value.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0)
    range.collapse(false)
    range.insertNode(ghostSpan)
  } else {
    editorRef.value.appendChild(ghostSpan)
  }
}

function updateGhostSpan() {
  if (!editorRef.value) return
  const ghostEl = editorRef.value.querySelector('.ghost-text')
  if (ghostEl) ghostEl.textContent = ghostText.value
}

function acceptGhost() {
  if (!ghostText.value || !editorRef.value) return
  const ghostEl = editorRef.value.querySelector('.ghost-text')
  if (ghostEl) {
    // Replace ghost span with real text node
    const textNode = document.createTextNode(ghostText.value)
    ghostEl.parentNode?.replaceChild(textNode, ghostEl)
    // Move cursor after inserted text
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.setStartAfter(textNode)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }
  ghostText.value = ''
  ghostVisible.value = false
  ghostStreaming.value = false
  ghostAbort = null
  syncFromWysiwyg()
}

/* ── Editor keyboard ── */
function onEditorKeydown(event: KeyboardEvent) {
  // Tab: accept ghost text
  if (event.key === 'Tab' && ghostVisible.value && ghostText.value) {
    event.preventDefault()
    acceptGhost()
    return
  }
  // Esc: dismiss ghost text
  if (event.key === 'Escape') {
    if (ghostVisible.value) { event.preventDefault(); dismissGhost(); return }
    if (inlinePopupVisible.value) { event.preventDefault(); closeInlinePopup(); return }
    return
  }
  // Alt+I: open inline AI
  if (event.altKey && (event.key === 'i' || event.key === 'I')) {
    event.preventDefault()
    openInlinePopup()
    return
  }
  // Any other key: dismiss ghost and schedule new one
  if (ghostVisible.value && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
    dismissGhost()
  }
}

function onEditorInput() {
  syncFromWysiwyg()
  scheduleGhost()
}

/* ── AI Chat ── */
function appendAiMessage(role: 'user' | 'bot', text: string, result?: ChatResult, streaming = false) {
  aiMessages.value.push({ id: `${role}-${uid()}`, role, text, model: result?.model, provider: result?.provider, streaming })
  nextTick(() => { if (aiMessagesWrap.value) aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight })
}

function updateLastBotMessage(text: string, streaming = true) {
  const last = [...aiMessages.value].reverse().find((m: AiChatRow) => m.role === 'bot')
  if (last) { last.text = text; last.streaming = streaming }
  nextTick(() => { if (aiMessagesWrap.value) aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight })
}

let chatAbort: AbortController | null = null

async function sendAiMessage() {
  const prompt = aiInput.value.trim()
  if (!prompt || aiLoading.value) return
  appendAiMessage('user', prompt)
  aiInput.value = ''
  aiLoading.value = true

  const messages: ChatMessage[] = []
  if (referCurrentFile.value && active.value) {
    messages.push({ role: 'system', content: `当前笔记标题：${title.value || active.value.title}\n请保持回答风格专业、简洁。` })
    messages.push({ role: 'system', content: `当前笔记内容摘要：${getSnippet(content.value, 1800)}` })
  }
  // Add uploaded files context
  if (uploadedFiles.value.length) {
    const fileList = uploadedFiles.value.map(f => `- ${f.name} (${(f.size / 1024).toFixed(1)}KB)`).join('\n')
    messages.push({ role: 'system', content: `用户附加了以下文件：\n${fileList}` })
  }
  messages.push({ role: 'user', content: prompt })

  // Use streaming for chat
  appendAiMessage('bot', '', undefined, true)

  chatAbort = aiChatStream(
    messages,
    (delta) => { updateLastBotMessage(([...aiMessages.value].reverse().find((m: AiChatRow) => m.role === 'bot')?.text || '') + delta, true) },
    (_fullText) => { updateLastBotMessage(_fullText, false); aiLoading.value = false; chatAbort = null },
    (err) => { updateLastBotMessage(`错误：${err}`, false); aiLoading.value = false; chatAbort = null },
    selectedModel.value
  )
}

function applySkill(skill: SkillPreset) { selectedSkill.value = skill.key; aiInput.value = skill.prompt; aiOptionSection.value = null }
function toggleOption(section: Exclude<AiOptionSection, null>) { aiOptionFilter.value = ''; aiOptionSection.value = aiOptionSection.value === section ? null : section }
function chooseModel(modelId: string) { selectedModel.value = modelId; aiOptionSection.value = null }
function toggleRefCurrent() { referCurrentFile.value = !referCurrentFile.value }

/* ── AI File Upload ── */
function triggerFileUpload() {
  aiFileInput.value?.click()
}

async function handleFileUpload(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files
  if (!files || !files.length) return
  for (const file of files) {
    try {
      const result = await uploadFile(file)
      uploadedFiles.value.push({ id: result.id, url: result.url, name: file.name, size: result.size })
      ui.toast(`已上传：${file.name}`, 'success', 1600)
    } catch {
      ui.toast(`上传失败：${file.name}`, 'error')
    }
  }
  input.value = '' // Reset input
}

function removeUploadedFile(fileId: string) {
  uploadedFiles.value = uploadedFiles.value.filter(f => f.id !== fileId)
}

/* ── Inline AI popup (选区隔离) ── */
function closeInlinePopup() {
  inlinePopupVisible.value = false; inlinePrompt.value = ''; inlineSelection.value = ''
  inlineResult.value = ''; savedSelectionRange = null; inlineIsSelectionMode.value = false
}

function openInlinePopup() {
  const sel = window.getSelection()
  const selected = sel?.toString().trim() || ''

  // Save selection range for later replacement
  if (sel && sel.rangeCount > 0 && selected) {
    savedSelectionRange = sel.getRangeAt(0).cloneRange()
    inlineIsSelectionMode.value = true
    inlineSelection.value = selected
  } else {
    savedSelectionRange = null
    inlineIsSelectionMode.value = false
    inlineSelection.value = '' // Global mode: will use full content
  }

  // Position near selection or center of editor
  const editorEl = document.querySelector('.escr')
  if (editorEl) {
    const rect = editorEl.getBoundingClientRect()
    let top = rect.top + 120
    let left = rect.left + 80
    if (savedSelectionRange) {
      const selRect = savedSelectionRange.getBoundingClientRect()
      top = Math.max(rect.top, Math.min(window.innerHeight - 260, selRect.bottom + 8))
      left = Math.max(rect.left, Math.min(window.innerWidth - 640, selRect.left))
    }
    inlineStyle.value = { top: `${top}px`, left: `${left}px` }
  }

  inlinePopupVisible.value = true
  nextTick(() => { (document.getElementById('inline-ai-input') as HTMLInputElement | null)?.focus() })
}

async function submitInlineAi() {
  if (!inlinePrompt.value.trim() || inlineBusy.value) return
  inlineBusy.value = true
  inlineResult.value = ''

  const contextText = inlineIsSelectionMode.value
    ? inlineSelection.value
    : content.value // Global mode: full content

  try {
    const result = await aiInline(
      inlineIsSelectionMode.value ? inlineSelection.value : '',
      inlinePrompt.value,
      contextText.slice(0, 2000),
      selectedModel.value
    )
    inlineResult.value = result.text
  } catch {
    inlineResult.value = '当前无法完成内联处理，请稍后重试。'
  } finally { inlineBusy.value = false }
}

function applyInlineResult() {
  if (!inlineResult.value) return

  if (inlineIsSelectionMode.value && savedSelectionRange && editorRef.value) {
    // Replace selection with AI result (strict selection isolation)
    const sel = window.getSelection()
    if (sel) {
      sel.removeAllRanges()
      sel.addRange(savedSelectionRange)
      // Delete selected content and insert result
      savedSelectionRange.deleteContents()
      const textNode = document.createTextNode(inlineResult.value)
      savedSelectionRange.insertNode(textNode)
      // Move cursor after inserted text
      const range = document.createRange()
      range.setStartAfter(textNode)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
    syncFromWysiwyg()
  } else {
    // Global mode: append to content
    content.value = content.value + '\n\n' + inlineResult.value
    nextTick(loadContentToEditor)
  }
  closeInlinePopup()
}

/* ── Sidebar resize ── */
function toggleLeftSidebar() { leftCollapsed.value = !leftCollapsed.value }
function toggleRightPanel() { rightCollapsed.value = !rightCollapsed.value }

function startResize(side: 'left' | 'right', event: MouseEvent) {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = side === 'left' ? leftWidth.value : rightWidth.value
  const onMove = (e: MouseEvent) => {
    const delta = e.clientX - startX
    if (side === 'left') { leftWidth.value = Math.min(340, Math.max(180, startWidth + delta)); leftCollapsed.value = false }
    else { rightWidth.value = Math.min(480, Math.max(240, startWidth - delta)); rightCollapsed.value = false }
  }
  const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); cleanupResize = null }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  cleanupResize = onUp
}

/* ── Global event handlers ── */
function bindOutsideClick() {
  outsideClickHandler = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    if (!target.closest('.nai-inp-area')) aiOptionSection.value = null
    if (!target.closest('.inline-ai-popup') && !target.closest('.escr')) closeInlinePopup()
    if (!target.closest('.nfs') && !target.closest('.tree-ctx-menu')) closeTreeMenu()
  }
  document.addEventListener('click', outsideClickHandler)
}

function bindGlobalHotkeys() {
  const handler = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Escape') {
      event.preventDefault()
      const textarea = document.getElementById('naiInput') as HTMLTextAreaElement | null
      if (document.activeElement === textarea) editorRef.value?.focus()
      else textarea?.focus()
    }
  }
  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}

let unbindGlobalHotkeys: (() => void) | null = null

onMounted(async () => {
  await Promise.all([loadNotes(), loadFolders()])
  bindOutsideClick()
  unbindGlobalHotkeys = bindGlobalHotkeys()
})

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  if (ghostTimer) clearTimeout(ghostTimer)
  if (ghostAbort) ghostAbort.abort()
  if (chatAbort) chatAbort.abort()
  if (outsideClickHandler) document.removeEventListener('click', outsideClickHandler)
  if (cleanupResize) cleanupResize()
  if (unbindGlobalHotkeys) unbindGlobalHotkeys()
})
</script>

<template>
  <div id="page-notes" class="page on" :class="{ 'nfs-collapsed': leftCollapsed, 'nai-collapsed': rightCollapsed }">
    <div class="nfs-expand-strip" title="展开文件目录" @click="toggleLeftSidebar"></div>

    <!-- ── 左侧文件树 ── -->
    <aside ref="leftSidebar" class="nfs" :class="{ collapsed: leftCollapsed }" :style="leftCollapsed ? undefined : { width: `${leftWidth}px` }">
      <div class="nfs-resizer" @mousedown="startResize('left', $event)"></div>
      <div class="nfs-head">
        <span class="nfs-title">文件</span>
        <div class="nfs-acts">
          <button class="nfs-btn" title="新建文件夹" @click.stop="beginTreeCreate('folder')">📁</button>
          <button class="nfs-btn" title="新建文件" @click.stop="beginTreeCreate('note')">📄</button>
          <button class="nfs-btn" title="折叠侧栏" @click="toggleLeftSidebar">‹</button>
        </div>
      </div>

      <div class="nfs-body" :style="dragOverTreeKey === 'root' ? { background: 'rgba(212,132,74,.06)' } : undefined"
        @dragover.prevent="draggingTreeItem ? handleTreeDragOver({ targetType: 'root', targetParentId: null, targetIndex: 0 }) : null"
        @drop.prevent="handleRootTreeDrop">

        <!-- 根级新建行 -->
        <div v-if="pendingTreeCreate && pendingTreeCreate.parentId === null" :class="pendingTreeCreate.kind === 'note' ? 'nf-new-item file' : 'nf-new-item'" @click.stop>
          <span>{{ pendingTreeCreate.kind === 'note' ? '📄' : '📁' }}</span>
          <input class="nf-new-input" :value="pendingTreeCreate.value"
            :placeholder="pendingTreeCreate.kind === 'note' ? '文件名称...' : '文件夹名称...'"
            @input="updateTreeCreateValue(($event.target as HTMLInputElement).value)"
            @keydown.enter.prevent="confirmTreeCreate({ kind: pendingTreeCreate!.kind, parentId: null })"
            @keydown.esc.prevent="cancelTreeCreate()"
            @blur="confirmTreeCreate({ kind: pendingTreeCreate!.kind, parentId: null })" />
        </div>

        <!-- 文件夹树 -->
        <NotesFolderTreeNode v-for="folder in rootFolders" :key="folder.id" :folder="folder" :folders="folders" :notes="notes"
          :active-note-id="active?.id" :selected-folder-id="selectedFolderId" :pending-create="pendingTreeCreate"
          :dragged-item="draggingTreeItem" :drag-over-key="dragOverTreeKey"
          @select-folder="selectedFolderId = $event.id" @open-note="openNote" @context-folder="openFolderMenu" @context-note="openNoteMenu"
          @update-create-value="updateTreeCreateValue" @confirm-create="confirmTreeCreate" @cancel-create="cancelTreeCreate"
          @drag-start="startTreeDrag" @drag-over="handleTreeDragOver" @drop="handleTreeDrop" @drag-end="clearTreeDragState" />

        <!-- 未归档笔记 -->
        <template v-if="uncategorizedNotes.length">
          <div class="nf-folder on" @click.stop><span class="nf-arrow open">▶</span><span>未归档</span></div>
          <div v-for="(note, index) in uncategorizedNotes" :key="note.id" class="nf-file"
            :class="{ on: active?.id === note.id, dragging: draggingTreeItem?.kind === 'note' && draggingTreeItem.id === note.id, 'drag-over': dragOverTreeKey === `note:${note.id}` }"
            draggable="true" @click="openNote(note)" @contextmenu.prevent="openNoteMenu({ event: $event, note })"
            @dragstart="startTreeDrag({ kind: 'note', id: note.id, parentId: null })"
            @dragover.prevent="handleTreeDragOver({ targetType: 'note', targetId: note.id, targetParentId: null, targetIndex: index })"
            @drop.prevent="handleTreeDrop({ targetType: 'note', targetId: note.id, targetParentId: null, targetIndex: index })"
            @dragend="clearTreeDragState">
            📄 {{ note.title || '未命名笔记' }}
          </div>
        </template>

        <div v-if="!notes.length" style="padding:18px 14px; font-size:11px; color:var(--tx3)">还没有笔记，点击右上角创建第一篇。</div>
      </div>

      <!-- 右键菜单 -->
      <div v-if="treeMenu.visible" class="tree-ctx-menu" :style="{ top: `${treeMenu.y}px`, left: `${treeMenu.x}px` }">
        <template v-if="treeMenu.folder">
          <button class="ctx-item" @click="executeTreeMenuAction('new-child-folder')">新建子目录</button>
          <button class="ctx-item" @click="executeTreeMenuAction('new-child-note')">新建子笔记</button>
          <button class="ctx-item" @click="executeTreeMenuAction('rename-folder')">重命名目录</button>
          <button class="ctx-item" @click="executeTreeMenuAction('move-folder-root')">移回根目录</button>
          <button class="ctx-item danger" @click="executeTreeMenuAction('delete-folder')">删除目录</button>
        </template>
        <template v-else-if="treeMenu.note">
          <button class="ctx-item" @click="executeTreeMenuAction('open-note')">打开笔记</button>
          <button class="ctx-item danger" @click="executeTreeMenuAction('delete-note')">删除笔记</button>
        </template>
      </div>
    </aside>

    <!-- ── 笔记主体 ── -->
    <div class="notes-body">
      <div class="notes-row">
        <section class="ecent">
          <div class="ework" id="nEditorWork">
            <!-- TOC 目录 -->
            <div class="ntoc" :class="{ show: showToc && tocItems.length > 0 }">
              <div class="ntoc-head"><span>目录</span></div>
              <div class="ntoc-body">
                <div v-for="item in tocItems" :key="item.id" class="ntoc-item"
                  :class="[item.level === 2 ? 'h2' : item.level === 3 ? 'h3' : '', tocActiveId === item.id ? 'on' : '']"
                  @click="scrollToHeading(item)">{{ item.text }}</div>
              </div>
            </div>

            <!-- 编辑器内容区 -->
            <div style="flex:1; display:flex; flex-direction:column; overflow:hidden; position:relative">
              <!-- 内联 AI 弹出框 -->
              <div class="inline-ai-popup" :class="{ show: inlinePopupVisible }" :style="inlineStyle" @click.stop>
                <div class="iap-hint" v-if="inlineIsSelectionMode">
                  <span style="color:var(--amber)">⚡</span>
                  <span>选区模式：AI 修改将严格限定在选中内容内</span>
                </div>
                <div class="iap-hint" v-else>
                  <span style="color:var(--tx3)">🌐</span>
                  <span>全局模式：未选中文本，AI 将读取全篇上下文</span>
                </div>
                <div class="iap-bar">
                  <span style="font-size:13px; color:var(--al)">✦</span>
                  <input id="inline-ai-input" v-model="inlinePrompt" class="iap-inp"
                    :placeholder="inlineIsSelectionMode ? '润色 / 翻译 / 格式化选中内容...' : '帮我写个总结... (Alt+I 唤醒)'"
                    @keydown.enter.prevent="submitInlineAi" @keydown.esc="closeInlinePopup" />
                  <span class="iap-tok">{{ inlineBusy ? '处理中…' : inlineIsSelectionMode ? `选区 ${inlineSelection.length} 字` : '全局' }}</span>
                  <button class="btn btn-p btn-xs" :disabled="inlineBusy" @click="submitInlineAi">发送</button>
                </div>
                <template v-if="inlineResult">
                  <div class="iap-result"><div style="white-space:pre-wrap">{{ inlineResult }}</div></div>
                  <div style="display:flex; gap:6px; justify-content:flex-end; padding:8px 16px">
                    <button class="btn btn-g btn-xs" @click="closeInlinePopup">取消</button>
                    <button class="btn btn-p btn-xs" @click="applyInlineResult">{{ inlineIsSelectionMode ? '替换选区' : '插入结果' }}</button>
                  </div>
                </template>
              </div>

              <!-- 编辑器滚动区 -->
              <div class="escr">
                <div class="ein">
                  <!-- 文章标题 -->
                  <div ref="titleEditorRef" class="eh1" contenteditable="true" @input="syncTitleFromEditor" @keydown.enter.prevent></div>

                  <!-- WYSIWYG 编辑器 -->
                  <div ref="editorRef" class="wysiwyg-editor" :class="{ 'raw-mode': !wysiwygMode }"
                    contenteditable="true" spellcheck="false"
                    @input="onEditorInput" @keydown="onEditorKeydown"></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="nai-expand-strip" title="展开 AI 助手" @click="toggleRightPanel"></div>

        <!-- ── 右侧 AI 助手面板 ── -->
        <aside ref="rightPanel" class="nai" :class="{ collapsed: rightCollapsed }" :style="rightCollapsed ? undefined : { width: `${rightWidth}px`, position: 'relative' }">
          <div class="nai-resizer" @mousedown="startResize('right', $event)"></div>
          <div class="nai-head">
            <div class="nai-title"><span style="color:var(--al)">✦</span><span>AI 助手</span></div>
            <div class="nai-acts">
              <button class="nai-btn" title="历史对话">🕐</button>
              <button class="nai-btn" title="新建对话" style="font-size:15px" @click="aiMessages = []">＋</button>
              <button class="nai-btn" title="折叠" @click="toggleRightPanel">›</button>
            </div>
          </div>

          <!-- 消息区 -->
          <div ref="aiMessagesWrap" class="nai-msgs">
            <div v-if="!aiMessages.length" class="nai-empty">
              <div class="nai-robot">🤖</div>
              <div class="nai-hint">
                选中编辑器中的文本，按 <span class="kbd">Alt</span> <span class="kbd">I</span> 快速提问<br/>或在下方输入框中直接提问
              </div>
            </div>
            <template v-else>
              <div v-for="message in aiMessages" :key="message.id" class="nai-msg" :class="message.role === 'user' ? 'user' : 'bot'">
                <div style="white-space:pre-wrap">{{ message.text }}<span v-if="message.streaming" class="typing-cursor">▌</span></div>
                <div v-if="message.model && !message.streaming" style="margin-top:6px; font-size:10px; opacity:.7">{{ message.provider }} · {{ message.model }}</div>
              </div>
            </template>
          </div>

          <!-- AI 输入区 -->
          <div class="nai-inp-area">
            <!-- 已上传文件列表 -->
            <div v-if="uploadedFiles.length" class="nai-uploaded-files">
              <div v-for="file in uploadedFiles" :key="file.id" class="nai-uploaded-chip">
                <span>📎 {{ file.name }}</span>
                <button class="nai-chip-remove" @click="removeUploadedFile(file.id)">×</button>
              </div>
            </div>

            <div class="nai-opt-panel" :class="{ show: !!aiOptionSection }">
              <div v-if="aiOptionSection !== 'context'" class="nai-opt-filter">
                <input v-model="aiOptionFilter" type="text" placeholder="Filter actions..." />
              </div>
              <div v-show="aiOptionSection === 'context'" class="nai-opt-section">
                <div class="nai-opt-label">Context</div>
                <div class="nai-opt-item" @click="toggleRefCurrent"><span>📄 引用当前文件</span><div class="nai-opt-toggle" :class="{ on: referCurrentFile }"></div></div>
                <div class="nai-opt-item" @click="aiMessages = []"><span>Clear conversation</span></div>
              </div>
              <div v-show="aiOptionSection === 'model'" class="nai-opt-section">
                <div class="nai-opt-label">Model</div>
                <div v-for="model in filteredModels" :key="model.id" class="nai-opt-item" :class="{ active: selectedModel === model.id }" @click="chooseModel(model.id)">
                  <span>{{ model.label }}</span>
                  <span v-if="!model.enabled" class="nai-opt-item-right">即将接入</span>
                  <span v-else-if="selectedModel === model.id" class="nai-opt-item-right">Default (recommended)</span>
                </div>
              </div>
              <div v-show="aiOptionSection === 'skills'" class="nai-opt-section">
                <div class="nai-opt-label">Skills</div>
                <div v-for="skill in filteredSkills" :key="skill.key" class="nai-opt-item" :class="{ active: selectedSkill === skill.key }" @click="applySkill(skill)">⚡ {{ skill.label }}</div>
              </div>
            </div>

            <div class="nai-composer">
              <div class="nai-composer-text">
                <textarea id="naiInput" v-model="aiInput" class="nai-composer-textarea" rows="2"
                  placeholder="ctrl esc to focus or unfocus AI..." @keydown.enter.exact.prevent="sendAiMessage"></textarea>
              </div>
              <div class="nai-composer-divider"></div>
              <div class="nai-composer-bar">
                <button class="nai-cb-btn" title="上传文件" @click.stop="triggerFileUpload">+</button>
                <input ref="aiFileInput" type="file" multiple style="display:none" @change="handleFileUpload" />
                <button class="nai-cb-btn" :class="{ active: aiOptionSection === 'skills' }" title="Skills" @click.stop="toggleOption('skills')">⚡ Skills</button>
                <button class="nai-cb-btn nai-cb-file" :class="{ active: referCurrentFile }" @click.stop="toggleRefCurrent">
                  <span>📄</span><span class="nai-cb-file-name">{{ active?.title || '当前文件' }}</span>
                </button>
                <button class="nai-cb-btn" :class="{ active: aiOptionSection === 'model' }" title="切换模型" @click.stop="toggleOption('model')">
                  <span>{{ activeModelLabel }}</span><span style="font-size:8px; opacity:.6">▾</span>
                </button>
                <button class="nai-cb-send" :disabled="aiLoading" title="发送" @click="sendAiMessage">↑</button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <!-- 底部状态栏 -->
      <div class="ebar">
        <span>字数: {{ wordCount.toLocaleString() }}</span>
        <span class="ebar-mode" @click="toggleWysiwygMode" style="cursor:pointer" :title="wysiwygMode ? '切换到 Markdown 源码模式' : '切换到所见即所得模式'">
          {{ wysiwygMode ? 'WYSIWYG' : 'MD' }}
        </span>
        <span style="color:var(--green)">⚡ {{ activeModelLabel }}</span>
        <span v-if="ghostVisible" style="color:var(--amber)">Ghost ✦ {{ ghostStreaming ? '生成中...' : 'Tab 采纳 / Esc 拒绝' }}</span>
        <span style="margin-left:auto; color:var(--tx3)">Alt+I 唤出 AI</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ntoc-head { display: flex; align-items: center; }
.ntoc-body { padding: 6px 0; overflow-y: auto; flex: 1; }
.ntoc-item.on { color: var(--al); }

/* WYSIWYG editor */
.wysiwyg-editor {
  min-height: 300px;
  outline: none;
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.8;
}
.wysiwyg-editor.raw-mode {
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 12.5px;
  white-space: pre-wrap;
  color: var(--tx2);
}
.wysiwyg-editor :deep(h1) { font-size: 22px; font-weight: 700; color: var(--tx); margin: 20px 0 12px; }
.wysiwyg-editor :deep(h2) { font-size: 16px; font-weight: 600; color: var(--tx); margin: 20px 0 8px; }
.wysiwyg-editor :deep(h3) { font-size: 14px; font-weight: 600; color: var(--tx); margin: 16px 0 6px; }
.wysiwyg-editor :deep(p) { margin-bottom: 12px; }
.wysiwyg-editor :deep(strong) { font-weight: 700; color: var(--tx); }
.wysiwyg-editor :deep(em) { font-style: italic; }
.wysiwyg-editor :deep(code) { background: var(--s2); padding: 1px 5px; border-radius: 3px; font-size: 12px; font-family: monospace; }
.wysiwyg-editor :deep(.ecb) { background: var(--s1); border: .5px solid var(--bd); border-left: 2.5px solid var(--amber); border-radius: 7px; padding: 14px 16px; margin: 12px 0; font-family: monospace; font-size: 12px; }
.wysiwyg-editor :deep(.ecdl) { font-size: 9.5px; color: var(--tx3); letter-spacing: .5px; text-transform: uppercase; margin-bottom: 8px; }
.wysiwyg-editor :deep(.ecb-code) { margin: 0; white-space: pre-wrap; color: var(--tx2); outline: none; }

/* Ghost text */
.wysiwyg-editor :deep(.ghost-text) {
  color: var(--tx3);
  opacity: 0.5;
  font-style: italic;
  background: rgba(212, 132, 74, 0.08);
  border-radius: 2px;
  padding: 0 2px;
  pointer-events: none;
  user-select: none;
}

/* Typing cursor animation */
.typing-cursor {
  animation: blink 0.8s infinite;
  color: var(--amber);
}
@keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }

/* Tree context menu */
.tree-ctx-menu {
  position: fixed;
  z-index: 18;
  min-width: 172px;
  padding: 6px;
  border-radius: 12px;
  background: var(--s1);
  border: .5px solid var(--bd2);
  box-shadow: 0 4px 20px rgba(0,0,0,.3);
}
.ctx-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 7px 12px;
  border: none;
  background: none;
  color: var(--tx2);
  font-size: 12px;
  border-radius: 6px;
  cursor: pointer;
  transition: background .12s;
}
.ctx-item:hover { background: var(--s2); }
.ctx-item.danger { color: var(--red, #e74c3c); }
.ctx-item.danger:hover { background: rgba(231, 76, 60, 0.1); }

/* Uploaded files chips */
.nai-uploaded-files {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 10px 0;
}
.nai-uploaded-chip {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  background: var(--s2);
  border: .5px solid var(--bd);
  border-radius: 6px;
  font-size: 11px;
  color: var(--tx2);
}
.nai-chip-remove {
  border: none;
  background: none;
  color: var(--tx3);
  font-size: 13px;
  cursor: pointer;
  padding: 0 2px;
  line-height: 1;
}
.nai-chip-remove:hover { color: var(--red, #e74c3c); }

/* Mode toggle in ebar */
.ebar-mode {
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--s2);
  border: .5px solid var(--bd);
  font-size: 10px;
  font-weight: 600;
}
.ebar-mode:hover { background: var(--ad); color: var(--al); }
</style>
