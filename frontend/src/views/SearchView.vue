<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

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

// ─── AI 对话流式输出 ─────────────────────────────────────────
const aiAnswer = ref('')
const aiSources = ref<string[]>([])
const aiTypingIndex = ref(0)

// ─── 模拟搜索结果数据 ─────────────────────────────────────────
interface SearchResult {
  id: string
  type: ContentTab
  title: string
  excerpt?: string
  author: string
  authorAvatar?: string
  date: string
  views: number
  likes: number
  comments?: number
  tags: string[]
  cover?: string
  icon?: string
  downloads?: number
  price?: string
  rating?: string
}

const allResults = ref<SearchResult[]>([])
const relatedKeywords = ref<string[]>([])

// ─── 分类 Tab 配置 ─────────────────────────────────────────────
const contentTabs: { key: ContentTab; label: string; icon: string }[] = [
  { key: 'all',     label: '全部',   icon: '🌐' },
  { key: 'post',    label: '帖子',   icon: '📝' },
  { key: 'video',   label: '视频',   icon: '🎬' },
  { key: 'model',   label: '模型',   icon: '🤖' },
  { key: 'dataset', label: '数据集', icon: '📦' },
  { key: 'skill',   label: 'Skills', icon: '✨' },
  { key: 'mcp',     label: 'MCP',    icon: '🔌' },
  { key: 'tool',    label: '工具',   icon: '🛠' },
]

const sortOptions: SortType[] = ['综合', '最新', '收藏最多', '热度最高']

// ─── 过滤后的结果 ───────────────────────────────────────────────
const filteredResults = computed(() => {
  let list = contentTab.value === 'all'
    ? allResults.value
    : allResults.value.filter(r => r.type === contentTab.value)

  if (sort.value === '最新') {
    list = [...list].sort((a, b) => b.date.localeCompare(a.date))
  } else if (sort.value === '收藏最多') {
    list = [...list].sort((a, b) => b.likes - a.likes)
  } else if (sort.value === '热度最高') {
    list = [...list].sort((a, b) => b.views - a.views)
  }
  return list
})

const resultCount = computed(() => filteredResults.value.length)

// ─── 每个 Tab 的数量 ─────────────────────────────────────────
function tabCount(key: ContentTab) {
  if (key === 'all') return allResults.value.length
  return allResults.value.filter(r => r.type === key).length
}

// ─── 模拟搜索 ────────────────────────────────────────────────
function buildMockResults(q: string): SearchResult[] {
  const kw = q || 'AI'
  return [
    {
      id: '1', type: 'post',
      title: `从零实现 ${kw} 架构：深度解析与工程实践`,
      excerpt: `本文从数学推导出发，逐步实现 ${kw} 的核心机制，结合工程实践给出完整代码实现。涵盖原理、代码、调优三个维度，适合有一定基础的开发者。`,
      author: 'deeplearner_zh', date: '2026-04-15', views: 24300, likes: 891, comments: 128,
      tags: [kw, 'PyTorch', '深度学习']
    },
    {
      id: '2', type: 'post',
      title: `${kw} 系统从 Naive 到 Advanced：完整实战指南`,
      excerpt: `详细讲解如何将一个简单的 ${kw} 系统逐步升级为生产级方案，包含多路召回、重排序、评估体系等关键环节。`,
      author: 'rag_master', date: '2026-04-12', views: 18200, likes: 1024, comments: 87,
      tags: [kw, 'LangChain', 'RAG']
    },
    {
      id: '3', type: 'post',
      title: `${kw} 微调实战：LoRA 与全量微调对比`,
      excerpt: `系统对比 LoRA、QLoRA、全量微调在不同场景下的效果差异，给出选型建议和最佳实践。`,
      author: 'finetune_lab', date: '2026-04-10', views: 31100, likes: 342, comments: 45,
      tags: ['LoRA', '微调', kw]
    },
    {
      id: '4', type: 'video',
      title: `【视频教程】${kw} 原理精讲 + 代码实战（3小时完整版）`,
      excerpt: `从基础概念到工程落地，3小时带你彻底搞懂 ${kw}，包含完整可运行代码。`,
      author: 'ai_teacher', date: '2026-04-08', views: 52000, likes: 2100, comments: 340,
      tags: [kw, '视频教程', '入门']
    },
    {
      id: '5', type: 'video',
      title: `${kw} 最新进展：2026年技术综述`,
      excerpt: `梳理 ${kw} 领域2026年最重要的技术突破和研究方向，适合快速了解前沿动态。`,
      author: 'research_weekly', date: '2026-04-05', views: 16800, likes: 780, comments: 92,
      tags: [kw, '综述', '前沿']
    },
    {
      id: '6', type: 'model',
      title: `${kw}-7B-Instruct`,
      excerpt: `基于 ${kw} 架构的7B指令微调模型，在中文理解和代码生成任务上表现优异。`,
      author: 'model_hub', date: '2026-03-28', views: 8900, likes: 456, downloads: 12400,
      tags: [kw, '7B', '指令微调'], icon: '🤖'
    },
    {
      id: '7', type: 'model',
      title: `${kw}-Vision-13B`,
      excerpt: `多模态视觉语言模型，支持图文理解、OCR、图表分析等任务。`,
      author: 'vision_lab', date: '2026-03-20', views: 6700, likes: 312, downloads: 8900,
      tags: [kw, 'Vision', '多模态'], icon: '🤖'
    },
    {
      id: '8', type: 'dataset',
      title: `${kw}-SFT-500K 中文指令数据集`,
      excerpt: `50万条高质量中文指令微调数据，覆盖对话、推理、代码、数学等多个领域。`,
      author: 'data_lab', date: '2026-03-15', views: 4200, likes: 269, downloads: 12400,
      tags: [kw, 'SFT', '中文'], icon: '📦'
    },
    {
      id: '9', type: 'dataset',
      title: `${kw}-Preference-200K 偏好数据集`,
      excerpt: `20万对人类偏好标注数据，适用于 RLHF/DPO 对齐训练。`,
      author: 'align_lab', date: '2026-03-10', views: 3100, likes: 145, downloads: 8100,
      tags: [kw, 'RLHF', 'DPO'], icon: '📦'
    },
    {
      id: '10', type: 'skill',
      title: `${kw}-RAG-Builder`,
      excerpt: `一键搭建基于 ${kw} 的 RAG 流水线，含多路召回和重排序，支持私有化部署。`,
      author: 'skill_team', date: '2026-04-01', views: 5600, likes: 3100, downloads: 4200,
      tags: [kw, 'RAG', 'Skill'], icon: '✨'
    },
    {
      id: '11', type: 'skill',
      title: `${kw}-Agent-Framework`,
      excerpt: `多工具 Agent 框架，支持规划-反思循环，内置 ${kw} 工具调用能力。`,
      author: 'agent_lab', date: '2026-03-25', views: 4800, likes: 2900, downloads: 3800,
      tags: [kw, 'Agent', 'ReAct'], icon: '✨'
    },
    {
      id: '12', type: 'mcp',
      title: `${kw}-Search MCP`,
      excerpt: `接入 ${kw} 能力的智能搜索 MCP 服务，支持语义检索和实时问答。`,
      author: 'mcp_team', date: '2026-04-02', views: 3400, likes: 890, downloads: 2100,
      tags: [kw, 'MCP', '搜索'], icon: '🔌'
    },
    {
      id: '13', type: 'tool',
      title: `${kw} Playground`,
      excerpt: `在线体验 ${kw} 能力的交互式工具，支持参数调节、对比测试和结果导出。`,
      author: 'tool_lab', date: '2026-04-03', views: 7800, likes: 1200,
      tags: [kw, '在线工具', '体验'], icon: '🛠', price: '免费'
    },
    {
      id: '14', type: 'tool',
      title: `${kw} Fine-tuning Studio`,
      excerpt: `可视化微调工具，支持 ${kw} 系列模型的 LoRA/全量微调，自动配置显存。`,
      author: 'studio_team', date: '2026-03-30', views: 5600, likes: 980,
      tags: [kw, '微调', '可视化'], icon: '🛠', price: '¥99/月'
    },
  ]
}

function buildRelatedKeywords(q: string): string[] {
  const kw = q || 'AI'
  return [
    `${kw} 入门教程`,
    `${kw} 原理详解`,
    `${kw} 微调方法`,
    `${kw} 工程实践`,
    `${kw} 开源模型`,
    `${kw} vs Transformer`,
    `${kw} 部署方案`,
    `${kw} 最新论文`,
    `${kw} 中文数据集`,
    `${kw} 性能评测`,
  ]
}

// ─── AI 语义搜索模拟 ──────────────────────────────────────────
const aiAnswerFull = computed(() => {
  const kw = query.value || 'AI'
  return `**${kw}** 是当前人工智能领域的核心技术之一，在自然语言处理、计算机视觉和多模态理解等方向均有广泛应用。

**主要特点：**

- **架构创新**：采用先进的注意力机制，能够高效捕捉长距离依赖关系
- **规模效应**：随着参数量增加，模型在多项基准测试上展现出涌现能力
- **工程落地**：支持 LoRA、QLoRA 等高效微调方法，降低了部署门槛
- **生态完善**：拥有丰富的开源社区资源，包括预训练权重、数据集和工具链

**推荐学习路径：**

1. 理解基础原理（Attention、Transformer 架构）
2. 动手实现核心组件（参考社区帖子和视频教程）
3. 选择合适的预训练模型进行微调
4. 结合业务场景进行工程优化

*AI 的回答未必完全准确，请结合社区资源进行验证。*`
})

// ─── 执行搜索 ─────────────────────────────────────────────────
async function doSearch() {
  if (!query.value.trim()) return
  loading.value = true
  aiAnswer.value = ''
  aiDone.value = false
  aiTypingIndex.value = 0

  // 更新 URL
  router.replace({ name: 'search', query: { q: query.value, mode: mode.value, tab: contentTab.value } })

  // 模拟网络延迟
  await new Promise(r => setTimeout(r, 300))
  allResults.value = buildMockResults(query.value)
  relatedKeywords.value = buildRelatedKeywords(query.value)
  loading.value = false

  // AI 模式：流式输出
  if (mode.value === 'ai') {
    startAiStream()
  }
}

function startAiStream() {
  aiLoading.value = true
  aiAnswer.value = ''
  aiTypingIndex.value = 0
  const full = aiAnswerFull.value
  const speed = 18 // ms per char

  const timer = setInterval(() => {
    if (aiTypingIndex.value < full.length) {
      aiAnswer.value = full.slice(0, aiTypingIndex.value + 1)
      aiTypingIndex.value++
    } else {
      clearInterval(timer)
      aiLoading.value = false
      aiDone.value = true
    }
  }, speed)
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

function formatNum(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

// ─── 渲染 AI 回答（简单 Markdown）────────────────────────────
function renderAiMd(text: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m}</ul>`)
    .replace(/^\d+\. (.+)$/gm, '<li>$1</li>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(?!<[hul]|<\/[hul]|<li|<\/li|<p|<\/p)(.+)$/gm, '<p>$1</p>')
}

// ─── 初始化 ───────────────────────────────────────────────────
onMounted(() => {
  if (query.value) doSearch()
})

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
      <div class="sr-bar">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style="color:var(--amber);flex-shrink:0">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.5"/>
          <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <input
          v-model="inputVal"
          class="sr-inp"
          placeholder="搜索帖子、模型、工具、数据集..."
          @keydown="onKeydown"
        />
        <button class="sr-btn" @click="onSearch">搜索</button>
        <!-- 模式切换 -->
        <div class="sr-mtog">
          <button class="sr-mb" :class="{ on: mode === 'kw' }" @click="switchMode('kw')">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" style="flex-shrink:0">
              <circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.3"/>
              <line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            关键词
          </button>
          <button class="sr-mb" :class="{ on: mode === 'ai' }" @click="switchMode('ai')">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" style="flex-shrink:0">
              <path d="M6 1.5L7.2 4.8L10.5 6L7.2 7.2L6 10.5L4.8 7.2L1.5 6L4.8 4.8Z" stroke="currentColor" stroke-width="1.2" fill="none"/>
            </svg>
            AI 语义
          </button>
        </div>
      </div>

      <!-- 分类 Tab + 排序 -->
      <div class="sr-tabs-row">
        <div class="sr-tabs">
          <button
            v-for="t in contentTabs"
            :key="t.key"
            class="sr-tab"
            :class="{ on: contentTab === t.key }"
            @click="switchTab(t.key)"
          >
            {{ t.label }}
            <span v-if="tabCount(t.key) > 0" class="sr-tab-cnt">{{ tabCount(t.key) }}</span>
          </button>
        </div>
        <div class="sr-sorts">
          <button
            v-for="s in sortOptions"
            :key="s"
            class="sr-sort"
            :class="{ on: sort === s }"
            @click="sort = s"
          >{{ s }}</button>
        </div>
      </div>
    </div>

    <!-- ── 主体区域 ────────────────────────────────────────── -->
    <div class="sr-body">
      <!-- ── 左侧结果区 ──────────────────────────────────── -->
      <div class="sr-main">

        <!-- 关键词模式 -->
        <template v-if="mode === 'kw'">
          <!-- 加载中 -->
          <template v-if="loading">
            <div v-for="i in 5" :key="i" class="sr-item sr-skeleton">
              <div class="sr-sk-title"></div>
              <div class="sr-sk-exc"></div>
              <div class="sr-sk-meta"></div>
            </div>
          </template>

          <!-- 结果列表 -->
          <template v-else-if="filteredResults.length">
            <div class="sr-count">找到约 <strong>{{ resultCount }}</strong> 个结果</div>
            <div
              v-for="item in filteredResults"
              :key="item.id"
              class="sr-item"
              @click="router.push({ name: item.type === 'post' ? 'post' : 'plaza', params: item.type === 'post' ? { id: item.id } : {} })"
            >
              <!-- 帖子 / 视频 -->
              <template v-if="item.type === 'post' || item.type === 'video'">
                <div class="sr-item-head">
                  <span v-if="item.type === 'video'" class="tag t-bl" style="font-size:10px">🎬 视频</span>
                  <span v-else class="tag" style="font-size:10px">📝 帖子</span>
                </div>
                <div class="sr-item-title">{{ item.title }}</div>
                <div class="sr-item-exc">{{ item.excerpt }}</div>
                <div class="sr-item-tags">
                  <span class="tag" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                </div>
                <div class="sr-item-meta">
                  <div class="ava a20" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ item.author.slice(0,1).toUpperCase() }}</div>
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

              <!-- 模型 -->
              <template v-else-if="item.type === 'model'">
                <div class="sr-item-row">
                  <div class="sr-item-icon">🤖</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">{{ item.title }}</div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags">
                      <span class="tag" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                    </div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span>⬇ {{ formatNum(item.downloads || 0) }}</span>
                      <span>👍 {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- 数据集 -->
              <template v-else-if="item.type === 'dataset'">
                <div class="sr-item-row">
                  <div class="sr-item-icon">📦</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">{{ item.title }}</div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags">
                      <span class="tag" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                    </div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span>⬇ {{ formatNum(item.downloads || 0) }}</span>
                      <span>👍 {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- Skill -->
              <template v-else-if="item.type === 'skill'">
                <div class="sr-item-row">
                  <div class="sr-item-icon">✨</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">{{ item.title }}</div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags">
                      <span class="tag t-am" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                    </div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span>⬇ {{ formatNum(item.downloads || 0) }}</span>
                      <span>❤️ {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- MCP -->
              <template v-else-if="item.type === 'mcp'">
                <div class="sr-item-row">
                  <div class="sr-item-icon">🔌</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">{{ item.title }}</div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags">
                      <span class="tag t-tl" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                    </div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span>⬇ {{ formatNum(item.downloads || 0) }}</span>
                      <span>👍 {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- 工具 -->
              <template v-else-if="item.type === 'tool'">
                <div class="sr-item-row">
                  <div class="sr-item-icon">🛠</div>
                  <div class="sr-item-content">
                    <div class="sr-item-title">
                      {{ item.title }}
                      <span v-if="item.price" class="sr-price" :class="item.price === '免费' ? 'free' : 'paid'">{{ item.price }}</span>
                    </div>
                    <div class="sr-item-exc">{{ item.excerpt }}</div>
                    <div class="sr-item-tags">
                      <span class="tag" v-for="tag in item.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
                    </div>
                    <div class="sr-item-meta">
                      <span class="sr-meta-author">{{ item.author }}</span>
                      <div class="dot"></div>
                      <span>👁 {{ formatNum(item.views) }}</span>
                      <span>👍 {{ formatNum(item.likes) }}</span>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </template>

          <!-- 无结果 -->
          <template v-else>
            <div class="sr-empty">
              <div style="font-size:32px;margin-bottom:10px">🔍</div>
              <div style="font-size:14px;color:var(--tx2);margin-bottom:6px">未找到相关内容</div>
              <div style="font-size:12px;color:var(--tx3)">尝试更换关键词或切换搜索模式</div>
            </div>
          </template>
        </template>

        <!-- AI 语义模式 -->
        <template v-else>
          <div class="sr-ai-wrap">
            <!-- AI 来源标注 -->
            <div class="sr-ai-sources">
              <div class="sr-ai-src-lbl">
                <svg width="13" height="13" viewBox="0 0 12 12" fill="none" style="color:var(--amber)">
                  <path d="M6 1.5L7.2 4.8L10.5 6L7.2 7.2L6 10.5L4.8 7.2L1.5 6L4.8 4.8Z" stroke="currentColor" stroke-width="1.2" fill="none"/>
                </svg>
                AI 综合了社区内容进行回答
              </div>
              <div class="sr-ai-src-chips">
                <span class="sr-ai-chip">📝 帖子</span>
                <span class="sr-ai-chip">🤖 模型</span>
                <span class="sr-ai-chip">📦 数据集</span>
                <span class="sr-ai-chip">✨ Skills</span>
              </div>
            </div>

            <!-- AI 回答正文 -->
            <div class="sr-ai-answer">
              <div v-if="aiLoading && !aiAnswer" class="sr-ai-loading">
                <div class="sr-ai-dot"></div>
                <div class="sr-ai-dot"></div>
                <div class="sr-ai-dot"></div>
              </div>
              <div v-else class="sr-ai-body" v-html="renderAiMd(aiAnswer)"></div>
              <div v-if="aiLoading" class="sr-ai-cursor"></div>
            </div>

            <!-- AI 回答操作栏 -->
            <div v-if="aiDone" class="sr-ai-actions">
              <button class="sr-ai-act">👍 有帮助</button>
              <button class="sr-ai-act">👎 不准确</button>
              <button class="sr-ai-act">🔄 重新生成</button>
              <span class="sr-ai-disclaimer">AI 的回答未必完全准确，请注意核查</span>
            </div>

            <!-- 继续提问 -->
            <div v-if="aiDone" class="sr-ai-follow">
              <input class="sr-ai-finp" placeholder="继续追问..." @keydown.enter="e => { inputVal = (e.target as HTMLInputElement).value; onSearch() }" />
              <button class="sr-ai-fsend">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
          </div>

          <!-- AI 模式下的资源列表 -->
          <div v-if="!loading && filteredResults.length" class="sr-ai-resources">
            <div class="sr-ai-res-lbl">相关资源</div>
            <div
              v-for="item in filteredResults.slice(0, 8)"
              :key="item.id"
              class="sr-ai-res-item"
            >
              <div class="sr-ai-res-icon">{{ item.icon || (item.type === 'post' ? '📝' : item.type === 'video' ? '🎬' : '📄') }}</div>
              <div class="sr-ai-res-info">
                <div class="sr-ai-res-title">{{ item.title }}</div>
                <div class="sr-ai-res-meta">{{ item.author }} · {{ item.type === 'post' ? '帖子' : item.type === 'video' ? '视频' : item.type === 'model' ? '模型' : item.type === 'dataset' ? '数据集' : item.type === 'skill' ? 'Skill' : item.type === 'mcp' ? 'MCP' : '工具' }}</div>
              </div>
              <div class="sr-ai-res-stat">👍 {{ formatNum(item.likes) }}</div>
            </div>
          </div>
        </template>
      </div>

      <!-- ── 右侧边栏 ─────────────────────────────────────── -->
      <div class="sr-side">
        <!-- 关键词模式：相关搜索 -->
        <template v-if="mode === 'kw'">
          <div class="sr-side-block">
            <div class="sec-lbl">相关搜索</div>
            <div class="sr-related">
              <div
                v-for="kw in relatedKeywords"
                :key="kw"
                class="sr-rel-item"
                @click="clickRelated(kw)"
              >
                <svg width="10" height="10" viewBox="0 0 12 12" fill="none" style="color:var(--tx3);flex-shrink:0">
                  <circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.3"/>
                  <line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
                <span>{{ kw }}</span>
              </div>
            </div>
          </div>

          <!-- 热门话题 -->
          <div class="sr-side-block" style="margin-top:14px">
            <div class="sec-lbl">热门话题</div>
            <div class="sr-hot-tags">
              <span v-for="tag in ['LLM','RAG','微调','Agent','多模态','RLHF','Diffusion','MCP','DeepSeek','LoRA']" :key="tag"
                class="tci" style="font-size:11px;padding:4px 10px"
                @click="clickRelated(tag)">{{ tag }}</span>
            </div>
          </div>
        </template>

        <!-- AI 模式：资源推荐卡片 -->
        <template v-else>
          <div class="sr-side-block">
            <div class="sec-lbl">相关资源推荐</div>
            <div v-for="item in filteredResults.slice(0, 6)" :key="item.id" class="sr-res-card">
              <div class="sr-res-card-icon">{{ item.icon || '📄' }}</div>
              <div class="sr-res-card-info">
                <div class="sr-res-card-title">{{ item.title }}</div>
                <div class="sr-res-card-meta">
                  <span class="tag" style="font-size:9px">{{ item.type === 'post' ? '帖子' : item.type === 'video' ? '视频' : item.type === 'model' ? '模型' : item.type === 'dataset' ? '数据集' : item.type === 'skill' ? 'Skill' : item.type === 'mcp' ? 'MCP' : '工具' }}</span>
                  <span style="color:var(--tx3);font-size:10px">👍 {{ formatNum(item.likes) }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 整体布局 ───────────────────────────────────────────────── */
#page-search {
  flex-direction: column;
  overflow: hidden;
}

/* ── 顶部搜索栏 ─────────────────────────────────────────────── */
.sr-top {
  flex-shrink: 0;
  border-bottom: .5px solid var(--bd);
  background: var(--s1);
}

.sr-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: .5px solid var(--bd);
}

.sr-inp {
  flex: 1;
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 7px;
  padding: 7px 12px;
  color: var(--tx);
  font-size: 13px;
  font-family: var(--fn);
  outline: none;
  transition: border-color .15s;
}
.sr-inp:focus { border-color: var(--amber); }
.sr-inp::placeholder { color: var(--tx3); }

.sr-btn {
  height: 32px;
  padding: 0 16px;
  border-radius: 7px;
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

/* 模式切换 */
.sr-mtog {
  display: flex;
  gap: 3px;
  flex-shrink: 0;
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 7px;
  padding: 3px;
}
.sr-mb {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 5px;
  font-size: 11px;
  border: none;
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
  white-space: nowrap;
}
.sr-mb.on {
  background: var(--amber);
  color: #1a0e00;
  font-weight: 500;
}

/* 分类 Tab + 排序行 */
.sr-tabs-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  gap: 12px;
}

.sr-tabs {
  display: flex;
  gap: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.sr-tabs::-webkit-scrollbar { display: none; }

.sr-tab {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 13px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  border: none;
  background: transparent;
  border-bottom: 2px solid transparent;
  margin-bottom: -.5px;
  transition: all .15s;
  white-space: nowrap;
  font-family: var(--fn);
}
.sr-tab:hover:not(.on) { color: var(--tx); }
.sr-tab.on { color: var(--al); border-bottom-color: var(--amber); }

.sr-tab-cnt {
  font-size: 9.5px;
  color: var(--tx3);
  background: var(--s3);
  border-radius: 8px;
  padding: 1px 5px;
  min-width: 16px;
  text-align: center;
}
.sr-tab.on .sr-tab-cnt { background: var(--ad); color: var(--al); }

/* 排序 */
.sr-sorts {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
.sr-sort {
  padding: 3px 9px;
  border-radius: 5px;
  font-size: 11px;
  border: .5px solid var(--bd);
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
  white-space: nowrap;
}
.sr-sort:hover { color: var(--tx); border-color: var(--bd2); }
.sr-sort.on { background: var(--ad); border-color: var(--amber); color: var(--al); }

/* ── 主体区域 ───────────────────────────────────────────────── */
.sr-body {
  flex: 1;
  display: flex;
  overflow: hidden;
}

/* ── 左侧结果区 ─────────────────────────────────────────────── */
.sr-main {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px;
  border-right: .5px solid var(--bd);
  min-width: 0;
}

.sr-count {
  font-size: 11.5px;
  color: var(--tx3);
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: .5px solid var(--bd);
}
.sr-count strong { color: var(--tx2); }

/* 搜索结果项 */
.sr-item {
  padding: 14px 0;
  border-bottom: .5px solid var(--bd);
  cursor: pointer;
  transition: background .12s;
}
.sr-item:last-child { border-bottom: none; }
.sr-item:hover { background: rgba(255,255,255,.02); margin: 0 -8px; padding: 14px 8px; border-radius: 8px; }

.sr-item-head { margin-bottom: 5px; }

.sr-item-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
  line-height: 1.4;
  margin-bottom: 6px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sr-item-title:hover { color: var(--al); }

.sr-item-exc {
  font-size: 12px;
  color: var(--tx2);
  line-height: 1.65;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.sr-item-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.sr-item-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--tx3);
}

.sr-meta-author { color: var(--tx2); font-size: 11px; }
.sr-meta-date { font-size: 10.5px; }

.sr-meta-stats {
  display: flex;
  gap: 10px;
  margin-left: auto;
  font-size: 11px;
  color: var(--tx3);
}

/* 行内布局（模型/数据集/工具等） */
.sr-item-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.sr-item-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--s2);
  border: .5px solid var(--bd);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}

.sr-item-content { flex: 1; min-width: 0; }

/* 价格标签 */
.sr-price {
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 4px;
  font-weight: 500;
}
.sr-price.free { background: var(--gd); color: var(--green); }
.sr-price.paid { background: var(--ad); color: var(--al); }

/* 骨架屏 */
.sr-skeleton { cursor: default; }
.sr-sk-title { height: 16px; background: var(--s3); border-radius: 4px; width: 65%; margin-bottom: 8px; animation: pulse 1.2s infinite; }
.sr-sk-exc { height: 12px; background: var(--s2); border-radius: 4px; width: 90%; margin-bottom: 6px; animation: pulse 1.2s infinite .1s; }
.sr-sk-meta { height: 10px; background: var(--s2); border-radius: 4px; width: 40%; animation: pulse 1.2s infinite .2s; }
@keyframes pulse { 0%,100%{opacity:.5} 50%{opacity:1} }

/* 空状态 */
.sr-empty {
  text-align: center;
  padding: 60px 0;
}

/* ── AI 语义模式 ─────────────────────────────────────────────── */
.sr-ai-wrap {
  background: var(--s1);
  border: .5px solid var(--bd2);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 16px;
}

.sr-ai-sources {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.sr-ai-src-lbl {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--tx3);
  flex-shrink: 0;
}

.sr-ai-src-chips {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.sr-ai-chip {
  font-size: 10px;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--s2);
  border: .5px solid var(--bd2);
  color: var(--tx3);
}

.sr-ai-answer {
  min-height: 80px;
  position: relative;
}

.sr-ai-loading {
  display: flex;
  gap: 5px;
  align-items: center;
  padding: 12px 0;
}

.sr-ai-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--amber);
  animation: aiDot 1.2s infinite;
}
.sr-ai-dot:nth-child(2) { animation-delay: .2s; }
.sr-ai-dot:nth-child(3) { animation-delay: .4s; }
@keyframes aiDot { 0%,80%,100%{opacity:.2;transform:scale(.8)} 40%{opacity:1;transform:scale(1)} }

.sr-ai-body {
  font-size: 13px;
  color: var(--tx);
  line-height: 1.8;
}
.sr-ai-body :deep(strong) { color: var(--al); font-weight: 600; }
.sr-ai-body :deep(em) { color: var(--tx3); font-style: italic; }
.sr-ai-body :deep(h1), .sr-ai-body :deep(h2), .sr-ai-body :deep(h3) { color: var(--tx); margin: 10px 0 6px; font-size: 13px; }
.sr-ai-body :deep(ul) { margin: 6px 0 6px 16px; }
.sr-ai-body :deep(li) { margin-bottom: 4px; color: var(--tx2); font-size: 12.5px; }
.sr-ai-body :deep(p) { margin-bottom: 8px; }

.sr-ai-cursor {
  display: inline-block;
  width: 2px;
  height: 14px;
  background: var(--amber);
  border-radius: 1px;
  animation: blink .7s infinite;
  vertical-align: text-bottom;
  margin-left: 2px;
}
@keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }

.sr-ai-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: .5px solid var(--bd);
  flex-wrap: wrap;
}

.sr-ai-act {
  padding: 4px 10px;
  border-radius: 5px;
  font-size: 11px;
  border: .5px solid var(--bd2);
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
}
.sr-ai-act:hover { background: var(--s2); color: var(--tx); }

.sr-ai-disclaimer {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--tx3);
  font-style: italic;
}

.sr-ai-follow {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 8px;
  padding: 8px 10px;
  transition: border-color .15s;
}
.sr-ai-follow:focus-within { border-color: var(--amber); }

.sr-ai-finp {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--tx);
  font-size: 12px;
  font-family: var(--fn);
  outline: none;
}
.sr-ai-finp::placeholder { color: var(--tx3); }

.sr-ai-fsend {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background: var(--amber);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #1a0e00;
  flex-shrink: 0;
  transition: background .12s;
}
.sr-ai-fsend:hover { background: var(--al); }

/* AI 模式资源列表 */
.sr-ai-resources {
  margin-top: 4px;
}

.sr-ai-res-lbl {
  font-size: 10px;
  color: var(--tx3);
  text-transform: uppercase;
  letter-spacing: .06em;
  margin-bottom: 8px;
  font-weight: 500;
}

.sr-ai-res-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: .5px solid var(--bd);
  cursor: pointer;
  transition: all .12s;
}
.sr-ai-res-item:last-child { border-bottom: none; }
.sr-ai-res-item:hover .sr-ai-res-title { color: var(--al); }

.sr-ai-res-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--s2);
  border: .5px solid var(--bd);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  flex-shrink: 0;
}

.sr-ai-res-info { flex: 1; min-width: 0; }
.sr-ai-res-title { font-size: 12.5px; color: var(--tx); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .12s; }
.sr-ai-res-meta { font-size: 10.5px; color: var(--tx3); margin-top: 2px; }
.sr-ai-res-stat { font-size: 11px; color: var(--tx3); flex-shrink: 0; }

/* ── 右侧边栏 ───────────────────────────────────────────────── */
.sr-side {
  width: 230px;
  flex-shrink: 0;
  overflow-y: auto;
  padding: 14px;
}

.sr-side-block {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 10px;
  padding: 12px;
}

/* 相关搜索 */
.sr-related { display: flex; flex-direction: column; gap: 2px; }

.sr-rel-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 8px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  transition: all .12s;
}
.sr-rel-item:hover { background: var(--s2); color: var(--al); }
.sr-rel-item:hover svg { color: var(--amber) !important; }

/* 热门话题 */
.sr-hot-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }

/* AI 模式资源卡片 */
.sr-res-card {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 0;
  border-bottom: .5px solid var(--bd);
  cursor: pointer;
}
.sr-res-card:last-child { border-bottom: none; }
.sr-res-card:hover .sr-res-card-title { color: var(--al); }

.sr-res-card-icon {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  background: var(--s2);
  border: .5px solid var(--bd);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  flex-shrink: 0;
}

.sr-res-card-info { flex: 1; min-width: 0; }
.sr-res-card-title {
  font-size: 11.5px;
  color: var(--tx);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  transition: color .12s;
  margin-bottom: 4px;
}
.sr-res-card-meta { display: flex; align-items: center; gap: 5px; }
</style>
