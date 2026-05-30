<!-- 中文：OAuth 第三方登录回调中转页。解析 token 并完成会话建立后跳回上一页。 -->
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const status = ref<'loading' | 'success' | 'error'>('loading')
const errorMsg = ref('')

// 中文摘要：挂载时解析回调参数，写入 token、拉取用户资料，根据结果切换状态并自动跳转
onMounted(async () => {
  const token = route.query.token as string
  const provider = route.query.provider as string
  const error = route.query.error as string

  if (error) {
    status.value = 'error'
    const errorMap: Record<string, string> = {
      oauth_denied: '授权已取消',
      oauth_token_failed: '授权令牌获取失败',
      oauth_failed: '登录过程出现错误'
    }
    errorMsg.value = errorMap[error] || '登录失败'
    setTimeout(() => router.replace('/'), 3000)
    return
  }

  if (token) {
    try {
      // Store the token and fetch user info
      auth.setToken(token)
      await auth.fetchMe()
      status.value = 'success'
      const providerName = provider === 'google' ? 'Google' : provider === 'github' ? 'GitHub' : provider
      ui.toast(`${providerName} 登录成功`, 'success')
      setTimeout(() => router.replace('/'), 1000)
    } catch {
      status.value = 'error'
      errorMsg.value = '登录信息验证失败'
      setTimeout(() => router.replace('/'), 3000)
    }
  } else {
    status.value = 'error'
    errorMsg.value = '缺少授权信息'
    setTimeout(() => router.replace('/'), 3000)
  }
})
</script>

<template>
  <div class="oauth-cb">
    <div class="oauth-cb-card">
      <div v-if="status === 'loading'" class="oauth-cb-loading">
        <svg class="spin" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--amber)" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
        <div style="margin-top:16px;font-size:14px;color:var(--tx)">正在完成登录…</div>
      </div>
      <div v-else-if="status === 'success'" class="oauth-cb-success">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#07C160" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        <div style="margin-top:12px;font-size:16px;font-weight:500;color:var(--tx)">登录成功</div>
        <div style="margin-top:4px;font-size:12px;color:var(--tx3)">正在跳转到首页…</div>
      </div>
      <div v-else class="oauth-cb-error">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
        <div style="margin-top:12px;font-size:16px;font-weight:500;color:var(--tx)">{{ errorMsg }}</div>
        <div style="margin-top:4px;font-size:12px;color:var(--tx3)">3 秒后自动返回首页…</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.oauth-cb {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg);
}
.oauth-cb-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 16px;
  padding: 48px 64px;
  text-align: center;
}
.oauth-cb-loading, .oauth-cb-success, .oauth-cb-error {
  display: flex;
  flex-direction: column;
  align-items: center;
}
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.spin { animation: spin 1s linear infinite; }
</style>
