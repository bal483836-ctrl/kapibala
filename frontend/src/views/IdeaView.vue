<!-- 中文：Idea / AI App 视图。包含 Idea 列表与详情，支持运行预览、Fork、评论、容器管理等。 -->
<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { IdeaApi, type IdeaCommentItem } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
import { useRewardAction } from '@/composables/useRewardAction'
import CoinRewardModal from '@/components/global/CoinRewardModal.vue'
import UploadIdeaModal from '@/components/modals/UploadIdeaModal.vue'
import { renderMarkdown } from '@/utils/markdown'
import { trackEvent } from '@/lib/track'

const route = useRoute()
const router = useRouter()
const isPreviewMode = computed(() => route.query.preview === '1')
const ui = useUiStore()
const auth = useAuthStore()
const { rewarding, rewarded: coined, resetRewardState, submitReward } = useRewardAction()
const showCoinModal = ref(false)
const showUploadModal = ref(false)

function openUploadModal() {
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  showUploadModal.value = true
}

function onIdeaCreated(_id: string, _slug: string) {
  // 刷新列表以包含新提交的 Idea（审核通过后才会显示）
  void reloadIdeas()
}

// ── Markdown 渲染（介绍页） ──────────────────────────────────────────────────
function renderIntro(idea: IdeaDetail): string {
  if (idea.introParagraphs?.length) {
    const md = idea.introParagraphs.join('\n\n')
    return renderMarkdown(md)
  }
  return renderMarkdown(idea.description || '')
}

// ── 类型定义 ──────────────────────────────────────────────────────────────────

interface IdeaFile {
  id: string
  name: string
  size: string
  url?: string
  description?: string
  lastCommit?: string
  updatedAt?: string
}

interface IdeaComment {
  id: string
  author: { id: string; nickname: string; avatar: string | null } | null
  content: string
  likes: number
  isLiked?: boolean
  createdAt: string
  parentId?: string | null
  replies?: IdeaComment[]
}

interface IdeaCard {
  id: string
  name: string
  slug: string
  tagline: string
  description: string
  category: string
  tags: string[]
  status: string
  sdk: string
  embedUrl: string | null
  cover: string | null
  icon: string | null
  hardware: string | null
  likes: number
  views: number
  forks: number
  author: { id: string; name: string; nickname: string; avatar: string | null } | null
  createdAt: string
  updatedAt: string
}

interface IdeaDetail extends IdeaCard {
  repoUrl: string | null
  license: string | null
  introHeading: string | null
  introParagraphs: string[]
  features: Array<{ icon: string; label: string; desc?: string }> | null
  usageSections: Array<{ title: string; body: string }> | null
  files: IdeaFile[]
  fileAccessMode: 'free' | 'apply' | 'paid'
  filePrice?: number
  rewardsCount: number
  rewardPoints: number
  rewardAmount: number
  publishedAt: string | null
  isLiked?: boolean
  isBookmarked?: boolean
  // App 运行相关字段
  appMode?: 'EXTERNAL' | 'CONTAINER' | null
  externalUrl?: string | null
  containerUrl?: string | null
  containerStatus?: string | null
  entryFile?: string | null
  runtimeVersion?: string | null
  containerPort?: number | null
  containerMemory?: number | null
  containerCpu?: number | null
  codeArchiveUrl?: string | null
}

// ── 状态 ──────────────────────────────────────────────────────────────────────

const ideaItems = ref<IdeaCard[]>([])
const categoryMeta = ref<Array<{ key: string; name: string; count: number }>>([])
const activeCategory = ref('全部')
const keyword = ref('')
const sortBy = ref('trending')
const activeTab = ref<'intro' | 'app' | 'files' | 'community'>('intro')
const currentIdeaId = ref<string | null>(null)
const showDetail = ref(false)
const ideaDetailCache = ref<Record<string, any>>({})
const detailScrollEl = ref<HTMLElement | null>(null)
const headerCollapsed = ref(false)
const liked = ref(false)
const bookmarked = ref(false)
const loading = ref(false)
const loadingMore = ref(false)
const listError = ref<string>('')
const totalCount = ref(0)
const currentPage = ref(1)
const pageSize = 24
const hasMore = computed(() => ideaItems.value.length < totalCount.value)

// 评论相关
const comments = ref<IdeaComment[]>([])
const commentDraft = ref('')
const commentSubmitting = ref(false)
const commentsLoading = ref(false)
const commentsError = ref<string>('')
const replyTo = ref<IdeaComment | null>(null)
const replyDraft = ref('')
const replySubmitting = ref(false)
const pendingCommentLike = ref<Set<string>>(new Set())

// ── SDK / Status 配置 ──────────────────────────────────────────────────────────

const sdkOptions = ['全部', 'Gradio', 'Streamlit', 'Docker', 'Static', 'Custom']
const activeSdk = ref('全部')

const statusMeta: Record<string, { label: string; color: string; bg: string; dot: string }> = {
  RUNNING: { label: 'Running', color: '#10b981', bg: 'rgba(16,185,129,.12)', dot: '#10b981' },
  BUILDING: { label: 'Building', color: '#f59e0b', bg: 'rgba(245,158,11,.12)', dot: '#f59e0b' },
  PAUSED: { label: 'Paused', color: '#6b7280', bg: 'rgba(107,114,128,.12)', dot: '#6b7280' },
  ERROR: { label: 'Error', color: '#ef4444', bg: 'rgba(239,68,68,.12)', dot: '#ef4444' },
  STOPPED: { label: 'Stopped', color: '#6b7280', bg: 'rgba(107,114,128,.12)', dot: '#6b7280' }
}

const sdkIcons: Record<string, string> = {
  GRADIO: '🎨', STREAMLIT: '📊', DOCKER: '🐳', STATIC: '📄', CUSTOM: '⚙️'
}

const categoryIcons: Record<string, string> = {
  'AI 应用': '🤖', '图像生成': '🎨', '自然语言处理': '💬', '音频处理': '🎵',
  '视频处理': '🎬', '数据分析': '📊', '开发工具': '🛠', '教育': '📚',
  '游戏': '🎮', '其他': '📦'
}

function getIconForIdea(idea: IdeaCard): string {
  if (idea.icon) return idea.icon
  return categoryIcons[idea.category] || sdkIcons[idea.sdk] || '💡'
}

function getIconBg(idea: IdeaCard): string {
  const colors = [
    'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
    'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
    'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)',
    'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
    'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)',
    'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)',
    'linear-gradient(135deg, #89f7fe 0%, #66a6ff 100%)',
  ]
  const hash = idea.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  return colors[hash % colors.length]
}

function getStatusMeta(status: string) {
  return statusMeta[status] || statusMeta.BUILDING
}

function formatNumber(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}w`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function formatFileSize(size: string): string {
  const n = Number(size)
  if (isNaN(n)) return size
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${n} B`
}

function timeAgo(dateStr: string): string {
  const now = Date.now()
  const diff = now - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return '刚刚'
  if (mins < 60) return `${mins} 分钟前`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} 个月前`
  return `${Math.floor(months / 12)} 年前`
}

function authorColor(name: string): string {
  const colors = [
    'linear-gradient(135deg,#5a9fd4,#2a5aa0)',
    'linear-gradient(135deg,#d4844a,#a86024)',
    'linear-gradient(135deg,#9b5cda,#5a2a8a)',
    'linear-gradient(135deg,#22c55e,#15803d)',
    'linear-gradient(135deg,var(--teal),#0d6e55)',
  ]
  const idx = (name.charCodeAt(0) || 0) % colors.length
  return colors[idx]
}

function fileIcon(name: string): string {
  if (name.endsWith('.safetensors') || name.endsWith('.bin') || name.endsWith('.pt') || name.endsWith('.pth')) return '🧠'
  if (name.endsWith('.json') || name.endsWith('.yaml') || name.endsWith('.yml') || name.endsWith('.toml')) return '📋'
  if (name.endsWith('.zip') || name.endsWith('.tar') || name.endsWith('.gz') || name.endsWith('.rar')) return '📦'
  if (name.endsWith('.md') || name.endsWith('.txt') || name.endsWith('.rst')) return '📝'
  if (name.endsWith('.py') || name.endsWith('.js') || name.endsWith('.ts')) return '💻'
  if (name.endsWith('.csv') || name.endsWith('.parquet') || name.endsWith('.arrow')) return '📊'
  return '📄'
}

// ── Fallback 数据 ──────────────────────────────────────────────────────────────

const fallbackFiles: IdeaFile[] = [
  { id: 'f1', name: '.gitattributes', size: '1557', lastCommit: 'initial commit', updatedAt: '2026-04-08T00:00:00Z' },
  { id: 'f2', name: 'README.md', size: '4096', lastCommit: 'initial commit', updatedAt: '2026-04-08T00:00:00Z' },
  { id: 'f3', name: 'app.py', size: '10444', lastCommit: 'Update app.py', updatedAt: '2026-04-15T00:00:00Z' },
  { id: 'f4', name: 'requirements.txt', size: '256', lastCommit: 'Create requirements.txt', updatedAt: '2026-04-14T00:00:00Z' },
  { id: 'f5', name: 'config.json', size: '1024', lastCommit: 'Add model config', updatedAt: '2026-04-12T00:00:00Z' },
  { id: 'f6', name: 'model_weights.safetensors', size: '4831838208', lastCommit: 'Upload model weights', updatedAt: '2026-04-10T00:00:00Z' },
]

const fallbackComments: IdeaComment[] = [
  {
    id: 'c1',
    author: { id: 'u10', nickname: 'ml_explorer', avatar: null },
    content: '这个项目非常棒！生成效果很好，请问支持自定义训练吗？',
    likes: 12, isLiked: false, createdAt: '2026-04-18T10:30:00Z',
    replies: [
      { id: 'c1r1', author: { id: 'u1', nickname: 'AI Lab', avatar: null }, content: '感谢支持！目前正在开发自定义训练功能，预计下个版本上线。', likes: 5, isLiked: false, createdAt: '2026-04-18T11:00:00Z' }
    ]
  },
  {
    id: 'c2',
    author: { id: 'u11', nickname: 'dev_student', avatar: null },
    content: '请问对硬件配置有什么要求吗？我本地跑需要多大显存？',
    likes: 8, isLiked: false, createdAt: '2026-04-17T14:20:00Z',
    replies: []
  },
  {
    id: 'c3',
    author: { id: 'u12', nickname: 'creative_ai', avatar: null },
    content: '用了一下午，效果超出预期。分享一下我的使用心得：建议先用低分辨率测试参数，确认效果后再切高分辨率。',
    likes: 23, isLiked: false, createdAt: '2026-04-16T09:15:00Z',
    replies: []
  }
]

const fallbackIdeas: IdeaCard[] = [
  {
    id: 'demo-1', name: 'AI 图像生成器', slug: 'ai-image-gen', tagline: '基于 Stable Diffusion 的在线图像生成工具',
    description: '输入文本描述，即可生成高质量图像。支持多种风格和参数调节。', category: '图像生成',
    tags: ['stable-diffusion', 'text-to-image', 'AI'], status: 'RUNNING', sdk: 'GRADIO',
    embedUrl: null, cover: null, icon: '🎨', hardware: 'T4 GPU',
    likes: 2340, views: 15600, forks: 128,
    author: { id: 'u1', name: 'AI Lab', nickname: 'AI Lab', avatar: null }, createdAt: '2025-12-01T00:00:00Z', updatedAt: '2026-04-01T00:00:00Z'
  },
  {
    id: 'demo-2', name: 'OmniVoice TTS', slug: 'omni-voice', tagline: '600+ 语言的语音合成与克隆',
    description: '支持语音克隆和自定义语音设计，覆盖全球主要语言。', category: '音频处理',
    tags: ['tts', 'voice-clone', 'multilingual'], status: 'RUNNING', sdk: 'GRADIO',
    embedUrl: null, cover: null, icon: '🎵', hardware: 'A10G',
    likes: 1890, views: 12400, forks: 89,
    author: { id: 'u2', name: 'VoiceTech', nickname: 'VoiceTech', avatar: null }, createdAt: '2025-11-15T00:00:00Z', updatedAt: '2026-03-20T00:00:00Z'
  },
  {
    id: 'demo-3', name: '智能代码助手', slug: 'code-assistant', tagline: '基于 LLM 的代码生成与调试工具',
    description: '输入需求描述或粘贴代码，获得智能补全、Bug 修复和代码解释。', category: 'AI 应用',
    tags: ['code', 'llm', 'developer-tools'], status: 'RUNNING', sdk: 'STREAMLIT',
    embedUrl: null, cover: null, icon: '💻', hardware: 'CPU Basic',
    likes: 3210, views: 28900, forks: 256,
    author: { id: 'u3', name: 'DevTools', nickname: 'DevTools', avatar: null }, createdAt: '2025-10-20T00:00:00Z', updatedAt: '2026-04-10T00:00:00Z'
  },
  {
    id: 'demo-4', name: '文档智能问答', slug: 'doc-qa', tagline: '上传文档，智能问答',
    description: '支持 PDF、Word、TXT 等格式，基于 RAG 技术实现精准问答。', category: '自然语言处理',
    tags: ['rag', 'document-qa', 'chatbot'], status: 'RUNNING', sdk: 'GRADIO',
    embedUrl: null, cover: null, icon: '📄', hardware: 'CPU Basic',
    likes: 1560, views: 9800, forks: 67,
    author: { id: 'u4', name: 'NLP Studio', nickname: 'NLP Studio', avatar: null }, createdAt: '2025-09-10T00:00:00Z', updatedAt: '2026-03-15T00:00:00Z'
  },
  {
    id: 'demo-5', name: '视频风格迁移', slug: 'video-style', tagline: '将视频转换为不同艺术风格',
    description: '上传短视频，选择艺术风格，AI 自动完成风格迁移处理。', category: '视频处理',
    tags: ['video', 'style-transfer', 'art'], status: 'BUILDING', sdk: 'DOCKER',
    embedUrl: null, cover: null, icon: '🎬', hardware: 'A100 GPU',
    likes: 890, views: 5600, forks: 34,
    author: { id: 'u5', name: 'VideoAI', nickname: 'VideoAI', avatar: null }, createdAt: '2026-01-05T00:00:00Z', updatedAt: '2026-04-15T00:00:00Z'
  },
  {
    id: 'demo-6', name: '数据可视化工坊', slug: 'data-viz', tagline: '拖拽式数据可视化生成',
    description: '上传 CSV/Excel 数据，自动生成交互式图表和仪表盘。', category: '数据分析',
    tags: ['visualization', 'charts', 'data'], status: 'RUNNING', sdk: 'STREAMLIT',
    embedUrl: null, cover: null, icon: '📊', hardware: 'CPU Basic',
    likes: 2100, views: 18200, forks: 145,
    author: { id: 'u6', name: 'DataViz', nickname: 'DataViz', avatar: null }, createdAt: '2025-08-20T00:00:00Z', updatedAt: '2026-04-05T00:00:00Z'
  },
  {
    id: 'demo-7', name: 'AI 音乐创作', slug: 'ai-music', tagline: '文本描述生成音乐',
    description: '输入音乐风格和情感描述，AI 自动创作原创音乐片段。', category: '音频处理',
    tags: ['music', 'generation', 'creative'], status: 'RUNNING', sdk: 'GRADIO',
    embedUrl: null, cover: null, icon: '🎶', hardware: 'T4 GPU',
    likes: 1780, views: 11300, forks: 92,
    author: { id: 'u7', name: 'MusicAI', nickname: 'MusicAI', avatar: null }, createdAt: '2025-11-01T00:00:00Z', updatedAt: '2026-03-28T00:00:00Z'
  },
  {
    id: 'demo-8', name: '3D 模型生成', slug: '3d-gen', tagline: '从图片或文本生成 3D 模型',
    description: '支持单张图片到 3D 模型的转换，也支持文本描述直接生成。', category: 'AI 应用',
    tags: ['3d', 'generation', 'mesh'], status: 'BUILDING', sdk: 'DOCKER',
    embedUrl: null, cover: null, icon: '🧊', hardware: 'A10G',
    likes: 1230, views: 7800, forks: 56,
    author: { id: 'u8', name: '3D Lab', nickname: '3D Lab', avatar: null }, createdAt: '2026-02-10T00:00:00Z', updatedAt: '2026-04-18T00:00:00Z'
  },
  {
    id: 'demo-9', name: '智能翻译助手', slug: 'translator', tagline: '多语言实时翻译与润色',
    description: '支持 100+ 语言互译，提供专业领域翻译和文本润色功能。', category: '自然语言处理',
    tags: ['translation', 'multilingual', 'nlp'], status: 'RUNNING', sdk: 'GRADIO',
    embedUrl: null, cover: null, icon: '🌐', hardware: 'CPU Basic',
    likes: 2890, views: 21500, forks: 178,
    author: { id: 'u9', name: 'TranslateAI', nickname: 'TranslateAI', avatar: null }, createdAt: '2025-07-15T00:00:00Z', updatedAt: '2026-04-12T00:00:00Z'
  }
]

// ── 计算属性 ──────────────────────────────────────────────────────────────────

const categories = computed(() => {
  const dynamic = categoryMeta.value.map(item => item.name).filter(Boolean)
  const source = dynamic.length ? dynamic : Array.from(new Set(
    (ideaItems.value.length ? ideaItems.value : fallbackIdeas).map(item => item.category).filter(Boolean)
  ))
  return ['全部', ...source]
})

const sortOptions = [
  { key: 'trending', label: 'Trending' },
  { key: 'likes', label: 'Most Likes' },
  { key: 'views', label: 'Most Views' },
  { key: 'recent', label: 'Recently Updated' }
]

const usingFallback = computed(() => !ideaItems.value.length)

const filteredIdeas = computed<IdeaCard[]>(() => {
  if (!usingFallback.value) return ideaItems.value
  // fallback 数据仍然提供本地筛选，保持离线开发体验一致
  return fallbackIdeas.filter(item => {
    if (activeCategory.value !== '全部' && item.category !== activeCategory.value) return false
    if (activeSdk.value !== '全部' && item.sdk !== activeSdk.value.toUpperCase()) return false
    if (keyword.value && !`${item.name} ${item.tagline || ''} ${item.description}`.toLowerCase().includes(keyword.value.toLowerCase())) return false
    return true
  })
})

const currentIdea = computed<IdeaDetail | null>(() => {
  if (!currentIdeaId.value) return null
  const cached = ideaDetailCache.value[currentIdeaId.value]
  if (cached) return cached as IdeaDetail
  const card = (ideaItems.value.length ? ideaItems.value : fallbackIdeas).find(
    item => item.id === currentIdeaId.value || item.slug === currentIdeaId.value
  )
  if (card) return {
    ...card, repoUrl: null, license: null, introHeading: null, introParagraphs: [],
    features: null, usageSections: null, files: fallbackFiles,
    fileAccessMode: 'free' as const, filePrice: undefined,
    rewardsCount: 0, rewardPoints: 0, rewardAmount: 0, publishedAt: null
  } as IdeaDetail
  return null
})

const ideaFiles = computed<IdeaFile[]>(() => {
  return currentIdea.value?.files?.length ? currentIdea.value.files : fallbackFiles
})

const totalFileSize = computed(() => {
  const total = ideaFiles.value.reduce((sum, f) => sum + (Number(f.size) || 0), 0)
  return formatFileSize(String(total))
})

// ── 数据加载 ──────────────────────────────────────────────────────────────────

function buildListQuery(page: number) {
  const query: Record<string, unknown> = {
    page,
    pageSize,
    sort: sortBy.value
  }
  if (keyword.value.trim()) query.q = keyword.value.trim()
  if (activeCategory.value && activeCategory.value !== '全部') query.category = activeCategory.value
  if (activeSdk.value && activeSdk.value !== '全部') query.sdk = activeSdk.value.toUpperCase()
  return query
}

async function loadCategories() {
  try {
    const cats = await IdeaApi.categories()
    if (Array.isArray(cats) && cats.length) categoryMeta.value = cats
  } catch {
    // 分类拉不到时安静降级，使用 fallback 里分类
  }
}

async function loadIdeasPage(page: number, { append = false } = {}) {
  if (page === 1) {
    loading.value = true
    listError.value = ''
  } else {
    loadingMore.value = true
  }

  try {
    const list = await IdeaApi.list(buildListQuery(page))
    const items = Array.isArray(list?.items) ? list.items : []
    totalCount.value = Number(list?.total) || 0
    currentPage.value = page
    if (append) {
      const existingIds = new Set(ideaItems.value.map((item) => item.id))
      const merged = ideaItems.value.slice()
      for (const item of items) {
        if (!existingIds.has(item.id)) merged.push(item)
      }
      ideaItems.value = merged
    } else {
      ideaItems.value = items
    }
  } catch (error: any) {
    listError.value = error?.message || '加载 Idea 列表失败'
    if (page === 1 && !append) {
      totalCount.value = 0
      ideaItems.value = []
    }
    ui.toast(listError.value, 'warning')
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

async function reloadIdeas() {
  currentPage.value = 1
  await loadIdeasPage(1)
}

async function loadMoreIdeas() {
  if (loading.value || loadingMore.value) return
  if (!hasMore.value) return
  await loadIdeasPage(currentPage.value + 1, { append: true })
}

let keywordDebounce: number | null = null
function scheduleKeywordReload() {
  if (keywordDebounce) window.clearTimeout(keywordDebounce)
  keywordDebounce = window.setTimeout(() => {
    keywordDebounce = null
    void reloadIdeas()
  }, 300)
}

async function loadIdeaDetail(id: string) {
  try {
    const detail = await IdeaApi.detail(id, isPreviewMode.value ? { preview: '1' } : undefined)
    ideaDetailCache.value = { ...ideaDetailCache.value, [id]: detail }
    liked.value = !!detail.isLiked
    bookmarked.value = !!detail.isBookmarked
    // 浏览埋点 → 个人中心历史记录（跳过演示数据）
    if (detail?.id && !id.startsWith('demo')) {
      trackEvent('resource.viewed', {
        resourceType: 'idea',
        resourceId: detail.id,
        title: detail.name || detail.tagline || 'Idea',
      })
    }
  } catch {
    if (!ideaDetailCache.value[id]) {
      const bySlug = (ideaItems.value.length ? ideaItems.value : fallbackIdeas).find(item => item.slug === id || item.id === id)
      if (bySlug) ideaDetailCache.value = { ...ideaDetailCache.value, [id]: bySlug }
    }
  }
  await loadComments(id)
}

function normalizeComment(raw: IdeaCommentItem): IdeaComment {
  return {
    id: raw.id,
    content: raw.content,
    likes: raw.likes ?? 0,
    isLiked: !!raw.isLiked,
    createdAt: raw.createdAt,
    parentId: raw.parentId ?? null,
    author: raw.author
      ? { id: raw.author.id, nickname: raw.author.nickname || raw.author.username || '匿名', avatar: raw.author.avatar ?? null }
      : null,
    replies: Array.isArray(raw.replies) ? raw.replies.map(normalizeComment) : []
  }
}

async function loadComments(id: string) {
  commentsLoading.value = true
  commentsError.value = ''
  try {
    const list = await IdeaApi.comments(id)
    comments.value = Array.isArray(list) ? list.map(normalizeComment) : []
  } catch (error: any) {
    commentsError.value = error?.message || '评论加载失败'
    comments.value = []
  } finally {
    commentsLoading.value = false
  }
}

// ── 导航 ──────────────────────────────────────────────────────────────────────

function openIdeaDetail(id: string) {
  currentIdeaId.value = id
  showDetail.value = true
  activeTab.value = 'intro'
  liked.value = false
  bookmarked.value = false
  headerCollapsed.value = false
  resetRewardState()
  commentDraft.value = ''
  replyTo.value = null
  replyDraft.value = ''
  router.replace({ path: `/idea/${id}` }).catch(() => undefined)
  void loadIdeaDetail(id)
  nextTick(() => {
    if (detailScrollEl.value) detailScrollEl.value.scrollTo({ top: 0 })
  })
}

function backToList() {
  showDetail.value = false
  currentIdeaId.value = null
  headerCollapsed.value = false
  router.replace({ path: '/idea' }).catch(() => undefined)
}

function handleDetailScroll(event: Event) {
  const target = event.target as HTMLElement
  const collapseThreshold = window.innerWidth <= 760 ? 56 : 72
  headerCollapsed.value = target.scrollTop > collapseThreshold
}

// ── 交互 ──────────────────────────────────────────────────────────────────────

const likingInProgress = ref(false)
const bookmarkingInProgress = ref(false)

function ensureAuth() {
  if (auth.isLoggedIn) return true
  ui.toast('请先登录', 'warning')
  ui.openLogin()
  return false
}

async function toggleLike() {
  if (!currentIdeaId.value || likingInProgress.value) return
  if (!ensureAuth()) return
  if (currentIdeaId.value.startsWith('demo')) {
    ui.toast('演示数据暂不支持点赞', 'info')
    return
  }
  likingInProgress.value = true
  // 乐观更新
  liked.value = !liked.value
  try {
    const result = await IdeaApi.like(currentIdeaId.value)
    liked.value = result.liked
    // 更新缓存中的 likes 数
    const cached = ideaDetailCache.value[currentIdeaId.value]
    if (cached) {
      cached.likes = result.likes
      cached.isLiked = result.liked
    }
    ui.toast(result.liked ? '已点赞' : '取消点赞', result.liked ? 'success' : 'info')
  } catch (error: any) {
    // 回滚乐观更新
    liked.value = !liked.value
    console.error('[Idea] toggleLike failed:', error?.response?.data || error?.message || error)
    ui.toast(error?.response?.data?.message || error?.message || '点赞失败，请检查网络或重试', 'warning')
  } finally {
    likingInProgress.value = false
  }
}

const showBookmarkModal = ref(false)
function toggleBookmark() {
  if (!currentIdeaId.value) return
  if (!ensureAuth()) return
  if (currentIdeaId.value.startsWith('demo')) {
    ui.toast('演示数据暂不支持收藏', 'info')
    return
  }
  showBookmarkModal.value = true
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  bookmarked.value = result.bookmarked
  const cached = ideaDetailCache.value[currentIdeaId.value!]
  if (cached) cached.isBookmarked = result.bookmarked
}

function openEmbedUrl() {
  if (!currentIdea.value?.embedUrl) {
    ui.toast('当前 Idea 暂未提供在线体验地址', 'warning')
    return
  }
  window.open(currentIdea.value.embedUrl, '_blank', 'noopener,noreferrer')
}

function openRepoUrl() {
  if (!currentIdea.value?.repoUrl) {
    ui.toast('当前 Idea 暂未提供代码仓库地址', 'warning')
    return
  }
  window.open(currentIdea.value.repoUrl, '_blank', 'noopener,noreferrer')
}

// ── 投币 ──────────────────────────────────────────────────────────────────────

function openCoinModal() {
  if (!currentIdea.value) return
  if (!ensureAuth()) return
  showCoinModal.value = true
}

async function tipCoin(payload: { points: number; amount: number; message: string }) {
  if (!currentIdea.value || !currentIdeaId.value) return
  const ok = await submitReward({
    targetType: 'idea',
    targetId: currentIdeaId.value,
    points: payload.points,
    amount: payload.amount,
    message: payload.message,
    actionLabel: '投币',
    successLabel: '投币成功',
    onApplied: () => {
      if (!currentIdea.value) return
      const cached = ideaDetailCache.value[currentIdeaId.value!]
      if (cached) {
        cached.rewardPoints = Number(cached.rewardPoints || 0) + payload.points
        cached.rewardAmount = Number(cached.rewardAmount || 0) + payload.amount
        cached.rewardsCount = Number(cached.rewardsCount || 0) + 1
      }
    }
  })
  if (ok) showCoinModal.value = false
}

// ── 文件下载 ──────────────────────────────────────────────────────────────────

function downloadFile(file: IdeaFile) {
  const mode = currentIdea.value?.fileAccessMode || 'free'
  if (mode === 'free') {
    if (file.url) {
      window.open(file.url, '_blank', 'noopener,noreferrer')
    } else {
      ui.toast('文件下载链接暂未提供', 'info')
    }
  } else if (mode === 'apply') {
    if (!ensureAuth()) return
    ui.toast('该项目文件需申请后下载，请先提交申请', 'info')
  } else if (mode === 'paid') {
    if (!ensureAuth()) return
    ui.toast(`该项目文件需付费后下载（¥${currentIdea.value?.filePrice || 0}）`, 'info')
  }
}

function handleFileAccess() {
  const mode = currentIdea.value?.fileAccessMode || 'free'
  if (mode === 'apply') {
    if (!ensureAuth()) return
    ui.toast('已提交下载申请，请等待作者审核', 'success')
  } else if (mode === 'paid') {
    if (!ensureAuth()) return
    ui.toast(`需支付 ¥${currentIdea.value?.filePrice || 0} 后下载全部文件`, 'info')
  }
}

// ── 评论 ──────────────────────────────────────────────────────────────────────

async function submitComment() {
  const ideaId = currentIdeaId.value
  if (!ideaId || !commentDraft.value.trim() || !ensureAuth()) return
  if (ideaId.startsWith('demo')) {
    ui.toast('演示数据暂不支持评论', 'info')
    return
  }
  const content = commentDraft.value.trim()
  commentSubmitting.value = true
  try {
    const created = await IdeaApi.addComment(ideaId, content)
    comments.value = [normalizeComment(created), ...comments.value]
    commentDraft.value = ''
    ui.toast('评论已发布', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '评论发布失败', 'warning')
  } finally {
    commentSubmitting.value = false
  }
}

function openReply(comment: IdeaComment) {
  replyTo.value = replyTo.value?.id === comment.id ? null : comment
  replyDraft.value = ''
}

async function submitReply(parent: IdeaComment) {
  const ideaId = currentIdeaId.value
  if (!ideaId || !replyDraft.value.trim() || !ensureAuth()) return
  const content = replyDraft.value.trim()
  replySubmitting.value = true
  try {
    const created = await IdeaApi.addComment(ideaId, content, parent.id)
    const normalized = normalizeComment(created)
    comments.value = comments.value.map((comment) => {
      if (comment.id !== parent.id) return comment
      return { ...comment, replies: [...(comment.replies || []), normalized] }
    })
    replyTo.value = null
    replyDraft.value = ''
    ui.toast('回复已发布', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '回复发布失败', 'warning')
  } finally {
    replySubmitting.value = false
  }
}

async function likeComment(comment: IdeaComment) {
  const ideaId = currentIdeaId.value
  if (!ideaId || !ensureAuth()) return
  if (pendingCommentLike.value.has(comment.id)) return
  pendingCommentLike.value.add(comment.id)
  try {
    const result = await IdeaApi.likeComment(ideaId, comment.id)
    const updater = (target: IdeaComment): IdeaComment => ({
      ...target,
      isLiked: result.liked,
      likes: result.likes,
      replies: target.replies?.map(updater)
    })
    comments.value = comments.value.map((item) => {
      if (item.id === comment.id) return updater(item)
      if (item.replies?.some((reply) => reply.id === comment.id)) {
        return { ...item, replies: item.replies.map((reply) => reply.id === comment.id ? updater(reply) : reply) }
      }
      return item
    })
  } catch (error: any) {
    ui.toast(error?.message || '操作失败', 'warning')
  } finally {
    pendingCommentLike.value.delete(comment.id)
  }
}

function authorInitial(author: IdeaCard['author'] | IdeaComment['author']): string {
  if (!author) return '?'
  const name = ('nickname' in author && author.nickname) || ('name' in author && author.name) || ''
  return (name || '?').slice(0, 1).toUpperCase()
}

// ── 生命周期 ──────────────────────────────────────────────────────────────────

function handleContentSync(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; contentType?: string }>).detail
  if (detail?.type === 'content.reviewed' && (!detail.contentType || detail.contentType === 'idea')) {
    void reloadIdeas()
  }
}

onMounted(async () => {
  window.addEventListener('kpbl:content-sync', handleContentSync)
  await Promise.all([loadCategories(), loadIdeasPage(1)])
  const routeId = route.params.id as string | undefined
  if (routeId) void openIdeaDetail(routeId)
})

onBeforeUnmount(() => {
  window.removeEventListener('kpbl:content-sync', handleContentSync)
})

watch([activeCategory, activeSdk, sortBy], () => {
  void reloadIdeas()
})

watch(keyword, () => {
  scheduleKeywordReload()
})

watch(() => route.params.id, (id) => {
  const target = typeof id === 'string' ? id : ''
  if (!target) {
    if (showDetail.value) {
      showDetail.value = false
      currentIdeaId.value = null
      headerCollapsed.value = false
    }
    return
  }
  if (target !== currentIdeaId.value) void openIdeaDetail(target)
})
</script>

<template>
  <div id="page-idea" class="page on" style="overflow:hidden">
    <!-- ═══════════════ 列表页 ═══════════════ -->
    <template v-if="!showDetail">
      <div class="idea-main">
        <div class="idea-hd">
          <div class="idea-hd-top">
            <div class="idea-title-row">
              <span class="idea-page-icon">💡</span>
              <span class="idea-page-title">Idea</span>
              <span class="idea-page-count" v-if="totalCount || filteredIdeas.length">{{ totalCount || filteredIdeas.length }}</span>
            </div>
            <div class="idea-hd-actions">
              <div class="idea-sort">
                <span v-for="opt in sortOptions" :key="opt.key" class="sort-chip" :class="{ on: sortBy === opt.key }" @click="sortBy = opt.key">{{ opt.label }}</span>
              </div>
              <div class="mini-srch" style="width:180px">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
                <input v-model="keyword" placeholder="Search Idea..." />
              </div>
              <button class="btn btn-p btn-sm idea-upload-btn" @click="openUploadModal">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12l7-7 7 7"/></svg>
                发布 Idea
              </button>
            </div>
          </div>
          <div class="idea-filter-row">
            <div class="idea-cats">
              <span v-for="cat in categories" :key="cat" class="icat" :class="{ on: activeCategory === cat }" @click="activeCategory = cat">{{ cat }}</span>
            </div>
            <div class="idea-sdk-filter">
              <span v-for="sdk in sdkOptions" :key="sdk" class="sdk-chip" :class="{ on: activeSdk === sdk }" @click="activeSdk = sdk">{{ sdk }}</span>
            </div>
          </div>
        </div>

        <div class="idea-body">
          <div class="igrid">
            <div v-for="idea in filteredIdeas" :key="idea.id" class="icrd" @click="openIdeaDetail(idea.id)">
              <div class="icrd-cover" :style="{ background: idea.cover ? `url(${idea.cover}) center/cover` : getIconBg(idea) }">
                <div v-if="!idea.cover" class="icrd-icon-overlay">{{ getIconForIdea(idea) }}</div>
                <div class="icrd-status" :style="{ background: getStatusMeta(idea.status).bg, color: getStatusMeta(idea.status).color }">
                  <span class="status-dot" :style="{ background: getStatusMeta(idea.status).dot }"></span>
                  {{ getStatusMeta(idea.status).label }}
                </div>
              </div>
              <div class="icrd-body">
                <div class="icrd-head">
                  <div class="icrd-name">{{ idea.name }}</div>
                  <div class="icrd-sdk">{{ sdkIcons[idea.sdk] || '⚙️' }} {{ idea.sdk }}</div>
                </div>
                <div class="icrd-tagline">{{ idea.tagline || idea.description }}</div>
                <div class="icrd-meta">
                  <div class="icrd-author">
                    <div class="icrd-ava" v-if="idea.author">{{ authorInitial(idea.author) }}</div>
                    <span>{{ idea.author?.nickname || idea.author?.name || '匿名' }}</span>
                  </div>
                  <div class="icrd-stats">
                    <span title="点赞">❤ {{ formatNumber(idea.likes) }}</span>
                  </div>
                </div>
                <div class="icrd-tags" v-if="idea.tags.length">
                  <span v-for="tag in idea.tags.slice(0, 3)" :key="tag" class="itag">{{ tag }}</span>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!filteredIdeas.length && !loading" class="idea-empty">
            <div style="font-size:36px; margin-bottom:12px">💡</div>
            <div style="font-size:14px; color:var(--tx2)">
              {{ listError ? '加载失败' : '暂无匹配的 Idea' }}
            </div>
            <div style="font-size:12px; color:var(--tx3); margin-top:6px">
              {{ listError || '试试调整筛选条件或搜索关键词' }}
            </div>
            <button v-if="listError" class="btn btn-g btn-sm" style="margin-top:12px" @click="reloadIdeas()">重试</button>
          </div>
          <div v-if="loading" class="idea-loading">
            <div class="idea-spinner"></div>
            <span>加载中...</span>
          </div>
          <div v-if="!usingFallback && filteredIdeas.length && hasMore && !loading" class="idea-load-more">
            <button class="btn btn-g btn-sm" :disabled="loadingMore" @click="loadMoreIdeas()">
              {{ loadingMore ? '加载中…' : `加载更多（还有 ${Math.max(0, totalCount - ideaItems.length)} 条）` }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <!-- 上传 Idea 弹窗 -->
    <UploadIdeaModal
      v-if="showUploadModal"
      @close="showUploadModal = false"
      @created="onIdeaCreated"
    />

    <!-- ═══════════════ 详情页 ═══════════════ -->
    <template v-else-if="currentIdea">
      <div class="dp-wrap">
        <div class="dp-header idea-dp-header" :class="{ collapsed: headerCollapsed }">
          <div class="idea-header-full">
            <div class="idea-detail-topbar">
              <button class="dp-back idea-back-btn" @click="backToList()">← 返回</button>
            </div>
            <div class="idea-breadcrumb">
              <span class="bc-link" @click="backToList()">Idea</span>
              <span class="bc-sep">/</span>
              <span class="bc-author" v-if="currentIdea.author">{{ currentIdea.author.nickname || currentIdea.author.name }}</span>
              <span class="bc-sep" v-if="currentIdea.author">/</span>
              <span class="bc-current">{{ currentIdea.name }}</span>
            </div>
            <div class="idea-hero-row">
              <div class="idea-hero-left">
                <div class="idea-hero-icon" :style="{ background: getIconBg(currentIdea) }">{{ getIconForIdea(currentIdea) }}</div>
                <div class="idea-hero-info">
                  <div class="idea-hero-name">{{ currentIdea.name }}</div>
                  <div class="idea-hero-tagline">{{ currentIdea.tagline || currentIdea.description }}</div>
                </div>
              </div>
              <div class="idea-hero-right">
                <div class="idea-status-badge" :style="{ background: getStatusMeta(currentIdea.status).bg, color: getStatusMeta(currentIdea.status).color }">
                  <span class="status-dot" :style="{ background: getStatusMeta(currentIdea.status).dot }"></span>
                  {{ getStatusMeta(currentIdea.status).label }}
                </div>
                <div class="idea-sdk-badge">{{ sdkIcons[currentIdea.sdk] || '⚙️' }} {{ currentIdea.sdk }}</div>
                <div class="idea-hw-badge" v-if="currentIdea.hardware">⚡ {{ currentIdea.hardware }}</div>
              </div>
            </div>
            <div class="idea-hero-actions">
              <button class="btn btn-p btn-sm" @click="openEmbedUrl()">▶ App</button>
              <button class="btn btn-g btn-sm" :class="{ active: liked }" :disabled="likingInProgress" @click="toggleLike()">{{ liked ? '❤ 已点赞' : '♡ 点赞' }} {{ formatNumber(currentIdea.likes) }}</button>
              <button class="btn btn-g btn-sm" :class="{ active: bookmarked }" @click="toggleBookmark()">{{ bookmarked ? '★ 已收藏' : '☆ 收藏' }}</button>
              <BookmarkModal
                v-if="currentIdea"
                :visible="showBookmarkModal"
                @update:visible="showBookmarkModal = $event"
                target-type="idea"
                :target-id="currentIdea.id"
                :target-title="currentIdea.name"
                :target-cover="currentIdea.cover || undefined"
                @done="onBookmarkDone"
              />
              <button class="btn btn-sm coin-btn" :class="{ 'coin-btn-active': coined }" :disabled="rewarding" @click="openCoinModal()">💰 {{ rewarding ? '处理中...' : coined ? `已投币 ${currentIdea.rewardPoints || 0}` : `投币 ${currentIdea.rewardPoints || 0}` }}</button>
              <button class="btn btn-g btn-sm" @click="openRepoUrl()" v-if="currentIdea.repoUrl">📂 代码</button>
            </div>
          </div>

          <div class="idea-header-mini">
            <button class="dp-back dp-back-mini" @click="backToList()">←</button>
            <div class="idea-mini-icon" :style="{ background: getIconBg(currentIdea) }">{{ getIconForIdea(currentIdea) }}</div>
            <div class="idea-mini-copy">
              <div class="idea-mini-name">{{ currentIdea.name }}</div>
              <div class="idea-mini-sub">{{ currentIdea.tagline }}</div>
            </div>
            <div class="idea-mini-actions">
              <button class="btn btn-p btn-sm" @click="openEmbedUrl()">▶ App</button>
              <button class="btn btn-sm coin-btn" :class="{ 'coin-btn-active': coined }" :disabled="rewarding" @click="openCoinModal()">💰</button>
              <button class="btn btn-g btn-sm" :class="{ active: liked }" :disabled="likingInProgress" @click="toggleLike()">{{ liked ? '❤' : '♡' }}</button>
              <button class="btn btn-g btn-sm" :class="{ active: bookmarked }" :disabled="bookmarkingInProgress" @click="toggleBookmark()">{{ bookmarked ? '★' : '☆' }}</button>
            </div>
          </div>

          <div class="idea-tabs">
            <button class="idea-tab" :class="{ on: activeTab === 'intro' }" @click="activeTab = 'intro'">介绍</button>
            <button class="idea-tab" :class="{ on: activeTab === 'app' }" @click="activeTab = 'app'">App</button>
            <button class="idea-tab" :class="{ on: activeTab === 'files' }" @click="activeTab = 'files'">文件</button>
            <button class="idea-tab" :class="{ on: activeTab === 'community' }" @click="activeTab = 'community'">Community</button>
          </div>
        </div>

        <div ref="detailScrollEl" class="idea-scroll" @scroll="handleDetailScroll">
          <!-- 介绍 Tab (首页) -->
          <div v-show="activeTab === 'intro'" class="idea-intro-area">
            <div class="idea-intro-layout">
              <div class="idea-intro-main">
                <section class="idea-section" v-if="currentIdea.introHeading || currentIdea.introParagraphs?.length">
                  <div class="idea-section-title">📖 {{ currentIdea.introHeading || '关于 ' + currentIdea.name }}</div>
                  <div class="idea-markdown rendered-intro" v-html="renderIntro(currentIdea)"></div>
                </section>

                <section class="idea-section" v-if="currentIdea.features?.length">
                  <div class="idea-section-title">⚡ 功能特性</div>
                  <div class="idea-feature-grid">
                    <div v-for="f in currentIdea.features" :key="f.label" class="idea-feature-card">
                      <span class="idea-feature-icon">{{ f.icon }}</span>
                      <div class="idea-feature-label">{{ f.label }}</div>
                      <div class="idea-feature-desc" v-if="f.desc">{{ f.desc }}</div>
                    </div>
                  </div>
                </section>

                <section class="idea-section" v-if="currentIdea.usageSections?.length">
                  <div class="idea-section-title">📘 使用方法</div>
                  <div class="idea-markdown">
                    <template v-for="step in currentIdea.usageSections" :key="step.title">
                      <h3>{{ step.title }}</h3>
                      <p>{{ step.body }}</p>
                    </template>
                  </div>
                </section>

                <section class="idea-section" v-if="!currentIdea.introHeading && !currentIdea.introParagraphs?.length && !currentIdea.features?.length">
                  <div class="idea-section-title">📖 关于 {{ currentIdea.name }}</div>
                  <div class="idea-markdown">
                    <p>{{ currentIdea.description }}</p>
                  </div>
                </section>

                <!-- 评论区 -->
                <div class="cmt-sec">
                  <div class="cmt-sec-title">评论 ({{ comments.length }})</div>

                  <div class="cmtia">
                    <div class="ava a28" :style="{ background: auth.user ? authorColor(auth.user.nickname) : 'var(--s3)' }">
                      {{ auth.user?.nickname?.[0]?.toUpperCase() || '?' }}
                    </div>
                    <div style="flex:1">
                      <textarea
                        class="cmti"
                        v-model="commentDraft"
                        placeholder="写下你的见解... 支持 Markdown"
                        @keydown.ctrl.enter="submitComment"
                      ></textarea>
                      <div class="cmtacts">
                        <span style="font-size:10.5px;color:var(--tx3)">Ctrl+Enter 快速发布</span>
                        <button class="btn btn-p btn-xs" :disabled="commentSubmitting || !commentDraft.trim()" @click="submitComment">
                          {{ commentSubmitting ? '发布中...' : '发布' }}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div v-if="commentsLoading" class="cmt-empty">
                    评论加载中...
                  </div>
                  <div v-else-if="commentsError" class="cmt-empty">
                    {{ commentsError }}
                    <button class="btn btn-g btn-xs" style="margin-left:8px" @click="currentIdeaId && loadComments(currentIdeaId)">重试</button>
                  </div>
                  <div v-else-if="comments.length === 0" class="cmt-empty">
                    暂无评论，快来抢沙发吧 🛋️
                  </div>

                  <div v-for="comment in comments" :key="comment.id" class="cmtitem">
                    <div class="cmtmeta">
                      <div class="ava a22" :style="{ background: authorColor(comment.author?.nickname || '匿名') }">
                        {{ (comment.author?.nickname || '?')[0].toUpperCase() }}
                      </div>
                      <span style="font-size:12px;color:var(--tx);margin-left:5px;font-weight:500">{{ comment.author?.nickname || '匿名' }}</span>
                      <span style="font-size:10.5px;color:var(--tx3);margin-left:4px">{{ timeAgo(comment.createdAt) }}</span>
                    </div>
                    <div class="cmttxt">{{ comment.content }}</div>
                    <div class="cmtba">
                      <span class="cmtba-btn" :class="{ 'cmtba-liked': comment.isLiked }" @click="likeComment(comment)">👍 {{ comment.likes }}</span>
                      <span class="cmtba-btn" @click="openReply(comment)">回复</span>
                    </div>

                    <div v-if="replyTo?.id === comment.id" class="cmt-reply-input">
                      <textarea
                        class="cmti"
                        v-model="replyDraft"
                        :placeholder="`回复 @${comment.author?.nickname || '匿名'}...`"
                        rows="2"
                        @keydown.ctrl.enter="submitReply(comment)"
                      ></textarea>
                      <div class="cmtacts">
                        <button class="btn btn-g btn-xs" @click="replyTo = null">取消</button>
                        <button class="btn btn-p btn-xs" :disabled="replySubmitting || !replyDraft.trim()" @click="submitReply(comment)">
                          {{ replySubmitting ? '发布中...' : '回复' }}
                        </button>
                      </div>
                    </div>

                    <div v-if="comment.replies?.length" class="cmt-replies">
                      <div v-for="reply in comment.replies" :key="reply.id" class="cmtitem cmtitem-reply">
                        <div class="cmtmeta">
                          <div class="ava a20" :style="{ background: authorColor(reply.author?.nickname || '匿名') }">
                            {{ (reply.author?.nickname || '?')[0].toUpperCase() }}
                          </div>
                          <span style="font-size:11.5px;color:var(--tx);margin-left:5px;font-weight:500">{{ reply.author?.nickname || '匿名' }}</span>
                          <span style="font-size:10px;color:var(--tx3);margin-left:4px">{{ timeAgo(reply.createdAt) }}</span>
                        </div>
                        <div class="cmttxt" style="font-size:12px">{{ reply.content }}</div>
                        <div class="cmtba">
                          <span class="cmtba-btn" :class="{ 'cmtba-liked': reply.isLiked }" @click="likeComment(reply)">👍 {{ reply.likes }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 侧边信息 -->
              <aside class="idea-intro-sidebar">
                <div class="idea-info-card">
                  <div class="idea-info-title">信息</div>
                  <div class="idea-info-row">
                    <span class="idea-info-label">作者</span>
                    <span class="idea-info-value">
                      <span class="idea-info-ava" v-if="currentIdea.author">{{ authorInitial(currentIdea.author) }}</span>
                      {{ currentIdea.author?.nickname || currentIdea.author?.name || '匿名' }}
                    </span>
                  </div>
                  <div class="idea-info-row">
                    <span class="idea-info-label">SDK</span>
                    <span class="idea-info-value">{{ sdkIcons[currentIdea.sdk] || '⚙️' }} {{ currentIdea.sdk }}</span>
                  </div>
                  <div class="idea-info-row" v-if="currentIdea.hardware">
                    <span class="idea-info-label">硬件</span>
                    <span class="idea-info-value">⚡ {{ currentIdea.hardware }}</span>
                  </div>
                  <div class="idea-info-row" v-if="currentIdea.license">
                    <span class="idea-info-label">许可证</span>
                    <span class="idea-info-value">{{ currentIdea.license }}</span>
                  </div>
                  <div class="idea-info-row">
                    <span class="idea-info-label">分类</span>
                    <span class="idea-info-value">{{ currentIdea.category }}</span>
                  </div>
                  <div class="idea-info-row">
                    <span class="idea-info-label">更新于</span>
                    <span class="idea-info-value">{{ timeAgo(currentIdea.updatedAt) }}</span>
                  </div>
                </div>

                <div class="idea-info-card" v-if="currentIdea.tags.length">
                  <div class="idea-info-title">标签</div>
                  <div class="idea-info-tags">
                    <span v-for="tag in currentIdea.tags" :key="tag" class="itag">{{ tag }}</span>
                  </div>
                </div>

                <div class="idea-info-card">
                  <div class="idea-info-title">统计</div>
                  <div class="idea-stats-grid">
                    <div class="idea-stat-item">
                      <div class="idea-stat-num">{{ formatNumber(currentIdea.likes) }}</div>
                      <div class="idea-stat-label">点赞</div>
                    </div>
                    <div class="idea-stat-item">
                      <div class="idea-stat-num">{{ formatNumber(currentIdea.views) }}</div>
                      <div class="idea-stat-label">浏览</div>
                    </div>
                    <div class="idea-stat-item">
                      <div class="idea-stat-num">{{ formatNumber(currentIdea.rewardPoints || 0) }}</div>
                      <div class="idea-stat-label">投币</div>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>

          <!-- App Tab -->
          <div v-show="activeTab === 'app'" class="idea-app-area">
            <!-- 有可用的 embedUrl（外部链接模式或容器已分配 URL） -->
            <div v-if="currentIdea.embedUrl || currentIdea.externalUrl || currentIdea.containerUrl" class="idea-embed-wrap">
              <div class="idea-embed-toolbar">
                <span class="idea-embed-mode-badge" :class="currentIdea.appMode === 'CONTAINER' ? 'container' : 'external'">
                  {{ currentIdea.appMode === 'CONTAINER' ? '🐳 容器运行' : '🌐 外部链接' }}
                </span>
                <span v-if="currentIdea.appMode === 'CONTAINER' && currentIdea.containerStatus" class="idea-container-status" :class="currentIdea.containerStatus">
                  <span class="status-dot"></span>
                  {{ currentIdea.containerStatus === 'RUNNING' ? '运行中' : currentIdea.containerStatus === 'BUILDING' ? '构建中' : currentIdea.containerStatus === 'STOPPED' ? '已停止' : currentIdea.containerStatus }}
                </span>
                <button class="idea-embed-fullscreen" @click="openEmbedUrl" title="在新窗口打开">↗</button>
              </div>
              <iframe :src="(currentIdea.containerUrl || currentIdea.externalUrl || currentIdea.embedUrl) ?? undefined" class="idea-embed-iframe" frameborder="0" allow="accelerometer; camera; encrypted-media; gyroscope; microphone; clipboard-write" allowfullscreen></iframe>
            </div>
            <!-- 容器模式但尚未就绪 -->
            <div v-else-if="currentIdea.appMode === 'CONTAINER'" class="idea-embed-placeholder">
              <div class="embed-ph-icon">🐳</div>
              <div class="embed-ph-title">{{ currentIdea.name }}</div>
              <div class="embed-ph-desc">{{ currentIdea.tagline || currentIdea.description }}</div>
              <div class="embed-ph-status">
                <span class="idea-status-badge" :style="{ background: getStatusMeta(currentIdea.status || 'PENDING').bg, color: getStatusMeta(currentIdea.status || 'PENDING').color }">
                  <span class="status-dot" :style="{ background: getStatusMeta(currentIdea.status || 'PENDING').dot }"></span>
                  {{ getStatusMeta(currentIdea.status || 'PENDING').label }}
                </span>
              </div>
              <div class="embed-ph-hint" v-if="currentIdea.containerStatus === 'BUILDING'">\u{1F528} 应用正在构建中，请稍后刷新...</div>
              <div class="embed-ph-hint" v-else-if="currentIdea.containerStatus === 'ERROR'">\u{26A0}\u{FE0F} 构建失败，请联系作者检查日志</div>
              <div class="embed-ph-hint" v-else-if="currentIdea.containerStatus === 'STOPPED'">\u{23F8}\u{FE0F} 应用已停止，等待作者重新启动</div>
              <div class="embed-ph-hint" v-else>\u{1F680} 应用等待构建，作者发布后将自动部署</div>
              <div class="embed-ph-config" v-if="currentIdea.entryFile || currentIdea.runtimeVersion">
                <span v-if="currentIdea.entryFile">📄 {{ currentIdea.entryFile }}</span>
                <span v-if="currentIdea.runtimeVersion">⚙️ {{ currentIdea.runtimeVersion }}</span>
                <span v-if="currentIdea.containerPort">🔌 :{{ currentIdea.containerPort }}</span>
                <span v-if="currentIdea.containerMemory">💾 {{ currentIdea.containerMemory }}MB</span>
              </div>
            </div>
            <!-- 无任何配置 -->
            <div v-else class="idea-embed-placeholder">
              <div class="embed-ph-icon">{{ getIconForIdea(currentIdea) }}</div>
              <div class="embed-ph-title">{{ currentIdea.name }}</div>
              <div class="embed-ph-desc">{{ currentIdea.tagline || currentIdea.description }}</div>
              <div class="embed-ph-status">
                <span class="idea-status-badge" :style="{ background: getStatusMeta(currentIdea.status).bg, color: getStatusMeta(currentIdea.status).color }">
                  <span class="status-dot" :style="{ background: getStatusMeta(currentIdea.status).dot }"></span>
                  {{ getStatusMeta(currentIdea.status).label }}
                </span>
              </div>
              <div class="embed-ph-hint">应用暂未提供在线体验</div>
            </div>
          </div>

          <!-- 文件 Tab (GitHub 风格) -->
          <div v-show="activeTab === 'files'" class="idea-files-area">
            <!-- 文件浏览器头部 -->
            <div class="fb-header">
              <div class="fb-header-left">
                <span class="fb-branch">🔀 main</span>
                <span class="fb-name">{{ currentIdea.name }}</span>
                <span class="fb-size">{{ totalFileSize }}</span>
              </div>
              <div class="fb-header-right">
                <div class="mini-srch" style="width:140px">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
                  <input placeholder="Go to file" />
                </div>
                <template v-if="currentIdea.fileAccessMode === 'apply'">
                  <button class="btn btn-g btn-sm" @click="handleFileAccess()">📋 申请下载</button>
                </template>
                <template v-else-if="currentIdea.fileAccessMode === 'paid'">
                  <button class="btn btn-sm coin-btn" @click="handleFileAccess()">💰 付费下载 ¥{{ currentIdea.filePrice || 0 }}</button>
                </template>
              </div>
            </div>

            <!-- 最新提交信息行 -->
            <div class="fb-commit-row" v-if="ideaFiles.length">
              <div class="fb-commit-ava" v-if="currentIdea.author">
                <div class="ava a20" :style="{ background: authorColor(currentIdea.author.nickname || currentIdea.author.name) }">
                  {{ authorInitial(currentIdea.author) }}
                </div>
              </div>
              <span class="fb-commit-author">{{ currentIdea.author?.nickname || currentIdea.author?.name || '匿名' }}</span>
              <span class="fb-commit-msg">{{ ideaFiles[0]?.lastCommit || 'Update files' }}</span>
              <span class="fb-commit-time">{{ timeAgo(ideaFiles[0]?.updatedAt || currentIdea.updatedAt) }}</span>
            </div>

            <!-- 文件列表 -->
            <div class="fb-file-list">
              <div v-for="file in ideaFiles" :key="file.id" class="fb-file-row" @click="downloadFile(file)">
                <span class="fb-file-icon">{{ fileIcon(file.name) }}</span>
                <span class="fb-file-name">{{ file.name }}</span>
                <span class="fb-file-size">{{ formatFileSize(file.size) }}</span>
                <span class="fb-file-dl" title="下载">⬇</span>
                <span class="fb-file-commit">{{ file.lastCommit || '' }}</span>
                <span class="fb-file-time">{{ file.updatedAt ? timeAgo(file.updatedAt) : '' }}</span>
              </div>
            </div>

            <div v-if="!ideaFiles.length" class="idea-files-empty">
              <div style="font-size:36px; margin-bottom:12px">📁</div>
              <div style="font-size:14px; color:var(--tx2)">暂无文件</div>
              <div style="font-size:12px; color:var(--tx3); margin-top:6px">作者尚未上传任何文件</div>
            </div>
          </div>

          <!-- Community Tab -->
          <div v-show="activeTab === 'community'" class="idea-community-area">
            <div class="idea-community-placeholder">
              <div style="font-size:36px; margin-bottom:12px">💬</div>
              <div style="font-size:14px; color:var(--tx2)">社区讨论</div>
              <div style="font-size:12px; color:var(--tx3); margin-top:6px">暂无讨论，来发起第一个话题吧</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 投币弹窗 -->
      <CoinRewardModal
        :model-value="showCoinModal"
        :loading="rewarding"
        :target-title="currentIdea.name"
        :target-subtitle="`Idea · ${currentIdea.author?.nickname || currentIdea.author?.name || '匿名'}`"
        :target-icon="getIconForIdea(currentIdea)"
        :target-accent="getIconBg(currentIdea)"
        @update:model-value="showCoinModal = $event"
        @confirm="tipCoin"
      />
    </template>
  </div>
</template>

<style scoped>
/* ═══════════════ 列表页 ═══════════════ */
.idea-main{flex:1;display:flex;flex-direction:column;overflow:hidden}
.idea-hd{padding:14px 20px 0;border-bottom:.5px solid var(--bd);flex-shrink:0}
.idea-hd-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.idea-title-row{display:flex;align-items:center;gap:8px}
.idea-page-icon{font-size:22px}
.idea-page-title{font-size:18px;font-weight:700;color:var(--tx)}
.idea-page-count{font-size:11px;color:var(--tx3);background:var(--s2);padding:2px 8px;border-radius:10px}
.idea-hd-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.idea-sort{display:flex;gap:4px}
.sort-chip{padding:4px 10px;border-radius:6px;font-size:11px;color:var(--tx3);cursor:pointer;transition:all .15s;border:.5px solid transparent}
.sort-chip.on{background:var(--s2);color:var(--tx);border-color:var(--bd2)}
.sort-chip:hover:not(.on){color:var(--tx2)}
.idea-filter-row{display:flex;align-items:center;gap:12px;padding-bottom:10px;overflow-x:auto;flex-wrap:wrap}
.idea-cats{display:flex;gap:5px;flex-wrap:wrap;flex:1}
.icat{padding:4px 12px;border-radius:999px;background:var(--s2);border:.5px solid var(--bd2);font-size:11px;line-height:1.4;color:var(--tx2);cursor:pointer;transition:all .15s;white-space:nowrap}
.icat.on{background:var(--amber);color:#1a0e00;border-color:var(--amber);font-weight:500}
.icat:hover:not(.on){background:var(--s3);color:var(--tx)}
.idea-sdk-filter{display:flex;gap:4px;flex-shrink:0}
.sdk-chip{padding:3px 8px;border-radius:4px;font-size:10px;color:var(--tx3);cursor:pointer;transition:all .15s;border:.5px solid transparent}
.sdk-chip.on{background:var(--s3);color:var(--tx);border-color:var(--bd2)}
.sdk-chip:hover:not(.on){color:var(--tx2)}

.idea-body{flex:1;overflow-y:auto;padding:16px 20px}
.igrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.icrd{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;cursor:pointer;transition:all .2s;overflow:hidden;display:flex;flex-direction:column}
.icrd:hover{border-color:var(--bd2);transform:translateY(-2px);box-shadow:0 4px 20px rgba(0,0,0,.08)}
.icrd-cover{height:120px;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}
.icrd-icon-overlay{font-size:40px;filter:drop-shadow(0 2px 8px rgba(0,0,0,.2))}
.icrd-status{position:absolute;top:8px;right:8px;display:flex;align-items:center;gap:4px;padding:3px 8px;border-radius:6px;font-size:10px;font-weight:500;backdrop-filter:blur(4px)}
.status-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0}
.icrd-body{padding:12px 14px;display:flex;flex-direction:column;gap:6px;flex:1}
.icrd-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.icrd-name{font-size:14px;font-weight:600;color:var(--tx);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.icrd-sdk{font-size:10px;color:var(--tx3);white-space:nowrap;flex-shrink:0}
.icrd-tagline{font-size:11.5px;color:var(--tx2);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;flex:1}
.icrd-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
.icrd-author{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--tx3);min-width:0}
.icrd-ava{width:18px;height:18px;border-radius:50%;background:var(--ad);display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--al);font-weight:600;flex-shrink:0}
.icrd-stats{display:flex;gap:8px;font-size:10px;color:var(--tx3);flex-shrink:0}
.icrd-tags{display:flex;gap:4px;flex-wrap:wrap}
.itag{font-size:9px;padding:2px 6px;border-radius:4px;background:var(--s2);color:var(--tx3);border:.5px solid var(--bd)}

.idea-empty,.idea-loading{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;text-align:center}
.idea-spinner{width:24px;height:24px;border:2px solid var(--bd);border-top-color:var(--amber);border-radius:50%;animation:spin .8s linear infinite;margin-bottom:8px}
.idea-load-more{display:flex;justify-content:center;padding:18px 0 32px}
@keyframes spin{to{transform:rotate(360deg)}}

/* ═══════════════ 详情页 ═══════════════ */
.dp-wrap{display:flex;flex-direction:column;height:100%;overflow:hidden;background:var(--bg)}
.dp-header{flex-shrink:0;background:var(--nav-bg)}
.idea-dp-header{padding:10px 20px 0;transition:all .35s cubic-bezier(.4,0,.2,1);border-bottom:.5px solid var(--bd)}
.idea-header-full{transition:all .35s cubic-bezier(.4,0,.2,1);opacity:1;max-height:300px}
.idea-header-mini{display:none;align-items:center;gap:10px;padding:6px 0;opacity:0;transition:all .35s}
.idea-dp-header.collapsed .idea-header-full{opacity:0;max-height:0;pointer-events:none;overflow:hidden}
.idea-dp-header.collapsed .idea-header-mini{display:flex;opacity:1}
.idea-dp-header.collapsed{padding:6px 20px 0}

.idea-breadcrumb{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--tx3);margin-bottom:10px}
.bc-link{cursor:pointer;color:var(--al);transition:color .2s}
.bc-link:hover{color:var(--amber)}
.bc-sep{color:var(--tx3);opacity:.5}
.bc-author{color:var(--tx2)}
.bc-current{color:var(--tx);font-weight:500}

.idea-hero-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:10px;flex-wrap:wrap}
.idea-hero-left{display:flex;align-items:center;gap:14px;min-width:0;flex:1}
.idea-hero-icon{width:52px;height:52px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0}
.idea-hero-info{min-width:0;flex:1}
.idea-hero-name{font-size:20px;font-weight:700;color:var(--tx);line-height:1.2}
.idea-hero-tagline{font-size:12px;color:var(--tx2);margin-top:3px;line-height:1.5}
.idea-hero-right{display:flex;align-items:center;gap:8px;flex-shrink:0;flex-wrap:wrap}
.idea-status-badge,.idea-sdk-badge,.idea-hw-badge{display:flex;align-items:center;gap:4px;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:500}
.idea-sdk-badge{background:var(--s2);color:var(--tx2)}
.idea-hw-badge{background:var(--s2);color:var(--tx2)}

.idea-hero-actions{display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap}
.idea-hero-actions .btn{min-height:30px;padding:0 12px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;border-radius:6px;gap:4px}
.idea-hero-actions .btn-g.active{background:rgba(212,132,74,.12);border-color:rgba(212,132,74,.35);color:var(--al)}
.idea-mini-actions .btn-g.active{background:rgba(212,132,74,.12);border-color:rgba(212,132,74,.35);color:var(--al)}
.coin-btn{border-color:rgba(255,196,0,.25);color:#f8d36b}
.coin-btn-active{background:rgba(212,132,74,.14);border:.5px solid rgba(212,132,74,.34);color:var(--amber)}

.idea-mini-icon{width:28px;height:28px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}
.idea-mini-copy{min-width:0;flex:1}
.idea-mini-name{font-size:13px;font-weight:600;color:var(--tx)}
.idea-mini-sub{font-size:10px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.idea-mini-actions{display:flex;gap:6px;flex-shrink:0}
.idea-detail-topbar{display:flex;align-items:center;margin-bottom:8px}
.idea-back-btn{font-size:13px;color:var(--tx2);cursor:pointer;padding:6px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--bg);transition:all .2s;font-family:var(--fn);font-weight:500;display:inline-flex;align-items:center;gap:4px}
.idea-back-btn:hover{color:var(--tx);background:var(--s2);border-color:var(--tx3)}
.dp-back{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--tx3);cursor:pointer;padding:4px 8px;border-radius:6px;border:none;background:none;transition:all .2s;font-family:var(--fn)}
.dp-back:hover{color:var(--tx);background:var(--s2)}
.dp-back-mini{padding:2px 6px;font-size:10px}

.idea-tabs{display:flex;gap:0;border-top:.5px solid var(--bd);margin:0 -20px;padding:0 20px}
.idea-tab{padding:10px 16px;font-size:12px;font-weight:500;color:var(--tx3);cursor:pointer;border:none;background:none;border-bottom:2px solid transparent;transition:all .2s;font-family:var(--fn)}
.idea-tab.on{color:var(--tx);border-bottom-color:var(--amber)}
.idea-tab:hover:not(.on){color:var(--tx2)}

.idea-scroll{flex:1;overflow-y:auto;overflow-x:hidden}

/* App 区域 */
.idea-app-area{height:100%;display:flex;flex-direction:column}
.idea-embed-wrap{flex:1;display:flex;flex-direction:column;background:var(--s1)}
.idea-embed-toolbar{display:flex;align-items:center;gap:8px;padding:8px 14px;background:var(--s2);border-bottom:0.5px solid var(--bd);flex-shrink:0}
.idea-embed-mode-badge{font-size:11px;padding:3px 10px;border-radius:6px;font-weight:500}
.idea-embed-mode-badge.external{background:rgba(99,179,237,.12);color:#63b3ed}
.idea-embed-mode-badge.container{background:rgba(34,197,94,.12);color:#22c55e}
.idea-container-status{display:flex;align-items:center;gap:5px;font-size:11px;padding:3px 10px;border-radius:6px}
.idea-container-status .status-dot{width:6px;height:6px;border-radius:50%}
.idea-container-status.RUNNING{background:rgba(34,197,94,.1);color:#22c55e}
.idea-container-status.RUNNING .status-dot{background:#22c55e}
.idea-container-status.BUILDING{background:rgba(245,158,11,.1);color:#f59e0b}
.idea-container-status.BUILDING .status-dot{background:#f59e0b}
.idea-container-status.STOPPED{background:rgba(156,163,175,.1);color:#9ca3af}
.idea-container-status.STOPPED .status-dot{background:#9ca3af}
.idea-container-status.ERROR{background:rgba(239,68,68,.1);color:#ef4444}
.idea-container-status.ERROR .status-dot{background:#ef4444}
.idea-embed-fullscreen{margin-left:auto;width:28px;height:28px;border-radius:7px;border:0.5px solid var(--bd2);background:var(--s1);color:var(--tx2);cursor:pointer;font-size:14px;display:flex;align-items:center;justify-content:center;transition:all .12s}
.idea-embed-fullscreen:hover{border-color:var(--amber,#f59e0b);color:var(--amber,#f59e0b)}
.idea-embed-iframe{width:100%;height:100%;border:none;flex:1}
.idea-embed-placeholder{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px;text-align:center;background:var(--s1)}
.embed-ph-icon{font-size:56px;margin-bottom:16px;filter:drop-shadow(0 4px 12px rgba(0,0,0,.15))}
.embed-ph-title{font-size:20px;font-weight:600;color:var(--tx);margin-bottom:6px}
.embed-ph-desc{font-size:13px;color:var(--tx2);max-width:480px;line-height:1.6;margin-bottom:16px}
.embed-ph-status{margin-bottom:12px}
.embed-ph-hint{font-size:12px;color:var(--tx3)}
.embed-ph-config{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px;font-size:11.5px;color:var(--tx3)}

/* 介绍区域 */
.idea-intro-area{padding:20px}
.idea-intro-layout{display:flex;gap:24px;align-items:flex-start}
.idea-intro-main{flex:1;min-width:0}
.idea-intro-sidebar{width:300px;flex-shrink:0;position:sticky;top:12px}

.idea-section{margin-bottom:24px}
.idea-section-title{font-size:15px;font-weight:600;color:var(--tx);margin-bottom:12px;display:flex;align-items:center;gap:6px}
.idea-markdown{font-size:13px;color:var(--tx2);line-height:1.8}
.idea-markdown h3{font-size:13px;font-weight:600;color:var(--tx);margin:16px 0 8px}
.idea-markdown p{margin-bottom:10px}

/* rendered-intro: Markdown 渲染样式 */
.rendered-intro :deep(h1){font-size:18px;font-weight:700;color:var(--tx);margin:20px 0 10px}
.rendered-intro :deep(h2){font-size:15px;font-weight:600;color:var(--tx);margin:18px 0 8px}
.rendered-intro :deep(h3){font-size:13px;font-weight:600;color:var(--tx);margin:14px 0 6px}
.rendered-intro :deep(p){font-size:13px;color:var(--tx2);line-height:1.8;margin-bottom:10px}
.rendered-intro :deep(ul),.rendered-intro :deep(ol){padding-left:20px;margin-bottom:12px}
.rendered-intro :deep(li){font-size:13px;color:var(--tx2);line-height:1.7;margin-bottom:3px}
.rendered-intro :deep(code){background:var(--s3);padding:1px 5px;border-radius:4px;font-size:12px;font-family:monospace}
.rendered-intro :deep(pre){background:var(--s3);border-radius:8px;padding:12px;overflow-x:auto;margin-bottom:12px}
.rendered-intro :deep(blockquote){border-left:3px solid var(--amber,#f59e0b);padding-left:12px;color:var(--tx3);margin:10px 0;font-style:italic}
.rendered-intro :deep(a){color:var(--al);text-decoration:underline;text-underline-offset:2px}
.rendered-intro :deep(table){width:100%;border-collapse:collapse;margin-bottom:12px;font-size:12px}
.rendered-intro :deep(th),.rendered-intro :deep(td){padding:6px 10px;border:.5px solid var(--bd);text-align:left}
.rendered-intro :deep(th){background:var(--s2);font-weight:600;color:var(--tx)}
.rendered-intro :deep(td){color:var(--tx2)}
.rendered-intro :deep(hr){border:none;border-top:.5px solid var(--bd);margin:16px 0}
.idea-upload-btn{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}

.idea-feature-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.idea-feature-card{background:var(--s2);border-radius:10px;padding:14px;border:.5px solid var(--bd);transition:all .2s}
.idea-feature-card:hover{border-color:var(--bd2);background:var(--s3)}
.idea-feature-icon{font-size:24px;display:block;margin-bottom:8px}
.idea-feature-label{font-size:12px;font-weight:600;color:var(--tx);margin-bottom:4px}
.idea-feature-desc{font-size:11px;color:var(--tx3);line-height:1.5}

/* 侧边信息卡 */
.idea-info-card{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;padding:14px;margin-bottom:12px}
.idea-info-title{font-size:12px;font-weight:600;color:var(--tx);margin-bottom:10px;padding-bottom:8px;border-bottom:.5px solid var(--bd)}
.idea-info-row{display:flex;align-items:center;justify-content:space-between;padding:5px 0;font-size:11px}
.idea-info-label{color:var(--tx3)}
.idea-info-value{color:var(--tx2);display:flex;align-items:center;gap:4px}
.idea-info-ava{width:16px;height:16px;border-radius:50%;background:var(--ad);display:flex;align-items:center;justify-content:center;font-size:8px;color:var(--al);font-weight:600}
.idea-info-tags{display:flex;gap:4px;flex-wrap:wrap}
.idea-stats-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}
.idea-stat-item{padding:8px 0}
.idea-stat-num{font-size:16px;font-weight:700;color:var(--tx)}
.idea-stat-label{font-size:10px;color:var(--tx3);margin-top:2px}

/* ═══════════════ 评论区（与社区一致） ═══════════════ */
.cmt-sec{margin-top:32px;padding-top:24px;border-top:.5px solid var(--bd)}
.cmt-sec-title{font-size:13.5px;font-weight:500;color:var(--tx);margin-bottom:13px}
.cmtia{display:flex;gap:10px;margin-bottom:20px;align-items:flex-start}
.cmti{width:100%;min-height:72px;background:var(--s1);border:.5px solid var(--bd);border-radius:8px;padding:10px 12px;font-size:12.5px;color:var(--tx);resize:vertical;font-family:inherit;transition:border-color .15s;display:block}
.cmti:focus{outline:none;border-color:var(--amber)}
.cmtacts{display:flex;justify-content:space-between;align-items:center;margin-top:6px}
.cmtitem{padding:12px 0;border-bottom:.5px solid var(--bd)}
.cmtitem:last-child{border-bottom:none}
.cmtitem-reply{padding:8px 0 8px 12px;border-bottom:none;border-left:2px solid var(--bd);margin-left:8px}
.cmtmeta{display:flex;align-items:center;margin-bottom:5px}
.cmttxt{font-size:12.5px;color:var(--tx2);line-height:1.65;margin-bottom:6px}
.cmtba{display:flex;gap:12px;font-size:11px;color:var(--tx3)}
.cmtba-btn{font-size:11px;color:var(--tx3);cursor:pointer;transition:color .12s;user-select:none}
.cmtba-btn:hover{color:var(--tx2)}
.cmtba-liked{color:var(--al) !important}
.cmt-reply-input{margin:8px 0 4px 27px}
.cmt-replies{margin-top:8px}
.cmt-empty{text-align:center;padding:32px;color:var(--tx3);font-size:13px}
.ava{border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:600;color:#fff;flex-shrink:0}
.a20{width:20px;height:20px;font-size:9px}
.a22{width:22px;height:22px;font-size:10px}
.a28{width:28px;height:28px;font-size:12px}

/* ═══════════════ 文件浏览器（GitHub 风格） ═══════════════ */
.idea-files-area{padding:20px}
.fb-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:var(--s2);border:.5px solid var(--bd);border-radius:10px 10px 0 0;flex-wrap:wrap}
.fb-header-left{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.fb-branch{font-size:11px;color:var(--tx2);background:var(--s3);padding:3px 8px;border-radius:5px;border:.5px solid var(--bd2)}
.fb-name{font-size:13px;font-weight:600;color:var(--tx)}
.fb-size{font-size:11px;color:var(--tx3)}
.fb-header-right{display:flex;align-items:center;gap:8px}

.fb-commit-row{display:flex;align-items:center;gap:8px;padding:8px 14px;background:var(--s1);border-left:.5px solid var(--bd);border-right:.5px solid var(--bd);font-size:11px}
.fb-commit-ava{flex-shrink:0}
.fb-commit-author{color:var(--tx);font-weight:500;flex-shrink:0}
.fb-commit-msg{color:var(--tx2);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fb-commit-time{color:var(--tx3);flex-shrink:0}

.fb-file-list{border:.5px solid var(--bd);border-top:none;border-radius:0 0 10px 10px;overflow:hidden}
.fb-file-row{display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:.5px solid var(--bd);cursor:pointer;transition:background .12s}
.fb-file-row:last-child{border-bottom:none}
.fb-file-row:hover{background:var(--s2)}
.fb-file-icon{width:20px;text-align:center;font-size:14px;flex-shrink:0}
.fb-file-name{font-size:13px;color:var(--al);font-weight:400;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fb-file-name:hover{text-decoration:underline}
.fb-file-size{font-size:11px;color:var(--tx3);flex-shrink:0;min-width:60px;text-align:right}
.fb-file-dl{font-size:12px;color:var(--tx3);cursor:pointer;flex-shrink:0;opacity:.5;transition:opacity .15s}
.fb-file-row:hover .fb-file-dl{opacity:1}
.fb-file-commit{font-size:11px;color:var(--tx3);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
.fb-file-time{font-size:11px;color:var(--tx3);flex-shrink:0;min-width:70px;text-align:right}

.idea-files-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;text-align:center}

/* Community 区域 */
.idea-community-area{padding:40px 20px}
.idea-community-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;text-align:center}

/* 搜索框 */
.mini-srch{background:var(--s2);border:.5px solid var(--bd2);border-radius:6px;padding:5px 9px;display:flex;align-items:center;gap:6px;font-size:11px}
.mini-srch input{background:none;border:none;color:var(--tx);font-size:11px;font-family:var(--fn);outline:none;flex:1;min-width:0}
.mini-srch input::placeholder{color:var(--tx3)}

/* ═══════════════ 响应式 ═══════════════ */
@media (max-width: 1280px) {
  .igrid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .idea-intro-sidebar{width:260px}
}
@media (max-width: 1080px) {
  .idea-intro-layout{flex-direction:column}
  .idea-intro-sidebar{width:100%;position:static}
}
@media (max-width: 760px) {
  .igrid{grid-template-columns:1fr}
  .idea-hd-top{flex-direction:column;align-items:flex-start}
  .idea-hero-row{flex-direction:column}
  .idea-hero-right{flex-wrap:wrap}
  .idea-scroll{padding:0}
  .idea-intro-area{padding:14px}
  .idea-files-area{padding:14px}
  .idea-dp-header,.idea-dp-header.collapsed{padding-left:14px;padding-right:14px}
  .idea-tabs{margin:0 -14px;padding:0 14px}
  .idea-mini-actions{display:none}
  .idea-sdk-filter{display:none}
  .fb-file-commit,.fb-file-time{display:none}
  .fb-header{flex-direction:column;align-items:flex-start;gap:8px}
}
</style>
