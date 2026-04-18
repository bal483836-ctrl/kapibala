<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { DatasetApi, McpApi, ModelApi, ServiceApi, SkillApi } from '@/api/endpoints'
import type { Dataset, McpServer, Model, Service, SkillCard } from '@/types'

const route = useRoute()
const router = useRouter()

type PlazaDetailKind = 'models' | 'datasets' | 'skills' | 'mcp' | 'services'
type PlazaDetailData = Model | Dataset | SkillCard | McpServer | (Service & { orders?: Array<{ rating?: number | null; review?: string | null; createdAt: string; buyer?: { nickname?: string; avatar?: string | null } }> })

const loading = ref(false)
const activeTab = ref('overview')
const detail = ref<PlazaDetailData | null>(null)

const mockComments = [
  { user: 'kapibala_user', avatar: 'K', text: '内容信息已经比之前完整很多，入口也更清晰了。', time: '2小时前', likes: 12 },
  { user: 'builder_lab', avatar: 'B', text: '详情页布局终于和广场卡片联动起来了，信息密度更合理。', time: '1天前', likes: 7 },
]

const mockFiles = [
  { icon: '📄', name: 'README.md', size: '12 KB' },
  { icon: '📄', name: 'config.json', size: '2.1 KB' },
  { icon: '📄', name: 'weights.bin', size: '1.3 GB' },
]

const kind = computed(() => (route.params.kind as PlazaDetailKind) || 'models')
const id = computed(() => String(route.params.id || ''))

const kindLabel = computed(() => ({
  models: '模型',
  datasets: '数据集',
  skills: 'Skill',
  mcp: 'MCP Server',
  services: '服务市场'
}[kind.value]))

const typeTheme = computed(() => {
  if (kind.value === 'services') return 'service'
  if (kind.value === 'mcp') return 'mcp'
  if (kind.value === 'skills') return 'skill'
  if (kind.value === 'datasets') return 'dataset'
  return 'model'
})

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
  const [a, b] = seeds[hashSeed(input) % seeds.length]
  return `linear-gradient(135deg, ${a}, ${b})`
}

function iconForModel(model: Partial<Model>) {
  const text = `${model.displayName || ''} ${(model.tags || []).join(' ')}`.toLowerCase()
  if (text.includes('vision') || text.includes('vl') || text.includes('ocr')) return '👁️'
  if (text.includes('embed')) return '🧲'
  if (text.includes('code')) return '💻'
  if (text.includes('deepseek')) return '🧠'
  return '🤖'
}

function iconForService(service: Partial<Service>) {
  const text = `${service.title || ''} ${service.category || ''} ${(service.tags || []).join(' ')}`.toLowerCase()
  if (text.includes('deploy')) return '🚀'
  if (text.includes('rag')) return '🔗'
  if (text.includes('标注')) return '🏷️'
  if (text.includes('咨询') || text.includes('consult')) return '💼'
  if (text.includes('diffusion') || text.includes('绘图')) return '🎨'
  return '🛠️'
}

function heroIcon(item: PlazaDetailData | null) {
  if (!item) return '•'
  if (kind.value === 'models') return iconForModel(item as Model)
  if (kind.value === 'datasets') return '📦'
  if (kind.value === 'skills') return '🧩'
  if (kind.value === 'mcp') return '🔌'
  return iconForService(item as Service)
}

function titleOf(item: PlazaDetailData | null) {
  if (!item) return ''
  if ('displayName' in item && item.displayName) return item.displayName
  if ('title' in item) return item.title
  return item.name
}

function subtitleOf(item: PlazaDetailData | null) {
  if (!item) return ''
  if (kind.value === 'models') return (item as Model).description
  if (kind.value === 'datasets') return (item as Dataset).description
  if (kind.value === 'skills') return (item as SkillCard).description
  if (kind.value === 'mcp') return (item as McpServer).description
  return (item as Service).description
}

function authorName(item: PlazaDetailData | null) {
  if (!item || !item.author) return '官方作者'
  return (item.author as any).nickname || (item.author as any).name || '官方作者'
}

function authorAvatar(item: PlazaDetailData | null) {
  const name = authorName(item)
  return name.slice(0, 1).toUpperCase()
}

function baseTags(item: PlazaDetailData | null) {
  if (!item) return [] as string[]
  if (kind.value === 'services') {
    const svc = item as Service
    return [svc.category, ...(svc.tags || [])].filter(Boolean)
  }
  if (kind.value === 'models') {
    const model = item as Model
    return [model.modality || '', model.license || '', model.context ? `${model.context} ctx` : '', ...(model.tags || [])].filter(Boolean)
  }
  if (kind.value === 'datasets') {
    const dataset = item as Dataset
    return [dataset.format || '', dataset.license || '', ...(dataset.tags || [])].filter(Boolean)
  }
  if (kind.value === 'skills') {
    const skill = item as SkillCard
    return [skill.category, ...(skill.tags || [])].filter(Boolean)
  }
  const mcp = item as McpServer
  return [mcp.status, ...(mcp.tags || []), ...(mcp.capabilities || []).slice(0, 2)].filter(Boolean)
}

function primaryStatCards(item: PlazaDetailData | null) {
  if (!item) return [] as Array<{ label: string; value: string }>
  if (kind.value === 'models') {
    const model = item as Model
    return [
      { label: '下载', value: fmtCount(model.downloads) },
      { label: '点赞', value: fmtCount(model.likes) },
      { label: '参数量', value: model.parameters || '—' },
      { label: '上下文', value: model.context || '—' },
    ]
  }
  if (kind.value === 'datasets') {
    const dataset = item as Dataset
    return [
      { label: '下载', value: fmtCount(dataset.downloads) },
      { label: '数据量', value: dataset.rows ? dataset.rows.toLocaleString() : dataset.size || '—' },
      { label: '格式', value: dataset.format || '—' },
      { label: '许可', value: dataset.license || '—' },
    ]
  }
  if (kind.value === 'skills') {
    const skill = item as SkillCard
    return [
      { label: '下载', value: fmtCount(skill.downloads) },
      { label: '点赞', value: fmtCount(skill.likes) },
      { label: '分类', value: skill.category || '—' },
      { label: '创建时间', value: dateText(skill.createdAt) },
    ]
  }
  if (kind.value === 'mcp') {
    const mcp = item as McpServer
    return [
      { label: '状态', value: statusLabel(mcp.status) },
      { label: '能力数', value: String(mcp.capabilities?.length || 0) },
      { label: 'Slug', value: mcp.slug || '—' },
      { label: '创建时间', value: dateText(mcp.createdAt) },
    ]
  }
  const service = item as any
  return [
    { label: '价格', value: `¥${Number(service.price || 0).toLocaleString()}` },
    { label: '评分', value: `${Number(service.rating || 0).toFixed(1)} / 5` },
    { label: '订单', value: String(service.ordersCount || 0) },
    { label: '响应', value: service.responseTime || '24h' },
  ]
}

function sideInfo(item: PlazaDetailData | null) {
  if (!item) return [] as Array<{ label: string; value: string }>
  if (kind.value === 'models') {
    const model = item as Model
    return [
      { label: '作者', value: authorName(item) },
      { label: '模型名', value: model.name },
      { label: '参数量', value: model.parameters || '—' },
      { label: '上下文', value: model.context || '—' },
      { label: '许可', value: model.license || '—' },
      { label: '更新时间', value: dateText(model.createdAt) },
    ]
  }
  if (kind.value === 'datasets') {
    const dataset = item as Dataset
    return [
      { label: '作者', value: authorName(item) },
      { label: '行数', value: dataset.rows ? dataset.rows.toLocaleString() : '—' },
      { label: '体积', value: dataset.size || '—' },
      { label: '格式', value: dataset.format || '—' },
      { label: '许可', value: dataset.license || '—' },
      { label: '更新时间', value: dateText(dataset.updatedAt || dataset.createdAt) },
    ]
  }
  if (kind.value === 'skills') {
    const skill = item as SkillCard
    return [
      { label: '作者', value: authorName(item) },
      { label: '分类', value: skill.category || '—' },
      { label: '标签数', value: String(skill.tags?.length || 0) },
      { label: '创建时间', value: dateText(skill.createdAt) },
    ]
  }
  if (kind.value === 'mcp') {
    const mcp = item as McpServer
    return [
      { label: '作者', value: authorName(item) },
      { label: 'Slug', value: mcp.slug || '—' },
      { label: '状态', value: statusLabel(mcp.status) },
      { label: '官网', value: mcp.url || '未提供' },
      { label: '创建时间', value: dateText(mcp.createdAt) },
    ]
  }
  const service = item as any
  return [
    { label: '服务商', value: authorName(item) },
    { label: '分类', value: service.category || '—' },
    { label: '价格', value: `¥${Number(service.price || 0).toLocaleString()}` },
    { label: '评分', value: `${Number(service.rating || 0).toFixed(1)}` },
    { label: '评价数', value: String(service.reviewsCount || 0) },
    { label: '响应时间', value: service.responseTime || '24h' },
  ]
}

function serviceReviews(item: PlazaDetailData | null) {
  if (!item || kind.value !== 'services') return [] as Array<{ name: string; avatar: string; rating: number; text: string; time: string }>
  const service = item as Service & { orders?: Array<any> }
  if (service.orders?.length) {
    return service.orders
      .filter((order) => order.review)
      .map((order) => ({
        name: order.buyer?.nickname || '匿名用户',
        avatar: (order.buyer?.nickname || '匿').slice(0, 1).toUpperCase(),
        rating: Number(order.rating || 5),
        text: order.review || '',
        time: dateText(order.createdAt),
      }))
  }
  return [
    { name: 'ml_eng', avatar: 'M', rating: 5, text: '交付很完整，沟通效率高，整体质量稳定。', time: '2天前' },
    { name: 'startup_cto', avatar: 'S', rating: 5, text: '需求梳理很到位，方案能直接用于落地。', time: '5天前' },
  ]
}

function overviewBlocks(item: PlazaDetailData | null) {
  if (!item) return [] as Array<{ title: string; body: string; code?: string }>
  if (kind.value === 'models') {
    const model = item as Model
    return [
      { title: '模型简介', body: model.description },
      { title: '核心信息', body: `该模型主要面向 ${model.modality || '通用'} 场景，参数量为 ${model.parameters || '未知'}，上下文长度 ${model.context || '未提供'}，许可协议为 ${model.license || '未提供'}。` },
      { title: '快速接入', body: '如果你需要将该模型接入应用，可以优先查看仓库地址与接口调用方式。', code: model.repoUrl || '暂未提供仓库地址' },
    ]
  }
  if (kind.value === 'datasets') {
    const dataset = item as any
    return [
      { title: '数据集简介', body: dataset.description },
      { title: '数据规格', body: `数据集体积 ${dataset.size || '未提供'}，格式 ${dataset.format || '未提供'}，记录数 ${dataset.rows ? dataset.rows.toLocaleString() : '未提供'}。` },
      { title: '下载与使用', body: '可在后续补齐下载地址、引用格式和样例字段结构后直接用于训练或评测。', code: dataset.url || '暂未提供下载地址' },
    ]
  }
  if (kind.value === 'skills') {
    const skill = item as SkillCard
    return [
      { title: 'Skill 简介', body: skill.description },
      { title: '适用场景', body: `该 Skill 归类于 ${skill.category || '通用'}，适合处理 ${skill.tags?.join('、') || '多种'} 场景。` },
      { title: 'Prompt / 用法', body: '以下内容可直接作为该 Skill 的核心提示词或说明文档。', code: skill.prompt || '暂未提供 Prompt 内容' },
    ]
  }
  if (kind.value === 'mcp') {
    const mcp = item as McpServer
    return [
      { title: 'MCP 简介', body: mcp.description },
      { title: '能力列表', body: `当前暴露能力包括：${mcp.capabilities?.join('、') || '暂无'}。` },
      { title: '安装 / 地址', body: '可以通过 slug 或服务地址进行接入。', code: mcp.url || `npx ${mcp.slug}` },
    ]
  }
  const service = item as any
  return [
    { title: '服务内容', body: service.description },
    { title: '交付范围', body: `该服务属于 ${service.category || '其他'} 类别，通常响应时间为 ${service.responseTime || '24h'}，目前累计完成 ${service.ordersCount || 0} 单。` },
    { title: '购买说明', body: '下单后可进入订单流转，后续可结合余额、支付、评价与售后能力实现真实闭环。', code: `价格：¥${Number(service.price || 0).toLocaleString()}` },
  ]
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
  return date.toLocaleDateString('zh-CN')
}

function fmtCount(value?: number) {
  if (!value) return '0'
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(value)
}

async function loadDetail() {
  if (!id.value) return
  loading.value = true
  activeTab.value = 'overview'
  try {
    if (kind.value === 'models') detail.value = await ModelApi.detail(id.value)
    else if (kind.value === 'datasets') detail.value = await DatasetApi.detail(id.value)
    else if (kind.value === 'skills') detail.value = await SkillApi.detail(id.value)
    else if (kind.value === 'mcp') detail.value = await McpApi.detail(id.value)
    else if (kind.value === 'services') detail.value = await ServiceApi.detail(id.value) as any
    else detail.value = null
  } finally {
    loading.value = false
  }
}

function backToPlaza() {
  router.push({ name: 'plaza', query: { tab: kind.value } })
}

function openExternal(url?: string) {
  if (!url) return
  window.open(url, '_blank', 'noopener,noreferrer')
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
            <div class="dp-icon" :style="{ background: (kind === 'services' ? ((detail as any).cover || gradientFor(titleOf(detail))) : gradientFor(titleOf(detail))) }">{{ heroIcon(detail) }}</div>
            <div class="dp-title-info">
              <div class="dp-name">{{ titleOf(detail) }}</div>
              <div class="dp-tags">
                <span v-for="tag in baseTags(detail).slice(0, 6)" :key="tag" class="tag">{{ tag }}</span>
              </div>
              <div class="dp-meta-line">
                <span>👤 {{ authorName(detail) }}</span>
                <span>·</span>
                <span>{{ kindLabel }}</span>
                <span>·</span>
                <span>📅 {{ dateText((detail as any).updatedAt || (detail as any).createdAt) }}</span>
              </div>
            </div>
          </div>
          <div class="dp-actions">
            <template v-if="kind === 'services'">
              <button class="svc-top-btn svc-top-btn-secondary">💬 咨询卖家</button>
              <button class="svc-top-btn svc-top-btn-primary">立即购买 <span class="svc-top-price">¥{{ Number((detail as any).price || 0).toLocaleString() }}</span></button>
            </template>
            <template v-else>
              <span class="dp-counter">⬇ {{ fmtCount((detail as any).downloads || (detail as any).ordersCount || 0) }}</span>
              <button class="btn btn-g btn-sm">♡ {{ fmtCount((detail as any).likes || (detail as any).reviewsCount || 0) }}</button>
              <button v-if="(detail as any).repoUrl || (detail as any).url" class="btn btn-p btn-sm" @click="openExternal((detail as any).repoUrl || (detail as any).url)">打开链接</button>
            </template>
          </div>
        </div>
      </div>

      <div class="dp-tabs">
        <button class="dp-tab" :class="{ on: activeTab === 'overview' }" @click="activeTab = 'overview'">概览</button>
        <button class="dp-tab" :class="{ on: activeTab === 'files' }" @click="activeTab = 'files'">资源信息</button>
        <button class="dp-tab" :class="{ on: activeTab === 'community' }" @click="activeTab = 'community'">讨论 / 评价</button>
      </div>

      <div class="dp-body" :class="{ 'svc-body': kind === 'services' }">
        <template v-if="activeTab === 'overview'">
          <div class="dp-main">
            <div class="dp-stats-grid">
              <div v-for="stat in primaryStatCards(detail)" :key="stat.label" class="dp-stat-card">
                <div class="dp-stat-num">{{ stat.value }}</div>
                <div class="dp-stat-label">{{ stat.label }}</div>
              </div>
            </div>

            <section v-for="block in overviewBlocks(detail)" :key="block.title" class="tl-section">
              <div class="tl-section-title">{{ block.title }}</div>
              <div class="dp-copy">{{ block.body }}</div>
              <pre v-if="block.code" class="dp-code"><code>{{ block.code }}</code></pre>
            </section>
          </div>
          <aside class="dp-sidebar">
            <div class="dp-card">
              <div class="dp-card-title"><span class="icon">ℹ️</span>基本信息</div>
              <div v-for="row in sideInfo(detail)" :key="row.label" class="dp-stat-row">
                <span class="label">{{ row.label }}</span>
                <span class="value">{{ row.value }}</span>
              </div>
            </div>
            <div class="dp-card">
              <div class="dp-card-title"><span class="icon">🏷️</span>标签</div>
              <div class="tag-flow">
                <span v-for="tag in baseTags(detail)" :key="tag" class="tag">{{ tag }}</span>
              </div>
            </div>
            <div class="dp-card">
              <div class="dp-card-title"><span class="icon">👤</span>作者</div>
              <div class="seller-line">
                <div class="ava-circle" :style="{ background: gradientFor(authorName(detail)) }">{{ authorAvatar(detail) }}</div>
                <div>
                  <div class="seller-name">{{ authorName(detail) }}</div>
                  <div class="seller-desc">与广场卡片信息保持同源展示</div>
                </div>
              </div>
            </div>
          </aside>
        </template>

        <template v-else-if="activeTab === 'files'">
          <div class="dp-main dp-main-full">
            <div class="dp-card wide-card">
              <div class="dp-card-title"><span class="icon">📁</span>资源与接入信息</div>
              <div v-if="kind === 'mcp'" class="install-box">npx {{ (detail as any).slug }}</div>
              <div v-else-if="kind === 'models'" class="install-box">{{ (detail as any).repoUrl || '仓库地址待补充' }}</div>
              <div v-else-if="kind === 'datasets'" class="install-box">{{ (detail as any).url || '下载地址待补充' }}</div>
              <div v-else-if="kind === 'skills'" class="install-box">{{ (detail as any).prompt || 'Skill Prompt 待补充' }}</div>
              <div v-else class="install-box">下单后进入订单流与交付流程</div>
              <div class="file-list">
                <div v-for="file in mockFiles" :key="file.name" class="dp-file-row">
                  <span class="f-icon">{{ file.icon }}</span>
                  <span class="f-name">{{ file.name }}</span>
                  <span class="f-size">{{ file.size }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="dp-main dp-main-full">
            <div class="rv-section">
              <div class="rv-header">
                <div class="rv-title">{{ kind === 'services' ? '用户评价' : '社区讨论' }}</div>
              </div>
              <div v-if="kind === 'services'">
                <div v-for="review in serviceReviews(detail)" :key="review.name + review.time" class="rv-item">
                  <div class="rv-ava"><div class="ava a28" :style="{ background: gradientFor(review.name) }">{{ review.avatar }}</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header"><span class="rv-item-name">{{ review.name }}</span><span class="rv-item-stars">{{ '⭐'.repeat(review.rating) }}</span><span class="rv-item-time">{{ review.time }}</span></div>
                    <div class="rv-item-text">{{ review.text }}</div>
                  </div>
                </div>
              </div>
              <div v-else>
                <div v-for="comment in mockComments" :key="comment.user + comment.time" class="rv-item">
                  <div class="rv-ava"><div class="ava a28" :style="{ background: gradientFor(comment.user) }">{{ comment.avatar }}</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header"><span class="rv-item-name">{{ comment.user }}</span><span class="rv-item-time">{{ comment.time }}</span></div>
                    <div class="rv-item-text">{{ comment.text }}</div>
                    <div class="rv-item-actions"><span>👍 {{ comment.likes }}</span><span>💬 回复</span></div>
                  </div>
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
.plaza-detail-page{height:100%;display:flex;flex-direction:column;overflow:hidden}
.pd-loading{padding:48px 20px;color:var(--tx3);text-align:center}
.dp-wrap{display:flex;flex-direction:column;height:100%;overflow:hidden;background:var(--bg)}
.dp-header{padding:16px 20px 14px;border-bottom:.5px solid var(--bd);background:rgba(11,11,11,.96);flex-shrink:0}
.dp-back{background:none;border:.5px solid var(--bd);border-radius:6px;color:var(--tx2);font-size:11px;padding:4px 10px;cursor:pointer;margin-bottom:10px;font-family:var(--fn);transition:all .15s}
.dp-back:hover{background:var(--s2);color:var(--tx)}
.dp-title-row{display:flex;align-items:flex-start;gap:18px;justify-content:space-between}
.dp-title-main{display:flex;align-items:flex-start;gap:16px;min-width:0;flex:1}
.dp-icon{width:58px;height:58px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:28px;box-shadow:inset 0 1px 0 rgba(255,255,255,.05);flex-shrink:0}
.dp-title-info{min-width:0;flex:1}
.dp-name{font-size:24px;font-weight:700;color:var(--tx);line-height:1.2}
.dp-tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.dp-meta-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--tx3);font-size:11px;margin-top:8px}
.dp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.dp-counter{font-size:11px;color:var(--tx3)}
.dp-tabs{display:flex;gap:8px;padding:0 20px;border-bottom:.5px solid var(--bd);background:var(--bg2);flex-shrink:0}
.dp-tab{background:none;border:none;color:var(--tx2);font-size:12px;padding:11px 0 10px;cursor:pointer;position:relative}
.dp-tab.on{color:var(--tx);font-weight:600}
.dp-tab.on::after{content:'';position:absolute;left:0;right:0;bottom:-.5px;height:2px;background:var(--amber);border-radius:999px}
.dp-body{display:flex;gap:24px;padding:20px;overflow:auto;min-height:0}
.dp-main{flex:1;min-width:0}
.dp-main-full{width:100%}
.dp-sidebar{width:320px;flex-shrink:0;display:flex;flex-direction:column;gap:14px}
.dp-stats-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:18px}
.dp-stat-card,.dp-card{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;padding:14px}
.dp-stat-num{font-size:20px;font-weight:700;color:var(--tx)}
.dp-stat-label{font-size:11px;color:var(--tx3);margin-top:4px}
.dp-card-title{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--tx);margin-bottom:10px}
.dp-stat-row{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-top:.5px solid rgba(255,255,255,.04)}
.dp-stat-row:first-of-type{border-top:none;padding-top:0}
.dp-stat-row .label{font-size:11px;color:var(--tx3)}
.dp-stat-row .value{font-size:11.5px;color:var(--tx2);text-align:right;word-break:break-word}
.tl-section{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;padding:16px;margin-bottom:14px}
.tl-section-title{font-size:13px;font-weight:700;color:var(--tx);margin-bottom:10px}
.dp-copy{font-size:12px;line-height:1.85;color:var(--tx2);white-space:pre-wrap}
.dp-code{margin-top:10px;background:var(--bg);border:.5px solid var(--bd2);border-radius:10px;padding:12px;color:var(--tx2);font-size:11px;line-height:1.7;white-space:pre-wrap;overflow:auto}
.tag-flow{display:flex;gap:6px;flex-wrap:wrap}
.seller-line{display:flex;align-items:center;gap:10px}
.ava-circle{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;color:#fff;font-weight:700}
.seller-name{font-size:12px;font-weight:600;color:var(--tx)}
.seller-desc{font-size:10px;color:var(--tx3);margin-top:3px}
.install-box{font-family:monospace;font-size:11px;background:var(--bg);border:.5px solid var(--bd2);border-radius:8px;padding:10px 12px;color:var(--teal);margin-bottom:12px;white-space:pre-wrap;word-break:break-all}
.file-list{display:flex;flex-direction:column;gap:8px}
.dp-file-row{display:flex;align-items:center;gap:10px;background:var(--bg2);border:.5px solid var(--bd);border-radius:8px;padding:10px 12px}
.f-icon{width:20px;text-align:center}
.f-name{flex:1;font-size:12px;color:var(--tx)}
.f-size{font-size:11px;color:var(--tx3)}
.rv-section{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;padding:16px}
.rv-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.rv-title{font-size:13px;font-weight:700;color:var(--tx)}
.rv-item{display:flex;gap:10px;padding:12px 0;border-top:.5px solid rgba(255,255,255,.04)}
.rv-item:first-of-type{border-top:none;padding-top:0}
.rv-item-body{flex:1;min-width:0}
.rv-item-header{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:11px;color:var(--tx3)}
.rv-item-name{font-size:12px;font-weight:600;color:var(--tx)}
.rv-item-stars{color:var(--amber)}
.rv-item-text{font-size:12px;color:var(--tx2);line-height:1.7;margin-top:6px}
.rv-item-actions{display:flex;gap:12px;font-size:10px;color:var(--tx3);margin-top:7px}
.svc-top-btn{border:none;border-radius:9px;padding:10px 14px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:8px}
.svc-top-btn-secondary{background:var(--s1);color:var(--tx);border:.5px solid var(--bd)}
.svc-top-btn-primary{background:linear-gradient(135deg,#f5b85d,#d98836);color:#25180a}
.svc-top-price{font-size:13px}
.wide-card{width:100%}
@media (max-width: 1100px){
  .dp-body{flex-direction:column}
  .dp-sidebar{width:100%}
  .dp-stats-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dp-title-row{flex-direction:column}
  .dp-actions{justify-content:flex-start}
}
</style>
