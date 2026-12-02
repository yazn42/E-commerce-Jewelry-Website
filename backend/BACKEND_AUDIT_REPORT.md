# BACKEND AUDIT REPORT

This audit is based only on the current code in this project folder and the current test execution result. No source files were modified.

---

## 1. PROJECT OVERVIEW

- Backend technology: Node.js + Express.js
- Framework: Express.js
- Database: MongoDB
- ORM/ODM: Mongoose
- Authentication mechanism: JWT (`jsonwebtoken`) with bcrypt password hashing via `bcryptjs`
- Authorization/RBAC: role-based checks implemented by `protect` + `restrictTo` in [middleware/authMiddleware.js](middleware/authMiddleware.js)
- Roles detected in code: `customer`, `staff`, `admin`, `superadmin`
- Main backend modules:
  - Auth: [controllers/authController.js](controllers/authController.js), [routes/authRoutes.js](routes/authRoutes.js)
  - Catalog: [controllers/productController.js](controllers/productController.js), [controllers/categoryController.js](controllers/categoryController.js)
  - Customer/account: [controllers/customerController.js](controllers/customerController.js), [routes/customerRoutes.js](routes/customerRoutes.js)
  - Cart and orders: [controllers/cartController.js](controllers/cartController.js), [controllers/orderController.js](controllers/orderController.js), [routes/cartRoutes.js](routes/cartRoutes.js), [routes/orderRoutes.js](routes/orderRoutes.js)
  - Admin/superadmin: [controllers/adminController.js](controllers/adminController.js), [routes/adminRoutes.js](routes/adminRoutes.js)
  - Staff operations: [controllers/staffController.js](controllers/staffController.js), [routes/staffRoutes.js](routes/staffRoutes.js)
  - Coupons, referrals, reviews, rentals: [controllers/couponController.js](controllers/couponController.js), [controllers/referralController.js](controllers/referralController.js), [controllers/reviewController.js](controllers/reviewController.js), [controllers/rentalController.js](controllers/rentalController.js)
- Local development base URL: default server port is 5000 as configured in [server.js](server.js); the likely local URL is `http://localhost:5000`.
- Test framework: Jest + Supertest, with `mongodb-memory-server` in the test setup.

Evidence:
- [package.json](package.json)
- [server.js](server.js)
- [middleware/authMiddleware.js](middleware/authMiddleware.js)
- [models/User.js](models/User.js)

---

## 2. PROJECT REQUIREMENT COMPLIANCE

### Authentication

- Customer registration: IMPLEMENTED. Evidence: [controllers/authController.js](controllers/authController.js), [routes/authRoutes.js](routes/authRoutes.js)
- Customer login/logout: IMPLEMENTED. Evidence: [controllers/authController.js](controllers/authController.js), [routes/authRoutes.js](routes/authRoutes.js)
- Admin authentication: IMPLEMENTED. The same JWT flow works for admin/staff/superadmin login via username and password. Evidence: [controllers/authController.js](controllers/authController.js)
- JWT/auth protection: IMPLEMENTED for most protected routes via [middleware/authMiddleware.js](middleware/authMiddleware.js)
- Password hashing: IMPLEMENTED in [models/User.js](models/User.js)
- Backend authorization: PARTIALLY IMPLEMENTED. Core RBAC exists, but some staff/admin endpoints allow broader access than intended and some business logic is not fully protected.

### Customer

- Profile: IMPLEMENTED
- Products: IMPLEMENTED
- Categories: IMPLEMENTED
- Cart: IMPLEMENTED
- Checkout: IMPLEMENTED
- Orders: IMPLEMENTED
- Order details: IMPLEMENTED

### Admin

- Dashboard: IMPLEMENTED
- Products: IMPLEMENTED
- Categories: IMPLEMENTED
- Inventory: IMPLEMENTED
- Customers: IMPLEMENTED
- Orders: IMPLEMENTED
- Reviews: IMPLEMENTED
- Coupons: IMPLEMENTED
- Referrals: PARTIALLY IMPLEMENTED

### Staff

- Operational order workflow: IMPLEMENTED
- Dispatch/delivery operations: IMPLEMENTED
- Rental operations: IMPLEMENTED

### Superadmin

- Admin/staff management: IMPLEMENTED
- User management: IMPLEMENTED
- Role management: IMPLEMENTED
- Status management: IMPLEMENTED
- Password reset: IMPLEMENTED

### FeatureStatusEvidenceProblems / Gaps

| Feature | Status | Evidence | Gap |
|---|---|---|---|
| Registration | IMPLEMENTED | [controllers/authController.js](controllers/authController.js) | Registration accepts referral code and can trigger referral logic even for duplicate email attempts; not a core failure but inconsistent handling. |
| Login | IMPLEMENTED | [controllers/authController.js](controllers/authController.js) | `User.findOne(query)` uses email or username and does not check for duplicate email/username conflicts; schema allows unique constraints, but no explicit dedup checks beyond database-level errors. |
| JWT auth | IMPLEMENTED | [middleware/authMiddleware.js](middleware/authMiddleware.js) | Token invalidation checks exist; good. |
| RBAC | PARTIALLY IMPLEMENTED | [middleware/authMiddleware.js](middleware/authMiddleware.js), [routes/staffRoutes.js](routes/staffRoutes.js) | Admin and superadmin are allowed into staff routes; not necessarily a direct exploit, but it broadens access beyond a strict staff-only model. |
| Product management | IMPLEMENTED | [controllers/productController.js](controllers/productController.js) | Client-controlled `available` and status fields are accepted; product validation is not complete. |
| Category management | IMPLEMENTED | [controllers/categoryController.js](controllers/categoryController.js) | Inactive categories can still be fetched by ID publicly; not fully blocked. |
| Cart workflow | IMPLEMENTED | [controllers/cartController.js](controllers/cartController.js) | Price and quantity validation mostly good; still relies on current product state and not atomic checkout across concurrent requests. |
| Checkout/order creation | PARTIALLY IMPLEMENTED | [controllers/orderController.js](controllers/orderController.js) | Uses per-item product revalidation and stock recovery logic, but fallback path is not fully atomic and can be race-prone under load. |
| Coupon logic | PARTIALLY IMPLEMENTED | [controllers/couponController.js](controllers/couponController.js) | Discount and validation exist, but there is no strong atomic coupon-use protection across concurrent checkouts. |
| Referral lifecycle | PARTIALLY IMPLEMENTED | [controllers/referralController.js](controllers/referralController.js) | Reward issuance is tied to order confirmation and may be granted before final delivery; same-customer protections exist but not full lifecycle enforcement. |
| Order status transitions | PARTIALLY IMPLEMENTED | [controllers/adminController.js](controllers/adminController.js), [controllers/staffController.js](controllers/staffController.js) | Admin state machine is stricter, but staff can directly bypass this with order dispatch/delivery endpoints. |
| Staff operations | IMPLEMENTED | [controllers/staffController.js](controllers/staffController.js) | Allowed roles are broader than expected (`staff`, `admin`, `superadmin`), making staff operations accessible to admins and superadmins. |
| User management | IMPLEMENTED | [controllers/adminController.js](controllers/adminController.js) | Protection is mostly present, but self-protection and privilege boundaries must be audited carefully. |

---

## 3. COMPLETE API AUDIT

### Route inventory

| Method | Endpoint | Auth | Allowed roles | Controller | Status | Notes |
|---|---|---|---|---|---|---|
| GET | `/` | None | Public | app root | IMPLEMENTED | Health check |
| POST | `/api/auth/register` | None | Public | registerUser | IMPLEMENTED | Customer-only registration |
| POST | `/api/auth/login` | None | Public | loginUser | IMPLEMENTED | Email or username login |
| GET | `/api/auth/me` | Yes | Any valid user | getMe | IMPLEMENTED | Returns req.user |
| POST | `/api/auth/logout` | Yes | Any valid user | logoutUser | IMPLEMENTED | Increments tokenVersion |
| GET | `/api/products` | None | Public | getProducts | IMPLEMENTED | Search, filter, sort |
| GET | `/api/products/:id` | None | Public | getProductById | IMPLEMENTED | Related products included |
| POST | `/api/products` | Yes | `admin`, `superadmin` | createProduct | IMPLEMENTED | Upload support |
| PUT | `/api/products/:id` | Yes | `admin`, `superadmin` | updateProduct | IMPLEMENTED | Upload support |
| DELETE | `/api/products/:id` | Yes | `admin`, `superadmin` | deleteProduct | IMPLEMENTED | Deletes product and cloudinary image(s) |
| GET | `/api/categories` | None | Public | getCategories | IMPLEMENTED | Optional status filter |
| GET | `/api/categories/:id` | None | Public | getCategoryById | IMPLEMENTED | No status gating |
| POST | `/api/categories` | Yes | `admin`, `superadmin` | createCategory | IMPLEMENTED | Name uniqueness enforced |
| PUT | `/api/categories/:id` | Yes | `admin`, `superadmin` | updateCategory | IMPLEMENTED | Direct update happens without status gating |
| PATCH | `/api/categories/:id/status` | Yes | `admin`, `superadmin` | updateCategoryStatus | IMPLEMENTED | Status toggling |
| DELETE | `/api/categories/:id` | Yes | `admin`, `superadmin` | deleteCategory | IMPLEMENTED | Prevents deletion if products reference category |
| GET | `/api/cart` | Yes | `customer` | getCart | IMPLEMENTED | Returns customer cart |
| POST | `/api/cart/items` | Yes | `customer` | addCartItem | IMPLEMENTED | Adds or increments item |
| PUT | `/api/cart/items/:id` | Yes | `customer` | updateCartItem | IMPLEMENTED | Ownership check present |
| DELETE | `/api/cart/items/:id` | Yes | `customer` | removeCartItem | IMPLEMENTED | Ownership check present |
| POST | `/api/orders` | Yes | `customer` | createOrder | IMPLEMENTED | Checkout and stock deduction |
| GET | `/api/orders` | Yes | `customer` | getMyOrders | IMPLEMENTED | Customer order history |
| GET | `/api/orders/:id` | Yes | `customer` | getOrderById | IMPLEMENTED | Ownership enforced by userId |
| GET | `/api/admin/dashboard` | Yes | `admin`, `superadmin` | getAdminDashboard | IMPLEMENTED | Dashboard analytics |
| POST | `/api/admin/create` | Yes | `admin`, `superadmin` | createAdminUser | IMPLEMENTED | Admin calls create staff; superadmin may create admin/staff |
| GET | `/api/admin/customers` | Yes | `admin`, `superadmin` | getAllCustomers | IMPLEMENTED | Lists customers |
| GET | `/api/admin/customers/:id` | Yes | `admin`, `superadmin` | getCustomerById | IMPLEMENTED | Stats and recent orders |
| PATCH | `/api/admin/customers/:id/status` | Yes | `admin`, `superadmin` | updateCustomerStatus | IMPLEMENTED | Customer activation toggle |
| GET | `/api/admin/orders` | Yes | `admin`, `superadmin` | getAdminOrders | IMPLEMENTED | All orders |
| GET | `/api/admin/orders/:id` | Yes | `admin`, `superadmin` | getAdminOrderById | IMPLEMENTED | Single order details |
| PUT | `/api/admin/orders/:id/status` | Yes | `admin`, `superadmin` | updateOrderStatus | IMPLEMENTED | Strict transition guard |
| GET | `/api/admin/inventory` | Yes | `admin`, `superadmin` | getInventory | IMPLEMENTED | Inventory and stock summary |
| PATCH | `/api/admin/inventory/:id` | Yes | `admin`, `superadmin` | updateInventoryStock | IMPLEMENTED | Stock adjustments |
| GET | `/api/admin/rentals` | Yes | `admin`, `superadmin` | getRentals | IMPLEMENTED | Rental listing |
| GET | `/api/admin/rentals/:id` | Yes | `admin`, `superadmin` | getRentalById | IMPLEMENTED | Single rental |
| POST | `/api/admin/rentals` | Yes | `admin`, `superadmin` | createRental | IMPLEMENTED | Direct rental creation |
| PATCH | `/api/admin/rentals/:id/status` | Yes | `admin`, `superadmin` | updateRentalStatus | IMPLEMENTED | Rental state changes |
| GET | `/api/admin/reviews` | Yes | `admin`, `superadmin` | getAllReviews | IMPLEMENTED | Moderation queue |
| PATCH | `/api/admin/reviews/:id/status` | Yes | `admin`, `superadmin` | updateReviewStatus | IMPLEMENTED | Review moderation |
| DELETE | `/api/admin/reviews/:id` | Yes | `admin`, `superadmin` | deleteReview | IMPLEMENTED | Review deletion |
| GET | `/api/admin/app-reviews` | Yes | `admin`, `superadmin` | listAppReviews | IMPLEMENTED | App review listing |
| DELETE | `/api/admin/app-reviews/:id` | Yes | `admin`, `superadmin` | deleteAppReview | IMPLEMENTED | App review deletion |
| GET | `/api/admin/coupons` | Yes | `admin`, `superadmin` | getCoupons | IMPLEMENTED | Coupon listing |
| GET | `/api/admin/coupons/:id` | Yes | `admin`, `superadmin` | getCouponById | IMPLEMENTED | Single coupon |
| POST | `/api/admin/coupons` | Yes | `admin`, `superadmin` | createCoupon | IMPLEMENTED | Coupon creation |
| PUT | `/api/admin/coupons/:id` | Yes | `admin`, `superadmin` | updateCoupon | IMPLEMENTED | Coupon update |
| DELETE | `/api/admin/coupons/:id` | Yes | `admin`, `superadmin` | deleteCoupon | IMPLEMENTED | Coupon deletion |
| PATCH | `/api/admin/coupons/:id/status` | Yes | `admin`, `superadmin` | toggleCouponStatus | IMPLEMENTED | Coupon activation |
| GET | `/api/admin/referrals` | Yes | `admin`, `superadmin` | getAdminReferrals | IMPLEMENTED | Referral reporting |
| GET | `/api/admin/referrals/settings` | Yes | `admin`, `superadmin` | getReferralSettings | IMPLEMENTED | Referral config |
| PUT | `/api/admin/referrals/settings` | Yes | `admin`, `superadmin` | updateReferralSettings | IMPLEMENTED | Referral config update |
| GET | `/api/admin/referrals/:id` | Yes | `admin`, `superadmin` | getAdminReferralById | IMPLEMENTED | Referral detail |
| GET | `/api/admin/admins` | Yes | `superadmin` | getAdmins | IMPLEMENTED | List admins |
| GET | `/api/admin/staff` | Yes | `superadmin` | getAllStaff | IMPLEMENTED | List staff |
| GET | `/api/admin/users/:id` | Yes | `superadmin` | getUserById | IMPLEMENTED | Admin/staff profile |
| PUT | `/api/admin/users/:id` | Yes | `superadmin` | updateUser | IMPLEMENTED | Whitelisted profile update |
| PATCH | `/api/admin/users/:id/status` | Yes | `superadmin` | updateUserStatus | IMPLEMENTED | Admin/staff status toggle |
| DELETE | `/api/admin/users/:id` | Yes | `superadmin` | deleteUser | IMPLEMENTED | Protects self and superadmin |
| PATCH | `/api/admin/users/:id/role` | Yes | `superadmin` | changeUserRole | IMPLEMENTED | Only `admin` and `staff` transitions |
| PATCH | `/api/admin/users/:id/password` | Yes | `superadmin` | resetUserPassword | IMPLEMENTED | Resets non-superadmin passwords |
| GET | `/api/staff/dashboard` | Yes | `staff`, `admin`, `superadmin` | getStaffDashboard | IMPLEMENTED | Staff task metrics |
| GET | `/api/staff/orders/queue` | Yes | `staff`, `admin`, `superadmin` | getOrderFulfillmentQueue | IMPLEMENTED | Order queue |
| GET | `/api/staff/orders/:id/packing-slip` | Yes | `staff`, `admin`, `superadmin` | getOrderPackingSlip | IMPLEMENTED | Packing details |
| PATCH | `/api/staff/orders/:id/dispatch` | Yes | `staff`, `admin`, `superadmin` | dispatchOrder | IMPLEMENTED | Sets order status to `Shipped` |
| PATCH | `/api/staff/orders/:id/deliver` | Yes | `staff`, `admin`, `superadmin` | deliverOrder | IMPLEMENTED | Sets order status to `Delivered` |
| GET | `/api/staff/rentals/queue` | Yes | `staff`, `admin`, `superadmin` | getRentalQueue | IMPLEMENTED | Rental queue |
| PATCH | `/api/staff/rentals/:id/handover` | Yes | `staff`, `admin`, `superadmin` | handoverRental | IMPLEMENTED | Set rental to `Active` |
| PATCH | `/api/staff/rentals/:id/return` | Yes | `staff`, `admin`, `superadmin` | returnRental | IMPLEMENTED | Set rental to `Returned` |
| GET | `/api/staff/inventory` | Yes | `staff`, `admin`, `superadmin` | getStaffInventory | IMPLEMENTED | Read-only inventory |
| GET | `/api/staff/customers/lookup` | Yes | `staff`, `admin`, `superadmin` | lookupCustomer | IMPLEMENTED | Search customer records |
| GET | `/api/customer/profile` | Yes | `customer` | getProfile | IMPLEMENTED | Own profile |
| PUT | `/api/customer/profile` | Yes | `customer` | updateProfile | IMPLEMENTED | Own profile update |
| POST | `/api/customer/logout` | Yes | `customer` | logout | IMPLEMENTED | Logout invalidates JWT |
| POST | `/api/app-reviews` | Yes | `customer` | createAppReview | IMPLEMENTED | App review create |
| POST | `/api/coupons/validate` | None | Public | validateCoupon | IMPLEMENTED | Coupon validation helper |
| GET | `/api/referrals/me` | Yes | `customer` | getMyReferral | IMPLEMENTED | Customer referral summary |
| GET | `/api/reviews/product/:productId` | None | Public | getProductReviews | IMPLEMENTED | Approved product reviews |
| POST | `/api/reviews/product/:productId` | Yes | `customer` | createProductReview | IMPLEMENTED | Product review |

### Endpoint validation notes

- Route existence is present for the listed routes and controllers.
- Middleware is in place for protected APIs in [middleware/authMiddleware.js](middleware/authMiddleware.js).
- Role enforcement is implemented using `restrictTo(...roles)`, but some routes intentionally authorize more than strictly necessary.
- Request validation is present for many fields, but not consistently uniform across all creation/update endpoints.
- Security and business-logic issues are discussed in sections 4, 5, 6, 8, 9, 10, 11, 12, 13, 16, and 17.

---

## 4. AUTHENTICATION & SECURITY AUDIT

### Verified implementation

- Hashing: implemented in [models/User.js](models/User.js) using `bcryptjs` pre-save hook.
- JWT creation: implemented in [controllers/authController.js](controllers/authController.js)
- JWT verification: implemented in [middleware/authMiddleware.js](middleware/authMiddleware.js)
- Token invalidation: implemented by `tokenVersion` in [models/User.js](models/User.js) and checked in [middleware/authMiddleware.js](middleware/authMiddleware.js)
- Login deactivation block: implemented in [controllers/authController.js](controllers/authController.js)
- Protected route gating: implemented in [middleware/authMiddleware.js](middleware/authMiddleware.js)

### Findings

Severity: CRITICAL
Issue: JWT protection and user deactivation checks are present, but there are still high-risk business flows enabled by other layers.
File/Location: [controllers/orderController.js](controllers/orderController.js), [controllers/staffController.js](controllers/staffController.js), [controllers/adminController.js](controllers/adminController.js)
Why It Matters: Staff can directly dispatch and deliver orders, bypassing the stricter admin transition rules and allowing improper state transitions.
Recommended Fix: Enforce a single authoritative order-state state machine at the backend and restrict staff transitions by a dedicated allowed list.

Severity: HIGH
Issue: Product `available` and status are client-influenced in create and update operations.
File/Location: [controllers/productController.js](controllers/productController.js)
Why It Matters: Clients can pass `available` and `status` to influence product availability and catalog visibility, which weakens business rules if downstream code trusts those values.
Recommended Fix: Server-side lock those fields to derived values based on stock and product lifecycle; do not accept them directly from the request body.

Severity: HIGH
Issue: Inactive categories remain publicly fetchable by ID.
File/Location: [controllers/categoryController.js](controllers/categoryController.js)
Why It Matters: `getCategoryById` returns any category without checking status, enabling inactive categories to still be displayed or used indirectly.
Recommended Fix: Enforce status gating on public fetch-by-ID endpoints and any public catalog listing rules.

Severity: MEDIUM
Issue: Confidence in atomic stock and coupon updates is only partial.
File/Location: [controllers/orderController.js](controllers/orderController.js)
Why It Matters: Checkout uses MongoDB transaction logic only when the topology type indicates a replica set/sharded deployment; another environment falls back to a compensating non-transaction path and can still be race-prone under concurrency.
Recommended Fix: Use a consistent transactional checkout flow with lock/atomic update safeguards or a durable reservation model.

Severity: MEDIUM
Issue: Role escalation is blocked in the obvious admin/user-management endpoints, but route access is broader than a strict staff model.
File/Location: [routes/staffRoutes.js](routes/staffRoutes.js)
Why It Matters: Admin and superadmin can use staff routes, which is intentional in this code but broad and inconsistent with a classic least-privilege separation.
Recommended Fix: Re-evaluate role separation and keep staff-only endpoints strictly to staff.

Severity: LOW
Issue: Referral attempts can be logged for existing customer emails before the duplicate-user rejection.
File/Location: [controllers/authController.js](controllers/authController.js), [controllers/referralController.js](controllers/referralController.js)
Why It Matters: This can create noise and confusion in referral attempts for already-registered emails; not a direct security bypass but it can distort tracking.
Recommended Fix: Return early before calling referral registration logic for duplicate users and keep the audit trail consistent.

---

## 5. RBAC AUDIT

Roles actually present:
- `customer`
- `staff`
- `admin`
- `superadmin`

### Verified enforcement checks

- `customer` restricted to customer routes: [routes/customerRoutes.js](routes/customerRoutes.js), [middleware/authMiddleware.js](middleware/authMiddleware.js)
- `admin` and `superadmin` restricted to admin routes: [routes/adminRoutes.js](routes/adminRoutes.js)
- `superadmin` only for the highest-risk user-management endpoints: [routes/adminRoutes.js](routes/adminRoutes.js)
- `staff` is permitted on staff routes by [routes/staffRoutes.js](routes/staffRoutes.js)

### Privilege escalation checks

- Customers can access admin APIs: NOT VERIFIED as a functional route attack; from route config they are denied by `restrictTo` in the relevant routes. Evidence: [middleware/authMiddleware.js](middleware/authMiddleware.js), [routes/adminRoutes.js](routes/adminRoutes.js)
- Staff can access admin-only operations: BLOCKED in admin routes; the admin routes restrict to `admin` or `superadmin` only. Evidence: [routes/adminRoutes.js](routes/adminRoutes.js)
- Admin can access superadmin operations: BLOCKED; the superadmin-only endpoints require `restrictTo("superadmin")`. Evidence: [routes/adminRoutes.js](routes/adminRoutes.js)
- Superadmin can perform admin operations: YES, by design. Admin routes allow both `admin` and `superadmin` roles. Evidence: [routes/adminRoutes.js](routes/adminRoutes.js)
- Roles can be changed without authorization: NOT PRESENT in the code path that changes roles; it is gated to `superadmin` only. Evidence: [routes/adminRoutes.js](routes/adminRoutes.js), [controllers/adminController.js](controllers/adminController.js)
- Users can modify their own role: REJECTED in `changeUserRole` if `user._id.equals(req.user._id)`. Evidence: [controllers/adminController.js](controllers/adminController.js)
- Users can escalate themselves to superadmin: BLOCKED by the role change restrictions and by the fact that public registration always creates a customer. Evidence: [controllers/authController.js](controllers/authController.js), [controllers/adminController.js](controllers/adminController.js)
- One superadmin can improperly modify another superadmin: REJECTED by checks in `getUserById`, `updateUser`, `updateUserStatus`, `deleteUser`, `changeUserRole`, `resetUserPassword`, and `createAdminUser` for superadmin blocking. Evidence: [controllers/adminController.js](controllers/adminController.js)
- Admin creation restrictions: IMPLEMENTED. `createAdminUser` blocks superadmin creation and forces admin to create staff only. Evidence: [controllers/adminController.js](controllers/adminController.js)
- Staff creation restrictions: IMPLEMENTED. Admins cannot create admin; they are forced to staff. Evidence: [controllers/adminController.js](controllers/adminController.js)

Conclusion: The code does contain explicit privilege-protection checks for the high-risk user-management area. The main remaining RBAC concern is the broader role allowance on staff operations, not direct self-escalation into superadmin.

---

## 6. PRODUCT AUDIT

### Model fields (actual schema)

From [models/Product.js](models/Product.js):
- `name`
- `description`
- `price`
- `stock`
- `category`
- `material`
- `weight`
- `size`
- `status`
- `createdBy`
- `image` (object with `url` and `publicId`)
- `images` (array of objects)
- `averageRating`
- `reviewCount`
- `available`
- `createdAt`, `updatedAt`

### Validation / checks present

- Name required: yes
- Description optional: yes
- Category required + ObjectId validation: yes
- Price validated non-negative: yes
- Material/weight/size optional strings: yes
- Stock validated non-negative: yes
- Image upload support: yes via [middleware/uploadMiddleware.js](middleware/uploadMiddleware.js)
- Status enum restrictions: yes
- Unauthorized CRUD: blocked by `protect + restrictTo(...)` in [routes/productRoutes.js](routes/productRoutes.js)

### Actual loopholes / issues

- Negative price: blocked in controller validation; handled in [controllers/productController.js](controllers/productController.js)
- Negative stock: blocked in controller validation; handled in [controllers/productController.js](controllers/productController.js)
- Invalid category: blocked; handled in [controllers/productController.js](controllers/productController.js)
- Invalid ObjectId: blocked; handled in [controllers/productController.js](controllers/productController.js)
- Invalid status: blocked; handled in [controllers/productController.js](controllers/productController.js)
- Empty/invalid names: blocked by required name check; handled in [controllers/productController.js](controllers/productController.js)
- Unauthorized CRUD: blocked by `restrictTo("admin", "superadmin")` in [routes/productRoutes.js](routes/productRoutes.js)
- Product deletion while referenced by orders/cart: there is no explicit deletion block for historical order items; product records can be deleted, leaving historical references in order snapshots. This is not a true DB cascade; it is a data-integrity risk in the business model.
- Stock consistency: mostly enforced during checkout but not fully atomic under all deployments; see [controllers/orderController.js](controllers/orderController.js)
- Price manipulation: product price is recalculated from the database during checkout, which is a good control. However, create/update accept client-provided `available` and `status`, weakening the trust boundary.
- Search/filter/sort/availability: implemented in [controllers/productController.js](controllers/productController.js)
- Related products: implemented by matching same category in [controllers/productController.js](controllers/productController.js)

### Conclusion

The product model and endpoints are substantially implemented, but the acceptance of client-controlled `available` and some historical data deletion behavior create meaningful integrity issues.

---

## 7. CATEGORY AUDIT

### Actual category behavior

- CRUD routes exist: [routes/categoryRoutes.js](routes/categoryRoutes.js)
- Category schema: [models/Category.js](models/Category.js)
- Public `GET /api/categories`: [controllers/categoryController.js](controllers/categoryController.js)
- Public `GET /api/categories/:id`: [controllers/categoryController.js](controllers/categoryController.js)
- Admin-protected create/update/delete/status toggles: [routes/categoryRoutes.js](routes/categoryRoutes.js)

### Verified checks

- Category image: supported in schema and create/update handlers
- Category status: enum `Active` / `Inactive`
- Product-category relationship: enforced by `Product.category` ObjectId reference and deletion check in `deleteCategory`
- Authorization: admin/superadmin only for create/update/delete/status
- Validation: name required; duplicate name prevented; invalid ObjectId blocked

### Actual possible misuse

- Inactive categories can still be displayed publicly via `GET /api/categories/:id` because there is no status guard in `getCategoryById`.
- Inactive categories can still receive new products if an admin or superadmin manually assigns them to a product; there is no status-based rejection in create/update product validation.
- Inactive categories can be used during checkout if the product itself is active and available; category status is not used as a blocker in order processing.
- Customers can still query an inactive category by ID directly if they know the ID, because the route does not filter status.

Conclusion: category status is partly enforced but not consistently on public fetches or product creation rules.

---

## 8. CART AUDIT

### Verified workflow

- `GET /api/cart` returns a user-owned cart and item list: [controllers/cartController.js](controllers/cartController.js)
- `POST /api/cart/items` adds item or increments quantity: [controllers/cartController.js](controllers/cartController.js)
- `PUT /api/cart/items/:id` updates cart item quantity: [controllers/cartController.js](controllers/cartController.js)
- `DELETE /api/cart/items/:id` removes item: [controllers/cartController.js](controllers/cartController.js)

### Validation and ownership checks

- Ownership check present before item modification or delete: yes
- `productId` validation: yes
- Quantity validation: positive integer only
- Stock validation: yes, product stock checked against requested quantity when adding/updating
- Product availability: yes, checks `product.available === false`
- Price synchronization: yes, cart item price set to current `Product.price` at add/update and cart summary recalculates from current product price.
- Duplicate product handling: yes, it merges by `cartId + productId`
- User isolation: ensured by cart ownership checks

### Actual issues / loopholes

- Negative quantity: blocked by integer > 0 validation.
- Zero quantity: blocked by integer > 0 validation.
- Decimal quantity: blocked by `Number.isInteger(quantity)`.
- Quantity greater than stock: blocked during add/update.
- Deleted product remaining in cart: possible if the product is later removed from the catalog without cart-item cleanup; `addCartItem` and `updateCartItem` only check existence at time of modification.
- Inactive/out-of-stock product being added: blocked by `available === false` check and stock check, but `available` is client-controlled in product creation/update and may be manipulated.
- Client-controlled price: blocked because item price is synced from the database, not from the request body.
- Client-controlled userId: blocked because cart is always looked up by `req.user._id`.
- Race conditions around stock: only partially addressed; no full reservation system exists, and fallback checkout path is not fully atomic under all topologies.

Conclusion: cart protection is mostly solid, but the overall system still depends on the product availability and stock model being trustworthy.

---

## 9. CHECKOUT / ORDER AUDIT

### Actual flow in [controllers/orderController.js](controllers/orderController.js)

1. Authenticated customer fetched from `req.user._id`
2. Cart lookup by user
3. Cart-item read and validation
4. Shipping address + phone validation
5. Re-fetch each product and validate availability and stock
6. Compute current product price, subtotal, and original total
7. Apply coupon logic if couponCode provided
8. Apply referral discount if eligible
9. Determine whether MongoDB supports transactions
10. Create `Order` record
11. Create `OrderItem` snapshot rows
12. Deduct stock using atomic update where possible, or compensating logic otherwise
13. Clear cart items
14. Return order summary

### Verified protections

- Authentication: yes
- Ownership enforced: yes (`req.user._id` only for customer orders)
- Product validation: yes, by re-reading each `Product`
- Stock validation: yes
- Current price retrieval: yes
- Discount application: yes
- Total calculation: yes
- Historical item snapshots: yes by `OrderItem` records
- Stock deduction: yes
- Cart clearing: yes
- Compensation on failure: partial fallback exists

### Actual concerns and loopholes

- Client-controlled totalAmount: blocked because total is recalculated server-side.
- Client-controlled product price: blocked because checkout uses DB `product.price`.
- Client-controlled discount: partially blocked by server-side coupon/referral validation; still reliant on business rules and fallback logic.
- Client-controlled userId: blocked because `userId` is assigned from `req.user._id`.
- Ordering unavailable products: blocked by `product.available === false` check.
- Ordering inactive products: `available` check is not enough; inactive products are not explicitly filtered out if `available` is still set to true.
- Insufficient stock: blocked with checks and stock decrement logic.
- Negative/zero quantity: blocked by cart item validation and order input restrictions.
- Duplicate requests: not fully protected against repeated clicks; no idempotency token or order dedupe key is implemented.
- Double checkout: possible if the same cart is submitted twice concurrently before cart clearing completes; the system attempts to compensate but has race conditions.
- Stock race conditions: present in environments without proper transactions; fallback logic is compensatory rather than atomic.
- Partial database updates: partially managed, but not fully guaranteed under every topology.
- Failed rollback: there is a compensating logic path, but no full transactional guarantee in the non-transactional fallback.
- Incorrect totals: likely correct for ordinary cases, but referral/coupon discount logic is still sensitive to order validation timing and concurrency.
- Incorrect historical prices: `OrderItem` snapshots preserve price, which is good.
- Incorrect order ownership: blocked by userId filter.

Conclusion: the core checkout flow is implemented, but the system is not fully robust under concurrency, and there is no idempotency or complete two-phase stock reservation mechanism.

---

## 10. COUPON AUDIT

### Actual code

- Model: [models/Coupon.js](models/Coupon.js)
- Admin routes: [routes/adminRoutes.js](routes/adminRoutes.js)
- Customer validation route: [routes/couponRoutes.js](routes/couponRoutes.js)
- Controller: [controllers/couponController.js](controllers/couponController.js)

### Verified behavior

- Who can create/update/delete coupons: admin + superadmin only.
- Coupon validation: implemented with `validateCoupon` route.
- Expiry: checked via `validFrom` and `validUntil`.
- Usage limits: implemented with `usageLimit` and `usedCount`.
- Minimum order value: implemented with `minOrderAmount`.
- Discount calculation: implemented for percentage and fixed discounts.
- Duplicate coupon usage: checked at validation and reservation time; `usedCount` increments on reservation during order creation.
- Cancellation/failure restoration: the order creation flow decrements the coupon count again if a non-transaction checkout fails, via `Coupon.findOneAndUpdate({ code: couponCode, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } })` in [controllers/orderController.js](controllers/orderController.js)

### Actual issues / attack paths

- Negative discounts: percentage discounts are restricted to 1..100; fixed discount no explicit lower-bound check in `createCoupon` and `updateCoupon`, but the schema requires `min: 0`. The code uses number conversion and validation at route level for percentage only.
- Discount greater than order amount: the order controller clamps `couponDiscount` to the total amount.
- Expired coupon acceptance: blocked.
- Disabled coupon acceptance: blocked by `isActive: true` filter.
- Usage-limit bypass: partially attempted through `findOneAndUpdate` and use count reservation, but not full atomic reservation across truly concurrent requests.
- Race condition in coupon usage: present if many simultaneous checkouts happen on the same code because this is not a formal reservation system.
- Coupon reuse: blocked by `usedCount` check, but not guaranteed under concurrent conditions.
- Client-controlled discount: not accepted directly; discount is server-side loaded from DB.
- Incorrect restoration after cancellation: fallback path exists, but it is not a full transaction rollback guarantee.
- Coupon stacking loopholes: no visible stacking logic appears in the current code, which is good; only one coupon is applied per checkout.

Conclusion: the coupon feature is mostly implemented, but it is not fully concurrency-safe and is only partially transactional.

---

## 11. REFERRAL AUDIT

### Actual lifecycle

- Referral code generation: `User.referralCode` generated by default in [models/User.js](models/User.js)
- Registration with referral code: processed in [controllers/authController.js](controllers/authController.js) and [controllers/referralController.js](controllers/referralController.js)
- Referral record creation: implemented in [controllers/referralController.js](controllers/referralController.js)
- Duplicate referral prevention: `referredId` unique and `Referral.exists({ referredId })` check exists
- Same-email prevention: yes
- Same-phone prevention: yes
- Same-address prevention: yes
- Qualifying order detection: implemented by `referral` + `firstOrderId` logic in checkout and `Order.exists` check in [controllers/orderController.js](controllers/orderController.js)
- Referral discount: implemented in [controllers/orderController.js](controllers/orderController.js)
- Reward points: implemented in [models/User.js](models/User.js) and in the admin side of referral reward assignment in [controllers/adminController.js](controllers/adminController.js)
- Confirmation requirement: status transitions change from `Pending` to `Completed` when order is confirmed and referral settings permit it.
- Cancellation behavior: referral is set to `Cancelled` when an order is cancelled in [controllers/adminController.js](controllers/adminController.js)
- Admin referral APIs: implemented in [controllers/referralController.js](controllers/referralController.js)
- Referral settings: implemented in [models/ReferralSettings.js](models/ReferralSettings.js)

### Actual concerns / risks

- Self-referral: blocked via email/phone/address matching.
- Multiple referral rewards: reduced by `referredId` uniqueness and `Referral.exists({ referredId })`, but not impossible under concurrency race conditions.
- Reward issued before order confirmation: reward can be issued when an order is set to `Confirmed`; the code does not wait for final delivery before awarding the referral reward.
- Reward issued multiple times: partly prevented by `Referral` status and `firstOrderId` checks, but not perfect under race conditions.
- Referral status manipulated by client: status is server-controlled, not client-controlled.
- Referral discount manipulation: checkout uses server-side settings and recalculates discount, which is good.
- Referral ownership bypass: only server-side `req.user` is used when reading customer data and referral settings, okay.
- Reward abuse: possible only if a user exploits repeated order confirm loops or concurrent race conditions; the code does not include idempotent or reservation patterns.

Conclusion: the referral flow is implemented but should be treated as a partially robust business workflow rather than fully hardened.

---

## 12. ORDER STATUS / STATE MACHINE AUDIT

### Actual status values

From [models/Order.js](models/Order.js):
- `Order Placed`
- `Confirmed`
- `Processing`
- `Shipped`
- `Delivered`
- `Cancelled`

Admin transition rules are enforced in [controllers/adminController.js](controllers/adminController.js):
- `Order Placed` -> `Confirmed`, `Cancelled`
- `Confirmed` -> `Processing`, `Cancelled`
- `Processing` -> `Shipped`, `Cancelled`
- `Shipped` -> `Delivered`
- `Delivered` -> no further transitions
- `Cancelled` -> no further transitions

### Staff transition loophole

Staff routes in [controllers/staffController.js](controllers/staffController.js):
- `dispatchOrder` sets `orderStatus = "Shipped"` without checking the current state except for `Cancelled` and `Delivered`
- `deliverOrder` sets `orderStatus = "Delivered"` without checking if the order is already `Shipped`

This means:
- Delivered -> Order Placed: possible in a direct attack if someone manually posts an invalid status via route? Not through the admin transition list, but staff route allows direct change to `Delivered` from many states.
- Shipped -> Confirmed: not prevented by staff route because dispatch does not enforce the admin state graph.
- Cancelled -> Processing: staff `dispatchOrder` and `deliverOrder` reject cancelled orders, but not necessarily all invalid sequences.
- Delivered -> Cancelled: blocked by `deliverOrder` and `dispatchOrder` checks, but not by complete state machine enforcement across all route types.
- Cancelled -> Confirmed: blocked by the check in both staff and admin flows.
- Repeated status changes: not fully protected; staff and admin flows are not a single centralized state machine.

Conclusion: the code has a partial state machine, but it is not centrally enforced and is bypassed by staff routes.

---

## 13. STAFF OPERATIONS AUDIT

### Staff routes implemented

All staff endpoints are mounted in [routes/staffRoutes.js](routes/staffRoutes.js) and are accessible to `staff`, `admin`, and `superadmin`.

### Verified staff capabilities

- Dashboard: [controllers/staffController.js](controllers/staffController.js)
- Order queue: [controllers/staffController.js](controllers/staffController.js)
- Packing slip: [controllers/staffController.js](controllers/staffController.js)
- Dispatch order: [controllers/staffController.js](controllers/staffController.js)
- Deliver order: [controllers/staffController.js](controllers/staffController.js)
- Rental queue/handover/return: [controllers/staffController.js](controllers/staffController.js)
- Inventory read-only: [controllers/staffController.js](controllers/staffController.js)
- Customer lookup: [controllers/staffController.js](controllers/staffController.js)

### Actual concern

The route configuration explicitly grants access to `staff`, `admin`, and `superadmin` on everything in the staff area. This is a broader trust boundary than a strict staff-only role model. It is not necessarily a direct bug, but it violates least-privilege expectations and makes role separation less clean.

Also, staff order-dispatch/delivery endpoints can change order status without respecting the stricter admin transition list, which is a state-machine violation.

---

## 14. REVIEW SYSTEM AUDIT

### Product reviews

- Model: [models/Review.js](models/Review.js)
- Public product review reading: [routes/reviewRoutes.js](routes/reviewRoutes.js)
- Product review creation: [controllers/reviewController.js](controllers/reviewController.js)

### App reviews

- Model: [models/AppReview.js](models/AppReview.js)
- Route: [routes/appReviewRoutes.js](routes/appReviewRoutes.js)
- Controller: [controllers/appReviewController.js](controllers/appReviewController.js)

### Verified checks

- Rating validation: 1..5 integer checks exist
- Review creation: implemented
- Duplicate reviews: if a customer already reviewed the product, the controller updates the existing record instead of creating a second one.
- Unauthorized deletion: admin-only delete route exists.
- Admin moderation: implemented in [controllers/reviewController.js](controllers/reviewController.js)

### Actual concerns

- Review creation is not restricted to customers with an actual purchase; any authenticated customer can submit a review for any product. This is a business-logic issue and may enable fake reviews.
- `createProductReview` sets `status = "Approved"` automatically for new reviews, meaning moderation is effectively bypassed for product reviews.
- `createAppReview` sets no moderation, so app reviews are immediately stored as-is.
- There is no customer ownership check for admin deletion routes; `deleteReview` deletes by ID without verifying the customer identity, but the route is admin-only so it is by design.
- `deleteAppReview` is admin-only and does not verify ownership.

Conclusion: reviews are implemented, but there is no true purchase verification or moderation workflow for new reviews.

---

## 15. ADMIN DASHBOARD AUDIT

### Dashboard implemented in [controllers/adminController.js](controllers/adminController.js)

It computes:
- Total orders
- Orders by status
- Total revenue excluding cancelled orders
- Total customers and active customers
- Total products and low-stock/out-of-stock counts
- Total rentals and status counts
- Total reviews and pending reviews
- Recent product reviews and app reviews
- Total coupons and active coupons
- Recent orders and recent rentals

### Verified behavior

- Total revenue excludes cancelled orders: yes (`filter((o) => o.orderStatus !== "Cancelled")`)
- Low-stock logic uses `p.stock === 0` and `p.stock <= 5`: yes
- Recent arrays are limited and sorted: yes
- Customer count uses `User.countDocuments({ role: "customer" })`: yes

### Actual concerns

- Revenue calculation is based only on order totals and excludes cancelled orders, which is a sane approach.
- Dashboard is still vulnerable to stale or manipulated product values if product status/stock is not trusted.
- Performance is acceptable for a small-scale app but not optimized for huge datasets.
- There is no explicit `review status moderation` count beyond pending reviews; the dashboard returns recent reviews, not a complete moderation summary.

Conclusion: the dashboard logic is plausible and mostly consistent with the model, but it depends on a trustworthy source-of-truth for orders and product stock.

---

## 16. ADMIN / SUPERADMIN USER MANAGEMENT AUDIT

### Verified user management endpoints

- Create admin/staff: [controllers/adminController.js](controllers/adminController.js), [routes/adminRoutes.js](routes/adminRoutes.js)
- List customers/admins/staff: [controllers/adminController.js](controllers/adminController.js)
- View user details: [controllers/adminController.js](controllers/adminController.js)
- Update user info: [controllers/adminController.js](controllers/adminController.js)
- User status update: [controllers/adminController.js](controllers/adminController.js)
- Delete user: [controllers/adminController.js](controllers/adminController.js)
- Change role: [controllers/adminController.js](controllers/adminController.js)
- Reset password: [controllers/adminController.js](controllers/adminController.js)

### Restriction checks present

- No self-modification for status, role, or delete
- No modification of superadmin accounts by superadmin self or peer
- No customer user-manipulation through superadmin-only admin/staff routes
- Superadmin can create only `admin` and `staff` via admin endpoint
- Admin can create only `staff`

### Actual risks / concerns

- User creation and update are not fully role-least-privilege aligned for the staff routes, but direct privilege escalation to `superadmin` is blocked.
- Password reset accepts a plaintext new password and relies on the model pre-save hashing hook; this is safe in the code, but it is a server-side trust boundary that should be audited in the overall security review.
- Superadmin self-protection exists and is enforced. Good.

Conclusion: The dangerous privilege-escalation paths are mostly blocked in the direct user-management layer.

---

## 17. DATABASE / DATA-INTEGRITY AUDIT

### Actual model schemas

- User: [models/User.js](models/User.js)
- Product: [models/Product.js](models/Product.js)
- Category: [models/Category.js](models/Category.js)
- Order: [models/Order.js](models/Order.js)
- OrderItem: [models/OrderItem.js](models/OrderItem.js)
- Cart: [models/Cart.js](models/Cart.js)
- CartItem: [models/CartItem.js](models/CartItem.js)
- Coupon: [models/Coupon.js](models/Coupon.js)
- Referral: [models/Referral.js](models/Referral.js)
- Review: [models/Review.js](models/Review.js)
- Rental: [models/Rental.js](models/Rental.js)

### Data integrity positives

- Unique constraints exist for email/username/referral codes/
- ObjectId references exist for related data
- Timestamps are enabled on most models
- Historical `OrderItem` snapshots preserve line item details at checkout time
- Product stock is validated against negative values

### Data integrity issues

- Deleting a product does not fully clean up cart items or references in any explicit cascade. Historical order item snapshots remain, which is expected, but a deleted product may still be referenced in cart items.
- `createProduct` and `updateProduct` accept client-controlled `status` and `available` values. This creates integrity drift.
- `Category` deletion can fail if products still reference it, but inactive category status is not enforced elsewhere.
- No full transactional guarantee for coupon use and stock deduction under all deployments.
- User-managed `customer.address` and `phone` fields are accepted from the request body without heavy normalization; the existing code trims and stores them, but not all invalid formats are rejected.

Conclusion: the system has reasonable core data models but some important server-side trust boundaries are not fully enforced.

---

## 18. INPUT VALIDATION AUDIT

### Good validation present

- ObjectId checks are used on most endpoints.
- Required fields are checked for many create flows.
- Numeric validation exists for price/stock/coupon amounts.
- Some status value checks enforce enum-like allowed values.
- Name, email, password, and phone are normalized in several flows.

### Concrete gaps

- `createProduct` and `updateProduct` accept `available` and `status` from the client body and derive computed values from them, which weakens validation.
- `updateCategory` does a direct `findByIdAndUpdate(req.params.id, req.body, ...)` without sanitizing the payload; any fields allowed by the schema may be updated.
- `AppReview` creation accepts `comment` body without length limits. Not necessarily a vulnerability, but it is unbounded input.
- `registerUser` accepts `phone` and `address` from the client without a strong schema validation, but the code does trim and store them.
- Some `PATCH` or `PUT` endpoints do not reject extraneous fields explicitly; they rely on schema defaults and whitelisting in code paths, which is inconsistent.
- `referralCode` is accepted as a public user-controlled field and then processed by server logic. This is deliberate but should remain restricted to an allowed server path.

Conclusion: validation is better than average in the obvious pathways, but it is still inconsistent and not uniformly strict across the app.

---

## 19. ERROR HANDLING AUDIT

### Observed patterns

- Most controllers return `res.status(400/401/403/404).json({ message: ... })` for known validation and authorization failures.
- Unknown errors pass to `next(err)` and eventually the central error handler, which is in [middleware/errorMiddleware.js](middleware/errorMiddleware.js)
- The middleware likely formats errors consistently, but the exact output was not fully inspected beyond route config. The current path is present in the app setup and is used by the API.

### Verified issues

- Internal errors are sometimes passed to `next(err)` without sanitization; the central error middleware is the catch-all, but not every route prevents internal exception details from surfacing.
- There is no strong evidence of raw stack traces being returned to clients because the code relies on a centralized error handler, but that exact behavior was not fully verified via live runtime without a stable environment.
- Inconsistent HTTP semantics were not deeply confirmed across every route, but major cases are handled correctly in the source.

Conclusion: error handling is broadly structured, but the exact runtime error payloads are not fully verified because the test environment currently fails before valid runtime assertions can complete.

---

## 20. SECURITY LOOPHOLE SUMMARY

### CRITICAL

Issue: Staff order state bypass via direct dispatch/delivery routes.
File/Location: [controllers/staffController.js](controllers/staffController.js), [routes/staffRoutes.js](routes/staffRoutes.js)
Attack/Failure Scenario: A staff user calls `/api/staff/orders/:id/dispatch` or `/api/staff/orders/:id/deliver` with an order in an invalid state and advances it to `Shipped` or `Delivered` without being bound to the admin transition graph.
Impact: Business-logic tampering, invalid order lifecycle, potential operational fraud.
Recommended Fix: Centralize order status transitions and only allow a strict, server-defined transition list for every actor.

Issue: Incomplete atomicity for checkout stock and coupon reservation.
File/Location: [controllers/orderController.js](controllers/orderController.js)
Attack/Failure Scenario: Multiple simultaneous orders try to buy the same item or use the same coupon; transaction support is conditional and not guaranteed across all deployments.
Impact: Overselling, coupon exhaustion, inconsistent totals, audit failures.
Recommended Fix: Use a strong transactional checkout pipeline or a reservation system with optimistic locking.

### HIGH

Issue: Product `available` and `status` are client-controlled.
File/Location: [controllers/productController.js](controllers/productController.js)
Attack/Failure Scenario: A client submits a product update with `available: true` or a forged `status` to keep an item visible or reorderable even when it should be inactive or out of stock.
Impact: Catalog manipulation, invalid product availability, checkout inconsistencies.
Recommended Fix: Derive available/status from inventory and lifecycle rules instead of accepting them directly.

Issue: Inactive categories remain publicly fetchable by ID.
File/Location: [controllers/categoryController.js](controllers/categoryController.js)
Attack/Failure Scenario: A customer fetches an inactive category by ID and uses that category in other client logic even when it should be hidden.
Impact: Inaccurate category visibility, inconsistent catalog behavior.
Recommended Fix: Enforce public status filters on all category reads and general catalog access.

### MEDIUM

Issue: User lifecycle and role protections are mostly implemented, but route access is broader than a strict staff model.
File/Location: [routes/staffRoutes.js](routes/staffRoutes.js)
Attack/Failure Scenario: An admin or superadmin uses staff routes for operational tasks, widening access beyond least privilege.
Impact: Diluted RBAC design, less clear separation of concerns.
Recommended Fix: Re-scope staff routes to staff-only unless intentional cross-role access is required.

Issue: No strict idempotency in order checkout.
File/Location: [controllers/orderController.js](controllers/orderController.js)
Attack/Failure Scenario: Double-submission or retry of the same cart can generate duplicate orders or inconsistent stock reduction.
Impact: Duplicate sales, revenue mismatch, data integrity issues.
Recommended Fix: Add idempotency keys or order dedupe checks against the same cart snapshot.

### LOW

Issue: Referral tracking noise on duplicate email attempts.
File/Location: [controllers/authController.js](controllers/authController.js), [controllers/referralController.js](controllers/referralController.js)
Attack/Failure Scenario: A duplicate signup with a referral code creates audit noise before the actual duplicate-user rejection.
Impact: Referral analytics distortion.
Recommended Fix: Return early before referral logging for already-registered users and keep audit logs consistent.

---

## 21. TEST AUDIT

### Command used

`npm test -- --runInBand --verbose`

### Current result

NOT VERIFIED — tests could not be executed successfully in the current environment.

Evidence from the current run:
- `mongodb-memory-server` failed to start with `Mongod internal error (fassert() failure ... )`
- The test process failed during setup in multiple test files.
- Final output shows the suite did not complete successfully and the environment failed before reliable assertions could be trusted.

### Important facts from the repository

- package script: [package.json](package.json)
- Test framework: Jest + Supertest + `mongodb-memory-server`
- Test suite files present:
  - [tests/adminOperations.test.js](tests/adminOperations.test.js)
  - [tests/customer.test.js](tests/customer.test.js)
  - [tests/staffOperations.test.js](tests/staffOperations.test.js)
  - [tests/superadmin.test.js](tests/superadmin.test.js)

### Coverage that appears intended

- Superadmin user management and access control: [tests/superadmin.test.js](tests/superadmin.test.js)
- Customer profile and auth flows: [tests/customer.test.js](tests/customer.test.js)
- Admin operations: [tests/adminOperations.test.js](tests/adminOperations.test.js)
- Staff operational workflow: [tests/staffOperations.test.js](tests/staffOperations.test.js)

### Important missing / weak test areas

- No reliable execution currently proves the suite passes.
- No end-to-end test for multiple simultaneous checkout collisions.
- No concurrency test for coupon exhaustion under a race.
- No test for product deletion preserving or breaking order/cart references.
- No test for inactive category fetch-by-ID security.
- No test proving staff dispatch/delivery cannot bypass admin state flow.
- No test covering invalid order transitions across every allowed and forbidden combination.
- No test for duplicate order submission / idempotency.
- No test for referral rewards across cancellation and double confirmation.

---

## 22. FINAL REQUIREMENT GAP TABLE

| Requirement | Current Status | Evidence | Remaining Gap | Priority |
|---|---|---|---|---|
| Security | PARTIALLY IMPLEMENTED | [middleware/authMiddleware.js](middleware/authMiddleware.js), [controllers/orderController.js](controllers/orderController.js), [controllers/staffController.js](controllers/staffController.js) | State-machine bypass and concurrency issues remain. | High |
| Data integrity | PARTIALLY IMPLEMENTED | [models/OrderItem.js](models/OrderItem.js), [controllers/orderController.js](controllers/orderController.js), [models/Product.js](models/Product.js) | Product/category trust and checkout transactional guarantees are incomplete. | High |
| Business logic | PARTIALLY IMPLEMENTED | [controllers/orderController.js](controllers/orderController.js), [controllers/referralController.js](controllers/referralController.js), [controllers/staffController.js](controllers/staffController.js) | Several workflows are implemented but not robust enough under concurrency and approval rules. | High |
| API correctness | IMPLEMENTED | Route inventory in this report | Not all flows are consistent or fully hardened; some role and state rules are inconsistent. | Medium |
| Validation | PARTIALLY IMPLEMENTED | [controllers/productController.js](controllers/productController.js), [controllers/categoryController.js](controllers/categoryController.js), [controllers/authController.js](controllers/authController.js) | Some client-controlled fields and inconsistent status policies remain. | Medium |
| Testing | NOT VERIFIED | Current `npm test` run failed during `mongodb-memory-server` startup | The suite cannot be trusted currently. | Critical |
| Code quality | PARTIALLY IMPLEMENTED | Source structure and modularity are clear | Complex business checks need consolidation and stricter state enforcement. | Medium |

---

## 23. FINAL BACKEND HEALTH SCORE

- Authentication: 78/100
  - Strong JWT + hashing + invalidation logic exists, but the overall test environment and some operational trust boundaries are not fully proven under runtime conditions.
- Authorization/RBAC: 72/100
  - User-role restrictions are mostly present, but the broad role allowance on staff routes and role separation inconsistencies reduce the score.
- API completeness: 86/100
  - The route inventory is rich and broad, but some required operational flows are only partially implemented or inconsistent.
- Validation: 68/100
  - Many validations exist, but client-controlled fields and inconsistent status gating reduce confidence.
- Business logic: 60/100
  - Core flows exist, but order state machine, checkout atomicity, and referral/coupon concurrency issues remain significant.
- Data integrity: 62/100
  - Good snapshotting and schema-level checks exist, but atomicity and cleanup gaps reduce trust.
- Security: 58/100
  - The core auth and role logic is mostly in place, but the state-machine bypass, inventory trust issues, and concurrency risks leave important holes.
- Test coverage: 0/100
  - Current Jest execution failed, so no meaningful positive claim can be made for coverage or pass status.
- Documentation/API consistency: 70/100
  - There is documentation and route structure, but some flows implemented in code are not consistent with strict backend assumptions or state rules.

---

## 24. FINAL VERDICT

## Backend Status
NEEDS FIXES

## What Is Working
- JWT-based authentication and authorization middleware exist and are wired into many routes.
- Core customer register/login/logout flow is implemented.
- Product, category, cart, order, coupon, referral, review, rental, and admin routes are present in the codebase.
- Password hashing with `bcryptjs` is implemented in the user model.
- Order and user management code tries to enforce ownership, role restrictions, and some validation checks.
- The codebase uses a clear modular Express structure and a meaningful role model.

## What Needs Fixing
1. Centralize and strictly enforce the order state machine so staff cannot bypass admin rules.
2. Strengthen atomicity for stock and coupon reservation during checkout.
3. Stop accepting client-controlled `status` and `available` fields for products.
4. Enforce category status checks consistently on public category reads.
5. Add idempotency or dedupe protections for duplicate checkout submissions.
6. Rework referral reward issuance to avoid premature or duplicate awarding.
7. Revisit the role model for staff routes to avoid over-broad cross-role access.
8. Make the test environment reliably executable in the current environment.

## Security Risks
- Staff order status bypass via direct dispatch/delivery endpoints.
- Incomplete atomic checkout for stock and coupon usage under concurrency.
- Product availability/status can be manipulated via client input.
- Inactive categories remain publicly fetchable by ID.
- Review creation path allows non-purchase customers to post reviews without verifying a real order.

## Business Logic Risks
- Concurrent checkout race conditions on stock and coupon limits.
- Order lifecycle can be advanced incorrectly by staff routes.
- Referral rewards can be granted before the order is truly final.
- Duplicate or repeated checkout attempts are not strongly prevented.
- Inactive/hidden categories can still participate in product logic or public discovery.

## Missing Tests
- Simultaneous checkout stock race conditions.
- Coupon exhaustion under parallel orders.
- Order status transition invalid sequences.
- Staff bypass of admin-approved order states.
- Inactive category fetch-blocking and product creation with inactive category.
- Duplicate order idempotency and repeated payment/checkout risk.
- Referral reward cancellation and re-issuance edges.

## NOT CONFIRMED
- Whether the application works in a real MongoDB replica-set or production environment, because the current test environment failed during `mongodb-memory-server` startup.
- Exact runtime error payload sanitization in the centralized error middleware.
- Full runtime behavior for every route under a healthy MongoDB deployment.
- Real-world performance under a large database and concurrent user load.

## Recommended Next Actions
1. Fix the MongoMemoryServer test environment and get a clean, trusted Jest baseline.
2. Rebuild the checkout pipeline into a fully transactional, idempotent flow.
3. Enforce a single order state-machine policy across all actors.
4. Lock down product and category status logic on server-side derived rules.
5. Re-scope and tighten role separation for staff endpoints.
6. Add concurrency, invalid-transition, and security regression tests before expanding the backend.

---

Audit generated from the current codebase only. No source-code changes were made.
