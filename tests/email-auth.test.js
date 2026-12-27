import test from 'node:test'
import assert from 'node:assert/strict'
import { captchaConfig, verifyCaptcha } from '../api/email-auth.js'

test('production CAPTCHA fails closed and checks the verified hostname', async () => {
  const keys = ['NODE_ENV', 'RECAPTCHA_SITE_KEY', 'RECAPTCHA_SECRET_KEY', 'SITE_URL']
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  try {
    process.env.NODE_ENV = 'production'
    delete process.env.RECAPTCHA_SITE_KEY
    delete process.env.RECAPTCHA_SECRET_KEY
    assert.equal(captchaConfig().ready, false)
    assert.equal(await verifyCaptcha({ body: {} }), false)
    process.env.RECAPTCHA_SITE_KEY = 'site'
    process.env.RECAPTCHA_SECRET_KEY = 'secret'
    process.env.SITE_URL = 'https://shop.example'
    globalThis.fetch = async () => Response.json({ success: true, hostname: 'shop.example' })
    assert.equal(await verifyCaptcha({ body: { captcha: 'token' } }), true)
    assert.equal(await verifyCaptcha({ body: {} }), false)
    globalThis.fetch = async () => Response.json({ success: true, hostname: 'other.example' })
    assert.equal(await verifyCaptcha({ body: { captcha: 'token' } }), false)
  } finally {
    globalThis.fetch = originalFetch
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
