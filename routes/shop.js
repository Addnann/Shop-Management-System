const express = require('express');
const router = express.Router();
const { readDb, writeDb } = require('../utils/db');

// GET full state (shop name, products, customers, sales)
router.get('/state', (req, res) => {
  const db = readDb();
  res.json(db);
});

// PUT update shop name
router.put('/shop', (req, res) => {
  const { name } = req.body;
  const db = readDb();
  db.name = typeof name === 'string' ? name.trim() : '';
  writeDb(db);
  res.json({ success: true, name: db.name });
});

module.exports = router;