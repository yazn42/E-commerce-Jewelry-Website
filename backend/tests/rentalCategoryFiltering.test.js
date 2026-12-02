/**
 * tests/rentalCategoryFiltering.test.js
 *
 * Dedicated test suite verifying backend APIs and contracts for:
 *   - Issue 1: Rental Category Filtering and Toggling
 *   - Issue 2: Explore Rentals Collection completeness
 *   - Issue 3: Rental Categories and Products Connection & Isolation
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Category = require("../models/Category");
const Product = require("../models/Product");

let mongod;
const TEST_PASSWORD = "Password123!";

let adminToken, customerToken;
let bridalCatId, receptionCatId, rentalChainsCatId, purchaseChainsCatId;
let bridalItem1, bridalItem2, receptionItem, purchaseItem1;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const loginUser = async (credentials) => {
  const res = await request(app).post("/api/auth/login").send(credentials);
  return res.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-rental-filtering";
  process.env.JWT_EXPIRES_IN = "1d";

  const admin = await User.create({
    name: "Rental Admin",
    username: "rental_test_admin",
    password: TEST_PASSWORD,
    role: "admin",
  });

  const customer = await User.create({
    name: "Customer User",
    email: "customer_test@example.com",
    password: TEST_PASSWORD,
    role: "customer",
  });

  adminToken = await loginUser({ username: "rental_test_admin", password: TEST_PASSWORD });
  customerToken = await loginUser({ email: "customer_test@example.com", password: TEST_PASSWORD });

  // 1. Create Rental Categories
  const bridalCat = await Category.create({
    name: "Bridal Sets",
    description: "Exquisite bridal sets for weddings",
    type: "rental",
    status: "Active",
  });
  bridalCatId = bridalCat._id.toString();

  const receptionCat = await Category.create({
    name: "Reception Sets",
    description: "Party wear reception jewellery",
    type: "rental",
    status: "Active",
  });
  receptionCatId = receptionCat._id.toString();

  const rentalChainsCat = await Category.create({
    name: "Chains",
    description: "Rental gold chains",
    type: "rental",
    status: "Active",
  });
  rentalChainsCatId = rentalChainsCat._id.toString();

  // 2. Create Purchase Product Category (same name 'Chains' to test name collision safety)
  const purchaseChainsCat = await Category.create({
    name: "Chains",
    description: "Purchase pure gold chains",
    type: "product",
    status: "Active",
  });
  purchaseChainsCatId = purchaseChainsCat._id.toString();

  // Empty rental category to test empty state
  const emptyRentalCat = await Category.create({
    name: "Crowns & Tiaras",
    description: "Rental tiaras",
    type: "rental",
    status: "Active",
  });

  // 3. Create Rental Products
  bridalItem1 = await Product.create({
    name: "Royal Heritage Bridal Set",
    description: "Handcrafted Kundan bridal set",
    price: 3500,
    category: bridalCatId,
    stock: 2,
    isRental: true,
    status: "Active",
  });

  bridalItem2 = await Product.create({
    name: "Emerald Grace Bridal Set",
    description: "Polki and emerald bridal collection",
    price: 4500,
    category: bridalCatId,
    stock: 1,
    isRental: true,
    status: "Active",
  });

  receptionItem = await Product.create({
    name: "Starlight Choker Reception Set",
    description: "Diamond finish cocktail choker",
    price: 2200,
    category: receptionCatId,
    stock: 3,
    isRental: true,
    status: "Active",
  });

  // 4. Create Ordinary Purchase Product
  purchaseItem1 = await Product.create({
    name: "18k Classic Gold Chain",
    description: "Solid 18k gold chain for everyday wear",
    price: 45000,
    category: purchaseChainsCatId,
    stock: 10,
    isRental: false,
    status: "Active",
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Rental Category Filtering, Complete Collection, & Data Isolation Tests", () => {
  test("Scenario 1: Explore Rentals fetches all rental products across all rental categories", async () => {
    // When Explore Rentals is clicked, frontend calls /api/products?isRental=true without category restriction
    const res = await request(app).get("/api/products?isRental=true");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(3);

    const names = res.body.map((p) => p.name);
    expect(names).toContain("Royal Heritage Bridal Set");
    expect(names).toContain("Emerald Grace Bridal Set");
    expect(names).toContain("Starlight Choker Reception Set");

    // Ordinary purchase products MUST NOT be included
    expect(names).not.toContain("18k Classic Gold Chain");

    // All returned items must have isRental: true
    for (const item of res.body) {
      expect(item.isRental).toBe(true);
    }
  });

  test("Scenario 2: Click a rental category (Bridal Sets) filters to only matching rental products", async () => {
    const res = await request(app).get(`/api/products?category=${bridalCatId}&isRental=true`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);

    const names = res.body.map((p) => p.name);
    expect(names).toContain("Royal Heritage Bridal Set");
    expect(names).toContain("Emerald Grace Bridal Set");
    expect(names).not.toContain("Starlight Choker Reception Set");
  });

  test("Scenario 3: Toggle / clear category filter restores all rental products (never ordinary products)", async () => {
    // When the category is toggled off, category filter is removed and /api/products?isRental=true is queried
    const res = await request(app).get("/api/products?isRental=true");

    expect(res.status).toBe(200);
    expect(res.body.length).toBe(3);

    const ordinaryLeak = res.body.some((p) => p.isRental !== true || p.name === "18k Classic Gold Chain");
    expect(ordinaryLeak).toBe(false);
  });

  test("Scenario 4: Switch to another category (Reception Sets) updates products immediately", async () => {
    const res = await request(app).get(`/api/products?category=${receptionCatId}&isRental=true`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(1);
    expect(res.body[0].name).toBe("Starlight Choker Reception Set");
  });

  test("Scenario 5: Category with no products returns empty array gracefully", async () => {
    const emptyCat = await Category.findOne({ name: "Crowns & Tiaras" });
    const res = await request(app).get(`/api/products?category=${emptyCat._id}&isRental=true`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(0);
  });

  test("Scenario 6: Ordinary product browsing never leaks rental products", async () => {
    // Default GET /api/products should only return purchase items
    const res = await request(app).get("/api/products");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const rentalLeak = res.body.some((p) => p.isRental === true);
    expect(rentalLeak).toBe(false);

    const names = res.body.map((p) => p.name);
    expect(names).toContain("18k Classic Gold Chain");
  });

  test("Scenario 7: Rental categories endpoint returns only rental categories", async () => {
    const res = await request(app).get("/api/rentals/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const names = res.body.map((c) => c.name);
    expect(names).toContain("Bridal Sets");
    expect(names).toContain("Reception Sets");
    expect(names).toContain("Chains"); // rental chains

    // Each category must have type === "rental"
    for (const c of res.body) {
      expect(c.type).toBe("rental");
    }
  });

  test("Scenario 8: Product categories endpoint does not leak rental categories", async () => {
    const res = await request(app).get("/api/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const names = res.body.map((c) => c.name);
    expect(names).not.toContain("Bridal Sets");
    expect(names).not.toContain("Reception Sets");
  });
});
