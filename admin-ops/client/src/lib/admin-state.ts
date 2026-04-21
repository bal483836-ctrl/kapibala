/**
 * Kapibala 独立管理后台 — 数据模型与状态管理
 * 严格参照 kapibala-admin-secure.html 原型中的 ADMIN_STATE 结构
 */

// ===== 类型定义 =====
export type NavItem = { key: string; label: string; desc: string }
export type NavGroup = { group: string; icon: string; items: NavItem[] }
export type TodoItem = { title: string; detail: string; owner: string }
export type Notice = { id: string; title: string; status: string; schedule: string; reach: string; operator: string; updated: string }
export type Feedback = { id: string; user: string; category: string; content: string; status: string; reply: string }
export type Audit = { id: string; type: string; title: string; author: string; status: string; reason: string; preview: string; actionNote: string }
export type Report = { id: string; title: string; targetUser: string; reason: string; status: string; preview: string; risk: string }
export type Distribution = { id: string; type: string; title: string; weight: number; uplift: string; until: string; status: string }
export type EditorialTool = { name: string; slot: string; note: string }
export type Banner = { id: string; position: string; content: string; status: string }
export type FundSummary = { label: string; value: string; trend: string }
export type FundItem = { id: string; type: string; user: string; amount: string; status: string; time: string }
export type Order = { id: string; buyer: string; seller: string; title: string; amount: string; status: string; detail: string }
export type Dispute = { id: string; orderId: string; buyer: string; seller: string; claim: string; status: string }
export type IncomeMonthly = { month: string; commission: string; subscription: string; ai: string }
export type Model = { name: string; vendor: string; type: string; price: string; status: string }
export type AiTool = { name: string; layout: string; visible: string; ops: string }
export type Video = { title: string; cover: string; banner: string; status: string }
export type RecommendItem = { title: string; reason: string }
export type LogEntry = { time: string; actor: string; action: string; target: string; result: string }
export type Anomaly = { id: string; type: string; user: string; detail: string; risk: string; status: string; signals: string[] }
export type Role = { id: string; name: string; account: string; scope: string; perms: string[] }
export type TrustedDevice = { device: string; region: string; expires: string; status: string }
export type MsgItem = { tab: string; name: string; preview: string; time: string; quickReplies: string[]; messages: { role: string; text: string; time: string }[] }

export type PermissionModule = { key: string; label: string }

export interface AdminState {
  initialized: boolean
  authenticated: boolean
  current: string
  selectedAudit: string
  selectedReport: string
  selectedOrder: string
  nav: NavGroup[]
  dau: { labels: string[]; values: number[] }
  todo: TodoItem[]
  notices: Notice[]
  stats: { users: number[]; contents: number[]; trades: number[]; ai: number[] }
  feedbacks: Feedback[]
  audits: Audit[]
  reports: Report[]
  distribution: Distribution[]
  editorial: { tools: EditorialTool[]; banners: Banner[] }
  funds: { summary: FundSummary[]; list: FundItem[] }
  orders: Order[]
  disputes: Dispute[]
  income: { bars: number[]; monthly: IncomeMonthly[] }
  models: Model[]
  aiTools: AiTool[]
  videos: Video[]
  recommend: { posts: RecommendItem[]; videos: RecommendItem[] }
  logs: LogEntry[]
  anomalies: Anomaly[]
  roles: Role[]
  trustedDevices: TrustedDevice[]
  msgItems: MsgItem[]
}

export const ADMIN_PERMISSION_MODULES: PermissionModule[] = [
  { key: 'dashboard', label: '仪表盘' },
  { key: 'ops', label: '运营管理' },
  { key: 'content', label: '内容管理' },
  { key: 'trade', label: '交易管理' },
  { key: 'product', label: '产品配置' },
  { key: 'system_logs', label: '操作日志' },
  { key: 'system_anomaly', label: '异常反馈' },
  { key: 'system_roles', label: '权限管理' },
  { key: 'system_security', label: '安全登录' },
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

export function adminStatusCls(text: string): string {
  const t = String(text || '')
  if (t.includes('高风险') || t.includes('待处置') || t.includes('待处理') || t.includes('下架') || t.includes('已冻结')) return 't-rd'
  if (t.includes('已发布') || t.includes('启用') || t.includes('成功') || t.includes('推荐中') || t.includes('加推中') || t.includes('正常')) return 't-gn'
  if (t.includes('待') || t.includes('观察') || t.includes('处理中') || t.includes('草稿')) return 't-am'
  return 't-bl'
}

export function adminFindMeta(state: AdminState, key: string): { group: string; label: string; desc: string } {
  for (const group of state.nav) {
    for (const item of group.items) {
      if (item.key === key) return { group: group.group, label: item.label, desc: item.desc }
    }
  }
  return { group: '后台管理', label: '概览', desc: '' }
}

// ===== 初始状态（严格按照原型） =====
export function createInitialState(): AdminState {
  return {
    initialized: false,
    authenticated: false,
    current: 'dashboard.overview',
    selectedAudit: 'audit-1',
    selectedReport: 'report-1',
    selectedOrder: 'order-1',
    nav: [
      { group: '仪表盘', icon: '📊', items: [{ key: 'dashboard.overview', label: '概览', desc: '日活折线图与待处理事项' }] },
      { group: '运营管理', icon: '📣', items: [{ key: 'ops.notice', label: '公告管理', desc: '发布、定时与历史公告' }, { key: 'ops.stats', label: '数据统计', desc: '用户、内容、交易、AI 图表' }, { key: 'ops.feedback', label: '用户反馈', desc: '反馈列表与站内信回复' }] },
      { group: '内容管理', icon: '🧩', items: [{ key: 'content.audit', label: '内容审核', desc: '列表、内容预览与官方私信' }, { key: 'content.report', label: '举报处理', desc: '举报列表、预览与处理' }, { key: 'content.distribution', label: '内容管理', desc: '帖子/视频算法权重限时加推与下架' }, { key: 'content.editorial', label: '编辑推荐', desc: 'AI 工具推荐与 Banner 轮播' }] },
      { group: '交易管理', icon: '💳', items: [{ key: 'trade.funds', label: '资金交易', desc: '充值、打赏、提现、购买' }, { key: 'trade.orders', label: '订单管理', desc: '订单列表与详情' }, { key: 'trade.disputes', label: '订单纠纷', desc: '退款、延长收货与处理记录' }, { key: 'trade.income', label: '平台收入', desc: '抽成、订阅与 AI 额度收入' }] },
      { group: '产品配置', icon: '🛠', items: [{ key: 'product.models', label: '模型市场', desc: '便捷添加与编辑模型' }, { key: 'product.tools', label: 'AI 工具管理', desc: '工具列表与排版配置' }, { key: 'product.video', label: '视频管理', desc: '视频列表、封面与 Banner' }, { key: 'product.recommend', label: '推荐内容', desc: '推荐帖子与推荐视频' }] },
      { group: '系统', icon: '🧱', items: [{ key: 'system.logs', label: '操作日志', desc: '只读审计与行为留痕' }, { key: 'system.anomaly', label: '异常反馈', desc: '风险监控、告警处置、冻结账号' }, { key: 'system.roles', label: '权限管理', desc: '账号与低权限模块配置' }, { key: 'system.security', label: '安全登录', desc: 'U 盾、设备信任与策略配置' }] },
    ],
    dau: { labels: ['04/12', '04/13', '04/14', '04/15', '04/16', '04/17', '04/18'], values: [12680, 13120, 13640, 14850, 15220, 16080, 16840] },
    todo: [
      { title: '处理高风险 API 滥用告警', detail: '同一账号 15 分钟内触发 4 次模型切换与超额调用', owner: '风控系统 · 紧急' },
      { title: '复核视频《从零构建 Agent》举报单', detail: '举报理由为"标题党与误导宣传"，需人工复看封面与描述', owner: '内容审核 · 今日' },
      { title: '发布节日活动公告', detail: '活动 Banner 已设计完成，待选择 4 月 20 日 10:00 定时投放', owner: '运营公告 · 今日' },
      { title: '处理订单纠纷 #KPB-20391', detail: '买家申请部分退款，卖家要求延长 48 小时交付', owner: '交易中台 · 待跟进' },
      { title: '冻结可疑刷量账号', detail: '账号 tech_fastnews 在 3 小时内连续触发异常互动与异常登录', owner: '异常监控 · 高风险' },
    ],
    notices: [
      { id: 'notice-1', title: '五一创作激励计划上线', status: '已发布', schedule: '立即发布', reach: '全站用户', operator: 'Luna', updated: '10 分钟前' },
      { id: 'notice-2', title: '视频专区 Banner 改版预告', status: '待定时', schedule: '04-20 10:00', reach: '视频频道', operator: 'Mika', updated: '今天 09:12' },
      { id: 'notice-3', title: '模型市场服务条款调整', status: '草稿', schedule: '待确认', reach: '模型市场', operator: 'Rex', updated: '昨天 18:40' },
    ],
    stats: { users: [820, 910, 980, 1040, 1170, 1250], contents: [132, 148, 156, 171, 168, 182], trades: [38, 46, 52, 57, 63, 71], ai: [12600, 13800, 14900, 15300, 16100, 17600] },
    feedbacks: [
      { id: 'fb-1', user: 'Lydia_AI', category: '体验优化', content: '建议在学习树里增加"收藏节点"入口，方便下次继续学。', status: '待回复', reply: '我们已纳入学习树下一轮迭代，会优先补齐"收藏节点"和"继续学习"入口，并在站内信通知你。' },
      { id: 'fb-2', user: 'PromptMason', category: '功能建议', content: '希望视频页能支持稍后再看与置顶收藏。', status: '待回复', reply: '已收到你的建议，我们会把"稍后再看"和"个人收藏"纳入视频改版需求池，后续会通过站内信同步进度。' },
      { id: 'fb-3', user: 'DataJuno', category: 'Bug 反馈', content: '订单页切换到"已退款"后偶尔会白屏，刷新后恢复。', status: '已回复', reply: '技术同学已定位到列表状态切换时的渲染异常，修复后会第一时间通过站内信告知你。' },
    ],
    audits: [
      { id: 'audit-1', type: '帖子', title: '从零搭建企业 RAG 闭环', author: 'RAGCraft', status: '待审核', reason: '内容命中"企业案例"标签，需要人工核验真实性与商业承诺。', preview: '文章主体围绕召回、重排、权限隔离和工单联动展开，包含 3 张架构图与 2 段客户案例节选。', actionNote: '审核通过后，请以官方私信提醒作者补充"适用范围"和"真实效果边界"。' },
      { id: 'audit-2', type: '视频', title: '10 分钟学会 Qwen2.5 微调', author: 'TuneLab', status: '待审核', reason: '封面使用"十倍提效"描述，需复核是否存在夸大宣传。', preview: '视频展示数据准备、LoRA 参数选择和训练日志，封面带有"10x"文案。', actionNote: '若通过，建议发送官方私信要求作者补充实验环境与显卡配置。' },
      { id: 'audit-3', type: '帖子', title: 'Stable Diffusion 3 商拍工作流', author: 'VisualForge', status: '待补充', reason: '文章含多张商拍案例图，需确认版权来源。', preview: '内容完整，但素材来源说明不足，作者暂未上传授权凭证。', actionNote: '打回后引导作者补充授权说明，并说明再次提交所需材料。' },
    ],
    reports: [
      { id: 'report-1', title: '视频《AI 副业 3 天回本》', targetUser: 'growth_hack_x', reason: '标题夸大 + 疑似引导站外交易', status: '待处理', preview: '用户举报该视频在简介中引导加微信购买课程，并承诺"包赚"。', risk: '高风险' },
      { id: 'report-2', title: '帖子《免费分享 GPT-4o Key》', targetUser: 'open_key_house', reason: '疑似违规传播密钥', status: '待处理', preview: '帖子正文公开张贴疑似第三方 API Key 截图，评论区已有 12 条跟帖索取。', risk: '高风险' },
      { id: 'report-3', title: '视频《手把手刷播放量》', targetUser: 'boost_play_lab', reason: '刷量教学', status: '观察中', preview: '内容涉及批量设备切换与自动化脚本，可能诱导刷量。', risk: '中风险' },
    ],
    distribution: [
      { id: 'dist-1', type: '帖子', title: 'RAG 系统从 Naive 到 Advanced', weight: 72, uplift: '+22%', until: '未加推', status: '正常' },
      { id: 'dist-2', type: '视频', title: '从零构建 AI Agent：ReAct 框架实践', weight: 88, uplift: '+41%', until: '2026-04-19 20:00', status: '加推中' },
      { id: 'dist-3', type: '视频', title: 'Stable Diffusion 3 本地部署完全指南', weight: 64, uplift: '+16%', until: '未加推', status: '正常' },
      { id: 'dist-4', type: '帖子', title: '一张表管理微调实验变量', weight: 91, uplift: '+55%', until: '2026-04-21 10:00', status: '加推中' },
    ],
    editorial: {
      tools: [
        { name: 'Perplexity AI', slot: '本周主推', note: '适合放在 AI 搜索类首位曝光，维持现有点击热度。' },
        { name: 'DeepSeek', slot: '模型编辑推荐', note: '与 API 配置中心联动，建议继续放在首屏。' },
        { name: 'Cursor', slot: '效率工具推荐', note: '用户留资与收藏率持续上升，可增加专题推荐位。' },
      ],
      banners: [
        { id: 'banner-1', position: '首页轮播 1', content: '五一创作激励计划', status: '启用' },
        { id: 'banner-2', position: '视频频道轮播 1', content: '连续学习周挑战', status: '启用' },
        { id: 'banner-3', position: 'AI 工具频道轮播 2', content: '编辑推荐：Perplexity AI', status: '待上线' },
      ],
    },
    funds: {
      summary: [
        { label: '今日资金流入', value: '¥ 68,420', trend: '+12.6%' },
        { label: '待处理提现', value: '18 笔', trend: '需复核 3 笔' },
        { label: '打赏流水', value: '¥ 9,820', trend: '+8.4%' },
        { label: '购买转化', value: '312 单', trend: '+5.1%' },
      ],
      list: [
        { id: 'tx-1', type: '充值', user: 'LoraCamp', amount: '¥ 299', status: '成功', time: '10:21' },
        { id: 'tx-2', type: '打赏', user: 'llmlab_cn', amount: '¥ 66', status: '成功', time: '10:06' },
        { id: 'tx-3', type: '提现', user: 'visualforge', amount: '¥ 2,400', status: '待审核', time: '09:48' },
        { id: 'tx-4', type: '购买', user: 'prod_ops', amount: '¥ 1,299', status: '成功', time: '09:22' },
        { id: 'tx-5', type: '充值', user: 'rag_builder', amount: '¥ 999', status: '成功', time: '08:51' },
      ],
    },
    orders: [
      { id: 'order-1', buyer: 'prod_ops', seller: 'deeplearner_zh', title: 'AI 模型部署咨询', amount: '¥ 1,299', status: '待收货', detail: '卖家已交付部署文档、脚本和环境说明，当前等待买家验收。' },
      { id: 'order-2', buyer: 'ops_chen', seller: 'prompt_lab', title: 'Prompt 优化诊断', amount: '¥ 399', status: '待补充信息', detail: '卖家请求补充业务背景、目标用户和失败案例。' },
      { id: 'order-3', buyer: 'kb_builder', seller: 'rag_lab', title: '企业知识库接入服务', amount: '¥ 2,999', status: '服务中', detail: '项目进入接口联调阶段，预计 2 天内完成测试交付。' },
    ],
    disputes: [
      { id: 'dp-1', orderId: '#KPB-20391', buyer: 'growth_pm', seller: 'prompt_lab', claim: '效果未达预期，申请部分退款', status: '待处理' },
      { id: 'dp-2', orderId: '#KPB-20288', buyer: 'aigc_team', seller: 'visualforge', claim: '买家要求延长 48 小时收货', status: '处理中' },
      { id: 'dp-3', orderId: '#KPB-20110', buyer: 'model_ops', seller: 'deploy_studio', claim: '交付缺少部署脚本，申请全额退款', status: '待处理' },
    ],
    income: {
      bars: [42000, 36500, 18800, 12400],
      monthly: [
        { month: '2026-01', commission: '¥ 118,000', subscription: '¥ 72,000', ai: '¥ 54,000' },
        { month: '2026-02', commission: '¥ 124,000', subscription: '¥ 79,000', ai: '¥ 61,000' },
        { month: '2026-03', commission: '¥ 136,000', subscription: '¥ 83,000', ai: '¥ 68,000' },
      ],
    },
    models: [
      { name: 'DeepSeek-V3', vendor: 'DeepSeek', type: '文本生成', price: '¥ 0.8 / 1M', status: '启用' },
      { name: 'GPT-4o-mini', vendor: 'OpenAI', type: '多模态', price: '¥ 1.5 / 1M', status: '启用' },
      { name: 'Qwen2.5-7B', vendor: '阿里云', type: '开源模型', price: '平台托管', status: '草稿' },
      { name: 'Claude 3.5 Sonnet', vendor: 'Anthropic', type: '推理与写作', price: '¥ 3.2 / 1M', status: '启用' },
    ],
    aiTools: [
      { name: 'ChatGPT', layout: '首屏卡片 1', visible: '显示', ops: '支持标签轮播与收藏' },
      { name: 'DeepSeek', layout: '首屏卡片 2', visible: '显示', ops: '与模型市场联动推荐' },
      { name: 'Midjourney', layout: '视觉工具区', visible: '显示', ops: '保留付费标识与 Banner 位' },
      { name: 'Cursor', layout: '效率工具区', visible: '隐藏', ops: '准备在下一期上线' },
    ],
    videos: [
      { title: '【实战】用 LoRA 微调 Qwen2.5', cover: '封面 A', banner: '视频 Banner 1', status: '推荐中' },
      { title: '从零构建 AI Agent：ReAct 框架实践', cover: '封面 B', banner: '视频 Banner 2', status: '推荐中' },
      { title: 'RAG 全流程实战：从检索到生成', cover: '封面 C', banner: '待分配', status: '正常' },
      { title: 'Stable Diffusion 3 本地部署完全指南', cover: '封面 D', banner: '候补 Banner', status: '正常' },
    ],
    recommend: {
      posts: [
        { title: 'RAG 系统从 Naive 到 Advanced', reason: '与学习树、检索增强主题强相关' },
        { title: '一张表管理微调实验变量', reason: '适合接在视频实战之后继续阅读' },
        { title: '从评测误差反推下一轮训练方向', reason: '适合作为训练专题延展内容' },
      ],
      videos: [
        { title: '从零构建 AI Agent：ReAct 框架实践', reason: '当前热视频，完播率与收藏率均高' },
        { title: 'Flash Attention v3 完整解析与实现', reason: '技术深度高，适合作为学习树推荐' },
        { title: 'RAG 全流程实战：从检索到生成', reason: '新用户转化路径表现稳定' },
      ],
    },
    logs: [
      { time: '2026-04-18 10:42', actor: 'Luna', action: '发布公告', target: '五一创作激励计划', result: '成功' },
      { time: '2026-04-18 10:35', actor: 'Rex', action: '加推内容 72 小时', target: '从零构建 AI Agent：ReAct 框架实践', result: '成功' },
      { time: '2026-04-18 10:31', actor: 'Mika', action: '处理举报', target: '免费分享 GPT-4o Key', result: '已下架待复核' },
      { time: '2026-04-18 10:20', actor: 'System', action: '异常预警', target: 'tech_fastnews', result: '推送高风险告警' },
      { time: '2026-04-18 09:58', actor: 'Aiden', action: '权限变更', target: '财务只读账号', result: '新增"订单管理-只读"权限' },
    ],
    anomalies: [
      { id: 'an-1', type: '频繁登录失败', user: 'tech_fastnews', detail: '30 分钟内连续失败登录 17 次，且设备指纹切换 5 次。', risk: '高风险', status: '待处置', signals: ['异地 IP', '设备切换', '密码爆破'] },
      { id: 'an-2', type: '异常大额充值', user: 'topup_wave', detail: '单账号 15 分钟内连续发起 6 笔接近风控阈值的充值。', risk: '高风险', status: '待处置', signals: ['连续大额', '同卡多次', '时段异常'] },
      { id: 'an-3', type: '刷量行为', user: 'boost_play_lab', detail: '同一内容在极短时间内出现高重复来源流量与异常互动比。', risk: '高风险', status: '观察中', signals: ['播放激增', '互动失衡', '同源设备'] },
      { id: 'an-4', type: 'API 滥用', user: 'api_spike_07', detail: '免费额度账号 10 分钟内切换 4 个模型并持续打满限额。', risk: '高风险', status: '待处置', signals: ['高频调用', '模型切换', '额度耗尽'] },
      { id: 'an-5', type: '异常提现', user: 'visualforge', detail: '新绑定收款账户后立即申请高额提现，历史行为不一致。', risk: '中风险', status: '待复核', signals: ['新账户', '高额提现', '行为突变'] },
      { id: 'an-6', type: '内容搬运', user: 'copy_hunter', detail: '连续 3 篇帖子与站外文章高度相似，原创度异常偏低。', risk: '中风险', status: '观察中', signals: ['相似度高', '短时间多篇', '外链引用异常'] },
    ],
    roles: [
      { id: 'role-1', name: '超级管理员', account: 'admin_root', scope: '全部模块', perms: ['dashboard', 'ops', 'content', 'trade', 'product', 'system_logs', 'system_anomaly', 'system_roles', 'system_security'] },
      { id: 'role-2', name: '内容审核员', account: 'content_reviewer', scope: '内容与举报', perms: ['dashboard', 'content', 'system_logs'] },
      { id: 'role-3', name: '财务只读', account: 'finance_viewer', scope: '交易与收入只读', perms: ['dashboard', 'trade', 'system_logs'] },
    ],
    trustedDevices: [
      { device: 'MacBook Pro · Chrome', region: '上海', expires: '未启用', status: '待信任' },
      { device: 'Windows 11 · Edge', region: '深圳', expires: '2026-04-30', status: '已信任' },
    ],
    msgItems: [
      { tab: 'dm', name: '平台通知助手', preview: '后台回复、审核结果与冻结通知会集中展示在这里。', time: '刚刚', quickReplies: ['收到', '继续跟进', '请补充信息'], messages: [{ role: 'peer', text: '这是独立管理站点中的站内信中心，用于查看管理员回复、审核私信和风控通知。', time: '刚刚' }] },
    ],
  }
}
