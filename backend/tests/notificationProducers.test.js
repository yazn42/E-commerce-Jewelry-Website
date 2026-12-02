const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const app = require("../app");
const User = require("../models/User");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Cart = require("../models/Cart");
const CartItem = require("../models/CartItem");
const Order = require("../models/Order");
const Rental = require("../models/Rental");
const Review = require("../models/Review");
const AppReview = require("../models/AppReview");
const Notification = require("../models/Notification");
const { createNotification } = require("../utils/notificationHelper");

let mongod;
const PASSWORD = "Password123!";

let adminToken, staffToken, customerToken, otherCustomerToken;
let adminId, staffId, customerId, otherCustomerId;
let testProduct;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-notifications";
  process.env.JWT_EXPIRES_IN = "1d";

  const admin = await User.create({
    name: "Admin User",
    email: "admin_notif@test.com",
    username: "admin_notif",
    password: PASSWORD,
    role: "admin",
  });
  adminId = admin._id.toString();

  const staff = await User.create({
    name: "Staff User",
    email: "staff_notif@test.com",
    username: "staff_notif",
    password: PASSWORD,
    role: "staff",
  });
  staffId = staff._id.toString();

  const customer = await User.create({
    name: "Customer User",
    email: "cust_notif@test.com",
    password: PASSWORD,
    role: "customer",
  });
  customerId = customer._id.toString();

  const otherCustomer = await User.create({
    name: "Other Customer",
    email: "other_cust@test.com",
    password: PASSWORD,
    role: "customer",
  });
  otherCustomerId = otherCustomer._id.toString();

  // Log in to acquire tokens
  const adminLogin = await request(app).post("/api/auth/login").send({ username: "admin_notif", password: PASSWORD });
  adminToken = adminLogin.body.token;

  const staffLogin = await request(app).post("/api/auth/login").send({ username: "staff_notif", password: PASSWORD });
  staffToken = staffLogin.body.token;

  const customerLogin = await request(app).post("/api/auth/login").send({ email: "cust_notif@test.com", password: PASSWORD });
  customerToken = customerLogin.body.token;

  const otherLogin = await request(app).post("/api/auth/login").send({ email: "other_cust@test.com", password: PASSWORD });
  otherCustomerToken = otherLogin.body.token;

  const cat = await Category.create({ name: "Rings", slug: "rings" });
  testProduct = await Product.create({
    name: "Gold Ring",
    price: 5000,
    category: cat._id,
    stock: 20,
    available: true,
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("Notification Producers & Lifecycle", () => {
  let createdOrderId;

  it("1. Order creation creates an in-app notification for the customer", async () => {
    // Setup cart for customer
    let cart = await Cart.findOne({ userId: customerId });
    if (!cart) cart = await Cart.create({ userId: customerId });
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: testProduct._id, quantity: 1, price: 5000 });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: {
          street: "123 Main St",
          city: "City",
          state: "State",
          pincode: "123456",
        },
        phone: "9876543210",
      });

    expect(res.status).toBe(201);
    createdOrderId = res.body.order._id;

    // Check that notification was created
    const notifs = await Notification.find({ recipient: customerId }).sort({ createdAt: -1 });
    expect(notifs.length).toBeGreaterThan(0);
    expect(notifs[0].title).toBe("Order placed successfully");
    expect(notifs[0].message).toContain(createdOrderId);
    expect(notifs[0].isRead).toBe(false);
  });

  it("2. Order status change by admin creates an in-app notification", async () => {
    const res = await request(app)
      .put(`/api/admin/orders/${createdOrderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    expect(res.status).toBe(200);

    const notif = await Notification.findOne({
      recipient: customerId,
      title: "Order status updated",
    }).sort({ createdAt: -1 });

    expect(notif).toBeTruthy();
    expect(notif.message).toContain("Confirmed");
    expect(notif.message).toContain(createdOrderId);
  });

  it("3. Order dispatch and delivery by staff create in-app notifications", async () => {
    // Advance to Processing first
    await request(app)
      .put(`/api/admin/orders/${createdOrderId}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Processing" });

    // Staff dispatch
    const dispatchRes = await request(app)
      .patch(`/api/staff/orders/${createdOrderId}/dispatch`)
      .set(authHeader(staffToken))
      .send({ courier: "FedEx", trackingNumber: "TRK123456" });

    expect(dispatchRes.status).toBe(200);

    const shippedNotif = await Notification.findOne({
      recipient: customerId,
      message: { $regex: /Shipped/ },
    });
    expect(shippedNotif).toBeTruthy();

    // Staff deliver
    const deliverRes = await request(app)
      .patch(`/api/staff/orders/${createdOrderId}/deliver`)
      .set(authHeader(staffToken))
      .send();

    expect(deliverRes.status).toBe(200);

    const deliveredNotif = await Notification.findOne({
      recipient: customerId,
      message: { $regex: /Delivered/ },
    });
    expect(deliveredNotif).toBeTruthy();
  });

  it("4. Notification creation failure does NOT break the order operation", async () => {
    // Setup cart for customer
    const cart = await Cart.findOne({ userId: customerId });
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: testProduct._id, quantity: 1, price: 5000 });

    // Mock Notification.create to reject
    const originalCreate = Notification.create;
    jest.spyOn(Notification, "create").mockImplementationOnce(() => {
      throw new Error("Simulated database failure for notification");
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: {
          street: "456 Side St",
          city: "City",
          state: "State",
          pincode: "123456",
        },
        phone: "9876543210",
      });

    // Order still succeeds with 201
    expect(res.status).toBe(201);
    expect(res.body.order).toBeDefined();

    Notification.create = originalCreate;
  });

  it("5. Rental status update creates notification for the customer", async () => {
    const rental = await Rental.create({
      customerId,
      productId: testProduct._id,
      startDate: new Date(),
      endDate: new Date(Date.now() + 86400000 * 3),
      rentalFee: 1000,
      status: "Pending",
    });

    const res = await request(app)
      .patch(`/api/admin/rentals/${rental._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);

    const notif = await Notification.findOne({
      recipient: customerId,
      title: "Rental status updated",
    });
    expect(notif).toBeTruthy();
    expect(notif.message).toContain("Approved");
    expect(notif.message).toContain(rental._id.toString());
  });

  it("6. GET /api/notifications returns user's notifications and unreadCount", async () => {
    const res = await request(app)
      .get("/api/notifications")
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.notifications)).toBe(true);
    expect(res.body.unreadCount).toBeGreaterThan(0);
    // User sees only their notifications
    expect(res.body.notifications.every((n) => n.id && n.title && n.message)).toBe(true);
  });

  it("7. PATCH /api/notifications/:id/read marks single notification as read", async () => {
    const unread = await Notification.findOne({ recipient: customerId, isRead: false });
    expect(unread).toBeTruthy();

    const res = await request(app)
      .patch(`/api/notifications/${unread._id}/read`)
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body.notification.isRead).toBe(true);

    const reloaded = await Notification.findById(unread._id);
    expect(reloaded.isRead).toBe(true);
  });

  it("8. Users cannot mark another user's notification as read (IDOR prevention)", async () => {
    const customerNotif = await Notification.findOne({ recipient: customerId });
    expect(customerNotif).toBeTruthy();

    // other customer attempts to mark it as read
    const res = await request(app)
      .patch(`/api/notifications/${customerNotif._id}/read`)
      .set(authHeader(otherCustomerToken));

    expect(res.status).toBe(404);
  });

  it("9. PATCH /api/notifications/read-all marks all notifications for that user as read", async () => {
    const res = await request(app)
      .patch("/api/notifications/read-all")
      .set(authHeader(customerToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toContain("All notifications marked as read");

    const count = await Notification.countDocuments({ recipient: customerId, isRead: false });
    expect(count).toBe(0);

    const getRes = await request(app)
      .get("/api/notifications")
      .set(authHeader(customerToken));
    expect(getRes.body.unreadCount).toBe(0);
  });

  it("10. Payment success creates notification for the customer", async () => {
    // Create an unpaid/failed order first
    const unpaidOrder = await Order.create({
      userId: customerId,
      totalAmount: 2500,
      paymentStatus: "Failed",
      orderStatus: "Order Placed",
      shippingAddress: {
        street: "123 Pay St",
        city: "City",
        state: "State",
        pincode: "123456",
      },
      phone: "9876543210",
    });

    const res = await request(app)
      .post("/api/payments/dummy-pay")
      .set(authHeader(customerToken))
      .send({ orderId: unpaidOrder._id });

    expect(res.status).toBe(200);

    const notif = await Notification.findOne({
      recipient: customerId,
      title: "Payment successful",
    }).sort({ createdAt: -1 });

    expect(notif).toBeTruthy();
    expect(notif.message).toContain(unpaidOrder._id.toString());
  });

  it("11. Review moderation status update creates notification for the reviewer", async () => {
    const review = await Review.create({
      productId: testProduct._id,
      customerId,
      rating: 5,
      comment: "Outstanding jewelry!",
      status: "Pending",
    });

    const res = await request(app)
      .patch(`/api/admin/reviews/${review._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);

    const notif = await Notification.findOne({
      recipient: customerId,
      title: "Review status updated",
    }).sort({ createdAt: -1 });

    expect(notif).toBeTruthy();
    expect(notif.message).toContain("Approved");
  });

  it("12. App review moderation status update creates notification for the reviewer", async () => {
    const appReview = await AppReview.create({
      customerId,
      rating: 5,
      comment: "Great experience!",
      status: "Pending",
    });

    const res = await request(app)
      .patch(`/api/admin/app-reviews/${appReview._id}/status`)
      .set(authHeader(adminToken))
      .send({ status: "Approved" });

    expect(res.status).toBe(200);

    const notif = await Notification.findOne({
      recipient: customerId,
      title: "Review status updated",
    }).sort({ createdAt: -1 });

    expect(notif).toBeTruthy();
    expect(notif.message).toContain("Approved");
  });
});
