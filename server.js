import 'dotenv/config'
import express from 'express'
import mongoose from 'mongoose'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import router from './api/routes.js'
import { webhookRouter } from './api/payments.js'
import { bootstrapAdmin } from './api/auth.js'
import { describeStartupError } from './api/startup-errors.js'
import { EmailCode, Order, Session, Subscriber, User } from './api/models.js'
import { defaultProducts } from './src/catalog.js'

if (!process.env.SITE_URL && process.env.RENDER_EXTERNAL_URL) {
  process.env.SITE_URL = process.env.RENDER_EXTERNAL_URL
}

const app = express()
const production = process.env.NODE_ENV === 'production'
const demo = process.env.DEMO_MODE === 'true'
const port = Number(process.env.PORT ?? 5000)
const root = path.dirname(fileURLToPath(import.meta.url))

app.disable('x-powered-by')
if (process.env.TRUST_PROXY_HOPS) {
  const hops = Number(process.env.TRUST_PROXY_HOPS)
  if (!Number.isInteger(hops) || hops < 1 || hops > 5) throw new Error('Invalid TRUST_PROXY_HOPS.')
  app.set('trust proxy', hops)
}
app.use((_request, response, next) => {
  response.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  })
  if (production) response.set('Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self' https://www.google.com/recaptcha/; frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
  next()
})
app.use('/webhooks', webhookRouter)
app.use(express.json({ limit: '256kb' }))
app.get('/api/health', (_request, response) => {
  const mongo = mongoose.connection.readyState === 1
  const ready = mongo || demo
  response.status(ready ? 200 : 503).json({ ok: ready, mongo, demo })
})
app.use('/api', (request, response, next) => {
  if (mongoose.connection.readyState === 1) return next()
  if (demo && request.method === 'GET' && request.path === '/products') {
    return response.json(defaultProducts.map((product) => ({ ...product, stock: 0 })))
  }
  response.status(503).json({ error: 'Store services are unavailable.' })
})
app.use('/api', router)
app.use('/api', (_request, response) => response.status(404).json({ error: 'Endpoint not found.' }))

if (production) {
  app.use(express.static(path.join(root, 'dist'), { index: false }))
  app.get(['/', '/admin', '/admin/'], (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')))
}
app.use((error, _request, response, _next) => {
  const status = [400, 404, 409, 413, 503].includes(error.status) ? error.status : 500
  if (status === 500) console.error('Request failed:', error.name)
  response.status(status).json({ error: status === 500 ? 'An unexpected error occurred.' :
    error.publicMessage || (status === 413 ? 'Request too large.' : 'Invalid request body.') })
})

let startupStage = 'Configuration'
async function start() {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT.')
  if (production && !demo) {
    let site
    try { site = new URL(process.env.SITE_URL) } catch { throw new Error('Set SITE_URL to the public HTTPS origin.') }
    if (site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash) throw new Error('SITE_URL must be an HTTPS origin.')
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required in production.')
  }
  if (process.env.MONGODB_URI && !demo) {
    startupStage = 'MongoDB connection'
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      ...(process.env.MONGODB_DB_NAME ? { dbName: process.env.MONGODB_DB_NAME } : {}),
    })
    const databaseName = String(mongoose.connection.name || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
    console.log(`MongoDB connected to database: ${databaseName}`)
    for (const [name, model] of [['users', User], ['sessions', Session], ['email codes', EmailCode], ['orders', Order], ['subscribers', Subscriber]]) {
      startupStage = `MongoDB index initialization (${name})`
      await model.init()
    }
    startupStage = 'Admin bootstrap'
    await bootstrapAdmin()
    console.log('MongoDB connected')
  } else if (!demo) {
    throw new Error('Set MONGODB_URI or explicitly enable DEMO_MODE=true.')
  } else {
    console.warn('Demo mode: database features are disabled.')
  }
  startupStage = 'HTTP server startup'
  const server = app.listen(port, () => console.log(`THEGENTS listening on port ${server.address().port}`))
  const stop = () => {
    server.close(async () => {
      await mongoose.disconnect()
      process.exit(0)
    })
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

start().catch((error) => {
  console.error('Startup failed:', describeStartupError(error, startupStage))
  process.exitCode = 1
  mongoose.disconnect().catch(() => {})
})
