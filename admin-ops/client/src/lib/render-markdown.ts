/**
 * 管理后台 Markdown 渲染管线 — 必须与 frontend/src/utils/markdown.ts 保持一致，
 * 以保证"审核预览"与"前台发布页"视觉输出完全相同。
 *
 * 同步要点：marked GFM/breaks、highlight.js 代码高亮、KaTeX 行内/块级公式、DOMPurify XSS 过滤、heading id 注入。
 */
import { marked } from "marked";
import DOMPurify from "dompurify";
import hljs from "highlight.js";
import katex from "katex";
import "highlight.js/styles/atom-one-dark.css";
import "katex/dist/katex.min.css";

marked.setOptions({
  breaks: true,
  gfm: true,
});

export function slugifyHeading(text: string): string {
  return (
    (text || "")
      .toLowerCase()
      .trim()
      .replace(/<[^>]+>/g, "")
      .replace(/&[^;]+;/g, "-")
      .replace(/[^\w一-龥-\s]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

function stripHtmlTags(text: string): string {
  return (text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLooseHeadingTags(md: string): string {
  return (md || "")
    .replace(
      /^\s*<h([1-3])(\b[^>]*)>(.*?)<h\1>\s*$/gim,
      (_m, level, attrs = "", inner = "") => `<h${level}${attrs}>${inner}</h${level}>`,
    )
    .replace(
      /^\s*<h([1-3])(\b[^>]*)>([^<\n]+)\s*$/gim,
      (_m, level, attrs = "", inner = "") => `<h${level}${attrs}>${inner.trim()}</h${level}>`,
    );
}

function injectHeadingIds(html: string): string {
  return (html || "").replace(
    /<h([1-3])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (_m, level, attrs = "", inner = "") => {
      const existingId = attrs.match(/\sid\s*=\s*["']([^"']+)["']/i)?.[1];
      const text = stripHtmlTags(inner);
      const id = existingId || `heading-${level}-${slugifyHeading(text)}`;
      const attrsWithoutHeadingId = attrs.replace(/\sdata-heading-id\s*=\s*["'][^"']*["']/gi, "");
      const attrsWithId = existingId
        ? attrsWithoutHeadingId
        : `${attrsWithoutHeadingId} id="${id}"`;
      return `<h${level}${attrsWithId} data-heading-id="${id}">${inner}</h${level}>`;
    },
  );
}

marked.use({
  renderer: {
    code(code: string, info: string | undefined) {
      const lang = (info || "").trim().split(/\s+/)[0];
      if (lang && hljs.getLanguage(lang)) {
        try {
          const html = hljs.highlight(code, { language: lang }).value;
          return `<pre><code class="hljs language-${lang}">${html}</code></pre>`;
        } catch {
          /* noop */
        }
      }
      return `<pre><code class="hljs">${hljs.highlightAuto(code).value}</code></pre>`;
    },
  } as unknown as Parameters<typeof marked.use>[0]["renderer"],
});

function renderMathBlocks(input: string): string {
  return input
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => {
      try {
        return katex.renderToString(expr, { displayMode: true });
      } catch {
        return _m;
      }
    })
    .replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_m, p, expr) => {
      try {
        return p + katex.renderToString(expr, { displayMode: false });
      } catch {
        return _m;
      }
    });
}

export function renderMarkdown(md: string): string {
  const normalized = normalizeLooseHeadingTags(md || "");
  const html = marked.parse(normalized) as string;
  const withHeadingIds = injectHeadingIds(html);
  const withMath = renderMathBlocks(withHeadingIds);
  return DOMPurify.sanitize(withMath, {
    ADD_TAGS: ["svg", "math", "annotation", "semantics"],
    ADD_ATTR: ["xmlns", "target", "id", "data-heading-id"],
  });
}
