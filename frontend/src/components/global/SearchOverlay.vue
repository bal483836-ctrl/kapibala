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
const input = ref<HTMLInputElement | null>(null)
const activeIndex = ref(0)

const quickEntries = computed<SearchAction[]>(() => [
  {
    icon: '🌐',
    name: '广场',
    sub: '浏览最新帖子 / 模型 / 数据集',
    cat: '快捷入口',
    go: () => { router.push({ name: 'plaza' }); ui.closeSearch() }
  },
  {
    icon: '🛠',
    name: 'AI 工具目录',
    sub: '发现精选 AI 工具',
    cat: '快捷入口',
    go: () => { router.push({ name: 'tools' }); ui.closeSearch() }
  },
  {
    icon: '📚',
    name: '学习路径',
    sub: '按知识树系统学习',
    cat: '快捷入口',
    go: () => { router.push({ name: 'learn' }); ui.closeSearch() }
  },
  {
    icon: '📒',
    name: '我的笔记',
    sub: '继续整理目录、检索内容并编辑知识资产',
    cat: '快捷入口',
    go: () => { router.push({ name: 'notes' }); ui.closeSearch() }
  }
])

const visibleItems = computed(() => kw.value.trim() ? results.value : quickEntries.value)

let timer: ReturnType<typeof setTimeout> | null = null

watch(() => ui.searchOpen, async (open) => {
  if (open) {
    await nextTick()
    input.value?.focus()
    activeIndex.value = 0
  } else {
    kw.value = ''
    results.value = []
    activeIndex.value = 0
  }
})

watch(() => [kw.value, ui.searchScope], () => {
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
    const data = await SearchApi.global(kw.value.trim(), ui.searchScope)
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

function moveActive(step: number) {
  if (!visibleItems.value.length) return
  const length = visibleItems.value.length
  const next = (activeIndex.value + step + length) % length
  activeIndex.value = next
}

function activate(index = activeIndex.value) {
  const target = visibleItems.value[index]
  if (!target) return
  target.go()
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
    event.preventDefault()
    activate()
  }
}
</script>

<template>
  <div id="so" :class="{ open: ui.searchOpen }" @click.self="ui.closeSearch()">
    <div class="sbox">
      <div class="sbar">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style="color:var(--amber);flex-shrink:0">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.5"/>
          <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <input
          ref="input"
          v-model="kw"
          class="sinp"
          placeholder="搜索帖子、资源、工具、用户..."
          @keydown="onKey"
        />
        <div class="stog">
          <button class="stb" :class="{ on: ui.searchScope !== 'ai' }" @click="ui.searchScope = 'community'">关键词</button>
          <button class="stb" :class="{ on: ui.searchScope === 'ai' }" @click="ui.searchScope = 'ai'">AI搜索</button>
        </div>
      </div>
      <div class="srs">
        <template v-if="loading"><div class="slbl">搜索中…</div></template>
        <template v-else-if="visibleItems.length">
          <div class="slbl">{{ kw ? '结果' : '快捷入口' }}</div>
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
        <template v-else>
          <div class="slbl">无匹配结果</div>
        </template>
      </div>
      <div class="skr">
        <div class="skr-item"><span class="kbd">↑</span><span class="kbd">↓</span> 切换</div>
        <div class="skr-item"><span class="kbd">Enter</span> 打开</div>
        <div class="skr-item"><span class="kbd">Esc</span> 关闭</div>
      </div>
    </div>
  </div>
</template>
