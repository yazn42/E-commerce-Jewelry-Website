const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Cart = require("../models/Cart");
const CartItem = require("../models/CartItem");
const Coupon = require("../models/Coupon");
const Referral = require("../models/Referral");
const ReferralSettings = require("../models/ReferralSettings");
const Notification = require("../models/Notification");
const {
  executeOrderCancellation,
  recoverIncompleteCancellations,
  runRecoveryPass,
  startPeriodicRecovery,
  stopPeriodicRecovery,
} = require("../utils/cancellationHelper");

let mongod;
const TEST_PASSWORD = "password123";

let adminToken, customerToken, otherCustomerToken, staffToken;
let customerId, otherCustomerId, referrerId;
let categoryId, productId, outOfStockProdId;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const createCartAndOrder = async (token, userObjId, prodId, quantity = 1, couponCode = undefined) => {
  const prod = await Product.findById(prodId);
  const cart = await Cart.findOneAndUpdate(
    { userId: userObjId },
    { userId: userObjId },
    { upsert: true, new: true }
  );
  await CartItem.deleteMany({ cartId: cart._id });
  await CartItem.create({
    cartId: cart._id,
    productId: prod._id,
    quantity,
    price: prod.price,
  });

  const body = {
    shippingAddress: {
      street: "123 Test St",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
    },
    phone: "9123456789",
  };
  if (couponCode) body.couponCode = couponCode;

  const res = await request(app)
    .post("/api/orders")
    .set(authHeader(token))
    .send(body);

  return res.body.order;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-order-cancel";
  process.env.JWT_EXPIRES_IN = "1d";

  // Referral settings
  await ReferralSettings.findOneAndUpdate(
    { key: "default" },
    {
      enabled: true,
      referrerRewardPoints: 100,
      refereeDiscountType: "fixed",
      refereeDiscountValue: 50,
      minimumOrderAmount: 100,
    },
    { upsert: true, new: true }
  );

  // Users
  await User.create({
    name: "Admin User",
    username: "cancel_admin",
    password: TEST_PASSWORD,
    role: "admin",
  });

  await User.create({
    name: "Staff User",
    username: "cancel_staff",
    password: TEST_PASSWORD,
    role: "staff",
  });

  const referrer = await User.create({
    name: "Referrer User",
    email: "referrer@cancel.test",
    phone: "9000000000",
    password: TEST_PASSWORD,
    role: "customer",
    referralCode: "REFCANCEL01",
    rewardPoints: 0,
  });
  referrerId = referrer._id.toString();

  const cust = await User.create({
    name: "Customer One",
    email: "customer1@cancel.test",
    phone: "9000000001",
    password: TEST_PASSWORD,
    role: "customer",
    address: { street: "1 Main Rd", city: "Mumbai", state: "Maharashtra", pincode: "400001" },
  });
  customerId = cust._id.toString();

  const otherCust = await User.create({
    name: "Customer Two",
    email: "customer2@cancel.test",
    phone: "9000000002",
    password: TEST_PASSWORD,
    role: "customer",
    address: { street: "2 Side Rd", city: "Mumbai", state: "Maharashtra", pincode: "400002" },
  });
  otherCustomerId = otherCust._id.toString();

  // Tokens
  const adminRes = await request(app).post("/api/auth/login").send({ username: "cancel_admin", password: TEST_PASSWORD });
  adminToken = adminRes.body.token;

  const staffRes = await request(app).post("/api/auth/login").send({ username: "cancel_staff", password: TEST_PASSWORD });
  staffToken = staffRes.body.token;

  const custRes = await request(app).post("/api/auth/login").send({ email: "customer1@cancel.test", password: TEST_PASSWORD });
  customerToken = custRes.body.token;

  const otherCustRes = await request(app).post("/api/auth/login").send({ email: "customer2@cancel.test", password: TEST_PASSWORD });
  otherCustomerToken = otherCustRes.body.token;

  // Category + Product
  const cat = await Category.create({ name: "Cancellation Jewelry" });
  categoryId = cat._id.toString();

  const prod = await Product.create({
    name: "Emerald Ring",
    description: "Elegant green ring",
    price: 5000,
    stock: 50,
    category: cat._id,
    available: true,
  });
  productId = prod._id.toString();

  const oosProd = await Product.create({
    name: "Ruby Pendant",
    description: "Scarlet gemstone",
    price: 3000,
    stock: 5,
    category: cat._id,
    available: true,
  });
  outOfStockProdId = oosProd._id.toString();
});

afterAll(async () => {
  stopPeriodicRecovery();
  await mongoose.disconnect();
  await mongod.stop();
});

// =============================================================================
// PART A: CUSTOMER ORDER CANCELLATION TESTS
// =============================================================================

describe("Customer Order Cancellation (PATCH /api/orders/:id/cancel)", () => {
  test("1. Successful cancellation of an Order Placed order", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
    expect(order.orderStatus).toBe("Order Placed");

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/cancelled successfully/i);
    expect(res.body.order.orderStatus).toBe("Cancelled");
    expect(res.body.order.cancelledAt).toBeDefined();

    const dbOrder = await Order.findById(order._id);
    expect(dbOrder.orderStatus).toBe("Cancelled");
  });

  test("2. Successful cancellation of a Confirmed order", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    // Admin confirms order
    await Order.findByIdAndUpdate(order._id, { orderStatus: "Confirmed" });

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body.order.orderStatus).toBe("Cancelled");
  });

  test("3. Unauthenticated request returns 401", async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const res = await request(app).patch(`/api/orders/${fakeId}/cancel`);
    expect(res.status).toBe(401);
  });

  test("4. Invalid order ID format returns 400", async () => {
    const res = await request(app)
      .patch("/api/orders/not-a-valid-id/cancel")
      .set(authHeader(customerToken));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid order id/i);
  });

  test("5. Nonexistent order returns 404", async () => {
    const nonExistentId = new mongoose.Types.ObjectId().toString();
    const res = await request(app)
      .patch(`/api/orders/${nonExistentId}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/order not found/i);
  });

  test("6. Attempting to cancel another customer's order returns 404", async () => {
    const otherCustObjId = mongoose.Types.ObjectId.createFromHexString(otherCustomerId);
    const otherOrder = await createCartAndOrder(otherCustomerToken, otherCustObjId, productId, 1);

    const res = await request(app)
      .patch(`/api/orders/${otherOrder._id}/cancel`)
      .set(authHeader(customerToken)); // Customer 1 attempts to cancel Customer 2's order

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/order not found/i);

    // Verify order was not cancelled
    const checkOrder = await Order.findById(otherOrder._id);
    expect(checkOrder.orderStatus).toBe("Order Placed");
  });

  test("7. Shipped order cannot be cancelled by customer (400)", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
    await Order.findByIdAndUpdate(order._id, { orderStatus: "Shipped" });

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot cancel order with status 'Shipped'/i);
  });

  test("8. Delivered order cannot be cancelled by customer (400)", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
    await Order.findByIdAndUpdate(order._id, { orderStatus: "Delivered" });

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot cancel order with status 'Delivered'/i);
  });

  test("9. Already-cancelled order returns 400", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    // Cancel once
    const firstRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));
    expect(firstRes.status).toBe(200);

    // Cancel again
    const secondRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));
    expect(secondRes.status).toBe(400);
    expect(secondRes.body.message).toMatch(/already been cancelled/i);
  });

  test("10. Processing order rejection according to business rules (400)", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
    await Order.findByIdAndUpdate(order._id, { orderStatus: "Processing" });

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot cancel order with status 'Processing'/i);
  });

  test("11. Concurrent cancellation requests resolve with exactly one 200 and one 409", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    const [res1, res2] = await Promise.all([
      request(app).patch(`/api/orders/${order._id}/cancel`).set(authHeader(customerToken)),
      request(app).patch(`/api/orders/${order._id}/cancel`).set(authHeader(customerToken)),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  test("12. Inventory is restored exactly once including Out of Stock reactivation", async () => {
    const prodBefore = await Product.findById(outOfStockProdId);
    const initialStock = prodBefore.stock; // e.g. 5

    // Order all remaining stock
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, outOfStockProdId, initialStock);

    const prodAfterOrder = await Product.findById(outOfStockProdId);
    expect(prodAfterOrder.stock).toBe(0);

    // Manually mark Out of Stock if stock hit 0
    await Product.findByIdAndUpdate(outOfStockProdId, { status: "Out of Stock", available: false });

    // Cancel order
    const cancelRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));
    expect(cancelRes.status).toBe(200);

    const prodAfterCancel = await Product.findById(outOfStockProdId);
    expect(prodAfterCancel.stock).toBe(initialStock);
    expect(prodAfterCancel.status).toBe("Active");
    expect(prodAfterCancel.available).toBe(true);
  });

  test("13. Coupon usage is reversed exactly once on eligible cancellation", async () => {
    const coupon = await Coupon.create({
      code: "CANCELTEST10",
      discountType: "percentage",
      discountValue: 10,
      minOrderAmount: 100,
      usageLimit: 10,
      usedCount: 0,
      isActive: true,
    });

    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1, "CANCELTEST10");

    const couponAfterOrder = await Coupon.findById(coupon._id);
    expect(couponAfterOrder.usedCount).toBe(1);

    // Cancel order
    const cancelRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));
    expect(cancelRes.status).toBe(200);

    const couponAfterCancel = await Coupon.findById(coupon._id);
    expect(couponAfterCancel.usedCount).toBe(0);
  });

  test("14. Referral reward points are reversed exactly once on cancellation", async () => {
    // Setup referral
    const newCust = await User.create({
      name: "Referee User",
      email: "referee@cancel.test",
      phone: "9123456788",
      password: TEST_PASSWORD,
      role: "customer",
    });
    const newCustLogin = await request(app).post("/api/auth/login").send({ email: "referee@cancel.test", password: TEST_PASSWORD });
    const newCustToken = newCustLogin.body.token;

    const ref = await Referral.create({
      referrerId: new mongoose.Types.ObjectId(referrerId),
      referredId: newCust._id,
      referralCode: "REFCANCEL01",
      status: "Completed",
      referrerRewardPoints: 100,
      rewardGivenAt: new Date(),
    });

    // Credit referrer
    await User.findByIdAndUpdate(referrerId, {
      $inc: { rewardPoints: 100 },
      $addToSet: { creditedReferrals: ref._id },
    });

    const order = await createCartAndOrder(newCustToken, newCust._id, productId, 1);
    await Order.findByIdAndUpdate(order._id, { referralId: ref._id, orderStatus: "Confirmed" });
    ref.firstOrderId = order._id;
    await ref.save();

    const referrerBefore = await User.findById(referrerId);
    expect(referrerBefore.rewardPoints).toBe(100);

    // Customer cancels order
    const cancelRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(newCustToken));
    expect(cancelRes.status).toBe(200);

    const refAfter = await Referral.findById(ref._id);
    expect(refAfter.status).toBe("Cancelled");

    const referrerAfter = await User.findById(referrerId).select("+creditedReferrals");
    expect(referrerAfter.rewardPoints).toBe(0);
    expect(referrerAfter.creditedReferrals).not.toContainEqual(ref._id);
  });

  test("15. Customer notification is created on cancellation", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    const notifsBefore = await Notification.countDocuments({ recipient: custObjId });

    await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    const notifsAfter = await Notification.countDocuments({ recipient: custObjId });
    expect(notifsAfter).toBeGreaterThan(notifsBefore);

    const latestNotif = await Notification.findOne({ recipient: custObjId }).sort({ createdAt: -1 });
    expect(latestNotif.message).toMatch(/cancelled/i);
  });

  test("16. Idempotent recovery after simulated partial failure", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    // Simulate partial failure: Order was marked Cancelled, but side effects had not run
    await Order.findByIdAndUpdate(order._id, {
      orderStatus: "Cancelled",
      cancellationState: {
        stockRestored: false,
        couponReversed: false,
        referralCancelled: false,
        notified: false,
      },
    });

    const prodBefore = await Product.findById(productId);
    const stockBefore = prodBefore.stock;

    // Retry cancellation request
    const retryRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.message).toMatch(/recovered successfully/i);

    const prodAfter = await Product.findById(productId);
    expect(prodAfter.stock).toBe(stockBefore + 1);

    const finalOrder = await Order.findById(order._id);
    expect(finalOrder.cancellationState.stockRestored).toBe(true);
  });
});

// =============================================================================
// PART B: COD AND PREPAID PAYMENTS
// =============================================================================

describe("Payment Handling on Cancelled Orders", () => {
  test("17. COD order cancellation keeps paymentStatus=Unpaid without refund", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
    expect(order.paymentStatus).toBe("Unpaid");

    const cancelRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.paymentStatus).toBe("Unpaid");
    expect(cancelRes.body.order.orderStatus).toBe("Cancelled");
    expect(cancelRes.body.refundNote).toBeUndefined();
  });

  test("18. Paid online order cancellation preserves paymentStatus=Paid and provides refund note", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    // Pay online
    const payRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: order._id });
    expect(payRes.status).toBe(200);

    const cancelRes = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.paymentStatus).toBe("Paid");
    expect(cancelRes.body.order.orderStatus).toBe("Cancelled");
    expect(cancelRes.body.refundNote).toMatch(/administrative review/i);
  });

  test("19. Payment attempts against cancelled orders remain rejected (400)", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(customerToken));

    const payRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: order._id });

    expect(payRes.status).toBe(400);
    expect(payRes.body.message).toMatch(/cannot pay for a cancelled order/i);
  });
});

// =============================================================================
// PART C: AVAILABLE COUPONS ENDPOINT
// =============================================================================

describe("Customer Available Coupons (GET /api/coupons/available)", () => {
  beforeEach(async () => {
    await Coupon.deleteMany({});
  });

  test("20. Returns active, unexpired coupons with customer-safe fields", async () => {
    await Coupon.create({
      code: "FESTIVE25",
      discountType: "percentage",
      discountValue: 25,
      minOrderAmount: 1000,
      maxDiscount: 500,
      validFrom: new Date(Date.now() - 3600000),
      validUntil: new Date(Date.now() + 86400000),
      usageLimit: 50,
      usedCount: 2,
      isActive: true,
    });

    const res = await request(app).get("/api/coupons/available");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.coupons)).toBe(true);
    expect(res.body.coupons.length).toBe(1);

    const c = res.body.coupons[0];
    expect(c.code).toBe("FESTIVE25");
    expect(c.discountType).toBe("percentage");
    expect(c.discountValue).toBe(25);
    expect(c.minOrderAmount).toBe(1000);
    expect(c.maxDiscount).toBe(500);

    // Must not expose internal usage metrics
    expect(c.usedCount).toBeUndefined();
    expect(c.usageLimit).toBeUndefined();
    expect(c.isActive).toBeUndefined();
  });

  test("21. Inactive coupon is excluded from available listing", async () => {
    await Coupon.create({
      code: "INACTIVE99",
      discountType: "fixed",
      discountValue: 100,
      isActive: false,
    });

    const res = await request(app).get("/api/coupons/available");
    expect(res.status).toBe(200);
    expect(res.body.coupons).toEqual([]);
  });

  test("22. Future coupon (validFrom > now) is excluded from available listing", async () => {
    await Coupon.create({
      code: "FUTURE2027",
      discountType: "fixed",
      discountValue: 50,
      validFrom: new Date(Date.now() + 86400000 * 30),
      isActive: true,
    });

    const res = await request(app).get("/api/coupons/available");
    expect(res.status).toBe(200);
    expect(res.body.coupons).toEqual([]);
  });

  test("23. Expired coupon (validUntil < now) is excluded from available listing", async () => {
    await Coupon.create({
      code: "EXPIREDYESTERDAY",
      discountType: "fixed",
      discountValue: 50,
      validUntil: new Date(Date.now() - 3600000),
      isActive: true,
    });

    const res = await request(app).get("/api/coupons/available");
    expect(res.status).toBe(200);
    expect(res.body.coupons).toEqual([]);
  });

  test("24. Exhausted coupon (usedCount >= usageLimit) is excluded from available listing", async () => {
    await Coupon.create({
      code: "EXHAUSTED100",
      discountType: "fixed",
      discountValue: 50,
      usageLimit: 10,
      usedCount: 10,
      isActive: true,
    });

    const res = await request(app).get("/api/coupons/available");
    expect(res.status).toBe(200);
    expect(res.body.coupons).toEqual([]);
  });
});

// =============================================================================
// PART D: SERVER-SIDE COUPON VALIDATION & ORDER TOTALS
// =============================================================================

describe("Server-Side Coupon Validation & Order Totals", () => {
  beforeEach(async () => {
    await Coupon.deleteMany({});
  });

  test("25. Minimum purchase enforcement rejects below threshold", async () => {
    await Coupon.create({
      code: "MINORDER1000",
      discountType: "fixed",
      discountValue: 100,
      minOrderAmount: 10000,
      isActive: true,
    });

    // Validate endpoint checks minimum
    const valRes = await request(app)
      .post("/api/coupons/validate")
      .set(authHeader(customerToken))
      .send({ code: "MINORDER1000", orderAmount: 5000 });

    expect(valRes.status).toBe(400);
    expect(valRes.body.message).toMatch(/at least 10000/i);

    // Checkout endpoint also enforces minimum
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({
      cartId: cart._id,
      productId: new mongoose.Types.ObjectId(productId),
      quantity: 1, // 1 * 5000 = 5000 < 10000
      price: 5000,
    });

    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
        phone: "9123456789",
        couponCode: "MINORDER1000",
      });

    expect(orderRes.status).toBe(400);
    expect(orderRes.body.message).toMatch(/does not meet the order minimum/i);
  });

  test("26. Fixed and percentage discount calculations", async () => {
    await Coupon.create({
      code: "FIXED200",
      discountType: "fixed",
      discountValue: 200,
      minOrderAmount: 500,
      isActive: true,
    });

    const valFixed = await request(app)
      .post("/api/coupons/validate")
      .set(authHeader(customerToken))
      .send({ code: "FIXED200", orderAmount: 5000 });

    expect(valFixed.status).toBe(200);
    expect(valFixed.body.discountAmount).toBe(200);
    expect(valFixed.body.finalAmount).toBe(4800);

    await Coupon.create({
      code: "PERC20",
      discountType: "percentage",
      discountValue: 20,
      minOrderAmount: 500,
      isActive: true,
    });

    const valPerc = await request(app)
      .post("/api/coupons/validate")
      .set(authHeader(customerToken))
      .send({ code: "PERC20", orderAmount: 5000 });

    expect(valPerc.status).toBe(200);
    expect(valPerc.body.discountAmount).toBe(1000); // 20% of 5000
    expect(valPerc.body.finalAmount).toBe(4000);
  });

  test("27. Maximum discount cap is enforced on percentage coupon", async () => {
    await Coupon.create({
      code: "MAXCAP100",
      discountType: "percentage",
      discountValue: 50, // 50% of 5000 = 2500, but cap is 300
      maxDiscount: 300,
      minOrderAmount: 500,
      isActive: true,
    });

    const valRes = await request(app)
      .post("/api/coupons/validate")
      .set(authHeader(customerToken))
      .send({ code: "MAXCAP100", orderAmount: 5000 });

    expect(valRes.status).toBe(200);
    expect(valRes.body.discountAmount).toBe(300);
    expect(valRes.body.finalAmount).toBe(4700);
  });

  test("28. Global usage limit enforcement prevents checkout once exhausted", async () => {
    const coupon = await Coupon.create({
      code: "ONETIMEONLY",
      discountType: "fixed",
      discountValue: 100,
      usageLimit: 1,
      usedCount: 0,
      isActive: true,
    });

    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order1 = await createCartAndOrder(customerToken, custObjId, productId, 1, "ONETIMEONLY");
    expect(order1).toBeDefined();

    const couponAfter = await Coupon.findById(coupon._id);
    expect(couponAfter.usedCount).toBe(1);

    // Second checkout with same coupon must be rejected
    const otherCustObjId = mongoose.Types.ObjectId.createFromHexString(otherCustomerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: otherCustObjId },
      { userId: otherCustObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({
      cartId: cart._id,
      productId: new mongoose.Types.ObjectId(productId),
      quantity: 1,
      price: 5000,
    });

    const order2Res = await request(app)
      .post("/api/orders")
      .set(authHeader(otherCustomerToken))
      .send({
        shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
        phone: "9123456789",
        couponCode: "ONETIMEONLY",
      });

    expect(order2Res.status).toBe(400);
    expect(order2Res.body.message).toMatch(/exhausted|usage limit reached/i);
  });

  test("29. Client-provided discount or manipulated totalAmount are completely ignored", async () => {
    await Coupon.create({
      code: "REAL10",
      discountType: "fixed",
      discountValue: 10,
      isActive: true,
    });

    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({
      cartId: cart._id,
      productId: new mongoose.Types.ObjectId(productId),
      quantity: 1,
      price: 5000,
    });

    // Client maliciously sends totalAmount: 1 and couponDiscount: 4999
    const orderRes = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
        phone: "9123456789",
        couponCode: "REAL10",
        totalAmount: 1,
        couponDiscount: 4999,
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.totalAmount).toBe(4990); // 5000 - 10 = 4990
    expect(orderRes.body.order.couponDiscount).toBe(10);
  });

  test("30. Concurrent checkout requests cannot exceed coupon usageLimit", async () => {
    await Coupon.create({
      code: "CONCURRENTLIMIT1",
      discountType: "fixed",
      discountValue: 100,
      usageLimit: 1,
      usedCount: 0,
      isActive: true,
    });

    // Setup carts for both users
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const otherCustObjId = mongoose.Types.ObjectId.createFromHexString(otherCustomerId);

    const cart1 = await Cart.findOneAndUpdate({ userId: custObjId }, { userId: custObjId }, { upsert: true, new: true });
    await CartItem.deleteMany({ cartId: cart1._id });
    await CartItem.create({ cartId: cart1._id, productId: new mongoose.Types.ObjectId(productId), quantity: 1, price: 5000 });

    const cart2 = await Cart.findOneAndUpdate({ userId: otherCustObjId }, { userId: otherCustObjId }, { upsert: true, new: true });
    await CartItem.deleteMany({ cartId: cart2._id });
    await CartItem.create({ cartId: cart2._id, productId: new mongoose.Types.ObjectId(productId), quantity: 1, price: 5000 });

    const [res1, res2] = await Promise.all([
      request(app).post("/api/orders").set(authHeader(customerToken)).send({
        shippingAddress: { street: "1 St", city: "C", state: "S", pincode: "111111" },
        phone: "9123456789",
        couponCode: "CONCURRENTLIMIT1",
      }),
      request(app).post("/api/orders").set(authHeader(otherCustomerToken)).send({
        shippingAddress: { street: "2 St", city: "C", state: "S", pincode: "222222" },
        phone: "9123456788",
        couponCode: "CONCURRENTLIMIT1",
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const couponDoc = await Coupon.findOne({ code: "CONCURRENTLIMIT1" });
    expect(couponDoc.usedCount).toBe(1);
  });
});

// =============================================================================
// REGRESSION: ADMIN CANCELLATION & STAFF DISPATCH/DELIVER
// =============================================================================

describe("Regression: Admin Cancellation & Staff Workflows", () => {
  test("31. Admin order cancellation via PUT /api/admin/orders/:id/status continues to work", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    const res = await request(app)
      .put(`/api/admin/orders/${order._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Cancelled" });

    expect(res.status).toBe(200);
    expect(res.body.order.orderStatus).toBe("Cancelled");

    const dbOrder = await Order.findById(order._id);
    expect(dbOrder.orderStatus).toBe("Cancelled");
  });

  test("32. Staff can dispatch and deliver orders", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    // Advance to Processing first so dispatch is valid
    await Order.findByIdAndUpdate(order._id, { orderStatus: "Processing" });

    // Staff dispatches
    const dispatchRes = await request(app)
      .patch(`/api/staff/orders/${order._id}/dispatch`)
      .set(authHeader(staffToken))
      .send({ courier: "SpeedPost", trackingNumber: "SP-12345" });

    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.order.orderStatus).toBe("Shipped");

    // Staff delivers
    const deliverRes = await request(app)
      .patch(`/api/staff/orders/${order._id}/deliver`)
      .set(authHeader(staffToken));

    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.order.orderStatus).toBe("Delivered");
  });

  test("33. Staff cannot call customer cancel endpoint (403)", async () => {
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

    const res = await request(app)
      .patch(`/api/orders/${order._id}/cancel`)
      .set(authHeader(staffToken));

    expect(res.status).toBe(403);
  });

  describe("Part 6: Failure Modes, Idempotency, and Automatic Recovery", () => {
    test("34. Inventory: Simulated failure before stock restoration recovers correctly", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 2);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      // Simulate order marked Cancelled, but stock restoration not yet run
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      const orderDoc = await Order.findById(order._id);
      await executeOrderCancellation(orderDoc);

      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 2);

      const updatedOrder = await Order.findById(order._id);
      expect(updatedOrder.cancellationState.stockRestored).toBe(true);
      expect(updatedOrder.cancellationState.restoredItems.length).toBeGreaterThan(0);
    });

    test("35. Inventory: Crash after stock restoration before completion marker does not double-restore", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 2);
      const items = await OrderItem.find({ orderId: order._id });
      const item = items[0];

      // Simulate crash: Product already incremented stock and recorded restoredOrderItems,
      // but Order cancellationState was NOT updated yet
      await Product.findByIdAndUpdate(productId, {
        $inc: { stock: item.quantity },
        $addToSet: { restoredOrderItems: item._id },
      });

      const prodAfterCrash = await Product.findById(productId);
      const stockAfterCrash = prodAfterCrash.stock;

      // Order is Cancelled, but has restoredItems: [] and stockRestored: false
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      const orderDoc = await Order.findById(order._id);
      await executeOrderCancellation(orderDoc);

      // Stock must NOT have incremented a second time
      const prodAfterRecovery = await Product.findById(productId);
      expect(prodAfterRecovery.stock).toBe(stockAfterCrash);

      // Order must now record completed restoration
      const recoveredOrder = await Order.findById(order._id);
      expect(recoveredOrder.cancellationState.stockRestored).toBe(true);
      expect(recoveredOrder.cancellationState.restoredItems).toContainEqual(item._id);
    });

    test("36. Inventory: Missing/deleted product handled safely with manual review discrepancy", async () => {
      const fakeProdId = new mongoose.Types.ObjectId();
      const fakeOrder = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
      });
      const fakeItem = await OrderItem.create({
        orderId: fakeOrder._id,
        productId: fakeProdId,
        productName: "Deleted Product",
        quantity: 1,
        price: 1000,
      });

      await expect(executeOrderCancellation(fakeOrder)).resolves.not.toThrow();

      const updated = await Order.findById(fakeOrder._id);
      expect(updated.cancellationState.requiresManualReview).toBe(true);
      expect(updated.cancellationState.unrestoredItems).toContainEqual(fakeItem._id);
      expect(updated.cancellationState.discrepancies.length).toBeGreaterThan(0);
      expect(updated.cancellationState.discrepancies[0].type).toBe("missing_product");
      expect(updated.cancellationState.stockRestored).toBe(false);
    });

    test("37. Inventory: Concurrent recovery attempts do not duplicate stock restoration", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 3);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      const orderDoc = await Order.findById(order._id);
      await Promise.all([
        executeOrderCancellation(orderDoc),
        executeOrderCancellation(orderDoc),
      ]);

      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 3);
    });

    test("38. Coupons: Simulated failure before decrement reverses usedCount once", async () => {
      const couponCode = "FAILBEFORE10";
      await Coupon.create({
        code: couponCode,
        discountType: "fixed",
        discountValue: 100,
        usedCount: 1,
        isActive: true,
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        couponCode,
        couponDiscount: 100,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { couponReversed: false },
      });

      await executeOrderCancellation(order);

      const cAfter = await Coupon.findOne({ code: couponCode });
      expect(cAfter.usedCount).toBe(0);

      const oAfter = await Order.findById(order._id);
      expect(oAfter.cancellationState.couponReversed).toBe(true);
    });

    test("39. Coupons: Crash after decrement before completion marker does not double-decrement", async () => {
      const couponCode = "CRASHDECR10";
      const order = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        couponCode,
        couponDiscount: 100,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { couponReversed: false },
      });

      // Simulate crash: Coupon already decremented usedCount and added reversedOrders,
      // but Order couponReversed was NOT saved
      await Coupon.create({
        code: couponCode,
        discountType: "fixed",
        discountValue: 100,
        usedCount: 0,
        reversedOrders: [order._id],
        isActive: true,
      });

      // Run recovery
      await executeOrderCancellation(order);

      const cAfter = await Coupon.findOne({ code: couponCode });
      // usedCount must NOT have been decremented below 0
      expect(cAfter.usedCount).toBe(0);

      const oAfter = await Order.findById(order._id);
      expect(oAfter.cancellationState.couponReversed).toBe(true);
    });

    test("40. Coupons: Missing coupon handled safely with discrepancy record", async () => {
      const order = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        couponCode: "NONEXISTENT_CPN",
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { couponReversed: false },
      });

      await expect(executeOrderCancellation(order)).resolves.not.toThrow();

      const oAfter = await Order.findById(order._id);
      expect(oAfter.cancellationState.requiresManualReview).toBe(true);
      expect(oAfter.cancellationState.discrepancies.length).toBeGreaterThan(0);
      expect(oAfter.cancellationState.discrepancies[0].type).toBe("missing_coupon");
      expect(oAfter.cancellationState.couponReversed).toBe(false);
    });

    test("41. Coupons: Concurrent recovery attempts do not double-decrement", async () => {
      const couponCode = "CONCURRENT_CPN";
      await Coupon.create({
        code: couponCode,
        discountType: "fixed",
        discountValue: 50,
        usedCount: 1,
        isActive: true,
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        couponCode,
        couponDiscount: 50,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { couponReversed: false },
      });

      await Promise.all([
        executeOrderCancellation(order),
        executeOrderCancellation(order),
      ]);

      const cAfter = await Coupon.findOne({ code: couponCode });
      expect(cAfter.usedCount).toBe(0);

      const oAfter = await Order.findById(order._id);
      expect(oAfter.cancellationState.couponReversed).toBe(true);
    });

    test("42. Referrals: Failure after referral cancellation before user update recovers clawback", async () => {
      const refUser = await User.create({
        name: "Ref User 42",
        email: "ref42@cancel.test",
        password: TEST_PASSWORD,
        role: "customer",
        rewardPoints: 100,
      });

      const ref = await Referral.create({
        referrerId: refUser._id,
        referredId: new mongoose.Types.ObjectId(),
        referralCode: "REF42CODE",
        status: "Completed",
        referrerRewardPoints: 100,
        rewardGivenAt: new Date(),
      });

      // User has creditedReferrals entry
      await User.findByIdAndUpdate(refUser._id, {
        $addToSet: { creditedReferrals: ref._id },
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 2000,
        referralId: ref._id,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { referralCancelled: false },
      });

      // Simulate partial crash: Referral status became Cancelled, but User update did not run
      await Referral.findByIdAndUpdate(ref._id, { status: "Cancelled" });

      // Run recovery
      await executeOrderCancellation(order);

      const userAfter = await User.findById(refUser._id).select("+creditedReferrals");
      expect(userAfter.rewardPoints).toBe(0);
      expect(userAfter.creditedReferrals).not.toContainEqual(ref._id);

      const oAfter = await Order.findById(order._id);
      expect(oAfter.cancellationState.referralCancelled).toBe(true);
    });

    test("43. Referrals: Prevention of duplicate point deductions on multiple runs", async () => {
      const refUser = await User.create({
        name: "Ref User 43",
        email: "ref43@cancel.test",
        password: TEST_PASSWORD,
        role: "customer",
        rewardPoints: 100,
      });

      const ref = await Referral.create({
        referrerId: refUser._id,
        referredId: new mongoose.Types.ObjectId(),
        referralCode: "REF43CODE",
        status: "Completed",
        referrerRewardPoints: 100,
        rewardGivenAt: new Date(),
      });

      await User.findByIdAndUpdate(refUser._id, {
        $addToSet: { creditedReferrals: ref._id },
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 2000,
        referralId: ref._id,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { referralCancelled: false },
      });

      // First run claws back points
      await executeOrderCancellation(order);

      const userAfterFirst = await User.findById(refUser._id);
      expect(userAfterFirst.rewardPoints).toBe(0);

      // Reset order flag to simulate an uncompleted marker retry
      await Order.findByIdAndUpdate(order._id, { "cancellationState.referralCancelled": false });

      // Second run must NOT deduct points below 0
      const orderDoc = await Order.findById(order._id);
      await executeOrderCancellation(orderDoc);

      const userAfterSecond = await User.findById(refUser._id);
      expect(userAfterSecond.rewardPoints).toBe(0);
    });

    test("44. Referrals: Preservation of another referral's reward", async () => {
      const refUser = await User.create({
        name: "Ref User 44",
        email: "ref44@cancel.test",
        password: TEST_PASSWORD,
        role: "customer",
        rewardPoints: 200,
      });

      const refA = await Referral.create({
        referrerId: refUser._id,
        referredId: new mongoose.Types.ObjectId(),
        referralCode: "REF44A",
        status: "Completed",
        referrerRewardPoints: 100,
        rewardGivenAt: new Date(),
      });

      const refB = await Referral.create({
        referrerId: refUser._id,
        referredId: new mongoose.Types.ObjectId(),
        referralCode: "REF44B",
        status: "Completed",
        referrerRewardPoints: 100,
        rewardGivenAt: new Date(),
      });

      await User.findByIdAndUpdate(refUser._id, {
        $addToSet: { creditedReferrals: [refA._id, refB._id] },
      });

      const orderA = await Order.create({
        userId: customerId,
        totalAmount: 1500,
        referralId: refA._id,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { referralCancelled: false },
      });

      await executeOrderCancellation(orderA);

      const userAfter = await User.findById(refUser._id).select("+creditedReferrals");
      // Ref B's 100 points must be preserved
      expect(userAfter.rewardPoints).toBe(100);
      expect(userAfter.creditedReferrals).toContainEqual(refB._id);
      expect(userAfter.creditedReferrals).not.toContainEqual(refA._id);
    });

    test("45. Referrals: Concurrent referral clawback runs safely", async () => {
      const refUser = await User.create({
        name: "Ref User 45",
        email: "ref45@cancel.test",
        password: TEST_PASSWORD,
        role: "customer",
        rewardPoints: 100,
      });

      const ref = await Referral.create({
        referrerId: refUser._id,
        referredId: new mongoose.Types.ObjectId(),
        referralCode: "REF45CODE",
        status: "Completed",
        referrerRewardPoints: 100,
        rewardGivenAt: new Date(),
      });

      await User.findByIdAndUpdate(refUser._id, {
        $addToSet: { creditedReferrals: ref._id },
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 1500,
        referralId: ref._id,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { referralCancelled: false },
      });

      await Promise.all([
        executeOrderCancellation(order),
        executeOrderCancellation(order),
      ]);

      const userAfter = await User.findById(refUser._id);
      expect(userAfter.rewardPoints).toBe(0);
    });

    test("46. Automated Recovery: Incomplete cancellation is discovered without customer request", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      // Mark order Cancelled with incomplete stockRestored
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      // Automated background worker run
      const results = await recoverIncompleteCancellations();
      const recoveredItem = results.find((r) => r.orderId === order._id.toString());
      expect(recoveredItem).toBeDefined();
      expect(recoveredItem.status).toBe("recovered");

      // Verify DB state
      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 1);

      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.stockRestored).toBe(true);
    });

    test("47. Automated Recovery: Multiple recovery workers do not duplicate side effects", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 2);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      // Run two recovery workers in parallel
      const [res1, res2] = await Promise.all([
        recoverIncompleteCancellations(),
        recoverIncompleteCancellations(),
      ]);

      const allRecovered = [...res1, ...res2].filter((r) => r.orderId === order._id.toString());
      expect(allRecovered.length).toBeGreaterThanOrEqual(1);

      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 2);
    });

    test("48. Automated Recovery: Completed cancellation is not repeated", async () => {
      // All orders in DB should now be completely recovered
      const results = await recoverIncompleteCancellations();
      expect(results.length).toBe(0);
    });

    test("49. Notification: Prior notification delivery prevents duplicate sends", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.notified": false,
      });

      // Pre-insert notification as if a prior send succeeded before crash
      await Notification.create({
        recipient: custObjId,
        title: "Order status updated",
        message: `Your order #${order._id} is now Cancelled.`,
      });

      const notifsBefore = await Notification.countDocuments({
        recipient: custObjId,
        message: `Your order #${order._id} is now Cancelled.`,
      });
      expect(notifsBefore).toBe(1);

      const orderDoc = await Order.findById(order._id);
      await executeOrderCancellation(orderDoc);

      const notifsAfter = await Notification.countDocuments({
        recipient: custObjId,
        message: `Your order #${order._id} is now Cancelled.`,
      });
      // Count must still be exactly 1 (no duplicate sent)
      expect(notifsAfter).toBe(1);

      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.notified).toBe(true);
    });

    test("50. Missing product in multi-item order: valid item is restored, missing item flagged, no infinite recovery loop", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const prodA = await Product.create({
        name: "Valid Prod 50",
        price: 1000,
        stock: 10,
        category: categoryId,
        available: true,
      });
      const fakeProdId = new mongoose.Types.ObjectId();

      const order = await Order.create({
        userId: custObjId,
        totalAmount: 2000,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { stockRestored: false, restoredItems: [], unrestoredItems: [] },
      });

      const itemA = await OrderItem.create({
        orderId: order._id,
        productId: prodA._id,
        productName: prodA.name,
        quantity: 2,
        price: 1000,
      });

      const itemB = await OrderItem.create({
        orderId: order._id,
        productId: fakeProdId,
        productName: "Missing Prod 50",
        quantity: 1,
        price: 1000,
      });

      await executeOrderCancellation(order);

      // Valid item stock restored
      const prodARefreshed = await Product.findById(prodA._id);
      expect(prodARefreshed.stock).toBe(12);

      const orderAfter = await Order.findById(order._id);
      // Valid item is in restoredItems
      expect(orderAfter.cancellationState.restoredItems).toContainEqual(itemA._id);
      // Missing item is in unrestoredItems
      expect(orderAfter.cancellationState.unrestoredItems).toContainEqual(itemB._id);
      // Discrepancy recorded and manual review required
      expect(orderAfter.cancellationState.requiresManualReview).toBe(true);
      expect(orderAfter.cancellationState.discrepancies.some((d) => d.type === "missing_product")).toBe(true);
      expect(orderAfter.cancellationState.stockRestored).toBe(false);

      // Automated recovery must NOT endlessly retry this irrecoverable order
      const recoveryResults = await recoverIncompleteCancellations();
      expect(recoveryResults.some((r) => r.orderId === order._id.toString())).toBe(false);
    });

    test("51. Coupon with zero usedCount and order not in reversedOrders is flagged for manual review without underflowing", async () => {
      const couponCode = "ZEROCOUNT51";
      await Coupon.create({
        code: couponCode,
        discountType: "fixed",
        discountValue: 100,
        usedCount: 0,
        reversedOrders: [],
        isActive: true,
      });

      const order = await Order.create({
        userId: customerId,
        totalAmount: 1000,
        couponCode,
        couponDiscount: 100,
        shippingAddress: { street: "1 St", city: "City", state: "State", pincode: "111111" },
        phone: "9123456789",
        orderStatus: "Cancelled",
        cancellationState: { couponReversed: false },
      });

      await executeOrderCancellation(order);

      const couponAfter = await Coupon.findOne({ code: couponCode });
      // Must not underflow below 0
      expect(couponAfter.usedCount).toBe(0);

      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.requiresManualReview).toBe(true);
      expect(orderAfter.cancellationState.discrepancies.some((d) => d.type === "coupon_zero_count")).toBe(true);
      expect(orderAfter.cancellationState.couponReversed).toBe(false);
    });

    test("52. Recovery scheduling: single-pass overlap prevention and periodic timer lifecycle", async () => {
      // Overlapping runs within the same process are prevented
      const [run1, run2] = await Promise.all([
        runRecoveryPass(),
        runRecoveryPass(),
      ]);

      const oneWasSkipped = run1.skipped || run2.skipped;
      expect(oneWasSkipped).toBe(true);

      // Periodic timer startup and shutdown
      const timer = startPeriodicRecovery(500);
      expect(timer).toBeDefined();
      stopPeriodicRecovery();
    });

    test("53. Lease Safety: Expired lease can be reclaimed by another worker", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const oldToken = new mongoose.Types.ObjectId().toString();
      // Set expired lease (5 seconds in the past)
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
        "cancellationState.recoveringUntil": new Date(Date.now() - 5000),
        "cancellationState.recoveryLeaseToken": oldToken,
      });

      const results = await recoverIncompleteCancellations();
      const recoveredItem = results.find((r) => r.orderId === order._id.toString());
      expect(recoveredItem).toBeDefined();
      expect(recoveredItem.status).toBe("recovered");

      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.stockRestored).toBe(true);
      expect(orderAfter.cancellationState.recoveryLeaseToken).toBeNull();
    });

    test("54. Lease Safety: Active lease cannot be stolen by another worker", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const activeToken = new mongoose.Types.ObjectId().toString();
      // Set active lease (60 seconds into the future)
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
        "cancellationState.recoveringUntil": new Date(Date.now() + 60000),
        "cancellationState.recoveryLeaseToken": activeToken,
      });

      const results = await recoverIncompleteCancellations();
      expect(results.some((r) => r.orderId === order._id.toString())).toBe(false);

      // Order lease was untouched
      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.recoveryLeaseToken).toBe(activeToken);
    });

    test("55. Lease Safety: Stale worker cannot release a newer worker's lease", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const tokenB = "worker_token_B";
      await Order.findByIdAndUpdate(order._id, {
        "cancellationState.recoveringUntil": new Date(Date.now() + 30000),
        "cancellationState.recoveryLeaseToken": tokenB,
      });

      // Stale Worker A with token_A attempts conditional release
      const staleToken = "worker_token_A";
      const releaseResult = await Order.updateOne(
        {
          _id: order._id,
          "cancellationState.recoveryLeaseToken": staleToken,
        },
        {
          $set: {
            "cancellationState.recoveringUntil": null,
            "cancellationState.recoveryLeaseToken": null,
          },
        }
      );

      expect(releaseResult.matchedCount).toBe(0);

      // Verify Worker B's lease is still intact
      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.recoveryLeaseToken).toBe(tokenB);
    });

    test("56. Lease Safety: Fencing check prevents stale worker from performing mutations", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      // Order has token_B
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.recoveringUntil": new Date(Date.now() + 30000),
        "cancellationState.recoveryLeaseToken": "token_B",
      });

      const orderDoc = await Order.findById(order._id);

      // Stale worker with "stale_token_A" attempts execution
      await expect(
        executeOrderCancellation(orderDoc, { leaseToken: "stale_token_A" })
      ).rejects.toThrow(/Worker lease expired or lost/);
    });

    test("57. Failure and Retry: Simulated transient error releases lease and subsequent pass recovers", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 2);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
      });

      // Simulate a transient error during first execution:
      // Temporarily spy on OrderItem.find to throw once
      const findSpy = jest.spyOn(OrderItem, "find").mockImplementationOnce(() => {
        throw new Error("Simulated transient MongoDB connection timeout");
      });

      const resultsFail = await recoverIncompleteCancellations();
      findSpy.mockRestore();

      const failedResult = resultsFail.find((r) => r.orderId === order._id.toString());
      expect(failedResult).toBeDefined();
      expect(failedResult.status).toBe("failed");

      // Verify lease was released on failure so it can be retried
      const orderAfterFail = await Order.findById(order._id);
      expect(orderAfterFail.cancellationState.recoveringUntil).toBeNull();
      expect(orderAfterFail.cancellationState.recoveryLeaseToken).toBeNull();

      // Second recovery pass succeeds without duplicate side effects
      const resultsRetry = await recoverIncompleteCancellations();
      const retryResult = resultsRetry.find((r) => r.orderId === order._id.toString());
      expect(retryResult).toBeDefined();
      expect(retryResult.status).toBe("recovered");

      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 2);

      const orderFinal = await Order.findById(order._id);
      expect(orderFinal.cancellationState.stockRestored).toBe(true);
    });

    test("58. (Req A) Lease Fencing: Stale worker with different lease token cannot update intermediate cancellation state", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const worker1Token = "worker_1_token";
      const worker2Token = "worker_2_token";

      // Worker 1 acquires lease
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.restoredItems": [],
        "cancellationState.recoveringUntil": new Date(Date.now() + 60000),
        "cancellationState.recoveryLeaseToken": worker1Token,
      });

      // Mid-flight race simulation:
      // While worker 1 is restoring product stock, worker 2 acquires the lease
      const origFindOneAndUpdate = Product.findOneAndUpdate;
      jest.spyOn(Product, "findOneAndUpdate").mockImplementationOnce(async (...args) => {
        // Worker 2 takes over lease in DB before worker 1 writes intermediate state to Order
        await Order.findByIdAndUpdate(order._id, {
          "cancellationState.recoveryLeaseToken": worker2Token,
        });
        return origFindOneAndUpdate.apply(Product, args);
      });

      const orderDoc = await Order.findById(order._id);
      await expect(
        executeOrderCancellation(orderDoc, { leaseToken: worker1Token })
      ).rejects.toThrow(/Worker lease expired or lost/);

      // Verify worker 1 could NOT update order cancellationState.restoredItems or stockRestored
      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.recoveryLeaseToken).toBe(worker2Token);
      expect(orderAfter.cancellationState.restoredItems).toEqual([]);
      expect(orderAfter.cancellationState.stockRestored).toBe(false);
    });

    test("59. (Req B) Lease Expiry: Worker whose lease expires during processing cannot continue unsafe order-state updates", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const couponCode = "EXPLEASECOUPON";
      await Coupon.create({
        code: couponCode,
        discountType: "fixed",
        discountValue: 50,
        usageLimit: 10,
        usedCount: 1,
        reversedOrders: [],
        isActive: true,
      });

      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      await Order.findByIdAndUpdate(order._id, {
        couponCode,
        orderStatus: "Cancelled",
        "cancellationState.stockRestored": false,
        "cancellationState.couponReversed": false,
        "cancellationState.notified": false,
        "cancellationState.recoveringUntil": new Date(Date.now() + 60000),
        "cancellationState.recoveryLeaseToken": "expiring_worker_token",
      });

      // Simulate lease expiring mid-execution during product restoration before intermediate state write
      const origFindOneAndUpdate = Product.findOneAndUpdate;
      jest.spyOn(Product, "findOneAndUpdate").mockImplementationOnce(async (...args) => {
        // Lease expires in DB
        await Order.findByIdAndUpdate(order._id, {
          "cancellationState.recoveringUntil": new Date(Date.now() - 5000),
        });
        return origFindOneAndUpdate.apply(Product, args);
      });

      const orderDoc = await Order.findById(order._id);
      await expect(
        executeOrderCancellation(orderDoc, { leaseToken: "expiring_worker_token" })
      ).rejects.toThrow(/Worker lease expired or lost/);

      // Verify unsafe order-state updates were halted:
      // restoredItems was not persisted, stockRestored remains false, couponReversed remains false
      const orderAfter = await Order.findById(order._id);
      expect(orderAfter.cancellationState.stockRestored).toBe(false);
      expect(orderAfter.cancellationState.couponReversed).toBe(false);
      expect(orderAfter.cancellationState.restoredItems).toEqual([]);

      const couponAfter = await Coupon.findOne({ code: couponCode }).select("+reversedOrders");
      expect(couponAfter.usedCount).toBe(1);
      expect(couponAfter.reversedOrders).toEqual([]);
    });

    test("60. (Req C) Ordinary cancellation without a recovery lease token still works", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);
      expect(order.orderStatus).toBe("Order Placed");

      // Customer calls cancellation endpoint without recovery lease token
      const res = await request(app)
        .patch(`/api/orders/${order._id}/cancel`)
        .set(authHeader(customerToken));

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/cancelled successfully/i);
      expect(res.body.order.orderStatus).toBe("Cancelled");

      const dbOrder = await Order.findById(order._id);
      expect(dbOrder.orderStatus).toBe("Cancelled");
      expect(dbOrder.cancellationState.stockRestored).toBe(true);
      expect(dbOrder.cancellationState.restoredItems.length).toBeGreaterThan(0);
      expect(dbOrder.cancellationState.notified).toBe(true);
      expect(dbOrder.cancellationState.recoveryLeaseToken).toBeFalsy();
    });

    test("61. (Req D) Manual Review Guard: Customer retrying cancellation for already-cancelled order with requiresManualReview=true does not invoke executeOrderCancellation()", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      // Set order as Cancelled with requiresManualReview: true
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        cancellationState: {
          stockRestored: false,
          requiresManualReview: true,
          discrepancies: [
            {
              type: "missing_product",
              message: "Product not found during cancellation",
              recordedAt: new Date(),
            },
          ],
        },
      });

      // Customer retries cancellation
      const res = await request(app)
        .patch(`/api/orders/${order._id}/cancel`)
        .set(authHeader(customerToken));

      expect(res.status).toBe(400);
      expect(res.body.message).toBe("This order has already been cancelled and requires manual review");

      // Verify stock was NOT restored (executeOrderCancellation was NOT called)
      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore);

      // Verify order cancellationState was untouched (stockRestored still false)
      const dbOrder = await Order.findById(order._id);
      expect(dbOrder.orderStatus).toBe("Cancelled");
      expect(dbOrder.cancellationState.requiresManualReview).toBe(true);
      expect(dbOrder.cancellationState.stockRestored).toBe(false);
    });

    test("62. (Req E) Recoverable cancelled orders still use the recovery path", async () => {
      const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
      const order = await createCartAndOrder(customerToken, custObjId, productId, 1);

      const prodBefore = await Product.findById(productId);
      const stockBefore = prodBefore.stock;

      // Simulate an order that was marked Cancelled, requiresManualReview: false, but side effects incomplete
      await Order.findByIdAndUpdate(order._id, {
        orderStatus: "Cancelled",
        cancellationState: {
          stockRestored: false,
          requiresManualReview: false,
          restoredItems: [],
        },
      });

      // Customer retries cancellation on recoverable cancelled order
      const res = await request(app)
        .patch(`/api/orders/${order._id}/cancel`)
        .set(authHeader(customerToken));

      expect(res.status).toBe(200);
      expect(res.body.message).toBe("Order cancellation recovered successfully");
      expect(res.body.order.orderStatus).toBe("Cancelled");

      const prodAfter = await Product.findById(productId);
      expect(prodAfter.stock).toBe(stockBefore + 1);

      const dbOrder = await Order.findById(order._id);
      expect(dbOrder.cancellationState.stockRestored).toBe(true);
      expect(dbOrder.cancellationState.restoredItems.length).toBeGreaterThan(0);
    });
  });
});
