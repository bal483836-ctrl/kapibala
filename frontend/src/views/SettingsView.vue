<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
router.replace({ name: 'profile', params: { tab: 'settings' } })
</script>

<template><div></div></template>
