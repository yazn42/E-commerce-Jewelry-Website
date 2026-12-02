/**
 * tests/appReviewModeration.test.js
 *
 * Verifies all 18 requirements for App Review approve/reject moderation:
 * 1. App Review defaults to Pending for newly created reviews.
 * 2. Existing App Reviews without status can be safely backfilled to Approved.
 * 3. Existing status values are not overwritten during backfill.
 * 4. GET /api/admin/app-reviews returns status.
 * 5. Admin can change App Review to Pending.
 * 6. Admin can change App Review to Approved.
 * 7. Admin can change App Review to Rejected.
 * 8. Superadmin follows the same permission behavior as Product Review status endpoint.
 * 9. Staff receives 403 on PATCH /api/admin/app-reviews/:id/status.
 * 10. Customer receives 403 on PATCH /api/admin/app-reviews/:id/status.
 * 11. Invalid status is rejected with 400.
 * 12. Non-existent App Review returns 404 (and invalid ID returns 400).
 * 13. Public/customer App Review listing returns Approved reviews only.
 * 14. Pending reviews do not appear publicly.
 * 15. Rejected reviews do not appear publicly.
 * 16. Existing Product Review status functionality still passes.
 * 17. Existing App Review listing functionality still passes.
 * 18. Existing App Review deletion/moderation permissions remain unchanged.
 */

const request = require("supertest");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { MongoMemoryServer } = require("mongodb-memory-server");

const app = require("../app");
const User = require("../models/User");
const AppReview = require("../models/AppReview");
const Review = require("../models/Review");
const Product = require("../models/Product");
const Category = require("../models/Category");
const { backfillAppReviewStatuses } = require("../controllers/appReviewController");

let mongod;
const PASSWORD = "Password123!";

let superadminToken, adminToken, staffToken, customerToken;
let superadminId, adminId, staffId, customerId;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const loginUser = async (credentials) => {
  const res = await request(app).post("/api/auth/login").send(credentials);
  return res.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-moderation-tests";
  process.env.JWT_EXPIRES_IN = "1d";

  const sa = await User.create({
    name: "Super Admin",
    username: "superadmin_mod",
    email: "superadmin_mod@example.com",
    password: PASSWORD,
    role: "superadmin",
  });
  superadminId = sa._id.toString();

  const adm = await User.create({
    name: "Admin User",
    username: "admin_mod",
    email: "admin_mod@example.com",
    password: PASSWORD,
    role: "admin",
  });
  adminId = adm._id.toString();

  const stf = await User.create({
    name: "Staff User",
    username: "staff_mod",
    email: "staff_mod@example.com",
    password: PASSWORD,
    role: "staff",
  });
  staffId = stf._id.toString();

  const cust = await User.create({
    name: "Customer User",
    username: "customer_mod",
    email: "customer_mod@example.com",
    password: PASSWORD,
    role: "customer",
  });
  customerId = cust._id.toString();

  superadminToken = await loginUser({ username: "superadmin_mod", password: PASSWORD });
  adminToken = await loginUser({ username: "admin_mod", password: PASSWORD });
  staffToken = await loginUser({ username: "staff_mod", password: PASSWORD });
  customerToken = await loginUser({ email: "customer_mod@example.com", password: PASSWORD });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Requirement 1: App Review defaults to Pending for newly created reviews", () => {
  it("defaults status to Pending when created via POST /api/app-reviews", async () => {
    const res = await request(app)
      .post("/api/app-reviews")
      .set(authHeader(customerToken))
      .send({ rating: 5, comment: "Fantastic mobile experience!" });

    expect(res.status).toBe(201);
    expect(res.body.review).toBeDefined();
    expect(res.body.review.status).toBe("Pending");

    const saved = await AppReview.findById(res.body.review._id);
    expect(saved.status).toBe("Pending");
  });
});

describe("Requirements 2 & 3: Backfill functionality", () => {
  it("safely backfills existing App Reviews without status to Approved", async () => {
    // Insert raw document without status field to simulate legacy data
    const rawLegacyDoc = await AppReview.collection.insertOne({
      customerId: new mongoose.Types.ObjectId(customerId),
      rating: 4,
      comment: "Legacy review without status field",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const legacyId = rawLegacyDoc.insertedId;

    const before = await AppReview.collection.findOne({ _id: legacyId });
    expect(before.status).toBeUndefined();

    // Run idempotent backfill
    const result = await backfillAppReviewStatuses();
    expect(result.modifiedCount).toBeGreaterThanOrEqual(1);

    const after = await AppReview.collection.findOne({ _id: legacyId });
    expect(after.status).toBe("Approved");
  });

  it("does not overwrite existing status values during backfill", async () => {
    const pendingDoc = await AppReview.create({
      customerId,
      rating: 3,
      comment: "Keep as pending",
      status: "Pending",
    });
    const rejectedDoc = await AppReview.create({
      customerId,
      rating: 1,
      comment: "Keep as rejected",
      status: "Rejected",
    });
    const approvedDoc = await AppReview.create({
      customerId,
      rating: 5,
      comment: "Keep as approved",
      status: "Approved",
    });

    // Re-run backfill
    await backfillAppReviewStatuses();

    const pendingCheck = await AppReview.findById(pendingDoc._id);
    expect(pendingCheck.status).toBe("Pending");

    const rejectedCheck = await AppReview.findById(rejectedDoc._id);
    expect(rejectedCheck.status).toBe("Rejected");

    const approvedCheck = await AppReview.findById(approvedDoc._id);
    expect(approvedCheck.status).toBe("Approved");
  });
});

describe("Requirement 4: GET /api/admin/app-reviews returns status", () => {
  it("includes status on every review returned to admin", async () => {
    const res = await request(app)
      .get("/api/admin/app-reviews")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.reviews)).toBe(true);
    expect(res.body.reviews.length).toBeGreaterThan(0);
    for (const r of res.body.reviews) {
      expect(["Pending", "Approved", "Rejected"]).toContain(r.status);
    }
  });
});

describe("Requirements 5, 6, 7: Admin can change App Review status", () => {
  let targetReviewId;

  beforeEach(async () => {
    const review = await AppReview.create({
      customerId,
      rating: 4,
      comment: "Review for status updates",
      status: "Pending",
    });
    targetReviewId = review._id.toString();
  });

  it("5 — Admin can change App Review to Pending", async () => {
    // First set to Approved
    await request(app)
      .patch(`/api/admin/app-reviews/${targetReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    // Then change back to Pending
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${targetReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending" });

    expect(res.status).toBe(200);
    expect(res.body.review).toBeDefined();
    expect(res.body.review.status).toBe("Pending");
  });

  it("6 — Admin can change App Review to Approved", async () => {
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${targetReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);
    expect(res.body.review).toBeDefined();
    expect(res.body.review.status).toBe("Approved");
  });

  it("7 — Admin can change App Review to Rejected", async () => {
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${targetReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Rejected" });

    expect(res.status).toBe(200);
    expect(res.body.review).toBeDefined();
    expect(res.body.review.status).toBe("Rejected");
  });
});

describe("Requirement 8: Superadmin follows same permission behavior", () => {
  it("allows superadmin to update App Review status", async () => {
    const review = await AppReview.create({
      customerId,
      rating: 5,
      comment: "Superadmin status update test",
      status: "Pending",
    });

    const res = await request(app)
      .patch(`/api/admin/app-reviews/${review._id}/status`)
      .set(authHeader(superadminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);
    expect(res.body.review.status).toBe("Approved");
  });
});

describe("Requirements 9 & 10: Staff and Customer RBAC restrictions", () => {
  let reviewId;

  beforeAll(async () => {
    const r = await AppReview.create({
      customerId,
      rating: 4,
      comment: "RBAC check review",
      status: "Pending",
    });
    reviewId = r._id.toString();
  });

  it("9 — Staff receives 403 on PATCH /api/admin/app-reviews/:id/status", async () => {
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${reviewId}/status`)
      .set(authHeader(staffToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(403);
  });

  it("10 — Customer receives 403 on PATCH /api/admin/app-reviews/:id/status", async () => {
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${reviewId}/status`)
      .set(authHeader(customerToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(403);
  });

  it("Unauthenticated request receives 401", async () => {
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${reviewId}/status`)
      .send({ status: "Approved" });

    expect(res.status).toBe(401);
  });
});

describe("Requirements 11 & 12: Validation and error handling", () => {
  let reviewId;

  beforeAll(async () => {
    const r = await AppReview.create({
      customerId,
      rating: 4,
      comment: "Validation review",
      status: "Pending",
    });
    reviewId = r._id.toString();
  });

  it("11 — Invalid status values are rejected with 400", async () => {
    const invalidValues = ["InvalidStatus", "approved", "PENDING", "", 123, null];

    for (const val of invalidValues) {
      const res = await request(app)
        .patch(`/api/admin/app-reviews/${reviewId}/status`)
        .set(authHeader(adminToken))
        .send({ status: val });

      expect(res.status).toBe(400);
    }
  });

  it("12 — Non-existent App Review ID returns 404", async () => {
    const nonExistentId = new mongoose.Types.ObjectId().toString();
    const res = await request(app)
      .patch(`/api/admin/app-reviews/${nonExistentId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(404);
  });

  it("Invalid ObjectId format returns 400", async () => {
    const res = await request(app)
      .patch("/api/admin/app-reviews/invalid-id-format/status")
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(400);
  });
});

describe("Requirements 13, 14, 15: Public listing filters by Approved only", () => {
  let approvedId, pendingId, rejectedId;

  beforeAll(async () => {
    // Clear existing for clean public listing assert
    await AppReview.deleteMany({});

    const app1 = await AppReview.create({ customerId, rating: 5, comment: "I love it!", status: "Approved" });
    const app2 = await AppReview.create({ customerId, rating: 4, comment: "Waiting...", status: "Pending" });
    const app3 = await AppReview.create({ customerId, rating: 1, comment: "Hate it!", status: "Rejected" });

    approvedId = app1._id.toString();
    pendingId = app2._id.toString();
    rejectedId = app3._id.toString();
  });

  it("13 — Public listing returns Approved reviews only", async () => {
    const res = await request(app).get("/api/app-reviews");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.reviews)).toBe(true);
    expect(res.body.reviews.length).toBe(1);
    expect(res.body.reviews[0]._id).toBe(approvedId);
    expect(res.body.reviews[0].status).toBe("Approved");
  });

  it("14 — Pending reviews do not appear publicly", async () => {
    const res = await request(app).get("/api/app-reviews");

    const ids = res.body.reviews.map((r) => r._id);
    expect(ids).not.toContain(pendingId);
  });

  it("15 — Rejected reviews do not appear publicly", async () => {
    const res = await request(app).get("/api/app-reviews");

    const ids = res.body.reviews.map((r) => r._id);
    expect(ids).not.toContain(rejectedId);
  });
});

describe("Requirement 16: Existing Product Review status functionality still passes", () => {
  let productReviewId;

  beforeAll(async () => {
    const category = await Category.create({ name: "Rings Mod Test" });
    const product = await Product.create({
      name: "Ring Mod Test",
      category: category._id,
      price: 1500,
      image: "http://example.com/ring.jpg",
      stock: 10,
    });

    const review = await Review.create({
      productId: product._id,
      customerId,
      rating: 5,
      comment: "Nice ring",
      status: "Pending",
    });
    productReviewId = review._id.toString();
  });

  it("admin can update product review status", async () => {
    const res = await request(app)
      .patch(`/api/admin/reviews/${productReviewId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);
    expect(res.body.review.status).toBe("Approved");
  });
});

describe("Requirement 17: Existing App Review listing functionality still passes", () => {
  it("staff can list all app reviews including Pending/Rejected", async () => {
    const res = await request(app)
      .get("/api/admin/app-reviews")
      .set(authHeader(staffToken));

    expect(res.status).toBe(200);
    expect(res.body.reviews.length).toBe(3); // approved, pending, rejected from previous block
  });

  it("admin can list all app reviews including Pending/Rejected", async () => {
    const res = await request(app)
      .get("/api/admin/app-reviews")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.reviews.length).toBe(3);
  });

  it("admin can optionally filter by status", async () => {
    const res = await request(app)
      .get("/api/admin/app-reviews?status=Pending")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.reviews.every((r) => r.status === "Pending")).toBe(true);
  });
});

describe("Requirement 18: Existing App Review deletion permissions remain unchanged", () => {
  it("staff receives 403 on DELETE /api/admin/app-reviews/:id", async () => {
    const review = await AppReview.create({
      customerId,
      rating: 3,
      comment: "To test delete permission",
      status: "Approved",
    });

    const res = await request(app)
      .delete(`/api/admin/app-reviews/${review._id}`)
      .set(authHeader(staffToken));

    expect(res.status).toBe(403);
  });

  it("customer receives 403 on DELETE /api/admin/app-reviews/:id", async () => {
    const review = await AppReview.create({
      customerId,
      rating: 3,
      comment: "To test delete customer",
      status: "Approved",
    });

    const res = await request(app)
      .delete(`/api/admin/app-reviews/${review._id}`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(403);
  });

  it("admin can delete app review", async () => {
    const review = await AppReview.create({
      customerId,
      rating: 3,
      comment: "Admin delete test",
      status: "Approved",
    });

    const res = await request(app)
      .delete(`/api/admin/app-reviews/${review._id}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("App review deleted successfully");
  });
});
