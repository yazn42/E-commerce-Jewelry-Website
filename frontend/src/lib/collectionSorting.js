export function sortCollectionProducts(
  products,
  { preserveOrder = false, sortOption, getPrice }
) {
  if (preserveOrder) return products

  return [...products].sort((a, b) =>
    sortOption === 'price_desc'
      ? getPrice(b) - getPrice(a)
      : getPrice(a) - getPrice(b)
  )
}
