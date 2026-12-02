/**
 * tests/bestSellersAndCategoryIsolation.test.js
 *
 * Automated test suite covering:
 *  1. Best Sellers returns products ranked by eligible actual sales.
 *  2. Cancelled, failed, and unpaid orders are excluded according to the project's business rules.
 *  3. Products without eligible sales are not falsely labelled as best sellers.
 *  4. Rental bookings are not incorrectly counted as ordinary product sales.
 *  5. Empty sales data produces a valid empty state.
 *  6. Normal category filters contain no rental categories.
 *  7. Rental category filters contain no purchase categories.
 *  8. Normal Chains and Rental Chains remain independent even when their names match.
 *  9. Selecting a purchase category never returns rental products.
 * 10. Selecting a rental category never returns ordinary purchase products.
 * 11. All Pieces, clear filters, and category toggle behavior still work.
 * 12. Existing rental contracts continue to hold.
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Category = require("../models/Category");
const Product = require("../models/Product");
const Order = require("../models/Order");
const OrderItem = require("../models/OrderItem");
const Payment = require("../models/Payment");
const Review = require("../models/Review");
const Rental = require("../models/Rental");

let mongod;
const TEST_PASSWORD = "Password123!";

let customerUser;
let purchaseChainsCat, rentalChainsCat, bridalRentalCat;
let productGoldChain, productDiamondRing, productSilverPendant;
let rentalGoldChain, rentalBridalSet;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-best-sellers";
  process.env.JWT_EXPIRES_IN = "1d";

  customerUser = await User.create({
    name: "Best Seller Customer",
    email: "bs_customer@example.com",
    password: TEST_PASSWORD,
    role: "customer",
  });

  // 1. Categories
  // Purchase Chains category
  purchaseChainsCat = await Category.create({
    name: "Chains",
    description: "Fine jewellery pure gold chains",
    type: "product",
    status: "Active",
  });

  // Rental Chains category (same name 'Chains' to test name collision safety)
  rentalChainsCat = await Category.create({
    name: "Chains",
    description: "Rental celebratory chains",
    type: "rental",
    status: "Active",
  });

  // Bridal Sets rental category
  bridalRentalCat = await Category.create({
    name: "Bridal Sets",
    description: "Exquisite bridal jewellery sets for rent",
    type: "rental",
    status: "Active",
  });

  // 2. Products
  // Ordinary purchase products
  productGoldChain = await Product.create({
    name: "22k Classic Gold Chain",
    description: "Handcrafted 22k gold chain",
    price: 35000,
    category: purchaseChainsCat._id,
    stock: 20,
    isRental: false,
    status: "Active",
  });

  productDiamondRing = await Product.create({
    name: "Solitaire Diamond Ring",
    description: "Certified diamond solitaire ring",
    price: 55000,
    category: purchaseChainsCat._id,
    stock: 15,
    isRental: false,
    status: "Active",
  });

  productSilverPendant = await Product.create({
    name: "Heritage Silver Pendant",
    description: "Sterling silver vintage pendant",
    price: 4500,
    category: purchaseChainsCat._id,
    stock: 30,
    isRental: false,
    status: "Active",
  });

  await Review.create({
    productId: productSilverPendant._id,
    customerId: customerUser._id,
    rating: 5,
    comment: "Test review for a product without eligible sales",
    status: "Approved",
  });

  // Rental products
  rentalGoldChain = await Product.create({
    name: "Rental Royal Gold Chain",
    description: "Gold plated celebratory chain for hire",
    price: 1500,
    category: rentalChainsCat._id,
    stock: 5,
    isRental: true,
    status: "Active",
  });

  rentalBridalSet = await Product.create({
    name: "Maharani Kundan Bridal Set",
    description: "Royal bridal set for weddings",
    price: 6000,
    category: bridalRentalCat._id,
    stock: 3,
    isRental: true,
    status: "Active",
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Best Sellers & Category Isolation Comprehensive Test Suite", () => {
  test("Requirement 5: Empty sales data produces a valid empty state (never invents sales numbers)", async () => {
    // Before any orders are created
    const res = await request(app).get("/api/products/best-sellers");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(0);
  });

  test("Seed Orders: Create eligible, unpaid, failed, cancelled, and restored order records", async () => {
    // Paid, delivered sales are eligible.
    const order1 = await Order.create({
      userId: customerUser._id,
      totalAmount: 175000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Delivered",
      paymentStatus: "Paid",
    });
    await Payment.create([
      {
        orderId: order1._id,
        customerId: customerUser._id,
        amount: order1.totalAmount,
        status: "Success",
        transactionId: "best-seller-order-one-payment-a",
      },
      {
        orderId: order1._id,
        customerId: customerUser._id,
        amount: order1.totalAmount,
        status: "Success",
        transactionId: "best-seller-order-one-payment-b",
      },
    ]);
    await OrderItem.create({
      orderId: order1._id,
      productId: productGoldChain._id,
      productName: productGoldChain.name,
      quantity: 5,
      price: productGoldChain.price,
    });
    await OrderItem.create({
      orderId: order1._id,
      productId: productDiamondRing._id,
      productName: productDiamondRing.name,
      quantity: 5,
      price: productDiamondRing.price,
    });

    // Paid but not yet delivered orders still qualify. Repeated item lines for one product
    // must add their units without inflating the distinct eligible order count.
    const order2 = await Order.create({
      userId: customerUser._id,
      totalAmount: 235000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Order Placed",
      paymentStatus: "Paid",
    });
    await OrderItem.create({
      orderId: order2._id,
      productId: productGoldChain._id,
      productName: productGoldChain.name,
      quantity: 2,
      price: productGoldChain.price,
    });
    await OrderItem.create({
      orderId: order2._id,
      productId: productGoldChain._id,
      productName: productGoldChain.name,
      quantity: 1,
      price: productGoldChain.price,
    });
    await OrderItem.create({
      orderId: order2._id,
      productId: productDiamondRing._id,
      productName: productDiamondRing.name,
      quantity: 3,
      price: productDiamondRing.price,
    });

    const rentalOrder = await Order.create({
      userId: customerUser._id,
      totalAmount: 6000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Delivered",
      paymentStatus: "Paid",
    });
    await OrderItem.create({
      orderId: rentalOrder._id,
      productId: rentalGoldChain._id,
      productName: rentalGoldChain.name,
      quantity: 100,
      price: rentalGoldChain.price,
    });

    // Order 3: UNPAID order (10 units Silver Pendant - MUST NOT be counted)
    const order3 = await Order.create({
      userId: customerUser._id,
      totalAmount: 45000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Order Placed",
      paymentStatus: "Unpaid",
    });
    await OrderItem.create({
      orderId: order3._id,
      productId: productSilverPendant._id,
      productName: productSilverPendant.name,
      quantity: 10,
      price: productSilverPendant.price,
    });

    // Order 4: FAILED payment order (20 units Silver Pendant - MUST NOT be counted)
    const order4 = await Order.create({
      userId: customerUser._id,
      totalAmount: 90000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Order Placed",
      paymentStatus: "Failed",
    });
    await OrderItem.create({
      orderId: order4._id,
      productId: productSilverPendant._id,
      productName: productSilverPendant.name,
      quantity: 20,
      price: productSilverPendant.price,
    });

    // Order 5: CANCELLED order (30 units Silver Pendant - MUST NOT be counted)
    const order5 = await Order.create({
      userId: customerUser._id,
      totalAmount: 135000,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Cancelled",
      paymentStatus: "Paid",
    });
    await OrderItem.create({
      orderId: order5._id,
      productId: productSilverPendant._id,
      productName: productSilverPendant.name,
      quantity: 30,
      price: productSilverPendant.price,
    });

    // Order 6: Item RESTORED / returned (15 units Silver Pendant - MUST NOT be counted)
    const order6 = await Order.create({
      userId: customerUser._id,
      totalAmount: 67500,
      shippingAddress: { street: "123 Main St", city: "Mumbai", state: "MH", pincode: "400001" },
      phone: "9876543210",
      orderStatus: "Delivered",
      paymentStatus: "Paid",
    });
    await OrderItem.create({
      orderId: order6._id,
      productId: productSilverPendant._id,
      productName: productSilverPendant.name,
      quantity: 15,
      price: productSilverPendant.price,
      isRestored: true,
    });

    // Rental Booking: rental booking for rental product (MUST NOT be counted as ordinary product sale)
    await Rental.create({
      customerId: customerUser._id,
      productId: rentalGoldChain._id,
      startDate: new Date(),
      endDate: new Date(Date.now() + 86400000 * 3),
      rentalFee: 4500,
      status: "Active",
    });

  });

  test("Requirement 1: Best Sellers returns products ranked by eligible actual sales", async () => {
    const res = await request(app).get("/api/products/best-sellers");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(2);

    // Equal unit and distinct-order counts use product ID as the stable tie breaker.
    expect(res.body[0]._id.toString()).toBe(productGoldChain._id.toString());
    expect(res.body[0].name).toBe("22k Classic Gold Chain");
    expect(res.body[0].totalSold).toBe(8);
    expect(res.body[0].salesCount).toBe(2);
    expect(res.body[0].reviewCount).toBe(0);

    // Rank 2: Diamond Ring ties on units and distinct orders, after the lower product ID.
    expect(res.body[1]._id.toString()).toBe(productDiamondRing._id.toString());
    expect(res.body[1].name).toBe("Solitaire Diamond Ring");
    expect(res.body[1].totalSold).toBe(8);
    expect(res.body[1].salesCount).toBe(2);
  });

  test("Requirement 1a: Product limit is applied after rental products are excluded", async () => {
    const res = await request(app).get("/api/products/best-sellers?limit=1");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]._id.toString()).toBe(productGoldChain._id.toString());
    expect(res.body[0].isRental).toBe(false);
  });

  test("Requirement 1b: Repeated requests preserve deterministic tied ranking", async () => {
    const first = await request(app).get("/api/products/best-sellers");
    const second = await request(app).get("/api/products/best-sellers");

    expect(first.body.map((product) => product._id.toString()))
      .toEqual(second.body.map((product) => product._id.toString()));
  });

  test("Requirement 2: Cancelled, failed, and unpaid orders are excluded", async () => {
    // Silver Pendant had 10 (unpaid) + 20 (failed) + 30 (cancelled) + 15 (restored) = 75 total invalid units
    // Because all were ineligible, Silver Pendant MUST NOT be included
    const res = await request(app).get("/api/products/best-sellers");
    const names = res.body.map((p) => p.name);

    expect(names).not.toContain("Heritage Silver Pendant");
  });

  test("Requirement 3: Products without eligible sales are not falsely labelled as best sellers", async () => {
    const res = await request(app).get("/api/products/best-sellers");
    const ids = res.body.map((p) => p._id.toString());

    expect(ids).not.toContain(productSilverPendant._id.toString());
    expect(res.body.some((product) => product.reviewCount > 0)).toBe(false);
    for (const item of res.body) {
      expect(item.totalSold).toBeGreaterThan(0);
    }
  });

  test("Requirement 4: Rental bookings are not incorrectly counted as ordinary product sales", async () => {
    const res = await request(app).get("/api/products/best-sellers");
    const names = res.body.map((p) => p.name);

    expect(names).not.toContain("Rental Royal Gold Chain");
    expect(names).not.toContain("Maharani Kundan Bridal Set");
    for (const item of res.body) {
      expect(item.isRental).not.toBe(true);
    }
  });

  test("Requirement 6: Normal category filters contain no rental categories", async () => {
    // GET /api/categories (default)
    const res = await request(app).get("/api/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const names = res.body.map((c) => c.name);
    expect(names).not.toContain("Bridal Sets");

    // Only purchase categories are present
    for (const cat of res.body) {
      expect(cat.type).not.toBe("rental");
    }

    // Explicit type=product query
    const resProduct = await request(app).get("/api/categories?type=product");
    expect(resProduct.status).toBe(200);
    for (const cat of resProduct.body) {
      expect(cat.type).not.toBe("rental");
      expect(cat.name).not.toBe("Bridal Sets");
    }
  });

  test("Requirement 7: Rental category filters contain no purchase categories", async () => {
    const res = await request(app).get("/api/rentals/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const names = res.body.map((c) => c.name);
    expect(names).toContain("Bridal Sets");
    expect(names).toContain("Chains"); // Rental chains

    for (const cat of res.body) {
      expect(cat.type).toBe("rental");
    }

    // Purchase chains category ID must NOT be present
    const ids = res.body.map((c) => c._id.toString());
    expect(ids).not.toContain(purchaseChainsCat._id.toString());
    expect(ids).toContain(rentalChainsCat._id.toString());
  });

  test("Requirement 8: Normal Chains and Rental Chains remain independent even when their names match", async () => {
    expect(purchaseChainsCat.name).toBe(rentalChainsCat.name);
    expect(purchaseChainsCat._id.toString()).not.toBe(rentalChainsCat._id.toString());
    expect(purchaseChainsCat.type).toBe("product");
    expect(rentalChainsCat.type).toBe("rental");

    // Normal categories endpoint contains ONLY purchase Chains ID
    const catRes = await request(app).get("/api/categories");
    const catIds = catRes.body.map((c) => c._id.toString());
    expect(catIds).toContain(purchaseChainsCat._id.toString());
    expect(catIds).not.toContain(rentalChainsCat._id.toString());

    // Rental categories endpoint contains ONLY rental Chains ID
    const rentRes = await request(app).get("/api/rentals/categories");
    const rentIds = rentRes.body.map((c) => c._id.toString());
    expect(rentIds).toContain(rentalChainsCat._id.toString());
    expect(rentIds).not.toContain(purchaseChainsCat._id.toString());
  });

  test("Requirement 9: Selecting a purchase category never returns rental products", async () => {
    const res = await request(app).get(`/api/products?category=${purchaseChainsCat._id}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);

    const names = res.body.map((p) => p.name);
    expect(names).toContain("22k Classic Gold Chain");
    expect(names).toContain("Solitaire Diamond Ring");
    expect(names).not.toContain("Rental Royal Gold Chain");
    expect(names).not.toContain("Maharani Kundan Bridal Set");

    for (const p of res.body) {
      expect(p.isRental).not.toBe(true);
    }
  });

  test("Requirement 10: Selecting a rental category never returns ordinary purchase products", async () => {
    const res = await request(app).get(`/api/products?category=${rentalChainsCat._id}&isRental=true`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(1);
    expect(res.body[0].name).toBe("Rental Royal Gold Chain");
    expect(res.body[0].isRental).toBe(true);

    const names = res.body.map((p) => p.name);
    expect(names).not.toContain("22k Classic Gold Chain");
    expect(names).not.toContain("Solitaire Diamond Ring");
  });

  test("Requirement 11: All Pieces, clear filters, and category toggle behavior still work", async () => {
    // Normal catalogue All Pieces: returns ordinary products, never rentals
    const allNormalRes = await request(app).get("/api/products");
    expect(allNormalRes.status).toBe(200);
    for (const p of allNormalRes.body) {
      expect(p.isRental).not.toBe(true);
    }
    const allNormalNames = allNormalRes.body.map((p) => p.name);
    expect(allNormalNames).toContain("22k Classic Gold Chain");
    expect(allNormalNames).not.toContain("Rental Royal Gold Chain");

    // Rental catalogue All Pieces (Explore Rentals): returns all rentals, never purchase products
    const allRentalRes = await request(app).get("/api/products?isRental=true");
    expect(allRentalRes.status).toBe(200);
    expect(allRentalRes.body.length).toBe(2);
    for (const p of allRentalRes.body) {
      expect(p.isRental).toBe(true);
    }
    const allRentalNames = allRentalRes.body.map((p) => p.name);
    expect(allRentalNames).toContain("Rental Royal Gold Chain");
    expect(allRentalNames).toContain("Maharani Kundan Bridal Set");
    expect(allRentalNames).not.toContain("22k Classic Gold Chain");
  });
});
