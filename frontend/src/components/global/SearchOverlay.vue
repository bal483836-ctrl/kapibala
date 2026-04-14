<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useRouter } from 'vue-router'
import { SearchApi } from '@/api/endpoints'

const ui = useUiStore()
const router = useRouter()

const kw = ref('')
const results = ref<{ icon: string; name: string; sub: string; go: () => void; cat: string }[]>([])
const loading = ref(false)
const input = ref<HTMLInputElement | null>(null)

let timer: ReturnType<typeof setTimeout> | null = null

watch(() => ui.searchOpen, async (v) => {
  if (v) {
    await nextTick()
    input.value?.focus()
  } else {
    kw.value = ''
    results.value = []
  }
})

watch(kw, () => {
  if (timer) clearTimeout(timer)
  if (!kw.value.trim()) { results.value = []; return }
  loading.value = true
  timer = setTimeout(doSearch, 180)
})

async function doSearch() {
  try {
    const data = await SearchApi.global(kw.value.trim(), ui.searchScope)
    const out: typeof results.value = []
    for (const n of data.notes) {
      const folderLabel = n.payload?.folder?.name ? `目录：${n.payload.folder.name}` : '未归档'
      const publishLabel = n.payload?.publish ? ` · 已发布` : ''
      const metaLabel = [folderLabel, n.excerpt].filter(Boolean).join(' · ')
      out.push({
        icon: n.payload?.pinned ? '📌' : '📒',
        name: n.title,
        sub: `${metaLabel}${publishLabel}`,
        cat: '笔记',
        go: () => { router.push({ name: 'notes', query: { noteId: n.id } }); ui.closeSearch() }
      })
    }
    for (const p of data.posts) out.push({ icon: '📝', name: p.title, sub: p.author.nickname, cat: '帖子', go: () => { router.push({ name: 'post', params: { id: p.id } }); ui.closeSearch() } })
    for (const u of data.users) out.push({ icon: '👤', name: u.nickname, sub: u.bio || '', cat: '用户', go: () => { router.push({ name: 'author', params: { id: u.id } }); ui.closeSearch() } })
    for (const t of data.tools) out.push({ icon: '🛠', name: t.name, sub: t.tagline || '', cat: '工具', go: () => { ui.openDetail('tool', t.id); ui.closeSearch() } })
    for (const m of data.models) out.push({ icon: '🤖', name: m.displayName, sub: m.description, cat: '模型', go: () => { ui.openDetail('model', m.id); ui.closeSearch() } })
    for (const d of data.datasets) out.push({ icon: '📦', name: d.name, sub: d.size || '', cat: '数据集', go: () => { ui.openDetail('dataset', d.id); ui.closeSearch() } })
    results.value = out
  } finally {
    loading.value = false
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && results.value.length) results.value[0].go()
}
</script>

<template>
  <div id="so" :class="{ open: ui.searchOpen }" @click.self="ui.closeSearch()">
    <div class="sbox">
      <div class="sbar">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--tx2)" stroke-width="2">
          <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
        </svg>
        <input ref="input" class="sinp" v-model="kw" placeholder="搜索笔记、帖子、用户、模型、工具…"
               @keydown="onKey" />
        <div class="stog">
          <button class="stb" :class="{ on: ui.searchScope === 'community' }" @click="ui.searchScope = 'community'">社区</button>
          <button class="stb" :class="{ on: ui.searchScope === 'web' }" @click="ui.searchScope = 'web'">全网</button>
        </div>
      </div>
      <div class="srs">
        <template v-if="loading"><div class="slbl">搜索中…</div></template>
        <template v-else-if="!kw">
          <div class="slbl">快捷入口</div>
          <div class="sri" @click="router.push({ name: 'plaza' }); ui.closeSearch()">
            <div class="sric">🌐</div>
            <div class="srit"><div class="srit-name">广场</div><div class="srit-sub">浏览最新帖子 / 模型 / 数据集</div></div>
          </div>
          <div class="sri" @click="router.push({ name: 'tools' }); ui.closeSearch()">
            <div class="sric">🛠</div>
            <div class="srit"><div class="srit-name">AI 工具目录</div><div class="srit-sub">发现精选 AI 工具</div></div>
          </div>
          <div class="sri" @click="router.push({ name: 'learn' }); ui.closeSearch()">
            <div class="sric">📚</div>
            <div class="srit"><div class="srit-name">学习路径</div><div class="srit-sub">按知识树系统学习</div></div>
          </div>
        </template>
        <template v-else-if="results.length">
          <div class="slbl">结果</div>
          <div v-for="(r, i) in results" :key="i" class="sri" @click="r.go()">
            <div class="sric">{{ r.icon }}</div>
            <div class="srit">
              <div class="srit-name">{{ r.name }}</div>
              <div class="srit-sub">{{ r.cat }} · {{ r.sub }}</div>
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
