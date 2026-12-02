const API_BASE_URL = 'http://localhost:5000/api'
let token = ''

async function testAuth() {
  console.log('--- Register ---')
  const email = `testuser_${Date.now()}@example.com`
  let res = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email, password: 'password123' })
  })
  let data = await res.json()
  console.log('Register Response:', data)

  console.log('\n--- Login ---')
  res = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123' })
  })
  data = await res.json()
  console.log('Login Response:', data)
  token = data.token

  console.log('\n--- Authenticated API (GET /customer/profile) ---')
  res = await fetch(`${API_BASE_URL}/customer/profile`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
  })
  data = await res.json()
  console.log('Profile Response:', data)

  console.log('\n--- Logout ---')
  res = await fetch(`${API_BASE_URL}/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
  })
  data = await res.json()
  console.log('Logout Response:', data)
}

testAuth().catch(console.error)
