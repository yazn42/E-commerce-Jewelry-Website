import test from 'node:test'
import assert from 'node:assert/strict'

// Helper function that mirrors the frontend aggregation and validation logic
export function aggregateBestSellers({
  orders = [],
  catalogProducts = [],
}) {
  const salesMap = new Map()

  for (const ord of orders) {
    if (ord.orderStatus === 'Cancelled') continue
    if (ord.paymentStatus !== 'Paid') continue
    const itemsList = Array.isArray(ord.items) ? ord.items : []
    for (const it of itemsList) {
      if (it.isRestored === true) continue
      const rawPid = it.productId?._id || it.productId?.id || it.productId
      if (!rawPid) continue
      const pidStr = String(rawPid).trim()
      if (!pidStr || pidStr === 'undefined' || pidStr === 'null' || pidStr === 'best-sellers') continue
      const qty = Number(it.quantity) || 0
      if (qty <= 0) continue

      if (!salesMap.has(pidStr)) {
        salesMap.set(pidStr, { totalSold: 0, orderIds: new Set() })
      }
      const entry = salesMap.get(pidStr)
      entry.totalSold += qty
      if (ord._id) entry.orderIds.add(String(ord._id))
    }
  }

  const ranked = []
  for (const [pid, stats] of salesMap.entries()) {
    const prod = catalogProducts.find(p => String(p._id) === pid || String(p.id) === pid)
    // Gracefully handle missing / deleted product references
    if (prod && !prod.isRental && !prod.isOutOfStock && prod.status !== 'Out of Stock' && prod.status !== 'Inactive' && prod.available !== false) {
      ranked.push({
        ...prod,
        _id: String(prod._id || prod.id),
        totalSold: stats.totalSold,
        salesCount: stats.orderIds.size,
      })
    }
  }

  ranked.sort((a, b) => {
    if (b.totalSold !== a.totalSold) return b.totalSold - a.totalSold
    if (b.salesCount !== a.salesCount) return b.salesCount - a.salesCount
    return String(a._id).localeCompare(String(b._id))
  })

  return ranked
}

// ── Test Scenarios ─────────────────────────────────────────────────────────────

test('Scenario 1: Best Sellers ranks products by valid completed sales volume', () => {
  const catalogProducts = [
    { _id: 'prod-1', name: 'Gold Ring', price: 5000, isOutOfStock: false, available: true, status: 'Active' },
    { _id: 'prod-2', name: 'Diamond Necklace', price: 15000, isOutOfStock: false, available: true, status: 'Active' },
    { _id: 'prod-3', name: 'Pearl Earring', price: 3000, isOutOfStock: false, available: true, status: 'Active' },
  ]

  const orders = [
    {
      _id: 'ord-1',
      orderStatus: 'Order Placed',
      paymentStatus: 'Paid',
      items: [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 5 },
      ],
    },
    {
      _id: 'ord-2',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      items: [
        { productId: 'prod-1', quantity: 7 }, // Total for prod-1 = 9
      ],
    },
  ]

  const results = aggregateBestSellers({ orders, catalogProducts })
  assert.equal(results.length, 2)
  assert.equal(results[0]._id, 'prod-1')
  assert.equal(results[0].totalSold, 9)
  assert.equal(results[0].salesCount, 2)
  assert.equal(results[1]._id, 'prod-2')
  assert.equal(results[1].totalSold, 5)
  assert.equal(results[1].salesCount, 1)
})

test('Scenario 2: Best Sellers with no completed orders produces an empty result', () => {
  const catalogProducts = [
    { _id: 'prod-1', name: 'Gold Ring', isOutOfStock: false, available: true, status: 'Active' },
  ]
  const orders = []

  const results = aggregateBestSellers({ orders, catalogProducts })
  assert.deepEqual(results, [])
})

test('Scenario 3: Cancelled, Unpaid, and Restored order items are strictly excluded', () => {
  const catalogProducts = [
    { _id: 'prod-1', name: 'Gold Ring', isOutOfStock: false, available: true, status: 'Active' },
    { _id: 'prod-2', name: 'Silver Anklet', isOutOfStock: false, available: true, status: 'Active' },
  ]

  const orders = [
    // Cancelled order - must be ignored
    {
      _id: 'ord-cancelled',
      orderStatus: 'Cancelled',
      paymentStatus: 'Paid',
      items: [{ productId: 'prod-1', quantity: 20 }],
    },
    // Unpaid order - must be ignored
    {
      _id: 'ord-unpaid',
      orderStatus: 'Order Placed',
      paymentStatus: 'Unpaid',
      items: [{ productId: 'prod-1', quantity: 15 }],
    },
    // Restored item - must be ignored
    {
      _id: 'ord-restored',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      items: [{ productId: 'prod-1', quantity: 10, isRestored: true }],
    },
    // Valid paid order
    {
      _id: 'ord-valid',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      items: [{ productId: 'prod-2', quantity: 3 }],
    },
  ]

  const results = aggregateBestSellers({ orders, catalogProducts })
  assert.equal(results.length, 1)
  assert.equal(results[0]._id, 'prod-2')
  assert.equal(results[0].totalSold, 3)
})

test('Scenario 4: Missing, deleted, or invalid product references are handled gracefully', () => {
  const catalogProducts = [
    { _id: 'prod-existing', name: 'Existing Piece', isOutOfStock: false, available: true, status: 'Active' },
  ]

  const orders = [
    {
      _id: 'ord-1',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      items: [
        { productId: null, quantity: 5 },
        { productId: undefined, quantity: 3 },
        { productId: 'best-sellers', quantity: 10 },
        { productId: 'deleted-prod-id', quantity: 8 },
        { productId: 'prod-existing', quantity: 4 },
      ],
    },
  ]

  const results = aggregateBestSellers({ orders, catalogProducts })
  assert.equal(results.length, 1)
  assert.equal(results[0]._id, 'prod-existing')
  assert.equal(results[0].totalSold, 4)
})

test('Scenario 5: Out of stock or inactive products are excluded from best sellers display', () => {
  const catalogProducts = [
    { _id: 'prod-out', name: 'Out of Stock Ring', isOutOfStock: true, stock: 0, status: 'Out of Stock', available: true },
    { _id: 'prod-inactive', name: 'Inactive Necklace', isOutOfStock: false, stock: 5, status: 'Inactive', available: true },
    { _id: 'prod-in-stock', name: 'In Stock Earring', isOutOfStock: false, stock: 4, status: 'Active', available: true },
  ]

  const orders = [
    {
      _id: 'ord-1',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      items: [
        { productId: 'prod-out', quantity: 50 },
        { productId: 'prod-inactive', quantity: 30 },
        { productId: 'prod-in-stock', quantity: 10 },
      ],
    },
  ]

  const results = aggregateBestSellers({ orders, catalogProducts })
  assert.equal(results.length, 1)
  assert.equal(results[0]._id, 'prod-in-stock')
  assert.equal(results[0].totalSold, 10)
})
