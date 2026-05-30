<!-- 中文：设置视图。包含账号安全、绑定、个人资料、隐私、主题、消息提醒等设置项。 -->
<script setup lang="ts">
import { ref, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const activeTab = ref<'account' | 'security' | 'notification' | 'appearance' | 'privacy' | 'binding'>('account')

const accountForm = reactive({
  nickname: auth.user?.nickname || 'KapiUser_2024',
  bio: auth.user?.bio || '专注大语言模型架构',
  tags: 'LLM, PyTorch, RAG',
  email: auth.user?.email || '',
  phone: auth.user?.phone || '',
  website: '',
  location: '',
})

const securityForm = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
  twoFactor: false,
  loginAlert: true,
})

const notifSettings = reactive({
  commentReply: true,
  likePost: true,
  newFollower: true,
  systemNotice: true,
  emailDigest: false,
  emailComment: true,
  emailFollow: false,
  pushEnabled: true,
  pushComment: true,
  pushLike: false,
})

const appearSettings = reactive({
  theme: 'dark' as 'dark' | 'light' | 'auto',
  fontSize: 'medium' as 'small' | 'medium' | 'large',
  codeTheme: 'github-dark',
  compactMode: false,
  animationReduced: false,
})

const privacySettings = reactive({
  profilePublic: true,
  showEmail: false,
  showFollowing: true,
  allowMessage: 'all' as 'all' | 'following' | 'none',
  allowComment: 'all' as 'all' | 'following' | 'none',
  searchable: true,
  dataAnalytics: true,
})

const bindings = reactive({
  wechat: false,
  qq: false,
  github: true,
  google: false,
})

const saving = ref(false)
const saveSuccess = ref(false)

async function saveAccount() {
  saving.value = true
  try {
    await new Promise(r => setTimeout(r, 600))
    saveSuccess.value = true
    ui.toast('账号资料已保存', 'success')
    setTimeout(() => { saveSuccess.value = false }, 2000)
  } finally {
    saving.value = false
  }
}

async function changePassword() {
  if (!securityForm.oldPassword || !securityForm.newPassword) {
    ui.toast('请填写完整密码信息', 'error'); return
  }
  if (securityForm.newPassword !== securityForm.confirmPassword) {
    ui.toast('两次密码不一致', 'error'); return
  }
  if (securityForm.newPassword.length < 8) {
    ui.toast('密码长度不能少于8位', 'error'); return
  }
  saving.value = true
  try {
    await new Promise(r => setTimeout(r, 600))
    securityForm.oldPassword = ''
    securityForm.newPassword = ''
    securityForm.confirmPassword = ''
    ui.toast('密码修改成功', 'success')
  } finally {
    saving.value = false
  }
}

function toggleBinding(platform: keyof typeof bindings) {
  if (bindings[platform]) {
    bindings[platform] = false
    ui.toast(`已解绑 ${platform}`)
  } else {
    setTimeout(() => {
      bindings[platform] = true
      ui.toast(`${platform} 绑定成功`, 'success')
    }, 800)
    ui.toast(`正在跳转 ${platform} 授权...`)
  }
}

function logout() {
  auth.logout()
  ui.toast('已退出登录')
  router.push('/')
}
</script>

<template>
  <div class="settings-page">
    <!-- 左侧导航 -->
    <div class="settings-nav scr">
      <div class="settings-nav-header">
        <button class="btn btn-g btn-xs" @click="router.back()">← 返回</button>
        <div class="settings-nav-title">设置</div>
      </div>

      <div class="settings-nav-group">
        <div class="settings-nav-label">账号</div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'account' }" @click="activeTab = 'account'">
          <span class="settings-nav-icon">👤</span><span>账号资料</span>
        </div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'security' }" @click="activeTab = 'security'">
          <span class="settings-nav-icon">🔒</span><span>账号安全</span>
        </div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'binding' }" @click="activeTab = 'binding'">
          <span class="settings-nav-icon">🔗</span><span>第三方绑定</span>
        </div>
      </div>

      <div class="settings-nav-group">
        <div class="settings-nav-label">偏好</div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'notification' }" @click="activeTab = 'notification'">
          <span class="settings-nav-icon">🔔</span><span>通知设置</span>
        </div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'appearance' }" @click="activeTab = 'appearance'">
          <span class="settings-nav-icon">🎨</span><span>外观偏好</span>
        </div>
        <div class="settings-nav-item" :class="{ on: activeTab === 'privacy' }" @click="activeTab = 'privacy'">
          <span class="settings-nav-icon">🛡️</span><span>隐私设置</span>
        </div>
      </div>

      <div class="settings-nav-group">
        <div class="sep"></div>
        <div class="settings-nav-item settings-nav-danger" @click="logout">
          <span class="settings-nav-icon">🚪</span><span>退出登录</span>
        </div>
      </div>
    </div>

    <!-- 右侧内容区 -->
    <div class="settings-content scr">

      <!-- 账号资料 -->
      <div v-if="activeTab === 'account'" class="settings-section">
        <div class="settings-section-title">账号资料</div>
        <div class="settings-section-desc">管理你的公开个人信息</div>

        <div class="settings-card">
          <div class="settings-card-title">头像</div>
          <div class="settings-avatar-row">
            <div class="ava a56" style="background:linear-gradient(135deg,#d4844a,#a86024);font-size:22px;flex-shrink:0">
              {{ (auth.user?.nickname || 'K')[0].toUpperCase() }}
            </div>
            <div class="settings-avatar-info">
              <div style="font-size:12.5px;color:var(--tx);margin-bottom:4px">支持 JPG、PNG、GIF，最大 5MB</div>
              <div style="display:flex;gap:8px">
                <button class="btn btn-g btn-sm" @click="ui.toast('上传头像功能即将上线')">上传新头像</button>
                <button class="btn btn-g btn-sm" @click="ui.toast('已重置为默认头像')">重置默认</button>
              </div>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">基本信息</div>
          <div class="settings-form-row">
            <label class="settings-label">昵称 <span class="settings-required">*</span></label>
            <input class="fi" v-model="accountForm.nickname" placeholder="你的显示名称" maxlength="30" />
            <div class="settings-hint">{{ accountForm.nickname.length }}/30</div>
          </div>
          <div class="settings-form-row">
            <label class="settings-label">个人简介</label>
            <textarea class="fi" v-model="accountForm.bio" placeholder="介绍一下自己..." rows="3" maxlength="200" style="resize:vertical" />
            <div class="settings-hint">{{ accountForm.bio.length }}/200</div>
          </div>
          <div class="settings-form-row">
            <label class="settings-label">技术标签</label>
            <input class="fi" v-model="accountForm.tags" placeholder="LLM, PyTorch, RAG（逗号分隔）" />
            <div class="settings-hint">用逗号分隔多个标签，最多 5 个</div>
          </div>
          <div class="settings-form-row">
            <label class="settings-label">个人网站</label>
            <input class="fi" v-model="accountForm.website" placeholder="https://your-website.com" />
          </div>
          <div class="settings-form-row">
            <label class="settings-label">所在地</label>
            <input class="fi" v-model="accountForm.location" placeholder="北京 / 上海 / 远程" />
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">联系方式</div>
          <div class="settings-form-row">
            <label class="settings-label">邮箱</label>
            <div class="settings-input-with-badge">
              <input class="fi" v-model="accountForm.email" placeholder="your@email.com" />
              <span class="settings-badge settings-badge-verified" v-if="accountForm.email">已验证</span>
            </div>
          </div>
          <div class="settings-form-row">
            <label class="settings-label">手机号</label>
            <div class="settings-input-with-badge">
              <input class="fi" v-model="accountForm.phone" placeholder="请输入手机号" />
              <span class="settings-badge settings-badge-verified" v-if="accountForm.phone">已绑定</span>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
          <button class="btn btn-g btn-sm" @click="router.back()">取消</button>
          <button class="btn btn-p btn-sm" :disabled="saving" @click="saveAccount">
            {{ saving ? '保存中...' : saveSuccess ? '✓ 已保存' : '保存更改' }}
          </button>
        </div>
      </div>

      <!-- 账号安全 -->
      <div v-if="activeTab === 'security'" class="settings-section">
        <div class="settings-section-title">账号安全</div>
        <div class="settings-section-desc">保护你的账号安全</div>

        <div class="settings-card">
          <div class="settings-card-title">修改密码</div>
          <div class="settings-form-row">
            <label class="settings-label">当前密码</label>
            <input class="fi" type="password" v-model="securityForm.oldPassword" placeholder="请输入当前密码" />
          </div>
          <div class="settings-form-row">
            <label class="settings-label">新密码</label>
            <input class="fi" type="password" v-model="securityForm.newPassword" placeholder="至少 8 位，包含字母和数字" />
          </div>
          <div class="settings-form-row">
            <label class="settings-label">确认新密码</label>
            <input class="fi" type="password" v-model="securityForm.confirmPassword" placeholder="再次输入新密码" />
          </div>
          <div class="settings-password-strength" v-if="securityForm.newPassword">
            <div class="settings-strength-label">密码强度</div>
            <div class="settings-strength-bar">
              <div class="settings-strength-fill"
                :class="{
                  'strength-weak': securityForm.newPassword.length < 8,
                  'strength-medium': securityForm.newPassword.length >= 8 && securityForm.newPassword.length < 12,
                  'strength-strong': securityForm.newPassword.length >= 12
                }"
                :style="{ width: Math.min(securityForm.newPassword.length * 8, 100) + '%' }"
              ></div>
            </div>
            <span class="settings-strength-text"
              :class="{
                'text-weak': securityForm.newPassword.length < 8,
                'text-medium': securityForm.newPassword.length >= 8 && securityForm.newPassword.length < 12,
                'text-strong': securityForm.newPassword.length >= 12
              }">
              {{ securityForm.newPassword.length < 8 ? '弱' : securityForm.newPassword.length < 12 ? '中等' : '强' }}
            </span>
          </div>
          <button class="btn btn-p btn-sm" style="margin-top:12px" :disabled="saving" @click="changePassword">
            {{ saving ? '修改中...' : '确认修改' }}
          </button>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">两步验证</div>
          <div class="settings-toggle-row">
            <div>
              <div style="font-size:12.5px;color:var(--tx);margin-bottom:3px">启用两步验证</div>
              <div style="font-size:11px;color:var(--tx3)">登录时需要额外验证，大幅提升账号安全性</div>
            </div>
            <div class="settings-toggle" :class="{ on: securityForm.twoFactor }" @click="securityForm.twoFactor = !securityForm.twoFactor; ui.toast(securityForm.twoFactor ? '两步验证已开启' : '两步验证已关闭')">
              <div class="settings-toggle-thumb"></div>
            </div>
          </div>
          <div class="settings-toggle-row">
            <div>
              <div style="font-size:12.5px;color:var(--tx);margin-bottom:3px">异地登录提醒</div>
              <div style="font-size:11px;color:var(--tx3)">检测到异地登录时发送邮件提醒</div>
            </div>
            <div class="settings-toggle" :class="{ on: securityForm.loginAlert }" @click="securityForm.loginAlert = !securityForm.loginAlert">
              <div class="settings-toggle-thumb"></div>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">登录设备</div>
          <div class="settings-device-item">
            <div class="settings-device-icon">💻</div>
            <div class="settings-device-info">
              <div style="font-size:12.5px;color:var(--tx)">Chrome · macOS</div>
              <div style="font-size:11px;color:var(--tx3)">当前设备 · 上海 · 刚刚</div>
            </div>
            <span class="settings-badge settings-badge-verified">当前</span>
          </div>
          <div class="settings-device-item">
            <div class="settings-device-icon">📱</div>
            <div class="settings-device-info">
              <div style="font-size:12.5px;color:var(--tx)">Safari · iOS 17</div>
              <div style="font-size:11px;color:var(--tx3)">北京 · 2天前</div>
            </div>
            <button class="btn btn-rd btn-xs" @click="ui.toast('已强制下线该设备')">下线</button>
          </div>
          <button class="btn btn-rd btn-sm" style="margin-top:10px" @click="ui.toast('已退出所有其他设备')">退出所有其他设备</button>
        </div>

        <div class="settings-card settings-card-danger">
          <div class="settings-card-title" style="color:var(--red)">危险操作</div>
          <div class="settings-toggle-row">
            <div>
              <div style="font-size:12.5px;color:var(--tx);margin-bottom:3px">注销账号</div>
              <div style="font-size:11px;color:var(--tx3)">永久删除你的账号和所有数据，此操作不可撤销</div>
            </div>
            <button class="btn btn-rd btn-sm" @click="ui.toast('请联系客服进行账号注销')">注销账号</button>
          </div>
        </div>
      </div>

      <!-- 通知设置 -->
      <div v-if="activeTab === 'notification'" class="settings-section">
        <div class="settings-section-title">通知设置</div>
        <div class="settings-section-desc">管理你接收通知的方式和类型</div>

        <div class="settings-card">
          <div class="settings-card-title">站内通知</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">评论与回复</div><div style="font-size:11px;color:var(--tx3)">有人评论或回复你的内容时通知</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.commentReply }" @click="notifSettings.commentReply = !notifSettings.commentReply"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">点赞</div><div style="font-size:11px;color:var(--tx3)">有人点赞你的帖子或评论时通知</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.likePost }" @click="notifSettings.likePost = !notifSettings.likePost"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">新粉丝</div><div style="font-size:11px;color:var(--tx3)">有人关注你时通知</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.newFollower }" @click="notifSettings.newFollower = !notifSettings.newFollower"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">系统公告</div><div style="font-size:11px;color:var(--tx3)">平台更新、活动等系统通知</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.systemNotice }" @click="notifSettings.systemNotice = !notifSettings.systemNotice"><div class="settings-toggle-thumb"></div></div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">邮件通知</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">每周精选摘要</div><div style="font-size:11px;color:var(--tx3)">每周发送一封精选内容摘要邮件</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.emailDigest }" @click="notifSettings.emailDigest = !notifSettings.emailDigest"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">评论通知邮件</div><div style="font-size:11px;color:var(--tx3)">收到评论时发送邮件提醒</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.emailComment }" @click="notifSettings.emailComment = !notifSettings.emailComment"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">关注通知邮件</div><div style="font-size:11px;color:var(--tx3)">有新粉丝时发送邮件提醒</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.emailFollow }" @click="notifSettings.emailFollow = !notifSettings.emailFollow"><div class="settings-toggle-thumb"></div></div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">推送通知</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">启用推送</div><div style="font-size:11px;color:var(--tx3)">允许浏览器发送推送通知</div></div>
            <div class="settings-toggle" :class="{ on: notifSettings.pushEnabled }" @click="notifSettings.pushEnabled = !notifSettings.pushEnabled; ui.toast(notifSettings.pushEnabled ? '推送已开启' : '推送已关闭')"><div class="settings-toggle-thumb"></div></div>
          </div>
          <template v-if="notifSettings.pushEnabled">
            <div class="settings-toggle-row">
              <div><div style="font-size:12.5px;color:var(--tx)">评论推送</div></div>
              <div class="settings-toggle" :class="{ on: notifSettings.pushComment }" @click="notifSettings.pushComment = !notifSettings.pushComment"><div class="settings-toggle-thumb"></div></div>
            </div>
            <div class="settings-toggle-row">
              <div><div style="font-size:12.5px;color:var(--tx)">点赞推送</div></div>
              <div class="settings-toggle" :class="{ on: notifSettings.pushLike }" @click="notifSettings.pushLike = !notifSettings.pushLike"><div class="settings-toggle-thumb"></div></div>
            </div>
          </template>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:4px">
          <button class="btn btn-p btn-sm" @click="ui.toast('通知设置已保存', 'success')">保存设置</button>
        </div>
      </div>

      <!-- 外观偏好 -->
      <div v-if="activeTab === 'appearance'" class="settings-section">
        <div class="settings-section-title">外观偏好</div>
        <div class="settings-section-desc">自定义你的视觉体验</div>

        <div class="settings-card">
          <div class="settings-card-title">主题</div>
          <div class="settings-theme-grid">
            <div class="settings-theme-option" :class="{ on: appearSettings.theme === 'dark' }" @click="appearSettings.theme = 'dark'; ui.toast('已切换到深色模式')">
              <div class="settings-theme-preview settings-theme-dark"><div class="settings-theme-preview-nav"></div><div class="settings-theme-preview-content"></div></div>
              <div class="settings-theme-label">深色</div>
            </div>
            <div class="settings-theme-option" :class="{ on: appearSettings.theme === 'light' }" @click="appearSettings.theme = 'light'; ui.toast('浅色模式即将上线')">
              <div class="settings-theme-preview settings-theme-light"><div class="settings-theme-preview-nav"></div><div class="settings-theme-preview-content"></div></div>
              <div class="settings-theme-label">浅色</div>
            </div>
            <div class="settings-theme-option" :class="{ on: appearSettings.theme === 'auto' }" @click="appearSettings.theme = 'auto'; ui.toast('已跟随系统主题')">
              <div class="settings-theme-preview settings-theme-auto"><div class="settings-theme-preview-nav"></div><div class="settings-theme-preview-content"></div></div>
              <div class="settings-theme-label">跟随系统</div>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">字体大小</div>
          <div class="settings-font-options">
            <div class="settings-font-option" :class="{ on: appearSettings.fontSize === 'small' }" @click="appearSettings.fontSize = 'small'">
              <span style="font-size:11px">A</span><span>小</span>
            </div>
            <div class="settings-font-option" :class="{ on: appearSettings.fontSize === 'medium' }" @click="appearSettings.fontSize = 'medium'">
              <span style="font-size:14px">A</span><span>中</span>
            </div>
            <div class="settings-font-option" :class="{ on: appearSettings.fontSize === 'large' }" @click="appearSettings.fontSize = 'large'">
              <span style="font-size:18px">A</span><span>大</span>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">代码主题</div>
          <select class="fi" v-model="appearSettings.codeTheme" style="cursor:pointer">
            <option value="github-dark">GitHub Dark</option>
            <option value="one-dark">One Dark Pro</option>
            <option value="dracula">Dracula</option>
            <option value="monokai">Monokai</option>
            <option value="nord">Nord</option>
          </select>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">其他选项</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">紧凑模式</div><div style="font-size:11px;color:var(--tx3)">减少内容间距，显示更多内容</div></div>
            <div class="settings-toggle" :class="{ on: appearSettings.compactMode }" @click="appearSettings.compactMode = !appearSettings.compactMode"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">减少动画</div><div style="font-size:11px;color:var(--tx3)">关闭过渡动画，适合低配设备</div></div>
            <div class="settings-toggle" :class="{ on: appearSettings.animationReduced }" @click="appearSettings.animationReduced = !appearSettings.animationReduced"><div class="settings-toggle-thumb"></div></div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:4px">
          <button class="btn btn-p btn-sm" @click="ui.toast('外观设置已保存', 'success')">保存设置</button>
        </div>
      </div>

      <!-- 隐私设置 -->
      <div v-if="activeTab === 'privacy'" class="settings-section">
        <div class="settings-section-title">隐私设置</div>
        <div class="settings-section-desc">控制你的信息可见范围</div>

        <div class="settings-card">
          <div class="settings-card-title">个人资料可见性</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">公开个人主页</div><div style="font-size:11px;color:var(--tx3)">允许所有人查看你的个人主页</div></div>
            <div class="settings-toggle" :class="{ on: privacySettings.profilePublic }" @click="privacySettings.profilePublic = !privacySettings.profilePublic"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">显示邮箱</div><div style="font-size:11px;color:var(--tx3)">在个人主页上显示你的邮箱地址</div></div>
            <div class="settings-toggle" :class="{ on: privacySettings.showEmail }" @click="privacySettings.showEmail = !privacySettings.showEmail"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">显示关注列表</div><div style="font-size:11px;color:var(--tx3)">允许他人查看你的关注和粉丝列表</div></div>
            <div class="settings-toggle" :class="{ on: privacySettings.showFollowing }" @click="privacySettings.showFollowing = !privacySettings.showFollowing"><div class="settings-toggle-thumb"></div></div>
          </div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">搜索可见</div><div style="font-size:11px;color:var(--tx3)">允许通过搜索找到你的账号</div></div>
            <div class="settings-toggle" :class="{ on: privacySettings.searchable }" @click="privacySettings.searchable = !privacySettings.searchable"><div class="settings-toggle-thumb"></div></div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">互动权限</div>
          <div class="settings-form-row">
            <label class="settings-label">谁可以给我发私信</label>
            <div class="settings-radio-group">
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="all" /><span>所有人</span></label>
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="following" /><span>仅关注的人</span></label>
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowMessage" value="none" /><span>关闭私信</span></label>
            </div>
          </div>
          <div class="settings-form-row" style="margin-top:12px">
            <label class="settings-label">谁可以评论我的内容</label>
            <div class="settings-radio-group">
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="all" /><span>所有人</span></label>
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="following" /><span>仅关注的人</span></label>
              <label class="settings-radio-item"><input type="radio" v-model="privacySettings.allowComment" value="none" /><span>关闭评论</span></label>
            </div>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">数据与分析</div>
          <div class="settings-toggle-row">
            <div><div style="font-size:12.5px;color:var(--tx)">允许数据分析</div><div style="font-size:11px;color:var(--tx3)">帮助我们改善产品体验（匿名数据）</div></div>
            <div class="settings-toggle" :class="{ on: privacySettings.dataAnalytics }" @click="privacySettings.dataAnalytics = !privacySettings.dataAnalytics"><div class="settings-toggle-thumb"></div></div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:4px">
          <button class="btn btn-p btn-sm" @click="ui.toast('隐私设置已保存', 'success')">保存设置</button>
        </div>
      </div>

      <!-- 第三方绑定 -->
      <div v-if="activeTab === 'binding'" class="settings-section">
        <div class="settings-section-title">第三方绑定</div>
        <div class="settings-section-desc">绑定第三方账号以快速登录</div>

        <div class="settings-card">
          <div class="settings-binding-item">
            <div class="settings-binding-icon" style="background:#07c160">💬</div>
            <div class="settings-binding-info">
              <div style="font-size:12.5px;color:var(--tx);font-weight:500">微信</div>
              <div style="font-size:11px;color:var(--tx3)">{{ bindings.wechat ? '已绑定' : '未绑定，绑定后可使用微信快速登录' }}</div>
            </div>
            <button class="btn btn-sm" :class="bindings.wechat ? 'btn-rd' : 'btn-g'" @click="toggleBinding('wechat')">{{ bindings.wechat ? '解绑' : '绑定' }}</button>
          </div>
          <div class="sep"></div>
          <div class="settings-binding-item">
            <div class="settings-binding-icon" style="background:#12b7f5">🐧</div>
            <div class="settings-binding-info">
              <div style="font-size:12.5px;color:var(--tx);font-weight:500">QQ</div>
              <div style="font-size:11px;color:var(--tx3)">{{ bindings.qq ? '已绑定' : '未绑定，绑定后可使用 QQ 快速登录' }}</div>
            </div>
            <button class="btn btn-sm" :class="bindings.qq ? 'btn-rd' : 'btn-g'" @click="toggleBinding('qq')">{{ bindings.qq ? '解绑' : '绑定' }}</button>
          </div>
          <div class="sep"></div>
          <div class="settings-binding-item">
            <div class="settings-binding-icon" style="background:#24292e">🐙</div>
            <div class="settings-binding-info">
              <div style="font-size:12.5px;color:var(--tx);font-weight:500">GitHub</div>
              <div style="font-size:11px;color:var(--tx3)">{{ bindings.github ? '已绑定 · @kapibala_dev' : '未绑定，绑定后可使用 GitHub 快速登录' }}</div>
            </div>
            <button class="btn btn-sm" :class="bindings.github ? 'btn-rd' : 'btn-g'" @click="toggleBinding('github')">{{ bindings.github ? '解绑' : '绑定' }}</button>
          </div>
          <div class="sep"></div>
          <div class="settings-binding-item">
            <div class="settings-binding-icon" style="background:#4285f4">🔍</div>
            <div class="settings-binding-info">
              <div style="font-size:12.5px;color:var(--tx);font-weight:500">Google</div>
              <div style="font-size:11px;color:var(--tx3)">{{ bindings.google ? '已绑定' : '未绑定，绑定后可使用 Google 快速登录' }}</div>
            </div>
            <button class="btn btn-sm" :class="bindings.google ? 'btn-rd' : 'btn-g'" @click="toggleBinding('google')">{{ bindings.google ? '解绑' : '绑定' }}</button>
          </div>
        </div>

        <div class="settings-card">
          <div class="settings-card-title">绑定说明</div>
          <div style="font-size:11.5px;color:var(--tx3);line-height:1.8">
            <p>• 绑定第三方账号后，可以使用该账号直接登录，无需输入密码</p>
            <p>• 解绑后，如果你没有设置密码，将无法通过该方式登录</p>
            <p>• 每个第三方账号只能绑定一个 kapibala 账号</p>
            <p>• 我们不会在未经你同意的情况下向第三方分享你的数据</p>
          </div>
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped>
.settings-page { display:flex; flex:1; overflow:hidden; min-height:0; }
.settings-nav { width:200px; background:var(--s1); border-right:.5px solid var(--bd); padding:16px 12px; flex-shrink:0; overflow-y:auto; }
.settings-nav-header { display:flex; align-items:center; gap:10px; margin-bottom:20px; }
.settings-nav-title { font-size:14px; font-weight:600; color:var(--tx); }
.settings-nav-group { margin-bottom:16px; }
.settings-nav-label { font-size:9.5px; font-weight:500; color:var(--tx3); text-transform:uppercase; letter-spacing:.08em; padding:0 8px; margin-bottom:4px; display:block; }
.settings-nav-item { display:flex; align-items:center; gap:8px; padding:7px 8px; border-radius:6px; font-size:12.5px; color:var(--tx2); cursor:pointer; transition:all .15s; margin-bottom:2px; }
.settings-nav-item:hover { background:var(--s2); color:var(--tx); }
.settings-nav-item.on { background:var(--s2); color:var(--al); }
.settings-nav-icon { font-size:14px; width:20px; text-align:center; }
.settings-nav-danger { color:var(--red) !important; }
.settings-nav-danger:hover { background:rgba(239,68,68,.08) !important; color:var(--red) !important; }
.settings-content { flex:1; overflow-y:auto; padding:24px 32px; max-width:680px; }
.settings-section-title { font-size:18px; font-weight:600; color:var(--tx); margin-bottom:4px; }
.settings-section-desc { font-size:12px; color:var(--tx3); margin-bottom:20px; }
.settings-card { background:var(--s1); border:.5px solid var(--bd); border-radius:10px; padding:16px; margin-bottom:14px; }
.settings-card-danger { border-color:rgba(239,68,68,.25); }
.settings-card-title { font-size:12px; font-weight:600; color:var(--tx); margin-bottom:12px; text-transform:uppercase; letter-spacing:.04em; }
.settings-form-row { margin-bottom:12px; }
.settings-label { display:block; font-size:11.5px; color:var(--tx2); margin-bottom:5px; }
.settings-required { color:var(--red); }
.settings-hint { font-size:10.5px; color:var(--tx3); margin-top:3px; text-align:right; }
.settings-input-with-badge { display:flex; align-items:center; gap:8px; }
.settings-input-with-badge .fi { flex:1; }
.settings-badge { font-size:10px; padding:2px 7px; border-radius:10px; white-space:nowrap; flex-shrink:0; }
.settings-badge-verified { background:rgba(34,197,94,.15); color:#22c55e; border:.5px solid rgba(34,197,94,.3); }
.settings-avatar-row { display:flex; align-items:center; gap:16px; }
.settings-avatar-info { flex:1; }
.settings-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:6px 0; }
.settings-toggle-row + .settings-toggle-row { border-top:.5px solid var(--bd); margin-top:2px; padding-top:10px; }
.settings-toggle { width:36px; height:20px; background:var(--s3); border-radius:10px; cursor:pointer; position:relative; transition:background .2s; flex-shrink:0; }
.settings-toggle.on { background:var(--amber); }
.settings-toggle-thumb { position:absolute; top:2px; left:2px; width:16px; height:16px; background:white; border-radius:50%; transition:transform .2s; box-shadow:0 1px 3px rgba(0,0,0,.3); }
.settings-toggle.on .settings-toggle-thumb { transform:translateX(16px); }
.settings-password-strength { display:flex; align-items:center; gap:8px; margin-top:6px; }
.settings-strength-label { font-size:10.5px; color:var(--tx3); white-space:nowrap; }
.settings-strength-bar { flex:1; height:4px; background:var(--s3); border-radius:2px; overflow:hidden; }
.settings-strength-fill { height:100%; border-radius:2px; transition:width .3s, background .3s; }
.strength-weak { background:var(--red); }
.strength-medium { background:#f59e0b; }
.strength-strong { background:#22c55e; }
.settings-strength-text { font-size:10.5px; white-space:nowrap; }
.text-weak { color:var(--red); }
.text-medium { color:#f59e0b; }
.text-strong { color:#22c55e; }
.settings-device-item { display:flex; align-items:center; gap:10px; padding:8px 0; }
.settings-device-item + .settings-device-item { border-top:.5px solid var(--bd); }
.settings-device-icon { font-size:20px; width:32px; text-align:center; }
.settings-device-info { flex:1; }
.settings-theme-grid { display:flex; gap:12px; }
.settings-theme-option { flex:1; cursor:pointer; border-radius:8px; overflow:hidden; border:2px solid var(--bd); transition:border-color .15s; }
.settings-theme-option.on { border-color:var(--amber); }
.settings-theme-preview { height:60px; display:flex; flex-direction:column; gap:4px; padding:6px; }
.settings-theme-dark { background:#0f0e0c; }
.settings-theme-light { background:#f5f5f0; }
.settings-theme-auto { background:linear-gradient(135deg,#0f0e0c 50%,#f5f5f0 50%); }
.settings-theme-preview-nav { height:8px; border-radius:3px; background:rgba(255,255,255,.12); }
.settings-theme-light .settings-theme-preview-nav { background:rgba(0,0,0,.12); }
.settings-theme-preview-content { flex:1; border-radius:3px; background:rgba(255,255,255,.06); }
.settings-theme-light .settings-theme-preview-content { background:rgba(0,0,0,.06); }
.settings-theme-label { text-align:center; font-size:11px; color:var(--tx2); padding:6px; background:var(--s2); }
.settings-font-options { display:flex; gap:10px; }
.settings-font-option { flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; padding:10px; border:1.5px solid var(--bd); border-radius:8px; cursor:pointer; font-size:11px; color:var(--tx2); transition:all .15s; }
.settings-font-option.on { border-color:var(--amber); color:var(--al); background:rgba(212,132,74,.06); }
.settings-radio-group { display:flex; gap:16px; flex-wrap:wrap; }
.settings-radio-item { display:flex; align-items:center; gap:5px; font-size:12px; color:var(--tx2); cursor:pointer; }
.settings-radio-item input[type="radio"] { accent-color:var(--amber); }
.settings-binding-item { display:flex; align-items:center; gap:12px; padding:8px 0; }
.settings-binding-icon { width:36px; height:36px; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0; }
.settings-binding-info { flex:1; }
</style>
