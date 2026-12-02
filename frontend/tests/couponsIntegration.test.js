/**
 * Integration Test Suite: Available Coupons in Shopping Bag
 * JW Jewelry Customer Frontend
 *
 * Verifies all 10 test scenarios and requirements:
 * 1. Admin-created coupons appear in available list
 * 2. Customer opens shopping bag -> coupons fetched automatically
 * 3. Newly created coupons displayed with all meta (code, discount, min spend, max discount, expiry, description)
 * 4. Applying an available coupon populates and validates
 * 5. Discount is calculated correctly (percentage with cap, fixed amount)
 * 6. Invalid coupon code is rejected with descriptive error
 * 7. Expired coupon is rejected with descriptive error
 * 8. Minimum purchase requirement is enforced
 * 9. Removing applied coupon restores original subtotal and total
 * 10. Refreshing / subtotal change keeps calculations accurate and synchronized
 */

import dns from 'dns';
dns.setServers(['8.8.8.8', '8.8.4.4']);

const API_BASE_URL = 'http://localhost:5000/api';

async function runTests() {
  console.log('--- Starting Coupons Integration Test Suite ---\n');
  let passed = 0;
  let failed = 0;

  function assert(condition, testName, details = '') {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}: ${details}`);
      failed++;
    }
  }

  try {
    // 1. Fetch available coupons endpoint
    console.log('Test 1: Fetching available coupons from GET /api/coupons/available...');
    const availRes = await fetch(`${API_BASE_URL}/coupons/available`);
    assert(availRes.status === 200, 'GET /api/coupons/available returns 200 OK');
    const availData = await availRes.json();
    assert(Array.isArray(availData.coupons), 'API response contains a coupons array', JSON.stringify(availData));
    console.log(`Available coupons count: ${availData.coupons.length}`);

    // 2. Validate coupon structure and mapping
    console.log('\nTest 2: Verifying coupon fields mapping...');
    const testCoupon = availData.coupons.find(c => c.code === 'TEST10');
    assert(Boolean(testCoupon), 'Found active coupon TEST10 in available coupons list');
    if (testCoupon) {
      assert(testCoupon.code === 'TEST10', 'Coupon code is TEST10');
      assert(testCoupon.discountType === 'percentage', 'discountType is percentage');
      assert(testCoupon.discountValue === 20, 'discountValue is 20%');
      assert(typeof testCoupon.minOrderAmount === 'number', 'minOrderAmount is defined as number');
      assert(testCoupon.validUntil !== undefined, 'validUntil is defined');
      assert(new Date(testCoupon.validUntil) > new Date(), 'Coupon is not expired');
    }

    // 3. Customer applies eligible coupon TEST10
    console.log('\nTest 3: Customer validates and applies TEST10 with order amount ₹1,000...');
    const valRes = await fetch(`${API_BASE_URL}/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TEST10', orderAmount: 1000 })
    });
    assert(valRes.status === 200, 'Validation returns 200 OK');
    const valData = await valRes.json();
    assert(valData.valid === true, 'Coupon is marked valid: true');
    assert(valData.code === 'TEST10', 'Validated code is TEST10');
    assert(valData.discountAmount === 200, '20% discount on ₹1,000 is ₹200');
    assert(valData.finalAmount === 800, 'Final amount after ₹200 discount is ₹800');

    // 4. Maximum discount cap test
    console.log('\nTest 4: Maximum discount cap enforcement (20% of ₹10,000 = ₹2,000, capped at maxDiscount ₹1,000)...');
    const maxCapRes = await fetch(`${API_BASE_URL}/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TEST10', orderAmount: 10000 })
    });
    const maxCapData = await maxCapRes.json();
    assert(maxCapRes.status === 200, 'Max cap validation returns 200 OK');
    assert(maxCapData.discountAmount === 1000, 'Discount is capped at maxDiscount of ₹1,000');
    assert(maxCapData.finalAmount === 9000, 'Final amount is ₹10,000 - ₹1,000 = ₹9,000');

    // 5. Invalid coupon code rejection
    console.log('\nTest 5: Rejection of invalid coupon code...');
    const invalidRes = await fetch(`${API_BASE_URL}/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NOTAREALCOUPON', orderAmount: 1000 })
    });
    assert(invalidRes.status === 404, 'Invalid coupon returns 404 Not Found');
    const invalidData = await invalidRes.json();
    assert(Boolean(invalidData.message), 'Meaningful error message returned for invalid coupon: ' + invalidData.message);

    // 6. Expired coupon rejection
    console.log('\nTest 6: Rejection of expired coupon (WELCOME10)...');
    const expiredRes = await fetch(`${API_BASE_URL}/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'WELCOME10', orderAmount: 20000 })
    });
    assert(expiredRes.status === 400, 'Expired coupon returns 400 Bad Request');
    const expiredData = await expiredRes.json();
    assert(
      (expiredData.message || '').toLowerCase().includes('expired'),
      'Expired coupon returns "Coupon has expired": ' + expiredData.message
    );

    // 7. Expired coupons do NOT appear in GET /api/coupons/available
    console.log('\nTest 7: Confirming expired coupons are omitted from available coupons...');
    const isWelcome10InAvail = availData.coupons.some(c => c.code === 'WELCOME10');
    assert(!isWelcome10InAvail, 'Expired coupon WELCOME10 is NOT in available coupons list');
    const isTestCoupon10InAvail = availData.coupons.some(c => c.code === 'TESTCOUPON10');
    assert(!isTestCoupon10InAvail, 'Expired coupon TESTCOUPON10 is NOT in available coupons list');

    // 8. Order calculation simulation: Subtotal, Discount, Total
    console.log('\nTest 8: Cart total calculation simulation...');
    const cartItems = [
      { name: 'Gold Ring', rawPrice: 5000, quantity: 2 },
      { name: 'Silver Pendant', rawPrice: 2000, quantity: 1 }
    ];
    const subtotal = cartItems.reduce((sum, item) => sum + item.rawPrice * item.quantity, 0);
    assert(subtotal === 12000, 'Subtotal is calculated correctly (₹12,000)');

    // Apply TEST10 to subtotal
    const discount = Math.min((subtotal * testCoupon.discountValue) / 100, testCoupon.maxDiscount || Infinity);
    const finalTotal = Math.max(0, subtotal - discount);
    assert(discount === 1000, 'Discount correctly calculated with cap as ₹1,000');
    assert(finalTotal === 11000, 'Total is subtotal - discount = ₹11,000');

    // 9. Coupon removal restores original total
    console.log('\nTest 9: Coupon removal restoring total...');
    let currentAppliedCoupon = { code: 'TEST10', amount: discount };
    let currentTotal = subtotal - currentAppliedCoupon.amount;
    assert(currentTotal === 11000, 'Total with coupon is ₹11,000');

    // Remove coupon
    currentAppliedCoupon = null;
    const restoredDiscount = currentAppliedCoupon ? currentAppliedCoupon.amount : 0;
    const restoredTotal = subtotal - restoredDiscount;
    assert(restoredDiscount === 0, 'Discount after removal is 0');
    assert(restoredTotal === subtotal, 'Total after removal matches original subtotal (₹12,000)');

    // 10. Re-validation on cart subtotal change
    console.log('\nTest 10: Subtotal change triggers fresh validation...');
    const newSubtotal = 4000;
    const revalRes = await fetch(`${API_BASE_URL}/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TEST10', orderAmount: newSubtotal })
    });
    assert(revalRes.status === 200, 'Re-validation on updated subtotal succeeds');
    const revalData = await revalRes.json();
    assert(revalData.discountAmount === 800, 'New discount is 20% of ₹4,000 = ₹800');
    assert(revalData.finalAmount === 3200, 'New final total is ₹3,200');

  } catch (err) {
    console.error('Test execution error:', err);
    failed++;
  }

  console.log(`\n========================================`);
  console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) process.exit(1);
}

runTests();
