const Database = require('better-sqlite3');
const path = require('path');

// অ্যাপটি .exe হিসেবে বিল্ড করা হয়েছে নাকি সাধারণ Node/VS Code-এ চলছে তা চেক করা
const isPackaged =
  process.mainModule && process.mainModule.filename.indexOf('app.asar') !== -1;

// .exe হলে সরাসরি .exe ফাইলের পাশেই shop.db তৈরি হবে, আর সাধারণ মোডে প্রোজেক্ট ফোল্ডারে তৈরি হবে
const dbFolder = isPackaged ? path.dirname(process.execPath) : __dirname;
const dbPath = path.join(dbFolder, 'shop.db');

// SQLite ডেটাবেস কানেকশন তৈরি
const db = new Database(dbPath);

// পারফরম্যান্স এবং ডেটা ক্র্যাশ রোধ করার জন্য WAL মোড এবং Foreign Key চালু করা
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// টেবিল তৈরি (Database Schema)
db.exec(`
  -- ১. প্রোডাক্ট বা স্টক টেবিল
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'General',
    buy_price REAL DEFAULT 0,
    sell_price REAL NOT NULL,
    stock INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- ২. কাস্টমার টেবিল (বাকি বা লেনদেনের হিসাবের জন্য)
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    due_amount REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- ৩. সেলস বা ইনভয়েস টেবিল
  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    total_amount REAL NOT NULL,
    paid_amount REAL NOT NULL,
    due_amount REAL DEFAULT 0,
    items_json TEXT NOT NULL,
    sale_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
  );
`);

console.log('SQLite Database Connected Successfully at:', dbPath);

module.exports = db;