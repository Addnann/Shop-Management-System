'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const { getState, getShopName, setShopName, backupTo, dbDir } = require('../database');

const router = express.Router();

// GET /api/state -> all data (shop name, products, customers, sales)
router.get('/state', (req, res) => {
  res.json(getState());
});

// PUT /api/shop -> change the shop name
router.put('/shop', (req, res) => {
  const name = typeof (req.body || {}).name === 'string' ? req.body.name.trim().slice(0, 100) : '';
  setShopName(name);
  res.json({ success: true, name: getShopName() });
});

// POST /api/backup -> full backup copy in the backups/ folder next to shop.db
router.post('/backup', async (req, res) => {
  try {
    const dir = path.join(dbDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `shop-${stamp}.db`;
    await backupTo(path.join(dir, fileName));
    res.json({ success: true, file: fileName, dir });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create the backup.' });
  }
});

module.exports = router;