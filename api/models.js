import mongoose from 'mongoose'

const { Schema } = mongoose
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema)
const timestamps = { timestamps: true }

export const User = model('User', new Schema({
  name: { type: String, required: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  emailVerified: { type: Boolean, default: false },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
}, timestamps))

export const EmailCode = model('EmailCode', new Schema({
  email: { type: String, required: true },
  purpose: { type: String, enum: ['verify', 'reset'], required: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sentAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, timestamps).index({ email: 1, purpose: 1 }, { unique: true }))

export const Session = model('Session', new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, timestamps))

const sizeSchema = new Schema({
  size: { type: String, required: true, maxlength: 30 },
  stock: { type: Number, required: true, min: 0, max: 1000000 },
}, { _id: false })

const variantSchema = new Schema({
  color: { type: String, required: true, maxlength: 60 },
  hex: { type: String, required: true, match: /^#[0-9a-f]{6}$/i },
  stock: { type: Number, required: true, min: 0, max: 1000000 },
  image: { type: String, maxlength: 2048 },
  sizes: { type: [sizeSchema], default: [] },
})

export const Product = model('Product', new Schema({
  name: { type: String, required: true, maxlength: 160 },
  brand: { type: String, maxlength: 100 },
  description: { type: String, maxlength: 3000 },
  sku: { type: String, maxlength: 80 },
  category: { type: String, enum: ['Shoes', 'Clothing', 'Bags'], required: true },
  price: { type: Number, required: true, min: 0, max: 1000000 },
  stock: { type: Number, default: 0, min: 0, max: 1000000 },
  image: { type: String, maxlength: 2048 },
  variants: { type: [variantSchema], default: [] },
  sizes: { type: [sizeSchema], default: [] },
  badge: { type: String, maxlength: 40 },
}, timestamps))

export const ImageAsset = model('ImageAsset', new Schema({
  contentType: { type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/webp'] },
  bytes: { type: Buffer, required: true, select: false },
}, timestamps))

export const Order = model('Order', new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  customerName: { type: String, required: true },
  customerEmail: { type: String, required: true },
  shipping: { address: String, city: String, state: String, country: String, phone: String },
  items: [{ productId: String, variantId: String, color: String, size: String, brand: String, sku: String, name: String, price: Number, quantity: Number }],
  total: { type: Number, required: true },
  status: { type: String, enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'], default: 'Pending' },
  payment: { type: String, enum: ['Demo', 'Paystack'], default: 'Demo' },
  paymentState: { type: String, enum: ['Pending', 'Paid', 'Review', 'Failed'], default: 'Pending' },
  paymentReference: { type: String, index: { unique: true, sparse: true } },
  authorizationUrl: { type: String, select: false },
  checkoutKey: { type: String, required: true },
}, timestamps).index({ userId: 1, checkoutKey: 1 }, { unique: true }))

export const Subscriber = model('Subscriber', new Schema({
  email: { type: String, required: true, unique: true },
}, timestamps))
