import { useEffect, useMemo, useState } from "react";
import { renderMarkdown } from "@/lib/render-markdown";
import "./LivePreview.css";

/**
 * "审核预览 = 前台发布页" 统一渲染组件。
 *
 * 使用与 frontend/src/utils/markdown.ts 完全一致的管线
 * (marked GFM + highlight.js + KaTeX + DOMPurify + heading-id)，
 * 并复用 .pd-body / .md-body 的样式变量（见 LivePreview.css）。
 *
 * 同时承担两件事：
 * 1. 只要上游传入 `item`（含 contentMarkdown / contentHtml / cover / tags / author 等完整字段），
 *    就不会再去发请求，直接渲染（供 ContentReview 用）；
 * 2. 如果上游只给了 `kind + id + session + fetcher`，组件自身会去 admin detail 接口拉完整 body，
 *    避免 list serializer 丢掉 content 字段导致空白。
 */

export type LivePreviewItem = {
  id: string;
  title?: string;
  excerpt?: string;
  tags?: string[] | string;
  cover?: string;
  coverUrl?: string;
  thumbnail?: string;
  videoUrl?: string;
  playUrl?: string;
  mediaUrl?: string;
  type?: string;
  category?: string;
  contentMarkdown?: string;
  contentHtml?: string;
  content?: string;
  body?: string;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  author?: { nickname?: string; username?: string; avatar?: string | null } | null;
  owner?: { nickname?: string; username?: string; avatar?: string | null } | null;
  views?: number;
  likes?: number;
  viewsCount?: number;
  likesCount?: number;
  commentsCount?: number;
};

function formatTime(value?: string | Date | null) {
  if (!value) return "-";
  try {
    const d = typeof value === "string" ? new Date(value) : value;
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString("zh-CN", { hour12: false });
  } catch {
    return "-";
  }
}

function toTagList(tags: LivePreviewItem["tags"]): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.filter(Boolean).map(String);
  return String(tags)
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

type DetailFetcher = (id: string) => Promise<{ item: LivePreviewItem }>;

type Props = {
  /** 已拿到完整 item 时直接传入，会跳过 detail 请求 */
  item?: LivePreviewItem | null;
  /** 只有 id 时提供 fetcher，组件会自动拉完整正文 */
  fetchDetail?: DetailFetcher;
  /** 使用 fetchDetail 时必填：目标 id */
  itemId?: string;
  /** 没有内容时的占位文字 */
  emptyText?: string;
};

export function LivePreview({ item: initialItem, fetchDetail, itemId, emptyText = "暂无正文，请检查是否为纯附件或外链类型" }: Props) {
  const [item, setItem] = useState<LivePreviewItem | null>(initialItem || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");

  // 上游 item 变化时同步
  useEffect(() => {
    setItem(initialItem || null);
  }, [initialItem]);

  // 需要懒加载详情：contentMarkdown / contentHtml 都没有且有 fetcher
  useEffect(() => {
    const targetId = itemId || initialItem?.id;
    if (!fetchDetail || !targetId) return;
    const already = initialItem?.contentMarkdown || initialItem?.contentHtml;
    if (already) return;

    let cancelled = false;
    setLoading(true);
    setError("");
    fetchDetail(targetId)
      .then((res) => {
        if (cancelled) return;
        setItem((prev) => ({ ...(prev || {}), ...(res?.item || {}) }));
      })
      .catch((e: any) => {
        if (cancelled) return;
        setError(e?.message || "加载完整正文失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchDetail, itemId, initialItem?.id, initialItem?.contentMarkdown, initialItem?.contentHtml]);

  const html = useMemo(() => {
    if (!item) return "";
    // 优先按 Markdown 渲染以保证管线与前台一致；
    // 只有没有 markdown 时才回退到服务端渲染好的 HTML。
    const md = item.contentMarkdown || item.content || item.body || "";
    if (md) return renderMarkdown(md);
    if (item.contentHtml) return item.contentHtml;
    return "";
  }, [item]);

  const cover = item?.cover || item?.coverUrl || item?.thumbnail || "";
  const video = item?.videoUrl || item?.playUrl || item?.mediaUrl || "";
  const isVideo = item?.type === "video" || !!video;
  const author = item?.author || item?.owner || null;
  const tagList = toTagList(item?.tags);
  const authorName = author?.nickname || author?.username || "-";

  if (!item) {
    return (
      <div className="lp-frame">
        <div className="lp-frame-empty">请选择一条内容进行预览</div>
      </div>
    );
  }

  return (
    <div className="lp-frame">
      <div className="lp-frame-header">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="lp-frame-title">{item.title || "无标题"}</div>
          <div className="lp-frame-meta">
            {authorName} · 发布于 {formatTime(item.publishedAt || item.createdAt)}
            {item.updatedAt ? ` · 更新于 ${formatTime(item.updatedAt)}` : ""}
          </div>
          {tagList.length > 0 && (
            <div className="lp-frame-tagrow">
              {tagList.slice(0, 12).map((tag) => (
                <span className="lp-frame-tag" key={tag}>#{tag}</span>
              ))}
            </div>
          )}
        </div>
      </div>

      {loading && <div className="lp-frame-loading">正在加载完整正文...</div>}
      {error && <div className="lp-frame-error">{error}</div>}

      {cover && <img className="lp-frame-cover" src={cover} alt="封面" />}

      {isVideo && video && (
        <video src={video} controls style={{ width: "100%", maxHeight: 360, borderRadius: 8, background: "#000", marginBottom: 16 }} />
      )}

      {html ? (
        <div className="lp-host" dangerouslySetInnerHTML={{ __html: html }} />
      ) : !loading ? (
        <div className="lp-frame-empty">{emptyText}</div>
      ) : null}
    </div>
  );
}

export default LivePreview;
