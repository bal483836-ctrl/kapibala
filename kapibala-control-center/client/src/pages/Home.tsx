/*
 * Neo-Archive Ops 页面风格提醒：
 * 前台 rebuild live 不是普通首页，而是用于验证后台回写结果的“业务联动前台”。
 * 重点展示公告、推荐、消息、订单与反馈如何被后台真实影响。
 */

import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MessageCenter } from "@/components/ops/MessageCenter";
import { ThemeToggle } from "@/components/ops/ThemeToggle";
import { getLatestPublishedNotice, useKapibalaData } from "@/contexts/KapibalaDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
  ArrowRight,
  BellRing,
  Boxes,
  ClipboardPenLine,
  MessageSquareText,
  PackageSearch,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

const heroLight =
  "https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/jNJ3VJHzL6XvXn4dVQvrJD/kapibala-admin-hero-archive-console-CRH7CQtzakeBS5AHge2cuz.webp";
const auditLight =
  "https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/jNJ3VJHzL6XvXn4dVQvrJD/kapibala-admin-audit-panel-detail-3wDvEbyZndz3LoZGXtUBD9.webp";
const heroDark =
  "https://d2xsxph8kpxj0f.cloudfront.net/310519663577959334/jNJ3VJHzL6XvXn4dVQvrJD/kapibala-admin-night-shift-console-WK5myetr5gLfKBtmBzU9pJ.webp";

export default function Home() {
  const { state, metrics, submitFeedback } = useKapibalaData();
  const { theme } = useTheme();
  const [user, setUser] = useState("rebuild_user");
  const [category, setCategory] = useState("推荐系统");
  const [content, setContent] = useState("");

  const latestNotice = useMemo(() => getLatestPublishedNotice(state.notices), [state.notices]);
  const heroImage = theme === "dark" ? heroDark : heroLight;

  const handleSubmit = () => {
    if (!user.trim() || !content.trim()) {
      toast("请先填写反馈账号与反馈内容");
      return;
    }

    submitFeedback({ user: user.trim(), category, content: content.trim() });
    setContent("");
    toast("反馈已进入共享业务层，后台处理台会立即出现这条记录");
  };

  return (
    <div className="archive-page min-h-screen">
      <div className="archive-shell">
        <header className="archive-topbar">
          <div className="space-y-1">
            <p className="section-eyebrow">Kapibala Rebuild Live</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="archive-brand-title">前台联动验证台</h1>
              <Badge variant="outline" className="archive-status-badge">
                与后台共享同一业务层
              </Badge>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ThemeToggle />
            <Link href="/admin">
              <Button className="archive-primary-button gap-2">
                进入后台控制中心
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </header>

        <section className="archive-hero-grid">
          <article className="archive-hero-card overflow-hidden">
            <img src={heroImage} alt="Kapibala 联动背景" className="archive-hero-image" />
            <div className="archive-hero-overlay" />
            <div className="archive-hero-content">
              <div className="max-w-2xl space-y-5">
                <Badge variant="outline" className="archive-hero-badge">
                  重建页实时承接后台动作
                </Badge>
                <h2 className="archive-display-title">
                  所有公告、反馈回执、推荐位和订单状态，都会从后台工作台真实回写到这里。
                </h2>
                <p className="archive-lead">
                  当前页不再是静态原型，而是一个可验证联动结果的前台工作面。只要后台发布公告、回复反馈、调度推荐位或更新订单状态，这里就会立即更新，并保留刷新后的持久结果。
                </p>
                <div className="flex flex-wrap gap-3">
                  <div className="archive-chip">已发布公告 {metrics.publishedNotices}</div>
                  <div className="archive-chip">待处理反馈 {metrics.pendingFeedbacks}</div>
                  <div className="archive-chip">推荐内容 {metrics.activeRecommendations}</div>
                  <div className="archive-chip">未完结订单 {metrics.openOrders}</div>
                </div>
              </div>
            </div>
          </article>

          <aside className="archive-panel p-6">
            <div className="archive-panel-head px-0 pt-0">
              <div>
                <p className="section-eyebrow">平台公告</p>
                <h3 className="section-title">最新已发布内容</h3>
              </div>
              <BellRing className="h-5 w-5 text-amber-500" />
            </div>
            <div className="archive-notice-strip">
              <div>
                <p className="archive-notice-title">{latestNotice.title}</p>
                <p className="archive-notice-summary">{latestNotice.summary}</p>
              </div>
              <Badge variant="outline" className="archive-status-badge">
                {latestNotice.channel}
              </Badge>
            </div>
            <div className="mt-5 space-y-4">
              <div className="archive-kv-row">
                <span>同步说明</span>
                <strong>{latestNotice.highlight}</strong>
              </div>
              <div className="archive-kv-row">
                <span>发布时间</span>
                <strong>{latestNotice.publishedAt ?? latestNotice.updatedAt}</strong>
              </div>
              <div className="archive-kv-row">
                <span>联动结果</span>
                <strong>公告条、消息通知、推荐说明统一更新</strong>
              </div>
            </div>
          </aside>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-6">
            <MessageCenter />

            <section className="archive-panel p-6">
              <div className="archive-panel-head px-0 pt-0">
                <div>
                  <p className="section-eyebrow">运营动态</p>
                  <h3 className="section-title">后台动作回写时间线</h3>
                </div>
                <MessageSquareText className="h-5 w-5 text-sky-500" />
              </div>
              <div className="space-y-4">
                {state.liveEvents.slice(0, 6).map((item) => (
                  <article key={item.id} className="archive-timeline-item">
                    <div className="archive-timeline-dot" />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-3">
                        <p className="thread-title">{item.title}</p>
                        <Badge variant="outline" className="archive-mini-badge">
                          {item.actor}
                        </Badge>
                      </div>
                      <p className="thread-preview">{item.detail}</p>
                    </div>
                    <span className="thread-meta whitespace-nowrap">{item.time}</span>
                  </article>
                ))}
              </div>
            </section>
          </div>

          <div className="space-y-6">
            <section className="archive-panel overflow-hidden p-0">
              <div className="grid md:grid-cols-[1fr_0.9fr]">
                <div className="p-6">
                  <div className="archive-panel-head px-0 pt-0">
                    <div>
                      <p className="section-eyebrow">反馈回路</p>
                      <h3 className="section-title">提交一条真实反馈</h3>
                    </div>
                    <ClipboardPenLine className="h-5 w-5 text-amber-500" />
                  </div>
                  <p className="mb-5 text-sm leading-7 text-muted-foreground">
                    这里提交的反馈会立即进入后台反馈桌，并在后台回复后自动回写到你的站内信线程里。
                  </p>
                  <div className="space-y-3">
                    <input
                      value={user}
                      onChange={(event) => setUser(event.target.value)}
                      className="archive-input"
                      placeholder="你的账号"
                    />
                    <select
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                      className="archive-input"
                    >
                      <option>推荐系统</option>
                      <option>消息通知</option>
                      <option>学习路径</option>
                      <option>订单体验</option>
                    </select>
                    <textarea
                      value={content}
                      onChange={(event) => setContent(event.target.value)}
                      className="archive-input min-h-28 resize-none"
                      placeholder="描述你看到的问题或希望优化的体验。"
                    />
                    <Button onClick={handleSubmit} className="archive-primary-button w-full justify-center">
                      提交到后台处理台
                    </Button>
                  </div>
                </div>
                <div className="relative min-h-80 overflow-hidden border-l border-black/8 dark:border-white/8">
                  <img src={auditLight} alt="审阅面板视觉素材" className="h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[rgba(20,18,15,0.82)] via-[rgba(20,18,15,0.45)] to-transparent dark:from-[rgba(5,8,12,0.84)]" />
                  <div className="absolute inset-x-0 bottom-0 space-y-3 p-6 text-white">
                    <Badge variant="outline" className="border-white/30 bg-white/10 text-white">
                      后台回写说明
                    </Badge>
                    <p className="text-xl font-semibold leading-8" style={{ fontFamily: '"Noto Serif SC", serif' }}>
                      后台回复、审核回执与订单通知，都会沿着同一消息链路回到前台。
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="archive-panel p-6">
              <div className="archive-panel-head px-0 pt-0">
                <div>
                  <p className="section-eyebrow">推荐池</p>
                  <h3 className="section-title">后台当前推给前台的内容</h3>
                </div>
                <Boxes className="h-5 w-5 text-sky-500" />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <p className="archive-subtitle">帖子推荐</p>
                  {state.recommendations.posts.map((item) => (
                    <article key={item.id} className="archive-content-card">
                      <div className="flex items-center justify-between gap-3">
                        <p className="thread-title">{item.title}</p>
                        <Badge variant="outline" className="archive-mini-badge">
                          {item.status}
                        </Badge>
                      </div>
                      <p className="thread-preview">{item.reason}</p>
                      <p className="thread-meta">当前挂载：{item.stage}</p>
                    </article>
                  ))}
                </div>
                <div className="space-y-3">
                  <p className="archive-subtitle">视频推荐</p>
                  {state.recommendations.videos.map((item) => (
                    <article key={item.id} className="archive-content-card">
                      <div className="flex items-center justify-between gap-3">
                        <p className="thread-title">{item.title}</p>
                        <Badge variant="outline" className="archive-mini-badge">
                          {item.status}
                        </Badge>
                      </div>
                      <p className="thread-preview">{item.reason}</p>
                      <p className="thread-meta">当前挂载：{item.stage}</p>
                    </article>
                  ))}
                </div>
              </div>
            </section>

            <section className="archive-panel p-6">
              <div className="archive-panel-head px-0 pt-0">
                <div>
                  <p className="section-eyebrow">订单联动</p>
                  <h3 className="section-title">后台更新后前台即时可见</h3>
                </div>
                <PackageSearch className="h-5 w-5 text-emerald-500" />
              </div>
              <div className="space-y-3">
                {state.orders.map((item) => (
                  <article key={item.id} className="archive-order-card">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="thread-title">{item.title}</p>
                        <p className="thread-meta">
                          {item.buyer} → {item.seller} · {item.amount}
                        </p>
                      </div>
                      <Badge variant="outline" className="archive-status-badge">
                        {item.status}
                      </Badge>
                    </div>
                    <p className="thread-preview">{item.detail}</p>
                  </article>
                ))}
              </div>
            </section>
          </div>
        </section>

        <section className="archive-footer-note">
          <ShieldCheck className="h-4 w-4" />
          <span>
            当前页面与后台控制中心共享同一套持久化业务层；刷新页面或多标签打开后，已发布公告、反馈回复与订单状态仍会保留。
          </span>
        </section>
      </div>
    </div>
  );
}
