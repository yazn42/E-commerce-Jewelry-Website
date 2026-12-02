const http = require('http');

function request(method, path, data = null, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: 5000,
      path: `/api${path}`,
      method: method,
      headers: {}
    };

    let postData = '';
    
    // For FormData simulation
    if (data && typeof data === 'string' && data.includes('multipart/form-data')) {
        options.headers['Content-Type'] = 'multipart/form-data; boundary=----WebKitFormBoundary123';
        postData = data;
    } else if (data) {
        options.headers['Content-Type'] = 'application/json';
        postData = JSON.stringify(data);
    }
    
    if (postData) {
        options.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(body); } catch(e) { parsed = body; }
        resolve({ status: res.statusCode, data: parsed });
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function run() {
  console.log('--- E2E Integration Test ---');
  let adminToken, customerToken, productId, orderId;

  // Setup Admin
  try {
    const adminReg = await request('POST', '/auth/register', { name: 'Admin Test', email: `admin_${Date.now()}@test.com`, password: 'password', role: 'superadmin' });
    adminToken = adminReg.data.token;
    if (!adminToken) throw new Error('Admin registration failed: ' + JSON.stringify(adminReg.data));
  } catch (err) {
    console.error('Error setting up admin:', err);
    process.exit(1);
  }

  // 1. Admin creates a product
  console.log('1. Admin creating product...');
  // Using multipart form data hack for testing
  const boundary = '----WebKitFormBoundary123';
  let formData = `--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nIntegration Test Necklace\r\n`;
  formData += `--${boundary}\r\nContent-Disposition: form-data; name="description"\r\n\r\nTest\r\n`;
  formData += `--${boundary}\r\nContent-Disposition: form-data; name="price"\r\n\r\n1000\r\n`;
  formData += `--${boundary}\r\nContent-Disposition: form-data; name="stock"\r\n\r\n10\r\n`;
  formData += `--${boundary}\r\nContent-Disposition: form-data; name="status"\r\n\r\nIn Stock\r\n`;
  formData += `--${boundary}\r\nContent-Disposition: form-data; name="available"\r\n\r\ntrue\r\n`;
  formData += `--${boundary}--\r\n`;

  const prodRes = await request('POST', '/products', formData, adminToken);
  if (prodRes.status !== 201) {
    console.error('Admin create product failed:', prodRes.data);
    process.exit(1);
  }
  productId = prodRes.data._id;
  console.log('-> Created product:', productId);

  // 2. Confirm it exists
  const prodCheck = await request('GET', `/products/${productId}`);
  if (prodCheck.status !== 200) {
    console.error('Product does not exist:', prodCheck.data);
    process.exit(1);
  }
  console.log('2. Confirmed product exists in backend');

  // Setup Customer
  const custReg = await request('POST', '/auth/register', { name: 'Customer Test', email: `cust_${Date.now()}@test.com`, password: 'password' });
  customerToken = custReg.data.token;

  // 3-4. Customer frontend fetches product
  const catRes = await request('GET', '/products');
  const found = catRes.data.find(p => p._id === productId);
  if (!found) {
    console.error('Customer could not fetch the product in the catalogue');
    process.exit(1);
  }
  console.log('3/4. Customer fetched product from catalog');

  // 5. Customer adds to cart
  const cartRes = await request('POST', '/cart/items', { productId, quantity: 2 }, customerToken);
  if (cartRes.status !== 200 && cartRes.status !== 201) {
    console.error('Customer add to cart failed:', cartRes.data);
    process.exit(1);
  }
  console.log('5. Customer added product to cart successfully');

  // 6-7. Customer checks out and creates order
  const orderRes = await request('POST', '/orders', {
    shippingAddress: { street: '123 Test St', city: 'Test City', state: 'TS', pincode: '123456' },
    phone: '9876543210'
  }, customerToken);
  if (orderRes.status !== 201) {
    console.error('Customer create order failed:', orderRes.data);
    process.exit(1);
  }
  orderId = orderRes.data.order._id;
  console.log('6/7. Customer created order:', orderId);

  // 8. Confirm order is stored by backend
  const myOrderCheck = await request('GET', '/orders', null, customerToken);
  const foundOrder = myOrderCheck.data.orders.find(o => o._id === orderId);
  if (!foundOrder) {
    console.error('Order not found in customer history');
    process.exit(1);
  }
  console.log('8. Confirmed order stored in customer history');

  // 9. Confirm admin panel displays the order
  const adminOrderCheck = await request('GET', `/admin/orders`, null, adminToken);
  const adminFound = adminOrderCheck.data.orders.find(o => o._id === orderId);
  if (!adminFound) {
    console.error('Order not found in admin orders list');
    process.exit(1);
  }
  console.log('9. Confirmed admin can see the order');

  // 10. Admin changes order status
  const statusRes = await request('PUT', `/admin/orders/${orderId}/status`, { status: 'Shipped' }, adminToken);
  if (statusRes.status !== 200) {
    console.error('Admin update status failed:', statusRes.data);
    process.exit(1);
  }
  console.log('10. Admin updated order status to "Shipped"');

  // 11. Customer fetches order again
  const myOrderCheck2 = await request('GET', '/orders', null, customerToken);
  const foundOrder2 = myOrderCheck2.data.orders.find(o => o._id === orderId);
  
  // 12. Confirm updated status
  if (foundOrder2.orderStatus !== 'Shipped') {
    console.error('Customer did not see updated status:', foundOrder2.orderStatus);
    process.exit(1);
  }
  console.log('11/12. Customer successfully observed the status update to:', foundOrder2.orderStatus);

  console.log('All steps passed successfully! The backend integration is fully intact and functioning.');
}

run();
