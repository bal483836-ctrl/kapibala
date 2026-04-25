import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import path from 'node:path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [
      vue(),
      AutoImport({
        imports: ['vue', 'vue-router', 'pinia', '@vueuse/core'],
        dts: 'src/auto-imports.d.ts'
      }),
      Components({
        dirs: ['src/components'],
        extensions: ['vue'],
        dts: 'src/components.d.ts'
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src')
      }
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      allowedHosts: true,
      proxy: {
        '/api': {
          target: env.VITE_API_BASE || 'http://localhost:4000',
          changeOrigin: true
        },
        '/uploads': {
          target: env.VITE_API_BASE || 'http://localhost:4000',
          changeOrigin: true
        },
        '/socket.io': {
          target: env.VITE_WS_BASE || 'http://localhost:4000',
          ws: true,
          changeOrigin: true
        }
      }
    },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/vue') || id.includes('node_modules/@vue') || id.includes('node_modules/pinia')) {
              return 'vue-core'
            }
            if (id.includes('node_modules/echarts') || id.includes('node_modules/vue-echarts')) {
              return 'vendor-chart'
            }
            if (id.includes('node_modules/marked')) {
              return 'markdown-marked'
            }
            if (id.includes('node_modules/highlight.js')) {
              return 'markdown-highlight'
            }
            if (id.includes('node_modules/katex')) {
              return 'markdown-katex'
            }
            if (id.includes('node_modules/dompurify')) {
              return 'markdown-sanitize'
            }
          }
        }
      }
    }
  }
})
