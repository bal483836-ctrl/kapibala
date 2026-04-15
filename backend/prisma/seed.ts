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
    bio: '一只会写代码的水豚 🦫',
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

  // ---- Posts -----------------------------------------------------------------
  const postsData = [
    {
      authorId: linshu.id,
      title: '从 0 到 1 构建本地优先的笔记应用 — 我的设计笔记',
      excerpt: '用 WebGPU 做向量索引，用 CRDT 做协作，一步步把 Notion 重新想象一次。',
      contentMarkdown: '# 本地优先的笔记应用\n\n在与 10 位重度笔记用户深谈之后，我意识到传统云笔记的三个致命问题…\n\n## 一、体验的断点\n\n* 同步延迟造成的「我是否丢失」焦虑\n* 跨设备格式不一致\n* 离线期间的 conflict\n\n## 二、本地优先的承诺\n\n> Local-first software, as defined by Ink & Switch, …\n\n## 三、技术选型\n\n- 存储: SQLite + FTS5\n- 索引: WebGPU 向量检索\n- 协作: Yjs CRDT over WebRTC\n\n期待和你一起讨论 👋',
      category: '设计',
      type: 'ARTICLE' as const,
      tags: ['设计', 'WebGPU', 'Notion', '本地优先'],
      featured: true,
      likesCount: 128,
      commentsCount: 42,
      collectsCount: 312,
      viewsCount: 9840,
      publishedAt: new Date()
    },
    {
      authorId: antonio.id,
      title: '把一个 React 应用在 24 小时内迁移到 Vue 3 的真实记录',
      excerpt: '只改 UI 不改状态逻辑，只改一次不漫 refactor，工程师如何在可控的节奏里迁移技术栈？',
      contentMarkdown: '# 24h 迁移记录\n\n## 背景\n\n团队原有一个 45k 行的 React 17 代码，近期决定迁 Vue 3，原因是…\n\n## Day 1: 读遍所有组件，分三档\n- 可直接替换: 约 60%\n- 需轻微改写: 约 30%\n- 必须重写: 10% (主要是依赖 hooks 的)\n\n```ts\nexport function useSomething() {\n  // …\n}\n```\n',
      category: '前端',
      type: 'ARTICLE' as const,
      tags: ['Vue', 'React', '迁移', '前端'],
      featured: true,
      likesCount: 89,
      commentsCount: 31,
      collectsCount: 210,
      viewsCount: 5210,
      publishedAt: new Date()
    },
    {
      authorId: wenqing.id,
      title: '2024 小模型 on-device 推理横评：3B 还是 7B ？',
      excerpt: '在 M2 Air / RTX 3060 / iPhone 15 Pro 上实测 8 个开源小模型的 TPS 和显存占用。',
      contentMarkdown: '# 小模型 on-device 横评\n\n| 模型 | 参数 | TPS | 显存 | 评分 |\n|---|---|---|---|---|\n| Gemma 2B | 2B | 38 | 2.1G | ⭐⭐⭐⭐ |\n| Phi-3-mini | 3.8B | 29 | 3.0G | ⭐⭐⭐⭐⭐ |\n| Qwen 1.5 4B | 4B | 22 | 3.5G | ⭐⭐⭐⭐ |\n\n## 结论\n\n3B 是目前 M2/3060 跑 on-device 的甜点位…',
      category: 'AI',
      type: 'ARTICLE' as const,
      tags: ['大模型', 'AI', '评测', 'on-device'],
      featured: true,
      likesCount: 256,
      commentsCount: 88,
      collectsCount: 521,
      viewsCount: 15120,
      publishedAt: new Date()
    },
    {
      authorId: soma.id,
      title: '请问有没有独立开发者使用 Cloudflare Workers + D1 的生产经验？',
      excerpt: '想把一个 1000 DAU 的小工具搬到 CF 无服务器架构，主要关心冷启动、存储和成本。',
      contentMarkdown: '# 关于 CF Workers + D1 的疑问\n\n我的应用场景：\n\n- 1000 DAU\n- 主要写入是每用户每天 20 条记录\n- 查询以列表 + 单条读为主\n\n担心:\n1. D1 现阶段的 beta 稳定性\n2. Workers 冷启动\n3. 跨区域复制延迟\n\n欢迎有经验的朋友分享 🙌',
      category: '社区',
      type: 'QUESTION' as const,
      tags: ['Cloudflare', '架构', '独立开发'],
      likesCount: 42,
      commentsCount: 24,
      collectsCount: 31,
      viewsCount: 980,
      publishedAt: new Date()
    },
    {
      authorId: admin.id,
      title: '📢 kapibala 社区 1.0 上线：一起把学习变成一件温柔的事',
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
      publishedAt: new Date()
    }
  ]

  for (const p of postsData) {
    const existing = await prisma.post.findFirst({ where: { title: p.title, authorId: p.authorId } })
    if (existing) {
      await prisma.post.update({ where: { id: existing.id }, data: p })
    } else {
      await prisma.post.create({ data: p })
    }
  }

  // ---- Models / Datasets / Tools --------------------------------------------
  const modelsData = [
    { authorId: wenqing.id, name: 'kapibala-zh-mini', displayName: 'kapibala-zh-mini 1.5B', description: '中英双语轻量级对话模型，面向移动端推理。', parameters: '1.5B', context: '8K', license: 'Apache-2.0', modality: 'text', tags: ['中文', '小模型', 'on-device'], downloadsCount: 3210, likesCount: 280 },
    { authorId: linshu.id, name: 'notella-vector', displayName: 'NotellaVector 256d', description: '为笔记场景优化的 256 维句向量模型。', parameters: '110M', context: '512', license: 'MIT', modality: 'embedding', tags: ['embedding', '笔记'], downloadsCount: 1820, likesCount: 190 },
    { authorId: antonio.id, name: 'glimpse-vl', displayName: 'Glimpse-VL 4B', description: '面向日常截图理解的多模态小模型。', parameters: '4B', context: '16K', license: 'Apache-2.0', modality: 'multimodal', tags: ['多模态', 'VLM'], downloadsCount: 2410, likesCount: 233 }
  ]
  for (const m of modelsData) {
    const existing = await prisma.model.findFirst({ where: { name: m.name } })
    if (existing) await prisma.model.update({ where: { id: existing.id }, data: m })
    else await prisma.model.create({ data: m })
  }

  const datasetsData = [
    { authorId: wenqing.id, name: '中文日常对话 100K', description: '从真实社区日常对话中脱敏筛选的中文对话集。', size: '62MB', rows: 100000, format: 'jsonl', license: 'CC-BY-4.0', tags: ['中文', '对话'], downloadsCount: 1210 },
    { authorId: linshu.id, name: '笔记场景 QA', description: '围绕笔记使用场景的 QA 数据集，含 12k 问答。', size: '24MB', rows: 12000, format: 'jsonl', license: 'MIT', tags: ['笔记', 'QA'], downloadsCount: 540 },
    { authorId: antonio.id, name: 'Glimpse Screenshots', description: '开发者常见界面截图理解训练集。', size: '1.2GB', rows: 20000, format: 'parquet', license: 'CC-BY-4.0', tags: ['截图', '多模态'], downloadsCount: 830 }
  ]
  for (const d of datasetsData) {
    const existing = await prisma.dataset.findFirst({ where: { name: d.name } })
    if (existing) await prisma.dataset.update({ where: { id: existing.id }, data: d })
    else await prisma.dataset.create({ data: d })
  }

  const toolsData = [
    { authorId: linshu.id, name: 'Notella', slug: 'notella', tagline: '本地优先的 AI 笔记', description: '专注 · 无广告 · 完全离线可用的 AI 笔记工具。', category: '笔记', pricing: 'freemium', url: 'https://notella.kapibala.dev', stars: 2380, tags: ['笔记', 'AI', '离线'] },
    { authorId: antonio.id, name: 'Glimpse CLI', slug: 'glimpse-cli', tagline: '终端 LLM 多工具', description: '把 claude / gpt / deepseek 揉到一起的终端工具。', category: '终端', pricing: 'free', url: 'https://github.com/kapibala/glimpse', stars: 980, tags: ['终端', 'CLI', 'LLM'] },
    { authorId: soma.id, name: 'Softpie Design', slug: 'softpie', tagline: '柔软的界面组件库', description: '一个以「温柔 · 清晰 · 可爱」为关键词的 Vue 组件库。', category: '设计', pricing: 'free', url: 'https://softpie.kapibala.dev', stars: 1540, tags: ['UI', '组件库'] },
    { authorId: wenqing.id, name: 'Cappuccino', slug: 'cappuccino', tagline: '会议纪要自动生成', description: '一键把会议录音转纪要 + 待办。', category: '效率', pricing: 'paid', url: 'https://cappuccino.kapibala.dev', stars: 620, tags: ['会议', '效率'] }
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
    { authorId: linshu.id, title: '从草图到代码 · 48 分钟完成一个 Vue 3 小工具', cover: 'https://picsum.photos/seed/video-1/640/360', duration: 2880, playUrl: 'https://example.com/video-1.mp4', tags: ['Vue', '教程'], viewsCount: 5210, likesCount: 310, publishedAt: new Date() },
    { authorId: wenqing.id, title: 'LLM 推理优化速通：KV-cache 到 speculative decoding', cover: 'https://picsum.photos/seed/video-2/640/360', duration: 1620, playUrl: 'https://example.com/video-2.mp4', tags: ['LLM', '推理'], viewsCount: 8120, likesCount: 512, publishedAt: new Date() },
    { authorId: antonio.id, title: 'WebGPU 入门：第一个 compute shader', cover: 'https://picsum.photos/seed/video-3/640/360', duration: 840, playUrl: 'https://example.com/video-3.mp4', tags: ['WebGPU'], viewsCount: 3210, likesCount: 240, publishedAt: new Date() }
  ]
  for (const v of videosData) {
    const existing = await prisma.video.findFirst({ where: { title: v.title } })
    if (existing) await prisma.video.update({ where: { id: existing.id }, data: v })
    else await prisma.video.create({ data: v })
  }

  const skillsData = [
    { authorId: linshu.id, name: '产品评审提问清单', description: '在产品评审会前，模型会帮你整理 10 条针对性问题。', category: '产品', tags: ['产品', '评审'], prompt: '你是一名资深 PM，请基于以下产品方案给出…', downloadsCount: 820, likesCount: 130 },
    { authorId: wenqing.id, name: '论文要点速读', description: '输入 PDF 链接，一分钟内输出 tl;dr + 3 条批判性阅读角度。', category: '学术', tags: ['学术', '阅读'], prompt: '请先读这篇论文，输出 tl;dr + 方法 + 限制…', downloadsCount: 1250, likesCount: 210 },
    { authorId: antonio.id, name: '代码风格检查官', description: '基于你项目的 ESLint 规则给出风格建议 + 修改 patch。', category: '编程', tags: ['编码', 'Lint'], prompt: '你是一名严格的代码 reviewer…', downloadsCount: 610, likesCount: 88 }
  ]
  for (const s of skillsData) {
    const existing = await prisma.skill.findFirst({ where: { name: s.name, authorId: s.authorId } })
    if (existing) await prisma.skill.update({ where: { id: existing.id }, data: s })
    else await prisma.skill.create({ data: s })
  }

  const mcpData = [
    { authorId: linshu.id, name: 'Notella MCP', slug: 'notella-mcp', description: '暴露本地笔记的读写能力给任意 Claude 客户端。', url: 'https://github.com/kapibala/notella-mcp', capabilities: ['read', 'write', 'search'], tags: ['笔记', 'mcp'], status: 'online' },
    { authorId: antonio.id, name: 'ScreenSight MCP', slug: 'screensight-mcp', description: '让模型读取屏幕截图并回答上下文问题。', url: 'https://github.com/kapibala/screensight-mcp', capabilities: ['screenshot', 'vision'], tags: ['多模态', 'mcp'], status: 'online' }
  ]
  for (const m of mcpData) {
    await prisma.mcpServer.upsert({ where: { slug: m.slug }, update: m, create: m })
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
  for (const u of [admin, linshu, antonio, wenqing, soma]) {
    await prisma.wallet.upsert({
      where: { userId: u.id },
      update: {},
      create: { userId: u.id, points: 1000, cashCny: 88.0 as any }
    })
  }

  // ---- A couple of welcome notifications for the demo accounts --------------
  for (const u of [linshu, antonio, wenqing, soma]) {
    const existing = await prisma.notification.findFirst({ where: { userId: u.id, type: 'SYSTEM', title: '欢迎加入 kapibala' } })
    if (!existing) {
      await prisma.notification.create({
        data: {
          userId: u.id,
          type: 'SYSTEM',
          title: '欢迎加入 kapibala',
          body: '你的账户已准备就绪，点击右上角开始发布第一篇内容吧 ✨',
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
