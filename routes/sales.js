'use strict';
const express = require('express');
const { db, round2, getSaleById } = require('../database');

const router = express.Router();
const EPS = 0.005;

const finiteNonNegative = (v) => Number.isFinite(Number(v)) && Number(v) >= 0;

// GET /api/sales -> সব বিক্রির তালিকা
router.get('/', (req, res) => {
  const saleRows = db.prepare('SELECT * FROM sales ORDER BY date DESC, id DESC').all();
  const itemRows = db.prepare('SELECT * FROM sale_items ORDER BY id').all();
  const byId = new Map(
    saleRows.map((s) => [
      s.id,
      {
        id: s.id,
        date: s.date,
        cid: s.cid,
        cust: { name: s.cust_name, phone: s.cust_phone, addr: s.cust_addr },
        items: [],
        disc: s.disc,
        total: s.total,
        paid: s.paid,
      },
    ])
  );
  for (const it of itemRows) {
    const sale = byId.get(it.sale_id);
    if (sale) {
      sale.items.push({ pid: it.pid, name: it.name, price: it.price, buy: it.buy, qty: it.qty });
    }
  }
  res.json([...byId.values()]);
});

// POST /api/sales -> নতুন বিল তৈরি
router.post('/', (req, res) => {
  const { cust, items, disc = 0, paid } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'বিলে কোনো পণ্য নেই।' });
  }
  if (!finiteNonNegative(disc) || (paid !== undefined && !finiteNonNegative(paid))) {
    return res.status(400).json({ error: 'ডিসকাউন্ট ও জমার পরিমাণ সঠিক হতে হবে।' });
  }

  const normalizedItems = [];
  const requestedQty = new Map();

  for (const item of items) {
    const name = String(item.name || '').trim().slice(0, 120);
    const qty = Number(item.qty);
    const price = round2(item.price);
    const buy = round2(item.buy || 0);

    if (!name || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0 || buy < 0) {
      return res.status(400).json({ error: 'পণ্যের নাম, দাম ও পরিমাণ সঠিকভাবে দিন।' });
    }

    let product = null;
    if (item.pid !== null && item.pid !== undefined && item.pid !== '') {
      product = db.prepare('SELECT id, name, buy, sell, stock FROM products WHERE id = ?').get(Number(item.pid));
      if (!product) {
        return res.status(400).json({ error: `পণ্যটি স্টকে পাওয়া যায়নি: ${name}` });
      }
      requestedQty.set(product.id, (requestedQty.get(product.id) || 0) + qty);
    }

    normalizedItems.push({
      pid: product ? product.id : null,
      name,
      price,
      buy: product ? round2(product.buy) : buy,
      qty,
    });
  }

  const subtotal = round2(normalizedItems.reduce((sum, it) => sum + it.price * it.qty, 0));
  const discount = round2(disc);

  if (discount > subtotal + EPS) {
    return res.status(400).json({ error: 'ডিসকাউন্ট মোট মূল্যের বেশি হতে পারবে না।' });
  }

  const total = round2(Math.max(0, subtotal - discount));
  const finalPaid = paid === undefined ? total : Math.min(round2(paid), total);

  const cleanCust = {
    name: String((cust && cust.name) || '').trim().slice(0, 100),
    phone: String((cust && cust.phone) || '').trim().slice(0, 30),
    addr: String((cust && cust.addr) || '').trim().slice(0, 200),
  };

  if (!cleanCust.name && !cleanCust.phone && total - finalPaid > EPS) {
    return res.status(400).json({ error: 'অজানা ক্রেতার নামে বাকি রাখা যাবে না। ক্রেতার নাম বা মোবাইল দিন।' });
  }

  const result = db.transaction(() => {
    const warnings = [];

    const updStock = db.prepare('UPDATE products SET stock = ? WHERE id = ?');
    for (const [pid, qty] of requestedQty) {
      const prod = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(pid);
      if (qty > prod.stock) {
        warnings.push(`${prod.name}-এর স্টক (${prod.stock}) কম ছিল, স্টক ০ করা হয়েছে।`);
        updStock.run(0, pid);
      } else {
        updStock.run(round2(prod.stock - qty), pid);
      }
    }

    let customerId = null;
    if (cleanCust.name || cleanCust.phone) {
      let existing = null;
      if (cleanCust.phone) {
        existing = db.prepare('SELECT * FROM customers WHERE phone = ?').get(cleanCust.phone);
      }
      if (!existing && cleanCust.name) {
        existing = db.prepare('SELECT * FROM customers WHERE LOWER(name) = LOWER(?)').get(cleanCust.name);
      }

      if (existing) {
        customerId = existing.id;
        db.prepare('UPDATE customers SET name = ?, phone = ?, addr = ? WHERE id = ?').run(
          cleanCust.name || existing.name,
          cleanCust.phone || existing.phone,
          cleanCust.addr || existing.addr,
          customerId
        );
      } else {
        const cInfo = db
          .prepare('INSERT INTO customers (name, phone, addr) VALUES (?, ?, ?)')
          .run(cleanCust.name, cleanCust.phone, cleanCust.addr);
        customerId = Number(cInfo.lastInsertRowid);
      }
    }

    const saleInfo = db
      .prepare(
        'INSERT INTO sales (date, cid, cust_name, cust_phone, cust_addr, disc, total, paid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        new Date().toISOString(),
        customerId,
        cleanCust.name,
        cleanCust.phone,
        cleanCust.addr,
        discount,
        total,
        finalPaid
      );

    const saleId = Number(saleInfo.lastInsertRowid);
    const insItem = db.prepare(
      'INSERT INTO sale_items (sale_id, pid, name, price, buy, qty) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const it of normalizedItems) {
      insItem.run(saleId, it.pid, it.name, it.price, it.buy, it.qty);
    }

    const saved = getSaleById(saleId);
    return { ...saved, warnings };
  })();

  res.status(201).json(result);
});

module.exports = router;