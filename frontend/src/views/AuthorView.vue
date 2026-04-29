<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { PostApi, IdeaApi, UserApi } from '@/api/endpoints'
import { trackEvent } from '@/lib/track'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()

// ── 面板切换 ──
type Panel = 'info' | 'wallet' | 'favorites' | 'history' | 'follows' | 'create' | 'api' | 'messages'
const activePanel = ref<Panel>((route.query.tab as Panel) || 'info')

// ── 编辑模式 ──
const editMode = ref(false)
const editForm = ref({
  nickname: auth.user?.nickname || 'kapibala',
  username: auth.user?.username || 'kapy_ai',
  bio: 'AI研究者 & 开源贡献者，专注大语言模型与多模态方向。',
  github: '',
  website: '',
  location: '',
})
const avatarPreview = ref<string | null>(null)

function saveProfile() {
  editMode.value = false
  ui.toast('✅ 个人资料已保存', 'success')
}

// ── 钱包 ──
const balanceVisible = ref(false)
const balance = ref(1248.65)
const showWalletModal = ref(false)
const walletModalMode = ref<'recharge' | 'withdraw'>('recharge')
const rechargeAmt = ref('10')
const rechargeCustom = ref('')
const payMethod = ref<'alipay' | 'wechat'>('alipay')
const withdrawAmt = ref('')
const withdrawAccount = ref('')

const transactions = ref([
  { icon: '💰', text: 'RAG Builder 销售收入', amount: '+¥41.65', positive: true, time: '2小时前' },
  { icon: '💰', text: '打赏收入 · wangwu_ai', amount: '+¥18.00', positive: true, time: '5小时前' },
  { icon: '💰', text: '专栏订阅 · 3位新订阅者', amount: '+¥147.00', positive: true, time: '昨天' },
  { icon: '💳', text: 'API 调用消费', amount: '-¥12.30', positive: false, time: '昨天' },
  { icon: '💳', text: '平台服务费', amount: '-¥20.65', positive: false, time: '2天前' },
])

const incomeStats = [
  { label: '累计收益', val: '¥1,248', change: '↑ 18% 本月' },
  { label: '本月收益', val: '¥186', change: '' },
  { label: '订阅收入', val: '¥840', change: '' },
]

const incomeSources = [
  { label: '专栏订阅', pct: 67 },
  { label: '资源销售', pct: 22 },
  { label: '打赏', pct: 11 },
]

function confirmRecharge() {
  const amt = rechargeCustom.value || rechargeAmt.value
  ui.toast(`✅ 充值 ¥${amt} 成功（${payMethod.value === 'alipay' ? '支付宝' : '微信支付'}）`, 'success')
  showWalletModal.value = false
}

function confirmWithdraw() {
  if (!withdrawAmt.value || !withdrawAccount.value) { ui.toast('请填写完整提现信息', 'error'); return }
  ui.toast(`✅ 提现申请已提交，预计1-3个工作日到账`, 'success')
  showWalletModal.value = false
}

// ── API 管理 ──
const apiKeys = ref([
  { id: 1, name: '生产环境', key: 'kap-sk-prod-xxxx...xxxx', created: '2024-01-15', lastUsed: '2小时前', usage: '12,400 tokens' },
  { id: 2, name: '测试环境', key: 'kap-sk-test-xxxx...xxxx', created: '2024-02-20', lastUsed: '3天前', usage: '2,100 tokens' },
])
const showApiKeyFull = ref<Record<number, boolean>>({})
const showCreateKeyModal = ref(false)
const newKeyName = ref('')
const codeTab = ref<'python' | 'js' | 'curl'>('python')

function createApiKey() {
  if (!newKeyName.value.trim()) return
  const newKey = { id: Date.now(), name: newKeyName.value.trim(), key: 'kap-sk-' + Math.random().toString(36).slice(2, 18), created: new Date().toLocaleDateString('zh-CN'), lastUsed: '刚刚', usage: '0 tokens' }
  apiKeys.value.push(newKey)
  newKeyName.value = ''
  showCreateKeyModal.value = false
  ui.toast('✅ API Key 已创建', 'success')
}

function deleteApiKey(id: number) {
  apiKeys.value = apiKeys.value.filter(k => k.id !== id)
  ui.toast('API Key 已删除', 'info')
}

function copyKey(key: string) {
  navigator.clipboard.writeText(key).then(() => ui.toast('✅ 已复制到剪贴板', 'success'))
}

const codeSamples = {
  python: `from openai import OpenAI
client = OpenAI(
    base_url="https://api.kapibala.ai/v1",
    api_key="YOUR_KAPIBALA_KEY"
)
resp = client.chat.completions.create(
    model="deepseek-v3",
    messages=[{"role": "user", "content": "你好"}]
)
print(resp.choices[0].message.content)`,
  js: `import OpenAI from 'openai';
const client = new OpenAI({
  baseURL: 'https://api.kapibala.ai/v1',
  apiKey: 'YOUR_KAPIBALA_KEY'
});
const resp = await client.chat.completions.create({
  model: 'deepseek-v3',
  messages: [{ role: 'user', content: '你好' }]
});
console.log(resp.choices[0].message.content);`,
  curl: `curl https://api.kapibala.ai/v1/chat/completions \\
  -H "Authorization: Bearer YOUR_KAPIBALA_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "deepseek-v3",
    "messages": [{"role": "user", "content": "你好"}]
  }'`,
}

// ── 帖子列表 ──
const profileTab = ref<'posts' | 'videos' | 'resources' | 'columns' | 'ideas'>('posts')
const myPosts = ref<Array<{ id?: string; title: string; views: string; likes: string; time: string; kind?: string; refUrl?: string }>>([])

// ── 收藏夹 ──
const favorites = ref([
  { title: 'LLaMA3 完整架构解读', author: 'deeplearner_zh', time: '1天前' },
  { title: 'Mamba 状态空间模型详解', author: 'ssm_expert', time: '3天前' },
  { title: 'vLLM 推理加速实践', author: 'inference_pro', time: '1周前' },
])

// ── 历史记录 ──
const history = ref([
  { title: '从零实现LLaMA3：GQA深度解析', time: '2小时前', type: '文章' },
  { title: 'Transformer 架构全解析', time: '昨天', type: '视频' },
  { title: 'RAG 系统从 Naive 到 Advanced', time: '2天前', type: '文章' },
])

// ── 关注/粉丝 ──
const followTab = ref<'following' | 'followers'>('following')
const following = ref([
  { name: 'deeplearner_zh', handle: '@deeplearner_zh', bio: '专注大语言模型架构', avatar: 'D', color: 'linear-gradient(135deg,#5a9fd4,#2a5aa0)' },
  { name: 'rl_researcher', handle: '@rl_researcher', bio: '强化学习 & RLHF 研究', avatar: 'R', color: 'linear-gradient(135deg,var(--teal),#0d6e55)' },
])
const followers = ref([
  { name: 'wangwu_ai', handle: '@wangwu_ai', bio: 'AI 工程师', avatar: 'W', color: 'linear-gradient(135deg,#9b5cda,#5a2a8a)' },
  { name: 'ml_student', handle: '@ml_student', bio: '机器学习在读博士', avatar: 'M', color: 'linear-gradient(135deg,#4fc4a1,#26a07b)' },
])

// ── 创作中心 ──
const createStats = [
  { label: '总浏览量', val: '24.8k', icon: '👁' },
  { label: '总点赞数', val: '4.2k', icon: '👍' },
  { label: '粉丝数', val: '2.1k', icon: '👥' },
  { label: '收益（本月）', val: '¥186', icon: '💰' },
]

// ── 消息通知 ──
const msgTab = ref<'system' | 'official' | 'interaction'>('system')
const messages = ref([
  { type: 'system', icon: '🔔', title: '系统更新', text: 'kapibala v2.1 已上线，新增 WebGPU AI 笔记功能', time: '1小时前', read: false },
  { type: 'interaction', icon: '👍', title: 'wangwu_ai 点赞了你的文章', text: '从零实现LLaMA3：GQA深度解析', time: '2小时前', read: false },
  { type: 'interaction', icon: '💬', title: 'rl_researcher 评论了你的文章', text: '非常清晰！请问 repeat_kv 会有额外显存开销吗？', time: '3小时前', read: true },
  { type: 'official', icon: '📢', title: '官方公告', text: '平台新增 MCP 协议支持，欢迎开发者接入', time: '1天前', read: true },
])

const filteredMessages = computed(() => {
  const map = { system: 'system', official: 'official', interaction: 'interaction' }
  return messages.value.filter(m => m.type === map[msgTab.value])
})

function markAllRead() {
  messages.value.forEach(m => m.read = true)
  ui.toast('✅ 全部已读', 'success')
}

function logout() {
  auth.logout()
  router.push('/')
  ui.toast('已退出登录', 'info')
}

onMounted(async () => {
  if (route.query.tab) activePanel.value = route.query.tab as Panel
  // 加载访客可见的公开内容
  const authorId = (route.params.id as string) || auth.user?.id
  if (!authorId) return
  try {
    // Track author profile view (only for other users' pages)
    if (authorId !== auth.user?.id) {
      trackEvent('social.profile.viewed', { profileId: authorId })
    }
    const [postsRes, ideasRes] = await Promise.allSettled([
      PostApi.list({ page: 1, pageSize: 20, author: authorId } as any),
      IdeaApi.list({ author: authorId, status: 'approved', pageSize: 20 })
    ])
    const posts = postsRes.status === 'fulfilled'
      ? (postsRes.value.items || []).map((p: any) => ({
          id: p.id, title: p.title,
          views: String(p.viewsCount || 0), likes: String(p.likesCount || 0),
          time: new Date(p.createdAt).toLocaleDateString('zh-CN'),
          kind: 'article', refUrl: `/post/${p.id}`
        }))
      : []
    const ideas = ideasRes.status === 'fulfilled'
      ? ((ideasRes.value as any).items || []).map((i: any) => ({
          id: i.id, title: i.name || i.title || '无标题',
          views: String(i.viewsCount || 0), likes: String(i.likesCount || 0),
          time: new Date(i.createdAt).toLocaleDateString('zh-CN'),
          kind: 'idea', refUrl: `/ideas/${i.id}`
        }))
      : []
    myPosts.value = [...posts, ...ideas]
  } catch (_) { /* 静默降级 */ }
})
</script>

<template>
  <div id="page-profile" class="page on" style="flex-direction:row; overflow:hidden">
    <!-- ── 左侧导航 ── -->
    <div class="pnav">
      <div class="pnav-user">
        <div class="ava a52" style="background:linear-gradient(135deg,var(--amber),#c46a2a); margin:0 auto 8px; font-size:22px">K</div>
        <div style="font-size:12.5px; font-weight:600; color:var(--tx)">{{ auth.user?.nickname || 'kapibala' }}</div>
        <div style="font-size:10px; color:var(--tx3); margin-top:2px">@{{ auth.user?.username || 'kapy_ai' }} · Lv.5</div>
      </div>
      <div v-for="item in [
        { id: 'info', icon: '👤', label: '个人资料' },
        { id: 'wallet', icon: '💰', label: '钱包' },
        { id: 'favorites', icon: '🔖', label: '收藏夹' },
        { id: 'history', icon: '🕐', label: '历史记录' },
        { id: 'follows', icon: '👥', label: '关注/粉丝' },
        { id: 'create', icon: '✏️', label: '创作中心' },
        { id: 'api', icon: '🔑', label: 'API 管理' },
        { id: 'messages', icon: '🔔', label: '消息通知' },
      ]" :key="item.id"
           class="pnavi" :class="{ on: activePanel === item.id }"
           @click="activePanel = item.id as Panel">
        <span class="pnavico">{{ item.icon }}</span>{{ item.label }}
        <span v-if="item.id === 'messages' && messages.filter(m=>!m.read).length > 0"
              class="pnav-badge">{{ messages.filter(m=>!m.read).length }}</span>
      </div>
      <div style="flex:1"></div>
      <div class="pnavi" style="color:var(--red)" @click="logout()">
        <span class="pnavico">🚪</span>退出登录
      </div>
    </div>

    <!-- ── 主内容区 ── -->
    <div class="pmain">

      <!-- ══ 个人资料 ══ -->
      <div v-if="activePanel === 'info'" class="ppanel on" style="overflow-y:auto; padding:0">
        <!-- 预览模式 -->
        <div v-if="!editMode">
          <div class="au-cover" style="height:100px; background:linear-gradient(135deg,#1a1200,#2a1c00,#1a0e1a); flex-shrink:0; border-radius:10px 10px 0 0"></div>
          <div style="padding:0 24px 20px">
            <div style="display:flex; align-items:flex-end; gap:16px; margin-top:-36px; margin-bottom:14px">
              <div style="position:relative; z-index:1; flex-shrink:0">
                <div class="ava a72" style="background:linear-gradient(135deg,var(--amber),#c46a2a); font-size:28px; border:3px solid var(--bg)">
                  <img v-if="avatarPreview" :src="avatarPreview" style="width:100%; height:100%; object-fit:cover; border-radius:50%" />
                  <span v-else>K</span>
                </div>
              </div>
              <div style="flex:1; min-width:0; padding-top:40px">
                <div style="font-size:18px; font-weight:600; color:var(--tx)">{{ editForm.nickname }}</div>
                <div style="font-size:11.5px; color:var(--tx3); margin-top:2px">@{{ editForm.username }} · 加入于 2024年1月</div>
              </div>
              <div style="display:flex; gap:7px; padding-top:40px; flex-shrink:0">
                <button class="btn btn-g btn-sm" @click="editMode = true">✏️ 编辑资料</button>
              </div>
            </div>
            <div style="font-size:12.5px; color:var(--tx2); line-height:1.6; margin-bottom:12px">{{ editForm.bio }}</div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px">
              <span class="tag" style="background:rgba(212,132,74,.15); color:var(--amber)">LLM</span>
              <span class="tag" style="background:rgba(212,132,74,.15); color:var(--amber)">PyTorch</span>
              <span class="tag" style="background:rgba(212,132,74,.15); color:var(--amber)">RAG</span>
            </div>
            <div style="display:flex; gap:24px; margin-bottom:16px">
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">23</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">文章</span></div>
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">2.1k</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">粉丝</span></div>
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">8.4k</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">获赞</span></div>
            </div>
            <!-- 内容标签 -->
            <div style="display:flex; border-bottom:.5px solid var(--bd); margin:0 -24px; padding:0 24px">
              <div v-for="t in [{ id:'posts', label:'帖子' }, { id:'videos', label:'视频' }, { id:'resources', label:'资源' }, { id:'columns', label:'专栏' }, { id:'ideas', label:'Idea' }]" :key="t.id"
                   class="profile-tab" :class="{ on: profileTab === t.id }"
                   @click="profileTab = t.id as any">{{ t.label }}</div>
            </div>
            <div style="padding-top:12px">
              <template v-if="profileTab === 'posts'">
                <div v-for="post in myPosts.filter(p => p.kind === 'article' || !p.kind)" :key="post.title"
                     class="post-row" @click="post.refUrl ? router.push(post.refUrl) : router.push('/post/' + post.id)">
                  <div style="font-size:13.5px; font-weight:500; color:var(--tx); margin-bottom:4px">{{ post.title }}</div>
                  <div style="display:flex; gap:11px; font-size:10.5px; color:var(--tx3)">
                    <span>👁 {{ post.views }}</span>
                    <span>👍 {{ post.likes }}</span>
                    <span style="margin-left:auto">{{ post.time }}</span>
                  </div>
                </div>
                <div v-if="!myPosts.filter(p => p.kind === 'article' || !p.kind).length" style="font-size:12px; color:var(--tx3); padding:16px 0; text-align:center">暂无帖子</div>
              </template>
              <template v-else-if="profileTab === 'ideas'">
                <div v-for="idea in myPosts.filter(p => p.kind === 'idea')" :key="idea.title"
                     class="post-row" @click="idea.refUrl ? router.push(idea.refUrl) : undefined">
                  <div style="font-size:13.5px; font-weight:500; color:var(--tx); margin-bottom:4px">💡 {{ idea.title }}</div>
                  <div style="display:flex; gap:11px; font-size:10.5px; color:var(--tx3)">
                    <span>👁 {{ idea.views }}</span>
                    <span>👍 {{ idea.likes }}</span>
                    <span style="margin-left:auto">{{ idea.time }}</span>
                  </div>
                </div>
                <div v-if="!myPosts.filter(p => p.kind === 'idea').length" style="font-size:12px; color:var(--tx3); padding:16px 0; text-align:center">暂无公开 Idea</div>
              </template>
              <template v-else>
                <div style="font-size:12px; color:var(--tx3); padding:16px 0; text-align:center">该分类内容将陆续开放</div>
              </template>
            </div>
          </div>
        </div>

        <!-- 编辑模式 -->
        <div v-if="editMode" style="padding:20px 24px">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:16px">
            <div class="ppanel-title" style="margin-bottom:0; border-bottom:none; padding-bottom:0">编辑个人资料</div>
            <div style="display:flex; gap:7px">
              <button class="btn btn-g btn-sm" @click="editMode = false">取消</button>
              <button class="btn btn-p btn-sm" @click="saveProfile()">✅ 保存</button>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:16px; margin-bottom:20px; padding-bottom:16px; border-bottom:.5px solid var(--bd)">
            <div style="position:relative; flex-shrink:0">
              <div class="ava a72" style="background:linear-gradient(135deg,var(--amber),#c46a2a); font-size:28px; cursor:pointer">K</div>
              <div style="position:absolute; bottom:0; right:0; background:var(--amber); border-radius:50%; width:22px; height:22px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:12px">📷</div>
            </div>
            <div style="font-size:11.5px; color:var(--tx3)">点击头像更换</div>
          </div>
          <label class="fl">昵称</label>
          <input class="fi" v-model="editForm.nickname" />
          <label class="fl">用户名</label>
          <input class="fi" v-model="editForm.username" />
          <label class="fl">个人简介</label>
          <textarea class="fi" v-model="editForm.bio" rows="3"></textarea>
          <label class="fl">GitHub</label>
          <input class="fi" v-model="editForm.github" placeholder="https://github.com/..." />
          <label class="fl">个人网站</label>
          <input class="fi" v-model="editForm.website" placeholder="https://..." />
          <label class="fl">所在地</label>
          <input class="fi" v-model="editForm.location" placeholder="城市 / 国家" />
        </div>
      </div>

      <!-- ══ 钱包 ══ -->
      <div v-if="activePanel === 'wallet'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">钱包</div>
        <!-- 余额卡 -->
        <div class="wallet-card">
          <div style="font-size:11px; color:var(--tx3)">可用余额</div>
          <div class="walbal" @click="balanceVisible = !balanceVisible">
            {{ balanceVisible ? '¥' + balance.toFixed(2) : '****' }}
          </div>
          <div style="font-size:10.5px; color:var(--tx3); cursor:pointer; margin-bottom:12px" @click="balanceVisible = !balanceVisible">
            👁 点击显示/隐藏金额
          </div>
          <div class="walact">
            <button class="btn btn-p btn-sm" @click="walletModalMode = 'recharge'; showWalletModal = true">充值</button>
            <button class="btn btn-g btn-sm" @click="walletModalMode = 'withdraw'; showWalletModal = true">提现</button>
          </div>
        </div>
        <!-- 收益统计 -->
        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:16px">
          <div v-for="s in incomeStats" :key="s.label" class="stat-card">
            <div class="stat-lbl">{{ s.label }}</div>
            <div class="stat-val">{{ s.val }}</div>
            <div v-if="s.change" class="stat-chg">{{ s.change }}</div>
          </div>
        </div>
        <!-- 收益来源 -->
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">收益来源</div>
        <div style="background:var(--s2); border-radius:8px; padding:12px; margin-bottom:14px">
          <div v-for="src in incomeSources" :key="src.label" style="margin-bottom:8px">
            <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:3px">
              <span style="color:var(--tx2)">{{ src.label }}</span>
              <span style="color:var(--al)">{{ src.pct }}%</span>
            </div>
            <div style="height:5px; background:var(--bd); border-radius:3px">
              <div :style="{ width: src.pct + '%', height: '100%', background: 'var(--amber)', borderRadius: '3px' }"></div>
            </div>
          </div>
        </div>
        <!-- 收支明细 -->
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">收支明细</div>
        <div v-for="t in transactions" :key="t.text" class="crow">
          <span>{{ t.icon }}</span>
          <span class="crowt" style="margin-left:7px; flex:1">{{ t.text }}</span>
          <span class="crowm" :style="{ color: t.positive ? 'var(--green)' : 'var(--red)' }">{{ t.amount }}</span>
          <span style="font-size:10px; color:var(--tx3); margin-left:8px">{{ t.time }}</span>
        </div>
      </div>

      <!-- ══ 收藏夹 ══ -->
      <div v-if="activePanel === 'favorites'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">收藏夹</div>
        <div v-for="fav in favorites" :key="fav.title" class="post-row" @click="router.push('/post/1')">
          <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:4px">{{ fav.title }}</div>
          <div style="font-size:10.5px; color:var(--tx3)">{{ fav.author }} · {{ fav.time }}</div>
        </div>
        <div v-if="!favorites.length" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无收藏内容</div>
      </div>

      <!-- ══ 历史记录 ══ -->
      <div v-if="activePanel === 'history'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">历史记录</div>
        <div v-for="h in history" :key="h.title" class="post-row" @click="router.push('/post/1')">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px">
            <span class="tag" style="font-size:9px">{{ h.type }}</span>
            <span style="font-size:13px; font-weight:500; color:var(--tx)">{{ h.title }}</span>
          </div>
          <div style="font-size:10.5px; color:var(--tx3)">{{ h.time }}</div>
        </div>
      </div>

      <!-- ══ 关注/粉丝 ══ -->
      <div v-if="activePanel === 'follows'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">关注 / 粉丝</div>
        <div style="display:flex; gap:8px; margin-bottom:16px">
          <button class="btn" :class="followTab === 'following' ? 'btn-p' : 'btn-g'" @click="followTab = 'following'">关注 ({{ following.length }})</button>
          <button class="btn" :class="followTab === 'followers' ? 'btn-p' : 'btn-g'" @click="followTab = 'followers'">粉丝 ({{ followers.length }})</button>
        </div>
        <div v-for="u in (followTab === 'following' ? following : followers)" :key="u.handle" class="follow-row">
          <div class="ava a36" :style="{ background: u.color }">{{ u.avatar }}</div>
          <div style="flex:1; min-width:0">
            <div style="font-size:13px; font-weight:500; color:var(--tx)">{{ u.name }}</div>
            <div style="font-size:10.5px; color:var(--tx3)">{{ u.handle }} · {{ u.bio }}</div>
          </div>
          <button class="btn btn-g btn-xs" @click="ui.toast('操作成功', 'success')">
            {{ followTab === 'following' ? '取消关注' : '关注' }}
          </button>
        </div>
      </div>

      <!-- ══ 创作中心 ══ -->
      <div v-if="activePanel === 'create'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">创作中心</div>
        <div style="display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:20px">
          <div v-for="s in createStats" :key="s.label" class="stat-card">
            <div style="font-size:18px; margin-bottom:4px">{{ s.icon }}</div>
            <div class="stat-val">{{ s.val }}</div>
            <div class="stat-lbl">{{ s.label }}</div>
          </div>
        </div>
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:12px">我的内容</div>
        <div v-for="post in myPosts" :key="post.title" class="post-row">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:4px">
            <span style="font-size:13px; font-weight:500; color:var(--tx)">{{ post.title }}</span>
            <div style="display:flex; gap:6px">
              <button class="btn btn-g btn-xs" @click="router.push('/notes')">编辑</button>
              <button class="btn btn-g btn-xs" style="color:var(--red)" @click="ui.toast('已删除', 'error')">删除</button>
            </div>
          </div>
          <div style="font-size:10.5px; color:var(--tx3)">👁 {{ post.views }} · 👍 {{ post.likes }} · {{ post.time }}</div>
        </div>
      </div>

      <!-- ══ API 管理 ══ -->
      <div v-if="activePanel === 'api'" class="ppanel on" style="overflow-y:auto; padding:16px 20px">
        <div class="ppanel-title">API 管理</div>
        <!-- API Key 列表 -->
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px">
          <span style="font-size:12px; color:var(--tx2)">你的 API Keys</span>
          <button class="btn btn-p btn-xs" @click="showCreateKeyModal = true">＋ 新建 Key</button>
        </div>
        <div v-for="k in apiKeys" :key="k.id" class="api-key-row">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px">
            <span style="font-size:12px; font-weight:600; color:var(--tx)">{{ k.name }}</span>
            <div style="display:flex; gap:6px">
              <button class="btn btn-g btn-xs" @click="copyKey(k.key)">📋 复制</button>
              <button class="btn btn-g btn-xs" style="color:var(--red)" @click="deleteApiKey(k.id)">删除</button>
            </div>
          </div>
          <div style="font-family:monospace; font-size:11px; color:var(--tx3); background:var(--bg); padding:6px 10px; border-radius:6px; margin-bottom:6px">
            {{ showApiKeyFull[k.id] ? k.key : k.key.slice(0, 20) + '...' }}
            <span style="cursor:pointer; margin-left:8px; color:var(--amber)" @click="showApiKeyFull[k.id] = !showApiKeyFull[k.id]">
              {{ showApiKeyFull[k.id] ? '隐藏' : '显示' }}
            </span>
          </div>
          <div style="font-size:10px; color:var(--tx3)">创建于 {{ k.created }} · 最近使用：{{ k.lastUsed }} · 用量：{{ k.usage }}</div>
        </div>

        <!-- 代码示例 -->
        <div style="margin-top:20px">
          <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:10px">快速接入</div>
          <div style="background:var(--s2); border-radius:8px; padding:10px; margin-bottom:10px">
            <div style="font-size:11px; font-weight:600; color:var(--tx2); margin-bottom:6px">端点地址</div>
            <div style="background:var(--bg); border-radius:6px; padding:8px 10px; display:flex; align-items:center; justify-content:space-between">
              <div>
                <div style="font-size:9.5px; color:var(--tx3); margin-bottom:2px">Base URL</div>
                <div style="font-size:11px; color:var(--al)">https://api.kapibala.ai/v1</div>
              </div>
              <button class="btn btn-g btn-xs" @click="copyKey('https://api.kapibala.ai/v1')">📋</button>
            </div>
          </div>
          <div style="display:flex; gap:6px; margin-bottom:10px">
            <button v-for="t in ['python', 'js', 'curl']" :key="t"
                    class="btn btn-sm" :class="codeTab === t ? 'btn-p' : 'btn-g'"
                    @click="codeTab = t as any">{{ t === 'js' ? 'JavaScript' : t === 'curl' ? 'cURL' : 'Python' }}</button>
          </div>
          <div style="background:var(--bg); border:.5px solid var(--bd2); border-left:2.5px solid var(--amber); border-radius:7px; padding:12px; font-family:monospace; font-size:11px; color:var(--tx2); line-height:1.7; position:relative; white-space:pre-wrap">{{ codeSamples[codeTab] }}<button class="btn btn-g btn-xs" style="position:absolute; top:8px; right:8px" @click="copyKey(codeSamples[codeTab])">📋 复制</button></div>
          <div style="margin-top:12px; background:var(--ad); border-radius:8px; padding:10px; font-size:11px; color:var(--tx2); line-height:1.7">
            💡 <strong>兼容 OpenAI 格式</strong>，可直接替换 base_url 使用。支持所有主流 SDK（Python / Node.js / Go / Java）。
          </div>
        </div>

        <!-- 新建 Key 弹窗 -->
        <div v-if="showCreateKeyModal" class="modal-overlay" @click.self="showCreateKeyModal = false">
          <div class="modal-box" style="width:360px">
            <div class="modal-hd">
              <span>新建 API Key</span>
              <button class="modal-close" @click="showCreateKeyModal = false">✕</button>
            </div>
            <label class="fl">Key 名称</label>
            <input class="fi" v-model="newKeyName" placeholder="例：生产环境" @keydown.enter="createApiKey()" />
            <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:14px">
              <button class="btn btn-g btn-sm" @click="showCreateKeyModal = false">取消</button>
              <button class="btn btn-p btn-sm" @click="createApiKey()">创建</button>
            </div>
          </div>
        </div>
      </div>

      <!-- ══ 消息通知 ══ -->
      <div v-if="activePanel === 'messages'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:14px">
          <div class="ppanel-title" style="margin-bottom:0; border-bottom:none; padding-bottom:0">消息通知</div>
          <button class="btn btn-g btn-sm" @click="markAllRead()">全部已读</button>
        </div>
        <div style="display:flex; gap:6px; margin-bottom:14px">
          <button v-for="t in [{ id:'system', label:'系统通知' }, { id:'official', label:'官方公告' }, { id:'interaction', label:'互动消息' }]" :key="t.id"
                  class="btn btn-sm" :class="msgTab === t.id ? 'btn-p' : 'btn-g'"
                  @click="msgTab = t.id as any">{{ t.label }}</button>
        </div>
        <div v-for="msg in filteredMessages" :key="msg.title" class="msg-row" :class="{ unread: !msg.read }" @click="msg.read = true">
          <div class="msg-icon">{{ msg.icon }}</div>
          <div style="flex:1; min-width:0">
            <div style="font-size:12.5px; font-weight:500; color:var(--tx); margin-bottom:3px">{{ msg.title }}</div>
            <div style="font-size:11px; color:var(--tx2); line-height:1.5">{{ msg.text }}</div>
            <div style="font-size:10px; color:var(--tx3); margin-top:4px">{{ msg.time }}</div>
          </div>
          <div v-if="!msg.read" class="msg-dot"></div>
        </div>
        <div v-if="!filteredMessages.length" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无消息</div>
      </div>

    </div><!-- /pmain -->

    <!-- ══ 充值/提现弹窗 ══ -->
    <div v-if="showWalletModal" class="modal-overlay" @click.self="showWalletModal = false">
      <div class="modal-box" style="width:380px">
        <button class="modal-close" @click="showWalletModal = false">✕</button>

        <!-- 充值 -->
        <div v-if="walletModalMode === 'recharge'">
          <div style="font-size:15px; font-weight:600; color:var(--tx); margin-bottom:16px">充值</div>
          <div style="font-size:11px; color:var(--tx3); margin-bottom:8px">选择充值金额</div>
          <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:12px">
            <button v-for="amt in ['10','30','50','100','200','500']" :key="amt"
                    class="wm-amt" :class="{ on: rechargeAmt === amt && !rechargeCustom }"
                    @click="rechargeAmt = amt; rechargeCustom = ''">¥{{ amt }}</button>
          </div>
          <div style="font-size:11px; color:var(--tx3); margin-bottom:5px">或自定义金额</div>
          <input class="fi" type="number" min="1" v-model="rechargeCustom" placeholder="输入金额（元）" style="margin-bottom:14px; width:100%; box-sizing:border-box" />
          <div style="font-size:11px; color:var(--tx3); margin-bottom:8px">支付方式</div>
          <div style="display:flex; gap:10px; margin-bottom:18px">
            <div class="wm-pay" :class="{ on: payMethod === 'alipay' }" @click="payMethod = 'alipay'">
              <span style="font-size:20px">🟦</span><span style="font-size:12px; font-weight:500">支付宝</span>
            </div>
            <div class="wm-pay" :class="{ on: payMethod === 'wechat' }" @click="payMethod = 'wechat'">
              <span style="font-size:20px">💚</span><span style="font-size:12px; font-weight:500">微信支付</span>
            </div>
          </div>
          <button class="btn btn-p btn-sm" style="width:100%; justify-content:center; padding:10px" @click="confirmRecharge()">确认充值</button>
        </div>

        <!-- 提现 -->
        <div v-if="walletModalMode === 'withdraw'">
          <div style="font-size:15px; font-weight:600; color:var(--tx); margin-bottom:16px">提现</div>
          <div style="background:var(--s2); border-radius:8px; padding:12px; margin-bottom:14px; font-size:12px; color:var(--tx2)">
            可提现余额：<strong style="color:var(--amber)">¥{{ balance.toFixed(2) }}</strong>
          </div>
          <label class="fl">提现金额（元）</label>
          <input class="fi" type="number" v-model="withdrawAmt" placeholder="最低提现 ¥10" style="margin-bottom:10px" />
          <label class="fl">收款账户（支付宝/微信）</label>
          <input class="fi" v-model="withdrawAccount" placeholder="请输入收款账号" style="margin-bottom:14px" />
          <div style="font-size:11px; color:var(--tx3); margin-bottom:14px">⚠️ 提现申请提交后，预计1-3个工作日到账。平台收取 2% 手续费。</div>
          <button class="btn btn-p btn-sm" style="width:100%; justify-content:center; padding:10px" @click="confirmWithdraw()">确认提现</button>
        </div>
      </div>
    </div>

  </div>
</template>

<style scoped>
/* ── 左侧导航 ── */
.pnav {
  width: 180px; flex-shrink: 0; background: #171513;
  border-right: .5px solid var(--bd); display: flex; flex-direction: column;
  padding: 0 0 12px; overflow: hidden;
}
.pnav-user {
  padding: 14px 10px 16px; border-bottom: .5px solid var(--bd);
  margin-bottom: 5px; text-align: center;
}
.pnavi {
  display: flex; align-items: center; gap: 8px; padding: 9px 14px;
  font-size: 12.5px; color: var(--tx2); cursor: pointer; transition: all .12s;
  border-radius: 0; position: relative;
}
.pnavi:hover { background: var(--s2); color: var(--tx); }
.pnavi.on { background: rgba(212,132,74,.1); color: var(--al); }
.pnavico { font-size: 14px; }
.pnav-badge {
  position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
  background: var(--red); color: #fff; border-radius: 999px;
  font-size: 9px; padding: 1px 5px; min-width: 16px; text-align: center;
}

/* ── 主内容区 ── */
.pmain { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-width: 0; }
.ppanel { flex: 1; display: flex; flex-direction: column; }
.ppanel-title {
  font-size: 15px; font-weight: 700; color: var(--tx);
  padding-bottom: 14px; border-bottom: .5px solid var(--bd); margin-bottom: 16px;
}

/* ── 个人资料 ── */
.profile-tab {
  padding: 10px 15px; font-size: 12.5px; color: var(--tx2);
  cursor: pointer; border-bottom: 2px solid transparent; transition: all .15s;
}
.profile-tab.on { color: var(--al); border-bottom-color: var(--amber); }
.post-row {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 9px;
  padding: 12px; margin-bottom: 9px; cursor: pointer; transition: border-color .15s;
}
.post-row:hover { border-color: var(--bd2); }

/* ── 钱包 ── */
.wallet-card {
  background: linear-gradient(135deg, rgba(212,132,74,.15), rgba(212,132,74,.05));
  border: .5px solid rgba(212,132,74,.3); border-radius: 14px;
  padding: 18px 20px; margin-bottom: 16px;
}
.walbal { font-size: 32px; font-weight: 700; color: var(--tx); margin: 8px 0 4px; cursor: pointer; }
.walact { display: flex; gap: 10px; }
.stat-card { background: var(--s2); border-radius: 8px; padding: 12px; }
.stat-lbl { font-size: 10px; color: var(--tx3); margin-bottom: 4px; }
.stat-val { font-size: 18px; font-weight: 700; color: var(--tx); }
.stat-chg { font-size: 10px; color: var(--green); margin-top: 2px; }
.crow { display: flex; align-items: center; padding: 9px 0; border-top: .5px solid var(--bd); font-size: 12px; }
.crowt { color: var(--tx2); }
.crowm { margin-left: auto; font-weight: 500; }

/* ── 关注 ── */
.follow-row { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: .5px solid var(--bd); }

/* ── API ── */
.api-key-row { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; padding: 12px; margin-bottom: 10px; }

/* ── 消息 ── */
.msg-row {
  display: flex; align-items: flex-start; gap: 12px; padding: 12px 0;
  border-top: .5px solid var(--bd); cursor: pointer; transition: background .12s;
}
.msg-row:hover { background: rgba(255,255,255,.02); }
.msg-row.unread { background: rgba(212,132,74,.04); }
.msg-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--s2); display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0; }
.msg-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--amber); flex-shrink: 0; margin-top: 4px; }

/* ── 充值/提现弹窗 ── */
.wm-amt {
  padding: 8px; border-radius: 8px; background: var(--s2); border: .5px solid var(--bd);
  color: var(--tx2); font-size: 13px; cursor: pointer; transition: all .12s;
}
.wm-amt.on, .wm-amt:hover { background: var(--ad); border-color: rgba(212,132,74,.5); color: var(--al); }
.wm-pay {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px;
  padding: 10px; border-radius: 10px; background: var(--s2); border: .5px solid var(--bd);
  cursor: pointer; transition: all .12s;
}
.wm-pay.on { background: rgba(212,132,74,.1); border-color: rgba(212,132,74,.5); }
</style>
