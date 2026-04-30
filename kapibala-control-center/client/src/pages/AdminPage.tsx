/*
 * Neo-Archive Ops 页面风格提醒：
 * 后台必须像"档案指挥舱"，不是普通卡片堆叠仪表盘。
 * 每个操作都要指向一个真实回写结果：公告、反馈、推荐、审核或订单。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Streamdown } from "streamdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/ops/ThemeToggle";
import {
  getFeedbackPlaceholder,
  getLatestPublishedNotice,
  useKapibalaData,
} from "@/contexts/KapibalaDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { NoticeItem } from "@/lib/kapibala-data";
import {
  ActivitySquare,
  ArrowLeft,
  BellRing,
  Bold,
  BookCheck,
  Boxes,
  BriefcaseBusiness,
  Calendar,
  ChartNoAxesCombined,
  ClipboardCheck,
  Code,
  Eye,
  FileClock,
  FileText,
  Heading2,
  ImageIcon,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  MessageCircleMore,
  MoonStar,
  Pencil,
  ShieldHalf,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import ReportPanel from "@/components/ops/ReportPanel";
import type { ReportSession } from "@/lib/report-api";
import { loginForReports } from "@/lib/report-api";

const heroLight =
  "https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/jNJ3VJHzL6XvXn4dVQvrJD/kapibala-admin-hero-archive-console-CRH7CQtzakeBS5AHge2cuz.webp";
const heroDark =
  "https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/jNJ3VJHzL6XvXn4dVQvrJD/kapibala-admin-night-shift-console-WK5myetr5gLfKBtmBzU9pJ.webp";

type AdminView = "overview" | "notice" | "feedback" | "content" | "orders" | "reports";

const navItems: { key: AdminView; label: string; desc: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "overview", label: "总览", desc: "查看关键指标与回写动态", icon: ChartNoAxesCombined },
  { key: "notice", label: "公告中心", desc: "草稿、发布与公告同步", icon: BellRing },
  { key: "feedback", label: "反馈桌", desc: "查看前台反馈并回写私信", icon: MessageCircleMore },
  { key: "content", label: "内容调度", desc: "推荐位、审核与加推控制", icon: Boxes },
  { key: "orders", label: "订单处理", desc: "订单状态与通知回写", icon: BriefcaseBusiness },
  { key: "reports", label: "举报管理", desc: "查看举报、下架内容与回复举报者", icon: ShieldHalf },
];

/* ─── Markdown Toolbar Actions ─── */
const mdActions = [
  { icon: Heading2, label: "标题", before: "## ", after: "" },
  { icon: Bold, label: "加粗", before: "**", after: "**" },
  { icon: Italic, label: "斜体", before: "*", after: "*" },
  { icon: List, label: "无序列表", before: "- ", after: "" },
  { icon: ListOrdered, label: "有序列表", before: "1. ", after: "" },
  { icon: Code, label: "代码块", before: "```\n", after: "\n```" },
  { icon: Link2, label: "链接", before: "[", after: "](url)" },
  { icon: ImageIcon, label: "图片", before: "![alt](", after: ")" },
];

/* ─── Collapsible Hero Hook ─── */
function useHeroCollapse(threshold = 120) {
  const [collapsed, setCollapsed] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;

    let ticking = false;
    const handler = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          setCollapsed(el.scrollTop > threshold);
          ticking = false;
        });
      }
    };

    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [threshold]);

  return { collapsed, mainRef };
}

export default function AdminPage() {
  const {
    state,
    metrics,
    createNotice,
    updateNotice,
    publishNotice,
    unpublishNotice,
    deleteNotice,
    scheduleNotice,
    updateAdminProfile,
    replyFeedback,
    updateFeedbackStatus,
    setRecommendationStage,
    toggleRecommendationStatus,
    boostDistribution,
    resolveAudit,
    updateOrderStatus,
    resetAll,
  } = useKapibalaData();
  const { theme } = useTheme();

  const [activeView, setActiveView] = useState<AdminView>("overview");
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [loginUser, setLoginUser] = useState("admin_root");
  const [loginPwd, setLoginPwd] = useState("Kapibala#2026");
  const [loginOtp, setLoginOtp] = useState("246810");
  const [remember, setRemember] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  /* ── Report session (real backend API) ── */
  const [reportSession, setReportSession] = useState<ReportSession | null>(null);
  const [reportLoginLoading, setReportLoginLoading] = useState(false);
  const [reportApiBase, setReportApiBase] = useState("");
  const [reportUsername, setReportUsername] = useState("");
  const [reportPassword, setReportPassword] = useState("");

  /* ── Notice editor state ── */
  const [editingNotice, setEditingNotice] = useState<NoticeItem | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [draftNotice, setDraftNotice] = useState({
    title: "",
    summary: "",
    body: "",
    channel: "全站公告",
    highlight: "",
  });
  const [scheduleTime, setScheduleTime] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  /* ── Admin profile editor ── */
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: state.adminProfile.name,
    avatar: state.adminProfile.avatar,
  });

  const { collapsed, mainRef } = useHeroCollapse(100);

  const latestNotice = useMemo(() => getLatestPublishedNotice(state.notices), [state.notices]);
  const selectedFeedback =
    state.feedbacks.find((item) => item.id === selectedFeedbackId) ?? state.feedbacks[0] ?? null;
  const selectedOrder =
    state.orders.find((item) => item.id === selectedOrderId) ?? state.orders[0] ?? null;
  const heroImage = theme === "dark" ? heroDark : heroLight;

  useEffect(() => {
    if (selectedFeedback) {
      setReplyDraft(getFeedbackPlaceholder(selectedFeedback));
    }
  }, [selectedFeedback]);

  useEffect(() => {
    const trustedUntil = window.localStorage.getItem("kapibala-admin-trusted-until");
    if (trustedUntil && Number(trustedUntil) > Date.now()) {
      setAuthenticated(true);
    }
  }, []);

  const handleLogin = () => {
    if (!loginUser.trim() || !loginPwd.trim()) {
      toast("请输入管理员账号与密码");
      return;
    }

    if (loginOtp.trim() !== "246810") {
      toast("U 盾验证码错误，请输入 246810");
      return;
    }

    if (remember) {
      window.localStorage.setItem(
        "kapibala-admin-trusted-until",
        String(Date.now() + 30 * 24 * 60 * 60 * 1000),
      );
    }

    setAuthenticated(true);
    toast("已通过安全登录，后台工作台已开启");
  };

  const handleLogout = () => {
    window.localStorage.removeItem("kapibala-admin-trusted-until");
    setAuthenticated(false);
    toast("已退出后台安全会话");
  };

  /* ── Markdown toolbar insert ── */
  const insertMarkdown = (before: string, after: string) => {
    const ta = bodyRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const text = draftNotice.body;
    const selected = text.substring(start, end);
    const replacement = `${before}${selected || "文本"}${after}`;
    const next = text.substring(0, start) + replacement + text.substring(end);
    setDraftNotice((c) => ({ ...c, body: next }));
    requestAnimationFrame(() => {
      ta.focus();
      const cursorPos = start + before.length + (selected || "文本").length + after.length;
      ta.setSelectionRange(cursorPos, cursorPos);
    });
  };

  /* ── Notice CRUD handlers ── */
  const handleCreateNotice = (status: "草稿" | "已发布") => {
    if (!draftNotice.title.trim() || !draftNotice.summary.trim() || !draftNotice.highlight.trim()) {
      toast("请填写公告标题、摘要与同步说明");
      return;
    }

    createNotice({ ...draftNotice, status });
    setDraftNotice({ title: "", summary: "", body: "", channel: "全站公告", highlight: "" });
    setIsCreating(false);
    setPreviewMode(false);
    toast(status === "已发布" ? "公告已创建并发布到前台" : "公告草稿已保存");
  };

  const handleSaveEdit = () => {
    if (!editingNotice) return;
    updateNotice({
      id: editingNotice.id,
      title: draftNotice.title,
      summary: draftNotice.summary,
      body: draftNotice.body,
      channel: draftNotice.channel,
      highlight: draftNotice.highlight,
    });
    setEditingNotice(null);
    setPreviewMode(false);
    toast("公告内容已更新");
  };

  const startEdit = (notice: NoticeItem) => {
    setEditingNotice(notice);
    setIsCreating(false);
    setDraftNotice({
      title: notice.title,
      summary: notice.summary,
      body: notice.body || "",
      channel: notice.channel,
      highlight: notice.highlight,
    });
    setPreviewMode(false);
  };

  const startCreate = () => {
    setIsCreating(true);
    setEditingNotice(null);
    setDraftNotice({ title: "", summary: "", body: "", channel: "全站公告", highlight: "" });
    setPreviewMode(false);
    setScheduleTime("");
  };

  const handleSchedule = (noticeId: string) => {
    if (!scheduleTime) {
      toast("请选择定时发布时间");
      return;
    }
    const scheduled = new Date(scheduleTime);
    if (scheduled.getTime() <= Date.now()) {
      toast("定时发布时间必须在当前时间之后");
      return;
    }
    scheduleNotice(noticeId, scheduled.toISOString());
    setScheduleTime("");
    toast(`公告已设置为 ${scheduled.toLocaleString("zh-CN")} 自动发布`);
  };

  const handleSaveProfile = () => {
    if (!profileDraft.name.trim()) {
      toast("管理员昵称不能为空");
      return;
    }
    updateAdminProfile(profileDraft);
    setShowProfileEditor(false);
    toast("管理员资料已更新");
  };

  /* ─── Custom Tooltip for User Growth Chart ─── */
  const UserGrowthTooltip = useCallback(({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="archive-chart-tooltip">
        <p className="archive-chart-tooltip-label">{label}</p>
        <p className="archive-chart-tooltip-row">
          <span className="archive-chart-tooltip-dot" style={{ background: "#d49862" }} />
          用户总量：<strong>{payload[0]?.value?.toLocaleString()}</strong>
        </p>
      </div>
    );
  }, []);

  /* ─── Markdown Editor Component ─── */
  const renderMarkdownEditor = () => (
    <div className="space-y-3">
      <input
        value={draftNotice.title}
        onChange={(e) => setDraftNotice((c) => ({ ...c, title: e.target.value }))}
        className="archive-input"
        placeholder="公告标题"
      />
      <textarea
        value={draftNotice.summary}
        onChange={(e) => setDraftNotice((c) => ({ ...c, summary: e.target.value }))}
        className="archive-input min-h-16 resize-none"
        placeholder="公告摘要，用于前台公告条与通知卡片。"
      />
      <select
        value={draftNotice.channel}
        onChange={(e) => setDraftNotice((c) => ({ ...c, channel: e.target.value }))}
        className="archive-input"
      >
        <option>全站公告</option>
        <option>学习频道</option>
        <option>视频频道</option>
        <option>交易中心</option>
      </select>

      {/* ── Markdown Body Editor with Toolbar ── */}
      <div className="archive-md-editor">
        <div className="archive-md-toolbar">
          <div className="flex flex-wrap gap-1">
            {mdActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  type="button"
                  title={action.label}
                  className="archive-md-toolbar-btn"
                  onClick={() => insertMarkdown(action.before, action.after)}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={`archive-md-toolbar-btn ${previewMode ? "archive-md-toolbar-btn-active" : ""}`}
            onClick={() => setPreviewMode(!previewMode)}
            title={previewMode ? "编辑" : "预览"}
          >
            {previewMode ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span className="text-xs ml-1">{previewMode ? "编辑" : "预览"}</span>
          </button>
        </div>

        {previewMode ? (
          <div className="archive-md-preview prose prose-sm dark:prose-invert max-w-none">
            {draftNotice.body.trim() ? (
              <Streamdown>{draftNotice.body}</Streamdown>
            ) : (
              <p className="text-muted-foreground">暂无内容，请切换到编辑模式撰写。</p>
            )}
          </div>
        ) : (
          <textarea
            ref={bodyRef}
            value={draftNotice.body}
            onChange={(e) => setDraftNotice((c) => ({ ...c, body: e.target.value }))}
            className="archive-md-textarea"
            placeholder="使用 Markdown 撰写公告正文，支持标题、加粗、列表、代码块、图片、链接等..."
          />
        )}
      </div>

      <textarea
        value={draftNotice.highlight}
        onChange={(e) => setDraftNotice((c) => ({ ...c, highlight: e.target.value }))}
        className="archive-input min-h-16 resize-none"
        placeholder="写一条同步说明，例如：前台公告区与视频推荐流已同步更新。"
      />
    </div>
  );

  /* ─── Notice Status Badge Color ─── */
  const noticeStatusClass = (status: string) => {
    if (status === "已发布") return "archive-badge-published";
    if (status === "已下架") return "archive-badge-unpublished";
    return "archive-badge-draft";
  };

  /* ─── Render Views ─── */
  const renderOverview = () => (
    <div className="space-y-6">
      {/* ── Dashboard Stats Cards ── */}
      <section className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {[
          {
            label: "用户总数",
            value: metrics.totalUsers.toLocaleString(),
            note: "平台累计注册用户",
            icon: Users,
            color: "text-sky-500",
          },
          {
            label: "今日新注册",
            value: `+${metrics.todayNewUsers}`,
            note: "今日 00:00 起新增",
            icon: UserPlus,
            color: "text-emerald-500",
          },
          {
            label: "内容总数",
            value: metrics.totalContent.toLocaleString(),
            note: "帖子、视频、资源、工具、Idea",
            icon: FileText,
            color: "text-amber-500",
          },
          {
            label: "待处理",
            value: metrics.pendingCount,
            note: "反馈 + 审核 + 未完结订单",
            icon: Lightbulb,
            color: "text-rose-400",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <article key={item.label} className="archive-metric-card archive-metric-card-enhanced">
              <div className="flex items-start justify-between">
                <p className="archive-metric-label">{item.label}</p>
                <Icon className={`h-5 w-5 ${item.color}`} />
              </div>
              <p className="archive-metric-value">{item.value}</p>
              <p className="thread-meta">{item.note}</p>
            </article>
          );
        })}
      </section>

      {/* ── User Growth Line Chart ── */}
      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">用户增长</p>
              <h3 className="section-title">近 30 天用户总量趋势</h3>
            </div>
            <TrendingUp className="h-5 w-5 text-sky-500" />
          </div>
          <div className="h-[22rem] pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={state.userGrowth} margin={{ top: 12, right: 12, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="userLineGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#d49862" />
                    <stop offset="100%" stopColor="#6598b9" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 6" stroke="rgba(120,120,120,0.18)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "currentColor", opacity: 0.62, fontSize: 12 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "currentColor", opacity: 0.5, fontSize: 11 }}
                  tickFormatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)}
                  width={48}
                />
                <RechartsTooltip content={<UserGrowthTooltip />} />
                <Line
                  type="monotone"
                  dataKey="total"
                  stroke="url(#userLineGrad)"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 5, strokeWidth: 2, fill: "#d49862" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">最新回写</p>
              <h3 className="section-title">前台已经看到的结果</h3>
            </div>
            <ShieldHalf className="h-5 w-5 text-emerald-500" />
          </div>
          <div className="space-y-3">
            {state.liveEvents.slice(0, 6).map((event) => (
              <article key={event.id} className="archive-timeline-item">
                <div className="archive-timeline-dot" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="thread-title">{event.title}</p>
                    <Badge variant="outline" className="archive-mini-badge">
                      {event.actor}
                    </Badge>
                  </div>
                  <p className="thread-preview">{event.detail}</p>
                </div>
                <span className="thread-meta whitespace-nowrap">{event.time}</span>
              </article>
            ))}
          </div>
        </article>
      </section>

      {/* ── Original Ops Metrics (kept for backward compat) ── */}
      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">业务趋势</p>
              <h3 className="section-title">最近 6 个周期的后台负载</h3>
            </div>
            <ActivitySquare className="h-5 w-5 text-sky-500" />
          </div>
          <div className="h-[22rem] pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={state.metrics} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="opsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#d49862" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#d49862" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 6" stroke="rgba(120,120,120,0.18)" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "currentColor", opacity: 0.62 }} />
                <RechartsTooltip />
                <Area type="monotone" dataKey="users" stroke="#d49862" strokeWidth={3} fill="url(#opsArea)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">运营指标</p>
              <h3 className="section-title">当前待处理事项分布</h3>
            </div>
            <ShieldHalf className="h-5 w-5 text-amber-500" />
          </div>
          <div className="archive-ops-stat-row">
            {[
              { label: "待处理反馈", value: metrics.pendingFeedbacks },
              { label: "待审核内容", value: metrics.pendingAudits },
              { label: "未完结订单", value: metrics.openOrders },
              { label: "已发布公告", value: metrics.publishedNotices },
              { label: "推荐中内容", value: metrics.activeRecommendations },
            ].map((row) => (
              <div key={row.label} className="archive-ops-stat-item">
                <span>{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>
        </article>
      </section>
    </div>
  );

  const renderNoticeCenter = () => (
    <div className="grid gap-6 xl:grid-cols-[1fr_1.08fr]">
      {/* ── Left: Notice List ── */}
      <section className="archive-panel overflow-hidden">
        <div className="archive-panel-head border-b border-black/8 px-5 pt-5 dark:border-white/8">
          <div>
            <p className="section-eyebrow">公告列表</p>
            <h3 className="section-title">全部公告与状态管理</h3>
          </div>
          <Button className="archive-primary-button gap-2" onClick={startCreate}>
            <FileClock className="h-4 w-4" />
            新建公告
          </Button>
        </div>
        <ScrollArea className="h-[42rem] px-3">
          <div className="space-y-2 py-3">
            {state.notices.map((notice) => (
              <article key={notice.id} className="archive-notice-card">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="thread-title">{notice.title}</p>
                    <p className="thread-preview">{notice.summary}</p>
                    <p className="thread-meta mt-1">
                      {notice.channel} · {notice.updatedAt}
                      {notice.scheduledAt ? ` · 定时 ${new Date(notice.scheduledAt).toLocaleString("zh-CN")}` : ""}
                    </p>
                  </div>
                  <Badge variant="outline" className={`archive-mini-badge ${noticeStatusClass(notice.status)}`}>
                    {notice.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="archive-secondary-button h-7 text-xs" onClick={() => startEdit(notice)}>
                    <Pencil className="mr-1 h-3 w-3" />编辑
                  </Button>
                  {notice.status === "草稿" && (
                    <>
                      <Button className="archive-primary-button h-7 text-xs" onClick={() => publishNotice(notice.id)}>
                        发布
                      </Button>
                      <div className="flex items-center gap-1">
                        <input
                          type="datetime-local"
                          className="archive-input h-7 text-xs w-auto"
                          value={scheduleTime}
                          onChange={(e) => setScheduleTime(e.target.value)}
                        />
                        <Button variant="outline" className="archive-secondary-button h-7 text-xs gap-1" onClick={() => handleSchedule(notice.id)}>
                          <Calendar className="h-3 w-3" />定时
                        </Button>
                      </div>
                    </>
                  )}
                  {notice.status === "已发布" && (
                    <Button variant="outline" className="archive-secondary-button h-7 text-xs" onClick={() => { unpublishNotice(notice.id); toast("公告已下架"); }}>
                      下架
                    </Button>
                  )}
                  <Button variant="outline" className="archive-secondary-button h-7 text-xs text-rose-500 hover:text-rose-600" onClick={() => { deleteNotice(notice.id); toast("公告已删除"); }}>
                    <Trash2 className="mr-1 h-3 w-3" />删除
                  </Button>
                </div>
              </article>
            ))}
            {!state.notices.length && (
              <div className="archive-empty-state">暂无公告，点击右上角新建。</div>
            )}
          </div>
        </ScrollArea>
      </section>

      {/* ── Right: Editor / Preview ── */}
      <section className="archive-panel p-6">
        {isCreating ? (
          <>
            <div className="archive-panel-head px-0 pt-0">
              <div>
                <p className="section-eyebrow">新建公告</p>
                <h3 className="section-title">使用 Markdown 撰写并发布</h3>
              </div>
              <FileClock className="h-5 w-5 text-sky-500" />
            </div>
            {renderMarkdownEditor()}
            <div className="flex flex-wrap gap-3 pt-4">
              <Button variant="outline" className="archive-secondary-button" onClick={() => handleCreateNotice("草稿")}>
                保存草稿
              </Button>
              <Button className="archive-primary-button" onClick={() => handleCreateNotice("已发布")}>
                创建并发布
              </Button>
              <Button variant="outline" className="archive-secondary-button" onClick={() => { setIsCreating(false); setPreviewMode(false); }}>
                取消
              </Button>
            </div>
          </>
        ) : editingNotice ? (
          <>
            <div className="archive-panel-head px-0 pt-0">
              <div>
                <p className="section-eyebrow">编辑公告</p>
                <h3 className="section-title">{editingNotice.title}</h3>
              </div>
              <Badge variant="outline" className={`archive-mini-badge ${noticeStatusClass(editingNotice.status)}`}>
                {editingNotice.status}
              </Badge>
            </div>
            {renderMarkdownEditor()}
            <div className="flex flex-wrap gap-3 pt-4">
              <Button className="archive-primary-button" onClick={handleSaveEdit}>
                保存修改
              </Button>
              <Button variant="outline" className="archive-secondary-button" onClick={() => { setEditingNotice(null); setPreviewMode(false); }}>
                取消
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="archive-panel-head px-0 pt-0">
              <div>
                <p className="section-eyebrow">公告预览</p>
                <h3 className="section-title">选择一条公告查看详情</h3>
              </div>
              <BellRing className="h-5 w-5 text-amber-500" />
            </div>
            {latestNotice ? (
              <div className="space-y-4">
                <div className="archive-notice-strip mt-2">
                  <div>
                    <p className="archive-notice-title">{latestNotice.title}</p>
                    <p className="archive-notice-summary">{latestNotice.summary}</p>
                  </div>
                  <Badge variant="outline" className={`archive-status-badge ${noticeStatusClass(latestNotice.status)}`}>
                    {latestNotice.status}
                  </Badge>
                </div>
                {latestNotice.body ? (
                  <div className="archive-md-preview prose prose-sm dark:prose-invert max-w-none">
                    <Streamdown>{latestNotice.body}</Streamdown>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">该公告暂无 Markdown 正文内容。</p>
                )}
                <div className="space-y-2">
                  <div className="archive-kv-row">
                    <span>同步说明</span>
                    <strong>{latestNotice.highlight}</strong>
                  </div>
                  <div className="archive-kv-row">
                    <span>发布时间</span>
                    <strong>{latestNotice.publishedAt ?? "未发布"}</strong>
                  </div>
                </div>
              </div>
            ) : (
              <div className="archive-empty-state">暂无公告，点击新建开始。</div>
            )}
          </>
        )}
      </section>
    </div>
  );

  const renderFeedbackDesk = () => (
    <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
      <section className="archive-panel overflow-hidden">
        <div className="archive-panel-head border-b border-black/8 px-5 pt-5 dark:border-white/8">
          <div>
            <p className="section-eyebrow">待处理反馈</p>
            <h3 className="section-title">来自前台 rebuild live</h3>
          </div>
          <MessageCircleMore className="h-5 w-5 text-amber-500" />
        </div>
        <ScrollArea className="h-[37rem] px-3">
          <div className="space-y-2 py-3">
            {state.feedbacks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedFeedbackId(item.id)}
                className={`archive-thread-card ${selectedFeedback?.id === item.id ? "archive-thread-card-active" : ""}`}
              >
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <p className="thread-title">{item.user}</p>
                    <p className="thread-meta">{item.category} · {item.createdAt}</p>
                  </div>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">{item.content}</p>
              </button>
            ))}
          </div>
        </ScrollArea>
      </section>

      <section className="archive-panel p-6">
        <div className="archive-panel-head px-0 pt-0">
          <div>
            <p className="section-eyebrow">反馈处理</p>
            <h3 className="section-title">回复后立即进入前台站内信</h3>
          </div>
          <ClipboardCheck className="h-5 w-5 text-emerald-500" />
        </div>
        {selectedFeedback ? (
          <div className="space-y-4">
            <article className="archive-content-card">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <p className="thread-title">{selectedFeedback.user}</p>
                <Badge variant="outline" className="archive-mini-badge">{selectedFeedback.status}</Badge>
              </div>
              <p className="thread-preview">{selectedFeedback.content}</p>
              <p className="thread-meta">反馈分类：{selectedFeedback.category}</p>
            </article>
            <div className="flex flex-wrap gap-3">
              {(["待处理", "处理中", "已回复"] as const).map((status) => (
                <Button
                  key={status}
                  variant="outline"
                  className="archive-secondary-button"
                  onClick={() => {
                    updateFeedbackStatus(selectedFeedback.id, status);
                    toast(`反馈状态已切换为 ${status}`);
                  }}
                >
                  标记为{status}
                </Button>
              ))}
            </div>
            <textarea
              value={replyDraft}
              onChange={(event) => setReplyDraft(event.target.value)}
              className="archive-input min-h-48 resize-none"
            />
            <Button
              className="archive-primary-button"
              onClick={() => {
                replyFeedback(selectedFeedback.id, replyDraft);
                toast("已通过站内信回写给前台用户");
              }}
            >
              回复并同步到前台站内信
            </Button>
          </div>
        ) : (
          <div className="archive-empty-state">当前还没有待处理反馈。</div>
        )}
      </section>
    </div>
  );

  const renderContentDesk = () => (
    <div className="space-y-6">
      <section className="grid gap-6 xl:grid-cols-2">
        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">推荐帖子</p>
              <h3 className="section-title">控制前台帖子推荐位</h3>
            </div>
            <Boxes className="h-5 w-5 text-sky-500" />
          </div>
          <div className="space-y-3">
            {state.recommendations.posts.map((item) => (
              <article key={item.id} className="archive-content-card">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="thread-title">{item.title}</p>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">{item.reason}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    defaultValue={item.stage}
                    className="archive-input flex-1"
                    onBlur={(event) => setRecommendationStage("posts", item.id, event.target.value)}
                  />
                  <Button variant="outline" className="archive-secondary-button" onClick={() => toggleRecommendationStatus("posts", item.id)}>
                    切换状态
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </article>

        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">推荐视频</p>
              <h3 className="section-title">控制前台视频推荐位</h3>
            </div>
            <Boxes className="h-5 w-5 text-amber-500" />
          </div>
          <div className="space-y-3">
            {state.recommendations.videos.map((item) => (
              <article key={item.id} className="archive-content-card">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="thread-title">{item.title}</p>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">{item.reason}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    defaultValue={item.stage}
                    className="archive-input flex-1"
                    onBlur={(event) => setRecommendationStage("videos", item.id, event.target.value)}
                  />
                  <Button variant="outline" className="archive-secondary-button" onClick={() => toggleRecommendationStatus("videos", item.id)}>
                    切换状态
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </article>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1fr_0.92fr]">
        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">流量调度</p>
              <h3 className="section-title">限时加推与推荐池控制</h3>
            </div>
            <BookCheck className="h-5 w-5 text-emerald-500" />
          </div>
          <div className="space-y-3">
            {state.distribution.map((item) => (
              <article key={item.id} className="archive-content-card">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="thread-title">{item.type} · {item.title}</p>
                    <p className="thread-meta">权重 {item.weight} · 有效至 {item.until}</p>
                  </div>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">当前增幅：{item.uplift}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <Button className="archive-primary-button" onClick={() => boostDistribution(item.id, 24, 12)}>加推 24h</Button>
                  <Button variant="outline" className="archive-secondary-button" onClick={() => boostDistribution(item.id, 72, 20)}>加推 72h</Button>
                </div>
              </article>
            ))}
          </div>
        </article>

        <article className="archive-panel p-6">
          <div className="archive-panel-head px-0 pt-0">
            <div>
              <p className="section-eyebrow">审核队列</p>
              <h3 className="section-title">结果将通过站内信同步给作者</h3>
            </div>
            <BookCheck className="h-5 w-5 text-sky-500" />
          </div>
          <div className="space-y-3">
            {state.audits.map((item) => (
              <article key={item.id} className="archive-content-card">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="thread-title">{item.type} · {item.title}</p>
                    <p className="thread-meta">作者：{item.author}</p>
                  </div>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">{item.preview}</p>
                <p className="thread-meta">审核意见：{item.reason}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  <Button className="archive-primary-button" onClick={() => resolveAudit(item.id, "已通过")}>通过并回写</Button>
                  <Button variant="outline" className="archive-secondary-button" onClick={() => resolveAudit(item.id, "待补充")}>打回补充</Button>
                </div>
              </article>
            ))}
          </div>
        </article>
      </section>
    </div>
  );

  const renderOrdersDesk = () => (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
      <section className="archive-panel overflow-hidden">
        <div className="archive-panel-head border-b border-black/8 px-5 pt-5 dark:border-white/8">
          <div>
            <p className="section-eyebrow">订单列表</p>
            <h3 className="section-title">处理后将回写前台订单通知</h3>
          </div>
          <BriefcaseBusiness className="h-5 w-5 text-amber-500" />
        </div>
        <ScrollArea className="h-[37rem] px-3">
          <div className="space-y-2 py-3">
            {state.orders.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedOrderId(item.id)}
                className={`archive-thread-card ${selectedOrder?.id === item.id ? "archive-thread-card-active" : ""}`}
              >
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <p className="thread-title">{item.title}</p>
                    <p className="thread-meta">{item.id} · {item.amount}</p>
                  </div>
                  <Badge variant="outline" className="archive-mini-badge">{item.status}</Badge>
                </div>
                <p className="thread-preview">{item.detail}</p>
              </button>
            ))}
          </div>
        </ScrollArea>
      </section>

      <section className="archive-panel p-6">
        <div className="archive-panel-head px-0 pt-0">
          <div>
            <p className="section-eyebrow">订单操作</p>
            <h3 className="section-title">后台修改，前台立即看到结果</h3>
          </div>
          <BriefcaseBusiness className="h-5 w-5 text-emerald-500" />
        </div>
        {selectedOrder ? (
          <div className="space-y-4">
            <article className="archive-content-card">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <p className="thread-title">{selectedOrder.title}</p>
                <Badge variant="outline" className="archive-status-badge">{selectedOrder.status}</Badge>
              </div>
              <p className="thread-preview">{selectedOrder.detail}</p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="archive-kv-row"><span>买家</span><strong>{selectedOrder.buyer}</strong></div>
                <div className="archive-kv-row"><span>卖家</span><strong>{selectedOrder.seller}</strong></div>
                <div className="archive-kv-row"><span>订单编号</span><strong>{selectedOrder.id}</strong></div>
                <div className="archive-kv-row"><span>金额</span><strong>{selectedOrder.amount}</strong></div>
              </div>
            </article>
            <div className="flex flex-wrap gap-3">
              {(["待收货", "待补充信息", "已延长收货", "已完成", "退款中"] as const).map((status) => (
                <Button
                  key={status}
                  variant={status === "已完成" ? "default" : "outline"}
                  className={status === "已完成" ? "archive-primary-button" : "archive-secondary-button"}
                  onClick={() => {
                    updateOrderStatus(selectedOrder.id, status);
                    toast(`订单状态已更新为 ${status}`);
                  }}
                >
                  {status}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="archive-empty-state">请选择一条订单记录。</div>
        )}
      </section>
    </div>
  );

  /* ── 举报管理登录处理 ── */
  const handleReportLogin = async () => {
    if (!reportUsername.trim() || !reportPassword.trim()) {
      toast("请输入后端管理员账号与密码");
      return;
    }
    setReportLoginLoading(true);
    try {
      const session = await loginForReports({
        apiBase: reportApiBase.trim() || undefined,
        username: reportUsername.trim(),
        password: reportPassword,
      });
      setReportSession(session);
      toast.success("已连接后端举报管理接口");
    } catch (e: any) {
      toast.error(e?.message || "登录失败，请检查账号密码或 API 地址");
    } finally {
      setReportLoginLoading(false);
    }
  };

  const renderReportsDesk = () => {
    if (!reportSession) {
      return (
        <div className="space-y-6">
          <section className="archive-panel p-6">
            <div className="archive-panel-head px-0 pt-0">
              <div>
                <p className="section-eyebrow">连接后端</p>
                <h3 className="section-title">登录后端管理接口以查看举报</h3>
              </div>
              <ShieldHalf className="h-5 w-5 text-red-500" />
            </div>
            <p style={{ fontSize: 13, color: "#6b7280", marginBottom: 16, lineHeight: 1.7 }}>
              举报管理需要连接社区后端的真实 API。请输入后端管理员账号密码进行认证。
              如果后端与当前页面不在同一域，请填写 API 基址址（如 https://api.kapibala.com/api）。
            </p>
            <div className="space-y-3" style={{ maxWidth: 400 }}>
              <input
                value={reportApiBase}
                onChange={(e) => setReportApiBase(e.target.value)}
                className="archive-input"
                placeholder="API 基址址（留空则使用同域 /api）"
              />
              <input
                value={reportUsername}
                onChange={(e) => setReportUsername(e.target.value)}
                className="archive-input"
                placeholder="管理员账号"
              />
              <input
                value={reportPassword}
                onChange={(e) => setReportPassword(e.target.value)}
                className="archive-input"
                type="password"
                placeholder="管理员密码"
              />
              <Button
                className="archive-primary-button w-full justify-center"
                onClick={handleReportLogin}
                disabled={reportLoginLoading}
              >
                {reportLoginLoading ? "连接中…" : "连接后端并加载举报"}
              </Button>
            </div>
          </section>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <p className="section-eyebrow">举报管理</p>
            <h3 className="section-title">已连接后端举报管理接口</h3>
          </div>
          <Button
            variant="outline"
            className="archive-secondary-button"
            onClick={() => { setReportSession(null); toast("已断开后端连接"); }}
          >
            断开连接
          </Button>
        </div>
        <ReportPanel session={reportSession} />
      </div>
    );
  };

  if (!authenticated) {
    return (
      <div className="archive-page min-h-screen">
        <div className="archive-shell">
          <header className="archive-topbar">
            <div>
              <p className="section-eyebrow">Kapibala Control Center</p>
              <h1 className="archive-brand-title">后台安全登录</h1>
            </div>
            <div className="flex items-center gap-3">
              <ThemeToggle />
              <Link href="/">
                <Button variant="outline" className="archive-secondary-button gap-2">
                  <ArrowLeft className="h-4 w-4" />
                  返回前台
                </Button>
              </Link>
            </div>
          </header>
          <section className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <article className="archive-hero-card overflow-hidden">
              <img src={heroImage} alt="后台登录视觉素材" className="archive-hero-image" />
              <div className="archive-hero-overlay" />
              <div className="archive-hero-content">
                <div className="max-w-2xl space-y-5">
                  <Badge variant="outline" className="archive-hero-badge">
                    三因子演示登录
                  </Badge>
                  <h2 className="archive-display-title">
                    这里不是单纯演示稿，而是真正连接前台共享业务层的后台工作台入口。
                  </h2>
                  <div className="space-y-3 text-sm leading-7 text-white/80">
                    <p>登录后可直接发布公告、回复前台反馈、调整推荐位、审核内容并更新订单状态。</p>
                    <p>演示规则：账号和密码任意非空，U 盾验证码固定为 246810。</p>
                  </div>
                </div>
              </div>
            </article>
            <section className="archive-panel p-6">
              <div className="archive-panel-head px-0 pt-0">
                <div>
                  <p className="section-eyebrow">Secure Access</p>
                  <h3 className="section-title">管理员登录</h3>
                </div>
                <MoonStar className="h-5 w-5 text-amber-500" />
              </div>
              <div className="space-y-3">
                <input value={loginUser} onChange={(event) => setLoginUser(event.target.value)} className="archive-input" placeholder="管理员账号" />
                <input value={loginPwd} onChange={(event) => setLoginPwd(event.target.value)} className="archive-input" type="password" placeholder="登录密码" />
                <input value={loginOtp} onChange={(event) => setLoginOtp(event.target.value)} className="archive-input" inputMode="numeric" maxLength={6} placeholder="U 盾验证码" />
                <label className="flex items-center gap-3 text-sm text-muted-foreground">
                  <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                  记住当前设备 30 天
                </label>
                <Button className="archive-primary-button w-full justify-center" onClick={handleLogin}>安全登录后台</Button>
              </div>
            </section>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="archive-page min-h-screen">
      <div className="archive-shell archive-shell-admin">
        <header className="archive-topbar">
          <div className="space-y-1">
            <p className="section-eyebrow">Kapibala Control Center</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="archive-brand-title">档案指挥舱</h1>
              <Badge variant="outline" className="archive-status-badge">真实回写模式</Badge>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ThemeToggle />
            <Link href="/">
              <Button variant="outline" className="archive-secondary-button gap-2">
                <ArrowLeft className="h-4 w-4" />
                查看前台联动结果
              </Button>
            </Link>
            <Button variant="outline" className="archive-secondary-button" onClick={() => { resetAll(); toast("共享业务层已恢复到初始种子数据"); }}>
              重置演示数据
            </Button>
            <Button className="archive-primary-button" onClick={handleLogout}>退出</Button>
          </div>
        </header>

        <div className="archive-admin-grid">
          <aside className="archive-sidebar">
            {/* ── Admin Profile Card (clickable to edit) ── */}
            <button
              type="button"
              className="archive-sidebar-card archive-sidebar-card-clickable w-full text-left"
              onClick={() => {
                setProfileDraft({ name: state.adminProfile.name, avatar: state.adminProfile.avatar });
                setShowProfileEditor(!showProfileEditor);
              }}
            >
              <div className="flex items-center gap-3">
                <Avatar className="size-10">
                  <AvatarImage src={state.adminProfile.avatar} alt={state.adminProfile.name} />
                  <AvatarFallback>{state.adminProfile.name.slice(0, 2)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="section-title truncate">{state.adminProfile.name}</h2>
                    <Badge className="archive-official-badge">官方</Badge>
                  </div>
                  <p className="thread-meta">点击编辑头像与昵称</p>
                </div>
              </div>
            </button>

            {/* ── Profile Editor Popover ── */}
            {showProfileEditor && (
              <div className="archive-panel p-4 space-y-3">
                <p className="section-eyebrow">管理员资料</p>
                <input
                  value={profileDraft.name}
                  onChange={(e) => setProfileDraft((c) => ({ ...c, name: e.target.value }))}
                  className="archive-input"
                  placeholder="管理员昵称"
                />
                <input
                  value={profileDraft.avatar}
                  onChange={(e) => setProfileDraft((c) => ({ ...c, avatar: e.target.value }))}
                  className="archive-input"
                  placeholder="头像 URL"
                />
                <div className="flex items-center gap-3">
                  <Avatar className="size-12">
                    <AvatarImage src={profileDraft.avatar} alt="预览" />
                    <AvatarFallback>{profileDraft.name.slice(0, 2)}</AvatarFallback>
                  </Avatar>
                  <p className="text-xs text-muted-foreground">头像预览</p>
                </div>
                <div className="flex gap-2">
                  <Button className="archive-primary-button flex-1" onClick={handleSaveProfile}>保存</Button>
                  <Button variant="outline" className="archive-secondary-button" onClick={() => setShowProfileEditor(false)}>取消</Button>
                </div>
              </div>
            )}

            <nav className="space-y-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveView(item.key)}
                    className={`archive-nav-item ${active ? "archive-nav-item-active" : ""}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                    <div>
                      <p>{item.label}</p>
                      <span>{item.desc}</span>
                    </div>
                  </button>
                );
              })}
            </nav>
          </aside>

          <main ref={mainRef} className="archive-main-scrollable space-y-6">
            {/* ── Collapsible Hero Section ── */}
            <section className={`archive-hero-collapsible ${collapsed ? "archive-hero-collapsed" : ""}`}>
              <div className="archive-hero-expanded">
                <div className="grid lg:grid-cols-[1.15fr_0.85fr]">
                  <div className="p-6 lg:p-7">
                    <p className="section-eyebrow">后台工作台</p>
                    <h2 className="archive-display-subtitle">把原型中的公告、反馈、推荐、审核和订单管理，变成一套真正可联动的控制界面。</h2>
                    <p className="archive-lead mt-4 max-w-3xl text-foreground/76">
                      当前后台已接入统一共享业务层。你在这里执行的发布、回复、加推、审核与状态变更，会立即影响前台 rebuild live 页面，并通过消息中心、公告区、推荐位和订单区表现出来。
                    </p>
                  </div>
                  <div className="relative min-h-[18rem] overflow-hidden border-l border-black/8 dark:border-white/8">
                    <img src={heroImage} alt="后台工作台视觉素材" className="h-full w-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[rgba(16,14,11,0.84)] via-[rgba(16,14,11,0.45)] to-transparent dark:from-[rgba(4,8,12,0.86)]" />
                    <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                      <p className="section-eyebrow text-white/70">当前联动主公告</p>
                      <h3 className="text-2xl font-semibold" style={{ fontFamily: '"Noto Serif SC", serif' }}>{latestNotice.title}</h3>
                      <p className="mt-2 text-sm leading-7 text-white/80">{latestNotice.highlight}</p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="archive-hero-compact">
                <div className="archive-hero-compact-inner">
                  <p className="section-eyebrow">后台工作台</p>
                  <span className="archive-hero-compact-divider" />
                  <p className="archive-hero-compact-notice">{latestNotice.title}</p>
                  <Badge variant="outline" className="archive-mini-badge">{latestNotice.status}</Badge>
                </div>
              </div>
            </section>

            {activeView === "overview" ? renderOverview() : null}
            {activeView === "notice" ? renderNoticeCenter() : null}
            {activeView === "feedback" ? renderFeedbackDesk() : null}
            {activeView === "content" ? renderContentDesk() : null}
            {activeView === "orders" ? renderOrdersDesk() : null}
            {activeView === "reports" ? renderReportsDesk() : null}
          </main>
        </div>
      </div>
    </div>
  );
}
