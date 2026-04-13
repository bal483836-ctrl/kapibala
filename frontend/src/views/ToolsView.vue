<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { ToolApi } from '@/api/endpoints'
import type { Tool } from '@/types'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const tools = ref<Tool[]>([])
const categories = ref<Array<{ key: string; name: string; count: number }>>([])
const category = ref<string>('all')
const pricing = ref<'all' | 'free' | 'freemium' | 'paid'>('all')
const kw = ref('')
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const data = await ToolApi.list({ category: category.value, pricing: pricing.value, q: kw.value })
    tools.value = data.items
  } finally { loading.value = false }
}

async function loadCats() {
  try { categories.value = await ToolApi.categories() } catch { categories.value = fallbackCats }
}

onMounted(() => { loadCats(); load() })

const fallbackCats = [
  { key: 'writing', name: '写作助手', count: 24 },
  { key: 'image', name: '图像生成', count: 38 },
  { key: 'code', name: '编程开发', count: 42 },
  { key: 'video', name: '视频创作', count: 19 },
  { key: 'voice', name: '语音合成', count: 17 },
  { key: 'agents', name: '智能体', count: 26 },
  { key: 'rag', name: '检索增强', count: 14 },
  { key: 'ml', name: 'ML 工具链', count: 33 }
]

const filtered = computed(() => tools.value)
</script>

<template>
  <div id="page-tools" class="page on" style="flex-direction:row">
    <!-- 左侧分类 -->
    <aside style="width:220px; border-right:.5px solid var(--bd); padding:14px; overflow-y:auto; flex-shrink:0">
      <div class="sec-lbl">分类</div>
      <div class="prow" :class="{ 'on': category === 'all' }" style="cursor:pointer" @click="category = 'all'; load()">
        <span style="font-size:13px">🌐</span>
        <div style="flex:1; font-size:12px">全部</div>
        <div style="font-size:10px; color:var(--tx3)">{{ tools.length }}</div>
      </div>
      <div v-for="c in (categories.length ? categories : fallbackCats)" :key="c.key"
           class="prow" style="cursor:pointer" @click="category = c.key; load()">
        <span style="font-size:13px">📂</span>
        <div style="flex:1; font-size:12px; color: var(--tx2)">{{ c.name }}</div>
        <div style="font-size:10px; color:var(--tx3)">{{ c.count }}</div>
      </div>
    </aside>

    <!-- 内容 -->
    <div style="flex:1; overflow-y:auto">
      <div style="padding:14px 18px; display:flex; gap:10px; align-items:center; border-bottom:.5px solid var(--bd); flex-wrap:wrap">
        <div class="mini-srch" style="min-width:260px">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input v-model="kw" placeholder="搜索工具名、描述、标签" @keydown.enter="load()" />
        </div>
        <div style="display:flex; gap:6px; margin-left:auto">
          <button class="stb" :class="{ on: pricing === 'all' }" @click="pricing = 'all'; load()">全部</button>
          <button class="stb" :class="{ on: pricing === 'free' }" @click="pricing = 'free'; load()">免费</button>
          <button class="stb" :class="{ on: pricing === 'freemium' }" @click="pricing = 'freemium'; load()">增值</button>
          <button class="stb" :class="{ on: pricing === 'paid' }" @click="pricing = 'paid'; load()">付费</button>
        </div>
      </div>

      <div style="padding:14px 18px; display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:12px">
        <div v-for="t in filtered" :key="t.id" class="card" style="cursor:pointer" @click="ui.openDetail('tool', t.id)">
          <div style="display:flex; align-items:center; gap:10px; margin-bottom:8px">
            <div class="ava a44" style="border-radius:11px; background:linear-gradient(135deg,#5a9fd4,#2a5aa0); font-size:22px">{{ t.icon || '🛠' }}</div>
            <div style="flex:1; min-width:0">
              <div class="ptitle" style="margin:0; font-size:14px">{{ t.name }}</div>
              <div style="font-size:11px; color:var(--tx3)">{{ t.category }}</div>
            </div>
            <span class="tag" :class="t.pricing === 'free' ? 't-gn' : t.pricing === 'paid' ? 't-am' : 't-bl'">
              {{ t.pricing === 'free' ? '免费' : t.pricing === 'paid' ? '付费' : '增值' }}
            </span>
          </div>
          <div class="pexc">{{ t.tagline || t.description }}</div>
          <div class="ptags"><span v-for="tag in t.tags?.slice(0,4) || []" :key="tag" class="tag">#{{ tag }}</span></div>
          <div class="pstats" style="margin-top:8px">
            <span>★ {{ t.stars }}</span>
            <span v-if="t.reviews">💬 {{ t.reviews }}</span>
          </div>
        </div>
        <div v-if="!loading && !filtered.length" class="card" style="grid-column:1/-1; text-align:center; padding:40px">
          <div style="font-size:26px">🧭</div>
          <div class="mt">未发现匹配工具</div>
          <div class="ms">调整分类或搜索关键词</div>
        </div>
      </div>
    </div>
  </div>
</template>
