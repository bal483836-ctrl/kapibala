/*
 * Neo-Archive Ops 状态上下文：
 * 这里统一处理前后台共享业务动作，保证"操作—回写—同步"的闭环真实发生。
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { nanoid } from "nanoid";
import {
  STORAGE_KEY,
  createFeedbackItem,
  createLiveEvent,
  createNoticeItem,
  futureLabel,
  initialState,
  nowLabel,
  type AdminProfile,
  type FeedbackItem,
  type FeedbackStatus,
  type KapibalaState,
  type MessageThread,
  type NoticeItem,
  type NoticeStatus,
  type OrderStatus,
  type RecommendationItem,
  type ThreadMessage,
  type ThreadTab,
} from "@/lib/kapibala-data";

interface CreateNoticePayload {
  title: string;
  summary: string;
  body: string;
  channel: string;
  highlight: string;
  status: NoticeStatus;
  scheduledAt?: string;
}

interface UpdateNoticePayload {
  id: string;
  title: string;
  summary: string;
  body: string;
  channel: string;
  highlight: string;
}

interface KapibalaDataContextValue {
  state: KapibalaState;
  metrics: {
    pendingFeedbacks: number;
    publishedNotices: number;
    activeRecommendations: number;
    openOrders: number;
    pendingAudits: number;
    totalUsers: number;
    todayNewUsers: number;
    totalContent: number;
    pendingCount: number;
  };
  createNotice: (payload: CreateNoticePayload) => void;
  updateNotice: (payload: UpdateNoticePayload) => void;
  publishNotice: (noticeId: string) => void;
  unpublishNotice: (noticeId: string) => void;
  deleteNotice: (noticeId: string) => void;
  scheduleNotice: (noticeId: string, scheduledAt: string) => void;
  updateAdminProfile: (profile: Partial<AdminProfile>) => void;
  submitFeedback: (payload: { user: string; category: string; content: string }) => void;
  replyFeedback: (feedbackId: string, reply: string) => void;
  updateFeedbackStatus: (feedbackId: string, status: FeedbackStatus) => void;
  setRecommendationStage: (
    type: "posts" | "videos",
    itemId: string,
    stage: string,
  ) => void;
  toggleRecommendationStatus: (type: "posts" | "videos", itemId: string) => void;
  boostDistribution: (itemId: string, hours: number, delta: number) => void;
  resolveAudit: (auditId: string, next: "已通过" | "待补充") => void;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  sendThreadMessage: (threadId: string, text: string) => void;
  markThreadRead: (threadId: string) => void;
  resetAll: () => void;
}

const KapibalaDataContext = createContext<KapibalaDataContextValue | undefined>(
  undefined,
);

function loadStoredState(): KapibalaState {
  if (typeof window === "undefined") {
    return initialState;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return initialState;
  }

  try {
    const parsed = JSON.parse(raw) as KapibalaState;
    return {
      ...initialState,
      ...parsed,
      recommendations: {
        ...initialState.recommendations,
        ...(parsed.recommendations ?? {}),
      },
      adminProfile: {
        ...initialState.adminProfile,
        ...(parsed.adminProfile ?? {}),
      },
    };
  } catch {
    return initialState;
  }
}

function persistState(next: KapibalaState) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

function upsertThread(
  threads: MessageThread[],
  input: {
    id?: string;
    tab: ThreadTab;
    name: string;
    avatar?: string;
    official?: boolean;
    title: string;
    preview: string;
    meta: string;
    tag: string;
    status?: string;
    message: ThreadMessage;
  },
) {
  const index = threads.findIndex((thread) => thread.id === input.id || thread.name === input.name);

  if (index === -1) {
    const nextThread: MessageThread = {
      id: input.id ?? nanoid(),
      tab: input.tab,
      name: input.name,
      avatar: input.avatar,
      official: input.official,
      title: input.title,
      preview: input.preview,
      meta: input.meta,
      tag: input.tag,
      status: input.status,
      unread: true,
      messages: [input.message],
    };
    return [nextThread, ...threads];
  }

  return threads.map((thread, currentIndex) => {
    if (currentIndex !== index) {
      return thread;
    }

    return {
      ...thread,
      tab: input.tab,
      title: input.title,
      preview: input.preview,
      meta: input.meta,
      tag: input.tag,
      avatar: input.avatar ?? thread.avatar,
      official: input.official ?? thread.official,
      status: input.status ?? thread.status,
      unread: true,
      messages: [...thread.messages, input.message],
    };
  });
}

/** Push a notice publication into the thread list with Markdown body */
function pushNoticeThread(
  threads: MessageThread[],
  notice: NoticeItem,
  adminProfile: AdminProfile,
) {
  return upsertThread(threads, {
    tab: "notice",
    name: "平台公告",
    avatar: adminProfile.avatar,
    official: true,
    title: notice.title,
    preview: notice.summary,
    meta: `${notice.channel} · 刚刚`,
    tag: "通知",
    message: {
      role: "system",
      text: `${notice.title} 已正式发布：${notice.highlight}`,
      time: nowLabel(),
      bodyMarkdown: notice.body,
    },
  });
}

export function KapibalaDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<KapibalaState>(() => loadStoredState());
  const schedulerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    persistState(state);
  }, [state]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY || !event.newValue) {
        return;
      }

      try {
        setState(JSON.parse(event.newValue) as KapibalaState);
      } catch {
        // ignore malformed storage
      }
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  /* ── Scheduled notice auto-publisher ── */
  useEffect(() => {
    if (schedulerRef.current) {
      clearInterval(schedulerRef.current);
    }

    schedulerRef.current = setInterval(() => {
      setState((current) => {
        const now = Date.now();
        let changed = false;
        let nextThreads = current.threads;
        const nextNotices = current.notices.map((notice) => {
          if (notice.status === "草稿" && notice.scheduledAt) {
            const scheduled = new Date(notice.scheduledAt).getTime();
            if (scheduled <= now) {
              changed = true;
              nextThreads = pushNoticeThread(
                nextThreads,
                { ...notice, status: "已发布" },
                current.adminProfile,
              );
              return {
                ...notice,
                status: "已发布" as const,
                publishedAt: nowLabel(),
                updatedAt: nowLabel(),
                scheduledAt: undefined,
              };
            }
          }
          return notice;
        });

        if (!changed) {
          return current;
        }

        return {
          ...current,
          notices: nextNotices,
          threads: nextThreads,
          liveEvents: [
            createLiveEvent(
              "定时公告已自动发布",
              "到达预定时间，公告已同步到前台与消息中心。",
              "定时调度",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };
      });
    }, 10_000); // check every 10 seconds

    return () => {
      if (schedulerRef.current) {
        clearInterval(schedulerRef.current);
      }
    };
  }, []);

  const commit = useCallback(
    (recipe: (draft: KapibalaState) => KapibalaState) => {
      setState((current) => recipe(current));
    },
    [],
  );

  const createNotice = useCallback(
    (payload: CreateNoticePayload) => {
      commit((current) => {
        const created = createNoticeItem(payload);
        const nextState: KapibalaState = {
          ...current,
          notices: [created, ...current.notices],
          liveEvents: [
            createLiveEvent(
              payload.status === "已发布"
                ? "已创建并发布公告"
                : payload.scheduledAt
                  ? "已创建定时公告"
                  : "已保存公告草稿",
              `${payload.title} 已进入${payload.channel}发布队列。`,
              "运营中心",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };

        if (payload.status === "已发布") {
          nextState.threads = pushNoticeThread(
            current.threads,
            created,
            current.adminProfile,
          );
        }

        return nextState;
      });
    },
    [commit],
  );

  const updateNotice = useCallback(
    (payload: UpdateNoticePayload) => {
      commit((current) => ({
        ...current,
        notices: current.notices.map((item) =>
          item.id === payload.id
            ? {
                ...item,
                title: payload.title,
                summary: payload.summary,
                body: payload.body,
                channel: payload.channel,
                highlight: payload.highlight,
                updatedAt: nowLabel(),
              }
            : item,
        ),
        liveEvents: [
          createLiveEvent(
            "已更新公告内容",
            `${payload.title} 的内容已被修改。`,
            "运营中心",
            "notice",
          ),
          ...current.liveEvents,
        ],
      }));
    },
    [commit],
  );

  const publishNotice = useCallback(
    (noticeId: string) => {
      commit((current) => {
        const target = current.notices.find((item) => item.id === noticeId);
        if (!target) {
          return current;
        }

        const nextNotices = current.notices.map((item) =>
          item.id === noticeId
            ? {
                ...item,
                status: "已发布" as const,
                updatedAt: nowLabel(),
                publishedAt: nowLabel(),
                scheduledAt: undefined,
              }
            : item,
        );

        return {
          ...current,
          notices: nextNotices,
          threads: pushNoticeThread(
            current.threads,
            { ...target, status: "已发布" },
            current.adminProfile,
          ),
          liveEvents: [
            createLiveEvent(
              "已发布公告",
              `${target.title} 已同步到前台公告区与消息中心。`,
              "运营中心",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const unpublishNotice = useCallback(
    (noticeId: string) => {
      commit((current) => {
        const target = current.notices.find((item) => item.id === noticeId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          notices: current.notices.map((item) =>
            item.id === noticeId
              ? { ...item, status: "已下架" as const, updatedAt: nowLabel() }
              : item,
          ),
          liveEvents: [
            createLiveEvent(
              "已下架公告",
              `${target.title} 已从前台下架。`,
              "运营中心",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const deleteNotice = useCallback(
    (noticeId: string) => {
      commit((current) => {
        const target = current.notices.find((item) => item.id === noticeId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          notices: current.notices.filter((item) => item.id !== noticeId),
          liveEvents: [
            createLiveEvent(
              "已删除公告",
              `${target.title} 已被永久删除。`,
              "运营中心",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const scheduleNotice = useCallback(
    (noticeId: string, scheduledAt: string) => {
      commit((current) => {
        const target = current.notices.find((item) => item.id === noticeId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          notices: current.notices.map((item) =>
            item.id === noticeId
              ? { ...item, scheduledAt, updatedAt: nowLabel() }
              : item,
          ),
          liveEvents: [
            createLiveEvent(
              "已设置定时发布",
              `${target.title} 将在 ${scheduledAt} 自动发布。`,
              "运营中心",
              "notice",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const updateAdminProfile = useCallback(
    (profile: Partial<AdminProfile>) => {
      commit((current) => ({
        ...current,
        adminProfile: { ...current.adminProfile, ...profile },
      }));
    },
    [commit],
  );

  const submitFeedback = useCallback(
    (payload: { user: string; category: string; content: string }) => {
      commit((current) => {
        const feedback = createFeedbackItem(payload);
        return {
          ...current,
          feedbacks: [feedback, ...current.feedbacks],
          threads: upsertThread(current.threads, {
            tab: "notice",
            name: "反馈回执",
            title: "你的反馈已进入处理队列",
            preview: payload.content,
            meta: `分类：${payload.category}`,
            tag: "通知",
            message: {
              role: "system",
              text: `已收到你的反馈："${payload.content}"，运营团队会在后台继续跟进。`,
              time: nowLabel(),
            },
          }),
          liveEvents: [
            createLiveEvent(
              "前台提交了新反馈",
              `${payload.user} 提交了"${payload.category}"相关建议。`,
              payload.user,
              "feedback",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const replyFeedback = useCallback(
    (feedbackId: string, reply: string) => {
      commit((current) => {
        const target = current.feedbacks.find((item) => item.id === feedbackId);
        if (!target || !reply.trim()) {
          return current;
        }

        return {
          ...current,
          feedbacks: current.feedbacks.map((item) =>
            item.id === feedbackId
              ? {
                  ...item,
                  status: "已回复",
                  reply,
                }
              : item,
          ),
          threads: upsertThread(current.threads, {
            tab: "dm",
            name: target.user,
            title: "关于你提交的反馈",
            preview: reply,
            meta: "运营支持 · 刚刚",
            tag: "私信",
            status: "官方对话 · 可继续回复",
            message: {
              role: "peer",
              text: reply,
              time: nowLabel(),
            },
          }),
          liveEvents: [
            createLiveEvent(
              "已回复用户反馈",
              `已通过站内信回写 ${target.user} 的反馈处理结果。`,
              "运营支持",
              "message",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const updateFeedbackStatus = useCallback(
    (feedbackId: string, status: FeedbackStatus) => {
      commit((current) => ({
        ...current,
        feedbacks: current.feedbacks.map((item) =>
          item.id === feedbackId ? { ...item, status } : item,
        ),
      }));
    },
    [commit],
  );

  const setRecommendationStage = useCallback(
    (type: "posts" | "videos", itemId: string, stage: string) => {
      commit((current) => {
        const source = current.recommendations[type];
        const target = source.find((item) => item.id === itemId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          recommendations: {
            ...current.recommendations,
            [type]: source.map((item) =>
              item.id === itemId ? { ...item, stage } : item,
            ),
          },
          liveEvents: [
            createLiveEvent(
              "已调整推荐位",
              `${target.title} 已切换到 ${stage}。`,
              "内容运营",
              "content",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const toggleRecommendationStatus = useCallback(
    (type: "posts" | "videos", itemId: string) => {
      commit((current) => {
        const source = current.recommendations[type];
        const target = source.find((item) => item.id === itemId);
        if (!target) {
          return current;
        }

        const nextStatus = target.status === "推荐中" ? "观察中" : "推荐中";

        return {
          ...current,
          recommendations: {
            ...current.recommendations,
            [type]: source.map((item) =>
              item.id === itemId ? { ...item, status: nextStatus } : item,
            ),
          },
          liveEvents: [
            createLiveEvent(
              "已更新推荐状态",
              `${target.title} 当前状态已切换为 ${nextStatus}。`,
              "内容运营",
              "content",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const boostDistribution = useCallback(
    (itemId: string, hours: number, delta: number) => {
      commit((current) => {
        const target = current.distribution.find((item) => item.id === itemId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          distribution: current.distribution.map((item) =>
            item.id === itemId
              ? {
                  ...item,
                  weight: item.weight + delta,
                  uplift: `+${Math.max(8, delta)}%`,
                  until: futureLabel(hours),
                  status: "加推中",
                }
              : item,
          ),
          liveEvents: [
            createLiveEvent(
              "已开启内容加推",
              `${target.title} 进入 ${hours} 小时限时加推窗口。`,
              "流量调度",
              "content",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const resolveAudit = useCallback(
    (auditId: string, next: "已通过" | "待补充") => {
      commit((current) => {
        const target = current.audits.find((item) => item.id === auditId);
        if (!target) {
          return current;
        }

        const isApproved = next === "已通过";
        return {
          ...current,
          audits: current.audits.map((item) =>
            item.id === auditId ? { ...item, status: next } : item,
          ),
          threads: upsertThread(current.threads, {
            tab: "dm",
            name: target.author,
            title: isApproved ? "你的内容已审核通过" : "你的内容需要补充信息",
            preview: isApproved
              ? `${target.title} 已进入推荐池。`
              : `${target.title} 仍需补全说明后再提交。`,
            meta: "内容审核中心 · 刚刚",
            tag: "私信",
            status: "审核回写 · 已同步",
            message: {
              role: "peer",
              text: isApproved
                ? `你好，你提交的《${target.title}》已审核通过，并已进入内容池。`
                : `你好，你提交的《${target.title}》还需要补充信息：${target.reason}`,
              time: nowLabel(),
            },
          }),
          liveEvents: [
            createLiveEvent(
              isApproved ? "已审核通过内容" : "已打回内容补充",
              `${target.title} 的审核结果已通过站内信同步给作者。`,
              "内容审核员",
              "audit",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const updateOrderStatus = useCallback(
    (orderId: string, status: OrderStatus) => {
      commit((current) => {
        const target = current.orders.find((item) => item.id === orderId);
        if (!target) {
          return current;
        }

        return {
          ...current,
          orders: current.orders.map((item) =>
            item.id === orderId ? { ...item, status } : item,
          ),
          threads: upsertThread(current.threads, {
            id: `order-thread-${orderId}`,
            tab: "order",
            name: "订单中心",
            title: `${target.title} 状态已更新`,
            preview: `当前状态：${status}`,
            meta: `订单 #${orderId}`,
            tag: "订单",
            message: {
              role: "system",
              text: `订单《${target.title}》当前状态已更新为 ${status}。`,
              time: nowLabel(),
            },
          }),
          liveEvents: [
            createLiveEvent(
              "已更新订单状态",
              `${target.title} 当前状态变更为 ${status}。`,
              "交易中台",
              "order",
            ),
            ...current.liveEvents,
          ],
        };
      });
    },
    [commit],
  );

  const sendThreadMessage = useCallback(
    (threadId: string, text: string) => {
      if (!text.trim()) {
        return;
      }

      commit((current) => ({
        ...current,
        threads: current.threads.map((thread) =>
          thread.id === threadId
            ? {
                ...thread,
                unread: false,
                preview: text,
                meta: "你 · 刚刚",
                messages: [
                  ...thread.messages,
                  {
                    role: "self",
                    text,
                    time: nowLabel(),
                  },
                ],
              }
            : thread,
        ),
        liveEvents: [
          createLiveEvent("前台继续发起对话", `消息线程 ${threadId} 新增了一条回复。`, "前台用户", "message"),
          ...current.liveEvents,
        ],
      }));
    },
    [commit],
  );

  const markThreadRead = useCallback(
    (threadId: string) => {
      commit((current) => ({
        ...current,
        threads: current.threads.map((thread) =>
          thread.id === threadId ? { ...thread, unread: false } : thread,
        ),
      }));
    },
    [commit],
  );

  const resetAll = useCallback(() => {
    setState(initialState);
  }, []);

  const metrics = useMemo(
    () => {
      const pendingFeedbacks = state.feedbacks.filter((item) => item.status !== "已回复").length;
      const pendingAudits = state.audits.filter((item) => item.status !== "已通过").length;
      const openOrders = state.orders.filter((item) => item.status !== "已完成").length;
      const pendingCount = pendingFeedbacks + pendingAudits + openOrders;
      const latestGrowth = state.userGrowth[state.userGrowth.length - 1];
      return {
        pendingFeedbacks,
        publishedNotices: state.notices.filter((item) => item.status === "已发布").length,
        activeRecommendations:
          state.recommendations.posts.filter((item) => item.status === "推荐中").length +
          state.recommendations.videos.filter((item) => item.status === "推荐中").length,
        openOrders,
        pendingAudits,
        totalUsers: latestGrowth?.total ?? state.dashboardStats.totalUsers,
        todayNewUsers: latestGrowth?.newToday ?? state.dashboardStats.todayNewUsers,
        totalContent: state.dashboardStats.totalContent,
        pendingCount,
      };
    },
    [state],
  );

  const value = useMemo<KapibalaDataContextValue>(
    () => ({
      state,
      metrics,
      createNotice,
      updateNotice,
      publishNotice,
      unpublishNotice,
      deleteNotice,
      scheduleNotice,
      updateAdminProfile,
      submitFeedback,
      replyFeedback,
      updateFeedbackStatus,
      setRecommendationStage,
      toggleRecommendationStatus,
      boostDistribution,
      resolveAudit,
      updateOrderStatus,
      sendThreadMessage,
      markThreadRead,
      resetAll,
    }),
    [
      state,
      metrics,
      createNotice,
      updateNotice,
      publishNotice,
      unpublishNotice,
      deleteNotice,
      scheduleNotice,
      updateAdminProfile,
      submitFeedback,
      replyFeedback,
      updateFeedbackStatus,
      setRecommendationStage,
      toggleRecommendationStatus,
      boostDistribution,
      resolveAudit,
      updateOrderStatus,
      sendThreadMessage,
      markThreadRead,
      resetAll,
    ],
  );

  return <KapibalaDataContext.Provider value={value}>{children}</KapibalaDataContext.Provider>;
}

export function useKapibalaData() {
  const context = useContext(KapibalaDataContext);
  if (!context) {
    throw new Error("useKapibalaData must be used inside KapibalaDataProvider");
  }
  return context;
}

export function getUnreadCountByTab(threads: MessageThread[], tab: ThreadTab) {
  return threads.filter((thread) => thread.tab === tab && thread.unread).length;
}

export function summarizeRecommendations(items: RecommendationItem[]) {
  return items.map((item) => `${item.title} · ${item.stage}`).join(" / ");
}

export function getLatestPublishedNotice(notices: KapibalaState["notices"]) {
  return notices.find((item) => item.status === "已发布") ?? notices[0];
}

export function getFeedbackPlaceholder(item?: FeedbackItem) {
  if (!item) {
    return "请先从左侧选择一条反馈。";
  }

  if (item.reply) {
    return item.reply;
  }

  return `你好，关于你反馈的"${item.category}"问题，我们已完成初步排查，下一步会继续验证并回写处理结果。`;
}
