<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NotesFolderTreeNode from '@/components/notes/NotesFolderTreeNode.vue'
import { useRoute, useRouter } from 'vue-router'
import { NoteApi } from '@/api/endpoints'
import type { Note, NoteFolder } from '@/types'
import { useUiStore } from '@/stores/ui'
import {
  aiChat, aiGhost, aiInline,
  getAllModels, getAvailableModels,
  type ChatMessage, type ChatResult, type ModelConfig
} from '@/composables/useDeepSeekAi'

/* ── Types ── */
interface AiChatRow {
  id: string
  role: 'user' | 'bot'
  text: string
  model?: string
  provider?: string
}

type AiOptionSection = 'context' | 'model' | 'skills' | null

type SkillPreset = { key: string; label: string; prompt: string }

type TreeCreateDraft = { kind: 'folder' | 'note'; parentId: string | null; value: string }

type TreeMenuAction = 'new-child-folder' | 'new-child-note' | 'rename-folder' | 'delete-folder' | 'move-folder-root' | 'open-note' | 'delete-note'

type TreeContextMenuState = { visible: boolean; x: number; y: number; folder?: NoteFolder | null; note?: Note | null }

type TreeDragPayload = { kind: 'folder' | 'note'; id: string; parentId?: string | null }

type TreeDropPayload = { targetType: 'folder' | 'note' | 'root'; targetId?: string; targetParentId: string | null; targetIndex: number }

/* ── Refs ── */
const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const notes = ref<Note[]>([])
const folders = ref<NoteFolder[]>([])
const active = ref<Note | null>(null)
const selectedFolderId = ref<string>('')
const title = ref('')
const content = ref('')
const saving = ref(false)
const ghost = ref('')
const editor = ref<HTMLDivElement | null>(null)
const titleEditor = ref<HTMLDivElement | null>(null)
const leftSidebar = ref<HTMLElement | null>(null)
const rightPanel = ref<HTMLElement | null>(null)
const aiMessagesWrap = ref<HTMLElement | null>(null)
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
const inlinePopupVisible = ref(false)
const inlinePrompt = ref('')
const inlineSelection = ref('')
const inlineResult = ref('')
const inlineBusy = ref(false)
const inlineStyle = ref<Record<string, string>>({})
const pendingTreeCreate = ref<TreeCreateDraft | null>(null)
const treeMenu = ref<TreeContextMenuState>({ visible: false, x: 0, y: 0, folder: null, note: null })
const draggingTreeItem = ref<TreeDragPayload | null>(null)
const dragOverTreeKey = ref<string | null>(null)

/* ── Skill presets ── */
const skillPresets: SkillPreset[] = [
  { key: 'code-review', label: 'Code Review', prompt: '请对当前内容进行代码审查，指出潜在问题并给出改进建议。' },
  { key: 'summarize', label: 'Summarize', prompt: '请总结当前内容的核心观点，并给出结构化摘要。' },
  { key: 'translate', label: 'Translate', prompt: '请将当前内容翻译为专业中文，保留术语准确性。' },
  { key: 'rewrite', label: 'Rewrite', prompt: '请基于当前内容进行润色，保持专业、清晰、紧凑。' }
]

/* ── Model list (预留多模型) ── */
const allModels = ref<ModelConfig[]>(getAllModels())
const availableModels = computed(() => allModels.value.filter(m => m.enabled))
const activeModelLabel = computed(() => allModels.value.find(m => m.id === selectedModel.value)?.label || selectedModel.value)
const filteredModels = computed(() => {
  const keyword = aiOptionFilter.value.trim().toLowerCase()
  if (!keyword) return allModels.value
  return allModels.value.filter(m => `${m.label} ${m.id} ${m.provider}`.toLowerCase().includes(keyword))
})
const filteredSkills = computed(() => {
  const keyword = aiOptionFilter.value.trim().toLowerCase()
  if (!keyword) return skillPresets
  return skillPresets.filter(s => `${s.label} ${s.prompt}`.toLowerCase().includes(keyword))
})

/* ── Timers ── */
let saveTimer: ReturnType<typeof setTimeout> | null = null
let ghostTimer: ReturnType<typeof setTimeout> | null = null
let outsideClickHandler: ((event: MouseEvent) => void) | null = null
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

/* ── Computed ── */
const rootFolders = computed(() => sortFoldersByTree(folders.value.filter(f => !f.parentId)))
const uncategorizedNotes = computed(() => sortNotesByTree(notes.value.filter(n => !n.folderId)))
const folderMap = computed(() => new Map(folders.value.map(f => [f.id, f] as const)))

const wordCount = computed(() => content.value.trim() ? content.value.trim().replace(/\s+/g, '').length : 0)

/* ── Section structure for contenteditable editor ── */
interface EditorSection {
  id: string
  type: 'heading' | 'paragraph' | 'code'
  headingLevel?: number
  language?: string
  content: string
}

const editorSections = computed<EditorSection[]>(() => {
  const lines = content.value.split('\n')
  const sections: EditorSection[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    // Code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++ // skip closing ```
      sections.push({
        id: `sec-${sections.length}`,
        type: 'code',
        language: lang || 'code',
        content: codeLines.join('\n')
      })
      continue
    }
    // Heading
    const hMatch = line.match(/^(#{1,3})\s+(.+)/)
    if (hMatch) {
      sections.push({
        id: `sec-${sections.length}`,
        type: 'heading',
        headingLevel: hMatch[1].length,
        content: hMatch[2]
      })
      i++
      continue
    }
    // Paragraph (collect consecutive non-heading, non-code lines)
    const paraLines: string[] = [line]
    i++
    while (i < lines.length && !lines[i].match(/^#{1,3}\s/) && !lines[i].trimStart().startsWith('```')) {
      paraLines.push(lines[i])
      i++
    }
    const paraText = paraLines.join('\n').trim()
    if (paraText) {
      sections.push({
        id: `sec-${sections.length}`,
        type: 'paragraph',
        content: paraText
      })
    }
  }
  return sections
})

/* ── TOC ── */
interface TocItem { id: string; level: number; text: string }
const tocItems = computed<TocItem[]>(() => {
  const items: TocItem[] = []
  for (const sec of editorSections.value) {
    if (sec.type === 'heading') {
      items.push({ id: sec.id, level: sec.headingLevel || 1, text: sec.content })
    }
  }
  return items
})

function scrollToHeading(item: TocItem) {
  tocActiveId.value = item.id
  const el = document.getElementById(item.id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/* ── Content sync: contenteditable → markdown ── */
function syncContentFromEditor() {
  // Rebuild markdown from the contenteditable sections
  const el = document.getElementById('n-editor-sections')
  if (!el) return
  const sections = el.children
  const lines: string[] = []
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i] as HTMLElement
    const type = sec.dataset.type
    if (type === 'heading') {
      const level = parseInt(sec.dataset.level || '2', 10)
      const headEl = sec.querySelector('.eh2') as HTMLElement
      if (headEl) {
        lines.push('#'.repeat(level) + ' ' + (headEl.textContent || ''))
      }
    } else if (type === 'code') {
      const lang = sec.dataset.lang || ''
      const codeEl = sec.querySelector('.ecb-code') as HTMLElement
      lines.push('```' + lang)
      lines.push(codeEl?.textContent || '')
      lines.push('```')
    } else if (type === 'paragraph') {
      const paraEl = sec.querySelector('.epara') as HTMLElement
      if (paraEl) lines.push(paraEl.innerText || '')
    }
    if (i < sections.length - 1) lines.push('')
  }
  content.value = lines.join('\n')
}

function syncTitleFromEditor() {
  const el = titleEditor.value
  if (el) title.value = el.textContent || ''
}

/* ── Data loading ── */
async function loadFolders() {
  try { folders.value = await NoteApi.listFolders() } catch { folders.value = [] }
}

async function loadNotes() {
  try { notes.value = await NoteApi.list() } catch {
    notes.value = [{
      id: 'demo',
      title: 'GQA 深度解析',
      owner: 'me',
      tags: ['attention', 'inference'],
      isPublic: false,
      pinned: true,
      contentMarkdown: '# 从零实现 LLaMA3 架构：Group Query Attention 深度解析\n\n## 1. 背景与动机\n\n标准的 Multi-Head Attention (MHA) 在推理时需要缓存所有 Key 和 Value 矩阵，随着序列长度增大，KV Cache 的显存占用成为主要瓶颈。GQA 通过多查询头共享少量 KV 头，在不显著损失质量的前提下大幅降低显存。\n\n## 2. 核心实现\n\n```Python · PyTorch\nclass GroupQueryAttention(nn.Module):\n    def __init__(self, d_model, n_heads, n_kv_heads):\n        self.n_rep = n_heads // n_kv_heads\n        self.q_proj = nn.Linear(d_model, n_heads * d_model // n_heads)\n```\n\n## 3. 实验结果\n\n在 LLaMA-7B 规模上，GQA (g=8) 相比 MHA 在 A100 上推理吞吐提升约 **2.3×**，MMLU 基准下降不超过 0.5%。',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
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
  ghost.value = ''
  inlinePopupVisible.value = false
  aiMessages.value = []
  aiInput.value = ''
  router.replace({ name: 'notes', params: { id: note.id }, query: { noteId: note.id } })
  // Set title contenteditable
  nextTick(() => {
    if (titleEditor.value && titleEditor.value.textContent !== note.title) {
      titleEditor.value.textContent = note.title
    }
  })
}

/* ── CRUD ── */
async function createNote(preferredTitle?: string, folderId?: string | null) {
  const payload: Partial<Note> = {
    title: preferredTitle?.trim() || '新笔记',
    contentMarkdown: '',
    tags: [],
    isPublic: false,
    folderId: folderId === undefined ? (selectedFolderId.value || null) : folderId
  }
  try {
    const created = await NoteApi.create(payload)
    notes.value.unshift(created)
    await openNote(created)
    ui.toast('已创建新笔记', 'success')
  } catch {
    const localNote: Note = {
      id: `local-${Date.now()}`,
      title: payload.title || '新笔记',
      owner: 'me',
      tags: [],
      isPublic: false,
      pinned: false,
      folderId: payload.folderId ?? null,
      contentMarkdown: '',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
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
    ui.toast('目录创建失败', 'error')
  }
}

/* ── Tree create (简约风格) ── */
function beginTreeCreate(kind: 'folder' | 'note', parentId: string | null = null) {
  closeTreeMenu()
  pendingTreeCreate.value = { kind, parentId, value: kind === 'note' ? '新笔记' : '新文件夹' }
}
function updateTreeCreateValue(value: string) {
  if (!pendingTreeCreate.value) return
  pendingTreeCreate.value = { ...pendingTreeCreate.value, value }
}
function cancelTreeCreate() { pendingTreeCreate.value = null }
async function confirmTreeCreate(payload: { kind: 'folder' | 'note'; parentId: string | null }) {
  const draft = pendingTreeCreate.value
  if (!draft) return
  pendingTreeCreate.value = null
  const value = draft.value.trim() || (payload.kind === 'note' ? '新笔记' : '新文件夹')
  if (payload.kind === 'note') { await createNote(value, payload.parentId); return }
  await createFolder(payload.parentId, value)
}

/* ── Folder operations ── */
async function renameFolder(folder: NoteFolder) {
  // 使用简约的 inline 重命名：触发 pendingTreeCreate 机制
  // 这里暂时用 prompt，后续可改为 inline 输入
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
    folders.value = folders.value
      .filter(f => f.id !== folder.id)
      .map(f => f.parentId === folder.id ? { ...f, parentId: folder.parentId ?? null } : f)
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
  const currentFolder = treeMenu.value.folder || null
  const currentNote = treeMenu.value.note || null
  closeTreeMenu()
  if (action === 'new-child-folder' && currentFolder) return beginTreeCreate('folder', currentFolder.id)
  if (action === 'new-child-note' && currentFolder) return beginTreeCreate('note', currentFolder.id)
  if (action === 'rename-folder' && currentFolder) return renameFolder(currentFolder)
  if (action === 'delete-folder' && currentFolder) return removeFolder(currentFolder)
  if (action === 'move-folder-root' && currentFolder) return moveFolder(currentFolder, null, rootFolders.value.filter(f => f.id !== currentFolder.id).length)
  if (action === 'open-note' && currentNote) return openNote(currentNote)
  if (action === 'delete-note' && currentNote) return deleteNote(currentNote)
}

/* ── Drag & drop ── */
function isFolderDescendant(sourceId: string, candidateParentId?: string | null) {
  let cursor = candidateParentId ? folderMap.value.get(candidateParentId) : undefined
  while (cursor) { if (cursor.id === sourceId) return true; cursor = cursor.parentId ? folderMap.value.get(cursor.parentId) : undefined }
  return false
}
function clearTreeDragState() { draggingTreeItem.value = null; dragOverTreeKey.value = null }
function startTreeDrag(payload: TreeDragPayload) { closeTreeMenu(); pendingTreeCreate.value = null; draggingTreeItem.value = payload }
function handleTreeDragOver(payload: TreeDropPayload) {
  const source = draggingTreeItem.value
  if (!source) return
  if (payload.targetType !== 'root' && payload.targetId === source.id) return
  dragOverTreeKey.value = payload.targetType === 'root' ? 'root' : `${payload.targetType}:${payload.targetId}`
}

function applyLocalFolderMove(folderId: string, targetParentId: string | null, targetIndex: number) {
  const moving = folderMap.value.get(folderId)
  if (!moving) return
  const sourceParentId = moving.parentId ?? null
  const sourceWithout = sortFoldersByTree(folders.value.filter(f => (f.parentId ?? null) === sourceParentId && f.id !== folderId))
  const targetWithout = sourceParentId === targetParentId ? sourceWithout : sortFoldersByTree(folders.value.filter(f => (f.parentId ?? null) === targetParentId && f.id !== folderId))
  const insertIndex = Math.max(0, Math.min(targetIndex, targetWithout.length))
  const reorderedTarget = [...targetWithout]
  reorderedTarget.splice(insertIndex, 0, { ...moving, parentId: targetParentId })
  const updates = new Map<string, Partial<NoteFolder>>()
  reorderedTarget.forEach((f, idx) => { updates.set(f.id, { parentId: targetParentId, orderIndex: idx }) })
  if (sourceParentId !== targetParentId) { sourceWithout.forEach((f, idx) => { updates.set(f.id, { parentId: sourceParentId, orderIndex: idx }) }) }
  folders.value = folders.value.map(f => updates.has(f.id) ? { ...f, ...updates.get(f.id)! } : f)
}

function applyLocalNoteMove(noteId: string, targetFolderId: string | null, targetIndex: number) {
  const moving = notes.value.find(n => n.id === noteId)
  if (!moving) return
  const sourceFolderId = moving.folderId ?? null
  const sourceSorted = sortNotesByTree(notes.value.filter(n => (n.folderId ?? null) === sourceFolderId))
  const sourceIndex = sourceSorted.findIndex(n => n.id === noteId)
  const sourceWithout = sourceSorted.filter(n => n.id !== noteId)
  const targetWithout = sourceFolderId === targetFolderId ? sourceWithout : sortNotesByTree(notes.value.filter(n => (n.folderId ?? null) === targetFolderId && n.id !== noteId))
  const rawIndex = sourceFolderId === targetFolderId && sourceIndex >= 0 && sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
  const insertIndex = Math.max(0, Math.min(rawIndex, targetWithout.length))
  const targetFolder = targetFolderId ? folderMap.value.get(targetFolderId) ?? null : null
  const reorderedTarget = [...targetWithout]
  reorderedTarget.splice(insertIndex, 0, { ...moving, folderId: targetFolderId, folder: targetFolder })
  const updates = new Map<string, Partial<Note>>()
  reorderedTarget.forEach((n, idx) => { updates.set(n.id, { folderId: targetFolderId, folder: targetFolder, orderIndex: idx }) })
  if (sourceFolderId !== targetFolderId) {
    const sourceFolder = sourceFolderId ? folderMap.value.get(sourceFolderId) ?? null : null
    sourceWithout.forEach((n, idx) => { updates.set(n.id, { folderId: sourceFolderId, folder: sourceFolder, orderIndex: idx }) })
  }
  notes.value = notes.value.map(n => updates.has(n.id) ? { ...n, ...updates.get(n.id)! } : n)
  if (active.value && updates.has(active.value.id)) {
    active.value = { ...active.value, ...updates.get(active.value.id)! }
    selectedFolderId.value = active.value.folderId || ''
  }
}

async function moveFolder(folder: NoteFolder, parentId: string | null, targetIndex?: number) {
  const previousFolders = folders.value.map(f => ({ ...f }))
  const insertIndex = targetIndex ?? folders.value.filter(f => (f.parentId ?? null) === parentId && f.id !== folder.id).length
  applyLocalFolderMove(folder.id, parentId, insertIndex)
  try {
    await NoteApi.reorderFolder({ folderId: folder.id, targetParentId: parentId, targetIndex: insertIndex })
  } catch { folders.value = previousFolders; ui.toast('目录移动失败', 'error') }
}

async function moveNote(note: Note, targetFolderId: string | null, targetIndex: number) {
  const previousNotes = notes.value.map(n => ({ ...n }))
  const previousActive = active.value ? { ...active.value } : null
  applyLocalNoteMove(note.id, targetFolderId, targetIndex)
  try {
    await NoteApi.reorder({ noteId: note.id, targetFolderId, targetIndex })
  } catch { notes.value = previousNotes; active.value = previousActive; ui.toast('笔记移动失败', 'error') }
}

async function handleTreeDrop(payload: TreeDropPayload) {
  const source = draggingTreeItem.value
  clearTreeDragState()
  if (!source) return
  if (payload.targetType !== 'root' && payload.targetId === source.id) return
  if (source.kind === 'folder') {
    const sourceFolder = folderMap.value.get(source.id)
    if (!sourceFolder) return
    if (isFolderDescendant(sourceFolder.id, payload.targetParentId)) { ui.toast('不能把目录移动到自身或子目录下', 'warning'); return }
    await moveFolder(sourceFolder, payload.targetParentId, payload.targetIndex)
    return
  }
  const sourceNote = notes.value.find(n => n.id === source.id)
  if (!sourceNote) return
  await moveNote(sourceNote, payload.targetParentId, payload.targetIndex)
}

async function handleRootTreeDrop() {
  const source = draggingTreeItem.value
  clearTreeDragState()
  if (!source) return
  if (source.kind === 'folder') {
    const sourceFolder = folderMap.value.get(source.id)
    if (!sourceFolder || !sourceFolder.parentId) return
    await moveFolder(sourceFolder, null, rootFolders.value.filter(f => f.id !== source.id).length)
    return
  }
  const sourceNote = notes.value.find(n => n.id === source.id)
  if (!sourceNote || !sourceNote.folderId) return
  await moveNote(sourceNote, null, uncategorizedNotes.value.filter(n => n.id !== source.id).length)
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
  scheduleGhost()
})

watch(() => [route.params.id, route.query.noteId], async ([id, queryNoteId]) => {
  const wanted = (queryNoteId as string | undefined) || (id as string | undefined)
  if (!wanted || !notes.value.length) return
  if (active.value?.id === wanted) return
  const found = notes.value.find(n => n.id === wanted)
  if (found) await openNote(found)
})

/* ── Ghost (幽灵续写) ── */
function scheduleGhost() {
  if (ghostTimer) clearTimeout(ghostTimer)
  ghost.value = ''
  ghostTimer = setTimeout(runGhost, 1200)
}

async function runGhost() {
  if (!content.value.trim()) return
  const cursorPos = content.value.length
  const prefix = content.value.slice(Math.max(0, cursorPos - 300), cursorPos)
  const suffix = content.value.slice(cursorPos, cursorPos + 200)
  try {
    const result = await aiGhost(prefix, suffix, active.value?.title, selectedModel.value)
    ghost.value = result.text
  } catch {
    ghost.value = ''
  }
}

function acceptGhost() {
  if (!ghost.value) return
  content.value = content.value + ghost.value
  ghost.value = ''
}

/* ── Heading controls ── */
function changeHeadingLevel(sectionId: string, delta: number) {
  const lines = content.value.split('\n')
  const newLines: string[] = []
  let sectionIndex = 0
  for (const line of lines) {
    const hMatch = line.match(/^(#{1,3})\s+(.+)/)
    if (hMatch) {
      const currentId = `sec-${sectionIndex}`
      if (currentId === sectionId) {
        let newLevel = hMatch[1].length + delta
        newLevel = Math.max(1, Math.min(3, newLevel))
        newLines.push('#'.repeat(newLevel) + ' ' + hMatch[2])
      } else {
        newLines.push(line)
      }
      sectionIndex++
    } else if (line.trimStart().startsWith('```')) {
      newLines.push(line)
      // skip code block contents for section counting
    } else {
      newLines.push(line)
    }
  }
  content.value = newLines.join('\n')
}

/* ── Editor keyboard ── */
function onEditorKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab' && ghost.value) { event.preventDefault(); acceptGhost(); return }
  if (event.key === 'Escape') { ghost.value = ''; closeInlinePopup(); return }
  if (event.altKey && (event.key === 'i' || event.key === 'I')) { event.preventDefault(); openInlinePopup() }
}

/* ── AI Chat ── */
function appendAiMessage(role: 'user' | 'bot', text: string, result?: ChatResult) {
  aiMessages.value.push({
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    text,
    model: result?.model,
    provider: result?.provider
  })
  nextTick(() => { if (aiMessagesWrap.value) aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight })
}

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
  messages.push({ role: 'user', content: prompt })

  try {
    const result = await aiChat(messages, selectedModel.value)
    appendAiMessage('bot', result.text, result)
  } catch {
    appendAiMessage('bot', '当前模型暂不可用，请稍后重试。')
  } finally { aiLoading.value = false }
}

function applySkill(skill: SkillPreset) {
  selectedSkill.value = skill.key
  aiInput.value = skill.prompt
  aiOptionSection.value = null
}
function toggleOption(section: Exclude<AiOptionSection, null>) {
  aiOptionFilter.value = ''
  aiOptionSection.value = aiOptionSection.value === section ? null : section
}
function chooseModel(modelId: string) { selectedModel.value = modelId; aiOptionSection.value = null }
function toggleRefCurrent() { referCurrentFile.value = !referCurrentFile.value }

/* ── Inline AI popup ── */
function closeInlinePopup() { inlinePopupVisible.value = false; inlinePrompt.value = ''; inlineSelection.value = ''; inlineResult.value = '' }

function openInlinePopup() {
  const sel = window.getSelection()
  const selected = sel?.toString().trim() || ''
  inlineSelection.value = selected || getSnippet(content.value.slice(-180), 180)

  // Position near center of editor
  const editorEl = document.querySelector('.escr')
  if (editorEl) {
    const rect = editorEl.getBoundingClientRect()
    inlineStyle.value = {
      top: `${Math.min(window.innerHeight - 260, rect.top + 120)}px`,
      left: `${Math.min(window.innerWidth - 640, rect.left + 80)}px`
    }
  }
  inlinePopupVisible.value = true
  nextTick(() => { const input = document.getElementById('inline-ai-input') as HTMLInputElement | null; input?.focus() })
}

async function submitInlineAi() {
  if (!inlinePrompt.value.trim() || inlineBusy.value) return
  inlineBusy.value = true
  inlineResult.value = ''
  try {
    const result = await aiInline(inlineSelection.value, inlinePrompt.value, getSnippet(content.value, 500), selectedModel.value)
    inlineResult.value = result.text
  } catch {
    inlineResult.value = '当前无法完成内联处理，请稍后重试。'
  } finally { inlineBusy.value = false }
}

function insertInlineResult() {
  if (!inlineResult.value) return
  content.value = content.value + '\n' + inlineResult.value + '\n'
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
    if (!target.closest('.inline-ai-popup')) closeInlinePopup()
    if (!target.closest('.nfs') && !target.closest('.ecb')) closeTreeMenu()
    if (!target.closest('.nf-new-item') && pendingTreeCreate.value) cancelTreeCreate()
  }
  document.addEventListener('click', outsideClickHandler)
}

function bindGlobalHotkeys() {
  const handler = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Escape') {
      event.preventDefault()
      const textarea = document.getElementById('naiInput') as HTMLTextAreaElement | null
      if (document.activeElement === textarea) editor.value?.focus()
      else textarea?.focus()
    }
    if (event.altKey && (event.key === 'i' || event.key === 'I')) {
      const page = document.getElementById('page-notes')
      if (!page) return
      event.preventDefault()
      openInlinePopup()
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
  if (outsideClickHandler) document.removeEventListener('click', outsideClickHandler)
  if (cleanupResize) cleanupResize()
  if (unbindGlobalHotkeys) unbindGlobalHotkeys()
})
</script>

<template>
  <div
    id="page-notes"
    class="page on"
    :class="{ 'nfs-collapsed': leftCollapsed, 'nai-collapsed': rightCollapsed }"
  >
    <div class="nfs-expand-strip" title="展开文件目录" @click="toggleLeftSidebar"></div>

    <aside
      ref="leftSidebar"
      class="nfs"
      :class="{ collapsed: leftCollapsed }"
      :style="leftCollapsed ? undefined : { width: `${leftWidth}px` }"
    >
      <div class="nfs-resizer" @mousedown="startResize('left', $event)"></div>
      <div class="nfs-head">
        <span class="nfs-title">文件</span>
        <div class="nfs-acts">
          <button class="nfs-btn" title="新建文件夹" @click="beginTreeCreate('folder')">📁</button>
          <button class="nfs-btn" title="新建文件" @click="beginTreeCreate('note')">📄</button>
          <button class="nfs-btn" title="折叠侧栏" @click="toggleLeftSidebar">‹</button>
        </div>
      </div>

      <div
        class="nfs-body"
        :style="dragOverTreeKey === 'root' ? { background: 'rgba(212,132,74,.06)' } : undefined"
        @dragover.prevent="draggingTreeItem ? handleTreeDragOver({ targetType: 'root', targetParentId: null, targetIndex: 0 }) : null"
        @drop.prevent="handleRootTreeDrop"
      >
        <!-- 根级新建行 -->
        <div v-if="pendingTreeCreate && pendingTreeCreate.parentId === null" :class="pendingTreeCreate.kind === 'note' ? 'nf-new-item file' : 'nf-new-item'">
          <span>{{ pendingTreeCreate.kind === 'note' ? '📄' : '📁' }}</span>
          <input
            class="nf-new-input"
            :value="pendingTreeCreate.value"
            :placeholder="pendingTreeCreate.kind === 'note' ? '文件名称...' : '文件夹名称...'"
            autofocus
            @input="updateTreeCreateValue(($event.target as HTMLInputElement).value)"
            @keydown.enter.prevent="confirmTreeCreate({ kind: pendingTreeCreate.kind, parentId: null })"
            @keydown.esc.prevent="cancelTreeCreate()"
            @blur="confirmTreeCreate({ kind: pendingTreeCreate.kind, parentId: null })"
          />
        </div>

        <!-- 文件夹树 -->
        <NotesFolderTreeNode
          v-for="folder in rootFolders"
          :key="folder.id"
          :folder="folder"
          :folders="folders"
          :notes="notes"
          :active-note-id="active?.id"
          :selected-folder-id="selectedFolderId"
          :pending-create="pendingTreeCreate"
          :dragged-item="draggingTreeItem"
          :drag-over-key="dragOverTreeKey"
          @select-folder="selectedFolderId = $event.id"
          @open-note="openNote"
          @context-folder="openFolderMenu"
          @context-note="openNoteMenu"
          @update-create-value="updateTreeCreateValue"
          @confirm-create="confirmTreeCreate"
          @cancel-create="cancelTreeCreate"
          @drag-start="startTreeDrag"
          @drag-over="handleTreeDragOver"
          @drop="handleTreeDrop"
          @drag-end="clearTreeDragState"
        />

        <!-- 未归档笔记 -->
        <template v-if="uncategorizedNotes.length">
          <div class="nf-folder on" @click.stop>
            <span class="nf-arrow open">▶</span>
            <span>未归档</span>
          </div>
          <div
            v-for="(note, index) in uncategorizedNotes"
            :key="note.id"
            class="nf-file"
            :class="{ on: active?.id === note.id, dragging: draggingTreeItem?.kind === 'note' && draggingTreeItem.id === note.id, 'drag-over': dragOverTreeKey === `note:${note.id}` }"
            draggable="true"
            @click="openNote(note)"
            @contextmenu.prevent="openNoteMenu({ event: $event, note })"
            @dragstart="startTreeDrag({ kind: 'note', id: note.id, parentId: null })"
            @dragover.prevent="handleTreeDragOver({ targetType: 'note', targetId: note.id, targetParentId: null, targetIndex: index })"
            @drop.prevent="handleTreeDrop({ targetType: 'note', targetId: note.id, targetParentId: null, targetIndex: index })"
            @dragend="clearTreeDragState"
          >
            📄 {{ note.title || '未命名笔记' }}
          </div>
        </template>

        <div v-if="!notes.length" style="padding:18px 14px; font-size:11px; color:var(--tx3)">
          还没有笔记，点击右上角创建第一篇。
        </div>
      </div>

      <!-- 右键菜单 -->
      <div
        v-if="treeMenu.visible"
        class="ecb"
        style="position:fixed; z-index:18; min-width:172px; padding:6px; border-radius:12px"
        :style="{ top: `${treeMenu.y}px`, left: `${treeMenu.x}px` }"
      >
        <template v-if="treeMenu.folder">
          <button class="btn btn-g btn-xs" style="width:100%; justify-content:flex-start; margin-bottom:6px" @click="executeTreeMenuAction('new-child-folder')">新建子目录</button>
          <button class="btn btn-g btn-xs" style="width:100%; justify-content:flex-start; margin-bottom:6px" @click="executeTreeMenuAction('new-child-note')">新建子笔记</button>
          <button class="btn btn-g btn-xs" style="width:100%; justify-content:flex-start; margin-bottom:6px" @click="executeTreeMenuAction('rename-folder')">重命名目录</button>
          <button class="btn btn-g btn-xs" style="width:100%; justify-content:flex-start; margin-bottom:6px" @click="executeTreeMenuAction('move-folder-root')">移回根目录</button>
          <button class="btn btn-p btn-xs" style="width:100%; justify-content:flex-start" @click="executeTreeMenuAction('delete-folder')">删除目录</button>
        </template>
        <template v-else-if="treeMenu.note">
          <button class="btn btn-g btn-xs" style="width:100%; justify-content:flex-start; margin-bottom:6px" @click="executeTreeMenuAction('open-note')">打开笔记</button>
          <button class="btn btn-p btn-xs" style="width:100%; justify-content:flex-start" @click="executeTreeMenuAction('delete-note')">删除笔记</button>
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
              <div class="ntoc-head">
                <span>目录</span>
              </div>
              <div class="ntoc-body">
                <div
                  v-for="item in tocItems"
                  :key="item.id"
                  class="ntoc-item"
                  :class="[item.level === 2 ? 'h2' : item.level === 3 ? 'h3' : '', tocActiveId === item.id ? 'on' : '']"
                  @click="scrollToHeading(item)"
                >
                  {{ item.text }}
                </div>
              </div>
            </div>

            <!-- 编辑器内容区 -->
            <div style="flex:1; display:flex; flex-direction:column; overflow:hidden; position:relative">
              <!-- 内联 AI 弹出框 -->
              <div
                class="inline-ai-popup"
                :class="{ show: inlinePopupVisible }"
                :style="inlineStyle"
                @click.stop
              >
                <div class="iap-bar">
                  <span style="font-size:13px; color:var(--al)">✦</span>
                  <input
                    id="inline-ai-input"
                    v-model="inlinePrompt"
                    class="iap-inp"
                    placeholder="帮我整理成对比表格... (Alt+I 唤醒)"
                    @keydown.enter.prevent="submitInlineAi"
                    @keydown.esc="closeInlinePopup"
                  />
                  <span class="iap-tok">{{ inlineBusy ? '处理中…' : `~140 tokens` }}</span>
                  <button class="btn btn-p btn-xs" :disabled="inlineBusy" @click="submitInlineAi">发送</button>
                </div>
                <template v-if="inlineResult">
                  <div class="iap-result">
                    <div style="white-space:pre-wrap">{{ inlineResult }}</div>
                  </div>
                  <div style="display:flex; gap:6px; justify-content:flex-end; padding:8px 16px">
                    <button class="btn btn-g btn-xs" @click="closeInlinePopup">取消</button>
                    <button class="btn btn-p btn-xs" @click="insertInlineResult">插入结果</button>
                  </div>
                </template>
              </div>

              <!-- 编辑器滚动区 -->
              <div class="escr">
                <div class="ein">
                  <!-- 文章标题 -->
                  <div
                    ref="titleEditor"
                    class="eh1"
                    contenteditable="true"
                    @input="syncTitleFromEditor"
                    @keydown.enter.prevent
                  ></div>

                  <!-- 章节内容 -->
                  <div id="n-editor-sections">
                    <template v-for="sec in editorSections" :key="sec.id">
                      <!-- 标题行 -->
                      <div v-if="sec.type === 'heading'" :id="sec.id" :data-type="'heading'" :data-level="sec.headingLevel" class="editor-section">
                        <div class="hrow">
                          <div class="eh2" contenteditable="true" @input="syncContentFromEditor" @keydown.enter.prevent>{{ sec.content }}</div>
                          <div class="hctrl">
                            <button class="hcb" title="降级标题" @click="changeHeadingLevel(sec.id, 1)">−</button>
                            <span class="hcl">H{{ sec.headingLevel }}</span>
                            <button class="hcb" title="升级标题" @click="changeHeadingLevel(sec.id, -1)">+</button>
                          </div>
                        </div>
                      </div>

                      <!-- 代码块 -->
                      <div v-else-if="sec.type === 'code'" :data-type="'code'" :data-lang="sec.language" class="editor-section">
                        <div class="ecb" contenteditable="true" @input="syncContentFromEditor">
                          <div class="ecdl">{{ sec.language }}</div>
                          <pre class="ecb-code" style="margin:0; white-space:pre-wrap; font-family:monospace; font-size:12px; color:var(--tx2)">{{ sec.content }}</pre>
                        </div>
                      </div>

                      <!-- 段落 -->
                      <div v-else :data-type="'paragraph'" class="editor-section">
                        <div class="epara" contenteditable="true" @input="syncContentFromEditor">{{ sec.content }}</div>
                      </div>
                    </template>
                  </div>

                  <!-- Ghost 续写提示 -->
                  <div v-if="ghost" class="ghost" style="margin-top:8px; cursor:pointer" @click="acceptGhost">
                    {{ ghost }}
                    <span style="margin-left:8px; font-size:10px; color:var(--tx3)">[Tab 接受]</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="nai-expand-strip" title="展开 AI 助手" @click="toggleRightPanel"></div>

        <!-- ── 右侧 AI 助手面板 ── -->
        <aside
          ref="rightPanel"
          class="nai"
          :class="{ collapsed: rightCollapsed }"
          :style="rightCollapsed ? undefined : { width: `${rightWidth}px`, position: 'relative' }"
        >
          <div class="nai-resizer" @mousedown="startResize('right', $event)"></div>

          <div class="nai-head">
            <div class="nai-title">
              <span style="color:var(--al)">✦</span>
              <span>AI 助手</span>
            </div>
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
              <div
                v-for="message in aiMessages"
                :key="message.id"
                class="nai-msg"
                :class="message.role === 'user' ? 'user' : 'bot'"
              >
                <div>{{ message.text }}</div>
                <div v-if="message.model" style="margin-top:6px; font-size:10px; opacity:.7">
                  {{ message.provider }} · {{ message.model }}
                </div>
              </div>
            </template>
          </div>

          <!-- AI 输入区 -->
          <div class="nai-inp-area">
            <div class="nai-opt-panel" :class="{ show: !!aiOptionSection }">
              <div v-if="aiOptionSection !== 'context'" class="nai-opt-filter">
                <input v-model="aiOptionFilter" type="text" placeholder="Filter actions..." />
              </div>

              <div v-show="aiOptionSection === 'context'" class="nai-opt-section">
                <div class="nai-opt-label">Context</div>
                <div class="nai-opt-item" @click="toggleRefCurrent">
                  <span>📄 引用当前文件</span>
                  <div class="nai-opt-toggle" :class="{ on: referCurrentFile }"></div>
                </div>
                <div class="nai-opt-item" @click="aiMessages = []">
                  <span>Clear conversation</span>
                </div>
              </div>

              <div v-show="aiOptionSection === 'model'" class="nai-opt-section">
                <div class="nai-opt-label">Model</div>
                <div
                  v-for="model in filteredModels"
                  :key="model.id"
                  class="nai-opt-item"
                  :class="{ active: selectedModel === model.id }"
                  @click="chooseModel(model.id)"
                >
                  <span>{{ model.label }}</span>
                  <span v-if="!model.enabled" class="nai-opt-item-right">即将接入</span>
                  <span v-else-if="selectedModel === model.id" class="nai-opt-item-right">Default (recommended)</span>
                </div>
              </div>

              <div v-show="aiOptionSection === 'skills'" class="nai-opt-section">
                <div class="nai-opt-label">Skills</div>
                <div
                  v-for="skill in filteredSkills"
                  :key="skill.key"
                  class="nai-opt-item"
                  :class="{ active: selectedSkill === skill.key }"
                  @click="applySkill(skill)"
                >
                  ⚡ {{ skill.label }}
                </div>
              </div>
            </div>

            <div class="nai-composer">
              <div class="nai-composer-text">
                <textarea
                  id="naiInput"
                  v-model="aiInput"
                  class="nai-composer-textarea"
                  rows="2"
                  placeholder="ctrl esc to focus or unfocus AI..."
                  @keydown.enter.exact.prevent="sendAiMessage"
                ></textarea>
              </div>
              <div class="nai-composer-divider"></div>
              <div class="nai-composer-bar">
                <button class="nai-cb-btn" title="添加文件" @click.stop="toggleOption('context')">+</button>
                <button class="nai-cb-btn" :class="{ active: aiOptionSection === 'skills' }" title="Skills" @click.stop="toggleOption('skills')">⚡ Skills</button>
                <button class="nai-cb-btn nai-cb-file" :class="{ active: referCurrentFile }" @click.stop="toggleRefCurrent">
                  <span>📄</span>
                  <span class="nai-cb-file-name">{{ active?.title || '当前文件' }}</span>
                </button>
                <button class="nai-cb-btn" :class="{ active: aiOptionSection === 'model' }" title="切换模型" @click.stop="toggleOption('model')">
                  <span>{{ activeModelLabel }}</span>
                  <span style="font-size:8px; opacity:.6">▾</span>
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
        <span>MD</span>
        <span style="color:var(--green)">⚡ {{ activeModelLabel }}</span>
        <span style="margin-left:auto; color:var(--tx3)">Alt+I 唤出 AI</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* TOC 补充样式（prototype.css 已有基础样式，这里补充 scoped 细节） */
.ntoc-head {
  display: flex;
  align-items: center;
}
.ntoc-body {
  padding: 6px 0;
  overflow-y: auto;
  flex: 1;
}
.ntoc-item.on {
  color: var(--al);
}

/* editor-section 间距 */
.editor-section {
  margin-bottom: 4px;
}
.editor-section .epara:focus,
.editor-section .eh2:focus,
.editor-section .ecb:focus {
  outline: none;
}
.editor-section .ecb {
  position: relative;
}
.editor-section .ecb-code {
  outline: none;
}
</style>
