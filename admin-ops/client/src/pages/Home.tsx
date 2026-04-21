/*
Design reminder — 黑曜作战室：本页不是普通 SaaS 仪表盘，而是运营指挥中枢。
保持深色低照度、切角面板、窄体标题、等宽数字、明确的任务流和审计反馈。
任何新增 UI 选择都必须强化“控制、追踪、处置”的后台气质，而不是削弱它。
*/

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  ChevronRight,
  CircleDashed,
  Clock3,
  FileWarning,
  Fingerprint,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Radar,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Siren,
  SquareDashedMousePointer,
  UserCog,
  WalletCards,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  DEFAULT_API_BASE,
  type AdminSession,
  batchReviewWithdrawals,
  createTestTopup,
  getAuditLogs,
  getBankAccounts,
  getNotes,
  getOrders,
  getOverview,
  getPosts,
  getReports,
  getResources,
  getSystemMonitor,
  getUsers,
  getVerifications,
  getWithdrawals,
  loginAdmin,
  resolveOrderDispute,
  resolveReport,
  reviewNote,
  reviewPost,
  reviewResource,
  updateUserStatus,
} from '@/lib/admin-api'
import { toast } from 'sonner'

type NavKey = 'overview' | 'users' | 'content' | 'finance' | 'orders' | 'system'

type DashboardPayload = {
  overview: any
  users: any[]
  posts: any[]
  notes: any[]
  resources: any[]
  reports: any[]
  verifications: any[]
  bankAccounts: any[]
  withdrawals: any[]
  orders: any[]
  logs: any[]
  system: any
}

const heroMain = 'https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/iJCGgmrpvcyQL3ErdWrWWn/kapibala-admin-hero-01-25D7RpQB4K2NomAouvKH9A.webp'
const heroFinance = 'https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/iJCGgmrpvcyQL3ErdWrWWn/kapibala-admin-hero-02-kXdR2FFfrQGfmCSX77DvyZ.webp'
const heroVertical = 'https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/iJCGgmrpvcyQL3ErdWrWWn/kapibala-admin-hero-03-CzXL5RNhMEyp34XKufZ7hU.webp'
const sessionStorageKey = 'kapibala-admin-session'

const navItems: Array<{ key: NavKey; label: string; icon: typeof LayoutDashboard; subtitle: string }> = [
  { key: 'overview', label: '态势总览', icon: LayoutDashboard, subtitle: '全局指标与待处理队列' },
  { key: 'users', label: '用户管控', icon: UserCog, subtitle: '账号检索、冻结与恢复' },
  { key: 'content', label: '内容审核', icon: SquareDashedMousePointer, subtitle: '帖子与笔记治理台' },
  { key: 'finance', label: '资金审核', icon: Banknote, subtitle: '实名、银行卡与提现' },
  { key: 'orders', label: '订单纠纷', icon: WalletCards, subtitle: '服务订单争议处置' },
  { key: 'system', label: '系统监控', icon: Radar, subtitle: '审计日志与运行态' },
]

function formatCurrency(value: number | null | undefined) {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'CNY',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function formatCompactNumber(value: number | null | undefined) {
  return new Intl.NumberFormat('zh-CN', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(Number(value || 0))
}

function formatDate(value: string | Date | null | undefined) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function userInitial(name?: string) {
  return (name || 'K').slice(0, 1).toUpperCase()
}

function statusTone(status?: string) {
  const key = String(status || '').toLowerCase()
  if (['success', 'active', 'verified', 'published', 'completed', 'approved'].includes(key)) return 'emerald'
  if (['risk_review', 'risk_hold', 'risk_blocked', 'removed', 'rejected', 'failed'].includes(key)) return 'rose'
  if (['pending', 'under_review', 'processing', 'in_progress', 'hidden'].includes(key)) return 'amber'
  return 'slate'
}

function StatusPill({ label }: { label?: string }) {
  const tone = statusTone(label)
  return <span className={`status-pill status-pill--${tone}`}>{label || 'unknown'}</span>
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="obsidian-card">
      <CardContent className="space-y-4 p-5">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.34em] text-slate-400">
          <span>{label}</span>
          <CircleDashed className="h-4 w-4 text-cyan-300/70" />
        </div>
        <div className="obsidian-metric">{value}</div>
        <p className="text-sm leading-6 text-slate-400">{hint}</p>
      </CardContent>
    </Card>
  )
}

function SectionHeader({ kicker, title, summary, action }: { kicker: string; title: string; summary: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5 border-b border-white/10 pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-3">
        <div className="text-[11px] uppercase tracking-[0.4em] text-amber-300/70">{kicker}</div>
        <h2 className="font-display text-3xl uppercase tracking-[0.12em] text-white sm:text-4xl">{title}</h2>
        <p className="max-w-3xl text-sm leading-7 text-slate-400">{summary}</p>
      </div>
      {action}
    </div>
  )
}

function MiniSeries({ title, items }: { title: string; items: Array<{ label: string; count?: number; amount?: number }> }) {
  const max = Math.max(...items.map((item) => Number(item.count ?? item.amount ?? 0)), 1)
  return (
    <Card className="obsidian-card">
      <CardContent className="space-y-4 p-5">
        <div className="text-[11px] uppercase tracking-[0.32em] text-slate-400">{title}</div>
        <div className="space-y-4">
          {items.map((item) => {
            const value = Number(item.count ?? item.amount ?? 0)
            return (
              <div key={item.label} className="space-y-2">
                <div className="flex items-center justify-between gap-4 text-sm text-slate-300">
                  <span>{item.label}</span>
                  <span className="font-mono text-cyan-200">{item.amount !== undefined ? formatCurrency(value) : value}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/5">
                  <div className="h-full rounded-full bg-[linear-gradient(90deg,rgba(34,211,238,0.8),rgba(245,158,11,0.9))]" style={{ width: `${(value / max) * 100}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function Home() {
  const [session, setSession] = useState<AdminSession | null>(() => {
    if (typeof window === 'undefined') return null
    try {
      const raw = window.localStorage.getItem(sessionStorageKey)
      return raw ? (JSON.parse(raw) as AdminSession) : null
    } catch {
      return null
    }
  })
  const [apiBase, setApiBase] = useState(() => session?.apiBase || DEFAULT_API_BASE)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [activeView, setActiveView] = useState<NavKey>('overview')
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [withdrawSelection, setWithdrawSelection] = useState<string[]>([])
  const [testTopupKeyword, setTestTopupKeyword] = useState('buyer_demo@kapibala.com')
  const [testTopupAmount, setTestTopupAmount] = useState('200')
  const [testTopupNote, setTestTopupNote] = useState('商业化联调测试充值')
  const [dashboard, setDashboard] = useState<DashboardPayload>({
    overview: null,
    users: [],
    posts: [],
    notes: [],
    resources: [],
    reports: [],
    verifications: [],
    bankAccounts: [],
    withdrawals: [],
    orders: [],
    logs: [],
    system: null,
  })

  const resetDashboard = useCallback(() => {
    setDashboard({
      overview: null,
      users: [],
      posts: [],
      notes: [],
      resources: [],
      reports: [],
      verifications: [],
      bankAccounts: [],
      withdrawals: [],
      orders: [],
      logs: [],
      system: null,
    })
  }, [])

  const saveSession = useCallback((next: AdminSession | null) => {
    setSession(next)
    if (typeof window === 'undefined') return
    if (!next) {
      window.localStorage.removeItem(sessionStorageKey)
      return
    }
    window.localStorage.setItem(sessionStorageKey, JSON.stringify(next))
  }, [])

  const logout = useCallback((reason?: string) => {
    saveSession(null)
    resetDashboard()
    if (reason) {
      toast.error(reason)
      return
    }
    toast.success('已断开后台连接')
  }, [resetDashboard, saveSession])

  const handleSessionError = useCallback((error: unknown, fallback: string) => {
    const message = error instanceof Error ? error.message : fallback
    if (/unauthorized|401|token/i.test(String(message).toLowerCase())) {
      logout('管理员会话已过期，请重新登录')
      return true
    }
    toast.error(message)
    return false
  }, [logout])

  const refreshDashboard = useCallback(async (nextSession = session, nextQuery = query) => {
    if (!nextSession) return
    setLoading(true)
    try {
      const [overview, users, posts, notes, resources, reports, verifications, bankAccounts, withdrawals, orders, logs, system] = await Promise.all([
        getOverview(nextSession),
        getUsers(nextSession, nextQuery),
        getPosts(nextSession, nextQuery),
        getNotes(nextSession, nextQuery),
        getResources(nextSession, nextQuery),
        getReports(nextSession, nextQuery),
        getVerifications(nextSession, 'all'),
        getBankAccounts(nextSession, 'all'),
        getWithdrawals(nextSession, 'all'),
        getOrders(nextSession, 'all'),
        getAuditLogs(nextSession),
        getSystemMonitor(nextSession),
      ])

      setDashboard({
        overview,
        users: users.items,
        posts: posts.items,
        notes: notes.items,
        resources: resources.items,
        reports: reports.items,
        verifications: verifications.items,
        bankAccounts: bankAccounts.items,
        withdrawals: withdrawals.items,
        orders: orders.items,
        logs: logs.items,
        system,
      })
    } catch (error) {
      handleSessionError(error, '数据拉取失败')
    } finally {
      setLoading(false)
    }
  }, [handleSessionError, query, session])

  useEffect(() => {
    if (!session) return
    refreshDashboard(session)
  }, [session, refreshDashboard])

  const handleLogin = async () => {
    if (!username || !password) {
      toast.error('请输入管理员账号和密码')
      return
    }
    setLoading(true)
    try {
      const nextSession = await loginAdmin({ apiBase, username, password })
      if (!['admin', 'moderator'].includes(String(nextSession.user.role || '').toLowerCase())) {
        throw new Error('当前账号不具备后台权限')
      }
      saveSession(nextSession)
      setPassword('')
      toast.success('指挥台连接成功')
    } catch (error) {
      const message = error instanceof Error ? error.message : '登录失败'
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }

  const handleSearch = async () => {
    await refreshDashboard(session, query)
  }

  const handleUserAction = async (id: string, action: 'suspend' | 'activate') => {
    if (!session) return
    const reason = window.prompt(action === 'suspend' ? '请输入冻结原因' : '请输入恢复原因（可选）') || undefined
    try {
      await updateUserStatus(session, id, action, reason)
      toast.success(action === 'suspend' ? '账号已冻结' : '账号已恢复')
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '用户状态更新失败')
    }
  }

  const handlePostReview = async (id: string, action: Parameters<typeof reviewPost>[2]) => {
    if (!session) return
    const reason = window.prompt('请输入处理说明（可选）') || undefined
    try {
      await reviewPost(session, id, action, reason)
      toast.success(`帖子已执行 ${action}`)
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '帖子处理失败')
    }
  }

  const handleNoteReview = async (id: string, action: Parameters<typeof reviewNote>[2]) => {
    if (!session) return
    const reason = window.prompt('请输入处理说明（可选）') || undefined
    try {
      await reviewNote(session, id, action, reason)
      toast.success(`笔记已执行 ${action}`)
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '笔记处理失败')
    }
  }

  const handleResourceReview = async (resource: any, action: Parameters<typeof reviewResource>[3]) => {
    if (!session) return
    const reason = window.prompt('请输入资源治理说明（可选）') || undefined
    try {
      await reviewResource(session, resource.sourceType, resource.id, action, reason)
      toast.success('资源状态已更新')
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '资源治理失败')
    }
  }

  const handleReportResolve = async (id: string, action: Parameters<typeof resolveReport>[2]) => {
    if (!session) return
    const reason = window.prompt(action === 'accept' ? '请输入处置说明' : '请输入处理备注（可选）') || undefined
    try {
      await resolveReport(session, id, action, reason)
      toast.success(action === 'accept' ? '举报已处置并已联动目标对象' : action === 'reviewing' ? '举报已标记为跟进中' : '举报已驳回')
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '举报处置失败')
    }
  }

  const handleWithdrawalBatch = async (decision: Parameters<typeof batchReviewWithdrawals>[2]) => {
    if (!session || withdrawSelection.length === 0) {
      toast.error('请先勾选提现申请')
      return
    }
    const reason = window.prompt('请输入批量审核说明（可选）') || undefined
    try {
      const result = await batchReviewWithdrawals(session, withdrawSelection, decision, reason)
      toast.success(`已处理 ${result.processed} 笔提现申请`)
      setWithdrawSelection([])
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '提现批处理失败')
    }
  }

  const handleTestTopup = async () => {
    if (!session) return
    const amount = Number(testTopupAmount)
    if (!testTopupKeyword.trim()) {
      toast.error('请输入待充值用户的邮箱、昵称或用户名')
      return
    }
    if (!amount || amount <= 0) {
      toast.error('请输入有效充值金额')
      return
    }
    try {
      const result = await createTestTopup(session, {
        keyword: testTopupKeyword.trim(),
        amount,
        note: testTopupNote.trim() || undefined,
        channel: 'mock',
      })
      toast.success(`测试充值已到账：${result.item.userLabel} +${formatCurrency(result.item.amount)}`)
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '测试充值失败')
    }
  }

  const handleOrderDispute = async (id: string, action: Parameters<typeof resolveOrderDispute>[2]) => {
    if (!session) return
    const reason = window.prompt('请输入纠纷处理说明（可选）') || undefined
    try {
      await resolveOrderDispute(session, id, action, reason)
      toast.success(`订单已执行 ${action}`)
      await refreshDashboard(session)
    } catch (error) {
      handleSessionError(error, '订单处置失败')
    }
  }

  const overviewCards = useMemo(() => {
    const cards = dashboard.overview?.cards
    if (!cards) return []
    return [
      { label: '活跃账号', value: formatCompactNumber(cards.activeUsers7d), hint: '近 7 日登录且未被冻结的用户规模。' },
      { label: '内容库存', value: formatCompactNumber((cards.totalPosts || 0) + (cards.totalNotes || 0)), hint: '帖子与笔记总量，用于判断审核压力。' },
      { label: '待审提现', value: formatCompactNumber(cards.pendingWithdrawals), hint: '当前仍需审核、处理或放款的提现申请数。' },
      { label: '平台收入', value: formatCurrency(cards.platformFeeTotal), hint: '结算台账累积的平台手续费总额。' },
    ]
  }, [dashboard.overview])

  const currentHero = activeView === 'finance' ? heroFinance : heroMain

  if (!session) {
    return (
      <div className="min-h-screen bg-[#06090f] text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.14),transparent_26%),radial-gradient(circle_at_bottom_right,rgba(245,158,11,0.08),transparent_24%)]" />
        <div className="absolute inset-0 opacity-40" style={{ backgroundImage: 'linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.05) 1px, transparent 1px)', backgroundSize: '34px 34px' }} />
        <div className="relative mx-auto grid min-h-screen max-w-[1500px] gap-8 px-6 py-8 lg:grid-cols-[0.92fr_1.08fr] lg:px-10 xl:px-16">
          <div className="flex flex-col justify-between gap-8">
            <div className="obsidian-surface overflow-hidden p-7 sm:p-8">
              <div className="mb-10 flex items-start justify-between gap-6">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.42em] text-cyan-200/70">Kapibala Admin Ops</div>
                  <h1 className="mt-4 font-display text-4xl uppercase tracking-[0.16em] text-white sm:text-5xl">黑曜作战室</h1>
                </div>
                <Badge className="obsidian-badge">Secure Link</Badge>
              </div>
              <p className="max-w-xl text-sm leading-7 text-slate-300">
                独立管理平台已接入真实管理员接口，包括用户管控、内容治理、资金审核、订单纠纷与系统监控。当前界面强调“指挥、处置、留痕”三条主线，适合运营与风控协同使用。
              </p>
              <div className="mt-10 grid gap-4 sm:grid-cols-2">
                <div className="obsidian-mini-panel">
                  <ShieldCheck className="mb-3 h-5 w-5 text-cyan-200" />
                  <div className="font-display text-xl uppercase tracking-[0.14em] text-white">真实后台链路</div>
                  <p className="mt-2 text-sm leading-6 text-slate-400">默认直连已经暴露的管理员 API，无需额外改造即可拉取实时后台数据。</p>
                </div>
                <div className="obsidian-mini-panel">
                  <Fingerprint className="mb-3 h-5 w-5 text-amber-200" />
                  <div className="font-display text-xl uppercase tracking-[0.14em] text-white">可追踪审批</div>
                  <p className="mt-2 text-sm leading-6 text-slate-400">所有高风险动作面向批量审核、状态更新与审计留痕设计，操作更接近真实运营工作流。</p>
                </div>
              </div>
            </div>

            <Card className="obsidian-card max-w-xl">
              <CardContent className="space-y-5 p-7">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.38em] text-amber-300/70">连接控制总线</div>
                    <div className="mt-2 font-display text-2xl uppercase tracking-[0.14em] text-white">管理员登录</div>
                  </div>
                  {loading ? <LoaderCircle className="h-5 w-5 animate-spin text-cyan-300" /> : <Siren className="h-5 w-5 text-cyan-300" />}
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="obsidian-label">API Base URL</label>
                    <Input value={apiBase} onChange={(event) => setApiBase(event.target.value)} className="obsidian-input" />
                  </div>
                  <div>
                    <label className="obsidian-label">管理员账号</label>
                    <Input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="username" className="obsidian-input" />
                  </div>
                  <div>
                    <label className="obsidian-label">密码</label>
                    <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••" className="obsidian-input" onKeyDown={(event) => event.key === 'Enter' && handleLogin()} />
                  </div>
                </div>
                <Button className="obsidian-primary w-full" onClick={handleLogin} disabled={loading}>
                  {loading ? '连接中...' : '进入指挥台'}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
                <p className="text-xs leading-6 text-slate-500">如本地后端地址变化，可直接改写上方入口。登录后所有视图将实时拉取管理员接口数据。</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-rows-[1.1fr_0.9fr]">
            <div className="obsidian-hero overflow-hidden">
              <img src={heroMain} alt="Kapibala 管理平台作战室背景" className="h-full w-full object-cover opacity-70" />
              <div className="hero-overlay">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.38em] text-cyan-200/70">Operations Command</div>
                  <div className="mt-4 max-w-2xl font-display text-5xl uppercase tracking-[0.14em] text-white xl:text-6xl">内容、资金、风控，在同一张战情桌上闭环</div>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="hero-stat">
                    <div className="hero-stat__label">User Control</div>
                    <div className="hero-stat__value">Suspend / Restore</div>
                  </div>
                  <div className="hero-stat">
                    <div className="hero-stat__label">Finance Review</div>
                    <div className="hero-stat__value">KYC / Cards / Withdraw</div>
                  </div>
                  <div className="hero-stat">
                    <div className="hero-stat__label">Audit Trail</div>
                    <div className="hero-stat__value">Realtime Logs</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1fr_0.84fr]">
              <div className="obsidian-surface p-6">
                <div className="text-[11px] uppercase tracking-[0.36em] text-amber-300/70">值班说明</div>
                <div className="mt-3 font-display text-2xl uppercase tracking-[0.12em] text-white">上线策略</div>
                <div className="mt-5 grid gap-4 text-sm text-slate-300 sm:grid-cols-2">
                  <div className="obsidian-mini-panel">
                    <AlertTriangle className="mb-3 h-5 w-5 text-amber-200" />
                    <div className="font-display text-lg uppercase tracking-[0.12em] text-white">优先清空待审队列</div>
                    <p className="mt-2 leading-6 text-slate-400">先处理实名、银行卡和提现，再进入内容治理和订单纠纷，减少资金风险积压。</p>
                  </div>
                  <div className="obsidian-mini-panel">
                    <FileWarning className="mb-3 h-5 w-5 text-cyan-200" />
                    <div className="font-display text-lg uppercase tracking-[0.12em] text-white">所有动作即时留痕</div>
                    <p className="mt-2 leading-6 text-slate-400">系统监控页会同步显示后台操作日志，适合日常交接与事故回溯。</p>
                  </div>
                </div>
              </div>
              <div className="obsidian-vertical-card overflow-hidden">
                <img src={heroVertical} alt="内容治理视觉背景" className="h-full w-full object-cover opacity-80" />
                <div className="vertical-card__overlay">
                  <div className="text-[11px] uppercase tracking-[0.36em] text-cyan-200/70">Content Governance</div>
                  <div className="mt-3 font-display text-2xl uppercase tracking-[0.12em] text-white">帖子与笔记治理通道</div>
                  <p className="mt-4 text-sm leading-7 text-slate-300">支持帖子下架、恢复、置顶、隐藏，以及笔记公开、私有与加星处理。</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#05080e] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(34,211,238,0.12),transparent_20%),radial-gradient(circle_at_bottom_left,rgba(245,158,11,0.08),transparent_24%)]" />
      <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.04) 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
      <div className="relative grid min-h-screen lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="border-r border-white/10 bg-black/30 p-5 backdrop-blur-xl">
          <div className="obsidian-surface p-5">
            <div className="text-[11px] uppercase tracking-[0.36em] text-cyan-200/70">Kapibala Ops</div>
            <div className="mt-4 flex items-center gap-3">
              <Avatar className="h-11 w-11 border border-white/15 bg-white/5">
                <AvatarFallback className="bg-transparent font-mono text-cyan-200">{userInitial(session.user.nickname)}</AvatarFallback>
              </Avatar>
              <div>
                <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">{session.user.nickname || session.user.username}</div>
                <div className="text-xs uppercase tracking-[0.26em] text-slate-500">{session.user.role}</div>
              </div>
            </div>
            <p className="mt-5 text-sm leading-7 text-slate-400">已连接真实管理员总线。左侧为工作域切换，右侧为当前处置视图。</p>
          </div>

          <nav className="mt-6 space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = activeView === item.key
              return (
                <button key={item.key} className={`nav-rail ${active ? 'nav-rail--active' : ''}`} onClick={() => setActiveView(item.key)}>
                  <div className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    <div className="text-left">
                      <div className="font-display text-lg uppercase tracking-[0.12em]">{item.label}</div>
                      <div className="text-xs text-slate-500">{item.subtitle}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )
            })}
          </nav>

          <div className="mt-6 rounded-[20px] border border-amber-300/15 bg-[linear-gradient(180deg,rgba(245,158,11,0.08),rgba(15,23,42,0.2))] p-4">
            <div className="text-[11px] uppercase tracking-[0.36em] text-amber-300/70">API Relay</div>
            <div className="mt-3 break-all font-mono text-xs leading-6 text-slate-400">{session.apiBase}</div>
          </div>
        </aside>

        <main className="flex min-h-screen flex-col overflow-hidden">
          <header className="border-b border-white/10 px-6 py-5 backdrop-blur-xl xl:px-8">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex items-center gap-4">
                <div className="relative h-14 w-28 overflow-hidden rounded-[18px] border border-white/10">
                  <img src={currentHero} alt="当前工作域背景" className="h-full w-full object-cover opacity-80" />
                  <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(2,6,23,0.25),rgba(2,6,23,0.7))]" />
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-[0.36em] text-cyan-200/70">Duty Console</div>
                  <div className="mt-2 font-display text-3xl uppercase tracking-[0.12em] text-white">{navItems.find((item) => item.key === activeView)?.label}</div>
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3 rounded-[18px] border border-white/10 bg-white/5 px-4 py-2">
                  <Search className="h-4 w-4 text-slate-400" />
                  <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && handleSearch()} placeholder="按用户名、标题、银行、订单检索" className="min-w-[220px] bg-transparent text-sm text-white outline-none placeholder:text-slate-500" />
                </div>
                <Button className="obsidian-secondary" onClick={() => refreshDashboard(session)} disabled={loading}>
                  {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}刷新
                </Button>
                <Button variant="outline" className="obsidian-ghost" onClick={() => logout()}>
                  <LogOut className="mr-2 h-4 w-4" />断开
                </Button>
              </div>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-6 py-6 xl:px-8 xl:py-8">
            <div className="mx-auto max-w-[1450px] space-y-8">
              {activeView === 'overview' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="Global Situation"
                    title="今日态势总览"
                    summary="这里聚合后台刚接入的真实管理员指标，方便值班人员优先识别活跃用户、风险队列与平台收入状态。"
                    action={<Badge className="obsidian-badge">实时拉取</Badge>}
                  />
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {overviewCards.map((card) => (
                      <MetricCard key={card.label} {...card} />
                    ))}
                  </div>
                  <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
                    <div className="obsidian-hero min-h-[320px] overflow-hidden">
                      <img src={heroMain} alt="总览背景" className="h-full w-full object-cover opacity-65" />
                      <div className="hero-overlay">
                        <div>
                          <div className="text-[11px] uppercase tracking-[0.38em] text-cyan-200/70">Priority Queues</div>
                          <div className="mt-4 font-display text-4xl uppercase tracking-[0.14em] text-white">先清待审，再做治理</div>
                          <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300">根据当前总览，最适合首先处理资金与实名审核，再进入内容下架和订单纠纷。所有高风险动作都将在日志中心同步留痕。</p>
                        </div>
                        <div className="grid gap-4 md:grid-cols-3">
                          <div className="hero-stat">
                            <div className="hero-stat__label">Pending Withdraw</div>
                            <div className="hero-stat__value">{dashboard.overview?.cards?.pendingWithdrawals ?? 0}</div>
                          </div>
                          <div className="hero-stat">
                            <div className="hero-stat__label">Pending KYC</div>
                            <div className="hero-stat__value">{dashboard.overview?.cards?.pendingVerifications ?? 0}</div>
                          </div>
                          <div className="hero-stat">
                            <div className="hero-stat__label">Bank Review</div>
                            <div className="hero-stat__value">{dashboard.overview?.cards?.pendingBankAccounts ?? 0}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <MiniSeries title="7 日新增用户" items={dashboard.overview?.series?.users || []} />
                  </div>
                  <div className="grid gap-6 xl:grid-cols-3">
                    <MiniSeries title="7 日内容新增" items={dashboard.overview?.series?.content || []} />
                    <MiniSeries title="7 日订单新增" items={dashboard.overview?.series?.orders || []} />
                    <MiniSeries title="7 日交易流水" items={dashboard.overview?.series?.revenue || []} />
                  </div>
                </section>
              )}

              {activeView === 'users' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="User Control"
                    title="账号管控台"
                    summary="支持基于真实管理员接口进行用户搜索、冻结与恢复。默认展示最近注册或最近被拉取到的账号。"
                  />
                  <div className="grid gap-4 xl:grid-cols-2">
                    {dashboard.users.map((user) => (
                      <Card key={user.id} className="obsidian-card">
                        <CardContent className="space-y-4 p-5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-center gap-4">
                              <Avatar className="h-12 w-12 border border-white/10 bg-white/5">
                                <AvatarFallback className="bg-transparent font-mono text-cyan-200">{userInitial(user.nickname || user.username)}</AvatarFallback>
                              </Avatar>
                              <div>
                                <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">{user.nickname || user.username}</div>
                                <div className="text-sm text-slate-400">@{user.username} · {user.email || user.phone || '无联系方式'}</div>
                              </div>
                            </div>
                            <StatusPill label={user.status} />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">内容数</span><span className="obsidian-mini-panel__value">{user.counts?.posts || 0} / {user.counts?.notes || 0}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">可用余额</span><span className="obsidian-mini-panel__value">{formatCurrency(user.wallet?.available)}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">实名认证</span><span className="obsidian-mini-panel__value">{user.verification?.status || 'none'}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">最近登录</span><span className="obsidian-mini-panel__value">{formatDate(user.lastLoginAt)}</span></div>
                          </div>
                          <div className="flex flex-wrap gap-3">
                            {user.status === 'active' ? (
                              <Button className="obsidian-danger" onClick={() => handleUserAction(user.id, 'suspend')}>冻结账号</Button>
                            ) : (
                              <Button className="obsidian-primary" onClick={() => handleUserAction(user.id, 'activate')}>恢复账号</Button>
                            )}
                            <Badge className="obsidian-badge">{user.role}</Badge>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </section>
              )}

              {activeView === 'content' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="Content Governance"
                    title="内容审核工作台"
                    summary="帖子、笔记、资源与举报现在共用一个真实治理台：先识别对象状态，再执行下架、公开、暂停、驳回或联动处置。所有动作都会写入审计并尽量通知对应用户。"
                  />
                  <div className="grid gap-6 xl:grid-cols-[1.12fr_0.88fr]">
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Shield className="h-5 w-5 text-cyan-300" />
                        <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">帖子治理</div>
                      </div>
                      {dashboard.posts.map((post) => (
                        <Card key={post.id} className="obsidian-card">
                          <CardContent className="space-y-4 p-5">
                            <div className="flex items-start justify-between gap-4">
                              <div>
                                <div className="font-display text-2xl uppercase tracking-[0.1em] text-white">{post.title}</div>
                                <div className="mt-1 text-sm text-slate-400">{post.author?.nickname || post.author?.username} · {formatDate(post.updatedAt)}</div>
                              </div>
                              <StatusPill label={post.status} />
                            </div>
                            <p className="text-sm leading-7 text-slate-400">{post.excerpt || '暂无摘要。'}</p>
                            <div className="flex flex-wrap gap-2">
                              <Button className="obsidian-primary" onClick={() => handlePostReview(post.id, 'publish')}>发布</Button>
                              <Button className="obsidian-secondary" onClick={() => handlePostReview(post.id, 'hide')}>隐藏</Button>
                              <Button className="obsidian-secondary" onClick={() => handlePostReview(post.id, 'feature')}>推荐</Button>
                              <Button className="obsidian-secondary" onClick={() => handlePostReview(post.id, 'restore')}>恢复</Button>
                              <Button className="obsidian-danger" onClick={() => handlePostReview(post.id, 'takedown')}>下架</Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                    <div className="space-y-4">
                      <div className="obsidian-vertical-card overflow-hidden min-h-[260px]">
                        <img src={heroVertical} alt="内容审核背景" className="h-full w-full object-cover opacity-70" />
                        <div className="vertical-card__overlay justify-end">
                          <div className="text-[11px] uppercase tracking-[0.38em] text-amber-200/70">Notes Governance</div>
                          <div className="mt-2 font-display text-3xl uppercase tracking-[0.12em] text-white">笔记公共性与内容分发</div>
                        </div>
                      </div>
                      {dashboard.notes.map((note) => (
                        <Card key={note.id} className="obsidian-card">
                          <CardContent className="space-y-4 p-5">
                            <div className="flex items-start justify-between gap-4">
                              <div>
                                <div className="font-display text-2xl uppercase tracking-[0.1em] text-white">{note.title}</div>
                                <div className="mt-1 text-sm text-slate-400">{note.owner?.nickname || note.owner?.username} · {formatDate(note.updatedAt)}</div>
                              </div>
                              <StatusPill label={note.status} />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Badge className="obsidian-badge">{note.wordCount || 0} words</Badge>
                              {(note.tags || []).slice(0, 3).map((tag: string) => <Badge key={tag} className="obsidian-badge">{tag}</Badge>)}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button className="obsidian-primary" onClick={() => handleNoteReview(note.id, 'make_public')}>设为公开</Button>
                              <Button className="obsidian-secondary" onClick={() => handleNoteReview(note.id, 'make_private')}>设为私有</Button>
                              <Button className="obsidian-secondary" onClick={() => handleNoteReview(note.id, 'pin')}>置顶</Button>
                              <Button className="obsidian-secondary" onClick={() => handleNoteReview(note.id, 'unpin')}>取消置顶</Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-6 xl:grid-cols-[0.92fr_1.08fr]">
                    <Card className="obsidian-card">
                      <CardContent className="space-y-4 p-5">
                        <div className="flex items-center gap-3">
                          <FileWarning className="h-5 w-5 text-amber-300" />
                          <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">资源治理</div>
                        </div>
                        <div className="space-y-3">
                          {dashboard.resources.map((resource) => (
                            <div key={`${resource.sourceType}-${resource.id}`} className="rounded-[20px] border border-white/10 bg-black/20 p-4">
                              <div className="flex items-start justify-between gap-4">
                                <div>
                                  <div className="font-display text-xl uppercase tracking-[0.1em] text-white">{resource.title}</div>
                                  <div className="mt-1 text-sm text-slate-400">{resource.sourceType} · {resource.author?.nickname || resource.author?.username || '官方'} · {formatDate(resource.updatedAt)}</div>
                                </div>
                                <StatusPill label={resource.status} />
                              </div>
                              <p className="mt-3 line-clamp-3 text-sm leading-7 text-slate-400">{resource.subtitle || '暂无描述。'}</p>
                              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                                <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">分类</span><span className="obsidian-mini-panel__value">{resource.category || '—'}</span></div>
                                <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">下载 / 订单</span><span className="obsidian-mini-panel__value">{resource.metrics?.downloads || 0} / {resource.metrics?.orders || 0}</span></div>
                                <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">金额 / 投币</span><span className="obsidian-mini-panel__value">{resource.metrics?.price ? formatCurrency(resource.metrics.price) : '—'} / {resource.metrics?.rewards || 0}</span></div>
                              </div>
                              <div className="mt-4 flex flex-wrap gap-2">
                                <Button className="obsidian-primary" onClick={() => handleResourceReview(resource, resource.sourceType === 'video' ? 'publish' : 'approve')}>
                                  {resource.sourceType === 'service' ? '通过服务' : resource.sourceType === 'video' ? '发布资源' : '通过资源'}
                                </Button>
                                <Button className="obsidian-secondary" onClick={() => handleResourceReview(resource, 'pause')}>
                                  {resource.sourceType === 'service' ? '暂停服务' : '暂停公开'}
                                </Button>
                                <Button className="obsidian-danger" onClick={() => handleResourceReview(resource, 'reject')}>
                                  {resource.sourceType === 'service' ? '驳回服务' : '驳回资源'}
                                </Button>
                                <Badge className="obsidian-badge">已接入后台真实审核状态</Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="obsidian-card">
                      <CardContent className="space-y-4 p-5">
                        <div className="flex items-center gap-3">
                          <Siren className="h-5 w-5 text-rose-300" />
                          <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">举报处置队列</div>
                        </div>
                        <div className="space-y-3">
                          {dashboard.reports.map((report) => (
                            <div key={report.id} className="rounded-[20px] border border-white/10 bg-black/20 p-4">
                              <div className="flex items-start justify-between gap-4">
                                <div>
                                  <div className="font-display text-xl uppercase tracking-[0.1em] text-white">{report.target?.title || report.targetId}</div>
                                  <div className="mt-1 text-sm text-slate-400">{report.targetType} · 举报人 {report.reporter?.nickname || report.reporter?.username || '匿名'} · {formatDate(report.createdAt)}</div>
                                </div>
                                <StatusPill label={report.status} />
                              </div>
                              <div className="mt-3 text-sm leading-7 text-slate-300">主因：{report.reason}</div>
                              <div className="mt-2 text-sm leading-7 text-slate-400">{report.detail || '无补充说明。'}</div>
                              <div className="mt-4 flex flex-wrap gap-2">
                                <Button className="obsidian-primary" onClick={() => handleReportResolve(report.id, 'reviewing')}>标记跟进</Button>
                                <Button className="obsidian-secondary" onClick={() => handleReportResolve(report.id, 'dismiss')}>驳回举报</Button>
                                <Button className="obsidian-danger" onClick={() => handleReportResolve(report.id, 'accept')}>执行处置</Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </section>
              )}

              {activeView === 'finance' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="Finance Review"
                    title="资金审核台"
                    summary="这里直连实名认证、银行卡与提现审核接口。可通过复选后批量推进提现队列，减少重复操作。"
                    action={
                      <div className="flex flex-wrap gap-2">
                        <Button className="obsidian-primary" onClick={() => handleWithdrawalBatch('approve')}>批量初审通过</Button>
                        <Button className="obsidian-secondary" onClick={() => handleWithdrawalBatch('process')}>推进到处理中</Button>
                        <Button className="obsidian-secondary" onClick={() => handleWithdrawalBatch('success')}>标记已打款</Button>
                        <Button className="obsidian-secondary" onClick={() => handleWithdrawalBatch('risk_block')}>批量风控拦截</Button>
                        <Button className="obsidian-danger" onClick={() => handleWithdrawalBatch('reject')}>批量驳回提现</Button>
                      </div>
                    }
                  />
                  <div className="grid gap-6 xl:grid-cols-[1.12fr_0.88fr]">
                    <div className="space-y-6">
                      <div className="obsidian-hero min-h-[280px] overflow-hidden">
                        <img src={heroFinance} alt="资金审核背景" className="h-full w-full object-cover opacity-70" />
                        <div className="hero-overlay">
                          <div>
                            <div className="text-[11px] uppercase tracking-[0.38em] text-cyan-200/70">Risk & Ledger</div>
                            <div className="mt-4 font-display text-4xl uppercase tracking-[0.14em] text-white">先把资金队列做干净</div>
                            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300">提现申请支持批量审核，实名与银行卡区域则适合逐条确认风险理由和状态切换。</p>
                          </div>
                        </div>
                      </div>

                      <Card className="obsidian-card">
                        <CardContent className="space-y-4 p-5">
                          <div className="flex items-center gap-3">
                            <ArrowRight className="h-5 w-5 text-emerald-300" />
                            <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">测试充值入口</div>
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <Input value={testTopupKeyword} onChange={(event) => setTestTopupKeyword(event.target.value)} placeholder="买家邮箱 / 昵称 / 用户名" className="obsidian-input border-white/10 bg-white/5 text-white placeholder:text-slate-500" />
                            <Input value={testTopupAmount} onChange={(event) => setTestTopupAmount(event.target.value)} placeholder="充值金额（元）" className="obsidian-input border-white/10 bg-white/5 text-white placeholder:text-slate-500" />
                          </div>
                          <Input value={testTopupNote} onChange={(event) => setTestTopupNote(event.target.value)} placeholder="联调备注" className="obsidian-input border-white/10 bg-white/5 text-white placeholder:text-slate-500" />
                          <div className="rounded-[18px] border border-emerald-300/15 bg-emerald-400/5 p-4 text-sm leading-7 text-slate-300">
                            该入口只用于本地或测试环境联调，会直接为目标用户补入可用余额，并写入交易记录与后台审计日志，便于继续验证下单、退款与钱包回写链路。
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button className="obsidian-primary" onClick={handleTestTopup}>立即补入测试余额</Button>
                            <Badge className="obsidian-badge">默认建议：buyer_demo@kapibala.com / ¥200</Badge>
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="obsidian-card">
                        <CardContent className="p-5">
                          <div className="mb-4 flex items-center gap-3">
                            <Fingerprint className="h-5 w-5 text-cyan-300" />
                            <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">实名认证</div>
                          </div>
                          <div className="space-y-3">
                            {dashboard.verifications.map((item) => (
                              <div key={item.id} className="ledger-row">
                                <div>
                                  <div className="font-display text-xl uppercase tracking-[0.1em] text-white">{item.user?.nickname || item.user?.username}</div>
                                  <div className="text-sm text-slate-400">{item.realName} · {item.idNumberMasked}</div>
                                </div>
                                <div className="text-right">
                                  <StatusPill label={item.status} />
                                  <div className="mt-2 font-mono text-xs text-slate-500">{formatDate(item.submittedAt)}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    <div className="space-y-6">
                      <Card className="obsidian-card">
                        <CardContent className="p-5">
                          <div className="mb-4 flex items-center gap-3">
                            <Banknote className="h-5 w-5 text-amber-300" />
                            <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">银行卡审核</div>
                          </div>
                          <div className="space-y-3">
                            {dashboard.bankAccounts.map((item) => (
                              <div key={item.id} className="ledger-row">
                                <div>
                                  <div className="font-display text-xl uppercase tracking-[0.1em] text-white">{item.bankName}</div>
                                  <div className="text-sm text-slate-400">{item.user?.nickname || item.user?.username} · {item.cardMasked}</div>
                                </div>
                                <div className="text-right">
                                  <StatusPill label={item.status} />
                                  <div className="mt-2 font-mono text-xs text-slate-500">{formatDate(item.createdAt)}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="obsidian-card">
                        <CardContent className="p-5">
                          <div className="mb-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <WalletCards className="h-5 w-5 text-cyan-300" />
                              <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">提现批处理</div>
                            </div>
                            <Badge className="obsidian-badge">已选 {withdrawSelection.length}</Badge>
                          </div>
                          <div className="space-y-3">
                            {dashboard.withdrawals.map((item) => {
                              const checked = withdrawSelection.includes(item.id)
                              return (
                                <label key={item.id} className="ledger-row cursor-pointer">
                                  <div className="flex items-start gap-3">
                                    <input type="checkbox" checked={checked} onChange={(event) => setWithdrawSelection((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} className="mt-1 h-4 w-4 accent-cyan-300" />
                                    <div>
                                      <div className="font-display text-xl uppercase tracking-[0.1em] text-white">{item.user?.nickname || item.user?.username}</div>
                                      <div className="text-sm text-slate-400">{item.bankAccount?.bankName} · {item.bankAccount?.cardMasked}</div>
                                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] uppercase tracking-[0.24em] text-slate-500">
                                        <span>工单阶段</span>
                                        <span>{String(item.status || '').replaceAll('_', ' ')}</span>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="font-mono text-sm text-white">{formatCurrency(item.amount)}</div>
                                    <div className="mt-1"><StatusPill label={item.status} /></div>
                                  </div>
                                </label>
                              )
                            })}
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                </section>
              )}

              {activeView === 'orders' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="Order Disputes"
                    title="订单争议处置"
                    summary="对服务订单执行退款、延长收货或拒绝申诉。退款会调用真实后台纠纷接口并同步通知买卖双方。"
                  />
                  <div className="grid gap-4 xl:grid-cols-2">
                    {dashboard.orders.map((order) => (
                      <Card key={order.id} className="obsidian-card">
                        <CardContent className="space-y-4 p-5">
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">{order.service?.title || order.id}</div>
                              <div className="text-sm text-slate-400">买家 {order.buyer?.nickname || order.buyer?.username} / 卖家 {order.seller?.nickname || order.seller?.username}</div>
                            </div>
                            <StatusPill label={order.status} />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">订单金额</span><span className="obsidian-mini-panel__value">{formatCurrency(order.amount)}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">创建时间</span><span className="obsidian-mini-panel__value">{formatDate(order.createdAt)}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">交付状态</span><span className="obsidian-mini-panel__value">{order.deliverable ? '已上传' : '待交付'}</span></div>
                          </div>
                          <div className="rounded-[18px] border border-white/10 bg-black/20 p-4 text-sm leading-7 text-slate-300">
                            <div><span className="text-slate-500">工单阶段：</span>{order.status === 'pending' ? '等待卖家确认需求' : order.status === 'confirmed' ? '等待卖家交付' : order.status === 'in_progress' ? '等待买家确认收货' : order.status === 'completed' ? '已完成结算' : order.status === 'refunded' ? '已退款闭环' : '已取消或需人工复核'}</div>
                            <div className="mt-2"><span className="text-slate-500">需求说明：</span>{order.requirement || '买家未补充更多要求。'}</div>
                            <div className="mt-2"><span className="text-slate-500">交付说明：</span>{order.deliverable || '卖家暂未上传交付内容。'}</div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button className="obsidian-danger" onClick={() => handleOrderDispute(order.id, 'refund')}>直接退款</Button>
                            <Button className="obsidian-secondary" onClick={() => handleOrderDispute(order.id, 'extend_receipt')}>延长收货</Button>
                            <Button className="obsidian-secondary" onClick={() => handleOrderDispute(order.id, 'reject')}>驳回申诉</Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                </section>
              )}

              {activeView === 'system' && (
                <section className="space-y-6">
                  <SectionHeader
                    kicker="Audit & Monitor"
                    title="系统监控与审计日志"
                    summary="展示真实后台返回的 Redis / Postgres 运行态、错误摘要与管理员操作记录，方便交接与追责。"
                  />
                  <div className="grid gap-6 xl:grid-cols-[0.86fr_1.14fr]">
                    <div className="space-y-4">
                      <Card className="obsidian-card">
                        <CardContent className="space-y-4 p-5">
                          <div className="flex items-center gap-3">
                            <Radar className="h-5 w-5 text-cyan-300" />
                            <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">运行态</div>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">Postgres</span><span className="obsidian-mini-panel__value">{dashboard.system?.services?.postgres || 'unknown'}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">Redis</span><span className="obsidian-mini-panel__value">{dashboard.system?.services?.redis || 'unknown'}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">15 分钟活跃用户</span><span className="obsidian-mini-panel__value">{dashboard.system?.usage?.activeUsers15m || 0}</span></div>
                            <div className="obsidian-mini-panel"><span className="obsidian-mini-panel__label">有效会话</span><span className="obsidian-mini-panel__value">{dashboard.system?.usage?.sessionsActive || 0}</span></div>
                          </div>
                          <div className="space-y-3 rounded-[20px] border border-white/10 bg-black/20 p-4">
                            <div className="text-[11px] uppercase tracking-[0.36em] text-amber-300/70">风险告警</div>
                            <div className="ledger-row"><span>提现风控拦截</span><span className="font-mono text-rose-300">{dashboard.system?.alerts?.withdrawalsRiskBlocked || 0}</span></div>
                            <div className="ledger-row"><span>银行卡风控冻结</span><span className="font-mono text-rose-300">{dashboard.system?.alerts?.bankRiskHold || 0}</span></div>
                            <div className="ledger-row"><span>实名风险复核</span><span className="font-mono text-rose-300">{dashboard.system?.alerts?.verificationRiskReview || 0}</span></div>
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="obsidian-card">
                        <CardContent className="p-5">
                          <div className="mb-4 flex items-center gap-3">
                            <Clock3 className="h-5 w-5 text-amber-300" />
                            <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">最近错误</div>
                          </div>
                          <div className="space-y-3">
                            {(dashboard.system?.recentErrors || []).map((item: any) => (
                              <div key={item.id} className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                                <div className="flex items-center justify-between gap-3">
                                  <div className="font-display text-lg uppercase tracking-[0.1em] text-white">{item.provider || item.scene || 'AI Usage'}</div>
                                  <StatusPill label={item.status} />
                                </div>
                                <div className="mt-2 text-sm leading-6 text-slate-400">{item.errorMessage || '无错误详情'}</div>
                                <div className="mt-2 font-mono text-xs text-slate-500">{formatDate(item.createdAt)}</div>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    <Card className="obsidian-card">
                      <CardContent className="p-5">
                        <div className="mb-4 flex items-center gap-3">
                          <ShieldCheck className="h-5 w-5 text-cyan-300" />
                          <div className="font-display text-2xl uppercase tracking-[0.12em] text-white">管理员日志</div>
                        </div>
                        <div className="space-y-3">
                          {dashboard.logs.map((log) => (
                            <div key={log.id} className="rounded-[18px] border border-white/10 bg-white/5 p-4">
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                <div>
                                  <div className="font-display text-lg uppercase tracking-[0.1em] text-white">{log.action}</div>
                                  <div className="mt-1 text-sm text-slate-400">实体 {log.entityType} / {log.entityId}</div>
                                </div>
                                <div className="text-right">
                                  <div className="font-mono text-xs text-slate-500">{formatDate(log.createdAt)}</div>
                                  <div className="mt-2 text-sm text-cyan-200">{log.actor?.nickname || log.actor?.username || 'system'}</div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </section>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

export default Home
