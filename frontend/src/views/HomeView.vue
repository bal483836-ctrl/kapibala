<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { PostApi } from '@/api/endpoints'
import type { Post } from '@/types'
import { useUiStore } from '@/stores/ui'

const router = useRouter()
const ui = useUiStore()

type FeedTab = 'recommend' | 'following' | 'latest' | 'featured' | 'hot' | 'video' | 'video'
const tab = ref<FeedTab>('recommend')
const posts = ref<Post[]>([])
const hot = ref<Post[]>([])
const trending = ref<Array<{ tag: string; count: number }>>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const p = await PostApi.list({ tab: tab.value, page: 1, pageSize: 20 })
    posts.value = p.items
  } catch {
    posts.value = localFallback
  } finally {
    loading.value = false
  }
}

async function loadAside() {
  try { hot.value = await PostApi.hot() } catch { hot.value = [] }
  try { trending.value = await PostApi.trending() } catch { trending.value = defaultTrending }
}

onMounted(() => { load(); loadAside() })

function switchTab(t: FeedTab) {
  tab.value = t
  load()
}

async function toggleLike(p: Post) {
  try {
    const r = await PostApi.like(p.id)
    p.isLiked = r.liked
    p.likes = r.likes
  } catch {
    p.isLiked = !p.isLiked
    p.likes += p.isLiked ? 1 : -1
  }
}

const defaultTrending: Array<{ tag: string; count: number }> = [
  { tag: 'LLM', count: 312 }, { tag: 'RAG', count: 221 }, { tag: 'Agent', count: 205 },
  { tag: 'Diffusion', count: 165 }, { tag: 'LoRA', count: 132 }, { tag: 'VLM', count: 120 },
  { tag: 'AIGC', count: 108 }, { tag: 'MoE', count: 96 }
]

const localFallback: Post[] = Array.from({ length: 6 }).map((_, i) => ({
  id: 'stub-' + i,
  title: ['DeepSeek-V3 架构解读', 'RAG 从入门到落地', 'LoRA 微调实战', 'Agent 记忆系统设计', '扩散模型采样加速', '中文 VLM 训练心得'][i],
  excerpt: '更多内容请登录或连接后端获取。此为离线占位卡片，样式与线上保持一致。',
  author: { id: 'u0', username: 'kapibala', nickname: '卡比' },
  tags: ['技术', 'LLM', '实战'].slice(0, (i % 3) + 1),
  type: 'article' as const,
  likes: 42 + i, comments: 5 + i, views: 900 + i * 30, collects: 10,
  createdAt: new Date().toISOString()
}))

const hotTopics = computed(() =>
  hot.value.length ? hot.value.slice(0, 10) :
  localFallback.slice(0, 6).map((p, i) => ({ ...p, rank: i + 1 }))
)
</script>

<template>
  <div id="page-home" class="page on" style="flex-direction:row">
    <!-- 主 Feed 区 -->
    <div class="hfeed">
      <div class="ftabs">
        <div class="ftab" :class="{ on: tab === 'recommend' }" @click="switchTab('recommend')">推荐</div>
        <div class="ftab" :class="{ on: tab === 'following' }" @click="switchTab('following')">关注</div>
        <div class="ftab" :class="{ on: tab === 'latest' }" @click="switchTab('latest')">最新</div>
        <div class="ftab" :class="{ on: tab === 'featured' }" @click="switchTab('featured')">热门</div>
        <div class="ftab" :class="{ on: tab === 'video' }" @click="switchTab('video')">视频</div>
        <div style="margin-left:auto; display:flex; gap:6px; align-items:center; padding-right:14px">
          <span class="sec-lbl" style="margin:0">主页白板 · Immersive Feed</span>
        </div>
      </div>

      <div class="flist">
        <template v-if="loading">
          <div v-for="i in 3" :key="i" class="pcard" style="opacity:.6">
            <div class="pmeta"><div class="ava a22"></div><span style="color:var(--tx3)">加载中…</span></div>
            <div class="ptitle">&nbsp;</div>
          </div>
        </template>

        <article v-for="p in posts" :key="p.id" class="pcard" @click="router.push({ name: 'post', params: { id: p.id } })">
          <div class="pmeta">
            <div class="ava a22" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ p.author.nickname.slice(0,1).toUpperCase() }}</div>
            <span style="font-size:11.5px; color:var(--tx2)">{{ p.author.nickname }}</span>
            <span class="dot"></span>
            <span style="font-size:11px; color:var(--tx3)">{{ new Date(p.createdAt).toLocaleDateString() }}</span>
            <span v-if="p.category" class="tag t-am" style="margin-left:auto">{{ p.category }}</span>
          </div>
          <div class="ptitle">{{ p.title }}</div>
          <div class="pexc">{{ p.excerpt }}</div>
          <div v-if="p.tags?.length" class="ptags">
            <span class="tag" v-for="t in p.tags" :key="t">#{{ t }}</span>
          </div>
          <div class="pstats" @click.stop>
            <span>👁 {{ p.views }}</span>
            <span @click="toggleLike(p)" :style="{ color: p.isLiked ? 'var(--amber)' : 'var(--tx3)', cursor: 'pointer' }">
              👍 {{ p.likes }}
            </span>
            <span>💬 {{ p.comments }}</span>
          </div>
        </article>

        <div v-if="!loading && !posts.length" class="card" style="text-align:center; padding:40px">
          <div style="font-size:32px;">🦫</div>
          <div class="mt">暂无内容</div>
          <div class="ms">切换标签或稍后再来看看</div>
        </div>
      </div>
    </div>

    <!-- 右侧热榜 -->
    <aside class="hside">
      <div class="sec-lbl">本周热榜</div>
      <div v-for="(p, i) in hotTopics" :key="p.id" class="hot-row" @click="router.push({ name: 'post', params: { id: p.id } })">
        <div class="hot-n">{{ i + 1 }}</div>
        <div class="hot-t">{{ p.title }}</div>
      </div>

      <div class="sep"></div>
      <div class="sec-lbl">热门话题</div>
      <div class="tc">
        <span v-for="t in trending" :key="t.tag" class="tci" @click="router.push({ name: 'plaza', query: { tag: t.tag } })">
          #{{ t.tag }} <span style="color:var(--tx3); margin-left:4px">{{ t.count }}</span>
        </span>
      </div>

      <div class="sep"></div>
      <div class="feedback-box">
        <div class="sec-lbl">反馈与联系</div>
        <div style="font-size:11.5px; color:var(--tx2); line-height:1.7">
          有问题、意见或功能建议？<br />
          <a style="color:var(--al); cursor:pointer" @click="ui.openMsgDrawer('dm')">直接联系团队 →</a>
        </div>
      </div>
    </aside>
  </div>
</template>
