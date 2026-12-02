/**
 * tests/payment.test.js
 *
 * Integration tests for the Dummy Payment System.
 *
 * Endpoints tested:
 *   POST /api/payments/dummy-pay          (customer)
 *   GET  /api/payments/my-payments        (customer)
 *   GET  /api/payments/order/:orderId     (customer)
 *   GET  /api/payments                    (admin / superadmin)
 *
 * Security requirements verified:
 *   - customerId always sourced from req.user._id (never from request body)
 *   - Customers cannot pay for another customer's order
 *   - Customers cannot access another customer's payment records
 *   - Cancelled orders cannot be paid
 *   - Already-paid orders cannot be paid again
 *   - Unauthenticated requests rejected (401)
 *   - Admin cannot call customer endpoints (403)
 *   - Customers cannot call admin endpoints (403)
 *
 * Functional requirements verified:
 *   - Successful payment -> status 200, Payment doc created, Order updated
 *   - Simulated failure -> status 402, Payment doc created with status "Failed"
 *   - transactionId is generated server-side and present in response
 *   - paidAt populated on success, null on failure
 *   - GET /api/payments returns all payments (admin only)
 *   - GET /api/payments/my-payments returns only caller's payments
 *   - GET /api/payments/order/:orderId enforces ownership
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Cart = require("../models/Cart");
const CartItem = require("../models/CartItem");

let mongod;
const TEST_PASSWORD = "password123";

let adminToken, superadminToken, customerToken, otherCustomerToken;
let customerId, otherCustomerId;
let orderId, otherOrderId;
let categoryId, productId;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

// Helper: create a cart with one product and checkout to get an Order
const checkout = async (token, phone, pincode = "110001") =>
  request(app)
    .post("/api/orders")
    .set(authHeader(token))
    .send({
      shippingAddress: {
        street: "123 Test St",
        city: "Delhi",
        state: "Delhi",
        pincode,
      },
      phone,
    });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-payment";
  process.env.JWT_EXPIRES_IN = "1d";

  // --- Users ---
  await User.create({
    name: "SuperAdmin User",
    username: "pay_sa",
    password: TEST_PASSWORD,
    role: "superadmin",
  });
  await User.create({
    name: "Admin User",
    username: "pay_admin",
    password: TEST_PASSWORD,
    role: "admin",
  });
  const cust = await User.create({
    name: "Customer One",
    email: "customer1@pay.test",
    phone: "9000000001",
    password: TEST_PASSWORD,
    role: "customer",
    address: { street: "1 Main Rd", city: "Mumbai", state: "Maharashtra", pincode: "400001" },
  });
  customerId = cust._id.toString();

  const otherCust = await User.create({
    name: "Customer Two",
    email: "customer2@pay.test",
    phone: "9000000002",
    password: TEST_PASSWORD,
    role: "customer",
    address: { street: "2 Side Rd", city: "Mumbai", state: "Maharashtra", pincode: "400002" },
  });
  otherCustomerId = otherCust._id.toString();

  // --- Tokens ---
  const saRes = await request(app).post("/api/auth/login").send({ username: "pay_sa", password: TEST_PASSWORD });
  superadminToken = saRes.body.token;

  const adminRes = await request(app).post("/api/auth/login").send({ username: "pay_admin", password: TEST_PASSWORD });
  adminToken = adminRes.body.token;

  const custRes = await request(app).post("/api/auth/login").send({ email: "customer1@pay.test", password: TEST_PASSWORD });
  customerToken = custRes.body.token;

  const otherCustRes = await request(app).post("/api/auth/login").send({ email: "customer2@pay.test", password: TEST_PASSWORD });
  otherCustomerToken = otherCustRes.body.token;

  // --- Category + Product ---
  const cat = await Category.create({ name: "Payment Test Category" });
  categoryId = cat._id.toString();

  const prod = await Product.create({
    name: "Test Jewel",
    description: "A sparkling test jewel",
    price: 5000,
    stock: 50,
    category: cat._id,
    available: true,
  });
  productId = prod._id.toString();

  // --- Setup carts and create orders for customer1 ---
  const cart1 = await Cart.create({ userId: cust._id });
  await CartItem.create({ cartId: cart1._id, productId: prod._id, quantity: 1, price: 5000 });

  const orderRes = await checkout(customerToken, "9000000001", "400001");
  orderId = orderRes.body.order._id;

  // --- Setup cart and create order for customer2 ---
  const cart2 = await Cart.create({ userId: otherCust._id });
  await CartItem.create({ cartId: cart2._id, productId: prod._id, quantity: 1, price: 5000 });

  const otherOrderRes = await checkout(otherCustomerToken, "9000000002", "400002");
  otherOrderId = otherOrderRes.body.order._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

// =============================================================================
// POST /api/payments/dummy-pay
// =============================================================================

describe("POST /api/payments/dummy-pay", () => {
  test("1. Unauthenticated request returns 401", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .send({ orderId });
    expect(res.status).toBe(401);
  });

  test("2. Admin cannot call customer payment endpoint (403)", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(adminToken))
      .send({ orderId });
    expect(res.status).toBe(403);
  });

  test("3. Missing orderId returns 400", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/orderId is required/i);
  });

  test("4. Invalid orderId format returns 400", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: "not-a-valid-id" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Invalid orderId/i);
  });

  test("5. Customer cannot pay for another customer's order (404)", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: otherOrderId });
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/does not belong to you/i);
  });

  test("6. Successful payment returns 200 with correct fields", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/successful/i);

    const p = res.body.payment;
    expect(p._id).toBeDefined();
    expect(p.orderId).toBe(orderId);
    expect(p.customerId).toBe(customerId);
    expect(p.amount).toBe(5000);
    expect(p.paymentMethod).toBe("DUMMY");
    expect(p.status).toBe("Success");
    expect(p.transactionId).toMatch(/^TXN-/);
    expect(p.failureReason).toBeNull();
    expect(p.paidAt).not.toBeNull();
    expect(p.createdAt).toBeDefined();
  });

  test("7. Order is updated with paymentStatus=Paid after successful payment", async () => {
    const order = await Order.findById(orderId);
    expect(order.paymentStatus).toBe("Paid");
    expect(order.paymentMethod).toBe("DUMMY");
    expect(order.transactionId).toMatch(/^TXN-/);
    expect(order.paidAt).not.toBeNull();
  });

  test("8. Attempting to pay an already-paid order returns 400", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already been paid/i);
  });

  test("9. clientId from body is IGNORED — customerId always comes from token", async () => {
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(otherCustomerToken))
      .send({
        orderId: otherOrderId,
        customerId: customerId, // Attempt to spoof as customer1
      });

    // Should succeed normally using otherCustomer's token identity
    expect(res.status).toBe(200);
    expect(res.body.payment.customerId).toBe(otherCustomerId); // Must be otherCustomer, not spoofed
  });

  test("10. Simulated failure returns 402 and creates Failed payment record", async () => {
    // Reuse customer2's existing cart (unique per user — can't create a second one)
    const prod2 = await Product.findById(productId);
    const otherCustObjId = mongoose.Types.ObjectId.createFromHexString(otherCustomerId);
    const cart3 = await Cart.findOneAndUpdate(
      { userId: otherCustObjId },
      { userId: otherCustObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart3._id });
    await CartItem.create({ cartId: cart3._id, productId: prod2._id, quantity: 1, price: prod2.price });

    const orderRes = await checkout(otherCustomerToken, "9000000002", "400002");
    const failOrderId = orderRes.body.order._id;

    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(otherCustomerToken))
      .send({ orderId: failOrderId, simulateFailure: true });

    expect(res.status).toBe(402);
    expect(res.body.message).toMatch(/failed/i);

    const p = res.body.payment;
    expect(p.status).toBe("Failed");
    expect(p.failureReason).toMatch(/simulated/i);
    expect(p.paidAt).toBeNull();
    expect(p.transactionId).toMatch(/^TXN-/);
  });

  test("11. Order paymentStatus reflects 'Failed' after simulated failure", async () => {
    const prod2 = await Product.findById(productId);
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart4 = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart4._id });
    await CartItem.create({ cartId: cart4._id, productId: prod2._id, quantity: 1, price: prod2.price });

    const orderRes = await checkout(customerToken, "9000000001", "400001");
    const failOrderId2 = orderRes.body.order._id;

    await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: failOrderId2, simulateFailure: true });

    const order = await Order.findById(failOrderId2);
    expect(order.paymentStatus).toBe("Failed");
    expect(order.transactionId).toMatch(/^TXN-/);
    expect(order.paidAt).toBeNull();
  });

  test("12. Cannot pay a cancelled order (400)", async () => {
    // Create order, cancel it, then try to pay
    const prod2 = await Product.findById(productId);
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart5 = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart5._id });
    await CartItem.create({ cartId: cart5._id, productId: prod2._id, quantity: 1, price: prod2.price });

    const orderRes = await checkout(customerToken, "9000000001", "400001");
    const cancelOrderId = orderRes.body.order._id;

    // Directly update order status to Cancelled
    await Order.findByIdAndUpdate(cancelOrderId, { orderStatus: "Cancelled" });

    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: cancelOrderId });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cancelled/i);
  });
});

// =============================================================================
// GET /api/payments/my-payments
// =============================================================================

describe("GET /api/payments/my-payments", () => {
  test("13. Unauthenticated request returns 401", async () => {
    const res = await request(app).get("/api/payments/my-payments");
    expect(res.status).toBe(401);
  });

  test("14. Admin cannot call customer my-payments endpoint (403)", async () => {
    const res = await request(app)
      .get("/api/payments/my-payments")
      .set(authHeader(adminToken));
    expect(res.status).toBe(403);
  });

  test("15. Customer gets their own payments list", async () => {
    const res = await request(app)
      .get("/api/payments/my-payments")
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("payments");
    expect(Array.isArray(res.body.payments)).toBe(true);

    // All returned payments must belong to customer1
    res.body.payments.forEach((p) => {
      expect(p.customerId.toString()).toBe(customerId);
    });
  });

  test("16. Customer's payment list contains the successful payment record", async () => {
    const res = await request(app)
      .get("/api/payments/my-payments")
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    const successfulPayments = res.body.payments.filter((p) => p.status === "Success");
    expect(successfulPayments.length).toBeGreaterThanOrEqual(1);
    expect(successfulPayments[0].paymentMethod).toBe("DUMMY");
  });

  test("17. Payments are sorted newest first", async () => {
    const res = await request(app)
      .get("/api/payments/my-payments")
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    const payments = res.body.payments;
    if (payments.length > 1) {
      const dates = payments.map((p) => new Date(p.createdAt).getTime());
      for (let i = 0; i < dates.length - 1; i++) {
        expect(dates[i]).toBeGreaterThanOrEqual(dates[i + 1]);
      }
    }
  });
});

// =============================================================================
// GET /api/payments/order/:orderId
// =============================================================================

describe("GET /api/payments/order/:orderId", () => {
  test("18. Unauthenticated request returns 401", async () => {
    const res = await request(app).get(`/api/payments/order/${orderId}`);
    expect(res.status).toBe(401);
  });

  test("19. Admin cannot call this customer endpoint (403)", async () => {
    const res = await request(app)
      .get(`/api/payments/order/${orderId}`)
      .set(authHeader(adminToken));
    expect(res.status).toBe(403);
  });

  test("20. Invalid orderId returns 400", async () => {
    const res = await request(app)
      .get("/api/payments/order/bad-id")
      .set(authHeader(customerToken));
    expect(res.status).toBe(400);
  });

  test("21. Customer cannot retrieve payment for another customer's order (404)", async () => {
    const res = await request(app)
      .get(`/api/payments/order/${otherOrderId}`)
      .set(authHeader(customerToken));
    expect(res.status).toBe(404);
  });

  test("22. Customer retrieves payment for their own order (200)", async () => {
    const res = await request(app)
      .get(`/api/payments/order/${orderId}`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("payment");
    const p = res.body.payment;
    expect(p.orderId.toString()).toBe(orderId);
    expect(p.status).toBe("Success");
    expect(p.paymentMethod).toBe("DUMMY");
    expect(p.transactionId).toMatch(/^TXN-/);
  });
});

// =============================================================================
// GET /api/payments (Admin / Superadmin)
// =============================================================================

describe("GET /api/payments (Admin listing)", () => {
  test("23. Unauthenticated request returns 401", async () => {
    const res = await request(app).get("/api/payments");
    expect(res.status).toBe(401);
  });

  test("24. Customer cannot access admin payment listing (403)", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(customerToken));
    expect(res.status).toBe(403);
  });

  test("25. Admin can retrieve all payments (200)", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("payments");
    expect(Array.isArray(res.body.payments)).toBe(true);
    expect(res.body.payments.length).toBeGreaterThanOrEqual(1);
  });

  test("26. Superadmin can retrieve all payments (200)", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(superadminToken));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("payments");
    expect(Array.isArray(res.body.payments)).toBe(true);
    expect(res.body.payments.length).toBeGreaterThanOrEqual(1);
  });

  test("27. All payments listing contains both Success and Failed payments", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const statuses = res.body.payments.map((p) => p.status);
    expect(statuses).toContain("Success");
    expect(statuses).toContain("Failed");
  });

  test("28. Admin listing has populated order and customer info", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    const sample = res.body.payments.find((p) => p.status === "Success");
    expect(sample).toBeDefined();

    // orderId should be populated with order fields
    expect(sample.orderId).toBeTruthy();
    if (typeof sample.orderId === "object") {
      expect(sample.orderId.orderStatus).toBeDefined();
      expect(sample.orderId.totalAmount).toBeDefined();
    }

    // customerId should be populated with user fields (no password)
    if (typeof sample.customerId === "object") {
      expect(sample.customerId.name).toBeDefined();
      expect(sample.customerId.email).toBeDefined();
      expect(sample.customerId.password).toBeUndefined();
    }
  });

  test("29. Admin listing does not expose passwords", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(adminToken));

    const jsonStr = JSON.stringify(res.body);
    expect(jsonStr).not.toContain(TEST_PASSWORD);
  });

  test("30. transactionId is unique across payment records", async () => {
    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(adminToken));

    const txIds = res.body.payments.map((p) => p.transactionId);
    const uniqueIds = new Set(txIds);
    expect(uniqueIds.size).toBe(txIds.length);
  });

  test("31. Staff cannot access admin payment listing (403)", async () => {
    // Create a staff user and get token
    const staffUser = await User.create({
      name: "Payment Staff",
      username: "pay_staff_31",
      password: TEST_PASSWORD,
      role: "staff",
    });
    const staffRes = await request(app)
      .post("/api/auth/login")
      .send({ username: "pay_staff_31", password: TEST_PASSWORD });
    const staffToken = staffRes.body.token;

    const res = await request(app)
      .get("/api/payments")
      .set(authHeader(staffToken));

    expect(res.status).toBe(403);
    await User.findByIdAndDelete(staffUser._id);
  });
});

// =============================================================================
// Additional security gap tests required by audit spec
// =============================================================================

describe("Payment Security — Amount Tampering & customerId Injection", () => {
  test("32. Client-provided amount is ignored — payment uses order.totalAmount", async () => {
    // Create a fresh order for customer1 to test on
    const prod = await Product.findById(productId);
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: prod._id, quantity: 1, price: prod.price });

    const orderRes = await checkout(customerToken, "9000000001", "400001");
    const freshOrderId = orderRes.body.order._id;

    // Attempt to send a tampered amount of 1 in the request body
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: freshOrderId, amount: 1 });

    expect(res.status).toBe(200);
    // Amount in payment record must be the real order total, not the client's 1
    expect(res.body.payment.amount).toBe(5000);
    expect(res.body.payment.amount).not.toBe(1);
  });

  test("33. customerId supplied via query param is ignored — identity from token only", async () => {
    // customer1 tries to fetch customer2's payments by injecting customerId as query param
    const res = await request(app)
      .get("/api/payments/my-payments")
      .set(authHeader(customerToken))
      .query({ customerId: otherCustomerId });

    expect(res.status).toBe(200);
    // All returned records must still belong to the authenticated customer1, not customer2
    res.body.payments.forEach((p) => {
      expect(p.customerId.toString()).toBe(customerId);
      expect(p.customerId.toString()).not.toBe(otherCustomerId);
    });
  });

  test("34. Non-existent orderId (valid format) returns 404", async () => {
    const nonExistentId = new mongoose.Types.ObjectId().toString();
    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: nonExistentId });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/does not belong to you/i);
  });

  test("35. Payment.transactionId and Order.transactionId are identical after successful payment", async () => {
    // Use a fresh order to verify cross-sync
    const prod = await Product.findById(productId);
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: prod._id, quantity: 1, price: prod.price });

    const orderRes = await checkout(customerToken, "9000000001", "400001");
    const syncOrderId = orderRes.body.order._id;

    const payRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: syncOrderId });

    expect(payRes.status).toBe(200);

    const paymentTxId = payRes.body.payment.transactionId;

    // Verify Order document was updated with the same transactionId
    const order = await Order.findById(syncOrderId);
    expect(order.transactionId).toBe(paymentTxId);
    expect(order.paymentStatus).toBe("Paid");
    expect(order.paidAt).not.toBeNull();

    // Verify Payment document in DB matches
    const payment = await Payment.findOne({ orderId: syncOrderId });
    expect(payment.transactionId).toBe(paymentTxId);
    expect(payment.status).toBe("Success");
    expect(payment.paidAt).not.toBeNull();
  });
});

// =============================================================================
// Concurrency & Payment Status Schema Compliance Tests
// =============================================================================

describe("Payment Status Lifecycle & Concurrency Hardening", () => {
  const createTestOrder = async () => {
    const prod = await Product.findById(productId);
    const custObjId = mongoose.Types.ObjectId.createFromHexString(customerId);
    const cart = await Cart.findOneAndUpdate(
      { userId: custObjId },
      { userId: custObjId },
      { upsert: true, new: true }
    );
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: prod._id, quantity: 1, price: prod.price });
    const orderRes = await checkout(customerToken, "9000000001", "400001");
    return orderRes.body.order._id;
  };

  test("36. Order paymentStatus is never set to 'Processing' throughout successful payment", async () => {
    const testOrderId = await createTestOrder();
    const initialOrder = await Order.findById(testOrderId);
    expect(initialOrder.paymentStatus).toBe("Unpaid");

    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId });

    expect(res.status).toBe(200);

    const paidOrder = await Order.findById(testOrderId);
    expect(paidOrder.paymentStatus).toBe("Paid");
    expect(paidOrder.paymentStatus).not.toBe("Processing");
    expect(["Unpaid", "Paid", "Failed"]).toContain(paidOrder.paymentStatus);
  });

  test("37. Failed simulated payment can be retried and transitions cleanly to Paid", async () => {
    const testOrderId = await createTestOrder();

    // 1. Initial simulated failure
    const failRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId, simulateFailure: true });

    expect(failRes.status).toBe(402);
    const failedTxnId = failRes.body.payment.transactionId;

    const failedOrder = await Order.findById(testOrderId);
    expect(failedOrder.paymentStatus).toBe("Failed");
    expect(failedOrder.transactionId).toBe(failedTxnId);
    expect(failedOrder.paidAt).toBeNull();

    // 2. Retry payment without simulateFailure
    const retryRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.message).toMatch(/successful/i);

    const successTxnId = retryRes.body.payment.transactionId;
    expect(successTxnId).not.toBe(failedTxnId);

    const successfulOrder = await Order.findById(testOrderId);
    expect(successfulOrder.paymentStatus).toBe("Paid");
    expect(successfulOrder.transactionId).toBe(successTxnId);
    expect(successfulOrder.paidAt).not.toBeNull();

    // Verify both Payment records exist (one Failed, one Success)
    const payments = await Payment.find({ orderId: testOrderId }).sort({ createdAt: 1 });
    expect(payments.length).toBe(2);
    expect(payments[0].status).toBe("Failed");
    expect(payments[0].transactionId).toBe(failedTxnId);
    expect(payments[1].status).toBe("Success");
    expect(payments[1].transactionId).toBe(successTxnId);
  });

  test("38. Concurrent payment requests on the same order result in exactly one 200 and 409 for the other", async () => {
    const testOrderId = await createTestOrder();

    // Fire two concurrent payment requests for the same order
    const [res1, res2] = await Promise.all([
      request(app)
        .post("/api/payments/dummy-pay")
        .set(authHeader(customerToken))
        .send({ orderId: testOrderId }),
      request(app)
        .post("/api/payments/dummy-pay")
        .set(authHeader(customerToken))
        .send({ orderId: testOrderId }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.message).toMatch(/already completed or currently being processed/i);

    // Verify database consistency: exactly one success payment record
    const successfulPayments = await Payment.find({ orderId: testOrderId, status: "Success" });
    expect(successfulPayments.length).toBe(1);

    const finalOrder = await Order.findById(testOrderId);
    expect(finalOrder.paymentStatus).toBe("Paid");
  });

  test("39. Concurrent retry requests on a failed order result in exactly one 200 and 409 for the other", async () => {
    const testOrderId = await createTestOrder();

    // Step 1: Fail the initial payment
    const failRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId, simulateFailure: true });
    expect(failRes.status).toBe(402);

    // Step 2: Fire two concurrent retry requests
    const [res1, res2] = await Promise.all([
      request(app)
        .post("/api/payments/dummy-pay")
        .set(authHeader(customerToken))
        .send({ orderId: testOrderId }),
      request(app)
        .post("/api/payments/dummy-pay")
        .set(authHeader(customerToken))
        .send({ orderId: testOrderId }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const finalOrder = await Order.findById(testOrderId);
    expect(finalOrder.paymentStatus).toBe("Paid");
  });

  test("40. Already-paid order rejects subsequent payment attempts with 400", async () => {
    const testOrderId = await createTestOrder();

    // Pay the order
    const payRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId });
    expect(payRes.status).toBe(200);

    // Attempt to pay again
    const secondPayRes = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: testOrderId });
    expect(secondPayRes.status).toBe(400);
    expect(secondPayRes.body.message).toMatch(/already been paid/i);
  });
});
