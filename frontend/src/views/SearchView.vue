<!-- 中文：搜索视图。支持社区与 Web 搜索、聚合多种内容类型并提供 AI 搜索体验。 -->
<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { SearchApi } from '@/api/endpoints'
import type { SearchResponse } from '@/types'
import { aiChatStream, type ChatMessage } from '@/composables/useDeepSeekAi'
import { renderMarkdown } from '@/utils/markdown'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()
const aiAuthRequired = ref(false)

// ─── 搜索状态 ───────────────────────────────────────────────
type SearchMode = 'kw' | 'ai'
type ContentTab = 'all' | 'post' | 'video' | 'idea' | 'model' | 'dataset' | 'skill' | 'mcp' | 'tool' | 'service'
type SortType = '综合' | '最新' | '收藏最多' | '热度最高'

const query = ref((route.query.q as string) || '')
const inputVal = ref(query.value)
const mode = ref<SearchMode>((route.query.mode as SearchMode) || 'kw')
const contentTab = ref<ContentTab>((route.query.tab as ContentTab) || 'all')
const sort = ref<SortType>('综合')
const loading = ref(false)
const aiLoading = ref(false)
const aiDone = ref(false)
const aiError = ref('')

// ─── AI 流式输出 ─────────────────────────────────────────────
const aiAnswer = ref('')
const followInput = ref('')
const followInputEl = ref<HTMLInputElement | null>(null)

// ─── 搜索结果数据（统一视图模型）─────────────────────────────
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
  srcIcon?: string
  srcColor?: string
  srcName?: string
  cover?: string
}

const allResults = ref<SearchResult[]>([])
const relatedKeywords = ref<string[]>([])

// ─── 分类 Tab 配置 ─────────────────────────────────────────────
const contentTabs: { key: ContentTab; label: string }[] = [
  { key: 'all',     label: '全部'   },
  { key: 'post',    label: '帖子'   },
  { key: 'video',   label: '视频'   },
  { key: 'idea',    label: 'Ideas'  },
  { key: 'model',   label: '模型'   },
  { key: 'dataset', label: '数据集' },
  { key: 'skill',   label: 'Skills' },
  { key: 'mcp',     label: 'MCP'    },
  { key: 'tool',    label: '工具'   },
  { key: 'service', label: '服务'   },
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

function isSearchMode(target: SearchMode) {
  return mode.value === target
}

// ─── 将后端 SearchResponse 转换为统一的 SearchResult[] ──────
const srcColors = ['#5a9fd4','#d4844a','#4a9d6f','#9d4a8a','#4a6d9d','#9d8a4a']

function mapSearchResponse(data: SearchResponse): SearchResult[] {
  const results: SearchResult[] = []
  let ci = 0
  const nextColor = () => srcColors[ci++ % srcColors.length]

  // posts
  for (const p of (data.posts || [])) {
    results.push({
      id: p.id, type: (p.type === 'video' ? 'video' : 'post') as ContentTab,
      title: p.title, excerpt: p.excerpt,
      author: p.author?.nickname || p.author?.username || '匿名',
      date: p.createdAt?.slice(0, 10) || '', views: p.views || 0, likes: p.likes || 0,
      comments: p.comments || 0, tags: p.tags || [],
      srcIcon: (p.author?.nickname || 'K')[0].toUpperCase(), srcColor: nextColor(),
      srcName: p.author?.nickname || p.author?.username || 'kapibala',
      cover: `linear-gradient(135deg,#1a2a4a 0%,#2d4a7a 100%)`
    })
  }

  // videos
  for (const v of (data.videos || [])) {
    results.push({
      id: v.id, type: 'video',
      title: v.title, excerpt: v.description,
      author: ('nickname' in v.author ? v.author.nickname : v.author.name) || '匿名',
      date: v.publishedAt?.slice(0, 10) || '', views: v.views || 0, likes: v.likes || 0,
      tags: v.tags || [], icon: '🎬',
      srcIcon: 'V', srcColor: nextColor(), srcName: ('nickname' in v.author ? v.author.nickname : v.author.name) || '',
      cover: `linear-gradient(135deg,#2a0a3a 0%,#5a1a7a 100%)`
    })
  }

  // models
  for (const m of (data.models || [])) {
    const authorName = 'nickname' in m.author ? m.author.nickname : m.author?.name
    results.push({
      id: m.id, type: 'model',
      title: m.displayName || m.name, excerpt: m.description,
      author: authorName || '匿名',
      date: m.createdAt?.slice(0, 10) || '', views: m.downloads || 0, likes: m.likes || 0,
      downloads: m.downloads, tags: m.tags || [], icon: '🤖',
      srcIcon: 'M', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#2a2a0a 0%,#5a5a1a 100%)`
    })
  }

  // datasets
  for (const d of (data.datasets || [])) {
    const authorName = 'nickname' in d.author ? d.author.nickname : d.author?.name
    results.push({
      id: d.id, type: 'dataset',
      title: d.name, excerpt: d.description,
      author: authorName || '匿名',
      date: d.updatedAt?.slice(0, 10) || '', views: d.downloads || 0, likes: d.likes || 0,
      downloads: d.downloads, tags: d.tags || [], icon: '📦',
      srcIcon: 'D', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#3a1a1a 0%,#6a2a2a 100%)`
    })
  }

  // tools
  for (const t of (data.tools || [])) {
    const authorName = t.author && 'nickname' in t.author ? t.author.nickname : t.author?.name
    results.push({
      id: t.id, type: 'tool',
      title: t.name, excerpt: t.description || t.tagline,
      author: authorName || '匿名',
      date: '', views: t.stars || 0, likes: t.stars || 0,
      tags: t.tags || [], icon: '🛠',
      price: t.pricing === 'free' ? '免费' : t.pricing === 'paid' ? '付费' : '免费增值',
      srcIcon: 'T', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#1a1a3a 0%,#2a2a6a 100%)`
    })
  }

  // skills
  for (const s of (data.skills || [])) {
    const authorName = s.author && 'nickname' in s.author ? s.author.nickname : s.author?.name
    results.push({
      id: s.id, type: 'skill',
      title: s.name, excerpt: s.description,
      author: authorName || '匿名',
      date: s.createdAt?.slice(0, 10) || '', views: s.downloads || 0, likes: s.likes || 0,
      downloads: s.downloads, tags: s.tags || [], icon: '✨',
      srcIcon: 'S', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#2a1a3a 0%,#4a2a6a 100%)`
    })
  }

  // mcp
  for (const m of (data.mcp || [])) {
    const authorName = m.author && 'nickname' in m.author ? m.author.nickname : m.author?.name
    results.push({
      id: m.id, type: 'mcp',
      title: m.name, excerpt: m.description,
      author: authorName || '匿名',
      date: m.createdAt?.slice(0, 10) || '', views: 0, likes: 0,
      tags: m.tags || [], icon: '🔌',
      srcIcon: 'M', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#2a2a1a 0%,#4a4a2a 100%)`
    })
  }

  // services
  for (const s of (data.services || [])) {
    const authorName = s.author && 'nickname' in s.author ? s.author.nickname : ''
    results.push({
      id: s.id, type: 'service',
      title: s.title, excerpt: s.description,
      author: authorName || '匿名',
      date: s.createdAt?.slice(0, 10) || '', views: s.ordersCount || 0, likes: s.reviewsCount || 0,
      tags: s.tags || [], icon: '💼',
      price: s.price > 0 ? `¥${s.price}` : '免费',
      srcIcon: 'S', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#0a2a2a 0%,#1a5a5a 100%)`
    })
  }
  // ideas
  for (const idea of (data.ideas || [])) {
    const authorName = idea.author?.nickname || ''
    results.push({
      id: idea.id, type: 'idea' as ContentTab,
      title: idea.name, excerpt: idea.tagline || idea.description,
      author: authorName || '匿名',
      date: idea.createdAt?.slice(0, 10) || '', views: idea.views || 0, likes: idea.likes || 0,
      comments: idea.comments || 0, tags: idea.tags || [], icon: '💡',
      downloads: idea.forks,
      srcIcon: idea.icon || 'I', srcColor: nextColor(), srcName: authorName || '',
      cover: `linear-gradient(135deg,#1a3a2a 0%,#2a6a4a 100%)`
    })
  }
  return results
}
// ─── AI 真实后端回答 ────────────────────────────────────────────
const aiSourceResults = computed(() => allResults.value.slice(0, 8))
let aiAbort: AbortController | null = null
let aiStreamSeq = 0

function buildSourceContext() {
  if (!aiSourceResults.value.length) return '本次社区检索没有返回匹配内容。'
  return aiSourceResults.value.map((item, idx) => {
    const tags = item.tags?.length ? `标签：${item.tags.slice(0, 5).join('、')}` : '标签：无'
    return [
      `[${idx + 1}] ${typeLabel(item.type)}：${item.title}`,
      `作者：${item.author || '匿名'}；热度：${item.views || 0} 浏览、${item.likes || 0} 赞；时间：${item.date || '未知'}`,
      `摘要：${item.excerpt || '暂无摘要'}`,
      tags
    ].join('\n')
  }).join('\n\n')
}

function buildAiSearchMessages(): ChatMessage[] {
  const hasSources = aiSourceResults.value.length > 0
  return [
    {
      role: 'system',
      content: [
        '你是 kapibala 社区的 AI 搜索助手，需要在「社区精选检索」与「模型通用知识」之间做加权融合。',
        '答题策略（按优先级降序）：',
        '1. ⭐⭐⭐ 高权重：用户提供的【社区检索结果】是首选依据。任何与社区已有资源、作者、讨论直接相关的事实必须以检索结果为准，并用 [1]、[2] 等编号引用，编号只能来自检索结果列表。',
        '2. ⭐⭐ 中权重：当问题需要概念解释、行业背景、通用教程、最佳实践等社区结果未覆盖的内容时，可调用你自己的知识补足，但必须以「（综合资料）」或独立段落清晰标注，避免与社区引用混淆。',
        '3. ⭐ 低权重 / 禁止：不要编造社区里不存在的作者、链接、点赞数、评论或具体帖子；不要把模型知识伪装成社区资料；不要给已删除/未在检索结果中的内容编引用编号。',
        '4. 若社区检索结果与问题强相关，请优先呈现并引用它们，模型知识仅作为补充与延展；若社区结果稀少或无关，则以模型知识为主体回答，并在末尾提示用户「社区暂无直接相关内容，以下来自通用资料」。',
        '5. 输出使用 Markdown，建议结构：核心结论 → 社区资源（含 [N] 引用，若有） → 扩展知识 / 进一步阅读（标注「综合资料」） → 下一步建议。',
        '6. 如果回答与社区资源完全无关，可以省略「社区资源」段落，但需要在开头说明此次回答未引用社区内容。'
      ].join('\n')
    },
    {
      role: 'user',
      content: [
        `用户问题：${query.value}`,
        '',
        `社区检索是否命中：${hasSources ? `是（共 ${aiSourceResults.value.length} 条，已按相关度排序）` : '否（本次无社区命中，可基于通用知识作答并明示）'}`,
        '社区检索结果（高权重，必须按 [N] 引用）：',
        buildSourceContext(),
        '',
        '请按上述策略综合社区检索结果与你的通用知识作答；优先引用社区内容，必要时用模型知识补足，并清晰标注来源。'
      ].join('\n')
    }
  ]
}

function stopAiStream() {
  if (aiAbort) {
    aiAbort.abort()
    aiAbort = null
  }
  aiLoading.value = false
}

function startAiStream() {
  if (!query.value.trim()) return
  // 未登录：直接弹登录框，省去一次往返
  if (!auth.isLoggedIn) {
    aiAuthRequired.value = true
    aiError.value = '请先登录后再使用 AI 搜索。'
    ui.openLogin()
    return
  }
  stopAiStream()
  const seq = ++aiStreamSeq
  aiAnswer.value = ''
  aiError.value = ''
  aiAuthRequired.value = false
  aiLoading.value = true
  aiDone.value = false

  aiAbort = aiChatStream(
    buildAiSearchMessages(),
    (delta) => {
      if (seq !== aiStreamSeq) return
      aiAnswer.value += delta
    },
    (fullText) => {
      if (seq !== aiStreamSeq) return
      if (fullText) aiAnswer.value = fullText
      aiLoading.value = false
      aiDone.value = true
      aiAbort = null
    },
    (err) => {
      if (seq !== aiStreamSeq) return
      aiLoading.value = false
      aiDone.value = Boolean(aiAnswer.value)
      aiError.value = err || 'AI 搜索服务暂时不可用，请稍后重试。'
      aiAbort = null
    },
    'deepseek-chat',
    'chat',
    {
      // session 过期等场景：后端返 AI_AUTH_REQUIRED → 这里直接拉登录
      onAuthRequired: (message) => {
        if (seq !== aiStreamSeq) return
        aiLoading.value = false
        aiDone.value = false
        aiAuthRequired.value = true
        aiError.value = message
        aiAbort = null
        ui.openLogin()
      }
    }
  )
}

function renderAiMd(text: string): string {
  if (!text) return ''
  const withCitations = text.replace(/\[(\d+)\]/g, '<sup class="ai-cite">$1</sup>')
  return renderMarkdown(withCitations)
}


// ─── 执行搜索（真实 API 调用）─────────────────────────────────
async function doSearch() {
  if (!query.value.trim()) return
  loading.value = true
  stopAiStream()
  aiAnswer.value = ''
  aiDone.value = false
  aiError.value = ''

  router.replace({ name: 'search', query: { q: query.value, mode: mode.value, tab: contentTab.value } })

  try {
    const data = await SearchApi.global(query.value)
    allResults.value = mapSearchResponse(data)
  } catch (e) {
    console.warn('[SearchView] API search failed', e)
    allResults.value = []
  }

  // 获取相关搜索建议
  try {
    const { suggestions } = await SearchApi.suggestions(query.value)
    relatedKeywords.value = suggestions || []
  } catch {
    const kw = query.value
    relatedKeywords.value = [`${kw} 入门教程`, `${kw} 原理详解`, `${kw} 微调方法`, `${kw} 工程实践`, `${kw} 开源模型`]
  }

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
  if (m === 'kw') stopAiStream()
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
  const m: Record<ContentTab, string> = { all:'全部', post:'帖子', video:'视频', idea:'Ideas', model:'模型', dataset:'数据集', skill:'Skill', mcp:'MCP', tool:'工具', service:'服务' }
  return m[t]
}

function typeIcon(t: ContentTab) {
  const m: Record<ContentTab, string> = { all:'🌐', post:'📝', video:'🎬', idea:'💡', model:'🤖', dataset:'📦', skill:'✨', mcp:'🔌', tool:'🛠', service:'💼' }
  return m[t]
}

function openResult(item: SearchResult) {
  if (item.type === 'post') router.push({ name: 'post', params: { id: item.id } })
  else if (item.type === 'video') router.push({ name: 'videoDetail', params: { id: item.id } })
  else if (item.type === 'idea') router.push({ name: 'idea-detail', params: { id: item.id } })
  else if (item.type === 'tool') router.push({ name: 'tools', query: { q: item.title } })
  else {
    const kindMap: Partial<Record<ContentTab, string>> = {
      model: 'models',
      dataset: 'datasets',
      skill: 'skills',
      mcp: 'mcp',
      service: 'services'
    }
    const kind = kindMap[item.type]
    if (kind) router.push({ name: 'plaza-detail', params: { kind, id: item.id } })
  }
}

onMounted(() => { if (query.value) doSearch() })
onBeforeUnmount(() => stopAiStream())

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

    <!-- ── 顶部搜索栏（仅关键词模式） ───────────────────────── -->
    <div class="sr-top" v-if="mode === 'kw'">
      <!-- 搜索框行 -->
      <div class="sr-bar">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style="color:var(--tx3);flex-shrink:0">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.4"/>
          <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <input v-model="inputVal" class="sr-inp" placeholder="搜索帖子、模型、工具、数据集..." @keydown="onKeydown" />
        <button class="sr-btn" @click="onSearch">搜索</button>
        <div class="sr-divider"></div>
        <button class="sr-mode-btn" :class="{ on: isSearchMode('kw') }" @click="switchMode('kw')">
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.3"/><line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
          关键词
        </button>
        <button class="sr-mode-btn ai" :class="{ on: isSearchMode('ai') }" @click="switchMode('ai')">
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

          <!-- 问题气泡 -->
          <div class="sr-ai-question-bubble">
            <span class="sr-ai-q-text">{{ query }}</span>
          </div>

          <!-- 加载中 -->
          <div v-if="aiLoading && !aiAnswer" class="sr-ai-thinking">
            <div class="sr-ai-dot"></div>
            <div class="sr-ai-dot"></div>
            <div class="sr-ai-dot"></div>
            <span style="font-size:11.5px;color:var(--tx3);margin-left:4px">AI 正在综合社区内容...</span>
          </div>

          <!-- AI 回答正文 -->
          <div v-if="aiError" class="sr-ai-error">
            <span>{{ aiError }}</span>
            <button v-if="aiAuthRequired" @click="ui.openLogin()">去登录</button>
            <button v-else @click="startAiStream">重试</button>
          </div>
          <div class="sr-ai-answer-wrap">
            <div class="sr-ai-body" v-html="renderAiMd(aiAnswer)"></div>
            <span v-if="aiLoading && aiAnswer" class="sr-ai-cursor"></span>
          </div>

          <!-- 来源角标说明 -->
          <div v-if="aiDone && aiSourceResults.length" class="sr-ai-cites">
            <div v-for="(item, idx) in aiSourceResults.slice(0, 4)" :key="item.id" class="sr-ai-cite-row" @click="openResult(item)">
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
            <button class="sr-ai-fb-btn" @click="startAiStream">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M2 7a5 5 0 1110 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M12 7l-1.5-2M12 7l-1.5 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
              重新生成
            </button>
            <span class="sr-ai-disclaimer">AI 的回答未必完全准确，请注意核查</span>
          </div>

          <!-- 继续追问输入框 -->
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

        <!-- 右侧：资源卡片列表 -->
        <div class="sr-ai-side">
          <div class="sr-ai-side-header">
            <div class="sr-ai-side-ico-row">
              <div v-for="(item, i) in aiSourceResults.slice(0, 4)" :key="item.id"
                class="sr-ai-side-ico" :style="`background:${item.srcColor};z-index:${4-i};margin-left:${i > 0 ? '-6px' : '0'}`">
                {{ item.srcIcon }}
              </div>
            </div>
            <span class="sr-ai-side-cnt">{{ aiSourceResults.length }} 个资源</span>
            <button class="sr-ai-side-more">⋯</button>
          </div>

          <div class="sr-ai-side-list">
            <div v-for="item in aiSourceResults" :key="item.id" class="sr-ai-side-item" @click="openResult(item)">
              <div class="sr-ai-side-cover" :style="`background:${item.cover || item.srcColor}`">
                <span class="sr-ai-side-cover-icon">{{ item.icon || typeIcon(item.type) }}</span>
                <span class="sr-ai-side-cover-type">{{ typeLabel(item.type) }}</span>
              </div>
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

.sr-ai-col {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 24px 0;
  border-right: .5px solid var(--bd);
}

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
  cursor: pointer;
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
.sr-ai-fsend.on { background: var(--amber); color: #1a0e00; }
.sr-ai-fsend:hover { background: var(--amber); color: #1a0e00; }

/* ── 右侧资源卡片列 */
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

.sr-ai-side-item {
  cursor: pointer;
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

/* AI 模式 问题气泡 */
.sr-ai-question-bubble {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 20px;
  padding-top: 4px;
}
.sr-ai-q-text {
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 18px;
  padding: 8px 16px;
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
  max-width: 80%;
  word-break: break-word;
  line-height: 1.5;
}
</style>
