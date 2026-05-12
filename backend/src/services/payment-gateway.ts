/**
 * 支付网关服务 — 商业级实现
 *
 * 支持三种支付渠道：
 *   - alipay: 支付宝（当面付/手机网站支付）
 *   - wechat: 微信支付（Native 支付）
 *   - stripe: Stripe（Checkout Session）
 *
 * 环境变量要求：
 *   ALIPAY_APP_ID=<支付宝应用 AppID>
 *   ALIPAY_PRIVATE_KEY=<应用私钥，PKCS1 格式>
 *   ALIPAY_PUBLIC_KEY=<支付宝公钥，用于验签>
 *   ALIPAY_NOTIFY_URL=<异步通知地址>
 *   ALIPAY_GATEWAY=<网关地址，默认 https://openapi.alipay.com/gateway.do>
 *
 *   WECHAT_PAY_APPID=<微信公众号/小程序 AppID>
 *   WECHAT_PAY_MCHID=<商户号>
 *   WECHAT_PAY_PRIVATE_KEY=<商户 API 私钥，PEM 格式>
 *   WECHAT_PAY_SERIAL_NO=<商户证书序列号>
 *   WECHAT_PAY_API_V3_KEY=<APIv3 密钥>
 *   WECHAT_PAY_NOTIFY_URL=<异步通知地址>
 *
 *   STRIPE_SECRET_KEY=<Stripe Secret Key>
 *   STRIPE_WEBHOOK_SECRET=<Stripe Webhook Signing Secret>
 *   STRIPE_SUCCESS_URL=<支付成功跳转 URL>
 *   STRIPE_CANCEL_URL=<支付取消跳转 URL>
 */
import crypto from 'node:crypto'
import { env } from '../config/index.js'

export type PaymentChannel = 'alipay' | 'wechat' | 'stripe'

export interface CreatePaymentResult {
  /** 支付链接或二维码内容 */
  payUrl: string
  /** 平台内部订单号 */
  orderId: string
  /** 支付渠道订单号 */
  tradeNo?: string
  /** 过期时间 */
  expireAt: string
}

export interface PaymentNotification {
  /** 平台内部订单号 */
  orderId: string
  /** 支付渠道交易号 */
  tradeNo: string
  /** 支付状态 */
  status: 'success' | 'failed'
  /** 实际支付金额（元） */
  amount: number
  /** 支付渠道 */
  channel: PaymentChannel
  /** 原始通知数据（用于审计） */
  rawData: Record<string, unknown>
}

// ─── 支付宝 ─────────────────────────────────────────────────────────────────────

function getAlipayConfig() {
  const appId = process.env.ALIPAY_APP_ID || env.ALIPAY_APP_ID
  const privateKey = process.env.ALIPAY_PRIVATE_KEY || env.ALIPAY_PRIVATE_KEY
  const alipayPublicKey = process.env.ALIPAY_PUBLIC_KEY
  const notifyUrl = process.env.ALIPAY_NOTIFY_URL
  const gateway = process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do'

  if (!appId || !privateKey || !alipayPublicKey || !notifyUrl) {
    throw Object.assign(
      new Error('支付宝支付配置不完整。请设置 ALIPAY_APP_ID, ALIPAY_PRIVATE_KEY, ALIPAY_PUBLIC_KEY, ALIPAY_NOTIFY_URL。'),
      { statusCode: 503 }
    )
  }
  return { appId, privateKey, alipayPublicKey, notifyUrl, gateway }
}

function alipaySign(params: Record<string, string>, privateKey: string): string {
  const sortedKeys = Object.keys(params).sort()
  const signStr = sortedKeys
    .filter((key) => params[key] !== '' && params[key] !== undefined && key !== 'sign')
    .map((key) => `${key}=${params[key]}`)
    .join('&')

  const sign = crypto.createSign('RSA-SHA256')
  sign.update(signStr, 'utf8')
  return sign.sign(formatPrivateKey(privateKey), 'base64')
}

function formatPrivateKey(key: string): string {
  if (key.includes('-----BEGIN')) return key
  const lines: string[] = []
  lines.push('-----BEGIN RSA PRIVATE KEY-----')
  for (let i = 0; i < key.length; i += 64) {
    lines.push(key.slice(i, i + 64))
  }
  lines.push('-----END RSA PRIVATE KEY-----')
  return lines.join('\n')
}

function formatPublicKey(key: string): string {
  if (key.includes('-----BEGIN')) return key
  const lines: string[] = []
  lines.push('-----BEGIN PUBLIC KEY-----')
  for (let i = 0; i < key.length; i += 64) {
    lines.push(key.slice(i, i + 64))
  }
  lines.push('-----END PUBLIC KEY-----')
  return lines.join('\n')
}

export function verifyAlipayNotification(params: Record<string, string>): boolean {
  const config = getAlipayConfig()
  const sign = params.sign
  const signType = params.sign_type || 'RSA2'
  if (!sign) return false

  const sortedKeys = Object.keys(params).sort()
  const signStr = sortedKeys
    .filter((key) => key !== 'sign' && key !== 'sign_type' && params[key] !== '' && params[key] !== undefined)
    .map((key) => `${key}=${params[key]}`)
    .join('&')

  const verifier = crypto.createVerify(signType === 'RSA2' ? 'RSA-SHA256' : 'RSA-SHA1')
  verifier.update(signStr, 'utf8')
  return verifier.verify(formatPublicKey(config.alipayPublicKey), sign, 'base64')
}

export async function createAlipayPayment(
  orderId: string,
  amount: number,
  subject: string
): Promise<CreatePaymentResult> {
  const config = getAlipayConfig()
  const now = new Date()
  const timestamp = now.toISOString().replace('T', ' ').slice(0, 19)
  const expireAt = new Date(now.getTime() + 15 * 60 * 1000)

  const bizContent = JSON.stringify({
    out_trade_no: orderId,
    total_amount: amount.toFixed(2),
    subject,
    product_code: 'QUICK_WAP_WAY',
    time_expire: expireAt.toISOString().replace('T', ' ').slice(0, 19),
  })

  const params: Record<string, string> = {
    app_id: config.appId,
    method: 'alipay.trade.wap.pay',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp,
    version: '1.0',
    notify_url: config.notifyUrl,
    biz_content: bizContent,
  }

  params.sign = alipaySign(params, config.privateKey)

  const queryString = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')

  return {
    payUrl: `${config.gateway}?${queryString}`,
    orderId,
    expireAt: expireAt.toISOString(),
  }
}

export function parseAlipayNotification(body: Record<string, string>): PaymentNotification | null {
  if (!verifyAlipayNotification(body)) return null

  const tradeStatus = body.trade_status
  const status: 'success' | 'failed' =
    tradeStatus === 'TRADE_SUCCESS' || tradeStatus === 'TRADE_FINISHED' ? 'success' : 'failed'

  return {
    orderId: body.out_trade_no,
    tradeNo: body.trade_no,
    status,
    amount: parseFloat(body.total_amount || '0'),
    channel: 'alipay',
    rawData: body,
  }
}

// ─── 微信支付 ────────────────────────────────────────────────────────────────────

function getWechatPayConfig() {
  const appId = process.env.WECHAT_PAY_APPID
  const mchId = process.env.WECHAT_PAY_MCHID || env.WECHAT_PAY_MCHID
  const privateKey = process.env.WECHAT_PAY_PRIVATE_KEY || env.WECHAT_PAY_PRIVATE_KEY
  const serialNo = process.env.WECHAT_PAY_SERIAL_NO
  const apiV3Key = process.env.WECHAT_PAY_API_V3_KEY
  const notifyUrl = process.env.WECHAT_PAY_NOTIFY_URL

  if (!appId || !mchId || !privateKey || !serialNo || !apiV3Key || !notifyUrl) {
    throw Object.assign(
      new Error('微信支付配置不完整。请设置 WECHAT_PAY_APPID, WECHAT_PAY_MCHID, WECHAT_PAY_PRIVATE_KEY, WECHAT_PAY_SERIAL_NO, WECHAT_PAY_API_V3_KEY, WECHAT_PAY_NOTIFY_URL。'),
      { statusCode: 503 }
    )
  }
  return { appId, mchId, privateKey, serialNo, apiV3Key, notifyUrl }
}

function wechatPaySign(method: string, url: string, timestamp: string, nonceStr: string, body: string, privateKey: string): string {
  const message = `${method}\n${url}\n${timestamp}\n${nonceStr}\n${body}\n`
  const sign = crypto.createSign('RSA-SHA256')
  sign.update(message)
  return sign.sign(privateKey, 'base64')
}

function generateNonce(): string {
  return crypto.randomBytes(16).toString('hex')
}

export async function createWechatPayment(
  orderId: string,
  amount: number,
  description: string
): Promise<CreatePaymentResult> {
  const config = getWechatPayConfig()
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const nonceStr = generateNonce()
  const expireAt = new Date(Date.now() + 15 * 60 * 1000)

  const requestBody = JSON.stringify({
    appid: config.appId,
    mchid: config.mchId,
    description,
    out_trade_no: orderId,
    time_expire: expireAt.toISOString(),
    notify_url: config.notifyUrl,
    amount: {
      total: Math.round(amount * 100), // 微信支付金额单位为分
      currency: 'CNY',
    },
  })

  const urlPath = '/v3/pay/transactions/native'
  const signature = wechatPaySign('POST', urlPath, timestamp, nonceStr, requestBody, config.privateKey)
  const authorization = `WECHATPAY2-SHA256-RSA2048 mchid="${config.mchId}",nonce_str="${nonceStr}",timestamp="${timestamp}",serial_no="${config.serialNo}",signature="${signature}"`

  const response = await fetch('https://api.mch.weixin.qq.com/v3/pay/transactions/native', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': authorization,
    },
    body: requestBody,
  })

  const result = await response.json() as { code_url?: string; prepay_id?: string; code?: string; message?: string }
  if (!response.ok || !result.code_url) {
    throw new Error(`微信支付下单失败: ${result.code || response.status} - ${result.message || '未知错误'}`)
  }

  return {
    payUrl: result.code_url,
    orderId,
    expireAt: expireAt.toISOString(),
  }
}

export function verifyWechatPayNotification(
  timestamp: string,
  nonce: string,
  body: string,
  signature: string,
  wechatPayCert: string
): boolean {
  const message = `${timestamp}\n${nonce}\n${body}\n`
  const verifier = crypto.createVerify('RSA-SHA256')
  verifier.update(message)
  return verifier.verify(wechatPayCert, signature, 'base64')
}

export function decryptWechatPayResource(
  ciphertext: string,
  nonce: string,
  associatedData: string
): Record<string, unknown> {
  const config = getWechatPayConfig()
  const key = Buffer.from(config.apiV3Key, 'utf8')
  const iv = Buffer.from(nonce, 'utf8')
  const encrypted = Buffer.from(ciphertext, 'base64')

  // AES-256-GCM 解密
  const authTag = encrypted.slice(-16)
  const data = encrypted.slice(0, -16)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  if (associatedData) {
    decipher.setAAD(Buffer.from(associatedData, 'utf8'))
  }
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()])
  return JSON.parse(decrypted.toString('utf8'))
}

export function parseWechatPayNotification(
  headers: Record<string, string>,
  rawBody: string,
  wechatPayCert: string
): PaymentNotification | null {
  const timestamp = headers['wechatpay-timestamp'] || ''
  const nonce = headers['wechatpay-nonce'] || ''
  const signature = headers['wechatpay-signature'] || ''

  if (!verifyWechatPayNotification(timestamp, nonce, rawBody, signature, wechatPayCert)) {
    return null
  }

  const notification = JSON.parse(rawBody) as {
    event_type: string
    resource: { algorithm: string; ciphertext: string; nonce: string; associated_data: string }
  }

  if (notification.event_type !== 'TRANSACTION.SUCCESS') {
    return null
  }

  const resource = decryptWechatPayResource(
    notification.resource.ciphertext,
    notification.resource.nonce,
    notification.resource.associated_data
  ) as { out_trade_no: string; transaction_id: string; trade_state: string; amount: { total: number } }

  return {
    orderId: resource.out_trade_no,
    tradeNo: resource.transaction_id,
    status: resource.trade_state === 'SUCCESS' ? 'success' : 'failed',
    amount: resource.amount.total / 100, // 分转元
    channel: 'wechat',
    rawData: resource as unknown as Record<string, unknown>,
  }
}

// ─── Stripe ──────────────────────────────────────────────────────────────────────

function getStripeConfig() {
  const secretKey = env.STRIPE_SECRET_KEY
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET
  const successUrl = process.env.STRIPE_SUCCESS_URL || `${env.APP_PUBLIC_URL}/profile?tab=wallet&payment=success`
  const cancelUrl = process.env.STRIPE_CANCEL_URL || `${env.APP_PUBLIC_URL}/profile?tab=wallet&payment=cancel`

  if (!secretKey || !webhookSecret) {
    throw Object.assign(
      new Error('Stripe 支付配置不完整。请设置 STRIPE_SECRET_KEY 和 STRIPE_WEBHOOK_SECRET。'),
      { statusCode: 503 }
    )
  }
  return { secretKey, webhookSecret, successUrl, cancelUrl }
}

async function stripeRequest(path: string, method: string, body?: Record<string, string>): Promise<any> {
  const config = getStripeConfig()
  const url = `https://api.stripe.com/v1${path}`
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${config.secretKey}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? new URLSearchParams(body).toString() : undefined,
  })

  const data = await response.json()
  if (!response.ok) {
    throw new Error(`Stripe API error: ${(data as any)?.error?.message || response.status}`)
  }
  return data
}

export async function createStripePayment(
  orderId: string,
  amount: number,
  description: string
): Promise<CreatePaymentResult> {
  const config = getStripeConfig()
  // Stripe 金额单位为分（对于 CNY）
  const amountInCents = Math.round(amount * 100)

  const session = await stripeRequest('/checkout/sessions', 'POST', {
    'mode': 'payment',
    'payment_method_types[0]': 'card',
    'line_items[0][price_data][currency]': 'cny',
    'line_items[0][price_data][product_data][name]': description,
    'line_items[0][price_data][unit_amount]': amountInCents.toString(),
    'line_items[0][quantity]': '1',
    'success_url': `${config.successUrl}&session_id={CHECKOUT_SESSION_ID}`,
    'cancel_url': config.cancelUrl,
    'client_reference_id': orderId,
    'metadata[order_id]': orderId,
    'expires_at': Math.floor(Date.now() / 1000 + 30 * 60).toString(),
  })

  return {
    payUrl: session.url,
    orderId,
    tradeNo: session.id,
    expireAt: new Date(session.expires_at * 1000).toISOString(),
  }
}

export function verifyStripeWebhook(rawBody: string, signature: string): boolean {
  const config = getStripeConfig()
  const elements = signature.split(',')
  const timestampElement = elements.find((e) => e.startsWith('t='))
  const signatureElement = elements.find((e) => e.startsWith('v1='))
  if (!timestampElement || !signatureElement) return false

  const timestamp = timestampElement.slice(2)
  const expectedSig = signatureElement.slice(3)

  const payload = `${timestamp}.${rawBody}`
  const computedSig = crypto
    .createHmac('sha256', config.webhookSecret)
    .update(payload)
    .digest('hex')

  // 时间戳验证（5 分钟内）
  const age = Math.abs(Date.now() / 1000 - parseInt(timestamp, 10))
  if (age > 300) return false

  return crypto.timingSafeEqual(
    Buffer.from(computedSig, 'hex'),
    Buffer.from(expectedSig, 'hex')
  )
}

export function parseStripeWebhook(rawBody: string, signature: string): PaymentNotification | null {
  if (!verifyStripeWebhook(rawBody, signature)) return null

  const event = JSON.parse(rawBody) as {
    type: string
    data: { object: { client_reference_id?: string; metadata?: { order_id?: string }; id: string; amount_total: number; payment_status: string } }
  }

  if (event.type !== 'checkout.session.completed') return null

  const session = event.data.object
  const orderId = session.client_reference_id || session.metadata?.order_id
  if (!orderId) return null

  return {
    orderId,
    tradeNo: session.id,
    status: session.payment_status === 'paid' ? 'success' : 'failed',
    amount: session.amount_total / 100,
    channel: 'stripe',
    rawData: session as unknown as Record<string, unknown>,
  }
}

// ─── 统一入口 ────────────────────────────────────────────────────────────────────

export async function createPayment(
  channel: PaymentChannel,
  orderId: string,
  amount: number,
  description: string
): Promise<CreatePaymentResult> {
  switch (channel) {
    case 'alipay':
      return createAlipayPayment(orderId, amount, description)
    case 'wechat':
      return createWechatPayment(orderId, amount, description)
    case 'stripe':
      return createStripePayment(orderId, amount, description)
    default:
      throw new Error(`不支持的支付渠道: ${channel}`)
  }
}
