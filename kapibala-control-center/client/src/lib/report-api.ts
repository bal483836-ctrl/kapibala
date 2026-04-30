/**
 * Kapibala Control Center — 举报管理 API 客户端
 * 连接社区后端 /api/admin/* 接口，实现举报列表查看、审核处理、下架、回复举报者等功能
 */

/* ── API 基础地址 ── */
function resolveApiBase(): string {
  if (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_API_BASE) {
    return String((import.meta as any).env.VITE_API_BASE).replace(/\/+$/, "");
  }
  return `${window.location.origin}/api`;
}

/* ── 会话类型 ── */
export interface ReportSession {
  apiBase: string;
  accessToken: string;
}

/* ── 通用请求 ── */
async function request<T>(
  path: string,
  options: RequestInit & { apiBase?: string; accessToken?: string } = {},
): Promise<T> {
  const { apiBase, accessToken, headers, ...rest } = options;
  const base = apiBase || resolveApiBase();

  const response = await fetch(`${base}${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(headers || {}),
    },
  });

  const text = await response.text();
  let payload: any = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      if (!response.ok) throw new Error(`请求失败：${response.status} ${response.statusText}`);
      return null as unknown as T;
    }
  }
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `请求失败：${response.status}`);
  }
  return payload as T;
}

/* ── 类型定义 ── */
export interface AbuseReportItem {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  detail?: string;
  status: string;
  resolutionNote?: string;
  createdAt: string;
  updatedAt?: string;
  handledAt?: string;
  reporter?: {
    id: string;
    username?: string;
    nickname?: string;
    avatar?: string;
  };
  reviewer?: {
    id: string;
    username?: string;
    nickname?: string;
    avatar?: string;
  };
  target?: {
    id: string;
    title?: string;
    sourceType?: string;
    author?: { id: string; nickname?: string; username?: string; avatar?: string };
    excerpt?: string;
    status?: string;
  };
}

export interface ReportListResult {
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  items: AbuseReportItem[];
}

export interface ReportSummary {
  key: string;
  targetType: string;
  targetId: string;
  count: number;
  latestReportId: string;
  latestReason: string;
  latestStatus: string;
  latestCreatedAt: string;
  reporters: Array<{ id: string; nickname: string | null; username: string | null }>;
  reportIds: string[];
}

/* ── 举报列表 ── */
export async function getReports(
  session: ReportSession,
  params: {
    page?: number;
    pageSize?: number;
    query?: string;
    status?: string;
    targetType?: string;
  } = {},
): Promise<ReportListResult> {
  const { page = 1, pageSize = 20, query, status = "all", targetType = "all" } = params;
  let url = `/admin/reports?page=${page}&pageSize=${pageSize}&status=${status}&targetType=${targetType}`;
  if (query) url += `&query=${encodeURIComponent(query)}`;
  return request<ReportListResult>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  });
}

/* ── 处理举报（接受/驳回/标记审核中） ── */
export async function resolveReport(
  session: ReportSession,
  reportId: string,
  action: "accept" | "dismiss" | "reviewing",
  reason?: string,
): Promise<{ item: AbuseReportItem }> {
  return request<{ item: AbuseReportItem }>(`/admin/reports/${reportId}/resolve`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: "POST",
    body: JSON.stringify({ action, reason }),
  });
}

/* ── 统一下架 ── */
export async function takedownContent(
  session: ReportSession,
  payload: {
    sourceType: string;
    sourceId: string;
    reason: string;
    reportIds?: string[];
    replyToReporters?: string;
  },
): Promise<{ ok: boolean; resolvedReports: number; notifiedReporters: number; notifiedAuthor: number }> {
  return request(`/admin/content/takedown`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* ── 仅回复举报者 ── */
export async function replyReporters(
  session: ReportSession,
  payload: {
    sourceType: string;
    sourceId: string;
    message: string;
    reportIds?: string[];
    markStatus?: "reviewing" | "dismiss" | "keep";
  },
): Promise<{ ok: boolean; notified: number; reports: number }> {
  return request(`/admin/content/reply-reporters`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* ── 恢复上架 ── */
export async function restoreContent(
  session: ReportSession,
  payload: { sourceType: string; sourceId: string; note?: string },
): Promise<{ ok: boolean; notifiedAuthor: number }> {
  return request(`/admin/content/restore`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* ── 管理员登录（复用社区后端认证） ── */
export async function loginForReports(input: {
  apiBase?: string;
  username: string;
  password: string;
}): Promise<ReportSession> {
  const apiBase = input.apiBase || resolveApiBase();
  const result = await request<{ accessToken: string; user: any }>("/auth/login", {
    apiBase,
    method: "POST",
    body: JSON.stringify({ method: "password", username: input.username, password: input.password }),
  });
  return { apiBase, accessToken: result.accessToken };
}
