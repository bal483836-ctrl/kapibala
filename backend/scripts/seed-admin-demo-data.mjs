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
  await prisma.wallet.upsert({ where: { userId: buyer.id }, update: { cashCny: 1680, frozenCny: 0, points: 420 }, create: { userId: buyer.id, cashCny: 1680, frozenCny: 0, points: 420 } })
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
      userId: seller.id,
      serviceOrderId: order.id,
      kind: 'SERVICE_HOLD',
      amount: 899,
      direction: 'credit',
      balanceDelta: 899,
      description: '订单金额已冻结待结算',
      metadata: { source: 'demo-seed' },
    },
    create: {
      id: 'ledger_seed_hold',
      userId: seller.id,
      serviceOrderId: order.id,
      kind: 'SERVICE_HOLD',
      amount: 899,
      direction: 'credit',
      balanceDelta: 899,
      description: '订单金额已冻结待结算',
      metadata: { source: 'demo-seed' },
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
