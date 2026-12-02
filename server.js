
const express = require('express');
const path = require('path');

const shopRoutes = require('./routes/shop');
const productRoutes = require('./routes/products');
const salesRoutes = require('./routes/sales');
const customerRoutes = require('./routes/customers');

const app = express();

app.disable('x-powered-by');

app.use(express.json({ limit: '1mb' }));

app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api', shopRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/customers', customerRoutes);

// Error Handling
app.use((err, req, res, next) => {
    console.error('Request error:', err);

    if (res.headersSent) return next(err);

    const status = err.status ||
        (err instanceof SyntaxError ? 400 : 500);

    res.status(status).json({
        error: status === 400
            ? 'সঠিক JSON তথ্য পাঠান।'
            : 'সার্ভারে সমস্যা হয়েছে।'
    });
});

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(
        `Shop Management System running at http://127.0.0.1:${PORT}`
    );
});

module.exports = { app, server };
