#!/usr/bin/env node
/**
 * 端到端测试：登录 → 拉取列表 → 详情 → 互动（点赞 / 收藏 / 评论）
 * 用法：API_BASE=http://localhost:4000/api node backend/scripts/test-test-accounts-flow.mjs
 *
 * 前置：先跑过 seed-test-accounts-content.mjs
 */

const API = process.env.API_BASE || 'http://localhost:4000/api'
const TEST_PASSWORD = 'Test@2026Pass'
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin'

const TEST_USERS = ['tester_alpha', 'tester_beta', 'tester_gamma']

let pass = 0
let fail = 0
const failures = []

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  const res = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let data
  try { data = JSON.parse(text) } catch { data = text }
  if (process.env.DEBUG_API) console.log(`  [${method}] ${path} -> ${res.status} ${text.slice(0, 200)}`)
  return { status: res.status, ok: res.ok, data, raw: text }
}

function assert(cond, label, detail = '') {
  if (cond) { pass++; console.log(`  ✅ ${label}`) }
  else { fail++; failures.push(`${label} ${detail}`); console.log(`  ❌ ${label} ${detail}`) }
}

async function login(username, password) {
  const r = await api('/auth/login', { method: 'POST', body: { method: 'password', username, password } })
  if (!r.ok) throw new Error(`login ${username} failed: ${JSON.stringify(r.data)}`)
  return r.data.accessToken
}

async function main() {
  console.log('==> 登录测试账号')
  const tokens = {}
  for (const u of TEST_USERS) tokens[u] = await login(u, TEST_PASSWORD)
  const adminToken = await login(ADMIN_USERNAME, ADMIN_PASSWORD)
  console.log(`  3 个测试账号 + admin 登录成功`)

  // ──────── 1. 公开列表至少包含我们的种子内容 ────────
  console.log('\n==> 公开列表可见性')
  const lists = [
    { path: '/posts?pageSize=50', label: 'posts', expectAtLeast: 6 },
    { path: '/models?pageSize=50', label: 'models', expectAtLeast: 4 },
    { path: '/datasets?pageSize=50', label: 'datasets', expectAtLeast: 4 },
    { path: '/tools?pageSize=50', label: 'tools', expectAtLeast: 3 },
    { path: '/skills?pageSize=50', label: 'skills', expectAtLeast: 3 },
    { path: '/mcp?pageSize=50', label: 'mcp', expectAtLeast: 3 },
    { path: '/ideas?pageSize=50', label: 'ideas', expectAtLeast: 3 },
    { path: '/services?pageSize=50', label: 'services', expectAtLeast: 2 },
  ]
  for (const { path, label, expectAtLeast } of lists) {
    const r = await api(path)
    assert(r.ok, `GET ${path}`, `status=${r.status}`)
    const total = r.data?.total ?? (r.data?.items || []).length
    assert(total >= expectAtLeast, `${label} 数量 ≥ ${expectAtLeast}`, `实际=${total}`)
  }

  // ──────── 2. 拿一条 post，做点赞 / 收藏 / 评论 ────────
  console.log('\n==> Post 互动流程')
  const postsR = await api('/posts?pageSize=10')
  const post = postsR.data.items.find(p => p.title.includes('Llama-3-70B'))
  assert(!!post, '找到测试 Post')
  const detailR = await api(`/posts/${post.id}`, { token: tokens.tester_beta })
  assert(detailR.ok && detailR.data.contentMarkdown?.length > 100, 'Post 详情正文非空', `len=${detailR.data?.contentMarkdown?.length}`)

  const likeR = await api(`/posts/${post.id}/like`, { method: 'POST', token: tokens.tester_beta })
  assert(likeR.ok && typeof likeR.data.liked === 'boolean', 'Post 点赞 toggle', `liked=${likeR.data?.liked}`)
  const firstState = likeR.data.liked

  // 再调一次：应该 toggle 回去
  const unlikeR = await api(`/posts/${post.id}/like`, { method: 'POST', token: tokens.tester_beta })
  assert(unlikeR.ok && unlikeR.data.liked === !firstState, 'Post 点赞 toggle 回原状', `${firstState} -> ${unlikeR.data?.liked}`)

  // 收藏
  const bookmarkR = await api(`/bookmarks`, {
    method: 'POST',
    token: tokens.tester_gamma,
    body: { targetType: 'post', targetId: post.id, targetTitle: post.title }
  })
  assert(bookmarkR.ok || bookmarkR.status === 409, 'Post 收藏', `status=${bookmarkR.status}`)

  // 评论
  const commentR = await api(`/posts/${post.id}/comments`, {
    method: 'POST',
    token: tokens.tester_gamma,
    body: { content: '实测有效，4090 + 64GB 内存跑 70B Q4_K_M 也能到 17 tok/s' }
  })
  assert(commentR.ok, 'Post 评论提交', `status=${commentR.status}`)

  // ──────── 3. 拿一条 idea，做点赞 / 收藏 / 评论 ────────
  console.log('\n==> Idea 互动流程')
  const ideasR = await api('/ideas?pageSize=10')
  assert(ideasR.ok, 'GET /ideas')
  const idea = ideasR.data.items[0]
  assert(!!idea, '找到测试 Idea')

  const ideaDetail = await api(`/ideas/${idea.id}`, { token: tokens.tester_alpha })
  assert(ideaDetail.ok && ideaDetail.data.description?.length > 30, 'Idea 详情字段完整')

  const ideaLikeR = await api(`/ideas/${idea.id}/like`, { method: 'POST', token: tokens.tester_beta })
  assert(ideaLikeR.ok && typeof ideaLikeR.data.liked === 'boolean', 'Idea 点赞 toggle', `liked=${ideaLikeR.data?.liked}`)

  const ideaBookmarkR = await api(`/ideas/${idea.id}/bookmark`, { method: 'POST', token: tokens.tester_gamma })
  assert(ideaBookmarkR.ok && typeof ideaBookmarkR.data.bookmarked === 'boolean', 'Idea 收藏 toggle', `bookmarked=${ideaBookmarkR.data?.bookmarked}`)

  const ideaCommentR = await api(`/ideas/${idea.id}/comments`, {
    method: 'POST',
    token: tokens.tester_gamma,
    body: { content: '看起来很实用，期待开源 commit' }
  })
  assert(ideaCommentR.ok, 'Idea 评论提交')

  // ──────── 4. 资源详情 + 下载 ────────
  console.log('\n==> 资源详情')
  const modelsR = await api('/models?pageSize=10')
  // 跳过付费模型，挑一个免费的下载
  const model = modelsR.data.items.find(m => m.pricing === 'free') || modelsR.data.items[0]
  assert(!!model, '找到测试模型')
  const modelDetail = await api(`/models/${model.id}`, { token: tokens.tester_beta })
  assert(modelDetail.ok && modelDetail.data.description?.length > 30, '模型详情可读')
  const modelDownload = await api(`/models/${model.id}/download`, { method: 'POST', token: tokens.tester_beta })
  assert(modelDownload.ok && !!modelDownload.data.url, '模型下载链接生成', `status=${modelDownload.status} pricing=${model.pricing}`)

  const dataR = await api('/datasets?pageSize=10')
  const dataset = dataR.data.items[0]
  assert(!!dataset, '找到测试数据集')

  const toolsR = await api('/tools?pageSize=10')
  const tool = toolsR.data.items.find(t => t.name === 'GGUF Quantization Helper')
  assert(!!tool, '找到测试工具')

  const skillsR = await api('/skills?pageSize=10')
  const skill = skillsR.data.items[0]
  assert(!!skill, '找到测试 Skill')

  // 服务详情：作为买家查看可见的服务详情
  const servicesR = await api('/services?pageSize=10')
  const service = servicesR.data.items[0]
  assert(!!service, '找到测试服务')
  const serviceDetail = await api(`/services/${service.id}`, { token: tokens.tester_alpha })
  assert(serviceDetail.ok && serviceDetail.data.description?.length > 50, '服务详情可读', `len=${serviceDetail.data?.description?.length}`)
  assert(serviceDetail.data.author?.nickname, '服务详情含作者')

  // ──────── 5. 审核行为：suggest + 用户忽略发布 ────────
  console.log('\n==> 审核 suggest 流程')
  const suggestPost = await api('/posts', {
    method: 'POST',
    token: tokens.tester_alpha,
    body: {
      title: '一条触发 suggest 的临时帖子',
      contentMarkdown: '这是一个用来验证「审核建议-用户忽略发布」流程的临时草稿。',
      tags: ['测试'],
      type: 'article',
      visibility: 'public',
    }
  })
  assert(suggestPost.ok, '提交临时帖子')
  const suggestId = suggestPost.data.id

  const suggestAction = await api(`/admin/content/posts/${suggestId}/review`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'suggest', reason: '建议补充封面' },
  })
  assert(suggestAction.ok, 'Admin 给出 suggest')

  const ignoreSuggest = await api(`/posts/${suggestId}/publish-with-suggestion`, {
    method: 'POST',
    token: tokens.tester_alpha,
    body: {},
  })
  assert(ignoreSuggest.ok, '作者忽略建议直接发布')

  const recheck = await api(`/posts?pageSize=50`)
  const found = (recheck.data.items || []).some(p => p.id === suggestId)
  assert(found, '直接发布的帖子在公开列表可见')

  // 清理：把这条临时帖子下架
  await api(`/admin/content/posts/${suggestId}/review`, { method: 'POST', token: adminToken, body: { action: 'reject', reason: '测试结束删除' } })

  // ──────── 6. 我的内容（属主验证）────────
  console.log('\n==> 属主验证 /resources/mine')
  for (const u of TEST_USERS) {
    const r = await api('/resources/mine', { token: tokens[u] })
    // 响应形如 { models, datasets, skills, mcps, tools, videos, ideas } 计数对象
    const counts = r.data || {}
    const total = Object.values(counts).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0)
    assert(r.ok && total > 0, `${u} 我的资源计数 > 0`, `total=${total} detail=${JSON.stringify(counts)}`)
  }

  // ──────── 汇总 ────────
  console.log(`\n========== 汇总 ==========`)
  console.log(`  通过: ${pass}`)
  console.log(`  失败: ${fail}`)
  if (fail > 0) {
    console.log('  失败明细:')
    for (const f of failures) console.log('   - ' + f)
    process.exit(1)
  }
}

main().catch(e => { console.error(e); process.exit(1) })
