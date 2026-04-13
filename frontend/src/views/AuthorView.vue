<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UserApi, PostApi } from '@/api/endpoints'
import type { UserProfile, Post } from '@/types'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const user = ref<UserProfile | null>(null)
const posts = ref<Post[]>([])
const tab = ref<'posts' | 'resources' | 'liked' | 'about'>('posts')
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    user.value = await UserApi.profile(route.params.id as string)
    const list = await PostApi.list({ author: route.params.id as string, page: 1, pageSize: 30 })
    posts.value = list.items
  } finally { loading.value = false }
}

async function toggleFollow() {
  if (!user.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const r = await UserApi.follow(user.value.id)
    user.value.isFollowing = r.following
    ui.toast(r.following ? '关注成功' : '已取消关注', 'success')
  } catch { /* noop */ }
}

onMounted(load)
</script>

<template>
  <div id="page-author" class="page on">
    <div style="flex:1; overflow-y:auto">
      <!-- 封面 & 信息 -->
      <header style="padding:28px 24px 14px; display:flex; align-items:flex-start; gap:18px; border-bottom:.5px solid var(--bd)">
        <div class="ava a72" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0); width:88px; height:88px; font-size:32px">
          {{ user?.nickname?.[0] || '?' }}
        </div>
        <div style="flex:1">
          <h1 style="font-family:var(--fs); font-size:22px; margin:0 0 4px">{{ user?.nickname }}</h1>
          <div style="color:var(--tx3); font-size:12px">@{{ user?.username }} · Lv {{ user?.level || 1 }}</div>
          <div v-if="user?.bio" style="color:var(--tx2); margin-top:6px; font-size:12.5px">{{ user.bio }}</div>
          <div class="ptags" style="margin-top:8px">
            <span v-for="t in user?.tags || []" :key="t" class="tag">#{{ t }}</span>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; align-items:flex-end">
          <div style="display:flex; gap:18px; font-size:11px">
            <div><strong style="font-size:15px">{{ user?.followers || 0 }}</strong> <span style="color:var(--tx3)">粉丝</span></div>
            <div><strong style="font-size:15px">{{ user?.following || 0 }}</strong> <span style="color:var(--tx3)">关注</span></div>
            <div><strong style="font-size:15px">{{ posts.length }}</strong> <span style="color:var(--tx3)">帖子</span></div>
          </div>
          <button class="btn btn-p btn-sm" @click="toggleFollow">{{ user?.isFollowing ? '已关注' : '+ 关注' }}</button>
        </div>
      </header>

      <!-- Tab -->
      <div class="ftabs" style="padding:0 24px">
        <div class="ftab" :class="{ on: tab === 'posts' }" @click="tab = 'posts'">帖子</div>
        <div class="ftab" :class="{ on: tab === 'resources' }" @click="tab = 'resources'">资源</div>
        <div class="ftab" :class="{ on: tab === 'liked' }" @click="tab = 'liked'">喜欢</div>
        <div class="ftab" :class="{ on: tab === 'about' }" @click="tab = 'about'">关于</div>
      </div>

      <div style="padding:16px 24px">
        <template v-if="tab === 'posts'">
          <article v-for="p in posts" :key="p.id" class="pcard" @click="router.push({ name: 'post', params: { id: p.id } })">
            <div class="ptitle">{{ p.title }}</div>
            <div class="pexc">{{ p.excerpt }}</div>
            <div class="pstats">
              <span>♥ {{ p.likes }}</span><span>💬 {{ p.comments }}</span><span>👁 {{ p.views }}</span>
            </div>
          </article>
          <div v-if="!posts.length" style="padding:30px; text-align:center; color:var(--tx3)">暂无帖子</div>
        </template>
        <template v-else-if="tab === 'about'">
          <div class="card">
            <div class="sec-lbl">自我介绍</div>
            <div class="pexc">{{ user?.bio || '该用户还没有填写介绍。' }}</div>
            <div class="sep"></div>
            <div class="sec-lbl">加入时间</div>
            <div class="pexc">{{ user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—' }}</div>
          </div>
        </template>
        <template v-else>
          <div style="padding:30px; text-align:center; color:var(--tx3)">数据将在接入后台后显示</div>
        </template>
      </div>
    </div>
  </div>
</template>
