<!-- 中文：404 页面。 -->
<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
</script>
<template>
  <div class="page on" style="flex-direction:column; align-items:center; justify-content:center; text-align:center">
    <div style="font-size:64px; margin-bottom:12px">🦫</div>
    <h1 style="font-family:var(--fs); font-size:28px">迷路的卡比巴拉</h1>
    <p style="color:var(--tx2); max-width:360px">你访问的页面不存在或已被搬家。</p>
    <button class="btn btn-p" style="margin-top:14px" @click="router.push({ name: 'home' })">返回首页</button>
  </div>
</template>
