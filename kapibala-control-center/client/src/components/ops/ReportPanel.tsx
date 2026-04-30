/**
 * 举报管理面板 — 档案指挥舱风格
 * 接入真实后端 API，支持举报列表查看、审核处理、下架、回复举报者
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { AbuseReportItem, ReportSession } from "@/lib/report-api";
import {
  getReports,
  resolveReport,
  takedownContent,
  replyReporters,
} from "@/lib/report-api";

/* ── 常量 ── */
const STATUS_OPTIONS = [
  { key: "all", label: "全部" },
  { key: "pending", label: "待处理" },
  { key: "in_review", label: "审核中" },
  { key: "action_taken", label: "已处理" },
  { key: "rejected", label: "已驳回" },
] as const;

const TYPE_OPTIONS = [
  { key: "all", label: "全部类型" },
  { key: "post", label: "帖子" },
  { key: "model", label: "模型" },
  { key: "dataset", label: "数据集" },
  { key: "tool", label: "工具" },
  { key: "skill", label: "Skill" },
  { key: "mcp", label: "MCP" },
  { key: "video", label: "视频" },
  { key: "service", label: "服务" },
  { key: "idea", label: "Idea" },
] as const;

const STATUS_COLOR: Record<string, { bg: string; fg: string; icon: typeof ShieldAlert }> = {
  pending: { bg: "#fef3c7", fg: "#92400e", icon: Clock },
  in_review: { bg: "#dbeafe", fg: "#1e40af", icon: Eye },
  action_taken: { bg: "#d1fae5", fg: "#065f46", icon: ShieldCheck },
  rejected: { bg: "#f3f4f6", fg: "#4b5563", icon: ShieldX },
};

const TYPE_LABEL: Record<string, string> = {
  post: "帖子",
  model: "模型",
  dataset: "数据集",
  tool: "工具",
  skill: "Skill",
  mcp: "MCP",
  video: "视频",
  service: "服务",
  idea: "Idea",
};

function formatTime(dateStr: string) {
  try {
    const d = new Date(dateStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return dateStr;
  }
}

/* ── 组件 Props ── */
interface ReportPanelProps {
  session: ReportSession;
}

export default function ReportPanel({ session }: ReportPanelProps) {
  /* ── 列表状态 ── */
  const [items, setItems] = useState<AbuseReportItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [queryInput, setQueryInput] = useState("");

  /* ── 选中项 & 操作状态 ── */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<"takedown" | "reply" | "resolve" | null>(null);
  const [actionText, setActionText] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) ?? null,
    [items, selectedId],
  );

  /* ── 拉取数据 ── */
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getReports(session, {
        page,
        pageSize: 20,
        status: statusFilter,
        targetType: typeFilter,
        query: query || undefined,
      });
      setItems(result.items);
      setTotal(result.total);
    } catch (e: any) {
      toast.error(e?.message || "加载举报列表失败");
    } finally {
      setLoading(false);
    }
  }, [session, page, statusFilter, typeFilter, query]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const reload = () => {
    fetchData();
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  /* ── 操作处理 ── */
  const handleResolve = async (action: "accept" | "dismiss" | "reviewing") => {
    if (!selected) return;
    if (action !== "reviewing" && !actionText.trim()) {
      toast("请填写处理说明");
      return;
    }
    setActionLoading(true);
    try {
      await resolveReport(session, selected.id, action, actionText.trim() || undefined);
      toast.success(
        action === "accept"
          ? "举报已接受，相关内容已处理"
          : action === "dismiss"
            ? "举报已驳回"
            : "已标记为审核中",
      );
      setActionMode(null);
      setActionText("");
      reload();
    } catch (e: any) {
      toast.error(e?.message || "操作失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleTakedown = async () => {
    if (!selected) return;
    const text = actionText.trim();
    if (!text) {
      toast("请填写下架原因");
      return;
    }
    setActionLoading(true);
    try {
      const res = await takedownContent(session, {
        sourceType: selected.targetType,
        sourceId: selected.targetId,
        reason: text,
        reportIds: [selected.id],
      });
      toast.success(
        `已下架。通知作者 ×${res.notifiedAuthor}，举报者 ×${res.notifiedReporters}`,
      );
      setActionMode(null);
      setActionText("");
      reload();
    } catch (e: any) {
      toast.error(e?.message || "下架失败");
    } finally {
      setActionLoading(false);
    }
  };

  const handleReply = async () => {
    if (!selected) return;
    const text = actionText.trim();
    if (!text) {
      toast("请填写回复内容");
      return;
    }
    setActionLoading(true);
    try {
      const res = await replyReporters(session, {
        sourceType: selected.targetType,
        sourceId: selected.targetId,
        message: text,
        reportIds: [selected.id],
        markStatus: "dismiss",
      });
      toast.success(`已回复举报者 ×${res.notified}`);
      setActionMode(null);
      setActionText("");
      reload();
    } catch (e: any) {
      toast.error(e?.message || "回复失败");
    } finally {
      setActionLoading(false);
    }
  };

  /* ── 渲染列表项 ── */
  const renderListItem = (item: AbuseReportItem) => {
    const isActive = selectedId === item.id;
    const sc = STATUS_COLOR[item.status] || STATUS_COLOR.pending;
    const StatusIcon = sc.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setSelectedId(item.id);
          setActionMode(null);
          setActionText("");
        }}
        className={`archive-thread-card ${isActive ? "archive-thread-card-active" : ""}`}
        style={{ textAlign: "left", width: "100%" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 4 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", marginBottom: 2 }}>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 999,
                  background: sc.bg,
                  color: sc.fg,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                }}
              >
                <StatusIcon style={{ width: 10, height: 10 }} />
                {STATUS_OPTIONS.find((s) => s.key === item.status)?.label || item.status}
              </span>
              <span
                style={{
                  fontSize: 10,
                  padding: "1px 6px",
                  borderRadius: 999,
                  background: "#f1f5f9",
                  color: "#475569",
                }}
              >
                {TYPE_LABEL[item.targetType] || item.targetType}
              </span>
            </div>
            <p className="thread-title" style={{ fontSize: 13 }}>
              {item.target?.title || item.targetId}
            </p>
          </div>
        </div>
        <p className="thread-preview" style={{ fontSize: 11, marginBottom: 2 }}>
          举报原因：{item.reason}
        </p>
        <p className="thread-meta" style={{ fontSize: 10 }}>
          {item.reporter?.nickname || item.reporter?.username || "匿名"} · {formatTime(item.createdAt)}
        </p>
      </button>
    );
  };

  /* ── 渲染详情 ── */
  const renderDetail = () => {
    if (!selected) {
      return (
        <div style={{ padding: 40, textAlign: "center", color: "#9ca3af" }}>
          <ShieldAlert style={{ width: 40, height: 40, margin: "0 auto 12px", opacity: 0.3 }} />
          <p>请从左侧选择一条举报记录</p>
        </div>
      );
    }

    const sc = STATUS_COLOR[selected.status] || STATUS_COLOR.pending;
    const StatusIcon = sc.icon;
    const isPending = selected.status === "pending" || selected.status === "in_review";

    return (
      <div style={{ display: "grid", gap: 14 }}>
        {/* 标题区 */}
        <div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
            <span
              style={{
                fontSize: 11,
                padding: "2px 8px",
                borderRadius: 999,
                background: sc.bg,
                color: sc.fg,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              <StatusIcon style={{ width: 12, height: 12 }} />
              {STATUS_OPTIONS.find((s) => s.key === selected.status)?.label || selected.status}
            </span>
            <span
              style={{
                fontSize: 11,
                padding: "2px 8px",
                borderRadius: 999,
                background: "#f1f5f9",
                color: "#475569",
              }}
            >
              {TYPE_LABEL[selected.targetType] || selected.targetType}
            </span>
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--foreground)", margin: 0 }}>
            {selected.target?.title || selected.targetId}
          </h3>
          {selected.target?.author && (
            <p style={{ fontSize: 12, color: "#6b7280", marginTop: 4 }}>
              内容作者：{selected.target.author.nickname || selected.target.author.username || "-"}
            </p>
          )}
        </div>

        {/* 举报信息卡 */}
        <div
          style={{
            padding: 14,
            borderRadius: 10,
            border: "1px solid #fecaca",
            background: "#fff7f7",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <AlertTriangle style={{ width: 14, height: 14, color: "#dc2626" }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: "#b91c1c" }}>举报信息</span>
          </div>
          <div style={{ display: "grid", gap: 6, fontSize: 12, lineHeight: 1.6 }}>
            <div>
              <span style={{ color: "#9ca3af" }}>举报原因：</span>
              <span style={{ color: "#7f1d1d", fontWeight: 600 }}>{selected.reason}</span>
            </div>
            {selected.detail && (
              <div>
                <span style={{ color: "#9ca3af" }}>补充说明：</span>
                <span style={{ color: "#7f1d1d" }}>{selected.detail}</span>
              </div>
            )}
            <div>
              <span style={{ color: "#9ca3af" }}>举报人：</span>
              <span style={{ color: "#374151" }}>
                {selected.reporter?.nickname || selected.reporter?.username || "匿名"}
              </span>
            </div>
            <div>
              <span style={{ color: "#9ca3af" }}>举报时间：</span>
              <span style={{ color: "#374151" }}>{formatTime(selected.createdAt)}</span>
            </div>
            {selected.handledAt && (
              <div>
                <span style={{ color: "#9ca3af" }}>处理时间：</span>
                <span style={{ color: "#374151" }}>{formatTime(selected.handledAt)}</span>
              </div>
            )}
            {selected.reviewer && (
              <div>
                <span style={{ color: "#9ca3af" }}>处理人：</span>
                <span style={{ color: "#374151" }}>
                  {selected.reviewer.nickname || selected.reviewer.username || "-"}
                </span>
              </div>
            )}
            {selected.resolutionNote && (
              <div>
                <span style={{ color: "#9ca3af" }}>处理备注：</span>
                <span style={{ color: "#374151" }}>{selected.resolutionNote}</span>
              </div>
            )}
          </div>
        </div>

        {/* 操作区 */}
        {isPending && (
          <>
            <div
              style={{
                borderTop: "1px solid #e5e7eb",
                paddingTop: 12,
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <Button
                variant="outline"
                size="sm"
                style={{
                  background: "#dc2626",
                  color: "#fff",
                  borderColor: "#dc2626",
                }}
                onClick={() => {
                  setActionMode("takedown");
                  setActionText("");
                }}
              >
                <ShieldX className="mr-1 h-3.5 w-3.5" />
                下架内容
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionMode("reply");
                  setActionText("");
                }}
              >
                <MessageSquare className="mr-1 h-3.5 w-3.5" />
                回复举报者
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleResolve("reviewing")}
                disabled={actionLoading}
              >
                <Eye className="mr-1 h-3.5 w-3.5" />
                标记审核中
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionMode("resolve");
                  setActionText("");
                }}
              >
                <XCircle className="mr-1 h-3.5 w-3.5" />
                驳回举报
              </Button>
            </div>

            {/* 操作表单 */}
            {actionMode && (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border:
                    actionMode === "takedown"
                      ? "1px solid #fca5a5"
                      : actionMode === "reply"
                        ? "1px solid #93c5fd"
                        : "1px solid #d1d5db",
                  background:
                    actionMode === "takedown"
                      ? "#fef2f2"
                      : actionMode === "reply"
                        ? "#eff6ff"
                        : "#f9fafb",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: actionMode === "takedown" ? "#b91c1c" : actionMode === "reply" ? "#1e40af" : "#374151" }}>
                  {actionMode === "takedown"
                    ? "下架内容 — 将通知作者并同步通知举报者"
                    : actionMode === "reply"
                      ? "回复举报者 — 仅发送站内信，不下架内容"
                      : "驳回举报 — 认为举报不成立"}
                </div>
                <textarea
                  value={actionText}
                  onChange={(e) => setActionText(e.target.value)}
                  rows={3}
                  placeholder={
                    actionMode === "takedown"
                      ? "请输入下架原因，如：违反社区公约、侵权、不实信息…"
                      : actionMode === "reply"
                        ? "请输入需发送给举报者的回复内容"
                        : "请输入驳回理由（选填）"
                  }
                  style={{
                    width: "100%",
                    padding: 10,
                    fontSize: 12,
                    borderRadius: 8,
                    border: "1px solid #d1d5db",
                    resize: "vertical",
                    fontFamily: "inherit",
                    boxSizing: "border-box",
                    lineHeight: 1.6,
                  }}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <Button
                    size="sm"
                    disabled={actionLoading}
                    style={{
                      background:
                        actionMode === "takedown"
                          ? "#dc2626"
                          : actionMode === "reply"
                            ? "#2563eb"
                            : "#6b7280",
                      color: "#fff",
                    }}
                    onClick={() => {
                      if (actionMode === "takedown") handleTakedown();
                      else if (actionMode === "reply") handleReply();
                      else handleResolve("dismiss");
                    }}
                  >
                    {actionLoading && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                    {actionMode === "takedown"
                      ? "确认下架"
                      : actionMode === "reply"
                        ? "发送回复"
                        : "确认驳回"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActionMode(null);
                      setActionText("");
                    }}
                  >
                    取消
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        {/* 已处理的举报显示结果 */}
        {!isPending && (
          <div
            style={{
              padding: 12,
              borderRadius: 8,
              background: selected.status === "action_taken" ? "#f0fdf4" : "#f9fafb",
              border: `1px solid ${selected.status === "action_taken" ? "#bbf7d0" : "#e5e7eb"}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
              <CheckCircle2
                style={{
                  width: 14,
                  height: 14,
                  color: selected.status === "action_taken" ? "#16a34a" : "#6b7280",
                }}
              />
              <span style={{ fontSize: 12, fontWeight: 600, color: selected.status === "action_taken" ? "#166534" : "#374151" }}>
                {selected.status === "action_taken" ? "已处理 — 内容已下架" : "已驳回 — 举报不成立"}
              </span>
            </div>
            {selected.resolutionNote && (
              <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>
                处理备注：{selected.resolutionNote}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  /* ── 主渲染 ── */
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 顶部筛选栏 */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {/* 状态筛选 */}
        <div style={{ display: "flex", gap: 3, padding: 3, background: "#f1f5f9", borderRadius: 999, flexWrap: "wrap" }}>
          {STATUS_OPTIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => {
                setStatusFilter(s.key);
                setPage(1);
                setSelectedId(null);
              }}
              style={{
                padding: "4px 12px",
                borderRadius: 999,
                border: "none",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: statusFilter === s.key ? 600 : 400,
                background: statusFilter === s.key ? "#fff" : "transparent",
                color: statusFilter === s.key ? "#1e293b" : "#64748b",
                boxShadow: statusFilter === s.key ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                transition: "all 0.15s",
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* 类型筛选 */}
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
            setSelectedId(null);
          }}
          style={{
            padding: "5px 10px",
            fontSize: 11,
            border: "1px solid #e2e8f0",
            borderRadius: 6,
            background: "#fff",
            color: "#374151",
            cursor: "pointer",
          }}
        >
          {TYPE_OPTIONS.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>

        {/* 搜索 */}
        <div style={{ display: "flex", gap: 4, marginLeft: 4 }}>
          <input
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setQuery(queryInput.trim());
                setPage(1);
              }
            }}
            placeholder="搜索举报原因 / ID"
            style={{
              padding: "5px 10px",
              fontSize: 11,
              border: "1px solid #e2e8f0",
              borderRadius: 6,
              minWidth: 160,
            }}
          />
          <Button
            variant="outline"
            size="sm"
            style={{ height: 28, fontSize: 11 }}
            onClick={() => {
              setQuery(queryInput.trim());
              setPage(1);
            }}
          >
            <Search className="h-3 w-3" />
          </Button>
        </div>

        <Button
          variant="outline"
          size="sm"
          style={{ height: 28, fontSize: 11, marginLeft: "auto" }}
          onClick={reload}
        >
          <RefreshCw className={`mr-1 h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          刷新
        </Button>
      </div>

      {/* 主体：左列表 + 右详情 */}
      <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        {/* 左侧列表 */}
        <section className="archive-panel overflow-hidden">
          <div className="archive-panel-head border-b border-black/8 px-5 pt-5 dark:border-white/8">
            <div>
              <p className="section-eyebrow">举报列表</p>
              <h3 className="section-title">
                共 {total} 条{statusFilter !== "all" ? ` · ${STATUS_OPTIONS.find((s) => s.key === statusFilter)?.label}` : ""}
              </h3>
            </div>
            <ShieldAlert className="h-5 w-5 text-red-500" />
          </div>
          <ScrollArea className="h-[37rem] px-3">
            {loading ? (
              <div style={{ padding: 40, textAlign: "center", color: "#9ca3af" }}>
                <Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin" />
                <p style={{ fontSize: 12 }}>加载中...</p>
              </div>
            ) : items.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "#9ca3af" }}>
                <ShieldCheck className="mx-auto mb-2 h-8 w-8" style={{ opacity: 0.3 }} />
                <p style={{ fontSize: 12 }}>暂无举报记录</p>
              </div>
            ) : (
              <div className="space-y-2 py-3">
                {items.map(renderListItem)}
              </div>
            )}
          </ScrollArea>
          {/* 分页 */}
          {totalPages > 1 && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                gap: 8,
                padding: "10px 0",
                borderTop: "1px solid #e5e7eb",
              }}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ fontSize: 11, height: 26 }}
              >
                上一页
              </Button>
              <span style={{ fontSize: 11, color: "#6b7280" }}>
                {page} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                style={{ fontSize: 11, height: 26 }}
              >
                下一页
              </Button>
            </div>
          )}
        </section>

        {/* 右侧详情 */}
        <section className="archive-panel p-6">{renderDetail()}</section>
      </div>
    </div>
  );
}
