/**
 * tests/adminCoupons.test.js
 *
 * Automated integration tests for Admin Coupon Listing & Operations:
 * - GET /api/admin/coupons
 *
 * Requirements tested:
 * - Admin can retrieve all coupons -> 200 with { coupons: [...] }
 * - Superadmin can retrieve all coupons -> 200 with { coupons: [...] }
 * - Customer cannot retrieve all coupons -> 403 Forbidden
 * - Unauthenticated request -> 401 Unauthorized
 * - Empty coupon collection -> 200 with { coupons: [] }
 * - Multiple coupons are returned correctly with all schema fields
 * - Coupons are sorted newest first using createdAt DESC
 * - Existing coupon creation still works (POST /api/admin/coupons)
 * - Existing coupon update still works (PUT /api/admin/coupons/:id)
 * - Existing coupon deletion still works (DELETE /api/admin/coupons/:id)
 * - Existing coupon application/validation still works (POST /api/coupons/validate)
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Coupon = require("../models/Coupon");

let mongod;
const TEST_PASSWORD = "password123";

let adminToken, superadminToken, customerToken;
let coupon1Id, coupon2Id, coupon3Id;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-testing-only";
  process.env.JWT_EXPIRES_IN = "1d";

  // Create Superadmin, Admin, Customer
  await User.create({
    name: "Master SuperAdmin",
    username: "coupon_sa",
    password: TEST_PASSWORD,
    role: "superadmin",
  });

  await User.create({
    name: "Operations Admin",
    username: "coupon_admin",
    password: TEST_PASSWORD,
    role: "admin",
  });

  await User.create({
    name: "Shopper Customer",
    email: "coupon_shopper@example.com",
    phone: "9123456789",
    password: TEST_PASSWORD,
    role: "customer",
  });

  // Login tokens
  const saRes = await request(app).post("/api/auth/login").send({ username: "coupon_sa", password: TEST_PASSWORD });
  superadminToken = saRes.body.token;

  const adminRes = await request(app).post("/api/auth/login").send({ username: "coupon_admin", password: TEST_PASSWORD });
  adminToken = adminRes.body.token;

  const custRes = await request(app).post("/api/auth/login").send({ email: "coupon_shopper@example.com", password: TEST_PASSWORD });
  customerToken = custRes.body.token;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("Admin Coupon Listing (GET /api/admin/coupons)", () => {
  test("5. Empty coupon collection returns 200 with { coupons: [] }", async () => {
    // Ensure no coupons exist initially
    await Coupon.deleteMany({});

    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("coupons");
    expect(Array.isArray(res.body.coupons)).toBe(true);
    expect(res.body.coupons).toEqual([]);
  });

  test("4. Unauthenticated request returns 401", async () => {
    const res = await request(app).get("/api/admin/coupons");
    expect(res.status).toBe(401);
  });

  test("3. Customer cannot retrieve all coupons (403 Forbidden)", async () => {
    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(customerToken));

    expect(res.status).toBe(403);
  });

  test("1. Admin can retrieve all coupons -> 200", async () => {
    // Seed 3 coupons with distinct timestamps
    const c1 = await Coupon.create({
      code: "WELCOME10",
      discountType: "percentage",
      discountValue: 10,
      minOrderAmount: 1000,
      maxDiscount: 500,
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    coupon1Id = c1._id.toString();

    const c2 = await Coupon.create({
      code: "FESTIVE500",
      discountType: "fixed",
      discountValue: 500,
      minOrderAmount: 5000,
      createdAt: new Date("2026-01-02T10:00:00Z"),
    });
    coupon2Id = c2._id.toString();

    const c3 = await Coupon.create({
      code: "GOLD20",
      discountType: "percentage",
      discountValue: 20,
      minOrderAmount: 20000,
      maxDiscount: 4000,
      createdAt: new Date("2026-01-03T10:00:00Z"),
    });
    coupon3Id = c3._id.toString();

    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("coupons");
    expect(Array.isArray(res.body.coupons)).toBe(true);
    expect(res.body.coupons.length).toBe(3);
  });

  test("2. Superadmin can retrieve all coupons -> 200", async () => {
    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(superadminToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("coupons");
    expect(Array.isArray(res.body.coupons)).toBe(true);
    expect(res.body.coupons.length).toBe(3);
  });

  test("6. Multiple coupons are returned correctly with schema fields and no sensitive leaks", async () => {
    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const codes = res.body.coupons.map((c) => c.code);
    expect(codes).toContain("WELCOME10");
    expect(codes).toContain("FESTIVE500");
    expect(codes).toContain("GOLD20");

    const sample = res.body.coupons[0];
    expect(sample._id).toBeDefined();
    expect(sample.code).toBeDefined();
    expect(sample.discountType).toBeDefined();
    expect(sample.discountValue).toBeDefined();
    expect(sample.isActive).toBeDefined();

    // Security check: No password or JWT exposure in coupon responses
    const jsonStr = JSON.stringify(res.body);
    expect(jsonStr).not.toContain("password");
    expect(jsonStr).not.toContain("token");
  });

  test("7. Coupons are sorted newest first using createdAt DESC", async () => {
    const res = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const codes = res.body.coupons.map((c) => c.code);
    // Jan 3 (GOLD20) -> Jan 2 (FESTIVE500) -> Jan 1 (WELCOME10)
    expect(codes).toEqual(["GOLD20", "FESTIVE500", "WELCOME10"]);
  });

  test("8. Existing coupon creation still works (POST /api/admin/coupons)", async () => {
    const res = await request(app)
      .post("/api/admin/coupons")
      .set(authHeader(adminToken))
      .send({
        code: "SUMMER15",
        discountType: "percentage",
        discountValue: 15,
        minOrderAmount: 2500,
        maxDiscount: 1000,
      });

    expect(res.status).toBe(201);
    expect(res.body.coupon.code).toBe("SUMMER15");
    expect(res.body.coupon.discountValue).toBe(15);

    // Verify it appears in listing as the newest coupon
    const listRes = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));
    expect(listRes.body.coupons[0].code).toBe("SUMMER15");
    expect(listRes.body.coupons.length).toBe(4);
  });

  test("9. Existing coupon update still works (PUT /api/admin/coupons/:id)", async () => {
    const res = await request(app)
      .put(`/api/admin/coupons/${coupon1Id}`)
      .set(authHeader(adminToken))
      .send({
        discountValue: 12,
        minOrderAmount: 1500,
      });

    expect(res.status).toBe(200);
    expect(res.body.coupon.discountValue).toBe(12);
    expect(res.body.coupon.minOrderAmount).toBe(1500);

    const updated = await Coupon.findById(coupon1Id);
    expect(updated.discountValue).toBe(12);
  });

  test("10. Existing coupon deletion still works (DELETE /api/admin/coupons/:id)", async () => {
    const res = await request(app)
      .delete(`/api/admin/coupons/${coupon1Id}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted/i);

    const deleted = await Coupon.findById(coupon1Id);
    expect(deleted).toBeNull();

    // Verify listing now has 3 coupons
    const listRes = await request(app)
      .get("/api/admin/coupons")
      .set(authHeader(adminToken));
    expect(listRes.body.coupons.length).toBe(3);
  });

  test("11. Existing coupon validation still works (POST /api/coupons/validate)", async () => {
    const res = await request(app)
      .post("/api/coupons/validate")
      .set(authHeader(customerToken))
      .send({
        code: "GOLD20",
        orderAmount: 25000,
      });

    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
    expect(res.body.code).toBe("GOLD20");
    // 20% of 25000 is 5000, capped at maxDiscount 4000
    expect(res.body.discountAmount).toBe(4000);
  });
});
