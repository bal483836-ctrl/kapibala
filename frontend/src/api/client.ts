import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'

const BASE = import.meta.env.VITE_API_BASE || '/api'

export const http: AxiosInstance = axios.create({
  baseURL: BASE.endsWith('/api') ? BASE : `${BASE}/api`,
  timeout: 20_000,
  withCredentials: true
})

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem('kapibala.accessToken')
  if (token) {
    config.headers = config.headers ?? {}
    ;(config.headers as Record<string, string>).Authorization = `Bearer ${token}`
  }
  return config
})

let refreshing = false
let waiters: Array<{ resolve: (value: unknown) => void; reject: (reason?: unknown) => void; retry: () => Promise<unknown> }> = []

http.interceptors.response.use(
  (r) => r,
  async (error) => {
    const { response, config } = error
    if (!response) return Promise.reject(error)
    // Transparent token refresh
    if (response.status === 401 && !config.__retried) {
      config.__retried = true
      if (!refreshing) {
        refreshing = true
        try {
          const r = await axios.post(`${http.defaults.baseURL}/auth/refresh`, {}, { withCredentials: true })
          localStorage.setItem('kapibala.accessToken', r.data.accessToken)
          const queued = waiters
          waiters = []
          queued.forEach(({ resolve, reject, retry }) => {
            retry().then(resolve).catch(reject)
          })
          return http.request(config)
        } catch (e) {
          localStorage.removeItem('kapibala.accessToken')
          const queued = waiters
          waiters = []
          queued.forEach(({ reject }) => reject(e))
          return Promise.reject(e)
        } finally {
          refreshing = false
        }
      }
      return new Promise((resolve, reject) => {
        waiters.push({
          resolve,
          reject,
          retry: () => http.request(config)
        })
      })
    }
    // 提取后端真实错误信息，覆盖 axios 默认 "Request failed with status code XXX"
    const data: any = response.data
    const backendMessage =
      (data && typeof data === 'object' && (data.message || data.error || data.detail)) ||
      (typeof data === 'string' ? data : '')
    if (backendMessage) error.message = String(backendMessage).slice(0, 240)
    return Promise.reject(error)
  }
)

export async function apiGet<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await http.get<T>(url, { params })
  return data
}
export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const { data } = await http.post<T>(url, body)
  return data
}
export async function apiPut<T>(url: string, body?: unknown): Promise<T> {
  const { data } = await http.put<T>(url, body)
  return data
}
export async function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  const { data } = await http.patch<T>(url, body)
  return data
}
export async function apiDelete<T>(url: string): Promise<T> {
  const { data } = await http.delete<T>(url)
  return data
}
