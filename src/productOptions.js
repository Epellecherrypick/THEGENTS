export const cartKey = (id, variantId, size) => JSON.stringify([id, variantId || '', size || ''])

export function selectProduct(product, options = {}, strict = false) {
  const variants = product.variants || []
  const variant = variants.length
    ? variants.find((entry) => entry.id === options.variantId) || (strict ? null : variants.find((entry) => entry.stock > 0) || variants[0])
    : null
  if (strict && ((variants.length && !variant) || (!variants.length && options.variantId))) return null
  const sizes = (variant ? variant.sizes : product.sizes) || []
  const selectedSize = sizes.length
    ? sizes.find((entry) => entry.size === options.size) || (strict ? null : sizes.find((entry) => entry.stock > 0) || sizes[0])
    : null
  if (strict && ((sizes.length && !selectedSize) || (!sizes.length && options.size))) return null
  const variantId = variant?.id
  const size = selectedSize?.size
  return {
    ...product, variantId, size, color: variant?.color,
    image: variant?.image || product.image,
    stock: selectedSize ? selectedSize.stock : variant ? variant.stock : product.stock,
    cartKey: cartKey(product.id, variantId, size),
  }
}
