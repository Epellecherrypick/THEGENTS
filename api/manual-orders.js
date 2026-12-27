import mongoose from 'mongoose'
import { Order, Product } from './models.js'

const fail = (status, message) => Object.assign(new Error(message), { status, publicMessage: message })
const idValid = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)
const clean = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : ''
const validPhone = (value) => /^\+?[0-9 ()-]{10,20}$/.test(value) && value.replace(/\D/g, '').length >= 11

export async function createManualOrder(user, input) {
  const { items, checkoutKey } = input || {}
  if (typeof checkoutKey !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(checkoutKey) ||
      !Array.isArray(items) || !items.length || items.length > 50) throw fail(400, 'Invalid checkout request.')
  const existing = await Order.findOne({ userId: user._id, checkoutKey })
  if (existing) return existing
  const sender = {
    name: clean(input.sender?.name, 120), phone: clean(input.sender?.phone, 25),
    accountNumber: clean(input.sender?.accountNumber, 10), transferReference: clean(input.sender?.transferReference, 100),
  }
  const shipping = Object.fromEntries(['address', 'city', 'state', 'country'].map((field) => [field, clean(input.shipping?.[field], 200)]))
  shipping.phone = sender.phone
  if (!sender.name || !validPhone(sender.phone) || !/^\d{10}$/.test(sender.accountNumber) ||
      Object.values(shipping).some((value) => !value)) {
    throw fail(400, 'Enter the sender name, phone, 10-digit account number and delivery address.')
  }
  const selections = new Set()
  for (const item of items) {
    const selection = JSON.stringify([item?.id, item?.variantId || '', item?.size || ''])
    if (!idValid(item?.id) || (item.variantId && !idValid(item.variantId)) ||
        (item.size !== undefined && (typeof item.size !== 'string' || item.size.length > 30)) ||
        selections.has(selection) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw fail(400, 'Invalid bag items.')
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
      throw fail(409, 'A selected product is unavailable or has insufficient stock.')
    }
    return { productId: item.id, variantId: variant ? String(variant._id) : undefined,
      color: variant?.color, size: size?.size, brand: product.brand, sku: product.sku,
      name: product.name, price: product.price, quantity: item.quantity }
  })
  const amount = lines.reduce((sum, line) => sum + Math.round(line.price * 100) * line.quantity, 0)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw fail(400, 'The order total must be positive.')
  try {
    return await Order.create({ userId: user._id, customerName: user.name, customerEmail: user.email,
      items: lines, shipping, sender, total: amount / 100, checkoutKey, payment: 'OPay', paymentState: 'Pending' })
  } catch (error) {
    if (error.code !== 11000) throw error
    return Order.findOne({ userId: user._id, checkoutKey })
  }
}

export async function confirmManualOrder(id, adminId) {
  const order = await Order.findOne({ _id: id, payment: 'OPay' })
  if (!order) throw fail(404, 'Order not found.')
  if (order.paymentState === 'Paid') return order
  if (!['Pending', 'Review'].includes(order.paymentState) || order.status === 'Cancelled') throw fail(409, 'Order cannot be confirmed.')
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const current = await Order.findById(id).session(session)
      if (current.paymentState === 'Paid') return
      if (!['Pending', 'Review'].includes(current.paymentState) || current.status === 'Cancelled') throw fail(409, 'Order cannot be confirmed.')
      for (const line of current.items) {
        const product = await Product.findById(line.productId).session(session)
        const variant = line.variantId && product?.variants.id(line.variantId)
        const size = line.size && (variant ? variant.sizes : product?.sizes)?.find((entry) => entry.size === line.size)
        const available = line.size ? size?.stock : line.variantId ? variant?.stock : product?.stock
        if (!product || (line.variantId && !variant) || !Number.isInteger(available) || available < line.quantity) {
          throw fail(409, 'Inventory requires review.')
        }
        if (size) size.stock -= line.quantity
        if (variant) variant.stock -= line.quantity
        product.stock -= line.quantity
        await product.save({ session })
      }
      current.paymentState = 'Paid'
      current.status = 'Processing'
      current.verifiedAt = new Date()
      current.verifiedBy = adminId
      await current.save({ session })
    })
  } catch (error) {
    if (error.publicMessage !== 'Inventory requires review.') throw error
    await Order.updateOne({ _id: id, paymentState: { $in: ['Pending', 'Review'] } },
      { paymentState: 'Review', verifiedAt: new Date(), verifiedBy: adminId })
  } finally { await session.endSession() }
  return Order.findById(id)
}
