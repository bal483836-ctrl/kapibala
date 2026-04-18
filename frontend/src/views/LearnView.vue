<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AiApi, LearnApi } from '@/api/endpoints'

const ui = useUiStore()
const auth = useAuthStore()

// ── 视图状态 ──────────────────────────────────────────
type LearnViewMode = 'chat' | 'tree' | 'study'
const viewMode = ref<LearnViewMode>('tree')
const sidebarCollapsed = ref(false)
const aiPanelCollapsed = ref(false)
const studyMode = ref(false)

// ── 节点类型定义（完全对齐原型）──────────────────────
interface LearnNode {
  id: string
  label: string
  type: 'root' | 'main' | 'branch'
  status: 'done' | 'active' | 'locked' | 'later' | 'branch'
  parent?: string | null
  side?: 'left' | 'right'
  summary?: string
  content?: string
  author?: string
  authorRole?: string
  goal?: string
  // 布局坐标（运行时计算）
  x?: number
  y?: number
}

// ── LEARN_STATE（完全对齐原型数据）──────────────────
const LEARN_STATE = ref({
  planTitle: 'LLM 从零到实践',
  focusNodeId: 'attention',
  learningNodeId: 'attention',
  prevLearningNodeId: null as string | null,
  studyMode: false,
  mainLine: ['foundation', 'attention', 'pretrain', 'alignment', 'infer'],
  nodes: [
    {
      id: 'root', label: 'LLM 从零到实践', type: 'root' as const, status: 'done' as const,
      summary: '这条路线把结构原理、训练方法、对齐策略与推理优化串成一条清晰主线。',
      content: '这条路线把结构原理、训练方法、对齐策略与推理优化串成一条清晰主线，并允许你在任意阶段继续扩展支线。',
      author: 'Kapibala 学习引擎', authorRole: 'AI 路径规划',
    },
    {
      id: 'foundation', label: 'Transformer 基础', type: 'main' as const, status: 'done' as const,
      summary: '建立 token、embedding、位置编码与自注意力的基础认知。',
      content: '建议先搞清楚表示学习、序列建模和 attention 的计算路径，再进入不同变体的性能与结构取舍。',
      author: 'Kapibala 学习引擎', authorRole: '阶段摘要',
    },
    {
      id: 'attention', label: '高效注意力机制', type: 'main' as const, status: 'active' as const,
      summary: '围绕显存、访存与吞吐，理解 MHA / MQA / GQA / FlashAttention。',
      content: '这一阶段建议把注意力计算拆成三个视角：数学定义、内存布局与工程加速路径。',
      author: 'Kapibala 学习引擎', authorRole: '当前主线',
    },
    {
      id: 'kv_branch', label: 'KV Cache 压缩策略', type: 'branch' as const, status: 'done' as const,
      parent: 'attention', side: 'right' as const,
      summary: '围绕当前主线补出的工程支线，聚焦量化、分页缓存与长上下文成本控制。',
      author: 'Kapibala 学习引擎', authorRole: '已完成支线',
    },
    {
      id: 'pretrain', label: '预训练与微调', type: 'main' as const, status: 'locked' as const,
      summary: '理解数据构建、SFT、LoRA 与评测闭环。',
      content: '把数据质量、训练策略和评测反馈放在同一个闭环里理解，会更快形成可操作的方法论。',
      author: 'Kapibala 学习引擎', authorRole: '下一阶段',
    },
    {
      id: 'lora_branch', label: 'LoRA 参数选择复盘', type: 'branch' as const, status: 'branch' as const,
      parent: 'pretrain', side: 'left' as const,
      summary: '从 rank、学习率与目标模块切入，补齐微调阶段的实验分支。',
      author: 'Kapibala 学习引擎', authorRole: '进行中支线',
    },
    {
      id: 'alignment', label: 'RLHF 与对齐', type: 'main' as const, status: 'later' as const,
      summary: '理解偏好数据、奖励模型与 DPO 等对齐方法。',
      content: '对齐阶段的重点不只是算法本身，还包括标注体系、奖励信号和上线反馈回路。',
      author: 'Kapibala 学习引擎', authorRole: '稍后学习',
    },
    {
      id: 'infer', label: '推理优化', type: 'main' as const, status: 'locked' as const,
      summary: '关注吞吐、部署链路与成本模型。',
      content: '部署阶段需要把模型大小、并发模式、缓存策略和硬件预算放在一起考虑。',
      author: 'Kapibala 学习引擎', authorRole: '后续阶段',
    },
  ] as LearnNode[],
})

// ── 学习路径列表 ──────────────────────────────────────
const paths = ref([
  { id: 'llm', name: 'LLM 从零到实践', meta: 'AI生成 · 12周 · 8阶段', progress: 72, active: true },
  { id: 'rag', name: 'RAG 系统工程师', meta: 'AI生成 · 8周 · 6阶段', progress: 45, active: false },
  { id: 'rl', name: '强化学习入门', meta: 'AI生成 · 10周 · 7阶段', progress: 20, active: false },
])
const currentTrackId = ref<string | null>(null)
const learnLoading = ref(false)

function applyTrack(track: any) {
  const mainNodes = (track.nodes || []).filter((node: any) => !node.parentId)
  const branchGroups = new Map<string, number>()
  const activeIndex = Math.max(0, mainNodes.findIndex((node: any) => !node.done))
  const mappedNodes: LearnNode[] = [
    {
      id: 'root',
      label: track.title,
      type: 'root',
      status: 'done',
      summary: track.description || '这条路线把关键知识与实践节点串成一条可执行主线。',
      content: track.description || '这条路线把关键知识与实践节点串成一条可执行主线。',
      author: 'Kapibala 学习引擎',
      authorRole: 'AI 路径规划'
    }
  ]

  ;(track.nodes || []).forEach((node: any) => {
    const isBranch = Boolean(node.parentId)
    const parentId = node.parentId || null
    const siblingIndex = parentId ? (branchGroups.get(parentId) || 0) : 0
    if (parentId) branchGroups.set(parentId, siblingIndex + 1)
    const mainIndex = parentId ? mainNodes.findIndex((item: any) => item.id === parentId) : mainNodes.findIndex((item: any) => item.id === node.id)
    let status: LearnNode['status'] = 'locked'
    if (isBranch) {
      status = node.done ? 'done' : 'branch'
    } else if (node.done) {
      status = 'done'
    } else if (mainIndex === activeIndex) {
      status = 'active'
    } else if (mainIndex === activeIndex + 1) {
      status = 'later'
    } else {
      status = 'locked'
    }

    mappedNodes.push({
      id: node.id,
      label: node.title,
      type: isBranch ? 'branch' : 'main',
      status,
      parent: parentId,
      side: siblingIndex % 2 === 0 ? 'right' : 'left',
      summary: node.description || '继续学习这一节点，补齐关键概念与最小实践。',
      content: node.description || '继续学习这一节点，补齐关键概念与最小实践。',
      author: 'Kapibala 学习引擎',
      authorRole: isBranch ? '扩展支线' : '主线路径'
    })
  })

  LEARN_STATE.value = {
    ...LEARN_STATE.value,
    planTitle: track.title,
    focusNodeId: mainNodes[activeIndex]?.id || mainNodes[0]?.id || 'root',
    learningNodeId: mainNodes[activeIndex]?.id || mainNodes[0]?.id || 'root',
    mainLine: mainNodes.map((node: any) => node.id),
    nodes: mappedNodes
  }
  currentTrackId.value = track.id
  layoutNodes()
}

async function loadTracks(preferredId?: string) {
  learnLoading.value = true
  try {
    const tracks = await LearnApi.tracks()
    if (!tracks.length) return
    paths.value = tracks.map((track: any, index: number) => ({
      id: track.id,
      name: track.title,
      meta: `AI生成 · ${track.nodes.length}节点 · 真实进度`,
      progress: Math.round((track.progress || 0) * 100),
      active: false
    }))
    const target = tracks.find((track: any) => track.id === (preferredId || currentTrackId.value)) || tracks[0]
    paths.value.forEach((item) => { item.active = item.id === target.id })
    applyTrack(target)
  } catch (error: any) {
    ui.toast(error?.message || '学习路径加载失败', 'error')
  } finally {
    learnLoading.value = false
  }
}

// ── 节点工具函数 ──────────────────────────────────────
function getNode(id: string): LearnNode | undefined {
  return LEARN_STATE.value.nodes.find(n => n.id === id)
}

function getNodeStyle(node: LearnNode) {
  if (node.type === 'root') return { fill: 'rgba(46,43,40,.36)', stroke: 'rgba(255,255,255,.08)', text: '#d8d2cb', tag: '#8b847c' }
  if (node.type === 'branch') {
    if (node.status === 'done') return { fill: 'rgba(212,156,61,.28)', stroke: '#d6a54d', text: '#fff3c9', tag: '#f0c671' }
    return { fill: 'rgba(212,156,61,.16)', stroke: 'rgba(214,165,77,.72)', text: '#f4ead1', tag: '#ddb56b' }
  }
  if (node.status === 'done') return { fill: 'rgba(91,171,110,.28)', stroke: '#60b476', text: '#e3f8e8', tag: '#7cdb95' }
  return { fill: 'rgba(91,171,110,.16)', stroke: 'rgba(96,180,118,.72)', text: '#dbf3e1', tag: '#8fd8a0' }
}

function getNodeSize(node: LearnNode) {
  if (node.type === 'root') return { w: 220, h: 62 }
  if (node.type === 'branch') return { w: 178, h: 54 }
  return { w: 194, h: 58 }
}

function getStatusText(node: LearnNode): string {
  if (node.type === 'root') return '学习路线'
  if (node.type === 'branch') return node.status === 'done' ? '支线 · 已完成' : '支线'
  if (node.status === 'done') return '主线 · 已完成'
  if (node.status === 'active') return '当前主线'
  if (node.status === 'later') return '主线 · 稍后学习'
  if (node.status === 'locked') return '主线 · 待解锁'
  return '主线'
}

function getGoalText(node: LearnNode): string {
  if (node.goal) return node.goal
  if (node.type === 'branch') return '先完成这条支线中的关键概念梳理与一次最小实践，再把结果整理回当前主线路径。'
  if (node.status === 'active') return '围绕当前主线完成核心概念理解、关键机制拆解与一轮最小可执行练习。'
  if (node.status === 'done') return '复盘这一节点中的关键方法，提炼成自己的知识卡片或实践清单。'
  if (node.status === 'locked') return '为进入这一阶段提前补齐前置知识，并明确接下来要完成的第一个学习动作。'
  return '明确这一阶段的关键问题、完成标准与下一步执行动作。'
}

// ── 布局计算（完全对齐原型 layoutLearnNodes）────────
function layoutNodes() {
  const startY = -10, gapY = 138
  const mainLine = LEARN_STATE.value.mainLine
  const nodes = LEARN_STATE.value.nodes

  // 主线垂直排列
  mainLine.forEach((id, idx) => {
    const node = getNode(id)
    if (!node) return
    node.x = 0
    node.y = startY + idx * gapY
    node.parent = idx === 0 ? null : mainLine[idx - 1]
  })

  // root 节点放在主线上方
  const rootNode = getNode('root')
  if (rootNode) {
    rootNode.x = 0
    rootNode.y = startY - gapY
  }

  // 支线节点横向分叉
  const childrenByParent: Record<string, LearnNode[]> = {}
  nodes.forEach(node => {
    if (node.type !== 'branch') return
    const parentId = node.parent || 'attention'
    if (!childrenByParent[parentId]) childrenByParent[parentId] = []
    childrenByParent[parentId].push(node)
  })

  Object.keys(childrenByParent).forEach(parentId => {
    const parent = getNode(parentId)
    if (!parent) return
    const left = childrenByParent[parentId].filter(n => n.side === 'left')
    const right = childrenByParent[parentId].filter(n => n.side !== 'left')
    const parentNode = parent

    function place(list: LearnNode[], side: string) {
      const step = 100
      const spread = ((list.length - 1) * step) / 2
      const baseX = (parentNode.x || 0) + (side === 'right' ? 264 : -264)
      list.forEach((node, idx) => {
        node.x = baseX
        node.y = (parentNode.y || 0) + (idx * step - spread)
      })
    }
    place(left, 'left')
    place(right, 'right')
  })
}

// ── 边路径计算（完全对齐原型 learnEdgePath）──────────
function edgePath(a: LearnNode, b: LearnNode, type: string): string {
  const aSize = getNodeSize(a), bSize = getNodeSize(b)
  const ax = a.x || 0, ay = a.y || 0, bx = b.x || 0, by = b.y || 0
  if (type === 'main') {
    const sx = ax, sy = ay + aSize.h / 2, tx = bx, ty = by - bSize.h / 2
    return `M ${sx} ${sy} L ${tx} ${ty}`
  }
  const dir = (bx >= ax) ? 1 : -1
  const sx = ax + dir * (aSize.w / 2), sy = ay
  const tx = bx - dir * (bSize.w / 2), ty = by
  const gap = Math.max(26, Math.min(58, Math.abs(tx - sx) * 0.24))
  const midX = sx + dir * gap
  if (Math.abs(ty - sy) < 8) return `M ${sx} ${sy} L ${tx} ${ty}`
  return `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx} ${ty}`
}

// ── 计算所有边 ────────────────────────────────────────
const edges = computed(() => {
  const result: Array<{ from: LearnNode; to: LearnNode; type: string }> = []
  const mainLine = LEARN_STATE.value.mainLine
  const nodes = LEARN_STATE.value.nodes

  // 主线边
  for (let i = 1; i < mainLine.length; i++) {
    const a = getNode(mainLine[i - 1])
    const b = getNode(mainLine[i])
    if (a && b) result.push({ from: a, to: b, type: 'main' })
  }
  // 支线边
  nodes.forEach(node => {
    if (node.type !== 'branch') return
    const parent = getNode(node.parent || 'attention')
    if (parent) result.push({ from: parent, to: node, type: 'branch' })
  })
  return result
})

// ── 可见节点（排除 root 用于主树显示）───────────────
const visibleNodes = computed(() =>
  LEARN_STATE.value.nodes.filter(n => n.type === 'main' || n.type === 'branch')
)

// ── SVG viewBox 计算 ─────────────────────────────────
const svgViewBox = computed(() => {
  const nodes = visibleNodes.value
  if (!nodes.length) return '-600 -200 1200 800'
  const padX = 220, padY = 120
  const xs = nodes.map(n => n.x || 0)
  const ys = nodes.map(n => n.y || 0)
  const minX = Math.min(...xs) - padX
  const maxX = Math.max(...xs) + padX
  const minY = Math.min(...ys) - padY
  const maxY = Math.max(...ys) + padY
  return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`
})

// ── 拖拽缩放状态 ──────────────────────────────────────
const treeTransform = ref({ scale: 1, offsetX: 0, offsetY: 0 })
const isDragging = ref(false)
const dragStart = ref({ x: 0, y: 0, ox: 0, oy: 0 })
const hasMoved = ref(false)

function onSvgWheel(e: WheelEvent) {
  e.preventDefault()
  const delta = e.deltaY < 0 ? 1.08 : 0.92
  const newScale = Math.max(0.4, Math.min(3, treeTransform.value.scale * delta))
  treeTransform.value.scale = newScale
}

function onSvgMouseDown(e: MouseEvent) {
  if (e.button !== 0) return
  isDragging.value = true
  hasMoved.value = false
  dragStart.value = { x: e.clientX, y: e.clientY, ox: treeTransform.value.offsetX, oy: treeTransform.value.offsetY }
  document.addEventListener('mousemove', onSvgMouseMove)
  document.addEventListener('mouseup', onSvgMouseUp)
}

function onSvgMouseMove(e: MouseEvent) {
  if (!isDragging.value) return
  const dx = e.clientX - dragStart.value.x
  const dy = e.clientY - dragStart.value.y
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) hasMoved.value = true
  treeTransform.value.offsetX = dragStart.value.ox + dx
  treeTransform.value.offsetY = dragStart.value.oy + dy
}

function onSvgMouseUp() {
  isDragging.value = false
  document.removeEventListener('mousemove', onSvgMouseMove)
  document.removeEventListener('mouseup', onSvgMouseUp)
  setTimeout(() => { hasMoved.value = false }, 0)
}

const svgTransformAttr = computed(() => {
  const { scale, offsetX, offsetY } = treeTransform.value
  return `matrix(${scale} 0 0 ${scale} ${offsetX} ${offsetY})`
})

// ── 节点预览面板 ──────────────────────────────────────
const previewNode = ref<LearnNode | null>(null)
const previewVisible = ref(false)

function openPreview(nodeId: string) {
  const node = getNode(nodeId)
  if (!node || node.type === 'root') return
  LEARN_STATE.value.focusNodeId = node.id
  previewNode.value = node
  previewVisible.value = true
}

function closePreview() {
  previewVisible.value = false
}

function startLearnNode(nodeId: string) {
  const node = getNode(nodeId)
  if (!node) return
  LEARN_STATE.value.learningNodeId = node.id
  LEARN_STATE.value.focusNodeId = node.id
  viewMode.value = 'study'
  studyMode.value = true
  previewVisible.value = false
  ui.toast(`开始学习：${node.label}`)
}

async function completeNode(nodeId: string) {
  const node = getNode(nodeId)
  if (!node) return
  if (!auth.isLoggedIn) {
    ui.toast('请先登录后再记录学习进度', 'warning')
    return
  }
  try {
    await LearnApi.completeNode(nodeId)
    ui.toast(`已完成：${node.label}，积分 +10`, 'success')
    await loadTracks(currentTrackId.value || undefined)
    contextMenuVisible.value = false
  } catch (error: any) {
    ui.toast(error?.message || '学习进度保存失败', 'error')
  }
}

// ── 右键菜单 ──────────────────────────────────────────
const contextMenuNode = ref<LearnNode | null>(null)
const contextMenuPos = ref({ x: 0, y: 0 })
const contextMenuVisible = ref(false)

function onNodeRightClick(nodeId: string, e: MouseEvent) {
  e.preventDefault()
  const node = getNode(nodeId)
  if (!node) return
  contextMenuNode.value = node
  contextMenuPos.value = { x: e.clientX, y: e.clientY }
  contextMenuVisible.value = true
  previewVisible.value = false
}

function closeContextMenu() { contextMenuVisible.value = false }

const branchGenerating = ref(false)

async function generateBranch() {
  const node = contextMenuNode.value
  if (!node || branchGenerating.value) return
  if (!auth.isLoggedIn) {
    ui.toast('请先登录后再生成支线', 'warning')
    contextMenuVisible.value = false
    return
  }
  branchGenerating.value = true
  try {
    const result = await LearnApi.generateBranches(node.id, `请围绕「${node.label}」补充更细的学习支线，强调可执行练习与复盘输出。`)
    ui.toast(`已为「${node.label}」生成 ${result.items.length} 个支线节点`, 'success')
    await loadTracks(currentTrackId.value || undefined)
    openPreview(node.id)
  } catch (error: any) {
    ui.toast(error?.message || '支线生成失败', 'error')
  } finally {
    branchGenerating.value = false
    contextMenuVisible.value = false
  }
}

// ── 聊天视图 ──────────────────────────────────────────
interface ChatMsg { role: 'user' | 'bot'; text: string }
const chatMsgs = ref<ChatMsg[]>([
  { role: 'bot', text: '你好！告诉我你想学什么，我会为你生成一条个性化的学习路径 🌱' },
  { role: 'bot', text: '例如：「我想从零学 Transformer 工程化」或「我想掌握 RAG 系统设计」' },
])
const chatInput = ref('')
const chatTyping = ref(false)

async function sendChat() {
  if (!chatInput.value.trim() || chatTyping.value) return
  if (!auth.isLoggedIn) {
    ui.toast('请先登录后再生成个人学习路径', 'warning')
    return
  }
  const msg = chatInput.value.trim()
  chatMsgs.value.push({ role: 'user', text: msg })
  chatInput.value = ''
  chatTyping.value = true
  try {
    const result = await LearnApi.generateTrack(msg)
    const generatedTrack = result.track
    chatMsgs.value.push({
      role: 'bot',
      text: `好的，已为你生成「${generatedTrack.title}」学习路径，共 ${generatedTrack.nodes.length} 个节点。你现在可以切到知识树继续学习。`
    })
    await loadTracks(generatedTrack.id)
    viewMode.value = 'tree'
    ui.toast('学习路径已生成并保存', 'success')
  } catch (error: any) {
    chatMsgs.value.push({ role: 'bot', text: '抱歉，这次路径生成失败了。你可以稍后重试，或把目标描述得更具体一些。' })
    ui.toast(error?.message || '学习路径生成失败', 'error')
  } finally {
    chatTyping.value = false
  }
}

// ── AI 助手面板 ──────────────────────────────────────
const aiMsgs = ref<ChatMsg[]>([
  { role: 'bot', text: '已同步学习上下文。你可以让我根据当前节点生成支线、测试题或一页式总结。' },
])
const aiInput = ref('')
const aiTyping = ref(false)

async function sendAi() {
  if (!aiInput.value.trim() || aiTyping.value) return
  const msg = aiInput.value.trim()
  aiMsgs.value.push({ role: 'user', text: msg })
  aiInput.value = ''
  aiTyping.value = true
  const focusNode = getNode(LEARN_STATE.value.focusNodeId)
  try {
    const result = await AiApi.chat([
      {
        role: 'system',
        content: `你是 Kapibala AI 学习助教。请结合当前学习路径与节点，用中文给出准确、可执行、不过度铺陈的回答。当前学习路线：${LEARN_STATE.value.planTitle}。当前焦点节点：${focusNode?.label || '未选择节点'}。当前节点摘要：${focusNode?.summary || focusNode?.content || '暂无摘要'}。`
      },
      {
        role: 'user',
        content: msg
      }
    ])
    aiMsgs.value.push({ role: 'bot', text: result.text })
  } catch (error: any) {
    aiMsgs.value.push({ role: 'bot', text: '抱歉，这次回答失败了。请稍后再试，或者换一种问法。' })
    ui.toast(error?.message || 'AI 助学暂时不可用', 'error')
  } finally {
    aiTyping.value = false
  }
}

function askAiQuick(prompt: string) {
  if (aiTyping.value) return
  aiInput.value = prompt
  void sendAi()
}

// ── 学习内容视图 ──────────────────────────────────────
const currentStudyNode = computed(() => getNode(LEARN_STATE.value.learningNodeId || LEARN_STATE.value.focusNodeId))

function exitStudy() {
  viewMode.value = 'tree'
  studyMode.value = false
}

// ── 热力图 ────────────────────────────────────────────
const heatmapData = Array.from({ length: 30 }, () => {
  const v = Math.random()
  return v < 0.3 ? 0 : v < 0.5 ? 1 : v < 0.7 ? 2 : v < 0.85 ? 3 : 4
})

function heatColor(v: number) {
  if (v === 0) return 'var(--s2)'
  if (v === 1) return 'rgba(212,132,74,.2)'
  if (v === 2) return 'rgba(212,132,74,.45)'
  if (v === 3) return 'rgba(212,132,74,.7)'
  return 'var(--amber)'
}

// ── 小地图（mini tree）────────────────────────────────
const miniTransform = ref({ scale: 1, offsetX: 0, offsetY: 0 })

// ── 路径切换 ──────────────────────────────────────────
async function switchPath(p: typeof paths.value[0]) {
  paths.value.forEach(x => x.active = false)
  p.active = true
  await loadTracks(p.id)
  ui.toast(`已切换到 ${p.name} 路线`, 'success')
}

// ── 生命周期 ──────────────────────────────────────────
onMounted(() => {
  layoutNodes()
  loadTracks()
  document.addEventListener('click', closeContextMenu)
})

onUnmounted(() => {
  document.removeEventListener('click', closeContextMenu)
  document.removeEventListener('mousemove', onSvgMouseMove)
  document.removeEventListener('mouseup', onSvgMouseUp)
})
</script>

<template>
  <div id="page-learn" class="page on" :class="{ 'study-mode': studyMode }" @click="closeContextMenu">

    <!-- ── 左侧边栏 ── -->
    <div class="learn-sidebar" :class="{ collapsed: sidebarCollapsed }">
      <div class="learn-sb-head">
        <div class="learn-sb-hero">
          <div class="learn-sb-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M12 4C9.4 4 7.2 5.9 6.7 8.4C4.9 9 3.8 10.4 3.8 12.1C3.8 14.5 5.8 16.3 8.3 16.3H10.9V13.1H9.2L12 7.8L14.8 13.1H13.1V16.3H15.7C18.2 16.3 20.2 14.5 20.2 12.1C20.2 10.4 19.1 9 17.3 8.4C16.8 5.9 14.6 4 12 4Z" fill="currentColor" opacity=".92"/>
              <path d="M12 16.3V20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </div>
          <div>
            <div class="learn-sb-title" id="learnPlanTitle">{{ LEARN_STATE.planTitle }}</div>
            <div class="learn-sb-meta" id="learnSidebarGoal">{{ LEARN_STATE.planTitle }}</div>
          </div>
        </div>
        <button class="learn-sb-toggle" @click="sidebarCollapsed = !sidebarCollapsed">
          {{ sidebarCollapsed ? '›' : '‹' }}
        </button>
      </div>

      <div class="learn-sb-body">
        <!-- 打卡热力图 -->
        <div class="learn-heatmap">
          <div class="learn-hm-title">连续打卡 <strong>7</strong> 天</div>
          <div class="learn-hm-grid">
            <div v-for="(v, i) in heatmapData" :key="i" class="learn-hm-cell" :style="{ background: heatColor(v) }"></div>
          </div>
        </div>

        <!-- 主线节点列表（可拖拽排序） -->
        <div class="learn-mainline-box">
          <div class="learn-ml-label">主线路径</div>
          <div
            v-for="(id, idx) in LEARN_STATE.mainLine"
            :key="id"
            class="learn-mainline-item"
            :class="{ focused: id === LEARN_STATE.focusNodeId }"
            @click="openPreview(id)"
          >
            <span class="learn-ml-idx">{{ idx + 1 }}</span>
            <span class="learn-ml-name">{{ getNode(id)?.label || id }}</span>
            <span class="learn-ml-status">{{ getStatusText(getNode(id)!) }}</span>
          </div>
        </div>

        <!-- 学习路径列表 -->
        <div class="learn-paths">
          <div class="learn-ml-label">我的路径</div>
          <div
            v-for="p in paths"
            :key="p.id"
            class="learn-path-item"
            :class="{ active: p.active }"
            @click="switchPath(p)"
          >
            <div class="learn-pi-name">{{ p.name }}</div>
            <div class="learn-pi-meta">{{ p.meta }}</div>
            <div class="learn-pi-bar">
              <div class="learn-pi-fill" :style="{ width: p.progress + '%' }"></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 主内容区 ── -->
    <div class="learn-main">

      <!-- 顶部控制栏 -->
      <div class="learn-topbar">
        <div class="learn-tb-left">
          <button
            class="btn btn-g btn-xs"
            :class="{ active: viewMode === 'tree' }"
            @click="viewMode = 'tree'; studyMode = false"
          >🌳 知识树</button>
          <button
            class="btn btn-g btn-xs"
            :class="{ active: viewMode === 'chat' }"
            @click="viewMode = 'chat'"
          >💬 AI 规划</button>
          <button
            v-if="studyMode"
            class="btn btn-g btn-xs"
            :class="{ active: viewMode === 'study' }"
            @click="viewMode = 'study'"
          >📖 学习中</button>
        </div>
        <div class="learn-tb-right">
          <button class="btn btn-g btn-xs" @click="ui.toast('导出学习路径')">↑ 导出</button>
          <button class="btn btn-p btn-xs" @click="viewMode = 'chat'">＋ 新建路径</button>
        </div>
      </div>

      <!-- ── 知识树视图 ── -->
      <div v-show="viewMode === 'tree'" id="learnTree" class="learn-tree-wrap">
        <svg
          id="learnSvg"
          class="learn-svg"
          :viewBox="svgViewBox"
          @wheel.prevent="onSvgWheel"
          @mousedown="onSvgMouseDown"
          :style="{ cursor: isDragging ? 'grabbing' : 'grab' }"
        >
          <g id="learnMainViewport" :transform="svgTransformAttr">
            <!-- 边 -->
            <g id="ltE">
              <path
                v-for="(edge, i) in edges"
                :key="i"
                :d="edgePath(edge.from, edge.to, edge.type)"
                fill="none"
                :stroke="edge.type === 'main' ? 'rgba(122,208,146,.48)' : 'rgba(240,198,113,.58)'"
                :stroke-width="edge.type === 'main' ? '2.4' : '1.9'"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </g>
            <!-- 节点 -->
            <g id="ltN">
              <g
                v-for="node in visibleNodes"
                :key="node.id"
                :transform="`translate(${node.x || 0},${node.y || 0})`"
                style="cursor:pointer"
                :style="node.id === LEARN_STATE.focusNodeId ? {
                  filter: node.type === 'branch'
                    ? 'drop-shadow(0 0 20px rgba(214,165,77,.18))'
                    : 'drop-shadow(0 0 20px rgba(91,171,110,.2))'
                } : {}"
                @click.stop="!hasMoved && openPreview(node.id)"
                @contextmenu.prevent="onNodeRightClick(node.id, $event)"
              >
                <rect
                  :x="-getNodeSize(node).w / 2"
                  :y="-getNodeSize(node).h / 2"
                  :width="getNodeSize(node).w"
                  :height="getNodeSize(node).h"
                  rx="16"
                  :fill="getNodeStyle(node).fill"
                  :stroke="getNodeStyle(node).stroke"
                  :stroke-width="node.id === LEARN_STATE.focusNodeId ? '2.2' : '1.4'"
                />
                <!-- 标题 -->
                <text
                  text-anchor="middle"
                  :fill="getNodeStyle(node).text"
                  font-size="12"
                  font-family="'DM Sans',sans-serif"
                  font-weight="600"
                  y="-2"
                >{{ node.label }}</text>
                <!-- 状态标签 -->
                <text
                  text-anchor="middle"
                  :fill="getNodeStyle(node).tag"
                  font-size="10"
                  font-family="'DM Sans',sans-serif"
                  y="17"
                >{{ getStatusText(node) }}</text>
              </g>
            </g>
          </g>
        </svg>

        <!-- 节点预览面板 -->
        <div id="learnPreview" class="learn-preview" :class="{ show: previewVisible }">
          <div v-if="previewNode" class="learn-preview-body">
            <div class="learn-preview-top">
              <div>
                <div class="learn-preview-kicker">{{ previewNode.type === 'branch' ? '支线节点' : '主线节点' }}</div>
                <div class="learn-preview-title">{{ previewNode.label }}</div>
                <div class="learn-preview-meta">
                  <span>{{ previewNode.author || 'Kapibala 学习引擎' }}</span>
                  <span>·</span>
                  <span>{{ previewNode.authorRole || getStatusText(previewNode) }}</span>
                </div>
              </div>
              <button class="btn btn-g btn-xs" @click="closePreview">关闭</button>
            </div>
            <div class="learn-preview-section">
              <div class="learn-preview-label">学习目标</div>
              <div class="learn-preview-value">{{ getGoalText(previewNode) }}</div>
            </div>
            <div class="learn-preview-section">
              <div class="learn-preview-label">学习总结</div>
              <div class="learn-preview-value">{{ previewNode.summary || previewNode.content || '暂无总结' }}</div>
            </div>
            <div class="learn-preview-actions">
              <button class="btn btn-p btn-sm" @click="startLearnNode(previewNode.id)">开始学习</button>
            <button class="btn btn-g btn-sm" @click="completeNode(previewNode.id)">标记完成</button>
            </div>
          </div>
        </div>

        <!-- 右键菜单 -->
        <div
          v-if="contextMenuVisible"
          class="learn-ctx-menu"
          :style="{ left: contextMenuPos.x + 'px', top: contextMenuPos.y + 'px' }"
          @click.stop
        >
          <div class="ctx-item" @click="startLearnNode(contextMenuNode!.id)">▶ 开始学习</div>
          <div class="ctx-item" @click="generateBranch">✨ 生成支线</div>
          <div class="ctx-item" @click="completeNode(contextMenuNode!.id)">✓ 标记完成</div>
          <div class="ctx-item" @click="ui.toast('已添加到稍后学习'); closeContextMenu()">⏰ 稍后学习</div>
          <div class="ctx-sep"></div>
          <div class="ctx-item" @click="closeContextMenu">取消</div>
        </div>

        <!-- 小地图（mini tree） -->
        <div class="learn-mini-tree-wrap">
          <svg id="learnMiniSvg" class="learn-mini-svg" viewBox="0 0 280 300">
            <line x1="140" y1="30" x2="140" :y2="30 + (LEARN_STATE.mainLine.length - 1) * 40" stroke="rgba(255,244,232,.12)" stroke-width="2" stroke-linecap="round"/>
            <!-- 主线节点 -->
            <g
              v-for="(id, idx) in LEARN_STATE.mainLine"
              :key="'mini-main-' + id"
              @click="openPreview(id)"
              style="cursor:pointer"
            >
              <circle
                cx="140"
                :cy="30 + idx * 40"
                r="9"
                :fill="(id === LEARN_STATE.focusNodeId || id === LEARN_STATE.learningNodeId) ? 'rgba(212,132,74,.28)' : 'rgba(255,255,255,.05)'"
                :stroke="(id === LEARN_STATE.focusNodeId || id === LEARN_STATE.learningNodeId) ? '#efb36c' : 'rgba(255,243,230,.12)'"
                :stroke-width="(id === LEARN_STATE.focusNodeId || id === LEARN_STATE.learningNodeId) ? '2' : '1.4'"
              />
              <text
                x="140"
                :y="30 + idx * 40 + 24"
                text-anchor="middle"
                :fill="(id === LEARN_STATE.focusNodeId) ? '#fff7ea' : 'rgba(255,236,220,.76)'"
                font-size="11.5"
                font-weight="600"
                font-family="'DM Sans',sans-serif"
              >{{ (getNode(id)?.label || '').slice(0, 4) }}</text>
            </g>
            <!-- 支线节点 -->
            <g
              v-for="node in LEARN_STATE.nodes.filter(n => n.type === 'branch')"
              :key="'mini-branch-' + node.id"
              @click="openPreview(node.id)"
              style="cursor:pointer"
            >
              <template v-if="getNode(node.parent || 'attention')">
                <path
                  :d="`M140 ${30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40} C ${(140 + (node.side === 'left' ? 78 : 202)) / 2} ${30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40}, ${(140 + (node.side === 'left' ? 78 : 202)) / 2} ${30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40 + (node.side === 'left' ? -16 : 16)}, ${node.side === 'left' ? 78 : 202} ${30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40 + (node.side === 'left' ? -16 : 16)}`"
                  stroke="rgba(212,156,61,.42)" stroke-width="1.6" fill="none"
                />
                <circle
                  :cx="node.side === 'left' ? 78 : 202"
                  :cy="30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40 + (node.side === 'left' ? -16 : 16)"
                  r="8"
                  :fill="node.id === LEARN_STATE.focusNodeId ? 'rgba(212,156,61,.24)' : 'rgba(255,255,255,.035)'"
                  :stroke="node.id === LEARN_STATE.focusNodeId ? '#f0c671' : 'rgba(255,243,230,.12)'"
                  :stroke-width="node.id === LEARN_STATE.focusNodeId ? '2' : '1.3'"
                />
                <text
                  :x="node.side === 'left' ? 78 : 202"
                  :y="30 + LEARN_STATE.mainLine.indexOf(node.parent || 'attention') * 40 + (node.side === 'left' ? -16 : 16) + 22"
                  text-anchor="middle"
                  :fill="node.id === LEARN_STATE.focusNodeId ? '#fff7ea' : 'rgba(255,234,214,.66)'"
                  font-size="10.5"
                  font-weight="600"
                  font-family="'DM Sans',sans-serif"
                >{{ (node.label || '').slice(0, 4) }}</text>
              </template>
            </g>
          </svg>
        </div>
      </div>

      <!-- ── 聊天视图 ── -->
      <div v-show="viewMode === 'chat'" id="learnChat" class="learn-chat-wrap">
        <div class="learn-chat-msgs">
          <div v-for="(msg, i) in chatMsgs" :key="i" class="learn-msg" :class="msg.role">
            <div class="learn-msg-avatar">{{ msg.role === 'bot' ? '🤖' : '👤' }}</div>
            <div class="learn-msg-bubble">{{ msg.text }}</div>
          </div>
          <div v-if="chatTyping" class="learn-msg bot">
            <div class="learn-msg-avatar">🤖</div>
            <div class="learn-msg-bubble learn-typing">
              <span></span><span></span><span></span>
            </div>
          </div>
        </div>
        <div class="learn-chat-input-row">
          <input
            class="fi"
            v-model="chatInput"
            placeholder="告诉我你想学什么..."
            @keydown.enter="sendChat"
          />
          <button class="btn btn-p btn-sm" :disabled="chatTyping" @click="sendChat">{{ chatTyping ? '生成中...' : '发送' }}</button>
        </div>
      </div>

      <!-- ── 学习内容视图 ── -->
      <div v-show="viewMode === 'study'" id="learnStudy" class="learn-study-wrap">
        <div v-if="currentStudyNode" class="learn-study-inner">
          <div class="learn-study-header">
            <button class="btn btn-g btn-xs" @click="exitStudy">← 返回知识树</button>
            <div class="learn-study-title">{{ currentStudyNode.label }}</div>
            <div class="learn-study-meta">{{ currentStudyNode.authorRole }} · {{ currentStudyNode.author }}</div>
          </div>
          <div class="learn-study-body">
            <div class="learn-study-section">
              <div class="learn-study-section-title">学习目标</div>
              <p>{{ getGoalText(currentStudyNode) }}</p>
            </div>
            <div class="learn-study-section">
              <div class="learn-study-section-title">内容摘要</div>
              <p>{{ currentStudyNode.content || currentStudyNode.summary || '暂无内容' }}</p>
            </div>
          </div>
          <div class="learn-study-footer">
            <button class="btn btn-g btn-sm" @click="exitStudy">← 返回</button>
            <button class="btn btn-p btn-sm" @click="completeNode(currentStudyNode.id)">标记完成 ✓</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 右侧 AI 助手面板 ── -->
    <div class="learn-ai-panel" :class="{ collapsed: aiPanelCollapsed }">
      <div class="learn-ai-head">
        <span>✦ AI 助手</span>
        <button class="learn-sb-toggle" @click="aiPanelCollapsed = !aiPanelCollapsed">
          {{ aiPanelCollapsed ? '‹' : '›' }}
        </button>
      </div>
      <div class="learn-ai-body">
        <div class="learn-ai-msgs">
          <div v-for="(msg, i) in aiMsgs" :key="i" class="learn-msg" :class="msg.role">
            <div class="learn-msg-avatar">{{ msg.role === 'bot' ? '✦' : '👤' }}</div>
            <div class="learn-msg-bubble">{{ msg.text }}</div>
          </div>
          <div v-if="aiTyping" class="learn-msg bot">
            <div class="learn-msg-avatar">✦</div>
            <div class="learn-msg-bubble learn-typing"><span></span><span></span><span></span></div>
          </div>
        </div>
        <div class="learn-ai-actions">
          <button class="btn btn-g btn-xs" :disabled="aiTyping" @click="askAiQuick('请基于当前节点生成 3 道测试题，并附上参考答案。')">📝 生成测试题</button>
          <button class="btn btn-g btn-xs" :disabled="aiTyping" @click="askAiQuick('请把当前节点整理成一页式总结，包含核心概念、关键步骤和常见误区。')">📄 一页总结</button>
          <button class="btn btn-g btn-xs" :disabled="aiTyping" @click="askAiQuick('请结合当前节点给出 3 个可执行的支线学习建议，并说明分别适合什么目标。')">✨ 生成支线</button>
        </div>
        <div class="learn-ai-input-row">
          <input class="fi" v-model="aiInput" placeholder="问 AI 任何问题..." @keydown.enter="sendAi" />
          <button class="btn btn-p btn-xs" :disabled="aiTyping" @click="sendAi">{{ aiTyping ? '...' : '↑' }}</button>
        </div>
      </div>
    </div>

  </div>
</template>

<style scoped>
/* ── 整体布局 ── */
#page-learn {
  display: flex;
  flex-direction: row;
  overflow: hidden;
  height: 100%;
  position: relative;
}

/* ── 左侧边栏 ── */
.learn-sidebar {
  width: 220px;
  min-width: 220px;
  border-right: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width 0.2s, min-width 0.2s;
  background: var(--bg);
}

.learn-sidebar.collapsed {
  width: 0;
  min-width: 0;
}

.learn-sb-head {
  padding: 14px 14px 10px;
  border-bottom: 0.5px solid var(--bd);
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.learn-sb-hero {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.learn-sb-icon {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--ad);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--al);
  flex-shrink: 0;
}

.learn-sb-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.learn-sb-meta {
  font-size: 10px;
  color: var(--tx3);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.learn-sb-toggle {
  background: none;
  border: none;
  color: var(--tx3);
  cursor: pointer;
  font-size: 14px;
  padding: 0;
  flex-shrink: 0;
  line-height: 1;
  font-family: var(--fn);
}

.learn-sb-toggle:hover { color: var(--tx); }

.learn-sb-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  scrollbar-width: thin;
  scrollbar-color: var(--bd2) transparent;
}

/* ── 热力图 ── 对齐原型 */
.learn-heatmap{display:grid;grid-template-columns:repeat(var(--learn-heat-cols,15),9px);grid-template-rows:repeat(2,9px);gap:3px;justify-content:flex-start;margin-bottom:14px}
.learn-heat-cell{width:9px;height:9px;border-radius:3px;background:#2a2521;border:.5px solid rgba(255,255,255,.04);box-shadow:inset 0 1px 0 rgba(255,255,255,.03)}
.learn-heat-cell.lv1{background:#243429;border-color:rgba(116,196,118,.12)}
.learn-heat-cell.lv2{background:#375b3f;border-color:rgba(116,196,118,.18)}
.learn-heat-cell.lv3{background:#4f8d58;border-color:rgba(162,233,166,.22)}
.learn-heat-cell.lv4{background:#7dcb83;border-color:rgba(196,255,198,.28)}
.learn-heat-cell.off{background:#2a2521;border-color:rgba(255,255,255,.04)}
.learn-heat-legend{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px;font-size:10px;color:var(--tx3)}
.learn-heat-legend-scale{display:flex;align-items:center;gap:3px}
.learn-heat-legend-scale span{width:9px;height:9px;border-radius:3px;display:inline-block;background:#2a2521;border:.5px solid rgba(255,255,255,.04)}
.learn-heat-legend-scale span.lv1{background:#243429;border-color:rgba(116,196,118,.12)}
.learn-heat-legend-scale span.lv2{background:#375b3f;border-color:rgba(116,196,118,.18)}
.learn-heat-legend-scale span.lv3{background:#4f8d58;border-color:rgba(162,233,166,.22)}
.learn-heat-legend-scale span.lv4{background:#7dcb83;border-color:rgba(196,255,198,.28)}
.learn-streak{display:flex;align-items:center;justify-content:flex-start;gap:6px;color:var(--tx2);font-size:11px;margin-top:10px}
/* 小工具类，兼容旧类名 */
.learn-hm-title { font-size: 10px; color: var(--tx3); margin-bottom: 6px; }
.learn-hm-grid { display: grid; grid-template-columns: repeat(10, 1fr); gap: 3px; }
.learn-hm-cell { height: 10px; border-radius: 2px; }

/* ── 主线列表 ── 对齐原型 */
.learn-mainline-box { margin-bottom: 14px; }
.learn-ml-label { font-size: 9.5px; color: var(--tx3); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 6px; }
.learn-side-label{font-size:11px;color:var(--tx3);text-transform:uppercase;letter-spacing:.12em;margin:0 4px 10px}
.learn-side-section{margin-top:18px}
.learn-mainline-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--s1);border:.5px solid var(--bd);cursor:grab;transition:all .18s;margin-bottom:4px}
.learn-mainline-item:hover{border-color:var(--bd2);background:rgba(255,255,255,.02)}
.learn-mainline-item.dragging{opacity:.45}
.learn-mainline-item.focused{border-color:rgba(212,132,74,.55);background:rgba(212,132,74,.08)}
.learn-mainline-no{width:24px;height:24px;border-radius:8px;background:rgba(212,132,74,.12);color:var(--al);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;flex-shrink:0}
.learn-mainline-copy{flex:1;min-width:0}
.learn-mainline-copy strong{display:block;font-size:12px;color:var(--tx);font-weight:600}
.learn-mainline-copy span{display:block;font-size:10px;color:var(--tx3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.learn-mainline-tag{font-size:9px;padding:3px 7px;border-radius:999px;background:rgba(255,255,255,.05);color:var(--tx3);white-space:nowrap}
.learn-later-list{display:flex;flex-direction:column;gap:8px}
.learn-later-item{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.025);border:.5px dashed var(--bd2);font-size:11.5px;color:var(--tx2);cursor:pointer}
.learn-later-item .dot{width:8px;height:8px;border-radius:999px;background:var(--amber);box-shadow:0 0 0 4px rgba(212,132,74,.1)}
.learn-side-btn{width:100%;justify-content:center;height:36px;border-radius:12px;font-size:12.5px;font-weight:600;margin-top:16px}
.learn-sb-bottom{padding:10px 10px 12px;border-top:.5px solid var(--bd);background:linear-gradient(180deg,rgba(255,255,255,.01),rgba(255,255,255,.015))}
/* 小工具类，兼容旧类名 */
.learn-ml-idx { font-size: 9px; color: var(--tx3); width: 14px; flex-shrink: 0; }
.learn-ml-name { font-size: 11px; color: var(--tx2); flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.learn-ml-status { font-size: 9px; color: var(--tx3); white-space: nowrap; }

/* ── 路径列表 ── 对齐原型 */
.learn-paths { margin-bottom: 14px; }
.learn-path-card{background:linear-gradient(180deg,rgba(35,31,28,.94),rgba(22,20,18,.96));border:.5px solid rgba(255,255,255,.05);border-radius:16px;padding:16px 14px 14px;cursor:pointer;transition:all .2s;box-shadow:inset 0 1px 0 rgba(255,255,255,.02)}
.learn-path-card:hover{transform:translateY(-1px);border-color:rgba(212,132,74,.38)}
.learn-path-card.active{background:linear-gradient(180deg,rgba(64,46,30,.96),rgba(43,31,21,.94));border-color:rgba(212,132,74,.75);box-shadow:0 0 0 1px rgba(212,132,74,.18),0 16px 40px rgba(0,0,0,.22)}
.learn-path-name{font-size:15px;font-weight:700;color:var(--tx);margin-bottom:8px}
.learn-path-meta{font-size:11px;color:var(--tx3);margin-bottom:14px}
.learn-path-progress{height:6px;background:rgba(255,255,255,.06);border-radius:999px;overflow:hidden;margin-bottom:8px}
.learn-path-progress>span{display:block;height:100%;border-radius:999px}
.learn-path-value{font-size:11px;color:var(--tx3)}
/* 小工具类，兼容旧类名 */
.learn-path-item{padding:8px;border-radius:8px;cursor:pointer;transition:background 0.12s;margin-bottom:4px;border:0.5px solid transparent}
.learn-path-item:hover { background: var(--s2); }
.learn-path-item.active { background: var(--ad); border-color: rgba(212, 132, 74, 0.3); }
.learn-pi-name { font-size: 11.5px; color: var(--tx); font-weight: 500; margin-bottom: 2px; }
.learn-pi-meta { font-size: 9.5px; color: var(--tx3); margin-bottom: 5px; }
.learn-pi-bar { height: 3px; background: var(--s3); border-radius: 2px; overflow: hidden; }
.learn-pi-fill { height: 100%; background: var(--amber); border-radius: 2px; }

/* ── 主内容区 ── 对齐原型 */
.learn-main{flex:1;display:flex;flex-direction:column;overflow:hidden;min-width:0;position:relative;background:radial-gradient(circle at top,rgba(212,132,74,.08),transparent 36%)}

/* ── 顶部控制栏 ── */
.learn-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  border-bottom: 0.5px solid var(--bd);
  gap: 8px;
  flex-shrink: 0;
}

.learn-tb-left, .learn-tb-right { display: flex; gap: 6px; }

.btn.active {
  background: var(--ad) !important;
  color: var(--al) !important;
  border-color: rgba(212, 132, 74, 0.4) !important;
}

/* ── 知识树 SVG ── */
.learn-tree-wrap {
  flex: 1;
  position: relative;
  overflow: hidden;
}

.learn-svg {
  width: 100%;
  height: 100%;
  display: block;
  user-select: none;
}

/* ── 节点预览面板 ── */
.learn-preview {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 280px;
  background: rgba(18, 16, 14, 0.96);
  border: 0.5px solid var(--bd2);
  border-radius: 13px;
  padding: 0;
  backdrop-filter: blur(16px);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.7);
  transform: translateX(110%);
  transition: transform 0.22s cubic-bezier(0.4, 0, 0.2, 1);
  z-index: 20;
  overflow: hidden;
}

.learn-preview.show { transform: translateX(0); }

.learn-preview-body { padding: 16px; }

.learn-preview-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 12px;
}

.learn-preview-kicker {
  font-size: 9.5px;
  color: var(--tx3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 4px;
}

.learn-preview-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 4px;
}

.learn-preview-meta {
  display: flex;
  gap: 5px;
  font-size: 10px;
  color: var(--tx3);
}

.learn-preview-section { margin-bottom: 10px; }

.learn-preview-label {
  font-size: 9.5px;
  color: var(--tx3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 4px;
}

.learn-preview-value {
  font-size: 11.5px;
  color: var(--tx2);
  line-height: 1.6;
}

.learn-preview-actions { margin-top: 12px; }

/* ── 右键菜单 ── */
.learn-ctx-menu {
  position: fixed;
  background: rgba(22, 20, 18, 0.98);
  border: 0.5px solid var(--bd2);
  border-radius: 10px;
  padding: 5px;
  min-width: 160px;
  z-index: 100;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(12px);
}

.ctx-item {
  padding: 7px 12px;
  font-size: 12px;
  color: var(--tx2);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.1s;
}

.ctx-item:hover { background: var(--s2); color: var(--tx); }
.ctx-sep { height: 0.5px; background: var(--bd); margin: 4px 8px; }

/* ── 小地图 ── */
.learn-mini-tree-wrap {
  position: absolute;
  bottom: 14px;
  left: 14px;
  width: 140px;
  height: 200px;
  background: rgba(18, 16, 14, 0.88);
  border: 0.5px solid var(--bd2);
  border-radius: 10px;
  overflow: hidden;
  backdrop-filter: blur(8px);
  cursor: grab;
}

.learn-mini-svg {
  width: 100%;
  height: 100%;
}

/* ── 聊天视图 ── */
.learn-chat-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.learn-chat-msgs {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-width: thin;
  scrollbar-color: var(--bd2) transparent;
}

.learn-chat-input-row {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  border-top: 0.5px solid var(--bd);
}

/* ── 学习内容视图 ── */
.learn-study-wrap {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
  scrollbar-width: thin;
  scrollbar-color: var(--bd2) transparent;
}

.learn-study-inner { max-width: 680px; margin: 0 auto; }

.learn-study-header { margin-bottom: 20px; }
.learn-study-title { font-size: 22px; font-weight: 600; color: var(--tx); margin: 10px 0 4px; }
.learn-study-meta { font-size: 11px; color: var(--tx3); }

.learn-study-section { margin-bottom: 18px; }
.learn-study-section-title { font-size: 13px; font-weight: 600; color: var(--tx2); margin-bottom: 8px; }
.learn-study-section p { font-size: 13px; color: var(--tx2); line-height: 1.7; }

.learn-study-footer { display: flex; gap: 8px; margin-top: 24px; }

/* ── 消息气泡 ── */
.learn-msg {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.learn-msg.user { flex-direction: row-reverse; }

.learn-msg-avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--s2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  flex-shrink: 0;
}

.learn-msg-bubble {
  max-width: 80%;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  line-height: 1.6;
  background: var(--s1);
  border: 0.5px solid var(--bd);
  color: var(--tx2);
}

.learn-msg.user .learn-msg-bubble {
  background: var(--ad);
  border-color: rgba(212, 132, 74, 0.3);
  color: var(--al);
}

/* 打字动画 */
.learn-typing { display: flex; gap: 4px; align-items: center; padding: 10px 14px; }
.learn-typing span {
  width: 5px; height: 5px; border-radius: 50%;
  background: var(--tx3); animation: typingDot 1.2s infinite;
}
.learn-typing span:nth-child(2) { animation-delay: 0.2s; }
.learn-typing span:nth-child(3) { animation-delay: 0.4s; }

@keyframes typingDot {
  0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
  30% { transform: translateY(-4px); opacity: 1; }
}

/* ── 右侧 AI 助手面板 ── */
.learn-ai-panel {
  width: 260px;
  min-width: 260px;
  border-left: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width 0.2s, min-width 0.2s;
  background: var(--bg);
}

.learn-ai-panel.collapsed {
  width: 0;
  min-width: 0;
}

.learn-ai-head {
  padding: 12px 14px;
  border-bottom: 0.5px solid var(--bd);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 500;
  color: var(--tx2);
  flex-shrink: 0;
}

.learn-ai-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.learn-ai-msgs {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--bd2) transparent;
}

.learn-ai-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 8px 10px;
  border-top: 0.5px solid var(--bd);
}

.learn-ai-input-row {
  display: flex;
  gap: 6px;
  padding: 8px 10px;
  border-top: 0.5px solid var(--bd);
}
</style>
