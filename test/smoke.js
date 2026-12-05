'use strict';
// চালান: npm test   (সাময়িক ডেটাবেসে টেস্ট হয়, আসল shop.db ছোঁয়া হয় না)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.SHOP_DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-test-'));
const { start } = require('../server');

let base;
const call = async (method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
};

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { console.error('  ✗', name, '\n    ', e.message); process.exitCode = 1; }
};

(async () => {
  const { server, port } = await start(0);
  base = `http://127.0.0.1:${port}`;

  await test('খালি state ঠিকমতো আসে', async () => {
    const r = await call('GET', '/api/state');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.data, { name: '', products: [], customers: [], sales: [] });
  });

  await test('দোকানের নাম সেভ হয়', async () => {
    await call('PUT', '/api/shop', { name: '  রহিম স্টোর ' });
    assert.strictEqual((await call('GET', '/api/state')).data.name, 'রহিম স্টোর');
  });

  let rice, oil;
  await test('পণ্য যোগ (buy/sell ফিল্ড) + ডুপ্লিকেট নাম আটকায় + নাম ছাড়া আটকায়', async () => {
    rice = (await call('POST', '/api/products', { name: 'চাল', buy: 50, sell: 60, stock: 10 })).data;
    oil = (await call('POST', '/api/products', { name: 'তেল', buy: 140, sell: 160, stock: 3 })).data;
    assert.strictEqual(rice.sell, 60);
    assert.strictEqual((await call('POST', '/api/products', { name: 'চাল' })).status, 409);
    assert.strictEqual((await call('POST', '/api/products', { name: '  ' })).status, 400);
  });

  await test('পণ্য আপডেট (দাম/স্টক) এবং নেগেটিভ হলে ০', async () => {
    const r = await call('PUT', `/api/products/${rice.id}`, { sell: 65, stock: -5 });
    assert.strictEqual(r.data.sell, 65);
    assert.strictEqual(r.data.stock, 0);
    await call('PUT', `/api/products/${rice.id}`, { stock: 10, sell: 60 });
    assert.strictEqual((await call('PUT', '/api/products/9999', { sell: 1 })).status, 404);
  });

  await test('নগদ বিল: স্টক কমে, ক্রেতা তৈরি হয়, total সার্ভারে হিসাব হয়', async () => {
    const r = await call('POST', '/api/sales', {
      cust: { name: 'করিম', phone: '017', addr: 'ঢাকা' },
      items: [{ pid: rice.id, name: 'চাল', price: 60, buy: 0, qty: 2 }],
      disc: 20, total: 999999, paid: 100,
    });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.data.total, 100);            // 120 - 20, ক্লায়েন্টের 999999 বাতিল
    assert.strictEqual(r.data.paid, 100);
    assert.strictEqual(r.data.items[0].buy, 50);       // ক্রয়মূল্য সার্ভার থেকে
    const st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.products.find((p) => p.id === rice.id).stock, 8);
    assert.strictEqual(st.customers.length, 1);
  });

  let custId;
  await test('বাকি বিল: একই ক্রেতা আবার তৈরি হয় না, due ঠিক থাকে', async () => {
    const r = await call('POST', '/api/sales', {
      cust: { name: 'করিম', phone: '017', addr: '' },
      items: [{ pid: oil.id, name: 'তেল', price: 160, qty: 1 }, { pid: null, name: 'খুচরা', price: 10.5, qty: 2 }],
      disc: 0, total: 181, paid: 81,
    });
    assert.strictEqual(r.data.total, 181);
    const st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.customers.length, 1);
    custId = st.customers[0].id;
    assert.strictEqual(st.customers[0].addr, 'ঢাকা'); // খালি addr পুরনোটা মুছে না
    assert.strictEqual(st.sales.filter((s) => s.cid === custId).reduce((a, s) => a + s.total - s.paid, 0), 100);
  });

  await test('অজানা ক্রেতায় বাকি দেওয়া যায় না', async () => {
    const r = await call('POST', '/api/sales', { items: [{ name: 'x', price: 10, qty: 1 }], total: 10, paid: 0 });
    assert.strictEqual(r.status, 400);
  });

  await test('খালি বিল / ভুল পরিমাণ আটকায়', async () => {
    assert.strictEqual((await call('POST', '/api/sales', { items: [] })).status, 400);
    assert.strictEqual((await call('POST', '/api/sales', { items: [{ name: 'x', price: 5, qty: 0 }] })).status, 400);
  });

  await test('স্টকের বেশি বিক্রিতে warning আসে, স্টক ঋণাত্মক হয় না', async () => {
    const r = await call('POST', '/api/sales', { items: [{ pid: oil.id, name: 'তেল', price: 160, qty: 50 }], paid: 8000 });
    assert.strictEqual(r.status, 201);
    assert.ok(r.data.warnings.length === 1);
    assert.strictEqual((await call('GET', '/api/state')).data.products.find((p) => p.id === oil.id).stock, 0);
  });

  await test('বাকি আদায়: পুরনো বিল আগে শোধ, বেশি দিলে সীমা পর্যন্ত', async () => {
    assert.strictEqual((await call('POST', `/api/customers/${custId}/collect-due`, { amount: 0 })).status, 400);
    const r = await call('POST', `/api/customers/${custId}/collect-due`, { amount: 30 });
    assert.strictEqual(r.status, 200);
    let st = (await call('GET', '/api/state')).data;
    const mine = st.sales.filter((s) => s.cid === custId); // নতুন -> পুরনো
    assert.strictEqual(mine[mine.length - 1].total - mine[mine.length - 1].paid, 0); // পুরনো বিল শোধ (20)
    const r2 = await call('POST', `/api/customers/${custId}/collect-due`, { amount: 5000 });
    assert.strictEqual(r2.data.collected, 70);
    st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.sales.filter((s) => s.cid === custId).reduce((a, s) => a + s.total - s.paid, 0), 0);
    assert.strictEqual((await call('POST', `/api/customers/${custId}/collect-due`, { amount: 5 })).status, 400);
  });

  await test('বকেয়াওয়ালা ক্রেতা মোছা যায় না; বকেয়া শোধ হলে যায়, বিল থাকে', async () => {
    await call('POST', '/api/sales', { cust: { name: 'দেনাদার', phone: '018' }, items: [{ name: 'a', price: 50, qty: 1 }], paid: 0 });
    const debtor = (await call('GET', '/api/state')).data.customers.find((c) => c.phone === '018');
    assert.strictEqual((await call('DELETE', `/api/customers/${debtor.id}`)).status, 400);
    assert.strictEqual((await call('DELETE', `/api/customers/${custId}`)).status, 200);
    const st = (await call('GET', '/api/state')).data;
    assert.ok(st.sales.some((s) => s.cust.name === 'করিম')); // পুরনো বিল ও নাম সংরক্ষিত
    assert.strictEqual((await call('DELETE', '/api/customers/424242')).status, 404);
  });

  await test('পণ্য মুছলে পুরনো বিল ঠিক থাকে', async () => {
    assert.strictEqual((await call('DELETE', `/api/products/${rice.id}`)).status, 200);
    assert.strictEqual((await call('DELETE', `/api/products/${rice.id}`)).status, 404);
    assert.ok((await call('GET', '/api/state')).data.sales.length >= 3);
  });

  await test('ভুল JSON / অজানা API-তে JSON error আসে (HTML নয়)', async () => {
    const res = await fetch(base + '/api/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.strictEqual(res.status, 400);
    assert.ok((await res.json()).error);
    const nf = await call('GET', '/api/nothing');
    assert.strictEqual(nf.status, 404);
    assert.ok(nf.data.error);
  });

  await test('সূচক পেজ (index.html) সার্ভ হয়', async () => {
    const res = await fetch(base + '/');
    assert.strictEqual(res.status, 200);
    assert.ok((await res.text()).includes('shopName'));
  });

  server.close();
  require('../database').close();
  console.log(`\n${passed} টি টেস্ট পাস${process.exitCode ? ' — কিছু ফেল করেছে!' : ' ✔'}`);
})();