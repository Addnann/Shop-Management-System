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

// বাকি আদায়: সবচেয়ে পুরনো বিল আগে শোধ হবে
router.post('/:id/collect-due', (req, res) => {
  const cid = Number(req.params.id);
  let amount = round2(req.body && req.body.amount);
  if (!(amount > 0)) return res.status(400).json({ error: 'সঠিক টাকার পরিমাণ দিন।' });

  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(cid)) {
    return res.status(404).json({ error: 'ক্রেতা খুঁজে পাওয়া যায়নি।' });
  }

  const result = db.transaction(() => {
    const totalDue = round2(dueOf(cid));
    if (totalDue <= EPS) return { error: 'এই ক্রেতার কোনো বকেয়া নেই।' };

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

// বকেয়া থাকলে ক্রেতা মোছা যাবে না (নাহলে বাকির হিসাব হারিয়ে যায়)
router.delete('/:id', (req, res) => {
  const cid = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(cid)) {
    return res.status(404).json({ error: 'ক্রেতা খুঁজে পাওয়া যায়নি।' });
  }
  if (dueOf(cid) > EPS) {
    return res.status(400).json({ error: 'এই ক্রেতার বকেয়া আছে। আগে বাকি আদায় করুন, তারপর মুছুন।' });
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(cid);
  res.json({ success: true });
});

module.exports = router;