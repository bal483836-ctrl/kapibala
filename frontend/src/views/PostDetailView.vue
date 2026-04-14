<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PostApi } from '@/api/endpoints'
import type { Post, Comment } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useLazyMarkdown } from '@/composables/useLazyMarkdown'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()

const post = ref<Post | null>(null)
const comments = ref<Comment[]>([])
const draft = ref('')
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    post.value = await PostApi.detail(route.params.id as string)
    comments.value = await PostApi.comments(route.params.id as string)
  } finally { loading.value = false }
}

onMounted(load)

async function toggleLike() {
  if (!post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const r = await PostApi.like(post.value.id)
    post.value.isLiked = r.liked
    post.value.likes = r.likes
  } catch { /* noop */ }
}

async function toggleBookmark() {
  if (!post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const r = await PostApi.bookmark(post.value.id)
    post.value.isBookmarked = r.bookmarked
    ui.toast(r.bookmarked ? '已收藏' : '已取消收藏', 'success')
  } catch { /* noop */ }
}

async function submitComment() {
  if (!draft.value.trim() || !post.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const c = await PostApi.addComment(post.value.id, draft.value)
    comments.value.unshift(c)
    draft.value = ''
    ui.toast('评论已发布', 'success')
  } catch { ui.toast('发布失败', 'error') }
}

const markdownSource = computed(() => post.value?.contentMarkdown || '')
const { html } = useLazyMarkdown(markdownSource)
</script>

<template>
  <div id="page-postdetail" class="page on" style="flex-direction:row">
    <div style="flex:1; overflow-y:auto; padding:20px 24px; max-width:860px; margin:0 auto">
      <button class="btn btn-g btn-sm" @click="router.back()">← 返回</button>

      <article v-if="post" style="margin-top:14px">
        <h1 style="font-family:var(--fs); font-size:26px; font-weight:600; margin:0 0 10px; line-height:1.4">{{ post.title }}</h1>
        <div class="pmeta">
          <div class="ava a28" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ post.author.nickname[0] }}</div>
          <span style="font-size:12px; color:var(--tx2); cursor:pointer" @click="router.push({ name: 'author', params: { id: post.author.id } })">{{ post.author.nickname }}</span>
          <span class="dot"></span>
          <span style="font-size:11.5px; color:var(--tx3)">{{ new Date(post.createdAt).toLocaleString() }}</span>
          <span class="dot"></span>
          <span style="font-size:11.5px; color:var(--tx3)">👁 {{ post.views }}</span>
        </div>

        <div class="ptags" style="margin-top:10px">
          <span v-for="t in post.tags" :key="t" class="tag t-am">#{{ t }}</span>
        </div>

        <div class="md-body" v-html="html" style="margin-top:18px; line-height:1.85"></div>

        <div style="display:flex; gap:8px; margin-top:20px; padding-top:16px; border-top:.5px solid var(--bd)">
          <button class="btn" :class="post.isLiked ? 'btn-p' : 'btn-g'" @click="toggleLike">♥ 点赞 {{ post.likes }}</button>
          <button class="btn" :class="post.isBookmarked ? 'btn-p' : 'btn-g'" @click="toggleBookmark">⭐ {{ post.isBookmarked ? '已收藏' : '收藏' }}</button>
          <button class="btn btn-g">🔗 分享</button>
          <button class="btn btn-g" style="margin-left:auto">💬 评论 {{ comments.length }}</button>
        </div>
      </article>

      <!-- 评论区 -->
      <section style="margin-top:26px">
        <div class="sec-lbl">评论 ({{ comments.length }})</div>
        <div style="display:flex; gap:10px; margin-bottom:14px">
          <div class="ava a32" style="background:linear-gradient(135deg,#d4844a,#a86024)">{{ auth.user?.nickname?.[0] || '?' }}</div>
          <div style="flex:1">
            <textarea class="fi" rows="3" v-model="draft" placeholder="分享你的看法…" style="resize:vertical"></textarea>
            <div style="display:flex; justify-content:flex-end; margin-top:6px">
              <button class="btn btn-p btn-sm" @click="submitComment">发布评论</button>
            </div>
          </div>
        </div>

        <div v-for="c in comments" :key="c.id" style="display:flex; gap:10px; padding:10px 0; border-bottom:.5px solid var(--bd)">
          <div class="ava a32" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ c.author.nickname[0] }}</div>
          <div style="flex:1">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px">
              <span style="font-size:12px; font-weight:500">{{ c.author.nickname }}</span>
              <span style="font-size:10.5px; color:var(--tx3)">{{ new Date(c.createdAt).toLocaleString() }}</span>
            </div>
            <div style="font-size:12.5px; line-height:1.8; color:var(--tx)">{{ c.content }}</div>
          </div>
        </div>
        <div v-if="!comments.length" style="padding:18px; text-align:center; color:var(--tx3)">暂无评论，快来抢沙发吧</div>
      </section>
    </div>

    <!-- 右侧侧栏（作者信息 + 相关推荐） -->
    <aside class="hside" style="width:280px">
      <div v-if="post" class="card" style="text-align:center">
        <div class="ava a72" style="margin:0 auto 10px; background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ post.author.nickname[0] }}</div>
        <div class="ptitle" style="font-size:14px; margin:0">{{ post.author.nickname }}</div>
        <div class="pexc" style="margin:4px 0 10px; font-size:11.5px">{{ post.author.bio || '这个人很神秘，还没有简介' }}</div>
        <button class="btn btn-p btn-sm" style="width:100%">关注</button>
      </div>

      <div class="sep"></div>
      <div class="sec-lbl">相关推荐</div>
      <div style="color:var(--tx3); font-size:11.5px; padding:12px 0">基于标签匹配的相似帖子将在此显示。</div>
    </aside>
  </div>
</template>
