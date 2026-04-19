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
let waiters: Array<() => void> = []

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
          waiters.forEach((fn) => fn())
          waiters = []
        } catch (e) {
          localStorage.removeItem('kapibala.accessToken')
          waiters = []
          return Promise.reject(e)
        } finally {
          refreshing = false
        }
      }
      return new Promise((resolve) => {
        waiters.push(() => resolve(http.request(config)))
      })
    }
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
