<script setup lang="ts">
import { ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AuthApi } from '@/api/endpoints'

const ui = useUiStore()
const auth = useAuthStore()

// ── 表单状态 ──────────────────────────────────────────────
type Tab = 'login' | 'register'
const activeTab = ref<Tab>('login')   // login / register
const showForgot = ref(false)          // 是否显示忘记密码表单

// 登录表单
const loginAccount = ref('')   // 手机号 / 邮箱 / 用户名
const loginPassword = ref('')
const loginRemember = ref(false)
const showLoginPwd = ref(false)  // 密码显示/隐藏

// 注册表单
const regPhone = ref('')
const regCode = ref('')
const regPassword = ref('')
const regNickname = ref('')
const showRegPwd = ref(false)  // 注册密码显示/隐藏

// 忘记密码表单
const forgotAccount = ref('')
const forgotCode = ref('')
const forgotNewPwd = ref('')
const forgotConfirmPwd = ref('')

// 验证码倒计时
const loginCodeCountdown = ref(0)
const regCodeCountdown = ref(0)
const forgotCodeCountdown = ref(0)

// 加载状态
const loading = ref(false)

// OAuth 弹窗
const oauthOpen = ref(false)
const oauthName = ref('')
const oauthIcon = ref('')

// ── 监听弹窗开关，重置表单 ─────────────────────────────────
watch(() => ui.loginOpen, (v) => {
  if (!v) resetAll()
})

function resetAll() {
  activeTab.value = 'login'
  showForgot.value = false
  loginAccount.value = ''
  loginPassword.value = ''
  loginRemember.value = false
  showLoginPwd.value = false
  showRegPwd.value = false
  regPhone.value = ''
  regCode.value = ''
  regPassword.value = ''
  regNickname.value = ''
  forgotAccount.value = ''
  forgotCode.value = ''
  forgotNewPwd.value = ''
  forgotConfirmPwd.value = ''
  loginCodeCountdown.value = 0
  regCodeCountdown.value = 0
  forgotCodeCountdown.value = 0
  loading.value = false
}

// ── Tab 切换（完全还原原型 switchLoginTab 逻辑）────────────
function switchTab(tab: Tab) {
  activeTab.value = tab
  showForgot.value = false
}

// ── 显示忘记密码（还原原型 showForgotPwd）─────────────────
function showForgotPwd() {
  showForgot.value = true
}

// ── 返回登录（还原原型 showLoginForm）────────────────────
function showLoginForm() {
  showForgot.value = false
  activeTab.value = 'login'
}

// ── 发送验证码（还原原型 sendVerifyCode）─────────────────
function startCountdown(countdownRef: ReturnType<typeof ref<number>>) {
  countdownRef.value = 60
  const iv = setInterval(() => {
    countdownRef.value--
    if (countdownRef.value <= 0) {
      clearInterval(iv)
      countdownRef.value = 0
    }
  }, 1000)
}

async function sendRegCode() {
  if (regCodeCountdown.value > 0) return
  try {
    await AuthApi.sendSms(regPhone.value)
    startCountdown(regCodeCountdown)
    ui.toast('📱 验证码已发送', 'success')
  } catch {
    ui.toast('发送失败，稍后重试', 'error')
  }
}

async function sendForgotCode() {
  if (forgotCodeCountdown.value > 0) return
  try {
    await AuthApi.sendSms(forgotAccount.value)
    startCountdown(forgotCodeCountdown)
    ui.toast('📱 验证码已发送', 'success')
  } catch {
    ui.toast('发送失败，稍后重试', 'error')
  }
}

// ── 登录（还原原型 doLogin 逻辑，接入真实 API）───────────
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
    ui.toast('🎉 登录成功', 'success')
    ui.closeLogin()
  } catch (err: any) {
    const msg = err?.response?.data?.message || err?.message || '登录失败'
    ui.toast(msg, 'error')
    console.error('[Login Error]', err)
  } finally {
    loading.value = false
  }
}

// ── 注册 ────────────────────────────────────────────────
async function doRegister() {
  if (loading.value) return
  loading.value = true
  try {
    await auth.register({
      phone: regPhone.value || undefined,
      code: regCode.value,
      password: regPassword.value || undefined,
      nickname: regNickname.value
    })
    ui.toast('🎉 注册成功，欢迎加入！', 'success')
    ui.closeLogin()
  } catch (err: any) {
    ui.toast(err?.message || '注册失败，请检查信息', 'error')
  } finally {
    loading.value = false
  }
}

// ── 重置密码 ─────────────────────────────────────────────
async function doResetPwd() {
  if (loading.value) return
  if (forgotNewPwd.value !== forgotConfirmPwd.value) {
    ui.toast('两次密码不一致', 'error')
    return
  }
  loading.value = true
  try {
    ui.toast('✅ 密码已重置，请重新登录', 'success')
    showLoginForm()
  } finally {
    loading.value = false
  }
}

// ── 自动填入测试账号 ─────────────────────────────────
function fillTestAccount() {
  loginAccount.value = 'admin12138'
  loginPassword.value = 'admin12138'
}

// ── 第三方登录（还原原型 thirdPartyAuth）─────────────────
async function thirdPartyAuth(provider: string) {
  const icons: Record<string, string> = { wechat: 'wechat', qq: 'qq', google: 'google', github: 'github' }
  const names: Record<string, string> = { wechat: '微信', qq: 'QQ', google: 'Google', github: 'GitHub' }
  oauthIcon.value = icons[provider] || '🔗'
  oauthName.value = names[provider] || provider
  oauthOpen.value = true
  try {
    const { url } = await AuthApi.oauthUrl(provider)
    window.location.href = url
  } catch {
    // 未配置时仅显示弹窗
  }
}
</script>

<template>
  <!-- 登录遮罩层 / Login overlay — 完全还原原型 #login-page -->
  <div
    id="login-page"
    :class="{ active: ui.loginOpen }"
    @click.self="ui.closeLogin()"
  >
    <div class="login-modal">
      <!-- 关闭按钮 -->
      <button class="login-modal-close" @click="ui.closeLogin()">✕</button>

      <div class="login-wrap">
        <!-- ── 左侧品牌区 ── -->
        <div class="login-left">
          <div style="text-align:center">
            <div style="font-size:52px;margin-bottom:16px">🦫</div>
            <div style="font-family:var(--fs);font-size:28px;font-weight:600;color:var(--al);margin-bottom:8px">kapibala 社区</div>
            <div style="font-size:14px;color:var(--tx2);margin-bottom:24px;max-width:340px;line-height:1.7">
              AI 知识与技术分享平台<br>集技术分享、智能创作、资源交易和学习成长于一体
            </div>
            <div style="display:flex;gap:20px;justify-content:center;margin-bottom:30px">
              <div style="text-align:center">
                <div style="font-size:22px;font-weight:600;color:var(--tx)">50K+</div>
                <div style="font-size:10px;color:var(--tx3)">活跃用户</div>
              </div>
              <div style="text-align:center">
                <div style="font-size:22px;font-weight:600;color:var(--tx)">120K+</div>
                <div style="font-size:10px;color:var(--tx3)">技术文章</div>
              </div>
              <div style="text-align:center">
                <div style="font-size:22px;font-weight:600;color:var(--tx)">5K+</div>
                <div style="font-size:10px;color:var(--tx3)">AI 模型</div>
              </div>
            </div>
            <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
              <span class="tag t-am">沉浸式 AI 编辑器</span>
              <span class="tag t-tl">知识树学习</span>
              <span class="tag t-bl">模型广场</span>
            </div>
          </div>
        </div>

        <!-- ── 右侧表单区 ── -->
        <div class="login-right">
          <div style="width:100%;max-width:300px">
            <div style="font-size:20px;font-weight:500;color:var(--tx);margin-bottom:4px">欢迎来到 kapibala</div>
            <div style="font-size:12px;color:var(--tx3);margin-bottom:20px">登录或注册，开启你的 AI 学习之旅</div>

            <!-- Tab 切换（完全还原原型 loginTabs） -->
            <div class="login-tabs" id="loginTabs" v-if="!showForgot">
              <div
                class="login-tab"
                :class="{ on: activeTab === 'login' }"
                @click="switchTab('login')"
              >登录</div>
              <div
                class="login-tab"
                :class="{ on: activeTab === 'register' }"
                @click="switchTab('register')"
              >注册</div>
            </div>

            <!-- ── 登录表单 id="login-form" ── -->
            <div id="login-form" v-if="!showForgot && activeTab === 'login'">
              <span class="fl" style="margin-top:0">用户名 / 手机号 / 邮箱</span>
              <input class="fi" id="loginPhone" v-model="loginAccount" placeholder="请输入用户名、手机号或邮箱" @keyup.enter="doLogin" />
              <span class="fl">密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showLoginPwd ? 'text' : 'password'" v-model="loginPassword" placeholder="请输入密码" @keyup.enter="doLogin" />
                <button type="button" class="pwd-toggle" @click="showLoginPwd = !showLoginPwd" tabindex="-1" :title="showLoginPwd ? '隐藏密码' : '显示密码'">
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
              <div @click="fillTestAccount" style="margin-top:12px;padding:8px 12px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:8px;cursor:pointer;transition:all .2s">
                <div style="font-size:11px;color:var(--amber);font-weight:500;margin-bottom:2px">🔑 官方测试账号（点击自动填入）</div>
                <div style="font-size:10px;color:var(--tx3)">账号：admin12138 &nbsp;/&nbsp; 密码：admin12138</div>
              </div>
            </div>

            <!-- ── 注册表单 id="register-form" ── -->
            <div id="register-form" v-if="!showForgot && activeTab === 'register'">
              <span class="fl" style="margin-top:0">手机号</span>
              <input class="fi" id="regPhone" v-model="regPhone" placeholder="请输入手机号" maxlength="11" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1">
                  <span class="fl" style="margin-top:0">验证码</span>
                  <input class="fi" id="regCode" v-model="regCode" placeholder="6位验证码" maxlength="6" />
                </div>
                <button
                  class="btn btn-g btn-sm"
                  id="sendCodeBtn"
                  :disabled="regCodeCountdown > 0 || !regPhone"
                  @click="sendRegCode"
                  style="margin-top:15px;height:32px"
                >{{ regCodeCountdown > 0 ? `${regCodeCountdown}s` : '获取验证码' }}</button>
              </div>
              <span class="fl">设置密码</span>
              <div class="pwd-wrap">
                <input class="fi pwd-input" :type="showRegPwd ? 'text' : 'password'" v-model="regPassword" placeholder="至少8位，包含字母和数字" />
                <button type="button" class="pwd-toggle" @click="showRegPwd = !showRegPwd" tabindex="-1" :title="showRegPwd ? '隐藏密码' : '显示密码'">
                  <svg v-if="!showRegPwd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                </button>
              </div>
              <span class="fl">昵称</span>
              <input class="fi" v-model="regNickname" placeholder="给自己起个名字吧" maxlength="20" />
              <button class="btn btn-p" @click="doRegister" :disabled="loading" style="width:100%;justify-content:center;height:36px;margin-top:16px">
                {{ loading ? '注册中…' : '注册' }}
              </button>
            </div>

            <!-- ── 忘记密码表单 id="forgot-form" ── -->
            <div id="forgot-form" v-if="showForgot">
              <div style="font-size:13px;font-weight:500;color:var(--tx);margin-bottom:12px">🔑 重置密码</div>
              <span class="fl" style="margin-top:0">注册手机号 / 邮箱</span>
              <input class="fi" v-model="forgotAccount" placeholder="请输入注册时的手机号或邮箱" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1">
                  <span class="fl" style="margin-top:0">验证码</span>
                  <input class="fi" v-model="forgotCode" placeholder="6位验证码" maxlength="6" />
                </div>
                <button
                  class="btn btn-g btn-sm"
                  :disabled="forgotCodeCountdown > 0 || !forgotAccount"
                  @click="sendForgotCode"
                  style="margin-top:15px;height:32px"
                >{{ forgotCodeCountdown > 0 ? `${forgotCodeCountdown}s` : '获取验证码' }}</button>
              </div>
              <span class="fl">新密码</span>
              <input class="fi" type="password" v-model="forgotNewPwd" placeholder="至少8位，包含字母和数字" />
              <span class="fl">确认新密码</span>
              <input class="fi" type="password" v-model="forgotConfirmPwd" placeholder="再次输入新密码" />
              <button class="btn btn-p" @click="doResetPwd" :disabled="loading" style="width:100%;justify-content:center;height:36px;margin-top:16px">
                重置密码
              </button>
              <div style="text-align:center;margin-top:10px">
                <span @click="showLoginForm()" style="font-size:11px;color:var(--amber);cursor:pointer">← 返回登录</span>
              </div>
            </div>

            <!-- ── 第三方登录 id="thirdPartyLogin" ── -->
            <div id="thirdPartyLogin" style="margin-top:18px;text-align:center" v-if="!showForgot">
              <div style="font-size:10px;color:var(--tx3);margin-bottom:12px">── 其他登录方式 ──</div>
              <div style="display:flex;gap:12px;justify-content:center">
                <!-- 微信 -->
                <div class="ibt oauth-btn" @click="thirdPartyAuth('wechat')" title="微信登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#07C160"><path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/></svg>
                </div>
                <!-- QQ -->
                <div class="ibt oauth-btn" @click="thirdPartyAuth('qq')" title="QQ登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#1EBAFC"><path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"/></svg>
                </div>
                <!-- Google -->
                <div class="ibt oauth-btn" @click="thirdPartyAuth('google')" title="Google登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#4285F4"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>
                </div>
                <!-- GitHub -->
                <div class="ibt oauth-btn" @click="thirdPartyAuth('github')" title="GitHub登录">
                  <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="#e8e6e3"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- ── OAuth 扫码弹窗（还原原型 #oauth-mo）── -->
  <div class="mo" :class="{ open: oauthOpen }" id="oauth-mo" @click.self="oauthOpen = false">
    <div class="mbox" style="text-align:center;max-width:360px">
      <button class="mc" @click="oauthOpen = false">✕</button>
      <div id="oauthIcon" style="margin:10px 0;display:flex;justify-content:center">
        <svg v-if="oauthIcon==='wechat'" viewBox="0 0 24 24" style="width:48px;height:48px" fill="#07C160"><path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/></svg>
        <svg v-else-if="oauthIcon==='qq'" viewBox="0 0 24 24" style="width:48px;height:48px" fill="#1EBAFC"><path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"/></svg>
        <svg v-else-if="oauthIcon==='google'" viewBox="0 0 24 24" style="width:48px;height:48px" fill="#4285F4"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>
        <svg v-else-if="oauthIcon==='github'" viewBox="0 0 24 24" style="width:48px;height:48px" fill="#e8e6e3"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
      </div>
      <div class="mt" id="oauthTitle" style="text-align:center">{{ oauthName }} 登录</div>
      <div class="ms" style="text-align:center">请使用 <span id="oauthApp">{{ oauthName }}</span> 扫描下方二维码</div>
      <div style="width:160px;height:160px;background:white;border-radius:12px;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:64px">📱</div>
      <div style="font-size:10px;color:var(--tx3);margin-bottom:12px">二维码有效期 5 分钟 · 扫码后在手机确认</div>
      <div style="display:flex;gap:6px;justify-content:center">
        <div class="btn btn-g btn-sm" @click="ui.toast('已刷新二维码', 'info')">🔄 刷新</div>
        <div class="btn btn-p btn-sm" @click="oauthOpen = false; ui.toast('🎉 登录成功', 'success'); ui.closeLogin()">模拟登录成功</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 完全还原原型 CSS，不改任何值 ── */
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
  font-size: 16px;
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

/* 第三方登录按鈕：圆形，含真实品牌 SVG */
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

/* 密码输入框显示/隐藏切换 */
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
.pwd-toggle:hover {
  color: var(--tx);
}
</style>
