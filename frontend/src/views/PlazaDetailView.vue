<!-- 中文：广场详情视图。承载帖子/模型/数据集/工具/技能/MCP/视频等多种内容的详情展示。 -->
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ColumnApi, DatasetApi, McpApi, ModelApi, ServiceApi, SkillApi, UserApi, WalletApi } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
import { useRewardAction } from '@/composables/useRewardAction'
import CoinRewardModal from '@/components/global/CoinRewardModal.vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { trackEvent } from '@/lib/track'
import type { Dataset, McpServer, Model, RewardTargetType, Service, SkillCard } from '@/types'

type PlazaDetailKind = 'models' | 'datasets' | 'skills' | 'mcp' | 'services' | 'columns'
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
const ui = useUiStore()
const auth = useAuthStore()

const loading = ref(false)
const detailScrollEl = ref<HTMLElement | null>(null)
const headerCollapsed = ref(false)

function handleDetailScroll(event: Event) {
  const target = event.target as HTMLElement
  const collapseThreshold = window.innerWidth <= 760 ? 56 : 72
  headerCollapsed.value = target.scrollTop > collapseThreshold
}
const detail = ref<DetailLike | null>(null)
const detailUnavailable = ref(false)
const detailUnavailableTitle = ref('该资源已下线或暂不可用')
const detailUnavailableDesc = ref('该内容可能因审核暂停、作者主动下线或链接失效而暂时无法访问。')
const activeTab = ref('overview')
const servicePanel = ref<'empty' | 'order' | 'chat'>('empty')
const orderStep = ref<1 | 2 | 3>(1)
const orderNote = ref('')
const payMethod = ref<'wallet' | 'wechat' | 'alipay'>('wallet')
const chatDraft = ref('')
const chatMessages = ref<Array<{ role: 'seller' | 'buyer'; text: string; time: string }>>([])
const liked = ref(false)
const followed = ref(false)
const { rewarding, rewarded: coined, resetRewardState, submitReward } = useRewardAction()
const showCoinModal = ref(false)
const following = ref(false)
const walletBalance = ref<{ cash: number; frozen: number } | null>(null)
const orderSubmitting = ref(false)
const createdOrderId = ref('')

const kind = computed(() => (route.params.kind as PlazaDetailKind) || 'models')
const id = computed(() => String(route.params.id || ''))
const isService = computed(() => kind.value === 'services')
const isColumn = computed(() => kind.value === 'columns')
const isPreviewMode = computed(() => route.query.preview === '1')

const kindLabel = computed(() => ({
  models: '模型',
  datasets: '数据集',
  skills: 'Skill',
  mcp: 'MCP Server',
  services: '服务市场',
  columns: '专栏',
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
  return [
    `👤 ${authorName(item)}`,
    `🏷️ ${(item as any).category || '专业服务'}`,
    `⏱ ${(item as any).responseTime || '24h 内响应'}`,
    `✅ ${item.ordersCount || 0} 已完成`,
  ]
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
    { label: '综合评分', value: Number(svc.rating || 0) > 0 ? `⭐ ${Number(svc.rating).toFixed(1)}` : '暂无评分', accent: 'var(--amber)' },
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

const displayedLikes = computed(() => {
  const base = Number(detail.value?.likes || 0)
  return fmtCount(base + (liked.value ? 1 : 0))
})

const rewardTargetType = computed<RewardTargetType>(() => {
  if (kind.value === 'models') return 'model'
  if (kind.value === 'datasets') return 'dataset'
  if (kind.value === 'skills') return 'skill'
  if (kind.value === 'mcp') return 'mcp'
  return 'service'
})

// 后端 Bookmark targetType 枚举：'post' | 'video' | 'idea' | 'tool' | 'resource'
const bookmarkTargetType = computed<'post' | 'video' | 'idea' | 'tool' | 'resource'>(() => {
  const map: Record<string, 'post' | 'video' | 'idea' | 'tool' | 'resource'> = {
    models: 'resource',
    datasets: 'resource',
    skills: 'resource',
    mcp: 'resource',
    services: 'resource',
    columns: 'resource',
  }
  return map[kind.value] ?? 'resource'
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

async function copyText(text: string, label = '内容') {
  if (!text) return
  try {
    await navigator.clipboard?.writeText(text)
    ui.toast(`已复制${label}`, 'success')
  } catch {
    ui.toast('复制失败，请手动复制', 'warning')
  }
}

const codeCopied = ref<Record<string, boolean>>({})
async function copyCode(text: string, key: string, label = '代码') {
  if (!text) return
  try {
    await navigator.clipboard?.writeText(text)
    codeCopied.value[key] = true
    ui.toast(`已复制${label}`, 'success')
    setTimeout(() => { codeCopied.value[key] = false }, 2000)
  } catch {
    ui.toast('复制失败，请手动复制', 'warning')
  }
}

function openExternal(url?: string) {
  if (!url) {
    ui.toast('当前资源暂未提供外部链接', 'warning')
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
  ui.toast('已在新标签页打开资源入口', 'success')
}

const showBookmarkModal = ref(false)
const bookmarked = ref(false)
function toggleBookmark() {
  if (!detail.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  showBookmarkModal.value = true
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  bookmarked.value = result.bookmarked
}

function toggleLike() {
  liked.value = !liked.value
  ui.toast(liked.value ? '已点赞该资源' : '已取消点赞', liked.value ? 'success' : 'info')
}

function openCoinModalPanel() {
  if (!detail.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  showCoinModal.value = true
}

async function tipCoin(payload: { points: number; amount: number; message: string }) {
  if (!detail.value) return
  const ok = await submitReward({
    targetType: rewardTargetType.value,
    targetId: id.value,
    points: payload.points,
    amount: payload.amount,
    message: payload.message,
    actionLabel: '投币',
    successLabel: '投币成功',
    onApplied: () => {
      if (!detail.value) return
      ;(detail.value as any).rewardPoints = Number((detail.value as any).rewardPoints || 0) + payload.points
      ;(detail.value as any).rewardAmount = Number((detail.value as any).rewardAmount || 0) + payload.amount
      ;(detail.value as any).rewardsCount = Number((detail.value as any).rewardsCount || 0) + 1
    }
  })
  if (ok) showCoinModal.value = false
}

async function toggleFollow() {
  const authorId = (detail.value as any)?.author?.id
  if (!authorId || following.value) {
    followed.value = !followed.value
    ui.toast(followed.value ? '已关注发布者' : '已取消关注', followed.value ? 'success' : 'info')
    return
  }
  try {
    following.value = true
    const result = await UserApi.follow(authorId)
    followed.value = result.following
    ui.toast(result.following ? '已关注发布者' : '已取消关注', result.following ? 'success' : 'info')
  } catch (error: any) {
    ui.toast(error?.message || '关注状态更新失败', 'warning')
  } finally {
    following.value = false
  }
}

function backToPlaza() {
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.push({ name: 'plaza', query: { tab: kind.value } })
}

function resetServicePanels() {
  servicePanel.value = 'empty'
  orderStep.value = 1
  payMethod.value = 'wallet'
  orderNote.value = ''
  chatDraft.value = ''
  createdOrderId.value = ''
  orderSubmitting.value = false
  chatMessages.value = [{
    role: 'seller',
    text: `你好！我是 ${authorName(detail.value)}，欢迎咨询 ${titleOf(detail.value)} 相关需求。`,
    time: '系统自动回复',
  }]
}

async function loadWalletBalance() {
  if (!auth.isLoggedIn) {
    walletBalance.value = null
    return
  }
  try {
    const balance = await WalletApi.balance()
    walletBalance.value = {
      cash: Number(balance.cash ?? 0),
      frozen: Number(balance.frozen ?? 0),
    }
  } catch {
    walletBalance.value = null
  }
}

function openServiceChat(prefill?: string) {
  if (!isService.value) return
  servicePanel.value = 'chat'
  if (prefill) {
    chatDraft.value = prefill
    sendChat()
  }
}

async function openServiceOrder() {
  if (!isService.value) return
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  servicePanel.value = 'order'
  orderStep.value = 1
  await loadWalletBalance()
}

function closeServicePanel() {
  servicePanel.value = 'empty'
}

function reportCurrentDetail() {
  if (!detail.value) return
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  const typeMap: Record<PlazaDetailKind, 'model' | 'dataset' | 'skill' | 'mcp' | 'service'> = {
    models: 'model',
    datasets: 'dataset',
    skills: 'skill',
    mcp: 'mcp',
    services: 'service',
    columns: 'service',
  }
  ui.openReport({
    targetType: typeMap[kind.value],
    targetId: String((detail.value as any).id || id.value),
    targetTitle: (detail.value as any).title || (detail.value as any).name || kindLabel.value,
  })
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

async function nextOrderStep() {
  if (!detail.value || !isService.value) return
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  if (orderStep.value === 1) {
    orderStep.value = 2
    await loadWalletBalance()
    return
  }
  if (orderStep.value === 2) {
    if (payMethod.value !== 'wallet') {
      ui.toast('当前已接通平台余额支付，下单前请先充值到钱包', 'warning')
      router.push('/profile/wallet')
      return
    }
    if (orderSubmitting.value) return
    orderSubmitting.value = true
    try {
      const created = await ServiceApi.order(String((detail.value as any).id || id.value), {
        requirement: orderNote.value.trim() || undefined,
      })
      createdOrderId.value = created.orderId
      orderStep.value = 3
      await loadWalletBalance()
      ui.toast('订单已创建，资金已进入平台托管', 'success')
    } catch (error: any) {
      ui.toast(error?.message || '订单创建失败，请稍后再试', 'error')
    } finally {
      orderSubmitting.value = false
    }
    return
  }
  closeServicePanel()
}

async function loadDetail() {
  if (!id.value) return
  loading.value = true
  detail.value = null
  detailUnavailable.value = false
  detailUnavailableTitle.value = '该资源已下线或暂不可用'
  detailUnavailableDesc.value = '该内容可能因审核暂停、作者主动下线或链接失效而暂时无法访问。'
  activeTab.value = 'overview'
  headerCollapsed.value = false
  try {
    liked.value = false
    resetRewardState()
    followed.value = false
    const previewParams = isPreviewMode.value ? { preview: '1' } : undefined
    if (kind.value === 'models') detail.value = await ModelApi.detail(id.value, previewParams) as Model
    else if (kind.value === 'datasets') detail.value = await DatasetApi.detail(id.value, previewParams) as Dataset
    else if (kind.value === 'skills') detail.value = await SkillApi.detail(id.value, previewParams) as SkillCard
    else if (kind.value === 'mcp') detail.value = await McpApi.detail(id.value, previewParams) as McpServer
    else if (kind.value === 'columns') detail.value = await ColumnApi.detail(id.value, previewParams)
    else detail.value = await ServiceApi.detail(id.value, previewParams) as ServiceDetail
    // 浏览埋点 → 个人中心历史记录
    if (detail.value && id.value) {
      const resourceTypeMap: Record<string, string> = {
        models: 'model', datasets: 'dataset', skills: 'skill',
        mcp: 'mcp', services: 'service', columns: 'column',
      }
      trackEvent('resource.viewed', {
        resourceType: resourceTypeMap[kind.value] || 'resource',
        resourceId: id.value,
        title: titleOf(detail.value),
      })
    }
  } catch (error: any) {
    const status = Number(error?.response?.status || error?.status || 0)
    const message = error?.response?.data?.message || error?.message || ''
    detail.value = null
    detailUnavailable.value = true
    if (status === 404) {
      detailUnavailableTitle.value = `${kindLabel.value}已下线或不可访问`
      detailUnavailableDesc.value = '该内容可能已被平台暂停、审核驳回或由发布者主动下线。你可以返回广场继续浏览其他可用内容。'
      return
    }
    detailUnavailableTitle.value = '当前内容暂时无法加载'
    detailUnavailableDesc.value = '可能是网络波动或服务暂时繁忙，请稍后重试；如问题持续存在，可返回广场重新进入。'
    ui.toast(message || '详情加载失败，请稍后再试', 'warning')
  } finally {
    if (kind.value === 'services') resetServicePanels()
    else activeTab.value = resourceTabs.value[0]?.key || 'overview'
    loading.value = false
    await nextTick()
    if (detailScrollEl.value) detailScrollEl.value.scrollTo({ top: 0 })
  }
}

watch(() => route.fullPath, () => {
  loadDetail()
})

onMounted(() => {
  loadDetail()
  loadWalletBalance()
})
</script>

<template>
  <div class="plaza-detail-page">
    <div v-if="isPreviewMode" class="preview-mode-bar">
      ⚠️ 预览模式 — 此内容尚未发布，仅供内容审核查看，普通用户无法访问
    </div>
    <div v-if="loading" class="pd-loading">正在加载详情…</div>
    <div v-else-if="detailUnavailable" class="pd-empty-state">
      <div class="pd-empty-icon">🛑</div>
      <div class="pd-empty-title">{{ detailUnavailableTitle }}</div>
      <div class="pd-empty-copy">{{ detailUnavailableDesc }}</div>
      <div class="pd-empty-actions">
        <button class="pd-empty-btn primary" @click="backToPlaza()">返回广场</button>
        <button class="pd-empty-btn" @click="loadDetail()">重新尝试</button>
      </div>
    </div>
    <div v-else-if="detail" class="dp-wrap" :class="{ 'service-detail': isService }">
      <div class="dp-header pd-dp-header" :class="{ collapsed: headerCollapsed }">
        <!-- 完整头部 -->
        <div class="pd-header-full">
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
              <button class="svc-top-btn svc-top-btn-secondary" @click="reportCurrentDetail()">🚩 举报</button>
              <button class="svc-top-btn svc-top-btn-primary" @click="openServiceOrder()">立即购买 <span class="svc-top-price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></button>
            </div>
            <div v-else class="dp-actions">
              <span class="dp-counter">⬇ {{ fmtCount((detail as any).downloads || 0) }}</span>
              <button class="btn btn-g btn-sm" @click="toggleLike()">♡ {{ displayedLikes }}</button>
              <button class="btn btn-sm coin-btn" :class="{ 'coin-btn-active': coined }" :disabled="rewarding" @click="openCoinModalPanel()">💰 {{ rewarding ? '处理中...' : coined ? `已投币 ${(detail as any).rewardPoints || 0}` : `投币 ${(detail as any).rewardPoints || 0}` }}</button>
              <button class="btn btn-g btn-sm" :class="{ active: bookmarked }" @click="toggleBookmark()">{{ bookmarked ? '★ 已收藏' : '☆ 收藏' }}</button>
              <BookmarkModal
                v-if="detail"
                :visible="showBookmarkModal"
                @update:visible="showBookmarkModal = $event"
                :target-type="bookmarkTargetType"
                :target-id="detail.id"
                :target-title="detail.name || detail.title"
                :target-cover="detail.cover || detail.icon || undefined"
                @done="onBookmarkDone"
              />
              <button class="btn btn-sm btn-g" @click="reportCurrentDetail()">🚩 举报</button>
              <button class="btn btn-sm" :class="followed ? 'btn-g' : 'btn-p'" :disabled="following" @click="toggleFollow()">{{ following ? '处理中...' : followed ? '已关注' : '+ Follow' }}</button>
            </div>
          </div>
        </div>

        <!-- 折叠后的 mini 头部 -->
        <div class="pd-header-mini">
          <button class="dp-back dp-back-mini" @click="backToPlaza()">←</button>
          <div class="pd-mini-icon" :style="{ background: isService ? ((detail as any).cover ? `url(${(detail as any).cover}) center/cover no-repeat` : gradientFor(titleOf(detail))) : gradientFor(titleOf(detail)) }">{{ heroIcon(detail) }}</div>
          <div class="pd-mini-copy">
            <div class="pd-mini-name">{{ titleOf(detail) }}</div>
            <div class="pd-mini-sub">{{ kindLabel }} · {{ isService ? authorName(detail) : (headerTags[0] || '') }}</div>
          </div>
          <div class="pd-mini-actions">
            <template v-if="isService">
              <button class="btn btn-p btn-sm" @click="openServiceOrder()">立即购买</button>
              <button class="btn btn-g btn-sm" @click="openServiceChat()">咨询</button>
            </template>
            <template v-else>
              <button class="btn btn-g btn-sm" :class="{ active: liked }" @click="toggleLike()">{{ liked ? '❤' : '♡' }}</button>
              <button class="btn btn-g btn-sm" :class="{ active: bookmarked }" @click="toggleBookmark()">{{ bookmarked ? '★' : '☆' }}</button>
              <button class="btn btn-sm" :class="followed ? 'btn-g' : 'btn-p'" @click="toggleFollow()">{{ followed ? '已关注' : 'Follow' }}</button>
            </template>
          </div>
        </div>
      </div>

      <CoinRewardModal
        :model-value="showCoinModal"
        :loading="rewarding"
        :target-title="titleOf(detail)"
        :target-subtitle="detail ? `${kindLabel} · ${authorName(detail)}` : '为喜欢的内容投币支持一下'"
        :target-icon="kind === 'models' ? '🤖' : kind === 'datasets' ? '🗂️' : kind === 'skills' ? '🧩' : kind === 'mcp' ? '🔌' : '🛠️'"
        :target-accent="detail ? gradientFor(titleOf(detail)) : 'linear-gradient(135deg, rgba(255, 133, 78, .28), rgba(255, 201, 93, .14))'"
        @update:model-value="showCoinModal = $event"
        @confirm="tipCoin"
      />

      <template v-if="isService">
        <div ref="detailScrollEl" class="dp-body service-body" @scroll="handleDetailScroll">
          <div class="svc-layout">
            <div class="svc-left">
              <div class="svc-seller-card">
                <div class="ava a44" :style="{ background: gradientFor(authorName(detail)) }">{{ authorAvatar(detail) }}</div>
                <div class="svc-seller-info">
                  <div class="svc-seller-name">{{ authorName(detail) }}</div>
                  <div class="svc-seller-meta">{{ serviceSellerMeta }}</div>
                </div>
                <button class="svc-follow-btn" :class="{ active: followed }" :disabled="following" @click="toggleFollow()">{{ following ? '处理中...' : followed ? '已关注' : '+ 关注' }}</button>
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
              <div v-show="servicePanel === 'empty'" class="svc-right-empty">
                <div class="hint-icon">💬</div>
                <div class="hint-text">点击下方「咨询卖家」开始聊天<br>或点击「立即购买」创建订单</div>
              </div>

              <div class="svc-order-panel" :class="{ active: servicePanel === 'order' }">
                <div class="svc-order-header">
                  <span>创建订单</span>
                  <button class="close-btn" @click="closeServicePanel()">×</button>
                </div>
                <div class="svc-order-body">
                  <div class="svc-order-steps">
                    <div class="svc-step" :class="{ active: orderStep === 1, done: orderStep > 1 }"><div class="step-num">1</div><div>确认订单</div><div class="svc-step-line"></div></div>
                    <div class="svc-step" :class="{ active: orderStep === 2, done: orderStep > 2 }"><div class="step-num">2</div><div>支付</div><div class="svc-step-line"></div></div>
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
                      <button class="svc-pay-method" :class="{ selected: payMethod === 'wallet' }" @click="payMethod = 'wallet'"><div class="pay-icon">💳</div><div>平台余额</div><div class="pay-tip">可用: ¥{{ Math.max(0, Number(walletBalance?.cash || 0) - Number(walletBalance?.frozen || 0)).toLocaleString() }}</div></button>
                      <button class="svc-pay-method" :class="{ selected: payMethod === 'wechat' }" @click="payMethod = 'wechat'"><div class="pay-icon">📱</div><div>微信支付</div><div class="pay-tip">暂引导至钱包充值</div></button>
                      <button class="svc-pay-method" :class="{ selected: payMethod === 'alipay' }" @click="payMethod = 'alipay'"><div class="pay-icon">🔵</div><div>支付宝</div><div class="pay-tip">暂引导至钱包充值</div></button>
                    </div>
                    <div class="svc-order-total"><span>支付金额</span><span class="price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></div>
                    <div class="svc-pay-tips">
                      <div>· 当前已接通平台余额托管支付，订单创建后资金先冻结到平台</div>
                      <div>· 如需使用微信或支付宝，请先在钱包中完成充值</div>
                      <div>· 创建订单后，服务商将在消息中心与订单卡片中收到处理提醒</div>
                    </div>
                  </div>

                  <div v-else class="svc-order-success">
                    <div class="success-icon">✅</div>
                    <div class="success-title">订单已创建</div>
                    <div class="success-sub">订单编号: {{ createdOrderId || '生成中' }}</div>
                    <div class="success-sub">服务商将在 {{ (detail as any).responseTime || '1 小时' }} 内收到处理提醒并与你联系</div>
                    <div class="success-actions">
                      <button class="btn btn-g btn-sm" @click="closeServicePanel()">返回服务页</button>
                      <button class="btn btn-g btn-sm" @click="router.push('/profile/wallet')">查看钱包</button>
                      <button class="btn btn-p btn-sm" @click="servicePanel = 'chat'">联系卖家</button>
                    </div>
                  </div>
                </div>
                <div v-if="orderStep < 3" class="svc-order-footer">
                  <button class="btn btn-p" style="width:100%;justify-content:center" :disabled="orderSubmitting" @click="nextOrderStep()">{{ orderStep === 1 ? '确认订单并进入支付' : orderSubmitting ? '创建中...' : '确认支付并创建订单' }}</button>
                </div>
              </div>

              <div class="svc-chat-panel" :class="{ active: servicePanel === 'chat' }">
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
                    <button class="svc-chat-send" :disabled="!chatDraft.trim()" @click="sendChat()">发送</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div ref="detailScrollEl" class="pd-scroll-area" @scroll="handleDetailScroll">
          <div class="dp-tabs">
            <button v-for="tab in resourceTabs" :key="tab.key" class="dp-tab" :class="{ on: activeTab === tab.key }" @click="activeTab = tab.key">
              {{ tab.label }}<span v-if="tab.count" class="tab-count">{{ tab.count }}</span>
            </button>
          </div>

          <div class="dp-body">
          <template v-if="activeTab === 'overview'">
            <div class="dp-overview-layout">
              <div class="dp-main">
                <div class="dp-markdown">
                  <section v-for="(section, sIdx) in nonServiceSections" :key="section.title" class="tl-section">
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
                    <pre v-if="section.code" class="dp-code">
                      <button class="code-copy-btn" :title="codeCopied[`code-${sIdx}`] ? '已复制' : '复制代码'" @click="copyCode(section.code, `code-${sIdx}`, '代码')">
                        <svg v-if="!codeCopied[`code-${sIdx}`]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                      </button>
                      <code>{{ section.code }}</code>
                    </pre>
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
            </div>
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
                <div class="install-box">
                  <button class="code-copy-btn" :title="codeCopied['install'] ? '已复制' : '复制命令'" @click="copyCode(installCommand, 'install', '安装命令')">
                    <svg v-if="!codeCopied['install']" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                  </button>
                  <span>{{ installCommand }}</span>
                </div>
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
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.plaza-detail-page{flex:1;min-width:0;width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--bg)}
.pd-loading{padding:48px 20px;color:var(--tx3);text-align:center}
.pd-empty-state{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px 24px;text-align:center;gap:14px;background:radial-gradient(circle at top,rgba(255,179,71,.08),transparent 38%),var(--bg)}
.pd-empty-icon{width:72px;height:72px;border-radius:24px;display:grid;place-items:center;font-size:34px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);box-shadow:0 12px 30px rgba(0,0,0,.18)}
.pd-empty-title{font-size:24px;font-weight:700;color:var(--tx)}
.pd-empty-copy{max-width:520px;line-height:1.8;color:var(--tx3)}
.pd-empty-actions{display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:4px}
.pd-empty-btn{border:none;border-radius:999px;padding:12px 18px;background:rgba(255,255,255,.06);color:var(--tx);cursor:pointer;transition:transform .18s ease,background .18s ease}
.pd-empty-btn.primary{background:linear-gradient(135deg,#7dd3fc,#a78bfa);color:#111827;font-weight:700}
.pd-empty-btn:hover{transform:translateY(-1px);background:rgba(255,255,255,.1)}
.pd-empty-btn.primary:hover{background:linear-gradient(135deg,#93c5fd,#c4b5fd)}
.dp-wrap{flex:1;min-width:0;display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;background:var(--bg)}
.dp-wrap.service-detail{overflow:hidden}
/* ── 折叠头部 ── */
.pd-dp-header{padding:20px 28px 0;flex-shrink:0;border-bottom:.5px solid var(--bd);transition:all .35s cubic-bezier(.4,0,.2,1)}
.dp-header{padding:20px 28px 0;flex-shrink:0}
.pd-header-full{transition:all .35s cubic-bezier(.4,0,.2,1);opacity:1;max-height:400px;overflow:hidden}
.pd-header-mini{display:none;align-items:center;gap:10px;padding:6px 0;opacity:0;transition:all .35s}
.pd-dp-header.collapsed .pd-header-full{opacity:0;max-height:0;pointer-events:none;overflow:hidden}
.pd-dp-header.collapsed .pd-header-mini{display:flex;opacity:1}
.pd-dp-header.collapsed{padding:6px 20px 0}
.pd-mini-icon{width:28px;height:28px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;overflow:hidden;color:#fff}
.pd-mini-copy{flex:1;min-width:0}
.pd-mini-name{font-size:13px;font-weight:600;color:var(--tx);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pd-mini-sub{font-size:10px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pd-mini-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}
/* ── 内容滚动区 ── */
.pd-scroll-area{flex:1;overflow-y:auto;overflow-x:hidden;min-height:0;display:flex;flex-direction:column}
.dp-back{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--tx3);cursor:pointer;margin-bottom:12px;padding:4px 8px;border-radius:6px;border:none;background:none;transition:all .2s;font-family:var(--fn)}
.dp-back:hover{color:var(--tx);background:var(--s2)}
.dp-title-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:10px}
.dp-title-main{display:flex;align-items:flex-start;gap:16px;min-width:0;flex:1}
.dp-icon{width:52px;height:52px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;overflow:hidden;color:#fff}
.dp-title-info{flex:1;min-width:0}
.dp-name-row{display:flex;align-items:center;gap:8px}
.dp-name{font-size:22px;font-weight:600;color:var(--tx);line-height:1.4;word-break:break-word}
.copy-btn{width:22px;height:22px;border-radius:4px;border:none;background:var(--s2);color:var(--tx3);cursor:pointer;transition:all .2s;flex-shrink:0}
.copy-btn:hover{background:var(--s3);color:var(--tx)}
.dp-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}
.dp-meta-line{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:var(--tx3)}
.dp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.dp-counter{font-size:11px;color:var(--tx3)}
.coin-btn{border-color:rgba(255,196,0,.25);color:#f8d36b}
.coin-btn-active{background:rgba(212,132,74,.14);border:.5px solid rgba(212,132,74,.34);color:var(--amber)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:5px 13px;border-radius:6px;font-size:12px;cursor:pointer;border:none;font-family:var(--fn);transition:all .15s;white-space:nowrap}
.btn:active{transform:scale(.95)}
.btn-sm{padding:3px 10px;font-size:11px;border-radius:5px}
.btn-g{background:var(--s2);color:var(--tx2);border:.5px solid var(--bd2)}
.btn-g:hover{border-color:var(--bd3);color:var(--tx)}
.btn-p{background:var(--amber);color:#1a0e00;font-weight:500}
.btn-p:hover{background:var(--al)}
.dp-tabs{display:flex;gap:8px;padding:0 28px;border-bottom:.5px solid var(--bd);flex-shrink:0;position:sticky;top:0;z-index:10;background:var(--bg)}
.dp-tab{position:relative;padding:12px 4px 11px;border:none;background:none;color:var(--tx3);font-size:12px;cursor:pointer}
.dp-tab.on{color:var(--tx)}
.dp-tab.on::after{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:999px;background:var(--amber)}
.tab-count{margin-left:4px;color:var(--tx3);font-size:10px}
.dp-body{flex:1;padding:20px 28px;min-height:0}
.dp-body.service-body{padding:0;gap:0;overflow:hidden;flex:1}
.dp-overview-layout{display:flex;gap:0;width:100%;align-items:flex-start;min-height:0}
.dp-overview-layout>.dp-main{flex:1;min-width:0;padding-right:26px}
.dp-main{min-width:0}
.dp-main-full{width:100%}
.dp-sidebar{width:296px;flex-shrink:0;position:sticky;top:12px;align-self:flex-start;padding-left:24px;border-left:.5px solid var(--bd)}
.dp-card{background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.028));border:.5px solid var(--bd);border-radius:16px;padding:15px 14px;margin-bottom:14px;box-shadow:inset 0 1px 0 rgba(255,255,255,.02)}
.dp-sidebar .dp-card:last-child{margin-bottom:0}
.dp-card-title,.tl-section-title{font-size:14px;font-weight:600;color:var(--tx);margin-bottom:10px;display:flex;align-items:center;gap:6px}
.icon{font-size:14px}
.dp-markdown{font-size:13px;color:var(--tx2);line-height:1.8}
.dp-copy{font-size:12px;color:var(--tx2);line-height:1.8}
.detail-list{padding-left:18px;margin:10px 0;color:var(--tx2);font-size:12px;line-height:1.8}
.dp-code{margin-top:12px;padding:14px;border-radius:12px;background:#0f1115;border:.5px solid rgba(255,255,255,.05);color:#d7e6ff;font-size:12px;line-height:1.75;white-space:pre-wrap;word-break:break-word;position:relative}
.dp-stats-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.dp-stat-card{background:var(--s2);border-radius:10px;padding:14px 16px}
.dp-stat-num{font-size:22px;font-weight:700;color:var(--tx);line-height:1.1}
.dp-stat-label{font-size:11px;color:var(--tx3);margin-top:6px}
.dp-stat-row{display:flex;justify-content:space-between;font-size:11px;padding:6px 0;border-bottom:.5px solid var(--bd);gap:12px}
.dp-stat-row:last-child{border-bottom:none}
.dp-stat-row .label{color:var(--tx3)}
.dp-stat-row .value{color:var(--tx);text-align:right}
.tag{display:inline-flex;align-items:center;font-size:10px;padding:2px 7px;border-radius:5px;background:rgba(255,255,255,.04);color:var(--tx2);border:.5px solid var(--bd);white-space:nowrap}
.tag-flow{display:flex;gap:6px;flex-wrap:wrap}
.dp-big-num{font-size:24px;font-weight:700;color:var(--tx)}
.dp-trend{height:34px;display:flex;align-items:flex-end;gap:4px;margin-top:10px}
.dp-trend-bar{flex:1;background:var(--s4);border-radius:3px;transition:height .3s}
.dp-trend-bar:last-child{background:var(--amber)}
.extra-lines{font-size:11px;color:var(--tx2);line-height:1.9}
.wide-btn{width:100%;justify-content:center;margin-top:2px}
.dp-table-wrap{overflow:auto;border-radius:10px;background:var(--s2)}
.dp-table{width:100%;border-collapse:collapse;min-width:520px}
.dp-table th,.dp-table td{padding:10px 12px;font-size:12px;text-align:left;border-bottom:.5px solid var(--bd)}
.dp-table th{color:var(--tx);font-weight:500;background:rgba(255,255,255,.02)}
.install-box{padding:12px 14px;border-radius:10px;background:#0f1115;border:.5px solid rgba(255,255,255,.05);color:#d7e6ff;font-size:12px;line-height:1.75;word-break:break-word;margin-bottom:14px;position:relative}
.code-copy-btn{position:absolute;top:8px;right:8px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:6px;border:.5px solid rgba(255,255,255,.10);background:rgba(255,255,255,.06);color:rgba(255,255,255,.45);cursor:pointer;transition:all .2s;z-index:1}
.code-copy-btn:hover{background:rgba(255,255,255,.12);color:rgba(255,255,255,.80);border-color:rgba(255,255,255,.18)}
.code-copy-btn svg{display:block}
.file-list{display:flex;flex-direction:column}
.dp-file-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:.5px solid var(--bd)}
.dp-file-row:last-child{border-bottom:none}
.f-icon{width:24px;text-align:center}
.f-name{flex:1;color:var(--tx);font-size:13px}
.f-size{color:var(--tx3);font-size:11px}
.tl-section{margin-bottom:22px}
.tl-section:last-child{margin-bottom:0}
.rv-section{margin-top:20px;padding-top:16px;border-top:.5px solid var(--bd)}
.dp-main-full>.rv-section:first-child{margin-top:0;padding-top:0;border-top:none}
.rv-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:12px}
.rv-title{font-size:14px;font-weight:500;color:var(--tx)}
.rv-count{font-size:11px;color:var(--tx3);margin-left:6px}
.rv-summary{display:flex;gap:16px;margin-bottom:16px;padding:14px;background:var(--s2);border-radius:10px}
.rv-avg{text-align:center;padding-right:16px;border-right:.5px solid var(--bd)}
.rv-avg-num{font-size:28px;font-weight:700;color:var(--amber)}
.rv-avg-stars{font-size:12px;color:var(--amber);margin-top:2px}
.rv-avg-total{font-size:10px;color:var(--tx3);margin-top:2px}
.rv-bars{flex:1;display:flex;flex-direction:column;gap:3px;justify-content:center}
.rv-bar-row{display:flex;align-items:center;gap:6px;font-size:10px;color:var(--tx3)}
.bar{flex:1;height:4px;background:var(--s3);border-radius:2px;overflow:hidden}
.fill{height:100%;background:var(--amber);border-radius:2px}
.rv-composer{margin-bottom:16px;padding:14px;background:var(--s2);border-radius:10px}
.rv-textarea{width:100%;min-height:60px;background:var(--s3);border:.5px solid var(--bd);border-radius:8px;padding:8px 10px;color:var(--tx);font-size:12px;resize:vertical;font-family:var(--fn)}
.rv-textarea::placeholder{color:var(--tx3)}
.rv-submit-row{display:flex;justify-content:flex-end;margin-top:8px}
.rv-item{display:flex;gap:10px;padding:12px 0;border-bottom:.5px solid var(--bd)}
.rv-item:last-child{border-bottom:none}
.rv-ava{flex-shrink:0}
.rv-item-body{flex:1;min-width:0}
.rv-item-header{display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap}
.rv-item-name{font-size:12px;font-weight:500;color:var(--tx)}
.rv-item-stars{font-size:10px;color:var(--amber)}
.rv-item-time{font-size:10px;color:var(--tx3);margin-left:auto}
.rv-item-text{font-size:12px;color:var(--tx2);line-height:1.6}
.rv-item-actions{display:flex;gap:10px;margin-top:6px;font-size:10px;color:var(--tx3)}
.rv-item-actions span{cursor:pointer;transition:color .2s}
.rv-item-actions span:hover{color:var(--tx)}
.ava{display:flex;align-items:center;justify-content:center;border-radius:50%;color:#fff;font-weight:700;overflow:hidden;flex-shrink:0}
.a28{width:28px;height:28px;font-size:11px}
.a44{width:44px;height:44px;font-size:16px}
.dp-wrap.service-detail .dp-header{padding:18px 28px 14px;border-bottom:.5px solid var(--bd);background:rgba(11,11,11,.96)}
.dp-wrap.service-detail .dp-title-row{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:0}
.dp-wrap.service-detail .dp-title-main{display:flex;align-items:center;gap:14px;min-width:0;flex:1}
.dp-wrap.service-detail .dp-name{font-size:18px;font-weight:650}
.dp-wrap.service-detail .dp-meta-line{margin-top:7px}
.svc-price{font-size:28px;font-weight:700;color:var(--red)}
.svc-price .unit{font-size:13px;font-weight:400;color:var(--tx3);margin-left:4px}
.svc-top-actions{display:flex;gap:12px;align-items:center;justify-content:flex-end}
.svc-top-btn{height:42px;padding:0 18px;border-radius:10px;border:.5px solid var(--bd);display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;transition:all .2s}
.svc-top-btn:hover{transform:translateY(-1px)}
.svc-top-btn-secondary{background:var(--s2);color:var(--tx)}
.svc-top-btn-secondary:hover{background:var(--s3)}
.svc-top-btn-primary{background:linear-gradient(180deg,#f0a458,#db8c42);color:#1b1200;border-color:rgba(240,164,88,.4);box-shadow:0 8px 20px rgba(219,140,66,.18)}
.svc-top-btn-primary:hover{opacity:.92}
.svc-top-price{font-weight:700}
.svc-follow-btn{padding:8px 14px;border-radius:10px;background:rgba(255,255,255,.03);color:var(--tx);border:.5px solid var(--bd);font-size:12px;cursor:pointer;transition:all .2s}
.svc-follow-btn:hover,.svc-follow-btn.active{border-color:var(--amber);color:var(--amber);background:rgba(212,132,74,.1)}
.svc-layout{display:grid;grid-template-columns:minmax(0,1fr) 500px;gap:0;width:100%;height:100%;background:var(--bg)}
.svc-left{min-width:0;overflow-y:auto;padding:24px 30px 32px}
.svc-right{width:auto;min-width:500px;max-width:500px;flex-shrink:0;border-left:.5px solid var(--bd);display:flex;flex-direction:column;height:100%;overflow:hidden;background:rgba(255,255,255,.01)}
.svc-seller-card{display:flex;align-items:center;gap:14px;padding:18px 20px;background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.03));border:1px solid rgba(255,255,255,.04);border-radius:14px;margin-bottom:16px}
.svc-seller-info{flex:1;min-width:0}
.svc-seller-name{font-size:14px;font-weight:600;color:var(--tx)}
.svc-seller-meta{font-size:11px;color:var(--tx3);margin-top:4px;line-height:1.7}
.svc-guarantee{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0 18px}
.g-tag{font-size:10px;padding:6px 10px;border-radius:999px;background:rgba(16,185,129,.1);color:var(--green);border:.5px solid rgba(16,185,129,.2)}
.svc-content-list{list-style:none;padding:0;margin:0}
.svc-content-list li{display:flex;align-items:flex-start;gap:8px;padding:8px 0;font-size:12px;color:var(--tx2);line-height:1.7}
.svc-content-list li::before{content:'✓';color:var(--green);font-weight:600;flex-shrink:0}
.svc-bottom-bar{display:none}
.svc-quick-phrases{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.svc-quick-phrases .phrase,.svc-chat-quick .phrase{font-size:10px;padding:6px 12px;border-radius:999px;background:var(--s2);color:var(--tx2);cursor:pointer;border:.5px solid var(--bd);transition:all .2s}
.svc-quick-phrases .phrase:hover,.svc-chat-quick .phrase:hover{background:var(--ad);color:var(--al);border-color:var(--amber)}
.svc-right-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;color:var(--tx3);font-size:12px;gap:8px;padding:24px}
.svc-right-empty .hint-icon{font-size:48px;opacity:.3}
.svc-right-empty .hint-text{text-align:center;line-height:1.7}
.svc-order-panel{display:none;flex-direction:column;height:100%;overflow-y:auto;background:var(--bg)}
.svc-order-panel.active{display:flex}
.svc-order-header{padding:18px 22px;min-height:76px;border-bottom:.5px solid var(--bd);font-size:14px;font-weight:600;color:var(--tx);display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
.svc-order-header .close-btn,.svc-chat-header .close-btn{font-size:18px;cursor:pointer;color:var(--tx3);background:none;border:none;padding:4px;transition:color .2s}
.svc-order-header .close-btn:hover,.svc-chat-header .close-btn:hover{color:var(--tx)}
.svc-order-body{flex:1;padding:18px 22px 20px;overflow-y:auto}
.svc-order-steps{display:flex;gap:0;margin-bottom:20px}
.svc-step{flex:1;text-align:center;position:relative;font-size:10px;color:var(--tx3)}
.svc-step .step-num{width:26px;height:26px;border-radius:50%;background:var(--s2);color:var(--tx3);display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;margin-bottom:5px}
.svc-step.active .step-num{background:var(--amber);color:var(--bg)}
.svc-step.active{color:var(--amber)}
.svc-step.done .step-num{background:var(--green);color:var(--bg)}
.svc-step.done{color:var(--green)}
.svc-step-line{position:absolute;top:13px;left:calc(50% + 18px);right:calc(-50% + 18px);height:2px;background:var(--s2)}
.svc-step.active .svc-step-line,.svc-step.done .svc-step-line{background:var(--amber)}
.svc-order-item{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:12px 0;border-bottom:.5px solid var(--bd);font-size:12px}
.svc-order-item .label{color:var(--tx3);flex-shrink:0}
.svc-order-item .value{color:var(--tx);font-weight:500;text-align:right}
.svc-order-item .value.green{color:var(--green)}
.svc-section-title{font-size:13px;font-weight:600;color:var(--tx);margin-bottom:12px}
.svc-order-total{display:flex;justify-content:space-between;align-items:center;padding:16px 0;font-size:14px;font-weight:600}
.svc-order-total .price{color:var(--red);font-size:22px}
.svc-order-note{width:100%;min-height:92px;background:var(--s2);border:.5px solid var(--bd);border-radius:12px;padding:12px 14px;color:var(--tx);font-size:12px;resize:vertical;font-family:var(--fn);margin:10px 0 2px;line-height:1.6}
.svc-order-note::placeholder,.svc-chat-input::placeholder{color:var(--tx3)}
.svc-pay-methods{display:flex;gap:10px;margin:14px 0}
.svc-pay-method{flex:1;padding:12px 10px;border-radius:12px;background:var(--s2);border:.5px solid var(--bd);cursor:pointer;text-align:center;font-size:11px;color:var(--tx2);transition:all .2s}
.svc-pay-method.selected{border-color:var(--amber);background:var(--ad);color:var(--amber)}
.svc-pay-method:hover{border-color:var(--amber)}
.pay-icon{font-size:20px;margin-bottom:4px}
.pay-tip,.svc-pay-tips{font-size:10px;color:var(--tx3);line-height:1.6}
.svc-pay-tips{margin-top:8px}
.svc-order-footer{padding:18px 22px 22px;border-top:.5px solid var(--bd);flex-shrink:0}
.svc-order-success{display:flex;flex-direction:column;align-items:center;text-align:center;padding:30px 0}
.success-icon{font-size:48px;margin-bottom:12px}
.success-title{font-size:16px;font-weight:600;color:var(--tx);margin-bottom:6px}
.success-sub{font-size:12px;color:var(--tx3);margin-bottom:4px}
.success-actions{display:flex;gap:8px;justify-content:center;margin-top:16px}
.svc-chat-panel{display:none;flex-direction:column;height:100%;overflow:hidden;background:var(--bg)}
.svc-chat-panel.active{display:flex}
.svc-chat-header{padding:16px 22px;min-height:76px;border-bottom:.5px solid var(--bd);display:flex;align-items:center;gap:12px;flex-shrink:0}
.seller-ava{width:40px;height:40px;border-radius:50%;background:linear-gradient(135deg,#5a9fd4,#2a5aa0);display:flex;align-items:center;justify-content:center;font-size:14px;color:#fff;flex-shrink:0}
.seller-info{flex:1;min-width:0}
.seller-name{font-size:14px;font-weight:600;color:var(--tx)}
.seller-status{font-size:11px;color:var(--green);margin-top:4px}
.svc-chat-messages{flex:1;overflow-y:auto;padding:22px;display:flex;flex-direction:column;gap:16px;background:linear-gradient(180deg,rgba(255,255,255,.015),rgba(255,255,255,0))}
.svc-msg{display:flex;gap:10px;max-width:94%}
.svc-msg.seller{align-self:flex-start}
.svc-msg.buyer{align-self:flex-end;flex-direction:row-reverse}
.msg-ava{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;flex-shrink:0}
.svc-msg.seller .msg-ava{background:linear-gradient(135deg,#5a9fd4,#2a5aa0);color:#fff}
.svc-msg.buyer .msg-ava{background:var(--amber);color:#1b1200}
.msg-bubble{padding:12px 14px;border-radius:14px;font-size:12px;line-height:1.7;max-width:100%}
.svc-msg.seller .msg-bubble{background:rgba(255,255,255,.06);color:var(--tx);border-top-left-radius:4px}
.svc-msg.buyer .msg-bubble{background:var(--amber);color:#1b1200;border-top-right-radius:4px}
.msg-time{font-size:9px;color:var(--tx3);margin-top:4px}
.svc-chat-input-area{padding:14px 18px 18px;border-top:.5px solid var(--bd);flex-shrink:0;background:rgba(255,255,255,.015)}
.svc-chat-quick{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.svc-chat-input-row{display:grid;grid-template-columns:minmax(0,1fr) 84px;gap:10px;align-items:stretch}
.svc-chat-input{width:100%;min-height:64px;max-height:110px;background:var(--s2);border:.5px solid var(--bd);border-radius:14px;padding:12px 14px;color:var(--tx);font-size:12px;resize:none;font-family:var(--fn);line-height:1.6}
.svc-chat-input:focus{border-color:var(--amber);outline:none}
.svc-chat-send{border-radius:14px;background:linear-gradient(180deg,#f0a458,#db8c42);color:#1b1200;border:none;cursor:pointer;font-size:13px;font-weight:700;transition:opacity .2s;flex-shrink:0}
.svc-chat-send:hover{opacity:.9}
.svc-chat-send:disabled{opacity:.4;cursor:not-allowed}
@media (max-width: 1360px){
  .svc-layout{grid-template-columns:minmax(0,1fr) 460px}
  .svc-right{min-width:460px;max-width:460px}
}
@media (max-width: 1180px){
  .svc-layout{grid-template-columns:1fr}
  .svc-right{min-width:0;max-width:none;width:100%;border-left:none;border-top:.5px solid var(--bd);min-height:620px}
}
@media (max-width: 900px){
  .dp-title-row,.dp-wrap.service-detail .dp-title-row{flex-direction:column;align-items:flex-start}
  .dp-actions,.svc-top-actions{width:100%;justify-content:flex-start;flex-wrap:wrap}
  .dp-stats-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width: 768px){
  .dp-header,.pd-dp-header{padding-left:20px;padding-right:20px}
  .pd-dp-header.collapsed{padding-left:14px;padding-right:14px}
  .dp-tabs{padding-left:20px;padding-right:20px}
  .dp-body{padding:16px 20px}
  .dp-overview-layout{flex-direction:column}
  .dp-overview-layout>.dp-main{padding-right:0}
  .dp-sidebar{width:auto;position:static;padding-left:0;border-left:none;margin-top:18px}
  .rv-summary{flex-direction:column}
  .rv-avg{padding-right:0;border-right:none;padding-bottom:10px;border-bottom:.5px solid var(--bd)}
  .rv-bars{padding-top:10px}
  .svc-pay-methods{flex-direction:column}
}
@media (max-width: 640px){
  .svc-left{padding:18px 18px 24px}
  .svc-chat-input-row{grid-template-columns:1fr}
  .svc-chat-send{min-height:46px}
}

</style>

<style>
/* ── PlazaDetailView Light 主题覆盖（非 scoped，避免编译器剥离类名） ── */
:root[data-theme='light'] .dp-code,
:root[data-theme='light'] .install-box {
  background: #f6efe6;
  border-color: rgba(112, 101, 89, .12);
  color: #3f342d;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.72);
}

:root[data-theme='light'] .dp-code code {
  color: #3f342d;
}

:root[data-theme='light'] .dp-code .copy-code,
:root[data-theme='light'] .code-copy-btn {
  background: rgba(245, 238, 230, .88);
  color: #6b5e54;
  border-color: rgba(112, 101, 89, .12);
}

:root[data-theme='light'] .dp-code .copy-code:hover,
:root[data-theme='light'] .code-copy-btn:hover {
  background: rgba(201, 120, 82, .14);
  color: var(--amber);
  border-color: rgba(201, 120, 82, .24);
}

:root[data-theme='light'] .dp-table th {
  background: rgba(245, 238, 230, .60);
}

:root[data-theme='light'] .dp-table td {
  border-color: rgba(112, 101, 89, .08);
}

:root[data-theme='light'] #page-svc-detail .dp-header {
  background: rgba(251, 248, 243, .98);
}

:root[data-theme='light'] .svc-seller-card {
  background: linear-gradient(180deg, rgba(255, 255, 255, .92), rgba(248, 243, 236, .92));
  border-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] .svc-right {
  background: rgba(251, 248, 243, .60);
}

:root[data-theme='light'] .svc-msg.seller .msg-bubble {
  background: rgba(245, 238, 230, .88);
  color: var(--tx);
}

:root[data-theme='light'] .svc-chat-messages {
  background: linear-gradient(180deg, rgba(251, 248, 243, .40), rgba(255, 255, 255, 0));
}

:root[data-theme='light'] .svc-chat-input-area {
  background: rgba(251, 248, 243, .60);
}

:root[data-theme='light'] .svc-top-btn-primary {
  background: linear-gradient(180deg, #d08a4a, #c47a3e);
  color: #fff;
  border-color: rgba(201, 120, 82, .32);
  box-shadow: 0 8px 20px rgba(201, 120, 82, .14);
}

:root[data-theme='light'] .svc-chat-send {
  background: linear-gradient(180deg, #d08a4a, #c47a3e);
  color: #fff;
}

:root[data-theme='light'] .g-tag {
  background: rgba(16, 185, 129, .08);
  border-color: rgba(16, 185, 129, .16);
}

:root[data-theme='light'] .svc-follow-btn {
  background: rgba(255, 255, 255, .84);
  border-color: rgba(112, 101, 89, .14);
}

:root[data-theme='light'] .svc-follow-btn:hover,
:root[data-theme='light'] .svc-follow-btn.active {
  background: rgba(201, 120, 82, .08);
  border-color: var(--amber);
  color: var(--amber);
}
</style>

<style scoped>
.preview-mode-bar {
  position: sticky;
  top: 0;
  z-index: 100;
  background: #f59e0b;
  color: #1c1917;
  text-align: center;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
</style>
