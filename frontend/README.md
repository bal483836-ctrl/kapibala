# kapibala — Frontend

Vue 3 · Vite · Pinia · Vue Router 4 · WebGPU · TypeScript

```
src/
├─ main.ts                   # bootstrap
├─ App.vue                   # shell: NavBar + <RouterView> + global modals
├─ router/                   # 12 路由 + 登录守卫
├─ api/                      # axios client + refresh rotation + endpoint objects
├─ stores/                   # auth / ui pinia stores
├─ composables/useWebGPU.ts  # on-device ghost text (WebGPU → JS fallback)
├─ styles/
│  ├─ prototype.css          # 原型 CSS（像素级还原，请勿编辑）
│  └─ base.css               # Vue-only 附加样式（route 过渡、md-body、katex）
├─ components/
│  ├─ NavBar.vue · LoginModal.vue · SearchOverlay.vue · MessageDrawer.vue
│  ├─ ToastHost.vue · PublishModal.vue · DetailRouter.vue
└─ views/
   ├─ HomeView · PlazaView · ToolsView · VideoView · LearnView
   ├─ PostDetailView · AuthorView
   ├─ SpaceView (工作台) · NotesView (WebGPU 编辑器)
   ├─ ProfileView · SettingsView · NotFoundView
```

## 核心原则

1. **像素级还原**：`prototype.css` 原样保留；Vue 组件只对应 class 名，不重写样式。
2. **离线优先**：笔记的 Ghost Text 走 WebGPU，无 GPU 自动降级 JS n-gram。
3. **与后端解耦**：所有调用经 `api/client.ts` 走 `/api/*`，token 自动透明刷新。

## 环境变量

```
VITE_API_BASE=http://localhost:4000      # dev 直连后端
VITE_WS_BASE=http://localhost:4000       # WebSocket endpoint
VITE_ENABLE_WEBGPU=true                  # 允许笔记编辑器使用 WebGPU
```

生产构建推荐把 `VITE_API_BASE=/api`，走同源反代。

## 脚本

```bash
npm run dev        # Vite dev server
npm run build      # 静态资源输出至 dist/
npm run preview    # 本地 serve dist/
```
