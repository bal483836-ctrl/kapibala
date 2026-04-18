<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { PostApi, UserApi, WalletApi } from '@/api/endpoints'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()
const inbox = useInboxStore()

// ── 面板切换 ──
type Panel = 'info' | 'wallet' | 'favorites' | 'history' | 'follows' | 'create' | 'api' | 'messages'
const activePanel = ref<Panel>((route.query.tab as Panel) || 'info')

// ── 编辑模式 ──
const editMode = ref(false)
const editForm = ref({
  nickname: auth.user?.nickname || 'kapibala',
  username: auth.user?.username || 'kapy_ai',
  bio: auth.user?.bio || 'AI研究者 & 开源贡献者，专注大语言模型与多模态方向。',
  github: '',
  website: '',
  location: ''
})
const avatarPreview = ref<string | null>(null)

function syncEditForm() {
  editForm.value = {
    ...editForm.value,
    nickname: auth.user?.nickname || 'kapibala',
    username: auth.user?.username || 'kapy_ai',
    bio: auth.user?.bio || 'AI研究者 & 开源贡献者，专注大语言模型与多模态方向。'
  }
}

async function saveProfile() {
  try {
    const profile = await UserApi.update({
      nickname: editForm.value.nickname,
      bio: editForm.value.bio
    })
    auth.user = {
      ...(auth.user || {}),
      ...profile,
      username: auth.user?.username || editForm.value.username
    } as any
    localStorage.setItem('kapibala.user', JSON.stringify(auth.user))
    editMode.value = false
    ui.toast('✅ 个人资料已保存', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '保存失败，请稍后重试', 'error')
  }
}

// ── 钱包 ──
const balanceVisible = ref(false)
const balance = ref(0)
const frozenBalance = ref(0)
const pointBalance = ref(0)
const showWalletModal = ref(false)
const walletModalMode = ref<'recharge' | 'withdraw'>('recharge')
const rechargeAmt = ref('10')
const rechargeCustom = ref('')
const payMethod = ref<'alipay' | 'wechat'>('alipay')
const withdrawAmt = ref('')
const withdrawAccount = ref('')
const walletLoading = ref(false)

const transactions = ref<Array<{ icon: string; text: string; amount: string; positive: boolean; time: string }>>([])
const rewardLedger = ref<any[]>([])
const profileStats = ref({ posts: 0, notes: 0, likes: 0, views: 0 })

function formatMoney(value: number) {
  return `¥${value.toFixed(2)}`
}

function formatRelativeTime(value?: string) {
  if (!value) return '刚刚'
  const diff = Date.now() - new Date(value).getTime()
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))}分钟前`
  if (diff < day) return `${Math.max(1, Math.round(diff / hour))}小时前`
  if (diff < 7 * day) return `${Math.max(1, Math.round(diff / day))}天前`
  return new Date(value).toLocaleDateString('zh-CN')
}

function formatCompactStat(value?: number) {
  const num = Number(value || 0)
  if (num >= 10000) return `${(num / 10000).toFixed(num >= 100000 ? 0 : 1)}w`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}k`
  return `${num}`
}

function mapTransactionItem(item: any) {
  const positive = item.kind === 'topup' || item.kind === 'sale' || item.kind === 'income' || item.kind === 'reward_received'
  const amount = Number(item.amount || 0)
  const sign = positive ? '+' : '-'
  const labelMap: Record<string, string> = {
    topup: '钱包充值',
    withdraw: '余额提现',
    reward_sent: '投币 / 打赏支出',
    reward_received: '投币 / 打赏收入',
    sale: '内容销售收入',
    income: '平台收益入账',
    purchase: '购买内容消费'
  }
  return {
    icon: positive ? '💰' : '💳',
    text: item.title || labelMap[item.kind] || '钱包流水',
    amount: `${sign}${formatMoney(Math.abs(amount))}`,
    positive,
    time: formatRelativeTime(item.createdAt)
  }
}

const incomeStats = computed(() => {
  const totalIncome = rewardLedger.value
    .filter((item) => Number(item.amount || 0) > 0)
    .reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const monthIncome = rewardLedger.value
    .filter((item) => {
      const createdAt = new Date(item.createdAt)
      const now = new Date()
      return createdAt.getFullYear() === now.getFullYear() && createdAt.getMonth() === now.getMonth() && Number(item.amount || 0) > 0
    })
    .reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const rewardIncome = rewardLedger.value.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  return [
    { label: '累计收益', val: formatMoney(totalIncome), change: `内容互动 ${rewardLedger.value.length} 笔` },
    { label: '本月收益', val: formatMoney(monthIncome), change: '' },
    { label: '打赏收入', val: formatMoney(rewardIncome), change: '' }
  ]
})

const incomeSources = computed(() => {
  const sourceCounts: Record<string, number> = {
    资源打赏: 0,
    帖子打赏: 0,
    视频打赏: 0,
    服务打赏: 0
  }
  rewardLedger.value.forEach((item) => {
    const type = item.targetType === 'resource' ? '资源打赏'
      : item.targetType === 'post' ? '帖子打赏'
      : item.targetType === 'video' ? '视频打赏'
      : '服务打赏'
    sourceCounts[type] += Number(item.amount || 0)
  })
  const total = Object.values(sourceCounts).reduce((sum, item) => sum + item, 0) || 1
  return Object.entries(sourceCounts)
    .filter(([, amount]) => amount > 0)
    .map(([label, amount]) => ({ label, pct: Math.max(6, Math.round((amount / total) * 100)) }))
})

async function loadWalletData() {
  if (!auth.isLoggedIn) return
  walletLoading.value = true
  try {
    const [wallet, history, rewards] = await Promise.all([
      WalletApi.balance(),
      WalletApi.history({ page: 1, pageSize: 12 }),
      WalletApi.rewards({ role: 'received', page: 1, pageSize: 12 })
    ])
    balance.value = Number(wallet.cash || 0)
    frozenBalance.value = Number(wallet.frozen || 0)
    pointBalance.value = Number(wallet.points || 0)
    transactions.value = history.items.map(mapTransactionItem)
    rewardLedger.value = rewards.items
  } catch (error: any) {
    ui.toast(error?.message || '钱包数据加载失败', 'error')
  } finally {
    walletLoading.value = false
  }
}

async function confirmRecharge() {
  const amt = Number(rechargeCustom.value || rechargeAmt.value)
  if (!amt || amt <= 0) {
    ui.toast('请输入有效充值金额', 'error')
    return
  }
  try {
    const result = await WalletApi.topup(amt, payMethod.value)
    ui.toast(`充值订单已创建：${result.orderId}`, 'success')
    showWalletModal.value = false
    await loadWalletData()
  } catch (error: any) {
    ui.toast(error?.message || '充值创建失败', 'error')
  }
}

async function confirmWithdraw() {
  const amt = Number(withdrawAmt.value)
  if (!amt || !withdrawAccount.value) {
    ui.toast('请填写完整提现信息', 'error')
    return
  }
  try {
    const result = await WalletApi.withdraw(amt)
    ui.toast(`提现申请已提交：${result.orderId}`, 'success')
    showWalletModal.value = false
    await loadWalletData()
  } catch (error: any) {
    ui.toast(error?.message || '提现申请失败', 'error')
  }
}

// ── API 管理 ──
const apiKeys = ref([
  { id: 1, name: '生产环境', key: 'kap-sk-prod-xxxx...xxxx', created: '2024-01-15', lastUsed: '2小时前', usage: '12,400 tokens' },
  { id: 2, name: '测试环境', key: 'kap-sk-test-xxxx...xxxx', created: '2024-02-20', lastUsed: '3天前', usage: '2,100 tokens' }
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
  }'`
}

// ── 帖子列表 ──
const profileTab = ref<'posts' | 'videos' | 'resources' | 'columns'>('posts')
const collectionsLoading = ref(false)
const myPosts = ref<Array<{ id: string; title: string; views: string; likes: string; time: string; refUrl: string }>>([])

// ── 收藏夹 ──
const favorites = ref<Array<{ id: string; title: string; author: string; time: string; refUrl: string }>>([])

// ── 历史记录 ──
const history = ref<Array<{ id: string; title: string; time: string; type: string; subtitle?: string; refUrl: string }>>([])

async function loadProfileCollections() {
  if (!auth.isLoggedIn || !auth.user?.id) return
  collectionsLoading.value = true
  try {
    const [bookmarkItems, historyItems, posts] = await Promise.all([
      UserApi.bookmarks(20),
      UserApi.history(20),
      PostApi.list({ page: 1, pageSize: 20, author: auth.user.id } as any)
    ])
    favorites.value = bookmarkItems.map((item) => ({
      id: item.id,
      title: item.title,
      author: item.author,
      time: formatRelativeTime(item.createdAt),
      refUrl: item.refUrl
    }))
    history.value = historyItems.map((item) => ({
      id: item.id,
      title: item.title,
      subtitle: item.subtitle,
      time: formatRelativeTime(item.createdAt),
      type: item.type,
      refUrl: item.refUrl
    }))
    myPosts.value = posts.items.map((post: any) => ({
      id: post.id,
      title: post.title,
      views: formatCompactStat(post.viewsCount),
      likes: formatCompactStat(post.likesCount),
      time: formatRelativeTime(post.createdAt),
      refUrl: `/post/${post.id}`
    }))
  } catch (error: any) {
    ui.toast(error?.message || '个人内容加载失败', 'error')
  } finally {
    collectionsLoading.value = false
  }
}

interface SocialProfileRow {
  id: string
  name: string
  handle: string
  bio: string
  avatar: string
  color: string
  isFollowing: boolean
  followedAt?: string
}

function avatarGradient(seed: string) {
  const palettes = [
    'linear-gradient(135deg,#5a9fd4,#2a5aa0)',
    'linear-gradient(135deg,#9b5cda,#5a2a8a)',
    'linear-gradient(135deg,#4fc4a1,#1e8f6f)',
    'linear-gradient(135deg,#d4844a,#8d3f18)',
    'linear-gradient(135deg,#6f7cff,#3740b3)'
  ]
  const sum = [...seed].reduce((acc, char) => acc + char.charCodeAt(0), 0)
  return palettes[sum % palettes.length]
}

function mapSocialProfile(user: any): SocialProfileRow {
  const nickname = user.nickname || user.username || '未命名用户'
  const username = user.username || user.nickname || 'kapibala'
  return {
    id: user.id,
    name: nickname,
    handle: `@${username}`,
    bio: user.bio || '这个用户还没有填写个人简介。',
    avatar: (nickname || username).slice(0, 1).toUpperCase(),
    color: avatarGradient(user.id || username),
    isFollowing: Boolean(user.isFollowing),
    followedAt: user.followedAt
  }
}

// ── 关注/粉丝 ──
const followTab = ref<'following' | 'followers'>('following')
const following = ref<SocialProfileRow[]>([])
const followers = ref<SocialProfileRow[]>([])
const followsLoading = ref(false)
const followPendingId = ref<string | null>(null)

async function loadFollows() {
  if (!auth.isLoggedIn) return
  followsLoading.value = true
  try {
    const [followingItems, followerItems] = await Promise.all([
      UserApi.follows('following', 50),
      UserApi.follows('followers', 50)
    ])
    following.value = followingItems.map(mapSocialProfile)
    followers.value = followerItems.map(mapSocialProfile)
  } catch (error: any) {
    ui.toast(error?.message || '关注列表加载失败', 'error')
  } finally {
    followsLoading.value = false
  }
}

async function toggleFollowUser(user: SocialProfileRow) {
  if (followPendingId.value === user.id) return
  followPendingId.value = user.id
  try {
    const result = await UserApi.follow(user.id)
    ui.toast(result.following ? '已关注该用户' : '已取消关注', 'success')
    await loadFollows()
  } catch (error: any) {
    ui.toast(error?.message || '关注操作失败', 'error')
  } finally {
    followPendingId.value = null
  }
}

// ── 创作中心 ──
const createStats = computed(() => [
  { label: '总浏览量', val: `${profileStats.value.views}`, icon: '👁' },
  { label: '总点赞数', val: `${profileStats.value.likes}`, icon: '👍' },
  { label: '帖子数', val: `${profileStats.value.posts}`, icon: '📝' },
  { label: '收益（累计）', val: incomeStats.value[0]?.val || '¥0.00', icon: '💰' }
])

const profileBadgeCount = computed(() => filteredMessages.value.filter((item) => !item.read).length)

// ── 消息通知 ──
const msgTab = ref<'system' | 'official' | 'interaction'>('system')
const messages = computed(() => inbox.notificationItems.map((item: any) => ({
  id: item.id,
  type: item.type === 'SYSTEM' ? 'system' : item.type === 'ANNOUNCEMENT' ? 'official' : 'interaction',
  icon: item.type === 'FOLLOW' ? '👥' : item.type === 'REWARD_RECEIVED' ? '💰' : item.type === 'COMMENT' ? '💬' : item.type === 'ANNOUNCEMENT' ? '📢' : '🔔',
  title: item.title,
  text: item.body,
  time: formatRelativeTime(item.createdAt),
  read: item.read,
  rawId: item.id
})))

const filteredMessages = computed(() => {
  const map = { system: 'system', official: 'official', interaction: 'interaction' }
  return messages.value.filter((m) => m.type === map[msgTab.value])
})

async function markAllRead() {
  try {
    await inbox.markAll('notif')
    ui.toast('✅ 全部已读', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '操作失败', 'error')
  }
}

async function openMessage(msg: any) {
  if (!msg.read) {
    await inbox.select(msg.rawId, 'notif')
  }
}

function openProfileRef(refUrl: string) {
  if (!refUrl) return
  if (refUrl.startsWith('/')) {
    router.push(refUrl)
    return
  }
  window.open(refUrl, '_blank', 'noopener,noreferrer')
}

async function loadProfileCenter() {
  if (!auth.isLoggedIn || !auth.user?.id) return
  try {
    const [stats] = await Promise.all([
      UserApi.stats(),
      inbox.hydrate(),
      loadWalletData(),
      loadFollows(),
      loadProfileCollections()
    ])
    profileStats.value = stats
  } catch (error: any) {
    ui.toast(error?.message || '个人中心数据加载失败', 'error')
  }
}

function logout() {
  auth.logout()
  router.push('/')
  ui.toast('已退出登录', 'info')
}

watch(() => auth.user, () => {
  syncEditForm()
}, { deep: true })

onMounted(() => {
  if (route.query.tab) activePanel.value = route.query.tab as Panel
  syncEditForm()
  loadProfileCenter()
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
        <span v-if="item.id === 'messages' && profileBadgeCount > 0"
              class="pnav-badge">{{ profileBadgeCount }}</span>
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
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">{{ profileStats.posts }}</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">文章</span></div>
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">{{ following.length + followers.length }}</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">社交连接</span></div>
              <div><span style="font-size:16px; font-weight:600; color:var(--tx)">{{ profileStats.likes }}</span><span style="font-size:10.5px; color:var(--tx3); margin-left:4px">获赞</span></div>
            </div>
            <!-- 内容标签 -->
            <div style="display:flex; border-bottom:.5px solid var(--bd); margin:0 -24px; padding:0 24px">
              <div v-for="t in [{ id:'posts', label:'帖子' }, { id:'videos', label:'视频' }, { id:'resources', label:'资源' }, { id:'columns', label:'专栏' }]" :key="t.id"
                   class="profile-tab" :class="{ on: profileTab === t.id }"
                   @click="profileTab = t.id as any">{{ t.label }}</div>
            </div>
            <div style="padding-top:12px">
              <div v-for="post in myPosts" :key="post.title"
                   class="post-row" @click="router.push('/post/1')">
                <div style="font-size:13.5px; font-weight:500; color:var(--tx); margin-bottom:4px">{{ post.title }}</div>
                <div style="display:flex; gap:11px; font-size:10.5px; color:var(--tx3)">
                  <span>👁 {{ post.views }}</span>
                  <span>👍 {{ post.likes }}</span>
                  <span style="margin-left:auto">{{ post.time }}</span>
                </div>
              </div>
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
            {{ balanceVisible ? formatMoney(balance) : '****' }}
          </div>
          <div style="font-size:10.5px; color:var(--tx3); cursor:pointer; margin-bottom:12px" @click="balanceVisible = !balanceVisible">
            👁 点击显示/隐藏金额
          </div>
          <div style="display:flex; gap:14px; font-size:10.5px; color:var(--tx3); margin-bottom:12px">
            <span>冻结：{{ balanceVisible ? formatMoney(frozenBalance) : '****' }}</span>
            <span>币值：{{ pointBalance }}</span>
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
          <div v-if="!incomeSources.length" style="font-size:11px; color:var(--tx3)">暂无收益来源数据</div>
        </div>
        <!-- 收支明细 -->
        <div style="font-size:12px; font-weight:600; color:var(--tx); margin-bottom:8px">收支明细</div>
        <div v-for="t in transactions" :key="t.text + t.time" class="crow">
          <span>{{ t.icon }}</span>
          <span class="crowt" style="margin-left:7px; flex:1">{{ t.text }}</span>
          <span class="crowm" :style="{ color: t.positive ? 'var(--green)' : 'var(--red)' }">{{ t.amount }}</span>
          <span style="font-size:10px; color:var(--tx3); margin-left:8px">{{ t.time }}</span>
        </div>
        <div v-if="!transactions.length && !walletLoading" style="font-size:11px; color:var(--tx3)">暂无钱包流水</div>
      </div>

      <!-- ══ 收藏夹 ══ -->
      <div v-if="activePanel === 'favorites'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">收藏夹</div>
        <div v-if="collectionsLoading" style="font-size:11px; color:var(--tx3); padding-bottom:12px">正在同步收藏夹…</div>
        <div v-for="fav in favorites" :key="fav.id" class="post-row" @click="openProfileRef(fav.refUrl)">
          <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:4px">{{ fav.title }}</div>
          <div style="font-size:10.5px; color:var(--tx3)">{{ fav.author }} · {{ fav.time }}</div>
        </div>
        <div v-if="!favorites.length" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无收藏内容</div>
      </div>

      <!-- ══ 历史记录 ══ -->
      <div v-if="activePanel === 'history'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">历史记录</div>
        <div v-if="collectionsLoading" style="font-size:11px; color:var(--tx3); padding-bottom:12px">正在同步历史记录…</div>
        <div v-for="h in history" :key="h.id" class="post-row" @click="openProfileRef(h.refUrl)">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px">
            <span class="tag" style="font-size:9px">{{ h.type }}</span>
            <span style="font-size:13px; font-weight:500; color:var(--tx)">{{ h.title }}</span>
          </div>
          <div style="font-size:10.5px; color:var(--tx3)">{{ h.subtitle ? `${h.subtitle} · ${h.time}` : h.time }}</div>
        </div>
        <div v-if="!history.length && !collectionsLoading" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无历史活动</div>
      </div>

      <!-- ══ 关注/粉丝 ══ -->
      <div v-if="activePanel === 'follows'" class="ppanel on" style="overflow-y:auto; padding:20px 24px">
        <div class="ppanel-title">关注 / 粉丝</div>
        <div style="display:flex; gap:8px; margin-bottom:16px">
          <button class="btn" :class="followTab === 'following' ? 'btn-p' : 'btn-g'" @click="followTab = 'following'">关注 ({{ following.length }})</button>
          <button class="btn" :class="followTab === 'followers' ? 'btn-p' : 'btn-g'" @click="followTab = 'followers'">粉丝 ({{ followers.length }})</button>
        </div>
        <div v-if="followsLoading" style="font-size:11px; color:var(--tx3); padding:12px 0">正在同步关注关系…</div>
        <div v-for="u in (followTab === 'following' ? following : followers)" :key="u.id" class="follow-row">
          <div class="ava a36" :style="{ background: u.color }">{{ u.avatar }}</div>
          <div style="flex:1; min-width:0">
            <div style="font-size:13px; font-weight:500; color:var(--tx)">{{ u.name }}</div>
            <div style="font-size:10.5px; color:var(--tx3)">{{ u.handle }} · {{ u.bio }}</div>
          </div>
          <button class="btn btn-g btn-xs" :disabled="followPendingId === u.id" @click.stop="toggleFollowUser(u)">
            {{ followPendingId === u.id ? '处理中...' : (u.isFollowing ? '已关注' : '关注') }}
          </button>
        </div>
        <div v-if="!followsLoading && !(followTab === 'following' ? following : followers).length" style="font-size:11px; color:var(--tx3); padding:12px 0">暂无{{ followTab === 'following' ? '关注' : '粉丝' }}数据</div>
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
        <div v-if="collectionsLoading" style="font-size:11px; color:var(--tx3); padding-bottom:12px">正在同步创作内容…</div>
        <div v-for="post in myPosts" :key="post.id" class="post-row">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:4px">
            <span style="font-size:13px; font-weight:500; color:var(--tx)">{{ post.title }}</span>
            <div style="display:flex; gap:6px">
              <button class="btn btn-g btn-xs" @click="openProfileRef(post.refUrl)">查看</button>
              <button class="btn btn-g btn-xs" style="color:var(--red)" @click="ui.toast('已删除', 'error')">删除</button>
            </div>
          </div>
          <div style="font-size:10.5px; color:var(--tx3)">👁 {{ post.views }} · 👍 {{ post.likes }} · {{ post.time }}</div>
        </div>
        <div v-if="!myPosts.length && !collectionsLoading" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无已发布内容</div>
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
        <div v-for="msg in filteredMessages" :key="msg.id" class="msg-row" :class="{ unread: !msg.read }" @click="openMessage(msg)">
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
  width: 190px; min-width: 190px; flex-shrink: 0; background: var(--s1);
  border-right: .5px solid var(--bd); display: flex; flex-direction: column;
  overflow-y: auto; padding-bottom: 12px;
}
.pnav-user {
  padding: 14px 10px 16px; border-bottom: .5px solid var(--bd);
  margin-bottom: 5px; text-align: center;
}
.pnavi {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px;
  margin: 1px 6px; border-radius: 7px;
  font-size: 12px; color: var(--tx2); cursor: pointer; transition: all .15s;
  white-space: nowrap;
  position: relative;
}
.pnavi:hover { background: var(--s2); color: var(--tx); }
.pnavi.on { background: var(--ad); color: var(--al); }
.pnavico { font-size: 13px; flex-shrink: 0; width: 18px; text-align: center; }
.pnav-badge {
  position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
  background: var(--red); color: #fff; border-radius: 999px;
  font-size: 9px; padding: 1px 5px; min-width: 16px; text-align: center;
}

/* ── 主内容区 ── */
.pmain { flex: 1; overflow: hidden; display: flex; position: relative; }
.ppanel { display: none; flex: 1; flex-direction: column; overflow: hidden; min-height: 0; }
.ppanel.on { display: flex; flex-direction: column; }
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
  background: linear-gradient(135deg, rgba(212,132,74,.18), rgba(37,35,42,.98));
  border: .5px solid rgba(212,132,74,.28);
  border-radius: 12px;
  padding: 16px; margin-bottom: 16px;
}
.walbal {
  font-size: 26px; font-weight: 700; color: var(--tx);
  margin: 6px 0 4px; cursor: pointer;
}
.walact { display: flex; gap: 8px; }
.crow {
  display: flex; align-items: center; padding: 10px 0;
  border-bottom: .5px solid var(--bd);
}
.crow:last-child { border-bottom: none; }
.crowt { font-size: 12px; color: var(--tx2); }
.crowm { font-size: 12px; font-weight: 600; }
.stat-card {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 9px; padding: 10px;
}
.stat-lbl { font-size: 10px; color: var(--tx3); margin-bottom: 4px; }
.stat-val { font-size: 16px; font-weight: 700; color: var(--tx); }
.stat-chg { font-size: 10px; color: var(--al); margin-top: 4px; }

/* ── 关注 / 粉丝 ── */
.follow-row {
  display: flex; align-items: center; gap: 10px; padding: 12px 0;
  border-bottom: .5px solid var(--bd);
}
.follow-row:last-child { border-bottom: none; }

/* ── API 管理 ── */
.api-key-row {
  background: var(--s1); border: .5px solid var(--bd);
  border-radius: 9px; padding: 12px; margin-bottom: 10px;
}

/* ── 消息通知 ── */
.msg-row {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 12px; border-radius: 9px; background: var(--s1);
  border: .5px solid var(--bd); margin-bottom: 9px; cursor: pointer;
}
.msg-row.unread { border-color: rgba(212,132,74,.28); background: rgba(212,132,74,.07); }
.msg-icon {
  width: 30px; height: 30px; border-radius: 50%; background: var(--ad);
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.msg-dot {
  width: 7px; height: 7px; border-radius: 50%; background: var(--amber);
  margin-top: 6px; flex-shrink: 0;
}

/* ── 弹窗 ── */
.modal-overlay {
  position: fixed; inset: 0; background: rgba(0,0,0,.45);
  display: flex; align-items: center; justify-content: center; z-index: 60;
}
.modal-box {
  background: var(--s1); border: .5px solid var(--bd2); border-radius: 12px;
  padding: 18px; position: relative; box-shadow: 0 18px 60px rgba(0,0,0,.35);
}
.modal-close {
  position: absolute; top: 10px; right: 10px; background: transparent; border: none;
  color: var(--tx3); cursor: pointer; font-size: 14px;
}
.modal-hd {
  display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;
  font-size: 14px; font-weight: 700; color: var(--tx);
}
.wm-amt {
  background: var(--s2); border: .5px solid var(--bd); border-radius: 8px;
  color: var(--tx2); padding: 10px 0; cursor: pointer;
}
.wm-amt.on { border-color: var(--amber); color: var(--al); background: var(--ad); }
.wm-pay {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px;
  padding: 10px 0; background: var(--s2); border: .5px solid var(--bd); border-radius: 8px;
  cursor: pointer;
}
.wm-pay.on { border-color: var(--amber); background: var(--ad); color: var(--al); }
.fl {
  display: block; font-size: 11px; color: var(--tx3); margin-bottom: 6px;
}
.fi {
  width: 100%; box-sizing: border-box; background: var(--s1); color: var(--tx);
  border: .5px solid var(--bd); border-radius: 8px; padding: 9px 10px; margin-bottom: 12px;
}

@media (max-width: 900px) {
  .pnav { width: 170px; min-width: 170px; }
  .pmain { min-width: 0; }
}

@media (max-width: 760px) {
  #page-profile { flex-direction: column !important; }
  .pnav {
    width: 100%; min-width: 100%; border-right: none; border-bottom: .5px solid var(--bd);
    flex-direction: row; overflow-x: auto; overflow-y: hidden; padding-bottom: 0;
  }
  .pnav-user { display: none; }
  .pnavi { flex-shrink: 0; }
  .ppanel { min-width: 0; }
}
</style>
