import { ref, watch, type Ref } from 'vue'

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
