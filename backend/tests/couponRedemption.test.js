const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Coupon = require("../models/Coupon");

let mongod;
let customerTokens = [];
let customerIds = [];
const auth = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  process.env.JWT_SECRET = "coupon-redemption-tests";
  process.env.JWT_EXPIRES_IN = "1d";
  for (let i = 0; i < 7; i++) {
    const email = `coupon-redemption-${i}@example.com`;
    const user = await User.create({ name: `Coupon Customer ${i}`, email, password: "password123", role: "customer" });
    customerIds.push(user._id);
    const login = await request(app).post("/api/auth/login").send({ email, password: "password123" });
    customerTokens.push(login.body.token);
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => Coupon.deleteMany({}));

const validate = (token, code, orderAmount = 100) => request(app)
  .post("/api/coupons/validate").set(auth(token)).send({ code, orderAmount });

describe("per-customer coupon redemption", () => {
  test("unlimited coupons can be used by different customers, but not twice by one customer", async () => {
    await Coupon.create({ code: "SAVE10", discountValue: 10 });
    expect((await validate(customerTokens[0], "SAVE10")).status).toBe(200);
    await Coupon.findOneAndUpdate({ code: "SAVE10" }, { $inc: { usedCount: 1 }, $addToSet: { usedBy: customerIds[0] } });
    const repeat = await validate(customerTokens[0], "SAVE10");
    expect(repeat.status).toBe(400);
    expect(repeat.body.message).toMatch(/already used/i);
    expect((await validate(customerTokens[1], "SAVE10")).status).toBe(200);
  });

  test("global usage limits allow the configured number and reject the next customer", async () => {
    const oneUse = await Coupon.create({ code: "SINGLE", discountValue: 10, usageLimit: 1 });
    await Coupon.updateOne({ _id: oneUse._id }, { $inc: { usedCount: 1 }, $addToSet: { usedBy: customerIds[0] } });
    expect((await validate(customerTokens[1], "SINGLE")).status).toBe(400);

    const fiveUses = await Coupon.create({ code: "FIVE", discountValue: 10, usageLimit: 5 });
    for (let i = 0; i < 5; i++) {
      const updated = await Coupon.findOneAndUpdate(
        { _id: fiveUses._id, usedCount: { $lt: 5 }, usedBy: { $ne: customerIds[i] } },
        { $inc: { usedCount: 1 }, $addToSet: { usedBy: customerIds[i] } }, { new: true }
      );
      expect(updated).toBeTruthy();
      expect((await validate(customerTokens[i], "FIVE")).status).toBe(400);
    }
    expect((await validate(customerTokens[5], "FIVE")).status).toBe(400);
  });

  test("minimum order, expiry, and inactive checks remain enforced", async () => {
    await Coupon.create({ code: "MINIMUM", discountValue: 10, minOrderAmount: 200 });
    await Coupon.create({ code: "EXPIRED", discountValue: 10, validUntil: new Date(Date.now() - 60_000) });
    await Coupon.create({ code: "INACTIVE", discountValue: 10, isActive: false });
    expect((await validate(customerTokens[0], "MINIMUM", 100)).status).toBe(400);
    expect((await validate(customerTokens[0], "MINIMUM", 200)).status).toBe(200);
    expect((await validate(customerTokens[0], "EXPIRED")).status).toBe(400);
    expect((await validate(customerTokens[0], "INACTIVE")).status).toBe(404);
  });

  test("validation requires an authenticated customer", async () => {
    const response = await request(app).post("/api/coupons/validate").send({ code: "SAVE10", orderAmount: 100 });
    expect(response.status).toBe(401);
  });
});
