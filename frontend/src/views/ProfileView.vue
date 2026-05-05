<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AuthApi, PostApi, UserApi, WalletApi, IdeaApi, NoteApi, ColumnApi, VideoApi, BookmarkApi } from '@/api/endpoints'
import type {
  AiUsageOverview,
  ApiCenterOverview,
  ApiMarketModel,
  ApiQuotaConfig,
  ApiRouteConfig,
  ProfileBookmarkItem,
  ProfileFolderItem,
  ProfileHistoryItem,
  ProfileSubscriptionItem,
  WalletApiKey,
  UserProfile,
  BankAccountProfile,
  UserVerificationProfile,
} from '@/types'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()
type Panel = 'info' | 'wallet' | 'favorites' | 'history' | 'follows' | 'create' | 'api' | 'security' | 'privacy'
type ProfileContentTab = 'posts' | 'videos' | 'resources' | 'columns' | 'ideas'
type FollowTab = 'following' | 'followers' | 'subscriptions'
type CreateTab = 'content' | 'stats'
type CreateContentType = 'all' | 'article' | 'video' | 'resource' | 'column' | 'idea' | 'service'
type ResourceSubType = 'all' | 'model' | 'dataset' | 'skill' | 'mcp'
type ApiPanelTab = 'usage' | 'quota' | 'keys' | 'routes' | 'market'
type ApiMetricTab = 'tokens' | 'cost' | 'requests'

interface ContentRow {
  id: string
  title: string
  views: string
  likes: string
  collects: string
  coins: string
  coinUsers: number
  time: string
  refUrl: string
  kind: 'article' | 'video' | 'resource' | 'column' | 'idea' | 'service'
  status: 'published' | 'draft'
  reviewStatus?: string
  reviewNote?: string
  reviewSuggestion?: string
  estimatedReviewTime?: string
  publishedWithSuggestion?: boolean
  resourceSubType?: string
  cover?: string | null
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
  followersLabel?: string
}

const activePanel = ref<Panel>((route.query.tab as Panel) || 'info')
const profileTab = ref<ProfileContentTab>('posts')
const followTab = ref<FollowTab>('following')
const createTab = ref<CreateTab>('content')
const createContentType = ref<CreateContentType>('all')
const resourceSubType = ref<ResourceSubType>('all')
const apiPanelTab = ref<ApiPanelTab>('usage')
const apiWindowDays = ref<7 | 30>(7)

const editMode = ref(false)
const editForm = ref({
  nickname: '',
  username: '',
  bio: '',
  headline: '',
  github: '',
  website: '',
  location: '',
  tags: [] as string[]
})
const tagInput = ref('')
const avatarPreview = ref<string | null>(null)
const selectedAvatarFile = ref<File | null>(null)

// ── 背景图裁剪 ──
const coverPreview = ref<string | null>(null)
const showCoverCropper = ref(false)
const showColorPicker = ref(false)

// 背景设置菜单 fixed 定位
const coverMenuVisible = ref(false)
const coverMenuStyle = ref<Record<string, string>>({ top: '0px', right: '0px' })
const coverSettingBtnRef = ref<HTMLButtonElement | null>(null)

function openCoverMenu() {
  const btn = coverSettingBtnRef.value
  if (!btn) return
  const rect = btn.getBoundingClientRect()
  // 菜单在按钮上方展开，右对齐按钮右边
  // 直接用 banner 顶部 + 8px 作为 top，并用 banner 高度 - 16px 作为 maxHeight
  // 避免依赖 translateY(-100%) 导致的超出问题
  const bannerEl = btn.closest('.profile-cover') as HTMLElement | null
  const bannerRect = bannerEl ? bannerEl.getBoundingClientRect() : rect
  const menuTop = bannerRect.top + 8
  const menuMaxHeight = bannerRect.height - 16
  coverMenuStyle.value = {
    top: `${menuTop}px`,
    right: `${window.innerWidth - rect.right}px`,
    maxHeight: `${Math.max(menuMaxHeight, 60)}px`,
    overflowY: 'auto',
    transform: 'none',
  }
  coverMenuVisible.value = true
}
function closeCoverMenu() {
  coverMenuVisible.value = false
}
// 点击外部关闭菜单
function onDocClickForCoverMenu(e: MouseEvent) {
  if (!coverMenuVisible.value) return
  const target = e.target as HTMLElement
  if (target.closest('.cover-setting-wrap-fixed') || target.closest('.cover-setting-btn')) return
  coverMenuVisible.value = false
}


// 系统预设配色（渐变色，存储格式：gradient:<css-gradient>）
const PRESET_COVER_COLORS = [
  'linear-gradient(135deg, #1a1200, #2a1c00, #1a0e1a)',
  'linear-gradient(135deg, #0f2027, #203a43, #2c5364)',
  'linear-gradient(135deg, #1a0533, #2d1b69, #11998e)',
  'linear-gradient(135deg, #0d0d0d, #1a1a2e, #16213e)',
  'linear-gradient(135deg, #200122, #6f0000)',
  'linear-gradient(135deg, #0f0c29, #302b63, #24243e)',
  'linear-gradient(135deg, #1d2671, #c33764)',
  'linear-gradient(135deg, #134e5e, #71b280)',
  'linear-gradient(135deg, #373b44, #4286f4)',
  'linear-gradient(135deg, #b91c1c, #7c3aed)',
  'linear-gradient(135deg, #064e3b, #065f46, #047857)',
  'linear-gradient(135deg, #78350f, #92400e, #b45309)',
]

function getCoverStyle(coverValue: string | null | undefined): Record<string, string> {
  if (!coverValue) return {}
  if (coverValue.startsWith('gradient:')) {
    return { background: coverValue.slice(9), backgroundSize: 'cover' }
  }
  return { backgroundImage: `url(${coverValue})`, backgroundSize: 'cover', backgroundPosition: 'center' }
}

async function applyPresetColor(gradient: string) {
  showColorPicker.value = false
  const value = `gradient:${gradient}`
  coverPreview.value = value
  try {
    const updated = await UserApi.update({ coverImage: value })
    // 用服务端返回值更新本地用户数据，确保与 DB 完全同步
    const patch = Object.fromEntries(Object.entries(updated).filter(([, v]) => v !== undefined))
    auth.user = { ...(auth.user || {}), ...patch, coverImage: value } as any
    localStorage.setItem('kapibala.user', JSON.stringify(auth.user))
    coverPreview.value = null
    ui.toast('配色已更新', 'success')
  } catch (e: any) {
    coverPreview.value = null
    ui.toast(e?.message || '配色保存失败，请重试', 'error')
  }
}
const cropperSrcUrl = ref('')
const cropperCanvas = ref<HTMLCanvasElement | null>(null)
const cropperImg = ref<HTMLImageElement | null>(null)
const cropperDragging = ref(false)
const cropperResizing = ref(false)
const cropBox = ref({ x: 0, y: 0, w: 0, h: 0 })
const cropDragStart = ref({ mx: 0, my: 0, bx: 0, by: 0 })
const cropResizeStart = ref({ mx: 0, my: 0, bw: 0, bh: 0, bx: 0, by: 0 })
const cropImgNaturalSize = ref({ w: 1, h: 1 })
const cropImgDisplaySize = ref({ w: 1, h: 1, offX: 0, offY: 0 })

function openCoverCropper(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  target.value = ''
  const url = URL.createObjectURL(file)
  cropperSrcUrl.value = url
  showCoverCropper.value = true
  setTimeout(() => initCropper(url), 50)
}

function initCropper(url: string) {
  const canvas = cropperCanvas.value
  if (!canvas) return
  const img = new Image()
  img.onload = () => {
    cropperImg.value = img
    cropImgNaturalSize.value = { w: img.naturalWidth, h: img.naturalHeight }
    const maxW = canvas.parentElement!.clientWidth - 32
    const maxH = 420
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1)
    const dw = Math.round(img.naturalWidth * scale)
    const dh = Math.round(img.naturalHeight * scale)
    canvas.width = maxW
    canvas.height = Math.max(dh, 200)
    const offX = Math.round((maxW - dw) / 2)
    const offY = Math.round((canvas.height - dh) / 2)
    cropImgDisplaySize.value = { w: dw, h: dh, offX, offY }
    // 初始裁剪框：3:1 宽高比，居中
    const boxH = Math.min(Math.round(dw / 3), dh)
    const boxW = Math.min(dw, Math.round(boxH * 3))
    cropBox.value = {
      x: offX + Math.round((dw - boxW) / 2),
      y: offY + Math.round((dh - boxH) / 2),
      w: boxW,
      h: boxH
    }
    drawCropper()
  }
  img.src = url
}

function drawCropper() {
  const canvas = cropperCanvas.value
  const img = cropperImg.value
  if (!canvas || !img) return
  const ctx = canvas.getContext('2d')!
  const { w: dw, h: dh, offX, offY } = cropImgDisplaySize.value
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, offX, offY, dw, dh)
  // 遮罩
  ctx.fillStyle = 'rgba(0,0,0,0.5)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // 裁剪框镂空
  const { x, y, w, h } = cropBox.value
  ctx.clearRect(x, y, w, h)
  ctx.drawImage(img, offX, offY, dw, dh)
  // 边框
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 2
  ctx.strokeRect(x, y, w, h)
  // 三等分线
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'
  ctx.lineWidth = 1
  for (let i = 1; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(x + w * i / 3, y); ctx.lineTo(x + w * i / 3, y + h); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(x, y + h * i / 3); ctx.lineTo(x + w, y + h * i / 3); ctx.stroke()
  }
  // 四角拖拽手柄
  ctx.fillStyle = '#fff'
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]
  corners.forEach(([cx, cy]) => { ctx.fillRect(cx - 5, cy - 5, 10, 10) })
}

function onCropMouseDown(e: MouseEvent) {
  const canvas = cropperCanvas.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const mx = e.clientX - rect.left
  const my = e.clientY - rect.top
  const { x, y, w, h } = cropBox.value
  // 检测是否在角落（缩放）
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]
  for (const [cx, cy] of corners) {
    if (Math.abs(mx - cx) < 10 && Math.abs(my - cy) < 10) {
      cropperResizing.value = true
      cropResizeStart.value = { mx, my, bw: w, bh: h, bx: x, by: y }
      return
    }
  }
  // 检测是否在框内（移动）
  if (mx >= x && mx <= x + w && my >= y && my <= y + h) {
    cropperDragging.value = true
    cropDragStart.value = { mx, my, bx: x, by: y }
  }
}

function onCropMouseMove(e: MouseEvent) {
  const canvas = cropperCanvas.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const mx = e.clientX - rect.left
  const my = e.clientY - rect.top
  const { offX, offY, w: dw, h: dh } = cropImgDisplaySize.value
  const imgLeft = offX, imgTop = offY, imgRight = offX + dw, imgBottom = offY + dh

  if (cropperDragging.value) {
    const { mx: sx, my: sy, bx, by } = cropDragStart.value
    const { w, h } = cropBox.value
    let nx = bx + (mx - sx)
    let ny = by + (my - sy)
    nx = Math.max(imgLeft, Math.min(imgRight - w, nx))
    ny = Math.max(imgTop, Math.min(imgBottom - h, ny))
    cropBox.value = { ...cropBox.value, x: nx, y: ny }
    drawCropper()
  } else if (cropperResizing.value) {
    const { mx: sx, my: sy, bw, bh, bx, by } = cropResizeStart.value
    let nw = bw + (mx - sx)
    let nh = bh + (my - sy)
    nw = Math.max(60, Math.min(imgRight - bx, nw))
    nh = Math.max(20, Math.min(imgBottom - by, nh))
    cropBox.value = { x: bx, y: by, w: nw, h: nh }
    drawCropper()
  }
}

function onCropMouseUp() {
  cropperDragging.value = false
  cropperResizing.value = false
}

async function confirmCrop() {
  const canvas = cropperCanvas.value
  const img = cropperImg.value
  if (!canvas || !img) return
  const { x, y, w, h } = cropBox.value
  const { offX, offY, w: dw, h: dh } = cropImgDisplaySize.value
  const scaleX = cropImgNaturalSize.value.w / dw
  const scaleY = cropImgNaturalSize.value.h / dh
  const sx = (x - offX) * scaleX
  const sy = (y - offY) * scaleY
  const sw = w * scaleX
  const sh = h * scaleY
  const outCanvas = document.createElement('canvas')
  const outW = Math.min(1500, Math.round(sw))
  const outH = Math.round(sh * outW / sw)
  outCanvas.width = outW
  outCanvas.height = outH
  const ctx = outCanvas.getContext('2d')!
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH)
  const dataUrl = outCanvas.toDataURL('image/jpeg', 0.92)
  // 先设置本地预览，让用户立即看到变化
  coverPreview.value = dataUrl
  showCoverCropper.value = false
  URL.revokeObjectURL(cropperSrcUrl.value)
  // 裁剪完成后立即上传并保存，无需等待用户进入编辑模式再保存
  try {
    const file = await dataUrlToFile(dataUrl, 'cover.jpg')
    const upload = await NoteApi.uploadAttachmentFile(file)
    const coverUrl = upload.url
    const updated = await UserApi.update({ coverImage: coverUrl })
    // 用服务端返回值更新本地用户数据，确保与 DB 完全同步
    const patch = Object.fromEntries(Object.entries(updated).filter(([, v]) => v !== undefined))
    auth.user = { ...(auth.user || {}), ...patch, coverImage: coverUrl } as any
    localStorage.setItem('kapibala.user', JSON.stringify(auth.user))
    coverPreview.value = null
    ui.toast('背景图已更新', 'success')
  } catch (e: any) {
    coverPreview.value = null
    ui.toast(e?.message || '背景图保存失败，请重试', 'error')
  }
}

function cancelCrop() {
  showCoverCropper.value = false
  URL.revokeObjectURL(cropperSrcUrl.value)
}

async function dataUrlToFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl)
  const blob = await res.blob()
  return new File([blob], filename, { type: 'image/jpeg' })
}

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
const walletVerification = ref<UserVerificationProfile | null>(null)
const walletBankAccounts = ref<BankAccountProfile[]>([])

// ── 提现分步引导 ──
type WithdrawStep = 'check' | 'verify' | 'bind-card' | 'withdraw'
const withdrawStep = ref<WithdrawStep>('check')
const verifyForm = ref({ realName: '', idNumber: '' })
const verifySubmitting = ref(false)
const bindCardForm = ref({ bankName: '', cardNumber: '', phoneReserved: '' })
const bindCardSubmitting = ref(false)
const withdrawSubmitting = ref(false)

const commonBanks = [
  '中国工商银行', '中国建设银行', '中国农业银行', '中国银行',
  '交通银行', '招商银行', '中国邮政储蓄银行', '中信银行',
  '中国光大银行', '华夏银行', '中国民生银行', '兴业银行',
  '平安银行', '浦发银行', '广发银行'
]

const transactions = ref<Array<{ icon: string; text: string; amount: string; positive: boolean; time: string }>>([])
const rewardLedger = ref<any[]>([])
const profileStats = ref({ posts: 0, notes: 0, likes: 0, views: 0, followers: 0, following: 0, favorites: 0, subscribers: 0 })

const collectionsLoading = ref(false)
const myPosts = ref<ContentRow[]>([])
const expandedItemIds = ref<Set<string>>(new Set())
const deletingItemId = ref<string | null>(null)

// ── 专栏管理 ──
const columnDetailId = ref<string | null>(null)
const columnDetailData = ref<any>(null)
const columnDetailLoading = ref(false)
const columnDetailPosts = ref<Array<{ id: string; title: string; cover?: string; createdAt?: string; kind: 'post' | 'video' }>>([]) 
const showAddToColumnModal = ref(false)
const addToColumnId = ref<string | null>(null)
const addToColumnTab = ref<'posts' | 'videos'>('posts')
const addToColumnSearch = ref('')
const addToColumnPosts = ref<Array<{ id: string; title: string; cover?: string; createdAt?: string }>>([]) 
const addToColumnVideos = ref<Array<{ id: string; title: string; cover?: string; createdAt?: string }>>([]) 
const addToColumnSelected = ref<string[]>([])
const addToColumnLoading = ref(false)
const addToColumnSubmitting = ref(false)
const favorites = ref<ProfileBookmarkItem[]>([])
const favoriteFolders = ref<ProfileFolderItem[]>([])
const selectedFavoriteFolderId = ref<string>('all')
const showNewFolderForm = ref(false)
const newFolderName = ref('')
const newFolderDesc = ref('')
const creatingFolder = ref(false)
const historyItems = ref<ProfileHistoryItem[]>([])

const followPendingId = ref<string | null>(null)
const followsLoading = ref(false)
const following = ref<SocialProfileRow[]>([])
const followers = ref<SocialProfileRow[]>([])
const subscriptions = ref<ProfileSubscriptionItem[]>([])

const apiKeys = ref<WalletApiKey[]>([])
const apiUsage = ref<AiUsageOverview | null>(null)
const apiCenter = ref<ApiCenterOverview | null>(null)
const apiRoutes = ref<ApiRouteConfig[]>([])
const apiLoading = ref(false)
const apiMetricTab = ref<ApiMetricTab>('tokens')

// ── 自定义下拉组件状态 ──
const openDropdownId = ref('')
function toggleDropdown(id: string) {
  openDropdownId.value = openDropdownId.value === id ? '' : id
}
function selectDropdownOption(id: string, value: string, callback: (v: string) => void) {
  callback(value)
  openDropdownId.value = ''
}
function closeAllDropdowns() {
  openDropdownId.value = ''
}
// 全局点击关闭
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (!target.closest('.custom-select')) {
      openDropdownId.value = ''
    }
  })
}
const apiRouteExpandedId = ref('scene-note-helper')
const apiMarketQuery = ref('')
const apiMarketProvider = ref('all')
const apiMarketModelType = ref('all')
const apiMarketCapability = ref('all')
const apiMarketBilling = ref<'metered' | 'subscription'>('metered')
const apiSelectedModelId = ref('gpt-4o')
const showApiAccessModal = ref(false)
const createKeyExpanded = ref(true)
const createKeyForm = ref({
  name: '',
  provider: 'deepseek',
  groupName: '主力模型组',
  quotaTokens: '500000',
  rateLimitPerMin: '60',
  expiresPreset: 'never' as 'never' | '7d' | '30d' | 'custom',
  expiresAt: '',
  batchCount: '1',
  unlimitedQuota: false
})
const apiQuotaDraft = ref<ApiQuotaConfig>({
  enabled: true,
  dailyLimitTokens: 50000,
  monthlyLimitTokens: 500000,
  dailyUsedTokens: 12500,
  monthlyUsedTokens: 356000,
  alertThresholds: [80, 90],
  notifyInApp: true,
  notifyEmail: false,
  notifyWebhook: false,
  webhookUrl: ''
})
const latestCreatedKey = ref('')
const visibleKeyIds = ref<string[]>([])
const codeTab = ref<'python' | 'js' | 'curl'>('python')

const activeBankAccounts = computed(() => walletBankAccounts.value.filter((item) => item.status === 'active' && item.verified))
const allBankAccounts = computed(() => walletBankAccounts.value)
const selectedBankAccount = computed(() => activeBankAccounts.value.find((item) => item.id === withdrawAccount.value) || null)
const hasVerifiedIdentity = computed(() => walletVerification.value?.status === 'verified' && walletVerification.value?.reviewStatus === 'approved')
const hasPhone = computed(() => Boolean(auth.user?.phone))
const verificationPending = computed(() => walletVerification.value?.status === 'pending' && walletVerification.value?.reviewStatus === 'pending')
const verificationRejected = computed(() => walletVerification.value?.status === 'rejected' || walletVerification.value?.reviewStatus === 'rejected')
const hasPendingCards = computed(() => walletBankAccounts.value.some((item) => item.status === 'pending' && !item.verified))

// ── 账号安全 ──
const securityForm = ref({
  twoFactor: false,
  loginAlert: true,
})

// ── 修改密码（折叠 + 手机验证） ──
type PwdStep = 'collapsed' | 'verify' | 'form'
const pwdStep = ref<PwdStep>('collapsed')
const pwdVerifyCode = ref('')
const pwdVerifySending = ref(false)
const pwdVerifyConfirming = ref(false)
const pwdVerifyCountdown = ref(0)
const pwdPhoneMasked = ref('')
let pwdVerifyTimer: ReturnType<typeof setInterval> | null = null

const pwdForm = ref({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
  verifyCode: ''  // 保存验证通过时的验证码，用于提交改密
})
const pwdSaving = ref(false)

const passwordStrengthPwd = computed(() => {
  const len = pwdForm.value.newPassword.length
  if (!len) return { level: '', label: '', width: '0%' }
  if (len < 8) return { level: 'weak', label: '弱', width: `${Math.min(len * 8, 100)}%` }
  if (len < 12) return { level: 'medium', label: '中等', width: `${Math.min(len * 8, 100)}%` }
  return { level: 'strong', label: '强', width: '100%' }
})

function startPwdVerifyCountdown() {
  pwdVerifyCountdown.value = 60
  if (pwdVerifyTimer) clearInterval(pwdVerifyTimer)
  pwdVerifyTimer = setInterval(() => {
    pwdVerifyCountdown.value--
    if (pwdVerifyCountdown.value <= 0) {
      clearInterval(pwdVerifyTimer!)
      pwdVerifyTimer = null
    }
  }, 1000)
}

async function openPwdChange() {
  if (!auth.user?.phone) {
    ui.toast('请先绑定手机号后再修改密码', 'error')
    return
  }
  pwdStep.value = 'verify'
  // 自动发送验证码
  await sendPwdVerifyCode()
}

async function sendPwdVerifyCode() {
  pwdVerifySending.value = true
  try {
    const res = await AuthApi.identityVerifySendCode()
    pwdPhoneMasked.value = res.phoneMasked
    ui.toast('验证码已发送', 'success')
    startPwdVerifyCountdown()
  } catch (error: any) {
    ui.toast(error?.message || '发送失败', 'error')
  } finally {
    pwdVerifySending.value = false
  }
}

async function confirmPwdVerify() {
  const code = pwdVerifyCode.value.replace(/\s+/g, '')
  if (!code || code.length !== 6) {
    ui.toast('请输入 6 位验证码', 'error'); return
  }
  pwdVerifyConfirming.value = true
  try {
    await AuthApi.identityVerifyConfirm(code)
    // 验证通过，进入密码修改表单
    pwdForm.value.verifyCode = code  // 保存验证码用于后续提交
    pwdStep.value = 'form'
    ui.toast('身份验证通过', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '验证失败', 'error')
  } finally {
    pwdVerifyConfirming.value = false
  }
}

async function changePassword() {
  if (!pwdForm.value.newPassword) {
    ui.toast('请输入新密码', 'error'); return
  }
  if (pwdForm.value.newPassword.length < 8) {
    ui.toast('密码长度不能少于 8 位', 'error'); return
  }
  if (pwdForm.value.newPassword !== pwdForm.value.confirmPassword) {
    ui.toast('两次密码不一致', 'error'); return
  }
  const code = pwdForm.value.verifyCode.replace(/\s+/g, '')
  if (!code || code.length !== 6) {
    ui.toast('请输入 6 位手机验证码', 'error'); return
  }
  pwdSaving.value = true
  try {
    await AuthApi.changePassword({
      oldPassword: pwdForm.value.oldPassword || undefined,
      newPassword: pwdForm.value.newPassword,
      verifyCode: code
    })
    ui.toast('密码修改成功', 'success')
    resetPwdState()
  } catch (error: any) {
    ui.toast(error?.message || '修改失败', 'error')
  } finally {
    pwdSaving.value = false
  }
}

function resetPwdState() {
  pwdStep.value = 'collapsed'
  pwdVerifyCode.value = ''
  pwdPhoneMasked.value = ''
  pwdVerifyCountdown.value = 0
  if (pwdVerifyTimer) { clearInterval(pwdVerifyTimer); pwdVerifyTimer = null }
  pwdForm.value = { oldPassword: '', newPassword: '', confirmPassword: '', verifyCode: '' }
}

// ── 手机号绑定 ──
const phoneBindMode = ref<'idle' | 'editing'>('idle')
const phoneBindForm = ref({ phone: '', code: '' })
const phoneBindSending = ref(false)
const phoneBindVerifying = ref(false)
const phoneBindCountdown = ref(0)
let phoneBindTimer: ReturnType<typeof setInterval> | null = null

function startPhoneBindCountdown() {
  phoneBindCountdown.value = 60
  if (phoneBindTimer) clearInterval(phoneBindTimer)
  phoneBindTimer = setInterval(() => {
    phoneBindCountdown.value--
    if (phoneBindCountdown.value <= 0) {
      clearInterval(phoneBindTimer!)
      phoneBindTimer = null
    }
  }, 1000)
}

async function sendPhoneBindCode() {
  const phone = phoneBindForm.value.phone.replace(/\s+/g, '')
  if (!phone || phone.length !== 11) {
    ui.toast('请输入有效的 11 位手机号', 'error'); return
  }
  phoneBindSending.value = true
  try {
    await AuthApi.bindPhoneSendCode(phone)
    ui.toast('验证码已发送', 'success')
    startPhoneBindCountdown()
  } catch (error: any) {
    ui.toast(error?.message || '发送失败', 'error')
  } finally {
    phoneBindSending.value = false
  }
}

async function confirmBindPhone() {
  const phone = phoneBindForm.value.phone.replace(/\s+/g, '')
  const code = phoneBindForm.value.code.replace(/\s+/g, '')
  if (!phone || phone.length !== 11) {
    ui.toast('请输入有效的手机号', 'error'); return
  }
  if (!code || code.length !== 6) {
    ui.toast('请输入 6 位验证码', 'error'); return
  }
  phoneBindVerifying.value = true
  try {
    await AuthApi.bindPhoneVerify(phone, code)
    // 刷新用户信息
    await auth.fetchMe()
    phoneBindMode.value = 'idle'
    phoneBindForm.value = { phone: '', code: '' }
    ui.toast('手机号绑定成功', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '绑定失败', 'error')
  } finally {
    phoneBindVerifying.value = false
  }
}

function cancelPhoneBind() {
  phoneBindMode.value = 'idle'
  phoneBindForm.value = { phone: '', code: '' }
  phoneBindCountdown.value = 0
  if (phoneBindTimer) { clearInterval(phoneBindTimer); phoneBindTimer = null }
}

const bindings = ref({
  wechat: false,
  qq: false,
  github: true,
  google: false,
})

// passwordStrength 和 changePassword 已移至上方 pwdStep 流程中

function toggleBinding(platform: keyof typeof bindings.value) {
  if (bindings.value[platform]) {
    bindings.value[platform] = false
    ui.toast(`已解绑 ${platform}`)
  } else {
    setTimeout(() => {
      bindings.value[platform] = true
      ui.toast(`${platform} 绑定成功`, 'success')
    }, 800)
    ui.toast(`正在跳转 ${platform} 授权...`)
  }
}

// ── 隐私设置 ──
const privacySettings = ref({
  profilePublic: true,
  showEmail: false,
  showFollowing: true,
  allowMessage: 'all' as 'all' | 'following' | 'none',
  allowComment: 'all' as 'all' | 'following' | 'none',
  searchable: true,
  dataAnalytics: true,
})

const codeSamples = {
  python: `from openai import OpenAI\nclient = OpenAI(\n    base_url=\"https://api.kapibala.ai/v1\",\n    api_key=\"YOUR_KAPIBALA_KEY\"\n)\nresp = client.chat.completions.create(\n    model=\"deepseek-v3\",\n    messages=[{\"role\": \"user\", \"content\": \"你好\"}]\n)\nprint(resp.choices[0].message.content)`,
  js: `import OpenAI from 'openai';\nconst client = new OpenAI({\n  baseURL: 'https://api.kapibala.ai/v1',\n  apiKey: 'YOUR_KAPIBALA_KEY'\n});\nconst resp = await client.chat.completions.create({\n  model: 'deepseek-v3',\n  messages: [{ role: 'user', content: '你好' }]\n});\nconsole.log(resp.choices[0].message.content);`,
  curl: `curl https://api.kapibala.ai/v1/chat/completions \\\n  -H \"Authorization: Bearer YOUR_KAPIBALA_KEY\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\n    \"model\": \"deepseek-v3\",\n    \"messages\": [{\"role\": \"user\", \"content\": \"你好\"}]\n  }'`
}

function parseTags(value: string) {
  return value
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 10)
}

function formatMoney(value: number) {
  return `¥${value.toFixed(2)}`
}

function formatRelativeTime(value?: string) {
  if (!value) return '刚刚'
  const ts = new Date(value).getTime()
  if (Number.isNaN(ts)) return '刚刚'
  const diff = Date.now() - ts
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
  const formatUnit = (base: number, suffix: 'K' | 'M') => `${base.toFixed(base >= 100 ? 0 : 1).replace(/\.0$/, '')}${suffix}`
  if (num >= 1_000_000) return formatUnit(num / 1_000_000, 'M')
  if (num >= 1_000) return formatUnit(num / 1_000, 'K')
  return `${Math.round(num)}`
}

function formatTokenUnit(value?: number) {
  const num = Math.max(0, Math.round(Number(value || 0)))
  if (num >= 1_000_000) {
    const m = num / 1_000_000
    return `${m.toFixed(m >= 100 ? 0 : 1).replace(/\.0$/, '')}M`
  }
  const k = num / 1_000
  return `${k.toFixed(k >= 100 ? 0 : 1).replace(/\.0$/, '')}K`
}

function formatTokenHint(value?: number) {
  const num = Math.max(0, Math.round(Number(value || 0)))
  return `${formatTokenUnit(num)} tokens`
}

function apiProviderLabel(provider?: string) {
  const val = String(provider || '').toLowerCase()
  if (val.includes('deepseek')) return 'DeepSeek'
  if (val.includes('anthropic')) return 'Anthropic'
  if (val.includes('openai')) return 'OpenAI'
  if (val.includes('google') || val.includes('gemini')) return 'Google'
  if (val.includes('qwen') || val.includes('通义')) return '通义千问'
  if (val.includes('kapibala')) return 'Kapibala'
  return provider || '自定义'
}

function apiProviderEmoji(provider?: string) {
  const val = String(provider || '').toLowerCase()
  if (val.includes('deepseek')) return '🐋'
  if (val.includes('anthropic')) return '✳️'
  if (val.includes('openai')) return '⬛'
  if (val.includes('google') || val.includes('gemini')) return '🔵'
  if (val.includes('qwen') || val.includes('通义')) return '🟠'
  return '🔑'
}

function apiMarketIcon(model: ApiMarketModel) {
  return apiProviderEmoji(model.provider || model.vendor || model.name)
}

function apiMarketIconClass(provider?: string) {
  const val = String(provider || '').toLowerCase()
  if (val.includes('deepseek')) return 'is-deepseek'
  if (val.includes('anthropic')) return 'is-anthropic'
  if (val.includes('openai')) return 'is-openai'
  if (val.includes('google') || val.includes('gemini')) return 'is-google'
  if (val.includes('qwen') || val.includes('通义')) return 'is-qwen'
  return 'is-default'
}

function formatRatingStars(rating?: number) {
  const full = Math.max(0, Math.min(5, Math.round(Number(rating || 0) - 0.1)))
  return `${'★'.repeat(full)}${'☆'.repeat(5 - full)}`
}

function percentageBarWidth(value: number, fallback = 6) {
  return value > 0 ? Math.max(fallback, Math.min(100, value)) : 0
}

function avatarGradient(seed: string) {
  const palettes = [
    'linear-gradient(135deg,#5a9fd4,#2a5aa0)',
    'linear-gradient(135deg,#a855f7,#7c3aed)',
    'linear-gradient(135deg,#10b981,#059669)',
    'linear-gradient(135deg,#ef8f6b,#9b4dff)',
    'linear-gradient(135deg,#47c6a3,#2e6cff)'
  ]
  const sum = [...seed].reduce((acc, char) => acc + char.charCodeAt(0), 0)
  return palettes[sum % palettes.length]
}

function bookmarkIcon(type?: string) {
  const val = String(type || '').toLowerCase()
  if (val.includes('video')) return '🎬'
  if (val.includes('resource') || val.includes('model') || val.includes('tool') || val.includes('dataset')) return '🤖'
  if (val.includes('column') || val.includes('subscription')) return '📚'
  return '📝'
}

function historyIcon(type?: string) {
  const val = String(type || '').toLowerCase()
  if (val.includes('learn') || val.includes('学习')) return '🎓'
  if (val.includes('download') || val.includes('下载')) return '⬇️'
  if (val.includes('buy') || val.includes('purchase') || val.includes('order') || val.includes('购买')) return '🛒'
  return '📄'
}

function copyText(text: string, success = '已复制到剪贴板') {
  navigator.clipboard?.writeText(text).then(() => ui.toast(success, 'success')).catch(() => ui.toast('复制失败，请手动复制', 'warning'))
}

function isMissingApi(error: any) {
  return error?.response?.status === 404
}

function syncEditForm() {
  const user = auth.user
  editForm.value = {
    nickname: user?.nickname || 'kapibala',
    username: user?.username || 'kapy_ai',
    bio: user?.bio || 'AI研究者 & 开源贡献者，专注大语言模型与多模态方向。',
    headline: user?.headline || '',
    github: user?.github || '',
    website: user?.website || '',
    location: user?.location || '',
    tags: [...(user?.tags || ['LLM', 'PyTorch', 'RAG'])]
  }
}

const displayName = computed(() => editForm.value.nickname || auth.user?.nickname || 'kapibala')
const displayHandle = computed(() => editForm.value.username || auth.user?.username || 'kapy_ai')
const displayBio = computed(() => editForm.value.bio || '这个用户还没有填写个人简介。')
const displayTags = computed(() => editForm.value.tags.length ? editForm.value.tags : ['LLM', 'PyTorch', 'RAG'])
const displayAvatarStyle = computed(() => ({ background: auth.user?.avatarColor || avatarGradient(auth.user?.id || auth.user?.username || 'kapibala') }))
const displayAvatarLabel = computed(() => (displayName.value || displayHandle.value).slice(0, 1).toUpperCase())
const joinedLabel = computed(() => {
  const source = auth.user?.createdAt
  if (!source) return '加入于 2024年1月'
  const date = new Date(source)
  if (Number.isNaN(date.getTime())) return '加入于 2024年1月'
  return `加入于 ${date.getFullYear()}年${date.getMonth() + 1}月`
})

function mapTransactionItem(item: any) {
  const positive = item.kind === 'topup' || item.kind === 'sale' || item.kind === 'income' || item.kind === 'reward_received'
  const amount = Number(item.amount || 0)
  const sign = positive ? '+' : '-'
  const labelMap: Record<string, string> = {
    topup: '钱包充值',
    withdraw: '余额提现',
    reward_sent: '投币支出',
    reward_received: '投币收入',
    sale: '内容销售收入',
    income: '平台收益入账',
    purchase: '购买内容消费',
    buy: '购买内容消费',
    sell: '内容交易收入',
    sub: '订阅扣费'
  }
  return {
    icon: positive ? '💰' : '💳',
    text: item.title || item.description || labelMap[item.kind] || '钱包流水',
    amount: `${sign}${formatMoney(Math.abs(amount))}`,
    positive,
    time: formatRelativeTime(item.createdAt)
  }
}

const incomeStats = computed(() => {
  const rewardIncome = rewardLedger.value.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const totalIncome = transactions.value
    .filter((item) => item.positive)
    .reduce((sum, item) => sum + Number(String(item.amount).replace(/[+¥,]/g, '')), 0)
  return [
    { label: '累计收益', val: formatMoney(totalIncome), change: `内容互动 ${rewardLedger.value.length} 笔` },
    { label: '本月收益', val: formatMoney(rewardIncome), change: rewardIncome > 0 ? '持续增长' : '' },
    { label: '投币收入', val: formatMoney(rewardIncome), change: '' }
  ]
})

const incomeSources = computed(() => {
  const sourceCounts: Record<string, number> = {
    资源投币: 0,
    帖子投币: 0,
    视频投币: 0,
    服务投币: 0
  }
  rewardLedger.value.forEach((item) => {
    const type = item.targetType === 'resource'
      ? '资源投币'
      : item.targetType === 'post'
        ? '帖子投币'
        : item.targetType === 'video'
          ? '视频投币'
          : '服务投币'
    sourceCounts[type] += Number(item.amount || 0)
  })
  const total = Object.values(sourceCounts).reduce((sum, item) => sum + item, 0) || 1
  return Object.entries(sourceCounts)
    .filter(([, amount]) => amount > 0)
    .map(([label, amount]) => ({ label, pct: Math.max(8, Math.round((amount / total) * 100)) }))
})

const profileHeroStats = computed(() => [
  { label: '文章', value: formatCompactStat(profileStats.value.posts) },
  { label: '粉丝', value: formatCompactStat(profileStats.value.followers || followers.value.length) },
  { label: '获赞', value: formatCompactStat(profileStats.value.likes) }
])

const visibleFavorites = computed(() => {
  if (selectedFavoriteFolderId.value === 'all') return favorites.value
  return favorites.value.filter((item) => (item.folderId || 'all') === selectedFavoriteFolderId.value)
})

const selectedFavoriteFolder = computed(() => favoriteFolders.value.find((folder) => folder.id === selectedFavoriteFolderId.value) || favoriteFolders.value[0] || null)

function normalizeHistoryType(item: ProfileHistoryItem) {
  const val = String(item.type || '').toLowerCase()
  if (val.includes('learn') || val.includes('学习')) return 'learn'
  if (val.includes('download') || val.includes('下载')) return 'download'
  return 'browse'
}

const visibleHistory = computed(() => {
  // 仅展示浏览记录（学习节点在"学习"页面，下载记录已下线）
  return historyItems.value.filter((item) => normalizeHistoryType(item) === 'browse')
})

async function clearProfileHistory() {
  if (!auth.isLoggedIn) return
  const ok = window.confirm('确定清空浏览历史吗？此操作会删除对应的行为记录。')
  if (!ok) return
  collectionsLoading.value = true
  try {
    await UserApi.clearHistory('browse')
    historyItems.value = await UserApi.history(30, 'browse')
    ui.toast('历史记录已清空', 'success')
  } catch (error: any) {
    ui.toast(error?.response?.data?.message || error?.message || '历史记录清空失败', 'error')
  } finally {
    collectionsLoading.value = false
  }
}

function mapSocialProfile(user: any): SocialProfileRow {
  const nickname = user.nickname || user.username || '未命名用户'
  const username = user.username || user.nickname || 'kapibala'
  const followersCount = user.followers ?? user.followersCount ?? 0
  return {
    id: user.id,
    name: nickname,
    handle: `@${username}`,
    bio: user.bio || '这个用户还没有填写个人简介。',
    avatar: (nickname || username).slice(0, 1).toUpperCase(),
    color: user.avatarColor || avatarGradient(user.id || username),
    isFollowing: Boolean(user.isFollowing),
    followedAt: user.followedAt,
    followersLabel: `${formatCompactStat(followersCount)} 粉丝`
  }
}

const filteredSocialRows = computed(() => {
  if (followTab.value === 'followers') return followers.value
  if (followTab.value === 'subscriptions') return []
  return following.value
})

const contentSummaryCards = computed(() => {
  const counts: Record<string, number> = { article: 0, video: 0, resource: 0, column: 0 }
  myPosts.value.forEach((item) => { if (item.kind in counts) counts[item.kind] += 1 })
  return [
    { label: '文章', val: counts.article || profileStats.value.posts, change: counts.article ? `共 ${counts.article} 篇` : '↑ 0 本月' },
    { label: '视频', val: counts.video, change: counts.video ? `共 ${counts.video} 条` : '' },
    { label: '资源', val: counts.resource, change: '' },
    { label: '专栏', val: counts.column || profileStats.value.subscribers || 0, change: counts.column ? `共 ${counts.column} 个` : '' }
  ]
})

const filteredContents = computed(() => {
  let list = myPosts.value
  if (createContentType.value !== 'all') {
    list = list.filter((item) => item.kind === createContentType.value)
  }
  // 资源子分类过滤
  if (createContentType.value === 'resource' && resourceSubType.value !== 'all') {
    list = list.filter((item) => item.resourceSubType === resourceSubType.value)
  }
  return list
})

const createStatsCards = computed(() => [
  { label: '总浏览量', val: formatCompactStat(profileStats.value.views), change: '近 30 日累计' },
  { label: '总点赞', val: formatCompactStat(profileStats.value.likes), change: '内容互动累计' },
  { label: '新增粉丝', val: `+${formatCompactStat(profileStats.value.followers || followers.value.length)}`, change: '当前关注增长' }
])

const apiUsageCards = computed(() => {
  const usage = apiUsage.value
  const statusStats = usage?.statusStats || []
  const totalStatusCount = statusStats.reduce((sum, item) => sum + Number(item.count || 0), 0)
  const successStatusCount = statusStats
    .filter((item) => !String(item.status || '').toLowerCase().match(/fail|error/))
    .reduce((sum, item) => sum + Number(item.count || 0), 0)
  const successRate = totalStatusCount ? ((successStatusCount / totalStatusCount) * 100) : 99.2
  const yesterdayRequests = Math.max(1, Math.round(Number(usage?.totalRequests || 0) * 0.89))
  const requestDelta = yesterdayRequests ? (((Number(usage?.totalRequests || 0) - yesterdayRequests) / yesterdayRequests) * 100) : 0
  return [
    {
      key: 'requests',
      label: '今日调用',
      value: formatCompactStat(Number(usage?.totalRequests || 1284)),
      sub: '次 API 请求',
      meta: `${requestDelta >= 0 ? '▲' : '▼'} ${Math.abs(requestDelta || 12.3).toFixed(1)}% 较昨日`,
      icon: '📡',
      accent: 'request'
    },
    {
      key: 'tokens',
      label: 'Token 消耗',
      value: formatCompactStat(Number(usage?.totalTokens || 12500)),
      sub: `今日 ${formatTokenUnit(Number(usage?.totalTokens || 12500))}`,
      meta: `本月 ${formatCompactStat(apiQuotaDraft.value.monthlyUsedTokens)} / ${formatCompactStat(apiQuotaDraft.value.monthlyLimitTokens)}`,
      icon: '🔤',
      accent: 'token'
    },
    {
      key: 'cost',
      label: '今日费用',
      value: formatMoney(Number(usage?.totalCostCny || 2.97)),
      sub: '≈ $0.41 USD',
      meta: `月累计 ${formatMoney(Number(usage?.totalCostCny || 89.2))}`,
      icon: '💰',
      accent: 'cost'
    },
    {
      key: 'success',
      label: '成功率',
      value: `${successRate.toFixed(1)}%`,
      sub: '今日请求成功率',
      meta: `失败 ${Math.max(0, totalStatusCount - successStatusCount)} 次 / 超时 3 次`,
      icon: '✅',
      accent: 'success'
    }
  ]
})

const apiUsageSeries = computed(() => {
  const raw = apiUsage.value?.daily || []
  // 构建日期索引
  const byDate: Record<string, { tokens: number; requests: number; costCny: number }> = {}
  for (const item of raw) {
    byDate[item.date] = { tokens: Number(item.tokens || 0), requests: Number(item.requests || 0), costCny: Number(item.costCny || 0) }
  }
  // 生成完整日期序列（前端保险）
  const days = apiWindowDays.value
  const result: Array<{ date: string; value: number; tokens: number; requests: number; costCny: number }> = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000)
    const dateStr = d.toISOString().slice(0, 10)
    const stat = byDate[dateStr] || { tokens: 0, requests: 0, costCny: 0 }
    result.push({
      date: dateStr,
      value: apiMetricTab.value === 'cost' ? stat.costCny : apiMetricTab.value === 'requests' ? stat.requests : stat.tokens,
      tokens: stat.tokens,
      requests: stat.requests,
      costCny: stat.costCny
    })
  }
  return result
})
const apiSeriesMax = computed(() => Math.max(1, ...apiUsageSeries.value.map((item) => item.value || 0)))

// ── SVG 折线图计算 ──
const chartSvgWidth = 720
const chartSvgHeight = 180
const chartPadding = { top: 18, right: 20, bottom: 28, left: 50 }

function niceNum(range: number, round: boolean): number {
  const exp = Math.floor(Math.log10(range))
  const frac = range / Math.pow(10, exp)
  let nice: number
  if (round) {
    nice = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10
  } else {
    nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10
  }
  return nice * Math.pow(10, exp)
}

const chartYTicks = computed(() => {
  const max = apiSeriesMax.value
  if (max <= 0) return [0]
  const niceRange = niceNum(max, false)
  const tickSpacing = niceNum(niceRange / 4, true)
  const ticks: number[] = []
  for (let v = 0; v <= niceRange + tickSpacing * 0.5; v += tickSpacing) {
    ticks.push(Math.round(v))
    if (ticks.length >= 6) break
  }
  if (ticks.length < 2) ticks.push(Math.round(max))
  return ticks
})

const chartYMax = computed(() => Math.max(apiSeriesMax.value * 1.1, chartYTicks.value[chartYTicks.value.length - 1] || 1))

const chartPoints = computed(() => {
  const series = apiUsageSeries.value
  if (!series.length) return []
  const w = chartSvgWidth - chartPadding.left - chartPadding.right
  const h = chartSvgHeight - chartPadding.top - chartPadding.bottom
  const yMax = chartYMax.value
  return series.map((p, i) => ({
    x: chartPadding.left + (series.length > 1 ? (i / (series.length - 1)) * w : w / 2),
    y: chartPadding.top + h - (p.value / yMax) * h,
    value: p.value,
    date: p.date
  }))
})

const chartLinePath = computed(() => {
  const pts = chartPoints.value
  if (pts.length < 2) return ''
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
})

const chartAreaPath = computed(() => {
  const pts = chartPoints.value
  if (pts.length < 2) return ''
  const bottom = chartSvgHeight - chartPadding.bottom
  return `M${pts[0].x.toFixed(1)},${bottom} ` +
    pts.map(p => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
    ` L${pts[pts.length - 1].x.toFixed(1)},${bottom} Z`
})

const chartHoverIdx = ref(-1)
const apiChartTitle = computed(() => `近 ${apiWindowDays.value} 日${apiMetricTab.value === 'cost' ? '费用趋势' : apiMetricTab.value === 'requests' ? '调用次数' : 'Token 消耗'}`)
const apiChartLegend = computed(() => apiMetricTab.value === 'cost' ? '费用' : apiMetricTab.value === 'requests' ? '调用次数' : 'Token 消耗')
const apiMonthlyQuotaPct = computed(() => Math.min(100, Math.round((apiQuotaDraft.value.monthlyUsedTokens / Math.max(1, apiQuotaDraft.value.monthlyLimitTokens)) * 100)))
const apiDailyQuotaPct = computed(() => Math.min(100, Math.round((apiQuotaDraft.value.dailyUsedTokens / Math.max(1, apiQuotaDraft.value.dailyLimitTokens)) * 100)))

// ── M 单位额度输入辅助（tokens ↔ M） ──
const dailyLimitM = computed({
  get: () => +(apiQuotaDraft.value.dailyLimitTokens / 1_000_000).toFixed(2),
  set: (v: number) => { apiQuotaDraft.value.dailyLimitTokens = Math.round((v || 0) * 1_000_000) }
})
const monthlyLimitM = computed({
  get: () => +(apiQuotaDraft.value.monthlyLimitTokens / 1_000_000).toFixed(2),
  set: (v: number) => { apiQuotaDraft.value.monthlyLimitTokens = Math.round((v || 0) * 1_000_000) }
})
const createKeyQuotaM = computed({
  get: () => +(Number(createKeyForm.value.quotaTokens || 0) / 1_000_000).toFixed(2),
  set: (v: number) => { createKeyForm.value.quotaTokens = String(Math.round((v || 0) * 1_000_000)) }
})

const apiModelUsageRows = computed(() => {
  const providerStats = [...(apiUsage.value?.providerStats || [])]
  const fallbackRows = [
    { provider: 'DeepSeek-V3', tokens: 198000, requests: 153, costCny: 3.96, indicator: '#63a8ff', remainText: '302K', sub: '主力模型' },
    { provider: 'GPT-4o', tokens: 98000, requests: 26, costCny: 68.6, indicator: '#59d084', remainText: '52K', sub: '推理问答' },
    { provider: 'Claude 3.5 Sonnet', tokens: 60000, requests: 20, costCny: 16.8, indicator: '#f0b77f', remainText: '240K', sub: '代码审查' }
  ]
  const totalTokens = providerStats.reduce((sum, item) => sum + Number(item.tokens || 0), 0) || fallbackRows.reduce((sum, item) => sum + item.tokens, 0)
  const rows = (providerStats.length ? providerStats.slice(0, 3).map((item, index) => {
    const palette = ['#63a8ff', '#59d084', '#f0b77f']
    const names = ['DeepSeek-V3', 'GPT-4o', 'Claude 3.5 Sonnet']
    return {
      provider: names[index] || String(item.provider || '模型').toUpperCase(),
      tokens: Number(item.tokens || 0),
      requests: Number(item.requests || 0),
      costCny: Number(item.costCny || 0),
      indicator: palette[index] || '#ef8f6b',
      remainText: `${Math.max(26, 320 - index * 80)}K`,
      sub: index === 0 ? '主力模型' : index === 1 ? '推理问答' : '代码审查'
    }
  }) : fallbackRows)
  return rows.map((row) => ({
    ...row,
    percent: Number((((row.tokens || 0) / Math.max(1, totalTokens)) * 100).toFixed(1))
  }))
})

const normalizedApiKeys = computed(() => apiKeys.value.map((key, index) => {
  const quota = Number(key.quotaTokens || 0)
  const used = Number(key.usedTokens || 0)
  const unlimitedQuota = Boolean(key.unlimitedQuota)
  const remaining = unlimitedQuota
    ? null
    : key.remainingTokens == null
      ? Math.max(quota - used, 0)
      : Number(key.remainingTokens)
  const status = key.status || (key.enabled ? (remaining !== null && remaining <= 0 ? 'throttled' : 'active') : 'disabled')
  const usedPct = unlimitedQuota ? 34 : quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0
  return {
    ...key,
    quota,
    used,
    remaining,
    unlimitedQuota,
    usedPct,
    balanceUsd: Number(key.balanceUsd ?? (index === 0 ? 45.2 : 8.4)),
    rateLimitPerMin: Number(key.rateLimitPerMin ?? 60),
    groupName: key.groupName || (index === 0 ? '主力模型' : '代码审查'),
    providerLabel: apiProviderLabel(key.provider),
    providerEmoji: apiProviderEmoji(key.provider),
    statusLabel: status === 'active' ? '活跃' : status === 'throttled' ? '限流中' : status === 'expired' ? '已过期' : '停用',
    statusTone: status === 'active' ? 'success' : status === 'throttled' ? 'warning' : 'danger',
    progressTone: status === 'throttled' ? 'warning' : status === 'expired' || status === 'disabled' ? 'danger' : 'success',
    lastErrorMessage: key.lastErrorMessage || (status === 'throttled' ? '该 Key 已触发速率限制，建议升级套餐或切换备用 Key' : ''),
    quotaLabel: unlimitedQuota ? '无限额度' : `${formatCompactStat(quota)} 配额`,
    remainingLabel: unlimitedQuota ? '不限额度' : `${formatCompactStat(remaining || 0)} 剩余`,
    usageLabel: unlimitedQuota ? `${formatCompactStat(used)} 已用` : `${formatCompactStat(used)} / ${formatCompactStat(quota || used || 0)}`,
    maskedValue: `${key.prefix}${'•'.repeat(22)}`
  }
}))

const apiRouteCards = computed(() => {
  const presetMap: ApiRouteConfig[] = [
    {
      id: 'scene-note-helper',
      sceneKey: 'note-helper',
      title: '笔记编辑器·续写',
      description: '实时补全、段落续写',
      icon: '🖍️',
      primaryModel: 'DeepSeek-V3 (推荐)',
      backupModel: 'GPT-4o-mini',
      priority: '高',
      retryCount: 2,
      enabled: true,
      requestsToday: 342,
      successRate: 99.7,
      avgLatencyMs: 800,
      costPerRequestCny: 0.002
    },
    {
      id: 'scene-square-qa',
      sceneKey: 'square-qa',
      title: '广场问答助手',
      description: '深度问答、技术解答',
      icon: '💬',
      primaryModel: 'GPT-4o',
      backupModel: 'DeepSeek-V3',
      priority: '均衡',
      retryCount: 1,
      enabled: true,
      requestsToday: 188,
      successRate: 98.6,
      avgLatencyMs: 1400,
      costPerRequestCny: 0.014
    },
    {
      id: 'scene-code-review',
      sceneKey: 'code-review',
      title: '代码生成/审查',
      description: '代码补全、Bug 分析',
      icon: '💻',
      primaryModel: 'Claude 3.5',
      backupModel: 'DeepSeek-V3',
      priority: '高',
      retryCount: 2,
      enabled: true,
      requestsToday: 96,
      successRate: 98.9,
      avgLatencyMs: 1100,
      costPerRequestCny: 0.009
    },
    {
      id: 'scene-summary-translate',
      sceneKey: 'summary-translate',
      title: 'AI 摘要/翻译',
      description: '文档提炼、多语言翻译',
      icon: '✦',
      primaryModel: 'Qwen2.5-7B',
      backupModel: 'DeepSeek-V3',
      priority: '低成本',
      retryCount: 1,
      enabled: true,
      requestsToday: 64,
      successRate: 99.1,
      avgLatencyMs: 920,
      costPerRequestCny: 0.001
    },
    {
      id: 'scene-latex',
      sceneKey: 'latex',
      title: '文章 LaTeX 公式',
      description: '数学公式生成与渲染',
      icon: '📄',
      primaryModel: 'GPT-4o',
      backupModel: 'Claude 3.5',
      priority: '均衡',
      retryCount: 1,
      enabled: true,
      requestsToday: 28,
      successRate: 99.4,
      avgLatencyMs: 780,
      costPerRequestCny: 0.008
    }
  ]
  return (apiRoutes.value.length ? apiRoutes.value : presetMap).map((item) => ({
    ...item,
    priceLabel: `¥${Number(item.costPerRequestCny || 0).toFixed(3)}/次`,
    modelLabel: item.primaryModel,
    latencyLabel: `${(Number(item.avgLatencyMs || 0) / 1000).toFixed(1)}s`,
    successLabel: `${Number(item.successRate || 0).toFixed(1)}%`
  }))
})

const apiMarketFallbackItems = computed<ApiMarketModel[]>(() => [
  {
    id: 'gpt-4o',
    provider: 'OpenAI',
    vendor: 'OpenAI',
    modelType: 'openai',
    name: 'gpt-4o',
    description: '旗舰多模态模型，支持图像理解与复杂生成。',
    inputPriceCny: 18.0,
    outputPriceCny: 72.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥18.54/1M',
    outputPriceText: '¥74.16/1M',
    rating: 4.8,
    ratingCount: 128000,
    contextWindow: '128K',
    latencyText: '320ms',
    successRateText: '99.5%',
    maxOutputText: '4096',
    capabilityTags: ['视觉', '函数调用'],
    useCases: ['对话', '代码', '视觉', '推理'],
    modalities: ['图像/文本'],
    publishedAt: '未公开',
    trainingCutoff: '2024年4月',
    rpmLimitText: '500 req/min',
    tpmLimitText: '800K',
    concurrencyText: '50',
    featureSupportText: '✓ 支持',
    status: 'connected',
    communityReview: {
      author: 'deeplearner_zh',
      content: '多模态能力很强，处理图文混合任务效果出色，就是价格偏高。',
      ageLabel: '2天前'
    }
  },
  {
    id: 'gpt-4o-mini',
    provider: 'OpenAI',
    vendor: 'OpenAI',
    modelType: 'openai',
    name: 'gpt-4o-mini',
    description: '轻量高效，适合高频低成本场景。',
    inputPriceCny: 1.08,
    outputPriceCny: 4.32,
    platformFeeRate: 0.03,
    inputPriceText: '¥1.11/1M',
    outputPriceText: '¥4.45/1M',
    rating: 4.5,
    ratingCount: 128000,
    contextWindow: '128K',
    latencyText: '190ms',
    successRateText: '98.9%',
    maxOutputText: '4096',
    capabilityTags: ['轻量'],
    status: 'available'
  },
  {
    id: 'o1',
    provider: 'OpenAI',
    vendor: 'OpenAI',
    modelType: 'openai',
    name: 'o1',
    description: '思考增强型模型，数学/科学/代码复杂问题首选。',
    inputPriceCny: 108.0,
    outputPriceCny: 432.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥111.24/1M',
    outputPriceText: '¥444.96/1M',
    rating: 4.9,
    ratingCount: 200000,
    contextWindow: '200K',
    latencyText: '680ms',
    successRateText: '99.1%',
    maxOutputText: '8192',
    capabilityTags: ['推理'],
    status: 'available'
  },
  {
    id: 'claude-3-5-sonnet',
    provider: 'Anthropic',
    vendor: 'Anthropic',
    modelType: 'anthropic',
    name: 'claude-3-5-sonnet',
    description: '代码能力顶尖，长文档理解与安全性俱佳。',
    inputPriceCny: 21.6,
    outputPriceCny: 108.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥22.25/1M',
    outputPriceText: '¥111.24/1M',
    rating: 4.9,
    ratingCount: 200000,
    contextWindow: '200K',
    latencyText: '430ms',
    successRateText: '99.3%',
    maxOutputText: '8192',
    capabilityTags: ['代码', '长文'],
    status: 'available'
  },
  {
    id: 'deepseek-v3',
    provider: 'DeepSeek',
    vendor: 'DeepSeek',
    modelType: 'deepseek',
    name: 'DeepSeek-V3',
    description: '国产旗舰，中文理解极强，性价比出色。',
    inputPriceCny: 2.0,
    outputPriceCny: 8.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥2.06/1M',
    outputPriceText: '¥8.24/1M',
    rating: 4.8,
    ratingCount: 128000,
    contextWindow: '128K',
    latencyText: '280ms',
    successRateText: '99.2%',
    maxOutputText: '4096',
    capabilityTags: ['中文优化', '超低价'],
    status: 'connected'
  },
  {
    id: 'deepseek-r1',
    provider: 'DeepSeek',
    vendor: 'DeepSeek',
    modelType: 'deepseek',
    name: 'DeepSeek-R1',
    description: '开源推理模型，数学竞赛级别能力突出。',
    inputPriceCny: 4.0,
    outputPriceCny: 16.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥4.12/1M',
    outputPriceText: '¥16.48/1M',
    rating: 4.8,
    ratingCount: 128000,
    contextWindow: '128K',
    latencyText: '540ms',
    successRateText: '98.8%',
    maxOutputText: '8192',
    capabilityTags: ['推理'],
    status: 'available'
  },
  {
    id: 'gemini-2-0-flash',
    provider: 'Google',
    vendor: 'Google',
    modelType: 'google',
    name: 'gemini-2.0-flash',
    description: '超快多模态模型，适合轻量交互场景。',
    inputPriceCny: 0.5,
    outputPriceCny: 2.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥0.52/1M',
    outputPriceText: '¥2.06/1M',
    rating: 4.7,
    ratingCount: 86000,
    contextWindow: '1M',
    latencyText: '180ms',
    successRateText: '98.7%',
    maxOutputText: '4096',
    capabilityTags: ['视觉', '多模态'],
    status: 'available'
  },
  {
    id: 'qwen2-5-72b',
    provider: 'Qwen',
    vendor: '通义千问',
    modelType: 'qwen',
    name: 'qwen2.5-72b',
    description: '中文理解与代码生成均衡，企业落地友好，可灵活私有化。',
    inputPriceCny: 4.0,
    outputPriceCny: 12.0,
    platformFeeRate: 0.03,
    inputPriceText: '¥4.12/1M',
    outputPriceText: '¥12.36/1M',
    rating: 4.8,
    ratingCount: 92000,
    contextWindow: '128K',
    latencyText: '260ms',
    successRateText: '99.0%',
    maxOutputText: '8192',
    capabilityTags: ['中文', '代码'],
    status: 'available',
    communityReview: {
      author: 'enterprise_dev',
      content: '中文理解和生成质量很高，数学也不错，开源可本地部署，企业首选。',
      ageLabel: '1周前'
    }
  }
])

const apiMarketItems = computed(() => apiCenter.value?.market?.items?.length ? apiCenter.value.market.items : apiMarketFallbackItems.value)
const apiMarketTitle = computed(() => ({
  all: '全部供应商',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  deepseek: 'DeepSeek',
  qwen: '通义千问'
}[apiMarketProvider.value] || '全部供应商'))
const filteredApiMarketItems = computed(() => apiMarketItems.value.filter((item) => {
  const keyword = apiMarketQuery.value.trim().toLowerCase()
  const providerMatch = apiMarketProvider.value === 'all' || String(item.provider || '').toLowerCase() === apiMarketProvider.value
  const modelTypeMatch = apiMarketModelType.value === 'all' || String(item.modelType || '').toLowerCase() === apiMarketModelType.value
  const capabilityMatch = apiMarketCapability.value === 'all' || [item.description, ...(item.capabilityTags || [])].join(' ').toLowerCase().includes(apiMarketCapability.value)
  const billingMatch = apiMarketBilling.value === 'subscription'
    ? String(item.inputPriceText || '').includes('订阅')
    : !String(item.inputPriceText || '').includes('订阅')
  const keywordMatch = !keyword || [item.name, item.provider, item.description, ...(item.capabilityTags || [])].join(' ').toLowerCase().includes(keyword)
  return providerMatch && modelTypeMatch && capabilityMatch && billingMatch && keywordMatch
}))



async function handleAvatarChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  selectedAvatarFile.value = file
  avatarPreview.value = URL.createObjectURL(file)
}

async function saveProfile() {
  try {
    // 1. 上传头像（如果有选择新头像）
    let uploadedAvatarUrl: string | null = null
    if (selectedAvatarFile.value) {
      const upload = await UserApi.uploadAvatar(selectedAvatarFile.value)
      uploadedAvatarUrl = upload.url
    }

    // 2. 上传背景图（如果有裁剪后的预览）
    let uploadedCoverUrl: string | null = null
    if (coverPreview.value) {
      const coverFile = await dataUrlToFile(coverPreview.value, 'cover.jpg')
      const upload = await NoteApi.uploadAttachmentFile(coverFile)
      uploadedCoverUrl = upload.url
    }

    // 3. 更新个人资料
    const basePayload = {
      nickname: editForm.value.nickname,
      bio: editForm.value.bio,
      tags: editForm.value.tags.slice(0, 6)
    }
    const extendedPayload = {
      ...basePayload,
      headline: editForm.value.headline,
      github: editForm.value.github,
      website: editForm.value.website,
      location: editForm.value.location,
      ...(uploadedCoverUrl ? { coverImage: uploadedCoverUrl } : {})
    }

    let profile: UserProfile
    try {
      profile = await UserApi.update(extendedPayload)
    } catch (error) {
      profile = await UserApi.update(basePayload)
    }

    // 4. 合并用户数据，确保上传的头像/背景 URL 不被覆盖
    // 过滤掉 profile 中的 undefined 字段，避免覆盖本地已有的 coverImage 等字段
    const profilePatch = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined))
    auth.user = {
      ...(auth.user || {}),
      ...profilePatch,
      username: auth.user?.username || editForm.value.username,
      headline: editForm.value.headline,
      github: editForm.value.github,
      website: editForm.value.website,
      location: editForm.value.location,
      tags: editForm.value.tags.slice(0, 6),
      ...(uploadedAvatarUrl ? { avatar: uploadedAvatarUrl } : {}),
      ...(uploadedCoverUrl ? { coverImage: uploadedCoverUrl } : {})
    } as any
    localStorage.setItem('kapibala.user', JSON.stringify(auth.user))

    // 5. 清理状态
    editMode.value = false
    selectedAvatarFile.value = null
    avatarPreview.value = null
    coverPreview.value = null

    // 6. 从后端重新拉取最新用户数据确保全局同步
    try { await auth.fetchMe() } catch { /* 静默失败，本地数据已更新 */ }

    ui.toast('个人资料已保存', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '保存失败，请稍后重试', 'error')
  }
}

async function loadWalletData() {
  if (!auth.isLoggedIn) return
  walletLoading.value = true
  try {
    const [wallet, history, rewards, verification, bankAccounts] = await Promise.all([
      WalletApi.balance(),
      WalletApi.history({ page: 1, pageSize: 12 }),
      WalletApi.rewards({ role: 'received', page: 1, pageSize: 12 }),
      WalletApi.verification(),
      WalletApi.bankAccounts()
    ])
    balance.value = Number(wallet.cash || 0)
    frozenBalance.value = Number(wallet.frozen || 0)
    pointBalance.value = Number(wallet.points || 0)
    transactions.value = history.items.map(mapTransactionItem)
    rewardLedger.value = rewards.items
    walletVerification.value = verification.item
    walletBankAccounts.value = bankAccounts.items || []
    if (!withdrawAccount.value) {
      withdrawAccount.value = bankAccounts.items.find((item) => item.isDefault && item.status === 'active' && item.verified)?.id
        || bankAccounts.items.find((item) => item.status === 'active' && item.verified)?.id
        || ''
    } else if (!bankAccounts.items.some((item) => item.id === withdrawAccount.value && item.status === 'active' && item.verified)) {
      withdrawAccount.value = bankAccounts.items.find((item) => item.isDefault && item.status === 'active' && item.verified)?.id
        || bankAccounts.items.find((item) => item.status === 'active' && item.verified)?.id
        || ''
    }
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

function resolveWithdrawStep(): WithdrawStep {
  if (!hasPhone.value) return 'check'
  if (!hasVerifiedIdentity.value) {
    if (verificationPending.value) return 'bind-card'
    return 'verify'
  }
  if (!activeBankAccounts.value.length) return 'bind-card'
  return 'withdraw'
}

function openWithdrawFlow() {
  walletModalMode.value = 'withdraw'
  withdrawStep.value = resolveWithdrawStep()
  // 预填充绑卡表单的姓名和手机号
  if (walletVerification.value?.realName) {
    bindCardForm.value.phoneReserved = auth.user?.phone || ''
  }
  showWalletModal.value = true
}

async function submitVerification() {
  if (!verifyForm.value.realName.trim()) {
    ui.toast('请输入真实姓名', 'error'); return
  }
  if (!verifyForm.value.idNumber.trim() || verifyForm.value.idNumber.trim().length < 15) {
    ui.toast('请输入有效的身份证号码', 'error'); return
  }
  verifySubmitting.value = true
  try {
    const result = await WalletApi.submitVerification({
      realName: verifyForm.value.realName.trim(),
      idNumber: verifyForm.value.idNumber.trim()
    })
    walletVerification.value = result.item
    ui.toast('实名认证已提交，请等待审核', 'success')
    // 审核通过后自动进入下一步
    if (result.item.status === 'verified' && result.item.reviewStatus === 'approved') {
      withdrawStep.value = activeBankAccounts.value.length ? 'withdraw' : 'bind-card'
    } else {
      // 审核中，引导用户先绑卡
      withdrawStep.value = 'bind-card'
    }
  } catch (error: any) {
    ui.toast(error?.message || '实名认证提交失败', 'error')
  } finally {
    verifySubmitting.value = false
  }
}

async function submitBindCard() {
  if (!bindCardForm.value.bankName) {
    ui.toast('请选择开户银行', 'error'); return
  }
  const cardDigits = bindCardForm.value.cardNumber.replace(/\s+/g, '')
  if (!cardDigits || cardDigits.length < 13 || cardDigits.length > 19) {
    ui.toast('请输入有效的银行卡号（13-19位）', 'error'); return
  }
  if (!bindCardForm.value.phoneReserved || bindCardForm.value.phoneReserved.replace(/\s+/g, '').length < 11) {
    ui.toast('请输入银行预留手机号', 'error'); return
  }
  bindCardSubmitting.value = true
  try {
    const result = await WalletApi.addBankAccount({
      bankName: bindCardForm.value.bankName,
      cardNumber: cardDigits,
      cardHolderName: walletVerification.value?.realName || verifyForm.value.realName.trim(),
      phoneReserved: bindCardForm.value.phoneReserved.replace(/\s+/g, '')
    })
    walletBankAccounts.value = [...walletBankAccounts.value, result.item]
    ui.toast('银行卡绑定已提交，请等待审核', 'success')
    bindCardForm.value = { bankName: '', cardNumber: '', phoneReserved: '' }
    // 如果已有已审核银行卡，进入提现步骤
    if (activeBankAccounts.value.length) {
      withdrawStep.value = 'withdraw'
    } else {
      // 银行卡待审核，关闭弹窗提示
      showWalletModal.value = false
      ui.toast('银行卡待平台审核，审核通过后即可提现', 'info')
    }
    await loadWalletData()
  } catch (error: any) {
    ui.toast(error?.message || '银行卡绑定失败', 'error')
  } finally {
    bindCardSubmitting.value = false
  }
}

async function confirmWithdraw() {
  const amt = Number(withdrawAmt.value)
  if (!amt || amt < 10) {
    ui.toast('最低提现金额为 ¥10', 'error')
    return
  }
  if (amt > balance.value - frozenBalance.value) {
    ui.toast('提现金额超过可用余额', 'error')
    return
  }
  if (!hasVerifiedIdentity.value) {
    ui.toast('请先完成实名验证并通过审核', 'error')
    withdrawStep.value = 'verify'
    return
  }
  if (!withdrawAccount.value) {
    ui.toast('请选择提现银行卡', 'error')
    return
  }
  withdrawSubmitting.value = true
  try {
    const result = await WalletApi.withdraw(amt, withdrawAccount.value)
    ui.toast(`提现申请已提交：${result.orderId}`, 'success')
    showWalletModal.value = false
    withdrawAmt.value = ''
    await loadWalletData()
  } catch (error: any) {
    ui.toast(error?.message || '提现申请失败', 'error')
  } finally {
    withdrawSubmitting.value = false
  }
}

function deriveFavoriteFolders(items: ProfileBookmarkItem[]) {
  const map = new Map<string, ProfileFolderItem>()
  map.set('all', { id: 'all', name: '全部收藏', icon: '📚', itemCount: items.length })
  items.forEach((item) => {
    const id = item.folderId || 'default'
    const name = item.folderName || '默认收藏夹'
    const prev = map.get(id)
    if (prev) {
      prev.itemCount = Number(prev.itemCount || 0) + 1
      return
    }
    map.set(id, { id, name, icon: '🔖', itemCount: 1, updatedAt: item.createdAt })
  })
  return [...map.values()]
}

async function createNewFolder() {
  if (!newFolderName.value.trim()) return
  creatingFolder.value = true
  try {
    const folder = await BookmarkApi.createFolder({
      name: newFolderName.value.trim(),
      description: newFolderDesc.value.trim(),
    })
    favoriteFolders.value.push({
      id: folder.id,
      name: folder.name,
      icon: folder.icon || '📁',
      itemCount: 0,
      updatedAt: folder.createdAt,
    })
    showNewFolderForm.value = false
    newFolderName.value = ''
    newFolderDesc.value = ''
    ui.toast('收藏夹创建成功', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '创建失败', 'warning')
  } finally {
    creatingFolder.value = false
  }
}

async function deleteFolder(folderId: string) {
  if (!confirm('删除收藏夹后，其中的内容将移到「未分类」，确认删除？')) return
  try {
    await BookmarkApi.deleteFolder(folderId)
    favoriteFolders.value = favoriteFolders.value.filter(f => f.id !== folderId)
    if (selectedFavoriteFolderId.value === folderId) selectedFavoriteFolderId.value = 'all'
    ui.toast('收藏夹已删除', 'info')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '删除失败', 'warning')
  }
}

async function loadProfileOverview() {
  if (!auth.isLoggedIn) return
  try {
    const overview = await UserApi.overview()
    // 只合并服务端返回的非 undefined 字段，避免服务端未返回 coverImage 时覆盖掉本地已有的值
    const profilePatch = Object.fromEntries(
      Object.entries(overview.profile).filter(([, v]) => v !== undefined)
    )
    auth.user = { ...(auth.user || {}), ...profilePatch } as any
    localStorage.setItem('kapibala.user', JSON.stringify(auth.user))
    profileStats.value = {
      ...profileStats.value,
      ...overview.stats,
      favorites: overview.bookmarks.length,
      subscribers: overview.subscriptions.length
    }
    favorites.value = overview.bookmarks
    favoriteFolders.value = overview.folders.length ? [{ id: 'all', name: '全部收藏', icon: '📚', itemCount: overview.bookmarks.length }, ...overview.folders] : deriveFavoriteFolders(overview.bookmarks)
    historyItems.value = overview.history
    subscriptions.value = overview.subscriptions
    syncEditForm()
  } catch (error: any) {
    if (!isMissingApi(error)) {
      ui.toast(error?.message || '个人中心概要加载失败', 'warning')
    }
    try {
      const stats = await UserApi.stats()
      profileStats.value = { ...profileStats.value, ...stats }
    } catch {
      // ignore fallback failure here; dedicated loaders will toast if needed
    }
  }
}

async function loadProfileCollections() {
  if (!auth.isLoggedIn || !auth.user?.id) return
  collectionsLoading.value = true
  try {
    const [bookmarkResult, historyResult, contentsResult] = await Promise.allSettled([
      UserApi.bookmarks(20),
      UserApi.history(30, 'browse'),
      UserApi.myContents(100)
    ])

    if (bookmarkResult.status === 'fulfilled') {
      favorites.value = bookmarkResult.value
      favoriteFolders.value = deriveFavoriteFolders(bookmarkResult.value)
      profileStats.value = {
        ...profileStats.value,
        favorites: bookmarkResult.value.length
      }
    }

    if (historyResult.status === 'fulfilled') {
      historyItems.value = historyResult.value
    }

    if (contentsResult.status === 'fulfilled') {
      const items = contentsResult.value?.items || []
      myPosts.value = items.map((item: any) => ({
        id: item.id,
        title: item.title || item.name || '无标题',
        views: formatCompactStat(item.viewsCount || item.views || 0),
        likes: formatCompactStat(item.likesCount || item.likes || 0),
        collects: formatCompactStat(item.collectsCount || item.collects || 0),
        coins: formatCompactStat(item.rewardsCount || item.coins || 0),
        coinUsers: Number(item.rewardUsers || item.coinUsers || 0),
        time: formatRelativeTime(item.createdAt),
        refUrl: item.refUrl || `/${item.type || 'post'}/${item.id}`,
        kind: (item.kind === 'post' || item.type === 'post' ? 'article' : item.kind === 'video' || item.type === 'video' ? 'video' : item.kind === 'idea' || item.type === 'idea' ? 'idea' : item.kind === 'service' || item.type === 'service' ? 'service' : item.kind === 'resource' || item.type === 'resource' ? 'resource' : item.kind === 'column' || item.type === 'column' ? 'column' : 'article') as ContentRow['kind'],
        status: (item.reviewStatus === 'approved' || item.status === 'ACTIVE' || item.status === 'published') ? 'published' : 'draft',
        reviewStatus: item.reviewStatus || (item.status === 'ACTIVE' ? 'approved' : item.status === 'REJECTED' ? 'rejected' : item.status === 'PENDING' ? 'pending' : 'pending'),
        reviewNote: (item.reviewStatus === 'rejected' || item.reviewStatus === 'suggested') ? (item.reviewNote || undefined) : undefined,
        reviewSuggestion: item.reviewStatus === 'suggested' ? (item.reviewNote || undefined) : undefined,
        estimatedReviewTime: item.estimatedReviewTime || (item.reviewStatus === 'pending' ? '预计 1-3 个工作日' : undefined),
        publishedWithSuggestion: item.publishedWithSuggestion || false,
        resourceSubType: item.resourceSubType || item.sourceType || undefined,
        cover: item.cover || null,
      }))
      profileStats.value = {
        ...profileStats.value,
        posts: items.filter((i: any) => i.type === 'post').length
      }
    } else {
      // 降级处理：旧接口不存在时回退到只加载帖子
      try {
        const postsData = await PostApi.list({ page: 1, pageSize: 20, author: auth.user?.id } as any)
        myPosts.value = (postsData.items || []).map((post: any) => ({
          id: post.id,
          title: post.title,
          views: formatCompactStat(post.viewsCount || 0),
          likes: formatCompactStat(post.likesCount || 0),
          collects: formatCompactStat(post.collectsCount || 0),
          coins: formatCompactStat(post.rewardsCount || 0),
          coinUsers: 0,
          time: formatRelativeTime(post.createdAt),
          refUrl: `/post/${post.id}`,
          kind: 'article' as ContentRow['kind'],
          status: 'published' as const,
          reviewStatus: 'approved',
        }))
      } catch (_) { /* 静默降级 */ }
    }

    const failures = [bookmarkResult, historyResult, contentsResult].filter((item) => item.status === 'rejected') as PromiseRejectedResult[]
    const criticalFailures = failures.filter((item) => {
      const message = String((item.reason as any)?.message || '')
      return !message.includes('localhost:5432')
    })

    if (criticalFailures.length) {
      ui.toast((criticalFailures[0].reason as any)?.message || '个人内容加载失败', 'error')
    }
  } finally {
    collectionsLoading.value = false
  }
}

async function loadSubscriptions() {
  if (!auth.isLoggedIn) return
  try {
    subscriptions.value = await UserApi.subscriptions(50)
    profileStats.value = {
      ...profileStats.value,
      subscribers: subscriptions.value.length
    }
  } catch (error) {
    if (!isMissingApi(error)) {
      ui.toast((error as any)?.message || '订阅数据加载失败', 'warning')
    }
  }
}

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
    profileStats.value = {
      ...profileStats.value,
      following: followingItems.length,
      followers: followerItems.length
    }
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

function mergeQuotaDraft(input?: Partial<ApiQuotaConfig> | null) {
  apiQuotaDraft.value = {
    ...apiQuotaDraft.value,
    enabled: input?.enabled ?? apiQuotaDraft.value.enabled,
    dailyLimitTokens: Number(input?.dailyLimitTokens ?? apiQuotaDraft.value.dailyLimitTokens),
    monthlyLimitTokens: Number(input?.monthlyLimitTokens ?? apiQuotaDraft.value.monthlyLimitTokens),
    dailyUsedTokens: Number(input?.dailyUsedTokens ?? apiQuotaDraft.value.dailyUsedTokens),
    monthlyUsedTokens: Number(input?.monthlyUsedTokens ?? apiQuotaDraft.value.monthlyUsedTokens),
    alertThresholds: [...(input?.alertThresholds || apiQuotaDraft.value.alertThresholds)].sort((a, b) => a - b),
    notifyInApp: input?.notifyInApp ?? apiQuotaDraft.value.notifyInApp,
    notifyEmail: input?.notifyEmail ?? apiQuotaDraft.value.notifyEmail,
    notifyWebhook: input?.notifyWebhook ?? apiQuotaDraft.value.notifyWebhook,
    webhookUrl: input?.webhookUrl ?? apiQuotaDraft.value.webhookUrl
  }
}

function ensureRouteDrafts() {
  if (!apiRoutes.value.length) {
    apiRoutes.value = apiRouteCards.value.map(({ priceLabel, modelLabel, latencyLabel, successLabel, ...item }) => ({ ...item }))
  }
}

function updateRouteDraft(routeId: string, patch: Partial<ApiRouteConfig>) {
  ensureRouteDrafts()
  apiRoutes.value = apiRoutes.value.map((item) => item.id === routeId ? { ...item, ...patch } : item)
}

async function loadApiData() {
  if (!auth.isLoggedIn) return
  apiLoading.value = true
  try {
    try {
      const center = await WalletApi.apiCenter(apiWindowDays.value)
      apiCenter.value = center
      apiUsage.value = center.usage
      apiKeys.value = center.usage.apiKeys || []
      apiRoutes.value = center.routes || []
      mergeQuotaDraft(center.quota)
      if (center.market?.items?.length && !apiSelectedModelId.value) {
        apiSelectedModelId.value = center.market.items[0].id as string
      }
      return
    } catch (error) {
      if (!isMissingApi(error)) throw error
    }

    const results = await Promise.allSettled([
      WalletApi.apiKeys(),
      WalletApi.aiUsage(apiWindowDays.value),
      WalletApi.quotaConfig(),
      WalletApi.routeConfigs()
    ])
    apiCenter.value = null
    apiKeys.value = results[0].status === 'fulfilled' ? results[0].value : []
    apiUsage.value = results[1].status === 'fulfilled' ? results[1].value : null
    if (results[2].status === 'fulfilled') mergeQuotaDraft(results[2].value)
    apiRoutes.value = results[3].status === 'fulfilled' ? results[3].value : []
    const rejected = results.filter((item) => item.status === 'rejected') as PromiseRejectedResult[]
    if (rejected.length && rejected.every((item) => isMissingApi(item.reason))) {
      return
    }
    if (rejected.length) {
      ui.toast((rejected[0].reason as any)?.message || 'API 数据加载失败', 'warning')
    }
  } catch (error) {
    if (!isMissingApi(error)) {
      ui.toast((error as any)?.message || 'API 数据加载失败', 'warning')
    }
    apiCenter.value = null
    apiKeys.value = []
    apiUsage.value = null
    apiRoutes.value = []
  } finally {
    apiLoading.value = false
  }
}

function toggleKeyVisibility(id: string) {
  visibleKeyIds.value = visibleKeyIds.value.includes(id)
    ? visibleKeyIds.value.filter((item) => item !== id)
    : [...visibleKeyIds.value, id]
}

function toggleApiMarketModel(id: string) {
  apiSelectedModelId.value = apiSelectedModelId.value === id ? '' : id
}

function toggleQuotaThreshold(value: number) {
  const exists = apiQuotaDraft.value.alertThresholds.includes(value)
  apiQuotaDraft.value.alertThresholds = exists
    ? apiQuotaDraft.value.alertThresholds.filter((item) => item !== value)
    : [...apiQuotaDraft.value.alertThresholds, value].sort((a, b) => a - b)
}

async function saveQuotaConfig() {
  try {
    const saved = await WalletApi.saveQuotaConfig(apiQuotaDraft.value)
    mergeQuotaDraft(saved)
    ui.toast('额度管理配置已保存', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '额度配置保存失败', 'error')
  }
}

async function saveRouteConfigs() {
  try {
    ensureRouteDrafts()
    const response = await WalletApi.saveRouteConfigs({ items: apiRoutes.value })
    apiRoutes.value = response.items
    ui.toast('路由配置已保存', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '路由配置保存失败', 'error')
  }
}

function resolveCreateKeyExpiresAt() {
  if (createKeyForm.value.expiresPreset === 'never') return null
  if (createKeyForm.value.expiresPreset === 'custom') return createKeyForm.value.expiresAt || null
  const date = new Date()
  date.setDate(date.getDate() + (createKeyForm.value.expiresPreset === '7d' ? 7 : 30))
  return date.toISOString()
}

async function createApiKey() {
  if (!createKeyForm.value.name.trim()) {
    ui.toast('请填写 Key 名称', 'warning')
    return
  }
  try {
    const created = await WalletApi.createApiKey({
      name: createKeyForm.value.name.trim(),
      provider: createKeyForm.value.provider,
      quotaTokens: Number(createKeyForm.value.quotaTokens || 0),
      groupName: createKeyForm.value.groupName,
      rateLimitPerMin: Number(createKeyForm.value.rateLimitPerMin || 0),
      expiresAt: resolveCreateKeyExpiresAt(),
      unlimitedQuota: createKeyForm.value.unlimitedQuota,
      batchCount: Number(createKeyForm.value.batchCount || 1)
    })
    latestCreatedKey.value = created.key
    createKeyForm.value = {
      name: '',
      provider: createKeyForm.value.provider,
      groupName: '主力模型组',
      quotaTokens: '500000',
      rateLimitPerMin: '60',
      expiresPreset: 'never',
      expiresAt: '',
      batchCount: '1',
      unlimitedQuota: false
    }
    createKeyExpanded.value = false
    ui.toast('API Key 已创建，请立即复制并妥善保管', 'success')
    await loadApiData()
  } catch (error: any) {
    ui.toast(error?.message || '创建 API Key 失败', 'error')
  }
}

async function toggleApiKey(key: WalletApiKey) {
  try {
    await WalletApi.updateApiKey(key.id, { enabled: !key.enabled })
    ui.toast(key.enabled ? '已停用该 API Key' : '已启用该 API Key', 'success')
    await loadApiData()
  } catch (error: any) {
    ui.toast(error?.message || '更新 API Key 状态失败', 'error')
  }
}

async function deleteApiKey(key: WalletApiKey) {
  try {
    await WalletApi.deleteApiKey(key.id)
    ui.toast('API Key 已删除', 'success')
    await loadApiData()
  } catch (error: any) {
    ui.toast(error?.message || '删除 API Key 失败', 'error')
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

async function handlePublishWithSuggestion(item: ContentRow) {
  try {
    if (item.kind === 'idea') {
      await IdeaApi.publishWithSuggestion(item.id)
    } else if (item.kind === 'article') {
      await PostApi.publishWithSuggestion(item.id)
    } else {
      ui.toast('该类型内容暂不支持直接发布', 'warning')
      return
    }
    ui.toast('已直接发布（已标记忽略建议）', 'success')
    await loadProfileCollections()
  } catch (e: any) {
    ui.toast(e?.message || '发布失败', 'error')
  }
}

// ── 内容展开/折叠 ──
function toggleItemExpand(id: string) {
  const next = new Set(expandedItemIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  expandedItemIds.value = next
}

// ── 删除内容 ──
async function deleteContent(item: ContentRow) {
  if (deletingItemId.value) return
  if (!confirm(`确定要删除「${item.title}」吗？此操作不可撤销。`)) return
  deletingItemId.value = item.id
  try {
    if (item.kind === 'article') {
      await PostApi.remove(item.id)
    } else if (item.kind === 'column') {
      await ColumnApi.remove(item.id)
    } else if (item.kind === 'video') {
      // 视频删除接口待后端支持，当前提示用户
      ui.toast('视频删除功能将在视频管理中开放', 'info')
      return
    } else if (item.kind === 'idea') {
      ui.toast('Idea 删除请前往对应内容页操作', 'info')
      return
    } else {
      ui.toast('该类型内容暂不支持删除', 'warning')
      return
    }
    ui.toast('内容已删除', 'success')
    // 从本地列表移除，避免重新加载整个列表
    myPosts.value = myPosts.value.filter(p => p.id !== item.id)
  } catch (e: any) {
    ui.toast(e?.message || '删除失败', 'error')
  } finally {
    deletingItemId.value = null
  }
}

// ── 专栏详情管理 ──
async function openColumnDetail(columnId: string) {
  columnDetailId.value = columnId
  columnDetailLoading.value = true
  columnDetailPosts.value = []
  try {
    const [detail, contentsRes] = await Promise.allSettled([
      ColumnApi.detail(columnId),
      ColumnApi.contents(columnId)
    ])
    if (detail.status === 'fulfilled') columnDetailData.value = detail.value
    if (contentsRes.status === 'fulfilled') {
      columnDetailPosts.value = (contentsRes.value?.items || []).map((item: any) => ({
        id: item.id,
        title: item.title,
        cover: item.cover,
        createdAt: item.createdAt,
        kind: item.kind as 'post' | 'video'
      }))
    } else {
      // 降级：分别拉取帖子和视频
      const [postsRes, videosRes] = await Promise.allSettled([
        PostApi.list({ category: `column:${columnId}`, pageSize: 50 } as any),
        VideoApi.list({ columnId, pageSize: 50 } as any)
      ])
      const pItems = postsRes.status === 'fulfilled' ? ((postsRes.value as any)?.items || []) : []
      const vItems = videosRes.status === 'fulfilled' ? ((videosRes.value as any)?.items || []) : []
      columnDetailPosts.value = [
        ...pItems.map((p: any) => ({ id: p.id, title: p.title, cover: p.cover, createdAt: p.createdAt, kind: 'post' as const })),
        ...vItems.map((v: any) => ({ id: v.id, title: v.title, cover: v.cover, createdAt: v.createdAt, kind: 'video' as const }))
      ]
    }
  } catch (e: any) {
    ui.toast(e?.message || '专栏详情加载失败', 'error')
  } finally {
    columnDetailLoading.value = false
  }
}

function closeColumnDetail() {
  columnDetailId.value = null
  columnDetailData.value = null
  columnDetailPosts.value = []
}

// ── 添加内容到专栏 ──
async function openAddToColumn(columnId: string) {
  addToColumnId.value = columnId
  addToColumnSelected.value = []
  addToColumnSearch.value = ''
  addToColumnTab.value = 'posts'
  showAddToColumnModal.value = true
  if (addToColumnPosts.value.length || addToColumnVideos.value.length) return
  addToColumnLoading.value = true
  try {
    const userId = auth.user?.id
    const [postsRes, videosRes] = await Promise.all([
      PostApi.list({ author: userId, pageSize: 50 } as any),
      VideoApi.list({ author: userId, pageSize: 50 } as any)
    ])
    addToColumnPosts.value = ((postsRes as any)?.items || []).map((p: any) => ({ id: p.id, title: p.title, cover: p.cover, createdAt: p.createdAt }))
    addToColumnVideos.value = ((videosRes as any)?.items || []).map((v: any) => ({ id: v.id, title: v.title, cover: v.cover, createdAt: v.createdAt }))
  } catch { /* ignore */ }
  addToColumnLoading.value = false
}

function closeAddToColumn() {
  showAddToColumnModal.value = false
  addToColumnId.value = null
  addToColumnSelected.value = []
}

function toggleAddToColumnItem(id: string) {
  const idx = addToColumnSelected.value.indexOf(id)
  if (idx >= 0) addToColumnSelected.value.splice(idx, 1)
  else addToColumnSelected.value.push(id)
}

async function submitAddToColumn() {
  if (!addToColumnId.value || !addToColumnSelected.value.length) return
  addToColumnSubmitting.value = true
  try {
    const isPostTab = addToColumnTab.value === 'posts'
    const promises = addToColumnSelected.value.map(id => {
      if (isPostTab) {
        return PostApi.update(id, { category: `column:${addToColumnId.value}` } as any)
      } else {
        // 视频暂时通过 toast 提示，待后端支持后开放
        return Promise.resolve()
      }
    })
    await Promise.all(promises)
    ui.toast(`已成功添加 ${addToColumnSelected.value.length} 个内容到专栏`, 'success')
    closeAddToColumn()
    if (columnDetailId.value) openColumnDetail(columnDetailId.value)
  } catch (e: any) {
    ui.toast(e?.message || '添加失败', 'error')
  } finally {
    addToColumnSubmitting.value = false
  }
}

const filteredAddToColumnPosts = computed(() => {
  const q = addToColumnSearch.value.toLowerCase()
  return q ? addToColumnPosts.value.filter(p => p.title.toLowerCase().includes(q)) : addToColumnPosts.value
})

const filteredAddToColumnVideos = computed(() => {
  const q = addToColumnSearch.value.toLowerCase()
  return q ? addToColumnVideos.value.filter(v => v.title.toLowerCase().includes(q)) : addToColumnVideos.value
})

function resolveApiMarketReviewTool(model: ApiMarketModel) {
  const source = [model.id, model.name, model.provider, model.vendor].filter(Boolean).join(' ').toLowerCase()
  if (source.includes('deepseek')) return 'deepseek'
  if (source.includes('claude') || source.includes('anthropic')) return 'claude'
  if (source.includes('gemini') || source.includes('google')) return 'gemini'
  if (source.includes('qwen') || source.includes('通义')) return 'qwen'
  if (source.includes('gpt') || source.includes('openai') || source.includes('o1')) return 'chatgpt'
  return ''
}

function openApiMarketReview(model: ApiMarketModel) {
  const tool = resolveApiMarketReviewTool(model)
  if (!tool) {
    ui.toast('当前模型暂未提供可写评价入口', 'info')
    return
  }
  router.push({ path: '/tools', query: { tool } })
}

async function loadProfileCenter() {
  if (!auth.isLoggedIn || !auth.user?.id) return
  await Promise.allSettled([
    loadProfileOverview(),
    loadWalletData(),
    loadFollows(),
    loadProfileCollections(),
    loadSubscriptions(),
    loadApiData()
  ])
}

function logout() {
  auth.logout()
  router.push('/')
  ui.toast('已退出登录', 'info')
}

watch(() => auth.user, () => {
  syncEditForm()
}, { deep: true })

watch(() => auth.isLoggedIn, (loggedIn, wasLoggedIn) => {
  if (loggedIn && !wasLoggedIn) {
    loadProfileCenter().catch(() => undefined)
  }
  if (!loggedIn && wasLoggedIn) {
    favorites.value = []
    historyItems.value = []
    subscriptions.value = []
    myPosts.value = []
    following.value = []
    followers.value = []
  }
})

watch(activePanel, (panel) => {
  router.replace({ query: { ...route.query, tab: panel } }).catch(() => undefined)
})

watch(apiWindowDays, () => {
  if (activePanel.value === 'api') {
    loadApiData().catch(() => undefined)
  }
})

watch(filteredApiMarketItems, (items) => {
  if (!items.length) {
    apiSelectedModelId.value = ''
    return
  }
  if (!items.some((item) => item.id === apiSelectedModelId.value)) {
    apiSelectedModelId.value = items[0].id as string
  }
})


onMounted(() => {
  if (route.query.tab) activePanel.value = route.query.tab as Panel
  syncEditForm()
  loadProfileCenter()
  document.addEventListener('click', onDocClickForCoverMenu)
})
onUnmounted(() => {
  document.removeEventListener('click', onDocClickForCoverMenu)
})
</script>

<template>
  <div id="page-profile" class="page on profile-page">
    <aside class="pnav">
      <div class="pnav-user">
        <div class="ava a52 pnav-avatar" :style="displayAvatarStyle">
          <img v-if="auth.user?.avatar" :src="auth.user.avatar" alt="avatar" class="avatar-img" />
          <span v-else>{{ displayAvatarLabel }}</span>
        </div>
        <div class="pnav-name">{{ displayName }}</div>
        <div class="pnav-sub">@{{ displayHandle }} · Lv.{{ auth.user?.level || 1 }}</div>
      </div>
      <div
        v-for="item in [
          { id: 'info', icon: '👤', label: '个人资料' },
          { id: 'wallet', icon: '💰', label: '钱包' },
          { id: 'favorites', icon: '🔖', label: '收藏夹' },
          { id: 'history', icon: '🕐', label: '历史记录' },
          { id: 'follows', icon: '👥', label: '关注/粉丝' },
          { id: 'create', icon: '✏️', label: '创作中心' },
          { id: 'api', icon: '🔑', label: 'API 管理' },
          { id: 'security', icon: '🔒', label: '账号安全' },
          { id: 'privacy', icon: '🛡️', label: '隐私设置' }
        ]"
        :key="item.id"
        class="pnavi"
        :class="{ on: activePanel === item.id }"
        @click="activePanel = item.id as Panel"
      >
        <span class="pnavico">{{ item.icon }}</span>
        <span>{{ item.label }}</span>
      </div>
      <div class="pnav-spacer"></div>
      <div class="pnavi pnavi-danger" @click="logout()">
        <span class="pnavico">🚪</span>
        <span>退出登录</span>
      </div>
    </aside>

    <div class="pmain">
      <section v-if="activePanel === 'info'" class="ppanel info-panel">
        <template v-if="!editMode">
          <div class="profile-cover" :style="getCoverStyle(coverPreview || auth.user?.coverImage)">
            <!-- 背景设置按钮（菜单通过 Teleport 传送到 body，避免 overflow:hidden 裁剪）-->
            <div class="cover-setting-wrap">
              <button
                ref="coverSettingBtnRef"
                class="cover-setting-btn"
                title="背景设置"
                @click.stop="coverMenuVisible ? closeCoverMenu() : openCoverMenu()"
              >🎨</button>
            </div>
          </div>
          <div class="profile-body">
            <div class="profile-hero">
              <div class="profile-avatar-wrap">
                <div class="ava a72 profile-avatar" :style="displayAvatarStyle">
                  <img v-if="avatarPreview || auth.user?.avatar" :src="avatarPreview || auth.user?.avatar" alt="avatar" class="avatar-img" />
                  <span v-else>{{ displayAvatarLabel }}</span>
                </div>
              </div>
              <div class="profile-hero-copy">
                <div class="profile-display-name">{{ displayName }}</div>
                <div class="profile-handle">@{{ displayHandle }} · {{ joinedLabel }}</div>
              </div>
              <div class="profile-hero-actions">
                <button class="btn btn-g btn-sm" @click="editMode = true">✏️ 编辑资料</button>
              </div>
            </div>

            <div class="profile-bio">{{ displayBio }}</div>
            <div v-if="editForm.location || editForm.github || editForm.website" class="profile-meta-row">
              <span v-if="editForm.location">📍 {{ editForm.location }}</span>
              <span v-if="editForm.github">💻 {{ editForm.github }}</span>
              <span v-if="editForm.website">🔗 {{ editForm.website }}</span>
            </div>
            <div class="profile-tags">
              <span v-for="(tag, index) in displayTags" :key="tag + index" class="tag-pill" :class="`tag-tone-${index % 3}`">{{ tag }}</span>
            </div>
            <div class="profile-stat-row">
              <div v-for="item in profileHeroStats" :key="item.label" class="profile-stat-item">
                <span class="profile-stat-value">{{ item.value }}</span>
                <span class="profile-stat-label">{{ item.label }}</span>
              </div>
            </div>
            <div class="profile-tabs">
              <button
                v-for="tab in [
                  { id: 'posts', label: '帖子' },
                  { id: 'videos', label: '视频' },
                  { id: 'resources', label: '资源' },
                  { id: 'columns', label: '专栏' },
                  { id: 'ideas', label: 'Ideas' }
                ]"
                :key="tab.id"
                class="profile-tab"
                :class="{ on: profileTab === tab.id }"
                @click="profileTab = tab.id as ProfileContentTab"
              >
                {{ tab.label }}
              </button>
            </div>
            <!-- 想法 Tab 专属卡片列表 -->
            <div v-if="profileTab === 'ideas'" class="profile-idea-grid">
              <div
                v-for="item in myPosts.filter(row => row.kind === 'idea')"
                :key="item.id"
                class="profile-idea-card"
                @click="openProfileRef(item.refUrl)"
              >
                <div v-if="item.cover" class="profile-idea-cover">
                  <img :src="item.cover" alt="cover" />
                </div>
                <div class="profile-idea-body">
                  <div class="profile-idea-title">{{ item.title }}</div>
                  <div class="profile-idea-meta">
                    <span class="profile-idea-stat">👁 {{ item.views }}</span>
                    <span class="profile-idea-stat">👍 {{ item.likes }}</span>
                    <span class="profile-idea-time">{{ item.time }}</span>
                  </div>
                </div>
              </div>
              <div v-if="!myPosts.filter(row => row.kind === 'idea').length" class="profile-empty">还没有发布 Ideas，去分享你的第一个创意吧。</div>
            </div>
            <!-- 其他 Tab 通用卡片列表 -->
            <div v-else class="profile-card-list">
              <div
                v-for="item in myPosts.filter((row) => { const kindMap: Record<string, string> = { posts: 'article', videos: 'video', resources: 'resource', columns: 'column' }; const k = kindMap[profileTab]; return k ? row.kind === k : true })"
                :key="item.id"
                class="profile-card profile-post-row"
                @click="openProfileRef(item.refUrl)"
              >
                <div class="profile-card-title">{{ item.title }}</div>
                <div class="profile-card-meta">
                  <span>👁 {{ item.views }}</span>
                  <span>👍 {{ item.likes }}</span>
                  <span class="profile-card-time">{{ item.time }}</span>
                </div>
              </div>
              <div v-if="!myPosts.filter((row) => { const kindMap: Record<string, string> = { posts: 'article', videos: 'video', resources: 'resource', columns: 'column' }; const k = kindMap[profileTab]; return k ? row.kind === k : true }).length" class="profile-empty">还没有公开内容，先去发布第一篇吧。</div>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="panel-header">
            <div class="ppanel-title">编辑个人资料</div>
            <div class="panel-header-actions">
              <button class="btn btn-g btn-sm" @click="editMode = false">取消</button>
              <button class="btn btn-p btn-sm" @click="saveProfile()">✅ 保存</button>
            </div>
          </div>
          <!-- 背景图编辑区 -->
          <div class="profile-cover-edit"
            :style="coverPreview ? { backgroundImage: `url(${coverPreview})`, backgroundSize: 'cover', backgroundPosition: 'center' } : auth.user?.coverImage ? { backgroundImage: `url(${auth.user.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}">
            <label class="cover-change-btn cover-change-btn-edit" title="更换背景图">
              🖼️ 更换背景
              <input type="file" accept="image/*" class="hidden-input" @change="openCoverCropper" />
            </label>
            <span v-if="coverPreview" class="cover-preview-hint">已选择新背景，保存后生效</span>
          </div>
          <div class="profile-edit-avatar-row">
            <div class="profile-avatar-edit-wrap">
              <div class="ava a72 profile-avatar" :style="displayAvatarStyle">
                <img v-if="avatarPreview || auth.user?.avatar" :src="avatarPreview || auth.user?.avatar" alt="avatar" class="avatar-img" />
                <span v-else>{{ displayAvatarLabel }}</span>
              </div>
              <label class="profile-avatar-upload">
                📷
                <input type="file" accept="image/*" class="hidden-input" @change="handleAvatarChange" />
              </label>
            </div>
            <div class="profile-edit-avatar-hint">点击头像更换</div>
          </div>
          <div class="fl">昵称</div>
          <input v-model="editForm.nickname" class="fi" />
          <div class="fl">用户名</div>
          <input v-model="editForm.username" class="fi" disabled />
          <div class="fl">个人简介</div>
          <textarea v-model="editForm.bio" class="fi" rows="3"></textarea>
          <div class="fl">标签 <span class="tag-count-hint">{{ editForm.tags.length }}/6</span></div>
          <div class="tag-editor">
            <div class="tag-pills-row">
              <span
                v-for="(tag, idx) in editForm.tags"
                :key="idx"
                class="tag-pill-edit"
              >
                {{ tag }}
                <button type="button" class="tag-remove-btn" @click="editForm.tags.splice(idx, 1)" title="删除标签">×</button>
              </span>
            </div>
            <div v-if="editForm.tags.length < 6" class="tag-input-row">
              <input
                v-model="tagInput"
                class="tag-input-field"
                placeholder="输入标签后按 Enter 或逗号添加"
                maxlength="20"
                @keydown.enter.prevent="() => { const v = tagInput.trim(); if (v && !editForm.tags.includes(v) && editForm.tags.length < 6) { editForm.tags.push(v); tagInput = '' } }"
                @keydown.comma.prevent="() => { const v = tagInput.trim(); if (v && !editForm.tags.includes(v) && editForm.tags.length < 6) { editForm.tags.push(v); tagInput = '' } }"
                @blur="() => { const v = tagInput.trim(); if (v && !editForm.tags.includes(v) && editForm.tags.length < 6) { editForm.tags.push(v); tagInput = '' } }"
              />
            </div>
            <div v-else class="tag-limit-hint">已达到最多 6 个标签</div>
          </div>
          <div class="fl">GitHub</div>
          <input v-model="editForm.github" class="fi" placeholder="https://github.com/..." />
          <div class="fl">个人网站</div>
          <input v-model="editForm.website" class="fi" placeholder="https://..." />
          <div class="fl">所在地</div>
          <input v-model="editForm.location" class="fi" placeholder="城市 / 国家" />
        </template>
      </section>


      <section v-else-if="activePanel === 'wallet'" class="ppanel panel-scroll">
        <div class="ppanel-title">💰 钱包</div>
        <div class="wallet-card">
          <div class="wallet-caption">可用余额</div>
          <div class="walbal" @click="balanceVisible = !balanceVisible">{{ balanceVisible ? formatMoney(balance) : '****' }}</div>
          <div class="wallet-sub" @click="balanceVisible = !balanceVisible">👁 点击显示/隐藏金额</div>
          <div class="wallet-inline-meta">
            <span>冻结：{{ balanceVisible ? formatMoney(frozenBalance) : '****' }}</span>
            <span>币值：{{ pointBalance }}</span>
          </div>
          <div class="walact">
            <button class="btn btn-p btn-sm" @click="walletModalMode = 'recharge'; showWalletModal = true">充值</button>
            <button class="btn btn-g btn-sm" @click="openWithdrawFlow()">提现</button>
          </div>
        </div>

        <div class="stat-grid stat-grid-three">
          <div v-for="stat in incomeStats" :key="stat.label" class="stat-card">
            <div class="stat-lbl">{{ stat.label }}</div>
            <div class="stat-val">{{ stat.val }}</div>
            <div v-if="stat.change" class="stat-chg">{{ stat.change }}</div>
          </div>
        </div>

        <div class="section-title">收益来源</div>
        <div class="soft-card">
          <div v-for="src in incomeSources" :key="src.label" class="source-row">
            <div class="source-row-head">
              <span>{{ src.label }}</span>
              <span>{{ src.pct }}%</span>
            </div>
            <div class="source-track">
              <div class="source-fill" :style="{ width: `${src.pct}%` }"></div>
            </div>
          </div>
          <div v-if="!incomeSources.length" class="empty-inline">暂无收益来源数据</div>
        </div>

        <div class="section-title">收支明细</div>
        <div v-for="item in transactions" :key="item.text + item.time" class="crow">
          <span>{{ item.icon }}</span>
          <span class="crowt">{{ item.text }}</span>
          <span class="crowm" :class="{ positive: item.positive, negative: !item.positive }">{{ item.amount }}</span>
          <span class="row-time">{{ item.time }}</span>
        </div>
        <div v-if="!transactions.length && !walletLoading" class="profile-empty">暂无钱包流水</div>
      </section>

      <section v-else-if="activePanel === 'favorites'" class="ppanel panel-scroll">
        <div class="panel-header">
          <div class="ppanel-title">🔖 收藏夹</div>
          <button class="btn btn-g btn-sm" @click="showNewFolderForm = !showNewFolderForm">{{ showNewFolderForm ? '取消' : '+ 新建' }}</button>
        </div>
        <!-- 新建收藏夹表单 -->
        <div v-if="showNewFolderForm" class="new-folder-form">
          <input v-model="newFolderName" class="new-folder-input" placeholder="收藏夹名称" maxlength="50" @keyup.enter="createNewFolder" />
          <textarea v-model="newFolderDesc" class="new-folder-textarea" placeholder="收藏夹描述（可选）" maxlength="200" rows="2" />
          <div class="new-folder-actions">
            <button class="btn btn-g btn-sm" @click="showNewFolderForm = false">取消</button>
            <button class="btn btn-p btn-sm" :disabled="!newFolderName.trim() || creatingFolder" @click="createNewFolder">{{ creatingFolder ? '创建中...' : '创建' }}</button>
          </div>
        </div>
        <div class="folder-grid folder-grid-compact">
          <button
            v-for="folder in favoriteFolders"
            :key="folder.id"
            class="folder-card"
            :class="{ on: selectedFavoriteFolderId === folder.id }"
            @click="selectedFavoriteFolderId = folder.id"
          >
            <div class="folder-icon">{{ folder.icon || '🔖' }}</div>
            <div class="folder-name">{{ folder.name }}</div>
            <div class="folder-sub">{{ folder.itemCount || 0 }} 条内容</div>
            <button v-if="folder.id !== 'all' && folder.id !== 'default'" class="folder-del" @click.stop="deleteFolder(folder.id)" title="删除收藏夹">&times;</button>
          </button>
          <button class="folder-card folder-card-add" @click="showNewFolderForm = true">
            <div class="folder-icon">＋</div>
            <div class="folder-name">新建收藏夹</div>
            <div class="folder-sub">整理你的主题内容</div>
          </button>
        </div>
        <div v-if="selectedFavoriteFolder" class="soft-card focus-strip">
          <div>
            <div class="focus-strip-label">当前收藏夹</div>
            <div class="focus-strip-title">{{ selectedFavoriteFolder.name }}</div>
          </div>
          <div class="focus-strip-meta">{{ selectedFavoriteFolder.itemCount || visibleFavorites.length }} 条内容</div>
        </div>
        <div v-if="collectionsLoading" class="empty-inline">正在同步收藏夹…</div>
        <div v-for="fav in visibleFavorites" :key="fav.id" class="crow favorite-row" @click="openProfileRef(fav.refUrl)">
          <span class="favorite-row-icon">{{ bookmarkIcon(fav.type) }}</span>
          <div class="favorite-row-copy">
            <div class="favorite-row-title">{{ fav.title }}</div>
            <div class="favorite-row-meta">
              <span>{{ fav.author || 'Kapibala' }}</span>
              <span v-if="selectedFavoriteFolderId === 'all' && fav.folderName">{{ fav.folderName }}</span>
            </div>
          </div>
          <span class="row-time">{{ formatRelativeTime(fav.createdAt) }}</span>
        </div>
        <div v-if="!visibleFavorites.length && !collectionsLoading" class="profile-empty">暂无收藏内容</div>
      </section>

      <section v-else-if="activePanel === 'history'" class="ppanel panel-scroll">
        <div class="panel-header">
          <div class="ppanel-title">🕐 历史记录</div>
          <button class="btn btn-g btn-sm" :disabled="collectionsLoading || !visibleHistory.length" @click="clearProfileHistory">清空</button>
        </div>
        <div class="history-inline-summary">
          <span>浏览足迹</span>
          <strong>{{ visibleHistory.length }} 条</strong>
        </div>
        <div v-for="item in visibleHistory" :key="item.id" class="history-rich-card" @click="openProfileRef(item.refUrl)">
          <div class="hrc-cover" v-if="item.cover || item.metaLabel === '作者主页'">
            <img v-if="item.cover" :src="item.cover" :alt="item.title" class="hrc-cover-img" />
            <div v-else-if="item.metaLabel === '作者主页'" class="hrc-cover-avatar"
              :style="item.authorColor ? { background: item.authorColor } : { background: 'linear-gradient(135deg,var(--primary),#c46a2a)' }">
              {{ (item.authorName || '?')[0].toUpperCase() }}
            </div>
          </div>
          <div class="hrc-body">
            <div class="hrc-tag-row">
              <span class="hrc-tag">{{ item.metaLabel || '浏览' }}</span>
            </div>
            <div class="hrc-title">{{ item.title }}</div>
            <div class="hrc-meta">
              <span v-if="item.authorName" class="hrc-author">
                <span v-if="item.authorAvatar" class="hrc-author-ava" :style="item.authorColor ? { background: item.authorColor } : {}">
                  {{ item.authorAvatar[0]?.toUpperCase() || '?' }}
                </span>
                <span>{{ item.authorName }}</span>
              </span>
              <span class="hrc-time">{{ formatRelativeTime(item.createdAt) }}</span>
            </div>
          </div>
        </div>
        <div v-if="!visibleHistory.length" class="profile-empty">暂无浏览记录</div>
      </section>

      <section v-else-if="activePanel === 'follows'" class="ppanel panel-scroll">
        <div class="panel-header">
          <div class="ppanel-title">👥 关注 / 粉丝</div>
          <div class="focus-strip-meta">{{ followTab === 'subscriptions' ? subscriptions.length : filteredSocialRows.length }} 项</div>
        </div>
        <div class="seg-tabs">
          <button class="btn btn-sm" :class="followTab === 'following' ? 'btn-p' : 'btn-g'" @click="followTab = 'following'">关注 ({{ following.length }})</button>
          <button class="btn btn-sm" :class="followTab === 'followers' ? 'btn-p' : 'btn-g'" @click="followTab = 'followers'">粉丝 ({{ followers.length }})</button>
          <button class="btn btn-sm" :class="followTab === 'subscriptions' ? 'btn-p' : 'btn-g'" @click="followTab = 'subscriptions'">订阅 ({{ subscriptions.length }})</button>
        </div>

        <div v-if="followTab !== 'subscriptions'">
          <div v-if="followsLoading" class="empty-inline">正在同步关注关系…</div>
          <div v-for="user in filteredSocialRows" :key="user.id" class="follow-row follow-row-card">
            <div class="ava a36" :style="{ background: user.color }">{{ user.avatar }}</div>
            <div class="follow-copy">
              <div class="follow-head">
                <div class="follow-name">{{ user.name }}</div>
                <div class="follow-sub">{{ user.followersLabel || user.handle }}</div>
              </div>
              <div class="follow-bio">{{ user.bio }}</div>
              <div v-if="user.followedAt" class="follow-time">最近互动 {{ formatRelativeTime(user.followedAt) }}</div>
            </div>
            <button class="btn btn-g btn-sm" :disabled="followPendingId === user.id" @click.stop="toggleFollowUser(user)">
              {{ followPendingId === user.id ? '处理中...' : (user.isFollowing ? '已关注' : '+ 关注') }}
            </button>
          </div>
          <div v-if="!followsLoading && !filteredSocialRows.length" class="profile-empty">暂无{{ followTab === 'following' ? '关注' : '粉丝' }}数据</div>
        </div>

        <div v-else>
          <div v-for="sub in subscriptions" :key="sub.id" class="crow subscription-row" @click="sub.refUrl ? openProfileRef(sub.refUrl) : undefined">
            <span class="favorite-row-icon">💎</span>
            <div class="favorite-row-copy">
              <div class="favorite-row-title">{{ sub.title }}</div>
              <div class="favorite-row-meta">
                <span>{{ sub.authorName || 'Kapibala 专栏' }}</span>
                <span v-if="sub.createdAt">{{ formatRelativeTime(sub.createdAt) }}</span>
              </div>
            </div>
            <span class="crowm">{{ sub.priceLabel || (sub.amount ? `¥${sub.amount}` : '订阅中') }}</span>
          </div>
          <div v-if="!subscriptions.length" class="profile-empty">暂无订阅内容</div>
        </div>
      </section>

      <section v-else-if="activePanel === 'create'" class="ppanel panel-scroll">
        <div class="panel-header">
          <div class="ppanel-title">✏️ 创作中心</div>
          <button class="btn btn-p btn-sm" @click="ui.openPublish()">+ 新建</button>
        </div>
        <div class="seg-tabs">
          <button class="btn btn-sm" :class="createTab === 'content' ? 'btn-p' : 'btn-g'" @click="createTab = 'content'">内容管理</button>
          <button class="btn btn-sm" :class="createTab === 'stats' ? 'btn-p' : 'btn-g'" @click="createTab = 'stats'">数据统计</button>
        </div>

        <template v-if="createTab === 'content'">
          <div class="stat-grid stat-grid-four">
            <div v-for="item in contentSummaryCards" :key="item.label" class="stat-card">
              <div class="stat-lbl">{{ item.label }}</div>
              <div class="stat-val">{{ item.val }}</div>
              <div v-if="item.change" class="stat-chg">{{ item.change }}</div>
            </div>
          </div>
          <!-- 一级 Tab：内容类型 -->
          <div class="seg-tabs wrap-gap">
            <button class="btn btn-sm" :class="createContentType === 'all' ? 'btn-p' : 'btn-g'" @click="createContentType = 'all'">全部</button>
            <button class="btn btn-sm" :class="createContentType === 'article' ? 'btn-p' : 'btn-g'" @click="createContentType = 'article'">📄 文章</button>
            <button class="btn btn-sm" :class="createContentType === 'video' ? 'btn-p' : 'btn-g'" @click="createContentType = 'video'">🎥 视频</button>
            <button class="btn btn-sm" :class="createContentType === 'resource' ? 'btn-p' : 'btn-g'" @click="createContentType = 'resource'">🤖 资源</button>
            <button class="btn btn-sm" :class="createContentType === 'column' ? 'btn-p' : 'btn-g'" @click="createContentType = 'column'">📚 专栏</button>
            <button class="btn btn-sm" :class="createContentType === 'idea' ? 'btn-p' : 'btn-g'" @click="createContentType = 'idea'">💡 Idea</button>
            <button class="btn btn-sm" :class="createContentType === 'service' ? 'btn-p' : 'btn-g'" @click="createContentType = 'service'">🛎 服务</button>
          </div>
          <!-- 资源二级 Tab -->
          <div v-if="createContentType === 'resource'" class="seg-tabs wrap-gap" style="margin-top: -4px; padding-left: 8px">
            <span style="font-size: 11px; color: #9ca3af; align-self: center">子类型：</span>
            <button class="btn btn-xs" :class="resourceSubType === 'all' ? 'btn-p' : 'btn-g'" @click="resourceSubType = 'all'">全部</button>
            <button class="btn btn-xs" :class="resourceSubType === 'model' ? 'btn-p' : 'btn-g'" @click="resourceSubType = 'model'">模型</button>
            <button class="btn btn-xs" :class="resourceSubType === 'dataset' ? 'btn-p' : 'btn-g'" @click="resourceSubType = 'dataset'">数据集</button>
            <button class="btn btn-xs" :class="resourceSubType === 'skill' ? 'btn-p' : 'btn-g'" @click="resourceSubType = 'skill'">Skills</button>
            <button class="btn btn-xs" :class="resourceSubType === 'mcp' ? 'btn-p' : 'btn-g'" @click="resourceSubType = 'mcp'">MCP</button>
          </div>
          <div class="create-content-list">
            <div v-for="item in filteredContents" :key="item.id" class="crt-item" :class="{ 'crt-item-expanded': expandedItemIds.has(item.id) }">
              <!-- 头部行：点击展开/折叠 -->
              <div class="crt-item-head" @click="toggleItemExpand(item.id)" style="cursor: pointer">
                <div class="crt-item-copy">
                  <div class="crt-item-line">
                    <!-- 审核状态角标 -->
                    <span
                      class="art-status"
                      :class="{
                        draft: item.reviewStatus === 'pending' || item.reviewStatus === 'rejected',
                        'review-suggested': item.reviewStatus === 'suggested',
                        'review-approved': item.reviewStatus === 'approved',
                      }"
                    >
                      {{
                        item.reviewStatus === 'pending' ? '待审核'
                        : item.reviewStatus === 'approved' ? '已通过'
                        : item.reviewStatus === 'suggested' ? '建议中'
                        : item.reviewStatus === 'rejected' ? '已驳回'
                        : item.status === 'draft' ? '草稿' : '已发布'
                      }}
                    </span>
                    <span class="art-icon">{{ item.kind === 'article' ? '📄' : item.kind === 'video' ? '🎥' : item.kind === 'resource' ? '🤖' : item.kind === 'idea' ? '💡' : item.kind === 'service' ? '🛎' : '📚' }}</span>
                    <span class="art-title">{{ item.title }}</span>
                  </div>
                  <!-- 统计数据行 -->
                  <div class="art-meta art-stats-row">
                    <span title="发布时间">{{ item.time }}</span>
                    <span title="观看量">👁 {{ item.views }}</span>
                    <span title="点赞数">👍 {{ item.likes }}</span>
                    <span title="收藏数">🔖 {{ item.collects }}</span>
                    <span title="投币数">🪙 {{ item.coins }}</span>
                    <span v-if="item.coinUsers > 0" title="投币人数" class="art-coin-users">{{ item.coinUsers }} 人</span>
                  </div>
                </div>
                <div class="crt-acts" @click.stop>
                  <button class="btn btn-g btn-xs" @click="openProfileRef(item.refUrl)">查看</button>
                  <!-- 专栏：管理内容按钮 -->
                  <button v-if="item.kind === 'column'" class="btn btn-xs crt-btn-manage" @click="openColumnDetail(item.id)">管理</button>
                  <!-- 建议态：直接发布 or 修改后重审 -->
                  <template v-if="item.reviewStatus === 'suggested'">
                    <button
                      class="btn btn-xs"
                      style="background: #059669; color: #fff; border-color: #059669"
                      @click="handlePublishWithSuggestion(item)"
                    >直接发布</button>
                    <button
                      class="btn btn-xs"
                      style="background: #2563eb; color: #fff; border-color: #2563eb"
                      @click="ui.toast('请修改内容后重新提交审核', 'info')"
                    >修改后重审</button>
                  </template>
                  <!-- 删除按钮 -->
                  <button
                    class="btn btn-xs crt-btn-delete"
                    :disabled="deletingItemId === item.id"
                    @click="deleteContent(item)"
                  >{{ deletingItemId === item.id ? '删除中…' : '删除' }}</button>
                  <!-- 展开/折叠指示 -->
                  <span class="crt-expand-icon" :class="{ open: expandedItemIds.has(item.id) }">▾</span>
                </div>
              </div>

              <!-- 展开详情区域 -->
              <div v-if="expandedItemIds.has(item.id)" class="crt-item-detail">
                <!-- 审核状态详情 -->
                <div class="crt-detail-section">
                  <div class="crt-detail-title">审核状态</div>
                  <!-- 驳回原因 -->
                  <div v-if="item.reviewStatus === 'rejected'" class="review-note-box review-note-rejected">
                    <span class="review-note-label">❌ 驳回原因：</span>
                    <span>{{ item.reviewNote || '未提供具体原因，请联系管理员' }}</span>
                  </div>
                  <!-- 审核建议 -->
                  <div v-else-if="item.reviewStatus === 'suggested'" class="review-note-box">
                    <span class="review-note-label">📝 审核建议：</span>
                    <span>{{ item.reviewSuggestion || item.reviewNote || '审核员提供了修改建议，请参考后调整内容' }}</span>
                  </div>
                  <!-- 待审核预计时间 -->
                  <div v-else-if="item.reviewStatus === 'pending'" class="review-note-box review-note-pending">
                    <span class="review-note-label">⏳ 预计审核时间：</span>
                    <span>{{ item.estimatedReviewTime || '预计 1-3 个工作日' }}</span>
                  </div>
                  <!-- 已通过 -->
                  <div v-else-if="item.reviewStatus === 'approved'" class="review-note-box review-note-approved">
                    <span class="review-note-label">✅ 审核通过</span>
                    <span>内容已通过审核并公开发布</span>
                  </div>
                  <div v-else class="review-note-box review-note-pending">
                    <span>暂无审核信息</span>
                  </div>
                </div>
                <!-- 详细数据统计 -->
                <div class="crt-detail-section">
                  <div class="crt-detail-title">数据统计</div>
                  <div class="crt-stats-grid">
                    <div class="crt-stat-item">
                      <div class="crt-stat-icon">👁</div>
                      <div class="crt-stat-val">{{ item.views }}</div>
                      <div class="crt-stat-lbl">观看量</div>
                    </div>
                    <div class="crt-stat-item">
                      <div class="crt-stat-icon">👍</div>
                      <div class="crt-stat-val">{{ item.likes }}</div>
                      <div class="crt-stat-lbl">点赞数</div>
                    </div>
                    <div class="crt-stat-item">
                      <div class="crt-stat-icon">🔖</div>
                      <div class="crt-stat-val">{{ item.collects }}</div>
                      <div class="crt-stat-lbl">收藏数</div>
                    </div>
                    <div class="crt-stat-item">
                      <div class="crt-stat-icon">🪙</div>
                      <div class="crt-stat-val">{{ item.coins }}</div>
                      <div class="crt-stat-lbl">投币数</div>
                    </div>
                    <div class="crt-stat-item" v-if="item.coinUsers > 0">
                      <div class="crt-stat-icon">👤</div>
                      <div class="crt-stat-val">{{ item.coinUsers }}</div>
                      <div class="crt-stat-lbl">投币人</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!filteredContents.length" class="profile-empty">当前筛选条件下暂无内容</div>
        </template>

        <template v-else>
          <div class="stat-grid stat-grid-three">
            <div v-for="item in createStatsCards" :key="item.label" class="stat-card">
              <div class="stat-lbl">{{ item.label }}</div>
              <div class="stat-val">{{ item.val }}</div>
              <div class="stat-chg">{{ item.change }}</div>
            </div>
          </div>
          <div class="soft-card">
            <div class="section-title section-tight">内容表现概览</div>
            <div class="creator-metrics">
              <div class="creator-metric-row">
                <span>累计内容数</span>
                <strong>{{ myPosts.length }}</strong>
              </div>
              <div class="creator-metric-row">
                <span>总浏览量</span>
                <strong>{{ formatCompactStat(profileStats.views) }}</strong>
              </div>
              <div class="creator-metric-row">
                <span>总点赞</span>
                <strong>{{ formatCompactStat(profileStats.likes) }}</strong>
              </div>
              <div class="creator-metric-row">
                <span>收藏夹收录</span>
                <strong>{{ profileStats.favorites || favorites.length }}</strong>
              </div>
            </div>
          </div>
          <div class="soft-card">
            <div class="section-title section-tight">内容结构</div>
            <div v-for="item in contentSummaryCards" :key="item.label" class="crow">
              <span>{{ item.label }}</span>
              <span class="crowt">{{ item.change || '—' }}</span>
              <span class="crowm">{{ item.val }}</span>
            </div>
          </div>
        </template>
      </section>

      <section v-else-if="activePanel === 'api'" class="ppanel panel-scroll api-panel">
        <div class="panel-header api-topbar">
          <div class="ppanel-title">⚡ API 配置中心</div>
          <div class="seg-tabs api-tabs">
            <button class="btn btn-sm" :class="apiPanelTab === 'usage' ? 'btn-p' : 'btn-g'" @click="apiPanelTab = 'usage'">用量总览</button>
            <button class="btn btn-sm" :class="apiPanelTab === 'quota' ? 'btn-p' : 'btn-g'" @click="apiPanelTab = 'quota'">额度管理</button>
            <button class="btn btn-sm" :class="apiPanelTab === 'keys' ? 'btn-p' : 'btn-g'" @click="apiPanelTab = 'keys'">Keys</button>
            <button class="btn btn-sm" :class="apiPanelTab === 'routes' ? 'btn-p' : 'btn-g'" @click="apiPanelTab = 'routes'">路由</button>
            <button class="btn btn-sm" :class="apiPanelTab === 'market' ? 'btn-p' : 'btn-g'" @click="apiPanelTab = 'market'">模型市场</button>
          </div>
        </div>

        <template v-if="apiPanelTab === 'usage'">
          <div class="api-metric-grid">
            <article v-for="item in apiUsageCards" :key="item.key" class="api-overview-card" :class="[`is-${item.accent}`]">
              <div class="api-overview-card__icon">{{ item.icon }}</div>
              <div class="api-overview-card__label">{{ item.label }}</div>
              <div class="api-overview-card__value">{{ item.value }}</div>
              <div class="api-overview-card__sub">{{ item.sub }}</div>
              <div class="api-overview-card__meta">{{ item.meta }}</div>
            </article>
          </div>

          <div class="api-chart-panel soft-card">
            <div class="api-toolbar api-chart-toolbar">
              <div class="section-title section-tight">{{ apiChartTitle }}</div>
              <div class="api-chart-controls">
                <div class="seg-tabs api-mini-tabs">
                  <button class="btn btn-sm" :class="apiMetricTab === 'tokens' ? 'btn-p' : 'btn-g'" @click="apiMetricTab = 'tokens'">Token</button>
                  <button class="btn btn-sm" :class="apiMetricTab === 'cost' ? 'btn-p' : 'btn-g'" @click="apiMetricTab = 'cost'">费用</button>
                  <button class="btn btn-sm" :class="apiMetricTab === 'requests' ? 'btn-p' : 'btn-g'" @click="apiMetricTab = 'requests'">调用次数</button>
                </div>
                <div class="seg-tabs api-mini-tabs">
                  <button class="btn btn-sm" :class="apiWindowDays === 7 ? 'btn-p' : 'btn-g'" @click="apiWindowDays = 7">1周</button>
                  <button class="btn btn-sm" :class="apiWindowDays === 30 ? 'btn-p' : 'btn-g'" @click="apiWindowDays = 30">1月</button>
                  <button class="btn btn-sm btn-g" @click="showApiAccessModal = true">🔗 API接入</button>
                </div>
              </div>
            </div>
            <div class="line-chart-wrap">
              <svg class="line-chart-svg" :viewBox="`0 0 ${chartSvgWidth} ${chartSvgHeight}`" preserveAspectRatio="xMidYMid meet" @mouseleave="chartHoverIdx = -1">
                <defs>
                  <linearGradient id="lineChartGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#d7922f" stop-opacity="0.3" />
                    <stop offset="100%" stop-color="#d7922f" stop-opacity="0.01" />
                  </linearGradient>
                </defs>
                <!-- Y 轴网格线 + 刻度 -->
                <template v-for="tick in chartYTicks" :key="'yt-' + tick">
                  <line :x1="chartPadding.left" :x2="chartSvgWidth - chartPadding.right" :y1="chartPadding.top + (chartSvgHeight - chartPadding.top - chartPadding.bottom) - (tick / chartYMax) * (chartSvgHeight - chartPadding.top - chartPadding.bottom)" :y2="chartPadding.top + (chartSvgHeight - chartPadding.top - chartPadding.bottom) - (tick / chartYMax) * (chartSvgHeight - chartPadding.top - chartPadding.bottom)" class="line-chart-gridline" />
                  <text :x="chartPadding.left - 8" :y="chartPadding.top + (chartSvgHeight - chartPadding.top - chartPadding.bottom) - (tick / chartYMax) * (chartSvgHeight - chartPadding.top - chartPadding.bottom) + 3.5" text-anchor="end" class="line-chart-tick">{{ formatCompactStat(tick) }}</text>
                </template>
                <!-- Hover 竖线指示器 -->
                <line v-if="chartHoverIdx >= 0 && chartPoints[chartHoverIdx]" :x1="chartPoints[chartHoverIdx].x" :x2="chartPoints[chartHoverIdx].x" :y1="chartPadding.top" :y2="chartSvgHeight - chartPadding.bottom" class="line-chart-hover-line" />
                <!-- 填充区域 -->
                <path v-if="chartAreaPath" :d="chartAreaPath" fill="url(#lineChartGrad)" />
                <!-- 折线 -->
                <path v-if="chartLinePath" :d="chartLinePath" fill="none" stroke="#d7922f" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
                <!-- 数据点 -->
                <template v-for="(pt, idx) in chartPoints" :key="'pt-' + idx">
                  <circle :cx="pt.x" :cy="pt.y" :r="chartHoverIdx === idx ? 4.5 : 2" :fill="chartHoverIdx === idx ? '#fff' : '#d7922f'" :stroke="chartHoverIdx === idx ? '#d7922f' : 'none'" :stroke-width="chartHoverIdx === idx ? 2.5 : 0" style="transition: r .15s ease, fill .15s ease" />
                </template>
                <!-- X 轴日期标签（智能间隔） -->
                <template v-for="(pt, idx) in chartPoints" :key="'xl-' + idx">
                  <text v-if="apiWindowDays <= 7 || idx === 0 || idx === apiUsageSeries.length - 1 || (apiWindowDays <= 14 && idx % 2 === 0) || (apiWindowDays > 14 && idx % Math.ceil(apiUsageSeries.length / 8) === 0)" :x="pt.x" :y="chartSvgHeight - 6" text-anchor="middle" class="line-chart-xlabel">{{ pt.date.slice(5) }}</text>
                </template>
                <!-- 透明热区用于 hover -->
                <template v-for="(pt, idx) in chartPoints" :key="'hov-' + idx">
                  <rect :x="pt.x - (chartSvgWidth / Math.max(1, apiUsageSeries.length) / 2)" :y="0" :width="chartSvgWidth / Math.max(1, apiUsageSeries.length)" :height="chartSvgHeight" fill="transparent" @mouseenter="chartHoverIdx = idx" />
                </template>
              </svg>
              <!-- Tooltip -->
              <div v-if="chartHoverIdx >= 0 && chartPoints[chartHoverIdx]" class="line-chart-tooltip" :style="{
                left: `${Math.min(88, Math.max(12, (chartPoints[chartHoverIdx].x / chartSvgWidth) * 100))}%`,
                top: `${Math.max(8, (chartPoints[chartHoverIdx].y / chartSvgHeight) * 100 - 16)}%`
              }">
                <div class="line-chart-tooltip-date">{{ chartPoints[chartHoverIdx].date }}</div>
                <div class="line-chart-tooltip-value">{{ apiMetricTab === 'cost' ? '¥' : '' }}{{ apiMetricTab === 'cost' ? chartPoints[chartHoverIdx].value.toFixed(2) : formatCompactStat(chartPoints[chartHoverIdx].value) }}{{ apiMetricTab === 'tokens' ? '' : apiMetricTab === 'requests' ? ' 次' : '' }}</div>
              </div>
            </div>
            <div class="usage-chart-legend">
              <span class="legend-dot"></span>
              <span>{{ apiChartLegend }}</span>
            </div>
          </div>

          <div class="soft-card quota-progress-card">
            <div class="quota-progress-head">
              <div class="section-title section-tight">月度 Token 额度</div>
              <div class="quota-progress-summary">{{ formatCompactStat(apiQuotaDraft.monthlyUsedTokens) }} / {{ formatCompactStat(apiQuotaDraft.monthlyLimitTokens) }} <span>{{ apiMonthlyQuotaPct }}%</span></div>
            </div>
            <div class="quota-progress-track">
              <div class="quota-progress-fill" :style="{ width: `${apiMonthlyQuotaPct}%` }"></div>
            </div>
            <div class="quota-progress-foot">⚠ 警告线 80% ({{ formatCompactStat(Math.round(apiQuotaDraft.monthlyLimitTokens * 0.8)) }})</div>
          </div>

          <div class="soft-card api-distribution-card">
            <div class="section-title section-tight">各模型消耗分布（本月）</div>
            <div class="api-table api-usage-table">
              <div class="api-table__head">
                <span>模型</span>
                <span>消耗</span>
                <span>占比</span>
                <span>预估费用</span>
                <span>剩余额度</span>
              </div>
              <div v-for="row in apiModelUsageRows" :key="row.provider" class="api-table__row">
                <div class="api-model-cell">
                  <span class="api-model-dot" :style="{ background: row.indicator }"></span>
                  <div>
                    <div class="api-table__title">{{ row.provider }}</div>
                    <div class="api-table__sub">{{ row.sub }}</div>
                  </div>
                </div>
                <span>{{ formatCompactStat(row.tokens) }}</span>
                <div class="api-table__ratio">
                  <span class="ratio-bar"><i :style="{ width: `${row.percent}%`, background: row.indicator }"></i></span>
                  <strong>{{ row.percent }}%</strong>
                </div>
                <span class="api-table__cost">¥{{ row.costCny.toFixed(2) }}</span>
                <div class="api-table__remain">
                  <strong>{{ row.remainText }}</strong>
                  <span>约 {{ row.requests }} 次对话</span>
                </div>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="apiPanelTab === 'quota'">
          <div class="soft-card api-config-card api-switch-card">
            <div>
              <div class="section-title section-tight">启用 Token 用量限制</div>
              <div class="api-form-hint">开启后将按照以下规则限制 API 调用，防止超额消耗。</div>
            </div>
            <label class="api-switch">
              <input v-model="apiQuotaDraft.enabled" type="checkbox" />
              <span></span>
            </label>
          </div>

          <div class="soft-card api-config-card">
            <div class="quota-card-head">
              <div class="section-title section-tight">每日 Token 上限</div>
              <span class="api-state-pill on">已启用</span>
            </div>
            <div class="quota-card-input-row">
              <input v-model.number="dailyLimitM" class="api-config-input api-config-input--large" type="number" min="0.01" max="200" step="0.01" />
              <span class="quota-unit-label">M / 天</span>
            </div>
            <div class="api-form-hint">范围 0.01M ~ 200M · 当前 {{ formatTokenUnit(apiQuotaDraft.dailyLimitTokens) }}</div>
            <div class="quota-used-meta">今日已用: {{ formatCompactStat(apiQuotaDraft.dailyUsedTokens) }} / {{ formatCompactStat(apiQuotaDraft.dailyLimitTokens) }}</div>
            <div class="quota-progress-track quota-progress-track--thin">
              <div class="quota-progress-fill quota-progress-fill--green" :style="{ width: `${apiDailyQuotaPct}%` }"></div>
            </div>
          </div>

          <div class="soft-card api-config-card">
            <div class="quota-card-head">
              <div class="section-title section-tight">每月 Token 上限</div>
              <span class="api-state-pill on">已启用</span>
            </div>
            <div class="quota-card-input-row">
              <input v-model.number="monthlyLimitM" class="api-config-input api-config-input--large" type="number" min="0.1" max="1000" step="0.1" />
              <span class="quota-unit-label">M / 月</span>
            </div>
            <div class="api-form-hint">范围 0.1M ~ 1000M · 当前 {{ formatTokenUnit(apiQuotaDraft.monthlyLimitTokens) }}</div>
            <div class="quota-used-meta">本月已用: {{ formatCompactStat(apiQuotaDraft.monthlyUsedTokens) }} / {{ formatCompactStat(apiQuotaDraft.monthlyLimitTokens) }}</div>
            <div class="quota-progress-track quota-progress-track--thin">
              <div class="quota-progress-fill" :style="{ width: `${apiMonthlyQuotaPct}%` }"></div>
            </div>
          </div>

          <div class="soft-card api-config-card">
            <div class="section-title section-tight">⚠ 预警阈值</div>
            <div class="api-form-hint">当消耗达到上限百分比时触发通知。</div>
            <div class="api-choice-row">
              <button v-for="value in [60, 70, 80, 90]" :key="value" class="api-choice-pill" :class="{ on: apiQuotaDraft.alertThresholds.includes(value) }" @click="toggleQuotaThreshold(value)">{{ value }}%</button>
            </div>
            <div class="section-title section-tight api-choice-label">通知方式</div>
            <div class="api-choice-row api-choice-row--wrap">
              <label class="api-check-pill" :class="{ on: apiQuotaDraft.notifyInApp }"><input v-model="apiQuotaDraft.notifyInApp" type="checkbox" />站内通知</label>
              <label class="api-check-pill" :class="{ on: apiQuotaDraft.notifyEmail }"><input v-model="apiQuotaDraft.notifyEmail" type="checkbox" />邮件提醒</label>
              <label class="api-check-pill" :class="{ on: apiQuotaDraft.notifyWebhook }"><input v-model="apiQuotaDraft.notifyWebhook" type="checkbox" />Webhook</label>
            </div>
            <div class="quota-note-bar">当前设置：达到 {{ apiQuotaDraft.alertThresholds.join('% 或 ') }}% 时发送站内通知</div>
          </div>

          <button class="api-save-btn" @click="saveQuotaConfig()">保存配置</button>
        </template>

        <template v-else-if="apiPanelTab === 'keys'">
          <!-- 新创建 Key 提示 -->
          <div v-if="latestCreatedKey" class="kv-new-key-card">
            <div class="kv-new-key-label">🔑 新创建的明文 Key（仅显示一次，请立即保存）</div>
            <div class="kv-new-key-row">
              <input class="fi kv-new-key-input" :value="latestCreatedKey" readonly style="font-family:monospace;font-size:11.5px" />
              <button class="btn btn-g btn-xs" @click="copyText(latestCreatedKey, '已复制新创建的 API Key')">复制</button>
            </div>
          </div>

          <!-- Key 列表 -->
          <div class="kv-list">
            <div v-for="key in normalizedApiKeys" :key="key.id" class="kv-card">
              <!-- 头部：状态点 + 名称 + 标签 + 操作 -->
              <div class="kv-card-head">
                <div
                  class="kv-status-dot"
                  :class="key.statusTone === 'success' ? 'is-green' : key.statusTone === 'warning' ? 'is-amber' : 'is-red'"
                ></div>
                <span class="kv-card-name">{{ key.providerLabel }} — {{ key.groupName }}</span>
                <span
                  class="tag"
                  :class="key.statusTone === 'success' ? 't-gn' : key.statusTone === 'warning' ? 't-am' : 't-rd'"
                >{{ key.statusLabel }}</span>
                <button class="btn btn-g btn-xs" @click="copyText(key.prefix, '已复制 Key 前缀')">复制</button>
                <button class="btn btn-g btn-xs" @click="toggleApiKey(key)">{{ key.enabled ? '停用' : '启用' }}</button>
                <button class="btn btn-g btn-xs kv-del-btn" @click="deleteApiKey(key)">删除</button>
              </div>
              <!-- 密钥输入框 -->
              <div class="kv-secret-row">
                <input
                  class="fi kv-secret-input"
                  :type="visibleKeyIds.includes(key.id) ? 'text' : 'password'"
                  :value="visibleKeyIds.includes(key.id) ? key.prefix : key.maskedValue"
                  readonly
                  style="font-family:monospace;font-size:11.5px"
                />
                <button class="btn btn-g btn-xs" @click="toggleKeyVisibility(key.id)">{{ visibleKeyIds.includes(key.id) ? '🙈' : '👁' }}</button>
              </div>
              <!-- 三列数据格 -->
              <div class="kv-stats-grid">
                <div class="kv-stat">
                  <div class="kv-stat-label">本月消耗</div>
                  <div class="kv-stat-value">{{ formatCompactStat(key.used) }}</div>
                </div>
                <div class="kv-stat">
                  <div class="kv-stat-label">账户余额</div>
                  <div class="kv-stat-value" style="color:var(--green)">${{ Number(key.balanceUsd || 0).toFixed(2) }}</div>
                </div>
                <div class="kv-stat">
                  <div class="kv-stat-label">速率限制</div>
                  <div
                    class="kv-stat-value"
                    :style="{ color: key.statusTone === 'warning' ? 'var(--red)' : 'var(--tx)' }"
                  >{{ key.statusTone === 'warning' ? '达到上限' : `${key.rateLimitPerMin} req/min` }}</div>
                </div>
              </div>
              <!-- 错误提示 -->
              <div v-if="key.lastErrorMessage" class="kv-alert">⚠ {{ key.lastErrorMessage }}</div>
            </div>
          </div>

          <!-- 创建 API Key 折叠面板 -->
          <div class="kv-create-panel" :class="{ open: createKeyExpanded }">
            <!-- 面板头部 -->
            <div
              class="kv-create-header"
              @click="createKeyExpanded = !createKeyExpanded"
              @mouseover="($event.currentTarget as HTMLElement).style.background = 'var(--s3)'"
              @mouseout="($event.currentTarget as HTMLElement).style.background = 'transparent'"
            >
              <div class="kv-create-icon">🔑</div>
              <div class="kv-create-copy">
                <div class="kv-create-title">创建 API Key</div>
                <div class="kv-create-sub">支持 OpenAI / Anthropic / DeepSeek / Qwen / 自定义</div>
              </div>
              <span class="kv-create-arrow">{{ createKeyExpanded ? '▼' : '▶' }}</span>
            </div>
            <!-- 面板内容 -->
            <div v-if="createKeyExpanded" class="kv-create-body">
              <!-- 基本信息区块 -->
              <div class="kv-section-head">
                <div class="kv-section-icon" style="background:var(--bld)">🔐</div>
                <div>
                  <div class="kv-section-title">基本信息</div>
                  <div class="kv-section-sub">设置令牌的基本信息</div>
                </div>
              </div>
              <!-- 名称 -->
              <div style="margin-bottom:12px">
                <label class="kv-field-label">名称 <span style="color:var(--red)">*</span></label>
                <input v-model="createKeyForm.name" class="fi" placeholder="请输入名称" />
              </div>
              <!-- 令牌分组 -->
              <div style="margin-bottom:12px">
                <label class="kv-field-label">令牌分组</label>
                <div class="custom-select" :class="{ open: openDropdownId === 'key-group' }">
                  <div class="custom-select__trigger" @click.stop="toggleDropdown('key-group')">
                    <span :class="{ placeholder: !createKeyForm.groupName }">{{ createKeyForm.groupName || '令牌分组，默认为用户的分组' }}</span>
                    <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </div>
                  <div class="custom-select__dropdown">
                    <div v-for="opt in ['默认分组', '生产环境', '测试环境', '个人项目']" :key="opt" class="custom-select__option" :class="{ active: createKeyForm.groupName === opt }" @click.stop="selectDropdownOption('key-group', opt, v => createKeyForm.groupName = v)">{{ opt }}</div>
                  </div>
                </div>
              </div>
              <!-- 供应商 -->
              <div style="margin-bottom:12px">
                <label class="kv-field-label">供应商</label>
                <div class="custom-select" :class="{ open: openDropdownId === 'key-provider' }">
                  <div class="custom-select__trigger" @click.stop="toggleDropdown('key-provider')">
                    <span>{{ { openai: 'OpenAI', anthropic: 'Anthropic', deepseek: 'DeepSeek', qwen: 'Qwen', kapibala: '自定义' }[createKeyForm.provider] || 'OpenAI' }}</span>
                    <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  </div>
                  <div class="custom-select__dropdown">
                    <div v-for="opt in [{v:'openai',l:'OpenAI'},{v:'anthropic',l:'Anthropic'},{v:'deepseek',l:'DeepSeek'},{v:'qwen',l:'Qwen'},{v:'kapibala',l:'自定义'}]" :key="opt.v" class="custom-select__option" :class="{ active: createKeyForm.provider === opt.v }" @click.stop="selectDropdownOption('key-provider', opt.v, v => createKeyForm.provider = v)">{{ opt.l }}</div>
                  </div>
                </div>
              </div>
              <!-- 过期时间 -->
              <div style="margin-bottom:12px">
                <div class="kv-expire-head">
                  <label class="kv-field-label" style="margin-bottom:0">过期时间 <span style="color:var(--red)">*</span></label>
                  <span class="kv-expire-hint">过期时间快捷设置</span>
                </div>
                <div class="kv-expire-row">
                  <input
                    v-if="createKeyForm.expiresPreset === 'custom'"
                    v-model="createKeyForm.expiresAt"
                    class="fi"
                    type="datetime-local"
                    style="flex:1;min-width:160px;font-size:12px"
                  />
                  <input
                    v-else
                    class="fi"
                    :value="createKeyForm.expiresPreset === 'never' ? '永不过期' : createKeyForm.expiresPreset === '7d' ? '7 天' : '30 天'"
                    readonly
                    style="flex:1;min-width:160px;font-size:12px"
                  />
                  <button
                    class="btn btn-xs"
                    :class="createKeyForm.expiresPreset === 'never' ? 'btn-p' : 'btn-g'"
                    @click="createKeyForm.expiresPreset = 'never'"
                  >永不过期</button>
                  <button
                    class="btn btn-g btn-xs"
                    @click="createKeyForm.expiresPreset = '30d'"
                  >一个月</button>
                  <button
                    class="btn btn-g btn-xs"
                    @click="createKeyForm.expiresPreset = '7d'"
                  >7 天</button>
                  <button
                    class="btn btn-g btn-xs"
                    @click="createKeyForm.expiresPreset = 'custom'"
                  >自定义</button>
                </div>
              </div>
              <!-- 新建数量 -->
              <div style="margin-bottom:14px">
                <label class="kv-field-label">新建数量 <span style="color:var(--red)">*</span></label>
                <input v-model="createKeyForm.batchCount" class="fi" type="number" min="1" max="100" style="width:120px;font-size:12px" />
                <div class="kv-field-hint">批量创建时会在名称后自动添加随机后缀</div>
              </div>

              <!-- 额度设置区块 -->
              <div class="kv-section-head kv-section-head--bordered">
                <div class="kv-section-icon" style="background:var(--gd)">💳</div>
                <div>
                  <div class="kv-section-title">额度设置</div>
                  <div class="kv-section-sub">设置令牌可用额度和数量</div>
                </div>
              </div>
              <!-- 额度 -->
              <div style="margin-bottom:10px">
                <label class="kv-field-label">额度</label>
                <div class="quota-card-input-row" style="width:200px">
                  <input v-model.number="createKeyQuotaM" class="fi" type="number" min="0.01" step="0.01" style="font-size:12px" />
                  <span class="quota-unit-label">M</span>
                </div>
                <div class="kv-field-hint">当前 {{ formatTokenUnit(Number(createKeyForm.quotaTokens || 0)) }}</div>
              </div>
              <!-- 速率限制 -->
              <div style="margin-bottom:10px">
                <label class="kv-field-label">速率限制（req/min）</label>
                <input v-model="createKeyForm.rateLimitPerMin" class="fi" type="number" min="0" style="width:160px;font-size:12px" />
              </div>
              <!-- 无限额度开关 -->
              <div class="kv-unlimited-row">
                <label class="kv-field-label" style="margin:0">无限额度</label>
                <div
                  class="kv-toggle"
                  :class="{ on: createKeyForm.unlimitedQuota }"
                  @click="createKeyForm.unlimitedQuota = !createKeyForm.unlimitedQuota"
                >
                  <div class="kv-toggle-knob"></div>
                </div>
              </div>
              <div class="kv-field-hint" style="margin-bottom:14px">令牌的额度仅用于限制令牌本身的最大额度使用量，实际的使用受到账户的剩余额度限制</div>

              <!-- 提交按钮 -->
              <div class="kv-create-actions">
                <button class="btn btn-g btn-sm" @click="createKeyExpanded = false">取消</button>
                <button class="btn btn-p btn-sm" @click="createApiKey()">创建 API Key</button>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="apiPanelTab === 'routes'">
          <!-- 路由说明 -->
          <div class="rt-banner">❖ 智能路由会根据当前场景自动选择最合适的模型，也可手动固定。点击场景卡片展开详细配置。</div>
          <!-- 路由卡片列表 -->
          <div class="rt-stack">
            <div
              v-for="item in apiRouteCards"
              :key="item.id"
              class="rt-card"
              :class="{ open: apiRouteExpandedId === item.id }"
            >
              <!-- 卡片头部 -->
              <div
                class="rt-card-head"
                @click="apiRouteExpandedId = apiRouteExpandedId === item.id ? '' : item.id"
                @mouseover="($event.currentTarget as HTMLElement).style.background = 'var(--s3)'"
                @mouseout="($event.currentTarget as HTMLElement).style.background = 'transparent'"
              >
                <div class="rt-card-icon">{{ item.icon }}</div>
                <div class="rt-card-info">
                  <div class="rt-card-title">{{ item.title }}</div>
                  <div class="rt-card-sub">{{ item.description }}</div>
                </div>
                <div class="rt-card-meta">
                  <div class="rt-card-model">{{ item.modelLabel }}</div>
                  <div class="rt-card-price">{{ item.priceLabel }}</div>
                </div>
                <div class="rt-card-status">
                  <div class="rt-status-dot" :class="item.enabled ? 'is-green' : 'is-gray'"></div>
                  <span class="rt-card-arrow">{{ apiRouteExpandedId === item.id ? '▼' : '▶' }}</span>
                </div>
              </div>
              <!-- 卡片内容 -->
              <div v-if="apiRouteExpandedId === item.id" class="rt-card-body">
                <!-- 主模型 -->
                <div style="margin-bottom:10px">
                  <label class="kv-field-label">主模型</label>
                  <div class="custom-select" :class="{ open: openDropdownId === `rt-primary-${item.id}` }">
                    <div class="custom-select__trigger" @click.stop="toggleDropdown(`rt-primary-${item.id}`)">
                      <span>{{ item.primaryModel || 'DeepSeek-V3 (推荐)' }}</span>
                      <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </div>
                    <div class="custom-select__dropdown">
                      <div v-for="opt in ['DeepSeek-V3 (推荐)', 'GPT-4o-mini', 'Qwen2.5-7B', '智能自动路由']" :key="opt" class="custom-select__option" :class="{ active: item.primaryModel === opt }" @click.stop="selectDropdownOption(`rt-primary-${item.id}`, opt, v => updateRouteDraft(item.id, { primaryModel: v }))">{{ opt }}</div>
                    </div>
                  </div>
                </div>
                <!-- 备用模型 -->
                <div style="margin-bottom:10px">
                  <label class="kv-field-label">备用模型</label>
                  <div class="custom-select" :class="{ open: openDropdownId === `rt-backup-${item.id}` }">
                    <div class="custom-select__trigger" @click.stop="toggleDropdown(`rt-backup-${item.id}`)">
                      <span>{{ item.backupModel || 'GPT-4o-mini' }}</span>
                      <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </div>
                    <div class="custom-select__dropdown">
                      <div v-for="opt in ['GPT-4o-mini', 'Qwen2.5-7B', '无']" :key="opt" class="custom-select__option" :class="{ active: item.backupModel === opt }" @click.stop="selectDropdownOption(`rt-backup-${item.id}`, opt, v => updateRouteDraft(item.id, { backupModel: v }))">{{ opt }}</div>
                    </div>
                  </div>
                </div>
                <!-- 优先级 + 重试次数 -->
                <div class="rt-form-grid">
                  <div class="rt-form-cell">
                    <div class="kv-field-label">优先级</div>
                    <div class="custom-select custom-select--compact" :class="{ open: openDropdownId === `rt-priority-${item.id}` }">
                      <div class="custom-select__trigger" @click.stop="toggleDropdown(`rt-priority-${item.id}`)">
                        <span>{{ item.priority || '高' }}</span>
                        <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                      </div>
                      <div class="custom-select__dropdown">
                        <div v-for="opt in ['高', '均衡', '低成本']" :key="opt" class="custom-select__option" :class="{ active: item.priority === opt }" @click.stop="selectDropdownOption(`rt-priority-${item.id}`, opt, v => updateRouteDraft(item.id, { priority: v as '高' | '均衡' | '低成本' }))">{{ opt }}</div>
                      </div>
                    </div>
                  </div>
                  <div class="rt-form-cell">
                    <div class="kv-field-label">重试次数</div>
                    <div class="custom-select custom-select--compact" :class="{ open: openDropdownId === `rt-retry-${item.id}` }">
                      <div class="custom-select__trigger" @click.stop="toggleDropdown(`rt-retry-${item.id}`)">
                        <span>{{ item.retryCount }}</span>
                        <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                      </div>
                      <div class="custom-select__dropdown">
                        <div v-for="opt in ['0', '1', '2', '3']" :key="opt" class="custom-select__option" :class="{ active: String(item.retryCount) === opt }" @click.stop="selectDropdownOption(`rt-retry-${item.id}`, opt, v => updateRouteDraft(item.id, { retryCount: Number(v) }))">{{ opt }}</div>
                      </div>
                    </div>
                  </div>
                </div>
                <!-- 指标格 -->
                <div class="rt-metrics">
                  <div class="rt-metric">
                    <div class="rt-metric-label">今日调用</div>
                    <div class="rt-metric-value">{{ item.requestsToday }}</div>
                  </div>
                  <div class="rt-metric">
                    <div class="rt-metric-label">成功率</div>
                    <div class="rt-metric-value" style="color:var(--green)">{{ item.successLabel }}</div>
                  </div>
                  <div class="rt-metric">
                    <div class="rt-metric-label">平均延迟</div>
                    <div class="rt-metric-value">{{ item.latencyLabel }}</div>
                  </div>
                </div>
                <!-- 启用开关 -->
                <div class="rt-toggle-row">
                  <label class="kv-field-label" style="margin:0">启用该路由</label>
                  <div
                    class="kv-toggle"
                    :class="{ on: item.enabled }"
                    @click="updateRouteDraft(item.id, { enabled: !item.enabled })"
                  >
                    <div class="kv-toggle-knob"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <button class="api-save-btn" @click="saveRouteConfigs()">保存路由配置</button>
        </template>

        <template v-else>
          <div class="api-market-layout">
            <aside class="api-market-sidebar soft-card">
              <input v-model="apiMarketQuery" class="api-market-search" placeholder="搜索模型名称..." />
              <div class="api-market-filter-group">
                <div class="api-market-filter-title">供应商</div>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'all' }" @click="apiMarketProvider = 'all'">全部供应商 <span>{{ apiMarketItems.length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'openai' }" @click="apiMarketProvider = 'openai'">OpenAI <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'openai').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'anthropic' }" @click="apiMarketProvider = 'anthropic'">Anthropic <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'anthropic').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'google' }" @click="apiMarketProvider = 'google'">Google <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'google').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'deepseek' }" @click="apiMarketProvider = 'deepseek'">DeepSeek <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'deepseek').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'kimi' }" @click="apiMarketProvider = 'kimi'">Kimi <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'kimi' || String(item.provider || '').toLowerCase() === 'moonshot').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketProvider === 'qwen' }" @click="apiMarketProvider = 'qwen'">通义千问 <span>{{ apiMarketItems.filter(item => String(item.provider || '').toLowerCase() === 'qwen' || item.provider === '通义千问').length }}</span></button>
              </div>
              <div class="api-market-filter-group">
                <div class="api-market-filter-title">模型类型</div>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'all' }" @click="apiMarketModelType = 'all'">全部类型 <span>{{ apiMarketItems.length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'deepseek' }" @click="apiMarketModelType = 'deepseek'">DeepSeek <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'deepseek').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'kimi' }" @click="apiMarketModelType = 'kimi'">Kimi <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'kimi').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'openai' }" @click="apiMarketModelType = 'openai'">OpenAI <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'openai').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'anthropic' }" @click="apiMarketModelType = 'anthropic'">Anthropic <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'anthropic').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'google' }" @click="apiMarketModelType = 'google'">Google <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'google').length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketModelType === 'qwen' }" @click="apiMarketModelType = 'qwen'">通义千问 <span>{{ apiMarketItems.filter(item => String(item.modelType || '').toLowerCase() === 'qwen').length }}</span></button>
              </div>
              <div class="api-market-filter-group">
                <div class="api-market-filter-title">能力</div>
                <button class="api-filter-item" :class="{ on: apiMarketCapability === 'all' }" @click="apiMarketCapability = 'all'">全部 <span>{{ apiMarketItems.length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketCapability === '对话' }" @click="apiMarketCapability = '对话'">对话 <span>{{ apiMarketItems.filter(item => (item.capabilityTags || []).some(t => t.includes('对话'))).length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketCapability === '代码' }" @click="apiMarketCapability = '代码'">代码 <span>{{ apiMarketItems.filter(item => (item.capabilityTags || []).some(t => t.includes('代码'))).length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketCapability === '视觉' }" @click="apiMarketCapability = '视觉'">视觉 <span>{{ apiMarketItems.filter(item => (item.capabilityTags || []).some(t => t.includes('视觉'))).length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketCapability === '推理' }" @click="apiMarketCapability = '推理'">推理 <span>{{ apiMarketItems.filter(item => (item.capabilityTags || []).some(t => t.includes('推理'))).length }}</span></button>
              </div>
              <div class="api-market-filter-group">
                <div class="api-market-filter-title">计费类型</div>
                <button class="api-filter-item" :class="{ on: apiMarketBilling === 'metered' }" @click="apiMarketBilling = 'metered'">按量计费 <span>{{ apiMarketItems.length }}</span></button>
                <button class="api-filter-item" :class="{ on: apiMarketBilling === 'subscription' }" @click="apiMarketBilling = 'subscription'">包月订阅 <span>0</span></button>
              </div>
              <div class="api-market-endpoint-card">
                <div class="api-market-endpoint-title">统一 API 端点</div>
                <div class="api-market-endpoint-value" @click="copyText(apiCenter?.market?.endpoint || 'https://api.kapibala.ai/v1', '已复制 API 端点')">{{ apiCenter?.market?.endpoint || 'https://api.kapibala.ai/v1' }}</div>
                <div class="api-market-endpoint-sub">兼容 OpenAI 格式·平台收取 3% 手续费</div>
              </div>
            </aside>

            <div class="api-market-main soft-card">
              <div class="api-market-main__head">
                <div>
                  <div class="section-title section-tight">{{ apiMarketTitle }} <span class="api-market-total">共 {{ filteredApiMarketItems.length }} 个模型</span></div>
                </div>
                <button class="btn btn-g btn-xs" @click="apiMarketProvider = 'all'; apiMarketModelType = 'all'; apiMarketCapability = 'all'; apiMarketBilling = 'metered'; apiMarketQuery = ''">全部重置</button>
              </div>

              <div v-if="filteredApiMarketItems.length" class="api-market-list-stack">
                <article v-for="model in filteredApiMarketItems" :key="model.id" class="api-market-card" :class="{ open: apiSelectedModelId === model.id }">
                  <button class="api-market-model-row" @click="toggleApiMarketModel(model.id as string)">
                    <div class="api-market-model-row__left">
                      <span class="api-market-model-icon" :class="apiMarketIconClass(model.provider)">{{ apiMarketIcon(model) }}</span>
                      <div class="api-market-model-copy">
                        <div class="api-market-model-name-row">
                          <div class="api-market-model-name">{{ model.name }} <span class="api-market-model-vendor">{{ model.vendor || model.provider }}</span></div>
                          <button class="api-market-copy-btn" @click.stop="copyText(model.name, '已复制模型名称')">⎘</button>
                        </div>
                        <div class="api-market-model-tags">
                          <span v-for="tag in model.capabilityTags" :key="tag" class="api-market-tag">{{ tag }}</span>
                        </div>
                        <div class="api-market-model-desc">{{ model.description }}</div>
                      </div>
                    </div>
                    <div class="api-market-model-price">
                      <div><span>输入</span><strong>{{ model.inputPriceCny ? ('¥' + (model.inputPriceCny * (1 + (model.platformFeeRate || 0.03))).toFixed(2) + '/1M') : model.inputPriceText }}</strong></div>
                      <div><span>输出</span><strong>{{ model.outputPriceCny ? ('¥' + (model.outputPriceCny * (1 + (model.platformFeeRate || 0.03))).toFixed(2) + '/1M') : model.outputPriceText }}</strong></div>
                    </div>
                    <div class="api-market-model-rating">
                      <div class="api-market-rating-stars">{{ formatRatingStars(model.rating) }}</div>
                      <div class="api-market-rating-score">{{ model.rating.toFixed(1) }} · {{ formatCompactStat(model.ratingCount) }}</div>
                      <div class="api-market-rating-context">{{ model.contextWindow }}</div>
                    </div>
                    <span class="api-market-chevron">{{ apiSelectedModelId === model.id ? '▴' : '▾' }}</span>
                  </button>

                  <div v-if="apiSelectedModelId === model.id" class="api-market-card__detail">
                    <div class="api-market-metric-strip">
                      <div><strong>{{ model.rating.toFixed(1) }}</strong><span>MMLU</span></div>
                      <div><strong>{{ model.successRateText }}</strong><span>HumanEval</span></div>
                      <div><strong>{{ model.contextWindow }}</strong><span>上下文</span></div>
                      <div><strong>{{ model.latencyText }}</strong><span>平均延迟</span></div>
                      <div><strong>{{ model.successRateText }}</strong><span>可用率</span></div>
                      <div><strong>{{ model.maxOutputText }}</strong><span>最⼤输出</span></div>
                    </div>

                    <div class="api-market-feature-grid">
                      <div>
                        <div class="api-market-feature-title">模型参数</div>
                        <div class="api-market-kv"><span>参数量</span><strong>未公开</strong></div>
                        <div class="api-market-kv"><span>训练截止</span><strong>{{ model.trainingCutoff || '2024年4月' }}</strong></div>
                        <div class="api-market-kv"><span>支持语言</span><strong>100+ 种</strong></div>
                        <div class="api-market-kv"><span>多模态</span><strong>{{ (model.modalities || ['图像/文本']).join(' / ') }}</strong></div>
                      </div>
                      <div>
                        <div class="api-market-feature-title">调用限制</div>
                        <div class="api-market-kv"><span>RPM 上限</span><strong>{{ model.rpmLimitText || '500 req/min' }}</strong></div>
                        <div class="api-market-kv"><span>TPM 上限</span><strong>{{ model.tpmLimitText || '800K' }}</strong></div>
                        <div class="api-market-kv"><span>并发请求</span><strong>{{ model.concurrencyText || '50' }}</strong></div>
                        <div class="api-market-kv"><span>函数调用</span><strong>{{ model.featureSupportText || '✓ 支持' }}</strong></div>
                      </div>
                    </div>

                    <div class="api-market-review-box">
                      <div class="api-market-feature-title">社区评价</div>
                      <div class="api-market-review" v-if="model.communityReview">
                        <div class="api-market-review-head">
                          <span class="api-market-rating-stars">{{ formatRatingStars(model.rating) }}</span>
                          <span>{{ model.communityReview.author }} · {{ model.communityReview.ageLabel }}</span>
                        </div>
                        <p>{{ model.communityReview.content }}</p>
                      </div>
                      <div v-else class="api-market-review api-market-review--empty">暂无社区评价，欢迎成为第一个留下反馈的开发者。</div>
                      <div class="api-market-review-actions">
                        <button class="btn btn-g btn-sm" @click.stop="openApiMarketReview(model)">💬 写评价</button>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
              <div v-else class="profile-empty api-market-empty">暂无符合条件的模型</div>
            </div>
          </div>
        </template>
      </section>

      <!-- 账号安全面板 -->
      <section v-if="activePanel === 'security'" class="ppanel">
        <div class="panel-scroll">
          <div class="panel-header">
            <div class="ppanel-title">账号安全</div>
          </div>

          <!-- 修改密码（折叠 + 手机验证） -->
          <div class="soft-card">
            <div class="sec-pwd-header" @click="pwdStep === 'collapsed' ? openPwdChange() : resetPwdState()">
              <div class="sec-pwd-header-left">
                <div class="sec-card-title" style="margin-bottom:0">修改密码</div>
                <div class="sec-pwd-header-desc">{{ pwdStep === 'collapsed' ? '修改密码需要先进行手机号身份验证' : '正在修改密码...' }}</div>
              </div>
              <div class="sec-pwd-toggle-icon" :class="{ 'sec-pwd-toggle-open': pwdStep !== 'collapsed' }">▸</div>
            </div>

            <!-- Step 1: 手机验证 -->
            <div v-if="pwdStep === 'verify'" class="sec-pwd-body">
              <div class="sec-phone-hint">验证码已发送至 {{ pwdPhoneMasked || '您的手机' }}，请输入验证码确认身份。</div>
              <div class="sec-form-row">
                <label class="sec-label">验证码</label>
                <div class="sec-code-row">
                  <input class="fi sec-code-input" v-model="pwdVerifyCode" placeholder="6 位验证码" maxlength="6" />
                  <button class="btn btn-g btn-sm sec-code-btn" :disabled="pwdVerifySending || pwdVerifyCountdown > 0" @click="sendPwdVerifyCode">
                    {{ pwdVerifyCountdown > 0 ? `${pwdVerifyCountdown}s` : (pwdVerifySending ? '发送中...' : '重新发送') }}
                  </button>
                </div>
              </div>
              <div class="sec-phone-actions">
                <button class="btn btn-p btn-sm" :disabled="pwdVerifyConfirming" @click="confirmPwdVerify">
                  {{ pwdVerifyConfirming ? '验证中...' : '确认验证' }}
                </button>
                <button class="btn btn-g btn-sm" @click="resetPwdState">取消</button>
              </div>
            </div>

            <!-- Step 2: 修改密码表单 -->
            <div v-if="pwdStep === 'form'" class="sec-pwd-body">
              <div class="sec-pwd-verified-badge">✅ 身份已验证</div>
              <div class="sec-form-row">
                <label class="sec-label">当前密码</label>
                <input class="fi" type="password" v-model="pwdForm.oldPassword" placeholder="无密码可留空，直接设置新密码" />
              </div>
              <div class="sec-form-row">
                <label class="sec-label">新密码</label>
                <input class="fi" type="password" v-model="pwdForm.newPassword" placeholder="至少 8 位，包含字母和数字" />
              </div>
              <div class="sec-form-row">
                <label class="sec-label">确认新密码</label>
                <input class="fi" type="password" v-model="pwdForm.confirmPassword" placeholder="再次输入新密码" />
              </div>
              <div v-if="pwdForm.newPassword" class="sec-strength-row">
                <span class="sec-strength-label">密码强度</span>
                <div class="sec-strength-bar">
                  <div class="sec-strength-fill" :class="'strength-' + passwordStrengthPwd.level" :style="{ width: passwordStrengthPwd.width }"></div>
                </div>
                <span class="sec-strength-text" :class="'text-' + passwordStrengthPwd.level">{{ passwordStrengthPwd.label }}</span>
              </div>
              <div class="sec-form-row">
                <label class="sec-label">手机验证码（提交时需要）</label>
                <div class="sec-code-row">
                  <input class="fi sec-code-input" v-model="pwdForm.verifyCode" placeholder="6 位验证码" maxlength="6" />
                  <button class="btn btn-g btn-sm sec-code-btn" :disabled="pwdVerifySending || pwdVerifyCountdown > 0" @click="sendPwdVerifyCode">
                    {{ pwdVerifyCountdown > 0 ? `${pwdVerifyCountdown}s` : (pwdVerifySending ? '发送中...' : '发送验证码') }}
                  </button>
                </div>
              </div>
              <div class="sec-phone-actions">
                <button class="btn btn-p btn-sm" :disabled="pwdSaving" @click="changePassword">
                  {{ pwdSaving ? '修改中...' : '确认修改' }}
                </button>
                <button class="btn btn-g btn-sm" @click="resetPwdState">取消</button>
              </div>
            </div>
          </div>

          <!-- 手机号绑定 -->
          <div class="soft-card">
            <div class="sec-card-title">手机号绑定</div>
            <!-- 已绑定状态 -->
            <div v-if="auth.user?.phone && phoneBindMode === 'idle'" class="sec-binding-item">
              <div class="sec-binding-icon" style="background:linear-gradient(135deg,#22c55e,#16a34a)">📱</div>
              <div class="sec-binding-info">
                <div class="sec-binding-name">已绑定手机号</div>
                <div class="sec-binding-desc">{{ auth.user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') }}</div>
              </div>
              <button class="btn btn-g btn-sm" @click="phoneBindMode = 'editing'">换绑</button>
            </div>
            <!-- 未绑定状态 -->
            <div v-else-if="!auth.user?.phone && phoneBindMode === 'idle'" class="sec-phone-unbound">
              <div class="sec-binding-item">
                <div class="sec-binding-icon" style="background:linear-gradient(135deg,#ef8f6b,#d97706)">📱</div>
                <div class="sec-binding-info">
                  <div class="sec-binding-name">未绑定手机号</div>
                  <div class="sec-binding-desc">绑定手机号后可用于提现、身份验证和账号找回</div>
                </div>
                <button class="btn btn-p btn-sm" @click="phoneBindMode = 'editing'">立即绑定</button>
              </div>
            </div>
            <!-- 绑定/换绑表单 -->
            <div v-if="phoneBindMode === 'editing'" class="sec-phone-form">
              <div v-if="auth.user?.phone" class="sec-phone-hint">当前绑定：{{ auth.user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') }}，换绑后原手机号将解除绑定。</div>
              <div class="sec-form-row">
                <label class="sec-label">新手机号</label>
                <input class="fi" v-model="phoneBindForm.phone" placeholder="请输入 11 位手机号" maxlength="11" type="tel" />
              </div>
              <div class="sec-form-row">
                <label class="sec-label">验证码</label>
                <div class="sec-code-row">
                  <input class="fi sec-code-input" v-model="phoneBindForm.code" placeholder="6 位验证码" maxlength="6" />
                  <button class="btn btn-g btn-sm sec-code-btn" :disabled="phoneBindSending || phoneBindCountdown > 0" @click="sendPhoneBindCode">
                    {{ phoneBindCountdown > 0 ? `${phoneBindCountdown}s` : (phoneBindSending ? '发送中...' : '发送验证码') }}
                  </button>
                </div>
              </div>
              <div class="sec-phone-actions">
                <button class="btn btn-p btn-sm" :disabled="phoneBindVerifying" @click="confirmBindPhone">
                  {{ phoneBindVerifying ? '验证中...' : '确认绑定' }}
                </button>
                <button class="btn btn-g btn-sm" @click="cancelPhoneBind">取消</button>
              </div>
            </div>
          </div>

          <!-- 两步验证 -->
          <div class="soft-card">
            <div class="sec-card-title">安全验证</div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">启用两步验证</div>
                <div class="sec-toggle-sub">登录时需要额外验证，大幅提升账号安全性</div>
              </div>
              <div class="kv-toggle" :class="{ on: securityForm.twoFactor }" @click="securityForm.twoFactor = !securityForm.twoFactor; ui.toast(securityForm.twoFactor ? '两步验证已开启' : '两步验证已关闭')">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">异地登录提醒</div>
                <div class="sec-toggle-sub">检测到异地登录时发送邮件提醒</div>
              </div>
              <div class="kv-toggle" :class="{ on: securityForm.loginAlert }" @click="securityForm.loginAlert = !securityForm.loginAlert">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
          </div>

          <!-- 登录设备 -->
          <div class="soft-card">
            <div class="sec-card-title">登录设备</div>
            <div class="sec-device-item">
              <div class="sec-device-icon">💻</div>
              <div class="sec-device-info">
                <div class="sec-device-name">Chrome · macOS</div>
                <div class="sec-device-meta">当前设备 · 上海 · 刚刚</div>
              </div>
              <span class="sec-badge sec-badge-current">当前</span>
            </div>
            <div class="sec-device-item">
              <div class="sec-device-icon">📱</div>
              <div class="sec-device-info">
                <div class="sec-device-name">Safari · iOS 17</div>
                <div class="sec-device-meta">北京 · 2天前</div>
              </div>
              <button class="btn btn-rd btn-xs" @click="ui.toast('已强制下线该设备')">下线</button>
            </div>
            <button class="btn btn-rd btn-sm" style="margin-top:10px" @click="ui.toast('已退出所有其他设备')">退出所有其他设备</button>
          </div>

          <!-- 第三方绑定 -->
          <div class="soft-card">
            <div class="sec-card-title">第三方账号绑定</div>
            <div class="sec-binding-item">
              <div class="sec-binding-icon" style="background:#07c160">💬</div>
              <div class="sec-binding-info">
                <div class="sec-binding-name">微信</div>
                <div class="sec-binding-desc">{{ bindings.wechat ? '已绑定' : '未绑定，绑定后可使用微信快速登录' }}</div>
              </div>
              <button class="btn btn-sm" :class="bindings.wechat ? 'btn-rd' : 'btn-g'" @click="toggleBinding('wechat')">{{ bindings.wechat ? '解绑' : '绑定' }}</button>
            </div>
            <div class="sec-binding-sep"></div>
            <div class="sec-binding-item">
              <div class="sec-binding-icon" style="background:#12b7f5">🐧</div>
              <div class="sec-binding-info">
                <div class="sec-binding-name">QQ</div>
                <div class="sec-binding-desc">{{ bindings.qq ? '已绑定' : '未绑定，绑定后可使用 QQ 快速登录' }}</div>
              </div>
              <button class="btn btn-sm" :class="bindings.qq ? 'btn-rd' : 'btn-g'" @click="toggleBinding('qq')">{{ bindings.qq ? '解绑' : '绑定' }}</button>
            </div>
            <div class="sec-binding-sep"></div>
            <div class="sec-binding-item">
              <div class="sec-binding-icon" style="background:#24292e">🐙</div>
              <div class="sec-binding-info">
                <div class="sec-binding-name">GitHub</div>
                <div class="sec-binding-desc">{{ bindings.github ? '已绑定 · @kapibala_dev' : '未绑定，绑定后可使用 GitHub 快速登录' }}</div>
              </div>
              <button class="btn btn-sm" :class="bindings.github ? 'btn-rd' : 'btn-g'" @click="toggleBinding('github')">{{ bindings.github ? '解绑' : '绑定' }}</button>
            </div>
            <div class="sec-binding-sep"></div>
            <div class="sec-binding-item">
              <div class="sec-binding-icon" style="background:#4285f4">🔍</div>
              <div class="sec-binding-info">
                <div class="sec-binding-name">Google</div>
                <div class="sec-binding-desc">{{ bindings.google ? '已绑定' : '未绑定，绑定后可使用 Google 快速登录' }}</div>
              </div>
              <button class="btn btn-sm" :class="bindings.google ? 'btn-rd' : 'btn-g'" @click="toggleBinding('google')">{{ bindings.google ? '解绑' : '绑定' }}</button>
            </div>
            <div class="sec-binding-note">
              <p>• 绑定第三方账号后，可以使用该账号直接登录</p>
              <p>• 解绑后，如果你没有设置密码，将无法通过该方式登录</p>
              <p>• 每个第三方账号只能绑定一个 kapibala 账号</p>
            </div>
          </div>

          <!-- 危险操作 -->
          <div class="soft-card sec-danger-card">
            <div class="sec-card-title" style="color:var(--red)">危险操作</div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">注销账号</div>
                <div class="sec-toggle-sub">永久删除你的账号和所有数据，此操作不可撤销</div>
              </div>
              <button class="btn btn-rd btn-sm" @click="ui.toast('请联系客服进行账号注销')">注销账号</button>
            </div>
          </div>
        </div>
      </section>

      <!-- 隐私设置面板 -->
      <section v-if="activePanel === 'privacy'" class="ppanel">
        <div class="panel-scroll">
          <div class="panel-header">
            <div class="ppanel-title">隐私设置</div>
          </div>

          <!-- 个人资料可见性 -->
          <div class="soft-card">
            <div class="sec-card-title">个人资料可见性</div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">公开个人主页</div>
                <div class="sec-toggle-sub">允许所有人查看你的个人主页</div>
              </div>
              <div class="kv-toggle" :class="{ on: privacySettings.profilePublic }" @click="privacySettings.profilePublic = !privacySettings.profilePublic">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">显示邮箱</div>
                <div class="sec-toggle-sub">在个人主页上显示你的邮箱地址</div>
              </div>
              <div class="kv-toggle" :class="{ on: privacySettings.showEmail }" @click="privacySettings.showEmail = !privacySettings.showEmail">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">显示关注列表</div>
                <div class="sec-toggle-sub">允许他人查看你的关注和粉丝列表</div>
              </div>
              <div class="kv-toggle" :class="{ on: privacySettings.showFollowing }" @click="privacySettings.showFollowing = !privacySettings.showFollowing">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">搜索可见</div>
                <div class="sec-toggle-sub">允许通过搜索找到你的账号</div>
              </div>
              <div class="kv-toggle" :class="{ on: privacySettings.searchable }" @click="privacySettings.searchable = !privacySettings.searchable">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
          </div>

          <!-- 互动权限 -->
          <div class="soft-card">
            <div class="sec-card-title">互动权限</div>
            <div class="sec-form-row">
              <label class="sec-label">谁可以给我发私信</label>
              <div class="sec-radio-group">
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="all" /><span>所有人</span></label>
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="following" /><span>仅关注的人</span></label>
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="none" /><span>关闭私信</span></label>
              </div>
            </div>
            <div class="sec-form-row" style="margin-top:12px">
              <label class="sec-label">谁可以评论我的内容</label>
              <div class="sec-radio-group">
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="all" /><span>所有人</span></label>
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="following" /><span>仅关注的人</span></label>
                <label class="sec-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="none" /><span>关闭评论</span></label>
              </div>
            </div>
          </div>

          <!-- 数据与分析 -->
          <div class="soft-card">
            <div class="sec-card-title">数据与分析</div>
            <div class="sec-toggle-row">
              <div>
                <div class="sec-toggle-main">允许数据分析</div>
                <div class="sec-toggle-sub">帮助我们改善产品体验（匿名数据）</div>
              </div>
              <div class="kv-toggle" :class="{ on: privacySettings.dataAnalytics }" @click="privacySettings.dataAnalytics = !privacySettings.dataAnalytics">
                <div class="kv-toggle-knob"></div>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;margin-top:4px">
            <button class="btn btn-p btn-sm" @click="ui.toast('隐私设置已保存', 'success')">保存设置</button>
          </div>
        </div>
      </section>


    </div>

    <!-- ── 专栏详情弹窗 ── -->
    <div v-if="columnDetailId" class="modal-overlay" @click.self="closeColumnDetail()">
      <div class="modal-box column-detail-modal">
        <div class="modal-header">
          <div class="modal-title">📚 专栏管理</div>
          <div class="modal-header-actions">
            <button class="btn btn-p btn-sm" @click="openAddToColumn(columnDetailId!)">➕ 添加内容</button>
            <button class="modal-close" @click="closeColumnDetail()">&#x2715;</button>
          </div>
        </div>
        <div v-if="columnDetailData" class="column-detail-meta">
          <div class="column-detail-title">{{ columnDetailData.title }}</div>
          <div class="column-detail-desc" v-if="columnDetailData.description">{{ columnDetailData.description }}</div>
          <div class="column-detail-stats">
            <span>👥 {{ columnDetailData.subscribersCount || 0 }} 订阅</span>
            <span>📝 {{ columnDetailData.postsCount || 0 }} 内容</span>
            <span v-if="columnDetailData.pricing === 'paid'">💰 付费专栏</span>
            <span v-else>🔓 免费</span>
          </div>
        </div>
        <div v-if="columnDetailLoading" class="column-detail-loading">加载中…</div>
        <div v-else-if="!columnDetailPosts.length" class="column-detail-empty">
          <div class="column-empty-icon">📬</div>
          <div class="column-empty-text">专栏暂无内容</div>
          <div class="column-empty-hint">点击《添加内容》将已发布的帖子或视频加入专栏</div>
          <button class="btn btn-p btn-sm" style="margin-top:12px" @click="openAddToColumn(columnDetailId!)">添加内容</button>
        </div>
        <div v-else class="column-detail-list">
          <div v-for="post in columnDetailPosts" :key="post.id" class="column-detail-item">
            <div class="column-detail-item-icon">{{ post.kind === 'video' ? '🎥' : '📄' }}</div>
            <div class="column-detail-item-info">
              <div class="column-detail-item-title">{{ post.title }}</div>
              <div class="column-detail-item-meta" v-if="post.createdAt">{{ new Date(post.createdAt).toLocaleDateString() }}</div>
            </div>
            <button class="btn btn-g btn-xs" @click="openProfileRef(post.kind === 'video' ? `/videos/${post.id}` : `/post/${post.id}`)">查看</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 添加内容到专栏弹窗 ── -->
    <div v-if="showAddToColumnModal" class="modal-overlay" @click.self="closeAddToColumn()">
      <div class="modal-box add-to-column-modal">
        <div class="modal-header">
          <div class="modal-title">添加内容到专栏</div>
          <button class="modal-close" @click="closeAddToColumn()">&#x2715;</button>
        </div>
        <!-- Tab 切换 -->
        <div class="col-tabs">
          <div class="col-tab" :class="{ on: addToColumnTab === 'posts' }" @click="addToColumnTab = 'posts'">
            📝 帖子 <span class="col-tab-count" v-if="addToColumnTab === 'posts' && addToColumnSelected.length">{{ addToColumnSelected.length }}</span>
          </div>
          <div class="col-tab" :class="{ on: addToColumnTab === 'videos' }" @click="addToColumnTab = 'videos'">
            🎥 视频 <span class="col-tab-count" v-if="addToColumnTab === 'videos' && addToColumnSelected.length">{{ addToColumnSelected.length }}</span>
          </div>
        </div>
        <!-- 搜索框 -->
        <div class="cpk-search-wrap">
          <input class="cpk-search" v-model="addToColumnSearch" placeholder="搜索标题…" />
        </div>
        <!-- 内容列表 -->
        <div class="col-list" v-if="addToColumnLoading">
          <div class="col-list-empty">加载中…</div>
        </div>
        <div class="col-list" v-else-if="addToColumnTab === 'posts'">
          <div v-if="!filteredAddToColumnPosts.length" class="col-list-empty">暂无已发布的帖子</div>
          <div
            v-for="p in filteredAddToColumnPosts" :key="p.id"
            class="col-item" :class="{ selected: addToColumnSelected.includes(p.id) }"
            @click="toggleAddToColumnItem(p.id)"
          >
            <div class="col-item-check">
              <div class="col-checkbox" :class="{ on: addToColumnSelected.includes(p.id) }">
                <svg v-if="addToColumnSelected.includes(p.id)" width="10" height="10" viewBox="0 0 10 10"><path d="M2 5l2.5 2.5L8 3" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
            </div>
            <div class="col-item-info">
              <div class="col-item-title">{{ p.title }}</div>
              <div class="col-item-date" v-if="p.createdAt">{{ new Date(p.createdAt).toLocaleDateString() }}</div>
            </div>
          </div>
        </div>
        <div class="col-list" v-else>
          <div v-if="!filteredAddToColumnVideos.length" class="col-list-empty">暂无已发布的视频</div>
          <div
            v-for="v in filteredAddToColumnVideos" :key="v.id"
            class="col-item" :class="{ selected: addToColumnSelected.includes(v.id) }"
            @click="toggleAddToColumnItem(v.id)"
          >
            <div class="col-item-check">
              <div class="col-checkbox" :class="{ on: addToColumnSelected.includes(v.id) }">
                <svg v-if="addToColumnSelected.includes(v.id)" width="10" height="10" viewBox="0 0 10 10"><path d="M2 5l2.5 2.5L8 3" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
            </div>
            <div class="col-item-info">
              <div class="col-item-title">{{ v.title }}</div>
              <div class="col-item-date" v-if="v.createdAt">{{ new Date(v.createdAt).toLocaleDateString() }}</div>
            </div>
          </div>
        </div>
        <!-- 已选提示 -->
        <div v-if="addToColumnSelected.length > 0" class="add-to-col-selected-hint">
          已选择 {{ addToColumnSelected.length }} 个{{ addToColumnTab === 'posts' ? '帖子' : '视频' }}
        </div>
        <!-- 操作按钮 -->
        <div class="form-actions">
          <button class="btn btn-g btn-sm" @click="closeAddToColumn()">取消</button>
          <button
            class="btn btn-p btn-sm"
            :disabled="!addToColumnSelected.length || addToColumnSubmitting"
            @click="submitAddToColumn()"
          >{{ addToColumnSubmitting ? '添加中…' : `确认添加 (${addToColumnSelected.length})` }}</button>
        </div>
      </div>
    </div>

    <div v-if="showWalletModal" class="modal-overlay" @click.self="showWalletModal = false">
      <div class="modal-box wallet-modal-box">
        <button class="modal-close" @click="showWalletModal = false">✕</button>
        <div v-if="walletModalMode === 'recharge'">
          <div class="modal-title">充值</div>
          <div class="modal-sub">选择充值金额</div>
          <div class="amount-grid">
            <button
              v-for="amt in ['10', '30', '50', '100', '200', '500']"
              :key="amt"
              class="wm-amt"
              :class="{ on: rechargeAmt === amt && !rechargeCustom }"
              @click="rechargeAmt = amt; rechargeCustom = ''"
            >
              ¥{{ amt }}
            </button>
          </div>
          <div class="modal-sub">或自定义金额</div>
          <input v-model="rechargeCustom" class="fi" type="number" min="1" placeholder="输入金额（元）" />
          <div class="modal-sub">支付方式</div>
          <div class="pay-grid">
            <div class="wm-pay" :class="{ on: payMethod === 'alipay' }" @click="payMethod = 'alipay'">🟦 支付宝</div>
            <div class="wm-pay" :class="{ on: payMethod === 'wechat' }" @click="payMethod = 'wechat'">💚 微信支付</div>
          </div>
          <button class="btn btn-p btn-sm modal-submit" @click="confirmRecharge()">确认充值</button>
        </div>
        <div v-else>
          <!-- 提现步骤指示器 -->
          <div class="withdraw-steps">
            <div class="ws-item" :class="{ on: withdrawStep === 'check' || withdrawStep === 'verify', done: hasVerifiedIdentity }">
              <div class="ws-dot">{{ hasVerifiedIdentity ? '✓' : '1' }}</div>
              <div class="ws-label">身份验证</div>
            </div>
            <div class="ws-line" :class="{ done: hasVerifiedIdentity }"></div>
            <div class="ws-item" :class="{ on: withdrawStep === 'bind-card', done: activeBankAccounts.length > 0 }">
              <div class="ws-dot">{{ activeBankAccounts.length > 0 ? '✓' : '2' }}</div>
              <div class="ws-label">绑定银行卡</div>
            </div>
            <div class="ws-line" :class="{ done: activeBankAccounts.length > 0 }"></div>
            <div class="ws-item" :class="{ on: withdrawStep === 'withdraw' }">
              <div class="ws-dot">3</div>
              <div class="ws-label">确认提现</div>
            </div>
          </div>

          <!-- Step: 手机号未绑定 -->
          <div v-if="withdrawStep === 'check'" class="withdraw-step-body">
            <div class="modal-title">绑定手机号</div>
            <div class="ws-notice ws-notice-warn">
              <span>⚠️</span>
              <span>提现前需要绑定手机号，请在账号安全设置中完成手机号绑定后再进行提现。</span>
            </div>
            <div class="modal-hint">银行卡的预留手机号必须与账号绑定的手机号一致。</div>
            <button class="btn btn-p btn-sm modal-submit" @click="activePanel = 'security'; showWalletModal = false">前往账号安全</button>
          </div>

          <!-- Step: 实名认证 -->
          <div v-else-if="withdrawStep === 'verify'" class="withdraw-step-body">
            <div class="modal-title">实名认证</div>
            <div v-if="verificationRejected" class="ws-notice ws-notice-warn">
              <span>⚠️</span>
              <span>上次审核未通过<span v-if="walletVerification?.rejectReason">：{{ walletVerification.rejectReason }}</span>，请重新提交。</span>
            </div>
            <div class="fl">真实姓名</div>
            <input v-model="verifyForm.realName" class="fi" placeholder="请输入身份证上的姓名" maxlength="30" />
            <div class="fl">身份证号码</div>
            <input v-model="verifyForm.idNumber" class="fi" placeholder="18位身份证号码" maxlength="18" />
            <div class="modal-hint" style="margin-top:8px">您的身份信息将加密存储，仅用于提现身份核验。</div>
            <button class="btn btn-p btn-sm modal-submit" :disabled="verifySubmitting" @click="submitVerification()">
              {{ verifySubmitting ? '提交中...' : '提交认证' }}
            </button>
          </div>

          <!-- Step: 绑定银行卡 -->
          <div v-else-if="withdrawStep === 'bind-card'" class="withdraw-step-body">
            <div class="modal-title">绑定银行卡</div>
            <div v-if="verificationPending && !hasVerifiedIdentity" class="ws-notice ws-notice-info">
              <span>⏳</span>
              <span>实名认证审核中，您可以先绑定银行卡，审核通过后即可提现。</span>
            </div>
            <div v-if="hasPendingCards" class="ws-notice ws-notice-info">
              <span>⏳</span>
              <span>您已有银行卡待审核，审核通过后即可用于提现。您也可以继续添加新卡。</span>
            </div>
            <div class="fl">开户银行</div>
            <div class="custom-select" :class="{ open: openDropdownId === 'bind-bank' }">
              <div class="custom-select__trigger" @click.stop="toggleDropdown('bind-bank')">
                <span :class="{ placeholder: !bindCardForm.bankName }">{{ bindCardForm.bankName || '请选择开户银行' }}</span>
                <svg class="custom-select__arrow" width="10" height="10" viewBox="0 0 10 10"><path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
              <div class="custom-select__dropdown custom-select__dropdown--scrollable">
                <div v-for="bank in commonBanks" :key="bank" class="custom-select__option" :class="{ active: bindCardForm.bankName === bank }" @click.stop="selectDropdownOption('bind-bank', bank, v => bindCardForm.bankName = v)">{{ bank }}</div>
              </div>
            </div>
            <div class="fl">银行卡号</div>
            <input v-model="bindCardForm.cardNumber" class="fi" placeholder="请输入银行卡号" maxlength="23" />
            <div class="fl">持卡人姓名</div>
            <input class="fi" :value="walletVerification?.realName || verifyForm.realName" disabled />
            <div class="fl">银行预留手机号</div>
            <input v-model="bindCardForm.phoneReserved" class="fi" placeholder="必须与账号绑定手机号一致" maxlength="11" />
            <div class="modal-hint" style="margin-top:6px">银行预留手机号必须与您账号绑定的手机号 <strong>{{ auth.user?.phone ? auth.user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '' }}</strong> 一致。</div>
            <button class="btn btn-p btn-sm modal-submit" :disabled="bindCardSubmitting" @click="submitBindCard()">
              {{ bindCardSubmitting ? '提交中...' : '提交绑卡' }}
            </button>
            <button v-if="activeBankAccounts.length" class="btn btn-g btn-sm modal-submit" style="margin-top:6px" @click="withdrawStep = 'withdraw'">跳过，使用已有银行卡提现</button>
          </div>

          <!-- Step: 确认提现 -->
          <div v-else class="withdraw-step-body">
            <div class="modal-title">确认提现</div>
            <div class="soft-card inline-wallet-card">可提现余额：<strong>{{ formatMoney(balance - frozenBalance) }}</strong></div>
            <div class="fl">提现金额（元）</div>
            <input v-model="withdrawAmt" class="fi" type="number" placeholder="最低提现 ¥10" min="10" />
            <div class="withdraw-quick-amounts">
              <button v-for="q in ['50', '100', '200', '500']" :key="q" class="wm-amt" :class="{ on: withdrawAmt === q }" @click="withdrawAmt = q">¥{{ q }}</button>
              <button class="wm-amt" :class="{ on: withdrawAmt === String(Math.floor(balance - frozenBalance)) && Number(withdrawAmt) >= 10 }" @click="withdrawAmt = String(Math.max(0, Math.floor(balance - frozenBalance)))">全部</button>
            </div>
            <div class="fl">提现到银行卡</div>
            <div v-if="activeBankAccounts.length" class="pay-grid" style="margin-bottom:8px">
              <div
                v-for="card in activeBankAccounts"
                :key="card.id"
                class="wm-pay wm-bank-card"
                :class="{ on: withdrawAccount === card.id }"
                @click="withdrawAccount = card.id"
              >
                <div class="wm-bank-name">{{ card.bankName }}</div>
                <div class="wm-bank-info">{{ card.cardMasked }}<span v-if="card.isDefault" class="wm-bank-default">默认</span></div>
              </div>
            </div>
            <div v-else class="ws-notice ws-notice-warn" style="margin-bottom:8px">
              <span>⚠️</span>
              <span>没有可用的银行卡，<a style="color:var(--al);cursor:pointer" @click="withdrawStep = 'bind-card'">去绑卡</a></span>
            </div>
            <div v-if="selectedBankAccount" class="ws-notice ws-notice-info" style="margin-bottom:8px">
              <span>🏦</span>
              <span>到账银行卡：{{ selectedBankAccount.bankName }} {{ selectedBankAccount.cardMasked }}</span>
            </div>
            <div class="modal-hint">提现申请提交后，预计 1-3 个工作日到账。平台将收取 0.1% 手续费（最低 ¥0.10）。</div>
            <button class="btn btn-p btn-sm modal-submit" :disabled="withdrawSubmitting || !withdrawAccount" @click="confirmWithdraw()">
              {{ withdrawSubmitting ? '提交中...' : '确认提现' }}
            </button>
            <button class="btn btn-g btn-sm modal-submit" style="margin-top:6px" @click="withdrawStep = 'bind-card'">添加新银行卡</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showApiAccessModal" class="modal-overlay" @click.self="showApiAccessModal = false">
      <div class="modal-box api-access-modal-box">
        <div class="modal-hd">
          <span>API 接入示例</span>
          <button class="modal-close" @click="showApiAccessModal = false">✕</button>
        </div>
        <div class="api-endpoint-box api-endpoint-box--modal">
          <div>
            <div class="endpoint-label">Base URL</div>
            <div class="endpoint-value">https://api.kapibala.ai/v1</div>
          </div>
          <button class="btn btn-g btn-xs" @click="copyText('https://api.kapibala.ai/v1', '已复制 API 端点')">复制</button>
        </div>
        <div class="seg-tabs wrap-gap api-code-tabs">
          <button class="btn btn-sm" :class="codeTab === 'python' ? 'btn-p' : 'btn-g'" @click="codeTab = 'python'">Python</button>
          <button class="btn btn-sm" :class="codeTab === 'js' ? 'btn-p' : 'btn-g'" @click="codeTab = 'js'">JavaScript</button>
          <button class="btn btn-sm" :class="codeTab === 'curl' ? 'btn-p' : 'btn-g'" @click="codeTab = 'curl'">cURL</button>
        </div>
        <div class="code-box api-code-box">
          <pre>{{ codeSamples[codeTab] }}</pre>
          <button class="btn btn-g btn-xs code-copy-btn" @click="copyText(codeSamples[codeTab], '已复制示例代码')">复制代码</button>
        </div>
      </div>
    </div>


  <!-- 背景图裁剪弹窗（全局 Teleport）-->
  <!-- 背景图裁剪弹窗 -->
  <Teleport to="body">
    <Transition name="cover-cropper">
      <div v-if="showCoverCropper" class="cover-cropper-overlay" @click.self="cancelCrop">
        <div class="cover-cropper-modal">
          <div class="cover-cropper-hd">
            <span class="cover-cropper-title">🖼️ 裁剪背景图</span>
            <span class="cover-cropper-hint">拖动裁剪框移动位置，拖动角落调整大小</span>
          </div>
          <div class="cover-cropper-canvas-wrap">
            <canvas
              ref="cropperCanvas"
              class="cover-cropper-canvas"
              @mousedown="onCropMouseDown"
              @mousemove="onCropMouseMove"
              @mouseup="onCropMouseUp"
              @mouseleave="onCropMouseUp"
            ></canvas>
          </div>
          <div class="cover-cropper-actions">
            <button class="btn btn-g btn-sm" @click="cancelCrop">取消</button>
            <button class="btn btn-p btn-sm" @click="confirmCrop">✓ 确认裁剪</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 背景设置菜单（fixed 定位，避免 overflow:hidden 裁剪）-->
  <Teleport to="body">
    <Transition name="cover-menu">
      <div
        v-if="coverMenuVisible"
        class="cover-setting-wrap-fixed"
        :style="{ top: coverMenuStyle.top, right: coverMenuStyle.right }"
        @click.stop
      >
        <!-- 系统配色 -->
        <div class="cover-menu-section">
          <div class="cover-menu-label">系统配色</div>
          <div class="cover-color-grid">
            <button
              v-for="(color, i) in PRESET_COVER_COLORS"
              :key="i"
              class="cover-color-swatch"
              :class="{ active: (coverPreview || auth.user?.coverImage) === `gradient:${color}` }"
              :style="{ background: color }"
              :title="`配色 ${i + 1}`"
              @click="applyPresetColor(color); closeCoverMenu()"
            />
          </div>
        </div>
        <!-- 上传图片 -->
        <div class="cover-menu-section">
          <label class="cover-menu-upload">
            🖼️ 上传自定义图片
            <input type="file" accept="image/*" class="hidden-input" @change="(e) => { openCoverCropper(e); closeCoverMenu() }" />
          </label>
        </div>
      </div>
    </Transition>
  </Teleport>
  </div>
</template>

<style scoped>
.profile-page {
  flex-direction: row;
  overflow: hidden;
}

.pnav {
  width: 190px;
  min-width: 190px;
  background: var(--s1);
  border-right: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  flex-shrink: 0;
  padding-bottom: 12px;
}

.pnav-user {
  padding: 14px 10px 16px;
  border-bottom: 0.5px solid var(--bd);
  margin-bottom: 5px;
  text-align: center;
}

.pnav-avatar {
  margin: 0 auto 8px;
  font-size: 22px;
}

.pnav-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tx);
}

.pnav-sub {
  font-size: 10px;
  color: var(--tx3);
  margin-top: 2px;
}

.pnavi {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  margin: 1px 6px;
  border-radius: 7px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
  position: relative;
}

.pnavi:hover {
  background: var(--s2);
  color: var(--tx);
}

.pnavi.on {
  background: var(--ad);
  color: var(--al);
}

.pnavi-danger {
  color: var(--red);
}

.pnavico {
  font-size: 13px;
  width: 18px;
  text-align: center;
  flex-shrink: 0;
}

.pnav-badge {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  background: var(--red);
  color: #fff;
  border-radius: 999px;
  font-size: 9px;
  padding: 1px 5px;
  min-width: 16px;
  text-align: center;
}

.pnav-spacer {
  flex: 1;
}

.pmain {
  flex: 1;
  min-width: 0;
  display: flex;
  overflow: hidden;
  background: var(--bg);
}

.ppanel {
  flex: 1;
  min-width: 0;
  background: var(--bg);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.panel-scroll {
  overflow-y: auto;
  padding: 20px 24px;
}

.ppanel-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  flex-shrink: 0;
}

.panel-header.compact-head {
  margin-top: 2px;
}

.panel-header-actions {
  display: flex;
  gap: 8px;
}

.profile-cover {
  height: 160px;
  background: linear-gradient(135deg, #1a1200, #2a1c00, #1a0e1a);
  border-radius: 10px 10px 0 0;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

.profile-cover-edit {
  height: 140px;
  background: linear-gradient(135deg, #1a1200, #2a1c00, #1a0e1a);
  border-radius: 10px 10px 0 0;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
  margin-bottom: 0;
}

/* 背景设置悬浮菜单 */
.cover-setting-wrap {
  position: absolute;
  bottom: 10px;
  right: 12px;
}
.cover-setting-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: rgba(255, 255, 255, 0.9);
  font-size: 16px;
  cursor: pointer;
  transition: background 0.2s, transform 0.15s;
  line-height: 1;
  padding: 0;
}
.cover-setting-btn:hover {
  background: rgba(0, 0, 0, 0.75);
  transform: scale(1.08);
}
/* cover-setting-wrap-fixed 是通过 Teleport 传送到 body 的菜单，使用 fixed 定位避免父容器 overflow:hidden 裁剪 */
.cover-setting-wrap-fixed {
  position: fixed;
  background: rgba(18, 18, 18, 0.96);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 10px;
  z-index: 9000;
  width: 180px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.5);
  box-sizing: border-box;
  overscroll-behavior: contain;
}
.cover-menu-section {
  margin-bottom: 10px;
}
.cover-menu-section:last-child {
  margin-bottom: 0;
}
.cover-menu-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
  margin-bottom: 7px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.cover-menu-upload {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
  width: 100%;
  box-sizing: border-box;
}
.cover-menu-upload:hover {
  background: rgba(255, 255, 255, 0.13);
}
.cover-color-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.cover-color-swatch {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform 0.15s, border-color 0.15s;
  padding: 0;
}
.cover-color-swatch:hover {
  transform: scale(1.1);
  border-color: rgba(255, 255, 255, 0.6);
}
.cover-color-swatch.active {
  border-color: #fff;
  box-shadow: 0 0 0 2px rgba(255,255,255,0.3);
}

.cover-change-btn-edit {
  bottom: auto;
  top: 50%;
  left: 50%;
  right: auto;
  transform: translate(-50%, -50%);
  font-size: 13px;
  padding: 7px 18px;
}

.cover-preview-hint {
  position: absolute;
  bottom: 8px;
  left: 12px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.75);
  background: rgba(0, 0, 0, 0.45);
  padding: 2px 8px;
  border-radius: 10px;
}

/* 裁剪弹窗 */
.cover-cropper-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.cover-cropper-modal {
  background: var(--s1, #1a1a1a);
  border-radius: 14px;
  border: 1px solid var(--bd1, rgba(255,255,255,0.08));
  width: 100%;
  max-width: 700px;
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow: hidden;
}

.cover-cropper-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px 12px;
  border-bottom: 1px solid var(--bd1, rgba(255,255,255,0.06));
  flex-shrink: 0;
}

.cover-cropper-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx, #ece4dc);
}

.cover-cropper-hint {
  font-size: 11.5px;
  color: var(--tx3, #7a7068);
}

.cover-cropper-canvas-wrap {
  padding: 16px;
  background: #111;
  overflow: hidden;
}

.cover-cropper-canvas {
  display: block;
  max-width: 100%;
  cursor: crosshair;
  border-radius: 6px;
}

.cover-cropper-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--bd1, rgba(255,255,255,0.06));
  flex-shrink: 0;
}

.cover-cropper-enter-active,
.cover-cropper-leave-active {
  transition: opacity 0.2s;
}

.cover-cropper-enter-from,
.cover-cropper-leave-to {
  opacity: 0;
}

/* 背景设置菜单出现/消失动画 */
.cover-menu-enter-active,
.cover-menu-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}
.cover-menu-enter-from,
.cover-menu-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
.cover-menu-enter-to,
.cover-menu-leave-from {
  opacity: 1;
  transform: translateY(0);
}

.profile-body {
  padding: 0 24px 20px;
}

.profile-hero {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  margin-top: -36px;
  margin-bottom: 14px;
}

.profile-avatar-wrap {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
}

.profile-avatar {
  font-size: 28px;
  border: 3px solid var(--bg);
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 999px;
}

.profile-hero-copy {
  flex: 1;
  min-width: 0;
  padding-top: 40px;
}

.profile-display-name {
  font-size: 18px;
  font-weight: 500;
  color: var(--tx);
}

.profile-handle {
  font-size: 11.5px;
  color: var(--tx3);
  margin-top: 1px;
}

.profile-hero-actions {
  display: flex;
  gap: 7px;
  padding-top: 40px;
  flex-shrink: 0;
}

.profile-bio {
  font-size: 12px;
  color: var(--tx2);
  line-height: 1.55;
  margin-bottom: 8px;
}

.profile-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 10px;
  font-size: 10.5px;
  color: var(--tx3);
}

.profile-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.tag-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
}

.tag-tone-0 {
  background: rgba(212, 132, 74, 0.15);
  color: var(--amber);
}

/* 标签编辑器 */
.tag-count-hint {
  font-size: 10px;
  color: var(--tx3);
  font-weight: 400;
  margin-left: 4px;
}

.tag-editor {
  width: 100%;
  margin-bottom: 2px;
}

.tag-pills-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
  min-height: 0;
}

.tag-pill-edit {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px 3px 10px;
  border-radius: 999px;
  background: rgba(212, 132, 74, 0.12);
  color: var(--amber);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.tag-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border: none;
  background: rgba(212, 132, 74, 0.25);
  color: var(--amber);
  border-radius: 50%;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  transition: background 0.15s;
}

.tag-remove-btn:hover {
  background: rgba(212, 132, 74, 0.45);
}

.tag-input-row {
  width: 100%;
}

.tag-input-field {
  width: 100%;
  padding: 6px 10px;
  border: 0.5px solid var(--bd);
  border-radius: 7px;
  background: var(--s2);
  color: var(--tx);
  font-size: 12px;
  outline: none;
  transition: border-color 0.15s;
  box-sizing: border-box;
}

.tag-input-field:focus {
  border-color: var(--amber);
}

.tag-limit-hint {
  font-size: 11px;
  color: var(--tx3);
  padding: 4px 2px;
}

.tag-tone-1 {
  background: rgba(74, 144, 226, 0.15);
  color: #4a90e2;
}

.tag-tone-2 {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

.profile-stat-row {
  display: flex;
  gap: 24px;
  margin-bottom: 16px;
}

.profile-stat-item {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.profile-stat-value {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
}

.profile-stat-label {
  font-size: 10.5px;
  color: var(--tx3);
}

.profile-tabs {
  display: flex;
  border-bottom: 0.5px solid var(--bd);
  margin: 0 -24px;
  padding: 0 24px;
}

.profile-tab {
  padding: 10px 15px;
  font-size: 12.5px;
  color: var(--tx2);
  cursor: pointer;
  border: 0;
  background: transparent;
  border-bottom: 2px solid transparent;
}

.profile-tab.on {
  color: var(--al);
  border-bottom-color: var(--amber);
}

.profile-card-list {
  padding-top: 10px;
}

.profile-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 9px;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, background 0.15s ease;
}

.profile-card:hover {
  border-color: var(--bd2);
  transform: translateY(-1px);
}

.profile-post-row {
  background: transparent;
  border: 0;
  border-bottom: 0.5px solid var(--bd);
  border-radius: 0;
  padding: 13px 0;
  margin-bottom: 0;
}

.profile-post-row:hover {
  border-color: var(--bd);
  transform: none;
  background: transparent;
}

.profile-card-title,
.history-title,
.msg-title,
.follow-name,
.api-key-name,
.quota-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--tx);
}

.profile-post-row .profile-card-title {
  font-size: 13.5px;
  margin-bottom: 4px;
}

.profile-card-meta,
.follow-sub,
.msg-time,
.api-key-sub,
.api-key-meta,
.quota-sub,
.quota-meta,
.history-sub,
.wallet-sub,
.endpoint-label,
.modal-hint,
.row-time {
  font-size: 10.5px;
  color: var(--tx3);
}

.profile-card-meta {
  display: flex;
  gap: 11px;
}

.profile-card-time {
  margin-left: auto;
}

.profile-empty,
.empty-inline {
  padding: 20px 0;
  text-align: center;
  font-size: 11px;
  color: var(--tx3);
}
/* ── 想法 Tab 卡片网格 ── */
.profile-idea-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  padding: 12px 0;
}
.profile-idea-card {
  border-radius: 10px;
  border: 0.5px solid var(--bd);
  background: var(--bg2);
  overflow: hidden;
  cursor: pointer;
  transition: box-shadow 0.18s, transform 0.18s;
  display: flex;
  flex-direction: column;
}
.profile-idea-card:hover {
  box-shadow: 0 4px 16px rgba(0,0,0,0.10);
  transform: translateY(-2px);
}
.profile-idea-cover {
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--bg3);
}
.profile-idea-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.profile-idea-body {
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}
.profile-idea-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx1);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.profile-idea-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: auto;
}
.profile-idea-stat {
  font-size: 11px;
  color: var(--tx3);
}
.profile-idea-time {
  font-size: 11px;
  color: var(--tx3);
  margin-left: auto;
}
.profile-edit-avatar-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 0.5px solid var(--bd);
}

.profile-avatar-edit-wrap {
  position: relative;
}

.profile-avatar-upload {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--amber);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  cursor: pointer;
}

.hidden-input {
  display: none;
}

.profile-edit-avatar-hint {
  font-size: 11.5px;
  color: var(--tx3);
}

.wallet-card {
  background: linear-gradient(135deg, var(--s2), rgba(212, 132, 74, 0.08));
  border: 0.5px solid var(--amber);
  border-radius: 12px;
  padding: 16px 18px;
  margin-bottom: 16px;
}

.soft-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 14px;
}

.wallet-caption {
  font-size: 11px;
  color: var(--tx3);
}

.walbal {
  font-size: 26px;
  font-weight: 700;
  color: var(--al);
  letter-spacing: 2px;
  margin: 6px 0 4px;
  cursor: pointer;
}

.wallet-inline-meta {
  display: flex;
  gap: 12px;
  font-size: 10.5px;
  color: var(--tx3);
  margin-bottom: 10px;
}

.walact {
  display: flex;
  gap: 7px;
}

.stat-grid {
  display: grid;
  gap: 9px;
  margin-bottom: 16px;
}

.stat-grid-three {
  grid-template-columns: repeat(3, 1fr);
}

.stat-grid-four {
  grid-template-columns: repeat(4, 1fr);
}

.stat-card {
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 10px;
  padding: 13px 14px;
  min-height: 78px;
}

.stat-lbl {
  font-size: 10.5px;
  color: var(--tx3);
}

.stat-val {
  font-size: 22px;
  font-weight: 700;
  color: var(--al);
  margin: 4px 0 2px;
  line-height: 1.1;
}

.stat-chg {
  font-size: 10px;
  color: var(--green);
}

.section-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 8px;
}

.section-tight {
  margin-bottom: 10px;
}

.source-row {
  margin-bottom: 8px;
}

.source-row:last-child {
  margin-bottom: 0;
}

.source-row-head {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  margin-bottom: 3px;
  color: var(--tx2);
}

.source-track,
.usage-bar-track {
  height: 5px;
  border-radius: 999px;
  background: var(--bd);
  overflow: hidden;
}

.source-fill,
.usage-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--amber);
}

.api-fill {
  background: linear-gradient(90deg, #ef8f6b, #9b4dff);
}

.crow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 0;
  border-bottom: 0.5px solid var(--bd);
}

.crow:last-child {
  border-bottom: 0;
}

.crowt {
  flex: 1;
  font-size: 12.5px;
  color: var(--tx);
}

.crowm {
  font-size: 10.5px;
  color: var(--tx3);
}

.crowm.positive {
  color: var(--green);
}

.crowm.negative {
  color: var(--red);
}

.folder-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.folder-grid-compact {
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
}

.folder-card {
  border: 0.5px solid var(--bd2);
  background: var(--s2);
  border-radius: 10px;
  padding: 14px;
  min-height: 94px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, background 0.15s ease;
}

.folder-card.on,
.folder-card:hover {
  border-color: var(--amber);
  background: rgba(239, 143, 107, 0.05);
  transform: translateY(-1px);
}

.folder-card-add {
  border-style: dashed;
  color: var(--tx3);
}

.folder-card { position: relative; }
.folder-del {
  position: absolute; top: 6px; right: 6px;
  background: none; border: none; color: var(--tx3); font-size: 16px;
  cursor: pointer; opacity: 0; transition: opacity .15s;
  line-height: 1; padding: 2px 4px;
}
.folder-card:hover .folder-del { opacity: 1; }
.folder-del:hover { color: #e74c3c; }

.new-folder-form {
  padding: 12px; margin-bottom: 12px;
  background: var(--s2); border-radius: 10px;
  border: .5px solid var(--bd2);
}
.new-folder-input, .new-folder-textarea {
  width: 100%; border: 1px solid var(--bd); border-radius: 6px;
  padding: 8px 10px; font-size: 13px; background: var(--bg);
  color: var(--tx); outline: none; box-sizing: border-box;
}
.new-folder-input:focus, .new-folder-textarea:focus { border-color: var(--amber); }
.new-folder-textarea { margin-top: 8px; resize: none; font-family: inherit; }
.new-folder-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }

.folder-icon {
  font-size: 24px;
  margin-bottom: 8px;
}

.folder-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 4px;
}

.folder-sub {
  font-size: 10.5px;
  color: var(--tx3);
}

.focus-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.focus-strip-label {
  font-size: 10px;
  color: var(--tx3);
  margin-bottom: 4px;
}

.focus-strip-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx);
}

.focus-strip-meta {
  font-size: 10.5px;
  color: var(--tx3);
  white-space: nowrap;
}

.favorite-row,
.history-row,
.subscription-row {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 10px 11px;
  margin-bottom: 8px;
  border-bottom: 0;
  cursor: pointer;
}

.favorite-row-icon,
.history-row-icon {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.04);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.favorite-row-copy,
.history-row-copy {
  flex: 1;
  min-width: 0;
}

.favorite-row-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 3px;
  line-height: 1.45;
}

.favorite-row-meta {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: var(--tx3);
}

.seg-tabs {
  display: flex;
  gap: 5px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.wrap-gap {
  gap: 6px;
}

.history-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 8px;
  cursor: pointer;
}

.history-inline-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -2px 0 10px;
  font-size: 10.5px;
  color: var(--tx3);
}

.history-inline-summary strong {
  color: var(--tx);
  font-size: 11px;
}

.history-meta-line {
  margin-top: 2px;
  font-size: 10px;
  color: var(--tx3);
}

.history-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.history-tag {
  font-size: 9px;
}

/* Rich history card (CSDN-style) */
.history-rich-card {
  display: flex;
  gap: 12px;
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: background 0.15s;
}
.history-rich-card:hover { background: var(--bg2, #f5f5f5); }

.hrc-cover {
  flex-shrink: 0;
  width: 80px;
  height: 56px;
  border-radius: 7px;
  overflow: hidden;
  background: var(--bg3, #e8e8e8);
  display: flex;
  align-items: center;
  justify-content: center;
}
.hrc-cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.hrc-cover-avatar {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  font-weight: 700;
  color: #fff;
}

.hrc-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hrc-tag-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hrc-tag {
  font-size: 10px;
  color: var(--primary, #e67e22);
  background: var(--primary-bg, #fff7ed);
  border-radius: 4px;
  padding: 1px 6px;
  font-weight: 500;
}

.hrc-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.45;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.hrc-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--tx3);
  margin-top: auto;
}

.hrc-author {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 120px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.hrc-author-ava {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--primary), #c46a2a);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
}
.hrc-time {
  margin-left: auto;
  white-space: nowrap;
  flex-shrink: 0;
}

.follow-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  border-bottom: 0.5px solid var(--bd);
}

.follow-row-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 9px;
  border-bottom: 0;
}

.follow-copy,
.msg-copy {
  flex: 1;
  min-width: 0;
}

.follow-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 4px;
}

.follow-bio {
  font-size: 10.5px;
  color: var(--tx2);
  line-height: 1.45;
  margin-bottom: 4px;
}

.follow-time {
  font-size: 10px;
  color: var(--tx3);
}

.create-content-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.crt-item {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  overflow: hidden;
  transition: border-color 0.15s ease;
}

.crt-item:hover {
  border-color: var(--bd2);
}

.crt-item-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 12px;
}

.crt-item-copy {
  flex: 1;
  min-width: 0;
}

.crt-item-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 5px;
}

.art-status {
  font-size: 10px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
  flex-shrink: 0;
}

.art-status.draft {
  background: rgba(148, 163, 184, 0.16);
  color: var(--tx3);
}

.art-status.review-approved {
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}

.art-status.review-suggested {
  background: rgba(37, 99, 235, 0.12);
  color: #2563eb;
}

.review-note-box {
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 1.5;
  background: rgba(37, 99, 235, 0.07);
  color: #1e40af;
  border-left: 3px solid #3b82f6;
}

.review-note-box.review-note-rejected {
  background: rgba(220, 38, 38, 0.07);
  color: #991b1b;
  border-left-color: #ef4444;
}

.review-note-label {
  font-weight: 600;
  margin-right: 4px;
}

.art-icon {
  font-size: 14px;
}

.art-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  color: var(--tx);
  line-height: 1.45;
}

.art-meta {
  font-size: 10px;
  color: var(--tx3);
  white-space: nowrap;
}

.art-stats-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  white-space: normal;
}

.art-coin-users {
  font-size: 9.5px;
  color: var(--tx3);
  background: rgba(239, 143, 107, 0.1);
  padding: 1px 5px;
  border-radius: 4px;
}

.crt-acts {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.crt-btn-delete {
  background: rgba(220, 38, 38, 0.08) !important;
  color: #dc2626 !important;
  border-color: rgba(220, 38, 38, 0.2) !important;
}
.crt-btn-delete:hover {
  background: rgba(220, 38, 38, 0.16) !important;
}
.crt-btn-delete:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.crt-btn-manage {
  background: rgba(37, 99, 235, 0.08) !important;
  color: #2563eb !important;
  border-color: rgba(37, 99, 235, 0.2) !important;
}
.crt-btn-manage:hover {
  background: rgba(37, 99, 235, 0.16) !important;
}

.crt-expand-icon {
  font-size: 12px;
  color: var(--tx3);
  transition: transform 0.2s ease;
  display: inline-block;
  line-height: 1;
  user-select: none;
}
.crt-expand-icon.open {
  transform: rotate(180deg);
}

/* 展开详情区域 */
.crt-item-detail {
  border-top: 0.5px solid var(--bd);
  padding: 10px 12px 12px;
  background: var(--s1);
  animation: fadeIn 0.15s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.crt-detail-section {
  margin-bottom: 10px;
}
.crt-detail-section:last-child {
  margin-bottom: 0;
}

.crt-detail-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--tx2);
  margin-bottom: 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.crt-stats-grid {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.crt-stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 8px;
  padding: 8px 12px;
  min-width: 56px;
}

.crt-stat-icon {
  font-size: 14px;
}

.crt-stat-val {
  font-size: 13px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.2;
}

.crt-stat-lbl {
  font-size: 9.5px;
  color: var(--tx3);
}

/* 审核状态添加新样式 */
.review-note-box.review-note-pending {
  background: rgba(245, 158, 11, 0.07);
  color: #92400e;
  border-left-color: #f59e0b;
}

.review-note-box.review-note-approved {
  background: rgba(16, 185, 129, 0.07);
  color: #065f46;
  border-left-color: #10b981;
}

/* 专栏详情弹窗 */
.column-detail-modal {
  max-width: 480px;
  width: 92vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  gap: 10px;
}

.modal-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.column-detail-meta {
  padding: 10px 0 12px;
  border-bottom: 0.5px solid var(--bd);
  margin-bottom: 12px;
}

.column-detail-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--tx);
  margin-bottom: 4px;
}

.column-detail-desc {
  font-size: 11.5px;
  color: var(--tx2);
  line-height: 1.5;
  margin-bottom: 6px;
}

.column-detail-stats {
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: var(--tx3);
}

.column-detail-loading {
  text-align: center;
  padding: 24px 0;
  color: var(--tx3);
  font-size: 12px;
}

.column-detail-empty {
  text-align: center;
  padding: 28px 0 20px;
}

.column-empty-icon {
  font-size: 32px;
  margin-bottom: 8px;
}

.column-empty-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx2);
  margin-bottom: 4px;
}

.column-empty-hint {
  font-size: 11px;
  color: var(--tx3);
  line-height: 1.5;
}

.column-detail-list {
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.column-detail-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  background: var(--s2);
  border: 0.5px solid var(--bd);
}

.column-detail-item-icon {
  font-size: 16px;
  flex-shrink: 0;
}

.column-detail-item-info {
  flex: 1;
  min-width: 0;
}

.column-detail-item-title {
  font-size: 12px;
  color: var(--tx);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.column-detail-item-meta {
  font-size: 10px;
  color: var(--tx3);
  margin-top: 2px;
}

/* 添加内容到专栏弹窗 */
.add-to-column-modal {
  max-width: 440px;
  width: 92vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.add-to-col-selected-hint {
  padding: 6px 10px;
  background: rgba(37, 99, 235, 0.07);
  border-radius: 6px;
  font-size: 11px;
  color: #2563eb;
  text-align: center;
  margin-top: 6px;
}

/* 专栏内容选择 Tab */
.col-tabs {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--bd);
  margin-bottom: 10px;
}

.col-tab {
  padding: 7px 16px;
  font-size: 12px;
  color: var(--tx3);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color 0.15s, border-color 0.15s;
  display: flex;
  align-items: center;
  gap: 4px;
}

.col-tab.on {
  color: var(--al);
  border-bottom-color: var(--al);
  font-weight: 600;
}

.col-tab-count {
  background: var(--al);
  color: #fff;
  border-radius: 999px;
  font-size: 9px;
  padding: 1px 5px;
  font-weight: 700;
}

.cpk-search-wrap {
  margin-bottom: 8px;
}

.cpk-search {
  width: 100%;
  padding: 7px 10px;
  border-radius: 7px;
  border: 0.5px solid var(--bd);
  background: var(--s2);
  color: var(--tx);
  font-size: 12px;
  outline: none;
  box-sizing: border-box;
}

.cpk-search:focus {
  border-color: var(--al);
}

.col-list {
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-height: 120px;
  max-height: 280px;
}

.col-list-empty {
  text-align: center;
  padding: 24px 0;
  color: var(--tx3);
  font-size: 12px;
}

.col-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--s2);
  border: 0.5px solid var(--bd);
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s;
}

.col-item:hover {
  background: var(--s3);
  border-color: var(--bd2);
}

.col-item.selected {
  background: rgba(37, 99, 235, 0.06);
  border-color: rgba(37, 99, 235, 0.3);
}

.col-item-check {
  flex-shrink: 0;
}

.col-checkbox {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1.5px solid var(--bd2);
  background: var(--s1);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.12s, border-color 0.12s;
}

.col-checkbox.on {
  background: #2563eb;
  border-color: #2563eb;
}

.col-item-info {
  flex: 1;
  min-width: 0;
}

.col-item-title {
  font-size: 12px;
  color: var(--tx);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.col-item-date {
  font-size: 10px;
  color: var(--tx3);
  margin-top: 2px;
}

.creator-metrics {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.creator-metric-row,
.quota-head,
.api-key-head,
.api-endpoint-box,
.api-toolbar,
.source-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.api-panel {
  padding: 16px 20px 0 20px;
}

.api-topbar {
  align-items: flex-start;
  margin-bottom: 12px;
}

.api-tabs {
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: nowrap;
}

.api-panel .stat-card {
  min-height: 84px;
}

.api-toolbar {
  margin-bottom: 12px;
}

.panel-header > .seg-tabs {
  margin-bottom: 0;
}

.api-route-grid,
.api-market-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin-bottom: 14px;
}

.route-card {
  margin-bottom: 0;
}

.route-card-top,
.market-card-top,
.market-pricing {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.route-card-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: rgba(239, 143, 107, 0.1);
  color: var(--al);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 17px;
}

.route-card-title,
.market-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tx);
}

.route-card-sub,
.market-provider,
.market-status {
  font-size: 10px;
  color: var(--tx3);
}

.route-card-desc,
.market-desc {
  margin: 8px 0 10px;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--tx2);
}

.route-card-metrics,
.market-badges {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.route-card-metrics > div,
.market-pricing > div {
  min-width: 86px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
}

.route-card-metrics span,
.market-pricing span {
  display: block;
  font-size: 9.5px;
  color: var(--tx3);
  margin-bottom: 4px;
}

.route-card-metrics strong,
.market-pricing strong {
  font-size: 12px;
  color: var(--tx);
}

.market-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 13px;
}

.market-card.on {
  border-color: rgba(239, 143, 107, 0.5);
  box-shadow: 0 0 0 1px rgba(239, 143, 107, 0.16) inset;
}

.market-status.on {
  color: var(--green);
}

.tag-pill-soft {
  background: rgba(255, 255, 255, 0.04);
  color: var(--tx2);
}

.usage-chart {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(34px, 1fr));
  gap: 8px;
  align-items: end;
  min-height: 172px;
}

.usage-column {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.usage-bar-track {
  width: 100%;
  height: 116px;
  display: flex;
  align-items: end;
  background: rgba(255, 255, 255, 0.04);
}

.usage-label,
.usage-value {
  font-size: 9.5px;
  color: var(--tx3);
}

.latest-key-card {
  margin-top: 8px;
}

.api-secret-row {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}

.api-secret-row code {
  flex: 1;
  min-width: 0;
  display: block;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--bg);
  color: var(--tx);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.api-key-row {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 13px;
  margin-bottom: 9px;
}

.api-key-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.danger-text {
  color: var(--red);
}

.endpoint-value {
  font-size: 11px;
  color: var(--al);
}

.code-box {
  position: relative;
  background: var(--bg);
  border: 0.5px solid var(--bd2);
  border-left: 2.5px solid var(--amber);
  border-radius: 7px;
  padding: 12px;
  font-size: 11px;
  color: var(--tx2);
  line-height: 1.7;
}

.code-box pre {
  margin: 0;
  white-space: pre-wrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
}

.code-copy-btn {
  position: absolute;
  top: 8px;
  right: 8px;
}

.order-inline-card {
  margin: 12px 0 14px;
}

.panel-header-tight {
  margin-bottom: 10px;
}

.profile-order-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.order-inline-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.order-inline-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 0.5px solid var(--bd);
  background: var(--s2);
  border-radius: 10px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease, transform 0.15s ease, background 0.15s ease;
}

.order-inline-row:hover {
  border-color: var(--amber);
  transform: translateY(-1px);
  background: rgba(239, 143, 107, 0.05);
}

.order-inline-copy {
  flex: 1;
  min-width: 0;
}

.order-inline-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tx);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.order-inline-meta {
  margin-top: 4px;
  font-size: 10.5px;
  color: var(--tx3);
}

.order-inline-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  flex-shrink: 0;
}

.order-inline-amount {
  font-size: 11px;
  font-weight: 700;
  color: var(--al);
}

.msg-row {
  display: flex;
  gap: 12px;
  padding: 12px;
  margin-bottom: 10px;
  border-radius: 10px;
  border: 0.5px solid var(--bd);
  background: var(--s1);
  cursor: pointer;
}

.msg-row.unread {
  border-color: rgba(239, 143, 107, 0.55);
  background: rgba(239, 143, 107, 0.05);
}

.msg-icon {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  background: var(--s2);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.msg-text {
  font-size: 11px;
  color: var(--tx2);
  line-height: 1.5;
  margin-top: 3px;
}

.msg-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--red);
  margin-top: 6px;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.48);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 120;
}

.modal-box {
  width: 408px;
  max-width: calc(100vw - 24px);
  background: var(--s1);
  border: 0.5px solid var(--bd);
  border-radius: 12px;
  padding: 18px;
  position: relative;
}

.wallet-modal-box {
  width: 380px;
}

.key-modal-box {
  width: 360px;
}

.modal-close {
  position: absolute;
  top: 12px;
  right: 12px;
  border: 0;
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
}

.modal-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 16px;
}

.modal-sub,
.modal-hd {
  font-size: 11px;
  color: var(--tx3);
  margin-bottom: 8px;
}

.modal-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  color: var(--tx);
  font-size: 15px;
  font-weight: 600;
}

.amount-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}

.wm-amt,
.wm-pay {
  border: 0.5px solid var(--bd);
  background: var(--s2);
  border-radius: 8px;
  padding: 10px;
  cursor: pointer;
  font-size: 12px;
  color: var(--tx);
}

.wm-amt.on,
.wm-pay.on {
  border-color: var(--amber);
  background: rgba(239, 143, 107, 0.08);
  color: var(--al);
}

.pay-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-bottom: 18px;
}

.modal-submit {
  width: 100%;
  justify-content: center;
}

.inline-wallet-card {
  margin-bottom: 14px;
}

.modal-action-row {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

@media (max-width: 980px) {
  .profile-page {
    flex-direction: column;
  }

  .pnav {
    width: 100%;
    min-width: 100%;
    flex-direction: row;
    overflow-x: auto;
    overflow-y: hidden;
    border-right: 0;
    border-bottom: 0.5px solid var(--bd);
    padding: 0;
  }

  .pnav-user,
  .pnav-spacer {
    display: none;
  }

  .pnavi {
    margin: 8px 4px;
  }

  .stat-grid-three,
  .stat-grid-four {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .panel-scroll,
  .api-panel {
    padding: 16px 14px;
  }

  .profile-body {
    padding: 0 14px 16px;
  }

  .profile-tabs {
    margin: 0 -14px;
    padding: 0 14px;
  }

  .profile-hero {
    flex-wrap: wrap;
  }

  .profile-hero-actions {
    padding-top: 0;
  }

  .stat-grid-three,
  .stat-grid-four,
  .folder-grid,
  .amount-grid,
  .pay-grid {
    grid-template-columns: 1fr;
  }

  .crt-item-head,
  .api-key-head,
  .quota-head,
  .api-endpoint-box,
  .api-toolbar,
  .api-secret-row,
  .follow-head,
  .market-card-top,
  .market-pricing {
    flex-direction: column;
    align-items: flex-start;
  }

  .api-route-grid,
  .api-market-list {
    grid-template-columns: 1fr;
  }

  .usage-chart {
    grid-template-columns: repeat(auto-fit, minmax(28px, 1fr));
  }
}


.api-panel{
  display:flex;
  flex-direction:column;
  gap:14px;
  padding:14px 16px 20px;
  background:#050505;
}
.api-topbar{align-items:center;gap:12px;margin-bottom:0}
.api-tabs{gap:6px;flex-wrap:wrap}
.api-tabs .btn{min-width:56px;height:28px;padding:0 10px;border-radius:7px;font-size:11px}
.api-metric-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.api-overview-card,.api-chart-panel,.api-config-card,.api-key-card,.api-market-main,.api-market-sidebar,.quota-progress-card,.api-distribution-card{background:linear-gradient(180deg,rgba(45,37,33,.96),rgba(35,29,27,.96));border:.5px solid rgba(255,168,89,.12);border-radius:10px;box-shadow:0 0 0 1px rgba(255,255,255,.02) inset}
.api-overview-card{position:relative;min-height:80px;padding:11px 12px;overflow:hidden}
.api-overview-card__icon{position:absolute;right:12px;top:10px;opacity:.88;font-size:14px}
.api-overview-card__label{font-size:9.5px;line-height:1.2;color:#9e9287}
.api-overview-card__value{margin-top:7px;font-size:19px;line-height:1;font-weight:700;color:#f6efe8}
.api-overview-card__sub{margin-top:3px;font-size:9.5px;line-height:1.35;color:#8f857d}
.api-overview-card__meta{margin-top:6px;font-size:9.5px;line-height:1.35;color:#68c36f}
.api-overview-card.is-cost .api-overview-card__value,.api-overview-card.is-cost .api-overview-card__meta{color:#f2ab63}
.api-overview-card.is-success .api-overview-card__value,.api-overview-card.is-success .api-overview-card__meta{color:#63d17e}
.api-chart-panel{padding:13px}
.api-chart-toolbar{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.api-chart-toolbar .section-title{font-size:12px;font-weight:600}
.api-chart-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.api-mini-tabs{gap:4px}
.api-mini-tabs .btn{height:24px;padding:0 8px;border-radius:7px;font-size:9.5px}
.usage-chart-wide{height:144px;align-items:end;gap:14px;padding:8px 2px 0}
.usage-column-wide{gap:6px;min-width:20px}
.usage-bar-track-wide{width:18px;height:106px;border-radius:6px;background:rgba(255,255,255,.03)}
.usage-bar-fill{background:linear-gradient(180deg,#c47a12,#f0a63a 70%,#e8b05c);border-radius:6px 6px 3px 3px}

/* ── 折线图 ── */
.line-chart-wrap {
  position: relative;
  width: 100%;
  height: 180px;
  margin-top: 6px;
  border-radius: 8px;
  overflow: hidden;
}
.line-chart-svg {
  width: 100%;
  height: 100%;
  display: block;
}
.line-chart-tick {
  font-size: 9px;
  fill: rgba(255,255,255,.38);
  font-family: inherit;
  letter-spacing: -.2px;
}
.line-chart-xlabel {
  font-size: 8px;
  fill: rgba(255,255,255,.32);
  font-family: inherit;
}
.line-chart-gridline {
  stroke: rgba(255,255,255,.05);
  stroke-width: 0.5;
}
.line-chart-hover-line {
  stroke: rgba(215,146,47,.4);
  stroke-width: 1;
  stroke-dasharray: 3 2;
  pointer-events: none;
}
.line-chart-tooltip {
  position: absolute;
  transform: translate(-50%, -100%);
  background: rgba(30, 25, 22, 0.96);
  border: .5px solid rgba(215, 146, 47, 0.45);
  border-radius: 8px;
  padding: 7px 11px;
  pointer-events: none;
  z-index: 10;
  white-space: nowrap;
  box-shadow: 0 6px 20px rgba(0,0,0,.35);
  backdrop-filter: blur(8px);
  min-width: 80px;
  text-align: center;
}
.line-chart-tooltip-date {
  font-size: 10px;
  color: rgba(255,255,255,.55);
  margin-bottom: 3px;
}
.line-chart-tooltip-value {
  font-size: 12.5px;
  font-weight: 700;
  color: #f0a63a;
  letter-spacing: -.3px;
}

/* Light 主题折线图覆盖 */
:root[data-theme='light'] .line-chart-tick { fill: rgba(0,0,0,.38); }
:root[data-theme='light'] .line-chart-xlabel { fill: rgba(0,0,0,.32); }
:root[data-theme='light'] .line-chart-gridline { stroke: rgba(0,0,0,.06); }
:root[data-theme='light'] .line-chart-hover-line { stroke: rgba(215,146,47,.35); }
:root[data-theme='light'] .line-chart-tooltip {
  background: rgba(255,255,255,.97);
  border-color: rgba(215,146,47,.3);
  box-shadow: 0 6px 20px rgba(0,0,0,.1);
}
:root[data-theme='light'] .line-chart-tooltip-date { color: rgba(0,0,0,.5); }
:root[data-theme='light'] .line-chart-tooltip-value { color: #c47a12; }
.usage-chart-legend{display:flex;align-items:center;gap:6px;padding:6px 0 0;font-size:10px;color:#8d837b}
.legend-dot{width:12px;height:10px;border-radius:2px;background:#d7922f}
.quota-progress-card{padding:13px}
.quota-progress-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px}
.quota-progress-summary{font-size:11px;color:#d2c8bd}
.quota-progress-summary span{margin-left:8px;color:#f0a65c;font-weight:700}
.quota-progress-track{position:relative;height:8px;border-radius:999px;background:rgba(255,255,255,.04);overflow:hidden}
.quota-progress-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#63d17e 0%,#f1a75f 75%,#ff7f62 100%)}
.quota-progress-track--thin{height:6px;margin-top:8px}
.quota-progress-fill--green{background:linear-gradient(90deg,#63d17e 0%,#7ad98b 100%)}
.quota-progress-foot{margin-top:8px;text-align:center;font-size:10px;color:#d26464}
.api-distribution-card{padding:13px 0 6px}
.api-distribution-card .section-title{padding:0 13px 9px}
.api-table{display:flex;flex-direction:column}
.api-table__head,.api-table__row{display:grid;grid-template-columns:1.9fr .9fr 1.2fr .9fr 1.1fr;gap:10px;padding:0 13px;align-items:center}
.api-table__head{height:30px;font-size:10px;color:#8f857d;border-bottom:1px solid rgba(255,255,255,.05)}
.api-table__row{min-height:56px;border-bottom:1px solid rgba(255,255,255,.04);font-size:11px;color:#e7ddd3}.api-table__row:last-child{border-bottom:none}.api-model-cell{display:flex;align-items:center;gap:9px}.api-model-dot{width:8px;height:8px;border-radius:999px;box-shadow:0 0 0 2px rgba(255,255,255,.03)}.api-table__title{font-size:12px;font-weight:700;color:#f5eee6}.api-table__sub{font-size:10px;color:#8f857d}.api-table__ratio{display:flex;align-items:center;gap:7px}.ratio-bar{flex:1;height:5px;border-radius:999px;background:rgba(255,255,255,.05);overflow:hidden}.ratio-bar i{display:block;height:100%;border-radius:999px}.api-table__cost{color:#eda765}.api-table__remain strong{display:block;font-size:11px;color:#67cb86}.api-table__remain span{display:block;font-size:10px;color:#8f857d}
.api-config-card{padding:11px 12px}.api-switch-card{display:flex;justify-content:space-between;align-items:center;gap:10px}
.api-form-hint{margin-top:4px;font-size:9.5px;line-height:1.45;color:#857b74}.api-form-hint--tight{margin-top:5px}.quota-card-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.api-state-pill{display:inline-flex;align-items:center;justify-content:center;height:18px;padding:0 7px;border-radius:7px;font-size:9.5px;font-weight:700;background:rgba(255,255,255,.05);color:#c3b39f;white-space:nowrap}
.api-state-pill.on{background:rgba(86,173,88,.16);color:#63d17e}.api-state-pill.warn{background:rgba(241,167,95,.15);color:#f0ab62}.api-state-pill.danger{background:rgba(209,99,99,.14);color:#ef8c8c}
.quota-card-input-row{display:flex;align-items:center;gap:8px}.api-config-input{width:100%;height:32px;padding:0 10px;border-radius:7px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.02);color:#f3ece4;font-size:11.5px}.api-config-input--large{height:36px;font-size:14px;font-weight:600;color:#f1b071;background:rgba(255,255,255,.015);border-color:rgba(255,255,255,.08);padding:0 12px;letter-spacing:.3px}
.api-config-input--large:focus{border-color:rgba(241,167,95,.5);box-shadow:0 0 0 2px rgba(241,167,95,.12);outline:none}
.api-config-input--large::-webkit-inner-spin-button,.api-config-input--large::-webkit-outer-spin-button{opacity:1;height:28px;cursor:pointer}
.quota-unit-label{font-size:12px;font-weight:600;color:#c9a87c;white-space:nowrap;letter-spacing:.5px}.quota-used-meta{margin-top:7px;font-size:9.5px;color:#a59a90}
.api-choice-row{display:flex;gap:8px;margin-top:10px}.api-choice-row--wrap{flex-wrap:wrap}
.api-choice-pill,.api-check-pill{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.06);background:rgba(255,255,255,.03);font-size:12px;color:#bdb2a8;cursor:pointer}
.api-choice-pill.on,.api-check-pill.on{border-color:rgba(241,167,95,.45);background:rgba(241,167,95,.16);color:#f0ab62}.api-check-pill input{margin-right:6px}.api-choice-label{margin-top:12px}
.quota-note-bar{margin-top:12px;padding:9px 11px;border-radius:8px;background:#070707;color:#8f857d;font-size:10px}
.api-save-btn{width:100%;height:32px;border:none;border-radius:6px;background:#df9252;color:#24160d;font-size:12px;font-weight:800;cursor:pointer}
.api-key-card{padding:12px}.api-key-card__head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.api-key-card__identity{display:flex;gap:9px;align-items:flex-start}.api-key-provider-badge{width:30px;height:30px;border-radius:8px;background:rgba(255,255,255,.06);display:flex;align-items:center;justify-content:center;font-size:15px;flex:none}
.api-key-card__title{font-size:12.5px;line-height:1.35;font-weight:700;color:#efe7de}.api-key-card__sub{margin-top:2px;font-size:9.5px;color:#8f857d}.api-key-secret-label{margin-top:9px;font-size:9.5px;color:#8f857d}.api-key-secret-box{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:5px;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.05);background:rgba(255,255,255,.015)}
.api-key-secret-value{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:#d9d1c8;word-break:break-all}.api-eye-btn{border:none;background:none;color:#7f7670;cursor:pointer;padding:0;font-size:13px}.api-key-secret-meta{margin-top:4px;font-size:9.5px;line-height:1.45;color:#857b74}
.api-key-balance-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:9px}.api-key-balance-item{padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.03)}.api-key-balance-item span{display:block;font-size:9px;color:#8f857d}.api-key-balance-item strong{display:block;margin-top:4px;font-size:11.5px;color:#f3ece4}.api-key-meta-row{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:7px;font-size:9.5px;color:#9f9489}.api-key-meta-row strong{color:#f0ab62}
.api-key-usage-row{margin-top:9px}.api-key-usage-head,.api-key-usage-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:9.5px;color:#bfb3a7}.api-key-usage-track{height:6px;border-radius:999px;background:rgba(255,255,255,.05);overflow:hidden;margin:6px 0}.api-key-usage-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#63d17e,#83e39f)}.api-key-usage-fill.is-warning{background:linear-gradient(90deg,#f0ab62,#ffc36d)}.api-key-usage-fill.is-danger{background:linear-gradient(90deg,#ef8c8c,#ff6a6a)}.api-key-usage-foot strong{color:#f0ab62;font-weight:600}
.api-key-alert{margin-top:9px;padding:7px 9px;border-radius:8px;border:1px solid rgba(222,91,91,.35);background:rgba(148,44,44,.18);font-size:10px;color:#d96f6f}
.api-key-card__actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:10px}
.api-create-panel{padding:0;overflow:hidden}.api-create-panel__toggle{width:100%;display:flex;align-items:center;gap:10px;padding:13px 14px;border:none;background:transparent;color:#e7ddd3;cursor:pointer;text-align:left}.api-create-panel__icon{width:32px;height:32px;border-radius:8px;background:rgba(239,143,107,.18);display:flex;align-items:center;justify-content:center;font-size:16px;flex:none}.api-create-panel__text{display:flex;flex-direction:column;gap:2px;flex:1}.api-create-panel__text strong{font-size:13px;line-height:1.2;color:#efe5db}.api-create-panel__text small{font-size:10px;line-height:1.35;color:#8f857d}.api-create-panel__arrow{font-size:12px;color:#8f857d}.api-create-panel__body{padding:13px 14px 14px;border-top:1px solid rgba(255,255,255,.05)}
.api-form-grid{display:grid;gap:12px}.api-form-grid--two{grid-template-columns:repeat(2,minmax(0,1fr))}.api-form-grid--three{grid-template-columns:repeat(3,minmax(0,1fr))}.api-form-grid--four{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:12px}.api-check-line{display:flex;align-items:center;gap:8px;font-size:12px;color:#d0c5ba}.api-create-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
.api-route-banner{padding:10px 14px;border:1px solid rgba(241,167,95,.18);border-radius:10px;background:rgba(123,72,31,.33);font-size:13px;line-height:20px;color:#bca48d}.api-route-stack{display:flex;flex-direction:column;gap:12px}
.api-route-card{border:1px solid rgba(241,167,95,.24);border-radius:14px;background:linear-gradient(180deg,rgba(43,36,33,.95),rgba(33,29,27,.98))}.api-route-card__summary{width:100%;display:flex;justify-content:space-between;align-items:center;gap:14px;padding:16px 14px;border:none;background:transparent;color:inherit;cursor:pointer}.api-route-card__left{display:flex;gap:12px;align-items:flex-start}.api-route-card__icon{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;background:rgba(241,167,95,.14)}
.api-route-card__title{font-size:15px;font-weight:700;color:#ece4dc}.api-route-card__sub{font-size:12px;color:#8f857d}.api-route-card__right{text-align:right}.api-route-card__model{font-size:14px;font-weight:700;color:#63c98c}.api-route-card__price{font-size:12px;color:#d89661}.api-route-card__body{padding:0 14px 14px;border-top:1px solid rgba(255,255,255,.05)}
.api-route-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px}.api-route-metrics>div{padding:14px;border-radius:10px;background:rgba(255,255,255,.03);text-align:center}.api-route-metrics span{display:block;font-size:12px;color:#8f857d}.api-route-metrics strong{display:block;margin-top:6px;font-size:15px;color:#ece4dc}.api-route-toggle{display:flex;align-items:center;justify-content:space-between;margin-top:12px;font-size:13px;color:#d0c5ba}
.api-market-layout{display:grid;grid-template-columns:140px minmax(0,1fr);gap:0;border:1px solid rgba(255,168,89,.1);border-radius:10px;overflow:visible;background:rgba(10,10,10,.96)}.api-market-sidebar{padding:12px 10px;border-right:1px solid rgba(255,255,255,.05);border-radius:0;background:#080808;overflow-y:hidden}.api-market-search{width:100%;height:31px;padding:0 10px 0 28px;border-radius:7px;border:1px solid rgba(255,255,255,.05);background:rgba(255,255,255,.03);color:#ece4dc;font-size:11px;background-image:radial-gradient(circle at 10px 50%,rgba(255,255,255,.45) 0 1px,transparent 1.5px),linear-gradient(transparent,transparent);background-repeat:no-repeat}.api-market-filter-group{margin-top:12px}.api-market-filter-title{margin-bottom:7px;font-size:10px;line-height:1.4;color:#8f857d;font-weight:700;letter-spacing:.5px;text-transform:uppercase}
.api-filter-item{width:100%;display:flex;justify-content:space-between;align-items:center;min-height:28px;padding:5px 9px;border:none;border-radius:7px;background:transparent;color:#c4b8ad;font-size:11px;line-height:1.35;cursor:pointer}.api-filter-item.on{background:rgba(201,132,38,.18);color:#f4b05c;font-weight:600}.api-filter-item span{color:#8f857d;font-size:10px}.api-filter-item.on span{background:#e6a14d;color:#16120f;border-radius:999px;padding:1px 6px;font-weight:700}.api-market-endpoint-card{margin-top:12px;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.05);background:rgba(255,255,255,.03)}.api-market-endpoint-title{font-size:10px;font-weight:700;color:#d9cbb8}.api-market-endpoint-value{margin-top:6px;font-size:10px;line-height:1.45;color:#f0ab62;word-break:break-all;cursor:pointer}.api-market-endpoint-sub{margin-top:4px;font-size:9.5px;line-height:1.4;color:#79716b}
.api-market-main{padding:0;border-radius:0;background:transparent;border:none;box-shadow:none}.api-market-main__head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px 14px;border-bottom:1px solid rgba(255,255,255,.05);background:#080808}.api-market-total{display:inline-flex;align-items:center;height:20px;margin-left:8px;padding:0 8px;border-radius:999px;background:rgba(201,132,38,.18);color:#f0ab62;font-size:10px}
.api-market-list-stack{display:flex;flex-direction:column;flex:1}.api-market-card{border-bottom:1px solid rgba(255,255,255,.05);transition:border-color .2s,background .2s}.api-market-card.open{background:rgba(255,255,255,.015);border-color:rgba(241,167,95,.28)}.api-market-card:last-child{border-bottom:none}
.api-market-model-row{width:100%;display:grid;grid-template-columns:minmax(0,1fr) 140px 84px 12px;align-items:center;gap:10px;padding:12px 14px;border:none;background:transparent;color:inherit;text-align:left;cursor:pointer}.api-market-model-row__left{display:flex;gap:10px;align-items:center;min-width:0}.api-market-model-copy{min-width:0}.api-market-model-icon{width:38px;height:38px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:20px;flex:none;box-shadow:0 0 0 1px rgba(255,255,255,.04) inset;background:rgba(255,255,255,.06)}.api-market-model-icon.is-openai{background:rgba(0,0,0,.35)}.api-market-model-icon.is-anthropic{background:rgba(255,165,0,.12)}.api-market-model-icon.is-deepseek{background:rgba(59,130,246,.12)}.api-market-model-icon.is-google{background:rgba(59,130,246,.1)}.api-market-model-icon.is-qwen{background:rgba(249,115,22,.1)}
.api-market-model-name-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.api-market-model-name{font-size:13px;line-height:1.35;font-weight:700;color:#f5eee6}.api-market-model-vendor{margin-left:4px;font-size:10px;line-height:1.3;color:#8f857d;font-weight:600}.api-market-copy-btn{border:none;background:none;padding:0;color:#7f7670;font-size:11px;cursor:pointer}.api-market-model-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}.api-market-tag{height:16px;padding:0 6px;border-radius:999px;background:rgba(255,255,255,.05);font-size:9px;line-height:16px;color:#d1c5ba}.api-market-model-desc{margin-top:3px;font-size:10px;line-height:1.45;color:#8f857d}.api-market-model-price{text-align:right;font-size:12px;line-height:1.5;color:#e2d8cf}.api-market-model-price div+div{margin-top:3px}.api-market-model-price span{display:inline-block;min-width:28px;color:#8f857d;font-size:11px}.api-market-model-price strong{color:#f0ab62;font-weight:700;font-size:13px}.api-market-model-rating{text-align:right}.api-market-rating-stars{font-size:10px;line-height:1;color:#f2ad64}.api-market-rating-score{margin-top:4px;font-size:10px;line-height:1.3;color:#d4c7bb}.api-market-rating-context{margin-top:2px;font-size:9px;line-height:1.3;color:#8f857d}.api-market-chevron{color:#80756e;font-size:10px;line-height:1}
.api-market-card__detail{padding:0 14px 13px;border-top:1px solid rgba(255,255,255,.05)}.api-market-metric-strip{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;padding-top:12px}.api-market-metric-strip>div{padding:9px 6px;border-radius:8px;background:rgba(255,255,255,.03);text-align:center}.api-market-metric-strip strong{display:block;font-size:12px;line-height:1.3;color:#f2b16d}.api-market-metric-strip span{display:block;margin-top:2px;font-size:9px;line-height:1.3;color:#857b74}
.api-market-feature-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}.api-market-feature-title{margin-bottom:8px;font-size:11px;line-height:1.4;font-weight:700;color:#d0c5ba}.api-market-kv{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04);font-size:10px;line-height:1.45;color:#8f857d}.api-market-kv strong{color:#ede5dd}.api-market-review-box{margin-top:12px}.api-market-review{padding:10px 11px;border-radius:8px;background:rgba(255,255,255,.03);font-size:10px;color:#cbbfb2}.api-market-review-head{display:flex;align-items:center;gap:6px;margin-bottom:4px}.api-market-review-head span:last-child{font-size:10px;color:#8f857d}.api-market-review p{margin:0;font-size:11px;line-height:1.55;color:#cbbfb2}.api-market-review--empty{color:#8f857d}.api-market-review-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.api-market-empty{padding:32px 18px}
.api-access-modal-box{width:min(860px,calc(100vw - 40px));background:#171311;border:1px solid rgba(255,168,89,.18)}.api-endpoint-box--modal{margin:0 0 14px}.api-code-tabs{margin-bottom:12px}.api-code-box{margin-top:0}
@media (max-width: 1180px){.api-metric-grid,.api-market-metric-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.api-table__head,.api-table__row{grid-template-columns:2fr 1fr 1.4fr 1.2fr 1.3fr}.api-form-grid--four{grid-template-columns:repeat(2,minmax(0,1fr))}.api-market-layout{grid-template-columns:1fr}.api-market-sidebar{order:2}.api-market-main{order:1}}
@media (max-width: 820px){.api-panel{padding:14px}.api-metric-grid,.api-key-balance-row,.api-route-metrics,.api-form-grid--two,.api-form-grid--three,.api-market-feature-grid,.api-market-metric-strip{grid-template-columns:1fr}.api-chart-toolbar,.quota-progress-head,.api-key-card__head,.api-market-main__head,.api-route-card__summary,.api-switch-card{flex-direction:column;align-items:flex-start}.api-chart-controls,.api-key-card__actions{width:100%}.api-tabs{width:100%}.api-table__head{display:none}.api-table__row{grid-template-columns:1fr;row-gap:8px}.api-market-model-row{grid-template-columns:1fr;align-items:flex-start}.api-market-model-price,.api-market-model-rating{text-align:left}}

/* ══ 账号安全 & 隐私设置面板样式 ══ */
.sec-card-title {
  font-size: 12px; font-weight: 600; color: var(--tx);
  margin-bottom: 12px; text-transform: uppercase; letter-spacing: .04em;
}
.sec-form-row { margin-bottom: 12px; }
.sec-label { display: block; font-size: 11.5px; color: var(--tx2); margin-bottom: 5px; }
.sec-strength-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.sec-strength-label { font-size: 10.5px; color: var(--tx3); white-space: nowrap; }
.sec-strength-bar { flex: 1; height: 4px; background: var(--s3); border-radius: 2px; overflow: hidden; }
.sec-strength-fill { height: 100%; border-radius: 2px; transition: width .3s, background .3s; }
.strength-weak { background: var(--red); }
.strength-medium { background: #f59e0b; }
.strength-strong { background: #22c55e; }
.sec-strength-text { font-size: 10.5px; white-space: nowrap; }
.text-weak { color: var(--red); }
.text-medium { color: #f59e0b; }
.text-strong { color: #22c55e; }

.sec-toggle-row {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; padding: 8px 0;
}
.sec-toggle-row + .sec-toggle-row { border-top: .5px solid var(--bd); margin-top: 2px; padding-top: 10px; }
.sec-toggle-main { font-size: 12.5px; color: var(--tx); margin-bottom: 3px; }
.sec-toggle-sub { font-size: 11px; color: var(--tx3); }

.sec-device-item {
  display: flex; align-items: center; gap: 10px; padding: 8px 0;
}
.sec-device-item + .sec-device-item { border-top: .5px solid var(--bd); }
.sec-device-icon { font-size: 20px; width: 32px; text-align: center; }
.sec-device-info { flex: 1; }
.sec-device-name { font-size: 12.5px; color: var(--tx); }
.sec-device-meta { font-size: 11px; color: var(--tx3); }
.sec-badge {
  font-size: 10px; padding: 2px 7px; border-radius: 10px; white-space: nowrap; flex-shrink: 0;
}
.sec-badge-current {
  background: rgba(34,197,94,.15); color: #22c55e; border: .5px solid rgba(34,197,94,.3);
}

.sec-binding-item {
  display: flex; align-items: center; gap: 12px; padding: 8px 0;
}
.sec-binding-icon {
  width: 36px; height: 36px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  font-size: 18px; flex-shrink: 0;
}
.sec-binding-info { flex: 1; }
.sec-binding-name { font-size: 12.5px; color: var(--tx); font-weight: 500; }
.sec-binding-desc { font-size: 11px; color: var(--tx3); }
.sec-binding-sep { height: .5px; background: var(--bd); margin: 2px 0; }
.sec-binding-note {
  margin-top: 14px; font-size: 11.5px; color: var(--tx3); line-height: 1.8;
}
.sec-danger-card { border-color: rgba(239,68,68,.25); }

.sec-radio-group { display: flex; gap: 16px; flex-wrap: wrap; }
.sec-radio-item {
  display: flex; align-items: center; gap: 5px;
  font-size: 12px; color: var(--tx2); cursor: pointer;
}
.sec-radio-item input[type="radio"] { accent-color: var(--amber); }

/* ── 修改密码折叠卡片 ── */
.sec-pwd-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  padding: 2px 0;
  user-select: none;
  transition: opacity .15s;
}
.sec-pwd-header:hover { opacity: .8; }
.sec-pwd-header-left { flex: 1; }
.sec-pwd-header-desc {
  font-size: 11px;
  color: var(--tx3);
  margin-top: 3px;
}
.sec-pwd-toggle-icon {
  font-size: 14px;
  color: var(--tx3);
  transition: transform .2s ease;
  flex-shrink: 0;
  margin-left: 12px;
}
.sec-pwd-toggle-open {
  transform: rotate(90deg);
}
.sec-pwd-body {
  margin-top: 14px;
  padding-top: 14px;
  border-top: .5px solid var(--bd);
  animation: mIn .17s ease;
}
.sec-pwd-verified-badge {
  font-size: 11.5px;
  color: #22c55e;
  margin-bottom: 12px;
  padding: 6px 10px;
  background: rgba(34, 197, 94, 0.06);
  border: .5px solid rgba(34, 197, 94, 0.15);
  border-radius: 6px;
}

/* ── 手机号绑定 ── */
.sec-phone-form {
  margin-top: 12px;
  padding-top: 12px;
  border-top: .5px solid var(--bd);
  animation: mIn .17s ease;
}

.sec-phone-hint {
  font-size: 11.5px;
  color: var(--tx3);
  margin-bottom: 10px;
  padding: 8px 10px;
  background: rgba(239, 143, 107, 0.06);
  border: .5px solid rgba(239, 143, 107, 0.15);
  border-radius: 6px;
}

.sec-code-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.sec-code-input {
  flex: 1;
}

.sec-code-btn {
  white-space: nowrap;
  flex-shrink: 0;
  min-width: 96px;
  text-align: center;
  justify-content: center;
}

.sec-phone-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

/* ── 提现分步引导 ── */
.withdraw-steps {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  margin-bottom: 18px;
  padding: 12px 0 4px;
}

.ws-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  opacity: 0.45;
  transition: opacity 0.2s ease;
}

.ws-item.on,
.ws-item.done {
  opacity: 1;
}

.ws-dot {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid var(--bd2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  color: var(--tx3);
  transition: all 0.2s ease;
}

.ws-item.on .ws-dot {
  border-color: var(--amber);
  color: var(--amber);
  background: rgba(239, 143, 107, 0.1);
}

.ws-item.done .ws-dot {
  border-color: var(--green);
  color: var(--green);
  background: rgba(34, 197, 94, 0.1);
}

.ws-label {
  font-size: 10px;
  color: var(--tx3);
  white-space: nowrap;
}

.ws-item.on .ws-label {
  color: var(--al);
  font-weight: 500;
}

.ws-item.done .ws-label {
  color: var(--green);
}

.ws-line {
  flex: 1;
  max-width: 48px;
  min-width: 20px;
  height: 1.5px;
  background: var(--bd2);
  margin: 0 6px;
  margin-bottom: 18px;
  transition: background 0.2s ease;
}

.ws-line.done {
  background: var(--green);
}

.withdraw-step-body {
  animation: mIn 0.17s ease;
}

.ws-notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 11.5px;
  line-height: 1.5;
  margin-bottom: 12px;
}

.ws-notice-warn {
  background: rgba(239, 143, 107, 0.08);
  border: 0.5px solid rgba(239, 143, 107, 0.2);
  color: var(--al);
}

.ws-notice-info {
  background: rgba(59, 130, 246, 0.06);
  border: 0.5px solid rgba(59, 130, 246, 0.15);
  color: var(--tx2);
}

.withdraw-quick-amounts {
  display: flex;
  gap: 6px;
  margin: 8px 0 12px;
  flex-wrap: wrap;
}

.wm-bank-card {
  text-align: left;
  padding: 11px 13px;
}

.wm-bank-name {
  font-weight: 600;
  font-size: 12.5px;
  color: var(--tx);
  margin-bottom: 3px;
}

.wm-bank-info {
  font-size: 11px;
  color: var(--tx3);
  display: flex;
  align-items: center;
  gap: 6px;
}

.wm-bank-default {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 9px;
  background: rgba(239, 143, 107, 0.12);
  color: var(--al);
  font-weight: 500;
}

/* ══ 自定义下拉组件 ══ */
.custom-select {
  position: relative;
  width: 100%;
}
.custom-select__trigger {
  width: 100%;
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 6px;
  padding: 7px 28px 7px 10px;
  color: var(--tx);
  font-size: 12px;
  font-family: var(--fn);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: border-color .15s, box-shadow .15s;
  user-select: none;
  min-height: 32px;
}
.custom-select__trigger:hover {
  border-color: var(--bd3);
}
.custom-select.open .custom-select__trigger {
  border-color: var(--amber);
  box-shadow: 0 0 0 2px var(--ad);
}
.custom-select__trigger span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.custom-select__trigger span.placeholder {
  color: var(--tx3);
}
.custom-select__arrow {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--tx3);
  transition: transform .2s ease;
  flex-shrink: 0;
}
.custom-select.open .custom-select__arrow {
  transform: translateY(-50%) rotate(180deg);
}
.custom-select__dropdown {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: var(--s1);
  border: .5px solid var(--bd2);
  border-radius: 8px;
  padding: 4px;
  z-index: 120;
  box-shadow: var(--surface-shadow);
  animation: csDropIn .14s ease;
}
.custom-select.open .custom-select__dropdown {
  display: block;
}
.custom-select__dropdown--scrollable {
  max-height: 200px;
  overflow-y: auto;
}
.custom-select__option {
  padding: 7px 10px;
  font-size: 12px;
  color: var(--tx2);
  border-radius: 5px;
  cursor: pointer;
  transition: all .12s;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.custom-select__option:hover {
  background: var(--s2);
  color: var(--tx);
}
.custom-select__option.active {
  background: var(--ad);
  color: var(--al);
  font-weight: 500;
}
/* 紧凑变体（优先级/重试次数等小字段） */
.custom-select--compact .custom-select__trigger {
  font-size: 11px;
  padding: 4px 24px 4px 6px;
  min-height: 26px;
}
.custom-select--compact .custom-select__arrow {
  right: 6px;
}
.custom-select--compact .custom-select__option {
  padding: 5px 8px;
  font-size: 11px;
}
@keyframes csDropIn {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

</style>

<style>
/* ── ProfileView API 管理 Light 主题覆盖（非 scoped，避免编译器剥离类名） ── */
:root[data-theme='light'] .api-panel{background:transparent}
:root[data-theme='light'] .api-overview-card,:root[data-theme='light'] .api-chart-panel,:root[data-theme='light'] .api-config-card,:root[data-theme='light'] .api-key-card,:root[data-theme='light'] .api-market-main,:root[data-theme='light'] .api-market-sidebar,:root[data-theme='light'] .quota-progress-card,:root[data-theme='light'] .api-distribution-card,:root[data-theme='light'] .api-route-card,:root[data-theme='light'] .api-access-modal-box{background:linear-gradient(180deg,rgba(255,255,255,.98),rgba(248,243,236,.96));border-color:rgba(112,101,89,.12);box-shadow:0 18px 40px rgba(112,101,89,.08)}
:root[data-theme='light'] .api-market-layout{background:rgba(255,255,255,.96);border-color:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-market-sidebar,:root[data-theme='light'] .api-market-main__head{background:rgba(251,248,243,.98);border-color:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-market-card.open,:root[data-theme='light'] .api-route-card__body,:root[data-theme='light'] .api-create-panel__body{background:rgba(251,248,243,.75)}
:root[data-theme='light'] .api-market-endpoint-card,:root[data-theme='light'] .api-market-review,:root[data-theme='light'] .api-market-metric-strip>div,:root[data-theme='light'] .api-route-metrics>div,:root[data-theme='light'] .api-key-balance-item,:root[data-theme='light'] .api-key-secret-box,:root[data-theme='light'] .quota-note-bar{background:rgba(245,238,230,.92);border-color:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-config-input,:root[data-theme='light'] .api-choice-pill,:root[data-theme='light'] .api-check-pill,:root[data-theme='light'] .api-market-search{background:rgba(255,255,255,.92);border-color:rgba(112,101,89,.14);color:var(--tx)}
:root[data-theme='light'] .api-overview-card__label,:root[data-theme='light'] .api-overview-card__sub,:root[data-theme='light'] .api-form-hint,:root[data-theme='light'] .quota-used-meta,:root[data-theme='light'] .api-table__head,:root[data-theme='light'] .api-table__sub,:root[data-theme='light'] .api-market-filter-title,:root[data-theme='light'] .api-market-model-desc,:root[data-theme='light'] .api-market-rating-context,:root[data-theme='light'] .api-market-endpoint-sub,:root[data-theme='light'] .api-key-card__sub,:root[data-theme='light'] .api-key-secret-label,:root[data-theme='light'] .api-key-secret-meta,:root[data-theme='light'] .api-key-balance-item span,:root[data-theme='light'] .api-key-meta-row,:root[data-theme='light'] .api-key-usage-head,:root[data-theme='light'] .api-key-usage-foot,:root[data-theme='light'] .api-route-card__sub,:root[data-theme='light'] .api-route-metrics span,:root[data-theme='light'] .api-route-toggle,:root[data-theme='light'] .api-market-kv,:root[data-theme='light'] .api-market-review,:root[data-theme='light'] .quota-progress-summary,:root[data-theme='light'] .usage-chart-legend{color:var(--tx2)}
:root[data-theme='light'] .api-overview-card__value,:root[data-theme='light'] .api-table__row,:root[data-theme='light'] .api-table__title,:root[data-theme='light'] .api-market-model-name,:root[data-theme='light'] .api-market-model-price,:root[data-theme='light'] .api-market-rating-score,:root[data-theme='light'] .api-market-kv strong,:root[data-theme='light'] .api-key-card__title,:root[data-theme='light'] .api-key-secret-value,:root[data-theme='light'] .api-key-balance-item strong,:root[data-theme='light'] .api-route-card__title,:root[data-theme='light'] .api-route-metrics strong,:root[data-theme='light'] .api-create-panel__toggle,:root[data-theme='light'] .api-create-panel__text strong{color:var(--tx)}
:root[data-theme='light'] .api-overview-card__meta,:root[data-theme='light'] .api-route-card__model,:root[data-theme='light'] .api-table__remain strong{color:var(--green)}
:root[data-theme='light'] .api-overview-card.is-cost .api-overview-card__value,:root[data-theme='light'] .api-overview-card.is-cost .api-overview-card__meta,:root[data-theme='light'] .api-route-card__price,:root[data-theme='light'] .api-market-model-price strong,:root[data-theme='light'] .api-market-total,:root[data-theme='light'] .api-market-endpoint-value,:root[data-theme='light'] .api-key-meta-row strong,:root[data-theme='light'] .api-key-usage-foot strong{color:var(--amber)}
:root[data-theme='light'] .api-overview-card__icon,:root[data-theme='light'] .api-market-copy-btn,:root[data-theme='light'] .api-eye-btn,:root[data-theme='light'] .api-create-panel__arrow,:root[data-theme='light'] .api-market-chevron{color:var(--tx3)}
:root[data-theme='light'] .quota-progress-track,:root[data-theme='light'] .ratio-bar,:root[data-theme='light'] .api-key-usage-track,:root[data-theme='light'] .usage-bar-track-wide{background:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-route-banner{background:rgba(201,120,82,.10);border-color:rgba(201,120,82,.18);color:var(--tx2)}
:root[data-theme='light'] .api-filter-item{color:var(--tx2)}
:root[data-theme='light'] .api-filter-item span{color:var(--tx3)}
:root[data-theme='light'] .api-filter-item.on{background:rgba(201,120,82,.12);color:var(--amber)}
:root[data-theme='light'] .api-filter-item.on span{background:var(--amber);color:#fff}
:root[data-theme='light'] .api-state-pill{background:rgba(112,101,89,.08);color:var(--tx2)}
:root[data-theme='light'] .quota-note-bar{color:var(--tx2);background:rgba(245,238,230,.80)}
:root[data-theme='light'] .api-table__head{border-bottom-color:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-table__row{border-bottom-color:rgba(112,101,89,.08);color:var(--tx)}
:root[data-theme='light'] .api-table__cost{color:var(--amber)}
:root[data-theme='light'] .api-market-card{border-bottom-color:rgba(112,101,89,.08)}
:root[data-theme='light'] .api-market-card.open{border-color:rgba(201,120,82,.22)}
:root[data-theme='light'] .api-market-card__detail{border-top-color:rgba(112,101,89,.08)}
:root[data-theme='light'] .api-market-feature-title{color:var(--tx)}
:root[data-theme='light'] .api-market-review p{color:var(--tx2)}
:root[data-theme='light'] .api-market-review--empty{color:var(--tx3)}
:root[data-theme='light'] .api-market-review-head span:last-child{color:var(--tx3)}
:root[data-theme='light'] .api-market-metric-strip strong{color:var(--amber)}
:root[data-theme='light'] .api-market-metric-strip span{color:var(--tx3)}
:root[data-theme='light'] .api-market-kv{border-bottom-color:rgba(112,101,89,.06)}
:root[data-theme='light'] .api-market-endpoint-title{color:var(--tx)}
:root[data-theme='light'] .api-key-provider-badge{background:rgba(245,238,230,.88);border-color:rgba(112,101,89,.10)}
:root[data-theme='light'] .api-key-alert{border-color:rgba(224,85,85,.28);background:rgba(224,85,85,.08);color:#c44}
:root[data-theme='light'] .api-save-btn{background:var(--amber);color:#fff}
:root[data-theme='light'] .api-create-panel__icon{background:rgba(201,120,82,.14)}
:root[data-theme='light'] .api-create-panel__text small{color:var(--tx3)}
:root[data-theme='light'] .api-create-panel__body{border-top-color:rgba(112,101,89,.08)}
:root[data-theme='light'] .api-check-line{color:var(--tx2)}
:root[data-theme='light'] .api-route-card{border-color:rgba(201,120,82,.18);background:linear-gradient(180deg,rgba(255,255,255,.98),rgba(248,243,236,.96))}
:root[data-theme='light'] .api-route-card__body{border-top-color:rgba(112,101,89,.08)}
:root[data-theme='light'] .api-route-card__icon{background:rgba(201,120,82,.10)}
:root[data-theme='light'] .api-route-card__summary{color:inherit}
:root[data-theme='light'] .api-config-input--large{color:var(--amber);background:rgba(255,255,255,.88);border-color:rgba(112,101,89,.14)}
:root[data-theme='light'] .api-choice-pill.on,:root[data-theme='light'] .api-check-pill.on{border-color:rgba(201,120,82,.38);background:rgba(201,120,82,.12);color:var(--amber)}
:root[data-theme='light'] .api-switch .switch-track{background:rgba(112,101,89,.18)}
:root[data-theme='light'] .api-secret-row{color:var(--tx2)}
:root[data-theme='light'] .usage-bar-fill{background:linear-gradient(180deg,var(--amber),#e8a96e 70%,#d4a070)}
:root[data-theme='light'] .legend-dot{background:var(--amber)}
:root[data-theme='light'] .api-market-model-row{color:inherit}
:root[data-theme='light'] .api-market-list-stack{border-color:rgba(112,101,89,.08)}

/* ══ Keys Tab 新样式 ══ */
.kv-new-key-card{padding:11px 13px;background:var(--s2);border:.5px solid var(--bd2);border-radius:10px;margin-bottom:0}
.kv-new-key-label{font-size:11px;font-weight:600;color:var(--tx2);margin-bottom:7px}
.kv-new-key-row{display:flex;gap:8px;align-items:center}
.kv-new-key-input{flex:1}
.kv-list{display:flex;flex-direction:column;gap:10px}
.kv-card{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;padding:13px}
.kv-card-head{display:flex;align-items:center;gap:8px;margin-bottom:9px;flex-wrap:wrap}
.kv-status-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
.kv-status-dot.is-green{background:var(--green)}
.kv-status-dot.is-amber{background:var(--amber)}
.kv-status-dot.is-red{background:var(--red)}
.kv-card-name{font-size:13px;font-weight:500;color:var(--tx);flex:1}
.kv-del-btn{color:var(--red)}
.kv-secret-row{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.kv-secret-input{flex:1}
.kv-stats-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.kv-stat{background:var(--s3);border-radius:6px;padding:8px}
.kv-stat-label{font-size:9.5px;color:var(--tx3);margin-bottom:2px}
.kv-stat-value{font-size:12.5px;font-weight:500;color:var(--tx)}
.kv-alert{margin-top:8px;padding:8px;border:.5px solid var(--red);border-radius:7px;background:var(--redd);font-size:11px;color:var(--red)}
/* 创建面板 */
.kv-create-panel{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;overflow:hidden;transition:all .3s ease}
.kv-create-header{padding:13px 15px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .15s}
.kv-create-icon{width:32px;height:32px;border-radius:8px;background:var(--ad);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}
.kv-create-copy{flex:1}
.kv-create-title{font-size:13px;font-weight:600;color:var(--tx)}
.kv-create-sub{font-size:10.5px;color:var(--tx3);margin-top:1px}
.kv-create-arrow{font-size:12px;color:var(--tx3);transition:transform .3s ease}
.kv-create-body{padding:0 15px 15px;border-top:.5px solid var(--bd)}
/* 区块头部 */
.kv-section-head{display:flex;align-items:center;gap:8px;margin:14px 0 12px}
.kv-section-head--bordered{padding-top:12px;border-top:.5px solid var(--bd);margin-top:6px}
.kv-section-icon{width:28px;height:28px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:13px;flex-shrink:0}
.kv-section-title{font-size:12.5px;font-weight:600;color:var(--tx)}
.kv-section-sub{font-size:10px;color:var(--tx3)}
/* 表单字段 */
.kv-field-label{display:block;font-size:11.5px;font-weight:600;color:var(--tx);margin-bottom:5px;margin-top:0}
.kv-field-hint{font-size:10px;color:var(--tx3);margin-top:4px;line-height:1.6}
/* 过期时间行 */
.kv-expire-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:5px}
.kv-expire-hint{font-size:10.5px;color:var(--tx3)}
.kv-expire-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
/* 无限额度开关行 */
.kv-unlimited-row{display:flex;align-items:center;gap:10px;margin-bottom:8px}
/* Toggle 开关（复用于 Keys 和路由 Tab） */
.kv-toggle{width:38px;height:20px;border-radius:10px;background:var(--s4);cursor:pointer;position:relative;transition:background .2s;flex-shrink:0}
.kv-toggle.on{background:var(--green)}
.kv-toggle-knob{width:16px;height:16px;border-radius:50%;background:#fff;position:absolute;top:2px;left:2px;transition:left .2s;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.kv-toggle.on .kv-toggle-knob{left:20px}
/* 提交按钮行 */
.kv-create-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:4px}

/* ══ 路由 Tab 新样式 ══ */
.rt-banner{font-size:11.5px;color:var(--tx2);margin-bottom:13px;line-height:1.7;background:var(--ad);border-radius:8px;padding:10px}
.rt-stack{display:flex;flex-direction:column;gap:8px}
.rt-card{background:var(--s2);border:.5px solid var(--bd);border-radius:10px;overflow:hidden;transition:border-color .2s}
.rt-card.open{border-color:rgba(212,132,74,.35)}
.rt-card-head{padding:12px 14px;cursor:pointer;display:flex;align-items:center;gap:10px;transition:background .15s}
.rt-card-icon{width:34px;height:34px;border-radius:8px;background:var(--ad);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}
.rt-card-info{flex:1}
.rt-card-title{font-size:12.5px;font-weight:600;color:var(--tx)}
.rt-card-sub{font-size:10.5px;color:var(--tx3);margin-top:1px}
.rt-card-meta{text-align:right;margin-right:8px}
.rt-card-model{font-size:11.5px;font-weight:500;color:var(--teal)}
.rt-card-price{font-size:10px;color:var(--green);margin-top:1px}
.rt-card-status{display:flex;align-items:center;gap:6px}
.rt-status-dot{width:8px;height:8px;border-radius:50%}
.rt-status-dot.is-green{background:var(--green)}
.rt-status-dot.is-gray{background:var(--s4)}
.rt-card-arrow{font-size:11px;color:var(--tx3);transition:transform .3s}
.rt-card-body{padding:0 14px 14px;border-top:.5px solid var(--bd)}
.rt-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}
.rt-form-cell{background:var(--s3);border-radius:7px;padding:9px}
.rt-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;margin-top:10px}
.rt-metric{background:var(--s3);border-radius:7px;padding:9px;text-align:center}
.rt-metric-label{font-size:10px;color:var(--tx3);margin-bottom:2px}
.rt-metric-value{font-size:14px;font-weight:600;color:var(--tx)}
.rt-toggle-row{display:flex;align-items:center;gap:8px}

/* ══ 浅色主题适配 ══ */
:root[data-theme='light'] .kv-card,:root[data-theme='light'] .kv-create-panel{background:var(--s1);border-color:var(--bd)}
:root[data-theme='light'] .kv-stat,:root[data-theme='light'] .rt-form-cell,:root[data-theme='light'] .rt-metric{background:var(--s3)}
:root[data-theme='light'] .kv-alert{border-color:rgba(224,85,85,.28);background:rgba(224,85,85,.08);color:#c44}
:root[data-theme='light'] .kv-create-body{border-top-color:var(--bd)}
:root[data-theme='light'] .rt-card{background:var(--s1);border-color:var(--bd)}
:root[data-theme='light'] .rt-card.open{border-color:rgba(201,120,82,.28)}
:root[data-theme='light'] .rt-card-body{border-top-color:var(--bd)}
:root[data-theme='light'] .kv-toggle{background:var(--s4)}
:root[data-theme='light'] .kv-toggle.on{background:var(--green)}
/* 自定义下拉 Light 主题 */
:root[data-theme='light'] .custom-select__trigger{background:rgba(255,255,255,.92);border-color:rgba(112,101,89,.14);color:var(--tx)}
:root[data-theme='light'] .custom-select__trigger:hover{border-color:rgba(112,101,89,.28)}
:root[data-theme='light'] .custom-select.open .custom-select__trigger{border-color:var(--amber);box-shadow:0 0 0 2px rgba(201,120,82,.12)}
:root[data-theme='light'] .custom-select__trigger span.placeholder{color:var(--tx3)}
:root[data-theme='light'] .custom-select__dropdown{background:rgba(255,255,255,.98);border-color:rgba(112,101,89,.12);box-shadow:0 18px 40px rgba(112,101,89,.10)}
:root[data-theme='light'] .custom-select__option{color:var(--tx2)}
:root[data-theme='light'] .custom-select__option:hover{background:rgba(245,238,230,.88);color:var(--tx)}
:root[data-theme='light'] .custom-select__option.active{background:rgba(201,120,82,.12);color:var(--amber)}

/* 背景设置菜单（Teleport 到 body，必须用非 scoped 样式） */
.cover-setting-wrap-fixed {
  position: fixed;
  background: rgba(18, 18, 18, 0.96);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 10px;
  z-index: 9000;
  width: 180px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.5);
  box-sizing: border-box;
  overscroll-behavior: contain;
}
.cover-setting-wrap-fixed .cover-menu-section {
  margin-bottom: 10px;
}
.cover-setting-wrap-fixed .cover-menu-section:last-child {
  margin-bottom: 0;
}
.cover-setting-wrap-fixed .cover-menu-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
  margin-bottom: 7px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.cover-setting-wrap-fixed .cover-color-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}
.cover-setting-wrap-fixed .cover-color-swatch {
  width: 100%;
  aspect-ratio: 1;
  height: auto;
  border-radius: 6px;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform 0.15s, border-color 0.15s;
  padding: 0;
}
.cover-setting-wrap-fixed .cover-color-swatch:hover {
  transform: scale(1.1);
  border-color: rgba(255, 255, 255, 0.6);
}
.cover-setting-wrap-fixed .cover-color-swatch.active {
  border-color: #fff;
  box-shadow: 0 0 0 2px rgba(255,255,255,0.3);
}
.cover-setting-wrap-fixed .cover-menu-upload {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
  width: 100%;
  box-sizing: border-box;
}
.cover-setting-wrap-fixed .cover-menu-upload:hover {
  background: rgba(255, 255, 255, 0.13);
}
.cover-setting-wrap-fixed .hidden-input {
  display: none;
}
/* 菜单出现/消失动画（非 scoped） */
.cover-menu-enter-active,
.cover-menu-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}
.cover-menu-enter-from,
.cover-menu-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
.cover-menu-enter-to,
.cover-menu-leave-from {
  opacity: 1;
  transform: translateY(0);
}
</style>
