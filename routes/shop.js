'use strict';
const express = require('express');
const { getState, getShopName, setShopName } = require('../database');

const router = express.Router();

// GET /api/state -> পুরো ডেটা (দোকানের নাম, পণ্য, ক্রেতা, বিক্রি)
router.get('/state', (req, res) => {
  res.json(getState());
});

// PUT /api/shop -> দোকানের নাম পরিবর্তন
router.put('/shop', (req, res) => {
  const name = typeof (req.body || {}).name === 'string' ? req.body.name.trim().slice(0, 100) : '';
  setShopName(name);
  res.json({ success: true, name: getShopName() });
});

module.exports = router;