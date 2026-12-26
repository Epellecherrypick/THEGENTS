import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import mongoose from 'mongoose'

const uri = process.env.TEST_MONGODB_URI

test('accounts, admin catalog and demo orders with an isolated MongoDB database', {
  skip: !uri && 'Set TEST_MONGODB_URI to run database integration tests.',
  timeout: 90000,
}, async (context) => {
  const dbName = `thegents_test_${randomBytes(8).toString('hex')}`
  const adminPassword = randomBytes(24).toString('hex')
  const customerPassword = randomBytes(24).toString('hex')
  const origin = 'https://example.test'
  const child = spawn(process.execPath, ['start.js'], {
    env: {
      ...process.env, PORT: '0', DEMO_MODE: 'false', MONGODB_URI: uri,
      MONGODB_DB_NAME: dbName, SITE_URL: origin, ADMIN_EMAIL: 'admin@example.test',
      ADMIN_PASSWORD: adminPassword,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  context.after(async () => {
    if (child.exitCode === null) {
      child.kill()
      await once(child, 'exit')
    }
    if (/^thegents_test_[a-f0-9]{16}$/.test(dbName)) {
      const connection = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 5000 }).asPromise()
      try { await connection.dropDatabase() } finally { await connection.close() }
    }
  })
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server startup timed out.')), 20000)
    child.stdout.on('data', (chunk) => {
      const match = String(chunk).match(/listening on port (\d+)/)
      if (match) { clearTimeout(timer); resolve(Number(match[1])) }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Test server exited: ${code}`)) })
    child.once('error', reject)
  })
  const request = async (path, { method = 'GET', body, cookie, source = origin } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method,
      headers: { origin: source, ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, data: await response.json(), cookie: response.headers.getSetCookie()[0]?.split(';')[0] }
  }
  assert.equal((await request('/admin/data')).status, 401)
  assert.equal((await request('/auth/register', { method: 'POST', source: 'https://other.test', body: {} })).status, 403)
  const customer = await request('/auth/register', {
    method: 'POST', body: { name: 'Test Customer', email: 'customer@example.test', password: customerPassword, role: 'admin' },
  })
  assert.equal(customer.status, 201)
  assert.equal(customer.data.user.role, 'customer')
  assert.equal((await request('/admin/data', { cookie: customer.cookie })).status, 403)
  assert.equal((await request('/auth/login', { method: 'POST', body: { email: 'customer@example.test', password: 'incorrect' } })).status, 401)
  const admin = await request('/auth/login', { method: 'POST', body: { email: 'admin@example.test', password: adminPassword } })
  assert.equal(admin.status, 200)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64')
  const upload = await fetch(`http://127.0.0.1:${port}/api/admin/images`, {
    method: 'POST', headers: { origin, cookie: admin.cookie, 'content-type': 'image/png' }, body: png,
  })
  assert.equal(upload.status, 201)
  const { url: image } = await upload.json()
  const imageResponse = await fetch(`http://127.0.0.1:${port}${image}`)
  assert.equal(imageResponse.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png)
  const product = await request('/admin/products', {
    method: 'POST', cookie: admin.cookie, body: { name: 'Test Coat', category: 'Clothing', price: 19.99, stock: 5, image },
  })
  assert.equal(product.status, 201)
  const id = product.data.product.id
  const checkout = { checkoutKey: randomBytes(16).toString('hex'), items: [{ id, quantity: 2 }] }
  const order = await request('/checkout/demo', { method: 'POST', cookie: customer.cookie, body: checkout })
  assert.equal(order.status, 201)
  assert.equal(order.data.order.total, 39.98)
  const retry = await request('/checkout/demo', { method: 'POST', cookie: customer.cookie, body: checkout })
  assert.equal(retry.data.order.id, order.data.order.id)
  const sizedProduct = await request('/admin/products', {
    method: 'POST', cookie: admin.cookie,
    body: { name: 'Sized Coat', brand: 'THEGENTS', sku: 'COAT-01', category: 'Clothing', price: 25, stock: 0,
      variants: [{ color: 'Navy', hex: '#112244', stock: 0, sizes: [{ size: 'M', stock: 2 }, { size: 'L', stock: 0 }] }] },
  })
  assert.equal(sizedProduct.status, 201)
  const sized = sizedProduct.data.product
  const variantId = sized.variants[0].id
  assert.equal(sized.variants[0].stock, 2)
  const sizedCheckout = (size) => request('/checkout/demo', {
    method: 'POST', cookie: customer.cookie,
    body: { checkoutKey: randomBytes(16).toString('hex'), items: [{ id: sized.id, variantId, size, quantity: 1 }] },
  })
  assert.equal((await sizedCheckout('L')).status, 409)
  const sizedOrder = await sizedCheckout('M')
  assert.equal(sizedOrder.status, 201)
  assert.equal(sizedOrder.data.order.items[0].color, 'Navy')
  assert.equal(sizedOrder.data.order.items[0].size, 'M')
  assert.equal((await request('/me/orders', { cookie: customer.cookie })).data.orders.length, 2)
  assert.equal((await request(`/admin/orders/${order.data.order.id}`, {
    method: 'PATCH', cookie: admin.cookie, body: { status: 'Processing' },
  })).status, 200)
  assert.equal((await request(`/admin/products/${id}`, {
    method: 'PATCH', cookie: admin.cookie, body: { name: 'Updated Coat', category: 'Clothing', price: 20, stock: 5, image: '' },
  })).status, 200)
  assert.equal((await request(`/admin/products/${id}`, { method: 'DELETE', cookie: admin.cookie })).status, 200)
  assert.equal((await request('/auth/logout', { method: 'POST', cookie: customer.cookie, body: {} })).status, 200)
  assert.equal((await request('/me', { cookie: customer.cookie })).status, 401)
})
