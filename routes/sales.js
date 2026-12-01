const express = require('express');
const router = express.Router();
const { readDb, writeDb } = require('../utils/db');

// GET all sales
router.get('/', (req, res) => {
  const db = readDb();
  res.json(db.sales);
});

// POST create a new sale (handles customer upsert + stock deduction + sale save)
router.post('/', (req, res) => {
  const { cust, items, disc, total, paid } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'বিলে কোনো পণ্য নেই।' });
  }

  const db = readDb();
  const cleanCust = {
    name: (cust && cust.name ? String(cust.name) : '').trim(),
    phone: (cust && cust.phone ? String(cust.phone) : '').trim(),
    addr: (cust && cust.addr ? String(cust.addr) : '').trim()
  };

  let customerId = null;
  if (cleanCust.name || cleanCust.phone) {
    let existing = db.customers.find(
      (c) =>
        (cleanCust.phone && c.phone === cleanCust.phone) ||
        (!cleanCust.phone && c.name === cleanCust.name)
    );

    if (existing) {
      existing.name = cleanCust.name || existing.name;
      existing.phone = cleanCust.phone || existing.phone;
      existing.addr = cleanCust.addr || existing.addr;
    } else {
      existing = { id: Date.now(), ...cleanCust };
      db.customers.push(existing);
    }
    customerId = existing.id;
  }

  // Deduct stock from inventory
  items.forEach((item) => {
    if (item.pid) {
      const prod = db.products.find((p) => p.id === item.pid);
      if (prod) {
        prod.stock = Math.max(0, prod.stock - (Number(item.qty) || 0));
      }
    }
  });

  const saleTotal = Math.max(0, Number(total) || 0);
  const salePaid = Math.min(Math.max(0, Number(paid) || 0), saleTotal);

  const saleRecord = {
    id: Date.now(),
    date: new Date().toISOString(),
    cid: customerId,
    cust: cleanCust,
    items: items.map((i) => ({
      pid: i.pid || null,
      name: String(i.name),
      price: Number(i.price) || 0,
      buy: Number(i.buy) || 0,
      qty: Number(i.qty) || 1
    })),
    disc: Math.max(0, Number(disc) || 0),
    total: saleTotal,
    paid: salePaid
  };

  db.sales.unshift(saleRecord);
  writeDb(db);

  res.status(201).json(saleRecord);
});

module.exports = router;