const express = require('express');
const router = express.Router();
const { readDb, writeDb } = require('../utils/db');

// GET all customers
router.get('/', (req, res) => {
  const db = readDb();
  res.json(db.customers);
});

// POST collect due payment from a customer
router.post('/:id/collect-due', (req, res) => {
  const customerId = Number(req.params.id);
  let amount = Number(req.body.amount);

  if (!(amount > 0)) {
    return res.status(400).json({ error: 'সঠিক টাকার পরিমাণ দিন।' });
  }

  const db = readDb();
  const customer = db.customers.find((c) => c.id === customerId);
  if (!customer) {
    return res.status(404).json({ error: 'ক্রেতা খুঁজে পাওয়া যায়নি।' });
  }

  const totalDue = db.sales
    .filter((s) => s.cid === customerId)
    .reduce((sum, s) => sum + (s.total - s.paid), 0);

  amount = Math.min(amount, totalDue);

  // Pay off oldest unpaid bills first
  for (let i = db.sales.length - 1; i >= 0 && amount > 0; i--) {
    const sale = db.sales[i];
    if (sale.cid === customerId && sale.total > sale.paid) {
      const pay = Math.min(amount, sale.total - sale.paid);
      sale.paid += pay;
      amount -= pay;
    }
  }

  writeDb(db);
  res.json({ success: true });
});

// DELETE customer
router.delete('/:id', (req, res) => {
  const customerId = Number(req.params.id);
  const db = readDb();
  const initialLen = db.customers.length;
  db.customers = db.customers.filter((c) => c.id !== customerId);

  if (db.customers.length === initialLen) {
    return res.status(404).json({ error: 'ক্রেতা খুঁজে পাওয়া যায়নি।' });
  }

  writeDb(db);
  res.json({ success: true });
});

module.exports = router;