/**
 * 认证路由模块
 * 模块职责：处理注册、登录、刷新、找回密码、OAuth 与手机/邮箱绑定等鉴权流程
 * 主要端点分类：
 *   - 短信/验证码：/auth/sms、/auth/forgot-password/*
 *   - 注册登录：/auth/register、/auth/login、/auth/refresh、/auth/logout
 *   - 当前用户与绑定：/auth/me、/auth/bind-phone/*、/auth/identity-verify/*、/auth/change-password
 *   - OAuth：/auth/oauth/:provider/url、Google/GitHub 回调
 * 涉及表/服务：User、Identity、Session；services/auth、sms、community-events
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { publishTrackEvent } from '../services/community-events.js'
import { sendSmsCode, verifySmsCode, sendEmailCode, verifyEmailCode } from '../services/sms.js'
import { hashPassword, issueSession, publicUser, rotateSession, verifyPassword } from '../services/auth.js'
import { env, refreshCookieOptions } from '../config/index.js'

const LoginSchema = z.object({
  method: z.enum(['phone', 'email', 'password']),
  phone: z.string().optional(),
  email: z.string().optional(),
  username: z.string().optional(),
  code: z.string().length(6).optional(),
  password: z.string().min(1).optional()
})

// 用户名规则：2-20 位，仅允许中文、英文、数字、下划线
const USERNAME_REGEX = /^[一-龥A-Za-z0-9_]{2,20}$/
// 密码规则：至少 8 位，含字母与数字
const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/
const PHONE_REGEX = /^1[3-9]\d{9}$/

const RegisterSchema = z.object({
  phone: z.string().regex(PHONE_REGEX, '请输入有效的手机号'),
  email: z.string().email().optional(),
  code: z.string().length(6, '验证码必须为 6 位'),
  username: z.string().regex(USERNAME_REGEX, '用户名仅支持中文、英文、数字、下划线，长度 2-20'),
  password: z.string().regex(PASSWORD_REGEX, '密码至少 8 位且需同时包含字母和数字'),
  confirmPassword: z.string(),
  nickname: z.string().min(1).max(30).optional(),
  termsAgreed: z.literal(true, { errorMap: () => ({ message: '请先阅读并同意使用条款' }) })
}).refine((d) => d.password === d.confirmPassword, {
  path: ['confirmPassword'],
  message: '两次输入的密码不一致'
})

const ForgotSendCodeSchema = z.object({
  phone: z.string().regex(PHONE_REGEX, '请输入有效的手机号')
})

const ForgotResetSchema = z.object({
  phone: z.string().regex(PHONE_REGEX, '请输入有效的手机号'),
  code: z.string().length(6, '验证码必须为 6 位'),
  newPassword: z.string().regex(PASSWORD_REGEX, '密码至少 8 位且需同时包含字母和数字'),
  confirmPassword: z.string()
}).refine((d) => d.newPassword === d.confirmPassword, {
  path: ['confirmPassword'],
  message: '两次输入的密码不一致'
})

export function registerAuthRoutes(app: FastifyInstance) {
  // 中文摘要：向手机号或邮箱下发登录/注册验证码
  app.post('/auth/sms', async (req, reply) => {
    const body = z.object({ phone: z.string() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ message: body.error.issues[0].message })
    if (/@/.test(body.data.phone)) {
      await sendEmailCode(body.data.phone)
    } else {
      await sendSmsCode(body.data.phone)
    }
    return { ok: true }
  })

  // 用户名可用性检查
  app.post('/auth/check-username', async (req, reply) => {
    const body = z.object({ username: z.string() }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ available: false, message: '参数无效' })
    if (!USERNAME_REGEX.test(body.data.username)) {
      return { available: false, message: '用户名仅支持中文、英文、数字、下划线，长度 2-20' }
    }
    const existed = await app.prisma.user.findUnique({ where: { username: body.data.username }, select: { id: true } })
    return { available: !existed, message: existed ? '该用户名已被使用' : 'OK' }
  })

  // 中文摘要：手机/邮箱验证码 + 密码注册新账号并签发会话
  app.post('/auth/register', async (req, reply) => {
    const parsed = RegisterSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0].message })
    const { phone, email, code, username, password, nickname } = parsed.data

    // 先校验唯一性，给出友好提示（DB 也有 unique 兜底）
    const dupPhone = phone ? await app.prisma.user.findUnique({ where: { phone }, select: { id: true } }) : null
    if (dupPhone) return reply.code(409).send({ message: '该手机号已注册，请直接登录或使用找回密码' })

    const dupUsername = await app.prisma.user.findUnique({ where: { username }, select: { id: true } })
    if (dupUsername) return reply.code(409).send({ message: '该用户名已被使用，请换一个' })

    if (email) {
      const dupEmail = await app.prisma.user.findUnique({ where: { email }, select: { id: true } })
      if (dupEmail) return reply.code(409).send({ message: '该邮箱已注册' })
    }

    let verified = false
    if (phone) verified = await verifySmsCode(phone, code)
    else if (email) verified = await verifyEmailCode(email, code)
    if (!verified) return reply.code(400).send({ message: '验证码无效或已过期' })

    const user = await app.prisma.user.create({
      data: {
        username,
        nickname: nickname || username,
        phone: phone || null,
        email: email || null,
        phoneVerified: Boolean(phone),
        emailVerified: Boolean(email),
        passwordHash: await hashPassword(password),
        wallet: { create: {} }
      }
    })
    const accessToken = app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: env.JWT_EXPIRES_IN })
    const { refreshToken } = await issueSession({ id: user.id, role: user.role }, req.headers['user-agent'], req.ip)
    reply.setCookie(env.REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions)
    // 埋点：用户注册
    publishTrackEvent({
      eventName: 'user.registered',
      category: 'user',
      userId: user.id,
      properties: { method: phone ? 'phone' : 'email', hasPassword: !!password },
      context: { platform: 'api', ip: req.ip, userAgent: req.headers['user-agent'] },
    }).catch(() => undefined)
    return { accessToken, user: publicUser(user) }
  })

  // 中文摘要：手机验证码/邮箱验证码/账号密码三种方式登录
  app.post('/auth/login', async (req, reply) => {
    const parsed = LoginSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0].message })

    const { method, phone, email, username, code, password } = parsed.data
    let user: Awaited<ReturnType<typeof app.prisma.user.findFirst>> = null

    if (method === 'phone') {
      if (!phone || !code) return reply.code(400).send({ message: '缺少参数' })
      const ok = await verifySmsCode(phone, code)
      if (!ok) return reply.code(400).send({ message: '验证码无效' })
      user = await app.prisma.user.findUnique({ where: { phone } })
      if (!user) {
        // auto register on phone+code flow
        user = await app.prisma.user.create({
          data: { username: 'kpbl_' + nanoid(8).toLowerCase(), nickname: phone.slice(-4), phone, phoneVerified: true, wallet: { create: {} } }
        })
      } else if (!user.phoneVerified) {
        await app.prisma.user.update({ where: { id: user.id }, data: { phoneVerified: true } })
        user = { ...user, phoneVerified: true }
      }
    } else if (method === 'email') {
      if (!email || !code) return reply.code(400).send({ message: '缺少参数' })
      const ok = await verifyEmailCode(email, code)
      if (!ok) return reply.code(400).send({ message: '验证码无效' })
      user = await app.prisma.user.findUnique({ where: { email } })
      if (!user) {
        user = await app.prisma.user.create({
          data: { username: 'kpbl_' + nanoid(8).toLowerCase(), nickname: email.split('@')[0], email, emailVerified: true, wallet: { create: {} } }
        })
      } else if (!user.emailVerified) {
        await app.prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } })
        user = { ...user, emailVerified: true }
      }
    } else if (method === 'password') {
      if (username) {
        user = await app.prisma.user.findUnique({ where: { username } })
      } else if (email) {
        // 兼容：如果 email 字段不含 @ 则当作 username 处理
        if (email.includes('@')) {
          user = await app.prisma.user.findUnique({ where: { email } })
        } else {
          user = await app.prisma.user.findUnique({ where: { username: email } })
        }
      } else if (phone) {
        user = await app.prisma.user.findUnique({ where: { phone } })
      }
      if (!user || !user.passwordHash || !password) return reply.code(401).send({ message: '账号或密码错误' })
      const ok = await verifyPassword(user.passwordHash, password)
      if (!ok) return reply.code(401).send({ message: '账号或密码错误' })
    }

    if (!user) return reply.code(401).send({ message: '登录失败' })
    if (user.deletedAt) return reply.code(403).send({ message: '账号已被限制使用，请联系平台管理员' })

    await app.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: req.ip } })

    const accessToken = app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: env.JWT_EXPIRES_IN })
    const { refreshToken } = await issueSession({ id: user.id, role: user.role }, req.headers['user-agent'], req.ip)
    reply.setCookie(env.REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions)
    // 埋点：用户登录
    publishTrackEvent({
      eventName: 'user.login',
      category: 'user',
      userId: user.id,
      properties: { method },
      context: { platform: 'api', ip: req.ip, userAgent: req.headers['user-agent'] },
    }).catch(() => undefined)
    return { accessToken, user: publicUser(user) }
  })

  // 中文摘要：使用 refresh token 轮换签发新的 access token
  app.post('/auth/refresh', async (req, reply) => {
    const refresh = req.cookies[env.REFRESH_COOKIE_NAME]
    if (!refresh) return reply.code(401).send({ message: 'No refresh token' })
    const r = await rotateSession(refresh)
    if (!r || r.user.deletedAt) return reply.code(401).send({ message: 'Invalid refresh' })
    const accessToken = app.jwt.sign({ sub: r.user.id, role: r.user.role }, { expiresIn: env.JWT_EXPIRES_IN })
    reply.setCookie(env.REFRESH_COOKIE_NAME, r.refreshToken, refreshCookieOptions)
    return { accessToken }
  })

  // 中文摘要：吊销当前 refresh token 并清理登录 Cookie
  app.post('/auth/logout', async (req, reply) => {
    const refresh = req.cookies[env.REFRESH_COOKIE_NAME]
    if (refresh) await app.prisma.session.updateMany({ where: { refreshToken: refresh }, data: { revokedAt: new Date() } })
    reply.clearCookie(env.REFRESH_COOKIE_NAME, { path: '/', ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}) })
    return { ok: true }
  })

  // ── 找回密码：向已注册手机号发送验证码 ─────────────
  app.post('/auth/forgot-password/send-code', async (req, reply) => {
    const parsed = ForgotSendCodeSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0].message })
    const { phone } = parsed.data
    // 不暴露手机号是否存在的差异，但若不存在则不实际下发（避免短信成本被滥用）
    const user = await app.prisma.user.findUnique({ where: { phone }, select: { id: true, deletedAt: true } })
    if (user && !user.deletedAt) {
      await sendSmsCode(phone)
    }
    // 始终返回 ok，防止用户枚举
    return { ok: true }
  })

  // ── 找回密码：校验验证码并重置 ─────────────
  app.post('/auth/forgot-password/reset', async (req, reply) => {
    const parsed = ForgotResetSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0].message })
    const { phone, code, newPassword } = parsed.data
    const user = await app.prisma.user.findUnique({ where: { phone } })
    if (!user || user.deletedAt) return reply.code(404).send({ message: '该手机号未注册或账号已被限制' })
    const ok = await verifySmsCode(phone, code)
    if (!ok) return reply.code(400).send({ message: '验证码无效或已过期' })
    const hash = await hashPassword(newPassword)
    await app.prisma.user.update({ where: { id: user.id }, data: { passwordHash: hash, phoneVerified: true } })
    // 吊销已有会话
    await app.prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
    return { ok: true }
  })

  // 中文摘要：返回当前登录用户的公开信息
  app.get('/auth/me', { preHandler: app.authenticate }, async (req) => {
    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub } })
    if (!user || user.deletedAt) throw app.httpErrors.unauthorized()
    return publicUser(user)
  })

  // OAuth: returns the authorize URL for the given provider.
  // 中文摘要：根据 provider 返回第三方 OAuth 授权页跳转地址
  app.get('/auth/oauth/:provider/url', async (req, reply) => {
    const p = (req.params as any).provider as string
    const base = env.OAUTH_CALLBACK_BASE
    const rand = nanoid(12)
    const map: Record<string, string | null> = {
      wechat: env.OAUTH_WECHAT_APPID ? `https://open.weixin.qq.com/connect/qrconnect?appid=${env.OAUTH_WECHAT_APPID}&redirect_uri=${encodeURIComponent(base + '/wechat/callback')}&response_type=code&scope=snsapi_login&state=${rand}` : null,
      qq:     env.OAUTH_QQ_APPID ? `https://graph.qq.com/oauth2.0/authorize?response_type=code&client_id=${env.OAUTH_QQ_APPID}&redirect_uri=${encodeURIComponent(base + '/qq/callback')}&state=${rand}` : null,
      google: env.OAUTH_GOOGLE_ID ? `https://accounts.google.com/o/oauth2/v2/auth?client_id=${env.OAUTH_GOOGLE_ID}&redirect_uri=${encodeURIComponent(base + '/google/callback')}&response_type=code&scope=openid%20email%20profile&state=${rand}&access_type=offline&prompt=consent` : null,
      github: env.OAUTH_GITHUB_ID ? `https://github.com/login/oauth/authorize?client_id=${env.OAUTH_GITHUB_ID}&redirect_uri=${encodeURIComponent(base + '/github/callback')}&scope=read:user%20user:email&state=${rand}` : null
    }
    const url = map[p]
    if (!url) return reply.code(404).send({ message: '该 OAuth 通道未启用' })
    return { url }
  })

  // ── Google OAuth callback ─────────────────────────────────
  // 中文摘要：Google OAuth 回调，完成账号绑定与登录跳转
  app.get('/auth/oauth/google/callback', async (req, reply) => {
    const { code, error } = req.query as Record<string, string>
    if (error || !code) {
      return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_denied`)
    }
    try {
      // Exchange code for tokens
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.OAUTH_GOOGLE_ID!,
          client_secret: env.OAUTH_GOOGLE_SECRET!,
          redirect_uri: env.OAUTH_CALLBACK_BASE + '/google/callback',
          grant_type: 'authorization_code'
        })
      })
      const tokenData = await tokenRes.json() as any
      if (!tokenData.access_token) {
        return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_token_failed`)
      }

      // Get user info
      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      })
      const profile = await userRes.json() as any
      const externalId = String(profile.id)
      const email = profile.email as string | undefined
      const name = (profile.name || profile.given_name || 'Google用户') as string
      const avatar = profile.picture as string | undefined

      // Find or create user via Identity
      let identity = await app.prisma.identity.findUnique({
        where: { provider_externalId: { provider: 'GOOGLE', externalId } },
        include: { user: true }
      })

      let user
      if (identity) {
        user = identity.user
      } else {
        // Check if email already exists
        if (email) {
          user = await app.prisma.user.findUnique({ where: { email } })
        }
        if (!user) {
          user = await app.prisma.user.create({
            data: {
              username: 'g_' + nanoid(8).toLowerCase(),
              nickname: name,
              email: email || null,
              avatar: avatar || null,
              wallet: { create: {} }
            }
          })
        }
        await app.prisma.identity.create({
          data: { userId: user.id, provider: 'GOOGLE', externalId, data: profile }
        })
      }

      if (user.deletedAt) {
        return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=account_restricted`)
      }
      await app.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: req.ip } })
      const accessToken = app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: env.JWT_EXPIRES_IN })
      const { refreshToken } = await issueSession({ id: user.id, role: user.role }, req.headers['user-agent'], req.ip)
      reply.setCookie(env.REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions)

      // Redirect to frontend with token
      return reply.redirect(`${env.APP_PUBLIC_URL}/oauth/callback?token=${accessToken}&provider=google`)
    } catch (err) {
      app.log.error(err, 'Google OAuth callback error')
      return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_failed`)
    }
  })

  // ── GitHub OAuth callback ─────────────────────────────────
  // 中文摘要：GitHub OAuth 回调，完成账号绑定与登录跳转
  app.get('/auth/oauth/github/callback', async (req, reply) => {
    const { code, error } = req.query as Record<string, string>
    if (error || !code) {
      return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_denied`)
    }
    try {
      // Exchange code for access token
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          client_id: env.OAUTH_GITHUB_ID,
          client_secret: env.OAUTH_GITHUB_SECRET,
          code
        })
      })
      const tokenData = await tokenRes.json() as any
      if (!tokenData.access_token) {
        return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_token_failed`)
      }

      // Get user profile
      const userRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'User-Agent': 'Kapibala-App'
        }
      })
      const profile = await userRes.json() as any
      const externalId = String(profile.id)
      const name = (profile.name || profile.login || 'GitHub用户') as string
      const avatar = profile.avatar_url as string | undefined

      // Get primary email (may be private)
      let email: string | undefined
      try {
        const emailRes = await fetch('https://api.github.com/user/emails', {
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            'User-Agent': 'Kapibala-App'
          }
        })
        const emails = await emailRes.json() as any[]
        const primary = emails.find((e: any) => e.primary && e.verified)
        if (primary) email = primary.email
      } catch { /* email is optional */ }

      // Find or create user via Identity
      let identity = await app.prisma.identity.findUnique({
        where: { provider_externalId: { provider: 'GITHUB', externalId } },
        include: { user: true }
      })

      let user
      if (identity) {
        user = identity.user
      } else {
        if (email) {
          user = await app.prisma.user.findUnique({ where: { email } })
        }
        if (!user) {
          user = await app.prisma.user.create({
            data: {
              username: 'gh_' + nanoid(8).toLowerCase(),
              nickname: name,
              email: email || null,
              avatar: avatar || null,
              wallet: { create: {} }
            }
          })
        }
        await app.prisma.identity.create({
          data: { userId: user.id, provider: 'GITHUB', externalId, data: profile }
        })
      }

      if (user.deletedAt) {
        return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=account_restricted`)
      }
      await app.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: req.ip } })
      const accessToken = app.jwt.sign({ sub: user.id, role: user.role }, { expiresIn: env.JWT_EXPIRES_IN })
      const { refreshToken } = await issueSession({ id: user.id, role: user.role }, req.headers['user-agent'], req.ip)
      reply.setCookie(env.REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions)

      // Redirect to frontend with token
      return reply.redirect(`${env.APP_PUBLIC_URL}/oauth/callback?token=${accessToken}&provider=github`)
    } catch (err) {
      app.log.error(err, 'GitHub OAuth callback error')
      return reply.redirect(`${env.APP_PUBLIC_URL}/login?error=oauth_failed`)
    }
  })

  // ── 绑定/换绑手机号 ─────────────────────────────────
  // Step 1: 发送验证码到新手机号
  app.post('/auth/bind-phone/send-code', { preHandler: app.authenticate }, async (req, reply) => {
    const body = z.object({ phone: z.string().min(11).max(11) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ message: '请输入有效的手机号' })
    const { phone } = body.data
    const userId = req.user!.sub

    // 检查该手机号是否已被其他账号绑定
    const existing = await app.prisma.user.findFirst({ where: { phone, id: { not: userId } } })
    if (existing) return reply.code(409).send({ message: '该手机号已被其他账号绑定' })

    await sendSmsCode(phone)
    return { ok: true }
  })

  // Step 2: 验证码确认绑定
  app.post('/auth/bind-phone/verify', { preHandler: app.authenticate }, async (req, reply) => {
    const body = z.object({ phone: z.string().min(11).max(11), code: z.string().length(6) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ message: '参数不完整' })
    const { phone, code } = body.data
    const userId = req.user!.sub

    // 检查该手机号是否已被其他账号绑定
    const existing = await app.prisma.user.findFirst({ where: { phone, id: { not: userId } } })
    if (existing) return reply.code(409).send({ message: '该手机号已被其他账号绑定' })

    const ok = await verifySmsCode(phone, code)
    if (!ok) return reply.code(400).send({ message: '验证码无效或已过期' })

    const user = await app.prisma.user.update({
      where: { id: userId },
      data: { phone, phoneVerified: true }
    })
    return { ok: true, user: publicUser(user) }
  })

  // ── 身份验证（向已绑定手机号发送验证码） ───────────────
  // 中文摘要：向已绑定手机号发送身份核验验证码
  app.post('/auth/identity-verify/send-code', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.user!.sub
    const user = await app.prisma.user.findUnique({ where: { id: userId } })
    if (!user || !user.phone) return reply.code(400).send({ message: '请先绑定手机号' })
    await sendSmsCode(user.phone)
    return { ok: true, phoneMasked: user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') }
  })

  // 中文摘要：校验身份核验验证码是否通过
  app.post('/auth/identity-verify/confirm', { preHandler: app.authenticate }, async (req, reply) => {
    const body = z.object({ code: z.string().length(6) }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ message: '请输入 6 位验证码' })
    const userId = req.user!.sub
    const user = await app.prisma.user.findUnique({ where: { id: userId } })
    if (!user || !user.phone) return reply.code(400).send({ message: '请先绑定手机号' })
    const ok = await verifySmsCode(user.phone, body.data.code)
    if (!ok) return reply.code(400).send({ message: '验证码无效或已过期' })
    return { ok: true, verified: true }
  })

  // ── 修改密码（需先通过身份验证） ─────────────────
  app.post('/auth/change-password', { preHandler: app.authenticate }, async (req, reply) => {
    const body = z.object({
      oldPassword: z.string().optional(),
      newPassword: z.string().min(8),
      verifyCode: z.string().length(6)
    }).safeParse(req.body)
    if (!body.success) return reply.code(400).send({ message: body.error.issues[0].message })
    const { oldPassword, newPassword, verifyCode } = body.data
    const userId = req.user!.sub

    const user = await app.prisma.user.findUnique({ where: { id: userId } })
    if (!user || !user.phone) return reply.code(400).send({ message: '请先绑定手机号' })

    // 验证手机验证码
    const codeOk = await verifySmsCode(user.phone, verifyCode)
    if (!codeOk) return reply.code(400).send({ message: '手机验证码无效或已过期' })

    // 如果已有密码，需要验证旧密码
    if (user.passwordHash) {
      if (!oldPassword) return reply.code(400).send({ message: '请输入当前密码' })
      const pwOk = await verifyPassword(user.passwordHash, oldPassword)
      if (!pwOk) return reply.code(400).send({ message: '当前密码不正确' })
    }

    const hash = await hashPassword(newPassword)
    await app.prisma.user.update({ where: { id: userId }, data: { passwordHash: hash } })
    return { ok: true }
  })
}
