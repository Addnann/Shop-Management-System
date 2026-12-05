'use strict';
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

/**
 * ডেটাবেস ফাইল (shop.db) কোথায় থাকবে:
 *  1. SHOP_DB_DIR (টেস্ট / কাস্টম ফোল্ডারের জন্য)
 *  2. PORTABLE_EXECUTABLE_DIR -> portable .exe এর আসল ফোল্ডার
 *     (process.execPath portable-এ temp ফোল্ডার দেখায়, তাই সেখানে রাখলে ডেটা হারিয়ে যেত)
 *  3. Electron প্যাকেজড হলে userData ফোল্ডার
 *  4. সাধারণ Node মোডে প্রোজেক্ট ফোল্ডার
 */
function resolveDbDir() {
  if (process.env.SHOP_DB_DIR) return process.env.SHOP_DB_DIR;
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  try {
    const { app } = require('electron');
    if (app && app.isPackaged) return app.getPath('userData');
  } catch (_) {
    /* সাধারণ Node মোড */
  }
  return __dirname;
}

const dbDir = resolveDbDir();
fs.mkdirSync(dbDir, { recursive: true });
const dbPath = path.join(dbDir, 'shop.db');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ---------------------------------------------------------------- schema */
const SCHEMA_VERSION = 2;

function migrateSchema() {
  if (db.pragma('user_version', { simple: true }) >= SCHEMA_VERSION) return;

  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    // পুরনো (v1) স্কিমা থাকলে ডেটা না হারিয়ে *_old_v1 নামে সরিয়ে রাখা হয়
    const hasOld = db
      .prepare("SELECT 1 FROM pragma_table_info('products') WHERE name = 'sell_price'")
      .get();
    if (hasOld) {
      for (const t of ['sales', 'customers', 'products']) {
        db.exec(`ALTER TABLE ${t} RENAME TO ${t}_old_v1`);
      }
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        buy        REAL NOT NULL DEFAULT 0 CHECK (buy >= 0),
        sell       REAL NOT NULL DEFAULT 0 CHECK (sell >= 0),
        stock      REAL NOT NULL DEFAULT 0 CHECK (stock >= 0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS customers (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL DEFAULT '',
        phone      TEXT NOT NULL DEFAULT '',
        addr       TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sales (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        date       TEXT NOT NULL,
        cid        INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        cust_name  TEXT NOT NULL DEFAULT '',
        cust_phone TEXT NOT NULL DEFAULT '',
        cust_addr  TEXT NOT NULL DEFAULT '',
        disc       REAL NOT NULL DEFAULT 0,
        total      REAL NOT NULL,
        paid       REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        pid     INTEGER,
        name    TEXT NOT NULL,
        price   REAL NOT NULL,
        buy     REAL NOT NULL DEFAULT 0,
        qty     REAL NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sales_cid ON sales(cid);
      CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
      CREATE INDEX IF NOT EXISTS idx_items_sale ON sale_items(sale_id);
    `);

    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  })();
  db.pragma('foreign_keys = ON');
}
migrateSchema();

/* --------------------------------------------------------------- helpers */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function buildSales(saleRows, itemRows) {
  const byId = new Map(
    saleRows.map((s) => [
      s.id,
      {
        id: s.id,
        date: s.date,
        cid: s.cid,
        cust: { name: s.cust_name, phone: s.cust_phone, addr: s.cust_addr },
        items: [],
        disc: s.disc,
        total: s.total,
        paid: s.paid,
      },
    ])
  );
  for (const it of itemRows) {
    const sale = byId.get(it.sale_id);
    if (sale) {
      sale.items.push({ pid: it.pid, name: it.name, price: it.price, buy: it.buy, qty: it.qty });
    }
  }
  return [...byId.values()];
}

function getShopName() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'shop_name'").get();
  return row ? row.value : '';
}

function setShopName(name) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('shop_name', ?) " +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(name);
}

function getSaleById(id) {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
  if (!sale) return null;
  const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id').all(id);
  return buildSales([sale], items)[0];
}

function getState() {
  const saleRows = db.prepare('SELECT * FROM sales ORDER BY date DESC, id DESC').all();
  const itemRows = db.prepare('SELECT * FROM sale_items ORDER BY id').all();
  return {
    name: getShopName(),
    products: db.prepare('SELECT id, name, buy, sell, stock FROM products ORDER BY id').all(),
    customers: db.prepare('SELECT id, name, phone, addr FROM customers ORDER BY id').all(),
    sales: buildSales(saleRows, itemRows),
  };
}

function close() {
  try {
    db.close();
  } catch (_) {
    /* ignore */
  }
}

module.exports = db;
module.exports.db = db;
module.exports.dbPath = dbPath;
module.exports.round2 = round2;
module.exports.getState = getState;
module.exports.getSaleById = getSaleById;
module.exports.getShopName = getShopName;
module.exports.setShopName = setShopName;
module.exports.close = close;