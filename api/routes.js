import express from 'express'
import { ImageAsset, Order, Product, Subscriber, User } from './models.js'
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
const productView = (product) => ({ id: String(product._id), name: product.name, category: product.category, price: product.price, stock: product.stock, image: product.image, badge: product.badge })
const orderView = (order) => ({
  id: String(order._id), customerId: String(order.userId), customerName: order.customerName,
  customerEmail: order.customerEmail, items: order.items, total: order.total,
  status: order.status, payment: order.payment, createdAt: order.createdAt,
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

router.post('/auth/register', authLimit, async (request, response) => {
  const name = cleanText(request.body?.name, 120)
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!name || !validEmail(email) || !validPassword(password)) return fail(response, 400, 'Provide a name, valid email and a password of 12–128 characters.')
  if (email === normalizeEmail(process.env.ADMIN_EMAIL) || await User.exists({ email })) return fail(response, 409, 'Unable to register this email.')
  try {
    const user = await User.create({ name, email, passwordHash: await hashPassword(password), role: 'customer' })
    await createSession(response, user)
    response.status(201).json({ user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) return fail(response, 409, 'Unable to register this email.')
    throw error
  }
})

router.post('/auth/login', authLimit, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  const password = request.body?.password
  if (!validEmail(email) || typeof password !== 'string' || password.length > 128) return fail(response, 401, 'Invalid email or password.')
  const user = await User.findOne({ email }).select('+passwordHash')
  if (!await verifyPassword(password, user?.passwordHash) || !user) return fail(response, 401, 'Invalid email or password.')
  await endSession(request, response)
  await createSession(response, user)
  response.json({ user: publicUser(user) })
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

function productInput(body) {
  const name = cleanText(body?.name, 160)
  const category = body?.category
  const price = body?.price
  const stock = body?.stock
  const image = cleanText(body?.image || '', 2048)
  const badge = cleanText(body?.badge || '', 40)
  if (!name || !categories.includes(category) || typeof price !== 'number' || !Number.isFinite(price) ||
      price < 0 || price > 1000000 || Math.abs(Math.round(price * 100) - price * 100) > 0.000001 ||
      !Number.isInteger(stock) || stock < 0 || stock > 1000000) return null
  if (image && !/^\/api\/images\/[a-f0-9]{24}$/i.test(image)) {
    try { if (new URL(image).protocol !== 'https:') return null } catch { return null }
  }
  return { name, category, price, stock, image, badge }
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

router.post('/checkout/demo', requireUser, writeLimit, async (request, response) => {
  const { items, checkoutKey } = request.body || {}
  if (typeof checkoutKey !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(checkoutKey) ||
      !Array.isArray(items) || !items.length || items.length > 50) return fail(response, 400, 'Invalid checkout request.')
  const existing = await Order.findOne({ userId: request.user._id, checkoutKey })
  if (existing) return response.json({ order: orderView(existing) })
  const ids = new Set()
  for (const item of items) {
    if (!isId(item?.id) || ids.has(item.id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      return fail(response, 400, 'Invalid bag items.')
    }
    ids.add(item.id)
  }
  const products = await Product.find({ _id: { $in: [...ids] } }).lean()
  const lines = []
  for (const item of items) {
    const product = products.find((entry) => String(entry._id) === item.id)
    if (!product || !Number.isInteger(product.stock) || product.stock < item.quantity) return fail(response, 409, 'A product is unavailable or has insufficient stock.')
    lines.push({ productId: item.id, name: product.name, price: product.price, quantity: item.quantity })
  }
  const total = Math.round(lines.reduce((sum, line) => sum + Math.round(line.price * 100) * line.quantity, 0)) / 100
  try {
    const order = await Order.create({ userId: request.user._id, customerName: request.user.name,
      customerEmail: request.user.email, items: lines, total, checkoutKey, payment: 'Demo' })
    response.status(201).json({ order: orderView(order) })
  } catch (error) {
    if (error.code !== 11000) throw error
    const order = await Order.findOne({ userId: request.user._id, checkoutKey })
    response.json({ order: orderView(order) })
  }
})

router.get('/admin/data', requireAdmin, async (_request, response) => {
  const [products, users, orders, productCount, userCount, orderCount, valueStats, dailyValues] = await Promise.all([
    Product.find().sort({ createdAt: -1 }).limit(1000).lean(),
    User.find().sort({ createdAt: -1 }).limit(1000).lean(),
    Order.find().sort({ createdAt: -1 }).limit(1000).lean(),
    Product.countDocuments(), User.countDocuments(), Order.countDocuments(),
    Order.aggregate([{ $match: { status: { $ne: 'Cancelled' } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } } },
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
  const order = await Order.findByIdAndUpdate(request.params.id, { status: request.body.status }, { new: true, runValidators: true })
  if (!order) return fail(response, 404, 'Order not found.')
  response.json({ order: orderView(order) })
})

router.post('/newsletter', writeLimit, async (request, response) => {
  const email = normalizeEmail(request.body?.email)
  if (!validEmail(email)) return fail(response, 400, 'Enter a valid email.')
  await Subscriber.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true })
  response.json({ ok: true })
})

export default router
