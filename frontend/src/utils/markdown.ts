import { marked } from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js'
import katex from 'katex'
import 'highlight.js/styles/atom-one-dark.css'
import 'katex/dist/katex.min.css'

marked.setOptions({
  breaks: true,
  gfm: true
})

export function slugifyHeading(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/<[^>]+>/g, '')
    .replace(/&[^;]+;/g, '-')
    .replace(/[^\w\u4e00-\u9fa5-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section'
}

function stripHtmlTags(text: string): string {
  return (text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeLooseHeadingTags(md: string): string {
  return (md || '')
    .replace(
      /^\s*<h([1-3])(\b[^>]*)>(.*?)<h\1>\s*$/gim,
      (_match, level, attrs = '', inner = '') => `<h${level}${attrs}>${inner}</h${level}>`
    )
    .replace(
      /^\s*<h([1-3])(\b[^>]*)>([^<\n]+)\s*$/gim,
      (_match, level, attrs = '', inner = '') => `<h${level}${attrs}>${inner.trim()}</h${level}>`
    )
}

function injectHeadingIds(html: string): string {
  return (html || '').replace(/<h([1-3])([^>]*)>([\s\S]*?)<\/h\1>/gi, (_match, level, attrs = '', inner = '') => {
    const existingId = attrs.match(/\sid\s*=\s*["']([^"']+)["']/i)?.[1]
    const text = stripHtmlTags(inner)
    const id = existingId || `heading-${level}-${slugifyHeading(text)}`
    const attrsWithoutHeadingId = attrs.replace(/\sdata-heading-id\s*=\s*["'][^"']*["']/gi, '')
    const attrsWithId = existingId
      ? attrsWithoutHeadingId
      : `${attrsWithoutHeadingId} id="${id}"`
    return `<h${level}${attrsWithId} data-heading-id="${id}">${inner}</h${level}>`
  })
}

// Code-block highlighting
marked.use({
  renderer: {
    code(code: string, info: string | undefined) {
      const lang = (info || '').trim().split(/\s+/)[0]
      if (lang && hljs.getLanguage(lang)) {
        try {
          const html = hljs.highlight(code, { language: lang }).value
          return `<pre><code class="hljs language-${lang}">${html}</code></pre>`
        } catch { /* noop */ }
      }
      return `<pre><code class="hljs">${hljs.highlightAuto(code).value}</code></pre>`
    }
  } as unknown as Parameters<typeof marked.use>[0]['renderer']
})

// Inline & display LaTeX via KaTeX
function renderMathBlocks(input: string): string {
  return input
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
      try { return katex.renderToString(expr, { displayMode: true }) } catch { return _ }
    })
    .replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_, p, expr) => {
      try { return p + katex.renderToString(expr, { displayMode: false }) } catch { return _ }
    })
}

export function renderMarkdown(md: string): string {
  const normalized = normalizeLooseHeadingTags(md || '')
  const html = marked.parse(normalized) as string
  const withHeadingIds = injectHeadingIds(html)
  const withMath = renderMathBlocks(withHeadingIds)
  return DOMPurify.sanitize(withMath, {
    ADD_TAGS: ['svg', 'math', 'annotation', 'semantics'],
    ADD_ATTR: ['xmlns', 'target', 'id', 'data-heading-id']
  })
}
