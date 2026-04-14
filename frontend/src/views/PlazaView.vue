<script setup lang="ts">
import { ref, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ModelApi, DatasetApi, SkillApi, McpApi } from '@/api/endpoints'
import type { Model, Dataset, SkillCard, McpServer } from '@/types'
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

const models = ref<Model[]>([])
const datasets = ref<Dataset[]>([])
const skills = ref<SkillCard[]>([])
const mcps = ref<McpServer[]>([])

type Service = { id: string; title: string; price: string; icon: string; rating: string; reviews: number; cover: string; category: string }
const services = ref<Service[]>([])
const loading = ref(false)

const modelBrands = [
  { key: 'all', label: '全部' },
  { key: 'meta', label: '🦙 Meta / LLaMA' },
  { key: 'qwen', label: '🌐 Qwen / 阿里' },
  { key: 'deepseek', label: '🧠 DeepSeek' },
  { key: 'mistral', label: '🌀 Mistral' },
  { key: 'google', label: '🔬 Google' },
  { key: 'baidu', label: '🔵 百度' },
]
const modelSizes = ['< 1B', '6B', '12B', '32B', '72B+']
const modelTasks = ['Text Gen', 'Code', 'Vision', 'Audio', 'Multimodal']
const serviceCategories = ['全部', '模型部署', 'AI开发', '数据标注', '咨询顾问', '定制开发']

const fallbackModels: Model[] = [
  { id: 'm1', name: 'google-gemma-4-e2b', displayName: 'google/gemma-4-E2B', description: 'Any-to-Any 多模态模型', tags: ['Any-to-Any', '5B'], downloads: 19900, likes: 120, parameters: '5B', license: 'Apache-2.0', author: { id: 'u1', username: 'google', nickname: 'Google', avatar: undefined }, createdAt: '' },
  { id: 'm2', name: 'meta-llama-3.1-70b-instruct', displayName: 'meta/LLaMA-3.1-70B-Instruct', description: 'Meta 旗舰指令微调模型', tags: ['Text Gen', '70B'], downloads: 42300, likes: 998, parameters: '70B', license: 'LLaMA', author: { id: 'u2', username: 'meta', nickname: 'Meta', avatar: undefined }, createdAt: '' },
  { id: 'm3', name: 'qwen-qwen2.5-72b-instruct', displayName: 'Qwen/Qwen2.5-72B-Instruct', description: '阿里通义千问旗舰模型', tags: ['Text Gen', '72B'], downloads: 19700, likes: 456, parameters: '72B', license: 'Apache-2.0', author: { id: 'u3', username: 'qwen', nickname: 'Qwen', avatar: undefined }, createdAt: '' },
  { id: 'm4', name: 'deepseek-ai-deepseek-v3', displayName: 'deepseek-ai/DeepSeek-V3', description: '顶级开源 MoE 推理模型', tags: ['Text Gen', 'MoE'], downloads: 31200, likes: 1200, parameters: 'MoE', license: 'MIT', author: { id: 'u4', username: 'deepseek', nickname: 'DeepSeek', avatar: undefined }, createdAt: '' },
  { id: 'm5', name: 'mistralai-mixtral-8x22b', displayName: 'mistralai/Mixtral-8x22B', description: 'Mistral MoE 大模型', tags: ['Text Gen', 'MoE 8x22B'], downloads: 8500, likes: 324, parameters: 'MoE 8x22B', license: 'Apache-2.0', author: { id: 'u5', username: 'mistral', nickname: 'Mistral', avatar: undefined }, createdAt: '' },
  { id: 'm6', name: 'baidu-qianfan-ocr', displayName: 'baidu/Qianfan-OCR', description: '百度千帆 OCR 视觉模型', tags: ['Vision', '5B'], downloads: 37700, likes: 1010, parameters: '5B', license: 'Custom', author: { id: 'u6', username: 'baidu', nickname: 'Baidu', avatar: undefined }, createdAt: '' },
]
const fallbackDatasets: Dataset[] = [
  { id: 'd1', name: 'Chinese-NLP-SFT-500K', description: '中文 SFT 指令微调数据集，500K 条高质量对话', tags: ['Text Gen', 'SFT', '中文'], downloads: 12400, likes: 269, size: '500K rows', format: 'JSONL', license: 'CC-BY-4.0', author: { id: 'u1', username: 'nlp_lab', nickname: 'NLP Lab', avatar: null }, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  { id: 'd2', name: 'RLHF-Preference-200K', description: '人类偏好对齐训练数据，200K 对比对', tags: ['对齐训练', 'RLHF'], downloads: 8100, likes: 145, size: '200K pairs', format: 'Parquet', license: 'MIT', author: { id: 'u2', username: 'align_lab', nickname: 'Align Lab', avatar: null }, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  { id: 'd3', name: 'Code-Instruct-1M', description: '代码指令微调数据集，覆盖 20+ 编程语言', tags: ['Code', 'SFT'], downloads: 22000, likes: 380, size: '1M rows', format: 'JSONL', license: 'Apache-2.0', author: { id: 'u3', username: 'code_lab', nickname: 'Code Lab', avatar: null }, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  { id: 'd4', name: 'Vision-QA-300K', description: '视觉问答数据集，图文对齐', tags: ['Vision', 'QA'], downloads: 6800, likes: 210, size: '300K rows', format: 'Arrow', license: 'CC-BY-4.0', author: { id: 'u4', username: 'vision_lab', nickname: 'Vision Lab', avatar: null }, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
]
const fallbackSkills: SkillCard[] = [
  { id: 's1', name: 'langchain-rag-builder', description: '一键搭建 RAG 流水线，含多路召回和重排序', tags: ['RAG', 'LangChain'], downloads: 4200, likes: 3100, category: 'RAG', author: { id: 'u1', username: 'langchain', nickname: 'LangChain', avatar: null }, createdAt: '2026-04-01' },
  { id: 's2', name: 'auto-agent-framework', description: '多工具 Agent 框架，规划-反思循环', tags: ['Agent', 'ReAct'], downloads: 3800, likes: 2900, category: 'Agent', author: { id: 'u2', username: 'agent_lab', nickname: 'Agent Lab', avatar: null }, createdAt: '2026-03-28' },
  { id: 's3', name: 'embedding-selector', description: '自动选择最优嵌入模型，支持多语言', tags: ['Embedding', 'RAG'], downloads: 2300, likes: 2300, category: 'Embedding', author: { id: 'u3', username: 'embed_lab', nickname: 'Embed Lab', avatar: null }, createdAt: '2026-03-20' },
  { id: 's4', name: 'vector-db-setup', description: '向量数据库一键部署，支持 Milvus/Qdrant/Weaviate', tags: ['VectorDB', '部署'], downloads: 1800, likes: 1800, category: 'Database', author: { id: 'u4', username: 'db_lab', nickname: 'DB Lab', avatar: null }, createdAt: '2026-03-15' },
  { id: 's5', name: 'lora-trainer', description: 'LoRA 微调一键启动，自动配置显存', tags: ['LoRA', '微调'], downloads: 5100, likes: 4200, category: '微调', author: { id: 'u5', username: 'train_lab', nickname: 'Train Lab', avatar: null }, createdAt: '2026-03-10' },
  { id: 's6', name: 'prompt-optimizer', description: '自动优化 Prompt，提升模型输出质量', tags: ['Prompt', '优化'], downloads: 6700, likes: 5500, category: 'Prompt', author: { id: 'u6', username: 'prompt_lab', nickname: 'Prompt Lab', avatar: null }, createdAt: '2026-03-05' },
]
const fallbackMcps: McpServer[] = [
  { id: 'mc1', name: '📁 FileSystem MCP', description: '安全的本地文件系统访问', slug: '@mcp/server-filesystem', capabilities: ['read', 'write', 'list'], tags: ['文件系统', '本地'], status: 'online', author: { id: 'u1', username: 'mcp_team', nickname: 'MCP Team', avatar: null }, createdAt: '' },
  { id: 'mc2', name: '🌐 Browser Use MCP', description: '浏览器自动化 MCP 服务，支持 Playwright', slug: '@mcp/browser-use', capabilities: ['navigate', 'click', 'screenshot', 'extract'], tags: ['浏览器', '自动化'], status: 'online', author: { id: 'u2', username: 'browser_lab', nickname: 'Browser Lab', avatar: null }, createdAt: '' },
  { id: 'mc3', name: '🔍 Search MCP', description: '接入多个搜索引擎，支持实时检索', slug: '@mcp/search', capabilities: ['web_search', 'news_search'], tags: ['搜索', '实时'], status: 'online', author: { id: 'u3', username: 'search_lab', nickname: 'Search Lab', avatar: null }, createdAt: '' },
  { id: 'mc4', name: '🗄️ Database MCP', description: '安全的数据库查询接口，支持 SQL', slug: '@mcp/database', capabilities: ['query', 'schema'], tags: ['数据库', 'SQL'], status: 'beta', author: { id: 'u4', username: 'db_lab', nickname: 'DB Lab', avatar: null }, createdAt: '' },
  { id: 'mc5', name: '📧 Email MCP', description: '邮件收发 MCP 服务，支持 Gmail/Outlook', slug: '@mcp/email', capabilities: ['send', 'read', 'search'], tags: ['邮件', '通信'], status: 'beta', author: { id: 'u5', username: 'email_lab', nickname: 'Email Lab', avatar: null }, createdAt: '' },
  { id: 'mc6', name: '📊 Analytics MCP', description: '数据分析与可视化 MCP 服务', slug: '@mcp/analytics', capabilities: ['analyze', 'chart', 'report'], tags: ['分析', '可视化'], status: 'online', author: { id: 'u6', username: 'analytics_lab', nickname: 'Analytics Lab', avatar: null }, createdAt: '' },
]
const fallbackServices: Service[] = [
  { id: 'sv1', title: 'AI 模型部署全流程咨询', price: '¥299', icon: '🚀', rating: '5.0', reviews: 28, cover: 'linear-gradient(135deg,#1a2033,#2a3a55)', category: '模型部署' },
  { id: 'sv2', title: 'RAG 系统定制开发', price: '¥1,999', icon: '🔗', rating: '4.9', reviews: 15, cover: 'linear-gradient(135deg,#1a2810,#2d4a1a)', category: 'AI开发' },
  { id: 'sv3', title: 'LLM 微调服务（7B/13B）', price: '¥599', icon: '🧠', rating: '4.8', reviews: 42, cover: 'linear-gradient(135deg,#2d1535,#4a2060)', category: 'AI开发' },
  { id: 'sv4', title: '高质量数据标注（NLP）', price: '¥0.05/条', icon: '🏷️', rating: '4.7', reviews: 88, cover: 'linear-gradient(135deg,#1a2c1a,#2d4a2d)', category: '数据标注' },
  { id: 'sv5', title: 'Agent 工作流架构设计', price: '¥499', icon: '🤖', rating: '5.0', reviews: 19, cover: 'linear-gradient(135deg,#0e2531,#18475e)', category: '咨询顾问' },
  { id: 'sv6', title: '企业知识库搭建', price: '¥3,999', icon: '📚', rating: '4.9', reviews: 11, cover: 'linear-gradient(135deg,#2a1c00,#4a3000)', category: '定制开发' },
  { id: 'sv7', title: 'Stable Diffusion 工作流定制', price: '¥899', icon: '🎨', rating: '4.8', reviews: 33, cover: 'linear-gradient(135deg,#2d1531,#50306a)', category: 'AI开发' },
  { id: 'sv8', title: 'AI 产品技术顾问（月付）', price: '¥2,999/月', icon: '💼', rating: '5.0', reviews: 7, cover: 'linear-gradient(135deg,#1a1a2e,#16213e)', category: '咨询顾问' },
]

async function load() {
  loading.value = true
  try {
    if (tab.value === 'models') {
      try { models.value = (await ModelApi.list({ q: keyword.value })).items } catch { models.value = fallbackModels }
    } else if (tab.value === 'datasets') {
      try { datasets.value = (await DatasetApi.list({ q: keyword.value })).items } catch { datasets.value = fallbackDatasets }
    } else if (tab.value === 'skills') {
      try { skills.value = (await SkillApi.list({ q: keyword.value })).items } catch { skills.value = fallbackSkills }
    } else if (tab.value === 'mcp') {
      try { mcps.value = (await McpApi.list({ q: keyword.value })).items } catch { mcps.value = fallbackMcps }
    } else if (tab.value === 'services') {
      services.value = fallbackServices
    }
  } finally {
    loading.value = false
  }
}

watch(tab, () => {
  router.replace({ name: 'plaza', query: { tab: tab.value } })
  load()
})

onMounted(() => {
  models.value = fallbackModels
  datasets.value = fallbackDatasets
  skills.value = fallbackSkills
  mcps.value = fallbackMcps
  services.value = fallbackServices
  load()
})

function filteredModels() {
  return models.value.filter(m => {
    if (keyword.value && !m.displayName.toLowerCase().includes(keyword.value.toLowerCase())) return false
    return true
  })
}
function filteredServices() {
  if (serviceCategory.value === 'all' || serviceCategory.value === '全部') return services.value
  return services.value.filter(s => s.category === serviceCategory.value)
}
function fmtNum(n: number) {
  return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n)
}
</script>

<template>
  <div id="page-plaza" class="page on" style="flex-direction:column; overflow:hidden">
    <!-- ── 顶部 Tab 栏 ── -->
    <div class="pl-top">
      <div class="pltabs">
        <div class="pltab" :class="{ on: tab === 'models' }" @click="tab = 'models'">模型</div>
        <div class="pltab" :class="{ on: tab === 'datasets' }" @click="tab = 'datasets'">数据集</div>
        <div class="pltab" :class="{ on: tab === 'skills' }" @click="tab = 'skills'">Skill</div>
        <div class="pltab" :class="{ on: tab === 'mcp' }" @click="tab = 'mcp'">MCP</div>
        <div class="pltab" :class="{ on: tab === 'services' }" @click="tab = 'services'">服务市场</div>
      </div>
      <div class="mini-srch" style="margin-right:16px; width:180px">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input v-model="keyword" placeholder="搜索广场..." @keydown.enter="load()" />
      </div>
    </div>

    <!-- ── 模型 Tab ── -->
    <div v-show="tab === 'models'" class="pl-panel" style="flex-direction:row; overflow:hidden; flex:1">
      <div class="pl-sidebar">
        <div class="sec-lbl">品牌</div>
        <div v-for="b in modelBrands" :key="b.key"
             class="pso" :class="{ on: modelBrand === b.key }"
             style="display:block; margin-bottom:4px"
             @click="modelBrand = b.key">{{ b.label }}</div>
        <div class="sec-lbl" style="margin-top:14px">参数量</div>
        <div style="display:flex; gap:4px; flex-wrap:wrap">
          <span v-for="s in modelSizes" :key="s" class="tag" style="cursor:pointer"
                :class="{ 't-am': modelSize === s }"
                @click="modelSize = modelSize === s ? 'all' : s">{{ s }}</span>
        </div>
        <div class="sec-lbl" style="margin-top:14px">任务类型</div>
        <div style="display:flex; gap:4px; flex-wrap:wrap">
          <span v-for="t in modelTasks" :key="t" class="tag" style="cursor:pointer"
                :class="{ 't-am': modelTask === t }"
                @click="modelTask = modelTask === t ? 'all' : t">{{ t }}</span>
        </div>
      </div>
      <div style="flex:1; overflow-y:auto; padding:14px 16px">
        <div style="display:flex; align-items:center; margin-bottom:10px">
          <span style="font-size:12px; color:var(--tx2)">模型 <strong style="color:var(--tx)">{{ models.length.toLocaleString() }}</strong></span>
          <div style="margin-left:auto; display:flex; gap:5px">
            <span class="pso" :class="{ on: modelSort === 'trending' }" @click="modelSort = 'trending'">Trending</span>
            <span class="pso" :class="{ on: modelSort === 'newest' }" @click="modelSort = 'newest'">最新</span>
            <span class="pso" :class="{ on: modelSort === 'downloads' }" @click="modelSort = 'downloads'">最多下载</span>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px">
          <div v-for="m in filteredModels()" :key="m.id"
               class="hf-card" @click="ui.openDetail('model', m.id)">
            <div class="hf-name">
              <span>{{ (('nickname' in m.author ? (m.author as any).nickname : (m.author as any).name) ?? '?').slice(0,1) }}</span>
              {{ m.displayName }}
              <span v-if="m.downloads > 30000" style="margin-left:auto; font-size:10px; color:var(--amber)">⚡</span>
            </div>
            <div class="hf-meta">
              <span>🏷 {{ m.tags[0] || 'Text Gen' }}</span>
              <span>{{ m.parameters }}</span>
              <span>⬇ {{ fmtNum(m.downloads) }}</span>
              <span>♡ {{ fmtNum(m.likes) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 数据集 Tab ── -->
    <div v-show="tab === 'datasets'" class="pl-panel" style="flex-direction:column; flex:1; overflow:hidden">
      <div style="padding:14px 16px; overflow-y:auto; flex:1">
        <div style="display:flex; align-items:center; margin-bottom:10px">
          <span style="font-size:12px; color:var(--tx2)">数据集 <strong style="color:var(--tx)">{{ datasets.length }}</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('dataset')">＋ 上传</button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px">
          <div v-for="d in datasets" :key="d.id"
               class="hf-card" @click="ui.openDetail('dataset', d.id)">
            <div class="hf-name">
              <span style="color:var(--teal)">📦</span>
              {{ d.name }}
            </div>
            <div style="font-size:11px; color:var(--tx2); margin-top:4px; line-height:1.5">{{ d.description }}</div>
            <div class="hf-meta" style="margin-top:6px">
              <span v-for="t in d.tags.slice(0,2)" :key="t">🏷 {{ t }}</span>
              <span>{{ d.size }}</span>
              <span>⬇ {{ fmtNum(d.downloads) }}</span>
              <span>♡ {{ d.likes }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Skill Tab ── -->
    <div v-show="tab === 'skills'" class="pl-panel" style="flex-direction:column; flex:1; overflow:hidden">
      <div style="padding:14px 16px; overflow-y:auto; flex:1">
        <div style="display:flex; align-items:center; margin-bottom:10px">
          <span style="font-size:12px; color:var(--tx2)">Skills <strong style="color:var(--tx)">740K</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('skill')">＋ 发布 Skill</button>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px">
          <div v-for="s in skills" :key="s.id"
               class="card" style="cursor:pointer" @click="ui.openDetail('skill', s.id)">
            <div style="display:flex; align-items:center; gap:3px; margin-bottom:6px">
              <span style="font-size:8px; color:var(--red)">●</span>
              <span style="font-size:8px; color:var(--amber)">●</span>
              <span style="font-size:8px; color:var(--green)">●</span>
              <span style="font-size:11px; font-weight:500; color:var(--tx); margin-left:4px">{{ s.name }}</span>
              <span style="margin-left:auto; font-size:10px; color:var(--amber)">⭐ {{ fmtNum(s.likes) }}</span>
            </div>
            <div style="font-size:10px; color:var(--tx3); margin-bottom:4px">from "{{ s.category }}/core"</div>
            <div style="font-size:11px; color:var(--tx2); line-height:1.5">{{ s.description }}</div>
            <div style="font-size:9px; color:var(--tx3); margin-top:6px">{{ s.createdAt?.slice(0,10) }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── MCP Tab ── -->
    <div v-show="tab === 'mcp'" class="pl-panel" style="flex-direction:column; flex:1; overflow:hidden">
      <div style="padding:14px 16px; overflow-y:auto; flex:1">
        <div style="display:flex; align-items:center; margin-bottom:10px">
          <span style="font-size:12px; color:var(--tx2)">MCP Servers <strong style="color:var(--tx)">{{ mcps.length }}</strong></span>
          <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.openPublish('mcp')">＋ 发布 MCP</button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px">
          <div v-for="mc in mcps" :key="mc.id"
               class="hf-card" @click="ui.openDetail('mcp', mc.id)">
            <div class="hf-name">
              {{ mc.name }}
              <span class="tag" :class="mc.status === 'online' ? 't-gn' : mc.status === 'beta' ? 't-am' : 't-rd'"
                    style="margin-left:auto; font-size:9px">{{ mc.status }}</span>
            </div>
            <div style="font-size:11px; color:var(--tx2); margin-top:4px">{{ mc.description }}</div>
            <div style="font-family:monospace; font-size:10px; background:var(--s2); border-radius:4px; padding:4px 8px; color:var(--teal); margin-top:6px">
              npx {{ mc.slug }}
            </div>
            <div class="hf-meta" style="margin-top:6px">
              <span v-for="cap in mc.capabilities.slice(0,3)" :key="cap" class="tag">{{ cap }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 服务市场 Tab ── -->
    <div v-show="tab === 'services'" class="pl-panel" style="flex-direction:column; flex:1; overflow:hidden">
      <div style="padding:8px 16px; background:var(--s2); border-bottom:.5px solid var(--bd); display:flex; gap:5px; flex-shrink:0; flex-wrap:wrap; align-items:center">
        <span v-for="cat in serviceCategories" :key="cat"
              class="pso" :class="{ on: serviceCategory === cat || (cat === '全部' && serviceCategory === 'all') }"
              @click="serviceCategory = cat === '全部' ? 'all' : cat">{{ cat }}</span>
        <button class="btn btn-p btn-xs" style="margin-left:auto" @click="ui.toast('服务发布功能即将上线', 'info')">＋ 发布服务</button>
      </div>
      <div style="overflow-y:auto; flex:1; padding:14px 16px">
        <div class="svc-grid">
          <div v-for="s in filteredServices()" :key="s.id"
               class="scard" @click="ui.toast('服务详情：' + s.title, 'info')">
            <div :style="{ height:'50px', background:s.cover, display:'flex', alignItems:'center', justifyContent:'center', fontSize:'20px' }">
              {{ s.icon }}
            </div>
            <div style="padding:10px 12px">
              <div style="font-size:12.5px; font-weight:500; color:var(--tx); margin-bottom:3px">{{ s.title }}</div>
              <div style="font-size:14px; font-weight:600; color:var(--red)">{{ s.price }}</div>
              <div style="font-size:10px; color:var(--tx3)">⭐{{ s.rating }} · {{ s.reviews }}评</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pl-top {
  flex-shrink: 0;
  border-bottom: .5px solid var(--bd);
  display: flex;
  align-items: center;
}
.pltabs { display: flex; padding: 0 16px; gap: 2px; flex: 1; }
.pltab {
  padding: 10px 15px;
  border-radius: 6px 6px 0 0;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  border: .5px solid transparent;
  border-bottom: none;
  transition: all .15s;
  margin-bottom: -.5px;
  white-space: nowrap;
}
.pltab.on { background: var(--s1); border-color: var(--bd2); color: var(--tx); font-weight: 500; }
.pltab:hover:not(.on) { color: var(--tx); }
.pl-panel { display: flex; flex: 1; overflow: hidden; }
.pl-sidebar { width: 200px; border-right: .5px solid var(--bd); padding: 12px; overflow-y: auto; flex-shrink: 0; }
.hf-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 8px;
  padding: 12px 14px;
  cursor: pointer;
  transition: all .15s;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hf-card:hover { border-color: var(--bd2); background: var(--s2); }
.hf-name { font-size: 12.5px; font-weight: 500; color: var(--tx); display: flex; align-items: center; gap: 6px; }
.hf-meta { display: flex; gap: 8px; font-size: 10px; color: var(--tx3); flex-wrap: wrap; align-items: center; }
.pso { padding: 3px 9px; border-radius: 5px; font-size: 11px; color: var(--tx3); cursor: pointer; transition: all .12s; }
.pso.on, .pso:hover { background: var(--s2); color: var(--tx); }
.pso.on { color: var(--amber); }
.svc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
.scard { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; overflow: hidden; cursor: pointer; transition: all .18s; }
.scard:hover { border-color: var(--bd2); transform: translateY(-1px); }
.mini-srch { display: flex; align-items: center; gap: 6px; background: var(--s2); border: .5px solid var(--bd2); border-radius: 6px; padding: 5px 10px; color: var(--tx3); }
.mini-srch input { background: none; border: none; outline: none; font-size: 12px; color: var(--tx); font-family: var(--fn); width: 100%; }
.mini-srch input::placeholder { color: var(--tx3); }
</style>
