import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import NProgress from 'nprogress'
import 'nprogress/nprogress.css'

import App from './App.vue'
import router from './router'

// Original prototype stylesheet (pixel-perfect fidelity with design)
import './styles/prototype.css'
// Vue-specific base additions
import './styles/base.css'

NProgress.configure({ showSpinner: false, trickleSpeed: 120, minimum: 0.1 })

const app = createApp(App)
const pinia = createPinia()
pinia.use(piniaPluginPersistedstate)

app.use(pinia)
app.use(router)

app.config.errorHandler = (err, _instance, info) => {
  // In production this would be piped to Sentry / an APM backend
  console.error('[kapibala]', info, err)
}

app.mount('#app')
