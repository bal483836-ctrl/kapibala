<!-- 中文：AI 工具市场视图。展示工具分类、详情、评论、收藏等。 -->
<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ToolApi, SiteConfigApi } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { trackEvent } from '@/lib/track'
import type { Tool as ApiTool, ToolReviewItem as ApiToolReviewItem } from '@/types'

const ui = useUiStore()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

type ToolFeature = { icon: string; label: string }
type ToolPlan = { name: string; price: string; desc: string; highlight?: boolean }
type ToolFaq = { q: string; a: string }
type ToolSimilar = { id: string; icon: string; name: string; rating: string; saves: string }
type ToolLink = { icon: string; label: string; url?: string }
type ToolArticle = {
  title: string
  author: string
  age: string
  tags: string[]
  likes: string
  comments: string
  views: string
  desc?: string
}
type ToolVideo = {
  title: string
  duration: string
  views: string
  rewards: string
  likes: string
  gradient: string
}
type ToolReview = {
  id?: string
  name: string
  avatarText: string
  avatarBg: string
  stars: number
  time: string
  text: string
  likes: number
  replies: number
  editable?: boolean
}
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
  introHeading: string
  introParagraphs: string[]
  features: ToolFeature[]
  featureBullets: string[]
  plans: ToolPlan[]
  usageSections: Array<{ title: string; body: string }>
  codeExample: string
  faqItems: ToolFaq[]
  similar: ToolSimilar[]
  quickLinks: ToolLink[]
  articles: ToolArticle[]
  videos: ToolVideo[]
  reviewCount: number
  ratingBreakdown: Array<{ stars: number; count: number }>
  reviewsList: ToolReview[]
  url?: string
}

const toolDb: Record<string, ToolView> = {
  chatgpt: {
    id: 'chatgpt',
    icon: '🤖',
    iconBg: 'rgba(16,163,127,.15)',
    name: 'ChatGPT',
    category: '文本生成',
    desc: 'OpenAI 旗舰对话模型，支持多模态输入与复杂任务协同。',
    pricing: 'Freemium',
    pricingBg: 'var(--bld)',
    pricingColor: 'var(--blue)',
    saves: '12.4k',
    rating: '4.8',
    tagline: '多模态全能助手，适合通用对话、创作、代码与工作流编排。',
    introHeading: 'ChatGPT 是什么',
    introParagraphs: [
      'ChatGPT 是 OpenAI 推出的通用型 AI 助手，支持文本、图像、语音等多模态交互，能够覆盖问答、创作、分析、编程和办公自动化等高频场景。',
      '在 Kapibala 的工具聚合视图中，ChatGPT 更适合作为通用入口工具，既能快速验证想法，也适合连接更复杂的工作流和外部工具。'
    ],
    features: [
      { icon: '💬', label: '智能对话' },
      { icon: '🧠', label: '复杂推理' },
      { icon: '💻', label: '代码生成' },
      { icon: '📝', label: '文案写作' },
      { icon: '🖼️', label: '图像理解' },
      { icon: '🌐', label: '多语言' }
    ],
    featureBullets: [
      '多轮上下文理解稳定，适合通用知识问答与办公场景。',
      '支持代码解释、重构、单测补全与技术文档撰写。',
      '多模态输入能力成熟，适合图文混合工作流。',
      '生态丰富，便于与第三方 API、自动化平台和 Agent 工具链集成。'
    ],
    plans: [
      { name: '免费版', price: '¥0', desc: '基础模型访问\n适合轻量体验\n支持网页端' },
      { name: 'Plus', price: '$20/月', desc: '更高模型权限\n优先响应\n多模态能力', highlight: true },
      { name: 'Team', price: '$25/人/月', desc: '团队工作区\n管理权限\n协作增强' }
    ],
    usageSections: [
      { title: '方法1：网页端', body: '访问 chatgpt.com 即可开始对话，适合内容生成、研究问答、代码讨论与日常效率场景。' },
      { title: '方法2：API 调用', body: '通过 OpenAI SDK 或兼容 SDK 快速接入业务系统，适合客服、分析和自动化 Agent。' }
    ],
    codeExample: `from openai import OpenAI\nclient = OpenAI(api_key="sk-...")\nresp = client.chat.completions.create(\n  model="gpt-4o",\n  messages=[{"role": "user", "content": "你好，帮我写一个项目计划"}]\n)\nprint(resp.choices[0].message.content)`,
    faqItems: [
      { q: 'ChatGPT 免费版和付费版有什么区别？', a: '付费版通常拥有更高等级模型、更稳定的响应速度以及更完整的多模态能力，适合生产环境和重度使用。' },
      { q: '适合企业接入吗？', a: '适合。其 API 生态成熟，适合客服、知识库检索、文档生成、代码辅助和内部工具编排。' },
      { q: '支持中文吗？', a: '支持中文，并且在中英双语、多语言翻译、文案润色等场景有较强表现。' }
    ],
    similar: [
      { id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' },
      { id: 'claude', icon: '🟠', name: 'Claude', rating: '4.9', saves: '7.8k' },
      { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.7', saves: '5.1k' }
    ],
    quickLinks: [
      { icon: '🌐', label: '官方网站', url: 'https://chatgpt.com' },
      { icon: '💻', label: 'API 平台', url: 'https://platform.openai.com' },
      { icon: '📖', label: 'API 文档', url: 'https://platform.openai.com/docs' },
      { icon: '📄', label: '模型说明', url: 'https://platform.openai.com/docs/models' }
    ],
    articles: [
      { title: '从提示词到工作流：ChatGPT 实战指南', author: 'agent_builder', age: '1天前', tags: ['Prompt', 'Workflow'], likes: '2.4k', comments: '186', views: '8.9k' },
      { title: '用 ChatGPT 提升研发效率的 10 个技巧', author: 'eng_notes', age: '3天前', tags: ['研发', '效率'], likes: '1.3k', comments: '92', views: '5.1k' }
    ],
    videos: [
      { title: 'ChatGPT 快速入门：从对话到自动化', duration: '12:18', views: '4.8k', rewards: '136', likes: '521', gradient: 'linear-gradient(135deg,#24304a,#1f2a3d)' },
      { title: '如何把 ChatGPT 接进自己的产品', duration: '09:42', views: '3.2k', rewards: '91', likes: '417', gradient: 'linear-gradient(135deg,#1f3a2a,#17311f)' }
    ],
    reviewCount: 124,
    ratingBreakdown: [
      { stars: 5, count: 101 },
      { stars: 4, count: 17 },
      { stars: 3, count: 5 },
      { stars: 2, count: 1 },
      { stars: 1, count: 0 }
    ],
    reviewsList: [
      { name: 'agent_writer', avatarText: 'A', avatarBg: 'var(--ad)', stars: 5, time: '1天前', text: '写作、梳理提纲和改稿效率非常高，适合作为通用型主力工具。', likes: 31, replies: 4 },
      { name: 'pm_daily', avatarText: 'P', avatarBg: 'var(--bld)', stars: 4, time: '4天前', text: '适合原型梳理和需求拆解，但复杂行业知识最好配合自有资料使用。', likes: 18, replies: 2 }
    ],
    url: 'https://chatgpt.com'
  },
  deepseek: {
    id: 'deepseek',
    icon: '🧠',
    iconBg: 'rgba(212,132,74,.12)',
    name: 'DeepSeek',
    category: '文本生成',
    desc: '官方 API 兼容 OpenAI，128K 上下文，输入输出成本低。',
    pricing: 'Freemium',
    pricingBg: 'var(--bld)',
    pricingColor: 'var(--blue)',
    saves: '9.2k',
    rating: '4.9',
    tagline: '官方 API 兼容 OpenAI，128K 上下文，输入输出成本低。',
    introHeading: 'DeepSeek 是什么',
    introParagraphs: [
      'DeepSeek 是深度求索推出的大语言模型与应用生态。当前官方 API 文档显示，`deepseek-chat` 与 `deepseek-reasoner` 对应 DeepSeek-V3.2，提供 128K 上下文窗口，并分别覆盖非思维模式与思维模式。',
      '从接入方式看，DeepSeek API 直接兼容 OpenAI API 格式，开发者可以继续沿用 OpenAI SDK，只需替换 `base_url` 即可完成调用。这使它在低成本接入、研发验证和自动化工作流里具有很强实用性。'
    ],
    features: [
      { icon: '💬', label: '智能对话' },
      { icon: '💻', label: '代码生成' },
      { icon: '📝', label: '文案写作' },
      { icon: '🔍', label: '知识问答' },
      { icon: '🧮', label: '数学推理' },
      { icon: '🌐', label: '多语言' }
    ],
    featureBullets: [
      'OpenAI 兼容：官方文档明确支持 OpenAI SDK 与兼容 OpenAI API 的软件接入。',
      '128K 上下文：`deepseek-chat` 与 `deepseek-reasoner` 都提供 128K context length。',
      'Tool Calls / JSON Output：公开文档已列出 Tool Calls、Json Output 等能力。',
      'Thinking Mode：`deepseek-reasoner` 适合更长推理链和复杂任务。',
      '成本低：官方公开定价中，输入与输出价格明显偏低，适合高频调用场景。',
      '工程友好：支持 `https://api.deepseek.com` 与兼容形式的 `/v1` base_url。'
    ],
    plans: [
      { name: '网页端', price: '免费体验', desc: '官方网页 / APP\n适合快速试用\n具体额度以官网为准' },
      { name: 'API', price: '$0.28 / $0.42', desc: '1M 输入 cache miss\n1M 输出 tokens\n128K 上下文', highlight: true },
      { name: 'Reasoner', price: '32K 默认输出', desc: 'Thinking Mode\n最大输出 64K\n适合复杂推理' }
    ],
    usageSections: [
      { title: '方法1：网页端', body: '访问 DeepSeek 官方网页端即可直接体验对话能力，适合先试用模型效果和中文交互表现。' },
      { title: '方法2：API 调用', body: '官方文档说明其 API 兼容 OpenAI 格式，推荐 base_url 为 https://api.deepseek.com，也可使用兼容形式 https://api.deepseek.com/v1。' },
      { title: '方法3：模型选择', body: '`deepseek-chat` 对应 Non-thinking Mode，`deepseek-reasoner` 对应 Thinking Mode；二者均为 128K 上下文。' }
    ],
    codeExample: `from openai import OpenAI\n\nclient = OpenAI(\n  api_key="YOUR_DEEPSEEK_API_KEY",\n  base_url="https://api.deepseek.com"\n)\n\nresponse = client.chat.completions.create(\n  model="deepseek-chat",\n  messages=[\n    {"role": "system", "content": "You are a helpful assistant."},\n    {"role": "user", "content": "Hello!"}\n  ],\n  stream=False\n)\n\nprint(response.choices[0].message.content)`,
    faqItems: [
      { q: 'DeepSeek 是免费的吗？', a: '官方网页端可以直接体验；API 部分则按 token 计费。当前公开定价页列出了 cache hit、cache miss 与 output token 的价格，实际费率应以官方定价页实时信息为准。' },
      { q: '如何接入 DeepSeek API？', a: '最直接的方式是继续使用 OpenAI SDK，然后把 base_url 改成 `https://api.deepseek.com`。官方文档也说明可以使用兼容形式的 `/v1` 地址。' },
      { q: 'deepseek-chat 和 deepseek-reasoner 有什么区别？', a: '`deepseek-chat` 是 Non-thinking Mode，默认最大输出更短，适合普通生成和对话；`deepseek-reasoner` 是 Thinking Mode，默认 32K、最大 64K 输出，更适合复杂推理任务。' },
      { q: '支持函数调用和结构化输出吗？', a: '官方定价与能力表已列出 Json Output、Tool Calls、Chat Prefix Completion 等能力，其中 FIM Completion 仅在 `deepseek-chat` 上可用。' }
    ],
    similar: [
      { id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' },
      { id: 'claude', icon: '🟠', name: 'Claude', rating: '4.9', saves: '7.8k' },
      { id: 'qwen', icon: '🌐', name: 'Qwen', rating: '4.7', saves: '3.2k' },
      { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.7', saves: '5.1k' }
    ],
    quickLinks: [
      { icon: '🌐', label: '官方网站', url: 'https://www.deepseek.com' },
      { icon: '💻', label: '开发平台', url: 'https://platform.deepseek.com' },
      { icon: '📖', label: 'API 文档', url: 'https://api-docs.deepseek.com' },
      { icon: '📄', label: '模型定价', url: 'https://api-docs.deepseek.com/quick_start/pricing' }
    ],
    articles: [
      { title: '从零实现 LLaMA3 架构：GQA 深度解析', author: 'deeplearner_zh', age: '2天前', tags: ['LLM', 'Attention'], likes: '2.4k', comments: '126', views: '891', desc: '本文从数学推导出发，逐步实现 GQA 机制，包含代码与性能对比，适合深入理解 Transformer 架构的开发者。' },
      { title: 'DeepSeek API 实战：构建智能客服系统', author: 'ml_engineer_pro', age: '5天前', tags: ['DeepSeek', 'RAG', '实战'], likes: '1.8k', comments: '87', views: '542', desc: '手把手用 DeepSeek API 构建生产级智能客服，覆盖多轮对话、知识库检索和意图识别等关键环节。' },
      { title: 'DeepSeek vs GPT-4o：全方位性能对比测评', author: 'ai_ops_daily', age: '1周前', tags: ['评测', 'Benchmark'], likes: '3.1k', comments: '203', views: '1.2k', desc: '在代码、数学、推理和中文理解等多个维度，对比 DeepSeek 与 GPT-4o 的实际表现。' }
    ],
    videos: [
      { title: 'DeepSeek API 快速入门：从零开始搭建 AI 应用', duration: '16:21', views: '3.8k', rewards: '156', likes: '423', gradient: 'linear-gradient(135deg,#27304d,#1e2742)' },
      { title: 'MCP 协议入门：5 分钟搞懂 AI 工具链', duration: '08:45', views: '2.4k', rewards: '87', likes: '289', gradient: 'linear-gradient(135deg,#0d3b1b,#133b1d)' }
    ],
    reviewCount: 156,
    ratingBreakdown: [
      { stars: 5, count: 137 },
      { stars: 4, count: 14 },
      { stars: 3, count: 5 },
      { stars: 2, count: 0 },
      { stars: 1, count: 0 }
    ],
    reviewsList: [
      { name: 'ai_enthusiast', avatarText: 'A', avatarBg: 'var(--ad)', stars: 5, time: '1天前', text: 'API 速度很快，价格也很友好，已经可以覆盖大量研发和自动化场景。代码生成能力尤其强，复杂逻辑也能给出比较完整的草稿。', likes: 45, replies: 8 },
      { name: 'coder_pro', avatarText: 'C', avatarBg: 'var(--pld)', stars: 5, time: '3天前', text: '用来写 Python 和 TypeScript 很顺手，尤其适合作为低成本的编码与推理工具。', likes: 23, replies: 3 },
      { name: 'nlp_student', avatarText: 'N', avatarBg: 'var(--bld)', stars: 4, time: '1周前', text: '中文理解能力很强，但涉及关键业务时仍建议配合人工校验。整体而言性价比非常高。', likes: 12, replies: 1 }
    ],
    url: 'https://platform.deepseek.com'
  },
  claude: {
    id: 'claude',
    icon: '🟠',
    iconBg: 'rgba(212,132,74,.15)',
    name: 'Claude',
    category: '文本生成',
    desc: '长文本与写作体验优秀，适合文档处理与高质量表达。',
    pricing: 'Freemium',
    pricingBg: 'var(--bld)',
    pricingColor: 'var(--blue)',
    saves: '7.8k',
    rating: '4.9',
    tagline: '擅长长文理解、总结和高质量文本表达的对话式 AI 工具。',
    introHeading: 'Claude 是什么',
    introParagraphs: [
      'Claude 更偏向长文本处理和稳健表达场景，适合文档阅读、长文改写、规范生成和知识整理。',
      '对于需要结构化输出、严谨语气和大量上下文输入的使用者，Claude 通常会带来较稳定体验。'
    ],
    features: [
      { icon: '📚', label: '长文处理' },
      { icon: '📝', label: '高质量写作' },
      { icon: '🧾', label: '规范整理' },
      { icon: '💬', label: '多轮问答' },
      { icon: '🔍', label: '资料总结' },
      { icon: '🌐', label: '双语表达' }
    ],
    featureBullets: [
      '适合合同、方案、报告等长文阅读与整理。',
      '输出语气更平滑，适合正式文本润色。',
      '对结构化说明、执行 SOP 和规范文档支持较好。',
      '适合作为写作和知识整理主力工具。'
    ],
    plans: [
      { name: '免费版', price: '¥0', desc: '基础对话能力\n轻量试用\n网页端可用' },
      { name: 'Pro', price: '$20/月', desc: '长上下文\n更高额度\n优先响应', highlight: true },
      { name: 'Team', price: '定制', desc: '团队空间\n权限管理\n企业支持' }
    ],
    usageSections: [
      { title: '方法1：网页端', body: '适合直接进行文档阅读、写作和总结任务。' },
      { title: '方法2：业务接入', body: '可用于长文本解析、政策文档问答和内部知识整理系统。' }
    ],
    codeExample: `# Claude API example\nimport requests\nprint("Use Claude for long-context workflows")`,
    faqItems: [
      { q: 'Claude 适合什么场景？', a: '适合文档处理、写作润色、长上下文阅读、制度整理等对表达质量要求较高的场景。' },
      { q: '是否适合研发使用？', a: '适合，但更偏文档、说明和架构推理场景，纯代码体验常与其他模型配合使用。' }
    ],
    similar: [
      { id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' },
      { id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' },
      { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.7', saves: '5.1k' }
    ],
    quickLinks: [
      { icon: '🌐', label: '官方网站', url: 'https://claude.ai' },
      { icon: '💻', label: '开发平台', url: 'https://console.anthropic.com' },
      { icon: '📖', label: 'API 文档', url: 'https://docs.anthropic.com' },
      { icon: '📄', label: '最佳实践', url: 'https://docs.anthropic.com/en/docs/build-with-claude/prompt-engineering/overview' }
    ],
    articles: [
      { title: 'Claude 长上下文实践经验整理', author: 'policy_reader', age: '2天前', tags: ['长文', '总结'], likes: '948', comments: '78', views: '2.1k' }
    ],
    videos: [
      { title: '用 Claude 做长文分析工作流', duration: '11:35', views: '2.6k', rewards: '65', likes: '201', gradient: 'linear-gradient(135deg,#362615,#25170d)' }
    ],
    reviewCount: 82,
    ratingBreakdown: [
      { stars: 5, count: 63 },
      { stars: 4, count: 14 },
      { stars: 3, count: 4 },
      { stars: 2, count: 1 },
      { stars: 1, count: 0 }
    ],
    reviewsList: [
      { name: 'doc_master', avatarText: 'D', avatarBg: 'var(--bld)', stars: 5, time: '2天前', text: '适合读政策、合同和长报告，结构化总结很稳。', likes: 14, replies: 1 }
    ],
    url: 'https://claude.ai'
  },
  gemini: {
    id: 'gemini',
    icon: '💎',
    iconBg: 'rgba(90,159,212,.15)',
    name: 'Gemini',
    category: '多模态',
    desc: '谷歌多模态工具，搜索、文档和生态协同能力强。',
    pricing: 'Freemium',
    pricingBg: 'var(--bld)',
    pricingColor: 'var(--blue)',
    saves: '5.1k',
    rating: '4.7',
    tagline: '适合多模态理解、搜索增强和 Google 生态协同场景。',
    introHeading: 'Gemini 是什么',
    introParagraphs: [
      'Gemini 适合多模态输入、资料检索和生产力工具协同场景。',
      '如果你依赖 Google 生态或重视搜索增强，Gemini 是一个值得长期观察的选项。'
    ],
    features: [
      { icon: '🖼️', label: '图像理解' },
      { icon: '🔍', label: '搜索增强' },
      { icon: '🧠', label: '多模态推理' },
      { icon: '📝', label: '内容生成' },
      { icon: '📊', label: '信息整理' },
      { icon: '🌐', label: '云端协同' }
    ],
    featureBullets: [
      '适合图文混合理解任务。',
      '搜索增强和网页信息整理能力突出。',
      '适合连接云文档、搜索和生产力流程。'
    ],
    plans: [
      { name: '基础版', price: '¥0', desc: '轻量体验\n基础调用\n适合试用' },
      { name: 'Advanced', price: '订阅制', desc: '更强模型\n更高额度\n多模态增强', highlight: true },
      { name: 'Workspace', price: '定制', desc: '团队协同\n工作区集成\n管理能力' }
    ],
    usageSections: [
      { title: '方法1：网页端', body: '适合搜索增强、整理资料和图像理解。' },
      { title: '方法2：生态集成', body: '适合与文档、云端工作区和企业流程结合。' }
    ],
    codeExample: `# Gemini example\nprint("Use Gemini for multimodal workflows")`,
    faqItems: [
      { q: 'Gemini 的优势是什么？', a: '多模态和搜索增强是其关键优势，适合资料搜集与图文协同场景。' }
    ],
    similar: [
      { id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' },
      { id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' },
      { id: 'qwen', icon: '🌐', name: 'Qwen', rating: '4.7', saves: '3.2k' }
    ],
    quickLinks: [
      { icon: '🌐', label: '官方网站', url: 'https://gemini.google.com' },
      { icon: '💻', label: '开发者平台', url: 'https://ai.google.dev' },
      { icon: '📖', label: 'API 文档', url: 'https://ai.google.dev/docs' },
      { icon: '📄', label: '模型概览', url: 'https://deepmind.google/technologies/gemini/' }
    ],
    articles: [
      { title: 'Gemini 在图文搜索场景中的实践', author: 'search_lab', age: '3天前', tags: ['搜索', '多模态'], likes: '632', comments: '41', views: '1.8k' }
    ],
    videos: [
      { title: 'Gemini 多模态工作流入门', duration: '10:05', views: '1.9k', rewards: '54', likes: '187', gradient: 'linear-gradient(135deg,#223b5a,#1b2f44)' }
    ],
    reviewCount: 64,
    ratingBreakdown: [
      { stars: 5, count: 41 },
      { stars: 4, count: 17 },
      { stars: 3, count: 5 },
      { stars: 2, count: 1 },
      { stars: 1, count: 0 }
    ],
    reviewsList: [
      { name: 'vision_ops', avatarText: 'V', avatarBg: 'var(--gd)', stars: 4, time: '5天前', text: '图文理解不错，适合做搜索与资料协同。', likes: 9, replies: 1 }
    ],
    url: 'https://gemini.google.com'
  },
  qwen: {
    id: 'qwen',
    icon: '🌐',
    iconBg: 'rgba(61,184,154,.14)',
    name: 'Qwen',
    category: '文本生成',
    desc: '阿里系大模型工具，适合中文应用和企业场景。',
    pricing: 'Freemium',
    pricingBg: 'var(--bld)',
    pricingColor: 'var(--blue)',
    saves: '3.2k',
    rating: '4.7',
    tagline: '在中文理解、企业接入与开源生态方面具有稳定表现。',
    introHeading: 'Qwen 是什么',
    introParagraphs: [
      'Qwen 更偏向中文与企业应用场景，适合工作台、知识库问答和业务接入。',
      '如果你的重点是中文交互、国产云生态或企业内用场景，Qwen 是一个稳定选项。'
    ],
    features: [
      { icon: '💬', label: '中文问答' },
      { icon: '🧾', label: '企业应用' },
      { icon: '💻', label: '代码支持' },
      { icon: '📚', label: '知识整理' },
      { icon: '🌐', label: '云生态' },
      { icon: '🔧', label: '可扩展' }
    ],
    featureBullets: [
      '中文场景表现稳定。',
      '适合企业知识库、客服与内部平台接入。',
      '开源生态和云服务支持较完善。'
    ],
    plans: [
      { name: '基础版', price: '¥0', desc: '基础体验\n轻量调用\n适合试用' },
      { name: '专业版', price: '按量计费', desc: '更高额度\nAPI 接入\n企业友好', highlight: true },
      { name: '私有化', price: '定制', desc: '部署支持\n安全合规\n专属方案' }
    ],
    usageSections: [
      { title: '方法1：控制台体验', body: '适合快速试用中文问答、写作和资料整理。' },
      { title: '方法2：企业接入', body: '适合通过 API 或云产品接入内部应用。' }
    ],
    codeExample: `# Qwen example\nprint("Use Qwen in Chinese enterprise workflows")`,
    faqItems: [
      { q: 'Qwen 适合什么团队？', a: '适合偏中文、偏企业内部工具和云生态接入的团队。' }
    ],
    similar: [
      { id: 'deepseek', icon: '🧠', name: 'DeepSeek', rating: '4.9', saves: '9.2k' },
      { id: 'chatgpt', icon: '🤖', name: 'ChatGPT', rating: '4.8', saves: '12.4k' },
      { id: 'gemini', icon: '💎', name: 'Gemini', rating: '4.7', saves: '5.1k' }
    ],
    quickLinks: [
      { icon: '🌐', label: '官方网站', url: 'https://tongyi.aliyun.com' },
      { icon: '💻', label: '模型平台', url: 'https://help.aliyun.com/zh/model-studio/' },
      { icon: '📖', label: 'API 文档', url: 'https://help.aliyun.com/zh/model-studio/api-reference/' },
      { icon: '📄', label: '模型介绍', url: 'https://qianwenlm.github.io/' }
    ],
    articles: [
      { title: 'Qwen 在中文知识库中的应用实践', author: 'cn_ai_team', age: '4天前', tags: ['中文', '知识库'], likes: '421', comments: '38', views: '1.3k' }
    ],
    videos: [
      { title: 'Qwen 企业接入流程概览', duration: '07:58', views: '1.2k', rewards: '36', likes: '112', gradient: 'linear-gradient(135deg,#103347,#0f2533)' }
    ],
    reviewCount: 48,
    ratingBreakdown: [
      { stars: 5, count: 29 },
      { stars: 4, count: 14 },
      { stars: 3, count: 4 },
      { stars: 2, count: 1 },
      { stars: 1, count: 0 }
    ],
    reviewsList: [
      { name: 'cn_builder', avatarText: 'Q', avatarBg: 'var(--td)', stars: 4, time: '6天前', text: '中文场景很顺手，适合企业知识和内部问答。', likes: 8, replies: 0 }
    ],
    url: 'https://tongyi.aliyun.com'
  }
}

const fallbackCards: ToolCard[] = Object.values(toolDb).map(({ tagline, introHeading, introParagraphs, features, featureBullets, plans, usageSections, codeExample, faqItems, similar, quickLinks, articles, videos, reviewCount, ratingBreakdown, reviewsList, url, ...card }) => card)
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
const detailScrollEl = ref<HTMLElement | null>(null)
const headerCollapsed = ref(false)
const reviewSubmitting = ref(false)

const featureIcons = ['💬', '💻', '📝', '🔍', '🧠', '⚙️', '🌐', '📊', '🎨', '🧪']
const reviewAvatarPalette = ['var(--ad)', 'var(--bld)', 'var(--pld)', 'var(--gd)', 'var(--td)']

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
  if (seed.includes('qwen') || seed.includes('通义')) return '🌐'
  if (seed.includes('claude')) return '🟠'
  return '🧠'
}

function iconBg(icon: string) {
  return ({
    '🤖': 'rgba(16,163,127,.15)',
    '🧠': 'rgba(212,132,74,.12)',
    '✦': 'var(--ad)',
    '⌨️': 'rgba(90,159,212,.15)',
    '🔍': 'rgba(16,185,129,.15)',
    '🔊': 'rgba(50,180,120,.15)',
    '🎬': 'rgba(180,50,200,.15)',
    '🌐': 'rgba(61,184,154,.14)',
    '🟠': 'rgba(212,132,74,.15)',
    '💎': 'rgba(90,159,212,.15)'
  } as Record<string, string>)[icon] || 'var(--s2)'
}

function buildFeatures(tool: ApiTool): ToolFeature[] {
  const source = tool.tags?.length ? tool.tags.slice(0, 6) : ['智能对话', '多语言', '文档处理', '工作流', '生成能力', '知识辅助']
  return source.map((label, index) => ({ icon: featureIcons[index % featureIcons.length], label }))
}

function buildFeatureBullets(tool: ApiTool) {
  const source = tool.tags?.length ? tool.tags.slice(0, 5) : ['智能对话', '内容生成', '工作流辅助', '知识问答']
  return source.map((label) => `${label}：适合在 ${tool.category || 'AI 工具'} 场景中快速落地使用。`)
}

function buildFaq(tool: ApiTool): ToolFaq[] {
  return [
    { q: `${tool.name} 适合哪些使用场景？`, a: `${tool.name} 当前主要面向 ${tool.category} 相关场景，可用于团队生产、原型验证与个人效率提升。` },
    { q: `${tool.name} 是否支持商业使用？`, a: '具体商业授权以官方条款为准。当前页面展示的是平台聚合信息，建议在使用前确认官网价格、协议与 SLA。' },
    { q: `如何快速上手 ${tool.name}？`, a: '建议先访问官网了解功能边界，再结合平台里的教程、视频与评论区经验进行试用。' }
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
  const pool = toolItems.value.length ? toolItems.value.filter(item => item.id !== tool.id).slice(0, 4) : Object.values(toolDb).filter(item => item.id !== tool.slug).slice(0, 4) as unknown as ApiTool[]
  return pool.map(item => ({
    id: item.id || item.slug,
    icon: toolDb[item.slug]?.icon || iconForTool(item),
    name: item.name,
    rating: (Number(item.rewardAmount || 0) > 0 ? Math.min(5, 4.5 + Number(item.rewardsCount || 0) / 1000) : 4.7).toFixed(1),
    saves: formatCompact(item.stars || item.rewardsCount || 0)
  }))
}

function buildCodeExample(tool: ApiTool) {
  return `# ${tool.name}\n# ${tool.tagline || tool.description}\nimport requests\n\nresp = requests.get("${tool.url}")\nprint(resp.status_code)`
}

function buildQuickLinks(tool: ApiTool): ToolLink[] {
  return [
    { icon: '🌐', label: '官方网站', url: tool.url },
    { icon: '💻', label: '产品主页', url: tool.url },
    { icon: '📖', label: '使用文档', url: tool.url },
    { icon: '📄', label: '相关资料', url: tool.url }
  ]
}

function buildArticles(tool: ApiTool): ToolArticle[] {
  return [
    {
      title: `${tool.name} 上手指南：从入门到工作流`,
      author: 'kapibala_editor',
      age: '2天前',
      tags: [tool.category, '入门'],
      likes: '628',
      comments: '48',
      views: '2.3k',
      desc: `${tool.name} 的入门路径、典型使用方式和常见误区整理，适合第一次接触这类工具的用户。`
    },
    {
      title: `如何把 ${tool.name} 接入真实业务场景`,
      author: 'builder_notes',
      age: '5天前',
      tags: ['实战', '效率'],
      likes: '413',
      comments: '31',
      views: '1.4k',
      desc: `围绕 ${tool.name} 的 API 或工作流接口，拆解从试用到接进业务系统的关键步骤。`
    }
  ]
}

function buildVideos(tool: ApiTool): ToolVideo[] {
  return [
    { title: `${tool.name} 快速入门：从零开始上手`, duration: '10:24', views: '2.1k', rewards: '73', likes: '261', gradient: 'linear-gradient(135deg,#27304d,#1d2437)' },
    { title: `${tool.name} 真实项目接入思路`, duration: '08:36', views: '1.4k', rewards: '41', likes: '188', gradient: 'linear-gradient(135deg,#17391f,#112918)' }
  ]
}

function formatReviewTime(value?: string) {
  if (!value) return '刚刚'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '刚刚'
  const diff = Date.now() - date.getTime()
  const day = 24 * 60 * 60 * 1000
  if (diff < 60 * 60 * 1000) return '1小时内'
  if (diff < day) return `${Math.max(1, Math.round(diff / (60 * 60 * 1000)))}小时前`
  if (diff < day * 7) return `${Math.max(1, Math.round(diff / day))}天前`
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function buildReviewFromApi(review: ApiToolReviewItem, index: number): ToolReview {
  const displayName = review.author || `用户${index + 1}`
  return {
    id: review.id,
    name: displayName,
    avatarText: displayName.slice(0, 1).toUpperCase(),
    avatarBg: reviewAvatarPalette[index % reviewAvatarPalette.length],
    stars: Number(review.rating || 0),
    time: formatReviewTime(review.createdAt),
    text: review.content || '该用户暂未留下更多文字评价。',
    likes: 0,
    replies: 0,
    editable: review.editable
  }
}

function buildReviews(tool: ApiTool): ToolReview[] {
  if (Array.isArray(tool.reviewsList) && tool.reviewsList.length) {
    return tool.reviewsList.map((item, index) => buildReviewFromApi(item, index))
  }
  const initials = (tool.name || 'T').slice(0, 1).toUpperCase()
  return [
    {
      id: `${tool.id}-fallback-review`,
      name: `${tool.slug || 'tool'}_user`,
      avatarText: initials,
      avatarBg: reviewAvatarPalette[0],
      stars: 5,
      time: '2天前',
      text: `${tool.name} 的上手门槛不高，适合快速体验 ${tool.category} 场景，整体体验比较稳定。`,
      likes: 12,
      replies: 1
    }
  ]
}

function buildRatingBreakdown(total: number) {
  if (!total) return [{ stars: 5, count: 0 }, { stars: 4, count: 0 }, { stars: 3, count: 0 }, { stars: 2, count: 0 }, { stars: 1, count: 0 }]
  return [
    { stars: 5, count: Math.max(1, Math.round(total * 0.78)) },
    { stars: 4, count: Math.max(0, Math.round(total * 0.14)) },
    { stars: 3, count: Math.max(0, Math.round(total * 0.06)) },
    { stars: 2, count: Math.max(0, Math.round(total * 0.02)) },
    { stars: 1, count: 0 }
  ]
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
  const reviewCount = Number(tool.reviewSummary?.total ?? tool.reviews ?? preset?.reviewCount ?? 86)
  return {
    ...card,
    rating: Number(tool.reviewSummary?.average || card.rating || preset?.rating || 4.7).toFixed(1),
    tagline: tool.tagline || preset?.tagline || tool.description,
    introHeading: preset?.introHeading || `${tool.name} 是什么`,
    introParagraphs: preset?.introParagraphs || [
      `${tool.name} 是一款面向 ${tool.category || 'AI'} 场景的工具，当前页面展示的是平台聚合后的结构化信息。`,
      `${tool.name} 在 Kapibala 中主要承担工具发现、对比、收藏与经验沉淀的作用，便于用户快速判断是否适合自己的工作流。`
    ],
    features: preset?.features || buildFeatures(tool),
    featureBullets: preset?.featureBullets || buildFeatureBullets(tool),
    plans: preset?.plans || buildPlans(tool),
    usageSections: preset?.usageSections || [
      { title: '方法1：网页端', body: `访问 ${tool.url} 即可体验 ${tool.name} 的核心能力。` },
      { title: '方法2：业务接入', body: `若 ${tool.name} 提供开发接口，可用于脚本、工作流或业务系统中。` }
    ],
    codeExample: preset?.codeExample || buildCodeExample(tool),
    faqItems: preset?.faqItems || buildFaq(tool),
    similar: preset?.similar || buildSimilar(tool),
    quickLinks: preset?.quickLinks || buildQuickLinks(tool),
    articles: preset?.articles || buildArticles(tool),
    videos: preset?.videos || buildVideos(tool),
    reviewCount,
    ratingBreakdown: tool.reviewSummary?.breakdown?.length ? tool.reviewSummary.breakdown : (preset?.ratingBreakdown || buildRatingBreakdown(reviewCount)),
    reviewsList: buildReviews(tool),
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
const ratingMax = computed(() => {
  if (!currentTool.value) return 1
  return Math.max(...currentTool.value.ratingBreakdown.map(item => item.count), 1)
})

/* ---- 本周推荐工具（动态加载） ---- */
const weeklyTool = ref<{ id: string; name: string; tagline?: string; description?: string; icon?: string; slug?: string } | null>(null)

async function loadCatalog() {
  try {
    const [cats, list] = await Promise.all([
      ToolApi.categories().catch(() => []),
      ToolApi.list({ page: 1, pageSize: 24 }).catch(() => ({ items: [] }))
    ])
    if (Array.isArray(cats) && cats.length) categoryMeta.value = cats
    if (list?.items?.length) toolItems.value = list.items
  } catch {
    ui.toast('AI 工具目录加载失败，已切换到本地展示', 'warning')
  }
  try {
    const res = await SiteConfigApi.get('weekly_tool')
    if (res?.value?.name) weeklyTool.value = res.value
  } catch {
    // 无设置时保持默认
  }
}

async function loadToolDetail(id: string) {
  if (toolDetailCache.value[id]) return
  try {
    const isPreview = route.query.preview === '1'
    const detail = await ToolApi.detail(id, isPreview ? { preview: '1' } : undefined)
    toolDetailCache.value = { ...toolDetailCache.value, [id]: detail }
  } catch {
    const bySlug = toolItems.value.find(item => item.slug === id || item.id === id)
    if (bySlug) toolDetailCache.value = { ...toolDetailCache.value, [id]: bySlug }
  }
}

function syncToolQuery(id: string | null) {
  const nextQuery = { ...route.query }
  if (id) nextQuery.tool = id
  else delete nextQuery.tool
  router.replace({ path: '/tools', query: nextQuery }).catch(() => undefined)
}

async function openToolDetail(id: string) {
  currentToolId.value = id
  showDetail.value = true
  openFaq.value = null
  favorited.value = false
  headerCollapsed.value = false
  reviewText.value = ''
  starRating.value = 5
  syncToolQuery(id)
  void loadToolDetail(id)
  // 浏览埋点 → 个人中心历史记录
  const tool = toolDetailCache.value[id] || toolItems.value.find(item => item.id === id || item.slug === id)
  if (tool && !id.startsWith('demo')) {
    trackEvent('resource.viewed', {
      resourceType: 'tool',
      resourceId: tool.id || id,
      title: tool.name || id,
    })
  }
  await nextTick()
  if (detailScrollEl.value) detailScrollEl.value.scrollTo({ top: 0 })
}

function backToList() {
  showDetail.value = false
  currentToolId.value = null
  headerCollapsed.value = false
  syncToolQuery(null)
}

function toggleFaq(i: number) {
  openFaq.value = openFaq.value === i ? null : i
}

function ensureAuth() {
  if (auth.isLoggedIn) return true
  ui.openLogin()
  return false
}

const showBookmarkModal = ref(false)
function toggleFavorite() {
  if (!currentToolId.value || !ensureAuth()) return
  showBookmarkModal.value = true
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  favorited.value = result.bookmarked
}

async function submitReview() {
  if (!currentToolId.value) return
  if (!ensureAuth()) return
  if (!reviewText.value.trim()) {
    ui.toast('请先填写评价内容', 'warning')
    return
  }
  reviewSubmitting.value = true
  try {
    const response = await ToolApi.submitReview(currentToolId.value, {
      rating: starRating.value,
      content: reviewText.value.trim()
    })
    const existing = toolDetailCache.value[currentToolId.value] || toolItems.value.find(item => item.id === currentToolId.value || item.slug === currentToolId.value)
    if (existing) {
      toolDetailCache.value = {
        ...toolDetailCache.value,
        [currentToolId.value]: {
          ...existing,
          reviews: response.summary?.total || 0,
          reviewSummary: response.summary,
          reviewsList: response.items || []
        }
      }
    }
    toolItems.value = toolItems.value.map(item => item.id === currentToolId.value || item.slug === currentToolId.value
      ? { ...item, reviews: response.summary?.total || 0, reviewSummary: response.summary, reviewsList: response.items || [] }
      : item)
    ui.toast('评价已发布', 'success')
    reviewText.value = ''
  } catch (error: any) {
    ui.toast(error?.message || '评价发布失败，请稍后重试', 'error')
  } finally {
    reviewSubmitting.value = false
  }
}

function copyCode(code: string) {
  navigator.clipboard?.writeText(code).catch(() => {})
  ui.toast('✅ 已复制代码', 'success')
}

function copyToolName(name: string) {
  navigator.clipboard?.writeText(name).catch(() => {})
  ui.toast('已复制工具名', 'success')
}

function openUrl(url?: string, label = '链接') {
  if (!url) {
    ui.toast(`${label}暂未提供`, 'warning')
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

function openOfficial() {
  if (!currentTool.value?.url) {
    ui.toast('当前工具暂未提供官网地址', 'warning')
    return
  }
  openUrl(currentTool.value.url, '官网地址')
  ui.toast('已在新标签页打开官网', 'success')
}

function shareTool() {
  const text = `${currentTool.value?.name || 'AI 工具'} · ${window.location.href}`
  navigator.clipboard?.writeText(text).catch(() => {})
  ui.toast('已复制分享内容', 'success')
}

function openRelatedSearch(query: string, scope?: string) {
  const url = new URL('/search', window.location.origin)
  url.searchParams.set('q', query)
  if (scope) url.searchParams.set('scope', scope)
  window.open(url.toString(), '_blank', 'noopener,noreferrer')
}

function handleDetailScroll(event: Event) {
  const target = event.target as HTMLElement
  const collapseThreshold = window.innerWidth <= 760 ? 56 : 72
  headerCollapsed.value = target.scrollTop > collapseThreshold
}

function handleContentSync(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; contentType?: string }>).detail
  if (detail?.type === 'content.reviewed' && (!detail.contentType || detail.contentType === 'tool')) {
    void loadCatalog()
  }
}

onMounted(async () => {
  window.addEventListener('kpbl:content-sync', handleContentSync)
  await loadCatalog()
  const initialTool = typeof route.query.tool === 'string' ? route.query.tool : ''
  if (initialTool) void openToolDetail(initialTool)
})

onBeforeUnmount(() => {
  window.removeEventListener('kpbl:content-sync', handleContentSync)
})

watch(() => route.query.tool, (tool) => {
  const target = typeof tool === 'string' ? tool : ''
  if (!target) {
    if (showDetail.value) {
      showDetail.value = false
      currentToolId.value = null
      headerCollapsed.value = false
    }
    return
  }
  if (target !== currentToolId.value) void openToolDetail(target)
})
</script>

<template>
  <div id="page-tools" class="page on" style="overflow:hidden">
    <template v-if="!showDetail">
      <div class="tools-main">
        <div class="tools-hd">
          <div style="display:flex; gap:5px; flex-wrap:wrap; flex:1">
            <span
              v-for="cat in categories"
              :key="cat"
              class="tcat"
              :class="{ on: activeCategory === cat }"
              @click="activeCategory = cat"
            >{{ cat }}</span>
          </div>
          <div class="mini-srch" style="width:160px">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
            <input v-model="keyword" placeholder="搜索工具..." />
          </div>
        </div>
        <div class="tools-body">
          <div class="tgrid">
              <div v-for="t in filteredTools" :key="t.id" class="tcrd" @click="openToolDetail(t.id)">
                <div class="tch">
                  <div class="tlogo" :style="{ background: t.iconBg }">{{ t.icon }}</div>
                  <div class="tcopy">
                    <div class="tn">{{ t.name }}</div>
                    <div class="tc-lbl">{{ t.category }}</div>
                  </div>
                </div>
                <div class="td-desc">{{ t.desc }}</div>
                <div class="tft">
                  <span class="tprice-chip" :style="{ background: t.pricingBg, color: t.pricingColor }">{{ t.pricing }}</span>
                  <span class="tstat">💾 {{ t.saves }}</span>
                  <span class="tstat tstat-rating">⭐{{ t.rating }}</span>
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
        <div class="tools-sidebar-card tools-sidebar-feature" @click="openToolDetail(weeklyTool?.slug || weeklyTool?.id || 'deepseek')">
          <div style="font-size:9px; color:var(--al); margin-bottom:4px">本周推荐</div>
          <div v-if="weeklyTool?.icon" style="display:flex;align-items:center;gap:6px;margin-bottom:2px">
            <img :src="weeklyTool.icon" style="width:20px;height:20px;border-radius:4px;object-fit:cover" />
            <span style="font-size:12px; font-weight:600; color:var(--tx)">{{ weeklyTool.name }}</span>
          </div>
          <div v-else style="font-size:12px; font-weight:600; color:var(--tx)">{{ weeklyTool?.name ? weeklyTool.name : '🧠 DeepSeek' }}</div>
          <div style="font-size:10px; color:var(--tx2)">{{ weeklyTool?.tagline || weeklyTool?.description || '低成本高性能的大模型热门入口' }}</div>
        </div>
        <div class="sec-lbl" style="margin-top:12px">热门工具</div>
        <div v-for="t in visibleCards.slice(0, 5)" :key="t.id" class="tools-sidebar-card" @click="openToolDetail(t.id)">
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

    <template v-else-if="currentTool">
      <div class="dp-wrap">
        <div class="dp-header tl-dp-header" :class="{ collapsed: headerCollapsed }">
          <div class="tl-header-full">
            <button class="dp-back" @click="backToList()">← 返回 AI 工具</button>
            <div class="tl-hero-card">
              <div class="tl-hero">
                <div class="tl-hero-main">
                  <div class="tl-hero-img" :style="{ background: currentTool.iconBg }">{{ currentTool.icon }}</div>
                  <div class="tl-hero-copy">
                    <div class="dp-tags tl-top-tags">
                      <span class="tag t-bl">{{ currentTool.category }}</span>
                      <span class="tag" :style="{ color: currentTool.pricingColor }">{{ currentTool.pricing }}</span>
                    </div>
                    <div class="dp-name">
                      {{ currentTool.name }}
                      <button class="copy-btn" @click="copyToolName(currentTool.name)" title="复制工具名">⎘</button>
                    </div>
                    <div class="tl-tagline">{{ currentTool.tagline }}</div>
                    <div class="tl-hero-actions">
                      <button class="btn btn-p btn-sm" @click="openOfficial()">访问官网 ›</button>
                      <button class="btn btn-g btn-sm" :class="{ active: favorited }" @click="toggleFavorite()">{{ favorited ? '★ 已收藏' : '☆ 收藏' }}</button>
                      <BookmarkModal
                        v-if="currentTool"
                        :visible="showBookmarkModal"
                        @update:visible="showBookmarkModal = $event"
                        target-type="tool"
                        :target-id="currentTool.id"
                        :target-title="currentTool.name"
                        :target-cover="currentTool.icon || undefined"
                        @done="onBookmarkDone"
                      />
                      <button class="btn btn-g btn-sm" @click="shareTool()">↗ 分享</button>
                    </div>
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

          <div class="tl-header-mini">
            <button class="dp-back dp-back-mini" @click="backToList()">←</button>
            <div class="tl-mini-icon" :style="{ background: currentTool.iconBg }">{{ currentTool.icon }}</div>
            <div class="tl-mini-copy">
              <div class="tl-mini-name-row">
                <span class="tl-mini-name">{{ currentTool.name }}</span>
                <span class="tl-mini-tag">{{ currentTool.category }}</span>
              </div>
              <div class="tl-mini-sub">{{ currentTool.tagline }}</div>
            </div>
            <div class="tl-mini-actions">
              <button class="btn btn-p btn-sm" @click="openOfficial()">访问官网</button>
              <button class="btn btn-g btn-sm" @click="toggleFavorite()">{{ favorited ? '已收藏' : '收藏' }}</button>
            </div>
          </div>
        </div>

        <div ref="detailScrollEl" class="tl-scroll" @scroll="handleDetailScroll">
          <div class="tl-layout">
            <div class="tl-main">
              <section class="tl-section">
                <div class="tl-section-title">🔎 {{ currentTool.introHeading }}</div>
                <div class="dp-markdown">
                  <p v-for="(paragraph, index) in currentTool.introParagraphs" :key="`${currentTool.id}-intro-${index}`">{{ paragraph }}</p>
                </div>
              </section>

              <section class="tl-section">
                <div class="tl-section-title">⚡ 主要功能</div>
                <div class="dp-markdown">
                  <ul>
                    <li v-for="bullet in currentTool.featureBullets" :key="bullet"><strong>{{ bullet.split('：')[0] }}</strong><span v-if="bullet.includes('：')">：{{ bullet.split('：').slice(1).join('：') }}</span></li>
                  </ul>
                </div>
              </section>

              <section class="tl-section">
                <div class="tl-section-title">💰 产品定价</div>
                <div class="tl-pricing">
                  <div v-for="plan in currentTool.plans" :key="plan.name" class="tl-plan" :class="{ highlight: plan.highlight }">
                    <div class="tl-plan-name">{{ plan.name }}</div>
                    <div class="tl-plan-price">{{ plan.price }}</div>
                    <div class="tl-plan-desc" style="white-space:pre-line">{{ plan.desc }}</div>
                  </div>
                </div>
              </section>

              <section class="tl-section">
                <div class="tl-section-title">📘 使用方法</div>
                <div class="dp-markdown">
                  <template v-for="step in currentTool.usageSections" :key="step.title">
                    <h3>{{ step.title }}</h3>
                    <p>{{ step.body }}</p>
                  </template>
                </div>
                <div class="dp-code">
                  <pre>{{ currentTool.codeExample }}</pre>
                  <button class="copy-code" @click="copyCode(currentTool.codeExample)">复制</button>
                </div>
              </section>

              <section class="tl-section">
                <div class="tl-section-title">❓ 常见问题</div>
                <div class="tl-faq">
                  <div v-for="(faq, i) in currentTool.faqItems" :key="faq.q" class="tl-faq-item">
                    <div class="tl-faq-q" :class="{ open: openFaq === i }" @click="toggleFaq(i)">{{ faq.q }}</div>
                    <div v-show="openFaq === i" class="tl-faq-a">{{ faq.a }}</div>
                  </div>
                </div>
              </section>

              <div class="tl-disclaimer">
                <strong>⚠ 免责声明：</strong>本页面信息来源于公开资料，仅供参考。工具的具体功能、定价和服务条款以官方网站为准。Kapibala 社区不对第三方工具的服务质量承担责任。
              </div>

              <section class="tl-section">
                <div class="tl-section-title">🔗 类似工具</div>
                <div class="tl-similar-grid">
                  <div v-for="s in currentTool.similar" :key="s.id" class="tl-similar-card" @click="openToolDetail(s.id)">
                    <div style="display:flex; align-items:center; gap:10px">
                      <span style="font-size:28px">{{ s.icon }}</span>
                      <div>
                        <div style="font-size:12px; font-weight:500; color:var(--tx)">{{ s.name }}</div>
                        <div style="font-size:10px; color:var(--tx3)">⭐{{ s.rating }} · 💾 {{ s.saves }}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <section class="rv-section">
                <div class="rv-header">
                  <div class="rv-title">用户评价<span class="rv-count">({{ currentTool.reviewCount }})</span></div>
                </div>
                <div class="rv-summary">
                  <div class="rv-avg">
                    <div class="rv-avg-num">{{ currentTool.rating }}</div>
                    <div class="rv-avg-stars">⭐⭐⭐⭐⭐</div>
                    <div class="rv-avg-total">{{ currentTool.reviewCount }} 条评价</div>
                  </div>
                  <div class="rv-bars">
                    <div v-for="row in currentTool.ratingBreakdown" :key="row.stars" class="rv-bar-row">
                      <span>{{ row.stars }}★</span>
                      <div class="bar"><div class="fill" :style="{ width: `${(row.count / ratingMax) * 100}%` }"></div></div>
                      <span>{{ row.count }}</span>
                    </div>
                  </div>
                </div>
                <div class="rv-composer">
                  <div class="rv-stars-input">
                    <span v-for="n in 5" :key="n" class="star" :class="{ on: n <= starRating }" @click="starRating = n">⭐</span>
                  </div>
                  <textarea class="rv-textarea" v-model="reviewText" placeholder="分享你的使用体验..."></textarea>
                  <div class="rv-submit-row">
                    <button class="btn btn-p btn-sm" :disabled="reviewSubmitting" @click="submitReview()">{{ reviewSubmitting ? '发布中...' : '发布评价' }}</button>
                  </div>
                </div>
                <div v-for="review in currentTool.reviewsList" :key="review.id || `${review.name}-${review.time}`" class="rv-item">
                  <div class="rv-ava"><div class="ava a28" :style="{ background: review.avatarBg }">{{ review.avatarText }}</div></div>
                  <div class="rv-item-body">
                    <div class="rv-item-header">
                      <span class="rv-item-name">{{ review.name }}</span>
                      <span class="rv-item-stars">{{ '⭐'.repeat(review.stars) }}</span>
                      <span class="rv-item-time">{{ review.time }}</span>
                    </div>
                    <div class="rv-item-text">{{ review.text }}</div>
                    <div class="rv-item-actions">
                      <span>👍 {{ review.likes }}</span>
                      <span>💬 回复 ({{ review.replies }})</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <aside class="tl-sidebar">
              <section class="tl-tut-section">
                <div class="tl-tut-title">📚 相关教程</div>
                <div v-for="article in currentTool.articles" :key="article.title" class="tl-side-card tl-article-card" @click="openRelatedSearch(article.title, 'posts')">
                  <div class="tl-article-meta">
                    <div class="tl-article-author-dot">{{ article.author.slice(0, 1).toUpperCase() }}</div>
                    <div>
                      <div class="tl-article-author">{{ article.author }}</div>
                      <div class="tl-article-age">{{ article.age }}</div>
                    </div>
                  </div>
                  <div class="tl-article-title">{{ article.title }}</div>
                  <div v-if="article.desc" class="tl-article-desc">{{ article.desc }}</div>
                  <div class="tl-article-tags">
                    <span v-for="tag in article.tags" :key="tag" class="tag">{{ tag }}</span>
                  </div>
                  <div class="tl-article-stats"><span>⭐ {{ article.likes }}</span><span>🔥 {{ article.views }}</span><span>💬 {{ article.comments }}</span></div>
                </div>
              </section>

              <section class="tl-tut-section">
                <div class="tl-tut-title">🎬 推荐视频</div>
                <div v-for="video in currentTool.videos" :key="video.title" class="tl-side-card tl-tut-vid" @click="openRelatedSearch(video.title, 'videos')">
                  <div class="tl-tut-vid-thumb" :style="{ background: video.gradient }">
                    <div class="play-icon">▶</div>
                    <div class="vid-dur">{{ video.duration }}</div>
                  </div>
                  <div class="tl-tut-vid-body">
                    <div class="tl-tut-vid-title">{{ video.title }}</div>
                    <div class="tl-tut-vid-stats"><span>▶ {{ video.views }}</span><span>🔥 {{ video.rewards }}</span><span>⭐ {{ video.likes }}</span></div>
                  </div>
                </div>
              </section>

              <section class="tl-tut-section">
                <div class="tl-tut-title">🔗 快速链接</div>
                <div v-for="link in currentTool.quickLinks" :key="link.label" class="tl-tut-link" @click="openUrl(link.url, link.label)">
                  <span>{{ link.icon }}</span>
                  <span>{{ link.label }}</span>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tools-main{flex:1;display:flex;flex-direction:column;overflow:hidden}
.tools-hd{padding:10px 18px;border-bottom:.5px solid var(--bd);flex-shrink:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tcat{padding:3px 10px;border-radius:999px;background:var(--s2);border:.5px solid var(--bd2);font-size:10.5px;line-height:1.4;color:var(--tx2);cursor:pointer;transition:all .15s;white-space:nowrap}
.tcat.on{background:var(--amber);color:#1a0e00;border-color:var(--amber);font-weight:500}
.tcat:hover:not(.on){background:var(--s3);color:var(--tx)}
.tools-body{flex:1;overflow-y:auto;padding:15px 18px}
.tgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.tcrd{background:var(--s1);border:.5px solid var(--bd);border-radius:12px;padding:14px 14px 12px;cursor:pointer;transition:all .18s;display:flex;flex-direction:column;min-height:132px}
.tcrd:hover{border-color:var(--bd2);background:var(--s2);transform:translateY(-1px)}
.tch{display:flex;align-items:center;gap:11px;margin-bottom:10px}
.tcopy{min-width:0;flex:1}
.tlogo{width:42px;height:42px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0}
.tn{font-size:13.5px;font-weight:600;color:var(--tx);line-height:1.2}
.tc-lbl{font-size:10px;color:var(--tx3);margin-top:2px}
.td-desc{font-size:11px;color:var(--tx2);line-height:1.55;margin-bottom:10px;flex:1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tft{display:flex;align-items:center;gap:8px;margin-top:auto}
.tprice-chip{font-size:9px;line-height:1;padding:3px 7px;border-radius:4px;display:inline-flex;align-items:center;white-space:nowrap}
.tstat{font-size:10px;color:var(--tx3);display:inline-flex;align-items:center;line-height:1}
.tstat-rating{margin-left:auto}
.tools-sidebar{width:220px;background:var(--s1);border-left:.5px solid var(--bd);padding:14px;overflow-y:auto;flex-shrink:0}
.tools-sidebar-card{background:var(--s2);border:.5px solid var(--bd);border-radius:8px;padding:10px;cursor:pointer;transition:all .15s;margin-bottom:8px}
.tools-sidebar-card:hover{border-color:var(--bd2);background:var(--s3)}
.tools-sidebar-feature{background:rgba(212,132,74,.12);border-color:rgba(212,132,74,.22)}

.dp-wrap{display:flex;flex-direction:column;height:100%;overflow:hidden;background:var(--bg)}
.dp-header{flex-shrink:0;background:var(--nav-bg)}
.tl-dp-header{padding:12px 20px 0;transition:all .35s cubic-bezier(.4,0,.2,1);overflow:hidden;border-bottom:.5px solid transparent}
.tl-header-full{transition:all .35s cubic-bezier(.4,0,.2,1);opacity:1;max-height:300px;transform-origin:top center}
.tl-header-mini{display:none;align-items:center;gap:10px;padding:6px 0;opacity:0;transition:all .35s cubic-bezier(.4,0,.2,1)}
.tl-dp-header.collapsed{padding:6px 20px;border-bottom:.5px solid var(--bd);background:var(--nav-bg);backdrop-filter:blur(8px)}
.tl-dp-header.collapsed .tl-header-full{opacity:0;max-height:0;pointer-events:none;margin:0;overflow:hidden}
.tl-dp-header.collapsed .tl-header-mini{display:flex;opacity:1}
.dp-back{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;font-size:11px;color:var(--tx3);cursor:pointer;margin-bottom:12px;padding:4px 8px;border-radius:6px;border:none;background:none;transition:all .2s;font-family:var(--fn)}
.dp-back:hover{color:var(--tx);background:var(--s2)}
.dp-back-mini{margin-bottom:0;padding:2px 6px;font-size:10px;min-height:22px}
.tl-hero-card{padding-bottom:10px}
.tl-hero{display:flex;gap:18px;align-items:flex-start;margin-bottom:14px}
.tl-hero-main{display:flex;gap:16px;align-items:flex-start;min-width:0;flex:1}
.tl-hero-copy{min-width:0;flex:1}
.tl-hero-img{width:80px;height:80px;border-radius:14px;background:var(--s2);display:flex;align-items:center;justify-content:center;font-size:42px;flex-shrink:0}
.dp-tags{display:flex;gap:5px;flex-wrap:wrap}
.tl-top-tags{margin-bottom:4px}
.dp-name{font-size:24px;font-weight:650;color:var(--tx);display:flex;align-items:center;gap:8px;line-height:1.08}
.copy-btn{font-size:14px;cursor:pointer;color:var(--tx3);transition:color .2s;background:none;border:none;padding:2px}
.copy-btn:hover{color:var(--amber)}
.tl-tagline{font-size:11px;color:var(--tx2);margin:0 0 8px;line-height:1.6}
.tl-hero-actions{display:flex;gap:8px;flex-wrap:wrap}
.tl-hero-actions .btn,.tl-mini-actions .btn{min-height:28px;padding:0 11px;display:inline-flex;align-items:center;justify-content:center;font-size:10.5px;border-radius:6px}
.tl-feature-grid{display:flex;gap:8px;flex-wrap:wrap;min-width:340px;max-width:360px}
.tl-feature{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 14px;border-radius:10px;background:var(--s2);cursor:pointer;transition:all .2s;min-width:72px}
.tl-feature:hover{background:var(--ad)}
.f-icon{font-size:20px}
.f-label{font-size:10px;color:var(--tx2);text-align:center}
.tl-mini-icon{width:28px;height:28px;border-radius:7px;background:var(--s2);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}
.tl-mini-copy{min-width:0;flex:1}
.tl-mini-name-row{display:flex;align-items:center;gap:8px;min-width:0}
.tl-mini-name{font-size:13px;font-weight:600;color:var(--tx)}
.tl-mini-tag{font-size:10px;color:var(--tx3);padding:2px 6px;background:var(--s2);border-radius:4px}
.tl-mini-sub{font-size:10px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.tl-mini-actions{display:flex;gap:6px;flex-shrink:0}
.tl-scroll{flex:1;overflow-y:auto;overflow-x:hidden;padding:0 20px 24px}
.tl-layout{display:flex;gap:24px;width:100%;align-items:flex-start}
.tl-main{flex:1;min-width:0;padding-left:16px;padding-top:4px}
.tl-sidebar{width:340px;flex-shrink:0;position:sticky;top:12px}
.tl-section{margin-bottom:22px}
.tl-section-title{font-size:14px;font-weight:600;color:var(--tx);margin-bottom:10px;display:flex;align-items:center;gap:6px}
.dp-markdown{font-size:13px;color:var(--tx2);line-height:1.8}
.dp-markdown h3{font-size:13px;font-weight:600;color:var(--tx);margin:14px 0 6px}
.dp-markdown p{margin-bottom:10px}
.dp-markdown ul{padding-left:18px;margin-bottom:10px}
.dp-markdown li{margin-bottom:4px}
.dp-code{position:relative;background:var(--s2);border-radius:8px;padding:10px 12px;font-family:monospace;font-size:11px;color:var(--teal);line-height:1.6;margin-top:10px;overflow-x:auto;border:.5px solid var(--bd)}
.dp-code pre{margin:0;white-space:pre-wrap}
.copy-code{position:absolute;top:8px;right:8px;background:var(--s3);border:none;border-radius:4px;color:var(--tx3);font-size:10px;padding:4px 8px;cursor:pointer;font-family:var(--fn)}
.tl-pricing{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}
.tl-plan{background:var(--s2);border-radius:10px;padding:16px;border:.5px solid var(--bd);transition:border-color .2s}
.tl-plan:hover,.tl-plan.highlight{border-color:var(--amber)}
.tl-plan-name{font-size:12px;font-weight:500;color:var(--tx);margin-bottom:4px}
.tl-plan-price{font-size:16px;font-weight:600;color:var(--amber);margin-bottom:6px;line-height:1.2}
.tl-plan-desc{font-size:10.5px;color:var(--tx3);line-height:1.6}
.tl-faq{margin-bottom:14px}
.tl-faq-item{border-bottom:.5px solid var(--bd);padding:10px 0}
.tl-faq-q{font-size:12px;font-weight:500;color:var(--tx);cursor:pointer;display:flex;align-items:center;gap:6px}
.tl-faq-q::before{content:'▸';color:var(--amber);transition:transform .2s}
.tl-faq-q.open::before{transform:rotate(90deg)}
.tl-faq-a{font-size:12px;color:var(--tx2);line-height:1.7;padding:8px 0 0 16px}
.tl-disclaimer{padding:12px;background:var(--s2);border-radius:8px;margin-bottom:22px;font-size:10px;color:var(--tx3);line-height:1.6}
.tl-disclaimer strong{color:var(--amber)}
.tl-similar-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.tl-similar-card{background:var(--s2);border-radius:10px;padding:12px;cursor:pointer;transition:all .2s;border:.5px solid transparent}
.tl-similar-card:hover{border-color:var(--bd);transform:translateY(-1px)}
.rv-section{margin-top:20px;padding-top:16px;border-top:.5px solid var(--bd)}
.rv-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.rv-title{font-size:14px;font-weight:500;color:var(--tx)}
.rv-count{font-size:11px;color:var(--tx3);margin-left:6px}
.rv-summary{display:flex;gap:16px;margin-bottom:16px;padding:14px;background:var(--s2);border-radius:10px}
.rv-avg{text-align:center;padding-right:16px;border-right:.5px solid var(--bd);min-width:96px}
.rv-avg-num{font-size:28px;font-weight:700;color:var(--amber)}
.rv-avg-stars{font-size:12px;color:var(--amber);margin-top:2px}
.rv-avg-total{font-size:10px;color:var(--tx3);margin-top:2px}
.rv-bars{flex:1;display:flex;flex-direction:column;gap:3px;justify-content:center}
.rv-bar-row{display:flex;align-items:center;gap:6px;font-size:10px;color:var(--tx3)}
.rv-bar-row .bar{flex:1;height:4px;background:var(--s3);border-radius:2px;overflow:hidden}
.rv-bar-row .fill{height:100%;background:var(--amber);border-radius:2px}
.rv-composer{margin-bottom:16px;padding:14px;background:var(--s2);border-radius:10px}
.rv-stars-input{display:flex;gap:4px;margin-bottom:8px}
.star{font-size:18px;cursor:pointer;color:var(--s4);transition:color .2s}
.star.on{color:var(--amber);opacity:1}
.star:not(.on){opacity:1}
.star:hover{color:var(--amber)}
.rv-textarea{width:100%;min-height:60px;background:var(--s3);border:.5px solid var(--bd);border-radius:8px;padding:8px 10px;color:var(--tx);font-size:12px;resize:vertical;font-family:var(--fn);outline:none;box-sizing:border-box}
.rv-submit-row{display:flex;justify-content:flex-end;margin-top:8px}
.rv-item{display:flex;gap:10px;padding:12px 0;border-bottom:.5px solid var(--bd)}
.rv-item:last-child{border-bottom:none}
.rv-ava{flex-shrink:0}
.rv-item-body{flex:1;min-width:0}
.rv-item-header{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.rv-item-name{font-size:12px;font-weight:500;color:var(--tx)}
.rv-item-stars{font-size:10px;color:var(--amber)}
.rv-item-time{font-size:10px;color:var(--tx3);margin-left:auto}
.rv-item-text{font-size:12px;color:var(--tx2);line-height:1.6}
.rv-item-actions{display:flex;gap:10px;margin-top:6px;font-size:10px;color:var(--tx3);cursor:pointer}
.tl-tut-section{margin-bottom:18px}
.tl-tut-title{font-size:13px;font-weight:600;color:var(--tx);margin-bottom:10px;display:flex;align-items:center;gap:6px}
.tl-side-card{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;padding:14px;cursor:pointer;transition:all .2s;margin-bottom:10px}
.tl-side-card:hover{border-color:var(--amber);background:var(--s3)}
.tl-article-card{display:flex;flex-direction:column;gap:8px}
.tl-article-meta{display:flex;align-items:center;gap:8px;margin-bottom:0}
.tl-article-author-dot{width:24px;height:24px;border-radius:50%;background:var(--ad);display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--al);font-weight:600;flex-shrink:0}
.tl-article-author{font-size:11px;color:var(--tx2)}
.tl-article-age{font-size:10px;color:var(--tx3)}
.tl-article-title{font-size:12.5px;font-weight:600;color:var(--tx);line-height:1.5}
.tl-article-desc{font-size:11px;color:var(--tx3);line-height:1.6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tl-article-tags{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:0}
.tl-article-tags .tag{font-size:9px;padding:2px 6px}
.tl-article-stats{display:flex;gap:12px;font-size:10px;color:var(--tx3)}
.tl-tut-link{display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--s2);border-radius:8px;font-size:11px;color:var(--tx2);cursor:pointer;text-decoration:none;transition:background .2s;margin-bottom:6px}
.tl-tut-link:hover{background:var(--s3)}
.tl-tut-vid{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;overflow:hidden;cursor:pointer;transition:all .2s;padding:0}
.tl-tut-vid:hover{border-color:var(--amber)}
.tl-tut-vid-thumb{height:112px;background:linear-gradient(135deg,#1a2033,#2a3a55);display:flex;align-items:center;justify-content:center;position:relative;border-radius:0}
.tl-tut-vid-thumb::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(255,255,255,.02),rgba(0,0,0,.16) 72%,rgba(0,0,0,.3));pointer-events:none}
.play-icon{width:38px;height:38px;border-radius:50%;background:rgba(0,0,0,.52);display:flex;align-items:center;justify-content:center;font-size:14px;color:#fff;backdrop-filter:blur(4px);position:relative;z-index:1;box-shadow:0 4px 20px rgba(0,0,0,.25)}
.vid-dur{position:absolute;bottom:6px;right:8px;font-size:9px;color:#fff;background:rgba(0,0,0,.68);padding:1px 5px;border-radius:3px;z-index:1}
.tl-tut-vid-body{padding:10px 12px}
.tl-tut-vid-title{font-size:12px;font-weight:500;color:var(--tx);margin-bottom:4px;line-height:1.4}
.tl-tut-vid-stats{font-size:10px;color:var(--tx3);display:flex;gap:10px}
.mini-srch{background:var(--s2);border:.5px solid var(--bd2);border-radius:6px;padding:5px 9px;display:flex;align-items:center;gap:6px;font-size:11px}
.mini-srch input{background:none;border:none;color:var(--tx);font-size:11px;font-family:var(--fn);outline:none;flex:1;min-width:0}
.mini-srch input::placeholder{color:var(--tx3)}

@media (max-width: 1280px) {
  .tl-layout{gap:18px}
  .tl-feature-grid{min-width:320px;max-width:340px}
  .tl-similar-grid{grid-template-columns:repeat(2,1fr)}
}
@media (max-width: 1080px) {
  .tgrid{grid-template-columns:repeat(2,1fr)}
  .tl-hero{flex-direction:column}
  .tl-feature-grid{min-width:0;max-width:none;width:100%}
  .tl-layout{flex-direction:column}
  .tl-sidebar{width:100%;position:static;top:auto}
  .tl-main{padding-left:0}
}
@media (max-width: 760px) {
  .tools-sidebar{display:none}
  .tgrid{grid-template-columns:1fr}
  .tl-scroll{padding:0 14px 24px}
  .tl-dp-header,.tl-dp-header.collapsed{padding-left:14px;padding-right:14px}
  .dp-name{font-size:20px}
  .tl-pricing{grid-template-columns:1fr}
  .tl-similar-grid{grid-template-columns:1fr}
  .rv-summary{flex-direction:column}
  .tl-mini-actions{display:none}
}
</style>
