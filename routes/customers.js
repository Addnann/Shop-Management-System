
const express = require('express');
const router = express.Router();

const { readDb, writeDb } = require('../utils/db');

// Get all customers
router.get('/', (req, res) => {
    res.json(readDb().customers);
});

// Collect customer due
router.post('/:id/collect-due', (req, res) => {
    const customerId = String(req.params.id);

    let amount = Number(
        req.body && req.body.amount
    );

    if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({
            error: 'সঠিক টাকার পরিমাণ দিন।'
        });
    }

    const db = readDb();

    const customer = db.customers.find(
        c => String(c.id) === customerId
    );

    if (!customer) {
        return res.status(404).json({
            error: 'ক্রেতা খুঁজে পাওয়া যায়নি।'
        });
    }

    const totalDue = db.sales
        .filter(s => String(s.cid) === customerId)
        .reduce(
            (sum, s) =>
                sum + Math.max(
                    0,
                    Number(s.total) - Number(s.paid)
                ),
            0
        );

    if (totalDue <= 0) {
        return res.status(400).json({
            error: 'এই ক্রেতার কোনো বকেয়া নেই।'
        });
    }

    if (amount > totalDue + 0.001) {
        return res.status(400).json({
            error: `আদায়ের পরিমাণ মোট বকেয়া ${totalDue.toFixed(2)} টাকার বেশি হতে পারবে না।`
        });
    }

    let remaining = amount;

    // Collect payment from latest sales first
    for (
        let i = db.sales.length - 1;
        i >= 0 && remaining > 0.000001;
        i--
    ) {
        const sale = db.sales[i];

        if (
            String(sale.cid) === customerId &&
            Number(sale.total) > Number(sale.paid)
        ) {
            const due =
                Number(sale.total) - Number(sale.paid);

            const payment = Math.min(
                remaining,
                due
            );

            sale.paid = Math.round(
                (Number(sale.paid) + payment + Number.EPSILON) * 100
            ) / 100;

            remaining = Math.max(
                0,
                remaining - payment
            );
        }
    }

    writeDb(db);

    res.json({
        success: true,
        collected: amount
    });
});

// Delete customer
router.delete('/:id', (req, res) => {
    const customerId = String(req.params.id);

    const db = readDb();

    const customer = db.customers.find(
        c => String(c.id) === customerId
    );

    if (!customer) {
        return res.status(404).json({
            error: 'ক্রেতা খুঁজে পাওয়া যায়নি।'
        });
    }

    const due = db.sales
        .filter(s => String(s.cid) === customerId)
        .reduce(
            (sum, s) =>
                sum + Math.max(
                    0,
                    Number(s.total) - Number(s.paid)
                ),
            0
        );

    if (due > 0.001) {
        return res.status(409).json({
            error: 'এই ক্রেতার বকেয়া টাকা আছে। বকেয়া আদায়ের আগে ক্রেতাকে মুছে ফেলা যাবে না।'
        });
    }

    db.customers = db.customers.filter(
        c => String(c.id) !== customerId
    );

    writeDb(db);

    res.json({
        success: true
    });
});

module.exports = router;
