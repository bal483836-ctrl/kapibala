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
  lookupReports,
  takedownContent,
  replyReporters,
  restoreContent,
  type AdminReportSummary,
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
  getSiteConfig,
  setSiteConfig,
  uploadSiteConfigImage,
  type AdminTool,
  type TutorialSearchItem,
  createAdminTool,
  updateAdminTool,
  deleteAdminTool,
  searchTutorials,
  getToolTutorials,
  type AdminMarketModel,
  getMarketModels,
  createMarketModel,
  updateMarketModel,
  toggleMarketModelStatus,
  deleteMarketModel,
  seedMarketModels,
  type ReviewQueueItem,
  type ReviewQueueResponse,
  getReviewQueue,
  submitReview,
  publishWithSuggestion,
  getReviewPreview,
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

  /* ===== 管理后台 WebSocket 实时同步 ===== */
  useEffect(() => {
    if (!session) return
    const wsBase = session.apiBase.replace(/^\/api$/, '').replace(/\/api$/, '').replace(/^http/, 'ws')
    const wsUrl = `${wsBase || window.location.origin.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(session.accessToken)}`
    let ws: WebSocket | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let alive = true

    function connect() {
      if (!alive) return
      ws = new WebSocket(wsUrl)
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data)
          if (payload.type === 'content.submitted' || payload.type === 'content.reviewed') {
            window.dispatchEvent(new CustomEvent('admin:content-sync', { detail: payload }))
          }
        } catch { /* ignore */ }
      }
      ws.onclose = () => {
        if (alive) reconnectTimer = setTimeout(connect, 3000)
      }
      ws.onerror = () => {
        ws?.close()
      }
    }
    connect()

    return () => {
      alive = false
      if (reconnectTimer) clearTimeout(reconnectTimer)
      ws?.close()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.accessToken])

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
            {current === 'ops.feedback' && <OpsFeedback session={session} />}
            {current === 'content.review' && <ContentReview session={session} />}
            {current === 'content.audit' && <ContentAudit session={session} />}
            {current === 'trade.funds' && <TradeFunds session={session} />}
            {current === 'trade.orders' && <TradeOrders session={session} />}
            {current === 'trade.disputes' && <TradeDisputes session={session} />}
            {current === 'trade.income' && <TradeIncome session={session} />}
            {current === 'product.models' && <ProductModels session={session} />}
            {current === 'product.tools' && <ProductTools session={session} />}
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



/* ============================================================
   内容管理（统一页 — 合并了帖子/资源/服务/Idea/举报/下架）
   - Tab：全部 / 帖子 / 视频 / 模型 / 数据集 / Skills / MCP / 服务 / Idea
   - 列表卡片：标题 · 作者 · 时间 · 推荐开关 · 收藏/点赞/阅读/打赏计数
   - 被举报内容自动置顶；点击右侧预览；按钮区提供：预览/推荐/取消推荐/处理举报
   - “处理举报”面板可选择：下架（需要原因，同时通知作者 + 举报者）、仅回复举报者（站内信）
   ============================================================ */

type ContentTab = 'all' | 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea'
const CONTENT_TABS: { key: ContentTab; label: string }[] = [
  { key: 'all',     label: '全部' },
  { key: 'post',    label: '帖子' },
  { key: 'video',   label: '视频' },
  { key: 'model',   label: '模型' },
  { key: 'dataset', label: '数据集' },
  { key: 'skill',   label: 'Skills' },
  { key: 'mcp',     label: 'MCP' },
  { key: 'service', label: '服务' },
  { key: 'idea',    label: 'Idea' },
]
const CONTENT_TYPE_LABEL: Record<string, string> = {
  post: '帖子', video: '视频', model: '模型', dataset: '数据集', skill: 'Skill', mcp: 'MCP', service: '服务', idea: 'Idea', tool: '工具',
}

/** 统一推理一条记录的 sourceType（后端返回 可能是 sourceType / type / category） */
function inferSourceType(item: any, fallback: ContentTab): string {
  return (item?.sourceType || item?.type || (fallback !== 'all' ? fallback : 'post')) as string
}

/** 从一条内容提取指标（兼容旧版、新版 metrics） */
function extractMetrics(item: any): { likes: number; views: number; collects: number; comments: number; rewards: number; rewardPoints: number } {
  const m = item?.metrics || {}
  return {
    likes: m.likes ?? item.likesCount ?? item.likeCount ?? 0,
    views: m.views ?? item.viewsCount ?? item.viewCount ?? 0,
    collects: m.collects ?? item.collectsCount ?? item.bookmarksCount ?? 0,
    comments: m.comments ?? item.commentsCount ?? item.reviewsCount ?? 0,
    rewards: m.rewards ?? item.rewardsCount ?? 0,
    rewardPoints: m.rewardPoints ?? item.rewardPoints ?? 0,
  }
}

type ContentStatusFilter = 'normal' | 'reported' | 'removed'
const CONTENT_STATUS_TABS: { key: ContentStatusFilter; label: string; hint: string }[] = [
  { key: 'normal',   label: '正常',   hint: '已发布且在线的内容' },
  { key: 'reported', label: '被举报', hint: '存在未处理举报的内容' },
  { key: 'removed',  label: '已下架', hint: '被管理员下架/暂停的内容，可恢复上架' },
]

// ===== 内容审核组件 =====
const REVIEW_TYPE_TABS = [
  { key: 'all', label: '全部' },
  { key: 'post', label: '帖子/文章' },
  { key: 'video', label: '视频' },
  { key: 'column', label: '专栏' },
  { key: 'service', label: '服务' },
  { key: 'idea', label: 'Idea' },
  { key: 'model', label: '模型' },
  { key: 'dataset', label: '数据集' },
  { key: 'skill', label: 'Skill' },
  { key: 'mcp', label: 'MCP' },
  { key: 'tool', label: '工具' },
] as const

const REVIEW_STATUS_TABS_NEW = [
  { key: 'pending', label: '待审核', color: '#f59e0b' },
  { key: 'suggested', label: '建议中', color: '#3b82f6' },
  { key: 'approved', label: '已通过', color: '#10b981' },
  { key: 'rejected', label: '已拒绝', color: '#ef4444' },
] as const

const REVIEW_CONTENT_TYPE_COLOR: Record<string, string> = {
  post: '#8b5cf6',
  video: '#ef4444',
  column: '#3b82f6',
  service: '#f59e0b',
  idea: '#10b981',
  model: '#6366f1',
  dataset: '#0ea5e9',
  skill: '#ec4899',
  mcp: '#14b8a6',
  tool: '#f97316',
}

function ReviewStatusBadgeNew({ status }: { status: string }) {
  const cfg = REVIEW_STATUS_TABS_NEW.find(t => t.key === status)
  const color = cfg?.color || '#6b7280'
  const label = cfg?.label || status
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '2px 8px', borderRadius: 12, fontSize: 12, fontWeight: 500,
      background: color + '18', color, border: `1px solid ${color}40`,
    }}>
      {status === 'pending' && '⏳'}
      {status === 'suggested' && '💡'}
      {status === 'approved' && '✅'}
      {status === 'rejected' && '❌'}
      {' '}{label}
    </span>
  )
}

/** 审核预览内容渲染组件 */
function ReviewPreviewContent({ detail, contentType }: { detail: Record<string, any>; contentType: string }) {
  const labelStyle: React.CSSProperties = { fontSize: 12, color: '#6b7280', marginBottom: 4 }
  const valueStyle: React.CSSProperties = { fontSize: 14, color: '#111827', marginBottom: 16 }
  const sectionStyle: React.CSSProperties = { marginBottom: 20 }
  const tagStyle: React.CSSProperties = { display: 'inline-block', background: '#f3f4f6', padding: '2px 8px', borderRadius: 8, fontSize: 12, marginRight: 6, marginBottom: 4 }

  // 作者信息
  const author = detail.author
  const authorBlock = author ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20, padding: '10px 14px', background: '#f9fafb', borderRadius: 10 }}>
      {author.avatar && <img src={author.avatar} alt="" style={{ width: 32, height: 32, borderRadius: '50%' }} />}
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: '#111827' }}>{author.nickname || author.username}</div>
        <div style={{ fontSize: 11, color: '#9ca3af' }}>@{author.username}</div>
      </div>
    </div>
  ) : null

  // 封面图
  const coverBlock = detail.cover ? (
    <div style={sectionStyle}>
      <div style={labelStyle}>封面</div>
      <img src={detail.cover} alt="封面" style={{ maxWidth: '100%', maxHeight: 300, borderRadius: 10, objectFit: 'cover' }} />
    </div>
  ) : null

  // 标签
  const tagsBlock = detail.tags && detail.tags.length > 0 ? (
    <div style={sectionStyle}>
      <div style={labelStyle}>标签</div>
      <div>{detail.tags.map((t: string) => <span key={t} style={tagStyle}>{t}</span>)}</div>
    </div>
  ) : null

  // 帖子：渲染 Markdown
  if (contentType === 'post') {
    return (
      <div>
        {authorBlock}
        {coverBlock}
        {detail.excerpt && <div style={{ ...sectionStyle, padding: '10px 14px', background: '#fffbeb', borderRadius: 8, borderLeft: '3px solid #f59e0b', fontSize: 13, color: '#92400e' }}>{detail.excerpt}</div>}
        {tagsBlock}
        <div style={labelStyle}>正文内容</div>
        <div
          className="markdown-body"
          style={{ fontSize: 14, lineHeight: 1.7, color: '#1f2937' }}
          dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.contentMarkdown || '') }}
        />
      </div>
    )
  }

  // 视频
  if (contentType === 'video') {
    return (
      <div>
        {authorBlock}
        {coverBlock}
        {detail.playUrl && (
          <div style={sectionStyle}>
            <div style={labelStyle}>播放地址</div>
            <a href={detail.playUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.playUrl}</a>
          </div>
        )}
        {detail.duration && <div style={sectionStyle}><div style={labelStyle}>时长</div><div style={valueStyle}>{Math.floor(detail.duration / 60)}分{detail.duration % 60}秒</div></div>}
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div style={valueStyle}>{detail.description}</div></div>}
        {tagsBlock}
      </div>
    )
  }

  // 专栏
  if (contentType === 'column') {
    return (
      <div>
        {authorBlock}
        {coverBlock}
        <div style={sectionStyle}><div style={labelStyle}>定价</div><div style={valueStyle}>{detail.pricing === 'free' ? '免费' : `¥${detail.price}`}{detail.frequency ? ` / ${detail.frequency}` : ''}</div></div>
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div style={{ ...valueStyle, whiteSpace: 'pre-wrap' }}>{detail.description}</div></div>}
      </div>
    )
  }

  // 服务
  if (contentType === 'service') {
    return (
      <div>
        {authorBlock}
        {coverBlock}
        <div style={{ display: 'flex', gap: 20, marginBottom: 16 }}>
          {detail.category && <div><div style={labelStyle}>分类</div><div style={valueStyle}>{detail.category}</div></div>}
          <div><div style={labelStyle}>价格</div><div style={valueStyle}>¥{detail.price}</div></div>
        </div>
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>服务描述</div><div style={{ ...valueStyle, whiteSpace: 'pre-wrap' }}>{detail.description}</div></div>}
        {tagsBlock}
      </div>
    )
  }

  // Idea
  if (contentType === 'idea') {
    return (
      <div>
        {authorBlock}
        {detail.icon && <img src={detail.icon} alt="" style={{ width: 48, height: 48, borderRadius: 10, marginBottom: 12 }} />}
        {coverBlock}
        {detail.tagline && <div style={{ ...sectionStyle, fontSize: 15, color: '#6b7280', fontStyle: 'italic' }}>{detail.tagline}</div>}
        <div style={{ display: 'flex', gap: 20, marginBottom: 16, flexWrap: 'wrap' }}>
          {detail.category && <div><div style={labelStyle}>分类</div><div style={valueStyle}>{detail.category}</div></div>}
          {detail.sdk && <div><div style={labelStyle}>SDK</div><div style={valueStyle}>{detail.sdk}</div></div>}
        </div>
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {detail.introHeading && <div style={sectionStyle}><div style={labelStyle}>介绍标题</div><div style={valueStyle}>{detail.introHeading}</div></div>}
        {detail.introParagraphs?.length > 0 && <div style={sectionStyle}><div style={labelStyle}>介绍段落</div>{detail.introParagraphs.map((p: string, i: number) => <p key={i} style={{ fontSize: 13, color: '#374151', marginBottom: 6 }}>{p}</p>)}</div>}
        {detail.embedUrl && <div style={sectionStyle}><div style={labelStyle}>嵌入地址</div><a href={detail.embedUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.embedUrl}</a></div>}
        {detail.repoUrl && <div style={sectionStyle}><div style={labelStyle}>仓库地址</div><a href={detail.repoUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.repoUrl}</a></div>}
        {tagsBlock}
      </div>
    )
  }

  // 模型
  if (contentType === 'model') {
    return (
      <div>
        {authorBlock}
        <div style={{ display: 'flex', gap: 20, marginBottom: 16, flexWrap: 'wrap' }}>
          {detail.name && <div><div style={labelStyle}>模型名称</div><div style={valueStyle}>{detail.name}</div></div>}
          {detail.parameters && <div><div style={labelStyle}>参数量</div><div style={valueStyle}>{detail.parameters}</div></div>}
          {detail.context && <div><div style={labelStyle}>上下文窗口</div><div style={valueStyle}>{detail.context}</div></div>}
          {detail.modality && <div><div style={labelStyle}>模态</div><div style={valueStyle}>{detail.modality}</div></div>}
          {detail.license && <div><div style={labelStyle}>许可证</div><div style={valueStyle}>{detail.license}</div></div>}
        </div>
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {detail.repoUrl && <div style={sectionStyle}><div style={labelStyle}>仓库地址</div><a href={detail.repoUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.repoUrl}</a></div>}
        {tagsBlock}
      </div>
    )
  }

  // 数据集
  if (contentType === 'dataset') {
    return (
      <div>
        {authorBlock}
        <div style={{ display: 'flex', gap: 20, marginBottom: 16, flexWrap: 'wrap' }}>
          {detail.size && <div><div style={labelStyle}>大小</div><div style={valueStyle}>{detail.size}</div></div>}
          {detail.rows != null && <div><div style={labelStyle}>行数</div><div style={valueStyle}>{detail.rows.toLocaleString()}</div></div>}
          {detail.format && <div><div style={labelStyle}>格式</div><div style={valueStyle}>{detail.format}</div></div>}
          {detail.license && <div><div style={labelStyle}>许可证</div><div style={valueStyle}>{detail.license}</div></div>}
        </div>
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {detail.url && <div style={sectionStyle}><div style={labelStyle}>下载地址</div><a href={detail.url} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.url}</a></div>}
        {tagsBlock}
      </div>
    )
  }

  // Skill
  if (contentType === 'skill') {
    return (
      <div>
        {authorBlock}
        {detail.category && <div style={sectionStyle}><div style={labelStyle}>分类</div><div style={valueStyle}>{detail.category}</div></div>}
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {detail.prompt && <div style={sectionStyle}><div style={labelStyle}>Prompt</div><pre style={{ background: '#f3f4f6', padding: 14, borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap', overflowX: 'auto' }}>{detail.prompt}</pre></div>}
        {tagsBlock}
      </div>
    )
  }

  // MCP
  if (contentType === 'mcp') {
    return (
      <div>
        {authorBlock}
        {detail.slug && <div style={sectionStyle}><div style={labelStyle}>Slug</div><div style={valueStyle}>{detail.slug}</div></div>}
        {detail.url && <div style={sectionStyle}><div style={labelStyle}>服务地址</div><a href={detail.url} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.url}</a></div>}
        {detail.capabilities?.length > 0 && <div style={sectionStyle}><div style={labelStyle}>能力</div><div>{detail.capabilities.map((c: string) => <span key={c} style={tagStyle}>{c}</span>)}</div></div>}
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {tagsBlock}
      </div>
    )
  }

  // Tool
  if (contentType === 'tool') {
    return (
      <div>
        {authorBlock}
        {detail.icon && <img src={detail.icon} alt="" style={{ width: 48, height: 48, borderRadius: 10, marginBottom: 12 }} />}
        {coverBlock}
        {detail.tagline && <div style={{ ...sectionStyle, fontSize: 15, color: '#6b7280', fontStyle: 'italic' }}>{detail.tagline}</div>}
        <div style={{ display: 'flex', gap: 20, marginBottom: 16, flexWrap: 'wrap' }}>
          {detail.category && <div><div style={labelStyle}>分类</div><div style={valueStyle}>{detail.category}</div></div>}
          {detail.pricing && <div><div style={labelStyle}>定价</div><div style={valueStyle}>{detail.pricing}</div></div>}
        </div>
        {detail.url && <div style={sectionStyle}><div style={labelStyle}>工具地址</div><a href={detail.url} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', wordBreak: 'break-all' }}>{detail.url}</a></div>}
        {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div className="markdown-body" style={{ fontSize: 14, lineHeight: 1.7 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.description) }} /></div>}
        {detail.introHeading && <div style={sectionStyle}><div style={labelStyle}>介绍标题</div><div style={valueStyle}>{detail.introHeading}</div></div>}
        {detail.codeExample && <div style={sectionStyle}><div style={labelStyle}>代码示例</div><pre style={{ background: '#f3f4f6', padding: 14, borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap', overflowX: 'auto' }}>{detail.codeExample}</pre></div>}
        {tagsBlock}
      </div>
    )
  }

  // 通用 fallback
  return (
    <div>
      {authorBlock}
      {coverBlock}
      {detail.description && <div style={sectionStyle}><div style={labelStyle}>描述</div><div style={{ ...valueStyle, whiteSpace: 'pre-wrap' }}>{detail.description}</div></div>}
      {tagsBlock}
      <details style={{ marginTop: 16 }}>
        <summary style={{ fontSize: 12, color: '#9ca3af', cursor: 'pointer' }}>查看原始数据</summary>
        <pre style={{ fontSize: 11, background: '#f9fafb', padding: 12, borderRadius: 8, overflow: 'auto', maxHeight: 300 }}>{JSON.stringify(detail, null, 2)}</pre>
      </details>
    </div>
  )
}

function ContentTypeBadge({ type }: { type: string }) {
  const color = REVIEW_CONTENT_TYPE_COLOR[type] || '#6b7280'
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '1px 7px', borderRadius: 10, fontSize: 11, fontWeight: 600,
      background: color + '18', color, border: `1px solid ${color}30`,
    }}>
      {CONTENT_TYPE_LABEL[type] || type}
    </span>
  )
}

function ContentReview({ session }: { session: AdminSession }) {
  const [typeTab, setTypeTab] = useState<string>('all')
  const [statusTab, setStatusTab] = useState<string>('pending')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ReviewQueueResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // 预览相关
  const [previewItem, setPreviewItem] = useState<ReviewQueueItem | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewDetail, setPreviewDetail] = useState<Record<string, any> | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  async function openPreview(item: ReviewQueueItem) {
    setPreviewItem(item)
    setPreviewOpen(true)
    setPreviewDetail(null)
    setPreviewLoading(true)
    try {
      const detail = await getReviewPreview(session, item.contentType, item.id)
      setPreviewDetail(detail)
    } catch (e: any) {
      setPreviewDetail({ _error: e?.message || '加载失败' })
    } finally {
      setPreviewLoading(false)
    }
  }

  // 审核操作相关
  const [reviewTarget, setReviewTarget] = useState<ReviewQueueItem | null>(null)
  const [reviewAction, setReviewAction] = useState<'approve' | 'suggest' | 'reject' | null>(null)
  const [reviewNote, setReviewNote] = useState('')
  const [reviewLoading, setReviewLoading] = useState(false)
  const [toast, setToast] = useState('')

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await getReviewQueue(session, {
        type: typeTab === 'all' ? undefined : typeTab,
        status: statusTab,
        page,
        limit: 20,
        keyword: keyword.trim() || undefined,
      })
      setData(res)
    } catch (e: any) {
      setError(e.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [typeTab, statusTab, page])

  // 实时同步：监听社区新内容提交事件，自动刷新审核队列
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.type === 'content.submitted') {
        load()
      }
    }
    window.addEventListener('admin:content-sync', handler)
    return () => window.removeEventListener('admin:content-sync', handler)
  })

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    load()
  }

  const openReview = (item: ReviewQueueItem, action: 'approve' | 'suggest' | 'reject') => {
    setReviewTarget(item)
    setReviewAction(action)
    setReviewNote('')
  }

  const confirmReview = async () => {
    if (!reviewTarget || !reviewAction) return
    if ((reviewAction === 'suggest' || reviewAction === 'reject') && !reviewNote.trim()) {
      showToast('请填写审核意见/原因')
      return
    }
    setReviewLoading(true)
    try {
      await submitReview(session, reviewTarget.contentType, reviewTarget.id, reviewAction, reviewNote.trim() || undefined)
      const actionLabel = reviewAction === 'approve' ? '审核通过' : reviewAction === 'suggest' ? '已发送建议' : '已拒绝'
      showToast(`✅ ${actionLabel}：${reviewTarget.title}`)
      setReviewTarget(null)
      setReviewAction(null)
      load()
    } catch (e: any) {
      showToast('❌ ' + (e.message || '操作失败'))
    } finally {
      setReviewLoading(false)
    }
  }


  return (
    <div style={{ padding: '0 0 40px' }}>
      {/* 页头 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>📝 内容审核</h2>
        {data?.stats && (
          <span style={{ fontSize: 13, color: '#6b7280', background: '#f3f4f6', padding: '3px 10px', borderRadius: 20 }}>
            待审核 {data.stats.total} 件
            {data.stats.post > 0 && ` · 帖子 ${data.stats.post}`}
            {data.stats.video > 0 && ` · 视频 ${data.stats.video}`}
            {data.stats.column > 0 && ` · 专栏 ${data.stats.column}`}
            {data.stats.service > 0 && ` · 服务 ${data.stats.service}`}
          </span>
        )}
      </div>

      {/* 内容类型 Tab */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 12, borderBottom: '1px solid #e5e7eb', paddingBottom: 0 }}>
        {REVIEW_TYPE_TABS.map(t => (
          <button key={t.key} onClick={() => { setTypeTab(t.key); setPage(1) }}
            style={{
              padding: '8px 16px', border: 'none', background: 'none', cursor: 'pointer',
              fontSize: 14, fontWeight: typeTab === t.key ? 700 : 400,
              color: typeTab === t.key ? '#c2410c' : '#6b7280',
              borderBottom: typeTab === t.key ? '2px solid #c2410c' : '2px solid transparent',
              marginBottom: -1,
            }}>
            {t.label}
            {t.key !== 'all' && data?.stats && (
              <span style={{ marginLeft: 4, fontSize: 11, background: '#fee2e2', color: '#ef4444', borderRadius: 10, padding: '1px 6px' }}>
                {data.stats[t.key as keyof typeof data.stats]}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 审核状态 Tab + 搜索 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 4 }}>
          {REVIEW_STATUS_TABS_NEW.map(t => (
            <button key={t.key} onClick={() => { setStatusTab(t.key); setPage(1) }}
              style={{
                padding: '5px 14px', border: `1px solid ${statusTab === t.key ? t.color : '#e5e7eb'}`,
                borderRadius: 20, background: statusTab === t.key ? t.color + '15' : '#fff',
                color: statusTab === t.key ? t.color : '#6b7280',
                cursor: 'pointer', fontSize: 13, fontWeight: statusTab === t.key ? 600 : 400,
              }}>
              {t.label}
            </button>
          ))}
        </div>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
          <input value={keyword} onChange={e => setKeyword(e.target.value)}
            placeholder="搜索标题..."
            style={{ padding: '6px 12px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 13, width: 200 }} />
          <button type="submit" style={{ padding: '6px 14px', background: '#c2410c', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>搜索</button>
          <button type="button" onClick={() => { setKeyword(''); setPage(1); load() }}
            style={{ padding: '6px 12px', background: '#f3f4f6', color: '#6b7280', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>刷新</button>
        </form>
      </div>

      {/* 内容列表 */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#9ca3af' }}>加载中...</div>
      ) : error ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#ef4444' }}>{error}</div>
      ) : !data?.items.length ? (
        <div style={{ textAlign: 'center', padding: 60, color: '#9ca3af' }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🎉</div>
          <div>暂无{REVIEW_STATUS_TABS_NEW.find(t => t.key === statusTab)?.label || ''}的内容</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {data.items.map(item => (
            <div key={`${item.contentType}-${item.id}`} style={{
              background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12,
              padding: '14px 18px', display: 'flex', gap: 14, alignItems: 'flex-start',
            }}>
              {/* 封面图 */}
              {item.cover ? (
                <img src={item.cover} alt="" style={{ width: 80, height: 54, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
              ) : (
                <div style={{ width: 80, height: 54, background: '#f3f4f6', borderRadius: 8, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>
                  {item.contentType === 'video' ? '🎥' : item.contentType === 'column' ? '📚' : item.contentType === 'service' ? '🛠' : '📝'}
                </div>
              )}

              {/* 主信息 */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                  <ContentTypeBadge type={item.contentType} />
                  <ReviewStatusBadgeNew status={item.reviewStatus} />
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#111' }}>{item.title}</span>
                </div>
                <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.excerpt || item.description || '暂无摘要'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, color: '#9ca3af' }}>
                  <span>
                    <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#e5e7eb', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginRight: 4, fontSize: 10 }}>
                      {item.author.nickname?.[0] || item.author.username[0]}
                    </span>
                    {item.author.nickname || item.author.username}
                  </span>
                  <span>提交于 {new Date(item.createdAt).toLocaleDateString('zh-CN')}</span>
                  {item.tags && item.tags.length > 0 && (
                    <span style={{ display: 'flex', gap: 4 }}>
                      {item.tags.slice(0, 3).map(tag => (
                        <span key={tag} style={{ background: '#f3f4f6', padding: '1px 6px', borderRadius: 8, fontSize: 11 }}>{tag}</span>
                      ))}
                    </span>
                  )}
                  {item.reviewNote && (
                    <span style={{ color: '#f59e0b', background: '#fffbeb', padding: '1px 8px', borderRadius: 8, border: '1px solid #fde68a' }}>
                      💡 {item.reviewNote}
                    </span>
                  )}
                </div>
              </div>

              {/* 操作按钮 */}
              <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
                <button onClick={() => openPreview(item)}
                  style={{ padding: '5px 12px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#374151' }}>
                  👁 预览
                </button>
                {item.reviewStatus === 'pending' || item.reviewStatus === 'suggested' ? (
                  <>
                    <button onClick={() => openReview(item, 'approve')}
                      style={{ padding: '5px 12px', background: '#d1fae5', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#065f46', fontWeight: 600 }}>
                      ✅ 通过
                    </button>
                    <button onClick={() => openReview(item, 'suggest')}
                      style={{ padding: '5px 12px', background: '#dbeafe', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#1e40af', fontWeight: 600 }}>
                      💡 建议
                    </button>
                    <button onClick={() => openReview(item, 'reject')}
                      style={{ padding: '5px 12px', background: '#fee2e2', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#991b1b', fontWeight: 600 }}>
                      ❌ 不通过
                    </button>
                  </>
                ) : item.reviewStatus === 'approved' ? (
                  <button onClick={() => openReview(item, 'reject')}
                    style={{ padding: '5px 12px', background: '#fee2e2', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#991b1b' }}>
                    下架
                  </button>
                ) : item.reviewStatus === 'rejected' ? (
                  <button onClick={() => openReview(item, 'approve')}
                    style={{ padding: '5px 12px', background: '#d1fae5', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 12, color: '#065f46' }}>
                    重新审核
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 分页 */}
      {data && (data.items.length > 0 || page > 1) && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 24 }}>
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
            style={{ padding: '6px 16px', border: '1px solid #e5e7eb', borderRadius: 8, background: '#fff', cursor: page === 1 ? 'not-allowed' : 'pointer', color: page === 1 ? '#9ca3af' : '#374151' }}>
            上一页
          </button>
          <span style={{ padding: '6px 12px', fontSize: 13, color: '#6b7280' }}>第 {page} 页</span>
          <button disabled={!data.hasMore && data.items.length < 20} onClick={() => setPage(p => p + 1)}
            style={{ padding: '6px 16px', border: '1px solid #e5e7eb', borderRadius: 8, background: '#fff', cursor: (!data.hasMore && data.items.length < 20) ? 'not-allowed' : 'pointer', color: (!data.hasMore && data.items.length < 20) ? '#9ca3af' : '#374151' }}>
            下一页
          </button>
        </div>
      )}

      {/* 内容预览弹窗 */}
      {previewOpen && previewItem && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9000,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }} onClick={() => setPreviewOpen(false)}>
          <div style={{
            background: '#fff', borderRadius: 16, width: '90vw', maxWidth: 900, maxHeight: '90vh',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          }} onClick={e => e.stopPropagation()}>
            {/* 弹窗头部 */}
            <div style={{
              background: '#1f2937', color: '#fff', padding: '12px 20px',
              display: 'flex', alignItems: 'center', gap: 12, borderRadius: '16px 16px 0 0',
            }}>
              <ContentTypeBadge type={previewItem.contentType} />
              <span style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{previewItem.title}</span>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>审核预览</span>
              <button onClick={() => setPreviewOpen(false)}
                style={{ background: 'none', border: 'none', color: '#9ca3af', cursor: 'pointer', fontSize: 20, lineHeight: 1 }}>✕</button>
            </div>
            {/* 内容区域 */}
            <div style={{ flex: 1, overflow: 'auto', padding: '24px 28px' }}>
              {previewLoading && <div style={{ textAlign: 'center', padding: 40, color: '#9ca3af' }}>加载中...</div>}
              {previewDetail?._error && <div style={{ textAlign: 'center', padding: 40, color: '#ef4444' }}>加载失败: {previewDetail._error}</div>}
              {previewDetail && !previewDetail._error && (
                <ReviewPreviewContent detail={previewDetail} contentType={previewItem.contentType} />
              )}
            </div>
            {/* 弹窗底部快捷操作 */}
            {(previewItem.reviewStatus === 'pending' || previewItem.reviewStatus === 'suggested') && (
              <div style={{
                borderTop: '1px solid #e5e7eb', padding: '12px 20px',
                display: 'flex', gap: 10, justifyContent: 'flex-end',
              }}>
                <button onClick={() => { setPreviewOpen(false); openReview(previewItem, 'approve') }}
                  style={{ padding: '7px 20px', background: '#10b981', border: 'none', borderRadius: 8, color: '#fff', cursor: 'pointer', fontWeight: 600 }}>
                  ✅ 审核通过
                </button>
                <button onClick={() => { setPreviewOpen(false); openReview(previewItem, 'suggest') }}
                  style={{ padding: '7px 20px', background: '#3b82f6', border: 'none', borderRadius: 8, color: '#fff', cursor: 'pointer', fontWeight: 600 }}>
                  💡 发送建议
                </button>
                <button onClick={() => { setPreviewOpen(false); openReview(previewItem, 'reject') }}
                  style={{ padding: '7px 20px', background: '#ef4444', border: 'none', borderRadius: 8, color: '#fff', cursor: 'pointer', fontWeight: 600 }}>
                  ❌ 不通过
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 审核确认弹窗 */}
      {reviewTarget && reviewAction && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9100, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 28, width: 480, maxWidth: '90vw', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>
              {reviewAction === 'approve' ? '✅ 确认审核通过' : reviewAction === 'suggest' ? '💡 发送审核建议' : '❌ 确认不通过'}
            </h3>
            <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 16 }}>
              <ContentTypeBadge type={reviewTarget.contentType} />
              <span style={{ marginLeft: 8 }}>{reviewTarget.title}</span>
            </div>

            {reviewAction === 'approve' ? (
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: 14, marginBottom: 16, fontSize: 13, color: '#166534' }}>
                内容将立即公开发布，并通知作者审核通过。
              </div>
            ) : (
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 6 }}>
                  {reviewAction === 'suggest' ? '建议内容（将发送给作者）*' : '不通过原因（将发送给作者）*'}
                </label>
                <textarea
                  value={reviewNote}
                  onChange={e => setReviewNote(e.target.value)}
                  placeholder={reviewAction === 'suggest' ? '请输入建议内容，作者可选择直接发布或修改后重新提交...' : '请输入不通过的具体原因...'}
                  rows={4}
                  style={{ width: '100%', padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: 10, fontSize: 13, resize: 'vertical', boxSizing: 'border-box' }}
                />
              </div>
            )}

            {reviewAction === 'suggest' && (
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 12, color: '#1e40af' }}>
                💡 作者收到建议后，可选择「直接发布」或「修改后重新提交」。
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => { setReviewTarget(null); setReviewAction(null) }}
                style={{ padding: '8px 20px', background: '#f3f4f6', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 14 }}>
                取消
              </button>
              <button onClick={confirmReview} disabled={reviewLoading}
                style={{
                  padding: '8px 24px', border: 'none', borderRadius: 8, cursor: reviewLoading ? 'not-allowed' : 'pointer',
                  fontSize: 14, fontWeight: 600, color: '#fff',
                  background: reviewAction === 'approve' ? '#10b981' : reviewAction === 'suggest' ? '#3b82f6' : '#ef4444',
                  opacity: reviewLoading ? 0.7 : 1,
                }}>
                {reviewLoading ? '处理中...' : '确认提交'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast 提示 */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
          background: '#1f2937', color: '#fff', padding: '10px 24px', borderRadius: 24,
          fontSize: 14, zIndex: 9999, boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
        }}>
          {toast}
        </div>
      )}
    </div>
  )
}

function ContentAudit({ session }: { session: AdminSession }) {
  const [tab, setTab] = useState<ContentTab>('all')
  const [statusFilter, setStatusFilter] = useState<ContentStatusFilter>('normal')
  const [keyword, setKeyword] = useState('')
  const [keywordInput, setKeywordInput] = useState('')
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [actionLoading, setActionLoading] = useState(false)
  const [showReportPanel, setShowReportPanel] = useState(false)
  const [reportMode, setReportMode] = useState<'takedown' | 'reply' | null>(null)
  const [reportText, setReportText] = useState('')
  const [reportsMap, setReportsMap] = useState<Record<string, AdminReportSummary>>({})

  // 拉取多个源的内容
  const wantPosts = tab === 'all' || tab === 'post'
  const wantServices = tab === 'all' || tab === 'service'
  const wantIdeas = tab === 'all' || tab === 'idea'

  // 后端 status 参数映射：
  // - normal / reported：拉取「已发布且在线」的内容（被举报状态由前端 reportsMap 进一步过滤）
  // - removed：帖子用 'removed'，资源用 'paused'，服务用 'paused'，Idea 不区分
  const postsStatusParam = statusFilter === 'removed' ? 'removed' : 'published'
  const resourcesStatusParam = statusFilter === 'removed' ? 'paused' : 'published'
  const servicesStatusParam = statusFilter === 'removed' ? 'paused' : 'active'

  const postsApi = useApi(
    () => wantPosts
      ? getPosts(session, { pageSize: 60, status: postsStatusParam, query: keyword || undefined })
      : Promise.resolve({ items: [], total: 0 } as any),
    [session, tab, keyword, statusFilter],
  )
  const resourcesApi = useApi(
    () => (tab === 'all' || ['video', 'model', 'dataset', 'skill', 'mcp'].includes(tab))
      ? getResources(session, { pageSize: 60, type: tab === 'all' ? 'all' : tab, status: resourcesStatusParam })
      : Promise.resolve({ items: [], total: 0 } as any),
    [session, tab, statusFilter],
  )
  const servicesApi = useApi(
    () => wantServices
      ? getServices(session, { pageSize: 60, status: servicesStatusParam })
      : Promise.resolve({ items: [], total: 0 } as any),
    [session, tab, statusFilter],
  )
  const ideasApi = useApi(
    () => wantIdeas
      ? getIdeas(session, { pageSize: 60, status: 'all' })
      : Promise.resolve({ items: [], total: 0 } as any),
    [session, tab, statusFilter],
  )

  const loading = postsApi.loading || resourcesApi.loading || servicesApi.loading || ideasApi.loading

  const reloadAll = useCallback(() => {
    postsApi.reload()
    resourcesApi.reload()
    servicesApi.reload()
    ideasApi.reload()
  }, [postsApi, resourcesApi, servicesApi, ideasApi])

  // 汇总为统一数据源
  const merged = useMemo(() => {
    const list: any[] = []
    const pushAll = (items: any[] | undefined, defaultType: string) => {
      if (!Array.isArray(items)) return
      for (const x of items) {
        // 公告由管理员独立管理，不应出现在内容审核列表（双重保险）
        const rawType = (x?.type || '').toString().toUpperCase()
        if (rawType === 'ANNOUNCEMENT') continue
        const sourceType = inferSourceType(x, defaultType as ContentTab)
        if (tab !== 'all') {
          // 手动过滤：防止接口返回了他类
          if (sourceType !== tab) continue
        }
        list.push({ ...x, sourceType })
      }
    }
    if (wantPosts) pushAll(postsApi.data?.items, 'post')
    if (resourcesApi.data?.items) {
      // resourcesApi 只在需要时包含资源类型
      pushAll(resourcesApi.data.items, tab === 'all' ? 'model' : tab)
    }
    if (wantServices) pushAll(servicesApi.data?.items, 'service')
    if (wantIdeas) pushAll(ideasApi.data?.items, 'idea')
    return list
  }, [tab, wantPosts, wantServices, wantIdeas, postsApi.data, resourcesApi.data, servicesApi.data, ideasApi.data])

  // 加载举报汇总（被举报置顶）
  useEffect(() => {
    let alive = true
    if (!merged.length) { setReportsMap({}); return }
    const targets = merged
      .filter((x) => x.sourceType !== 'tool') // 举报 enum 中不含 tool
      .map((x) => ({ targetType: x.sourceType, targetId: x.id }))
    lookupReports(session, targets)
      .then((r) => { if (alive) setReportsMap(r.reports || {}) })
      .catch(() => { if (alive) setReportsMap({}) })
    return () => { alive = false }
  }, [session, merged])

  // 商业排序：被举报置顶 → 其他按 updatedAt/createdAt 递减
  // statusFilter='reported' 时进一步过滤仅保留有活跃举报的项目
  const sortedItems = useMemo(() => {
    const reportKey = (x: any) => `${x.sourceType}:${x.id}`
    const reportCount = (x: any) => reportsMap[reportKey(x)]?.count || 0
    const lower = keyword.trim().toLowerCase()
    return [...merged]
      .filter((x) => {
        if (statusFilter === 'reported' && reportCount(x) === 0) return false
        if (!lower) return true
        const title = (x.title || x.name || x.displayName || '').toLowerCase()
        const author = (x.author?.nickname || x.author?.username || '').toLowerCase()
        return title.includes(lower) || author.includes(lower)
      })
      .sort((a, b) => {
        const ra = reportCount(a)
        const rb = reportCount(b)
        if (ra !== rb) return rb - ra
        const ta = new Date(a.updatedAt || a.createdAt || 0).getTime()
        const tb = new Date(b.updatedAt || b.createdAt || 0).getTime()
        return tb - ta
      })
  }, [merged, keyword, reportsMap, statusFilter])

  const selected = useMemo(() => {
    if (!sortedItems.length) return null
    const found = sortedItems.find((x) => `${x.sourceType}:${x.id}` === selectedKey)
    return found || sortedItems[0]
  }, [sortedItems, selectedKey])

  const selectedReport = selected ? reportsMap[`${selected.sourceType}:${selected.id}`] : null

  // 推荐/取消推荐仅帖子下架中可用；其他资源也可用 reviewResource feature，但后端现未实现。这里限制为帖子。
  const supportFeature = (it: any) => it?.sourceType === 'post'

  const onToggleFeature = async (it: any) => {
    if (!it) return
    setActionLoading(true)
    try {
      const next = it.featured ? 'unfeature' : 'feature'
      await reviewPost(session, it.id, next, next === 'feature' ? '编辑推荐' : '取消推荐')
      showToast(next === 'feature' ? '已推荐' : '已取消推荐')
      reloadAll()
    } catch (e: any) {
      showToast(e?.message || '操作失败')
    } finally {
      setActionLoading(false)
    }
  }

  const onSubmitReport = async () => {
    if (!selected) return
    const text = reportText.trim()
    if (!text) { showToast(reportMode === 'takedown' ? '请填写下架原因' : '请填写回复内容'); return }
    setActionLoading(true)
    try {
      if (reportMode === 'takedown') {
        const res = await takedownContent(session, {
          sourceType: selected.sourceType,
          sourceId: selected.id,
          reason: text,
          reportIds: selectedReport?.reportIds,
        })
        showToast(`已下架。通知作者${res.notifiedAuthor ? '×1' : '×0'}，举报者×${res.notifiedReporters}`)
      } else if (reportMode === 'reply') {
        const res = await replyReporters(session, {
          sourceType: selected.sourceType,
          sourceId: selected.id,
          message: text,
          reportIds: selectedReport?.reportIds,
          markStatus: 'dismiss', // 认为举报不成立，回复后举报标记从列表消失
        })
        showToast(`已回复举报者 × ${res.notified}，内容恢复为正常`)
      }
      setReportMode(null); setReportText(''); setShowReportPanel(false)
      reloadAll()
    } catch (e: any) {
      showToast(e?.message || '操作失败')
    } finally {
      setActionLoading(false)
    }
  }

  // 恢复上架：仅「已下架」状态过滤下可用
  const onRestore = async (it: any) => {
    if (!it) return
    if (!window.confirm(`确认恢复《${it.title || it.name || it.displayName || ''}》上架？`)) return
    setActionLoading(true)
    try {
      const res = await restoreContent(session, { sourceType: it.sourceType, sourceId: it.id })
      showToast(`已恢复上架，通知作者 × ${res.notifiedAuthor}`)
      reloadAll()
      setSelectedKey('')
    } catch (e: any) {
      showToast(e?.message || '操作失败')
    } finally {
      setActionLoading(false)
    }
  }

  // 预览区
  const renderPreview = () => {
    if (!selected) return <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>请从左侧选择内容</div>
    const m = extractMetrics(selected)
    const rs = (selected.reviewStatus || selected.status || 'pending').toString().toLowerCase()
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 999, background: '#f1f5f9', color: '#475569' }}>{CONTENT_TYPE_LABEL[selected.sourceType] || selected.sourceType}</span>
              {selectedReport && selectedReport.count > 0 && (
                <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c', fontWeight: 600 }}>被举报 × {selectedReport.count}</span>
              )}
              <ReviewStatusBadge status={rs === 'published' ? 'approved' : rs} />
            </div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#111827', marginTop: 6 }}>
              {selected.title || selected.name || selected.displayName || '无标题'}
            </div>
            <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>
              {selected.author?.nickname || selected.author?.username || '-'}
              {selected.createdAt && ` · 创建于 ${formatTime(selected.createdAt)}`}
              {selected.updatedAt && ` · 更新于 ${formatTime(selected.updatedAt)}`}
            </div>
          </div>
        </div>

        {/* 指标卡 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 6, padding: 10, background: '#f8fafc', borderRadius: 8 }}>
          <MetricCell label="阅读" value={m.views} />
          <MetricCell label="点赞" value={m.likes} />
          <MetricCell label="收藏" value={m.collects} />
          <MetricCell label="打赏" value={m.rewards} />
          <MetricCell label="评论" value={m.comments} />
        </div>

        {/* 主预览 */}
        {selected.sourceType === 'post'
          ? <LivePreview item={selected} itemId={selected.id} fetchDetail={(id) => getPostDetail(session, id)} />
          : <ResourcePreviewPanel item={selected} />
        }

        {/* 举报详情 */}
        {selectedReport && selectedReport.count > 0 && (
          <div style={{ padding: 12, borderRadius: 8, border: '1px solid #fecaca', background: '#fff7f7' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#b91c1c', marginBottom: 6 }}>
              举报详情（共 {selectedReport.count} 条 · 最新状态：{selectedReport.latestStatus}）
            </div>
            <div style={{ fontSize: 12, color: '#7f1d1d', lineHeight: 1.6 }}>
              最新举报原因：{selectedReport.latestReason || '未填写'}
            </div>
            {selectedReport.reporters?.length > 0 && (
              <div style={{ fontSize: 11, color: '#9f1239', marginTop: 6 }}>
                举报者：{selectedReport.reporters.map((r) => r.nickname || r.username || r.id).slice(0, 5).join(', ')}
                {selectedReport.reporters.length > 5 ? ` 等 ${selectedReport.reporters.length} 人` : ''}
              </div>
            )}
          </div>
        )}

        {/* 下方操作区 */}
        <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 12, marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {statusFilter === 'removed' ? (
            <button
              className="btn btn-sm"
              style={{ background: '#10b981', color: '#fff', borderColor: '#10b981' }}
              onClick={() => onRestore(selected)}
              disabled={actionLoading}
            >恢复上架</button>
          ) : (
            <>
              {supportFeature(selected) && (
                selected.featured
                  ? <button className="btn btn-sm" onClick={() => onToggleFeature(selected)} disabled={actionLoading}>取消推荐</button>
                  : <button className="btn btn-sm btn-p" onClick={() => onToggleFeature(selected)} disabled={actionLoading}>设为推荐</button>
              )}
              <button
                className="btn btn-sm"
                style={{ background: selectedReport?.count ? '#dc2626' : '#fef2f2', color: selectedReport?.count ? '#fff' : '#dc2626', borderColor: selectedReport?.count ? '#dc2626' : 'rgba(239,68,68,0.2)' }}
                onClick={() => { setShowReportPanel(true); setReportMode('takedown'); setReportText('') }}
              >处理举报 / 下架</button>
            </>
          )}
        </div>

        {/* 下架 / 回复表单 */}
        {showReportPanel && (
          <div style={{ padding: 12, borderRadius: 8, border: '1px solid #fca5a5', background: '#fef2f2' }}>
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <button className={`btn btn-xs ${reportMode === 'takedown' ? 'btn-p' : ''}`} onClick={() => setReportMode('takedown')}>下架（通知作者{selectedReport?.count ? ' + 举报者' : ''}）</button>
              <button className={`btn btn-xs ${reportMode === 'reply' ? 'btn-p' : ''}`} onClick={() => setReportMode('reply')} disabled={!selectedReport?.count}>仅回复举报者</button>
              <button className="btn btn-xs" style={{ marginLeft: 'auto' }} onClick={() => { setShowReportPanel(false); setReportMode(null); setReportText('') }}>取消</button>
            </div>
            <div style={{ fontSize: 11, color: '#7f1d1d', marginBottom: 6 }}>
              {reportMode === 'takedown'
                ? `下架后内容将从社区下线；会通知作者${selectedReport?.count ? '并同步通知所有举报者' : ''}。下架原因必填。`
                : '仅以站内信形式回复举报者，不下架内容。'}
            </div>
            <textarea
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              rows={3}
              placeholder={reportMode === 'takedown' ? '请输入下架原因，如：违反社区公约、侵权、不实信息…' : '请输入需发送给举报者的回复内容'}
              style={{ width: '100%', padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #fca5a5', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                className="btn btn-xs"
                style={{ background: reportMode === 'takedown' ? '#dc2626' : '#2563eb', color: '#fff' }}
                onClick={onSubmitReport}
                disabled={actionLoading || !reportMode}
              >{reportMode === 'takedown' ? '确认下架' : '发送回复'}</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 顶部 Tab 栏 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 4, padding: '4px', background: '#f1f5f9', borderRadius: 999, flexWrap: 'wrap' }}>
          {CONTENT_TABS.map(t => (
            <button
              key={t.key}
              onClick={() => { setTab(t.key); setSelectedKey('') }}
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
        <input
          value={keywordInput}
          onChange={(e) => setKeywordInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') setKeyword(keywordInput.trim()) }}
          placeholder="搜索标题 / 作者"
          style={{ marginLeft: 8, padding: '6px 10px', fontSize: 12, border: '1px solid #e2e8f0', borderRadius: 6, minWidth: 200 }}
        />
        <button className="btn btn-xs" onClick={() => setKeyword(keywordInput.trim())}>搜索</button>
        <button className="btn btn-xs" onClick={reloadAll} style={{ marginLeft: 'auto' }}>刷新</button>
      </div>

      {/* 状态过滤：正常 / 被举报 / 已下架 */}
      <div style={{ display: 'flex', gap: 4, padding: '3px', background: '#f8fafc', borderRadius: 8, alignSelf: 'flex-start', border: '1px solid #e2e8f0' }}>
        {CONTENT_STATUS_TABS.map(s => {
          const active = statusFilter === s.key
          const palette = s.key === 'reported'
            ? { fg: '#b91c1c', bg: '#fee2e2' }
            : s.key === 'removed'
              ? { fg: '#475569', bg: '#e2e8f0' }
              : { fg: '#0f766e', bg: '#ccfbf1' }
          return (
            <button
              key={s.key}
              title={s.hint}
              onClick={() => { setStatusFilter(s.key); setSelectedKey(''); setShowReportPanel(false) }}
              style={{
                padding: '4px 12px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: active ? 600 : 400,
                background: active ? palette.bg : 'transparent',
                color: active ? palette.fg : '#64748b',
                transition: 'all 0.15s',
              }}
            >{s.label}</button>
          )
        })}
      </div>

      {loading ? <Loading /> : (
        <div className="admin-split">
          {/* 左侧列表 */}
          <div className="admin-select-list" style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 220px)' }}>
            {sortedItems.length === 0 && <Empty text="暂无内容" />}
            {sortedItems.map((item) => {
              const key = `${item.sourceType}:${item.id}`
              const m = extractMetrics(item)
              const rep = reportsMap[key]
              const rs = (item.reviewStatus || item.status || 'pending').toString().toLowerCase()
              const isActive = (selectedKey || `${sortedItems[0].sourceType}:${sortedItems[0].id}`) === key
              const reported = rep && rep.count > 0
              return (
                <div
                  key={key}
                  className={`admin-select-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSelectedKey(key)}
                  style={{
                    borderLeft: reported
                      ? '3px solid #dc2626'
                      : statusFilter === 'removed' ? '3px solid #94a3b8'
                      : (rs === 'approved' || rs === 'published') ? '3px solid #10b981'
                      : '3px solid #cbd5e1',
                    background: reported
                      ? '#fff7f7'
                      : statusFilter === 'removed' ? '#f8fafc'
                      : undefined,
                    opacity: statusFilter === 'removed' ? 0.92 : 1,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#4338ca' }}>{CONTENT_TYPE_LABEL[item.sourceType] || item.sourceType}</span>
                        {reported && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c', fontWeight: 600 }}>被举报 × {rep.count}</span>}
                        {item.featured && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 600 }}>推荐</span>}
                      </div>
                      <strong style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title || item.name || item.displayName || '无标题'}
                      </strong>
                      <span style={{ fontSize: 11, color: '#6b7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.author?.nickname || item.author?.username || '-'}
                        {item.createdAt ? ` · ${formatTime(item.createdAt)}` : ''}
                      </span>
                      <span style={{ fontSize: 10.5, color: '#94a3b8', display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                        <span>阅 {m.views}</span>
                        <span>赞 {m.likes}</span>
                        <span>藏 {m.collects}</span>
                        <span>赏 {m.rewards}</span>
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end', flexShrink: 0 }}>
                      {statusFilter === 'removed'
                        ? <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 999, background: '#e2e8f0', color: '#475569', fontWeight: 600 }}>已下架</span>
                        : <ReviewStatusBadge status={rs === 'published' ? 'approved' : rs} />
                      }
                      {statusFilter === 'removed' ? (
                        <button
                          className="btn btn-xs"
                          style={{ background: '#10b981', color: '#fff', borderColor: '#10b981' }}
                          onClick={(e) => { e.stopPropagation(); onRestore(item) }}
                          disabled={actionLoading}
                        >恢复上架</button>
                      ) : supportFeature(item) ? (
                        <button
                          className="btn btn-xs"
                          style={{ background: item.featured ? '#fef3c7' : '#fff', color: item.featured ? '#92400e' : '#475569', borderColor: item.featured ? '#fcd34d' : '#e2e8f0' }}
                          onClick={(e) => { e.stopPropagation(); onToggleFeature(item) }}
                          disabled={actionLoading}
                        >{item.featured ? '取消推荐' : '推荐'}</button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* 右侧预览区 */}
          <div className="admin-preview" style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 220px)' }}>
            {renderPreview()}
          </div>
        </div>
      )}
    </div>
  )
}

function MetricCell({ label, value }: { label: string; value: number | string }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{value ?? 0}</div>
      <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{label}</div>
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
   产品配置 · 模型市场管理（API 模型市场，完整 CRUD + 前台同款预览）
   ============================================================ */

/** 状态徽章 */
function MarketModelStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; bg: string; color: string }> = {
    connected: { label: '已接入', bg: '#dcfce7', color: '#16a34a' },
    available: { label: '可用', bg: '#dbeafe', color: '#1d4ed8' },
    preview: { label: '预览', bg: '#fef3c7', color: '#b45309' },
    offline: { label: '已下架', bg: '#f3f4f6', color: '#6b7280' },
  }
  const s = map[status] || { label: status, bg: '#f3f4f6', color: '#374151' }
  return <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: s.bg, color: s.color }}>{s.label}</span>
}

/** 星级评分显示 */
function StarRating({ value }: { value: number }) {
  return (
    <span style={{ color: '#f59e0b', fontSize: 13 }}>
      {'★'.repeat(Math.round(value))}{'☆'.repeat(5 - Math.round(value))}
      <span style={{ color: '#6b7280', fontSize: 11, marginLeft: 4 }}>{value.toFixed(1)}</span>
    </span>
  )
}

/** 与前台完全一致的模型卡片预览 */
function MarketModelPreview({
  model,
  session,
  onUpdated,
}: {
  model: AdminMarketModel
  session: AdminSession
  onUpdated?: (updated: AdminMarketModel) => void
}) {
  /* ── 内联编辑状态 ── */
  const [editingField, setEditingField] = useState<string | null>(null)
  const [draft, setDraft] = useState<string>('')
  const [saving, setSaving] = useState(false)

  function startEdit(field: string, currentValue: string) {
    setEditingField(field)
    setDraft(currentValue)
  }

  async function commitEdit(field: string) {
    if (!session) return
    setSaving(true)
    try {
      let payload: Partial<AdminMarketModel>
      if (field.startsWith('communityReview.')) {
        // 子字段更新：合并到 communityReview 对象
        const subKey = field.replace('communityReview.', '') as 'author' | 'content' | 'ageLabel'
        const existing = (model.communityReview as Record<string, string> | null) || {}
        payload = { communityReview: { ...existing, [subKey]: draft } as any }
      } else if (field === 'rating' || field === 'ratingCount' || field === 'sortOrder') {
        payload = { [field]: Number(draft) } as any
      } else {
        payload = { [field]: draft } as any
      }
      const updated = await updateMarketModel(session, model.id, payload)
      onUpdated?.(updated)
      showToast('已保存')
    } catch (e: any) {
      showToast(e.message || '保存失败')
    } finally {
      setSaving(false)
      setEditingField(null)
    }
  }

  function cancelEdit() { setEditingField(null) }

  /* 内联可编辑值渲染 */
  function EditableValue({
    field, value, placeholder = '点击编辑', multiline = false,
    style,
  }: {
    field: string
    value: string
    placeholder?: string
    multiline?: boolean
    style?: React.CSSProperties
  }) {
    const isEditing = editingField === field
    if (isEditing) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, ...style }}>
          {multiline ? (
            <textarea
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              rows={2}
              style={{ fontSize: 'inherit', background: 'rgba(255,255,255,.08)', border: '1px solid rgba(241,167,95,.4)', borderRadius: 4, color: '#f5eee6', padding: '2px 6px', resize: 'vertical', width: 220 }}
            />
          ) : (
            <input
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') commitEdit(field); if (e.key === 'Escape') cancelEdit() }}
              style={{ fontSize: 'inherit', background: 'rgba(255,255,255,.08)', border: '1px solid rgba(241,167,95,.4)', borderRadius: 4, color: '#f5eee6', padding: '2px 6px', width: 120 }}
            />
          )}
          <button onClick={() => commitEdit(field)} disabled={saving} style={{ border: 'none', background: 'rgba(241,167,95,.2)', color: '#f0ab62', borderRadius: 3, padding: '1px 5px', fontSize: 10, cursor: 'pointer' }}>✓</button>
          <button onClick={cancelEdit} style={{ border: 'none', background: 'rgba(255,255,255,.06)', color: '#8f857d', borderRadius: 3, padding: '1px 5px', fontSize: 10, cursor: 'pointer' }}>✕</button>
        </span>
      )
    }
    return (
      <span
        title="点击编辑"
        onClick={() => startEdit(field, value)}
        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, ...style }}
      >
        <span>{value || <span style={{ color: '#6b7280', fontStyle: 'italic' }}>{placeholder}</span>}</span>
        <span style={{ opacity: 0.35, fontSize: '0.85em' }}>✎</span>
      </span>
    )
  }

  /* 供应商图标 class */
  function iconClass(provider?: string) {
    const p = (provider || '').toLowerCase()
    if (p.includes('openai')) return 'is-openai'
    if (p.includes('anthropic')) return 'is-anthropic'
    if (p.includes('deepseek')) return 'is-deepseek'
    if (p.includes('google')) return 'is-google'
    if (p.includes('qwen') || p.includes('通义')) return 'is-qwen'
    return ''
  }

  function iconEmoji(provider?: string) {
    const p = (provider || '').toLowerCase()
    if (p.includes('openai')) return '⬛'
    if (p.includes('anthropic')) return '🟠'
    if (p.includes('deepseek')) return '🔵'
    if (p.includes('google')) return '🔷'
    if (p.includes('qwen') || p.includes('通义')) return '🟧'
    return '🤖'
  }

  function fmtRatingStars(r: number) {
    const full = Math.floor(r)
    const half = r - full >= 0.5 ? 1 : 0
    return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(5 - full - half)
  }

  const review = model.communityReview as { author: string; content: string; ageLabel: string } | null

  return (
    <div style={{
      background: 'rgba(10,10,10,.96)',
      border: '1px solid rgba(255,168,89,.1)',
      borderRadius: 10,
      overflow: 'hidden',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      color: '#e2d8cf',
      fontSize: 12,
    }}>
      {/* ── 模型行（折叠头部，常驻展开） ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) 118px 84px',
        alignItems: 'center',
        gap: 10,
        padding: '12px 14px',
        borderBottom: '1px solid rgba(255,255,255,.05)',
        background: 'rgba(255,255,255,.015)',
      }}>
        {/* 左：图标 + 名称 + 标签 + 描述 */}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
          <div className={`api-market-model-icon ${iconClass(model.provider)}`}>
            {iconEmoji(model.provider)}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#f5eee6' }}>
                <EditableValue field="name" value={model.name} />
              </span>
              <span style={{ marginLeft: 4, fontSize: 10, color: '#8f857d', fontWeight: 600 }}>
                <EditableValue field="vendor" value={model.vendor || model.provider} placeholder="供应商" />
              </span>
              {(model.capabilityTags || []).map(tag => (
                <span key={tag} style={{ height: 16, padding: '0 6px', borderRadius: 999, background: 'rgba(255,255,255,.05)', fontSize: 9, lineHeight: '16px', color: '#d1c5ba' }}>{tag}</span>
              ))}
            </div>
            <div style={{ marginTop: 3, fontSize: 10, color: '#8f857d' }}>
              <EditableValue field="description" value={model.description} placeholder="添加描述" multiline />
            </div>
          </div>
        </div>

        {/* 中：价格 */}
        <div style={{ textAlign: 'right', fontSize: 10, lineHeight: 1.45, color: '#e2d8cf' }}>
          <div><span style={{ color: '#8f857d', display: 'inline-block', minWidth: 24 }}>输入</span>
            <strong style={{ color: '#f0ab62', fontWeight: 600 }}>
              <EditableValue field="inputPriceText" value={model.inputPriceText} placeholder="$0.00/1M" />
            </strong>
          </div>
          <div style={{ marginTop: 2 }}><span style={{ color: '#8f857d', display: 'inline-block', minWidth: 24 }}>输出</span>
            <strong style={{ color: '#f0ab62', fontWeight: 600 }}>
              <EditableValue field="outputPriceText" value={model.outputPriceText} placeholder="$0.00/1M" />
            </strong>
          </div>
        </div>

        {/* 右：评分 */}
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 10, color: '#f2ad64' }}>{fmtRatingStars(model.rating ?? 0)}</div>
          <div style={{ marginTop: 4, fontSize: 10, color: '#d4c7bb' }}>
            <EditableValue field="rating" value={String(model.rating ?? 0)} placeholder="4.5" />
            {' · '}
            <EditableValue field="ratingCount" value={String(model.ratingCount ?? 0)} placeholder="0" />
          </div>
          <div style={{ marginTop: 2, fontSize: 9, color: '#8f857d' }}>
            <EditableValue field="contextWindow" value={model.contextWindow} placeholder="128K" />
          </div>
        </div>
      </div>

      {/* ── 展开详情 ── */}
      <div style={{ padding: '0 14px 14px', borderTop: '1px solid rgba(255,255,255,.05)' }}>
        {/* 6 格性能指标 */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(6, minmax(0,1fr))',
          gap: 8,
          paddingTop: 12,
        }}>
          {([
            { label: 'MMLU',    field: 'successRateText', value: model.successRateText },
            { label: 'HumanEval', field: 'successRateText', value: model.successRateText },
            { label: '上下文',  field: 'contextWindow',   value: model.contextWindow },
            { label: '平均延迟', field: 'latencyText',    value: model.latencyText },
            { label: '可用率',  field: 'successRateText', value: model.successRateText },
            { label: '最大输出', field: 'maxOutputText',  value: model.maxOutputText },
          ] as { label: string; field: string; value: string }[]).map(item => (
            <div key={item.label} style={{ padding: '9px 6px', borderRadius: 8, background: 'rgba(255,255,255,.03)', textAlign: 'center' }}>
              <strong style={{ display: 'block', fontSize: 12, color: '#f2b16d' }}>
                <EditableValue field={item.field} value={item.value} placeholder="-" />
              </strong>
              <span style={{ display: 'block', marginTop: 2, fontSize: 9, color: '#857b74' }}>{item.label}</span>
            </div>
          ))}
        </div>

        {/* 模型参数 + 调用限制 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8, marginTop: 12 }}>
          <div>
            <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#d0c5ba' }}>模型参数</div>
            {([
              { label: '参数量',   field: 'paramCount',     value: '未公开' },
              { label: '训练截止', field: 'trainingCutoff', value: model.trainingCutoff || '' },
              { label: '支持语言', field: 'langSupport',    value: '100+ 种' },
              { label: '多模态',   field: 'modalities',     value: (model.modalities || []).join(' / ') },
            ] as { label: string; field: string; value: string }[]).map(row => (
              <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.04)', fontSize: 10, color: '#8f857d' }}>
                <span>{row.label}</span>
                <strong style={{ color: '#ede5dd' }}>
                  <EditableValue field={row.field} value={row.value} placeholder="-" />
                </strong>
              </div>
            ))}
          </div>
          <div>
            <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#d0c5ba' }}>调用限制</div>
            {([
              { label: 'RPM 上限', field: 'rpmLimitText',     value: model.rpmLimitText || '' },
              { label: 'TPM 上限', field: 'tpmLimitText',     value: model.tpmLimitText || '' },
              { label: '并发请求', field: 'concurrencyText',  value: model.concurrencyText || '' },
              { label: '函数调用', field: 'featureSupportText', value: model.featureSupportText || '' },
            ] as { label: string; field: string; value: string }[]).map(row => (
              <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.04)', fontSize: 10, color: '#8f857d' }}>
                <span>{row.label}</span>
                <strong style={{ color: '#ede5dd' }}>
                  <EditableValue field={row.field} value={row.value} placeholder="-" />
                </strong>
              </div>
            ))}
          </div>
        </div>

        {/* 社区评价 */}
        <div style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 11, fontWeight: 700, color: '#d0c5ba' }}>社区评价</div>
          {review ? (
            <div style={{ padding: '10px 11px', borderRadius: 8, background: 'rgba(255,255,255,.03)', fontSize: 10, color: '#cbbfb2' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 10, color: '#f2ad64' }}>{fmtRatingStars(model.rating ?? 0)}</span>
                <span style={{ fontSize: 10, color: '#8f857d' }}>
                  <EditableValue field="communityReview.author" value={review.author} placeholder="作者" />
                  {' · '}
                  <EditableValue field="communityReview.ageLabel" value={review.ageLabel} placeholder="时间" />
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 11, lineHeight: 1.55, color: '#cbbfb2' }}>
                <EditableValue field="communityReview.content" value={review.content} placeholder="评价内容" multiline />
              </p>
            </div>
          ) : (
            <div style={{ padding: '10px 11px', borderRadius: 8, background: 'rgba(255,255,255,.03)', fontSize: 10, color: '#8f857d' }}>
              暂无社区评价，欢迎成为第一个留下反馈的开发者。
            </div>
          )}
        </div>

        {/* 管理员提示 */}
        <div style={{ marginTop: 10, padding: '6px 10px', borderRadius: 6, background: 'rgba(241,167,95,.06)', border: '1px solid rgba(241,167,95,.12)', fontSize: 10, color: '#b8975a', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>✎</span>
          <span>点击任意字段值可直接内联编辑并保存到数据库，修改后前台实时生效。</span>
        </div>
      </div>
    </div>
  )
}

/** 模型编辑/新建表单 */
function MarketModelForm({
  initial, onSave, onCancel, saving,
}: {
  initial: Partial<AdminMarketModel>
  onSave: (data: Partial<AdminMarketModel>) => void
  onCancel: () => void
  saving: boolean
}) {
  const [form, setForm] = useState<Partial<AdminMarketModel>>({
    modelKey: '', provider: '', vendor: '', modelType: '', name: '', description: '',
    inputPriceCny: 0, outputPriceCny: 0, platformFeeRate: 0.03,
    inputPriceText: '', outputPriceText: '', contextWindow: '', latencyText: '',
    successRateText: '', maxOutputText: '', rating: 4.5, ratingCount: 0,
    capabilityTags: [], useCases: [], modalities: [],
    trainingCutoff: '', rpmLimitText: '', tpmLimitText: '', concurrencyText: '',
    featureSupportText: '', status: 'available', sortOrder: 0,
    communityReview: null,
    ...initial,
  })
  const [capTagInput, setCapTagInput] = useState('')
  const [modalityInput, setModalityInput] = useState('')
  const [reviewExpanded, setReviewExpanded] = useState(!!initial.communityReview)

  const set = (key: keyof AdminMarketModel, val: any) => setForm(f => ({ ...f, [key]: val }))

  const addTag = (list: string[], input: string, key: keyof AdminMarketModel, setInput: (v: string) => void) => {
    const v = input.trim()
    if (!v) return
    set(key, [...(list || []), v])
    setInput('')
  }
  const removeTag = (list: string[], idx: number, key: keyof AdminMarketModel) => {
    set(key, list.filter((_, i) => i !== idx))
  }

  const F = ({ label, fkey, placeholder, type = 'text', half = false }: { label: string; fkey: keyof AdminMarketModel; placeholder?: string; type?: string; half?: boolean }) => (
    <div style={{ gridColumn: half ? 'span 1' : 'span 2' }}>
      <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>{label}</label>
      <input
        type={type}
        value={String(form[fkey] ?? '')}
        onChange={e => set(fkey, type === 'number' ? Number(e.target.value) : e.target.value)}
        placeholder={placeholder}
        style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb', boxSizing: 'border-box' }}
      />
    </div>
  )

  return (
    <div style={{ background: '#f9fafb', borderRadius: 10, padding: 20, border: '1px solid #e5e7eb' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <F label="模型 Key（唯一标识）" fkey="modelKey" placeholder="gpt-4o" half />
        <F label="供应商（provider）" fkey="provider" placeholder="OpenAI" half />
        <F label="供应商别名（vendor）" fkey="vendor" placeholder="OpenAI" half />
        <div style={{ gridColumn: 'span 1' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>模型类型（modelType）</label>
          <select
            value={form.modelType ?? ''}
            onChange={e => set('modelType', e.target.value)}
            style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
          >
            <option value="">请选择</option>
            <option value="deepseek">DeepSeek</option>
            <option value="kimi">Kimi (Moonshot)</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="google">Google</option>
            <option value="qwen">通义千问</option>
            <option value="zhipu">智谱</option>
            <option value="baichuan">百川</option>
          </select>
        </div>
        <F label="显示名称" fkey="name" placeholder="gpt-4o" half />
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>描述</label>
          <textarea
            value={form.description ?? ''}
            onChange={e => set('description', e.target.value)}
            rows={2}
            placeholder="简短描述模型的特点和适用场景"
            style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }}
          />
        </div>
        <F label="输入价格 CNY/1M tokens（原价）" fkey="inputPriceCny" type="number" placeholder="1.0" half />
        <F label="输出价格 CNY/1M tokens（原价）" fkey="outputPriceCny" type="number" placeholder="2.0" half />
        <F label="手续费率（默认0.03即3%）" fkey="platformFeeRate" type="number" placeholder="0.03" half />
        <div style={{ gridColumn: 'span 1' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>含费展示价（自动计算）</label>
          <div style={{ fontSize: 12, color: '#374151', padding: '6px 0' }}>
            输入: ¥{((form.inputPriceCny || 0) * (1 + (form.platformFeeRate || 0.03))).toFixed(2)}/1M &nbsp;|&nbsp;
            输出: ¥{((form.outputPriceCny || 0) * (1 + (form.platformFeeRate || 0.03))).toFixed(2)}/1M
          </div>
        </div>
        <F label="上下文窗口" fkey="contextWindow" placeholder="128K" half />
        <F label="平均延迟" fkey="latencyText" placeholder="320ms" half />
        <F label="可用率" fkey="successRateText" placeholder="99.5%" half />
        <F label="最大输出" fkey="maxOutputText" placeholder="4096" half />
        <F label="训练截止" fkey="trainingCutoff" placeholder="2024年4月" half />
        <F label="RPM 上限" fkey="rpmLimitText" placeholder="500 req/min" half />
        <F label="TPM 上限" fkey="tpmLimitText" placeholder="800K tokens" half />
        <F label="并发请求" fkey="concurrencyText" placeholder="50" half />
        <F label="函数调用支持" fkey="featureSupportText" placeholder="✓ 支持" half />
        <F label="评分（0-5）" fkey="rating" type="number" placeholder="4.8" half />
        <F label="评分人数" fkey="ratingCount" type="number" placeholder="128000" half />
        <F label="排序权重（越小越靠前）" fkey="sortOrder" type="number" placeholder="0" half />
        <div style={{ gridColumn: 'span 1' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>状态</label>
          <select
            value={form.status ?? 'available'}
            onChange={e => set('status', e.target.value)}
            style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
          >
            <option value="connected">已接入（connected）</option>
            <option value="available">可用（available）</option>
            <option value="preview">预览（preview）</option>
            <option value="offline">下架（offline）</option>
          </select>
        </div>
        {/* 能力标签 */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>能力标签（capabilityTags）</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {(form.capabilityTags || []).map((tag, i) => (
              <span key={i} style={{ padding: '2px 8px', borderRadius: 10, background: '#e0e7ff', color: '#3730a3', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                {tag}
                <button onClick={() => removeTag(form.capabilityTags!, i, 'capabilityTags')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', padding: 0, lineHeight: 1 }}>×</button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={capTagInput}
              onChange={e => setCapTagInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(form.capabilityTags!, capTagInput, 'capabilityTags', setCapTagInput) } }}
              placeholder="输入标签后按 Enter 添加，如：视觉、代码、推理"
              style={{ flex: 1, padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
            />
            <button className="btn btn-xs" onClick={() => addTag(form.capabilityTags!, capTagInput, 'capabilityTags', setCapTagInput)}>添加</button>
          </div>
        </div>
        {/* 多模态 */}
        <div style={{ gridColumn: 'span 2' }}>
          <label style={{ display: 'block', fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>多模态（modalities）</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {(form.modalities || []).map((tag, i) => (
              <span key={i} style={{ padding: '2px 8px', borderRadius: 10, background: '#fef3c7', color: '#b45309', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                {tag}
                <button onClick={() => removeTag(form.modalities!, i, 'modalities')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', padding: 0, lineHeight: 1 }}>×</button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={modalityInput}
              onChange={e => setModalityInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(form.modalities!, modalityInput, 'modalities', setModalityInput) } }}
              placeholder="如：图像/文本、语音"
              style={{ flex: 1, padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
            />
            <button className="btn btn-xs" onClick={() => addTag(form.modalities!, modalityInput, 'modalities', setModalityInput)}>添加</button>
          </div>
        </div>
        {/* 社区评价 */}
        <div style={{ gridColumn: 'span 2' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <label style={{ fontSize: 11, color: '#6b7280', fontWeight: 600 }}>社区评价（可选）</label>
            <button className="btn btn-xs" onClick={() => setReviewExpanded(v => !v)}>{reviewExpanded ? '收起' : '展开填写'}</button>
            {reviewExpanded && <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => { set('communityReview', null); setReviewExpanded(false) }}>清除</button>}
          </div>
          {reviewExpanded && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, background: '#fff', borderRadius: 8, padding: 12, border: '1px solid #e5e7eb' }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3 }}>评价者用户名</label>
                <input
                  value={form.communityReview?.author ?? ''}
                  onChange={e => set('communityReview', { ...(form.communityReview || {}), author: e.target.value })}
                  placeholder="deeplearner_zh"
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3 }}>时间标签</label>
                <input
                  value={form.communityReview?.ageLabel ?? ''}
                  onChange={e => set('communityReview', { ...(form.communityReview || {}), ageLabel: e.target.value })}
                  placeholder="2天前"
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3 }}>评价内容</label>
                <textarea
                  value={form.communityReview?.content ?? ''}
                  onChange={e => set('communityReview', { ...(form.communityReview || {}), content: e.target.value })}
                  rows={2}
                  placeholder="评价内容..."
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="btn btn-sm" onClick={onCancel} disabled={saving}>取消</button>
        <button className="btn btn-sm btn-p" onClick={() => onSave(form)} disabled={saving}>
          {saving ? '保存中...' : '保存'}
        </button>
      </div>
    </div>
  )
}

/** 主模型市场管理组件 */
function ProductModels({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [providerFilter, setProviderFilter] = useState('all')
  const [modelTypeFilter, setModelTypeFilter] = useState('all')
  const [editingModel, setEditingModel] = useState<AdminMarketModel | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [previewModel, setPreviewModel] = useState<AdminMarketModel | null>(null)
  const [deletingId, setDeletingId] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [searchDraft, setSearchDraft] = useState('')

  const { data, loading, error, reload } = useApi(
    () => getMarketModels(session, { status: statusFilter, query: searchQuery, provider: providerFilter, modelType: modelTypeFilter }),
    [session, statusFilter, searchQuery, providerFilter, modelTypeFilter]
  )

  const handleSave = async (formData: Partial<AdminMarketModel>) => {
    if (!formData.modelKey?.trim()) { showToast('请填写模型 Key'); return }
    if (!formData.name?.trim()) { showToast('请填写显示名称'); return }
    if (!formData.provider?.trim()) { showToast('请填写供应商'); return }
    setSaving(true)
    try {
      if (editingModel) {
        await updateMarketModel(session, editingModel.id, formData)
        showToast('模型已更新')
        setEditingModel(null)
      } else {
        await createMarketModel(session, formData)
        showToast('模型已创建')
        setIsCreating(false)
      }
      reload()
    } catch (e: any) {
      showToast(e.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleStatus = async (m: AdminMarketModel, newStatus: 'connected' | 'available' | 'preview' | 'offline') => {
    try {
      await toggleMarketModelStatus(session, m.id, newStatus)
      showToast(newStatus === 'offline' ? '已下架' : '状态已更新')
      reload()
    } catch (e: any) {
      showToast(e.message || '操作失败')
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteMarketModel(session, id)
      showToast('已删除')
      setDeletingId('')
      reload()
    } catch (e: any) {
      showToast(e.message || '删除失败')
    }
  }

  const handleSeed = async () => {
    try {
      const res = await seedMarketModels(session)
      showToast(res.message)
      reload()
    } catch (e: any) {
      showToast(e.message || '初始化失败')
    }
  }

  // 从已加载数据中提取供应商列表
  const providers = useMemo(() => {
    const set = new Set<string>()
    ;(data?.items || []).forEach((m: AdminMarketModel) => { if (m.provider) set.add(m.provider) })
    return Array.from(set)
  }, [data])

  const statusOptions = [
    { key: 'all', label: '全部' },
    { key: 'connected', label: '已接入' },
    { key: 'available', label: '可用' },
    { key: 'preview', label: '预览' },
    { key: 'offline', label: '已下架' },
  ]

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 预览面板 */}
      {previewModel && (
        <div className="admin-card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div className="admin-card-title" style={{ margin: 0 }}>前台预览 · {previewModel.name}</div>
            <button className="btn btn-xs" onClick={() => setPreviewModel(null)}>关闭预览</button>
          </div>
          <MarketModelPreview
            model={previewModel}
            session={session}
            onUpdated={(updated) => {
              setPreviewModel(updated)
              reload()
            }}
          />
        </div>
      )}

      {/* 新建/编辑表单 */}
      {(isCreating || editingModel) && (
        <div className="admin-card" style={{ padding: 16 }}>
          <div className="admin-card-title" style={{ marginBottom: 12 }}>
            {editingModel ? `编辑模型：${editingModel.name}` : '新建模型'}
          </div>
          <MarketModelForm
            initial={editingModel || {}}
            onSave={handleSave}
            onCancel={() => { setEditingModel(null); setIsCreating(false) }}
            saving={saving}
          />
        </div>
      )}

      {/* 主列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div>
              <div className="admin-card-title">模型市场管理</div>
              <div className="admin-card-sub">共 <strong>{data?.total ?? 0}</strong> 个模型 · 数据直接影响前台 API 配置中心展示</div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
              <button className="btn btn-xs" onClick={handleSeed} title="仅当市场为空时初始化默认数据">初始化默认数据</button>
              <button className="btn btn-xs" onClick={reload}>刷新</button>
              <button className="btn btn-xs btn-p" onClick={() => { setIsCreating(true); setEditingModel(null); setPreviewModel(null) }}>+ 新建模型</button>
            </div>
          </div>
          {/* 搜索 + 筛选 */}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 0, flex: '1 1 200px', maxWidth: 280 }}>
              <input
                value={searchDraft}
                onChange={e => setSearchDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') setSearchQuery(searchDraft) }}
                placeholder="搜索模型名称/Key..."
                style={{ flex: 1, padding: '5px 10px', fontSize: 12, borderRadius: '6px 0 0 6px', border: '1px solid #e5e7eb', borderRight: 'none' }}
              />
              <button className="btn btn-xs" style={{ borderRadius: '0 6px 6px 0', border: '1px solid #e5e7eb', borderLeft: 'none' }} onClick={() => setSearchQuery(searchDraft)}>搜索</button>
            </div>
            <select
              value={providerFilter}
              onChange={e => setProviderFilter(e.target.value)}
              style={{ padding: '5px 8px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
            >
              <option value="all">全部供应商</option>
              {providers.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <select
              value={modelTypeFilter}
              onChange={e => setModelTypeFilter(e.target.value)}
              style={{ padding: '5px 8px', fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
            >
              <option value="all">全部类型</option>
              <option value="deepseek">DeepSeek</option>
              <option value="kimi">Kimi</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="google">Google</option>
              <option value="qwen">通义千问</option>
              <option value="zhipu">智谱</option>
              <option value="baichuan">百川</option>
            </select>
            <div style={{ display: 'flex', gap: 4 }}>
              {statusOptions.map(t => (
                <button key={t.key} className={`btn btn-xs ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
              ))}
            </div>
          </div>
        </div>

        {loading && <Loading />}
        {!loading && error && (
          <div style={{ padding: 20, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 12 }}>
            <span>加载失败：{error}</span>
            <button className="btn btn-xs" onClick={reload}>重试</button>
          </div>
        )}
        {!loading && !error && (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 160 }}>模型</th>
                  <th>供应商</th>
                  <th>价格</th>
                  <th>评分</th>
                  <th>能力标签</th>
                  <th>状态</th>
                  <th>排序</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {(data?.items || []).map((m: AdminMarketModel) => (
                  <React.Fragment key={m.id}>
                    <tr>
                      <td>
                        <div style={{ fontWeight: 600, color: '#111827', fontSize: 13 }}>{m.name}</div>
                        <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 1 }}>{m.modelKey}</div>
                      </td>
                      <td>
                        <span style={{ fontSize: 12, padding: '2px 7px', borderRadius: 4, background: '#f3f4f6', color: '#374151' }}>{m.provider}</span>
                        {m.vendor && m.vendor !== m.provider && <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{m.vendor}</div>}
                      </td>
                      <td>
                        <div style={{ fontSize: 11, color: '#374151' }}>输入 {m.inputPriceText}</div>
                        <div style={{ fontSize: 11, color: '#6b7280' }}>输出 {m.outputPriceText}</div>
                      </td>
                      <td><StarRating value={m.rating} /></td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                          {(m.capabilityTags || []).map(tag => (
                            <span key={tag} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#e0e7ff', color: '#3730a3' }}>{tag}</span>
                          ))}
                        </div>
                      </td>
                      <td><MarketModelStatusBadge status={m.status} /></td>
                      <td style={{ color: '#6b7280', fontSize: 12 }}>{m.sortOrder}</td>
                      <td>
                        <div className="admin-inline-actions">
                          <button className="btn btn-xs" onClick={() => setPreviewModel(previewModel?.id === m.id ? null : m)}
                            style={{ color: previewModel?.id === m.id ? '#B8860B' : undefined }}>
                            {previewModel?.id === m.id ? '关闭预览' : '预览'}
                          </button>
                          <button className="btn btn-xs" onClick={() => { setEditingModel(m); setIsCreating(false); setPreviewModel(null) }}>编辑</button>
                          {m.status !== 'offline' ? (
                            <button className="btn btn-xs" style={{ color: '#6b7280' }} onClick={() => handleToggleStatus(m, 'offline')}>下架</button>
                          ) : (
                            <button className="btn btn-xs btn-p" onClick={() => handleToggleStatus(m, 'available')}>上架</button>
                          )}
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} onClick={() => setDeletingId(deletingId === m.id ? '' : m.id)}>删除</button>
                        </div>
                        {deletingId === m.id && (
                          <div style={{ marginTop: 6, padding: '8px 10px', background: '#fef2f2', borderRadius: 6, border: '1px solid #fecaca' }}>
                            <div style={{ fontSize: 11, color: '#dc2626', marginBottom: 6 }}>确认删除「{m.name}」？此操作不可撤销。</div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={() => handleDelete(m.id)}>确认删除</button>
                              <button className="btn btn-xs" onClick={() => setDeletingId('')}>取消</button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
                {(!data?.items || data.items.length === 0) && (
                  <tr><td colSpan={8}>
                    <div style={{ padding: 32, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
                      暂无模型数据，点击「初始化默认数据」可快速导入预设模型，或点击「+ 新建模型」手动添加。
                    </div>
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   产品配置 · AI 工具管理（完整 CRUD + 教程关联 + 预览）
   ============================================================ */

/** 工具状态标签 */
const TOOL_STATUS_CFG: Record<string, { label: string; color: string; bg: string }> = {
  pending:   { label: '待审核', color: '#92400e', bg: '#fef3c7' },
  published: { label: '已上架', color: '#065f46', bg: '#d1fae5' },
  paused:    { label: '已暂停', color: '#6b7280', bg: '#f3f4f6' },
  rejected:  { label: '已拒绝', color: '#991b1b', bg: '#fee2e2' },
}
function ToolStatusTag({ status }: { status: string }) {
  const cfg = TOOL_STATUS_CFG[status] || { label: status, color: '#6b7280', bg: '#f3f4f6' }
  return <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: cfg.bg, color: cfg.color, fontWeight: 600 }}>{cfg.label}</span>
}

/** AI 功能分类选择器 - 预设常用 AI 功能标签，支持自定义 */
const AI_FEATURE_PRESETS: Array<{ icon: string; label: string }> = [
  // 对话 & 语言
  { icon: '💬', label: '智能对话' },
  { icon: '🌐', label: '多语言' },
  { icon: '🔤', label: '文本翻译' },
  { icon: '🗣️', label: '语音识别' },
  { icon: '📝', label: '文案写作' },
  { icon: '📰', label: '资讯摘要' },
  // 代码 & 开发
  { icon: '💻', label: '代码生成' },
  { icon: '🔍', label: '代码调试' },
  { icon: '🧪', label: '代码测试' },
  { icon: '📖', label: '文档生成' },
  { icon: '⚙️', label: 'API集成' },
  { icon: '🔧', label: '自动化' },
  // 内容 & 创作
  { icon: '✍️', label: '内容创作' },
  { icon: '🎨', label: '图像生成' },
  { icon: '🎬', label: '视频制作' },
  { icon: '🎤', label: '语音合成' },
  { icon: '📊', label: 'PPT生成' },
  { icon: '📧', label: '邮件写作' },
  // 分析 & 知识
  { icon: '🔮', label: '智能推荐' },
  { icon: '🧠', label: '知识问答' },
  { icon: '📊', label: '数据分析' },
  { icon: '🧮', label: '数学推理' },
  { icon: '🔎', label: '智能搜索' },
  { icon: '📊', label: '图表分析' },
  // 工作效率
  { icon: '⚡', label: '快速处理' },
  { icon: '📅', label: '日程管理' },
  { icon: '📌', label: '任务管理' },
  { icon: '🤝', label: '团队协作' },
  { icon: '🔔', label: '智能提醒' },
  { icon: '📱', label: '移动端' },
  // 安全 & 其他
  { icon: '🛡️', label: '内容审核' },
  { icon: '🔒', label: '隐私保护' },
  { icon: '🎙️', label: '音频转写' },
  { icon: '📸', label: '图像识别' },
  { icon: '📎', label: '文件处理' },
  { icon: '🚀', label: '一键部署' },
]

// 分组展示预设分类
const AI_FEATURE_GROUPS = [
  { label: '对话 & 语言', items: ['智能对话', '多语言', '文本翻译', '语音识别', '文案写作', '资讯摘要'] },
  { label: '代码 & 开发', items: ['代码生成', '代码调试', '代码测试', '文档生成', 'API集成', '自动化'] },
  { label: '内容 & 创作', items: ['内容创作', '图像生成', '视频制作', '语音合成', 'PPT生成', '邮件写作'] },
  { label: '分析 & 知识', items: ['智能推荐', '知识问答', '数据分析', '数学推理', '智能搜索', '图表分析'] },
  { label: '工作效率', items: ['快速处理', '日程管理', '任务管理', '团队协作', '智能提醒', '移动端'] },
  { label: '安全 & 其他', items: ['内容审核', '隐私保护', '音频转写', '图像识别', '文件处理', '一键部署'] },
]

function FeaturePicker({
  value, label, onChangeIcon, onChangeLabel
}: {
  value: string
  label: string
  onChangeIcon: (icon: string) => void
  onChangeLabel: (label: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [activeGroup, setActiveGroup] = useState(0)
  const [customIcon, setCustomIcon] = useState('')
  const [customLabel, setCustomLabel] = useState('')
  const [tab, setTab] = useState<'preset' | 'custom'>('preset')
  const ref = React.useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const groupItems = AI_FEATURE_GROUPS[activeGroup]?.items || []
  const presets = AI_FEATURE_PRESETS.filter(p => groupItems.includes(p.label))

  const handleSelectPreset = (preset: { icon: string; label: string }) => {
    onChangeIcon(preset.icon)
    onChangeLabel(preset.label)
    setOpen(false)
  }

  const handleCustomConfirm = () => {
    if (customIcon.trim()) onChangeIcon(customIcon.trim())
    if (customLabel.trim()) onChangeLabel(customLabel.trim())
    setOpen(false)
    setCustomIcon('')
    setCustomLabel('')
  }

  return (
    <div ref={ref} style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      {/* 图标按鈕 */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        title="点击选择功能分类"
        style={{
          width: 44, height: 44, borderRadius: 10,
          border: open ? '2px solid #c8842e' : '1.5px dashed rgba(200,132,46,0.6)',
          background: open ? 'rgba(200,132,46,0.08)' : '#f9f9f9',
          cursor: 'pointer', fontSize: 22, display: 'flex',
          alignItems: 'center', justifyContent: 'center', transition: 'all .15s',
          boxShadow: open ? '0 0 0 3px rgba(200,132,46,0.2)' : 'none',
        }}
      >
        {value || '🔧'}
      </button>

      {/* 标签输入 */}
      <input
        value={label}
        onChange={e => onChangeLabel(e.target.value)}
        placeholder="功能名称"
        style={{
          background: 'transparent', border: 'none', outline: 'none',
          borderBottom: '1.5px dashed rgba(200,132,46,0.5)',
          fontFamily: 'inherit', color: '#6b7280', fontSize: 10,
          textAlign: 'center', width: 64, padding: '0 2px', cursor: 'text',
        }}
      />

      {/* 下拉面板 */}
      {open && (
        <div style={{
          position: 'absolute', top: 54, left: '50%', transform: 'translateX(-50%)',
          zIndex: 99999, background: '#fff', border: '1px solid #e5e7eb',
          borderRadius: 12, boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
          width: 340, padding: 12,
        }}>
          {/* Tab 切换 */}
          <div style={{ display: 'flex', gap: 4, marginBottom: 10, borderBottom: '1px solid #f3f4f6', paddingBottom: 8 }}>
            <button type="button" onClick={() => setTab('preset')} style={{ flex: 1, padding: '4px 0', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: tab === 'preset' ? 600 : 400, background: tab === 'preset' ? '#c8842e' : '#f3f4f6', color: tab === 'preset' ? '#fff' : '#6b7280' }}>选择预设</button>
            <button type="button" onClick={() => setTab('custom')} style={{ flex: 1, padding: '4px 0', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: tab === 'custom' ? 600 : 400, background: tab === 'custom' ? '#c8842e' : '#f3f4f6', color: tab === 'custom' ? '#fff' : '#6b7280' }}>自定义</button>
          </div>

          {tab === 'preset' ? (
            <>
              {/* 分组切换 */}
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {AI_FEATURE_GROUPS.map((g, i) => (
                  <button key={i} type="button" onClick={() => setActiveGroup(i)} style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10, cursor: 'pointer', border: 'none', background: activeGroup === i ? '#c8842e' : '#f3f4f6', color: activeGroup === i ? '#fff' : '#6b7280', fontWeight: activeGroup === i ? 600 : 400 }}>{g.label}</button>
                ))}
              </div>
              {/* 预设功能卡片网格 */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {presets.map((p, i) => (
                  <button
                    key={i} type="button"
                    onClick={() => handleSelectPreset(p)}
                    style={{
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                      padding: '10px 8px', borderRadius: 10, border: 'none', cursor: 'pointer',
                      background: (value === p.icon && label === p.label) ? 'rgba(200,132,46,0.12)' : '#f9fafb',
                      outline: (value === p.icon && label === p.label) ? '2px solid #c8842e' : '1px solid #f3f4f6',
                      transition: 'all .15s',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(200,132,46,0.08)')}
                    onMouseLeave={e => (e.currentTarget.style.background = (value === p.icon && label === p.label) ? 'rgba(200,132,46,0.12)' : '#f9fafb')}
                  >
                    <span style={{ fontSize: 24 }}>{p.icon}</span>
                    <span style={{ fontSize: 11, color: '#374151', fontWeight: 500 }}>{p.label}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            /* 自定义输入 */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>Emoji 图标</div>
                <input
                  value={customIcon}
                  onChange={e => setCustomIcon(e.target.value)}
                  placeholder="输入一个 emoji，如 💬"
                  autoFocus
                  style={{ width: '100%', padding: '6px 10px', fontSize: 14, border: '1px solid #e5e7eb', borderRadius: 7, boxSizing: 'border-box' as const, outline: 'none' }}
                />
              </div>
              <div>
                <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>功能名称</div>
                <input
                  value={customLabel}
                  onChange={e => setCustomLabel(e.target.value)}
                  placeholder="输入功能名称，如 智能对话"
                  style={{ width: '100%', padding: '6px 10px', fontSize: 12, border: '1px solid #e5e7eb', borderRadius: 7, boxSizing: 'border-box' as const, outline: 'none' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setOpen(false)} style={{ flex: 1, padding: '6px 0', borderRadius: 6, border: '1px solid #e5e7eb', background: '#f9fafb', color: '#6b7280', fontSize: 12, cursor: 'pointer' }}>取消</button>
                <button type="button" onClick={handleCustomConfirm} style={{ flex: 1, padding: '6px 0', borderRadius: 6, border: 'none', background: '#c8842e', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>确认</button>
              </div>
              {/* 预览 */}
              {(customIcon || customLabel) && (
                <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 8, borderTop: '1px solid #f3f4f6' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '10px 14px', borderRadius: 10, background: '#f9fafb', border: '1px solid #e5e7eb', minWidth: 72 }}>
                    <span style={{ fontSize: 24 }}>{customIcon || '🔧'}</span>
                    <span style={{ fontSize: 11, color: '#374151' }}>{customLabel || '功能名称'}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** 教程类型标签 */
const TUTORIAL_TYPE_CFG: Record<string, { label: string; icon: string; color: string }> = {
  post:   { label: '帖子', icon: '📄', color: '#1e40af' },
  video:  { label: '视频', icon: '🎬', color: '#7c3aed' },
  column: { label: '专栏', icon: '📚', color: '#065f46' },
}

/** 教程选择器组件 */
function TutorialPicker({
  session, selected, onChange
}: {
  session: AdminSession
  selected: Array<{ sourceType: 'post' | 'video' | 'column'; sourceId: string; sortOrder: number; _title?: string }>
  onChange: (items: Array<{ sourceType: 'post' | 'video' | 'column'; sourceId: string; sortOrder: number; _title?: string }>) => void
}) {
  const [searchKw, setSearchKw] = useState('')
  const [searchType, setSearchType] = useState<'all' | 'post' | 'video' | 'column'>('all')
  const [searchResults, setSearchResults] = useState<TutorialSearchItem[]>([])
  const [searching, setSearching] = useState(false)
  const [autoRec, setAutoRec] = useState(false)

  const doSearch = async (kw: string, type: 'all' | 'post' | 'video' | 'column') => {
    setSearching(true)
    try {
      const res = await searchTutorials(session, { keyword: kw, type, pageSize: 15 })
      setSearchResults(res.items)
    } catch { /* ignore */ }
    finally { setSearching(false) }
  }

  useEffect(() => {
    const t = setTimeout(() => doSearch(searchKw, searchType), 400)
    return () => clearTimeout(t)
  }, [searchKw, searchType])

  // 自动推荐：搜索空关键词
  const handleAutoRec = () => {
    setAutoRec(true)
    setSearchKw('')
    doSearch('', searchType)
  }

  const isSelected = (item: TutorialSearchItem) =>
    selected.some(s => s.sourceType === item.type && s.sourceId === item.id)

  const toggle = (item: TutorialSearchItem) => {
    if (isSelected(item)) {
      onChange(selected.filter(s => !(s.sourceType === item.type && s.sourceId === item.id)))
    } else {
      onChange([...selected, { sourceType: item.type as any, sourceId: item.id, sortOrder: selected.length, _title: item.title }])
    }
  }

  const remove = (idx: number) => {
    const next = selected.filter((_, i) => i !== idx).map((s, i) => ({ ...s, sortOrder: i }))
    onChange(next)
  }

  return (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
      {/* 已选列表 */}
      {selected.length > 0 && (
        <div style={{ padding: '10px 12px', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#374151', marginBottom: 6 }}>已选教程（{selected.length}）</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {selected.map((s, i) => {
              const cfg = TUTORIAL_TYPE_CFG[s.sourceType] || { label: s.sourceType, icon: '📎', color: '#374151' }
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', background: '#fff', borderRadius: 6, border: '1px solid #e5e7eb' }}>
                  <span style={{ fontSize: 12 }}>{cfg.icon}</span>
                  <span style={{ fontSize: 11, padding: '1px 5px', borderRadius: 4, background: '#eff6ff', color: cfg.color, fontWeight: 600 }}>{cfg.label}</span>
                  <span style={{ flex: 1, fontSize: 12, color: '#374151', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s._title || s.sourceId}</span>
                  <button type="button" onClick={() => remove(i)} style={{ fontSize: 12, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', padding: '0 2px', flexShrink: 0 }}>✕</button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {/* 搜索栏 */}
      <div style={{ padding: '10px 12px', borderBottom: '1px solid #e5e7eb', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="fi"
          style={{ flex: 1, minWidth: 120, fontSize: 12 }}
          placeholder="搜索帖子/视频/专栏标题..."
          value={searchKw}
          onChange={e => { setSearchKw(e.target.value); setAutoRec(false) }}
        />
        <select value={searchType} onChange={e => setSearchType(e.target.value as any)} style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6, border: '1px solid #d1d5db' }}>
          <option value="all">全部类型</option>
          <option value="post">帖子</option>
          <option value="video">视频</option>
          <option value="column">专栏</option>
        </select>
        <button type="button" className="btn btn-xs" onClick={handleAutoRec} title="自动推荐相关内容">✨ 自动推荐</button>
      </div>
      {/* 搜索结果 */}
      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
        {searching && <div style={{ padding: '12px', textAlign: 'center', fontSize: 12, color: '#9ca3af' }}>搜索中...</div>}
        {!searching && searchResults.length === 0 && (
          <div style={{ padding: '12px', textAlign: 'center', fontSize: 12, color: '#9ca3af' }}>
            {autoRec ? '暂无推荐内容，请手动搜索' : '输入关键词搜索，或点击「自动推荐」'}
          </div>
        )}
        {!searching && searchResults.map(item => {
          const cfg = TUTORIAL_TYPE_CFG[item.type] || { label: item.type, icon: '📎', color: '#374151' }
          const sel = isSelected(item)
          return (
            <div
              key={`${item.type}-${item.id}`}
              onClick={() => toggle(item)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', cursor: 'pointer', background: sel ? '#f0fdf4' : '#fff', borderBottom: '1px solid #f3f4f6', transition: 'background .15s' }}
            >
              {item.cover ? (
                <img src={item.cover} alt="" style={{ width: 40, height: 28, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
              ) : (
                <div style={{ width: 40, height: 28, background: '#f3f4f6', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>{cfg.icon}</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#1a1d26', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
                <div style={{ display: 'flex', gap: 4, marginTop: 2, alignItems: 'center' }}>
                  <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#eff6ff', color: cfg.color, fontWeight: 600 }}>{cfg.label}</span>
                  {item.author && <span style={{ fontSize: 10, color: '#9ca3af' }}>@{item.author}</span>}
                  {item.tags?.slice(0, 2).map(tag => <span key={tag} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#f3f4f6', color: '#6b7280' }}>{tag}</span>)}
                </div>
              </div>
              <div style={{ width: 20, height: 20, borderRadius: '50%', border: `2px solid ${sel ? '#10b981' : '#d1d5db'}`, background: sel ? '#10b981' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all .15s' }}>
                {sel && <span style={{ color: '#fff', fontSize: 12, lineHeight: 1 }}>✓</span>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** AI 工具编辑表单弹窗 */
/** AI 工具所见即所得编辑弹窗 */
function ToolFormModal({
  session, tool, onClose, onSaved
}: {
  session: AdminSession
  tool: AdminTool | null
  onClose: () => void
  onSaved: () => void
}) {
  const isNew = !tool
  // ===== 所有字段状态 =====
  const [name, setName] = useState(tool?.name || '')
  const [slug, setSlug] = useState(tool?.slug || '')
  const [tagline, setTagline] = useState(tool?.tagline || '')
  const [description, setDescription] = useState(tool?.description || '')
  const [category, setCategory] = useState(tool?.category || '')
  const [pricing, setPricing] = useState<'free' | 'freemium' | 'paid'>(tool?.pricing || 'free')
  const [url, setUrl] = useState(tool?.url || '')
  const [icon, setIcon] = useState(tool?.icon || '')
  const [cover, setCover] = useState(tool?.cover || '')
  const [tagInput, setTagInput] = useState('')
  const [tags, setTags] = useState<string[]>(tool?.tags || [])
  const [status, setStatus] = useState<string>(tool?.status || 'published')
  const [introHeading, setIntroHeading] = useState(tool?.introHeading || '')
  const [introParagraphs, setIntroParagraphs] = useState<string[]>(tool?.introParagraphs?.length ? tool.introParagraphs : [''])
  const [features, setFeatures] = useState<Array<{ icon: string; label: string }>>(
    tool?.features?.length ? tool.features : [{ icon: '🔧', label: '' }]
  )
  const [featureBullets, setFeatureBullets] = useState<string[]>(
    tool?.featureBullets?.length ? tool.featureBullets : ['']
  )
  const [plans, setPlans] = useState<Array<{ name: string; price: string; desc: string; highlight?: boolean }>>(
    tool?.plans?.length ? tool.plans : [{ name: '', price: '', desc: '' }]
  )
  const [usageSections, setUsageSections] = useState<Array<{ title: string; body: string }>>(
    tool?.usageSections?.length ? tool.usageSections : [{ title: '', body: '' }]
  )
  const [codeExample, setCodeExample] = useState(tool?.codeExample || '')
  const [faqItems, setFaqItems] = useState<Array<{ q: string; a: string }>>(
    tool?.faqItems?.length ? tool.faqItems : [{ q: '', a: '' }]
  )
  const [quickLinks, setQuickLinks] = useState<Array<{ icon: string; label: string; url?: string }>>(
    tool?.quickLinks?.length ? tool.quickLinks : [{ icon: '🌐', label: '', url: '' }]
  )
  const [tutorials, setTutorials] = useState<Array<{ sourceType: 'post' | 'video' | 'column'; sourceId: string; sortOrder: number; _title?: string }>>(
    tool?.tutorials?.map(t => ({ ...t, _title: undefined })) || []
  )
  const [saving, setSaving] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const [showTutorialPicker, setShowTutorialPicker] = useState(false)
  const [showMeta, setShowMeta] = useState(false)

  useEffect(() => {
    if (tool?.id && tool.tutorials?.length) {
      getToolTutorials(session, tool.id).then(res => {
        setTutorials(res.items.map((item: any) => ({
          sourceType: item.sourceType, sourceId: item.sourceId,
          sortOrder: item.sortOrder, _title: item.detail?.title || item.sourceId,
        })))
      }).catch(() => {})
    }
  }, [tool?.id])

  const addTag = () => {
    const t = tagInput.trim()
    if (t && !tags.includes(t) && tags.length < 10) { setTags([...tags, t]); setTagInput('') }
  }

  const handleSave = async () => {
    if (!name.trim()) { showToast('请填写工具名称'); return }
    if (!description.trim()) { showToast('请填写工具描述'); return }
    if (!category.trim()) { showToast('请填写工具分类'); return }
    if (!url.trim()) { showToast('请填写工具链接'); return }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(), slug: slug.trim() || undefined,
        tagline: tagline.trim() || undefined, description: description.trim(),
        category: category.trim(), pricing, url: url.trim(),
        icon: icon.trim() || undefined, cover: cover.trim() || undefined,
        tags, status,
        introHeading: introHeading.trim() || undefined,
        introParagraphs: introParagraphs.filter(p => p.trim()),
        features: features.filter(f => f.label.trim()),
        featureBullets: featureBullets.filter(b => b.trim()),
        plans: plans.filter(p => p.name.trim()),
        usageSections: usageSections.filter(s => s.title.trim() || s.body.trim()),
        codeExample: codeExample.trim() || undefined,
        faqItems: faqItems.filter(f => f.q.trim()),
        quickLinks: quickLinks.filter(l => l.label.trim()),
        tutorials: tutorials.map((t, i) => ({ sourceType: t.sourceType, sourceId: t.sourceId, sortOrder: i })),
      }
      if (isNew) { await createAdminTool(session, payload); showToast('工具已创建') }
      else { await updateAdminTool(session, tool!.id, payload); showToast('工具已更新') }
      onSaved(); onClose()
    } catch (e: any) {
      showToast(e.message || '保存失败')
    } finally { setSaving(false) }
  }

  const pricingLabel: Record<string, string> = { free: '免费', freemium: 'Freemium', paid: '付费' }
  const pricingColor: Record<string, string> = { free: '#065f46', freemium: '#1e40af', paid: '#7c3aed' }
  const pricingBg: Record<string, string> = { free: '#d1fae5', freemium: '#dbeafe', paid: '#ede9fe' }

  // 内联编辑样式 - 让输入框看起来像普通文本
  const inlineInput = (extraStyle?: React.CSSProperties): React.CSSProperties => ({
    background: 'transparent', border: 'none', outline: 'none',
    borderBottom: '1.5px dashed rgba(200,132,46,0.5)', fontFamily: 'inherit',
    color: 'inherit', fontSize: 'inherit', fontWeight: 'inherit',
    lineHeight: 'inherit', padding: '0 2px', width: '100%',
    cursor: 'text', ...extraStyle,
  })
  const inlineTA = (extraStyle?: React.CSSProperties): React.CSSProperties => ({
    ...inlineInput(extraStyle), resize: 'none', display: 'block',
    overflow: 'hidden', minHeight: '1.4em',
  })

  const editHint = { fontSize: 10, color: 'rgba(200,132,46,0.7)', marginLeft: 6, fontWeight: 400, fontStyle: 'italic' }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: '0' }} onClick={onClose}>
      <div style={{ background: '#f5f3ef', width: '100%', maxWidth: 1100, display: 'flex', flexDirection: 'column', boxShadow: '0 0 60px rgba(0,0,0,0.3)', margin: '0 auto' }} onClick={e => e.stopPropagation()}>

        {/* ── 顶部操作栏 ── */}
        <div style={{ background: '#1a1d26', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>← 返回</button>
            <span style={{ color: '#6b7280', fontSize: 12 }}>|</span>
            <span style={{ color: '#e5e7eb', fontSize: 13, fontWeight: 600 }}>{isNew ? '新建 AI 工具' : `编辑：${tool?.name}`}</span>
            <span style={{ fontSize: 10, color: 'rgba(200,132,46,0.8)', background: 'rgba(200,132,46,0.15)', padding: '2px 8px', borderRadius: 4 }}>点击虚线下划线处直接编辑</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" onClick={() => setShowMeta(!showMeta)} style={{ padding: '5px 12px', borderRadius: 6, background: showMeta ? 'rgba(200,132,46,0.3)' : 'rgba(255,255,255,0.1)', color: '#e5e7eb', fontSize: 12, border: '1px solid rgba(255,255,255,0.15)', cursor: 'pointer' }}>⚙ 元数据</button>
            <select value={status} onChange={e => setStatus(e.target.value)} style={{ padding: '5px 10px', borderRadius: 6, background: 'rgba(255,255,255,0.1)', color: '#e5e7eb', fontSize: 12, border: '1px solid rgba(255,255,255,0.2)', cursor: 'pointer' }}>
              <option value="published">✅ 已上架</option>
              <option value="pending">⏳ 待审核</option>
              <option value="paused">⏸ 已暂停</option>
              <option value="rejected">❌ 已拒绝</option>
            </select>
            <button type="button" onClick={onClose} style={{ padding: '5px 12px', borderRadius: 6, background: 'rgba(255,255,255,0.1)', color: '#e5e7eb', fontSize: 12, border: '1px solid rgba(255,255,255,0.2)', cursor: 'pointer' }}>取消</button>
            <button type="button" onClick={handleSave} disabled={saving} style={{ padding: '5px 16px', borderRadius: 6, background: '#c8842e', color: '#fff', fontSize: 12, fontWeight: 600, border: 'none', cursor: 'pointer' }}>{saving ? '保存中...' : (isNew ? '创建工具' : '保存修改')}</button>
          </div>
        </div>

        {/* ── 元数据面板（可折叠）── */}
        {showMeta && (
          <div style={{ background: '#fff', borderBottom: '1px solid #e5e7eb', padding: '14px 20px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, flexShrink: 0 }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>Slug（URL标识）</div>
              <input value={slug} onChange={e => setSlug(e.target.value)} placeholder="如：deepseek" style={{ width: '100%', padding: '5px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 5, boxSizing: 'border-box' as const }} />
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>官网链接 *</div>
              <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." style={{ width: '100%', padding: '5px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 5, boxSizing: 'border-box' as const }} />
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>图标 URL（方形）</div>
              <input value={icon} onChange={e => setIcon(e.target.value)} placeholder="https://..." style={{ width: '100%', padding: '5px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 5, boxSizing: 'border-box' as const }} />
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>封面图 URL（宽幅）</div>
              <input value={cover} onChange={e => setCover(e.target.value)} placeholder="https://..." style={{ width: '100%', padding: '5px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 5, boxSizing: 'border-box' as const }} />
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>定价模式</div>
              <select value={pricing} onChange={e => setPricing(e.target.value as any)} style={{ width: '100%', padding: '5px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 5 }}>
                <option value="free">免费 (Free)</option>
                <option value="freemium">Freemium</option>
                <option value="paid">付费 (Paid)</option>
              </select>
            </div>
            <div style={{ gridColumn: 'span 3' }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>标签（最多10个，Enter添加）</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {tags.map(tag => (
                  <span key={tag} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 7px', borderRadius: 999, background: '#fef3c7', color: '#b45309', fontSize: 11 }}>
                    {tag}
                    <button type="button" onClick={() => setTags(tags.filter(t => t !== tag))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b45309', fontSize: 11, padding: 0 }}>×</button>
                  </span>
                ))}
                <input value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addTag())} placeholder="输入标签后按 Enter" style={{ padding: '3px 8px', fontSize: 11, border: '1px solid #d1d5db', borderRadius: 5, minWidth: 120 }} />
              </div>
            </div>
          </div>
        )}

        {/* ── 主体内容：完全复刻前台布局 ── */}
        <div style={{ flex: 1, overflowY: 'auto' }}>

          {/* ── 工具头部（Hero）── */}
          <div style={{ background: '#fff', padding: '16px 24px 12px', borderBottom: '0.5px solid #e5e7eb' }}>
            <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', marginBottom: 14 }}>
              {/* 图标 */}
              <div style={{ width: 80, height: 80, borderRadius: 14, background: icon ? 'transparent' : 'linear-gradient(135deg,#c8842e,#e8a84e)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 42, flexShrink: 0, overflow: 'hidden', border: '1px solid #e5e7eb', position: 'relative', cursor: 'pointer' }} title="点击修改图标URL（在元数据面板中）" onClick={() => setShowMeta(true)}>
                {icon ? <img src={icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} /> : '🤖'}
                <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0, transition: 'opacity .2s' }} onMouseEnter={e => (e.currentTarget.style.opacity = '1')} onMouseLeave={e => (e.currentTarget.style.opacity = '0')}>
                  <span style={{ color: '#fff', fontSize: 11 }}>修改</span>
                </div>
              </div>
              {/* 主信息 */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                  <input value={category} onChange={e => setCategory(e.target.value)} placeholder="分类" style={{ ...inlineInput(), fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#dbeafe', color: '#1e40af', fontWeight: 600, width: 'auto', minWidth: 60, borderBottom: '1.5px dashed rgba(200,132,46,0.5)' }} />
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: pricingBg[pricing] || '#f3f4f6', color: pricingColor[pricing] || '#374151', fontWeight: 600, cursor: 'pointer' }} onClick={() => setShowMeta(true)} title="在元数据面板修改定价模式">{pricingLabel[pricing] || pricing}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <input value={name} onChange={e => setName(e.target.value)} placeholder="工具名称" style={{ ...inlineInput(), fontSize: 24, fontWeight: 650, color: '#1a1d26', lineHeight: 1.08 }} />
                </div>
                <input value={tagline} onChange={e => setTagline(e.target.value)} placeholder="一句话简介（tagline）" style={{ ...inlineInput(), fontSize: 11, color: '#6b7280', marginBottom: 8, lineHeight: 1.6 }} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                  <button type="button" style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#c8842e', color: '#fff', fontSize: 10.5, fontWeight: 600, border: 'none', cursor: 'default' }}>访问官网 ›</button>
                  <button type="button" style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#f3f4f6', color: '#374151', fontSize: 10.5, border: '1px solid #e5e7eb', cursor: 'default' }}>☆ 收藏</button>
                  <button type="button" style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#f3f4f6', color: '#374151', fontSize: 10.5, border: '1px solid #e5e7eb', cursor: 'default' }}>↗ 分享</button>
                </div>
              </div>
              {/* 功能特性网格 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0, minWidth: 340 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {features.map((f, i) => (
                    <div key={i} style={{ position: 'relative', padding: '8px 10px', borderRadius: 10, background: '#f3f4f6' }}>
                      {/* 删除按鈕 */}
                      {features.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setFeatures(features.filter((_, j) => j !== i))}
                          style={{ position: 'absolute', top: -6, right: -6, width: 16, height: 16, borderRadius: '50%', background: '#dc2626', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1, zIndex: 10 }}
                        >×</button>
                      )}
                      {/* 功能分类选择器（内含图标按鈕 + 标签输入） */}
                      <FeaturePicker
                        value={f.icon}
                        label={f.label}
                        onChangeIcon={icon => { const a = [...features]; a[i] = { ...a[i], icon }; setFeatures(a) }}
                        onChangeLabel={label => { const a = [...features]; a[i] = { ...a[i], label }; setFeatures(a) }}
                      />
                    </div>
                  ))}
                  {features.length < 8 && (
                    <button
                      type="button"
                      onClick={() => setFeatures([...features, { icon: '🔧', label: '' }])}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '10px 14px', borderRadius: 10, background: 'transparent', border: '1.5px dashed #c8842e', minWidth: 80, minHeight: 80, cursor: 'pointer', color: '#c8842e', fontSize: 22 }}
                    >+</button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── 主体布局（左主 + 右侧栏）── */}
          <div style={{ display: 'flex', gap: 24, padding: '0 20px', alignItems: 'flex-start' }}>

            {/* ── 左侧主内容 ── */}
            <div style={{ flex: 1, minWidth: 0, paddingLeft: 16, paddingTop: 4 }}>

              {/* 封面图 */}
              {cover && <img src={cover} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 10, margin: '16px 0', border: '1px solid #e5e7eb' }} />}
              {!cover && (
                <div onClick={() => setShowMeta(true)} style={{ margin: '12px 0', padding: '10px 14px', border: '1.5px dashed rgba(200,132,46,0.4)', borderRadius: 8, fontSize: 11, color: 'rgba(200,132,46,0.7)', cursor: 'pointer', textAlign: 'center' }}>点击「⚙ 元数据」设置封面图 URL</div>
              )}

              {/* 工具介绍 */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  🔎 <input value={introHeading || (name ? `${name} 是什么` : '工具介绍标题')} onChange={e => setIntroHeading(e.target.value)} style={{ ...inlineInput(), fontSize: 14, fontWeight: 600, color: '#1a1d26', flex: 1 }} placeholder="介绍标题" />
                  <span style={editHint}>标题</span>
                </div>
                <div style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                  {introParagraphs.map((p, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'flex-start' }}>
                      <textarea value={p} onChange={e => { const a = [...introParagraphs]; a[i] = e.target.value; setIntroParagraphs(a) }} placeholder={`第 ${i + 1} 段介绍文字...`} rows={2} style={{ ...inlineTA(), flex: 1, fontSize: 13, color: '#6b7280', lineHeight: 1.8 }} />
                      {introParagraphs.length > 1 && <button type="button" onClick={() => setIntroParagraphs(introParagraphs.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 14, flexShrink: 0, padding: '2px 4px' }}>×</button>}
                    </div>
                  ))}
                  <button type="button" onClick={() => setIntroParagraphs([...introParagraphs, ''])} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px dashed #c8842e', borderRadius: 5, padding: '2px 10px', cursor: 'pointer', marginTop: 4 }}>+ 添加段落</button>
                </div>
              </div>

              {/* 主要功能 */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>⚡ 主要功能</div>
                <ul style={{ margin: 0, padding: '0 0 0 18px', fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                  {featureBullets.map((b, i) => (
                    <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, listStyle: 'disc' }}>
                      <input value={b} onChange={e => { const a = [...featureBullets]; a[i] = e.target.value; setFeatureBullets(a) }} placeholder="功能名称：功能说明（用：分隔会加粗前半部分）" style={{ ...inlineInput(), fontSize: 13, color: '#6b7280', flex: 1 }} />
                      {featureBullets.length > 1 && <button type="button" onClick={() => setFeatureBullets(featureBullets.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 14, flexShrink: 0 }}>×</button>}
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => setFeatureBullets([...featureBullets, ''])} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px dashed #c8842e', borderRadius: 5, padding: '2px 10px', cursor: 'pointer', marginTop: 6, marginLeft: 18 }}>+ 添加功能要点</button>
              </div>

              {/* 产品定价 */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>💰 产品定价</div>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(plans.length + 1, 4)}, 1fr)`, gap: 10, marginBottom: 10 }}>
                  {plans.map((p, i) => (
                    <div key={i} style={{ background: '#f3f4f6', borderRadius: 10, padding: 16, border: p.highlight ? '1.5px solid #c8842e' : '0.5px solid #e5e7eb', position: 'relative' }}>
                      <button type="button" onClick={() => setPlans(plans.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 6, right: 6, background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 13, lineHeight: 1 }}>×</button>
                      <label style={{ fontSize: 10, color: '#9ca3af', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6, cursor: 'pointer' }}>
                        <input type="checkbox" checked={!!p.highlight} onChange={e => { const a = [...plans]; a[i] = { ...a[i], highlight: e.target.checked }; setPlans(a) }} />
                        高亮
                      </label>
                      <input value={p.name} onChange={e => { const a = [...plans]; a[i] = { ...a[i], name: e.target.value }; setPlans(a) }} placeholder="方案名称" style={{ ...inlineInput(), fontSize: 12, fontWeight: 500, color: '#1a1d26', marginBottom: 4 }} />
                      <input value={p.price} onChange={e => { const a = [...plans]; a[i] = { ...a[i], price: e.target.value }; setPlans(a) }} placeholder="价格" style={{ ...inlineInput(), fontSize: 16, fontWeight: 600, color: '#c8842e', marginBottom: 6 }} />
                      <textarea value={p.desc} onChange={e => { const a = [...plans]; a[i] = { ...a[i], desc: e.target.value }; setPlans(a) }} placeholder="方案描述（可换行）" rows={3} style={{ ...inlineTA(), fontSize: 10.5, color: '#6b7280', lineHeight: 1.6 }} />
                    </div>
                  ))}
                  {plans.length < 5 && (
                    <button type="button" onClick={() => setPlans([...plans, { name: '', price: '', desc: '' }])} style={{ background: 'transparent', border: '1.5px dashed #c8842e', borderRadius: 10, padding: 16, cursor: 'pointer', color: '#c8842e', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>+ 添加方案</button>
                  )}
                </div>
              </div>

              {/* 使用方法 */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>📘 使用方法</div>
                <div style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                  {usageSections.map((s, i) => (
                    <div key={i} style={{ marginBottom: 12, position: 'relative', paddingRight: 24 }}>
                      <button type="button" onClick={() => setUsageSections(usageSections.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 0, right: 0, background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 13 }}>×</button>
                      <input value={s.title} onChange={e => { const a = [...usageSections]; a[i] = { ...a[i], title: e.target.value }; setUsageSections(a) }} placeholder="步骤标题（如：方法1：网页端）" style={{ ...inlineInput(), fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 4 }} />
                      <textarea value={s.body} onChange={e => { const a = [...usageSections]; a[i] = { ...a[i], body: e.target.value }; setUsageSections(a) }} placeholder="步骤说明..." rows={2} style={{ ...inlineTA(), fontSize: 13, color: '#6b7280' }} />
                    </div>
                  ))}
                  <button type="button" onClick={() => setUsageSections([...usageSections, { title: '', body: '' }])} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px dashed #c8842e', borderRadius: 5, padding: '2px 10px', cursor: 'pointer', marginBottom: 10 }}>+ 添加步骤</button>
                </div>
                <div style={{ position: 'relative', background: '#f3f4f6', borderRadius: 8, padding: '10px 12px', border: '0.5px solid #e5e7eb', marginTop: 10 }}>
                  <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 4 }}>代码示例（可选）</div>
                  <textarea value={codeExample} onChange={e => setCodeExample(e.target.value)} placeholder="# 代码示例..." rows={5} style={{ ...inlineTA(), fontFamily: 'monospace', fontSize: 11, color: '#0f766e', lineHeight: 1.6 }} />
                </div>
              </div>

              {/* 常见问题 */}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>❓ 常见问题</div>
                <div>
                  {faqItems.map((f, i) => (
                    <div key={i} style={{ borderBottom: '0.5px solid #e5e7eb', padding: '10px 0', position: 'relative', paddingRight: 24 }}>
                      <button type="button" onClick={() => setFaqItems(faqItems.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 10, right: 0, background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 13 }}>×</button>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, cursor: 'pointer' }} onClick={() => setOpenFaq(openFaq === i ? null : i)}>
                        <span style={{ color: '#c8842e', fontSize: 11, transform: openFaq === i ? 'rotate(90deg)' : 'none', display: 'inline-block', transition: 'transform .2s' }}>▸</span>
                        <input value={f.q} onChange={e => { const a = [...faqItems]; a[i] = { ...a[i], q: e.target.value }; setFaqItems(a) }} onClick={e => e.stopPropagation()} placeholder="问题..." style={{ ...inlineInput(), fontSize: 12, fontWeight: 500, color: '#1a1d26', flex: 1 }} />
                      </div>
                      {openFaq === i && (
                        <textarea value={f.a} onChange={e => { const a = [...faqItems]; a[i] = { ...a[i], a: e.target.value }; setFaqItems(a) }} placeholder="回答..." rows={3} style={{ ...inlineTA(), fontSize: 12, color: '#6b7280', lineHeight: 1.7, paddingLeft: 16 }} />
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={() => setFaqItems([...faqItems, { q: '', a: '' }])} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px dashed #c8842e', borderRadius: 5, padding: '2px 10px', cursor: 'pointer', marginTop: 8 }}>+ 添加问题</button>
                </div>
              </div>

              {/* 描述（作为工具卡片摘要，不显示在详情页正文，但需要填写） */}
              <div style={{ marginBottom: 22, padding: '12px 14px', background: '#fffbeb', borderRadius: 8, border: '1px solid #fde68a' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#92400e', marginBottom: 6 }}>📋 工具卡片摘要（显示在工具列表卡片中，非详情页正文）</div>
                <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="工具的简短描述，显示在卡片列表中..." rows={3} style={{ width: '100%', padding: '6px 8px', fontSize: 12, border: '1px solid #fde68a', borderRadius: 5, background: 'transparent', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' as const }} />
              </div>

              {/* 标签 */}
              {tags.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 20 }}>
                  {tags.map(tag => <span key={tag} style={{ padding: '3px 10px', borderRadius: 999, background: '#fef3c7', color: '#b45309', fontSize: 12, fontWeight: 600 }}>{tag}</span>)}
                </div>
              )}
            </div>

            {/* ── 右侧栏 ── */}
            <div style={{ width: 340, flexShrink: 0, position: 'sticky', top: 12, paddingTop: 4 }}>

              {/* 相关教程 */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>📚 相关教程</span>
                  <button type="button" onClick={() => setShowTutorialPicker(!showTutorialPicker)} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px solid #c8842e', borderRadius: 5, padding: '2px 8px', cursor: 'pointer' }}>{showTutorialPicker ? '收起' : '+ 管理教程'}</button>
                </div>
                {showTutorialPicker && (
                  <div style={{ marginBottom: 12, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 12 }}>
                    <TutorialPicker session={session} selected={tutorials} onChange={setTutorials} />
                  </div>
                )}
                {tutorials.length === 0 ? (
                  <div style={{ background: '#f9fafb', border: '1px dashed #d1d5db', borderRadius: 8, padding: 12, fontSize: 12, color: '#9ca3af' }}>暂未关联教程，点击「+ 管理教程」添加</div>
                ) : (
                  tutorials.map((t, i) => (
                    <div key={i} style={{ background: '#f3f4f6', border: '0.5px solid #e5e7eb', borderRadius: 8, padding: '10px 12px', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: '#e5e7eb', color: '#6b7280', marginRight: 6 }}>{TUTORIAL_TYPE_CFG[t.sourceType]?.label || t.sourceType}</span>
                        <span style={{ fontSize: 12, color: '#374151' }}>{t._title || t.sourceId}</span>
                      </div>
                      <button type="button" onClick={() => setTutorials(tutorials.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 13 }}>×</button>
                    </div>
                  ))
                )}
              </div>

              {/* 快速链接 */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>🔗 快速链接</div>
                {quickLinks.map((l, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#f3f4f6', borderRadius: 8, marginBottom: 6, position: 'relative' }}>
                    <input value={l.icon} onChange={e => { const a = [...quickLinks]; a[i] = { ...a[i], icon: e.target.value }; setQuickLinks(a) }} style={{ ...inlineInput(), width: 28, fontSize: 16, textAlign: 'center', flexShrink: 0 }} />
                    <input value={l.label} onChange={e => { const a = [...quickLinks]; a[i] = { ...a[i], label: e.target.value }; setQuickLinks(a) }} placeholder="链接标签" style={{ ...inlineInput(), fontSize: 11, color: '#6b7280', flex: 1 }} />
                    <input value={l.url || ''} onChange={e => { const a = [...quickLinks]; a[i] = { ...a[i], url: e.target.value }; setQuickLinks(a) }} placeholder="URL（可选）" style={{ ...inlineInput(), fontSize: 10, color: '#9ca3af', flex: 1 }} />
                    {quickLinks.length > 1 && <button type="button" onClick={() => setQuickLinks(quickLinks.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 13, flexShrink: 0 }}>×</button>}
                  </div>
                ))}
                {quickLinks.length < 6 && (
                  <button type="button" onClick={() => setQuickLinks([...quickLinks, { icon: '🌐', label: '', url: '' }])} style={{ fontSize: 11, color: '#c8842e', background: 'none', border: '1px dashed #c8842e', borderRadius: 5, padding: '2px 10px', cursor: 'pointer', width: '100%', marginTop: 4 }}>+ 添加快速链接</button>
                )}
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** AI 工具前台预览弹窗（只读模拟） */
function ToolPreviewModal({ tool, onClose }: { tool: AdminTool; onClose: () => void }) {
  const pricingLabel: Record<string, string> = { free: '免费', freemium: 'Freemium', paid: '付费' }
  const pricingColor: Record<string, string> = { free: '#065f46', freemium: '#1e40af', paid: '#7c3aed' }
  const pricingBg: Record<string, string> = { free: '#d1fae5', freemium: '#dbeafe', paid: '#ede9fe' }
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const introHeading = tool.introHeading || `${tool.name} 是什么`
  const introParagraphs = tool.introParagraphs?.length ? tool.introParagraphs : [tool.description]
  const features = tool.features || []
  const featureBullets = tool.featureBullets || []
  const plans = tool.plans || []
  const usageSections = tool.usageSections || []
  const faqItems = tool.faqItems || []
  const quickLinks = tool.quickLinks || []

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'stretch', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#f5f3ef', width: '100%', maxWidth: 1100, display: 'flex', flexDirection: 'column', boxShadow: '0 0 60px rgba(0,0,0,0.3)', margin: '0 auto' }} onClick={e => e.stopPropagation()}>
        <div style={{ background: '#1a1d26', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 13, cursor: 'pointer' }}>← 返回</button>
            <span style={{ color: '#6b7280', fontSize: 12 }}>|</span>
            <span style={{ color: '#e5e7eb', fontSize: 13 }}>前台预览（只读）</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {/* Hero */}
          <div style={{ background: '#fff', padding: '16px 24px 12px', borderBottom: '0.5px solid #e5e7eb' }}>
            <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', marginBottom: features.length > 0 ? 14 : 0 }}>
              <div style={{ width: 80, height: 80, borderRadius: 14, background: 'linear-gradient(135deg,#c8842e,#e8a84e)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 42, flexShrink: 0, overflow: 'hidden' }}>
                {tool.icon ? <img src={tool.icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '🤖'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#dbeafe', color: '#1e40af', fontWeight: 600 }}>{tool.category}</span>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: pricingBg[tool.pricing] || '#f3f4f6', color: pricingColor[tool.pricing] || '#374151', fontWeight: 600 }}>{pricingLabel[tool.pricing] || tool.pricing}</span>
                </div>
                <div style={{ fontSize: 24, fontWeight: 650, color: '#1a1d26', marginBottom: 4 }}>{tool.name}</div>
                {tool.tagline && <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 8, lineHeight: 1.6 }}>{tool.tagline}</div>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#c8842e', color: '#fff', fontSize: 10.5, fontWeight: 600, border: 'none' }}>访问官网 ›</button>
                  <button style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#f3f4f6', color: '#374151', fontSize: 10.5, border: '1px solid #e5e7eb' }}>☆ 收藏</button>
                  <button style={{ padding: '0 11px', minHeight: 28, borderRadius: 6, background: '#f3f4f6', color: '#374151', fontSize: 10.5, border: '1px solid #e5e7eb' }}>↗ 分享</button>
                </div>
              </div>
              {features.length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', minWidth: 340, maxWidth: 360 }}>
                  {features.map((f, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '10px 14px', borderRadius: 10, background: '#f3f4f6', minWidth: 72 }}>
                      <span style={{ fontSize: 20 }}>{f.icon}</span>
                      <span style={{ fontSize: 10, color: '#6b7280', textAlign: 'center' }}>{f.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 24, padding: '0 20px', alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0, paddingLeft: 16, paddingTop: 4 }}>
              {tool.cover && <img src={tool.cover} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 10, margin: '16px 0', border: '1px solid #e5e7eb' }} />}
              <div style={{ marginBottom: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>🔎 {introHeading}</div>
                <div style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                  {introParagraphs.map((p, i) => <p key={i} style={{ marginBottom: 10, margin: '0 0 10px' }}>{p}</p>)}
                </div>
              </div>
              {featureBullets.length > 0 && (
                <div style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>⚡ 主要功能</div>
                  <ul style={{ margin: 0, padding: '0 0 0 18px', fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                    {featureBullets.map((b, i) => {
                      const [bold, ...rest] = b.split('：')
                      return <li key={i}>{rest.length > 0 ? <><strong>{bold}</strong>：{rest.join('：')}</> : b}</li>
                    })}
                  </ul>
                </div>
              )}
              {plans.length > 0 && (
                <div style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>💰 产品定价</div>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(plans.length, 3)}, 1fr)`, gap: 10 }}>
                    {plans.map((p, i) => (
                      <div key={i} style={{ background: '#f3f4f6', borderRadius: 10, padding: 16, border: p.highlight ? '1.5px solid #c8842e' : '0.5px solid #e5e7eb' }}>
                        <div style={{ fontSize: 12, fontWeight: 500, color: '#1a1d26', marginBottom: 4 }}>{p.name}</div>
                        <div style={{ fontSize: 16, fontWeight: 600, color: '#c8842e', marginBottom: 6 }}>{p.price}</div>
                        <div style={{ fontSize: 10.5, color: '#6b7280', lineHeight: 1.6, whiteSpace: 'pre-line' }}>{p.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {(usageSections.length > 0 || tool.codeExample) && (
                <div style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>📘 使用方法</div>
                  <div style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.8 }}>
                    {usageSections.map((s, i) => (
                      <div key={i} style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 4 }}>{s.title}</div>
                        <div>{s.body}</div>
                      </div>
                    ))}
                  </div>
                  {tool.codeExample && (
                    <div style={{ background: '#f3f4f6', borderRadius: 8, padding: '10px 12px', border: '0.5px solid #e5e7eb', marginTop: 10 }}>
                      <pre style={{ margin: 0, fontFamily: 'monospace', fontSize: 11, color: '#0f766e', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{tool.codeExample}</pre>
                    </div>
                  )}
                </div>
              )}
              {faqItems.length > 0 && (
                <div style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>❓ 常见问题</div>
                  {faqItems.map((f, i) => (
                    <div key={i} style={{ borderBottom: '0.5px solid #e5e7eb', padding: '10px 0' }}>
                      <div onClick={() => setOpenFaq(openFaq === i ? null : i)} style={{ fontSize: 12, fontWeight: 500, color: '#1a1d26', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ color: '#c8842e', fontSize: 11, transform: openFaq === i ? 'rotate(90deg)' : 'none', display: 'inline-block' }}>▸</span>{f.q}
                      </div>
                      {openFaq === i && <div style={{ fontSize: 12, color: '#6b7280', lineHeight: 1.7, paddingLeft: 16, paddingTop: 8 }}>{f.a}</div>}
                    </div>
                  ))}
                </div>
              )}
              {tool.tags?.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 20 }}>
                  {tool.tags.map(tag => <span key={tag} style={{ padding: '3px 10px', borderRadius: 999, background: '#fef3c7', color: '#b45309', fontSize: 12, fontWeight: 600 }}>{tag}</span>)}
                </div>
              )}
            </div>
            <div style={{ width: 340, flexShrink: 0, position: 'sticky', top: 12, paddingTop: 4 }}>
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>📚 相关教程</div>
                {(tool.tutorials?.length || 0) === 0 ? (
                  <div style={{ background: '#f9fafb', border: '1px dashed #d1d5db', borderRadius: 8, padding: 12, fontSize: 12, color: '#9ca3af' }}>暂未关联教程</div>
                ) : (
                  tool.tutorials.map((t, i) => (
                    <div key={i} style={{ background: '#f3f4f6', border: '0.5px solid #e5e7eb', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                      <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: '#e5e7eb', color: '#6b7280', marginRight: 6 }}>{TUTORIAL_TYPE_CFG[t.sourceType]?.label || t.sourceType}</span>
                      <span style={{ fontSize: 12, color: '#374151' }}>{t.sourceId}</span>
                    </div>
                  ))
                )}
              </div>
              {quickLinks.length > 0 && (
                <div style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1d26', marginBottom: 10 }}>🔗 快速链接</div>
                  {quickLinks.map((l, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#f3f4f6', borderRadius: 8, marginBottom: 6, fontSize: 11, color: '#6b7280' }}>
                      <span style={{ fontSize: 16 }}>{l.icon}</span><span>{l.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}


function ProductTools({ session }: { session: AdminSession }) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchKw, setSearchKw] = useState('')
  const [editingTool, setEditingTool] = useState<AdminTool | null | 'new'>('new' as any)
  const [showForm, setShowForm] = useState(false)
  const [previewTool, setPreviewTool] = useState<AdminTool | null>(null)
  const [deletingId, setDeletingId] = useState<string>('')
  const [expandedId, setExpandedId] = useState<string>('')
  const { data, loading, error, reload } = useApi(() => getResources(session, { type: 'tool', pageSize: 50, status: statusFilter }), [session, statusFilter])

  if (loading) return <Loading />
  if (error) return (
    <div className="admin-card" style={{ padding: 20, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 12 }}>
      <span>加载失败：{error}</span>
      <button className="btn btn-xs" onClick={reload}>重试</button>
    </div>
  )

  const items: AdminTool[] = (data?.items || []) as AdminTool[]
  const filteredItems = searchKw.trim()
    ? items.filter(t => t.name?.toLowerCase().includes(searchKw.toLowerCase()) || t.category?.toLowerCase().includes(searchKw.toLowerCase()) || t.tags?.some(tag => tag.toLowerCase().includes(searchKw.toLowerCase())))
    : items

  const handleDelete = (id: string) => {
    deleteAdminTool(session, id)
      .then(() => { showToast('工具已删除'); setDeletingId(''); reload() })
      .catch(e => showToast(e.message))
  }

  const handleStatusChange = (t: AdminTool, newStatus: 'published' | 'paused') => {
    updateAdminTool(session, t.id, { status: newStatus })
      .then(() => { showToast(newStatus === 'published' ? '已上架' : '已暂停'); reload() })
      .catch(e => showToast(e.message))
  }

  const pendingCount = items.filter(t => t.status === 'pending').length

  return (
    <>
      {showForm && (
        <ToolFormModal
          session={session}
          tool={editingTool === 'new' ? null : (editingTool as AdminTool)}
          onClose={() => { setShowForm(false); setEditingTool(null) }}
          onSaved={reload}
        />
      )}
      {previewTool && (
        <ToolPreviewModal tool={previewTool} onClose={() => setPreviewTool(null)} />
      )}
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="admin-card admin-table-card">
          <div style={{ padding: '14px 14px 0' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div className="admin-card-title">AI 工具管理</div>
                <div className="admin-card-sub">
                  共 <strong>{data?.total ?? 0}</strong> 个 AI 工具
                  {pendingCount > 0 && (
                    <span style={{ marginLeft: 8, padding: '1px 7px', borderRadius: 10, background: '#fef3c7', color: '#b45309', fontSize: 11, fontWeight: 600 }}>
                      {pendingCount} 待审核
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                <button className="btn btn-xs" onClick={reload}>刷新</button>
                <button className="btn btn-xs btn-p" onClick={() => { setEditingTool('new' as any); setShowForm(true) }}>＋ 新增工具</button>
              </div>
            </div>
            {/* 搜索栏 + 状态筛选 */}
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="fi"
                style={{ width: 200, fontSize: 12 }}
                placeholder="搜索工具名称/分类/标签..."
                value={searchKw}
                onChange={e => setSearchKw(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[{ key: 'all', label: '全部' }, { key: 'published', label: '已上架' }, { key: 'pending', label: '待审核' }, { key: 'paused', label: '已暂停' }, { key: 'rejected', label: '已拒绝' }].map(t => (
                  <button key={t.key} className={`btn btn-sm ${statusFilter === t.key ? 'btn-p' : ''}`} onClick={() => { setStatusFilter(t.key); setExpandedId('') }}>{t.label}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>工具</th>
                  <th>分类</th>
                  <th>定价</th>
                  <th>状态</th>
                  <th>标签</th>
                  <th>教程</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((t) => (
                  <React.Fragment key={t.id}>
                    <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === t.id ? '' : t.id)}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {t.icon ? (
                            <img src={t.icon} alt="" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
                          ) : (
                            <div style={{ width: 32, height: 32, borderRadius: 6, background: 'linear-gradient(135deg,#c8842e,#e8a84e)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, flexShrink: 0 }}>🤖</div>
                          )}
                          <div>
                            <div style={{ fontWeight: 700, color: '#1a1d26', fontSize: 13 }}>{t.name || '未命名'}</div>
                            {t.tagline && <div style={{ fontSize: 11, color: '#9ca3af', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 180 }}>{t.tagline}</div>}
                          </div>
                          <span style={{ fontSize: 10, color: '#9ca3af', marginLeft: 2 }}>{expandedId === t.id ? '▲' : '▼'}</span>
                        </div>
                      </td>
                      <td><span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: '#f3f4f6', color: '#374151' }}>{t.category || '-'}</span></td>
                      <td><span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: t.pricing === 'free' ? '#d1fae5' : t.pricing === 'paid' ? '#ede9fe' : '#dbeafe', color: t.pricing === 'free' ? '#065f46' : t.pricing === 'paid' ? '#7c3aed' : '#1e40af' }}>{t.pricing === 'free' ? '免费' : t.pricing === 'paid' ? '付费' : 'Freemium'}</span></td>
                      <td><ToolStatusTag status={t.status} /></td>
                      <td style={{ maxWidth: 140 }}>
                        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                          {(t.tags || []).slice(0, 3).map(tag => <span key={tag} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#b45309' }}>{tag}</span>)}
                          {(t.tags?.length || 0) > 3 && <span style={{ fontSize: 10, color: '#9ca3af' }}>+{(t.tags?.length || 0) - 3}</span>}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {(t.tutorials?.length || 0) > 0 ? (
                          <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: '#d1fae5', color: '#065f46', fontWeight: 600 }}>{t.tutorials.length}</span>
                        ) : <span style={{ fontSize: 11, color: '#d1d5db' }}>-</span>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 11, color: '#9ca3af' }}>{formatTime(t.updatedAt || t.createdAt)}</td>
                      <td>
                        <div className="admin-inline-actions" onClick={e => e.stopPropagation()}>
                          <button className="btn btn-xs" title="预览" onClick={() => setPreviewTool(t)}>👁</button>
                          <button className="btn btn-xs" title="编辑" onClick={() => { setEditingTool(t); setShowForm(true) }}>✏️</button>
                          {t.status !== 'published' && (
                            <button className="btn btn-xs btn-p" onClick={() => handleStatusChange(t, 'published')}>上架</button>
                          )}
                          {t.status === 'published' && (
                            <button className="btn btn-xs" onClick={() => handleStatusChange(t, 'paused')}>下架</button>
                          )}
                          <button className="btn btn-xs" style={{ color: '#dc2626' }} title="删除" onClick={() => setDeletingId(deletingId === t.id ? '' : t.id)}>🗑</button>
                        </div>
                      </td>
                    </tr>
                    {/* 展开详情行 */}
                    {expandedId === t.id && (
                      <tr><td colSpan={8} style={{ padding: 0 }}>
                        <div style={{ padding: '14px 16px', background: '#f9fafb', borderTop: '1px solid #e5e7eb' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: t.cover ? '1fr 160px' : '1fr', gap: 16, alignItems: 'start' }}>
                            <div>
                              {t.description && (
                                <div style={{ marginBottom: 10 }}>
                                  <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, marginBottom: 4 }}>描述</div>
                                  <div style={{ fontSize: 12, color: '#374151', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{t.description}</div>
                                </div>
                              )}
                              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11, color: '#6b7280' }}>
                                {t.url && <span>链接：<a href={t.url} target="_blank" rel="noreferrer" style={{ color: '#B8860B' }}>{t.url}</a></span>}
                                {t.tutorials?.length > 0 && <span>相关教程：{t.tutorials.map(tr => `${TUTORIAL_TYPE_CFG[tr.sourceType]?.label || tr.sourceType}`).join(' / ')}</span>}
                              </div>
                            </div>
                            {t.cover && <img src={t.cover} alt="" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7eb' }} />}
                          </div>
                        </div>
                      </td></tr>
                    )}
                    {/* 删除确认行 */}
                    {deletingId === t.id && (
                      <tr><td colSpan={8} style={{ padding: 0 }}>
                        <div style={{ padding: '10px 16px', background: '#fef2f2', borderTop: '1px solid #fecaca', display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ fontSize: 12, color: '#dc2626', fontWeight: 600 }}>确认删除「{t.name}」？此操作不可撤销。</span>
                          <button className="btn btn-xs" style={{ background: '#dc2626', color: '#fff' }} onClick={() => handleDelete(t.id)}>确认删除</button>
                          <button className="btn btn-xs" onClick={() => setDeletingId('')}>取消</button>
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
                {filteredItems.length === 0 && (
                  <tr><td colSpan={8}>
                    <Empty text={searchKw ? `未找到包含「${searchKw}」的工具` : '暂无符合条件的 AI 工具'} />
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  )
}


/* ============================================================
   产品配置 · 推荐内容（公告 / 本周推荐工具 / 视频 Banner）
   ============================================================ */

/* ============================================================
   辅助预览组件
   ============================================================ */

/** 首页侧边栏公告卡片预览（与社区完全一致） */
function SiteAnnouncementPreview({ title, content }: { title: string; content: string }) {
  return (
    <div style={{ background: 'var(--ad,#fff7ed)', border: '1px solid var(--amber,#f59e0b)', borderRadius: 10, padding: '12px 14px', maxWidth: 280 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 16 }}>🎉</span>
        <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--al,#b45309)', lineHeight: 1.3 }}>{title || '公告标题'}</span>
      </div>
      <div style={{ fontSize: 12, color: 'var(--tx2,#6b7280)', lineHeight: 1.6 }}>{content || '公告内容将显示在这里'}</div>
    </div>
  )
}

/** 工具页侧边栏本周推荐卡片预览（与社区完全一致） */
function WeeklyToolSidebarPreview({ tool }: { tool: any }) {
  if (!tool) {
    return (
      <div style={{ background: '#f9fafb', border: '1px dashed #d1d5db', borderRadius: 10, padding: '20px 16px', textAlign: 'center', color: '#9ca3af', fontSize: 13, maxWidth: 280 }}>
        请从左侧选择一个工具
      </div>
    )
  }
  return (
    <div style={{ background: 'var(--ad,#fff7ed)', border: '1px solid var(--amber,#f59e0b)', borderRadius: 10, padding: '12px 14px', maxWidth: 280 }}>
      <div style={{ fontSize: 11, color: 'var(--al,#b45309)', fontWeight: 600, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>✦</span> 本周推荐
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        {tool.icon ? (
          <img src={tool.icon} alt="" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
        ) : (
          <div style={{ width: 36, height: 36, borderRadius: 8, background: 'var(--amber,#f59e0b)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18 }}>🔧</div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--tx,#111)', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tool.name}</div>
          <div style={{ fontSize: 12, color: 'var(--tx2,#6b7280)', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{tool.tagline || tool.description || '暂无描述'}</div>
        </div>
      </div>
    </div>
  )
}

/** 视频 Banner 轮播预览 */
function VideoBannerCarouselPreview({ slides, activeIdx }: { slides: BannerSlide[]; activeIdx: number }) {
  if (!slides.length) {
    return (
      <div style={{ background: '#f9fafb', border: '1px dashed #d1d5db', borderRadius: 10, padding: '32px 16px', textAlign: 'center', color: '#9ca3af', fontSize: 13, maxWidth: 480 }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>🖼️</div>
        <div>上传图片后预览将显示在这里</div>
        <div style={{ fontSize: 11, marginTop: 4 }}>建议尺寸：1200 × 450px（8:3 比例）</div>
      </div>
    )
  }
  const slide = slides[activeIdx] || slides[0]
  return (
    <div style={{ maxWidth: 480, borderRadius: 10, overflow: 'hidden', border: '1px solid #e5e7eb', position: 'relative' }}>
      <div style={{ position: 'relative', paddingBottom: '37.5%', background: '#111' }}>
        <img
          src={slide.imageUrl}
          alt={slide.title || ''}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
        {slide.link && (
          <div style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.5)', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 20 }}>🔗 点击跳转</div>
        )}
        {slides.length > 1 && (
          <div style={{ position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 4 }}>
            {slides.map((_, i) => (
              <div key={i} style={{ width: i === activeIdx ? 16 : 6, height: 6, borderRadius: 3, background: i === activeIdx ? '#fff' : 'rgba(255,255,255,0.5)', transition: 'all 0.3s' }} />
            ))}
          </div>
        )}
      </div>
      {slide.title && (
        <div style={{ padding: '8px 12px', background: '#fff', fontSize: 13, fontWeight: 600, color: '#111', borderTop: '1px solid #f3f4f6' }}>{slide.title}</div>
      )}
    </div>
  )
}

/* ============================================================
   图片裁剪弹窗
   ============================================================ */

type BannerSlide = {
  id: string
  imageUrl: string        // 已裁剪的 dataURL 或上传后的服务器 URL
  serverUrl?: string      // 上传后的服务器 URL（用于保存）
  title: string
  link: string
  order: number
  uploading?: boolean
}

function ImageCropModal({
  file,
  onConfirm,
  onCancel,
}: {
  file: File
  onConfirm: (croppedDataUrl: string) => void
  onCancel: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [imgSrc, setImgSrc] = useState('')
  const [imgNaturalW, setImgNaturalW] = useState(0)
  const [imgNaturalH, setImgNaturalH] = useState(0)
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 0, h: 0 })
  const [dragging, setDragging] = useState<null | 'move' | 'tl' | 'tr' | 'bl' | 'br'>(null)
  const dragStart = useRef({ mx: 0, my: 0, cx: 0, cy: 0, cw: 0, ch: 0 })
  const ASPECT = 8 / 3

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setImgSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const onImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    imgRef.current = img
    const nw = img.naturalWidth
    const nh = img.naturalHeight
    setImgNaturalW(nw)
    setImgNaturalH(nh)
    // 初始裁剪框：以图片中心，8:3 比例，尽量大
    const dw = img.clientWidth
    const dh = img.clientHeight
    let cw = dw
    let ch = cw / ASPECT
    if (ch > dh) { ch = dh; cw = ch * ASPECT }
    const cx = (dw - cw) / 2
    const cy = (dh - ch) / 2
    setCrop({ x: cx, y: cy, w: cw, h: ch })
  }

  const handleMouseDown = (e: React.MouseEvent, type: typeof dragging) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(type)
    dragStart.current = { mx: e.clientX, my: e.clientY, cx: crop.x, cy: crop.y, cw: crop.w, ch: crop.h }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !imgRef.current) return
    const img = imgRef.current
    const dw = img.clientWidth
    const dh = img.clientHeight
    const dx = e.clientX - dragStart.current.mx
    const dy = e.clientY - dragStart.current.my
    const { cx, cy, cw, ch } = dragStart.current
    let nx = cx, ny = cy, nw = cw, nh = ch

    if (dragging === 'move') {
      nx = Math.max(0, Math.min(dw - cw, cx + dx))
      ny = Math.max(0, Math.min(dh - ch, cy + dy))
    } else if (dragging === 'br') {
      nw = Math.max(60, Math.min(dw - cx, cw + dx))
      nh = nw / ASPECT
      if (ny + nh > dh) { nh = dh - ny; nw = nh * ASPECT }
    } else if (dragging === 'bl') {
      nw = Math.max(60, Math.min(cx + cw, cw - dx))
      nh = nw / ASPECT
      nx = cx + cw - nw
      if (ny + nh > dh) { nh = dh - ny; nw = nh * ASPECT; nx = cx + cw - nw }
    } else if (dragging === 'tr') {
      nw = Math.max(60, Math.min(dw - cx, cw + dx))
      nh = nw / ASPECT
      ny = cy + ch - nh
      if (ny < 0) { ny = 0; nh = cy + ch; nw = nh * ASPECT }
    } else if (dragging === 'tl') {
      nw = Math.max(60, Math.min(cx + cw, cw - dx))
      nh = nw / ASPECT
      nx = cx + cw - nw
      ny = cy + ch - nh
      if (nx < 0) { nx = 0; nw = cx + cw; nh = nw / ASPECT; ny = cy + ch - nh }
      if (ny < 0) { ny = 0; nh = cy + ch; nw = nh * ASPECT; nx = cx + cw - nw }
    }
    setCrop({ x: nx, y: ny, w: nw, h: nh })
  }

  const handleMouseUp = () => setDragging(null)

  const handleAutoFit = () => {
    if (!imgRef.current) return
    const img = imgRef.current
    const dw = img.clientWidth
    const dh = img.clientHeight
    let cw = dw
    let ch = cw / ASPECT
    if (ch > dh) { ch = dh; cw = ch * ASPECT }
    const cx = (dw - cw) / 2
    const cy = (dh - ch) / 2
    setCrop({ x: cx, y: cy, w: cw, h: ch })
  }

  const handleConfirm = () => {
    if (!imgRef.current || !imgNaturalW) return
    const img = imgRef.current
    const scaleX = imgNaturalW / img.clientWidth
    const scaleY = imgNaturalH / img.clientHeight
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 450
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, crop.x * scaleX, crop.y * scaleY, crop.w * scaleX, crop.h * scaleY, 0, 0, 1200, 450)
    onConfirm(canvas.toDataURL('image/jpeg', 0.92))
  }

  const HANDLE = 10
  const handles = [
    { key: 'tl', x: crop.x - HANDLE / 2, y: crop.y - HANDLE / 2 },
    { key: 'tr', x: crop.x + crop.w - HANDLE / 2, y: crop.y - HANDLE / 2 },
    { key: 'bl', x: crop.x - HANDLE / 2, y: crop.y + crop.h - HANDLE / 2 },
    { key: 'br', x: crop.x + crop.w - HANDLE / 2, y: crop.y + crop.h - HANDLE / 2 },
  ] as const

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: '#fff', borderRadius: 12, padding: 24, width: 680, maxWidth: '95vw', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>裁剪图片</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>拖动裁剪框调整位置，拖动四角调整大小（固定 8:3 比例）</div>
          </div>
          <button onClick={handleAutoFit} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 6, border: '1px solid #d1d5db', background: '#f9fafb', cursor: 'pointer' }}>自动适配</button>
        </div>
        <div
          ref={containerRef}
          style={{ position: 'relative', userSelect: 'none', cursor: dragging === 'move' ? 'grabbing' : 'default', overflow: 'hidden', borderRadius: 8, background: '#111' }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {imgSrc && (
            <img
              src={imgSrc}
              onLoad={onImgLoad}
              draggable={false}
              style={{ display: 'block', maxWidth: '100%', maxHeight: 360, margin: '0 auto', opacity: 0.5 }}
            />
          )}
          {/* 裁剪区域高亮 */}
          {crop.w > 0 && (
            <div
              style={{
                position: 'absolute',
                left: crop.x,
                top: crop.y,
                width: crop.w,
                height: crop.h,
                border: '2px solid #f59e0b',
                boxSizing: 'border-box',
                cursor: 'grab',
                background: 'rgba(255,255,255,0.15)',
              }}
              onMouseDown={(e) => handleMouseDown(e, 'move')}
            >
              {/* 三等分辅助线 */}
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, borderLeft: '1px dashed rgba(255,255,255,0.4)' }} />
                <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, borderLeft: '1px dashed rgba(255,255,255,0.4)' }} />
                <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, borderTop: '1px dashed rgba(255,255,255,0.4)' }} />
                <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, borderTop: '1px dashed rgba(255,255,255,0.4)' }} />
              </div>
            </div>
          )}
          {/* 四角拖拽手柄 */}
          {handles.map(({ key, x, y }) => (
            <div
              key={key}
              style={{ position: 'absolute', left: x, top: y, width: HANDLE, height: HANDLE, background: '#f59e0b', borderRadius: 2, cursor: `${key}-resize`, zIndex: 10 }}
              onMouseDown={(e) => handleMouseDown(e, key)}
            />
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button onClick={onCancel} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontSize: 14 }}>取消</button>
          <button onClick={handleConfirm} style={{ padding: '8px 20px', borderRadius: 8, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>确认裁剪</button>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   ProductRecommend 主组件（接入真实 API）
   ============================================================ */

function ProductRecommend({ session }: { session: AdminSession }) {
  const [tab, setTab] = useState<'announcement' | 'weekly_tool' | 'video_banner'>('announcement')

  /* ── 公告 ── */
  const [annTitle, setAnnTitle] = useState('')
  const [annContent, setAnnContent] = useState('')
  const [annLive, setAnnLive] = useState<{ title: string; content: string } | null>(null)
  const [annDraft, setAnnDraft] = useState<{ title: string; content: string } | null>(null)
  const [annLoading, setAnnLoading] = useState(false)
  const [annSaving, setAnnSaving] = useState(false)
  const [annPublishing, setAnnPublishing] = useState(false)
  const [annScheduleTime, setAnnScheduleTime] = useState('')
  const [annShowSchedule, setAnnShowSchedule] = useState(false)

  /* ── 本周推荐工具 ── */
  const toolList = useApi(() => getResources(session, { type: 'tool', pageSize: 50, status: 'published' }), [session])
  const [toolSearch, setToolSearch] = useState('')
  const [selectedTool, setSelectedTool] = useState<any>(null)
  const [toolLive, setToolLive] = useState<any>(null)
  const [toolDraft, setToolDraft] = useState<any>(null)
  const [toolSaving, setToolSaving] = useState(false)
  const [toolPublishing, setToolPublishing] = useState(false)
  const [toolScheduleTime, setToolScheduleTime] = useState('')
  const [toolShowSchedule, setToolShowSchedule] = useState(false)

  /* ── 视频 Banner ── */
  const [bannerSlides, setBannerSlides] = useState<BannerSlide[]>([])
  const [bannerDraft, setBannerDraft] = useState<BannerSlide[] | null>(null)
  const [bannerLive, setBannerLive] = useState<BannerSlide[]>([])
  const [bannerActiveIdx, setBannerActiveIdx] = useState(0)
  const [bannerSaving, setBannerSaving] = useState(false)
  const [bannerPublishing, setBannerPublishing] = useState(false)
  const [bannerScheduleTime, setBannerScheduleTime] = useState('')
  const [bannerShowSchedule, setBannerShowSchedule] = useState(false)
  const [cropModal, setCropModal] = useState<{ file: File; slideId: string | null } | null>(null)
  const bannerAutoRef = useRef<ReturnType<typeof setInterval> | null>(null)

  /* ── 加载远端数据 ── */
  const loadAll = useCallback(async () => {
    setAnnLoading(true)
    try {
      const [annRes, toolRes, bannerRes] = await Promise.allSettled([
        getSiteConfig(session, 'announcement'),
        getSiteConfig(session, 'weekly_tool'),
        getSiteConfig(session, 'video_banner'),
      ])
      if (annRes.status === 'fulfilled' && annRes.value.value) {
        const v = annRes.value.value as any
        setAnnLive({ title: v.title || '', content: v.content || '' })
        setAnnTitle(v.title || '')
        setAnnContent(v.content || '')
      }
      if (toolRes.status === 'fulfilled' && toolRes.value.value) {
        setToolLive(toolRes.value.value)
        setSelectedTool(toolRes.value.value)
      }
      if (bannerRes.status === 'fulfilled' && bannerRes.value.value) {
        const slides = (bannerRes.value.value as any[]).map((s: any, i: number) => ({
          id: s.id || String(i),
          imageUrl: s.imageUrl || s.serverUrl || '',
          serverUrl: s.serverUrl || s.imageUrl || '',
          title: s.title || '',
          link: s.link || '',
          order: s.order ?? i,
        }))
        setBannerLive(slides)
        setBannerSlides(slides)
      }
    } catch { /* ignore */ }
    setAnnLoading(false)
  }, [session])

  useEffect(() => { loadAll() }, [loadAll])

  /* 视频 Banner 自动轮播预览 */
  useEffect(() => {
    if (bannerAutoRef.current) clearInterval(bannerAutoRef.current)
    if (bannerSlides.length > 1) {
      bannerAutoRef.current = setInterval(() => {
        setBannerActiveIdx(i => (i + 1) % bannerSlides.length)
      }, 3000)
    }
    return () => { if (bannerAutoRef.current) clearInterval(bannerAutoRef.current) }
  }, [bannerSlides.length])

  /* ── 公告操作 ── */
  const handleAnnSaveDraft = () => {
    if (!annTitle.trim()) { showToast('请输入公告标题'); return }
    setAnnDraft({ title: annTitle, content: annContent })
    showToast('已保存为草稿')
  }
  const handleAnnPublish = async () => {
    const target = annDraft || { title: annTitle, content: annContent }
    if (!target.title.trim()) { showToast('请输入公告标题'); return }
    setAnnPublishing(true)
    try {
      await setSiteConfig(session, 'announcement', target)
      setAnnLive(target)
      setAnnDraft(null)
      showToast('公告已更新到社区 ✓')
    } catch (e: any) { showToast(e?.message || '发布失败') }
    setAnnPublishing(false)
  }
  const handleAnnSchedule = async () => {
    if (!annScheduleTime) { showToast('请选择定时发布时间'); return }
    const target = annDraft || { title: annTitle, content: annContent }
    if (!target.title.trim()) { showToast('请输入公告标题'); return }
    const delay = new Date(annScheduleTime).getTime() - Date.now()
    if (delay <= 0) { showToast('请选择未来的时间'); return }
    showToast(`已设置定时发布：${annScheduleTime}`)
    setAnnShowSchedule(false)
    setTimeout(async () => {
      try {
        await setSiteConfig(session, 'announcement', target)
        setAnnLive(target)
        setAnnDraft(null)
        showToast('定时公告已自动发布 ✓')
      } catch { /* ignore */ }
    }, delay)
  }

  /* ── 本周推荐工具操作 ── */
  const handleToolSelect = (tool: any) => {
    setSelectedTool(tool)
    setToolDraft(tool)
  }
  const handleToolPublish = async () => {
    if (!toolDraft && !selectedTool) { showToast('请先选择一个工具'); return }
    const target = toolDraft || selectedTool
    setToolPublishing(true)
    try {
      await setSiteConfig(session, 'weekly_tool', { id: target.id, name: target.name, tagline: target.tagline, description: target.description, icon: target.icon, cover: target.cover, slug: target.slug })
      setToolLive(target)
      setToolDraft(null)
      showToast('本周推荐工具已更新到社区 ✓')
    } catch (e: any) { showToast(e?.message || '发布失败') }
    setToolPublishing(false)
  }
  const handleToolSchedule = async () => {
    if (!toolScheduleTime) { showToast('请选择定时发布时间'); return }
    const target = toolDraft || selectedTool
    if (!target) { showToast('请先选择一个工具'); return }
    const delay = new Date(toolScheduleTime).getTime() - Date.now()
    if (delay <= 0) { showToast('请选择未来的时间'); return }
    showToast(`已设置定时发布：${toolScheduleTime}`)
    setToolShowSchedule(false)
    setTimeout(async () => {
      try {
        await setSiteConfig(session, 'weekly_tool', { id: target.id, name: target.name, tagline: target.tagline, description: target.description, icon: target.icon, cover: target.cover, slug: target.slug })
        setToolLive(target)
        setToolDraft(null)
        showToast('定时工具推荐已自动发布 ✓')
      } catch { /* ignore */ }
    }, delay)
  }

  /* ── 视频 Banner 操作 ── */
  const handleAddSlide = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/jpeg,image/png,image/webp,image/gif'
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      if (file.size > 10 * 1024 * 1024) { showToast('图片不能超过 10MB'); return }
      const tempId = `new_${Date.now()}`
      setCropModal({ file, slideId: tempId })
    }
    input.click()
  }

  const handleCropConfirm = async (croppedDataUrl: string) => {
    if (!cropModal) return
    const slideId = cropModal.slideId!
    setCropModal(null)
    // 将 dataURL 转为 File 并上传
    const blob = await (await fetch(croppedDataUrl)).blob()
    const file = new File([blob], `banner_${Date.now()}.jpg`, { type: 'image/jpeg' })
    const tempSlide: BannerSlide = { id: slideId, imageUrl: croppedDataUrl, title: '', link: '', order: bannerSlides.length, uploading: true }
    setBannerSlides(prev => [...prev, tempSlide])
    try {
      const { url } = await uploadSiteConfigImage(session, file)
      setBannerSlides(prev => prev.map(s => s.id === slideId ? { ...s, imageUrl: url, serverUrl: url, uploading: false } : s))
      setBannerDraft([...bannerSlides.filter(s => s.id !== slideId), { ...tempSlide, imageUrl: url, serverUrl: url, uploading: false }])
      showToast('图片上传成功')
    } catch (e: any) {
      setBannerSlides(prev => prev.filter(s => s.id !== slideId))
      showToast(e?.message || '上传失败')
    }
  }

  const handleCropReplaceConfirm = async (croppedDataUrl: string) => {
    if (!cropModal) return
    const slideId = cropModal.slideId!
    setCropModal(null)
    const blob = await (await fetch(croppedDataUrl)).blob()
    const file = new File([blob], `banner_${Date.now()}.jpg`, { type: 'image/jpeg' })
    setBannerSlides(prev => prev.map(s => s.id === slideId ? { ...s, uploading: true } : s))
    try {
      const { url } = await uploadSiteConfigImage(session, file)
      setBannerSlides(prev => prev.map(s => s.id === slideId ? { ...s, imageUrl: url, serverUrl: url, uploading: false } : s))
      setBannerDraft(bannerSlides.map(s => s.id === slideId ? { ...s, imageUrl: url, serverUrl: url, uploading: false } : s))
      showToast('图片替换成功')
    } catch (e: any) {
      setBannerSlides(prev => prev.map(s => s.id === slideId ? { ...s, uploading: false } : s))
      showToast(e?.message || '上传失败')
    }
  }

  const handleRemoveSlide = (slideId: string) => {
    setBannerSlides(prev => prev.filter(s => s.id !== slideId).map((s, i) => ({ ...s, order: i })))
    setBannerDraft(bannerSlides.filter(s => s.id !== slideId).map((s, i) => ({ ...s, order: i })))
  }

  const handleMoveSlide = (slideId: string, dir: 'up' | 'down') => {
    setBannerSlides(prev => {
      const idx = prev.findIndex(s => s.id === slideId)
      if (idx < 0) return prev
      const next = [...prev]
      const swap = dir === 'up' ? idx - 1 : idx + 1
      if (swap < 0 || swap >= next.length) return prev
      ;[next[idx], next[swap]] = [next[swap], next[idx]]
      return next.map((s, i) => ({ ...s, order: i }))
    })
    setBannerDraft(prev => {
      if (!prev) return prev
      const idx = prev.findIndex(s => s.id === slideId)
      if (idx < 0) return prev
      const next = [...prev]
      const swap = dir === 'up' ? idx - 1 : idx + 1
      if (swap < 0 || swap >= next.length) return prev
      ;[next[idx], next[swap]] = [next[swap], next[idx]]
      return next.map((s, i) => ({ ...s, order: i }))
    })
  }

  const handleUpdateSlideField = (slideId: string, field: 'title' | 'link', value: string) => {
    setBannerSlides(prev => prev.map(s => s.id === slideId ? { ...s, [field]: value } : s))
    setBannerDraft(prev => {
      if (!prev) return bannerSlides.map(s => s.id === slideId ? { ...s, [field]: value } : s)
      return prev.map(s => s.id === slideId ? { ...s, [field]: value } : s)
    })
  }

  const handleBannerPublish = async () => {
    const target = bannerDraft || bannerSlides
    if (!target.length) { showToast('请先添加至少一张图片'); return }
    if (target.some(s => s.uploading)) { showToast('请等待图片上传完成'); return }
    setBannerPublishing(true)
    try {
      const payload = target.map(s => ({ id: s.id, imageUrl: s.serverUrl || s.imageUrl, serverUrl: s.serverUrl || s.imageUrl, title: s.title, link: s.link, order: s.order }))
      await setSiteConfig(session, 'video_banner', payload)
      setBannerLive(target)
      setBannerDraft(null)
      showToast('视频 Banner 已更新到社区 ✓')
    } catch (e: any) { showToast(e?.message || '发布失败') }
    setBannerPublishing(false)
  }

  const handleBannerSchedule = async () => {
    if (!bannerScheduleTime) { showToast('请选择定时发布时间'); return }
    const target = bannerDraft || bannerSlides
    if (!target.length) { showToast('请先添加至少一张图片'); return }
    const delay = new Date(bannerScheduleTime).getTime() - Date.now()
    if (delay <= 0) { showToast('请选择未来的时间'); return }
    showToast(`已设置定时发布：${bannerScheduleTime}`)
    setBannerShowSchedule(false)
    setTimeout(async () => {
      try {
        const payload = target.map(s => ({ id: s.id, imageUrl: s.serverUrl || s.imageUrl, serverUrl: s.serverUrl || s.imageUrl, title: s.title, link: s.link, order: s.order }))
        await setSiteConfig(session, 'video_banner', payload)
        setBannerLive(target)
        setBannerDraft(null)
        showToast('定时 Banner 已自动发布 ✓')
      } catch { /* ignore */ }
    }, delay)
  }

  /* ── 筛选工具列表 ── */
  const filteredTools = useMemo(() => {
    const items = (toolList.data?.items || []) as any[]
    if (!toolSearch.trim()) return items
    const q = toolSearch.toLowerCase()
    return items.filter(t => (t.name || '').toLowerCase().includes(q) || (t.tagline || '').toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q))
  }, [toolList.data, toolSearch])

  if (annLoading) return <Loading />

  return (
    <div style={{ padding: '0 0 40px' }}>
      {/* Tab 切换 */}
      <div style={{ display: 'flex', gap: 0, marginBottom: 24, borderBottom: '2px solid #f3f4f6' }}>
        {([
          { key: 'announcement', label: '📢 平台公告' },
          { key: 'weekly_tool', label: '✦ 本周推荐工具' },
          { key: 'video_banner', label: '🎬 视频 Banner' },
        ] as const).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            style={{
              padding: '10px 20px', border: 'none', background: 'none', cursor: 'pointer', fontSize: 14, fontWeight: tab === key ? 700 : 400,
              color: tab === key ? '#f59e0b' : '#6b7280',
              borderBottom: tab === key ? '2px solid #f59e0b' : '2px solid transparent',
              marginBottom: -2, transition: 'all 0.15s',
            }}
          >{label}</button>
        ))}
      </div>

      {/* ── Tab: 平台公告 ── */}
      {tab === 'announcement' && (
        <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* 左侧编辑区 */}
          <div style={{ flex: '1 1 320px', minWidth: 280 }}>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 16, color: '#111' }}>编辑公告内容</div>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, color: '#374151', marginBottom: 6, fontWeight: 500 }}>公告标题</div>
              <input
                value={annTitle}
                onChange={e => { setAnnTitle(e.target.value); setAnnDraft(null) }}
                placeholder="例：笔记 AI 助手全面升级"
                style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 14, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, color: '#374151', marginBottom: 6, fontWeight: 500 }}>公告内容（副标题）</div>
              <textarea
                value={annContent}
                onChange={e => { setAnnContent(e.target.value); setAnnDraft(null) }}
                placeholder="例：支持收起展开 · 幽灵文本预测 · 场景路由"
                rows={3}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 14, resize: 'vertical', boxSizing: 'border-box' }}
              />
            </div>
            {/* 草稿状态提示 */}
            {annDraft && (
              <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#92400e', marginBottom: 12 }}>
                ✏️ 草稿已保存，点击「更新到社区」发布
              </div>
            )}
            {/* 操作按钮 */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button onClick={handleAnnSaveDraft} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontSize: 13 }}>保存草稿</button>
              <button onClick={handleAnnPublish} disabled={annPublishing} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 13, opacity: annPublishing ? 0.7 : 1 }}>
                {annPublishing ? '发布中...' : '更新到社区'}
              </button>
              <button onClick={() => setAnnShowSchedule(v => !v)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontSize: 13 }}>⏰ 定时</button>
            </div>
            {annShowSchedule && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="datetime-local" value={annScheduleTime} onChange={e => setAnnScheduleTime(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13 }} />
                <button onClick={handleAnnSchedule} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#6b7280', color: '#fff', cursor: 'pointer', fontSize: 13 }}>确认定时</button>
              </div>
            )}
          </div>

          {/* 右侧预览区 */}
          <div style={{ flex: '0 0 auto' }}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#6b7280' }}>预览效果</div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              {annDraft && (
                <div>
                  <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600, marginBottom: 6 }}>草稿（待发布）</div>
                  <SiteAnnouncementPreview title={annDraft.title} content={annDraft.content} />
                </div>
              )}
              <div>
                <div style={{ fontSize: 12, color: annLive ? '#10b981' : '#9ca3af', fontWeight: 600, marginBottom: 6 }}>{annLive ? '当前已发布' : '当前无公告'}</div>
                <SiteAnnouncementPreview title={annTitle} content={annContent} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: 本周推荐工具 ── */}
      {tab === 'weekly_tool' && (
        <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* 左侧工具选择 */}
          <div style={{ flex: '1 1 320px', minWidth: 280 }}>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12, color: '#111' }}>从已上架工具中选择</div>
            <input
              value={toolSearch}
              onChange={e => setToolSearch(e.target.value)}
              placeholder="搜索工具名称..."
              style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 14, marginBottom: 12, boxSizing: 'border-box' }}
            />
            {toolList.loading ? <Loading /> : (
              <div style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
                {filteredTools.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>暂无已上架工具</div>
                ) : filteredTools.map((tool: any) => (
                  <div
                    key={tool.id}
                    onClick={() => handleToolSelect(tool)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
                      cursor: 'pointer', borderBottom: '1px solid #f3f4f6',
                      background: selectedTool?.id === tool.id ? '#fffbeb' : '#fff',
                      transition: 'background 0.1s',
                    }}
                  >
                    {tool.icon ? (
                      <img src={tool.icon} alt="" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
                    ) : (
                      <div style={{ width: 32, height: 32, borderRadius: 6, background: '#f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>🔧</div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, color: '#111', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tool.name}</div>
                      <div style={{ fontSize: 11, color: '#6b7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tool.tagline || tool.description || ''}</div>
                    </div>
                    {selectedTool?.id === tool.id && <span style={{ color: '#f59e0b', fontSize: 16 }}>✓</span>}
                  </div>
                ))}
              </div>
            )}
            {/* 草稿提示 */}
            {toolDraft && toolDraft.id !== toolLive?.id && (
              <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#92400e', marginTop: 12 }}>
                ✏️ 已选择新工具，点击「更新到社区」发布
              </div>
            )}
            {/* 操作按钮 */}
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              <button onClick={handleToolPublish} disabled={toolPublishing || !selectedTool} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 13, opacity: (toolPublishing || !selectedTool) ? 0.7 : 1 }}>
                {toolPublishing ? '发布中...' : '更新到社区'}
              </button>
              <button onClick={() => setToolShowSchedule(v => !v)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontSize: 13 }}>⏰ 定时</button>
            </div>
            {toolShowSchedule && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="datetime-local" value={toolScheduleTime} onChange={e => setToolScheduleTime(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13 }} />
                <button onClick={handleToolSchedule} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#6b7280', color: '#fff', cursor: 'pointer', fontSize: 13 }}>确认定时</button>
              </div>
            )}
          </div>

          {/* 右侧预览 */}
          <div style={{ flex: '0 0 auto' }}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#6b7280' }}>预览效果</div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              {toolDraft && toolDraft.id !== toolLive?.id && (
                <div>
                  <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600, marginBottom: 6 }}>草稿（待发布）</div>
                  <WeeklyToolSidebarPreview tool={toolDraft} />
                </div>
              )}
              <div>
                <div style={{ fontSize: 12, color: toolLive ? '#10b981' : '#9ca3af', fontWeight: 600, marginBottom: 6 }}>{toolLive ? '当前已发布' : '当前未设置'}</div>
                <WeeklyToolSidebarPreview tool={selectedTool} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab: 视频 Banner ── */}
      {tab === 'video_banner' && (
        <div>
          <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {/* 左侧管理区 */}
            <div style={{ flex: '1 1 320px', minWidth: 280 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ fontWeight: 600, fontSize: 15, color: '#111' }}>轮播图管理（最多 5 张）</div>
                <button
                  onClick={handleAddSlide}
                  disabled={bannerSlides.length >= 5}
                  style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: bannerSlides.length >= 5 ? '#e5e7eb' : '#f59e0b', color: bannerSlides.length >= 5 ? '#9ca3af' : '#fff', fontWeight: 600, cursor: bannerSlides.length >= 5 ? 'not-allowed' : 'pointer', fontSize: 13 }}
                >+ 添加图片</button>
              </div>

              {bannerSlides.length === 0 ? (
                <div style={{ border: '2px dashed #d1d5db', borderRadius: 10, padding: '32px 20px', textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>🖼️</div>
                  <div>点击「添加图片」上传轮播图</div>
                  <div style={{ fontSize: 11, marginTop: 4 }}>建议尺寸：1200 × 450px（8:3 比例）</div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {bannerSlides.map((slide, idx) => (
                    <div key={slide.id} style={{ border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
                      <div style={{ display: 'flex', gap: 10, padding: '10px 12px', alignItems: 'center' }}>
                        {/* 缩略图 */}
                        <div
                          style={{ width: 80, height: 30, borderRadius: 4, overflow: 'hidden', flexShrink: 0, background: '#f3f4f6', cursor: 'pointer', position: 'relative' }}
                          onClick={() => {
                            const input = document.createElement('input')
                            input.type = 'file'
                            input.accept = 'image/jpeg,image/png,image/webp,image/gif'
                            input.onchange = (e) => {
                              const file = (e.target as HTMLInputElement).files?.[0]
                              if (!file) return
                              setCropModal({ file, slideId: slide.id })
                            }
                            input.click()
                          }}
                        >
                          {slide.uploading ? (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.3)', color: '#fff', fontSize: 10 }}>上传中...</div>
                          ) : (
                            <>
                              <img src={slide.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 10, opacity: 0, transition: 'opacity 0.2s' }}
                                onMouseEnter={e => (e.currentTarget.style.opacity = '1', e.currentTarget.style.background = 'rgba(0,0,0,0.4)')}
                                onMouseLeave={e => (e.currentTarget.style.opacity = '0', e.currentTarget.style.background = 'rgba(0,0,0,0)')}
                              >更换</div>
                            </>
                          )}
                        </div>
                        {/* 序号和排序 */}
                        <div style={{ fontSize: 12, color: '#9ca3af', flexShrink: 0 }}>#{idx + 1}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <input
                            value={slide.title}
                            onChange={e => handleUpdateSlideField(slide.id, 'title', e.target.value)}
                            placeholder="图片标题（可选）"
                            style={{ width: '100%', padding: '4px 8px', borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12, marginBottom: 4, boxSizing: 'border-box' }}
                          />
                          <input
                            value={slide.link}
                            onChange={e => handleUpdateSlideField(slide.id, 'link', e.target.value)}
                            placeholder="跳转链接（可选，如 /tools/deepseek）"
                            style={{ width: '100%', padding: '4px 8px', borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12, boxSizing: 'border-box' }}
                          />
                        </div>
                        {/* 操作 */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
                          <button onClick={() => handleMoveSlide(slide.id, 'up')} disabled={idx === 0} style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid #e5e7eb', background: '#fff', cursor: idx === 0 ? 'not-allowed' : 'pointer', fontSize: 11, opacity: idx === 0 ? 0.4 : 1 }}>↑</button>
                          <button onClick={() => handleMoveSlide(slide.id, 'down')} disabled={idx === bannerSlides.length - 1} style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid #e5e7eb', background: '#fff', cursor: idx === bannerSlides.length - 1 ? 'not-allowed' : 'pointer', fontSize: 11, opacity: idx === bannerSlides.length - 1 ? 0.4 : 1 }}>↓</button>
                          <button onClick={() => handleRemoveSlide(slide.id)} style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid #fca5a5', background: '#fff', color: '#ef4444', cursor: 'pointer', fontSize: 11 }}>✕</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 草稿提示 */}
              {bannerDraft && (
                <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#92400e', marginTop: 12 }}>
                  ✏️ 已修改轮播图，点击「更新到社区」发布
                </div>
              )}

              {/* 操作按钮 */}
              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <button onClick={handleBannerPublish} disabled={bannerPublishing || !bannerSlides.length} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 13, opacity: (bannerPublishing || !bannerSlides.length) ? 0.7 : 1 }}>
                  {bannerPublishing ? '发布中...' : '更新到社区'}
                </button>
                <button onClick={() => setBannerShowSchedule(v => !v)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer', fontSize: 13 }}>⏰ 定时</button>
              </div>
              {bannerShowSchedule && (
                <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="datetime-local" value={bannerScheduleTime} onChange={e => setBannerScheduleTime(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 13 }} />
                  <button onClick={handleBannerSchedule} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#6b7280', color: '#fff', cursor: 'pointer', fontSize: 13 }}>确认定时</button>
                </div>
              )}
            </div>

            {/* 右侧预览 */}
            <div style={{ flex: '0 0 auto' }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12, color: '#6b7280' }}>预览效果（自动轮播）</div>
              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                {bannerDraft && (
                  <div>
                    <div style={{ fontSize: 12, color: '#f59e0b', fontWeight: 600, marginBottom: 6 }}>草稿（待发布）</div>
                    <VideoBannerCarouselPreview slides={bannerDraft} activeIdx={bannerActiveIdx % Math.max(bannerDraft.length, 1)} />
                  </div>
                )}
                <div>
                  <div style={{ fontSize: 12, color: bannerLive.length ? '#10b981' : '#9ca3af', fontWeight: 600, marginBottom: 6 }}>{bannerLive.length ? '当前已发布' : '当前未设置'}</div>
                  <VideoBannerCarouselPreview slides={bannerSlides} activeIdx={bannerActiveIdx % Math.max(bannerSlides.length, 1)} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 图片裁剪弹窗 */}
      {cropModal && (
        <ImageCropModal
          file={cropModal.file}
          onConfirm={bannerSlides.some(s => s.id === cropModal.slideId) ? handleCropReplaceConfirm : handleCropConfirm}
          onCancel={() => setCropModal(null)}
        />
      )}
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
        {loading ? <Loading /> : error ? (
            /表.*不存在|does not exist|TrackDailyMetric|TrackEvent|TrackRule/i.test(error) ? (
              <div style={{ padding: 24, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 8 }}>
                <div style={{ color: '#c2410c', fontWeight: 600, marginBottom: 8 }}>⚠️ 埋点数据表尚未初始化</div>
                <div style={{ color: '#7c2d12', fontSize: 13, lineHeight: 1.7 }}>
                  需要在后端服务器运行一次数据库迁移，创建埋点相关表。
                  <br />推荐命令：
                  <code style={{ display: 'inline-block', background: '#fff', padding: '2px 8px', margin: '0 4px', borderRadius: 4, fontSize: 12 }}>
                    cd backend && npx prisma migrate deploy
                  </code>
                  <br />或开发环境快速同步：
                  <code style={{ display: 'inline-block', background: '#fff', padding: '2px 8px', margin: '0 4px', borderRadius: 4, fontSize: 12 }}>
                    cd backend && npx prisma db push
                  </code>
                  <br />
                  迁移 SQL 位于 <code>backend/prisma/migrations/20260426_track_v2/migration.sql</code>
                </div>
              </div>
            ) : <div style={{ color: '#ef4444' }}>{error}</div>
          )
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
