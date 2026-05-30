<!-- 中文：帖子详情视图。展示帖子正文、作者信息、评论、点赞收藏与打赏等功能。 -->
<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PostApi, UserApi } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
import { useRewardAction } from '@/composables/useRewardAction'
import CoinRewardModal from '@/components/global/CoinRewardModal.vue'
import type { Post, Comment, UserProfile } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useLazyMarkdown } from '@/composables/useLazyMarkdown'
import { trackEvent } from '@/lib/track'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()
const isPreviewMode = computed(() => route.query.preview === '1')

// 数据
const post = ref<Post | null>(null)
const comments = ref<Comment[]>([])
const loading = ref(true)
const draft = ref('')
const replyTo = ref<Comment | null>(null)
const replyDraft = ref('')
const submitting = ref(false)
const { rewarding, rewarded, resetRewardState, submitReward } = useRewardAction()
const showCoinModal = ref(false)
const followSubmitting = ref(false)
const authorFollowed = ref(false)

// 阅读进度
const readProgress = ref(35)
const pdmainRef = ref<HTMLElement | null>(null)
const pdmainEl = ref<HTMLElement | null>(null)

// 目录（TOC）
interface TocItem { id: string; text: string; level: number; active: boolean }
const toc = ref<TocItem[]>([])
const activeTocId = ref('')

type SidebarPost = Pick<Post, 'id' | 'title' | 'excerpt' | 'likes' | 'views' | 'createdAt'>

// 右侧栏内容全部来自真实接口，不再使用静态推荐数据
const authorOtherPosts = ref<SidebarPost[]>([])
const relatedPosts = ref<SidebarPost[]>([])
const authorContentLoading = ref(false)

// fallback 帖子数据（API 未接入时展示）
const fallbackPost: Post = {
  id: 'demo',
  title: '从零实现 LLaMA3 架构：Group Query Attention 深度解析',
  contentMarkdown: `## 1. 背景与动机

标准的 Multi-Head Attention (MHA) 在推理时需要缓存所有 Key 和 Value 矩阵，随着序列长度和批次增大，KV Cache 的显存占用成为主要瓶颈。Group Query Attention (GQA) 通过将多个查询头共享少量 KV 头，在不显著损失质量的前提下大幅降低了显存压力。

## 2. 核心原理

设查询头数为 \`h\`，KV 头数为 \`g\`（g ≤ h），当 g=1 时退化为 MQA，当 g=h 时等价于 MHA。LLaMA3 采用 GQA with g=8。

### 2.1 数学推导

对于每个查询头 $q_i$，其对应的 KV 头索引为 $\\lfloor i \\cdot g / h \\rfloor$，即每 $h/g$ 个查询头共享同一对 KV 头。

### 2.2 代码实现

\`\`\`python
import torch
import torch.nn as nn
import torch.nn.functional as F

class GroupQueryAttention(nn.Module):
    def __init__(self, d_model, n_heads, n_kv_heads):
        super().__init__()
        self.n_heads = n_heads
        self.n_kv_heads = n_kv_heads
        self.head_dim = d_model // n_heads
        self.n_rep = n_heads // n_kv_heads  # 每组重复次数

        self.wq = nn.Linear(d_model, n_heads * self.head_dim, bias=False)
        self.wk = nn.Linear(d_model, n_kv_heads * self.head_dim, bias=False)
        self.wv = nn.Linear(d_model, n_kv_heads * self.head_dim, bias=False)
        self.wo = nn.Linear(n_heads * self.head_dim, d_model, bias=False)

    def repeat_kv(self, x, n_rep):
        bs, slen, n_kv_heads, head_dim = x.shape
        if n_rep == 1:
            return x
        return x[:, :, :, None, :].expand(
            bs, slen, n_kv_heads, n_rep, head_dim
        ).reshape(bs, slen, n_kv_heads * n_rep, head_dim)

    def forward(self, x):
        bsz, seqlen, _ = x.shape
        xq = self.wq(x).view(bsz, seqlen, self.n_heads, self.head_dim)
        xk = self.wk(x).view(bsz, seqlen, self.n_kv_heads, self.head_dim)
        xv = self.wv(x).view(bsz, seqlen, self.n_kv_heads, self.head_dim)

        # 扩展 KV 头以匹配 Q 头数量
        xk = self.repeat_kv(xk, self.n_rep)
        xv = self.repeat_kv(xv, self.n_rep)

        # 标准注意力计算
        xq = xq.transpose(1, 2)
        xk = xk.transpose(1, 2)
        xv = xv.transpose(1, 2)

        output = F.scaled_dot_product_attention(xq, xk, xv)
        output = output.transpose(1, 2).contiguous().view(bsz, seqlen, -1)
        return self.wo(output)
\`\`\`

## 3. 实验结果

在 LLaMA-7B 规模上，GQA (g=8) 相比 MHA 推理吞吐提升约 **2.3×**，MMLU 基准下降不超过 0.5%。KV Cache 显存从 48GB 降至 6GB。

| 模型配置 | KV Cache 显存 | 推理吞吐 | MMLU |
|---------|-------------|---------|------|
| MHA (g=32) | 48 GB | 1.0× | 68.2% |
| GQA (g=8) | 12 GB | 1.8× | 67.9% |
| GQA (g=4) | 6 GB | 2.3× | 67.7% |
| MQA (g=1) | 1.5 GB | 3.1× | 66.8% |

## 4. 总结

GQA 是一种在推理效率和模型质量之间取得良好平衡的注意力机制。通过合理选择 KV 头数，可以在几乎不损失性能的情况下大幅降低显存占用和提升推理速度。`,
  tags: ['LLM', 'PyTorch', 'Attention'],
  isPaid: false,
  likes: 891,
  views: 12400,
  isLiked: false,
  isBookmarked: false,
  createdAt: new Date('2024-04-01').toISOString(),
  author: {
    id: 'author1',
    username: 'deeplearner_zh',
    nickname: 'deeplearner_zh',
    avatar: undefined,
    bio: '专注大语言模型架构与高效推理。',
    followersCount: 12400,
    postsCount: 23,
    likesCount: 8400,
  },
  commentsCount: 47,
  comments: 47,
  type: 'article' as const,
  excerpt: '',
  collects: 0,
}

const fallbackComments: Comment[] = [
  {
    id: 'c1',
    postId: 'demo',
    content: '非常清晰！请问 repeat_kv 会有额外显存开销吗？',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    likes: 12,
    isLiked: false,
    author: { id: 'u1', username: 'rl_researcher', nickname: 'rl_researcher', avatar: undefined },
    replies: [
      {
        id: 'c1r1',
        postId: 'demo',
        content: 'repeat_kv 只是在前向传播时扩展张量，不会增加参数量，但会有少量计算开销，通常可以忽略不计。',
        createdAt: new Date(Date.now() - 1800000).toISOString(),
        likes: 8,
        isLiked: false,
        author: { id: 'author1', username: 'deeplearner_zh', nickname: 'deeplearner_zh', avatar: undefined },
        replies: [],
      }
    ],
  },
  {
    id: 'c2',
    postId: 'demo',
    content: '能补充不同 batch_size 下的对比数据吗？',
    createdAt: new Date(Date.now() - 10800000).toISOString(),
    likes: 8,
    isLiked: false,
    author: { id: 'u2', username: 'wangwu_ai', nickname: 'wangwu_ai', avatar: undefined },
    replies: [],
  },
  {
    id: 'c3',
    postId: 'demo',
    content: '代码写得很清晰，特别是 repeat_kv 的实现，一看就懂！',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    likes: 15,
    isLiked: false,
    author: { id: 'u3', username: 'ml_engineer_sz', nickname: 'ml_engineer_sz', avatar: undefined },
    replies: [],
  },
]

async function load() {
  loading.value = true
    resetRewardState()

  authorFollowed.value = false
  try {
    const [postData, commentsData] = await Promise.all([
      PostApi.detail(route.params.id as string, isPreviewMode.value ? { preview: '1' } : undefined),
      PostApi.comments(route.params.id as string),
    ])
    post.value = postData
    // 兼容后端返回 { total, items } 或直接返回数组两种形态
    comments.value = Array.isArray(commentsData)
      ? commentsData
      : ((commentsData as unknown as { items?: Comment[] })?.items ?? [])
    // 浏览埋点 → 个人中心历史记录
    if (postData?.id && postData.id !== 'demo') {
      trackEvent('community.post.viewed', {
        id: postData.id,
        title: postData.title,
      })
    }
    await loadSidebarData(postData)
  } catch {
    // API 未接入时使用 fallback 数据
    post.value = fallbackPost
    comments.value = fallbackComments
  } finally {
    loading.value = false
    // 渲染完成后生成 TOC
    await nextTick()
    generateToc()
  }
}

// 生成目录
function generateToc() {
  const container = document.querySelector('.pd-body')
  if (!container) return
  const headings = container.querySelectorAll('h1, h2, h3, h4')
  toc.value = Array.from(headings).map((h, i) => {
    const id = `heading-${i}`
    h.id = id
    return {
      id,
      text: h.textContent || '',
      level: parseInt(h.tagName[1]),
      active: i === 0,
    }
  })
  if (toc.value.length > 0) activeTocId.value = toc.value[0].id
}

// 滚动到标题
function scrollToHeading(id: string) {
  const el = document.getElementById(id)
  const container = pdmainRef.value
  if (el && container) {
    const top = el.offsetTop - 20
    container.scrollTo({ top, behavior: 'smooth' })
    activeTocId.value = id
  }
}

// 监听滚动更新进度和 TOC 高亮
function onScroll() {
  const container = pdmainRef.value
  if (!container) return
  const { scrollTop, scrollHeight, clientHeight } = container
  const progress = scrollHeight <= clientHeight ? 100 : (scrollTop / (scrollHeight - clientHeight)) * 100
  readProgress.value = Math.round(progress)

  // 更新 TOC 高亮
  for (let i = toc.value.length - 1; i >= 0; i--) {
    const el = document.getElementById(toc.value[i].id)
    if (el && el.offsetTop - 60 <= scrollTop) {
      activeTocId.value = toc.value[i].id
      break
    }
  }
}

onMounted(() => {
  load()
  // 绑定滚动事件
  setTimeout(() => {
    if (pdmainEl.value) {
      pdmainRef.value = pdmainEl.value
      pdmainEl.value.addEventListener('scroll', onScroll, { passive: true })
    }
  }, 100)
})

onUnmounted(() => {
  if (pdmainEl.value) pdmainEl.value.removeEventListener('scroll', onScroll)
})

// 点赞
async function toggleLike() {
  if (!post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (post.value.id === 'demo') {
    ui.toast('演示内容暂不支持点赞', 'info')
    return
  }
  post.value.isLiked = !post.value.isLiked
  post.value.likes += post.value.isLiked ? 1 : -1
  ui.toast(post.value.isLiked ? '👍 已点赞' : '取消点赞')
  try {
    await PostApi.like(post.value.id)
  } catch {
    // 回滚
    post.value.isLiked = !post.value.isLiked
    post.value.likes += post.value.isLiked ? 1 : -1
  }
}

// 收藏
const showBookmarkModal = ref(false)
function toggleBookmark() {
  if (!post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (post.value.id === 'demo') {
    ui.toast('帖子内容尚未加载完成，暂时无法收藏', 'warning')
    return
  }
  showBookmarkModal.value = true
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  if (post.value) post.value.isBookmarked = result.bookmarked
}

function openRewardPost() {
  if (!post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  showCoinModal.value = true
}

async function confirmRewardPost(payload: { points: number; amount: number; message: string }) {
  if (!post.value) return
  const ok = await submitReward({
    targetType: 'post',
    targetId: post.value.id,
    points: payload.points,
    amount: payload.amount,
    message: payload.message,
    actionLabel: '投币',
    successLabel: '投币成功',
    onApplied: () => {
      if (!post.value) return
      post.value.rewardPoints = Number(post.value.rewardPoints || 0) + payload.points
      post.value.rewardAmount = Number(post.value.rewardAmount || 0) + payload.amount
      post.value.rewardsCount = Number(post.value.rewardsCount || 0) + 1
    }
  })
  if (ok) showCoinModal.value = false
}

async function toggleAuthorFollow() {
  if (!post.value?.author?.id || followSubmitting.value || isSelfAuthor.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    followSubmitting.value = true
    const result = await UserApi.follow(post.value.author.id)
    const before = authorFollowed.value
    authorFollowed.value = result.following
    if (before !== result.following) {
      const currentFollowers = Number(post.value.author.followersCount ?? post.value.author.followers ?? 0)
      const nextFollowers = Math.max(0, currentFollowers + (result.following ? 1 : -1))
      post.value.author.followersCount = nextFollowers
      post.value.author.followers = nextFollowers
    }
    ui.toast(result.following ? `已关注 ${authorDisplayName(post.value.author)}` : `已取消关注 ${authorDisplayName(post.value.author)}`, result.following ? 'success' : 'info')
  } catch (error: any) {
    ui.toast(error?.message || '关注状态更新失败', 'warning')
  } finally {
    followSubmitting.value = false
  }
}

// 举报
function reportPost() {
  if (!post.value) return
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  ui.openReport({
    targetType: 'post',
    targetId: post.value.id,
    targetTitle: post.value.title || '帖子',
  })
}

function share() {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(window.location.href)
    ui.toast('链接已复制到剪贴板', 'success')
  } else {
    ui.toast('请手动复制地址栏链接')
  }
}

// 回顶部
function scrollToTop() {
  pdmainRef.value?.scrollTo({ top: 0, behavior: 'smooth' })
}

// 发布评论
async function submitComment() {
  if (!draft.value.trim() || !post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  submitting.value = true
  try {
    const c = await PostApi.addComment(post.value.id, draft.value)
    comments.value.unshift(c)
    draft.value = ''
    if (post.value) post.value.commentsCount = (post.value.commentsCount || 0) + 1
    ui.toast('评论已发布', 'success')
  } catch {
    // fallback：直接插入本地评论
    const localComment: Comment = {
      id: `local-${Date.now()}`,
      postId: post.value?.id || 'unknown',
      content: draft.value,
      createdAt: new Date().toISOString(),
      likes: 0,
      isLiked: false,
      author: {
        id: auth.user?.id || 'me',
      username: auth.user?.username || auth.user?.nickname || 'me',
      nickname: auth.user?.nickname || '我',
      avatar: auth.user?.avatar,
      },
      replies: [],
    }
    comments.value.unshift(localComment)
    draft.value = ''
    ui.toast('评论已发布', 'success')
  } finally {
    submitting.value = false
  }
}

// 回复评论
function openReply(comment: Comment) {
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  replyTo.value = replyTo.value?.id === comment.id ? null : comment
  replyDraft.value = ''
}

async function submitReply(comment: Comment) {
  if (!replyDraft.value.trim()) return
  const reply: Comment = {
    id: `reply-${Date.now()}`,
    postId: comment.postId || 'unknown',
    content: replyDraft.value,
    createdAt: new Date().toISOString(),
    likes: 0,
    isLiked: false,
    author: {
      id: auth.user?.id || 'me',
      username: auth.user?.username || auth.user?.nickname || 'me',
      nickname: auth.user?.nickname || '我',
      avatar: auth.user?.avatar,
    },
    replies: [],
  }
  if (!comment.replies) comment.replies = []
  comment.replies.push(reply)
  replyDraft.value = ''
  replyTo.value = null
  ui.toast('回复已发布', 'success')
}

// 点赞评论
function likeComment(comment: Comment) {
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  comment.isLiked = !comment.isLiked
  comment.likes += comment.isLiked ? 1 : -1
}

// 格式化时间
function formatTime(dateStr: string): string {
  const date = new Date(dateStr)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`
  if (diff < 2592000000) return `${Math.floor(diff / 86400000)}天前`
  return date.toLocaleDateString('zh-CN')
}

// 估算阅读时间
const readingTime = computed(() => {
  const text = post.value?.contentMarkdown || ''
  const words = text.length
  const minutes = Math.ceil(words / 400)
  return `预计 ${minutes} 分钟`
})

const isSelfAuthor = computed(() => Boolean(auth.user?.id && post.value?.author?.id && auth.user.id === post.value.author.id))

function toSidebarPost(item: Post): SidebarPost {
  return {
    id: item.id,
    title: item.title,
    excerpt: item.excerpt,
    likes: Number(item.likes || 0),
    views: Number(item.views || 0),
    createdAt: item.createdAt,
  }
}

function normalizeAuthorProfile(profile: UserProfile, fallback: UserProfile): UserProfile {
  return {
    ...fallback,
    ...profile,
    followersCount: Number(profile.followersCount ?? profile.followers ?? fallback.followersCount ?? fallback.followers ?? 0),
    followers: Number(profile.followers ?? profile.followersCount ?? fallback.followers ?? fallback.followersCount ?? 0),
    postsCount: Number(profile.postsCount ?? fallback.postsCount ?? 0),
    likesCount: Number(profile.likesCount ?? fallback.likesCount ?? 0),
  }
}

async function loadSidebarData(postData: Post) {
  authorOtherPosts.value = []
  relatedPosts.value = []
  authorContentLoading.value = true

  const authorId = postData.author?.id
  if (!authorId) {
    authorContentLoading.value = false
    return
  }

  const relatedQuery = postData.tags?.[0]
    ? { tag: postData.tags[0], pageSize: 8, sort: 'hot' as const }
    : { pageSize: 8, sort: 'hot' as const }

  try {
    const [profileResult, authorPostsResult, relatedPostsResult] = await Promise.allSettled([
      UserApi.profile(authorId),
      PostApi.list({ author: authorId, pageSize: 6, sort: 'latest' }),
      PostApi.list(relatedQuery),
    ])

    if (profileResult.status === 'fulfilled' && post.value?.author?.id === authorId) {
      post.value.author = normalizeAuthorProfile(profileResult.value, post.value.author)
      authorFollowed.value = Boolean(profileResult.value.isFollowing)
    } else {
      authorFollowed.value = Boolean(postData.author?.isFollowing)
    }

    if (authorPostsResult.status === 'fulfilled') {
      authorOtherPosts.value = (authorPostsResult.value.items || [])
        .filter((item) => item.id !== postData.id)
        .slice(0, 3)
        .map(toSidebarPost)
    }

    if (relatedPostsResult.status === 'fulfilled') {
      relatedPosts.value = (relatedPostsResult.value.items || [])
        .filter((item) => item.id !== postData.id)
        .slice(0, 4)
        .map(toSidebarPost)
    }
  } finally {
    authorContentLoading.value = false
  }
}

function authorDisplayName(author?: UserProfile): string {
  return author?.nickname || author?.username || '用户'
}

function authorInitial(author?: UserProfile): string {
  return authorDisplayName(author).charAt(0).toUpperCase() || '用'
}

function authorSubtitle(author?: UserProfile): string {
  return author?.headline || author?.bio || authorRoleLabel(author?.role)
}

function authorRoleLabel(role?: UserProfile['role']): string {
  const map: Record<string, string> = {
    admin: '管理员',
    moderator: '版主',
    creator: '创作者',
    user: '社区成员',
  }
  return role ? map[role] || '社区成员' : '社区成员'
}

function formatCompactCount(value?: number): string {
  const n = Number(value || 0)
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}w`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${n}`
}

// Markdown 渲染
const markdownSource = computed(() => post.value?.contentMarkdown || '')
const { html } = useLazyMarkdown(markdownSource)

// html 渲染完成后重新生成 TOC（useLazyMarkdown 是异步的，不能在 nextTick 里直接抓 DOM）
watch(html, async () => {
  await nextTick()
  generateToc()
})

// 作者头像颜色
function authorColor(name: string): string {
  const colors = [
    'linear-gradient(135deg,#5a9fd4,#2a5aa0)',
    'linear-gradient(135deg,#d4844a,#a86024)',
    'linear-gradient(135deg,#9b5cda,#5a2a8a)',
    'linear-gradient(135deg,#22c55e,#15803d)',
    'linear-gradient(135deg,var(--teal),#0d6e55)',
  ]
  const idx = (name.charCodeAt(0) || 0) % colors.length
  return colors[idx]
}
</script>

<template>
  <div class="pd-page">
    <div v-if="isPreviewMode" class="preview-mode-bar">
      ⚠️ 预览模式 — 此内容尚未发布，仅供内容审核查看，普通用户无法访问
    </div>
    <!-- 左侧目录导航 -->
    <div class="pdtoc scr">
      <div style="margin-bottom:11px">
        <button class="btn btn-g btn-xs" @click="router.back()">← 返回</button>
      </div>
      <div class="sec-lbl" style="margin-bottom:7px">目录</div>
      <template v-if="toc.length > 0">
        <div
          v-for="item in toc"
          :key="item.id"
          class="toci"
          :class="[
            { on: activeTocId === item.id },
            item.level === 3 ? 'toci-h2' : '',
            item.level === 4 ? 'toci-h3' : '',
          ]"
          @click="scrollToHeading(item.id)"
        >{{ item.text }}</div>
      </template>
      <template v-else>
        <div style="font-size:11px;color:var(--tx3);padding:4px 0">暂无目录</div>
      </template>
    </div>

    <!-- 中间主内容 -->
    <div class="pdmain" ref="pdmainEl">
      <!-- 阅读进度条 -->
      <div class="rbar">
        <div class="rfill" :style="{ width: readProgress + '%' }"></div>
      </div>

      <div class="pdin">
        <!-- 加载中 -->
        <div v-if="loading" class="pd-loading">
          <div class="pd-loading-title"></div>
          <div class="pd-loading-meta"></div>
          <div class="pd-loading-body"></div>
        </div>

        <!-- 帖子内容 -->
        <template v-else-if="post">
          <!-- 标题行 -->
          <div class="pdtitle-row">
            <div class="pdtitle">{{ post.title }}</div>
            <div class="pdtitle-tags">
              <span v-for="t in post.tags" :key="t" class="tag">{{ t }}</span>
              <span v-if="post.isPaid" class="tag t-am">付费</span>
            </div>
          </div>

          <!-- 作者元信息 -->
          <div class="pdmeta">
            <div
              class="ava a28"
              :style="{ background: authorColor(post.author.nickname) }"
              style="cursor:pointer"
              @click="router.push({ name: 'author', params: { id: post.author.id } })"
            >{{ post.author.nickname[0].toUpperCase() }}</div>
            <span
              style="font-size:12.5px;color:var(--tx);cursor:pointer"
              @click="router.push({ name: 'author', params: { id: post.author.id } })"
            >{{ post.author.nickname }}</span>
            <div class="dot"></div>
            <span style="font-size:10.5px;color:var(--tx3)">{{ new Date(post.createdAt).toLocaleDateString('zh-CN') }}</span>
            <div class="dot"></div>
            <span style="font-size:10.5px;color:var(--tx3)">{{ readingTime }}</span>
            <div class="dot"></div>
            <span style="font-size:10.5px;color:var(--tx3)">👁 {{ post.views?.toLocaleString() || 0 }}</span>
          </div>

          <!-- 正文 -->
          <div class="pd-body md-body" v-html="html"></div>

          <!-- 帖子底部标签 -->
          <div class="pd-footer-tags" v-if="post.tags?.length">
            <span v-for="t in post.tags" :key="t" class="tag" style="cursor:pointer">{{ t }}</span>
          </div>

          <!-- 评论区 -->
          <div class="cmt-sec">
            <div class="cmt-sec-title">评论 ({{ post.commentsCount || comments.length }})</div>

            <!-- 发表评论 -->
            <div class="cmtia">
              <div class="ava a28" :style="{ background: auth.user ? authorColor(auth.user.nickname) : 'var(--s3)' }">
                {{ auth.user?.nickname?.[0]?.toUpperCase() || '?' }}
              </div>
              <div style="flex:1">
                <textarea
                  class="cmti"
                  v-model="draft"
                  placeholder="写下你的见解... 支持 Markdown"
                  @keydown.ctrl.enter="submitComment"
                ></textarea>
                <div class="cmtacts">
                  <span style="font-size:10.5px;color:var(--tx3)">Ctrl+Enter 快速发布</span>
                  <button class="btn btn-p btn-xs" :disabled="submitting || !draft.trim()" @click="submitComment">
                    {{ submitting ? '发布中...' : '发布' }}
                  </button>
                </div>
              </div>
            </div>

            <!-- 评论列表 -->
            <div v-if="comments.length === 0" class="cmt-empty">
              暂无评论，快来抢沙发吧 🛋️
            </div>

            <div v-for="comment in comments" :key="comment.id" class="cmtitem">
              <!-- 评论主体 -->
              <div class="cmtmeta">
                <div class="ava a22" :style="{ background: authorColor(comment.author?.nickname || '匿') }">
                  {{ (comment.author?.nickname || '匿')[0].toUpperCase() }}
                </div>
                <span style="font-size:12px;color:var(--tx);margin-left:5px;font-weight:500">{{ comment.author?.nickname || '匿名用户' }}</span>
                <span style="font-size:10.5px;color:var(--tx3);margin-left:4px">{{ formatTime(comment.createdAt) }}</span>
              </div>
              <div class="cmttxt">{{ comment.content }}</div>
              <div class="cmtba">
                <span
                  class="cmtba-btn"
                  :class="{ 'cmtba-liked': comment.isLiked }"
                  @click="likeComment(comment)"
                >👍 {{ comment.likes }}</span>
                <span class="cmtba-btn" @click="openReply(comment)">回复</span>
              </div>

              <!-- 回复输入框 -->
              <div v-if="replyTo?.id === comment.id" class="cmt-reply-input">
                <textarea
                  class="cmti"
                  v-model="replyDraft"
                  :placeholder="`回复 @${comment.author?.nickname || '匿名用户'}...`"
                  rows="2"
                  @keydown.ctrl.enter="submitReply(comment)"
                ></textarea>
                <div class="cmtacts">
                  <button class="btn btn-g btn-xs" @click="replyTo = null">取消</button>
                  <button class="btn btn-p btn-xs" :disabled="!replyDraft.trim()" @click="submitReply(comment)">回复</button>
                </div>
              </div>

              <!-- 嵌套回复 -->
              <div v-if="comment.replies?.length" class="cmt-replies">
                <div v-for="reply in comment.replies" :key="reply.id" class="cmtitem cmtitem-reply">
                  <div class="cmtmeta">
                    <div class="ava a20" :style="{ background: authorColor(reply.author?.nickname || '匿') }">
                      {{ (reply.author?.nickname || '匿')[0].toUpperCase() }}
                    </div>
                    <span style="font-size:11.5px;color:var(--tx);margin-left:5px;font-weight:500">{{ reply.author?.nickname || '匿名用户' }}</span>
                    <span style="font-size:10px;color:var(--tx3);margin-left:4px">{{ formatTime(reply.createdAt) }}</span>
                  </div>
                  <div class="cmttxt" style="font-size:12px">{{ reply.content }}</div>
                  <div class="cmtba">
                    <span
                      class="cmtba-btn"
                      :class="{ 'cmtba-liked': reply.isLiked }"
                      @click="likeComment(reply)"
                    >👍 {{ reply.likes }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- 404 -->
        <div v-else class="pd-not-found">
          <div style="font-size:48px;margin-bottom:12px">📄</div>
          <div style="font-size:16px;font-weight:500;color:var(--tx);margin-bottom:6px">帖子不存在</div>
          <div style="font-size:12.5px;color:var(--tx3);margin-bottom:16px">该帖子可能已被删除或链接有误</div>
          <button class="btn btn-p btn-sm" @click="router.push('/')">返回首页</button>
        </div>
      </div>
    </div>

    <!-- 右侧作者栏 -->
    <div class="pdright scr">
      <template v-if="post && post.id !== 'demo'">
        <!-- 作者卡片 -->
        <div class="authprof">
          <div class="authprof-top">
            <div
              class="ava author-avatar"
              :style="{ background: authorColor(authorDisplayName(post.author)) }"
              @click="router.push({ name: 'author', params: { id: post.author.id } })"
            >
              <img v-if="post.author.avatar" :src="post.author.avatar" :alt="authorDisplayName(post.author)" />
              <span v-else>{{ authorInitial(post.author) }}</span>
            </div>
            <div class="authprof-id">
              <button class="auth-name" @click="router.push({ name: 'author', params: { id: post.author.id } })">{{ authorDisplayName(post.author) }}</button>
              <div class="auth-fans">{{ formatCompactCount(post.author.followersCount || post.author.followers || 0) }} 粉丝</div>
            </div>
          </div>
          <div class="auth-bio">{{ authorSubtitle(post.author) }}</div>
          <div class="auth-stats">
            <div class="auth-stat">
              <div class="auth-stat-num">{{ formatCompactCount(post.author.postsCount || 0) }}</div>
              <div class="auth-stat-label">文章</div>
            </div>
            <div class="auth-stat">
              <div class="auth-stat-num">{{ formatCompactCount(post.author.likesCount || 0) }}</div>
              <div class="auth-stat-label">获赞</div>
            </div>
            <div class="auth-stat">
              <div class="auth-stat-num">{{ formatCompactCount(post.author.followersCount || post.author.followers || 0) }}</div>
              <div class="auth-stat-label">粉丝</div>
            </div>
          </div>
          <button v-if="!isSelfAuthor" class="btn btn-p btn-sm auth-follow" :class="{ 'btn-g': authorFollowed }" :disabled="followSubmitting" @click="toggleAuthorFollow()">{{ followSubmitting ? '处理中...' : authorFollowed ? '已关注' : '关注' }}</button>

          <!-- TA 的其他文章 -->
          <div class="acmore">
            <div class="acmore-t">TA 的其他文章</div>
            <template v-if="authorOtherPosts.length">
              <button v-for="ap in authorOtherPosts" :key="ap.id" class="acmi" @click="router.push({ name: 'post', params: { id: ap.id } })">
                <span class="acmi-title">{{ ap.title }}</span>
                <span class="acmi-meta">{{ formatCompactCount(ap.views) }} 浏览 · {{ formatCompactCount(ap.likes) }} 赞</span>
              </button>
            </template>
            <template v-else>
              <div class="acmi-empty">{{ authorContentLoading ? '正在加载...' : '暂无其他文章' }}</div>
            </template>
          </div>
        </div>

        <!-- 相关推荐 -->
        <div class="related-card">
          <div class="sec-lbl">相关推荐</div>
          <template v-if="relatedPosts.length">
            <button v-for="r in relatedPosts" :key="r.id" class="hot-row related-row" @click="router.push({ name: 'post', params: { id: r.id } })">
              <span class="hot-n">→</span>
              <span class="hot-t">{{ r.title }}</span>
            </button>
          </template>
          <div v-else class="acmi-empty">{{ authorContentLoading ? '正在加载...' : '暂无相关推荐' }}</div>
        </div>
      </template>
    </div>

    <!-- 底部操作栏（固定在视口底部，与中间内容居中对齐） -->
    <div class="pdbar-wrapper" v-if="post">
    <div class="pdbar">
      <div class="pdact" :class="{ on: post.isLiked }" @click="toggleLike">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg></div>
        <div class="pdact-lbl">{{ post.likes }}</div>
      </div>
      <div class="pdact" :class="{ on: post.isBookmarked }" @click="toggleBookmark">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></div>
        <div class="pdact-lbl">收藏</div>
      </div>
      <BookmarkModal
        v-if="post && post.id !== 'demo'"
        :visible="showBookmarkModal"
        @update:visible="showBookmarkModal = $event"
        target-type="post"
        :target-id="post.id"
        :target-title="post.title"
        :target-cover="(post as any).cover"
        @done="onBookmarkDone"
      />
      <div class="pdact" @click="share">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></div>
        <div class="pdact-lbl">分享</div>
      </div>
      <div class="pdact" :class="{ on: rewarded }" @click="openRewardPost">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><text x="12" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">¥</text></svg></div>
        <div class="pdact-lbl">{{ rewarding ? '处理中...' : rewarded ? `已投币 ${post.rewardPoints || 0}` : `投币 ${post.rewardPoints || 0}` }}</div>
      </div>
      <div class="pdact" @click="reportPost">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg></div>
        <div class="pdact-lbl">举报</div>
      </div>
      <div class="pdact" @click="scrollToTop">
        <div class="pdact-ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg></div>
        <div class="pdact-lbl">顶部</div>
      </div>
    </div>
    </div>

    <CoinRewardModal
      :model-value="showCoinModal"
      :loading="rewarding"
      :target-title="post?.title || '帖子内容'"
      :target-subtitle="post?.author?.nickname ? `作者：${post.author.nickname}` : '为喜欢的帖子投币支持一下'"
      target-icon="📝"
      target-accent="linear-gradient(135deg, rgba(95, 132, 255, .28), rgba(133, 174, 255, .14))"
      @update:model-value="showCoinModal = $event"
      @confirm="confirmRewardPost"
    />
  </div>
</template>

<style scoped>
/* ── 整体布局 ── */
.pd-page {
  display: flex;
  flex: 1;
  overflow: hidden;
  min-height: 0;
  position: relative;
  flex-direction: row;
}

/* ── 左侧目录 ── */
.pdtoc {
  width: 180px;
  background: var(--s1);
  border-right: .5px solid var(--bd);
  padding: 14px;
  overflow-y: auto;
  flex-shrink: 0;
}

.toci {
  padding: 5px 8px;
  font-size: 11px;
  color: var(--tx3);
  cursor: pointer;
  border-left: 2px solid transparent;
  transition: all .12s;
  margin-bottom: 2px;
  border-radius: 0 4px 4px 0;
}

.toci:hover { color: var(--tx2); }
.toci.on { color: var(--al); border-left-color: var(--amber); }
.toci-h2 { padding-left: 16px; font-size: 10.5px; }
.toci-h3 { padding-left: 24px; font-size: 10px; }

/* ── 中间主内容 ── */
.pdmain {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  position: relative;
  min-height: 0;
}

.rbar {
  height: 2px;
  background: var(--s2);
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 10;
}

.rfill {
  height: 100%;
  background: var(--amber);
  width: 0%;
  transition: width .1s;
}

.pdin {
  flex: 1;
  padding: 28px 40px 80px;
  max-width: 860px;
  margin: 0 auto;
  width: 100%;
}

/* ── 标题行 ── */
.pdtitle-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.pdtitle {
  font-size: 22px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.4;
  flex: 1;
  font-family: var(--fs);
}

.pdtitle-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  flex-shrink: 0;
  padding-top: 4px;
}

/* ── 作者元信息 ── */
.pdmeta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 20px;
  flex-wrap: wrap;
}

/* ── 正文 ── */
.pd-body {
  line-height: 1.85;
  color: var(--tx);
}

.pd-body :deep(h1),
.pd-body :deep(h2),
.pd-body :deep(h3),
.pd-body :deep(h4) {
  font-family: var(--fs);
  font-weight: 600;
  color: var(--tx);
  margin: 28px 0 12px;
  line-height: 1.4;
}

.pd-body :deep(h1) { font-size: 22px; }
.pd-body :deep(h2) { font-size: 18px; border-bottom: .5px solid var(--bd); padding-bottom: 8px; }
.pd-body :deep(h3) { font-size: 15px; }
.pd-body :deep(h4) { font-size: 13.5px; }

.pd-body :deep(p) {
  font-size: 14px;
  color: var(--tx2);
  margin: 0 0 14px;
  line-height: 1.85;
}

.pd-body :deep(code) {
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 12.5px;
  background: var(--s2);
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--al);
}

.pd-body :deep(pre) {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 8px;
  padding: 16px;
  overflow-x: auto;
  margin: 16px 0;
}

.pd-body :deep(pre code) {
  background: none;
  padding: 0;
  color: var(--tx);
  font-size: 12.5px;
}

.pd-body :deep(blockquote) {
  border-left: 3px solid var(--amber);
  padding: 8px 16px;
  margin: 16px 0;
  background: rgba(212, 132, 74, .06);
  border-radius: 0 6px 6px 0;
  color: var(--tx2);
  font-size: 13.5px;
}

.pd-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 16px 0;
  font-size: 13px;
}

.pd-body :deep(th) {
  background: var(--s2);
  color: var(--tx);
  font-weight: 500;
  padding: 8px 12px;
  border: .5px solid var(--bd);
  text-align: left;
}

.pd-body :deep(td) {
  padding: 8px 12px;
  border: .5px solid var(--bd);
  color: var(--tx2);
}

.pd-body :deep(tr:hover td) {
  background: var(--s1);
}

.pd-body :deep(a) {
  color: var(--al);
  text-decoration: none;
}

.pd-body :deep(a:hover) {
  text-decoration: underline;
}

.pd-body :deep(ul),
.pd-body :deep(ol) {
  padding-left: 20px;
  margin: 0 0 14px;
  color: var(--tx2);
  font-size: 14px;
  line-height: 1.85;
}

.pd-body :deep(strong) {
  color: var(--al);
  font-weight: 600;
}

.pd-body :deep(hr) {
  border: none;
  border-top: .5px solid var(--bd);
  margin: 24px 0;
}

/* ── 底部标签 ── */
.pd-footer-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin: 24px 0;
  padding-top: 16px;
  border-top: .5px solid var(--bd);
}

/* ── 评论区 ── */
.cmt-sec {
  margin-top: 32px;
  padding-top: 24px;
  border-top: .5px solid var(--bd);
}

.cmt-sec-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--tx);
  margin-bottom: 13px;
}

.cmtia {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
  align-items: flex-start;
}

.cmti {
  width: 100%;
  min-height: 72px;
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 12.5px;
  color: var(--tx);
  resize: vertical;
  font-family: inherit;
  transition: border-color .15s;
  display: block;
}

.cmti:focus {
  outline: none;
  border-color: var(--amber);
}

.cmtacts {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 6px;
}

.cmtitem {
  padding: 12px 0;
  border-bottom: .5px solid var(--bd);
}

.cmtitem:last-child {
  border-bottom: none;
}

.cmtitem-reply {
  padding: 8px 0 8px 12px;
  border-bottom: none;
  border-left: 2px solid var(--bd);
  margin-left: 8px;
}

.cmtmeta {
  display: flex;
  align-items: center;
  margin-bottom: 5px;
}

.cmttxt {
  font-size: 12.5px;
  color: var(--tx2);
  line-height: 1.65;
  margin-bottom: 6px;
}

.cmtba {
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: var(--tx3);
}

.cmtba-btn {
  font-size: 11px;
  color: var(--tx3);
  cursor: pointer;
  transition: color .12s;
  user-select: none;
}

.cmtba-btn:hover { color: var(--tx2); }
.cmtba-liked { color: var(--al) !important; }

.cmt-reply-input {
  margin: 8px 0 4px 27px;
}

.cmt-replies {
  margin-top: 8px;
}

.cmt-empty {
  text-align: center;
  padding: 32px;
  color: var(--tx3);
  font-size: 13px;
}

/* ── 右侧作者栏 ── */
.pdright {
  width: 240px;
  background: var(--s1);
  border-left: .5px solid var(--bd);
  padding: 14px;
  overflow-y: auto;
  flex-shrink: 0;
}

.authprof,
.related-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 14px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, .035);
}

.authprof-top {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.author-avatar {
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  cursor: pointer;
  overflow: hidden;
  font-size: 18px;
  font-weight: 700;
}

.author-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.authprof-id { min-width: 0; }

.auth-name {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  max-width: 130px;
  color: var(--tx);
  font-size: 15px;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.auth-name:hover { color: var(--al); }

.auth-fans {
  margin-top: 3px;
  font-size: 12px;
  color: var(--tx3);
}

.auth-bio {
  min-height: 18px;
  color: var(--tx2);
  font-size: 12.5px;
  line-height: 1.6;
  margin-bottom: 14px;
  word-break: break-word;
}

.auth-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 14px;
}

.auth-stat { text-align: center; }

.auth-stat-num {
  color: var(--tx);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
}

.auth-stat-label {
  margin-top: 4px;
  color: var(--tx3);
  font-size: 11px;
}

.auth-follow {
  width: 100%;
  justify-content: center;
  margin-bottom: 0;
}

.acmore {
  margin-top: 14px;
  padding-top: 14px;
  border-top: .5px solid var(--bd);
}

.acmore-t {
  font-size: 12px;
  font-weight: 700;
  color: var(--tx3);
  letter-spacing: .02em;
  margin-bottom: 8px;
}

.acmi {
  width: 100%;
  appearance: none;
  border: 0;
  background: transparent;
  text-align: left;
  color: var(--tx2);
  padding: 7px 0;
  cursor: pointer;
  transition: color .12s;
  display: block;
}

.acmi:hover,
.related-row:hover { color: var(--al); }

.acmi-title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12.5px;
  line-height: 1.45;
}

.acmi-meta {
  display: block;
  margin-top: 4px;
  font-size: 10.5px;
  color: var(--tx3);
}

.acmi-empty {
  color: var(--tx3);
  font-size: 12px;
  padding: 4px 0;
}

.related-row {
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  color: var(--tx2);
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 0;
  cursor: pointer;
}

.hot-n {
  flex-shrink: 0;
  color: var(--tx3);
  font-size: 12px;
  line-height: 1.45;
}

.hot-t {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12.5px;
  line-height: 1.45;
}

/* ── 底部操作栏 ── */
.pdbar-wrapper {
  position: fixed;
  bottom: 0;
  left: 180px; /* 左侧目录宽度 */
  right: 240px; /* 右侧作者栏宽度 */
  z-index: 50;
  display: flex;
  justify-content: center;
  background: var(--nav-bg);
  border-top: .5px solid var(--bd);
  backdrop-filter: blur(10px);
}

.pdbar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px 16px;
  max-width: 860px;
  width: 100%;
}

.pdact {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 7px 16px;
  border-radius: 8px;
  cursor: pointer;
  transition: all .15s;
  min-width: 52px;
}

.pdact:hover { background: var(--s2); }
.pdact.on .pdact-ico { color: var(--al); }
.pdact.on .pdact-lbl { color: var(--al); }

.pdact-ico {
  font-size: 18px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--tx3);
}

.pdact-ico svg {
  width: 20px;
  height: 20px;
}

.pdact.on .pdact-ico svg {
  stroke: var(--al);
  fill: var(--al);
  fill-opacity: 0.15;
}

.pdact-lbl {
  font-size: 10px;
  color: var(--tx3);
}

/* ── 骨架屏 ── */
.pd-loading {
  padding-top: 8px;
}

.pd-loading-title {
  height: 28px;
  background: var(--s2);
  border-radius: 6px;
  margin-bottom: 12px;
  animation: skeleton-pulse 1.5s ease-in-out infinite;
  width: 70%;
}

.pd-loading-meta {
  height: 14px;
  background: var(--s2);
  border-radius: 4px;
  margin-bottom: 20px;
  animation: skeleton-pulse 1.5s ease-in-out infinite .2s;
  width: 40%;
}

.pd-loading-body {
  height: 300px;
  background: var(--s2);
  border-radius: 8px;
  animation: skeleton-pulse 1.5s ease-in-out infinite .4s;
}

@keyframes skeleton-pulse {
  0%, 100% { opacity: .6; }
  50% { opacity: 1; }
}

/* ── 404 ── */
.pd-not-found {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
}

/* ── 响应式 ── */
@media (max-width: 1200px) {
  .pdtoc { display: none; }
  .pdbar-wrapper { left: 0; }
}

@media (max-width: 900px) {
  .pdright { display: none; }
  .pdin { padding: 20px 16px 80px; }
  .pdbar-wrapper { left: 0; right: 0; }
}
</style>

<style>
/* ── PostDetailView Light 主题覆盖（非 scoped，避免编译器剥离类名） ── */
:root[data-theme='light'] .pdbar-wrapper {
  background: rgba(250, 247, 243, .94);
  border-top-color: rgba(112, 101, 89, .10);
  box-shadow: 0 -4px 18px rgba(112, 101, 89, .07);
  backdrop-filter: blur(12px);
}

:root[data-theme='light'] .pdbar {
  border-color: transparent;
}

:root[data-theme='light'] .pdact {
  color: var(--tx2);
}

:root[data-theme='light'] .pdact:hover {
  background: rgba(245, 238, 230, .80);
}

:root[data-theme='light'] .pdact-ico {
  color: #6b5e54;
}

:root[data-theme='light'] .pdact-lbl {
  color: #6b5e54;
}

:root[data-theme='light'] .pdact.on .pdact-ico,
:root[data-theme='light'] .pdact.on .pdact-lbl {
  color: var(--amber);
}

:root[data-theme='light'] .pdact.on .pdact-ico svg {
  stroke: var(--amber);
  fill: var(--amber);
}
</style>

<style scoped>
.preview-mode-bar {
  position: sticky;
  top: 0;
  z-index: 100;
  background: #f59e0b;
  color: #1c1917;
  text-align: center;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
</style>
