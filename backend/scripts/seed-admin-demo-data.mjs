import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'

const prisma = new PrismaClient()

const now = new Date()
const day = 24 * 60 * 60 * 1000

const users = {
  admin: { username: 'adminops', nickname: 'Admin Ops', role: 'ADMIN' },
  creator: { username: 'creator_demo', nickname: '内容创作者', role: 'CREATOR' },
  buyer: { username: 'buyer_demo', nickname: '采购买家', role: 'USER' },
  seller: { username: 'seller_demo', nickname: '服务卖家', role: 'CREATOR' },
  risk: { username: 'risk_demo', nickname: '风控观察员', role: 'USER' },
}

async function upsertUser({ username, nickname, role, bio, deletedAt = null, lastLoginAt = now }) {
  const passwordHash = await argon2.hash('Kapibala@2026!')
  return prisma.user.upsert({
    where: { username },
    update: { nickname, role, bio, deletedAt, lastLoginAt, passwordHash },
    create: { username, nickname, role, bio, lastLoginAt, passwordHash, wallet: { create: {} } },
  })
}

async function main() {
  const admin = await upsertUser({ ...users.admin, bio: '后台值班管理员' })
  const creator = await upsertUser({ ...users.creator, bio: '负责内容与栏目发布' })
  const buyer = await upsertUser({ ...users.buyer, bio: '经常下单的采购方' })
  const seller = await upsertUser({ ...users.seller, bio: '提供商单交付服务' })
  const risk = await upsertUser({ ...users.risk, bio: '曾被风控观察的普通用户' })

  await prisma.wallet.upsert({ where: { userId: creator.id }, update: { cashCny: 820, frozenCny: 120, points: 1200 }, create: { userId: creator.id, cashCny: 820, frozenCny: 120, points: 1200 } })
  await prisma.wallet.upsert({ where: { userId: buyer.id }, update: { cashCny: 1680, frozenCny: 899, points: 420 }, create: { userId: buyer.id, cashCny: 1680, frozenCny: 899, points: 420 } })
  await prisma.wallet.upsert({ where: { userId: seller.id }, update: { cashCny: 2460, frozenCny: 300, points: 930 }, create: { userId: seller.id, cashCny: 2460, frozenCny: 300, points: 930 } })
  await prisma.wallet.upsert({ where: { userId: risk.id }, update: { cashCny: 360, frozenCny: 180, points: 88 }, create: { userId: risk.id, cashCny: 360, frozenCny: 180, points: 88 } })

  const verification = await prisma.userVerification.upsert({
    where: { userId: risk.id },
    update: {
      realName: '张风控',
      idNumberHash: 'hash-risk-demo-id',
      idNumberMasked: '1101********2233',
      status: 'RISK_REVIEW',
      reviewStatus: 'PENDING',
      riskDecision: 'REVIEW',
      submittedAt: new Date(now.getTime() - day),
      riskReason: '证件与历史提现行为存在异常关联',
    },
    create: {
      userId: risk.id,
      realName: '张风控',
      idNumberHash: 'hash-risk-demo-id',
      idNumberMasked: '1101********2233',
      status: 'RISK_REVIEW',
      reviewStatus: 'PENDING',
      riskDecision: 'REVIEW',
      submittedAt: new Date(now.getTime() - day),
      riskReason: '证件与历史提现行为存在异常关联',
    },
  })

  const bankActive = await prisma.bankAccount.upsert({
    where: { id: 'bankacct_active_demo' },
    update: {
      userId: seller.id,
      verificationId: null,
      bankName: '招商银行',
      bankCode: 'CMB',
      cardHolderName: '服务卖家',
      cardNumberHash: 'card-hash-seller-demo',
      cardLast4: '1024',
      status: 'ACTIVE',
      riskDecision: 'PASS',
      isDefault: true,
      verified: true,
      submittedAt: new Date(now.getTime() - 3 * day),
      reviewedAt: new Date(now.getTime() - 2 * day),
    },
    create: {
      id: 'bankacct_active_demo',
      userId: seller.id,
      bankName: '招商银行',
      bankCode: 'CMB',
      cardHolderName: '服务卖家',
      cardNumberHash: 'card-hash-seller-demo',
      cardLast4: '1024',
      status: 'ACTIVE',
      riskDecision: 'PASS',
      isDefault: true,
      verified: true,
      submittedAt: new Date(now.getTime() - 3 * day),
      reviewedAt: new Date(now.getTime() - 2 * day),
    },
  })

  const bankRisk = await prisma.bankAccount.upsert({
    where: { id: 'bankacct_risk_demo' },
    update: {
      userId: risk.id,
      verificationId: verification.id,
      bankName: '中国银行',
      bankCode: 'BOC',
      cardHolderName: '张风控',
      cardNumberHash: 'card-hash-risk-demo',
      cardLast4: '7741',
      status: 'RISK_HOLD',
      riskDecision: 'REVIEW',
      isDefault: true,
      verified: false,
      submittedAt: new Date(now.getTime() - day),
      riskReason: '预留手机号与实名资料不一致',
    },
    create: {
      id: 'bankacct_risk_demo',
      userId: risk.id,
      verificationId: verification.id,
      bankName: '中国银行',
      bankCode: 'BOC',
      cardHolderName: '张风控',
      cardNumberHash: 'card-hash-risk-demo',
      cardLast4: '7741',
      status: 'RISK_HOLD',
      riskDecision: 'REVIEW',
      isDefault: true,
      verified: false,
      submittedAt: new Date(now.getTime() - day),
      riskReason: '预留手机号与实名资料不一致',
    },
  })

  const txWithdraw = await prisma.transaction.upsert({
    where: { id: 'tx_withdraw_demo' },
    update: { userId: seller.id, kind: 'WITHDRAW', amount: 300, status: 'PENDING', description: '服务订单收益提现' },
    create: { id: 'tx_withdraw_demo', userId: seller.id, kind: 'WITHDRAW', amount: 300, status: 'PENDING', description: '服务订单收益提现' },
  })

  await prisma.withdrawalRequest.upsert({
    where: { id: 'withdraw_demo_pending' },
    update: {
      userId: seller.id,
      bankAccountId: bankActive.id,
      transactionId: txWithdraw.id,
      amount: 300,
      status: 'UNDER_REVIEW',
      riskDecision: 'PASS',
      requestedAt: new Date(now.getTime() - 10 * 60 * 60 * 1000),
      metadata: { source: 'demo-seed' },
    },
    create: {
      id: 'withdraw_demo_pending',
      userId: seller.id,
      bankAccountId: bankActive.id,
      transactionId: txWithdraw.id,
      amount: 300,
      status: 'UNDER_REVIEW',
      riskDecision: 'PASS',
      requestedAt: new Date(now.getTime() - 10 * 60 * 60 * 1000),
      metadata: { source: 'demo-seed' },
    },
  })

  const postPublished = await prisma.post.upsert({
    where: { id: 'post_ops_seed_1' },
    update: {
      authorId: creator.id,
      title: 'Kapibala 商业化工作台本周上线节奏',
      excerpt: '梳理内容治理、财务审核与服务交付的联动节奏，便于平台值班管理员统一处理。',
      contentMarkdown: '运营值班需要统一查看内容、资金和订单三个风险入口。',
      contentHtml: '<p>运营值班需要统一查看内容、资金和订单三个风险入口。</p>',
      category: 'operations',
      tags: ['运营', '后台', '风控'],
      visibility: 'PUBLIC',
      publishedAt: new Date(now.getTime() - 2 * day),
      featured: true,
      viewsCount: 142,
      likesCount: 12,
    },
    create: {
      id: 'post_ops_seed_1',
      authorId: creator.id,
      title: 'Kapibala 商业化工作台本周上线节奏',
      excerpt: '梳理内容治理、财务审核与服务交付的联动节奏，便于平台值班管理员统一处理。',
      contentMarkdown: '运营值班需要统一查看内容、资金和订单三个风险入口。',
      contentHtml: '<p>运营值班需要统一查看内容、资金和订单三个风险入口。</p>',
      category: 'operations',
      tags: ['运营', '后台', '风控'],
      visibility: 'PUBLIC',
      publishedAt: new Date(now.getTime() - 2 * day),
      featured: true,
      viewsCount: 142,
      likesCount: 12,
    },
  })

  await prisma.post.upsert({
    where: { id: 'post_ops_seed_2' },
    update: {
      authorId: risk.id,
      title: '未经核验的资金教程示例',
      excerpt: '这是一条待治理样本，用于测试后台下架、隐藏与恢复动作。',
      contentMarkdown: '示例内容，用于测试管理员审核动作。',
      contentHtml: '<p>示例内容，用于测试管理员审核动作。</p>',
      category: 'risk',
      tags: ['审核', '风控'],
      visibility: 'PRIVATE',
      publishedAt: null,
      featured: false,
      viewsCount: 8,
      likesCount: 0,
    },
    create: {
      id: 'post_ops_seed_2',
      authorId: risk.id,
      title: '未经核验的资金教程示例',
      excerpt: '这是一条待治理样本，用于测试后台下架、隐藏与恢复动作。',
      contentMarkdown: '示例内容，用于测试管理员审核动作。',
      contentHtml: '<p>示例内容，用于测试管理员审核动作。</p>',
      category: 'risk',
      tags: ['审核', '风控'],
      visibility: 'PRIVATE',
      viewsCount: 8,
      likesCount: 0,
    },
  })

  await prisma.note.upsert({
    where: { id: 'note_seed_public' },
    update: {
      ownerId: creator.id,
      title: '后台迁移清单',
      contentMarkdown: '前端、后端、运营流程三项需要同时确认。',
      contentHtml: '<p>前端、后端、运营流程三项需要同时确认。</p>',
      tags: ['迁移', '管理台'],
      isPublic: true,
      pinned: true,
      wordCount: 38,
    },
    create: {
      id: 'note_seed_public',
      ownerId: creator.id,
      title: '后台迁移清单',
      contentMarkdown: '前端、后端、运营流程三项需要同时确认。',
      contentHtml: '<p>前端、后端、运营流程三项需要同时确认。</p>',
      tags: ['迁移', '管理台'],
      isPublic: true,
      pinned: true,
      wordCount: 38,
    },
  })

  await prisma.note.upsert({
    where: { id: 'note_seed_private' },
    update: {
      ownerId: risk.id,
      title: '待公开审核笔记',
      contentMarkdown: '此笔记用于测试后台公开 / 私有 / 置顶操作。',
      contentHtml: '<p>此笔记用于测试后台公开 / 私有 / 置顶操作。</p>',
      tags: ['审核', '笔记'],
      isPublic: false,
      pinned: false,
      wordCount: 24,
    },
    create: {
      id: 'note_seed_private',
      ownerId: risk.id,
      title: '待公开审核笔记',
      contentMarkdown: '此笔记用于测试后台公开 / 私有 / 置顶操作。',
      contentHtml: '<p>此笔记用于测试后台公开 / 私有 / 置顶操作。</p>',
      tags: ['审核', '笔记'],
      isPublic: false,
      pinned: false,
      wordCount: 24,
    },
  })

  const model = await prisma.model.upsert({
    where: { id: 'model_seed_demo' },
    update: {
      authorId: creator.id,
      name: 'kapibala-ops-14b',
      displayName: 'Kapibala Ops 14B',
      description: '面向企业运营与后台值班场景的多轮决策模型。',
      parameters: '14B',
      context: '128K',
      license: 'Apache-2.0',
      repoUrl: 'https://example.com/models/kapibala-ops-14b',
      modality: 'text',
      tags: ['运维', '审核', '工作流'],
      downloadsCount: 182,
      likesCount: 36,
      rewardsCount: 4,
      rewardPoints: 260,
      rewardAmount: 88,
      files: [{ name: 'model.safetensors', size: '9.1GB' }],
      benchmarks: [{ metric: 'CMMLU', score: '63.4' }],
    },
    create: {
      id: 'model_seed_demo',
      authorId: creator.id,
      name: 'kapibala-ops-14b',
      displayName: 'Kapibala Ops 14B',
      description: '面向企业运营与后台值班场景的多轮决策模型。',
      parameters: '14B',
      context: '128K',
      license: 'Apache-2.0',
      repoUrl: 'https://example.com/models/kapibala-ops-14b',
      modality: 'text',
      tags: ['运维', '审核', '工作流'],
      downloadsCount: 182,
      likesCount: 36,
      rewardsCount: 4,
      rewardPoints: 260,
      rewardAmount: 88,
      files: [{ name: 'model.safetensors', size: '9.1GB' }],
      benchmarks: [{ metric: 'CMMLU', score: '63.4' }],
    },
  })

  const dataset = await prisma.dataset.upsert({
    where: { id: 'dataset_seed_demo' },
    update: {
      authorId: creator.id,
      name: 'kapibala-risk-dataset',
      description: '用于审核策略和异常提示训练的中文数据集样本。',
      size: '2.4GB',
      rows: 128000,
      format: 'jsonl',
      license: 'CC-BY-4.0',
      url: 'https://example.com/datasets/kapibala-risk-dataset',
      tags: ['审核', '风控', '中文'],
      downloadsCount: 74,
      rewardsCount: 2,
      rewardPoints: 120,
      rewardAmount: 36,
    },
    create: {
      id: 'dataset_seed_demo',
      authorId: creator.id,
      name: 'kapibala-risk-dataset',
      description: '用于审核策略和异常提示训练的中文数据集样本。',
      size: '2.4GB',
      rows: 128000,
      format: 'jsonl',
      license: 'CC-BY-4.0',
      url: 'https://example.com/datasets/kapibala-risk-dataset',
      tags: ['审核', '风控', '中文'],
      downloadsCount: 74,
      rewardsCount: 2,
      rewardPoints: 120,
      rewardAmount: 36,
    },
  })

  const tool = await prisma.tool.upsert({
    where: { slug: 'kapibala-compliance-console' },
    update: {
      authorId: creator.id,
      name: 'Kapibala Compliance Console',
      tagline: '统一治理举报、工单和资源发布的审核控制台',
      description: '帮助运营团队对帖子、资源、订单和举报进行统一排班与协作处置。',
      category: 'operations',
      pricing: 'pro',
      url: 'https://example.com/tools/kapibala-compliance-console',
      stars: 58,
      reviewsCount: 12,
      rewardsCount: 3,
      rewardPoints: 180,
      rewardAmount: 52,
      cover: 'https://example.com/assets/tool-cover.png',
      icon: 'https://example.com/assets/tool-icon.png',
      tags: ['审核', '工单', '运营'],
    },
    create: {
      id: 'tool_seed_demo',
      authorId: creator.id,
      name: 'Kapibala Compliance Console',
      slug: 'kapibala-compliance-console',
      tagline: '统一治理举报、工单和资源发布的审核控制台',
      description: '帮助运营团队对帖子、资源、订单和举报进行统一排班与协作处置。',
      category: 'operations',
      pricing: 'pro',
      url: 'https://example.com/tools/kapibala-compliance-console',
      stars: 58,
      reviewsCount: 12,
      rewardsCount: 3,
      rewardPoints: 180,
      rewardAmount: 52,
      cover: 'https://example.com/assets/tool-cover.png',
      icon: 'https://example.com/assets/tool-icon.png',
      tags: ['审核', '工单', '运营'],
    },
  })

  const skill = await prisma.skill.upsert({
    where: { id: 'skill_seed_demo' },
    update: {
      authorId: creator.id,
      name: '后台值班 SOP 生成器',
      description: '根据风险场景自动拼装运营值班和异常处置 SOP。',
      category: 'operations',
      tags: ['SOP', '运营', '风控'],
      prompt: '为给定的异常场景生成后台值班 SOP、升级路径与用户通知文案。',
      examples: [{ input: '重复举报', output: '先合并工单，再进入二次审核。' }],
      downloadsCount: 43,
      likesCount: 9,
      rewardsCount: 1,
      rewardPoints: 60,
      rewardAmount: 16,
    },
    create: {
      id: 'skill_seed_demo',
      authorId: creator.id,
      name: '后台值班 SOP 生成器',
      description: '根据风险场景自动拼装运营值班和异常处置 SOP。',
      category: 'operations',
      tags: ['SOP', '运营', '风控'],
      prompt: '为给定的异常场景生成后台值班 SOP、升级路径与用户通知文案。',
      examples: [{ input: '重复举报', output: '先合并工单，再进入二次审核。' }],
      downloadsCount: 43,
      likesCount: 9,
      rewardsCount: 1,
      rewardPoints: 60,
      rewardAmount: 16,
    },
  })

  const mcp = await prisma.mcpServer.upsert({
    where: { slug: 'kapibala-risk-hub' },
    update: {
      authorId: creator.id,
      name: 'Kapibala Risk Hub',
      description: '聚合文件、搜索与浏览能力的风控协作 MCP 服务。',
      url: 'https://example.com/mcp/kapibala-risk-hub',
      capabilities: ['filesystem', 'browser', 'search'],
      tags: ['MCP', '风控', '运营'],
      status: 'online',
      rewardsCount: 2,
      rewardPoints: 90,
      rewardAmount: 24,
    },
    create: {
      id: 'mcp_seed_demo',
      authorId: creator.id,
      name: 'Kapibala Risk Hub',
      slug: 'kapibala-risk-hub',
      description: '聚合文件、搜索与浏览能力的风控协作 MCP 服务。',
      url: 'https://example.com/mcp/kapibala-risk-hub',
      capabilities: ['filesystem', 'browser', 'search'],
      tags: ['MCP', '风控', '运营'],
      status: 'online',
      rewardsCount: 2,
      rewardPoints: 90,
      rewardAmount: 24,
    },
  })

  const video = await prisma.video.upsert({
    where: { id: 'video_seed_demo' },
    update: {
      authorId: creator.id,
      title: '商业后台审核链路演示',
      description: '演示从举报受理到资源下线与恢复的完整操作流程。',
      cover: 'https://example.com/assets/video-cover.png',
      duration: 486,
      playUrl: 'https://example.com/videos/admin-review-demo.mp4',
      tags: ['视频', '审核', '后台'],
      viewsCount: 312,
      likesCount: 28,
      rewardsCount: 1,
      rewardPoints: 42,
      rewardAmount: 12,
      publishedAt: new Date(now.getTime() - day),
    },
    create: {
      id: 'video_seed_demo',
      authorId: creator.id,
      title: '商业后台审核链路演示',
      description: '演示从举报受理到资源下线与恢复的完整操作流程。',
      cover: 'https://example.com/assets/video-cover.png',
      duration: 486,
      playUrl: 'https://example.com/videos/admin-review-demo.mp4',
      tags: ['视频', '审核', '后台'],
      viewsCount: 312,
      likesCount: 28,
      rewardsCount: 1,
      rewardPoints: 42,
      rewardAmount: 12,
      publishedAt: new Date(now.getTime() - day),
    },
  })

  const resourceModerationSeeds = [
    {
      sourceType: 'model',
      sourceId: model.id,
      ownerId: creator.id,
      title: model.displayName,
      excerpt: model.description,
      tags: model.tags,
      visibility: 'PUBLIC',
      payload: { moderationAction: 'approve', reason: '模型样本已通过审核并公开展示。' },
    },
    {
      sourceType: 'dataset',
      sourceId: dataset.id,
      ownerId: creator.id,
      title: dataset.name,
      excerpt: dataset.description,
      tags: dataset.tags,
      visibility: 'PRIVATE',
      payload: { moderationAction: 'reject', reason: '演示数据集被驳回，用于测试后台驳回态。' },
    },
    {
      sourceType: 'tool',
      sourceId: tool.id,
      ownerId: creator.id,
      title: tool.name,
      excerpt: tool.description,
      tags: tool.tags,
      visibility: 'PRIVATE',
      payload: { moderationAction: 'pause', reason: '工具样本被暂停公开，用于测试下线态。' },
    },
    {
      sourceType: 'skill',
      sourceId: skill.id,
      ownerId: creator.id,
      title: skill.name,
      excerpt: skill.description,
      tags: skill.tags,
      visibility: 'PUBLIC',
      payload: { moderationAction: 'approve', reason: '技能样本已通过审核。' },
    },
    {
      sourceType: 'mcp',
      sourceId: mcp.id,
      ownerId: creator.id,
      title: mcp.name,
      excerpt: mcp.description,
      tags: mcp.tags,
      visibility: 'PRIVATE',
      payload: { moderationAction: 'pause', reason: 'MCP 样本暂停公开，用于测试恢复操作。' },
    },
    {
      sourceType: 'video',
      sourceId: video.id,
      ownerId: creator.id,
      title: video.title,
      excerpt: video.description,
      tags: video.tags,
      visibility: 'PUBLIC',
      payload: { moderationAction: 'publish', reason: '视频样本已发布。' },
    },
  ]

  for (const projection of resourceModerationSeeds) {
    await prisma.searchProjection.upsert({
      where: {
        sourceType_sourceId: {
          sourceType: projection.sourceType,
          sourceId: projection.sourceId,
        },
      },
      update: {
        ownerId: projection.ownerId,
        title: projection.title,
        excerpt: projection.excerpt,
        tags: projection.tags,
        visibility: projection.visibility,
        payload: projection.payload,
      },
      create: projection,
    })
  }

  const service = await prisma.service.upsert({
    where: { id: 'service_seed_demo' },
    update: {
      authorId: seller.id,
      title: '企业级 AI 接口代接服务',
      description: '面向商业客户的 API 联调与接入支持。',
      category: 'integration',
      price: 899,
      tags: ['API', '集成', '商用'],
      status: 'ACTIVE',
      responseTime: '24h',
      ordersCount: 1,
    },
    create: {
      id: 'service_seed_demo',
      authorId: seller.id,
      title: '企业级 AI 接口代接服务',
      description: '面向商业客户的 API 联调与接入支持。',
      category: 'integration',
      price: 899,
      tags: ['API', '集成', '商用'],
      status: 'ACTIVE',
      responseTime: '24h',
      ordersCount: 1,
    },
  })

  const order = await prisma.serviceOrder.upsert({
    where: { id: 'order_seed_demo' },
    update: {
      serviceId: service.id,
      buyerId: buyer.id,
      sellerId: seller.id,
      amount: 899,
      status: 'IN_PROGRESS',
      requirement: '需要在两天内完成后台 API 对接和验收说明。',
      deliverable: '已提交 Swagger 文档与联调地址，等待买家确认。',
    },
    create: {
      id: 'order_seed_demo',
      serviceId: service.id,
      buyerId: buyer.id,
      sellerId: seller.id,
      amount: 899,
      status: 'IN_PROGRESS',
      requirement: '需要在两天内完成后台 API 对接和验收说明。',
      deliverable: '已提交 Swagger 文档与联调地址，等待买家确认。',
    },
  })

  await prisma.settlementLedger.upsert({
    where: { id: 'ledger_seed_hold' },
    update: {
      userId: buyer.id,
      serviceOrderId: order.id,
      kind: 'SERVICE_HOLD',
      amount: 899,
      direction: 'FREEZE',
      balanceDelta: 0,
      description: '订单金额已冻结待结算',
      metadata: { source: 'demo-seed', sellerId: seller.id, serviceId: service.id },
    },
    create: {
      id: 'ledger_seed_hold',
      userId: buyer.id,
      serviceOrderId: order.id,
      kind: 'SERVICE_HOLD',
      amount: 899,
      direction: 'FREEZE',
      balanceDelta: 0,
      description: '订单金额已冻结待结算',
      metadata: { source: 'demo-seed', sellerId: seller.id, serviceId: service.id },
    },
  })

  await prisma.auditLog.createMany({
    data: [
      { actorId: admin.id, entityType: 'post', entityId: postPublished.id, action: 'admin.post.feature', visibility: 'admin', payload: { source: 'demo-seed' } },
      { actorId: admin.id, entityType: 'withdrawal', entityId: 'withdraw_demo_pending', action: 'admin.withdrawal.review_queue', visibility: 'admin', payload: { source: 'demo-seed' } },
      { actorId: admin.id, entityType: 'order', entityId: order.id, action: 'admin.order.observe', visibility: 'admin', payload: { source: 'demo-seed' } },
    ],
    skipDuplicates: true,
  })

  await prisma.aiUsage.createMany({
    data: [
      { userId: buyer.id, provider: 'openai', model: 'gpt-4.1', inputTokens: 1200, outputTokens: 400, totalTokens: 1600, requestChars: 3600, responseChars: 900, latencyMs: 1280, costCny: 2.64, scene: 'api-center', status: 'success', createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
      { userId: risk.id, provider: 'deepseek', model: 'deepseek-chat', inputTokens: 500, outputTokens: 120, totalTokens: 620, requestChars: 1400, responseChars: 360, latencyMs: 980, costCny: 0.58, scene: 'api-center', status: 'error', errorMessage: 'quota exceeded', createdAt: new Date(now.getTime() - 30 * 60 * 1000) },
    ],
  })

  console.log(JSON.stringify({
    seeded: true,
    users: [admin.username, creator.username, buyer.username, seller.username, risk.username],
    serviceId: service.id,
    orderId: order.id,
    verificationId: verification.id,
  }, null, 2))
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
