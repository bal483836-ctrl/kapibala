<script setup lang="ts">
import { ref, computed } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

// ── 视频数据 ──
type VideoItem = {
  id: string; title: string; author: string; avatar: string; avatarBg: string
  cover: string; icon: string; duration: string; views: string; danmaku: string
  likes: string; coins: string; favorites: string; shares: string; date: string
  category: string; followers: string; desc: string; tags: string[]
  comments: { id?: string; avatar: string; bg: string; user: string; time: string; text: string; like: string }[]
  next: string; recs: string[]
}
const videoDb: Record<string, VideoItem> = {
  lora: { id: 'lora', title: '【实战】用 LoRA 微调 Qwen2.5，10分钟搞定', author: 'llmlab_cn', avatar: 'L', avatarBg: 'var(--td)', cover: 'linear-gradient(135deg,#1a2033,#2a3a55)', icon: '🎓', duration: '16:21', views: '5.2k', danmaku: '1.1k', likes: '1.6k', coins: '342', favorites: '521', shares: '88', date: '2025-04-01', category: 'AI 工程 / 微调实战', followers: '8.7k 粉丝', desc: '这支视频把 LoRA 微调的关键步骤串成了一条完整链路，包括训练前的数据整理、参数选择、显存预算和最终效果验证。', tags: ['LoRA', 'Qwen2.5', '微调实战', '训练参数'], comments: [{ avatar: 'R', bg: 'var(--pld)', user: 'rl_researcher', time: '2小时前', text: 'LoRA 的 rank 一般设多少比较合适？这期里讲参数取舍特别清楚。', like: '23' }, { avatar: 'N', bg: 'var(--ad)', user: 'newbie_ml', time: '5小时前', text: '终于理解从数据准备到训练落地的完整流程了，讲得非常顺。', like: '15' }], next: 'flash', recs: ['flash', 'rag', 'agent'] },
  flash: { id: 'flash', title: 'Flash Attention v3 完整解析与实现', author: 'deeplearner_zh', avatar: 'D', avatarBg: 'linear-gradient(135deg,#5a9fd4,#2a5aa0)', cover: 'linear-gradient(135deg,#1a1028,#2d1a4a)', icon: '🧠', duration: '24:35', views: '8.1k', danmaku: '2.4k', likes: '1.2k', coins: '518', favorites: '804', shares: '126', date: '2025-03-28', category: '模型加速 / 算子优化', followers: '12.4k 粉丝', desc: '这是一支偏底层原理的技术解析视频，内容覆盖 attention 访存瓶颈、块级并行设计和实际性能收益。', tags: ['FlashAttention', 'CUDA', '性能优化', 'Transformer'], comments: [{ avatar: 'C', bg: '#7b58a6', user: 'cuda_dev', time: '1小时前', text: '把 v2 和 v3 的差异讲得很明白，尤其是并行粒度那部分。', like: '31' }], next: 'agent', recs: ['lora', 'mcp', 'rag'] },
  rag: { id: 'rag', title: 'RAG 全流程实战：从检索到生成', author: 'rag_lab', avatar: 'R', avatarBg: '#5b8f4b', cover: 'linear-gradient(135deg,#1a2810,#2d4a1a)', icon: '🔗', duration: '12:08', views: '3.4k', danmaku: '620', likes: '860', coins: '198', favorites: '366', shares: '52', date: '2025-03-25', category: 'RAG / 检索增强生成', followers: '5.9k 粉丝', desc: '适合刚开始做知识库问答或企业检索增强场景的同学。视频从切片策略、召回配置到生成结果评估都做了串联。', tags: ['RAG', '向量检索', '知识库', '问答系统'], comments: [{ avatar: 'K', bg: '#1f6d88', user: 'kb_builder', time: '3小时前', text: '召回和 rerank 的边界讲得很实用，省了很多试错时间。', like: '14' }], next: 'mcp', recs: ['lora', 'mcp', 'sd3'] },
  mcp: { id: 'mcp', title: 'MCP 协议入门：5分钟搭建 AI 工具链', author: 'mcp_studio', avatar: 'M', avatarBg: '#8b6232', cover: 'linear-gradient(135deg,#2a1c00,#1a0e1a)', icon: '⚡', duration: '08:45', views: '2.1k', danmaku: '288', likes: '540', coins: '87', favorites: '201', shares: '33', date: '2025-03-22', category: 'AI 工具链 / 协议入门', followers: '3.8k 粉丝', desc: '如果你想快速理解模型、工具和宿主之间的协作关系，这支视频会非常适合。', tags: ['MCP', '协议', '工具调用', 'Agent'], comments: [{ avatar: 'Q', bg: '#50306a', user: 'quick_start', time: '4小时前', text: '节奏很快，但很适合刚入门时建立整体认知。', like: '11' }], next: 'agent', recs: ['agent', 'flash', 'rag'] },
  sd3: { id: 'sd3', title: 'Stable Diffusion 3 本地部署完全指南', author: 'sd_workshop', avatar: 'S', avatarBg: '#7b58a6', cover: 'linear-gradient(135deg,#2d1531,#50306a)', icon: '🎨', duration: '18:30', views: '6.8k', danmaku: '1.6k', likes: '1.1k', coins: '456', favorites: '718', shares: '95', date: '2025-03-20', category: 'AIGC / 本地部署', followers: '9.2k 粉丝', desc: '从环境配置、显存需求到模型加载和生成参数，视频梳理了 SD3 本地部署的关键路径。', tags: ['Stable Diffusion 3', '本地部署', 'AIGC', '显存优化'], comments: [{ avatar: 'G', bg: '#5a9fd4', user: 'gen_artist', time: '2天前', text: '部署部分非常清晰，照着做基本没有踩坑。', like: '19' }], next: 'lora', recs: ['lora', 'agent', 'flash'] },
  agent: { id: 'agent', title: '从零构建 AI Agent：ReAct 框架实践', author: 'agent_builders', avatar: 'A', avatarBg: '#1f6d88', cover: 'linear-gradient(135deg,#0e2531,#18475e)', icon: '🤖', duration: '32:15', views: '4.5k', danmaku: '930', likes: '980', coins: '312', favorites: '472', shares: '74', date: '2025-03-18', category: 'Agent / 工作流编排', followers: '6.6k 粉丝', desc: '视频会从规划、记忆、工具调用和状态管理几部分讲解 Agent 的核心结构。', tags: ['Agent', 'ReAct', '工作流', '工具调用'], comments: [{ avatar: 'B', bg: '#2a5aa0', user: 'bot_lab', time: '3天前', text: '和 MCP 那期结合着看，理解会更完整。', like: '16' }], next: 'rag', recs: ['mcp', 'flash', 'sd3'] },
}

const videoList = [
  { id: 'lora', cover: 'linear-gradient(135deg,#1a2033,#2a3a55)', icon: '🎓', badges: ['微调实战', '推荐'], dur: '16:21', views: '5.2k', coins: '342', avatar: 'L', avatarBg: 'var(--td)', author: 'llmlab_cn', date: '04-01', title: '【实战】用 LoRA 微调 Qwen2.5，10分钟搞定', tags: ['AI 工程', '训练参数', '适合初学者'] },
  { id: 'flash', cover: 'linear-gradient(135deg,#1a1028,#2d1a4a)', icon: '🧠', badges: ['架构解析', '高能'], dur: '24:35', views: '8.1k', coins: '1.2k', avatar: 'D', avatarBg: 'linear-gradient(135deg,#5a9fd4,#2a5aa0)', author: 'deeplearner_zh', date: '03-28', title: 'Flash Attention v3 完整解析与实现', tags: ['性能优化', 'CUDA', '进阶向'] },
  { id: 'rag', cover: 'linear-gradient(135deg,#1a2810,#2d4a1a)', icon: '🔗', badges: ['RAG', '实战'], dur: '12:08', views: '3.4k', coins: '198', avatar: 'R', avatarBg: '#5b8f4b', author: 'rag_lab', date: '03-25', title: 'RAG 全流程实战：从检索到生成', tags: ['知识库', '召回链路', '案例演示'] },
  { id: 'mcp', cover: 'linear-gradient(135deg,#2a1c00,#1a0e1a)', icon: '⚡', badges: ['工具链', '入门'], dur: '08:45', views: '2.1k', coins: '87', avatar: 'M', avatarBg: '#8b6232', author: 'mcp_studio', date: '03-22', title: 'MCP 协议入门：5分钟搭建 AI 工具链', tags: ['协议角色', '连接器', '快速搭建'] },
  { id: 'sd3', cover: 'linear-gradient(135deg,#2d1531,#50306a)', icon: '🎨', badges: ['AIGC', '部署指南'], dur: '18:30', views: '6.8k', coins: '456', avatar: 'S', avatarBg: '#7b58a6', author: 'sd_workshop', date: '03-20', title: 'Stable Diffusion 3 本地部署完全指南', tags: ['本地部署', '性能优化', '工作流'] },
  { id: 'agent', cover: 'linear-gradient(135deg,#0e2531,#18475e)', icon: '🤖', badges: ['Agent', '专题'], dur: '32:15', views: '4.5k', coins: '312', avatar: 'A', avatarBg: '#1f6d88', author: 'agent_builders', date: '03-18', title: '从零构建 AI Agent：ReAct 框架实践', tags: ['规划执行', '工具调用', '状态管理'] },
]

const rankList = [
  { id: 'flash', title: 'Flash Attention v3 完整解析与实现', meta: '8.1k 播放 · 1.2k 点赞' },
  { id: 'sd3', title: 'Stable Diffusion 3 本地部署完全指南', meta: '6.8k 播放 · 456 收藏' },
  { id: 'lora', title: '【实战】用 LoRA 微调 Qwen2.5，10分钟搞定', meta: '5.2k 播放 · 342 投币' },
  { id: 'agent', title: '从零构建 AI Agent：ReAct 框架实践', meta: '4.5k 播放 · 312 点赞' },
]

// ── 状态 ──
const currentVideoId = ref<string | null>(null)
const currentVideo = computed(() => currentVideoId.value ? videoDb[currentVideoId.value] : null)
const showDetail = ref(false)
const activeChip = ref('推荐')
const activeFilter = ref('综合')
const commentText = ref('')
const liked = ref(false)
const favorited = ref(false)

function openVideoDetail(id: string) {
  currentVideoId.value = id
  showDetail.value = true
  window.scrollTo(0, 0)
}
function backToList() {
  showDetail.value = false
  currentVideoId.value = null
}
function getRecVideo(id: string) { return videoDb[id] || videoDb['lora'] }

function doLike() {
  liked.value = !liked.value
  ui.toast(liked.value ? '👍 已点赞' : '取消点赞', 'success')
}
function doFavorite() {
  favorited.value = !favorited.value
  ui.toast(favorited.value ? '⭐ 已收藏' : '取消收藏', 'success')
}
function sendComment() {
  if (!commentText.value.trim()) return
  ui.toast('评论已发布', 'success')
  commentText.value = ''
}
</script>

<template>
  <div id="page-video" class="page on" style="flex-direction:column; overflow:hidden">
    <!-- ── 顶部工具栏 ── -->
    <div class="video-topbar">
      <span class="video-topbar-title">🎬 视频专区</span>
      <div class="video-top-tabs">
        <button v-for="chip in ['推荐','前沿','实战','Agent']" :key="chip"
                class="video-chip" :class="{ on: activeChip === chip }"
                @click="activeChip = chip">{{ chip }}</button>
      </div>
      <div class="mini-srch" style="margin-left:auto; width:220px">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input placeholder="搜索视频..." />
      </div>
    </div>

    <div class="video-shell">
      <!-- ── 列表页 ── -->
      <div id="video-list-view" class="video-list-view" :class="{ hidden: showDetail }">
        <!-- Hero 区域 -->
        <div class="video-feed-spotlight">
          <div class="video-focus-card">
            <div class="video-focus-top">
              <div class="video-focus-kicker">推荐流升级 · 更接近 B 站的连续刷看体验</div>
              <div class="video-focus-title">把视频列表重做成高密度卡片瀑布流，让缩略图、标题、作者和数据成为首屏浏览主角</div>
              <div class="video-focus-desc">新版列表页弱化原本占空间较大的说明区，改为以多列卡片流承载主要内容。每张视频卡片都突出缩略图、时长、播放量与作者信息，并保留暗色主题，让整体观感更接近主流视频平台的首页浏览路径。</div>
            </div>
            <div class="video-focus-actions">
              <button class="btn btn-p btn-sm" @click="openVideoDetail('lora')">进入热门视频</button>
              <button class="btn btn-g btn-sm" @click="openVideoDetail('agent')">查看 Agent 专题</button>
            </div>
          </div>
          <div class="video-rank-card">
            <div class="video-rank-title">本周热视频榜</div>
            <div class="video-rank-sub">更紧凑的信息层级，更适合连续浏览</div>
            <div v-for="(r, i) in rankList" :key="r.id" class="video-rank-item" @click="openVideoDetail(r.id)">
              <div class="video-rank-num">{{ i + 1 }}</div>
              <div class="video-rank-copy">
                <strong>{{ r.title }}</strong>
                <span>{{ r.meta }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 筛选工具栏 -->
        <div class="video-feed-toolbar">
          <div class="video-feed-copy">
            <strong>为你推荐</strong>
            <span>采用更像 B 站首页的缩略图优先卡片流结构，适合连续刷看与快速挑选内容。</span>
          </div>
          <div class="video-feed-filters">
            <button v-for="f in ['综合','最新发布','播放最多','收藏优先']" :key="f"
                    class="video-chip" :class="{ on: activeFilter === f }"
                    @click="activeFilter = f">{{ f }}</button>
          </div>
        </div>

        <!-- 视频卡片网格 -->
        <div class="vid-grid">
          <div v-for="v in videoList" :key="v.id" class="vid-card" @click="openVideoDetail(v.id)">
            <div class="vid-thumb" :style="{ background: v.cover }">
              {{ v.icon }}
              <div class="vid-topline">
                <span v-for="b in v.badges" :key="b" class="vid-badge">{{ b }}</span>
              </div>
              <div class="vid-play">▶</div>
              <div class="vid-dur">{{ v.dur }}</div>
              <div class="vid-statbar">
                <span>{{ v.views }} 播放</span>
                <span>{{ v.coins }} 投币</span>
              </div>
            </div>
            <div class="vid-meta">
              <div class="ava a28" :style="{ background: v.avatarBg, fontSize: '10px' }">{{ v.avatar }}</div>
              <div class="vid-copy">
                <div class="vid-author">
                  <span>{{ v.author }}</span>
                  <span>·</span>
                  <span>{{ v.date }}</span>
                </div>
                <div class="vid-title">{{ v.title }}</div>
                <div class="vid-info">
                  <span v-for="t in v.tags" :key="t">{{ t }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ── 详情页 ── -->
      <div id="video-detail-view" class="video-detail" :class="{ active: showDetail }">
        <template v-if="currentVideo">
          <button class="vd-back" @click="backToList()">← 返回列表</button>
          <div class="vd-layout">
            <div class="vd-main">
              <!-- 播放器 -->
              <div class="vd-player">
                <div class="vd-player-screen" :style="{ background: currentVideo.cover }"></div>
                <div class="vd-player-overlay">
                  <div class="vd-player-chip">▶ 正在播放</div>
                  <div class="vd-player-icon">{{ currentVideo.icon }}</div>
                  <div class="vd-player-bottom">
                    <div>
                      <div class="vd-player-label">{{ currentVideo.author }}</div>
                      <div class="vd-player-sub">{{ currentVideo.category }}</div>
                    </div>
                    <button class="btn btn-g btn-sm" @click="ui.toast('已切换到全屏播放模式', 'info')">⛶ 全屏</button>
                  </div>
                </div>
              </div>

              <!-- 标题 & 数据 -->
              <div class="vd-section">
                <h2 class="vd-title">{{ currentVideo.title }}</h2>
                <div class="vd-meta-row">
                  <div class="vd-stats">
                    <span>▶ {{ currentVideo.views }} 播放</span>
                    <span>💬 {{ currentVideo.danmaku }} 弹幕</span>
                    <span>{{ currentVideo.date }}</span>
                    <span class="tag t-gn">已审核</span>
                  </div>
                  <div class="vd-actions">
                    <button class="vd-action" :class="{ primary: liked }" @click="doLike()">
                      👍 点赞 {{ currentVideo.likes }}
                    </button>
                    <button class="vd-action" @click="ui.toast('💰 投币成功', 'success')">
                      💰 投币 {{ currentVideo.coins }}
                    </button>
                    <button class="vd-action" :class="{ primary: favorited }" @click="doFavorite()">
                      {{ favorited ? '⭐' : '☆' }} 收藏 {{ currentVideo.favorites }}
                    </button>
                    <button class="vd-action" @click="ui.toast('已复制分享链接', 'success')">
                      ↗ 分享 {{ currentVideo.shares }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- 作者信息 -->
              <div class="vd-section">
                <div class="vd-author-card">
                  <div class="vd-author-main" @click="ui.toast('查看作者主页', 'info')">
                    <div class="ava a44" :style="{ background: currentVideo.avatarBg }">{{ currentVideo.avatar }}</div>
                    <div class="vd-author-info">
                      <strong>{{ currentVideo.author }}</strong>
                      <span>{{ currentVideo.followers }}</span>
                    </div>
                  </div>
                  <div style="display:flex; gap:10px; align-items:center">
                    <button class="btn btn-g btn-sm" @click="ui.toast('已私信 UP 主', 'success')">私信</button>
                    <button class="btn btn-p btn-sm" @click="ui.toast('已关注', 'success')">+ 关注</button>
                  </div>
                </div>
                <div class="vd-desc">{{ currentVideo.desc }}</div>
                <div class="vd-tag-row">
                  <span v-for="t in currentVideo.tags" :key="t" class="vd-tag">{{ t }}</span>
                </div>
              </div>

              <!-- 评论区 -->
              <div class="vd-section">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px">
                  <div class="vd-side-title" style="margin-bottom:0">评论区</div>
                  <div style="font-size:11px; color:var(--tx3)">{{ currentVideo.comments.length }} 条评论</div>
                </div>
                <div class="vd-comment-input">
                  <input class="fi" v-model="commentText" placeholder="发一条友善的评论..." style="flex:1"
                         @keydown.enter="sendComment()" />
                  <button class="btn btn-p btn-sm" @click="sendComment()">发送</button>
                </div>
                <div v-for="c in currentVideo.comments" :key="c.user + c.time" class="vd-comment-item">
                  <div class="ava a32" :style="{ background: c.bg, fontSize: '11px', flexShrink: 0 }">{{ c.avatar }}</div>
                  <div class="vd-comment-body">
                    <div class="vd-comment-head">
                      <span>{{ c.user }}</span>
                      <span>{{ c.time }}</span>
                    </div>
                    <div class="vd-comment-text">{{ c.text }}</div>
                    <div class="vd-comment-foot">
                      <span style="cursor:pointer" @click="ui.toast('已点赞评论', 'success')">👍 {{ c.like }}</span>
                      <span style="cursor:pointer" @click="ui.toast('已回复', 'success')">回复</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 右侧推荐 -->
            <aside class="vd-side">
              <div class="vd-side-card">
                <div class="vd-side-title">接下来播放</div>
                <div class="vd-upnext" @click="openVideoDetail(currentVideo.next)">
                  <div v-if="getRecVideo(currentVideo.next)" style="display:flex; gap:10px; align-items:center; cursor:pointer">
                    <div class="vd-rec-thumb" :style="{ background: getRecVideo(currentVideo.next).cover }">
                      {{ getRecVideo(currentVideo.next).icon }}
                    </div>
                    <div class="vd-rec-body">
                      <div class="vd-rec-title">{{ getRecVideo(currentVideo.next).title }}</div>
                      <div class="vd-rec-meta">{{ getRecVideo(currentVideo.next).duration }} · {{ getRecVideo(currentVideo.next).views }} 播放</div>
                    </div>
                  </div>
                </div>
              </div>
              <div class="vd-side-card">
                <div class="vd-side-title">相关推荐</div>
                <div v-for="recId in currentVideo.recs" :key="recId"
                     class="vd-rec-item" @click="openVideoDetail(recId)">
                  <div class="vd-rec-thumb" :style="{ background: getRecVideo(recId).cover }">
                    {{ getRecVideo(recId).icon }}
                  </div>
                  <div class="vd-rec-body">
                    <div class="vd-rec-title">{{ getRecVideo(recId).title }}</div>
                    <div class="vd-rec-meta">
                      {{ getRecVideo(recId).author }} · {{ getRecVideo(recId).duration }}
                    </div>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 顶部工具栏 ── */
.video-topbar {
  flex-shrink: 0;
  height: 46px;
  border-bottom: .5px solid var(--bd);
  display: flex;
  align-items: center;
  padding: 0 16px;
  gap: 12px;
  background: var(--bg);
}
.video-topbar-title { font-size: 13px; font-weight: 600; color: var(--tx); white-space: nowrap; }
.video-top-tabs { display: flex; gap: 4px; }
.video-chip {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: .5px solid var(--bd);
  background: transparent;
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  font-family: var(--fn);
  transition: all .15s;
}
.video-chip.on, .video-chip:hover { background: var(--s2); color: var(--tx); border-color: var(--bd2); }
.video-chip.on { color: var(--amber); border-color: rgba(212,132,74,.4); }

/* ── Shell ── */
.video-shell { flex: 1; overflow-y: auto; padding: 0 18px 24px; }
.video-list-view { display: block; }
.video-list-view.hidden { display: none; }

/* ── Spotlight ── */
.video-feed-spotlight {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 16px;
  padding: 18px 0 14px;
}
.video-focus-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 16px;
}
.video-focus-kicker { font-size: 10px; color: var(--amber); font-weight: 500; margin-bottom: 6px; }
.video-focus-title { font-size: 20px; font-weight: 700; color: var(--tx); line-height: 1.4; margin-bottom: 10px; }
.video-focus-desc { font-size: 12px; color: var(--tx2); line-height: 1.8; }
.video-focus-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.video-rank-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 16px 18px;
}
.video-rank-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 4px; }
.video-rank-sub { font-size: 11px; color: var(--tx3); margin-bottom: 12px; }
.video-rank-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 0;
  border-top: .5px solid var(--bd);
  cursor: pointer;
  transition: background .12s;
}
.video-rank-item:hover { background: rgba(255,255,255,.02); }
.video-rank-num { font-size: 16px; font-weight: 700; color: var(--amber); min-width: 20px; }
.video-rank-copy strong { display: block; font-size: 12px; color: var(--tx); line-height: 1.5; }
.video-rank-copy span { font-size: 10px; color: var(--tx3); }

/* ── Feed toolbar ── */
.video-feed-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0 12px;
  border-bottom: .5px solid var(--bd);
  margin-bottom: 14px;
}
.video-feed-copy strong { font-size: 13px; color: var(--tx); margin-right: 8px; }
.video-feed-copy span { font-size: 11px; color: var(--tx3); }
.video-feed-filters { display: flex; gap: 6px; }

/* ── 视频卡片 ── */
.vid-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 16px;
}
.vid-card {
  background: linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,.015));
  border: .5px solid var(--bd);
  border-radius: 16px;
  overflow: hidden;
  cursor: pointer;
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
}
.vid-card:hover { transform: translateY(-4px); box-shadow: 0 16px 36px rgba(0,0,0,.24); border-color: rgba(212,132,74,.3); }
.vid-thumb {
  position: relative;
  aspect-ratio: 16/9;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 34px;
  color: #fff;
  overflow: hidden;
  margin-bottom: 0;
}
.vid-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0,0,0,.02), rgba(0,0,0,.06) 44%, rgba(0,0,0,.76) 100%);
}
.vid-topline { position: absolute; left: 10px; right: 10px; top: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px; z-index: 2; }
.vid-badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(17,17,17,.72);
  border: .5px solid rgba(255,255,255,.08);
  backdrop-filter: blur(8px);
  font-size: 10px;
  color: #fff;
}
.vid-play {
  position: absolute;
  left: 12px;
  bottom: 12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(0,0,0,.56);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  color: #fff;
  backdrop-filter: blur(10px);
  z-index: 2;
}
.vid-dur {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  background: rgba(0,0,0,.82);
  padding: 3px 7px;
  border-radius: 6px;
  font-size: 10px;
  color: #fff;
}
.vid-statbar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  padding: 26px 12px 10px;
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 10px;
  color: rgba(255,255,255,.92);
  background: linear-gradient(0deg, rgba(0,0,0,.6), transparent);
}
.vid-meta { display: flex; gap: 10px; align-items: flex-start; padding: 12px 12px 14px; }
.vid-copy { flex: 1; min-width: 0; }
.vid-author { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--tx3); margin-bottom: 6px; }
.vid-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.5;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 42px;
}
.vid-info { display: flex; flex-wrap: wrap; gap: 10px; font-size: 10px; color: var(--tx3); }

/* ── 详情页 ── */
.video-detail { display: none; padding: 18px 0 24px; }
.video-detail.active { display: block; }
.vd-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: 10px;
  border: .5px solid var(--bd);
  background: var(--s1);
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  margin-bottom: 14px;
  font-family: var(--fn);
  transition: all .15s;
}
.vd-back:hover { background: var(--s2); color: var(--tx); }
.vd-layout { display: grid; grid-template-columns: minmax(0,1fr) 360px; gap: 18px; align-items: start; }
.vd-main { min-width: 0; }
.vd-player {
  position: relative;
  aspect-ratio: 16/9;
  border-radius: 16px;
  overflow: hidden;
  background: #000;
  border: .5px solid rgba(255,255,255,.05);
}
.vd-player-screen { position: absolute; inset: 0; }
.vd-player-overlay {
  position: absolute;
  inset: 0;
  padding: 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: linear-gradient(180deg,rgba(0,0,0,.24),rgba(0,0,0,.08) 35%,rgba(0,0,0,.68) 100%);
}
.vd-player-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: max-content;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(0,0,0,.46);
  color: #fff;
  font-size: 11px;
  backdrop-filter: blur(8px);
}
.vd-player-icon { font-size: 76px; line-height: 1; align-self: center; opacity: .92; }
.vd-player-bottom { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.vd-player-label { font-size: 13px; font-weight: 600; color: #fff; margin-bottom: 4px; }
.vd-player-sub { font-size: 11px; color: rgba(255,255,255,.72); }
.vd-section { background: var(--s1); border: .5px solid var(--bd); border-radius: 16px; padding: 16px; margin-top: 14px; }
.vd-title { font-size: 22px; font-weight: 700; color: var(--tx); line-height: 1.35; margin: 0 0 10px; }
.vd-meta-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.vd-stats { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--tx3); }
.vd-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.vd-action {
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: .5px solid var(--bd);
  background: var(--bg);
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  font-family: var(--fn);
  transition: all .15s;
}
.vd-action:hover { background: var(--s2); color: var(--tx); }
.vd-action.primary { background: rgba(212,132,74,.14); color: var(--al); border-color: rgba(212,132,74,.38); }
.vd-author-card { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
.vd-author-main { display: flex; gap: 12px; align-items: center; flex: 1; min-width: 220px; cursor: pointer; }
.vd-author-info strong { display: block; font-size: 14px; color: var(--tx); margin-bottom: 4px; }
.vd-author-info span { font-size: 11px; color: var(--tx3); }
.vd-desc { font-size: 12px; color: var(--tx2); line-height: 1.85; margin-top: 14px; }
.vd-tag-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.vd-tag { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.03); border: .5px solid var(--bd); font-size: 11px; color: var(--tx3); }
.vd-comment-input { display: flex; gap: 10px; margin-bottom: 8px; }
.vd-comment-item { display: flex; gap: 10px; padding: 14px 0; border-top: .5px solid var(--bd); }
.vd-comment-body { flex: 1; min-width: 0; }
.vd-comment-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 11px; color: var(--tx3); }
.vd-comment-text { font-size: 13px; color: var(--tx2); line-height: 1.75; margin-top: 6px; }
.vd-comment-foot { display: flex; gap: 12px; font-size: 10px; color: var(--tx3); margin-top: 8px; }
.vd-side { display: flex; flex-direction: column; gap: 12px; position: sticky; top: 0; }
.vd-side-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 16px; padding: 14px; }
.vd-side-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 12px; }
.vd-rec-item { display: flex; gap: 10px; padding: 8px; border-radius: 12px; cursor: pointer; transition: background .15s; }
.vd-rec-item:hover { background: rgba(255,255,255,.03); }
.vd-rec-thumb {
  width: 152px;
  aspect-ratio: 16/9;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  color: #fff;
  overflow: hidden;
  flex-shrink: 0;
}
.vd-rec-body { flex: 1; min-width: 0; }
.vd-rec-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.5;
  margin-bottom: 6px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.vd-rec-meta { font-size: 10px; color: var(--tx3); line-height: 1.6; }
.vd-upnext { padding: 10px; border-radius: 12px; background: rgba(255,255,255,.02); border: .5px solid var(--bd); }

/* ── mini-srch ── */
.mini-srch { display: flex; align-items: center; gap: 6px; background: var(--s2); border: .5px solid var(--bd2); border-radius: 6px; padding: 5px 10px; color: var(--tx3); }
.mini-srch input { background: none; border: none; outline: none; font-size: 12px; color: var(--tx); font-family: var(--fn); width: 100%; }
.mini-srch input::placeholder { color: var(--tx3); }

@media (max-width: 1100px) {
  .video-feed-spotlight { grid-template-columns: 1fr; }
  .vd-layout { grid-template-columns: 1fr; }
  .vd-side { position: static; }
  .vd-rec-thumb { width: 132px; }
}
@media (max-width: 760px) {
  .video-top-tabs { display: none; }
  .vid-grid { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 14px; }
  .vd-title { font-size: 18px; }
}
@media (max-width: 560px) {
  .video-shell { padding: 0 12px 18px; }
  .vid-grid { grid-template-columns: 1fr; }
  .vd-player { border-radius: 12px; }
  .vd-section { padding: 12px; }
}
</style>
