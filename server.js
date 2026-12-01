const express = require('express');
const db = require('./database'); // SQLite কানেকশন যুক্ত করা হলো
const app = express();

app.use(express.json());
app.use(express.static('public'));

// ১. সব প্রোডাক্ট দেখার API (GET)
app.get('/api/products', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  res.json(products);
});

// ২. নতুন প্রোডাক্ট যোগ করার API (POST)
app.post('/api/products', (req, res) => {
  const { name, category, buy_price, sell_price, stock } = req.body;
  const stmt = db.prepare(
    'INSERT INTO products (name, category, buy_price, sell_price, stock) VALUES (?, ?, ?, ?, ?)'
  );
  const info = stmt.run(name, category, buy_price, sell_price, stock);
  res.json({ success: true, id: info.lastInsertRowid });
});

// ৩. প্রোডাক্ট বিক্রি ও স্টক কমানোর API (Transaction সহ)
app.post('/api/sales', (req, res) => {
  const { customer_id, total_amount, paid_amount, due_amount, items } = req.body;

  const processSale = db.transaction(() => {
    // সেলস রেকর্ড সেভ করা
    const insertSale = db.prepare(
      'INSERT INTO sales (customer_id, total_amount, paid_amount, due_amount, items_json) VALUES (?, ?, ?, ?, ?)'
    );
    const saleInfo = insertSale.run(customer_id || null, total_amount, paid_amount, due_amount, JSON.stringify(items));

    // প্রতিটি প্রোডাক্টের স্টক আপডেট করা
    const updateStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const item of items) {
      updateStock.run(item.quantity, item.id);
    }

    return saleInfo.lastInsertRowid;
  });

  const saleId = processSale();
  res.json({ success: true, saleId });
});

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});