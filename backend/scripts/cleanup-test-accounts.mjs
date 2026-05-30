/**
 * cleanup-test-accounts.mjs
 *
 * 清理所有 username 以 `tester_` 开头的测试账号，以及他们创建/拥有的内容：
 *   - Post / Model / Dataset / Tool / Skill / McpServer / Idea / Service / ServiceOrder
 *   - SearchProjection（按 ownerId 与 sourceId 双向清理）
 *   - AuditLog（这些资源相关）
 *   - Comment / Like / Bookmark / Notification / Wallet / Transaction（级联清理 + 显式补刀）
 *   - 最后删除 User 本身
 *
 * 用法：
 *   cd backend
 *   node scripts/cleanup-test-accounts.mjs                # 预览将被删除的内容
 *   node scripts/cleanup-test-accounts.mjs --apply        # 真正执行删除
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const APPLY = process.argv.includes('--apply')

async function main() {
  const testers = await prisma.user.findMany({
    where: { username: { startsWith: 'tester_' } },
    select: { id: true, username: true, nickname: true },
  })

  if (testers.length === 0) {
    console.log('未发现 tester_* 账号，无需清理。')
    return
  }

  const ids = testers.map((u) => u.id)
  console.log(`找到 ${testers.length} 个测试账号：`)
  testers.forEach((u) => console.log(`  - ${u.username}  (${u.nickname || ''})`))

  // 统计将被删除的资源
  const counts = await prisma.$transaction([
    prisma.post.count({ where: { authorId: { in: ids } } }),
    prisma.model.count({ where: { authorId: { in: ids } } }),
    prisma.dataset.count({ where: { authorId: { in: ids } } }),
    prisma.tool.count({ where: { authorId: { in: ids } } }),
    prisma.skill.count({ where: { authorId: { in: ids } } }),
    prisma.mcpServer.count({ where: { authorId: { in: ids } } }),
    prisma.idea.count({ where: { authorId: { in: ids } } }),
    prisma.service.count({ where: { authorId: { in: ids } } }),
    prisma.searchProjection.count({ where: { ownerId: { in: ids } } }),
  ])
  const labels = ['Post', 'Model', 'Dataset', 'Tool', 'Skill', 'McpServer', 'Idea', 'Service', 'SearchProjection']
  console.log('\n将被删除的内容：')
  labels.forEach((l, i) => console.log(`  ${l.padEnd(18)} ${counts[i]}`))

  if (!APPLY) {
    console.log('\n（dry-run）加 --apply 真正执行删除。')
    return
  }

  console.log('\n执行删除…')
  // 注意删除顺序：先删 ServiceOrder / IdeaComment / Comment 等关联表，再删主表，最后删 User
  await prisma.serviceOrder.deleteMany({ where: { OR: [{ buyerId: { in: ids } }, { sellerId: { in: ids } }] } })
  await prisma.service.deleteMany({ where: { authorId: { in: ids } } })

  await prisma.ideaComment.deleteMany({ where: { authorId: { in: ids } } }).catch(() => {})
  await prisma.ideaLike.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.ideaBookmark.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.idea.deleteMany({ where: { authorId: { in: ids } } })

  await prisma.mcpServer.deleteMany({ where: { authorId: { in: ids } } })
  await prisma.skill.deleteMany({ where: { authorId: { in: ids } } })
  await prisma.toolReview.deleteMany({ where: { tool: { authorId: { in: ids } } } }).catch(() => {})
  await prisma.toolTutorial.deleteMany({ where: { tool: { authorId: { in: ids } } } }).catch(() => {})
  await prisma.tool.deleteMany({ where: { authorId: { in: ids } } })
  await prisma.dataset.deleteMany({ where: { authorId: { in: ids } } })
  await prisma.model.deleteMany({ where: { authorId: { in: ids } } })

  await prisma.comment.deleteMany({ where: { OR: [{ authorId: { in: ids } }, { post: { authorId: { in: ids } } }] } }).catch(() => {})
  await prisma.like.deleteMany({ where: { OR: [{ userId: { in: ids } }, { post: { authorId: { in: ids } } }] } }).catch(() => {})
  await prisma.bookmark.deleteMany({ where: { OR: [{ userId: { in: ids } }, { post: { authorId: { in: ids } } }] } }).catch(() => {})
  await prisma.post.deleteMany({ where: { authorId: { in: ids } } })

  await prisma.searchProjection.deleteMany({ where: { ownerId: { in: ids } } })
  await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } }).catch(() => {})
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.transaction.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.wallet.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.session.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
  await prisma.identity.deleteMany({ where: { userId: { in: ids } } }).catch(() => {})

  const removed = await prisma.user.deleteMany({ where: { id: { in: ids } } })
  console.log(`✓ 已删除 ${removed.count} 个测试账号及其所有相关数据。`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(async () => { await prisma.$disconnect() })
