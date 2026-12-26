import test from 'node:test'
import assert from 'node:assert/strict'
import { hashPassword, verifyPassword, validPassword, validEmail, normalizeEmail, requireAdmin } from '../api/auth.js'

test('passwords are salted and verified without storing plaintext', async () => {
  const password = 'a unique test password'
  const first = await hashPassword(password)
  const second = await hashPassword(password)
  assert.notEqual(first, second)
  assert.equal(first.includes(password), false)
  assert.equal(await verifyPassword(password, first), true)
  assert.equal(await verifyPassword('wrong password', first), false)
  assert.equal(await verifyPassword(password, undefined), false)
})

test('account input rules and admin gate', () => {
  assert.equal(normalizeEmail(' Test@Example.com '), 'test@example.com')
  assert.equal(validEmail('not-an-email'), false)
  assert.equal(validPassword('short'), false)
  assert.equal(validPassword('a unique test password'), true)
  let status
  const response = { status(value) { status = value; return this }, json() {} }
  requireAdmin({}, response, () => assert.fail('Anonymous access must be denied'))
  assert.equal(status, 401)
  requireAdmin({ user: { role: 'customer' } }, response, () => assert.fail('Customer access must be denied'))
  assert.equal(status, 403)
  let allowed = false
  requireAdmin({ user: { role: 'admin' } }, response, () => { allowed = true })
  assert.equal(allowed, true)
})
