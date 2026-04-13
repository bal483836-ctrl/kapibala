import { redis } from '../db/redis.js'
import { env } from '../config/index.js'

const TTL = 300

function genCode() {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

export async function sendSmsCode(phone: string): Promise<{ code: string; sent: boolean }> {
  const code = genCode()
  await redis.set(`sms:${phone}`, code, 'EX', TTL)
  if (env.SMS_PROVIDER === 'mock') {
    console.log(`[sms:mock] ${phone} -> ${code}`)
    return { code, sent: true }
  }
  // TODO: Integrate with Aliyun/Tencent SMS providers using env.SMS_*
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
  const code = genCode()
  await redis.set(`email:${email}`, code, 'EX', TTL)
  console.log(`[email:mock] ${email} -> ${code}`)
  return { code, sent: true }
}

export async function verifyEmailCode(email: string, code: string): Promise<boolean> {
  const stored = await redis.get(`email:${email}`)
  if (!stored || stored !== code) return false
  await redis.del(`email:${email}`)
  return true
}
