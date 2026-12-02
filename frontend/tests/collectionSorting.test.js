import test from 'node:test'
import assert from 'node:assert/strict'
import { sortCollectionProducts } from '../src/lib/collectionSorting.js'

const getPrice = product => product.price

test('Best Sellers keeps backend order regardless of the selected price option', () => {
  const rankedBySales = [
    { id: 'higher-sales', price: 90 },
    { id: 'lower-price', price: 10 },
  ]

  for (const sortOption of ['price_asc', 'price_desc']) {
    const visible = sortCollectionProducts(rankedBySales, {
      preserveOrder: true,
      sortOption,
      getPrice,
    })

    assert.deepEqual(visible.map(product => product.id), ['higher-sales', 'lower-price'])
  }
})

test('Price sorting remains available for non-ranked collections', () => {
  const products = [
    { id: 'expensive', price: 90 },
    { id: 'cheap', price: 10 },
  ]

  assert.deepEqual(
    sortCollectionProducts(products, { sortOption: 'price_asc', getPrice }).map(product => product.id),
    ['cheap', 'expensive']
  )
  assert.deepEqual(
    sortCollectionProducts(products, { sortOption: 'price_desc', getPrice }).map(product => product.id),
    ['expensive', 'cheap']
  )
})
