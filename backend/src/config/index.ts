import 'dotenv/config'
import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),

  DATABASE_URL: z.string(),
  SHADOW_DATABASE_URL: z.string().optional(),

  REDIS_URL: z.string().default('redis://localhost:6379/0'),

  JWT_SECRET: z.string().min(24),
  JWT_REFRESH_SECRET: z.string().min(24),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('14d'),

  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  RATE_LIMIT_MAX: z.coerce.number().default(120),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),

  UPLOAD_DIR: z.string().default('./uploads'),
  UPLOAD_MAX_BYTES: z.coerce.number().default(50 * 1024 * 1024),
  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_PUBLIC_BASE: z.string().optional(),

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
  OAUTH_CALLBACK_BASE: z.string().default('http://localhost:4000/api/auth/oauth'),

  AI_DEEPSEEK_KEY: z.string().optional(),
  AI_OPENAI_KEY: z.string().optional(),
  AI_ANTHROPIC_KEY: z.string().optional(),
  AI_ROUTER_STRATEGY: z.enum(['builtin', 'custom']).default('builtin'),
  AI_DEFAULT_MODEL: z.string().default('deepseek-v3'),
  AI_SIMPLE_TASK_MODEL: z.string().optional(),
  AI_COMPLEX_TASK_MODEL: z.string().optional(),
  AI_GHOST_MODEL: z.string().optional(),
  AI_INLINE_MODEL: z.string().optional(),
  AI_FALLBACK_MODEL: z.string().optional(),

  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  ALIPAY_APP_ID: z.string().optional(),
  ALIPAY_PRIVATE_KEY: z.string().optional(),
  WECHAT_PAY_MCHID: z.string().optional(),
  WECHAT_PAY_PRIVATE_KEY: z.string().optional(),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')
})

export const env = EnvSchema.parse({
  ...process.env,
  // Runtime-friendly fallback secrets for dev (override in production!)
  JWT_SECRET: process.env.JWT_SECRET || 'kapibala-dev-jwt-secret-change-me-in-production-please',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'kapibala-dev-refresh-secret-change-me-in-production-please',
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://kapibala:kapibala@localhost:5432/kapibala?schema=public'
})

export const isProd = env.NODE_ENV === 'production'
