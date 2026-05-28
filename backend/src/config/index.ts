import { z } from 'zod'
import { config as loadEnvFile } from 'dotenv'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { existsSync } from 'node:fs'

// 环境变量加载顺序：先加载常规 .env，再用 .env.local 补齐缺失项。
// dotenv 默认不覆盖已存在的变量，因此容器环境变量与 backend/.env 始终优先。
//
// .env.local 是「测试用 AI 配置」：内含演示用的 API Key，仅用于本地/演示
// 环境下验证 AI 功能（笔记 AI 框、知识树、AI 搜索）。可随时删除该文件，
// 删除后只需在 backend/.env 或部署环境中配置真实 Key 即可。
const configDir = dirname(fileURLToPath(import.meta.url))
const backendRoot = resolve(configDir, '../..')
const repoRoot = resolve(backendRoot, '..')

for (const envPath of [
  resolve(backendRoot, '.env'),
  resolve(backendRoot, '.env.local'),
  resolve(repoRoot, '.env.local')
]) {
  if (existsSync(envPath)) {
    loadEnvFile({ path: envPath })
  }
}

const Boolish = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  }
  return value
}, z.boolean())

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  WEB_CONCURRENCY: z.coerce.number().int().positive().optional(),

  DATABASE_URL: z.string().min(1),
  DATABASE_DIRECT_URL: z.string().min(1).optional(),
  SHADOW_DATABASE_URL: z.string().min(1).optional(),

  REDIS_URL: z.string().min(1).default('redis://localhost:6379/0'),

  JWT_SECRET: z.string().min(24),
  JWT_REFRESH_SECRET: z.string().min(24),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('14d'),
  REFRESH_COOKIE_NAME: z.string().default('kpbl_refresh'),
  COOKIE_SECURE: Boolish.default(false),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().min(1).optional(),

  APP_PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: Boolish.default(true),

  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  ENABLE_SWAGGER: Boolish.optional(),
  ENABLE_IN_PROCESS_NOTE_CONSUMERS: Boolish.default(true),
  ENABLE_NOTE_SIDE_EFFECT_QUEUE: Boolish.default(true),
  ENABLE_EMBEDDED_QUEUE_WORKER: Boolish.optional(),
  NOTE_SIDE_EFFECT_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
  NOTE_SIDE_EFFECT_JOB_ATTEMPTS: z.coerce.number().int().positive().default(6),
  NOTE_SIDE_EFFECT_RETRY_DELAY_MS: z.coerce.number().int().positive().default(1000),

  UPLOAD_DIR: z.string().default('./uploads'),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
  SERVE_LOCAL_UPLOADS: Boolish.default(true),
  S3_ENDPOINT: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  S3_PUBLIC_BASE: z.string().min(1).optional(),
  S3_FORCE_PATH_STYLE: Boolish.default(false),

  // 代码执行沙箱（右侧 IDE 的编译/服务端语言执行）
  // none   = 不接入，编译语言返回 unsupported（仅 AI 静态分析）
  // piston = 使用 Piston 执行引擎（默认公共实例 emkc.org，免费无需密钥；可自建后填 CODE_SANDBOX_URL）
  CODE_SANDBOX_PROVIDER: z.enum(['none', 'piston']).default('piston'),
  CODE_SANDBOX_URL: z.string().url().default('https://emkc.org/api/v2/piston'),
  CODE_SANDBOX_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),

  SMS_PROVIDER: z.enum(['mock', 'aliyun', 'tencent']).default('mock'),
  SMS_ACCESS_KEY: z.string().optional(),
  SMS_SECRET_KEY: z.string().optional(),
  SMS_SIGN_NAME: z.string().optional(),
  SMS_TEMPLATE: z.string().optional(),

  OAUTH_WECHAT_APPID: z.string().optional(),
  OAUTH_WECHAT_SECRET: z.string().optional(),
  OAUTH_QQ_APPID: z.string().optional(),
  OAUTH_QQ_SECRET: z.string().optional(),
  OAUTH_GOOGLE_ID: z.string().optional(),
  OAUTH_GOOGLE_SECRET: z.string().optional(),
  OAUTH_GITHUB_ID: z.string().optional(),
  OAUTH_GITHUB_SECRET: z.string().optional(),
  OAUTH_CALLBACK_BASE: z.string().url().default('http://localhost:4000/api/auth/oauth'),

  AI_DEEPSEEK_KEY: z.string().optional(),
  AI_DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com'),
  AI_KIMI_KEY: z.string().optional(),
  AI_KIMI_BASE_URL: z.string().url().default('https://api.moonshot.cn/v1'),
  AI_OPENAI_KEY: z.string().optional(),
  AI_ANTHROPIC_KEY: z.string().optional(),
  AI_ROUTER_STRATEGY: z.enum(['builtin', 'custom']).default('builtin'),
  AI_PRICE_DEEPSEEK_CHAT_INPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(1),
  AI_PRICE_DEEPSEEK_CHAT_OUTPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(2),
  AI_PRICE_DEEPSEEK_REASONER_INPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(3),
  AI_PRICE_DEEPSEEK_REASONER_OUTPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(6),
  AI_PRICE_KIMI_INPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(4.2),
  AI_PRICE_KIMI_OUTPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(18),
  AI_PRICE_KIMI_THINKING_INPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(4.2),
  AI_PRICE_KIMI_THINKING_OUTPUT_CNY_PER_MTOK: z.coerce.number().min(0).default(18),
  AI_CONCURRENCY_LIMIT_PER_USER: z.coerce.number().int().min(1).default(5),
  AI_CONCURRENCY_LIMIT_GLOBAL: z.coerce.number().int().min(1).default(200),
  AI_REQUEST_QUEUE_MAX: z.coerce.number().int().min(10).default(1000),
  AI_DEFAULT_MODEL: z.string().default('deepseek-v3'),
  AI_SIMPLE_TASK_MODEL: z.string().optional(),
  AI_COMPLEX_TASK_MODEL: z.string().optional(),
  AI_INLINE_MODEL: z.string().optional(),
  AI_FALLBACK_MODEL: z.string().optional(),

  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  ALIPAY_APP_ID: z.string().optional(),
  ALIPAY_PRIVATE_KEY: z.string().optional(),
  WECHAT_PAY_MCHID: z.string().optional(),
  WECHAT_PAY_PRIVATE_KEY: z.string().optional(),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')
}).superRefine((value, ctx) => {
  const hasS3Config = Boolean(
    value.S3_BUCKET || value.S3_ENDPOINT || value.S3_ACCESS_KEY || value.S3_SECRET_KEY || value.S3_PUBLIC_BASE || value.S3_REGION
  )

  if (!value.SERVE_LOCAL_UPLOADS && !hasS3Config) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: '当 SERVE_LOCAL_UPLOADS=false 时，必须提供一套可用的 S3 存储配置。',
      path: ['SERVE_LOCAL_UPLOADS']
    })
  }

  if (hasS3Config) {
    if (!value.S3_BUCKET) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '启用对象存储时必须提供 S3_BUCKET。', path: ['S3_BUCKET'] })
    }
    if (!value.S3_ACCESS_KEY) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '启用对象存储时必须提供 S3_ACCESS_KEY。', path: ['S3_ACCESS_KEY'] })
    }
    if (!value.S3_SECRET_KEY) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '启用对象存储时必须提供 S3_SECRET_KEY。', path: ['S3_SECRET_KEY'] })
    }
  }

  if (value.COOKIE_SAME_SITE === 'none' && !value.COOKIE_SECURE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: '当 COOKIE_SAME_SITE=none 时，COOKIE_SECURE 必须为 true。',
      path: ['COOKIE_SECURE']
    })
  }

  if (value.NODE_ENV === 'production') {
    if (value.JWT_SECRET.includes('change-me') || value.JWT_SECRET.includes('kapibala-dev')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '生产环境必须使用真实 JWT_SECRET。', path: ['JWT_SECRET'] })
    }
    if (value.JWT_REFRESH_SECRET.includes('change-me') || value.JWT_REFRESH_SECRET.includes('kapibala-dev')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '生产环境必须使用真实 JWT_REFRESH_SECRET。', path: ['JWT_REFRESH_SECRET'] })
    }
  }
})

const safeJwtSecret = process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 24
  ? process.env.JWT_SECRET
  : 'kapibala-dev-jwt-secret-change-me-in-production-please'
const safeJwtRefreshSecret = process.env.JWT_REFRESH_SECRET && process.env.JWT_REFRESH_SECRET.length >= 24
  ? process.env.JWT_REFRESH_SECRET
  : 'kapibala-dev-refresh-secret-change-me-in-production-please'

const parsedEnv = EnvSchema.parse({
  ...process.env,
  JWT_SECRET: safeJwtSecret,
  JWT_REFRESH_SECRET: safeJwtRefreshSecret,
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://kapibala:kapibala@localhost:5432/kapibala?schema=public'
})

export const env = {
  ...parsedEnv,
  ENABLE_SWAGGER: parsedEnv.ENABLE_SWAGGER ?? parsedEnv.NODE_ENV !== 'production',
  ENABLE_EMBEDDED_QUEUE_WORKER: parsedEnv.ENABLE_EMBEDDED_QUEUE_WORKER ?? parsedEnv.NODE_ENV !== 'production'
}

export const isProd = env.NODE_ENV === 'production'

export const refreshCookieOptions = {
  httpOnly: true,
  path: '/',
  sameSite: env.COOKIE_SAME_SITE,
  secure: env.COOKIE_SECURE,
  maxAge: 14 * 24 * 3600,
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {})
} as const
