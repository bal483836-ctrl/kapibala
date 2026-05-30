<!-- 中文：全局搜索浮层。Ctrl/Cmd+K 触发，支持社区与 Web 搜索建议与跳转。 -->
<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useRouter } from 'vue-router'
import { SearchApi } from '@/api/endpoints'

interface SearchAction {
  icon: string
  name: string
  sub: string
  cat: string
  go: () => void
}

const ui = useUiStore()
const router = useRouter()

const kw = ref('')
const results = ref<SearchAction[]>([])
const loading = ref(false)
const kwInputEl = ref<HTMLInputElement | null>(null)
const aiTextareaEl = ref<HTMLTextAreaElement | null>(null)
const activeIndex = ref(0)
const historyScrollEl = ref<HTMLDivElement | null>(null)

// ─── 搜索模式 ──────────────────────────────────────────────────────────────
const searchMode = ref<'kw' | 'ai'>('kw')

function setMode(mode: 'kw' | 'ai') {
  searchMode.value = mode
  nextTick(() => {
    if (mode === 'kw') kwInputEl.value?.focus()
    else { aiTextareaEl.value?.focus(); autoResize() }
  })
}

// ─── 搜索历史（localStorage） ──────────────────────────────────────────────
const HISTORY_KEY = 'kapibala_search_history'
function loadHistory(): string[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') } catch { return [] }
}
function saveHistory(h: string[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(h))
}
const searchHistory = ref<string[]>(loadHistory())

function addHistory(q: string) {
  if (!q.trim()) return
  const h = searchHistory.value.filter(x => x !== q.trim())
  h.unshift(q.trim())
  searchHistory.value = h.slice(0, 20)
  saveHistory(searchHistory.value)
}
function removeHistory(idx: number) {
  searchHistory.value.splice(idx, 1)
  saveHistory(searchHistory.value)
}
function clearHistory() {
  searchHistory.value = []
  saveHistory([])
}

// ─── 快捷入口 ──────────────────────────────────────────────────────────────
const quickEntries = computed<SearchAction[]>(() => [
  {
    icon: '📝',
    name: '从零实现 LLaMA3 架构：GQA 深度解析',
    sub: 'deeplearner_zh · 2h前',
    cat: '帖子',
    go: () => { router.push({ name: 'plaza' }); ui.closeSearch() }
  },
  {
    icon: '📝',
    name: 'RLHF vs DPO：哪种对齐方法更实用？',
    sub: 'llmlab_ch · 5h前',
    cat: '帖子',
    go: () => { router.push({ name: 'plaza' }); ui.closeSearch() }
  }
])

const quickResources = computed<SearchAction[]>(() => [
  {
    icon: '🤖',
    name: 'ChineseLLM-7B-Chat',
    sub: '模型 · 免费',
    cat: '资源',
    go: () => { ui.closeSearch() }
  },
  {
    icon: '🤖',
    name: 'DeepSeek-V3',
    sub: '模型 · MoE · ⬇ 31.2k',
    cat: '资源',
    go: () => { ui.closeSearch() }
  }
])

const quickTools = computed<SearchAction[]>(() => [
  {
    icon: '✨',
    name: 'Midjourney',
    sub: '文生图 · 付费',
    cat: '工具',
    go: () => { router.push({ name: 'tools' }); ui.closeSearch() }
  },
  {
    icon: '🛠',
    name: 'Cursor',
    sub: '代码助手 · 免费/付费',
    cat: '工具',
    go: () => { router.push({ name: 'tools' }); ui.closeSearch() }
  }
])

const visibleItems = computed(() => kw.value.trim() ? results.value : [])
const showQuickEntries = computed(() => !kw.value.trim() && !loading.value)

let timer: ReturnType<typeof setTimeout> | null = null

watch(() => ui.searchOpen, async (open) => {
  if (open) {
    await nextTick()
    if (searchMode.value === 'kw') kwInputEl.value?.focus()
    else { aiTextareaEl.value?.focus(); autoResize() }
    activeIndex.value = 0
  } else {
    kw.value = ''
    results.value = []
    activeIndex.value = 0
  }
})

watch(kw, () => {
  if (timer) clearTimeout(timer)
  activeIndex.value = 0
  if (!kw.value.trim()) {
    results.value = []
    loading.value = false
    return
  }
  loading.value = true
  timer = setTimeout(doSearch, 180)
})

async function doSearch() {
  try {
    const data = await SearchApi.global(kw.value.trim(), searchMode.value === 'ai' ? undefined : 'community')
    const out: SearchAction[] = []
    for (const n of data.notes) {
      const folderLabel = n.payload?.folder?.name ? `目录：${n.payload.folder.name}` : '未归档'
      const publishLabel = n.payload?.publish ? ' · 已发布' : ''
      const metaLabel = [folderLabel, n.excerpt].filter(Boolean).join(' · ')
      out.push({
        icon: n.payload?.pinned ? '📌' : '📒',
        name: n.title,
        sub: `${metaLabel}${publishLabel}`,
        cat: '笔记',
        go: () => { router.push({ name: 'notes', query: { noteId: n.id } }); ui.closeSearch() }
      })
    }
    for (const p of data.posts) {
      out.push({
        icon: '📝',
        name: p.title,
        sub: p.author.nickname,
        cat: '帖子',
        go: () => { router.push({ name: 'post', params: { id: p.id } }); ui.closeSearch() }
      })
    }
    for (const u of data.users) {
      out.push({
        icon: '👤',
        name: u.nickname,
        sub: u.bio || '',
        cat: '用户',
        go: () => { router.push({ name: 'author', params: { id: u.id } }); ui.closeSearch() }
      })
    }
    for (const t of data.tools) {
      out.push({
        icon: '🛠',
        name: t.name,
        sub: t.tagline || '',
        cat: '工具',
        go: () => { ui.openDetail('tool', t.id); ui.closeSearch() }
      })
    }
    for (const m of data.models) {
      out.push({
        icon: '🤖',
        name: m.displayName,
        sub: m.description,
        cat: '模型',
        go: () => { ui.openDetail('model', m.id); ui.closeSearch() }
      })
    }
    for (const d of data.datasets) {
      out.push({
        icon: '📦',
        name: d.name,
        sub: d.size || '',
        cat: '数据集',
        go: () => { ui.openDetail('dataset', d.id); ui.closeSearch() }
      })
    }
    results.value = out
    activeIndex.value = out.length ? 0 : -1
  } finally {
    loading.value = false
  }
}

// ─── AI textarea 自动增高 ──────────────────────────────────────────────────
function autoResize() {
  const el = aiTextareaEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 200) + 'px'
}

watch(kw, () => {
  if (searchMode.value === 'ai') nextTick(autoResize)
})

// ─── 键盘导航 ──────────────────────────────────────────────────────────────
function moveActive(step: number) {
  const items = visibleItems.value.length ? visibleItems.value : []
  if (!items.length) return
  const length = items.length
  const next = (activeIndex.value + step + length) % length
  activeIndex.value = next
}

function activate(index = activeIndex.value) {
  const target = visibleItems.value[index]
  if (!target) return
  target.go()
}

function doSubmit() {
  const query = kw.value.trim()
  if (!query) return
  addHistory(query)
  ui.closeSearch()
  const mode = searchMode.value === 'ai' ? 'ai' : 'kw'
  router.push({ name: 'search', query: { q: query, mode } })
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveActive(1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveActive(-1)
    return
  }
  if (event.key === 'Enter') {
    // AI 模式 Shift+Enter 换行
    if (searchMode.value === 'ai' && event.shiftKey) return
    event.preventDefault()
    // 如果有选中的搜索结果，打开它
    if (kw.value.trim() && visibleItems.value.length > 0) {
      activate()
    } else {
      doSubmit()
    }
  }
}

// ─── 搜索历史横向滚动 ──────────────────────────────────────────────────────
function onHistoryWheel(e: WheelEvent) {
  const el = historyScrollEl.value
  if (!el) return
  e.preventDefault()
  el.scrollLeft += e.deltaY
}

function clickHistory(item: string) {
  addHistory(item)
  ui.closeSearch()
  const mode = searchMode.value === 'ai' ? 'ai' : 'kw'
  router.push({ name: 'search', query: { q: item, mode } })
}
</script>

<template>
  <div id="so" :class="{ open: ui.searchOpen }" @click.self="ui.closeSearch()">
    <div class="sbox">
      <!-- 顶部搜索栏 -->
      <div class="sbar">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style="color:var(--amber);flex-shrink:0">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.5"/>
          <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>

        <!-- 关键词模式：单行 input -->
        <input
          v-if="searchMode === 'kw'"
          ref="kwInputEl"
          v-model="kw"
          class="sinp"
          placeholder="搜索帖子、资源、工具、用户..."
          @keydown="onKey"
        />
        <!-- AI 模式：自动增高 textarea -->
        <textarea
          v-else
          ref="aiTextareaEl"
          v-model="kw"
          class="so-ai-textarea"
          placeholder="问任何关于 AI 的问题..."
          rows="1"
          @keydown="onKey"
          @input="autoResize"
        />

        <!-- 模式切换 -->
        <div class="stog">
          <button class="stb" :class="{ on: searchMode === 'kw' }" @click="setMode('kw')">关键词</button>
          <button class="stb" :class="{ on: searchMode === 'ai' }" @click="setMode('ai')">AI搜索</button>
        </div>
      </div>

      <!-- 搜索历史 -->
      <div v-if="searchHistory.length > 0 && !kw.trim()" class="so-hist">
        <div
          ref="historyScrollEl"
          class="so-hist-scroll"
          @wheel.prevent="onHistoryWheel"
        >
          <div
            v-for="(item, idx) in searchHistory"
            :key="idx"
            class="so-hist-chip"
            @click="clickHistory(item)"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:var(--tx3)">
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.3"/>
              <polyline points="6,3.5 6,6 8,7.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>{{ item }}</span>
            <button class="so-hist-del" @click.stop="removeHistory(idx)">✕</button>
          </div>
        </div>
        <button class="so-hist-clear" @click="clearHistory">清空</button>
      </div>

      <!-- 搜索结果 / 快捷入口 -->
      <div class="srs">
        <!-- 搜索中 -->
        <template v-if="loading">
          <div class="slbl">搜索中…</div>
        </template>

        <!-- 有搜索结果 -->
        <template v-else-if="visibleItems.length">
          <div class="slbl">结果</div>
          <div
            v-for="(item, index) in visibleItems"
            :key="`${item.cat}-${item.name}-${index}`"
            class="sri"
            :class="{ active: index === activeIndex }"
            @mouseenter="activeIndex = index"
            @click="activate(index)"
          >
            <div class="sric">{{ item.icon }}</div>
            <div class="srit">
              <div class="srit-name">{{ item.name }}</div>
              <div class="srit-sub">{{ item.cat }} · {{ item.sub }}</div>
            </div>
          </div>
        </template>

        <!-- 无输入时显示快捷入口 -->
        <template v-else-if="showQuickEntries">
          <div class="slbl">帖子</div>
          <div
            v-for="(item, index) in quickEntries"
            :key="`post-${index}`"
            class="sri"
            :class="{ active: activeIndex === index }"
            @mouseenter="activeIndex = index"
            @click="item.go()"
          >
            <div class="sric">{{ item.icon }}</div>
            <div class="srit">
              <div class="srit-name">{{ item.name }}</div>
              <div class="srit-sub">{{ item.sub }}</div>
            </div>
          </div>

          <div class="slbl">资源</div>
          <div
            v-for="(item, index) in quickResources"
            :key="`res-${index}`"
            class="sri"
            @mouseenter="activeIndex = -1"
            @click="item.go()"
          >
            <div class="sric">{{ item.icon }}</div>
            <div class="srit">
              <div class="srit-name">{{ item.name }}</div>
              <div class="srit-sub">{{ item.sub }}</div>
            </div>
          </div>

          <div class="slbl">工具</div>
          <div
            v-for="(item, index) in quickTools"
            :key="`tool-${index}`"
            class="sri"
            @mouseenter="activeIndex = -1"
            @click="item.go()"
          >
            <div class="sric">{{ item.icon }}</div>
            <div class="srit">
              <div class="srit-name">{{ item.name }}</div>
              <div class="srit-sub">{{ item.sub }}</div>
            </div>
          </div>
        </template>

        <!-- 有输入但无结果 -->
        <template v-else-if="kw.trim()">
          <div class="slbl">无匹配结果</div>
        </template>
      </div>

      <!-- 底部快捷键提示 -->
      <div class="skr">
        <div class="skr-item"><span class="kbd">↑</span><span class="kbd">↓</span> 导航</div>
        <div class="skr-item"><span class="kbd">Enter</span> 打开</div>
        <div class="skr-item"><span class="kbd">Esc</span> 关闭</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* AI textarea 自动增高 */
.so-ai-textarea {
  flex: 1;
  background: none;
  border: none;
  font-size: 15px;
  color: var(--tx);
  font-family: var(--fn);
  outline: none;
  resize: none;
  overflow: hidden;
  min-height: 22px;
  max-height: 200px;
  line-height: 1.55;
  padding: 0;
}
.so-ai-textarea::placeholder { color: var(--tx3); }

/* ── 搜索历史区域 ── */
.so-hist {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: .5px solid var(--bd);
  overflow: hidden;
}

.so-hist-scroll {
  flex: 1;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
  white-space: nowrap;
}
.so-hist-scroll::-webkit-scrollbar { display: none; }

.so-hist-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: var(--s3);
  border: .5px solid var(--bd);
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  flex-shrink: 0;
  transition: background .15s, border-color .15s;
  max-width: 160px;
}
.so-hist-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.so-hist-chip:hover {
  background: rgba(245,158,11,.1);
  border-color: rgba(245,158,11,.3);
  color: var(--tx);
}

.so-hist-del {
  background: transparent;
  border: none;
  color: var(--tx3);
  font-size: 10px;
  cursor: pointer;
  padding: 0 0 0 2px;
  line-height: 1;
  opacity: 0;
  transition: opacity .15s;
  flex-shrink: 0;
}
.so-hist-chip:hover .so-hist-del { opacity: 1; }

.so-hist-clear {
  flex-shrink: 0;
  background: transparent;
  border: none;
  color: var(--tx3);
  font-size: 11px;
  cursor: pointer;
  padding: 3px 6px;
  border-radius: 4px;
  transition: color .15s;
}
.so-hist-clear:hover { color: #ef4444; }
</style>
