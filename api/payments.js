import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import express from 'express'
import mongoose from 'mongoose'
import { Order, Product } from './models.js'

const key = () => process.env.PAYSTACK_SECRET_KEY || ''
const validReference = (value) => typeof value === 'string' && /^tg-[a-f0-9]{32}$/.test(value)
const idValid = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)
const cents = (amount) => Math.round(amount * 100)
const errorWith = (status, message) => Object.assign(new Error(message), { status, publicMessage: message })

async function paystack(path, options = {}) {
  if (!key()) throw errorWith(503, 'Payments are not configured yet.')
  let response
  try {
    response = await fetch(`https://api.paystack.co${path}`, {
      ...options, headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
    })
    const body = await response.json()
    if (!response.ok || !body.status) throw new Error('Provider rejected request')
    return body.data
  } catch { throw errorWith(503, 'Payment service is temporarily unavailable.') }
}

export async function initializePayment(user, items, checkoutKey, shippingInput) {
  if (!key()) throw errorWith(503, 'Payments are not configured yet.')
  if (typeof checkoutKey !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(checkoutKey) ||
      !Array.isArray(items) || !items.length || items.length > 50) throw errorWith(400, 'Invalid checkout request.')
  const existing = await Order.findOne({ userId: user._id, checkoutKey }).select('+authorizationUrl')
  if (existing) {
    if (existing.authorizationUrl && existing.paymentState === 'Pending') return existing.authorizationUrl
    throw errorWith(409, 'This checkout already exists. Check your order history before trying again.')
  }
  const shipping = Object.fromEntries(['address', 'city', 'state', 'country', 'phone'].map((field) => {
    const value = shippingInput?.[field]
    return [field, typeof value === 'string' ? value.trim() : '']
  }))
  if (Object.values(shipping).some((value) => !value || value.length > 200) ||
      !/^\+?[0-9 ()-]{7,25}$/.test(shipping.phone)) throw errorWith(400, 'Enter a valid delivery address and phone number.')
  const selections = new Set()
  for (const item of items) {
    const selection = JSON.stringify([item?.id, item?.variantId || '', item?.size || ''])
    if (!idValid(item?.id) || (item.variantId && !idValid(item.variantId)) ||
        (item.size !== undefined && (typeof item.size !== 'string' || item.size.length > 30)) ||
        selections.has(selection) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw errorWith(400, 'Invalid bag items.')
    }
    selections.add(selection)
  }
  const products = await Product.find({ _id: { $in: items.map((item) => item.id) } }).lean()
  const lines = items.map((item) => {
    const product = products.find((entry) => String(entry._id) === item.id)
    const variant = product?.variants?.find((entry) => String(entry._id) === item.variantId)
    const sizes = variant ? variant.sizes : product?.sizes
    const size = sizes?.find((entry) => entry.size === item.size)
    const stock = sizes?.length ? size?.stock : variant ? variant.stock : product?.stock
    if (!product || (product.variants?.length ? !variant : Boolean(item.variantId)) ||
        (sizes?.length ? !size : Boolean(item.size)) || !Number.isInteger(stock) || stock < item.quantity) {
      throw errorWith(409, 'A selected product is unavailable or has insufficient stock.')
    }
    return { productId: item.id, variantId: variant ? String(variant._id) : undefined,
      color: variant?.color, size: size?.size, brand: product.brand, sku: product.sku,
      name: product.name, price: product.price, quantity: item.quantity }
  })
  const amount = lines.reduce((sum, line) => sum + cents(line.price) * line.quantity, 0)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw errorWith(400, 'The order total must be positive.')
  const site = process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL
  if (!site) throw errorWith(503, 'The payment return URL is not configured.')
  const reference = `tg-${randomBytes(16).toString('hex')}`
  let order
  try {
    order = await Order.create({ userId: user._id, customerName: user.name, customerEmail: user.email,
      items: lines, shipping, total: amount / 100, checkoutKey, payment: 'Paystack', paymentState: 'Pending', paymentReference: reference })
  } catch (error) {
    if (error.code === 11000) throw errorWith(409, 'Checkout is already being initialized.')
    throw error
  }
  const callback = new URL('/', site)
  callback.searchParams.set('payment', reference)
  const data = await paystack('/transaction/initialize', {
    method: 'POST', body: JSON.stringify({ email: user.email, amount, currency: 'NGN', reference, callback_url: callback.href }),
  })
  let url
  try { url = new URL(data.authorization_url) } catch { throw errorWith(503, 'Invalid payment redirect.') }
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.paystack.com') throw errorWith(503, 'Invalid payment redirect.')
  await Order.updateOne({ _id: order._id }, { authorizationUrl: url.href })
  return url.href
}

export async function confirmPayment(reference, userId, retryReview = false) {
  if (!validReference(reference)) throw errorWith(400, 'Invalid payment reference.')
  const query = { paymentReference: reference, payment: 'Paystack', ...(userId ? { userId } : {}) }
  const order = await Order.findOne(query)
  if (!order) throw errorWith(404, 'Order not found.')
  if (order.paymentState === 'Paid' || (order.paymentState === 'Review' && !retryReview)) return order
  const transaction = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`)
  if (transaction.status !== 'success') throw errorWith(409, 'Payment has not been confirmed yet.')
  if (transaction.reference !== reference || transaction.currency !== 'NGN' ||
      transaction.amount !== cents(order.total) || transaction.customer?.email?.toLowerCase() !== order.customerEmail.toLowerCase()) {
    throw errorWith(409, 'Payment details require review.')
  }
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const current = await Order.findById(order._id).session(session)
      if (current.paymentState !== 'Pending' && !(retryReview && current.paymentState === 'Review')) return
      for (const line of current.items) {
        const product = await Product.findById(line.productId).session(session)
        const variant = line.variantId && product?.variants.id(line.variantId)
        const size = line.size && (variant ? variant.sizes : product?.sizes)?.find((entry) => entry.size === line.size)
        const available = line.size ? size?.stock : line.variantId ? variant?.stock : product?.stock
        if (!product || (line.variantId && !variant) || !Number.isInteger(available) || available < line.quantity) {
          throw errorWith(409, 'Inventory requires review.')
        }
        if (size) size.stock -= line.quantity
        if (variant) variant.stock -= line.quantity
        product.stock -= line.quantity
        await product.save({ session })
      }
      current.paymentState = 'Paid'
      current.status = 'Processing'
      await current.save({ session })
    })
  } catch (error) {
    if (error.status !== 409) throw error
    await Order.updateOne({ _id: order._id, paymentState: 'Pending' }, { paymentState: 'Review' })
  } finally { await session.endSession() }
  return Order.findById(order._id)
}

function matchesSignature(expected, provided) {
  if (typeof provided !== 'string' || !/^[a-f0-9]{128}$/i.test(provided)) return false
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'))
}

export function verifyWebhook(raw, headers, now = Date.now()) {
  if (!Buffer.isBuffer(raw)) return false
  const signature = headers['paystack-signature']
  if (signature && process.env.PAYSTACK_WEBHOOK_SECRET) {
    const fields = String(signature).split(',').map((part) => part.split('='))
    const timestamp = fields.find(([name]) => name === 't')?.[1]
    if (!/^\d+$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > 300) return false
    const expected = createHmac('sha512', process.env.PAYSTACK_WEBHOOK_SECRET).update(`${timestamp}.`).update(raw).digest('hex')
    return fields.filter(([name]) => name === 'v1').some(([, value]) => matchesSignature(expected, value?.split(':')[1]))
  }
  if (!key()) return false
  return matchesSignature(createHmac('sha512', key()).update(raw).digest('hex'), headers['x-paystack-signature'])
}

export const webhookRouter = express.Router()
webhookRouter.post('/paystack', express.raw({ type: 'application/json', limit: '256kb' }), async (request, response) => {
  if (!verifyWebhook(request.body, request.headers)) return response.sendStatus(401)
  let event
  try { event = JSON.parse(request.body.toString('utf8')) } catch { return response.sendStatus(400) }
  if (event.event === 'charge.success' && validReference(event.data?.reference)) {
    await confirmPayment(event.data.reference)
  }
  response.sendStatus(200)
})
