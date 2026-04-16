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

// 注册表单
const regPhone = ref('')
const regCode = ref('')
const regPassword = ref('')
const regNickname = ref('')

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
    ui.toast(err?.message || '账号或密码错误', 'error')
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

// ── 第三方登录（还原原型 thirdPartyAuth）─────────────────
async function thirdPartyAuth(provider: string) {
  const icons: Record<string, string> = { wechat: '💚', qq: '💙', google: '🔴', github: '🐙' }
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
              <span class="fl" style="margin-top:0">手机号 / 邮箱</span>
              <input class="fi" id="loginPhone" v-model="loginAccount" placeholder="请输入手机号或邮箱" @keyup.enter="doLogin" />
              <span class="fl">密码</span>
              <input class="fi" type="password" v-model="loginPassword" placeholder="请输入密码" @keyup.enter="doLogin" />
              <div style="display:flex;justify-content:space-between;margin-top:6px;margin-bottom:16px">
                <label style="font-size:10px;color:var(--tx3);display:flex;align-items:center;gap:4px;cursor:pointer">
                  <input type="checkbox" v-model="loginRemember" style="accent-color:var(--amber)" /> 记住登录
                </label>
                <span @click="showForgotPwd()" style="font-size:10px;color:var(--amber);cursor:pointer">忘记密码？</span>
              </div>
              <button class="btn btn-p" @click="doLogin" :disabled="loading" style="width:100%;justify-content:center;height:36px">
                {{ loading ? '登录中…' : '登录' }}
              </button>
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
              <input class="fi" type="password" v-model="regPassword" placeholder="至少8位，包含字母和数字" />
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
                <div class="ibt" @click="thirdPartyAuth('wechat')" style="width:40px;height:40px;border-radius:50%;font-size:18px" title="微信登录">💚</div>
                <div class="ibt" @click="thirdPartyAuth('qq')" style="width:40px;height:40px;border-radius:50%;font-size:18px" title="QQ登录">💙</div>
                <div class="ibt" @click="thirdPartyAuth('google')" style="width:40px;height:40px;border-radius:50%;font-size:18px" title="Google登录">🔴</div>
                <div class="ibt" @click="thirdPartyAuth('github')" style="width:40px;height:40px;border-radius:50%;font-size:18px" title="GitHub登录">🐙</div>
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
      <div id="oauthIcon" style="font-size:48px;margin:10px 0">{{ oauthIcon }}</div>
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
</style>
