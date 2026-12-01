
const express = require('express');
const cors = require('cors');
const path = require('path');

const shopRoutes = require('./routes/shop');
const productRoutes = require('./routes/products');
const customerRoutes = require('./routes/customers');
const saleRoutes = require('./routes/sales');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api', shopRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/sales', saleRoutes);

// Fallback to frontend index.html (Express 5 compatible)
app.get('/{*splat}', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global Error Handler
app.use((err, req, res, next) => {
    console.error('Server Error:', err);
    res.status(500).json({
        error: 'সার্ভারে একটি সমস্যা হয়েছে।'
    });
});

// Start Server
app.listen(PORT, () => {
    console.log('=============================================');
    console.log(' দোকান হিসাব সার্ভার চালু হয়েছে!');
    console.log(` লিংক: http://localhost:${PORT}`);
    console.log('=============================================');
});
