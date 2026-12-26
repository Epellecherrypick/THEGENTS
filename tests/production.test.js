import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

test('production serves the storefront and demo catalog', async (context) => {
  const child = spawn(process.execPath, ['start.js'], {
    env: { ...process.env, PORT: '0', MONGODB_URI: '', DEMO_MODE: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  context.after(async () => {
    if (child.exitCode === null) {
      child.kill()
      await once(child, 'exit')
    }
  })
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 15000)
    child.stdout.on('data', (chunk) => {
      const match = String(chunk).match(/listening on port (\d+)/)
      if (match) {
        clearTimeout(timer)
        resolve(Number(match[1]))
      }
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Server exited with code ${code}`))
    })
    child.once('error', reject)
  })
  const base = `http://127.0.0.1:${port}`
  const page = await fetch(base)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /THEGENTS/)
  const admin = await fetch(`${base}/admin`)
  assert.equal(admin.status, 200)
  assert.match(await admin.text(), /id="root"/)
  const health = await (await fetch(`${base}/api/health`)).json()
  assert.equal(health.ok, true)
  assert.equal(health.mongo, false)
  assert.equal(health.demo, true)
  const products = await (await fetch(`${base}/api/products`)).json()
  assert.equal(products.length, 6)
  const missing = await fetch(`${base}/api/missing`)
  assert.equal(missing.status, 503)
  for (const endpoint of ['newsletter', 'auth/login', 'checkout/demo']) {
    const response = await fetch(`${base}/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(response.status, 503)
  }
})
