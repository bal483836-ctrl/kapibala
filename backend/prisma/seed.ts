/**
 * kapibala seed — populates demo content so the community lights up on first
 * boot.  Safe to run multiple times: each entity is upserted on a natural key.
 */
import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'

const prisma = new PrismaClient()

async function upsertUser(opts: {
  username: string
  nickname: string
  email?: string
  avatar?: string
  bio?: string
  level?: number
  tags?: string[]
  role?: 'USER' | 'CREATOR' | 'MODERATOR' | 'ADMIN'
  password?: string
}) {
  const passwordHash = await argon2.hash(opts.password ?? 'kapibala123')
  return prisma.user.upsert({
    where: { username: opts.username },
    update: {
      nickname: opts.nickname,
      email: opts.email,
      avatar: opts.avatar,
      bio: opts.bio,
      passwordHash,
      level: opts.level ?? 5,
      tags: opts.tags ?? [],
      role: opts.role ?? 'USER'
    },
    create: {
      username: opts.username,
      nickname: opts.nickname,
      email: opts.email,
      avatar: opts.avatar,
      bio: opts.bio,
      passwordHash,
      emailVerified: true,
      level: opts.level ?? 5,
      tags: opts.tags ?? [],
      role: opts.role ?? 'USER'
    }
  })
}

function daysAgo(n: number) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d
}

function randomScore(likes: number, views: number, comments: number) {
  return Math.round((likes * 3 + comments * 5 + views * 0.1) * 10) / 10
}

async function main() {
  console.log('🌱 Seeding kapibala community data…')

  // ---- Super Admin (username: admin / password: admin) ----------------------
  await upsertUser({
    username: 'admin',
    nickname: '管理员',
    email: 'admin@kapibala.com',
    avatar: 'https://i.pravatar.cc/200?img=60',
    bio: '超级管理员',
    role: 'ADMIN',
    level: 99,
    tags: ['管理员'],
    password: 'admin'
  })

  // ---- 官方测试账号 (username: admin12138 / password: admin12138) ----
  await upsertUser({
    username: 'admin12138',
    nickname: '官方测试员',
    email: 'test@kapibala.com',
    avatar: 'https://i.pravatar.cc/200?img=50',
    bio: '官方测试账号 · kapibala 社区体验官',
    role: 'ADMIN',
    level: 50,
    tags: ['官方', '测试'],
    password: 'admin12138'
  })

  // ---- Users -----------------------------------------------------------------
  const admin = await upsertUser({
    username: 'kapibala',
    nickname: '卡皮巴拉酱',
    email: 'admin@kapibala.dev',
    avatar: 'https://i.pravatar.cc/200?img=15',
    bio: '官方账号 · 让学习更有温度',
    role: 'ADMIN',
    level: 12,
    tags: ['官方', '创始人']
  })
  const linshu = await upsertUser({
    username: 'linshu',
    nickname: '林舒',
    email: 'linshu@example.com',
    avatar: 'https://i.pravatar.cc/200?img=47',
    bio: 'AI 产品设计 · 让技术回到人',
    role: 'CREATOR',
    level: 9,
    tags: ['产品', 'LLM']
  })
  const antonio = await upsertUser({
    username: 'antonio',
    nickname: 'Antonio',
    email: 'antonio@example.com',
    avatar: 'https://i.pravatar.cc/200?img=12',
    bio: 'Full-stack engineer · Tokyo ↔ Shanghai',
    role: 'CREATOR',
    level: 8,
    tags: ['前端', 'Edge']
  })
  const wenqing = await upsertUser({
    username: 'wenqing',
    nickname: '温情',
    email: 'wenqing@example.com',
    avatar: 'https://i.pravatar.cc/200?img=32',
    bio: '一只会写代码的水豚',
    role: 'CREATOR',
    level: 7,
    tags: ['教学', '研究']
  })
  const soma = await upsertUser({
    username: 'soma',
    nickname: 'Soma',
    email: 'soma@example.com',
    avatar: 'https://i.pravatar.cc/200?img=22',
    bio: '独立开发 / 设计 · 做温柔的工具',
    role: 'CREATOR',
    level: 6,
    tags: ['设计', '独立开发']
  })
  const deepai = await upsertUser({
    username: 'deepai',
    nickname: 'DeepAI研究员',
    email: 'deepai@example.com',
    avatar: 'https://i.pravatar.cc/200?img=55',
    bio: 'AI 研究 · 专注 LLM / RLHF / Agent',
    role: 'CREATOR',
    level: 10,
    tags: ['LLM', 'RLHF', 'Agent']
  })
  const mlops = await upsertUser({
    username: 'mlops_guru',
    nickname: 'MLOps大师',
    email: 'mlops@example.com',
    avatar: 'https://i.pravatar.cc/200?img=41',
    bio: '机器学习工程化实践者',
    role: 'CREATOR',
    level: 8,
    tags: ['MLOps', '微调', 'RAG']
  })
  const diffuser = await upsertUser({
    username: 'diffuser',
    nickname: '扩散模型爱好者',
    email: 'diffuser@example.com',
    avatar: 'https://i.pravatar.cc/200?img=36',
    bio: 'Stable Diffusion / DALL-E / Midjourney 深度用户',
    role: 'CREATOR',
    level: 7,
    tags: ['Diffusion', '多模态', 'AIGC']
  })

  // ---- 三个开箱即用的演示账号（管理员 / 创作者 / 普通用户）------------------
  // 这三个账号专门给本地体验与新人快速上手准备，分别覆盖平台的三种核心角色。
  // 登录页可直接用下面的用户名 + 密码进入：
  //   admin01   / admin123456    → 管理员（可进入后台 /admin）
  //   creator01 / creator123456  → 创作者（可发布文章 / 视频 / 服务）
  //   user01    / user123456     → 普通用户（浏览、收藏、学习、写笔记）
  const demoAdmin = await upsertUser({
    username: 'admin01',
    nickname: '演示管理员',
    email: 'admin01@kapibala.demo',
    avatar: 'https://i.pravatar.cc/200?img=68',
    bio: '演示账号 · 平台管理员，可进入后台管理',
    role: 'ADMIN',
    level: 30,
    tags: ['演示', '管理员'],
    password: 'admin123456'
  })
  const demoCreator = await upsertUser({
    username: 'creator01',
    nickname: '演示创作者 · 阿果',
    email: 'creator01@kapibala.demo',
    avatar: 'https://i.pravatar.cc/200?img=5',
    bio: '演示账号 · 内容创作者，分享 LLM 应用与工程实践',
    role: 'CREATOR',
    level: 12,
    tags: ['演示', '创作者', 'AI'],
    password: 'creator123456'
  })
  const demoUser = await upsertUser({
    username: 'user01',
    nickname: '演示用户 · 小满',
    email: 'user01@kapibala.demo',
    avatar: 'https://i.pravatar.cc/200?img=8',
    bio: '演示账号 · 普通学习者，正在系统入门大模型',
    role: 'USER',
    level: 3,
    tags: ['演示', '学习者'],
    password: 'user123456'
  })

  const allUsers = [admin, linshu, antonio, wenqing, soma, deepai, mlops, diffuser, demoAdmin, demoCreator, demoUser]

  // ---- Follow relationships --------------------------------------------------
  const followPairs = [
    [linshu.id, admin.id],
    [linshu.id, wenqing.id],
    [linshu.id, antonio.id],
    [antonio.id, linshu.id],
    [antonio.id, wenqing.id],
    [antonio.id, deepai.id],
    [wenqing.id, linshu.id],
    [wenqing.id, deepai.id],
    [wenqing.id, mlops.id],
    [soma.id, linshu.id],
    [soma.id, antonio.id],
    [deepai.id, wenqing.id],
    [deepai.id, mlops.id],
    [deepai.id, diffuser.id],
    [mlops.id, deepai.id],
    [mlops.id, wenqing.id],
    [diffuser.id, deepai.id],
    [diffuser.id, soma.id],
    [admin.id, linshu.id],
    [admin.id, antonio.id],
    [admin.id, wenqing.id],
    // 演示普通用户关注了几位创作者，首页/关注流才有真实内容
    [demoUser.id, demoCreator.id],
    [demoUser.id, linshu.id],
    [demoUser.id, deepai.id],
    [demoUser.id, wenqing.id],
    [demoCreator.id, deepai.id],
    [demoCreator.id, mlops.id],
  ]
  for (const [from, to] of followPairs) {
    await prisma.follow.upsert({
      where: { fromUserId_toUserId: { fromUserId: from, toUserId: to } },
      update: {},
      create: { fromUserId: from, toUserId: to }
    })
  }

  // ---- Posts (massively expanded) -------------------------------------------
  const postsData = [
    // === LLM 话题 ===
    {
      authorId: deepai.id,
      title: 'DeepSeek-V3 技术报告深度解读：MoE 架构的新突破',
      excerpt: '详细分析 DeepSeek-V3 的 MoE 架构设计、训练策略和性能表现，对比 GPT-4 和 Claude 3.5。',
      contentMarkdown: '# DeepSeek-V3 技术报告解读\n\n## 架构创新\n\nDeepSeek-V3 采用了改进的 MoE 架构...\n\n## 训练策略\n\n使用了 14.8T tokens 进行预训练...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', 'DeepSeek', 'MoE', '大模型'],
      featured: true,
      likesCount: 342,
      commentsCount: 89,
      collectsCount: 521,
      viewsCount: 18200,
      publishedAt: daysAgo(2)
    },
    {
      authorId: wenqing.id,
      title: '2024 小模型 on-device 推理横评：3B 还是 7B？',
      excerpt: '在 M2 Air / RTX 3060 / iPhone 15 Pro 上实测 8 个开源小模型的 TPS 和显存占用。',
      contentMarkdown: '# 小模型 on-device 横评\n\n| 模型 | 参数 | TPS | 显存 | 评分 |\n|---|---|---|---|---|\n| Gemma 2B | 2B | 38 | 2.1G | ⭐⭐⭐⭐ |\n| Phi-3-mini | 3.8B | 29 | 3.0G | ⭐⭐⭐⭐⭐ |\n\n## 结论\n\n3B 是目前 M2/3060 跑 on-device 的甜点位…',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', '大模型', '评测', 'on-device'],
      featured: true,
      likesCount: 256,
      commentsCount: 88,
      collectsCount: 421,
      viewsCount: 15120,
      publishedAt: daysAgo(5)
    },
    {
      authorId: linshu.id,
      title: 'LLM 应用开发的 10 个常见陷阱及解决方案',
      excerpt: '从 prompt 工程到部署运维，总结 LLM 应用开发中最容易踩的坑。',
      contentMarkdown: '# LLM 应用开发陷阱\n\n## 1. Prompt 注入攻击\n\n最常见的安全问题...\n\n## 2. 幻觉问题\n\n模型会自信地输出错误信息...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', 'AI', '应用开发', 'Prompt'],
      featured: false,
      likesCount: 189,
      commentsCount: 56,
      collectsCount: 310,
      viewsCount: 9800,
      publishedAt: daysAgo(3)
    },

    // === RAG 话题 ===
    {
      authorId: mlops.id,
      title: '企业级 RAG 系统架构设计：从 POC 到生产',
      excerpt: '分享我们团队将 RAG 系统从概念验证推向生产环境的完整经验，包括检索优化、重排序和评估体系。',
      contentMarkdown: '# 企业级 RAG 架构\n\n## 检索层设计\n\n### 混合检索策略\n\n我们采用了 BM25 + Dense Retrieval 的混合方案...\n\n## 重排序\n\n使用 Cross-Encoder 进行精排...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['RAG', 'LLM', '向量数据库', '检索增强'],
      featured: true,
      likesCount: 278,
      commentsCount: 72,
      collectsCount: 456,
      viewsCount: 12400,
      publishedAt: daysAgo(4)
    },
    {
      authorId: deepai.id,
      title: 'RAG 评估框架对比：RAGAS vs TruLens vs Phoenix',
      excerpt: '系统对比三大 RAG 评估框架的指标体系、易用性和适用场景。',
      contentMarkdown: '# RAG 评估框架对比\n\n| 框架 | 指标丰富度 | 易用性 | 社区活跃度 |\n|---|---|---|---|\n| RAGAS | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |\n| TruLens | ⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐⭐ |\n| Phoenix | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ |',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['RAG', '评测', 'AI', '评估框架'],
      featured: false,
      likesCount: 156,
      commentsCount: 43,
      collectsCount: 234,
      viewsCount: 7600,
      publishedAt: daysAgo(6)
    },

    // === 微调话题 ===
    {
      authorId: mlops.id,
      title: '用 LoRA 微调 Qwen2.5-7B 的完整实战指南',
      excerpt: '从数据准备到模型部署，手把手教你用 LoRA 微调 Qwen2.5-7B 做垂直领域问答。',
      contentMarkdown: '# LoRA 微调 Qwen2.5-7B\n\n## 环境准备\n\n```bash\npip install transformers peft accelerate\n```\n\n## 数据格式\n\n```json\n{"instruction": "...", "input": "...", "output": "..."}\n```',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['微调', 'LoRA', 'Qwen', 'LLM'],
      featured: true,
      likesCount: 312,
      commentsCount: 95,
      collectsCount: 567,
      viewsCount: 21000,
      publishedAt: daysAgo(1)
    },
    {
      authorId: wenqing.id,
      title: 'QLoRA vs Full Fine-tuning：什么时候该用哪个？',
      excerpt: '从显存占用、训练速度、模型质量三个维度对比 QLoRA 和全量微调。',
      contentMarkdown: '# QLoRA vs Full Fine-tuning\n\n## 显存对比\n\n| 方法 | 7B 模型显存 | 13B 模型显存 |\n|---|---|---|\n| Full FT | 56GB | 104GB |\n| QLoRA | 6GB | 10GB |',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['微调', 'QLoRA', 'LLM', '训练'],
      featured: false,
      likesCount: 198,
      commentsCount: 67,
      collectsCount: 345,
      viewsCount: 11200,
      publishedAt: daysAgo(7)
    },

    // === Agent 话题 ===
    {
      authorId: deepai.id,
      title: 'AI Agent 架构演进：从 ReAct 到 Multi-Agent 协作',
      excerpt: '梳理 AI Agent 的技术路线，从单 Agent 的 ReAct 模式到多 Agent 协作框架。',
      contentMarkdown: '# AI Agent 架构演进\n\n## ReAct 模式\n\nReasoning + Acting 的交替执行...\n\n## Plan-and-Execute\n\n先规划再执行的两阶段方案...\n\n## Multi-Agent\n\nCrewAI / AutoGen / LangGraph 的多 Agent 协作...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['Agent', 'LLM', 'ReAct', '多Agent'],
      featured: true,
      likesCount: 267,
      commentsCount: 78,
      collectsCount: 412,
      viewsCount: 14500,
      publishedAt: daysAgo(3)
    },
    {
      authorId: linshu.id,
      title: '用 LangGraph 构建一个能自我纠错的 AI Agent',
      excerpt: '实战演示如何用 LangGraph 的状态图实现 Agent 的反思和自我纠错能力。',
      contentMarkdown: '# LangGraph 自纠错 Agent\n\n## 核心思路\n\n让 Agent 在执行后检查结果，如果不满意就回退重试...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['Agent', 'LangGraph', 'LLM', '自纠错'],
      featured: false,
      likesCount: 145,
      commentsCount: 38,
      collectsCount: 210,
      viewsCount: 6800,
      publishedAt: daysAgo(8)
    },

    // === 多模态话题 ===
    {
      authorId: diffuser.id,
      title: 'GPT-4o 多模态能力全面测评：视觉理解到底有多强？',
      excerpt: '用 50 个真实场景测试 GPT-4o 的图像理解、OCR、图表分析和视频理解能力。',
      contentMarkdown: '# GPT-4o 多模态测评\n\n## 测试维度\n\n1. 自然图像理解\n2. 文档 OCR\n3. 图表分析\n4. 代码截图理解\n5. 视频帧分析',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['多模态', 'GPT-4o', 'VLM', '评测'],
      featured: true,
      likesCount: 389,
      commentsCount: 112,
      collectsCount: 623,
      viewsCount: 25600,
      publishedAt: daysAgo(1)
    },
    {
      authorId: diffuser.id,
      title: 'Stable Diffusion 3 架构解析：MMDiT 的设计哲学',
      excerpt: '深入解析 SD3 的 MMDiT 架构，对比 UNet 和 DiT 的优劣。',
      contentMarkdown: '# SD3 MMDiT 架构\n\n## 从 UNet 到 DiT\n\n传统的 Stable Diffusion 使用 UNet 作为去噪网络...\n\n## MMDiT 的创新\n\n多模态 DiT 将文本和图像 token 统一处理...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['Diffusion', '多模态', 'Stable Diffusion', 'AIGC'],
      featured: false,
      likesCount: 178,
      commentsCount: 45,
      collectsCount: 289,
      viewsCount: 8900,
      publishedAt: daysAgo(9)
    },

    // === RLHF 话题 ===
    {
      authorId: deepai.id,
      title: 'RLHF 替代方案大盘点：DPO、KTO、ORPO 谁更好？',
      excerpt: '系统对比 RLHF 的各种替代训练方法，分析各自的优缺点和适用场景。',
      contentMarkdown: '# RLHF 替代方案\n\n## DPO (Direct Preference Optimization)\n\n去掉 reward model，直接优化偏好...\n\n## KTO (Kahneman-Tversky Optimization)\n\n只需要 thumbs up/down 数据...\n\n## ORPO\n\n将 SFT 和偏好对齐合并为一步...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['RLHF', 'DPO', 'LLM', '对齐'],
      featured: true,
      likesCount: 234,
      commentsCount: 67,
      collectsCount: 378,
      viewsCount: 13200,
      publishedAt: daysAgo(5)
    },
    {
      authorId: mlops.id,
      title: '实战：用 TRL 库实现 DPO 训练的完整流程',
      excerpt: '从数据标注到模型训练，用 HuggingFace TRL 库完成 DPO 对齐训练。',
      contentMarkdown: '# TRL DPO 实战\n\n## 数据准备\n\n需要 chosen/rejected 配对数据...\n\n```python\nfrom trl import DPOTrainer\n```',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['RLHF', 'DPO', '微调', 'TRL'],
      featured: false,
      likesCount: 167,
      commentsCount: 52,
      collectsCount: 278,
      viewsCount: 8100,
      publishedAt: daysAgo(10)
    },

    // === MCP 话题 ===
    {
      authorId: antonio.id,
      title: 'MCP 协议详解：让 AI 模型安全调用外部工具',
      excerpt: '深入理解 Model Context Protocol 的设计理念、通信机制和安全模型。',
      contentMarkdown: '# MCP 协议详解\n\n## 什么是 MCP？\n\nModel Context Protocol 是 Anthropic 提出的开放协议...\n\n## 核心概念\n\n- Resources: 模型可读取的数据源\n- Tools: 模型可调用的函数\n- Prompts: 预定义的交互模板',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['MCP', 'Agent', 'AI', '协议'],
      featured: true,
      likesCount: 198,
      commentsCount: 56,
      collectsCount: 312,
      viewsCount: 10500,
      publishedAt: daysAgo(4)
    },
    {
      authorId: soma.id,
      title: '从零开发一个 MCP Server：文件系统工具实战',
      excerpt: '手把手教你开发一个 MCP Server，让 Claude 能安全地读写本地文件。',
      contentMarkdown: '# MCP Server 开发实战\n\n## 项目初始化\n\n```bash\nnpm init -y\nnpm install @modelcontextprotocol/sdk\n```',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['MCP', '开发', 'Node.js', '工具'],
      featured: false,
      likesCount: 134,
      commentsCount: 41,
      collectsCount: 198,
      viewsCount: 6200,
      publishedAt: daysAgo(6)
    },

    // === DeepSeek 话题 ===
    {
      authorId: deepai.id,
      title: 'DeepSeek-R1 推理能力深度测试：数学和代码表现如何？',
      excerpt: '用 MATH、GSM8K、HumanEval 等基准测试 DeepSeek-R1 的推理能力。',
      contentMarkdown: '# DeepSeek-R1 推理测试\n\n## 数学推理\n\n| 基准 | DeepSeek-R1 | GPT-4 | Claude 3.5 |\n|---|---|---|---|\n| MATH | 92.3% | 90.1% | 88.7% |',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['DeepSeek', 'LLM', '推理', '评测'],
      featured: true,
      likesCount: 456,
      commentsCount: 134,
      collectsCount: 678,
      viewsCount: 32000,
      publishedAt: daysAgo(1)
    },

    // === 前端/设计话题 ===
    {
      authorId: linshu.id,
      title: '从 0 到 1 构建本地优先的笔记应用 — 我的设计笔记',
      excerpt: '用 WebGPU 做向量索引，用 CRDT 做协作，一步步把 Notion 重新想象一次。',
      contentMarkdown: '# 本地优先的笔记应用\n\n在与 10 位重度笔记用户深谈之后…',
      category: '设计',
      type: 'ARTICLE' as const,
      tags: ['设计', 'WebGPU', 'Notion', '本地优先'],
      featured: true,
      likesCount: 128,
      commentsCount: 42,
      collectsCount: 312,
      viewsCount: 9840,
      publishedAt: daysAgo(8)
    },
    {
      authorId: antonio.id,
      title: '把一个 React 应用在 24 小时内迁移到 Vue 3 的真实记录',
      excerpt: '只改 UI 不改状态逻辑，工程师如何在可控的节奏里迁移技术栈？',
      contentMarkdown: '# 24h 迁移记录\n\n## 背景\n\n团队原有一个 45k 行的 React 17 代码…',
      category: '前端',
      type: 'ARTICLE' as const,
      tags: ['Vue', 'React', '迁移', '前端'],
      featured: true,
      likesCount: 89,
      commentsCount: 31,
      collectsCount: 210,
      viewsCount: 5210,
      publishedAt: daysAgo(12)
    },

    // === 社区/问答 ===
    {
      authorId: soma.id,
      title: '请问有没有独立开发者使用 Cloudflare Workers + D1 的生产经验？',
      excerpt: '想把一个 1000 DAU 的小工具搬到 CF 无服务器架构，主要关心冷启动和成本。',
      contentMarkdown: '# 关于 CF Workers + D1 的疑问\n\n我的应用场景：1000 DAU…',
      category: '社区',
      type: 'QUESTION' as const,
      tags: ['Cloudflare', '架构', '独立开发'],
      likesCount: 42,
      commentsCount: 24,
      collectsCount: 31,
      viewsCount: 980,
      publishedAt: daysAgo(15)
    },

    // === 公告 ===
    {
      authorId: admin.id,
      title: 'kapibala 社区 1.0 上线：一起把学习变成一件温柔的事',
      excerpt: '我们相信最深刻的学习来自温暖的社区。kapibala 正式开放注册，欢迎加入。',
      contentMarkdown: '## 写在上线前\n\nkapibala 的目标是…',
      category: '公告',
      type: 'ANNOUNCEMENT' as const,
      tags: ['公告', '上线'],
      pinned: true,
      featured: true,
      likesCount: 510,
      commentsCount: 128,
      collectsCount: 980,
      viewsCount: 30200,
      publishedAt: daysAgo(30)
    },

    // === 更多 AI 文章以丰富各话题 ===
    {
      authorId: mlops.id,
      title: 'vLLM vs TGI vs Ollama：LLM 推理框架选型指南',
      excerpt: '从吞吐量、延迟、易用性三个维度对比主流 LLM 推理框架。',
      contentMarkdown: '# LLM 推理框架对比\n\n## vLLM\n\n基于 PagedAttention...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', '推理', 'vLLM', 'MLOps'],
      featured: false,
      likesCount: 223,
      commentsCount: 61,
      collectsCount: 345,
      viewsCount: 11800,
      publishedAt: daysAgo(7)
    },
    {
      authorId: wenqing.id,
      title: 'Transformer 注意力机制可视化：从 Self-Attention 到 GQA',
      excerpt: '用交互式可视化理解 Transformer 的各种注意力变体。',
      contentMarkdown: '# 注意力机制可视化\n\n## Self-Attention\n\n最基础的注意力机制...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', 'Transformer', '可视化', '注意力'],
      featured: false,
      likesCount: 167,
      commentsCount: 34,
      collectsCount: 256,
      viewsCount: 7800,
      publishedAt: daysAgo(11)
    },
    {
      authorId: deepai.id,
      title: 'Mixture of Experts 深度解析：为什么 MoE 是大模型的未来？',
      excerpt: '从 Switch Transformer 到 Mixtral，解析 MoE 架构的演进和工程挑战。',
      contentMarkdown: '# MoE 深度解析\n\n## 稀疏激活的优势\n\n同样的参数量，只激活一部分专家...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', 'MoE', '大模型', '架构'],
      featured: false,
      likesCount: 198,
      commentsCount: 52,
      collectsCount: 312,
      viewsCount: 9200,
      publishedAt: daysAgo(9)
    },
    {
      authorId: linshu.id,
      title: 'AI 产品设计方法论：如何让用户信任 AI 的输出？',
      excerpt: '从 UX 角度探讨 AI 产品中的信任设计，包括透明度、可控性和错误处理。',
      contentMarkdown: '# AI 产品信任设计\n\n## 透明度原则\n\n让用户理解 AI 在做什么...',
      category: '产品',
      type: 'ARTICLE' as const,
      tags: ['AI', '产品', '设计', 'UX'],
      featured: false,
      likesCount: 134,
      commentsCount: 28,
      collectsCount: 189,
      viewsCount: 5600,
      publishedAt: daysAgo(13)
    },
    {
      authorId: diffuser.id,
      title: 'ComfyUI 工作流分享：高质量人像生成的完整 pipeline',
      excerpt: '分享一套经过调优的 ComfyUI 人像生成工作流，包含面部修复和超分辨率。',
      contentMarkdown: '# ComfyUI 人像工作流\n\n## 基础模型选择\n\n推荐使用 SDXL 或 Juggernaut XL...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['Diffusion', 'ComfyUI', 'AIGC', 'Stable Diffusion'],
      featured: false,
      likesCount: 245,
      commentsCount: 78,
      collectsCount: 412,
      viewsCount: 16800,
      publishedAt: daysAgo(4)
    },
    {
      authorId: mlops.id,
      title: 'RAG 中的 Embedding 模型选型：BGE vs E5 vs Jina',
      excerpt: '对比中文场景下主流 Embedding 模型的检索质量和推理性能。',
      contentMarkdown: '# Embedding 模型选型\n\n## 评测方法\n\n使用 MTEB 中文子集...',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['RAG', 'Embedding', 'LLM', '向量'],
      featured: false,
      likesCount: 156,
      commentsCount: 43,
      collectsCount: 234,
      viewsCount: 7200,
      publishedAt: daysAgo(6)
    },
    {
      authorId: antonio.id,
      title: 'WebAssembly + ONNX Runtime：在浏览器中运行 AI 模型',
      excerpt: '实战演示如何用 ONNX Runtime Web 在浏览器中运行轻量级 AI 模型。',
      contentMarkdown: '# 浏览器端 AI 推理\n\n## 技术方案\n\nONNX Runtime Web 支持 WebAssembly 和 WebGPU 后端...',
      category: '前端',
      type: 'ARTICLE' as const,
      tags: ['WebAssembly', 'AI', '前端', 'ONNX'],
      featured: false,
      likesCount: 112,
      commentsCount: 29,
      collectsCount: 178,
      viewsCount: 4800,
      publishedAt: daysAgo(14)
    },

    // === 演示创作者的文章 ===
    {
      authorId: demoCreator.id,
      title: '新手如何从 0 搭一个能用的 AI 问答机器人（含完整代码）',
      excerpt: '不谈高深理论，手把手用 DeepSeek + 一个向量库，带你两小时跑通一个真正能回答你私有资料的问答机器人。',
      contentMarkdown: '# 从 0 搭一个 AI 问答机器人\n\n## 你会用到什么\n\n- 一个大模型 API（这里用 DeepSeek）\n- 一个向量数据库（本地用 sqlite-vec 就够）\n- 50 行 Python\n\n## 第一步：把资料切片\n\n```python\nchunks = split_text(open("knowledge.md").read(), size=500)\n```\n\n## 第二步：向量化并入库\n\n## 第三步：检索 + 拼 prompt + 调用模型\n\n跑通之后，你就拥有了一个会读你资料的小助手。',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['LLM', 'RAG', '入门', 'DeepSeek'],
      featured: false,
      likesCount: 96,
      commentsCount: 21,
      collectsCount: 160,
      viewsCount: 4200,
      publishedAt: daysAgo(2)
    },

  ]

  // Compute scores for all posts
  for (const p of postsData) {
    ;(p as any).score = randomScore(p.likesCount, p.viewsCount, p.commentsCount)
  }

  for (const p of postsData) {
    const existing = await prisma.post.findFirst({ where: { title: p.title, authorId: p.authorId } })
    if (existing) {
      await prisma.post.update({ where: { id: existing.id }, data: p })
    } else {
      await prisma.post.create({ data: p })
    }
  }

  // ---- Comments for posts ---------------------------------------------------
  const allPosts = await prisma.post.findMany({ take: 10, orderBy: { viewsCount: 'desc' } })
  const commentUsers = [deepai, mlops, wenqing, diffuser, antonio, linshu, soma]
  const commentTemplates = [
    '非常清晰！请问 repeat_kv 会有额外显存开销吗？',
    '写得太好了，收藏了！期待后续更新。',
    '实测下来确实效果不错，推荐大家试试。',
    '请问这个方案在生产环境中稳定吗？',
    '感谢分享！学到了很多新知识。',
    '这个对比非常有价值，建议补充一下延迟数据。',
    '终于有人把这个讲清楚了，之前一直没搞懂。',
    '代码示例非常实用，已经在项目中用上了。',
    '请问作者有没有考虑过 xxx 的方案？',
    '这篇文章质量很高，希望能看到更多类似的内容。',
    '补充一下：在 A100 上测试结果会更好。',
    '请问数据集是公开的吗？想复现一下。',
    '非常详细的教程，跟着做了一遍，成功了！',
    '建议加上和 baseline 的对比图表。',
    '这个思路很新颖，值得深入研究。',
  ]
  const replyTemplates = [
    '确实会有一些，但相比 MHA 还是省了很多。',
    '谢谢！后续会继续更新的。',
    '生产环境用了半年了，非常稳定。',
    '可以参考官方文档的 benchmark 部分。',
    '同意，延迟数据确实很重要。',
    '不客气，一起学习进步！',
  ]
  for (const post of allPosts) {
    const existingComments = await prisma.comment.count({ where: { postId: post.id } })
    if (existingComments > 0) continue
    const numComments = 3 + Math.floor(Math.random() * 5)
    for (let i = 0; i < numComments; i++) {
      const author = commentUsers[i % commentUsers.length]
      const comment = await prisma.comment.create({
        data: {
          postId: post.id,
          authorId: author.id,
          content: commentTemplates[i % commentTemplates.length],
          likesCount: Math.floor(Math.random() * 30),
        }
      })
      // Add 1-2 replies to some comments
      if (i < 3) {
        const replyAuthor = commentUsers[(i + 2) % commentUsers.length]
        await prisma.comment.create({
          data: {
            postId: post.id,
            authorId: replyAuthor.id,
            parentId: comment.id,
            content: replyTemplates[i % replyTemplates.length],
            likesCount: Math.floor(Math.random() * 15),
          }
        })
      }
    }
  }

  // ---- 演示普通用户的真实活动（收藏 + 笔记）---------------------------------
  // 让 user01 登录后能立刻看到「我的收藏」和「我的笔记」里有内容，而不是空白页。
  const bookmarkTargets = await prisma.post.findMany({
    where: { type: 'ARTICLE' },
    orderBy: { viewsCount: 'desc' },
    take: 5,
  })
  for (const post of bookmarkTargets) {
    await prisma.bookmark.upsert({
      where: { userId_targetType_targetId: { userId: demoUser.id, targetType: 'post', targetId: post.id } },
      update: { targetTitle: post.title },
      create: {
        userId: demoUser.id,
        targetType: 'post',
        targetId: post.id,
        targetTitle: post.title,
        postId: post.id,
      },
    })
  }

  // 注意：NoteFolder 的复合唯一键含可空的 parentId，Prisma 不允许在唯一选择器里传 null，
  // 因此这里用 findFirst + create 代替 upsert。
  const demoFolder =
    (await prisma.noteFolder.findFirst({ where: { ownerId: demoUser.id, parentId: null, name: '我的 AI 学习笔记' } })) ??
    (await prisma.noteFolder.create({ data: { ownerId: demoUser.id, name: '我的 AI 学习笔记', orderIndex: 1 } }))
  const demoNotes = [
    {
      title: 'LLM 入门：先搞清楚这几个名词',
      contentMarkdown: '# LLM 入门名词\n\n- **Token**：模型处理文本的最小单位，约等于 0.75 个英文单词 / 1~2 个汉字。\n- **上下文窗口**：一次能塞进去的最大 token 数。\n- **Embedding**：把文本变成一串数字向量，用来做相似度检索。\n- **RAG**：检索增强生成，让模型先查资料再回答。\n\n> 记住：先会用，再深究原理。',
      tags: ['LLM', '入门', '笔记'],
    },
    {
      title: 'Prompt 写得好不好，差别真的很大',
      contentMarkdown: '# 写 Prompt 的几个习惯\n\n1. 给角色：「你是一名资深前端工程师」\n2. 给格式：明确要 Markdown / JSON / 表格\n3. 给例子：一两个示例胜过一段描述\n4. 给约束：字数、语气、要/不要做什么\n\n今天试了一下，加上例子之后输出稳定多了。',
      tags: ['Prompt', '技巧'],
    },
  ]
  let demoNoteOrder = 1
  for (const n of demoNotes) {
    const existing = await prisma.note.findFirst({ where: { ownerId: demoUser.id, title: n.title } })
    const data = {
      ownerId: demoUser.id,
      folderId: demoFolder.id,
      title: n.title,
      contentMarkdown: n.contentMarkdown,
      tags: n.tags,
      wordCount: n.contentMarkdown.length,
      orderIndex: demoNoteOrder++,
    }
    if (existing) await prisma.note.update({ where: { id: existing.id }, data })
    else await prisma.note.create({ data })
  }

  // ---- Models / Datasets / Tools --------------------------------------------
  const modelsData = [
    { authorId: wenqing.id, name: 'kapibala-zh-mini', displayName: 'kapibala-zh-mini 1.5B', description: '中英双语轻量级对话模型，面向移动端推理。', parameters: '1.5B', context: '8K', license: 'Apache-2.0', modality: 'text', tags: ['中文', '小模型', 'on-device', 'LLM'], downloadsCount: 3210, likesCount: 280 },
    { authorId: linshu.id, name: 'notella-vector', displayName: 'NotellaVector 256d', description: '为笔记场景优化的 256 维句向量模型。', parameters: '110M', context: '512', license: 'MIT', modality: 'embedding', tags: ['embedding', '笔记', 'RAG'], downloadsCount: 1820, likesCount: 190 },
    { authorId: antonio.id, name: 'glimpse-vl', displayName: 'Glimpse-VL 4B', description: '面向日常截图理解的多模态小模型。', parameters: '4B', context: '16K', license: 'Apache-2.0', modality: 'multimodal', tags: ['多模态', 'VLM', 'AI'], downloadsCount: 2410, likesCount: 233 },
    { authorId: deepai.id, name: 'deepseek-coder-lite', displayName: 'DeepSeek-Coder-Lite 3B', description: '轻量级代码生成模型，支持 30+ 编程语言。', parameters: '3B', context: '16K', license: 'Apache-2.0', modality: 'text', tags: ['代码', 'LLM', 'DeepSeek'], downloadsCount: 5600, likesCount: 412 },
    { authorId: mlops.id, name: 'bge-zh-large', displayName: 'BGE-zh-large', description: '中文检索增强生成场景的高质量 Embedding 模型。', parameters: '326M', context: '512', license: 'MIT', modality: 'embedding', tags: ['embedding', 'RAG', '中文', '检索'], downloadsCount: 8900, likesCount: 567 },
  ]
  for (const m of modelsData) {
    const existing = await prisma.model.findFirst({ where: { name: m.name } })
    if (existing) await prisma.model.update({ where: { id: existing.id }, data: m })
    else await prisma.model.create({ data: m })
  }

  const datasetsData = [
    { authorId: wenqing.id, name: '中文日常对话 100K', description: '从真实社区日常对话中脱敏筛选的中文对话集。', size: '62MB', rows: 100000, format: 'jsonl', license: 'CC-BY-4.0', tags: ['中文', '对话', 'LLM'], downloadsCount: 1210 },
    { authorId: linshu.id, name: '笔记场景 QA', description: '围绕笔记使用场景的 QA 数据集，含 12k 问答。', size: '24MB', rows: 12000, format: 'jsonl', license: 'MIT', tags: ['笔记', 'QA', 'RAG'], downloadsCount: 540 },
    { authorId: antonio.id, name: 'Glimpse Screenshots', description: '开发者常见界面截图理解训练集。', size: '1.2GB', rows: 20000, format: 'parquet', license: 'CC-BY-4.0', tags: ['截图', '多模态', 'VLM'], downloadsCount: 830 },
    { authorId: deepai.id, name: 'RLHF-Chinese-Pairs', description: '中文偏好对齐数据集，包含 50K 个 chosen/rejected 配对。', size: '180MB', rows: 50000, format: 'jsonl', license: 'Apache-2.0', tags: ['RLHF', 'DPO', '对齐', '中文'], downloadsCount: 3400 },
    { authorId: mlops.id, name: 'RAG-Benchmark-ZH', description: '中文 RAG 评测基准数据集，覆盖 8 个领域。', size: '95MB', rows: 8000, format: 'jsonl', license: 'MIT', tags: ['RAG', '评测', '中文', '检索'], downloadsCount: 2100 },
  ]
  for (const d of datasetsData) {
    const existing = await prisma.dataset.findFirst({ where: { name: d.name } })
    if (existing) await prisma.dataset.update({ where: { id: existing.id }, data: d })
    else await prisma.dataset.create({ data: d })
  }

  const toolsData = [
    { authorId: linshu.id, name: 'Notella', slug: 'notella', tagline: '本地优先的 AI 笔记', description: '专注 · 无广告 · 完全离线可用的 AI 笔记工具。', category: '笔记', pricing: 'freemium', url: 'https://notella.kapibala.dev', stars: 2380, tags: ['笔记', 'AI', '离线'] },
    { authorId: antonio.id, name: 'Glimpse CLI', slug: 'glimpse-cli', tagline: '终端 LLM 多工具', description: '把 claude / gpt / deepseek 揉到一起的终端工具。', category: '终端', pricing: 'free', url: 'https://github.com/kapibala/glimpse', stars: 980, tags: ['终端', 'CLI', 'LLM'] },
    { authorId: soma.id, name: 'Softpie Design', slug: 'softpie', tagline: '柔软的界面组件库', description: '一个以温柔清晰可爱为关键词的 Vue 组件库。', category: '设计', pricing: 'free', url: 'https://softpie.kapibala.dev', stars: 1540, tags: ['UI', '组件库', 'Vue'] },
    { authorId: wenqing.id, name: 'Cappuccino', slug: 'cappuccino', tagline: '会议纪要自动生成', description: '一键把会议录音转纪要 + 待办。', category: '效率', pricing: 'paid', url: 'https://cappuccino.kapibala.dev', stars: 620, tags: ['会议', '效率', 'AI'] },
    { authorId: deepai.id, name: 'LLM Bench', slug: 'llm-bench', tagline: 'LLM 评测一站式平台', description: '支持自定义评测集，一键对比多个模型的表现。', category: 'AI', pricing: 'freemium', url: 'https://llmbench.kapibala.dev', stars: 3200, tags: ['LLM', '评测', 'AI', '工具'] },
    { authorId: mlops.id, name: 'RAG Studio', slug: 'rag-studio', tagline: 'RAG 应用可视化构建', description: '拖拽式构建 RAG pipeline，支持多种向量数据库。', category: 'AI', pricing: 'freemium', url: 'https://ragstudio.kapibala.dev', stars: 1890, tags: ['RAG', 'AI', '向量数据库', '工具'] },
  ]
  for (const t of toolsData) {
    await prisma.tool.upsert({
      where: { slug: t.slug },
      update: t,
      create: t
    })
  }

  // ---- Videos / Skills / MCP ------------------------------------------------
  const videosData = [
    { authorId: linshu.id, title: '从草图到代码 · 48 分钟完成一个 Vue 3 小工具', description: '完整录屏演示从零搭建一个 Vue 3 + TypeScript 小工具的全过程，涵盖项目初始化、组件设计、状态管理到最终部署。', cover: 'https://picsum.photos/seed/video-1/640/360', duration: 2880, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4', tags: ['Vue', '教程', '前端'], viewsCount: 5210, likesCount: 310, publishedAt: daysAgo(8) },
    { authorId: wenqing.id, title: 'LLM 推理优化速通：KV-cache 到 speculative decoding', description: '深入讲解 LLM 推理加速的核心技术，从 KV-cache 原理到 speculative decoding 实现，配合代码演示。', cover: 'https://picsum.photos/seed/video-2/640/360', duration: 1620, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4', tags: ['LLM', '推理', 'AI'], viewsCount: 8120, likesCount: 512, publishedAt: daysAgo(5) },
    { authorId: antonio.id, title: 'WebGPU 入门：第一个 compute shader', description: '手把手教你编写第一个 WebGPU compute shader，理解 GPU 并行计算的基本概念。', cover: 'https://picsum.photos/seed/video-3/640/360', duration: 840, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', tags: ['WebGPU', '前端'], viewsCount: 3210, likesCount: 240, publishedAt: daysAgo(12) },
    { authorId: deepai.id, title: 'RLHF 从理论到实践：完整教程', description: '从 Reward Model 训练到 PPO/DPO 算法实现，完整讲解 RLHF 的理论基础和工程实践。', cover: 'https://picsum.photos/seed/video-4/640/360', duration: 3600, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4', tags: ['RLHF', 'LLM', 'AI'], viewsCount: 12400, likesCount: 780, publishedAt: daysAgo(3) },
    { authorId: mlops.id, title: 'RAG 系统搭建全流程演示', description: '从文档切片、向量化、检索到生成，演示 RAG 系统搭建的完整流程和最佳实践。', cover: 'https://picsum.photos/seed/video-5/640/360', duration: 2400, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4', tags: ['RAG', 'AI', '教程'], viewsCount: 6800, likesCount: 420, publishedAt: daysAgo(6) },
    { authorId: diffuser.id, title: 'Stable Diffusion 高级技巧：ControlNet 完全指南', description: '详解 ControlNet 的各种预处理器和控制模式，掌握精准控制图像生成的高级技巧。', cover: 'https://picsum.photos/seed/video-6/640/360', duration: 1800, playUrl: 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4', tags: ['Diffusion', 'ControlNet', 'AIGC'], viewsCount: 15600, likesCount: 890, publishedAt: daysAgo(2) },
  ]
  for (const v of videosData) {
    const existing = await prisma.video.findFirst({ where: { title: v.title } })
    if (existing) await prisma.video.update({ where: { id: existing.id }, data: v })
    else await prisma.video.create({ data: v })
  }

  const skillsData = [
    { authorId: linshu.id, name: '产品评审提问清单', description: '在产品评审会前，模型会帮你整理 10 条针对性问题。', category: '产品', tags: ['产品', '评审', 'AI'], prompt: '你是一名资深 PM，请基于以下产品方案给出…', downloadsCount: 820, likesCount: 130 },
    { authorId: wenqing.id, name: '论文要点速读', description: '输入 PDF 链接，一分钟内输出 tl;dr + 3 条批判性阅读角度。', category: '学术', tags: ['学术', '阅读', 'AI'], prompt: '请先读这篇论文，输出 tl;dr + 方法 + 限制…', downloadsCount: 1250, likesCount: 210 },
    { authorId: antonio.id, name: '代码风格检查官', description: '基于你项目的 ESLint 规则给出风格建议 + 修改 patch。', category: '编程', tags: ['编码', 'Lint', 'AI'], prompt: '你是一名严格的代码 reviewer…', downloadsCount: 610, likesCount: 88 },
    { authorId: deepai.id, name: 'Prompt 优化师', description: '帮你把模糊的 prompt 优化为结构化、高质量的指令。', category: 'AI', tags: ['Prompt', 'AI', 'LLM'], prompt: '你是一名 prompt 工程专家…', downloadsCount: 2100, likesCount: 340 },
    { authorId: mlops.id, name: '数据清洗助手', description: '分析数据集质量问题并给出清洗建议和脚本。', category: '数据', tags: ['数据', '清洗', 'AI'], prompt: '你是一名数据工程师…', downloadsCount: 980, likesCount: 156 },
  ]
  for (const s of skillsData) {
    const existing = await prisma.skill.findFirst({ where: { name: s.name, authorId: s.authorId } })
    if (existing) await prisma.skill.update({ where: { id: existing.id }, data: s })
    else await prisma.skill.create({ data: s })
  }

  const mcpData = [
    { authorId: linshu.id, name: 'Notella MCP', slug: 'notella-mcp', description: '暴露本地笔记的读写能力给任意 Claude 客户端。', url: 'https://github.com/kapibala/notella-mcp', capabilities: ['read', 'write', 'search'], tags: ['笔记', 'MCP', 'AI'], status: 'online' },
    { authorId: antonio.id, name: 'ScreenSight MCP', slug: 'screensight-mcp', description: '让模型读取屏幕截图并回答上下文问题。', url: 'https://github.com/kapibala/screensight-mcp', capabilities: ['screenshot', 'vision'], tags: ['多模态', 'MCP', 'AI'], status: 'online' },
    { authorId: deepai.id, name: 'CodeReview MCP', slug: 'codereview-mcp', description: '自动化代码审查，支持 PR 级别的 review。', url: 'https://github.com/kapibala/codereview-mcp', capabilities: ['read', 'analyze', 'comment'], tags: ['代码', 'MCP', 'Agent'], status: 'online' },
    { authorId: mlops.id, name: 'DataPipeline MCP', slug: 'datapipeline-mcp', description: '让 AI 模型操作数据处理 pipeline。', url: 'https://github.com/kapibala/datapipeline-mcp', capabilities: ['read', 'write', 'transform'], tags: ['数据', 'MCP', 'MLOps'], status: 'online' },
  ]
  for (const m of mcpData) {
    await prisma.mcpServer.upsert({ where: { slug: m.slug }, update: m, create: m })
  }

  // ---- Services (marketplace) -----------------------------------------------
  const servicesData = [
    {
      authorId: deepai.id,
      title: 'AI 模型生产部署全流程咨询',
      description: '提供从模型选型、量化、推理框架部署到监控告警的完整生产部署咨询，适合需要把 LLM 或多模态模型真正上线的团队。',
      category: 'deploy',
      price: 299 as any,
      cover: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1200&q=80',
      tags: ['部署', 'LLM', 'vLLM', 'K8s'],
      status: 'ACTIVE' as const,
      rating: 0 as any,
      reviewsCount: 0,
      ordersCount: 0,
      responseTime: '1h内'
    },
    {
      authorId: mlops.id,
      title: '企业级 RAG 系统架构设计',
      description: '围绕知识库切分、向量检索、重排序和在线评测，提供企业级 RAG 系统方案设计与实施建议，支持从 POC 到生产演进。',
      category: 'dev',
      price: 1999 as any,
      cover: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80',
      tags: ['RAG', '架构', '检索增强', '评测'],
      status: 'ACTIVE' as const,
      rating: 0 as any,
      reviewsCount: 0,
      ordersCount: 0,
      responseTime: '24h内'
    },
    {
      authorId: diffuser.id,
      title: 'AIGC 视觉资产定制与 LoRA 训练',
      description: '提供人物风格 LoRA、商品图生成、品牌视觉一致性训练与工作流搭建服务，适合营销与内容团队快速建立高质量出图体系。',
      category: 'other',
      price: 899 as any,
      cover: 'https://images.unsplash.com/photo-1516321497487-e288fb19713f?auto=format&fit=crop&w=1200&q=80',
      tags: ['AIGC', 'LoRA', 'Diffusion', '视觉'],
      status: 'ACTIVE' as const,
      rating: 0 as any,
      reviewsCount: 0,
      ordersCount: 0,
      responseTime: '12h内'
    },
    {
      authorId: antonio.id,
      title: 'AI 应用代码审查与性能优化',
      description: '针对 Vue、Node、推理服务与前端工程化链路提供代码审查、架构优化和性能诊断，适合已有项目的迭代提效。',
      category: 'review',
      price: 599 as any,
      cover: 'https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=1200&q=80',
      tags: ['代码审查', '性能优化', 'Vue', 'Node'],
      status: 'ACTIVE' as const,
      rating: 0 as any,
      reviewsCount: 0,
      ordersCount: 0,
      responseTime: '6h内'
    },
  ]
  const seededServices = [] as Array<any>
  for (const s of servicesData) {
    const existing = await prisma.service.findFirst({ where: { title: s.title, authorId: s.authorId } })
    const service = existing
      ? await prisma.service.update({ where: { id: existing.id }, data: s })
      : await prisma.service.create({ data: s })
    seededServices.push(service)
  }

  const serviceOrdersData = [
    { serviceTitle: 'AI 模型生产部署全流程咨询', buyerId: linshu.id, sellerId: deepai.id, amount: 299 as any, status: 'COMPLETED' as const, rating: 5, review: '非常专业，部署路径和监控方案都能直接落地。', requirement: '需要为 7B 模型搭建线上推理集群。' },
    { serviceTitle: 'AI 模型生产部署全流程咨询', buyerId: antonio.id, sellerId: deepai.id, amount: 299 as any, status: 'COMPLETED' as const, rating: 5, review: '沟通清晰，推理框架选型很到位。', requirement: '希望比较 vLLM 与 TGI 的上线成本。' },
    { serviceTitle: 'AI 模型生产部署全流程咨询', buyerId: soma.id, sellerId: deepai.id, amount: 299 as any, status: 'COMPLETED' as const, rating: 4, review: '给出的容量预估和监控埋点很实用，节省了我们不少试错时间。', requirement: '想把内部客服模型迁移到 GPU 集群。' },
    { serviceTitle: 'AI 模型生产部署全流程咨询', buyerId: wenqing.id, sellerId: deepai.id, amount: 299 as any, status: 'COMPLETED' as const, rating: 5, review: '不仅讲清楚了部署流程，还顺带梳理了灰度发布方案。', requirement: '需要支持海外节点的多地域推理服务。' },
    { serviceTitle: '企业级 RAG 系统架构设计', buyerId: wenqing.id, sellerId: mlops.id, amount: 1999 as any, status: 'COMPLETED' as const, rating: 5, review: '从索引设计到评测指标都给得很完整。', requirement: '需要支持公司内部知识库问答。' },
    { serviceTitle: '企业级 RAG 系统架构设计', buyerId: diffuser.id, sellerId: mlops.id, amount: 1999 as any, status: 'COMPLETED' as const, rating: 5, review: '对召回分层和重排序链路的建议非常专业，适合真实生产环境。', requirement: '我们需要多租户知识库与权限隔离方案。' },
    { serviceTitle: '企业级 RAG 系统架构设计', buyerId: linshu.id, sellerId: mlops.id, amount: 1999 as any, status: 'COMPLETED' as const, rating: 4, review: '交付文档很扎实，评测体系部分尤其有帮助。', requirement: '计划做面向客服团队的问答 Copilot。' },
    { serviceTitle: '企业级 RAG 系统架构设计', buyerId: soma.id, sellerId: mlops.id, amount: 1999 as any, status: 'COMPLETED' as const, rating: 5, review: '把 POC 阶段最容易踩坑的地方都提前说明了。', requirement: '需要一个适合金融合规场景的 RAG 架构。' },
    { serviceTitle: 'AIGC 视觉资产定制与 LoRA 训练', buyerId: linshu.id, sellerId: diffuser.id, amount: 899 as any, status: 'COMPLETED' as const, rating: 5, review: 'LoRA 训练素材规范写得很细，团队拿来就能执行。', requirement: '想为品牌活动页训练统一人物风格。' },
    { serviceTitle: 'AIGC 视觉资产定制与 LoRA 训练', buyerId: antonio.id, sellerId: diffuser.id, amount: 899 as any, status: 'COMPLETED' as const, rating: 4, review: '工作流建议很完整，适合电商团队批量出图。', requirement: '需要搭建商品图批量生成与质检流程。' },
    { serviceTitle: 'AIGC 视觉资产定制与 LoRA 训练', buyerId: wenqing.id, sellerId: diffuser.id, amount: 899 as any, status: 'COMPLETED' as const, rating: 5, review: '风格校准和参数模板都很到位，复用性高。', requirement: '希望搭建一套适合知识付费海报的出图体系。' },
    { serviceTitle: 'AI 应用代码审查与性能优化', buyerId: soma.id, sellerId: antonio.id, amount: 599 as any, status: 'COMPLETED' as const, rating: 4, review: '前端与服务端瓶颈都定位得很准，建议可操作性强。', requirement: '希望优化 Web 端首屏与接口耗时。' },
    { serviceTitle: 'AI 应用代码审查与性能优化', buyerId: deepai.id, sellerId: antonio.id, amount: 599 as any, status: 'COMPLETED' as const, rating: 5, review: '对 Vue 打包体积与接口串行问题的分析非常直接。', requirement: '希望降低管理后台首屏体积并梳理接口 waterfall。' },
    { serviceTitle: 'AI 应用代码审查与性能优化', buyerId: mlops.id, sellerId: antonio.id, amount: 599 as any, status: 'COMPLETED' as const, rating: 5, review: '不仅指出问题，还给了具体的性能优化优先级。', requirement: '需要优化 Node API 的慢查询和前端渲染卡顿。' },
  ]
  for (const order of serviceOrdersData) {
    // `serviceTitle` 只是用来定位 service，并不是 ServiceOrder 的字段，写库前必须剥离
    const { serviceTitle, ...orderData } = order
    const service = seededServices.find((item) => item.title === serviceTitle)
    if (!service) continue
    const existing = await prisma.serviceOrder.findFirst({
      where: {
        serviceId: service.id,
        buyerId: orderData.buyerId,
        sellerId: orderData.sellerId,
        requirement: orderData.requirement,
      }
    })
    if (existing) {
      await prisma.serviceOrder.update({ where: { id: existing.id }, data: { ...orderData, serviceId: service.id } })
    } else {
      await prisma.serviceOrder.create({ data: { ...orderData, serviceId: service.id } })
    }
  }

  for (const service of seededServices) {
    const completedOrders = await prisma.serviceOrder.findMany({
      where: { serviceId: service.id, status: 'COMPLETED' },
      select: { rating: true }
    })
    const ratedOrders = completedOrders.filter((item) => item.rating !== null)
    const avgRating = ratedOrders.length
      ? Math.round((ratedOrders.reduce((sum, item) => sum + Number(item.rating || 0), 0) / ratedOrders.length) * 10) / 10
      : 0

    await prisma.service.update({
      where: { id: service.id },
      data: {
        rating: avgRating as any,
        reviewsCount: ratedOrders.length,
        ordersCount: completedOrders.length,
      }
    })
  }

  // ---- Learn tracks ---------------------------------------------------------
  const tracks = [
    { title: '前端工程师', color: '#6b9bc4', orderIndex: 1, description: '从基础到架构，系统构建现代前端工程能力。' },
    { title: 'LLM 应用工程师', color: '#b58f6a', orderIndex: 2, description: '从 prompt 到系统，把大模型落地成产品。' },
    { title: '独立开发者', color: '#7da28c', orderIndex: 3, description: '把一个想法变成可持续服务的全链条。' }
  ]
  for (const tk of tracks) {
    const existing = await prisma.learnTrack.findFirst({ where: { title: tk.title } })
    const track = existing
      ? await prisma.learnTrack.update({ where: { id: existing.id }, data: tk })
      : await prisma.learnTrack.create({ data: tk })

    const nodes = [
      { title: 'HTML / CSS / JS 基础', level: 1, kind: 'concept', orderIndex: 1, description: '三驾马车，掌握文档流、盒模型与事件循环。' },
      { title: '主流框架：Vue / React', level: 2, kind: 'framework', orderIndex: 2, description: '挑一个主力、一个备选，理解响应式与虚拟 DOM。' },
      { title: '工程化与构建', level: 2, kind: 'practice', orderIndex: 3, description: 'Vite / Turbopack / Monorepo / CI。' },
      { title: '性能与可观测性', level: 3, kind: 'practice', orderIndex: 4, description: 'Core Web Vitals、Sentry、Profiler。' },
      { title: '前端架构与团队协作', level: 4, kind: 'architecture', orderIndex: 5, description: 'Design System、API 契约、组件协作。' }
    ]
    for (const n of nodes) {
      const exists = await prisma.learnNode.findFirst({ where: { trackId: track.id, title: n.title } })
      if (!exists) {
        await prisma.learnNode.create({ data: { ...n, trackId: track.id } })
      }
    }
  }

  // ---- Wallets for everyone -------------------------------------------------
  for (const u of allUsers) {
    await prisma.wallet.upsert({
      where: { userId: u.id },
      update: {},
      create: { userId: u.id, points: 1000, cashCny: 88.0 as any }
    })
  }

  // ---- Welcome notifications ------------------------------------------------
  for (const u of [linshu, antonio, wenqing, soma, deepai, mlops, diffuser, demoCreator, demoUser]) {
    const existing = await prisma.notification.findFirst({ where: { userId: u.id, type: 'SYSTEM', title: '欢迎加入 kapibala' } })
    if (!existing) {
      await prisma.notification.create({
        data: {
          userId: u.id,
          type: 'SYSTEM',
          title: '欢迎加入 kapibala',
          body: '你的账户已准备就绪，点击右上角开始发布第一篇内容吧',
          refUrl: '/space'
        }
      })
    }
  }

  console.log('✅ Seed done.')
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(async () => { await prisma.$disconnect() })
