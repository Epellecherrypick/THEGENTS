import test from 'node:test'
import assert from 'node:assert/strict'
import { selectProduct } from '../src/productOptions.js'

test('color and size selections use their own image, stock and bag key', () => {
  const product = {
    id: 'product', image: 'base.png', stock: 8,
    variants: [
      { id: 'navy', color: 'Navy', image: 'navy.png', stock: 3, sizes: [{ size: 'M', stock: 3 }, { size: 'L', stock: 0 }] },
      { id: 'black', color: 'Black', stock: 5, sizes: [{ size: 'L', stock: 5 }] },
    ],
  }
  const navy = selectProduct(product)
  const black = selectProduct(product, { variantId: 'black', size: 'L' })
  assert.equal(navy.size, 'M')
  assert.equal(navy.image, 'navy.png')
  assert.equal(black.image, 'base.png')
  assert.equal(black.stock, 5)
  assert.notEqual(navy.cartKey, black.cartKey)
  assert.equal(selectProduct(product, { variantId: 'navy', size: 'XL' }, true), null)
  assert.equal(selectProduct(product, { variantId: 'missing', size: 'M' }, true), null)
})
