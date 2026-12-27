import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import nodemailer from 'nodemailer'
import { EmailCode } from './models.js'

const codeLifetime = 10 * 60 * 1000
const cooldown = 60 * 1000
const secret = () => process.env.AUTH_CODE_SECRET || ''
const mailReady = () => Boolean(process.env.ZOHO_SMTP_USER && process.env.ZOHO_SMTP_PASSWORD &&
  process.env.ZOHO_SMTP_HOST && secret().length >= 32)

export function captchaConfig() {
  const siteKey = process.env.RECAPTCHA_SITE_KEY || ''
  const configured = Boolean(siteKey && process.env.RECAPTCHA_SECRET_KEY)
  return { siteKey: configured ? siteKey : '', ready: configured || process.env.NODE_ENV !== 'production' }
}

export async function verifyCaptcha(request) {
  const config = captchaConfig()
  if (!config.ready) return false
  if (!config.siteKey) return true
  const token = request.body?.captcha
  if (typeof token !== 'string' || !token || token.length > 4096) return false
  try {
    const result = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET_KEY, response: token }),
      signal: AbortSignal.timeout(8000),
    })
    if (!result.ok) return false
    const data = await result.json()
    const site = process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL
    const hostname = site ? new URL(site).hostname : 'localhost'
    return data.success === true && data.hostname === hostname
  } catch { return false }
}

const hashCode = (email, purpose, code) => createHmac('sha256', secret())
  .update(JSON.stringify([email, purpose, code])).digest('hex')

export async function issueEmailCode(email, purpose) {
  if (!mailReady()) throw new Error('Email service is not configured.')
  const code = String(randomInt(0, 1000000)).padStart(6, '0')
  const now = new Date()
  const codeHash = hashCode(email, purpose, code)
  try {
    await EmailCode.findOneAndUpdate(
      { email, purpose, sentAt: { $lte: new Date(now.getTime() - cooldown) } },
      { $set: { codeHash, attempts: 0, sentAt: now, expiresAt: new Date(now.getTime() + codeLifetime) } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
  } catch (error) {
    if (error.code === 11000) return false
    throw error
  }
  const port = Number(process.env.ZOHO_SMTP_PORT || 465)
  const transport = nodemailer.createTransport({
    host: process.env.ZOHO_SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: process.env.ZOHO_SMTP_USER, pass: process.env.ZOHO_SMTP_PASSWORD },
    connectionTimeout: 10000, socketTimeout: 15000,
  })
  try {
    await transport.sendMail({
      from: { name: 'THEGENTS', address: process.env.ZOHO_FROM || process.env.ZOHO_SMTP_USER },
      to: email, subject: purpose === 'verify' ? 'Verify your THEGENTS email' : 'Reset your THEGENTS password',
      text: `Your THEGENTS ${purpose === 'verify' ? 'verification' : 'password reset'} code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`,
    })
  } catch (error) {
    await EmailCode.deleteOne({ email, purpose, codeHash })
    throw error
  } finally { transport.close() }
  return true
}

export async function consumeEmailCode(email, purpose, code) {
  if (secret().length < 32 || typeof code !== 'string' || !/^\d{6}$/.test(code)) return false
  const entry = await EmailCode.findOneAndUpdate(
    { email, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } },
    { $inc: { attempts: 1 } }, { new: true },
  ).lean()
  if (!entry) return false
  const expected = Buffer.from(hashCode(email, purpose, code), 'hex')
  const stored = Buffer.from(entry.codeHash, 'hex')
  if (stored.length !== expected.length || !timingSafeEqual(stored, expected)) return false
  const consumed = await EmailCode.deleteOne({ _id: entry._id, codeHash: entry.codeHash })
  return consumed.deletedCount === 1
}
