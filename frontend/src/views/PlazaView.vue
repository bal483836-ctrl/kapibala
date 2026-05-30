<!-- 中文：广场视图。聚合社区帖子、模型、数据集等内容的列表与分类筛选。 -->
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { DatasetApi, McpApi, ModelApi, ServiceApi, SkillApi } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const route = useRoute()
const router = useRouter()

type PlazaTab = 'models' | 'datasets' | 'skills' | 'mcp' | 'services'

const tab = ref<PlazaTab>((route.query.tab as PlazaTab) || 'models')
const keyword = ref<string>((route.query.q as string) || '')
const modelBrand = ref('all')
const modelSize = ref('all')
const modelTask = ref('all')
const modelSort = ref<'trending' | 'newest' | 'downloads'>('trending')
const serviceCategory = ref('all')

const models = ref<any[]>([])
const datasets = ref<any[]>([])
const skills = ref<any[]>([])
const mcps = ref<any[]>([])
const services = ref<any[]>([])
const loading = ref(false)

const modelBrands = [
  { key: 'all', label: '全部' },
  { key: 'meta', label: '🦙 Meta / LLaMA' },
  { key: 'qwen', label: '🌐 Qwen / 阿里' },
  { key: 'deepseek', label: '🧠 DeepSeek' },
  { key: 'mistral', label: '🌀 Mistral' },
  { key: 'google', label: '🔬 Google' },
]
const modelSizes = ['< 1B', '6B', '12B', '32B', '72B+']
const modelTasks = ['Text Gen', 'Code', 'Vision', 'Audio', 'Multimodal']
const serviceCategories = [
  { key: 'all', label: '全部' },
  { key: 'deploy', label: '模型部署' },
  { key: 'dev', label: 'AI 开发' },
  { key: 'annotation', label: '数据标注' },
  { key: 'consulting', label: '培训咨询' },
  { key: 'review', label: '代码审查' },
  { key: 'other', label: '其他' },
]

const fallbackModels = [
  { id: 'm1', name: 'google-gemma-4-e2b', displayName: 'google/gemma-4-E2B', description: 'Any-to-Any 多模态模型', tags: ['Any-to-Any', '5B'], downloads: 19900, likes: 120, parameters: '5B', license: 'Apache-2.0', author: { nickname: 'Google' }, createdAt: '2026-04-01' },
  { id: 'm2', name: 'meta-llama-3.1-70b-instruct', displayName: 'meta/LLaMA-3.1-70B-Instruct', description: 'Meta 旗舰指令微调模型', tags: ['Text Gen', '70B'], downloads: 42300, likes: 998, parameters: '70B', license: 'LLaMA', author: { nickname: 'Meta' }, createdAt: '2026-04-03' },
  { id: 'm3', name: 'qwen-qwen2.5-72b-instruct', displayName: 'Qwen/Qwen2.5-72B-Instruct', description: '阿里通义千问旗舰模型', tags: ['Text Gen', '72B'], downloads: 19700, likes: 456, parameters: '72B', license: 'Apache-2.0', author: { nickname: 'Qwen' }, createdAt: '2026-04-07' },
  { id: 'm4', name: 'deepseek-ai-deepseek-v3', displayName: 'deepseek-ai/DeepSeek-V3', description: '顶级开源 MoE 推理模型', tags: ['Text Gen', 'MoE'], downloads: 31200, likes: 1200, parameters: 'MoE', license: 'MIT', author: { nickname: 'DeepSeek' }, createdAt: '2026-04-09' },
]
const fallbackDatasets = [
  { id: 'd1', name: 'Chinese-NLP-SFT-500K', description: '中文 SFT 指令微调数据集，500K 条高质量对话', tags: ['Text Gen', 'SFT', '中文'], downloads: 12400, size: '500K rows', format: 'JSONL', license: 'CC-BY-4.0', author: { nickname: 'NLP Lab' }, updatedAt: '2026-04-01' },
  { id: 'd2', name: 'RLHF-Preference-200K', description: '人类偏好对齐训练数据，200K 对比对', tags: ['对齐训练', 'RLHF'], downloads: 8100, size: '200K pairs', format: 'Parquet', license: 'MIT', author: { nickname: 'Align Lab' }, updatedAt: '2026-04-02' },
]
const fallbackSkills = [
  { id: 's1', name: 'langchain-rag-builder', description: '一键搭建 RAG 流水线，含多路召回和重排序', tags: ['RAG', 'LangChain'], downloads: 4200, likes: 3100, category: 'RAG', author: { nickname: 'LangChain' }, createdAt: '2026-04-01' },
  { id: 's2', name: 'auto-agent-framework', description: '多工具 Agent 框架，规划-反思循环', tags: ['Agent', 'ReAct'], downloads: 3800, likes: 2900, category: 'Agent', author: { nickname: 'Agent Lab' }, createdAt: '2026-03-28' },
]
const fallbackMcps = [
  { id: 'mc1', name: 'FileSystem MCP', description: '安全的本地文件系统访问', slug: '@mcp/server-filesystem', capabilities: ['read', 'write', 'list'], tags: ['文件系统', '本地'], status: 'online', author: { nickname: 'MCP Team' }, createdAt: '2026-04-01' },
  { id: 'mc2', name: 'Browser Use MCP', description: '浏览器自动化 MCP 服务，支持 Playwright', slug: '@mcp/browser-use', capabilities: ['navigate', 'click', 'screenshot'], tags: ['浏览器', '自动化'], status: 'beta', author: { nickname: 'Browser Lab' }, createdAt: '2026-04-04' },
]
const fallbackServices = [
  { id: 'sv1', title: 'AI 模型部署全流程咨询', description: '帮助团队完成模型推理服务上线、稳定性评估与监控设计。', price: 299, rating: 5.0, reviewsCount: 28, cover: '', category: 'deploy', tags: ['部署', 'LLM'], ordersCount: 28, responseTime: '1h内', author: { nickname: 'deeplearner_zh' }, createdAt: '2026-04-01' },
  { id: 'sv2', title: 'RAG 系统定制开发', description: '从知识库整理到检索增强问答完整落地。', price: 1999, rating: 4.9, reviewsCount: 15, cover: '', category: 'dev', tags: ['RAG', 'AI'], ordersCount: 15, responseTime: '24h内', author: { nickname: 'rag_studio' }, createdAt: '2026-04-05' },
]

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
function authorName(author: any) {
  return author?.nickname || author?.name || author?.username || '官方'
}
function fmtNum(n?: number) {
  const value = Number(n || 0)
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value)
}
function formatPrice(value?: number) {
  return `¥${Number(value || 0).toLocaleString('zh-CN')}`
}
function modelIcon(model: any) {
  const text = `${model.displayName || ''} ${(model.tags || []).join(' ')}`.toLowerCase()
  if (text.includes('vision') || text.includes('ocr') || text.includes('vl')) return '👁️'
  if (text.includes('embed')) return '🧲'
  if (text.includes('code')) return '💻'
  if (text.includes('deepseek')) return '🧠'
  return '🤖'
}
function serviceIcon(service: any) {
  const text = `${service.title || ''} ${service.category || ''} ${(service.tags || []).join(' ')}`.toLowerCase()
  if (text.includes('deploy')) return '🚀'
  if (text.includes('rag')) return '🔗'
  if (text.includes('annotation') || text.includes('标注')) return '🏷️'
  if (text.includes('consult') || text.includes('咨询')) return '💼'
  if (text.includes('review') || text.includes('代码')) return '🔍'
  return '🛠️'
}
function serviceCover(service: any) {
  return service.cover || gradientFor(service.title || 'service')
}
function openPlazaDetail(kind: PlazaTab, id: string) {
  router.push({ name: 'plaza-detail', params: { kind, id } })
}
function normalizeService(service: any) {
  return {
    ...service,
    icon: serviceIcon(service),
    coverStyle: serviceCover(service),
    priceLabel: formatPrice(service.price),
  }
}

const sortedModels = computed(() => {
  const items = [...models.value]
  if (modelSort.value === 'downloads') return items.sort((a, b) => (Number(b.downloads || 0) - Number(a.downloads || 0)))
  if (modelSort.value === 'newest') return items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
  return items.sort((a, b) => ((Number(b.likes || 0) + Number(b.downloads || 0)) - (Number(a.likes || 0) + Number(a.downloads || 0))))
})

async function load() {
  loading.value = true
  try {
    if (tab.value === 'models') {
      try { models.value = (await ModelApi.list({ q: keyword.value })).items || [] } catch { models.value = fallbackModels }
    } else if (tab.value === 'datasets') {
      try { datasets.value = (await DatasetApi.list({ q: keyword.value })).items || [] } catch { datasets.value = fallbackDatasets }
    } else if (tab.value === 'skills') {
      try { skills.value = (await SkillApi.list({ q: keyword.value })).items || [] } catch { skills.value = fallbackSkills }
    } else if (tab.value === 'mcp') {
      try { mcps.value = (await McpApi.list({ q: keyword.value })).items || [] } catch { mcps.value = fallbackMcps }
    } else if (tab.value === 'services') {
      try {
        const res = await ServiceApi.list({ kw: keyword.value, category: serviceCategory.value, sort: 'popular' })
        services.value = (res.items || []).map(normalizeService)
      } catch {
        services.value = fallbackServices.map(normalizeService)
      }
    }
  } finally {
    loading.value = false
  }
}

function filteredModels() {
  return sortedModels.value.filter((m) => {
    const q = keyword.value.trim().toLowerCase()
    if (q && !`${m.displayName || ''} ${m.description || ''} ${(m.tags || []).join(' ')}`.toLowerCase().includes(q)) return false
    if (modelBrand.value !== 'all' && !`${m.displayName || ''} ${m.name || ''}`.toLowerCase().includes(modelBrand.value)) return false
    if (modelSize.value !== 'all' && !`${m.parameters || ''}`.includes(modelSize.value.replace('+', ''))) return false
    if (modelTask.value !== 'all' && !`${(m.tags || []).join(' ')}`.toLowerCase().includes(modelTask.value.toLowerCase().split(' ')[0])) return false
    return true
  })
}
function filteredServices() {
  if (serviceCategory.value === 'all') return services.value
  return services.value.filter((s) => s.category === serviceCategory.value)
}

watch(tab, () => {
  router.replace({ name: 'plaza', query: { tab: tab.value, q: keyword.value || undefined } })
  load()
})
watch(serviceCategory, () => {
  if (tab.value === 'services') load()
})

function handleContentSync(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; contentType?: string }>).detail
  if (detail?.type === 'content.reviewed') {
    // 资源审核状态变化时自动刷新当前页面
    void load()
  }
}

onMounted(() => {
  window.addEventListener('kpbl:content-sync', handleContentSync)
  models.value = fallbackModels
  datasets.value = fallbackDatasets
  skills.value = fallbackSkills
  mcps.value = fallbackMcps
  services.value = fallbackServices.map(normalizeService)
  load()
})

onBeforeUnmount(() => {
  window.removeEventListener('kpbl:content-sync', handleContentSync)
})
</script>

<template>
  <div id="page-plaza" class="page on plaza-page">
    <div class="pl-top">
      <div class="pltabs">
        <div class="pltab" :class="{ on: tab === 'models' }" @click="tab = 'models'">模型</div>
        <div class="pltab" :class="{ on: tab === 'datasets' }" @click="tab = 'datasets'">数据集</div>
        <div class="pltab" :class="{ on: tab === 'skills' }" @click="tab = 'skills'">Skill</div>
        <div class="pltab" :class="{ on: tab === 'mcp' }" @click="tab = 'mcp'">MCP</div>
        <div class="pltab" :class="{ on: tab === 'services' }" @click="tab = 'services'">服务市场</div>
      </div>
      <div class="mini-srch" style="margin-right:16px; width:200px">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input v-model="keyword" placeholder="搜索广场..." @keydown.enter="load()" />
      </div>
    </div>

    <div v-show="tab === 'models'" class="pl-panel models-panel">
      <div class="pl-sidebar">
        <div class="sec-lbl">品牌</div>
        <div v-for="b in modelBrands" :key="b.key" class="pso block-filter" :class="{ on: modelBrand === b.key }" @click="modelBrand = b.key">{{ b.label }}</div>
        <div class="sec-lbl" style="margin-top:14px">参数量</div>
        <div class="tag-wrap">
          <span v-for="s in modelSizes" :key="s" class="tag filter-tag" :class="{ 't-am': modelSize === s }" @click="modelSize = modelSize === s ? 'all' : s">{{ s }}</span>
        </div>
        <div class="sec-lbl" style="margin-top:14px">任务类型</div>
        <div class="tag-wrap">
          <span v-for="t in modelTasks" :key="t" class="tag filter-tag" :class="{ 't-am': modelTask === t }" @click="modelTask = modelTask === t ? 'all' : t">{{ t }}</span>
        </div>
      </div>
      <div class="pl-scroll">
        <div class="pl-summary-row">
          <span class="pl-summary">模型 <strong>{{ models.length.toLocaleString() }}</strong></span>
          <div style="margin-left:auto; display:flex; gap:5px">
            <span class="pso" :class="{ on: modelSort === 'trending' }" @click="modelSort = 'trending'">Trending</span>
            <span class="pso" :class="{ on: modelSort === 'newest' }" @click="modelSort = 'newest'">最新</span>
            <span class="pso" :class="{ on: modelSort === 'downloads' }" @click="modelSort = 'downloads'">最多下载</span>
          </div>
        </div>
        <div class="pl-grid two-col">
          <div v-for="m in filteredModels()" :key="m.id" class="hf-card rich-card" @click="openPlazaDetail('models', m.id)">
            <div class="hf-head">
              <div class="hf-avatar" :style="{ background: gradientFor(m.displayName || m.name) }">{{ modelIcon(m) }}</div>
              <div class="hf-head-main">
                <div class="hf-name-row"><div class="hf-name">{{ m.displayName || m.name }}</div><span v-if="Number(m.downloads || 0) > 30000" class="hf-hot">⚡</span></div>
                <div class="hf-sub">{{ authorName(m.author) }}</div>
              </div>
            </div>
            <div class="hf-desc">{{ m.description }}</div>
            <div class="hf-tag-row"><span v-for="tag in (m.tags || []).slice(0, 3)" :key="tag" class="tag">{{ tag }}</span></div>
            <div class="hf-meta"><span>参数 {{ m.parameters || '—' }}</span><span>许可 {{ m.license || '—' }}</span><span>⬇ {{ fmtNum(m.downloads) }}</span><span>♡ {{ fmtNum(m.likes) }}</span></div>
          </div>
        </div>
      </div>
    </div>

    <div v-show="tab === 'datasets'" class="pl-panel column-panel">
      <div class="pl-scroll">
        <div class="pl-summary-row">
          <span class="pl-summary">数据集 <strong>{{ datasets.length }}</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('dataset')">＋ 上传</button>
        </div>
        <div class="pl-grid two-col">
          <div v-for="d in datasets" :key="d.id" class="hf-card rich-card" @click="openPlazaDetail('datasets', d.id)">
            <div class="hf-head">
              <div class="hf-avatar" :style="{ background: gradientFor(d.name) }">📦</div>
              <div class="hf-head-main">
                <div class="hf-name-row"><div class="hf-name">{{ d.name }}</div></div>
                <div class="hf-sub">{{ authorName(d.author) }}</div>
              </div>
            </div>
            <div class="hf-desc">{{ d.description }}</div>
            <div class="hf-tag-row"><span v-for="t in (d.tags || []).slice(0, 3)" :key="t" class="tag">{{ t }}</span></div>
            <div class="hf-meta"><span>{{ d.size || '—' }}</span><span>{{ d.format || '格式待补充' }}</span><span>⬇ {{ fmtNum(d.downloads) }}</span><span>{{ d.license || '—' }}</span></div>
          </div>
        </div>
      </div>
    </div>

    <div v-show="tab === 'skills'" class="pl-panel column-panel">
      <div class="pl-scroll">
        <div class="pl-summary-row">
          <span class="pl-summary">Skills <strong>{{ skills.length }}</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('skill')">＋ 发布 Skill</button>
        </div>
        <div class="pl-grid three-col">
          <div v-for="s in skills" :key="s.id" class="hf-card rich-card" @click="openPlazaDetail('skills', s.id)">
            <div class="hf-head">
              <div class="hf-avatar" :style="{ background: gradientFor(s.name) }">🧩</div>
              <div class="hf-head-main">
                <div class="hf-name-row"><div class="hf-name">{{ s.name }}</div><span class="hf-score">⭐ {{ fmtNum(s.likes) }}</span></div>
                <div class="hf-sub">{{ s.category || 'Skill' }}</div>
              </div>
            </div>
            <div class="hf-desc">{{ s.description }}</div>
            <div class="hf-tag-row"><span v-for="tag in (s.tags || []).slice(0, 3)" :key="tag" class="tag">{{ tag }}</span></div>
            <div class="hf-meta"><span>作者 {{ authorName(s.author) }}</span><span>下载 {{ fmtNum(s.downloads) }}</span><span>{{ (s.createdAt || '').slice(0, 10) || '—' }}</span></div>
          </div>
        </div>
      </div>
    </div>

    <div v-show="tab === 'mcp'" class="pl-panel column-panel">
      <div class="pl-scroll">
        <div class="pl-summary-row">
          <span class="pl-summary">MCP Servers <strong>{{ mcps.length }}</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('mcp')">＋ 发布 MCP</button>
        </div>
        <div class="pl-grid two-col">
          <div v-for="mc in mcps" :key="mc.id" class="hf-card rich-card" @click="openPlazaDetail('mcp', mc.id)">
            <div class="hf-head">
              <div class="hf-avatar" :style="{ background: gradientFor(mc.slug || mc.name) }">🔌</div>
              <div class="hf-head-main">
                <div class="hf-name-row"><div class="hf-name">{{ mc.name }}</div><span class="tag" :class="mc.status === 'online' ? 't-gn' : mc.status === 'beta' ? 't-am' : 't-rd'">{{ mc.status }}</span></div>
                <div class="hf-sub">{{ authorName(mc.author) }}</div>
              </div>
            </div>
            <div class="hf-desc">{{ mc.description }}</div>
            <div class="hf-install">npx {{ mc.slug }}</div>
            <div class="hf-meta"><span v-for="cap in (mc.capabilities || []).slice(0, 3)" :key="cap" class="tag">{{ cap }}</span></div>
          </div>
        </div>
      </div>
    </div>

    <div v-show="tab === 'services'" class="pl-panel column-panel">
      <div class="service-filter-row">
        <span v-for="cat in serviceCategories" :key="cat.key" class="pso" :class="{ on: serviceCategory === cat.key }" @click="serviceCategory = cat.key">{{ cat.label }}</span>
        <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('service')">＋ 发布服务</button>
      </div>
      <div class="pl-scroll">
        <div class="svc-grid">
          <div v-for="s in filteredServices()" :key="s.id" class="scard" @click="openPlazaDetail('services', s.id)">
            <div class="scard-cover" :style="{ background: s.coverStyle }"><span>{{ s.icon }}</span></div>
            <div class="scard-body">
              <div class="scard-title">{{ s.title }}</div>
              <div class="scard-desc">{{ s.description }}</div>
              <div class="scard-meta"><span>{{ serviceCategories.find((item) => item.key === s.category)?.label || s.category || '其他' }}</span><span>{{ s.responseTime || '24h内' }}</span></div>
              <div class="scard-bottom"><div class="scard-price">{{ s.priceLabel }}</div><div class="scard-rating">⭐ {{ Number(s.rating || 0).toFixed(1) }} · {{ s.reviewsCount || 0 }}评</div></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.plaza-page{flex-direction:column;overflow:hidden}
.pl-top{flex-shrink:0;border-bottom:.5px solid var(--bd);display:flex;align-items:center}
.pltabs{display:flex;padding:0 16px;gap:2px;flex:1}
.pltab{padding:10px 15px;border-radius:6px 6px 0 0;font-size:12px;color:var(--tx2);cursor:pointer;border:.5px solid transparent;border-bottom:none;transition:all .15s;margin-bottom:-.5px;white-space:nowrap}
.pltab.on{background:var(--s1);border-color:var(--bd2);color:var(--tx);font-weight:500}
.pltab:hover:not(.on){color:var(--tx)}
.pl-panel{display:flex;flex:1;overflow:hidden}
.models-panel{flex-direction:row}
.column-panel{flex-direction:column}
.pl-sidebar{width:210px;border-right:.5px solid var(--bd);padding:12px;overflow-y:auto;flex-shrink:0}
.pl-scroll{padding:14px 16px;overflow-y:auto;flex:1}
.pl-summary-row{display:flex;align-items:center;margin-bottom:12px;gap:8px}
.pl-summary{font-size:12px;color:var(--tx2)}
.pl-grid{display:grid;gap:10px}
.pl-grid.two-col{grid-template-columns:repeat(2,minmax(0,1fr))}
.pl-grid.three-col{grid-template-columns:repeat(3,minmax(0,1fr))}
.hf-card{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;padding:14px;cursor:pointer;transition:all .15s;display:flex;flex-direction:column;gap:8px}
.hf-card:hover{border-color:var(--bd2);background:var(--s2);transform:translateY(-1px)}
.hf-head{display:flex;align-items:flex-start;gap:10px}
.hf-avatar{width:42px;height:42px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0}
.hf-head-main{min-width:0;flex:1}
.hf-name-row{display:flex;align-items:center;gap:8px}
.hf-name{font-size:13px;font-weight:600;color:var(--tx);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hf-sub{font-size:10px;color:var(--tx3);margin-top:4px}
.hf-desc{font-size:11px;color:var(--tx2);line-height:1.65;min-height:34px}
.hf-tag-row{display:flex;gap:6px;flex-wrap:wrap}
.hf-meta{display:flex;gap:8px;font-size:10px;color:var(--tx3);flex-wrap:wrap;align-items:center}
.hf-hot{margin-left:auto;font-size:10px;color:var(--amber)}
.hf-score{margin-left:auto;font-size:10px;color:var(--amber)}
.hf-install{font-family:monospace;font-size:10px;background:var(--bg);border-radius:6px;padding:6px 8px;color:var(--teal)}
.service-filter-row{padding:10px 16px;background:var(--s2);border-bottom:.5px solid var(--bd);display:flex;gap:5px;flex-shrink:0;flex-wrap:wrap;align-items:center}
.pso{padding:3px 9px;border-radius:5px;font-size:11px;background:var(--s1);border:.5px solid var(--bd);color:var(--tx2);cursor:pointer;transition:all .12s;white-space:nowrap}
.pso.on{background:var(--ad);border-color:var(--amber);color:var(--al)}
.pso:hover:not(.on){background:var(--s2);color:var(--tx)}
.sec-lbl{font-size:10px;color:var(--tx3);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px}
.block-filter{display:block;margin-bottom:4px}
.tag-wrap{display:flex;gap:4px;flex-wrap:wrap}
.filter-tag{cursor:pointer}
.svc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.scard{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;overflow:hidden;cursor:pointer;transition:all .18s}
.scard:hover{border-color:var(--bd2);transform:translateY(-1px)}
.scard-cover{height:64px;display:flex;align-items:center;justify-content:center;font-size:24px}
.scard-body{padding:12px}
.scard-title{font-size:13px;font-weight:600;color:var(--tx)}
.scard-desc{font-size:11px;color:var(--tx2);line-height:1.6;margin-top:5px;min-height:34px}
.scard-meta{display:flex;gap:8px;flex-wrap:wrap;font-size:10px;color:var(--tx3);margin-top:8px}
.scard-bottom{display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px}
.scard-price{font-size:16px;font-weight:700;color:var(--red)}
.scard-rating{font-size:10px;color:var(--tx3)}
.mini-srch{background:var(--s2);border:.5px solid var(--bd2);border-radius:6px;padding:5px 9px;display:flex;align-items:center;gap:6px;font-size:11px}
.mini-srch input{background:none;border:none;color:var(--tx);font-size:11px;font-family:var(--fn);outline:none;flex:1;min-width:0}
.mini-srch input::placeholder{color:var(--tx3)}
@media (max-width: 1100px){
  .pl-grid.three-col{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width: 900px){
  .models-panel{flex-direction:column}
  .pl-sidebar{width:100%;border-right:none;border-bottom:.5px solid var(--bd)}
  .pl-grid.two-col,.pl-grid.three-col{grid-template-columns:1fr}
}
</style>
