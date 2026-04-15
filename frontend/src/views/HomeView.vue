<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { PostApi } from '@/api/endpoints'
import type { Post } from '@/types'
import { useUiStore } from '@/stores/ui'

const router = useRouter()
const ui = useUiStore()

type FeedTab = 'recommend' | 'following' | 'latest' | 'featured' | 'video'
const tab = ref<FeedTab>('recommend')
const posts = ref<Post[]>([])
const hot = ref<Post[]>([])
const trending = ref<Array<{ tag: string; count: number }>>([])
const loading = ref(false)
const feedbackText = ref('')
const searchKw = ref('')
const searchFocused = ref(false)
const searchMode = ref<'kw' | 'ai'>('kw')

const hotKeywords = ['DeepSeek', 'LLaMA3', 'RAG', 'Agent', 'LoRA', 'MCP', 'Diffusion']

function doHomeSearch() {
  if (!searchKw.value.trim()) return
  ui.openSearch()
}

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

function submitFeedback() {
  if (!feedbackText.value.trim()) return
  feedbackText.value = ''
  ui.toast('🎉 反馈已提交，感谢你的参与！')
}

const defaultTrending: Array<{ tag: string; count: number }> = [
  { tag: 'LLM', count: 312 }, { tag: 'RAG', count: 221 }, { tag: '微调', count: 205 },
  { tag: 'Agent', count: 165 }, { tag: '多模态', count: 132 }, { tag: 'RLHF', count: 120 },
  { tag: 'Diffusion', count: 108 }, { tag: 'MCP', count: 96 }, { tag: 'DeepSeek', count: 88 }
]

const localFallback: Post[] = Array.from({ length: 6 }).map((_, i) => ({
  id: 'stub-' + i,
  title: ['从零实现 LLaMA3 架构：GQA 深度解析', 'RAG 系统从 Naive 到 Advanced', 'LoRA 微调实战指南', 'Agent 记忆系统设计', '扩散模型采样加速', '中文 VLM 训练心得'][i],
  excerpt: '本文从数学推导出发，逐步实现核心机制，结合工程实践给出完整代码实现。',
  author: { id: 'u0', username: 'deeplearner_zh', nickname: 'deeplearner_zh' },
  tags: [['LLM', 'Attention'], ['RAG', 'LangChain'], ['LoRA', 'PyTorch'], ['Agent', 'LLM'], ['Diffusion', 'DDPM'], ['VLM', '多模态']][i],
  type: 'article' as const,
  likes: [891, 1024, 342, 567, 234, 189][i],
  comments: [128, 87, 45, 63, 29, 41][i],
  views: [2400, 1800, 3100, 1200, 890, 1560][i],
  collects: 10,
  createdAt: new Date(Date.now() - i * 3600000 * 2).toISOString()
}))

const hotTopics = computed(() =>
  hot.value.length ? hot.value.slice(0, 7) :
  [
    { id: '1', title: '从MoE架构看Mixtral的工程取舍' },
    { id: '2', title: 'RLHF vs DPO：哪种对齐方法更实用' },
    { id: '3', title: '2025 AI工程师必学技能图谱' },
    { id: '4', title: 'Sora技术解密：视频生成核心挑战' },
    { id: '5', title: '向量数据库选型：Milvus vs Qdrant' },
    { id: '6', title: 'DeepSeek蒸馏技术全面剖析' },
    { id: '7', title: 'AI Agent工具调用最佳实践' },
  ]
)

const trendingTags = computed(() =>
  trending.value.length ? trending.value : defaultTrending
)

function formatTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3600000)
  if (h < 1) return '刚刚'
  if (h < 24) return `${h}小时前`
  return `${Math.floor(h / 24)}天前`
}
</script>

<template>
  <div id="page-home" class="page on" style="flex-direction:row">
    <!-- 主 Feed 区 -->
    <div class="hfeed">
      <!-- 内嵌主搜索框 -->
      <div class="home-search">
        <div class="home-search-bar" :class="{ focused: searchFocused }">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style="flex-shrink:0;color:var(--amber)">
            <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.5"/>
            <line x1="10.2" y1="10.2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          <input
            v-model="searchKw"
            class="home-sinp"
            placeholder="搜索帖子、模型、工具、用户..."
            @focus="searchFocused = true"
            @blur="searchFocused = false"
            @keydown.enter="doHomeSearch"
          />
          <div class="home-stog">
            <button class="home-stb" :class="{ on: searchMode === 'kw' }" @click="searchMode = 'kw'">关键词</button>
            <button class="home-stb" :class="{ on: searchMode === 'ai' }" @click="searchMode = 'ai'">AI</button>
          </div>
          <button v-if="searchKw" class="home-search-clear" @click="searchKw = ''">✕</button>
        </div>
        <!-- 热门搜索词 -->
        <div class="home-hot-kw">
          <span class="home-hot-lbl">热搜：</span>
          <span v-for="kw in hotKeywords" :key="kw" class="home-hot-tag" @click="searchKw = kw; doHomeSearch()">{{ kw }}</span>
        </div>
      </div>

      <div class="ftabs">
        <div class="ftab" :class="{ on: tab === 'recommend' }" @click="switchTab('recommend')">推荐</div>
        <div class="ftab" :class="{ on: tab === 'following' }" @click="switchTab('following')">关注</div>
        <div class="ftab" :class="{ on: tab === 'latest' }" @click="switchTab('latest')">最新</div>
        <div class="ftab" :class="{ on: tab === 'featured' }" @click="switchTab('featured')">热门</div>
        <div class="ftab" :class="{ on: tab === 'video' }" @click="switchTab('video')">视频</div>
      </div>

      <div class="flist">
        <template v-if="loading">
          <div v-for="i in 3" :key="i" class="pcard" style="opacity:.5">
            <div class="pmeta">
              <div class="ava a20" style="background:var(--s3)"></div>
              <span style="color:var(--tx3);font-size:11px">加载中…</span>
            </div>
            <div class="ptitle" style="background:var(--s2);height:16px;border-radius:4px;width:60%">&nbsp;</div>
          </div>
        </template>

        <article v-for="p in posts" :key="p.id" class="pcard" @click="router.push({ name: 'post', params: { id: p.id } })">
          <div class="pmeta">
            <div class="ava a20" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ (p.author.nickname || p.author.username).slice(0,1).toUpperCase() }}</div>
            <span style="font-size:11px; color:var(--tx2)">{{ p.author.nickname || p.author.username }}</span>
            <div class="dot"></div>
            <span style="font-size:10.5px; color:var(--tx3)">{{ formatTime(p.createdAt) }}</span>
            <span v-if="p.type === 'video'" class="tag t-bl" style="margin-left:auto">🎬 视频</span>
          </div>
          <div class="ptitle">{{ p.title }}</div>
          <div v-if="p.excerpt" class="pexc">{{ p.excerpt }}</div>
          <div v-if="p.tags?.length" class="ptags">
            <span class="tag" v-for="t in p.tags.slice(0,3)" :key="t">{{ t }}</span>
          </div>
          <div class="pstats" @click.stop>
            <span>👁 {{ p.views >= 1000 ? (p.views / 1000).toFixed(1) + 'k' : p.views }}</span>
            <span @click="toggleLike(p)" :style="{ color: p.isLiked ? 'var(--amber)' : '', cursor: 'pointer' }">
              👍 {{ p.likes >= 1000 ? (p.likes / 1000).toFixed(1) + 'k' : p.likes }}
            </span>
            <span>💬 {{ p.comments }}</span>
          </div>
        </article>

        <div v-if="!loading && !posts.length" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">🦫</div>
          <div style="font-size:13px; color:var(--tx2)">暂无内容</div>
          <div style="font-size:11.5px; color:var(--tx3); margin-top:4px">切换标签或稍后再来看看</div>
        </div>
      </div>
    </div>

    <!-- 右侧边栏 -->
    <div class="hside scr">
      <!-- 热门话题 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门话题</div>
        <div class="tc">
          <span v-for="t in trendingTags" :key="t.tag" class="tci"
            @click="router.push({ name: 'plaza', query: { tag: t.tag } })">
            {{ t.tag }}
          </span>
        </div>
      </div>

      <!-- 热门帖子 Top 7 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门帖子 Top 7</div>
        <div v-for="(p, i) in hotTopics" :key="p.id" class="hot-row"
          @click="router.push({ name: 'post', params: { id: p.id } })">
          <span class="hot-n">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="hot-t">{{ p.title }}</span>
        </div>
      </div>

      <!-- 平台公告 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">平台公告</div>
        <div style="background:var(--ad);border:.5px solid var(--amber);border-radius:8px;padding:10px">
          <div style="font-size:10.5px;color:var(--al);font-weight:500;margin-bottom:3px">🎉 笔记 AI 助手全面升级</div>
          <div style="font-size:10.5px;color:var(--tx2);line-height:1.6">支持收起展开 · 幽灵文本预测 · 场景路由</div>
        </div>
      </div>

      <!-- 社区共建反馈 -->
      <div class="feedback-box">
        <div style="font-size:12px;font-weight:500;color:var(--al);margin-bottom:6px">💡 社区共建</div>
        <div style="font-size:11px;color:var(--tx2);line-height:1.6;margin-bottom:8px">
          你的建议将推动社区进步！被采纳的建议将投入开发
        </div>
        <textarea class="fi" v-model="feedbackText" placeholder="描述你的建议或发现的问题..." style="height:48px;font-size:11px"></textarea>
        <div style="display:flex;gap:5px;margin-top:6px">
          <select class="fi" style="width:auto;font-size:10px;padding:3px 6px">
            <option>功能建议</option>
            <option>Bug 反馈</option>
            <option>体验优化</option>
            <option>内容举报</option>
          </select>
          <button class="btn btn-p btn-xs" @click="submitFeedback" style="margin-left:auto">提交反馈</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 内嵌主搜索框 ── */
.home-search {
  padding: 14px 16px 10px;
  border-bottom: .5px solid var(--bd);
  background: var(--bg);
  flex-shrink: 0;
}

.home-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--s1);
  border: .5px solid var(--bd2);
  border-radius: 10px;
  padding: 0 12px;
  height: 38px;
  transition: border-color .15s, box-shadow .15s;
}

.home-search-bar.focused {
  border-color: var(--amber);
  box-shadow: 0 0 0 2px var(--ad);
}

.home-sinp {
  flex: 1;
  background: none;
  border: none;
  font-size: 13.5px;
  color: var(--tx);
  font-family: var(--fn);
  outline: none;
}

.home-sinp::placeholder {
  color: var(--tx3);
}

.home-stog {
  display: flex;
  gap: 3px;
  flex-shrink: 0;
}

.home-stb {
  padding: 3px 9px;
  border-radius: 5px;
  font-size: 10.5px;
  border: .5px solid var(--bd2);
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
}

.home-stb.on {
  background: var(--amber);
  color: #1a0e00;
  border-color: var(--amber);
  font-weight: 500;
}

.home-search-clear {
  background: none;
  border: none;
  color: var(--tx3);
  font-size: 11px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  transition: color .12s;
}

.home-search-clear:hover {
  color: var(--tx2);
}

.home-hot-kw {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  flex-wrap: wrap;
}

.home-hot-lbl {
  font-size: 10.5px;
  color: var(--tx3);
  flex-shrink: 0;
}

.home-hot-tag {
  font-size: 10.5px;
  color: var(--tx2);
  cursor: pointer;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--s2);
  border: .5px solid var(--bd);
  transition: all .12s;
}

.home-hot-tag:hover {
  color: var(--al);
  border-color: var(--amber);
  background: var(--ad);
}
</style>
