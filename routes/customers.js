'use strict';
const express = require('express');
const { db, round2 } = require('../database');

const router = express.Router();
const EPS = 0.005;

const dueOf = (cid) =>
  db.prepare('SELECT COALESCE(SUM(total - paid), 0) AS due FROM sales WHERE cid = ?').get(cid).due;

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT id, name, phone, addr FROM customers ORDER BY id').all());
});

// Collect due: the oldest bills are paid off first
router.post('/:id/collect-due', (req, res) => {
  const cid = Number(req.params.id);
  let amount = round2(req.body && req.body.amount);
  if (!(amount > 0)) return res.status(400).json({ error: 'Enter a valid amount.' });

  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(cid)) {
    return res.status(404).json({ error: 'Customer not found.' });
  }

  const result = db.transaction(() => {
    const totalDue = round2(dueOf(cid));
    if (totalDue <= EPS) return { error: 'This customer has no due amount.' };

    amount = Math.min(amount, totalDue);
    const collected = amount;
    const unpaid = db
      .prepare('SELECT id, total, paid FROM sales WHERE cid = ? AND total - paid > ? ORDER BY date ASC, id ASC')
      .all(cid, EPS);
    const upd = db.prepare('UPDATE sales SET paid = ? WHERE id = ?');

    for (const sale of unpaid) {
      if (amount <= 0) break;
      const pay = Math.min(amount, round2(sale.total - sale.paid));
      upd.run(round2(sale.paid + pay), sale.id);
      amount = round2(amount - pay);
    }
    return { collected };
  })();

  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ success: true, collected: result.collected });
});

// A customer with an outstanding due cannot be deleted (otherwise the due record would be lost)
router.delete('/:id', (req, res) => {
  const cid = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(cid)) {
    return res.status(404).json({ error: 'Customer not found.' });
  }
  if (dueOf(cid) > EPS) {
    return res.status(400).json({ error: 'This customer has an outstanding due. Collect the due first, then delete.' });
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(cid);
  res.json({ success: true });
});

module.exports = router;