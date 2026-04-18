<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { DatasetApi, McpApi, ModelApi, ServiceApi, SkillApi } from '@/api/endpoints'
import type { Dataset, McpServer, Model, Service, SkillCard } from '@/types'

type PlazaDetailKind = 'models' | 'datasets' | 'skills' | 'mcp' | 'services'
type DetailLike = Record<string, any>
type NonServiceSection = {
  title: string
  body: string
  list?: string[]
  code?: string
  table?: Array<Record<string, string>>
}
type ServiceDetail = Service & {
  responseTime?: string
  orders?: Array<{
    rating?: number | null
    review?: string | null
    createdAt: string
    buyer?: { nickname?: string; avatar?: string | null }
  }>
  guarantees?: string[]
  deliverables?: string[]
  serviceMode?: string
  serviceCycle?: string
  followerCount?: number
  experience?: string
}

const route = useRoute()
const router = useRouter()

const loading = ref(false)
const detail = ref<DetailLike | null>(null)
const activeTab = ref('overview')
const servicePanel = ref<'empty' | 'order' | 'chat'>('empty')
const orderStep = ref<1 | 2 | 3>(1)
const orderNote = ref('')
const payMethod = ref<'wallet' | 'wechat' | 'alipay'>('wallet')
const chatDraft = ref('')
const chatMessages = ref<Array<{ role: 'seller' | 'buyer'; text: string; time: string }>>([])

const kind = computed(() => (route.params.kind as PlazaDetailKind) || 'models')
const id = computed(() => String(route.params.id || ''))
const isService = computed(() => kind.value === 'services')

const kindLabel = computed(() => ({
  models: '模型',
  datasets: '数据集',
  skills: 'Skill',
  mcp: 'MCP Server',
  services: '服务市场',
}[kind.value]))

function hashSeed(input: string) {
  return Array.from(input).reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
}

function gradientFor(input: string) {
  const seeds = [
    ['#1a2033', '#2a3a55'],
    ['#1a2810', '#2d4a1a'],
    ['#2d1535', '#4a2060'],
    ['#0e2531', '#18475e'],
    ['#2a1c00', '#4a3000'],
    ['#1c2230', '#3a445c'],
  ]
  const [a, b] = seeds[hashSeed(input || 'kapibala') % seeds.length]
  return `linear-gradient(135deg, ${a}, ${b})`
}

function titleOf(item: DetailLike | null) {
  if (!item) return ''
  return item.displayName || item.title || item.name || '未命名资源'
}

function subtitleOf(item: DetailLike | null) {
  if (!item) return ''
  return item.description || ''
}

function authorName(item: DetailLike | null) {
  if (!item?.author) return '官方作者'
  return item.author.nickname || item.author.name || item.author.username || '官方作者'
}

function authorAvatar(item: DetailLike | null) {
  return authorName(item).slice(0, 1).toUpperCase()
}

function statusLabel(status?: string) {
  if (status === 'online') return '在线'
  if (status === 'beta') return 'Beta'
  if (status === 'offline') return '离线'
  return status || '未知'
}

function dateText(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

function relativeTime(value?: string) {
  if (!value) return '刚刚'
  const ts = new Date(value).getTime()
  if (Number.isNaN(ts)) return value
  const diff = Date.now() - ts
  const day = 24 * 60 * 60 * 1000
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.floor(diff / (60 * 1000)))}分钟前`
  if (diff < day) return `${Math.max(1, Math.floor(diff / (60 * 60 * 1000)))}小时前`
  if (diff < day * 7) return `${Math.max(1, Math.floor(diff / day))}天前`
  return dateText(value)
}

function fmtCount(value?: number) {
  const num = Number(value || 0)
  if (!num) return '0'
  if (num >= 10000) return `${(num / 10000).toFixed(1)}w`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`
  return String(num)
}

function heroIcon(item: DetailLike | null) {
  if (!item) return '•'
  const text = `${titleOf(item)} ${(item.tags || []).join(' ')} ${item.category || ''}`.toLowerCase()
  if (kind.value === 'models') {
    if (text.includes('vision') || text.includes('vl') || text.includes('ocr')) return '👁️'
    if (text.includes('embed')) return '🧲'
    if (text.includes('code')) return '💻'
    return '🧠'
  }
  if (kind.value === 'datasets') return '📦'
  if (kind.value === 'skills') return '🧩'
  if (kind.value === 'mcp') return '🔌'
  if (text.includes('deploy')) return '🚀'
  if (text.includes('rag')) return '🔗'
  if (text.includes('review')) return '🔍'
  return '🛠️'
}

const headerTags = computed(() => {
  const item = detail.value
  if (!item) return [] as string[]
  if (kind.value === 'models') {
    return [item.modality, ...(item.tags || []), item.license, item.context ? `${item.context} ctx` : ''].filter(Boolean)
  }
  if (kind.value === 'datasets') {
    return [item.format, item.license, ...(item.tags || []), item.rows ? `${Number(item.rows).toLocaleString()} rows` : ''].filter(Boolean)
  }
  if (kind.value === 'skills') {
    return [item.category, ...(item.tags || [])].filter(Boolean)
  }
  if (kind.value === 'mcp') {
    return [statusLabel(item.status), ...(item.tags || []), ...(item.capabilities || []).slice(0, 3)].filter(Boolean)
  }
  return [item.category, ...(item.tags || [])].filter(Boolean)
})

const headerMeta = computed(() => {
  const item = detail.value
  if (!item) return [] as string[]
  if (kind.value === 'models') return [`📅 Updated: ${dateText(item.updatedAt || item.createdAt)}`, `📄 ${item.paper || item.repoUrl || '官方仓库'}`]
  if (kind.value === 'datasets') return [`📅 Updated: ${dateText(item.updatedAt || item.createdAt)}`, `📊 ${item.rows ? Number(item.rows).toLocaleString() : item.size || '未提供'}`]
  if (kind.value === 'skills') return [`👤 ${authorName(item)}`, `📅 ${dateText(item.createdAt)}`]
  if (kind.value === 'mcp') return [`👤 ${authorName(item)}`, `${statusLabel(item.status)} · ${item.slug || '未命名'}`]
  return [`👤 ${authorName(item)}`, `⭐ ${Number(item.rating || 0).toFixed(1)}`, `${item.ordersCount || 0} 已完成`]
})

const resourceTabs = computed(() => {
  const communityCount = Number((detail.value?.reviewsCount || detail.value?.likes || detail.value?.downloads || 0))
  if (kind.value === 'models') return [
    { key: 'overview', label: '模型卡片' },
    { key: 'files', label: '文件版本' },
    { key: 'community', label: `社区讨论`, count: communityCount || 23 },
  ]
  if (kind.value === 'datasets') return [
    { key: 'overview', label: '数据集卡片' },
    { key: 'preview', label: '数据预览' },
    { key: 'files', label: '文件版本' },
    { key: 'community', label: '社区讨论', count: communityCount || 12 },
  ]
  if (kind.value === 'skills') return [
    { key: 'overview', label: 'SKILL.md' },
    { key: 'files', label: '文件浏览' },
    { key: 'community', label: '评价', count: communityCount || 9 },
  ]
  return [
    { key: 'overview', label: '文档' },
    { key: 'files', label: '配置示例' },
    { key: 'community', label: '评价', count: communityCount || 6 },
  ]
})

const primaryStatCards = computed(() => {
  const item = detail.value
  if (!item) return [] as Array<{ label: string; value: string; accent?: string }>
  if (kind.value === 'models') {
    return [
      { label: '下载', value: fmtCount(item.downloads), accent: 'var(--tx)' },
      { label: '点赞', value: fmtCount(item.likes), accent: 'var(--amber)' },
      { label: '参数量', value: item.parameters || '—', accent: 'var(--green)' },
      { label: '上下文', value: item.context || '—', accent: 'var(--al)' },
    ]
  }
  if (kind.value === 'datasets') {
    return [
      { label: '下载', value: fmtCount(item.downloads), accent: 'var(--tx)' },
      { label: '数据量', value: item.rows ? Number(item.rows).toLocaleString() : item.size || '—', accent: 'var(--green)' },
      { label: '格式', value: item.format || '—', accent: 'var(--amber)' },
      { label: '许可', value: item.license || '—', accent: 'var(--al)' },
    ]
  }
  if (kind.value === 'skills') {
    return [
      { label: '下载', value: fmtCount(item.downloads), accent: 'var(--tx)' },
      { label: '点赞', value: fmtCount(item.likes), accent: 'var(--amber)' },
      { label: '分类', value: item.category || '—', accent: 'var(--green)' },
      { label: '创建时间', value: dateText(item.createdAt), accent: 'var(--al)' },
    ]
  }
  if (kind.value === 'mcp') {
    return [
      { label: '状态', value: statusLabel(item.status), accent: 'var(--green)' },
      { label: '能力数', value: String(item.capabilities?.length || 0), accent: 'var(--amber)' },
      { label: 'Slug', value: item.slug || '—', accent: 'var(--tx)' },
      { label: '创建时间', value: dateText(item.createdAt), accent: 'var(--al)' },
    ]
  }
  const svc = item as ServiceDetail
  const totalReviews = Number(svc.reviewsCount || svc.orders?.filter((order) => order.rating).length || 0)
  const positiveRate = totalReviews ? `${Math.round(((svc.orders?.filter((order) => Number(order.rating || 0) >= 4).length || totalReviews) / totalReviews) * 100)}%` : '100%'
  return [
    { label: '已完成订单', value: String(svc.ordersCount || 0), accent: 'var(--green)' },
    { label: '平均响应', value: svc.responseTime || '24h内', accent: 'var(--al)' },
    { label: '综合评分', value: `⭐ ${Number(svc.rating || 0).toFixed(1)}`, accent: 'var(--amber)' },
    { label: '好评率', value: positiveRate, accent: 'var(--tx)' },
  ]
})

const sidebarInfoRows = computed(() => {
  const item = detail.value
  if (!item) return [] as Array<{ label: string; value: string }>
  if (kind.value === 'models') {
    return [
      { label: '格式', value: item.files?.[0]?.name?.split('.').pop()?.toUpperCase?.() || 'Safetensors' },
      { label: '参数量', value: item.parameters || '—' },
      { label: 'Tensor', value: item.tensorType || 'BF16' },
      { label: '上下文', value: item.context || '—' },
      { label: '架构', value: item.architecture || 'Transformer' },
      { label: '训练截止', value: item.trainCutoff || dateText(item.createdAt) },
    ]
  }
  if (kind.value === 'datasets') {
    return [
      { label: '格式', value: item.format || '—' },
      { label: '行数', value: item.rows ? Number(item.rows).toLocaleString() : '—' },
      { label: '体积', value: item.size || '—' },
      { label: '许可', value: item.license || '—' },
      { label: '更新时间', value: dateText(item.updatedAt || item.createdAt) },
    ]
  }
  if (kind.value === 'skills') {
    return [
      { label: '分类', value: item.category || '—' },
      { label: '下载', value: fmtCount(item.downloads) },
      { label: '点赞', value: fmtCount(item.likes) },
      { label: '创建时间', value: dateText(item.createdAt) },
    ]
  }
  return [
    { label: 'Slug', value: item.slug || '—' },
    { label: '状态', value: statusLabel(item.status) },
    { label: '官网', value: item.url || '未提供' },
    { label: '能力数', value: String(item.capabilities?.length || 0) },
    { label: '创建时间', value: dateText(item.createdAt) },
  ]
})

const trendValue = computed(() => {
  const item = detail.value
  if (!item) return '0'
  return kind.value === 'models' || kind.value === 'datasets' || kind.value === 'skills'
    ? fmtCount(item.downloads)
    : String(item.capabilities?.length || 0)
})

const trendBars = computed(() => {
  const seed = hashSeed(titleOf(detail.value))
  return Array.from({ length: 7 }).map((_, index) => 35 + ((seed + index * 13) % 55))
})

const installCommand = computed(() => {
  const item = detail.value
  if (!item) return ''
  if (kind.value === 'models') return item.repoUrl || 'pip install transformers && python run_model.py'
  if (kind.value === 'datasets') return item.url || 'dataset pull <dataset-id>'
  if (kind.value === 'skills') return item.prompt || '在 SKILL.md 中查看完整 Prompt 与样例'
  return item.url || `npx ${item.slug}`
})

const extraCardTitle = computed(() => {
  if (kind.value === 'models') return 'Inference Providers'
  if (kind.value === 'datasets') return '字段说明'
  if (kind.value === 'skills') return '相关导入'
  return 'Related MCP Servers'
})

const extraCardTags = computed(() => {
  const item = detail.value
  if (!item) return [] as string[]
  if (kind.value === 'models') return item.providers || ['DeepSeek API', 'vLLM', 'TGI', 'Ollama']
  if (kind.value === 'datasets') return item.fields || ['instruction', 'input', 'output', 'metadata']
  if (kind.value === 'skills') return item.relatedImports || ['skill-creator', 'prompt-template', 'examples.json']
  return item.related || ['filesystem', 'browser', 'fetch', 'search']
})

const extraCardLines = computed(() => {
  const item = detail.value
  if (!item) return [] as string[]
  if (kind.value === 'models') return item.tree || ['📦 Base: Foundation Model', '├ 🔧 Instruct Variant', '└ 🔧 Quantized Variant']
  if (kind.value === 'datasets') return ['instruction：任务指令', 'input：原始输入', 'output：标准答案']
  if (kind.value === 'skills') return ['index.ts：运行入口', 'SKILL.md：说明文档', 'examples.json：使用样例']
  return (item.capabilities || []).map((cap: string) => `• ${cap}`)
})

const nonServiceSections = computed<NonServiceSection[]>(() => {
  const item = detail.value
  if (!item || isService.value) return [] as Array<{ title: string; body: string; list?: string[]; code?: string; table?: Array<Record<string, string>> }>
  if (kind.value === 'models') {
    return [
      { title: '模型简介', body: item.description },
      { title: '核心特性', body: '该模型围绕生产级推理与业务接入做了较完整的基础信息暴露，适合用于原型体验、测试与接入展示。', list: [
        `模型类型：${item.modality || '通用'}`,
        `参数量：${item.parameters || '未提供'}`,
        `上下文长度：${item.context || '未提供'}`,
        `许可协议：${item.license || '未提供'}`,
      ] },
      { title: '性能基准', body: '下面的指标将优先展示后端返回的 benchmark 数据；未提供时则显示默认占位性能表。', table: (item.benchmarks || [
        { name: 'MMLU', score: '87.1%' },
        { name: 'HumanEval', score: '65.2%' },
        { name: 'GSM8K', score: '92.3%' },
      ]).map((row: any) => ({ 基准: row.name, 分数: String(row.score), 备注: row.note || '官方指标' })) },
      { title: '使用方法', body: '可以通过官方仓库或兼容接口进行接入。', code: item.repoUrl || 'from openai import OpenAI\nclient = OpenAI(base_url="https://api.example.com")' },
    ]
  }
  if (kind.value === 'datasets') {
    return [
      { title: '数据集简介', body: item.description },
      { title: '数据规格', body: `该数据集格式为 ${item.format || '未提供'}，体积 ${item.size || '未提供'}，记录数 ${item.rows ? Number(item.rows).toLocaleString() : '未提供'}。`, list: [
        `许可协议：${item.license || '未提供'}`,
        `更新时间：${dateText(item.updatedAt || item.createdAt)}`,
        `作者：${authorName(item)}`,
      ] },
      { title: '使用建议', body: '适合用于模型训练、评测集构建和数据分析场景，后续可继续接入真实下载地址、字段说明和样本预览。', code: item.url || 'dataset pull --id <dataset-id>' },
    ]
  }
  if (kind.value === 'skills') {
    return [
      { title: 'Skill 简介', body: item.description },
      { title: '适用场景', body: `该 Skill 归类于 ${item.category || '通用'}，适合 ${item.tags?.join('、') || '多种'} 场景。`, list: item.examples || ['输入任务上下文', '拼装模板', '返回结构化结果'] },
      { title: '核心 Prompt', body: '以下内容可直接作为该 Skill 的核心提示词或说明文档。', code: item.prompt || '暂未提供 Prompt 内容' },
    ]
  }
  return [
    { title: 'MCP 简介', body: item.description },
    { title: '能力列表', body: `当前暴露能力包括：${item.capabilities?.join('、') || '暂无'}。`, list: item.capabilities || ['filesystem', 'browser', 'fetch'] },
    { title: '安装 / 接入方式', body: '可以通过 slug 或服务地址进行安装与接入。', code: item.url || `npx ${item.slug}` },
  ]
})

const fileRows = computed(() => {
  const item = detail.value
  if (!item) return [] as Array<{ icon: string; name: string; size: string }>
  if (kind.value === 'models' && Array.isArray(item.files) && item.files.length) {
    return item.files.map((file: any) => ({
      icon: file.name?.endsWith('/') ? '📁' : '📄',
      name: file.name,
      size: typeof file.size === 'number' ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : (file.size || '—'),
    }))
  }
  if (kind.value === 'datasets') {
    return [
      { icon: '📄', name: 'README.md', size: '12 KB' },
      { icon: '📄', name: 'schema.json', size: '1.4 KB' },
      { icon: '📄', name: 'train.parquet', size: item.size || '—' },
      { icon: '📄', name: 'preview.csv', size: '680 KB' },
    ]
  }
  if (kind.value === 'skills') {
    return [
      { icon: '📄', name: 'SKILL.md', size: '8 KB' },
      { icon: '📄', name: 'examples.json', size: '4 KB' },
      { icon: '📄', name: 'prompt.txt', size: '2 KB' },
    ]
  }
  if (kind.value === 'mcp') {
    return [
      { icon: '📄', name: 'README.md', size: '10 KB' },
      { icon: '📄', name: 'config.example.json', size: '1.8 KB' },
      { icon: '📄', name: 'package.json', size: '1.1 KB' },
    ]
  }
  return [
    { icon: '📄', name: '需求说明.md', size: '4 KB' },
    { icon: '📄', name: '交付清单.pdf', size: '2 MB' },
    { icon: '📄', name: '服务说明.txt', size: '1 KB' },
  ]
})

const datasetPreviewRows = computed(() => {
  const item = detail.value
  if (!item || kind.value !== 'datasets') return [] as Array<Record<string, string>>
  return [
    { instruction: '抽取商品标题中的品牌', input: 'Apple iPhone 15 Pro Max 256GB', output: 'Apple' },
    { instruction: '判定情感倾向', input: '这次客服回复速度很快，体验不错', output: 'positive' },
    { instruction: '识别实体', input: '小米在北京发布了最新的手机芯片', output: '小米 | 北京 | 手机芯片' },
  ]
})

const serviceDetail = computed(() => (isService.value ? (detail.value as ServiceDetail | null) : null))

const serviceGuarantees = computed(() => serviceDetail.value?.guarantees || ['不满意全额退款', '30天跟踪答疑', '平台担保交易', '专业资质认证'])
const serviceDeliverables = computed(() => serviceDetail.value?.deliverables || [
  '方案梳理与部署路线设计',
  '推理框架选型与性能评估',
  '成本与资源配置建议',
  '线上问题排查与优化建议',
])
const quickPhrases = computed(() => ['请问还接单吗？', '可以先聊聊需求吗？', '支持私有化部署吗？', '多个项目有优惠吗？'])

const serviceReviewRows = computed(() => {
  const svc = serviceDetail.value
  if (!svc) return [] as Array<{ name: string; avatar: string; rating: number; text: string; time: string; likes: number }>
  if (svc.orders?.length) {
    return svc.orders
      .filter((order) => order.review)
      .map((order, index) => ({
        name: order.buyer?.nickname || `user_${index + 1}`,
        avatar: (order.buyer?.nickname || '匿').slice(0, 1).toUpperCase(),
        rating: Number(order.rating || 5),
        text: order.review || '',
        time: relativeTime(order.createdAt),
        likes: 8 + index * 3,
      }))
  }
  return [
    { name: 'ml_eng', avatar: 'M', rating: 5, text: '非常专业，部署路径和监控方案都能直接落地。', time: '2天前', likes: 32 },
    { name: 'startup_cto', avatar: 'S', rating: 5, text: '问题解答很清晰，方案能直接用于生产。', time: '5天前', likes: 18 },
  ]
})

const serviceRatingSummary = computed(() => {
  const reviews = serviceReviewRows.value
  const counts = [5, 4, 3, 2, 1].map((star) => ({ star, count: reviews.filter((review) => review.rating === star).length }))
  const total = reviews.length
  const average = total ? reviews.reduce((sum, row) => sum + row.rating, 0) / total : Number(serviceDetail.value?.rating || 0)
  return { total, average, counts }
})

const serviceSellerMeta = computed(() => {
  const svc = serviceDetail.value
  if (!svc) return ''
  const followerCount = svc.followerCount || 12400
  const experience = svc.experience || '5年 AI / MLOps 经验'
  return `${fmtCount(followerCount)} 粉丝 · ${experience} · 通常 ${svc.responseTime || '1h内'} 响应`
})

const nonServiceComments = computed(() => {
  const base = titleOf(detail.value)
  return [
    { user: 'kapibala_user', avatar: 'K', text: `${base} 的详情信息已经能支撑初步接入判断了。`, time: '2小时前', likes: 12 },
    { user: 'builder_lab', avatar: 'B', text: '版式和信息层级清晰很多，阅读体验更像真实资源页。', time: '1天前', likes: 7 },
    { user: 'ai_engineer', avatar: 'A', text: '如果再补上更多样例和更新日志，就更适合直接评估采用。', time: '3天前', likes: 5 },
  ]
})

function copyText(text: string) {
  if (!text) return
  navigator.clipboard?.writeText(text)
}

function openExternal(url?: string) {
  if (!url) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

function backToPlaza() {
  router.push({ name: 'plaza', query: { tab: kind.value } })
}

function resetServicePanels() {
  servicePanel.value = 'empty'
  orderStep.value = 1
  payMethod.value = 'wallet'
  orderNote.value = ''
  chatDraft.value = ''
  chatMessages.value = [{
    role: 'seller',
    text: `你好！我是 ${authorName(detail.value)}，欢迎咨询 ${titleOf(detail.value)} 相关需求。`,
    time: '系统自动回复',
  }]
}

function openServiceChat(prefill?: string) {
  if (!isService.value) return
  servicePanel.value = 'chat'
  if (prefill) {
    chatDraft.value = prefill
    sendChat()
  }
}

function openServiceOrder() {
  if (!isService.value) return
  servicePanel.value = 'order'
  orderStep.value = 1
}

function closeServicePanel() {
  servicePanel.value = 'empty'
}

function sendChat() {
  if (!chatDraft.value.trim()) return
  chatMessages.value.push({ role: 'buyer', text: chatDraft.value.trim(), time: '刚刚' })
  const text = chatDraft.value.trim()
  chatDraft.value = ''
  window.setTimeout(() => {
    chatMessages.value.push({ role: 'seller', text: `已收到你的问题：${text}，我会基于当前项目背景给你更具体的建议。`, time: '刚刚' })
  }, 200)
}

function nextOrderStep() {
  if (orderStep.value === 1) {
    orderStep.value = 2
    return
  }
  if (orderStep.value === 2) {
    orderStep.value = 3
    return
  }
  closeServicePanel()
}

async function loadDetail() {
  if (!id.value) return
  loading.value = true
  detail.value = null
  activeTab.value = 'overview'
  try {
    if (kind.value === 'models') detail.value = await ModelApi.detail(id.value) as Model
    else if (kind.value === 'datasets') detail.value = await DatasetApi.detail(id.value) as Dataset
    else if (kind.value === 'skills') detail.value = await SkillApi.detail(id.value) as SkillCard
    else if (kind.value === 'mcp') detail.value = await McpApi.detail(id.value) as McpServer
    else detail.value = await ServiceApi.detail(id.value) as ServiceDetail
  } finally {
    if (kind.value === 'services') resetServicePanels()
    else activeTab.value = resourceTabs.value[0]?.key || 'overview'
    loading.value = false
  }
}

watch(() => route.fullPath, () => {
  loadDetail()
})

onMounted(() => {
  loadDetail()
})
</script>

<template>
  <div class="plaza-detail-page">
    <div v-if="loading" class="pd-loading">正在加载详情…</div>
    <div v-else-if="detail" class="dp-wrap">
      <div class="dp-header">
        <button class="dp-back" @click="backToPlaza()">← 返回广场</button>
        <div class="dp-title-row">
          <div class="dp-title-main">
            <div class="dp-icon" :style="{ background: isService ? ((detail as any).cover ? `url(${(detail as any).cover}) center/cover no-repeat` : gradientFor(titleOf(detail))) : gradientFor(titleOf(detail)) }">{{ heroIcon(detail) }}</div>
            <div class="dp-title-info">
              <div class="dp-name-row">
                <div class="dp-name">{{ titleOf(detail) }}</div>
                <button v-if="!isService" class="copy-btn" title="复制标题" @click="copyText(titleOf(detail))">⎘</button>
              </div>
              <div v-if="headerTags.length" class="dp-tags">
                <span v-for="tag in headerTags" :key="tag" class="tag">{{ tag }}</span>
              </div>
              <div class="dp-meta-line">
                <template v-for="(meta, index) in headerMeta" :key="meta">
                  <span>{{ meta }}</span>
                  <span v-if="index < headerMeta.length - 1">·</span>
                </template>
              </div>
            </div>
          </div>

          <div v-if="isService" class="dp-actions svc-top-actions">
            <button class="svc-top-btn svc-top-btn-secondary" @click="openServiceChat()">💬 咨询卖家</button>
            <button class="svc-top-btn svc-top-btn-primary" @click="openServiceOrder()">立即购买 <span class="svc-top-price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></button>
          </div>
          <div v-else class="dp-actions">
            <span class="dp-counter">⬇ {{ fmtCount((detail as any).downloads || 0) }}</span>
            <button class="btn btn-g btn-sm">♡ {{ fmtCount((detail as any).likes || 0) }}</button>
            <button class="btn btn-sm coin-btn">💰 投币</button>
            <button class="btn btn-p btn-sm" @click="openExternal((detail as any).repoUrl || (detail as any).url)">打开链接</button>
          </div>
        </div>
      </div>

      <template v-if="isService">
        <div class="svc-layout">
          <div class="svc-left">
            <div class="svc-seller-card">
              <div class="ava a44" :style="{ background: gradientFor(authorName(detail)) }">{{ authorAvatar(detail) }}</div>
              <div class="svc-seller-info">
                <div class="svc-seller-name">{{ authorName(detail) }}</div>
                <div class="svc-seller-meta">{{ serviceSellerMeta }}</div>
              </div>
              <button class="svc-follow-btn">+ 关注</button>
            </div>

            <div class="svc-guarantee">
              <span v-for="item in serviceGuarantees" :key="item" class="g-tag">✓ {{ item }}</span>
            </div>

            <div class="dp-stats-grid svc-stats-grid">
              <div v-for="stat in primaryStatCards" :key="stat.label" class="dp-stat-card">
                <div class="dp-stat-num" :style="{ color: stat.accent }">{{ stat.value }}</div>
                <div class="dp-stat-label">{{ stat.label }}</div>
              </div>
            </div>

            <div class="tl-section">
              <div class="tl-section-title">📋 服务内容</div>
              <div class="dp-copy">{{ subtitleOf(detail) }}</div>
              <ul class="svc-content-list">
                <li v-for="item in serviceDeliverables" :key="item">{{ item }}</li>
              </ul>
            </div>

            <div class="tl-section">
              <div class="tl-section-title">💬 快捷咨询</div>
              <div class="svc-quick-phrases">
                <span v-for="phrase in quickPhrases" :key="phrase" class="phrase" @click="openServiceChat(phrase)">{{ phrase }}</span>
              </div>
            </div>

            <div class="rv-section">
              <div class="rv-header">
                <div class="rv-title">用户评价<span class="rv-count">({{ serviceRatingSummary.total || Number((detail as any).reviewsCount || 0) }})</span></div>
              </div>
              <div class="rv-summary">
                <div class="rv-avg">
                  <div class="rv-avg-num">{{ serviceRatingSummary.average ? serviceRatingSummary.average.toFixed(1) : Number((detail as any).rating || 0).toFixed(1) }}</div>
                  <div class="rv-avg-stars">⭐⭐⭐⭐⭐</div>
                  <div class="rv-avg-total">{{ serviceRatingSummary.total || Number((detail as any).reviewsCount || 0) }} 条评价</div>
                </div>
                <div class="rv-bars">
                  <div v-for="item in serviceRatingSummary.counts" :key="item.star" class="rv-bar-row">
                    <span>{{ item.star }}⭐</span>
                    <div class="bar"><div class="fill" :style="{ width: `${serviceRatingSummary.total ? Math.round((item.count / serviceRatingSummary.total) * 100) : (item.star === 5 ? 100 : 0)}%` }"></div></div>
                    <span>{{ item.count }}</span>
                  </div>
                </div>
              </div>

              <div v-for="review in serviceReviewRows" :key="review.name + review.time" class="rv-item">
                <div class="rv-ava"><div class="ava a28" :style="{ background: gradientFor(review.name) }">{{ review.avatar }}</div></div>
                <div class="rv-item-body">
                  <div class="rv-item-header"><span class="rv-item-name">{{ review.name }}</span><span class="rv-item-stars">{{ '⭐'.repeat(review.rating) }}</span><span class="rv-item-time">{{ review.time }}</span></div>
                  <div class="rv-item-text">{{ review.text }}</div>
                  <div class="rv-item-actions"><span>👍 {{ review.likes }}</span><span>💬 回复</span></div>
                </div>
              </div>
            </div>

            <div class="svc-bottom-bar">
              <button class="btn btn-g" style="flex:1;justify-content:center" @click="openServiceChat()">💬 咨询卖家</button>
              <button class="btn btn-p" style="flex:2;justify-content:center" @click="openServiceOrder()">立即购买 ¥{{ Number((detail as any).price || 0).toLocaleString() }}</button>
            </div>
          </div>

          <div class="svc-right">
            <div v-if="servicePanel === 'empty'" class="svc-right-empty">
              <div class="hint-icon">💬</div>
              <div class="hint-text">点击下方「咨询卖家」开始聊天<br>或点击「立即购买」创建订单</div>
            </div>

            <div v-else-if="servicePanel === 'order'" class="svc-order-panel">
              <div class="svc-order-header">
                <span>创建订单</span>
                <button class="close-btn" @click="closeServicePanel()">×</button>
              </div>
              <div class="svc-order-body">
                <div class="svc-order-steps">
                  <div class="svc-step" :class="{ active: orderStep === 1 }"><div class="step-num">1</div><div>确认订单</div><div class="svc-step-line"></div></div>
                  <div class="svc-step" :class="{ active: orderStep === 2 }"><div class="step-num">2</div><div>支付</div><div class="svc-step-line"></div></div>
                  <div class="svc-step" :class="{ active: orderStep === 3 }"><div class="step-num">3</div><div>服务中</div></div>
                </div>

                <div v-if="orderStep === 1">
                  <div class="svc-section-title">订单详情</div>
                  <div class="svc-order-item"><span class="label">服务名称</span><span class="value">{{ titleOf(detail) }}</span></div>
                  <div class="svc-order-item"><span class="label">服务商</span><span class="value">{{ authorName(detail) }}</span></div>
                  <div class="svc-order-item"><span class="label">服务类型</span><span class="value">{{ (detail as any).serviceMode || '一次性深度咨询' }}</span></div>
                  <div class="svc-order-item"><span class="label">服务周期</span><span class="value">{{ (detail as any).serviceCycle || '咨询 + 30天跟踪答疑' }}</span></div>
                  <div class="svc-order-item"><span class="label">服务保障</span><span class="value green">{{ serviceGuarantees[0] }}</span></div>
                  <div class="svc-section-title">备注信息</div>
                  <textarea v-model="orderNote" class="svc-order-note" placeholder="请描述您的需求，如：需要部署的模型名称、当前硬件环境、预期并发量等..."></textarea>
                  <div class="svc-order-total"><span>应付金额</span><span class="price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></div>
                </div>

                <div v-else-if="orderStep === 2">
                  <div class="svc-section-title">选择支付方式</div>
                  <div class="svc-pay-methods">
                    <button class="svc-pay-method" :class="{ selected: payMethod === 'wallet' }" @click="payMethod = 'wallet'"><div class="pay-icon">💳</div><div>平台余额</div><div class="pay-tip">余额: ¥1,280</div></button>
                    <button class="svc-pay-method" :class="{ selected: payMethod === 'wechat' }" @click="payMethod = 'wechat'"><div class="pay-icon">📱</div><div>微信支付</div></button>
                    <button class="svc-pay-method" :class="{ selected: payMethod === 'alipay' }" @click="payMethod = 'alipay'"><div class="pay-icon">🔵</div><div>支付宝</div></button>
                  </div>
                  <div class="svc-order-total"><span>支付金额</span><span class="price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></div>
                  <div class="svc-pay-tips">
                    <div>· 支付后资金将由平台托管，服务完成后转给服务商</div>
                    <div>· 如对服务不满意，可在 7 天内申请全额退款</div>
                    <div>· 订单编号将在支付成功后生成</div>
                  </div>
                </div>

                <div v-else class="svc-order-success">
                  <div class="success-icon">✅</div>
                  <div class="success-title">支付成功</div>
                  <div class="success-sub">订单编号: KPB-2026041012345</div>
                  <div class="success-sub">服务商将在 {{ (detail as any).responseTime || '1 小时' }} 内与您联系</div>
                  <div class="success-actions">
                    <button class="btn btn-g btn-sm" @click="closeServicePanel()">返回服务页</button>
                    <button class="btn btn-p btn-sm" @click="servicePanel = 'chat'">联系卖家</button>
                  </div>
                </div>
              </div>
              <div class="svc-order-footer">
                <button class="btn btn-p" style="width:100%;justify-content:center" @click="nextOrderStep()">{{ orderStep === 1 ? '确认订单并支付' : orderStep === 2 ? '确认支付' : '完成' }}</button>
              </div>
            </div>

            <div v-else class="svc-chat-panel">
              <div class="svc-chat-header">
                <div class="seller-ava" :style="{ background: gradientFor(authorName(detail)) }">{{ authorAvatar(detail) }}</div>
                <div class="seller-info">
                  <div class="seller-name">{{ authorName(detail) }}</div>
                  <div class="seller-status">● 在线 · 通常 {{ (detail as any).responseTime || '1h内' }} 回复</div>
                </div>
                <button class="close-btn" @click="closeServicePanel()">×</button>
              </div>
              <div class="svc-chat-messages">
                <div v-for="(message, index) in chatMessages" :key="index" class="svc-msg" :class="message.role">
                  <div class="msg-ava">{{ message.role === 'seller' ? authorAvatar(detail) : '我' }}</div>
                  <div>
                    <div class="msg-bubble">{{ message.text }}</div>
                    <div class="msg-time">{{ message.time }}</div>
                  </div>
                </div>
              </div>
              <div class="svc-chat-input-area">
                <div class="svc-chat-quick">
                  <span v-for="phrase in quickPhrases.slice(0, 3)" :key="phrase" class="phrase" @click="chatDraft = phrase">{{ phrase }}</span>
                </div>
                <div class="svc-chat-input-row">
                  <textarea v-model="chatDraft" class="svc-chat-input" placeholder="输入消息..." @keydown.enter.exact.prevent="sendChat()"></textarea>
                  <button class="svc-chat-send" @click="sendChat()">发送</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="dp-tabs">
          <button v-for="tab in resourceTabs" :key="tab.key" class="dp-tab" :class="{ on: activeTab === tab.key }" @click="activeTab = tab.key">
            {{ tab.label }}<span v-if="tab.count" class="tab-count">{{ tab.count }}</span>
          </button>
        </div>

        <div class="dp-body">
          <template v-if="activeTab === 'overview'">
            <div class="dp-main">
              <div class="dp-markdown">
                <section v-for="section in nonServiceSections" :key="section.title" class="tl-section">
                  <div class="tl-section-title">{{ section.title }}</div>
                  <div class="dp-copy">{{ section.body }}</div>
                  <ul v-if="section.list?.length" class="detail-list">
                    <li v-for="item in section.list" :key="item">{{ item }}</li>
                  </ul>
                  <div v-if="section.table?.length" class="dp-table-wrap">
                    <table class="dp-table">
                      <thead>
                        <tr>
                          <th v-for="key in Object.keys(section.table[0])" :key="key">{{ key }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, rowIndex) in section.table" :key="rowIndex">
                          <td v-for="key in Object.keys(section.table[0])" :key="key">{{ row[key] }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <pre v-if="section.code" class="dp-code"><code>{{ section.code }}</code></pre>
                </section>
              </div>
            </div>

            <aside class="dp-sidebar">
              <div class="dp-card">
                <div class="dp-card-title"><span class="icon">📊</span>{{ kind === 'models' ? 'Downloads last month' : kind === 'datasets' ? '数据趋势' : kind === 'skills' ? '安装趋势' : '能力概览' }}</div>
                <div class="dp-big-num">{{ trendValue }}</div>
                <div class="dp-trend"><div v-for="(height, index) in trendBars" :key="index" class="dp-trend-bar" :style="{ height: `${height}%` }"></div></div>
              </div>
              <div class="dp-card">
                <div class="dp-card-title"><span class="icon">ℹ️</span>{{ kind === 'models' ? 'Model Info' : kind === 'datasets' ? 'Dataset Info' : kind === 'skills' ? 'Package Info' : 'Server Info' }}</div>
                <div v-for="row in sidebarInfoRows" :key="row.label" class="dp-stat-row"><span class="label">{{ row.label }}</span><span class="value">{{ row.value }}</span></div>
              </div>
              <div class="dp-card">
                <div class="dp-card-title"><span class="icon">🚀</span>{{ extraCardTitle }}</div>
                <div class="tag-flow" style="margin-bottom:10px"><span v-for="tag in extraCardTags" :key="tag" class="tag">{{ tag }}</span></div>
                <button class="btn btn-p btn-sm wide-btn" @click="openExternal((detail as any).repoUrl || (detail as any).url)">{{ kind === 'models' ? 'Use this model' : kind === 'mcp' ? '连接服务' : '查看入口' }}</button>
              </div>
              <div class="dp-card">
                <div class="dp-card-title"><span class="icon">🌳</span>{{ kind === 'models' ? 'Model Tree' : kind === 'datasets' ? '字段说明' : kind === 'skills' ? '文件结构' : '能力树' }}</div>
                <div class="extra-lines"><div v-for="line in extraCardLines" :key="line">{{ line }}</div></div>
              </div>
            </aside>
          </template>

          <template v-else-if="activeTab === 'preview'">
            <div class="dp-main dp-main-full">
              <div class="dp-card wide-card">
                <div class="dp-card-title"><span class="icon">🧾</span>数据预览</div>
                <div class="dp-table-wrap">
                  <table class="dp-table">
                    <thead>
                      <tr>
                        <th v-for="key in Object.keys(datasetPreviewRows[0] || {})" :key="key">{{ key }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, index) in datasetPreviewRows" :key="index">
                        <td v-for="key in Object.keys(datasetPreviewRows[0] || {})" :key="key">{{ row[key] }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'files'">
            <div class="dp-main dp-main-full">
              <div class="dp-card wide-card">
                <div class="dp-card-title"><span class="icon">📁</span>{{ kind === 'mcp' ? '配置示例' : '文件版本' }}</div>
                <div class="install-box">{{ installCommand }}</div>
                <div class="file-list">
                  <div v-for="file in fileRows" :key="file.name" class="dp-file-row"><span class="f-icon">{{ file.icon }}</span><span class="f-name">{{ file.name }}</span><span class="f-size">{{ file.size }}</span></div>
                </div>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="dp-main dp-main-full">
              <div class="rv-section">
                <div class="rv-header">
                  <div class="rv-title">{{ kind === 'skills' || kind === 'mcp' ? '用户评价' : '社区讨论' }}<span class="rv-count">({{ nonServiceComments.length }})</span></div>
                  <button class="btn btn-p btn-sm">+ 新讨论</button>
                </div>
                <div class="rv-composer">
                  <textarea class="rv-textarea" placeholder="发表你的看法或提问..."></textarea>
                  <div class="rv-submit-row"><button class="btn btn-p btn-sm">发布</button></div>
                </div>
                <div v-for="comment in nonServiceComments" :key="comment.user + comment.time" class="rv-item">
                  <div class="rv-ava"><div class="ava a28" :style="{ background: gradientFor(comment.user) }">{{ comment.avatar }}</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header"><span class="rv-item-name">{{ comment.user }}</span><span class="rv-item-time">{{ comment.time }}</span></div>
                    <div class="rv-item-text">{{ comment.text }}</div>
                    <div class="rv-item-actions"><span>👍 {{ comment.likes }}</span><span>💬 回复</span></div>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.plaza-detail-page{height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--bg)}
.pd-loading{padding:48px 20px;color:var(--tx3);text-align:center}
.dp-wrap{display:flex;flex-direction:column;height:100%;overflow:hidden;background:var(--bg)}
.dp-header{padding:16px 20px 14px;border-bottom:.5px solid var(--bd);background:rgba(11,11,11,.96);flex-shrink:0}
.dp-back{background:none;border:.5px solid var(--bd);border-radius:6px;color:var(--tx2);font-size:11px;padding:4px 10px;cursor:pointer;margin-bottom:10px;font-family:var(--fn);transition:all .15s}
.dp-back:hover{background:var(--s2);color:var(--tx)}
.dp-title-row{display:flex;align-items:flex-start;gap:18px;justify-content:space-between}
.dp-title-main{display:flex;align-items:flex-start;gap:16px;min-width:0;flex:1}
.dp-icon{width:58px;height:58px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:28px;box-shadow:inset 0 1px 0 rgba(255,255,255,.05);flex-shrink:0;overflow:hidden;color:#fff}
.dp-title-info{min-width:0;flex:1}
.dp-name-row{display:flex;align-items:center;gap:8px}
.dp-name{font-size:24px;font-weight:700;color:var(--tx);line-height:1.2;word-break:break-word}
.copy-btn{width:24px;height:24px;border-radius:6px;border:.5px solid var(--bd);background:var(--s2);color:var(--tx3);cursor:pointer;flex-shrink:0}
.copy-btn:hover{color:var(--tx)}
.dp-tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.dp-meta-line{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:var(--tx3)}
.dp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.dp-counter{font-size:11px;color:var(--tx3)}
.coin-btn{border-color:rgba(255,196,0,.25);color:#f8d36b}
.btn{display:inline-flex;align-items:center;gap:6px;border-radius:8px;padding:8px 12px;font-size:12px;border:.5px solid var(--bd);background:var(--s2);color:var(--tx);cursor:pointer}
.btn-sm{padding:6px 10px;font-size:11px}
.btn-g{background:var(--s2)}
.btn-p{background:linear-gradient(180deg,var(--brand-500,#c69c6d),var(--brand-600,#9d774f));border-color:transparent;color:#111}
.dp-tabs{display:flex;gap:8px;padding:0 20px;border-bottom:.5px solid var(--bd);background:rgba(11,11,11,.96);flex-shrink:0}
.dp-tab{position:relative;padding:12px 4px 11px;border:none;background:none;color:var(--tx3);font-size:12px;cursor:pointer}
.dp-tab.on{color:var(--tx)}
.dp-tab.on::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:999px;background:var(--brand-500,#c69c6d)}
.tab-count{margin-left:4px;color:var(--tx3);font-size:10px}
.dp-body{display:flex;gap:24px;padding:20px;overflow:auto;height:100%}
.dp-main{min-width:0;flex:1}
.dp-main-full{width:100%}
.dp-sidebar{width:320px;flex-shrink:0;display:flex;flex-direction:column;gap:12px}
.dp-card,.rv-section,.tl-section{border:.5px solid var(--bd);background:rgba(20,20,20,.9);border-radius:14px;padding:16px}
.dp-card-title,.tl-section-title{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--tx);margin-bottom:12px}
.icon{font-size:14px}
.dp-markdown{display:flex;flex-direction:column;gap:14px}
.dp-copy{font-size:12px;line-height:1.85;color:var(--tx2)}
.detail-list{margin:10px 0 0;padding-left:18px;color:var(--tx2);font-size:12px;line-height:1.8}
.dp-code{margin-top:12px;padding:14px;border-radius:12px;background:#0f1115;border:.5px solid rgba(255,255,255,.05);color:#d7e6ff;font-size:12px;line-height:1.75;white-space:pre-wrap;word-break:break-word}
.dp-stats-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.dp-stat-card{border:.5px solid var(--bd);background:rgba(17,17,17,.96);border-radius:14px;padding:14px 16px}
.dp-stat-num{font-size:22px;font-weight:700;color:var(--tx);line-height:1.1}
.dp-stat-label{font-size:11px;color:var(--tx3);margin-top:6px}
.dp-stat-row{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:.5px dashed rgba(255,255,255,.06);font-size:12px}
.dp-stat-row:last-child{padding-bottom:0;border-bottom:none}
.dp-stat-row .label{color:var(--tx3)}
.dp-stat-row .value{color:var(--tx);text-align:right}
.tag{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.05);border:.5px solid rgba(255,255,255,.06);font-size:11px;color:var(--tx2)}
.tag-flow{display:flex;gap:6px;flex-wrap:wrap}
.dp-big-num{font-size:24px;font-weight:700;color:var(--tx)}
.dp-trend{display:flex;align-items:flex-end;gap:6px;height:92px;margin-top:14px}
.dp-trend-bar{flex:1;border-radius:999px 999px 4px 4px;background:linear-gradient(180deg,var(--brand-500,#c69c6d),rgba(198,156,109,.22))}
.extra-lines{font-size:11px;color:var(--tx2);line-height:1.9}
.wide-btn{width:100%;justify-content:center}
.dp-table-wrap{overflow:auto;border-radius:12px;border:.5px solid rgba(255,255,255,.06);background:#101214}
.dp-table{width:100%;border-collapse:collapse;min-width:520px}
.dp-table th,.dp-table td{padding:10px 12px;font-size:12px;text-align:left;border-bottom:.5px solid rgba(255,255,255,.05)}
.dp-table th{color:var(--tx3);font-weight:500;background:rgba(255,255,255,.02)}
.install-box{padding:12px 14px;border-radius:12px;background:#0f1115;border:.5px solid rgba(255,255,255,.05);color:#d7e6ff;font-size:12px;line-height:1.75;word-break:break-word;margin-bottom:14px}
.file-list{display:flex;flex-direction:column}
.dp-file-row{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:.5px solid rgba(255,255,255,.05)}
.dp-file-row:last-child{border-bottom:none}
.f-icon{width:24px;text-align:center}
.f-name{flex:1;color:var(--tx);font-size:12px}
.f-size{color:var(--tx3);font-size:11px}
.rv-header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
.rv-title{font-size:14px;font-weight:600;color:var(--tx)}
.rv-count{margin-left:4px;color:var(--tx3);font-size:11px}
.rv-composer{padding:14px;border-radius:12px;border:.5px solid rgba(255,255,255,.06);background:rgba(255,255,255,.02);margin-bottom:14px}
.rv-textarea{width:100%;min-height:72px;border:none;outline:none;resize:vertical;background:transparent;color:var(--tx);font-size:12px;line-height:1.7}
.rv-submit-row{display:flex;justify-content:flex-end;margin-top:10px}
.rv-item{display:flex;gap:10px;padding:14px 0;border-top:.5px solid rgba(255,255,255,.05)}
.rv-item:first-of-type{border-top:none;padding-top:0}
.rv-item-body{min-width:0;flex:1}
.rv-item-header{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.rv-item-name{font-size:12px;color:var(--tx);font-weight:600}
.rv-item-stars{color:#f6d26b;font-size:11px}
.rv-item-time{font-size:11px;color:var(--tx3)}
.rv-item-text{font-size:12px;color:var(--tx2);line-height:1.75}
.rv-item-actions{display:flex;gap:14px;margin-top:8px;font-size:11px;color:var(--tx3)}
.ava{display:flex;align-items:center;justify-content:center;border-radius:50%;color:#fff;font-weight:700}
.a28{width:28px;height:28px;font-size:12px}
.a44{width:44px;height:44px;font-size:16px}
.svc-layout{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:0;height:100%;overflow:hidden}
.svc-left{padding:20px;overflow:auto;display:flex;flex-direction:column;gap:14px}
.svc-right{border-left:.5px solid var(--bd);background:#0f0f10;overflow:hidden;display:flex;flex-direction:column}
.svc-seller-card{display:flex;align-items:center;gap:12px;padding:16px;border:.5px solid var(--bd);background:rgba(20,20,20,.92);border-radius:14px}
.svc-seller-info{min-width:0;flex:1}
.svc-seller-name{font-size:14px;font-weight:600;color:var(--tx)}
.svc-seller-meta{font-size:11px;color:var(--tx3);line-height:1.8;margin-top:4px}
.svc-follow-btn{border:.5px solid var(--bd);background:var(--s2);color:var(--tx);border-radius:999px;padding:7px 12px;cursor:pointer;font-size:11px}
.svc-guarantee{display:flex;gap:8px;flex-wrap:wrap}
.g-tag{display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:999px;background:rgba(92,191,127,.08);border:.5px solid rgba(92,191,127,.18);font-size:11px;color:#9be2ae}
.svc-content-list{padding-left:18px;margin:12px 0 0;color:var(--tx2);font-size:12px;line-height:1.9}
.svc-quick-phrases,.svc-chat-quick{display:flex;gap:8px;flex-wrap:wrap}
.phrase{display:inline-flex;align-items:center;padding:7px 12px;border-radius:999px;border:.5px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);font-size:11px;color:var(--tx2);cursor:pointer}
.phrase:hover{background:rgba(255,255,255,.06);color:var(--tx)}
.rv-summary{display:grid;grid-template-columns:160px 1fr;gap:18px;padding:14px;border-radius:12px;background:rgba(255,255,255,.03);border:.5px solid rgba(255,255,255,.05);margin-bottom:10px}
.rv-avg{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.rv-avg-num{font-size:32px;font-weight:700;color:var(--tx)}
.rv-avg-stars{font-size:14px;color:#f6d26b;margin-top:4px}
.rv-avg-total{font-size:11px;color:var(--tx3);margin-top:6px}
.rv-bars{display:flex;flex-direction:column;gap:8px;justify-content:center}
.rv-bar-row{display:grid;grid-template-columns:28px 1fr 24px;gap:8px;align-items:center;font-size:11px;color:var(--tx3)}
.bar{height:6px;border-radius:999px;background:rgba(255,255,255,.06);overflow:hidden}
.fill{height:100%;background:linear-gradient(90deg,var(--brand-500,#c69c6d),#f6d26b)}
.svc-bottom-bar{display:flex;gap:10px;position:sticky;bottom:0;padding-top:6px;background:linear-gradient(180deg,rgba(11,11,11,0),rgba(11,11,11,1) 28%)}
.svc-right-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;color:var(--tx3)}
.hint-icon{font-size:48px;margin-bottom:10px}
.hint-text{font-size:12px;line-height:1.8}
.svc-order-panel,.svc-chat-panel{height:100%;display:flex;flex-direction:column}
.svc-order-header,.svc-chat-header{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:14px 16px;border-bottom:.5px solid rgba(255,255,255,.06);color:var(--tx);font-size:13px;font-weight:600}
.close-btn{width:28px;height:28px;border:none;border-radius:8px;background:rgba(255,255,255,.05);color:var(--tx2);cursor:pointer}
.svc-order-body{padding:16px;overflow:auto;flex:1}
.svc-order-steps{display:flex;gap:0;margin-bottom:16px}
.svc-step{flex:1;position:relative;text-align:center;color:var(--tx3);font-size:11px}
.svc-step.active{color:var(--tx)}
.step-num{width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.08);margin:0 auto 6px;font-size:11px}
.svc-step.active .step-num{background:var(--brand-500,#c69c6d);color:#111}
.svc-step-line{position:absolute;left:calc(50% + 14px);right:calc(-50% + 14px);top:11px;height:1px;background:rgba(255,255,255,.08)}
.svc-step:last-child .svc-step-line{display:none}
.svc-section-title{font-size:13px;font-weight:600;color:var(--tx);margin-bottom:10px}
.svc-order-item{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:.5px solid rgba(255,255,255,.05);font-size:12px}
.svc-order-item .label{color:var(--tx3)}
.svc-order-item .value{color:var(--tx);text-align:right}
.svc-order-item .value.green{color:#8fd7a3}
.svc-order-note,.svc-chat-input{width:100%;border:none;outline:none;border-radius:12px;background:rgba(255,255,255,.04);padding:12px 14px;color:var(--tx);font-size:12px;line-height:1.7;resize:vertical}
.svc-order-note{min-height:112px;margin-top:8px}
.svc-order-total{display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:12px;color:var(--tx)}
.svc-order-total .price{font-size:24px;font-weight:700;color:#f6d26b}
.svc-pay-methods{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px}
.svc-pay-method{border:.5px solid rgba(255,255,255,.06);border-radius:14px;background:rgba(255,255,255,.03);color:var(--tx2);padding:14px 10px;cursor:pointer;font-size:11px}
.svc-pay-method.selected{border-color:rgba(198,156,109,.5);background:rgba(198,156,109,.09);color:var(--tx)}
.pay-icon{font-size:22px;margin-bottom:4px}
.pay-tip,.svc-pay-tips{font-size:10px;color:var(--tx3);line-height:1.7}
.svc-pay-tips{margin-top:8px}
.svc-order-footer{padding:14px 16px;border-top:.5px solid rgba(255,255,255,.06)}
.svc-order-success{display:flex;flex-direction:column;align-items:center;text-align:center;padding:30px 0}
.success-icon{font-size:48px;margin-bottom:12px}
.success-title{font-size:16px;font-weight:600;color:var(--tx);margin-bottom:6px}
.success-sub{font-size:12px;color:var(--tx3);margin-bottom:4px}
.success-actions{display:flex;gap:8px;justify-content:center;margin-top:16px}
.seller-ava{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700}
.seller-status{font-size:11px;color:var(--tx3);margin-top:2px}
.svc-chat-messages{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:12px}
.svc-msg{display:flex;gap:10px;max-width:92%}
.svc-msg.buyer{align-self:flex-end;flex-direction:row-reverse}
.msg-ava{width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.08);font-size:11px;color:var(--tx)}
.msg-bubble{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05);color:var(--tx2);font-size:12px;line-height:1.7}
.svc-msg.buyer .msg-bubble{background:rgba(198,156,109,.15);color:var(--tx)}
.msg-time{margin-top:4px;font-size:10px;color:var(--tx3)}
.svc-chat-input-area{padding:16px;border-top:.5px solid rgba(255,255,255,.06);display:flex;flex-direction:column;gap:10px}
.svc-chat-input-row{display:flex;gap:8px;align-items:flex-end}
.svc-chat-send{height:42px;min-width:64px;border:none;border-radius:10px;background:var(--brand-500,#c69c6d);color:#111;font-weight:600;cursor:pointer}
@media (max-width: 1200px){
  .dp-body{flex-direction:column}
  .dp-sidebar{width:auto}
  .svc-layout{grid-template-columns:1fr}
  .svc-right{border-left:none;border-top:.5px solid var(--bd);min-height:420px}
}
@media (max-width: 768px){
  .dp-header,.dp-body,.svc-left{padding:14px}
  .dp-title-row{flex-direction:column}
  .dp-actions{width:100%;justify-content:flex-start}
  .dp-stats-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rv-summary{grid-template-columns:1fr}
  .svc-pay-methods{grid-template-columns:1fr}
}
</style>
