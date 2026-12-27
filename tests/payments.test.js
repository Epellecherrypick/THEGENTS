import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { verifyWebhook } from '../api/payments.js'

test('Paystack webhook signatures use the exact raw bytes', () => {
  const previous = process.env.PAYSTACK_SECRET_KEY
  const previousWebhook = process.env.PAYSTACK_WEBHOOK_SECRET
  process.env.PAYSTACK_SECRET_KEY = 'test-secret'
  delete process.env.PAYSTACK_WEBHOOK_SECRET
  try {
    const raw = Buffer.from('{ "event": "charge.success" }')
    const signature = createHmac('sha512', 'test-secret').update(raw).digest('hex')
    assert.equal(verifyWebhook(raw, { 'x-paystack-signature': signature }), true)
    assert.equal(verifyWebhook(Buffer.from('{}'), { 'x-paystack-signature': signature }), false)
    process.env.PAYSTACK_WEBHOOK_SECRET = 'whsec_test'
    const timestamp = '1700000000'
    const signed = createHmac('sha512', 'whsec_test').update(timestamp + '.').update(raw).digest('hex')
    const headers = { 'paystack-signature': `t=${timestamp},v1=whk_test:${signed}` }
    assert.equal(verifyWebhook(raw, headers, 1700000000000), true)
    assert.equal(verifyWebhook(raw, headers, 1700000400000), false)
  } finally {
    if (previous === undefined) delete process.env.PAYSTACK_SECRET_KEY
    else process.env.PAYSTACK_SECRET_KEY = previous
    if (previousWebhook === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET
    else process.env.PAYSTACK_WEBHOOK_SECRET = previousWebhook
  }
})
