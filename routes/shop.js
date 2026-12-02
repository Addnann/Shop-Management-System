
const express = require('express');
const router = express.Router();

const { readDb, writeDb } = require('../utils/db');

// Get complete shop data
router.get('/state', (req, res) => {
    const db = readDb();
    res.json(db);
});

// Update shop name
router.put('/shop', (req, res) => {
    const { name } = req.body;

    const db = readDb();

    db.name = typeof name === 'string'
        ? name.trim()
        : '';

    writeDb(db);

    res.json({
        success: true,
        name: db.name
    });
});

module.exports = router;
