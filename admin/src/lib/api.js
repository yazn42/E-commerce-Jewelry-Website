const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'

const TOKEN_KEY = 'jw_ecom_admin_token'
const USER_KEY = 'jw_ecom_admin_user'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function setSession(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
    else localStorage.removeItem(USER_KEY)
  } catch {
    // localStorage unavailable (private browsing, etc.) — session just won't persist
  }
}

export function clearSession() {
  // Clear sidebar notification "seen" keys for the current user so the
  // next login is treated as a fresh session (badges start at zero).
  try {
    const raw = localStorage.getItem(USER_KEY)
    const user = raw ? JSON.parse(raw) : null
    const userId = user?._id || user?.username
    if (userId) {
      const sections = ['orders', 'reviews', 'inventory', 'rentals', 'referrals']
      sections.forEach((section) => {
        localStorage.removeItem(`jw_ecom_admin_seen_v2_${userId}_${section}`)
      })
    }
  } catch {
    // Best-effort cleanup
  }

  setSession(null, null)
}

async function parseResponse(response) {
  let payload = null
  try {
    payload = await response.json()
  } catch {
    // No JSON body — payload stays null
  }

  if (!response.ok) {
    const error = new Error(payload?.message || `Request failed (${response.status}).`)
    error.status = response.status
    throw error
  }

  // This API returns the resource directly (no {success, data} envelope).
  return payload
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach the server. Please check your connection and try again.')
  }

  return parseResponse(response)
}

// For endpoints that accept an optional image upload (product create &
// update). formData must be a FormData instance — the browser sets the
// multipart Content-Type header (with boundary) automatically.
async function requestForm(path, { method = 'POST', formData } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: formData,
    })
  } catch {
    throw new Error('Could not reach the server. Please check your connection and try again.')
  }

  return parseResponse(response)
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  delete: (path, opts) => request(path, { ...opts, method: 'DELETE' }),
  postForm: (path, formData) => requestForm(path, { method: 'POST', formData }),
  putForm: (path, formData) => requestForm(path, { method: 'PUT', formData }),
}

export function errorMessage(err) {
  return err?.message || 'Something went wrong.'
}

// Product/category images are stored as { url, publicId } (Cloudinary).
export function productImageUrl(image) {
  return typeof image === 'string' ? image : image?.url || null
}
