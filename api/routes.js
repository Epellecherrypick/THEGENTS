import express from 'express'
import { ImageAsset, Order, Product, Session, Subscriber, User } from './models.js'
import { confirmPayment, initializePayment } from './payments.js'
import { captchaConfig, consumeEmailCode, issueEmailCode, verifyCaptcha } from './email-auth.js'
import { imageType, maxImageBytes } from './image-validation.js'
import {
  createSession, endSession, hashPassword, normalizeEmail, publicUser, readSession,
  requireAdmin, requireUser, validEmail, validPassword, verifyPassword,
} from './auth.js'

const router = express.Router()
const categories = ['Shoes', 'Clothing', 'Bags']
const statuses = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']
const isId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)
const cleanText = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : ''
const fail = (response, status, error) => response.status(status).json({ error })
const productView = (product) => ({
  id: String(product._id), name: product.name, category: product.category, price: product.price,
  brand: product.brand, description: product.description, sku: product.sku,
  stock: product.stock, image: product.image, badge: product.badge, sizes: product.sizes || [],
  variants: (product.variants || []).map((variant) => ({
    id: String(variant._id), color: variant.color, hex: variant.hex, stock: variant.stock, image: variant.image, sizes: variant.sizes || [],
  })),
})
const orderView = (order) => ({
  id: String(order._id), customerId: String(order.userId), customerName: order.customerName,
  customerEmail: order.customerEmail, items: order.items, total: order.total,
  status: order.status, payment: order.payment, createdAt: order.createdAt,
  shipping: order.shipping,
  paymentState: order.payment === 'Demo' ? 'Legacy demo' : order.paymentState,
})

function limiter(limit, duration) {
  const buckets = new Map()
  return (request, response, next) => {
    const now = Date.now()
    for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key)
    const key = request.ip
    let bucket = buckets.get(key)
    if (!bucket) {
      if (buckets.size >= 10000) return fail(response, 429, 'Please try again later.')
      bucket = { count: 0, until: now + duration }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    if (bucket.count > limit) {
      response.set('Retry-After', String(Math.ceil((bucket.until - now) / 1000)))
      return fail(response, 429, 'Too many attempts. Please try again later.')
    }
    next()
  }
}

const authLimit = limiter(30, 15 * 60 * 1000)
const writeLimit = limiter(150, 15 * 60 * 1000)

router.use((request, response, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next()
  const origin = request.get('origin')
  let allowed = false
  try {
    const source = new URL(origin)
    allowed = process.env.SITE_URL && process.env.NODE_ENV === 'production'
      ? source.origin === new URL(process.env.SITE_URL).origin
      : ['http:', 'https:'].includes(source.protocol) && source.host === request.get('host')
  } catch { /* An absent or invalid origin is rejected. */ }
  if (!allowed) return fail(response, 403, 'Request origin is not allowed.')
  next()
})
router.get('/images/:id', async (request, response) => {
  if (!isId(request.params.id)) return fail(response, 404, 'Image not found.')
  const image = await ImageAsset.findById(request.params.id).select('+bytes')
  if (!image) return fail(response, 404, 'Image not found.')
  response.set('Cache-Control', 'public, max-age=31536000, immutable')
  response.type(image.contentType).send(image.bytes)
})

router.use(readSession)

router.get('/auth/config', (_request, response) => response.json(captchaConfig()))
const requireCaptcha = async (request, response, next) => {
  if (!captchaConfig().ready) return fail(response, 503, 'Authentication verification is temporarily unavailable.')
  if (!await verifyCaptcha(request)) return fail(response, 400, 'Complete the CAPTCHA and try again.')
  next()
}

async function sendCode(email, purpose) {
  try { await issueEmailCode(email, purpose) } catch {
    const error = new Error('Email service is temporarily unavailable.')
    error.status = 503
    error.publicMessage = error.message
    throw error
  }
}

router.post('/admin/images', requireAdmin, writeLimit,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: maxImageBytes }),
  async (request, response) => {
    const contentType = imageType(request.body)
    if (!contentType || contentType !== request.get('content-type')?.split(';')[0].trim().toLowerCase()) {
      return fail(response, 400, 'Choose a JPEG, PNG or WebP image up to 5 MB.')
    }
    const image = await ImageAsset.create({ contentType, bytes: request.body })
    response.status(201).json({ url: `/api/images/${image._id}` })
  })

router.post('/auth/register', authLimit, requireCaptcha, async (request, response) => {
  const name = cleanText(request.body?.name, 120)
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!name || !validEmail(email) || !validPassword(password)) return fail(response, 400, 'Provide a name, valid email and a password of 12–128 characters.')
  const existing = await User.findOne({ email }).lean()
  if (email === normalizeEmail(process.env.ADMIN_EMAIL) || existing) {
    if (existing && !existing.emailVerified && existing.role !== 'admin') await sendCode(email, 'verify')
    return response.status(202).json({ verificationRequired: true })
  }
  try {
    await User.create({ name, email, passwordHash: await hashPassword(password), role: 'customer', emailVerified: false })
    await sendCode(email, 'verify')
    response.status(202).json({ verificationRequired: true })
  } catch (error) {
    if (error.code === 11000) return response.status(202).json({ verificationRequired: true })
    throw error
  }
})

router.post('/auth/login', authLimit, requireCaptcha, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!validEmail(email) || typeof password !== 'string' || password.length > 128) return fail(response, 401, 'Invalid email or password.')
  const user = await User.findOne({ email }).select('+passwordHash')
  if (!await verifyPassword(password, user?.passwordHash) || !user) return fail(response, 401, 'Invalid email or password.')
  if (!user.emailVerified && user.role !== 'admin') {
    return response.status(403).json({ error: 'Verify your email before signing in.', code: 'EMAIL_VERIFICATION_REQUIRED' })
  }
  await endSession(request, response)
  await createSession(response, user)
  response.json({ user: publicUser(user) })
})

router.post('/auth/code', authLimit, requireCaptcha, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const purpose = request.body?.purpose
  if (!validEmail(email) || !['verify', 'reset'].includes(purpose)) return fail(response, 400, 'Enter a valid email.')
  const user = await User.findOne({ email }).lean()
  if (user && (purpose === 'reset' || (!user.emailVerified && user.role !== 'admin'))) {
    try { await sendCode(email, purpose) } catch { /* Keep account existence private. */ }
  }
  response.json({ ok: true })
})

router.post('/auth/verify-email', authLimit, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!validEmail(email) || !validPassword(password)) return fail(response, 400, 'Enter your registration password and code.')
  const user = await User.findOne({ email }).select('+passwordHash')
  if (!user || user.role === 'admin' || user.emailVerified ||
      !await verifyPassword(password, user.passwordHash) ||
      !await consumeEmailCode(email, 'verify', request.body?.code)) {
    return fail(response, 400, 'Invalid or expired code or password.')
  }
  const updated = await User.findOneAndUpdate({ _id: user._id, emailVerified: { $ne: true } }, { emailVerified: true }, { new: true })
  if (!updated) return fail(response, 400, 'Please sign in.')
  await endSession(request, response)
  await createSession(response, updated)
  response.json({ user: publicUser(updated) })
})

router.post('/auth/reset-password', authLimit, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!validEmail(email) || !validPassword(password)) return fail(response, 400, 'Use a valid email and a password of 12–128 characters.')
  if (!await consumeEmailCode(email, 'reset', request.body?.code)) return fail(response, 400, 'Invalid or expired code.')
  const user = await User.findOneAndUpdate({ email }, { passwordHash: await hashPassword(password), emailVerified: true }, { new: true })
  if (!user) return fail(response, 400, 'Invalid or expired code.')
  await Session.deleteMany({ userId: user._id })
  await EmailCode.deleteMany({ email })
  await endSession(request, response)
  response.json({ ok: true })
})
router.post('/auth/logout', async (request, response) => {
  await endSession(request, response)
  response.json({ ok: true })
})
router.get('/me', requireUser, (request, response) => response.json({ user: publicUser(request.user) }))
router.patch('/me', requireUser, writeLimit, async (request, response) => {
  const name = cleanText(request.body?.name, 120)
  if (!name) return fail(response, 400, 'Provide a valid name.')
  const user = await User.findByIdAndUpdate(request.user._id, { name }, { new: true, runValidators: true })
  response.json({ user: publicUser(user) })
})
router.get('/me/orders', requireUser, async (request, response) => {
  const orders = await Order.find({ userId: request.user._id }).sort({ createdAt: -1 }).limit(100).lean()
  response.json({ orders: orders.map(orderView) })
})

router.get('/products', async (_request, response) => {
  const products = await Product.find().sort({ createdAt: -1 }).limit(1000).lean()
  response.json(products.map(productView))
})

function validImage(image) {
  if (!image || /^\/api\/images\/[a-f0-9]{24}$/i.test(image)) return true
  try { return new URL(image).protocol === 'https:' } catch { return false }
}

function parseSizes(input) {
  if (input === undefined) return []
  if (!Array.isArray(input) || input.length > 30) return null
  const seen = new Set()
  const sizes = []
  for (const entry of input) {
    const size = cleanText(entry?.size, 30)
    const stock = entry?.stock
    if (!size || seen.has(size.toLowerCase()) || !Number.isInteger(stock) || stock < 0 || stock > 1000000) return null
    seen.add(size.toLowerCase())
    sizes.push({ size, stock })
  }
  return sizes
}

function productInput(body) {
  const name = cleanText(body?.name, 160)
  const category = body?.category
  const price = body?.price
  let stock = body?.stock
  const brand = cleanText(body?.brand || '', 100)
  const description = cleanText(body?.description || '', 3000)
  const sku = cleanText(body?.sku || '', 80)
  const sizes = parseSizes(body?.sizes)
  const image = cleanText(body?.image || '', 2048)
  const badge = cleanText(body?.badge || '', 40)
  if (!name || !categories.includes(category) || typeof price !== 'number' || !Number.isFinite(price) ||
      price < 0 || price > 1000000 || Math.abs(Math.round(price * 100) - price * 100) > 0.000001 ||
      sizes === null || !Number.isInteger(stock) || stock < 0 || stock > 1000000) return null
  if (!validImage(image) || (body.variants !== undefined && (!Array.isArray(body.variants) || body.variants.length > 20))) return null
  const variants = []
  const colors = new Set()
  const variantIds = new Set()
  for (const entry of body.variants || []) {
    const color = cleanText(entry?.color, 60)
    const hex = cleanText(entry?.hex, 7)
    const variantImage = cleanText(entry?.image || '', 2048)
    const variantStock = entry?.stock
    const variantSizes = parseSizes(entry?.sizes)
    if (!color || colors.has(color.toLowerCase()) || !/^#[a-f0-9]{6}$/i.test(hex) ||
        variantSizes === null || !Number.isInteger(variantStock) || variantStock < 0 || variantStock > 1000000 ||
        !validImage(variantImage) || (entry.id && (!isId(entry.id) || variantIds.has(entry.id)))) return null
    colors.add(color.toLowerCase())
    if (entry.id) variantIds.add(entry.id)
    variants.push({ ...(entry.id ? { _id: entry.id } : {}), color, hex,
      stock: variantSizes.length ? variantSizes.reduce((sum, size) => sum + size.stock, 0) : variantStock,
      image: variantImage, sizes: variantSizes })
  }
  if (variants.length && sizes.length) return null
  if (variants.length) stock = variants.reduce((sum, variant) => sum + variant.stock, 0)
  else if (sizes.length) stock = sizes.reduce((sum, size) => sum + size.stock, 0)
  if (stock > 1000000) return null
  return { name, brand, description, sku, category, price, stock, image, badge, variants, sizes }
}

router.post('/admin/products', requireAdmin, writeLimit, async (request, response) => {
  const input = productInput(request.body)
  if (!input) return fail(response, 400, 'Check the product name, category, price, stock and HTTPS image URL.')
  const product = await Product.create(input)
  response.status(201).json({ product: productView(product) })
})
router.patch('/admin/products/:id', requireAdmin, writeLimit, async (request, response) => {
  const input = productInput(request.body)
  if (!isId(request.params.id) || !input) return fail(response, 400, 'Invalid product.')
  const product = await Product.findByIdAndUpdate(request.params.id, input, { new: true, runValidators: true })
  if (!product) return fail(response, 404, 'Product not found.')
  response.json({ product: productView(product) })
})
router.delete('/admin/products/:id', requireAdmin, writeLimit, async (request, response) => {
  if (!isId(request.params.id)) return fail(response, 400, 'Invalid product.')
  const product = await Product.findByIdAndDelete(request.params.id)
  if (!product) return fail(response, 404, 'Product not found.')
  response.json({ ok: true })
})

router.post('/checkout/paystack', requireUser, writeLimit, async (request, response) => {
  const url = await initializePayment(request.user, request.body?.items, request.body?.checkoutKey, request.body?.shipping)
  response.json({ url })
})

router.post('/checkout/confirm', requireUser, writeLimit, async (request, response) => {
  const order = await confirmPayment(request.body?.reference, request.user._id)
  response.json({ order: orderView(order) })
})

router.get('/admin/data', requireAdmin, async (_request, response) => {
  const [products, users, orders, productCount, userCount, orderCount, valueStats, dailyValues] = await Promise.all([
    Product.find().sort({ createdAt: -1 }).limit(1000).lean(),
    User.find().sort({ createdAt: -1 }).limit(1000).lean(),
    Order.find().sort({ createdAt: -1 }).limit(1000).lean(),
    Product.countDocuments(), User.countDocuments(), Order.countDocuments(),
    Order.aggregate([{ $match: { payment: 'Paystack', paymentState: { $in: ['Paid', 'Review'] } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { payment: 'Paystack', paymentState: { $in: ['Paid', 'Review'] }, createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, total: { $sum: '$total' } } },
    ]),
  ])
  response.json({
    products: products.map(productView),
    customers: users.map((user) => ({ ...publicUser(user), createdAt: user.createdAt })),
    orders: orders.map(orderView),
    counts: { products: productCount, customers: userCount, orders: orderCount },
    valueStats: valueStats[0] || { total: 0, count: 0 },
    dailyValues: Object.fromEntries(dailyValues.map((day) => [day._id, day.total])),
  })
})
router.patch('/admin/orders/:id', requireAdmin, writeLimit, async (request, response) => {
  if (!isId(request.params.id) || !statuses.includes(request.body?.status)) return fail(response, 400, 'Invalid order status.')
  const order = await Order.findOneAndUpdate({ _id: request.params.id, payment: 'Paystack', paymentState: 'Paid' },
    { status: request.body.status }, { new: true, runValidators: true })
  if (!order) return fail(response, 409, 'Only confirmed paid orders can be updated.')
  response.json({ order: orderView(order) })
})
router.post('/admin/orders/:id/review', requireAdmin, writeLimit, async (request, response) => {
  if (!isId(request.params.id)) return fail(response, 400, 'Invalid order.')
  const order = await Order.findOne({ _id: request.params.id, payment: 'Paystack', paymentState: 'Review' })
  if (!order) return fail(response, 404, 'Order not found.')
  const updated = await confirmPayment(order.paymentReference, undefined, true)
  response.json({ order: orderView(updated) })
})

router.post('/newsletter', writeLimit, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  if (!validEmail(email)) return fail(response, 400, 'Enter a valid email.')
  await Subscriber.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true })
  response.json({ ok: true })
})

export default router
