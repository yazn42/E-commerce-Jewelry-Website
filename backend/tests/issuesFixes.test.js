/**
 * tests/issuesFixes.test.js
 * Focused regression tests for the three reported issues.
 */
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../app');
const User = require('../models/User');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Order = require('../models/Order');

let mongod;
const TEST_PASSWORD = 'password123';
let superadminToken, adminToken, staffToken;
let testCategoryId, testProductId;
let customerWithOrdersId, customerNoOrdersId, customer2Id;

const authHeader = (token) => ({ Authorization: 'Bearer ' + token });
const loginUser = async (creds) => {
  const r = await request(app).post('/api/auth/login').send(creds);
  return r.body.token;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  process.env.JWT_SECRET = 'test-secret-issues-fixes';
  process.env.JWT_EXPIRES_IN = '1d';

  await User.create({ name: 'SA', username: 'superadmin', password: TEST_PASSWORD, role: 'superadmin' });
  await User.create({ name: 'Adm', username: 'testadmin_fix', password: TEST_PASSWORD, role: 'admin' });
  await User.create({ name: 'Stf', username: 'teststaff_fix', password: TEST_PASSWORD, role: 'staff' });

  const c1 = await User.create({ name: 'Cust With Orders', email: 'cust_orders@example.com', password: TEST_PASSWORD, role: 'customer', phone: '1111111111' });
  customerWithOrdersId = c1._id.toString();
  const c2 = await User.create({ name: 'Cust No Orders', email: 'cust_noorders@example.com', password: TEST_PASSWORD, role: 'customer', phone: '2222222222' });
  customerNoOrdersId = c2._id.toString();
  const c3 = await User.create({ name: 'Cust Two', email: 'cust2@example.com', password: TEST_PASSWORD, role: 'customer', phone: '3333333333' });
  customer2Id = c3._id.toString();

  superadminToken = await loginUser({ username: 'superadmin', password: TEST_PASSWORD });
  adminToken      = await loginUser({ username: 'testadmin_fix', password: TEST_PASSWORD });
  staffToken      = await loginUser({ username: 'teststaff_fix', password: TEST_PASSWORD });

  const cat = await Category.create({ name: 'Fix Test Cat', description: 'fix' });
  testCategoryId = cat._id.toString();
  const prod = await Product.create({ name: 'Fix Product', price: 5000, stock: 10, category: testCategoryId });
  testProductId = prod._id.toString();

  const addr = { street: '1 Rd', city: 'City', state: 'ST', pincode: '100001' };
  for (let i = 0; i < 3; i++) await Order.create({ userId: customerWithOrdersId, totalAmount: 1000, shippingAddress: addr });
  await Order.create({ userId: customer2Id, totalAmount: 2000, shippingAddress: addr });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

// Issue 1
describe('Issue 1: Case-insensitive username login', () => {
  test('lowercase username works', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'superadmin', password: TEST_PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeDefined();
    expect(r.body.role).toBe('superadmin');
    expect(r.body.password).toBeUndefined();
  });
  test('mixed-case username (Superadmin) works', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'Superadmin', password: TEST_PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.role).toBe('superadmin');
  });
  test('all-uppercase username (SUPERADMIN) works', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'SUPERADMIN', password: TEST_PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.role).toBe('superadmin');
  });
  test('wrong password still 401', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'SUPERADMIN', password: 'wrong' });
    expect(r.status).toBe(401);
  });
  test('non-existent username 401', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'doesnotexist', password: TEST_PASSWORD });
    expect(r.status).toBe(401);
  });
});

// Issue 2 - create
describe('Issue 2: create product weight/size validation', () => {
  test('A. negative weight -> 400', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Bad W', price: 100, stock: 1, category: testCategoryId, weight: '-5' });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/weight/i);
  });
  test('B. negative size -> 400', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Bad S', price: 100, stock: 1, category: testCategoryId, size: '-3.5' });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/size/i);
  });
  test('E. positive weight and size -> 201', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Good WS', price: 2000, stock: 3, category: testCategoryId, weight: '8.5g', size: '7' });
    expect(r.status).toBe(201);
    expect(r.body.weight).toBe('8.5g');
    expect(r.body.size).toBe('7');
  });
  test('F. zero weight and size -> 201', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Zero WS', price: 500, stock: 1, category: testCategoryId, weight: '0', size: '0' });
    expect(r.status).toBe(201);
  });
  test('G. non-numeric descriptive size string -> 201', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Free Size', price: 1500, stock: 10, category: testCategoryId, size: 'Free Size' });
    expect(r.status).toBe(201);
  });
  test('H. no weight or size -> 201 (existing valid creation)', async () => {
    const r = await request(app).post('/api/products').set(authHeader(adminToken))
      .send({ name: 'Plain', price: 3000, stock: 8, category: testCategoryId });
    expect(r.status).toBe(201);
    expect(r.body.weight).toBe('');
    expect(r.body.size).toBe('');
  });
});

// Issue 2 - update
describe('Issue 2: update product weight/size validation', () => {
  test('C. negative weight update -> 400', async () => {
    const url = '/api/products/' + testProductId;
    const r = await request(app).put(url).set(authHeader(adminToken)).send({ weight: '-10' });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/weight/i);
  });
  test('D. negative size update -> 400', async () => {
    const url = '/api/products/' + testProductId;
    const r = await request(app).put(url).set(authHeader(adminToken)).send({ size: '-2' });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/size/i);
  });
  test('E. positive weight and size update -> 200', async () => {
    const url = '/api/products/' + testProductId;
    const r = await request(app).put(url).set(authHeader(adminToken)).send({ weight: '12.3g', size: '8' });
    expect(r.status).toBe(200);
    expect(r.body.weight).toBe('12.3g');
    expect(r.body.size).toBe('8');
  });
  test('F. zero weight/size update -> 200', async () => {
    const url = '/api/products/' + testProductId;
    const r = await request(app).put(url).set(authHeader(adminToken)).send({ weight: '0', size: '0' });
    expect(r.status).toBe(200);
    expect(r.body.weight).toBe('0');
    expect(r.body.size).toBe('0');
  });
  test('H. price-only update -> 200', async () => {
    const url = '/api/products/' + testProductId;
    const r = await request(app).put(url).set(authHeader(adminToken)).send({ price: 9999 });
    expect(r.status).toBe(200);
    expect(r.body.price).toBe(9999);
  });
  test('Invalid data not saved to DB', async () => {
    const url = '/api/products/' + testProductId;
    await request(app).put(url).set(authHeader(adminToken)).send({ weight: '-99' });
    const db = await Product.findById(testProductId);
    const num = parseFloat(db.weight);
    if (!isNaN(num)) expect(num).toBeGreaterThanOrEqual(0);
  });
});

// Issue 3 - admin customer list
describe('Issue 3: GET /api/admin/customers - orderCount', () => {
  test('1. customer with 3 orders shows orderCount 3', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    expect(r.status).toBe(200);
    const c = r.body.find((u) => u._id === customerWithOrdersId);
    expect(c).toBeDefined();
    expect(c.orderCount).toBe(3);
  });
  test('2. customer with no orders shows orderCount 0', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    const c = r.body.find((u) => u._id === customerNoOrdersId);
    expect(c).toBeDefined();
    expect(c.orderCount).toBe(0);
  });
  test('5. different customers have independent counts', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    const c1 = r.body.find((u) => u._id === customerWithOrdersId);
    const c2 = r.body.find((u) => u._id === customer2Id);
    expect(c1.orderCount).toBe(3);
    expect(c2.orderCount).toBe(1);
  });
  test('6. orderCount is a number', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    r.body.forEach((c) => expect(typeof c.orderCount).toBe('number'));
  });
  test('7. existing customer fields present', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    const c = r.body.find((u) => u._id === customerWithOrdersId);
    expect(c.name).toBeDefined();
    expect(c.email).toBeDefined();
    expect(c.role).toBe('customer');
  });
  test('8. passwords never exposed', async () => {
    const r = await request(app).get('/api/admin/customers').set(authHeader(adminToken));
    r.body.forEach((c) => expect(c.password).toBeUndefined());
  });
  test('8b. unauthenticated -> 401', async () => {
    const r = await request(app).get('/api/admin/customers');
    expect(r.status).toBe(401);
  });
});

// Issue 3 - staff lookup
describe('Issue 3: GET /api/staff/customers/lookup - orderCount', () => {
  test('3. customer with orders -> correct orderCount', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(staffToken));
    expect(r.status).toBe(200);
    expect(r.body.customers.length).toBe(1);
    expect(r.body.customers[0].orderCount).toBe(3);
  });
  test('4. customer with no orders -> orderCount 0', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=2222222222').set(authHeader(staffToken));
    expect(r.status).toBe(200);
    expect(r.body.customers.length).toBe(1);
    expect(r.body.customers[0].orderCount).toBe(0);
  });
  test('5. different customers independent counts', async () => {
    const r1 = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(staffToken));
    const r2 = await request(app).get('/api/staff/customers/lookup?phone=3333333333').set(authHeader(staffToken));
    expect(r1.body.customers[0].orderCount).toBe(3);
    expect(r2.body.customers[0].orderCount).toBe(1);
  });
  test('6. orderCount is numeric', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(staffToken));
    expect(typeof r.body.customers[0].orderCount).toBe('number');
  });
  test('7. existing fields present', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(staffToken));
    const c = r.body.customers[0];
    expect(c._id).toBeDefined();
    expect(c.name).toBeDefined();
    expect(c.phone).toBe('1111111111');
  });
  test('8. passwords never exposed in lookup', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(staffToken));
    r.body.customers.forEach((c) => expect(c.password).toBeUndefined());
  });
  test('8b. customer token -> 403', async () => {
    const ct = await loginUser({ email: 'cust_orders@example.com', password: TEST_PASSWORD });
    const r = await request(app).get('/api/staff/customers/lookup?phone=1111111111').set(authHeader(ct));
    expect(r.status).toBe(403);
  });
  test('9. no matching results -> empty array', async () => {
    const r = await request(app).get('/api/staff/customers/lookup?phone=9999999999').set(authHeader(staffToken));
    expect(r.status).toBe(200);
    expect(r.body.customers).toHaveLength(0);
  });
});

// Issue 4 - Change Password Authorization
describe('Issue 4: PUT /api/auth/change-password authorization', () => {
  const endpoint = '/api/auth/change-password';

  test('A. authenticated customer can change password successfully', async () => {
    const custEmail = 'cust_cp_test@example.com';
    await User.create({ name: 'CP Cust', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const token = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    const r = await request(app).put(endpoint).set(authHeader(token)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'newCustomerPassword123',
    });
    expect(r.status).toBe(200);
    expect(r.body.message).toMatch(/changed/i);
    expect(r.body.token).toBeTruthy();
    expect(r.body.password).toBeUndefined();
  });

  test('B. incorrect current password rejected with 401', async () => {
    const custEmail = 'cust_cp_test2@example.com';
    await User.create({ name: 'CP Cust 2', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const token = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    const r = await request(app).put(endpoint).set(authHeader(token)).send({
      currentPassword: 'wrongPassword123',
      newPassword: 'newCustomerPassword123',
    });
    expect(r.status).toBe(401);
    expect(r.body.message).toMatch(/incorrect/i);
  });

  test('C. missing current password rejected with 400', async () => {
    const custEmail = 'cust_cp_test3@example.com';
    await User.create({ name: 'CP Cust 3', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const token = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    const r = await request(app).put(endpoint).set(authHeader(token)).send({
      newPassword: 'newCustomerPassword123',
    });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/required/i);
  });

  test('D. invalid new password rejected (< 6 chars or same password)', async () => {
    const custEmail = 'cust_cp_test4@example.com';
    await User.create({ name: 'CP Cust 4', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const token = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    const r1 = await request(app).put(endpoint).set(authHeader(token)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'short',
    });
    expect(r1.status).toBe(400);

    const r2 = await request(app).put(endpoint).set(authHeader(token)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: TEST_PASSWORD,
    });
    expect(r2.status).toBe(400);
  });

  test('E. unauthenticated request rejected with 401', async () => {
    const r = await request(app).put(endpoint).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'newCustomerPassword123',
    });
    expect(r.status).toBe(401);
  });

  test('F. staff password change continues to work', async () => {
    const r = await request(app).put(endpoint).set(authHeader(staffToken)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'newStaffPassword123',
    });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
  });

  test('G. admin password change continues to work', async () => {
    const r = await request(app).put(endpoint).set(authHeader(adminToken)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'newAdminPassword123',
    });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
  });

  test('H. superadmin password change continues to work', async () => {
    const r = await request(app).put(endpoint).set(authHeader(superadminToken)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'newSuperPassword123!',
    });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
  });

  test('I. stored password updated and verified via matchPassword', async () => {
    const custEmail = 'cust_cp_match@example.com';
    await User.create({ name: 'CP Cust Match', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const token = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    await request(app).put(endpoint).set(authHeader(token)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'freshNewPass456',
    });

    const user = await User.findOne({ email: custEmail }).select('+password');
    expect(await user.matchPassword('freshNewPass456')).toBe(true);
    expect(await user.matchPassword(TEST_PASSWORD)).toBe(false);
  });

  test('J. previous tokens invalidated via tokenVersion', async () => {
    const custEmail = 'cust_cp_tokenv@example.com';
    await User.create({ name: 'CP Cust TokenV', email: custEmail, password: TEST_PASSWORD, role: 'customer' });
    const oldToken = await loginUser({ email: custEmail, password: TEST_PASSWORD });

    const r = await request(app).put(endpoint).set(authHeader(oldToken)).send({
      currentPassword: TEST_PASSWORD,
      newPassword: 'anotherNewPass789',
    });
    expect(r.status).toBe(200);

    const oldReq = await request(app).get('/api/auth/me').set(authHeader(oldToken));
    expect(oldReq.status).toBe(401);

    const newReq = await request(app).get('/api/auth/me').set(authHeader(r.body.token));
    expect(newReq.status).toBe(200);
  });

  test('K. cannot change another user password via ID in body', async () => {
    const victim = await User.create({ name: 'Victim Cust', email: 'victim_cp@example.com', password: TEST_PASSWORD, role: 'customer' });
    const attackerEmail = 'attacker_cp@example.com';
    await User.create({ name: 'Attacker Cust', email: attackerEmail, password: TEST_PASSWORD, role: 'customer' });
    const attackerToken = await loginUser({ email: attackerEmail, password: TEST_PASSWORD });

    const r = await request(app).put(endpoint).set(authHeader(attackerToken)).send({
      id: victim._id.toString(),
      userId: victim._id.toString(),
      currentPassword: TEST_PASSWORD,
      newPassword: 'attackerInjectedPass999',
    });
    expect(r.status).toBe(200);

    const victimDb = await User.findById(victim._id).select('+password');
    expect(await victimDb.matchPassword(TEST_PASSWORD)).toBe(true);
    expect(await victimDb.matchPassword('attackerInjectedPass999')).toBe(false);
  });
});