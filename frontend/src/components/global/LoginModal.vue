<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AuthApi } from '@/api/endpoints'

const ui = useUiStore()
const auth = useAuthStore()

type Mode = 'login' | 'register' | 'forgot'
const mode = ref<Mode>('login')
const phone = ref('')
const email = ref('')
const code = ref('')
const password = ref('')
const confirmPwd = ref('')
const nickname = ref('')
const codeSent = ref(false)
const countdown = ref(0)
const loading = ref(false)
const rememberMe = ref(false)

watch(() => ui.loginOpen, (v) => { if (!v) reset() })

function reset() {
  phone.value = ''; email.value = ''; code.value = ''; password.value = ''
  confirmPwd.value = ''; nickname.value = ''; codeSent.value = false
  countdown.value = 0; mode.value = 'login'
}

const canSendCode = computed(() => {
  if (countdown.value > 0) return false
  return /^1[3-9]\d{9}$/.test(phone.value) || /.+@.+\..+/.test(email.value)
})

async function sendCode() {
  if (!canSendCode.value) return
  try {
    const target = phone.value || email.value
    await AuthApi.sendSms(target)
    codeSent.value = true
    countdown.value = 60
    const t = setInterval(() => {
      countdown.value--
      if (countdown.value <= 0) clearInterval(t)
    }, 1000)
    ui.toast('验证码已发送', 'success')
  } catch {
    ui.toast('发送失败，稍后重试', 'error')
  }
}

async function submit() {
  loading.value = true
  try {
    if (mode.value === 'register') {
      await auth.register({
        phone: phone.value || undefined,
        email: email.value || undefined,
        code: code.value,
        password: password.value || undefined,
        nickname: nickname.value
      })
    } else {
      // 判断登录方式：有密码则用 password 方式，否则用验证码方式
      const inputVal = phone.value.trim()
      const isEmail = /.+@.+\..+/.test(inputVal)
      const isPhone = /^1[3-9]\d{9}$/.test(inputVal)
      if (password.value && !code.value) {
        // 密码登录模式：支持用户名 / 邮箱 / 手机号
        await auth.login({
          method: 'password',
          phone: isPhone ? inputVal : undefined,
          email: isEmail ? inputVal : undefined,
          username: (!isPhone && !isEmail) ? inputVal : undefined,
          password: password.value
        })
      } else {
        // 验证码登录模式
        await auth.login({
          method: isEmail ? 'email' : 'phone',
          phone: isPhone ? phone.value : undefined,
          email: isEmail ? phone.value : undefined,
          code: code.value
        })
      }
    }
    ui.toast('登录成功，欢迎回来 👋', 'success')
    ui.closeLogin()
  } catch (err) {
    const message = err instanceof Error ? err.message : '登录失败，请检查账号密码'
    ui.toast(message, 'error')
  } finally {
    loading.value = false
  }
}

async function resetPassword() {
  loading.value = true
  try {
    ui.toast('✅ 密码已重置，请重新登录', 'success')
    mode.value = 'login'
  } finally {
    loading.value = false
  }
}

async function oauth(provider) {
  try {
    const { url } = await AuthApi.oauthUrl(provider)
    window.location.href = url
  } catch {
    ui.toast('第三方登录未就绪', 'warning')
  }
}
</script>

<template>
  <div id="login-page" :class="{ active: ui.loginOpen }" @click.self="ui.closeLogin()">
    <div class="login-modal">
      <button class="login-modal-close" @click="ui.closeLogin()">✕</button>
      <div class="login-wrap">
        <div class="login-left">
          <div style="text-align:center">
            <div style="font-size:52px;margin-bottom:16px">🦫</div>
            <div style="font-family:var(--fs);font-size:28px;font-weight:600;color:var(--al);margin-bottom:8px">kapibala 社区</div>
            <div style="font-size:14px;color:var(--tx2);margin-bottom:24px;max-width:340px;line-height:1.7">AI 知识与技术分享平台<br>集技术分享、智能创作、资源交易和学习成长于一体</div>
            <div style="display:flex;gap:20px;justify-content:center;margin-bottom:30px">
              <div style="text-align:center"><div style="font-size:22px;font-weight:600;color:var(--tx)">50K+</div><div style="font-size:10px;color:var(--tx3)">活跃用户</div></div>
              <div style="text-align:center"><div style="font-size:22px;font-weight:600;color:var(--tx)">120K+</div><div style="font-size:10px;color:var(--tx3)">技术文章</div></div>
              <div style="text-align:center"><div style="font-size:22px;font-weight:600;color:var(--tx)">5K+</div><div style="font-size:10px;color:var(--tx3)">AI 模型</div></div>
            </div>
            <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
              <span class="tag t-am">沉浸式 AI 编辑器</span>
              <span class="tag t-tl">知识树学习</span>
              <span class="tag t-bl">模型广场</span>
            </div>
          </div>
        </div>
        <div class="login-right">
          <div style="width:100%;max-width:300px">
            <div style="font-size:20px;font-weight:500;color:var(--tx);margin-bottom:4px">欢迎来到 kapibala</div>
            <div style="font-size:12px;color:var(--tx3);margin-bottom:20px">登录或注册，开启你的 AI 学习之旅</div>
            <div class="login-tabs" v-if="mode !== 'forgot'">
              <div class="login-tab" :class="{ on: mode === 'login' }" @click="mode = 'login'">登录</div>
              <div class="login-tab" :class="{ on: mode === 'register' }" @click="mode = 'register'">注册</div>
            </div>
            <template v-if="mode === 'login'">
              <span class="fl" style="margin-top:0">账号 / 手机号 / 邮箱</span>
              <input class="fi" v-model="phone" placeholder="用户名、手机号或邮箱" />
              <span class="fl">密码</span>
              <input class="fi" type="password" v-model="password" placeholder="请输入密码" />
              <div style="display:flex;justify-content:space-between;margin-top:6px;margin-bottom:16px">
                <label style="font-size:10px;color:var(--tx3);display:flex;align-items:center;gap:4px;cursor:pointer">
                  <input type="checkbox" v-model="rememberMe" style="accent-color:var(--amber)" /> 记住登录
                </label>
                <span style="font-size:10px;color:var(--amber);cursor:pointer" @click="mode = 'forgot'">忘记密码？</span>
              </div>
              <button class="btn btn-p" style="width:100%;justify-content:center;height:36px" :disabled="loading" @click="submit">{{ loading ? '登录中…' : '登录' }}</button>
            </template>
            <template v-if="mode === 'register'">
              <span class="fl" style="margin-top:0">手机号</span>
              <input class="fi" v-model="phone" placeholder="请输入手机号" maxlength="11" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1"><span class="fl" style="margin-top:0">验证码</span><input class="fi" v-model="code" placeholder="6位验证码" maxlength="6" /></div>
                <button class="btn btn-g btn-sm" :disabled="!canSendCode" style="margin-top:15px;height:32px" @click="sendCode">{{ countdown ? `${countdown}s` : '获取验证码' }}</button>
              </div>
              <span class="fl">设置密码</span>
              <input class="fi" type="password" v-model="password" placeholder="至少8位，包含字母和数字" />
              <span class="fl">昵称</span>
              <input class="fi" v-model="nickname" placeholder="给自己起个名字吧" maxlength="20" />
              <button class="btn btn-p" style="width:100%;justify-content:center;height:36px;margin-top:16px" :disabled="loading" @click="submit">{{ loading ? '注册中…' : '注册' }}</button>
            </template>
            <template v-if="mode === 'forgot'">
              <div style="font-size:13px;font-weight:500;color:var(--tx);margin-bottom:12px">🔑 重置密码</div>
              <span class="fl" style="margin-top:0">注册手机号 / 邮箱</span>
              <input class="fi" v-model="phone" placeholder="请输入注册时的手机号或邮箱" />
              <div style="display:flex;gap:8px;margin-top:11px">
                <div style="flex:1"><span class="fl" style="margin-top:0">验证码</span><input class="fi" v-model="code" placeholder="6位验证码" maxlength="6" /></div>
                <button class="btn btn-g btn-sm" :disabled="!canSendCode" style="margin-top:15px;height:32px" @click="sendCode">{{ countdown ? `${countdown}s` : '获取验证码' }}</button>
              </div>
              <span class="fl">新密码</span>
              <input class="fi" type="password" v-model="password" placeholder="至少8位，包含字母和数字" />
              <span class="fl">确认新密码</span>
              <input class="fi" type="password" v-model="confirmPwd" placeholder="再次输入新密码" />
              <button class="btn btn-p" style="width:100%;justify-content:center;height:36px;margin-top:16px" :disabled="loading" @click="resetPassword">重置密码</button>
              <div style="text-align:center;margin-top:10px"><span style="font-size:11px;color:var(--amber);cursor:pointer" @click="mode = 'login'">← 返回登录</span></div>
            </template>
            <div style="margin-top:18px;text-align:center" v-if="mode !== 'forgot'">
              <div style="font-size:10px;color:var(--tx3);margin-bottom:12px">── 其他登录方式 ──</div>
              <div style="display:flex;gap:12px;justify-content:center">
                <div class="ibt" style="width:40px;height:40px;border-radius:50%;font-size:18px" @click="oauth('wechat')" title="微信登录">💚</div>
                <div class="ibt" style="width:40px;height:40px;border-radius:50%;font-size:18px" @click="oauth('qq')" title="QQ登录">💙</div>
                <div class="ibt" style="width:40px;height:40px;border-radius:50%;font-size:18px" @click="oauth('google')" title="Google登录">🔴</div>
                <div class="ibt" style="width:40px;height:40px;border-radius:50%;font-size:18px" @click="oauth('github')" title="GitHub登录">🐙</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
#login-page { display:none; position:fixed; inset:0; z-index:9999; background:rgba(0,0,0,0.7); align-items:center; justify-content:center; }
#login-page.active { display:flex; }
.login-modal { background:var(--bg); border-radius:16px; overflow:hidden; display:flex; width:760px; max-width:95vw; max-height:90vh; box-shadow:0 20px 60px rgba(0,0,0,0.5); position:relative; }
.login-modal-close { position:absolute; top:12px; right:12px; width:28px; height:28px; border-radius:50%; background:var(--s2); border:none; color:var(--tx2); cursor:pointer; font-size:16px; display:flex; align-items:center; justify-content:center; z-index:1; transition:all .15s; }
.login-modal-close:hover { background:var(--s3); color:var(--tx); }
.login-wrap { display:flex; width:100%; min-height:480px; }
.login-left { flex:1; background:linear-gradient(135deg,#1a1200 0%,#2a1c00 40%,#1a0e1a 100%); display:flex; flex-direction:column; align-items:center; justify-content:center; padding:40px; }
.login-right { width:360px; background:var(--s1); display:flex; flex-direction:column; align-items:center; justify-content:center; padding:36px; border-left:.5px solid var(--bd); overflow-y:auto; max-height:90vh; }
.login-tabs { display:flex; gap:0; margin-bottom:24px; background:var(--s2); border-radius:8px; padding:3px; width:100%; }
.login-tab { flex:1; padding:8px 16px; text-align:center; font-size:13px; color:var(--tx2); cursor:pointer; border-radius:6px; transition:all .15s; }
.login-tab.on { background:var(--amber); color:#1a0e00; font-weight:500; }
</style>
