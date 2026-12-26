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

router.post('/checkout/demo', requireUser, writeLimit, async (request, response) => {
  const { items, checkoutKey } = request.body || {}
  if (typeof checkoutKey !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(checkoutKey) ||
      !Array.isArray(items) || !items.length || items.length > 50) return fail(response, 400, 'Invalid checkout request.')
  const existing = await Order.findOne({ userId: request.user._id, checkoutKey })
  if (existing) return response.json({ order: orderView(existing) })
  const ids = new Set()
  const selections = new Set()
  for (const item of items) {
    const selection = `${item?.id}:${item?.variantId || ''}:${item?.size || ''}`
    if (!isId(item?.id) || (item.variantId && !isId(item.variantId)) || selections.has(selection) ||
        (item.size !== undefined && (typeof item.size !== 'string' || item.size.length > 30)) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      return fail(response, 400, 'Invalid bag items.')
    }
    selections.add(selection)
    ids.add(item.id)
  }
  const products = await Product.find({ _id: { $in: [...ids] } }).lean()
  const lines = []
  for (const item of items) {
    const product = products.find((entry) => String(entry._id) === item.id)
    const variant = product?.variants?.find((entry) => String(entry._id) === item.variantId)
    const sizes = variant ? variant.sizes : product?.sizes
    const size = sizes?.find((entry) => entry.size === item.size)
    const stock = sizes?.length ? size?.stock : variant ? variant.stock : product?.stock
    if (!product || (product.variants?.length ? !variant : Boolean(item.variantId)) ||
        (sizes?.length ? !size : Boolean(item.size)) ||
        !Number.isInteger(stock) || stock < item.quantity) return fail(response, 409, 'A product or color is unavailable or has insufficient stock.')
    lines.push({ productId: item.id, variantId: variant ? String(variant._id) : undefined,
      color: variant?.color, size: size?.size, brand: product.brand, sku: product.sku,
      name: product.name, price: product.price, quantity: item.quantity })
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
