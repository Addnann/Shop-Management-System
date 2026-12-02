
const express = require('express');
const router = express.Router();

const { readDb, writeDb } = require('../utils/db');

const finiteNonNegative = (value) =>
    Number.isFinite(Number(value)) && Number(value) >= 0;

// Get all sales
router.get('/', (req, res) => {
    res.json(readDb().sales);
});

// Create new sale
router.post('/', (req, res) => {
    const {
        cust,
        items,
        disc = 0,
        paid = 0
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({
            error: 'বিলে কোনো পণ্য নেই।'
        });
    }

    if (
        !finiteNonNegative(disc) ||
        !finiteNonNegative(paid)
    ) {
        return res.status(400).json({
            error: 'ডিসকাউন্ট ও জমার পরিমাণ সঠিক হতে হবে।'
        });
    }

    const db = readDb();

    const normalizedItems = [];
    const requestedStock = new Map();

    // Validate sale items
    for (const item of items) {
        const name = String(item.name || '').trim();

        const qty = Number(item.qty);
        const price = Number(item.price);
        const buy = Number(item.buy || 0);

        if (
            !name ||
            !Number.isFinite(qty) ||
            qty <= 0 ||
            !Number.isFinite(price) ||
            price < 0 ||
            !Number.isFinite(buy) ||
            buy < 0
        ) {
            return res.status(400).json({
                error: 'পণ্যের নাম, দাম ও পরিমাণ সঠিকভাবে দিন।'
            });
        }

        let product = null;

        if (
            item.pid !== null &&
            item.pid !== undefined &&
            item.pid !== ''
        ) {
            product = db.products.find(
                p => String(p.id) === String(item.pid)
            );

            if (!product) {
                return res.status(400).json({
                    error: `পণ্যটি স্টকে পাওয়া যায়নি: ${name}`
                });
            }

            requestedStock.set(
                String(product.id),
                (requestedStock.get(String(product.id)) || 0) + qty
            );
        }

        normalizedItems.push({
            pid: product ? product.id : null,
            name,
            price,
            buy: product
                ? Number(product.buy) || 0
                : buy,
            qty
        });
    }

    // Check available stock
    for (const [id, qty] of requestedStock) {
        const product = db.products.find(
            p => String(p.id) === id
        );

        if (qty > Number(product.stock)) {
            return res.status(400).json({
                error: `${product.name}-এর পর্যাপ্ত স্টক নেই। বর্তমান স্টক: ${product.stock}`
            });
        }
    }

    // Calculate subtotal
    const subtotal = normalizedItems.reduce(
        (sum, item) =>
            sum + item.price * item.qty,
        0
    );

    const discount = Number(disc);

    if (discount > subtotal) {
        return res.status(400).json({
            error: 'ডিসকাউন্ট মোট মূল্যের বেশি হতে পারবে না।'
        });
    }

    const saleTotal = Math.round(
        (subtotal - discount + Number.EPSILON) * 100
    ) / 100;

    const salePaid = Number(paid);

    if (salePaid > saleTotal) {
        return res.status(400).json({
            error: 'জমার পরিমাণ সর্বমোট বিলের বেশি হতে পারবে না।'
        });
    }

    // Customer information
    const cleanCust = {
        name: String((cust && cust.name) || '').trim(),
        phone: String((cust && cust.phone) || '').trim(),
        addr: String((cust && cust.addr) || '').trim()
    };

    let customerId = null;

    if (cleanCust.name || cleanCust.phone) {

        let existing = db.customers.find(c =>
            (cleanCust.phone && c.phone === cleanCust.phone) ||
            (!cleanCust.phone &&
                cleanCust.name &&
                c.name === cleanCust.name)
        );

        if (existing) {
            existing.name = cleanCust.name || existing.name;
            existing.phone = cleanCust.phone || existing.phone;
            existing.addr = cleanCust.addr || existing.addr;

        } else {
            existing = {
                id: `c${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
                ...cleanCust
            };

            db.customers.push(existing);
        }

        customerId = existing.id;
    }

    // Reduce product stock
    for (const [id, qty] of requestedStock) {
        const product = db.products.find(
            p => String(p.id) === id
        );

        product.stock = Number(product.stock) - qty;
    }

    // Create sale record
    const saleRecord = {
        id: `s${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
        date: new Date().toISOString(),
        cid: customerId,
        cust: cleanCust,
        items: normalizedItems,
        disc: discount,
        total: saleTotal,
        paid: salePaid
    };

    db.sales.unshift(saleRecord);

    writeDb(db);

    res.status(201).json(saleRecord);
});

module.exports = router;
