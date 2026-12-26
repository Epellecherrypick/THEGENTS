import test from 'node:test'
import assert from 'node:assert/strict'
import { imageType, maxImageBytes } from '../api/image-validation.js'

test('recognizes supported image signatures and rejects other or oversized data', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64')
  assert.equal(imageType(png), 'image/png')
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, ...Array(12).fill(0)])), 'image/jpeg')
  const webp = Buffer.alloc(16)
  webp.write('RIFF', 0)
  webp.writeUInt32LE(8, 4)
  webp.write('WEBP', 8)
  assert.equal(imageType(webp), 'image/webp')
  assert.equal(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null)
  assert.equal(imageType(Buffer.alloc(maxImageBytes + 1)), null)
})
