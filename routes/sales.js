'use strict';

const express = require('express');
const router = express.Router();

const db = require('../database');

const finiteNonNegative = (value) =>
  Number.isFinite(Number(value)) && Number(value) >= 0;

function parseSaleId(rawId) {
  const num = Number(rawId);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function resolveCustomerId(tx, cust) {
  const cleanCust = {
    name: String((cust && cust.name) || '').trim(),
    phone: String((cust && cust.phone) || '').trim(),
    addr: String((cust && cust.addr) || '').trim(),
  };

  if (!cleanCust.name && !cleanCust.phone && !cleanCust.addr) {
    return { customerId: null, cleanCust };
  }

  let existing = null;
  if (cleanCust.phone) {
    existing = tx
      .prepare('SELECT id, name, phone, addr FROM customers WHERE phone = ?')
      .get(cleanCust.phone);
  }
  if (!existing && cleanCust.name) {
    existing = tx
      .prepare('SELECT id, name, phone, addr FROM customers WHERE name = ?')
      .get(cleanCust.name);
  }

  if (existing) {
    const nextName = cleanCust.name || existing.name;
    const nextPhone = cleanCust.phone || existing.phone;
    const nextAddr = cleanCust.addr || existing.addr;
    tx.prepare('UPDATE customers SET name = ?, phone = ?, addr = ? WHERE id = ?').run(
      nextName,
      nextPhone,
      nextAddr,
      existing.id
    );
    return {
      customerId: existing.id,
      cleanCust: { name: nextName, phone: nextPhone, addr: nextAddr },
    };
  }

  const info = tx
    .prepare('INSERT INTO customers (name, phone, addr) VALUES (?, ?, ?)')
    .run(cleanCust.name, cleanCust.phone, cleanCust.addr);

  return { customerId: Number(info.lastInsertRowid), cleanCust };
}

function validateAndNormalizeItems(tx, items) {
  const normalizedItems = [];
  const requestedStock = new Map();

  for (const item of items) {
    const name = String((item && item.name) || '').trim();
    const qty = Number(item && item.qty);
    const price = Number(item && item.price);
    const buy = Number((item && item.buy) || 0);

    if (
      !name ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(buy) ||
      buy < 0
    ) {
      return { error: 'পণ্যের নাম, দাম ও পরিমাণ সঠিকভাবে দিন।' };
    }

    let product = null;
    if (item.pid !== null && item.pid !== undefined && item.pid !== '') {
      product = tx
        .prepare('SELECT id, name, buy, sell, stock FROM products WHERE id = ?')
        .get(Number(item.pid));

      if (!product) {
        return { error: `পণ্যটি স্টকে পাওয়া যায়নি: ${name}` };
      }

      const key = String(product.id);
      requestedStock.set(key, (requestedStock.get(key) || 0) + qty);
    }

    normalizedItems.push({
      pid: product ? product.id : null,
      name,
      price: db.round2(price),
      buy: product ? db.round2(product.buy) : db.round2(buy),
      qty: db.round2(qty),
    });
  }

  return { normalizedItems, requestedStock };
}

// Get all sales
router.get('/', (req, res) => {
  res.json(db.getState().sales);
});

// Create new sale
router.post('/', (req, res) => {
  const { cust, items, disc = 0, paid } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'বিলে কোনো পণ্য নেই।' });
  }

  const paidVal = paid === undefined || paid === null || paid === '' ? null : Number(paid);
  if (!finiteNonNegative(disc) || (paidVal !== null && (!Number.isFinite(paidVal) || paidVal < 0))) {
    return res.status(400).json({ error: 'ডিসকাউন্ট ও জমার পরিমাণ সঠিক হতে হবে।' });
  }

  try {
    const saleRecord = db.transaction(() => {
      const check = validateAndNormalizeItems(db, items);
      if (check.error) {
        const err = new Error(check.error);
        err.status = 400;
        throw err;
      }

      const { normalizedItems, requestedStock } = check;
      const subtotal = normalizedItems.reduce((sum, item) => sum + item.price * item.qty, 0);
      const discount = db.round2(disc);

      if (discount > subtotal) {
        const err = new Error('ডিসকাউন্ট মোট মূল্যের বেশি হতে পারবে না।');
        err.status = 400;
        throw err;
      }

      const saleTotal = db.round2(subtotal - discount);
      const salePaid = paidVal === null ? saleTotal : db.round2(paidVal);

      if (salePaid > saleTotal) {
        const err = new Error('জমার পরিমাণ সর্বমোট বিলের বেশি হতে পারবে না।');
        err.status = 400;
        throw err;
      }

      for (const [idStr, reqQty] of requestedStock) {
        const product = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(Number(idStr));
        if (!product || Number(product.stock) < reqQty) {
          const err = new Error(
            `${product ? product.name : 'পণ্য'}-এর পর্যাপ্ত স্টক নেই। বর্তমান স্টক: ${product ? product.stock : 0}`
          );
          err.status = 400;
          throw err;
        }
      }

      for (const [idStr, reqQty] of requestedStock) {
        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(reqQty, Number(idStr));
      }

      const { customerId, cleanCust } = resolveCustomerId(db, cust);
      const saleDate = new Date().toISOString();

      const saleInfo = db
        .prepare(
          `INSERT INTO sales (date, cid, cust_name, cust_phone, cust_addr, disc, total, paid)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          saleDate,
          customerId,
          cleanCust.name,
          cleanCust.phone,
          cleanCust.addr,
          discount,
          saleTotal,
          salePaid
        );

      const saleId = Number(saleInfo.lastInsertRowid);
      const insertItem = db.prepare(
        `INSERT INTO sale_items (sale_id, pid, name, price, buy, qty)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const item of normalizedItems) {
        insertItem.run(saleId, item.pid, item.name, item.price, item.buy, item.qty);
      }

      return db.getSaleById(saleId);
    })();

    res.status(201).json(saleRecord);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'বিল সংরক্ষণ করা যায়নি।' });
  }
});

// Update existing sale
router.put('/:id', (req, res) => {
  const saleId = parseSaleId(req.params.id);
  if (!saleId) {
    return res.status(400).json({ error: 'সঠিক বিল ID পাওয়া যায়নি।' });
  }

  const { cust, items, disc = 0, paid } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'বিলে কোনো পণ্য নেই।' });
  }

  const paidVal = paid === undefined || paid === null || paid === '' ? null : Number(paid);
  if (!finiteNonNegative(disc) || (paidVal !== null && (!Number.isFinite(paidVal) || paidVal < 0))) {
    return res.status(400).json({ error: 'ডিসকাউন্ট ও জমার পরিমাণ সঠিক হতে হবে।' });
  }

  try {
    const updatedSale = db.transaction(() => {
      const existingSale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
      if (!existingSale) {
        const err = new Error('বিলটি খুঁজে পাওয়া যায়নি।');
        err.status = 404;
        throw err;
      }

      const oldItems = db.prepare('SELECT pid, qty FROM sale_items WHERE sale_id = ?').all(saleId);
      const restoredStock = new Map();
      for (const oldItem of oldItems) {
        if (oldItem.pid !== null && oldItem.pid !== undefined) {
          const key = String(oldItem.pid);
          restoredStock.set(key, (restoredStock.get(key) || 0) + Number(oldItem.qty || 0));
        }
      }

      const check = validateAndNormalizeItems(db, items);
      if (check.error) {
        const err = new Error(check.error);
        err.status = 400;
        throw err;
      }

      const { normalizedItems, requestedStock } = check;
      const subtotal = normalizedItems.reduce((sum, item) => sum + item.price * item.qty, 0);
      const discount = db.round2(disc);

      if (discount > subtotal) {
        const err = new Error('ডিসকাউন্ট মোট মূল্যের বেশি হতে পারবে না।');
        err.status = 400;
        throw err;
      }

      const saleTotal = db.round2(subtotal - discount);
      const salePaid = paidVal === null ? saleTotal : db.round2(paidVal);

      if (salePaid > saleTotal) {
        const err = new Error('জমার পরিমাণ সর্বমোট বিলের বেশি হতে পারবে না।');
        err.status = 400;
        throw err;
      }

      const allProductIds = new Set([...restoredStock.keys(), ...requestedStock.keys()]);
      for (const idStr of allProductIds) {
        const product = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(Number(idStr));
        const availableAfterRestore = product
          ? Number(product.stock) + (restoredStock.get(idStr) || 0)
          : 0;
        const needed = requestedStock.get(idStr) || 0;

        if (needed > availableAfterRestore) {
          const err = new Error(
            `${product ? product.name : 'পণ্য'}-এর পর্যাপ্ত স্টক নেই। উপলব্ধ স্টক: ${availableAfterRestore}`
          );
          err.status = 400;
          throw err;
        }
      }

      for (const idStr of allProductIds) {
        const netDelta = (requestedStock.get(idStr) || 0) - (restoredStock.get(idStr) || 0);
        if (netDelta !== 0) {
          db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(netDelta, Number(idStr));
        }
      }

      const { customerId, cleanCust } = resolveCustomerId(db, cust);

      db.prepare(
        `UPDATE sales
         SET cid = ?, cust_name = ?, cust_phone = ?, cust_addr = ?, disc = ?, total = ?, paid = ?
         WHERE id = ?`
      ).run(
        customerId,
        cleanCust.name,
        cleanCust.phone,
        cleanCust.addr,
        discount,
        saleTotal,
        salePaid,
        saleId
      );

      db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(saleId);

      const insertItem = db.prepare(
        `INSERT INTO sale_items (sale_id, pid, name, price, buy, qty)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const item of normalizedItems) {
        insertItem.run(saleId, item.pid, item.name, item.price, item.buy, item.qty);
      }

      return db.getSaleById(saleId);
    })();

    res.json(updatedSale);
  } catch (err) {
    if (err.status === 400 || err.status === 404) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'বিল আপডেট করা যায়নি।' });
  }
});

// Delete sale & restore product stock
router.delete('/:id', (req, res) => {
  const saleId = parseSaleId(req.params.id);
  if (!saleId) {
    return res.status(400).json({ error: 'সঠিক বিল ID পাওয়া যায়নি।' });
  }

  try {
    const deleted = db.transaction(() => {
      const existingSale = db.prepare('SELECT id FROM sales WHERE id = ?').get(saleId);
      if (!existingSale) return false;

      const oldItems = db.prepare('SELECT pid, qty FROM sale_items WHERE sale_id = ?').all(saleId);
      for (const item of oldItems) {
        if (item.pid !== null && item.pid !== undefined) {
          db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(
            Number(item.qty || 0),
            Number(item.pid)
          );
        }
      }

      db.prepare('DELETE FROM sales WHERE id = ?').run(saleId);
      return true;
    })();

    if (!deleted) {
      return res.status(404).json({ error: 'বিলটি খুঁজে পাওয়া যায়নি।' });
    }

    res.json({ deleted: true, id: saleId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'বিল মুছে ফেলা যায়নি।' });
  }
});

module.exports = router;