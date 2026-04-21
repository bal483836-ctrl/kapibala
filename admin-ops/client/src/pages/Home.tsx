/**
 * Kapibala 独立管理后台 — 主页面（真实API版）
 * 严格参照 kapibala-admin-secure.html 原型
 * 日间配色 · 减少浮窗 · 6大模块20子页面 · 真实后端对接
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ADMIN_NAV,
  ADMIN_PERMISSION_MODULES,
  ADMIN_ROLES,
  adminFindMeta,
  adminNowText,
  formatTime,
  statusCls,
} from '@/lib/admin-state'
import {
  type AdminSession,
  loginAdmin,
  getOverview,
  getUsers,
  updateUserStatus,
  getPosts,
  reviewPost,
  getNotes,
  reviewNote,
  getResources,
  reviewResource,
  getReports,
  resolveReport,
  getVerifications,
  getBankAccounts,
  getWithdrawals,
  batchReviewWithdrawals,
  createTestTopup,
  getOrders,
  resolveOrderDispute,
  getAuditLogs,
  getSystemMonitor,
  resolveApiBase,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from '@/lib/admin-api'

/* ===== Toast ===== */
function showToast(msg: string) {
  let el = document.getElementById('toast')
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el) }
  el.textContent = msg; el.classList.add('sh')
  setTimeout(() => el!.classList.remove('sh'), 2200)
}

/* ===== Tag ===== */
function Tag({ text }: { text: string }) {
  return <span className={`tag ${statusCls(text)}`}>{text}</span>
}

/* ===== Loading ===== */
function Loading() {
  return <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>加载中...</div>
}

/* ===== Empty ===== */
function Empty({ text = '暂无数据' }: { text?: string }) {
  return <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>{text}</div>
}

/* ===== 通用 Hook：带 loading/error 的 API 调用 ===== */
function useApi<T>(fetcher: () => Promise<T>, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    setLoading(true); setError('')
    fetcher().then(setData).catch(e => setError(e.message)).finally(() => setLoading(false))
  }, deps)
  useEffect(() => { reload() }, [reload])
  return { data, loading, error, reload, setData }
}

/* ===== 主组件 ===== */
export default function Home() {
  const [session, setSession] = useState<AdminSession | null>(() => {
    try { const s = localStorage.getItem('admin_session'); return s ? JSON.parse(s) : null } catch { return null }
  })
  const [current, setCurrent] = useState('dashboard.overview')
  const [loginUser, setLoginUser] = useState('')
  const [loginPwd, setLoginPwd] = useState('')
  const [loginApiBase, setLoginApiBase] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState('')

  const meta = useMemo(() => adminFindMeta(current), [current])

  function handleLogin() {
    if (!loginUser.trim() || !loginPwd.trim()) { showToast('请输入用户名和密码'); return }
    setLoginLoading(true); setLoginError('')
    loginAdmin({ apiBase: loginApiBase || undefined, username: loginUser, password: loginPwd })
      .then(s => {
        if (!['ADMIN', 'MODERATOR'].includes(String(s.user.role).toUpperCase())) {
          setLoginError('该账号没有管理员权限'); return
        }
        localStorage.setItem('admin_session', JSON.stringify(s))
        setSession(s)
        showToast('登录成功 · 已进入管理后台')
      })
      .catch(e => setLoginError(e.message))
      .finally(() => setLoginLoading(false))
  }

  function handleLogout() {
    localStorage.removeItem('admin_session')
    setSession(null)
  }

  /* ===== 登录页 ===== */
  if (!session) {
    return (
      <div style={{ minHeight: '100vh', background: '#f7f8fa', display: 'flex', flexDirection: 'column' }}>
        <div className="admin-topbar">
          <div className="admin-topbar-title">
            <div className="admin-logo">🔒</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16, color: '#1a1d26' }}>Kapibala 独立管理后台</div>
              <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 2 }}>与社区前台完全分离 · 管理员专属</div>
            </div>
          </div>
          <div className="secure-badge">安全等级 <strong>S-1</strong></div>
        </div>
        <div className="admin-login-gate">
          <div className="admin-login-shell">
            <div className="admin-login-hero">
              <div className="admin-login-kicker">Secure Admin Console</div>
              <h2>独立管理后台<br />安全认证登录</h2>
              <p>本管理后台与社区前台完全分离，仅限 ADMIN / MODERATOR 角色账号登录。所有管理操作均写入审计日志。</p>
              <div className="admin-login-points">
                <div className="admin-login-point"><span>1</span><div><strong>管理员账号</strong><p>使用社区后端的管理员账号登录，角色需为 ADMIN 或 MODERATOR。</p></div></div>
                <div className="admin-login-point"><span>2</span><div><strong>操作审计</strong><p>所有审核、冻结、退款等关键操作自动写入审计日志，可追溯。</p></div></div>
                <div className="admin-login-point"><span>3</span><div><strong>站内信联动</strong><p>审核结果、冻结通知等自动推送站内私信给用户。</p></div></div>
              </div>
            </div>
            <div className="admin-login-panel">
              <div className="admin-login-title">安全登录</div>
              <div className="admin-login-sub">请输入管理员凭证</div>
              {loginError && <div style={{ padding: '8px 12px', borderRadius: 8, background: '#fef2f2', color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{loginError}</div>}
              <div style={{ display: 'grid', gap: 10 }}>
                <div><label className="fl">管理员账号</label><input className="fi" value={loginUser} onChange={e => setLoginUser(e.target.value)} placeholder="用户名" /></div>
                <div><label className="fl">密码</label><input className="fi" type="password" value={loginPwd} onChange={e => setLoginPwd(e.target.value)} placeholder="••••••••" onKeyDown={e => e.key === 'Enter' && handleLogin()} /></div>
                <details style={{ fontSize: 11, color: '#7f8ba3' }}>
                  <summary style={{ cursor: 'pointer' }}>高级选项：自定义 API 地址</summary>
                  <div style={{ marginTop: 6 }}>
                    <label className="fl">API 地址（留空使用同域）</label>
                    <input className="fi" value={loginApiBase} onChange={e => setLoginApiBase(e.target.value)} placeholder={resolveApiBase()} />
                  </div>
                </details>
                <button className="btn btn-p" style={{ width: '100%', marginTop: 6, height: 44 }} onClick={handleLogin} disabled={loginLoading}>
                  {loginLoading ? '登录中...' : '验证并登录'}
                </button>
              </div>
              <p className="admin-help-note" style={{ marginTop: 14 }}>登录、退出、权限变更等关键操作均写入审计日志。</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  /* ===== 已登录主界面 ===== */
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#f7f8fa', overflow: 'hidden' }}>
      <div className="admin-topbar">
        <div className="admin-topbar-title">
          <div className="admin-logo">🛡</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#1a1d26' }}>Kapibala 独立管理后台</div>
            <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 2 }}>与社区前台完全分离 · 管理员专属</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="secure-badge">
            {session.user.nickname || session.user.username} · {session.user.role}
          </div>
          <button className="btn btn-sm" onClick={handleLogout}>退出</button>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
        {/* 侧边栏 */}
        <aside className="admin-side">
          <div className="admin-brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="admin-brand-icon">K</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>管理控制台</div>
                <div style={{ fontSize: 10, color: '#7f8ba3', marginTop: 2 }}>{session.user.nickname || session.user.username} · {session.user.role}</div>
              </div>
            </div>
          </div>
          {ADMIN_NAV.map(group => (
            <div className="admin-nav-group" key={group.group}>
              <div className="admin-nav-group-title">{group.icon} {group.group}</div>
              {group.items.map(item => (
                <div key={item.key} className={`admin-nav-item ${current === item.key ? 'active' : ''}`} onClick={() => setCurrent(item.key)}>
                  <div className="admin-nav-ico">{group.icon}</div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: current === item.key ? '#c8842e' : '#1a1d26' }}>{item.label}</div>
                    <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </aside>

        {/* 主内容区 */}
        <div className="admin-main">
          <div className="admin-workspace-topbar">
            <div>
              <div style={{ fontSize: 10, color: '#c8842e', letterSpacing: '0.06em', textTransform: 'uppercase' }}>{meta.group}</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: '#1a1d26', marginTop: 4 }}>{meta.label}</div>
              {meta.desc && <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 4 }}>{meta.desc}</div>}
            </div>
          </div>
          <div className="admin-content">
            {current === 'dashboard.overview' && <DashboardOverview session={session} nav={setCurrent} />}
            {current === 'ops.notice' && <OpsNotice session={session} />}
            {current === 'ops.stats' && <OpsStats session={session} />}
            {current === 'ops.feedback' && <OpsFeedback session={session} />}
            {current === 'content.audit' && <ContentAudit session={session} />}
            {current === 'content.report' && <ContentReport session={session} />}
            {current === 'content.distribution' && <ContentDistribution session={session} />}
            {current === 'content.editorial' && <ContentEditorial session={session} />}
            {current === 'trade.funds' && <TradeFunds session={session} />}
            {current === 'trade.orders' && <TradeOrders session={session} />}
            {current === 'trade.disputes' && <TradeDisputes session={session} />}
            {current === 'trade.income' && <TradeIncome session={session} />}
            {current === 'product.models' && <ProductModels session={session} />}
            {current === 'product.tools' && <ProductTools session={session} />}
            {current === 'product.video' && <ProductVideo session={session} />}
            {current === 'product.recommend' && <ProductRecommend session={session} />}
            {current === 'system.logs' && <SystemLogs session={session} />}
            {current === 'system.anomaly' && <SystemAnomaly session={session} />}
            {current === 'system.roles' && <SystemRoles />}
            {current === 'system.security' && <SystemSecurity />}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   仪表盘 · 概览（真实API）
   ============================================================ */
function DashboardOverview({ session, nav }: { session: AdminSession; nav: (k: string) => void }) {
  const { data, loading, error, reload } = useApi(() => getOverview(session, 7), [session])
  const logs = useApi(() => getAuditLogs(session, { pageSize: 5 }), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>
  if (!data) return <Empty />

  const { cards, series, system } = data
  const dauSeries = series?.users || []

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* DAU 柱状图 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">用户注册趋势</div><div className="admin-card-sub">最近 7 天新增用户</div></div>
          <button className="btn btn-xs" onClick={reload}>刷新</button>
        </div>
        <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, padding: '12px 16px' }}>
          {dauSeries.map((p: any, i: number) => {
            const max = Math.max(...dauSeries.map((x: any) => x.count), 1)
            return (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ fontSize: 10, color: '#7f8ba3' }}>{p.count}</div>
                <div style={{ width: '100%', maxWidth: 48, background: 'linear-gradient(180deg, #c8842e, #e8a84e)', borderRadius: 6, height: `${(p.count / max) * 160}px`, minHeight: 12 }} />
                <div style={{ fontSize: 10, color: '#9ca3af' }}>{p.label}</div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 核心指标 */}
      <div className="admin-grid-4">
        <div className="admin-metric">
          <div className="admin-metric-label">总用户数</div>
          <div className="admin-metric-value">{cards?.totalUsers ?? 0}</div>
          <div className="admin-metric-trend">7日活跃 {cards?.activeUsers7d ?? 0}</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">总帖子数</div>
          <div className="admin-metric-value">{cards?.totalPosts ?? 0}</div>
          <div className="admin-metric-trend">笔记 {cards?.totalNotes ?? 0}</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">待处理提现</div>
          <div className="admin-metric-value">{cards?.pendingWithdrawals ?? 0}</div>
          <div className="admin-metric-trend">待认证 {cards?.pendingVerifications ?? 0}</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">交易总额</div>
          <div className="admin-metric-value">¥{(cards?.transactionVolume ?? 0).toLocaleString()}</div>
          <div className="admin-metric-trend">平台抽成 ¥{(cards?.platformFeeTotal ?? 0).toLocaleString()}</div>
        </div>
      </div>

      {/* 最新操作日志 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">最新操作记录</div><div className="admin-card-sub">最近的管理员操作</div></div>
        </div>
        <div className="admin-table-wrap" style={{ maxHeight: 260, overflow: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象类型</th><th>对象ID</th></tr></thead>
            <tbody>
              {(logs.data?.items || []).map((l: any) => (
                <tr key={l.id}>
                  <td>{formatTime(l.createdAt)}</td>
                  <td><strong>{l.actor?.nickname || l.actor?.username || '-'}</strong></td>
                  <td>{l.action}</td>
                  <td>{l.entityType}</td>
                  <td style={{ fontSize: 10, color: '#7f8ba3' }}>{l.entityId?.slice(0, 8)}...</td>
                </tr>
              ))}
              {(!logs.data?.items || logs.data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无记录</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* 今日重点 */}
      <div className="admin-grid-3">
        <div className="admin-metric" onClick={() => nav('content.audit')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">待审核内容</div>
          <div className="admin-metric-value">{cards?.pendingVerifications ?? 0}</div>
          <div className="admin-metric-trend">点击进入内容审核</div>
        </div>
        <div className="admin-metric" onClick={() => nav('trade.disputes')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">待处理订单</div>
          <div className="admin-metric-value">{cards?.totalOrders ?? 0}</div>
          <div className="admin-metric-trend">点击进入订单管理</div>
        </div>
        <div className="admin-metric" onClick={() => nav('system.anomaly')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">系统状态</div>
          <div className="admin-metric-value" style={{ fontSize: 18 }}>{system?.redis === 'up' && system?.postgres === 'up' ? '正常' : '异常'}</div>
          <div className="admin-metric-trend">活跃会话 {system?.activeSessions ?? 0}</div>
        </div>
      </div>
    </div>
  )
}


/* ============================================================
   运营管理 · 公告管理（真实API，公告 = type=announcement 的帖子）
   ============================================================ */
function OpsNotice({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getAnnouncements(session, { pageSize: 20 }), [session])
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private'>('public')
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')

  const handleCreate = async () => {
    if (!title.trim()) { showToast('请输入公告标题'); return }
    if (!content.trim()) { showToast('请输入公告内容'); return }
    setSubmitting(true)
    try {
      await createAnnouncement(session, { title: title.trim(), content: content.trim(), visibility })
      showToast('公告发布成功')
      setTitle(''); setContent(''); setVisibility('public')
      reload()
    } catch (e: any) {
      showToast(e.message || '发布失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdate = async (id: string) => {
    if (!editTitle.trim()) { showToast('标题不能为空'); return }
    try {
      await updateAnnouncement(session, id, { title: editTitle.trim(), content: editContent.trim() || undefined })
      showToast('公告已更新')
      setEditingId('')
      reload()
    } catch (e: any) {
      showToast(e.message || '更新失败')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteAnnouncement(session, id)
      showToast('公告已删除')
      reload()
    } catch (e: any) {
      showToast(e.message || '删除失败')
    }
  }

  const handleTakedown = async (id: string) => {
    try {
      await reviewPost(session, id, 'hide', '公告下架')
      showToast('公告已下架')
      reload()
    } catch (e: any) {
      showToast(e.message || '下架失败')
    }
  }

  const handleRestore = async (id: string) => {
    try {
      await reviewPost(session, id, 'publish', '重新发布')
      showToast('公告已重新发布')
      reload()
    } catch (e: any) {
      showToast(e.message || '发布失败')
    }
  }

  const startEdit = (p: any) => {
    setEditingId(p.id)
    setEditTitle(p.title || '')
    setEditContent(p.contentMarkdown || p.excerpt || '')
  }

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 新建公告 */}
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">新建公告</div><div className="admin-card-sub">发布后将在社区全站展示，支持公开/不列出/草稿三种状态</div></div></div>
        <div style={{ padding: '0 16px 16px', display: 'grid', gap: 10 }}>
          <div><label className="fl">公告标题</label><input className="fi" value={title} onChange={e => setTitle(e.target.value)} placeholder="请输入公告标题" /></div>
          <div className="admin-grid-2">
            <div><label className="fl">发布状态</label>
              <select className="fi" value={visibility} onChange={e => setVisibility(e.target.value as any)}>
                <option value="public">立即发布（公开）</option>
                <option value="unlisted">不列出（仅链接可访问）</option>
                <option value="private">草稿（仅自己可见）</option>
              </select>
            </div>
            <div><label className="fl">类型</label>
              <input className="fi" value="全站公告" disabled style={{ opacity: 0.6 }} />
            </div>
          </div>
          <div><label className="fl">公告内容（支持 Markdown）</label><textarea className="fi" rows={4} value={content} onChange={e => setContent(e.target.value)} placeholder="请输入公告正文，支持 Markdown 格式..." /></div>
          <div className="admin-inline-actions">
            <button className="btn btn-p" disabled={submitting} onClick={handleCreate}>{submitting ? '发布中...' : '发布公告'}</button>
          </div>
        </div>
      </div>

      {/* 公告列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">公告列表</div>
          <div className="admin-card-sub">已发布的公告（共 {data?.total ?? 0} 条）</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>标题</th><th>发布者</th><th>状态</th><th>浏览</th><th>点赞</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((p: any) => (
                <tr key={p.id}>
                  <td>
                    {editingId === p.id ? (
                      <div style={{ display: 'grid', gap: 6 }}>
                        <input className="fi" value={editTitle} onChange={e => setEditTitle(e.target.value)} />
                        <textarea className="fi" rows={2} value={editContent} onChange={e => setEditContent(e.target.value)} />
                        <div className="admin-inline-actions">
                          <button className="btn btn-xs btn-p" onClick={() => handleUpdate(p.id)}>保存</button>
                          <button className="btn btn-xs" onClick={() => setEditingId('')}>取消</button>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <strong>{p.title || '无标题'}</strong>
                        {p.excerpt && <p style={{ fontSize: 11, color: '#6b7280', marginTop: 3, lineHeight: 1.6 }}>{p.excerpt.slice(0, 80)}{p.excerpt.length > 80 ? '...' : ''}</p>}
                      </div>
                    )}
                  </td>
                  <td>{p.author?.nickname || p.author?.username || '-'}</td>
                  <td><Tag text={p.status || 'published'} /></td>
                  <td>{p.views ?? 0}</td>
                  <td>{p.likes ?? 0}</td>
                  <td>{formatTime(p.createdAt)}</td>
                  <td>
                    {editingId !== p.id && (
                      <div className="admin-inline-actions">
                        <button className="btn btn-xs" onClick={() => startEdit(p)}>编辑</button>
                        {(p.status === 'published' || p.status === 'active') && (
                          <button className="btn btn-xs" onClick={() => handleTakedown(p.id)}>下架</button>
                        )}
                        {(p.status === 'hidden' || p.status === 'taken_down') && (
                          <button className="btn btn-xs btn-p" onClick={() => handleRestore(p.id)}>重新发布</button>
                        )}
                        <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => handleDelete(p.id)}>删除</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无公告，请在上方发布新公告</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   运营管理 · 数据统计（从概览API获取）
   ============================================================ */
function OpsStats({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getOverview(session, 30), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>
  if (!data) return <Empty />

  const { cards, series } = data
  const datasets = [
    { label: '用户增长', data: series?.users || [], color: '#3b82f6', key: 'count' },
    { label: '内容供给', data: series?.posts || [], color: '#22c55e', key: 'count' },
    { label: '交易转化', data: series?.transactions || [], color: '#f59e0b', key: 'count' },
    { label: 'AI 调用量', data: series?.resources || [], color: '#8b5cf6', key: 'count' },
  ]

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 核心指标卡片 */}
      <div className="admin-grid-4">
        <div className="admin-metric"><div className="admin-metric-label">总用户</div><div className="admin-metric-value">{cards?.totalUsers ?? 0}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">总帖子</div><div className="admin-metric-value">{cards?.totalPosts ?? 0}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">总订单</div><div className="admin-metric-value">{cards?.totalOrders ?? 0}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">交易总额</div><div className="admin-metric-value">¥{(cards?.transactionVolume ?? 0).toLocaleString()}</div></div>
      </div>

      {/* 图表 */}
      <div className="admin-grid-2">
        {datasets.map(ds => (
          <div className="admin-card" key={ds.label}>
            <div className="admin-card-head"><div><div className="admin-card-title">{ds.label}</div></div></div>
            <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 4, padding: '12px 16px' }}>
              {ds.data.length > 0 ? ds.data.map((v: any, i: number) => {
                const max = Math.max(...ds.data.map((x: any) => x[ds.key] || x.count || 0), 1)
                const val = v[ds.key] || v.count || 0
                return (
                  <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <div style={{ fontSize: 9, color: '#7f8ba3' }}>{val}</div>
                    <div style={{ width: '100%', maxWidth: 32, background: ds.color, borderRadius: 4, height: `${(val / max) * 120}px`, minHeight: 6, opacity: 0.8 }} />
                    <div style={{ fontSize: 8, color: '#9ca3af' }}>{v.label?.slice(-5) || ''}</div>
                  </div>
                )
              }) : <Empty text="暂无趋势数据" />}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================================================
   运营管理 · 用户反馈（使用举报API + 用户列表）
   ============================================================ */
function OpsFeedback({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getReports(session, { pageSize: 20 }), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">用户反馈 / 举报列表</div><div className="admin-card-sub">用户提交的反馈与举报（共 {data?.total ?? 0} 条）</div></div>
          <button className="btn btn-xs" onClick={reload}>刷新</button>
        </div>
        <div className="admin-list">
          {(data?.items || []).map((fb: any) => (
            <div className="admin-list-item" key={fb.id} style={{ flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                <div className="admin-list-copy">
                  <strong>{fb.reporter?.nickname || fb.reporter?.username || '匿名'} · {fb.targetType || '反馈'}</strong>
                  <p>{fb.reason || fb.description || '无详情'}</p>
                </div>
                <Tag text={fb.status} />
              </div>
              {fb.status === 'pending' && (
                <div className="admin-inline-actions">
                  <button className="btn btn-xs btn-p" onClick={() => {
                    resolveReport(session, fb.id, 'accept', '已处理').then(() => { showToast('已处理反馈'); reload() }).catch(e => showToast(e.message))
                  }}>标记已处理</button>
                  <button className="btn btn-xs" onClick={() => {
                    resolveReport(session, fb.id, 'dismiss', '已忽略').then(() => { showToast('已忽略'); reload() }).catch(e => showToast(e.message))
                  }}>忽略</button>
                </div>
              )}
            </div>
          ))}
          {(!data?.items || data.items.length === 0) && <Empty />}
        </div>
      </div>
    </div>
  )
}


/* ============================================================
   内容管理 · 内容审核（分屏布局，真实API）
   ============================================================ */
function ContentAudit({ session }: { session: AdminSession }) {
  const [tab, setTab] = useState<'posts' | 'notes'>('posts')
  const [selectedId, setSelectedId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectInput, setShowRejectInput] = useState(false)
  const posts = useApi(() => getPosts(session, { pageSize: 20, status: 'all' }), [session])
  const notes = useApi(() => getNotes(session, { pageSize: 20, status: 'all' }), [session])

  const items = tab === 'posts' ? (posts.data?.items || []) : (notes.data?.items || [])
  const loading = tab === 'posts' ? posts.loading : notes.loading
  const reload = tab === 'posts' ? posts.reload : notes.reload
  const selected = items.find((x: any) => x.id === selectedId) || items[0]

  /* 提取预览内容：优先 Markdown > HTML > 摘要 */
  const previewContent = selected?.contentMarkdown || selected?.contentHtml || selected?.content || selected?.body || selected?.excerpt || selected?.summary || ''
  /* 提取封面图 */
  const coverUrl = selected?.cover || selected?.coverUrl || selected?.thumbnail || ''
  /* 提取视频链接（帖子类型为 video 时） */
  const videoUrl = selected?.videoUrl || selected?.playUrl || selected?.mediaUrl || ''
  const isVideoPost = selected?.type === 'video' || !!videoUrl

  const handleReject = () => {
    if (!rejectReason.trim()) { showToast('请填写打回理由'); return }
    const action = tab === 'posts' ? 'takedown' : 'make_private'
    const fn = tab === 'posts' ? reviewPost : reviewNote
    fn(session, selected.id, action as any, rejectReason.trim())
      .then(() => { showToast('已打回，已通知作者'); setShowRejectInput(false); setRejectReason(''); reload() })
      .catch(e => showToast(e.message))
  }

  if (loading) return <Loading />

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Tab 切换 */}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={`btn btn-sm ${tab === 'posts' ? 'btn-p' : ''}`} onClick={() => { setTab('posts'); setSelectedId(''); setShowRejectInput(false) }}>帖子审核</button>
        <button className={`btn btn-sm ${tab === 'notes' ? 'btn-p' : ''}`} onClick={() => { setTab('notes'); setSelectedId(''); setShowRejectInput(false) }}>笔记审核</button>
        <button className="btn btn-xs" onClick={reload} style={{ marginLeft: 'auto' }}>刷新</button>
      </div>

      <div className="admin-split">
        <div className="admin-select-list">
          {items.map((a: any) => (
            <div key={a.id} className={`admin-select-item ${(selectedId || items[0]?.id) === a.id ? 'active' : ''}`} onClick={() => { setSelectedId(a.id); setShowRejectInput(false) }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12 }}>{a.title || '无标题'}</strong>
                <Tag text={a.status} />
              </div>
              <p style={{ fontSize: 11, color: '#7f8ba3' }}>{a.author?.nickname || a.author?.username || '-'} · {tab === 'posts' ? '帖子' : '笔记'}</p>
            </div>
          ))}
          {items.length === 0 && <Empty text="暂无待审核内容" />}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">{selected.title || '无标题'}</div>
                <div className="admin-card-sub">{selected.author?.nickname || selected.author?.username || '-'} · {tab === 'posts' ? '帖子' : '笔记'} {selected.type ? `· ${selected.type}` : ''}</div>
              </div>
              <Tag text={selected.status} />
            </div>

            {/* 元信息 */}
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>创建时间</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{formatTime(selected.createdAt)}</strong></div>
              <div className="admin-meta-cell"><span>更新时间</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{formatTime(selected.updatedAt)}</strong></div>
              {selected.views !== undefined && <div className="admin-meta-cell"><span>浏览量</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.views}</strong></div>}
              {selected.likes !== undefined && <div className="admin-meta-cell"><span>点赞</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.likes}</strong></div>}
              {selected.tags && <div className="admin-meta-cell"><span>标签</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{Array.isArray(selected.tags) ? selected.tags.join(', ') : selected.tags}</strong></div>}
              {selected.category && <div className="admin-meta-cell"><span>分类</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.category}</strong></div>}
            </div>

            {/* 封面图预览 */}
            {coverUrl && (
              <div style={{ margin: '10px 0' }}>
                <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>封面图</div>
                <img src={coverUrl} alt="封面" style={{ maxWidth: '100%', maxHeight: 200, borderRadius: 6, border: '1px solid #e5e7eb', objectFit: 'cover' }} />
              </div>
            )}

            {/* 视频预览 */}
            {isVideoPost && videoUrl && (
              <div style={{ margin: '10px 0' }}>
                <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>视频预览</div>
                <video src={videoUrl} controls style={{ maxWidth: '100%', maxHeight: 300, borderRadius: 6, background: '#000' }} />
              </div>
            )}

            {/* 正文内容预览 */}
            <div style={{ margin: '10px 0' }}>
              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>内容预览</div>
              {selected.contentHtml ? (
                <div className="admin-preview-copy" dangerouslySetInnerHTML={{ __html: selected.contentHtml }} style={{ maxHeight: 400, overflow: 'auto' }} />
              ) : (
                <div className="admin-preview-copy" style={{ maxHeight: 400, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{previewContent || '无内容'}</div>
              )}
            </div>

            {/* 操作按钮 */}
            <div className="admin-inline-actions" style={{ marginTop: 14 }}>
              {tab === 'posts' ? (
                <>
                  <button className="btn btn-xs btn-p" onClick={() => {
                    reviewPost(session, selected.id, 'approve', '审核通过').then(() => { showToast('审核通过，已通知作者'); reload() }).catch(e => showToast(e.message))
                  }}>通过</button>
                  <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setShowRejectInput(true); setRejectReason('') }}>打回</button>
                  <button className="btn btn-xs" onClick={() => {
                    reviewPost(session, selected.id, 'feature', '编辑推荐').then(() => { showToast('已设为推荐'); reload() }).catch(e => showToast(e.message))
                  }}>推荐</button>
                </>
              ) : (
                <>
                  <button className="btn btn-xs btn-p" onClick={() => {
                    reviewNote(session, selected.id, 'make_public', '审核通过').then(() => { showToast('已设为公开'); reload() }).catch(e => showToast(e.message))
                  }}>设为公开</button>
                  <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setShowRejectInput(true); setRejectReason('') }}>打回</button>
                  <button className="btn btn-xs" onClick={() => {
                    reviewNote(session, selected.id, 'pin', '置顶').then(() => { showToast('已置顶'); reload() }).catch(e => showToast(e.message))
                  }}>置顶</button>
                </>
              )}
            </div>

            {/* 打回理由输入框（必填） */}
            {showRejectInput && (
              <div style={{ marginTop: 12, padding: 12, background: '#fef2f2', borderRadius: 8, border: '1px solid #fecaca' }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#dc2626', marginBottom: 6 }}>打回理由（必填，将通知作者）</div>
                <textarea
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder="请输入打回理由，例如：内容不符合社区规范、包含不当信息等"
                  rows={3}
                  style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit' }}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={handleReject}>确认打回</button>
                  <button className="btn btn-xs" onClick={() => setShowRejectInput(false)}>取消</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 举报处理（真实API）
   ============================================================ */
function ContentReport({ session }: { session: AdminSession }) {
  const [selectedId, setSelectedId] = useState('')
  const { data, loading, error, reload } = useApi(() => getReports(session, { pageSize: 20 }), [session])

  const items = data?.items || []
  const selected = items.find((r: any) => r.id === selectedId) || items[0]

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-split">
        <div className="admin-select-list">
          {items.map((r: any) => (
            <div key={r.id} className={`admin-select-item ${(selectedId || items[0]?.id) === r.id ? 'active' : ''}`} onClick={() => setSelectedId(r.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12 }}>{r.targetType}: {r.reason?.slice(0, 20) || '举报'}</strong>
                <Tag text={r.status} />
              </div>
              <p style={{ fontSize: 11, color: '#7f8ba3' }}>举报人：{r.reporter?.nickname || r.reporter?.username || '匿名'}</p>
            </div>
          ))}
          {items.length === 0 && <Empty text="暂无举报" />}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">举报详情</div>
                <div className="admin-card-sub">举报类型：{selected.targetType} · 举报人：{selected.reporter?.nickname || selected.reporter?.username || '匿名'}</div>
              </div>
              <Tag text={selected.status} />
            </div>
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>举报原因</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.reason || '-'}</strong></div>
              <div className="admin-meta-cell"><span>举报时间</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{formatTime(selected.createdAt)}</strong></div>
              <div className="admin-meta-cell"><span>目标ID</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.targetId?.slice(0, 12) || '-'}</strong></div>
            </div>
            <div className="admin-preview-copy">{selected.description || selected.reason || '无详细描述'}</div>
            <div className="admin-inline-actions" style={{ marginTop: 14 }}>
              <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                resolveReport(session, selected.id, 'accept', '举报成立，已处理').then(() => { showToast('已处理举报'); reload() }).catch(e => showToast(e.message))
              }}>确认举报并处理</button>
              <button className="btn btn-xs" onClick={() => {
                resolveReport(session, selected.id, 'reviewing', '加入观察').then(() => { showToast('已加入观察'); reload() }).catch(e => showToast(e.message))
              }}>加入观察</button>
              <button className="btn btn-xs" onClick={() => {
                resolveReport(session, selected.id, 'dismiss', '举报不成立').then(() => { showToast('已驳回举报'); reload() }).catch(e => showToast(e.message))
              }}>驳回</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 内容管理（流量分发 — 帖子权重管理）
   ============================================================ */
function ContentDistribution({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getPosts(session, { pageSize: 30, status: 'all' }), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">内容流量分发</div>
          <div className="admin-card-sub">帖子管理 — 推荐、隐藏与下架（共 {data?.total ?? 0} 条）</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>标题</th><th>作者</th><th>状态</th><th>浏览</th><th>点赞</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((d: any) => (
                <tr key={d.id}>
                  <td><strong>{d.title || '无标题'}</strong></td>
                  <td>{d.author?.nickname || d.author?.username || '-'}</td>
                  <td><Tag text={d.status} /></td>
                  <td>{d.viewCount ?? 0}</td>
                  <td>{d.likeCount ?? 0}</td>
                  <td>{formatTime(d.createdAt)}</td>
                  <td>
                    <div className="admin-inline-actions">
                      <button className="btn btn-xs btn-p" onClick={() => {
                        reviewPost(session, d.id, 'feature', '编辑推荐').then(() => { showToast(`已推荐"${d.title}"`); reload() }).catch(e => showToast(e.message))
                      }}>推荐</button>
                      <button className="btn btn-xs" onClick={() => {
                        reviewPost(session, d.id, 'hide', '隐藏').then(() => { showToast(`已隐藏"${d.title}"`); reload() }).catch(e => showToast(e.message))
                      }}>隐藏</button>
                      <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                        reviewPost(session, d.id, 'takedown', '下架').then(() => { showToast(`已下架"${d.title}"`); reload() }).catch(e => showToast(e.message))
                      }}>下架</button>
                    </div>
                  </td>
                </tr>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无内容</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 编辑推荐（资源管理）
   ============================================================ */
function ContentEditorial({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('pending')
  const [typeFilter, setTypeFilter] = useState('all')
  const [expandedId, setExpandedId] = useState<string>('')
  const [rejectId, setRejectId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const { data, loading, error, reload } = useApi(() => getResources(session, { pageSize: 50, type: typeFilter, status: statusFilter }), [session, statusFilter, typeFilter])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  const statusTabs = [
    { key: 'pending', label: '待审核' },
    { key: 'all', label: '全部' },
    { key: 'published', label: '已通过' },
    { key: 'rejected', label: '已拒绝' },
    { key: 'paused', label: '已暂停' },
  ]
  const typeTabs = [
    { key: 'all', label: '全部类型' },
    { key: 'model', label: '模型' },
    { key: 'dataset', label: '数据集' },
    { key: 'tool', label: '工具' },
    { key: 'skill', label: 'Skill' },
    { key: 'mcp', label: 'MCP' },
    { key: 'video', label: '视频' },
    { key: 'service', label: '服务' },
  ]

  const handleReject = (r: any) => {
    if (!rejectReason.trim()) { showToast('请填写打回理由'); return }
    reviewResource(session, r.type || 'tool', r.id, 'reject', rejectReason.trim())
      .then(() => { showToast('已拒绝，已通知作者'); setRejectId(''); setRejectReason(''); reload() })
      .catch(e => showToast(e.message))
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">资源审核管理</div>
          <div className="admin-card-sub">社区用户提交的资源需审核通过后才会在社区展示（共 {data?.total ?? 0} 条）。点击资源名称可展开预览。</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            {statusTabs.map(t => (
              <button key={t.key} className={`btn btn-sm ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
            ))}
            <span style={{ width: 1, background: '#e5e7eb', margin: '0 4px' }} />
            {typeTabs.map(t => (
              <button key={t.key} className={`btn btn-sm ${typeFilter === t.key ? 'btn-p' : ''}`} onClick={() => setTypeFilter(t.key)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>名称</th><th>类型</th><th>提交者</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((r: any) => (
                <React.Fragment key={r.id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === r.id ? '' : r.id)}>
                    <td><strong style={{ color: '#B8860B' }}>{r.name || r.title || '未命名'}</strong> <span style={{ fontSize: 10, color: '#9ca3af' }}>{expandedId === r.id ? '▲' : '▼'}</span></td>
                    <td><Tag text={r.type || r.category || '-'} /></td>
                    <td>{r.submitter?.nickname || r.submitter?.username || r.author?.nickname || '-'}</td>
                    <td><Tag text={r.status} /></td>
                    <td>{formatTime(r.createdAt)}</td>
                    <td>
                      <div className="admin-inline-actions" onClick={e => e.stopPropagation()}>
                        {(r.status === 'pending' || r.status === 'paused' || r.status === 'rejected') && (
                          <button className="btn btn-xs btn-p" onClick={() => {
                            reviewResource(session, r.type || 'tool', r.id, 'approve', '审核通过').then(() => { showToast('审核通过，已通知作者'); reload() }).catch(e => showToast(e.message))
                          }}>通过</button>
                        )}
                        {(r.status === 'pending' || r.status === 'published') && (
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setRejectId(r.id); setRejectReason('') }}>拒绝</button>
                        )}
                        {r.status === 'published' && (
                          <button className="btn btn-xs" onClick={() => {
                            reviewResource(session, r.type || 'tool', r.id, 'pause', '暂停展示').then(() => { showToast('已暂停展示'); reload() }).catch(e => showToast(e.message))
                          }}>暂停</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {/* 展开预览行 */}
                  {expandedId === r.id && (
                    <tr>
                      <td colSpan={6} style={{ padding: 0 }}>
                        <div style={{ padding: '12px 16px', background: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
                          {/* 描述/简介 */}
                          {(r.description || r.tagline || r.excerpt) && (
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4, fontWeight: 600 }}>描述</div>
                              <div style={{ fontSize: 12, color: '#374151', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{r.description || r.tagline || r.excerpt}</div>
                            </div>
                          )}
                          {/* 封面/图标 */}
                          {(r.cover || r.icon || r.thumbnail) && (
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4, fontWeight: 600 }}>封面/图标</div>
                              <img src={r.cover || r.icon || r.thumbnail} alt="封面" style={{ maxWidth: 300, maxHeight: 180, borderRadius: 6, border: '1px solid #e5e7eb', objectFit: 'cover' }} />
                            </div>
                          )}
                          {/* 视频预览 */}
                          {(r.type === 'video' && (r.playUrl || r.url || r.videoUrl)) && (
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4, fontWeight: 600 }}>视频预览</div>
                              <video src={r.playUrl || r.url || r.videoUrl} controls style={{ maxWidth: '100%', maxHeight: 300, borderRadius: 6, background: '#000' }} />
                            </div>
                          )}
                          {/* 其他元信息 */}
                          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11, color: '#6b7280' }}>
                            {r.url && <span>链接：<a href={r.url} target="_blank" rel="noreferrer" style={{ color: '#B8860B' }}>{r.url}</a></span>}
                            {r.tags && <span>标签：{Array.isArray(r.tags) ? r.tags.join(', ') : r.tags}</span>}
                            {r.downloads !== undefined && <span>下载量：{r.downloads}</span>}
                            {r.likes !== undefined && <span>点赞：{r.likes}</span>}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  {/* 打回理由输入行 */}
                  {rejectId === r.id && (
                    <tr>
                      <td colSpan={6} style={{ padding: 0 }}>
                        <div style={{ padding: '12px 16px', background: '#fef2f2', borderTop: '1px solid #fecaca' }}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: '#dc2626', marginBottom: 6 }}>打回理由（必填，将通知作者）</div>
                          <textarea
                            value={rejectReason}
                            onChange={e => setRejectReason(e.target.value)}
                            placeholder="请输入打回理由，例如：资源描述不完整、内容不符合规范等"
                            rows={2}
                            style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit' }}
                            onClick={e => e.stopPropagation()}
                          />
                          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                            <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={e => { e.stopPropagation(); handleReject(r) }}>确认拒绝</button>
                            <button className="btn btn-xs" onClick={e => { e.stopPropagation(); setRejectId('') }}>取消</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#9ca3af' }}>{statusFilter === 'pending' ? '暂无待审核资源' : '暂无资源'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}


/* ============================================================
   交易管理 · 资金交易（真实API）
   ============================================================ */
function TradeFunds({ session }: { session: AdminSession }) {
  const withdrawals = useApi(() => getWithdrawals(session, { pageSize: 10 }), [session])
  const verifications = useApi(() => getVerifications(session, { pageSize: 10 }), [session])
  const bankAccounts = useApi(() => getBankAccounts(session, { pageSize: 10 }), [session])

  const loading = withdrawals.loading || verifications.loading
  if (loading) return <Loading />

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 资金概览 */}
      <div className="admin-grid-4">
        <div className="admin-metric">
          <div className="admin-metric-label">待处理提现</div>
          <div className="admin-metric-value" style={{ fontSize: 22 }}>{withdrawals.data?.total ?? 0} 笔</div>
          <div className="admin-metric-trend">总金额 ¥{(withdrawals.data as any)?.totalAmount?.toLocaleString() ?? 0}</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">待实名认证</div>
          <div className="admin-metric-value" style={{ fontSize: 22 }}>{verifications.data?.total ?? 0} 条</div>
          <div className="admin-metric-trend">需人工审核</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">银行账户</div>
          <div className="admin-metric-value" style={{ fontSize: 22 }}>{bankAccounts.data?.total ?? 0} 个</div>
          <div className="admin-metric-trend">已绑定账户</div>
        </div>
        <div className="admin-metric">
          <div className="admin-metric-label">操作</div>
          <div style={{ padding: '8px 0' }}>
            <button className="btn btn-xs btn-p" onClick={() => {
              createTestTopup(session, { amount: 100, note: '测试充值', channel: 'mock' })
                .then(() => { showToast('测试充值成功'); withdrawals.reload() })
                .catch(e => showToast(e.message))
            }}>测试充值 ¥100</button>
          </div>
        </div>
      </div>

      {/* 提现列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">提现申请列表</div>
          <div className="admin-card-sub">待审核的提现申请</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>用户</th><th>金额</th><th>状态</th><th>申请时间</th><th>操作</th></tr></thead>
            <tbody>
              {(withdrawals.data?.items || []).map((w: any) => (
                <tr key={w.id}>
                  <td><strong>{w.user?.nickname || w.user?.username || '-'}</strong></td>
                  <td>¥{w.amount?.toLocaleString() ?? 0}</td>
                  <td><Tag text={w.status} /></td>
                  <td>{formatTime(w.createdAt)}</td>
                  <td>
                    <div className="admin-inline-actions">
                      <button className="btn btn-xs btn-p" onClick={() => {
                        batchReviewWithdrawals(session, [w.id], 'approve', '审核通过')
                          .then(() => { showToast('已批准提现'); withdrawals.reload() })
                          .catch(e => showToast(e.message))
                      }}>批准</button>
                      <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                        batchReviewWithdrawals(session, [w.id], 'reject', '审核不通过')
                          .then(() => { showToast('已拒绝提现'); withdrawals.reload() })
                          .catch(e => showToast(e.message))
                      }}>拒绝</button>
                    </div>
                  </td>
                </tr>
              ))}
              {(!withdrawals.data?.items || withdrawals.data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无提现申请</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {/* 实名认证列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">实名认证审核</div>
          <div className="admin-card-sub">待审核的实名认证申请</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>用户</th><th>真实姓名</th><th>证件号</th><th>状态</th><th>提交时间</th></tr></thead>
            <tbody>
              {(verifications.data?.items || []).map((v: any) => (
                <tr key={v.id}>
                  <td><strong>{v.user?.nickname || v.user?.username || '-'}</strong></td>
                  <td>{v.realName || '-'}</td>
                  <td>{v.idNumber ? `${v.idNumber.slice(0, 4)}****${v.idNumber.slice(-4)}` : '-'}</td>
                  <td><Tag text={v.status} /></td>
                  <td>{formatTime(v.createdAt)}</td>
                </tr>
              ))}
              {(!verifications.data?.items || verifications.data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无认证申请</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   交易管理 · 订单管理（真实API）
   ============================================================ */
function TradeOrders({ session }: { session: AdminSession }) {
  const [selectedId, setSelectedId] = useState('')
  const { data, loading, error, reload } = useApi(() => getOrders(session, { pageSize: 20 }), [session])

  const items = data?.items || []
  const selected = items.find((o: any) => o.id === selectedId) || items[0]

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-split">
        <div className="admin-select-list">
          {items.map((o: any) => (
            <div key={o.id} className={`admin-select-item ${(selectedId || items[0]?.id) === o.id ? 'active' : ''}`} onClick={() => setSelectedId(o.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12 }}>{o.title || o.resourceName || `订单 ${o.id?.slice(0, 8)}`}</strong>
                <Tag text={o.status} />
              </div>
              <p style={{ fontSize: 11, color: '#7f8ba3' }}>{o.buyer?.nickname || '-'} → {o.seller?.nickname || '-'} · ¥{o.amount ?? 0}</p>
            </div>
          ))}
          {items.length === 0 && <Empty text="暂无订单" />}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">{selected.title || selected.resourceName || `订单 ${selected.id?.slice(0, 8)}`}</div>
                <div className="admin-card-sub">买家：{selected.buyer?.nickname || '-'} · 卖家：{selected.seller?.nickname || '-'}</div>
              </div>
              <Tag text={selected.status} />
            </div>
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>订单金额</span><strong>¥{selected.amount ?? 0}</strong></div>
              <div className="admin-meta-cell"><span>平台抽成</span><strong>¥{selected.platformFee ?? 0}</strong></div>
              <div className="admin-meta-cell"><span>创建时间</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{formatTime(selected.createdAt)}</strong></div>
              <div className="admin-meta-cell"><span>订单状态</span><strong>{selected.status}</strong></div>
            </div>
            <div className="admin-preview-copy">{selected.description || selected.note || '无详细信息'}</div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   交易管理 · 订单纠纷（真实API）
   ============================================================ */
function TradeDisputes({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getOrders(session, { pageSize: 20, status: 'disputed' }), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">订单纠纷处理</div>
          <div className="admin-card-sub">退款、延长收货与处理记录（共 {data?.total ?? 0} 条纠纷）</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>订单号</th><th>买家</th><th>卖家</th><th>金额</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((d: any) => (
                <tr key={d.id}>
                  <td><strong>{d.id?.slice(0, 12) || '-'}</strong></td>
                  <td>{d.buyer?.nickname || '-'}</td>
                  <td>{d.seller?.nickname || '-'}</td>
                  <td>¥{d.amount ?? 0}</td>
                  <td><Tag text={d.status} /></td>
                  <td>
                    <div className="admin-inline-actions">
                      <button className="btn btn-xs btn-p" onClick={() => {
                        resolveOrderDispute(session, d.id, 'refund', '同意退款')
                          .then(() => { showToast('已退款'); reload() })
                          .catch(e => showToast(e.message))
                      }}>退款</button>
                      <button className="btn btn-xs" onClick={() => {
                        resolveOrderDispute(session, d.id, 'extend_receipt', '延长收货')
                          .then(() => { showToast('已延长收货时间'); reload() })
                          .catch(e => showToast(e.message))
                      }}>延长收货</button>
                      <button className="btn btn-xs" onClick={() => {
                        resolveOrderDispute(session, d.id, 'reject', '驳回纠纷')
                          .then(() => { showToast('已驳回'); reload() })
                          .catch(e => showToast(e.message))
                      }}>驳回</button>
                    </div>
                  </td>
                </tr>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无纠纷订单</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   交易管理 · 平台收入（概览数据）
   ============================================================ */
function TradeIncome({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getOverview(session, 30), [session])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>
  if (!data) return <Empty />

  const { cards } = data
  const barLabels = ['交易总额', '平台抽成', '待处理提现', '活跃用户']
  const barValues = [cards?.transactionVolume ?? 0, cards?.platformFeeTotal ?? 0, cards?.pendingWithdrawals ?? 0, cards?.activeUsers7d ?? 0]
  const maxBar = Math.max(...barValues, 1)

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">收入概览</div><div className="admin-card-sub">平台核心财务指标</div></div>
          <button className="btn btn-xs" onClick={reload}>刷新</button>
        </div>
        <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 16, padding: '16px 24px' }}>
          {barValues.map((v, i) => (
            <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#1a1d26' }}>{typeof v === 'number' && v > 1000 ? `¥${(v / 1000).toFixed(1)}k` : v}</div>
              <div style={{ width: '100%', maxWidth: 56, background: ['#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6'][i], borderRadius: 6, height: `${(v / maxBar) * 150}px`, minHeight: 8, opacity: 0.8 }} />
              <div style={{ fontSize: 10, color: '#9ca3af' }}>{barLabels[i]}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="admin-grid-4">
        <div className="admin-metric"><div className="admin-metric-label">交易总额</div><div className="admin-metric-value">¥{(cards?.transactionVolume ?? 0).toLocaleString()}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">平台抽成</div><div className="admin-metric-value">¥{(cards?.platformFeeTotal ?? 0).toLocaleString()}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">总订单数</div><div className="admin-metric-value">{cards?.totalOrders ?? 0}</div></div>
        <div className="admin-metric"><div className="admin-metric-label">总资源数</div><div className="admin-metric-value">{cards?.totalResources ?? 0}</div></div>
      </div>
    </div>
  )
}


/* ============================================================
   产品配置 · 模型市场（资源API type=model）
   ============================================================ */
function ProductModels({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('pending')
  const [expandedId, setExpandedId] = useState<string>('')
  const [rejectId, setRejectId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const { data, loading, error, reload } = useApi(() => getResources(session, { type: 'model', pageSize: 30, status: statusFilter }), [session, statusFilter])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  const handleReject = (m: any) => {
    if (!rejectReason.trim()) { showToast('请填写打回理由'); return }
    reviewResource(session, 'model', m.id, 'reject', rejectReason.trim())
      .then(() => { showToast('已拒绝，已通知作者'); setRejectId(''); setRejectReason(''); reload() })
      .catch(e => showToast(e.message))
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">模型市场管理</div>
          <div className="admin-card-sub">模型资源列表（共 {data?.total ?? 0} 个）。点击名称可展开预览。</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            {[{ key: 'pending', label: '待审核' }, { key: 'all', label: '全部' }, { key: 'published', label: '已上架' }, { key: 'rejected', label: '已拒绝' }, { key: 'paused', label: '已暂停' }].map(t => (
              <button key={t.key} className={`btn btn-sm ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>模型名称</th><th>提交者</th><th>类型</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((m: any) => (
                <React.Fragment key={m.id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === m.id ? '' : m.id)}>
                    <td><strong style={{ color: '#B8860B' }}>{m.name || m.title || '未命名'}</strong> <span style={{ fontSize: 10, color: '#9ca3af' }}>{expandedId === m.id ? '▲' : '▼'}</span></td>
                    <td>{m.submitter?.nickname || m.author?.nickname || '-'}</td>
                    <td>{m.category || 'model'}</td>
                    <td><Tag text={m.status} /></td>
                    <td>{formatTime(m.createdAt)}</td>
                    <td>
                      <div className="admin-inline-actions" onClick={e => e.stopPropagation()}>
                        {(m.status === 'pending' || m.status === 'paused' || m.status === 'rejected') && (
                          <button className="btn btn-xs btn-p" onClick={() => {
                            reviewResource(session, 'model', m.id, 'approve', '审核通过上架').then(() => { showToast('已上架，已通知作者'); reload() }).catch(e => showToast(e.message))
                          }}>上架</button>
                        )}
                        {m.status === 'published' && (
                          <button className="btn btn-xs" onClick={() => {
                            reviewResource(session, 'model', m.id, 'pause', '暂停').then(() => { showToast('已暂停'); reload() }).catch(e => showToast(e.message))
                          }}>暂停</button>
                        )}
                        {(m.status === 'pending' || m.status === 'published') && (
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setRejectId(m.id); setRejectReason('') }}>拒绝</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedId === m.id && (
                    <tr><td colSpan={6} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
                        {(m.description || m.tagline) && <div style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>描述</div><div style={{ fontSize: 12, color: '#374151', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{m.description || m.tagline}</div></div>}
                        {(m.cover || m.icon) && <div style={{ marginBottom: 8 }}><img src={m.cover || m.icon} alt="" style={{ maxWidth: 300, maxHeight: 160, borderRadius: 6, border: '1px solid #e5e7eb' }} /></div>}
                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11, color: '#6b7280' }}>
                          {m.url && <span>链接：<a href={m.url} target="_blank" rel="noreferrer" style={{ color: '#B8860B' }}>{m.url}</a></span>}
                          {m.tags && <span>标签：{Array.isArray(m.tags) ? m.tags.join(', ') : m.tags}</span>}
                          {m.downloads !== undefined && <span>下载量：{m.downloads}</span>}
                        </div>
                      </div>
                    </td></tr>
                  )}
                  {rejectId === m.id && (
                    <tr><td colSpan={6} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#fef2f2', borderTop: '1px solid #fecaca' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#dc2626', marginBottom: 6 }}>打回理由（必填，将通知作者）</div>
                        <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="请输入打回理由" rows={2} style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit' }} onClick={e => e.stopPropagation()} />
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={e => { e.stopPropagation(); handleReject(m) }}>确认拒绝</button>
                          <button className="btn btn-xs" onClick={e => { e.stopPropagation(); setRejectId('') }}>取消</button>
                        </div>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#9ca3af' }}>{statusFilter === 'pending' ? '暂无待审核模型' : '暂无模型资源'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   产品配置 · AI 工具管理（资源API type=tool）
   ============================================================ */
function ProductTools({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('pending')
  const [expandedId, setExpandedId] = useState<string>('')
  const [rejectId, setRejectId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const { data, loading, error, reload } = useApi(() => getResources(session, { type: 'tool', pageSize: 30, status: statusFilter }), [session, statusFilter])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  const handleReject = (t: any) => {
    if (!rejectReason.trim()) { showToast('请填写打回理由'); return }
    reviewResource(session, 'tool', t.id, 'reject', rejectReason.trim())
      .then(() => { showToast('已拒绝，已通知作者'); setRejectId(''); setRejectReason(''); reload() })
      .catch(e => showToast(e.message))
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">AI 工具管理</div>
          <div className="admin-card-sub">工具列表与排版配置（共 {data?.total ?? 0} 个）。点击名称可展开预览。</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            {[{ key: 'pending', label: '待审核' }, { key: 'all', label: '全部' }, { key: 'published', label: '已通过' }, { key: 'rejected', label: '已拒绝' }, { key: 'paused', label: '已暂停' }].map(t => (
              <button key={t.key} className={`btn btn-sm ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>工具名称</th><th>提交者</th><th>分类</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((t: any) => (
                <React.Fragment key={t.id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === t.id ? '' : t.id)}>
                    <td><strong style={{ color: '#B8860B' }}>{t.name || t.title || '未命名'}</strong> <span style={{ fontSize: 10, color: '#9ca3af' }}>{expandedId === t.id ? '▲' : '▼'}</span></td>
                    <td>{t.submitter?.nickname || t.author?.nickname || '-'}</td>
                    <td>{t.category || 'tool'}</td>
                    <td><Tag text={t.status} /></td>
                    <td>{formatTime(t.createdAt)}</td>
                    <td>
                      <div className="admin-inline-actions" onClick={e => e.stopPropagation()}>
                        {(t.status === 'pending' || t.status === 'paused' || t.status === 'rejected') && (
                          <button className="btn btn-xs btn-p" onClick={() => {
                            reviewResource(session, 'tool', t.id, 'approve', '通过').then(() => { showToast('已通过，已通知作者'); reload() }).catch(e => showToast(e.message))
                          }}>通过</button>
                        )}
                        {(t.status === 'pending' || t.status === 'published') && (
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setRejectId(t.id); setRejectReason('') }}>拒绝</button>
                        )}
                        {t.status === 'published' && (
                          <button className="btn btn-xs" onClick={() => {
                            reviewResource(session, 'tool', t.id, 'pause', '暂停').then(() => { showToast('已暂停'); reload() }).catch(e => showToast(e.message))
                          }}>暂停</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedId === t.id && (
                    <tr><td colSpan={6} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
                        {(t.description || t.tagline) && <div style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>描述</div><div style={{ fontSize: 12, color: '#374151', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{t.description || t.tagline}</div></div>}
                        {(t.cover || t.icon) && <div style={{ marginBottom: 8 }}><img src={t.cover || t.icon} alt="" style={{ maxWidth: 300, maxHeight: 160, borderRadius: 6, border: '1px solid #e5e7eb' }} /></div>}
                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11, color: '#6b7280' }}>
                          {t.url && <span>链接：<a href={t.url} target="_blank" rel="noreferrer" style={{ color: '#B8860B' }}>{t.url}</a></span>}
                          {t.tags && <span>标签：{Array.isArray(t.tags) ? t.tags.join(', ') : t.tags}</span>}
                        </div>
                      </div>
                    </td></tr>
                  )}
                  {rejectId === t.id && (
                    <tr><td colSpan={6} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#fef2f2', borderTop: '1px solid #fecaca' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#dc2626', marginBottom: 6 }}>打回理由（必填，将通知作者）</div>
                        <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="请输入打回理由" rows={2} style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit' }} onClick={e => e.stopPropagation()} />
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={e => { e.stopPropagation(); handleReject(t) }}>确认拒绝</button>
                          <button className="btn btn-xs" onClick={e => { e.stopPropagation(); setRejectId('') }}>取消</button>
                        </div>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#9ca3af' }}>{statusFilter === 'pending' ? '暂无待审核工具' : '暂无工具资源'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   产品配置 · 视频管理（资源API type=video）
   ============================================================ */
function ProductVideo({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('pending')
  const [expandedId, setExpandedId] = useState<string>('')
  const [rejectId, setRejectId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const { data, loading, error, reload } = useApi(() => getResources(session, { type: 'video', pageSize: 30, status: statusFilter }), [session, statusFilter])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  const handleReject = (v: any) => {
    if (!rejectReason.trim()) { showToast('请填写打回理由'); return }
    reviewResource(session, 'video', v.id, 'reject', rejectReason.trim())
      .then(() => { showToast('已拒绝，已通知作者'); setRejectId(''); setRejectReason(''); reload() })
      .catch(e => showToast(e.message))
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">视频管理</div>
          <div className="admin-card-sub">视频资源列表（共 {data?.total ?? 0} 个）。点击标题可展开预览播放。</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            {[{ key: 'pending', label: '待审核' }, { key: 'all', label: '全部' }, { key: 'published', label: '已上架' }, { key: 'rejected', label: '已拒绝' }, { key: 'paused', label: '已下架' }].map(t => (
              <button key={t.key} className={`btn btn-sm ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>视频标题</th><th>提交者</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {(data?.items || []).map((v: any) => (
                <React.Fragment key={v.id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === v.id ? '' : v.id)}>
                    <td><strong style={{ color: '#B8860B' }}>{v.name || v.title || '未命名'}</strong> <span style={{ fontSize: 10, color: '#9ca3af' }}>{expandedId === v.id ? '▲' : '▼'}</span></td>
                    <td>{v.submitter?.nickname || v.author?.nickname || '-'}</td>
                    <td><Tag text={v.status} /></td>
                    <td>{formatTime(v.createdAt)}</td>
                    <td>
                      <div className="admin-inline-actions" onClick={e => e.stopPropagation()}>
                        {(v.status === 'pending' || v.status === 'paused' || v.status === 'rejected') && (
                          <button className="btn btn-xs btn-p" onClick={() => {
                            reviewResource(session, 'video', v.id, 'approve', '上架').then(() => { showToast('已上架，已通知作者'); reload() }).catch(e => showToast(e.message))
                          }}>上架</button>
                        )}
                        {v.status === 'published' && (
                          <button className="btn btn-xs" onClick={() => {
                            reviewResource(session, 'video', v.id, 'pause', '下架').then(() => { showToast('已下架'); reload() }).catch(e => showToast(e.message))
                          }}>下架</button>
                        )}
                        {(v.status === 'pending' || v.status === 'published') && (
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { setRejectId(v.id); setRejectReason('') }}>拒绝</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {expandedId === v.id && (
                    <tr><td colSpan={5} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
                        {/* 视频播放器 */}
                        {(v.playUrl || v.url || v.videoUrl) && (
                          <div style={{ marginBottom: 10 }}>
                            <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>视频预览</div>
                            <video src={v.playUrl || v.url || v.videoUrl} controls style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 6, background: '#000' }} />
                          </div>
                        )}
                        {/* 封面图 */}
                        {(v.cover || v.thumbnail) && (
                          <div style={{ marginBottom: 10 }}>
                            <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>封面</div>
                            <img src={v.cover || v.thumbnail} alt="" style={{ maxWidth: 300, maxHeight: 180, borderRadius: 6, border: '1px solid #e5e7eb' }} />
                          </div>
                        )}
                        {/* 描述 */}
                        {v.description && <div style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>描述</div><div style={{ fontSize: 12, color: '#374151', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{v.description}</div></div>}
                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11, color: '#6b7280' }}>
                          {v.tags && <span>标签：{Array.isArray(v.tags) ? v.tags.join(', ') : v.tags}</span>}
                          {v.views !== undefined && <span>播放量：{v.views}</span>}
                          {v.likes !== undefined && <span>点赞：{v.likes}</span>}
                        </div>
                      </div>
                    </td></tr>
                  )}
                  {rejectId === v.id && (
                    <tr><td colSpan={5} style={{ padding: 0 }}>
                      <div style={{ padding: '12px 16px', background: '#fef2f2', borderTop: '1px solid #fecaca' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#dc2626', marginBottom: 6 }}>打回理由（必填，将通知作者）</div>
                        <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="请输入打回理由" rows={2} style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit' }} onClick={e => e.stopPropagation()} />
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={e => { e.stopPropagation(); handleReject(v) }}>确认拒绝</button>
                          <button className="btn btn-xs" onClick={e => { e.stopPropagation(); setRejectId('') }}>取消</button>
                        </div>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>{statusFilter === 'pending' ? '暂无待审核视频' : '暂无视频资源'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   产品配置 · 推荐内容（帖子推荐 + 资源推荐）
   ============================================================ */
function ProductRecommend({ session }: { session: AdminSession }) {
  const posts = useApi(() => getPosts(session, { pageSize: 10, status: 'all' }), [session])
  const resources = useApi(() => getResources(session, { pageSize: 10, type: 'all' }), [session])

  if (posts.loading || resources.loading) return <Loading />

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-grid-2">
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">推荐帖子</div><div className="admin-card-sub">可设为推荐的帖子列表</div></div></div>
          <div className="admin-list">
            {(posts.data?.items || []).slice(0, 6).map((p: any) => (
              <div className="admin-list-item" key={p.id}>
                <div className="admin-list-copy">
                  <strong>{p.title || '无标题'}</strong>
                  <p>{p.author?.nickname || '-'} · {formatTime(p.createdAt)}</p>
                </div>
                <button className="btn btn-xs btn-p" onClick={() => {
                  reviewPost(session, p.id, 'feature', '推荐').then(() => { showToast('已推荐'); posts.reload() }).catch(e => showToast(e.message))
                }}>推荐</button>
              </div>
            ))}
            {(!posts.data?.items || posts.data.items.length === 0) && <Empty />}
          </div>
        </div>
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">推荐资源</div><div className="admin-card-sub">可设为推荐的资源列表</div></div></div>
          <div className="admin-list">
            {(resources.data?.items || []).slice(0, 6).map((r: any) => (
              <div className="admin-list-item" key={r.id}>
                <div className="admin-list-copy">
                  <strong>{r.name || r.title || '未命名'}</strong>
                  <p>{r.type || r.category || '-'} · {formatTime(r.createdAt)}</p>
                </div>
                <button className="btn btn-xs btn-p" onClick={() => {
                  reviewResource(session, r.type || 'tool', r.id, 'approve', '推荐').then(() => { showToast('已推荐'); resources.reload() }).catch(e => showToast(e.message))
                }}>推荐</button>
              </div>
            ))}
            {(!resources.data?.items || resources.data.items.length === 0) && <Empty />}
          </div>
        </div>
      </div>
    </div>
  )
}


/* ============================================================
   系统 · 操作日志（真实API）
   ============================================================ */
function SystemLogs({ session }: { session: AdminSession }) {
  const [page, setPage] = useState(1)
  const { data, loading, error, reload } = useApi(() => getAuditLogs(session, { page, pageSize: 30 }), [session, page])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div className="admin-card-title">操作日志</div>
            <div className="admin-card-sub">只读审计日志 — 共 {data?.total ?? 0} 条记录</div>
          </div>
          <button className="btn btn-xs" onClick={reload}>刷新</button>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象类型</th><th>对象ID</th></tr></thead>
            <tbody>
              {(data?.items || []).map((l: any) => (
                <tr key={l.id}>
                  <td>{formatTime(l.createdAt)}</td>
                  <td><strong>{l.actor?.nickname || l.actor?.username || '-'}</strong></td>
                  <td>{l.action}</td>
                  <td>{l.entityType}</td>
                  <td style={{ fontSize: 10, color: '#7f8ba3' }}>{l.entityId?.slice(0, 12) || '-'}</td>
                </tr>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无日志</td></tr>}
            </tbody>
          </table>
        </div>
        {/* 分页 */}
        {data && data.total > 30 && (
          <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'center', gap: 8 }}>
            <button className="btn btn-xs" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>上一页</button>
            <span style={{ fontSize: 12, color: '#7f8ba3', lineHeight: '28px' }}>第 {page} 页 / 共 {Math.ceil(data.total / 30)} 页</span>
            <button className="btn btn-xs" disabled={!data.hasMore} onClick={() => setPage(p => p + 1)}>下一页</button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 异常反馈（系统监控 + 用户管理）
   ============================================================ */
function SystemAnomaly({ session }: { session: AdminSession }) {
  const monitor = useApi(() => getSystemMonitor(session), [session])
  const users = useApi(() => getUsers(session, { pageSize: 20, status: 'all' }), [session])

  if (monitor.loading || users.loading) return <Loading />

  const sys = monitor.data || {} as any
  const suspendedUsers = (users.data?.items || []).filter((u: any) => u.status === 'suspended' || u.status === 'banned')

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 系统状态 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">系统监控中心</div><div className="admin-card-sub">服务状态与风控概览</div></div>
          <button className="btn btn-xs" onClick={monitor.reload}>刷新</button>
        </div>
        <div className="admin-grid-4" style={{ padding: '0 16px 16px' }}>
          <div className="admin-metric">
            <div className="admin-metric-label">PostgreSQL</div>
            <div className="admin-metric-value" style={{ color: sys.postgres === 'up' ? '#16a34a' : '#dc2626' }}>{sys.postgres === 'up' ? '正常' : '异常'}</div>
          </div>
          <div className="admin-metric">
            <div className="admin-metric-label">Redis</div>
            <div className="admin-metric-value" style={{ color: sys.redis === 'up' ? '#16a34a' : '#dc2626' }}>{sys.redis === 'up' ? '正常' : '异常'}</div>
          </div>
          <div className="admin-metric">
            <div className="admin-metric-label">活跃会话</div>
            <div className="admin-metric-value">{sys.activeSessions ?? 0}</div>
          </div>
          <div className="admin-metric">
            <div className="admin-metric-label">运行时间</div>
            <div className="admin-metric-value" style={{ fontSize: 14 }}>{sys.uptime ? `${Math.floor(sys.uptime / 3600)}h` : '-'}</div>
          </div>
        </div>
      </div>

      {/* 用户风控 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">用户风控管理</div><div className="admin-card-sub">可疑用户冻结与解冻（共 {users.data?.total ?? 0} 用户）</div></div>
        </div>
        <div className="admin-list">
          {(users.data?.items || []).slice(0, 15).map((u: any) => (
            <div className="admin-risk-card" key={u.id}>
              <div className="admin-risk-top">
                <div>
                  <div className="admin-risk-title">{u.nickname || u.username}</div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3 }}>角色：{u.role} · 注册：{formatTime(u.createdAt)}</div>
                </div>
                <Tag text={u.status} />
              </div>
              <div className="admin-risk-desc">邮箱：{u.email || '-'}</div>
              <div className="admin-inline-actions" style={{ marginTop: 8 }}>
                {u.status !== 'suspended' ? (
                  <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                    updateUserStatus(session, u.id, 'suspend', '风控冻结')
                      .then(() => { showToast(`已冻结 ${u.nickname || u.username}`); users.reload() })
                      .catch(e => showToast(e.message))
                  }}>冻结账号</button>
                ) : (
                  <button className="btn btn-xs btn-p" onClick={() => {
                    updateUserStatus(session, u.id, 'activate', '解除冻结')
                      .then(() => { showToast(`已解冻 ${u.nickname || u.username}`); users.reload() })
                      .catch(e => showToast(e.message))
                  }}>解冻账号</button>
                )}
              </div>
            </div>
          ))}
          {(!users.data?.items || users.data.items.length === 0) && <Empty text="暂无用户数据" />}
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 权限管理（前端展示）
   ============================================================ */
function SystemRoles() {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 角色卡片 */}
      <div className="admin-role-cards">
        {ADMIN_ROLES.map(r => (
          <div className="admin-role-card" key={r.id}>
            <strong>{r.name}</strong>
            <p>账号：{r.account}<br />范围：{r.scope}</p>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {r.perms.map(p => <span key={p} className="tag t-gn" style={{ height: 22, fontSize: 10 }}>{ADMIN_PERMISSION_MODULES.find(m => m.key === p)?.label || p}</span>)}
            </div>
          </div>
        ))}
      </div>

      {/* 权限矩阵 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}><div className="admin-card-title">权限矩阵</div></div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>模块</th>
                {ADMIN_ROLES.map(r => <th key={r.id}>{r.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {ADMIN_PERMISSION_MODULES.map(m => (
                <tr key={m.key}>
                  <td><strong>{m.label}</strong></td>
                  {ADMIN_ROLES.map(r => (
                    <td key={r.id} style={{ textAlign: 'center' }}>
                      {r.perms.includes(m.key) ? <span style={{ color: '#16a34a', fontWeight: 700 }}>✓</span> : <span style={{ color: '#d1d5db' }}>—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 安全登录
   ============================================================ */
function SystemSecurity() {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-security-grid">
        {/* 安全策略说明 */}
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">安全策略说明</div><div className="admin-card-sub">管理后台安全认证机制</div></div></div>
          <div className="admin-policy-list">
            <div className="admin-policy-item">
              <strong>管理员认证</strong>
              <p>登录需使用社区后端的管理员账号（ADMIN / MODERATOR 角色），通过用户名和密码进行身份验证。</p>
            </div>
            <div className="admin-policy-item">
              <strong>权限隔离</strong>
              <p>管理后台与社区前台完全分离，仅管理员角色可访问。不同角色拥有不同的功能权限。</p>
            </div>
            <div className="admin-policy-item">
              <strong>审计追踪</strong>
              <p>登录、退出、权限变更等关键操作均自动写入审计日志，支持按时间、操作者、动作类型检索。</p>
            </div>
            <div className="admin-policy-item">
              <strong>会话管理</strong>
              <p>使用 JWT Token 进行会话管理，Token 过期后需重新登录。建议定期更换密码。</p>
            </div>
          </div>
        </div>

        {/* 安全建议 */}
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">安全建议</div></div></div>
          <div className="admin-policy-list">
            <div className="admin-policy-item">
              <strong>定期更换密码</strong>
              <p>建议每 90 天更换一次管理员密码，避免使用与其他平台相同的密码。</p>
            </div>
            <div className="admin-policy-item">
              <strong>最小权限原则</strong>
              <p>为每个管理员分配最小必要权限，避免使用超级管理员账号进行日常操作。</p>
            </div>
            <div className="admin-policy-item">
              <strong>操作复核</strong>
              <p>重要操作（如冻结账号、批量退款）建议由两人以上确认后执行。</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
