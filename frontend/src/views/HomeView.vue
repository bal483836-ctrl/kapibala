<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { PostApi } from '@/api/endpoints'
import type { Post } from '@/types'
import { useUiStore } from '@/stores/ui'

const router = useRouter()
const ui = useUiStore()

type FeedTab = 'recommend' | 'following' | 'latest' | 'featured' | 'video'
const tab = ref<FeedTab>('recommend')
const posts = ref<Post[]>([])
const hot = ref<Post[]>([])
const trending = ref<Array<{ tag: string; count: number }>>([])
const loading = ref(false)
const feedbackText = ref('')

/* ---- 热门话题过滤 ---- */
const activeTag = ref<string | null>(null)

function toggleTag(tag: string) {
  if (activeTag.value === tag) {
    activeTag.value = null
  } else {
    activeTag.value = tag
  }
}

/* ---- 各 Tab 的 mock 数据 ---- */
const tabMockData: Record<FeedTab, Post[]> = {
  recommend: [
    { id: 'rec-1', title: '从零实现 LLaMA3 架构：GQA 深度解析', excerpt: '本文从数学推导出发，逐步实现 LLM 的核心机制，结合工程实践给出完整代码实现。涵盖原理、代码、调优三个维度，适合有一定…', author: { id: 'u0', username: 'deeplearner_zh', nickname: 'deeplearner_zh' }, tags: ['LLM', 'Attention'], type: 'article' as const, likes: 891, comments: 128, views: 2400, collects: 10, createdAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { id: 'rec-2', title: '【实战】用 LoRA 微调 Qwen2.5', excerpt: '手把手教你用 LoRA 对 Qwen2.5 进行指令微调，包含数据准备、训练配置和效果评估全流程。', author: { id: 'u8', username: 'llmlab_cn', nickname: 'llmlab_cn' }, tags: ['微调', 'Qwen'], type: 'video' as const, likes: 342, comments: 521, views: 5200, collects: 20, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
    { id: 'rec-3', title: 'RAG 系统从 Naive 到 Advanced：完整实战指南', excerpt: '详细讲解如何将一个简单的 RAG 系统逐步升级为生产级方案，包含多路召回、重排序、评估体系等关键环节。', author: { id: 'u4', username: 'rag_master', nickname: 'rag_master' }, tags: ['RAG', 'LangChain'], type: 'article' as const, likes: 1024, comments: 87, views: 1800, collects: 12, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
    { id: 'rec-4', title: 'Agent 记忆系统设计：短期、长期与工作记忆', excerpt: '深入分析 AI Agent 的记忆架构设计，包含向量存储、摘要压缩和上下文管理策略。', author: { id: 'u9', username: 'agent_builder', nickname: 'agent_builder' }, tags: ['Agent', 'LLM'], type: 'article' as const, likes: 567, comments: 63, views: 1200, collects: 11, createdAt: new Date(Date.now() - 6 * 3600000).toISOString() },
    { id: 'rec-5', title: 'DeepSeek-V3 技术报告全面解读', excerpt: '深入分析 DeepSeek-V3 的 MoE 架构、训练策略和性能表现，对比 GPT-4 和 Claude 3。', author: { id: 'u19', username: 'ds_fan', nickname: 'ds_fan' }, tags: ['DeepSeek', 'MoE'], type: 'article' as const, likes: 1500, comments: 210, views: 5600, collects: 30, createdAt: new Date(Date.now() - 1 * 3600000).toISOString() },
    { id: 'rec-6', title: 'MCP 协议详解：构建 AI 工具生态的标准化方案', excerpt: '全面解读 Model Context Protocol，从协议设计到实际接入，构建可扩展的 AI 工具链。', author: { id: 'u17', username: 'mcp_dev', nickname: 'mcp_dev' }, tags: ['MCP', 'Protocol'], type: 'article' as const, likes: 345, comments: 56, views: 1600, collects: 9, createdAt: new Date(Date.now() - 6 * 3600000).toISOString() },
  ],
  following: [
    { id: 'fol-1', title: '我的 AI 学习路线分享：从入门到实战', excerpt: '分享我过去一年学习 AI 的完整路线，包括推荐的课程、书籍和项目实战经验。', author: { id: 'u30', username: 'ai_learner', nickname: 'AI学习者' }, tags: ['学习路线', '入门'], type: 'article' as const, likes: 234, comments: 89, views: 3400, collects: 45, createdAt: new Date(Date.now() - 1 * 3600000).toISOString() },
    { id: 'fol-2', title: '用 Claude 3.5 搭建自动化工作流的心得', excerpt: '分享如何利用 Claude 3.5 的 API 搭建日常工作自动化流程，效率提升 3 倍。', author: { id: 'u31', username: 'workflow_pro', nickname: '效率达人' }, tags: ['Claude', '自动化'], type: 'article' as const, likes: 456, comments: 67, views: 2100, collects: 23, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
    { id: 'fol-3', title: '开源项目推荐：本周最值得关注的 5 个 AI 项目', excerpt: '精选本周 GitHub 上最热门的 AI 开源项目，包含 LLM 工具链、Agent 框架和数据处理库。', author: { id: 'u32', username: 'oss_weekly', nickname: '开源周刊' }, tags: ['开源', 'GitHub'], type: 'article' as const, likes: 678, comments: 45, views: 4200, collects: 56, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
  ],
  latest: [
    { id: 'lat-1', title: 'GPT-5 最新消息汇总：预计 2026 年发布', excerpt: '整理 OpenAI 近期透露的 GPT-5 相关信息，包括架构升级、多模态能力和发布时间线。', author: { id: 'u40', username: 'ai_news_daily', nickname: 'AI日报' }, tags: ['GPT-5', 'OpenAI'], type: 'article' as const, likes: 2100, comments: 342, views: 12000, collects: 89, createdAt: new Date(Date.now() - 0.5 * 3600000).toISOString() },
    { id: 'lat-2', title: 'Anthropic 发布 Claude 4：性能全面超越 GPT-4o', excerpt: '深度解读 Claude 4 的技术亮点，包括 200K 上下文、代码能力提升和安全性改进。', author: { id: 'u41', username: 'tech_insider', nickname: '科技内参' }, tags: ['Claude', 'Anthropic'], type: 'article' as const, likes: 1800, comments: 256, views: 8900, collects: 67, createdAt: new Date(Date.now() - 1 * 3600000).toISOString() },
    { id: 'lat-3', title: '阿里通义千问 3.0 开源：中文能力再创新高', excerpt: '通义千问 3.0 正式开源，在中文理解、数学推理和代码生成方面取得显著提升。', author: { id: 'u42', username: 'qwen_fan', nickname: '千问爱好者' }, tags: ['Qwen', '开源'], type: 'article' as const, likes: 1200, comments: 189, views: 6700, collects: 45, createdAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { id: 'lat-4', title: 'Cursor 1.0 正式发布：AI 编程新时代', excerpt: 'Cursor 1.0 带来全新的 AI 编程体验，支持多文件编辑、自动重构和智能调试。', author: { id: 'u43', username: 'dev_tools', nickname: '开发工具控' }, tags: ['Cursor', '编程'], type: 'article' as const, likes: 890, comments: 134, views: 5400, collects: 38, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
    { id: 'lat-5', title: 'Hugging Face 推出 SmolLM 3：最强小模型', excerpt: '仅 3B 参数的 SmolLM 3 在多项基准测试中超越 7B 模型，端侧部署首选。', author: { id: 'u44', username: 'hf_dev', nickname: 'HF开发者' }, tags: ['SmolLM', 'HuggingFace'], type: 'article' as const, likes: 567, comments: 78, views: 3200, collects: 22, createdAt: new Date(Date.now() - 4 * 3600000).toISOString() },
  ],
  featured: [
    { id: 'hot-1', title: 'DeepSeek-V3 技术报告全面解读', excerpt: '深入分析 DeepSeek-V3 的 MoE 架构、训练策略和性能表现，对比 GPT-4 和 Claude 3。', author: { id: 'u19', username: 'ds_fan', nickname: 'ds_fan' }, tags: ['DeepSeek', 'MoE'], type: 'article' as const, likes: 3500, comments: 510, views: 15600, collects: 130, createdAt: new Date(Date.now() - 12 * 3600000).toISOString() },
    { id: 'hot-2', title: '2025 AI 工程师必学技能图谱（完整版）', excerpt: '从基础数学到工程部署，梳理 AI 工程师需要掌握的全部技能栈，附学习资源推荐。', author: { id: 'u50', username: 'career_ai', nickname: 'AI职业规划' }, tags: ['学习路线', '技能图谱'], type: 'article' as const, likes: 4200, comments: 678, views: 23000, collects: 210, createdAt: new Date(Date.now() - 24 * 3600000).toISOString() },
    { id: 'hot-3', title: 'Sora 技术解密：视频生成核心挑战与突破', excerpt: '深度剖析 Sora 的 DiT 架构、时空 Patch 编码和长视频生成策略。', author: { id: 'u51', username: 'video_gen_lab', nickname: '视频生成实验室' }, tags: ['Sora', '视频生成'], type: 'article' as const, likes: 2800, comments: 423, views: 18000, collects: 156, createdAt: new Date(Date.now() - 48 * 3600000).toISOString() },
    { id: 'hot-4', title: '从 MoE 架构看 Mixtral 的工程取舍', excerpt: '分析 Mixtral 如何通过 MoE 架构在性能和效率之间找到最佳平衡点。', author: { id: 'u52', username: 'arch_deep', nickname: '架构深潜' }, tags: ['MoE', 'Mixtral'], type: 'article' as const, likes: 2100, comments: 312, views: 11000, collects: 98, createdAt: new Date(Date.now() - 36 * 3600000).toISOString() },
    { id: 'hot-5', title: 'RLHF vs DPO：哪种对齐方法更实用？', excerpt: '从理论和实验两个维度对比 RLHF 和 DPO，分析各自的适用场景和工程挑战。', author: { id: 'u13', username: 'alignment_lab', nickname: 'alignment_lab' }, tags: ['RLHF', 'DPO'], type: 'article' as const, likes: 1900, comments: 295, views: 9800, collects: 87, createdAt: new Date(Date.now() - 72 * 3600000).toISOString() },
  ],
  video: [
    { id: 'vid-1', title: '【实战】用 LoRA 微调 Qwen2.5', excerpt: '手把手教你用 LoRA 对 Qwen2.5 进行指令微调，包含数据准备、训练配置和效果评估全流程。', author: { id: 'u8', username: 'llmlab_cn', nickname: 'llmlab_cn' }, tags: ['微调', 'Qwen'], type: 'video' as const, likes: 342, comments: 521, views: 5200, collects: 20, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
    { id: 'vid-2', title: '用 MCP 打造你的私人 AI 助手工具箱', excerpt: '实战教程：如何用 MCP 协议将常用工具（搜索、文件、数据库）接入 Claude 等大模型。', author: { id: 'u18', username: 'tool_hacker', nickname: 'tool_hacker' }, tags: ['MCP', 'Claude'], type: 'video' as const, likes: 892, comments: 134, views: 3800, collects: 21, createdAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { id: 'vid-3', title: '30 分钟搞懂 Transformer 注意力机制', excerpt: '用动画和代码演示 Self-Attention、Multi-Head Attention 和 KV Cache 的工作原理。', author: { id: 'u60', username: 'visual_ai', nickname: '可视化AI' }, tags: ['Transformer', '注意力'], type: 'video' as const, likes: 2300, comments: 345, views: 12000, collects: 89, createdAt: new Date(Date.now() - 8 * 3600000).toISOString() },
    { id: 'vid-4', title: 'Stable Diffusion 出图调参完全指南', excerpt: '从 CFG Scale 到采样器选择，全面讲解 SD 出图参数调优技巧，附大量对比图。', author: { id: 'u61', username: 'sd_artist', nickname: 'SD艺术家' }, tags: ['Diffusion', 'SD'], type: 'video' as const, likes: 1567, comments: 234, views: 8900, collects: 67, createdAt: new Date(Date.now() - 12 * 3600000).toISOString() },
    { id: 'vid-5', title: 'LangChain 从入门到实战：构建 RAG 应用', excerpt: '完整演示如何用 LangChain 搭建一个生产级 RAG 应用，包含文档解析、向量检索和回答生成。', author: { id: 'u62', username: 'langchain_cn', nickname: 'LangChain中文' }, tags: ['LangChain', 'RAG'], type: 'video' as const, likes: 1890, comments: 278, views: 9500, collects: 78, createdAt: new Date(Date.now() - 24 * 3600000).toISOString() },
    { id: 'vid-6', title: 'ComfyUI 工作流搭建教程：从零到精通', excerpt: '系统讲解 ComfyUI 节点编程，搭建图像生成、视频生成和图像编辑工作流。', author: { id: 'u63', username: 'comfy_master', nickname: 'ComfyUI大师' }, tags: ['ComfyUI', 'Diffusion'], type: 'video' as const, likes: 1234, comments: 189, views: 7600, collects: 56, createdAt: new Date(Date.now() - 36 * 3600000).toISOString() },
  ],
}

/* ---- 为每个话题生成 mock 帖子 ---- */
const tagMockPosts: Record<string, Post[]> = {
  'LLM': [
    { id: 'llm-1', title: '从零实现 LLaMA3 架构：GQA 深度解析', excerpt: '本文从数学推导出发，逐步实现 LLM 的核心机制，结合工程实践给出完整代码实现。涵盖原理、代码、调优三个维度，适合有一定…', author: { id: 'u0', username: 'deeplearner_zh', nickname: 'deeplearner_zh' }, tags: ['LLM', 'Attention'], type: 'article' as const, likes: 891, comments: 128, views: 2400, collects: 10, createdAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { id: 'llm-2', title: 'LLM 推理优化：KV Cache 与 Flash Attention 深度对比', excerpt: '详细分析 KV Cache 机制与 Flash Attention 的内存优化策略，包含 benchmark 数据和实际部署经验。', author: { id: 'u1', username: 'ml_engineer', nickname: 'ml_engineer' }, tags: ['LLM', '推理优化'], type: 'article' as const, likes: 567, comments: 89, views: 1800, collects: 8, createdAt: new Date(Date.now() - 4 * 3600000).toISOString() },
    { id: 'llm-3', title: '大模型量化实战：GPTQ vs AWQ vs GGUF 全面评测', excerpt: '对比三种主流量化方案在不同模型规模下的精度损失、推理速度和内存占用。', author: { id: 'u2', username: 'quant_master', nickname: 'quant_master' }, tags: ['LLM', '量化'], type: 'article' as const, likes: 423, comments: 67, views: 2100, collects: 15, createdAt: new Date(Date.now() - 6 * 3600000).toISOString() },
    { id: 'llm-4', title: 'Qwen2.5 技术报告解读：国产大模型新标杆', excerpt: '深度解读 Qwen2.5 的架构创新、训练策略和多模态能力，对比 GPT-4o 和 Claude 3.5。', author: { id: 'u3', username: 'ai_insight', nickname: 'ai_insight' }, tags: ['LLM', 'Qwen'], type: 'article' as const, likes: 1024, comments: 156, views: 3200, collects: 22, createdAt: new Date(Date.now() - 8 * 3600000).toISOString() },
  ],
  'RAG': [
    { id: 'rag-1', title: 'RAG 系统从 Naive 到 Advanced：完整实战指南', excerpt: '详细讲解如何将一个简单的 RAG 系统逐步升级为生产级方案，包含多路召回、重排序、评估体系等关键环节。', author: { id: 'u4', username: 'rag_master', nickname: 'rag_master' }, tags: ['RAG', 'LangChain'], type: 'article' as const, likes: 1024, comments: 87, views: 1800, collects: 12, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
    { id: 'rag-2', title: 'GraphRAG 实践：知识图谱增强的检索生成', excerpt: '将知识图谱与 RAG 结合，显著提升复杂问题的回答质量和可解释性。', author: { id: 'u5', username: 'graph_dev', nickname: 'graph_dev' }, tags: ['RAG', '知识图谱'], type: 'article' as const, likes: 678, comments: 92, views: 2300, collects: 18, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
    { id: 'rag-3', title: 'Embedding 模型选型：BGE vs E5 vs GTE 实测', excerpt: '在中英文多个数据集上对比主流 Embedding 模型的检索效果和推理性能。', author: { id: 'u6', username: 'embed_lab', nickname: 'embed_lab' }, tags: ['RAG', 'Embedding'], type: 'article' as const, likes: 345, comments: 54, views: 1500, collects: 9, createdAt: new Date(Date.now() - 7 * 3600000).toISOString() },
  ],
  '微调': [
    { id: 'ft-1', title: 'LoRA 微调实战指南：从原理到部署', excerpt: '系统对比 LoRA、QLoRA、全量微调在不同场景下的效果差异，给出选型建议和最佳实践。', author: { id: 'u7', username: 'finetune_lab', nickname: 'finetune_lab' }, tags: ['微调', 'LoRA'], type: 'article' as const, likes: 342, comments: 45, views: 3100, collects: 14, createdAt: new Date(Date.now() - 4 * 3600000).toISOString() },
    { id: 'ft-2', title: '【实战】用 LoRA 微调 Qwen2.5', excerpt: '手把手教你用 LoRA 对 Qwen2.5 进行指令微调，包含数据准备、训练配置和效果评估。', author: { id: 'u8', username: 'llmlab_cn', nickname: 'llmlab_cn' }, tags: ['微调', 'Qwen'], type: 'video' as const, likes: 342, comments: 521, views: 5200, collects: 20, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
  ],
  'Agent': [
    { id: 'ag-1', title: 'Agent 记忆系统设计：短期、长期与工作记忆', excerpt: '深入分析 AI Agent 的记忆架构设计，包含向量存储、摘要压缩和上下文管理策略。', author: { id: 'u9', username: 'agent_builder', nickname: 'agent_builder' }, tags: ['Agent', 'LLM'], type: 'article' as const, likes: 567, comments: 63, views: 1200, collects: 11, createdAt: new Date(Date.now() - 6 * 3600000).toISOString() },
    { id: 'ag-2', title: 'AI Agent 工具调用最佳实践：Function Calling 全解析', excerpt: '从 OpenAI Function Calling 到自定义工具链，构建可靠的 Agent 工具调用系统。', author: { id: 'u10', username: 'tool_smith', nickname: 'tool_smith' }, tags: ['Agent', 'Function Calling'], type: 'article' as const, likes: 789, comments: 102, views: 2800, collects: 16, createdAt: new Date(Date.now() - 8 * 3600000).toISOString() },
  ],
  '多模态': [
    { id: 'mm-1', title: '中文 VLM 训练心得：从数据到部署', excerpt: '分享中文视觉语言模型的训练全流程，包含数据清洗、多阶段训练和推理优化。', author: { id: 'u11', username: 'vlm_dev', nickname: 'vlm_dev' }, tags: ['VLM', '多模态'], type: 'article' as const, likes: 189, comments: 41, views: 1560, collects: 7, createdAt: new Date(Date.now() - 10 * 3600000).toISOString() },
    { id: 'mm-2', title: 'GPT-4o 多模态能力深度测评', excerpt: '全面测试 GPT-4o 在图像理解、视频分析、音频处理等多模态任务上的表现。', author: { id: 'u12', username: 'multimodal_lab', nickname: 'multimodal_lab' }, tags: ['多模态', 'GPT-4o'], type: 'article' as const, likes: 1200, comments: 178, views: 4500, collects: 25, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
  ],
  'RLHF': [
    { id: 'rlhf-1', title: 'RLHF vs DPO：哪种对齐方法更实用？', excerpt: '从理论和实验两个维度对比 RLHF 和 DPO，分析各自的适用场景和工程挑战。', author: { id: 'u13', username: 'alignment_lab', nickname: 'alignment_lab' }, tags: ['RLHF', 'DPO'], type: 'article' as const, likes: 678, comments: 95, views: 2100, collects: 13, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
    { id: 'rlhf-2', title: 'GRPO：DeepSeek 的强化学习新范式', excerpt: '解读 DeepSeek 提出的 Group Relative Policy Optimization，对比 PPO 和 DPO 的优劣。', author: { id: 'u14', username: 'rl_researcher', nickname: 'rl_researcher' }, tags: ['RLHF', 'GRPO'], type: 'article' as const, likes: 456, comments: 72, views: 1900, collects: 10, createdAt: new Date(Date.now() - 7 * 3600000).toISOString() },
  ],
  'Diffusion': [
    { id: 'diff-1', title: '扩散模型采样加速：从 DDPM 到 Consistency Model', excerpt: '系统梳理扩散模型加速采样的技术路线，包含 DDIM、DPM-Solver 和一致性模型。', author: { id: 'u15', username: 'diffusion_lab', nickname: 'diffusion_lab' }, tags: ['Diffusion', 'DDPM'], type: 'article' as const, likes: 234, comments: 29, views: 890, collects: 6, createdAt: new Date(Date.now() - 8 * 3600000).toISOString() },
    { id: 'diff-2', title: 'Stable Diffusion 3 架构解析：MMDiT 的创新', excerpt: '深入分析 SD3 的多模态 DiT 架构设计，以及 Flow Matching 训练策略。', author: { id: 'u16', username: 'sd_expert', nickname: 'sd_expert' }, tags: ['Diffusion', 'SD3'], type: 'article' as const, likes: 567, comments: 83, views: 2400, collects: 14, createdAt: new Date(Date.now() - 4 * 3600000).toISOString() },
  ],
  'MCP': [
    { id: 'mcp-1', title: 'MCP 协议详解：构建 AI 工具生态的标准化方案', excerpt: '全面解读 Model Context Protocol，从协议设计到实际接入，构建可扩展的 AI 工具链。', author: { id: 'u17', username: 'mcp_dev', nickname: 'mcp_dev' }, tags: ['MCP', 'Protocol'], type: 'article' as const, likes: 345, comments: 56, views: 1600, collects: 9, createdAt: new Date(Date.now() - 6 * 3600000).toISOString() },
    { id: 'mcp-2', title: '用 MCP 打造你的私人 AI 助手工具箱', excerpt: '实战教程：如何用 MCP 协议将常用工具（搜索、文件、数据库）接入 Claude 等大模型。', author: { id: 'u18', username: 'tool_hacker', nickname: 'tool_hacker' }, tags: ['MCP', 'Claude'], type: 'video' as const, likes: 892, comments: 134, views: 3800, collects: 21, createdAt: new Date(Date.now() - 2 * 3600000).toISOString() },
  ],
  'DeepSeek': [
    { id: 'ds-1', title: 'DeepSeek-V3 技术报告全面解读', excerpt: '深入分析 DeepSeek-V3 的 MoE 架构、训练策略和性能表现，对比 GPT-4 和 Claude 3。', author: { id: 'u19', username: 'ds_fan', nickname: 'ds_fan' }, tags: ['DeepSeek', 'MoE'], type: 'article' as const, likes: 1500, comments: 210, views: 5600, collects: 30, createdAt: new Date(Date.now() - 1 * 3600000).toISOString() },
    { id: 'ds-2', title: 'DeepSeek 蒸馏技术全面剖析：小模型也能很强', excerpt: '解析 DeepSeek 如何通过知识蒸馏让 7B 模型达到接近 70B 的效果。', author: { id: 'u20', username: 'distill_lab', nickname: 'distill_lab' }, tags: ['DeepSeek', '蒸馏'], type: 'article' as const, likes: 678, comments: 89, views: 2300, collects: 15, createdAt: new Date(Date.now() - 5 * 3600000).toISOString() },
  ],
}

// 当选中话题标签时，使用对应的 mock 帖子
const displayPosts = computed(() => {
  if (activeTag.value) {
    if (tagMockPosts[activeTag.value]) return tagMockPosts[activeTag.value]
    return posts.value.filter(p =>
      p.tags?.some(t => t.toLowerCase().includes(activeTag.value!.toLowerCase())) ||
      p.title.toLowerCase().includes(activeTag.value!.toLowerCase())
    )
  }
  return posts.value
})

async function load() {
  loading.value = true
  try {
    const p = await PostApi.list({ tab: tab.value, page: 1, pageSize: 20 })
    posts.value = p.items
  } catch {
    // 使用当前 Tab 对应的 mock 数据
    posts.value = tabMockData[tab.value] || tabMockData.recommend
  } finally {
    loading.value = false
  }
}

async function loadAside() {
  try { hot.value = await PostApi.hot() } catch { hot.value = [] }
  try { trending.value = await PostApi.trending() } catch { trending.value = defaultTrending }
}

onMounted(() => { load(); loadAside() })

function switchTab(t: FeedTab) {
  tab.value = t
  activeTag.value = null
  load()
}

async function toggleLike(p: Post) {
  try {
    const r = await PostApi.like(p.id)
    p.isLiked = r.liked
    p.likes = r.likes
  } catch {
    p.isLiked = !p.isLiked
    p.likes += p.isLiked ? 1 : -1
  }
}

function submitFeedback() {
  if (!feedbackText.value.trim()) return
  feedbackText.value = ''
  ui.toast('🎉 反馈已提交，感谢你的参与！')
}

const defaultTrending: Array<{ tag: string; count: number }> = [
  { tag: 'LLM', count: 312 }, { tag: 'RAG', count: 221 }, { tag: '微调', count: 205 },
  { tag: 'Agent', count: 165 }, { tag: '多模态', count: 132 }, { tag: 'RLHF', count: 120 },
  { tag: 'Diffusion', count: 108 }, { tag: 'MCP', count: 96 }, { tag: 'DeepSeek', count: 88 }
]

const hotTopics = computed(() =>
  hot.value.length ? hot.value.slice(0, 7) :
  [
    { id: '1', title: '从MoE架构看Mixtral的工程取舍' },
    { id: '2', title: 'RLHF vs DPO：哪种对齐方法更实用' },
    { id: '3', title: '2025 AI工程师必学技能图谱' },
    { id: '4', title: 'Sora技术解密：视频生成核心挑战' },
    { id: '5', title: '向量数据库选型：Milvus vs Qdrant' },
    { id: '6', title: 'DeepSeek蒸馏技术全面剖析' },
    { id: '7', title: 'AI Agent工具调用最佳实践' },
  ]
)

const trendingTags = computed(() =>
  trending.value.length ? trending.value : defaultTrending
)

function formatTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3600000)
  if (h < 1) return '刚刚'
  if (h < 24) return `${h}小时前`
  return `${Math.floor(h / 24)}天前`
}
</script>

<template>
  <div id="page-home" class="page on" style="flex-direction:row">
    <!-- 主 Feed 区 -->
    <div class="hfeed">
      <div class="ftabs">
        <div class="ftab" :class="{ on: tab === 'recommend' }" @click="switchTab('recommend')">推荐</div>
        <div class="ftab" :class="{ on: tab === 'following' }" @click="switchTab('following')">关注</div>
        <div class="ftab" :class="{ on: tab === 'latest' }" @click="switchTab('latest')">最新</div>
        <div class="ftab" :class="{ on: tab === 'featured' }" @click="switchTab('featured')">热门</div>
        <div class="ftab" :class="{ on: tab === 'video' }" @click="switchTab('video')">视频</div>
      </div>

      <!-- 当前过滤话题提示 -->
      <div v-if="activeTag" class="active-tag-bar">
        <span class="active-tag-label">当前话题：</span>
        <span class="active-tag-name">{{ activeTag }}</span>
        <button class="active-tag-clear" @click="activeTag = null">✕ 清除筛选</button>
      </div>

      <div class="flist">
        <template v-if="loading">
          <div v-for="i in 3" :key="i" class="pcard" style="opacity:.5">
            <div class="pmeta">
              <div class="ava a20" style="background:var(--s3)"></div>
              <span style="color:var(--tx3);font-size:11px">加载中…</span>
            </div>
            <div class="ptitle" style="background:var(--s2);height:16px;border-radius:4px;width:60%">&nbsp;</div>
          </div>
        </template>

        <article v-for="p in displayPosts" :key="p.id" class="pcard" @click="router.push({ name: 'post', params: { id: p.id } })">
          <div class="pmeta">
            <div class="ava a20" :style="{ background: `hsl(${(p.author.username || '').charCodeAt(0) * 37 % 360}, 55%, 45%)` }">{{ (p.author.nickname || p.author.username).slice(0,1).toUpperCase() }}</div>
            <span style="font-size:11px; color:var(--tx2)">{{ p.author.nickname || p.author.username }}</span>
            <div class="dot"></div>
            <span style="font-size:10.5px; color:var(--tx3)">{{ formatTime(p.createdAt) }}</span>
            <span v-if="p.type === 'video'" class="tag t-bl" style="margin-left:auto">🎬 视频</span>
          </div>
          <div class="ptitle">{{ p.title }}</div>
          <div v-if="p.excerpt" class="pexc">{{ p.excerpt }}</div>
          <div v-if="p.tags?.length" class="ptags">
            <span class="tag" v-for="t in p.tags.slice(0,3)" :key="t">{{ t }}</span>
          </div>
          <div class="pstats" @click.stop>
            <span>👁 {{ p.views >= 1000 ? (p.views / 1000).toFixed(1) + 'k' : p.views }}</span>
            <span @click="toggleLike(p)" :style="{ color: p.isLiked ? 'var(--amber)' : '', cursor: 'pointer' }">
              👍 {{ p.likes >= 1000 ? (p.likes / 1000).toFixed(1) + 'k' : p.likes }}
            </span>
            <span>💬 {{ p.comments }}</span>
          </div>
        </article>

        <!-- 关注 Tab 空状态 -->
        <div v-if="!loading && tab === 'following' && !displayPosts.length" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">👀</div>
          <div style="font-size:13px; color:var(--tx2)">关注更多用户，发现精彩内容</div>
          <div style="font-size:11.5px; color:var(--tx3); margin-top:4px">
            <span style="cursor:pointer;color:var(--amber)" @click="switchTab('recommend')">去推荐页看看</span>
          </div>
        </div>

        <!-- 话题过滤无结果 -->
        <div v-if="!loading && activeTag && !displayPosts.length" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">🦫</div>
          <div style="font-size:13px; color:var(--tx2)">暂无「{{ activeTag }}」相关内容</div>
          <div style="font-size:11.5px; color:var(--tx3); margin-top:4px">
            <span style="cursor:pointer;color:var(--amber)" @click="activeTag = null">查看全部内容</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 右侧边栏 -->
    <div class="hside scr">
      <!-- 热门话题 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门话题</div>
        <div class="tc">
          <span v-for="t in trendingTags" :key="t.tag"
            class="tci"
            :class="{ 'tci-active': activeTag === t.tag }"
            @click="toggleTag(t.tag)">
            {{ t.tag }}
          </span>
        </div>
      </div>

      <!-- 热门帖子 Top 7 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门帖子 Top 7</div>
        <div v-for="(p, i) in hotTopics" :key="p.id" class="hot-row"
          @click="router.push({ name: 'post', params: { id: p.id } })">
          <span class="hot-n">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="hot-t">{{ p.title }}</span>
        </div>
      </div>

      <!-- 平台公告 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">平台公告</div>
        <div style="background:var(--ad);border:.5px solid var(--amber);border-radius:8px;padding:10px">
          <div style="font-size:10.5px;color:var(--al);font-weight:500;margin-bottom:3px">🎉 笔记 AI 助手全面升级</div>
          <div style="font-size:10.5px;color:var(--tx2);line-height:1.6">支持收起展开 · 幽灵文本预测 · 场景路由</div>
        </div>
      </div>

      <!-- 社区共建反馈 -->
      <div class="feedback-box">
        <div style="font-size:12px;font-weight:500;color:var(--al);margin-bottom:6px">💡 社区共建</div>
        <div style="font-size:11px;color:var(--tx2);line-height:1.6;margin-bottom:8px">
          你的建议将推动社区进步！被采纳的建议将投入开发
        </div>
        <textarea class="fi" v-model="feedbackText" placeholder="描述你的建议或发现的问题..." style="height:48px;font-size:11px"></textarea>
        <div style="display:flex;gap:5px;margin-top:6px">
          <select class="fi" style="width:auto;font-size:10px;padding:3px 6px">
            <option>功能建议</option>
            <option>Bug 反馈</option>
            <option>体验优化</option>
            <option>内容举报</option>
          </select>
          <button class="btn btn-p btn-xs" @click="submitFeedback" style="margin-left:auto">提交反馈</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 话题胶囊激活状态 */
.tci-active {
  background: var(--amber) !important;
  color: #000 !important;
  border-color: var(--amber) !important;
  font-weight: 600;
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.3);
}

.tci {
  cursor: pointer;
  transition: all 0.2s ease;
  user-select: none;
}

.tci:hover:not(.tci-active) {
  border-color: var(--amber);
  color: var(--amber);
  background: rgba(245, 158, 11, 0.08);
}

/* 当前过滤话题提示栏 */
.active-tag-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: rgba(245, 158, 11, 0.06);
  border: 1px solid rgba(245, 158, 11, 0.15);
  border-radius: 8px;
  margin-bottom: 8px;
}

.active-tag-label {
  font-size: 12px;
  color: var(--tx3);
}

.active-tag-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--amber);
}

.active-tag-clear {
  margin-left: auto;
  font-size: 11px;
  color: var(--tx3);
  background: none;
  border: 1px solid var(--s3);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.active-tag-clear:hover {
  color: var(--amber);
  border-color: var(--amber);
}

/* Tab 切换过渡动画 */
.flist {
  transition: opacity 0.15s ease;
}
</style>
