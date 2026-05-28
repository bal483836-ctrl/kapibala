<template>
  <!-- 右下角水豚图标（始终可见） -->
  <div class="capy-shell" :class="{ 'menu-open': menuOpen, 'chat-open': chatOpen }">
    <button
      class="capy-mascot-btn"
      :title="chatOpen ? '继续对话' : '打开学习助手'"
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

    <!-- 菜单（首次点击展开） -->
    <div v-if="menuOpen && !chatOpen" class="capy-menu">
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
          <small>就本节内容向 AI 发问，会拿到本节学习上下文</small>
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

    <!-- 对话框（问问题模式） -->
    <div v-if="chatOpen" class="capy-chat">
      <div class="capy-chat-head">
        <div class="capy-chat-title">🦫 学习助手</div>
        <button class="capy-chat-close" @click="chatOpen = false">×</button>
      </div>
      <div ref="chatLogEl" class="capy-chat-log">
        <div v-if="!chatHistory.length && !chatLoading" class="capy-chat-empty">
          就本节内容问我吧——比如「这段代码怎么改更高效」「这个概念能再举个例子吗」「下一步该看什么」。
        </div>
        <div v-for="(m, i) in chatHistory" :key="i" class="capy-chat-msg" :class="m.role">
          <div class="capy-chat-bubble">
            <MarkdownText v-if="m.role === 'assistant'" :markdown="m.content" />
            <template v-else>{{ m.content }}</template>
          </div>
        </div>
        <div v-if="chatLoading" class="capy-chat-msg assistant">
          <div class="capy-chat-bubble capy-chat-loading"><span></span><span></span><span></span></div>
        </div>
      </div>
      <form class="capy-chat-input" @submit.prevent="submitChat">
        <textarea
          v-model="chatDraft"
          class="capy-chat-textarea"
          rows="2"
          placeholder="发给水豚学习助手…（Shift+Enter 换行，Enter 发送）"
          :disabled="chatLoading"
          @keydown.enter.exact.prevent="submitChat"
        ></textarea>
        <button class="capy-chat-send" :disabled="chatLoading || !chatDraft.trim()" type="submit">↑</button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { AiApi } from '@/api/endpoints'
import MarkdownText from '@/components/MarkdownText.vue'

const props = defineProps<{
  editorOpen: boolean
  nodeTitle?: string
  nodeContext?: string
}>()

const emit = defineEmits<{
  (e: 'open-editor'): void
  (e: 'generate-code-to-editor', payload: { language: string; files: Array<{ filename: string; content: string }> }): void
}>()

const menuOpen = ref(false)
const chatOpen = ref(false)
const imageBroken = ref(false)
const chatDraft = ref('')
const chatLoading = ref(false)
const chatHistory = ref<Array<{ role: 'user' | 'assistant'; content: string }>>([])
const chatLogEl = ref<HTMLElement | null>(null)

function onImageError() { imageBroken.value = true }

function onMascotClick() {
  if (chatOpen.value) {
    // 已展开对话：再点收起回菜单
    chatOpen.value = false
    return
  }
  menuOpen.value = !menuOpen.value
}

function onSelect(action: 'editor' | 'ask' | 'gen-code') {
  menuOpen.value = false
  if (action === 'editor') {
    emit('open-editor')
  } else if (action === 'ask') {
    chatOpen.value = true
    nextTick(() => chatLogEl.value?.scrollTo({ top: 99999 }))
  } else if (action === 'gen-code') {
    generateCodeForCurrentNode().catch(() => undefined)
  }
}

async function submitChat() {
  const text = chatDraft.value.trim()
  if (!text || chatLoading.value) return
  chatHistory.value = [...chatHistory.value, { role: 'user', content: text }]
  chatDraft.value = ''
  chatLoading.value = true
  await nextTick()
  chatLogEl.value?.scrollTo({ top: 99999, behavior: 'smooth' })
  try {
    const systemPrompt = [
      '你是 Kapibala 学习助手「水豚」。用户正在学习一个具体节点，请根据节点上下文给出贴合该主题的中文回答。',
      props.nodeTitle ? `当前节点：${props.nodeTitle}` : '',
      props.nodeContext ? `节点摘要：${props.nodeContext.slice(0, 1500)}` : '',
      '',
      '输出要求：',
      '- 使用 GFM Markdown（粗体、列表、行内代码、必要时三反引号代码块）',
      '- 直接回答，不要寒暄；尽量贴合用户当前学习的节点',
      '- 字数 100-400 字；问题需要展开时可以适度拉长'
    ].filter(Boolean).join('\n')
    const res = await AiApi.chat([
      { role: 'system', content: systemPrompt },
      ...chatHistory.value.map((m) => ({ role: m.role as any, content: m.content }))
    ], undefined, 'chat')
    chatHistory.value = [...chatHistory.value, { role: 'assistant', content: String(res?.text || '（空回复）') }]
  } catch (err: any) {
    chatHistory.value = [...chatHistory.value, { role: 'assistant', content: `**抱歉**：${err?.message || '请求失败'}` }]
  } finally {
    chatLoading.value = false
    await nextTick()
    chatLogEl.value?.scrollTo({ top: 99999, behavior: 'smooth' })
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
    if (!parsed || !Array.isArray(parsed.files) || !parsed.files.length) {
      chatOpen.value = true
      chatHistory.value = [...chatHistory.value, { role: 'assistant', content: `生成失败，原始输出：\n\n${text.slice(0, 800)}` }]
      return
    }
    const files = parsed.files
      .filter((f: any) => f && typeof f.filename === 'string' && typeof f.content === 'string')
      .slice(0, 5)
      .map((f: any) => ({ filename: String(f.filename).slice(0, 120), content: String(f.content) }))
    if (!files.length) return
    emit('generate-code-to-editor', { language: String(parsed.language || 'python'), files })
  } catch (err: any) {
    chatOpen.value = true
    chatHistory.value = [...chatHistory.value, { role: 'assistant', content: `**生成失败**：${err?.message || '未知错误'}` }]
  }
}

defineExpose({
  openMenu() { menuOpen.value = true },
  closeAll() { menuOpen.value = false; chatOpen.value = false }
})
</script>

<style scoped>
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
  background: linear-gradient(135deg, #d4844a 0%, #e29469 100%);
  border: none;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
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
.capy-mascot-fallback { font-size: 30px; line-height: 1; }
.capy-mascot-pulse {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2px solid var(--al, #d4844a);
  opacity: 0;
  animation: capy-pulse 2.4s ease-out infinite;
}
@keyframes capy-pulse {
  0% { opacity: 0.5; transform: scale(0.9); }
  100% { opacity: 0; transform: scale(1.5); }
}

.capy-menu {
  width: 260px;
  background: #1a1d27;
  border: 0.5px solid rgba(255,255,255,0.10);
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 16px 40px rgba(0,0,0,0.32);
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
  color: #fff;
  transition: background 0.15s;
}
.capy-menu-item:hover { background: rgba(212, 132, 74, 0.12); }
.capy-menu-icon { font-size: 20px; flex: none; line-height: 1.3; }
.capy-menu-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.capy-menu-text strong { font-size: 13px; color: #fff; font-weight: 600; }
.capy-menu-text small { font-size: 11px; color: rgba(255,255,255,0.55); line-height: 1.5; }

.capy-chat {
  width: 360px;
  max-height: 60vh;
  background: #1a1d27;
  border: 0.5px solid rgba(255,255,255,0.10);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 16px 40px rgba(0,0,0,0.36);
  animation: capy-menu-in 0.2s ease-out;
}
.capy-chat-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  border-bottom: 0.5px solid rgba(255,255,255,0.08);
}
.capy-chat-title { font-size: 13px; font-weight: 600; color: #fff; }
.capy-chat-close { background: none; border: none; color: rgba(255,255,255,0.5); font-size: 18px; cursor: pointer; padding: 2px 6px; }
.capy-chat-close:hover { color: #fff; }

.capy-chat-log {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.capy-chat-empty {
  color: rgba(255,255,255,0.45);
  font-size: 12px;
  line-height: 1.7;
  padding: 6px 0;
}
.capy-chat-msg { display: flex; }
.capy-chat-msg.user { justify-content: flex-end; }
.capy-chat-bubble {
  max-width: 88%;
  padding: 8px 11px;
  border-radius: 10px;
  line-height: 1.65;
  word-break: break-word;
}
.capy-chat-msg.user .capy-chat-bubble {
  background: var(--al, #d4844a);
  color: #fff;
  border-bottom-right-radius: 2px;
}
.capy-chat-msg.assistant .capy-chat-bubble {
  background: rgba(255,255,255,0.06);
  color: rgba(255,255,255,0.92);
  border-bottom-left-radius: 2px;
}
.capy-chat-loading { display: inline-flex; gap: 4px; padding: 12px 12px !important; }
.capy-chat-loading span {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: var(--al);
  opacity: 0.5;
  animation: capy-bounce 1.2s ease-in-out infinite;
}
.capy-chat-loading span:nth-child(2) { animation-delay: 0.2s; }
.capy-chat-loading span:nth-child(3) { animation-delay: 0.4s; }
@keyframes capy-bounce {
  0%, 80%, 100% { transform: scale(0.8); opacity: 0.4; }
  40% { transform: scale(1.2); opacity: 1; }
}

.capy-chat-input {
  display: flex;
  gap: 6px;
  padding: 8px 10px;
  border-top: 0.5px solid rgba(255,255,255,0.08);
  background: rgba(0,0,0,0.18);
  align-items: flex-end;
}
.capy-chat-textarea {
  flex: 1;
  background: rgba(255,255,255,0.04);
  color: #fff;
  border: 0.5px solid rgba(255,255,255,0.12);
  border-radius: 8px;
  padding: 6px 10px;
  resize: none;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
  line-height: 1.6;
}
.capy-chat-textarea:focus { border-color: rgba(212,132,74,0.5); }
.capy-chat-send {
  width: 32px; height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--al, #d4844a);
  color: #fff;
  font-size: 16px;
  cursor: pointer;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
.capy-chat-send:disabled { opacity: 0.4; cursor: not-allowed; }
.capy-chat-send:hover:not(:disabled) { background: #c9744a; }
</style>
