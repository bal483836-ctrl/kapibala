<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()

// ─── 搜索状态 ───────────────────────────────────────────────
type SearchMode = 'kw' | 'ai'
type ContentTab = 'all' | 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'tool'
type SortType = '综合' | '最新' | '收藏最多' | '热度最高'

const query = ref((route.query.q as string) || '')
const inputVal = ref(query.value)
const mode = ref<SearchMode>((route.query.mode as SearchMode) || 'kw')
const contentTab = ref<ContentTab>((route.query.tab as ContentTab) || 'all')
const sort = ref<SortType>('综合')
const loading = ref(false)
const aiLoading = ref(false)
const aiDone = ref(false)

// ─── AI 流式输出 ─────────────────────────────────────────────
const aiAnswer = ref('')
const aiTypingIndex = ref(0)
const followInput = ref('')
const followInputEl = ref<HTMLInputElement | null>(null)

// ─── 搜索结果数据 ─────────────────────────────────────────────
interface SearchResult {
  id: string
  type: ContentTab
  title: string
  excerpt?: string
  author: string
  date: string
  views: number
  likes: number
  comments?: number
  tags: string[]
  icon?: string
  downloads?: number
  price?: string
  // AI 模式右侧卡片专用
  srcIcon?: string   // 来源图标文字（如 "K"）
  srcColor?: string  // 来源图标背景色
  srcName?: string   // 来源名称
  cover?: string     // 封面图渐变色（CSS gradient 或 url）
}

const allResults = ref<SearchResult[]>([])
const relatedKeywords = ref<string[]>([])

// ─── 分类 Tab 配置 ─────────────────────────────────────────────
const contentTabs: { key: ContentTab; label: string }[] = [
  { key: 'all',     label: '全部'   },
  { key: 'post',    label: '帖子'   },
  { key: 'video',   label: '视频'   },
  { key: 'model',   label: '模型'   },
  { key: 'dataset', label: '数据集' },
  { key: 'skill',   label: 'Skills' },
  { key: 'mcp',     label: 'MCP'    },
  { key: 'tool',    label: '工具'   },
]

const sortOptions: SortType[] = ['综合', '最新', '收藏最多', '热度最高']

// ─── 过滤结果 ───────────────────────────────────────────────────
const filteredResults = computed(() => {
  let list = contentTab.value === 'all'
    ? allResults.value
    : allResults.value.filter(r => r.type === contentTab.value)
  if (sort.value === '最新') list = [...list].sort((a, b) => b.date.localeCompare(a.date))
  else if (sort.value === '收藏最多') list = [...list].sort((a, b) => b.likes - a.likes)
  else if (sort.value === '热度最高') list = [...list].sort((a, b) => b.views - a.views)
  return list
})

function tabCount(key: ContentTab) {
  if (key === 'all') return allResults.value.length
  return allResults.value.filter(r => r.type === key).length
}

// ─── 模拟数据 ────────────────────────────────────────────────
function buildMockResults(q: string): SearchResult[] {
  const kw = q || 'AI'
  const srcColors = ['#5a9fd4','#d4844a','#4a9d6f','#9d4a8a','#4a6d9d','#9d8a4a']
  return [
    { id:'1', type:'post', title:`从零实现 ${kw} 架构：深度解析与工程实践`, excerpt:`本文从数学推导出发，逐步实现 ${kw} 的核心机制，结合工程实践给出完整代码实现。涵盖原理、代码、调优三个维度，适合有一定基础的开发者阅读。`, author:'deeplearner_zh', date:'2026-04-15', views:24300, likes:891, comments:128, tags:[kw,'PyTorch','深度学习'], srcIcon:'D', srcColor:srcColors[0], srcName:'deeplearner_zh', cover:'linear-gradient(135deg,#1a2a4a 0%,#2d4a7a 100%)' },
    { id:'2', type:'post', title:`${kw} 系统从 Naive 到 Advanced：完整实战指南`, excerpt:`详细讲解如何将一个简单的 ${kw} 系统逐步升级为生产级方案，包含多路召回、重排序、评估体系等关键环节。`, author:'rag_master', date:'2026-04-12', views:18200, likes:1024, comments:87, tags:[kw,'LangChain','RAG'], srcIcon:'R', srcColor:srcColors[1], srcName:'rag_master', cover:'linear-gradient(135deg,#3a1a0a 0%,#7a3a1a 100%)' },
    { id:'3', type:'post', title:`${kw} 微调实战：LoRA 与全量微调对比`, excerpt:`系统对比 LoRA、QLoRA、全量微调在不同场景下的效果差异，给出选型建议和最佳实践。`, author:'finetune_lab', date:'2026-04-10', views:31100, likes:342, comments:45, tags:['LoRA','微调',kw], srcIcon:'F', srcColor:srcColors[2], srcName:'finetune_lab', cover:'linear-gradient(135deg,#0a2a1a 0%,#1a5a3a 100%)' },
    { id:'4', type:'video', title:`【视频教程】${kw} 原理精讲 + 代码实战（3小时完整版）`, excerpt:`从基础概念到工程落地，3小时带你彻底搞懂 ${kw}，包含完整可运行代码。`, author:'ai_teacher', date:'2026-04-08', views:52000, likes:2100, comments:340, tags:[kw,'视频教程','入门'], srcIcon:'A', srcColor:srcColors[3], srcName:'ai_teacher', cover:'linear-gradient(135deg,#2a0a3a 0%,#5a1a7a 100%)' },
    { id:'5', type:'video', title:`${kw} 最新进展：2026年技术综述`, excerpt:`梳理 ${kw} 领域2026年最重要的技术突破和研究方向，适合快速了解前沿动态。`, author:'research_weekly', date:'2026-04-05', views:16800, likes:780, comments:92, tags:[kw,'综述','前沿'], srcIcon:'R', srcColor:srcColors[4], srcName:'research_weekly', cover:'linear-gradient(135deg,#0a1a3a 0%,#1a3a6a 100%)' },
    { id:'6', type:'model', title:`${kw}-7B-Instruct`, excerpt:`基于 ${kw} 架构的7B指令微调模型，在中文理解和代码生成任务上表现优异。`, author:'model_hub', date:'2026-03-28', views:8900, likes:456, downloads:12400, tags:[kw,'7B','指令微调'], icon:'🤖', srcIcon:'M', srcColor:srcColors[5], srcName:'model_hub', cover:'linear-gradient(135deg,#2a2a0a 0%,#5a5a1a 100%)' },
    { id:'7', type:'model', title:`${kw}-Vision-13B`, excerpt:`多模态视觉语言模型，支持图文理解、OCR、图表分析等任务。`, author:'vision_lab', date:'2026-03-20', views:6700, likes:312, downloads:8900, tags:[kw,'Vision','多模态'], icon:'🤖', srcIcon:'V', srcColor:srcColors[0], srcName:'vision_lab', cover:'linear-gradient(135deg,#1a2a3a 0%,#2a4a6a 100%)' },
    { id:'8', type:'dataset', title:`${kw}-SFT-500K 中文指令数据集`, excerpt:`50万条高质量中文指令微调数据，覆盖对话、推理、代码、数学等多个领域。`, author:'data_lab', date:'2026-03-15', views:4200, likes:269, downloads:12400, tags:[kw,'SFT','中文'], icon:'📦', srcIcon:'D', srcColor:srcColors[1], srcName:'data_lab', cover:'linear-gradient(135deg,#3a1a1a 0%,#6a2a2a 100%)' },
    { id:'9', type:'dataset', title:`${kw}-Preference-200K 偏好数据集`, excerpt:`20万对人类偏好标注数据，适用于 RLHF/DPO 对齐训练。`, author:'align_lab', date:'2026-03-10', views:3100, likes:145, downloads:8100, tags:[kw,'RLHF','DPO'], icon:'📦', srcIcon:'A', srcColor:srcColors[2], srcName:'align_lab', cover:'linear-gradient(135deg,#0a2a2a 0%,#1a5a5a 100%)' },
    { id:'10', type:'skill', title:`${kw}-RAG-Builder`, excerpt:`一键搭建基于 ${kw} 的 RAG 流水线，含多路召回和重排序，支持私有化部署。`, author:'skill_team', date:'2026-04-01', views:5600, likes:3100, downloads:4200, tags:[kw,'RAG','Skill'], icon:'✨', srcIcon:'S', srcColor:srcColors[3], srcName:'skill_team', cover:'linear-gradient(135deg,#2a1a3a 0%,#4a2a6a 100%)' },
    { id:'11', type:'skill', title:`${kw}-Agent-Framework`, excerpt:`多工具 Agent 框架，支持规划-反思循环，内置 ${kw} 工具调用能力。`, author:'agent_lab', date:'2026-03-25', views:4800, likes:2900, downloads:3800, tags:[kw,'Agent','ReAct'], icon:'✨', srcIcon:'A', srcColor:srcColors[4], srcName:'agent_lab', cover:'linear-gradient(135deg,#0a2a1a 0%,#1a4a3a 100%)' },
    { id:'12', type:'mcp', title:`${kw}-Search MCP`, excerpt:`接入 ${kw} 能力的智能搜索 MCP 服务，支持语义检索和实时问答。`, author:'mcp_team', date:'2026-04-02', views:3400, likes:890, downloads:2100, tags:[kw,'MCP','搜索'], icon:'🔌', srcIcon:'M', srcColor:srcColors[5], srcName:'mcp_team', cover:'linear-gradient(135deg,#2a2a1a 0%,#4a4a2a 100%)' },
    { id:'13', type:'tool', title:`${kw} Playground`, excerpt:`在线体验 ${kw} 能力的交互式工具，支持参数调节、对比测试和结果导出。`, author:'tool_lab', date:'2026-04-03', views:7800, likes:1200, tags:[kw,'在线工具','体验'], icon:'🛠', price:'免费', srcIcon:'T', srcColor:srcColors[0], srcName:'tool_lab', cover:'linear-gradient(135deg,#1a1a3a 0%,#2a2a6a 100%)' },
    { id:'14', type:'tool', title:`${kw} Fine-tuning Studio`, excerpt:`可视化微调工具，支持 ${kw} 系列模型的 LoRA/全量微调，自动配置显存。`, author:'studio_team', date:'2026-03-30', views:5600, likes:980, tags:[kw,'微调','可视化'], icon:'🛠', price:'¥99/月', srcIcon:'S', srcColor:srcColors[1], srcName:'studio_team', cover:'linear-gradient(135deg,#3a1a0a 0%,#6a3a1a 100%)' },
  ]
}

function buildRelatedKeywords(q: string): string[] {
  const kw = q || 'AI'
  return [`${kw} 入门教程`,`${kw} 原理详解`,`${kw} 微调方法`,`${kw} 工程实践`,`${kw} 开源模型`,`${kw} vs Transformer`,`${kw} 部署方案`,`${kw} 最新论文`,`${kw} 中文数据集`,`${kw} 性能评测`]
}

// ─── AI 回答内容（带来源引用角标）────────────────────────────
interface AiSection {
  icon?: string
  heading?: string
  paragraphs: string[]  // 每段可含 [N] 角标占位
}

const aiSections = computed((): AiSection[] => {
  const kw = query.value || 'AI'
  return [
    {
      paragraphs: [
        `**${kw}** 是指通过大规模预训练获得通用语言理解与生成能力的深度学习模型，是当前人工智能领域的核心技术之一，在自然语言处理、代码生成和多模态理解等方向均有广泛应用。[1]`,
        `它不同于传统的规则驱动系统，而是通过海量文本数据学习统计规律，从而具备上下文理解、推理和创作能力。[2]`
      ]
    },
    {
      icon: '💡',
      heading: '主要特点与能力',
      paragraphs: []
    },
    {
      paragraphs: [
        `- **架构创新**：采用 Transformer 注意力机制，能够高效捕捉长距离依赖关系[1]`,
        `- **规模效应**：随着参数量增加，模型在多项基准测试上展现出涌现能力[3]`,
        `- **工程落地**：支持 LoRA、QLoRA 等高效微调方法，大幅降低了部署门槛[2]`,
        `- **生态完善**：拥有丰富的开源社区资源，包括预训练权重、数据集和工具链[4]`
      ]
    },
    {
      icon: '🛠',
      heading: '推荐学习路径',
      paragraphs: []
    },
    {
      paragraphs: [
        `1. 理解基础原理（Attention、Transformer 架构）[1]`,
        `2. 动手实现核心组件（参考社区帖子和视频教程）[2]`,
        `3. 选择合适的预训练模型进行微调[3]`,
        `4. 结合业务场景进行工程优化与评估[4]`
      ]
    }
  ]
})

// 将 [N] 转换为角标 HTML
function renderInlineCite(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[(\d+)\]/g, '<sup class="ai-cite" data-n="$1">$1</sup>')
}

// ─── AI 流式输出（逐段显示）────────────────────────────────
const aiVisibleSections = ref(0)
const aiCurrentPara = ref(0)
const aiCurrentChar = ref(0)
const aiCurrentText = ref('')

function startAiStream() {
  aiLoading.value = true
  aiDone.value = false
  aiVisibleSections.value = 0
  aiCurrentPara.value = 0
  aiCurrentChar.value = 0
  aiCurrentText.value = ''

  const sections = aiSections.value
  let si = 0
  let pi = 0
  let ci = 0

  function tick() {
    if (si >= sections.value.length) {
      aiLoading.value = false
      aiDone.value = true
      return
    }
    const sec = sections.value[si]
    // 先显示 heading
    if (pi === 0 && ci === 0 && (sec.heading || sec.icon)) {
      aiVisibleSections.value = si + 1
      pi = 0
    }
    if (sec.paragraphs.length === 0) {
      si++
      aiVisibleSections.value = si
      setTimeout(tick, 60)
      return
    }
    const para = sec.paragraphs[pi]
    if (ci < para.length) {
      aiCurrentText.value = para.slice(0, ci + 1)
      ci++
      setTimeout(tick, 12)
    } else {
      // 段落完成
      pi++
      ci = 0
      aiCurrentText.value = ''
      if (pi >= sec.paragraphs.length) {
        si++
        pi = 0
        aiVisibleSections.value = si
        setTimeout(tick, 80)
      } else {
        setTimeout(tick, 40)
      }
    }
  }

  // 简化版：直接用字符流式输出整个文本
  const fullText = sections.flatMap(s => {
    const lines: string[] = []
    if (s.heading) lines.push(`${s.icon || ''} ${s.heading}`)
    lines.push(...s.paragraphs)
    return lines
  }).join('\n')

  aiAnswer.value = ''
  let idx = 0
  const timer = setInterval(() => {
    if (idx < fullText.length) {
      aiAnswer.value = fullText.slice(0, idx + 1)
      idx++
    } else {
      clearInterval(timer)
      aiLoading.value = false
      aiDone.value = true
    }
  }, 10)
}

// ─── 渲染 AI 回答 Markdown ────────────────────────────────────
function renderAiMd(text: string): string {
  const lines = text.split('\n')
  let html = ''
  let inUl = false
  let inOl = false

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      if (inUl) { html += '</ul>'; inUl = false }
      if (inOl) { html += '</ol>'; inOl = false }
      continue
    }
    // heading with emoji
    const headMatch = line.match(/^([^\w\s])\s+(.+)$/)
    if (headMatch && !line.startsWith('-') && !line.match(/^\d+\./)) {
      if (inUl) { html += '</ul>'; inUl = false }
      if (inOl) { html += '</ol>'; inOl = false }
      html += `<div class="ai-section-head"><span class="ai-sec-icon">${headMatch[1]}</span><span>${renderInlineCite(headMatch[2])}</span></div>`
      continue
    }
    // ul
    const ulMatch = line.match(/^[-•]\s+(.+)/)
    if (ulMatch) {
      if (inOl) { html += '</ol>'; inOl = false }
      if (!inUl) { html += '<ul>'; inUl = true }
      html += `<li>${renderInlineCite(ulMatch[1])}</li>`
      continue
    }
    // ol
    const olMatch = line.match(/^\d+\.\s+(.+)/)
    if (olMatch) {
      if (inUl) { html += '</ul>'; inUl = false }
      if (!inOl) { html += '<ol>'; inOl = true }
      html += `<li>${renderInlineCite(olMatch[1])}</li>`
      continue
    }
    // paragraph
    if (inUl) { html += '</ul>'; inUl = false }
    if (inOl) { html += '</ol>'; inOl = false }
    html += `<p>${renderInlineCite(line)}</p>`
  }
  if (inUl) html += '</ul>'
  if (inOl) html += '</ol>'
  return html
}

// ─── 执行搜索 ─────────────────────────────────────────────────
async function doSearch() {
  if (!query.value.trim()) return
  loading.value = true
  aiAnswer.value = ''
  aiDone.value = false

  router.replace({ name: 'search', query: { q: query.value, mode: mode.value, tab: contentTab.value } })

  await new Promise(r => setTimeout(r, 280))
  allResults.value = buildMockResults(query.value)
  relatedKeywords.value = buildRelatedKeywords(query.value)
  loading.value = false

  if (mode.value === 'ai') startAiStream()
}

function onSearch() {
  query.value = inputVal.value.trim()
  if (query.value) doSearch()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') onSearch()
}

function switchMode(m: SearchMode) {
  mode.value = m
  if (query.value) doSearch()
}

function switchTab(t: ContentTab) {
  contentTab.value = t
  router.replace({ name: 'search', query: { q: query.value, mode: mode.value, tab: t } })
}

function clickRelated(kw: string) {
  inputVal.value = kw
  query.value = kw
  doSearch()
}

function onFollowSubmit() {
  const v = followInput.value.trim()
  if (!v) return
  inputVal.value = v
  query.value = v
  followInput.value = ''
  doSearch()
}

function formatNum(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

function typeLabel(t: ContentTab) {
  const m: Record<ContentTab, string> = { all:'全部', post:'帖子', video:'视频', model:'模型', dataset:'数据集', skill:'Skill', mcp:'MCP', tool:'工具' }
  return m[t]
}

function typeIcon(t: ContentTab) {
  const m: Record<ContentTab, string> = { all:'🌐', post:'📝', video:'🎬', model:'🤖', dataset:'📦', skill:'✨', mcp:'🔌', tool:'🛠' }
  return m[t]
}

onMounted(() => { if (query.value) doSearch() })

watch(() => route.query.q, (newQ) => {
  if (newQ && newQ !== query.value) {
    query.value = newQ as string
    inputVal.value = newQ as string
    doSearch()
  }
})
</script>

<template>
  <div id="page-search" class="page on">

    <!-- ── 顶部搜索栏 ─────────────────────────────────────── -->
    <div class="sr-top">
      <!-- 搜索框行 -->
      <div class="sr-bar">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style="color:var(--tx3);flex-shrink:0">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.4"/>
          <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <input v-model="inputVal" class="sr-inp" placeholder="搜索帖子、模型、工具、数据集..." @keydown="onKeydown" />
        <button class="sr-btn" @click="onSearch">搜索</button>
        <div class="sr-divider"></div>
        <button class="sr-mode-btn" :class="{ on: mode === 'kw' }" @click="switchMode('kw')">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.3"/><line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          关键词
        </button>
        <button class="sr-mode-btn ai" :class="{ on: mode === 'ai' }" @click="switchMode('ai')">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M6 1.5L7.2 4.8L10.5 6L7.2 7.2L6 10.5L4.8 7.2L1.5 6L4.8 4.8Z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>
          AI 语义
        </button>
      </div>

      <!-- 分类 Tab + 排序 -->
      <div class="sr-tabs-row">
        <div class="sr-tabs">
          <button v-for="t in contentTabs" :key="t.key" class="sr-tab" :class="{ on: contentTab === t.key }" @click="switchTab(t.key)">
            {{ t.label }}
            <span v-if="tabCount(t.key) > 0" class="sr-tab-cnt">{{ tabCount(t.key) }}</span>
          </button>
        </div>
        <div class="sr-sorts">
          <button v-for="s in sortOptions" :key="s" class="sr-sort" :class="{ on: sort === s }" @click="sort = s">{{ s }}</button>
        </div>
      </div>
    </div>

    <!-- ── 主体区域 ────────────────────────────────────────── -->
    <div class="sr-body">

      <!-- ══════════════════════════════════════════════════ -->
      <!-- 关键词模式                                         -->
      <!-- ══════════════════════════════════════════════════ -->
      <template v-if="mode === 'kw'">
        <div class="sr-main">
          <template v-if="loading">
            <div v-for="i in 5" :key="i" class="sr-item sr-skeleton">
              <div class="sr-sk-title"></div><div class="sr-sk-exc"></div><div class="sr-sk-meta"></div>
            </div>
          </template>
          <template v-else-if="filteredResults.length">
            <div class="sr-count">找到约 <strong>{{ filteredResults.length }}</strong> 个结果</div>
            <div v-for="item in filteredResults" :key="item.id" class="sr-item">
              <!-- 帖子 / 视频 -->
              <template v-if="item.type === 'post' || item.type === 'video'">
                <div class="sr-item-head">
                  <span class="tag" :class="item.type === 'video' ? 't-bl' : ''" style="font-size:10px">{{ typeIcon(item.type) }} {{ typeLabel(item.type) }}</span>
                </div>
                <div class="sr-item-title">{{ item.title }}</div>
                <div class="sr-item-exc">{{ item.excerpt }}</div>
                <div class="sr-item-tags"><span class="tag" v-for="tag in item.tags.slice(0,3)" :key="tag">{{ tag }}</span></div>
                <div class="sr-item-meta">
                  <div class="ava a20" :style="`background:${item.srcColor || '#5a9fd4'}`">{{ item.srcIcon }}</div>
                  <span class="sr-meta-author">{{ item.author }}</span>
                  <div class="dot"></div>
                  <span class="sr-meta-date">{{ item.date }}</span>
                  <div class="sr-meta-stats">
                    <span>👁 {{ formatNum(item.views) }}</span>
                    <span>👍 {{ formatNum(item.likes) }}</span>
                    <span v-if="item.comments">💬 {{ item.comments }}</span>
                  </div>
                </div>
              </template>
              <!-- 其他类型 -->
              <template v-else>
                <div class="sr-item-row">
                  <div class="sr-item-icon">{{ item.icon || typeIcon(item.type) }}</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">
                      {{ item.title }}
                      <span v-if="item.price" class="sr-price" :class="item.price === '免费' ? 'free' : 'paid'">{{ item.price }}</span>
                    </div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags"><span class="tag" v-for="tag in item.tags.slice(0,3)" :key="tag">{{ tag }}</span></div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span v-if="item.downloads">⬇ {{ formatNum(item.downloads) }}</span>
                      <span>👍 {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </template>
          <template v-else>
            <div class="sr-empty"><div style="font-size:32px;margin-bottom:10px">🔍</div><div style="font-size:14px;color:var(--tx2)">未找到相关内容</div></div>
          </template>
        </div>

        <!-- 关键词模式右侧 -->
        <div class="sr-side">
          <div class="sr-side-block">
            <div class="sec-lbl">相关搜索</div>
            <div class="sr-related">
              <div v-for="kw in relatedKeywords" :key="kw" class="sr-rel-item" @click="clickRelated(kw)">
                <svg width="10" height="10" viewBox="0 0 12 12" fill="none" style="color:var(--tx3);flex-shrink:0"><circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.3"/><line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                <span>{{ kw }}</span>
              </div>
            </div>
          </div>
          <div class="sr-side-block" style="margin-top:12px">
            <div class="sec-lbl">热门话题</div>
            <div class="sr-hot-tags">
              <span v-for="tag in ['LLM','RAG','微调','Agent','多模态','RLHF','Diffusion','MCP','DeepSeek','LoRA']" :key="tag"
                class="tci" style="font-size:11px;padding:4px 10px" @click="clickRelated(tag)">{{ tag }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- ══════════════════════════════════════════════════ -->
      <!-- AI 语义模式（Google AI 风格）                      -->
      <!-- ══════════════════════════════════════════════════ -->
      <template v-else>
        <!-- 左侧：AI 回答区 -->
        <div class="sr-ai-col">

          <!-- 加载中 -->
          <div v-if="aiLoading && !aiAnswer" class="sr-ai-thinking">
            <div class="sr-ai-dot"></div>
            <div class="sr-ai-dot"></div>
            <div class="sr-ai-dot"></div>
            <span style="font-size:11.5px;color:var(--tx3);margin-left:4px">AI 正在综合社区内容...</span>
          </div>

          <!-- 来自网络的快速搜索结果（类 Google 顶部引用块） -->
          <div v-if="allResults.length" class="sr-ai-quicksrc">
            <div class="sr-ai-qs-lbl">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style="color:var(--amber)"><path d="M6 1.5L7.2 4.8L10.5 6L7.2 7.2L6 10.5L4.8 7.2L1.5 6L4.8 4.8Z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>
              来自社区的快速参考：
            </div>
            <div class="sr-ai-qs-cards">
              <div v-for="item in allResults.slice(0, 3)" :key="item.id" class="sr-ai-qs-card">
                <div class="sr-ai-qs-title">{{ item.title }}</div>
                <div class="sr-ai-qs-exc">{{ (item.excerpt || '').slice(0, 60) }}...</div>
                <div class="sr-ai-qs-src">
                  <div class="sr-ai-qs-ico" :style="`background:${item.srcColor}`">{{ item.srcIcon }}</div>
                  <span>{{ item.srcName }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- AI 回答正文 -->
          <div class="sr-ai-answer-wrap">
            <div class="sr-ai-body" v-html="renderAiMd(aiAnswer)"></div>
            <span v-if="aiLoading && aiAnswer" class="sr-ai-cursor"></span>
          </div>

          <!-- 来源角标说明（回答完成后显示） -->
          <div v-if="aiDone && allResults.length" class="sr-ai-cites">
            <div v-for="(item, idx) in allResults.slice(0, 4)" :key="item.id" class="sr-ai-cite-row">
              <span class="sr-ai-cite-n">{{ idx + 1 }}</span>
              <div class="sr-ai-cite-ico" :style="`background:${item.srcColor}`">{{ item.srcIcon }}</div>
              <div class="sr-ai-cite-info">
                <div class="sr-ai-cite-title">{{ item.title }}</div>
                <div class="sr-ai-cite-src">{{ item.srcName }} · kapibala.com</div>
              </div>
            </div>
          </div>

          <!-- 反馈操作 -->
          <div v-if="aiDone" class="sr-ai-feedback">
            <button class="sr-ai-fb-btn">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M2 6h2v6H2V6zm2-1.5A1.5 1.5 0 015.5 3h4a1.5 1.5 0 011.5 1.5v5A1.5 1.5 0 019.5 11h-4A1.5 1.5 0 014 9.5V4.5z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>
              有帮助
            </button>
            <button class="sr-ai-fb-btn">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M12 8H10V2h2v6zm-2 1.5A1.5 1.5 0 018.5 11h-4A1.5 1.5 0 013 9.5v-5A1.5 1.5 0 014.5 3h4A1.5 1.5 0 0110 4.5v5z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>
              不准确
            </button>
            <button class="sr-ai-fb-btn">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M2 7a5 5 0 1110 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M12 7l-1.5-2M12 7l-1.5 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              重新生成
            </button>
            <span class="sr-ai-disclaimer">AI 的回答未必完全准确，请注意核查</span>
          </div>

          <!-- 继续追问输入框（固定在底部，类 Google AI） -->
          <div class="sr-ai-follow-wrap">
            <div class="sr-ai-follow" :class="{ active: followInput }">
              <button class="sr-ai-follow-plus">＋</button>
              <input
                ref="followInputEl"
                v-model="followInput"
                class="sr-ai-finp"
                placeholder="提出任何问题"
                @keydown.enter="onFollowSubmit"
              />
              <button class="sr-ai-fsend" :class="{ on: followInput }" @click="onFollowSubmit">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.3"/>
                  <path d="M5 8h6M9 5.5l3 2.5-3 2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
          </div>
        </div>

        <!-- 右侧：资源卡片列表（类 Google 右侧 Sources） -->
        <div class="sr-ai-side">
          <div class="sr-ai-side-header">
            <div class="sr-ai-side-ico-row">
              <!-- 多个来源图标叠加 -->
              <div v-for="(item, i) in allResults.slice(0, 4)" :key="item.id"
                class="sr-ai-side-ico" :style="`background:${item.srcColor};z-index:${4-i};margin-left:${i > 0 ? '-6px' : '0'}`">
                {{ item.srcIcon }}
              </div>
            </div>
            <span class="sr-ai-side-cnt">{{ allResults.length }} 个资源</span>
            <button class="sr-ai-side-more">⋯</button>
          </div>

          <div class="sr-ai-side-list">
            <div v-for="item in allResults.slice(0, 8)" :key="item.id" class="sr-ai-side-item">
              <!-- 封面图 -->
              <div class="sr-ai-side-cover" :style="`background:${item.cover || item.srcColor}`">
                <span class="sr-ai-side-cover-icon">{{ item.icon || typeIcon(item.type) }}</span>
                <span class="sr-ai-side-cover-type">{{ typeLabel(item.type) }}</span>
              </div>
              <!-- 信息 -->
              <div class="sr-ai-side-item-info">
                <div class="sr-ai-side-item-title">{{ item.title }}</div>
                <div class="sr-ai-side-item-meta">
                  <div class="sr-ai-side-item-src">
                    <div class="sr-ai-side-item-ico" :style="`background:${item.srcColor}`">{{ item.srcIcon }}</div>
                    <span>{{ item.srcName }}</span>
                  </div>
                  <span class="sr-ai-side-item-stat">👍 {{ formatNum(item.likes) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

    </div>
  </div>
</template>

<style scoped>
/* ── 整体 ───────────────────────────────────────────────────── */
#page-search { flex-direction: column; overflow: hidden; }

/* ── 顶部搜索栏 ─────────────────────────────────────────────── */
.sr-top { flex-shrink: 0; border-bottom: .5px solid var(--bd); background: var(--bg); }

.sr-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: .5px solid var(--bd);
  background: var(--s1);
}

.sr-inp {
  flex: 1;
  background: transparent;
  border: none;
  padding: 6px 4px;
  color: var(--tx);
  font-size: 13.5px;
  font-family: var(--fn);
  outline: none;
}
.sr-inp::placeholder { color: var(--tx3); }

.sr-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: 6px;
  background: var(--amber);
  color: #1a0e00;
  font-size: 12px;
  font-weight: 600;
  border: none;
  cursor: pointer;
  font-family: var(--fn);
  transition: background .15s;
  flex-shrink: 0;
}
.sr-btn:hover { background: var(--al); }

.sr-divider {
  width: .5px;
  height: 16px;
  background: var(--bd2);
  flex-shrink: 0;
}

/* 模式切换按钮（独立，不在 toggle 容器内） */
.sr-mode-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  border: .5px solid var(--bd);
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
  white-space: nowrap;
  flex-shrink: 0;
}
.sr-mode-btn:hover { color: var(--tx); border-color: var(--bd2); }
.sr-mode-btn.on { border-color: var(--bd2); color: var(--tx2); background: var(--s2); }
.sr-mode-btn.ai.on {
  background: linear-gradient(135deg, var(--ad), rgba(212,132,74,.08));
  border-color: var(--amber);
  color: var(--al);
}

.sr-tabs-row { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; gap: 12px; }
.sr-tabs { display: flex; overflow-x: auto; scrollbar-width: none; }
.sr-tabs::-webkit-scrollbar { display: none; }
.sr-tab { display: flex; align-items: center; gap: 4px; padding: 10px 13px; font-size: 12px; color: var(--tx2); cursor: pointer; border: none; background: transparent; border-bottom: 2px solid transparent; margin-bottom: -.5px; transition: all .15s; white-space: nowrap; font-family: var(--fn); }
.sr-tab:hover:not(.on) { color: var(--tx); }
.sr-tab.on { color: var(--al); border-bottom-color: var(--amber); }
.sr-tab-cnt { font-size: 9.5px; color: var(--tx3); background: var(--s3); border-radius: 8px; padding: 1px 5px; }
.sr-tab.on .sr-tab-cnt { background: var(--ad); color: var(--al); }

.sr-sorts { display: flex; gap: 4px; flex-shrink: 0; }
.sr-sort { padding: 3px 9px; border-radius: 5px; font-size: 11px; border: .5px solid var(--bd); background: transparent; color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all .12s; white-space: nowrap; }
.sr-sort:hover { color: var(--tx); border-color: var(--bd2); }
.sr-sort.on { background: var(--ad); border-color: var(--amber); color: var(--al); }

/* ── 主体区域 ───────────────────────────────────────────────── */
.sr-body { flex: 1; display: flex; overflow: hidden; }

/* ── 关键词模式左侧 ─────────────────────────────────────────── */
.sr-main { flex: 1; overflow-y: auto; padding: 14px 16px; border-right: .5px solid var(--bd); min-width: 0; }

.sr-count { font-size: 11.5px; color: var(--tx3); margin-bottom: 12px; padding-bottom: 10px; border-bottom: .5px solid var(--bd); }
.sr-count strong { color: var(--tx2); }

.sr-item { padding: 14px 0; border-bottom: .5px solid var(--bd); cursor: pointer; transition: all .12s; }
.sr-item:last-child { border-bottom: none; }
.sr-item:hover { background: rgba(255,255,255,.02); margin: 0 -8px; padding: 14px 8px; border-radius: 8px; }
.sr-item-head { margin-bottom: 5px; }
.sr-item-title { font-size: 14px; font-weight: 500; color: var(--tx); line-height: 1.4; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sr-item-exc { font-size: 12px; color: var(--tx2); line-height: 1.65; margin-bottom: 8px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sr-item-tags { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 8px; }
.sr-item-meta { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--tx3); }
.sr-meta-author { color: var(--tx2); font-size: 11px; }
.sr-meta-date { font-size: 10.5px; }
.sr-meta-stats { display: flex; gap: 10px; margin-left: auto; font-size: 11px; color: var(--tx3); }
.sr-item-row { display: flex; gap: 12px; align-items: flex-start; }
.sr-item-icon { width: 40px; height: 40px; border-radius: 10px; background: var(--s2); border: .5px solid var(--bd); display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; }
.sr-item-content { flex: 1; min-width: 0; }
.sr-price { font-size: 10px; padding: 2px 7px; border-radius: 4px; font-weight: 500; }
.sr-price.free { background: var(--gd); color: var(--green); }
.sr-price.paid { background: var(--ad); color: var(--al); }

.sr-skeleton { cursor: default; }
.sr-sk-title { height: 16px; background: var(--s3); border-radius: 4px; width: 65%; margin-bottom: 8px; animation: pulse 1.2s infinite; }
.sr-sk-exc { height: 12px; background: var(--s2); border-radius: 4px; width: 90%; margin-bottom: 6px; animation: pulse 1.2s infinite .1s; }
.sr-sk-meta { height: 10px; background: var(--s2); border-radius: 4px; width: 40%; animation: pulse 1.2s infinite .2s; }
@keyframes pulse { 0%,100%{opacity:.5} 50%{opacity:1} }

.sr-empty { text-align: center; padding: 60px 0; }

/* ── 关键词模式右侧 ─────────────────────────────────────────── */
.sr-side { width: 230px; flex-shrink: 0; overflow-y: auto; padding: 14px; }
.sr-side-block { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; padding: 12px; }
.sr-related { display: flex; flex-direction: column; gap: 2px; }
.sr-rel-item { display: flex; align-items: center; gap: 7px; padding: 7px 8px; border-radius: 6px; font-size: 12px; color: var(--tx2); cursor: pointer; transition: all .12s; }
.sr-rel-item:hover { background: var(--s2); color: var(--al); }
.sr-hot-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }

/* ══════════════════════════════════════════════════════════ */
/* AI 语义模式                                               */
/* ══════════════════════════════════════════════════════════ */

/* 左侧 AI 回答列 */
.sr-ai-col {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 24px 0;
  border-right: .5px solid var(--bd);
}

/* 加载中 */
.sr-ai-thinking {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 16px 0;
}
.sr-ai-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--amber); animation: aiDot 1.2s infinite; }
.sr-ai-dot:nth-child(2) { animation-delay: .2s; }
.sr-ai-dot:nth-child(3) { animation-delay: .4s; }
@keyframes aiDot { 0%,80%,100%{opacity:.2;transform:scale(.8)} 40%{opacity:1;transform:scale(1)} }

/* 快速引用卡片（类 Google 顶部小卡片） */
.sr-ai-quicksrc {
  margin-bottom: 18px;
}
.sr-ai-qs-lbl {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--tx3);
  margin-bottom: 10px;
}
.sr-ai-qs-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.sr-ai-qs-card {
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 10px;
  padding: 10px 11px;
  cursor: pointer;
  transition: border-color .12s;
}
.sr-ai-qs-card:hover { border-color: var(--amber); }
.sr-ai-qs-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--tx);
  line-height: 1.4;
  margin-bottom: 5px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.sr-ai-qs-exc {
  font-size: 11px;
  color: var(--tx3);
  line-height: 1.5;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.sr-ai-qs-src {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--tx3);
}
.sr-ai-qs-ico {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
}

/* AI 回答正文 */
.sr-ai-answer-wrap {
  position: relative;
  margin-bottom: 16px;
}
.sr-ai-body {
  font-size: 13.5px;
  color: var(--tx);
  line-height: 1.85;
}
.sr-ai-body :deep(p) { margin-bottom: 10px; }
.sr-ai-body :deep(strong) { color: var(--al); font-weight: 600; }
.sr-ai-body :deep(em) { color: var(--tx3); font-style: italic; }
.sr-ai-body :deep(ul) { margin: 6px 0 10px 18px; }
.sr-ai-body :deep(ol) { margin: 6px 0 10px 18px; }
.sr-ai-body :deep(li) { margin-bottom: 5px; color: var(--tx2); font-size: 13px; }
.sr-ai-body :deep(.ai-section-head) {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  margin: 16px 0 8px;
}
.sr-ai-body :deep(.ai-sec-icon) { font-size: 16px; }
.sr-ai-body :deep(.ai-cite) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--s3);
  border: .5px solid var(--bd2);
  font-size: 9px;
  color: var(--al);
  font-weight: 600;
  vertical-align: super;
  cursor: pointer;
  margin: 0 1px;
  transition: background .12s;
  font-style: normal;
}
.sr-ai-body :deep(.ai-cite:hover) { background: var(--ad); }

.sr-ai-cursor {
  display: inline-block;
  width: 2px;
  height: 15px;
  background: var(--amber);
  border-radius: 1px;
  animation: blink .7s infinite;
  vertical-align: text-bottom;
  margin-left: 2px;
}
@keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }

/* 来源引用列表 */
.sr-ai-cites {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
  padding: 12px;
  background: var(--s2);
  border: .5px solid var(--bd);
  border-radius: 10px;
}
.sr-ai-cite-row {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.sr-ai-cite-row:hover .sr-ai-cite-title { color: var(--al); }
.sr-ai-cite-n {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--s3);
  border: .5px solid var(--bd2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  color: var(--al);
  font-weight: 700;
  flex-shrink: 0;
}
.sr-ai-cite-ico {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
}
.sr-ai-cite-info { flex: 1; min-width: 0; }
.sr-ai-cite-title { font-size: 12px; color: var(--tx); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .12s; }
.sr-ai-cite-src { font-size: 10px; color: var(--tx3); margin-top: 1px; }

/* 反馈操作 */
.sr-ai-feedback {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 0 14px;
  border-top: .5px solid var(--bd);
  flex-wrap: wrap;
}
.sr-ai-fb-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 11px;
  border-radius: 6px;
  font-size: 11.5px;
  border: .5px solid var(--bd2);
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
}
.sr-ai-fb-btn:hover { background: var(--s2); color: var(--tx); border-color: var(--bd3); }
.sr-ai-disclaimer { margin-left: auto; font-size: 10.5px; color: var(--tx3); font-style: italic; }

/* 继续追问输入框（固定底部） */
.sr-ai-follow-wrap {
  position: sticky;
  bottom: 0;
  background: linear-gradient(to bottom, transparent, var(--bg) 30%);
  padding: 16px 0 18px;
  margin-top: auto;
}
.sr-ai-follow {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--s1);
  border: .5px solid var(--bd2);
  border-radius: 14px;
  padding: 10px 12px;
  transition: border-color .15s, box-shadow .15s;
  box-shadow: 0 2px 12px rgba(0,0,0,.18);
}
.sr-ai-follow:focus-within {
  border-color: var(--amber);
  box-shadow: 0 2px 16px rgba(212,132,74,.12);
}
.sr-ai-follow-plus {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--s2);
  border: .5px solid var(--bd2);
  color: var(--tx3);
  font-size: 14px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: all .12s;
}
.sr-ai-follow-plus:hover { background: var(--s3); color: var(--tx); }
.sr-ai-finp {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--tx);
  font-size: 13px;
  font-family: var(--fn);
  outline: none;
}
.sr-ai-finp::placeholder { color: var(--tx3); }
.sr-ai-fsend {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--s3);
  border: .5px solid var(--bd2);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tx3);
  flex-shrink: 0;
  transition: all .12s;
}
.sr-ai-fsend.on { background: var(--amber); color: #1a0e00; border-color: var(--amber); }
.sr-ai-fsend:hover { background: var(--amber); color: #1a0e00; }

/* ── 右侧资源卡片列（类 Google Sources 面板）/* AI 模式资源卡片（右侧） */
.sr-ai-side {
  width: 300px;
  flex-shrink: 0;
  overflow-y: auto;
  padding: 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.sr-ai-side-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: .5px solid var(--bd);
}
.sr-ai-side-ico-row {
  display: flex;
  align-items: center;
  position: relative;
  height: 22px;
  margin-right: 4px;
}
.sr-ai-side-ico {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
  position: relative;
  border: 1.5px solid var(--bg);
}
.sr-ai-side-cnt {
  font-size: 12px;
  color: var(--tx2);
  font-weight: 500;
  flex: 1;
}
.sr-ai-side-more {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: transparent;
  border: none;
  color: var(--tx3);
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background .12s;
}
.sr-ai-side-more:hover { background: var(--s2); color: var(--tx); }

.sr-ai-side-list { display: flex; flex-direction: column; }

/* 右侧资源卡片（带封面） */
.sr-ai-side-item {
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  cursor: pointer;
  transition: all .12s;
  margin-bottom: 10px;
  border: .5px solid var(--bd);
  overflow: hidden;
  background: var(--s1);
}
.sr-ai-side-item:hover { border-color: var(--bd2); box-shadow: 0 2px 12px rgba(0,0,0,.2); transform: translateY(-1px); }

/* 封面图区域 */
.sr-ai-side-cover {
  width: 100%;
  height: 90px;
  position: relative;
  display: flex;
  align-items: flex-end;
  padding: 8px;
  flex-shrink: 0;
}
.sr-ai-side-cover-icon {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -60%);
  font-size: 28px;
  opacity: .7;
}
.sr-ai-side-cover-type {
  font-size: 9.5px;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(0,0,0,.5);
  color: rgba(255,255,255,.8);
  backdrop-filter: blur(4px);
  position: absolute;
  bottom: 8px;
  left: 8px;
}

/* 信息区域 */
.sr-ai-side-item-info {
  padding: 9px 10px 10px;
  flex: 1;
}
.sr-ai-side-item-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--tx);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin-bottom: 7px;
  transition: color .12s;
}
.sr-ai-side-item:hover .sr-ai-side-item-title { color: var(--al); }
.sr-ai-side-item-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sr-ai-side-item-src {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--tx3);
}
.sr-ai-side-item-ico {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 8px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
}
.sr-ai-side-item-stat {
  font-size: 10.5px;
  color: var(--tx3);
}
</style>
