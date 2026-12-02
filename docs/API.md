# Jewelry E-Commerce Backend — API Documentation

## Base URL

```
http://localhost:5000/api
```

## Response Format

All endpoints use a consistent JSON response format:

**Success:**
```json
{
  "success": true,
  "message": "Human-readable message",
  "data": { ... }
}
```

**Error:**
```json
{
  "success": false,
  "message": "Human-readable error",
  "errors": { "fieldName": "error message" }
}
```

## Authentication

The API uses **Bearer JWT tokens**. Include the token in the `Authorization` header:

```
Authorization: Bearer <your_jwt_token>
```

Tokens are obtained from `/api/auth/register` or `/api/auth/login`.

---

## Authentication Endpoints

### POST /api/auth/register

Register a new customer account.

| | |
|---|---|
| **Auth** | None |
| **Role** | Public |
| **Rate Limit** | 15 req / 15 min |

**Request Body:**
```json
{
  "name": "Jane Smith",
  "email": "jane@example.com",
  "password": "SecurePass1",
  "phone": "+91-9876543210"  // optional
}
```

**Password Rules:**
- Minimum 8 characters
- At least one uppercase letter
- At least one number

**Success (201):**
```json
{
  "success": true,
  "message": "Account created successfully. Welcome!",
  "data": {
    "user": {
      "_id": "...",
      "name": "Jane Smith",
      "email": "jane@example.com",
      "phone": "+91-9876543210",
      "role": "CUSTOMER",
      "isActive": true,
      "createdAt": "..."
    },
    "token": "eyJhbGciOiJIUzI1NiJ9..."
  }
}
```

**Errors:**
- `400` – Validation failed (invalid email, short password, missing name)
- `409` – Email already exists

---

### POST /api/auth/login

Authenticate and receive a JWT token.

| | |
|---|---|
| **Auth** | None |
| **Role** | Public |
| **Rate Limit** | 15 req / 15 min |

**Request Body:**
```json
{
  "email": "jane@example.com",
  "password": "SecurePass1"
}
```

**Success (200):**
```json
{
  "success": true,
  "message": "Logged in successfully.",
  "data": {
    "user": { ... },
    "token": "eyJhbGciOiJIUzI1NiJ9..."
  }
}
```

**Errors:**
- `400` – Validation failed
- `401` – Invalid email or password (generic message prevents user enumeration)

---

### POST /api/auth/logout

Logout (stateless JWT — advises client to delete token).

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Any |

**Success (200):**
```json
{
  "success": true,
  "message": "Logged out successfully. Please clear your token on the client.",
  "data": { "note": "Delete the token from your client storage to complete logout." }
}
```

---

### GET /api/auth/profile

Get the authenticated user's profile.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Any |

**Success (200):**
```json
{
  "success": true,
  "message": "Profile retrieved successfully.",
  "data": {
    "user": {
      "_id": "...",
      "name": "Jane Smith",
      "email": "jane@example.com",
      "phone": null,
      "role": "CUSTOMER",
      "isActive": true,
      "createdAt": "..."
    }
  }
}
```

---

### PUT /api/auth/profile

Update name, phone, or change password.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Any |

**Request Body (all optional):**
```json
{
  "name": "Jane Updated",
  "phone": "+91-9999999999",
  "currentPassword": "SecurePass1",
  "newPassword": "NewSecurePass2"
}
```

**Notes:**
- To change password, both `currentPassword` and `newPassword` are required
- Name and phone can be updated independently

---

## Category Endpoints

### GET /api/categories

List all categories.

| | |
|---|---|
| **Auth** | Optional |
| **Role** | Public (active only) / Admin (all) |

**Success (200):**
```json
{
  "success": true,
  "message": "Categories retrieved successfully.",
  "data": {
    "count": 5,
    "categories": [
      {
        "_id": "...",
        "name": "Rings",
        "description": "Beautiful rings collection",
        "image": "/uploads/image-xxxx.jpg",
        "status": "ACTIVE",
        "createdAt": "..."
      }
    ]
  }
}
```

---

### GET /api/categories/:id

Get a single category by ID.

| | |
|---|---|
| **Auth** | Optional |
| **Role** | Public (active only) / Admin (all) |

**Errors:**
- `400` – Invalid ObjectId
- `404` – Category not found

---

### POST /api/categories

Create a new category.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |
| **Content-Type** | `multipart/form-data` (for image) or `application/json` |

**Request Body:**
```json
{
  "name": "Bangles",
  "description": "Traditional and modern bangles",
  "status": "ACTIVE"
}
```

Or with image upload: use `multipart/form-data` with an `image` field (JPEG/PNG/WebP, max 5MB).

**Success (201):**
```json
{
  "success": true,
  "message": "Category created successfully.",
  "data": { "category": { ... } }
}
```

**Errors:**
- `400` – Validation failed (name required, invalid status)
- `401` – No token
- `403` – Not an admin
- `409` – Category name already exists

---

### PUT /api/categories/:id

Update a category.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

**Request Body (all optional):**
```json
{
  "name": "Updated Name",
  "description": "Updated description",
  "status": "INACTIVE"
}
```

---

### DELETE /api/categories/:id

Delete a category.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

---

## Product Endpoints

### GET /api/products

List products with search, filter, sort, and pagination.

| | |
|---|---|
| **Auth** | Optional |
| **Role** | Public (active only) / Admin (all) |

**Query Parameters:**

| Parameter | Type | Description | Example |
|---|---|---|---|
| `search` | string | Full-text search in name + description | `?search=gold ring` |
| `category` | ObjectId | Filter by category ID | `?category=64abc...` |
| `material` | string | Filter by material (case-insensitive) | `?material=gold` |
| `minPrice` | number | Minimum price filter | `?minPrice=1000` |
| `maxPrice` | number | Maximum price filter | `?maxPrice=50000` |
| `rentalAvailable` | boolean | Show only rental-eligible items | `?rentalAvailable=true` |
| `purchaseAvailable` | boolean | Show only purchasable items | `?purchaseAvailable=true` |
| `sort` | string | Sort order: `newest`, `price_asc`, `price_desc`, `rating` | `?sort=price_asc` |
| `page` | number | Page number (default: 1) | `?page=2` |
| `limit` | number | Items per page (default: 12, max: 100) | `?limit=24` |

**Success (200):**
```json
{
  "success": true,
  "message": "Products retrieved successfully.",
  "data": {
    "products": [ ... ],
    "pagination": {
      "currentPage": 1,
      "totalPages": 5,
      "totalCount": 60,
      "limit": 12,
      "hasNextPage": true,
      "hasPrevPage": false
    }
  }
}
```

---

### GET /api/products/:id

Get a single product with category details.

| | |
|---|---|
| **Auth** | Optional |
| **Role** | Public (active only) / Admin (all) |

**Success (200):**
```json
{
  "success": true,
  "message": "Product retrieved successfully.",
  "data": {
    "product": {
      "_id": "...",
      "name": "22K Gold Ring",
      "description": "...",
      "category": { "_id": "...", "name": "Rings", "status": "ACTIVE" },
      "price": 25000,
      "material": "Gold 22K",
      "weight": 8.5,
      "size": "Size 7",
      "stock": 15,
      "image": "/uploads/image-xxxx.jpg",
      "status": "ACTIVE",
      "purchaseAvailable": true,
      "rentalAvailable": true,
      "rentalPricePerDay": 200,
      "securityDeposit": 5000,
      "averageRating": 4.5,
      "totalReviews": 12,
      "createdAt": "..."
    }
  }
}
```

---

### POST /api/products

Create a new product.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

**Request Body:**
```json
{
  "name": "22K Gold Ring",
  "description": "Handcrafted 22K gold ring",
  "category": "64abc...",
  "price": 25000,
  "material": "Gold 22K",
  "weight": 8.5,
  "size": "Size 7",
  "stock": 15,
  "status": "ACTIVE",
  "purchaseAvailable": true,
  "rentalAvailable": true,
  "rentalPricePerDay": 200,
  "securityDeposit": 5000
}
```

**Validation Rules:**
- `name` — required, 2–200 chars
- `category` — required, valid ObjectId, must exist in DB
- `price` — required, ≥ 0
- `stock` — required, non-negative integer
- `rentalPricePerDay` — ≥ 0
- `securityDeposit` — ≥ 0

---

### PUT /api/products/:id

Update a product (partial update — only send fields to change).

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

---

### DELETE /api/products/:id

Delete a product.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

---

## Admin Endpoints

### GET /api/admin/inventory

View all products with stock levels.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

**Query Parameters:** `?page=1&limit=20&status=ACTIVE|INACTIVE|OUT_OF_STOCK`

**Success (200):**
```json
{
  "success": true,
  "message": "Inventory retrieved successfully.",
  "data": {
    "products": [
      {
        "name": "Gold Ring",
        "stock": 3,
        "status": "ACTIVE",
        "price": 25000,
        "category": { "name": "Rings" },
        "material": "Gold 22K",
        "rentalAvailable": true,
        "purchaseAvailable": true
      }
    ],
    "pagination": { ... }
  }
}
```

---

### GET /api/admin/inventory/low-stock

View products below the low-stock threshold.

| | |
|---|---|
| **Auth** | Bearer token |
| **Role** | Admin only |

**Configuration:** Set `LOW_STOCK_THRESHOLD` in `.env` (default: `5`)

**Success (200):**
```json
{
  "success": true,
  "message": "Low stock products retrieved successfully.",
  "data": {
    "threshold": 5,
    "count": 3,
    "products": [ ... ]
  }
}
```

---

## Health Check

### GET /api/health

Verify the API is running.

| | |
|---|---|
| **Auth** | None |
| **Role** | Public |

**Success (200):**
```json
{
  "success": true,
  "message": "Jewelry E-Commerce API is running",
  "data": {
    "environment": "development",
    "timestamp": "2026-09-11T00:00:00.000Z",
    "version": "1.0.0"
  }
}
```

---

## Error Reference

| Status | Meaning |
|---|---|
| `400` | Bad Request — validation failed or invalid input |
| `401` | Unauthorized — no token, invalid token, or expired token |
| `403` | Forbidden — valid token but insufficient role (CUSTOMER → admin route) |
| `404` | Not Found — resource doesn't exist or isn't accessible to the requester |
| `409` | Conflict — duplicate (email already registered, category name exists) |
| `429` | Too Many Requests — rate limit exceeded |
| `500` | Internal Server Error — unexpected server error |

---

## MongoDB Transaction Note

Order creation (Phase 10) uses MongoDB transactions to atomically:
1. Create the order
2. Reduce product stock
3. Clear the cart

**⚠️ Important:** Transactions require a MongoDB **replica set** or **sharded cluster**.

- **MongoDB Atlas (M10+):** Works out of the box.
- **Local standalone MongoDB:** Does NOT support transactions.

To enable transactions locally:
```bash
# Start mongod with replica set
mongod --replSet rs0

# In mongo shell:
rs.initiate()
```

The application handles `TransactionError` gracefully and returns a clear error message if transactions are unavailable.

---

## Rental Overlap Logic

Two rental periods **overlap** if:

```
requestedStart < existingEnd AND requestedEnd > existingStart
```

- Existing rental: **Sep 20 → Sep 22**
- Request Sep 21 → Sep 23: **REJECTED** (21 < 22 AND 23 > 20)
- Request Sep 22 → Sep 24: **ALLOWED** (22 = 22, not strictly less than)

Back-to-back rentals (one ends the day the next begins) are allowed.

Rental inventory is tracked **independently from purchase stock** — a product can be rented even when its purchase stock is 0.
