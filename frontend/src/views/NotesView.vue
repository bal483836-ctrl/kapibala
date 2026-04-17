<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NotesFolderTreeNode from '@/components/notes/NotesFolderTreeNode.vue'
import { useRoute, useRouter } from 'vue-router'
import { AiApi, NoteApi } from '@/api/endpoints'
import type {
  AiAvailableModel,
  AiMessage,
  AiRouteResolution,
  AiScene,
  Note,
  NoteAttachment,
  NoteFolder
} from '@/types'
import { useUiStore } from '@/stores/ui'
import { useLazyMarkdown } from '@/composables/useLazyMarkdown'
import { detectWebGPU, generateGhost, gpuSanityCheck } from '@/composables/useWebGPU'

interface AiChatRow {
  id: string
  role: 'user' | 'bot'
  text: string
  route?: AiRouteResolution | null
}

type AiOptionSection = 'context' | 'model' | 'skills' | null

type SkillPreset = {
  key: string
  label: string
  prompt: string
}

type TreeCreateDraft = {
  kind: 'folder' | 'note'
  parentId: string | null
  value: string
}

type TreeMenuAction = 'new-child-folder' | 'new-child-note' | 'rename-folder' | 'delete-folder' | 'move-folder-root' | 'open-note' | 'delete-note'

type TreeContextMenuState = {
  visible: boolean
  x: number
  y: number
  folder?: NoteFolder | null
  note?: Note | null
}

type TreeDragPayload = {
  kind: 'folder' | 'note'
  id: string
  parentId?: string | null
}

type TreeDropPayload = {
  targetType: 'folder' | 'note' | 'root'
  targetId?: string
  targetParentId: string | null
  targetIndex: number
}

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
const publishing = ref(false)
const ghost = ref('')
const ghostRoute = ref<AiRouteResolution | null>(null)
const lastAiRoute = ref<AiRouteResolution | null>(null)
const webgpuReady = ref(false)
const webgpuStatus = ref('未检测')
const editor = ref<HTMLTextAreaElement | null>(null)
const filePicker = ref<HTMLInputElement | null>(null)
const leftSidebar = ref<HTMLElement | null>(null)
const rightPanel = ref<HTMLElement | null>(null)
const aiMessagesWrap = ref<HTMLElement | null>(null)
const aiInput = ref('')
const aiMessages = ref<AiChatRow[]>([])
const aiModels = ref<AiAvailableModel[]>([])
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
const showPreview = ref(false)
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

const skillPresets: SkillPreset[] = [
  { key: 'rewrite', label: 'Rewrite', prompt: '请基于当前内容进行润色，保持专业、清晰、紧凑。' },
  { key: 'summarize', label: 'Summarize', prompt: '请总结当前内容的核心观点，并给出结构化摘要。' },
  { key: 'translate', label: 'Translate', prompt: '请将当前内容翻译为专业中文，保留术语准确性。' },
  { key: 'expand', label: 'Expand', prompt: '请围绕当前主题继续扩展，补足上下文与细节。' }
]

let saveTimer: ReturnType<typeof setTimeout> | null = null
let ghostTimer: ReturnType<typeof setTimeout> | null = null
let outsideClickHandler: ((event: MouseEvent) => void) | null = null
let cleanupResize: (() => void) | null = null

function sortFoldersByTree(items: NoteFolder[]) {
  return [...items].sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (a.createdAt || '').localeCompare(b.createdAt || ''))
}

function sortNotesByTree(items: Note[]) {
  return [...items].sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || ''))
}

const groupedNotes = computed(() => {
  const pinned = sortNotesByTree(notes.value.filter((item) => item.pinned))
  const publicNotes = sortNotesByTree(notes.value.filter((item) => item.isPublic && !item.pinned))
  const drafts = sortNotesByTree(notes.value.filter((item) => !item.isPublic && !item.pinned))
  return [
    { key: 'pinned', label: '置顶', open: true, items: pinned },
    { key: 'public', label: '公开', open: true, items: publicNotes },
    { key: 'draft', label: '草稿', open: true, items: drafts }
  ].filter((group) => group.items.length > 0)
})
const rootFolders = computed(() => sortFoldersByTree(folders.value.filter((item) => !item.parentId)))
const uncategorizedNotes = computed(() => sortNotesByTree(notes.value.filter((item) => !item.folderId)))
const folderMap = computed(() => new Map(folders.value.map((item) => [item.id, item] as const)))
function folderLineage(folderId?: string | null) {
  const lineage: NoteFolder[] = []
  let cursor = folderId ? folderMap.value.get(folderId) : undefined
  while (cursor) {
    lineage.unshift(cursor)
    cursor = cursor.parentId ? folderMap.value.get(cursor.parentId) : undefined
  }
  return lineage
}
function folderOptionLabel(folder: NoteFolder) {
  const lineage = folderLineage(folder.id)
  const prefix = '— '.repeat(Math.max(0, lineage.length - 1))
  return `${prefix}${lineage.map((item) => item.name).join(' / ')}`
}

const { html: previewHtml } = useLazyMarkdown(content)

interface TocItem {
  id: string
  level: number
  text: string
}
const tocItems = computed<TocItem[]>(() => {
  const lines = content.value.split('\n')
  const items: TocItem[] = []
  for (const line of lines) {
    const m = line.match(/^(#{1,3})\s+(.+)/)
    if (m) {
      const level = m[1].length
      const text = m[2].replace(/[#*_`]/g, '').trim()
      const id = `toc-${items.length}-${text.slice(0, 20).replace(/\s+/g, '-')}`
      items.push({ id, level, text })
    }
  }
  return items
})

function scrollToHeading(item: TocItem) {
  tocActiveId.value = item.id
  const textarea = editor.value
  if (!textarea) return
  const lines = content.value.split('\n')
  let charIndex = 0
  for (const line of lines) {
    if (line.trim().endsWith(item.text) || line.includes(item.text)) {
      textarea.focus()
      textarea.setSelectionRange(charIndex, charIndex)
      textarea.scrollTop = textarea.scrollHeight * (charIndex / content.value.length)
      break
    }
    charIndex += line.length + 1
  }
}

const wordCount = computed(() => content.value.trim() ? content.value.trim().split(/\s+/).join('').length : 0)
const charCount = computed(() => content.value.length)
const activeModelLabel = computed(() => aiModels.value.find((item) => item.id === selectedModel.value)?.label || selectedModel.value)
const filteredModels = computed(() => {
  const keyword = aiOptionFilter.value.trim().toLowerCase()
  if (!keyword) return aiModels.value
  return aiModels.value.filter((item) => `${item.label} ${item.id} ${item.description}`.toLowerCase().includes(keyword))
})
const filteredSkills = computed(() => {
  const keyword = aiOptionFilter.value.trim().toLowerCase()
  if (!keyword) return skillPresets
  return skillPresets.filter((item) => `${item.label} ${item.prompt}`.toLowerCase().includes(keyword))
})
const routeBadgeText = computed(() => {
  if (ghostRoute.value) return `${ghostRoute.value.providerId} · ${ghostRoute.value.model}`
  if (lastAiRoute.value) return `${lastAiRoute.value.providerId} · ${lastAiRoute.value.model}`
  return '未触发'
})

function getSnippet(source: string, max = 140) {
  if (!source.trim()) return '空白笔记'
  return source.replace(/\s+/g, ' ').slice(0, max)
}

async function loadFolders() {
  try {
    folders.value = await NoteApi.listFolders()
  } catch {
    folders.value = []
  }
}

async function loadModels() {
  try {
    const response = await AiApi.models()
    aiModels.value = response.items.filter((item) => item.enabled)
    if (aiModels.value[0] && !aiModels.value.some((item) => item.id === selectedModel.value)) {
      selectedModel.value = aiModels.value[0].id
    }
  } catch {
    aiModels.value = [{
      id: 'deepseek-chat',
      label: 'DeepSeek Chat',
      provider: 'deepseek',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'ghost', 'inline', 'router'],
      description: '默认联调模型'
    }]
  }
}

async function loadNotes() {
  try {
    notes.value = await NoteApi.list()
  } catch {
    notes.value = [{
      id: 'demo',
      title: 'GQA 深度解析',
      owner: 'me',
      tags: ['attention', 'inference'],
      isPublic: false,
      pinned: true,
      contentMarkdown: '# GQA 深度解析\n\n在长上下文推理场景中，**Grouped Query Attention** 通过共享 KV 头显著降低显存占用。\n\n## 为什么它重要\n\n- 减少 KV Cache 大小\n- 提升吞吐\n- 更适合大批量推理\n\n> 接下来需要把它与 MHA、MQA 的差异进一步整理清楚。',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    }]
  }

  const wanted = (route.query.noteId as string | undefined) || (route.params.id as string | undefined)
  const target = (wanted && notes.value.find((item) => item.id === wanted)) || notes.value[0] || null
  if (target) {
    await openNote(target)
  }
}

async function openNote(note: Note) {
  active.value = note
  selectedFolderId.value = note.folderId || ''
  title.value = note.title
  content.value = note.contentMarkdown
  ghost.value = ''
  ghostRoute.value = null
  inlinePopupVisible.value = false
  aiMessages.value = []
  aiInput.value = ''
  router.replace({ name: 'notes', params: { id: note.id }, query: { noteId: note.id } })

  try {
    const recommendation = await AiApi.recommendRoute(`${note.title}\n${getSnippet(note.contentMarkdown, 240)}`, 'chat')
    lastAiRoute.value = recommendation.route
    if (!selectedModel.value || selectedModel.value === 'deepseek-v3') {
      selectedModel.value = recommendation.route.model
    }
  } catch {
    lastAiRoute.value = null
  }
}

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
    ui.toast('当前处于本地草稿模式', 'warning')
  }
}

async function createFolder(parentId?: string | null, preferredName?: string | null) {
  const name = preferredName?.trim()
  if (!name) return
  const siblingCount = folders.value.filter((item) => (item.parentId || null) === (parentId ?? null)).length
  try {
    const folder = await NoteApi.createFolder({ name, parentId: parentId ?? null, orderIndex: siblingCount })
    folders.value.push(folder)
    selectedFolderId.value = folder.id
    ui.toast('目录已创建', 'success')
  } catch {
    ui.toast('目录创建失败，请稍后重试', 'error')
  }
}

function beginTreeCreate(kind: 'folder' | 'note', parentId: string | null = null) {
  closeTreeMenu()
  pendingTreeCreate.value = {
    kind,
    parentId,
    value: kind === 'note' ? '新笔记' : '新文件夹'
  }
}

function updateTreeCreateValue(value: string) {
  if (!pendingTreeCreate.value) return
  pendingTreeCreate.value = { ...pendingTreeCreate.value, value }
}

function cancelTreeCreate() {
  pendingTreeCreate.value = null
}

async function confirmTreeCreate(payload: { kind: 'folder' | 'note'; parentId: string | null }) {
  const draft = pendingTreeCreate.value
  if (!draft) return
  pendingTreeCreate.value = null
  const value = draft.value.trim() || (payload.kind === 'note' ? '新笔记' : '新文件夹')
  if (payload.kind === 'note') {
    await createNote(value, payload.parentId)
    return
  }
  await createFolder(payload.parentId, value)
}

async function updateActiveFolder() {
  if (!active.value) return
  try {
    const updated = await NoteApi.update(active.value.id, { folderId: selectedFolderId.value || null })
    active.value = updated
    const index = notes.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) notes.value[index] = updated
    ui.toast('已更新归档目录', 'success', 1600)
  } catch {
    ui.toast('目录更新失败', 'error')
  }
}

async function renameFolder(folder: NoteFolder) {
  const name = window.prompt('请输入新的目录名称', folder.name)?.trim()
  if (!name || name === folder.name) return
  try {
    const updated = await NoteApi.updateFolder(folder.id, { name })
    const index = folders.value.findIndex((item) => item.id === folder.id)
    if (index >= 0) folders.value[index] = updated
    if (selectedFolderId.value === folder.id) selectedFolderId.value = updated.id
    ui.toast('目录已重命名', 'success', 1600)
  } catch {
    ui.toast('目录重命名失败', 'error')
  }
}

async function removeFolder(folder: NoteFolder) {
  const hasChildren = folders.value.some((item) => item.parentId === folder.id)
  const hasNotes = notes.value.some((item) => item.folderId === folder.id)
  const confirmed = window.confirm(hasChildren || hasNotes
    ? '该目录下仍有子目录或笔记，删除后相关笔记将回到未归档。确定继续吗？'
    : `确定删除目录“${folder.name}”吗？`)
  if (!confirmed) return
  try {
    await NoteApi.removeFolder(folder.id)
    folders.value = folders.value
      .filter((item) => item.id !== folder.id)
      .map((item) => item.parentId === folder.id ? { ...item, parentId: folder.parentId ?? null } : item)
    notes.value = notes.value.map((item) => item.folderId === folder.id ? { ...item, folderId: null, folder: null } : item)
    if (selectedFolderId.value === folder.id) selectedFolderId.value = folder.parentId || ''
    if (active.value?.folderId === folder.id) active.value = { ...active.value, folderId: null, folder: null }
    ui.toast('目录已删除', 'success', 1600)
  } catch {
    ui.toast('目录删除失败', 'error')
  }
}

function closeTreeMenu() {
  treeMenu.value = { visible: false, x: 0, y: 0, folder: null, note: null }
}

function openFolderMenu(payload: { event: MouseEvent; folder: NoteFolder }) {
  pendingTreeCreate.value = null
  treeMenu.value = {
    visible: true,
    x: Math.min(window.innerWidth - 220, payload.event.clientX),
    y: Math.min(window.innerHeight - 220, payload.event.clientY),
    folder: payload.folder,
    note: null
  }
}

function openNoteMenu(payload: { event: MouseEvent; note: Note }) {
  pendingTreeCreate.value = null
  treeMenu.value = {
    visible: true,
    x: Math.min(window.innerWidth - 220, payload.event.clientX),
    y: Math.min(window.innerHeight - 180, payload.event.clientY),
    folder: null,
    note: payload.note
  }
}

function isFolderDescendant(sourceId: string, candidateParentId?: string | null) {
  let cursor = candidateParentId ? folderMap.value.get(candidateParentId) : undefined
  while (cursor) {
    if (cursor.id === sourceId) return true
    cursor = cursor.parentId ? folderMap.value.get(cursor.parentId) : undefined
  }
  return false
}

function clearTreeDragState() {
  draggingTreeItem.value = null
  dragOverTreeKey.value = null
}

function startTreeDrag(payload: TreeDragPayload) {
  closeTreeMenu()
  pendingTreeCreate.value = null
  draggingTreeItem.value = payload
}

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
  const sourceWithout = sortFoldersByTree(folders.value.filter((item) => (item.parentId ?? null) === sourceParentId && item.id !== folderId))
  const targetWithout = sourceParentId === targetParentId
    ? sourceWithout
    : sortFoldersByTree(folders.value.filter((item) => (item.parentId ?? null) === targetParentId && item.id !== folderId))
  const insertIndex = Math.max(0, Math.min(targetIndex, targetWithout.length))
  const reorderedTarget = [...targetWithout]
  reorderedTarget.splice(insertIndex, 0, { ...moving, parentId: targetParentId })

  const updates = new Map<string, Partial<NoteFolder>>()
  reorderedTarget.forEach((item, index) => {
    updates.set(item.id, { parentId: targetParentId, orderIndex: index })
  })

  if (sourceParentId !== targetParentId) {
    sourceWithout.forEach((item, index) => {
      updates.set(item.id, { parentId: sourceParentId, orderIndex: index })
    })
  }

  folders.value = folders.value.map((item) => updates.has(item.id) ? { ...item, ...updates.get(item.id)! } : item)
}

function applyLocalNoteMove(noteId: string, targetFolderId: string | null, targetIndex: number) {
  const moving = notes.value.find((item) => item.id === noteId)
  if (!moving) return

  const sourceFolderId = moving.folderId ?? null
  const sourceSorted = sortNotesByTree(notes.value.filter((item) => (item.folderId ?? null) === sourceFolderId))
  const sourceIndex = sourceSorted.findIndex((item) => item.id === noteId)
  const sourceWithout = sourceSorted.filter((item) => item.id !== noteId)
  const targetWithout = sourceFolderId === targetFolderId
    ? sourceWithout
    : sortNotesByTree(notes.value.filter((item) => (item.folderId ?? null) === targetFolderId && item.id !== noteId))
  const rawIndex = sourceFolderId === targetFolderId && sourceIndex >= 0 && sourceIndex < targetIndex
    ? targetIndex - 1
    : targetIndex
  const insertIndex = Math.max(0, Math.min(rawIndex, targetWithout.length))
  const targetFolder = targetFolderId ? folderMap.value.get(targetFolderId) ?? null : null
  const reorderedTarget = [...targetWithout]
  reorderedTarget.splice(insertIndex, 0, { ...moving, folderId: targetFolderId, folder: targetFolder })

  const updates = new Map<string, Partial<Note>>()
  reorderedTarget.forEach((item, index) => {
    updates.set(item.id, { folderId: targetFolderId, folder: targetFolder, orderIndex: index })
  })

  if (sourceFolderId !== targetFolderId) {
    const sourceFolder = sourceFolderId ? folderMap.value.get(sourceFolderId) ?? null : null
    sourceWithout.forEach((item, index) => {
      updates.set(item.id, { folderId: sourceFolderId, folder: sourceFolder, orderIndex: index })
    })
  }

  notes.value = notes.value.map((item) => updates.has(item.id) ? { ...item, ...updates.get(item.id)! } : item)
  if (active.value && updates.has(active.value.id)) {
    active.value = { ...active.value, ...updates.get(active.value.id)! }
    selectedFolderId.value = active.value.folderId || ''
  }
}

async function moveFolder(folder: NoteFolder, parentId: string | null, targetIndex?: number) {
  const previousFolders = folders.value.map((item) => ({ ...item }))
  const insertIndex = targetIndex ?? folders.value.filter((item) => (item.parentId ?? null) === parentId && item.id !== folder.id).length
  applyLocalFolderMove(folder.id, parentId, insertIndex)
  try {
    await NoteApi.reorderFolder({ folderId: folder.id, targetParentId: parentId, targetIndex: insertIndex })
    ui.toast(parentId ? '目录已移动到目标目录' : '目录已移回根层级', 'success', 1600)
  } catch {
    folders.value = previousFolders
    ui.toast('目录移动失败', 'error')
  }
}

async function moveNote(note: Note, targetFolderId: string | null, targetIndex: number) {
  const previousNotes = notes.value.map((item) => ({ ...item }))
  const previousActive = active.value ? { ...active.value } : null
  applyLocalNoteMove(note.id, targetFolderId, targetIndex)
  try {
    await NoteApi.reorder({ noteId: note.id, targetFolderId, targetIndex })
    ui.toast(targetFolderId ? '笔记位置已更新' : '笔记已移动到未归档', 'success', 1600)
  } catch {
    notes.value = previousNotes
    active.value = previousActive
    if (previousActive) selectedFolderId.value = previousActive.folderId || ''
    ui.toast('笔记移动失败', 'error')
  }
}

async function handleTreeDrop(payload: TreeDropPayload) {
  const source = draggingTreeItem.value
  clearTreeDragState()
  if (!source) return
  if (payload.targetType !== 'root' && payload.targetId === source.id) return

  if (source.kind === 'folder') {
    const sourceFolder = folderMap.value.get(source.id)
    if (!sourceFolder) return
    if (isFolderDescendant(sourceFolder.id, payload.targetParentId)) {
      ui.toast('不能把目录移动到自身或子目录下', 'warning')
      return
    }
    await moveFolder(sourceFolder, payload.targetParentId, payload.targetIndex)
    return
  }

  const sourceNote = notes.value.find((item) => item.id === source.id)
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
    await moveFolder(sourceFolder, null, rootFolders.value.filter((item) => item.id !== source.id).length)
    return
  }

  const sourceNote = notes.value.find((item) => item.id === source.id)
  if (!sourceNote || !sourceNote.folderId) return
  await moveNote(sourceNote, null, uncategorizedNotes.value.filter((item) => item.id !== source.id).length)
}

async function executeTreeMenuAction(action: TreeMenuAction) {
  const currentFolder = treeMenu.value.folder || null
  const currentNote = treeMenu.value.note || null
  closeTreeMenu()

  if (action === 'new-child-folder' && currentFolder) return beginTreeCreate('folder', currentFolder.id)
  if (action === 'new-child-note' && currentFolder) return beginTreeCreate('note', currentFolder.id)
  if (action === 'rename-folder' && currentFolder) return renameFolder(currentFolder)
  if (action === 'delete-folder' && currentFolder) return removeFolder(currentFolder)
  if (action === 'move-folder-root' && currentFolder) return moveFolder(currentFolder, null, rootFolders.value.filter((item) => item.id !== currentFolder.id).length)
  if (action === 'open-note' && currentNote) return openNote(currentNote)
  if (action === 'delete-note' && currentNote) return deleteNote(currentNote)
}

function pickAttachment() {
  filePicker.value?.click()
}

async function handleAttachmentSelect(event: Event) {
  if (!active.value) return
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const upload = await NoteApi.uploadAttachmentFile(file)
    const attachment = await NoteApi.addAttachment(active.value.id, { uploadId: upload.id, kind: 'reference', orderIndex: active.value.attachments?.length || 0 })
    const current = active.value.attachments || []
    active.value.attachments = [...current, attachment]
    const index = notes.value.findIndex((item) => item.id === active.value?.id)
    if (index >= 0) {
      notes.value[index] = { ...notes.value[index], attachments: active.value.attachments }
    }
    ui.toast('附件已上传并绑定', 'success')
  } catch {
    ui.toast('附件上传失败，请检查登录状态或稍后重试', 'error')
  } finally {
    input.value = ''
  }
}

async function removeAttachment(attachment: NoteAttachment) {
  if (!active.value) return
  try {
    await NoteApi.removeAttachment(active.value.id, attachment.id)
    active.value.attachments = (active.value.attachments || []).filter((item) => item.id !== attachment.id)
    const index = notes.value.findIndex((item) => item.id === active.value?.id)
    if (index >= 0) {
      notes.value[index] = { ...notes.value[index], attachments: active.value.attachments }
    }
    ui.toast('附件已移除', 'success', 1600)
  } catch {
    ui.toast('附件移除失败', 'error')
  }
}

async function publishActiveNote() {
  if (!active.value) return
  publishing.value = true
  try {
    const result = await NoteApi.publish(active.value.id, {
      title: title.value,
      excerpt: content.value.replace(/[#*_`>\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180),
      tags: active.value.tags || [],
      visibility: 'public',
      type: 'article'
    })
    if (active.value) {
      active.value.isPublic = true
      active.value.publishLinks = active.value.publishLinks || []
      const existingIndex = active.value.publishLinks.findIndex((item) => item.id === result.publishLink.id)
      if (existingIndex >= 0) active.value.publishLinks[existingIndex] = result.publishLink as any
      else active.value.publishLinks.unshift(result.publishLink as any)
    }
    const index = notes.value.findIndex((item) => item.id === active.value?.id)
    if (index >= 0 && active.value) notes.value[index] = { ...notes.value[index], isPublic: true, publishLinks: active.value.publishLinks }
    ui.toast('笔记已发布到内容流', 'success')
  } catch {
    ui.toast('发布失败，请稍后重试', 'error')
  } finally {
    publishing.value = false
  }
}

async function deleteNote(note: Note) {
  try {
    await NoteApi.remove(note.id)
  } catch {
    // local fallback
  }

  notes.value = notes.value.filter((item) => item.id !== note.id)
  if (active.value?.id === note.id) {
    const next = notes.value[0] || null
    if (next) await openNote(next)
    else {
      active.value = null
      title.value = ''
      content.value = ''
      router.replace({ name: 'notes' })
    }
  }
}

async function autoSave() {
  if (!active.value) return
  saving.value = true
  try {
    const updated = await NoteApi.update(active.value.id, {
      title: title.value,
      contentMarkdown: content.value
    })
    active.value = updated
    const index = notes.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) notes.value[index] = updated
  } catch {
    if (active.value) {
      active.value.title = title.value
      active.value.contentMarkdown = content.value
      active.value.updatedAt = new Date().toISOString()
    }
  } finally {
    saving.value = false
  }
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
  const found = notes.value.find((item) => item.id === wanted)
  if (found) await openNote(found)
})

function scheduleGhost() {
  if (ghostTimer) clearTimeout(ghostTimer)
  ghost.value = ''
  ghostRoute.value = null
  ghostTimer = setTimeout(runGhost, 1200)
}

async function runGhost() {
  if (!editor.value || !content.value.trim()) return
  const textarea = editor.value
  const selectionEnd = textarea.selectionEnd || 0
  const prefix = content.value.slice(Math.max(0, selectionEnd - 160), selectionEnd)
  const suffix = content.value.slice(selectionEnd, selectionEnd + 120)

  try {
    const result = await AiApi.completeGhost(prefix, suffix, active.value?.title)
    ghost.value = result.text
    ghostRoute.value = result.route
    lastAiRoute.value = result.route
    return
  } catch {
    // backend fallback
  }

  try {
    const local = await generateGhost({ prefix })
    ghost.value = local
    ghostRoute.value = {
      providerId: 'mock',
      model: webgpuReady.value ? 'webgpu-local' : 'cpu-local',
      label: webgpuReady.value ? 'WebGPU Local' : 'CPU Local',
      scene: 'ghost',
      complexity: 'simple',
      source: 'fallback',
      reason: '远端不可用时回退到本地预测。'
    }
  } catch {
    ghost.value = ''
    ghostRoute.value = null
  }
}

function acceptGhost() {
  if (!ghost.value || !editor.value) return
  const textarea = editor.value
  const cursor = textarea.selectionEnd || 0
  content.value = `${content.value.slice(0, cursor)}${ghost.value}${content.value.slice(cursor)}`
  nextTick(() => {
    textarea.focus()
    textarea.selectionStart = cursor + ghost.value.length
    textarea.selectionEnd = cursor + ghost.value.length
    ghost.value = ''
  })
}

function insertMarkdown(syntax: string, wrap = false) {
  const textarea = editor.value
  if (!textarea) return
  const start = textarea.selectionStart || 0
  const end = textarea.selectionEnd || 0
  const selected = content.value.slice(start, end)
  let replacement: string
  if (wrap && selected) {
    replacement = `${syntax}${selected}${syntax}`
  } else if (syntax === '```\n') {
    replacement = selected ? `\`\`\`\n${selected}\n\`\`\`` : '```\n\n```'
  } else if (syntax === '> ') {
    replacement = selected ? selected.split('\n').map(l => `> ${l}`).join('\n') : '> '
  } else if (syntax === '- ') {
    replacement = selected ? selected.split('\n').map(l => `- ${l}`).join('\n') : '- '
  } else if (syntax === '---\n') {
    replacement = '\n---\n'
  } else if (syntax === '[]()') {
    replacement = selected ? `[${selected}](url)` : '[链接文本](url)'
  } else if (syntax === '![]()') {
    replacement = '![alt](url)'
  } else {
    replacement = `${syntax}${selected}`
  }
  content.value = `${content.value.slice(0, start)}${replacement}${content.value.slice(end)}`
  nextTick(() => {
    textarea.focus()
    const newPos = start + replacement.length
    textarea.setSelectionRange(newPos, newPos)
  })
}

function onEditorKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab' && ghost.value) {
    event.preventDefault()
    acceptGhost()
    return
  }
  if (event.key === 'Escape') {
    ghost.value = ''
    closeInlinePopup()
    return
  }
  if (event.altKey && (event.key === 'i' || event.key === 'I')) {
    event.preventDefault()
    openInlinePopup()
  }
}

function appendAiMessage(role: 'user' | 'bot', text: string, routeMeta?: AiRouteResolution | null) {
  aiMessages.value.push({
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    text,
    route: routeMeta || null
  })
  nextTick(() => {
    if (aiMessagesWrap.value) aiMessagesWrap.value.scrollTop = aiMessagesWrap.value.scrollHeight
  })
}

function buildAiContext(scene: AiScene): AiMessage[] {
  const base: AiMessage[] = []
  if (referCurrentFile.value && active.value) {
    base.push({
      role: 'system',
      content: `当前笔记标题：${title.value || active.value.title}\n当前场景：${scene}\n请保持回答风格与产品原型一致，优先给出可直接执行的内容。`
    })
    base.push({
      role: 'system',
      content: `当前笔记内容摘要：${getSnippet(content.value, 1800)}`
    })
  }
  return base
}

async function sendAiMessage() {
  const prompt = aiInput.value.trim()
  if (!prompt || aiLoading.value) return

  appendAiMessage('user', prompt)
  aiInput.value = ''
  aiLoading.value = true

  const messages: AiMessage[] = [
    ...buildAiContext('chat'),
    { role: 'user', content: prompt }
  ]

  try {
    const response = await AiApi.chat(messages, selectedModel.value, 'chat')
    appendAiMessage('bot', response.text, response.route)
    lastAiRoute.value = response.route
  } catch {
    appendAiMessage('bot', '当前远端模型暂不可用，我建议先继续完成结构化整理，我随后会自动回退到本地或备用模型。')
  } finally {
    aiLoading.value = false
  }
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

function chooseModel(modelId: string) {
  selectedModel.value = modelId
  aiOptionSection.value = null
}

function toggleRefCurrent() {
  referCurrentFile.value = !referCurrentFile.value
}

function closeInlinePopup() {
  inlinePopupVisible.value = false
  inlinePrompt.value = ''
  inlineSelection.value = ''
  inlineResult.value = ''
}

function openInlinePopup() {
  const textarea = editor.value
  if (!textarea) return

  const start = textarea.selectionStart || 0
  const end = textarea.selectionEnd || 0
  const selected = content.value.slice(start, end).trim()
  inlineSelection.value = selected || getSnippet(content.value.slice(Math.max(0, end - 180), end), 180)

  const rect = textarea.getBoundingClientRect()
  inlineStyle.value = {
    top: `${Math.min(window.innerHeight - 260, rect.top + 120)}px`,
    left: `${Math.min(window.innerWidth - 640, rect.left + 80)}px`
  }
  inlinePopupVisible.value = true
  nextTick(() => {
    const input = document.getElementById('inline-ai-input') as HTMLInputElement | null
    input?.focus()
  })
}

async function submitInlineAi() {
  if (!inlinePrompt.value.trim() || inlineBusy.value) return
  inlineBusy.value = true
  inlineResult.value = ''

  try {
    const response = await AiApi.chat([
      ...buildAiContext('inline'),
      { role: 'user', content: `选中文本：${inlineSelection.value || '（无）'}\n需求：${inlinePrompt.value}` }
    ], selectedModel.value, 'inline')
    inlineResult.value = response.text
    lastAiRoute.value = response.route
  } catch {
    inlineResult.value = '当前无法完成内联处理，我建议先保留选中文本，稍后使用右侧 AI 助手继续处理。'
  } finally {
    inlineBusy.value = false
  }
}

function insertInlineResult() {
  if (!editor.value || !inlineResult.value) return
  const textarea = editor.value
  const end = textarea.selectionEnd || 0
  const insert = `\n${inlineResult.value}\n`
  content.value = `${content.value.slice(0, end)}${insert}${content.value.slice(end)}`
  closeInlinePopup()
  nextTick(() => textarea.focus())
}

async function testGpu() {
  webgpuStatus.value = await gpuSanityCheck()
  const status = await detectWebGPU()
  webgpuReady.value = status.supported
  ui.toast(webgpuStatus.value, status.supported ? 'success' : 'warning', 2800)
}

function toggleLeftSidebar() {
  leftCollapsed.value = !leftCollapsed.value
}

function toggleRightPanel() {
  rightCollapsed.value = !rightCollapsed.value
}

function startResize(side: 'left' | 'right', event: MouseEvent) {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = side === 'left' ? leftWidth.value : rightWidth.value

  const onMove = (moveEvent: MouseEvent) => {
    const delta = moveEvent.clientX - startX
    if (side === 'left') {
      leftWidth.value = Math.min(340, Math.max(180, startWidth + delta))
      leftCollapsed.value = false
    } else {
      rightWidth.value = Math.min(480, Math.max(240, startWidth - delta))
      rightCollapsed.value = false
    }
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    cleanupResize = null
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  cleanupResize = onUp
}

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
      if (document.activeElement === editor.value) {
        event.preventDefault()
        openInlinePopup()
      }
    }
  }
  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}

let unbindGlobalHotkeys: (() => void) | null = null

onMounted(async () => {
  await Promise.all([loadNotes(), loadModels(), loadFolders()])
  const gpu = await detectWebGPU()
  webgpuReady.value = gpu.supported
  webgpuStatus.value = gpu.supported ? `WebGPU: ${gpu.adapterName}` : 'WebGPU 不可用（已使用 CPU 模式）'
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
        <div class="nfs-title">文件</div>
        <div class="nfs-acts">
          <button class="nfs-btn" title="新建目录" @click="beginTreeCreate('folder')">📁</button>
          <button class="nfs-btn" title="新建笔记" @click="beginTreeCreate('note')">📄</button>
          <button class="nfs-btn" title="折叠目录" @click="toggleLeftSidebar">‹</button>
        </div>
      </div>

      <div
        class="nfs-body"
        :style="dragOverTreeKey === 'root' ? { background: 'rgba(212,132,74,.06)' } : undefined"
        @dragover.prevent="draggingTreeItem ? handleTreeDragOver({ targetType: 'root', targetParentId: null, targetIndex: 0 }) : null"
        @drop.prevent="handleRootTreeDrop"
      >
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
          @rename-folder="renameFolder"
          @create-child="beginTreeCreate('folder', $event.id)"
          @remove-folder="removeFolder"
          @delete-note="deleteNote"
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

        <div v-if="uncategorizedNotes.length" class="nf-folder on">
          <span class="nf-arrow open">›</span>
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
          <span>📄</span>
          <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">{{ note.title || '未命名笔记' }}</span>
          <button class="mc" style="font-size:12px; color:inherit" @click.stop="deleteNote(note)">×</button>
        </div>

        <template v-if="!folders.length">
          <template v-for="group in groupedNotes" :key="group.key">
            <div class="nf-folder on">
              <span class="nf-arrow open">›</span>
              <span>{{ group.label }}</span>
            </div>
            <div
              v-for="note in group.items"
              :key="note.id"
              class="nf-file"
              :class="{ on: active?.id === note.id }"
              @click="openNote(note)"
              @contextmenu.prevent="openNoteMenu({ event: $event, note })"
            >
              <span>📄</span>
              <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">{{ note.title || '未命名笔记' }}</span>
              <button class="mc" style="font-size:12px; color:inherit" @click.stop="deleteNote(note)">×</button>
            </div>
          </template>
        </template>

        <div v-if="!notes.length" style="padding:18px 14px; font-size:11px; color:var(--tx3)">
          还没有笔记，点击右上角创建第一篇。
        </div>
      </div>

      <div
        v-if="treeMenu.visible"
        class="ecb"
        style="position:absolute; z-index:18; min-width:172px; padding:6px; border-radius:12px"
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

    <div class="notes-body">
      <div class="notes-row">
        <section class="ecent">
          <div class="ework">
            <!-- TOC 目录面板 -->
            <div class="ntoc" :class="{ show: showToc && tocItems.length > 0 }">
              <div class="ntoc-head">
                <span>目录</span>
                <button style="margin-left:auto; background:none; border:none; color:var(--tx3); cursor:pointer; font-size:10px" @click="showToc = false">✕</button>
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
            <div class="escr">
              <div class="ein">
                <div style="display:flex; align-items:center; gap:10px; margin-bottom:14px">
                  <input
                    v-model="title"
                    class="eh1"
                    style="margin:0; flex:1; background:transparent; border:none; padding:0"
                    placeholder="无标题笔记"
                  />
                  <select v-model="selectedFolderId" class="nselect" style="min-width:132px" @change="updateActiveFolder">
                    <option value="">未归档</option>
                    <option v-for="folder in folders" :key="folder.id" :value="folder.id">{{ folderOptionLabel(folder) }}</option>
                  </select>
                  <button class="btn btn-g btn-xs" @click="showPreview = !showPreview">{{ showPreview ? '隐藏预览' : '显示预览' }}</button>
                  <button class="btn btn-p btn-xs" :disabled="publishing" @click="publishActiveNote">{{ publishing ? '发布中…' : '发布到广场' }}</button>
                </div>

                <div class="ghint" style="margin-top:0">
                  <span>✦</span>
                  <span>停顿约 1 秒会触发幽灵续写，按 <span class="kbd">Tab</span> 接受，按 <span class="kbd">Alt</span><span class="kbd">I</span> 打开内联 AI。</span>
                </div>

                <div class="hrow">
                  <div class="eh2">正文</div>
                  <div class="hctrl" style="opacity:1">
                    <span class="hcl">{{ saving ? '保存中…' : '已保存' }}</span>
                    <button class="hcb" :title="webgpuStatus" @click="testGpu">{{ webgpuReady ? '⚡' : '💻' }}</button>
                  </div>
                </div>

                <!-- Markdown 工具栏 -->
                <div class="md-toolbar">
                  <button class="md-tb-btn" title="加粗 (Ctrl+B)" @click="insertMarkdown('**', true)"><b>B</b></button>
                  <button class="md-tb-btn" title="斜体 (Ctrl+I)" @click="insertMarkdown('*', true)"><i>I</i></button>
                  <button class="md-tb-btn" title="删除线" @click="insertMarkdown('~~', true)"><s>S</s></button>
                  <span class="md-tb-sep"></span>
                  <button class="md-tb-btn" title="一级标题" @click="insertMarkdown('# ')">H1</button>
                  <button class="md-tb-btn" title="二级标题" @click="insertMarkdown('## ')">H2</button>
                  <button class="md-tb-btn" title="三级标题" @click="insertMarkdown('### ')">H3</button>
                  <span class="md-tb-sep"></span>
                  <button class="md-tb-btn" title="代码块" @click="insertMarkdown('```\n')">{ }</button>
                  <button class="md-tb-btn" title="行内代码" @click="insertMarkdown('`', true)">`</button>
                  <button class="md-tb-btn" title="引用" @click="insertMarkdown('> ')">“</button>
                  <button class="md-tb-btn" title="无序列表" @click="insertMarkdown('- ')">-</button>
                  <span class="md-tb-sep"></span>
                  <button class="md-tb-btn" title="链接" @click="insertMarkdown('[]()') ">🔗</button>
                  <button class="md-tb-btn" title="图片" @click="insertMarkdown('![]()') ">🖼</button>
                  <button class="md-tb-btn" title="分割线" @click="insertMarkdown('---\n')">---</button>
                  <span class="md-tb-sep"></span>
                  <button class="md-tb-btn" :class="{ on: showToc }" title="切换目录" @click="showToc = !showToc">📚</button>
                </div>

                <textarea
                  ref="editor"
                  v-model="content"
                  class="epara"
                  style="width:100%; min-height:420px; background:transparent; border:none; outline:none; resize:vertical; margin-bottom:0; font-family:var(--fn)"
                  placeholder="开始你的创作，输入时会自动保存并尝试触发 AI 续写。"
                  @keydown="onEditorKeydown"
                ></textarea>

                <div v-if="ghost" class="ghint">
                  <span>AI 续写</span>
                  <span class="ghost" style="color:var(--al)">{{ ghost }}</span>
                  <span style="margin-left:auto; white-space:nowrap">{{ routeBadgeText }}</span>
                </div>

                <div v-if="showPreview" class="ecb" style="margin-top:16px; padding:0; overflow:hidden">
                  <div class="ecdl" style="padding:14px 16px 0">Preview</div>
                  <div class="md-body" style="padding:6px 16px 18px" v-html="previewHtml"></div>
                </div>

                <div class="ecb" style="margin-top:16px">
                  <div class="hrow" style="margin-bottom:10px">
                    <div class="eh2">附件</div>
                    <div class="hctrl" style="opacity:1">
                      <input ref="filePicker" type="file" style="display:none" @change="handleAttachmentSelect" />
                      <button class="btn btn-g btn-xs" @click="pickAttachment">上传附件</button>
                    </div>
                  </div>
                  <div v-if="active?.attachments?.length" style="display:flex; flex-direction:column; gap:8px">
                    <div v-for="attachment in active.attachments" :key="attachment.id" class="nf-file" style="border-radius:12px">
                      <span>📎</span>
                      <a :href="attachment.upload?.url" target="_blank" rel="noreferrer" style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:inherit; text-decoration:none">
                        {{ attachment.upload?.key || attachment.upload?.url || attachment.uploadId }}
                      </a>
                      <span style="font-size:10px; opacity:.65">{{ attachment.kind }}</span>
                      <button class="mc" style="font-size:12px; color:inherit" @click="removeAttachment(attachment)">×</button>
                    </div>
                  </div>
                  <div v-else class="ghint" style="margin-top:0">
                    <span>✦</span>
                    <span>当前还没有附件，你可以把资料、截图或参考文件直接绑定到这篇笔记。</span>
                  </div>
                </div>

                <div v-if="active?.publishLinks?.length" class="ecb" style="margin-top:16px">
                  <div class="hrow" style="margin-bottom:10px">
                    <div class="eh2">发布映射</div>
                    <div class="hctrl" style="opacity:1">已同步到内容流</div>
                  </div>
                  <div v-for="link in active.publishLinks" :key="link.id" class="nf-file" style="border-radius:12px">
                    <span>📰</span>
                    <RouterLink :to="`/post/${link.postId}`" style="flex:1; color:inherit; text-decoration:none">{{ link.post?.title || active.title }}</RouterLink>
                    <span style="font-size:10px; opacity:.65">{{ link.channel }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="nai-expand-strip" title="展开 AI 助手" @click="toggleRightPanel"></div>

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
              <button class="nai-btn" title="历史对话">🕰</button>
              <button class="nai-btn" title="新建对话" @click="aiMessages = []">＋</button>
              <button class="nai-btn" title="折叠" @click="toggleRightPanel">›</button>
            </div>
          </div>

          <div v-if="!aiMessages.length" class="nai-empty">
            <div class="nai-robot">🤖</div>
            <div class="nai-hint">
              你可以直接围绕当前笔记提问，也可以用 <span class="kbd">Alt</span><span class="kbd">I</span> 发起局部处理。
            </div>
          </div>

          <div v-else ref="aiMessagesWrap" class="nai-msgs">
            <div
              v-for="message in aiMessages"
              :key="message.id"
              class="nai-msg"
              :class="message.role === 'user' ? 'user' : 'bot'"
            >
              <div>{{ message.text }}</div>
              <div v-if="message.route" style="margin-top:6px; font-size:10px; opacity:.7">
                {{ message.route.providerId }} · {{ message.route.model }} · {{ message.route.scene }}
              </div>
            </div>
          </div>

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
                  <span class="nai-opt-item-right">{{ model.provider }}</span>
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
                  <span>⚡ {{ skill.label }}</span>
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
                <button class="nai-cb-btn" title="上下文" @click.stop="toggleOption('context')">+</button>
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

      <div class="ebar">
        <span>字数: {{ wordCount.toLocaleString() }}</span>
        <span class="ebar-sep">|</span>
        <span>MD</span>
        <span class="ebar-sep">|</span>
        <span>{{ webgpuReady ? '⚡' : '💻' }} {{ activeModelLabel }}</span>
        <span class="ebar-sep">|</span>
        <span style="opacity:.7">Alt+I 唤出 AI</span>
        <span style="margin-left:auto; opacity:.65">{{ saving ? '保存中…' : '✓ 已保存' }}</span>
      </div>
    </div>

    <div
      class="inline-ai-popup"
      :class="{ show: inlinePopupVisible }"
      :style="inlineStyle"
      @click.stop
    >
      <div class="iap-bar" style="border-bottom:1px solid var(--bd); padding-bottom:8px; margin-bottom:8px">
        <span style="color:var(--al); font-size:12px">✦</span>
        <input id="inline-ai-input" v-model="inlinePrompt" class="iap-inp" placeholder="输入指令，如：润色 / 翻译 / 续写 / 解释…" @keydown.enter.prevent="submitInlineAi" @keydown.esc="closeInlinePopup" />
        <span class="iap-tok">{{ inlineBusy ? '…' : activeModelLabel }}</span>
        <button class="btn btn-p btn-xs" :disabled="inlineBusy" @click="submitInlineAi">↑</button>
      </div>
      <template v-if="inlineResult">
        <div class="iap-result" style="max-height:200px; overflow-y:auto">
          <div class="epara" style="font-size:12px; line-height:1.6; white-space:pre-wrap">{{ inlineResult }}</div>
        </div>
        <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:8px">
          <button class="btn btn-g btn-xs" @click="closeInlinePopup">取消</button>
          <button class="btn btn-p btn-xs" @click="insertInlineResult">插入结果</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* Markdown 工具栏 */
.md-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--bd);
  border-radius: 8px;
  margin-bottom: 10px;
  background: rgba(255,255,255,.02);
  flex-wrap: wrap;
}
.md-tb-btn {
  background: none;
  border: none;
  color: var(--tx2);
  font-size: 12px;
  padding: 4px 7px;
  border-radius: 4px;
  cursor: pointer;
  line-height: 1;
  transition: background .15s, color .15s;
}
.md-tb-btn:hover {
  background: rgba(212,132,74,.12);
  color: var(--al);
}
.md-tb-btn.on {
  background: rgba(212,132,74,.18);
  color: var(--al);
}
.md-tb-sep {
  width: 1px;
  height: 16px;
  background: var(--bd);
  margin: 0 4px;
}

/* TOC 目录面板 scoped 补充 */
.ntoc-head {
  display: flex;
  align-items: center;
  padding: 8px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--tx2);
  border-bottom: 1px solid var(--bd);
}
.ntoc-body {
  padding: 6px 0;
  overflow-y: auto;
  flex: 1;
}
.ntoc-item {
  padding: 4px 12px;
  font-size: 11px;
  color: var(--tx3);
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color .15s, background .15s;
}
.ntoc-item:hover {
  color: var(--tx1);
  background: rgba(212,132,74,.06);
}
.ntoc-item.on {
  color: var(--al);
  border-left: 2px solid var(--al);
}
.ntoc-item.h2 {
  padding-left: 22px;
}
.ntoc-item.h3 {
  padding-left: 34px;
}

/* 底部状态栏 ebar 补充 */
.ebar-sep {
  opacity: .3;
  margin: 0 2px;
}
</style>
