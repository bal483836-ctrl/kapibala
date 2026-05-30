import { ref, watch, type Ref } from 'vue'

// 中文摘要：懒加载 Markdown 渲染。监听 source 变化，按需动态 import 渲染器，输出 html 与 loading 状态。
export function useLazyMarkdown(source: Ref<string>, options?: { immediate?: boolean }) {
  const html = ref('')
  const loading = ref(false)
  let renderToken = 0

  async function renderNow() {
    const token = ++renderToken
    loading.value = true
    try {
      const { renderMarkdown } = await import('@/utils/markdown')
      const rendered = renderMarkdown(source.value || '')
      if (token === renderToken) html.value = rendered
    } finally {
      if (token === renderToken) loading.value = false
    }
  }

  watch(source, () => {
    void renderNow()
  }, { immediate: options?.immediate ?? true })

  return {
    html,
    loading,
    renderNow
  }
}
