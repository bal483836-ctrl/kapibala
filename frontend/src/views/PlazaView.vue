<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PostApi, ModelApi, DatasetApi, SkillApi, McpApi } from '@/api/endpoints'
import type { Post, Model, Dataset, SkillCard, McpServer } from '@/types'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const route = useRoute()
const router = useRouter()

type PlazaTab = 'posts' | 'models' | 'datasets' | 'skills' | 'mcp'
const tab = ref<PlazaTab>((route.query.tab as PlazaTab) || 'posts')
const keyword = ref<string>((route.query.q as string) || '')
const activeTag = ref<string>((route.query.tag as string) || '')

const posts = ref<Post[]>([])
const models = ref<Model[]>([])
const datasets = ref<Dataset[]>([])
const skills = ref<SkillCard[]>([])
const mcps = ref<McpServer[]>([])

const loading = ref(false)

async function load() {
  loading.value = true
  try {
    if (tab.value === 'posts') {
      posts.value = (await PostApi.list({ tab: 'latest', tag: activeTag.value || undefined, page: 1, pageSize: 30 })).items
    } else if (tab.value === 'models') {
      models.value = (await ModelApi.list({ q: keyword.value, tag: activeTag.value })).items
    } else if (tab.value === 'datasets') {
      datasets.value = (await DatasetApi.list({ q: keyword.value })).items
    } else if (tab.value === 'skills') {
      skills.value = (await SkillApi.list({ q: keyword.value })).items
    } else if (tab.value === 'mcp') {
      mcps.value = (await McpApi.list({ q: keyword.value })).items
    }
  } finally {
    loading.value = false
  }
}

watch(tab, () => {
  router.replace({ name: 'plaza', query: { ...route.query, tab: tab.value } })
  load()
})

onMounted(load)

const tagPool = computed(() =>
  ['全部', 'LLM', 'RAG', 'Agent', 'Diffusion', 'VLM', 'LoRA', 'SFT', 'RLHF', 'MoE', 'AIGC', '工程化']
)

function pickTag(t: string) {
  activeTag.value = t === '全部' ? '' : t
  load()
}
</script>

<template>
  <div id="page-plaza" class="page on" style="flex-direction:column">
    <!-- 顶部 Tab -->
    <div class="ftabs" style="flex-shrink:0">
      <div class="ftab" :class="{ on: tab === 'posts' }" @click="tab = 'posts'">📝 帖子</div>
      <div class="ftab" :class="{ on: tab === 'models' }" @click="tab = 'models'">🤖 模型</div>
      <div class="ftab" :class="{ on: tab === 'datasets' }" @click="tab = 'datasets'">📦 数据集</div>
      <div class="ftab" :class="{ on: tab === 'skills' }" @click="tab = 'skills'">✨ Skill</div>
      <div class="ftab" :class="{ on: tab === 'mcp' }" @click="tab = 'mcp'">🔌 MCP Server</div>
      <div style="margin-left:auto; display:flex; align-items:center; gap:8px; padding:0 14px">
        <div class="mini-srch" style="min-width:220px">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input v-model="keyword" placeholder="搜索此分类" @keydown.enter="load()" />
        </div>
      </div>
    </div>

    <!-- 标签条 -->
    <div style="padding:10px 14px; border-bottom:.5px solid var(--bd); flex-shrink:0">
      <div class="tc">
        <span v-for="t in tagPool" :key="t" class="tci"
              :class="{ on: (t === '全部' && !activeTag) || t === activeTag }"
              @click="pickTag(t)">#{{ t }}</span>
      </div>
    </div>

    <!-- Body -->
    <div style="flex:1; overflow-y:auto; padding:14px 18px">
      <!-- Posts -->
      <template v-if="tab === 'posts'">
        <article v-for="p in posts" :key="p.id" class="pcard"
                 @click="router.push({ name: 'post', params: { id: p.id } })">
          <div class="pmeta">
            <div class="ava a22" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ p.author.nickname.slice(0,1) }}</div>
            <span style="font-size:11.5px; color:var(--tx2)">{{ p.author.nickname }}</span>
            <span class="dot"></span>
            <span style="font-size:11px; color:var(--tx3)">{{ new Date(p.createdAt).toLocaleDateString() }}</span>
          </div>
          <div class="ptitle">{{ p.title }}</div>
          <div class="pexc">{{ p.excerpt }}</div>
          <div v-if="p.tags?.length" class="ptags"><span v-for="t in p.tags" :key="t" class="tag">#{{ t }}</span></div>
          <div class="pstats">
            <span>♥ {{ p.likes }}</span>
            <span>💬 {{ p.comments }}</span>
            <span>👁 {{ p.views }}</span>
          </div>
        </article>
      </template>

      <!-- Models grid -->
      <template v-else-if="tab === 'models'">
        <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:12px">
          <div v-for="m in models" :key="m.id" class="card" style="cursor:pointer"
               @click="ui.openDetail('model', m.id)">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px">
              <div class="ava a32" style="background:linear-gradient(135deg,#9b5cda,#6a3a8f)">🤖</div>
              <div style="flex:1; min-width:0">
                <div class="ptitle" style="margin:0; font-size:13px">{{ m.displayName }}</div>
                <div style="font-size:11px; color:var(--tx3)">{{ (m.author as any).name || (m.author as any).nickname }}</div>
              </div>
              <span class="tag t-pl">{{ m.parameters || '—' }}</span>
            </div>
            <div class="pexc" style="margin-bottom:8px">{{ m.description }}</div>
            <div class="ptags">
              <span v-for="t in m.tags.slice(0,4)" :key="t" class="tag">#{{ t }}</span>
            </div>
            <div class="pstats" style="margin-top:8px">
              <span>⬇ {{ m.downloads }}</span>
              <span>♥ {{ m.likes }}</span>
              <span v-if="m.license">© {{ m.license }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- Datasets -->
      <template v-else-if="tab === 'datasets'">
        <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:12px">
          <div v-for="d in datasets" :key="d.id" class="card" style="cursor:pointer" @click="ui.openDetail('dataset', d.id)">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px">
              <div class="ava a32" style="background:linear-gradient(135deg,#3db89a,#27806b)">📦</div>
              <div style="flex:1">
                <div class="ptitle" style="margin:0; font-size:13px">{{ d.name }}</div>
                <div style="font-size:11px; color:var(--tx3)">{{ d.size || '—' }}</div>
              </div>
            </div>
            <div class="pexc">{{ d.description }}</div>
            <div class="ptags"><span v-for="t in d.tags.slice(0,4)" :key="t" class="tag">#{{ t }}</span></div>
            <div class="pstats" style="margin-top:6px"><span>⬇ {{ d.downloads }}</span><span v-if="d.format">{{ d.format }}</span></div>
          </div>
        </div>
      </template>

      <!-- Skills -->
      <template v-else-if="tab === 'skills'">
        <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:12px">
          <div v-for="s in skills" :key="s.id" class="card" style="cursor:pointer" @click="ui.openDetail('skill', s.id)">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px">
              <div class="ava a32" style="background:linear-gradient(135deg,#d4844a,#a86024)">✨</div>
              <div style="flex:1">
                <div class="ptitle" style="margin:0; font-size:13px">{{ s.name }}</div>
                <div style="font-size:11px; color:var(--tx3)">{{ s.category }}</div>
              </div>
            </div>
            <div class="pexc">{{ s.description }}</div>
            <div class="ptags"><span v-for="t in s.tags.slice(0,4)" :key="t" class="tag">#{{ t }}</span></div>
            <div class="pstats" style="margin-top:6px"><span>⬇ {{ s.downloads }}</span><span>♥ {{ s.likes }}</span></div>
          </div>
        </div>
      </template>

      <!-- MCP Servers -->
      <template v-else-if="tab === 'mcp'">
        <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:12px">
          <div v-for="mc in mcps" :key="mc.id" class="card" style="cursor:pointer" @click="ui.openDetail('mcp', mc.id)">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px">
              <div class="ava a32" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">🔌</div>
              <div style="flex:1">
                <div class="ptitle" style="margin:0; font-size:13px">{{ mc.name }}</div>
                <div style="font-size:11px; color:var(--tx3)">{{ mc.slug }}</div>
              </div>
              <span class="tag" :class="mc.status === 'online' ? 't-gn' : mc.status === 'beta' ? 't-am' : 't-rd'">{{ mc.status }}</span>
            </div>
            <div class="pexc">{{ mc.description }}</div>
            <div class="ptags"><span v-for="t in mc.tags.slice(0,4)" :key="t" class="tag">#{{ t }}</span></div>
            <div class="pstats" style="margin-top:6px">
              <span>能力 × {{ mc.capabilities.length }}</span>
            </div>
          </div>
        </div>
      </template>

      <div v-if="!loading && ({posts, models, datasets, skills, mcp: mcps} as any)[tab]?.length === 0"
           class="card" style="text-align:center; padding:40px">
        <div style="font-size:28px">📭</div>
        <div class="mt">暂无数据</div>
        <div class="ms">试试调整筛选条件或上传第一个资源</div>
      </div>
    </div>
  </div>
</template>
