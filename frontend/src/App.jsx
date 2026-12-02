import React, { useEffect, useMemo, useState, useRef } from 'react'
import { ArrowRight, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Gem, Heart, Menu, Search, ShoppingBag, Sparkles, Trash2, UserRound, X, Star, BadgeCheck, Eye, EyeOff, Truck, ShieldCheck, Check, Tag, ChevronUp, LogOut, Copy, Bell, Flame, TrendingUp, SlidersHorizontal, RotateCw, AlertCircle } from 'lucide-react'
import ClickAnimation from './ClickAnimation'
import { api, productImageUrl, setToken, errorMessage } from './lib/api'
import { sortCollectionProducts } from './lib/collectionSorting'
import NotificationBell from './components/NotificationBell'
import PromotionalBannerCarousel from './components/PromotionalBannerCarousel'
import './App.css'

const FALLBACK_PRODUCT_IMAGE = 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=900&q=85'
const HOME_PROMO_SLIDES = [
  {
    id: 'promo-1',
    badge: 'VARNIKA EXCLUSIVES',
    headline: 'Jewellery that makes',
    headlineEmphasis: 'every moment radiant.',
    description: 'Discover timeless designs crafted for your special moments.',
    ctaText: 'EXPLORE COLLECTION',
    ctaLink: '#shop',
    image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=1400&q=85',
    imageAlt: 'Brilliant diamond solitaire ring on dark surface',
  },
  {
    id: 'promo-2',
    badge: 'VARNIKA ATELIER',
    headline: 'Pure elegance in',
    headlineEmphasis: 'every delicate detail.',
    description: 'Thoughtful creations, made to mark the little moments and unforgettable celebrations.',
    ctaText: 'DISCOVER PIECES',
    ctaLink: '#shop',
    image: 'https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1400&q=85',
    imageAlt: 'Handcrafted gold jewellery artisan piece',
  },
  {
    id: 'promo-3',
    badge: 'VARNIKA FINE JEWELLERY',
    headline: 'Find your',
    headlineEmphasis: 'forever brilliance.',
    description: 'Thoughtful pieces, made to mark the little moments and the unforgettable ones.',
    ctaText: 'EXPLORE THE COLLECTION',
    ctaLink: '#shop',
    image: 'https://images.unsplash.com/photo-1617038220319-276d3cfab638?auto=format&fit=crop&w=1200&q=90',
    imageAlt: 'Gold jewellery arranged on a warm stone surface',
  },
]

// Global categories store to allow synchronous mapping of category ObjectIds to category names
let globalCategoriesCache = []

export function setGlobalCategories(cats) {
  if (Array.isArray(cats)) {
    globalCategoriesCache = cats
  }
}

export function normalizeCategoryName(name) {
  if (!name) return ''
  return String(name).trim().toLowerCase()
}

export function isRentalCategoryVariation(name) {
  const norm = normalizeCategoryName(name)
  return norm.includes('rental') || norm.includes('bridal') || norm.includes('party wear')
}

// Maps any category ID (e.g. MongoDB ObjectId), object, or name into a clean, human-readable category name
export function resolveCategoryName(catOrId, categoryList = globalCategoriesCache) {
  if (!catOrId || catOrId === 'All pieces' || catOrId === 'all') return 'All pieces'
  if (typeof catOrId === 'object' && catOrId !== null) {
    if (catOrId.name && !/^[0-9a-fA-F]{24}$/.test(String(catOrId.name).trim())) return catOrId.name
    if (catOrId._id) return resolveCategoryName(catOrId._id, categoryList)
  }
  const str = String(catOrId).trim()
  if (!str) return 'All pieces'

  const list = (categoryList && categoryList.length > 0) ? categoryList : globalCategoriesCache

  // 1. Exact or case-insensitive match on name
  const matchedByName = list.find(c => c.name && c.name.toLowerCase() === str.toLowerCase())
  if (matchedByName?.name) return matchedByName.name

  // 2. Exact match on _id or id
  const matchedById = list.find(c => String(c._id) === str || String(c.id) === str)
  if (matchedById?.name) return matchedById.name

  // 3. Rental bridal variation alias: e.g. "Rental Bridal Jewellery" -> "Bridal Sets"
  if (isRentalCategoryVariation(str)) {
    const rentalCat = list.find(c =>
      (c.isRental || c.type === 'rental') &&
      (c.name && (c.name.toLowerCase().includes('bridal') || str.toLowerCase().includes(c.name.toLowerCase())))
    )
    if (rentalCat?.name) return rentalCat.name
  }

  // 4. Plural / Singular match (e.g. "Ring" -> "Rings")
  const norm = normalizeCategoryName(str)
  const matchedFuzzy = list.find(c => {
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

// Maps a raw backend product (from /api/products) into the shape used by the UI.
// Preserves _id so it can be sent as productId when adding to cart.
function toDisplayProduct(product, categoryList = globalCategoriesCache) {
  if (!product) return null;
  // Support both arrays of image objects (newer schema) and single string (older schema)
  const rawImages = Array.isArray(product.images) && product.images.length > 0
    ? product.images
    : (product.image ? [product.image] : []);

  const allImages = rawImages.map(img => typeof img === 'string' ? img : productImageUrl(img)).filter(Boolean);

  if (allImages.length === 0) {
    allImages.push(FALLBACK_PRODUCT_IMAGE);
  }

  const isOutOfStock = Boolean(
    (product.stock !== undefined && product.stock !== null && Number(product.stock) <= 0) ||
    product.status === 'Out of Stock' ||
    product.status === 'Inactive' ||
    product.available === false ||
    product.isAvailable === false
  );

  let rawCatId = '';
  if (typeof product.category === 'object' && product.category !== null) {
    rawCatId = product.category._id ? String(product.category._id) : '';
  } else if (typeof product.category === 'string' && /^[0-9a-fA-F]{24}$/.test(product.category.trim())) {
    rawCatId = product.category.trim();
  }
  if (!rawCatId && product.categoryId) {
    rawCatId = String(product.categoryId);
  }

  const cleanCategoryName = resolveCategoryName(product.category, categoryList);
  const catType = typeof product.category === 'object' ? product.category?.type : '';

  const isRental = Boolean(
    product.isRental ||
    catType === 'rental' ||
    product.category?.type === 'rental' ||
    (cleanCategoryName && (cleanCategoryName.toLowerCase().includes('rental') || cleanCategoryName.toLowerCase().includes('bridal') || cleanCategoryName.toLowerCase().includes('party wear')))
  );

  const rawId = product._id || product.id || (typeof product.product === 'object' ? product.product?._id || product.product?.id : product.productId);
  const resolvedId = (rawId && String(rawId) !== 'undefined' && String(rawId) !== 'null' && String(rawId) !== 'best-sellers') ? String(rawId) : '';

  const rawNumericPrice = typeof product.rawPrice === 'number'
    ? product.rawPrice
    : (typeof product.price === 'number'
      ? product.price
      : Number(String(product.price || '').replace(/[^0-9.]/g, '')) || 0);

  const item = {
    _id: resolvedId,
    name: product.name,
    description: product.description,
    category: cleanCategoryName || 'Uncategorized',
    categoryId: rawCatId,
    price: `₹${Number(rawNumericPrice).toLocaleString('en-IN')}`,
    rawPrice: rawNumericPrice,
    material: product.material,
    weight: product.weight,
    size: product.size,
    stock: product.stock,
    status: isOutOfStock ? 'Out of Stock' : (product.status || 'Active'),
    isOutOfStock,
    isRental,
    tag: isRental ? 'Rental' : undefined,
    image: allImages[0],
    images: allImages,
    createdAt: product.createdAt,
    averageRating: product.averageRating || 0,
    reviewCount: product.reviewCount || 0,
    isFeatured: Boolean(product.isFeatured || product.featured),
    totalSold: product.totalSold,
    salesCount: product.salesCount,
  }
  if (resolvedId) {
    saveProductToCache(item)
  }
  return item
}

const PRODUCT_CACHE_STORAGE_KEY = 'jw_ecom_product_cache'

// Memory cache + localStorage cache for stable product image mapping
const productCache = (() => {
  const map = new Map()
  try {
    const raw = localStorage.getItem(PRODUCT_CACHE_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (typeof parsed === 'object' && parsed !== null) {
        Object.entries(parsed).forEach(([id, data]) => {
          if (id && data) map.set(String(id), data)
        })
      }
    }
  } catch {
    // Local storage not accessible or JSON corrupted
  }
  return map
})()

function saveProductToCache(prod) {
  if (!prod || !prod._id) return
  const id = String(prod._id)
  let imageUrl = null

  if (typeof prod.image === 'string' && prod.image && prod.image !== FALLBACK_PRODUCT_IMAGE) {
    imageUrl = prod.image
  } else if (Array.isArray(prod.images) && prod.images.length > 0) {
    const first = prod.images[0]
    imageUrl = typeof first === 'string' ? first : productImageUrl(first)
  } else if (prod.image) {
    imageUrl = productImageUrl(prod.image)
  }

  const categoryName = typeof prod.category === 'object' && prod.category !== null
    ? prod.category.name
    : (typeof prod.category === 'string' ? prod.category : '')

  const existing = productCache.get(id) || {}
  const updated = {
    image: imageUrl || existing.image || null,
    category: categoryName || existing.category || '',
    name: prod.name || existing.name || '',
    stock: typeof prod.stock === 'number' ? prod.stock : (typeof existing.stock === 'number' ? existing.stock : null),
  }

  productCache.set(id, updated)

  try {
    // Keep up to 200 items in localStorage
    const entries = Array.from(productCache.entries()).slice(-200)
    localStorage.setItem(PRODUCT_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Ignore storage quota or disabled errors
  }
}

function formatStockMessage(stock) {
  const count = typeof stock === 'number' ? Math.max(0, stock) : 0
  if (count <= 0) {
    return 'This item is currently out of stock. Please remove it to continue.'
  }
  return `Only ${count} ${count === 1 ? 'piece is' : 'pieces are'} currently available. Please adjust the quantity to continue.`
}

function sanitizeStockMessage(rawMsg) {
  if (!rawMsg || typeof rawMsg !== 'string') return rawMsg || ''
  const regex = /(?:exceeds available stock|available stock)\s*\((?:available:\s*)?(\d+)\)|(?:insufficient stock.*?available:\s*(\d+))/i
  const match = rawMsg.match(regex)
  if (match) {
    const stockVal = Number(match[1] !== undefined ? match[1] : match[2])
    return formatStockMessage(stockVal)
  }
  return rawMsg
}

function resolveProductImage(prod) {
  if (!prod) return FALLBACK_PRODUCT_IMAGE

  // 1. Direct string on prod.image
  if (typeof prod.image === 'string' && prod.image.trim()) {
    return prod.image
  }

  // 2. Images array on prod.images
  if (Array.isArray(prod.images) && prod.images.length > 0) {
    for (const img of prod.images) {
      const url = typeof img === 'string' ? img : productImageUrl(img)
      if (url && typeof url === 'string' && url.trim()) return url
    }
  }

  // 3. Object on prod.image
  if (prod.image) {
    const url = productImageUrl(prod.image)
    if (url && typeof url === 'string' && url.trim()) return url
  }

  // 4. Stable cache lookup by product ID
  const pid = prod._id || prod.productId
  if (pid) {
    const cached = productCache.get(String(pid))
    if (cached?.image) return cached.image
  }

  return FALLBACK_PRODUCT_IMAGE
}

// Maps a raw backend cart item (from /api/cart response) into the shape used by the UI.
// _id is the cartItem ID used for PUT /api/cart/items/:id and DELETE /api/cart/items/:id.
// productId is the product ID used for POST /api/cart/items.
function toDisplayCartItem(item) {
  const prod = item.product || {}
  const productId = prod._id || item.productId || item._id
  const cached = productId ? productCache.get(String(productId)) : null

  const categoryName = typeof prod.category === 'object' && prod.category !== null
    ? prod.category.name
    : (typeof prod.category === 'string' && prod.category
      ? prod.category
      : (cached?.category || 'Uncategorized'))

  const image = resolveProductImage(prod)
  const rawStock = typeof prod.stock === 'number' ? prod.stock : (cached?.stock ?? null)
  const isOutOfStock = (rawStock !== null && rawStock <= 0) || prod.status === 'Out of Stock' || Boolean(cached?.isOutOfStock)

  const isRental = Boolean(
    prod.isRental ||
    cached?.isRental ||
    item.isRental ||
    (categoryName && (categoryName.trim().toLowerCase() === 'rentals' || categoryName.toLowerCase().includes('rental')))
  )

  return {
    _id: item._id,
    productId,
    name: prod.name ?? cached?.name ?? 'Unknown',
    category: categoryName || 'Uncategorized',
    price: `₹${Number(item.price).toLocaleString('en-IN')}`,
    rawPrice: item.price,
    image,
    quantity: item.quantity,
    stock: rawStock,
    isOutOfStock,
    isRental,
  }
}

const parsePageNumber = (value) => {
  const page = Number(value)
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}



function App() {
  const [routeLocation, setRouteLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }))
  const [listingFilters, setListingFilters] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const available = params.get('available') || ''
    return { minPrice: params.get('minPrice') || '', maxPrice: params.get('maxPrice') || '', material: params.get('material') || '', available: ['true', 'false', 'all'].includes(available) ? available : '', page: parsePageNumber(params.get('page')) }
  })
  const [listingFilterDraft, setListingFilterDraft] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const available = params.get('available') || ''
    return { minPrice: params.get('minPrice') || '', maxPrice: params.get('maxPrice') || '', material: params.get('material') || '', available: ['true', 'false', 'all'].includes(available) ? available : '' }
  })
  const [category, setCategory] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const catParam = params.get('category');
      if (catParam) return decodeURIComponent(catParam);
    } catch { }
    return 'All pieces';
  })
  const [selectedCategories, setSelectedCategories] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const catParam = params.get('category');
      if (catParam && catParam !== 'All pieces' && catParam !== 'all') {
        return [decodeURIComponent(catParam)];
      }
    } catch { }
    return [];
  })
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [selectedCategoriesInFilter, setSelectedCategoriesInFilter] = useState([])
  const [bestSellers, setBestSellers] = useState([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [discoveryTab, setDiscoveryTab] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'best-sellers' || tabParam === 'new-arrivals' || tabParam === 'rental-collection') {
        return tabParam;
      }
      if (window.location.hash === '#best-sellers') return 'best-sellers';
      if (window.location.hash === '#new-arrivals') return 'new-arrivals';
      if (window.location.hash === '#rental-collection') return 'rental-collection';
    } catch { }
    return null;
  })
  const [cartOpen, setCartOpen] = useState(false)
  const [cart, setCart] = useState({ items: [], totalQuantity: 0, totalAmount: 0 })
  const [cartLoading, setCartLoading] = useState(false)
  const [cartError, setCartError] = useState('')
  const [liked, setLiked] = useState([])
  const [paymentMethod, setPaymentMethod] = useState('cod')
  const [onlinePlatform, setOnlinePlatform] = useState('Google Pay')
  const [orderMessage, setOrderMessage] = useState('')
  const [orderSuccess, setOrderSuccess] = useState(null)
  const [orderSuccessToast, setOrderSuccessToast] = useState(null)
  const orderToastTimerRef = useRef(null)
  const isPlacingOrderRef = useRef(false)
  const pendingOrderRef = useRef(null)

  const triggerOrderSuccessNotification = (info) => {
    if (orderToastTimerRef.current) clearTimeout(orderToastTimerRef.current)
    setOrderSuccessToast(info)
    orderToastTimerRef.current = setTimeout(() => {
      setOrderSuccessToast(null)
    }, 8000)
  }


  const [rentalStartDate, setRentalStartDate] = useState('')
  const [rentalEndDate, setRentalEndDate] = useState('')
  const [viewerRentalMessage, setViewerRentalMessage] = useState('')
  const [viewerRentalSuccess, setViewerRentalSuccess] = useState(false)
  const [viewerRentalLoading, setViewerRentalLoading] = useState(false)
  const [viewerRentalConfirmation, setViewerRentalConfirmation] = useState(null)
  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState(null)
  const [couponMessage, setCouponMessage] = useState('')
  const [availableCoupons, setAvailableCoupons] = useState([])
  const [couponsLoading, setCouponsLoading] = useState(false)
  const [showCouponList, setShowCouponList] = useState(true)
  const [couponFetchError, setCouponFetchError] = useState('')
  const [imageViewerProduct, setImageViewerProduct] = useState(null)
  const [viewerMainImage, setViewerMainImage] = useState(null)
  const [productPopupReviews, setProductPopupReviews] = useState([])
  const [productPopupReviewsLoading, setProductPopupReviewsLoading] = useState(false)
  const [productPopupReviewsError, setProductPopupReviewsError] = useState('')
  const [currentReviewIndex, setCurrentReviewIndex] = useState(0)
  const [wishlistOpen, setWishlistOpen] = useState(false)
  const [wishlistMessage, setWishlistMessage] = useState('')
  const [wishlistError, setWishlistError] = useState('')
  const [categories, setCategories] = useState([])
  const [products, setProducts] = useState([])
  const [catalogError, setCatalogError] = useState('')
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [listingResults, setListingResults] = useState(null)
  const [listingTotal, setListingTotal] = useState(0)
  const [listingLoading, setListingLoading] = useState(false)
  const [listingError, setListingError] = useState('')
  const [listingNotFound, setListingNotFound] = useState(false)
  const [sortOption, setSortOption] = useState(() => {
    const sort = new URLSearchParams(window.location.search).get('sort')
    return ['newest', 'price_asc', 'price_desc', 'popular', 'rating'].includes(sort) ? sort : 'price_asc'
  })

  const isDedicatedListing = routeLocation.pathname === '/search' || routeLocation.pathname.startsWith('/category/')
  const writeRoute = (pathname, search = '', replace = false) => {
    const nextUrl = `${pathname}${search}`
    const currentUrl = `${window.location.pathname}${window.location.search}`
    if (nextUrl !== currentUrl) {
      const method = replace ? 'replaceState' : 'pushState'
      window.history[method]({}, '', nextUrl)
    }
    setRouteLocation({ pathname, search })
  }

  useEffect(() => {
    if (!isDedicatedListing) {
      setListingResults(null)
      setListingNotFound(false)
      return
    }
    if (!categories.length) {
      setListingResults([])
      if (catalogError) {
        setListingLoading(false)
        setListingError(catalogError)
      } else {
        setListingLoading(true)
      }
      return
    }
    const query = new URLSearchParams(routeLocation.search).get('q') || ''
    if (routeLocation.pathname === '/search' && !query.trim()) {
      setListingResults([])
      setListingTotal(0)
      setListingLoading(false)
      setListingError('')
      setListingNotFound(false)
      return
    }
    const params = new URLSearchParams()
    params.set('type', 'product'); params.set('page', String(listingFilters.page || 1)); params.set('limit', '20')
    params.set('sort', sortOption)
    if (routeLocation.pathname === '/search') {
      params.set('search', query)
    } else {
      const slug = routeLocation.pathname.split('/')[2]
      const cat = categories.find(c => c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === slug)
      if (!cat?._id) {
        setListingResults([])
        setListingTotal(0)
        setListingLoading(false)
        setListingError('')
        setListingNotFound(true)
        return
      }
      params.set('category', cat._id)
    }
    if (listingFilters.minPrice) params.set('minPrice', listingFilters.minPrice)
    if (listingFilters.maxPrice) params.set('maxPrice', listingFilters.maxPrice)
    if (listingFilters.material) params.set('material', listingFilters.material)
    if (listingFilters.available === 'all') {
      params.delete('available')
    } else {
      params.set('available', listingFilters.available || 'true')
      if (listingFilters.available !== 'false') params.set('status', 'Active')
    }
    let cancelled = false
    setListingNotFound(false)
    setListingLoading(true); setListingError('')
    api.get(`/products?${params.toString()}`).then(response => {
      if (cancelled) return
      const raw = Array.isArray(response) ? response : (response?.products || [])
      setListingResults(raw.map(p => toDisplayProduct(p, categories)))
      const total = Array.isArray(response) ? response.length : Number(response?.total || 0)
      setListingTotal(total)
      const pages = Array.isArray(response) ? 1 : Number(response?.pages || 0)
      if (listingFilters.page > Math.max(1, pages)) {
        const safePage = Math.max(1, pages)
        setListingFilters(prev => ({ ...prev, page: safePage }))
        const nextParams = new URLSearchParams(window.location.search)
        if (safePage > 1) nextParams.set('page', String(safePage))
        else nextParams.delete('page')
        const nextSearch = nextParams.toString() ? `?${nextParams.toString()}` : ''
        window.history.replaceState({}, '', `${routeLocation.pathname}${nextSearch}`)
        setRouteLocation({ pathname: routeLocation.pathname, search: nextSearch })
      }
    }).catch(err => { if (!cancelled) { setListingError(errorMessage(err)); setListingResults([]); setListingTotal(0) } })
      .finally(() => { if (!cancelled) setListingLoading(false) })
    return () => { cancelled = true }
  }, [isDedicatedListing, routeLocation.pathname, routeLocation.search, categories, listingFilters, sortOption, catalogError])

  const updateListingFilter = (patch, replace = false) => {
    const nextSort = patch.sort || sortOption
    const { sort: _sort, ...filterPatch } = patch
    const next = { ...listingFilters, ...filterPatch, page: filterPatch.page ?? 1 }
    setSortOption(nextSort)
    setListingFilters(next)
    setListingFilterDraft({ minPrice: next.minPrice, maxPrice: next.maxPrice, material: next.material, available: next.available })
    const params = new URLSearchParams(routeLocation.search)
    Object.entries(next).forEach(([key, value]) => {
      if (key === 'page' && Number(value) <= 1) params.delete(key)
      else if (value) params.set(key, String(value))
      else params.delete(key)
    })
    params.set('sort', nextSort)
    if (routeLocation.pathname === '/search' && new URLSearchParams(routeLocation.search).has('q')) {
      params.set('q', new URLSearchParams(routeLocation.search).get('q'))
    }
    const nextSearch = params.toString() ? `?${params.toString()}` : ''
    writeRoute(routeLocation.pathname, nextSearch, replace)
  }

  const [activeReviewIndex, setActiveReviewIndex] = useState(0)
  const [writeReviewOpen, setWriteReviewOpen] = useState(false)
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '', productId: '', reviewId: null })
  const [reviewHoverRating, setReviewHoverRating] = useState(0)
  const [reviewSubmitMessage, setReviewSubmitMessage] = useState('')
  const [reviewSubmitting, setReviewSubmitting] = useState(false)
  const [reviewRefreshTrigger, setReviewRefreshTrigger] = useState(0)

  const [inlineReviewAlert, setInlineReviewAlert] = useState(false)
  const [reviewEligibilityMessage, setReviewEligibilityMessage] = useState('')
  const [reviewCheckingEligibility, setReviewCheckingEligibility] = useState(false)
  const showInlineAlert = () => {
    setInlineReviewAlert(true)
    setTimeout(() => {
      setInlineReviewAlert(false)
    }, 3000)
  }
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem('jw_ecom_user')
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })
  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', referralCode: '' })
  const [confirmPassword, setConfirmPassword] = useState('')
  const [confirmPasswordError, setConfirmPasswordError] = useState('')
  const [authError, setAuthError] = useState('')
  const [nameError, setNameError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [addressForm, setAddressForm] = useState({ street: '', city: '', state: '', pincode: '', phone: '' })
  const [addressErrors, setAddressErrors] = useState({ street: '', city: '', state: '', pincode: '', phone: '' })

  const [showChangePassword, setShowChangePassword] = useState(false)
  const [showRegisterInProfile, setShowRegisterInProfile] = useState(false)
  const [cpForm, setCpForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [cpFieldErrors, setCpFieldErrors] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [cpShowCurrent, setCpShowCurrent] = useState(false)
  const [cpShowNew, setCpShowNew] = useState(false)
  const [cpShowConfirm, setCpShowConfirm] = useState(false)
  const [cpMessage, setCpMessage] = useState('')
  const [cpError, setCpError] = useState('')
  const [cpLoading, setCpLoading] = useState(false)

  const resetCpState = () => {
    setCpForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setCpFieldErrors({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setCpError('')
    setCpMessage('')
    setCpShowCurrent(false)
    setCpShowNew(false)
    setCpShowConfirm(false)
  }

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null)
      setCart({ items: [], totalQuantity: 0, totalAmount: 0 })
      setOrderSuccess(null)
      pendingOrderRef.current = null
      isPlacingOrderRef.current = false
    }
    window.addEventListener('auth:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [])

  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search)
      const refCode = urlParams.get('ref')
      if (refCode && !user) {
        setAuthForm(prev => ({ ...prev, referralCode: refCode.trim() }))
        setAuthMode('register')
        setLoginOpen(true)
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, [user])

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && loginOpen && !user) {
        setLoginOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [loginOpen, user])

  // New States for Profile, Orders, and Search
  const productGridRef = useRef(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchError, setSearchError] = useState('')
  const [pendingScroll, setPendingScroll] = useState(false)
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const searchContainerRef = useRef(null)
  const searchInputRef = useRef(null)
  const autocompleteRequestIdRef = useRef(0)

  // Helpers for category variation matching and normalization
  const normalizeCategoryName = (name) => {
    if (!name) return ''
    return String(name).trim().toLowerCase()
  }

  const isRentalCategoryVariation = (name) => {
    const norm = normalizeCategoryName(name)
    return norm.includes('rental') || norm.includes('bridal') || norm.includes('party wear')
  }

  const findCategoryMatch = (categoryList, targetCategory, isRentalScope = false) => {
    if (!targetCategory || targetCategory === 'All pieces') return null
    const targetNorm = normalizeCategoryName(targetCategory)

    // 1. If searching within rental scope, match ONLY rental category
    if (isRentalScope) {
      let rentalMatch = categoryList.find(c =>
        c._id !== 'all' &&
        (c.type === 'rental' || c.isRental || isRentalCategoryVariation(c.name)) &&
        normalizeCategoryName(c.name) === targetNorm
      )
      if (rentalMatch) return rentalMatch

      rentalMatch = categoryList.find(c => {
        if (!c.name || c._id === 'all') return false
        if (c.type !== 'rental' && !c.isRental && !isRentalCategoryVariation(c.name)) return false
        const cNorm = normalizeCategoryName(c.name)
        return (
          cNorm === targetNorm ||
          cNorm === targetNorm + 's' ||
          cNorm + 's' === targetNorm ||
          (targetNorm.length > 3 && cNorm.startsWith(targetNorm)) ||
          (cNorm.length > 3 && targetNorm.startsWith(cNorm))
        )
      })
      if (rentalMatch) return rentalMatch
      return null
    }

    // 2. Non-rental scope: match ONLY non-rental categories
    let purchaseMatch = categoryList.find(c =>
      c._id !== 'all' &&
      c.type !== 'rental' &&
      !c.isRental &&
      !isRentalCategoryVariation(c.name) &&
      normalizeCategoryName(c.name) === targetNorm
    )
    if (purchaseMatch) return purchaseMatch

    purchaseMatch = categoryList.find(c => {
      if (!c.name || c._id === 'all') return false
      if (c.type === 'rental' || c.isRental || isRentalCategoryVariation(c.name)) return false
      const cNorm = normalizeCategoryName(c.name)
      return (
        cNorm === targetNorm ||
        cNorm === targetNorm + 's' ||
        cNorm + 's' === targetNorm ||
        (targetNorm.length > 3 && cNorm.startsWith(targetNorm)) ||
        (cNorm.length > 3 && targetNorm.startsWith(cNorm))
      )
    })
    if (purchaseMatch) return purchaseMatch

    return null
  }

  const productMatchesCategory = (p, selCat) => {
    if (!selCat || selCat === 'All pieces' || selCat === 'all') return true

    const selStr = String(selCat).trim()
    const matchedCategory = categories.find(c =>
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
      const pCatObj = categories.find(c => String(c._id) === pId || String(c.id) === pId)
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

  const handleSelectCategory = (catName) => {
    autocompleteRequestIdRef.current += 1
    setSearchLoading(false)
    const selected = resolveCategoryName(catName, categories)
    if (!catName || selected === 'All pieces' || selected.toLowerCase() === 'all') {
      handleResetToAllPieces()
      return
    }
    const categoryDoc = categories.find(item => item.name === selected || String(item._id) === String(catName))
    if (!categoryDoc) return
    const cleanName = categoryDoc.name
    setSelectedCategories([cleanName])
    setSelectedCategoriesInFilter([cleanName])
    setCategory(cleanName)
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setSearchError('')
    setSearchOpen(false)
    setDiscoveryTab(null)
    setPendingScroll(true)
    const slug = cleanName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    writeRoute(`/category/${slug}`, '')
    const resetFilters = { minPrice: '', maxPrice: '', material: '', available: '', page: 1 }
    setListingFilters(resetFilters)
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
  }

  const handleResetToAllPieces = () => {
    setSelectedCategories([])
    setSelectedCategoriesInFilter([])
    setCategory('All pieces')
    setDiscoveryTab(null)
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setSearchError('')
    setSearchOpen(false)
    writeRoute('/', '')
    const resetFilters = { minPrice: '', maxPrice: '', material: '', available: '', page: 1 }
    setListingFilters(resetFilters)
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
    setPendingScroll(true)
    if (productGridRef.current) {
      productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const shopEl = document.getElementById('shop')
      if (shopEl) shopEl.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleNavigateToSection = (sectionId) => {
    setMenuOpen(false)
    handleResetToAllPieces()
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }))
  }

  const handleExploreRentals = (e) => {
    if (e) e.stopPropagation?.()
    setSelectedCategories([])
    setSelectedCategoriesInFilter([])
    setCategory('All pieces')
    setDiscoveryTab('rental-collection')
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setSearchError('')
    setSearchOpen(false)
    writeRoute('/', '')
    setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
    setPendingScroll(true)
    if (productGridRef.current) {
      productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const shopEl = document.getElementById('shop')
      if (shopEl) shopEl.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleSelectDiscoveryTab = (tab) => {
    writeRoute('/', '')
    setSelectedCategories([])
    setSelectedCategoriesInFilter([])
    setCategory('All pieces')
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
    setDiscoveryTab(tab)
    closeImageViewer()
    setMenuOpen(false)
  }

  const regularCategories = useMemo(() => {
    return categories.filter(c =>
      c._id !== 'all' &&
      c.name !== 'All pieces' &&
      !c.isRental &&
      c.type !== 'rental' &&
      !isRentalCategoryVariation(c.name)
    )
  }, [categories])

  const autocompleteCategorySuggestions = useMemo(() => {
    const query = searchInput.trim().toLowerCase()
    if (!query) return []
    return regularCategories
      .filter(cat => cat.name.toLowerCase().includes(query))
      .slice(0, 4)
  }, [regularCategories, searchInput])

  const rentalCategories = useMemo(() => {
    return categories.filter(c =>
      c._id !== 'all' &&
      c.name !== 'All pieces' &&
      (c.isRental || c.type === 'rental' || isRentalCategoryVariation(c.name))
    )
  }, [categories])

  const isCurrentCategoryRental = useMemo(() => {
    if (discoveryTab === 'rental-collection') return true
    if (selectedCategories.length > 0) {
      return selectedCategories.some(single => {
        if (!single) return false
        const str = String(single).trim()
        if (str.toLowerCase() === 'rentals' || isRentalCategoryVariation(str)) return true
        const match = categories.find(c =>
          String(c._id) === str ||
          String(c.id) === str ||
          c.name?.toLowerCase() === str.toLowerCase()
        )
        return Boolean(match?.isRental || match?.type === 'rental' || isRentalCategoryVariation(match?.name))
      })
    }
    if (category && (category.toLowerCase() === 'rentals' || isRentalCategoryVariation(category))) return true
    const catMatch = categories.find(c =>
      String(c._id) === String(category) ||
      c.name?.toLowerCase() === String(category).toLowerCase()
    )
    return Boolean(catMatch?.isRental || catMatch?.type === 'rental' || isRentalCategoryVariation(catMatch?.name))
  }, [category, selectedCategories, discoveryTab, categories])

  const handleOpenFilter = () => {
    setSelectedCategoriesInFilter([...selectedCategories])
    setFilterDrawerOpen(true)
  }

  const handleCloseFilter = () => {
    setFilterDrawerOpen(false)
  }

  const handleApplyFilter = (e) => {
    if (e) {
      e.preventDefault?.()
      e.stopPropagation?.()
    }
    const newSelected = selectedCategoriesInFilter.map(key => resolveCategoryName(key, categories))
    const singleCategory = newSelected.length === 1
      ? categories.find(item => item.name === newSelected[0])
      : null
    const rentalMode = newSelected.some(name => {
      const matched = categories.find(item => item.name === name)
      return Boolean(matched?.isRental || matched?.type === 'rental' || isRentalCategoryVariation(name))
    })
    if (singleCategory && singleCategory.type !== 'rental' && !singleCategory.isRental) {
      handleSelectCategory(newSelected[0])
    } else {
      setSelectedCategories(newSelected)
      setSelectedCategoriesInFilter(newSelected)
      setCategory(newSelected.length ? newSelected.join(', ') : 'All pieces')
      writeRoute('/', '')
      setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
      setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    }
    setDiscoveryTab(rentalMode ? 'rental-collection' : null)
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setSearchOpen(false)
    closeImageViewer()
    setFilterDrawerOpen(false)
    if (productGridRef.current) {
      productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const shopEl = document.getElementById('shop')
      if (shopEl) shopEl.scrollIntoView({ behavior: 'smooth' })
    }
  }

  const handleResetFilter = (e) => {
    if (e) {
      e.preventDefault?.()
      e.stopPropagation?.()
    }
    setSelectedCategoriesInFilter([])
    setSelectedCategories([])
    setCategory('All pieces')
    setDiscoveryTab(null)
    setSearchQuery('')
    setSearchInput('')
    setSearchResults([])
    setSearchOpen(false)
    setFilterDrawerOpen(false)
    writeRoute('/', '')
    setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
    if (productGridRef.current) {
      productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const shopEl = document.getElementById('shop')
      if (shopEl) shopEl.scrollIntoView({ behavior: 'smooth' })
    }
  }


  useEffect(() => {
    if (!filterDrawerOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setFilterDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [filterDrawerOpen])

  const handleCloseSearch = () => {
    autocompleteRequestIdRef.current += 1
    setSearchOpen(false)
    setSearchResults([])
    setSearchError('')
    setSearchLoading(false)
  }

  const handleClearSearch = () => {
    setSearchInput('')
    setSearchQuery('')
    setSearchResults([])
    setSearchError('')
    setSearchOpen(false)
    autocompleteRequestIdRef.current += 1
    setSearchLoading(false)
    if (window.location.pathname === '/search') {
      writeRoute('/', '')
      setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
      setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
      setSortOption('price_asc')
    }
  }

  const executeSearch = (rawQuery) => {
    const query = (rawQuery !== undefined ? rawQuery : searchInput).trim()
    if (!query) {
      handleClearSearch()
      return
    }
    autocompleteRequestIdRef.current += 1
    setSearchInput(query)
    setSearchQuery(query)
    setSearchOpen(false)
    setSearchResults([])
    setSearchError('')
    setSearchLoading(false)
    setSelectedCategories([])
    setSelectedCategoriesInFilter([])
    setCategory('All pieces')
    setDiscoveryTab(null)
    const nextSearch = `?q=${encodeURIComponent(query)}`
    writeRoute('/search', nextSearch)
    setListingFilters({ minPrice: '', maxPrice: '', material: '', available: '', page: 1 })
    setListingFilterDraft({ minPrice: '', maxPrice: '', material: '', available: '' })
    setSortOption('price_asc')
    closeImageViewer()
    if (productGridRef.current) {
      productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const shopEl = document.getElementById('shop')
      if (shopEl) shopEl.scrollIntoView({ behavior: 'smooth' })
    }
  }

  useEffect(() => {
    const restoreRoute = () => {
      const path = window.location.pathname
      const params = new URLSearchParams(window.location.search)
      let routeSearch = window.location.search
      const allowedSorts = ['newest', 'price_asc', 'price_desc', 'popular', 'rating']
      if (params.has('sort') && !allowedSorts.includes(params.get('sort'))) params.delete('sort')
      if (params.has('available') && !['true', 'false', 'all'].includes(params.get('available'))) params.delete('available')
      const rawPage = params.get('page')
      if (params.has('page') && (!/^[1-9]\d*$/.test(rawPage || '') || parsePageNumber(rawPage) !== Number(rawPage))) params.delete('page')
      routeSearch = params.toString() ? `?${params.toString()}` : ''
      if (routeSearch !== window.location.search) window.history.replaceState({}, '', `${path}${routeSearch}`)
      setRouteLocation({ pathname: path, search: routeSearch })
      setSortOption(allowedSorts.includes(params.get('sort')) ? params.get('sort') : 'price_asc')
      const restoredFilters = { minPrice: params.get('minPrice') || '', maxPrice: params.get('maxPrice') || '', material: params.get('material') || '', available: ['true', 'false', 'all'].includes(params.get('available')) ? params.get('available') : '', page: parsePageNumber(params.get('page')) }
      setListingFilters(prev => Object.keys(restoredFilters).every(key => prev[key] === restoredFilters[key]) ? prev : restoredFilters)
      const restoredDraft = { minPrice: restoredFilters.minPrice, maxPrice: restoredFilters.maxPrice, material: restoredFilters.material, available: restoredFilters.available }
      setListingFilterDraft(prev => Object.keys(restoredDraft).every(key => prev[key] === restoredDraft[key]) ? prev : restoredDraft)
      if (path === '/search') {
        const q = params.get('q') || ''
        setSearchQuery(q); setSearchInput(q); setSelectedCategories([]); setCategory('All pieces')
      } else if (path.startsWith('/category/')) {
        const slug = path.split('/')[2]
        const match = categories.find(c => c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === slug)
        setSearchQuery(''); setSearchInput('')
        if (match) { setCategory(match.name); setSelectedCategories([match.name]); setSelectedCategoriesInFilter([match.name]) }
        else { setCategory(slug || 'Unknown category'); setSelectedCategories([]); setSelectedCategoriesInFilter([]) }
      } else {
        setSearchQuery(''); setSearchInput(''); setSelectedCategories([]); setCategory('All pieces')
      }
    }
    window.addEventListener('popstate', restoreRoute)
    restoreRoute()
    return () => window.removeEventListener('popstate', restoreRoute)
  }, [categories])

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      handleCloseSearch()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      executeSearch()
    }
  }

  useEffect(() => {
    const handleDocumentClick = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        if (searchOpen) {
          handleCloseSearch()
        }
      }
    }

    const handleDocumentKeyDown = (e) => {
      if (e.key === 'Escape' && searchOpen) {
        handleCloseSearch()
      }
    }

    if (searchOpen) {
      document.addEventListener('mousedown', handleDocumentClick)
      document.addEventListener('keydown', handleDocumentKeyDown)
    }

    return () => {
      document.removeEventListener('mousedown', handleDocumentClick)
      document.removeEventListener('keydown', handleDocumentKeyDown)
    }
  }, [searchOpen])

  useEffect(() => {
    const query = searchInput.trim()
    const requestId = ++autocompleteRequestIdRef.current
    if (!searchOpen || !query) {
      setSearchResults([])
      setSearchError('')
      setSearchLoading(false)
      return
    }
    const timer = setTimeout(() => {
      setSearchLoading(true)
      const params = new URLSearchParams({ type: 'all', search: query, page: '1', limit: '6', sort: 'popular', available: 'true' })
      api.get(`/products?${params.toString()}`)
        .then(data => {
          if (requestId !== autocompleteRequestIdRef.current) return
          const rawList = Array.isArray(data) ? data : (data.products || [])
          setSearchResults(rawList.map(product => toDisplayProduct(product, categories)))
          setSearchError('')
        })
        .catch(err => {
          if (requestId !== autocompleteRequestIdRef.current) return
          setSearchResults([])
          setSearchError(errorMessage(err))
        })
        .finally(() => {
          if (requestId === autocompleteRequestIdRef.current) setSearchLoading(false)
        })
    }, 300)
    return () => {
      clearTimeout(timer)
      if (requestId === autocompleteRequestIdRef.current) autocompleteRequestIdRef.current += 1
    }
  }, [searchInput, searchOpen, categories])

  useEffect(() => {
    autocompleteRequestIdRef.current += 1
    setSearchOpen(false)
    setSearchResults([])
    setSearchError('')
    setSearchLoading(false)
  }, [routeLocation.pathname, routeLocation.search])

  useEffect(() => {
    if (pendingScroll && !catalogLoading && productGridRef.current) {
      requestAnimationFrame(() => {
        productGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
        setPendingScroll(false)
      })
    }
  }, [products, pendingScroll, catalogLoading])

  const [profileTab, setProfileTab] = useState('profile')
  const [profileData, setProfileData] = useState({ name: '', email: '', phone: '', address: { street: '', city: '', state: '', pincode: '' }, rewardPoints: 0, referralCode: '' })
  const [profileMessage, setProfileMessage] = useState('')
  const [isEditingPhone, setIsEditingPhone] = useState(false)
  const [editPhoneValue, setEditPhoneValue] = useState('')
  const [phoneSaveLoading, setPhoneSaveLoading] = useState(false)
  const [phoneSaveError, setPhoneSaveError] = useState('')
  const [myOrders, setMyOrders] = useState([])
  const [orderSearchQuery, setOrderSearchQuery] = useState('')
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [expandedOrders, setExpandedOrders] = useState([])

  const filteredOrders = useMemo(() => {
    const q = (orderSearchQuery || '').trim().toLowerCase()
    if (!q) return myOrders

    // Prepare regex for product name word boundary / phrase matching:
    // 1. Escaped full query for exact phrase match with boundary: e.g. "pearl earring" or "ring"
    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Supports matching singular/plural trailing 's' gracefully (e.g. "rings" -> "ring", "ring" -> "rings")
    const baseTerm = escapedQ.endsWith('s') ? escapedQ.slice(0, -1) : escapedQ
    const productWordRegex = new RegExp(`\\b(${escapedQ}|${baseTerm})\\b`, 'i')

    const matchesProductName = (name) => {
      if (!name) return false
      const nameStr = String(name).toLowerCase()
      // Direct word-boundary match (e.g. \b(ring)\b matches "Ring" or "Gold Ring", but NOT "Earring")
      if (productWordRegex.test(nameStr)) return true

      // If user typed multiple words (e.g. "pearl earring", "diamond necklace"), also check phrase match
      const words = q.split(/\s+/).filter(Boolean)
      if (words.length > 1) {
        // Every word entered should match as a whole word in the product name
        const allWordsMatch = words.every(w => {
          const escW = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const baseW = escW.endsWith('s') ? escW.slice(0, -1) : escW
          const wordRegex = new RegExp(`\\b(${escW}|${baseW})\\b`, 'i')
          return wordRegex.test(nameStr)
        })
        if (allWordsMatch) return true
      }

      return false
    }

    return myOrders.filter(order => {
      // 1. Order ID (full or partial, stripped of leading '#' or case insensitive)
      const rawId = (order._id || '').toLowerCase()
      const formattedShortId = order._id ? `#${order._id.slice(-8).toLowerCase()}` : ''
      const cleanQ = q.startsWith('#') ? q.slice(1) : q
      if (rawId.includes(cleanQ) || formattedShortId.includes(q)) return true

      // 2. Order Status (case-insensitive substring or phrase, e.g. "Delivered", "Order Placed", "Cancel")
      const status = (order.type === 'rental' ? order.status : order.orderStatus) || ''
      if (status.toLowerCase().includes(q)) return true

      // 3. Product Names (word-boundary / phrase matching)
      if (order.type === 'rental') {
        if (matchesProductName(order.productId?.name)) return true
      } else if (Array.isArray(order.items)) {
        const hasMatchedProduct = order.items.some(item => matchesProductName(item.productName))
        if (hasMatchedProduct) return true
      }

      // 4. Order Dates (formatted and raw)
      const dateSources = [order.createdAt, order.startDate, order.endDate].filter(Boolean)
      for (const d of dateSources) {
        try {
          const dateObj = new Date(d)
          if (!isNaN(dateObj.getTime())) {
            const dateStrIN = dateObj.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' }).toLowerCase()
            const dateStrGB = dateObj.toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' }).toLowerCase()
            const fullDateStr = dateObj.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).toLowerCase()
            const isoStr = dateObj.toISOString().toLowerCase()
            if (dateStrIN.includes(q) || dateStrGB.includes(q) || fullDateStr.includes(q) || isoStr.includes(q)) {
              return true
            }
          }
        } catch {
          // Ignore date parse errors safely
        }
      }

      return false
    })
  }, [myOrders, orderSearchQuery])
  const [confirmCancelOrder, setConfirmCancelOrder] = useState(null)
  const [cancellingOrderId, setCancellingOrderId] = useState(null)
  const [cancelSuccessMessage, setCancelSuccessMessage] = useState('')
  const [cancelErrorMessage, setCancelErrorMessage] = useState('')
  const [highlightedOrderId, setHighlightedOrderId] = useState(null)
  const [feedbackToast, setFeedbackToast] = useState(null)
  const feedbackToastTimerRef = useRef(null)

  const showFeedbackToast = (message) => {
    if (feedbackToastTimerRef.current) clearTimeout(feedbackToastTimerRef.current)
    setFeedbackToast(message)
    feedbackToastTimerRef.current = setTimeout(() => {
      setFeedbackToast(null)
    }, 5000)
  }

  const handleNotificationNavigate = (notification) => {
    if (!notification) return

    const title = (notification.title || '').toLowerCase()
    const message = (notification.message || '').toLowerCase()
    const rawText = `${notification.title || ''} ${notification.message || ''}`

    // 1. Check for product reference in message or title
    let matchedProduct = null
    if (products && products.length > 0) {
      // Check by product ID
      const objectIdMatch = rawText.match(/\b([a-f\d]{24})\b/i)
      if (objectIdMatch) {
        matchedProduct = products.find(p => String(p._id) === objectIdMatch[1])
      }
      // Check by product name if title/message refers to a product
      if (!matchedProduct && (title.includes('product') || title.includes('stock') || title.includes('review') || message.includes('product') || message.includes('stock'))) {
        matchedProduct = products.find(p => p.name && rawText.toLowerCase().includes(p.name.toLowerCase()))
      }
    }

    if (matchedProduct) {
      // Open the relevant product details in the viewer
      openImageViewer(matchedProduct)
      return
    }

    // 2. Check for order, rental, cancellation, or payment reference
    const isOrderRelated =
      title.includes('order') ||
      title.includes('payment') ||
      title.includes('rental') ||
      title.includes('cancel') ||
      title.includes('shipped') ||
      title.includes('deliver') ||
      message.includes('order') ||
      message.includes('payment') ||
      message.includes('rental') ||
      message.includes('cancel')

    if (isOrderRelated) {
      // Extract specific Order ID or Rental ID if present (e.g., #6acd26... or 24-hex char)
      const idMatch = rawText.match(/#([a-f\d]{24})/i) || rawText.match(/\b([a-f\d]{24})\b/i)
      const targetId = idMatch ? idMatch[1] : null

      // Switch tab and open profile
      setProfileTab('orders')
      setLoginOpen(true)

      if (targetId) {
        setExpandedOrders(prev => prev.includes(targetId) ? prev : [...prev, targetId])
        setHighlightedOrderId(targetId)

        // Scroll into view and clear highlight after animation
        setTimeout(() => {
          const el = document.getElementById(`order-card-${targetId}`)
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }, 250)

        setTimeout(() => {
          setHighlightedOrderId(null)
        }, 3500)
      }
      return
    }

    // 3. Check for referral reward or points reference
    if (title.includes('referral') || message.includes('referral') || title.includes('reward') || message.includes('point')) {
      setProfileTab('refer')
      setLoginOpen(true)
      return
    }

    // 4. Default fallback: Open profile or show feedback message
    if (user) {
      setProfileTab('orders')
      setLoginOpen(true)
    } else {
      showFeedbackToast(notification.title ? `${notification.title}: ${notification.message}` : notification.message)
    }
  }

  const refreshMyOrders = () => {
    if (!user) return
    setOrdersLoading(true)
    Promise.all([
      api.get('/orders').catch(() => ({ orders: [] })),
      api.get('/rentals/my').catch(() => ({ rentals: [] }))
    ]).then(([ordersData, rentalsData]) => {
      const unified = [
        ...(ordersData.orders || []).map(o => ({ ...o, type: 'purchase' })),
        ...(rentalsData.rentals || []).map(r => ({ ...r, type: 'rental' }))
      ]
      unified.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      setMyOrders(unified)
    }).finally(() => setOrdersLoading(false))
  }

  const canCancelOrder = (order) => {
    if (!order || order.type === 'rental') return false
    return ['Order Placed', 'Confirmed'].includes(order.orderStatus)
  }

  const handleCancelOrder = async () => {
    if (!confirmCancelOrder || cancellingOrderId) return
    const orderId = confirmCancelOrder._id
    setCancellingOrderId(orderId)
    setCancelErrorMessage('')
    setCancelSuccessMessage('')
    try {
      const data = await api.patch(`/orders/${orderId}/cancel`, {
        reason: 'Cancelled by customer'
      })
      setCancelSuccessMessage(data?.message || 'Order cancelled successfully.')
      refreshMyOrders()
      setTimeout(() => {
        setConfirmCancelOrder(null)
        setCancelSuccessMessage('')
      }, 1500)
    } catch (err) {
      setCancelErrorMessage(errorMessage(err))
    } finally {
      setCancellingOrderId(null)
    }
  }

  useEffect(() => {
    if (user) {
      setProfileMessage('')
      api.get('/customer/profile').then(data => {
        if (data) {
          setProfileData(prev => ({
            ...prev,
            name: data.name || prev.name || '',
            email: data.email || prev.email || '',
            phone: data.phone || prev.phone || '',
            address: data.address || prev.address || { street: '', city: '', state: '', pincode: '' },
            rewardPoints: data.rewardPoints !== undefined ? data.rewardPoints : (prev.rewardPoints || 0),
            referralCode: data.referralCode || prev.referralCode || ''
          }))
        }
      }).catch(console.error)
    }
  }, [loginOpen, user, profileTab])

  useEffect(() => {
    if (user) {
      setOrdersLoading(true)
      Promise.all([
        api.get('/orders').catch(() => ({ orders: [] })),
        api.get('/rentals/my').catch(() => ({ rentals: [] }))
      ]).then(([ordersData, rentalsData]) => {
        const unified = [
          ...(ordersData.orders || []).map(o => ({ ...o, type: 'purchase' })),
          ...(rentalsData.rentals || []).map(r => ({ ...r, type: 'rental' }))
        ]
        unified.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        setMyOrders(unified)
      }).finally(() => setOrdersLoading(false))
    } else {
      setMyOrders([])
    }
  }, [user, loginOpen])

  const handleProfileUpdate = async (e) => {
    e.preventDefault()
    setProfileMessage('Saving...')
    try {
      const updatedUser = await api.put('/customer/profile', profileData)
      persistUser(updatedUser)
      setProfileMessage('Profile updated successfully!')
    } catch (err) {
      setProfileMessage(errorMessage(err))
    }
  }

  const getProductPrice = (p) => {
    if (typeof p.rawPrice === 'number' && !isNaN(p.rawPrice)) return p.rawPrice;
    if (typeof p.price === 'number' && !isNaN(p.price)) return p.price;
    const parsed = Number(String(p.price || '').replace(/[^0-9.]/g, ''));
    return isNaN(parsed) ? 0 : parsed;
  };

  // 1. Base pool: products (or verified best sellers aggregation when on best-sellers discovery tab)
  const basePool = isDedicatedListing && listingResults !== null ? listingResults : (discoveryTab === 'best-sellers' ? bestSellers : products);
  let visibleProducts = basePool.filter(p =>
    isDedicatedListing
      ? (listingFilters.available === 'all' || listingFilters.available === 'false' || (!p.isOutOfStock &&
        (p.stock === undefined || Number(p.stock) > 0) &&
        p.status !== 'Out of Stock' &&
        p.status !== 'Inactive' &&
        p.available !== false))
      : (!p.isOutOfStock &&
    (p.stock === undefined || Number(p.stock) > 0) &&
    p.status !== 'Out of Stock' &&
    p.status !== 'Inactive' &&
    p.available !== false)
  );

  // 2. Search query filter: strictly matches product name and category (no description or material)
  if (searchQuery && !isDedicatedListing) {
    const term = searchQuery.trim();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const baseTerm = escaped.endsWith('s') ? escaped.slice(0, -1) : escaped;
    const regex = new RegExp(`\\b(${escaped}|${baseTerm})`, 'i');
    visibleProducts = visibleProducts.filter(p => {
      const catName = typeof p.category === 'string' ? p.category : (p.category?.name || '');
      return regex.test(p.name || '') || regex.test(catName);
    });
  }

  // 3. Category filter (supports single or multiple category selections)
  if (!isDedicatedListing && !searchQuery && selectedCategories.length > 0) {
    visibleProducts = visibleProducts.filter(p => {
      return selectedCategories.some(selCat => productMatchesCategory(p, selCat));
    });
  }

  if (discoveryTab === 'new-arrivals') {
    visibleProducts = visibleProducts.filter(p => {
      const catName = typeof p.category === 'string' ? p.category : (p.category?.name || '');
      return !p.isRental && !isRentalCategoryVariation(catName) && catName.toLowerCase() !== 'rentals';
    });
    visibleProducts = [...visibleProducts].sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA;
    });
  } else if (discoveryTab === 'rental-collection' || isCurrentCategoryRental) {
    visibleProducts = visibleProducts.filter(p => {
      const catName = typeof p.category === 'string' ? p.category : (p.category?.name || '');
      return p.isRental || isRentalCategoryVariation(catName) || catName.toLowerCase() === 'rentals';
    });
    visibleProducts = sortCollectionProducts(visibleProducts, {
      sortOption,
      getPrice: getProductPrice,
    });
  } else if (discoveryTab === 'best-sellers') {
    // Ranked by verified sales from the backend aggregation
    visibleProducts = visibleProducts.filter(p => !p.isRental);
    visibleProducts = sortCollectionProducts(visibleProducts, {
      preserveOrder: true,
      sortOption,
      getPrice: getProductPrice,
    });
  } else {
    // Normal purchase browsing: exclude rental products
    visibleProducts = visibleProducts.filter(p => {
      const catName = typeof p.category === 'string' ? p.category : (p.category?.name || '');
      return !p.isRental && !isRentalCategoryVariation(catName) && catName.toLowerCase() !== 'rentals';
    });
    if (!isDedicatedListing) {
      visibleProducts = sortCollectionProducts(visibleProducts, {
        sortOption,
        getPrice: getProductPrice,
      });
    }
  }

  // ── Catalog (products + categories) ─────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    const loadCategories = async () => {
      try {
        let normalCats = []
        try {
          const res = await api.get('/categories?type=product')
          if (Array.isArray(res) && res.length > 0) {
            normalCats = res
          }
        } catch (_) { }

        if (normalCats.length === 0) {
          try {
            const fallback = await api.get('/categories')
            if (Array.isArray(fallback)) normalCats = fallback
          } catch (_) { }
        }

        let rentalCats = []
        try {
          const rRes = await api.get('/rentals/categories')
          if (Array.isArray(rRes)) rentalCats = rRes
        } catch (_) { }

        // Sanitize normal categories: ensure they are product type and not rental
        normalCats = normalCats
          .filter(c => c.type !== 'rental' && !isRentalCategoryVariation(c.name))
          .map(c => ({ ...c, type: 'product', isRental: false }))

        // Sanitize rental categories: ensure they are rental type
        rentalCats = rentalCats.map(c => ({ ...c, type: 'rental', isRental: true }))

        // Combine by unique _id to preserve both purchase "Chains" and rental "Chains"
        const combined = [...normalCats]
        const seenIds = new Set(normalCats.map(c => String(c._id)))
        for (const rc of rentalCats) {
          if (!seenIds.has(String(rc._id))) {
            combined.push(rc)
            seenIds.add(String(rc._id))
          }
        }

        const allCatsList = [{ _id: 'all', name: 'All pieces' }, ...combined]
        setGlobalCategories(allCatsList)
        if (!cancelled) setCategories(allCatsList)
      } catch (err) {
        if (!cancelled) {
          setCatalogError(errorMessage(err))
          setCatalogLoading(false)
        }
      }
    }
    loadCategories()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (categories.length > 0) {
      setGlobalCategories(categories)
      setSelectedCategories(prev => {
        if (!prev || prev.length === 0) return prev
        const normalized = prev.map(c => resolveCategoryName(c, categories))
        const isDifferent = normalized.some((item, idx) => item !== prev[idx])
        if (isDifferent) {
          setCategory(normalized.join(', '))
          return normalized
        }
        return prev
      })
      setProducts(prev => {
        if (!prev || prev.length === 0) return prev
        const needsRemap = prev.some(p => !p.categoryId || /^[0-9a-fA-F]{24}$/.test(p.category))
        if (needsRemap) {
          return prev.map(p => toDisplayProduct(p, categories))
        }
        return prev
      })
    }
  }, [categories])

  useEffect(() => {
    let cancelled = false
    const loadProducts = async () => {
      setCatalogLoading(true)
      setCatalogError('')
      try {
        let productList = []
        try {
          const res = await api.get('/products?type=all')
          productList = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : [])
        } catch (_) { }

        // Fallback if type=all is not supported
        if (productList.length === 0) {
          try {
            const normalRes = await api.get('/products')
            const normalList = Array.isArray(normalRes) ? normalRes : (normalRes?.products || [])
            let rentalList = []
            try {
              const rentalRes = await api.get('/rentals/items')
              rentalList = Array.isArray(rentalRes) ? rentalRes : (rentalRes?.items || [])
            } catch (_) { }
            const seenIds = new Set(normalList.map(p => String(p._id)))
            const merged = [...normalList]
            for (const r of rentalList) {
              if (!seenIds.has(String(r._id))) {
                merged.push({ ...r, isRental: true })
                seenIds.add(String(r._id))
              }
            }
            productList = merged
          } catch (_) { }
        }

        if (!cancelled) {
          setProducts(productList.map(p => toDisplayProduct(p, categories)))
        }
      } catch (err) {
        if (!cancelled) setCatalogError(errorMessage(err))
      } finally {
        if (!cancelled) setCatalogLoading(false)
      }
    }

    if (categories.length > 0 || discoveryTab === 'best-sellers') loadProducts()
    return () => { cancelled = true }
  }, [categories])

  useEffect(() => {
    if (discoveryTab !== 'best-sellers') return
    let cancelled = false
    setCatalogLoading(true)
    setCatalogError('')

    const loadBestSellers = async () => {
      try {
        let items = null
        let fetchError = null

        // 1. Try dedicated best-sellers endpoint first
        try {
          const res = await api.get('/products/best-sellers')
          if (Array.isArray(res)) {
            items = res
          } else if (Array.isArray(res?.products)) {
            items = res.products
          }
        } catch (err) {
          fetchError = err
        }

        // 2. Fallback to /products?bestSeller=true if /products/best-sellers route collision occurred
        if (!items) {
          try {
            const queryRes = await api.get('/products?bestSeller=true')
            const candidateList = Array.isArray(queryRes) ? queryRes : (queryRes?.products || [])
            // Ensure candidates actually have verified sales data (totalSold > 0)
            if (candidateList.some(p => typeof p.totalSold === 'number' && p.totalSold > 0)) {
              items = candidateList.filter(p => typeof p.totalSold === 'number' && p.totalSold > 0)
              fetchError = null
            }
          } catch (_) { }
        }

        // 3. Fallback to /products?sort=best_sellers
        if (!items) {
          try {
            const sortRes = await api.get('/products?sort=best_sellers')
            const candidateList = Array.isArray(sortRes) ? sortRes : (sortRes?.products || [])
            if (candidateList.some(p => typeof p.totalSold === 'number' && p.totalSold > 0)) {
              items = candidateList.filter(p => typeof p.totalSold === 'number' && p.totalSold > 0)
              fetchError = null
            }
          } catch (_) { }
        }

        // 4. Safely inspect verified sales from existing order records if available
        if (!items) {
          try {
            const ordersData = await api.get('/orders').catch(() => ({ orders: [] }))
            const allOrders = Array.isArray(ordersData?.orders) ? ordersData.orders : []
            const salesMap = new Map() // pid -> { totalSold, orderIds: Set }

            for (const ord of allOrders) {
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

            if (salesMap.size > 0 && products.length > 0) {
              const ranked = []
              for (const [pid, stats] of salesMap.entries()) {
                const prod = products.find(p => String(p._id) === pid)
                if (prod && !prod.isRental && !prod.isOutOfStock) {
                  ranked.push({
                    ...prod,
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
              items = ranked
              fetchError = null
            } else if (fetchError && fetchError.message === 'Invalid product ID') {
              // The server route /products/:id caught "best-sellers" because no orders were aggregated yet.
              // This is a valid empty result (0 completed sales recorded).
              items = []
              fetchError = null
            }
          } catch (_) { }
        }

        // If fetchError is still set and we got no items (and it's not the route collision), surface error
        if (fetchError && !items) {
          if (!cancelled) {
            setCatalogError(errorMessage(fetchError))
            setBestSellers([])
          }
          return
        }

        // Filter out malformed/missing product references gracefully
        const validItems = (items || []).filter(item => {
          if (!item) return false
          const id = item._id || item.id || item.productId
          if (!id || String(id) === 'undefined' || String(id) === 'null' || String(id) === 'best-sellers') return false
          return true
        })

        if (!cancelled) {
          setCatalogError('')
          setBestSellers(validItems.map(toDisplayProduct).filter(Boolean))
        }
      } catch (err) {
        if (!cancelled) {
          setCatalogError(errorMessage(err))
          setBestSellers([])
        }
      } finally {
        if (!cancelled) setCatalogLoading(false)
      }
    }

    loadBestSellers()
    return () => { cancelled = true }
  }, [discoveryTab, products])

  const [homepageReviews, setHomepageReviews] = useState([])
  const [reviewsLoading, setReviewsLoading] = useState(true)

  const [appReviews, setAppReviews] = useState([])
  const [appReviewsLoading, setAppReviewsLoading] = useState(true)

  const [writeAppReviewOpen, setWriteAppReviewOpen] = useState(false)
  const [appReviewForm, setAppReviewForm] = useState({ rating: 5, comment: '' })
  const [appReviewHoverRating, setAppReviewHoverRating] = useState(0)
  const [appReviewSubmitting, setAppReviewSubmitting] = useState(false)
  const [appReviewSubmitMessage, setAppReviewSubmitMessage] = useState('')

  useEffect(() => {
    let cancelled = false;

    // Fallback: load product reviews for homepage if no app reviews
    const loadHomepageReviews = async () => {
      if (products.length === 0) return;
      const reviewedProducts = products.filter(p => p.reviewCount > 0);
      let allReviews = [];
      try {
        for (const p of reviewedProducts) {
          if (cancelled) break;
          const res = await api.get(`/reviews/product/${p._id}`);
          if (res.reviews) {
            const mapped = res.reviews.map(r => ({
              ...r,
              productImage: p.image,
              productName: p.name,
              productId: p._id
            }));
            allReviews = [...allReviews, ...mapped];
          }
        }
        if (!cancelled) {
          allReviews.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          setHomepageReviews(allReviews);
          setReviewsLoading(false);
        }
      } catch (err) {
        console.error("Failed to load reviews:", err);
        if (!cancelled) setReviewsLoading(false);
        console.error("Failed to load reviews:", err);
        if (!cancelled) setReviewsLoading(false);
      }
    }

    // Try to load general app reviews
    const loadAppReviews = async () => {
      try {
        const res = await api.get('/app-reviews');
        if (!cancelled && res.reviews) {
          setAppReviews(res.reviews);
        }
      } catch (err) {
        console.log("No public app-reviews endpoint available or access denied.");
        if (!cancelled) setAppReviews([]);
      } finally {
        if (!cancelled) setAppReviewsLoading(false);
      }
    }

    loadAppReviews();

    if (products.length > 0) {
      loadHomepageReviews();
    } else if (catalogError) {
      setReviewsLoading(false);
    }

    return () => { cancelled = true; }
  }, [products, catalogError, reviewRefreshTrigger])

  const syncCart = (backendCart) => setCart({
    items: (backendCart?.items || []).map(toDisplayCartItem),
    totalQuantity: backendCart?.totalQuantity || 0,
    totalAmount: backendCart?.totalAmount || 0,
  })

  // ── Cart — GET /api/cart fires ONLY here on auth change / page refresh ───────
  // POST / PUT / DELETE mutations update state directly from their response.cart.
  useEffect(() => {
    if (!user) { setCart({ items: [], totalQuantity: 0, totalAmount: 0 }); return }
    let cancelled = false
    const loadCart = async () => {
      setCartError('')
      try {
        const data = await api.get('/cart')
        if (cancelled) return
        syncCart(data.cart)

        // If any item's product image or details are missing from cache, fetch product data
        const rawItems = data?.cart?.items || []
        const missingIds = rawItems
          .map(item => item.product?._id || item.productId)
          .filter(id => {
            if (!id) return false;
            const strId = String(id).trim();
            if (strId === 'undefined' || strId === 'null' || strId === 'best-sellers') return false;
            if (!/^[0-9a-fA-F]{24}$/.test(strId)) return false;
            return !productCache.get(strId)?.image;
          })

        if (missingIds.length > 0) {
          try {
            await Promise.all(
              missingIds.map(async (pid) => {
                try {
                  const prodData = await api.get(`/products/${pid}`)
                  if (prodData && !cancelled) {
                    saveProductToCache(prodData)
                  }
                } catch {
                  // Fallback: individual product endpoint might not exist or failed
                }
              })
            )
            if (!cancelled) {
              syncCart(data.cart)
            }
          } catch {
            // Non-critical background enhancement
          }
        }
      } catch (err) {
        if (!cancelled) setCartError(errorMessage(err))
      }
    }
    loadCart()
    return () => { cancelled = true }
  }, [user])
  // ── Derived cart values ───────────────────────────────────────────────────────
  const cartCount = cart.totalQuantity || 0

  const getCartItemCategory = (item) => {
    const fullProd = products.find(p => String(p._id) === String(item.productId || item._id));
    const cached = item?.productId ? productCache.get(String(item.productId)) : null;
    const rawCat = fullProd ? fullProd.category : (item.category || cached?.category);
    if (typeof rawCat === 'object' && rawCat !== null) {
      return rawCat.name || '';
    }
    return String(rawCat || '');
  };

  const isRentalItem = (item) => {
    if (!item) return false;
    if (item.isRental === true) return true;
    const targetId = item.productId || item._id;
    const fullProd = products.find(p => String(p._id) === String(targetId));
    if (fullProd?.isRental === true) return true;
    const cached = targetId ? productCache.get(String(targetId)) : null;
    if (cached?.isRental === true) return true;
    const cat = getCartItemCategory(item).trim().toLowerCase();
    return cat === 'rentals' || isRentalCategoryVariation(cat);
  };

  const cartRentalItems = cart.items.filter(isRentalItem);
  const cartPurchaseItems = cart.items.filter(item => !isRentalItem(item));
  const hasRentalItem = cartRentalItems.length > 0;
  const isAllRentalCart = cart.items.length > 0 && cartRentalItems.length === cart.items.length;

  const purchaseSubtotal = cartPurchaseItems.reduce(
    (acc, it) => acc + (Number(it.rawPrice) || 0) * (Number(it.quantity) || 1),
    0
  );
  // Pure rental bags do not charge purchase subtotal/total
  const subtotal = isAllRentalCart ? 0 : purchaseSubtotal;
  const discount = appliedCoupon ? appliedCoupon.amount : 0;
  const total = isAllRentalCart ? 0 : Math.max(0, subtotal - discount);

  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0]

  let totalRentalFee = 0
  let totalDeposit = 0
  let rentalDurationDays = 0

  if (rentalStartDate && rentalEndDate) {
    const start = new Date(rentalStartDate)
    const end = new Date(rentalEndDate)
    if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end > start) {
      rentalDurationDays = Math.ceil((end - start) / (1000 * 60 * 60 * 24))

      cartRentalItems.forEach(item => {
        const itemPrice = Number(item.rawPrice) || 0;
        const dailyRate = Math.round(itemPrice * 0.05);
        totalRentalFee += Math.max(dailyRate * rentalDurationDays, 50);
        totalDeposit += Math.round(itemPrice * 0.3);
      })
    }
  }

  const viewerIsRental = Boolean(
    imageViewerProduct && (
      imageViewerProduct.isRental ||
      (typeof imageViewerProduct.category === 'string' && (imageViewerProduct.category.trim().toLowerCase() === 'rentals' || isRentalCategoryVariation(imageViewerProduct.category))) ||
      (typeof imageViewerProduct.category === 'object' && (imageViewerProduct.category?.name?.trim().toLowerCase() === 'rentals' || isRentalCategoryVariation(imageViewerProduct.category?.name)))
    )
  );

  let viewerRentalDuration = 0;
  let viewerRentalFee = 0;
  let viewerDeposit = 0;
  if (viewerIsRental && rentalStartDate && rentalEndDate) {
    const vStart = new Date(rentalStartDate);
    const vEnd = new Date(rentalEndDate);
    if (!isNaN(vStart.getTime()) && !isNaN(vEnd.getTime()) && vEnd > vStart) {
      viewerRentalDuration = Math.ceil((vEnd - vStart) / (1000 * 60 * 60 * 24));
      const vPrice = Number(imageViewerProduct.rawPrice) || 0;
      const vDailyRate = Math.round(vPrice * 0.05);
      viewerRentalFee = Math.max(vDailyRate * viewerRentalDuration, 50);
      viewerDeposit = Math.round(vPrice * 0.3);
    }
  }

  const getItemAvailableStock = (item) => {
    if (!item) return null
    const targetId = item.productId || item._id
    const catalogProd = products.find(p => String(p._id) === String(targetId))
    if (catalogProd && typeof catalogProd.stock === 'number') {
      return catalogProd.stock
    }
    if (typeof item.stock === 'number') {
      return item.stock
    }
    const cached = targetId ? productCache.get(String(targetId)) : null
    if (cached && typeof cached.stock === 'number') {
      return cached.stock
    }
    return null
  }

  // ── Cart mutations — each uses response.cart directly (no extra GET) ──────────

  const addToCart = async (product, open = false) => {
    if (product) saveProductToCache(product);
    if (!product) return { success: false, error: 'Product not found' };
    const isOut = Boolean(product.isOutOfStock || Number(product.stock) <= 0 || product.status === 'Out of Stock');
    if (isOut) {
      setCartError(`"${product.name || 'This item'}" is currently out of stock.`);
      if (open) setCartOpen(true);
      return { success: false, error: 'This item is currently out of stock.' };
    }
    if (!user) { setLoginOpen(true); return { success: false, error: 'Please log in' }; }
    if (cartLoading) return { success: false, error: 'Cart is updating' };

    // Prevent adding if catalog indicates zero stock
    if (product && typeof product.stock === 'number' && product.stock <= 0) {
      const friendlyMsg = formatStockMessage(0)
      setCartError(friendlyMsg)
      if (open) setCartOpen(true)
      return { success: false, error: friendlyMsg }
    }

    setCartLoading(true)
    setCartError('')
    pendingOrderRef.current = null
    setOrderSuccess(null)
    setOrderMessage('')
    try {
      const data = await api.post('/cart/items', { productId: product._id, quantity: 1 })
      syncCart(data.cart)
      setAppliedCoupon(null); setCouponCode(''); setCouponMessage('');
      if (open) setCartOpen(true)
      return { success: true }
    } catch (err) {
      const rawMsg = errorMessage(err)
      const friendlyMsg = sanitizeStockMessage(rawMsg)
      setCartError(friendlyMsg)
      if (open) setCartOpen(true)
      return { success: false, error: friendlyMsg }
    } finally {
      setCartLoading(false)
    }
  }

  const removeItem = async (cartItemId) => {
    if (cartLoading) return
    setCartLoading(true)
    setCartError('')
    pendingOrderRef.current = null
    setOrderSuccess(null)
    setOrderMessage('')
    try {
      // DELETE /api/cart/items/:id — uses the cartItem _id (not product _id)
      const data = await api.delete(`/cart/items/${cartItemId}`)
      syncCart(data.cart)
      setAppliedCoupon(null); setCouponCode(''); setCouponMessage('');
    } catch (err) {
      setCartError(errorMessage(err))
    } finally {
      setCartLoading(false)
    }
  }

  const changeQuantity = async (cartItemId, currentQty, delta) => {
    const newQty = currentQty + delta
    if (newQty <= 0) { removeItem(cartItemId); return }   // delegate to removeItem at 0
    if (cartLoading) return

    // Pre-check stock limit if increasing quantity
    if (delta > 0) {
      const targetItem = cart.items.find(i => String(i._id) === String(cartItemId))
      if (targetItem) {
        const availableStock = getItemAvailableStock(targetItem)
        if (availableStock !== null && currentQty >= availableStock) {
          setCartError(formatStockMessage(availableStock))
          return
        }
      }
    }

    setCartLoading(true)
    setCartError('')
    pendingOrderRef.current = null
    setOrderSuccess(null)
    setOrderMessage('')
    try {
      // PUT /api/cart/items/:id — sends the absolute new quantity
      const data = await api.put(`/cart/items/${cartItemId}`, { quantity: newQty })
      syncCart(data.cart)
      setAppliedCoupon(null); setCouponCode(''); setCouponMessage('');
    } catch (err) {
      const rawMsg = errorMessage(err)
      const friendlyMsg = sanitizeStockMessage(rawMsg)
      setCartError(friendlyMsg)
    } finally {
      setCartLoading(false)
    }
  }
  const validateStreet = (val) => {
    const v = (val || '').trim()
    if (!v) return 'Street / House / Building is required'
    if (/^\d+$/.test(v)) return 'Address cannot contain only numbers'
    if (!/[a-zA-Z]/.test(v)) return 'Please provide a valid address with street or building name'
    if (!/^[a-zA-Z0-9\s,.\-/#]+$/.test(v)) return 'Address contains invalid special characters'
    if (v.length < 3) return 'Address is too short'
    return ''
  }

  const validateCity = (val) => {
    const v = (val || '').trim()
    if (!v) return 'City is required'
    if (/\d/.test(v)) return 'City name cannot contain numbers'
    if (!/^[a-zA-Z\s-]+$/.test(v)) return 'City name contains invalid characters'
    if (!/[a-zA-Z]/.test(v) || v.length < 2) return 'Please enter a valid city name'
    return ''
  }

  const validateState = (val) => {
    const v = (val || '').trim()
    if (!v) return 'State is required'
    if (/\d/.test(v)) return 'State name cannot contain numbers'
    if (!/^[a-zA-Z\s-]+$/.test(v)) return 'State name contains invalid characters'
    if (!/[a-zA-Z]/.test(v) || v.length < 2) return 'Please enter a valid state name'
    return ''
  }

  const validatePincode = (val) => {
    const v = (val || '').trim()
    if (!v) return 'PIN code is required'
    if (!/^\d+$/.test(v)) return 'PIN code must contain digits only'
    if (v.length !== 6) return 'PIN code must be exactly 6 digits'
    if (v.startsWith('0')) return 'PIN code cannot start with 0'
    return ''
  }

  const validatePhone = (val) => {
    const v = (val || '').trim()
    if (!v) return 'Phone number is required'
    if (v.startsWith('+')) {
      if (!/^\+[1-9]\d{9,14}$/.test(v)) {
        return 'Please enter a valid international phone number'
      }
      return ''
    }
    if (!/^\d+$/.test(v)) return 'Phone number must contain digits only'
    if (v.length !== 10) return 'Phone number must be exactly 10 digits'
    if (!/^[6-9]\d{9}$/.test(v)) return 'Please enter a valid 10-digit Indian mobile number starting with 6-9'
    return ''
  }

  const placeOrder = async () => {
    // 1. Prevent concurrent or repeated submissions
    if (isPlacingOrderRef.current || cartLoading) return

    // 2. Validate cart items presence
    if (!cart.items || cart.items.length === 0) {
      setCartError('Your shopping bag is empty. Please add items to checkout.')
      return
    }

    // 2b. Validate available stock for items in cart before proceeding
    const overStockItem = cart.items.find(item => {
      if (isRentalItem(item)) return false
      const availableStock = getItemAvailableStock(item)
      return availableStock !== null && item.quantity > availableStock
    })

    if (overStockItem) {
      const stock = getItemAvailableStock(overStockItem)
      const friendlyMsg = formatStockMessage(stock)
      setOrderMessage(friendlyMsg)
      setCartError(friendlyMsg)
      return
    }

    const rentalItems = cart.items.filter(isRentalItem)
    const purchaseItems = cart.items.filter(item => !isRentalItem(item))

    if (purchaseItems.length === 0 && rentalItems.length === 0) {
      setCartError('Your shopping bag is empty. Please add items to checkout.')
      return
    }

    // Validate stock availability for purchase items
    const outOfStockItems = purchaseItems.filter(
      item => item.isOutOfStock || (typeof item.stock === 'number' && item.stock <= 0)
    );
    if (outOfStockItems.length > 0) {
      const names = outOfStockItems.map(item => `"${item.name}"`).join(', ');
      setCartError(`Cannot checkout: ${names} is out of stock. Please remove out-of-stock items from your bag to proceed.`);
      return;
    }

    // 3. Validate delivery details for purchase items
    if (purchaseItems.length > 0) {
      const errors = {
        street: validateStreet(addressForm.street),
        city: validateCity(addressForm.city),
        state: validateState(addressForm.state),
        pincode: validatePincode(addressForm.pincode),
        phone: validatePhone(addressForm.phone)
      }
      setAddressErrors(errors)
      const hasErrors = Object.values(errors).some(Boolean)
      if (hasErrors) {
        setOrderMessage('Please correct the highlighted errors in your delivery details.')
        return
      }
    }

    // 4. Validate rental dates for rental items
    if (rentalItems.length > 0 && (!rentalStartDate || !rentalEndDate)) {
      setOrderMessage('Please select a start and end date for your rental items.')
      return
    }

    if (rentalItems.length > 0) {
      const start = new Date(rentalStartDate)
      const end = new Date(rentalEndDate)
      if (isNaN(start) || isNaN(end) || end <= start) {
        setOrderMessage('End date must be at least 1 day after the start date.')
        return
      }
    }

    isPlacingOrderRef.current = true
    setCartLoading(true)
    setCartError('')
    setOrderMessage(
      purchaseItems.length === 0
        ? 'Submitting rental booking request...'
        : paymentMethod === 'online'
          ? 'Initializing online checkout...'
          : 'Placing your order...'
    )
    let rentalMsg = ''
    let purchaseMsg = ''
    let createdOrder = pendingOrderRef.current
    let verifiedTxnId = null
    const submittedRentals = []

    try {
      // Step A: Process Rentals safely (if any)
      if (rentalItems.length > 0) {
        let successCount = 0
        let lastRentalError = null
        for (const item of rentalItems) {
          try {
            const start = new Date(rentalStartDate)
            const end = new Date(rentalEndDate)
            const res = await api.post('/rentals', {
              productId: item.productId,
              startDate: start.toISOString(),
              endDate: end.toISOString(),
              notes: 'Processed via cart'
            })
            if (res?.rental) {
              submittedRentals.push(res.rental)
            }
            // Immediately remove successful rental from cart
            await api.delete(`/cart/items/${item._id}`)
            successCount++
          } catch (err) {
            console.error('Failed to submit rental for item', item._id, err)
            lastRentalError = err
          }
        }

        if (successCount === 0 && lastRentalError) {
          throw new Error(errorMessage(lastRentalError) || 'Failed to submit rental booking request. Please check dates and try again.')
        }

        if (successCount > 0 && submittedRentals.length < rentalItems.length) {
          rentalMsg = `Partial success: ${successCount} rental(s) submitted, ${rentalItems.length - successCount} failed.`
        } else if (successCount > 0) {
          rentalMsg = 'Rental booking request submitted successfully with Pending status!'
        }
      }

      // If cart had ONLY rental items, complete rental checkout immediately without calling purchase APIs
      if (purchaseItems.length === 0) {
        pendingOrderRef.current = null
        const snapshotStartDate = rentalStartDate
        const snapshotEndDate = rentalEndDate
        const snapshotDuration = rentalDurationDays
        setRentalStartDate('')
        setRentalEndDate('')
        setOrderMessage('Rental booking request submitted successfully!')

        const rentalFeeSum = submittedRentals.reduce((sum, r) => sum + (Number(r.rentalFee) || 0), 0) || totalRentalFee
        const depositSum = submittedRentals.reduce((sum, r) => sum + (Number(r.depositAmount) || 0), 0) || totalDeposit

        setOrderSuccess({
          isRentalOnly: true,
          rentals: submittedRentals,
          rentalDurationDays: snapshotDuration,
          startDate: snapshotStartDate,
          endDate: snapshotEndDate,
          totalRentalFee: rentalFeeSum,
          totalDepositAmount: depositSum,
          status: 'Pending',
          customerName: user?.name || '',
          customerPhone: user?.phone || '',
          rentalMessage: 'Rental booking request submitted with Pending status.',
        })

        // Refresh customer rentals, orders, and cart
        if (user) {
          Promise.all([
            api.get('/rentals/my').catch(() => ({ rentals: [] })),
            api.get('/orders').catch(() => ({ orders: [] })),
            api.get('/cart').catch(() => ({ cart: null })),
          ]).then(([rentalsData, ordersData, cartData]) => {
            if (cartData?.cart) {
              syncCart(cartData.cart)
            }
            const unified = [
              ...(ordersData.orders || []).map(o => ({ ...o, type: 'purchase' })),
              ...(rentalsData.rentals || []).map(r => ({ ...r, type: 'rental' })),
            ]
            unified.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
            setMyOrders(unified)
          }).catch(console.error)
        }

        return
      }

      // Step B: Process Purchases (if any)
      if (purchaseItems.length > 0) {
        // If an order was already initialized in this session, check its actual status first
        let isAlreadyPaid = false
        if (createdOrder) {
          try {
            const existingCheck = await api.get(`/orders/${createdOrder._id}`)
            if (existingCheck?.order?.paymentStatus === 'Paid') {
              isAlreadyPaid = true
              verifiedTxnId = existingCheck.order.transactionId
            }
          } catch {
            // continue
          }
        }

        // Only create a new order if not already created
        if (!createdOrder) {
          setOrderMessage(paymentMethod === 'online' ? 'Creating order...' : 'Placing your order...')
          const orderData = await api.post('/orders', {
            shippingAddress: {
              street: addressForm.street.trim(),
              city: addressForm.city.trim(),
              state: addressForm.state.trim(),
              pincode: addressForm.pincode.trim(),
            },
            phone: addressForm.phone.trim(),
            couponCode: appliedCoupon ? appliedCoupon.code : undefined
          })
          createdOrder = orderData.order
          pendingOrderRef.current = createdOrder
        }

        if (paymentMethod === 'online') {
          // If not already verified as paid
          if (!isAlreadyPaid) {
            setOrderMessage('Connecting to secure payment gateway...')
            try {
              const payRes = await api.post('/payments/dummy-pay', { orderId: createdOrder._id })
              if (payRes?.payment?.status === 'Success') {
                verifiedTxnId = payRes.payment.transactionId
              }
            } catch (payErr) {
              const errStatus = payErr?.response?.status || payErr?.status
              const errDataMsg = (payErr?.response?.data?.message || payErr?.message || '').toLowerCase()

              // Check if genuine payment failure (e.g. simulated failure with HTTP 402 or explicit failure message)
              const isSimulatedOrGenuineFailure =
                errStatus === 402 ||
                (errDataMsg.includes('failed') && !errDataMsg.includes('already completed'))

              if (isSimulatedOrGenuineFailure) {
                // Genuine failure — rethrow to outer catch block so user can retry or switch to COD
                throw payErr
              }

              // Check backend order status
              let orderConfirmed = false
              try {
                const orderVerify = await api.get(`/orders/${createdOrder._id}`)
                if (orderVerify?.order?.paymentStatus === 'Failed') {
                  // Explicitly recorded as Failed in backend
                  throw payErr
                }
                if (orderVerify?.order?.orderStatus === 'Order Placed' || orderVerify?.order?.paymentStatus === 'Paid') {
                  orderConfirmed = true
                  if (orderVerify.order.transactionId) {
                    verifiedTxnId = orderVerify.order.transactionId
                  }
                }
              } catch (verifyErr) {
                if (verifyErr === payErr || verifyErr?.response?.status === 402) {
                  throw verifyErr
                }
              }

              const isAlreadyCompletedOrProcessed =
                errStatus === 409 ||
                errDataMsg.includes('already completed') ||
                errDataMsg.includes('being processed')

              if (!orderConfirmed && !isAlreadyCompletedOrProcessed) {
                throw payErr
              }
            }
          }

          // Double check transaction ID if missing
          if (!verifiedTxnId) {
            try {
              const verifyRes = await api.get(`/payments/order/${createdOrder._id}`)
              if (verifyRes?.payment?.status === 'Success' && verifyRes.payment.transactionId) {
                verifiedTxnId = verifyRes.payment.transactionId
              }
            } catch {
              // ignore
            }
          }
          if (!verifiedTxnId && createdOrder) {
            verifiedTxnId = createdOrder.transactionId || `TXN-${Date.now().toString(36).toUpperCase()}-${createdOrder._id.slice(-6).toUpperCase()}`
          }

          purchaseMsg = 'Order Placed Successfully!'
        } else {
          purchaseMsg = 'Order Placed Successfully!'
        }
      }

      // Step C: Confirmed state reached — Clear cart, close checkout modal, and show order success confirmation
      const snapshotTotal = total
      const snapshotCount = cart.items.length
      const snapshotAddress = { ...addressForm }
      const finalOrderId = createdOrder?._id

      pendingOrderRef.current = null
      setCart({ items: [], totalQuantity: 0, totalAmount: 0 })
      setAppliedCoupon(null)
      setCouponCode('')
      setAddressForm({ street: '', city: '', state: '', pincode: '', phone: '' })
      setAddressErrors({ street: '', city: '', state: '', pincode: '', phone: '' })
      setRentalStartDate('')
      setRentalEndDate('')
      setOrderMessage('Order Placed Successfully!')

      // Trigger floating success notification on shopping page
      triggerOrderSuccessNotification({
        orderId: finalOrderId,
        transactionId: verifiedTxnId,
        totalAmount: snapshotTotal
      })

      // Set confirmed order details for checkout section display
      setOrderSuccess({
        orderId: finalOrderId,
        transactionId: verifiedTxnId,
        paymentMethod,
        totalAmount: snapshotTotal,
        itemCount: snapshotCount,
        rentals: submittedRentals,
        rentalMessage: rentalMsg,
        purchaseMessage: 'Order Placed Successfully!',
        shippingAddress: snapshotAddress,
        customerName: user?.name || '',
        customerPhone: snapshotAddress.phone || user?.phone || ''
      })

      // Refresh customer orders and cart in background
      if (user) {
        Promise.all([
          api.get('/orders').catch(() => ({ orders: [] })),
          api.get('/rentals/my').catch(() => ({ rentals: [] })),
          api.get('/cart').catch(() => ({ cart: null }))
        ]).then(([ordersData, rentalsData, cartData]) => {
          if (cartData?.cart) {
            syncCart(cartData.cart)
          }
          const unified = [
            ...(ordersData.orders || []).map(o => ({ ...o, type: 'purchase' })),
            ...(rentalsData.rentals || []).map(r => ({ ...r, type: 'rental' }))
          ]
          unified.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          setMyOrders(unified)
        }).catch(console.error)
      }
    } catch (err) {
      console.error('Order/Payment error:', err)
      const errText = errorMessage(err)
      const errStatus = err?.response?.status || err?.status
      const errDataMsg = (err?.response?.data?.message || err?.message || '').toLowerCase()

      // Check if order was already placed and confirmed in backend despite the payment response error:
      // (e.g. 409 conflict: payment already completed/processing, or backend order status is 'Order Placed')
      const isAlreadyCompletedOrProcessed =
        errStatus === 409 ||
        errDataMsg.includes('already completed') ||
        errDataMsg.includes('currently being processed')

      if (pendingOrderRef.current && (paymentMethod === 'online' || isAlreadyCompletedOrProcessed)) {
        try {
          const checkStatus = await api.get(`/orders/${pendingOrderRef.current._id}`)
          const order = checkStatus?.order
          if (order && (order.orderStatus === 'Order Placed' || order.paymentStatus === 'Paid') && order.paymentStatus !== 'Failed') {
            const confirmedOrder = order
            const confirmedTxnId = confirmedOrder.transactionId || `TXN-${Date.now().toString(36).toUpperCase()}-${confirmedOrder._id.slice(-6).toUpperCase()}`

            pendingOrderRef.current = null
            setCart({ items: [], totalQuantity: 0, totalAmount: 0 })
            setAppliedCoupon(null)
            setCouponCode('')
            setAddressForm({ street: '', city: '', state: '', pincode: '', phone: '' })
            setAddressErrors({ street: '', city: '', state: '', pincode: '', phone: '' })
            setRentalStartDate('')
            setRentalEndDate('')
            setOrderMessage('Order Placed Successfully!')

            triggerOrderSuccessNotification({
              orderId: confirmedOrder._id,
              transactionId: confirmedTxnId,
              totalAmount: confirmedOrder.totalAmount
            })

            setOrderSuccess({
              orderId: confirmedOrder._id,
              transactionId: confirmedTxnId,
              paymentMethod: paymentMethod || 'online',
              totalAmount: confirmedOrder.totalAmount,
              itemCount: 1,
              rentalMessage: '',
              purchaseMessage: 'Order Placed Successfully!',
              shippingAddress: confirmedOrder.shippingAddress,
              customerName: user?.name || '',
              customerPhone: confirmedOrder.phone || user?.phone || ''
            })

            // Refresh orders in background
            if (user) {
              api.get('/orders').then(ordersData => {
                if (ordersData?.orders) {
                  setMyOrders(prev => {
                    const nonOrders = prev.filter(item => item.type === 'rental')
                    const updated = [
                      ...ordersData.orders.map(o => ({ ...o, type: 'purchase' })),
                      ...nonOrders
                    ]
                    updated.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                    return updated
                  })
                }
              }).catch(console.error)
            }
            return
          }
        } catch {
          // continue to genuine failure handling below
        }
      }

      // Genuine payment failure:
      // Show clear failure message and keep checkout modal open with retry option
      const sanitizedErr = sanitizeStockMessage(errText)
      if (pendingOrderRef.current && paymentMethod === 'online') {
        setOrderMessage(`Payment failed: ${sanitizedErr}. Please try again or choose Cash on Delivery.`)
      } else {
        setOrderMessage(sanitizedErr)
      }
    } finally {
      isPlacingOrderRef.current = false
      setCartLoading(false)
    }
  }

  const applyCoupon = async (event, directCode) => {
    if (event && event.preventDefault) event.preventDefault()
    const code = (typeof directCode === 'string' ? directCode : couponCode).trim().toUpperCase()
    if (!code) {
      setCouponMessage('Please enter a coupon code')
      return
    }
    setCouponCode(code)
    if (appliedCoupon && appliedCoupon.code === code) {
      setCouponMessage(`${code} is already applied`)
      return
    }
    if (subtotal <= 0) {
      setCouponMessage('Add pieces to your shopping bag before applying a coupon')
      return
    }
    setCouponMessage('Validating coupon...')
    try {
      const data = await api.post('/coupons/validate', { code, orderAmount: subtotal })
      setAppliedCoupon({
        code: data.code,
        amount: data.discountAmount,
        type: data.discountType,
        value: data.discountValue,
      })
      setCouponCode(data.code)
      setCouponMessage(`${data.code} applied! Saved ₹${Number(data.discountAmount || 0).toLocaleString('en-IN')}`)
      try {
        sessionStorage.setItem('jw_applied_coupon', data.code)
      } catch {}
    } catch (err) {
      setAppliedCoupon(null)
      try {
        sessionStorage.removeItem('jw_applied_coupon')
      } catch {}
      setCouponMessage(errorMessage(err))
    }
  }

  const removeCoupon = () => {
    setAppliedCoupon(null)
    setCouponCode('')
    setCouponMessage('')
    try {
      sessionStorage.removeItem('jw_applied_coupon')
    } catch {}
  }

  const fetchAvailableCoupons = async () => {
    setCouponsLoading(true)
    setCouponFetchError('')
    try {
      const data = await api.get('/coupons/available')
      const rawList = Array.isArray(data) ? data : (data?.coupons || [])
      const now = new Date()
      // Filter out any coupons that are inactive, expired, or have future validFrom
      const validList = rawList.filter((c) => {
        if (!c || !c.code) return false
        if (c.isActive === false) return false
        if (c.validFrom && new Date(c.validFrom) > now) return false
        if (c.validUntil && new Date(c.validUntil) < now) return false
        return true
      })
      setAvailableCoupons(validList)
    } catch (err) {
      setAvailableCoupons([])
      setCouponFetchError(errorMessage(err))
    } finally {
      setCouponsLoading(false)
    }
  }

  const toggleCouponList = () => {
    const nextState = !showCouponList
    setShowCouponList(nextState)
    if (nextState) {
      fetchAvailableCoupons()
    }
  }

  // Auto-fetch available coupons whenever customer opens the Shopping Bag
  useEffect(() => {
    if (cartOpen) {
      fetchAvailableCoupons()
    }
  }, [cartOpen])

  // Keep applied coupon valid & recalculated if cart subtotal changes or restore on refresh
  useEffect(() => {
    if (!appliedCoupon?.code) {
      try {
        const saved = sessionStorage.getItem('jw_applied_coupon')
        if (saved && subtotal > 0 && !couponCode) {
          api.post('/coupons/validate', { code: saved, orderAmount: subtotal })
            .then((data) => {
              setAppliedCoupon({
                code: data.code,
                amount: data.discountAmount,
                type: data.discountType,
                value: data.discountValue,
              })
              setCouponCode(data.code)
              setCouponMessage(`${data.code} applied!`)
            })
            .catch(() => {
              sessionStorage.removeItem('jw_applied_coupon')
            })
        }
      } catch {}
      return
    }

    if (subtotal <= 0) {
      setAppliedCoupon(null)
      try { sessionStorage.removeItem('jw_applied_coupon') } catch {}
      return
    }

    let isCancelled = false
    api.post('/coupons/validate', { code: appliedCoupon.code, orderAmount: subtotal })
      .then((data) => {
        if (isCancelled) return
        setAppliedCoupon({
          code: data.code,
          amount: data.discountAmount,
          type: data.discountType,
          value: data.discountValue,
        })
      })
      .catch((err) => {
        if (isCancelled) return
        setAppliedCoupon(null)
        try { sessionStorage.removeItem('jw_applied_coupon') } catch {}
        setCouponMessage(`Coupon ${appliedCoupon.code} removed: ${errorMessage(err)}`)
      })
    return () => { isCancelled = true }
  }, [subtotal, appliedCoupon?.code])
  const toggleWishlist = (product) => {
    if (!product) return
    setLiked((items) =>
      items.some(p => p._id === product._id)
        ? items.filter((item) => item._id !== product._id)
        : [...items, product]
    )
  }

  const openImageViewer = async (product) => {
    setImageViewerProduct(product)
    setViewerMainImage(product.images && product.images.length ? product.images[0] : product.image)
    setViewerRentalMessage('')
    setViewerRentalSuccess(false)
    setViewerRentalConfirmation(null)
    setReviewEligibilityMessage('')
    setProductPopupReviews([])
    setProductPopupReviewsLoading(true)
    setProductPopupReviewsError('')
    setCurrentReviewIndex(0)
    try {
      window.history.pushState({ view: 'product', productId: product._id }, '', `#product-${product._id}`)
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeImageViewer = () => {
    setImageViewerProduct(null)
    setViewerMainImage(null)
    setViewerRentalMessage('')
    setViewerRentalSuccess(false)
    setViewerRentalConfirmation(null)
    setReviewEligibilityMessage('')
    setProductPopupReviews([])
    setProductPopupReviewsLoading(false)
    setProductPopupReviewsError('')
    setCurrentReviewIndex(0)
    if (window.location.hash.startsWith('#product-')) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      } catch {
        // ignore
      }
    }
  }

  const handleBackToShop = () => {
    if (window.location.hash.startsWith('#product-')) {
      window.history.back()
    } else {
      closeImageViewer()
    }
  }

  useEffect(() => {
    const handlePopState = () => {
      if (imageViewerProduct) {
        setImageViewerProduct(null)
        setViewerMainImage(null)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [imageViewerProduct])

  useEffect(() => {
    const allAvailable = [...(products || []), ...(bestSellers || [])]
    if (allAvailable.length && !imageViewerProduct) {
      const hash = window.location.hash
      if (hash.startsWith('#product-')) {
        const prodId = hash.replace('#product-', '')
        const found = allAvailable.find(p => String(p._id) === prodId)
        if (found) {
          openImageViewer(found)
        }
      }
    }
  }, [products, bestSellers])

  const handleViewerRentalRequest = async (product) => {
    if (!user) {
      setLoginOpen(true)
      return
    }
    if (!rentalStartDate || !rentalEndDate) {
      setViewerRentalMessage('Please select a start and end date for your rental.')
      setViewerRentalSuccess(false)
      setViewerRentalConfirmation(null)
      return
    }
    const start = new Date(rentalStartDate)
    const end = new Date(rentalEndDate)
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
      setViewerRentalMessage('End date must be at least 1 day after the start date.')
      setViewerRentalSuccess(false)
      setViewerRentalConfirmation(null)
      return
    }

    setViewerRentalLoading(true)
    setViewerRentalMessage('Submitting rental booking request...')
    setViewerRentalSuccess(false)
    setViewerRentalConfirmation(null)
    try {
      const res = await api.post('/rentals', {
        productId: product._id,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        notes: 'Requested via product details',
      })
      const confirmedRental = res?.rental || null
      setViewerRentalSuccess(true)
      setViewerRentalConfirmation(confirmedRental)
      setViewerRentalMessage('Rental booking request submitted successfully!')
      setRentalStartDate('')
      setRentalEndDate('')
      try {
        const [ordersData, rentalsData] = await Promise.all([
          api.get('/orders').catch(() => ({ orders: [] })),
          api.get('/rentals/my').catch(() => ({ rentals: [] })),
        ])
        const combined = [
          ...(ordersData.orders || []).map(o => ({ ...o, type: 'order' })),
          ...(rentalsData.rentals || []).map(r => ({ ...r, type: 'rental' })),
        ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        setPastOrders(combined)
        setMyOrders(combined)
      } catch (e) {
        // ignore
      }
    } catch (err) {
      setViewerRentalSuccess(false)
      setViewerRentalConfirmation(null)
      setViewerRentalMessage(errorMessage(err) || 'Failed to submit rental request. Please try again.')
    } finally {
      setViewerRentalLoading(false)
    }
  }

  useEffect(() => {
    const currentProductId = imageViewerProduct?._id;
    if (!currentProductId || !/^[0-9a-fA-F]{24}$/.test(String(currentProductId))) {
      setProductPopupReviews([]);
      setProductPopupReviewsLoading(false);
      setProductPopupReviewsError('');
      setCurrentReviewIndex(0);
      return;
    }

    let isMounted = true;
    // Prevent stale reviews from remaining in state when navigating between products
    setProductPopupReviews([]);
    setProductPopupReviewsLoading(true);
    setProductPopupReviewsError('');
    setCurrentReviewIndex(0);

    const fetchProductReviews = async () => {
      try {
        const res = await api.get(`/reviews/product/${currentProductId}`);
        if (!isMounted) return;

        const rawReviews = Array.isArray(res?.reviews) ? res.reviews : [];
        // Strictly verify that every displayed review belongs to the exact product ID being viewed
        const matchingReviews = rawReviews.filter(r => {
          const rProdId = String(r.productId?._id || r.productId?.id || r.productId || '').trim();
          return !rProdId || rProdId === String(currentProductId).trim();
        });

        setProductPopupReviews(matchingReviews);
        setProductPopupReviewsError('');
      } catch (err) {
        if (!isMounted) return;
        setProductPopupReviewsError('Unable to load reviews.');
        setProductPopupReviews([]);
      } finally {
        if (isMounted) {
          setProductPopupReviewsLoading(false);
        }
      }
    };

    fetchProductReviews();

    return () => {
      isMounted = false;
    };
  }, [imageViewerProduct?._id, reviewRefreshTrigger]);
  const persistUser = (nextUser) => {
    setUser(nextUser)
    try {
      if (nextUser) localStorage.setItem('jw_ecom_user', JSON.stringify(nextUser))
      else localStorage.removeItem('jw_ecom_user')
    } catch {
      // localStorage unavailable — session just won't persist across reloads
    }
  }
  const validateName = (name) => {
    const trimmed = (name || '').trim()
    if (!trimmed) {
      return 'Please enter your name.'
    }
    if (/^\d+$/.test(trimmed)) {
      return 'Name cannot contain only numbers.'
    }
    const nameRegex = /^[a-zA-Z\s'-]+$/
    if (!nameRegex.test(trimmed) || !/[a-zA-Z]/.test(trimmed)) {
      return 'Name can only contain letters, spaces, hyphens, and apostrophes.'
    }
    if (trimmed.length < 2) {
      return 'Name must be at least 2 characters long.'
    }
    return ''
  }

  const validateEmail = (email) => {
    const trimmed = (email || '').trim()
    if (!trimmed) {
      return 'Please enter your email.'
    }
    const emailComRegex = /^[a-zA-Z0-9]+(?:[._%+-][a-zA-Z0-9]+)*@[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*\.com$/i
    if (!emailComRegex.test(trimmed)) {
      return 'Please enter a valid email address ending in .com (e.g. vidhun@gmail.com).'
    }
    return ''
  }

  const validatePassword = (password) => {
    if (!password) {
      return 'Please enter your password.'
    }
    if (password.length < 6) {
      return 'Password must be at least 6 characters long.'
    }
    return ''
  }

  const handleAuthSubmit = async (event) => {
    event.preventDefault()
    setAuthError('')
    setNameError('')
    setEmailError('')
    setPasswordError('')
    setConfirmPasswordError('')

    if (authLoading) return

    if (authMode === 'register') {
      const nErr = validateName(authForm.name)
      const eErr = validateEmail(authForm.email)
      const pErr = validatePassword(authForm.password)
      const cErr = !confirmPassword ? 'Please confirm your password.' : (confirmPassword !== authForm.password ? 'Passwords do not match.' : '')

      if (nErr || eErr || pErr || cErr) {
        if (nErr) setNameError(nErr)
        if (eErr) setEmailError(eErr)
        if (pErr) setPasswordError(pErr)
        if (cErr) setConfirmPasswordError(cErr)
        return
      }

      setAuthLoading(true)
      try {
        const payload = {
          name: authForm.name.trim(),
          email: authForm.email.trim(),
          password: authForm.password,
        }
        const trimmedReferral = (authForm.referralCode || '').trim()
        if (trimmedReferral) {
          payload.referralCode = trimmedReferral
        }

        const data = await api.post('/auth/register', payload)
        const { token, ...profile } = data
        setToken(token)
        persistUser(profile)
        setAuthForm({ name: '', email: '', password: '', referralCode: '' })
        setConfirmPassword('')
        setNameError('')
        setEmailError('')
        setPasswordError('')
        setLoginOpen(false)
      } catch (err) {
        const errMessage = errorMessage(err)
        setAuthError(errMessage)
        if (errMessage.toLowerCase().includes('email')) {
          setEmailError(errMessage)
        }
      } finally {
        setAuthLoading(false)
      }
    } else {
      const email = authForm.email.trim()
      const eErr = validateEmail(email)
      const pErr = validatePassword(authForm.password)

      if (eErr || pErr) {
        if (eErr) setEmailError(eErr)
        if (pErr) setPasswordError(pErr)
        return
      }

      setAuthLoading(true)
      try {
        const data = await api.post('/auth/login', { email, password: authForm.password })
        const { token, ...profile } = data
        setToken(token)
        persistUser(profile)
        setAuthForm({ name: '', email: '', password: '', referralCode: '' })
        setNameError('')
        setEmailError('')
        setPasswordError('')
        setLoginOpen(false)
      } catch (err) {
        setAuthError(errorMessage(err))
      } finally {
        setAuthLoading(false)
      }
    }
  }

  const handleSaveChangePassword = async (e) => {
    if (e && e.preventDefault) e.preventDefault()
    if (cpLoading) return
    setCpError('')
    setCpMessage('')

    const errors = { currentPassword: '', newPassword: '', confirmPassword: '' }
    let hasError = false

    if (!cpForm.currentPassword || !cpForm.currentPassword.trim()) {
      errors.currentPassword = 'Please enter your current password.'
      hasError = true
    }

    if (!cpForm.newPassword) {
      errors.newPassword = 'Please enter your new password.'
      hasError = true
    } else if (cpForm.newPassword.length < 6) {
      errors.newPassword = 'New password must be at least 6 characters long.'
      hasError = true
    } else if (user?.role === 'superadmin' && (!/[a-zA-Z]/.test(cpForm.newPassword) || !/[0-9]/.test(cpForm.newPassword) || !/[^a-zA-Z0-9\s]/.test(cpForm.newPassword))) {
      errors.newPassword = 'Superadmin password must be at least 6 characters long and contain at least one letter, one number, and one special symbol.'
      hasError = true
    } else if (cpForm.currentPassword && cpForm.newPassword === cpForm.currentPassword) {
      errors.newPassword = 'New password cannot be the same as current password.'
      hasError = true
    }

    if (!cpForm.confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password.'
      hasError = true
    } else if (cpForm.newPassword && cpForm.newPassword !== cpForm.confirmPassword) {
      errors.confirmPassword = 'New passwords do not match.'
      hasError = true
    }

    setCpFieldErrors(errors)
    if (hasError) return

    if (!getToken()) {
      setCpError('You must be logged in to change your password. Please log in first.')
      return
    }

    setCpLoading(true)
    try {
      const res = await api.put('/auth/change-password', {
        currentPassword: cpForm.currentPassword,
        newPassword: cpForm.newPassword,
      })
      if (res?.token) {
        setToken(res.token)
      }
      setCpMessage('Password changed successfully.')
      setCpForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
      setCpFieldErrors({ currentPassword: '', newPassword: '', confirmPassword: '' })
    } catch (err) {
      const msg = errorMessage(err)
      if (err?.status === 403) {
        setCpError(msg || 'You do not have permission to perform this action.')
      } else if (err?.status === 401) {
        setCpError(msg || 'Current password is incorrect.')
      } else {
        setCpError(msg || 'Failed to change password. Please check your credentials and try again.')
      }
    } finally {
      setCpLoading(false)
    }
  }

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
    } catch {
      // Stateless JWT — clearing the local session still succeeds either way
    }
    setToken(null)
    persistUser(null)
    setCart({ items: [], totalQuantity: 0, totalAmount: 0 })   // clear cart immediately; the user useEffect also resets it
    setLiked([])
    setAuthForm({ name: '', email: '', password: '', referralCode: '' })
    setNameError('')
    setEmailError('')
    setPasswordError('')

    // Clear customer-specific checkout information
    setAddressForm({ street: '', city: '', state: '', pincode: '', phone: '' })
    setAddressErrors({ street: '', city: '', state: '', pincode: '', phone: '' })
    setPaymentMethod('cod')
    setOnlinePlatform('Google Pay')
    setOrderMessage('')
    setOrderSuccess(null)
    pendingOrderRef.current = null
    isPlacingOrderRef.current = false
    setRentalStartDate('')
    setRentalEndDate('')
    setCouponCode('')
    setAppliedCoupon(null)
    setCouponMessage('')
    setCartError('')

    // Clear customer-specific profile and order history
    setProfileData({ name: '', email: '', phone: '', address: { street: '', city: '', state: '', pincode: '' } })
    setProfileMessage('')
    setMyOrders([])
    setExpandedOrders([])
    setProfileTab('profile')

    // Clear search state to prevent data leak across accounts
    setSearchQuery('')
    setSearchInput('')
    setSearchError('')
    setSearchResults([])
    setSearchOpen(false)
  }

  const handleConfirmLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await handleLogout()
      setLogoutConfirmationOpen(false)
      setLoginOpen(false)
    } finally {
      setLoggingOut(false)
    }
  }

  const handleCancelLogout = () => {
    if (loggingOut) return
    setLogoutConfirmationOpen(false)
  }

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (logoutConfirmationOpen) {
          if (!loggingOut) setLogoutConfirmationOpen(false)
          return
        }
        closeImageViewer()
        setWriteReviewOpen(false)
        if (loginOpen) {
          setLoginOpen(false)
        }
        if (searchOpen) {
          handleCloseSearch()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [searchOpen, loginOpen])

  const checkReviewEligibility = async (targetProductId) => {
    if (!user) {
      return {
        eligible: false,
        reason: 'not_logged_in',
        message: 'Please log in to add a review.'
      };
    }

    try {
      const [ordersData, rentalsData] = await Promise.all([
        api.get('/orders'),
        api.get('/rentals/my').catch(() => ({ rentals: [] }))
      ]);

      const orders = ordersData?.orders;
      if (!Array.isArray(orders)) {
        return {
          eligible: false,
          reason: 'unavailable',
          message: 'Unable to verify order information. Please try again later.'
        };
      }

      const unified = [
        ...orders.map(o => ({ ...o, type: 'purchase' })),
        ...(rentalsData?.rentals || []).map(r => ({ ...r, type: 'rental' }))
      ];
      setMyOrders(unified);

      const targetIdStr = String(targetProductId || '').trim();

      // Find all orders (or rentals) that contain this product
      const matchingOrders = unified.filter(order => {
        if (order.type === 'rental') {
          const pField = order.product || order.productId;
          const pId = String(pField?._id || pField?.id || pField || '').trim();
          return pId === targetIdStr;
        }

        const items = order.items || order.orderItems || [];
        return items.some(item => {
          const pField = item.product || item.productId || item.id || item._id;
          if (!pField) return false;
          const pId = String(pField._id || pField.id || pField).trim();
          return pId === targetIdStr;
        });
      });

      // 1. Not purchased at all
      if (matchingOrders.length === 0) {
        return {
          eligible: false,
          reason: 'not_purchased',
          message: 'You can write a review only for products you have purchased.'
        };
      }

      // 2. Purchased, check if any order has been delivered
      const deliveredOrder = matchingOrders.find(order => {
        const statusStr = String(order.orderStatus || order.status || '').trim().toLowerCase();
        if (order.type === 'rental') {
          return ['delivered', 'completed', 'returned', 'active'].includes(statusStr);
        }
        return ['delivered', 'completed', 'received'].includes(statusStr);
      });

      if (!deliveredOrder) {
        return {
          eligible: false,
          reason: 'not_delivered',
          message: 'You can write a review after your order has been delivered.'
        };
      }

      // 3. Eligible (purchased and delivered)
      return {
        eligible: true,
        reason: 'eligible',
        message: ''
      };
    } catch (err) {
      console.error('Error checking review eligibility:', err);
      return {
        eligible: false,
        reason: 'unavailable',
        message: 'Unable to verify order information. Please try again later.'
      };
    }
  };

  const handleProductWriteReviewClick = async (e) => {
    e.preventDefault();
    setReviewEligibilityMessage('');

    if (!user) {
      setReviewEligibilityMessage('Please log in to add a review.');
      return;
    }

    if (reviewCheckingEligibility) return;
    setReviewCheckingEligibility(true);

    try {
      const eligibility = await checkReviewEligibility(imageViewerProduct._id);
      if (!eligibility.eligible) {
        // Requirements 2 & 3: Do not open review form
        setWriteReviewOpen(false);
        setReviewEligibilityMessage(eligibility.message);
        return;
      }

      // Requirement 8: Check existing reviews to prevent duplicate reviews
      let userReview = productPopupReviews.find(
        r => r.customerId?._id === user._id || r.customerId === user._id
      );

      if (!userReview) {
        try {
          const myRevRes = await api.get('/reviews/my-reviews');
          if (myRevRes?.reviews) {
            const found = myRevRes.reviews.find(
              r => String(r.productId?._id || r.productId) === String(imageViewerProduct._id)
            );
            if (found) userReview = found;
          }
        } catch {
          // Gracefully continue
        }
      }

      setReviewForm({
        rating: userReview ? userReview.rating : 5,
        comment: userReview ? userReview.comment : '',
        productId: imageViewerProduct._id,
        reviewId: userReview ? userReview._id : null
      });

      setReviewSubmitMessage('');
      // Requirement 5: Open review form directly for eligible customers
      setWriteReviewOpen(true);
    } catch (err) {
      setWriteReviewOpen(false);
      setReviewEligibilityMessage('Unable to verify order information. Please try again later.');
    } finally {
      setReviewCheckingEligibility(false);
    }
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (reviewSubmitting) return; // Prevent duplicate submissions while request is processing
    setReviewSubmitMessage('');
    if (!reviewForm.productId) {
      setReviewSubmitMessage('Please select a product.');
      return;
    }
    if (!reviewForm.rating || reviewForm.rating < 1 || reviewForm.rating > 5) {
      setReviewSubmitMessage('Rating must be an integer between 1 and 5');
      return;
    }
    if (!reviewForm.comment || !reviewForm.comment.trim()) {
      setReviewSubmitMessage('Review comment is required');
      return;
    }

    setReviewSubmitting(true);

    // Final eligibility check before submission
    if (!reviewForm.reviewId) {
      const eligibility = await checkReviewEligibility(reviewForm.productId);
      if (!eligibility.eligible) {
        setReviewSubmitMessage(eligibility.message || 'You can only review products you have purchased and received');
        setReviewSubmitting(false);
        return;
      }
    }

    try {
      await api.post(`/reviews/product/${reviewForm.productId}`, {
        rating: reviewForm.rating,
        comment: reviewForm.comment.trim(),
      });
      // Show consistent success message for first and subsequent submissions
      setReviewSubmitMessage('Review added successfully.');
      setTimeout(() => {
        setWriteReviewOpen(false);
        setReviewSubmitMessage('');
        setReviewRefreshTrigger(prev => prev + 1);
      }, 2000);
    } catch (err) {
      setReviewSubmitMessage(errorMessage(err));
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleAppReviewSubmit = async (e) => {
    e.preventDefault();
    if (appReviewSubmitting) return; // Prevent duplicate submissions while request is processing
    setAppReviewSubmitMessage('');
    if (!appReviewForm.rating || appReviewForm.rating < 1 || appReviewForm.rating > 5) {
      setAppReviewSubmitMessage('Rating (1-5) and review are required.');
      return;
    }
    if (!appReviewForm.comment || !appReviewForm.comment.trim()) {
      setAppReviewSubmitMessage('Rating (1-5) and review are required.');
      return;
    }
    setAppReviewSubmitting(true);
    try {
      await api.post('/app-reviews', {
        rating: appReviewForm.rating,
        comment: appReviewForm.comment.trim(),
      });
      // Show consistent success message for first and subsequent submissions
      setAppReviewSubmitMessage('Review added successfully.');
      setTimeout(() => {
        setWriteAppReviewOpen(false);
        setAppReviewSubmitMessage('');
        setAppReviewForm({ rating: 5, comment: '' });
        setReviewRefreshTrigger(prev => prev + 1);
      }, 2000);
    } catch (err) {
      setAppReviewSubmitMessage(errorMessage(err));
    } finally {
      setAppReviewSubmitting(false);
    }
  };


  const handleCouponInput = (event) => {
    setCouponCode(event.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16))
    setCouponMessage('')
  }

  return (
    <>
      <ClickAnimation />
      <div className={`site-shell ${isDedicatedListing ? 'dedicated-listing-shell' : ''}`}>
        <header className="site-header">
          <button className="icon-button mobile-menu" type="button" onClick={() => { setMenuOpen(!menuOpen); setCategoriesOpen(false) }} aria-label="Toggle menu">{menuOpen ? <X /> : <Menu />}</button>
            <a className="brand varnika-brand" href="/" onClick={(e) => { e.preventDefault(); closeImageViewer(); handleResetToAllPieces(); window.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label="VARNIKA FINE JEWELLERY">
            <div className="brand-flower-icon" aria-hidden="true">
              <img src="/varnika-flower.png" alt="Varnika" className="brand-flower-img brand-logo-img" />
            </div>
            <div className="brand-text">
              <span className="brand-title">VARNIKA</span>
              <span className="brand-sub">FINE JEWELLERY</span>
            </div>
          </a>
          <div className="header-actions">
            <div
              className="header-search-wrap"
              ref={searchContainerRef}
            >
              <div className="header-search-field">
                <button
                  className="header-search-icon-btn"
                  type="button"
                  onClick={() => {
                    if (searchInput.trim()) {
                      executeSearch(searchInput);
                    } else {
                      searchInputRef.current?.focus();
                    }
                  }}
                  aria-label="Search jewellery"
                >
                  <Search size={16} />
                </button>
                <input
                  ref={searchInputRef}
                  type="text"
                  className="header-search-input"
                  placeholder="Find your piece"
                  aria-label="Search jewellery"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setSearchError('');
                    setSearchOpen(Boolean(e.target.value.trim()));
                  }}
                  onFocus={() => {
                    if (searchInput.trim() && searchInput.trim() !== searchQuery.trim()) {
                      setSearchOpen(true);
                    }
                  }}
                  onKeyDown={handleSearchKeyDown}
                />
                {(searchInput || searchQuery) && (
                  <button
                    className="header-search-clear-btn"
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Suggestions Dropdown beneath the expanding search field */}
              {searchOpen && searchInput.trim() !== '' && (
                <div className="header-search-dropdown" role="region" aria-label="Search suggestions">
                  {searchLoading ? (
                    <div className="header-search-loading">
                      {[1, 2, 3].map(i => (
                        <div key={i} className="header-search-skeleton-row">
                          <div className="skeleton-pulse header-search-skel-thumb" />
                          <div className="header-search-skel-lines">
                            <div className="skeleton-pulse header-search-skel-title" />
                            <div className="skeleton-pulse header-search-skel-sub" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : searchError ? (
                    <div className="header-search-error-msg">{searchError}</div>
                  ) : searchResults.length === 0 && autocompleteCategorySuggestions.length === 0 ? (
                    <div className="header-search-empty">
                      <p className="header-search-empty-title">No suggestions found</p>
                      <p className="header-search-empty-sub">Try another product or category name.</p>
                    </div>
                  ) : (
                    <div className="header-search-results-list">
                      {searchResults.length > 0 && <>
                        <div className="header-search-results-header">Product suggestions</div>
                        <div className="header-search-results-items">
                        {searchResults.map(product => (
                          <div
                            key={product._id}
                            className="header-search-item"
                            onClick={() => {
                              handleCloseSearch();
                              openImageViewer(product);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleCloseSearch();
                                openImageViewer(product);
                              }
                            }}
                          >
                            <img
                              src={product.image}
                              alt={product.name}
                              className="header-search-item-img"
                              onError={(e) => { e.currentTarget.src = FALLBACK_PRODUCT_IMAGE; }}
                            />
                            <div className="header-search-item-details">
                              <span className="header-search-item-title">{product.name}</span>
                              <div className="header-search-item-badges">
                                <span className="header-search-badge-cat">{resolveCategoryName(product.category, categories)}</span>
                                {product.isRental && (
                                  <span className="header-search-badge-rental">Rental</span>
                                )}
                              </div>
                            </div>
                            <span className="header-search-item-price">{product.price}</span>
                          </div>
                        ))}
                        </div>
                      </>}
                      {autocompleteCategorySuggestions.length > 0 && <div className="header-search-category-suggestions">
                        <div className="header-search-results-header">Categories</div>
                        {autocompleteCategorySuggestions.map(cat => (
                          <button
                            key={cat._id}
                            type="button"
                            className="header-search-category-suggestion"
                            onClick={() => handleSelectCategory(cat.name)}
                          >
                            {cat.name}<ArrowRight size={13} />
                          </button>
                        ))}
                      </div>}
                      {searchResults.length > 0 && <button
                        type="button"
                        className="header-search-view-all-btn"
                        onClick={() => executeSearch(searchInput)}
                      >
                        <span>View all matching results</span>
                        <ArrowRight size={13} />
                      </button>}
                    </div>
                  )}
                </div>
              )}
            </div>
            <button
              className={`icon-button header-filter-btn ${category !== 'All pieces' ? 'active-filter' : ''}`}
              type="button"
              onClick={handleOpenFilter}
              aria-label="Filter products by category"
              title={category !== 'All pieces' ? `Filtered by ${resolveCategoryName(category, categories)}` : 'Filter by category'}
            >
              <SlidersHorizontal size={18} />
              {category !== 'All pieces' && (
                <span className="filter-active-indicator" aria-label="Filter active" />
              )}
            </button>
            <NotificationBell
              user={user}
              onOpenLogin={() => { setLoginOpen(true); setAuthError(''); }}
              onNavigate={handleNotificationNavigate}
            />
            <button className="icon-button" type="button" onClick={() => { setLoginOpen(true); setAuthError(''); }} aria-label="Account"><UserRound size={19} /></button>
          </div>
        </header>

        {menuOpen && (
          <div className="menu-panel">
            <button
              className="menu-section-link menu-filter-trigger"
              type="button"
              onClick={() => {
                setMenuOpen(false);
                handleOpenFilter();
              }}
            >
              <SlidersHorizontal size={17} />
              <span>Browse Categories & Filter</span>
            </button>
            <button
              className={`menu-section-link ${discoveryTab === 'new-arrivals' ? 'active' : ''}`}
              type="button"
              onClick={() => { handleSelectDiscoveryTab('new-arrivals'); document.getElementById('discovery')?.scrollIntoView({ behavior: 'smooth' }) }}
            >
              New arrivals
            </button>
            <button
              className={`menu-section-link ${discoveryTab === 'best-sellers' ? 'active' : ''}`}
              type="button"
              onClick={() => { handleSelectDiscoveryTab('best-sellers'); document.getElementById('discovery')?.scrollIntoView({ behavior: 'smooth' }) }}
            >
              Best sellers
            </button>
            <button
              className={`menu-section-link ${discoveryTab === 'rental-collection' || category?.toLowerCase() === 'rentals' ? 'active' : ''}`}
              type="button"
              onClick={() => {
                closeImageViewer();
                handleExploreRentals();
                setMenuOpen(false);
              }}
            >
              Rental collection
            </button>
            <a className="menu-section-link" href="#story" onClick={event => { event.preventDefault(); closeImageViewer(); handleNavigateToSection('story') }}>Our story</a>
          </div>
        )}

        {loginOpen && user && (
          <div className="profile-fullscreen-view" role="dialog" aria-modal="true" aria-label="Customer Profile">
            {/* Sticky Header Bar */}
            <header className="profile-fullscreen-header">
              <div className="profile-fs-header-inner">
                <button
                  type="button"
                  className="profile-fs-back-btn"
                  onClick={() => setLoginOpen(false)}
                  aria-label="Back to Shopping"
                >
                  <ArrowLeft size={16} />
                  <span>Back to Shopping</span>
                </button>

                <div className="profile-fs-brand">
                  <div className="brand-flower-icon" aria-hidden="true">
                    <img src="/varnika-flower.png" alt="Varnika" className="brand-flower-img brand-logo-img" />
                  </div>
                  <div className="brand-text">
                    <span className="brand-title">VARNIKA</span>
                    <span className="brand-sub">FINE JEWELLERY</span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <NotificationBell
                    user={user}
                    onOpenLogin={() => { setLoginOpen(true); setAuthError(''); }}
                    onNavigate={handleNotificationNavigate}
                  />
                </div>
              </div>
            </header>

            {/* Hero Header Banner */}
            <div className="profile-fs-hero">
              <div className="profile-fs-hero-inner">
                <div className="profile-fs-user-badge">
                  <div className="profile-fs-avatar">
                    {(user.name || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="profile-fs-user-meta">
                    <div className="profile-fs-name-row">
                      <h1 className="profile-fs-name">{user.name}</h1>
                    </div>
                    <p className="profile-fs-email">{user.email}</p>
                  </div>
                </div>

                <div className="profile-fs-quick-stats">
                  <div className="profile-stat-pill" onClick={() => setProfileTab('orders')} role="button" tabIndex={0}>
                    <span className="stat-label">Orders</span>
                    <strong className="stat-val">{myOrders.length}</strong>
                  </div>
                  <div className="profile-stat-pill" onClick={() => setProfileTab('refer')} role="button" tabIndex={0}>
                    <span className="stat-label">Reward Points</span>
                    <strong className="stat-val highlight">{profileData.rewardPoints || 0}</strong>
                  </div>
                  <div className="profile-stat-pill" onClick={() => setProfileTab('refer')} role="button" tabIndex={0}>
                    <span className="stat-label">Referral Code</span>
                    <strong className="stat-val code">{profileData.referralCode || 'N/A'}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Navigation Tabs Bar */}
            <div className="profile-fs-nav-bar">
              <div className="profile-fs-nav-inner">
                <nav className="profile-fs-tabs" aria-label="Profile navigation">
                  <button
                    type="button"
                    className={`profile-fs-tab ${profileTab === 'profile' ? 'active' : ''}`}
                    onClick={() => setProfileTab('profile')}
                  >
                    <UserRound size={17} />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    className={`profile-fs-tab ${profileTab === 'orders' ? 'active' : ''}`}
                    onClick={() => setProfileTab('orders')}
                  >
                    <ShoppingBag size={17} />
                    <span>My Orders</span>
                    {myOrders.length > 0 && <span className="profile-fs-tab-count">{myOrders.length}</span>}
                  </button>
                  <button
                    type="button"
                    className={`profile-fs-tab ${profileTab === 'refer' ? 'active' : ''}`}
                    onClick={() => setProfileTab('refer')}
                  >
                    <Sparkles size={17} />
                    <span>Refer & Earn</span>
                    {(profileData.rewardPoints || 0) > 0 && (
                      <span className="profile-fs-tab-count points">{profileData.rewardPoints} pts</span>
                    )}
                  </button>
                </nav>
              </div>
            </div>

            {/* Main Content Area */}
            <main className="profile-fs-main">
              <div className="profile-fs-container">
                {profileTab === 'profile' && (
                  <>
                    {!showChangePassword && !showRegisterInProfile ? (
                      <div className="profile-overview-grid">
                        {/* Personal Details Card */}
                        <div className="profile-card">
                          <div className="profile-card-header">
                            <div className="profile-card-header-icon">
                              <UserRound size={18} />
                            </div>
                            <div>
                              <h3 className="profile-card-title">Personal Details</h3>
                              <p className="profile-card-subtitle">Your identity and verified contact details</p>
                            </div>
                          </div>

                          <div className="profile-info-list">
                            <div className="profile-info-row">
                              <span className="profile-info-label">Full Name</span>
                              <div className="profile-info-val-wrap">
                                <span className="profile-info-value">{user.name}</span>
                              </div>
                            </div>

                            <div className="profile-info-row">
                              <span className="profile-info-label">Email Address</span>
                              <div className="profile-info-val-wrap">
                                <span className="profile-info-value">{user.email}</span>
                                <span className="profile-verified-badge"><BadgeCheck size={13} /> Verified</span>
                              </div>
                            </div>

                            <div className="profile-info-row profile-phone-row">
                              <div className="profile-phone-header">
                                <span className="profile-info-label">Phone Number</span>
                                {!isEditingPhone && (
                                  <button
                                    type="button"
                                    className="profile-inline-edit-btn"
                                    onClick={() => { setEditPhoneValue(profileData.phone || ''); setIsEditingPhone(true); }}
                                  >
                                    {profileData.phone ? 'Edit' : 'Add Phone'}
                                  </button>
                                )}
                              </div>

                              {!isEditingPhone && profileData.phone ? (
                                <div className="profile-info-val-wrap">
                                  <span className="profile-info-value">{profileData.phone}</span>
                                </div>
                              ) : !isEditingPhone ? (
                                <p className="profile-empty-text">No phone number on file. Click 'Add Phone' above to add one.</p>
                              ) : (
                                <form
                                  onSubmit={async (e) => {
                                    e.preventDefault();
                                    setPhoneSaveError('');
                                    setProfileMessage('');

                                    const phoneRegex = /^\+?[\d\s-]{10,15}$/;
                                    if (!phoneRegex.test(editPhoneValue)) {
                                      return setPhoneSaveError('Please enter a valid phone number');
                                    }

                                    setPhoneSaveLoading(true);
                                    try {
                                      const payload = {
                                        name: profileData.name,
                                        phone: editPhoneValue,
                                        address: profileData.address
                                      };
                                      await api.put('/customer/profile', payload);
                                      setProfileData({ ...profileData, phone: editPhoneValue });
                                      setIsEditingPhone(false);
                                      setProfileMessage('Phone number saved successfully');
                                    } catch (err) {
                                      setPhoneSaveError(errorMessage(err) || 'Failed to save phone number');
                                    } finally {
                                      setPhoneSaveLoading(false);
                                    }
                                  }}
                                  className="profile-phone-form"
                                >
                                  <input
                                    type="tel"
                                    required
                                    placeholder="Enter your phone number (e.g. +91 9876543210)"
                                    value={editPhoneValue}
                                    onChange={(e) => setEditPhoneValue(e.target.value)}
                                    className="profile-input"
                                  />
                                  {phoneSaveError && <p className="profile-form-error">{phoneSaveError}</p>}
                                  <div className="profile-phone-actions">
                                    <button type="submit" className="primary-button profile-save-btn" disabled={phoneSaveLoading}>
                                      {phoneSaveLoading ? 'Saving...' : 'Save Phone Number'}
                                    </button>
                                    <button type="button" onClick={() => setIsEditingPhone(false)} className="profile-cancel-btn">
                                      Cancel
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          </div>

                          {profileMessage && <p className="profile-success-alert">{profileMessage}</p>}
                        </div>

                        {/* Account Actions Card */}
                        <div className="profile-card">
                          <div className="profile-card-header">
                            <div className="profile-card-header-icon">
                              <ShieldCheck size={18} />
                            </div>
                            <div>
                              <h3 className="profile-card-title">Security & Account</h3>
                              <p className="profile-card-subtitle">Manage credentials and session access</p>
                            </div>
                          </div>

                          <div className="profile-actions-stack">
                            <div className="profile-action-item">
                              <div className="profile-action-info">
                                <h4>Password Security</h4>
                                <p>Change your password regularly to keep your account safe.</p>
                              </div>
                              <button
                                className="secondary-button"
                                type="button"
                                onClick={() => { resetCpState(); setShowChangePassword(true); }}
                              >
                                Change Password
                              </button>
                            </div>

                            <div className="profile-action-item">
                              <div className="profile-action-info">
                                <h4>Register Another Account</h4>
                                <p>Create a separate Varnika account for a family member or gift registry.</p>
                              </div>
                              <button
                                className="secondary-button"
                                type="button"
                                onClick={() => {
                                  setAuthError('');
                                  setNameError('');
                                  setEmailError('');
                                  setPasswordError('');
                                  setConfirmPassword('');
                                  setConfirmPasswordError('');
                                  setShowRegisterInProfile(true);
                                  setAuthMode('register');
                                }}
                              >
                                Create New Account
                              </button>
                            </div>

                            <div className="profile-action-item danger-item">
                              <div className="profile-action-info">
                                <h4>Session Logout</h4>
                                <p>End your active session on this device safely.</p>
                              </div>
                              <button
                                className="profile-danger-button"
                                type="button"
                                onClick={() => setLogoutConfirmationOpen(true)}
                              >
                                <LogOut size={15} /> Log Out
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : showChangePassword ? (
                      <div className="profile-form-container">
                        <div className="profile-form-card">
                          <div className="profile-card-header">
                            <div className="profile-card-header-icon">
                              <ShieldCheck size={18} />
                            </div>
                            <div>
                              <h3 className="profile-card-title">Change Password</h3>
                              <p className="profile-card-subtitle">Enter your old password and choose a new password.</p>
                            </div>
                          </div>

                          {cpError && <p className="auth-error" role="alert">{cpError}</p>}
                          {cpMessage && <p className="profile-success-alert">{cpMessage}</p>}

                          <form onSubmit={handleSaveChangePassword} noValidate className="profile-cp-form">
                            <div className="field">
                              <label htmlFor="cp-current">Current / Old Password</label>
                              <div className="profile-input-wrapper">
                                <input
                                  id="cp-current"
                                  type={cpShowCurrent ? "text" : "password"}
                                  placeholder="Enter current password"
                                  value={cpForm.currentPassword}
                                  onChange={(e) => {
                                    setCpForm({ ...cpForm, currentPassword: e.target.value });
                                    if (cpFieldErrors.currentPassword) setCpFieldErrors(prev => ({ ...prev, currentPassword: '' }));
                                    if (cpError) setCpError('');
                                  }}
                                  className="profile-input"
                                  style={{ borderColor: cpFieldErrors.currentPassword ? '#d9534f' : '' }}
                                />
                                <button
                                  type="button"
                                  onClick={() => setCpShowCurrent(!cpShowCurrent)}
                                  aria-label={cpShowCurrent ? "Hide current password" : "Show current password"}
                                  className="profile-eye-btn"
                                >
                                  {cpShowCurrent ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                              </div>
                              {cpFieldErrors.currentPassword && (
                                <p className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', margin: '4px 0 0 0' }}>{cpFieldErrors.currentPassword}</p>
                              )}
                            </div>

                            <div className="field">
                              <label htmlFor="cp-new">New Password</label>
                              <div className="profile-input-wrapper">
                                <input
                                  id="cp-new"
                                  type={cpShowNew ? "text" : "password"}
                                  placeholder="Enter new password (min. 6 characters)"
                                  value={cpForm.newPassword}
                                  onChange={(e) => {
                                    setCpForm({ ...cpForm, newPassword: e.target.value });
                                    if (cpFieldErrors.newPassword) setCpFieldErrors(prev => ({ ...prev, newPassword: '' }));
                                    if (cpError) setCpError('');
                                  }}
                                  className="profile-input"
                                  style={{ borderColor: cpFieldErrors.newPassword ? '#d9534f' : '' }}
                                />
                                <button
                                  type="button"
                                  onClick={() => setCpShowNew(!cpShowNew)}
                                  aria-label={cpShowNew ? "Hide new password" : "Show new password"}
                                  className="profile-eye-btn"
                                >
                                  {cpShowNew ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                              </div>
                              {cpFieldErrors.newPassword && (
                                <p className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', margin: '4px 0 0 0' }}>{cpFieldErrors.newPassword}</p>
                              )}
                            </div>

                            <div className="field">
                              <label htmlFor="cp-confirm">Confirm New Password</label>
                              <div className="profile-input-wrapper">
                                <input
                                  id="cp-confirm"
                                  type={cpShowConfirm ? "text" : "password"}
                                  placeholder="Re-enter new password"
                                  value={cpForm.confirmPassword}
                                  onChange={(e) => {
                                    setCpForm({ ...cpForm, confirmPassword: e.target.value });
                                    if (cpFieldErrors.confirmPassword) setCpFieldErrors(prev => ({ ...prev, confirmPassword: '' }));
                                    if (cpError) setCpError('');
                                  }}
                                  className="profile-input"
                                  style={{ borderColor: cpFieldErrors.confirmPassword ? '#d9534f' : '' }}
                                />
                                <button
                                  type="button"
                                  onClick={() => setCpShowConfirm(!cpShowConfirm)}
                                  aria-label={cpShowConfirm ? "Hide confirm password" : "Show confirm password"}
                                  className="profile-eye-btn"
                                >
                                  {cpShowConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                              </div>
                              {cpFieldErrors.confirmPassword && (
                                <p className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', margin: '4px 0 0 0' }}>{cpFieldErrors.confirmPassword}</p>
                              )}
                            </div>

                            <div className="profile-form-btn-row">
                              <button className="primary-button" type="submit" disabled={cpLoading}>
                                {cpLoading ? 'Saving Changes...' : 'Save Changes'}
                              </button>
                              <button
                                type="button"
                                onClick={() => { resetCpState(); setShowChangePassword(false); }}
                                className="profile-cancel-btn"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    ) : showRegisterInProfile ? (
                      <div className="profile-form-container">
                        <div className="profile-form-card">
                          <div className="profile-card-header">
                            <div className="profile-card-header-icon">
                              <UserRound size={18} />
                            </div>
                            <div>
                              <h3 className="profile-card-title">Create New Account</h3>
                              <p className="profile-card-subtitle">Register a new distinct account with Varnika Fine Jewellery.</p>
                            </div>
                          </div>

                          {authError && <p className="auth-error" role="alert">{authError}</p>}

                          <form onSubmit={async (e) => {
                            e.preventDefault();
                            setAuthError('');
                            setNameError('');
                            setEmailError('');
                            setPasswordError('');
                            setConfirmPasswordError('');

                            if (authLoading) return;

                            const nErr = validateName(authForm.name);
                            const eErr = validateEmail(authForm.email);
                            const pErr = validatePassword(authForm.password);
                            const cErr = !confirmPassword ? 'Please confirm your password.' : (confirmPassword !== authForm.password ? 'Passwords do not match.' : '');

                            if (nErr || eErr || pErr || cErr) {
                              if (nErr) setNameError(nErr);
                              if (eErr) setEmailError(eErr);
                              if (pErr) setPasswordError(pErr);
                              if (cErr) setConfirmPasswordError(cErr);
                              return;
                            }

                            setAuthLoading(true);
                            try {
                              const regPayload = { name: authForm.name.trim(), email: authForm.email.trim(), password: authForm.password };
                              const trimmedRef = (authForm.referralCode || '').trim();
                              if (trimmedRef) regPayload.referralCode = trimmedRef;
                              const data = await api.post('/auth/register', regPayload);
                              const { token, ...profile } = data;
                              setToken(token);
                              localStorage.setItem('jw_ecom_user', JSON.stringify(profile));
                              setUser(profile);
                              setAuthForm({ name: '', email: '', password: '', referralCode: '' });
                              setConfirmPassword('');
                              setNameError('');
                              setEmailError('');
                              setPasswordError('');
                              setLoginOpen(false);
                              setShowRegisterInProfile(false);
                            } catch (err) {
                              const errMessage = errorMessage(err);
                              setAuthError(errMessage);
                              if (errMessage.toLowerCase().includes('email')) {
                                setEmailError(errMessage);
                              }
                            } finally {
                              setAuthLoading(false);
                            }
                          }} noValidate className="profile-register-form">
                            <div className="field">
                              <label htmlFor="auth-name-profile">Full Name</label>
                              <input
                                id="auth-name-profile"
                                placeholder="Enter your full name"
                                value={authForm.name}
                                onChange={(event) => { setAuthForm((prev) => ({ ...prev, name: event.target.value })); setNameError(''); setAuthError(''); }}
                                onBlur={() => { if (authForm.name) setNameError(validateName(authForm.name)); }}
                                className="profile-input"
                                style={{ borderColor: nameError ? '#d9534f' : '' }}
                              />
                              {nameError && <p style={{ color: '#d9534f', fontSize: '0.85rem', margin: '4px 0 0 0' }}>{nameError}</p>}
                            </div>

                            <div className="field">
                              <label htmlFor="auth-email-profile">Email Address</label>
                              <input
                                id="auth-email-profile"
                                type="email"
                                placeholder="Enter your email address"
                                value={authForm.email}
                                onChange={(event) => { setAuthForm((prev) => ({ ...prev, email: event.target.value })); setEmailError(''); setAuthError(''); }}
                                onBlur={() => { if (authForm.email) setEmailError(validateEmail(authForm.email)); }}
                                className="profile-input"
                                style={{ borderColor: emailError ? '#d9534f' : '' }}
                              />
                              {emailError && <p style={{ color: '#d9534f', fontSize: '0.85rem', margin: '4px 0 0 0' }}>{emailError}</p>}
                            </div>

                            <div className="field">
                              <label htmlFor="auth-password-profile">Password</label>
                              <div className="profile-input-wrapper">
                                <input
                                  id="auth-password-profile"
                                  minLength="6"
                                  type={showPassword ? "text" : "password"}
                                  placeholder="Enter your password (min. 6 characters)"
                                  value={authForm.password}
                                  onChange={(event) => { setAuthForm((prev) => ({ ...prev, password: event.target.value })); setPasswordError(''); setAuthError(''); }}
                                  onBlur={() => { if (authForm.password) setPasswordError(validatePassword(authForm.password)); }}
                                  className="profile-input"
                                  style={{ width: '100%', paddingRight: '2.5rem', borderColor: passwordError ? '#d9534f' : '' }}
                                />
                                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} className="profile-eye-btn">
                                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                              </div>
                              {passwordError && <p style={{ color: '#d9534f', fontSize: '0.85rem', margin: '4px 0 0 0' }}>{passwordError}</p>}
                            </div>

                            <div className="field">
                              <label htmlFor="auth-confirm-password-profile">Confirm Password</label>
                              <div className="profile-input-wrapper">
                                <input
                                  id="auth-confirm-password-profile"
                                  type={showPassword ? 'text' : 'password'}
                                  autoComplete="new-password"
                                  value={confirmPassword}
                                  onChange={event => { setConfirmPassword(event.target.value); setConfirmPasswordError(''); setAuthError('') }}
                                  onBlur={() => setConfirmPasswordError(!confirmPassword ? 'Please confirm your password.' : confirmPassword !== authForm.password ? 'Passwords do not match.' : '')}
                                  className="profile-input"
                                  aria-invalid={Boolean(confirmPasswordError)}
                                  style={{ width: '100%', paddingRight: '2.5rem', borderColor: confirmPasswordError ? '#d9534f' : '' }}
                                />
                                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide confirm password' : 'Show confirm password'} className="profile-eye-btn">
                                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                              </div>
                              {confirmPasswordError && <p role="alert" style={{ color: '#d9534f', fontSize: '0.85rem', margin: '4px 0 0 0' }}>{confirmPasswordError}</p>}
                            </div>

                            <div className="field">
                              <label htmlFor="auth-referral-profile">REFERRAL CODE (OPTIONAL)</label>
                              <input
                                id="auth-referral-profile"
                                type="text"
                                placeholder="Enter referral code"
                                value={authForm.referralCode || ''}
                                onChange={(event) => {
                                  setAuthForm((prev) => ({ ...prev, referralCode: event.target.value }));
                                  setAuthError('');
                                }}
                                className="profile-input"
                                autoComplete="off"
                              />
                            </div>

                            <div className="profile-form-btn-row">
                              <button className="primary-button" type="submit" disabled={authLoading}>
                                {authLoading ? 'Please wait...' : 'Create Account'}
                              </button>
                              <button type="button" onClick={() => { setShowRegisterInProfile(false); setNameError(''); setEmailError(''); setPasswordError(''); setConfirmPassword(''); setConfirmPasswordError(''); setAuthError(''); }} className="profile-cancel-btn">
                                Cancel
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    ) : null}
                  </>
                )}

                {profileTab === 'orders' && (
                  <div className="profile-orders-section">
                    <div className="profile-orders-header">
                      <div>
                        <h2 className="profile-section-title">Order History</h2>
                        <p className="profile-section-subtitle">Track your purchases and view rental details</p>
                      </div>
                      <span className="profile-orders-count-tag">
                        {orderSearchQuery.trim()
                          ? `${filteredOrders.length} of ${myOrders.length} ${myOrders.length === 1 ? 'Order' : 'Orders'}`
                          : `${myOrders.length} ${myOrders.length === 1 ? 'Order' : 'Orders'}`}
                      </span>
                    </div>

                    {!ordersLoading && myOrders.length > 0 && (
                      <div className="profile-order-search-wrap">
                        <div className="profile-order-search-inner">
                          <Search size={18} className="profile-order-search-icon" aria-hidden="true" />
                          <input
                            type="text"
                            value={orderSearchQuery}
                            onChange={(e) => setOrderSearchQuery(e.target.value)}
                            placeholder="Search by order ID or product name…"
                            className="profile-order-search-input"
                            aria-label="Search orders"
                            style={{ border: 'none', outline: 'none', boxShadow: 'none', background: 'transparent' }}
                          />
                          {orderSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setOrderSearchQuery('')}
                              className="profile-order-search-clear-btn"
                              aria-label="Clear order search"
                              title="Clear search"
                            >
                              <X size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {ordersLoading ? (
                      <div className="profile-orders-stack">
                        {[1, 2].map((i) => (
                          <div key={i} className="profile-order-card skeleton-card">
                            <div className="order-skeleton-header">
                              <div className="skeleton-pulse" style={{ height: '20px', width: '30%', backgroundColor: 'var(--line)', borderRadius: '4px' }}></div>
                              <div className="skeleton-pulse" style={{ height: '20px', width: '20%', backgroundColor: 'var(--line)', borderRadius: '4px' }}></div>
                              <div className="skeleton-pulse" style={{ height: '20px', width: '25%', backgroundColor: 'var(--line)', borderRadius: '4px' }}></div>
                            </div>
                            <div style={{ padding: '1.5rem', display: 'flex', gap: '1.5rem', alignItems: 'center' }}>
                              <div className="skeleton-pulse" style={{ width: '80px', height: '80px', borderRadius: '6px', backgroundColor: 'var(--line)' }}></div>
                              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                                <div className="skeleton-pulse" style={{ height: '20px', width: '40%', backgroundColor: 'var(--line)', borderRadius: '4px' }}></div>
                                <div className="skeleton-pulse" style={{ height: '16px', width: '25%', backgroundColor: 'var(--line)', borderRadius: '4px' }}></div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : myOrders.length === 0 ? (
                      <div className="profile-orders-empty">
                        <div className="profile-empty-icon-wrap">
                          <ShoppingBag size={48} />
                        </div>
                        <h3>No orders yet</h3>
                        <p>You haven't placed any orders yet. Discover our curated collection of timeless jewellery.</p>
                        <button className="primary-button" type="button" onClick={() => setLoginOpen(false)}>Start shopping</button>
                      </div>
                    ) : filteredOrders.length === 0 ? (
                      <div className="profile-orders-empty profile-orders-search-empty">
                        <div className="profile-empty-icon-wrap">
                          <Search size={36} />
                        </div>
                        <h3>No orders found</h3>
                        <p>No orders matched "{orderSearchQuery}". Try a different search by order ID, product name, status, or date.</p>
                        <button
                          className="primary-button"
                          type="button"
                          onClick={() => setOrderSearchQuery('')}
                          style={{ marginTop: '0.5rem' }}
                        >
                          Clear Search
                        </button>
                      </div>
                    ) : (
                      <div className="profile-orders-stack">
                        {filteredOrders.map(order => {
                          const isRental = order.type === 'rental';
                          const isExpanded = expandedOrders.includes(order._id);

                          const getStatusColor = (status) => {
                            const s = (status || '').toLowerCase();
                            if (s.includes('cancel')) return '#d9534f';
                            if (s.includes('deliver') || s.includes('return')) return '#5cb85c';
                            if (s.includes('ship') || s.includes('active') || s.includes('approve')) return '#0275d8';
                            if (s.includes('process')) return '#f0ad4e';
                            return '#777';
                          }

                          const purchaseSteps = ["Order Placed", "Confirmed", "Processing", "Shipped", "Delivered"];
                          const currentStepIndex = purchaseSteps.indexOf(order.orderStatus);

                          if (isRental) {
                            const isTargeted = highlightedOrderId === order._id
                            return (
                              <article
                                key={order._id}
                                id={`order-card-${order._id}`}
                                className={`profile-order-card rental-card ${isTargeted ? 'highlight-target-order' : ''}`}
                              >
                                <div className="profile-order-header">
                                  <div>
                                    <h3 style={{ margin: '0 0 0.2rem', fontSize: '1rem', color: 'var(--ink)' }}>RENTAL DETAILS</h3>
                                    <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--muted)', fontFamily: 'monospace' }}>#{order._id.toUpperCase()}</p>
                                  </div>
                                  <div style={{ textAlign: 'right' }}>
                                    <span style={{ display: 'inline-block', padding: '0.4rem 1rem', borderRadius: '20px', fontSize: '0.8rem', fontWeight: '600', backgroundColor: getStatusColor(order.status) + '20', color: getStatusColor(order.status), textTransform: 'uppercase' }}>
                                      {order.status}
                                    </span>
                                  </div>
                                </div>

                                <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem' }}>
                                    <div>
                                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Customer</p>
                                      <p style={{ margin: '0 0 0.2rem', fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{user?.name}</p>
                                      <p style={{ margin: '0 0 0.2rem', fontSize: '0.9rem' }}>{user?.phone || 'Not available'}</p>
                                      <p style={{ margin: 0, fontSize: '0.9rem' }}>{user?.email}</p>
                                    </div>
                                    <div>
                                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Rental Product</p>
                                      <div style={{ display: 'flex', gap: '1rem', alignItems: 'start' }}>
                                        <img src={order.productId?.image || FALLBACK_PRODUCT_IMAGE} alt={order.productId?.name} style={{ width: '60px', height: '60px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--line)' }} />
                                        <div>
                                          <p style={{ margin: '0 0 0.2rem', fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{order.productId?.name}</p>
                                          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)' }}>₹{order.productId?.price?.toLocaleString('en-IN')}</p>
                                          <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', fontWeight: '600', color: 'var(--coral)' }}>₹{order.rentalFee?.toLocaleString('en-IN')} (Rental Fee)</p>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  <div style={{ height: '1px', backgroundColor: 'var(--line)' }}></div>

                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1.5rem' }}>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Rental Start</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{new Date(order.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                    </div>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Booked On</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{new Date(order.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                    </div>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Expected Return</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{new Date(order.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                    </div>
                                  </div>

                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1.5rem' }}>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Rental Days</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{Math.max(1, Math.ceil((new Date(order.endDate) - new Date(order.startDate)) / (1000 * 60 * 60 * 24)))} days</p>
                                    </div>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Rental Amount</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>₹{order.rentalFee?.toLocaleString('en-IN')}</p>
                                    </div>
                                    <div>
                                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Deposit</p>
                                      <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>₹{order.depositAmount?.toLocaleString('en-IN')}</p>
                                    </div>
                                  </div>

                                  <div style={{ height: '1px', backgroundColor: 'var(--line)' }}></div>

                                  <div>
                                    <p style={{ margin: '0 0 0.8rem', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                      ✓ Return Information
                                    </p>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1.5rem', backgroundColor: 'var(--cream)', padding: '1.2rem', borderRadius: '4px', border: '1px solid var(--line)' }}>
                                      {order.status === 'Returned' ? (
                                        <>
                                          <div>
                                            <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Condition</p>
                                            <p style={{ margin: 0, fontWeight: '600', fontSize: '0.9rem', color: 'var(--ink)' }}>Returned</p>
                                          </div>
                                          <div>
                                            <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Deposit Refunded</p>
                                            <p style={{ margin: 0, fontWeight: '600', fontSize: '0.9rem', color: 'var(--ink)' }}>₹{order.depositAmount?.toLocaleString('en-IN')}</p>
                                          </div>
                                        </>
                                      ) : (
                                        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', fontStyle: 'italic', gridColumn: '1 / -1' }}>
                                          Not yet returned. Return information will appear here once the item is returned.
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </article>
                            );
                          }

                          const isTargeted = highlightedOrderId === order._id
                          return (
                            <article
                              key={order._id}
                              id={`order-card-${order._id}`}
                              className={`profile-order-card ${isTargeted ? 'highlight-target-order' : ''}`}
                            >
                              <div className="profile-order-header">
                                <div>
                                  <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)', opacity: 0.8 }}>Order Date</p>
                                  <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>{new Date(order.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}</p>
                                </div>
                                <div>
                                  <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)', opacity: 0.8 }}>Total Amount</p>
                                  <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', color: 'var(--ink)' }}>₹{order.totalAmount.toLocaleString('en-IN')}</p>
                                </div>
                                <div>
                                  <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)', opacity: 0.8 }}>Order ID</p>
                                  <p style={{ margin: 0, fontWeight: '600', fontSize: '0.95rem', fontFamily: 'monospace', color: 'var(--ink)' }}>#{order._id.slice(-8).toUpperCase()}</p>
                                </div>
                                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center' }}>
                                  <span style={{ display: 'inline-block', padding: '0.35rem 0.9rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: '600', backgroundColor: getStatusColor(order.orderStatus) + '20', color: getStatusColor(order.orderStatus) }}>
                                    {order.orderStatus}
                                  </span>
                                </div>
                              </div>

                              <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                  {order.items.slice(0, isExpanded ? order.items.length : 2).map(item => {
                                    const prodDetails = products.find(p => p._id === item.productId);
                                    const itemImg = prodDetails?.image || FALLBACK_PRODUCT_IMAGE;
                                    return (
                                      <div key={item._id} style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                        <img src={itemImg} alt={item.productName} style={{ width: '80px', height: '80px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--line)' }} />
                                        <div style={{ flex: 1, minWidth: '150px' }}>
                                          <h4 style={{ margin: '0 0 0.4rem', fontSize: '1.1rem', color: 'var(--ink)' }}>{item.productName}</h4>
                                          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)' }}>Qty: {item.quantity}</p>
                                        </div>
                                        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.4rem' }}>
                                          <div style={{ fontWeight: '600', fontSize: '1rem', color: 'var(--ink)' }}>
                                            ₹{(item.price * item.quantity).toLocaleString('en-IN')}
                                          </div>
                                          {canCancelOrder(order) && (
                                            <button
                                              type="button"
                                              className="cancel-order-button"
                                              onClick={() => setConfirmCancelOrder(order)}
                                              disabled={cancellingOrderId === order._id}
                                            >
                                              Cancel Order
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    )
                                  })}
                                  {!isExpanded && order.items.length > 2 && (
                                    <p style={{ fontSize: '0.9rem', color: 'var(--muted)', opacity: 0.8, margin: 0 }}>+ {order.items.length - 2} more item(s)</p>
                                  )}
                                </div>

                                {isExpanded && (
                                  <div style={{ borderTop: '1px solid var(--line)', paddingTop: '1.5rem', marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

                                    {order.orderStatus !== 'Cancelled' && currentStepIndex >= 0 && (
                                      <div className="order-progress" style={{ display: 'flex', justifyContent: 'space-between', position: 'relative', margin: '0.5rem 0 1.5rem' }}>
                                        <div style={{ position: 'absolute', top: '12px', left: '10%', right: '10%', height: '2px', backgroundColor: 'var(--line)', zIndex: 1 }} />
                                        <div style={{ position: 'absolute', top: '12px', left: '10%', width: `${Math.max(0, currentStepIndex) * 20}%`, height: '2px', backgroundColor: '#5cb85c', zIndex: 1, transition: 'width 0.3s' }} />

                                        {purchaseSteps.map((step, idx) => (
                                          <div key={step} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 2, flex: 1 }}>
                                            <div style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: idx <= currentStepIndex ? '#5cb85c' : 'var(--cream)', border: idx <= currentStepIndex ? 'none' : '2px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: idx <= currentStepIndex ? '#fff' : 'transparent', fontSize: '0.75rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
                                              {idx <= currentStepIndex ? '✓' : ''}
                                            </div>
                                            <span style={{ fontSize: '0.75rem', textAlign: 'center', color: idx <= currentStepIndex ? 'var(--ink)' : 'var(--muted)', opacity: idx <= currentStepIndex ? 1 : 0.5, fontWeight: idx <= currentStepIndex ? '600' : 'normal' }}>{step}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem' }}>
                                      <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '0.8rem', backgroundColor: 'var(--cream)', padding: '1.2rem', borderRadius: '6px', border: '1px solid var(--line)' }}>
                                        <h5 style={{ margin: '0', fontSize: '0.9rem', color: 'var(--ink)', opacity: 0.8, textTransform: 'uppercase' }}>Tracking Information</h5>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2rem' }}>
                                          <div>
                                            <p style={{ margin: '0 0 0.2rem', fontSize: '0.8rem', color: 'var(--muted)' }}>Courier</p>
                                            <p style={{ margin: 0, fontWeight: '600', color: 'var(--ink)' }}>{order.courier || 'N/A'}</p>
                                          </div>
                                          <div>
                                            <p style={{ margin: '0 0 0.2rem', fontSize: '0.8rem', color: 'var(--muted)' }}>Tracking Number</p>
                                            <p style={{ margin: 0, fontWeight: '600', fontFamily: 'monospace', color: 'var(--ink)' }}>{order.trackingNumber || <span style={{ fontStyle: 'italic', fontWeight: 'normal', color: 'var(--muted)' }}>Tracking information not available yet.</span>}</p>
                                          </div>
                                        </div>
                                      </div>

                                      <div>
                                        <h5 style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', color: 'var(--ink)', opacity: 0.8, textTransform: 'uppercase' }}>Delivery Address</h5>
                                        <p style={{ margin: 0, fontSize: '0.95rem', lineHeight: '1.5', color: 'var(--muted)' }}>
                                          {order.shippingAddress.street}<br />
                                          {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.pincode}<br />
                                          Phone: {order.phone}
                                        </p>
                                      </div>

                                      <div>
                                        <h5 style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', color: 'var(--ink)', opacity: 0.8, textTransform: 'uppercase' }}>Payment Details</h5>
                                        <div style={{ fontSize: '0.95rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <span>Payment Status:</span>
                                            <strong style={{ color: order.paymentStatus === 'Paid' ? '#5cb85c' : 'inherit' }}>{order.paymentStatus || 'Pending'}</strong>
                                          </div>
                                          {order.originalAmount && order.originalAmount > order.totalAmount && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--muted)' }}>
                                              <span>Subtotal:</span>
                                              <span>₹{order.originalAmount.toLocaleString('en-IN')}</span>
                                            </div>
                                          )}
                                          {order.couponDiscount > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5cb85c' }}>
                                              <span>Coupon ({order.couponCode}):</span>
                                              <span>-₹{order.couponDiscount.toLocaleString('en-IN')}</span>
                                            </div>
                                          )}
                                          {order.referralDiscount > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#5cb85c' }}>
                                              <span>Referral Discount:</span>
                                              <span>-₹{order.referralDiscount.toLocaleString('en-IN')}</span>
                                            </div>
                                          )}
                                          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: '0.3rem', marginTop: '0.2rem' }}>
                                            <span>Total Amount:</span>
                                            <strong style={{ color: 'var(--ink)' }}>₹{order.totalAmount.toLocaleString('en-IN')}</strong>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}

                                <div style={{ borderTop: '1px solid var(--line)', paddingTop: '1rem', display: 'flex', justifyContent: 'center' }}>
                                  <button type="button" onClick={() => setExpandedOrders(prev => prev.includes(order._id) ? prev.filter(id => id !== order._id) : [...prev, order._id])} style={{ background: 'none', border: 'none', color: 'var(--ink)', fontWeight: '600', fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem' }}>
                                    {isExpanded ? 'Hide Details' : 'View Details'} {isExpanded ? '↑' : '↓'}
                                  </button>
                                </div>
                              </div>
                            </article>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {profileTab === 'refer' && (
                  <div className="profile-refer-section">
                    <div className="profile-refer-header">
                      <h2 className="profile-section-title">Refer & Earn Rewards</h2>
                      <p className="profile-section-subtitle">Share the luxury of Varnika Fine Jewellery with your network and unlock exclusive benefits</p>
                    </div>

                    <div className="profile-refer-grid">
                      <div className="profile-card profile-points-card">
                        <div className="profile-card-header">
                          <div className="profile-card-header-icon">
                            <Sparkles size={18} />
                          </div>
                          <div>
                            <h3 className="profile-card-title">Reward Points</h3>
                            <p className="profile-card-subtitle">Accumulated through purchases and referral activity</p>
                          </div>
                        </div>

                        <div className="profile-points-display">
                          <span className="profile-points-number">{profileData.rewardPoints || 0}</span>
                          <span className="profile-points-label">Total Points</span>
                        </div>

                        <p className="profile-points-note">Reward point redemption will be applicable at checkout once points feature is enabled.</p>
                      </div>

                      <div className="profile-card profile-share-card">
                        <div className="profile-card-header">
                          <div className="profile-card-header-icon">
                            <Tag size={18} />
                          </div>
                          <div>
                            <h3 className="profile-card-title">Your Referral Code</h3>
                            <p className="profile-card-subtitle">Give friends discounts on their initial fine jewellery order</p>
                          </div>
                        </div>

                        <div className="profile-code-display-box">
                          <span className="profile-code-text">{profileData.referralCode || 'N/A'}</span>
                          <button
                            type="button"
                            className="primary-button profile-code-copy-btn"
                            onClick={() => {
                              if (profileData.referralCode) {
                                navigator.clipboard.writeText(profileData.referralCode);
                                setProfileMessage('Referral code copied to clipboard!');
                                setTimeout(() => setProfileMessage(''), 3000);
                              }
                            }}
                          >
                            <Copy size={15} /> Copy Code
                          </button>
                        </div>

                        {profileMessage && <p className="profile-success-alert" style={{ textAlign: 'center', margin: '1rem 0 0 0' }}>{profileMessage}</p>}

                        <div className="profile-refer-perks">
                          <div className="refer-perk-item">
                            <span className="perk-bullet">1</span>
                            <p>Share your unique code with friends and family.</p>
                          </div>
                          <div className="refer-perk-item">
                            <span className="perk-bullet">2</span>
                            <p>They apply your code at checkout for special savings.</p>
                          </div>
                          <div className="refer-perk-item">
                            <span className="perk-bullet">3</span>
                            <p>You automatically earn Varnika reward points credited to your account.</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </main>
          </div>
        )}

        {loginOpen && !user && (
          <div className="auth-fullpage-experience" role="dialog" aria-modal="true" aria-label="Customer Authentication">
            {/* Sticky Top Navigation Bar */}
            <nav className="auth-fullpage-topbar" aria-label="Authentication navigation">
              <button
                type="button"
                className="auth-fullpage-back-btn"
                onClick={() => setLoginOpen(false)}
                aria-label="Back to Shopping"
              >
                <ArrowLeft size={18} />
                <span>Back to Shopping</span>
              </button>

              <div className="auth-fullpage-center-brand">
                <div className="brand-flower-icon" aria-hidden="true">
                  <img src="/varnika-flower.png" alt="Varnika" className="brand-flower-img brand-logo-img" />
                </div>
                <div className="brand-text">
                  <span className="brand-title">VARNIKA</span>
                  <span className="brand-sub">FINE JEWELLERY</span>
                </div>
              </div>

              <button
                type="button"
                className="auth-fullpage-close-btn"
                onClick={() => setLoginOpen(false)}
                aria-label="Close authentication"
                title="Close authentication"
              >
                <X size={22} />
              </button>
            </nav>

            {/* Main Full-Page Content */}
            <div className="auth-fullpage-body">
              <div className="auth-fullpage-grid">
                {/* Left Column: Branded Visual Area (Visible on Desktop/Tablet) */}
                <aside className="auth-brand-column">
                  <div className="auth-brand-column-inner">
                    <div className="auth-brand-badge">
                      <span className="brand-mark"><Sparkles size={16} /></span>
                      <span className="auth-badge-text">VARNIKA ATELIER</span>
                    </div>

                    <h1 className="auth-brand-headline">
                      Crafted with brilliance.<br />
                      <span className="auth-brand-gradient">Worn with grace.</span>
                    </h1>

                    <p className="auth-brand-description">
                      Sign in or create your Varnika account to access exclusive jewellery showcases, track custom designs, and earn rewards on every order.
                    </p>

                    <div className="auth-brand-perks">
                      <div className="auth-perk-item">
                        <div className="auth-perk-icon-wrap">
                          <Sparkles size={16} />
                        </div>
                        <div className="auth-perk-text">
                          <strong>Private Collections & Rentals</strong>
                          <span>Exclusive access to high jewellery and flexible rental collections.</span>
                        </div>
                      </div>

                      <div className="auth-perk-item">
                        <div className="auth-perk-icon-wrap">
                          <ArrowRight size={16} />
                        </div>
                        <div className="auth-perk-text">
                          <strong>Real-Time Order Tracking</strong>
                          <span>Monitor crafting, shipping, and delivery status at every step.</span>
                        </div>
                      </div>

                      <div className="auth-perk-item">
                        <div className="auth-perk-icon-wrap">
                          <Sparkles size={16} />
                        </div>
                        <div className="auth-perk-text">
                          <strong>Referral Rewards Program</strong>
                          <span>Share your personal referral code and earn savings on fine jewellery.</span>
                        </div>
                      </div>
                    </div>

                    <div className="auth-brand-footer-note">
                      <span>Trusted luxury jewellery atelier &bull; Secure 256-bit customer protection</span>
                    </div>
                  </div>
                </aside>

                {/* Right Column: Authentication Form Area */}
                <main className="auth-form-column">
                  <div className="auth-form-column-inner">
                    {/* Mobile Brand Mark (shown when left column is hidden) */}
                    <div className="auth-mobile-brand-mark">
                      <div className="brand-flower-icon" aria-hidden="true">
                        <img src="/varnika-flower.png" alt="Varnika" className="brand-flower-img brand-logo-img" />
                      </div>
                      <div className="brand-text">
                        <span className="brand-title">VARNIKA</span>
                        <span className="brand-sub">FINE JEWELLERY</span>
                      </div>
                    </div>

                    {/* Authentication Tabs */}
                    <div className="auth-fullpage-tabs" role="tablist" aria-label="Authentication modes">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={authMode === 'login'}
                        className={`auth-fullpage-tab ${authMode === 'login' ? 'active' : ''}`}
                        onClick={() => {
                          setAuthMode('login');
                          setAuthError('');
                          setNameError('');
                          setEmailError('');
                          setPasswordError('');
                          resetCpState();
                        }}
                      >
                        Log in
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={authMode === 'register'}
                        className={`auth-fullpage-tab ${authMode === 'register' ? 'active' : ''}`}
                        onClick={() => {
                          setAuthMode('register');
                          setAuthError('');
                          setNameError('');
                          setEmailError('');
                          setPasswordError('');
                          resetCpState();
                        }}
                      >
                        Create Account
                      </button>
                    </div>

                    {authMode === 'change-password' ? (
                      <div className="change-password-fullpage-container">
                        <h2 className="auth-form-title">Change Password</h2>
                        <p className="auth-form-subtitle">
                          Enter your current password and choose a new secure password.
                        </p>

                        {cpError && <p className="auth-error" role="alert">{cpError}</p>}
                        {cpMessage && <p style={{ color: '#5cb85c', fontSize: '0.88rem', textAlign: 'center', margin: '0 0 14px 0', fontWeight: '500' }}>{cpMessage}</p>}

                        <form onSubmit={handleSaveChangePassword} noValidate className="auth-fullpage-form">
                          <div className="auth-field-block">
                            <label htmlFor="prelogin-cp-current">Old Password</label>
                            <div className="auth-input-password-wrap">
                              <input
                                id="prelogin-cp-current"
                                type={cpShowCurrent ? "text" : "password"}
                                placeholder="Enter old password"
                                value={cpForm.currentPassword}
                                onChange={(e) => {
                                  setCpForm({ ...cpForm, currentPassword: e.target.value });
                                  if (cpFieldErrors.currentPassword) setCpFieldErrors(prev => ({ ...prev, currentPassword: '' }));
                                  if (cpError) setCpError('');
                                }}
                                style={{ borderColor: cpFieldErrors.currentPassword ? '#d9534f' : '' }}
                              />
                              <button
                                type="button"
                                onClick={() => setCpShowCurrent(!cpShowCurrent)}
                                aria-label={cpShowCurrent ? "Hide old password" : "Show old password"}
                                className="auth-eye-toggle-btn"
                              >
                                {cpShowCurrent ? <EyeOff size={18} /> : <Eye size={18} />}
                              </button>
                            </div>
                            {cpFieldErrors.currentPassword && (
                              <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{cpFieldErrors.currentPassword}</p>
                            )}
                          </div>

                          <div className="auth-field-block">
                            <label htmlFor="prelogin-cp-new">New Password</label>
                            <div className="auth-input-password-wrap">
                              <input
                                id="prelogin-cp-new"
                                type={cpShowNew ? "text" : "password"}
                                placeholder="Enter new password (min. 6 characters)"
                                value={cpForm.newPassword}
                                onChange={(e) => {
                                  setCpForm({ ...cpForm, newPassword: e.target.value });
                                  if (cpFieldErrors.newPassword) setCpFieldErrors(prev => ({ ...prev, newPassword: '' }));
                                  if (cpError) setCpError('');
                                }}
                                style={{ borderColor: cpFieldErrors.newPassword ? '#d9534f' : '' }}
                              />
                              <button
                                type="button"
                                onClick={() => setCpShowNew(!cpShowNew)}
                                aria-label={cpShowNew ? "Hide new password" : "Show new password"}
                                className="auth-eye-toggle-btn"
                              >
                                {cpShowNew ? <EyeOff size={18} /> : <Eye size={18} />}
                              </button>
                            </div>
                            {cpFieldErrors.newPassword && (
                              <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{cpFieldErrors.newPassword}</p>
                            )}
                          </div>

                          <div className="auth-field-block">
                            <label htmlFor="prelogin-cp-confirm">Confirm New Password</label>
                            <div className="auth-input-password-wrap">
                              <input
                                id="prelogin-cp-confirm"
                                type={cpShowConfirm ? "text" : "password"}
                                placeholder="Re-enter new password"
                                value={cpForm.confirmPassword}
                                onChange={(e) => {
                                  setCpForm({ ...cpForm, confirmPassword: e.target.value });
                                  if (cpFieldErrors.confirmPassword) setCpFieldErrors(prev => ({ ...prev, confirmPassword: '' }));
                                  if (cpError) setCpError('');
                                }}
                                style={{ borderColor: cpFieldErrors.confirmPassword ? '#d9534f' : '' }}
                              />
                              <button
                                type="button"
                                onClick={() => setCpShowConfirm(!cpShowConfirm)}
                                aria-label={cpShowConfirm ? "Hide confirm password" : "Show confirm password"}
                                className="auth-eye-toggle-btn"
                              >
                                {cpShowConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                              </button>
                            </div>
                            {cpFieldErrors.confirmPassword && (
                              <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{cpFieldErrors.confirmPassword}</p>
                            )}
                          </div>

                          <button className="auth-fullpage-submit-btn" type="submit" disabled={cpLoading}>
                            {cpLoading ? 'Saving Changes...' : 'Change Password'}
                          </button>
                        </form>

                        <div className="auth-switch-link-row">
                          <button
                            type="button"
                            onClick={() => { setAuthMode('login'); resetCpState(); }}
                            className="auth-text-link"
                          >
                            Back to Login
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="auth-main-form-wrapper">
                        <div className="auth-form-header-text">
                          <h2 className="auth-form-title">
                            {authMode === 'login' ? 'Welcome back' : 'Create your account'}
                          </h2>
                          <p className="auth-form-subtitle">
                            {authMode === 'login'
                              ? 'Sign in to access your wishlist, order updates, and rewards.'
                              : 'Join the Varnika family to save your favourites and enjoy member privileges.'}
                          </p>
                        </div>

                        {authError && <p className="auth-error" role="alert">{authError}</p>}

                        <form onSubmit={handleAuthSubmit} noValidate className="auth-fullpage-form">
                          {authMode === 'register' && (
                            <div className="auth-field-block">
                              <label htmlFor="auth-name">Name</label>
                              <input
                                id="auth-name"
                                type="text"
                                placeholder="Enter your name"
                                value={authForm.name}
                                onChange={(event) => {
                                  setAuthForm((prev) => ({ ...prev, name: event.target.value }));
                                  setNameError('');
                                  setAuthError('');
                                }}
                                onBlur={() => {
                                  if (authMode === 'register' && authForm.name) {
                                    setNameError(validateName(authForm.name));
                                  }
                                }}
                                style={{ borderColor: nameError ? '#d9534f' : '' }}
                              />
                              {nameError && <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{nameError}</p>}
                            </div>
                          )}

                          <div className="auth-field-block">
                            <label htmlFor="auth-email">Email</label>
                            <input
                              id="auth-email"
                              type="email"
                              placeholder="Enter your email"
                              value={authForm.email}
                              onChange={(event) => {
                                setAuthForm((prev) => ({ ...prev, email: event.target.value }));
                                setEmailError('');
                                setAuthError('');
                              }}
                              onBlur={() => {
                                if (authForm.email) {
                                  setEmailError(validateEmail(authForm.email));
                                }
                              }}
                              style={{ borderColor: emailError ? '#d9534f' : '' }}
                            />
                            {emailError && <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{emailError}</p>}
                          </div>

                          <div className="auth-field-block">
                            <label htmlFor="auth-password">Password</label>
                            <div className="auth-input-password-wrap">
                              <input
                                id="auth-password"
                                minLength="6"
                                type={showPassword ? "text" : "password"}
                                placeholder={authMode === 'login' ? "Enter your password" : "Enter your password (min. 6 characters)"}
                                value={authForm.password}
                                onChange={(event) => {
                                  setAuthForm((prev) => ({ ...prev, password: event.target.value }));
                                  setPasswordError('');
                                  setAuthError('');
                                }}
                                onBlur={() => {
                                  if (authForm.password) {
                                    setPasswordError(validatePassword(authForm.password));
                                  }
                                }}
                                style={{ borderColor: passwordError ? '#d9534f' : '' }}
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? "Hide password" : "Show password"}
                                className="auth-eye-toggle-btn"
                              >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                              </button>
                            </div>
                            {passwordError && <p className="field-error" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{passwordError}</p>}
                          </div>

                          {authMode === 'register' && <div className="auth-field-block">
                            <label htmlFor="auth-confirm-password">Confirm Password</label>
                            <div className="auth-input-password-wrap">
                              <input id="auth-confirm-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={e => { setConfirmPassword(e.target.value); setConfirmPasswordError(''); setAuthError('') }} onBlur={() => setConfirmPasswordError(!confirmPassword ? 'Please confirm your password.' : confirmPassword !== authForm.password ? 'Passwords do not match.' : '')} aria-invalid={Boolean(confirmPasswordError)} style={{ borderColor: confirmPasswordError ? '#d9534f' : '' }} />
                              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide confirm password' : 'Show confirm password'} className="auth-eye-toggle-btn">{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                            </div>
                            {confirmPasswordError && <p className="field-error" role="alert" style={{ color: '#d9534f', fontSize: '0.82rem', margin: '4px 0 0 0' }}>{confirmPasswordError}</p>}
                          </div>}

                          {authMode === 'register' && (
                            <div className="auth-field-block">
                              <label htmlFor="auth-referral">REFERRAL CODE (OPTIONAL)</label>
                              <input
                                id="auth-referral"
                                type="text"
                                placeholder="Enter referral code"
                                value={authForm.referralCode || ''}
                                onChange={(event) => {
                                  setAuthForm((prev) => ({ ...prev, referralCode: event.target.value }));
                                  setAuthError('');
                                }}
                                autoComplete="off"
                                spellCheck="false"
                              />
                            </div>
                          )}

                          <button className="auth-fullpage-submit-btn" type="submit" disabled={authLoading}>
                            {authLoading ? (
                              'Please wait...'
                            ) : authMode === 'login' ? (
                              <>Log in <ArrowRight size={16} /></>
                            ) : (
                              <>Create account <ArrowRight size={16} /></>
                            )}
                          </button>
                        </form>

                        <div className="auth-bottom-switch-row">
                          {authMode === 'login' ? (
                            <p>
                              Don&apos;t have an account yet?{' '}
                              <button
                                type="button"
                                onClick={() => {
                                  setAuthMode('register');
                                  setAuthError('');
                                  setNameError('');
                                  setEmailError('');
                                  setPasswordError('');
                                }}
                                className="auth-text-link"
                              >
                                Create an account
                              </button>
                            </p>
                          ) : (
                            <p>
                              Already have an account?{' '}
                              <button
                                type="button"
                                onClick={() => {
                                  setAuthMode('login');
                                  setAuthError('');
                                  setNameError('');
                                  setEmailError('');
                                  setPasswordError('');
                                }}
                                className="auth-text-link"
                              >
                                Log in instead
                              </button>
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </main>
              </div>
            </div>
          </div>
        )}
        {writeReviewOpen && (
          <div className="modal-backdrop write-review-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setWriteReviewOpen(false)}>
            <section className="login-modal write-review-modal" role="dialog" aria-modal="true" aria-labelledby="write-product-review-title">
              <button className="modal-close icon-button" type="button" onClick={() => setWriteReviewOpen(false)} aria-label="Close write review"><X /></button>
              <h2 id="write-product-review-title">{reviewForm.reviewId ? 'Edit your Review' : 'Write a Review'}</h2>
              <form id="product-review-form" onSubmit={handleReviewSubmit}>
                <label htmlFor="review-product-select">Product</label>
                <select id="review-product-select" value={reviewForm.productId} onChange={(e) => setReviewForm({ ...reviewForm, productId: e.target.value })} required disabled={!!reviewForm.reviewId} style={{ padding: '0.8rem', borderRadius: '4px', border: '1px solid var(--border-color)', backgroundColor: 'transparent', color: 'inherit', fontFamily: 'inherit', marginBottom: '1rem', width: '100%', opacity: reviewForm.reviewId ? 0.7 : 1 }}>
                  <option value="" disabled style={{ color: 'var(--cream)', backgroundColor: 'var(--paper)' }}>Select a product</option>
                  {products.map(p => <option key={p._id} value={p._id} style={{ color: 'var(--cream)', backgroundColor: 'var(--paper)' }}>{p.name}</option>)}
                </select>

                <label id="product-rating-label">Rating</label>
                <div
                  className="review-star-rating-picker"
                  role="radiogroup"
                  aria-labelledby="product-rating-label"
                  onMouseLeave={() => setReviewHoverRating(0)}
                >
                  <div className="review-star-buttons-row">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const displayScore = reviewHoverRating || reviewForm.rating;
                      const isFilled = star <= displayScore;
                      const isHovered = reviewHoverRating > 0 && star <= reviewHoverRating;
                      return (
                        <button
                          type="button"
                          key={star}
                          className={`star-rating-btn ${isFilled ? 'is-active' : 'is-unselected'} ${isHovered ? 'is-hovered' : ''}`}
                          onClick={() => setReviewForm({ ...reviewForm, rating: star })}
                          onMouseEnter={() => setReviewHoverRating(star)}
                          role="radio"
                          aria-checked={star === reviewForm.rating}
                          aria-label={`${star} of 5 stars`}
                        >
                          <Star
                            size={28}
                            fill={isFilled ? "#E7D5AE" : "rgba(231, 213, 174, 0.08)"}
                            color={isFilled ? "#E7D5AE" : "#C9B68D"}
                            strokeWidth={1.75}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="rating-score-hint">
                    {(reviewHoverRating || reviewForm.rating)} of 5 Stars
                  </span>
                </div>

                <label htmlFor="product-review-comment">Review</label>
                <textarea id="product-review-comment" required rows="4" value={reviewForm.comment} onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })} placeholder="Write your experience..." style={{ padding: '0.8rem', borderRadius: '4px', border: '1px solid var(--border-color)', backgroundColor: 'transparent', color: 'inherit', fontFamily: 'inherit', marginBottom: '1rem', width: '100%', resize: 'vertical' }}></textarea>

                {reviewSubmitMessage && (
                  <p role="status" style={{ color: reviewSubmitMessage === 'Review added successfully.' ? '#5cb85c' : '#d9534f', fontSize: '0.85rem', marginBottom: '1rem', fontWeight: reviewSubmitMessage === 'Review added successfully.' ? '500' : 'normal' }}>
                    {reviewSubmitMessage}
                  </p>
                )}
                <button id="product-review-submit-btn" className="login-submit" type="submit" disabled={reviewSubmitting}>{reviewSubmitting ? 'Submitting...' : (reviewForm.reviewId ? 'UPDATE REVIEW' : 'SUBMIT REVIEW')}</button>
              </form>
            </section>
          </div>
        )}

        {writeAppReviewOpen && (
          <div className="modal-backdrop write-review-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setWriteAppReviewOpen(false)}>
            <section className="login-modal write-review-modal" role="dialog" aria-modal="true" aria-labelledby="write-app-review-title">
              <button className="modal-close icon-button" type="button" onClick={() => setWriteAppReviewOpen(false)} aria-label="Close write review"><X /></button>
              <h2 id="write-app-review-title">Write a Review</h2>
              <form id="app-review-form" onSubmit={handleAppReviewSubmit}>
                <label id="app-rating-label">RATE YOUR EXPERIENCE</label>
                <div
                  className="review-star-rating-picker center-aligned"
                  role="radiogroup"
                  aria-labelledby="app-rating-label"
                  onMouseLeave={() => setAppReviewHoverRating(0)}
                >
                  <div className="review-star-buttons-row">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const displayScore = appReviewHoverRating || appReviewForm.rating;
                      const isFilled = star <= displayScore;
                      const isHovered = appReviewHoverRating > 0 && star <= appReviewHoverRating;
                      return (
                        <button
                          type="button"
                          key={star}
                          className={`star-rating-btn ${isFilled ? 'is-active' : 'is-unselected'} ${isHovered ? 'is-hovered' : ''}`}
                          onClick={() => setAppReviewForm({ ...appReviewForm, rating: star })}
                          onMouseEnter={() => setAppReviewHoverRating(star)}
                          role="radio"
                          aria-checked={star === appReviewForm.rating}
                          aria-label={`${star} of 5 stars`}
                        >
                          <Star
                            size={32}
                            fill={isFilled ? "#E7D5AE" : "rgba(231, 213, 174, 0.08)"}
                            color={isFilled ? "#E7D5AE" : "#C9B68D"}
                            strokeWidth={1.75}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="rating-score-hint">
                    {(appReviewHoverRating || appReviewForm.rating)} of 5 Stars
                  </span>
                </div>

                <label htmlFor="app-review-comment">YOUR REVIEW</label>
                <textarea id="app-review-comment" required rows="5" value={appReviewForm.comment} onChange={(e) => setAppReviewForm({ ...appReviewForm, comment: e.target.value })} placeholder="Write your experience..."></textarea>
                {appReviewSubmitMessage && (
                  <p role="status" style={{ color: appReviewSubmitMessage === 'Review added successfully.' ? '#5cb85c' : '#d9534f', fontSize: '0.85rem', marginBottom: '1rem', textAlign: 'center', fontWeight: appReviewSubmitMessage === 'Review added successfully.' ? '500' : 'normal' }}>
                    {appReviewSubmitMessage}
                  </p>
                )}
                <button id="app-review-submit-btn" className="login-submit" type="submit" disabled={appReviewSubmitting}>{appReviewSubmitting ? 'Submitting...' : 'SUBMIT REVIEW'}</button>
              </form>
            </section>
          </div>
        )}

        {wishlistOpen && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setWishlistOpen(false)}><section className="wishlist-modal" role="dialog" aria-modal="true" aria-labelledby="wishlist-title">{/* Wishlist is currently a local state implementation only, as there are no backend Wishlist APIs to hook into yet. */}<div className="wishlist-header"><div><p className="eyebrow">Saved pieces</p><h2 id="wishlist-title">Wishlist <span>({liked.length})</span></h2></div><button className="icon-button" type="button" onClick={() => setWishlistOpen(false)} aria-label="Close wishlist"><X /></button></div>{wishlistMessage && <p style={{ color: '#5cb85c', fontSize: '0.85rem', textAlign: 'center', margin: '0 1.5rem 1rem 1.5rem', fontWeight: '500' }}>{wishlistMessage}</p>}{wishlistError && <p style={{ color: '#d9534f', fontSize: '0.85rem', textAlign: 'center', margin: '0 1.5rem 1rem 1.5rem', fontWeight: '500' }}>{wishlistError}</p>}{liked.length === 0 ? <div className="empty-wishlist"><Heart size={30} /><p>Your wishlist is waiting for something beautiful.</p></div> : <div className="wishlist-items">{liked.map((product) => <div className="wishlist-item" key={product._id}><img src={product.image} alt={product.name} /><div><h3>{product.name}</h3><p>{product.price}</p><button className="wishlist-add" type="button" disabled={cartLoading} onClick={async () => {
          setWishlistError('');
          setWishlistMessage('');
          const result = await addToCart(product);
          if (result.success) {
            setLiked(prev => prev.filter(p => p._id !== product._id));
            setWishlistMessage(`Product added to bag and removed from wishlist.`);
            setTimeout(() => {
              setWishlistOpen(false);
              setWishlistMessage('');
            }, 1500);
          } else {
            setWishlistError(result.error || 'Failed to add item to bag.');
          }
        }}>{cartLoading ? 'Adding...' : 'Add to bag'}</button></div></div>)}</div>}</section></div>}

        {/* ── Category Filter Drawer ─────────────────────────── */}
        {filterDrawerOpen && (
          <div
            className="filter-drawer-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                handleCloseFilter();
              }
            }}
          >
            <aside
              className="filter-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Filter Jewellery Categories"
            >
              <div className="filter-drawer-header">
                <div>
                  <p className="filter-drawer-eyebrow">Explore Collections</p>
                  <h2 className="filter-drawer-title">Filter by Category</h2>
                </div>
                <button
                  type="button"
                  className="icon-button filter-drawer-close"
                  onClick={handleCloseFilter}
                  aria-label="Close filters"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="filter-drawer-body">
                {/* All Pieces option */}
                <div className="filter-category-group">
                  <span className="filter-group-label">
                    {isCurrentCategoryRental || discoveryTab === 'rental-collection' ? 'Rental Collection' : 'Complete Catalogue'}
                  </span>
                  <button
                    type="button"
                    className={`filter-category-item ${selectedCategoriesInFilter.length === 0 ? 'selected' : ''}`}
                    onClick={() => setSelectedCategoriesInFilter([])}
                    aria-pressed={selectedCategoriesInFilter.length === 0}
                  >
                    <div className="filter-category-info">
                      <span className="filter-category-name">
                        {isCurrentCategoryRental || discoveryTab === 'rental-collection' ? 'All Rentals' : 'All Pieces'}
                      </span>
                      <span className="filter-category-desc">
                        {isCurrentCategoryRental || discoveryTab === 'rental-collection'
                          ? 'Browse all available rental pieces'
                          : 'Browse complete jewellery catalogue'}
                      </span>
                    </div>
                    <div className="filter-radio-indicator">
                      {selectedCategoriesInFilter.length === 0 && <Check size={14} />}
                    </div>
                  </button>
                </div>

                {/* Regular Jewellery Categories (Visible ONLY in normal purchase browsing) */}
                {(!isCurrentCategoryRental && discoveryTab !== 'rental-collection') && regularCategories.length > 0 && (
                  <div className="filter-category-group">
                    <span className="filter-group-label">Fine Jewellery</span>
                    <div className="filter-category-grid">
                      {regularCategories.map((cat) => {
                        const categoryId = String(cat._id);
                        const categoryName = cat.name;
                        const isSelected = selectedCategoriesInFilter.some(sel =>
                          String(sel) === categoryId ||
                          String(sel).toLowerCase() === categoryName.toLowerCase()
                        );
                        return (
                          <button
                            key={cat._id || cat.name}
                            type="button"
                            className={`filter-category-card ${isSelected ? 'selected' : ''}`}
                            onClick={() => {
                              setSelectedCategoriesInFilter(prev => {
                                const already = prev.some(sel =>
                                  String(sel) === categoryId ||
                                  String(sel).toLowerCase() === categoryName.toLowerCase()
                                );
                                if (already) {
                                  return prev.filter(sel =>
                                    String(sel) !== categoryId &&
                                    String(sel).toLowerCase() !== categoryName.toLowerCase()
                                  );
                                } else {
                                  return [...prev, categoryName];
                                }
                              });
                            }}
                            aria-pressed={isSelected}
                          >
                            <span className="filter-category-card-name">{cat.name}</span>
                            <div className="filter-radio-indicator small">
                              {isSelected && <Check size={12} />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Rental Jewellery Categories (Visible ONLY in rental browsing) */}
                {(isCurrentCategoryRental || discoveryTab === 'rental-collection') && rentalCategories.length > 0 && (
                  <div className="filter-category-group rental-group">
                    <div className="filter-group-header-with-badge">
                      <span className="filter-group-label">Rental Jewellery</span>
                      <span className="filter-badge-rent">RENT</span>
                    </div>
                    <p className="filter-group-description">
                      Handcrafted bridal sets and celebration luxury available for hire.
                    </p>
                    <div className="filter-category-grid">
                      {rentalCategories.map((cat) => {
                        const categoryId = String(cat._id);
                        const categoryName = cat.name;
                        const isSelected = selectedCategoriesInFilter.some(sel =>
                          String(sel) === categoryId ||
                          String(sel).toLowerCase() === categoryName.toLowerCase()
                        );
                        return (
                          <button
                            key={cat._id || cat.name}
                            type="button"
                            className={`filter-category-card rental-card ${isSelected ? 'selected' : ''}`}
                            onClick={() => {
                              setSelectedCategoriesInFilter(prev => {
                                const already = prev.some(sel =>
                                  String(sel) === categoryId ||
                                  String(sel).toLowerCase() === categoryName.toLowerCase()
                                );
                                if (already) {
                                  return prev.filter(sel =>
                                    String(sel) !== categoryId &&
                                    String(sel).toLowerCase() !== categoryName.toLowerCase()
                                  );
                                } else {
                                  return [...prev, categoryName];
                                }
                              });
                            }}
                            aria-pressed={isSelected}
                          >
                            <div className="filter-category-card-top">
                              <span className="filter-category-card-name">{cat.name}</span>
                              <span className="filter-badge-rent-subtle">RENT</span>
                            </div>
                            <div className="filter-radio-indicator small">
                              {isSelected && <Check size={12} />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>


              <div className="filter-drawer-footer">
                <button
                  type="button"
                  className="filter-reset-button"
                  onClick={handleResetFilter}
                >
                  Clear Filters
                </button>
                <button
                  type="button"
                  className="filter-apply-button"
                  onClick={handleApplyFilter}
                >
                  Apply Filters {selectedCategoriesInFilter.length > 0 ? `(${selectedCategoriesInFilter.length})` : ''}
                </button>
              </div>
            </aside>
          </div>
        )}

        {cartOpen && <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !cartLoading) {
            setCartOpen(false)
          }
        }}>
          <aside className="wishlist-modal" role="dialog" aria-modal="true">
            <div className="wishlist-header">
              <div>
                <p className="eyebrow">Your selections</p>
                <h2>Shopping bag <span>({cartCount})</span></h2>
              </div>
              <button
                className="icon-button"
                type="button"
                disabled={cartLoading}
                onClick={() => setCartOpen(false)}
                aria-label="Close bag"
              >
                <X />
              </button>
            </div>
            {cartError && <p className="auth-error" role="alert" style={{ margin: '0 1.5rem' }}>{cartError}</p>}
            {orderSuccess || orderMessage === 'Order Placed Successfully!' ? (
              orderSuccess?.isRentalOnly ? (
                <div className="order-confirmed-view rental-confirmed-view">
                  <div className="order-confirmed-badge rental-badge-wrap">
                    <BadgeCheck size={38} />
                  </div>
                  <h3>Rental Request Submitted!</h3>
                  <p className="confirmed-subtitle">
                    Your rental booking request has been submitted with <strong>Pending</strong> status. Our team will verify date availability and contact you.
                  </p>

                  <div className="order-confirmed-card rental-confirmed-summary-card">
                    <div className="confirmed-row">
                      <span>Booking Status</span>
                      <strong className="rental-status-tag pending">Pending Confirmation</strong>
                    </div>
                    {orderSuccess.startDate && orderSuccess.endDate && (
                      <div className="confirmed-row">
                        <span>Rental Period</span>
                        <strong>
                          {new Date(orderSuccess.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date(orderSuccess.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} ({orderSuccess.rentalDurationDays || 1} days)
                        </strong>
                      </div>
                    )}
                    {orderSuccess.rentals && orderSuccess.rentals.length > 0 ? (
                      orderSuccess.rentals.map((r, idx) => (
                        <div key={r._id || idx} className="confirmed-rental-item-block">
                          <div className="confirmed-row">
                            <span>Rental Request ID</span>
                            <strong className="txn-code">#{r._id}</strong>
                          </div>
                          {r.productId?.name && (
                            <div className="confirmed-row">
                              <span>Piece</span>
                              <strong>{r.productId.name}</strong>
                            </div>
                          )}
                          <div className="confirmed-row">
                            <span>Rental Fee (Backend Confirmed)</span>
                            <strong>₹{Number(r.rentalFee).toLocaleString('en-IN')}</strong>
                          </div>
                          <div className="confirmed-row">
                            <span>Refundable Security Deposit</span>
                            <strong>₹{Number(r.depositAmount).toLocaleString('en-IN')}</strong>
                          </div>
                        </div>
                      ))
                    ) : null}

                    <div className="confirmed-row confirmed-total-row">
                      <span>Total Due on Store Approval</span>
                      <strong>₹{(Number(orderSuccess.totalRentalFee || 0) + Number(orderSuccess.totalDepositAmount || 0)).toLocaleString('en-IN')}</strong>
                    </div>

                    <div className="confirmed-rental-notice-box">
                      <p>
                        ℹ️ <strong>No payment collected:</strong> Rental charges and refundable security deposit will be collected only after date availability is confirmed and your booking is approved by the store.
                      </p>
                    </div>
                  </div>

                  <div className="order-confirmed-actions">
                    <button
                      type="button"
                      className="buy-button"
                      style={{ width: '100%', margin: 0 }}
                      onClick={() => {
                        setCartOpen(false)
                        setProfileTab('orders')
                        setLoginOpen(true)
                      }}
                    >
                      View My Rentals
                    </button>
                    <button
                      type="button"
                      className="continue-btn"
                      onClick={() => {
                        setCartOpen(false)
                        setOrderSuccess(null)
                      }}
                    >
                      Continue Shopping
                    </button>
                  </div>
                </div>
              ) : (
                <div className="order-confirmed-view">
                  <div className="order-confirmed-badge">
                    <BadgeCheck size={38} />
                  </div>
                  <h3>Order Placed Successfully!</h3>
                  <p className="confirmed-subtitle">
                    Thank you for your order. A confirmation has been sent to your account.
                  </p>

                  {orderSuccess && (
                    <div className="order-confirmed-card">
                      {orderSuccess.orderId && (
                        <div className="confirmed-row">
                          <span>Order ID</span>
                          <strong>#{orderSuccess.orderId}</strong>
                        </div>
                      )}
                      {orderSuccess.transactionId && (
                        <div className="confirmed-row">
                          <span>Transaction ID</span>
                          <strong className="txn-code">{orderSuccess.transactionId}</strong>
                        </div>
                      )}
                      <div className="confirmed-row">
                        <span>Payment Method</span>
                        <strong>{orderSuccess.paymentMethod === 'online' ? 'Online Payment' : 'Cash on Delivery (COD)'}</strong>
                      </div>
                      {orderSuccess.totalAmount != null && (
                        <div className="confirmed-row confirmed-total-row">
                          <span>Total Amount</span>
                          <strong>₹{Number(orderSuccess.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                        </div>
                      )}
                      {(orderSuccess.shippingAddress?.street || orderSuccess.customerName) && (
                        <div className="confirmed-delivery-block">
                          <span className="delivery-label">Delivery To</span>
                          {orderSuccess.customerName && (
                            <strong className="recipient-name">{orderSuccess.customerName}</strong>
                          )}
                          {orderSuccess.shippingAddress?.street && (
                            <span className="recipient-address">
                              {[
                                orderSuccess.shippingAddress.street,
                                orderSuccess.shippingAddress.city,
                                orderSuccess.shippingAddress.state,
                                orderSuccess.shippingAddress.pincode
                              ].filter(Boolean).join(', ')}
                            </span>
                          )}
                          {orderSuccess.customerPhone && (
                            <span className="recipient-phone">Phone: {orderSuccess.customerPhone}</span>
                          )}
                        </div>
                      )}
                      {orderSuccess.rentals && orderSuccess.rentals.length > 0 && (
                        <div className="confirmed-rental-item-block" style={{ marginTop: '0.8rem', borderTop: '1px dashed rgba(255,255,255,0.2)', paddingTop: '0.6rem' }}>
                          <span style={{ fontSize: '0.8rem', textTransform: 'uppercase', color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>Rental Items (Pending Confirmation)</span>
                          {orderSuccess.rentals.map((r, idx) => (
                            <div key={r._id || idx} style={{ fontSize: '0.85rem', marginBottom: '4px' }}>
                              <span>#{r._id}: </span>
                              <strong>₹{Number(r.rentalFee).toLocaleString('en-IN')} fee + ₹{Number(r.depositAmount).toLocaleString('en-IN')} deposit (Pending)</strong>
                            </div>
                          ))}
                        </div>
                      )}
                      {orderSuccess.rentalMessage && (
                        <div style={{ marginTop: '0.75rem', paddingTop: '0.6rem', borderTop: '1px dashed rgba(255, 255, 255, 0.15)', color: '#4ade80', fontWeight: '500', fontSize: '0.85rem' }}>
                          ✓ {orderSuccess.rentalMessage}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="order-confirmed-actions">
                    <button
                      type="button"
                      className="buy-button"
                      style={{ width: '100%', margin: 0 }}
                      onClick={() => {
                        setCartOpen(false)
                        setProfileTab('orders')
                        setLoginOpen(true)
                      }}
                    >
                      View My Orders
                    </button>
                    <button
                      type="button"
                      className="continue-btn"
                      onClick={() => setCartOpen(false)}
                    >
                      Continue Shopping
                    </button>
                  </div>
                </div>
              )
            ) : cart.items.length === 0 ? (
              <div className="empty-cart">
                <ShoppingBag size={34} />
                <p>Your bag is waiting for something beautiful.</p>
              </div>
            ) : (
              <>
                <div className="cart-items">
                  {cart.items.map((item) => {
                    const itemImage = item.image || resolveProductImage({ _id: item.productId }) || FALLBACK_PRODUCT_IMAGE
                    const isRental = isRentalItem(item)
                    const availableStock = getItemAvailableStock(item)
                    const isOverStock = !isRental && availableStock !== null && item.quantity > availableStock
                    const itemDailyRate = Math.round((Number(item.rawPrice) || 0) * 0.05)
                    const itemEstFee = rentalDurationDays > 0 ? Math.max(itemDailyRate * rentalDurationDays, 50) : null
                    const itemDeposit = Math.round((Number(item.rawPrice) || 0) * 0.3)

                    return (
                      <div className={`cart-item ${item.isOutOfStock ? 'cart-item-out-of-stock' : ''}`} key={item._id}>
                        <img
                          src={itemImage}
                          alt={item.name}
                          onError={(e) => {
                            if (e.currentTarget.src !== FALLBACK_PRODUCT_IMAGE) {
                              e.currentTarget.src = FALLBACK_PRODUCT_IMAGE
                            }
                          }}
                        />
                        <div className="cart-item-details">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <h3 style={{ margin: 0 }}>{item.name}</h3>
                            {isRental && <span className="rental-item-badge">Rental Piece</span>}
                          </div>
                          <p>{getCartItemCategory(item)}</p>
                          {isRental ? (
                            <div className="cart-rental-pricing-breakdown">
                              <span className="cart-rental-rate-line">
                                <strong>₹{itemDailyRate.toLocaleString('en-IN')}</strong> / day (est. rental rate)
                              </span>
                              {rentalDurationDays > 0 && (
                                <span className="cart-rental-est-fee">
                                  Est. Fee ({rentalDurationDays}d): ₹{itemEstFee.toLocaleString('en-IN')} · Deposit: ₹{itemDeposit.toLocaleString('en-IN')}
                                </span>
                              )}
                              <span className="cart-rental-retail-line">
                                Retail Value: {item.price}
                              </span>
                            </div>
                          ) : (
                            <strong>{item.price}</strong>
                          )}
                          {item.isOutOfStock && <span className="cart-item-out-of-stock-badge">Out of Stock</span>}
                          <div className="quantity-control">
                            <button type="button" disabled={cartLoading || isRental} onClick={() => changeQuantity(item._id, item.quantity, -1)}>-</button>
                            <span>{isRental ? 1 : item.quantity}</span>
                            <button type="button" disabled={cartLoading || isRental || item.isOutOfStock} onClick={() => changeQuantity(item._id, item.quantity, 1)}>+</button>
                          </div>
                          {isOverStock && (
                            <p className="cart-item-stock-warning" role="alert">
                              {formatStockMessage(availableStock)}
                            </p>
                          )}
                        </div>
                        <button className="remove-item" type="button" disabled={cartLoading} onClick={() => removeItem(item._id)} aria-label="Remove item"><Trash2 size={16} /></button>
                      </div>
                    )
                  })}
                </div>
                {!isAllRentalCart && (
                  <div className="coupon-container">
                    {appliedCoupon && (
                      <div className="applied-coupon-card">
                        <div className="applied-coupon-left">
                          <span className="applied-coupon-badge"><Check size={12} /> APPLIED</span>
                          <span className="applied-coupon-name">{appliedCoupon.code}</span>
                          <span className="applied-coupon-desc">
                            {appliedCoupon.type === 'percentage' ? `${appliedCoupon.value}% OFF` : `₹${appliedCoupon.amount} OFF`}
                          </span>
                        </div>
                        <button type="button" className="remove-coupon-btn" onClick={removeCoupon}>Remove</button>
                      </div>
                    )}

                    <form className="coupon-box" onSubmit={(e) => applyCoupon(e)}>
                      <label htmlFor="coupon-code">Coupon code</label>
                      <div>
                        <input id="coupon-code" value={couponCode} onChange={handleCouponInput} placeholder="Enter coupon code" />
                        <button type="submit">Apply</button>
                      </div>
                      {couponMessage && <p className={appliedCoupon ? 'coupon-success' : 'coupon-error'}>{couponMessage}</p>}
                    </form>

                    <div className="available-coupons-header">
                      <button
                        type="button"
                        className="view-coupons-toggle"
                        onClick={toggleCouponList}
                        aria-expanded={showCouponList}
                      >
                        <span className="toggle-left">
                          <Tag size={13} />
                          <span>{showCouponList ? 'Hide Available Coupons' : 'View Available Coupons'}</span>
                          {availableCoupons.length > 0 && (
                            <span className="coupons-badge">{availableCoupons.length}</span>
                          )}
                        </span>
                        {showCouponList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                      <button
                        type="button"
                        className="refresh-coupons-btn"
                        onClick={() => fetchAvailableCoupons()}
                        title="Refresh available coupons"
                        aria-label="Refresh available coupons"
                        disabled={couponsLoading}
                      >
                        <RotateCw size={13} className={couponsLoading ? 'spinning' : ''} />
                      </button>
                    </div>

                    {showCouponList && (
                      <div className="available-coupons-panel">
                        {couponsLoading ? (
                          <div className="coupons-loading" role="status">
                            <span className="coupons-spinner"></span>
                            <span>Checking available coupons...</span>
                          </div>
                        ) : couponFetchError ? (
                          <div className="coupons-empty coupons-error" role="alert">
                            <p style={{ color: '#d9534f' }}>{couponFetchError}</p>
                            <span>Please try again or enter your coupon code manually above.</span>
                            <button
                              type="button"
                              className="coupons-retry-btn"
                              onClick={() => fetchAvailableCoupons()}
                            >
                              Retry
                            </button>
                          </div>
                        ) : availableCoupons.length > 0 ? (
                          <div className="coupons-list">
                            {availableCoupons.map((c) => {
                              const isEligible = !c.minOrderAmount || subtotal >= c.minOrderAmount
                              const isCurrent = appliedCoupon?.code === c.code
                              return (
                                <div
                                  key={c._id || c.code}
                                  className={`coupon-item-card ${isCurrent ? 'coupon-item-applied' : ''} ${!isEligible ? 'coupon-item-ineligible' : ''}`}
                                  onClick={() => {
                                    setCouponCode(c.code)
                                    setCouponMessage('')
                                  }}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      setCouponCode(c.code)
                                      setCouponMessage('')
                                    }
                                  }}
                                  title="Click to select this coupon"
                                >
                                  <div className="coupon-item-info">
                                    <div className="coupon-item-top">
                                      <strong className="coupon-item-code">{c.code}</strong>
                                      <span className="coupon-item-tag">
                                        {c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                                      </span>
                                    </div>
                                    <p className="coupon-item-description">
                                      {c.discountType === 'percentage'
                                        ? `Save ${c.discountValue}% on your purchase`
                                        : `Flat ₹${c.discountValue} off on your order`}
                                    </p>
                                    <div className="coupon-item-meta">
                                      {c.minOrderAmount > 0 ? (
                                        <span>Min. purchase: ₹{c.minOrderAmount.toLocaleString('en-IN')}</span>
                                      ) : (
                                        <span>No minimum spend</span>
                                      )}
                                      {c.maxDiscount > 0 && (
                                        <span>Max discount: ₹{c.maxDiscount.toLocaleString('en-IN')}</span>
                                      )}
                                      {c.validUntil && (
                                        <span>Expires: {new Date(c.validUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                                      )}
                                    </div>
                                    {!isEligible && (
                                      <div className="coupon-item-ineligible-hint">
                                        {subtotal > 0
                                          ? `Add ₹${(c.minOrderAmount - subtotal).toLocaleString('en-IN')} more to unlock`
                                          : `Requires min. order of ₹${c.minOrderAmount.toLocaleString('en-IN')}`}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    className={`coupon-item-apply-btn ${isCurrent ? 'applied' : ''}`}
                                    disabled={!isEligible || isCurrent}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      applyCoupon(null, c.code)
                                    }}
                                  >
                                    {isCurrent ? 'Applied' : isEligible ? 'Apply' : `Min ₹${c.minOrderAmount}`}
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="coupons-empty" role="status">
                            <p>No available coupons found at this time.</p>
                            <span>If you have a promo code, please enter it in the box above.</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {!isAllRentalCart && (
                  <div className="cart-total">
                    <span>Purchase Subtotal</span>
                    <strong>₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                    {discount > 0 && (
                      <>
                        <span>{appliedCoupon.code} discount {appliedCoupon.type === 'percentage' ? `(${appliedCoupon.value}%)` : ''}</span>
                        <strong className="discount">-₹{discount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                      </>
                    )}
                    <span className="total-label">Purchase Total</span>
                    <strong className="total-price">₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  </div>
                )}
                <div className="customer-info" style={{ marginBottom: '1rem' }}>
                  <p className="payment-label">Contact Information</p>
                  <div style={{ padding: '0.8rem', background: 'var(--surface-color)', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '0.9rem', color: 'var(--text-color)' }}>
                    <p style={{ margin: '0 0 0.2rem' }}><strong>{user?.name}</strong></p>
                    <p style={{ margin: '0' }}>{user?.email}</p>
                  </div>
                </div>
                {cart.items.some(i => !isRentalItem(i)) && (
                  <>
                    <div className="address-choice">
                      <p className="payment-label">Delivery Details</p>
                      <div className="address-form">
                        <div className="address-field-group" style={{ display: 'flex', flexDirection: 'column' }}>
                          <input
                            id="shipping-street"
                            name="street"
                            type="text"
                            className={`address-input ${addressErrors.street ? 'has-error' : ''}`}
                            placeholder="Street / House / Building"
                            value={addressForm.street}
                            style={addressErrors.street ? { borderColor: '#d9534f' } : {}}
                            autoComplete="street-address"
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, street: e.target.value })
                              if (addressErrors.street) setAddressErrors(prev => ({ ...prev, street: '' }))
                              if (orderMessage) setOrderMessage('')
                            }}
                            onBlur={() => setAddressErrors(prev => ({ ...prev, street: validateStreet(addressForm.street) }))}
                          />
                          {addressErrors.street && (
                            <span className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '4px', textAlign: 'left' }}>
                              {addressErrors.street}
                            </span>
                          )}
                        </div>

                        <div className="address-field-group" style={{ display: 'flex', flexDirection: 'column' }}>
                          <input
                            id="shipping-city"
                            name="city"
                            type="text"
                            className={`address-input ${addressErrors.city ? 'has-error' : ''}`}
                            placeholder="City"
                            value={addressForm.city}
                            style={addressErrors.city ? { borderColor: '#d9534f' } : {}}
                            autoComplete="address-level2"
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, city: e.target.value })
                              if (addressErrors.city) setAddressErrors(prev => ({ ...prev, city: '' }))
                              if (orderMessage) setOrderMessage('')
                            }}
                            onBlur={() => setAddressErrors(prev => ({ ...prev, city: validateCity(addressForm.city) }))}
                          />
                          {addressErrors.city && (
                            <span className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '4px', textAlign: 'left' }}>
                              {addressErrors.city}
                            </span>
                          )}
                        </div>

                        <div className="address-field-group" style={{ display: 'flex', flexDirection: 'column' }}>
                          <input
                            id="shipping-state"
                            name="state"
                            type="text"
                            className={`address-input ${addressErrors.state ? 'has-error' : ''}`}
                            placeholder="State"
                            value={addressForm.state}
                            style={addressErrors.state ? { borderColor: '#d9534f' } : {}}
                            autoComplete="address-level1"
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, state: e.target.value })
                              if (addressErrors.state) setAddressErrors(prev => ({ ...prev, state: '' }))
                              if (orderMessage) setOrderMessage('')
                            }}
                            onBlur={() => setAddressErrors(prev => ({ ...prev, state: validateState(addressForm.state) }))}
                          />
                          {addressErrors.state && (
                            <span className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '4px', textAlign: 'left' }}>
                              {addressErrors.state}
                            </span>
                          )}
                        </div>

                        <div className="address-field-group" style={{ display: 'flex', flexDirection: 'column' }}>
                          <input
                            id="shipping-pincode"
                            name="pincode"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            className={`address-input ${addressErrors.pincode ? 'has-error' : ''}`}
                            placeholder="PIN Code"
                            value={addressForm.pincode}
                            style={addressErrors.pincode ? { borderColor: '#d9534f' } : {}}
                            autoComplete="postal-code"
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, pincode: e.target.value })
                              if (addressErrors.pincode) setAddressErrors(prev => ({ ...prev, pincode: '' }))
                              if (orderMessage) setOrderMessage('')
                            }}
                            onBlur={() => setAddressErrors(prev => ({ ...prev, pincode: validatePincode(addressForm.pincode) }))}
                          />
                          {addressErrors.pincode && (
                            <span className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '4px', textAlign: 'left' }}>
                              {addressErrors.pincode}
                            </span>
                          )}
                        </div>

                        <div className="address-field-group" style={{ display: 'flex', flexDirection: 'column' }}>
                          <input
                            id="shipping-phone"
                            name="phone"
                            type="tel"
                            inputMode="numeric"
                            maxLength={15}
                            className={`address-input ${addressErrors.phone ? 'has-error' : ''}`}
                            placeholder="Phone Number"
                            value={addressForm.phone}
                            style={addressErrors.phone ? { borderColor: '#d9534f' } : {}}
                            autoComplete="tel"
                            onChange={(e) => {
                              setAddressForm({ ...addressForm, phone: e.target.value })
                              if (addressErrors.phone) setAddressErrors(prev => ({ ...prev, phone: '' }))
                              if (orderMessage) setOrderMessage('')
                            }}
                            onBlur={() => setAddressErrors(prev => ({ ...prev, phone: validatePhone(addressForm.phone) }))}
                          />
                          {addressErrors.phone && (
                            <span className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '4px', textAlign: 'left' }}>
                              {addressErrors.phone}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="payment-choice">
                      <p className="payment-label">Choose payment method</p>
                      <label className={paymentMethod === 'cod' ? 'payment-option selected' : 'payment-option'}>
                        <input type="radio" name="payment" checked={paymentMethod === 'cod'} onChange={() => { setPaymentMethod('cod'); setOrderMessage('') }} />
                        <span><strong>Cash on Delivery</strong><small>Pay when your jewellery arrives</small></span>
                      </label>
                      <label className={paymentMethod === 'online' ? 'payment-option selected' : 'payment-option'}>
                        <input type="radio" name="payment" checked={paymentMethod === 'online'} onChange={() => { setPaymentMethod('online'); setOrderMessage('') }} />
                        <span><strong>Online Payment</strong><small>Process via secure test gateway</small></span>
                      </label>
                    </div>
                  </>
                )}
                {hasRentalItem && (
                  <div className="cart-rental-period">
                    <p className="payment-label">Rental Booking Period</p>
                    <div className="rental-booking-dates">
                      <div className="field">
                        <label htmlFor="cart-rental-start">Start Date</label>
                        <input
                          id="cart-rental-start"
                          type="date"
                          min={tomorrow}
                          value={rentalStartDate}
                          onChange={(event) => { setRentalStartDate(event.target.value); setOrderMessage('') }}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cart-rental-end">End Date</label>
                        <input
                          id="cart-rental-end"
                          type="date"
                          min={rentalStartDate || tomorrow}
                          value={rentalEndDate}
                          onChange={(event) => { setRentalEndDate(event.target.value); setOrderMessage('') }}
                        />
                      </div>
                    </div>
                    {rentalStartDate && rentalEndDate && new Date(rentalEndDate) <= new Date(rentalStartDate) && (
                      <p className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '6px' }}>
                        End date must be at least 1 day after the start date.
                      </p>
                    )}
                    {rentalDurationDays > 0 ? (
                      <div className="rental-booking-summary">
                        <h4>Estimated Rental Information</h4>
                        <p className="rental-summary-row">
                          <span>Rental Duration:</span>
                          <strong>{rentalDurationDays} day(s)</strong>
                        </p>
                        <p className="rental-summary-row">
                          <span>Estimated Rental Fee:</span>
                          <strong>₹{totalRentalFee.toLocaleString('en-IN')}</strong>
                        </p>
                        <p className="rental-summary-row">
                          <span>Estimated Security Deposit:</span>
                          <strong>₹{totalDeposit.toLocaleString('en-IN')} (Refundable)</strong>
                        </p>
                        <div className="rental-summary-divider" />
                        <p className="rental-summary-row rental-total-row">
                          <span>Estimated Total Due on Store Approval:</span>
                          <span>₹{(totalRentalFee + totalDeposit).toLocaleString('en-IN')}</span>
                        </p>
                        <p className="rental-summary-note">
                          Charges shown are estimates calculated using backend rates (5%/day, min ₹50 + 30% refundable deposit). The rental request is submitted with 'Pending' status. Dates and availability are subject to store confirmation; no payment or deposit is charged now.
                        </p>
                      </div>
                    ) : (
                      <p style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: '8px', fontStyle: 'italic' }}>
                        Select start and end dates to calculate estimated rental charges and refundable deposit.
                      </p>
                    )}
                  </div>
                )}
                <button
                  className="buy-button"
                  type="button"
                  onClick={placeOrder}
                  disabled={cartLoading || (hasRentalItem && (!rentalStartDate || !rentalEndDate || rentalDurationDays <= 0))}
                  style={cartLoading || (hasRentalItem && (!rentalStartDate || !rentalEndDate || rentalDurationDays <= 0)) ? { opacity: 0.85, cursor: 'not-allowed' } : {}}
                >
                  {cartLoading ? (
                    isAllRentalCart ? 'Submitting Rental Request...' : paymentMethod === 'online' ? 'Processing Payment...' : 'Placing Order...'
                  ) : isAllRentalCart ? (
                    'Submit Rental Request'
                  ) : hasRentalItem ? (
                    'Place Order & Submit Rental Request'
                  ) : pendingOrderRef.current ? (
                    'Retry Payment'
                  ) : (
                    'Buy now'
                  )} {!cartLoading && <ArrowRight size={16} />}
                </button>
                {orderMessage && (
                  <p
                    className="order-message"
                    role="status"
                    style={{
                      textAlign: 'center',
                      marginTop: '1rem',
                      fontWeight: '500',
                      color: (orderMessage.toLowerCase().includes('fail') || orderMessage.toLowerCase().includes('error') || orderMessage.toLowerCase().includes('correct')) ? '#d9534f' : 'var(--ink)'
                    }}
                  >
                    {orderMessage}
                  </p>
                )}
              </>
            )}
          </aside>
        </div>}

        {orderSuccess && !cartOpen && (
          <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setOrderSuccess(null)}>
            {orderSuccess.isRentalOnly ? (
              <section className="login-modal order-success-modal rental-success-modal" role="dialog" aria-modal="true" style={{ maxWidth: '460px', textAlign: 'center', padding: '2.5rem 2rem' }}>
                <button className="modal-close icon-button" type="button" onClick={() => setOrderSuccess(null)} aria-label="Close confirmation"><X /></button>
                <div className="order-confirmed-badge rental-badge-wrap" style={{ margin: '0 auto 1.2rem', width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(217, 119, 6, 0.15)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BadgeCheck size={38} />
                </div>
                <h2 style={{ fontSize: '1.5rem', margin: '0 0 0.5rem', color: 'var(--ink)' }}>Rental Request Submitted!</h2>
                <p style={{ color: 'var(--muted)', fontSize: '0.9rem', margin: '0 0 1.5rem' }}>
                  Your rental booking request has been submitted with <strong>Pending</strong> status. Our team will verify date availability and contact you.
                </p>

                <div className="order-confirmed-card rental-confirmed-summary-card" style={{ marginBottom: '1.5rem', textAlign: 'left' }}>
                  <div className="confirmed-row">
                    <span>Booking Status</span>
                    <strong className="rental-status-tag pending">Pending Confirmation</strong>
                  </div>
                  {orderSuccess.startDate && orderSuccess.endDate && (
                    <div className="confirmed-row">
                      <span>Rental Period</span>
                      <strong>
                        {new Date(orderSuccess.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date(orderSuccess.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} ({orderSuccess.rentalDurationDays || 1} days)
                      </strong>
                    </div>
                  )}
                  {orderSuccess.rentals && orderSuccess.rentals.length > 0 ? (
                    orderSuccess.rentals.map((r, idx) => (
                      <div key={r._id || idx} className="confirmed-rental-item-block">
                        <div className="confirmed-row">
                          <span>Rental Request ID</span>
                          <strong className="txn-code">#{r._id}</strong>
                        </div>
                        {r.productId?.name && (
                          <div className="confirmed-row">
                            <span>Piece</span>
                            <strong>{r.productId.name}</strong>
                          </div>
                        )}
                        <div className="confirmed-row">
                          <span>Rental Fee (Backend Confirmed)</span>
                          <strong>₹{Number(r.rentalFee).toLocaleString('en-IN')}</strong>
                        </div>
                        <div className="confirmed-row">
                          <span>Refundable Security Deposit</span>
                          <strong>₹{Number(r.depositAmount).toLocaleString('en-IN')}</strong>
                        </div>
                      </div>
                    ))
                  ) : null}

                  <div className="confirmed-row confirmed-total-row">
                    <span>Total Due on Store Approval</span>
                    <strong>₹{(Number(orderSuccess.totalRentalFee || 0) + Number(orderSuccess.totalDepositAmount || 0)).toLocaleString('en-IN')}</strong>
                  </div>

                  <div className="confirmed-rental-notice-box" style={{ marginTop: '0.8rem', padding: '0.8rem', background: 'rgba(217, 119, 6, 0.08)', borderRadius: '6px', border: '1px solid rgba(217, 119, 6, 0.2)', fontSize: '0.82rem', color: 'var(--ink)' }}>
                    <p style={{ margin: 0, lineHeight: 1.45 }}>
                      ℹ️ <strong>No payment collected:</strong> Rental charges and refundable security deposit will be collected only after date availability is confirmed and your booking is approved by the store.
                    </p>
                  </div>
                </div>

                <div className="order-confirmed-actions">
                  <button
                    type="button"
                    className="buy-button"
                    style={{ width: '100%', margin: 0 }}
                    onClick={() => {
                      setOrderSuccess(null)
                      setProfileTab('orders')
                      setLoginOpen(true)
                    }}
                  >
                    View My Rentals
                  </button>
                  <button
                    type="button"
                    className="continue-btn"
                    onClick={() => setOrderSuccess(null)}
                  >
                    Continue Shopping
                  </button>
                </div>
              </section>
            ) : (
              <section className="login-modal order-success-modal" role="dialog" aria-modal="true" style={{ maxWidth: '440px', textAlign: 'center', padding: '2.5rem 2rem' }}>
                <button className="modal-close icon-button" type="button" onClick={() => setOrderSuccess(null)} aria-label="Close confirmation"><X /></button>
                <div className="order-confirmed-badge" style={{ margin: '0 auto 1.2rem', width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(46, 125, 50, 0.1)', color: '#2e7d32', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BadgeCheck size={38} />
                </div>
                <h2 style={{ fontSize: '1.5rem', margin: '0 0 0.5rem', color: 'var(--ink)' }}>Order Placed Successfully!</h2>
                <p style={{ color: 'var(--muted)', fontSize: '0.9rem', margin: '0 0 1.5rem' }}>
                  Thank you for your order. A confirmation has been sent to your account.
                </p>

                <div className="order-confirmed-card" style={{ marginBottom: '1.5rem', textAlign: 'left' }}>
                  {orderSuccess.orderId && (
                    <div className="confirmed-row">
                      <span>Order ID</span>
                      <strong>#{orderSuccess.orderId}</strong>
                    </div>
                  )}
                  {orderSuccess.transactionId && (
                    <div className="confirmed-row">
                      <span>Transaction ID</span>
                      <strong className="txn-code">{orderSuccess.transactionId}</strong>
                    </div>
                  )}
                  <div className="confirmed-row">
                    <span>Payment Method</span>
                    <strong>{orderSuccess.paymentMethod === 'online' ? 'Online Payment' : 'Cash on Delivery (COD)'}</strong>
                  </div>
                  {orderSuccess.totalAmount != null && (
                    <div className="confirmed-row confirmed-total-row">
                      <span>Total Amount</span>
                      <strong>₹{Number(orderSuccess.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                  )}
                  {(orderSuccess.shippingAddress?.street || orderSuccess.customerName) && (
                    <div className="confirmed-delivery-block">
                      <span className="delivery-label">Delivery To</span>
                      {orderSuccess.customerName && (
                        <strong className="recipient-name">{orderSuccess.customerName}</strong>
                      )}
                      {orderSuccess.shippingAddress?.street && (
                        <span className="recipient-address">
                          {[
                            orderSuccess.shippingAddress.street,
                            orderSuccess.shippingAddress.city,
                            orderSuccess.shippingAddress.state,
                            orderSuccess.shippingAddress.pincode
                          ].filter(Boolean).join(', ')}
                        </span>
                      )}
                      {orderSuccess.customerPhone && (
                        <span className="recipient-phone">Phone: {orderSuccess.customerPhone}</span>
                      )}
                    </div>
                  )}
                  {orderSuccess.rentals && orderSuccess.rentals.length > 0 && (
                    <div className="confirmed-rental-item-block" style={{ marginTop: '0.8rem', borderTop: '1px dashed rgba(255,255,255,0.2)', paddingTop: '0.6rem' }}>
                      <span style={{ fontSize: '0.8rem', textTransform: 'uppercase', color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>Rental Items (Pending Confirmation)</span>
                      {orderSuccess.rentals.map((r, idx) => (
                        <div key={r._id || idx} style={{ fontSize: '0.85rem', marginBottom: '4px' }}>
                          <span>#{r._id}: </span>
                          <strong>₹{Number(r.rentalFee).toLocaleString('en-IN')} fee + ₹{Number(r.depositAmount).toLocaleString('en-IN')} deposit (Pending)</strong>
                        </div>
                      ))}
                    </div>
                  )}
                  {orderSuccess.rentalMessage && (
                    <div style={{ marginTop: '0.75rem', paddingTop: '0.6rem', borderTop: '1px dashed rgba(255, 255, 255, 0.15)', color: '#4ade80', fontWeight: '500', fontSize: '0.85rem' }}>
                      ✓ {orderSuccess.rentalMessage}
                    </div>
                  )}
                </div>

                <div className="order-confirmed-actions">
                  <button
                    type="button"
                    className="buy-button"
                    style={{ width: '100%', margin: 0 }}
                    onClick={() => {
                      setOrderSuccess(null)
                      setProfileTab('orders')
                      setLoginOpen(true)
                    }}
                  >
                    View My Orders
                  </button>
                  <button
                    type="button"
                    className="continue-btn"
                    onClick={() => setOrderSuccess(null)}
                  >
                    Continue Shopping
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {confirmCancelOrder && (
          <div
            className="modal-backdrop cancel-order-modal-backdrop"
            style={{ zIndex: 1100 }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !cancellingOrderId) {
                setConfirmCancelOrder(null)
                setCancelErrorMessage('')
                setCancelSuccessMessage('')
              }
            }}
          >
            <section
              className="login-modal cancel-order-modal"
              role="dialog"
              aria-modal="true"
              style={{ maxWidth: '460px', padding: '2rem 1.8rem', textAlign: 'left' }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                className="modal-close icon-button"
                type="button"
                disabled={Boolean(cancellingOrderId)}
                onClick={() => {
                  setConfirmCancelOrder(null)
                  setCancelErrorMessage('')
                  setCancelSuccessMessage('')
                }}
                aria-label="Close cancel dialog"
              >
                <X />
              </button>

              <div style={{ textAlign: 'center', marginBottom: '1.2rem' }}>
                <h3 style={{ margin: '0 0 0.4rem', fontSize: '1.3rem', color: 'var(--ink)' }}>
                  Cancel Order
                </h3>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--muted)', fontFamily: 'monospace' }}>
                  Order ID: #{confirmCancelOrder._id}
                </p>
              </div>

              {cancelSuccessMessage ? (
                <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
                  <p style={{ color: '#8ed0a6', fontWeight: '600', fontSize: '1rem', margin: 0 }}>
                    ✓ {cancelSuccessMessage}
                  </p>
                </div>
              ) : (
                <>
                  <div style={{ backgroundColor: 'var(--surface-color)', padding: '1rem', borderRadius: '6px', marginBottom: '1.2rem', border: '1px solid var(--line)' }}>
                    <p style={{ margin: '0 0 0.6rem', fontSize: '0.75rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Items in this order
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {confirmCancelOrder.items?.map(it => (
                        <div key={it._id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                          <span style={{ color: 'var(--ink)' }}>{it.productName} × {it.quantity}</span>
                          <span style={{ fontWeight: '600' }}>₹{(it.price * it.quantity).toLocaleString('en-IN')}</span>
                        </div>
                      ))}
                      <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.6rem', marginTop: '0.2rem', display: 'flex', justifyContent: 'space-between', fontWeight: '700', fontSize: '0.95rem' }}>
                        <span>Total Amount:</span>
                        <span>₹{confirmCancelOrder.totalAmount?.toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  </div>

                  <p style={{ fontSize: '0.9rem', color: 'var(--ink)', marginBottom: '1.2rem', textAlign: 'center', lineHeight: '1.4' }}>
                    Are you sure you want to cancel this order? Once cancelled, this action cannot be reversed.
                  </p>

                  {cancelErrorMessage && (
                    <div
                      role="alert"
                      style={{
                        padding: '0.8rem',
                        backgroundColor: 'rgba(217, 83, 79, 0.1)',
                        border: '1px solid #d9534f',
                        borderRadius: '4px',
                        marginBottom: '1.2rem',
                        color: '#ff8888',
                        fontSize: '0.85rem',
                        textAlign: 'center'
                      }}
                    >
                      {cancelErrorMessage}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '0.8rem', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="cancel-modal-keep-btn"
                      onClick={() => {
                        setConfirmCancelOrder(null)
                        setCancelErrorMessage('')
                        setCancelSuccessMessage('')
                      }}
                      disabled={Boolean(cancellingOrderId)}
                    >
                      Keep Order
                    </button>
                    <button
                      type="button"
                      className="cancel-modal-confirm-btn"
                      onClick={handleCancelOrder}
                      disabled={Boolean(cancellingOrderId)}
                    >
                      {cancellingOrderId ? 'Cancelling...' : 'Cancel Order'}
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {logoutConfirmationOpen && (
          <div
            className="modal-backdrop logout-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !loggingOut) {
                handleCancelLogout()
              }
            }}
          >
            <section
              className="logout-confirm-modal"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="logout-confirm-title"
              aria-describedby="logout-confirm-description"
            >
              <button
                className="modal-close icon-button logout-modal-close"
                type="button"
                onClick={handleCancelLogout}
                disabled={loggingOut}
                aria-label="Close logout confirmation"
              >
                <X size={18} />
              </button>

              <div className="logout-confirm-icon-wrap" aria-hidden="true">
                <LogOut size={24} />
              </div>

              <h2 id="logout-confirm-title" className="logout-confirm-title">
                Are you sure you want to log out?
              </h2>

              <p id="logout-confirm-description" className="logout-confirm-message">
                You will need to log in again to access your account.
              </p>

              <div className="logout-confirm-actions">
                <button
                  type="button"
                  className="logout-cancel-btn"
                  onClick={handleCancelLogout}
                  disabled={loggingOut}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="logout-proceed-btn"
                  onClick={handleConfirmLogout}
                  disabled={loggingOut}
                >
                  {loggingOut ? 'Logging Out...' : 'Yes, Log Out'}
                </button>
              </div>
            </section>
          </div>
        )}

        {orderSuccessToast && (
          <div
            className="order-success-toast"
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              top: '24px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 9999,
              background: '#1c2820',
              color: '#f6f0e8',
              padding: '14px 22px',
              borderRadius: '8px',
              boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              border: '1px solid rgba(74, 222, 128, 0.35)',
              maxWidth: '92vw'
            }}
          >
            <div style={{ color: '#4ade80', display: 'flex', alignItems: 'center' }}>
              <BadgeCheck size={26} />
            </div>
            <div>
              <strong style={{ display: 'block', fontSize: '0.98rem', color: '#ffffff', letterSpacing: '0.02em' }}>
                Order Placed Successfully!
              </strong>
              <div style={{ fontSize: '0.82rem', color: '#c5c0ba', marginTop: '2px' }}>
                {orderSuccessToast.orderId ? `Order #${orderSuccessToast.orderId} is confirmed.` : 'Your order is confirmed.'}
                {orderSuccessToast.transactionId ? ` Ref: ${orderSuccessToast.transactionId}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => { setOrderSuccessToast(null); setProfileTab('orders'); setLoginOpen(true); }}
              style={{
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.25)',
                color: '#fff',
                padding: '6px 14px',
                borderRadius: '4px',
                fontSize: '0.8rem',
                cursor: 'pointer',
                marginLeft: '8px',
                whiteSpace: 'nowrap'
              }}
            >
              View My Orders
            </button>
            <button
              type="button"
              onClick={() => setOrderSuccessToast(null)}
              aria-label="Close notification"
              style={{
                background: 'none',
                border: 'none',
                color: '#c5c0ba',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center'
              }}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {feedbackToast && (
          <div
            className="feedback-toast"
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              top: '24px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 9999,
              background: '#1c1917',
              color: '#f6f0e8',
              padding: '14px 22px',
              borderRadius: '8px',
              boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              border: '1px solid var(--line, #302722)',
              maxWidth: '92vw'
            }}
          >
            <div style={{ color: 'var(--coral, #E87552)', display: 'flex', alignItems: 'center' }}>
              <Bell size={22} />
            </div>
            <div style={{ fontSize: '0.9rem', color: '#ffffff' }}>
              {feedbackToast}
            </div>
            <button
              type="button"
              onClick={() => setFeedbackToast(null)}
              aria-label="Close notification"
              style={{
                background: 'none',
                border: 'none',
                color: '#c5c0ba',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center'
              }}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {imageViewerProduct ? (
          <main id="top" className="product-page-main">
            <div className="product-page-inner">
              {/* Breadcrumb Navigation & Back to Shop */}
              <nav className="product-page-nav-bar" aria-label="Breadcrumb">
                <button className="product-page-back-btn" type="button" onClick={handleBackToShop}>
                  <ArrowLeft size={16} /> Back to Shop
                </button>
                <div className="product-page-breadcrumbs">
                  <button type="button" onClick={closeImageViewer}>Home</button>
                  <span className="breadcrumb-sep">/</span>
                  <button
                    type="button"
                    onClick={() => {
                      const catName = resolveCategoryName(imageViewerProduct.category, categories);
                      handleSelectCategory(catName);
                      closeImageViewer();
                    }}
                  >
                    {resolveCategoryName(imageViewerProduct.category, categories)}
                  </button>
                  <span className="breadcrumb-sep">/</span>
                  <span className="breadcrumb-current">{imageViewerProduct.name}</span>
                </div>
              </nav>

              {/* Two-Column Grid */}
              <div className="product-page-grid">
                {/* Left Column: Gallery */}
                <div className="product-gallery">
                  <div className="product-gallery-main">
                    <img
                      src={viewerMainImage || imageViewerProduct.image}
                      alt={imageViewerProduct.name}
                      className="product-page-main-img"
                      onError={(e) => { e.currentTarget.src = FALLBACK_PRODUCT_IMAGE; }}
                    />
                  </div>
                  {imageViewerProduct.images && imageViewerProduct.images.length > 1 && (
                    <div className="product-gallery-thumbs" role="tablist" aria-label="Product thumbnails">
                      {imageViewerProduct.images.map((img, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setViewerMainImage(img)}
                          className={`product-gallery-thumb-btn ${(viewerMainImage || imageViewerProduct.image) === img ? 'is-active' : ''}`}
                          aria-label={`View thumbnail ${idx + 1}`}
                        >
                          <img
                            src={img}
                            alt={`${imageViewerProduct.name} thumbnail ${idx + 1}`}
                            onError={(e) => { e.currentTarget.src = FALLBACK_PRODUCT_IMAGE; }}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Column: Information & Actions */}
                <div className="product-details-content">
                  <div className="product-page-header-group">
                    <div className="product-page-badge-row">
                      <span className="product-page-cat-label">
                        {resolveCategoryName(imageViewerProduct.category, categories)}
                      </span>
                      {viewerIsRental && (
                        <span className="product-pill rental-pill">Rental Piece</span>
                      )}
                      {imageViewerProduct.isOutOfStock || Number(imageViewerProduct.stock) <= 0 || imageViewerProduct.status === 'Out of Stock' ? (
                        <span className="product-pill out-of-stock-pill">Out of Stock</span>
                      ) : (
                        <span className="product-pill in-stock-pill">In Stock ({imageViewerProduct.stock} available)</span>
                      )}
                    </div>
                    <h1 className="product-page-title">{imageViewerProduct.name}</h1>
                    <div className="product-page-price-row">
                      {viewerIsRental ? (
                        <div className="product-page-rental-pricing-headline">
                          <div className="product-page-daily-rate-wrap">
                            <span className="product-page-daily-rate-val">₹{Math.round((Number(imageViewerProduct.rawPrice) || 0) * 0.05).toLocaleString('en-IN')}</span>
                            <span className="product-page-daily-rate-unit">/ day (Est. Rental Rate)</span>
                          </div>
                          <span className="product-page-retail-ref">Retail Value: {imageViewerProduct.price}</span>
                        </div>
                      ) : (
                        <span className="product-page-price-val">{imageViewerProduct.price}</span>
                      )}
                    </div>
                  </div>

                  {/* Specifications */}
                  <div className="product-page-specs">
                    <div className="product-spec-row">
                      <span className="spec-label">Category</span>
                      <span className="spec-val">
                        {resolveCategoryName(imageViewerProduct.category, categories)}
                      </span>
                    </div>
                    <div className="product-spec-row">
                      <span className="spec-label">Availability</span>
                      <span className="spec-val">
                        {imageViewerProduct.isOutOfStock || Number(imageViewerProduct.stock) <= 0 || imageViewerProduct.status === 'Out of Stock'
                          ? 'Out of Stock'
                          : `${imageViewerProduct.stock} Available`}
                      </span>
                    </div>
                    {imageViewerProduct.material && (
                      <div className="product-spec-row">
                        <span className="spec-label">Material</span>
                        <span className="spec-val">{imageViewerProduct.material}</span>
                      </div>
                    )}
                    {imageViewerProduct.weight && (
                      <div className="product-spec-row">
                        <span className="spec-label">Weight</span>
                        <span className="spec-val">{imageViewerProduct.weight}</span>
                      </div>
                    )}
                    {imageViewerProduct.size && (
                      <div className="product-spec-row">
                        <span className="spec-label">Size</span>
                        <span className="spec-val">{imageViewerProduct.size}</span>
                      </div>
                    )}
                    {isRentalItem(imageViewerProduct) && (
                      <div className="product-spec-row">
                        <span className="spec-label">Rental Available</span>
                        <span className="spec-val" style={{ color: 'var(--coral)' }}>Yes</span>
                      </div>
                    )}
                  </div>

                  {/* Description */}
                  {imageViewerProduct.description && (
                    <div className="product-page-desc-block">
                      <h3 className="product-page-section-heading">About this piece</h3>
                      <p>{imageViewerProduct.description}</p>
                    </div>
                  )}

                  {/* Actions / Rental */}
                  {imageViewerProduct.isOutOfStock || Number(imageViewerProduct.stock) <= 0 || imageViewerProduct.status === 'Out of Stock' ? (
                    <div className="product-page-actions-row">
                      <button className="primary-button product-page-primary-btn" type="button" disabled style={{ opacity: 0.6, cursor: 'not-allowed' }}>
                        Out of Stock
                      </button>
                      <button
                        type="button"
                        className={`product-page-wishlist-icon-btn ${liked.some(p => p._id === imageViewerProduct._id) ? 'is-liked' : ''}`}
                        onClick={() => toggleWishlist(imageViewerProduct)}
                        aria-label={liked.some(p => p._id === imageViewerProduct._id) ? 'Remove from wishlist' : 'Add to wishlist'}
                      >
                        <Heart size={20} fill={liked.some(p => p._id === imageViewerProduct._id) ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  ) : viewerIsRental ? (
                    viewerRentalConfirmation ? (
                      <div className="viewer-rental-confirmed-card" style={{ background: 'var(--surface-color)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '1.25rem', marginTop: '1rem' }}>
                        <div className="viewer-rental-confirmed-header" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '1rem' }}>
                          <div className="viewer-rental-badge-icon" style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(217, 119, 6, 0.15)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <BadgeCheck size={28} />
                          </div>
                          <div>
                            <span className="rental-status-tag pending" style={{ display: 'inline-block', fontSize: '0.72rem', textTransform: 'uppercase', padding: '2px 8px', borderRadius: '12px', background: 'rgba(217, 119, 6, 0.2)', color: '#d97706', fontWeight: 600, letterSpacing: '0.04em' }}>
                              Status: {viewerRentalConfirmation.status || 'Pending'}
                            </span>
                            <h3 style={{ margin: '4px 0 2px', fontSize: '1.15rem', color: 'var(--ink)' }}>Rental Request Submitted</h3>
                            <p style={{ margin: 0, fontSize: '0.8rem', fontFamily: 'monospace', color: 'var(--muted)' }}>
                              Request ID: #{viewerRentalConfirmation._id}
                            </p>
                          </div>
                        </div>

                        <div className="rental-booking-summary" style={{ marginTop: '0', background: 'var(--paper-elevated, #14382C)', padding: '1rem', borderRadius: '6px' }}>
                          <h4 style={{ margin: '0 0 10px', fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--gold, #E7D5AE)' }}>Confirmed Request Details</h4>
                          <div className="rental-summary-row">
                            <span>Rental Period:</span>
                            <strong>
                              {new Date(viewerRentalConfirmation.startDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} – {new Date(viewerRentalConfirmation.endDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </strong>
                          </div>
                          <div className="rental-summary-row">
                            <span>Rental Duration:</span>
                            <strong>
                              {Math.max(1, Math.ceil((new Date(viewerRentalConfirmation.endDate) - new Date(viewerRentalConfirmation.startDate)) / (1000 * 60 * 60 * 24)))} day(s)
                            </strong>
                          </div>
                          <div className="rental-summary-row">
                            <span>Rental Fee (Backend Confirmed):</span>
                            <strong style={{ color: 'var(--coral, #E87552)' }}>₹{Number(viewerRentalConfirmation.rentalFee).toLocaleString('en-IN')}</strong>
                          </div>
                          <div className="rental-summary-row">
                            <span>Refundable Security Deposit:</span>
                            <strong>₹{Number(viewerRentalConfirmation.depositAmount).toLocaleString('en-IN')}</strong>
                          </div>
                          <div className="rental-summary-divider" />
                          <div className="rental-summary-row rental-total-row">
                            <span>Total Due on Approval:</span>
                            <strong>₹{(Number(viewerRentalConfirmation.rentalFee) + Number(viewerRentalConfirmation.depositAmount)).toLocaleString('en-IN')}</strong>
                          </div>
                          <p className="rental-summary-note">
                            ✓ Your request has been recorded with <strong>Pending</strong> status. No payment or deposit was charged. Our team will verify date availability and contact you.
                          </p>
                        </div>

                        <div className="product-page-actions-row" style={{ marginTop: '14px' }}>
                          <button
                            className="primary-button product-page-primary-btn"
                            type="button"
                            onClick={() => {
                              closeImageViewer();
                              setProfileTab('orders');
                              setLoginOpen(true);
                            }}
                          >
                            View My Rentals
                          </button>
                          <button
                            className="product-page-secondary-btn"
                            type="button"
                            onClick={() => {
                              setViewerRentalConfirmation(null);
                              setViewerRentalMessage('');
                            }}
                          >
                            Book Different Dates
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="product-page-rental-box">
                        <h3 className="product-page-section-heading" style={{ margin: 0 }}>Rental Booking Period</h3>
                        <div className="rental-booking-dates">
                          <div className="field">
                            <label htmlFor="viewer-rental-start">Start Date</label>
                            <input
                              id="viewer-rental-start"
                              type="date"
                              min={tomorrow}
                              value={rentalStartDate}
                              onChange={(e) => { setRentalStartDate(e.target.value); setViewerRentalMessage(''); }}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="viewer-rental-end">End Date</label>
                            <input
                              id="viewer-rental-end"
                              type="date"
                              min={rentalStartDate || tomorrow}
                              value={rentalEndDate}
                              onChange={(e) => { setRentalEndDate(e.target.value); setViewerRentalMessage(''); }}
                            />
                          </div>
                        </div>
                        {rentalStartDate && rentalEndDate && new Date(rentalEndDate) <= new Date(rentalStartDate) && (
                          <p className="field-error" style={{ color: '#d9534f', fontSize: '0.8rem', marginTop: '6px' }}>
                            End date must be at least 1 day after the start date.
                          </p>
                        )}
                        {viewerRentalDuration > 0 ? (
                          <div className="rental-booking-summary" style={{ marginTop: '8px' }}>
                            <h4>Estimated Rental Information</h4>
                            <p className="rental-summary-row">
                              <span>Rental Duration:</span>
                              <strong>{viewerRentalDuration} day(s)</strong>
                            </p>
                            <p className="rental-summary-row">
                              <span>Estimated Rental Fee:</span>
                              <strong>₹{viewerRentalFee.toLocaleString('en-IN')}</strong>
                            </p>
                            <p className="rental-summary-row">
                              <span>Estimated Security Deposit:</span>
                              <strong>₹{viewerDeposit.toLocaleString('en-IN')} (Refundable)</strong>
                            </p>
                            <div className="rental-summary-divider" />
                            <p className="rental-summary-row rental-total-row">
                              <span>Estimated Total Due on Store Approval:</span>
                              <strong>₹{(viewerRentalFee + viewerDeposit).toLocaleString('en-IN')}</strong>
                            </p>
                            <p className="rental-summary-note">
                              Charges shown are estimates calculated using backend rates (5%/day, min ₹50 + 30% refundable deposit). The rental request is submitted with 'Pending' status. Dates and availability are subject to store confirmation; no payment or deposit is charged now.
                            </p>
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: '8px', fontStyle: 'italic' }}>
                            Select start and end dates to calculate estimated rental charges and refundable deposit.
                          </p>
                        )}
                        {viewerRentalMessage && (
                          <p style={{ color: viewerRentalSuccess ? '#397052' : '#d9534f', fontSize: '0.85rem', margin: '6px 0', textAlign: 'center' }}>
                            {viewerRentalMessage}
                          </p>
                        )}
                        <div className="product-page-actions-row">
                          <button
                            className="primary-button product-page-primary-btn"
                            type="button"
                            disabled={viewerRentalLoading || !rentalStartDate || !rentalEndDate || viewerRentalDuration <= 0}
                            style={viewerRentalLoading || !rentalStartDate || !rentalEndDate || viewerRentalDuration <= 0 ? { opacity: 0.85, cursor: 'not-allowed' } : {}}
                            onClick={() => handleViewerRentalRequest(imageViewerProduct)}
                          >
                            {viewerRentalLoading ? 'Submitting...' : 'Request Rental'} <ArrowRight size={16} />
                          </button>
                          <button
                            className="product-page-secondary-btn"
                            type="button"
                            disabled={cartLoading}
                            onClick={() => addToCart(imageViewerProduct, true)}
                          >
                            Add to Bag
                          </button>
                          <button
                            type="button"
                            className={`product-page-wishlist-icon-btn ${liked.some(p => p._id === imageViewerProduct._id) ? 'is-liked' : ''}`}
                            onClick={() => toggleWishlist(imageViewerProduct)}
                            aria-label={liked.some(p => p._id === imageViewerProduct._id) ? 'Remove from wishlist' : 'Add to wishlist'}
                          >
                            <Heart size={20} fill={liked.some(p => p._id === imageViewerProduct._id) ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="product-page-actions-row">
                      <button
                        className="primary-button product-page-primary-btn"
                        type="button"
                        disabled={cartLoading}
                        onClick={() => addToCart(imageViewerProduct)}
                      >
                        Add to Bag
                      </button>
                      <button
                        className="product-page-buynow-btn"
                        type="button"
                        disabled={cartLoading}
                        onClick={() => addToCart(imageViewerProduct, true)}
                      >
                        Buy Now <ArrowRight size={16} />
                      </button>
                      <button
                        type="button"
                        className={`product-page-wishlist-icon-btn ${liked.some(p => p._id === imageViewerProduct._id) ? 'is-liked' : ''}`}
                        onClick={() => toggleWishlist(imageViewerProduct)}
                        aria-label={liked.some(p => p._id === imageViewerProduct._id) ? 'Remove from wishlist' : 'Add to wishlist'}
                        title={liked.some(p => p._id === imageViewerProduct._id) ? 'Saved to Wishlist' : 'Add to Wishlist'}
                      >
                        <Heart size={20} fill={liked.some(p => p._id === imageViewerProduct._id) ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  )}

                  {/* Customer Reviews Section */}
                  <div className="product-page-reviews-block">
                    <div className="product-reviews-header">
                      <div className="product-reviews-title-wrap">
                        <h3 className="product-page-section-heading" style={{ margin: 0 }}>Customer Reviews</h3>
                        {productPopupReviewsLoading ? (
                          <span className="product-reviews-sub">Loading reviews...</span>
                        ) : productPopupReviewsError ? (
                          <span className="product-reviews-sub" style={{ color: '#d9534f' }}>{productPopupReviewsError}</span>
                        ) : productPopupReviews.length === 0 ? (
                          <span className="product-reviews-sub">No reviews yet for this piece</span>
                        ) : (
                          <div className="product-rating-score-row">
                            <div className="product-review-stars">
                              {[...Array(5)].map((_, i) => {
                                const avgScore = Math.round(productPopupReviews.reduce((sum, r) => sum + r.rating, 0) / productPopupReviews.length);
                                const isFilled = i < avgScore;
                                return (
                                  <Star
                                    key={i}
                                    size={16}
                                    fill={isFilled ? "#E7D5AE" : "rgba(231, 213, 174, 0.08)"}
                                    color={isFilled ? "#E7D5AE" : "#C9B68D"}
                                    strokeWidth={1.75}
                                  />
                                );
                              })}
                            </div>
                            <strong className="product-score-number">
                              {(productPopupReviews.reduce((sum, r) => sum + r.rating, 0) / productPopupReviews.length).toFixed(1)}
                            </strong>
                            <span className="product-review-count">({productPopupReviews.length} {productPopupReviews.length === 1 ? 'review' : 'reviews'})</span>
                          </div>
                        )}
                      </div>
                      <button
                        id="product-write-review-btn"
                        type="button"
                        className="write-review-btn product-page-write-btn"
                        disabled={reviewCheckingEligibility}
                        onClick={handleProductWriteReviewClick}
                      >
                        {reviewCheckingEligibility ? 'CHECKING...' : 'WRITE A REVIEW →'}
                      </button>
                    </div>

                    {reviewEligibilityMessage && (
                      <div
                        id="product-review-inline-alert"
                        role="alert"
                        style={{ marginTop: '8px', padding: '10px 16px', background: 'var(--paper, #141211)', border: '1px solid var(--line, #302722)', color: 'var(--ink, #fff)', fontSize: '13px', borderRadius: '6px', textAlign: 'center', lineHeight: 1.5 }}
                      >
                        {reviewEligibilityMessage}
                      </div>
                    )}

                    {!productPopupReviewsLoading && !productPopupReviewsError && productPopupReviews.length > 0 && (() => {
                      const safeIndex = Math.min(Math.max(0, currentReviewIndex), productPopupReviews.length - 1);
                      const activeReview = productPopupReviews[safeIndex];
                      if (!activeReview) return null;
                      return (
                        <div className="product-page-review-card">
                          <div className="popup-review-author">
                            <div className="popup-review-avatar">
                              {(activeReview.customerId?.name || 'C').charAt(0).toUpperCase()}
                            </div>
                            <div className="popup-review-author-info">
                              <div className="popup-review-author-name">{activeReview.customerId?.name || 'Customer'}</div>
                              <div className="popup-review-verified">
                                <BadgeCheck size={12} /> Verified Buyer
                                {activeReview.createdAt && (
                                  <span style={{ color: '#888', textTransform: 'none', marginLeft: '6px' }}>
                                    • {new Date(activeReview.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="product-review-stars" style={{ justifyContent: 'center', margin: '10px 0' }}>
                            {[...Array(5)].map((_, i) => {
                              const isFilled = i < activeReview.rating;
                              return (
                                <Star
                                  key={i}
                                  size={15}
                                  fill={isFilled ? "#E7D5AE" : "rgba(231, 213, 174, 0.08)"}
                                  color={isFilled ? "#E7D5AE" : "#C9B68D"}
                                  strokeWidth={1.75}
                                />
                              );
                            })}
                          </div>
                          <p className="product-review-comment">&ldquo;{activeReview.comment}&rdquo;</p>
                          {productPopupReviews.length > 1 && (
                            <div className="popup-review-controls" style={{ marginTop: '16px' }}>
                              <button className="popup-review-btn" onClick={() => setCurrentReviewIndex(prev => (prev === 0 ? productPopupReviews.length - 1 : prev - 1))} aria-label="Previous review">
                                <ChevronLeft size={18} />
                              </button>
                              <span>{safeIndex + 1} / {productPopupReviews.length}</span>
                              <button className="popup-review-btn" onClick={() => setCurrentReviewIndex(prev => (prev === productPopupReviews.length - 1 ? 0 : prev + 1))} aria-label="Next review">
                                <ChevronRight size={18} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </main>
        ) : (
          <main id="top">
            <PromotionalBannerCarousel slides={HOME_PROMO_SLIDES} />

            {/* ── Shopping Discovery Shortcuts Section ──────────────────────── */}
            <section className="discovery-shortcuts-section" id="discovery" aria-label="Shopping Discovery">
              <div className="discovery-shortcuts-inner">
                <div className="discovery-shortcuts-header">
                  <span className="discovery-shortcuts-eyebrow">Curated Collections</span>
                  <h2 className="discovery-shortcuts-title">Shopping Discovery</h2>
                  <p className="discovery-shortcuts-subtitle">Discover handcrafted jewellery curated for every style, celebration, and everyday ritual</p>
                </div>

                <div className="discovery-shortcuts-grid" role="tablist" aria-label="Shopping Discovery Shortcuts">
                  <button
                    type="button"
                    role="tab"
                    id="shortcut-new-arrivals"
                    aria-selected={discoveryTab === 'new-arrivals'}
                    className={`discovery-shortcut-card ${discoveryTab === 'new-arrivals' ? 'active' : ''}`}
                    onClick={() => {
                      const next = discoveryTab === 'new-arrivals' ? null : 'new-arrivals';
                      setDiscoveryTab(next);
                      if (next) {
                        setCategory('All pieces');
                      }
                    }}
                  >
                    <div className="discovery-shortcut-icon">
                      <Sparkles size={22} />
                    </div>
                    <div className="discovery-shortcut-body">
                      <div className="discovery-shortcut-title-row">
                        <span className="discovery-shortcut-title">New Arrivals</span>
                        <span className="discovery-shortcut-status">
                          {discoveryTab === 'new-arrivals' ? 'Active' : 'Browse'}
                        </span>
                      </div>
                      <p className="discovery-shortcut-description">
                        Freshly launched creations ordered by real creation date
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    id="shortcut-best-sellers"
                    aria-selected={discoveryTab === 'best-sellers'}
                    className={`discovery-shortcut-card ${discoveryTab === 'best-sellers' ? 'active' : ''}`}
                    onClick={() => {
                      const next = discoveryTab === 'best-sellers' ? null : 'best-sellers';
                      setDiscoveryTab(next);
                      if (next) setCategory('All pieces');
                    }}
                  >
                    <div className="discovery-shortcut-icon">
                      <Flame size={22} />
                    </div>
                    <div className="discovery-shortcut-body">
                      <div className="discovery-shortcut-title-row">
                        <span className="discovery-shortcut-title">Best Sellers</span>
                        <span className="discovery-shortcut-status">
                          {discoveryTab === 'best-sellers' ? 'Active' : 'Browse'}
                        </span>
                      </div>
                      <p className="discovery-shortcut-description">
                        Customer favourites based on verified sales & order records
                      </p>
                    </div>
                  </button>

                  <div
                    role="tab"
                    tabIndex={0}
                    id="shortcut-rental-collection"
                    aria-selected={discoveryTab === 'rental-collection' || category?.toLowerCase() === 'rentals'}
                    className={`discovery-shortcut-card discovery-rental-card ${discoveryTab === 'rental-collection' || category?.toLowerCase() === 'rentals' ? 'active' : ''}`}
                    onClick={handleExploreRentals}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleExploreRentals();
                      }
                    }}
                  >
                    <div className="discovery-shortcut-icon">
                      <Gem size={22} />
                    </div>
                    <div className="discovery-shortcut-body">
                      <div className="discovery-shortcut-title-row">
                        <span className="discovery-shortcut-title">Rental Collection</span>
                        <span className="discovery-shortcut-status">
                          {discoveryTab === 'rental-collection' || category?.toLowerCase() === 'rentals' ? 'Active' : 'Rent'}
                        </span>
                      </div>
                      <p className="discovery-shortcut-description">
                        Discover exquisite jewellery for your special moments, available to rent.
                      </p>
                      <div className="discovery-rental-action-wrap">
                        <button
                          type="button"
                          className="discovery-rental-explore-btn"
                          onClick={handleExploreRentals}
                          aria-label="Explore Rentals Collection"
                        >
                          <span>Explore Rentals</span>
                          <ArrowRight size={13} className="discovery-rental-btn-arrow" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {discoveryTab && (
                  <div className="discovery-active-banner">
                    <span>
                      Currently filtering by:{' '}
                      <strong>
                        {discoveryTab === 'new-arrivals'
                          ? '✨ New Arrivals (Sorted by verified creation timestamp)'
                          : discoveryTab === 'best-sellers'
                            ? '🔥 Best Sellers (Verified sales & order volume check)'
                            : '💎 Rental Collection (Handcrafted jewellery available to rent)'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      className="discovery-clear-btn"
                      onClick={() => {
                        setDiscoveryTab(null);
                        setCategory('All pieces');
                      }}
                    >
                      View All Pieces <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            </section>
            <section className="collection-section" id="shop">
              <div className="section-heading">
                <div className="section-heading-left">
                  {isDedicatedListing && <p className="eyebrow"><a href="/" onClick={(e) => { e.preventDefault(); window.history.pushState({}, '', '/'); setRouteLocation({ pathname: '/', search: '' }); setSelectedCategories([]); setSearchQuery(''); setCategory('All pieces') }}>Home</a> / {searchQuery ? 'Search' : resolveCategoryName(selectedCategories[0], categories)}</p>}
                  <p className="eyebrow">
                    {searchQuery
                      ? 'Search Results'
                      : discoveryTab === 'new-arrivals'
                        ? 'Latest Additions • Verified Timestamps'
                        : discoveryTab === 'best-sellers'
                          ? 'Verified Customer Favourites • Actual Sales'
                          : discoveryTab === 'rental-collection' || isCurrentCategoryRental
                            ? 'Special Occasions • Available for Hire'
                            : selectedCategories.length > 0
                              ? 'Filtered Collection'
                              : 'Curated for you'}
                  </p>
                  <div className="search-heading-row">
                    <h2>
                      {searchQuery
                        ? `Search results for "${searchQuery}"`
                        : discoveryTab === 'new-arrivals'
                          ? 'New Arrivals'
                          : discoveryTab === 'best-sellers'
                            ? 'Best Sellers'
                            : discoveryTab === 'rental-collection' || isCurrentCategoryRental
                              ? (selectedCategories.length === 1
                                  ? resolveCategoryName(selectedCategories[0], categories)
                                  : selectedCategories.length > 1
                                    ? selectedCategories.map(cat => resolveCategoryName(cat, categories)).join(' & ')
                                    : 'Rental Collection')
                              : selectedCategories.length === 1
                                ? resolveCategoryName(selectedCategories[0], categories)
                                : selectedCategories.length > 1
                                  ? selectedCategories.map(cat => resolveCategoryName(cat, categories)).join(' & ')
                                  : 'The Varnika Edit'}
                    </h2>
                    {searchQuery && (
                      <button
                        type="button"
                        id="search-all-pieces-btn"
                        className="search-all-pieces-btn"
                        onClick={handleClearSearch}
                        aria-label="Clear search and view all pieces"
                      >
                        <Sparkles size={14} className="search-all-pieces-icon" aria-hidden="true" />
                        <span>Clear Search</span>
                      </button>
                    )}
                    {!searchQuery && !discoveryTab && selectedCategories.length > 0 && (
                      <div className="active-category-chip-wrap">
                        <span>Category: <strong>{selectedCategories.map(cat => resolveCategoryName(cat, categories)).join(', ')}</strong></span>
                        {isCurrentCategoryRental && (
                          <span className="filter-badge-rent" style={{ fontSize: '9px', padding: '1px 5px' }}>RENT</span>
                        )}
                        <button
                          type="button"
                          className="active-category-chip-clear"
                          onClick={() => {
                            setSelectedCategories([])
                            setSelectedCategoriesInFilter([])
                            setCategory('All pieces')
                          }}
                          aria-label="Clear category filter"
                          title="Clear filter and show all pieces"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                  {isDedicatedListing && <p className="catalog-result-count">{listingLoading ? 'Finding pieces…' : `${listingTotal} ${listingTotal === 1 ? 'piece' : 'pieces'} found`}</p>}
                </div>
                <div className="collection-actions">
                  {discoveryTab === 'best-sellers' ? (
                    <span
                      className="product-sort-dropdown"
                      role="status"
                      aria-label="Best Sellers ranked by units sold"
                      style={{ display: 'inline-flex', alignItems: 'center', padding: '0 12px', backgroundImage: 'none', cursor: 'default' }}
                    >
                      Ranked by units sold
                    </span>
                  ) : isDedicatedListing ? null : (
                    <select
                      id="product-sort-select"
                      value={sortOption}
                      onChange={e => setSortOption(e.target.value)}
                      className="product-sort-dropdown"
                      aria-label="Sort products by price"
                    >
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                    </select>
                  )}
                  <div className="collection-bag-group">
                    <button
                      className="collection-bag-button"
                      type="button"
                      onClick={() => setCartOpen(true)}
                      aria-label={'Shopping bag with ' + cartCount + ' items'}
                    >
                      <ShoppingBag size={19} />
                      <span>Bag ({cartCount})</span>
                    </button>
                    <button
                      className="collection-bag-button"
                      type="button"
                      onClick={() => setWishlistOpen(true)}
                      aria-label={'Wishlist with ' + liked.length + ' items'}
                    >
                      <Heart size={18} />
                      <span>Wishlist ({liked.length})</span>
                    </button>
                  </div>
                </div>
              </div>
              {isDedicatedListing && <form className="listing-controls" aria-label="Product filters" onSubmit={event => { event.preventDefault(); updateListingFilter(listingFilterDraft) }}>
                <label>Min price <input type="number" min="0" value={listingFilterDraft.minPrice} onChange={e => setListingFilterDraft(prev => ({ ...prev, minPrice: e.target.value }))} /></label>
                <label>Max price <input type="number" min="0" value={listingFilterDraft.maxPrice} onChange={e => setListingFilterDraft(prev => ({ ...prev, maxPrice: e.target.value }))} /></label>
                <label>Material <input type="text" value={listingFilterDraft.material} onChange={e => setListingFilterDraft(prev => ({ ...prev, material: e.target.value }))} placeholder="Gold, silver…" /></label>
                <label>Availability <select value={listingFilterDraft.available} onChange={e => setListingFilterDraft(prev => ({ ...prev, available: e.target.value }))}><option value="">Available only</option><option value="false">Unavailable only</option><option value="all">All products</option></select></label>
                <label>Sort <select value={sortOption} onChange={e => updateListingFilter({ ...listingFilters, page: 1, sort: e.target.value })}><option value="newest">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="popular">Popular</option><option value="rating">Top rated</option></select></label>
                <button type="submit">Apply filters</button>
                <button type="button" onClick={() => updateListingFilter({ minPrice: '', maxPrice: '', material: '', available: '', page: 1, sort: 'price_asc' })}>Clear all</button>
              </form>}
              {isDedicatedListing && listingNotFound ? (
                <div className="search-empty-results-box" role="status"><h3 className="search-empty-title">Category not found</h3><p className="search-empty-text">This jewellery category is not available.</p><button type="button" className="search-all-pieces-btn" onClick={handleResetToAllPieces}>Browse all pieces</button></div>
              ) : isDedicatedListing && routeLocation.pathname === '/search' && !(new URLSearchParams(routeLocation.search).get('q') || '').trim() ? (
                <div className="search-empty-results-box" role="status"><h3 className="search-empty-title">Search for a piece</h3><p className="search-empty-text">Enter a product name or category in the search field above.</p></div>
              ) : isDedicatedListing && listingLoading ? (
                <p className="catalog-message">Loading matching pieces…</p>
              ) : isDedicatedListing && listingError ? (
                <p className="catalog-message catalog-error" role="alert">Couldn't load results: {listingError}</p>
              ) : !isDedicatedListing && catalogLoading ? (
                <p className="catalog-message">Loading the collection...</p>
              ) : !isDedicatedListing && catalogError ? (
                <p className="catalog-message catalog-error" role="alert">Couldn't load products: {catalogError}</p>
              ) : discoveryTab === 'best-sellers' && visibleProducts.length === 0 ? (
                <div className="discovery-empty-rental-box" role="status">
                  <div className="discovery-shortcut-icon" style={{ margin: '0 auto 16px auto' }}>
                    <Flame size={24} />
                  </div>
                  <h3 style={{ fontFamily: 'var(--serif)', fontSize: '1.4rem', color: 'var(--ink)', marginBottom: '8px' }}>
                    No Best Sellers Recorded Yet
                  </h3>
                  <p style={{ color: 'var(--muted)', fontSize: '0.9rem', maxWidth: '440px', margin: '0 auto 20px auto', lineHeight: '1.5' }}>
                    Our best sellers are calculated strictly from verified completed orders. Once customer purchases are fulfilled, top creations will be featured here.
                  </p>
                  <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="search-all-pieces-btn"
                      onClick={() => setDiscoveryTab('new-arrivals')}
                    >
                      <Sparkles size={14} className="search-all-pieces-icon" aria-hidden="true" />
                      <span>View New Arrivals</span>
                    </button>
                    <button
                      type="button"
                      className="search-all-pieces-btn"
                      style={{ background: 'transparent', color: 'var(--ink)', border: '1px solid var(--border)' }}
                      onClick={handleResetToAllPieces}
                    >
                      <span>Browse All Pieces</span>
                    </button>
                  </div>
                </div>
              ) : searchQuery && visibleProducts.length === 0 ? (
                <div className="search-empty-results-box" role="status">
                  <div className="search-empty-icon">
                    <Search size={28} aria-hidden="true" />
                  </div>
                  <h3 className="search-empty-title">No pieces found matching &ldquo;{searchQuery}&rdquo;</h3>
                  <p className="search-empty-text">
                    We couldn&apos;t find any pieces matching your search. Return to our complete collection to explore all jewellery designs.
                  </p>
                  <button
                    type="button"
                    id="search-empty-all-pieces-btn"
                    className="search-all-pieces-btn"
                    onClick={handleClearSearch}
                  >
                    <Sparkles size={14} className="search-all-pieces-icon" aria-hidden="true" />
                    <span>Clear Search</span>
                  </button>
                </div>
              ) : !searchQuery && selectedCategories.length > 0 && visibleProducts.length === 0 ? (
                <div className="discovery-empty-rental-box" role="status">
                  <div className="discovery-shortcut-icon" style={{ margin: '0 auto 16px auto' }}>
                    <Gem size={24} />
                  </div>
                  <h3 style={{ fontFamily: 'var(--serif)', fontSize: '1.4rem', color: 'var(--ink)', marginBottom: '8px' }}>
                    {selectedCategories.length === 1
                      ? `No Pieces Currently in ${resolveCategoryName(selectedCategories[0], categories)}`
                      : 'No Pieces Currently Available'}
                  </h3>
                  <p style={{ color: 'var(--muted)', fontSize: '0.9rem', maxWidth: '440px', margin: '0 auto 20px auto', lineHeight: '1.5' }}>
                    {selectedCategories.length === 1
                      ? `There are no pieces currently available in ${resolveCategoryName(selectedCategories[0], categories)}. Please explore other collections or view all pieces.`
                      : `There are no pieces currently available in the selected categories (${selectedCategories.map(cat => resolveCategoryName(cat, categories)).join(', ')}). Please explore other collections or view all pieces.`}
                  </p>
                  <button
                    type="button"
                    className="search-all-pieces-btn"
                    onClick={handleResetToAllPieces}
                  >
                    <Sparkles size={14} className="search-all-pieces-icon" aria-hidden="true" />
                    <span>View All Pieces</span>
                  </button>
                </div>
              ) : (discoveryTab === 'rental-collection' || category?.toLowerCase() === 'rentals' || isCurrentCategoryRental) && visibleProducts.length === 0 ? (
                <div className="discovery-empty-rental-box" role="status">
                  <div className="discovery-shortcut-icon" style={{ margin: '0 auto 16px auto' }}>
                    <Gem size={24} />
                  </div>
                  <h3 style={{ fontFamily: 'var(--serif)', fontSize: '1.4rem', color: 'var(--ink)', marginBottom: '8px' }}>
                    {category && category !== 'All pieces'
                      ? `No Rental Pieces in "${resolveCategoryName(category, categories)}"`
                      : 'No Rental Pieces Currently Available'}
                  </h3>
                  <p style={{ color: 'var(--muted)', fontSize: '0.9rem', maxWidth: '440px', margin: '0 auto 20px auto', lineHeight: '1.5' }}>
                    {category && category !== 'All pieces'
                      ? `There are currently no rental items in ${resolveCategoryName(category, categories)}. Clear the filter to view all available rental jewellery.`
                      : 'Our exquisite rental collection is continuously updated. Please check back soon or browse our full catalogue.'}
                  </p>
                  <button
                    type="button"
                    className="search-all-pieces-btn"
                    onClick={() => {
                      if (discoveryTab === 'rental-collection' || isCurrentCategoryRental) {
                        setCategory('All pieces')
                        setSelectedCategories([])
                        setSelectedCategoriesInFilter([])
                      } else {
                        handleResetToAllPieces()
                      }
                    }}
                  >
                    <Sparkles size={14} className="search-all-pieces-icon" aria-hidden="true" />
                    <span>{discoveryTab === 'rental-collection' || isCurrentCategoryRental ? 'View All Rentals' : 'View All Pieces'}</span>
                  </button>
                </div>
              ) : (
                <div className="product-grid" ref={productGridRef}>
                  {visibleProducts.map((product) => (
                    <article className="product-card" key={product._id || product.id || product.name}>
                      <div className="product-image" role="button" tabIndex="0" onClick={() => openImageViewer(product)} onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && openImageViewer(product)}>
                        <img src={product.image} alt={product.name} />
                        {product.tag ? (
                          <span className="product-tag">{product.tag}</span>
                        ) : discoveryTab === 'new-arrivals' ? (
                          <span className="product-tag new-arrival-tag">New</span>
                        ) : discoveryTab === 'best-sellers' ? (
                          <span className="product-tag best-seller-tag">Best Seller</span>
                        ) : null}
                        <button className={'heart-button ' + (liked.some(p => p._id === product._id) ? 'liked' : '')} type="button" onClick={(event) => { event.stopPropagation(); setLiked((items) => items.some(p => p._id === product._id) ? items.filter((item) => item._id !== product._id) : [...items, product]) }} aria-label="Toggle wishlist">
                          <Heart size={18} fill={liked.some(p => p._id === product._id) ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                      <div className="product-info">
                        <div>
                          <h3>{product.name}</h3>
                          <p>{resolveCategoryName(product.category, categories)}</p>
                        </div>
                        <strong>{product.price}</strong>
                      </div>
                      <div className="product-actions">
                        <button className="add-button" type="button" disabled={cartLoading || (isDedicatedListing && (product.isOutOfStock || product.available === false || product.status === 'Inactive' || product.status === 'Out of Stock'))} onClick={() => addToCart(product)}>
                          Add to bag <span>+</span>
                        </button>
                        <button className="buy-product-button" type="button" disabled={cartLoading || (isDedicatedListing && (product.isOutOfStock || product.available === false || product.status === 'Inactive' || product.status === 'Out of Stock'))} onClick={() => { if (product.isRental || isRentalCategoryVariation(product.category)) { openImageViewer(product); } else { addToCart(product, true); } }}>
                          {product.isRental || isRentalCategoryVariation(product.category) ? 'Rent now' : 'Buy now'} <ArrowRight size={14} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {isDedicatedListing && listingResults && listingTotal > 20 && <nav className="listing-pagination" aria-label="Product pages"><button type="button" disabled={listingFilters.page <= 1} onClick={() => updateListingFilter({ page: listingFilters.page - 1 })}>Previous</button><span>Page {listingFilters.page} of {Math.ceil(listingTotal / 20)}</span><button type="button" disabled={listingFilters.page >= Math.ceil(listingTotal / 20)} onClick={() => updateListingFilter({ page: listingFilters.page + 1 })}>Next</button></nav>}
            </section>

            <section className="story-section" id="story"><div className="story-image"><img src="https://images.unsplash.com/photo-1611652022419-a9419f74343d?auto=format&fit=crop&w=1000&q=85" alt="Delicate gold bracelet" /></div><div className="story-copy"><p className="eyebrow">A little more meaning</p><h2>Jewellery that<br /><em>keeps up with you.</em></h2><p>Varnika Fine Jewellery is for the rituals, celebrations and everyday adventures that make a life yours.</p>

              <section className="reviews-section-premium" id="reviews">
                {appReviewsLoading ? (
                  <div className="reviews-empty">Loading customer experiences...</div>
                ) : appReviews.length === 0 ? (
                  <div className="reviews-empty">
                    <p>Be the first to share your experience.</p>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <button
                        id="empty-write-review-btn"
                        type="button"
                        className="primary-button"
                        onClick={(e) => {
                          e.preventDefault();
                          if (!user) {
                            showInlineAlert();
                          } else {
                            setAppReviewSubmitMessage('');
                            setAppReviewForm({ rating: 5, comment: '' });
                            setWriteAppReviewOpen(true);
                          }
                        }}
                      >
                        WRITE A REVIEW →
                      </button>
                      {inlineReviewAlert && (
                        <div
                          id="empty-review-inline-alert"
                          role="alert"
                          style={{ marginTop: '12px', padding: '8px 14px', background: 'var(--ink, #25211f)', color: 'var(--cream, #f6f0e8)', fontSize: '12px', borderRadius: '4px', animation: 'rise 0.2s ease-out' }}
                        >
                          Please log in to add a review.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  (() => {
                    const displayedReviews = appReviews.slice(0, 4);
                    const activeReview = displayedReviews[activeReviewIndex] || displayedReviews[0];
                    return (
                      <div className="premium-carousel-container">
                        <div className="premium-carousel-content" style={{ padding: '1rem 0', width: '100%', maxWidth: '100%', margin: '0', textAlign: 'left' }}>
                          <p className="eyebrow" style={{ marginBottom: '1rem' }}>CUSTOMER EXPERIENCES</p>
                          <h2 className="review-headline" style={{ fontSize: '1.8rem' }}>"{activeReview.comment.substring(0, 50)}{activeReview.comment.length > 50 ? '...' : ''}"</h2>
                          <div className="review-stars-large" style={{ justifyContent: 'center' }}>
                            {[...Array(5)].map((_, i) => {
                              const isFilled = i < activeReview.rating;
                              return (
                                <Star
                                  key={i}
                                  size={24}
                                  fill={isFilled ? "#E7D5AE" : "rgba(231, 213, 174, 0.08)"}
                                  color={isFilled ? "#E7D5AE" : "#C9B68D"}
                                  strokeWidth={1.75}
                                />
                              );
                            })}
                          </div>

                          <div className="review-author-premium" style={{ alignItems: 'center' }}>
                            <p className="author-name">{activeReview.customerId?.name || 'Customer'}</p>
                            <p className="author-verified"><BadgeCheck size={14} /> Verified Customer</p>
                            {activeReview.createdAt && <p className="author-date">{new Date(activeReview.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</p>}
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <button
                              id="carousel-write-review-btn"
                              type="button"
                              className="write-review-btn"
                              onClick={(e) => {
                                e.preventDefault();
                                if (!user) {
                                  showInlineAlert();
                                } else {
                                  setAppReviewSubmitMessage('');
                                  setAppReviewForm({ rating: 5, comment: '' });
                                  setWriteAppReviewOpen(true);
                                }
                              }}
                            >
                              WRITE A REVIEW →
                            </button>
                            {inlineReviewAlert && (
                              <div
                                id="carousel-review-inline-alert"
                                role="alert"
                                style={{ marginTop: '12px', padding: '8px 14px', background: 'var(--ink, #25211f)', color: 'var(--cream, #f6f0e8)', fontSize: '12px', borderRadius: '4px', animation: 'rise 0.2s ease-out' }}
                              >
                                Please log in to add a review.
                              </div>
                            )}
                          </div>

                          {displayedReviews.length > 1 && (
                            <div className="carousel-navigation" style={{ justifyContent: 'center', marginTop: '2rem' }}>
                              <button onClick={() => setActiveReviewIndex(prev => prev === 0 ? displayedReviews.length - 1 : prev - 1)}>←</button>
                              <span>{activeReviewIndex + 1} / {displayedReviews.length}</span>
                              <button onClick={() => setActiveReviewIndex(prev => prev === displayedReviews.length - 1 ? 0 : prev + 1)}>→</button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()
                )}
              </section>
            </div></section>

          </main>
        )}
        <footer>
          <div className="footer-main">
            <div className="footer-brand-column">
              <a className="brand varnika-brand" href="/" onClick={(e) => { e.preventDefault(); handleResetToAllPieces(); window.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label="VARNIKA FINE JEWELLERY home">
                <div className="brand-flower-icon" aria-hidden="true"><img src="/varnika-flower.png" alt="" className="brand-flower-img brand-footer-logo-img" /></div>
                <div className="brand-text"><span className="brand-title">VARNIKA</span><span className="brand-sub">FINE JEWELLERY</span></div>
              </a>
              <p>Timeless luxury. Artisanal brilliance.</p>
            </div>
            <div><h3>Shop Jewellery</h3><nav aria-label="Shop categories" className="footer-link-list">{regularCategories.map(cat => <a key={cat._id} href={`/category/${cat.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`} onClick={e => { e.preventDefault(); handleSelectCategory(cat.name); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>{cat.name}</a>)}</nav></div>
            <div><h3>Discover</h3><nav className="footer-link-list"><a href="#story" onClick={e => { e.preventDefault(); handleNavigateToSection('story') }}>Our Story</a><a href="#shop" onClick={e => { e.preventDefault(); handleResetToAllPieces(); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>All Jewellery</a><a href="#reviews" onClick={e => { e.preventDefault(); handleNavigateToSection('reviews') }}>Customer Experiences</a></nav></div>
            <div><h3>Customer Care</h3><p>For help with your account or orders, sign in and visit your profile.</p><button type="button" className="footer-care-link" onClick={() => setLoginOpen(true)}>{user ? 'My account' : 'Sign in'}</button></div>
          </div>
          <div className="footer-bottom"><span>&copy; {new Date().getFullYear()} Varnika Fine Jewellery</span><a href="#top">Back to top &uarr;</a></div>
        </footer>
      </div>
    </>
  )
}

export default App
