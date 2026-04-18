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

function slugifyHeading(text: string): string {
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

// Heading ids + code-block highlighting
marked.use({
  renderer: {
    heading(text: string, level: number) {
      const rawText = text || ''
      const id = `heading-${level}-${slugifyHeading(rawText)}`
      return `<h${level} id="${id}" data-heading-id="${id}">${rawText}</h${level}>`
    },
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
  const html = marked.parse(md || '') as string
  const withMath = renderMathBlocks(html)
  return DOMPurify.sanitize(withMath, { ADD_TAGS: ['svg', 'math', 'annotation', 'semantics'], ADD_ATTR: ['xmlns', 'target'] })
}
