const express = require('express');
const router = express.Router();
const { readDb, writeDb } = require('../utils/db');

// GET all products
router.get('/', (req, res) => {
  const db = readDb();
  res.json(db.products);
});

// POST add new product
router.post('/', (req, res) => {
  const { name, buy, sell, stock } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'পণ্যের নাম আবশ্যক।' });
  }

  const db = readDb();
  const newProduct = {
    id: 'p' + Date.now(),
    name: String(name).trim(),
    buy: Math.max(0, Number(buy) || 0),
    sell: Math.max(0, Number(sell) || 0),
    stock: Math.max(0, parseInt(stock, 10) || 0)
  };

  db.products.push(newProduct);
  writeDb(db);
  res.status(201).json(newProduct);
});

// PUT update product (buy, sell, stock, name)
router.put('/:id', (req, res) => {
  const { id } = req.params;
  const { name, buy, sell, stock } = req.body;
  const db = readDb();

  const product = db.products.find((p) => p.id === id);
  if (!product) {
    return res.status(404).json({ error: 'পণ্য খুঁজে পাওয়া যায়নি।' });
  }

  if (name !== undefined) product.name = String(name).trim();
  if (buy !== undefined) product.buy = Math.max(0, Number(buy) || 0);
  if (sell !== undefined) product.sell = Math.max(0, Number(sell) || 0);
  if (stock !== undefined) product.stock = Math.max(0, Number(stock) || 0);

  writeDb(db);
  res.json(product);
});

// DELETE product
router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const db = readDb();
  const initialLen = db.products.length;
  db.products = db.products.filter((p) => p.id !== id);

  if (db.products.length === initialLen) {
    return res.status(404).json({ error: 'পণ্য খুঁজে পাওয়া যায়নি।' });
  }

  writeDb(db);
  res.json({ success: true });
});

module.exports = router;