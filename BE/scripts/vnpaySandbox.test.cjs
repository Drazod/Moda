// Run: node --test BE/scripts/vnpaySandbox.test.cjs
// Load only the payment modules; never boot the API or connect to a database.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText, filename);
const prisma = {};
const originalLoad = Module._load;
Module._load = function(request, parent, ...rest) {
  if (request === '..' && /controllers/.test(parent?.filename || '')) return { prisma };
  return originalLoad.call(this, request, parent, ...rest);
};
const service = require('../src/services/vnpay.services.ts');
const controller = require('../src/controllers/vnpay.controller.ts');
Object.assign(process.env, { VNPAY_TMN_CODE: 'TESTCODE', VNPAY_HASH_SECRET: 'unit-test-only',
  VNPAY_PAYMENT_URL: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  VNPAY_RETURN_URL: 'https://example.test/vnpay/payment-return', VNPAY_FRONTEND_URL: 'https://example.test' });
const response = () => ({ code: 200, status(n) { this.code = n; return this; }, json(body) { this.body = body; return this; }, redirect(url) { this.url = url; return this; } });
let cart, attempt, orders, tx;
beforeEach(() => {
  orders = 0;
  cart = { id: 1, userId: 1, state: 'PENDING', items: [{ id: 1, ClothesId: 1, sizeId: 1, quantity: 2,
    fulfillmentMethod: 'ship', sourceBranchId: null, pickupBranchId: null,
    Clothes: { price: 100000 }, Size: { clothesId: 1, quantity: 10 } }] };
  attempt = { txnRef: 'abc', cartId: 1, userId: 1, amount: 200000, pointsUsed: 0,
    address: 'Demo address', couponCode: '', status: 'PENDING', cartFingerprint: service.fingerprint(cart) };
  const payment = {
    findMany: async () => [], count: async () => 0,
    findUnique: async () => attempt, findUniqueOrThrow: async () => attempt,
    create: async ({ data }) => ({ ...data }),
    update: async ({ data }) => Object.assign(attempt, data),
    updateMany: async ({ data }) => { Object.assign(attempt, data); return { count: 1 }; },
  };
  let holds = [], snapshotOrder;
  tx = { $queryRaw: async () => [], vnpayPayment: payment,
    cart: { findUnique: async () => cart, findUniqueOrThrow: async () => cart, update: async ({data})=>Object.assign(cart,data), updateMany: async () => ({ count: 1 }) },
    stockReservation: { count:async()=>holds.filter(h=>h.status==='ACTIVE').length, findMany:async()=>holds.filter(h=>h.status==='ACTIVE'), groupBy:async()=>[], aggregate:async()=>({_sum:{quantity:0}}), create:async({data})=>{const h={id:holds.length+1,status:'ACTIVE',...data};holds.push(h);return h;},updateMany:async({where,data})=>{holds.filter(h=>h.status===where.status).forEach(h=>Object.assign(h,data));return {count:1};} },
    couponRedemption: {updateMany:async()=>({count:0})},
    stock: { findUniqueOrThrow:async()=>({id:1,branchId:1,branch:{address:'Store',code:'ONLINE-WH'}}), findMany: async () => [{ id: 1, quantity: 10, branchId: 1, branch: { code: 'ONLINE-WH', address: 'Store' } }], updateMany: async () => ({ count: 1 }) },
    size: { updateMany: async () => ({ count: 1 }) },
    user: { findUnique: async () => ({ points: 10000 }), update: async () => ({}), updateMany: async () => ({ count: 1 }) },
    transaction: { create: async ({data}) => (snapshotOrder={...data,id:++orders,transactionDetails:[]}), findUniqueOrThrow:async()=>snapshotOrder },
    transactionDetail: { create: async ({data}) => {const l={...data,id:snapshotOrder.transactionDetails.length+1,refunds:[],refundedQuantity:0,refundCash:null};snapshotOrder.transactionDetails.push(l);return l;}, update:async({where,data})=>Object.assign(snapshotOrder.transactionDetails.find(l=>l.id===where.id),data) }, inventory: { upsert: async () => ({}) },
    notice: { create: async () => ({}) }, pointHistory: { create: async () => ({}) },
  };
  Object.assign(prisma, { ...tx, $transaction: async fn => fn(tx) });
});
const receipt = overrides => ({ vnp_TxnRef: 'abc', vnp_Amount: '20000000', vnp_ResponseCode: '00',
  vnp_TransactionStatus: '00', vnp_TransactionNo: '123', ...overrides });

test('date uses Vietnam time across day rollover', () => assert.equal(service.vnpayDate(new Date('2026-11-11T20:00:00Z')), '20261112030000'));
test('Return frontend selection allows localhost and rejects off-site, path and array values', () => {
  const fallback = 'https://example.test';
  assert.equal(service.frontendForPayment('http://localhost:5173', fallback), 'http://localhost:5173');
  for (const value of ['https://evil.test', '//evil.test', 'http://localhost:5173.evil.test',
    'http://localhost:5173/elsewhere', ['http://localhost:5173']]) {
    assert.equal(service.frontendForPayment(value, fallback), fallback);
  }
});
test('canonical signs sorted UTF-8 fields with spaces encoded as plus', () => assert.equal(service.canonical({ z: 'A B', a: 'á&' }), 'a=%C3%A1%26&z=A+B'));
test('signature validates and tampered amount fails', () => {
  const p = receipt({ vnp_TmnCode: 'TESTCODE' }); const hash = service.sign(p, 'unit-test-only');
  assert.ok(service.verify({ ...p, vnp_SecureHash: hash }, 'unit-test-only'));
  assert.equal(service.verify({ ...p, vnp_Amount: '1', vnp_SecureHash: hash }, 'unit-test-only'), null);
});
test('duplicate query fields and malformed signatures are rejected', () => {
  assert.equal(service.verify({ vnp_Amount: ['1','2'], vnp_SecureHash: 'ff' }, 'key'), null);
  assert.equal(service.verify({ vnp_SecureHash: 'x'.repeat(128) }, 'key'), null);
});
test('create calculates server amount, ignores client amount and sets callback/expiry', async () => {
  const res = response(); await controller.createPayment({ user: { id: 1 }, body: { orderId: 1, amount: 1, address: 'Demo address' }, socket: {} }, res);
  assert.equal(res.code, 200); assert.equal(res.body.amount, 200000);
  const u = new URL(res.body.paymentUrl); assert.equal(u.searchParams.get('vnp_Amount'), '20000000');
  assert.ok(u.searchParams.get('vnp_ExpireDate')); assert.equal(u.searchParams.get('vnp_ReturnUrl'), 'https://example.test/payment-return');
});
test('create refuses another user cart', async () => {
  const res = response(); await controller.createPayment({ user: { id: 2 }, body: { orderId: 1 }, socket: {} }, res);
  assert.equal(res.code, 404);
});
test('checkout from local FE returns directly to local FE without ngrok navigation', async () => {
  const res = response();
  await controller.createPayment({ user: { id: 1 }, headers: { origin: 'http://localhost:5173' },
    body: { orderId: 1, address: 'Demo address' }, socket: {} }, res);
  const callback = new URL(new URL(res.body.paymentUrl).searchParams.get('vnp_ReturnUrl'));
  assert.equal(callback.toString(), 'http://localhost:5173/payment-return');
});
test('a previously paid Return blocks a second charge for the same cart', async () => {
  tx.vnpayPayment.findMany = async () => [{ status: 'PENDING', returnReceipt: { vnp_ResponseCode: '00' } }];
  const res = response(); await controller.createPayment({ user: { id: 1 }, body: { orderId: 1, address: 'Demo address' }, socket: {} }, res);
  assert.equal(res.code, 409);
});
test('bad IPN signature cannot write an order', async () => {
  const res = response(); await controller.handleIpn({ query: receipt() }, res); assert.equal(res.body.RspCode, '97'); assert.equal(orders, 0);
});
test('valid signature for another merchant is rejected', async () => {
  const p = receipt({ vnp_TmnCode: 'OTHER' }); const res = response();
  await controller.handleIpn({ query: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only') } }, res);
  assert.equal(res.body.RspCode, '97'); assert.equal(orders, 0);
});
test('incorrect amount is rejected before writing', async () => {
  assert.equal((await controller.settle(receipt({ vnp_Amount: '1' }))).RspCode, '04'); assert.equal(orders, 0);
});
test('confirmed IPN creates exactly one order and duplicate is acknowledged', async () => {
  assert.equal((await controller.settle(receipt())).RspCode, '00'); assert.equal(attempt.status, 'SUCCEEDED');
  assert.equal((await controller.settle(receipt())).RspCode, '02'); assert.equal(orders, 1);
});
test('cancelled transaction creates no order', async () => {
  await controller.settle(receipt({ vnp_ResponseCode: '24', vnp_TransactionStatus: '02' }));
  assert.equal(attempt.status, 'FAILED'); assert.equal(orders, 0);
});
test('gateway suspicious payment is retained for review', async () => {
  await controller.settle(receipt({ vnp_ResponseCode: '07' })); assert.equal(attempt.status, 'PAID_REVIEW'); assert.equal(orders, 0);
});
test('cart changed after payment is retained for review', async () => {
  cart.items[0].quantity = 1; await controller.settle(receipt()); assert.equal(attempt.status, 'PAID_REVIEW'); assert.equal(orders, 0);
});
test('database transient error asks the gateway to retry', async () => {
  prisma.$transaction = async () => { throw Object.assign(new Error('retry'), { code: 'P2034' }); };
  assert.equal((await controller.settle(receipt())).RspCode, '99'); assert.equal(attempt.status, 'PENDING');
});
test('Return only displays a signed receipt; never settles the payment', async () => {
  const p = receipt({ vnp_TmnCode: 'TESTCODE' }); const res = response();
  await controller.handleReturn({ query: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only') } }, res);
  assert.ok(res.url.includes('txnRef=abc')); assert.equal(orders, 0); assert.equal(attempt.status, 'PENDING');
});
test('verified Return can return to local FE without creating an order', async () => {
  const p = receipt({ vnp_TmnCode: 'TESTCODE' }); const res = response();
  await controller.handleReturn({ query: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only'),
    moda_frontend: 'http://localhost:5173' } }, res);
  assert.equal(res.url, 'http://localhost:5173/payment-success?txnRef=abc');
  assert.equal(orders, 0);
});
test('AJAX signed cancellation preserves cart, releases attempt and never creates an order', async () => {
  const p = receipt({ vnp_TmnCode: 'TESTCODE', vnp_ResponseCode: '24', vnp_TransactionStatus: '02' });
  const res = response();
  await controller.handleReturn({ method: 'POST', query: {}, body: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only') } }, res);
  assert.deepEqual(res.body, { txnRef: 'abc', cancelled: true });
  assert.equal(orders, 0); assert.equal(cart.state, 'PENDING'); assert.equal(attempt.status, 'FAILED');
});
test('AJAX invalid or amount-mismatched Return cannot show cancellation or write a receipt', async () => {
  for (const overrides of [{ vnp_Amount: '1' }, { vnp_TmnCode: 'OTHER' }]) {
    const p = receipt({ ...overrides, vnp_ResponseCode: '24' }); const res = response();
    await controller.handleReturn({ method: 'POST', query: {}, body: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only') } }, res);
    assert.equal(res.code, 400); assert.equal(attempt.returnReceipt, undefined); assert.equal(orders, 0);
  }
});
test('a signed cancellation permits retry while an unsigned cancellation does not', async () => {
  tx.vnpayPayment.findMany = async () => [{ status: 'PENDING', expiresAt: new Date(Date.now() + 60000), returnReceipt: { vnp_ResponseCode: '24' } }];
  const res = response();
  await controller.createPayment({ user: { id: 1 }, body: { orderId: 1, address: 'Demo address' }, socket: {} }, res);
  assert.equal(res.code, 200);
  tx.vnpayPayment.findMany = async () => [{ status: 'PENDING', expiresAt: new Date(Date.now() + 60000) }];
  const blocked = response();
  await controller.createPayment({ user: { id: 1 }, body: { orderId: 1, address: 'Demo address' }, socket: {} }, blocked);
  assert.equal(blocked.code, 409);
});
test('a successful payment cannot be presented as cancelled by an old Return', async () => {
  attempt.status = 'SUCCEEDED';
  const p = receipt({ vnp_TmnCode: 'TESTCODE', vnp_ResponseCode: '24' }); const res = response();
  await controller.handleReturn({ method: 'POST', query: {}, body: { ...p, vnp_SecureHash: service.sign(p, 'unit-test-only') } }, res);
  assert.equal(res.body.cancelled, false); assert.equal(attempt.status, 'SUCCEEDED');
});
test('payment status is restricted to the owner', async () => {
  const res = response(); await controller.paymentStatus({ user: { id: 2 }, params: { txnRef: 'abc' } }, res); assert.equal(res.code, 404);
});
test('refund cannot be called by a customer', async () => {
  const res = response(); await controller.manualRefund({ user: { role: 'USER' } }, res); assert.equal(res.code, 403);
});

test('local MySQL: order, stock totals, points and duplicate IPN are atomic; all fixtures rolled back', { skip: process.env.MODA_TEST_DATABASE !== '1' }, async () => {
  const env = require('dotenv').parse(fs.readFileSync(path.join(__dirname, '../.env')));
  const url = new URL(env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Integration test must use a local database');
  const { PrismaClient } = require('@prisma/client');
  const real = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  const rollback = new Error('ROLLBACK_TEST');
  const before = { orders: await real.transaction.count(), attempts: await real.vnpayPayment.count(),
    stocks: await real.stock.aggregate({ _sum: { quantity: true } }), points: await real.user.aggregate({ _sum: { points: true } }) };
  try {
    await real.$transaction(async db => {
      const owner = await db.user.findFirstOrThrow();
      const stock = await db.stock.findFirstOrThrow({ where: { quantity: { gte: 2 }, size: { quantity: { gte: 2 } }, branch: { isActive: true } }, include: { size: { include: { clothes: true } } } });
      const created = await db.cart.create({ data: { userId: owner.id, items: { create: [
        { ClothesId: stock.size.clothesId, sizeId: stock.sizeId, quantity: 1, totalprice: stock.size.clothes.price, fulfillmentMethod: 'ship', sourceBranchId: stock.branchId },
        { ClothesId: stock.size.clothesId, sizeId: stock.sizeId, quantity: 1, totalprice: stock.size.clothes.price, fulfillmentMethod: 'ship', sourceBranchId: null },
      ] } }, include: service.cartInclude });
      const ref = require('crypto').randomUUID().replace(/-/g, '');
      await db.vnpayPayment.create({ data: { txnRef: ref, cartId: created.id, userId: owner.id,
        amount: stock.size.clothes.price * 2, address: 'Rollback-only integration fixture',
        cartFingerprint: service.fingerprint(created), expiresAt: new Date(Date.now() + 900000) } });
      Object.assign(prisma, { vnpayPayment: db.vnpayPayment, $transaction: fn => fn(db) });
      const result = receipt({ vnp_TxnRef: ref, vnp_Amount: String(stock.size.clothes.price * 200) });
      assert.equal((await controller.settle(result)).RspCode, '00');
      const payment = await db.vnpayPayment.findUniqueOrThrow({ where: { txnRef: ref } });
      assert.equal(payment.status, 'SUCCEEDED');
      const owned = await db.inventory.findMany({ where: { userId: owner.id, sourceReference: String(payment.transactionId) } });
      assert.equal(owned.length, 1);
      assert.equal(owned[0].quantity, 2);
      assert.equal((await db.cart.findUniqueOrThrow({ where: { id: created.id } })).state, 'ORDERED');
      assert.equal((await db.size.findUniqueOrThrow({ where: { id: stock.sizeId } })).quantity, stock.size.quantity - 2);
      const details = await db.transactionDetail.findMany({ where: { transactionId: payment.transactionId } });
      assert.equal(details.reduce((sum, d) => sum + d.quantity, 0), 2);
      assert.ok(details.every(d => d.price === stock.size.clothes.price));
      assert.equal((await controller.settle(result)).RspCode, '02');
      assert.equal(await db.transaction.count(), before.orders + 1);
      throw rollback;
    }, { timeout: 60000, isolationLevel: 'Serializable' });
  } catch (error) { if (error !== rollback) throw error; }
  finally { await real.$disconnect(); }
  const verifyDb = new (require('@prisma/client').PrismaClient)({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    assert.deepEqual({ orders: await verifyDb.transaction.count(), attempts: await verifyDb.vnpayPayment.count(),
      stocks: await verifyDb.stock.aggregate({ _sum: { quantity: true } }), points: await verifyDb.user.aggregate({ _sum: { points: true } }) }, before);
  } finally { await verifyDb.$disconnect(); }
});
