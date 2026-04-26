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
  getPostDetail,
  getNotes,
  reviewNote,
  getNoteDetail,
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
  publishAnnouncement,
  unpublishAnnouncement,
  scheduleAnnouncement,
  publishScheduledAnnouncement,
  pushAnnouncementNotification,
  getOverviewExtended,
  updateAdminProfile,
  uploadAdminAvatar,
  getAdminProfile,
  setOnTokenRefreshed,
  refreshAdminToken,
  getAdminMe,
  getTrackOverview,
  getTrackEvents,
  getTrackRules,
  updateTrackRule,
  getTrackRealtimeStream,
  getTrackTimeseries,
  getTrackTopEvents,
  getTrackAlerts,
  createTrackAlert,
  updateTrackAlert,
  deleteTrackAlert,
  seedTrackRules,
  getIdeas,
  reviewIdea,
  getServices,
  reviewService,
  getFeedbacks,
  replyFeedback,
  updateFeedbackStatus,
} from '@/lib/admin-api'
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
  BarChart, Bar,
} from 'recharts'
import { renderMarkdown } from '@/lib/render-markdown'
import { LivePreview } from '@/components/LivePreview'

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
  // 用 ref 保存最新 fetcher，避免闭包过期
  const fetcherRef = useRef(fetcher)
  useEffect(() => { fetcherRef.current = fetcher })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => {
    setLoading(true); setError('')
    fetcherRef.current().then(setData).catch((e: any) => setError(e?.message || String(e))).finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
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

  /* 管理员独立资料（AdminProfile，与社区账号完全隔离） */
  const [adminProfile, setAdminProfile] = useState<{ displayName: string; avatar: string | null; bio: string | null } | null>(null)
  const [profileEditing, setProfileEditing] = useState(false)
  const [profileNickname, setProfileNickname] = useState('')
  const [profileAvatar, setProfileAvatar] = useState('')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileAvatarFile, setProfileAvatarFile] = useState<File | null>(null)
  const [profileAvatarPreview, setProfileAvatarPreview] = useState('')
  const avatarFileInputRef = useRef<HTMLInputElement>(null)

  async function openProfileEditor() {
    if (!session) return
    // 从服务器加载 AdminProfile（不是 session.user）
    try {
      const p = await getAdminProfile(session)
      setAdminProfile(p)
      setProfileNickname(p.displayName || '')
      setProfileAvatar(p.avatar || '')
    } catch {
      setProfileNickname(adminProfile?.displayName || session.user.username || '')
      setProfileAvatar(adminProfile?.avatar || '')
    }
    setProfileAvatarFile(null)
    setProfileAvatarPreview('')
    setProfileEditing(true)
  }

  function handleAvatarFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setProfileAvatarFile(file)
    const reader = new FileReader()
    reader.onload = ev => setProfileAvatarPreview(ev.target?.result as string)
    reader.readAsDataURL(file)
  }

  async function saveProfile() {
    if (!session || profileSaving) return
    setProfileSaving(true)
    try {
      let avatarUrl = profileAvatar.trim() || undefined
      // 如果选择了本地文件，先上传到服务器
      if (profileAvatarFile) {
        const uploadResult = await uploadAdminAvatar(session, profileAvatarFile)
        avatarUrl = uploadResult.url
      }
      const updated = await updateAdminProfile(session, {
        displayName: profileNickname.trim() || undefined,
        avatar: avatarUrl ?? null,
      })
      // 只更新 AdminProfile 状态，不修改 session.user（社区账号）
      setAdminProfile({ displayName: updated.displayName, avatar: updated.avatar, bio: updated.bio })
      setProfileEditing(false)
      setProfileAvatarFile(null)
      setProfileAvatarPreview('')
      showToast('管理员资料已更新（社区账号不受影响）')
    } catch (e: any) {
      showToast('保存失败：' + e.message)
    } finally {
      setProfileSaving(false)
    }
  }

  const meta = useMemo(() => adminFindMeta(current), [current])

  /* ===== Token 自动刷新注册 ===== */
  useEffect(() => {
    // 注册 token 刷新回调：当 request() 自动刷新后，同步更新内存 session
    setOnTokenRefreshed((newToken: string) => {
      setSession(prev => {
        if (!prev) return prev
        const updated = { ...prev, accessToken: newToken }
        localStorage.setItem('admin_session', JSON.stringify(updated))
        return updated
      })
    })
  }, [])

  /* ===== 页面加载时验证 session 有效性 ===== */
  useEffect(() => {
    if (!session) return
    // 尝试调用 /auth/me，如果 401 则先尝试 refresh，再失败则清除 session
    getAdminMe(session)
      .catch(async (e: any) => {
        if (e?.code === 'AUTH_EXPIRED' || e?.message?.includes('登录已过期')) {
          // request() 内部已处理过刷新，到这里说明 refresh 也失败了
          localStorage.removeItem('admin_session')
          setSession(null)
        } else {
          // 网络错误等，不强制登出
        }
      })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
            {adminProfile?.displayName || session.user.username} · {session.user.role}
          </div>
          <button className="btn btn-sm" onClick={handleLogout}>退出</button>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
        {/* 侧边栏 */}
        <aside className="admin-side">
          <div className="admin-brand" style={{ cursor: 'pointer' }} onClick={openProfileEditor} title="点击编辑管理员资料">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {(adminProfile?.avatar || null) ? (
                <img src={(adminProfile!.avatar!).startsWith('http') ? adminProfile!.avatar! : `${session.apiBase?.replace('/api', '') || ''}${adminProfile!.avatar}`} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', border: '2px solid #ede4d8' }} />
              ) : (
                <div className="admin-brand-icon">{(adminProfile?.displayName || session.user.username || 'K').charAt(0).toUpperCase()}</div>
              )}
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {adminProfile?.displayName || session.user.username}
                  <span style={{ fontSize: 9, fontWeight: 700, color: '#b8860b', background: 'linear-gradient(135deg,#fff8e1,#ffecb3)', border: '1px solid #f0d58c', borderRadius: 3, padding: '1px 5px' }}>官方</span>
                </div>
                <div style={{ fontSize: 10, color: '#7f8ba3', marginTop: 2 }}>{session.user.role} · 点击编辑资料</div>
              </div>
            </div>
          </div>

          {/* 管理员资料编辑弹窗 */}
          {profileEditing && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.35)' }} onClick={() => setProfileEditing(false)}>
              <div style={{ background: '#fff', borderRadius: 12, padding: 24, width: 380, maxWidth: '90vw', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }} onClick={e => e.stopPropagation()}>
                <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>编辑管理员资料</div>
                <div style={{ textAlign: 'center', marginBottom: 16 }}>
                  {/* 头像预览：优先显示本地预览，其次已保存的头像 */}
                  {(profileAvatarPreview || profileAvatar) ? (
                    <img
                      src={profileAvatarPreview || (profileAvatar.startsWith('http') ? profileAvatar : `${session.apiBase?.replace('/api', '') || ''}${profileAvatar}`)}
                      style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover', border: '2px solid #ede4d8', display: 'block', margin: '0 auto 8px' }}
                    />
                  ) : (
                    <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'linear-gradient(135deg,#c8842e,#e8a84e)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 28, fontWeight: 700, margin: '0 auto 8px' }}>
                      {(profileNickname || 'K').charAt(0).toUpperCase()}
                    </div>
                  )}
                  {/* 本地文件上传按鈕 */}
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp,image/avif"
                    style={{ display: 'none' }}
                    onChange={handleAvatarFileChange}
                  />
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => avatarFileInputRef.current?.click()}
                  >
                    {profileAvatarFile ? `已选择: ${profileAvatarFile.name.slice(0, 20)}` : '选择本地图片'}
                  </button>
                  {profileAvatarFile && (
                    <button type="button" className="btn btn-xs" style={{ marginLeft: 4, color: '#dc2626' }} onClick={() => { setProfileAvatarFile(null); setProfileAvatarPreview(''); if (avatarFileInputRef.current) avatarFileInputRef.current.value = '' }}>清除</button>
                  )}
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#1a1d26', display: 'block', marginBottom: 4 }}>昵称</label>
                  <input className="fi" value={profileNickname} onChange={e => setProfileNickname(e.target.value)} placeholder="输入昵称" />
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#1a1d26', display: 'block', marginBottom: 4 }}>头像 URL（可选）</label>
                  <input className="fi" value={profileAvatar} onChange={e => { setProfileAvatar(e.target.value); setProfileAvatarFile(null); setProfileAvatarPreview('') }} placeholder="或直接输入头像图片地址" />
                  <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 4 }}>上传本地图片优先，也可输入 http(s):// 开头的外链</div>
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn btn-sm" onClick={() => setProfileEditing(false)}>取消</button>
                  <button className="btn btn-p btn-sm" onClick={saveProfile} disabled={profileSaving}>{profileSaving ? '保存中...' : '保存'}</button>
                </div>
              </div>
            </div>
          )}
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
            {current === 'analytics.overview' && <AnalyticsOverview session={session} />}
            {current === 'analytics.timeseries' && <AnalyticsTimeseries session={session} />}
            {current === 'analytics.events' && <AnalyticsEvents session={session} />}
            {current === 'analytics.alerts' && <AnalyticsAlerts session={session} />}
            {current === 'ops.notice' && <OpsNotice session={session} />}
            {current === 'ops.tracking' && <OpsTracking session={session} />}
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
   仪表盘 · 概览（真实API，折叠头部 + 折线图 + 统计卡片）
   ============================================================ */
function DashboardOverview({ session, nav }: { session: AdminSession; nav: (k: string) => void }) {
  const { data, loading, error, reload } = useApi(() => getOverview(session, 7), [session])
  const extended = useApi(() => getOverviewExtended(session, 30), [session])
  const logs = useApi(() => getAuditLogs(session, { pageSize: 5 }), [session])
  const mainRef = useRef<HTMLDivElement>(null)
  const [heroCollapsed, setHeroCollapsed] = useState(false)

  // 加载管理员独立资料（AdminProfile），用于欢迎语显示
  const [adminProfile, setAdminProfile] = useState<{ displayName: string; avatar: string | null; bio: string | null } | null>(null)
  useEffect(() => {
    getAdminProfile(session)
      .then(p => setAdminProfile(p))
      .catch(() => { /* 加载失败时静默降级，使用 session.user.username */ })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.accessToken])

  // 30天用户增长折线图数据（必须在 early return 之前调用 useMemo）
  const extCards = extended.data?.cards
  const extSeries: any[] = extended.data?.series?.users || []
  const totalUsersForChart = extCards?.totalUsers ?? (data?.cards?.totalUsers ?? 0)
  const cumulativeData = useMemo(() => {
    if (extSeries.length === 0) return []
    const totalNew = extSeries.reduce((s: number, p: any) => s + (p.count || 0), 0)
    let running = totalUsersForChart - totalNew
    return extSeries.map((p: any) => {
      running += (p.count || 0)
      return { label: p.label, total: running, newCount: p.count || 0 }
    })
  }, [extSeries, totalUsersForChart])

  // 滚动折叠检测
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const handler = () => setHeroCollapsed(el.scrollTop > 100)
    el.addEventListener('scroll', handler, { passive: true })
    return () => el.removeEventListener('scroll', handler)
  }, [])

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>
  if (!data) return <Empty />

  const { cards, series, system } = data
  const dauSeries = series?.users || []
  const totalUsers = extCards?.totalUsers ?? cards?.totalUsers ?? 0

  // SVG 折线图绘制
  const chartW = 720
  const chartH = 200
  const chartPadX = 40
  const chartPadY = 20
  const drawW = chartW - chartPadX * 2
  const drawH = chartH - chartPadY * 2
  type ChartPoint = { label: string; total: number; newCount: number }
  type SvgPoint = { x: number; y: number; label: string; total: number; newCount: number }
  const maxVal = cumulativeData.length > 0 ? Math.max(...(cumulativeData as ChartPoint[]).map((d) => d.total), 1) : 1
  const minVal = cumulativeData.length > 0 ? Math.min(...(cumulativeData as ChartPoint[]).map((d) => d.total)) : 0
  const range = Math.max(maxVal - minVal, 1)
  const points: SvgPoint[] = (cumulativeData as ChartPoint[]).map((d, i) => {
    const x = chartPadX + (cumulativeData.length > 1 ? (i / (cumulativeData.length - 1)) * drawW : drawW / 2)
    const y = chartPadY + drawH - ((d.total - minVal) / range) * drawH
    return { x, y, ...d }
  })
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')
  const areaPath = linePath + (points.length > 0 ? ` L${points[points.length - 1].x},${chartH - chartPadY} L${points[0].x},${chartH - chartPadY} Z` : '')

  // 今日新增
  const todayNew = dauSeries.length > 0 ? (dauSeries[dauSeries.length - 1]?.count ?? 0) : 0
  // 内容总数（帖子+笔记+资源+工具+idea）
  const totalContent = (cards?.totalPosts ?? 0) + (cards?.totalNotes ?? 0) + (cards?.totalResources ?? 0) + (cards?.totalTools ?? 0) + (cards?.totalIdeas ?? 0)
  // 待处理数量
  const pendingCount = (cards?.pendingWithdrawals ?? 0) + (cards?.pendingVerifications ?? 0) + (cards?.pendingOrders ?? 0) + (cards?.pendingReports ?? 0)

  return (
    <div ref={mainRef} className="dashboard-scroll-container">
      {/* 折叠式 Hero 头部 */}
      <div className={`dashboard-hero ${heroCollapsed ? 'dashboard-hero-collapsed' : ''}`}>
        <div className="dashboard-hero-full">
          <div className="admin-card" style={{ background: 'linear-gradient(135deg, #faf6f1 0%, #f0e8dd 100%)', border: '1px solid #ede4d8' }}>
            <div style={{ padding: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 10, color: '#c8842e', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 6 }}>Kapibala Admin</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#1a1d26' }}>欢迎回来，{adminProfile?.displayName || session.user.username}</div>
                <div style={{ fontSize: 12, color: '#7f8ba3', marginTop: 6 }}>今日新增 {todayNew} 位用户，平台运行{system?.redis === 'up' && system?.postgres === 'up' ? '正常' : '异常'}，待处理事项 {pendingCount} 件</div>
              </div>
              <div style={{ fontSize: 32 }}>🛡️</div>
            </div>
          </div>
        </div>
        <div className="dashboard-hero-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#c8842e' }}>后台工作台</span>
            <span style={{ fontSize: 11, color: '#7f8ba3' }}>用户 {totalUsers} · 今日 +{todayNew} · 待处理 {pendingCount}</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <span className={`dashboard-status-dot ${system?.redis === 'up' && system?.postgres === 'up' ? 'dot-ok' : 'dot-err'}`} />
            <span style={{ fontSize: 11, color: '#7f8ba3' }}>{system?.redis === 'up' && system?.postgres === 'up' ? '系统正常' : '系统异常'}</span>
          </div>
        </div>
      </div>

      {/* 用户总量折线图 */}
      <div className="admin-card" style={{ marginTop: 16 }}>
        <div className="admin-card-head">
          <div><div className="admin-card-title">用户总量趋势</div><div className="admin-card-sub">近 30 天用户累计增长，随时间自动扩展</div></div>
          <button className="btn btn-xs" onClick={() => { reload(); extended.reload() }}>刷新</button>
        </div>
        <div style={{ padding: '8px 16px 16px', position: 'relative' }}>
          {cumulativeData.length > 0 ? (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: 'auto', maxHeight: 220 }}>
              <defs>
                <linearGradient id="lineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#d49862" />
                  <stop offset="100%" stopColor="#6598b9" />
                </linearGradient>
                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d49862" stopOpacity="0.15" />
                  <stop offset="100%" stopColor="#d49862" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {/* Y 轴网格线 */}
              {[0, 0.25, 0.5, 0.75, 1].map(r => {
                const y = chartPadY + drawH - r * drawH
                const val = minVal + r * range
                return (
                  <g key={r}>
                    <line x1={chartPadX} y1={y} x2={chartW - chartPadX} y2={y} stroke="#e5e7eb" strokeWidth="0.5" />
                    <text x={chartPadX - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#9ca3af">
                      {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val)}
                    </text>
                  </g>
                )
              })}
              {/* 填充区域 */}
              <path d={areaPath} fill="url(#areaGrad)" />
              {/* 折线 */}
              <path d={linePath} fill="none" stroke="url(#lineGrad)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              {/* 数据点 */}
              {points.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r="3" fill="#fff" stroke="#d49862" strokeWidth="1.5" />
                  {/* X 轴标签（每5天显示一次） */}
                  {(i === 0 || i === points.length - 1 || i % 5 === 0) && (
                    <text x={p.x} y={chartH - 4} textAnchor="middle" fontSize="9" fill="#9ca3af">{p.label}</text>
                  )}
                </g>
              ))}
            </svg>
          ) : (
            <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>加载中...</div>
          )}
          <div style={{ textAlign: 'center', fontSize: 11, color: '#7f8ba3', marginTop: 4 }}>当前用户总量：<strong style={{ color: '#1a1d26' }}>{totalUsers.toLocaleString()}</strong></div>
        </div>
      </div>

      {/* 核心统计卡片 */}
      <div className="admin-grid-4" style={{ marginTop: 16 }}>
        <div className="admin-metric dashboard-metric-enhanced">
          <div className="admin-metric-label">用户总数</div>
          <div className="admin-metric-value">{totalUsers.toLocaleString()}</div>
          <div className="admin-metric-trend">7日活跃 {cards?.activeUsers7d ?? 0}</div>
        </div>
        <div className="admin-metric dashboard-metric-enhanced">
          <div className="admin-metric-label">今日新注册</div>
          <div className="admin-metric-value">{todayNew}</div>
          <div className="admin-metric-trend">昨日 {dauSeries.length >= 2 ? (dauSeries[dauSeries.length - 2]?.count ?? 0) : 0}</div>
        </div>
        <div className="admin-metric dashboard-metric-enhanced">
          <div className="admin-metric-label">内容总数</div>
          <div className="admin-metric-value">{totalContent.toLocaleString()}</div>
          <div className="admin-metric-trend">帖子 {cards?.totalPosts ?? 0} · 笔记 {cards?.totalNotes ?? 0} · 资源 {cards?.totalResources ?? 0}</div>
        </div>
        <div className="admin-metric dashboard-metric-enhanced">
          <div className="admin-metric-label">待处理</div>
          <div className="admin-metric-value" style={{ color: pendingCount > 0 ? '#dc2626' : undefined }}>{pendingCount}</div>
          <div className="admin-metric-trend">提现 {cards?.pendingWithdrawals ?? 0} · 审核 {cards?.pendingVerifications ?? 0}</div>
        </div>
      </div>

      {/* 最新操作日志 */}
      <div className="admin-card" style={{ marginTop: 16 }}>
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
      <div className="admin-grid-3" style={{ marginTop: 16 }}>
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
   Markdown 工具栏按钮组件
   ============================================================ */
const MD_TOOLBAR: { label: string; icon: string; prefix: string; suffix: string; placeholder: string }[] = [
  { label: '标题', icon: 'H', prefix: '## ', suffix: '', placeholder: '标题文字' },
  { label: '加粗', icon: 'B', prefix: '**', suffix: '**', placeholder: '加粗文字' },
  { label: '斜体', icon: 'I', prefix: '*', suffix: '*', placeholder: '斜体文字' },
  { label: '列表', icon: '•', prefix: '- ', suffix: '', placeholder: '列表项' },
  { label: '序号', icon: '1.', prefix: '1. ', suffix: '', placeholder: '有序列表项' },
  { label: '引用', icon: '"', prefix: '> ', suffix: '', placeholder: '引用内容' },
  { label: '代码', icon: '<>', prefix: '```\n', suffix: '\n```', placeholder: '代码内容' },
  { label: '链接', icon: '🔗', prefix: '[', suffix: '](url)', placeholder: '链接文字' },
  { label: '图片', icon: '🖼', prefix: '![', suffix: '](image_url)', placeholder: '图片描述' },
]

function MdToolbar({ textareaRef, value, onChange }: { textareaRef: React.RefObject<HTMLTextAreaElement | null>; value: string; onChange: (v: string) => void }) {
  const insert = (btn: typeof MD_TOOLBAR[0]) => {
    const ta = textareaRef.current
    if (!ta) return
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const selected = value.slice(start, end) || btn.placeholder
    const before = value.slice(0, start)
    const after = value.slice(end)
    const inserted = btn.prefix + selected + btn.suffix
    const newValue = before + inserted + after
    onChange(newValue)
    requestAnimationFrame(() => {
      ta.focus()
      const cursorPos = start + btn.prefix.length + selected.length
      ta.setSelectionRange(cursorPos, cursorPos)
    })
  }
  return (
    <div className="md-toolbar">
      {MD_TOOLBAR.map(btn => (
        <button key={btn.label} type="button" className="md-toolbar-btn" title={btn.label} onClick={() => insert(btn)}>
          <span>{btn.icon}</span>
        </button>
      ))}
    </div>
  )
}

/* ============================================================
   运营管理 · 公告管理（真实API，公告 = type=announcement 的帖子）
   ============================================================ */
function OpsNotice({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getAnnouncements(session, { pageSize: 50 }), [session])
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [submitting, setSubmitting] = useState(false)
  const [previewMode, setPreviewMode] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [editPreview, setEditPreview] = useState(false)
  const [scheduleTime, setScheduleTime] = useState('')
  const [showSchedule, setShowSchedule] = useState(false)
  const [filter, setFilter] = useState<'all' | 'published' | 'draft' | 'hidden'>('all')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const editTextareaRef = useRef<HTMLTextAreaElement>(null)

  // 定时发布调度器
  const scheduledRef = useRef<Map<string, { scheduledAt: number; title: string }>>(new Map())
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now()
      scheduledRef.current.forEach((info, postId) => {
        if (now >= info.scheduledAt) {
          scheduledRef.current.delete(postId)
          publishScheduledAnnouncement(session, postId)
            .then(() => {
              showToast(`定时公告「${info.title}」已自动发布`)
              reload()
            })
            .catch(e => showToast(`定时发布失败: ${e.message}`))
        }
      })
    }, 10000)
    return () => clearInterval(timer)
  }, [session])

  const handleCreate = async () => {
    if (!title.trim()) { showToast('请输入公告标题'); return }
    if (!content.trim()) { showToast('请输入公告内容'); return }
    setSubmitting(true)
    try {
      const result = await createAnnouncement(session, { title: title.trim(), content: content.trim(), visibility })
      const postId = result?.item?.id
      // 公开发布时自动推送全站通知
      if (visibility !== 'private' && postId) {
        try {
          await pushAnnouncementNotification(session, { postId, title: title.trim(), summary: content.trim().slice(0, 200), contentMarkdown: content.trim() })
        } catch { /* 通知推送失败不阻断发布 */ }
      }
      showToast(visibility === 'private' ? '草稿已保存' : '公告发布成功，已推送全站通知')
      setTitle(''); setContent(''); setVisibility('public'); setPreviewMode(false)
      reload()
    } catch (e: any) {
      showToast(e.message || '发布失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleScheduleCreate = async () => {
    if (!title.trim()) { showToast('请输入公告标题'); return }
    if (!content.trim()) { showToast('请输入公告内容'); return }
    if (!scheduleTime) { showToast('请选择定时发布时间'); return }
    const scheduledAt = new Date(scheduleTime).getTime()
    if (scheduledAt <= Date.now()) { showToast('定时时间必须在当前时间之后'); return }
    setSubmitting(true)
    try {
      const result = await scheduleAnnouncement(session, { title: title.trim(), content: content.trim(), scheduledAt: scheduleTime })
      const postId = (result as any)?.item?.id || (result as any)?.id
      if (postId) {
        scheduledRef.current.set(postId, { scheduledAt, title: title.trim() })
      }
      showToast(`公告已定时，将于 ${scheduleTime} 自动发布`)
      setTitle(''); setContent(''); setScheduleTime(''); setShowSchedule(false); setPreviewMode(false)
      reload()
    } catch (e: any) {
      showToast(e.message || '定时失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdate = async (id: string) => {
    if (!editTitle.trim()) { showToast('标题不能为空'); return }
    try {
      await updateAnnouncement(session, id, { title: editTitle.trim(), content: editContent.trim() || undefined })
      showToast('公告已更新')
      setEditingId(''); setEditPreview(false)
      reload()
    } catch (e: any) {
      showToast(e.message || '更新失败')
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('确定要删除这条公告吗？此操作不可撤销。')) return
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
      await unpublishAnnouncement(session, id)
      showToast('公告已下架')
      reload()
    } catch (e: any) {
      showToast(e.message || '下架失败')
    }
  }

  const handleRestore = async (id: string, p: any) => {
    try {
      const result = await publishAnnouncement(session, id)
      const postId = result?.item?.id || id
      const postTitle = p?.title || result?.item?.title || ''
      const postContent = p?.contentMarkdown || p?.excerpt || ''
      // 发布时推送全站通知
      try {
        await pushAnnouncementNotification(session, { postId, title: postTitle, summary: postContent.slice(0, 200), contentMarkdown: postContent })
      } catch { /* 通知推送失败不阻断 */ }
      showToast('公告已发布，已推送全站通知')
      reload()
    } catch (e: any) {
      showToast(e.message || '发布失败')
    }
  }

  const handleSaveDraft = async () => {
    if (!title.trim()) { showToast('请输入公告标题'); return }
    setSubmitting(true)
    try {
      await createAnnouncement(session, { title: title.trim(), content: content.trim() || '（草稿）', visibility: 'private' })
      showToast('草稿已保存')
      setTitle(''); setContent(''); setPreviewMode(false)
      reload()
    } catch (e: any) {
      showToast(e.message || '保存失败')
    } finally {
      setSubmitting(false)
    }
  }

  const startEdit = (p: any) => {
    setEditingId(p.id)
    setEditTitle(p.title || '')
    setEditContent(p.contentMarkdown || p.excerpt || '')
    setEditPreview(false)
  }

  // 状态映射
  const getStatusLabel = (p: any) => {
    if (p.visibility === 'private' || p.status === 'draft') return '草稿'
    if (p.status === 'hidden' || p.status === 'taken_down') return '已下架'
    if (p.status === 'published' || p.status === 'active') return '已发布'
    return p.status || 'unknown'
  }

  const isDraft = (p: any) => p.visibility === 'private' || p.status === 'draft'
  const isPublished = (p: any) => (p.status === 'published' || p.status === 'active') && p.visibility !== 'private'
  const isHidden = (p: any) => p.status === 'hidden' || p.status === 'taken_down'

  // 过滤
  const filteredItems = useMemo(() => {
    const items = data?.items || []
    if (filter === 'all') return items
    return items.filter((p: any) => {
      if (filter === 'published') return isPublished(p)
      if (filter === 'draft') return isDraft(p)
      if (filter === 'hidden') return isHidden(p)
      return true
    })
  }, [data, filter])

  // 定时待发数量
  const scheduledCount = scheduledRef.current.size

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 新建公告 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <div className="admin-card-title">新建公告</div>
            <div className="admin-card-sub">支持 Markdown 格式（包含图片、代码、公式等），可保存草稿、立即发布或定时发布</div>
          </div>
        </div>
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

          {/* Markdown 编辑器（无工具栏） */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="fl" style={{ margin: 0 }}>公告内容（支持 Markdown）</label>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className={`btn btn-xs ${!previewMode ? 'btn-p' : ''}`} onClick={() => setPreviewMode(false)}>编辑</button>
                <button type="button" className={`btn btn-xs ${previewMode ? 'btn-p' : ''}`} onClick={() => setPreviewMode(true)}>预览</button>
              </div>
            </div>
            {!previewMode ? (
              <textarea
                ref={textareaRef}
                className="fi"
                rows={8}
                value={content}
                onChange={e => setContent(e.target.value)}
                placeholder="请输入公告正文，支持 Markdown 格式…"
                style={{ resize: 'vertical', fontFamily: 'var(--font-mono)', fontSize: 12 }}
              />
            ) : (
              <div className="md-preview-wrap">
                {content.trim() ? (
                  <div className="lp-host" dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
                ) : (
                  <div style={{ padding: 20, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>暂无内容，请先在编辑模式下输入 Markdown</div>
                )}
              </div>
            )}
          </div>

          {/* 定时发布 */}
          {showSchedule && (
            <div style={{ padding: 12, background: '#faf6f1', borderRadius: 12, border: '1px solid #ede4d8' }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#8b5e1a', marginBottom: 8 }}>定时发布</div>
              <div className="admin-grid-2">
                <div>
                  <label className="fl">发布时间</label>
                  <input type="datetime-local" className="fi" value={scheduleTime} onChange={e => setScheduleTime(e.target.value)} />
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                  <button className="btn btn-p" disabled={submitting} onClick={handleScheduleCreate}>{submitting ? '设置中...' : '确认定时'}</button>
                  <button className="btn btn-xs" onClick={() => setShowSchedule(false)}>取消</button>
                </div>
              </div>
              <div className="admin-help-note">公告将以草稿形式保存，到达指定时间后自动发布为公开状态。定时器每 10 秒检查一次。</div>
            </div>
          )}

          {/* 操作按钮 */}
          <div className="admin-inline-actions">
            <button className="btn btn-p" disabled={submitting} onClick={handleCreate}>
              {submitting ? '发布中...' : visibility === 'private' ? '保存草稿' : '发布公告'}
            </button>
            {visibility !== 'private' && (
              <button className="btn btn-xs" disabled={submitting} onClick={handleSaveDraft}>保存草稿</button>
            )}
            <button className="btn btn-xs" onClick={() => setShowSchedule(!showSchedule)}>
              {showSchedule ? '取消定时' : '定时发布'}
            </button>
          </div>
        </div>
      </div>

      {/* 公告列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="admin-card-title">公告列表</div>
            <div className="admin-card-sub">共 {data?.total ?? 0} 条公告{scheduledCount > 0 ? ` · ${scheduledCount} 条待定时发布` : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['all', 'published', 'draft', 'hidden'] as const).map(f => (
              <button key={f} className={`btn btn-xs ${filter === f ? 'btn-p' : ''}`} onClick={() => setFilter(f)}>
                {{ all: '全部', published: '已发布', draft: '草稿', hidden: '已下架' }[f]}
              </button>
            ))}
            <button className="btn btn-xs" onClick={reload}>刷新</button>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>标题</th><th>发布者</th><th>状态</th><th>浏览</th><th>点赞</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {filteredItems.map((p: any) => (
                <tr key={p.id}>
                  <td style={{ maxWidth: 360 }}>
                    {editingId === p.id ? (
                      <div style={{ display: 'grid', gap: 8 }}>
                        <input className="fi" value={editTitle} onChange={e => setEditTitle(e.target.value)} />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, color: '#7f8ba3' }}>编辑内容</span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button type="button" className={`btn btn-xs ${!editPreview ? 'btn-p' : ''}`} onClick={() => setEditPreview(false)}>编辑</button>
                            <button type="button" className={`btn btn-xs ${editPreview ? 'btn-p' : ''}`} onClick={() => setEditPreview(true)}>预览</button>
                          </div>
                        </div>
                        {!editPreview ? (
                          <textarea
                            ref={editTextareaRef}
                            className="fi"
                            rows={5}
                            value={editContent}
                            onChange={e => setEditContent(e.target.value)}
                            style={{ resize: 'vertical', fontFamily: 'var(--font-mono)', fontSize: 12 }}
                          />
                        ) : (
                          <div className="md-preview-wrap" style={{ minHeight: 80 }}>
                            {editContent.trim() ? (
                              <div className="lp-host" dangerouslySetInnerHTML={{ __html: renderMarkdown(editContent) }} />
                            ) : (
                              <div style={{ padding: 16, textAlign: 'center', color: '#9ca3af', fontSize: 12 }}>暂无内容</div>
                            )}
                          </div>
                        )}
                        <div className="admin-inline-actions">
                          <button className="btn btn-xs btn-p" onClick={() => handleUpdate(p.id)}>保存</button>
                          <button className="btn btn-xs" onClick={() => { setEditingId(''); setEditPreview(false) }}>取消</button>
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
                  <td><Tag text={getStatusLabel(p)} /></td>
                  <td>{p.views ?? 0}</td>
                  <td>{p.likes ?? 0}</td>
                  <td>{formatTime(p.createdAt)}</td>
                  <td>
                    {editingId !== p.id && (
                      <div className="admin-inline-actions">
                        <button className="btn btn-xs" onClick={() => startEdit(p)}>编辑</button>
                        {isDraft(p) && (
                          <button className="btn btn-xs btn-p" onClick={() => handleRestore(p.id, p)}>发布</button>
                        )}
                        {isPublished(p) && (
                          <button className="btn btn-xs" onClick={() => handleTakedown(p.id)}>下架</button>
                        )}
                        {isHidden(p) && (
                          <button className="btn btn-xs btn-p" onClick={() => handleRestore(p.id, p)}>重新发布</button>
                        )}
                        <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => handleDelete(p.id)}>删除</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {filteredItems.length === 0 && <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无公告</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   运营管理 · 社区埋点（事件采集、行为追踪与规则配置）
   ============================================================ */
const TRACK_CATEGORY_LABELS: Record<string, string> = {
  content: '内容创作',
  community: '社区互动',
  resource: '资源行为',
  social: '社交关系',
  search: '搜索行为',
  ai: 'AI 使用',
  user: '用户生命周期',
  moderation: '举报/风控',
  other: '其他',
}

const TRACK_CATEGORY_COLORS: Record<string, string> = {
  content: '#3b82f6',
  community: '#22c55e',
  resource: '#f59e0b',
  social: '#8b5cf6',
  search: '#06b6d4',
  ai: '#ec4899',
  user: '#10b981',
  moderation: '#ef4444',
  other: '#9ca3af',
}

function OpsTracking({ session }: { session: AdminSession }) {
  const [tab, setTab] = useState<'overview' | 'events' | 'rules' | 'stream'>('overview')
  const [eventFilter, setEventFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [streamPaused, setStreamPaused] = useState(false)
  const [seedLoading, setSeedLoading] = useState(false)

  const overview = useApi(() => getTrackOverview(session), [session])
  const events = useApi(() => getTrackEvents(session, {
    eventName: eventFilter || undefined,
    category: categoryFilter !== 'all' ? categoryFilter : undefined,
    pageSize: 30,
  }), [session, eventFilter, categoryFilter])
  const rules = useApi(() => getTrackRules(session), [session])
  const stream = useApi(() => getTrackRealtimeStream(session, 50), [session])

  // 定时刷新实时流
  useEffect(() => {
    if (tab !== 'stream' || streamPaused) return
    const t = setInterval(() => stream.reload(), 5000)
    return () => clearInterval(t)
  }, [tab, streamPaused, stream.reload])

  async function handleSeedRules() {
    setSeedLoading(true)
    try {
      await fetch(`${session.apiBase}/admin/track/seed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
      })
      showToast('默认规则已初始化')
      rules.reload()
    } catch (e: any) {
      showToast('初始化失败：' + e.message)
    } finally {
      setSeedLoading(false)
    }
  }

  async function handleRuleToggle(rule: any) {
    try {
      await updateTrackRule(session, rule.id, { enabled: !rule.enabled })
      showToast(rule.enabled ? '已禁用该事件采集' : '已启用该事件采集')
      rules.reload()
    } catch (e: any) {
      showToast('操作失败：' + e.message)
    }
  }

  async function handleSampleRateChange(rule: any, rate: number) {
    try {
      await updateTrackRule(session, rule.id, { sampleRate: rate })
      showToast(`采样率已更新为 ${Math.round(rate * 100)}%`)
      rules.reload()
    } catch (e: any) {
      showToast('操作失败：' + e.message)
    }
  }

  const ov = overview.data as any
  const maxCategoryCount = ov?.categories ? Math.max(...ov.categories.map((c: any) => c.count), 1) : 1
  const maxHourCount = ov?.recentHours ? Math.max(...ov.recentHours.map((h: any) => h.count), 1) : 1

  // 从 cards 数组中提取关键指标（兼容旧字段访问方式）
  const totalToday = ov?.totalToday ?? (ov?.cards?.find((c: any) => c.key === 'total_today')?.value ?? 0)
  const activeUsersToday = ov?.activeUsersToday ?? (ov?.cards?.find((c: any) => c.key === 'active_users')?.value ?? 0)
  const topEvent = ov?.topEvent ?? (ov?.topEvents?.[0]?.eventName ?? '-')
  const anomalyCount = ov?.anomalyCount ?? (ov?.cards?.find((c: any) => c.key === 'moderation_today')?.value ?? 0)

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Tab 切换 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[{ key: 'overview', label: '事件总览' }, { key: 'events', label: '事件明细' }, { key: 'rules', label: '采集规则' }, { key: 'stream', label: '实时流' }].map(t => (
          <button key={t.key} className={`btn btn-sm ${tab === t.key ? 'btn-p' : ''}`} onClick={() => setTab(t.key as any)}>{t.label}</button>
        ))}
        <button className="btn btn-xs" style={{ marginLeft: 'auto' }} onClick={() => { overview.reload(); events.reload(); rules.reload(); stream.reload() }}>刷新</button>
      </div>

      {/* ===== 事件总览 ===== */}
      {tab === 'overview' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {overview.loading ? <Loading /> : overview.error ? (
            <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{overview.error} <button className="btn btn-xs" onClick={overview.reload}>重试</button></div>
          ) : (
            <>
              {/* 核心指标卡片 */}
              <div className="admin-grid-4">
                <div className="admin-metric dashboard-metric-enhanced">
                  <div className="admin-metric-label">今日事件总数</div>
                  <div className="admin-metric-value">{totalToday.toLocaleString()}</div>
                  <div className="admin-metric-trend">所有类型事件之和</div>
                </div>
                <div className="admin-metric dashboard-metric-enhanced">
                  <div className="admin-metric-label">今日活跃用户</div>
                  <div className="admin-metric-value">{activeUsersToday.toLocaleString()}</div>
                  <div className="admin-metric-trend">产生至少一次行为</div>
                </div>
                <div className="admin-metric dashboard-metric-enhanced">
                  <div className="admin-metric-label">最高频事件</div>
                  <div className="admin-metric-value" style={{ fontSize: 13, wordBreak: 'break-all' }}>{topEvent}</div>
                  <div className="admin-metric-trend">今日最多触发</div>
                </div>
                <div className="admin-metric dashboard-metric-enhanced">
                  <div className="admin-metric-label">风控事件</div>
                  <div className="admin-metric-value" style={{ color: anomalyCount > 0 ? '#dc2626' : undefined }}>{anomalyCount}</div>
                  <div className="admin-metric-trend">近 24h moderation 类</div>
                </div>
              </div>

              {/* 分类柱状图 */}
              <div className="admin-card">
                <div className="admin-card-head">
                  <div><div className="admin-card-title">今日事件分类分布</div><div className="admin-card-sub">各行为分类的事件数量</div></div>
                </div>
                <div style={{ padding: '8px 16px 16px', display: 'flex', alignItems: 'flex-end', gap: 8, minHeight: 120 }}>
                  {(ov?.categories || []).length > 0 ? (ov?.categories || []).map((cat: any) => (
                    <div key={cat.name} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <div style={{ fontSize: 10, color: '#374151', fontWeight: 600 }}>{cat.count}</div>
                      <div style={{
                        width: '100%',
                        maxWidth: 48,
                        background: TRACK_CATEGORY_COLORS[cat.name] || '#9ca3af',
                        borderRadius: '4px 4px 0 0',
                        height: `${Math.max((cat.count / maxCategoryCount) * 100, 4)}px`,
                        opacity: 0.85,
                        transition: 'height 0.3s',
                      }} />
                      <div style={{ fontSize: 9, color: '#7f8ba3', textAlign: 'center', lineHeight: 1.3 }}>{TRACK_CATEGORY_LABELS[cat.name] || cat.name}</div>
                      {cat.trend !== 0 && (
                        <div style={{ fontSize: 9, color: cat.trend > 0 ? '#16a34a' : '#dc2626' }}>{cat.trend > 0 ? `+${cat.trend}%` : `${cat.trend}%`}</div>
                      )}
                    </div>
                  )) : <Empty text="暂无今日数据" />}
                </div>
              </div>

              {/* 近 24 小时折线图 */}
              <div className="admin-card">
                <div className="admin-card-head">
                  <div><div className="admin-card-title">近 24 小时事件趋势</div><div className="admin-card-sub">每小时事件总量</div></div>
                </div>
                <div style={{ padding: '8px 16px 16px', display: 'flex', alignItems: 'flex-end', gap: 2, minHeight: 80 }}>
                  {(ov?.recentHours || []).map((h: any, i: number) => (
                    <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                      <div style={{
                        width: '100%',
                        background: 'linear-gradient(180deg, #d49862, #6598b9)',
                        borderRadius: '2px 2px 0 0',
                        height: `${Math.max((h.count / maxHourCount) * 80, h.count > 0 ? 4 : 2)}px`,
                        opacity: 0.8,
                      }} />
                      {(i === 0 || i === 11 || i === 23) && (
                        <div style={{ fontSize: 8, color: '#9ca3af' }}>{h.hour}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===== 事件明细 ===== */}
      {tab === 'events' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {/* 筛选栏 */}
          <div className="admin-card" style={{ padding: '12px 16px' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="fi"
                style={{ width: 200, height: 32, fontSize: 12 }}
                placeholder="搜索事件名..."
                value={eventFilter}
                onChange={e => setEventFilter(e.target.value)}
              />
              <select
                className="fi"
                style={{ width: 140, height: 32, fontSize: 12 }}
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
              >
                <option value="all">全部分类</option>
                {Object.entries(TRACK_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <button className="btn btn-xs" onClick={events.reload}>查询</button>
              <span style={{ fontSize: 11, color: '#7f8ba3', marginLeft: 'auto' }}>共 {events.data?.total ?? 0} 条</span>
            </div>
          </div>

          {events.loading ? <Loading /> : events.error ? (
            <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{events.error}</div>
          ) : (
            <div className="admin-card admin-table-card">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>时间</th><th>事件名</th><th>分类</th><th>用户</th><th>属性摘要</th></tr></thead>
                  <tbody>
                    {(events.data?.items || []).map((ev: any) => (
                      <tr key={ev.id}>
                        <td style={{ fontSize: 11, color: '#7f8ba3', whiteSpace: 'nowrap' }}>{formatTime(ev.createdAt)}</td>
                        <td>
                          <span style={{
                            display: 'inline-block',
                            padding: '2px 6px',
                            borderRadius: 4,
                            background: `${TRACK_CATEGORY_COLORS[ev.category] || '#9ca3af'}18`,
                            color: TRACK_CATEGORY_COLORS[ev.category] || '#374151',
                            fontSize: 11,
                            fontWeight: 600,
                          }}>{ev.eventName}</span>
                        </td>
                        <td><span className="tag t-bl" style={{ fontSize: 10 }}>{TRACK_CATEGORY_LABELS[ev.category] || ev.category}</span></td>
                        <td style={{ fontSize: 11 }}>{ev.user?.nickname || ev.user?.username || (ev.userId ? ev.userId.slice(0, 8) + '...' : '匿名')}</td>
                        <td style={{ fontSize: 10, color: '#7f8ba3', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ev.properties ? Object.entries(ev.properties as Record<string, unknown>).slice(0, 3).map(([k, v]) => `${k}=${String(v).slice(0, 20)}`).join(' · ') : '-'}
                        </td>
                      </tr>
                    ))}
                    {(!events.data?.items || events.data.items.length === 0) && <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无事件数据</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== 采集规则 ===== */}
      {tab === 'rules' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 12, color: '#7f8ba3' }}>共 {rules.data?.items?.length ?? 0} 条规则 · 控制哪些事件需要采集及采样率</div>
            <button className="btn btn-xs btn-p" onClick={handleSeedRules} disabled={seedLoading}>
              {seedLoading ? '初始化中...' : '同步默认规则'}
            </button>
          </div>

          {rules.loading ? <Loading /> : rules.error ? (
            <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{rules.error}</div>
          ) : (
            <div className="admin-card admin-table-card">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>事件名</th><th>分类</th><th>说明</th><th>采样率</th><th>保留天数</th><th>状态</th><th>操作</th></tr></thead>
                  <tbody>
                    {(rules.data?.items || []).map((rule: any) => (
                      <tr key={rule.id} style={{ opacity: rule.enabled ? 1 : 0.5 }}>
                        <td style={{ fontSize: 11, fontWeight: 600, color: '#374151' }}>{rule.eventName}</td>
                        <td><span className="tag t-bl" style={{ fontSize: 10 }}>{TRACK_CATEGORY_LABELS[rule.category] || rule.category}</span></td>
                        <td style={{ fontSize: 11, color: '#6b7280', maxWidth: 180 }}>{rule.description || '-'}</td>
                        <td style={{ fontSize: 12 }}>
                          <select
                            className="fi"
                            style={{ width: 80, height: 26, fontSize: 11, padding: '2px 4px' }}
                            value={rule.sampleRate}
                            onChange={e => handleSampleRateChange(rule, parseFloat(e.target.value))}
                          >
                            <option value="1">100%</option>
                            <option value="0.5">50%</option>
                            <option value="0.3">30%</option>
                            <option value="0.1">10%</option>
                            <option value="0.01">1%</option>
                          </select>
                        </td>
                        <td style={{ fontSize: 11 }}>{rule.retentionDays}天</td>
                        <td><Tag text={rule.enabled ? '启用' : '禁用'} /></td>
                        <td>
                          <button
                            className={`btn btn-xs ${rule.enabled ? '' : 'btn-p'}`}
                            style={rule.enabled ? { background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' } : {}}
                            onClick={() => handleRuleToggle(rule)}
                          >
                            {rule.enabled ? '禁用' : '启用'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {(!rules.data?.items || rules.data.items.length === 0) && (
                      <tr><td colSpan={7} style={{ textAlign: 'center', color: '#9ca3af' }}>
                        暂无规则 · <button className="btn btn-xs btn-p" onClick={handleSeedRules}>点击初始化默认规则</button>
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== 实时事件流 ===== */}
      {tab === 'stream' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 12, color: '#7f8ba3' }}>最近 50 条事件 · 每 5 秒自动刷新</div>
            <button
              className={`btn btn-xs ${streamPaused ? 'btn-p' : ''}`}
              onClick={() => setStreamPaused(p => !p)}
            >
              {streamPaused ? '▶ 恢复刷新' : '⏸ 暂停刷新'}
            </button>
            <button className="btn btn-xs" onClick={stream.reload} style={{ marginLeft: 'auto' }}>手动刷新</button>
          </div>

          {stream.loading && !stream.data ? <Loading /> : (
            <div className="admin-card" style={{ padding: 0 }}>
              <div style={{ maxHeight: 480, overflow: 'auto' }}>
                {(stream.data?.items || []).map((ev: any, idx: number) => (
                  <div
                    key={ev.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      padding: '8px 16px',
                      borderBottom: '1px solid #f3f4f6',
                      alignItems: 'flex-start',
                      background: idx === 0 ? '#fffbf5' : 'transparent',
                      transition: 'background 0.5s',
                    }}
                  >
                    <div style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: TRACK_CATEGORY_COLORS[ev.category] || '#9ca3af',
                      marginTop: 5,
                      flexShrink: 0,
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: TRACK_CATEGORY_COLORS[ev.category] || '#374151' }}>{ev.eventName}</span>
                        <span style={{ fontSize: 10, color: '#9ca3af' }}>{formatTime(ev.createdAt)}</span>
                        {ev.user && <span style={{ fontSize: 10, color: '#6b7280' }}>{ev.user.nickname || ev.user.username}</span>}
                      </div>
                      {ev.properties && Object.keys(ev.properties).length > 0 && (
                        <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>
                          {Object.entries(ev.properties as Record<string, unknown>).slice(0, 4).map(([k, v]) => `${k}: ${String(v).slice(0, 30)}`).join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {(!stream.data?.items || stream.data.items.length === 0) && <Empty text="暂无事件数据，等待采集..." />}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ============================================================
   运营管理 · 用户反馈（社区共建 — 左右双栏布局）
   ============================================================ */

// 反馈分类标签
const FEEDBACK_CATEGORY_LABEL: Record<string, string> = {
  feature: '💡 功能建议',
  bug:     '🐛 Bug 反馈',
  ux:      '✨ 体验优化',
  other:   '📝 其他',
}

// 反馈状态标签
const FEEDBACK_STATUS_CFG: Record<string, { label: string; color: string; bg: string }> = {
  pending:   { label: '待处理', color: '#92400e', bg: '#fef3c7' },
  in_review: { label: '处理中', color: '#1e40af', bg: '#dbeafe' },
  replied:   { label: '已回复', color: '#065f46', bg: '#d1fae5' },
  closed:    { label: '已关闭', color: '#6b7280', bg: '#f3f4f6' },
}

function FeedbackStatusBadge({ status }: { status: string }) {
  const cfg = FEEDBACK_STATUS_CFG[status] || { label: status, color: '#6b7280', bg: '#f3f4f6' }
  return (
    <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 999, color: cfg.color, background: cfg.bg, whiteSpace: 'nowrap' }}>
      {cfg.label}
    </span>
  )
}

function OpsFeedback({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replyType, setReplyType] = useState<'notification' | 'dm'>('notification')
  const [replyMsg, setReplyMsg] = useState('')
  const [adminNote, setAdminNote] = useState('')
  const [nextStatus, setNextStatus] = useState<string>('replied')
  const [replying, setReplying] = useState(false)

  const { data, loading, error, reload } = useApi(
    () => getFeedbacks(session, { pageSize: 50, status: statusFilter, category: categoryFilter }),
    [session, statusFilter, categoryFilter]
  )

  const items: any[] = data?.items || []
  // 待处理置顶
  const sorted = [...items].sort((a, b) => {
    const order = ['pending', 'in_review', 'replied', 'closed']
    return (order.indexOf(a.status) - order.indexOf(b.status)) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })
  const selected = sorted.find(i => i.id === selectedId) || sorted[0] || null

  // 切换选中时重置回复框
  function selectItem(id: string) {
    setSelectedId(id)
    setReplyMsg('')
    setAdminNote('')
    setNextStatus('replied')
  }

  async function handleReply() {
    if (!selected || !replyMsg.trim()) return
    setReplying(true)
    try {
      await replyFeedback(session, selected.id, {
        replyType,
        message: replyMsg.trim(),
        status: nextStatus as any,
        adminNote: adminNote.trim() || undefined,
      })
      showToast(`已通过${replyType === 'notification' ? '通知' : '私信'}回复用户`)
      setReplyMsg('')
      reload()
    } catch (e: any) {
      showToast(e.message || '回复失败')
    } finally {
      setReplying(false)
    }
  }

  async function handleStatusChange(id: string, status: string) {
    try {
      await updateFeedbackStatus(session, id, status as any)
      showToast('状态已更新')
      reload()
    } catch (e: any) {
      showToast(e.message || '更新失败')
    }
  }

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 顶部过滤栏 */}
      <div className="admin-card" style={{ padding: '10px 16px' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--tx)' }}>用户反馈</span>
          <span style={{ fontSize: 11, color: 'var(--tx3)', marginRight: 8 }}>共 {data?.total ?? 0} 条</span>
          {/* 状态过滤 */}
          {(['all', 'pending', 'in_review', 'replied', 'closed'] as const).map(s => (
            <button key={s}
              className={`btn btn-xs${statusFilter === s ? ' btn-p' : ''}`}
              style={{ borderRadius: 999 }}
              onClick={() => setStatusFilter(s)}>
              {s === 'all' ? '全部' : (FEEDBACK_STATUS_CFG[s]?.label || s)}
            </button>
          ))}
          <span style={{ color: 'var(--bd)', margin: '0 4px' }}>|</span>
          {/* 分类过滤 */}
          {(['all', 'feature', 'bug', 'ux', 'other'] as const).map(c => (
            <button key={c}
              className={`btn btn-xs${categoryFilter === c ? ' btn-p' : ''}`}
              style={{ borderRadius: 999 }}
              onClick={() => setCategoryFilter(c)}>
              {c === 'all' ? '全部分类' : (FEEDBACK_CATEGORY_LABEL[c] || c)}
            </button>
          ))}
          <button className="btn btn-xs" style={{ marginLeft: 'auto' }} onClick={reload}>刷新</button>
        </div>
      </div>

      {/* 左右双栏 */}
      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 12, minHeight: 520 }}>
        {/* 左侧：反馈列表 */}
        <div className="admin-card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '10px 14px', borderBottom: '.5px solid var(--bd)', fontSize: 11, fontWeight: 600, color: 'var(--tx2)' }}>
            待处理优先 · 点击查看详情
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '6px 0' }}>
            {sorted.length === 0 && <div style={{ padding: '24px 16px', textAlign: 'center', fontSize: 12, color: 'var(--tx3)' }}>暂无反馈</div>}
            {sorted.map(fb => (
              <div key={fb.id}
                onClick={() => selectItem(fb.id)}
                style={{
                  padding: '10px 14px',
                  cursor: 'pointer',
                  borderLeft: `3px solid ${(selected?.id === fb.id) ? 'var(--amber)' : 'transparent'}`,
                  background: selected?.id === fb.id ? 'rgba(var(--amber-rgb,245,158,11),0.07)' : 'transparent',
                  borderBottom: '.5px solid var(--bd)',
                  transition: 'background .15s',
                }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 10, color: 'var(--tx3)' }}>{FEEDBACK_CATEGORY_LABEL[fb.category] || fb.category}</span>
                  <FeedbackStatusBadge status={fb.status} />
                </div>
                <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--tx)', lineHeight: 1.4, marginBottom: 4,
                  overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as any }}>
                  {fb.content}
                </div>
                <div style={{ fontSize: 10, color: 'var(--tx3)' }}>
                  {fb.author ? `@${fb.author.username}` : '匿名'} · {formatTime(fb.createdAt)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 右侧：详情 + 回复 */}
        {selected ? (
          <div className="admin-card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {/* 详情头部 */}
            <div style={{ padding: '12px 18px', borderBottom: '.5px solid var(--bd)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: 11, color: 'var(--tx3)', marginRight: 8 }}>{FEEDBACK_CATEGORY_LABEL[selected.category] || selected.category}</span>
                <FeedbackStatusBadge status={selected.status} />
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['pending', 'in_review', 'replied', 'closed'] as const).map(s => (
                  <button key={s}
                    className={`btn btn-xs${selected.status === s ? ' btn-p' : ''}`}
                    onClick={() => handleStatusChange(selected.id, s)}>
                    {FEEDBACK_STATUS_CFG[s]?.label || s}
                  </button>
                ))}
              </div>
            </div>

            {/* 内容详情（可滚动） */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* 用户信息 */}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {selected.author?.avatar
                  ? <img src={selected.author.avatar} style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }} />
                  : <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--amber)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: '#fff' }}>
                      {(selected.author?.nickname || selected.author?.username || '匿?')[0].toUpperCase()}
                    </div>
                }
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--tx)' }}>
                    {selected.author?.nickname || selected.author?.username || '匿名用户'}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--tx3)' }}>
                    {selected.author ? `@${selected.author.username}` : '未登录提交'} · {formatTime(selected.createdAt)}
                  </div>
                </div>
              </div>

              {/* 反馈正文 */}
              <div style={{ background: 'var(--bg2)', borderRadius: 8, padding: '12px 14px', fontSize: 13, color: 'var(--tx)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                {selected.content}
              </div>

              {/* 管理员备注（如有） */}
              {selected.adminNote && (
                <div style={{ background: 'rgba(37,99,235,0.06)', borderLeft: '3px solid #3b82f6', borderRadius: '0 6px 6px 0', padding: '8px 12px', fontSize: 12, color: '#1e40af' }}>
                  <span style={{ fontWeight: 600 }}>内部备注：</span>{selected.adminNote}
                </div>
              )}

              {/* 分割线 */}
              <div style={{ borderTop: '.5px solid var(--bd)', paddingTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--tx2)', marginBottom: 10 }}>回复用户</div>

                {/* 回复方式切换 */}
                <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                  {(['notification', 'dm'] as const).map(t => (
                    <button key={t}
                      className={`btn btn-xs${replyType === t ? ' btn-p' : ''}`}
                      style={{ borderRadius: 999 }}
                      onClick={() => setReplyType(t)}>
                      {t === 'notification' ? '🔔 站内通知' : '💬 私信'}
                    </button>
                  ))}
                  {!selected.author && (
                    <span style={{ fontSize: 10, color: '#dc2626', marginLeft: 6, alignSelf: 'center' }}>匿名用户无法接收回复</span>
                  )}
                </div>

                {/* 回复内容 */}
                <textarea
                  value={replyMsg}
                  onChange={e => setReplyMsg(e.target.value)}
                  placeholder={`输入回复内容，将以${replyType === 'notification' ? '站内通知' : '私信'}方式发送给用户...`}
                  disabled={replying || !selected.author}
                  style={{ width: '100%', minHeight: 80, padding: '8px 10px', fontSize: 12, borderRadius: 6,
                    border: '.5px solid var(--bd)', background: 'var(--bg)', color: 'var(--tx)',
                    resize: 'vertical', boxSizing: 'border-box', outline: 'none' }}
                />

                {/* 内部备注 */}
                <input
                  value={adminNote}
                  onChange={e => setAdminNote(e.target.value)}
                  placeholder="内部备注（仅管理员可见，可选）"
                  disabled={replying}
                  style={{ width: '100%', marginTop: 6, padding: '6px 10px', fontSize: 11, borderRadius: 6,
                    border: '.5px solid var(--bd)', background: 'var(--bg)', color: 'var(--tx)',
                    boxSizing: 'border-box', outline: 'none' }}
                />

                {/* 回复后状态 */}
                <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--tx3)' }}>回复后状态：</span>
                  {(['replied', 'closed', 'in_review'] as const).map(s => (
                    <button key={s}
                      className={`btn btn-xs${nextStatus === s ? ' btn-p' : ''}`}
                      onClick={() => setNextStatus(s)}>
                      {FEEDBACK_STATUS_CFG[s]?.label || s}
                    </button>
                  ))}
                  <button
                    className="btn btn-xs btn-p"
                    style={{ marginLeft: 'auto', opacity: (!replyMsg.trim() || !selected.author || replying) ? 0.5 : 1 }}
                    disabled={!replyMsg.trim() || !selected.author || replying}
                    onClick={handleReply}>
                    {replying ? '发送中...' : '发送回复'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="admin-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--tx3)', fontSize: 13 }}>
            ← 点击左侧反馈查看详情
          </div>
        )}
      </div>
    </div>
  )
}


/* ============================================================
   内容管理 · 内容审核（胶囊Tab + 双栏布局 + 通过/建议/驳回）
   ============================================================ */

// 审核状态标签颜色映射
function ReviewStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    pending:   { label: '待审核', color: '#92400e', bg: '#fef3c7' },
    approved:  { label: '已通过', color: '#065f46', bg: '#d1fae5' },
    rejected:  { label: '已驳回', color: '#991b1b', bg: '#fee2e2' },
    suggested: { label: '建议中', color: '#1e40af', bg: '#dbeafe' },
    paused:    { label: '已暂停', color: '#6b7280', bg: '#f3f4f6' },
  }
  const cfg = map[status] || { label: status, color: '#6b7280', bg: '#f3f4f6' }
  return (
    <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 999, color: cfg.color, background: cfg.bg, whiteSpace: 'nowrap' }}>
      {cfg.label}
    </span>
  )
}

// 文件/视频预览区
function ResourcePreviewPanel({ item }: { item: any }) {
  if (!item) return null
  const kind = item.sourceType || item.type || ''
  const fileUrl = item.fileUrl || item.url || item.embedUrl || item.repoUrl || null
  const cover = item.cover || item.thumbnail || null
  const desc = item.description || item.tagline || item.excerpt || ''
  const tags: string[] = Array.isArray(item.tags) ? item.tags : []
  const fileSize = item.fileSize ? `${(item.fileSize / 1024 / 1024).toFixed(2)} MB` : null
  const fileFormat = item.format || item.fileType || null

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {/* 封面图 */}
      {cover && <img src={cover} alt="封面" style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 8 }} />}
      {/* 视频播放 */}
      {kind === 'video' && fileUrl && (
        <video controls style={{ width: '100%', borderRadius: 8, maxHeight: 300 }} src={fileUrl}>
          <p>您的浏览器不支持视频播放</p>
        </video>
      )}
      {/* 文件信息 */}
      {kind !== 'video' && fileUrl && (
        <div style={{ padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>文件信息</div>
          <div style={{ fontSize: 12, color: '#64748b', display: 'grid', gap: 4 }}>
            {fileFormat && <div>格式：{fileFormat}</div>}
            {fileSize && <div>大小：{fileSize}</div>}
            <div style={{ marginTop: 4 }}>
              <a href={fileUrl} target="_blank" rel="noreferrer" className="btn btn-xs" style={{ display: 'inline-block' }}>下载文件</a>
            </div>
          </div>
        </div>
      )}
      {/* 描述 */}
      {desc && <div style={{ fontSize: 13, color: '#374151', lineHeight: 1.6 }}>{desc}</div>}
      {/* 标签 */}
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {tags.map((t, i) => <span key={i} style={{ fontSize: 10, padding: '2px 6px', background: '#f1f5f9', borderRadius: 4, color: '#64748b' }}>{t}</span>)}
        </div>
      )}
      {/* 元信息 */}
      <div style={{ fontSize: 11, color: '#9ca3af', display: 'grid', gap: 2 }}>
        {item.author && <div>作者：{item.author.nickname || item.author.username || item.author.name || '-'}</div>}
        {item.createdAt && <div>提交时间：{new Date(item.createdAt).toLocaleString('zh-CN')}</div>}
        {item.publishedAt && <div>发布时间：{new Date(item.publishedAt).toLocaleString('zh-CN')}</div>}
        {item.viewsCount != null && <div>浏览：{item.viewsCount} · 点赞：{item.likesCount ?? 0}</div>}
      </div>
    </div>
  )
}

// 审核操作面板（通过/建议/驳回）
function ReviewActionPanel({
  onApprove, onSuggest, onReject, loading
}: {
  onApprove: () => void
  onSuggest: (note: string) => void
  onReject: (reason: string) => void
  loading?: boolean
}) {
  const [mode, setMode] = useState<null | 'suggest' | 'reject'>(null)
  const [text, setText] = useState('')

  const handleSubmit = () => {
    if (!text.trim()) { showToast(mode === 'reject' ? '请填写驳回原因' : '请填写审核建议'); return }
    if (mode === 'suggest') onSuggest(text.trim())
    else if (mode === 'reject') onReject(text.trim())
    setText('')
    setMode(null)
  }

  return (
    <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 16, marginTop: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 10 }}>审核操作</div>
      {!mode && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-sm btn-p"
            disabled={loading}
            onClick={onApprove}
            style={{ background: '#059669', borderColor: '#059669' }}
          >✓ 通过</button>
          <button
            className="btn btn-sm"
            disabled={loading}
            onClick={() => { setMode('suggest'); setText('') }}
            style={{ background: '#2563eb', color: '#fff', borderColor: '#2563eb' }}
          >💡 建议</button>
          <button
            className="btn btn-sm"
            disabled={loading}
            onClick={() => { setMode('reject'); setText('') }}
            style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626' }}
          >✗ 驳回</button>
        </div>
      )}
      {mode && (
        <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${mode === 'reject' ? '#fca5a5' : '#93c5fd'}`, background: mode === 'reject' ? '#fef2f2' : '#eff6ff' }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: mode === 'reject' ? '#dc2626' : '#1d4ed8' }}>
            {mode === 'reject' ? '驳回原因（必填，将通知作者并退回草稿）' : '审核建议（将通知作者，作者可选择直接发布或修改后重审）'}
          </div>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={mode === 'reject' ? '请输入驳回原因，例如：内容不符合社区规范...' : '请输入审核建议，例如：建议补充更多技术细节...'}
            rows={3}
            style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: `1px solid ${mode === 'reject' ? '#fca5a5' : '#93c5fd'}`, resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              className="btn btn-xs"
              style={{ background: mode === 'reject' ? '#dc2626' : '#2563eb', color: '#fff' }}
              onClick={handleSubmit}
              disabled={loading}
            >确认{mode === 'reject' ? '驳回' : '发送建议'}</button>
            <button className="btn btn-xs" onClick={() => { setMode(null); setText('') }}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

type AuditTab = 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea'
const AUDIT_TABS: { key: AuditTab; label: string }[] = [
  { key: 'post',    label: '帖子' },
  { key: 'video',   label: '视频' },
  { key: 'model',   label: '模型' },
  { key: 'dataset', label: '数据集' },
  { key: 'skill',   label: 'Skills' },
  { key: 'mcp',     label: 'MCP' },
  { key: 'service', label: '服务' },
  { key: 'idea',    label: 'Idea' },
]

function ContentAudit({ session }: { session: AdminSession }) {
  const [tab, setTab] = useState<AuditTab>('post')
  const [selectedId, setSelectedId] = useState<string>('')
  const [actionLoading, setActionLoading] = useState(false)

  // 各类型数据加载
  const postsApi   = useApi(() => getPosts(session, { pageSize: 50, status: 'all' }), [session])
  const resourcesApi = useApi(() => getResources(session, { pageSize: 50, type: tab === 'post' ? 'all' : tab, status: 'all' }), [session, tab])
  const ideasApi   = useApi(() => getIdeas(session, { pageSize: 50, status: 'all' }), [session])
  const servicesApi = useApi(() => getServices(session, { pageSize: 50, status: 'all' }), [session])

  // 根据当前 tab 选择数据源
  const getTabData = () => {
    if (tab === 'post') return { items: postsApi.data?.items || [], loading: postsApi.loading, reload: postsApi.reload }
    if (tab === 'idea') return { items: ideasApi.data?.items || [], loading: ideasApi.loading, reload: ideasApi.reload }
    if (tab === 'service') return { items: servicesApi.data?.items || [], loading: servicesApi.loading, reload: servicesApi.reload }
    return { items: resourcesApi.data?.items || [], loading: resourcesApi.loading, reload: resourcesApi.reload }
  }
  const { items: allItems, loading, reload } = getTabData()

  // 待审核置顶，已审核在后
  const isPending = (item: any) => {
    const rs = item.reviewStatus || item.status || ''
    return rs === 'pending' || rs === '' || rs === 'PENDING'
  }
  const items = [
    ...allItems.filter(isPending),
    ...allItems.filter((i: any) => !isPending(i)),
  ]

  const selected = items.find((x: any) => x.id === selectedId) || items[0]

  // 切换 tab 时清空选中
  const handleTabChange = (t: AuditTab) => {
    setTab(t)
    setSelectedId('')
  }

  // 执行审核动作
  const doAction = async (action: 'approve' | 'suggest' | 'reject', note?: string) => {
    if (!selected) return
    setActionLoading(true)
    try {
      if (tab === 'post') {
        await reviewPost(session, selected.id, action === 'reject' ? 'reject' : action, note)
      } else if (tab === 'idea') {
        await reviewIdea(session, selected.id, action as any, note)
      } else if (tab === 'service') {
        await reviewService(session, selected.id, action as any, note)
      } else {
        await reviewResource(session, tab, selected.id, action === 'reject' ? 'reject' : action as any, note)
      }
      const msg = action === 'approve' ? '审核通过，已通知作者'
        : action === 'suggest' ? '建议已发送，已通知作者'
        : '已驳回，内容退回草稿，已通知作者'
      showToast(msg)
      reload()
    } catch (e: any) {
      showToast(e.message || '操作失败')
    } finally {
      setActionLoading(false)
    }
  }

  // 右侧预览：帖子用 LivePreview，其他用 ResourcePreviewPanel
  const renderPreview = () => {
    if (!selected) return <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>请从左侧选择内容</div>
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        {/* 顶栏元信息 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 15, color: '#111827', marginBottom: 2 }}>
              {selected.title || selected.name || selected.displayName || '无标题'}
            </div>
            <div style={{ fontSize: 11, color: '#6b7280' }}>
              {selected.author?.nickname || selected.author?.username || '-'}
              {selected.createdAt ? ` · ${new Date(selected.createdAt).toLocaleDateString('zh-CN')}` : ''}
              {selected.type ? ` · ${selected.type}` : ''}
              {selected.category ? ` · ${selected.category}` : ''}
            </div>
          </div>
          <ReviewStatusBadge status={selected.reviewStatus || (selected.status === 'ACTIVE' ? 'approved' : selected.status === 'REJECTED' ? 'rejected' : 'pending')} />
        </div>

        {/* 内容预览 */}
        {tab === 'post'
          ? <LivePreview item={selected} itemId={selected.id} fetchDetail={(id) => getPostDetail(session, id)} />
          : <ResourcePreviewPanel item={selected} />
        }

        {/* 审核操作面板 */}
        <ReviewActionPanel
          loading={actionLoading}
          onApprove={() => doAction('approve')}
          onSuggest={(note) => doAction('suggest', note)}
          onReject={(reason) => doAction('reject', reason)}
        />
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 胶囊 Tab 栏 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 4, padding: '4px', background: '#f1f5f9', borderRadius: 999, flexWrap: 'wrap' }}>
          {AUDIT_TABS.map(t => (
            <button
              key={t.key}
              onClick={() => handleTabChange(t.key)}
              style={{
                padding: '5px 14px',
                borderRadius: 999,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: tab === t.key ? 600 : 400,
                background: tab === t.key ? '#fff' : 'transparent',
                color: tab === t.key ? '#1e293b' : '#64748b',
                boxShadow: tab === t.key ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                transition: 'all 0.15s',
              }}
            >{t.label}</button>
          ))}
        </div>
        <button className="btn btn-xs" onClick={reload} style={{ marginLeft: 'auto' }}>刷新</button>
      </div>

      {/* 双栏布局 */}
      {loading ? <Loading /> : (
        <div className="admin-split">
          {/* 左侧：待审核列表 */}
          <div className="admin-select-list" style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 220px)' }}>
            {items.length === 0 && <Empty text="暂无内容" />}
            {items.map((item: any) => {
              const rs = item.reviewStatus || (item.status === 'ACTIVE' ? 'approved' : item.status === 'REJECTED' ? 'rejected' : 'pending')
              const isActive = (selectedId || items[0]?.id) === item.id
              return (
                <div
                  key={item.id}
                  className={`admin-select-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSelectedId(item.id)}
                  style={{ borderLeft: rs === 'pending' ? '3px solid #f59e0b' : rs === 'approved' ? '3px solid #10b981' : rs === 'suggested' ? '3px solid #3b82f6' : '3px solid #ef4444' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                    <strong style={{ fontSize: 12, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.title || item.name || item.displayName || '无标题'}
                    </strong>
                    <ReviewStatusBadge status={rs} />
                  </div>
                  <p style={{ fontSize: 11, color: '#7f8ba3', marginTop: 2 }}>
                    {item.author?.nickname || item.author?.username || item.author?.name || '-'}
                  </p>
                </div>
              )
            })}
          </div>

          {/* 右侧：内容预览 + 审核操作 */}
          <div className="admin-preview" style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 220px)' }}>
            {renderPreview()}
          </div>
        </div>
      )}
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
   系统 · 操作日志（真实API + 筛选功能）
   ============================================================ */
function SystemLogs({ session }: { session: AdminSession }) {
  const [page, setPage] = useState(1)
  const [entityTypeFilter, setEntityTypeFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const { data, loading, error, reload } = useApi(
    () => getAuditLogs(session, {
      page,
      pageSize: 30,
      entityType: entityTypeFilter || undefined,
      action: actionFilter || undefined,
    }),
    [session, page, entityTypeFilter, actionFilter]
  )

  const ENTITY_TYPES = ['user', 'post', 'note', 'resource', 'withdrawal', 'report', 'announcement', 'order']
  const ACTION_TYPES = ['approve', 'reject', 'takedown', 'restore', 'suspend', 'activate', 'feature', 'publish', 'delete']

  if (loading) return <Loading />
  if (error) return <div className="admin-card" style={{ padding: 20, color: '#dc2626' }}>加载失败：{error} <button className="btn btn-xs" onClick={reload}>重试</button></div>

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 筛选栏 */}
      <div className="admin-card" style={{ padding: '12px 16px' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="fi"
            style={{ width: 140, height: 32, fontSize: 12 }}
            value={entityTypeFilter}
            onChange={e => { setEntityTypeFilter(e.target.value); setPage(1) }}
          >
            <option value="">全部对象类型</option>
            {ENTITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <select
            className="fi"
            style={{ width: 140, height: 32, fontSize: 12 }}
            value={actionFilter}
            onChange={e => { setActionFilter(e.target.value); setPage(1) }}
          >
            <option value="">全部动作</option>
            {ACTION_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <button className="btn btn-xs" onClick={() => { setEntityTypeFilter(''); setActionFilter(''); setPage(1) }}>清除筛选</button>
          <button className="btn btn-xs" onClick={reload} style={{ marginLeft: 'auto' }}>刷新</button>
          <span style={{ fontSize: 11, color: '#7f8ba3' }}>共 {data?.total ?? 0} 条</span>
        </div>
      </div>

      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">操作日志</div>
          <div className="admin-card-sub">只读审计日志 — 全部管理员操作均有留痕</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象类型</th><th>对象ID</th><th>详情</th></tr></thead>
            <tbody>
              {(data?.items || []).map((l: any) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatTime(l.createdAt)}</td>
                  <td><strong>{l.actor?.nickname || l.actor?.username || '-'}</strong></td>
                  <td><span className={`tag ${l.action?.includes('reject') || l.action?.includes('suspend') || l.action?.includes('takedown') ? 't-rd' : l.action?.includes('approve') || l.action?.includes('activate') || l.action?.includes('publish') ? 't-gn' : 't-am'}`}>{l.action}</span></td>
                  <td>{l.entityType}</td>
                  <td style={{ fontSize: 10, color: '#7f8ba3' }}>{l.entityId?.slice(0, 12) || '-'}</td>
                  <td style={{ fontSize: 10, color: '#7f8ba3', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {l.payload ? (typeof l.payload === 'object' ? Object.entries(l.payload).slice(0, 2).map(([k, v]) => `${k}=${String(v).slice(0, 15)}`).join(' · ') : String(l.payload).slice(0, 40)) : '-'}
                  </td>
                </tr>
              ))}
              {(!data?.items || data.items.length === 0) && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#9ca3af' }}>暂无日志</td></tr>}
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
   系统 · 异常反馈（系统监控 + 用户风控）
   ============================================================ */
function SystemAnomaly({ session }: { session: AdminSession }) {
  const monitor = useApi(() => getSystemMonitor(session), [session])
  const [userQuery, setUserQuery] = useState('')
  const [userStatus, setUserStatus] = useState('all')
  const [userPage, setUserPage] = useState(1)
  const users = useApi(
    () => getUsers(session, { pageSize: 20, status: userStatus, query: userQuery || undefined, page: userPage }),
    [session, userStatus, userQuery, userPage]
  )

  if (monitor.loading) return <Loading />

  const sys = monitor.data || {} as any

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
        {sys.memory && (
          <div style={{ padding: '0 16px 16px', display: 'flex', gap: 16 }}>
            <div style={{ fontSize: 11, color: '#6b7280' }}>内存占用：{sys.memory.used ?? '-'} MB / {sys.memory.total ?? '-'} MB</div>
            {sys.version && <div style={{ fontSize: 11, color: '#6b7280' }}>Node.js {sys.version}</div>}
          </div>
        )}
      </div>

      {/* 用户风控 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">用户风控管理</div><div className="admin-card-sub">搜索、冻结与解冻用户（共 {users.data?.total ?? 0} 用户）</div></div>
          <button className="btn btn-xs" onClick={users.reload}>刷新</button>
        </div>

        {/* 搜索栏 */}
        <div style={{ padding: '0 16px 12px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="fi"
            style={{ width: 180, height: 32, fontSize: 12 }}
            placeholder="搜索用户名/邮筱..."
            value={userQuery}
            onChange={e => { setUserQuery(e.target.value); setUserPage(1) }}
          />
          <select
            className="fi"
            style={{ width: 120, height: 32, fontSize: 12 }}
            value={userStatus}
            onChange={e => { setUserStatus(e.target.value); setUserPage(1) }}
          >
            <option value="all">全部状态</option>
            <option value="active">正常</option>
            <option value="suspended">已冻结</option>
          </select>
        </div>

        {users.loading ? <Loading /> : (
          <div className="admin-list">
            {(users.data?.items || []).map((u: any) => (
              <div className="admin-risk-card" key={u.id}>
                <div className="admin-risk-top">
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    {u.avatar && <img src={u.avatar} alt="" style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />}
                    <div>
                      <div className="admin-risk-title">{u.nickname || u.username}</div>
                      <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                        @{u.username} · {u.role} · 注册 {formatTime(u.createdAt)}
                      </div>
                    </div>
                  </div>
                  <Tag text={u.status} />
                </div>
                <div className="admin-risk-desc" style={{ marginTop: 6 }}>
                  <span style={{ marginRight: 12 }}>邮筱：{u.email || '-'}</span>
                  {u._count && (
                    <span style={{ fontSize: 10, color: '#9ca3af' }}>
                      帖子 {u._count.posts ?? 0} · 粉丝 {u._count.followers ?? 0}
                    </span>
                  )}
                </div>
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
        )}

        {/* 分页 */}
        {users.data && users.data.total > 20 && (
          <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'center', gap: 8 }}>
            <button className="btn btn-xs" disabled={userPage <= 1} onClick={() => setUserPage(p => p - 1)}>上一页</button>
            <span style={{ fontSize: 12, color: '#7f8ba3', lineHeight: '28px' }}>第 {userPage} 页</span>
            <button className="btn btn-xs" disabled={!users.data.hasMore} onClick={() => setUserPage(p => p + 1)}>下一页</button>
          </div>
        )}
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


/* ============================================================================
 *  数据统计模块
 *  4 个子页面：指标总览 / 趋势分析 / 事件明细 / 监控告警
 * ============================================================================ */

const TIME_RANGES = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: '90d', label: '近 90 天' },
  { key: 'all', label: '至今' },
] as const

const METRIC_OPTIONS = [
  { key: 'count', label: '事件数' },
  { key: 'unique_users', label: '独立用户数' },
  { key: 'unique_sessions', label: '独立会话数' },
] as const

// 推荐预设事件组合（覆盖常见监控目标）
const PRESET_EVENT_GROUPS = [
  { key: 'engagement', label: '互动指标', events: ['community.post.liked', 'community.post.commented', 'community.post.bookmarked'] },
  { key: 'content', label: '内容创作', events: ['content.post.created', 'content.note.created', 'content.note.published'] },
  { key: 'social', label: '社交关系', events: ['social.user.followed', 'social.user.unfollowed'] },
  { key: 'growth', label: '用户增长', events: ['user.registered', 'user.login'] },
  { key: 'search', label: '搜索行为', events: ['search.queried', 'search.no_results'] },
  { key: 'moderation', label: '风控审核', events: ['moderation.report.submitted', 'moderation.user.suspended', 'moderation.content.removed'] },
] as const

const CHART_COLORS = ['#c8842e', '#3a7bd5', '#10b981', '#ef4444', '#8b5cf6']

function fmtNum(n: number): string {
  if (n >= 10000) return (n / 10000).toFixed(1) + '万'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

function fmtTrend(trend: number): { text: string; color: string } {
  if (trend > 0) return { text: `↑ ${trend}%`, color: '#10b981' }
  if (trend < 0) return { text: `↓ ${Math.abs(trend)}%`, color: '#ef4444' }
  return { text: '— 0%', color: '#7f8ba3' }
}

/* -------- 指标总览 -------- */
function AnalyticsOverview({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getTrackOverview(session), [session])
  const [seeding, setSeeding] = useState(false)

  async function handleSeed() {
    setSeeding(true)
    try {
      const r = await seedTrackRules(session)
      showToast(`已同步 ${r.synced} 条采集规则`)
      reload()
    } catch (e: any) {
      showToast(e?.message || '同步失败')
    } finally {
      setSeeding(false)
    }
  }

  if (loading) return <Loading />
  if (error) return <div style={{ padding: 24, color: '#ef4444' }}>{error}</div>
  if (!data) return <Empty />

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* 顶部操作栏 */}
      <div className="admin-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 16 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>社区埋点指标总览</div>
          <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 4 }}>
            数据来自异步事件流，每分钟实时更新；历史数据从聚合表查询，性能稳定
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={reload}>刷新</button>
          <button className="btn btn-primary" onClick={handleSeed} disabled={seeding}>
            {seeding ? '同步中…' : '同步采集规则'}
          </button>
        </div>
      </div>

      {/* 指标卡片 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
        {data.cards.map(card => {
          const t = fmtTrend(card.trend)
          return (
            <div key={card.key} className="admin-card" style={{ padding: 16 }}>
              <div style={{ fontSize: 11, color: '#7f8ba3', textTransform: 'uppercase' }}>{card.label}</div>
              <div style={{ fontSize: 26, fontWeight: 700, color: '#1a1d26', marginTop: 6 }}>{fmtNum(card.value)}</div>
              <div style={{ fontSize: 11, color: t.color, marginTop: 4 }}>{t.text} 较昨日</div>
            </div>
          )
        })}
      </div>

      {/* 分类柱状图 */}
      <div className="admin-card" style={{ padding: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>今日事件分类分布</div>
        {data.categories.length === 0 ? <Empty text="今日暂无事件" /> : (
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.categories}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="count" fill="#c8842e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Top 5 事件 */}
      <div className="admin-card" style={{ padding: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>今日 Top 5 事件</div>
        {data.topEvents.length === 0 ? <Empty /> : (
          <table className="admin-table">
            <thead><tr><th style={{ width: 50 }}>排名</th><th>事件名</th><th style={{ width: 120, textAlign: 'right' }}>触发次数</th></tr></thead>
            <tbody>
              {data.topEvents.map((e, i) => (
                <tr key={e.eventName}>
                  <td>{i + 1}</td>
                  <td><code style={{ fontSize: 11, background: '#f6f4ee', padding: '2px 6px', borderRadius: 3 }}>{e.eventName}</code></td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtNum(e.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

/* -------- 趋势分析（多事件叠加折线图，支持时间维度切换） -------- */
function AnalyticsTimeseries({ session }: { session: AdminSession }) {
  const [presetKey, setPresetKey] = useState<string>('engagement')
  const [customEvents, setCustomEvents] = useState<string>('')
  const [range, setRange] = useState<typeof TIME_RANGES[number]['key']>('7d')
  const [metric, setMetric] = useState<typeof METRIC_OPTIONS[number]['key']>('count')

  const eventNames = useMemo(() => {
    if (presetKey === 'custom') {
      return customEvents.split(',').map(s => s.trim()).filter(Boolean).slice(0, 5)
    }
    const preset = PRESET_EVENT_GROUPS.find(g => g.key === presetKey)
    return (preset?.events as readonly string[] | undefined)?.slice() || []
  }, [presetKey, customEvents])

  const { data, loading, error, reload } = useApi(
    () => eventNames.length > 0
      ? getTrackTimeseries(session, { eventNames, range, metric })
      : Promise.resolve({ range, granularity: 'day' as const, metric, series: [] }),
    [session, eventNames.join(','), range, metric]
  )

  // 把 N 条 series 转成 recharts 的横向数据：[{ time, eventA, eventB, ... }]
  const chartData = useMemo(() => {
    if (!data || data.series.length === 0) return []
    const timeMap = new Map<string, Record<string, string | number>>()
    for (const s of data.series) {
      for (const p of s.points) {
        const timeKey = data.granularity === 'hour'
          ? new Date(p.time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : p.time.slice(0, 10)
        if (!timeMap.has(timeKey)) timeMap.set(timeKey, { time: timeKey })
        timeMap.get(timeKey)![s.eventName] = p.value
      }
    }
    return Array.from(timeMap.values()).sort((a, b) => String(a.time).localeCompare(String(b.time)))
  }, [data])

  const totals = useMemo(() => {
    if (!data) return [] as Array<{ eventName: string; total: number }>
    return data.series.map(s => ({
      eventName: s.eventName,
      total: s.points.reduce((acc, p) => acc + p.value, 0),
    }))
  }, [data])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 控制栏 */}
      <div className="admin-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>事件组合</label>
            <select className="admin-select" value={presetKey} onChange={e => setPresetKey(e.target.value)} style={{ minWidth: 160 }}>
              {PRESET_EVENT_GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
              <option value="custom">自定义事件名</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>时间范围</label>
            <div style={{ display: 'flex', gap: 4 }}>
              {TIME_RANGES.map(r => (
                <button
                  key={r.key}
                  className={`btn ${range === r.key ? 'btn-primary' : ''}`}
                  style={{ fontSize: 11, padding: '6px 10px' }}
                  onClick={() => setRange(r.key)}
                >{r.label}</button>
              ))}
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>指标</label>
            <select className="admin-select" value={metric} onChange={e => setMetric(e.target.value as never)}>
              {METRIC_OPTIONS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>
          <div style={{ marginLeft: 'auto' }}>
            <button className="btn" onClick={reload}>刷新</button>
          </div>
        </div>
        {presetKey === 'custom' && (
          <input
            className="admin-input"
            placeholder="输入事件名（最多 5 个，用逗号分隔），例如：community.post.liked, content.post.created"
            value={customEvents}
            onChange={e => setCustomEvents(e.target.value)}
          />
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {eventNames.map((n, i) => (
            <span key={n} className="tag" style={{ background: '#fef3e0', color: CHART_COLORS[i] || '#c8842e', border: `1px solid ${CHART_COLORS[i] || '#c8842e'}40` }}>
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: CHART_COLORS[i] || '#c8842e', marginRight: 6 }} />
              {n}
            </span>
          ))}
        </div>
      </div>

      {/* 折线图 */}
      <div className="admin-card" style={{ padding: 16, minHeight: 380 }}>
        {loading ? <Loading /> : error ? <div style={{ color: '#ef4444' }}>{error}</div>
          : eventNames.length === 0 ? <Empty text="请先选择事件" />
          : chartData.length === 0 ? <Empty text="所选时间范围内暂无数据" />
          : (
            <ResponsiveContainer width="100%" height={360}>
              <LineChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {data!.series.map((s, i) => (
                  <Line
                    key={s.eventName}
                    type="monotone"
                    dataKey={s.eventName}
                    stroke={CHART_COLORS[i % CHART_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
      </div>

      {/* 汇总 */}
      {totals.length > 0 && (
        <div className="admin-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>区间汇总</div>
          <table className="admin-table">
            <thead><tr><th>事件名</th><th style={{ width: 140, textAlign: 'right' }}>累计{METRIC_OPTIONS.find(m => m.key === metric)?.label}</th></tr></thead>
            <tbody>
              {totals.map((t, i) => (
                <tr key={t.eventName}>
                  <td>
                    <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: CHART_COLORS[i % CHART_COLORS.length], marginRight: 8 }} />
                    <code style={{ fontSize: 11 }}>{t.eventName}</code>
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtNum(t.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* -------- 事件明细 -------- */
function AnalyticsEvents({ session }: { session: AdminSession }) {
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState({ eventName: '', category: 'all', userId: '' })
  const { data, loading, error, reload } = useApi(
    () => getTrackEvents(session, { page, pageSize: 30, ...filters }),
    [session, page, filters.eventName, filters.category, filters.userId]
  )
  const [selected, setSelected] = useState<any>(null)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-card" style={{ padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="admin-input" placeholder="按事件名搜索（如 community.post.liked）" value={filters.eventName}
          onChange={e => { setFilters({ ...filters, eventName: e.target.value }); setPage(1) }}
          style={{ minWidth: 240 }} />
        <select className="admin-select" value={filters.category}
          onChange={e => { setFilters({ ...filters, category: e.target.value }); setPage(1) }}>
          <option value="all">全部分类</option>
          <option value="content">内容</option>
          <option value="community">社区互动</option>
          <option value="resource">资源</option>
          <option value="social">社交</option>
          <option value="search">搜索</option>
          <option value="ai">AI</option>
          <option value="user">用户</option>
          <option value="moderation">风控</option>
        </select>
        <input className="admin-input" placeholder="按用户 ID 筛选" value={filters.userId}
          onChange={e => { setFilters({ ...filters, userId: e.target.value }); setPage(1) }}
          style={{ minWidth: 180 }} />
        <button className="btn" onClick={reload}>刷新</button>
      </div>

      <div className="admin-card" style={{ padding: 0 }}>
        {loading ? <Loading /> : error ? <div style={{ padding: 16, color: '#ef4444' }}>{error}</div>
          : !data || data.items.length === 0 ? <Empty />
          : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 160 }}>时间</th>
                  <th>事件名</th>
                  <th style={{ width: 110 }}>分类</th>
                  <th>用户</th>
                  <th>属性</th>
                  <th style={{ width: 60 }}></th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(ev => (
                  <tr key={ev.id}>
                    <td style={{ fontSize: 11, color: '#7f8ba3' }}>{formatTime(ev.createdAt || (ev as any).occurredAt)}</td>
                    <td><code style={{ fontSize: 11 }}>{ev.eventName}</code></td>
                    <td><Tag text={ev.category} /></td>
                    <td>{(ev as any).user ? <span>{(ev as any).user?.nickname || (ev as any).user?.username}</span> : <span style={{ color: '#9ca3af' }}>匿名</span>}</td>
                    <td style={{ fontSize: 11, color: '#5d6677', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ev.properties ? JSON.stringify(ev.properties) : '-'}
                    </td>
                    <td><button className="btn" style={{ fontSize: 11, padding: '4px 8px' }} onClick={() => setSelected(ev)}>详情</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {data && data.total > 30 && (
          <div style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e9e6dc' }}>
            <div style={{ fontSize: 11, color: '#7f8ba3' }}>共 {data.total} 条 · 第 {page} 页</div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>上一页</button>
              <button className="btn" disabled={!data.hasMore} onClick={() => setPage(p => p + 1)}>下一页</button>
            </div>
          </div>
        )}
      </div>

      {selected && (
        <div className="admin-modal-overlay" onClick={() => setSelected(null)}>
          <div className="admin-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 720 }}>
            <div className="admin-modal-header">
              <div style={{ fontSize: 14, fontWeight: 600 }}>事件详情</div>
              <button className="btn" onClick={() => setSelected(null)}>关闭</button>
            </div>
            <div style={{ padding: 16, fontSize: 12 }}>
              <div style={{ marginBottom: 8 }}><strong>事件名：</strong><code>{selected.eventName}</code></div>
              <div style={{ marginBottom: 8 }}><strong>分类：</strong>{selected.category}</div>
              <div style={{ marginBottom: 8 }}><strong>时间：</strong>{formatTime(selected.createdAt || selected.occurredAt)}</div>
              <div style={{ marginBottom: 8 }}><strong>用户：</strong>{selected.user ? `${selected.user.nickname || selected.user.username} (${selected.userId})` : '匿名'}</div>
              <div style={{ marginBottom: 8 }}><strong>会话：</strong><code style={{ fontSize: 10 }}>{selected.sessionId || '-'}</code></div>
              <div style={{ marginBottom: 8 }}><strong>属性：</strong></div>
              <pre style={{ background: '#f9f7f1', padding: 12, borderRadius: 4, fontSize: 11, overflow: 'auto', maxHeight: 220 }}>{JSON.stringify(selected.properties || {}, null, 2)}</pre>
              <div style={{ marginTop: 8, marginBottom: 8 }}><strong>上下文：</strong></div>
              <pre style={{ background: '#f9f7f1', padding: 12, borderRadius: 4, fontSize: 11, overflow: 'auto', maxHeight: 180 }}>{JSON.stringify(selected.context || {}, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* -------- 监控告警 -------- */
function AnalyticsAlerts({ session }: { session: AdminSession }) {
  const { data, loading, error, reload } = useApi(() => getTrackAlerts(session), [session])
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({
    name: '',
    eventName: '',
    windowMin: 60,
    threshold: 100,
    comparator: 'gt' as 'gt' | 'lt' | 'change_pct',
    enabled: true,
  })

  async function handleCreate() {
    if (!form.name || !form.eventName) return showToast('请填写名称与事件名')
    try {
      await createTrackAlert(session, form)
      showToast('告警规则已创建')
      setCreating(false)
      setForm({ name: '', eventName: '', windowMin: 60, threshold: 100, comparator: 'gt', enabled: true })
      reload()
    } catch (e: any) {
      showToast(e?.message || '创建失败')
    }
  }

  async function handleToggle(id: string, enabled: boolean) {
    try { await updateTrackAlert(session, id, { enabled: !enabled }); reload() } catch (e: any) { showToast(e?.message || '更新失败') }
  }

  async function handleDelete(id: string) {
    if (!confirm('确认删除该告警规则？')) return
    try { await deleteTrackAlert(session, id); showToast('已删除'); reload() } catch (e: any) { showToast(e?.message || '删除失败') }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-card" style={{ padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>关键指标监控告警</div>
          <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 4 }}>
            当指定事件在时间窗口内的数量超过/低于阈值时触发告警，写入操作日志并通知管理员
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>+ 新建告警规则</button>
      </div>

      <div className="admin-card" style={{ padding: 0 }}>
        {loading ? <Loading /> : error ? <div style={{ padding: 16, color: '#ef4444' }}>{error}</div>
          : !data || data.items.length === 0 ? <Empty text="暂无告警规则" />
          : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>规则名称</th>
                  <th>监控事件</th>
                  <th style={{ width: 100 }}>窗口</th>
                  <th style={{ width: 140 }}>条件</th>
                  <th style={{ width: 160 }}>最近触发</th>
                  <th style={{ width: 100 }}>状态</th>
                  <th style={{ width: 130 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(rule => (
                  <tr key={rule.id}>
                    <td>{rule.name}</td>
                    <td><code style={{ fontSize: 11 }}>{rule.eventName}</code></td>
                    <td>{rule.windowMin} 分钟</td>
                    <td>
                      {rule.comparator === 'gt' && `> ${rule.threshold}`}
                      {rule.comparator === 'lt' && `< ${rule.threshold}`}
                      {rule.comparator === 'change_pct' && `环比 ±${rule.threshold}%`}
                    </td>
                    <td style={{ fontSize: 11, color: '#7f8ba3' }}>{rule.lastTriggeredAt ? formatTime(rule.lastTriggeredAt) : '未触发'}</td>
                    <td><Tag text={rule.enabled ? '启用' : '已停用'} /></td>
                    <td>
                      <button className="btn" style={{ fontSize: 11, padding: '4px 8px', marginRight: 4 }} onClick={() => handleToggle(rule.id, rule.enabled)}>
                        {rule.enabled ? '停用' : '启用'}
                      </button>
                      <button className="btn" style={{ fontSize: 11, padding: '4px 8px', color: '#ef4444' }} onClick={() => handleDelete(rule.id)}>删除</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>

      {creating && (
        <div className="admin-modal-overlay" onClick={() => setCreating(false)}>
          <div className="admin-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 540 }}>
            <div className="admin-modal-header">
              <div style={{ fontSize: 14, fontWeight: 600 }}>新建告警规则</div>
              <button className="btn" onClick={() => setCreating(false)}>关闭</button>
            </div>
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>规则名称</label>
                <input className="admin-input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="如：注册量异常告警" />
              </div>
              <div>
                <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>监控事件</label>
                <input className="admin-input" value={form.eventName} onChange={e => setForm({ ...form, eventName: e.target.value })} placeholder="如：user.registered" />
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>时间窗口（分钟）</label>
                  <input className="admin-input" type="number" value={form.windowMin}
                    onChange={e => setForm({ ...form, windowMin: parseInt(e.target.value) || 60 })} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>条件</label>
                  <select className="admin-select" value={form.comparator}
                    onChange={e => setForm({ ...form, comparator: e.target.value as never })}
                    style={{ width: '100%' }}>
                    <option value="gt">大于阈值</option>
                    <option value="lt">小于阈值</option>
                    <option value="change_pct">环比变化率</option>
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 11, color: '#7f8ba3', display: 'block', marginBottom: 4 }}>阈值</label>
                  <input className="admin-input" type="number" value={form.threshold}
                    onChange={e => setForm({ ...form, threshold: parseInt(e.target.value) || 0 })} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                <button className="btn" onClick={() => setCreating(false)}>取消</button>
                <button className="btn btn-primary" onClick={handleCreate}>创建</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
