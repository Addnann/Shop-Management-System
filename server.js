'use strict';

const express = require('express');
const path = require('path');

const db = require('./database'); // SQLite কানেকশন + টেবিল তৈরি

function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(__dirname, 'public'))); // cwd-র ওপর নির্ভর করে না

  app.use('/api/products', require('./routes/products'));
  app.use('/api/sales', require('./routes/sales'));
  app.use('/api/customers', require('./routes/customers'));
  app.use('/api', require('./routes/shop')); // /api/state, /api/shop

  app.use('/api', (req, res) => res.status(404).json({ error: 'এই API পাওয়া যায়নি।' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status < 500 ? 'অনুরোধটি সঠিক নয়।' : 'সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
    });
  });

  return app;
}

/** শুধু 127.0.0.1-এ চালু হয় — নেটওয়ার্কের অন্য কেউ দোকানের ডেটা দেখতে পারবে না। */
function start(port = 3000) {
  return new Promise((resolve, reject) => {
    const app = createApp();
    let settled = false;

    const server = app.listen(port, '127.0.0.1', () => {
      if (settled) return;
      settled = true;
      const addr = server.address();
      const resolvedPort = addr && typeof addr === 'object' ? addr.port : port;
      resolve({ server, port: resolvedPort });
    });

    server.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

if (require.main === module) {
  start(Number(process.env.PORT) || 3000)
    .then(({ port }) => console.log(`Server running on http://localhost:${port} (DB: ${db.dbPath})`))
    .catch((err) => {
      console.error('Server চালু করা যায়নি:', err.message);
      process.exit(1);
    });
}

module.exports = { createApp, start };