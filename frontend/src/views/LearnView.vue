<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { AiApi, LearnApi, getApiBase } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import type { LearnNode as ApiLearnNode, LearnPlanDraft, LearnTrack as ApiLearnTrack } from '@/types'
import MarkdownText from '@/components/MarkdownText.vue'
import MermaidBlock from '@/components/MermaidBlock.vue'
import CodeEnvIde from '@/components/CodeEnvIde.vue'
import CapybaraAssistant from '@/components/CapybaraAssistant.vue'

const ui = useUiStore()
const auth = useAuthStore()
const router = useRouter()

// ── 右侧 IDE 编程环境（按需打开 + 按需加载 Monaco） ──
const codeIdeOpen = ref(false)
const codeIdeInitialFiles = ref<Array<{ filename: string; content: string }> | undefined>(undefined)
const codeIdeInitialLanguage = ref<string | undefined>(undefined)
const codeIdeRef = ref<InstanceType<typeof CodeEnvIde> | null>(null)
const capybaraRef = ref<InstanceType<typeof CapybaraAssistant> | null>(null)

function openCodeIde() { codeIdeOpen.value = true }
function closeCodeIde() { codeIdeOpen.value = false }

// 节点上下文摘要：交给水豚 + IDE 当输入
const currentNodeContextSummary = computed(() => {
  const node = currentStudyNode.value
  if (!node) return ''
  const doc = aiNodeDoc.value
  const parts: string[] = [node.title]
  if (doc?.subtitle) parts.push(doc.subtitle)
  if (doc?.overview) parts.push(doc.overview.slice(0, 600))
  if (doc?.sections?.length) {
    parts.push(doc.sections.slice(0, 3).map((s) => `${s.heading}：${(s.content || '').slice(0, 200)}`).join('\n'))
  }
  return parts.filter(Boolean).join('\n\n')
})

function openQuizCodeInIde(qid: string) {
  const quiz = currentQuiz.value
  const q = quiz?.questions.find((x) => x.id === qid)
  if (!q || q.type !== 'code') return
  const code = quiz!.answers[qid]?.code ?? q.starterCode ?? ''
  const ext = q.language === 'python' ? 'py' : 'js'
  const files = [{ filename: `quiz.${ext}`, content: code }]
  codeIdeInitialFiles.value = files
  codeIdeInitialLanguage.value = q.language
  codeIdeOpen.value = true
  nextTick(() => {
    if (codeIdeRef.value && (codeIdeRef.value as any).loadFiles) {
      (codeIdeRef.value as any).loadFiles(files, q.language)
    }
  })
  ui.toast('已把测验代码放入右侧编辑器', 'success')
}

function onCapybaraGenerateCode(payload: { language: string; files: Array<{ filename: string; content: string }> }) {
  codeIdeInitialFiles.value = payload.files
  codeIdeInitialLanguage.value = payload.language
  codeIdeOpen.value = true
  nextTick(() => {
    if (codeIdeRef.value && (codeIdeRef.value as any).loadFiles) {
      (codeIdeRef.value as any).loadFiles(payload.files, payload.language)
    }
  })
  ui.toast('已为本节生成代码并装入编辑器', 'success')
}

type ViewMode = 'chat' | 'tree' | 'study'
type DisplayNodeType = 'main' | 'branch'
type DisplayNodeStatus = 'done' | 'active' | 'next' | 'locked' | 'branch'
type BranchSide = 'left' | 'right'

type StudyResource = {
  kind: 'video' | 'post'
  title: string
  author: string
  meta: string
  description: string
  tag: string
  coverLabel?: string
  coverTone?: 'video-alt-1' | 'video-alt-2' | 'video-alt-3' | 'video-alt-4'
  // 推荐功能填入：用于跳转到对应资源详情
  id?: string
  routeTo?: string
}

type StudySection = {
  heading: string
  content: string
  keyPoints: string[]
}

type StudyDoc = {
  subtitle: string
  overview: string
  sections: StudySection[]
  summary: string
  nextSteps: string[]
  commonMistakes: string[]
  deepDiveQuestions: string[]
  // deepDive 问题逐题的 AI 答案缓存（M3 接入，M2 预留字段）
  deepDiveAnswers?: Record<string, string>
  // Widget 描述（AI 在生成节点内容时输出，用于后续按需渲染）
  widgetType?: 'simulation' | 'diagram' | 'code' | 'mindmap' | 'none' | string
  widgetOutline?: Record<string, any>
  // legacy fields for backward compatibility
  paragraphs: string[]
  bullets: string[]
  steps: string[]
  note: string
  videos: StudyResource[]
  posts: StudyResource[]
  assistantHints: string[]
}

type DisplayNode = {
  id: string
  trackId: string
  title: string
  description?: string
  level: number
  kind: ApiLearnNode['kind']
  parentId?: string
  done?: boolean
  type: DisplayNodeType
  status: DisplayNodeStatus
  side?: BranchSide
  x: number
  y: number
}

type PathCard = {
  id: string
  title: string
  subtitle: string
  progress: number
  active: boolean
  isDraft?: boolean
}

const DRAFT_PATH_CARD_ID = '__plan_draft__'

type AiBubble = {
  role: 'assistant' | 'user'
  content: string
}

const viewMode = ref<ViewMode>('tree')
const sidebarCollapsed = ref(false)

// 侧栏宽度持久化 + 拖动调整
const SIDEBAR_DEFAULT_WIDTH = 224
const SIDEBAR_MIN_WIDTH = 200
const SIDEBAR_MAX_WIDTH = 1100
const SIDEBAR_WIDTH_KEY = 'kapibala.learn.sidebarWidth'
const sidebarWidth = ref<number>((() => {
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_KEY)
    if (raw) {
      const n = Number(raw)
      if (Number.isFinite(n)) return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, n))
    }
  } catch { /* noop */ }
  return SIDEBAR_DEFAULT_WIDTH
})())
watch(sidebarWidth, (v) => {
  try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(v))) } catch { /* noop */ }
})
// 列数：根据当前侧栏宽度推断（240/480/720/960 阶梯）
const sidebarColumns = computed<number>(() => {
  const w = sidebarWidth.value
  if (w >= 960) return 4
  if (w >= 720) return 3
  if (w >= 480) return 2
  return 1
})

// 侧栏拖拽调整尺寸
const isResizingSidebar = ref(false)
const resizeStart = { x: 0, w: 0 }
function startSidebarResize(event: MouseEvent) {
  if (sidebarCollapsed.value) return
  event.preventDefault()
  isResizingSidebar.value = true
  resizeStart.x = event.clientX
  resizeStart.w = sidebarWidth.value
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}
function onSidebarResizing(event: MouseEvent) {
  if (!isResizingSidebar.value) return
  const dx = event.clientX - resizeStart.x
  const next = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, resizeStart.w + dx))
  sidebarWidth.value = next
}
function stopSidebarResize() {
  if (!isResizingSidebar.value) return
  isResizingSidebar.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

// 多选模式
const pickMode = ref(false)
const pickedTrackIds = ref<Set<string>>(new Set())
function togglePickMode() {
  pickMode.value = !pickMode.value
  if (!pickMode.value) pickedTrackIds.value = new Set()
}
function toggleTrackPicked(id: string) {
  const next = new Set(pickedTrackIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  pickedTrackIds.value = next
}

// 拖拽重排
const dragTrackId = ref<string | null>(null)
const dragOverTrackId = ref<string | null>(null)
// 学习助手栏默认收起，由右下角水豚的「问问题」按钮唤出
const aiCollapsed = ref(true)
const loading = ref(false)
const generatingTrack = ref(false)
const confirmingTrack = ref(false)
const generatingBranch = ref(false)
const aiSending = ref(false)
const chatInput = ref('')
const aiInput = ref('')
const inlineAiInput = ref('')
const previewVisible = ref(true)
const previewNodeId = ref<string>('')
const contextMenuVisible = ref(false)
const contextMenuPos = ref({ x: 0, y: 0 })
const contextNodeId = ref<string>('')
const pathCardContextMenuVisible = ref(false)
const pathCardContextMenuPos = ref({ x: 0, y: 0 })
const contextPathCardId = ref<string>('')
const inlineAiVisible = ref(false)
const inlineAiNodeId = ref<string>('')
const currentTrackId = ref<string>('')
const learningNodeId = ref<string>('')
const tracks = ref<ApiLearnTrack[]>([])
const pathCards = ref<PathCard[]>([])

// 由于 LearnTrack 表没有 userId（track 全局共享），删除/重学采用客户端软删除，
// 需要持久化到 localStorage，否则刷新后已"删除"的目标会重新出现。
const LEARN_DELETED_KEY = 'kapibala.learn.deletedTrackIds.v1'
const LEARN_RESTARTED_KEY = 'kapibala.learn.restartedTrackIds.v1'
function readIdList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []
  } catch { return [] }
}
function writeIdList(key: string, list: string[]) {
  try { localStorage.setItem(key, JSON.stringify(list)) } catch { /* noop */ }
}
const restartedTrackIds = ref<string[]>(readIdList(LEARN_RESTARTED_KEY))
const deletedTrackIds = ref<string[]>(readIdList(LEARN_DELETED_KEY))
watch(restartedTrackIds, (v) => writeIdList(LEARN_RESTARTED_KEY, v), { deep: true })
watch(deletedTrackIds, (v) => writeIdList(LEARN_DELETED_KEY, v), { deep: true })

type PlanMessage = { role: 'user' | 'assistant'; content: string; options?: string[] }
const planMessages = ref<PlanMessage[]>([])
const planOriginalPrompt = ref<string>('')
const planDraft = ref<LearnPlanDraft | null>(null)
const planReady = ref(false)
const planSummary = ref('')
// 用户在草案里勾选保留的节点（以 title 作为稳定标识，跨多轮重生成仍能识别）
const lockedNodeTitles = ref<Set<string>>(new Set())
function isNodeLocked(title: string): boolean {
  return lockedNodeTitles.value.has(title)
}
function toggleNodeLock(title: string) {
  const next = new Set(lockedNodeTitles.value)
  if (next.has(title)) next.delete(title)
  else next.add(title)
  lockedNodeTitles.value = next
}
const lockedNodesForApi = computed(() => {
  if (!planDraft.value) return []
  return planDraft.value.nodes.filter((node) => lockedNodeTitles.value.has(node.title))
})
const allDraftNodesLocked = computed(() => {
  const draft = planDraft.value
  if (!draft || !draft.nodes.length) return false
  return draft.nodes.every((node) => lockedNodeTitles.value.has(node.title))
})
function toggleAllNodeLocks() {
  const draft = planDraft.value
  if (!draft) return
  if (allDraftNodesLocked.value) {
    // 已全选 → 全部取消
    lockedNodeTitles.value = new Set()
  } else {
    lockedNodeTitles.value = new Set(draft.nodes.map((n) => n.title))
  }
}
const chatMsgsRef = ref<HTMLElement | null>(null)
const streamingReply = ref<string>('')
const isStreaming = ref(false)

// 从（可能不完整的）AI 原始响应里抽取要展示给用户的对话文本。
// AI 期望按 {"ready":...,"reply":"..."} 输出，所以流式过程中我们边收边解析 reply 字段。
// 若 AI 没按 JSON 输出，就把整段当成回复显示（不展示裸 JSON 字符给用户）。
function extractStreamingReplyText(raw: string): string {
  if (!raw) return ''
  const m = raw.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)/)
  if (m) {
    try {
      return JSON.parse('"' + m[1] + '"')
    } catch {
      return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"')
    }
  }
  // 还没流到 reply 字段，但已经在输出 JSON 头部 —— 暂时不展示
  if (/^\s*[\[{]/.test(raw) || /"(ready|title|summary|nodes)"/.test(raw)) return ''
  // AI 没按 JSON 输出，直接显示
  return raw
}

// 兜底：当 AI 把选项写进了正文却没填 options 数组时，从正文解析出候选项渲染成按钮，
// 并把这段选项从正文里剥掉，保持气泡干净（与图二一致）。
// 覆盖大模型常见的几种写法：
//   1) 枚举式：     "A. xxx B. xxx" / "1. xxx 2. xxx"
//   2) 项目符号式： "比如： – xxx – yyy – zzz" / "- xxx - yyy" / "• xxx • yyy"
//   3) 自然语言式： "……？是 X，还是 Y，或者 Z？"
function cleanOption(s: string): string {
  return s
    .trim()
    .replace(/^[（(]/, '')
    .replace(/[)）]$/, '')
    // 去掉开头的引导词，如 "是/想/要/打算/希望/为了/经常有/有/偏/用来"
    .replace(/^(?:是|想|要|打算|希望|为了|经常有|有|偏|用来)+/, '')
    .replace(/^[，,、:：\-–—•·*\s]+/, '')
    .replace(/[，,、。.\s]+$/, '')
    .trim()
}

function parseInlineOptions(raw: string): { text: string; options: string[] } {
  const src = (raw || '').trim()
  if (!src) return { text: src, options: [] }

  // —— 形式一 & 二：统一的"列表项标记" ——
  //   字母/数字枚举：A. A、 A)  /  1. 1、 1)
  //   项目符号：     - – — • · *（前后需有空白，避免误伤正文里的连字符）
  const itemRe = /(?:(?:^|[\s：:、，,（(])(?:[A-Da-d]|[1-9])[.、)])|(?:(?:^|\s)[-–—•·*]))\s+/g
  const marks: Array<{ start: number; contentStart: number }> = []
  let m: RegExpExecArray | null
  while ((m = itemRe.exec(src)) !== null) {
    marks.push({ start: m.index, contentStart: m.index + m[0].length })
  }
  if (marks.length >= 2) {
    const options: string[] = []
    for (let i = 0; i < marks.length; i++) {
      const from = marks[i].contentStart
      const to = i + 1 < marks.length ? marks[i + 1].start : src.length
      options.push(cleanOption(src.slice(from, to)))
    }
    const valid = options.filter((o) => o && o.length <= 50)
    if (valid.length >= 2) {
      let text = src.slice(0, marks[0].start).trim().replace(/[\s：:，,]*(?:比如|例如|如下|例如说)?[\s：:，,]*$/, '').trim()
      if (!text) text = src.slice(0, marks[0].start).trim()
      return { text, options: valid.slice(0, 6) }
    }
  }

  // —— 形式三：自然语言"……？是 X，还是 Y，或者 Z？" ——
  const qMatch = src.match(/([^。！!？?]*(?:还是|或者)[^。！!？?]*[？?])\s*$/)
  if (qMatch) {
    const clause = qMatch[1].replace(/[？?]\s*$/, '')
    const segs = clause
      .split(/还是|或者|，或|,或/)
      .map(cleanOption)
      .filter((s) => s && s.length >= 2 && s.length <= 50)
    if (segs.length >= 2) {
      const before = src.slice(0, src.length - qMatch[0].length).trim()
      const text = before || '请选择：'
      return { text, options: segs.slice(0, 6) }
    }
  }

  return { text: src, options: [] }
}

const streamingReplyDisplay = computed(() => extractStreamingReplyText(streamingReply.value))

// 规划对话的附件：用户上传的 PDF/DOC/TXT/代码 / 图片
type PlanAttachment = {
  id: string
  kind: 'text' | 'image'
  filename: string
  status: 'uploading' | 'ready' | 'error'
  text?: string          // text 类：抽取出的纯文本
  truncated?: boolean    // text 类：是否被截断
  originalLength?: number
  dataUrl?: string       // image 类：base64 data URL
  error?: string
}
const planAttachments = ref<PlanAttachment[]>([])
const ATTACH_MAX = 5
const fileInputRef = ref<HTMLInputElement | null>(null)
const IMAGE_EXTS = /\.(png|jpe?g|gif|webp|avif|bmp)$/i
const ATTACH_ACCEPT = [
  // images
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif',
  // docs
  '.pdf', '.doc', '.docx', '.txt', '.md', '.markdown',
  // code
  '.js', '.ts', '.tsx', '.jsx', '.vue', '.py', '.go', '.rs', '.java',
  '.c', '.h', '.cpp', '.hpp', '.cs', '.kt', '.swift', '.php', '.rb',
  '.sh', '.sql', '.css', '.scss', '.html', '.json', '.yaml', '.yml', '.xml', '.toml', '.ini'
].join(',')

function openAttachmentPicker() {
  if (planAttachments.value.length >= ATTACH_MAX) {
    ui.toast(`最多附加 ${ATTACH_MAX} 个文件`, 'info')
    return
  }
  fileInputRef.value?.click()
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function handleAttachmentsSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = '' // 让同一个文件可以再次选
  for (const file of files) {
    if (planAttachments.value.length >= ATTACH_MAX) {
      ui.toast(`最多附加 ${ATTACH_MAX} 个文件，已忽略多余`, 'info')
      break
    }
    if (file.size > 12 * 1024 * 1024) {
      ui.toast(`「${file.name}」超过 12MB 上限`, 'error')
      continue
    }
    const isImage = file.type.startsWith('image/') || IMAGE_EXTS.test(file.name)
    const item: PlanAttachment = {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: isImage ? 'image' : 'text',
      filename: file.name,
      status: 'uploading'
    }
    planAttachments.value = [...planAttachments.value, item]
    try {
      if (isImage) {
        const dataUrl = await readFileAsDataUrl(file)
        // 防御：超过 ~6MB 的 base64 编码后可能太大，提前压一压（不做转码，只是提示）
        if (dataUrl.length > 7_500_000) throw new Error('图片过大（>6MB），请压缩后重试')
        const next = [...planAttachments.value]
        const idx = next.findIndex((a) => a.id === item.id)
        if (idx >= 0) next[idx] = { ...next[idx], status: 'ready', dataUrl }
        planAttachments.value = next
      } else {
        const res = await LearnApi.extractAttachmentText(file)
        const next = [...planAttachments.value]
        const idx = next.findIndex((a) => a.id === item.id)
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            status: 'ready',
            text: res.text,
            truncated: res.truncated,
            originalLength: res.originalLength
          }
        }
        planAttachments.value = next
      }
    } catch (err: any) {
      const next = [...planAttachments.value]
      const idx = next.findIndex((a) => a.id === item.id)
      if (idx >= 0) next[idx] = { ...next[idx], status: 'error', error: err?.message || '处理失败' }
      planAttachments.value = next
      ui.toast(`「${file.name}」处理失败：${err?.message || ''}`, 'error')
    }
  }
}

function removeAttachment(id: string) {
  planAttachments.value = planAttachments.value.filter((a) => a.id !== id)
}

const hasPendingAttachments = computed(() => planAttachments.value.some((a) => a.status === 'uploading'))
const readyAttachmentsForApi = computed(() =>
  planAttachments.value
    .filter((a) => a.status === 'ready')
    .map((a) => a.kind === 'image'
      ? { kind: 'image' as const, filename: a.filename, dataUrl: a.dataUrl }
      : { kind: 'text' as const, filename: a.filename, text: a.text }
    )
)
const nodeContentCache = ref<Map<string, StudyDoc>>(new Map())
const nodeContentLoading = ref(false)
// 静默生成跟踪：节点内容生成是否在后台进行 + 每次开始的时间戳，用于估算 ETA
const nodeContentPending = ref<Set<string>>(new Set())
const nodeContentStartedAt = ref<Map<string, number>>(new Map())
// 历史样本：根据最近几次生成的真实耗时滚动更新预估
const recentContentDurations = ref<number[]>([])
const DEFAULT_CONTENT_ETA_MS = 45_000
function averageContentDurationMs(): number {
  const arr = recentContentDurations.value
  if (!arr.length) return DEFAULT_CONTENT_ETA_MS
  const sum = arr.reduce((acc, v) => acc + v, 0)
  return Math.max(15_000, Math.min(120_000, sum / arr.length))
}
const nowTick = ref(Date.now())
let nowTimer: number | null = null
function getNodePendingInfo(nodeId: string) {
  if (!nodeContentPending.value.has(nodeId)) return null
  const started = nodeContentStartedAt.value.get(nodeId) || nowTick.value
  const elapsed = Math.max(0, nowTick.value - started)
  const eta = averageContentDurationMs()
  const remaining = Math.max(2_000, eta - elapsed)
  return { elapsed, eta, remaining, progress: Math.min(0.95, elapsed / eta) }
}
const aiNodeDoc = ref<StudyDoc | null>(null)
const studyBranchVisible = ref(false)
const studyBranchInput = ref('')
const studyBranchGenerating = ref(false)
const studyBranchInputRef = ref<HTMLInputElement | null>(null)

const treeScale = ref(1)
const treeOffset = ref({ x: 0, y: 0 })
const isDraggingCanvas = ref(false)
const dragStart = ref({ x: 0, y: 0 })
const treeOffsetStart = ref({ x: 0, y: 0 })
const svgWrap = ref<HTMLElement | null>(null)
const sidebarOverviewRef = ref<HTMLElement | null>(null)

const aiMessages = ref<AiBubble[]>([
  { role: 'assistant', content: '同步学习上下文后，你可以让我梳理当前节点重点、生成测验题，或继续扩展支线。' },
  { role: 'assistant', content: '如果想快速开启新主线，直接输入学习目标；如果在某个节点卡住了，点底部快捷按钮即可。' }
])

// 月历式打卡热力图（按月浏览，可切换月份）
type HeatmapCell = {
  date: string         // YYYY-MM-DD；padding 占位时为 ''
  count: number
  isToday: boolean
  isPadding: boolean   // 月初/月末为对齐周一开始填充的空格
  inMonth: boolean
  dayOfMonth?: number
}

function tzOffsetMin() { return new Date().getTimezoneOffset() }
function getTodayLocal(): Date {
  return new Date(Date.now() - tzOffsetMin() * 60000)
}
function formatDateKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

// 浏览中的月份（month=0..11）
const viewedYear = ref<number>(getTodayLocal().getUTCFullYear())
const viewedMonth = ref<number>(getTodayLocal().getUTCMonth())

const viewedMonthLabel = computed(() => {
  const d = new Date(Date.UTC(viewedYear.value, viewedMonth.value, 1))
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' })
})

const heatmapDataByDate = ref<Map<string, number>>(new Map())
const heatmapTodayKey = ref<string>(formatDateKey(getTodayLocal()))
const heatmapStreak = ref<number>(0)
const heatmapLoading = ref<boolean>(false)

const canGoNextMonth = computed(() => {
  const today = getTodayLocal()
  if (viewedYear.value < today.getUTCFullYear()) return true
  if (viewedYear.value > today.getUTCFullYear()) return false
  return viewedMonth.value < today.getUTCMonth()
})

const monthCells = computed<HeatmapCell[]>(() => {
  const year = viewedYear.value
  const month = viewedMonth.value
  // 月的第一天与天数
  const firstDay = new Date(Date.UTC(year, month, 1))
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  // 用"周一为一周第一天"对齐：JS 周日 0、周一 1...
  // 转换：let weekday = (getUTCDay() + 6) % 7 → 周一 0、周日 6
  const startWeekdayMon = (firstDay.getUTCDay() + 6) % 7
  const cells: HeatmapCell[] = []
  // 前置 padding（让本月 1 号落到对应星期格）
  for (let i = 0; i < startWeekdayMon; i++) {
    cells.push({ date: '', count: 0, isToday: false, isPadding: true, inMonth: false })
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(Date.UTC(year, month, day))
    const key = formatDateKey(d)
    cells.push({
      date: key,
      count: heatmapDataByDate.value.get(key) || 0,
      isToday: key === heatmapTodayKey.value,
      isPadding: false,
      inMonth: true,
      dayOfMonth: day
    })
  }
  // 后置 padding 到 7 的倍数
  while (cells.length % 7 !== 0) {
    cells.push({ date: '', count: 0, isToday: false, isPadding: true, inMonth: false })
  }
  return cells
})

// 侧栏拉宽后切换到 GitHub 风滚动周视图（7 行 × N 列）
const HEATMAP_CELL_PX = 12
const HEATMAP_GAP_PX = 2
const heatmapMode = computed<'month' | 'rolling'>(() => sidebarWidth.value >= 480 ? 'rolling' : 'month')
const heatmapWeeks = computed<number>(() => {
  if (heatmapMode.value !== 'rolling') return 0
  const inner = sidebarWidth.value - 56 // 估算 padding + weekday labels 占位
  const w = Math.floor(inner / (HEATMAP_CELL_PX + HEATMAP_GAP_PX))
  return Math.max(8, Math.min(53, w))
})

const rollingCells = computed<HeatmapCell[]>(() => {
  if (heatmapMode.value !== 'rolling') return []
  const today = getTodayLocal()
  const todayWeekdayMon = (today.getUTCDay() + 6) % 7
  const weeks = heatmapWeeks.value
  const cells: HeatmapCell[] = []
  // 起始日（最左上）：今天 - (weeks-1)*7 - todayWeekdayMon
  const startDay = new Date(today.getTime())
  startDay.setUTCDate(startDay.getUTCDate() - (weeks - 1) * 7 - todayWeekdayMon)
  // 按列优先填，每列 7 行（周一到周日）
  for (let col = 0; col < weeks; col++) {
    for (let row = 0; row < 7; row++) {
      const d = new Date(startDay.getTime())
      d.setUTCDate(startDay.getUTCDate() + col * 7 + row)
      const key = formatDateKey(d)
      const isFuture = d.getTime() > today.getTime()
      cells.push({
        date: isFuture ? '' : key,
        count: heatmapDataByDate.value.get(key) || 0,
        isToday: !isFuture && key === heatmapTodayKey.value,
        isPadding: isFuture,
        inMonth: !isFuture,
        dayOfMonth: d.getUTCDate()
      })
    }
  }
  return cells
})

// 滚动视图顶部的月份标签：找每个 column 的第一行（星期一）日期，月号发生变化的列上标月名
type RollingMonthLabel = { col: number; label: string }
const rollingMonthLabels = computed<RollingMonthLabel[]>(() => {
  if (heatmapMode.value !== 'rolling') return []
  const labels: RollingMonthLabel[] = []
  let prevMonth = -1
  for (let col = 0; col < heatmapWeeks.value; col++) {
    const firstCell = rollingCells.value[col * 7]
    if (!firstCell || !firstCell.date) continue
    const d = new Date(`${firstCell.date}T00:00:00Z`)
    const m = d.getUTCMonth()
    if (m !== prevMonth) {
      labels.push({ col: col + 1, label: d.toLocaleDateString('zh-CN', { month: 'short' }) })
      prevMonth = m
    }
  }
  return labels
})

const rollingDoneDays = computed(() =>
  rollingCells.value.filter((c) => c.inMonth && c.count > 0).length
)
const rollingTotalCount = computed(() =>
  rollingCells.value.reduce((acc, c) => acc + (c.inMonth ? c.count : 0), 0)
)

const monthDoneDays = computed(() =>
  monthCells.value.filter((c) => c.inMonth && c.count > 0).length
)
const monthTotalCount = computed(() =>
  monthCells.value.reduce((acc, c) => acc + (c.inMonth ? c.count : 0), 0)
)

async function loadHeatmap() {
  let from: string
  let to: string
  if (heatmapMode.value === 'rolling') {
    const today = getTodayLocal()
    const todayWeekdayMon = (today.getUTCDay() + 6) % 7
    const start = new Date(today.getTime())
    start.setUTCDate(start.getUTCDate() - (heatmapWeeks.value - 1) * 7 - todayWeekdayMon)
    from = formatDateKey(start)
    to = formatDateKey(today)
  } else {
    const year = viewedYear.value
    const month = viewedMonth.value
    from = formatDateKey(new Date(Date.UTC(year, month, 1)))
    to = formatDateKey(new Date(Date.UTC(year, month + 1, 0)))
  }
  if (!auth.isLoggedIn) {
    heatmapDataByDate.value = new Map()
    heatmapTodayKey.value = formatDateKey(getTodayLocal())
    heatmapStreak.value = 0
    return
  }
  heatmapLoading.value = true
  try {
    const res = await LearnApi.heatmap({ from, to })
    const map = new Map<string, number>()
    for (const it of res.items) map.set(it.date, it.count)
    heatmapDataByDate.value = map
    heatmapTodayKey.value = res.todayKey
    heatmapStreak.value = res.streak
  } catch {
    heatmapDataByDate.value = new Map()
    heatmapStreak.value = 0
  } finally {
    heatmapLoading.value = false
  }
}

function shiftMonth(delta: number) {
  let m = viewedMonth.value + delta
  let y = viewedYear.value
  while (m < 0) { m += 12; y -= 1 }
  while (m > 11) { m -= 12; y += 1 }
  // 不允许跳到未来月
  const today = getTodayLocal()
  if (y > today.getUTCFullYear() || (y === today.getUTCFullYear() && m > today.getUTCMonth())) return
  viewedYear.value = y
  viewedMonth.value = m
  loadHeatmap()
}

const fallbackTrack: ApiLearnTrack = {
  id: 'llm-practice-fallback',
  title: 'LLM 从零到实践',
  description: 'AI 生成 · 必读 · 6 阶段',
  color: '#d58a4a',
  progress: 48,
  nodes: [
    { id: 'foundation', trackId: 'llm-practice-fallback', title: 'Transformer 基础', level: 0, kind: 'concept', done: true, description: '建立 token、embedding、位置编码与自注意力的基础认知。' },
    { id: 'attention', trackId: 'llm-practice-fallback', title: '高效注意力机制', level: 1, kind: 'lesson', done: false, description: '理解 MHA / MQA / GQA 与 FlashAttention 的取舍。' },
    { id: 'pretrain', trackId: 'llm-practice-fallback', title: '预训练与微调', level: 2, kind: 'lesson', done: false, description: '建立预训练、SFT、LoRA 与评测闭环。' },
    { id: 'alignment', trackId: 'llm-practice-fallback', title: 'RLHF 与对齐', level: 3, kind: 'concept', done: false, description: '掌握偏好数据、奖励模型和对齐目标。' },
    { id: 'infer', trackId: 'llm-practice-fallback', title: '推理优化', level: 4, kind: 'project', done: false, description: '串联量化、KV Cache、并行与部署优化。' },
    { id: 'lora-branch', trackId: 'llm-practice-fallback', title: 'LoRA 参数选择复盘', level: 2, parentId: 'pretrain', kind: 'project', done: false, description: '围绕 rank、target modules 与训练稳定性做一次支线实验。' },
    { id: 'kv-branch', trackId: 'llm-practice-fallback', title: 'KV Cache 压缩策略', level: 1, parentId: 'attention', kind: 'project', done: true, description: '对比分页缓存、量化缓存与窗口裁剪策略。' }
  ]
}

const presetDocs: Array<{ test: (title: string) => boolean; value: StudyDoc }> = [
  {
    test: (title) => /transformer|基础|token|embedding/i.test(title),
    value: {
      subtitle: '建立 token、embedding、位置编码与自注意力的基础认知。',
      overview: '这一节点的重点不是背诵术语，而是先把 token 表示、embedding、位置编码与自注意力放进同一条计算链路里理解。只有建立统一的输入到输出视角，后续看高效注意力、KV Cache 或并行训练时，才不会把知识割裂成技巧碎片。',
      sections: [],
      summary: '建议先把最上面的主线理解成“模型如何建立上下文关系”的总问题，再去看下面的帖子和视频。',
      nextSteps: ['完成本节后继续学习高效注意力机制', '尝试手动推演一次 attention 权重计算'],
      commonMistakes: ['只背公式而不理解计算链路的实际含义', '把位置编码当成可有可无的细节'],
      deepDiveQuestions: ['为什么需要位置编码？没有它会怎样？', 'Self-Attention 和加权平均的本质区别是什么？'],
      paragraphs: [
        '这一节点的重点不是背诵术语，而是先把 token 表示、embedding、位置编码与自注意力放进同一条计算链路里理解。只有建立统一的输入到输出视角，后续看高效注意力、KV Cache 或并行训练时，才不会把知识割裂成技巧碎片。',
        '建议你先用最小样例入手：用一句短文本观察 token 如何被映射成向量，再追踪 self-attention 如何基于 Query、Key、Value 完成信息聚合。此时真正要掌握的不是公式形式，而是模型为什么能在同一层里建立上下文关系。',
        '完成这部分后，再回到工程视角，总结哪些结构属于表示层、哪些结构属于信息交互层，这样后续切换到更复杂的训练、微调和推理问题时，会更容易定位每个模块的职责。'
      ],
      bullets: [
        '先理解输入表示：把 token、embedding 和位置编码放在同一个最小例子里看，明确每一步在补充什么信息。',
        '再理解信息流动：沿着 Q/K/V → attention score → weighted sum 的路径走一遍，确认上下文信息如何被聚合。',
        '最后连接工程目标：把基础结构与后续高效注意力、训练稳定性、推理优化建立映射。'
      ],
      steps: [
        '先画出单层 Transformer 的输入与输出示意图，再标注 embedding、位置编码和残差连接的位置。',
        '用一个最短句子手动推演 attention 权重，观察不同 token 为什么会互相影响。',
        '把今天的理解写成一张知识卡片，之后学习高效注意力时再回看，验证自己是否真的理解了主线。'
      ],
      note: '建议先把最上面的主线理解成“模型如何建立上下文关系”的总问题，再去看下面的帖子和视频。这样你会把内容吸收到同一套认知框架里，而不是零散记住几个概念。',
      videos: [
        { kind: 'video', tag: '视频', title: 'Transformer 输入表示全景图', author: 'deeplearner_zh', meta: '12 分钟 · 基础梳理', description: '从词元到向量，串起 token、embedding 与位置编码的关系。', coverLabel: 'Transformer\n输入表示全景', coverTone: 'video-alt-1' },
        { kind: 'video', tag: '视频', title: 'Self-Attention 计算路径拆解', author: 'limlab_cn', meta: '10 分钟 · 原理动画', description: '把 Q/K/V、score 和 weighted sum 放到一张图里逐步讲清。', coverLabel: 'Self-Attention\n计算器', coverTone: 'video-alt-2' }
      ],
      posts: [
        { kind: 'post', tag: '帖子', title: '从一句话到向量：Transformer 输入到底做了什么', author: 'deepnotes', meta: '8 分钟', description: '适合在学习到表示层式进入前系统回看一遍，梳理整体认知。' },
        { kind: 'post', tag: '帖子', title: '为什么说 Attention 是信息路由而不是加权平均', author: 'limlab_cn', meta: '6 分钟', description: '帮助你用更结构化的方式理解注意力的真正作用。' }
      ],
      assistantHints: ['帮我总结 Transformer 基础', '生成本节点测试题', '给我一张输入表示心智图']
    }
  },
  {
    test: (title) => /注意力|attention|flash/i.test(title),
    value: {
      subtitle: '围绕显存占用、访存与吞吐，理解高效注意力族谱。',
      overview: '高效注意力这一层的本质，是在不明显损伤效果的前提下，重新平衡显存占用、带宽瓶颈与延迟。',
      sections: [],
      summary: '不要只盯住“更快”这个结果，而要关注速度提升到底来自减少显存、减少访存，还是减少重复计算。',
      nextSteps: ['学完后尝试在实际推理场景中选择注意力优化方案', '继续学习 KV Cache 压缩策略'],
      commonMistakes: ['把 MQA/GQA/FlashAttention 当成独立技巧而不是系统设计选择', '忽视硬件条件对优化方案的影响'],
      deepDiveQuestions: ['FlashAttention 优化的究竟是计算还是访存？', '为什么 GQA 在推理时比训练时收益更大？'],
      paragraphs: [
        '高效注意力这一层的本质，是在不明显损伤效果的前提下，重新平衡显存占用、带宽瓶颈与延迟。你需要把它看成一组工程约束下的设计选择，而不是几种互相独立的技巧。',
        '建议先从标准多头注意力出发，再对比 MQA、GQA 与 FlashAttention 分别优化了哪一段链路。只有明确“瓶颈在哪”，你才能理解为什么某些策略对训练友好，而另一些策略更适合推理。'
      ],
      bullets: [
        '明确基线：标准 MHA 的张量形状、KV 存储方式和显存压力来自哪里。',
        '再看优化目标：MQA / GQA 在 KV 复用上做了什么取舍，FlashAttention 又为什么偏向访存优化。',
        '最后落到应用：在不同 batch、序列长度和硬件条件下，哪种方案更适合。'
      ],
      steps: [
        '把标准 MHA、MQA、GQA 的 KV 结构画在同一张图里。',
        '对比训练与推理时最关注的指标分别是什么。',
        '挑一个推理服务场景，尝试写下你会优先选哪种注意力优化方案，以及理由。'
      ],
      note: '不要只盯住“更快”这个结果，而要关注速度提升到底来自减少显存、减少访存，还是减少重复计算。',
      videos: [
        { kind: 'video', tag: '视频', title: 'MQA / GQA / FlashAttention 对照图', author: 'ai_ops_daily', meta: '9 分钟 · 工程视角', description: '把三类高效注意力方案的收益点放到统一工程问题里解释。', coverLabel: 'Attention\n优化路线', coverTone: 'video-alt-3' },
        { kind: 'video', tag: '视频', title: 'KV Cache 的结构与成本', author: 'systems_lab', meta: '11 分钟 · 推理优化', description: '结合大上下文推理说明缓存增长对延迟和成本的影响。', coverLabel: 'KV Cache\n成本分析', coverTone: 'video-alt-4' }
      ],
      posts: [
        { kind: 'post', tag: '帖子', title: 'KV Cache 为什么会成为推理时代的隐形成本', author: 'ml_engineer_pro', meta: '7 分钟', description: '从延迟、显存和并发角度解释 KV Cache 压力。' },
        { kind: 'post', tag: '帖子', title: 'FlashAttention 不是魔法，它优化的是访存路径', author: 'deepinfra_notes', meta: '5 分钟', description: '适合在你开始记不清优化目标时快速回看。' }
      ],
      assistantHints: ['比较 MHA 与 GQA', '帮我生成注意力测试题', '解释 KV Cache 与延迟关系']
    }
  },
  {
    test: (title) => /预训练|微调|lora|sft/i.test(title),
    value: {
      subtitle: '建立预训练、监督微调与轻量适配之间的工程闭环。',
      overview: '这一阶段需要把“数据目标—训练方式—评测信号”串起来看。预训练并不是一套独立知识，而是为后续 SFT、LoRA 与对齐打基础的能力底座。',
      sections: [],
      summary: '学这部分时，建议先别急着比较“谁更强”，而是先把训练目标和可用资源写清楚。',
      nextSteps: ['尝试用一次小实验记录超参、loss 和人工评估结果', '继续学习对齐阶段'],
      commonMistakes: ['把 LoRA 简单理解为“便宜版微调”而忽视其低秩增量本质', '只看 loss 下降就认为微调成功'],
      deepDiveQuestions: ['预训练和指令微调的数据目标有什么本质区别？', 'LoRA 的 rank 和 alpha 如何影响最终效果？'],
      paragraphs: [
        '这一阶段需要把“数据目标—训练方式—评测信号”串起来看。预训练并不是一套独立知识，而是为后续 SFT、LoRA 与对齐打基础的能力底座。',
        '你应该把 LoRA、全参微调、指令微调看作针对不同资源与目标的策略组合，而不是简单按照成本排序。真正重要的是，哪种方法能在当前数据规模和评测标准下稳定收敛。'
      ],
      bullets: [
        '理解预训练与指令微调的数据目标并不相同。',
        '明确 LoRA 的核心是低秩增量，而不是“便宜版微调”。',
        '建立训练过程中的评测闭环：损失下降不代表对真实任务有效。'
      ],
      steps: [
        '把预训练、SFT、LoRA 写成一张决策表，分别记录适用场景与代价。',
        '回看你关心的任务，判断更需要泛化能力还是领域适配能力。',
        '用一次小实验记录超参、loss 和人工评估结果，形成自己的微调复盘模板。'
      ],
      note: '学这部分时，建议先别急着比较“谁更强”，而是先把训练目标和可用资源写清楚，很多方案选择会因此变得自然。',
      videos: [
        { kind: 'video', tag: '视频', title: 'LoRA 实验参数应该怎么选', author: 'adapter_lab', meta: '8 分钟 · 实验复盘', description: '围绕 rank、alpha 与 target modules 给出更稳定的选择路径。', coverLabel: 'LoRA\n参数复盘', coverTone: 'video-alt-2' },
        { kind: 'video', tag: '视频', title: '从预训练走到 SFT 的中间桥梁', author: 'model_scope_cn', meta: '13 分钟 · 训练链路', description: '帮助你把数据、训练目标与评测指标放在同一流程里。', coverLabel: 'Pretrain → SFT', coverTone: 'video-alt-1' }
      ],
      posts: [
        { kind: 'post', tag: '帖子', title: '为什么 LoRA 调得不稳，往往不是 rank 的问题', author: 'adapter_lab', meta: '9 分钟', description: '从 target modules、学习率和数据组织方式解释常见误区。' },
        { kind: 'post', tag: '帖子', title: '微调评估别只看 loss：更该关注哪些人工指标', author: 'eval_daily', meta: '6 分钟', description: '避免在训练曲线漂亮时做出错误判断。' }
      ],
      assistantHints: ['帮我制定 LoRA 实验方案', '比较 SFT 与 LoRA', '生成微调排错清单']
    }
  },
  {
    test: (title) => /对齐|rlhf|偏好/i.test(title),
    value: {
      subtitle: '从奖励建模、偏好数据到行为约束，理解模型为什么会“更像人类想要的样子”。',
      overview: '对齐阶段真正要解决的是“模型会不会朝着任务想要的方向变化”，而不是继续提升语言流畅度。',
      sections: [],
      summary: '当你开始考虑对齐时，说明你已经从“模型能不能学会”进入“模型会不会稳定服务”的问题域了。',
      nextSteps: ['把偏好数据、奖励模型和策略优化写成三阶段流程图', '继续学习推理部署优化'],
      commonMistakes: ['只把 RLHF 当成训练名词而忽视背后的产品目标', '认为偏好数据“像人”就代表奖励一定合理'],
      deepDiveQuestions: ['奖励模型不稳定时会导致什么样的行为偏移？', '对齐目标应该回到产品场景还是抽象指标？'],
      paragraphs: [
        '对齐阶段真正要解决的是“模型会不会朝着任务想要的方向变化”，而不是继续提升语言流畅度。你要把奖励模型、偏好数据、策略优化理解成一条行为塑形链路。',
        '如果你只把 RLHF 当成一个训练名词，很容易忽视它背后的产品目标与风险边界。对齐的价值在于让模型在真实交互里更可控、更一致，而不是单纯在 benchmark 上多拿几分。'
      ],
      bullets: [
        '偏好数据的质量决定了奖励模型上限。',
        '奖励建模不稳定时，策略优化很容易出现行为偏移。',
        '对齐目标应当回到真实产品场景，而不是停留在抽象指标。'
      ],
      steps: [
        '把偏好数据、奖励模型和策略优化写成三阶段流程图。',
        '挑一个具体场景，说明你希望模型“更谨慎”还是“更主动”。',
        '列出一套你会关注的上线前行为指标。'
      ],
      note: '当你开始考虑对齐时，说明你已经从“模型能不能学会”进入“模型会不会稳定服务”的问题域了。',
      videos: [
        { kind: 'video', tag: '视频', title: 'RLHF 的三段式理解', author: 'alignment_weekly', meta: '9 分钟 · 框架图', description: '用一张图解释偏好数据、奖励模型与策略优化的关系。', coverLabel: 'RLHF\n三段式', coverTone: 'video-alt-4' },
        { kind: 'video', tag: '视频', title: '奖励模型为什么会带来行为偏移', author: 'safeai_cn', meta: '10 分钟 · 风险讨论', description: '适合在你开始思考线上风险时快速建立判断框架。', coverLabel: 'Reward Model\n风险点', coverTone: 'video-alt-3' }
      ],
      posts: [
        { kind: 'post', tag: '帖子', title: '偏好数据标注的三个常见误区', author: 'safeai_cn', meta: '7 分钟', description: '帮助你理解“数据像人”不代表“奖励一定合理”。' },
        { kind: 'post', tag: '帖子', title: '为什么对齐问题最终都会回到产品目标', author: 'product_alignment', meta: '5 分钟', description: '把技术细节重新拉回真实场景和行为约束。' }
      ],
      assistantHints: ['帮我解释 RLHF', '生成对齐知识点问答', '总结奖励模型风险']
    }
  },
  {
    test: (title) => /推理|部署|量化|缓存/i.test(title),
    value: {
      subtitle: '从延迟、吞吐和成本出发，把推理优化当成完整系统工程来理解。',
      overview: '推理优化不是只做量化或者缓存，而是要在延迟、吞吐、成本和效果之间找到可接受的平衡。',
      sections: [],
      summary: '很多部署问题不是“不会调参”，而是没有先把系统目标说清楚。',
      nextSteps: ['为同一任务设计“成本优先”和“体验优先”两套推理方案', '尝试实际部署一个小型模型并测量延迟'],
      commonMistakes: ['只关注单一指标而忽视系统整体平衡', '认为量化总是最优解而不考虑场景适配性'],
      deepDiveQuestions: ['你的服务究竟更怕慢，还是更怕贵？', '什么时候该做量化，什么时候该做缓存优化？'],
      paragraphs: [
        '推理优化不是只做量化或者缓存，而是要在延迟、吞吐、成本和效果之间找到可接受的平衡。每一个优化策略都需要放回目标场景里看。',
        '当你把量化、KV Cache、并行和调度放在一张系统图里，很多看似零散的技巧会重新组合成一套部署逻辑。'
      ],
      bullets: [
        '先明确指标：你关注的是单请求时延、并发吞吐还是整体成本。',
        '再匹配策略：量化、缓存、张量并行和批处理优化解决的问题不同。',
        '最后做取舍：不同模型尺寸和硬件结构会改变最优方案。'
      ],
      steps: [
        '把你的服务场景写成一个表：QPS、响应时延、平均上下文长度、预算。',
        '列出最可能成为瓶颈的环节，再决定先优化哪一层。',
        '为同一任务设计“成本优先”和“体验优先”两套推理方案。'
      ],
      note: '很多部署问题不是“不会调参”，而是没有先把系统目标说清楚。先回答你的服务究竟更怕慢，还是更怕贵。',
      videos: [
        { kind: 'video', tag: '视频', title: '量化、缓存与批处理怎么一起看', author: 'serving_lab', meta: '12 分钟 · 系统工程', description: '把推理优化拆成一组可组合的系统决策。', coverLabel: 'Inference\n系统图', coverTone: 'video-alt-2' },
        { kind: 'video', tag: '视频', title: '大上下文推理的成本从哪来', author: 'infra_weekly', meta: '8 分钟 · 成本分析', description: '聚焦缓存与显存增长，帮助你建立成本敏感度。', coverLabel: 'Context Cost', coverTone: 'video-alt-3' }
      ],
      posts: [
        { kind: 'post', tag: '帖子', title: '推理优化常见误判：快不代表整体更优', author: 'infra_weekly', meta: '6 分钟', description: '提醒你把吞吐、时延与成本一起看。' },
        { kind: 'post', tag: '帖子', title: '什么时候该做量化，什么时候该做缓存优化', author: 'serving_lab', meta: '8 分钟', description: '适合做部署方案选择前的快速阅读。' }
      ],
      assistantHints: ['帮我设计推理方案', '比较量化与缓存优化', '生成部署排错清单']
    }
  }
]

function matchPresetDoc(title: string): StudyDoc | null {
  return presetDocs.find((item) => item.test(title))?.value ?? null
}

function createGenericDoc(node: DisplayNode): StudyDoc {
  const summary = node.description || '围绕这一节点建立从概念到实践的稳定理解。'
  return {
    subtitle: summary,
    overview: `${node.title} 这一节建议先从“它解决什么问题”入手，再回到具体方法和实现细节。这样你会更容易把它放回整条学习主线里。`,
    sections: [
      {
        heading: '核心概念',
        content: `先说清 ${node.title} 的问题定义与上下文。建议从结构、流程或实验角度提炼关键认知，最后用一个最小实践或案例把知识落地。`,
        keyPoints: [`明确 ${node.title} 的问题定义`, '从结构角度提炼关键认知']
      },
      {
        heading: '实践建议',
        content: `如果你已经完成了前置节点，可以尝试把 ${node.title} 与上一个主线节点连接起来，写出它们在工程链路中的承接关系。`,
        keyPoints: ['用最小实践把知识落地', '为自己写检验理解的问题']
      }
    ],
    summary: '当你觉得内容太散时，请回到主线目标：这一节点到底在帮你解决哪一类问题。',
    nextSteps: [`完成本节后继续下一个主线节点`, `尝试生成支线深入某个子主题`],
    commonMistakes: [],
    deepDiveQuestions: [`${node.title} 到底解决了什么问题？`, `它和前一个节点的关系是什么？`],
    // legacy fields
    paragraphs: [],
    bullets: [],
    steps: [],
    note: '当你觉得内容太散时，请回到主线目标：这一节点到底在帮你解决哪一类问题。',
    videos: [
      { kind: 'video', tag: '视频', title: `${node.title} 可视化讲解`, author: 'kapibala_lab', meta: '8 分钟 · 精讲', description: `帮助你快速建立 ${node.title} 的整体画面。`, coverLabel: node.title.slice(0, 12), coverTone: 'video-alt-1' },
      { kind: 'video', tag: '视频', title: `${node.title} 工程案例`, author: 'kapibala_lab', meta: '10 分钟 · 实践', description: `从真实工程场景理解 ${node.title} 的应用边界。`, coverLabel: `${node.title}\n案例`, coverTone: 'video-alt-2' }
    ],
    posts: [
      { kind: 'post', tag: '帖子', title: `${node.title} 应该怎么学`, author: 'kapibala', meta: '5 分钟', description: '把概念、路径和实践顺序拆开说明。' },
      { kind: 'post', tag: '帖子', title: `${node.title} 的常见误区`, author: 'kapibala', meta: '6 分钟', description: '适合在学习前先排除理解偏差。' }
    ],
    assistantHints: [`帮我总结 ${node.title}`, `为 ${node.title} 生成测验`, `扩展 ${node.title} 支线`]
  }
}

function buildNodeDoc(node: DisplayNode | null): StudyDoc | null {
  if (!node) return null
  return matchPresetDoc(node.title) || createGenericDoc(node)
}

function statusText(node: DisplayNode) {
  if (node.type === 'branch') return node.done ? '支线 · 已完成' : '支线'
  if (node.status === 'done') return '主线 · 已完成'
  if (node.status === 'active') return '当前学习'
  if (node.status === 'next') return '🔒 完成上一节后解锁'
  return '🔒 未解锁'
}

function progressText(track: ApiLearnTrack) {
  const total = Math.max(track.nodes.filter((item) => !item.parentId).length, 1)
  const done = track.nodes.filter((item) => !item.parentId && item.done).length
  const weeks = Math.max(total - done, 1)
  return `${track.progress}% · 预计还需 ${weeks} 周`
}

function classifyStatus(node: ApiLearnNode, mainline: ApiLearnNode[], currentIndex: number): DisplayNodeStatus {
  if (node.parentId) return node.done ? 'done' : 'branch'
  const index = mainline.findIndex((item) => item.id === node.id)
  if (node.done) return 'done'
  if (index === currentIndex) return 'active'
  // 下一个节点显示为 next（可见但未解锁，需完成当前节点后解锁）
  if (index === currentIndex + 1) return 'next'
  if (index < currentIndex) return 'done'
  return 'locked'
}

function buildDisplayNodes(track: ApiLearnTrack): DisplayNode[] {
  const mainline = track.nodes.filter((item) => !item.parentId).sort((a, b) => a.level - b.level)
  const currentIndex = Math.max(mainline.findIndex((item) => !item.done), 0)
  const mainGap = 152
  const branchGapX = 252
  const branchGapY = 126
  const baseY = 150
  const nodes: DisplayNode[] = []

  mainline.forEach((node, index) => {
    nodes.push({
      ...node,
      type: 'main',
      status: classifyStatus(node, mainline, currentIndex),
      x: 0,
      y: baseY + index * mainGap
    })
  })

  const branchChildren = track.nodes.filter((item) => item.parentId)
  const grouped = new Map<string, ApiLearnNode[]>()
  branchChildren.forEach((node) => {
    const key = node.parentId as string
    const list = grouped.get(key) || []
    list.push(node)
    grouped.set(key, list)
  })

  grouped.forEach((items, parentId) => {
    const parent = nodes.find((node) => node.id === parentId)
    if (!parent) return
    items.sort((a, b) => a.level - b.level).forEach((node, index) => {
      const side: BranchSide = index % 2 === 0 ? 'right' : 'left'
      nodes.push({
        ...node,
        type: 'branch',
        status: classifyStatus(node, mainline, currentIndex),
        side,
        x: side === 'right' ? branchGapX : -branchGapX,
        y: parent.y + (side === 'right' ? index / 2 : (index + 1) / 2) * branchGapY
      })
    })
  })

  return nodes
}

const activeTrack = computed(() => tracks.value.find((item) => item.id === currentTrackId.value) || tracks.value[0] || null)
const displayNodes = computed(() => activeTrack.value ? buildDisplayNodes(activeTrack.value) : buildDisplayNodes(fallbackTrack))
const mainNodes = computed(() => displayNodes.value.filter((node) => node.type === 'main'))
const currentTrackTitle = computed(() => activeTrack.value?.title || (tracks.value.length ? tracks.value[0].title : '开始创建新的学习目标'))
const currentTrackDescription = computed(() => activeTrack.value?.description || (tracks.value.length ? tracks.value[0].description || '' : '告诉我你想学什么，我会先为你生成一条可执行的学习主线。'))

const focusNode = computed(() => displayNodes.value.find((node) => node.id === (previewNodeId.value || learningNodeId.value)) || null)
const currentStudyNode = computed(() => displayNodes.value.find((node) => node.id === learningNodeId.value) || focusNode.value || mainNodes.value[0] || null)
const previewNode = computed(() => displayNodes.value.find((node) => node.id === previewNodeId.value) || mainNodes.value[0] || null)
const studyDoc = computed(() => aiNodeDoc.value || buildNodeDoc(currentStudyNode.value))
// AI 真实生成的内容（缓存命中或刚生成完）才认为是"有内容"；buildNodeDoc 的 mock 不算
const hasRealStudyDoc = computed(() => !!aiNodeDoc.value)

// 解析章节内容里的 ```code 块 ```，把内容拆成 text/code 交替的块
type ContentBlock =
  | { id: string; type: 'text'; content: string }
  | { id: string; type: 'code'; language: string; content: string }
function parseContentBlocks(raw: string, keyPrefix: string): ContentBlock[] {
  if (!raw) return []
  const blocks: ContentBlock[] = []
  const re = /```([a-zA-Z0-9_+\-]*)\n([\s\S]*?)```/g
  let lastIndex = 0
  let m: RegExpExecArray | null
  let idx = 0
  while ((m = re.exec(raw)) !== null) {
    if (m.index > lastIndex) {
      const text = raw.slice(lastIndex, m.index).trim()
      if (text) blocks.push({ id: `${keyPrefix}-t-${idx++}`, type: 'text', content: text })
    }
    blocks.push({
      id: `${keyPrefix}-c-${idx++}`,
      type: 'code',
      language: m[1] || 'text',
      content: m[2].replace(/\n+$/, '')
    })
    lastIndex = re.lastIndex
  }
  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim()
    if (tail) blocks.push({ id: `${keyPrefix}-t-${idx++}`, type: 'text', content: tail })
  }
  return blocks
}

// 深入思考问题的 AI 答案状态：key = `${nodeId}:${questionIndex}`
type DeepDiveState = { loading: boolean; answer: string; error?: string; expanded: boolean }
const deepDiveAnswerState = ref<Map<string, DeepDiveState>>(new Map())
function deepDiveKey(nodeId: string, index: number) { return `${nodeId}:${index}` }

// 当 studyDoc 切换（点不同节点）时，把 cached doc 里已有的 deepDiveAnswers 预填到 state
watch(() => aiNodeDoc.value, (doc) => {
  if (!doc || !currentStudyNode.value) return
  const nodeId = currentStudyNode.value.id
  const cachedAnswers = doc.deepDiveAnswers || {}
  const next = new Map(deepDiveAnswerState.value)
  for (const [idxStr, ans] of Object.entries(cachedAnswers)) {
    const idx = Number(idxStr)
    if (!Number.isFinite(idx) || typeof ans !== 'string' || !ans) continue
    const key = deepDiveKey(nodeId, idx)
    const existing = next.get(key)
    if (!existing || !existing.answer) {
      next.set(key, { loading: false, answer: ans, expanded: false })
    }
  }
  deepDiveAnswerState.value = next
})

async function toggleDeepDiveAnswer(qIdx: number) {
  if (!currentStudyNode.value) return
  const nodeId = currentStudyNode.value.id
  const key = deepDiveKey(nodeId, qIdx)
  const current = deepDiveAnswerState.value.get(key)
  // 已有答案则切换展开/收起
  if (current?.answer && !current.loading) {
    const next = new Map(deepDiveAnswerState.value)
    next.set(key, { ...current, expanded: !current.expanded })
    deepDiveAnswerState.value = next
    return
  }
  if (current?.loading) return
  const startNext = new Map(deepDiveAnswerState.value)
  startNext.set(key, { loading: true, answer: '', expanded: true })
  deepDiveAnswerState.value = startNext

  const token = localStorage.getItem('kapibala.accessToken') || ''
  const url = `${getApiBase()}/learn/nodes/${nodeId}/deepdive`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ index: qIdx }),
      credentials: 'include'
    })
    if (!response.ok || !response.body) throw new Error('深入思考答案生成失败')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let answer = ''
    let streamError = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event = JSON.parse(line.slice(6))
          if (event.error) { streamError = event.error; continue }
          if (event.stage === 'cached' && typeof event.answer === 'string') {
            answer = event.answer
            const tickNext = new Map(deepDiveAnswerState.value)
            tickNext.set(key, { loading: false, answer, expanded: true })
            deepDiveAnswerState.value = tickNext
          } else if (event.stage === 'delta' && typeof event.delta === 'string') {
            answer += event.delta
            const tickNext = new Map(deepDiveAnswerState.value)
            tickNext.set(key, { loading: true, answer, expanded: true })
            deepDiveAnswerState.value = tickNext
          } else if (event.stage === 'final' && typeof event.answer === 'string') {
            answer = event.answer
          }
        } catch { /* ignore */ }
      }
    }
    if (streamError) throw new Error(streamError)
    const doneNext = new Map(deepDiveAnswerState.value)
    doneNext.set(key, { loading: false, answer, expanded: true })
    deepDiveAnswerState.value = doneNext
    // 同步到 studyDoc.deepDiveAnswers 让 UI 各处一致
    if (aiNodeDoc.value && currentStudyNode.value && currentStudyNode.value.id === nodeId) {
      const nextDoc = { ...aiNodeDoc.value }
      nextDoc.deepDiveAnswers = { ...(nextDoc.deepDiveAnswers || {}), [String(qIdx)]: answer }
      aiNodeDoc.value = nextDoc
    }
  } catch (err: any) {
    const errNext = new Map(deepDiveAnswerState.value)
    errNext.set(key, { loading: false, answer: '', expanded: true, error: String(err?.message || '生成失败') })
    deepDiveAnswerState.value = errNext
  }
}

// ──────── 节点推荐：社区帖子 + 视频（基于关键词匹配 + 视频语义） ────────
const TONE_POOL: Array<NonNullable<StudyResource['coverTone']>> = ['video-alt-1', 'video-alt-2', 'video-alt-3', 'video-alt-4']
const nodeRecommendLoading = ref<Set<string>>(new Set())
const nodeRecommendError = ref<Map<string, string>>(new Map())

function formatDuration(sec?: number | null): string {
  if (!sec || sec <= 0) return ''
  const m = Math.floor(sec / 60)
  if (m >= 1) return `${m} 分钟`
  return `${Math.max(1, Math.floor(sec))} 秒`
}

async function fetchNodeRecommendations(nodeId: string, options: { force?: boolean } = {}) {
  if (nodeRecommendLoading.value.has(nodeId)) return
  const next = new Set(nodeRecommendLoading.value)
  next.add(nodeId)
  nodeRecommendLoading.value = next
  const errMap = new Map(nodeRecommendError.value)
  errMap.delete(nodeId)
  nodeRecommendError.value = errMap
  try {
    const res = await LearnApi.getNodeRecommendations(nodeId, { force: options.force })
    const videos: StudyResource[] = (res.videos || []).map((v, idx) => ({
      kind: 'video',
      id: v.id,
      routeTo: `/video/${v.id}`,
      title: v.title,
      author: v.author?.nickname || v.author?.username || '匿名',
      meta: [formatDuration(v.duration), v.viewsCount ? `${v.viewsCount} 播放` : ''].filter(Boolean).join(' · '),
      description: v.semanticSummary || v.description || '（视频语义摘要正在生成）',
      tag: '视频',
      coverLabel: (v.title || '').slice(0, 12),
      coverTone: TONE_POOL[idx % TONE_POOL.length]
    }))
    const posts: StudyResource[] = (res.posts || []).map((p) => ({
      kind: 'post',
      id: p.id,
      routeTo: `/post/${p.id}`,
      title: p.title,
      author: p.author?.nickname || p.author?.username || '匿名',
      meta: p.viewsCount ? `${p.viewsCount} 阅读` : '',
      description: p.excerpt || '',
      tag: '帖子'
    }))
    // 把推荐结果合并到当前 doc，并写入缓存，确保切回这个节点时不重复请求
    const cached = nodeContentCache.value.get(nodeId)
    if (cached) {
      cached.videos = videos
      cached.posts = posts
      nodeContentCache.value.set(nodeId, cached)
    }
    if (aiNodeDoc.value && currentStudyNode.value?.id === nodeId) {
      aiNodeDoc.value = { ...aiNodeDoc.value, videos, posts }
    }
  } catch (err: any) {
    const e = new Map(nodeRecommendError.value)
    e.set(nodeId, String(err?.message || '推荐失败'))
    nodeRecommendError.value = e
  } finally {
    const remove = new Set(nodeRecommendLoading.value)
    remove.delete(nodeId)
    nodeRecommendLoading.value = remove
  }
}

// 进入新节点 + 内容已生成完 → 拉取推荐（仅在没有现成推荐时拉一次；force 走「换一批」）
watch(() => aiNodeDoc.value?.summary, (summary) => {
  if (!summary) return
  const node = currentStudyNode.value
  if (!node) return
  // 简单判定：doc 已有 summary（M2 流程 final 阶段完成）且 doc.videos 为空时就拉一次
  if ((aiNodeDoc.value?.videos?.length || 0) === 0 && (aiNodeDoc.value?.posts?.length || 0) === 0) {
    fetchNodeRecommendations(node.id).catch(() => undefined)
  }
})

function openRecommendation(item: StudyResource) {
  if (!item.routeTo) return
  // 用现有 router push；router 已通过 import 注入到组件
  router.push(item.routeTo).catch(() => undefined)
}

async function refreshRecommendations() {
  const node = currentStudyNode.value
  if (!node) return
  await fetchNodeRecommendations(node.id, { force: true })
}

// 代码块"解释"状态：每个 code block 一份缓存（annotated 版本 + loading）
const codeBlockAnnotations = ref<Map<string, { loading: boolean; annotated?: string; error?: string }>>(new Map())
async function explainCodeBlock(block: Extract<ContentBlock, { type: 'code' }>) {
  const current = codeBlockAnnotations.value.get(block.id)
  if (current?.loading) return
  if (current?.annotated) {
    // 已经解释过 —— 第二次点击折叠
    const next = new Map(codeBlockAnnotations.value)
    next.delete(block.id)
    codeBlockAnnotations.value = next
    return
  }
  const next = new Map(codeBlockAnnotations.value)
  next.set(block.id, { loading: true })
  codeBlockAnnotations.value = next
  try {
    const res = await AiApi.chat([
      {
        role: 'system',
        content: '你是一个耐心的代码讲解助手。请在用户提供的代码每一行（或每一个关键代码段）上加上简短的中文行内注释（使用对应语言的注释语法），不要重写代码，不要改变代码逻辑，只在原代码基础上插入注释。直接返回带注释的代码本体，使用 ``` 代码围栏包裹。'
      },
      {
        role: 'user',
        content: `请为下面这段 ${block.language || 'text'} 代码加上行内中文注释，帮助初学者理解：\n\n\`\`\`${block.language}\n${block.content}\n\`\`\``
      }
    ], undefined, 'chat')
    const reply = res?.text || ''
    const m = reply.match(/```[a-zA-Z0-9_+\-]*\n([\s\S]*?)```/)
    const annotated = (m?.[1] || String(reply)).trim()
    const after = new Map(codeBlockAnnotations.value)
    after.set(block.id, { loading: false, annotated })
    codeBlockAnnotations.value = after
  } catch (err: any) {
    const after = new Map(codeBlockAnnotations.value)
    after.set(block.id, { loading: false, error: err?.message || '解释生成失败' })
    codeBlockAnnotations.value = after
  }
}
async function copyCode(content: string) {
  try {
    await navigator.clipboard.writeText(content)
    ui.toast('已复制', 'success')
  } catch { ui.toast('复制失败', 'error') }
}

// ──────── 嵌套"再解释"：用户在代码/正文中选中文本 → 浮按钮 → AI 在原位展开二级解释 ────────
type NestedExplain = { id: string; selectedText: string; loading: boolean; content: string; error?: string; createdAt: number }
const nestedExplanations = ref<Map<string, NestedExplain[]>>(new Map())
const selectionTool = ref<{ x: number; y: number; text: string; parentKey: string; contextSnippet: string } | null>(null)

function clearSelectionTool() { selectionTool.value = null }

function onStudyMouseUp(ev: MouseEvent) {
  // 短暂延迟让 selection 在 click-on-button 之后才被清掉
  setTimeout(() => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) { clearSelectionTool(); return }
    const text = sel.toString().trim()
    if (text.length < 2 || text.length > 80) { clearSelectionTool(); return }
    // 找最近的 data-explain-parent 祖先
    const target = ev.target as HTMLElement | null
    let cur: HTMLElement | null = target
    let parentKey = ''
    let parentEl: HTMLElement | null = null
    while (cur) {
      const k = cur.getAttribute && cur.getAttribute('data-explain-parent')
      if (k) { parentKey = k; parentEl = cur; break }
      cur = cur.parentElement
    }
    if (!parentKey || !parentEl) { clearSelectionTool(); return }
    // 上下文片段：选中所在的祖先块的可见文本（截断到 1500 字内）
    const ctxFull = (parentEl.innerText || '').replace(/\s+/g, ' ').trim()
    const contextSnippet = ctxFull.slice(0, 1500)
    // 浮按钮放在 selection rect 的右上角
    const range = sel.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    selectionTool.value = {
      x: rect.right + 6,
      y: Math.max(8, rect.top - 6),
      text,
      parentKey,
      contextSnippet
    }
  }, 10)
}

async function triggerNestedExplain() {
  const t = selectionTool.value
  if (!t) return
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const entry: NestedExplain = { id, selectedText: t.text, loading: true, content: '', createdAt: Date.now() }
  const list = nestedExplanations.value.get(t.parentKey) || []
  const next = new Map(nestedExplanations.value)
  next.set(t.parentKey, [...list, entry])
  nestedExplanations.value = next
  clearSelectionTool()
  try {
    const res = await AiApi.chat([
      {
        role: 'system',
        content:
          '你是 Kapibala 学习助手。用户在学习内容中选中了一小段文本（可能是一个术语、一段代码、一个公式片段），请用通俗、有结构的中文进一步讲解这段文本的含义、原理或用法。\n' +
          '输出要求：\n' +
          '- 直接给答案，不要寒暄、不要重复原文\n' +
          '- 使用 GFM Markdown：粗体、列表、行内代码、$公式$、必要时三反引号代码块、必要时 ```mermaid\n' +
          '- 字数 150-400 字\n' +
          '- 结构建议：①一句话直答 ②原理/机制 ③具体例子或对比 ④进一步可追问的方向\n' +
          '- 不要编造不确定的事实'
      },
      {
        role: 'user',
        content: [
          '我在学习内容中选中了下面一段文本，请进一步解释。',
          '',
          '【选中文本】',
          entry.selectedText,
          '',
          '【出现的上下文（用于消歧义）】',
          t.contextSnippet
        ].join('\n')
      }
    ], undefined, 'chat')
    const replyText = res?.text || ''
    const fence = replyText.match(/```(?:\w+)?\n([\s\S]*?)```/)
    // 这里不去 strip 围栏 —— 整段 markdown 都保留，MarkdownText 会正常渲染代码块
    const after = new Map(nestedExplanations.value)
    const arr = (after.get(t.parentKey) || []).map((e) => e.id === id ? { ...e, loading: false, content: replyText || (fence?.[1] || '').trim() || '（AI 没有给出有效解释）' } : e)
    after.set(t.parentKey, arr)
    nestedExplanations.value = after
  } catch (err: any) {
    const after = new Map(nestedExplanations.value)
    const arr = (after.get(t.parentKey) || []).map((e) => e.id === id ? { ...e, loading: false, error: err?.message || '解释失败' } : e)
    after.set(t.parentKey, arr)
    nestedExplanations.value = after
  }
}

function dismissNestedExplain(parentKey: string, id: string) {
  const after = new Map(nestedExplanations.value)
  const arr = (after.get(parentKey) || []).filter((e) => e.id !== id)
  if (arr.length) after.set(parentKey, arr)
  else after.delete(parentKey)
  nestedExplanations.value = after
}

function nestedExplainsFor(parentKey: string): NestedExplain[] {
  return nestedExplanations.value.get(parentKey) || []
}
const studyNodePendingInfo = computed(() => {
  const id = currentStudyNode.value?.id
  if (!id) return null
  if (nodeContentCache.value.has(id)) return null
  return getNodePendingInfo(id)
})

// ──────── Quiz（测验：用户主动点按钮触发） ────────
// M4 起：仅 short 简答题 / code 代码题
type QuizCodeTestCase = { input: string; expectedOutput: string; description?: string; hidden?: boolean }
type QuizQuestion =
  | { id: string; type: 'short'; prompt: string }
  | { id: string; type: 'code'; prompt: string; language: 'python' | 'javascript'; starterCode: string; testCases: QuizCodeTestCase[] }
type QuizTestResult = { index: number; passed: boolean; actualOutput?: string; error?: string; hidden?: boolean; description?: string }
type QuizBreakdown = {
  questionId: string
  type: string
  correct: boolean
  partial?: number
  userAnswer: any
  explanation?: string
  referenceAnswer?: string
  testReport?: { total: number; passed: number; failed: number; hiddenPassed: number; hiddenTotal: number }
}
type QuizAnswer = {
  // short
  text?: string
  // code
  code?: string
  testResults?: QuizTestResult[]
  running?: boolean
  runError?: string
}
type QuizState = {
  loading: boolean
  generating: boolean
  submitting: boolean
  questions: QuizQuestion[]
  answers: Record<string, QuizAnswer>
  result: { score: number; passed: boolean; passScore: number; breakdown: QuizBreakdown[] } | null
  error?: string
  startedAt?: number
}
const quizStates = ref<Map<string, QuizState>>(new Map())
function getQuizState(nodeId: string): QuizState {
  return quizStates.value.get(nodeId) || {
    loading: false, generating: false, submitting: false,
    questions: [], answers: {}, result: null
  }
}
function setQuizState(nodeId: string, patch: Partial<QuizState>) {
  const cur = getQuizState(nodeId)
  const next = new Map(quizStates.value)
  next.set(nodeId, { ...cur, ...patch })
  quizStates.value = next
}
const currentQuiz = computed<QuizState | null>(() => {
  const id = currentStudyNode.value?.id
  return id ? getQuizState(id) : null
})
// 把后端返回的题目预填入 answers（code 题用 starterCode 作为初始 code）
function buildInitialQuizAnswers(questions: QuizQuestion[]): Record<string, QuizAnswer> {
  const out: Record<string, QuizAnswer> = {}
  for (const q of questions) {
    if (q.type === 'code') {
      out[q.id] = { code: q.starterCode || '' }
    } else {
      out[q.id] = { text: '' }
    }
  }
  return out
}

async function loadOrGenerateQuiz(forceRegen = false) {
  const nodeId = currentStudyNode.value?.id
  if (!nodeId) return
  const cur = getQuizState(nodeId)
  if (cur.generating || cur.loading) return
  if (forceRegen) {
    setQuizState(nodeId, { generating: true, error: undefined, result: null, answers: {}, questions: [], startedAt: Date.now() })
    try {
      const res = await LearnApi.generateNodeQuiz(nodeId)
      const qs = res.questions as unknown as QuizQuestion[]
      setQuizState(nodeId, { generating: false, questions: qs, answers: buildInitialQuizAnswers(qs), startedAt: Date.now() })
      warmQuizRuntimes(qs)
    } catch (e: any) {
      setQuizState(nodeId, { generating: false, error: e?.message || '生成失败' })
    }
    return
  }
  // 没有 forceRegen：先尝试加载已存在的题目，没有的话再生成
  setQuizState(nodeId, { loading: true, error: undefined, answers: {}, result: null })
  try {
    const existing = await LearnApi.getNodeQuiz(nodeId)
    const qs = existing.questions as unknown as QuizQuestion[]
    setQuizState(nodeId, { loading: false, questions: qs, answers: buildInitialQuizAnswers(qs), startedAt: Date.now() })
    warmQuizRuntimes(qs)
  } catch {
    setQuizState(nodeId, { loading: false, generating: true })
    try {
      const res = await LearnApi.generateNodeQuiz(nodeId)
      const qs = res.questions as unknown as QuizQuestion[]
      setQuizState(nodeId, { generating: false, questions: qs, answers: buildInitialQuizAnswers(qs), startedAt: Date.now() })
      warmQuizRuntimes(qs)
    } catch (e: any) {
      setQuizState(nodeId, { generating: false, error: e?.message || '生成失败' })
    }
  }
}
function setQuizShortAnswer(nodeId: string, qid: string, text: string) {
  const st = getQuizState(nodeId)
  const cur = st.answers[qid] || {}
  setQuizState(nodeId, { answers: { ...st.answers, [qid]: { ...cur, text } } })
}
function setQuizCodeAnswer(nodeId: string, qid: string, code: string) {
  const st = getQuizState(nodeId)
  const cur = st.answers[qid] || {}
  setQuizState(nodeId, { answers: { ...st.answers, [qid]: { ...cur, code } } })
}

async function runQuizCodeQuestion(qid: string) {
  const nodeId = currentStudyNode.value?.id
  if (!nodeId) return
  const st = getQuizState(nodeId)
  const q = st.questions.find((qq) => qq.id === qid)
  if (!q || q.type !== 'code') return
  const ans = st.answers[qid] || {}
  if (ans.running) return
  const code = ans.code ?? q.starterCode ?? ''
  if (!code.trim()) { ui.toast('请先填写代码再运行', 'info'); return }
  setQuizState(nodeId, { answers: { ...st.answers, [qid]: { ...ans, code, running: true, runError: undefined, testResults: undefined } } })
  try {
    // 懒加载执行器，避免首屏多打包
    const mod = await import('@/utils/quiz-runner')
    const results = await mod.runCodeTests({
      language: q.language,
      code,
      testCases: q.testCases || [],
      timeoutMsPerCase: 5000
    })
    const stNow = getQuizState(nodeId)
    setQuizState(nodeId, {
      answers: {
        ...stNow.answers,
        [qid]: { ...(stNow.answers[qid] || {}), code, running: false, testResults: results }
      }
    })
  } catch (err: any) {
    const stNow = getQuizState(nodeId)
    setQuizState(nodeId, {
      answers: {
        ...stNow.answers,
        [qid]: { ...(stNow.answers[qid] || {}), running: false, runError: err?.message || '运行失败' }
      }
    })
  }
}

// 进入测验时预热运行时（用户进入页面就开始懒加载，避免首次点 RUN 等很久）
async function warmQuizRuntimes(questions: QuizQuestion[]) {
  const needPython = questions.some((q) => q.type === 'code' && q.language === 'python')
  const needJs = questions.some((q) => q.type === 'code' && q.language === 'javascript')
  if (!needPython && !needJs) return
  try {
    const mod = await import('@/utils/quiz-runner')
    if (needPython) mod.warmupRuntime('python').catch(() => undefined)
    if (needJs) mod.warmupRuntime('javascript').catch(() => undefined)
  } catch { /* swallow */ }
}

async function submitQuiz() {
  const nodeId = currentStudyNode.value?.id
  if (!nodeId) return
  const st = getQuizState(nodeId)
  if (st.submitting || !st.questions.length) return
  // 校验：每题都至少有作答
  for (let i = 0; i < st.questions.length; i++) {
    const q = st.questions[i]
    const a = st.answers[q.id]
    if (q.type === 'short') {
      if (!a?.text?.trim()) { ui.toast(`第 ${i + 1} 题（简答题）未作答`, 'info'); return }
    } else {
      if (!a?.code?.trim()) { ui.toast(`第 ${i + 1} 题（代码题）未填写代码`, 'info'); return }
      if (!a.testResults?.length) { ui.toast(`第 ${i + 1} 题请先点「运行测试」`, 'info'); return }
    }
  }
  setQuizState(nodeId, { submitting: true })
  try {
    const durationMs = st.startedAt ? Date.now() - st.startedAt : undefined
    const res = await LearnApi.submitQuizAttempt(nodeId, {
      answers: st.questions.map((q) => {
        const a = st.answers[q.id] || {}
        if (q.type === 'short') {
          return { questionId: q.id, text: a.text }
        }
        return {
          questionId: q.id,
          code: a.code,
          testResults: (a.testResults || []).map((r) => ({
            index: r.index, passed: r.passed, actualOutput: r.actualOutput, error: r.error, hidden: r.hidden
          }))
        }
      }),
      durationMs
    })
    setQuizState(nodeId, { submitting: false, result: res })
    if (res.passed) ui.toast(`太棒了，${res.score} 分通过测验 🎉`, 'success')
    else ui.toast(`本次 ${res.score} 分，未达 ${res.passScore} 分及格线，可针对错题重做`, 'info')
  } catch (e: any) {
    setQuizState(nodeId, { submitting: false, error: e?.message || '提交失败' })
    ui.toast(e?.message || '测验提交失败', 'error')
  }
}
function resetQuiz() {
  const nodeId = currentStudyNode.value?.id
  if (!nodeId) return
  setQuizState(nodeId, { answers: {}, result: null, startedAt: Date.now() })
}
function findQuizBreakdown(qid: string): QuizBreakdown | null {
  const result = currentQuiz.value?.result
  if (!result) return null
  return result.breakdown.find((b) => b.questionId === qid) || null
}

// ──────── 互动 widget（节点内容里 widgetType 不是 none 时自动渲染） ────────
type WidgetState = {
  loading: boolean
  html?: string
  widgetType?: string
  error?: string
}
const widgetStates = ref<Map<string, WidgetState>>(new Map())
function getWidgetState(nodeId: string): WidgetState {
  return widgetStates.value.get(nodeId) || { loading: false }
}
function setWidgetState(nodeId: string, patch: Partial<WidgetState>) {
  const cur = getWidgetState(nodeId)
  const next = new Map(widgetStates.value)
  next.set(nodeId, { ...cur, ...patch })
  widgetStates.value = next
}
const currentWidget = computed<WidgetState | null>(() => {
  const id = currentStudyNode.value?.id
  return id ? getWidgetState(id) : null
})
const currentNodeWidgetType = computed<string>(() => {
  const wt = (studyDoc.value?.widgetType || 'none') as string
  return ['simulation', 'diagram', 'code', 'mindmap'].includes(wt) ? wt : 'none'
})
async function ensureWidgetForCurrentNode(force = false) {
  const node = currentStudyNode.value
  const wt = currentNodeWidgetType.value
  if (!node || wt === 'none') return
  const st = getWidgetState(node.id)
  if (st.loading) return
  if (!force && st.html) return
  const outline = studyDoc.value?.widgetOutline || {}
  const contextParts = [
    studyDoc.value?.subtitle,
    studyDoc.value?.overview,
    studyDoc.value?.sections?.slice(0, 2).map((s) => `${s.heading}: ${s.content.slice(0, 200)}`).join('\n')
  ].filter(Boolean).join('\n')
  setWidgetState(node.id, { loading: true, error: undefined, widgetType: wt })
  try {
    const res = await LearnApi.generateNodeWidget(node.id, {
      widgetType: wt as any,
      widgetOutline: outline as Record<string, unknown>,
      nodeContext: contextParts.slice(0, 1200)
    })
    setWidgetState(node.id, { loading: false, html: res.html, widgetType: res.widgetType })
  } catch (e: any) {
    setWidgetState(node.id, { loading: false, error: e?.message || '互动组件生成失败' })
  }
}

// 进入新学习节点时：自动触发 widget 生成（如果该节点有 widget 且尚未生成）
watch([() => currentStudyNode.value?.id, () => studyDoc.value?.widgetType], () => {
  if (viewMode.value !== 'study') return
  if (currentNodeWidgetType.value !== 'none') {
    ensureWidgetForCurrentNode(false)
  }
})

const sidebarContinueCards = computed(() => {
  const current = currentStudyNode.value
  const mains = mainNodes.value
  if (!mains.length) return []
  const currentIndex = current ? mains.findIndex((item) => item.id === current.id) : 0
  const list = [mains[currentIndex + 1], mains[currentIndex + 2]].filter(Boolean) as DisplayNode[]
  if (!list.length && currentIndex > 0 && mains[currentIndex - 1]) list.push(mains[currentIndex - 1])
  // 在 study 模式下，将当前节点的支线子节点也加入继续学习栏（支持主线和支线节点的子支线）
  if (viewMode.value === 'study' && current) {
    const branches = displayNodes.value.filter(
      (node) => node.type === 'branch' && node.parentId === current.id && !node.done
    )
    for (const b of branches) {
      if (!list.some((item) => item.id === b.id)) list.push(b)
    }
    // 如果当前是支线节点，也显示其父节点的其他未完成支线（同级支线）
    if (current.type === 'branch' && current.parentId) {
      const siblings = displayNodes.value.filter(
        (node) => node.type === 'branch' && node.parentId === current.parentId && node.id !== current.id && !node.done
      )
      for (const s of siblings) {
        if (!list.some((item) => item.id === s.id)) list.push(s)
      }
    }
  }
  return list
})

const svgViewBox = computed(() => '-520 40 1040 910')
const svgTransform = computed(() => `translate(${treeOffset.value.x} ${treeOffset.value.y}) scale(${treeScale.value})`)
const isLightTheme = computed(() => ui.themeMode === 'light')
const treeStrokePalette = computed(() => ({
  mainEdge: isLightTheme.value ? 'rgba(91,171,110,.58)' : 'rgba(105,193,127,.48)',
  branchEdge: isLightTheme.value ? 'rgba(201,120,82,.52)' : 'rgba(240,198,113,.56)',
  miniMainEdge: isLightTheme.value ? 'rgba(91,171,110,.46)' : 'rgba(109,193,128,.46)',
  miniBranchEdge: isLightTheme.value ? 'rgba(201,120,82,.42)' : 'rgba(240,198,113,.48)',
  miniTrunk: isLightTheme.value ? 'rgba(112,101,89,.18)' : 'rgba(255,255,255,.12)',
  miniLabel: isLightTheme.value ? 'rgba(111,103,95,.78)' : 'rgba(255,240,228,.72)',
  currentStroke: isLightTheme.value ? '#c97852' : '#f0b56d'
}))

function edgeStroke(type: 'main' | 'branch') {
  return type === 'main' ? treeStrokePalette.value.mainEdge : treeStrokePalette.value.branchEdge
}

function miniEdgeStroke(type: 'main' | 'branch') {
  return type === 'main' ? treeStrokePalette.value.miniMainEdge : treeStrokePalette.value.miniBranchEdge
}

function miniNodeFill(node: DisplayNode) {
  if (node.type === 'branch') {
    return isLightTheme.value
      ? (node.done ? 'rgba(245,218,195,.95)' : 'rgba(255,247,240,.7)')
      : (node.done ? 'rgba(103,72,24,.8)' : 'rgba(60,44,18,.45)')
  }
  if (node.status === 'done') return isLightTheme.value ? 'rgba(200,235,208,.95)' : 'rgba(38,90,48,.85)'
  if (node.status === 'active') return isLightTheme.value ? 'rgba(220,243,225,.95)' : 'rgba(35,75,44,.8)'
  // next/locked: 浅色
  return isLightTheme.value ? 'rgba(245,250,246,.5)' : 'rgba(25,45,30,.35)'
}

function miniNodeStroke(node: DisplayNode) {
  if (node.id === currentStudyNode.value?.id) return treeStrokePalette.value.currentStroke
  if (node.type === 'branch') {
    return isLightTheme.value
      ? (node.done ? 'rgba(180,95,55,.65)' : 'rgba(201,120,82,.35)')
      : (node.done ? 'rgba(240,198,113,.85)' : 'rgba(200,165,90,.4)')
  }
  if (node.status === 'done') return isLightTheme.value ? 'rgba(60,145,80,.7)' : 'rgba(100,210,125,.85)'
  if (node.status === 'active') return isLightTheme.value ? 'rgba(72,160,95,.75)' : 'rgba(100,208,125,.9)'
  // next/locked: 浅色
  return isLightTheme.value ? 'rgba(91,171,110,.25)' : 'rgba(95,178,115,.3)'
}

function nodePalette(node: DisplayNode) {
  if (node.type === 'branch') {
    return isLightTheme.value
      ? {
          fill: node.done ? 'rgba(245,218,195,.98)' : 'rgba(255,247,240,.88)',
          stroke: node.done ? 'rgba(180,95,55,.68)' : 'rgba(201,120,82,.38)',
          text: node.done ? '#5a3318' : '#9e7a5c',
          sub: node.done ? '#8a5530' : '#bfa07a'
        }
      : {
          fill: node.done ? 'rgba(103,72,24,.78)' : 'rgba(60,44,18,.5)',
          stroke: node.done ? 'rgba(240,198,113,.85)' : 'rgba(200,165,90,.45)',
          text: node.done ? '#fff1d4' : 'rgba(255,241,212,.6)',
          sub: node.done ? '#e9c98c' : 'rgba(200,170,110,.6)'
        }
  }
  // 已完成：深色饱和，明确表示已掌握
  if (node.status === 'done') {
    return isLightTheme.value
      ? {
          fill: 'rgba(200,235,208,.98)',
          stroke: 'rgba(60,145,80,.72)',
          text: '#1e4028',
          sub: '#3d7a4d'
        }
      : {
          fill: 'rgba(38,90,48,.82)',
          stroke: 'rgba(100,210,125,.88)',
          text: '#edfff0',
          sub: '#8edda0'
        }
  }
  // 当前学习：中等饱和度，突出显示
  if (node.status === 'active') {
    return isLightTheme.value
      ? {
          fill: 'rgba(220,243,225,.98)',
          stroke: 'rgba(72,160,95,.78)',
          text: '#264d30',
          sub: '#4a8a5a'
        }
      : {
          fill: 'rgba(35,75,44,.8)',
          stroke: 'rgba(100,208,125,.92)',
          text: '#f5fff5',
          sub: '#90e3a5'
        }
  }
  // next 和 locked：明显浅色，低透明度，表示未解锁
  if (node.status === 'next') {
    return isLightTheme.value
      ? {
          fill: 'rgba(240,248,242,.7)',
          stroke: 'rgba(91,171,110,.35)',
          text: 'rgba(49,88,58,.55)',
          sub: 'rgba(104,149,111,.5)'
        }
      : {
          fill: 'rgba(28,52,33,.45)',
          stroke: 'rgba(95,178,115,.4)',
          text: 'rgba(241,255,241,.5)',
          sub: 'rgba(143,211,158,.45)'
        }
  }
  // locked：最浅，几乎透明
  return isLightTheme.value
    ? {
        fill: 'rgba(245,250,246,.5)',
        stroke: 'rgba(91,171,110,.22)',
        text: 'rgba(49,88,58,.4)',
        sub: 'rgba(104,149,111,.35)'
      }
    : {
        fill: 'rgba(25,45,30,.32)',
        stroke: 'rgba(95,178,115,.28)',
        text: 'rgba(241,255,241,.35)',
        sub: 'rgba(143,211,158,.3)'
      }
}

function nodeSize(node: DisplayNode) {
  return { width: node.type === 'branch' ? 172 : 182, height: 62 }
}

function edgePath(parent: DisplayNode, child: DisplayNode) {
  const startX = parent.x
  const startY = parent.y + nodeSize(parent).height / 2
  if (child.type === 'main') {
    const endX = child.x
    const endY = child.y - nodeSize(child).height / 2
    const midY = (startY + endY) / 2
    return `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}`
  }
  const endX = child.x + (child.side === 'left' ? nodeSize(child).width / 2 : -nodeSize(child).width / 2)
  const endY = child.y
  const cp1X = child.side === 'left' ? -56 : 56
  const cp2X = child.side === 'left' ? endX + 42 : endX - 42
  return `M ${startX} ${parent.y} C ${cp1X} ${parent.y}, ${cp2X} ${endY}, ${endX} ${endY}`
}

const edges = computed(() => {
  const list: Array<{ from: DisplayNode; to: DisplayNode; type: 'main' | 'branch' }> = []
  mainNodes.value.forEach((node, index) => {
    if (index === 0) return
    list.push({ from: mainNodes.value[index - 1], to: node, type: 'main' })
  })
  displayNodes.value.filter((node) => node.type === 'branch' && node.parentId).forEach((node) => {
    const parent = displayNodes.value.find((item) => item.id === node.parentId)
    if (parent) list.push({ from: parent, to: node, type: 'branch' })
  })
  return list
})

function heatClass(value: number) {
  if (value >= 4) return 'lv4'
  if (value === 3) return 'lv3'
  if (value === 2) return 'lv2'
  if (value === 1) return 'lv1'
  return 'off'
}

function applyTrackLocalState(source: ApiLearnTrack[]) {
  return source
    .filter((track) => !deletedTrackIds.value.includes(track.id))
    .map((track) => {
      if (!restartedTrackIds.value.includes(track.id)) return track
      return {
        ...track,
        progress: 0,
        nodes: track.nodes.map((node) => ({ ...node, done: false }))
      }
    })
}

function setInitialPathCards() {
  pathCards.value = tracks.value.map((track, index) => ({
    id: track.id,
    title: track.title,
    subtitle: track.description || `AI 生成 · ${track.nodes.filter((item) => !item.parentId).length} 阶段`,
    progress: track.progress,
    active: track.id === currentTrackId.value || (!currentTrackId.value && index === 0)
  }))
}

// 草案卡片：首次对话发出后即生成，确认前一直显示在左侧列表顶部
const draftPathCard = computed<PathCard | null>(() => {
  if (!planMessages.value.length && !planDraft.value) return null
  let title = ''
  if (planDraft.value?.title) title = planDraft.value.title
  else {
    const firstUser = planMessages.value.find((m) => m.role === 'user')
    title = firstUser?.content?.trim().slice(0, 16) || '新目标草稿'
  }
  let subtitle = ''
  if (planDraft.value) subtitle = `草稿 · ${planDraft.value.nodes.length} 节点 · 待确认`
  else subtitle = `草稿 · ${planMessages.value.length} 轮对话`
  return {
    id: DRAFT_PATH_CARD_ID,
    title,
    subtitle,
    progress: 0,
    active: viewMode.value === 'chat',
    isDraft: true
  }
})

const allPathCards = computed<PathCard[]>(() => {
  const cards: PathCard[] = []
  if (draftPathCard.value) cards.push(draftPathCard.value)
  for (const card of pathCards.value) {
    cards.push({ ...card, active: !draftPathCard.value?.active && card.active })
  }
  return cards
})

function syncPreviewAndLearning() {
  if (!displayNodes.value.length) return
  if (!previewNodeId.value || !displayNodes.value.some((item) => item.id === previewNodeId.value)) {
    previewNodeId.value = displayNodes.value.find((item) => item.status === 'active')?.id || displayNodes.value[0].id
  }
  if (!learningNodeId.value || !displayNodes.value.some((item) => item.id === learningNodeId.value)) {
    learningNodeId.value = previewNodeId.value
  }
}

function centerTree() {
  treeScale.value = 1
  treeOffset.value = { x: 0, y: 0 }
}

async function loadTracks(preferredId?: string) {
  loading.value = true
  try {
    const list = await LearnApi.tracks()
    // 最新生成的目标排在最前（后端按 orderIndex asc 返回，反转后最新在前）
    const reversed = list.length ? [...list].reverse() : [fallbackTrack]
    tracks.value = applyTrackLocalState(reversed)
  } catch (error: any) {
    tracks.value = applyTrackLocalState([fallbackTrack])
    ui.toast(error?.message || '学习路径加载失败，已使用默认示例', 'error')
  } finally {
    loading.value = false
  }

  currentTrackId.value = preferredId || currentTrackId.value || tracks.value[0]?.id || ''
  setInitialPathCards()
  pathCards.value = pathCards.value.map((item) => ({ ...item, active: item.id === currentTrackId.value }))
  syncPreviewAndLearning()
  if (!tracks.value.length) viewMode.value = 'chat'
  await nextTick()
  centerTree()
}

function openPreview(nodeId: string) {
  previewNodeId.value = nodeId
  previewVisible.value = true
  inlineAiVisible.value = false
  if (viewMode.value !== 'study') viewMode.value = 'tree'
}

function closePreview() {
  previewVisible.value = false
}

function openInlineAi(nodeId?: string) {
  inlineAiNodeId.value = nodeId || focusNode.value?.id || ''
  if (!inlineAiNodeId.value) return
  inlineAiVisible.value = true
  contextMenuVisible.value = false
  pathCardContextMenuVisible.value = false
}

function closeContextMenu() {
  contextMenuVisible.value = false
  pathCardContextMenuVisible.value = false
}

function onNodeRightClick(node: DisplayNode, event: MouseEvent) {
  event.preventDefault()
  previewNodeId.value = node.id
  contextNodeId.value = node.id
  const rect = svgWrap.value?.getBoundingClientRect()
  contextMenuPos.value = {
    x: event.clientX - (rect?.left || 0),
    y: event.clientY - (rect?.top || 0)
  }
  contextMenuVisible.value = true
  pathCardContextMenuVisible.value = false
  previewVisible.value = true
}

function onPathCardRightClick(card: PathCard, event: MouseEvent) {
  event.preventDefault()
  contextPathCardId.value = card.id
  const menuWidth = 196
  const menuHeight = card.isDraft ? 100 : 164
  pathCardContextMenuPos.value = {
    x: Math.min(event.clientX + 8, window.innerWidth - menuWidth),
    y: Math.min(event.clientY + 8, window.innerHeight - menuHeight)
  }
  pathCardContextMenuVisible.value = true
  contextMenuVisible.value = false
}

const contextPathCardIsDraft = computed(() => contextPathCardId.value === DRAFT_PATH_CARD_ID)
function deleteDraftCard() {
  // 草稿删除 = 重置规划对话状态（已有的 resetPlanConversation 会同步清 localStorage）
  resetPlanConversation()
  pathCardContextMenuVisible.value = false
  ui.toast('草稿已删除', 'success')
}

async function restartTrack(trackId?: string) {
  const targetId = trackId || contextPathCardId.value
  if (!targetId) return
  if (!restartedTrackIds.value.includes(targetId)) restartedTrackIds.value = [...restartedTrackIds.value, targetId]
  tracks.value = applyTrackLocalState(tracks.value)
  setInitialPathCards()
  syncPreviewAndLearning()
  closeContextMenu()
  ui.toast('已重置该学习目标进度，可重新开始学习', 'success')
  await nextTick()
  centerTree()
}

async function deleteTrack(trackId?: string) {
  const targetId = trackId || contextPathCardId.value
  if (!targetId) return
  // 真删（后端用户独立拥有了），fallback 是本地兜底 ID，不打接口
  const isLocalFallback = targetId === 'llm-practice-fallback'
  if (!isLocalFallback) {
    try {
      await LearnApi.deleteTrack(targetId)
    } catch (err: any) {
      ui.toast(err?.message || '删除失败', 'error')
      return
    }
  } else {
    // 仅 fallback 还沿用本地软删除，避免示例数据反复出现
    if (!deletedTrackIds.value.includes(targetId)) deletedTrackIds.value = [...deletedTrackIds.value, targetId]
  }
  tracks.value = tracks.value.filter((track) => track.id !== targetId)
  if (currentTrackId.value === targetId) currentTrackId.value = tracks.value[0]?.id || ''
  setInitialPathCards()
  syncPreviewAndLearning()
  previewVisible.value = !!tracks.value.length
  if (!tracks.value.length) viewMode.value = 'chat'
  closeContextMenu()
  ui.toast('该学习目标已删除', 'success')
  await nextTick()
  centerTree()
}

async function batchDeletePicked() {
  if (!pickedTrackIds.value.size) {
    ui.toast('请先勾选要删除的目标', 'info')
    return
  }
  const ids = Array.from(pickedTrackIds.value)
  const remoteIds = ids.filter((id) => id !== 'llm-practice-fallback')
  const localIds = ids.filter((id) => id === 'llm-practice-fallback')
  try {
    if (remoteIds.length) await LearnApi.batchDeleteTracks(remoteIds)
    for (const id of localIds) {
      if (!deletedTrackIds.value.includes(id)) deletedTrackIds.value = [...deletedTrackIds.value, id]
    }
  } catch (err: any) {
    ui.toast(err?.message || '批量删除失败', 'error')
    return
  }
  const removedSet = new Set(ids)
  tracks.value = tracks.value.filter((t) => !removedSet.has(t.id))
  if (currentTrackId.value && removedSet.has(currentTrackId.value)) {
    currentTrackId.value = tracks.value[0]?.id || ''
  }
  setInitialPathCards()
  syncPreviewAndLearning()
  previewVisible.value = !!tracks.value.length
  if (!tracks.value.length) viewMode.value = 'chat'
  pickedTrackIds.value = new Set()
  pickMode.value = false
  ui.toast(`已删除 ${ids.length} 个学习目标`, 'success')
}

function onCardDragStart(event: DragEvent, card: PathCard) {
  if (pickMode.value) return
  if (card.isDraft) { event.preventDefault(); return }
  dragTrackId.value = card.id
  event.dataTransfer?.setData('text/plain', card.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}
function onCardDragOver(event: DragEvent, card: PathCard) {
  if (!dragTrackId.value || card.isDraft) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dragOverTrackId.value = card.id
}
function onCardDragLeave(card: PathCard) {
  if (dragOverTrackId.value === card.id) dragOverTrackId.value = null
}
async function onCardDrop(_event: DragEvent, target: PathCard) {
  const sourceId = dragTrackId.value
  dragTrackId.value = null
  dragOverTrackId.value = null
  if (!sourceId || sourceId === target.id || target.isDraft) return
  // 真正的可拖排顺序就是 tracks（草稿是计算属性头部置顶，不在 tracks 里）
  const arr = [...tracks.value]
  const fromIdx = arr.findIndex((t) => t.id === sourceId)
  const toIdx = arr.findIndex((t) => t.id === target.id)
  if (fromIdx < 0 || toIdx < 0) return
  const [picked] = arr.splice(fromIdx, 1)
  arr.splice(toIdx, 0, picked)
  tracks.value = arr
  setInitialPathCards()
  // 持久化到后端（fallback 这个 id 不发，不属于服务端）
  const order = arr.map((t) => t.id).filter((id) => id !== 'llm-practice-fallback')
  if (order.length) {
    try { await LearnApi.reorderTracks(order) } catch (err: any) {
      ui.toast(err?.message || '排序保存失败', 'error')
    }
  }
}

function onCanvasMouseDown(event: MouseEvent) {
  if ((event.target as HTMLElement)?.closest('.learn-preview, .learn-context-menu, .learn-inline-ai')) return
  isDraggingCanvas.value = true
  dragStart.value = { x: event.clientX, y: event.clientY }
  treeOffsetStart.value = { ...treeOffset.value }
}

function onCanvasMouseMove(event: MouseEvent) {
  if (!isDraggingCanvas.value) return
  treeOffset.value = {
    x: treeOffsetStart.value.x + (event.clientX - dragStart.value.x),
    y: treeOffsetStart.value.y + (event.clientY - dragStart.value.y)
  }
}

function onCanvasMouseUp() {
  isDraggingCanvas.value = false
}

function onCanvasWheel(event: WheelEvent) {
  const delta = event.deltaY < 0 ? 0.08 : -0.08
  treeScale.value = Math.max(0.82, Math.min(1.32, Number((treeScale.value + delta).toFixed(2))))
}

async function switchTrack(card: PathCard) {
  // 草案卡片：直接切回对话视图继续完善
  if (card.isDraft || card.id === DRAFT_PATH_CARD_ID) {
    viewMode.value = 'chat'
    pathCards.value = pathCards.value.map((item) => ({ ...item, active: false }))
    await nextTick()
    scrollChatToBottom()
    return
  }
  currentTrackId.value = card.id
  pathCards.value = pathCards.value.map((item) => ({ ...item, active: item.id === card.id }))
  syncPreviewAndLearning()
  previewVisible.value = true
  viewMode.value = 'tree'
  await nextTick()
  centerTree()
}

async function fetchNodeContent(nodeId: string, options: { force?: boolean; silent?: boolean } = {}) {
  // silent=true：静默后台预生成，只写缓存，不动当前显示的 aiNodeDoc / loading 状态
  const silent = options.silent === true
  const setDoc = (next: StudyDoc | null) => { if (!silent) aiNodeDoc.value = next }
  // 命中内存缓存（同次会话），且不是强制重生成 —— 直接返回
  if (!options.force && nodeContentCache.value.has(nodeId)) {
    setDoc(nodeContentCache.value.get(nodeId)!)
    return
  }
  // 已经在后台生成中：复用同一次请求的等待（避免重复打 API）
  if (!options.force && nodeContentPending.value.has(nodeId)) {
    // 等待直到 pending 集合中移除该 id（轮询 200ms）
    await new Promise<void>((resolve) => {
      const check = () => {
        if (!nodeContentPending.value.has(nodeId)) resolve()
        else setTimeout(check, 200)
      }
      check()
    })
    if (nodeContentCache.value.has(nodeId)) {
      setDoc(nodeContentCache.value.get(nodeId)!)
    }
    return
  }
  const pendingSet = new Set(nodeContentPending.value)
  pendingSet.add(nodeId)
  nodeContentPending.value = pendingSet
  const startMap = new Map(nodeContentStartedAt.value)
  startMap.set(nodeId, Date.now())
  nodeContentStartedAt.value = startMap
  if (!silent) nodeContentLoading.value = true
  setDoc(null)
  const token = localStorage.getItem('kapibala.accessToken') || ''
  const url = `${getApiBase()}/learn/nodes/${nodeId}/content`
  // 优先使用 AI 总结的结构化摘要，其次用对话原文
  const summary = planSummary.value
    || (planMessages.value.length
      ? planMessages.value.map((m) => `${m.role === 'user' ? '用户' : 'AI'}: ${m.content}`).join('\n').slice(0, 600)
      : '')
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ conversationSummary: summary, force: options.force === true }),
      credentials: 'include'
    })
    if (!response.ok || !response.body) throw new Error('内容生成失败')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    // ── 构造初始空 doc 的工厂；outline 阶段就开始把 doc 注入 reactive ref，UI 渐进展示 ──
    const createEmptyDoc = (): StudyDoc => ({
      subtitle: '',
      overview: '',
      sections: [],
      summary: '',
      nextSteps: [],
      commonMistakes: [],
      deepDiveQuestions: [],
      deepDiveAnswers: {},
      widgetType: 'none',
      widgetOutline: {},
      paragraphs: [],
      bullets: [],
      steps: [],
      note: '',
      videos: [],
      posts: [],
      assistantHints: [
        `帮我总结${displayNodes.value.find((n) => n.id === nodeId)?.title || '本节点'}`,
        `为本节点生成测验题`,
        `扩展支线`
      ]
    })
    let doc: StudyDoc | null = null

    const applyOutline = (outline: any) => {
      doc = doc || createEmptyDoc()
      doc.subtitle = String(outline?.subtitle || '')
      doc.overview = String(outline?.overview || '')
      doc.deepDiveQuestions = Array.isArray(outline?.deepDiveQuestions)
        ? outline.deepDiveQuestions.map((q: any) => String(q)).slice(0, 8)
        : []
      const wt = outline?.widgetType
      doc.widgetType = (typeof wt === 'string' && ['simulation', 'diagram', 'code', 'mindmap', 'none'].includes(wt)) ? wt : 'none'
      doc.widgetOutline = (outline?.widgetOutline && typeof outline.widgetOutline === 'object') ? outline.widgetOutline : {}
      // 用 sectionPlans 创建占位 sections（content 留空，section 阶段陆续填）
      if (Array.isArray(outline?.sectionPlans)) {
        doc.sections = outline.sectionPlans.map((plan: any) => ({
          heading: String(plan?.heading || ''),
          content: '',
          keyPoints: []
        }))
      }
      setDoc({ ...doc, sections: [...doc.sections] })
    }

    // 字符级流式：section-delta 事件，把 delta 拼到对应 index 的 content
    const applySectionDelta = (index: number, delta: string) => {
      doc = doc || createEmptyDoc()
      while (doc.sections.length <= index) doc.sections.push({ heading: '', content: '', keyPoints: [] })
      const cur = doc.sections[index]
      doc.sections[index] = { ...cur, content: (cur.content || '') + String(delta || '') }
      setDoc({ ...doc, sections: [...doc.sections] })
    }

    const applySection = (index: number, section: any) => {
      doc = doc || createEmptyDoc()
      const normalized: StudySection = {
        heading: String(section?.heading || ''),
        // 优先使用累计的 content（流式接收），仅在 server 给出更长的 content 时才覆盖
        content: String(section?.content || ''),
        keyPoints: Array.isArray(section?.keyPoints) ? section.keyPoints.map((p: any) => String(p)) : []
      }
      while (doc.sections.length <= index) doc.sections.push({ heading: '', content: '', keyPoints: [] })
      const existing = doc.sections[index]
      // 若累计的 content 比 server 最终长，保留累计版（处理 SSE delta 比 final 文本完整的边角场景）
      const finalContent = normalized.content.length >= (existing.content?.length || 0) ? normalized.content : existing.content
      doc.sections[index] = { ...normalized, content: finalContent }
      setDoc({ ...doc, sections: [...doc.sections] })
    }

    const applyFinal = (final: any) => {
      doc = doc || createEmptyDoc()
      doc.summary = String(final?.summary || '')
      doc.commonMistakes = Array.isArray(final?.commonMistakes) ? final.commonMistakes.map((s: any) => String(s)) : []
      doc.nextSteps = Array.isArray(final?.nextSteps) ? final.nextSteps.map((s: any) => String(s)) : []
      doc.note = doc.summary
      setDoc({ ...doc, sections: [...doc.sections] })
    }

    const applyCached = (content: any) => {
      doc = createEmptyDoc()
      doc.subtitle = String(content?.subtitle || '')
      doc.overview = String(content?.overview || '')
      doc.summary = String(content?.summary || '')
      doc.note = doc.summary
      doc.sections = Array.isArray(content?.sections)
        ? content.sections.map((s: any) => ({
            heading: String(s?.heading || ''),
            content: String(s?.content || ''),
            keyPoints: Array.isArray(s?.keyPoints) ? s.keyPoints.map((p: any) => String(p)) : []
          }))
        : []
      doc.commonMistakes = Array.isArray(content?.commonMistakes) ? content.commonMistakes.map((s: any) => String(s)) : []
      doc.nextSteps = Array.isArray(content?.nextSteps) ? content.nextSteps.map((s: any) => String(s)) : []
      doc.deepDiveQuestions = Array.isArray(content?.deepDiveQuestions) ? content.deepDiveQuestions.map((q: any) => String(q)) : []
      doc.deepDiveAnswers = (content?.deepDiveAnswers && typeof content.deepDiveAnswers === 'object') ? content.deepDiveAnswers : {}
      const wt = content?.widgetType
      doc.widgetType = (typeof wt === 'string' && ['simulation', 'diagram', 'code', 'mindmap', 'none'].includes(wt)) ? wt : 'none'
      doc.widgetOutline = (content?.widgetOutline && typeof content.widgetOutline === 'object') ? content.widgetOutline : {}
      doc.bullets = doc.sections.flatMap((s) => s.keyPoints)
      doc.paragraphs = doc.sections.map((s) => s.content)
      setDoc({ ...doc, sections: [...doc.sections] })
    }

    let streamError = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event = JSON.parse(line.slice(6))
          if (event.error) { streamError = event.error; continue }
          if (event.stage === 'cached' && event.content) {
            applyCached(event.content)
          } else if (event.stage === 'outline' && event.outline) {
            applyOutline(event.outline)
          } else if (event.stage === 'section-delta' && typeof event.index === 'number' && typeof event.delta === 'string') {
            applySectionDelta(event.index, event.delta)
          } else if (event.stage === 'section-error' && typeof event.index === 'number') {
            streamError = streamError || (typeof event.error === 'string' ? event.error : '小节生成失败')
          } else if (event.stage === 'section' && typeof event.index === 'number' && event.section) {
            applySection(event.index, event.section)
          } else if (event.stage === 'final') {
            applyFinal(event)
          }
        } catch (e) { /* ignore non-JSON keepalives */ }
      }
    }

    if (streamError) throw new Error(streamError)

    // TS 在闭包里赋值给外层 let 时不会窄化类型，这里显式断言一次
    const finalDoc = doc as StudyDoc | null
    if (finalDoc) {
      finalDoc.paragraphs = finalDoc.sections.map((s) => s.content)
      finalDoc.bullets = finalDoc.sections.flatMap((s) => s.keyPoints)
      nodeContentCache.value.set(nodeId, finalDoc)
      setDoc({ ...finalDoc, sections: [...finalDoc.sections] })
    }
  } catch (error: any) {
    // fall back to generic doc
    setDoc(null)
  } finally {
    if (!silent) nodeContentLoading.value = false
    const started = nodeContentStartedAt.value.get(nodeId)
    if (started) {
      const duration = Date.now() - started
      // 仅记录"看起来正常"的样本：低于 5s 或超过 3min 的丢弃
      if (duration > 5_000 && duration < 180_000) {
        recentContentDurations.value = [duration, ...recentContentDurations.value].slice(0, 5)
      }
    }
    const pendingNext = new Set(nodeContentPending.value)
    pendingNext.delete(nodeId)
    nodeContentPending.value = pendingNext
    const startNext = new Map(nodeContentStartedAt.value)
    startNext.delete(nodeId)
    nodeContentStartedAt.value = startNext
  }
}

async function startLearning(nodeId?: string) {
  const targetId = nodeId || previewNode.value?.id || focusNode.value?.id
  if (!targetId) return
  // 解锁检查：只有已解锁的节点才能进入学习
  const targetNode = displayNodes.value.find((n) => n.id === targetId)
  if (targetNode && targetNode.status === 'locked') {
    ui.toast('请先完成前一个节点后解锁此节点', 'error')
    return
  }
  learningNodeId.value = targetId
  previewNodeId.value = targetId
  viewMode.value = 'study'
  previewVisible.value = false
  // fetch AI-generated content for this node
  fetchNodeContent(targetId)
}

function exitStudy() {
  viewMode.value = 'tree'
  previewVisible.value = true
}

async function completeNode(nodeId?: string) {
  const targetId = nodeId || currentStudyNode.value?.id
  if (!targetId) return
  try {
    await LearnApi.completeNode(targetId)
    ui.toast('已完成当前节点，下一节已解锁 🎉', 'success')
    await loadTracks(currentTrackId.value)
    loadHeatmap()
    previewNodeId.value = targetId
    learningNodeId.value = targetId
    // 完成后自动预生成下一个节点的内容（后台不阻塞）
    const mains = mainNodes.value
    const currentIdx = mains.findIndex((n) => n.id === targetId)
    const nextNode = mains[currentIdx + 1]
    if (nextNode && !nodeContentCache.value.has(nextNode.id)) {
      // 后台预生成，不阻塞当前流程
      fetchNodeContent(nextNode.id, { silent: true }).catch(() => {})
    }
  } catch (error: any) {
    ui.toast(error?.message || '节点完成失败', 'error')
  }
}

// ── 未完成的规划对话持久化（避免离开页面 / 刷新后丢失）──
const PLAN_DRAFT_STORAGE_KEY = 'kapibala.learn.planDraftConversation.v1'

function savePlanConversationToStorage() {
  try {
    if (!planMessages.value.length && !planOriginalPrompt.value && !planDraft.value) {
      localStorage.removeItem(PLAN_DRAFT_STORAGE_KEY)
      return
    }
    localStorage.setItem(PLAN_DRAFT_STORAGE_KEY, JSON.stringify({
      messages: planMessages.value,
      originalPrompt: planOriginalPrompt.value,
      draft: planDraft.value,
      ready: planReady.value,
      summary: planSummary.value,
      lockedTitles: Array.from(lockedNodeTitles.value)
    }))
  } catch { /* 忽略配额/隐私模式异常 */ }
}

function restorePlanConversationFromStorage() {
  try {
    const raw = localStorage.getItem(PLAN_DRAFT_STORAGE_KEY)
    if (!raw) return
    const data = JSON.parse(raw)
    if (Array.isArray(data?.messages)) planMessages.value = data.messages
    if (typeof data?.originalPrompt === 'string') planOriginalPrompt.value = data.originalPrompt
    if (data?.draft) planDraft.value = data.draft
    if (typeof data?.ready === 'boolean') planReady.value = data.ready
    if (typeof data?.summary === 'string') planSummary.value = data.summary
    if (Array.isArray(data?.lockedTitles)) lockedNodeTitles.value = new Set(data.lockedTitles)
  } catch { /* 损坏的数据直接忽略 */ }
}

function resetPlanConversation() {
  planMessages.value = []
  planOriginalPrompt.value = ''
  planDraft.value = null
  planReady.value = false
  planSummary.value = ''
  lockedNodeTitles.value = new Set()
  chatInput.value = ''
  try { localStorage.removeItem(PLAN_DRAFT_STORAGE_KEY) } catch { /* noop */ }
}

function scrollChatToBottom() {
  nextTick(() => {
    if (chatMsgsRef.value) {
      chatMsgsRef.value.scrollTop = chatMsgsRef.value.scrollHeight
    }
  })
}

async function sendPlanMessage() {
  if (hasPendingAttachments.value) {
    ui.toast('附件还在处理中，请稍候…', 'info')
    return
  }
  const content = chatInput.value.trim()
  // 允许只发附件、不写文字（此时合成一句默认提示）
  const attachmentsToSend = readyAttachmentsForApi.value
  const hasAttachments = attachmentsToSend.length > 0
  if (!content && !hasAttachments) return
  if (generatingTrack.value || confirmingTrack.value || isStreaming.value) return

  const userText = content || '请基于我上传的文件帮我规划学习路径。'
  // 在显示给 AI 的消息体里附带一行 "[已附 N 个文件]" 提示，便于用户看到
  const displayedContent = hasAttachments
    ? `${userText}\n\n[已附文件：${attachmentsToSend.map((a) => a.filename || a.kind).join('、')}]`
    : userText
  const nextMessages: PlanMessage[] = [...planMessages.value, { role: 'user', content: displayedContent }]
  planMessages.value = nextMessages
  chatInput.value = ''
  // 发送后清空附件区
  planAttachments.value = []
  generatingTrack.value = true
  isStreaming.value = true
  streamingReply.value = ''
  scrollChatToBottom()
  const token = localStorage.getItem('kapibala.accessToken') || ''
  const url = `${getApiBase()}/learn/tracks/propose/stream`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        messages: nextMessages,
        lockedNodes: lockedNodesForApi.value.map((node) => ({
          title: node.title,
          description: node.description,
          kind: node.kind,
          level: node.level
        })),
        attachments: attachmentsToSend
      }),
      credentials: 'include'
    })
    if (!response.ok || !response.body) throw new Error(`请求失败: ${response.status}`)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let finalPlan: LearnPlanDraft | null = null
    let finalReply = ''
    let finalOriginalPrompt = ''
    let finalReady = false
    let finalSummary = ''
    let finalOptions: string[] = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        try {
          const event = JSON.parse(line.slice(6))
          if (event.delta) {
            streamingReply.value += event.delta
            scrollChatToBottom()
          }
          if (event.done) {
            finalPlan = event.plan || null
            finalReply = event.reply || extractStreamingReplyText(streamingReply.value)
            finalOriginalPrompt = event.originalPrompt || ''
            finalReady = event.ready === true
            finalSummary = event.summary || ''
            finalOptions = Array.isArray(event.options) ? event.options : []
          }
          if (event.error) throw new Error(event.error)
        } catch (e) { /* ignore parse errors */ }
      }
    }
    if (!planOriginalPrompt.value) planOriginalPrompt.value = finalOriginalPrompt || nextMessages[0]?.content || ''
    planDraft.value = finalPlan
    planReady.value = finalReady
    planSummary.value = finalSummary || planSummary.value
    // 清掉已经不在新草案中的锁定 title（AI 若按要求保留过则不会丢）
    if (finalPlan) {
      const titles = new Set(finalPlan.nodes.map((n) => n.title))
      const next = new Set<string>()
      for (const t of lockedNodeTitles.value) {
        if (titles.has(t)) next.add(t)
      }
      lockedNodeTitles.value = next
    }
    const baseReply = finalReply || extractStreamingReplyText(streamingReply.value)
    let displayReply = baseReply
    let displayOptions = finalOptions
    // 后端没给 options 时，兜底从正文解析内联选项并剥离枚举，保证选择项始终是按钮
    if (!displayOptions.length) {
      const parsed = parseInlineOptions(baseReply)
      if (parsed.options.length) {
        displayReply = parsed.text
        displayOptions = parsed.options
      }
    }
    planMessages.value = [
      ...nextMessages,
      {
        role: 'assistant',
        content: displayReply,
        options: displayOptions.length ? displayOptions : undefined
      }
    ]
    streamingReply.value = ''
  } catch (error: any) {
    planMessages.value = [...nextMessages, { role: 'assistant', content: '抱歉，这一轮规划没能顺利生成，你可以换个描述再试一次，或重新开启对话。' }]
    streamingReply.value = ''
    ui.toast(error?.message || '学习路径规划失败', 'error')
  } finally {
    generatingTrack.value = false
    isStreaming.value = false
    scrollChatToBottom()
  }
}

async function refinePlan(hint: string) {
  if (!hint.trim()) return
  chatInput.value = hint
  await sendPlanMessage()
}

async function confirmPlan() {
  if (!planDraft.value || !planOriginalPrompt.value || confirmingTrack.value) return
  confirmingTrack.value = true
  const draft = planDraft.value
  // 若用户勾选了任意节点，仅保存勾选的；未勾选过任何节点时按整张草案保存
  const checked = draft.nodes.filter((node) => lockedNodeTitles.value.has(node.title))
  const nodesToPersist = checked.length ? checked : draft.nodes
  try {
    const result = await LearnApi.confirmTrack({
      originalPrompt: planOriginalPrompt.value,
      conversationSummary: planSummary.value,
      plan: {
        title: draft.title,
        description: draft.description,
        nodes: nodesToPersist.map((node) => ({
          title: node.title,
          description: node.description,
          kind: node.kind,
          level: node.level
        }))
      }
    })
    ui.toast(`已生成学习主线「${result.track.title}」，正在为第一节生成内容…`, 'success')
    // 保存 summary 以便预生成时使用
    const savedSummary = planSummary.value
    resetPlanConversation()
    // 恢复 summary 以便 fetchNodeContent 使用
    planSummary.value = savedSummary
    await loadTracks(result.track.id)
    previewVisible.value = true
    viewMode.value = 'tree'
    // 自动预生成第一个节点的内容（后台不阻塞）
    const firstNode = mainNodes.value[0]
    if (firstNode && !nodeContentCache.value.has(firstNode.id)) {
      fetchNodeContent(firstNode.id, { silent: true }).catch(() => {})
    }
  } catch (error: any) {
    ui.toast(error?.message || '学习路径保存失败', 'error')
  } finally {
    confirmingTrack.value = false
  }
}

async function generateBranch(prompt?: string) {
  const nodeId = inlineAiNodeId.value || contextNodeId.value || focusNode.value?.id
  if (!nodeId) return
  generatingBranch.value = true
  const wasStudy = viewMode.value === 'study'
  const studyNodeId = currentStudyNode.value?.id
  try {
    const beforeBranchIds = new Set(
      (activeTrack.value?.nodes || []).filter((n) => n.parentId).map((n) => n.id)
    )
    await LearnApi.generateBranches(nodeId, prompt || inlineAiInput.value.trim() || undefined)
    inlineAiInput.value = ''
    inlineAiVisible.value = false
    ui.toast('已为当前节点生成支线，正在静默生成支线内容…', 'success')
    await loadTracks(currentTrackId.value)
    // 找出本轮新增的支线节点，后台静默生成它们的学习内容
    const newBranchNodes = (activeTrack.value?.nodes || [])
      .filter((n) => n.parentId === nodeId && !beforeBranchIds.has(n.id))
    for (const branch of newBranchNodes) {
      if (!nodeContentCache.value.has(branch.id)) {
        fetchNodeContent(branch.id, { silent: true }).catch(() => {})
      }
    }
    previewNodeId.value = nodeId
    previewVisible.value = true
    // 如果是在 study 模式下生成的支线，切回 study 模式并保持当前学习节点
    if (wasStudy && studyNodeId) {
      learningNodeId.value = studyNodeId
      viewMode.value = 'study'
    }
  } catch (error: any) {
    ui.toast(error?.message || '生成支线失败', 'error')
  } finally {
    generatingBranch.value = false
    closeContextMenu()
  }
}

async function generateStudyBranch() {
  const nodeId = inlineAiNodeId.value || currentStudyNode.value?.id
  if (!nodeId) return
  studyBranchGenerating.value = true
  const prompt = studyBranchInput.value.trim() || undefined
  try {
    const beforeBranchIds = new Set(
      (activeTrack.value?.nodes || []).filter((n) => n.parentId).map((n) => n.id)
    )
    await LearnApi.generateBranches(nodeId, prompt)
    studyBranchInput.value = ''
    studyBranchVisible.value = false
    ui.toast('支线已生成，正在静默生成支线内容…', 'success')
    // 后台刷新数据，不跳转视图，保持当前学习状态
    const studyNodeId = currentStudyNode.value?.id
    await loadTracks(currentTrackId.value)
    const newBranchNodes = (activeTrack.value?.nodes || [])
      .filter((n) => n.parentId === nodeId && !beforeBranchIds.has(n.id))
    for (const branch of newBranchNodes) {
      if (!nodeContentCache.value.has(branch.id)) {
        fetchNodeContent(branch.id, { silent: true }).catch(() => {})
      }
    }
    if (studyNodeId) {
      learningNodeId.value = studyNodeId
    }
  } catch (error: any) {
    ui.toast(error?.message || '生成支线失败', 'error')
  } finally {
    studyBranchGenerating.value = false
  }
}

async function sendAi(messageText?: string) {
  const content = (messageText || aiInput.value).trim()
  if (!content) return
  aiSending.value = true
  aiMessages.value.push({ role: 'user', content })
  aiInput.value = ''
  const node = currentStudyNode.value || focusNode.value
  const context = node ? `当前节点：${node.title}。节点说明：${node.description || '暂无说明'}。` : `当前学习路线：${currentTrackTitle.value}`
  try {
    const response = await AiApi.chat([
      { role: 'system', content: '你是 Kapibala 的学习助手，请用中文给出简洁、鼓励式的学习建议，优先围绕当前学习节点总结重点、生成小练习或给出下一步建议。' },
      { role: 'user', content: `${context}\n用户问题：${content}` }
    ], 'deepseek-v3', 'chat')
    aiMessages.value.push({ role: 'assistant', content: response.text })
  } catch (error: any) {
    aiMessages.value.push({ role: 'assistant', content: '我刚刚没能顺利生成回复，你可以稍后重试，或者直接点下方快捷操作继续学习。' })
    ui.toast(error?.message || '学习助手暂时不可用', 'error')
  } finally {
    aiSending.value = false
  }
}

function isStudyMode() {
  return viewMode.value === 'study'
}

function miniNodePos(node: DisplayNode) {
  if (node.type === 'main') {
    return { x: 90, y: 36 + mainNodes.value.findIndex((item) => item.id === node.id) * 28 }
  }
  const parentIndex = mainNodes.value.findIndex((item) => item.id === node.parentId)
  return {
    x: node.side === 'left' ? 50 : 130,
    y: 36 + Math.max(parentIndex, 0) * 28
  }
}

function nextMainNode() {
  const current = currentStudyNode.value
  const mains = mainNodes.value
  const index = mains.findIndex((item) => item.id === current?.id)
  if (index === -1) return null
  return mains[index + 1] || null
}

function keyboardHandler(event: KeyboardEvent) {
  if (event.altKey && event.key.toLowerCase() === 'i') {
    event.preventDefault()
    const isStudy = viewMode.value === 'study'
    // study 模式下优先使用当前学习节点，tree 模式下使用预览节点
    const targetId = isStudy
      ? (currentStudyNode.value?.id || focusNode.value?.id)
      : focusNode.value?.id
    if (isStudy) {
      // study 模式下不跳转视图，直接在 study 界面内 toggle 支线生成框
      studyBranchVisible.value = !studyBranchVisible.value
      if (studyBranchVisible.value) {
        studyBranchInput.value = ''
        inlineAiNodeId.value = targetId || ''
        nextTick(() => studyBranchInputRef.value?.focus())
      }
    } else {
      openInlineAi(targetId)
    }
  }
}

watch(currentTrackId, () => {
  syncPreviewAndLearning()
})

watch(learningNodeId, (newId, oldId) => {
  if (newId !== oldId) {
    // Clear AI doc when switching nodes (will be refetched by startLearning)
    if (!nodeContentCache.value.has(newId)) {
      aiNodeDoc.value = null
    } else {
      aiNodeDoc.value = nodeContentCache.value.get(newId)!
    }
  }
})

onMounted(async () => {
  restorePlanConversationFromStorage()
  await loadTracks()
  loadHeatmap()
  // 用于 ETA 倒计时的秒级 ticker
  nowTimer = window.setInterval(() => { nowTick.value = Date.now() }, 1000)
  document.addEventListener('mousemove', onCanvasMouseMove)
  document.addEventListener('mouseup', onCanvasMouseUp)
  document.addEventListener('mousemove', onSidebarResizing)
  document.addEventListener('mouseup', stopSidebarResize)
  document.addEventListener('keydown', keyboardHandler)
})

// 任意未确认的规划对话状态变更都自动写回 localStorage，
// 直到用户点击"确认生成"成功或主动"重新开始"。
// 侧栏宽度变化（导致 heatmapMode / heatmapWeeks 变）时，按 200ms 防抖重新拉数据
let heatmapReloadTimer: number | null = null
watch([heatmapMode, heatmapWeeks], () => {
  if (heatmapReloadTimer !== null) clearTimeout(heatmapReloadTimer)
  heatmapReloadTimer = window.setTimeout(() => {
    heatmapReloadTimer = null
    loadHeatmap()
  }, 200)
})

watch([planMessages, planOriginalPrompt, planDraft, planReady, planSummary, lockedNodeTitles], () => {
  savePlanConversationToStorage()
}, { deep: true })

onUnmounted(() => {
  if (nowTimer !== null) { clearInterval(nowTimer); nowTimer = null }
  document.removeEventListener('mousemove', onCanvasMouseMove)
  document.removeEventListener('mouseup', onCanvasMouseUp)
  document.removeEventListener('mousemove', onSidebarResizing)
  document.removeEventListener('mouseup', stopSidebarResize)
  document.removeEventListener('keydown', keyboardHandler)
})
</script>

<template>
  <div id="page-learn" class="page on" :class="{ 'study-mode': isStudyMode() }" @click="closeContextMenu">
    <aside
      class="learn-sidebar"
      :class="{ collapsed: sidebarCollapsed, 'is-wide': sidebarColumns > 1 }"
      :style="!sidebarCollapsed ? { width: sidebarWidth + 'px', minWidth: sidebarWidth + 'px' } : undefined"
    >
      <div class="learn-sb-head">
        <div class="learn-sb-hero">
          <div class="learn-sb-hero-icon">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 4C9.4 4 7.2 5.9 6.7 8.4C4.9 9 3.8 10.4 3.8 12.1C3.8 14.5 5.8 16.3 8.3 16.3H10.9V13.1H9.2L12 7.8L14.8 13.1H13.1V16.3H15.7C18.2 16.3 20.2 14.5 20.2 12.1C20.2 10.4 19.1 9 17.3 8.4C16.8 5.9 14.6 4 12 4Z" fill="currentColor" opacity=".92"/>
              <path d="M12 16.3V20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="learn-sb-hero-copy">每根知识的枝条，都通向更高的天空</div>
        </div>
        <div class="learn-study-head">
          <div class="learn-sb-kicker">当前学习目标</div>
          <div class="learn-study-goal">{{ currentTrackTitle }}</div>
        </div>
      </div>

      <div class="learn-sb-main">
          <div ref="sidebarOverviewRef" class="learn-sidebar-overview">
            <div class="learn-side-actions">
              <button class="btn btn-p learn-side-btn" @click="viewMode = 'chat'">✦ 新建目标</button>
              <button
                v-if="sidebarColumns > 1 || pickMode"
                class="btn btn-g learn-side-btn-secondary"
                :class="{ 'is-active': pickMode }"
                @click="togglePickMode"
                :title="pickMode ? '退出多选' : '进入多选模式以批量删除'"
              >
                {{ pickMode ? '✕ 退出多选' : '☑ 多选' }}
              </button>
              <button
                v-if="pickMode"
                class="btn btn-g learn-side-btn-danger"
                :disabled="!pickedTrackIds.size"
                @click="batchDeletePicked"
                :title="`删除 ${pickedTrackIds.size} 个已选目标`"
              >
                删除 ({{ pickedTrackIds.size }})
              </button>
            </div>

          <div
            class="learn-path-stack"
            :class="{ 'is-grid': sidebarColumns > 1, 'is-pick-mode': pickMode }"
            :style="sidebarColumns > 1 ? { gridTemplateColumns: `repeat(${sidebarColumns}, minmax(0, 1fr))` } : undefined"
          >

              <div
                v-for="card in allPathCards"
                :key="card.id"
                class="learn-path-card"
                :class="{
                  active: card.active,
                  'is-draft': card.isDraft,
                  'is-dragging': dragTrackId === card.id,
                  'is-drag-over': dragOverTrackId === card.id,
                  'is-picked': pickMode && pickedTrackIds.has(card.id)
                }"
                :draggable="!pickMode && !card.isDraft"
                @click="pickMode && !card.isDraft ? toggleTrackPicked(card.id) : switchTrack(card)"
                @contextmenu.prevent="onPathCardRightClick(card, $event)"
                @dragstart="onCardDragStart($event, card)"
                @dragover="onCardDragOver($event, card)"
                @dragleave="onCardDragLeave(card)"
                @drop="onCardDrop($event, card)"
                @dragend="dragTrackId = null; dragOverTrackId = null"
              >
                <input
                  v-if="pickMode && !card.isDraft"
                  type="checkbox"
                  class="learn-path-pick"
                  :checked="pickedTrackIds.has(card.id)"
                  @click.stop
                  @change="toggleTrackPicked(card.id)"
                />

              <div class="learn-path-name">
                <span v-if="card.isDraft" class="learn-path-draft-tag">草稿</span>
                {{ card.title }}
              </div>
              <div class="learn-path-meta">{{ card.subtitle }}</div>
              <div v-if="!card.isDraft" class="learn-path-progress"><span :style="{ width: `${card.progress}%`, background: 'linear-gradient(90deg,#d18b4f,#f1bf77)' }"></span></div>
              <div v-if="!card.isDraft" class="learn-path-value">{{ card.progress }}%</div>
              <div v-else class="learn-path-value learn-path-draft-hint">点击继续完善 →</div>
            </div>
          </div>
          <div
            v-show="pathCardContextMenuVisible"
            class="learn-context-menu learn-path-card-menu"
            :style="{ left: `${pathCardContextMenuPos.x}px`, top: `${pathCardContextMenuPos.y}px`, display: pathCardContextMenuVisible ? 'flex' : 'none' }"
            @click.stop
          >
            <template v-if="contextPathCardIsDraft">
              <div class="learn-context-caption">草稿操作</div>
              <div class="learn-context-action" @click="deleteDraftCard">✕ 删除草稿</div>
              <div class="learn-context-action" @click="closeContextMenu">取消</div>
            </template>
            <template v-else>
              <div class="learn-context-caption">学习目标操作</div>
              <div class="learn-context-action" @click="restartTrack(contextPathCardId)">↺ 重新学习</div>
              <div class="learn-context-action" @click="deleteTrack(contextPathCardId)">✕ 删除目标</div>
              <div class="learn-context-action" @click="closeContextMenu">取消</div>
            </template>
          </div>
        </div>

        <div class="learn-sidebar-study">
          <div class="learn-side-tree-card">
            <div class="learn-side-label">树状图</div>
            <div class="learn-mini-tree-wrap">
              <svg id="learnMiniSvg" viewBox="0 0 180 200">
                <line x1="90" y1="28" x2="90" :y2="28 + (mainNodes.length - 1) * 28" :stroke="treeStrokePalette.miniTrunk" stroke-width="1.6" stroke-linecap="round" />
                <template v-for="edge in edges" :key="`mini-${edge.from.id}-${edge.to.id}`">
                  <path
                    :d="`M ${miniNodePos(edge.from).x} ${miniNodePos(edge.from).y} C ${(miniNodePos(edge.from).x + miniNodePos(edge.to).x) / 2} ${miniNodePos(edge.from).y}, ${(miniNodePos(edge.from).x + miniNodePos(edge.to).x) / 2} ${miniNodePos(edge.to).y}, ${miniNodePos(edge.to).x} ${miniNodePos(edge.to).y}`"
                    fill="none"
                    :stroke="miniEdgeStroke(edge.type)"
                    stroke-width="1.4"
                  />
                </template>
                <g
                  v-for="node in displayNodes"
                  :key="`mini-node-${node.id}`"
                  style="cursor:pointer"
                  @click="openPreview(node.id)"
                >
                  <circle
                    :cx="miniNodePos(node).x"
                    :cy="miniNodePos(node).y"
                    r="8"
                    :fill="miniNodeFill(node)"
                    :stroke="miniNodeStroke(node)"
                    stroke-width="1.6"
                  />
                  <text :x="miniNodePos(node).x" :y="miniNodePos(node).y + 17" text-anchor="middle" :fill="treeStrokePalette.miniLabel" font-size="8.5" font-weight="600">{{ node.title.slice(0, 4) }}</text>
                </g>
              </svg>
            </div>
          </div>

          <div class="learn-continue-panel">
            <div class="learn-side-label">继续学习</div>
            <div v-if="sidebarContinueCards.length" class="learn-continue-list">
              <div
                v-for="node in sidebarContinueCards"
                :key="`continue-${node.id}`"
                class="learn-continue-card"
                @click="startLearning(node.id)"
              >
                <div class="learn-continue-meta">
                  <span class="learn-continue-dot"></span>
                  <span>{{ statusText(node) }}</span>
                </div>
                <strong>{{ node.title }}</strong>
                <p>{{ node.description }}</p>
              </div>
            </div>
            <div v-else class="learn-continue-empty">当前路线已经进入收尾阶段，可以继续查看节点总结，或者在右侧让学习助手帮你扩展新的支线。</div>
          </div>
        </div>
      </div>

      <div class="learn-sb-bottom" :class="{ 'is-rolling': heatmapMode === 'rolling' }">
        <!-- 月历模式（侧栏窄） -->
        <template v-if="heatmapMode === 'month'">
          <div class="learn-heat-head">
            <button class="learn-heat-nav" :disabled="heatmapLoading" @click="shiftMonth(-1)" title="上一月">‹</button>
            <span class="learn-heat-title">{{ viewedMonthLabel }}</span>
            <button
              class="learn-heat-nav"
              :disabled="heatmapLoading || !canGoNextMonth"
              @click="shiftMonth(1)"
              title="下一月"
            >›</button>
          </div>
          <div class="learn-heat-weekdays">
            <span v-for="w in ['一','二','三','四','五','六','日']" :key="w">{{ w }}</span>
          </div>
          <div class="learn-heatmap learn-heatmap-month">
            <span
              v-for="(cell, idx) in monthCells"
              :key="cell.date || `pad-${idx}`"
              class="learn-heat-cell"
              :class="[
                cell.isPadding ? 'is-padding' : heatClass(cell.count),
                { 'is-today': cell.isToday }
              ]"
              :title="cell.isPadding ? '' : `${cell.date}：完成 ${cell.count} 个节点${cell.isToday ? '（今天）' : ''}`"
            ></span>
          </div>
          <div class="learn-heat-legend">
            <span class="learn-heat-month-summary">本月 {{ monthDoneDays }} 天 · 共 {{ monthTotalCount }} 个</span>
            <div class="learn-heat-legend-scale">
              <span class="off"></span><span class="lv1"></span><span class="lv2"></span><span class="lv3"></span><span class="lv4"></span>
            </div>
          </div>
        </template>

        <!-- 滚动周视图（侧栏宽，GitHub 风） -->
        <template v-else>
          <!-- 月份顶部标签 -->
          <div
            class="learn-heat-rolling-months"
            :style="{ gridTemplateColumns: `auto repeat(${heatmapWeeks}, 1fr)` }"
          >
            <span class="learn-heat-spacer"></span>
            <span
              v-for="lbl in rollingMonthLabels"
              :key="`m-${lbl.col}`"
              class="learn-heat-rolling-month"
              :style="{ gridColumnStart: lbl.col + 1 }"
            >{{ lbl.label }}</span>
          </div>
          <div class="learn-heat-rolling-grid">
            <!-- 左侧 Mon/Wed/Fri 标签 -->
            <div class="learn-heat-rolling-weekdays">
              <span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span>
            </div>
            <div
              class="learn-heatmap learn-heatmap-rolling"
              :style="{ gridTemplateColumns: `repeat(${heatmapWeeks}, 1fr)` }"
            >
              <span
                v-for="(cell, idx) in rollingCells"
                :key="cell.date || `r-pad-${idx}`"
                class="learn-heat-cell"
                :class="[
                  cell.isPadding ? 'is-padding' : heatClass(cell.count),
                  { 'is-today': cell.isToday }
                ]"
                :title="cell.isPadding ? '' : `${cell.date}：完成 ${cell.count} 个节点${cell.isToday ? '（今天）' : ''}`"
              ></span>
            </div>
          </div>
          <div class="learn-heat-legend">
            <span class="learn-heat-month-summary">近 {{ heatmapWeeks }} 周 · {{ rollingDoneDays }} 天 · 共 {{ rollingTotalCount }} 个</span>
            <div class="learn-heat-legend-scale">
              <span>少</span>
              <span class="off"></span><span class="lv1"></span><span class="lv2"></span><span class="lv3"></span><span class="lv4"></span>
              <span>多</span>
            </div>
          </div>
        </template>

        <div v-if="heatmapStreak > 0" class="learn-streak">🔥 连续 {{ heatmapStreak }} 天打卡</div>
      </div>
      <!-- 右边缘拖动手柄：拖宽侧栏 -->
      <div
        v-if="!sidebarCollapsed"
        class="learn-sidebar-resizer"
        :class="{ 'is-active': isResizingSidebar }"
        @mousedown="startSidebarResize"
        :title="'拖动可调整侧栏宽度（当前 ' + Math.round(sidebarWidth) + 'px）'"
      ></div>
    </aside>

    <button
      class="learn-expand-strip"
      :style="!sidebarCollapsed ? { left: sidebarWidth + 'px' } : undefined"
      @click.stop="sidebarCollapsed = !sidebarCollapsed"
    >
      <svg viewBox="0 0 24 24" fill="none"><path d="M15 6L9 12L15 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>

    <main class="learn-main">
      <section v-show="viewMode === 'chat'" class="learn-chat-view">
        <!-- 顶部标题区（无消息时显示） -->
        <div v-if="!planMessages.length" class="learn-chat-hero">
          <div class="mark">✦</div>
          <h2>告诉我你想学什么</h2>
          <p>AI 会通过多轮对话了解你的基础、目标和偏好，当信息充足时会提示你确认生成学习目标树。</p>
        </div>

        <!-- 消息滚动区 -->
        <div ref="chatMsgsRef" class="learn-chat-msgs" :class="{ 'has-messages': planMessages.length > 0 }">
          <template v-if="!planMessages.length">
            <div class="learn-chat-welcome-hints">
              <div class="learn-chat-hint-chip" @click="chatInput = '我想从零学 Python 编程'; sendPlanMessage()">我想从零学 Python 编程</div>
              <div class="learn-chat-hint-chip" @click="chatInput = '帮我规划 Transformer 工程化学习路径'; sendPlanMessage()">帮我规划 Transformer 工程化</div>
              <div class="learn-chat-hint-chip" @click="chatInput = '我想系统学习产品设计'; sendPlanMessage()">我想系统学习产品设计</div>
            </div>
          </template>
          <template v-else>
            <template v-for="(message, index) in planMessages" :key="`plan-msg-${index}`">
              <div
                class="learn-chat-msg"
                :class="message.role === 'user' ? 'user' : 'bot'"
              >
                <div v-if="message.role === 'assistant'" class="learn-chat-bot-avatar">✦</div>
                <div class="learn-chat-msg-content">{{ message.content }}</div>
              </div>
              <!-- AI 给的可选项 chips：仅最后一条 assistant 消息显示，被点过/已发了消息后自动消失 -->
              <div
                v-if="message.role === 'assistant'
                  && message.options
                  && message.options.length
                  && index === planMessages.length - 1
                  && !isStreaming
                  && !generatingTrack"
                class="learn-chat-options"
              >
                <button
                  v-for="opt in message.options"
                  :key="opt"
                  class="learn-chat-option-chip"
                  :disabled="generatingTrack || isStreaming"
                  @click="chatInput = opt; sendPlanMessage()"
                >{{ opt }}</button>
              </div>
            </template>
            <!-- 流式打字中 -->
            <div v-if="isStreaming && streamingReplyDisplay" class="learn-chat-msg bot">
              <div class="learn-chat-bot-avatar">✦</div>
              <div class="learn-chat-msg-content">{{ streamingReplyDisplay }}<span class="learn-chat-cursor"></span></div>
            </div>
            <!-- 思考中动画：明确告知"目标生成中…"，含波浪点动画 -->
            <div v-else-if="generatingTrack && !streamingReplyDisplay" class="learn-chat-msg bot">
              <div class="learn-chat-bot-avatar">✦</div>
              <div class="learn-chat-msg-content learn-chat-thinking-wrap">
                <span class="learn-chat-thinking-label">目标生成中</span>
                <span class="learn-chat-thinking"><span></span><span></span><span></span></span>
              </div>
            </div>
          </template>

          <!-- 学习路径草案卡片（仅在 AI 确认信息充足时显示） -->
          <div v-if="planReady && planDraft && !generatingTrack && !isStreaming" class="learn-plan-draft">
            <div class="learn-plan-draft-head">
              <div class="learn-plan-draft-kicker">AI 总结的学习主题</div>
              <div class="learn-plan-draft-title">{{ planDraft.title }}</div>
              <div v-if="planDraft.description" class="learn-plan-draft-desc">{{ planDraft.description }}</div>
              <div v-if="planOriginalPrompt" class="learn-plan-draft-origin">你的原始目标：{{ planOriginalPrompt }}</div>
            </div>
            <div class="learn-plan-draft-lock-hint">
              <div class="learn-plan-draft-lock-hint-text">
                勾选你想保留的节点（已勾选 <strong>{{ lockedNodesForApi.length }}</strong> / {{ planDraft.nodes.length }}）：勾选的节点在后续优化中会被锁定不动，确认生成时也只会保存这些勾选项。一个都不勾就按当前完整草案保存。
              </div>
              <button class="learn-plan-draft-select-all" type="button" @click="toggleAllNodeLocks">
                {{ allDraftNodesLocked ? '全部取消' : '全选' }}
              </button>
            </div>
            <ol class="learn-plan-draft-nodes">
              <li
                v-for="(node, index) in planDraft.nodes"
                :key="`plan-node-${index}-${node.title}`"
                class="learn-plan-draft-node"
                :class="{ 'is-locked': isNodeLocked(node.title) }"
              >
                <label class="learn-plan-draft-node-check" :title="isNodeLocked(node.title) ? '已锁定保留' : '点击勾选以锁定保留'">
                  <input
                    type="checkbox"
                    :checked="isNodeLocked(node.title)"
                    @change="toggleNodeLock(node.title)"
                  />
                </label>
                <span class="learn-plan-draft-node-index">{{ index + 1 }}</span>
                <div class="learn-plan-draft-node-body">
                  <div class="learn-plan-draft-node-title">{{ node.title }}</div>
                  <div v-if="node.description" class="learn-plan-draft-node-desc">{{ node.description }}</div>
                </div>
              </li>
            </ol>
            <div class="learn-plan-draft-actions" :class="{ 'is-confirming': confirmingTrack }">
              <button class="btn btn-p btn-sm learn-plan-confirm-btn" :disabled="confirmingTrack" @click="confirmPlan">
                <span v-if="confirmingTrack" class="learn-plan-confirm-spinner"></span>
                <span>
                  {{ confirmingTrack
                    ? '目标生成中…'
                    : lockedNodesForApi.length
                      ? `✅ 确认生成（仅保留 ${lockedNodesForApi.length} 项）`
                      : '✅ 确认生成目标树' }}
                </span>
              </button>
              <button class="btn btn-g btn-sm" :disabled="confirmingTrack" @click="refinePlan('我还想补充一些信息，先不生成')">继续补全</button>
              <button class="btn btn-g btn-sm" :disabled="confirmingTrack" @click="refinePlan('帮我换一版思路再给我一份学习路径')">换个思路</button>
              <button class="btn btn-g btn-sm" :disabled="confirmingTrack" @click="resetPlanConversation">重新开始</button>
            </div>
            <div v-if="confirmingTrack" class="learn-plan-confirm-status">
              <span class="learn-plan-confirm-status-dot"></span>
              正在为你的目标创建学习树并为第一个节点生成专属内容，预计 30-90 秒…
            </div>
            <div class="learn-plan-draft-hint">不满意可以继续对话调整，例如：“第 3 步换成工程实践”“加入一节关于评估的内容”“我基础较差，前面加一些入门节点”。勾选保留的节点会在下一轮优化中被原样保留，确认生成时也只会写入勾选项。</div>
          </div>
        </div>

        <!-- 底部固定输入框 -->
        <div class="learn-chat-input-bar">
          <!-- 附件 chips -->
          <div v-if="planAttachments.length" class="learn-chat-attachments">
            <div
              v-for="att in planAttachments"
              :key="att.id"
              class="learn-chat-att-chip"
              :class="{ 'is-error': att.status === 'error', 'is-uploading': att.status === 'uploading' }"
              :title="att.error || att.filename"
            >
              <img v-if="att.kind === 'image' && att.dataUrl" :src="att.dataUrl" class="learn-chat-att-thumb" />
              <span v-else class="learn-chat-att-icon">{{ att.kind === 'image' ? '🖼️' : '📄' }}</span>
              <span class="learn-chat-att-name">{{ att.filename }}</span>
              <span v-if="att.status === 'uploading'" class="learn-chat-att-status">解析中…</span>
              <span v-else-if="att.status === 'error'" class="learn-chat-att-status">失败</span>
              <span v-else-if="att.truncated" class="learn-chat-att-status">已截断</span>
              <button class="learn-chat-att-remove" @click="removeAttachment(att.id)" title="移除">×</button>
            </div>
          </div>
          <input
            ref="fileInputRef"
            type="file"
            multiple
            :accept="ATTACH_ACCEPT"
            style="display:none"
            @change="handleAttachmentsSelected"
          />
          <div class="learn-chat-input-wrap">
            <button
              class="learn-chat-att-btn"
              :disabled="generatingTrack || confirmingTrack || isStreaming || planAttachments.length >= ATTACH_MAX"
              :title="planAttachments.length >= ATTACH_MAX ? `最多 ${ATTACH_MAX} 个附件` : '附加文件 / 图片（PDF、Word、TXT、代码、图片）'"
              @click="openAttachmentPicker"
            >
              <svg viewBox="0 0 24 24" fill="none" width="18" height="18"><path d="M21.44 11.05L12.25 20.24a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <textarea
              v-model="chatInput"
              class="learn-chat-textarea"
              :placeholder="planReady && planDraft ? '继续告诉我想调整哪里，或直接确认生成…' : planMessages.length ? '回复 AI 的问题，帮助它更好地理解你的目标…' : '告诉我你想学什么，或者描述你的学习目标…'"
              :disabled="generatingTrack || confirmingTrack || isStreaming"
              rows="1"
              @keydown.enter.exact.prevent="sendPlanMessage"
              @keydown.enter.shift.exact="() => {}"
              @input="($event.target as HTMLTextAreaElement).style.height = 'auto'; ($event.target as HTMLTextAreaElement).style.height = Math.min(($event.target as HTMLTextAreaElement).scrollHeight, 120) + 'px'"
            ></textarea>
            <button
              class="learn-chat-send-btn"
              :disabled="generatingTrack || confirmingTrack || isStreaming || hasPendingAttachments || (!chatInput.trim() && !readyAttachmentsForApi.length)"
              @click="sendPlanMessage"
            >
              <svg v-if="!generatingTrack && !isStreaming" viewBox="0 0 24 24" fill="none" width="18" height="18"><path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span v-else class="learn-chat-send-loading"></span>
            </button>
          </div>
          <div class="learn-chat-input-hint">按 Enter 发送，Shift+Enter 换行 · 支持 PDF/Word/TXT/代码/图片</div>
        </div>
      </section>

      <section v-show="viewMode === 'tree'" id="learnTree" class="learn-tree-view">
        <div class="learn-canvas-shell">
          <div class="learn-canvas-head">
            <div class="learn-tree-title">{{ currentTrackTitle }}</div>
          </div>

          <div ref="svgWrap" class="learn-canvas-wrap" :class="{ dragging: isDraggingCanvas }" @mousedown="onCanvasMouseDown">
            <svg id="learnSvg" :viewBox="svgViewBox" @wheel.prevent="onCanvasWheel">
              <g :transform="svgTransform">
                <g>
                  <path
                    v-for="edge in edges"
                    :key="`${edge.from.id}-${edge.to.id}`"
                    :d="edgePath(edge.from, edge.to)"
                    fill="none"
                    :stroke="edgeStroke(edge.type)"
                    :stroke-width="edge.type === 'main' ? '2.4' : '2'"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>

                <g v-for="node in displayNodes" :key="node.id" :transform="`translate(${node.x}, ${node.y})`" :opacity="node.status === 'locked' ? 0.45 : (node.status === 'next' ? 0.65 : 1)" @click.stop="openPreview(node.id)" @contextmenu.prevent="onNodeRightClick(node, $event)">
                  <rect
                    :x="-nodeSize(node).width / 2"
                    :y="-nodeSize(node).height / 2"
                    :width="nodeSize(node).width"
                    :height="nodeSize(node).height"
                    rx="16"
                    :fill="nodePalette(node).fill"
                    :stroke="nodePalette(node).stroke"
                    :stroke-width="node.id === previewNode?.id ? 2.2 : 1.5"
                  />
                  <text text-anchor="middle" y="-2" :fill="nodePalette(node).text" font-size="12.2" font-weight="700">{{ node.title }}</text>
                  <text text-anchor="middle" y="17" :fill="nodePalette(node).sub" font-size="10.5" font-weight="600">{{ statusText(node) }}</text>
                </g>
              </g>
            </svg>

            <div id="learnPreview" class="learn-preview" :class="{ show: previewVisible && !!previewNode }" @click.stop>
              <div v-if="previewNode" class="learn-preview-body">
                <div class="learn-preview-top">
                  <div>
                    <div class="learn-preview-kicker">{{ previewNode.type === 'branch' ? '支线节点' : '主线节点' }}</div>
                    <div class="learn-preview-title">{{ previewNode.title }}</div>
                    <div class="learn-preview-meta">
                      <span>Kapibala 学习引擎</span>
                      <span>·</span>
                      <span>{{ statusText(previewNode) }}</span>
                    </div>
                  </div>
                  <button class="btn btn-g btn-xs" @click="closePreview">关闭</button>
                </div>
                <div class="learn-preview-section">
                  <div class="learn-preview-label">学习目标</div>
                  <div class="learn-preview-value">{{ buildNodeDoc(previewNode)?.subtitle || previewNode.description || '围绕当前节点建立完整认知。' }}</div>
                </div>
                <div class="learn-preview-section">
                  <div class="learn-preview-label">学习总结</div>
                  <div class="learn-preview-value">{{ buildNodeDoc(previewNode)?.paragraphs?.[0] || previewNode.description || '暂无总结' }}</div>
                </div>
                <div class="learn-preview-actions">
                  <button class="btn btn-p btn-sm" :disabled="previewNode.status === 'locked' || previewNode.status === 'next'" @click="startLearning(previewNode.id)">{{ (previewNode.status === 'locked' || previewNode.status === 'next') ? '🔒 未解锁' : '开始学习' }}</button>
                  <button v-if="previewNode.status !== 'locked' && previewNode.status !== 'next'" class="btn btn-g btn-sm" @click="completeNode(previewNode.id)">标记完成</button>
                </div>
              </div>
            </div>

            <div v-show="contextMenuVisible" id="learnContextMenu" class="learn-context-menu" :style="{ left: `${contextMenuPos.x}px`, top: `${contextMenuPos.y}px`, display: contextMenuVisible ? 'flex' : 'none' }" @click.stop>
              <div class="learn-context-caption">学习节点操作</div>
              <div class="learn-context-action" @click="startLearning(contextNodeId)">▶ 开始学习</div>
              <div class="learn-context-action" @click="openInlineAi(contextNodeId)">✨ 生成支线</div>
              <div class="learn-context-action" @click="completeNode(contextNodeId)">✓ 标记完成</div>
              <div class="learn-context-action" @click="closeContextMenu">取消</div>
            </div>

            <div id="learnInlineAi" class="learn-inline-ai" :class="{ show: inlineAiVisible }" @click.stop>
              <div class="learn-inline-ai-hd">
                <div class="learn-inline-ai-copy">
                  <strong>AI 计划助手</strong>
                  <span>基于节点「{{ displayNodes.find((item) => item.id === inlineAiNodeId)?.title || focusNode?.title }}」生成新支线学习分岔。</span>
                </div>
                <button class="btn btn-g btn-xs" @click="inlineAiVisible = false">关闭</button>
              </div>
              <div class="learn-preview-text">输入一个你想补齐的视角，例如工程化、调参实验或论文对比实践。</div>
              <div class="learn-inline-ai-inp">
                <input v-model="inlineAiInput" class="input" placeholder="例：补一条关于 FlashAttention 与 GQA 的实验支线" @keydown.enter.prevent="generateBranch()" />
                <button class="btn btn-p btn-sm" :disabled="generatingBranch" @click="generateBranch()">{{ generatingBranch ? '生成中…' : '生成' }}</button>
              </div>
              <div class="learn-inline-ai-sug">
                <button type="button" @click="inlineAiInput = '补一条关于工程优化的支线'">工程优化</button>
                <button type="button" @click="inlineAiInput = '补一条关于论文对比的支线'">论文对比</button>
                <button type="button" @click="inlineAiInput = '补一条关于实验复盘的支线'">实验复盘</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-show="viewMode === 'study'" id="learnStudy" class="learn-study-view">
        <!-- AI 内容加载中提示（带 ETA 进度） -->
        <div v-if="studyNodePendingInfo" class="learn-study-ai-loading">
          <div class="learn-study-ai-loading-inner">
            <span class="learn-chat-send-loading" style="width:18px;height:18px;border-color:rgba(212,132,74,0.3);border-top-color:var(--al)"></span>
            <span>
              内容还在生成中，请稍候…
              <strong>预计剩余 {{ Math.ceil(studyNodePendingInfo.remaining / 1000) }} 秒</strong>
            </span>
          </div>
          <div class="learn-study-ai-loading-bar">
            <div class="learn-study-ai-loading-bar-inner" :style="{ width: `${Math.round(studyNodePendingInfo.progress * 100)}%` }"></div>
          </div>
        </div>
        <div v-else-if="nodeContentLoading" class="learn-study-ai-loading">
          <div class="learn-study-ai-loading-inner">
            <span class="learn-chat-send-loading" style="width:18px;height:18px;border-color:rgba(212,132,74,0.3);border-top-color:var(--al)"></span>
            <span>AI 正在为本节点生成专属内容…</span>
          </div>
        </div>
        <!-- 内容尚未生成且当前没有 pending / loading：显示可爱空状态而不是 mock 数据 -->
        <div
          v-if="currentStudyNode && !hasRealStudyDoc && !nodeContentLoading && !studyNodePendingInfo"
          class="learn-study-empty"
        >
          <div class="learn-study-empty-art">
            <div class="learn-study-empty-mascot">
              <span class="emoji-wave">🦫</span>
            </div>
            <div class="learn-study-empty-sparkles">
              <span>✦</span><span>✧</span><span>✦</span>
            </div>
          </div>
          <h3 class="learn-study-empty-title">{{ currentStudyNode.title }}</h3>
          <p class="learn-study-empty-msg">
            这一节的内容还没有为你生成 —— 点下方按钮，AI 会基于你的对话上下文，
            为这个节点定制专属的学习材料。
          </p>
          <button class="btn btn-p" @click="fetchNodeContent(currentStudyNode.id)">
            ✦ 开始生成本节内容
          </button>
          <p class="learn-study-empty-hint">生成需要约 30-90 秒，期间你可以先逛逛别的节点 ~</p>
        </div>

        <div v-else-if="currentStudyNode && studyDoc" class="learn-study-shell" @mouseup="onStudyMouseUp">
          <div class="learn-study-header">
            <div class="learn-study-topline">
              <div>
                <div class="learn-study-kicker">
                  <span class="learn-node-icon" :class="currentStudyNode.type === 'branch' ? 'branch' : 'main'">{{ currentStudyNode.type === 'branch' ? '支' : '主' }}</span>
                  <span>{{ currentStudyNode.type === 'branch' ? '支线节点' : '主线节点' }}</span>
                </div>
                <div class="learn-study-title">{{ currentStudyNode.title }}</div>
                <div class="learn-study-subtitle">{{ studyDoc.subtitle }}</div>
              </div>
              <div class="learn-study-actions">
                <button class="learn-study-icon-btn" @click="exitStudy">↶</button>
                <button class="btn btn-g btn-sm" @click="exitStudy">返回树状图</button>
              </div>
            </div>
          </div>

          <div class="learn-study-overview">
            <div class="learn-study-richtext">
              <!-- 导读 -->
              <div v-if="studyDoc.overview" class="learn-study-overview-block">
                <MarkdownText :markdown="studyDoc.overview" />
              </div>

              <!-- 分节内容 -->
              <div
                v-for="(section, sIdx) in studyDoc.sections"
                :key="`section-${sIdx}`"
                class="learn-study-section"
                :data-explain-parent="`section:${sIdx}`"
              >
                <h3>{{ section.heading || `小节 ${sIdx + 1}` }}<span v-if="!section.content && nodeContentLoading" class="learn-section-pending">生成中…</span></h3>
                <!-- 流式生成中：尚无 content → 骨架；有 content → 显示 + 末尾光标 -->
                <div v-if="!section.content" class="learn-section-skeleton">
                  <span class="learn-section-skeleton-line learn-section-skeleton-line-1"></span>
                  <span class="learn-section-skeleton-line learn-section-skeleton-line-2"></span>
                  <span class="learn-section-skeleton-line learn-section-skeleton-line-3"></span>
                </div>
                <template v-else v-for="block in parseContentBlocks(section.content, `s${sIdx}`)" :key="block.id">
                  <!-- 文本块：渲染为 Markdown（含粗体/列表/表格/行内代码/数学公式） -->
                  <MarkdownText v-if="block.type === 'text'" :markdown="block.content" />
                  <!-- mermaid 代码块：交给 MermaidBlock 渲染为 SVG -->
                  <MermaidBlock v-else-if="block.language === 'mermaid'" :code="block.content" />
                  <!-- 其他语言代码块：保留 AI 解释按钮 -->
                  <div v-else class="learn-code-block">
                    <div class="learn-code-block-head">
                      <span class="learn-code-block-lang">{{ block.language || 'code' }}</span>
                      <div class="learn-code-block-actions">
                        <button class="learn-code-block-btn" @click="copyCode(block.content)" title="复制">复制</button>
                        <button
                          class="learn-code-block-btn primary"
                          :disabled="codeBlockAnnotations.get(block.id)?.loading"
                          @click="explainCodeBlock(block)"
                          :title="codeBlockAnnotations.get(block.id)?.annotated ? '隐藏 AI 解释' : 'AI 为代码加注释解释'"
                        >
                          <span v-if="codeBlockAnnotations.get(block.id)?.loading">解释中…</span>
                          <span v-else-if="codeBlockAnnotations.get(block.id)?.annotated">隐藏解释</span>
                          <span v-else>✦ 解释</span>
                        </button>
                      </div>
                    </div>
                    <pre class="learn-code-block-pre"><code>{{ block.content }}</code></pre>
                    <div
                      v-if="codeBlockAnnotations.get(block.id)?.annotated"
                      class="learn-code-block-annotated"
                      :data-explain-parent="`code-block:${block.id}`"
                    >
                      <div class="learn-code-block-annotated-label">AI 注释版本 · 选中任意片段可「再解释」</div>
                      <pre class="learn-code-block-pre"><code>{{ codeBlockAnnotations.get(block.id)!.annotated }}</code></pre>
                      <!-- 嵌套解释列表（用户在注释里选词再解释，原位展开） -->
                      <div
                        v-for="ne in nestedExplainsFor(`code-block:${block.id}`)"
                        :key="ne.id"
                        class="learn-nested-explain"
                        :data-explain-parent="`nested:${ne.id}`"
                      >
                        <div class="learn-nested-explain-head">
                          <span class="learn-nested-explain-quote">「{{ ne.selectedText }}」</span>
                          <button class="learn-nested-explain-close" @click="dismissNestedExplain(`code-block:${block.id}`, ne.id)">×</button>
                        </div>
                        <div v-if="ne.loading" class="learn-nested-explain-loading">
                          <span></span><span></span><span></span>
                        </div>
                        <div v-else-if="ne.error" class="learn-nested-explain-error">{{ ne.error }}</div>
                        <MarkdownText v-else :markdown="ne.content" />
                      </div>
                    </div>
                    <div v-if="codeBlockAnnotations.get(block.id)?.error" class="learn-code-block-error">
                      {{ codeBlockAnnotations.get(block.id)!.error }}
                    </div>
                  </div>
                </template>
                <!-- section 内的嵌套解释（用户在正文里选词再解释） -->
                <div
                  v-for="ne in nestedExplainsFor(`section:${sIdx}`)"
                  :key="ne.id"
                  class="learn-nested-explain"
                  :data-explain-parent="`nested:${ne.id}`"
                >
                  <div class="learn-nested-explain-head">
                    <span class="learn-nested-explain-quote">「{{ ne.selectedText }}」</span>
                    <button class="learn-nested-explain-close" @click="dismissNestedExplain(`section:${sIdx}`, ne.id)">×</button>
                  </div>
                  <div v-if="ne.loading" class="learn-nested-explain-loading">
                    <span></span><span></span><span></span>
                  </div>
                  <div v-else-if="ne.error" class="learn-nested-explain-error">{{ ne.error }}</div>
                  <MarkdownText v-else :markdown="ne.content" />
                </div>
                <ul v-if="section.keyPoints.length" class="learn-study-keypoints">
                  <li v-for="(kp, kIdx) in section.keyPoints" :key="`kp-${sIdx}-${kIdx}`">
                    <MarkdownText :markdown="kp" />
                  </li>
                </ul>
              </div>

              <!-- 常见误区 -->
              <div v-if="studyDoc.commonMistakes.length" class="learn-study-mistakes">
                <h3>⚠️ 常见误区</h3>
                <ul>
                  <li v-for="(m, mIdx) in studyDoc.commonMistakes" :key="`mistake-${mIdx}`">
                    <MarkdownText :markdown="m" />
                  </li>
                </ul>
              </div>

              <!-- 本节总结 -->
              <div v-if="studyDoc.summary" class="learn-study-summary-block">
                <h3>📌 本节总结</h3>
                <MarkdownText :markdown="studyDoc.summary" />
              </div>

              <!-- 深入思考：每题可点击展开 AI 答案，按需流式生成 + 缓存到后端 -->
              <div v-if="studyDoc.deepDiveQuestions.length" class="learn-study-deepdive">
                <h3>🧠 深入思考</h3>
                <ul>
                  <li
                    v-for="(q, qIdx) in studyDoc.deepDiveQuestions"
                    :key="`dq-${qIdx}`"
                    class="learn-study-deepdive-item"
                  >
                    <div class="learn-study-deepdive-q">
                      <MarkdownText :markdown="q" />
                      <button
                        class="learn-study-deepdive-btn"
                        :disabled="(currentStudyNode && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.loading) || false"
                        @click="toggleDeepDiveAnswer(qIdx)"
                      >
                        <template v-if="currentStudyNode && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.loading">生成中…</template>
                        <template v-else-if="currentStudyNode && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.expanded && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.answer">▾ 收起答案</template>
                        <template v-else-if="currentStudyNode && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.answer">▸ 展开答案</template>
                        <template v-else>✦ 查看 AI 答案</template>
                      </button>
                    </div>
                    <div
                      v-if="currentStudyNode && deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.expanded"
                      class="learn-study-deepdive-answer"
                    >
                      <div
                        v-if="deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.error"
                        class="learn-study-deepdive-error"
                      >{{ deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))!.error }}</div>
                      <MarkdownText
                        v-else
                        :markdown="deepDiveAnswerState.get(deepDiveKey(currentStudyNode.id, qIdx))?.answer || ''"
                      />
                    </div>
                  </li>
                </ul>
              </div>

              <!-- 下一步建议 -->
              <div v-if="studyDoc.nextSteps.length" class="learn-study-nextsteps">
                <h3>→ 下一步建议</h3>
                <ol>
                  <li v-for="(ns, nsIdx) in studyDoc.nextSteps" :key="`ns-${nsIdx}`">
                    <MarkdownText :markdown="ns" />
                  </li>
                </ol>
              </div>

              <!-- 互动 widget（节点 widgetType 不为 none 时自动生成并渲染） -->
              <div v-if="currentNodeWidgetType !== 'none'" class="learn-study-widget">
                <div class="learn-study-widget-head">
                  <h3>
                    <span v-if="currentNodeWidgetType === 'simulation'">🧪 互动模拟</span>
                    <span v-else-if="currentNodeWidgetType === 'diagram'">📊 流程图 / 架构图</span>
                    <span v-else-if="currentNodeWidgetType === 'mindmap'">🧠 思维导图</span>
                    <span v-else-if="currentNodeWidgetType === 'code'">💻 代码窗口</span>
                  </h3>
                  <button
                    class="btn btn-g btn-sm"
                    :disabled="currentWidget?.loading"
                    @click="ensureWidgetForCurrentNode(true)"
                    :title="currentWidget?.html ? '重新生成' : '生成'"
                  >{{ currentWidget?.loading ? '生成中…' : (currentWidget?.html ? '↻ 重新生成' : '生成') }}</button>
                </div>
                <div v-if="currentWidget?.loading" class="learn-study-widget-loading">
                  <span class="learn-chat-send-loading" style="width:16px;height:16px;border-color:rgba(212,132,74,0.3);border-top-color:var(--al)"></span>
                  <span>AI 正在生成互动组件，通常 30-90 秒…</span>
                </div>
                <div v-else-if="currentWidget?.error" class="learn-study-widget-error">
                  {{ currentWidget.error }}（点"重新生成"再试一次）
                </div>
                <iframe
                  v-else-if="currentWidget?.html"
                  class="learn-study-widget-iframe"
                  sandbox="allow-scripts allow-pointer-lock"
                  :srcdoc="currentWidget.html"
                ></iframe>
              </div>

              <!-- 测验 Quiz（用户主动生成，不自动） -->
              <div class="learn-study-quiz">
                <div class="learn-study-quiz-head">
                  <h3>📝 测验</h3>
                  <div class="learn-study-quiz-actions">
                    <button
                      v-if="!currentQuiz?.questions.length || currentQuiz.result"
                      class="btn btn-p btn-sm"
                      :disabled="currentQuiz?.generating || currentQuiz?.loading"
                      @click="loadOrGenerateQuiz(currentQuiz?.questions.length ? true : false)"
                    >
                      {{ currentQuiz?.generating ? '生成中…' : (currentQuiz?.questions.length ? '↻ 重新生成测验' : '✦ 生成测验') }}
                    </button>
                    <button
                      v-if="currentQuiz?.result"
                      class="btn btn-g btn-sm"
                      @click="resetQuiz()"
                    >重新作答</button>
                  </div>
                </div>
                <div v-if="!currentQuiz?.questions.length && !currentQuiz?.generating && !currentQuiz?.loading" class="learn-study-quiz-empty">
                  完成本节内容后，点"生成测验"按钮，AI 会针对本节核心概念出 5-7 道题（简答 / 可在浏览器里跑的 Python·JS 代码题），帮你检验掌握情况。
                </div>
                <div v-if="currentQuiz?.error" class="learn-study-quiz-error">{{ currentQuiz.error }}</div>
                <div v-if="currentQuiz?.questions.length" class="learn-study-quiz-body">
                  <div
                    v-for="(q, qi) in currentQuiz.questions"
                    :key="q.id"
                    class="learn-quiz-question"
                  >
                    <div class="learn-quiz-stem">
                      <span class="learn-quiz-index">{{ qi + 1 }}.</span>
                      <span class="learn-quiz-type">{{ q.type === 'code' ? `代码 · ${q.language}` : '简答' }}</span>
                      <MarkdownText :markdown="q.prompt" />
                    </div>
                    <!-- 简答题：textarea -->
                    <textarea
                      v-if="q.type === 'short'"
                      class="learn-quiz-short"
                      rows="4"
                      placeholder="请用 30-200 字作答…"
                      :value="currentQuiz.answers[q.id]?.text || ''"
                      :disabled="!!currentQuiz.result"
                      @input="setQuizShortAnswer(currentStudyNode!.id, q.id, ($event.target as HTMLTextAreaElement).value)"
                    ></textarea>
                    <!-- 代码题：编辑器 + 运行按钮 + 测试用例可视化 -->
                    <template v-else>
                      <textarea
                        class="learn-quiz-code"
                        :rows="Math.min(Math.max((currentQuiz.answers[q.id]?.code || q.starterCode || '').split('\n').length + 1, 6), 20)"
                        :placeholder="q.language === 'python' ? '在这里写 Python 代码…' : '在这里写 JavaScript 代码…'"
                        :value="currentQuiz.answers[q.id]?.code ?? q.starterCode ?? ''"
                        :disabled="!!currentQuiz.result"
                        spellcheck="false"
                        @input="setQuizCodeAnswer(currentStudyNode!.id, q.id, ($event.target as HTMLTextAreaElement).value)"
                      ></textarea>
                      <div class="learn-quiz-code-toolbar">
                        <button
                          class="btn btn-g btn-sm"
                          :disabled="currentQuiz.answers[q.id]?.running || !!currentQuiz.result"
                          @click="runQuizCodeQuestion(q.id)"
                        >
                          {{ currentQuiz.answers[q.id]?.running ? '运行中…' : '▶ 运行测试' }}
                        </button>
                        <span v-if="currentQuiz.answers[q.id]?.testResults?.length" class="learn-quiz-code-runsum">
                          {{ currentQuiz.answers[q.id]!.testResults!.filter((r) => r.passed).length }} / {{ currentQuiz.answers[q.id]!.testResults!.length }} 通过
                        </span>
                        <button
                          class="btn btn-t btn-sm"
                          type="button"
                          title="把这道题的代码放进右侧编辑器，可以自由实验"
                          @click="openQuizCodeInIde(q.id)"
                        >
                          ⤢ 在编辑器中打开
                        </button>
                      </div>
                      <div v-if="currentQuiz.answers[q.id]?.runError" class="learn-quiz-code-runerror">
                        运行失败：{{ currentQuiz.answers[q.id]!.runError }}
                      </div>
                      <ul v-if="currentQuiz.answers[q.id]?.testResults?.length" class="learn-quiz-tests">
                        <li
                          v-for="(r, ri) in currentQuiz.answers[q.id]!.testResults!"
                          :key="`tr-${q.id}-${ri}`"
                          class="learn-quiz-test"
                          :class="{ 'is-passed': r.passed, 'is-failed': !r.passed }"
                        >
                          <div class="learn-quiz-test-head">
                            <span class="learn-quiz-test-badge">{{ r.passed ? '✓ 通过' : '✗ 失败' }}</span>
                            <span class="learn-quiz-test-label">
                              测试 {{ ri + 1 }}<template v-if="r.hidden"> · 隐藏</template>
                              <template v-if="r.description && !r.hidden"> · {{ r.description }}</template>
                            </span>
                          </div>
                          <template v-if="!r.hidden">
                            <div class="learn-quiz-test-row"><span>输入</span><code>{{ q.testCases?.[ri]?.input || '' }}</code></div>
                            <div class="learn-quiz-test-row"><span>期望</span><code>{{ q.testCases?.[ri]?.expectedOutput || '' }}</code></div>
                            <div class="learn-quiz-test-row"><span>实际</span><code>{{ r.actualOutput || '(无输出)' }}</code></div>
                          </template>
                          <div v-if="r.error" class="learn-quiz-test-error">错误：{{ r.error }}</div>
                        </li>
                      </ul>
                    </template>
                    <!-- 提交后逐题反馈 -->
                    <template v-if="currentQuiz.result && findQuizBreakdown(q.id)">
                      <div
                        class="learn-quiz-feedback"
                        :class="{ 'is-correct': findQuizBreakdown(q.id)!.correct, 'is-wrong': !findQuizBreakdown(q.id)!.correct }"
                      >
                        <div class="learn-quiz-feedback-head">
                          <span v-if="findQuizBreakdown(q.id)!.correct">✓ 答对</span>
                          <span v-else>✗ 答错</span>
                          <span v-if="typeof findQuizBreakdown(q.id)!.partial === 'number'">
                            （得分 {{ Math.round(findQuizBreakdown(q.id)!.partial! * 100) }}%）
                          </span>
                          <span v-if="findQuizBreakdown(q.id)!.testReport">
                            · 测试 {{ findQuizBreakdown(q.id)!.testReport!.passed }} / {{ findQuizBreakdown(q.id)!.testReport!.total }}
                            （隐藏 {{ findQuizBreakdown(q.id)!.testReport!.hiddenPassed }} / {{ findQuizBreakdown(q.id)!.testReport!.hiddenTotal }}）
                          </span>
                        </div>
                        <div v-if="findQuizBreakdown(q.id)!.referenceAnswer && q.type === 'short'" class="learn-quiz-feedback-ref">
                          参考答案：<MarkdownText :markdown="findQuizBreakdown(q.id)!.referenceAnswer!" />
                        </div>
                        <details v-else-if="findQuizBreakdown(q.id)!.referenceAnswer && q.type === 'code'" class="learn-quiz-feedback-ref-code">
                          <summary>查看参考解答</summary>
                          <pre><code>{{ findQuizBreakdown(q.id)!.referenceAnswer }}</code></pre>
                        </details>
                        <div v-if="findQuizBreakdown(q.id)!.explanation" class="learn-quiz-feedback-explain">
                          <MarkdownText :markdown="findQuizBreakdown(q.id)!.explanation!" />
                        </div>
                      </div>
                    </template>
                  </div>
                  <div v-if="!currentQuiz.result" class="learn-quiz-submit-bar">
                    <button class="btn btn-p" :disabled="currentQuiz.submitting" @click="submitQuiz()">
                      {{ currentQuiz.submitting ? '判分中…' : '提交并查看结果' }}
                    </button>
                  </div>
                  <div v-else class="learn-quiz-result-bar" :class="{ 'is-passed': currentQuiz.result.passed }">
                    {{ currentQuiz.result.passed ? '🎉 已通过' : '尚未通过' }} · 得分 {{ currentQuiz.result.score }} / 100 · 及格 {{ currentQuiz.result.passScore }}
                  </div>
                </div>
              </div>

              <!-- 兼容旧格式：如果没有 sections 但有 paragraphs -->
              <template v-if="!studyDoc.sections.length && studyDoc.paragraphs.length">
                <p v-for="(paragraph, index) in studyDoc.paragraphs" :key="`paragraph-${index}`">{{ paragraph }}</p>
                <h3 v-if="studyDoc.bullets.length">本节重点</h3>
                <ul v-if="studyDoc.bullets.length" class="learn-study-bullets">
                  <li v-for="(bullet, index) in studyDoc.bullets" :key="`bullet-${index}`">{{ bullet }}</li>
                </ul>
                <div v-if="studyDoc.note" class="learn-study-note">{{ studyDoc.note }}</div>
              </template>
            </div>
          </div>

          <div class="learn-study-resource-board">
            <div class="learn-resource-group">
              <div class="learn-resource-group-head">
                <div class="learn-side-label">视频推荐</div>
                <div class="learn-resource-group-actions">
                  <span v-if="currentStudyNode && nodeRecommendLoading.has(currentStudyNode.id)">推荐生成中…</span>
                  <span v-else>{{ studyDoc.videos.length }} 个相关</span>
                  <button class="learn-resource-refresh" :disabled="!!(currentStudyNode && nodeRecommendLoading.has(currentStudyNode.id))" @click="refreshRecommendations()">换一批</button>
                </div>
              </div>
              <div v-if="currentStudyNode && nodeRecommendError.get(currentStudyNode.id)" class="learn-resource-empty">
                推荐获取失败：{{ nodeRecommendError.get(currentStudyNode.id) }}
              </div>
              <div v-else-if="!studyDoc.videos.length && currentStudyNode && !nodeRecommendLoading.has(currentStudyNode.id)" class="learn-resource-empty">
                没有匹配的视频。可以发布相关视频后点「换一批」再试。
              </div>
              <div class="learn-resource-grid">
                <div
                  v-for="(item, index) in studyDoc.videos"
                  :key="`video-${item.id || index}`"
                  class="learn-resource-card"
                  :class="{ 'is-clickable': !!item.routeTo }"
                  @click="openRecommendation(item)"
                >
                  <div class="learn-resource-cover" :class="item.coverTone || 'video-alt-1'">{{ item.coverLabel || item.title }}</div>
                  <div class="learn-resource-body">
                    <div class="learn-resource-meta">
                      <span class="learn-resource-tag">{{ item.tag }}</span>
                      <span class="learn-resource-author">作者：{{ item.author }}</span>
                      <span v-if="item.meta">{{ item.meta }}</span>
                    </div>
                    <strong>{{ item.title }}</strong>
                    <p>{{ item.description }}</p>
                  </div>
                </div>
              </div>
            </div>

            <div class="learn-resource-group">
              <div class="learn-resource-group-head">
                <div class="learn-side-label">帖子推荐</div>
                <div class="learn-resource-group-actions">
                  <span v-if="currentStudyNode && nodeRecommendLoading.has(currentStudyNode.id)">推荐生成中…</span>
                  <span v-else>{{ studyDoc.posts.length }} 个相关</span>
                  <button class="learn-resource-refresh" :disabled="!!(currentStudyNode && nodeRecommendLoading.has(currentStudyNode.id))" @click="refreshRecommendations()">换一批</button>
                </div>
              </div>
              <div v-if="!studyDoc.posts.length && currentStudyNode && !nodeRecommendLoading.has(currentStudyNode.id) && !nodeRecommendError.get(currentStudyNode.id)" class="learn-resource-empty">
                没有匹配的帖子。可以发布相关内容后点「换一批」再试。
              </div>
              <div class="learn-resource-grid">
                <div
                  v-for="(item, index) in studyDoc.posts"
                  :key="`post-${item.id || index}`"
                  class="learn-resource-card"
                  :class="{ 'is-clickable': !!item.routeTo }"
                  @click="openRecommendation(item)"
                >
                  <div class="learn-resource-post-badge">帖</div>
                  <div class="learn-resource-body">
                    <div class="learn-resource-meta">
                      <span class="learn-resource-tag">{{ item.tag }}</span>
                      <span class="learn-resource-author">作者：{{ item.author }}</span>
                      <span v-if="item.meta">{{ item.meta }}</span>
                    </div>
                    <strong>{{ item.title }}</strong>
                    <p>{{ item.description }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="learn-study-footer-nav">
            <div class="learn-study-footer-copy">
              <strong>准备进入下一节：{{ nextMainNode()?.title || '继续复盘当前节点' }}</strong>
              <span>{{ nextMainNode()?.description || '如果你还没准备好进入下一节，也可以先回到知识树继续生成支线或向学习助手提问。' }}</span>
            </div>
            <div style="display:flex; gap:10px; flex-wrap:wrap">
              <button class="btn btn-g btn-sm" @click="completeNode(currentStudyNode.id)">完成本节</button>
              <button class="btn btn-g btn-sm" @click="studyBranchVisible = true; studyBranchInput = ''">✨ 生成支线</button>
              <button class="learn-study-next-btn" :disabled="!nextMainNode()" @click="nextMainNode() && startLearning(nextMainNode()!.id)">
                <span>进入下一节</span>
                <span class="learn-study-next-arrow">→</span>
              </button>
            </div>
          </div>

          <!-- 浮动「再解释」按钮：选中文本后出现，点了之后调 AI 在原位展开二级解释 -->
          <Teleport to="body">
            <button
              v-if="selectionTool"
              class="learn-explain-floater"
              :style="{ left: `${selectionTool.x}px`, top: `${selectionTool.y}px` }"
              @mousedown.prevent
              @click="triggerNestedExplain"
            >✦ 再解释「{{ selectionTool.text.length > 8 ? selectionTool.text.slice(0, 8) + '…' : selectionTool.text }}」</button>
          </Teleport>
        </div>
      </section>

      <!-- 支线生成浮层（study 模式内，Alt+I 唤出），独立于 learn-study-shell 的 v-if 之外 -->
      <div v-if="viewMode === 'study' && studyBranchVisible" class="learn-study-branch-panel" style="max-width:940px;margin:20px auto;width:100%;">
        <div class="learn-study-branch-head">
          <div>
            <strong>✨ 生成支线节点</strong>
            <span>基于「{{ currentStudyNode?.title || '当前节点' }}」生成新的支线学习分岔</span>
          </div>
          <button class="btn btn-g btn-xs" @click="studyBranchVisible = false">关闭</button>
        </div>
        <div class="learn-study-branch-body">
          <input
            ref="studyBranchInputRef"
            v-model="studyBranchInput"
            class="input"
            placeholder="例：补一条关于工程优化的支线，或直接回车自动生成"
            :disabled="studyBranchGenerating"
            @keydown.enter.prevent="generateStudyBranch()"
          />
          <button class="btn btn-p btn-sm" :disabled="studyBranchGenerating" @click="generateStudyBranch()">
            {{ studyBranchGenerating ? '生成中…' : '生成支线' }}
          </button>
        </div>
        <div class="learn-study-branch-suggestions">
          <button type="button" @click="studyBranchInput = '补一条关于工程优化的支线'">工程优化</button>
          <button type="button" @click="studyBranchInput = '补一条关于论文对比的支线'">论文对比</button>
          <button type="button" @click="studyBranchInput = '补一条关于实验复盘的支线'">实验复盘</button>
          <button type="button" @click="studyBranchInput = '补一条关于概念深入的支线'">概念深入</button>
        </div>
        <div class="learn-study-branch-hint">按 Alt+I 唤出/关闭。生成的支线会挂在当前节点下，显示在左侧继续学习栏。</div>
      </div>
    </main>

    <aside class="learn-ai-side" :class="{ collapsed: aiCollapsed }">
      <div class="learn-ai-head">
        <div class="learn-ai-head-top">
          <div class="learn-ai-title">
            <strong>✦ 学习助手</strong>
            <span>可基于当前节点总结理解、生成测验题，或继续扩展支线。</span>
          </div>
          <button class="learn-ai-toggle-mini" @click.stop="aiCollapsed = true">
            <svg viewBox="0 0 24 24" fill="none"><path d="M15 6L9 12L15 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>

      <div class="ai-chat-msgs">
        <div v-for="(message, index) in aiMessages" :key="`ai-msg-${index}`" class="ai-msg" :class="message.role === 'assistant' ? 'bot' : 'user'">{{ message.content }}</div>
      </div>

      <div class="ai-input-wrap">
        <input v-model="aiInput" class="input" placeholder="提问当前学习节点…" @keydown.enter.prevent="sendAi()" />
        <button class="btn btn-p btn-sm" :disabled="aiSending" @click="sendAi()">发送</button>
      </div>
    </aside>

    <!-- 右侧编程环境 IDE 抽屉（按需打开 + Monaco 按需加载） -->
    <CodeEnvIde
      v-if="viewMode === 'study' && currentStudyNode"
      ref="codeIdeRef"
      :open="codeIdeOpen"
      :node-id="currentStudyNode?.id"
      :node-context="currentNodeContextSummary"
      :initial-files="codeIdeInitialFiles"
      :initial-language="codeIdeInitialLanguage"
      @close="closeCodeIde"
    />

    <!-- 右下角水豚学习助手 -->
    <CapybaraAssistant
      v-if="viewMode === 'study' && currentStudyNode"
      ref="capybaraRef"
      :editor-open="codeIdeOpen"
      :node-title="currentStudyNode?.title"
      :node-context="currentNodeContextSummary"
      :assistant-open="!aiCollapsed"
      @open-editor="openCodeIde"
      @open-ask="aiCollapsed = false"
      @generate-code-to-editor="onCapybaraGenerateCode"
    />
  </div>
</template>

<style scoped>
#page-learn {
  --tx: #fff6eb;
  --tx2: rgba(255, 240, 228, 0.82);
  --tx3: rgba(255, 233, 214, 0.48);
  --bd: rgba(255, 255, 255, 0.06);
  --bd2: rgba(212, 132, 74, 0.28);
  --s1: rgba(255, 255, 255, 0.03);
  --s2: rgba(255, 255, 255, 0.045);
  --ad: rgba(212, 132, 74, 0.14);
  --al: #f0b56d;
  display: flex;
  min-height: calc(100vh - 64px);
  background: #110f0d;
  color: var(--tx);
  overflow: hidden;
}

.learn-sidebar {
  width: 224px;
  min-width: 224px;
  background: #171513;
  border-right: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  position: relative;
  /* width 由 inline style 控制，拖动时若有 transition 会卡顿；折叠时另设 collapsed 类做动画 */
  overflow: visible;
}
.learn-sidebar.collapsed {
  transition: width 0.22s ease, min-width 0.22s ease, opacity 0.22s ease;
}
/* 让 sb-main / overview 内部仍可滚动而不至于裸露 */
.learn-sb-main { overflow: hidden; }

.learn-sidebar.collapsed {
  width: 0 !important;
  min-width: 0;
  opacity: 0;
  border-right-color: transparent;
}

.learn-expand-strip {
  position: absolute;
  left: 224px;
  top: 98px;
  width: 18px;
  height: 44px;
  border-radius: 0 11px 11px 0;
  border: 0.5px solid rgba(212, 132, 74, 0.22);
  border-left: none;
  background: linear-gradient(180deg, rgba(37, 30, 26, 0.98), rgba(24, 20, 18, 0.98));
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: rgba(255, 255, 255, 0.76);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.22);
  transition: left 0.2s, color 0.2s, box-shadow 0.2s;
  z-index: 5;
  padding: 0;
}

.learn-sidebar.collapsed + .learn-expand-strip { left: 0; }
.learn-sidebar.collapsed + .learn-expand-strip svg { transform: rotate(180deg); }
.learn-expand-strip:hover,
.learn-ai-expand-strip:hover { color: #fff; box-shadow: 0 14px 28px rgba(0, 0, 0, 0.3); }
.learn-expand-strip svg,
.learn-ai-expand-strip svg { width: 11px; height: 11px; transition: transform 0.2s ease; }

.learn-sb-head {
  padding: 16px 12px 12px;
  border-bottom: 0.5px solid var(--bd);
  display: flex;
  align-items: flex-start;
}

.learn-sb-hero {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.learn-sb-hero-icon {
  width: 34px;
  height: 34px;
  min-width: 34px;
  border-radius: 10px;
  background: var(--ad);
  border: 0.5px solid rgba(212, 132, 74, 0.32);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--al);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.04);
}

.learn-sb-hero-icon svg {
  width: 18px;
  height: 18px;
}

.learn-sb-hero-copy {
  font-size: 13.5px;
  line-height: 1.75;
  color: #fff;
  padding-top: 2px;
}

.learn-sb-kicker {
  font-size: 11px;
  color: var(--tx3);
  margin-bottom: 6px;
  line-height: 1.7;
}

.learn-sb-title,
.learn-study-goal {
  font-size: 17px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.45;
}

.learn-sb-main {
  flex: 1;
  overflow-y: auto;
  padding: 12px 10px 16px;
}

.learn-sidebar-overview { position: relative; display: flex; flex-direction: column; min-height: 100%; overflow: visible; }
.learn-sidebar-study { display: none; flex-direction: column; gap: 14px; }
.learn-study-head { display: none; width: 100%; }
.learn-side-tree-card,
.learn-continue-panel {
  background: linear-gradient(180deg, rgba(35, 29, 25, 0.96), rgba(22, 18, 15, 0.985));
  border: 0.5px solid rgba(212, 132, 74, 0.14);
  border-radius: 20px;
  padding: 13px 13px 12px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03), 0 16px 30px rgba(0, 0, 0, 0.18);
}

.learn-side-label {
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: rgba(255, 233, 214, 0.58);
  text-transform: uppercase;
  margin: 0 0 10px;
}

.learn-path-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: min(468px, calc(100vh - 312px));
  max-height: 468px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.learn-path-stack.is-grid {
  display: grid;
  /* grid-template-columns 由 inline style 提供 */
  grid-auto-rows: min-content;
  align-content: start;
}
.learn-path-stack::-webkit-scrollbar { display: none; }

/* 顶部多选 / 删除按钮区域 */
.learn-side-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.learn-side-actions .learn-side-btn { margin-bottom: 0; flex: 1 1 auto; min-width: 0; }
.learn-side-btn-secondary,
.learn-side-btn-danger {
  flex: 0 0 auto;
  padding: 0 12px;
  height: 36px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
}
.learn-side-btn-secondary.is-active {
  background: rgba(212, 132, 74, 0.22);
  border-color: rgba(212, 132, 74, 0.55);
  color: var(--al);
}
.learn-side-btn-danger {
  background: rgba(232, 137, 106, 0.16);
  border-color: rgba(232, 137, 106, 0.42);
  color: #e8896a;
}
.learn-side-btn-danger:disabled { opacity: 0.45; cursor: not-allowed; }

/* 卡片：拖动/选中态视觉 */
.learn-path-card { position: relative; cursor: grab; user-select: none; }
.learn-path-card:active { cursor: grabbing; }
.learn-path-card.is-dragging { opacity: 0.42; transform: scale(0.97); }
.learn-path-card.is-drag-over { box-shadow: 0 0 0 2px rgba(212,132,74,0.55); }
.learn-path-card.is-picked {
  background: linear-gradient(180deg, rgba(212, 132, 74, 0.20), rgba(212, 132, 74, 0.08));
  border-color: rgba(212, 132, 74, 0.65);
}
.learn-path-pick {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 16px;
  height: 16px;
  accent-color: var(--al);
  cursor: pointer;
  margin: 0;
}
.learn-path-stack.is-pick-mode .learn-path-card { cursor: pointer; }

/* 拖动手柄：侧栏右边缘 */
.learn-sidebar-resizer {
  position: absolute;
  right: -3px;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 5;
  background: transparent;
  transition: background 0.12s;
}
.learn-sidebar-resizer:hover,
.learn-sidebar-resizer.is-active {
  background: linear-gradient(to right, transparent 33%, rgba(212, 132, 74, 0.55) 50%, transparent 67%);
}

/* 滚动周视图（GitHub 风） */
.learn-heat-rolling-months {
  display: grid;
  margin-bottom: 4px;
  align-items: end;
  font-size: 9.5px;
  color: var(--tx3);
  line-height: 1;
  height: 12px;
}
.learn-heat-rolling-month { white-space: nowrap; }
.learn-heat-spacer { width: 18px; }
.learn-heat-rolling-grid {
  display: grid;
  grid-template-columns: 18px 1fr;
  gap: 4px;
}
.learn-heat-rolling-weekdays {
  display: grid;
  grid-template-rows: repeat(7, 1fr);
  gap: 2px;
  font-size: 9.5px;
  color: var(--tx3);
  line-height: 1;
  align-items: center;
}
.learn-heatmap-rolling {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 1fr);
  gap: 2px;
  width: 100%;
}
.learn-heatmap-rolling .learn-heat-cell {
  aspect-ratio: 1 / 1;
  width: 100%;
}
.learn-path-card {
  background: linear-gradient(180deg, rgba(35, 31, 28, 0.94), rgba(22, 20, 18, 0.96));
  border: 0.5px solid rgba(255, 255, 255, 0.05);
  border-radius: 14px;
  padding: 10px 12px 9px;
  cursor: pointer;
  transition: all 0.2s;
}

.learn-path-card:hover { transform: translateY(-1px); border-color: rgba(212, 132, 74, 0.38); }
.learn-path-card.active {
  background: linear-gradient(180deg, rgba(64, 46, 30, 0.96), rgba(43, 31, 21, 0.94));
  border-color: rgba(212, 132, 74, 0.75);
  box-shadow: 0 0 0 1px rgba(212, 132, 74, 0.18), 0 16px 40px rgba(0, 0, 0, 0.22);
}

.learn-path-name { font-size: 13.5px; font-weight: 700; color: var(--tx); margin-bottom: 4px; display: flex; align-items: center; gap: 6px; }
.learn-path-card.is-draft {
  border-style: dashed;
  background: linear-gradient(180deg, rgba(212, 132, 74, 0.08), rgba(212, 132, 74, 0.03));
  border-color: rgba(212, 132, 74, 0.42);
}
.learn-path-card.is-draft.active {
  border-color: rgba(212, 132, 74, 0.75);
  box-shadow: 0 0 0 1px rgba(212, 132, 74, 0.18);
}
.learn-path-draft-tag {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  color: #d4844a;
  background: rgba(212, 132, 74, 0.18);
  letter-spacing: 0.04em;
}
.learn-path-draft-hint { color: rgba(212, 132, 74, 0.78); font-weight: 600; }
:root[data-theme='light'] #page-learn .learn-path-card.is-draft {
  background: linear-gradient(180deg, rgba(255, 240, 226, .9), rgba(252, 247, 240, .85));
  border-color: rgba(201, 120, 82, 0.5);
}
:root[data-theme='light'] #page-learn .learn-path-draft-tag {
  color: #b46336;
  background: rgba(212, 132, 74, 0.18);
}
.learn-path-meta { font-size: 10.5px; color: var(--tx3); margin-bottom: 8px; line-height: 1.55; }
.learn-path-progress { height: 4px; background: rgba(255,255,255,.06); border-radius: 999px; overflow: hidden; margin-bottom: 5px; }
.learn-path-progress > span { display: block; height: 100%; border-radius: 999px; }
.learn-path-value { font-size: 10px; color: var(--tx3); }
.learn-side-btn { width: 100%; justify-content: center; height: 36px; border-radius: 12px; font-size: 12.5px; font-weight: 600; margin-bottom: 10px; }

.learn-sb-bottom {
  padding: 8px 10px 10px;
  border-top: 0.5px solid var(--bd);
  background: linear-gradient(180deg, rgba(255,255,255,.01), rgba(255,255,255,.015));
}

.learn-heat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 6px;
}
.learn-heat-title { font-size: 11.5px; color: var(--tx); font-weight: 600; flex: 1; text-align: center; }
.learn-heat-nav {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: none;
  background: rgba(255,255,255,0.05);
  color: var(--tx2);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background .12s, color .12s;
}
.learn-heat-nav:hover:not(:disabled) { background: rgba(212, 132, 74, 0.18); color: var(--al); }
.learn-heat-nav:disabled { opacity: 0.35; cursor: not-allowed; }

.learn-heat-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
  margin-bottom: 4px;
}
.learn-heat-weekdays span {
  text-align: center;
  font-size: 9.5px;
  color: var(--tx3);
  line-height: 1;
}

/* 月历模式：7 列 × 多行；方块大、紧贴 */
.learn-heatmap-month {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  grid-auto-rows: 1fr;
  gap: 2px;
  width: 100%;
}
.learn-heatmap-month .learn-heat-cell {
  /* 比例 1.25:1，方块比正方形宽一点 */
  aspect-ratio: 1.25 / 1;
  width: 100%;
}
.learn-heat-cell,
.learn-heat-legend-scale span {
  border-radius: 3px;
  background: #2a2521;
  border: 0.5px solid rgba(255,255,255,.04);
  cursor: default;
  transition: transform .12s;
  min-width: 0;
}
.learn-heat-cell.is-padding { background: transparent; border-color: transparent; }
.learn-heat-legend-scale span { width: 10px; height: 10px; display: inline-block; border-radius: 2px; }
.learn-heat-month-summary { font-size: 10px; color: var(--tx3); flex: 1; }
.learn-heat-cell:hover { transform: scale(1.18); border-color: rgba(212, 132, 74, 0.6); }
.learn-heat-cell.is-today { outline: 1px solid rgba(212, 132, 74, 0.7); outline-offset: 1px; }
.learn-heat-cell.lv1,
.learn-heat-legend-scale span.lv1 { background: #243429; border-color: rgba(116,196,118,.12); }
.learn-heat-cell.lv2,
.learn-heat-legend-scale span.lv2 { background: #375b3f; border-color: rgba(116,196,118,.18); }
.learn-heat-cell.lv3,
.learn-heat-legend-scale span.lv3 { background: #4f8d58; border-color: rgba(162,233,166,.22); }
.learn-heat-cell.lv4,
.learn-heat-legend-scale span.lv4 { background: #7dcb83; border-color: rgba(196,255,198,.28); }
.learn-heat-legend { display: flex; align-items: center; justify-content: flex-end; gap: 5px; margin-top: 6px; font-size: 9.5px; color: var(--tx3); }
.learn-heat-legend-scale { display: flex; align-items: center; gap: 2px; }
.learn-streak { display: flex; align-items: center; gap: 5px; color: var(--tx2); font-size: 10.5px; margin-top: 6px; }
.learn-streak-empty { color: var(--tx3); }

.learn-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
  position: relative;
  background: radial-gradient(circle at top, rgba(212, 132, 74, 0.08), transparent 36%);
}

.learn-chat-view,
.learn-study-view { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.learn-chat-view {
  max-width: 800px;
  width: 100%;
  margin: 0 auto;
  padding: 0;
  overflow: hidden;
  position: relative;
}
.learn-chat-hero { text-align: center; padding: 56px 24px 18px; flex-shrink: 0; }
.learn-chat-hero .mark {
  width: 64px;
  height: 64px;
  border-radius: 20px;
  background: rgba(212, 132, 74, 0.12);
  border: 0.5px solid rgba(212, 132, 74, 0.35);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  color: var(--al);
  margin-bottom: 16px;
}
.learn-chat-hero h2 { margin: 0; font-size: 42px; line-height: 1.25; }
.learn-chat-hero p { margin: 12px 0 0; color: var(--tx3); font-size: 14px; }

/* 消息滚动区 */
.learn-chat-msgs {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 8px 24px 16px;
  overflow-y: auto;
  min-height: 0;
}
.learn-chat-msgs.has-messages {
  padding-top: 24px;
}
.learn-chat-msgs::-webkit-scrollbar { width: 4px; }
.learn-chat-msgs::-webkit-scrollbar-track { background: transparent; }
.learn-chat-msgs::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }

/* 欢迎快捷提示 */
.learn-chat-welcome-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  padding: 12px 0 8px;
}
.learn-chat-hint-chip {
  padding: 8px 16px;
  border-radius: 20px;
  background: var(--s2);
  border: 0.5px solid rgba(255,255,255,0.08);
  font-size: 12.5px;
  color: var(--tx2);
  cursor: pointer;
  transition: all 0.15s;
  user-select: none;
}
.learn-chat-hint-chip:hover {
  background: rgba(212, 132, 74, 0.12);
  border-color: rgba(212, 132, 74, 0.35);
  color: var(--tx);
}

/* 消息气泡 */
.learn-chat-msg {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  max-width: 100%;
  width: 100%;
}
.learn-chat-msg.user {
  flex-direction: row-reverse;
  justify-content: flex-start;
}
.learn-chat-bot-avatar {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(212, 132, 74, 0.15);
  border: 0.5px solid rgba(212, 132, 74, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: var(--al);
  margin-top: 2px;
}
.learn-chat-msg-content {
  max-width: min(72%, 560px);
  padding: 12px 16px;
  border-radius: 16px;
  font-size: 13px;
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: break-word;
}
.learn-chat-msg.bot .learn-chat-msg-content {
  background: var(--s2);
  color: var(--tx2);
  border-radius: 4px 16px 16px 16px;
}
.learn-chat-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: -4px 0 12px 36px;
}
.learn-chat-option-chip {
  border: 1px solid rgba(212, 132, 74, 0.42);
  background: rgba(212, 132, 74, 0.08);
  color: var(--tx);
  font-size: 12.5px;
  padding: 6px 12px;
  border-radius: 999px;
  cursor: pointer;
  transition: background .12s, transform .08s, border-color .12s;
  font-family: inherit;
}
.learn-chat-option-chip:hover:not(:disabled) {
  background: rgba(212, 132, 74, 0.18);
  border-color: rgba(212, 132, 74, 0.62);
  transform: translateY(-1px);
}
.learn-chat-option-chip:active:not(:disabled) { transform: translateY(0); }
.learn-chat-option-chip:disabled { opacity: 0.45; cursor: not-allowed; }
:root[data-theme='light'] #page-learn .learn-chat-option-chip {
  background: rgba(255, 240, 226, 0.85);
  border-color: rgba(201, 120, 82, 0.42);
}
:root[data-theme='light'] #page-learn .learn-chat-option-chip:hover:not(:disabled) {
  background: rgba(255, 232, 210, 1);
  border-color: rgba(201, 120, 82, 0.65);
}
.learn-chat-msg.user .learn-chat-msg-content {
  background: linear-gradient(135deg, rgba(212, 132, 74, 0.22), rgba(241, 191, 119, 0.16));
  color: var(--tx);
  border: 0.5px solid rgba(212, 132, 74, 0.35);
  border-radius: 16px 4px 16px 16px;
  /* 用户消息：让气泡宽度贴合内容，不强制撑满 */
  width: fit-content;
  min-width: 80px;
}

/* 打字光标 */
.learn-chat-cursor {
  display: inline-block;
  width: 2px;
  height: 14px;
  background: var(--al);
  margin-left: 2px;
  vertical-align: middle;
  animation: blink 0.8s step-end infinite;
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0; }
}

/* 思考中动画 */
.learn-chat-thinking-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px !important;
  background: rgba(212, 132, 74, 0.08);
  border: 0.5px solid rgba(212, 132, 74, 0.18);
}
.learn-chat-thinking-label {
  font-size: 13px;
  color: var(--al);
  letter-spacing: 0.3px;
  animation: thinking-label-pulse 1.6s ease-in-out infinite;
}
@keyframes thinking-label-pulse {
  0%, 100% { opacity: 0.7; }
  50% { opacity: 1; }
}
.learn-chat-thinking {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 36px;
}
.learn-chat-thinking span {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--al);
  opacity: 0.5;
  animation: thinking-bounce 1.2s ease-in-out infinite;
}
.learn-chat-thinking span:nth-child(2) { animation-delay: 0.2s; }
.learn-chat-thinking span:nth-child(3) { animation-delay: 0.4s; }
@keyframes thinking-bounce {
  0%, 80%, 100% { transform: scale(0.8); opacity: 0.4; }
  40% { transform: scale(1.2); opacity: 1; }
}

/* 底部固定输入框 —— Claude 风格的极简输入条（无背景块） */
.learn-chat-input-bar {
  flex-shrink: 0;
  padding: 8px 24px 18px;
  background: transparent;
  border-top: none;
}
.learn-chat-input-wrap {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  background: transparent;
  border: 1px solid rgba(255,255,255,0.10);
  border-radius: 16px;
  padding: 10px 10px 10px 10px;
  transition: border-color 0.15s, box-shadow 0.15s;
  max-width: 820px;
  margin: 0 auto;
  box-shadow: 0 1px 0 rgba(255,255,255,0.02) inset;
}

/* 附件 chips */
.learn-chat-attachments {
  max-width: 820px;
  margin: 0 auto 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.learn-chat-att-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 6px 4px 8px;
  border-radius: 10px;
  background: rgba(255,255,255,0.05);
  border: 0.5px solid rgba(255,255,255,0.10);
  font-size: 12px;
  color: var(--tx2);
  max-width: 260px;
}
.learn-chat-att-chip.is-error {
  background: rgba(232, 137, 106, 0.10);
  border-color: rgba(232, 137, 106, 0.32);
  color: #e8896a;
}
.learn-chat-att-chip.is-uploading { opacity: 0.85; }
.learn-chat-att-icon { font-size: 14px; line-height: 1; }
.learn-chat-att-thumb {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  object-fit: cover;
  flex-shrink: 0;
}
.learn-chat-att-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 130px;
}
.learn-chat-att-status {
  font-size: 10.5px;
  color: var(--tx3);
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(255,255,255,0.04);
}
.learn-chat-att-remove {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: none;
  background: rgba(255,255,255,0.06);
  color: var(--tx2);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.learn-chat-att-remove:hover { background: rgba(232, 137, 106, 0.2); color: #e8896a; }
.learn-chat-att-btn {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: transparent;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tx2);
  transition: all 0.15s;
}
.learn-chat-att-btn:hover:not(:disabled) { background: rgba(255,255,255,0.06); color: var(--tx); }
.learn-chat-att-btn:disabled { opacity: 0.4; cursor: not-allowed; }

:root[data-theme='light'] #page-learn .learn-chat-att-chip {
  background: rgba(255,255,255,0.65);
  border-color: rgba(112, 101, 89, 0.18);
  color: #5a4e3e;
}
:root[data-theme='light'] #page-learn .learn-chat-att-status {
  background: rgba(112, 101, 89, 0.08);
  color: #8a7868;
}
:root[data-theme='light'] #page-learn .learn-chat-att-remove {
  background: rgba(112, 101, 89, 0.10);
  color: #8a7868;
}
:root[data-theme='light'] #page-learn .learn-chat-att-btn:hover:not(:disabled) {
  background: rgba(112, 101, 89, 0.10);
  color: #5a4e3e;
}
.learn-chat-input-wrap:focus-within {
  border-color: rgba(212, 132, 74, 0.55);
  box-shadow: 0 0 0 2px rgba(212, 132, 74, 0.10);
}
.learn-chat-textarea {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--tx);
  font-size: 13.5px;
  line-height: 1.6;
  resize: none;
  min-height: 22px;
  max-height: 120px;
  overflow-y: auto;
  font-family: inherit;
}
.learn-chat-textarea::placeholder { color: var(--tx3); }
.learn-chat-send-btn {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--al);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  transition: all 0.15s;
  margin-bottom: 1px;
}
.learn-chat-send-btn:hover:not(:disabled) { background: var(--al-h, #c97a3a); transform: scale(1.05); }
.learn-chat-send-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.learn-chat-send-loading {
  display: inline-block;
  width: 14px;
  height: 14px;
  border: 2px solid rgba(255,255,255,0.3);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.learn-plan-confirm-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.learn-plan-confirm-spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 1.5px solid rgba(255,255,255,0.32);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
.learn-plan-confirm-status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(212, 132, 74, 0.10);
  border: 0.5px solid rgba(212, 132, 74, 0.28);
  font-size: 12px;
  color: var(--al);
  line-height: 1.6;
}
.learn-plan-confirm-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--al);
  box-shadow: 0 0 0 3px rgba(212, 132, 74, 0.22);
  animation: pulse-dot 1.2s ease-in-out infinite;
  flex-shrink: 0;
}
@keyframes pulse-dot {
  0%, 100% { opacity: 0.6; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.15); }
}

/* 学习节点空状态（未生成内容、未在生成中） */
.learn-study-empty {
  max-width: 520px;
  margin: 60px auto 0;
  padding: 36px 28px;
  text-align: center;
  background: linear-gradient(180deg, rgba(212, 132, 74, 0.08), rgba(212, 132, 74, 0.02));
  border: 0.5px dashed rgba(212, 132, 74, 0.32);
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.learn-study-empty-art {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}
.learn-study-empty-mascot {
  font-size: 64px;
  line-height: 1;
  animation: capy-wave 2.6s ease-in-out infinite;
  filter: drop-shadow(0 6px 16px rgba(212, 132, 74, 0.22));
}
.learn-study-empty-mascot .emoji-wave { display: inline-block; }
.learn-study-empty-sparkles {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  color: var(--al);
}
.learn-study-empty-sparkles span {
  position: absolute;
  font-size: 18px;
  opacity: 0;
  animation: capy-spark 3.2s ease-in-out infinite;
}
.learn-study-empty-sparkles span:nth-child(1) { left: -8px; top: 4px; animation-delay: 0s; }
.learn-study-empty-sparkles span:nth-child(2) { right: -10px; top: 18px; animation-delay: 0.7s; font-size: 14px; }
.learn-study-empty-sparkles span:nth-child(3) { left: 50%; bottom: -4px; transform: translateX(-50%); animation-delay: 1.4s; font-size: 12px; }
@keyframes capy-wave {
  0%, 100% { transform: translateY(0) rotate(-2deg); }
  50% { transform: translateY(-6px) rotate(2deg); }
}
@keyframes capy-spark {
  0%, 100% { opacity: 0; transform: scale(0.6); }
  40% { opacity: 1; transform: scale(1.1); }
}
.learn-study-empty-title {
  margin: 4px 0 0;
  font-size: 22px;
  font-weight: 700;
  color: var(--tx);
}
.learn-study-empty-msg {
  margin: 0;
  font-size: 13.5px;
  color: var(--tx2);
  line-height: 1.85;
  max-width: 420px;
}
.learn-study-empty-hint {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--tx3);
}
:root[data-theme='light'] #page-learn .learn-study-empty {
  background: linear-gradient(180deg, rgba(255, 245, 234, .96), rgba(252, 247, 240, .92));
  border-color: rgba(201, 120, 82, 0.32);
}
.learn-chat-input-hint { font-size: 11px; color: var(--tx3); margin-top: 7px; text-align: center; max-width: 820px; margin-left: auto; margin-right: auto; }
:root[data-theme='light'] #page-learn .learn-chat-input-wrap {
  background: rgba(255,255,255,.55);
  border-color: rgba(112, 101, 89, 0.22);
  box-shadow: 0 2px 14px rgba(112,101,89,.06);
}
:root[data-theme='light'] #page-learn .learn-chat-input-wrap:focus-within {
  border-color: rgba(201, 120, 82, 0.55);
  box-shadow: 0 0 0 2px rgba(201, 120, 82, 0.12);
}

/* 学习路径草案卡片 */
.learn-plan-draft {
  margin-top: 4px;
  padding: 18px 18px 16px;
  border-radius: 18px;
  background: linear-gradient(160deg, rgba(212, 132, 74, 0.08), rgba(18, 16, 14, 0.6));
  border: 0.5px solid rgba(212, 132, 74, 0.3);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.learn-plan-draft-head { display: flex; flex-direction: column; gap: 4px; }
.learn-plan-draft-kicker { font-size: 11px; letter-spacing: .08em; color: var(--al); text-transform: uppercase; }
.learn-plan-draft-title { font-size: 18px; font-weight: 700; color: var(--tx); line-height: 1.35; }
.learn-plan-draft-desc { font-size: 12px; color: var(--tx2); line-height: 1.7; }
.learn-plan-draft-origin { font-size: 11px; color: var(--tx3); margin-top: 4px; }
.learn-plan-draft-nodes {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.learn-plan-draft-node {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(14, 13, 11, 0.55);
  border: 0.5px solid rgba(255, 255, 255, 0.05);
}
.learn-plan-draft-node-index {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  background: rgba(212, 132, 74, 0.18);
  color: var(--al);
}
.learn-plan-draft-node-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.learn-plan-draft-node-title { font-size: 13px; font-weight: 600; color: var(--tx); }
.learn-plan-draft-node-desc { font-size: 11.5px; color: var(--tx2); line-height: 1.65; }
.learn-plan-draft-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.learn-plan-draft-hint { font-size: 11px; color: var(--tx3); line-height: 1.6; }
.learn-plan-draft-lock-hint {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 11.5px;
  color: var(--tx2);
  line-height: 1.6;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(212, 132, 74, 0.10);
  border: 0.5px dashed rgba(212, 132, 74, 0.32);
}
.learn-plan-draft-lock-hint-text { flex: 1; min-width: 0; }
.learn-plan-draft-lock-hint strong { color: var(--al); }
.learn-plan-draft-select-all {
  flex: none;
  align-self: flex-start;
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(212, 132, 74, 0.18);
  border: 0.5px solid rgba(212, 132, 74, 0.42);
  color: var(--al);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.learn-plan-draft-select-all:hover { background: rgba(212, 132, 74, 0.32); }
.learn-plan-draft-node {
  position: relative;
  transition: background .15s, border-color .15s;
}
.learn-plan-draft-node-check {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}
.learn-plan-draft-node-check input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--al);
  cursor: pointer;
  margin: 0;
}
.learn-plan-draft-node.is-locked {
  background: rgba(212, 132, 74, 0.14);
  border-color: rgba(212, 132, 74, 0.45);
}
.learn-plan-draft-node.is-locked .learn-plan-draft-node-index {
  background: rgba(212, 132, 74, 0.32);
}
:root[data-theme='light'] #page-learn .learn-plan-draft-lock-hint {
  background: rgba(212, 132, 74, 0.10);
  border-color: rgba(201, 120, 82, 0.38);
  color: #6a4a32;
}
:root[data-theme='light'] #page-learn .learn-plan-draft-lock-hint strong {
  color: #b46336;
}
:root[data-theme='light'] #page-learn .learn-plan-draft-node.is-locked {
  background: rgba(255, 237, 220, 0.92);
  border-color: rgba(201, 120, 82, 0.45);
}
:root[data-theme='light'] #page-learn .learn-plan-draft-node.is-locked .learn-plan-draft-node-index {
  background: rgba(212, 132, 74, 0.32);
  color: #8a4419;
}
.learn-canvas-head { display: flex; align-items: center; padding: 0 2px 12px; }
.learn-tree-title { font-size: 15px; font-weight: 700; color: var(--tx); line-height: 1.2; }

.learn-canvas-wrap {
  position: relative;
  flex: 1;
  min-height: 560px;
  border-radius: 20px;
  background: linear-gradient(180deg, rgba(17, 15, 13, 0.95), rgba(14, 13, 11, 0.98));
  overflow: hidden;
  cursor: grab;
}

.learn-canvas-wrap.dragging { cursor: grabbing; }
#learnSvg { width: 100%; height: 100%; display: block; background: radial-gradient(circle at 50% 0%, rgba(212,132,74,.05), transparent 40%); }
#learnSvg text { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; user-select: none; }

.learn-preview {
  position: absolute;
  top: 18px;
  right: 18px;
  width: 340px;
  max-height: calc(100% - 36px);
  overflow-y: auto;
  border-radius: 18px;
  background: rgba(20, 18, 16, 0.92);
  border: 0.5px solid rgba(255,255,255,.08);
  box-shadow: 0 20px 60px rgba(0,0,0,.35);
  backdrop-filter: blur(16px);
  transform: translateX(14px);
  opacity: 0;
  pointer-events: none;
  transition: all 0.2s;
  z-index: 4;
}
.learn-preview.show { transform: translateX(0); opacity: 1; pointer-events: auto; }
.learn-preview-body { padding: 18px; }
.learn-preview-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.learn-preview-kicker { font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--tx3); margin-bottom: 6px; }
.learn-preview-title { font-size: 16px; font-weight: 700; color: var(--tx); line-height: 1.4; }
.learn-preview-meta { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--tx3); margin-top: 8px; flex-wrap: wrap; }
.learn-preview-text { font-size: 12px; color: var(--tx2); line-height: 1.86; margin-top: 12px; }
.learn-preview-section { margin-top: 14px; padding: 13px 14px; border-radius: 14px; background: rgba(255,255,255,.03); border: 0.5px solid var(--bd); }
.learn-preview-label { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--tx3); margin-bottom: 8px; }
.learn-preview-value { font-size: 12px; color: var(--tx2); line-height: 1.82; }
.learn-preview-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 16px; }
.learn-preview-actions .btn { min-width: 108px; justify-content: center; }

.learn-context-menu {
  position: absolute;
  min-width: 184px;
  background: rgba(20,18,16,.96);
  border: 0.5px solid var(--bd2);
  border-radius: 14px;
  padding: 8px;
  display: none;
  flex-direction: column;
  gap: 4px;
  z-index: 6;
  box-shadow: 0 18px 50px rgba(0,0,0,.35);
}
.learn-context-caption { padding: 6px 8px 8px; font-size: 10px; color: var(--tx3); border-bottom: 0.5px solid rgba(255,255,255,.04); margin-bottom: 2px; }
.learn-context-action { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border-radius: 10px; font-size: 12px; color: var(--tx2); cursor: pointer; transition: all .15s; }
.learn-context-action:hover { background: rgba(212,132,74,.1); color: var(--tx); }
.learn-path-card-menu {
  position: fixed;
  min-width: 172px;
  z-index: 80;
}

.learn-inline-ai {
  position: absolute;
  left: 22px;
  bottom: 22px;
  width: 320px;
  background: rgba(20,18,16,.94);
  border: 0.5px solid rgba(212,132,74,.26);
  border-radius: 18px;
  padding: 14px;
  box-shadow: 0 16px 50px rgba(0,0,0,.35);
  backdrop-filter: blur(14px);
  z-index: 5;
  display: none;
}
.learn-inline-ai.show { display: block; }
.learn-inline-ai-hd { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.learn-inline-ai-copy strong { display: block; font-size: 13px; color: var(--tx); }
.learn-inline-ai-copy span { display: block; font-size: 11px; color: var(--tx3); margin-top: 3px; line-height: 1.7; }
.learn-inline-ai-inp { display: flex; gap: 8px; margin-top: 10px; }
.learn-inline-ai-sug { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.learn-inline-ai-sug button { border: none; background: rgba(255,255,255,.05); color: var(--tx2); font-size: 10.5px; padding: 6px 9px; border-radius: 999px; cursor: pointer; }
.learn-inline-ai-sug button:hover { background: rgba(212,132,74,.12); color: var(--tx); }

#page-learn.study-mode .learn-sidebar-overview { display: none; }
#page-learn.study-mode .learn-sidebar-study { display: flex; }
#page-learn.study-mode .learn-sb-bottom { display: none; }
#page-learn.study-mode .learn-sb-hero { display: none; }
#page-learn.study-mode .learn-study-head { display: block; }
#page-learn.study-mode #learnTree { display: none; }
#page-learn.study-mode #learnStudy { display: block; }

.learn-mini-tree-wrap {
  height: 208px;
  border-radius: 15px;
  background: linear-gradient(180deg, rgba(28,23,19,.96), rgba(18,15,13,.98));
  border: 0.5px solid rgba(212,132,74,.12);
  overflow: hidden;
  position: relative;
}
#learnMiniSvg { width: 100%; height: 100%; display: block; background: radial-gradient(circle at 50% 0%, rgba(212,132,74,.08), transparent 44%); }
.learn-continue-list { display: flex; flex-direction: column; gap: 9px; }
.learn-continue-card { padding: 12px 12px 11px; border-radius: 15px; background: linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.018)); border: 0.5px solid rgba(255,255,255,.045); cursor: pointer; transition: all .18s; }
.learn-continue-card:hover { transform: translateY(-1px); border-color: rgba(212,132,74,.3); }
.learn-continue-card strong { display: block; font-size: 14px; color: #fff; line-height: 1.42; }
.learn-continue-card p { margin: 6px 0 0; font-size: 11.5px; color: rgba(255,255,255,.52); line-height: 1.68; }
.learn-continue-meta { display: flex; align-items: center; gap: 7px; font-size: 9.5px; color: var(--tx3); letter-spacing: .08em; text-transform: uppercase; margin-bottom: 8px; }
.learn-continue-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--al); box-shadow: 0 0 0 3px rgba(212,132,74,.12); }
.learn-continue-empty { padding: 14px; border-radius: 15px; background: rgba(255,255,255,.022); border: 0.5px dashed rgba(212,132,74,.16); font-size: 11.5px; color: var(--tx3); line-height: 1.72; }

.learn-study-view { display: none; padding: 22px 36px 28px; overflow-y: auto; }
.learn-study-ai-loading {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: 8px 0 0;
}
.learn-study-ai-loading-inner {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: rgba(212, 132, 74, 0.1);
  border: 0.5px solid rgba(212, 132, 74, 0.3);
  border-radius: 20px;
  font-size: 12px;
  color: var(--al);
}
.learn-study-ai-loading-inner strong { font-weight: 700; margin-left: 4px; }
.learn-study-ai-loading-bar {
  max-width: 380px;
  margin-top: 6px;
  height: 3px;
  border-radius: 999px;
  background: rgba(212, 132, 74, 0.12);
  overflow: hidden;
}
.learn-study-ai-loading-bar-inner {
  height: 100%;
  background: linear-gradient(90deg, rgba(212,132,74,.4), rgba(212,132,74,.92));
  transition: width 0.4s ease-out;
}
.learn-study-shell { max-width: 940px; margin: 0 auto; width: 100%; display: flex; flex-direction: column; gap: 18px; }
.learn-study-header { padding: 10px 2px 0; }
.learn-study-topline { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-bottom: 10px; }
.learn-study-kicker { display: inline-flex; align-items: center; gap: 8px; padding: 6px 11px; border-radius: 999px; background: rgba(255,255,255,.04); border: 0.5px solid rgba(255,255,255,.06); font-size: 10.5px; color: var(--tx2); letter-spacing: .08em; text-transform: uppercase; }
.learn-node-icon { width: 18px; height: 18px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; }
.learn-node-icon.main { background: rgba(91,171,110,.18); color: #9ee6b0; }
.learn-node-icon.branch { background: rgba(212,156,61,.18); color: #f0c671; }
.learn-study-title { font-size: 30px; font-weight: 700; color: var(--tx); line-height: 1.28; margin: 12px 0 0; }
.learn-study-subtitle { margin-top: 10px; font-size: 13px; color: var(--tx3); line-height: 1.85; max-width: 760px; }
.learn-study-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.learn-study-icon-btn { width: 36px; height: 36px; border-radius: 999px; border: 0.5px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03); color: var(--tx2); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: all .2s; }
.learn-study-icon-btn:hover { border-color: rgba(212,132,74,.45); color: #f0c08f; background: rgba(212,132,74,.08); }
.learn-study-richtext { padding: 22px 0 8px; border-top: 0.5px solid rgba(255,255,255,.08); }
.learn-study-richtext p { margin: 0 0 16px; font-size: 14px; color: var(--tx2); line-height: 1.98; }
.learn-study-richtext h3 { margin: 28px 0 14px; font-size: 16px; font-weight: 700; color: var(--tx); }
.learn-study-bullets,
.learn-study-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 12px; }
.learn-study-bullets li,
.learn-study-steps li { color: var(--tx2); font-size: 13px; line-height: 1.86; }
.learn-study-note { margin-top: 18px; padding: 14px 16px; border-left: 3px solid rgba(212,132,74,.55); background: rgba(255,255,255,.025); border-radius: 0 14px 14px 0; font-size: 12.5px; color: var(--tx3); line-height: 1.84; }

/* 新内容结构样式 */
.learn-study-overview-block { margin-bottom: 20px; padding: 16px 18px; background: rgba(212,132,74,.04); border-radius: 12px; border: 1px solid rgba(212,132,74,.12); }
.learn-study-overview-block p { margin: 0; font-size: 14px; color: var(--tx2); line-height: 1.9; }
.learn-study-section { margin-bottom: 24px; }

/* 嵌套「再解释」浮按钮 + 展开卡片 */
.learn-explain-floater {
  position: fixed;
  z-index: 9999;
  transform: translate(-50%, -100%);
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 500;
  background: linear-gradient(135deg, #d4844a 0%, #e29469 100%);
  color: #fff;
  border: none;
  border-radius: 999px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
  cursor: pointer;
  white-space: nowrap;
  animation: explain-floater-in 0.18s ease-out;
}
.learn-explain-floater:hover { background: linear-gradient(135deg, #c9744a 0%, #d4844a 100%); }
@keyframes explain-floater-in {
  from { opacity: 0; transform: translate(-50%, -90%); }
  to { opacity: 1; transform: translate(-50%, -100%); }
}
.learn-nested-explain {
  margin: 10px 0 4px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(212, 132, 74, 0.08);
  border-left: 3px solid var(--al, #d4844a);
}
.learn-nested-explain-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.learn-nested-explain-quote {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--al, #d4844a);
  font-style: italic;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.learn-nested-explain-close {
  flex: none;
  background: none;
  border: none;
  font-size: 16px;
  color: var(--tx3, rgba(255,255,255,0.5));
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
}
.learn-nested-explain-close:hover { color: var(--tx1); }
.learn-nested-explain-loading {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 0;
}
.learn-nested-explain-loading span {
  display: inline-block;
  width: 6px; height: 6px;
  border-radius: 50%;
  background: var(--al);
  opacity: 0.5;
  animation: thinking-bounce 1.2s ease-in-out infinite;
}
.learn-nested-explain-loading span:nth-child(2) { animation-delay: 0.2s; }
.learn-nested-explain-loading span:nth-child(3) { animation-delay: 0.4s; }
.learn-nested-explain-error {
  font-size: 12px;
  color: #fca5a5;
  padding: 4px 0;
}

.learn-section-pending {
  margin-left: 10px;
  font-size: 11px;
  font-weight: 400;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(212,132,74,0.12);
  color: var(--al);
  letter-spacing: 0.3px;
  animation: thinking-label-pulse 1.6s ease-in-out infinite;
}
.learn-section-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 14px;
}
.learn-section-skeleton-line {
  height: 12px;
  border-radius: 6px;
  background: linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(212,132,74,0.10) 50%, rgba(255,255,255,0.04) 100%);
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.8s ease-in-out infinite;
}
.learn-section-skeleton-line-1 { width: 90%; }
.learn-section-skeleton-line-2 { width: 75%; animation-delay: 0.2s; }
.learn-section-skeleton-line-3 { width: 60%; animation-delay: 0.4s; }
@keyframes skeleton-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.learn-study-section-content { white-space: pre-wrap; font-size: 14px; color: var(--tx2); line-height: 2; margin: 0 0 12px; }

/* 代码块 */
.learn-code-block {
  margin: 12px 0;
  border-radius: 10px;
  overflow: hidden;
  background: #161310;
  border: 0.5px solid rgba(255,255,255,.06);
}
.learn-code-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: rgba(255,255,255,.025);
  border-bottom: 0.5px solid rgba(255,255,255,.04);
}
.learn-code-block-lang {
  font-size: 10.5px;
  color: var(--tx3);
  letter-spacing: .06em;
  text-transform: uppercase;
}
.learn-code-block-actions { display: flex; gap: 6px; }
.learn-code-block-btn {
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(255,255,255,.06);
  color: var(--tx2);
  border: 0.5px solid rgba(255,255,255,.06);
  cursor: pointer;
  transition: all 0.12s;
}
.learn-code-block-btn:hover { background: rgba(255,255,255,.10); color: var(--tx); }
.learn-code-block-btn.primary {
  background: rgba(212, 132, 74, 0.18);
  color: #f0b079;
  border-color: rgba(212, 132, 74, 0.32);
}
.learn-code-block-btn.primary:hover { background: rgba(212, 132, 74, 0.28); }
.learn-code-block-btn:disabled { opacity: .6; cursor: progress; }
.learn-code-block-pre {
  margin: 0;
  padding: 12px 14px;
  font-family: 'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.65;
  color: #e6dfd6;
  background: transparent;
  overflow-x: auto;
  white-space: pre;
}
.learn-code-block-annotated {
  border-top: 0.5px dashed rgba(212, 132, 74, 0.32);
  background: rgba(212, 132, 74, 0.04);
}
.learn-code-block-annotated-label {
  font-size: 10px;
  color: rgba(212, 132, 74, 0.85);
  letter-spacing: .08em;
  text-transform: uppercase;
  padding: 6px 12px 0;
}
.learn-code-block-error {
  padding: 8px 12px;
  font-size: 11px;
  color: #e8896a;
  background: rgba(232, 137, 106, 0.08);
}
:root[data-theme='light'] #page-learn .learn-code-block {
  background: #faf6f1;
  border-color: rgba(112, 101, 89, 0.18);
}
:root[data-theme='light'] #page-learn .learn-code-block-head {
  background: rgba(112, 101, 89, 0.04);
  border-bottom-color: rgba(112, 101, 89, 0.10);
}
:root[data-theme='light'] #page-learn .learn-code-block-pre {
  color: #3a342c;
}
:root[data-theme='light'] #page-learn .learn-code-block-btn {
  background: rgba(112, 101, 89, 0.07);
  border-color: rgba(112, 101, 89, 0.16);
  color: #6a5a48;
}
:root[data-theme='light'] #page-learn .learn-code-block-btn:hover { background: rgba(112, 101, 89, 0.13); }
:root[data-theme='light'] #page-learn .learn-code-block-btn.primary {
  background: rgba(212, 132, 74, 0.16);
  color: #b46336;
  border-color: rgba(201, 120, 82, 0.32);
}
:root[data-theme='light'] #page-learn .learn-code-block-annotated {
  background: rgba(212, 132, 74, 0.06);
  border-top-color: rgba(201, 120, 82, 0.32);
}
.learn-study-keypoints { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
.learn-study-keypoints li { font-size: 13px; color: var(--tx2); line-height: 1.7; padding: 4px 0; border-bottom: 0.5px dashed rgba(255,255,255,.06); }
.learn-study-mistakes { margin-top: 24px; }
.learn-study-mistakes ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; }
.learn-study-mistakes li { font-size: 13px; color: var(--tx2); line-height: 1.8; }
.learn-study-summary-block { margin-top: 24px; padding: 16px 18px; background: rgba(212,132,74,.04); border-radius: 12px; border: 1px solid rgba(212,132,74,.10); }
.learn-study-summary-block p { margin: 0; font-size: 14px; color: var(--tx2); line-height: 1.9; }
.learn-study-deepdive { margin-top: 24px; }
.learn-study-deepdive ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 12px; }
.learn-study-deepdive li { font-size: 13px; color: var(--tx2); line-height: 1.8; }
.learn-study-deepdive-item { list-style: disc; }
.learn-study-deepdive-q { display: flex; align-items: flex-start; gap: 10px; }
.learn-study-deepdive-q > :first-child { flex: 1; min-width: 0; font-style: italic; }
.learn-study-deepdive-btn {
  flex: none;
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(212, 132, 74, 0.12);
  border: 1px solid rgba(212, 132, 74, 0.28);
  color: var(--al, #d4844a);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.learn-study-deepdive-btn:hover:not(:disabled) { background: rgba(212, 132, 74, 0.22); }
.learn-study-deepdive-btn:disabled { opacity: 0.6; cursor: wait; }
.learn-study-deepdive-answer {
  margin-top: 8px;
  margin-left: -18px;
  padding: 12px 14px;
  background: rgba(212, 132, 74, 0.04);
  border-radius: 8px;
  border-left: 3px solid rgba(212, 132, 74, 0.5);
  font-style: normal;
}
.learn-study-deepdive-error {
  font-size: 12px;
  color: #b91c1c;
  padding: 6px 0;
}
.learn-study-nextsteps { margin-top: 24px; }
.learn-study-nextsteps ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.learn-study-nextsteps li { font-size: 13px; color: var(--tx2); line-height: 1.8; }

/* 互动 widget */
.learn-study-widget { margin-top: 28px; padding: 16px; border-radius: 14px; background: rgba(212, 132, 74, 0.05); border: 0.5px solid rgba(212, 132, 74, 0.18); }
.learn-study-widget-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.learn-study-widget-head h3 { margin: 0; font-size: 14.5px; color: var(--tx); }
.learn-study-widget-loading, .learn-study-widget-error {
  display: flex; align-items: center; gap: 8px;
  padding: 14px; border-radius: 10px;
  background: rgba(255,255,255,0.03); border: 0.5px dashed rgba(255,255,255,0.08);
  font-size: 12.5px; color: var(--tx2);
}
.learn-study-widget-error { color: #e8896a; border-color: rgba(232,137,106,.28); background: rgba(232,137,106,.06); }
.learn-study-widget-iframe {
  display: block; width: 100%; min-height: 460px;
  border: 0; border-radius: 10px; background: #ffffff;
}

/* Quiz */
.learn-study-quiz { margin-top: 28px; padding: 18px; border-radius: 14px; background: rgba(255,255,255,0.025); border: 0.5px solid rgba(255,255,255,0.06); }
.learn-study-quiz-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 12px; flex-wrap: wrap; }
.learn-study-quiz-head h3 { margin: 0; font-size: 14.5px; color: var(--tx); }
.learn-study-quiz-actions { display: flex; gap: 8px; }
.learn-study-quiz-empty { font-size: 12.5px; color: var(--tx3); line-height: 1.75; padding: 10px 0; }
.learn-study-quiz-error { padding: 10px 12px; border-radius: 8px; background: rgba(232,137,106,.08); color: #e8896a; font-size: 12px; }
.learn-study-quiz-body { display: flex; flex-direction: column; gap: 18px; margin-top: 6px; }
.learn-quiz-question { padding: 14px; border-radius: 12px; background: rgba(255,255,255,0.02); border: 0.5px solid rgba(255,255,255,0.05); }
.learn-quiz-stem { display: flex; align-items: baseline; gap: 8px; font-size: 13.5px; color: var(--tx); line-height: 1.65; margin-bottom: 10px; flex-wrap: wrap; }
.learn-quiz-index { color: var(--al); font-weight: 700; }
.learn-quiz-type { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: rgba(212,132,74,.18); color: #f0b079; letter-spacing: .04em; }
.learn-quiz-choices { display: flex; flex-direction: column; gap: 8px; }
.learn-quiz-choice {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 9px 12px; border-radius: 10px;
  background: rgba(255,255,255,0.02); border: 0.5px solid rgba(255,255,255,0.06);
  cursor: pointer; transition: background .12s, border-color .12s;
  font-size: 13px; color: var(--tx2);
}
.learn-quiz-choice:hover:not(.is-readonly) { background: rgba(212,132,74,.08); border-color: rgba(212,132,74,.22); }
.learn-quiz-choice.is-selected { background: rgba(212,132,74,.16); border-color: rgba(212,132,74,.55); color: var(--tx); }
.learn-quiz-choice.is-readonly { cursor: default; }
.learn-quiz-choice input { margin-top: 3px; accent-color: var(--al); }
.learn-quiz-choice-letter { font-weight: 700; color: var(--tx); min-width: 16px; }
.learn-quiz-choice-text { line-height: 1.6; }
.learn-quiz-short {
  width: 100%; min-height: 70px; padding: 10px 12px; border-radius: 10px;
  background: rgba(255,255,255,0.03); border: 0.5px solid rgba(255,255,255,0.08);
  color: var(--tx); font-size: 13px; line-height: 1.65; resize: vertical; font-family: inherit;
}
.learn-quiz-short:focus { outline: none; border-color: rgba(212,132,74,.55); }
.learn-quiz-short:disabled { opacity: 0.85; }

/* 代码题 */
.learn-quiz-code {
  width: 100%;
  min-height: 140px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.35);
  border: 0.5px solid rgba(255, 255, 255, 0.12);
  color: var(--tx);
  font-size: 12.5px;
  line-height: 1.55;
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
  tab-size: 4;
  resize: vertical;
}
.learn-quiz-code:focus { outline: none; border-color: rgba(212,132,74,.55); }
.learn-quiz-code:disabled { opacity: 0.85; }
.learn-quiz-code-toolbar { display: flex; align-items: center; gap: 12px; margin-top: 6px; }
.learn-quiz-code-runsum { font-size: 12px; color: var(--tx3, rgba(255,255,255,0.55)); }
.learn-quiz-code-runerror {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(220, 38, 38, 0.08);
  border: 0.5px solid rgba(220, 38, 38, 0.25);
  color: #fca5a5;
  font-size: 12px;
}
.learn-quiz-tests { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.learn-quiz-test {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.02);
  border: 0.5px solid rgba(255, 255, 255, 0.08);
  font-size: 12px;
}
.learn-quiz-test.is-passed { border-color: rgba(91, 171, 110, 0.35); background: rgba(91, 171, 110, 0.06); }
.learn-quiz-test.is-failed { border-color: rgba(220, 38, 38, 0.30); background: rgba(220, 38, 38, 0.04); }
.learn-quiz-test-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.learn-quiz-test-badge { font-weight: 600; }
.learn-quiz-test.is-passed .learn-quiz-test-badge { color: #9ee6b0; }
.learn-quiz-test.is-failed .learn-quiz-test-badge { color: #fca5a5; }
.learn-quiz-test-label { color: var(--tx3, rgba(255, 255, 255, 0.6)); }
.learn-quiz-test-row { display: flex; gap: 8px; margin-top: 3px; }
.learn-quiz-test-row > span:first-child { flex: none; width: 44px; color: var(--tx3, rgba(255, 255, 255, 0.55)); }
.learn-quiz-test-row code {
  flex: 1; min-width: 0;
  background: rgba(0, 0, 0, 0.25); padding: 2px 6px; border-radius: 4px;
  font-family: 'JetBrains Mono', monospace; font-size: 11.5px;
  overflow-x: auto; white-space: pre;
}
.learn-quiz-test-error {
  margin-top: 6px;
  padding: 4px 8px;
  background: rgba(220, 38, 38, 0.10);
  color: #fca5a5;
  border-radius: 4px;
  font-family: 'JetBrains Mono', monospace; font-size: 11.5px;
}
.learn-quiz-feedback-ref-code summary { cursor: pointer; user-select: none; font-size: 12px; color: var(--tx3, rgba(255, 255, 255, 0.55)); }
.learn-quiz-feedback-ref-code pre { margin: 6px 0 0; padding: 8px 10px; background: rgba(0,0,0,0.30); border-radius: 6px; font-size: 11.5px; overflow-x: auto; }

.learn-quiz-feedback {
  margin-top: 10px; padding: 9px 12px; border-radius: 9px;
  font-size: 12px; line-height: 1.7;
}
.learn-quiz-feedback.is-correct { background: rgba(91,171,110,.10); border: 0.5px solid rgba(91,171,110,.25); color: #9ee6b0; }
.learn-quiz-feedback.is-wrong { background: rgba(232,137,106,.08); border: 0.5px solid rgba(232,137,106,.20); color: #e8896a; }
.learn-quiz-feedback-head { font-weight: 700; margin-bottom: 4px; }
.learn-quiz-feedback-ref, .learn-quiz-feedback-explain { color: var(--tx2); margin-top: 4px; }
.learn-quiz-submit-bar { display: flex; justify-content: flex-end; padding-top: 4px; }
.learn-quiz-result-bar {
  padding: 12px 14px; border-radius: 10px;
  background: rgba(232,137,106,.08); border: 0.5px solid rgba(232,137,106,.18);
  font-size: 13.5px; color: var(--tx); font-weight: 600; text-align: center;
}
.learn-quiz-result-bar.is-passed { background: rgba(91,171,110,.10); border-color: rgba(91,171,110,.32); }

:root[data-theme='light'] #page-learn .learn-study-widget {
  background: rgba(255, 245, 234, .65);
  border-color: rgba(201, 120, 82, 0.22);
}
:root[data-theme='light'] #page-learn .learn-study-widget-loading,
:root[data-theme='light'] #page-learn .learn-study-quiz {
  background: rgba(255,255,255,.6);
  border-color: rgba(112, 101, 89, 0.16);
}
:root[data-theme='light'] #page-learn .learn-quiz-question {
  background: rgba(255,255,255,.7);
  border-color: rgba(112, 101, 89, 0.12);
}
:root[data-theme='light'] #page-learn .learn-quiz-choice {
  background: rgba(255,255,255,.7);
  border-color: rgba(112, 101, 89, 0.12);
}
:root[data-theme='light'] #page-learn .learn-quiz-choice.is-selected {
  background: rgba(212,132,74,.16);
  border-color: rgba(201, 120, 82, 0.55);
}
:root[data-theme='light'] #page-learn .learn-quiz-short {
  background: rgba(255,255,255,.75);
  border-color: rgba(112, 101, 89, 0.18);
  color: #3a342c;
}
:root[data-theme='light'] #page-learn .learn-quiz-feedback.is-correct { color: #2f6b3d; background: rgba(91,171,110,.12); }
:root[data-theme='light'] #page-learn .learn-quiz-feedback.is-wrong { color: #b14a2e; background: rgba(232,137,106,.10); }

.learn-study-resource-board { display: flex; flex-direction: column; gap: 14px; padding-top: 16px; border-top: 0.5px solid rgba(255,255,255,.08); }
.learn-resource-group { display: flex; flex-direction: column; gap: 10px; }
.learn-resource-group-head { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.learn-resource-group-actions { display: flex; align-items: center; gap: 8px; color: var(--tx3); font-size: 10.5px; }
.learn-resource-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.learn-resource-card { display: flex; gap: 12px; align-items: flex-start; padding: 14px; border-radius: 14px; background: rgba(255,255,255,.028); border: 0.5px solid rgba(255,255,255,.05); transition: background 0.15s, transform 0.15s; }
.learn-resource-card.is-clickable { cursor: pointer; }
.learn-resource-card.is-clickable:hover { background: rgba(255,255,255,.05); transform: translateY(-1px); }
.learn-resource-empty {
  padding: 14px;
  border-radius: 10px;
  background: rgba(255,255,255,.02);
  border: 0.5px dashed rgba(255,255,255,.08);
  font-size: 12.5px;
  color: var(--tx3, rgba(255,255,255,0.55));
  margin: 6px 0 0;
}
.learn-resource-refresh:disabled { opacity: 0.5; cursor: wait; }
.learn-resource-cover { width: 96px; height: 62px; border-radius: 10px; flex-shrink: 0; display: flex; align-items: flex-end; justify-content: flex-start; padding: 10px; color: #fff; font-size: 11px; font-weight: 700; line-height: 1.35; white-space: pre-line; }
.learn-resource-cover.video-alt-1 { background: linear-gradient(135deg, #273861, #192238); }
.learn-resource-cover.video-alt-2 { background: linear-gradient(135deg, #553522, #2d1f18); }
.learn-resource-cover.video-alt-3 { background: linear-gradient(135deg, #20483f, #132924); }
.learn-resource-cover.video-alt-4 { background: linear-gradient(135deg, #47315d, #211929); }
.learn-resource-post-badge { width: 54px; height: 54px; border-radius: 14px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: rgba(212,132,74,.14); border: 0.5px solid rgba(255,255,255,.05); color: #f1ba86; font-size: 12px; font-weight: 700; }
.learn-resource-body { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.learn-resource-meta { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 10.5px; color: var(--tx3); }
.learn-resource-tag { display: inline-flex; align-items: center; justify-content: center; padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,.05); color: var(--tx2); }
.learn-resource-author { color: var(--tx2); }
.learn-resource-body strong { font-size: 13px; color: var(--tx); line-height: 1.6; }
.learn-resource-card p { margin: 2px 0 0; font-size: 12px; color: var(--tx3); line-height: 1.76; }
.learn-resource-refresh { padding: 6px 10px; border-radius: 999px; border: 0.5px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03); color: var(--tx2); font-size: 10.5px; cursor: pointer; transition: all .2s; }
.learn-resource-refresh:hover { border-color: rgba(212,132,74,.45); color: #f0c08f; background: rgba(212,132,74,.08); }
.learn-study-footer-nav { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; margin-top: 8px; padding: 18px 0 6px; border-top: 0.5px solid rgba(255,255,255,.08); }
.learn-study-footer-copy { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.learn-study-footer-copy strong { font-size: 14px; color: var(--tx); font-weight: 650; }
.learn-study-footer-copy span { font-size: 12px; color: var(--tx3); line-height: 1.7; }
.learn-study-next-btn { display: inline-flex; align-items: center; gap: 10px; padding: 12px 18px; border-radius: 14px; border: none; background: linear-gradient(135deg, #d08a4a, #f0b56d); color: #1f140d; font-size: 13px; font-weight: 700; cursor: pointer; box-shadow: 0 10px 24px rgba(208,138,74,.2); transition: transform .2s, box-shadow .2s, opacity .2s; }
.learn-study-next-btn:hover { transform: translateY(-1px); box-shadow: 0 14px 28px rgba(208,138,74,.24); }
.learn-study-next-btn:disabled { opacity: .45; cursor: not-allowed; transform: none; box-shadow: none; }
.learn-study-next-arrow { font-size: 14px; line-height: 1; }

.learn-ai-side {
  width: 308px;
  min-width: 220px;
  background: #161412;
  border-left: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  transition: width .2s, opacity .2s, border-color .2s;
  overflow: hidden;
  position: relative;
}
.learn-ai-side.collapsed { width: 0 !important; min-width: 0; opacity: 0; border-left-color: transparent; }
.learn-ai-head { padding: 14px 12px 12px; border-bottom: 0.5px solid var(--bd); }
.learn-ai-head-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.learn-ai-head strong { display: block; font-size: 14px; color: var(--tx); }
.learn-ai-head span { display: block; font-size: 11px; color: var(--tx3); margin-top: 4px; line-height: 1.7; }
.learn-ai-toggle-mini { width: 22px; height: 22px; min-width: 22px; border-radius: 7px; border: 0.5px solid rgba(255,255,255,.08); background: rgba(255,255,255,.025); color: rgba(255,255,255,.74); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }
.learn-ai-toggle-mini svg { width: 10px; height: 10px; }
.learn-ai-expand-strip {
  position: absolute;
  right: 0;
  top: 98px;
  width: 18px;
  height: 44px;
  border-radius: 11px 0 0 11px;
  border: 0.5px solid rgba(212,132,74,.22);
  border-right: none;
  background: linear-gradient(180deg, rgba(37,30,26,.98), rgba(24,20,18,.98));
  display: none;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: rgba(255,255,255,.76);
  box-shadow: 0 10px 24px rgba(0,0,0,.22);
  z-index: 5;
  padding: 0;
}
.learn-ai-side.collapsed + .learn-ai-expand-strip { display: flex; }
.ai-chat-msgs { flex: 1; overflow-y: auto; padding: 12px 12px 10px; display: flex; flex-direction: column; gap: 8px; }
.ai-msg { max-width: 90%; padding: 8px 10px; border-radius: 10px; font-size: 11.5px; line-height: 1.7; }
.ai-msg.bot { background: var(--s2); color: var(--tx2); align-self: flex-start; border-bottom-left-radius: 3px; }
.ai-msg.user { background: var(--ad); color: var(--al); align-self: flex-end; border-bottom-right-radius: 3px; }
.ai-input-wrap { padding: 12px; border-top: 0.5px solid var(--bd); display: flex; gap: 6px; margin-top: auto; background: linear-gradient(180deg, rgba(22,20,18,0), rgba(22,20,18,.96) 28%); }

.input {
  width: 100%;
  min-width: 0;
  height: 36px;
  border-radius: 12px;
  border: 0.5px solid rgba(212,132,74,.26);
  background: rgba(255,255,255,.03);
  color: var(--tx);
  padding: 0 12px;
  outline: none;
}

.input::placeholder { color: rgba(255, 233, 214, 0.3); }
.input:focus { border-color: rgba(212,132,74,.48); box-shadow: 0 0 0 3px rgba(212,132,74,.08); }

@media (max-width: 1280px) {
  .learn-ai-side { width: 286px; }
  .learn-preview { width: 312px; }
}

@media (max-width: 1040px) {
  .learn-sidebar { width: 208px; min-width: 208px; }
  .learn-expand-strip { left: 208px; }
  .learn-resource-grid { grid-template-columns: 1fr; }
}

@media (max-width: 900px) {
  .learn-ai-side { display: none; }
  .learn-ai-expand-strip { display: none !important; }
  .learn-study-view { padding: 18px; }
}
</style>

<style>
/* ── LearnView Light 主题覆盖（非 scoped，避免编译器剥离类名） ── */
:root[data-theme='light'] #page-learn {
  --tx: #302b26;
  --tx2: #6f675f;
  --tx3: #9f978d;
  --bd: rgba(112, 101, 89, 0.10);
  --bd2: rgba(112, 101, 89, 0.15);
  --s1: rgba(255, 255, 255, 0.88);
  --s2: rgba(251, 248, 243, 0.96);
  --ad: rgba(201, 120, 82, 0.12);
  --al: #b96947;
  background: linear-gradient(180deg, #f7f4ef 0%, #f3ede5 100%);
}

:root[data-theme='light'] #page-learn .learn-sidebar,
:root[data-theme='light'] #page-learn .learn-ai-side {
  background: linear-gradient(180deg, rgba(255, 252, 248, .98), rgba(247, 241, 233, .98));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.78);
}

:root[data-theme='light'] #page-learn .learn-expand-strip,
:root[data-theme='light'] #page-learn .learn-ai-expand-strip {
  background: linear-gradient(180deg, rgba(255, 252, 248, .98), rgba(244, 236, 226, .98));
  border-color: rgba(201, 120, 82, .18);
  color: var(--tx2);
  box-shadow: 0 10px 24px rgba(112, 101, 89, .12);
}

:root[data-theme='light'] #page-learn .learn-side-tree-card,
:root[data-theme='light'] #page-learn .learn-continue-panel,
:root[data-theme='light'] #page-learn .learn-path-card,
:root[data-theme='light'] #page-learn .learn-canvas-wrap,
:root[data-theme='light'] #page-learn .learn-preview,
:root[data-theme='light'] #page-learn .learn-context-menu,
:root[data-theme='light'] #page-learn .learn-inline-ai,
:root[data-theme='light'] #page-learn .learn-mini-tree-wrap,
:root[data-theme='light'] #page-learn .learn-continue-card,
:root[data-theme='light'] #page-learn .learn-resource-card,
:root[data-theme='light'] #page-learn .learn-study-kicker,
:root[data-theme='light'] #page-learn .learn-study-note,
:root[data-theme='light'] #page-learn .learn-resource-refresh,
:root[data-theme='light'] #page-learn .learn-ai-toggle-mini,
:root[data-theme='light'] #page-learn .learn-study-icon-btn {
  background: rgba(255, 255, 255, .86);
  border-color: rgba(112, 101, 89, .12);
  box-shadow: 0 10px 30px rgba(112, 101, 89, .08);
}

:root[data-theme='light'] #page-learn .learn-path-card.active {
  background: linear-gradient(180deg, rgba(255, 240, 226, .98), rgba(249, 233, 217, .96));
  border-color: rgba(201, 120, 82, .48);
  box-shadow: 0 0 0 1px rgba(201, 120, 82, .10), 0 16px 32px rgba(112, 101, 89, .10);
}

:root[data-theme='light'] #page-learn .learn-canvas-wrap,
:root[data-theme='light'] #page-learn #learnMiniSvg {
  background: linear-gradient(180deg, rgba(255, 252, 248, .98), rgba(248, 242, 234, .98));
}

:root[data-theme='light'] #page-learn .learn-preview-section,
:root[data-theme='light'] #page-learn .learn-resource-tag,
:root[data-theme='light'] #page-learn .learn-inline-ai-sug button,
:root[data-theme='light'] #page-learn .ai-msg.bot {
  background: rgba(245, 238, 230, .92);
}

:root[data-theme='light'] #page-learn .learn-continue-card strong {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-continue-card p,
:root[data-theme='light'] #page-learn .learn-chat-hero p,
:root[data-theme='light'] #page-learn .learn-heat-legend,
:root[data-theme='light'] #page-learn .learn-resource-group-actions,
:root[data-theme='light'] #page-learn .learn-resource-card p,
:root[data-theme='light'] #page-learn .learn-study-subtitle,
:root[data-theme='light'] #page-learn .api-market-review--empty {
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-heat-cell,
:root[data-theme='light'] #page-learn .learn-heat-legend-scale span {
  background: #efe7dd;
  border-color: rgba(112,101,89,.10);
}

:root[data-theme='light'] #page-learn .learn-heat-cell.lv1,
:root[data-theme='light'] #page-learn .learn-heat-legend-scale span.lv1 { background: #dfeee2; border-color: rgba(91,171,110,.16); }
:root[data-theme='light'] #page-learn .learn-heat-cell.lv2,
:root[data-theme='light'] #page-learn .learn-heat-legend-scale span.lv2 { background: #c9e4cf; border-color: rgba(91,171,110,.20); }
:root[data-theme='light'] #page-learn .learn-heat-cell.lv3,
:root[data-theme='light'] #page-learn .learn-heat-legend-scale span.lv3 { background: #abd2b4; border-color: rgba(91,171,110,.24); }
:root[data-theme='light'] #page-learn .learn-heat-cell.lv4,
:root[data-theme='light'] #page-learn .learn-heat-legend-scale span.lv4 { background: #89bd95; border-color: rgba(91,171,110,.30); }

:root[data-theme='light'] #page-learn #learnSvg {
  background: radial-gradient(circle at 50% 0%, rgba(201, 120, 82, .06), transparent 40%);
}

:root[data-theme='light'] #page-learn .learn-main {
  background: radial-gradient(circle at top, rgba(201, 120, 82, .05), transparent 36%);
}

:root[data-theme='light'] #page-learn .ai-input-wrap {
  background: linear-gradient(180deg, rgba(255,252,248,0), rgba(255,252,248,.96) 28%);
}

:root[data-theme='light'] #page-learn .learn-sb-hero-copy {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-sb-bottom {
  background: linear-gradient(180deg, rgba(255,255,255,.60), rgba(251,248,243,.80));
}

:root[data-theme='light'] #page-learn .learn-study-richtext {
  border-top-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] #page-learn .learn-study-richtext p {
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-study-richtext h3 {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-study-bullets li,
:root[data-theme='light'] #page-learn .learn-study-steps li {
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-study-note {
  border-left-color: rgba(201, 120, 82, .45);
  background: rgba(245, 238, 230, .72);
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-study-footer-nav {
  border-top-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] #page-learn .learn-study-footer-copy strong {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-study-footer-copy span {
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-study-next-btn {
  background: linear-gradient(135deg, #d08a4a, #c47a3e);
  color: #fff;
  box-shadow: 0 10px 24px rgba(201, 120, 82, .16);
}

:root[data-theme='light'] #page-learn .learn-resource-cover.video-alt-1 {
  background: linear-gradient(135deg, #c8d6f0, #a8bce0);
}

:root[data-theme='light'] #page-learn .learn-resource-cover.video-alt-2 {
  background: linear-gradient(135deg, #f0d8c8, #e0c0a8);
}

:root[data-theme='light'] #page-learn .learn-resource-cover.video-alt-3 {
  background: linear-gradient(135deg, #c8e8e0, #a8d0c8);
}

:root[data-theme='light'] #page-learn .learn-resource-cover.video-alt-4 {
  background: linear-gradient(135deg, #dcc8f0, #c0a8e0);
}

:root[data-theme='light'] #page-learn .learn-resource-cover {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-resource-post-badge {
  background: rgba(201, 120, 82, .12);
  border-color: rgba(112, 101, 89, .10);
  color: var(--amber);
}

:root[data-theme='light'] #page-learn .learn-resource-body strong {
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .learn-resource-meta {
  color: var(--tx3);
}

:root[data-theme='light'] #page-learn .input {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .16);
  color: var(--tx);
}

:root[data-theme='light'] #page-learn .input::placeholder {
  color: var(--tx3);
}

:root[data-theme='light'] #page-learn .input:focus {
  border-color: var(--amber);
  box-shadow: 0 0 0 3px rgba(201, 120, 82, .08);
}

:root[data-theme='light'] #page-learn .learn-chat-msg {
  background: transparent;
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .ai-msg.user {
  background: rgba(201, 120, 82, .12);
  color: var(--amber);
}

:root[data-theme='light'] #page-learn .learn-context-caption {
  border-bottom-color: rgba(112, 101, 89, .08);
}

:root[data-theme='light'] #page-learn .learn-study-kicker {
  border-color: rgba(112, 101, 89, .10);
  color: var(--tx2);
}

:root[data-theme='light'] #page-learn .learn-continue-empty {
  background: rgba(245, 238, 230, .60);
  border-color: rgba(201, 120, 82, .14);
}

:root[data-theme='light'] #page-learn .learn-study-resource-board {
  border-top-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] #page-learn .learn-mini-tree-wrap {
  background: linear-gradient(180deg, rgba(255, 252, 248, .98), rgba(248, 242, 234, .98));
  border-color: rgba(201, 120, 82, .10);
}

/* 日间模式下的学习路径草案卡片 —— 避免深色渐变 */
:root[data-theme='light'] #page-learn .learn-plan-draft {
  background: linear-gradient(160deg, rgba(255, 245, 234, .98), rgba(252, 247, 240, .96));
  border-color: rgba(201, 120, 82, .22);
  box-shadow: 0 10px 28px rgba(112, 101, 89, .08);
}
:root[data-theme='light'] #page-learn .learn-plan-draft-node {
  background: rgba(255, 255, 255, .82);
  border-color: rgba(112, 101, 89, .12);
}
:root[data-theme='light'] #page-learn .learn-plan-draft-node-index {
  background: rgba(212, 132, 74, .14);
  color: #b46336;
}
:root[data-theme='light'] #page-learn .learn-plan-draft-kicker {
  color: #b46336;
}

/* Study 模式内嵌支线生成面板 */
.learn-study-branch-panel {
  margin: 20px 0;
  padding: 18px 20px;
  background: rgba(212, 132, 74, .06);
  border: 1px solid rgba(212, 132, 74, .18);
  border-radius: 14px;
}
.learn-study-branch-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
}
.learn-study-branch-head strong {
  font-size: 14px;
  color: var(--tx);
}
.learn-study-branch-head span {
  display: block;
  font-size: 12px;
  color: var(--tx3);
  margin-top: 2px;
}
.learn-study-branch-body {
  display: flex;
  gap: 8px;
  align-items: center;
}
.learn-study-branch-body .input {
  flex: 1;
  font-size: 13px;
  padding: 8px 12px;
  border-radius: 8px;
}
.learn-study-branch-suggestions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.learn-study-branch-suggestions button {
  font-size: 11.5px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(212, 132, 74, .2);
  background: rgba(212, 132, 74, .06);
  color: var(--tx2);
  cursor: pointer;
  transition: background .15s;
}
.learn-study-branch-suggestions button:hover {
  background: rgba(212, 132, 74, .14);
}
.learn-study-branch-hint {
  font-size: 11px;
  color: var(--tx3);
  margin-top: 8px;
}
</style>
