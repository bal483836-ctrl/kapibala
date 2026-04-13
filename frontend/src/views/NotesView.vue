<script setup lang="ts">
import { ref, computed, onMounted, watch, nextTick, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NoteApi, AiApi } from '@/api/endpoints'
import type { Note } from '@/types'
import { useUiStore } from '@/stores/ui'
import { renderMarkdown } from '@/utils/markdown'
import { detectWebGPU, generateGhost, gpuSanityCheck } from '@/composables/useWebGPU'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const notes = ref<Note[]>([])
const active = ref<Note | null>(null)
const title = ref('')
const content = ref('')
const saving = ref(false)
const showPreview = ref(true)
const ghost = ref('')
const webgpuReady = ref(false)
const webgpuStatus = ref('未检测')
const editor = ref<HTMLTextAreaElement | null>(null)

let saveTimer: ReturnType<typeof setTimeout> | null = null
let ghostTimer: ReturnType<typeof setTimeout> | null = null

async function loadNotes() {
  try {
    notes.value = await NoteApi.list()
    const wanted = route.params.id as string
    if (wanted) {
      const found = notes.value.find((n) => n.id === wanted)
      if (found) await openNote(found)
    } else if (notes.value[0]) {
      await openNote(notes.value[0])
    }
  } catch {
    const demo: Note = {
      id: 'demo', title: '欢迎使用 kapibala AI 笔记', owner: 'me', tags: ['介绍'],
      contentMarkdown: '# 你好！\n\n这是一个集成了 **WebGPU 幽灵文本** 的 Markdown + LaTeX 编辑器。\n\n- 在行尾键入任意文字，2 秒后会自动出现灰色续写建议\n- 按下 `Tab` 接受建议，按 `Esc` 忽略\n- 支持 LaTeX：$E=mc^2$ 或 $$\\int_0^\\infty e^{-x^2}dx = \\frac{\\sqrt\\pi}{2}$$\n- 右侧实时预览\n\n## 模型路由\n\n默认使用 DeepSeek-V3，如需高精度推理可在设置中切换到 Claude Sonnet。',
      updatedAt: new Date().toISOString(), createdAt: new Date().toISOString()
    }
    notes.value = [demo]
    await openNote(demo)
  }
}

async function openNote(n: Note) {
  active.value = n
  title.value = n.title
  content.value = n.contentMarkdown
  ghost.value = ''
  router.replace({ name: 'notes', params: { id: n.id } })
}

async function createNote() {
  const body: Partial<Note> = { title: '未命名笔记', contentMarkdown: '', tags: [] }
  try {
    const n = await NoteApi.create(body)
    notes.value.unshift(n)
    await openNote(n)
  } catch {
    const n: Note = {
      id: 'local-' + Date.now(), title: body.title!, contentMarkdown: '', owner: 'me',
      tags: [], updatedAt: new Date().toISOString(), createdAt: new Date().toISOString()
    }
    notes.value.unshift(n)
    await openNote(n)
  }
}

async function deleteNote(n: Note) {
  try { await NoteApi.remove(n.id) } catch { /* noop */ }
  notes.value = notes.value.filter((x) => x.id !== n.id)
  if (active.value?.id === n.id) active.value = notes.value[0] ?? null
}

async function autoSave() {
  if (!active.value) return
  saving.value = true
  try {
    const updated = { title: title.value, contentMarkdown: content.value }
    await NoteApi.update(active.value.id, updated)
    if (active.value) {
      active.value.title = title.value
      active.value.contentMarkdown = content.value
      active.value.updatedAt = new Date().toISOString()
    }
  } catch { /* offline */ } finally { saving.value = false }
}

watch([title, content], () => {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(autoSave, 900)
  scheduleGhost()
})

function scheduleGhost() {
  if (ghostTimer) clearTimeout(ghostTimer)
  ghost.value = ''
  ghostTimer = setTimeout(runGhost, 1200)
}

async function runGhost() {
  if (!editor.value) return
  const ta = editor.value
  const selEnd = ta.selectionEnd
  const prefix = content.value.slice(Math.max(0, selEnd - 120), selEnd)
  // Prefer backend AI (cheaper/better). Fallback to local WebGPU demo.
  try {
    const r = await AiApi.completeGhost(prefix, content.value.slice(selEnd, selEnd + 120))
    ghost.value = r.text
    return
  } catch { /* fallthrough */ }
  try {
    const t = await generateGhost({ prefix })
    ghost.value = t
  } catch { ghost.value = '' }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Tab' && ghost.value) {
    e.preventDefault()
    const ta = editor.value!
    const pos = ta.selectionEnd
    content.value = content.value.slice(0, pos) + ghost.value + content.value.slice(pos)
    nextTick(() => {
      ta.selectionStart = ta.selectionEnd = pos + ghost.value.length
      ghost.value = ''
    })
  } else if (e.key === 'Escape') {
    ghost.value = ''
  }
}

async function testGpu() {
  webgpuStatus.value = await gpuSanityCheck()
  const s = await detectWebGPU()
  webgpuReady.value = s.supported
  ui.toast(webgpuStatus.value, s.supported ? 'success' : 'warning', 3000)
}

onMounted(async () => {
  await loadNotes()
  const s = await detectWebGPU()
  webgpuReady.value = s.supported
  webgpuStatus.value = s.supported ? `WebGPU: ${s.adapterName}` : 'WebGPU 不可用（已使用 CPU 模式）'
})

onBeforeUnmount(() => {
  if (saveTimer) clearTimeout(saveTimer)
  if (ghostTimer) clearTimeout(ghostTimer)
})

const previewHtml = computed(() => renderMarkdown(content.value))
</script>

<template>
  <div id="page-notes" class="page on" style="flex-direction:row">
    <!-- 左侧：笔记列表 -->
    <aside style="width:240px; border-right:.5px solid var(--bd); display:flex; flex-direction:column; flex-shrink:0">
      <div style="padding:12px 14px; border-bottom:.5px solid var(--bd); display:flex; align-items:center; gap:8px">
        <div class="sec-lbl" style="margin:0">笔记</div>
        <button class="btn btn-p btn-xs" style="margin-left:auto" @click="createNote">+ 新建</button>
      </div>
      <div style="flex:1; overflow-y:auto; padding:6px 10px">
        <div v-for="n in notes" :key="n.id" class="prow" style="cursor:pointer"
             :style="{ background: active?.id === n.id ? 'var(--s2)' : undefined, borderRadius: '6px', padding: '8px 10px' }"
             @click="openNote(n)">
          <span style="flex-shrink:0; font-size:13px">📝</span>
          <div style="flex:1; min-width:0">
            <div style="font-size:12.5px; color:var(--tx); overflow:hidden; white-space:nowrap; text-overflow:ellipsis">{{ n.title || '（无标题）' }}</div>
            <div style="font-size:10px; color:var(--tx3); margin-top:2px">{{ new Date(n.updatedAt).toLocaleDateString() }}</div>
          </div>
          <button class="btn btn-g btn-xs" @click.stop="deleteNote(n)" style="padding:2px 6px">✕</button>
        </div>
        <div v-if="!notes.length" style="color:var(--tx3); font-size:11.5px; text-align:center; padding:20px">暂无笔记</div>
      </div>
    </aside>

    <!-- 中间：编辑器 -->
    <section style="flex:1; display:flex; flex-direction:column; min-width:0">
      <div style="padding:10px 14px; border-bottom:.5px solid var(--bd); display:flex; gap:10px; align-items:center">
        <input class="fi" v-model="title" placeholder="无标题笔记" style="flex:1; font-size:15px; font-weight:500; border:none; background:transparent; padding:4px 0" />
        <span style="font-size:11px; color:var(--tx3)">{{ saving ? '保存中…' : '已保存' }}</span>
        <span class="tag" :class="webgpuReady ? 't-gn' : 't-am'" style="cursor:pointer" @click="testGpu" :title="webgpuStatus">
          {{ webgpuReady ? '⚡ WebGPU' : '💻 CPU' }}
        </span>
        <button class="btn btn-g btn-xs" @click="showPreview = !showPreview">{{ showPreview ? '全屏编辑' : '显示预览' }}</button>
      </div>

      <div style="flex:1; display:flex; min-height:0">
        <div style="flex:1; position:relative; min-width:0; display:flex; flex-direction:column">
          <textarea
            ref="editor"
            v-model="content"
            @keydown="onKey"
            placeholder="开始你的创作 — 尝试在行尾停顿 1 秒，AI 会给出灰色续写建议（Tab 接受 / Esc 忽略）"
            style="flex:1; background:var(--bg); color:var(--tx); border:none; outline:none; padding:18px 22px; font-family:var(--fn); font-size:14px; line-height:1.8; resize:none; width:100%"
          ></textarea>
          <!-- 幽灵文本叠层（和光标对齐的 overlay 是复杂实现，这里用底部提示的方式示意） -->
          <div v-if="ghost" style="padding:6px 22px; background:var(--s1); border-top:.5px solid var(--bd); font-size:12px; color:var(--tx3); font-family:var(--fn)">
            <span style="color:var(--tx3); font-style:italic">AI 续写：</span>
            <span style="color:var(--al)">{{ ghost }}</span>
            <span style="margin-left:12px; color:var(--tx3)">Tab 接受 · Esc 忽略</span>
          </div>
        </div>

        <div v-if="showPreview" style="flex:1; border-left:.5px solid var(--bd); overflow-y:auto; min-width:0">
          <div class="md-body" style="padding:20px 24px" v-html="previewHtml"></div>
        </div>
      </div>
    </section>
  </div>
</template>
