/*
 * Neo-Archive Ops 数据层说明：
 * 这一层承载前台 rebuild live 与后台 control center 的共享业务状态，
 * 所有公告、反馈、私信、推荐、审核、订单与运营动态都必须从这里统一建模。
 */

import { nanoid } from "nanoid";

export type NoticeStatus = "已发布" | "草稿" | "已下架";
export type FeedbackStatus = "待处理" | "处理中" | "已回复";
export type AuditStatus = "待审核" | "待补充" | "已通过";
export type OrderStatus = "待收货" | "待补充信息" | "已延长收货" | "已完成" | "退款中";
export type DistributionStatus = "推荐中" | "加推中" | "已下架";
export type ThreadTab = "notice" | "dm" | "order";

export interface NoticeItem {
  id: string;
  title: string;
  summary: string;
  body: string;
  channel: string;
  status: NoticeStatus;
  updatedAt: string;
  publishedAt?: string;
  scheduledAt?: string;
  highlight: string;
}

export interface FeedbackItem {
  id: string;
  user: string;
  category: string;
  content: string;
  status: FeedbackStatus;
  createdAt: string;
  reply?: string;
}

export interface ThreadMessage {
  role: "peer" | "self" | "system";
  text: string;
  time: string;
  bodyMarkdown?: string;
}

export interface MessageThread {
  id: string;
  tab: ThreadTab;
  name: string;
  avatar?: string;
  official?: boolean;
  title: string;
  preview: string;
  meta: string;
  tag: string;
  unread: boolean;
  status?: string;
  messages: ThreadMessage[];
}

export interface RecommendationItem {
  id: string;
  type: "post" | "video";
  title: string;
  reason: string;
  stage: string;
  status: "推荐中" | "观察中";
}

export interface DistributionItem {
  id: string;
  type: "帖子" | "视频";
  title: string;
  weight: number;
  uplift: string;
  until: string;
  status: DistributionStatus;
}

export interface AuditItem {
  id: string;
  type: "帖子" | "视频" | "工具";
  title: string;
  author: string;
  reason: string;
  preview: string;
  status: AuditStatus;
}

export interface OrderItem {
  id: string;
  buyer: string;
  seller: string;
  title: string;
  amount: string;
  status: OrderStatus;
  detail: string;
}

export interface LiveEvent {
  id: string;
  title: string;
  detail: string;
  actor: string;
  time: string;
  kind: "notice" | "feedback" | "message" | "content" | "order" | "audit";
}

export interface MetricPoint {
  day: string;
  users: number;
  reviews: number;
  orders: number;
  ai: number;
}

export interface UserGrowthPoint {
  date: string;
  total: number;
  newToday: number;
}

export interface DashboardStats {
  totalUsers: number;
  todayNewUsers: number;
  totalContent: number;
  pendingCount: number;
}

export interface AdminProfile {
  name: string;
  avatar: string;
}

export interface KapibalaState {
  notices: NoticeItem[];
  feedbacks: FeedbackItem[];
  threads: MessageThread[];
  recommendations: {
    posts: RecommendationItem[];
    videos: RecommendationItem[];
  };
  distribution: DistributionItem[];
  audits: AuditItem[];
  orders: OrderItem[];
  liveEvents: LiveEvent[];
  metrics: MetricPoint[];
  userGrowth: UserGrowthPoint[];
  dashboardStats: DashboardStats;
  adminProfile: AdminProfile;
}

export const STORAGE_KEY = "kapibala-control-center::state";

export const DEFAULT_ADMIN_AVATAR =
  "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=kapibala-admin&radius=12";

export function nowLabel() {
  const now = new Date();
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

export function futureLabel(hours: number) {
  const future = new Date(Date.now() + hours * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(future);
}

export function createLiveEvent(
  title: string,
  detail: string,
  actor: string,
  kind: LiveEvent["kind"],
): LiveEvent {
  return {
    id: nanoid(),
    title,
    detail,
    actor,
    kind,
    time: nowLabel(),
  };
}

export function createFeedbackItem(input: {
  user: string;
  category: string;
  content: string;
}): FeedbackItem {
  return {
    id: nanoid(),
    user: input.user,
    category: input.category,
    content: input.content,
    status: "待处理",
    createdAt: nowLabel(),
  };
}

export function createNoticeItem(input: {
  title: string;
  summary: string;
  body: string;
  channel: string;
  highlight: string;
  status: NoticeStatus;
  scheduledAt?: string;
}): NoticeItem {
  return {
    id: nanoid(),
    title: input.title,
    summary: input.summary,
    body: input.body,
    channel: input.channel,
    highlight: input.highlight,
    status: input.status,
    scheduledAt: input.scheduledAt,
    updatedAt: nowLabel(),
    publishedAt: input.status === "已发布" ? nowLabel() : undefined,
  };
}

const SEED_NOTICE_BODY_1 = `## 视频专区 Banner 改版预告

我们即将对首页视频聚合入口进行**全面升级**，主要变化包括：

1. 切换为**专题式推荐**布局
2. 补充学习路径关联说明
3. 新增视频完播率指标展示

![Banner 预览](https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&h=400&fit=crop)

### 技术细节

- 推荐算法从协同过滤升级为 \`hybrid embedding + reranker\`
- 前端使用 \`IntersectionObserver\` 实现懒加载
- 支持 \`WebP\` 格式自动降级

> 本次改版预计将视频点击率提升 **15-20%**，同时降低首屏加载时间约 **300ms**。

如有疑问请通过站内信联系运营团队。
`;

const SEED_NOTICE_BODY_2 = `## 学习树新增高效注意力分支

本次更新为学习树补充了以下关键节点：

- **FlashAttention** v1/v2/v3 对比
- **MQA**（Multi-Query Attention）工程取舍
- **GQA**（Grouped-Query Attention）实践指南

### 关联视频内容

| 视频标题 | 时长 | 难度 |
|---------|------|------|
| Flash Attention 完整解析 | 45min | 进阶 |
| MQA vs GQA 工程实战 | 30min | 中级 |
| 注意力机制从零实现 | 60min | 入门 |

\`\`\`python
# FlashAttention 伪代码示例
def flash_attention(Q, K, V, block_size=64):
    """分块计算注意力，减少 HBM 访问"""
    O = torch.zeros_like(Q)
    for i in range(0, Q.shape[0], block_size):
        q_block = Q[i:i+block_size]
        for j in range(0, K.shape[0], block_size):
            k_block = K[j:j+block_size]
            v_block = V[j:j+block_size]
            attn = q_block @ k_block.T / sqrt(d)
            O[i:i+block_size] += softmax(attn) @ v_block
    return O
\`\`\`

等待运营确认发布时间后将同步到前台。
`;

export const initialState: KapibalaState = {
  notices: [
    {
      id: "notice-1",
      title: "视频专区 Banner 改版预告",
      summary: "将首页视频聚合入口切换为专题式推荐，并补充学习路径关联说明。",
      body: SEED_NOTICE_BODY_1,
      channel: "全站公告",
      status: "已发布",
      updatedAt: "04/20 09:15",
      publishedAt: "04/20 10:00",
      highlight: "前台公告区与视频推荐流已同步更新。",
    },
    {
      id: "notice-2",
      title: "学习树新增高效注意力分支",
      summary: "补充 FlashAttention、MQA、GQA 的工程取舍节点，并关联视频内容。",
      body: SEED_NOTICE_BODY_2,
      channel: "学习频道",
      status: "草稿",
      updatedAt: "04/20 08:20",
      highlight: "等待运营确认发布时间。",
    },
  ],
  feedbacks: [
    {
      id: "feedback-1",
      user: "prod_ops",
      category: "推荐系统",
      content: "希望推荐流能区分工程实战与概念入门，不然切换成本较高。",
      status: "待处理",
      createdAt: "04/20 09:05",
    },
    {
      id: "feedback-2",
      user: "llm_ops",
      category: "消息通知",
      content: "站内信里最好把订单与私信分开，避免错过买家消息。",
      status: "处理中",
      createdAt: "04/20 08:48",
    },
  ],
  threads: [
    {
      id: "thread-notice-1",
      tab: "notice",
      name: "平台公告",
      official: true,
      title: "视频专区 Banner 已切换新样式",
      preview: "新版 Banner 已上线，前台视频聚合入口与推荐位一并更新。",
      meta: "运营中心 · 10 分钟前",
      tag: "通知",
      unread: true,
      messages: [
        {
          role: "system",
          text: "新版视频专区 Banner 已在前台生效，关联推荐内容同步刷新。",
          time: "10:00",
          bodyMarkdown: SEED_NOTICE_BODY_1,
        },
      ],
    },
    {
      id: "thread-dm-1",
      tab: "dm",
      name: "运营支持",
      title: "关于你提交的推荐反馈",
      preview: "我们已经记录你对推荐流分类的建议，正在评估新的频道切分方式。",
      meta: "刚刚在线",
      tag: "私信",
      unread: true,
      status: "官方对话 · 可继续回复",
      messages: [
        {
          role: "peer",
          text: "你好，我们已经收到你关于推荐流分类的建议，会结合学习树与视频专区联动一起调整。",
          time: "09:20",
        },
      ],
    },
    {
      id: "thread-order-1",
      tab: "order",
      name: "订单中心",
      title: "AI 模型部署咨询订单更新",
      preview: "卖家已交付部署文档，当前等待买家确认收货。",
      meta: "订单 #order-1",
      tag: "订单",
      unread: false,
      messages: [
        {
          role: "system",
          text: "订单状态已更新为待收货，请在查看交付件后确认。",
          time: "09:02",
        },
      ],
    },
  ],
  recommendations: {
    posts: [
      {
        id: "post-1",
        type: "post",
        title: "RAG 系统从 Naive 到 Advanced",
        reason: "与知识库问答、学习树和检索增强主题强相关。",
        stage: "首页推荐位",
        status: "推荐中",
      },
      {
        id: "post-2",
        type: "post",
        title: "一张表管理微调实验变量",
        reason: "适合作为视频实战后的方法论延伸阅读。",
        stage: "学习路径延展",
        status: "推荐中",
      },
    ],
    videos: [
      {
        id: "video-1",
        type: "video",
        title: "从零构建 AI Agent：ReAct 框架实践",
        reason: "承担工具与学习两个频道之间的桥接内容。",
        stage: "视频频道首屏",
        status: "推荐中",
      },
      {
        id: "video-2",
        type: "video",
        title: "Flash Attention v3 完整解析与实现",
        reason: "完播率高，且适合承接高效注意力学习节点。",
        stage: "首页次级推荐",
        status: "观察中",
      },
    ],
  },
  distribution: [
    {
      id: "dist-1",
      type: "视频",
      title: "从零构建 AI Agent：ReAct 框架实践",
      weight: 88,
      uplift: "+18%",
      until: "04/21 10:00",
      status: "加推中",
    },
    {
      id: "dist-2",
      type: "帖子",
      title: "RAG 系统从 Naive 到 Advanced",
      weight: 72,
      uplift: "+8%",
      until: "04/20 23:30",
      status: "推荐中",
    },
  ],
  audits: [
    {
      id: "audit-1",
      type: "帖子",
      title: "LoRA 实验记录模板",
      author: "llmlab_cn",
      reason: "缺少适用环境说明，需要补全实验上下文。",
      preview: "提供了参数记录模板，但仍需补充训练资源与效果边界。",
      status: "待补充",
    },
    {
      id: "audit-2",
      type: "视频",
      title: "MCP 协议入门：5 分钟搭建 AI 工具链",
      author: "mcp_studio",
      reason: "内容信息完整，可进入推荐池。",
      preview: "视频对协议概念与落地路径解释较清晰，适合工具生态首页曝光。",
      status: "待审核",
    },
  ],
  orders: [
    {
      id: "order-1",
      buyer: "prod_ops",
      seller: "deeplearner_zh",
      title: "AI 模型部署咨询",
      amount: "¥ 1,299",
      status: "待收货",
      detail: "卖家已交付部署文档、脚本和环境说明，当前等待买家验收。",
    },
    {
      id: "order-2",
      buyer: "ops_chen",
      seller: "prompt_lab",
      title: "Prompt 优化诊断",
      amount: "¥ 399",
      status: "待补充信息",
      detail: "卖家请求补充业务背景、目标用户和失败案例。",
    },
  ],
  liveEvents: [
    createLiveEvent(
      "已发布视频专区公告",
      "首页公告条与视频推荐流已同步到新版 Banner 说明。",
      "运营中心",
      "notice",
    ),
    createLiveEvent(
      "已回写用户反馈",
      "官方私信已发送给 prod_ops，用于跟进推荐流分类建议。",
      "内容运营",
      "feedback",
    ),
    createLiveEvent(
      "已开启内容加推",
      "ReAct 实战视频进入 24 小时加推窗口。",
      "流量调度",
      "content",
    ),
  ],
  metrics: [
    { day: "T1", users: 820, reviews: 18, orders: 32, ai: 104 },
    { day: "T2", users: 910, reviews: 22, orders: 35, ai: 118 },
    { day: "T3", users: 980, reviews: 21, orders: 41, ai: 132 },
    { day: "T4", users: 1040, reviews: 26, orders: 44, ai: 149 },
    { day: "T5", users: 1170, reviews: 28, orders: 48, ai: 160 },
    { day: "T6", users: 1250, reviews: 31, orders: 52, ai: 174 },
  ],
  userGrowth: generateUserGrowthData(),
  dashboardStats: {
    totalUsers: 12847,
    todayNewUsers: 63,
    totalContent: 3926,
    pendingCount: 0,
  },
  adminProfile: {
    name: "Kapibala 运营",
    avatar: DEFAULT_ADMIN_AVATAR,
  },
};

function generateUserGrowthData(): UserGrowthPoint[] {
  const points: UserGrowthPoint[] = [];
  const now = new Date();
  let total = 8200;
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const dateStr = `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
    const newToday = Math.floor(80 + Math.random() * 240);
    total += newToday;
    points.push({ date: dateStr, total, newToday });
  }
  return points;
}
