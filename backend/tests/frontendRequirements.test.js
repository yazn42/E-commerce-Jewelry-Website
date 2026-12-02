/**
 * tests/frontendRequirements.test.js
 *
 * Covers:
 *   1. Self-service change password (PUT /api/auth/change-password)
 *   2. Forgot-password / OTP recovery flow
 *      - POST /api/auth/forgot-password
 *      - POST /api/auth/verify-reset-otp
 *      - POST /api/auth/reset-password
 *   3. Notifications
 *      - GET  /api/notifications
 *      - PATCH /api/notifications/read-all
 *      - PATCH /api/notifications/:id/read
 *   4. Staff read-only app reviews  (GET /api/admin/app-reviews)
 *   5. Staff read-only referrals    (GET /api/admin/referrals, GET /api/admin/referrals/:id)
 *
 * Environment:
 *   - In-memory MongoDB via mongodb-memory-server
 *   - Express app from app.js (no server.listen called)
 *   - JWT_SECRET set via process.env before any request
 */

const request = require("supertest");
const mongoose = require("mongoose");
const crypto = require("crypto");
const { MongoMemoryServer } = require("mongodb-memory-server");

const app = require("../app");
const User = require("../models/User");
const Notification = require("../models/Notification");
const Referral = require("../models/Referral");
const AppReview = require("../models/AppReview");

// ─────────────────────────────────────────────────────────────────────────────
// Shared state
// ─────────────────────────────────────────────────────────────────────────────
let mongod;

const BASE_PASSWORD = "password123";

let superadminToken, adminToken, staffToken, customerToken;
let superadminId, adminId, staffId, customerId;
let staffUser, adminUser;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const loginUser = async (credentials) => {
  const res = await request(app).post("/api/auth/login").send(credentials);
  return res.body.token;
};

// ─────────────────────────────────────────────────────────────────────────────
// Setup / Teardown
// ─────────────────────────────────────────────────────────────────────────────
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-testing-only";
  process.env.JWT_EXPIRES_IN = "1d";
  process.env.NODE_ENV = "test"; // activates DEV-AUTH console logging (does not affect test assertions)

  // Create four users covering all roles
  const sa = await User.create({ name: "SuperAdmin", username: "sa_fr", password: BASE_PASSWORD, role: "superadmin" });
  superadminId = sa._id;

  const admin = await User.create({ name: "Admin", username: "admin_fr", password: BASE_PASSWORD, role: "admin" });
  adminId = admin._id;
  adminUser = admin;

  const staff = await User.create({ name: "Staff", username: "staff_fr", password: BASE_PASSWORD, role: "staff" });
  staffId = staff._id;
  staffUser = staff;

  const customer = await User.create({ name: "Customer", email: "cust_fr@example.com", password: BASE_PASSWORD, role: "customer" });
  customerId = customer._id;

  superadminToken = await loginUser({ username: "sa_fr", password: BASE_PASSWORD });
  adminToken = await loginUser({ username: "admin_fr", password: BASE_PASSWORD });
  staffToken = await loginUser({ username: "staff_fr", password: BASE_PASSWORD });
  customerToken = await loginUser({ email: "cust_fr@example.com", password: BASE_PASSWORD });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. CHANGE PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
describe("PUT /api/auth/change-password", () => {
  const endpoint = "/api/auth/change-password";

  it("E. 401 — unauthenticated request is rejected", async () => {
    const res = await request(app).put(endpoint).send({ currentPassword: BASE_PASSWORD, newPassword: "newpass123" });
    expect(res.status).toBe(401);
  });

  it("A. 200 — customer changes password successfully; new JWT returned", async () => {
    await User.create({ name: "ChangePwdCust", email: "chg_cust@example.com", password: BASE_PASSWORD, role: "customer" });
    const testToken = await loginUser({ email: "chg_cust@example.com", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(testToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "custnewpass123" });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/changed/i);
    expect(res.body.token).toBeTruthy();
    expect(res.body.password).toBeUndefined();
  });

  it("B. 401 — incorrect currentPassword", async () => {
    const res = await request(app)
      .put(endpoint)
      .set(authHeader(customerToken))
      .send({ currentPassword: "wrongpassword", newPassword: "newpass123" });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/incorrect/i);
  });

  it("C. 400 — missing currentPassword", async () => {
    const res = await request(app)
      .put(endpoint)
      .set(authHeader(customerToken))
      .send({ newPassword: "newpass123" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/required/i);
  });

  it("D. 400 — missing newPassword", async () => {
    const res = await request(app)
      .put(endpoint)
      .set(authHeader(staffToken))
      .send({ currentPassword: BASE_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/required/i);
  });

  it("D. 400 — newPassword shorter than 6 characters", async () => {
    const res = await request(app)
      .put(endpoint)
      .set(authHeader(staffToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "abc" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/6 characters/);
  });

  it("D. 400 — newPassword same as currentPassword", async () => {
    const res = await request(app)
      .put(endpoint)
      .set(authHeader(adminToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: BASE_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/same/i);
  });

  it("F. 200 — staff changes password successfully; new JWT returned", async () => {
    // Create a dedicated user for this test to avoid interfering with others
    await User.create({ name: "ChangePwdStaff", username: "chg_staff", password: BASE_PASSWORD, role: "staff" });
    const testToken = await loginUser({ username: "chg_staff", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(testToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "newpass456" });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/changed/i);
    expect(res.body.token).toBeTruthy();
    expect(res.body.password).toBeUndefined();
  });

  it("G. 200 — admin changes password successfully", async () => {
    await User.create({ name: "ChangePwdAdmin", username: "chg_admin", password: BASE_PASSWORD, role: "admin" });
    const testToken = await loginUser({ username: "chg_admin", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(testToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "adminpass789" });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.password).toBeUndefined();
  });

  it("H. 200 — superadmin changes password successfully", async () => {
    await User.create({ name: "ChangePwdSuperAdmin", username: "chg_superadmin", password: BASE_PASSWORD, role: "superadmin" });
    const testToken = await loginUser({ username: "chg_superadmin", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(testToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "superpass789!" });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.password).toBeUndefined();
  });

  it("I. stored password is updated and verified via matchPassword", async () => {
    await User.create({ name: "VerifyMatchCust", email: "match_cust@example.com", password: BASE_PASSWORD, role: "customer" });
    const testToken = await loginUser({ email: "match_cust@example.com", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(testToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "verifiedNewPass1" });
    expect(res.status).toBe(200);

    const userInDb = await User.findOne({ email: "match_cust@example.com" }).select("+password");
    expect(await userInDb.matchPassword("verifiedNewPass1")).toBe(true);
    expect(await userInDb.matchPassword(BASE_PASSWORD)).toBe(false);
  });

  it("J. previous tokens are invalidated according to tokenVersion behavior", async () => {
    await User.create({ name: "TokenInvalidateCust", email: "token_inv_cust@example.com", password: BASE_PASSWORD, role: "customer" });
    const oldToken = await loginUser({ email: "token_inv_cust@example.com", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(oldToken))
      .send({ currentPassword: BASE_PASSWORD, newPassword: "tokenNewPass123" });
    expect(res.status).toBe(200);

    // Old token must now be rejected (tokenVersion mismatch)
    const oldRes = await request(app).get("/api/auth/me").set(authHeader(oldToken));
    expect(oldRes.status).toBe(401);
    expect(oldRes.body.message).toMatch(/revoked/i);

    // New token must work
    const newRes = await request(app).get("/api/auth/me").set(authHeader(res.body.token));
    expect(newRes.status).toBe(200);
  });

  it("K. cannot change another user's password by supplying target ID in payload", async () => {
    const victim = await User.create({ name: "VictimUser", email: "victim@example.com", password: BASE_PASSWORD, role: "customer" });
    await User.create({ name: "AttackerCust", email: "attacker@example.com", password: BASE_PASSWORD, role: "customer" });
    const attackerToken = await loginUser({ email: "attacker@example.com", password: BASE_PASSWORD });

    const res = await request(app)
      .put(endpoint)
      .set(authHeader(attackerToken))
      .send({
        id: victim._id.toString(),
        userId: victim._id.toString(),
        _id: victim._id.toString(),
        currentPassword: BASE_PASSWORD,
        newPassword: "attackerInjectedPass1",
      });
    expect(res.status).toBe(200);

    // Victim's password must remain unchanged
    const victimAfter = await User.findById(victim._id).select("+password");
    expect(await victimAfter.matchPassword(BASE_PASSWORD)).toBe(true);
    expect(await victimAfter.matchPassword("attackerInjectedPass1")).toBe(false);

    // Attacker's own password was changed
    const attackerAfter = await User.findOne({ email: "attacker@example.com" }).select("+password");
    expect(await attackerAfter.matchPassword("attackerInjectedPass1")).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. FORGOT PASSWORD FLOW
// ─────────────────────────────────────────────────────────────────────────────
describe("POST /api/auth/forgot-password", () => {
  const endpoint = "/api/auth/forgot-password";

  it("200 — nonexistent identifier returns generic message (no enumeration)", async () => {
    const res = await request(app).post(endpoint).send({ identifier: "doesnotexist" });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/eligible account/i);
    // Must not reveal account absence or expose OTP
    expect(JSON.stringify(res.body)).not.toMatch(/otp/i);
  });

  it("200 — missing identifier still returns generic message", async () => {
    const res = await request(app).post(endpoint).send({});
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/eligible account/i);
  });

  it("200 — valid username returns generic message (OTP generated, not in response)", async () => {
    const res = await request(app).post(endpoint).send({ identifier: "sa_fr" });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/eligible account/i);
    // OTP must NEVER be in the response body
    expect(JSON.stringify(res.body)).not.toMatch(/\d{6}/);
    // Verify OTP hash was stored in the DB
    const user = await User.findOne({ username: "sa_fr" }).select("+resetPasswordOtpHash +resetPasswordExpires");
    expect(user.resetPasswordOtpHash).toBeTruthy();
    expect(user.resetPasswordExpires.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("POST /api/auth/verify-reset-otp", () => {
  const forgotEndpoint = "/api/auth/forgot-password";
  const verifyEndpoint = "/api/auth/verify-reset-otp";
  const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");

  it("400 — missing fields", async () => {
    const res = await request(app).post(verifyEndpoint).send({ identifier: "sa_fr" });
    expect(res.status).toBe(400);
  });

  it("400 — non-numeric or wrong-length OTP", async () => {
    const res = await request(app).post(verifyEndpoint).send({ identifier: "sa_fr", otp: "abc" });
    expect(res.status).toBe(400);
  });

  it("400 — valid identifier but wrong OTP increments attempts", async () => {
    // Reset the user state
    await User.findOneAndUpdate(
      { username: "sa_fr" },
      { resetPasswordAttempts: 0 },
      { select: "+resetPasswordAttempts" }
    );
    await request(app).post(forgotEndpoint).send({ identifier: "sa_fr" });

    const res = await request(app).post(verifyEndpoint).send({ identifier: "sa_fr", otp: "000000" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid/i);

    const user = await User.findOne({ username: "sa_fr" }).select("+resetPasswordAttempts");
    expect(user.resetPasswordAttempts).toBe(1);
  });

  it("429 — 5 wrong OTPs invalidate the OTP", async () => {
    // Manually set attempts to 5 (already at limit) — next call hits the >= 5 guard
    // before even evaluating the OTP, and returns 429
    await User.findOneAndUpdate(
      { username: "admin_fr" },
      {
        resetPasswordOtpHash: sha256("999999"),
        resetPasswordExpires: new Date(Date.now() + 10 * 60 * 1000),
        resetPasswordAttempts: 5,
      }
    );

    // Any OTP value triggers the attempt-limit guard first
    const res = await request(app).post(verifyEndpoint).send({ identifier: "admin_fr", otp: "123456" });
    expect(res.status).toBe(429);
    expect(res.body.message).toMatch(/too many/i);

    // OTP must be cleared after hitting the limit
    const user = await User.findOne({ username: "admin_fr" }).select("+resetPasswordOtpHash");
    expect(user.resetPasswordOtpHash).toBeFalsy();
  });

  it("400 — expired OTP rejected", async () => {
    await User.findOneAndUpdate(
      { username: "staff_fr" },
      {
        resetPasswordOtpHash: sha256("111111"),
        resetPasswordExpires: new Date(Date.now() - 1000), // expired
        resetPasswordAttempts: 0,
      }
    );

    const res = await request(app).post(verifyEndpoint).send({ identifier: "staff_fr", otp: "111111" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });

  it("200 — valid OTP returns resetToken; OTP hash is cleared", async () => {
    // Manually set a known OTP
    const knownOtp = "482910";
    await User.findOneAndUpdate(
      { username: "sa_fr" },
      {
        resetPasswordOtpHash: sha256(knownOtp),
        resetPasswordExpires: new Date(Date.now() + 10 * 60 * 1000),
        resetPasswordAttempts: 0,
        resetPasswordTokenHash: undefined,
      }
    );

    const res = await request(app).post(verifyEndpoint).send({ identifier: "sa_fr", otp: knownOtp });
    expect(res.status).toBe(200);
    expect(res.body.resetToken).toBeTruthy();
    expect(res.body.message).toMatch(/verified/i);

    // OTP hash must be cleared
    const user = await User.findOne({ username: "sa_fr" }).select("+resetPasswordOtpHash +resetPasswordTokenHash");
    expect(user.resetPasswordOtpHash).toBeFalsy();
    expect(user.resetPasswordTokenHash).toBeTruthy(); // reset token hash stored
  });
});

describe("POST /api/auth/reset-password", () => {
  const resetEndpoint = "/api/auth/reset-password";
  const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");

  let testResetUser;
  let validResetToken;

  beforeEach(async () => {
    // Create a fresh user and pre-set a valid reset token for each test
    testResetUser = await User.findOneAndUpdate(
      { username: "sa_fr" },
      {
        resetPasswordOtpHash: undefined,
        resetPasswordAttempts: 0,
      },
      { new: true }
    );

    validResetToken = crypto.randomBytes(32).toString("hex");
    await User.findOneAndUpdate(
      { username: "sa_fr" },
      {
        resetPasswordTokenHash: sha256(validResetToken),
        resetPasswordExpires: new Date(Date.now() + 10 * 60 * 1000),
      }
    );
  });

  it("400 — missing fields", async () => {
    const res = await request(app).post(resetEndpoint).send({ identifier: "sa_fr", resetToken: validResetToken });
    expect(res.status).toBe(400);
  });

  it("400 — newPassword shorter than 6 chars", async () => {
    const res = await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: validResetToken, newPassword: "abc" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/6 characters/);
  });

  it("400 — wrong resetToken rejected", async () => {
    const res = await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: "totally-wrong-token", newPassword: "newpass123" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid/i);
  });

  it("400 — expired resetToken rejected", async () => {
    await User.findOneAndUpdate(
      { username: "sa_fr" },
      { resetPasswordExpires: new Date(Date.now() - 1000) }
    );
    const res = await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: validResetToken, newPassword: "newpass123" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/expired/i);
  });

  it("200 — valid resetToken resets password; old JWTs rejected; token cleared", async () => {
    // Capture a JWT before reset
    const oldToken = await loginUser({ username: "sa_fr", password: BASE_PASSWORD });

    const res = await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: validResetToken, newPassword: "branднewpass!" });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/reset successfully/i);
    // Must NOT return a JWT (per spec)
    expect(res.body.token).toBeUndefined();

    // Old JWT must be rejected
    const meRes = await request(app).get("/api/auth/me").set(authHeader(oldToken));
    expect(meRes.status).toBe(401);

    // Reset token must be cleared (single-use enforcement)
    const user = await User.findOne({ username: "sa_fr" }).select("+resetPasswordTokenHash");
    expect(user.resetPasswordTokenHash).toBeFalsy();

    // Restore the password for subsequent tests
    await User.findOneAndUpdate({ username: "sa_fr" }, { password: BASE_PASSWORD, $inc: { tokenVersion: 1 } });
    const restored = await User.findOne({ username: "sa_fr" });
    const bcrypt = require("bcryptjs");
    const salt = await bcrypt.genSalt(10);
    restored.password = await bcrypt.hash(BASE_PASSWORD, salt);
    await restored.save();
  });

  it("400 — reset token cannot be reused (single-use)", async () => {
    // Use the token once
    await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: validResetToken, newPassword: "firstnewpass1" });

    // Try to use it again — must fail
    const res = await request(app)
      .post(resetEndpoint)
      .send({ identifier: "sa_fr", resetToken: validResetToken, newPassword: "secondnewpass1" });
    expect(res.status).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────
describe("GET /api/notifications", () => {
  const endpoint = "/api/notifications";

  it("401 — unauthenticated", async () => {
    const res = await request(app).get(endpoint);
    expect(res.status).toBe(401);
  });

  it("200 — returns empty list when no notifications exist", async () => {
    const res = await request(app).get(endpoint).set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.notifications).toEqual([]);
    expect(res.body.unreadCount).toBe(0);
  });

  it("200 — returns only the authenticated user's notifications", async () => {
    // Create a notification for staff and another for admin — staff should only see its own
    await Notification.create({ recipient: staffId, title: "Staff Notif", message: "For staff" });
    await Notification.create({ recipient: adminId, title: "Admin Notif", message: "For admin" });

    const res = await request(app).get(endpoint).set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.notifications.length).toBe(1);
    expect(res.body.notifications[0].title).toBe("Staff Notif");
    expect(res.body.unreadCount).toBe(1);

    // Admin should only see its own notification
    const adminRes = await request(app).get(endpoint).set(authHeader(adminToken));
    expect(adminRes.body.notifications.length).toBe(1);
    expect(adminRes.body.notifications[0].title).toBe("Admin Notif");
  });

  it("200 — response fields contain id, title, message, isRead, createdAt", async () => {
    const res = await request(app).get(endpoint).set(authHeader(staffToken));
    expect(res.status).toBe(200);
    const n = res.body.notifications[0];
    expect(n.id).toBeTruthy();
    expect(n.title).toBeDefined();
    expect(n.message).toBeDefined();
    expect(n.isRead).toBeDefined();
    expect(n.createdAt).toBeDefined();
    // recipient field must NOT be exposed
    expect(n.recipient).toBeUndefined();
  });

  it("200 — unreadCount is accurate after creating more notifications", async () => {
    // Create a second notification for staff
    await Notification.create({ recipient: staffId, title: "Staff Notif 2", message: "Second" });

    const res = await request(app).get(endpoint).set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.unreadCount).toBe(res.body.notifications.filter((n) => !n.isRead).length);
  });
});

describe("PATCH /api/notifications/:id/read", () => {
  let staffNotifId;
  let adminNotifId;

  beforeAll(async () => {
    const sn = await Notification.create({ recipient: staffId, title: "To Mark", message: "mark me" });
    const an = await Notification.create({ recipient: adminId, title: "Admin Only", message: "admin only" });
    staffNotifId = sn._id.toString();
    adminNotifId = an._id.toString();
  });

  it("401 — unauthenticated", async () => {
    const res = await request(app).patch(`/api/notifications/${staffNotifId}/read`);
    expect(res.status).toBe(401);
  });

  it("404 — staff cannot mark admin's notification as read (IDOR protection)", async () => {
    const res = await request(app)
      .patch(`/api/notifications/${adminNotifId}/read`)
      .set(authHeader(staffToken));
    expect(res.status).toBe(404);
  });

  it("200 — user can mark own notification as read", async () => {
    const res = await request(app)
      .patch(`/api/notifications/${staffNotifId}/read`)
      .set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.notification.isRead).toBe(true);
  });

  it("400 — invalid ObjectId returns 400", async () => {
    const res = await request(app)
      .patch("/api/notifications/invalid-id/read")
      .set(authHeader(staffToken));
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/notifications/read-all", () => {
  it("401 — unauthenticated", async () => {
    const res = await request(app).patch("/api/notifications/read-all");
    expect(res.status).toBe(401);
  });

  it("200 — marks only the requesting user's notifications as read", async () => {
    // Create fresh unread notifications for staff and admin
    await Notification.create([
      { recipient: staffId, title: "Unread 1", message: "a" },
      { recipient: staffId, title: "Unread 2", message: "b" },
      { recipient: adminId, title: "Admin Unread", message: "c" },
    ]);

    const res = await request(app).patch("/api/notifications/read-all").set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(typeof res.body.markedCount).toBe("number");

    // Admin's unread notification must remain unread
    const adminUnread = await Notification.countDocuments({ recipient: adminId, isRead: false });
    expect(adminUnread).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. STAFF APP REVIEWS (read-only)
// ─────────────────────────────────────────────────────────────────────────────
describe("GET /api/admin/app-reviews (staff read access)", () => {
  // The resetPassword tests modify sa_fr's tokenVersion; refresh the token here.
  beforeAll(async () => {
    // Re-seed sa_fr with a known password so we can log back in
    const bcrypt = require("bcryptjs");
    const salt = await bcrypt.genSalt(10);
    const hashed = await bcrypt.hash(BASE_PASSWORD, salt);
    await User.findOneAndUpdate({ username: "sa_fr" }, { password: hashed, $inc: { tokenVersion: 1 } });
    superadminToken = await loginUser({ username: "sa_fr", password: BASE_PASSWORD });
  });
  let testReviewId;

  beforeAll(async () => {
    const r = await AppReview.create({ customerId, rating: 4, comment: "Great app!" });
    testReviewId = r._id.toString();
  });

  it("200 — staff can list app reviews", async () => {
    const res = await request(app).get("/api/admin/app-reviews").set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.reviews).toBeDefined();
  });

  it("200 — admin can list app reviews (regression)", async () => {
    const res = await request(app).get("/api/admin/app-reviews").set(authHeader(adminToken));
    expect(res.status).toBe(200);
  });

  it("200 — superadmin can list app reviews (regression)", async () => {
    const res = await request(app).get("/api/admin/app-reviews").set(authHeader(superadminToken));
    expect(res.status).toBe(200);
  });

  it("403 — customer cannot list app reviews", async () => {
    const res = await request(app).get("/api/admin/app-reviews").set(authHeader(customerToken));
    expect(res.status).toBe(403);
  });

  it("403 — staff CANNOT delete app reviews", async () => {
    const res = await request(app)
      .delete(`/api/admin/app-reviews/${testReviewId}`)
      .set(authHeader(staffToken));
    expect(res.status).toBe(403);
  });

  it("200 — admin CAN delete app reviews (regression)", async () => {
    const r2 = await AppReview.create({ customerId, rating: 3, comment: "To delete" });
    const res = await request(app)
      .delete(`/api/admin/app-reviews/${r2._id}`)
      .set(authHeader(adminToken));
    expect(res.status).toBe(200);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. STAFF REFERRALS (read-only)
// ─────────────────────────────────────────────────────────────────────────────
describe("Referral read access for staff", () => {
  let referralId;

  beforeAll(async () => {
    // Create a minimal referral record
    const r = await Referral.create({ referrerId: adminId, referredId: customerId, referralCode: "REFTEST01" });
    referralId = r._id.toString();
  });

  it("200 — staff can list referrals via GET /api/admin/referrals", async () => {
    const res = await request(app).get("/api/admin/referrals").set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.referrals).toBeDefined();
  });

  it("200 — staff can get a referral detail via GET /api/admin/referrals/:id", async () => {
    const res = await request(app).get(`/api/admin/referrals/${referralId}`).set(authHeader(staffToken));
    expect(res.status).toBe(200);
    expect(res.body.referral).toBeDefined();
  });

  it("403 — staff CANNOT access referral settings", async () => {
    const res = await request(app).get("/api/admin/referrals/settings").set(authHeader(staffToken));
    expect(res.status).toBe(403);
  });

  it("403 — staff CANNOT update referral settings", async () => {
    const res = await request(app)
      .put("/api/admin/referrals/settings")
      .set(authHeader(staffToken))
      .send({ enabled: false });
    expect(res.status).toBe(403);
  });

  it("200 — admin can list referrals (regression)", async () => {
    const res = await request(app).get("/api/admin/referrals").set(authHeader(adminToken));
    expect(res.status).toBe(200);
  });

  it("200 — superadmin can list referrals (regression)", async () => {
    const res = await request(app).get("/api/admin/referrals").set(authHeader(superadminToken));
    expect(res.status).toBe(200);
  });

  it("200 — admin can access referral settings (regression)", async () => {
    const res = await request(app).get("/api/admin/referrals/settings").set(authHeader(adminToken));
    expect(res.status).toBe(200);
  });

  it("403 — customer cannot list referrals", async () => {
    const res = await request(app).get("/api/admin/referrals").set(authHeader(customerToken));
    expect(res.status).toBe(403);
  });
});
