<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ToolApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import type { Tool as ApiTool } from '@/types'

const ui = useUiStore()
const auth = useAuthStore()

type ToolFeature = { icon: string; label: string }
type ToolPlan = { name: string; price: string; desc: string; highlight?: boolean }
type ToolFaq = { q: string; a: string }
type ToolSimilar = { id: string; icon: string; name: string; rating: string; saves: string }
type ToolCard = {
  id: string
  icon: string
  iconBg: string
  name: string
  category: string
  desc: string
  pricing: string
  pricingBg: string
  pricingColor: string
  saves: string
  rating: string
}
type ToolView = ToolCard & {
  tagline: string
  features: ToolFeature[]
  plans: ToolPlan[]
  codeExample: string
  faqItems: ToolFaq[]
  similar: ToolSimilar[]
  url?: string
}

const toolDb: Record<string, ToolView> = {
  chatgpt: {
    id: 'chatgpt', icon: '🤖', iconBg: 'rgba(16,163,127,.15)', name: 'ChatGPT', category: '文本生成',
    desc: 'OpenAI旗舰对话，多模态全能', pricing: 'Freemium', pricingBg: 'var(--bld)', pricingColor: 'var(--blue)', saves: '12.4k', rating: '4.8',
    tagline: 'OpenAI 旗舰对话模型，支持多模态输入，GPT-4o 性能强大',
    features: [{ icon: '💬', label: '智能对话' }, { icon: '👁', label: '图像理解' }, { icon: '💻', label: '代码生成' }, { icon: '📝', label: '文案写作' }, { icon: '🔍', label: '知识问答' }, { icon: '🌐', label: '多语言' }],
    plans: [{ name: '免费版', price: '¥0', desc: '每日 50 次对话\nGPT-3.5 访问\n社区支持' }, { name: 'Plus', price: '$20/月', desc: '无限制对话\nGPT-4o 访问\n优先响应', highlight: true }, { name: 'Team', price: '$25/人/月', desc: '团队协作\n高级分析\n专属支持' }],
    codeExample: `from openai import OpenAI\nclient = OpenAI(api_key="sk-...")\nresponse = client.chat.completions.create(\n    model="gpt-4o",\n    messages=[{"role": "user", "content": "Hello!"}]\n)`,
    faqItems: [{ q: 'ChatGPT 免费版和 Plus 版有什么区别？', a: '免费版使用 GPT-3.5，Plus 版可访问 GPT-4o，响应速度更快，支持图像理解和更长上下文。' }, { q: '支持中文吗？', a: '完全支持中文，中文理解和生成质量非常高，是目前最好的中文 AI 助手之一。' }],
    similar: [{ id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' }, { id: 'claude', icon: '🟠', name: 'Claude', rating: '4.9', saves: '7.8k' }, { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.6', saves: '5.1k' }],
    url: 'https://chatgpt.com'
  },
  deepseek: {
    id: 'deepseek', icon: '🧠', iconBg: 'var(--bld)', name: 'DeepSeek', category: '文本生成',
    desc: '顶级开源，推理强，API成本低', pricing: 'Freemium', pricingBg: 'var(--bld)', pricingColor: 'var(--blue)', saves: '9.2k', rating: '4.9',
    tagline: '深度求索推出的顶级开源大语言模型，MoE 架构，性价比极高',
    features: [{ icon: '💬', label: '智能对话' }, { icon: '💻', label: '代码生成' }, { icon: '📝', label: '文案写作' }, { icon: '🔍', label: '知识问答' }, { icon: '🧮', label: '数学推理' }, { icon: '🌐', label: '多语言' }],
    plans: [{ name: '免费版', price: '¥0', desc: '每日 50 次对话\n基础模型访问\n社区支持' }, { name: 'Pro', price: '$0.27/1M tokens', desc: '无限制 API 调用\nDeepSeek-V3 完整访问\n128K 上下文', highlight: true }, { name: 'Enterprise', price: '定制', desc: '私有化部署\nSLA 保障\n专属技术支持' }],
    codeExample: `from openai import OpenAI\nclient = OpenAI(api_key="sk-...", base_url="https://api.deepseek.com")\nresponse = client.chat.completions.create(\n    model="deepseek-chat",\n    messages=[{"role": "user", "content": "Hello!"}]\n)`,
    faqItems: [{ q: 'DeepSeek 是免费的吗？', a: 'DeepSeek 提供免费的网页端使用和有限的 API 调用额度。API 按量计费价格极低，是目前最具性价比的大模型之一。' }, { q: 'DeepSeek 和 ChatGPT 相比如何？', a: 'DeepSeek-V3 在多项基准测试中接近 GPT-4-Turbo 水平，在代码生成和中文理解方面甚至更优。' }, { q: '可以本地部署吗？', a: '可以。DeepSeek 模型完全开源（MIT 许可），支持通过 vLLM、Ollama、llama.cpp 等工具本地部署。' }],
    similar: [{ id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' }, { id: 'claude', icon: '🟠', name: 'Claude', rating: '4.9', saves: '7.8k' }, { id: 'qwen', icon: '🌐', name: 'Qwen', rating: '4.7', saves: '3.2k' }],
    url: 'https://platform.deepseek.com'
  },
  midjourney: {
    id: 'midjourney', icon: '✦', iconBg: 'var(--ad)', name: 'Midjourney', category: '文生图',
    desc: '顶级AI绘图，v6效果惊艳', pricing: '付费', pricingBg: 'var(--ad)', pricingColor: 'var(--al)', saves: '8.9k', rating: '4.9',
    tagline: '全球顶级 AI 图像生成工具，v6 版本效果惊艳，风格多样',
    features: [{ icon: '🎨', label: '图像生成' }, { icon: '🖼', label: '风格迁移' }, { icon: '✏️', label: '图像编辑' }, { icon: '🔄', label: '变体生成' }, { icon: '📐', label: '精准控制' }, { icon: '🌈', label: '多种风格' }],
    plans: [{ name: 'Basic', price: '$10/月', desc: '200 图/月\n基础功能\n社区访问' }, { name: 'Standard', price: '$30/月', desc: '无限慢速生成\n15h 快速生成\n私信访问', highlight: true }, { name: 'Pro', price: '$60/月', desc: '无限慢速生成\n30h 快速生成\n隐私模式' }],
    codeExample: `/imagine prompt: a futuristic city at night,\ncyberpunk style, neon lights,\nultra detailed, 8k --ar 16:9 --v 6`,
    faqItems: [{ q: 'Midjourney 如何使用？', a: '通过 Discord 服务器使用 /imagine 命令生成图像，或访问 midjourney.com 使用网页版。' }, { q: '生成的图像版权归谁？', a: '付费用户对生成的图像拥有商业使用权，免费用户仅限个人非商业使用。' }],
    similar: [{ id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' }, { id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' }, { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.6', saves: '5.1k' }],
    url: 'https://www.midjourney.com'
  }
}

const fallbackCards: ToolCard[] = Object.values(toolDb).map(({ tagline, features, plans, codeExample, faqItems, similar, url, ...card }) => card)
const categoryMeta = ref<Array<{ key: string; name: string; count: number }>>([])
const toolItems = ref<ApiTool[]>([])
const toolDetailCache = ref<Record<string, ApiTool>>({})
const activeCategory = ref('全部')
const keyword = ref('')
const currentToolId = ref<string | null>(null)
const showDetail = ref(false)
const openFaq = ref<number | null>(null)
const reviewText = ref('')
const starRating = ref(5)
const favorited = ref(false)

const featureIcons = ['💬', '💻', '📝', '🔍', '🧠', '⚙️', '🌐', '📊', '🎨', '🧪']

function formatCompact(value?: number | string | null) {
  const num = Number(value || 0)
  if (!num) return '0'
  if (num >= 10000) return `${(num / 10000).toFixed(1)}w`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`
  return String(num)
}

function pricingMeta(pricing?: string) {
  const v = String(pricing || 'free').toLowerCase()
  if (v === 'paid') return { label: '付费', bg: 'var(--ad)', color: 'var(--al)' }
  if (v === 'freemium') return { label: 'Freemium', bg: 'var(--bld)', color: 'var(--blue)' }
  return { label: '免费', bg: 'rgba(91,171,110,.14)', color: 'var(--green)' }
}

function iconForTool(tool: Partial<ApiTool> & { slug?: string; name?: string; category?: string }) {
  const seed = `${tool.slug || ''}:${tool.name || ''}:${tool.category || ''}`.toLowerCase()
  if (seed.includes('search') || seed.includes('搜索')) return '🔍'
  if (seed.includes('video') || seed.includes('视频')) return '🎬'
  if (seed.includes('image') || seed.includes('图')) return '✦'
  if (seed.includes('voice') || seed.includes('audio') || seed.includes('语音')) return '🔊'
  if (seed.includes('code') || seed.includes('开发')) return '⌨️'
  if (seed.includes('chat') || seed.includes('gpt')) return '🤖'
  return '🧠'
}

function iconBg(icon: string) {
  return ({ '🤖': 'rgba(16,163,127,.15)', '🧠': 'var(--bld)', '✦': 'var(--ad)', '⌨️': 'rgba(90,159,212,.15)', '🔍': 'rgba(16,185,129,.15)', '🔊': 'rgba(50,180,120,.15)', '🎬': 'rgba(180,50,200,.15)' } as Record<string, string>)[icon] || 'var(--s2)'
}

function buildFeatures(tool: ApiTool): ToolFeature[] {
  const source = tool.tags?.length ? tool.tags.slice(0, 6) : ['智能对话', '多语言', '文档处理', '工作流']
  return source.map((label, index) => ({ icon: featureIcons[index % featureIcons.length], label }))
}

function buildFaq(tool: ApiTool): ToolFaq[] {
  return [
    { q: `${tool.name} 适合哪些使用场景？`, a: `${tool.name} 当前主要面向 ${tool.category} 相关场景，可用于团队生产、原型验证与个人效率提升。` },
    { q: `${tool.name} 是否支持商业使用？`, a: `具体商业授权以官方条款为准。当前页面展示的是平台聚合信息，建议在使用前确认官网价格、协议与 SLA。` },
    { q: `如何快速上手 ${tool.name}？`, a: `建议先访问官网了解功能边界，再结合平台里的教程、视频与评论区经验进行试用。` }
  ]
}

function buildPlans(tool: ApiTool): ToolPlan[] {
  const meta = pricingMeta(tool.pricing)
  return [
    { name: '试用版', price: meta.label === '付费' ? '限时体验' : '¥0', desc: '适合快速体验\n基础能力可用\n适合个人试用' },
    { name: '专业版', price: meta.label === '付费' ? '联系销售' : meta.label === 'Freemium' ? '按量升级' : '团队订阅', desc: '更高调用额度\n完整功能开放\n优先支持', highlight: true },
    { name: '企业版', price: '定制', desc: '权限隔离\n团队协作\n商业 SLA' }
  ]
}

function buildSimilar(tool: ApiTool): ToolSimilar[] {
  const pool = (toolItems.value.length ? toolItems.value : []).filter(item => item.id !== tool.id).slice(0, 4)
  return pool.map(item => ({
    id: item.id,
    icon: iconForTool(item),
    name: item.name,
    rating: (Number(item.rewardAmount || 0) > 0 ? Math.min(5, 4.5 + Number(item.rewardsCount || 0) / 1000) : 4.7).toFixed(1),
    saves: formatCompact(item.stars || item.rewardsCount || 0)
  }))
}

function buildCodeExample(tool: ApiTool) {
  return `# ${tool.name}\n# ${tool.tagline || tool.description}\nimport requests\n\nresponse = requests.get("${tool.url}")\nprint(response.status_code)`
}

function cardFromApi(tool: ApiTool): ToolCard {
  const pricing = pricingMeta(tool.pricing)
  const icon = toolDb[tool.slug]?.icon || iconForTool(tool)
  const category = tool.category || 'AI 工具'
  return {
    id: tool.id,
    icon,
    iconBg: toolDb[tool.slug]?.iconBg || iconBg(icon),
    name: tool.name,
    category,
    desc: tool.tagline || tool.description,
    pricing: pricing.label,
    pricingBg: pricing.bg,
    pricingColor: pricing.color,
    saves: formatCompact(tool.stars || tool.rewardsCount || 0),
    rating: (Number(tool.rewardAmount || 0) > 0 ? Math.min(5, 4.5 + Number(tool.rewardsCount || 0) / 1000) : 4.7).toFixed(1)
  }
}

function viewFromApi(tool: ApiTool): ToolView {
  const preset = toolDb[tool.slug]
  const card = cardFromApi(tool)
  return {
    ...card,
    tagline: tool.tagline || preset?.tagline || tool.description,
    features: preset?.features || buildFeatures(tool),
    plans: preset?.plans || buildPlans(tool),
    codeExample: preset?.codeExample || buildCodeExample(tool),
    faqItems: preset?.faqItems || buildFaq(tool),
    similar: preset?.similar || buildSimilar(tool),
    url: tool.url || preset?.url
  }
}

const categories = computed(() => {
  const dynamic = categoryMeta.value.map(item => item.name).filter(Boolean)
  const source = dynamic.length ? dynamic : Array.from(new Set(toolItems.value.map(item => item.category).filter(Boolean)))
  return ['全部', ...source]
})

const visibleCards = computed<ToolCard[]>(() => {
  const source = toolItems.value.length ? toolItems.value.map(cardFromApi) : fallbackCards
  return source.filter(t => {
    if (activeCategory.value !== '全部' && t.category !== activeCategory.value) return false
    if (keyword.value && !`${t.name} ${t.desc}`.toLowerCase().includes(keyword.value.toLowerCase())) return false
    return true
  })
})

const currentTool = computed<ToolView | null>(() => {
  if (!currentToolId.value) return null
  const tool = toolDetailCache.value[currentToolId.value] || toolItems.value.find(item => item.id === currentToolId.value || item.slug === currentToolId.value)
  if (tool) return viewFromApi(tool)
  return toolDb[currentToolId.value] || null
})

const filteredTools = computed(() => visibleCards.value)

async function loadCatalog() {
  try {
    const [cats, list] = await Promise.all([
      ToolApi.categories().catch(() => []),
      ToolApi.list({ page: 1, pageSize: 60 }).catch(() => null)
    ])
    categoryMeta.value = cats
    if (list?.items?.length) toolItems.value = list.items
  } catch {
    ui.toast('AI 工具目录加载失败，已切换到本地展示', 'warning')
  }
}

async function loadToolDetail(id: string) {
  if (toolDetailCache.value[id]) return
  try {
    const detail = await ToolApi.detail(id)
    toolDetailCache.value = { ...toolDetailCache.value, [id]: detail }
  } catch {
    const bySlug = toolItems.value.find(item => item.slug === id || item.id === id)
    if (bySlug) toolDetailCache.value = { ...toolDetailCache.value, [id]: bySlug }
  }
}

function openToolDetail(id: string) {
  currentToolId.value = id
  showDetail.value = true
  openFaq.value = null
  favorited.value = false
  void loadToolDetail(id)
}

function backToList() {
  showDetail.value = false
  currentToolId.value = null
}

function toggleFaq(i: number) {
  openFaq.value = openFaq.value === i ? null : i
}

function ensureAuth() {
  if (auth.isLoggedIn) return true
  ui.openLogin()
  return false
}

async function toggleFavorite() {
  if (!currentToolId.value || !ensureAuth()) return
  try {
    const result = await ToolApi.star(currentToolId.value)
    favorited.value = result.starred
    ui.toast(result.starred ? '⭐ 已收藏' : '取消收藏', result.starred ? 'success' : 'info')
  } catch (error: any) {
    ui.toast(error?.message || '收藏状态更新失败', 'warning')
  }
}

function submitReview() {
  if (!reviewText.value.trim()) return
  ui.toast('✅ 评价已发布', 'success')
  reviewText.value = ''
}

function copyCode(code: string) {
  navigator.clipboard?.writeText(code).catch(() => {})
  ui.toast('✅ 已复制代码', 'success')
}

function copyToolName(name: string) {
  navigator.clipboard?.writeText(name).catch(() => {})
  ui.toast('已复制工具名', 'success')
}

function openOfficial() {
  const url = currentTool.value?.url
  if (!url) {
    ui.toast('当前工具暂未提供官网地址', 'warning')
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
  ui.toast('已在新标签页打开官网', 'success')
}

function shareTool() {
  const text = `${currentTool.value?.name || 'AI 工具'} · ${window.location.href}`
  navigator.clipboard?.writeText(text).catch(() => {})
  ui.toast('已复制分享内容', 'success')
}

onMounted(() => {
  void loadCatalog()
})
</script>

<template>
  <div id="page-tools" class="page on" style="overflow:hidden">
    <!-- ── 工具列表 ── -->
    <template v-if="!showDetail">
      <div class="tools-main">
        <div class="tools-hd">
          <div style="display:flex; gap:5px; flex-wrap:wrap; flex:1">
            <span v-for="cat in categories" :key="cat"
                  class="tcat" :class="{ on: activeCategory === cat }"
                  @click="activeCategory = cat">{{ cat }}</span>
          </div>
          <div class="mini-srch" style="width:160px">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
            <input v-model="keyword" placeholder="搜索工具..." />
          </div>
        </div>
        <div class="tools-body">
          <div class="tgrid">
            <div v-for="t in filteredTools" :key="t.id"
                 class="tcrd" @click="openToolDetail(t.id)">
              <div class="tch">
                <div class="tlogo" :style="{ background: t.iconBg }">{{ t.icon }}</div>
                <div>
                  <div class="tn">{{ t.name }}</div>
                  <div class="tc-lbl">{{ t.category }}</div>
                </div>
              </div>
              <div class="td-desc">{{ t.desc }}</div>
              <div class="tft">
                <span :style="{ fontSize:'9.5px', padding:'2px 7px', borderRadius:'4px', background: t.pricingBg, color: t.pricingColor }">{{ t.pricing }}</span>
                <span style="font-size:10px; color:var(--tx3)">💾 {{ t.saves }}</span>
                <span style="font-size:10px; color:var(--tx3); margin-left:auto">⭐{{ t.rating }}</span>
              </div>
            </div>
          </div>
          <div v-if="!filteredTools.length" class="card" style="text-align:center; padding:40px; margin-top:20px">
            <div style="font-size:28px">🔍</div>
            <div class="mt">暂无匹配工具</div>
          </div>
        </div>
      </div>
      <div class="tools-sidebar">
        <div class="sec-lbl">✦ 编辑推荐</div>
        <div style="background:var(--ad); border:.5px solid rgba(212,132,74,.3); border-radius:8px; padding:10px; cursor:pointer; margin-bottom:10px"
             @click="openToolDetail('perplexity')">
          <div style="font-size:9px; color:var(--al); margin-bottom:4px">本周推荐</div>
          <div style="font-size:12px; font-weight:500; color:var(--tx)">🔍 Perplexity AI</div>
          <div style="font-size:10px; color:var(--tx2)">AI搜索新标杆</div>
        </div>
        <div class="sec-lbl" style="margin-top:12px">热门工具</div>
        <div v-for="t in visibleCards.slice(0,5)" :key="t.id"
             class="card" style="cursor:pointer; margin-bottom:6px; padding:8px 10px"
             @click="openToolDetail(t.id)">
          <div style="display:flex; align-items:center; gap:8px">
            <span style="font-size:20px">{{ t.icon }}</span>
            <div>
              <div style="font-size:12px; font-weight:500; color:var(--tx)">{{ t.name }}</div>
              <div style="font-size:10px; color:var(--tx3)">⭐{{ t.rating }} · 💾 {{ t.saves }}</div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- ── 工具详情页 ── -->
    <template v-else-if="currentTool">
      <div class="dp-wrap" style="overflow:hidden; display:flex; flex-direction:column; height:100%">
        <!-- 头部 -->
        <div class="dp-header tl-dp-header">
          <div class="tl-header-full">
            <button class="dp-back" @click="backToList()">← 返回AI工具</button>
            <div class="tl-hero">
              <div class="tl-hero-img">{{ currentTool.icon }}</div>
              <div style="flex:1">
                <div class="dp-tags" style="margin-bottom:4px">
                  <span class="tag t-bl">{{ currentTool.category }}</span>
                  <span class="tag" :style="{ color: currentTool.pricingColor }">{{ currentTool.pricing }}</span>
                </div>
                <div class="dp-name" style="margin-bottom:2px">
                  {{ currentTool.name }}
                  <button class="copy-btn" @click="copyToolName(currentTool.name)" title="复制工具名">⎘</button>
                </div>
                <div style="font-size:11px; color:var(--tx2); margin-bottom:6px">{{ currentTool.tagline }}</div>
                <div style="display:flex; gap:8px">
                  <button class="btn btn-p btn-sm" @click="openOfficial()">访问官网 ›</button>
                  <button class="btn btn-g btn-sm" :class="{ active: favorited }"
                          @click="toggleFavorite()">
                    {{ favorited ? '⭐' : '☆' }} 收藏
                  </button>
                  <button class="btn btn-g btn-sm" @click="shareTool()">↗ 分享</button>
                </div>
              </div>
              <div class="tl-feature-grid">
                <div v-for="f in currentTool.features" :key="f.label" class="tl-feature">
                  <span class="f-icon">{{ f.icon }}</span>
                  <span class="f-label">{{ f.label }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 双栏布局 -->
        <div style="flex:1; overflow-y:auto; padding:0">
          <div class="tl-layout">
            <!-- 左侧详情 -->
            <div class="tl-main">
              <!-- 详细介绍 -->
              <div class="tl-section">
                <div class="tl-section-title">📖 工具介绍</div>
                <div class="dp-markdown">
                  <p><strong>{{ currentTool.name }}</strong> 是 {{ currentTool.tagline }}。</p>
                  <p>{{ currentTool.desc }}，在业界享有极高声誉，被全球数百万开发者和创作者广泛使用。</p>
                </div>
              </div>

              <!-- 主要功能 -->
              <div class="tl-section">
                <div class="tl-section-title">⚡ 主要功能</div>
                <div class="dp-markdown">
                  <ul>
                    <li v-for="f in currentTool.features" :key="f.label">
                      <strong>{{ f.icon }} {{ f.label }}</strong>：{{ currentTool.name }} 在此方面表现卓越
                    </li>
                  </ul>
                </div>
              </div>

              <!-- 产品定价 -->
              <div class="tl-section">
                <div class="tl-section-title">💰 产品定价</div>
                <div class="tl-pricing">
                  <div v-for="plan in currentTool.plans" :key="plan.name"
                       class="tl-plan" :style="plan.highlight ? { borderColor: 'var(--amber)' } : {}">
                    <div class="tl-plan-name">{{ plan.name }}</div>
                    <div class="tl-plan-price">{{ plan.price }}</div>
                    <div class="tl-plan-desc" style="white-space:pre-line">{{ plan.desc }}</div>
                  </div>
                </div>
              </div>

              <!-- 使用方法 / 代码示例 -->
              <div class="tl-section">
                <div class="tl-section-title">📖 使用方法</div>
                <div class="dp-markdown">
                  <h3>方法1：网页端</h3>
                  <p>访问官方网站即可免费使用，支持多轮对话和文件上传。</p>
                  <h3>方法2：API 调用</h3>
                  <p>注册获取 API Key 后，通过 SDK 调用：</p>
                </div>
                <div class="dp-code">
                  <pre>{{ currentTool.codeExample }}</pre>
                  <button class="copy-code" @click="copyCode(currentTool.codeExample)">复制</button>
                </div>
              </div>

              <!-- FAQ -->
              <div class="tl-section">
                <div class="tl-section-title">❓ 常见问题</div>
                <div class="tl-faq">
                  <div v-for="(faq, i) in currentTool.faqItems" :key="i" class="tl-faq-item">
                    <div class="tl-faq-q" :class="{ open: openFaq === i }" @click="toggleFaq(i)">
                      {{ faq.q }}
                    </div>
                    <div v-show="openFaq === i" class="tl-faq-a">{{ faq.a }}</div>
                  </div>
                </div>
              </div>

              <!-- 免责声明 -->
              <div style="padding:12px; background:var(--s2); border-radius:8px; margin-bottom:22px; font-size:10px; color:var(--tx3); line-height:1.6">
                <strong style="color:var(--amber)">⚠ 免责声明：</strong>本页面信息来源于公开资料，仅供参考。工具的具体功能、定价和服务条款以官方网站为准。kapibala 社区不对第三方工具的服务质量承担责任。
              </div>

              <!-- 类似工具 -->
              <div class="tl-section">
                <div class="tl-section-title">🔗 类似工具</div>
                <div class="tl-similar-grid">
                  <div v-for="s in currentTool.similar" :key="s.id"
                       class="tl-similar-card" @click="openToolDetail(s.id)">
                    <div style="display:flex; align-items:center; gap:10px">
                      <span style="font-size:28px">{{ s.icon }}</span>
                      <div>
                        <div style="font-size:12px; font-weight:500; color:var(--tx)">{{ s.name }}</div>
                        <div style="font-size:10px; color:var(--tx3)">⭐{{ s.rating }} · 💾 {{ s.saves }}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 用户评价 -->
              <div class="rv-section">
                <div class="rv-header">
                  <div class="rv-title">用户评价<span class="rv-count">(156)</span></div>
                </div>
                <div class="rv-summary">
                  <div class="rv-avg">
                    <div class="rv-avg-num">{{ currentTool.rating }}</div>
                    <div class="rv-avg-stars">⭐⭐⭐⭐⭐</div>
                    <div class="rv-avg-total">156 条评价</div>
                  </div>
                  <div class="rv-bars">
                    <div class="rv-bar-row"><span>5⭐</span><div class="bar"><div class="fill" style="width:88%"></div></div><span>137</span></div>
                    <div class="rv-bar-row"><span>4⭐</span><div class="bar"><div class="fill" style="width:9%"></div></div><span>14</span></div>
                    <div class="rv-bar-row"><span>3⭐</span><div class="bar"><div class="fill" style="width:3%"></div></div><span>5</span></div>
                    <div class="rv-bar-row"><span>2⭐</span><div class="bar"><div class="fill" style="width:0%"></div></div><span>0</span></div>
                    <div class="rv-bar-row"><span>1⭐</span><div class="bar"><div class="fill" style="width:0%"></div></div><span>0</span></div>
                  </div>
                </div>
                <!-- 写评价 -->
                <div class="rv-composer">
                  <div class="rv-stars-input">
                    <span v-for="n in 5" :key="n" class="star" :class="{ on: n <= starRating }"
                          @click="starRating = n">⭐</span>
                  </div>
                  <textarea class="rv-textarea" v-model="reviewText" placeholder="分享你的使用体验..."></textarea>
                  <div class="rv-submit-row">
                    <button class="btn btn-p btn-sm" @click="submitReview()">发布评价</button>
                  </div>
                </div>
                <!-- 评价列表 -->
                <div class="rv-item">
                  <div class="rv-ava"><div class="ava a28" style="background:var(--ad)">A</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header">
                      <span class="rv-item-name">ai_enthusiast</span>
                      <span class="rv-item-stars">⭐⭐⭐⭐⭐</span>
                      <span class="rv-item-time">1天前</span>
                    </div>
                    <div class="rv-item-text">API 速度很快，价格也非常良心，已经完全替代 GPT-3.5 了。代码生成能力尤其强，复杂逻辑也能写得很好。</div>
                    <div class="rv-item-actions">
                      <span @click="ui.toast('已点赞', 'success')">👍 45</span>
                      <span @click="ui.toast('回复', 'info')">💬 回复 (8)</span>
                    </div>
                  </div>
                </div>
                <div class="rv-item">
                  <div class="rv-ava"><div class="ava a28" style="background:var(--pld)">C</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header">
                      <span class="rv-item-name">coder_pro</span>
                      <span class="rv-item-stars">⭐⭐⭐⭐⭐</span>
                      <span class="rv-item-time">3天前</span>
                    </div>
                    <div class="rv-item-text">用来写代码真的太爽了，Python 和 TypeScript 的代码质量非常高，基本不需要修改。</div>
                    <div class="rv-item-actions">
                      <span @click="ui.toast('已点赞', 'success')">👍 23</span>
                      <span @click="ui.toast('回复', 'info')">💬 回复 (3)</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 右侧侧边栏 -->
            <div class="tl-sidebar">
              <!-- 工具信息卡 -->
              <div class="tl-tut-section">
                <div class="tl-tut-title">📊 工具信息</div>
                <div style="display:flex; flex-direction:column; gap:8px; font-size:12px">
                  <div style="display:flex; justify-content:space-between">
                    <span style="color:var(--tx3)">分类</span>
                    <span style="color:var(--tx)">{{ currentTool.category }}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="color:var(--tx3)">定价</span>
                    <span :style="{ color: currentTool.pricingColor }">{{ currentTool.pricing }}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="color:var(--tx3)">收藏数</span>
                    <span style="color:var(--tx)">💾 {{ currentTool.saves }}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="color:var(--tx3)">评分</span>
                    <span style="color:var(--amber)">⭐ {{ currentTool.rating }}</span>
                  </div>
                </div>
              </div>

              <!-- 快速链接 -->
              <div class="tl-tut-section">
                <div class="tl-tut-title">🔗 快速链接</div>
                <div class="tl-tut-link" @click="ui.toast('跳转官网', 'info')"><span>🌐</span> 官方网站</div>
                <div class="tl-tut-link" @click="ui.toast('跳转 GitHub', 'info')"><span>💻</span> GitHub 仓库</div>
                <div class="tl-tut-link" @click="ui.toast('跳转 API 文档', 'info')"><span>📖</span> API 文档</div>
                <div class="tl-tut-link" @click="ui.toast('跳转论文', 'info')"><span>📄</span> 技术论文 (arXiv)</div>
              </div>

              <!-- 推荐视频 -->
              <div class="tl-tut-section">
                <div class="tl-tut-title">🎬 推荐视频</div>
                <div class="tl-tut-vid" @click="ui.toast('播放视频', 'info')">
                  <div class="tl-tut-vid-thumb" style="background:linear-gradient(135deg,#1a2033,#2a3a55)">
                    <div class="play-icon">▶</div>
                    <div class="vid-dur">16:21</div>
                  </div>
                  <div class="tl-tut-vid-body">
                    <div class="tl-tut-vid-title">【实战】用 LoRA 微调 Qwen2.5，10分钟搞定</div>
                    <div class="tl-tut-vid-stats"><span>▶ 5.2k</span><span>💰 342</span><span>⭐ 891</span></div>
                  </div>
                </div>
                <div class="tl-tut-vid" @click="ui.toast('播放视频', 'info')">
                  <div class="tl-tut-vid-thumb" style="background:linear-gradient(135deg,#2a1c00,#1a0e1a)">
                    <div class="play-icon">▶</div>
                    <div class="vid-dur">12:08</div>
                  </div>
                  <div class="tl-tut-vid-body">
                    <div class="tl-tut-vid-title">DeepSeek API 快速入门：从零开始搭建 AI 应用</div>
                    <div class="tl-tut-vid-stats"><span>▶ 3.8k</span><span>💰 156</span><span>⭐ 423</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* ── 工具列表 ── 完全对齐原型 CSS */
.tools-main{flex:1;display:flex;flex-direction:column;overflow:hidden}
.tools-hd{padding:10px 18px;border-bottom:.5px solid var(--bd);flex-shrink:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tcat{padding:4px 13px;border-radius:20px;background:var(--s2);border:.5px solid var(--bd2);font-size:11.5px;color:var(--tx2);cursor:pointer;transition:all .15s;white-space:nowrap}
.tcat.on{background:var(--amber);color:#1a0e00;border-color:var(--amber);font-weight:500}
.tcat:hover:not(.on){background:var(--s3);color:var(--tx)}
.tools-body{flex:1;overflow-y:auto;padding:15px 18px}
.tgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.tcrd{background:var(--s1);border:.5px solid var(--bd);border-radius:10px;padding:13px;cursor:pointer;transition:all .15s;display:flex;flex-direction:column}
.tcrd:hover{border-color:var(--bd2);background:var(--s2)}
.tch{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.tlogo{width:38px;height:38px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0}
.tn{font-size:13px;font-weight:500;color:var(--tx)}
.tc-lbl{font-size:10.5px;color:var(--tx3);margin-top:1px}
.td-desc{font-size:11.5px;color:var(--tx2);line-height:1.6;margin-bottom:9px;flex:1}
.tft{display:flex;align-items:center;gap:7px;margin-top:auto}
.tools-sidebar{width:220px;background:var(--s1);border-left:.5px solid var(--bd);padding:14px;overflow-y:auto;flex-shrink:0}

/* ── 工具详情 ── */
.dp-wrap { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.dp-header { flex-shrink: 0; padding: 16px 20px; border-bottom: .5px solid var(--bd); background: rgba(11,11,11,.96); }
.tl-dp-header { padding: 14px 20px 12px; }
.tl-header-full {}
.dp-back { background: none; border: .5px solid var(--bd); border-radius: 6px; color: var(--tx2); font-size: 11px; padding: 4px 10px; cursor: pointer; margin-bottom: 10px; font-family: var(--fn); transition: all .15s; }
.dp-back:hover { background: var(--s2); color: var(--tx); }
.tl-hero { display: flex; align-items: flex-start; gap: 16px; }
.tl-hero-img { width: 56px; height: 56px; border-radius: 14px; background: var(--s2); border: .5px solid var(--bd); display: flex; align-items: center; justify-content: center; font-size: 28px; flex-shrink: 0; }
.dp-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.dp-name { font-size: 20px; font-weight: 700; color: var(--tx); display: flex; align-items: center; gap: 8px; }
.copy-btn { background: none; border: .5px solid var(--bd); border-radius: 4px; color: var(--tx3); font-size: 12px; padding: 2px 6px; cursor: pointer; font-family: var(--fn); }
.tl-feature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; min-width: 200px; }
.tl-feature { display: flex; align-items: center; gap: 5px; padding: 5px 8px; background: var(--s2); border-radius: 6px; font-size: 10px; }
.f-icon { font-size: 13px; }
.f-label { color: var(--tx2); }

/* ── 双栏布局 ── */
.tl-layout { display: grid; grid-template-columns: minmax(0,1fr) 280px; gap: 0; }
.tl-main { padding: 20px 24px 32px; border-right: .5px solid var(--bd); }
.tl-sidebar { padding: 16px; }
.tl-section { margin-bottom: 22px; }
.tl-section-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 12px; }
.dp-markdown { font-size: 12px; color: var(--tx2); line-height: 1.85; }
.dp-markdown h3 { font-size: 12px; font-weight: 600; color: var(--tx); margin: 12px 0 6px; }
.dp-markdown p { margin-bottom: 8px; }
.dp-markdown ul { padding-left: 16px; }
.dp-markdown li { margin-bottom: 6px; }
.dp-markdown a { color: var(--amber); }
.dp-code { position: relative; background: var(--s2); border: .5px solid var(--bd); border-radius: 8px; padding: 12px 14px; font-family: monospace; font-size: 11px; color: var(--teal); line-height: 1.7; margin-top: 8px; overflow-x: auto; }
.dp-code pre { margin: 0; white-space: pre-wrap; }
.copy-code { position: absolute; top: 8px; right: 8px; background: var(--s3); border: .5px solid var(--bd); border-radius: 4px; color: var(--tx3); font-size: 10px; padding: 2px 8px; cursor: pointer; font-family: var(--fn); }

/* ── 定价 ── */
.tl-pricing { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.tl-plan { background: var(--s2); border: .5px solid var(--bd); border-radius: 10px; padding: 14px; }
.tl-plan-name { font-size: 12px; font-weight: 600; color: var(--tx); margin-bottom: 6px; }
.tl-plan-price { font-size: 16px; font-weight: 700; color: var(--amber); margin-bottom: 8px; }
.tl-plan-desc { font-size: 11px; color: var(--tx3); line-height: 1.7; }

/* ── FAQ ── */
.tl-faq { display: flex; flex-direction: column; gap: 6px; }
.tl-faq-item { border: .5px solid var(--bd); border-radius: 8px; overflow: hidden; }
.tl-faq-q { padding: 10px 14px; font-size: 12px; color: var(--tx); cursor: pointer; transition: background .12s; }
.tl-faq-q:hover { background: var(--s2); }
.tl-faq-q.open { background: var(--s2); color: var(--amber); }
.tl-faq-a { padding: 10px 14px; font-size: 11px; color: var(--tx2); line-height: 1.7; background: var(--s1); border-top: .5px solid var(--bd); }

/* ── 类似工具 ── */
.tl-similar-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.tl-similar-card { background: var(--s2); border: .5px solid var(--bd); border-radius: 8px; padding: 10px; cursor: pointer; transition: all .15s; }
.tl-similar-card:hover { border-color: var(--bd2); background: var(--s3); }

/* ── 评价 ── */
.rv-section { margin-top: 22px; }
.rv-header { margin-bottom: 14px; }
.rv-title { font-size: 14px; font-weight: 600; color: var(--tx); }
.rv-count { font-size: 11px; color: var(--tx3); margin-left: 6px; }
.rv-summary { display: flex; gap: 20px; padding: 14px; background: var(--s2); border-radius: 10px; margin-bottom: 16px; }
.rv-avg { text-align: center; }
.rv-avg-num { font-size: 36px; font-weight: 700; color: var(--tx); }
.rv-avg-stars { font-size: 14px; margin: 4px 0; }
.rv-avg-total { font-size: 10px; color: var(--tx3); }
.rv-bars { flex: 1; display: flex; flex-direction: column; gap: 4px; justify-content: center; }
.rv-bar-row { display: flex; align-items: center; gap: 8px; font-size: 10px; color: var(--tx3); }
.rv-bar-row .bar { flex: 1; height: 6px; background: var(--s3); border-radius: 3px; overflow: hidden; }
.rv-bar-row .fill { height: 100%; background: var(--amber); border-radius: 3px; }
.rv-composer { background: var(--s2); border-radius: 10px; padding: 14px; margin-bottom: 16px; }
.rv-stars-input { display: flex; gap: 4px; margin-bottom: 10px; }
.star { font-size: 18px; cursor: pointer; opacity: .3; transition: opacity .12s; }
.star.on { opacity: 1; }
.rv-textarea { width: 100%; background: var(--s1); border: .5px solid var(--bd); border-radius: 6px; color: var(--tx); font-family: var(--fn); font-size: 12px; padding: 8px 10px; resize: vertical; min-height: 72px; outline: none; box-sizing: border-box; }
.rv-submit-row { display: flex; justify-content: flex-end; margin-top: 8px; }
.rv-item { display: flex; gap: 10px; padding: 14px 0; border-top: .5px solid var(--bd); }
.rv-ava { flex-shrink: 0; }
.rv-item-body { flex: 1; min-width: 0; }
.rv-item-header { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
.rv-item-name { font-size: 12px; font-weight: 600; color: var(--tx); }
.rv-item-stars { font-size: 11px; }
.rv-item-time { font-size: 10px; color: var(--tx3); margin-left: auto; }
.rv-item-text { font-size: 12px; color: var(--tx2); line-height: 1.75; }
.rv-item-actions { display: flex; gap: 12px; font-size: 10px; color: var(--tx3); margin-top: 8px; cursor: pointer; }

/* ── 侧边栏 ── */
.tl-tut-section { margin-bottom: 16px; }
.tl-tut-title { font-size: 12px; font-weight: 600; color: var(--tx); margin-bottom: 10px; }
.tl-tut-link { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 6px; font-size: 12px; color: var(--tx2); cursor: pointer; transition: background .12s; }
.tl-tut-link:hover { background: var(--s2); color: var(--tx); }
.tl-tut-vid { display: flex; gap: 10px; padding: 8px; border-radius: 8px; cursor: pointer; transition: background .12s; margin-bottom: 6px; }
.tl-tut-vid:hover { background: var(--s2); }
.tl-tut-vid-thumb { width: 80px; aspect-ratio: 16/9; border-radius: 6px; position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden; }
.play-icon { font-size: 16px; color: #fff; }
.vid-dur { position: absolute; bottom: 4px; right: 4px; background: rgba(0,0,0,.8); padding: 1px 5px; border-radius: 4px; font-size: 9px; color: #fff; }
.tl-tut-vid-body { flex: 1; min-width: 0; }
.tl-tut-vid-title { font-size: 11px; font-weight: 500; color: var(--tx); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tl-tut-vid-stats { display: flex; gap: 8px; font-size: 9px; color: var(--tx3); margin-top: 4px; }

/* ── mini-srch ── */
.mini-srch{background:var(--s2);border:.5px solid var(--bd2);border-radius:6px;padding:5px 9px;display:flex;align-items:center;gap:6px;font-size:11px}
.mini-srch input{background:none;border:none;color:var(--tx);font-size:11px;font-family:var(--fn);outline:none;flex:1;min-width:0}
.mini-srch input::placeholder{color:var(--tx3)}

@media (max-width: 900px) {
  .tgrid { grid-template-columns: repeat(2, 1fr); }
  .tl-layout { grid-template-columns: 1fr; }
  .tl-sidebar { border-left: none; border-top: .5px solid var(--bd); }
}
@media (max-width: 600px) {
  .tgrid { grid-template-columns: 1fr; }
  .tl-pricing { grid-template-columns: 1fr; }
}
</style>
