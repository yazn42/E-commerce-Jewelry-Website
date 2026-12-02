/**
 * tests/rentalCategories.test.js
 *
 * Comprehensive test suite for:
 *   - Dynamic Rental Category Management:
 *     - Creating rental categories (Bridal Sets, Reception Sets, Chains, etc.)
 *     - Listing rental categories (isolated from purchase product categories)
 *     - Retrieving rental category by ID
 *     - Updating rental category
 *     - Rejecting duplicate category names within the rental section
 *     - Allowing identical category names in both Product and Rental sections (e.g., "Chains")
 *     - Rejecting invalid or empty category names
 *     - Enforcing authorization (admin/superadmin only; reject customer / public mutations)
 *     - Deleting rental category safely (succeeds when empty, 409 conflict when referenced)
 *   - Connecting Rental Items to Categories:
 *     - Assigning rental item to a rental category
 *     - Rejecting invalid or nonexistent category IDs
 *     - Rejecting cross-assignment (purchase category on rental item, rental category on purchase product)
 *     - Filtering rental items by category
 *     - Ensuring rental items do not leak into default purchase products query
 *     - Preserving existing rental booking functionality (booking calculation, overlap check, notifications)
 *     - Filtering rental bookings by category
 */

const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("../app");
const User = require("../models/User");
const Category = require("../models/Category");
const Product = require("../models/Product");
const Rental = require("../models/Rental");

let mongod;
const TEST_PASSWORD = "Password123!";

let adminToken, superadminToken, customerToken;
let adminId, customerId;
let bridalCategoryId, receptionCategoryId, rentalChainsCategoryId, productChainsCategoryId;
let bridalSetItemId;

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const loginUser = async (credentials) => {
  const res = await request(app).post("/api/auth/login").send(credentials);
  return res.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  process.env.JWT_SECRET = "test-jwt-secret-for-rental-categories";
  process.env.JWT_EXPIRES_IN = "1d";

  // Create base users
  const sa = await User.create({
    name: "Rental SuperAdmin",
    username: "rental_superadmin",
    password: TEST_PASSWORD,
    role: "superadmin",
  });

  const admin = await User.create({
    name: "Rental Admin",
    username: "rental_admin",
    password: TEST_PASSWORD,
    role: "admin",
  });
  adminId = admin._id.toString();

  const customer = await User.create({
    name: "Rental Customer",
    email: "rental_customer@example.com",
    password: TEST_PASSWORD,
    role: "customer",
  });
  customerId = customer._id.toString();

  superadminToken = await loginUser({ username: "rental_superadmin", password: TEST_PASSWORD });
  adminToken = await loginUser({ username: "rental_admin", password: TEST_PASSWORD });
  customerToken = await loginUser({ email: "rental_customer@example.com", password: TEST_PASSWORD });

  // Seed a purchase product category (e.g., "Chains" for purchase)
  const prodChains = await Category.create({
    name: "Chains",
    description: "Purchase gold and silver chains",
    type: "product",
    status: "Active",
  });
  productChainsCategoryId = prodChains._id.toString();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("1. DYNAMIC RENTAL CATEGORY MANAGEMENT", () => {
  test("Admin can create rental categories (Bridal Sets & Reception Sets)", async () => {
    // 1. Bridal Sets
    const res1 = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(adminToken))
      .send({
        name: "Bridal Sets",
        description: "Full bridal jewellery sets for rent",
      });

    expect(res1.status).toBe(201);
    expect(res1.body.name).toBe("Bridal Sets");
    expect(res1.body.type).toBe("rental");
    expect(res1.body.status).toBe("Active");
    bridalCategoryId = res1.body._id;

    // 2. Reception Sets
    const res2 = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(adminToken))
      .send({
        name: "Reception Sets",
        description: "Elegant reception jewellery sets for rent",
      });

    expect(res2.status).toBe(201);
    expect(res2.body.name).toBe("Reception Sets");
    expect(res2.body.type).toBe("rental");
    receptionCategoryId = res2.body._id;
  });

  test("The same category name ('Chains') can exist in both Products and Rental sections without collision", async () => {
    const res = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(adminToken))
      .send({
        name: "Chains",
        description: "Heavy gold and antique chains for rent",
      });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Chains");
    expect(res.body.type).toBe("rental");
    rentalChainsCategoryId = res.body._id;

    // Verify both exist with distinct IDs and types
    expect(rentalChainsCategoryId).not.toBe(productChainsCategoryId);

    const prodCategory = await Category.findById(productChainsCategoryId);
    const rentCategory = await Category.findById(rentalChainsCategoryId);
    expect(prodCategory.name).toBe("Chains");
    expect(prodCategory.type).toBe("product");
    expect(rentCategory.name).toBe("Chains");
    expect(rentCategory.type).toBe("rental");
  });

  test("Rejects duplicate category names within the rental section (case-insensitive)", async () => {
    const res = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(adminToken))
      .send({
        name: "bridal sets", // lowercase duplicate
        description: "Duplicate test",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already exists/i);
  });

  test("Rejects empty or whitespace category name", async () => {
    const res = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(adminToken))
      .send({
        name: "   ",
        description: "Invalid name test",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/required/i);
  });

  test("Rejects unauthorized category creation by customer or unauthenticated request", async () => {
    const resCustomer = await request(app)
      .post("/api/rentals/categories")
      .set(authHeader(customerToken))
      .send({ name: "Anklets" });

    expect(resCustomer.status).toBe(403);

    const resAnon = await request(app)
      .post("/api/rentals/categories")
      .send({ name: "Anklets" });

    expect(resAnon.status).toBe(401);
  });

  test("Customer and public can list rental categories, and product categories do not leak into rental list", async () => {
    const res = await request(app).get("/api/rentals/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(3);

    // All categories in this list must have type 'rental'
    res.body.forEach((cat) => {
      expect(cat.type).toBe("rental");
    });

    const names = res.body.map((c) => c.name);
    expect(names).toContain("Bridal Sets");
    expect(names).toContain("Reception Sets");
    expect(names).toContain("Chains");

    // Product categories must not be in this list
    const hasProductCategory = res.body.some((c) => c._id === productChainsCategoryId);
    expect(hasProductCategory).toBe(false);
  });

  test("Default purchase categories listing (/api/categories) does not leak rental categories", async () => {
    const res = await request(app).get("/api/categories");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    const rentalFound = res.body.some((c) => c.type === "rental");
    expect(rentalFound).toBe(false);
  });

  test("Can retrieve rental category by valid ID", async () => {
    const res = await request(app).get(`/api/rentals/categories/${bridalCategoryId}`);

    expect(res.status).toBe(200);
    expect(res.body._id).toBe(bridalCategoryId);
    expect(res.body.name).toBe("Bridal Sets");
  });

  test("Retrieving category with invalid or nonexistent ID fails gracefully", async () => {
    const resInvalid = await request(app).get("/api/rentals/categories/not-an-id");
    expect(resInvalid.status).toBe(400);

    const resNonExistent = await request(app).get(`/api/rentals/categories/${new mongoose.Types.ObjectId()}`);
    expect(resNonExistent.status).toBe(404);
  });

  test("Admin can update rental category description and status", async () => {
    const res = await request(app)
      .put(`/api/rentals/categories/${receptionCategoryId}`)
      .set(authHeader(adminToken))
      .send({
        description: "Updated luxury reception sets",
        status: "Active",
      });

    expect(res.status).toBe(200);
    expect(res.body.description).toBe("Updated luxury reception sets");
  });

  test("Rejects updating category name to an existing rental category name", async () => {
    const res = await request(app)
      .put(`/api/rentals/categories/${receptionCategoryId}`)
      .set(authHeader(adminToken))
      .send({ name: "Bridal Sets" }); // already used

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already exists/i);
  });

  test("Safe deletion: Can delete an empty rental category", async () => {
    // Create temporary category
    const tempCat = await Category.create({
      name: "Temporary Sets",
      type: "rental",
      status: "Active",
    });

    const res = await request(app)
      .delete(`/api/rentals/categories/${tempCat._id}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted successfully/i);

    const check = await Category.findById(tempCat._id);
    expect(check).toBeNull();
  });

  test("A purchase product does not block deletion of a rental category when no rental item references that category", async () => {
    // Create a rental category
    const rentalCat = await Category.create({
      name: "Temporary Non-Blocked Category",
      type: "rental",
      status: "Active",
    });

    // Create a regular purchase product (isRental: false) that references this category ID
    await Product.create({
      name: "Legacy Purchase Product",
      price: 10000,
      stock: 5,
      category: rentalCat._id,
      isRental: false,
    });

    // Attempting to delete the rental category should succeed because no rental item references it
    const res = await request(app)
      .delete(`/api/rentals/categories/${rentalCat._id}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted successfully/i);

    const check = await Category.findById(rentalCat._id);
    expect(check).toBeNull();
  });
});

describe("2. CONNECTING RENTAL ITEMS TO CATEGORIES", () => {
  test("Admin can create a rental item associated with a rental category", async () => {
    const res = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Royal Kundan Bridal Set",
        description: "24K gold plated royal kundan bridal necklace with matching earrings and maang tikka",
        price: 80000,
        stock: 2,
        category: bridalCategoryId,
        material: "Gold Plated Kundan",
      });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Royal Kundan Bridal Set");
    expect(res.body.isRental).toBe(true);
    expect(res.body.price).toBe(80000);
    expect(res.body.stock).toBe(2);
    expect(res.body.category._id).toBe(bridalCategoryId);
    bridalSetItemId = res.body._id;
  });

  test("Rejects creating rental item with invalid or nonexistent category ID", async () => {
    const resInvalid = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Invalid Category Set",
        price: 50000,
        category: "invalid-id",
      });

    expect(resInvalid.status).toBe(400);

    const resNonExistent = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Nonexistent Category Set",
        price: 50000,
        category: new mongoose.Types.ObjectId().toString(),
      });

    expect(resNonExistent.status).toBe(400);
    expect(resNonExistent.body.message).toMatch(/does not exist/i);
  });

  test("Rejects assigning a purchase product category to a rental item", async () => {
    const res = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Cross Section Failure Item",
        price: 30000,
        category: productChainsCategoryId, // Product category, not rental!
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot assign a purchase category to a rental item/i);
  });

  test("Rejects assigning a rental category to a purchase product via /api/products", async () => {
    const res = await request(app)
      .post("/api/products")
      .set(authHeader(adminToken))
      .send({
        name: "Purchase Cross Section Failure",
        price: 40000,
        stock: 5,
        isRental: false,
        category: bridalCategoryId, // Rental category on purchase product!
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot assign a rental category to a purchase product/i);
  });

  test("Safe deletion guard: Cannot delete a rental category that still has rental items", async () => {
    const res = await request(app)
      .delete(`/api/rentals/categories/${bridalCategoryId}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cannot delete a rental category that still has rental items/i);

    // Verify category was not deleted
    const check = await Category.findById(bridalCategoryId);
    expect(check).not.toBeNull();
  });

  test("Can list rental items filtered by category", async () => {
    // Create a second rental item under Chains
    await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Antique Temple Jewellery Chain",
        price: 45000,
        stock: 3,
        category: rentalChainsCategoryId,
      });

    // Query filtered by Bridal Sets
    const resBridal = await request(app)
      .get(`/api/rentals/items?category=${bridalCategoryId}`);

    expect(resBridal.status).toBe(200);
    expect(Array.isArray(resBridal.body)).toBe(true);
    expect(resBridal.body.length).toBe(1);
    expect(resBridal.body[0].name).toBe("Royal Kundan Bridal Set");

    // Query filtered by Chains
    const resChains = await request(app)
      .get(`/api/rentals/items?category=${rentalChainsCategoryId}`);

    expect(resChains.status).toBe(200);
    expect(Array.isArray(resChains.body)).toBe(true);
    expect(resChains.body.length).toBe(1);
    expect(resChains.body[0].name).toBe("Antique Temple Jewellery Chain");
  });

  test("Rental items do not appear in regular purchase products query (/api/products)", async () => {
    const res = await request(app).get("/api/products");

    expect(res.status).toBe(200);
    const products = Array.isArray(res.body) ? res.body : res.body.products || [];

    const rentalFound = products.some((p) => p.isRental === true || p._id === bridalSetItemId);
    expect(rentalFound).toBe(false);
  });

  test("String 'false' and 'true' are handled correctly for availability in updateRentalItem", async () => {
    // 1. Update availability to string "false"
    const resFalse = await request(app)
      .put(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken))
      .send({ available: "false" });

    expect(resFalse.status).toBe(200);
    expect(resFalse.body.available).toBe(false);

    // 2. Update availability back to string "true"
    const resTrue = await request(app)
      .put(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken))
      .send({ available: "true" });

    expect(resTrue.status).toBe(200);
    expect(resTrue.body.available).toBe(true);
  });

  test("Invalid availability values return HTTP 400 on create and update", async () => {
    // Update with invalid string
    const resUpdate = await request(app)
      .put(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken))
      .send({ available: "invalid_value" });

    expect(resUpdate.status).toBe(400);
    expect(resUpdate.body.message).toMatch(/available must be true or false/i);

    // Create with invalid boolean type
    const resCreate = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Invalid Available Item",
        price: 25000,
        category: bridalCategoryId,
        available: 12345,
      });

    expect(resCreate.status).toBe(400);
    expect(resCreate.body.message).toMatch(/available must be true or false/i);
  });

  test("Stock zero cannot result in an available item on create or update", async () => {
    // 1. Create with stock: 0 and available: true -> must force available: false & Out of Stock
    const resCreate = await request(app)
      .post("/api/rentals/items")
      .set(authHeader(adminToken))
      .send({
        name: "Zero Stock Rental Item",
        price: 30000,
        stock: 0,
        category: bridalCategoryId,
        available: true,
      });

    expect(resCreate.status).toBe(201);
    expect(resCreate.body.stock).toBe(0);
    expect(resCreate.body.status).toBe("Out of Stock");
    expect(resCreate.body.available).toBe(false);

    const zeroItemId = resCreate.body._id;

    // 2. Update with available: "true" while stock is still 0 -> must remain available: false
    const resUpdate = await request(app)
      .put(`/api/rentals/items/${zeroItemId}`)
      .set(authHeader(adminToken))
      .send({ available: "true" });

    expect(resUpdate.status).toBe(200);
    expect(resUpdate.body.available).toBe(false);
    expect(resUpdate.body.status).toBe("Out of Stock");

    // 3. Update an existing in-stock item to stock: 0 -> must force available: false
    const resStockZero = await request(app)
      .put(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken))
      .send({ stock: 0, available: true });

    expect(resStockZero.status).toBe(200);
    expect(resStockZero.body.stock).toBe(0);
    expect(resStockZero.body.status).toBe("Out of Stock");
    expect(resStockZero.body.available).toBe(false);

    // Restore stock for bridalSetItemId for subsequent tests
    await request(app)
      .put(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken))
      .send({ stock: 2, status: "Active", available: true });
  });
});

describe("3. PRESERVATION OF EXISTING RENTAL BOOKING FUNCTIONALITY", () => {
  let createdRentalBookingId;

  test("Customer can request a rental booking for the categorized rental item", async () => {
    const startDate = new Date();
    const endDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000); // 4 days

    const res = await request(app)
      .post("/api/rentals")
      .set(authHeader(customerToken))
      .send({
        productId: bridalSetItemId,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        notes: "Wedding reception wear",
      });

    expect(res.status).toBe(201);
    expect(res.body.rental).toBeDefined();
    expect(res.body.rental.status).toBe("Pending");
    expect(res.body.rental.productId._id).toBe(bridalSetItemId);

    // 4 days @ 5% of 80,000 = 4,000/day * 4 = 16,000 fee
    expect(res.body.rental.rentalFee).toBe(16000);
    // Deposit 30% of 80,000 = 24,000
    expect(res.body.rental.depositAmount).toBe(24000);

    createdRentalBookingId = res.body.rental._id;
  });

  test("Double-booking protection prevents overlapping rental requests", async () => {
    const startDate = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000);
    const endDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

    const res = await request(app)
      .post("/api/rentals")
      .set(authHeader(customerToken))
      .send({
        productId: bridalSetItemId,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
      });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already booked/i);
  });

  test("Admin can list rental bookings filtered by category", async () => {
    const res = await request(app)
      .get(`/api/admin/rentals?category=${bridalCategoryId}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.rentals)).toBe(true);
    expect(res.body.rentals.length).toBe(1);
    expect(res.body.rentals[0]._id).toBe(createdRentalBookingId);

    // Querying with non-matching category returns 0 bookings
    const resEmpty = await request(app)
      .get(`/api/admin/rentals?category=${receptionCategoryId}`)
      .set(authHeader(adminToken));

    expect(resEmpty.status).toBe(200);
    expect(resEmpty.body.rentals.length).toBe(0);
  });

  test("Safe deletion guard: Cannot delete rental item with active/pending bookings", async () => {
    const res = await request(app)
      .delete(`/api/rentals/items/${bridalSetItemId}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cannot delete rental item/i);
  });

  test("Safe deletion guard: Cannot delete rental item with overdue bookings", async () => {
    // Create an item with an Overdue booking
    const overdueItem = await Product.create({
      name: "Overdue Tiara Item",
      price: 15000,
      stock: 1,
      category: bridalCategoryId,
      isRental: true,
    });

    await Rental.create({
      customerId,
      productId: overdueItem._id,
      startDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      endDate: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      rentalFee: 3000,
      status: "Overdue",
    });

    const res = await request(app)
      .delete(`/api/rentals/items/${overdueItem._id}`)
      .set(authHeader(adminToken));

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cannot delete rental item/i);
  });
});
