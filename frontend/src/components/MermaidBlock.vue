<!-- 中文：Mermaid 图表渲染块。将 Markdown 中的代码片段渲染为流程图/时序图等。 -->
<template>
  <div class="mermaid-block">
    <div v-if="error" class="mermaid-block-error">
      <div class="mermaid-block-error-title">Mermaid 渲染失败</div>
      <pre class="mermaid-block-error-source">{{ code }}</pre>
      <div class="mermaid-block-error-msg">{{ error }}</div>
    </div>
    <div v-else-if="!svg" class="mermaid-block-loading">渲染图示中…</div>
    <div v-else class="mermaid-block-svg" v-html="svg"></div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

const props = defineProps<{ code: string }>()

const svg = ref('')
const error = ref('')

let mermaidPromise: Promise<typeof import('mermaid').default> | null = null
async function getMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => {
      const mermaid = mod.default
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'default',
        fontFamily: 'inherit'
      })
      return mermaid
    })
  }
  return mermaidPromise
}

let renderSeq = 0
async function render() {
  svg.value = ''
  error.value = ''
  const source = (props.code || '').trim()
  if (!source) return
  try {
    const mermaid = await getMermaid()
    const id = `mermaid-svg-${Date.now()}-${++renderSeq}`
    const result = await mermaid.render(id, source)
    svg.value = result.svg
  } catch (err: any) {
    error.value = String(err?.message || err || '未知错误').slice(0, 200)
  }
}

onMounted(render)
watch(() => props.code, render)
</script>

<style scoped>
.mermaid-block {
  margin: 12px 0;
  padding: 10px;
  border-radius: 8px;
  background: var(--bg2, rgba(140, 140, 160, 0.06));
  border: 1px solid var(--bd1, rgba(140, 140, 160, 0.18));
}
.mermaid-block-svg {
  display: flex;
  justify-content: center;
  overflow-x: auto;
}
.mermaid-block-svg :deep(svg) {
  max-width: 100%;
  height: auto;
}
.mermaid-block-loading {
  font-size: 12px;
  color: var(--tx3, rgba(140, 140, 160, 0.7));
  padding: 16px;
  text-align: center;
}
.mermaid-block-error {
  font-size: 12px;
  color: #b91c1c;
}
.mermaid-block-error-title {
  font-weight: 600;
  margin-bottom: 6px;
}
.mermaid-block-error-source {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  background: rgba(185, 28, 28, 0.06);
  padding: 6px 8px;
  border-radius: 4px;
  white-space: pre-wrap;
  margin: 4px 0;
  color: #7f1d1d;
}
.mermaid-block-error-msg {
  margin-top: 6px;
  opacity: 0.8;
}
</style>
