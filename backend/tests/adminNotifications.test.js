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
const OrderItem = require("../models/OrderItem");
const Rental = require("../models/Rental");
const Review = require("../models/Review");
const AppReview = require("../models/AppReview");
const Notification = require("../models/Notification");
const { notifyRoles, notifyStaffAndAdmins } = require("../utils/notificationHelper");

let mongod;
const PASSWORD = "Password123!";

let superadminToken, adminToken, staffToken, customerToken;
let superadminId, adminId, staffId, inactiveAdminId, customerId;
let testCategory, testProduct;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-admin-notifications";
  process.env.JWT_EXPIRES_IN = "1d";

  // Create Superadmin (Active)
  const sa = await User.create({
    name: "Super Admin",
    username: "superadmin_adm",
    password: PASSWORD,
    role: "superadmin",
    isActive: true,
  });
  superadminId = sa._id.toString();

  // Create Admin (Active)
  const admin = await User.create({
    name: "Main Admin",
    username: "admin_adm",
    password: PASSWORD,
    role: "admin",
    isActive: true,
  });
  adminId = admin._id.toString();

  // Create Staff (Active)
  const staff = await User.create({
    name: "Operations Staff",
    username: "staff_adm",
    password: PASSWORD,
    role: "staff",
    isActive: true,
  });
  staffId = staff._id.toString();

  // Create Deactivated Admin (isActive: false)
  const inactiveAdmin = await User.create({
    name: "Inactive Admin",
    username: "inactive_adm",
    password: PASSWORD,
    role: "admin",
    isActive: false,
  });
  inactiveAdminId = inactiveAdmin._id.toString();

  // Create Customer (Active)
  const customer = await User.create({
    name: "Shopper Jane",
    email: "shopper_jane@test.com",
    password: PASSWORD,
    role: "customer",
    isActive: true,
  });
  customerId = customer._id.toString();

  // Login tokens
  const saLogin = await request(app).post("/api/auth/login").send({ username: "superadmin_adm", password: PASSWORD });
  superadminToken = saLogin.body.token;

  const adminLogin = await request(app).post("/api/auth/login").send({ username: "admin_adm", password: PASSWORD });
  adminToken = adminLogin.body.token;

  const staffLogin = await request(app).post("/api/auth/login").send({ username: "staff_adm", password: PASSWORD });
  staffToken = staffLogin.body.token;

  const customerLogin = await request(app).post("/api/auth/login").send({ email: "shopper_jane@test.com", password: PASSWORD });
  customerToken = customerLogin.body.token;

  // Catalogue
  testCategory = await Category.create({ name: "Necklaces", slug: "necklaces" });
  testProduct = await Product.create({
    name: "Diamond Pendant",
    price: 12000,
    category: testCategory._id,
    stock: 10,
    available: true,
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("Admin & Staff Notification System", () => {
  beforeEach(async () => {
    // Clear notifications between test cases for clean assertion boundaries
    await Notification.deleteMany({});
  });

  // 1 & 2 & 3: Order placement notifies active staff, admin, superadmin; not inactive or customer
  it("1, 2, 3. Active staff, admin, and superadmin receive order notifications; inactive and customer accounts do not receive staff notifications", async () => {
    let cart = await Cart.findOne({ userId: customerId });
    if (!cart) cart = await Cart.create({ userId: customerId });
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: testProduct._id, quantity: 1, price: 12000 });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: {
          street: "123 Diamond Ave",
          city: "Mumbai",
          state: "Maharashtra",
          pincode: "400001",
        },
        phone: "9876543210",
      });

    expect(res.status).toBe(201);
    const orderId = res.body.order._id;

    // Customer receives their own notification
    const customerNotifs = await Notification.find({ recipient: customerId });
    expect(customerNotifs.length).toBe(1);
    expect(customerNotifs[0].title).toBe("Order placed successfully");

    // Staff, admin, and superadmin receive "New order received"
    const staffNotifs = await Notification.find({ recipient: staffId });
    expect(staffNotifs.length).toBe(1);
    expect(staffNotifs[0].title).toBe("New order received");
    expect(staffNotifs[0].message).toContain(orderId);

    const adminNotifs = await Notification.find({ recipient: adminId });
    expect(adminNotifs.length).toBe(1);
    expect(adminNotifs[0].title).toBe("New order received");
    expect(adminNotifs[0].message).toContain(orderId);

    const saNotifs = await Notification.find({ recipient: superadminId });
    expect(saNotifs.length).toBe(1);
    expect(saNotifs[0].title).toBe("New order received");
    expect(saNotifs[0].message).toContain(orderId);

    // Inactive admin must NOT receive any notification
    const inactiveNotifs = await Notification.find({ recipient: inactiveAdminId });
    expect(inactiveNotifs.length).toBe(0);

    // Customer must NOT receive the staff/admin notification
    const customerStaffNotifs = await Notification.find({ recipient: customerId, title: "New order received" });
    expect(customerStaffNotifs.length).toBe(0);
  });

  // 4: Rental request notifications
  it("4. Rental request notifications are generated after successful creation", async () => {
    const startDate = new Date(Date.now() + 86400000);
    const endDate = new Date(Date.now() + 86400000 * 4);

    const res = await request(app)
      .post("/api/rentals")
      .set(authHeader(customerToken))
      .send({
        productId: testProduct._id.toString(),
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        notes: "Wedding event",
      });

    expect(res.status).toBe(201);
    const rentalId = res.body.rental._id;

    // Staff, admin, and superadmin receive "New rental request"
    const staffRentalNotifs = await Notification.find({ recipient: staffId, title: "New rental request" });
    expect(staffRentalNotifs.length).toBe(1);
    expect(staffRentalNotifs[0].message).toContain(rentalId);

    const adminRentalNotifs = await Notification.find({ recipient: adminId, title: "New rental request" });
    expect(adminRentalNotifs.length).toBe(1);

    const saRentalNotifs = await Notification.find({ recipient: superadminId, title: "New rental request" });
    expect(saRentalNotifs.length).toBe(1);

    // Inactive admin must not receive any
    const inactiveNotifs = await Notification.find({ recipient: inactiveAdminId });
    expect(inactiveNotifs.length).toBe(0);
  });

  // 5: Product review notifications reach admin and superadmin (staff excluded)
  it("5. Product review notifications reach admin and superadmin, excluding staff", async () => {
    // Deliver an order for customer so they are eligible to review
    const deliveredOrder = await Order.create({
      userId: customerId,
      totalAmount: 12000,
      orderStatus: "Delivered",
      paymentStatus: "Paid",
      shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
      phone: "9876543210",
    });
    await OrderItem.create({
      orderId: deliveredOrder._id,
      productId: testProduct._id,
      productName: testProduct.name,
      quantity: 1,
      price: 12000,
    });

    const res = await request(app)
      .post(`/api/reviews/product/${testProduct._id}`)
      .set(authHeader(customerToken))
      .send({
        rating: 5,
        comment: "Absolutely breathtaking design and sparkle!",
      });

    expect(res.status).toBe(201);

    // Admin and Superadmin must receive "New product review submitted"
    const adminNotifs = await Notification.find({ recipient: adminId, title: "New product review submitted" });
    expect(adminNotifs.length).toBe(1);
    expect(adminNotifs[0].message).toContain(testProduct.name);

    const saNotifs = await Notification.find({ recipient: superadminId, title: "New product review submitted" });
    expect(saNotifs.length).toBe(1);

    // Staff does not moderate reviews, so staff must NOT receive it
    const staffNotifs = await Notification.find({ recipient: staffId, title: "New product review submitted" });
    expect(staffNotifs.length).toBe(0);
  });

  // 6: App review notifications
  it("6. App review notifications work and notify admin and superadmin", async () => {
    const res = await request(app)
      .post("/api/app-reviews")
      .set(authHeader(customerToken))
      .send({
        rating: 5,
        comment: "Smooth checkout and great user interface!",
      });

    expect(res.status).toBe(201);

    const adminNotifs = await Notification.find({ recipient: adminId, title: "New app review submitted" });
    expect(adminNotifs.length).toBe(1);

    const saNotifs = await Notification.find({ recipient: superadminId, title: "New app review submitted" });
    expect(saNotifs.length).toBe(1);

    const staffNotifs = await Notification.find({ recipient: staffId, title: "New app review submitted" });
    expect(staffNotifs.length).toBe(0);
  });

  // 7: Notification failures do not break business operations
  it("7. Notification failures do not break primary business operations", async () => {
    let cart = await Cart.findOne({ userId: customerId });
    if (!cart) cart = await Cart.create({ userId: customerId });
    await CartItem.deleteMany({ cartId: cart._id });
    await CartItem.create({ cartId: cart._id, productId: testProduct._id, quantity: 1, price: 12000 });

    // Spy on Notification.insertMany to simulate error
    const spy = jest.spyOn(Notification, "insertMany").mockImplementationOnce(() => {
      throw new Error("Simulated database failure during batch notification");
    });

    const res = await request(app)
      .post("/api/orders")
      .set(authHeader(customerToken))
      .send({
        shippingAddress: {
          street: "789 Emerald Rd",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
        },
        phone: "9876543210",
      });

    // Order must still succeed with 201
    expect(res.status).toBe(201);
    expect(res.body.order).toBeDefined();

    spy.mockRestore();
  });

  // 8: Existing customer notifications remain functional
  it("8. Existing customer notifications remain fully functional", async () => {
    // Admin updates order status
    const testOrder = await Order.create({
      userId: customerId,
      totalAmount: 5000,
      orderStatus: "Order Placed",
      paymentStatus: "Unpaid",
      shippingAddress: { street: "123 St", city: "City", state: "State", pincode: "123456" },
      phone: "9876543210",
    });

    const updateRes = await request(app)
      .put(`/api/admin/orders/${testOrder._id}/status`)
      .set(authHeader(adminToken))
      .send({ orderStatus: "Confirmed" });

    expect(updateRes.status).toBe(200);

    const custNotif = await Notification.findOne({
      recipient: customerId,
      title: "Order status updated",
    });
    expect(custNotif).toBeTruthy();
    expect(custNotif.message).toContain("Confirmed");
  });

  // 9 & 10: GET /api/notifications returns correct recipient and unread count
  it("9, 10. GET /api/notifications returns the correct recipient's notifications and unread count", async () => {
    // Generate notifications for admin and staff
    await notifyStaffAndAdmins({
      title: "Notice 1",
      message: "First update",
    });
    await notifyStaffAndAdmins({
      title: "Notice 2",
      message: "Second update",
    });

    // Admin feed check
    const adminFeed = await request(app)
      .get("/api/notifications")
      .set(authHeader(adminToken));

    expect(adminFeed.status).toBe(200);
    expect(adminFeed.body.notifications.length).toBe(2);
    expect(adminFeed.body.unreadCount).toBe(2);
    expect(adminFeed.body.notifications[0].title).toBe("Notice 2");
    // Ensure internal recipient field is NOT leaked
    expect(adminFeed.body.notifications[0].recipient).toBeUndefined();

    // Staff feed check (staff sees only their own copy)
    const staffFeed = await request(app)
      .get("/api/notifications")
      .set(authHeader(staffToken));

    expect(staffFeed.status).toBe(200);
    expect(staffFeed.body.notifications.length).toBe(2);
    expect(staffFeed.body.unreadCount).toBe(2);
  });

  // 11: Marking notifications read does not affect other users' records
  it("11. Marking notifications read does not affect other users' records", async () => {
    await notifyStaffAndAdmins({
      title: "Shared Event",
      message: "Something happened",
    });

    const adminNotif = await Notification.findOne({ recipient: adminId });
    const staffNotif = await Notification.findOne({ recipient: staffId });
    expect(adminNotif.isRead).toBe(false);
    expect(staffNotif.isRead).toBe(false);

    // Admin marks their own notification as read
    const markRes = await request(app)
      .patch(`/api/notifications/${adminNotif._id}/read`)
      .set(authHeader(adminToken));

    expect(markRes.status).toBe(200);
    expect(markRes.body.notification.isRead).toBe(true);

    // Verify staff's notification remains unread
    const staffReloaded = await Notification.findById(staffNotif._id);
    expect(staffReloaded.isRead).toBe(false);

    // Admin cannot mark staff's notification as read (IDOR prevention)
    const idorRes = await request(app)
      .patch(`/api/notifications/${staffNotif._id}/read`)
      .set(authHeader(adminToken));
    expect(idorRes.status).toBe(404);
  });

  // 12: Existing role protections remain intact
  it("12. Role protections remain intact across notification endpoints", async () => {
    // Unauthenticated request
    const unauthRes = await request(app).get("/api/notifications");
    expect(unauthRes.status).toBe(401);

    // Customer can access their own notifications but not admin-specific routes
    const custRes = await request(app)
      .get("/api/notifications")
      .set(authHeader(customerToken));
    expect(custRes.status).toBe(200);

    const custAdminForbidden = await request(app)
      .get("/api/admin/orders")
      .set(authHeader(customerToken));
    expect(custAdminForbidden.status).toBe(403);
  });
});
