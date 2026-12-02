/**
 * tests/topRatedProducts.test.js
 *
 * Automated integration tests for the Top Rated Products feature:
 * - GET /api/products?sort=rating
 * - Correct averageRating ordering (highest first)
 * - reviewCount tie-breaker (when averageRating is equal)
 * - createdAt tie-breaker (when averageRating and reviewCount are equal)
 * - Combination with category filter
 * - Combination with search query
 * - Combination with price range (minPrice, maxPrice)
 * - Combination with availability filter
 * - Customer can access it
 * - Unauthenticated user can access it
 * - Admin behavior remains unchanged
 * - Existing popular sorting still works
 * - Invalid sort values still return 400
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Category = require("../models/Category");
const Product = require("../models/Product");

let mongod;
const TEST_PASSWORD = "password123";

let adminToken, customerToken;
let ringsCategory, necklacesCategory;
let productA, productB, productC, productD, productE, productF;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-testing-only";
  process.env.JWT_EXPIRES_IN = "1d";

  // 1. Create users
  await User.create({
    name: "Admin User",
    username: "admin_tester",
    password: TEST_PASSWORD,
    role: "admin",
  });

  await User.create({
    name: "Customer User",
    email: "customer_tester@example.com",
    phone: "9876543210",
    password: TEST_PASSWORD,
    role: "customer",
  });

  const adminLoginRes = await request(app)
    .post("/api/auth/login")
    .send({ username: "admin_tester", password: TEST_PASSWORD });
  adminToken = adminLoginRes.body.token;

  const customerLoginRes = await request(app)
    .post("/api/auth/login")
    .send({ email: "customer_tester@example.com", password: TEST_PASSWORD });
  customerToken = customerLoginRes.body.token;

  // 2. Create categories
  ringsCategory = await Category.create({
    name: "Rings",
    slug: "rings",
    description: "Elegant rings",
  });

  necklacesCategory = await Category.create({
    name: "Necklaces",
    slug: "necklaces",
    description: "Stunning necklaces",
  });

  // 3. Create products with controlled rating, reviewCount, and createdAt
  // Product E: Necklaces, 4.9 rating, 5 reviews, 1500 price, available
  productE = await Product.create({
    name: "Pearl Necklace",
    category: necklacesCategory._id,
    price: 1500,
    stock: 10,
    available: true,
    averageRating: 4.9,
    reviewCount: 5,
    createdAt: new Date("2026-01-05T10:00:00Z"),
  });

  // Product A: Rings, 4.8 rating, 15 reviews, 1000 price, available
  productA = await Product.create({
    name: "Gold Diamond Ring",
    category: ringsCategory._id,
    price: 1000,
    stock: 15,
    available: true,
    averageRating: 4.8,
    reviewCount: 15,
    createdAt: new Date("2026-01-01T10:00:00Z"),
  });

  // Product B: Rings, 4.5 rating, 20 reviews, 500 price, available
  productB = await Product.create({
    name: "Silver Engagement Ring",
    category: ringsCategory._id,
    price: 500,
    stock: 8,
    available: true,
    averageRating: 4.5,
    reviewCount: 20,
    createdAt: new Date("2026-01-02T10:00:00Z"),
  });

  // Product D: Rings, 4.5 rating, 10 reviews, 3000 price, available, Jan 4 (Newer than C)
  productD = await Product.create({
    name: "Platinum Ring",
    category: ringsCategory._id,
    price: 3000,
    stock: 5,
    available: true,
    averageRating: 4.5,
    reviewCount: 10,
    createdAt: new Date("2026-01-04T10:00:00Z"),
  });

  // Product C: Rings, 4.5 rating, 10 reviews, 2500 price, unavailable, Jan 3 (Older than D)
  productC = await Product.create({
    name: "Emerald Ring",
    category: ringsCategory._id,
    price: 2500,
    stock: 0,
    available: false,
    averageRating: 4.5,
    reviewCount: 10,
    createdAt: new Date("2026-01-03T10:00:00Z"),
  });

  // Product F: Necklaces, 3.5 rating, 50 reviews, 800 price, available
  productF = await Product.create({
    name: "Ruby Necklace",
    category: necklacesCategory._id,
    price: 800,
    stock: 12,
    available: true,
    averageRating: 3.5,
    reviewCount: 50,
    createdAt: new Date("2026-01-06T10:00:00Z"),
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("Top Rated Products Feature (GET /api/products?sort=rating)", () => {
  test("Public access: unauthenticated user can access GET /api/products?sort=rating", async () => {
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(6);
  });

  test("Authenticated access: customer can access GET /api/products?sort=rating", async () => {
    const res = await request(app)
      .get("/api/products?sort=rating")
      .set(authHeader(customerToken));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(6);
  });

  test("Primary sort: highest averageRating comes first", async () => {
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);

    const ratings = res.body.map((p) => p.averageRating);
    for (let i = 0; i < ratings.length - 1; i++) {
      expect(ratings[i]).toBeGreaterThanOrEqual(ratings[i + 1]);
    }

    // Top product should be Pearl Necklace (4.9)
    expect(res.body[0].name).toBe("Pearl Necklace");
    expect(res.body[0].averageRating).toBe(4.9);

    // Second product should be Gold Diamond Ring (4.8)
    expect(res.body[1].name).toBe("Gold Diamond Ring");
    expect(res.body[1].averageRating).toBe(4.8);

    // Lowest product should be Ruby Necklace (3.5)
    expect(res.body[5].name).toBe("Ruby Necklace");
    expect(res.body[5].averageRating).toBe(3.5);
  });

  test("Secondary sort: reviewCount tie-breaker when averageRating is equal", async () => {
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);

    // Products B, D, C all have averageRating = 4.5
    // Product B has reviewCount = 20, while D and C have reviewCount = 10
    const rating45Products = res.body.filter((p) => p.averageRating === 4.5);
    expect(rating45Products.length).toBe(3);

    // Product B must appear before D and C
    expect(rating45Products[0].name).toBe("Silver Engagement Ring");
    expect(rating45Products[0].reviewCount).toBe(20);
  });

  test("Tertiary sort: createdAt tie-breaker when averageRating and reviewCount are both equal", async () => {
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);

    // Product D and C both have averageRating = 4.5 and reviewCount = 10
    // Product D was created on Jan 4, Product C was created on Jan 3
    // D must appear before C
    const indexD = res.body.findIndex((p) => p.name === "Platinum Ring");
    const indexC = res.body.findIndex((p) => p.name === "Emerald Ring");

    expect(indexD).toBeGreaterThan(-1);
    expect(indexC).toBeGreaterThan(-1);
    expect(indexD).toBeLessThan(indexC);
  });

  test("Exact overall ordering conforms to { averageRating: -1, reviewCount: -1, createdAt: -1 }", async () => {
    const res = await request(app).get("/api/products?sort=rating");
    expect(res.status).toBe(200);

    const expectedOrder = [
      "Pearl Necklace",        // 4.9 rating, 5 reviews, Jan 5
      "Gold Diamond Ring",     // 4.8 rating, 15 reviews, Jan 1
      "Silver Engagement Ring",// 4.5 rating, 20 reviews, Jan 2
      "Platinum Ring",         // 4.5 rating, 10 reviews, Jan 4
      "Emerald Ring",          // 4.5 rating, 10 reviews, Jan 3
      "Ruby Necklace",         // 3.5 rating, 50 reviews, Jan 6
    ];

    const actualOrder = res.body.map((p) => p.name);
    expect(actualOrder).toEqual(expectedOrder);
  });

  test("Combination with category filter", async () => {
    const res = await request(app).get(
      `/api/products?sort=rating&category=${ringsCategory._id}`
    );
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(4);

    const expectedRingsOrder = [
      "Gold Diamond Ring",     // 4.8 rating
      "Silver Engagement Ring",// 4.5 rating, 20 reviews
      "Platinum Ring",         // 4.5 rating, 10 reviews, Jan 4
      "Emerald Ring",          // 4.5 rating, 10 reviews, Jan 3
    ];
    expect(res.body.map((p) => p.name)).toEqual(expectedRingsOrder);
  });

  test("Combination with search query", async () => {
    const res = await request(app).get("/api/products?sort=rating&search=necklace");
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);

    // Pearl Necklace (4.9) then Ruby Necklace (3.5)
    expect(res.body[0].name).toBe("Pearl Necklace");
    expect(res.body[1].name).toBe("Ruby Necklace");
  });

  test("Combination with price range (minPrice & maxPrice)", async () => {
    // Range 600 to 2000 includes:
    // Pearl Necklace (1500, rating 4.9)
    // Gold Diamond Ring (1000, rating 4.8)
    // Ruby Necklace (800, rating 3.5)
    const res = await request(app).get(
      "/api/products?sort=rating&minPrice=600&maxPrice=2000"
    );
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(3);

    const names = res.body.map((p) => p.name);
    expect(names).toEqual([
      "Pearl Necklace",
      "Gold Diamond Ring",
      "Ruby Necklace",
    ]);
  });

  test("Combination with availability filter", async () => {
    // available=true excludes Emerald Ring (available=false)
    const resAvailable = await request(app).get(
      "/api/products?sort=rating&available=true"
    );
    expect(resAvailable.status).toBe(200);
    expect(resAvailable.body.length).toBe(5);
    expect(resAvailable.body.find((p) => p.name === "Emerald Ring")).toBeUndefined();

    // available=false returns only Emerald Ring
    const resUnavailable = await request(app).get(
      "/api/products?sort=rating&available=false"
    );
    expect(resUnavailable.status).toBe(200);
    expect(resUnavailable.body.length).toBe(1);
    expect(resUnavailable.body[0].name).toBe("Emerald Ring");
  });

  test("Existing sort=popular continues to work with reviewCount DESC first", async () => {
    const res = await request(app).get("/api/products?sort=popular");
    expect(res.status).toBe(200);

    // reviewCount DESC:
    // Ruby Necklace (50 reviews)
    // Silver Engagement Ring (20 reviews)
    // Gold Diamond Ring (15 reviews)
    // Platinum Ring (10 reviews, 4.5 rating, Jan 4)
    // Emerald Ring (10 reviews, 4.5 rating, Jan 3)
    // Pearl Necklace (5 reviews)
    const popularOrder = res.body.map((p) => p.name);
    expect(popularOrder).toEqual([
      "Ruby Necklace",
      "Silver Engagement Ring",
      "Gold Diamond Ring",
      "Platinum Ring",
      "Emerald Ring",
      "Pearl Necklace",
    ]);
  });

  test("Default GET /api/products returns products by newest (createdAt DESC)", async () => {
    const res = await request(app).get("/api/products");
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(6);

    for (let i = 0; i < res.body.length - 1; i++) {
      expect(new Date(res.body[i].createdAt).getTime()).toBeGreaterThanOrEqual(
        new Date(res.body[i + 1].createdAt).getTime()
      );
    }
  });

  test("Invalid sort value returns 400 Bad Request with descriptive message", async () => {
    const res = await request(app).get("/api/products?sort=invalid_sort");
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid sort option/i);
    expect(res.body.message).toContain("rating");
    expect(res.body.message).toContain("popular");
  });

  test("Admin authorization remains unchanged: admin can still create product and view products", async () => {
    // Admin listing
    const resList = await request(app)
      .get("/api/products?sort=rating")
      .set(authHeader(adminToken));
    expect(resList.status).toBe(200);

    // Admin create product
    const resCreate = await request(app)
      .post("/api/products")
      .set(authHeader(adminToken))
      .send({
        name: "Sapphire Pendant",
        category: necklacesCategory._id.toString(),
        price: 4500,
        stock: 7,
      });

    expect(resCreate.status).toBe(201);
    expect(resCreate.body.name).toBe("Sapphire Pendant");

    // Clean up created product
    await Product.findByIdAndDelete(resCreate.body._id);
  });
});
