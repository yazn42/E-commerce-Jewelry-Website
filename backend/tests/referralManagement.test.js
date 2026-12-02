const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Referral = require("../models/Referral");
const ReferralSettings = require("../models/ReferralSettings");
const Order = require("../models/Order");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Cart = require("../models/Cart");
const CartItem = require("../models/CartItem");
const Coupon = require("../models/Coupon");
const { executeOrderCancellation, recoverIncompleteCancellations } = require("../utils/cancellationHelper");

let mongod;
const BASE_PASSWORD = "password123";
let superadminToken, adminToken, staffToken, customerToken;
let referrerUser, referredUser, staffUser, adminUser, superadminUser;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const loginUser = async (credentials) => {
  const res = await request(app).post("/api/auth/login").send(credentials);
  return res.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-referral-jwt-secret";
  process.env.JWT_EXPIRES_IN = "1d";
  process.env.NODE_ENV = "test";

  // Create users
  superadminUser = await User.create({ name: "SuperAdmin Ref", username: "sa_ref", password: BASE_PASSWORD, role: "superadmin" });
  adminUser = await User.create({ name: "Admin Ref", username: "admin_ref", password: BASE_PASSWORD, role: "admin" });
  staffUser = await User.create({ name: "Staff Ref", username: "staff_ref", password: BASE_PASSWORD, role: "staff" });
  referrerUser = await User.create({ name: "Referrer Cust", email: "referrer@example.com", password: BASE_PASSWORD, role: "customer", rewardPoints: 0 });
  referredUser = await User.create({ name: "Referred Cust", email: "referred@example.com", password: BASE_PASSWORD, role: "customer" });

  superadminToken = await loginUser({ username: "sa_ref", password: BASE_PASSWORD });
  adminToken = await loginUser({ username: "admin_ref", password: BASE_PASSWORD });
  staffToken = await loginUser({ username: "staff_ref", password: BASE_PASSWORD });
  customerToken = await loginUser({ email: "referrer@example.com", password: BASE_PASSWORD });

  // Ensure default referral settings with 100 points
  await ReferralSettings.findOneAndUpdate(
    { key: "default" },
    { $set: { enabled: true, referrerRewardPoints: 100 }, $setOnInsert: { key: "default" } },
    { upsert: true, new: true }
  );
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("Referral Management: Status and Notes", () => {
  let testReferral;

  beforeEach(async () => {
    testReferral = await Referral.create({
      referrerId: referrerUser._id,
      referredId: (await User.create({ name: "Temp User " + Date.now(), email: `temp_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" }))._id,
      referralCode: referrerUser.referralCode,
      status: "Pending",
    });
  });

  test("1. Admin changes Pending to Completed successfully", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Approved by admin" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Completed");
    expect(res.body.referral.note).toBe("Approved by admin");
  });

  test("2. Admin changes status to Pending when allowed (with note)", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending", note: "Pending further verification" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Pending");
    expect(res.body.referral.note).toBe("Pending further verification");
  });

  test("3. Invalid statuses are rejected (400)", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "UnknownStatus" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid status/i);
  });

  test("4. Invalid referral IDs are handled correctly (400)", async () => {
    const res = await request(app)
      .patch("/api/admin/referrals/invalid-id-123/status")
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid referral id/i);
  });

  test("5. Nonexistent referral IDs are handled correctly (404)", async () => {
    const nonExistentId = new mongoose.Types.ObjectId();
    const res = await request(app)
      .patch(`/api/admin/referrals/${nonExistentId}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/referral not found/i);
  });

  test("6. Notes are saved and returned by the list endpoint", async () => {
    await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending", note: "Administrative inspection note" });

    const listRes = await request(app)
      .get("/api/admin/referrals")
      .set(authHeader(adminToken));

    expect(listRes.status).toBe(200);
    const found = listRes.body.referrals.find((r) => r._id === testReferral._id.toString());
    expect(found).toBeDefined();
    expect(found.note).toBe("Administrative inspection note");
  });

  test("7. Saved notes remain available after fetching the referral again", async () => {
    await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending", note: "Persistent note value" });

    const getRes = await request(app)
      .get(`/api/admin/referrals/${testReferral._id}`)
      .set(authHeader(adminToken));

    expect(getRes.status).toBe(200);
    expect(getRes.body.referral.note).toBe("Persistent note value");
  });

  test("8. Staff cannot modify referral status or notes (403)", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(staffToken))
      .send({ status: "Completed", note: "Staff trying to modify" });

    expect(res.status).toBe(403);
  });

  test("9. Customers cannot modify referral status or notes (403)", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .set(authHeader(customerToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(403);
  });

  test("10. Unauthenticated requests are rejected (401)", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${testReferral._id}/status`)
      .send({ status: "Completed" });

    expect(res.status).toBe(401);
  });
});

describe("Referral Management: Reward Accounting", () => {
  let accountingReferral;
  let testReferrer;

  beforeEach(async () => {
    testReferrer = await User.create({
      name: "Acct Referrer " + Date.now(),
      email: `acct_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 50,
    });

    const testReferred = await User.create({
      name: "Acct Referred " + Date.now(),
      email: `acct_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });

    accountingReferral = await Referral.create({
      referrerId: testReferrer._id,
      referredId: testReferred._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });
  });

  test("11. Completing an eligible referral awards the configured points", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Completed");
    expect(res.body.referral.referrerRewardPoints).toBe(100);

    const updatedUser = await User.findById(testReferrer._id);
    expect(updatedUser.rewardPoints).toBe(150); // initial 50 + 100 awarded
  });

  test("12. Repeating the Completed request does not award points again", async () => {
    // First completion
    await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    // Second completion
    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Second try note" });

    expect(res.status).toBe(200);
    expect(res.body.referral.note).toBe("Second try note");

    const updatedUser = await User.findById(testReferrer._id);
    expect(updatedUser.rewardPoints).toBe(150); // still 150, NOT 250
  });

  test("13. Completing a referral already rewarded by the automatic order flow does not award points again", async () => {
    // Simulate automatic order confirmation awarding points
    const dummyOrder = await Order.create({
      userId: accountingReferral.referredId,
      totalAmount: 1000,
      referralId: accountingReferral._id,
      orderStatus: "Order Placed",
      shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
    });

    accountingReferral.firstOrderId = dummyOrder._id;
    await accountingReferral.save();

    // Transition order to Confirmed via admin
    const confirmRes = await request(app)
      .put(`/api/admin/orders/${dummyOrder._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });
    expect(confirmRes.status).toBe(200);

    // Verify referral was completed automatically
    const refAfterOrder = await Referral.findById(accountingReferral._id);
    expect(refAfterOrder.status).toBe("Completed");
    expect(refAfterOrder.rewardGivenAt).toBeTruthy();

    const userAfterOrder = await User.findById(testReferrer._id);
    expect(userAfterOrder.rewardPoints).toBe(150);

    // Now admin tries to manually complete it
    const manualRes = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });
    expect(manualRes.status).toBe(200);

    const userAfterManual = await User.findById(testReferrer._id);
    expect(userAfterManual.rewardPoints).toBe(150); // no double reward
  });

  test("14. Concurrent completion attempts cannot double-credit points", async () => {
    // Fire two requests concurrently
    const [res1, res2] = await Promise.all([
      request(app)
        .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
        .set(authHeader(adminToken))
        .send({ status: "Completed" }),
      request(app)
        .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
        .set(authHeader(adminToken))
        .send({ status: "Completed" }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const userFinal = await User.findById(testReferrer._id);
    expect(userFinal.rewardPoints).toBe(150); // credited exactly once (50 + 100)
  });

  test("15. An ineligible referral (Cancelled) cannot receive a reward", async () => {
    accountingReferral.status = "Cancelled";
    await accountingReferral.save();

    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cancelled/i);

    const user = await User.findById(testReferrer._id);
    expect(user.rewardPoints).toBe(50); // unchanged
  });

  test("16. A rewarded referral cannot be reverted to Pending", async () => {
    // Complete it first
    await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    // Try reverting to Pending
    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot revert/i);

    const user = await User.findById(testReferrer._id);
    expect(user.rewardPoints).toBe(150); // points NOT silently clawed back
  });

  test("17. Superadmin can also complete referrals and award points", async () => {
    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(superadminToken))
      .send({ status: "Completed", note: "Approved by superadmin" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Completed");
    expect(res.body.referral.note).toBe("Approved by superadmin");
  });

  test("18. Existing automatic first-order-confirmed referral behavior still works", async () => {
    const newCust = await User.create({ name: "Order Cust", email: `ord_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const newRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: newCust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const ord = await Order.create({
      userId: newCust._id,
      totalAmount: 1500,
      referralId: newRef._id,
      orderStatus: "Order Placed",
      shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
    });

    newRef.firstOrderId = ord._id;
    await newRef.save();

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    const res = await request(app)
      .put(`/api/admin/orders/${ord._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    expect(res.status).toBe(200);

    const refUpdated = await Referral.findById(newRef._id);
    expect(refUpdated.status).toBe("Completed");
    expect(refUpdated.rewardGivenAt).toBeTruthy();

    const userUpdated = await User.findById(testReferrer._id);
    expect(userUpdated.rewardPoints).toBe(initialPts + 100);
  });

  test("19. Referrer and referred-user identities remain present in the list", async () => {
    const res = await request(app)
      .get("/api/admin/referrals")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const item = res.body.referrals.find((r) => r._id === accountingReferral._id.toString());
    expect(item).toBeDefined();
    expect(item.referrerId).toBeDefined();
    expect(item.referrerId.name).toBe(testReferrer.name);
    expect(item.referrerId.email).toBe(testReferrer.email);
    expect(item.referredId).toBeDefined();
    expect(item.referredId.name).toBeDefined();
    expect(item.referredId.email).toBeDefined();
  });

  test("20. No password hashes or authentication secrets are exposed in referral responses", async () => {
    const res = await request(app)
      .get("/api/admin/referrals")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const jsonStr = JSON.stringify(res.body);
    expect(jsonStr).not.toMatch(/password/i);
    expect(jsonStr).not.toMatch(/tokenVersion/i);
    expect(jsonStr).not.toMatch(/resetPassword/i);
  });

  test("21. Partial failure during user balance update compensates referral back to Pending", async () => {
    // Spy on User.findByIdAndUpdate to simulate a database failure during user balance update
    const findByIdAndUpdateSpy = jest.spyOn(User, "findByIdAndUpdate").mockImplementationOnce(() => {
      throw new Error("Simulated database failure during user points crediting");
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    // Expect server to return error
    expect(res.status).toBe(500);

    // Verify compensation: Referral must be restored to Pending, rewardGivenAt must be null
    const refAfterFail = await Referral.findById(accountingReferral._id);
    expect(refAfterFail.status).toBe("Pending");
    expect(refAfterFail.rewardGivenAt).toBeNull();
    expect(refAfterFail.referrerRewardPoints).toBe(0);

    // User must NOT have received points
    const userAfterFail = await User.findById(testReferrer._id);
    expect(userAfterFail.rewardPoints).toBe(50);

    findByIdAndUpdateSpy.mockRestore();
  });

  test("22. Retrying after partial failure succeeds and awards points exactly once", async () => {
    // 1. First attempt fails due to simulated DB failure
    const findByIdAndUpdateSpy = jest.spyOn(User, "findByIdAndUpdate").mockImplementationOnce(() => {
      throw new Error("Temporary DB failure");
    });

    const failRes = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });
    expect(failRes.status).toBe(500);
    findByIdAndUpdateSpy.mockRestore();

    // 2. Retry attempt succeeds
    const retryRes = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Retried and succeeded" });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.referral.status).toBe("Completed");
    expect(retryRes.body.referral.note).toBe("Retried and succeeded");

    // Points credited exactly once
    const userFinal = await User.findById(testReferrer._id);
    expect(userFinal.rewardPoints).toBe(150); // initial 50 + 100
  });

  test("23. Notification failure does not abort or revert a successful reward", async () => {
    const notifHelper = require("../utils/notificationHelper");
    const notifSpy = jest.spyOn(notifHelper, "createNotification").mockImplementationOnce(() => {
      throw new Error("Simulated push notification service failure");
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Notification failed but reward intact" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Completed");

    const ref = await Referral.findById(accountingReferral._id);
    expect(ref.status).toBe("Completed");
    expect(ref.rewardGivenAt).toBeTruthy();

    const user = await User.findById(testReferrer._id);
    expect(user.rewardPoints).toBe(150);

    notifSpy.mockRestore();
  });

  test("24. Historical Completed referral without rewardGivenAt is not automatically credited on update", async () => {
    // Create a historical Completed referral with rewardGivenAt = null
    const histCust = await User.create({ name: "Hist Cust", email: `hist_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const histRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: histCust._id,
      referralCode: testReferrer.referralCode,
      status: "Completed",
      referrerRewardPoints: 0,
      rewardGivenAt: null,
      note: "Old record",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    const res = await request(app)
      .patch(`/api/admin/referrals/${histRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Updated historical note" });

    expect(res.status).toBe(200);
    expect(res.body.referral.note).toBe("Updated historical note");

    // Crucial: Points must NOT have been automatically credited
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);
  });

  test("25. Automatic reward is NOT granted if order does not match referral firstOrderId", async () => {
    const cust = await User.create({ name: "Mismatch Cust", email: `mismatch_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const otherOrder = await Order.create({
      userId: cust._id,
      totalAmount: 1200,
      orderStatus: "Order Placed",
      shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
    });

    const mismatchRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
      firstOrderId: otherOrder._id, // Designated first order is otherOrder
    });

    // Unrelated order has referralId pointing to mismatchRef
    const unrelatedOrder = await Order.create({
      userId: cust._id,
      totalAmount: 2000,
      referralId: mismatchRef._id,
      orderStatus: "Order Placed",
      shippingAddress: { street: "2 St", city: "C", state: "S", pincode: "111111" },
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Confirm unrelated order
    const res = await request(app)
      .put(`/api/admin/orders/${unrelatedOrder._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    expect(res.status).toBe(200);

    // Referral must remain Pending because orderId does not match firstOrderId
    const refAfter = await Referral.findById(mismatchRef._id);
    expect(refAfter.status).toBe("Pending");
    expect(refAfter.rewardGivenAt).toBeNull();

    // Referrer must NOT have received points
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);
  });

  test("26. Automatic reward is NOT granted if referral is missing firstOrderId", async () => {
    const cust = await User.create({ name: "NoFirstOrd Cust", email: `nofirst_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const noFirstRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
      firstOrderId: null, // No first order registered
    });

    const ord = await Order.create({
      userId: cust._id,
      totalAmount: 2500,
      referralId: noFirstRef._id,
      orderStatus: "Order Placed",
      shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Confirm order
    const res = await request(app)
      .put(`/api/admin/orders/${ord._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    expect(res.status).toBe(200);

    // Referral must remain Pending because firstOrderId is missing
    const refAfter = await Referral.findById(noFirstRef._id);
    expect(refAfter.status).toBe("Pending");
    expect(refAfter.rewardGivenAt).toBeNull();

    // Referrer must NOT have received points
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);
  });

  test("27. Manual admin completion works without expectedOrderId", async () => {
    const cust = await User.create({ name: "Manual Cust", email: `manual_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const manualRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
      firstOrderId: null,
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Admin manually completes referral via PATCH /api/admin/referrals/:id/status
    const res = await request(app)
      .patch(`/api/admin/referrals/${manualRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Manual override by admin" });

    expect(res.status).toBe(200);
    expect(res.body.referral.status).toBe("Completed");

    const refAfter = await Referral.findById(manualRef._id);
    expect(refAfter.status).toBe("Completed");
    expect(refAfter.rewardGivenAt).toBeTruthy();

    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts + 100);
  });

  test("28. Missing referrer account is rejected and does not update referral or points", async () => {
    const cust = await User.create({ name: "Ghost Cust", email: `ghost_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const fakeReferrerId = new mongoose.Types.ObjectId();
    const orphanRef = await Referral.create({
      referrerId: fakeReferrerId,
      referredId: cust._id,
      referralCode: "NONEXISTENT",
      status: "Pending",
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${orphanRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/referrer.*not found/i);

    const refAfter = await Referral.findById(orphanRef._id);
    expect(refAfter.status).toBe("Pending");
    expect(refAfter.rewardGivenAt).toBeNull();
  });

  test("29. Database failure before referral update leaves referral and user points unchanged", async () => {
    const cust = await User.create({ name: "Fail Cust", email: `fail_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const failRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    const findOneAndUpdateSpy = jest.spyOn(Referral, "findOneAndUpdate").mockImplementationOnce(() => {
      throw new Error("Simulated DB error during referral findOneAndUpdate");
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${failRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(res.status).toBe(500);
    findOneAndUpdateSpy.mockRestore();

    const refAfter = await Referral.findById(failRef._id);
    expect(refAfter.status).toBe("Pending");
    expect(refAfter.rewardGivenAt).toBeNull();

    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);
  });

  test("30. Invalid administrative note types and oversized notes are rejected", async () => {
    // Non-string note
    const nonStringRes = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending", note: 12345 });
    expect(nonStringRes.status).toBe(400);
    expect(nonStringRes.body.message).toMatch(/note must be a string/i);

    // Note exceeding 1000 characters
    const longNoteRes = await request(app)
      .patch(`/api/admin/referrals/${accountingReferral._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Pending", note: "a".repeat(1001) });
    expect(longNoteRes.status).toBe(400);
    expect(longNoteRes.body.message).toMatch(/cannot exceed 1000 characters/i);
  });

  test("31. Standalone compensation claws back credited points if failure occurs after user points update", async () => {
    const cust = await User.create({ name: "Comp Cust", email: `comp_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const compRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    const origUserUpdate = User.findByIdAndUpdate.bind(User);
    let pointsCreditedInDb = false;

    const userSpy = jest.spyOn(User, "findByIdAndUpdate").mockImplementation(async (...args) => {
      const res = await origUserUpdate(...args);
      // Only throw after the credit call has successfully updated MongoDB
      if (args[1]?.$inc?.rewardPoints > 0 && !pointsCreditedInDb) {
        pointsCreditedInDb = true;
        // Verify points were indeed incremented in MongoDB before the crash
        const userMidFlight = await User.findById(testReferrer._id);
        expect(userMidFlight.rewardPoints).toBe(initialPts + 100);
        throw new Error("Simulated post-credit failure to trigger compensation");
      }
      return res;
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${compRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    userSpy.mockRestore();

    expect(res.status).toBe(500);

    // Verify compensation: Referral must be restored to Pending
    const refAfter = await Referral.findById(compRef._id);
    expect(refAfter.status).toBe("Pending");
    expect(refAfter.rewardGivenAt).toBeNull();
    expect(refAfter.referrerRewardPoints).toBe(0);

    // Critical: Referrer points must NOT remain credited (no phantom reward points)
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);

    // Retry should succeed cleanly and credit points exactly once
    const retryRes = await request(app)
      .patch(`/api/admin/referrals/${compRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Retried after compensation" });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.referral.status).toBe("Completed");

    const userFinal = await User.findById(testReferrer._id);
    expect(userFinal.rewardPoints).toBe(initialPts + 100);
  });

  test("32. Concurrent compensation of Referral A never claws back points credited by Referral B for the same referrer", async () => {
    // Both referrals belong to the same referrer
    const custA = await User.create({ name: "Cust A", email: `a_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const custB = await User.create({ name: "Cust B", email: `b_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });

    const refA = await Referral.create({
      referrerId: testReferrer._id,
      referredId: custA._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const refB = await Referral.create({
      referrerId: testReferrer._id,
      referredId: custB._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // First, complete Referral B successfully -> Referrer gets +100 points
    const resB = await request(app)
      .patch(`/api/admin/referrals/${refB._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(resB.status).toBe(200);
    const userAfterB = await User.findById(testReferrer._id);
    expect(userAfterB.rewardPoints).toBe(initialPts + 100);

    // Now, Referral A attempts to complete but fails after its points write, triggering compensation
    const origUserUpdate = User.findByIdAndUpdate.bind(User);
    let refACredited = false;
    const userSpy = jest.spyOn(User, "findByIdAndUpdate").mockImplementation(async (...args) => {
      const res = await origUserUpdate(...args);
      // If this is Referral A's credit write
      if (args[0]?.equals(testReferrer._id) && args[1]?.$inc?.rewardPoints > 0 && !refACredited) {
        refACredited = true;
        // At this moment, both Referral B (100) and Referral A (100) are credited -> 200 points total
        const midUser = await User.findById(testReferrer._id);
        expect(midUser.rewardPoints).toBe(initialPts + 200);
        throw new Error("Simulated failure for Referral A after user balance update");
      }
      return res;
    });

    const resA = await request(app)
      .patch(`/api/admin/referrals/${refA._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    userSpy.mockRestore();

    expect(resA.status).toBe(500);

    // CRITICAL ASSERTION: Referral A's compensation must ONLY reverse Referral A's 100 points!
    // It must NEVER touch Referral B's 100 points!
    const userAfterComp = await User.findById(testReferrer._id);
    expect(userAfterComp.rewardPoints).toBe(initialPts + 100);

    // Referral B remains Completed
    const refBAfter = await Referral.findById(refB._id);
    expect(refBAfter.status).toBe("Completed");
    expect(refBAfter.rewardGivenAt).toBeTruthy();

    // Referral A is restored to Pending
    const refAAfter = await Referral.findById(refA._id);
    expect(refAAfter.status).toBe("Pending");
    expect(refAAfter.rewardGivenAt).toBeNull();

    // Retrying Referral A succeeds and adds its points cleanly
    const retryResA = await request(app)
      .patch(`/api/admin/referrals/${refA._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Retried Referral A" });

    expect(retryResA.status).toBe(200);
    const userFinal = await User.findById(testReferrer._id);
    expect(userFinal.rewardPoints).toBe(initialPts + 200); // 100 from B + 100 from A
  });

  test("33. Scenario 1: Crash before user credit recovers on retry and credits points exactly once", async () => {
    const cust = await User.create({ name: "CrashCust1", email: `crash1_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    // Simulate a referral that reached Completed + rewardGivenAt, but server crashed before user was credited
    const crashedRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Completed",
      rewardGivenAt: new Date(),
      referrerRewardPoints: 100,
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Verify referrer has NOT been credited yet
    const beforeUser = await User.findById(testReferrer._id);
    expect(beforeUser.rewardPoints).toBe(initialPts);

    // Application restarts and same reward request is retried:
    const retryRes = await request(app)
      .patch(`/api/admin/referrals/${crashedRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Recovering from crash" });

    expect(retryRes.status).toBe(200);

    // Points must have been safely credited!
    const afterUser = await User.findById(testReferrer._id);
    expect(afterUser.rewardPoints).toBe(initialPts + 100);

    // Second retry must NOT credit again (idempotent)
    const secondRetry = await request(app)
      .patch(`/api/admin/referrals/${crashedRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(secondRetry.status).toBe(200);
    expect(secondRetry.body.message).toMatch(/already completed/i);

    const finalUser = await User.findById(testReferrer._id);
    expect(finalUser.rewardPoints).toBe(initialPts + 100); // Still 100, NOT 200
  });

  test("34. Scenario 2: Crash during compensation recovers on retry and credits points exactly once", async () => {
    const cust = await User.create({ name: "CrashCust2", email: `crash2_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    // Referral was Completed + rewardGivenAt, compensation clawed back points, then crash happened before referral status set to Pending
    const compCrashRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Completed",
      rewardGivenAt: new Date(),
      referrerRewardPoints: 100,
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Retry must detect missing user credit and recover cleanly
    const retryRes = await request(app)
      .patch(`/api/admin/referrals/${compCrashRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed", note: "Recovering compensation crash" });

    expect(retryRes.status).toBe(200);

    const afterUser = await User.findById(testReferrer._id);
    expect(afterUser.rewardPoints).toBe(initialPts + 100);

    // Subsequent retry does not double credit
    const secondRetry = await request(app)
      .patch(`/api/admin/referrals/${compCrashRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(secondRetry.status).toBe(200);
    expect(secondRetry.body.message).toMatch(/already completed/i);

    const finalUser = await User.findById(testReferrer._id);
    expect(finalUser.rewardPoints).toBe(initialPts + 100);
  });

  test("35. Scenario 4: Uncertain database write result cannot produce duplicate rewards on retry", async () => {
    const cust = await User.create({ name: "UncertainCust", email: `unc_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const uncRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Complete referral normally (simulating successful database write)
    const firstRes = await request(app)
      .patch(`/api/admin/referrals/${uncRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(firstRes.status).toBe(200);
    expect((await User.findById(testReferrer._id)).rewardPoints).toBe(initialPts + 100);

    // Client received a timeout or assumed connection drop and retries the exact same request
    const retryRes = await request(app)
      .patch(`/api/admin/referrals/${uncRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.message).toMatch(/already completed/i);

    // Crucial: No duplicate reward produced
    const finalUser = await User.findById(testReferrer._id);
    expect(finalUser.rewardPoints).toBe(initialPts + 100);
  });

  test("36. commitWithRetry retries commitTransaction when UnknownTransactionCommitResult is present and succeeds", async () => {
    const { commitWithRetry } = require("../controllers/referralController");
    let attempts = 0;
    const mockSession = {
      commitTransaction: jest.fn(async () => {
        attempts++;
        if (attempts === 1) {
          const err = new Error("Network timeout during commit");
          err.hasErrorLabel = (label) => label === "UnknownTransactionCommitResult";
          throw err;
        }
        return { ok: 1 };
      }),
    };

    await expect(commitWithRetry(mockSession, 3)).resolves.toBeUndefined();
    expect(mockSession.commitTransaction).toHaveBeenCalledTimes(2);
  });

  test("37. commitWithRetry immediately throws non-UnknownTransactionCommitResult errors without retrying", async () => {
    const { commitWithRetry } = require("../controllers/referralController");
    const fatalErr = new Error("Transaction aborted due to write conflict");
    fatalErr.hasErrorLabel = () => false;

    const mockSession = {
      commitTransaction: jest.fn(async () => {
        throw fatalErr;
      }),
    };

    await expect(commitWithRetry(mockSession, 3)).rejects.toThrow("Transaction aborted due to write conflict");
    expect(mockSession.commitTransaction).toHaveBeenCalledTimes(1);
  });

  test("38. commitWithRetry throws after exceeding max retries for persistent UnknownTransactionCommitResult", async () => {
    const { commitWithRetry } = require("../controllers/referralController");
    const commitErr = new Error("Persistent commit network failure");
    commitErr.hasErrorLabel = (label) => label === "UnknownTransactionCommitResult";

    const mockSession = {
      commitTransaction: jest.fn(async () => {
        throw commitErr;
      }),
    };

    await expect(commitWithRetry(mockSession, 3)).rejects.toThrow("Persistent commit network failure");
    // Initial attempt + 3 retries = 4 total attempts
    expect(mockSession.commitTransaction).toHaveBeenCalledTimes(4);
  });

  test("39. Transaction commit retry in awardReferralReward succeeds when commit encounters UnknownTransactionCommitResult", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "TxRetry Cust", email: `txretry_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const txRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    let commitAttempts = 0;
    const mockSession = {
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(async () => {
        commitAttempts++;
        if (commitAttempts === 1) {
          const err = new Error("Transient commit network drop");
          err.hasErrorLabel = (label) => label === "UnknownTransactionCommitResult";
          throw err;
        }
      }),
      abortTransaction: jest.fn(),
      endSession: jest.fn(),
    };

    const sessionSpy = jest.spyOn(mongoose, "startSession").mockResolvedValue(mockSession);

    const origClient = mongoose.connection.client;
    const mockClient = {
      topology: {
        description: {
          type: "ReplicaSetWithPrimary",
        },
      },
    };
    Object.defineProperty(mongoose.connection, "client", {
      value: mockClient,
      configurable: true,
    });

    const origRefUpdate = Referral.findOneAndUpdate;
    const origUserUpdate = User.findByIdAndUpdate;

    Referral.findOneAndUpdate = jest.fn(async (filter, update) => {
      return origRefUpdate.call(Referral, filter, update);
    });
    User.findByIdAndUpdate = jest.fn(async (id, update) => {
      return origUserUpdate.call(User, id, update);
    });

    try {
      const result = await awardReferralReward({ referralId: txRef._id });
      expect(result.success).toBe(true);
      expect(commitAttempts).toBe(2);
      expect(mockSession.commitTransaction).toHaveBeenCalledTimes(2);
      expect(mockSession.endSession).toHaveBeenCalled();
      expect(mockSession.abortTransaction).not.toHaveBeenCalled();
    } finally {
      sessionSpy.mockRestore();
      Referral.findOneAndUpdate = origRefUpdate;
      User.findByIdAndUpdate = origUserUpdate;
      Object.defineProperty(mongoose.connection, "client", {
        value: origClient,
        configurable: true,
      });
    }

    const refAfter = await Referral.findById(txRef._id);
    expect(refAfter.status).toBe("Completed");
    expect(refAfter.rewardGivenAt).toBeTruthy();

    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts + 100);
  });

  test("40. (B) An ambiguous commit failure does not invoke abortTransaction() afterward", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "TxFail Cust", email: `txfail_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const txRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const fatalCommitErr = new Error("Ambiguous commit failure");
    fatalCommitErr.hasErrorLabel = (label) => label === "UnknownTransactionCommitResult";

    const mockSession = {
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(async () => {
        throw fatalCommitErr;
      }),
      abortTransaction: jest.fn(),
      endSession: jest.fn(),
    };

    const sessionSpy = jest.spyOn(mongoose, "startSession").mockResolvedValue(mockSession);

    const origClient = mongoose.connection.client;
    const mockClient = {
      topology: {
        description: {
          type: "ReplicaSetWithPrimary",
        },
      },
    };
    Object.defineProperty(mongoose.connection, "client", {
      value: mockClient,
      configurable: true,
    });

    const origRefUpdate = Referral.findOneAndUpdate;
    const origUserUpdate = User.findByIdAndUpdate;

    Referral.findOneAndUpdate = jest.fn(async (filter, update) => {
      return origRefUpdate.call(Referral, filter, update);
    });
    User.findByIdAndUpdate = jest.fn(async (id, update) => {
      return origUserUpdate.call(User, id, update);
    });

    try {
      await expect(awardReferralReward({ referralId: txRef._id })).rejects.toThrow("Ambiguous commit failure");
      // Commit was attempted 4 times (1 + 3 retries in commitWithRetry)
      expect(mockSession.commitTransaction).toHaveBeenCalledTimes(4);
      // Crucial: abortTransaction must NOT be called after commit was attempted
      expect(mockSession.abortTransaction).not.toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    } finally {
      sessionSpy.mockRestore();
      Referral.findOneAndUpdate = origRefUpdate;
      User.findByIdAndUpdate = origUserUpdate;
      Object.defineProperty(mongoose.connection, "client", {
        value: origClient,
        configurable: true,
      });
    }
  });

  test("41. (A) A write failure before commit attempts abortTransaction() and cleans up", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "WriteFail Cust", email: `writefail_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const txRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const mockSession = {
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      abortTransaction: jest.fn(),
      endSession: jest.fn(),
    };

    const sessionSpy = jest.spyOn(mongoose, "startSession").mockResolvedValue(mockSession);

    const origClient = mongoose.connection.client;
    const mockClient = {
      topology: {
        description: {
          type: "ReplicaSetWithPrimary",
        },
      },
    };
    Object.defineProperty(mongoose.connection, "client", {
      value: mockClient,
      configurable: true,
    });

    const origRefUpdate = Referral.findOneAndUpdate;
    const origUserUpdate = User.findByIdAndUpdate;

    Referral.findOneAndUpdate = jest.fn(async (filter, update) => {
      return origRefUpdate.call(Referral, filter, update);
    });
    // Simulate failure during user document update inside transaction (before commit)
    User.findByIdAndUpdate = jest.fn(async () => {
      throw new Error("Simulated database write conflict before commit");
    });

    try {
      await expect(awardReferralReward({ referralId: txRef._id })).rejects.toThrow("Simulated database write conflict before commit");
      // Commit was NEVER attempted
      expect(mockSession.commitTransaction).not.toHaveBeenCalled();
      // abortTransaction MUST be invoked
      expect(mockSession.abortTransaction).toHaveBeenCalledTimes(1);
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    } finally {
      sessionSpy.mockRestore();
      Referral.findOneAndUpdate = origRefUpdate;
      User.findByIdAndUpdate = origUserUpdate;
      Object.defineProperty(mongoose.connection, "client", {
        value: origClient,
        configurable: true,
      });
    }
  });

  test("42. (C) A recovery update returning null reports zero points awarded", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "RecNull Cust", email: `recnull_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const recRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Completed",
      rewardGivenAt: new Date(),
      referrerRewardPoints: 100,
    });

    const origFindOneAndUpdate = User.findOneAndUpdate.bind(User);
    // Simulate User.findOneAndUpdate returning null (concurrent update claimed the credit)
    const userSpy = jest.spyOn(User, "findOneAndUpdate").mockImplementation(async (filter, ...args) => {
      if (filter?.creditedReferrals?.$ne) {
        return null;
      }
      return origFindOneAndUpdate(filter, ...args);
    });

    const result = await awardReferralReward({ referralId: recRef._id });
    userSpy.mockRestore();

    expect(result.success).toBe(true);
    expect(result.alreadyCompleted).toBe(true);
    expect(result.pointsAwarded).toBe(0);
  });

  test("43. (D) Two concurrent recovery attempts cannot both report that they awarded points", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "ConcRec Cust", email: `concrec_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const concRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Completed",
      rewardGivenAt: new Date(),
      referrerRewardPoints: 100,
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    // Concurrently trigger two recovery attempts
    const [res1, res2] = await Promise.all([
      awardReferralReward({ referralId: concRef._id }),
      awardReferralReward({ referralId: concRef._id }),
    ]);

    expect(res1.success).toBe(true);
    expect(res2.success).toBe(true);

    // Exactly one must be recovered with 100 points, and the other alreadyCompleted with 0 points
    const pointsArray = [res1.pointsAwarded, res2.pointsAwarded].sort();
    expect(pointsArray).toEqual([0, 100]);

    const alreadyCompletedArray = [res1.alreadyCompleted, res2.alreadyCompleted];
    expect(alreadyCompletedArray).toContain(true);
    expect(alreadyCompletedArray).toContain(false);

    // User reward points must be incremented by exactly 100 (never double credited)
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts + 100);
  });

  test("44. (E) Session cleanup errors do not replace the original transaction error", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "CleanupFail Cust", email: `cleanfail_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const txRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const originalError = new Error("Primary database write failure");

    const mockSession = {
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      abortTransaction: jest.fn(async () => {
        throw new Error("Abort network crash");
      }),
      endSession: jest.fn(async () => {
        throw new Error("EndSession network crash");
      }),
    };

    const sessionSpy = jest.spyOn(mongoose, "startSession").mockResolvedValue(mockSession);

    const origClient = mongoose.connection.client;
    const mockClient = {
      topology: {
        description: {
          type: "ReplicaSetWithPrimary",
        },
      },
    };
    Object.defineProperty(mongoose.connection, "client", {
      value: mockClient,
      configurable: true,
    });

    const origRefUpdate = Referral.findOneAndUpdate;
    const origUserUpdate = User.findByIdAndUpdate;

    Referral.findOneAndUpdate = jest.fn(async () => {
      throw originalError;
    });

    try {
      // Must reject with the original primary error, NOT the abort or endSession error
      await expect(awardReferralReward({ referralId: txRef._id })).rejects.toThrow("Primary database write failure");
      expect(mockSession.abortTransaction).toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalled();
    } finally {
      sessionSpy.mockRestore();
      Referral.findOneAndUpdate = origRefUpdate;
      User.findByIdAndUpdate = origUserUpdate;
      Object.defineProperty(mongoose.connection, "client", {
        value: origClient,
        configurable: true,
      });
    }
  });

  test("45. awardReferralReward returns 404 when referral does not exist after conditional update returns null", async () => {
    const { awardReferralReward } = require("../controllers/referralController");
    const cust = await User.create({ name: "DeletedRef Cust", email: `delref_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const missingRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const origFindById = Referral.findById.bind(Referral);

    // Simulate referral existing at initial read, but being deleted concurrently:
    // Referral.findOneAndUpdate returns null, and subsequent Referral.findById also returns null
    let findByIdCalls = 0;
    const refSpy = jest.spyOn(Referral, "findOneAndUpdate").mockResolvedValue(null);
    const findByIdSpy = jest.spyOn(Referral, "findById").mockImplementation(async (...args) => {
      findByIdCalls++;
      if (findByIdCalls > 1) {
        // Subsequent lookup returns null (deleted)
        return null;
      }
      return origFindById(...args);
    });

    // 1. Direct function call test
    const result = await awardReferralReward({ referralId: missingRef._id });
    expect(result.error).toBe("not_found");
    expect(result.status).toBe(404);
    expect(result.message).toMatch(/referral not found/i);

    // Reset findByIdCalls for the HTTP test
    findByIdCalls = 0;

    // 2. HTTP controller endpoint test
    const res = await request(app)
      .patch(`/api/admin/referrals/${missingRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    refSpy.mockRestore();
    findByIdSpy.mockRestore();

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/referral not found/i);
  });

  test("46. Standalone compensation does not overwrite a concurrent state change on the referral", async () => {
    const cust = await User.create({ name: "ConcComp Cust", email: `conccomp_${Date.now()}@example.com`, password: BASE_PASSWORD, role: "customer" });
    const compRef = await Referral.create({
      referrerId: testReferrer._id,
      referredId: cust._id,
      referralCode: testReferrer.referralCode,
      status: "Pending",
    });

    const initialPts = (await User.findById(testReferrer._id)).rewardPoints;

    const origUserUpdate = User.findByIdAndUpdate.bind(User);
    const userSpy = jest.spyOn(User, "findByIdAndUpdate").mockImplementation(async (...args) => {
      if (args[1]?.$inc?.rewardPoints > 0) {
        // Concurrently cancel the referral before compensation executes!
        await Referral.findByIdAndUpdate(compRef._id, {
          $set: { status: "Cancelled", note: "Cancelled by concurrent admin" }
        });
        throw new Error("Simulated failure to trigger standalone compensation");
      }
      return origUserUpdate(...args);
    });

    const res = await request(app)
      .patch(`/api/admin/referrals/${compRef._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });

    userSpy.mockRestore();

    expect(res.status).toBe(500);

    // CRITICAL ASSERTION: The referral must NOT have been overwritten back to "Pending"!
    // Its concurrent state ("Cancelled") must be strictly preserved!
    const refAfter = await Referral.findById(compRef._id);
    expect(refAfter.status).toBe("Cancelled");
    expect(refAfter.note).toBe("Cancelled by concurrent admin");

    // Referrer reward points must remain unchanged
    const userAfter = await User.findById(testReferrer._id);
    expect(userAfter.rewardPoints).toBe(initialPts);
  });
});

describe("Referral Code Generation & Registration Collision Safety", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("47. Generated referral codes match /^REF[0-9A-Z]{8}$/ and have high entropy", () => {
    const regex = /^REF[0-9A-Z]{8}$/;
    const codes = new Set();
    for (let i = 0; i < 100; i++) {
      const code = User.makeReferralCode();
      expect(code).toMatch(regex);
      expect(code.length).toBe(11);
      codes.add(code);
    }
    // 100 random codes with 2.8 trillion combinations should all be unique
    expect(codes.size).toBe(100);
  });

  test("48. Referral-code collision during registration triggers a retry and succeeds when subsequent code is unique", async () => {
    // Seed an existing user with a known referral code
    const existingCode = "REFCOLLIDE1";
    await User.create({
      name: "Colliding User",
      email: `existing_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      referralCode: existingCode,
    });

    // Spy on User.makeReferralCode: 1st call returns duplicate existingCode, subsequent calls return normal unique codes
    const origMakeCode = User.makeReferralCode.bind(User);
    let callCount = 0;
    jest.spyOn(User, "makeReferralCode").mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return existingCode;
      }
      return origMakeCode();
    });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Retry Customer",
        email: `retry_cust_${Date.now()}@example.com`,
        password: "password123",
      });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeDefined();
    expect(callCount).toBeGreaterThanOrEqual(2); // First failed, retry generated fresh code

    // Verify user was persisted with unique referralCode, NOT the colliding code
    const created = await User.findById(res.body._id);
    expect(created.referralCode).not.toBe(existingCode);
    expect(created.referralCode).toMatch(/^REF[0-9A-Z]{8}$/);
  });

  test("49. Three consecutive referral-code collisions stop after 3 total attempts", async () => {
    const existingCode = "REFSTUCK001";
    await User.create({
      name: "Stuck User",
      email: `stuck_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      referralCode: existingCode,
    });

    // Mock to always return the duplicate code
    let callCount = 0;
    jest.spyOn(User, "makeReferralCode").mockImplementation(() => {
      callCount++;
      return existingCode;
    });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Triple Collide Customer",
        email: `triple_collide_${Date.now()}@example.com`,
        password: "password123",
      });

    // Should fail with 500 duplicate key error after exactly 3 attempts
    expect(res.status).toBe(500);
    expect(callCount).toBe(3); // Exactly 3 attempts made
  });

  test("50. Duplicate email errors are not retried", async () => {
    const email = `dupe_email_${Date.now()}@example.com`;
    await User.create({
      name: "First User",
      email,
      password: BASE_PASSWORD,
      role: "customer",
    });

    let makeCodeCalls = 0;
    jest.spyOn(User, "makeReferralCode").mockImplementation(() => {
      makeCodeCalls++;
      return "REFTESTCODE";
    });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Second User Same Email",
        email,
        password: "password123",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already exists/i);
    // User.findOne prevented create, so makeReferralCode was called 0 times
    expect(makeCodeCalls).toBe(0);
  });

  test("51. Registration with a valid referrer code creates pending referral and customer account", async () => {
    const referrer = await User.create({
      name: "Valid Referrer",
      email: `valid_referrer_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Referred New Customer",
        email: `referred_new_${Date.now()}@example.com`,
        password: "password123",
        referralCode: referrer.referralCode,
      });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeDefined();

    const referral = await Referral.findOne({ referredId: res.body._id });
    expect(referral).not.toBeNull();
    expect(referral.referrerId.toString()).toBe(referrer._id.toString());
    expect(referral.status).toBe("Pending");
    expect(referral.referralCode).toBe(referrer.referralCode);
  });
});

describe("Referral Reward Points Redemption at Checkout", () => {
  let redeemCategory;
  const setupCart = async (userId, price = 500, stock = 10, quantity = 1) => {
    if (!redeemCategory) {
      redeemCategory = await Category.create({ name: "Redeem Cat " + Date.now(), type: "product" });
    }
    const prod = await Product.create({
      name: "Redeem Prod " + Date.now() + Math.random(),
      price,
      stock,
      category: redeemCategory._id,
      available: true,
      status: "Active",
    });
    const cart = await Cart.findOneAndUpdate(
      { userId },
      { userId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({
      cartId: cart._id,
      productId: prod._id,
      quantity,
      price: prod.price,
    });
    return { prod, cart };
  };

  beforeEach(async () => {
    // Reset settings to default before each test
    await ReferralSettings.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          enabled: true,
          refereeDiscountType: "percentage",
          refereeDiscountValue: 10,
          referrerRewardPoints: 100,
          minimumOrderAmount: 0,
          pointConversionRate: 1,
          maxRedemptionPointsPerOrder: 0,
          minRedemptionPoints: 0,
        },
      },
      { upsert: true, new: true }
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("52. Admin can update redemption settings and invalid settings are rejected", async () => {
    // Update valid redemption settings
    const res = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({
        pointConversionRate: 1.5,
        maxRedemptionPointsPerOrder: 500,
        minRedemptionPoints: 50,
      });

    expect(res.status).toBe(200);
    expect(res.body.pointConversionRate).toBe(1.5);
    expect(res.body.maxRedemptionPointsPerOrder).toBe(500);
    expect(res.body.minRedemptionPoints).toBe(50);

    // Reject pointConversionRate <= 0
    const resZeroRate = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ pointConversionRate: 0 });
    expect(resZeroRate.status).toBe(400);

    const resNegRate = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ pointConversionRate: -1 });
    expect(resNegRate.status).toBe(400);

    // Reject negative max and min points
    const resNegMax = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ maxRedemptionPointsPerOrder: -10 });
    expect(resNegMax.status).toBe(400);

    const resNegMin = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ minRedemptionPoints: -5 });
    expect(resNegMin.status).toBe(400);

    // Customer cannot update settings
    const resCust = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(customerToken))
      .send({ pointConversionRate: 2 });
    expect(resCust.status).toBe(403);

    // Expose in customer profile /me
    const resMe = await request(app)
      .get("/api/referrals/me")
      .set(authHeader(customerToken));
    expect(resMe.status).toBe(200);
    expect(resMe.body.settings.pointConversionRate).toBe(1.5);
    expect(resMe.body.settings.maxRedemptionPointsPerOrder).toBe(500);
    expect(resMe.body.settings.minRedemptionPoints).toBe(50);
  });

  test("53. Customer successfully redeems reward points for checkout discount", async () => {
    const cust = await User.create({
      name: "Redeem Cust 1",
      email: `redeem1_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 300,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 600, 10, 1);

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 150,
      });

    expect(res.status).toBe(201);
    expect(res.body.order.rewardPointsRedeemed).toBe(150);
    expect(res.body.order.rewardPointsDiscount).toBe(150);
    expect(res.body.order.totalAmount).toBe(450); // 600 - 150 = 450

    // User reward points decremented
    const updatedUser = await User.findById(cust._id);
    expect(updatedUser.rewardPoints).toBe(150); // 300 - 150 = 150
  });

  test("54. Redemption rejected if points exceed customer's balance", async () => {
    const cust = await User.create({
      name: "Low Points Cust",
      email: `lowpts_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 50,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 400, 10, 1);

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/insufficient reward points/i);

    // Balance remains unchanged
    const userAfter = await User.findById(cust._id);
    expect(userAfter.rewardPoints).toBe(50);
  });

  test("55. Invalid point inputs (negative, decimal, string, NaN) are rejected with 400", async () => {
    const cust = await User.create({
      name: "Invalid Points Cust",
      email: `invalidpts_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 500,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 500, 10, 1);

    const invalidInputs = [-10, 15.5, "100", null];
    for (const val of invalidInputs) {
      const res = await request(app)
        .post("/api/orders")
        .set(authHeader(token))
        .send({
          shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
          phone: "9876543210",
          pointsToRedeem: val,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/pointsToRedeem must be a non-negative integer/i);
    }
  });

  test("56. Configured min and max redemption limits are enforced", async () => {
    await ReferralSettings.findOneAndUpdate(
      { key: "default" },
      { $set: { minRedemptionPoints: 50, maxRedemptionPointsPerOrder: 200 } }
    );

    const cust = await User.create({
      name: "Limits Cust",
      email: `limits_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 500,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 800, 10, 1);

    // Below minimum
    const resBelow = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 30,
      });
    expect(resBelow.status).toBe(400);
    expect(resBelow.body.message).toMatch(/minimum redemption is 50 points/i);

    // Above maximum
    const resAbove = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 250,
      });
    expect(resAbove.status).toBe(400);
    expect(resAbove.body.message).toMatch(/maximum redemption is 200 points/i);
  });

  test("57. Points are capped by remaining payable amount and excess points are not deducted", async () => {
    const cust = await User.create({
      name: "Cap Cust",
      email: `cap_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 500,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 100, 10, 1); // Total is ₹100

    // Customer requests to redeem 300 points (rate: 1)
    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 300,
      });

    expect(res.status).toBe(201);
    expect(res.body.order.totalAmount).toBe(0);
    expect(res.body.order.rewardPointsRedeemed).toBe(100); // Only 100 points deducted!
    expect(res.body.order.rewardPointsDiscount).toBe(100);

    // User only loses 100 points, preserving the remaining 400 points
    const userAfter = await User.findById(cust._id);
    expect(userAfter.rewardPoints).toBe(400);
  });

  test("58. Combined coupon, referral, and points discounts calculate sequentially", async () => {
    // 1. Create a referrer and a coupon
    const referrer = await User.create({
      name: "Combo Referrer",
      email: `combo_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });

    const coupon = await Coupon.create({
      code: "COMBO200",
      discountType: "fixed",
      discountValue: 200,
      minOrderAmount: 500,
      validFrom: new Date(Date.now() - 10000),
      validUntil: new Date(Date.now() + 100000),
      isActive: true,
    });

    // 2. Register new customer with referral code
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Combo Customer",
        email: `combo_cust_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });

    const custId = regRes.body._id;
    const token = regRes.body.token;

    // Give customer 120 points
    await User.findByIdAndUpdate(custId, { $set: { rewardPoints: 200 } });

    // Setup cart with ₹1000 product
    await setupCart(custId, 1000, 10, 1);

    // Checkout with coupon COMBO200 and pointsToRedeem: 120
    // Calculations:
    // Original: 1000
    // Coupon: -200 => 800
    // Referral (10% on remaining 800): -80 => 720
    // Points (120 points at rate 1): -120 => 600
    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        couponCode: "COMBO200",
        pointsToRedeem: 120,
      });

    expect(res.status).toBe(201);
    expect(res.body.order.originalAmount).toBe(1000);
    expect(res.body.order.couponDiscount).toBe(200);
    expect(res.body.order.referralDiscount).toBe(80);
    expect(res.body.order.rewardPointsRedeemed).toBe(120);
    expect(res.body.order.rewardPointsDiscount).toBe(120);
    expect(res.body.order.totalAmount).toBe(600);

    const userAfter = await User.findById(custId);
    expect(userAfter.rewardPoints).toBe(80); // 200 - 120 = 80
  });

  test("59. Concurrent checkouts cannot double-spend the same points", async () => {
    const cust = await User.create({
      name: "Concurrent Cust",
      email: `conc_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 100, // Exactly 100 points
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 300, 20, 1);

    // Attempt two simultaneous checkouts spending 100 points
    const req1 = request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });

    const req2 = request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });

    const [res1, res2] = await Promise.all([req1, req2]);
    const statuses = [res1.status, res2.status];

    // At least one must succeed (201), the other may get 400 (insufficient balance or cart cleared)
    expect(statuses).toContain(201);

    // User reward points must be exactly 0, never negative
    const userAfter = await User.findById(cust._id);
    expect(userAfter.rewardPoints).toBe(0);
  });

  test("60. Checkout failure during order creation rolls back deducted points", async () => {
    const cust = await User.create({
      name: "Rollback Cust",
      email: `rb_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 150,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    const { prod } = await setupCart(cust._id, 400, 10, 1);

    // Spy on Product.findOneAndUpdate to fail during stock deduction (after points deducted)
    const origFindOneAndUpdate = Product.findOneAndUpdate.bind(Product);
    jest.spyOn(Product, "findOneAndUpdate").mockImplementation(async (...args) => {
      if (args[0]?._id?.toString() === prod._id.toString()) {
        throw new Error("Simulated stock deduction failure");
      }
      return origFindOneAndUpdate(...args);
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });

    expect(res.status).toBe(500);

    // Verify points were restored via compensation/rollback
    const userAfter = await User.findById(cust._id);
    expect(userAfter.rewardPoints).toBe(150);
  });

  test("61. Customer order cancellation restores redeemed points exactly once", async () => {
    const cust = await User.create({
      name: "Cancel Redeem Cust",
      email: `canc_rd_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 200,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 500, 10, 1);

    // Checkout with 120 points
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 120,
      });

    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order._id;

    let userAfterCheckout = await User.findById(cust._id);
    expect(userAfterCheckout.rewardPoints).toBe(80); // 200 - 120 = 80

    // Cancel order
    const cancelRes = await request(app)
      .patch(`/api/orders/${orderId}/cancel`)
      .set(authHeader(token));

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.orderStatus).toBe("Cancelled");
    expect(cancelRes.body.order.rewardPointsRedeemed).toBe(120);

    // Points restored back to 200
    const userAfterCancel = await User.findById(cust._id);
    expect(userAfterCancel.rewardPoints).toBe(200);

    // Repeated cancellation does NOT restore points again
    const repeatCancel = await request(app)
      .patch(`/api/orders/${orderId}/cancel`)
      .set(authHeader(token));

    expect(repeatCancel.status).toBe(400);

    const userAfterRepeat = await User.findById(cust._id);
    expect(userAfterRepeat.rewardPoints).toBe(200); // Still 200!
  });

  test("62. Zero-value order created as Unpaid and paid via dummy pay", async () => {
    const cust = await User.create({
      name: "Zero Value Cust",
      email: `zero_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 200,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 150, 10, 1);

    // Redeem 150 points for ₹150 order -> totalAmount = 0
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 150,
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.totalAmount).toBe(0);
    expect(orderRes.body.order.paymentStatus).toBe("Unpaid");

    // Pay zero-value order via dummy pay
    const payRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(token))
      .send({
        orderId: orderRes.body.order._id,
      });

    expect(payRes.status).toBe(200);
    const paidOrder = await Order.findById(orderRes.body.order._id);
    expect(paidOrder.paymentStatus).toBe("Paid");
  });

  test("63. Payment failure keeps points redeemed, allowing retry, and cancellation restores points", async () => {
    const cust = await User.create({
      name: "Pay Fail Cust",
      email: `payfail_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 200,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 500, 10, 1);

    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });

    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order._id;

    // Simulate payment failure
    const failRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(token))
      .send({
        orderId,
        simulateFailure: true,
      });

    expect(failRes.status).toBe(402);
    const failedOrder = await Order.findById(orderId);
    expect(failedOrder.paymentStatus).toBe("Failed");

    // Points are still held (balance remains 100)
    expect((await User.findById(cust._id)).rewardPoints).toBe(100);

    // Cancel the failed order
    const cancelRes = await request(app)
      .patch(`/api/orders/${orderId}/cancel`)
      .set(authHeader(token));

    expect(cancelRes.status).toBe(200);

    // Points restored back to 200
    expect((await User.findById(cust._id)).rewardPoints).toBe(200);
  });

  test("64. Concurrent cancellations using Promise.all restore customer points exactly once", async () => {
    const cust = await User.create({
      name: "Concurrent Cancel Cust",
      email: `conc_canc_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 300,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 600, 10, 1);

    // Checkout with 150 points
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 150,
      });

    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order._id;

    const userAfterCheckout = await User.findById(cust._id);
    expect(userAfterCheckout.rewardPoints).toBe(150); // 300 - 150 = 150

    // Execute two cancellation requests concurrently
    const [res1, res2] = await Promise.all([
      request(app).patch(`/api/orders/${orderId}/cancel`).set(authHeader(token)),
      request(app).patch(`/api/orders/${orderId}/cancel`).set(authHeader(token)),
    ]);

    // One request transitions to Cancelled (200), the other is handled cleanly (200 recovery or 400 already cancelled)
    const statuses = [res1.status, res2.status];
    expect(statuses).toContain(200);

    // Points must be restored to exactly 300, NEVER double-credited to 450
    const userAfterConcurrentCancel = await User.findById(cust._id);
    expect(userAfterConcurrentCancel.rewardPoints).toBe(300);

    const finalOrder = await Order.findById(orderId);
    expect(finalOrder.cancellationState.rewardPointsRestored).toBe(true);
  });

  test("65. Interrupted point restoration recovery safely repairs incomplete cancellation without duplicate credit", async () => {
    const cust = await User.create({
      name: "Interrupted Cust",
      email: `interrupted_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 200,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 500, 10, 1);

    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 100,
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order._id;

    // Simulate crash after Step A on standalone DB:
    // User points were incremented and orderId was recorded in restoredPointsOrders,
    // but the process crashed before Order.cancellationState.rewardPointsRestored was set.
    await User.findByIdAndUpdate(cust._id, {
      $inc: { rewardPoints: 100 },
      $addToSet: { restoredPointsOrders: orderId },
    });
    await Order.findByIdAndUpdate(orderId, {
      $set: {
        orderStatus: "Cancelled",
        "cancellationState.rewardPointsRestored": false,
      },
    });

    // Customer balance is currently 200
    const balanceBeforeRecovery = (await User.findById(cust._id)).rewardPoints;
    expect(balanceBeforeRecovery).toBe(200);

    // Background recovery runs to repair incomplete cancellations
    const orderDoc = await Order.findById(orderId);
    await executeOrderCancellation(orderDoc);

    // Balance must STILL be 200 (not duplicated to 300!)
    const balanceAfterRecovery = (await User.findById(cust._id)).rewardPoints;
    expect(balanceAfterRecovery).toBe(200);

    // Order flag is now repaired to true
    const repairedOrder = await Order.findById(orderId);
    expect(repairedOrder.cancellationState.rewardPointsRestored).toBe(true);
  });

  test("66. Checkout failure rolls back coupon reservation, preventing usedCount leak", async () => {
    const coupon = await Coupon.create({
      code: `CPN_ROLLBACK_${Date.now()}`,
      discountType: "percentage",
      discountValue: 10,
      minOrderAmount: 0,
      usedCount: 0,
      usageLimit: 5,
      validFrom: new Date(Date.now() - 10000),
      validUntil: new Date(Date.now() + 100000),
      isActive: true,
    });

    const cust = await User.create({
      name: "Coupon Rollback Cust",
      email: `cpn_rb_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 50,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 500, 10, 1);

    // Force checkout failure by mocking Order.create to throw
    const orderCreateSpy = jest.spyOn(Order, "create").mockImplementationOnce(() => {
      throw new Error("Simulated Order.create database failure");
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        couponCode: coupon.code,
        pointsToRedeem: 20,
      });

    orderCreateSpy.mockRestore();

    expect(res.status).toBe(500);

    // Verify coupon usedCount is 0 (not leaked)
    const refreshedCoupon = await Coupon.findById(coupon._id);
    expect(refreshedCoupon.usedCount).toBe(0);

    // Verify user's points were also rolled back
    const refreshedCust = await User.findById(cust._id);
    expect(refreshedCust.rewardPoints).toBe(50);
  });

  test("67. Stock restoration after partial standalone checkout failure restores only deducted quantities", async () => {
    const cust = await User.create({
      name: "Stock Rollback Cust",
      email: `stock_rb_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });

    const cat = await Category.create({ name: "Stock Test Cat " + Date.now(), type: "product" });
    const prod1 = await Product.create({
      name: "Stock Prod 1 " + Date.now(),
      price: 100,
      stock: 10,
      category: cat._id,
      available: true,
      status: "Active",
    });
    const prod2 = await Product.create({
      name: "Stock Prod 2 " + Date.now(),
      price: 200,
      stock: 10,
      category: cat._id,
      available: true,
      status: "Active",
    });

    const cart = await Cart.findOneAndUpdate({ userId: cust._id }, { userId: cust._id }, { upsert: true, new: true });
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: prod1._id, quantity: 2, price: 100 });
    await CartItem.create({ cartId: cart._id, productId: prod2._id, quantity: 3, price: 200 });

    // Spy on Product.findOneAndUpdate so prod1 succeeds (deducts 2), but prod2 fails (throws)
    const origFindOneAndUpdate = Product.findOneAndUpdate.bind(Product);
    const prodSpy = jest.spyOn(Product, "findOneAndUpdate").mockImplementation(function (filter, update, options) {
      if (filter._id && filter._id.toString() === prod2._id.toString() && update.$inc && update.$inc.stock < 0) {
        return Promise.resolve(null); // Insufficient stock simulation
      }
      return origFindOneAndUpdate(filter, update, options);
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
      });

    prodSpy.mockRestore();

    expect(res.status).toBe(500);

    // Verify prod1 stock was compensated back to 10
    const refreshedProd1 = await Product.findById(prod1._id);
    expect(refreshedProd1.stock).toBe(10);

    // Verify prod2 stock remained 10
    const refreshedProd2 = await Product.findById(prod2._id);
    expect(refreshedProd2.stock).toBe(10);
  });

  test("68. Referral firstOrderId is restored to null if checkout fails after order creation", async () => {
    const referrer = await User.create({
      name: "Ref Parent",
      email: `parent_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });
    const referee = await User.create({
      name: "Ref Child",
      email: `child_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
    });

    const refDoc = await Referral.create({
      referrerId: referrer._id,
      referredId: referee._id,
      referralCode: referrer.referralCode,
      status: "Pending",
      firstOrderId: null,
      referrerRewardPoints: 100,
    });

    const token = await loginUser({ email: referee.email, password: BASE_PASSWORD });
    await setupCart(referee._id, 500, 10, 1);

    // Mock stock deduction on Product to fail AFTER order creation has linked referral.firstOrderId
    const origFindOneAndUpdate = Product.findOneAndUpdate.bind(Product);
    const prodSpy = jest.spyOn(Product, "findOneAndUpdate").mockImplementation(function (filter, update, options) {
      if (update.$inc && update.$inc.stock < 0) {
        return Promise.resolve(null); // Fail stock deduction
      }
      return origFindOneAndUpdate(filter, update, options);
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
      });

    prodSpy.mockRestore();

    expect(res.status).toBe(500);

    // Referral firstOrderId must be restored to null and discount reset to 0
    const refreshedRef = await Referral.findById(refDoc._id);
    expect(refreshedRef.firstOrderId).toBeNull();
    expect(refreshedRef.refereeDiscountAmount).toBe(0);
    expect(refreshedRef.status).toBe("Pending");
  });

  test("69. Point conversion with rate > 1 and fractional rates deducts only whole points actually applied", async () => {
    // 1. Rate > 1 (e.g. rate = 3: 1 point = ₹3)
    await ReferralSettings.findOneAndUpdate(
      { key: "default" },
      { $set: { pointConversionRate: 3, enabled: true, minRedemptionPoints: 0, maxRedemptionPointsPerOrder: 0 } }
    );

    const cust = await User.create({
      name: "High Rate Cust",
      email: `highrate_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 100,
    });
    const token = await loginUser({ email: cust.email, password: BASE_PASSWORD });
    await setupCart(cust._id, 100, 10, 1); // Order total ₹100

    // Request 50 points. At rate 3: 33 points = ₹99 discount, remainder ₹1.00.
    // Must NOT deduct 34 points (which would be ₹102 worth of points for ₹100 discount).
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(token))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 50,
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.rewardPointsRedeemed).toBe(33);
    expect(orderRes.body.order.rewardPointsDiscount).toBe(99);
    expect(orderRes.body.order.totalAmount).toBe(1);

    // Customer balance: 100 - 33 = 67 points
    const custAfter = await User.findById(cust._id);
    expect(custAfter.rewardPoints).toBe(67);

    // 2. Fractional rate (e.g. rate = 0.5: 2 points = ₹1)
    await ReferralSettings.findOneAndUpdate(
      { key: "default" },
      { $set: { pointConversionRate: 0.5 } }
    );

    const cust2 = await User.create({
      name: "Frac Rate Cust",
      email: `fracrate_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 100,
    });
    const token2 = await loginUser({ email: cust2.email, password: BASE_PASSWORD });
    await setupCart(cust2._id, 50, 10, 1); // Order total ₹50

    // Request 60 points at rate 0.5 -> 60 * 0.5 = ₹30 discount, totalAmount = ₹20
    const orderRes2 = await request(app)
      .post("/api/orders")
      .set(authHeader(token2))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
        pointsToRedeem: 60,
      });

    expect(orderRes2.status).toBe(201);
    expect(orderRes2.body.order.rewardPointsRedeemed).toBe(60);
    expect(orderRes2.body.order.rewardPointsDiscount).toBe(30);
    expect(orderRes2.body.order.totalAmount).toBe(20);

    const cust2After = await User.findById(cust2._id);
    expect(cust2After.rewardPoints).toBe(40);
  });

  test("70. Referral settings reject Infinity, NaN, negative values, and fractional point limits with 400", async () => {
    // 1. Reject Infinity for conversion rate
    const resInfRate = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ pointConversionRate: Infinity });
    expect(resInfRate.status).toBe(400);

    // 2. Reject NaN for conversion rate
    const resNaNRate = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ pointConversionRate: NaN });
    expect(resNaNRate.status).toBe(400);

    // 3. Reject fractional points for minRedemptionPoints
    const resFracMin = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ minRedemptionPoints: 15.5 });
    expect(resFracMin.status).toBe(400);

    // 4. Reject fractional points for maxRedemptionPointsPerOrder
    const resFracMax = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ maxRedemptionPointsPerOrder: 100.25 });
    expect(resFracMax.status).toBe(400);

    // 5. Reject Infinity for maxRedemptionPointsPerOrder
    const resInfMax = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ maxRedemptionPointsPerOrder: Infinity });
    expect(resInfMax.status).toBe(400);

    // 6. Reject fractional points for referrerRewardPoints
    const resFracReward = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(adminToken))
      .send({ referrerRewardPoints: 50.5 });
    expect(resFracReward.status).toBe(400);
  });
});

describe("Referral Registration Flow & Reward Life Cycle Regression Tests", () => {
  let regCategory;
  const setupRegCart = async (userId, price = 500, stock = 10, quantity = 1) => {
    if (!regCategory) {
      regCategory = await Category.create({ name: "Reg Cat " + Date.now(), type: "product" });
    }
    const prod = await Product.create({
      name: "Reg Prod " + Date.now() + Math.random(),
      price,
      stock,
      category: regCategory._id,
      available: true,
      status: "Active",
    });
    const cart = await Cart.findOneAndUpdate(
      { userId },
      { userId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({
      cartId: cart._id,
      productId: prod._id,
      quantity,
      price: prod.price,
    });
    return { prod, cart };
  };

  test("71. Registering with a valid referral code creates a pending referral and customer account", async () => {
    const referrer = await User.create({
      name: "Flow Referrer 1",
      email: `flow_ref1_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 0,
    });

    const res = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Flow Referee 1",
        email: `flow_referee1_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeDefined();
    expect(res.body._id).toBeDefined();

    // Verify referee was created with their own unique referral code
    const createdReferee = await User.findById(res.body._id);
    expect(createdReferee).not.toBeNull();
    expect(createdReferee.referralCode).toBeDefined();
    expect(createdReferee.referralCode).not.toBe(referrer.referralCode);

    // Verify Referral document was created with correct referrer and referee
    const referral = await Referral.findOne({ referredId: res.body._id });
    expect(referral).not.toBeNull();
    expect(referral.referrerId.toString()).toBe(referrer._id.toString());
    expect(referral.referredId.toString()).toBe(createdReferee._id.toString());
    expect(referral.status).toBe("Pending");
    expect(referral.referralCode).toBe(referrer.referralCode);
    expect(referral.firstOrderId).toBeNull();
    expect(referral.referrerRewardPoints).toBe(0);
    expect(referral.rewardGivenAt).toBeNull();

    // Verify referrer's points did NOT increase at registration
    const refUserAfter = await User.findById(referrer._id);
    expect(refUserAfter.rewardPoints).toBe(0);
  });

  test("72. The referral is displayed in the referrer's referral list via getMyReferral", async () => {
    const referrer = await User.create({
      name: "Flow Referrer 2",
      email: `flow_ref2_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 0,
    });
    const refToken = await loginUser({ email: referrer.email, password: BASE_PASSWORD });

    // Register referee using referrer's code
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Flow Referee 2",
        email: `flow_referee2_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });
    expect(regRes.status).toBe(201);

    // Fetch referrer's referrals via GET /api/referrals/me
    const meRes = await request(app)
      .get("/api/referrals/me")
      .set(authHeader(refToken));

    expect(meRes.status).toBe(200);
    expect(meRes.body.referralCode).toBe(referrer.referralCode);
    expect(meRes.body.rewardPoints).toBe(0);
    expect(Array.isArray(meRes.body.referrals)).toBe(true);

    const found = meRes.body.referrals.find(
      (r) => r.referredId && (r.referredId._id === regRes.body._id || r.referredId === regRes.body._id)
    );
    expect(found).toBeDefined();
    expect(found.status).toBe("Pending");
    expect(found.referredId.name).toBe("Flow Referee 2");
    expect(found.referredId.email).toBe(regRes.body.email);
  });

  test("73. Handling invalid referral codes rejects registration with 400 without creating user", async () => {
    // 1. Non-existent referral code
    const ghostEmail = `ghost_user_${Date.now()}@example.com`;
    const resGhost = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Ghost Customer",
        email: ghostEmail,
        password: BASE_PASSWORD,
        referralCode: "REF999DOESNOTEXIST",
      });
    expect(resGhost.status).toBe(400);
    expect(resGhost.body.message).toMatch(/invalid referral code/i);
    const userGhost = await User.findOne({ email: ghostEmail });
    expect(userGhost).toBeNull();

    // 2. Referral code belonging to a staff or admin
    const staffRefCode = staffUser.referralCode;
    const staffTargetEmail = `staff_ref_cust_${Date.now()}@example.com`;
    const resStaffRef = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Staff Referred Cust",
        email: staffTargetEmail,
        password: BASE_PASSWORD,
        referralCode: staffRefCode,
      });
    expect(resStaffRef.status).toBe(400);
    expect(resStaffRef.body.message).toMatch(/invalid referral code/i);
    const userStaffRef = await User.findOne({ email: staffTargetEmail });
    expect(userStaffRef).toBeNull();

    // 3. Self-referral: matching email
    const existingCust = await User.create({
      name: "Existing Cust",
      email: `existing_self_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      phone: "9998887771",
      address: { street: "10 Main", city: "Metropolis", state: "NY", pincode: "10001" },
    });

    const resSelfEmail = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Duplicate Name",
        email: existingCust.email,
        password: BASE_PASSWORD,
        referralCode: existingCust.referralCode,
      });
    expect(resSelfEmail.status).toBe(400);
    // User already exists check catches duplicate email
    expect(resSelfEmail.body.message).toMatch(/already exists/i);

    // 4. Self-referral: matching phone
    const phoneEmail = `self_phone_${Date.now()}@example.com`;
    const resSelfPhone = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Self Phone Cust",
        email: phoneEmail,
        password: BASE_PASSWORD,
        phone: "9998887771",
        referralCode: existingCust.referralCode,
      });
    expect(resSelfPhone.status).toBe(400);
    expect(resSelfPhone.body.message).toMatch(/self-referral/i);
    const userPhone = await User.findOne({ email: phoneEmail });
    expect(userPhone).toBeNull();

    // 5. Self-referral: matching address
    const addrEmail = `self_addr_${Date.now()}@example.com`;
    const resSelfAddr = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Self Addr Cust",
        email: addrEmail,
        password: BASE_PASSWORD,
        address: { street: "10 Main", city: "Metropolis", state: "NY", pincode: "10001" },
        referralCode: existingCust.referralCode,
      });
    expect(resSelfAddr.status).toBe(400);
    expect(resSelfAddr.body.message).toMatch(/self-referral/i);
    const userAddr = await User.findOne({ email: addrEmail });
    expect(userAddr).toBeNull();

    // 6. Referral program disabled in settings
    await ReferralSettings.findOneAndUpdate({ key: "default" }, { $set: { enabled: false } });
    const disEmail = `disabled_ref_${Date.now()}@example.com`;
    const resDisabled = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Disabled Program Cust",
        email: disEmail,
        password: BASE_PASSWORD,
        referralCode: existingCust.referralCode,
      });
    expect(resDisabled.status).toBe(400);
    expect(resDisabled.body.message).toMatch(/disabled/i);
    const userDisabled = await User.findOne({ email: disEmail });
    expect(userDisabled).toBeNull();

    // Restore referral program enabled
    await ReferralSettings.findOneAndUpdate({ key: "default" }, { $set: { enabled: true } });
  });

  test("74. Points are awarded ONLY after qualifying order is confirmed, NOT at registration or order creation", async () => {
    const referrer = await User.create({
      name: "Award Timing Referrer",
      email: `award_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 0,
    });

    // 1. Register referee
    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Award Timing Referee",
        email: `award_referee_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });
    expect(regRes.status).toBe(201);
    const refereeId = regRes.body._id;
    const refereeToken = regRes.body.token;

    // Check: points NOT awarded at registration
    let refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(0);

    // 2. Referee creates an order
    await setupRegCart(refereeId, 500, 10, 1);
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(refereeToken))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order._id;
    expect(orderRes.body.order.orderStatus).toBe("Order Placed");

    // Check: points STILL NOT awarded on order creation
    refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(0);
    let referralDoc = await Referral.findOne({ referredId: refereeId });
    expect(referralDoc.status).toBe("Pending");
    expect(referralDoc.firstOrderId.toString()).toBe(orderId.toString());

    // 3. Admin confirms the order -> points ARE awarded now
    const confirmRes = await request(app)
      .put(`/api/admin/orders/${orderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });
    expect(confirmRes.status).toBe(200);

    // Check: points awarded to referrer exactly according to settings (100)
    refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(100);

    referralDoc = await Referral.findOne({ referredId: refereeId });
    expect(referralDoc.status).toBe("Completed");
    expect(referralDoc.referrerRewardPoints).toBe(100);
    expect(referralDoc.rewardGivenAt).not.toBeNull();
  });

  test("75. Duplicate reward-point credits are strictly prevented on repeated actions", async () => {
    const referrer = await User.create({
      name: "Dedup Referrer",
      email: `dedup_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 0,
    });

    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Dedup Referee",
        email: `dedup_referee_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });
    const refereeId = regRes.body._id;
    const refereeToken = regRes.body.token;

    await setupRegCart(refereeId, 400, 10, 1);
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(refereeToken))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
      });
    const orderId = orderRes.body.order._id;

    // Confirm order once
    await request(app)
      .put(`/api/admin/orders/${orderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    let refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(100);

    // Attempting to manually complete the already rewarded referral via admin
    const referralDoc = await Referral.findOne({ referredId: refereeId });
    const patchRes = await request(app)
      .patch(`/api/admin/referrals/${referralDoc._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Completed" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.message).toMatch(/already completed/i);

    // Referrer points must still be exactly 100, not 200
    refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(100);
  });

  test("76. Order cancellation safely claws back referral reward points", async () => {
    const referrer = await User.create({
      name: "Clawback Referrer",
      email: `claw_ref_${Date.now()}@example.com`,
      password: BASE_PASSWORD,
      role: "customer",
      rewardPoints: 0,
    });

    const regRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Clawback Referee",
        email: `claw_referee_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: referrer.referralCode,
      });
    const refereeId = regRes.body._id;
    const refereeToken = regRes.body.token;

    await setupRegCart(refereeId, 600, 10, 1);
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(refereeToken))
      .send({
        shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
        phone: "9876543210",
      });
    const orderId = orderRes.body.order._id;

    // Confirm order
    await request(app)
      .put(`/api/admin/orders/${orderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    let refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(100);

    // Cancel order via admin
    const cancelRes = await request(app)
      .put(`/api/admin/orders/${orderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Cancelled" });
    expect(cancelRes.status).toBe(200);

    // Verify referrer points were clawed back to 0
    refUser = await User.findById(referrer._id);
    expect(refUser.rewardPoints).toBe(0);

    // Verify referral status is Cancelled
    const referralDoc = await Referral.findOne({ referredId: refereeId });
    expect(referralDoc.status).toBe("Cancelled");
  });

  test("77. Preserving existing registration behavior without referral code", async () => {
    // Normal registration without referralCode
    const normalRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Normal Cust No Ref",
        email: `normal_noref_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
      });
    expect(normalRes.status).toBe(201);
    expect(normalRes.body.token).toBeDefined();

    // Registration with empty string referralCode
    const emptyRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Empty String Ref Cust",
        email: `empty_str_ref_${Date.now()}@example.com`,
        password: BASE_PASSWORD,
        referralCode: "   ",
      });
    expect(emptyRes.status).toBe(201);
    expect(emptyRes.body.token).toBeDefined();

    // Duplicate email returns 400
    const dupRes = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Duplicate Email Cust",
        email: normalRes.body.email,
        password: BASE_PASSWORD,
      });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.message).toMatch(/already exists/i);
  });
});
