<script setup lang="ts">
import { ref, onMounted, nextTick, computed } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

// ── 视图状态 ──
type LearnView = 'chat' | 'tree' | 'study'
const view = ref<LearnView>('tree')
const sidebarCollapsed = ref(false)
const aiSideCollapsed = ref(false)
const studyMode = ref(false)

// ── 学习路径数据 ──
const paths = ref([
  { id: 'llm', name: 'LLM 从零到实践', meta: 'AI生成 · 12周 · 8阶段', progress: 72, color: 'linear-gradient(90deg,#e1a065,#d4844a)', active: true },
  { id: 'rag', name: 'RAG 系统工程师', meta: 'AI生成 · 8周 · 6阶段', progress: 45, color: 'linear-gradient(90deg,#4fc4a1,#26a07b)', active: false },
  { id: 'rl', name: '强化学习入门', meta: 'AI生成 · 10周 · 7阶段', progress: 20, color: 'linear-gradient(90deg,#72b7ff,#4a8fde)', active: false },
])
const activePath = ref(paths.value[0])
const streakDays = ref(7)

// ── 知识树节点数据 ──
type TreeNode = {
  id: string; label: string; x: number; y: number; status: 'done' | 'active' | 'locked'
  children?: string[]; desc?: string; duration?: string
}
const treeNodes: TreeNode[] = [
  { id: 'root', label: 'LLM 基础', x: 0, y: -300, status: 'done', children: ['transformer', 'tokenizer'], desc: 'LLM 的基本概念与发展历史', duration: '2小时' },
  { id: 'transformer', label: 'Transformer', x: -200, y: -150, status: 'done', children: ['attention', 'ffn'], desc: 'Transformer 架构详解', duration: '3小时' },
  { id: 'tokenizer', label: 'Tokenizer', x: 200, y: -150, status: 'done', children: ['bpe'], desc: 'BPE/WordPiece 分词器', duration: '1.5小时' },
  { id: 'attention', label: 'Attention', x: -280, y: 0, status: 'active', children: ['gqa', 'flash'], desc: 'Multi-Head Attention 机制', duration: '4小时' },
  { id: 'ffn', label: 'FFN & MoE', x: -100, y: 0, status: 'done', children: ['moe'], desc: '前馈网络与混合专家', duration: '2小时' },
  { id: 'bpe', label: 'BPE 实现', x: 200, y: 0, status: 'done', children: [], desc: 'Byte Pair Encoding 实现', duration: '1小时' },
  { id: 'gqa', label: 'GQA / MQA', x: -340, y: 150, status: 'active', children: [], desc: 'Group Query Attention 详解', duration: '2小时' },
  { id: 'flash', label: 'FlashAttention', x: -180, y: 150, status: 'locked', children: [], desc: 'FlashAttention v1/v2/v3', duration: '3小时' },
  { id: 'moe', label: 'MoE 架构', x: -60, y: 150, status: 'locked', children: [], desc: '混合专家模型架构', duration: '2.5小时' },
  { id: 'lora', label: 'LoRA 微调', x: 100, y: 150, status: 'locked', children: [], desc: 'Low-Rank Adaptation', duration: '3小时' },
  { id: 'rlhf', label: 'RLHF 对齐', x: 240, y: 150, status: 'locked', children: [], desc: '人类反馈强化学习', duration: '4小时' },
]
const treeEdges = treeNodes.flatMap(n =>
  (n.children || []).map(c => ({ from: n.id, to: c }))
)

const focusedNodeId = ref<string | null>('gqa')
const focusedNode = computed(() => treeNodes.find(n => n.id === focusedNodeId.value) || null)
const previewVisible = ref(false)
const previewNode = ref<TreeNode | null>(null)
const contextMenuVisible = ref(false)
const contextMenuNode = ref<TreeNode | null>(null)
const contextMenuPos = ref({ x: 0, y: 0 })

// ── 聊天消息 ──
type ChatMsg = { role: 'user' | 'bot'; text: string }
const chatMsgs = ref<ChatMsg[]>([
  { role: 'bot', text: '你好！告诉我你想学什么，我会为你生成一条个性化的学习路径 🌱' },
  { role: 'bot', text: '例如：「我想从零学 Transformer 工程化」或「我想掌握 RAG 系统设计」' },
])
const chatInput = ref('')
const aiMsgs = ref<ChatMsg[]>([
  { role: 'bot', text: '已同步学习上下文。你可以让我根据当前节点生成支线、测试题或一页式总结。' },
  { role: 'bot', text: '如果想快速扩展主线，直接按 Alt+I 即可唤出小型支线框。' },
])
const aiInput = ref('')
const isAiTyping = ref(false)

// ── 学习内容视图 ──
const studyContent = ref({
  title: 'Group Query Attention (GQA) 深度解析',
  duration: '预计 2 小时',
  sections: [
    { title: '1. 背景与动机', content: '标准的 Multi-Head Attention (MHA) 在推理时需要缓存所有 Key 和 Value 矩阵，随着序列长度和批次增大，KV Cache 的显存占用成为主要瓶颈。Group Query Attention (GQA) 通过将多个查询头共享少量 KV 头，在不显著损失质量的前提下大幅降低了显存压力。' },
    { title: '2. 核心原理', content: '设查询头数为 h，KV 头数为 g（g ≤ h），当 g=1 时退化为 MQA，当 g=h 时等价于 MHA。LLaMA3 采用 GQA with g=8。' },
    { title: '3. 实验结果', content: '在 LLaMA-7B 规模上，GQA (g=8) 相比 MHA 推理吞吐提升约 2.3×，MMLU 基准下降不超过 0.5%。KV Cache 显存从 48GB 降至 6GB。' },
  ],
  prevNode: { id: 'attention', label: 'Attention' },
  nextNode: { id: 'flash', label: 'FlashAttention' },
})

// ── 热力图数据 ──
const heatmapData = Array.from({ length: 30 }, (_, i) => {
  const v = Math.random()
  return v < 0.3 ? 0 : v < 0.5 ? 1 : v < 0.7 ? 2 : v < 0.85 ? 3 : 4
})

// ── 方法 ──
function switchPath(p: typeof paths.value[0]) {
  paths.value.forEach(x => x.active = false)
  p.active = true
  activePath.value = p
  ui.toast(`已切换到 ${p.name} 路线`, 'success')
}

function clickNode(node: TreeNode, event: MouseEvent) {
  if (node.status === 'locked') {
    ui.toast('🔒 请先完成前置节点', 'info')
    return
  }
  focusedNodeId.value = node.id
  previewNode.value = node
  previewVisible.value = true
  contextMenuVisible.value = false
}

function rightClickNode(node: TreeNode, event: MouseEvent) {
  event.preventDefault()
  if (node.status === 'locked') return
  contextMenuNode.value = node
  contextMenuPos.value = { x: event.offsetX + 10, y: event.offsetY + 10 }
  contextMenuVisible.value = true
  previewVisible.value = false
}

function closePreview() { previewVisible.value = false }
function closeContextMenu() { contextMenuVisible.value = false }

function enterStudy(node: TreeNode) {
  if (node.status === 'locked') { ui.toast('🔒 请先完成前置节点', 'info'); return }
  studyContent.value.title = node.desc || node.label
  view.value = 'study'
  studyMode.value = true
  previewVisible.value = false
  ui.toast(`开始学习：${node.label}`, 'success')
}

function exitStudy() {
  view.value = 'tree'
  studyMode.value = false
}

function sendChat() {
  if (!chatInput.value.trim()) return
  const msg = chatInput.value.trim()
  chatMsgs.value.push({ role: 'user', text: msg })
  chatInput.value = ''
  isAiTyping.value = true
  setTimeout(() => {
    chatMsgs.value.push({ role: 'bot', text: `好的！我已为你生成「${msg}」的学习路径。路径包含 8 个阶段，预计 10 周完成。点击下方按钮查看知识树 🌳` })
    isAiTyping.value = false
    setTimeout(() => { view.value = 'tree' }, 1200)
  }, 1500)
}

function sendAi() {
  if (!aiInput.value.trim()) return
  const msg = aiInput.value.trim()
  aiMsgs.value.push({ role: 'user', text: msg })
  aiInput.value = ''
  isAiTyping.value = true
  setTimeout(() => {
    aiMsgs.value.push({ role: 'bot', text: `关于「${focusedNode.value?.label || '当前节点'}」：${msg}。这是一个很好的问题，让我为你详细解释...` })
    isAiTyping.value = false
  }, 1200)
}

function generateBranch() {
  if (!contextMenuNode.value) return
  ui.toast(`✨ 正在为「${contextMenuNode.value.label}」生成新支线...`, 'success')
  contextMenuVisible.value = false
}

function getNodeColor(status: string) {
  if (status === 'done') return '#26a07b'
  if (status === 'active') return '#d4844a'
  return '#3a3630'
}
function getNodeTextColor(status: string) {
  if (status === 'locked') return '#6b6560'
  return '#fff'
}
function getEdgeColor(fromId: string, toId: string) {
  const from = treeNodes.find(n => n.id === fromId)
  const to = treeNodes.find(n => n.id === toId)
  if (!from || !to) return '#3a3630'
  if (from.status === 'done' && to.status !== 'locked') return 'rgba(38,160,123,.6)'
  if (from.status === 'active' || to.status === 'active') return 'rgba(212,132,74,.5)'
  return '#2a2520'
}

// ── 热力图颜色 ──
function heatColor(v: number) {
  if (v === 0) return 'var(--s2)'
  if (v === 1) return 'rgba(212,132,74,.2)'
  if (v === 2) return 'rgba(212,132,74,.45)'
  if (v === 3) return 'rgba(212,132,74,.7)'
  return 'var(--amber)'
}
</script>

<template>
  <div id="page-learn" class="page on" :class="{ 'study-mode': studyMode }">
    <!-- ── 左侧边栏 ── -->
    <div class="learn-sidebar" :class="{ collapsed: sidebarCollapsed }">
      <div class="learn-sb-head">
        <!-- 概览头部 -->
        <div v-if="!studyMode" class="learn-sb-hero">
          <div class="learn-sb-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M12 4C9.4 4 7.2 5.9 6.7 8.4C4.9 9 3.8 10.4 3.8 12.1C3.8 14.5 5.8 16.3 8.3 16.3H10.9V13.1H9.2L12 7.8L14.8 13.1H13.1V16.3H15.7C18.2 16.3 20.2 14.5 20.2 12.1C20.2 10.4 19.1 9 17.3 8.4C16.8 5.9 14.6 4 12 4Z" fill="currentColor" opacity=".92"/>
              <path d="M12 16.3V20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="learn-sb-slogan">每根知识的枝条，都通向更高的天空</div>
        </div>
        <!-- 学习模式头部 -->
        <div v-if="studyMode" class="learn-study-head">
          <div class="learn-sb-kicker">当前学习目标</div>
          <div class="learn-study-goal">{{ activePath.name }}</div>
        </div>
      </div>

      <div class="learn-sb-main">
        <!-- 概览：学习路径列表 -->
        <div v-if="!studyMode" class="learn-sidebar-overview">
          <div class="learn-path-stack">
            <div v-for="p in paths" :key="p.id"
                 class="learn-path-card" :class="{ active: p.active }"
                 @click="switchPath(p)">
              <div class="learn-path-name">{{ p.name }}</div>
              <div class="learn-path-meta">{{ p.meta }}</div>
              <div class="learn-path-progress">
                <span :style="{ width: p.progress + '%', background: p.color }"></span>
              </div>
              <div class="learn-path-value">{{ p.progress }}%{{ p.active ? ' · 预计还需 3.4 周' : '' }}</div>
            </div>
          </div>
          <button class="btn btn-p btn-sm learn-side-btn" @click="view = 'chat'">✦ 新建目标</button>
        </div>

        <!-- 学习模式：迷你树 + 继续学习 -->
        <div v-if="studyMode" class="learn-sidebar-study">
          <div class="learn-side-tree-card">
            <div class="learn-side-label">树状图</div>
            <svg viewBox="-120 -120 240 240" style="width:100%; height:120px">
              <g v-for="e in treeEdges" :key="e.from+e.to">
                <line
                  :x1="(treeNodes.find(n=>n.id===e.from)?.x || 0) * 0.4"
                  :y1="(treeNodes.find(n=>n.id===e.from)?.y || 0) * 0.4"
                  :x2="(treeNodes.find(n=>n.id===e.to)?.x || 0) * 0.4"
                  :y2="(treeNodes.find(n=>n.id===e.to)?.y || 0) * 0.4"
                  :stroke="getEdgeColor(e.from, e.to)" stroke-width=".8" />
              </g>
              <g v-for="n in treeNodes" :key="n.id">
                <circle :cx="n.x * 0.4" :cy="n.y * 0.4" r="6"
                        :fill="getNodeColor(n.status)"
                        :stroke="n.id === focusedNodeId ? 'var(--amber)' : 'transparent'"
                        stroke-width="1.5" />
              </g>
            </svg>
          </div>
          <div class="learn-continue-panel">
            <div class="learn-side-label">继续学习</div>
            <div v-for="n in treeNodes.filter(x => x.status === 'active').slice(0,3)" :key="n.id"
                 class="learn-continue-item" @click="enterStudy(n)">
              <div class="learn-continue-dot" style="background:var(--amber)"></div>
              <div>
                <div style="font-size:11px; font-weight:500; color:var(--tx)">{{ n.label }}</div>
                <div style="font-size:10px; color:var(--tx3)">{{ n.duration }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 热力图 -->
      <div v-if="!studyMode" class="learn-sb-bottom">
        <div class="learn-side-label" style="margin-bottom:12px">本月打卡</div>
        <div class="learn-heatmap">
          <div v-for="(v, i) in heatmapData" :key="i"
               class="learn-heat-cell" :style="{ background: heatColor(v) }" :title="`第${i+1}天`"></div>
        </div>
        <div class="learn-heat-legend">
          <span>少</span>
          <div class="learn-heat-legend-scale">
            <span v-for="l in [0,1,2,3,4]" :key="l" :style="{ background: heatColor(l) }"></span>
          </div>
          <span>多</span>
        </div>
        <div class="learn-streak">
          <span>🔥</span>
          <span>连续{{ streakDays }}天打卡</span>
        </div>
      </div>
    </div>

    <!-- 侧边栏折叠按钮 -->
    <button class="learn-expand-strip" :class="{ 'sb-collapsed': sidebarCollapsed }"
            @click="sidebarCollapsed = !sidebarCollapsed" title="展开或收起学习树侧栏">
      <svg viewBox="0 0 16 16" fill="none">
        <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>

    <!-- ── 主内容区 ── -->
    <div class="learn-main">
      <!-- 聊天视图 -->
      <div v-if="view === 'chat'" class="learn-chat-view">
        <div class="learn-chat-hero">
          <div class="mark">✦</div>
          <div style="font-size:22px; font-weight:700; color:var(--tx); margin-bottom:8px">告诉我你想学什么</div>
          <div style="font-size:13px; color:var(--tx2); max-width:440px; margin:0 auto">
            描述你的学习目标，AI 会为你生成个性化的知识树学习路径
          </div>
        </div>
        <div class="learn-chat-msgs">
          <div v-for="(m, i) in chatMsgs" :key="i"
               class="learn-chat-msg" :class="m.role">{{ m.text }}</div>
          <div v-if="isAiTyping" class="learn-chat-msg bot" style="opacity:.6">
            <span class="typing-dots">···</span>
          </div>
        </div>
        <div class="learn-chat-input">
          <input class="fi" v-model="chatInput" placeholder="例：我想从零学 Transformer 工程化..."
                 style="flex:1" @keydown.enter="sendChat()" />
          <button class="btn btn-p btn-sm" @click="sendChat()">发送</button>
        </div>
        <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap">
          <button class="btn btn-g btn-xs" @click="chatInput = 'LLM 从零到实践'">LLM 从零到实践</button>
          <button class="btn btn-g btn-xs" @click="chatInput = 'RAG 系统工程师'">RAG 系统工程师</button>
          <button class="btn btn-g btn-xs" @click="chatInput = '强化学习入门'">强化学习入门</button>
          <button class="btn btn-g btn-xs" @click="chatInput = 'AI Agent 开发'">AI Agent 开发</button>
        </div>
      </div>

      <!-- 知识树视图 -->
      <div v-if="view === 'tree'" class="learn-tree-view">
        <div class="learn-canvas-shell">
          <div class="learn-canvas-head">
            <div class="learn-tree-title">{{ activePath.name }}</div>
            <div style="display:flex; gap:8px; align-items:center">
              <span style="font-size:11px; color:var(--tx3)">{{ activePath.progress }}% 完成</span>
              <button class="btn btn-g btn-xs" @click="view = 'chat'">✦ 新建路径</button>
            </div>
          </div>
          <div class="learn-canvas-wrap" @click.self="closePreview(); closeContextMenu()">
            <!-- SVG 知识树 -->
            <svg viewBox="-520 -420 1040 900" preserveAspectRatio="xMidYMid meet" style="width:100%; height:100%">
              <defs>
                <radialGradient id="ltG" cx="50%" cy="0%" r="85%">
                  <stop offset="0%" stop-color="rgba(212,132,74,.08)"/>
                  <stop offset="100%" stop-color="rgba(15,14,12,0)"/>
                </radialGradient>
                <marker id="arrow" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                  <path d="M0,0 L0,6 L6,3 z" fill="rgba(212,132,74,.4)"/>
                </marker>
              </defs>
              <rect x="-1400" y="-1400" width="2800" height="2800" fill="url(#ltG)"/>
              <!-- 边 -->
              <g v-for="e in treeEdges" :key="e.from+e.to">
                <line
                  :x1="treeNodes.find(n=>n.id===e.from)?.x || 0"
                  :y1="treeNodes.find(n=>n.id===e.from)?.y || 0"
                  :x2="treeNodes.find(n=>n.id===e.to)?.x || 0"
                  :y2="treeNodes.find(n=>n.id===e.to)?.y || 0"
                  :stroke="getEdgeColor(e.from, e.to)"
                  stroke-width="1.5"
                  stroke-dasharray="none" />
              </g>
              <!-- 节点 -->
              <g v-for="n in treeNodes" :key="n.id"
                 style="cursor:pointer"
                 @click.stop="clickNode(n, $event)"
                 @contextmenu.stop="rightClickNode(n, $event)">
                <circle :cx="n.x" :cy="n.y" r="32"
                        :fill="getNodeColor(n.status)"
                        :stroke="n.id === focusedNodeId ? 'var(--amber)' : 'rgba(255,255,255,.06)'"
                        :stroke-width="n.id === focusedNodeId ? '2.5' : '1'"
                        :opacity="n.status === 'locked' ? 0.5 : 1" />
                <text :x="n.x" :y="n.y - 4" text-anchor="middle"
                      :fill="getNodeTextColor(n.status)"
                      font-size="10" font-weight="600" font-family="DM Sans, sans-serif">
                  {{ n.label.length > 6 ? n.label.slice(0,5) + '…' : n.label }}
                </text>
                <text :x="n.x" :y="n.y + 10" text-anchor="middle"
                      :fill="n.status === 'done' ? 'rgba(255,255,255,.7)' : n.status === 'active' ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.3)'"
                      font-size="9" font-family="DM Sans, sans-serif">
                  {{ n.status === 'done' ? '✓ 已完成' : n.status === 'active' ? '▶ 进行中' : '🔒 锁定' }}
                </text>
              </g>
            </svg>

            <!-- 节点预览卡 -->
            <div v-if="previewVisible && previewNode"
                 class="learn-preview"
                 :style="{ left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }">
              <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px">
                <span class="tag" :class="previewNode.status === 'done' ? 't-gn' : previewNode.status === 'active' ? 't-am' : ''">
                  {{ previewNode.status === 'done' ? '✓ 已完成' : previewNode.status === 'active' ? '▶ 进行中' : '🔒 锁定' }}
                </span>
                <button style="background:none; border:none; color:var(--tx3); cursor:pointer; font-size:14px" @click="closePreview()">✕</button>
              </div>
              <div style="font-size:15px; font-weight:700; color:var(--tx); margin-bottom:6px">{{ previewNode.label }}</div>
              <div style="font-size:12px; color:var(--tx2); margin-bottom:10px; line-height:1.6">{{ previewNode.desc }}</div>
              <div style="font-size:11px; color:var(--tx3); margin-bottom:12px">⏱ {{ previewNode.duration }}</div>
              <div style="display:flex; gap:8px">
                <button class="btn btn-p btn-sm" style="flex:1" @click="enterStudy(previewNode)">开始学习</button>
                <button class="btn btn-g btn-sm" @click="ui.toast('已添加到稍后学习', 'success')">🕒 稍后</button>
              </div>
            </div>

            <!-- 右键菜单 -->
            <div v-if="contextMenuVisible && contextMenuNode"
                 class="learn-context-menu"
                 :style="{ left: contextMenuPos.x + 'px', top: contextMenuPos.y + 'px' }">
              <div class="learn-context-caption">{{ contextMenuNode.label }}</div>
              <div class="learn-context-action" @click="generateBranch()">
                <span>🌿</span><span>生成新支线</span>
              </div>
              <div class="learn-context-action" @click="ui.toast('已添加到稍后学习', 'success'); closeContextMenu()">
                <span>🕒</span><span>稍后学习</span>
              </div>
              <div class="learn-context-action" @click="enterStudy(contextMenuNode); closeContextMenu()">
                <span>▶</span><span>开始学习</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 学习内容视图 -->
      <div v-if="view === 'study'" class="learn-study-view">
        <div class="learn-study-shell">
          <button class="btn btn-g btn-xs" style="margin-bottom:16px" @click="exitStudy()">← 返回知识树</button>
          <div class="learn-study-title">{{ studyContent.title }}</div>
          <div class="learn-study-meta">
            <span>⏱ {{ studyContent.duration }}</span>
            <span class="tag t-am">进行中</span>
          </div>
          <div class="learn-study-richtext">
            <div v-for="s in studyContent.sections" :key="s.title">
              <h2>{{ s.title }}</h2>
              <p>{{ s.content }}</p>
            </div>
          </div>
          <div class="learn-study-footer-nav">
            <button class="btn btn-g btn-sm" @click="ui.toast('已返回上一节点', 'info')">
              ← {{ studyContent.prevNode.label }}
            </button>
            <button class="btn btn-p btn-sm learn-study-next-btn" @click="ui.toast('已标记完成，进入下一节点', 'success')">
              {{ studyContent.nextNode.label }} → 标记完成
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 右侧 AI 助手 ── -->
    <div class="learn-ai-side" :class="{ collapsed: aiSideCollapsed }">
      <div class="learn-ai-head">
        <div class="learn-ai-head-top">
          <div class="learn-ai-title">
            <strong>✦ 学习助手</strong>
            <span>可基于当前节点继续提问、生成摘要、转成测试题。</span>
          </div>
          <button class="learn-ai-toggle-mini" @click="aiSideCollapsed = true" title="收起学习助手">
            <svg viewBox="0 0 16 16" fill="none">
              <path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
        <div v-if="focusedNode" style="padding:8px 16px; background:rgba(212,132,74,.06); border-bottom:.5px solid var(--bd); font-size:11px; color:var(--tx3)">
          当前节点：<strong style="color:var(--amber)">{{ focusedNode.label }}</strong>
        </div>
      </div>
      <div class="ai-chat-msgs">
        <div v-for="(m, i) in aiMsgs" :key="i"
             class="ai-msg" :class="m.role">{{ m.text }}</div>
        <div v-if="isAiTyping" class="ai-msg bot" style="opacity:.6">···</div>
      </div>
      <div class="learn-ai-quick">
        <button class="btn btn-g btn-xs" @click="aiMsgs.push({ role: 'bot', text: '当前节点「' + (focusedNode?.label || 'GQA') + '」摘要：这是一个关键的注意力机制优化技术...' })">当前节点摘要</button>
        <button class="btn btn-g btn-xs" @click="ui.toast('已生成 5 道随堂测试题', 'success')">生成测试</button>
        <button class="btn btn-g btn-xs" @click="ui.toast('正在生成支线...', 'info')">扩展支线</button>
      </div>
      <div class="ai-input-wrap">
        <input class="fi" v-model="aiInput" placeholder="提问当前学习节点..."
               style="font-size:11px" @keydown.enter="sendAi()" />
        <button class="btn btn-p btn-xs" @click="sendAi()">发送</button>
      </div>
    </div>

    <!-- AI 助手展开按钮 -->
    <button v-if="aiSideCollapsed" class="learn-ai-expand-strip"
            @click="aiSideCollapsed = false" title="展开学习助手">
      <svg viewBox="0 0 16 16" fill="none">
        <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>
  </div>
</template>

<style scoped>
/* ── 整体布局 ── */
#page-learn {
  flex-direction: row;
  overflow: hidden;
  position: relative;
  background: linear-gradient(180deg, #0f0e0c 0%, #12100e 100%);
}

/* ── 左侧边栏 ── */
.learn-sidebar {
  width: 224px;
  min-width: 180px;
  background: #171513;
  border-right: .5px solid var(--bd);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  transition: width .2s, opacity .2s, border-color .2s;
  overflow: hidden;
  position: relative;
  z-index: 2;
}
.learn-sidebar.collapsed { width: 0 !important; min-width: 0; opacity: 0; border-right-color: transparent; }
.learn-sb-head { padding: 14px 14px 10px; flex-shrink: 0; }
.learn-sb-hero { display: flex; align-items: flex-start; gap: 10px; }
.learn-sb-icon {
  width: 34px; height: 34px; min-width: 34px; border-radius: 10px;
  background: var(--ad); border: .5px solid rgba(212,132,74,.32);
  display: flex; align-items: center; justify-content: center;
  color: var(--al); flex-shrink: 0;
}
.learn-sb-slogan { font-size: 13.5px; line-height: 1.75; color: #fff; padding-top: 2px; }
.learn-study-head { padding: 4px 0; }
.learn-sb-kicker { font-size: 9px; color: var(--tx3); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
.learn-study-goal { font-size: 13px; font-weight: 600; color: var(--tx); }
.learn-sb-main { flex: 1; overflow-y: auto; padding: 0 12px; }
.learn-path-stack { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.learn-path-card {
  padding: 10px 12px; border-radius: 12px; background: var(--s1);
  border: .5px solid var(--bd); cursor: pointer; transition: all .18s;
}
.learn-path-card:hover { border-color: var(--bd2); background: rgba(255,255,255,.02); }
.learn-path-card.active { border-color: rgba(212,132,74,.55); background: rgba(212,132,74,.08); }
.learn-path-name { font-size: 12px; font-weight: 600; color: var(--tx); margin-bottom: 3px; }
.learn-path-meta { font-size: 10px; color: var(--tx3); margin-bottom: 6px; }
.learn-path-progress { height: 3px; background: var(--s3); border-radius: 2px; overflow: hidden; margin-bottom: 4px; }
.learn-path-progress span { display: block; height: 100%; border-radius: 2px; }
.learn-path-value { font-size: 10px; color: var(--tx3); }
.learn-side-btn { width: 100%; justify-content: center; margin-bottom: 14px; }
.learn-side-tree-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; padding: 10px; margin-bottom: 10px; }
.learn-side-label { font-size: 9px; color: var(--tx3); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 8px; }
.learn-continue-item { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: .5px solid var(--bd); cursor: pointer; }
.learn-continue-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.learn-sb-bottom { padding: 12px 14px 16px; border-top: .5px solid var(--bd); flex-shrink: 0; }
.learn-heatmap { display: grid; grid-template-columns: repeat(10, 1fr); gap: 3px; margin-bottom: 6px; }
.learn-heat-cell { aspect-ratio: 1; border-radius: 2px; }
.learn-heat-legend { display: flex; align-items: center; gap: 6px; font-size: 9px; color: var(--tx3); margin-bottom: 8px; }
.learn-heat-legend-scale { display: flex; gap: 2px; }
.learn-heat-legend-scale span { width: 10px; height: 10px; border-radius: 2px; display: block; }
.learn-streak { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--tx2); }

/* ── 折叠按钮 ── */
.learn-expand-strip {
  width: 16px; height: 56px; background: var(--s2); border: .5px solid var(--bd);
  border-left: none; border-radius: 0 6px 6px 0; display: flex; align-items: center;
  justify-content: center; cursor: pointer; color: var(--tx3); flex-shrink: 0;
  transition: all .15s; z-index: 10;
}
.learn-expand-strip.sb-collapsed svg { transform: rotate(180deg); }
.learn-expand-strip:hover { background: var(--s3); color: var(--tx); }
.learn-expand-strip svg { width: 12px; height: 12px; }

/* ── 主内容区 ── */
.learn-main {
  flex: 1; display: flex; flex-direction: column; overflow: hidden;
  min-width: 0; position: relative;
  background: radial-gradient(circle at top, rgba(212,132,74,.08), transparent 36%);
}

/* ── 聊天视图 ── */
.learn-chat-view {
  flex: 1; display: flex; flex-direction: column;
  padding: 24px; max-width: 760px; margin: 0 auto; width: 100%;
}
.learn-chat-hero { text-align: center; padding: 32px 0 24px; }
.learn-chat-hero .mark {
  width: 64px; height: 64px; border-radius: 20px;
  background: rgba(212,132,74,.12); border: .5px solid rgba(212,132,74,.35);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 28px; color: var(--al); margin-bottom: 14px;
}
.learn-chat-msgs { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding-right: 4px; }
.learn-chat-msg { max-width: 78%; padding: 12px 14px; border-radius: 14px; font-size: 12px; line-height: 1.7; }
.learn-chat-msg.user { margin-left: auto; background: var(--ad); color: var(--al); border-bottom-right-radius: 4px; }
.learn-chat-msg.bot { background: var(--s2); color: var(--tx2); border-bottom-left-radius: 4px; }
.learn-chat-input { display: flex; gap: 10px; padding: 16px 0 0; border-top: .5px solid var(--bd); }
.typing-dots { animation: blink 1s infinite; }
@keyframes blink { 0%,100% { opacity: .3 } 50% { opacity: 1 } }

/* ── 知识树视图 ── */
.learn-tree-view { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.learn-canvas-shell { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.learn-canvas-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 16px; border-bottom: .5px solid var(--bd); flex-shrink: 0;
}
.learn-tree-title { font-size: 15px; font-weight: 700; color: var(--tx); }
.learn-canvas-wrap { flex: 1; position: relative; overflow: hidden; }
.learn-canvas-wrap svg { position: absolute; inset: 0; }

/* ── 节点预览 ── */
.learn-preview {
  position: absolute; z-index: 20;
  background: rgba(22,20,18,.96); border: .5px solid rgba(212,132,74,.4);
  border-radius: 14px; padding: 14px 16px; width: 240px;
  backdrop-filter: blur(12px); box-shadow: 0 8px 32px rgba(0,0,0,.5);
}
.learn-context-menu {
  position: absolute; z-index: 30;
  background: rgba(22,20,18,.98); border: .5px solid var(--bd2);
  border-radius: 10px; padding: 6px; min-width: 160px;
  box-shadow: 0 8px 24px rgba(0,0,0,.5); backdrop-filter: blur(12px);
}
.learn-context-caption { font-size: 10px; color: var(--tx3); padding: 4px 8px; margin-bottom: 4px; }
.learn-context-action {
  display: flex; align-items: center; gap: 8px; padding: 7px 10px;
  border-radius: 6px; font-size: 12px; color: var(--tx2); cursor: pointer; transition: background .12s;
}
.learn-context-action:hover { background: var(--s2); color: var(--tx); }

/* ── 学习内容视图 ── */
.learn-study-view { flex: 1; overflow-y: auto; padding: 0; }
.learn-study-shell { max-width: 720px; margin: 0 auto; padding: 28px 24px 48px; }
.learn-study-title { font-size: 26px; font-weight: 700; color: var(--tx); line-height: 1.3; margin-bottom: 10px; }
.learn-study-meta { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; font-size: 12px; color: var(--tx3); }
.learn-study-richtext { font-size: 13px; color: var(--tx2); line-height: 1.9; }
.learn-study-richtext h2 { font-size: 16px; font-weight: 700; color: var(--tx); margin: 22px 0 10px; }
.learn-study-richtext p { margin-bottom: 14px; }
.learn-study-footer-nav { display: flex; align-items: center; justify-content: space-between; margin-top: 32px; padding-top: 20px; border-top: .5px solid var(--bd); gap: 12px; }
.learn-study-next-btn { margin-left: auto; }

/* ── AI 助手侧边栏 ── */
.learn-ai-side {
  width: 260px; flex-shrink: 0; border-left: .5px solid var(--bd);
  display: flex; flex-direction: column; overflow: hidden;
  transition: width .2s, opacity .2s;
}
.learn-ai-side.collapsed { width: 0; opacity: 0; border-left-color: transparent; }
.learn-ai-head { flex-shrink: 0; border-bottom: .5px solid var(--bd); }
.learn-ai-head-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 12px 14px; }
.learn-ai-title strong { display: block; font-size: 12px; color: var(--tx); margin-bottom: 3px; }
.learn-ai-title span { font-size: 10px; color: var(--tx3); line-height: 1.5; }
.learn-ai-toggle-mini {
  background: none; border: .5px solid var(--bd); border-radius: 5px;
  color: var(--tx3); width: 24px; height: 24px; display: flex; align-items: center;
  justify-content: center; cursor: pointer; flex-shrink: 0;
}
.learn-ai-toggle-mini svg { width: 12px; height: 12px; }
.ai-chat-msgs { flex: 1; overflow-y: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.ai-msg { padding: 10px 12px; border-radius: 10px; font-size: 11px; line-height: 1.7; max-width: 90%; }
.ai-msg.bot { background: var(--s2); color: var(--tx2); }
.ai-msg.user { margin-left: auto; background: var(--ad); color: var(--al); }
.learn-ai-quick { display: flex; gap: 6px; padding: 8px 14px; flex-wrap: wrap; border-top: .5px solid var(--bd); }
.ai-input-wrap { display: flex; gap: 8px; padding: 10px 14px; border-top: .5px solid var(--bd); flex-shrink: 0; }
.learn-ai-expand-strip {
  position: absolute; right: 0; top: 50%; transform: translateY(-50%);
  width: 16px; height: 56px; background: var(--s2); border: .5px solid var(--bd);
  border-right: none; border-radius: 6px 0 0 6px; display: flex; align-items: center;
  justify-content: center; cursor: pointer; color: var(--tx3); z-index: 10;
}
.learn-ai-expand-strip svg { width: 12px; height: 12px; }
</style>
