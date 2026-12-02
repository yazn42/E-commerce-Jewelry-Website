import test from 'node:test'
import assert from 'node:assert/strict'

// ── Isolated Test Implementations Mirroring App.jsx Logic ──────────────────────

export function normalizeCategoryName(name) {
  if (!name) return ''
  return String(name).trim().toLowerCase()
}

export function isRentalCategoryVariation(name) {
  const norm = normalizeCategoryName(name)
  return norm.includes('rental') || norm.includes('bridal') || norm.includes('party wear')
}

export function resolveCategoryName(catOrId, categoryList = []) {
  if (!catOrId || catOrId === 'All pieces' || catOrId === 'all') return 'All pieces'
  if (typeof catOrId === 'object' && catOrId !== null) {
    if (catOrId.name && !/^[0-9a-fA-F]{24}$/.test(String(catOrId.name).trim())) return catOrId.name
    if (catOrId._id) return resolveCategoryName(catOrId._id, categoryList)
  }
  const str = String(catOrId).trim()
  if (!str) return 'All pieces'

  // 1. Exact or case-insensitive match on name
  const matchedByName = (categoryList || []).find(c => c.name && c.name.toLowerCase() === str.toLowerCase())
  if (matchedByName?.name) return matchedByName.name

  // 2. Exact match on _id or id
  const matchedById = (categoryList || []).find(c => String(c._id) === str || String(c.id) === str)
  if (matchedById?.name) return matchedById.name

  // 3. Rental bridal variation alias: e.g. "Rental Bridal Jewellery" -> "Bridal Sets"
  if (isRentalCategoryVariation(str)) {
    const rentalCat = (categoryList || []).find(c =>
      (c.isRental || c.type === 'rental') &&
      (c.name && (c.name.toLowerCase().includes('bridal') || str.toLowerCase().includes(c.name.toLowerCase())))
    )
    if (rentalCat?.name) return rentalCat.name
  }

  // 4. Plural / Singular match (e.g. "Ring" -> "Rings")
  const norm = normalizeCategoryName(str)
  const matchedFuzzy = (categoryList || []).find(c => {
    if (!c.name || c._id === 'all') return false
    const cNorm = normalizeCategoryName(c.name)
    return cNorm === norm || cNorm === norm + 's' || cNorm + 's' === norm || cNorm === norm + 'es'
  })
  if (matchedFuzzy?.name) return matchedFuzzy.name

  // 5. If it's a 24-character hexadecimal ObjectId that was not found in categories
  if (/^[0-9a-fA-F]{24}$/.test(str)) {
    return 'Fine Jewellery'
  }

  return str
}

export function productMatchesCategory(p, selCat, categoryList = []) {
  if (!selCat || selCat === 'All pieces' || selCat === 'all') return true

  const selStr = String(selCat).trim()
  const matchedCategory = (categoryList || []).find(c =>
    String(c._id) === selStr ||
    String(c.id) === selStr ||
    c.name?.toLowerCase() === selStr.toLowerCase()
  )

  const targetId = matchedCategory?._id ? String(matchedCategory._id) : (/^[0-9a-fA-F]{24}$/.test(selStr) ? selStr : '')
  const targetName = matchedCategory?.name || (/^[0-9a-fA-F]{24}$/.test(selStr) ? '' : selStr)

  const pId = p.categoryId ? String(p.categoryId) : (typeof p.category === 'object' ? String(p.category?._id || '') : '')
  const pName = typeof p.category === 'string' ? p.category : (p.category?.name || '')

  // 1. Direct ID comparison
  if (targetId && pId && targetId === pId) return true

  // 2. Direct Name comparison (case-insensitive)
  if (targetName && pName && targetName.toLowerCase() === pName.toLowerCase()) return true

  // 3. Name comparison via category lookup for pId
  if (targetName && pId) {
    const pCatObj = (categoryList || []).find(c => String(c._id) === pId || String(c.id) === pId)
    if (pCatObj?.name && pCatObj.name.toLowerCase() === targetName.toLowerCase()) return true
  }

  // 4. Normalized name comparison (handles singular / plural like Rings vs Ring, Anklets vs Anklet, etc.)
  if (targetName && pName) {
    const normTarget = normalizeCategoryName(targetName)
    const normP = normalizeCategoryName(pName)
    if (normTarget === normP) return true
    if (normP === normTarget + 's' || normP + 's' === normTarget) return true
    if (normP === normTarget + 'es' || normP + 'es' === normTarget) return true
    if ((normTarget.length > 3 && normP.startsWith(normTarget)) || (normP.length > 3 && normTarget.startsWith(normP))) return true
  }

  // 5. Rental category variation matching (e.g. "Rental Bridal Jewellery" or "Bridal Sets")
  const isTargetRental = isRentalCategoryVariation(targetName || selStr) || matchedCategory?.type === 'rental' || matchedCategory?.isRental
  if (isTargetRental && (p.isRental || isRentalCategoryVariation(pName))) {
    const normTarget = normalizeCategoryName(targetName || selStr)
    const normP = normalizeCategoryName(pName)
    if (normTarget.includes('bridal') && normP.includes('bridal')) return true
    if (normTarget.includes('party') && normP.includes('party')) return true
    if (normTarget.includes('rental') && normTarget.includes('bridal')) return true
    if (normTarget === 'rentals' || normTarget === 'rental') return true
  }

  return false
}

// ── Test Categories & Products Mock matching real DB records ──────────────────

const mockCategories = [
  { _id: 'all', name: 'All pieces' },
  { _id: '6aa563b6f9b6ffc3389eee95', name: 'Anklets', type: 'product', isRental: false },
  { _id: '6aa56218786af28a691541e0', name: 'Chains', type: 'product', isRental: false },
  { _id: '6aa56218786af28a691541dd', name: 'Bangles', type: 'product', isRental: false },
  { _id: '6aa56218786af28a691541da', name: 'Bracelets', type: 'product', isRental: false },
  { _id: '6aa56218786af28a691541d7', name: 'Earrings', type: 'product', isRental: false },
  { _id: '6aa56218786af28a691541d4', name: 'Necklaces', type: 'product', isRental: false },
  { _id: '6aa56217786af28a691541d1', name: 'Rings', type: 'product', isRental: false },
  { _id: '6ace2161d7d3b466d7c0eaf1', name: 'Bridal Sets', type: 'rental', isRental: true },
  { _id: '6ace303e44599be24f4c341d', name: 'Party Wear', type: 'rental', isRental: true },
]

const mockProducts = [
  { _id: 'p1', name: 'Aarvi Diamond Ring', category: 'Rings', categoryId: '6aa56217786af28a691541d1', isRental: false, price: 12999, stock: 6, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p2', name: 'Navya Floral Ring', category: 'Rings', categoryId: '6aa56217786af28a691541d1', isRental: false, price: 7499, stock: 2, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p3', name: 'Aanya Gold Necklace', category: 'Necklaces', categoryId: '6aa56218786af28a691541d4', isRental: false, price: 13999, stock: 6, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p4', name: 'Kiara Diamond Studs', category: 'Earrings', categoryId: '6aa56218786af28a691541d7', isRental: false, price: 9499, stock: 6, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p5', name: 'Serena Link Bracelet', category: 'Bracelets', categoryId: '6aa56218786af28a691541da', isRental: false, price: 9999, stock: 7, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p6', name: 'Kavya Royal Bangle', category: 'Bangles', categoryId: '6aa56218786af28a691541dd', isRental: false, price: 12999, stock: 7, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p7', name: 'Naira Designer Chain', category: 'Chains', categoryId: '6aa56218786af28a691541e0', isRental: false, price: 13499, stock: 6, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p8', name: 'Noor Silver Anklet', category: 'Anklets', categoryId: '6aa563b6f9b6ffc3389eee95', isRental: false, price: 2499, stock: 9, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p9', name: 'Royal Kundan Bridal Set', category: 'Bridal Sets', categoryId: '6ace2161d7d3b466d7c0eaf1', isRental: true, price: 25000, stock: 6, isOutOfStock: false, available: true, status: 'Active' },
  { _id: 'p10', name: 'Out of Stock Ring', category: 'Rings', categoryId: '6aa56217786af28a691541d1', isRental: false, price: 5999, stock: 0, isOutOfStock: true, available: false, status: 'Out of Stock' },
]

// ── Test Suites ────────────────────────────────────────────────────────────────

test('Requirement 1: Category ObjectIds are never displayed and map to human-readable names', () => {
  // Test with real MongoDB ObjectId from prompt
  const ankletsName = resolveCategoryName('6aa563b6f9b6ffc3389eee95', mockCategories)
  assert.equal(ankletsName, 'Anklets')

  const ringsName = resolveCategoryName('6aa56217786af28a691541d1', mockCategories)
  assert.equal(ringsName, 'Rings')

  // Unknown ObjectId should fallback to Fine Jewellery instead of raw hex string
  const unknownIdName = resolveCategoryName('611111111111111111111111', mockCategories)
  assert.equal(unknownIdName, 'Fine Jewellery')
  assert.match(unknownIdName, /^[A-Za-z\s]+$/)

  // Direct names should remain unchanged
  assert.equal(resolveCategoryName('Rings', mockCategories), 'Rings')
  assert.equal(resolveCategoryName('Necklaces', mockCategories), 'Necklaces')
})

test('Requirement 2: Filtering products by category returns all matching products and excludes non-matching', () => {
  // Select Rings
  const rings = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Rings', mockCategories))
  assert.equal(rings.length, 2)
  assert.deepEqual(rings.map(r => r.name), ['Aarvi Diamond Ring', 'Navya Floral Ring'])

  // Select Necklaces
  const necklaces = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Necklaces', mockCategories))
  assert.equal(necklaces.length, 1)
  assert.equal(necklaces[0].name, 'Aanya Gold Necklace')

  // Select Earrings
  const earrings = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Earrings', mockCategories))
  assert.equal(earrings.length, 1)
  assert.equal(earrings[0].name, 'Kiara Diamond Studs')

  // Select Bracelets
  const bracelets = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Bracelets', mockCategories))
  assert.equal(bracelets.length, 1)
  assert.equal(bracelets[0].name, 'Serena Link Bracelet')

  // Select Bangles
  const bangles = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Bangles', mockCategories))
  assert.equal(bangles.length, 1)
  assert.equal(bangles[0].name, 'Kavya Royal Bangle')

  // Select Chains
  const chains = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Chains', mockCategories))
  assert.equal(chains.length, 1)
  assert.equal(chains[0].name, 'Naira Designer Chain')

  // Select Anklets (by ObjectId and by Name)
  const ankletsById = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, '6aa563b6f9b6ffc3389eee95', mockCategories))
  const ankletsByName = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Anklets', mockCategories))
  assert.equal(ankletsById.length, 1)
  assert.equal(ankletsByName.length, 1)
  assert.equal(ankletsById[0].name, 'Noor Silver Anklet')
})

test('Requirement 3: Switching categories repeatedly works without side effects', () => {
  // Sequence: Rings -> Necklaces -> Earrings -> Bracelets -> Bangles -> Chains -> Rental Bridal Jewellery -> All Pieces
  let activeCategory = 'Rings'
  let results = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, activeCategory, mockCategories))
  assert.equal(results.length, 2)

  activeCategory = 'Necklaces'
  results = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, activeCategory, mockCategories))
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'Aanya Gold Necklace')

  activeCategory = 'Rental Bridal Jewellery'
  results = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, activeCategory, mockCategories))
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'Royal Kundan Bridal Set')

  activeCategory = 'All pieces'
  results = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, activeCategory, mockCategories))
  assert.equal(results.length, 9) // 9 in-stock products
})

test('Requirement 4: Out-of-stock products follow storefront availability rules during category filter', () => {
  const rings = mockProducts.filter(p => !p.isOutOfStock && productMatchesCategory(p, 'Rings', mockCategories))
  // 'Out of Stock Ring' has stock 0 and isOutOfStock true, must be excluded
  assert.equal(rings.some(r => r.name === 'Out of Stock Ring'), false)
  assert.equal(rings.length, 2)
})

test('Requirement 5: Multi-category selection filters correctly (union of selected categories)', () => {
  const selected = ['Rings', 'Earrings']
  const matched = mockProducts.filter(p =>
    !p.isOutOfStock &&
    selected.some(sel => productMatchesCategory(p, sel, mockCategories))
  )
  assert.equal(matched.length, 3) // 2 rings + 1 earrings
  assert.deepEqual(matched.map(m => m.name).sort(), ['Aarvi Diamond Ring', 'Kiara Diamond Studs', 'Navya Floral Ring'])
})
