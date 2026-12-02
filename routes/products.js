
const express = require('express');
const router = express.Router();

const { readDb, writeDb } = require('../utils/db');

const validMoney = (v) =>
    v === undefined ||
    (Number.isFinite(Number(v)) && Number(v) >= 0);

const validStock = (v) =>
    v === undefined ||
    (Number.isInteger(Number(v)) && Number(v) >= 0);

// Get all products
router.get('/', (req, res) => {
    res.json(readDb().products);
});

// Add product
router.post('/', (req, res) => {
    const {
        name,
        buy = 0,
        sell,
        stock = 0
    } = req.body || {};

    if (!name || !String(name).trim()) {
        return res.status(400).json({
            error: 'পণ্যের নাম আবশ্যক।'
        });
    }

    if (
        !validMoney(buy) ||
        !validMoney(sell) ||
        sell === undefined ||
        !validStock(stock)
    ) {
        return res.status(400).json({
            error: 'ক্রয়মূল্য, বিক্রয়মূল্য ও স্টকের পরিমাণ সঠিকভাবে দিন।'
        });
    }

    const db = readDb();

    const newProduct = {
        id: `p${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
        name: String(name).trim(),
        buy: Number(buy),
        sell: Number(sell),
        stock: Number(stock)
    };

    db.products.push(newProduct);

    writeDb(db);

    res.status(201).json(newProduct);
});

// Update product
router.put('/:id', (req, res) => {
    const {
        name,
        buy,
        sell,
        stock
    } = req.body || {};

    if (
        !validMoney(buy) ||
        !validMoney(sell) ||
        !validStock(stock) ||
        (name !== undefined && !String(name).trim())
    ) {
        return res.status(400).json({
            error: 'পণ্যের তথ্য সঠিকভাবে দিন।'
        });
    }

    const db = readDb();

    const product = db.products.find(
        p => String(p.id) === String(req.params.id)
    );

    if (!product) {
        return res.status(404).json({
            error: 'পণ্য খুঁজে পাওয়া যায়নি।'
        });
    }

    if (name !== undefined) {
        product.name = String(name).trim();
    }

    if (buy !== undefined) {
        product.buy = Number(buy);
    }

    if (sell !== undefined) {
        product.sell = Number(sell);
    }

    if (stock !== undefined) {
        product.stock = Number(stock);
    }

    writeDb(db);

    res.json(product);
});

// Delete product
router.delete('/:id', (req, res) => {
    const db = readDb();

    const before = db.products.length;

    db.products = db.products.filter(
        p => String(p.id) !== String(req.params.id)
    );

    if (db.products.length === before) {
        return res.status(404).json({
            error: 'পণ্য খুঁজে পাওয়া যায়নি।'
        });
    }

    writeDb(db);

    res.json({
        success: true
    });
});

module.exports = router;
