<!-- 中文：通用 Markdown 渲染组件。封装懒加载与代码高亮等渲染细节。 -->
<template>
  <div class="md-text" v-html="rendered"></div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { renderMarkdown } from '@/utils/markdown'

const props = defineProps<{ markdown: string }>()
const rendered = computed(() => renderMarkdown(props.markdown || ''))
</script>

<style scoped>
.md-text {
  font-size: 14px;
  color: var(--tx2);
  line-height: 1.85;
}
.md-text :deep(p) { margin: 0 0 10px; }
.md-text :deep(p:last-child) { margin-bottom: 0; }
.md-text :deep(strong) { color: var(--tx1); font-weight: 600; }
.md-text :deep(em) { font-style: italic; }
.md-text :deep(code) {
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
  font-size: 12.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg3, rgba(120, 120, 140, 0.12));
  color: var(--tx1);
}
.md-text :deep(blockquote) {
  margin: 8px 0;
  padding: 6px 12px;
  border-left: 3px solid var(--brand, #6366f1);
  background: rgba(99, 102, 241, 0.06);
  color: var(--tx2);
  border-radius: 4px;
}
.md-text :deep(ul),
.md-text :deep(ol) {
  margin: 6px 0 10px;
  padding-left: 22px;
}
.md-text :deep(li) { margin: 4px 0; }
.md-text :deep(table) {
  margin: 10px 0;
  border-collapse: collapse;
  font-size: 13px;
  width: 100%;
}
.md-text :deep(th),
.md-text :deep(td) {
  border: 1px solid var(--bd1, rgba(140, 140, 160, 0.2));
  padding: 6px 10px;
}
.md-text :deep(th) {
  background: var(--bg2, rgba(140, 140, 160, 0.08));
  font-weight: 600;
  color: var(--tx1);
}
.md-text :deep(a) { color: var(--brand, #6366f1); text-decoration: none; }
.md-text :deep(a:hover) { text-decoration: underline; }
.md-text :deep(h1),
.md-text :deep(h2),
.md-text :deep(h3),
.md-text :deep(h4) {
  margin: 14px 0 8px;
  color: var(--tx1);
  font-weight: 600;
}
.md-text :deep(h4) { font-size: 14px; }
.md-text :deep(h3) { font-size: 15px; }
.md-text :deep(h2) { font-size: 16px; }
.md-text :deep(h1) { font-size: 17px; }
.md-text :deep(.katex) { font-size: 1em; }
.md-text :deep(.katex-display) { margin: 10px 0; overflow-x: auto; overflow-y: hidden; }
</style>
