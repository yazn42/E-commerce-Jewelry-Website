/**
 * tests/superadminPasswordAndStockValidation.test.js
 *
 * Test suite for:
 *   1. Superadmin Password Validation:
 *      - Minimum 6 characters
 *      - At least one alphabet (A-Z/a-z)
 *      - At least one number (0-9)
 *      - At least one special symbol
 *      - Rejection of invalid passwords (missing alphabet, missing number, missing symbol, too short)
 *      - bcrypt hashing and authentication verification
 *   2. Out-of-Stock Product Handling:
 *      - In-stock products remain visible and purchasable
 *      - Zero-stock products cannot be added to cart
 *      - Out-of-stock products cannot have quantity increased
 *      - When product stock becomes 0 while in cart, checkout is blocked
 *      - In-stock products deduct stock properly upon order placement
 */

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
const { validateSuperadminPassword } = require("../controllers/authController");

describe("Superadmin Password Validation & Out-Of-Stock Products", () => {
  let mongod;
  const INITIAL_PASSWORD = "OldPassword@123";

  let superadminUser, customerUser;
  let superadminToken, customerToken;
  let testCategory;

  const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

  const login = async (credentials) => {
    const res = await request(app).post("/api/auth/login").send(credentials);
    return res.body.token;
  };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());

    process.env.JWT_SECRET = "superadmin-stock-test-secret-key-123";
    process.env.JWT_EXPIRES_IN = "1d";

    testCategory = await Category.create({ name: "Rings", description: "Rings collection" });

    superadminUser = await User.create({
      name: "Master SuperAdmin",
      username: "master_superadmin",
      password: INITIAL_PASSWORD,
      role: "superadmin",
    });

    customerUser = await User.create({
      name: "Test Customer",
      email: "cust_stock_test@example.com",
      password: "CustomerPass123",
      role: "customer",
      phone: "9876543210",
      address: {
        street: "123 Main St",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400001",
      },
    });

    superadminToken = await login({ username: "master_superadmin", password: INITIAL_PASSWORD });
    customerToken = await login({ email: "cust_stock_test@example.com", password: "CustomerPass123" });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  // =========================================================================
  // TASK 1: SUPERADMIN PASSWORD VALIDATION
  // =========================================================================
  describe("Task 1: Superadmin Password Complexity Validation", () => {
    test("1. validateSuperadminPassword helper correctly evaluates complexity rules", () => {
      // Valid
      expect(validateSuperadminPassword("Yasin@123")).toBe(true);
      expect(validateSuperadminPassword("Pass#999")).toBe(true);
      expect(validateSuperadminPassword("Admin$2026")).toBe(true);

      // Invalid
      expect(validateSuperadminPassword("Yasin123")).toBe(false); // No special symbol
      expect(validateSuperadminPassword("Yasin@")).toBe(false);   // No number
      expect(validateSuperadminPassword("123@45")).toBe(false);   // No alphabet
      expect(validateSuperadminPassword("Ab@1")).toBe(false);     // Too short (< 6 chars)
      expect(validateSuperadminPassword("")).toBe(false);         // Empty
      expect(validateSuperadminPassword(null)).toBe(false);       // Non-string
    });

    test("2. Rejects password with no special symbol (e.g., Yasin123)", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(superadminToken))
        .send({
          currentPassword: INITIAL_PASSWORD,
          newPassword: "Yasin123",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/special symbol/i);
    });

    test("3. Rejects password with no number (e.g., Yasin@)", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(superadminToken))
        .send({
          currentPassword: INITIAL_PASSWORD,
          newPassword: "Yasin@",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/number/i);
    });

    test("4. Rejects password with no alphabet (e.g., 123@45)", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(superadminToken))
        .send({
          currentPassword: INITIAL_PASSWORD,
          newPassword: "123@45",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/letter|alphabet/i);
    });

    test("5. Rejects password shorter than 6 characters (e.g., Ab@1)", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(superadminToken))
        .send({
          currentPassword: INITIAL_PASSWORD,
          newPassword: "Ab@1",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/at least 6 characters/i);
    });

    test("6. Accepts valid password containing letters, numbers, and special symbols (e.g., Yasin@123)", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(superadminToken))
        .send({
          currentPassword: INITIAL_PASSWORD,
          newPassword: "Yasin@123",
        });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeTruthy();
      expect(res.body.message).toMatch(/successfully/i);

      // Verify authentication works with new password
      const newLoginToken = await login({ username: "master_superadmin", password: "Yasin@123" });
      expect(newLoginToken).toBeTruthy();

      // Old password no longer works
      const oldLoginRes = await request(app)
        .post("/api/auth/login")
        .send({ username: "master_superadmin", password: INITIAL_PASSWORD });
      expect(oldLoginRes.status).toBe(401);

      // Password in database is bcrypt hashed, not plaintext
      const dbUser = await User.findById(superadminUser._id).select("+password");
      expect(dbUser.password).not.toBe("Yasin@123");
      expect(dbUser.password.startsWith("$2")).toBe(true);

      // Update superadminToken for subsequent tests
      superadminToken = newLoginToken;
    });

    test("7. Customer password change remains functional without superadmin-only restrictions", async () => {
      const res = await request(app)
        .put("/api/auth/change-password")
        .set(authHeader(customerToken))
        .send({
          currentPassword: "CustomerPass123",
          newPassword: "CustomerPass456",
        });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeTruthy();
      customerToken = res.body.token;
    });
  });

  // =========================================================================
  // TASK 2: OUT-OF-STOCK PRODUCTS
  // =========================================================================
  describe("Task 2: Out-Of-Stock Products & Stock Enforcement", () => {
    let inStockProduct, zeroStockProduct;

    beforeEach(async () => {
      await CartItem.deleteMany({});
      await Cart.deleteMany({});

      inStockProduct = await Product.create({
        name: "Diamond Solitaire Ring",
        description: "Brilliant diamond ring",
        price: 25000,
        stock: 5,
        status: "Active",
        available: true,
        category: testCategory._id,
      });

      zeroStockProduct = await Product.create({
        name: "Gold Wedding Band",
        description: "Pure gold band",
        price: 15000,
        stock: 0,
        status: "Out of Stock",
        available: true,
        category: testCategory._id,
      });
    });

    test("8. In-stock products can be added to cart successfully", async () => {
      const res = await request(app)
        .post("/api/cart/items")
        .set(authHeader(customerToken))
        .send({ productId: inStockProduct._id.toString(), quantity: 1 });

      expect(res.status).toBe(201);
      expect(res.body.cart.items.length).toBe(1);
      expect(res.body.cart.items[0].product.name).toBe("Diamond Solitaire Ring");
    });

    test("9. Out-of-stock product (stock=0) cannot be added to cart (400)", async () => {
      const res = await request(app)
        .post("/api/cart/items")
        .set(authHeader(customerToken))
        .send({ productId: zeroStockProduct._id.toString(), quantity: 1 });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/out of stock/i);
    });

    test("10. Out-of-stock product cannot have quantity increased in cart (400)", async () => {
      // Create a cart item directly in DB with an in-stock product
      const cart = await Cart.create({ userId: customerUser._id });
      const cartItem = await CartItem.create({
        cartId: cart._id,
        productId: zeroStockProduct._id,
        quantity: 1,
        price: zeroStockProduct.price,
      });

      const res = await request(app)
        .put(`/api/cart/items/${cartItem._id}`)
        .set(authHeader(customerToken))
        .send({ quantity: 2 });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/out of stock/i);
    });

    test("11. When stock changes to zero while in cart, checkout is blocked (400)", async () => {
      // 1. Add in-stock product to customer's cart
      const addRes = await request(app)
        .post("/api/cart/items")
        .set(authHeader(customerToken))
        .send({ productId: inStockProduct._id.toString(), quantity: 2 });
      expect(addRes.status).toBe(201);

      // 2. Simulate stock depletion in the database (stock drops to 0)
      await Product.findByIdAndUpdate(inStockProduct._id, { stock: 0, status: "Out of Stock" });

      // 3. Customer attempts checkout
      const checkoutRes = await request(app)
        .post("/api/orders")
        .set(authHeader(customerToken))
        .send({
          paymentMethod: "cod",
          shippingAddress: {
            street: "123 Main St",
            city: "Mumbai",
            state: "Maharashtra",
            pincode: "400001",
            phone: "9876543210",
          },
        });

      expect(checkoutRes.status).toBe(400);
      expect(checkoutRes.body.message).toMatch(/out of stock/i);

      // No order was created
      const orderCount = await Order.countDocuments({});
      expect(orderCount).toBe(0);
    });

    test("12. In-stock products remain purchasable and stock decrements correctly", async () => {
      // Customer adds 2 units of in-stock product
      await request(app)
        .post("/api/cart/items")
        .set(authHeader(customerToken))
        .send({ productId: inStockProduct._id.toString(), quantity: 2 });

      const checkoutRes = await request(app)
        .post("/api/orders")
        .set(authHeader(customerToken))
        .send({
          paymentMethod: "cod",
          shippingAddress: {
            street: "123 Main St",
            city: "Mumbai",
            state: "Maharashtra",
            pincode: "400001",
            phone: "9876543210",
          },
        });

      expect(checkoutRes.status).toBe(201);
      expect(checkoutRes.body.order).toBeTruthy();
      expect(checkoutRes.body.order.orderStatus).toBe("Order Placed");

      // Verify product stock decremented from 5 to 3
      const updatedProduct = await Product.findById(inStockProduct._id);
      expect(updatedProduct.stock).toBe(3);
    });
  });
});
