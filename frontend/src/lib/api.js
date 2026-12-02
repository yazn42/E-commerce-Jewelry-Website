const API_BASE_URL = import.meta.env.VITE_API_BASE_URL

const TOKEN_KEY = 'jw_ecom_token'

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // localStorage unavailable (private browsing, etc.) — session just won't persist
  }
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

  let payload = null
  try {
    payload = await response.json()
  } catch {
    // No JSON body — payload stays null
  }

  if (!response.ok) {
    if (response.status === 401 && payload?.message !== "Current password is incorrect") {
      setToken(null)
      localStorage.removeItem('jw_ecom_user')
      // Optionally reload the page or dispatch an event here
      window.dispatchEvent(new Event('auth:unauthorized'))
    }
    const error = new Error(payload?.message || `Request failed (${response.status}).`)
    error.status = response.status
    throw error
  }

  // This API returns the resource directly (no {success, data} envelope).
  return payload
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  delete: (path, opts) => request(path, { ...opts, method: 'DELETE' }),
}

export function errorMessage(err) {
  return err?.message || 'Something went wrong.'
}

// Product/category images are stored as { url, publicId } (Cloudinary).
export function productImageUrl(image) {
  return image?.url || null
}
