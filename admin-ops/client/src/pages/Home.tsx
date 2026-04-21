/**
 * Kapibala 独立管理后台 — 主页面
 * 严格参照 kapibala-admin-secure.html 原型
 * 日间配色 · 减少浮窗 · 6大模块20子页面
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type AdminState,
  type MsgItem,
  adminStatusCls,
  adminFindMeta,
  adminNowText,
  adminAfterHours,
  createInitialState,
  ADMIN_PERMISSION_MODULES,
} from '@/lib/admin-state'

/* ===== 全局 Toast ===== */
function showToast(msg: string) {
  let el = document.getElementById('toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'toast'
    document.body.appendChild(el)
  }
  el.textContent = msg
  el.classList.add('sh')
  setTimeout(() => el!.classList.remove('sh'), 2200)
}

/* ===== Tag 组件 ===== */
function Tag({ text }: { text: string }) {
  return <span className={`tag ${adminStatusCls(text)}`}>{text}</span>
}

/* ===== 主组件 ===== */
export default function Home() {
  const [S, setS] = useState<AdminState>(createInitialState)
  const [loginUser, setLoginUser] = useState('admin_root')
  const [loginPwd, setLoginPwd] = useState('')
  const [loginOtp, setLoginOtp] = useState('')
  const [remember, setRemember] = useState(true)
  const [msgOpen, setMsgOpen] = useState(false)
  const [selectedMsg, setSelectedMsg] = useState(0)
  const [msgDraft, setMsgDraft] = useState('')

  const up = useCallback((fn: (s: AdminState) => AdminState) => setS(prev => fn({ ...prev })), [])
  const nav = useCallback((key: string) => up(s => { s.current = key; return s }), [up])

  const meta = useMemo(() => adminFindMeta(S, S.current), [S])

  /* ===== 登录 ===== */
  function handleLogin() {
    if (!loginUser.trim() || !loginPwd.trim()) { showToast('请输入用户名和密码'); return }
    if (!loginOtp.trim() || loginOtp.length !== 6) { showToast('请输入 6 位 U 盾验证码'); return }
    up(s => { s.authenticated = true; s.initialized = true; return s })
    showToast('三因子认证通过 · 已进入管理后台')
  }

  /* ===== 登录页 ===== */
  if (!S.authenticated) {
    return (
      <div style={{ minHeight: '100vh', background: '#f7f8fa', display: 'flex', flexDirection: 'column' }}>
        <div className="admin-topbar">
          <div className="admin-topbar-title">
            <div className="admin-logo">🔒</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16, color: '#1a1d26' }}>Kapibala 独立管理后台</div>
              <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 2 }}>与社区前台完全分离 · 三因子认证</div>
            </div>
          </div>
          <div className="secure-badge">安全等级 <strong>S-1</strong></div>
        </div>
        <div className="admin-login-gate">
          <div className="admin-login-shell">
            <div className="admin-login-hero">
              <div className="admin-login-kicker">Secure Admin Console</div>
              <h2>独立管理后台<br />三因子安全认证</h2>
              <p>本管理后台与社区前台完全分离，所有管理操作均需通过用户名 + 密码 + U 盾 OTP 三因子认证。关键操作自动写入审计日志，支持设备信任策略。</p>
              <div className="admin-login-points">
                <div className="admin-login-point"><span>1</span><div><strong>用户名 + 密码</strong><p>管理员专属账号体系，与社区账号完全隔离。</p></div></div>
                <div className="admin-login-point"><span>2</span><div><strong>U 盾 OTP 验证</strong><p>每次登录需输入硬件 U 盾生成的 6 位动态验证码。</p></div></div>
                <div className="admin-login-point"><span>3</span><div><strong>设备信任策略</strong><p>可信设备 30 天内免 OTP，新设备强制三因子。</p></div></div>
              </div>
            </div>
            <div className="admin-login-panel">
              <div className="admin-login-title">安全登录</div>
              <div className="admin-login-sub">请输入管理员凭证与 U 盾验证码</div>
              <div style={{ display: 'grid', gap: 10 }}>
                <div><label className="fl">管理员账号</label><input className="fi" value={loginUser} onChange={e => setLoginUser(e.target.value)} placeholder="admin_root" /></div>
                <div><label className="fl">密码</label><input className="fi" type="password" value={loginPwd} onChange={e => setLoginPwd(e.target.value)} placeholder="••••••••" /></div>
                <div><label className="fl">U 盾验证码 (6 位)</label><input className="fi" value={loginOtp} onChange={e => setLoginOtp(e.target.value)} maxLength={6} placeholder="000000" /></div>
                <label className="admin-check-row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />记住此设备 30 天</label>
                <button className="btn btn-p" style={{ width: '100%', marginTop: 6, height: 44 }} onClick={handleLogin}>验证并登录</button>
              </div>
              <p className="admin-help-note" style={{ marginTop: 14 }}>登录、退出、权限变更等关键操作均写入审计日志。如果 U 盾遗失，请联系超级管理员重置。</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  /* ===== 已登录主界面 ===== */
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#f7f8fa' }}>
      {/* 顶部栏 */}
      <div className="admin-topbar">
        <div className="admin-topbar-title">
          <div className="admin-logo">🛡</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#1a1d26' }}>Kapibala 独立管理后台</div>
            <div style={{ fontSize: 11, color: '#7f8ba3', marginTop: 2 }}>与社区前台完全分离 · 三因子认证</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn btn-sm" onClick={() => setMsgOpen(!msgOpen)}>📨 站内信</button>
          <div className="secure-badge">安全等级 <strong>S-1</strong> · {loginUser}</div>
          <button className="btn btn-sm" onClick={() => up(s => { s.authenticated = false; return s })}>退出</button>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* 侧边栏 */}
        <aside className="admin-side">
          <div className="admin-brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="admin-brand-icon">K</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>管理控制台</div>
                <div style={{ fontSize: 10, color: '#7f8ba3', marginTop: 2 }}>admin_root · 超级管理员</div>
              </div>
            </div>
          </div>
          <div className="admin-trust-card">
            <div style={{ fontSize: 10, color: '#c8842e', letterSpacing: '0.06em', marginBottom: 6 }}>可信设备</div>
            <div style={{ fontSize: 11, color: '#6b7280' }}>MacBook Pro · Chrome · 上海</div>
            <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 4 }}>信任有效期至 2026-05-18</div>
          </div>
          {S.nav.map(group => (
            <div className="admin-nav-group" key={group.group}>
              <div className="admin-nav-group-title">{group.icon} {group.group}</div>
              {group.items.map(item => (
                <div key={item.key} className={`admin-nav-item ${S.current === item.key ? 'active' : ''}`} onClick={() => nav(item.key)}>
                  <div className="admin-nav-ico">{group.icon}</div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: S.current === item.key ? '#c8842e' : '#1a1d26' }}>{item.label}</div>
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
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={() => showToast('数据已刷新')}>🔄 刷新</button>
            </div>
          </div>
          <div className="admin-content">
            {/* ===== 仪表盘 · 概览 ===== */}
            {S.current === 'dashboard.overview' && <DashboardOverview S={S} up={up} nav={nav} />}
            {/* ===== 运营管理 ===== */}
            {S.current === 'ops.notice' && <OpsNotice S={S} up={up} />}
            {S.current === 'ops.stats' && <OpsStats S={S} />}
            {S.current === 'ops.feedback' && <OpsFeedback S={S} up={up} />}
            {/* ===== 内容管理 ===== */}
            {S.current === 'content.audit' && <ContentAudit S={S} up={up} />}
            {S.current === 'content.report' && <ContentReport S={S} up={up} />}
            {S.current === 'content.distribution' && <ContentDistribution S={S} up={up} />}
            {S.current === 'content.editorial' && <ContentEditorial S={S} up={up} />}
            {/* ===== 交易管理 ===== */}
            {S.current === 'trade.funds' && <TradeFunds S={S} />}
            {S.current === 'trade.orders' && <TradeOrders S={S} up={up} />}
            {S.current === 'trade.disputes' && <TradeDisputes S={S} up={up} />}
            {S.current === 'trade.income' && <TradeIncome S={S} />}
            {/* ===== 产品配置 ===== */}
            {S.current === 'product.models' && <ProductModels S={S} up={up} />}
            {S.current === 'product.tools' && <ProductTools S={S} />}
            {S.current === 'product.video' && <ProductVideo S={S} />}
            {S.current === 'product.recommend' && <ProductRecommend S={S} />}
            {/* ===== 系统 ===== */}
            {S.current === 'system.logs' && <SystemLogs S={S} />}
            {S.current === 'system.anomaly' && <SystemAnomaly S={S} up={up} />}
            {S.current === 'system.roles' && <SystemRoles S={S} />}
            {S.current === 'system.security' && <SystemSecurity S={S} />}
          </div>
        </div>

        {/* 站内信面板（侧边面板，非浮窗） */}
        {msgOpen && (
          <div className="admin-msg-panel">
            <div className="admin-msg-head">
              <div>
                <div className="admin-msg-title">站内信中心</div>
                <div className="admin-msg-sub">审核回复、风控通知、操作确认</div>
              </div>
              <button className="btn btn-xs" onClick={() => setMsgOpen(false)}>关闭</button>
            </div>
            <div className="admin-msg-body">
              {S.msgItems.map((m, i) => (
                <div className="admin-msg-thread" key={i} onClick={() => setSelectedMsg(i)} style={{ cursor: 'pointer', borderColor: selectedMsg === i ? 'rgba(200,132,46,0.3)' : undefined }}>
                  <div className="admin-msg-thread-head">
                    <div className="admin-msg-thread-title">{m.name}</div>
                    <div className="admin-msg-thread-meta">{m.time}</div>
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>{m.preview}</div>
                  {m.messages.map((msg, j) => (
                    <div key={j} className={`admin-msg-bubble ${msg.role === 'peer' ? 'peer' : 'self'}`}>{msg.text}</div>
                  ))}
                  {m.quickReplies && m.quickReplies.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                      {m.quickReplies.map((r, k) => (
                        <button key={k} className="btn btn-xs" onClick={(e) => {
                          e.stopPropagation()
                          up(s => {
                            s.msgItems[i].messages.push({ role: 'self', text: r, time: adminNowText() })
                            return s
                          })
                          showToast('站内信已发送')
                        }}>{r}</button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {S.msgItems.length === 0 && <div className="admin-msg-empty">暂无站内信</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   仪表盘 · 概览
   ============================================================ */
function DashboardOverview({ S, up, nav }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void; nav: (k: string) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* DAU 折线图区 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">日活跃用户 (DAU)</div><div className="admin-card-sub">最近 7 天趋势</div></div>
        </div>
        <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, padding: '12px 16px' }}>
          {S.dau.values.map((v, i) => (
            <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ fontSize: 10, color: '#7f8ba3' }}>{v.toLocaleString()}</div>
              <div style={{ width: '100%', maxWidth: 48, background: 'linear-gradient(180deg, #c8842e, #e8a84e)', borderRadius: 6, height: `${(v / 17000) * 160}px`, minHeight: 12 }} />
              <div style={{ fontSize: 10, color: '#9ca3af' }}>{S.dau.labels[i]}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 待处理事项 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">待处理事项</div><div className="admin-card-sub">需要管理员关注的紧急事项</div></div>
          <Tag text={`${S.todo.length} 项`} />
        </div>
        <div className="admin-list">
          {S.todo.map((t, i) => (
            <div className="admin-list-item" key={i}>
              <div className="admin-list-copy">
                <strong>{t.title}</strong>
                <p>{t.detail}</p>
                <div className="admin-list-meta">{t.owner}</div>
              </div>
              <button className="btn btn-xs btn-p" onClick={() => {
                showToast(`已标记"${t.title}"为已处理`)
                up(s => { s.todo = s.todo.filter((_, j) => j !== i); return s })
              }}>处理</button>
            </div>
          ))}
        </div>
      </div>

      {/* 最新处理队列 */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">最新处理队列</div><div className="admin-card-sub">最近的管理员操作记录</div></div>
        </div>
        <div className="admin-table-wrap" style={{ maxHeight: 260, overflow: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>结果</th></tr></thead>
            <tbody>
              {S.logs.slice(0, 5).map((l, i) => (
                <tr key={i}><td>{l.time}</td><td><strong>{l.actor}</strong></td><td>{l.action}</td><td>{l.target}</td><td><Tag text={l.result} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 今日重点 */}
      <div className="admin-grid-3">
        <div className="admin-metric" onClick={() => nav('content.audit')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">待审核内容</div>
          <div className="admin-metric-value">{S.audits.filter(a => a.status === '待审核').length}</div>
          <div className="admin-metric-trend">点击进入内容审核</div>
        </div>
        <div className="admin-metric" onClick={() => nav('trade.disputes')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">待处理纠纷</div>
          <div className="admin-metric-value">{S.disputes.filter(d => d.status === '待处理').length}</div>
          <div className="admin-metric-trend">点击进入订单纠纷</div>
        </div>
        <div className="admin-metric" onClick={() => nav('system.anomaly')} style={{ cursor: 'pointer' }}>
          <div className="admin-metric-label">异常告警</div>
          <div className="admin-metric-value">{S.anomalies.filter(a => a.status === '待处置').length}</div>
          <div className="admin-metric-trend">点击进入异常反馈</div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   运营管理 · 公告管理
   ============================================================ */
function OpsNotice({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  const [title, setTitle] = useState('')
  const [schedule, setSchedule] = useState('立即发布')
  const [reach, setReach] = useState('全站用户')

  function handlePublish() {
    if (!title.trim()) { showToast('请输入公告标题'); return }
    up(s => {
      s.notices.unshift({ id: `notice-${Date.now()}`, title, status: schedule === '立即发布' ? '已发布' : '待定时', schedule, reach, operator: 'admin_root', updated: adminNowText() })
      s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '发布公告', target: title, result: '成功' })
      return s
    })
    setTitle('')
    showToast('公告已发布')
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 新建公告 */}
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">新建公告</div><div className="admin-card-sub">支持即时发布、定时投放</div></div></div>
        <div style={{ display: 'grid', gap: 10 }}>
          <div><label className="fl">公告标题</label><input className="fi" value={title} onChange={e => setTitle(e.target.value)} placeholder="输入公告标题" /></div>
          <div className="admin-grid-2">
            <div>
              <label className="fl">投放方式</label>
              <select className="fi" value={schedule} onChange={e => setSchedule(e.target.value)}>
                <option>立即发布</option><option>定时投放</option>
              </select>
            </div>
            <div>
              <label className="fl">覆盖范围</label>
              <select className="fi" value={reach} onChange={e => setReach(e.target.value)}>
                <option>全站用户</option><option>视频频道</option><option>模型市场</option><option>AI 工具</option>
              </select>
            </div>
          </div>
          <button className="btn btn-p" onClick={handlePublish}>发布公告</button>
        </div>
      </div>

      {/* 公告列表 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}><div className="admin-card-title">公告列表</div></div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>标题</th><th>状态</th><th>投放</th><th>覆盖</th><th>操作者</th><th>更新时间</th></tr></thead>
            <tbody>
              {S.notices.map(n => (
                <tr key={n.id}>
                  <td><strong>{n.title}</strong></td>
                  <td><Tag text={n.status} /></td>
                  <td>{n.schedule}</td>
                  <td>{n.reach}</td>
                  <td>{n.operator}</td>
                  <td>{n.updated}</td>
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
   运营管理 · 数据统计
   ============================================================ */
function OpsStats({ S }: { S: AdminState }) {
  const labels = ['1月', '2月', '3月', '4月', '5月', '6月']
  const datasets = [
    { label: '用户增长', data: S.stats.users, color: '#3b82f6' },
    { label: '内容供给', data: S.stats.contents, color: '#22c55e' },
    { label: '交易转化', data: S.stats.trades, color: '#f59e0b' },
    { label: 'AI 调用量', data: S.stats.ai, color: '#8b5cf6' },
  ]
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-grid-2">
        {datasets.map(ds => (
          <div className="admin-card" key={ds.label}>
            <div className="admin-card-head"><div><div className="admin-card-title">{ds.label}</div></div></div>
            <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: '12px 16px' }}>
              {ds.data.map((v, i) => {
                const max = Math.max(...ds.data)
                return (
                  <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <div style={{ fontSize: 10, color: '#7f8ba3' }}>{v.toLocaleString()}</div>
                    <div style={{ width: '100%', maxWidth: 40, background: ds.color, borderRadius: 5, height: `${(v / max) * 150}px`, minHeight: 8, opacity: 0.8 }} />
                    <div style={{ fontSize: 10, color: '#9ca3af' }}>{labels[i]}</div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================================================
   运营管理 · 用户反馈
   ============================================================ */
function OpsFeedback({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">用户反馈列表</div><div className="admin-card-sub">反馈列表与站内信回复机制</div></div></div>
        <div className="admin-list">
          {S.feedbacks.map(fb => (
            <div className="admin-list-item" key={fb.id} style={{ flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                <div className="admin-list-copy">
                  <strong>{fb.user} · {fb.category}</strong>
                  <p>{fb.content}</p>
                </div>
                <Tag text={fb.status} />
              </div>
              {fb.reply && (
                <div style={{ width: '100%', padding: '10px 12px', borderRadius: 10, background: '#faf0e4', border: '1px solid rgba(200,132,46,0.15)', fontSize: 11, color: '#8b5e1a', lineHeight: 1.7 }}>
                  <strong>官方回复：</strong>{fb.reply}
                </div>
              )}
              {fb.status === '待回复' && (
                <div className="admin-inline-actions">
                  <button className="btn btn-xs btn-p" onClick={() => {
                    up(s => {
                      const f = s.feedbacks.find(x => x.id === fb.id)
                      if (f) { f.status = '已回复' }
                      s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '回复反馈', target: fb.user, result: '成功' })
                      s.msgItems.push({ tab: 'dm', name: fb.user, preview: `已回复反馈：${fb.content.slice(0, 20)}...`, time: adminNowText(), quickReplies: [], messages: [{ role: 'self', text: fb.reply, time: adminNowText() }] })
                      return s
                    })
                    showToast(`已回复 ${fb.user} 的反馈，站内信已推送`)
                  }}>回复并推送站内信</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 内容审核（分屏布局）
   ============================================================ */
function ContentAudit({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  const selected = S.audits.find(a => a.id === S.selectedAudit) || S.audits[0]
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-split">
        <div className="admin-select-list">
          {S.audits.map(a => (
            <div key={a.id} className={`admin-select-item ${S.selectedAudit === a.id ? 'active' : ''}`} onClick={() => up(s => { s.selectedAudit = a.id; return s })}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong>{a.title}</strong>
                <Tag text={a.status} />
              </div>
              <p>{a.author} · {a.type}</p>
            </div>
          ))}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">{selected.title}</div>
                <div className="admin-card-sub">{selected.author} · {selected.type}</div>
              </div>
              <Tag text={selected.status} />
            </div>
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>审核原因</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.reason}</strong></div>
              <div className="admin-meta-cell"><span>操作建议</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.actionNote}</strong></div>
            </div>
            <div className="admin-preview-copy">{selected.preview}</div>
            <div className="admin-inline-actions" style={{ marginTop: 14 }}>
              <button className="btn btn-xs btn-p" onClick={() => {
                up(s => {
                  const a = s.audits.find(x => x.id === selected.id)
                  if (a) a.status = '已通过'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '审核通过', target: selected.title, result: '成功' })
                  s.msgItems.push({ tab: 'dm', name: selected.author, preview: `你的${selected.type}《${selected.title}》已通过审核`, time: adminNowText(), quickReplies: [], messages: [{ role: 'self', text: `你的${selected.type}《${selected.title}》已通过审核。${selected.actionNote}`, time: adminNowText() }] })
                  return s
                })
                showToast('审核通过，已发送私信通知作者')
              }}>通过并私信</button>
              <button className="btn btn-xs" onClick={() => {
                up(s => {
                  const a = s.audits.find(x => x.id === selected.id)
                  if (a) a.status = '已打回'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '打回内容', target: selected.title, result: '已打回' })
                  s.msgItems.push({ tab: 'dm', name: selected.author, preview: `你的${selected.type}《${selected.title}》未通过审核`, time: adminNowText(), quickReplies: [], messages: [{ role: 'self', text: `你的${selected.type}《${selected.title}》未通过审核，原因：${selected.reason}`, time: adminNowText() }] })
                  return s
                })
                showToast('已打回，已发送私信通知作者')
              }}>打回并私信</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 举报处理
   ============================================================ */
function ContentReport({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  const selected = S.reports.find(r => r.id === S.selectedReport) || S.reports[0]
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-split">
        <div className="admin-select-list">
          {S.reports.map(r => (
            <div key={r.id} className={`admin-select-item ${S.selectedReport === r.id ? 'active' : ''}`} onClick={() => up(s => { s.selectedReport = r.id; return s })}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong>{r.title}</strong>
                <Tag text={r.risk} />
              </div>
              <p>{r.targetUser} · {r.reason}</p>
            </div>
          ))}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">{selected.title}</div>
                <div className="admin-card-sub">被举报用户：{selected.targetUser}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}><Tag text={selected.risk} /><Tag text={selected.status} /></div>
            </div>
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>举报原因</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.reason}</strong></div>
              <div className="admin-meta-cell"><span>风险等级</span><strong style={{ fontSize: 11, fontWeight: 400 }}>{selected.risk}</strong></div>
            </div>
            <div className="admin-preview-copy">{selected.preview}</div>
            <div className="admin-inline-actions" style={{ marginTop: 14 }}>
              <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                up(s => {
                  const r = s.reports.find(x => x.id === selected.id)
                  if (r) r.status = '已下架'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '下架处理', target: selected.title, result: '已下架' })
                  return s
                })
                showToast('内容已下架')
              }}>下架处理</button>
              <button className="btn btn-xs" onClick={() => {
                up(s => {
                  const r = s.reports.find(x => x.id === selected.id)
                  if (r) r.status = '观察中'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '加入观察', target: selected.title, result: '观察中' })
                  return s
                })
                showToast('已加入观察列表')
              }}>加入观察</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   内容管理 · 内容管理（流量分发）
   ============================================================ */
function ContentDistribution({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">内容流量分发</div>
          <div className="admin-card-sub">帖子/视频的算法权重管理，支持限时加推（24h/72h）和下架</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>类型</th><th>标题</th><th>权重</th><th>提升</th><th>加推截止</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {S.distribution.map(d => (
                <tr key={d.id}>
                  <td><Tag text={d.type} /></td>
                  <td><strong>{d.title}</strong></td>
                  <td>{d.weight}</td>
                  <td style={{ color: '#16a34a' }}>{d.uplift}</td>
                  <td>{d.until}</td>
                  <td><Tag text={d.status} /></td>
                  <td>
                    <div className="admin-inline-actions">
                      <button className="btn btn-xs btn-p" onClick={() => {
                        up(s => {
                          const item = s.distribution.find(x => x.id === d.id)
                          if (item) { item.status = '加推中'; item.until = adminAfterHours(24) }
                          s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '加推 24h', target: d.title, result: '成功' })
                          return s
                        })
                        showToast(`已对"${d.title}"加推 24 小时`)
                      }}>24h</button>
                      <button className="btn btn-xs" onClick={() => {
                        up(s => {
                          const item = s.distribution.find(x => x.id === d.id)
                          if (item) { item.status = '加推中'; item.until = adminAfterHours(72) }
                          s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '加推 72h', target: d.title, result: '成功' })
                          return s
                        })
                        showToast(`已对"${d.title}"加推 72 小时`)
                      }}>72h</button>
                      <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                        up(s => {
                          const item = s.distribution.find(x => x.id === d.id)
                          if (item) { item.status = '已下架'; item.until = '—' }
                          s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '下架内容', target: d.title, result: '已下架' })
                          return s
                        })
                        showToast(`已下架"${d.title}"`)
                      }}>下架</button>
                    </div>
                  </td>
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
   内容管理 · 编辑推荐
   ============================================================ */
function ContentEditorial({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* AI 工具推荐 */}
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">AI 工具编辑推荐</div><div className="admin-card-sub">管理推荐位与推荐策略</div></div></div>
        <div className="admin-list">
          {S.editorial.tools.map((t, i) => (
            <div className="admin-list-item" key={i}>
              <div className="admin-list-copy">
                <strong>{t.name}</strong>
                <p>推荐位：{t.slot}</p>
                <div className="admin-list-meta">{t.note}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Banner 轮播管理 */}
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}><div className="admin-card-title">Banner 轮播管理</div></div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>位置</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {S.editorial.banners.map(b => (
                <tr key={b.id}>
                  <td>{b.position}</td>
                  <td><strong>{b.content}</strong></td>
                  <td><Tag text={b.status} /></td>
                  <td>
                    <button className="btn btn-xs" onClick={() => {
                      up(s => {
                        const banner = s.editorial.banners.find(x => x.id === b.id)
                        if (banner) banner.status = banner.status === '启用' ? '已下线' : '启用'
                        return s
                      })
                      showToast(`Banner 状态已切换`)
                    }}>切换状态</button>
                  </td>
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
   交易管理 · 资金交易
   ============================================================ */
function TradeFunds({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-grid-4">
        {S.funds.summary.map((f, i) => (
          <div className="admin-metric" key={i}>
            <div className="admin-metric-label">{f.label}</div>
            <div className="admin-metric-value" style={{ fontSize: 22 }}>{f.value}</div>
            <div className="admin-metric-trend">{f.trend}</div>
          </div>
        ))}
      </div>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}><div className="admin-card-title">资金流水明细</div></div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>类型</th><th>用户</th><th>金额</th><th>状态</th><th>时间</th></tr></thead>
            <tbody>
              {S.funds.list.map(f => (
                <tr key={f.id}>
                  <td><Tag text={f.type} /></td>
                  <td><strong>{f.user}</strong></td>
                  <td>{f.amount}</td>
                  <td><Tag text={f.status} /></td>
                  <td>{f.time}</td>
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
   交易管理 · 订单管理
   ============================================================ */
function TradeOrders({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  const selected = S.orders.find(o => o.id === S.selectedOrder) || S.orders[0]
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-split">
        <div className="admin-select-list">
          {S.orders.map(o => (
            <div key={o.id} className={`admin-select-item ${S.selectedOrder === o.id ? 'active' : ''}`} onClick={() => up(s => { s.selectedOrder = o.id; return s })}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong>{o.title}</strong>
                <Tag text={o.status} />
              </div>
              <p>{o.buyer} → {o.seller} · {o.amount}</p>
            </div>
          ))}
        </div>
        {selected && (
          <div className="admin-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div className="admin-card-title">{selected.title}</div>
                <div className="admin-card-sub">买家：{selected.buyer} · 卖家：{selected.seller}</div>
              </div>
              <Tag text={selected.status} />
            </div>
            <div className="admin-meta-grid">
              <div className="admin-meta-cell"><span>订单金额</span><strong>{selected.amount}</strong></div>
              <div className="admin-meta-cell"><span>订单状态</span><strong>{selected.status}</strong></div>
            </div>
            <div className="admin-preview-copy">{selected.detail}</div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   交易管理 · 订单纠纷
   ============================================================ */
function TradeDisputes({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">订单纠纷处理</div>
          <div className="admin-card-sub">退款、延长收货与处理记录</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>订单号</th><th>买家</th><th>卖家</th><th>诉求</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {S.disputes.map(d => (
                <tr key={d.id}>
                  <td><strong>{d.orderId}</strong></td>
                  <td>{d.buyer}</td>
                  <td>{d.seller}</td>
                  <td style={{ maxWidth: 200 }}>{d.claim}</td>
                  <td><Tag text={d.status} /></td>
                  <td>
                    <div className="admin-inline-actions">
                      <button className="btn btn-xs btn-p" onClick={() => {
                        up(s => {
                          const item = s.disputes.find(x => x.id === d.id)
                          if (item) item.status = '已退款'
                          s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '退款处理', target: d.orderId, result: '已退款' })
                          s.msgItems.push({ tab: 'dm', name: d.buyer, preview: `订单 ${d.orderId} 已退款`, time: adminNowText(), quickReplies: [], messages: [{ role: 'self', text: `您的订单 ${d.orderId} 已完成退款处理。`, time: adminNowText() }] })
                          return s
                        })
                        showToast('已退款，站内信已通知买家')
                      }}>退款</button>
                      <button className="btn btn-xs" onClick={() => {
                        up(s => {
                          const item = s.disputes.find(x => x.id === d.id)
                          if (item) item.status = '已延长收货'
                          s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '延长收货', target: d.orderId, result: '成功' })
                          return s
                        })
                        showToast('已延长收货时间')
                      }}>延长收货</button>
                    </div>
                  </td>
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
   交易管理 · 平台收入
   ============================================================ */
function TradeIncome({ S }: { S: AdminState }) {
  const barLabels = ['交易抽成', '订阅收入', 'AI 额度', '其他']
  const maxBar = Math.max(...S.income.bars)
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card">
        <div className="admin-card-head"><div><div className="admin-card-title">收入构成</div><div className="admin-card-sub">当月各渠道收入占比</div></div></div>
        <div className="admin-chart-wrap" style={{ display: 'flex', alignItems: 'flex-end', gap: 16, padding: '16px 24px' }}>
          {S.income.bars.map((v, i) => (
            <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#1a1d26' }}>¥{(v / 1000).toFixed(1)}k</div>
              <div style={{ width: '100%', maxWidth: 56, background: ['#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6'][i], borderRadius: 6, height: `${(v / maxBar) * 150}px`, minHeight: 8, opacity: 0.8 }} />
              <div style={{ fontSize: 10, color: '#9ca3af' }}>{barLabels[i]}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}><div className="admin-card-title">月度收入明细</div></div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>月份</th><th>交易抽成</th><th>订阅收入</th><th>AI 额度</th></tr></thead>
            <tbody>
              {S.income.monthly.map(m => (
                <tr key={m.month}><td><strong>{m.month}</strong></td><td>{m.commission}</td><td>{m.subscription}</td><td>{m.ai}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   产品配置 · 模型市场
   ============================================================ */
function ProductModels({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">模型市场管理</div>
          <div className="admin-card-sub">便捷添加与编辑模型</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>模型名称</th><th>供应商</th><th>类型</th><th>价格</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {S.models.map((m, i) => (
                <tr key={i}>
                  <td><strong>{m.name}</strong></td>
                  <td>{m.vendor}</td>
                  <td>{m.type}</td>
                  <td>{m.price}</td>
                  <td><Tag text={m.status} /></td>
                  <td>
                    <button className="btn btn-xs" onClick={() => {
                      up(s => {
                        s.models[i].status = s.models[i].status === '启用' ? '已停用' : '启用'
                        s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '切换模型状态', target: m.name, result: s.models[i].status })
                        return s
                      })
                      showToast(`${m.name} 状态已切换`)
                    }}>切换状态</button>
                  </td>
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
   产品配置 · AI 工具管理
   ============================================================ */
function ProductTools({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">AI 工具管理</div>
          <div className="admin-card-sub">工具列表与排版配置</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>工具名称</th><th>排版位置</th><th>可见性</th><th>运营说明</th></tr></thead>
            <tbody>
              {S.aiTools.map((t, i) => (
                <tr key={i}>
                  <td><strong>{t.name}</strong></td>
                  <td>{t.layout}</td>
                  <td><Tag text={t.visible} /></td>
                  <td style={{ fontSize: 11, color: '#6b7280' }}>{t.ops}</td>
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
   产品配置 · 视频管理
   ============================================================ */
function ProductVideo({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">视频管理</div>
          <div className="admin-card-sub">视频列表、封面与 Banner</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>视频标题</th><th>封面</th><th>Banner</th><th>状态</th></tr></thead>
            <tbody>
              {S.videos.map((v, i) => (
                <tr key={i}>
                  <td><strong>{v.title}</strong></td>
                  <td>{v.cover}</td>
                  <td>{v.banner}</td>
                  <td><Tag text={v.status} /></td>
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
   产品配置 · 推荐内容
   ============================================================ */
function ProductRecommend({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-grid-2">
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">推荐帖子</div></div></div>
          <div className="admin-list">
            {S.recommend.posts.map((p, i) => (
              <div className="admin-list-item" key={i}>
                <div className="admin-list-copy">
                  <strong>{p.title}</strong>
                  <p>{p.reason}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">推荐视频</div></div></div>
          <div className="admin-list">
            {S.recommend.videos.map((v, i) => (
              <div className="admin-list-item" key={i}>
                <div className="admin-list-copy">
                  <strong>{v.title}</strong>
                  <p>{v.reason}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 操作日志
   ============================================================ */
function SystemLogs({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card admin-table-card">
        <div style={{ padding: '14px 14px 0' }}>
          <div className="admin-card-title">操作日志</div>
          <div className="admin-card-sub">只读审计日志 — 时间、操作者、动作、对象、结果</div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>结果</th></tr></thead>
            <tbody>
              {S.logs.map((l, i) => (
                <tr key={i}><td>{l.time}</td><td><strong>{l.actor}</strong></td><td>{l.action}</td><td>{l.target}</td><td><Tag text={l.result} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 异常反馈
   ============================================================ */
function SystemAnomaly({ S, up }: { S: AdminState; up: (fn: (s: AdminState) => AdminState) => void }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <div><div className="admin-card-title">风控监控中心</div><div className="admin-card-sub">覆盖 6 种风险类型：登录 / 充值 / 刷量 / API / 提现 / 搬运</div></div>
        </div>
        {S.anomalies.map(a => (
          <div className="admin-risk-card" key={a.id}>
            <div className="admin-risk-top">
              <div>
                <div className="admin-risk-title">{a.type}</div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3 }}>用户：{a.user}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}><Tag text={a.risk} /><Tag text={a.status} /></div>
            </div>
            <div className="admin-risk-desc">{a.detail}</div>
            <div className="admin-risk-flags">
              {a.signals.map((sig, j) => <span key={j} className="tag t-am" style={{ height: 22, fontSize: 10 }}>{sig}</span>)}
            </div>
            <div className="admin-inline-actions" style={{ marginTop: 12 }}>
              <button className="btn btn-xs" style={{ background: '#fef2f2', color: '#dc2626', borderColor: 'rgba(239,68,68,0.2)' }} onClick={() => {
                up(s => {
                  const item = s.anomalies.find(x => x.id === a.id)
                  if (item) item.status = '已冻结'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '冻结账号', target: a.user, result: '已冻结' })
                  s.msgItems.push({ tab: 'dm', name: a.user, preview: `您的账号因${a.type}已被冻结`, time: adminNowText(), quickReplies: [], messages: [{ role: 'self', text: `您的账号因"${a.type}"触发风控规则，已被临时冻结。如有疑问请联系客服。`, time: adminNowText() }] })
                  return s
                })
                showToast(`已冻结 ${a.user}，站内信已通知`)
              }}>冻结账号</button>
              <button className="btn btn-xs" onClick={() => {
                up(s => {
                  const item = s.anomalies.find(x => x.id === a.id)
                  if (item) item.status = '观察中'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '标记观察', target: a.user, result: '观察中' })
                  return s
                })
                showToast(`已将 ${a.user} 标记为观察`)
              }}>标记观察</button>
              <button className="btn btn-xs" onClick={() => {
                up(s => {
                  const item = s.anomalies.find(x => x.id === a.id)
                  if (item) item.status = '已关闭'
                  s.logs.unshift({ time: adminNowText(), actor: 'admin_root', action: '关闭告警', target: a.user, result: '已关闭' })
                  return s
                })
                showToast(`已关闭 ${a.user} 的告警`)
              }}>关闭告警</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ============================================================
   系统 · 权限管理
   ============================================================ */
function SystemRoles({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 角色卡片 */}
      <div className="admin-role-cards">
        {S.roles.map(r => (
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
                {S.roles.map(r => <th key={r.id}>{r.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {ADMIN_PERMISSION_MODULES.map(m => (
                <tr key={m.key}>
                  <td><strong>{m.label}</strong></td>
                  {S.roles.map(r => (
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
function SystemSecurity({ S }: { S: AdminState }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="admin-security-grid">
        {/* U 盾策略 */}
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">U 盾策略说明</div><div className="admin-card-sub">三因子认证机制与设备信任策略</div></div></div>
          <div className="admin-policy-list">
            <div className="admin-policy-item">
              <strong>三因子认证</strong>
              <p>每次登录需输入用户名 + 密码 + U 盾 OTP（6 位硬件验证码），确保管理员身份不可伪造。</p>
            </div>
            <div className="admin-policy-item">
              <strong>设备信任策略</strong>
              <p>可信设备 30 天内免 OTP 验证，新设备或信任过期后强制三因子。管理员可随时撤销设备信任。</p>
            </div>
            <div className="admin-policy-item">
              <strong>审计追踪</strong>
              <p>登录、退出、权限变更等关键操作均自动写入审计日志，支持按时间、操作者、动作类型检索。</p>
            </div>
            <div className="admin-policy-item">
              <strong>U 盾遗失处理</strong>
              <p>如 U 盾遗失，需联系超级管理员进行身份核验后重置。重置操作同样写入审计日志。</p>
            </div>
          </div>
        </div>

        {/* 可信设备列表 */}
        <div className="admin-card">
          <div className="admin-card-head"><div><div className="admin-card-title">可信设备列表</div></div></div>
          <div className="admin-list">
            {S.trustedDevices.map((d, i) => (
              <div className="admin-list-item" key={i}>
                <div className="admin-list-copy">
                  <strong>{d.device}</strong>
                  <p>地区：{d.region}</p>
                  <div className="admin-list-meta">有效期：{d.expires}</div>
                </div>
                <Tag text={d.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
