<!-- 中文：详情面板路由器。根据 ui.detailKind 动态加载对应的内容详情组件，实现内嵌详情展示。 -->
<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useUiStore } from '@/stores/ui'
import { ModelApi, DatasetApi, SkillApi, McpApi, ToolApi, VideoApi, PostApi } from '@/api/endpoints'

const ui = useUiStore()
const loading = ref(false)
const data = ref<any>(null)
const detailTab = ref('about')
const commentText = ref('')
const codeTab = ref<'python' | 'js' | 'curl'>('python')

// ── 模拟数据（API 未就绪时使用）──
const mockData: Record<string, any> = {
  model: {
    id: 'deepseek-v3', name: 'DeepSeek-V3', displayName: 'DeepSeek-V3',
    icon: '🧠', category: '文本生成',
    tagline: '顶级开源大语言模型，推理能力强，API 成本极低',
    description: 'DeepSeek-V3 是一个 671B 参数的 MoE 模型，采用 MLA 和 DeepSeekMoE 架构，在多项基准测试中超越 GPT-4o 和 Claude 3.5 Sonnet。',
    parameters: '671B (MoE)', license: 'DeepSeek License', size: '685GB',
    downloads: '2.4M', likes: 18200, views: '89k',
    tags: ['LLM', 'MoE', 'Chinese', 'Code'],
    author: { name: 'DeepSeek-AI', avatar: 'D', color: 'linear-gradient(135deg,#1a4a8a,#0a2a5a)' },
    repoUrl: 'https://huggingface.co/deepseek-ai/DeepSeek-V3',
    readme: '## DeepSeek-V3\n\n671B 参数 MoE 模型，在代码、数学、推理等多个领域达到 SOTA 水平。\n\n### 特点\n- MLA 注意力机制\n- DeepSeekMoE 架构\n- 支持 128K 上下文\n- 中英双语优化',
    comments: [
      { user: 'ml_eng', avatar: 'M', color: 'var(--pld)', text: '推理速度比 V2 快很多，API 成本也更低', time: '2小时前', likes: 12 },
      { user: 'ai_dev', avatar: 'A', color: 'var(--bld)', text: '中文理解能力非常强，代码生成质量也很高', time: '1天前', likes: 8 },
    ]
  },
  dataset: {
    id: 'alpaca-zh', name: 'Alpaca-Chinese', displayName: 'Alpaca 中文指令数据集',
    icon: '📦', category: '指令微调',
    tagline: '高质量中文指令跟随数据集，适合 SFT 训练',
    description: '包含 52K 条中文指令数据，覆盖问答、写作、代码、数学等多个领域，格式兼容 Alpaca 标准。',
    size: '45MB', format: 'JSON / JSONL', rows: '52,000',
    downloads: '128k', likes: 3400, views: '45k',
    tags: ['SFT', 'Chinese', 'Instruction'],
    license: 'CC BY 4.0',
    author: { name: 'alpaca_zh', avatar: 'A', color: 'linear-gradient(135deg,#4a8a1a,#2a5a0a)' },
    comments: [
      { user: 'finetuner', avatar: 'F', color: 'var(--pld)', text: '数据质量很高，用于 LLaMA 微调效果不错', time: '3天前', likes: 15 },
    ]
  },
  skill: {
    id: 'web-search', name: 'WebSearch', displayName: 'Web 搜索 Skill',
    icon: '🔍', category: 'Tool Use',
    tagline: '让 AI 实时搜索互联网，获取最新信息',
    description: '基于 Serper API 实现的网络搜索能力，支持 Google/Bing 搜索，返回结构化结果。',
    version: 'v1.2.0', author: { name: 'skill_dev', avatar: 'S', color: 'var(--bld)' },
    downloads: '8.4k', likes: 420, views: '12k',
    tags: ['Search', 'Tool', 'RAG'],
    capabilities: ['web_search', 'news_search', 'image_search'],
    comments: [
      { user: 'rag_builder', avatar: 'R', color: 'var(--pld)', text: '搭配 RAG 使用效果很好', time: '1天前', likes: 6 },
    ]
  },
  mcp: {
    id: 'filesystem-mcp', name: 'Filesystem MCP', displayName: 'Filesystem MCP Server',
    icon: '🔌', category: 'MCP Server',
    tagline: '让 Claude 安全访问本地文件系统',
    description: '基于 MCP 协议的文件系统服务器，支持文件读写、目录遍历，内置权限控制。',
    version: 'v0.9.1', serverUrl: 'https://mcp.example.com/filesystem',
    capabilities: ['read_file', 'write_file', 'list_directory', 'search_files'],
    author: { name: 'mcp_dev', avatar: 'M', color: 'var(--bld)' },
    downloads: '3.2k', likes: 180, views: '8.4k',
    tags: ['Filesystem', 'Claude', 'MCP'],
    permissions: '只读路径：/home/user/documents\n读写路径：/home/user/workspace\n禁止访问：/etc, /root, /var',
    comments: [
      { user: 'ai_dev', avatar: 'A', color: 'var(--pld)', text: '配合 Claude 使用非常方便，路径权限控制很灵活', time: '3天前', likes: 9 },
    ]
  },
  svc: {
    id: 'deploy-consult', name: 'AI 模型生产部署全流程咨询', displayName: 'AI 模型生产部署全流程咨询',
    icon: '🚀', category: '咨询服务', price: 299,
    tagline: '5年 MLOps 经验，专注 K8s 大模型部署',
    description: '5年 MLOps 经验，专注 K8s 集群上的大模型部署。服务内容包括：模型量化方案选型、推理框架选型（vLLM/TGI/SGLang）、GPU 资源规划、监控告警体系搭建。一次性咨询 + 30天跟踪答疑。',
    completed: 28, responseTime: '1h内', rating: 5.0,
    author: { name: 'deeplearner_zh', avatar: 'D', color: 'linear-gradient(135deg,#5a9fd4,#2a5aa0)' },
    reviews: [
      { user: 'ml_eng', avatar: 'M', color: 'var(--pld)', rating: 5, text: '非常专业，帮我们节省了至少两周的调研时间，K8s 部署方案非常成熟', time: '1周前' },
      { user: 'startup_cto', avatar: 'S', color: 'var(--bld)', rating: 5, text: '响应很快，问题解答清晰，推荐！', time: '2周前' },
    ]
  },
  tool: {
    id: 'deepseek', name: 'DeepSeek', displayName: 'DeepSeek',
    icon: '🧠', category: '文本生成',
    tagline: '顶级开源大语言模型，推理能力强，API 成本极低',
    description: 'DeepSeek 提供强大的 AI 能力，包括代码生成、数学推理、中文理解等。',
    url: 'https://chat.deepseek.com',
    pricing: '免费 + API 付费', stars: 4.9, reviews: 1240,
    tags: ['LLM', 'Chat', 'Code', 'Free'],
    features: ['代码生成', '数学推理', '中文优化', '128K 上下文'],
    tutorial: '1. 访问 chat.deepseek.com\n2. 注册账号\n3. 开始对话\n\n**API 接入：**\n```python\nfrom openai import OpenAI\nclient = OpenAI(base_url="https://api.deepseek.com", api_key="YOUR_KEY")\n```',
    comments: [
      { user: 'dev_user', avatar: 'D', color: 'var(--pld)', text: '代码能力非常强，比 GPT-4 更便宜', time: '1天前', likes: 24 },
    ]
  },
  video: {
    id: 'v1', title: 'Transformer 架构全解析', displayName: 'Transformer 架构全解析',
    icon: '🎬', category: '教程',
    description: '从 Attention 机制到完整 Transformer 架构，深入讲解每个组件的设计原理。',
    duration: '42:18', views: '8.4k', likes: 1200,
    author: { name: 'deeplearner_zh', avatar: 'D', color: 'linear-gradient(135deg,#5a9fd4,#2a5aa0)' },
    tags: ['Transformer', 'Attention', 'NLP'],
    videoUrl: '',
    comments: [
      { user: 'student', avatar: 'S', color: 'var(--pld)', text: '讲解非常清晰，终于搞懂了 Multi-Head Attention', time: '2天前', likes: 18 },
    ]
  }
}

watch(() => [ui.detailOpen, ui.detailKind, ui.detailId] as const, async ([open, kind, id]) => {
  if (!open || !kind) { data.value = null; return }
  detailTab.value = 'about'
  loading.value = true
  try {
    if (kind === 'model') data.value = await ModelApi.detail(id || '')
    else if (kind === 'dataset') data.value = await DatasetApi.detail(id || '')
    else if (kind === 'skill') data.value = await SkillApi.detail(id || '')
    else if (kind === 'mcp') data.value = await McpApi.detail(id || '')
    else if (kind === 'tool') data.value = await ToolApi.detail(id || '')
    else if (kind === 'video') data.value = await VideoApi.detail(id || '')
    else if (kind === 'post') data.value = await PostApi.detail(id || '')
    else data.value = null
  } catch {
    // 使用模拟数据
    data.value = mockData[kind] || null
  } finally { loading.value = false }
}, { immediate: false })

const d = computed(() => data.value || mockData[ui.detailKind || 'model'])
const currentUrl = computed(() => typeof window !== 'undefined' ? window.location.href : '')

function addComment() {
  if (!commentText.value.trim()) return
  if (d.value?.comments) {
    d.value.comments.unshift({ user: '我', avatar: 'K', color: 'linear-gradient(135deg,var(--amber),#c46a2a)', text: commentText.value, time: '刚刚', likes: 0 })
  }
  commentText.value = ''
  ui.toast('评论已发布', 'success')
}

const codeSamples = {
  python: `from openai import OpenAI
client = OpenAI(
    base_url="https://api.kapibala.ai/v1",
    api_key="YOUR_KEY"
)
resp = client.chat.completions.create(
    model="${computed(() => d.value?.id || 'deepseek-v3').value}",
    messages=[{"role": "user", "content": "你好"}]
)
print(resp.choices[0].message.content)`,
  js: `import OpenAI from 'openai';
const client = new OpenAI({
  baseURL: 'https://api.kapibala.ai/v1',
  apiKey: 'YOUR_KEY'
});
const resp = await client.chat.completions.create({
  model: '${computed(() => d.value?.id || 'deepseek-v3').value}',
  messages: [{ role: 'user', content: '你好' }]
});`,
  curl: `curl https://api.kapibala.ai/v1/chat/completions \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "${computed(() => d.value?.id || 'deepseek-v3').value}", "messages": [{"role": "user", "content": "你好"}]}'`,
}

function copyText(text: string) {
  navigator.clipboard.writeText(text).then(() => ui.toast('✅ 已复制', 'success'))
}
</script>

<template>
  <div class="mo" :class="{ open: ui.detailOpen }" @click.self="ui.closeDetail()">
    <div class="mbox" :class="['model','tool'].includes(ui.detailKind || '') ? 'mbox-xl' : 'mbox-w'" style="max-height:92vh; overflow-y:auto">
      <button class="mc" @click="ui.closeDetail()">✕</button>

      <div v-if="loading" style="padding:40px; text-align:center; color:var(--tx3)">加载中…</div>

      <!-- ══ 模型详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'model' && d">
        <div style="display:flex; gap:14px; margin-bottom:14px">
          <div style="width:60px; height:60px; border-radius:10px; background:var(--s2); display:flex; align-items:center; justify-content:center; font-size:28px; flex-shrink:0">{{ d.icon }}</div>
          <div style="flex:1">
            <div style="font-size:9px; padding:2px 6px; border-radius:3px; background:var(--bld); color:var(--blue); display:inline-block; margin-bottom:4px">{{ d.category }}</div>
            <div style="font-size:18px; font-weight:600; color:var(--tx)">{{ d.displayName }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-top:2px">{{ d.tagline }}</div>
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px">
          <span v-for="tag in d.tags" :key="tag" class="tag">{{ tag }}</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px">
          <div class="ms-card"><div class="ms-num">{{ d.downloads }}</div><div class="ms-lbl">下载</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.likes?.toLocaleString() }}</div><div class="ms-lbl">点赞</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.parameters }}</div><div class="ms-lbl">参数</div></div>
          <div class="ms-card"><div class="ms-num" style="font-size:12px">{{ d.license }}</div><div class="ms-lbl">许可证</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.size }}</div><div class="ms-lbl">体积</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.views }}</div><div class="ms-lbl">浏览</div></div>
        </div>
        <!-- tabs -->
        <div style="display:flex; gap:6px; margin-bottom:12px; border-bottom:.5px solid var(--bd); padding-bottom:10px">
          <span class="pso" :class="{ on: detailTab === 'about' }" @click="detailTab = 'about'">简介</span>
          <span class="pso" :class="{ on: detailTab === 'api' }" @click="detailTab = 'api'">API 接入</span>
          <span class="pso" :class="{ on: detailTab === 'comments' }" @click="detailTab = 'comments'">评论 ({{ d.comments?.length || 0 }})</span>
        </div>
        <div v-if="detailTab === 'about'" style="font-size:12.5px; color:var(--tx2); line-height:1.8; white-space:pre-wrap">{{ d.description }}</div>
        <div v-if="detailTab === 'api'">
          <div style="display:flex; gap:6px; margin-bottom:10px">
            <button v-for="t in ['python','js','curl']" :key="t" class="btn btn-sm" :class="codeTab === t ? 'btn-p' : 'btn-g'" @click="codeTab = t as any">{{ t === 'js' ? 'JavaScript' : t === 'curl' ? 'cURL' : 'Python' }}</button>
          </div>
          <div style="background:var(--bg); border:.5px solid var(--bd2); border-left:2.5px solid var(--amber); border-radius:7px; padding:12px; font-family:monospace; font-size:11px; color:var(--tx2); line-height:1.7; position:relative; white-space:pre-wrap">{{ codeSamples[codeTab] }}<button class="btn btn-g btn-xs" style="position:absolute; top:8px; right:8px" @click="copyText(codeSamples[codeTab])">📋 复制</button></div>
        </div>
        <template v-if="detailTab === 'comments'">
          <div style="display:flex; gap:8px; margin-bottom:12px">
            <input class="fi" v-model="commentText" placeholder="发表评论..." style="flex:1" @keydown.enter="addComment()" />
            <button class="btn btn-p btn-sm" @click="addComment()">发送</button>
          </div>
          <div v-for="c in d.comments" :key="c.text" style="display:flex; gap:8px; padding:8px 0; border-top:.5px solid var(--bd)">
            <div class="ava a28" :style="{ background: c.color }">{{ c.avatar }}</div>
            <div style="flex:1">
              <div style="font-size:11px; color:var(--tx)"><strong>{{ c.user }}</strong> · {{ c.time }}</div>
              <div style="font-size:12px; color:var(--tx2); margin-top:3px">{{ c.text }}</div>
            </div>
            <div style="font-size:10px; color:var(--tx3)">👍 {{ c.likes }}</div>
          </div>
        </template>
        <div style="display:flex; gap:10px; margin-top:16px">
          <a v-if="d.repoUrl" class="btn btn-p btn-sm" :href="d.repoUrl" target="_blank" rel="noopener">🌍 查看仓库</a>
          <button class="btn btn-g btn-sm" @click="ui.toast('⭐ 已收藏', 'success')">☆ 收藏</button>
          <button class="btn btn-g btn-sm" @click="copyText(currentUrl)">🔗 分享</button>
        </div>
      </template>

      <!-- ══ 数据集详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'dataset' && d">
        <div style="display:flex; gap:14px; margin-bottom:14px">
          <div style="width:60px; height:60px; border-radius:10px; background:var(--s2); display:flex; align-items:center; justify-content:center; font-size:28px; flex-shrink:0">{{ d.icon }}</div>
          <div style="flex:1">
            <div style="font-size:9px; padding:2px 6px; border-radius:3px; background:rgba(74,212,132,.15); color:var(--teal); display:inline-block; margin-bottom:4px">{{ d.category }}</div>
            <div style="font-size:18px; font-weight:600; color:var(--tx)">{{ d.displayName }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-top:2px">{{ d.tagline }}</div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px">
          <div class="ms-card"><div class="ms-num">{{ d.size }}</div><div class="ms-lbl">大小</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.rows }}</div><div class="ms-lbl">条数</div></div>
          <div class="ms-card"><div class="ms-num" style="font-size:12px">{{ d.format }}</div><div class="ms-lbl">格式</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.downloads }}</div><div class="ms-lbl">下载</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.likes?.toLocaleString() }}</div><div class="ms-lbl">点赞</div></div>
          <div class="ms-card"><div class="ms-num" style="font-size:12px">{{ d.license }}</div><div class="ms-lbl">许可证</div></div>
        </div>
        <div style="font-size:12.5px; color:var(--tx2); line-height:1.8; margin-bottom:14px">{{ d.description }}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px">
          <span v-for="tag in d.tags" :key="tag" class="tag">{{ tag }}</span>
        </div>
        <div style="display:flex; gap:10px">
          <button class="btn btn-p btn-sm" @click="ui.toast('开始下载...', 'info')">⬇ 下载数据集</button>
          <button class="btn btn-g btn-sm" @click="ui.toast('⭐ 已收藏', 'success')">☆ 收藏</button>
        </div>
      </template>

      <!-- ══ Skill 详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'skill' && d">
        <div style="display:flex; gap:14px; margin-bottom:14px">
          <div style="width:60px; height:60px; border-radius:10px; background:var(--s2); display:flex; align-items:center; justify-content:center; font-size:28px; flex-shrink:0">{{ d.icon }}</div>
          <div style="flex:1">
            <div style="font-size:9px; padding:2px 6px; border-radius:3px; background:rgba(212,132,74,.15); color:var(--amber); display:inline-block; margin-bottom:4px">{{ d.category }}</div>
            <div style="font-size:18px; font-weight:600; color:var(--tx)">{{ d.displayName }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-top:2px">{{ d.tagline }}</div>
          </div>
        </div>
        <div style="font-size:12.5px; color:var(--tx2); line-height:1.8; margin-bottom:12px">{{ d.description }}</div>
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">能力列表</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px">
          <span v-for="cap in d.capabilities" :key="cap" class="tag" style="background:rgba(74,212,132,.15); color:var(--teal)">✓ {{ cap }}</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px">
          <div class="ms-card"><div class="ms-num">{{ d.downloads }}</div><div class="ms-lbl">安装</div></div>
          <div class="ms-card"><div class="ms-num">{{ d.likes }}</div><div class="ms-lbl">点赞</div></div>
          <div class="ms-card"><div class="ms-num" style="font-size:12px">{{ d.version }}</div><div class="ms-lbl">版本</div></div>
        </div>
        <div style="display:flex; gap:10px">
          <button class="btn btn-p btn-sm" @click="ui.toast('✅ Skill 已安装', 'success')">⬇ 安装 Skill</button>
          <button class="btn btn-g btn-sm" @click="ui.toast('⭐ 已收藏', 'success')">☆ 收藏</button>
        </div>
      </template>

      <!-- ══ MCP 详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'mcp' && d">
        <div style="display:flex; gap:14px; margin-bottom:14px">
          <div style="width:60px; height:60px; border-radius:10px; background:var(--s2); display:flex; align-items:center; justify-content:center; font-size:28px; flex-shrink:0">{{ d.icon }}</div>
          <div style="flex:1">
            <div style="font-size:9px; padding:2px 6px; border-radius:3px; background:rgba(74,132,212,.15); color:var(--blue); display:inline-block; margin-bottom:4px">{{ d.category }}</div>
            <div style="font-size:18px; font-weight:600; color:var(--tx)">{{ d.displayName }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-top:2px">{{ d.tagline }}</div>
          </div>
        </div>
        <div style="font-size:12.5px; color:var(--tx2); line-height:1.8; margin-bottom:12px">{{ d.description }}</div>
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">服务端点</div>
        <div style="background:var(--bg); border-radius:6px; padding:8px 10px; display:flex; align-items:center; justify-content:space-between; margin-bottom:12px">
          <span style="font-family:monospace; font-size:11px; color:var(--al)">{{ d.serverUrl }}</span>
          <button class="btn btn-g btn-xs" @click="copyText(d.serverUrl)">📋</button>
        </div>
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">支持的工具</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px">
          <span v-for="cap in d.capabilities" :key="cap" class="tag" style="background:rgba(74,132,212,.15); color:var(--blue)">{{ cap }}</span>
        </div>
        <div v-if="d.permissions" style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">权限配置</div>
        <div v-if="d.permissions" style="background:var(--s2); border-radius:8px; padding:10px; font-size:11px; color:var(--tx2); line-height:1.6; margin-bottom:14px; white-space:pre-wrap">{{ d.permissions }}</div>
        <div style="display:flex; gap:10px">
          <button class="btn btn-p btn-sm" @click="ui.toast('✅ MCP Server 已添加', 'success')">+ 添加到 Claude</button>
          <button class="btn btn-g btn-sm" @click="copyText(d.serverUrl)">📋 复制端点</button>
        </div>
      </template>

      <!-- ══ 服务详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'svc' && d">
        <div style="display:flex; gap:12px; margin-bottom:14px">
          <div style="width:50px; height:50px; border-radius:10px; background:linear-gradient(135deg,#1a2033,#2a3a55); display:flex; align-items:center; justify-content:center; font-size:24px; flex-shrink:0">{{ d.icon }}</div>
          <div style="flex:1">
            <div style="font-size:16px; font-weight:500; color:var(--tx)">{{ d.displayName }}</div>
            <div style="font-size:12px; color:var(--tx3); margin-top:2px">{{ d.author?.name }} · ⭐{{ d.rating }} · {{ d.completed }} 评价</div>
          </div>
          <div style="font-size:22px; font-weight:700; color:var(--red)">¥{{ d.price }}</div>
        </div>
        <div style="font-size:12px; color:var(--tx2); line-height:1.8; margin-bottom:14px">{{ d.description }}</div>
        <div style="display:flex; gap:10px; margin-bottom:14px">
          <div class="ms-card" style="flex:1; text-align:center"><div class="ms-num" style="color:var(--green)">{{ d.completed }}</div><div class="ms-lbl">已完成</div></div>
          <div class="ms-card" style="flex:1; text-align:center"><div class="ms-num" style="color:var(--al)">{{ d.responseTime }}</div><div class="ms-lbl">响应时间</div></div>
          <div class="ms-card" style="flex:1; text-align:center"><div class="ms-num">⭐{{ d.rating }}</div><div class="ms-lbl">评分</div></div>
        </div>
        <div style="display:flex; gap:7px; margin-bottom:14px">
          <button class="btn btn-p btn-sm" style="flex:1; justify-content:center" @click="ui.toast('✅ 订单已创建，请等待卖家确认', 'success'); ui.closeDetail()">立即购买 ¥{{ d.price }}</button>
          <button class="btn btn-g btn-sm" @click="ui.toast('已打开私聊窗口', 'info')">💬 私聊</button>
        </div>
        <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:8px">💬 评价 ({{ d.reviews?.length || 0 }})</div>
        <div v-for="r in d.reviews" :key="r.user" style="display:flex; gap:8px; padding:8px 0; border-top:.5px solid var(--bd)">
          <div class="ava a28" :style="{ background: r.color }">{{ r.avatar }}</div>
          <div style="flex:1">
            <div style="font-size:11px; color:var(--tx)"><strong>{{ r.user }}</strong> · {{ '⭐'.repeat(r.rating) }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-top:3px">{{ r.text }}</div>
          </div>
          <div style="font-size:10px; color:var(--tx3)">{{ r.time }}</div>
        </div>
      </template>

      <!-- ══ 工具详情 ══ -->
      <template v-if="!loading && ui.detailKind === 'tool' && d">
        <div style="display:flex; gap:14px; margin-bottom:14px">
          <div style="width:120px; height:80px; border-radius:10px; background:var(--s2); display:flex; align-items:center; justify-content:center; flex-shrink:0"><span style="font-size:40px">{{ d.icon }}</span></div>
          <div style="flex:1">
            <div style="font-size:9px; padding:2px 6px; border-radius:3px; background:var(--bld); color:var(--blue); display:inline-block; margin-bottom:4px">{{ d.category }}</div>
            <div style="font-size:18px; font-weight:500; color:var(--tx); margin-bottom:4px">{{ d.name }}</div>
            <div style="font-size:12px; color:var(--tx2); margin-bottom:6px">{{ d.tagline }}</div>
            <div style="display:flex; gap:8px">
              <a class="btn btn-p btn-sm" :href="d.url" target="_blank" rel="noopener">访问官网 ›</a>
              <button class="btn btn-g btn-sm" @click="ui.toast('⭐ 已收藏', 'success')">☆ 收藏</button>
            </div>
          </div>
        </div>
        <div style="display:flex; gap:6px; margin-bottom:14px; border-bottom:.5px solid var(--bd); padding-bottom:10px">
          <span class="pso" :class="{ on: detailTab === 'about' }" @click="detailTab = 'about'">简介</span>
          <span class="pso" :class="{ on: detailTab === 'tutorial' }" @click="detailTab = 'tutorial'">教程</span>
          <span class="pso" :class="{ on: detailTab === 'comments' }" @click="detailTab = 'comments'">评论 ({{ d.comments?.length || 0 }})</span>
        </div>
        <div v-if="detailTab === 'about'">
          <div style="font-size:12.5px; color:var(--tx2); line-height:1.8; margin-bottom:12px">{{ d.description }}</div>
          <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">主要功能</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px">
            <span v-for="f in d.features" :key="f" class="tag" style="background:rgba(74,212,132,.15); color:var(--teal)">✓ {{ f }}</span>
          </div>
          <div style="font-size:12px; color:var(--tx3)">定价：{{ d.pricing }} · ⭐{{ d.stars }} ({{ d.reviews?.toLocaleString() || 0 }} 评价)</div>
        </div>
        <div v-if="detailTab === 'tutorial'" style="font-size:12px; color:var(--tx2); line-height:1.8; white-space:pre-wrap">{{ d.tutorial }}</div>
        <template v-if="detailTab === 'comments'">
          <div style="display:flex; gap:8px; margin-bottom:12px">
            <input class="fi" v-model="commentText" placeholder="发表评论..." style="flex:1" @keydown.enter="addComment()" />
            <button class="btn btn-p btn-sm" @click="addComment()">发送</button>
          </div>
          <div v-for="c in d.comments" :key="c.text" style="display:flex; gap:8px; padding:8px 0; border-top:.5px solid var(--bd)">
            <div class="ava a28" :style="{ background: c.color }">{{ c.avatar }}</div>
            <div style="flex:1">
              <div style="font-size:11px; color:var(--tx)"><strong>{{ c.user }}</strong> · {{ c.time }}</div>
              <div style="font-size:12px; color:var(--tx2); margin-top:3px">{{ c.text }}</div>
            </div>
            <div style="font-size:10px; color:var(--tx3)">👍 {{ c.likes }}</div>
          </div>
        </template>
      </template>

      <!-- ══ 无数据 ══ -->
      <template v-if="!loading && !d">
        <div style="padding:40px; text-align:center; color:var(--tx3)">无法加载资源详情</div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ms-card { background: var(--s2); border-radius: 8px; padding: 10px; text-align: center; }
.ms-num { font-size: 16px; font-weight: 600; color: var(--tx); }
.ms-lbl { font-size: 10px; color: var(--tx3); margin-top: 2px; }
.pso { padding: 5px 12px; border-radius: 6px; font-size: 12px; color: var(--tx2); cursor: pointer; transition: all .12s; }
.pso.on { background: var(--ad); color: var(--al); }
.pso:hover { color: var(--tx); }
</style>
