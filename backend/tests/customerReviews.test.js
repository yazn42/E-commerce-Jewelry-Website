/**
 * tests/customerReviews.test.js
 *
 * Automated integration tests for Customer-Side Product Review Features:
 * - GET /api/reviews/my-reviews
 * - PUT /api/reviews/:id
 * - DELETE /api/reviews/:id
 *
 * Requirements tested:
 * - Customer authentication & role restrictions (protect, restrictTo('customer'))
 * - Strict ownership isolation (Customer A cannot view, update, or delete Customer B's reviews)
 * - Review model population of product information
 * - Decimal ratings rejection (only integer 1-5 accepted)
 * - Validation of review ID, rating, comment
 * - Dynamic recalculation of Product.averageRating and Product.reviewCount via refreshProductRating
 * - Security verification (query/body customerId injection ignored)
 * - Regression coverage for existing review endpoints, top-rated, and popular sorting
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Category = require("../models/Category");
const Product = require("../models/Product");
const Review = require("../models/Review");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");

let mongod;
const TEST_PASSWORD = "password123";

let customer1Token, customer2Token, customer3Token;
let customer1Id, customer2Id, customer3Id;
let adminToken, staffToken;

let testCategory;
let product1, product2;
let customer1ReviewId, customer2ReviewId;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-testing-only";
  process.env.JWT_EXPIRES_IN = "1d";

  // 1. Create users (Customer 1, Customer 2, Customer 3 without reviews, Admin, Staff)
  const c1 = await User.create({
    name: "Customer One",
    email: "customer1@example.com",
    phone: "9876543211",
    password: TEST_PASSWORD,
    role: "customer",
  });
  customer1Id = c1._id.toString();

  const c2 = await User.create({
    name: "Customer Two",
    email: "customer2@example.com",
    phone: "9876543212",
    password: TEST_PASSWORD,
    role: "customer",
  });
  customer2Id = c2._id.toString();

  const c3 = await User.create({
    name: "Customer Three",
    email: "customer3@example.com",
    phone: "9876543213",
    password: TEST_PASSWORD,
    role: "customer",
  });
  customer3Id = c3._id.toString();

  await User.create({
    name: "Admin User",
    username: "admin_tester",
    password: TEST_PASSWORD,
    role: "admin",
  });

  await User.create({
    name: "Staff User",
    username: "staff_tester",
    password: TEST_PASSWORD,
    role: "staff",
  });

  // Login tokens
  const loginC1 = await request(app).post("/api/auth/login").send({ email: "customer1@example.com", password: TEST_PASSWORD });
  customer1Token = loginC1.body.token;

  const loginC2 = await request(app).post("/api/auth/login").send({ email: "customer2@example.com", password: TEST_PASSWORD });
  customer2Token = loginC2.body.token;

  const loginC3 = await request(app).post("/api/auth/login").send({ email: "customer3@example.com", password: TEST_PASSWORD });
  customer3Token = loginC3.body.token;

  const loginAdmin = await request(app).post("/api/auth/login").send({ username: "admin_tester", password: TEST_PASSWORD });
  adminToken = loginAdmin.body.token;

  const loginStaff = await request(app).post("/api/auth/login").send({ username: "staff_tester", password: TEST_PASSWORD });
  staffToken = loginStaff.body.token;

  // 2. Create Category and Products
  testCategory = await Category.create({
    name: "Fine Jewellery",
    slug: "fine-jewellery",
    description: "Premium handcrafted jewellery",
  });

  product1 = await Product.create({
    name: "Diamond Solitaire Ring",
    category: testCategory._id,
    price: 50000,
    stock: 5,
    available: true,
  });

  product2 = await Product.create({
    name: "Gold Heritage Necklace",
    category: testCategory._id,
    price: 80000,
    stock: 3,
    available: true,
  });

  // Seed delivered orders for verified-purchaser requirement
  const order1 = await Order.create({
    userId: customer1Id,
    totalAmount: 130000,
    shippingAddress: { street: "123 Test St", city: "City", state: "ST", pincode: "123456" },
    phone: "9876543211",
    orderStatus: "Delivered",
  });
  await OrderItem.create([
    {
      orderId: order1._id,
      productId: product1._id,
      productName: product1.name,
      quantity: 1,
      price: product1.price,
    },
    {
      orderId: order1._id,
      productId: product2._id,
      productName: product2.name,
      quantity: 1,
      price: product2.price,
    },
  ]);

  const order2 = await Order.create({
    userId: customer2Id,
    totalAmount: 130000,
    shippingAddress: { street: "456 Test Ave", city: "City", state: "ST", pincode: "123456" },
    phone: "9876543212",
    orderStatus: "Delivered",
  });
  await OrderItem.create([
    {
      orderId: order2._id,
      productId: product1._id,
      productName: product1.name,
      quantity: 1,
      price: product1.price,
    },
    {
      orderId: order2._id,
      productId: product2._id,
      productName: product2.name,
      quantity: 1,
      price: product2.price,
    },
  ]);

  // 3. Create initial reviews via customer submissions
  const resReview1 = await request(app)
    .post(`/api/reviews/product/${product1._id}`)
    .set(authHeader(customer1Token))
    .send({
      rating: 5,
      comment: "Incredible brilliance and diamond quality!",
    });
  customer1ReviewId = resReview1.body.review._id;

  const resReview2 = await request(app)
    .post(`/api/reviews/product/${product1._id}`)
    .set(authHeader(customer2Token))
    .send({
      rating: 3,
      comment: "Good design, but took longer to deliver.",
    });
  customer2ReviewId = resReview2.body.review._id;

  // Approve initial reviews via admin moderation so product ratings reflect approved reviews
  await request(app)
    .patch(`/api/admin/reviews/${customer1ReviewId}/status`)
    .set(authHeader(adminToken))
    .send({ status: "Approved" });

  await request(app)
    .patch(`/api/admin/reviews/${customer2ReviewId}/status`)
    .set(authHeader(adminToken))
    .send({ status: "Approved" });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

// =============================================================================
// FEATURE 1 — MY REVIEWS (GET /api/reviews/my-reviews)
// =============================================================================
describe("FEATURE 1: GET /api/reviews/my-reviews", () => {
  test("1. Authenticated customer can get their own reviews", async () => {
    const res = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(customer1Token));

    expect(res.status).toBe(200);
    expect(res.body.reviews).toBeDefined();
    expect(Array.isArray(res.body.reviews)).toBe(true);
    expect(res.body.reviews.length).toBe(1);

    const rev = res.body.reviews[0];
    expect(rev._id).toBe(customer1ReviewId);
    expect(rev.customerId).toBe(customer1Id);
    expect(rev.rating).toBe(5);
    expect(rev.comment).toBe("Incredible brilliance and diamond quality!");

    // Verify populated product information
    expect(rev.productId).toBeDefined();
    expect(rev.productId._id).toBe(product1._id.toString());
    expect(rev.productId.name).toBe("Diamond Solitaire Ring");
    expect(rev.productId.price).toBe(50000);
  });

  test("2. Customer receives empty list when they have no reviews", async () => {
    const res = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(customer3Token));

    expect(res.status).toBe(200);
    expect(res.body.reviews).toEqual([]);
  });

  test("3. Unauthenticated request returns 401", async () => {
    const res = await request(app).get("/api/reviews/my-reviews");
    expect(res.status).toBe(401);
  });

  test("4. Customer A cannot see Customer B's reviews", async () => {
    const res1 = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(customer1Token));

    const res2 = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(customer2Token));

    const c1Ids = res1.body.reviews.map((r) => r._id);
    const c2Ids = res2.body.reviews.map((r) => r._id);

    expect(c1Ids).toContain(customer1ReviewId);
    expect(c1Ids).not.toContain(customer2ReviewId);

    expect(c2Ids).toContain(customer2ReviewId);
    expect(c2Ids).not.toContain(customer1ReviewId);
  });

  test("Security: Non-customer roles (staff, admin) cannot access /my-reviews (403)", async () => {
    const resAdmin = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(adminToken));
    expect(resAdmin.status).toBe(403);

    const resStaff = await request(app)
      .get("/api/reviews/my-reviews")
      .set(authHeader(staffToken));
    expect(resStaff.status).toBe(403);
  });

  test("Security: customerId in query parameter is completely ignored", async () => {
    // Customer 1 attempts to pass customer2's ID in query
    const res = await request(app)
      .get(`/api/reviews/my-reviews?customerId=${customer2Id}`)
      .set(authHeader(customer1Token));

    expect(res.status).toBe(200);
    expect(res.body.reviews.length).toBe(1);
    expect(res.body.reviews[0]._id).toBe(customer1ReviewId);
  });
});

// =============================================================================
// FEATURE 2 — UPDATE MY REVIEW (PUT /api/reviews/:id)
// =============================================================================
describe("FEATURE 2: PUT /api/reviews/:id", () => {
  test("5. Customer can update their own review", async () => {
    const res = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({
        rating: 4,
        comment: "Updated: Excellent ring, slightly delayed packaging.",
      });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/updated/i);
    expect(res.body.review).toBeDefined();
    expect(res.body.review._id).toBe(customer1ReviewId);
  });

  test("6. Updated rating is saved in database", async () => {
    const updated = await Review.findById(customer1ReviewId);
    expect(updated.rating).toBe(4);
  });

  test("7. Updated comment is saved in database", async () => {
    const updated = await Review.findById(customer1ReviewId);
    expect(updated.comment).toBe("Updated: Excellent ring, slightly delayed packaging.");
  });

  test("8. Product averageRating is recalculated after update", async () => {
    // Admin approves the re-moderated updated review
    await request(app)
      .patch(`/api/admin/reviews/${customer1ReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    // product1 currently has:
    // Customer 1: rating 4 (updated from 5)
    // Customer 2: rating 3
    // Total reviews = 2, average = (4 + 3) / 2 = 3.5
    const prod = await Product.findById(product1._id);
    expect(prod.averageRating).toBe(3.5);
    expect(prod.reviewCount).toBe(2);
  });

  test("9. Customer cannot update another customer's review (returns 404)", async () => {
    // Customer 2 attempts to update Customer 1's review
    const res = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer2Token))
      .send({
        rating: 1,
        comment: "Hacked by competitor!",
      });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not found/i);

    // Verify Customer 1's review was NOT modified
    const untouched = await Review.findById(customer1ReviewId);
    expect(untouched.rating).toBe(4);
    expect(untouched.comment).toBe("Updated: Excellent ring, slightly delayed packaging.");
  });

  test("10. Unauthenticated update returns 401", async () => {
    const res = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .send({ rating: 5, comment: "Anonymous update attempt" });

    expect(res.status).toBe(401);
  });

  test("11. Invalid review ID format returns 400", async () => {
    const res = await request(app)
      .put("/api/reviews/invalid-not-an-id")
      .set(authHeader(customer1Token))
      .send({ rating: 5, comment: "Valid comment" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid review id/i);
  });

  test("12. Non-existent review ID returns 404", async () => {
    const nonExistentId = new mongoose.Types.ObjectId().toString();
    const res = await request(app)
      .put(`/api/reviews/${nonExistentId}`)
      .set(authHeader(customer1Token))
      .send({ rating: 5, comment: "Valid comment" });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not found/i);
  });

  test("13. Invalid ratings return 400 (decimals, < 1, > 5, non-numbers)", async () => {
    // Decimal rating 4.5
    const resDecimal = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ rating: 4.5 });
    expect(resDecimal.status).toBe(400);
    expect(resDecimal.body.message).toMatch(/integer between 1 and 5/i);

    // Decimal rating 3.7
    const resDecimal2 = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ rating: 3.7 });
    expect(resDecimal2.status).toBe(400);

    // Rating 0
    const resZero = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ rating: 0 });
    expect(resZero.status).toBe(400);

    // Rating 6
    const resSix = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ rating: 6 });
    expect(resSix.status).toBe(400);

    // String rating "five"
    const resString = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ rating: "five" });
    expect(resString.status).toBe(400);
  });

  test("Empty comment returns 400", async () => {
    const resEmpty = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({ comment: "   " });
    expect(resEmpty.status).toBe(400);
    expect(resEmpty.body.message).toMatch(/comment is required/i);
  });

  test("Empty update payload returns 400", async () => {
    const resEmpty = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({});
    expect(resEmpty.status).toBe(400);
  });

  test("Security: customerId in body cannot reassign review ownership", async () => {
    const res = await request(app)
      .put(`/api/reviews/${customer1ReviewId}`)
      .set(authHeader(customer1Token))
      .send({
        rating: 5,
        comment: "Attempting to change customerId via body",
        customerId: customer2Id,
      });

    expect(res.status).toBe(200);

    // Ownership in database remains Customer 1
    const review = await Review.findById(customer1ReviewId);
    expect(review.customerId.toString()).toBe(customer1Id);

    // Admin approves the re-moderated review
    await request(app)
      .patch(`/api/admin/reviews/${customer1ReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });
  });
});

// =============================================================================
// FEATURE 3 — DELETE MY REVIEW (DELETE /api/reviews/:id)
// =============================================================================
describe("FEATURE 3: DELETE /api/reviews/:id", () => {
  test("17. Customer cannot delete another customer's review (returns 404)", async () => {
    // Customer 1 attempts to delete Customer 2's review
    const res = await request(app)
      .delete(`/api/reviews/${customer2ReviewId}`)
      .set(authHeader(customer1Token));

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not found/i);

    // Customer 2 review still exists
    const stillExists = await Review.findById(customer2ReviewId);
    expect(stillExists).not.toBeNull();
  });

  test("18. Unauthenticated delete returns 401", async () => {
    const res = await request(app).delete(`/api/reviews/${customer2ReviewId}`);
    expect(res.status).toBe(401);
  });

  test("19. Invalid review ID returns 400", async () => {
    const res = await request(app)
      .delete("/api/reviews/invalid-mongo-id")
      .set(authHeader(customer2Token));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid review id/i);
  });

  test("20. Non-existent review ID returns 404", async () => {
    const randomId = new mongoose.Types.ObjectId().toString();
    const res = await request(app)
      .delete(`/api/reviews/${randomId}`)
      .set(authHeader(customer2Token));

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not found/i);
  });

  test("14. Customer can delete their own review", async () => {
    const res = await request(app)
      .delete(`/api/reviews/${customer2ReviewId}`)
      .set(authHeader(customer2Token));

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted successfully/i);

    // Confirmed deleted from MongoDB
    const deleted = await Review.findById(customer2ReviewId);
    expect(deleted).toBeNull();
  });

  test("15. Product reviewCount is recalculated after deletion", async () => {
    // Customer 2's review was deleted.
    // product1 now only has Customer 1's review.
    const prod = await Product.findById(product1._id);
    expect(prod.reviewCount).toBe(1);
  });

  test("16. Product averageRating is recalculated after deletion", async () => {
    // Customer 1's rating was 5.
    // Only 1 review remains, so averageRating = 5.0
    const prod = await Product.findById(product1._id);
    expect(prod.averageRating).toBe(5);
  });
});

// =============================================================================
// REGRESSION & COMPATIBILITY VERIFICATION
// =============================================================================
describe("Regression: Existing Review & Product Sorting Functionality", () => {
  test("Public view product reviews GET /api/reviews/product/:productId still works", async () => {
    const res = await request(app).get(`/api/reviews/product/${product1._id}`);
    expect(res.status).toBe(200);
    expect(res.body.totalReviews).toBe(1);
    expect(res.body.averageRating).toBe(5);
    expect(res.body.reviews.length).toBe(1);
  });

  test("Customer can submit review for product2 and rating recalculates", async () => {
    const res = await request(app)
      .post(`/api/reviews/product/${product2._id}`)
      .set(authHeader(customer1Token))
      .send({
        rating: 4,
        comment: "Beautiful gold necklace, very authentic.",
      });

    expect(res.status).toBe(201);
    expect(res.body.review.rating).toBe(4);

    // Admin approves review for product2 so it goes live
    await request(app)
      .patch(`/api/admin/reviews/${res.body.review._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    const prod2 = await Product.findById(product2._id);
    expect(prod2.averageRating).toBe(4);
    expect(prod2.reviewCount).toBe(1);
  });

  test("POST /api/reviews/product/:productId rejects decimal ratings with 400", async () => {
    const res = await request(app)
      .post(`/api/reviews/product/${product2._id}`)
      .set(authHeader(customer2Token))
      .send({
        rating: 4.5,
        comment: "Decimal test",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/integer between 1 and 5/i);
  });

  test("Top Rated Products GET /api/products?sort=rating dynamically ranks products", async () => {
    // product1 has rating 5.0, reviewCount 1
    // product2 has rating 4.0, reviewCount 1
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);
    expect(res.body[0].name).toBe("Diamond Solitaire Ring"); // 5.0 rating
    expect(res.body[1].name).toBe("Gold Heritage Necklace"); // 4.0 rating
  });

  test("Admin review moderation queue GET /api/admin/reviews still works", async () => {
    const res = await request(app)
      .get("/api/admin/reviews")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.reviews)).toBe(true);
    expect(res.body.reviews.length).toBe(2);
  });
});
