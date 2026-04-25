/*
 * Neo-Archive Ops 组件风格提醒：
 * 消息中心应呈现为"归档抽屉 + 对话卷宗"的组合，而不是普通聊天面板。
 * 公告通知需要展示管理员头像、"官方"标签，并在详情面板渲染 Markdown 正文。
 */

import { useMemo, useState } from "react";
import { Streamdown } from "streamdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { getUnreadCountByTab, useKapibalaData } from "@/contexts/KapibalaDataContext";
import { BellDot, CircleDot, MessageSquareText, ReceiptText, SendHorizonal } from "lucide-react";
import { toast } from "sonner";

const tabs = [
  { key: "notice", label: "通知", icon: BellDot },
  { key: "dm", label: "私信", icon: MessageSquareText },
  { key: "order", label: "订单", icon: ReceiptText },
] as const;

type TabKey = (typeof tabs)[number]["key"];

export function MessageCenter() {
  const { state, markThreadRead, sendThreadMessage } = useKapibalaData();
  const [activeTab, setActiveTab] = useState<TabKey>("notice");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const threads = useMemo(
    () => state.threads.filter((thread) => thread.tab === activeTab),
    [activeTab, state.threads],
  );

  const activeThread =
    threads.find((thread) => thread.id === activeThreadId) ?? threads[0] ?? null;

  const handleSelect = (threadId: string) => {
    setActiveThreadId(threadId);
    markThreadRead(threadId);
  };

  const handleSend = () => {
    if (!activeThread) {
      toast("请先选择一条消息线程");
      return;
    }

    if (activeThread.tab !== "dm") {
      toast("当前分类仅支持查看，不支持直接回复");
      return;
    }

    if (!draft.trim()) {
      toast("请输入你要继续补充的内容");
      return;
    }

    sendThreadMessage(activeThread.id, draft.trim());
    setDraft("");
    toast("消息已发送，后台动态已同步");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <section className="archive-panel overflow-hidden">
        <div className="archive-panel-head">
          <div>
            <p className="section-eyebrow">消息抽屉</p>
            <h3 className="section-title">站内联动中心</h3>
          </div>
          <Badge variant="outline" className="archive-status-badge">
            {threads.length} 条
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2 px-5 pb-4">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const unread = getUnreadCountByTab(state.threads, tab.key);
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setActiveThreadId(null);
                }}
                className={`archive-tab ${active ? "archive-tab-active" : ""}`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
                {unread > 0 ? <span className="archive-tab-count">{unread}</span> : null}
              </button>
            );
          })}
        </div>
        <ScrollArea className="h-[28rem] border-t border-black/8 px-3 dark:border-white/8">
          <div className="space-y-2 py-3">
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => handleSelect(thread.id)}
                className={`archive-thread-card ${activeThread?.id === thread.id ? "archive-thread-card-active" : ""}`}
              >
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {/* ── Avatar + Official Badge ── */}
                    {thread.avatar ? (
                      <Avatar className="size-8 shrink-0 mt-0.5">
                        <AvatarImage src={thread.avatar} alt={thread.name} />
                        <AvatarFallback>{thread.name.slice(0, 1)}</AvatarFallback>
                      </Avatar>
                    ) : null}
                    <div className="min-w-0">
                      <div className="thread-name-row">
                        <span className="thread-name">{thread.name}</span>
                        {thread.official ? (
                          <Badge className="archive-official-badge">官方</Badge>
                        ) : null}
                        {thread.unread ? <CircleDot className="h-3.5 w-3.5 text-amber-500" /> : null}
                      </div>
                      <p className="thread-meta">{thread.meta}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className="archive-mini-badge">
                    {thread.tag}
                  </Badge>
                </div>
                <p className="thread-title">{thread.title}</p>
                <p className="thread-preview">{thread.preview}</p>
              </button>
            ))}
            {!threads.length ? (
              <div className="archive-empty-state">当前分类暂无线程，等待后台动作或前台互动触发。</div>
            ) : null}
          </div>
        </ScrollArea>
      </section>

      <section className="archive-panel flex min-h-[32rem] flex-col overflow-hidden">
        <div className="archive-panel-head border-b border-black/8 dark:border-white/8">
          <div className="flex items-center gap-3">
            {activeThread?.avatar ? (
              <Avatar className="size-8">
                <AvatarImage src={activeThread.avatar} alt={activeThread.name} />
                <AvatarFallback>{activeThread.name.slice(0, 1)}</AvatarFallback>
              </Avatar>
            ) : null}
            <div>
              <div className="flex items-center gap-2">
                <p className="section-eyebrow">卷宗详情</p>
                {activeThread?.official ? (
                  <Badge className="archive-official-badge">官方</Badge>
                ) : null}
              </div>
              <h3 className="section-title">{activeThread?.title ?? "选择一条消息"}</h3>
            </div>
          </div>
          {activeThread?.status ? (
            <Badge variant="outline" className="archive-status-badge">
              {activeThread.status}
            </Badge>
          ) : null}
        </div>

        <ScrollArea className="h-[23rem] px-5 py-5">
          <div className="space-y-3">
            {activeThread ? (
              activeThread.messages.map((message, index) => (
                <div
                  key={`${activeThread.id}-${index}`}
                  className={`archive-message-bubble ${message.role === "self" ? "archive-message-self" : ""}`}
                >
                  <p>{message.text}</p>
                  {/* ── Markdown Body Rendering ── */}
                  {message.bodyMarkdown ? (
                    <div className="archive-message-markdown prose prose-sm dark:prose-invert max-w-none mt-3">
                      <Streamdown>{message.bodyMarkdown}</Streamdown>
                    </div>
                  ) : null}
                  <span>{message.time}</span>
                </div>
              ))
            ) : (
              <div className="archive-empty-state">左侧选择线程后，这里会显示完整对话与同步结果。</div>
            )}
          </div>
        </ScrollArea>

        <div className="border-t border-black/8 px-5 py-4 dark:border-white/8">
          <p className="mb-3 text-xs uppercase tracking-[0.22em] text-muted-foreground">继续沟通</p>
          <div className="flex flex-col gap-3">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                activeThread?.tab === "dm"
                  ? "继续补充你的问题或上下文，后台事件流会实时捕捉这条消息。"
                  : "当前分类只读，如需回复请切到私信。"
              }
              className="min-h-28 border-black/10 bg-white/60 text-sm shadow-none dark:border-white/10 dark:bg-white/5"
            />
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {activeThread?.tab === "dm"
                  ? "发送后会立即写入共享业务层，后台概览会同步出现新动态。"
                  : "通知与订单消息主要用于查看同步结果。"}
              </p>
              <Button onClick={handleSend} className="archive-primary-button gap-2">
                <SendHorizonal className="h-4 w-4" />
                发送
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
