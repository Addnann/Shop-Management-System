'use strict';
// Run: npm test (tests run on a temporary database; your real shop.db is never touched)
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

  await test('empty state is returned correctly', async () => {
    const r = await call('GET', '/api/state');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.data, { name: '', products: [], customers: [], sales: [] });
  });

  await test('shop name is saved (and trimmed)', async () => {
    await call('PUT', '/api/shop', { name: ' Rahim Store ' });
    assert.strictEqual((await call('GET', '/api/state')).data.name, 'Rahim Store');
  });

  let rice, oil;
  await test('add products + duplicate name rejected + empty name rejected', async () => {
    rice = (await call('POST', '/api/products', { name: 'Rice', buy: 50, sell: 60, stock: 10 })).data;
    oil = (await call('POST', '/api/products', { name: 'Oil', buy: 140, sell: 160, stock: 3 })).data;
    assert.strictEqual(rice.sell, 60);
    assert.strictEqual((await call('POST', '/api/products', { name: 'Rice' })).status, 409);
    assert.strictEqual((await call('POST', '/api/products', { name: ' ' })).status, 400);
  });

  await test('update product (price/stock) and negative values become 0', async () => {
    const r = await call('PUT', `/api/products/${rice.id}`, { sell: 65, stock: -5 });
    assert.strictEqual(r.data.sell, 65);
    assert.strictEqual(r.data.stock, 0);
    await call('PUT', `/api/products/${rice.id}`, { stock: 10, sell: 60 });
    assert.strictEqual((await call('PUT', '/api/products/9999', { sell: 1 })).status, 404);
  });

  await test('cash bill: stock decreases, customer is created, total is computed on the server', async () => {
    const r = await call('POST', '/api/sales', {
      cust: { name: 'Karim', phone: '017', addr: 'Dhaka' },
      items: [{ pid: rice.id, name: 'Rice', price: 60, buy: 0, qty: 2 }],
      disc: 20, total: 999999, paid: 100,
    });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.data.total, 100); // 120 - 20, the client's 999999 is ignored
    assert.strictEqual(r.data.paid, 100);
    assert.strictEqual(r.data.items[0].buy, 50); // buy price comes from the server
    const st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.products.find((p) => p.id === rice.id).stock, 8);
    assert.strictEqual(st.customers.length, 1);
  });

  let custId;
  await test('credit bill: same customer is not duplicated, due is correct', async () => {
    const r = await call('POST', '/api/sales', {
      cust: { name: 'Karim', phone: '017', addr: '' },
      items: [{ pid: oil.id, name: 'Oil', price: 160, qty: 1 }, { pid: null, name: 'Misc', price: 10.5, qty: 2 }],
      disc: 0, total: 181, paid: 81,
    });
    assert.strictEqual(r.data.total, 181);
    const st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.customers.length, 1);
    custId = st.customers[0].id;
    assert.strictEqual(st.customers[0].addr, 'Dhaka'); // an empty address does not erase the old one
    assert.strictEqual(st.sales.filter((s) => s.cid === custId).reduce((a, s) => a + s.total - s.paid, 0), 100);
  });

  await test('credit is not allowed for an unknown customer', async () => {
    const r = await call('POST', '/api/sales', { items: [{ name: 'x', price: 10, qty: 1 }], total: 10, paid: 0 });
    assert.strictEqual(r.status, 400);
    const partial = await call('POST', '/api/sales', { items: [{ name: 'x', price: 10, qty: 1 }], paid: 4 });
    assert.strictEqual(partial.status, 400);
  });

  await test('fully paid cash bill works for an unknown customer', async () => {
    const r = await call('POST', '/api/sales', { items: [{ name: 'x', price: 10, qty: 1 }] });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.data.paid, 10);
  });

  await test('empty bill / invalid quantity rejected', async () => {
    assert.strictEqual((await call('POST', '/api/sales', { items: [] })).status, 400);
    assert.strictEqual((await call('POST', '/api/sales', { items: [{ name: 'x', price: 5, qty: 0 }] })).status, 400);
  });

  await test('selling more than the stock is rejected and stock is unchanged', async () => {
    const r = await call('POST', '/api/sales', { items: [{ pid: oil.id, name: 'Oil', price: 160, qty: 50 }], paid: 8000 });
    assert.strictEqual(r.status, 400);
    assert.ok(r.data.error);
    assert.strictEqual((await call('GET', '/api/state')).data.products.find((p) => p.id === oil.id).stock, 2);
  });

  await test('decimal stock (0.1 + 0.2) is deducted correctly, no 500 error', async () => {
    const rope = (await call('POST', '/api/products', { name: 'Rope', buy: 5, sell: 10, stock: 0.3 })).data;
    const r = await call('POST', '/api/sales', {
      items: [
        { pid: rope.id, name: 'Rope', price: 10, qty: 0.1 },
        { pid: rope.id, name: 'Rope', price: 10, qty: 0.2 },
      ],
    });
    assert.strictEqual(r.status, 201);
    assert.strictEqual((await call('GET', '/api/state')).data.products.find((p) => p.id === rope.id).stock, 0);
  });

  await test('collect due: oldest bills are paid first, capped at the total due', async () => {
    assert.strictEqual((await call('POST', `/api/customers/${custId}/collect-due`, { amount: 0 })).status, 400);
    const r = await call('POST', `/api/customers/${custId}/collect-due`, { amount: 30 });
    assert.strictEqual(r.status, 200);
    let st = (await call('GET', '/api/state')).data;
    const mine = st.sales.filter((s) => s.cid === custId); // newest -> oldest
    assert.strictEqual(mine[mine.length - 1].total - mine[mine.length - 1].paid, 0); // oldest bill is settled
    const r2 = await call('POST', `/api/customers/${custId}/collect-due`, { amount: 5000 });
    assert.strictEqual(r2.data.collected, 70);
    st = (await call('GET', '/api/state')).data;
    assert.strictEqual(st.sales.filter((s) => s.cid === custId).reduce((a, s) => a + s.total - s.paid, 0), 0);
    assert.strictEqual((await call('POST', `/api/customers/${custId}/collect-due`, { amount: 5 })).status, 400);
  });

  await test('customer with a due cannot be deleted; after settling it can, and bills stay', async () => {
    await call('POST', '/api/sales', { cust: { name: 'Debtor', phone: '018' }, items: [{ name: 'a', price: 50, qty: 1 }], paid: 0 });
    const debtor = (await call('GET', '/api/state')).data.customers.find((c) => c.phone === '018');
    assert.strictEqual((await call('DELETE', `/api/customers/${debtor.id}`)).status, 400);
    assert.strictEqual((await call('DELETE', `/api/customers/${custId}`)).status, 200);
    const st = (await call('GET', '/api/state')).data;
    assert.ok(st.sales.some((s) => s.cust.name === 'Karim')); // old bills and the name are preserved
    assert.strictEqual((await call('DELETE', '/api/customers/424242')).status, 404);
  });

  await test('old bills stay intact after a product is deleted', async () => {
    assert.strictEqual((await call('DELETE', `/api/products/${rice.id}`)).status, 200);
    assert.strictEqual((await call('DELETE', `/api/products/${rice.id}`)).status, 404);
    assert.ok((await call('GET', '/api/state')).data.sales.length >= 3);
  });

  await test('a bill containing a deleted product can still be edited', async () => {
    const st = (await call('GET', '/api/state')).data;
    const old = st.sales.find((s) => s.items.some((i) => i.name === 'Rice'));
    assert.ok(old);
    const r = await call('PUT', `/api/sales/${old.id}`, {
      cust: { name: 'Karim', phone: '017' },
      items: [{ pid: rice.id, name: 'Rice', price: 60, buy: 50, qty: 2 }],
      disc: 20, paid: 100,
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.total, 100);
    assert.strictEqual(r.data.items[0].pid, null); // kept as a non-stock item
  });

  await test('a new bill with a non-existent product is rejected', async () => {
    const r = await call('POST', '/api/sales', { items: [{ pid: 987654, name: 'Ghost', price: 10, qty: 1 }] });
    assert.strictEqual(r.status, 400);
  });

  await test('backup is created', async () => {
    const r = await call('POST', '/api/backup');
    assert.strictEqual(r.status, 200);
    assert.ok(fs.existsSync(path.join(r.data.dir, r.data.file)));
  });

  await test('automatic backup: one file per day, valid DB, old ones pruned, manual ones kept', async () => {
    const { autoBackup, dbDir } = require('../database');
    const dir = path.join(dbDir, 'backups');
    for (const day of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(path.join(dir, `auto-${day}.db`), 'old');
    const manualBefore = fs.readdirSync(dir).filter((f) => f.startsWith('shop-')).length;
    const file = autoBackup(2);
    autoBackup(2); // second close on the same day must refresh, not add another file
    const autos = fs.readdirSync(dir).filter((f) => /^auto-/.test(f));
    assert.strictEqual(autos.length, 2); // pruned to the newest 2
    assert.ok(autos.includes(path.basename(file)));
    assert.ok(!autos.includes('auto-2020-01-01.db'));
    assert.strictEqual(fs.readdirSync(dir).filter((f) => f.startsWith('shop-')).length, manualBefore);
    assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
    const Database = require('better-sqlite3');
    const copy = new Database(file, { readonly: true });
    assert.ok(copy.prepare('SELECT COUNT(*) AS n FROM sales').get().n >= 3); // real data is inside
    copy.close();
  });

  await test('bad JSON / unknown API return a JSON error (not HTML)', async () => {
    const res = await fetch(base + '/api/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.strictEqual(res.status, 400);
    assert.ok((await res.json()).error);
    const nf = await call('GET', '/api/nothing');
    assert.strictEqual(nf.status, 404);
    assert.ok(nf.data.error);
  });
`
  await test('index page (index.html) is served', async () => {
    const res = await fetch(base + '/');
    assert.strictEqual(res.status, 200);
    assert.ok((await res.text()).includes('shopName'));
  });

  server.close();
  require('../database').close();
  console.log(`\n${passed} tests passed${process.exitCode ? ' — some failed!' : ' ✔'}`);
})();


