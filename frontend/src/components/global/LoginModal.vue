<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { AuthApi } from '@/api/endpoints'

const ui = useUiStore()
const auth = useAuthStore()

type Mode = 'phone' | 'email' | 'register'
const mode = ref<Mode>('phone')
const phone = ref('')
const email = ref('')
const code = ref('')
const password = ref('')
const nickname = ref('')
const codeSent = ref(false)
const countdown = ref(0)
const loading = ref(false)

watch(() => ui.loginOpen, (v) => { if (!v) reset() })
function reset() {
  phone.value = ''; email.value = ''; code.value = ''; password.value = ''
  nickname.value = ''; codeSent.value = false; countdown.value = 0
  mode.value = 'phone'
}

const canSendCode = computed(() =>
  !countdown.value && ((mode.value === 'phone' && /^1[3-9]\d{9}$/.test(phone.value)) ||
  (mode.value !== 'phone' && /.+@.+\..+/.test(email.value)))
)

async function sendCode() {
  if (!canSendCode.value) return
  try {
    await AuthApi.sendSms(mode.value === 'phone' ? phone.value : email.value)
    codeSent.value = true
    countdown.value = 60
    const t = setInterval(() => {
      countdown.value--
      if (countdown.value <= 0) clearInterval(t)
    }, 1000)
    ui.toast('验证码已发送', 'success')
  } catch (e: unknown) {
    ui.toast('发送失败，稍后重试', 'error')
  }
}

async function submit() {
  loading.value = true
  try {
    if (mode.value === 'register') {
      await auth.register({ phone: phone.value || undefined, email: email.value || undefined, code: code.value, password: password.value || undefined, nickname: nickname.value })
    } else {
      await auth.login({
        method: mode.value === 'phone' ? 'phone' : 'email',
        phone: mode.value === 'phone' ? phone.value : undefined,
        email: mode.value === 'email' ? email.value : undefined,
        code: code.value
      })
    }
    ui.toast('登录成功，欢迎回来', 'success')
    ui.closeLogin()
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '登录失败'
    ui.toast(message, 'error')
  } finally {
    loading.value = false
  }
}

async function oauth(provider: 'wechat' | 'qq' | 'google' | 'github') {
  try {
    const { url } = await AuthApi.oauthUrl(provider)
    window.location.href = url
  } catch {
    ui.toast('第三方登录未就绪', 'warning')
  }
}
</script>

<template>
  <div class="mo" :class="{ open: ui.loginOpen }" @click.self="ui.closeLogin()">
    <div class="mbox" style="max-width:420px">
      <button class="mc" @click="ui.closeLogin()">✕</button>
      <div class="mt">{{ mode === 'register' ? '创建账号' : '登录 kapibala' }}</div>
      <div class="ms">{{ mode === 'register' ? '加入 AI 创作者社区，与万千开发者共创' : '登录后解锁 AI 编辑器、笔记、发布等全部能力' }}</div>

      <div style="display:flex; gap:6px; margin-bottom:14px">
        <button class="stb" :class="{ on: mode === 'phone' }" @click="mode = 'phone'">手机号</button>
        <button class="stb" :class="{ on: mode === 'email' }" @click="mode = 'email'">邮箱</button>
        <button class="stb" :class="{ on: mode === 'register' }" @click="mode = 'register'">注册</button>
      </div>

      <template v-if="mode === 'phone' || (mode === 'register')">
        <div class="fl">手机号</div>
        <input class="fi" v-model="phone" placeholder="请输入手机号" maxlength="11" />
      </template>
      <template v-if="mode === 'email' || mode === 'register'">
        <div class="fl">邮箱</div>
        <input class="fi" v-model="email" placeholder="you@example.com" type="email" />
      </template>

      <div class="fl">验证码</div>
      <div style="display:flex; gap:8px">
        <input class="fi" v-model="code" placeholder="6 位验证码" maxlength="6" style="flex:1" />
        <button class="btn btn-g btn-sm" :disabled="!canSendCode" @click="sendCode">
          {{ countdown ? `${countdown}s` : '获取验证码' }}
        </button>
      </div>

      <template v-if="mode === 'register'">
        <div class="fl">昵称</div>
        <input class="fi" v-model="nickname" placeholder="你想被如何称呼？" maxlength="20" />
        <div class="fl">登录密码（可选）</div>
        <input class="fi" type="password" v-model="password" placeholder="至少 8 位，含字母与数字" />
      </template>

      <button class="btn btn-p" style="width:100%; margin-top:16px" :disabled="loading" @click="submit">
        {{ loading ? '处理中…' : (mode === 'register' ? '注册并登录' : '登录') }}
      </button>

      <div class="sep"></div>
      <div class="sec-lbl" style="text-align:center">第三方登录</div>
      <div style="display:flex; gap:10px; margin-top:10px; justify-content:center">
        <button class="ibt" title="微信" @click="oauth('wechat')" style="width:38px; height:38px">💬</button>
        <button class="ibt" title="QQ" @click="oauth('qq')" style="width:38px; height:38px">🐧</button>
        <button class="ibt" title="Google" @click="oauth('google')" style="width:38px; height:38px">🔍</button>
        <button class="ibt" title="GitHub" @click="oauth('github')" style="width:38px; height:38px">🐙</button>
      </div>

      <div class="ms" style="margin-top:14px; text-align:center; font-size:10.5px">
        登录即代表同意 <a style="color:var(--al)">用户协议</a> 与 <a style="color:var(--al)">隐私政策</a>
      </div>
    </div>
  </div>
</template>
