<!-- 中文：全局登录弹窗。支持账号密码、短信、OAuth 等多种登录方式。 -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AuthApi, SiteApi } from '@/api/endpoints'
import type { SiteStats } from '@/types'
import TermsModal from './TermsModal.vue'

const ui = useUiStore()
const auth = useAuthStore()

// ── 表单状态 ──────────────────────────────────────────────
type Tab = 'login' | 'register'
const activeTab = ref<Tab>('login')
const showForgot = ref(false)

// 右侧面板视图: 'form' = 默认表单, 'qr' = 二维码扫码
type RightView = 'form' | 'qr'
const rightView = ref<RightView>('form')
const qrProvider = ref<'wechat' | 'qq'>('wechat')
const qrLoading = ref(false)
const qrExpired = ref(false)

// 登录表单
const loginAccount = ref('')
const loginPassword = ref('')
const loginRemember = ref(false)
const showLoginPwd = ref(false)

// 注册表单
const regPhone = ref('')
const regCode = ref('')
const regUsername = ref('')
const regUsernameStatus = ref<'idle' | 'checking' | 'ok' | 'taken' | 'invalid'>('idle')
const regUsernameMessage = ref('')
const regPassword = ref('')
const regConfirmPwd = ref('')
const regNickname = ref('')
const regTermsAgreed = ref(false)
const showRegPwd = ref(false)
const showRegConfirmPwd = ref(false)

// 忘记密码表单
const forgotAccount = ref('')
const forgotCode = ref('')
const forgotNewPwd = ref('')
const forgotConfirmPwd = ref('')
const showForgotNewPwd = ref(false)

// 验证码倒计时
const regCodeCountdown = ref(0)
const forgotCodeCountdown = ref(0)

// 加载状态
const loading = ref(false)

// OAuth 加载中提示
const oauthRedirecting = ref(false)
const oauthRedirectProvider = ref('')

// 使用条款弹窗
const showTerms = ref(false)

// ── 首页统计（左侧三个指标） ─────────────────────────────
const stats = ref<SiteStats | null>(null)
const statsLoading = ref(false)

function formatStat(n: number | undefined): string {
  if (n == null) return '—'
  if (n >= 100000) return `${Math.floor(n / 1000)}K+`
  if (n >= 10000) return `${(n / 1000).toFixed(0)}K+`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K+`
  return String(n)
}

const STATS_CACHE_KEY = 'kapibala.siteStats.v1'
const STATS_CACHE_TTL = 24 * 60 * 60 * 1000 // 24 小时

async function loadStats() {
  // 先尝试 localStorage 缓存（24h）
  try {
    const raw = localStorage.getItem(STATS_CACHE_KEY)
    if (raw) {
      const cached = JSON.parse(raw) as { fetchedAt: number; data: SiteStats }
      if (Date.now() - cached.fetchedAt < STATS_CACHE_TTL) {
        stats.value = cached.data
        return
      }
    }
  } catch { /* noop */ }

  statsLoading.value = true
  try {
    const data = await SiteApi.stats()
    stats.value = data
    localStorage.setItem(STATS_CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), data }))
  } catch { /* 静默失败，左侧显示 — */ }
  finally { statsLoading.value = false }
}

onMounted(loadStats)
watch(() => ui.loginOpen, (v) => { if (v && !stats.value) loadStats() })

// ── 校验工具 ─────────────────────────────────────────────
const USERNAME_REGEX = /^[一-龥A-Za-z0-9_]{2,20}$/
const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/
const PHONE_REGEX = /^1[3-9]\d{9}$/

const regUsernameValid = computed(() => USERNAME_REGEX.test(regUsername.value))
const regPasswordValid = computed(() => PASSWORD_REGEX.test(regPassword.value))
const regConfirmValid = computed(() => regConfirmPwd.value.length > 0 && regConfirmPwd.value === regPassword.value)
const regPhoneValid = computed(() => PHONE_REGEX.test(regPhone.value))
const canRegister = computed(() =>
  regPhoneValid.value &&
  regCode.value.length === 6 &&
  regUsernameValid.value &&
  regUsernameStatus.value !== 'taken' &&
  regPasswordValid.value &&
  regConfirmValid.value &&
  regTermsAgreed.value
)

// 用户名实时检查（防抖）
let usernameCheckTimer: ReturnType<typeof setTimeout> | null = null
watch(regUsername, (val) => {
  if (usernameCheckTimer) clearTimeout(usernameCheckTimer)
  if (!val) { regUsernameStatus.value = 'idle'; regUsernameMessage.value = ''; return }
  if (!USERNAME_REGEX.test(val)) {
    regUsernameStatus.value = 'invalid'
    regUsernameMessage.value = '仅支持中文、英文、数字、下划线，长度 2-20'
    return
  }
  regUsernameStatus.value = 'checking'
  regUsernameMessage.value = '检查中…'
  usernameCheckTimer = setTimeout(async () => {
    try {
      const res = await AuthApi.checkUsername(val)
      if (regUsername.value !== val) return // 已变化，忽略
      if (res.available) { regUsernameStatus.value = 'ok'; regUsernameMessage.value = '可用' }
      else { regUsernameStatus.value = 'taken'; regUsernameMessage.value = res.message || '该用户名已被使用' }
    } catch {
      regUsernameStatus.value = 'idle'; regUsernameMessage.value = ''
    }
  }, 400)
})

// ── 监听弹窗开关，重置表单 ─────────────────────────────────
watch(() => ui.loginOpen, (v) => {
  if (!v) resetAll()
})

function resetAll() {
  activeTab.value = 'login'
  showForgot.value = false
  rightView.value = 'form'
  loginAccount.value = ''
  loginPassword.value = ''
  loginRemember.value = false
  showLoginPwd.value = false
  showRegPwd.value = false
  showRegConfirmPwd.value = false
  regPhone.value = ''
  regCode.value = ''
  regUsername.value = ''
  regUsernameStatus.value = 'idle'
  regUsernameMessage.value = ''
  regPassword.value = ''
  regConfirmPwd.value = ''
  regNickname.value = ''
  regTermsAgreed.value = false
  forgotAccount.value = ''
  forgotCode.value = ''
  forgotNewPwd.value = ''
  forgotConfirmPwd.value = ''
  showForgotNewPwd.value = false
  regCodeCountdown.value = 0
  forgotCodeCountdown.value = 0
  loading.value = false
  qrLoading.value = false
  qrExpired.value = false
  oauthRedirecting.value = false
  showTerms.value = false
}

// ── Tab 切换 ────────────────────────────────────────────
function switchTab(tab: Tab) {
  activeTab.value = tab
  showForgot.value = false
}

function showForgotPwd() { showForgot.value = true }
function showLoginForm() { showForgot.value = false; activeTab.value = 'login' }

// ── 返回表单（从二维码视图） ─────────────────────────────
function backToForm() {
  rightView.value = 'form'
  qrExpired.value = false
}

// ── 发送验证码 ──────────────────────────────────────────
function startCountdown(countdownRef: ReturnType<typeof ref<number>>) {
  countdownRef.value = 60
  const iv = setInterval(() => {
    const current = countdownRef.value ?? 0
    const next = current - 1
    countdownRef.value = next > 0 ? next : 0
    if (next <= 0) clearInterval(iv)
  }, 1000)
}

async function sendRegCode() {
  if (regCodeCountdown.value > 0) return
  if (!regPhoneValid.value) { ui.toast('请输入有效的手机号', 'error'); return }
  try {
    await AuthApi.sendSms(regPhone.value)
    startCountdown(regCodeCountdown)
    ui.toast('验证码已发送', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '发送失败，稍后重试', 'error')
  }
}

async function sendForgotCode() {
  if (forgotCodeCountdown.value > 0) return
  if (!PHONE_REGEX.test(forgotAccount.value)) { ui.toast('请输入有效的手机号', 'error'); return }
  try {
    await AuthApi.forgotSendCode(forgotAccount.value)
    startCountdown(forgotCodeCountdown)
    ui.toast('如该手机号已注册，验证码将在 60 秒内送达', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '发送失败，稍后重试', 'error')
  }
}

// ── 登录 ────────────────────────────────────────────────
async function doLogin() {
  if (loading.value) return
  loading.value = true
  try {
    const val = loginAccount.value.trim()
    const isEmail = /.+@.+\..+/.test(val)
    const isPhone = /^1[3-9]\d{9}$/.test(val)
    await auth.login({
      method: 'password',
      phone: isPhone ? val : undefined,
      email: isEmail ? val : undefined,
      username: (!isPhone && !isEmail) ? val : undefined,
      password: loginPassword.value
    })
    ui.toast('登录成功', 'success')
    ui.closeLogin()
  } catch (err: any) {
    const msg = err?.response?.data?.message || err?.message || '登录失败，请检查账号和密码'
    ui.toast(msg, 'error')
  } finally { loading.value = false }
}

// ── 注册 ────────────────────────────────────────────────
async function doRegister() {
  if (loading.value) return
  if (!regPhoneValid.value) { ui.toast('请输入有效的手机号', 'error'); return }
  if (regCode.value.length !== 6) { ui.toast('请输入 6 位验证码', 'error'); return }
  if (!regUsernameValid.value) { ui.toast('用户名仅支持中文、英文、数字、下划线，长度 2-20', 'error'); return }
  if (regUsernameStatus.value === 'taken') { ui.toast('用户名已被使用，请换一个', 'error'); return }
  if (!regPasswordValid.value) { ui.toast('密码至少 8 位，且需同时包含字母和数字', 'error'); return }
  if (!regConfirmValid.value) { ui.toast('两次密码不一致', 'error'); return }
  if (!regTermsAgreed.value) { ui.toast('请先阅读并同意使用条款', 'error'); return }
  loading.value = true
  try {
    await auth.register({
      phone: regPhone.value,
      code: regCode.value,
      username: regUsername.value,
      password: regPassword.value,
      confirmPassword: regConfirmPwd.value,
      nickname: regNickname.value || undefined,
      termsAgreed: true
    })
    ui.toast('注册成功，欢迎加入！', 'success')
    ui.closeLogin()
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '注册失败，请检查信息', 'error')
  } finally { loading.value = false }
}

// ── 重置密码 ─────────────────────────────────────────────
async function doResetPwd() {
  if (loading.value) return
  if (!PHONE_REGEX.test(forgotAccount.value)) { ui.toast('请输入有效的手机号', 'error'); return }
  if (forgotCode.value.length !== 6) { ui.toast('请输入 6 位验证码', 'error'); return }
  if (!PASSWORD_REGEX.test(forgotNewPwd.value)) { ui.toast('密码至少 8 位，且需同时包含字母和数字', 'error'); return }
  if (forgotNewPwd.value !== forgotConfirmPwd.value) { ui.toast('两次密码不一致', 'error'); return }
  loading.value = true
  try {
    await AuthApi.forgotReset({
      phone: forgotAccount.value,
      code: forgotCode.value,
      newPassword: forgotNewPwd.value,
      confirmPassword: forgotConfirmPwd.value
    })
    ui.toast('密码已重置，请用新密码登录', 'success')
    showLoginForm()
    loginAccount.value = forgotAccount.value
    loginPassword.value = ''
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '密码重置失败', 'error')
  } finally { loading.value = false }
}

// ── 自动填入测试账号 ─────────────────────────────────
function fillTestAccount() {
  loginAccount.value = 'admin12138'
  loginPassword.value = 'admin12138'
}

// ── 第三方登录 ──────────────────────────────────────────
// 微信/QQ → 右侧面板显示二维码
// Google/GitHub → 直接 OAuth 跳转
async function thirdPartyAuth(provider: string) {
  if (provider === 'wechat' || provider === 'qq') {
    // 在右侧面板内显示二维码
    qrProvider.value = provider as 'wechat' | 'qq'
    rightView.value = 'qr'
    qrExpired.value = false
    qrLoading.value = true
    // 模拟加载二维码（实际应调用后端获取二维码URL）
    setTimeout(() => { qrLoading.value = false }, 800)
  } else if (provider === 'google' || provider === 'github') {
    // 直接 OAuth 跳转
    oauthRedirecting.value = true
    oauthRedirectProvider.value = provider === 'google' ? 'Google' : 'GitHub'
    try {
      const { url } = await AuthApi.oauthUrl(provider)
      window.location.href = url
    } catch {
      oauthRedirecting.value = false
      ui.toast(`${oauthRedirectProvider.value} 登录通道暂未开放`, 'info')
    }
  }
}

// ── 刷新二维码 ──────────────────────────────────────────
function refreshQr() {
  qrExpired.value = false
  qrLoading.value = true
  setTimeout(() => { qrLoading.value = false }, 800)
}

// ── 二维码 Provider 信息 ────────────────────────────────
const providerInfo: Record<string, { name: string; color: string; tip: string }> = {
  wechat: { name: '微信', color: '#07C160', tip: '请使用微信扫描二维码登录' },
  qq: { name: 'QQ', color: '#1EBAFC', tip: '请使用 QQ 扫描二维码登录' }
}
</script>

<template>
  <!-- 登录遮罩层 -->
  <div id="login-page" :class="{ active: ui.loginOpen }" @click.self="ui.closeLogin()">
    <div class="login-modal">
      <!-- 关闭按钮 -->
      <button class="login-modal-close" @click="ui.closeLogin()">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>

      <div class="login-wrap">
        <!-- ── 左侧品牌区 ── -->
        <div class="login-left">
          <div style="text-align:center">
            <img class="brand-mascot" src="/capybara-mascot.png" alt="kapibala"
                 onerror="this.style.display='none'; const f=this.nextElementSibling; if(f) f.style.display='block';" />
            <div class="brand-mascot-fallback" style="display:none;font-size:52px;margin-bottom:16px">🦫</div>
            <div style="font-family:var(--fs);font-size:28px;font-weight:600;color:var(--al);margin-bottom:8px">kapibala 社区</div>
            <div style="font-size:14px;color:var(--tx2);margin-bottom:24px;max-width:340px;line-height:1.7">
              未来不是被预测的，是被探索出来的。<br>这里没有预言家，只有一群愿意迈出下一步的人。
            </div>
            <div class="brand-stats">
              <div class="stat-item" :title="stats?.updatedAt ? ('数据更新于 ' + new Date(stats.updatedAt).toLocaleString()) : ''">
                <div class="stat-num">{{ formatStat(stats?.activeUsers) }}</div>
                <div class="stat-label">活跃用户</div>
              </div>
              <div class="stat-item">
                <div class="stat-num">{{ formatStat(stats?.learningItems) }}</div>
                <div class="stat-label">学习内容</div>
              </div>
              <div class="stat-item">
                <div class="stat-num">{{ formatStat(stats?.aiResources) }}</div>
                <div class="stat-label">AI 资源</div>
              </div>
            </div>
            <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
              <span class="tag t-am">沉浸式 AI 编辑器</span>
              <span class="tag t-tl">知识树学习</span>
              <span class="tag t-bl">AI 资源和学习内容</span>
            </div>
          </div>
        </div>

        <!-- ── 右侧区域 ── -->
        <div class="login-right">
          <!-- ===== 表单视图 ===== -->
          <div v-if="rightView === 'form'" style="width:100%;max-width:300px">
            <div style="font-size:20px;font-weight:500;color:var(--tx);margin-bottom:4px">欢迎来到 kapibala</div>
            <div style="font-size:12px;color:var(--tx3);margin-bottom:20px">登录或注册，开启你的 AI 学习之旅</div>

            <!-- Tab 切换 -->
            <div class="login-tabs" v-if="!showForgot">
              <div class="login-tab" :class="{ on: activeTab === 'login' }" @click="switchTab('login')">登录</div>
              <div class="login-tab" :class="{ on: activeTab === 'register' }" @click="switchTab('register')">注册</div>
            </div>

            <!-- ── 登录表单 ── -->
            <div v-if="!showForgot && activeTab === 'login'">
              <span class="fl" style="margin-top:0">用户名 / 手机号 / 邮箱</span>
              <input class="fi" v-model="loginAccount" placeholder="请输入用户名、手机号或邮箱" @keyup.enter="doLogin" />
              <span class="fl">密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showLoginPwd ? 'text' : 'password'" v-model="loginPassword" placeholder="请输入密码" @keyup.enter="doLogin" />
                <button type="button" class="pwd-toggle" @click="showLoginPwd = !showLoginPwd" tabindex="-1">
                  <svg v-if="!showLoginPwd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
              <div style="display:flex;justify-content:space-between;margin-top:6px;margin-bottom:16px">
                <label style="font-size:10px;color:var(--tx3);display:flex;align-items:center;gap:4px;cursor:pointer">
                  <input type="checkbox" v-model="loginRemember" style="accent-color:var(--amber)" /> 记住登录
                </label>
                <span @click="showForgotPwd()" style="font-size:10px;color:var(--amber);cursor:pointer">忘记密码？</span>
              </div>
              <button class="btn btn-p" @click="doLogin" :disabled="loading" style="width:100%;justify-content:center;height:36px">
                {{ loading ? '登录中…' : '登录' }}
              </button>
              <!-- 测试账号提示 -->
              <div @click="fillTestAccount" class="test-account-hint">
                <div style="font-size:11px;color:var(--amber);font-weight:500;margin-bottom:2px">官方测试账号（点击自动填入）</div>
                <div style="font-size:10px;color:var(--tx3)">账号：admin12138 / 密码：admin12138</div>
              </div>
            </div>

            <!-- ── 注册表单 ── -->
            <div v-if="!showForgot && activeTab === 'register'">
              <span class="fl" style="margin-top:0">手机号</span>
              <input class="fi" v-model="regPhone" placeholder="请输入手机号" maxlength="11" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1">
                  <span class="fl" style="margin-top:0">验证码</span>
                  <input class="fi" v-model="regCode" placeholder="6位验证码" maxlength="6" />
                </div>
                <button class="btn btn-g btn-sm" :disabled="regCodeCountdown > 0 || !regPhoneValid" @click="sendRegCode" style="margin-top:15px;height:32px">
                  {{ regCodeCountdown > 0 ? `${regCodeCountdown}s` : '获取验证码' }}
                </button>
              </div>

              <span class="fl">用户名</span>
              <input class="fi" v-model="regUsername" placeholder="中文/英文/数字/下划线，2-20 位" maxlength="20" autocomplete="off" />
              <div v-if="regUsernameStatus !== 'idle'" class="field-hint" :class="{
                'hint-ok': regUsernameStatus === 'ok',
                'hint-bad': regUsernameStatus === 'taken' || regUsernameStatus === 'invalid',
                'hint-info': regUsernameStatus === 'checking'
              }">{{ regUsernameMessage }}</div>

              <span class="fl">设置密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showRegPwd ? 'text' : 'password'" v-model="regPassword" placeholder="至少8位，包含字母和数字" />
                <button type="button" class="pwd-toggle" @click="showRegPwd = !showRegPwd" tabindex="-1">
                  <svg v-if="!showRegPwd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>

              <span class="fl">确认密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showRegConfirmPwd ? 'text' : 'password'" v-model="regConfirmPwd" placeholder="请再次输入密码" />
                <button type="button" class="pwd-toggle" @click="showRegConfirmPwd = !showRegConfirmPwd" tabindex="-1">
                  <svg v-if="!showRegConfirmPwd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
              <div v-if="regConfirmPwd && !regConfirmValid" class="field-hint hint-bad">两次输入的密码不一致</div>

              <span class="fl">昵称（可选）</span>
              <input class="fi" v-model="regNickname" placeholder="不填则使用用户名作为昵称" maxlength="20" />

              <label class="terms-checkbox">
                <input type="checkbox" v-model="regTermsAgreed" />
                <span>我已阅读并同意 <a href="javascript:;" @click.prevent="showTerms = true">《kapibala 使用条款与免责声明》</a></span>
              </label>

              <button class="btn btn-p" @click="doRegister" :disabled="loading || !canRegister" style="width:100%;justify-content:center;height:36px;margin-top:14px">
                {{ loading ? '注册中…' : '注册' }}
              </button>
            </div>

            <!-- ── 忘记密码表单 ── -->
            <div v-if="showForgot">
              <div style="font-size:13px;font-weight:500;color:var(--tx);margin-bottom:12px">重置密码</div>
              <span class="fl" style="margin-top:0">注册手机号</span>
              <input class="fi" v-model="forgotAccount" placeholder="请输入注册时的手机号" maxlength="11" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1">
                  <span class="fl" style="margin-top:0">验证码</span>
                  <input class="fi" v-model="forgotCode" placeholder="6位验证码" maxlength="6" />
                </div>
                <button class="btn btn-g btn-sm" :disabled="forgotCodeCountdown > 0 || !forgotAccount" @click="sendForgotCode" style="margin-top:15px;height:32px">
                  {{ forgotCodeCountdown > 0 ? `${forgotCodeCountdown}s` : '获取验证码' }}
                </button>
              </div>
              <span class="fl">新密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showForgotNewPwd ? 'text' : 'password'" v-model="forgotNewPwd" placeholder="至少8位，包含字母和数字" />
                <button type="button" class="pwd-toggle" @click="showForgotNewPwd = !showForgotNewPwd" tabindex="-1">
                  <svg v-if="!showForgotNewPwd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
              <span class="fl">确认新密码</span>
              <input class="fi" type="password" v-model="forgotConfirmPwd" placeholder="再次输入新密码" />
              <button class="btn btn-p" @click="doResetPwd" :disabled="loading" style="width:100%;justify-content:center;height:36px;margin-top:16px">
                {{ loading ? '提交中…' : '重置密码' }}
              </button>
              <div style="text-align:center;margin-top:10px">
                <span @click="showLoginForm()" style="font-size:11px;color:var(--amber);cursor:pointer">← 返回登录</span>
              </div>
            </div>

            <!-- ── 第三方登录 ── -->
            <div class="oauth-section" v-if="!showForgot">
              <div class="oauth-divider"><span>其他登录方式</span></div>
              <div class="oauth-row">
                <!-- 微信 -->
                <div class="oauth-btn" @click="thirdPartyAuth('wechat')" title="微信登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#07C160"><path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/></svg>
                </div>
                <!-- QQ -->
                <div class="oauth-btn" @click="thirdPartyAuth('qq')" title="QQ登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#1EBAFC"><path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"/></svg>
                </div>
                <!-- Google -->
                <div class="oauth-btn oauth-btn-labeled" @click="thirdPartyAuth('google')" title="Google 登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#4285F4"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>
                </div>
                <!-- GitHub -->
                <div class="oauth-btn oauth-btn-labeled" @click="thirdPartyAuth('github')" title="GitHub 登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#e8e6e3"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
                </div>
              </div>
            </div>
          </div>

          <!-- ===== 二维码视图（微信/QQ） ===== -->
          <div v-else-if="rightView === 'qr'" class="qr-panel">
            <!-- 返回按钮 -->
            <button class="qr-back" @click="backToForm" title="返回">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            </button>

            <!-- Provider 图标 -->
            <div class="qr-provider-icon" :style="{ background: providerInfo[qrProvider]?.color + '18' }">
              <svg v-if="qrProvider === 'wechat'" viewBox="0 0 24 24" fill="#07C160" width="32" height="32"><path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/></svg>
              <svg v-else viewBox="0 0 24 24" fill="#1EBAFC" width="32" height="32"><path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"/></svg>
            </div>

            <div class="qr-title">{{ providerInfo[qrProvider]?.name }} 登录</div>
            <div class="qr-subtitle">{{ providerInfo[qrProvider]?.tip }}</div>

            <!-- 二维码区域 -->
            <div class="qr-code-box">
              <div v-if="qrLoading" class="qr-loading">
                <svg class="qr-spinner" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
              </div>
              <div v-else-if="qrExpired" class="qr-expired" @click="refreshQr">
                <div style="font-size:12px;color:var(--tx2);margin-bottom:8px">二维码已过期</div>
                <div class="qr-refresh-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                  <span>点击刷新</span>
                </div>
              </div>
              <div v-else class="qr-placeholder">
                <!-- 模拟二维码图案 -->
                <svg width="120" height="120" viewBox="0 0 120 120" fill="none">
                  <rect width="120" height="120" rx="4" fill="white"/>
                  <rect x="10" y="10" width="30" height="30" rx="2" fill="#333"/>
                  <rect x="14" y="14" width="22" height="22" rx="1" fill="white"/>
                  <rect x="18" y="18" width="14" height="14" rx="1" fill="#333"/>
                  <rect x="80" y="10" width="30" height="30" rx="2" fill="#333"/>
                  <rect x="84" y="14" width="22" height="22" rx="1" fill="white"/>
                  <rect x="88" y="18" width="14" height="14" rx="1" fill="#333"/>
                  <rect x="10" y="80" width="30" height="30" rx="2" fill="#333"/>
                  <rect x="14" y="84" width="22" height="22" rx="1" fill="white"/>
                  <rect x="18" y="88" width="14" height="14" rx="1" fill="#333"/>
                  <rect x="46" y="10" width="6" height="6" fill="#333"/>
                  <rect x="56" y="10" width="6" height="6" fill="#333"/>
                  <rect x="46" y="20" width="6" height="6" fill="#333"/>
                  <rect x="66" y="20" width="6" height="6" fill="#333"/>
                  <rect x="46" y="46" width="6" height="6" fill="#333"/>
                  <rect x="56" y="46" width="6" height="6" fill="#333"/>
                  <rect x="66" y="46" width="6" height="6" fill="#333"/>
                  <rect x="46" y="56" width="6" height="6" fill="#333"/>
                  <rect x="56" y="56" width="6" height="6" fill="#333"/>
                  <rect x="46" y="66" width="6" height="6" fill="#333"/>
                  <rect x="56" y="66" width="6" height="6" fill="#333"/>
                  <rect x="66" y="56" width="6" height="6" fill="#333"/>
                  <rect x="80" y="46" width="6" height="6" fill="#333"/>
                  <rect x="90" y="46" width="6" height="6" fill="#333"/>
                  <rect x="100" y="46" width="6" height="6" fill="#333"/>
                  <rect x="80" y="56" width="6" height="6" fill="#333"/>
                  <rect x="100" y="56" width="6" height="6" fill="#333"/>
                  <rect x="80" y="80" width="6" height="6" fill="#333"/>
                  <rect x="90" y="80" width="6" height="6" fill="#333"/>
                  <rect x="100" y="80" width="6" height="6" fill="#333"/>
                  <rect x="80" y="90" width="6" height="6" fill="#333"/>
                  <rect x="100" y="90" width="6" height="6" fill="#333"/>
                  <rect x="80" y="100" width="6" height="6" fill="#333"/>
                  <rect x="90" y="100" width="6" height="6" fill="#333"/>
                  <rect x="100" y="100" width="6" height="6" fill="#333"/>
                  <rect x="46" y="80" width="6" height="6" fill="#333"/>
                  <rect x="56" y="90" width="6" height="6" fill="#333"/>
                  <rect x="66" y="80" width="6" height="6" fill="#333"/>
                  <rect x="66" y="100" width="6" height="6" fill="#333"/>
                </svg>
              </div>
            </div>

            <div class="qr-meta">
              <span>二维码有效期 5 分钟</span>
              <button class="qr-refresh-icon" @click="refreshQr" title="刷新二维码">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 使用条款弹窗 -->
  <TermsModal :open="showTerms" @close="showTerms = false" />

  <!-- OAuth 跳转中遮罩 -->
  <Transition name="fade">
    <div v-if="oauthRedirecting" class="oauth-redirect-overlay">
      <div class="oauth-redirect-box">
        <svg class="qr-spinner" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--amber)" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
        <div style="margin-top:12px;font-size:13px;color:var(--tx)">正在跳转到 {{ oauthRedirectProvider }} 授权页面…</div>
        <div style="margin-top:4px;font-size:11px;color:var(--tx3)">请在弹出的页面中完成登录</div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* ── 登录遮罩 ── */
#login-page {
  display: none;
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0,0,0,0.7);
  align-items: center;
  justify-content: center;
}
#login-page.active { display: flex; }

.login-modal {
  background: var(--bg);
  border-radius: 16px;
  overflow: hidden;
  display: flex;
  width: 760px;
  max-width: 95vw;
  max-height: 90vh;
  box-shadow: 0 20px 60px rgba(0,0,0,0.5);
  position: relative;
}

.login-modal-close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--s2);
  border: none;
  color: var(--tx2);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1;
  transition: all .15s;
}
.login-modal-close:hover { background: var(--s3); color: var(--tx); }

.login-wrap {
  display: flex;
  width: 100%;
  min-height: 480px;
}

.login-left {
  flex: 1;
  background: linear-gradient(135deg, #1a1200 0%, #2a1c00 40%, #1a0e1a 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px;
}

.login-right {
  width: 360px;
  background: var(--s1);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 36px;
  border-left: .5px solid var(--bd);
  overflow-y: auto;
  max-height: 90vh;
}

/* ── Tab 切换 ── */
.login-tabs {
  display: flex;
  gap: 0;
  margin-bottom: 24px;
  background: var(--s2);
  border-radius: 8px;
  padding: 3px;
  width: 100%;
}
.login-tab {
  flex: 1;
  padding: 8px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--tx2);
  cursor: pointer;
  border-radius: 6px;
  transition: all .15s;
}
.login-tab.on {
  background: var(--amber);
  color: #1a0e00;
  font-weight: 500;
}

/* ── 第三方登录区域 ── */
.oauth-section {
  margin-top: 20px;
}
.oauth-divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
.oauth-divider::before,
.oauth-divider::after {
  content: '';
  flex: 1;
  height: .5px;
  background: var(--bd);
}
.oauth-divider span {
  font-size: 10px;
  color: var(--tx3);
  white-space: nowrap;
}
.oauth-row {
  display: flex;
  gap: 12px;
  justify-content: center;
}
.oauth-btn {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--s2);
  border: .5px solid var(--bd);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all .2s;
  padding: 8px;
}
.oauth-btn:hover {
  background: var(--s3);
  transform: scale(1.08);
  box-shadow: 0 2px 8px rgba(0,0,0,0.3);
}
.oauth-btn svg {
  width: 20px;
  height: 20px;
  display: block;
}

/* ── 密码输入框 ── */
.pwd-wrap {
  position: relative;
  width: 100%;
}
.pwd-input {
  padding-right: 36px !important;
  width: 100%;
  box-sizing: border-box;
}
.pwd-toggle {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  padding: 4px;
  cursor: pointer;
  color: var(--tx3);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: color .15s;
}
.pwd-toggle:hover { color: var(--tx); }

/* ── 测试账号提示 ── */
.test-account-hint {
  margin-top: 12px;
  padding: 8px 12px;
  background: rgba(245,158,11,0.06);
  border: .5px solid rgba(245,158,11,0.15);
  border-radius: 8px;
  cursor: pointer;
  transition: all .2s;
}
.test-account-hint:hover {
  background: rgba(245,158,11,0.1);
  border-color: rgba(245,158,11,0.3);
}

/* ── 二维码面板 ── */
.qr-panel {
  width: 100%;
  max-width: 300px;
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
}
.qr-back {
  position: absolute;
  top: -8px;
  left: -8px;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--s2);
  border: .5px solid var(--bd);
  color: var(--tx2);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all .15s;
}
.qr-back:hover { background: var(--s3); color: var(--tx); }

.qr-provider-icon {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
}
.qr-provider-icon svg {
  width: 32px;
  height: 32px;
}

.qr-title {
  font-size: 18px;
  font-weight: 500;
  color: var(--tx);
  margin-bottom: 4px;
}
.qr-subtitle {
  font-size: 12px;
  color: var(--tx3);
  margin-bottom: 20px;
}

.qr-code-box {
  width: 160px;
  height: 160px;
  background: white;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 12px;
  overflow: hidden;
}
.qr-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}
.qr-loading {
  display: flex;
  align-items: center;
  justify-content: center;
}
.qr-expired {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 16px;
}
.qr-refresh-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--amber);
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(245,158,11,0.1);
  transition: all .15s;
}
.qr-refresh-btn:hover { background: rgba(245,158,11,0.2); }
.qr-refresh-btn svg { stroke: var(--amber); }

.qr-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  color: var(--tx3);
}
.qr-refresh-icon {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--s2);
  border: .5px solid var(--bd);
  color: var(--tx3);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all .15s;
}
.qr-refresh-icon:hover { background: var(--s3); color: var(--tx); }

/* ── 加载动画 ── */
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.qr-spinner {
  animation: spin 1s linear infinite;
}

/* ── OAuth 跳转遮罩 ── */
.oauth-redirect-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  background: rgba(0,0,0,0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
}
.oauth-redirect-box {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 16px;
  padding: 32px 48px;
  text-align: center;
}

.fade-enter-active, .fade-leave-active { transition: opacity .2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* ── 品牌吉祥物 ── */
.brand-mascot {
  width: 96px;
  height: 96px;
  object-fit: contain;
  display: inline-block;
  margin-bottom: 12px;
  filter: drop-shadow(0 4px 18px rgba(0,0,0,0.45));
}

/* ── 品牌指标 ── */
.brand-stats {
  display: flex;
  gap: 28px;
  justify-content: center;
  margin-bottom: 30px;
}
.stat-item {
  text-align: center;
  min-width: 72px;
}
.stat-num {
  font-size: 18px;
  font-weight: 500;
  color: var(--tx2);
  line-height: 1.2;
  margin-bottom: 6px;
  letter-spacing: 0.2px;
}
.stat-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  letter-spacing: 0.5px;
}

/* ── 字段内联提示 ── */
.field-hint {
  font-size: 11px;
  margin-top: 4px;
  line-height: 1.4;
}
.hint-ok   { color: #10b981; }
.hint-bad  { color: #ef4444; }
.hint-info { color: var(--tx3); }

/* ── 使用条款勾选 ── */
.terms-checkbox {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 14px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--tx2);
  cursor: pointer;
  user-select: none;
}
.terms-checkbox input[type="checkbox"] {
  margin-top: 2px;
  accent-color: var(--amber);
  flex-shrink: 0;
}
.terms-checkbox a {
  color: var(--amber);
  text-decoration: none;
}
.terms-checkbox a:hover { text-decoration: underline; }
</style>
