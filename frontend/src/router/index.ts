import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import NProgress from 'nprogress'

// 中文：路由表。按业务模块组织 - 首页/搜索/空间/笔记/广场/工具/视频/学习/Idea/帖子/订单/作者/个人中心/设置/OAuth/管理后台/404。
// meta.requireAuth 标记需要登录，meta.requireAdmin 标记需要管理员/审核员角色，meta.title 用于动态文档标题。
const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('@/views/HomeView.vue'), meta: { title: '首页' } },
  { path: '/search', name: 'search', component: () => import('@/views/SearchView.vue'), meta: { title: '搜索' } },
  { path: '/space', name: 'space', component: () => import('@/views/SpaceView.vue'), meta: { title: '我的空间', requireAuth: true } },
  { path: '/notes/:id?', name: 'notes', component: () => import('@/views/NotesView.vue'), meta: { title: '笔记', requireAuth: true } },
  { path: '/plaza', name: 'plaza', component: () => import('@/views/PlazaView.vue'), meta: { title: '广场' } },
  { path: '/plaza/columns/:id', name: 'column-detail', component: () => import('@/views/PlazaDetailView.vue'), meta: { title: '专栏详情' } },
  { path: '/plaza/:kind/:id', name: 'plaza-detail', component: () => import('@/views/PlazaDetailView.vue'), meta: { title: '广场详情' } },
  { path: '/tools', name: 'tools', component: () => import('@/views/ToolsView.vue'), meta: { title: 'AI 工具' } },
  { path: '/video/:id', name: 'videoDetail', component: () => import('@/views/VideoDetailView.vue'), meta: { title: '视频播放' } },
  { path: '/video', name: 'video', component: () => import('@/views/VideoView.vue'), meta: { title: '视频专区' } },
  { path: '/learn/:trackId?', name: 'learn', component: () => import('@/views/LearnView.vue'), meta: { title: '学习' } },
  { path: '/idea', name: 'idea', component: () => import('@/views/IdeaView.vue'), meta: { title: 'Idea' } },
  { path: '/idea/:id', name: 'idea-detail', component: () => import('@/views/IdeaView.vue'), meta: { title: 'Idea 详情' } },
  { path: '/post/:id', name: 'post', component: () => import('@/views/PostDetailView.vue'), meta: { title: '帖子详情' } },
  { path: '/orders', name: 'order-list', component: () => import('@/views/OrderListView.vue'), meta: { title: '我的订单', requireAuth: true } },
  { path: '/orders/:id', name: 'order-detail', component: () => import('@/views/OrderDetailView.vue'), meta: { title: '订单详情', requireAuth: true } },
  { path: '/author/:id', name: 'author', component: () => import('@/views/AuthorView.vue'), meta: { title: '作者主页' } },
  { path: '/profile/:tab?', name: 'profile', component: () => import('@/views/ProfileView.vue'), meta: { title: '个人中心', requireAuth: true } },
  { path: '/settings/:tab?', name: 'settings', component: () => import('@/views/SettingsView.vue'), meta: { title: '设置', requireAuth: true } },
  { path: '/oauth/callback', name: 'oauth-callback', component: () => import('@/views/OAuthCallbackView.vue'), meta: { title: '登录中' } },
  { path: '/admin/:tab?', name: 'admin', component: () => import('@/views/AdminView.vue'), meta: { title: '后台管理', requireAuth: true, requireAdmin: true } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue'), meta: { title: '404' } }
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(_to, _from, saved) {
    return saved ?? { top: 0 }
  }
})

// 中文摘要：全局前置守卫 - 设置文档标题、登录态校验、管理员权限校验，并启动顶部进度条
router.beforeEach(async (to, _from, next) => {
  NProgress.start()
  document.title = `${(to.meta.title as string) || ''} · kapibala 社区`
  // preview=1 参数：后台审核 iframe 预览模式，跳过登录检查
  const isPreviewMode = to.query.preview === '1'
  if (to.meta.requireAuth && !isPreviewMode) {
    const { useAuthStore } = await import('@/stores/auth')
    const auth = useAuthStore()
    if (!auth.isLoggedIn) {
      const { useUiStore } = await import('@/stores/ui')
      useUiStore().openLogin()
      return next(false)
    }
    if (to.meta.requireAdmin) {
      const role = String(auth.user?.role || '').toUpperCase()
      if (role !== 'ADMIN' && role !== 'MODERATOR') {
        return next('/')
      }
    }
  }
  next()
})

// 中文摘要：全局后置钩子 - 结束进度条并异步上报页面浏览埋点
router.afterEach((to) => {
  NProgress.done()
  // 页面浏览埋点（延迟一帧确保 DOM 已渲染）
  requestAnimationFrame(() => {
    import('@/lib/track').then(({ trackEvent }) => {
      trackEvent('page.viewed', {
        page: String(to.name || to.path),
        path: to.path,
        title: (to.meta.title as string) || '',
      })
    }).catch(() => undefined)
  })
})

export default router
