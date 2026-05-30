<!-- 中文：卡皮巴拉吉祥物 AI 助手浮窗。提供全站可用的 AI 对话入口。 -->
<template>
  <!-- 右下角水豚图标（始终可见） -->
  <div class="capy-shell" :class="{ 'menu-open': menuOpen }">
    <button
      class="capy-mascot-btn"
      :title="'打开学习助手'"
      @click="onMascotClick"
    >
      <img
        class="capy-mascot-img"
        src="/capybara-mascot.png"
        alt="kapibala"
        @error="onImageError"
      />
      <span class="capy-mascot-fallback" :style="{ display: imageBroken ? 'inline-block' : 'none' }">🦫</span>
      <span class="capy-mascot-pulse"></span>
    </button>

    <!-- 菜单（点击展开） -->
    <div v-if="menuOpen" class="capy-menu">
      <button class="capy-menu-item" @click="onSelect('editor')">
        <span class="capy-menu-icon">💻</span>
        <span class="capy-menu-text">
          <strong>打开编辑器</strong>
          <small>{{ editorOpen ? '已经打开，再点回到编辑器' : '在右侧打开多语言代码编辑器，可写代码、运行、看效果' }}</small>
        </span>
      </button>
      <button class="capy-menu-item" @click="onSelect('ask')">
        <span class="capy-menu-icon">💬</span>
        <span class="capy-menu-text">
          <strong>问问题</strong>
          <small>{{ assistantOpen ? '学习助手栏已打开' : '唤出右侧学习助手栏，就本节内容向 AI 提问' }}</small>
        </span>
      </button>
      <button class="capy-menu-item" @click="onSelect('gen-code')">
        <span class="capy-menu-icon">✨</span>
        <span class="capy-menu-text">
          <strong>生成代码到编辑器</strong>
          <small>让 AI 围绕本节主题生成示例 / 起手代码并装到编辑器</small>
        </span>
      </button>
      <button class="capy-menu-item" @click="menuOpen = false">
        <span class="capy-menu-icon">×</span>
        <span class="capy-menu-text"><strong>取消</strong></span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { AiApi } from '@/api/endpoints'

const props = defineProps<{
  editorOpen: boolean
  assistantOpen?: boolean
  nodeTitle?: string
  nodeContext?: string
}>()

const emit = defineEmits<{
  (e: 'open-editor'): void
  (e: 'open-ask'): void
  (e: 'generate-code-to-editor', payload: { language: string; files: Array<{ filename: string; content: string }> }): void
}>()

const menuOpen = ref(false)
const imageBroken = ref(false)

function onImageError() { imageBroken.value = true }

function onMascotClick() {
  menuOpen.value = !menuOpen.value
}

function onSelect(action: 'editor' | 'ask' | 'gen-code') {
  menuOpen.value = false
  if (action === 'editor') {
    emit('open-editor')
  } else if (action === 'ask') {
    emit('open-ask')
  } else if (action === 'gen-code') {
    generateCodeForCurrentNode().catch(() => undefined)
  }
}

async function generateCodeForCurrentNode() {
  try {
    const systemPrompt = [
      '你是 Kapibala 代码示例生成助手。基于一个学习节点的内容，给出一份可以让学习者直接运行的最小可用代码示例。',
      '',
      '只输出 JSON：',
      '{"language":"python|javascript|html|sql|cpp|...","files":[{"filename":"main.py","content":"..."}]}',
      '',
      '规则：',
      '- language 必须是该节点最贴切的编程语言',
      '- files 数组通常 1-3 个文件；含 `# TODO` / `// TODO` 注释，让学习者可以接着写',
      '- 代码体量适中（30-80 行），有清晰中文注释',
      '- 不要使用第三方库依赖（除非 python 数据分析允许 numpy/pandas）',
      '- 不要交互式输入（input/readline）'
    ].join('\n')
    const userMsg = [
      props.nodeTitle ? `节点标题：${props.nodeTitle}` : '',
      props.nodeContext ? `节点摘要：\n${props.nodeContext.slice(0, 2000)}` : ''
    ].filter(Boolean).join('\n\n')
    const res = await AiApi.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMsg || '请生成一份示例代码' }
    ], undefined, 'chat')
    const text = res?.text || ''
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
    const candidate = (fence ? fence[1] : text).trim()
    let parsed: any
    try { parsed = JSON.parse(candidate) } catch {
      const s = candidate.indexOf('{'); const e = candidate.lastIndexOf('}')
      if (s >= 0 && e > s) { try { parsed = JSON.parse(candidate.slice(s, e + 1)) } catch { /* ignore */ } }
    }
    if (!parsed || !Array.isArray(parsed.files) || !parsed.files.length) return
    const files = parsed.files
      .filter((f: any) => f && typeof f.filename === 'string' && typeof f.content === 'string')
      .slice(0, 5)
      .map((f: any) => ({ filename: String(f.filename).slice(0, 120), content: String(f.content) }))
    if (!files.length) return
    emit('generate-code-to-editor', { language: String(parsed.language || 'python'), files })
  } catch { /* swallow */ }
}

defineExpose({
  openMenu() { menuOpen.value = true },
  closeAll() { menuOpen.value = false }
})
</script>

<style scoped>
/* 主题感知：所有面板都使用 CSS 变量；按钮颜色随 --amber/--al 自动适配 */
.capy-shell {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 999;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.capy-mascot-btn {
  position: relative;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--amber) 0%, var(--al) 100%);
  border: none;
  cursor: pointer;
  box-shadow: var(--overlay-shadow, 0 8px 24px rgba(0,0,0,0.32));
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.18s ease;
  animation: capy-idle 4s ease-in-out infinite;
}
.capy-mascot-btn:hover { transform: translateY(-2px) scale(1.03); }
.capy-shell.menu-open .capy-mascot-btn { animation-play-state: paused; }
@keyframes capy-idle {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-3px); }
}
.capy-mascot-img { width: 38px; height: 38px; object-fit: contain; }
.capy-mascot-fallback { font-size: 30px; line-height: 1; color: var(--primary-contrast, #fff); }
.capy-mascot-pulse {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2px solid var(--amber);
  opacity: 0;
  animation: capy-pulse 2.4s ease-out infinite;
}
@keyframes capy-pulse {
  0% { opacity: 0.5; transform: scale(0.9); }
  100% { opacity: 0; transform: scale(1.5); }
}

.capy-menu {
  width: 260px;
  background: var(--s1);
  border: 0.5px solid var(--bd);
  border-radius: 12px;
  padding: 6px;
  box-shadow: var(--overlay-shadow, 0 16px 40px rgba(0,0,0,0.32));
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: capy-menu-in 0.18s ease-out;
}
@keyframes capy-menu-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
.capy-menu-item {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 9px 10px;
  border-radius: 8px;
  background: transparent;
  border: none;
  cursor: pointer;
  text-align: left;
  color: var(--tx);
  transition: background 0.15s;
}
.capy-menu-item:hover { background: var(--ad); }
.capy-menu-icon { font-size: 20px; flex: none; line-height: 1.3; color: var(--tx2); }
.capy-menu-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.capy-menu-text strong { font-size: 13px; color: var(--tx); font-weight: 600; }
.capy-menu-text small { font-size: 11px; color: var(--tx3); line-height: 1.5; }
</style>
