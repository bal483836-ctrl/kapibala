/**
 * 短信与邮件验证码服务 — 商业级实现
 *
 * 短信支持：
 *   - aliyun: 阿里云短信服务 (SMS)
 *   - tencent: 腾讯云短信服务
 *
 * 邮件支持：
 *   - 通过 SMTP 发送验证码邮件（Nodemailer）
 *
 * 环境变量要求：
 *   SMS_PROVIDER=aliyun|tencent
 *   SMS_ACCESS_KEY=<AccessKeyId>
 *   SMS_SECRET_KEY=<AccessKeySecret>
 *   SMS_SIGN_NAME=<短信签名>
 *   SMS_TEMPLATE=<短信模板ID>
 *   SMS_REGION=<地域，腾讯云必填，如 ap-guangzhou>
 *   SMS_SDK_APP_ID=<腾讯云 SDK AppID>
 *
 *   SMTP_HOST=<SMTP 服务器地址>
 *   SMTP_PORT=<SMTP 端口，默认 465>
 *   SMTP_SECURE=<是否使用 TLS，默认 true>
 *   SMTP_USER=<SMTP 用户名>
 *   SMTP_PASS=<SMTP 密码>
 *   SMTP_FROM=<发件人地址，如 "Kapibala <noreply@kapibala.ai>">
 */
import crypto from 'node:crypto'
import { redis } from '../db/redis.js'
import { env } from '../config/index.js'

const TTL = 300 // 验证码有效期 5 分钟
const RATE_LIMIT_TTL = 60 // 同一号码/邮箱 60 秒内只能发送一次

function genCode(): string {
  // 使用 crypto 生成安全随机验证码
  const bytes = crypto.randomBytes(3)
  const num = (bytes[0] * 65536 + bytes[1] * 256 + bytes[2]) % 900000 + 100000
  return num.toString()
}

/**
 * 频率限制检查：同一目标 60 秒内只能发送一次
 */
async function checkRateLimit(target: string): Promise<void> {
  const key = `sms:rate:${target}`
  const exists = await redis.exists(key)
  if (exists) {
    throw Object.assign(
      new Error('发送过于频繁，请 60 秒后重试'),
      { statusCode: 429 }
    )
  }
  await redis.set(key, '1', 'EX', RATE_LIMIT_TTL)
}

// ─── 阿里云短信 ─────────────────────────────────────────────────────────────────

function hmacSha1(key: string, data: string): string {
  return crypto.createHmac('sha1', key).update(data).digest('base64')
}

function percentEncode(str: string): string {
  return encodeURIComponent(str)
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~')
}

async function sendViaAliyun(phone: string, code: string): Promise<void> {
  const accessKeyId = env.SMS_ACCESS_KEY
  const accessKeySecret = env.SMS_SECRET_KEY
  const signName = env.SMS_SIGN_NAME
  const templateCode = env.SMS_TEMPLATE

  if (!accessKeyId || !accessKeySecret || !signName || !templateCode) {
    throw new Error('阿里云短信配置不完整，请检查 SMS_ACCESS_KEY, SMS_SECRET_KEY, SMS_SIGN_NAME, SMS_TEMPLATE')
  }

  const params: Record<string, string> = {
    AccessKeyId: accessKeyId,
    Action: 'SendSms',
    Format: 'JSON',
    PhoneNumbers: phone,
    RegionId: 'cn-hangzhou',
    SignName: signName,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: crypto.randomUUID(),
    SignatureVersion: '1.0',
    TemplateCode: templateCode,
    TemplateParam: JSON.stringify({ code }),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2017-05-25',
  }

  // 构造签名字符串
  const sortedKeys = Object.keys(params).sort()
  const canonicalQuery = sortedKeys
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key])}`)
    .join('&')
  const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonicalQuery)}`
  const signature = hmacSha1(accessKeySecret + '&', stringToSign)
  params.Signature = signature

  const response = await fetch('https://dysmsapi.aliyuncs.com/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  })

  const result = await response.json() as { Code?: string; Message?: string }
  if (result.Code !== 'OK') {
    throw new Error(`阿里云短信发送失败: ${result.Code} - ${result.Message}`)
  }
}

// ─── 腾讯云短信 ─────────────────────────────────────────────────────────────────

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest()
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex')
}

async function sendViaTencent(phone: string, code: string): Promise<void> {
  const secretId = env.SMS_ACCESS_KEY
  const secretKey = env.SMS_SECRET_KEY
  const signName = env.SMS_SIGN_NAME
  const templateId = env.SMS_TEMPLATE
  const sdkAppId = process.env.SMS_SDK_APP_ID
  const region = process.env.SMS_REGION || 'ap-guangzhou'

  if (!secretId || !secretKey || !signName || !templateId || !sdkAppId) {
    throw new Error('腾讯云短信配置不完整，请检查 SMS_ACCESS_KEY, SMS_SECRET_KEY, SMS_SIGN_NAME, SMS_TEMPLATE, SMS_SDK_APP_ID')
  }

  // 确保手机号带 +86 前缀
  const phoneNumber = phone.startsWith('+') ? phone : `+86${phone}`

  const payload = JSON.stringify({
    SmsSdkAppId: sdkAppId,
    SignName: signName,
    TemplateId: templateId,
    TemplateParamSet: [code],
    PhoneNumberSet: [phoneNumber],
  })

  const service = 'sms'
  const host = 'sms.tencentcloudapi.com'
  const action = 'SendSms'
  const version = '2021-01-11'
  const timestamp = Math.floor(Date.now() / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)

  // TC3-HMAC-SHA256 签名
  const httpRequestMethod = 'POST'
  const canonicalUri = '/'
  const canonicalQueryString = ''
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`
  const signedHeaders = 'content-type;host;x-tc-action'
  const hashedPayload = sha256Hex(payload)
  const canonicalRequest = `${httpRequestMethod}\n${canonicalUri}\n${canonicalQueryString}\n${canonicalHeaders}\n${signedHeaders}\n${hashedPayload}`

  const credentialScope = `${date}/${service}/tc3_request`
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`

  const secretDate = hmacSha256(`TC3${secretKey}`, date)
  const secretService = hmacSha256(secretDate, service)
  const secretSigning = hmacSha256(secretService, 'tc3_request')
  const signature = hmacSha256(secretSigning, stringToSign).toString('hex')

  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const response = await fetch(`https://${host}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Host': host,
      'X-TC-Action': action,
      'X-TC-Version': version,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': region,
      'Authorization': authorization,
    },
    body: payload,
  })

  const result = await response.json() as { Response?: { Error?: { Code?: string; Message?: string }; SendStatusSet?: Array<{ Code?: string }> } }
  if (result.Response?.Error) {
    throw new Error(`腾讯云短信发送失败: ${result.Response.Error.Code} - ${result.Response.Error.Message}`)
  }
  const sendStatus = result.Response?.SendStatusSet?.[0]
  if (sendStatus?.Code !== 'Ok') {
    throw new Error(`腾讯云短信发送失败: ${sendStatus?.Code}`)
  }
}

// ─── SMTP 邮件 ───────────────────────────────────────────────────────────────────

async function sendEmailViaSMTP(email: string, code: string): Promise<void> {
  const host = process.env.SMTP_HOST
  const port = parseInt(process.env.SMTP_PORT || '465', 10)
  const secure = process.env.SMTP_SECURE !== 'false'
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const from = process.env.SMTP_FROM || `Kapibala <${user}>`

  if (!host || !user || !pass) {
    throw new Error('SMTP 邮件配置不完整，请检查 SMTP_HOST, SMTP_USER, SMTP_PASS 环境变量')
  }

  // 动态导入 nodemailer 以避免未安装时的启动错误
  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  })

  await transporter.sendMail({
    from,
    to: email,
    subject: 'Kapibala 验证码',
    text: `您的验证码是：${code}，有效期 5 分钟。如非本人操作请忽略。`,
    html: `
      <div style="max-width:480px;margin:0 auto;padding:32px;font-family:sans-serif;">
        <h2 style="color:#1a1a2e;margin-bottom:16px;">Kapibala 验证码</h2>
        <p style="color:#333;font-size:15px;">您的验证码是：</p>
        <div style="background:#f5f5f5;border-radius:8px;padding:16px 24px;text-align:center;margin:16px 0;">
          <span style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1a1a2e;">${code}</span>
        </div>
        <p style="color:#666;font-size:13px;">有效期 5 分钟，如非本人操作请忽略此邮件。</p>
        <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
        <p style="color:#999;font-size:12px;">Kapibala · AI 学习社区</p>
      </div>
    `,
  })
}

// ─── 公开 API ────────────────────────────────────────────────────────────────────

export async function sendSmsCode(phone: string): Promise<{ code: string; sent: boolean }> {
  await checkRateLimit(`phone:${phone}`)

  const code = genCode()
  await redis.set(`sms:${phone}`, code, 'EX', TTL)

  const provider = env.SMS_PROVIDER
  if (provider === 'aliyun') {
    await sendViaAliyun(phone, code)
  } else if (provider === 'tencent') {
    await sendViaTencent(phone, code)
  } else if (provider === 'mock') {
    // 开发环境：仅打印到日志，不真正下发。生产请将 SMS_PROVIDER 设置为 aliyun/tencent。
    // eslint-disable-next-line no-console
    console.log(`[sms:mock] -> ${phone}  code=${code}  (ttl=${TTL}s)`)
  } else {
    throw new Error(`未配置有效的短信服务提供商（当前: ${provider}）。请设置 SMS_PROVIDER 为 aliyun 或 tencent，并配置对应的密钥。`)
  }

  return { code, sent: true }
}

export async function verifySmsCode(phone: string, code: string): Promise<boolean> {
  const stored = await redis.get(`sms:${phone}`)
  if (!stored) return false
  if (stored !== code) return false
  await redis.del(`sms:${phone}`)
  return true
}

export async function sendEmailCode(email: string): Promise<{ code: string; sent: boolean }> {
  await checkRateLimit(`email:${email}`)

  const code = genCode()
  await redis.set(`email:${email}`, code, 'EX', TTL)

  await sendEmailViaSMTP(email, code)

  return { code, sent: true }
}

export async function verifyEmailCode(email: string, code: string): Promise<boolean> {
  const stored = await redis.get(`email:${email}`)
  if (!stored || stored !== code) return false
  await redis.del(`email:${email}`)
  return true
}
