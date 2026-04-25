/**
 * Kapibala 独立管理后台 — 导航定义、类型与工具函数
 * 真实数据从 API 加载，此文件仅提供导航结构和辅助工具
 */

// ===== 导航类型 =====
export type NavItem = { key: string; label: string; desc: string }
export type NavGroup = { group: string; icon: string; items: NavItem[] }

// ===== 权限模块 =====
export type PermissionModule = { key: string; label: string }

export const ADMIN_PERMISSION_MODULES: PermissionModule[] = [
  { key: 'dashboard', label: '仪表盘' },
  { key: 'analytics', label: '数据统计' },
  { key: 'ops', label: '运营管理' },
  { key: 'content', label: '内容管理' },
  { key: 'trade', label: '交易管理' },
  { key: 'product', label: '产品配置' },
  { key: 'system_logs', label: '操作日志' },
  { key: 'system_anomaly', label: '异常反馈' },
  { key: 'system_roles', label: '权限管理' },
  { key: 'system_security', label: '安全登录' },
]

// ===== 导航结构（严格按照原型） =====
export const ADMIN_NAV: NavGroup[] = [
  { group: '仪表盘', icon: '📊', items: [{ key: 'dashboard.overview', label: '概览', desc: '日活折线图与待处理事项' }] },
  { group: '数据统计', icon: '📈', items: [{ key: 'analytics.overview', label: '指标总览', desc: '社区关键指标卡片与趋势' }, { key: 'analytics.timeseries', label: '趋势分析', desc: '多事件叠加折线图（今日/7天/30天/90天/至今）' }, { key: 'analytics.events', label: '事件明细', desc: '原始事件查询与下钻' }, { key: 'analytics.alerts', label: '监控告警', desc: '关键指标阈值与异常预警' }] },
  { group: '运营管理', icon: '📣', items: [{ key: 'ops.notice', label: '公告管理', desc: '发布、定时与历史公告' }, { key: 'ops.tracking', label: '社区埋点', desc: '事件采集、行为追踪与规则配置' }, { key: 'ops.feedback', label: '用户反馈', desc: '反馈列表与站内信回复' }] },
  { group: '内容管理', icon: '🧩', items: [{ key: 'content.audit', label: '内容审核', desc: '列表、内容预览与官方私信' }, { key: 'content.report', label: '举报处理', desc: '举报列表、预览与处理' }, { key: 'content.distribution', label: '内容管理', desc: '帖子/视频算法权重限时加推与下架' }, { key: 'content.editorial', label: '编辑推荐', desc: 'AI 工具推荐与 Banner 轮播' }] },
  { group: '交易管理', icon: '💳', items: [{ key: 'trade.funds', label: '资金交易', desc: '充值、打赏、提现、购买' }, { key: 'trade.orders', label: '订单管理', desc: '订单列表与详情' }, { key: 'trade.disputes', label: '订单纠纷', desc: '退款、延长收货与处理记录' }, { key: 'trade.income', label: '平台收入', desc: '抽成、订阅与 AI 额度收入' }] },
  { group: '产品配置', icon: '🛠', items: [{ key: 'product.models', label: '模型市场', desc: '便捷添加与编辑模型' }, { key: 'product.tools', label: 'AI 工具管理', desc: '工具列表与排版配置' }, { key: 'product.video', label: '视频管理', desc: '视频列表、封面与 Banner' }, { key: 'product.recommend', label: '推荐内容', desc: '推荐帖子与推荐视频' }] },
  { group: '系统', icon: '🧱', items: [{ key: 'system.logs', label: '操作日志', desc: '只读审计与行为留痕' }, { key: 'system.anomaly', label: '异常反馈', desc: '风险监控、告警处置、冻结账号' }, { key: 'system.roles', label: '权限管理', desc: '账号与低权限模块配置' }, { key: 'system.security', label: '安全登录', desc: 'U 盾、设备信任与策略配置' }] },
]

// ===== 工具函数 =====
export function adminNowText(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function adminAfterHours(hours: number): string {
  const d = new Date(Date.now() + hours * 3600000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function formatTime(dateStr: string | Date | null | undefined): string {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return String(dateStr)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function statusCls(text: string): string {
  const t = String(text || '').toLowerCase()
  // 红色系
  if (t.includes('高风险') || t.includes('risk') || t.includes('suspend') || t.includes('reject') || t.includes('fail') || t.includes('block') || t.includes('removed') || t.includes('冻结') || t.includes('下架') || t.includes('待处置') || t.includes('refund')) return 't-rd'
  // 绿色系
  if (t.includes('success') || t.includes('active') || t.includes('verified') || t.includes('publish') || t.includes('approved') || t.includes('completed') || t.includes('已通过') || t.includes('启用') || t.includes('成功') || t.includes('action_taken') || t.includes('up')) return 't-gn'
  // 琥珀色系
  if (t.includes('pending') || t.includes('review') || t.includes('processing') || t.includes('draft') || t.includes('观察') || t.includes('待') || t.includes('under') || t.includes('paused') || t.includes('hidden') || t.includes('private')) return 't-am'
  // 蓝色默认
  return 't-bl'
}

export function adminFindMeta(key: string): { group: string; label: string; desc: string } {
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      if (item.key === key) return { group: group.group, label: item.label, desc: item.desc }
    }
  }
  return { group: '后台管理', label: '概览', desc: '' }
}

// ===== 角色定义（前端展示用） =====
export const ADMIN_ROLES = [
  { id: 'role-1', name: '超级管理员', account: 'admin_root', scope: '全部模块', perms: ['dashboard', 'analytics', 'ops', 'content', 'trade', 'product', 'system_logs', 'system_anomaly', 'system_roles', 'system_security'] },
  { id: 'role-2', name: '内容审核员', account: 'content_reviewer', scope: '内容与举报', perms: ['dashboard', 'analytics', 'content', 'system_logs'] },
  { id: 'role-3', name: '财务只读', account: 'finance_viewer', scope: '交易与收入只读', perms: ['dashboard', 'trade', 'system_logs'] },
]
