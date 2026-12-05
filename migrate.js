'use strict';
/**
 * পুরনো JSON ডেটা -> SQLite মাইগ্রেশন (পণ্য + ক্রেতা + বিক্রি + দোকানের নাম)
 *
 * ব্যবহার:   node migrate.js [json-ফাইলের-পথ]        (ডিফল্ট: ./data.json)
 *            node migrate.js backup.json --force     (ডেটাবেসে আগে থেকে ডেটা থাকলেও ঢোকাবে)
 *
 * একই ফাইল দুইবার চালালে ডুপ্লিকেট হওয়া ঠেকাতে ডেটাবেসে ডেটা থাকলে থেমে যায়।
 */
const fs = require('fs');
const path = require('path');
const db = require('./database');
const { setShopName } = require('./database');

const args = process.argv.slice(2);
const force = args.includes('--force');
const file = path.resolve(args.find((a) => !a.startsWith('--')) || './data.json');

if (!fs.existsSync(file)) {
  console.log('কোনো পুরনো JSON ফাইল পাওয়া যায়নি:', file);
  process.exit(0);
}

const existing = db.prepare('SELECT (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM sales) AS n').get().n;
if (existing > 0 && !force) {
  console.log('ডেটাবেসে আগে থেকেই ডেটা আছে, তাই মাইগ্রেশন বাতিল (ডুপ্লিকেট ঠেকাতে). জোর করতে --force দিন।');
  process.exit(0);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const num = (v) => Math.max(0, Number(v) || 0);

const run = db.transaction(() => {
  const pidMap = new Map(); // পুরনো আইডি -> নতুন আইডি
  const cidMap = new Map();

  if (typeof data.name === 'string' && data.name.trim()) setShopName(data.name.trim());

  const insProd = db.prepare('INSERT INTO products (name, buy, sell, stock) VALUES (?, ?, ?, ?)');
  for (const p of data.products || []) {
    const info = insProd.run(
      String(p.name || 'Unknown').trim() || 'Unknown',
      num(p.buy ?? p.buyPrice ?? p.buy_price),
      num(p.sell ?? p.sellPrice ?? p.price ?? p.sell_price),
      num(p.stock ?? p.quantity)
    );
    pidMap.set(p.id, info.lastInsertRowid);
  }

  const insCust = db.prepare('INSERT INTO customers (name, phone, addr) VALUES (?, ?, ?)');
  for (const c of data.customers || []) {
    const info = insCust.run(String(c.name || ''), String(c.phone || ''), String(c.addr || c.address || ''));
    cidMap.set(c.id, info.lastInsertRowid);
  }

  const insSale = db.prepare(
    'INSERT INTO sales (date, cid, cust_name, cust_phone, cust_addr, disc, total, paid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insItem = db.prepare('INSERT INTO sale_items (sale_id, pid, name, price, buy, qty) VALUES (?, ?, ?, ?, ?, ?)');
  // পুরনো (নতুন -> পুরনো ক্রমে থাকা) বিলগুলো উল্টে ঢোকানো হয়, যাতে আইডি সময়ের ক্রম মানে
  for (const s of [...(data.sales || [])].reverse()) {
    const cust = s.cust || {};
    const info = insSale.run(
      s.date || new Date().toISOString(),
      cidMap.get(s.cid) ?? null,
      String(cust.name || ''),
      String(cust.phone || ''),
      String(cust.addr || ''),
      num(s.disc),
      num(s.total),
      num(s.paid)
    );
    for (const i of s.items || []) {
      insItem.run(info.lastInsertRowid, pidMap.get(i.pid) ?? null, String(i.name || ''), num(i.price), num(i.buy), num(i.qty) || 1);
    }
  }

  return { products: pidMap.size, customers: cidMap.size, sales: (data.sales || []).length };
});

const r = run();
console.log(`মাইগ্রেশন সম্পন্ন: ${r.products}টি পণ্য, ${r.customers} জন ক্রেতা, ${r.sales}টি বিল।`);