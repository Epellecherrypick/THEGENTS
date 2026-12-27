import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { Session, User } from './models.js'

const derive = promisify(scrypt)
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const lifetime = 7 * 24 * 60 * 60 * 1000
const digest = (token) => createHash('sha256').update(token).digest('hex')
const cookieName = () => process.env.NODE_ENV === 'production' ? '__Host-thegents_session' : 'thegents_session'
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' })
export const normalizeEmail = (value) => typeof value === 'string' ? value.trim().toLowerCase() : ''
export const validEmail = (value) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
export const validPassword = (value) => typeof value === 'string' && value.length >= 12 && value.length <= 128
export const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email, role: user.role })

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt, 64, options)
  return `${salt}:${key.toString('hex')}`
}

export async function verifyPassword(password, hash) {
  if (typeof password !== 'string' || password.length > 128) return false
  const [salt, stored] = (hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':')
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(stored)) return false
  const key = await derive(password, salt, 64, options)
  return timingSafeEqual(key, Buffer.from(stored, 'hex')) && Boolean(hash)
}

export async function createSession(response, user) {
  const token = randomBytes(32).toString('hex')
  await Session.create({ tokenHash: digest(token), userId: user._id, expiresAt: new Date(Date.now() + lifetime) })
  response.cookie(cookieName(), token, { ...cookieOptions(), maxAge: lifetime })
}

export async function readSession(request, _response, next) {
  const cookie = (request.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName()}=`))
  const token = cookie?.slice(cookieName().length + 1)
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    request.sessionHash = digest(token)
    const session = await Session.findOne({ tokenHash: request.sessionHash, expiresAt: { $gt: new Date() } }).lean()
    if (session) {
      const user = await User.findById(session.userId).lean()
      if (user && (user.emailVerified || user.role === 'admin')) request.user = user
    }
  }
  next()
}

export async function endSession(request, response) {
  if (request.sessionHash) await Session.deleteOne({ tokenHash: request.sessionHash })
  response.clearCookie(cookieName(), cookieOptions())
}

export function requireUser(request, response, next) {
  if (!request.user) return response.status(401).json({ error: 'Please sign in.' })
  next()
}

export function requireAdmin(request, response, next) {
  if (!request.user) return response.status(401).json({ error: 'Please sign in.' })
  if (request.user.role !== 'admin') return response.status(403).json({ error: 'Admin access required.' })
  next()
}

export async function bootstrapAdmin() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL)
  const password = process.env.ADMIN_PASSWORD
  if (!email && !password) {
    if (process.env.NODE_ENV === 'production') throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap the admin account.')
    return
  }
  if (email && !password && process.env.NODE_ENV !== 'production') {
    console.warn('Set ADMIN_PASSWORD to bootstrap the admin account.')
    return
  }
  if (!validEmail(email) || !validPassword(password)) throw new Error('Invalid admin bootstrap configuration.')
  const existing = await User.findOne({ email })
  if (existing) {
    if (existing.role !== 'admin') throw new Error('Admin email belongs to a customer account. Resolve this conflict before startup.')
    return
  }
  await User.create({ name: 'Store Admin', email, passwordHash: await hashPassword(password), role: 'admin', emailVerified: true })
}
