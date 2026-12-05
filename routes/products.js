'use strict';
const express = require('express');
const { db, round2 } = require('../database');

const router = express.Router();

const nonNeg = (v) => Math.max(0, round2(v));
const getProduct = (id) => db.prepare('SELECT id, name, buy, sell, stock FROM products WHERE id = ?').get(id);
const nameTaken = (name, exceptId = 0) =>
  db.prepare('SELECT 1 FROM products WHERE LOWER(name) = LOWER(?) AND id <> ?').get(name, exceptId);

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT id, name, buy, sell, stock FROM products ORDER BY id').all());
});

router.post('/', (req, res) => {
  const { name, buy, sell, stock } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) return res.status(400).json({ error: 'পণ্যের নাম আবশ্যক।' });
  if (nameTaken(cleanName)) return res.status(409).json({ error: 'এই নামে পণ্য আগেই আছে।' });

  const info = db
    .prepare('INSERT INTO products (name, buy, sell, stock) VALUES (?, ?, ?, ?)')
    .run(cleanName, nonNeg(buy), nonNeg(sell), nonNeg(stock));
  res.status(201).json(getProduct(info.lastInsertRowid));
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const product = getProduct(id);
  if (!product) return res.status(404).json({ error: 'পণ্য খুঁজে পাওয়া যায়নি।' });

  const { name, buy, sell, stock } = req.body || {};
  if (name !== undefined) {
    const cleanName = String(name).trim().slice(0, 120);
    if (!cleanName) return res.status(400).json({ error: 'পণ্যের নাম খালি রাখা যাবে না।' });
    if (nameTaken(cleanName, id)) return res.status(409).json({ error: 'এই নামে পণ্য আগেই আছে।' });
    product.name = cleanName;
  }
  if (buy !== undefined) product.buy = nonNeg(buy);
  if (sell !== undefined) product.sell = nonNeg(sell);
  if (stock !== undefined) product.stock = nonNeg(stock);

  db.prepare('UPDATE products SET name = ?, buy = ?, sell = ?, stock = ? WHERE id = ?').run(
    product.name,
    product.buy,
    product.sell,
    product.stock,
    id
  );
  res.json(getProduct(id));
});

router.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(Number(req.params.id));
  if (!info.changes) return res.status(404).json({ error: 'পণ্য খুঁজে পাওয়া যায়নি।' });
  res.json({ success: true });
});

module.exports = router;