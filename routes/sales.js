'use strict';

const express = require('express');
const router = express.Router();

const db = require('../database');

const EPS = 0.005;

const finiteNonNegative = (value) =>
  Number.isFinite(Number(value)) && Number(value) >= 0;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseSaleId(rawId) {
  const num = Number(rawId);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function hasCustomerInfo(cust) {
  const name = String((cust && cust.name) || '').trim();
  const phone = String((cust && cust.phone) || '').trim();
  return Boolean(name || phone);
}

function resolveCustomerId(tx, cust) {
  const cleanCust = {
    name: String((cust && cust.name) || '').trim(),
    phone: String((cust && cust.phone) || '').trim(),
    addr: String((cust && cust.addr) || '').trim(),
  };

  if (!cleanCust.name && !cleanCust.phone && !cleanCust.addr) {
    return { customerId: null, cleanCust };
  }

  let existing = null;
  if (cleanCust.phone) {
    existing = tx
      .prepare('SELECT id, name, phone, addr FROM customers WHERE phone = ?')
      .get(cleanCust.phone);
  }
  if (!existing && cleanCust.name) {
    existing = tx
      .prepare('SELECT id, name, phone, addr FROM customers WHERE name = ?')
      .get(cleanCust.name);
  }

  if (existing) {
    const nextName = cleanCust.name || existing.name;
    const nextPhone = cleanCust.phone || existing.phone;
    const nextAddr = cleanCust.addr || existing.addr;
    tx.prepare('UPDATE customers SET name = ?, phone = ?, addr = ? WHERE id = ?').run(
      nextName,
      nextPhone,
      nextAddr,
      existing.id
    );
    return {
      customerId: existing.id,
      cleanCust: { name: nextName, phone: nextPhone, addr: nextAddr },
    };
  }

  const info = tx
    .prepare('INSERT INTO customers (name, phone, addr) VALUES (?, ?, ?)')
    .run(cleanCust.name, cleanCust.phone, cleanCust.addr);

  return { customerId: Number(info.lastInsertRowid), cleanCust };
}

// allowedMissingPids: when editing a bill, products that were deleted later.
// Those lines are kept as non-stock items (pid = null) so old bills can still be edited.
function validateAndNormalizeItems(tx, items, allowedMissingPids = new Set()) {
  const normalizedItems = [];
  const requestedStock = new Map();

  for (const item of items) {
    const name = String((item && item.name) || '').trim();
    const qty = Number(item && item.qty);
    const price = Number(item && item.price);
    const buy = Number((item && item.buy) || 0);

    if (
      !name ||
      !Number.isFinite(qty) ||
      qty <= 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(buy) ||
      buy < 0
    ) {
      return { error: 'Enter a valid item name, price and quantity.' };
    }

    let product = null;
    if (item.pid !== null && item.pid !== undefined && item.pid !== '') {
      const pid = Number(item.pid);
      product = tx
        .prepare('SELECT id, name, buy, sell, stock FROM products WHERE id = ?')
        .get(pid);

      if (!product && !allowedMissingPids.has(pid)) {
        return { error: `Product not found in stock: ${name}` };
      }

      if (product) {
        const key = String(product.id);
        requestedStock.set(key, db.round2((requestedStock.get(key) || 0) + qty));
      }
    }

    normalizedItems.push({
      pid: product ? product.id : null,
      name,
      price: db.round2(price),
      buy: product ? db.round2(product.buy) : db.round2(buy),
      qty: db.round2(qty),
    });
  }

  return { normalizedItems, requestedStock };
}

// Validates the request body and returns clean data
function parsePayload(body) {
  const { cust, items, disc = 0, paid } = body || {};

  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, 'The bill has no items.');
  }

  const paidVal = paid === undefined || paid === null || paid === '' ? null : Number(paid);
  if (!finiteNonNegative(disc) || (paidVal !== null && (!Number.isFinite(paidVal) || paidVal < 0))) {
    throw httpError(400, 'Discount and paid amount must be valid numbers.');
  }

  return { cust, items, disc, paidVal };
}

function computeAmounts(normalizedItems, disc, paidVal, cust) {
  const subtotal = db.round2(
    normalizedItems.reduce((sum, item) => sum + item.price * item.qty, 0)
  );
  const discount = db.round2(disc);

  if (discount > subtotal) {
    throw httpError(400, 'Discount cannot exceed the subtotal.');
  }

  const saleTotal = db.round2(subtotal - discount);
  const salePaid = paidVal === null ? saleTotal : db.round2(paidVal);

  if (salePaid > saleTotal) {
    throw httpError(400, 'Paid amount cannot exceed the bill total.');
  }

  // A due amount needs an identified customer, otherwise it can never be collected
  if (saleTotal - salePaid > EPS && !hasCustomerInfo(cust)) {
    throw httpError(400, 'Customer name or phone number is required when the bill has a due amount.');
  }

  return { discount, saleTotal, salePaid };
}

function insertSaleItems(saleId, normalizedItems) {
  const insertItem = db.prepare(
    `INSERT INTO sale_items (sale_id, pid, name, price, buy, qty)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const item of normalizedItems) {
    insertItem.run(saleId, item.pid, item.name, item.price, item.buy, item.qty);
  }
}

// Get all sales
router.get('/', (req, res) => {
  res.json(db.getState().sales);
});

// Create new sale
router.post('/', (req, res) => {
  try {
    const { cust, items, disc, paidVal } = parsePayload(req.body);

    const saleRecord = db.transaction(() => {
      const check = validateAndNormalizeItems(db, items);
      if (check.error) throw httpError(400, check.error);

      const { normalizedItems, requestedStock } = check;
      const { discount, saleTotal, salePaid } = computeAmounts(normalizedItems, disc, paidVal, cust);

      for (const [idStr, reqQty] of requestedStock) {
        const product = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(Number(idStr));
        if (!product || Number(product.stock) < reqQty - 1e-9) {
          throw httpError(
            400,
            `Not enough stock for ${product ? product.name : 'product'}. Current stock: ${product ? product.stock : 0}`
          );
        }
      }

      for (const [idStr, reqQty] of requestedStock) {
        db.prepare('UPDATE products SET stock = ROUND(stock - ?, 2) WHERE id = ?').run(reqQty, Number(idStr));
      }

      const { customerId, cleanCust } = resolveCustomerId(db, cust);
      const saleDate = new Date().toISOString();

      const saleInfo = db
        .prepare(
          `INSERT INTO sales (date, cid, cust_name, cust_phone, cust_addr, disc, total, paid)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          saleDate,
          customerId,
          cleanCust.name,
          cleanCust.phone,
          cleanCust.addr,
          discount,
          saleTotal,
          salePaid
        );

      const saleId = Number(saleInfo.lastInsertRowid);
      insertSaleItems(saleId, normalizedItems);

      return db.getSaleById(saleId);
    })();

    res.status(201).json(saleRecord);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not save the bill.' });
  }
});

// Update existing sale
router.put('/:id', (req, res) => {
  const saleId = parseSaleId(req.params.id);
  if (!saleId) {
    return res.status(400).json({ error: 'Invalid bill ID.' });
  }

  try {
    const { cust, items, disc, paidVal } = parsePayload(req.body);

    const updatedSale = db.transaction(() => {
      const existingSale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
      if (!existingSale) throw httpError(404, 'Bill not found.');

      const oldItems = db.prepare('SELECT pid, qty FROM sale_items WHERE sale_id = ?').all(saleId);
      const restoredStock = new Map();
      const oldPids = new Set();
      for (const oldItem of oldItems) {
        if (oldItem.pid !== null && oldItem.pid !== undefined) {
          const key = String(oldItem.pid);
          oldPids.add(Number(oldItem.pid));
          restoredStock.set(key, db.round2((restoredStock.get(key) || 0) + Number(oldItem.qty || 0)));
        }
      }

      const check = validateAndNormalizeItems(db, items, oldPids);
      if (check.error) throw httpError(400, check.error);

      const { normalizedItems, requestedStock } = check;
      const { discount, saleTotal, salePaid } = computeAmounts(normalizedItems, disc, paidVal, cust);

      const allProductIds = new Set([...restoredStock.keys(), ...requestedStock.keys()]);
      for (const idStr of allProductIds) {
        const product = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(Number(idStr));
        const availableAfterRestore = product
          ? db.round2(Number(product.stock) + (restoredStock.get(idStr) || 0))
          : 0;
        const needed = requestedStock.get(idStr) || 0;

        if (needed > availableAfterRestore + 1e-9) {
          throw httpError(
            400,
            `Not enough stock for ${product ? product.name : 'product'}. Available stock: ${availableAfterRestore}`
          );
        }
      }

      for (const idStr of allProductIds) {
        const netDelta = db.round2((requestedStock.get(idStr) || 0) - (restoredStock.get(idStr) || 0));
        if (netDelta !== 0) {
          db.prepare('UPDATE products SET stock = ROUND(stock - ?, 2) WHERE id = ?').run(netDelta, Number(idStr));
        }
      }

      const { customerId, cleanCust } = resolveCustomerId(db, cust);

      db.prepare(
        `UPDATE sales
         SET cid = ?, cust_name = ?, cust_phone = ?, cust_addr = ?, disc = ?, total = ?, paid = ?
         WHERE id = ?`
      ).run(
        customerId,
        cleanCust.name,
        cleanCust.phone,
        cleanCust.addr,
        discount,
        saleTotal,
        salePaid,
        saleId
      );

      db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(saleId);
      insertSaleItems(saleId, normalizedItems);

      return db.getSaleById(saleId);
    })();

    res.json(updatedSale);
  } catch (err) {
    if (err.status === 400 || err.status === 404) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not update the bill.' });
  }
});

// Delete sale & restore product stock
router.delete('/:id', (req, res) => {
  const saleId = parseSaleId(req.params.id);
  if (!saleId) {
    return res.status(400).json({ error: 'Invalid bill ID.' });
  }

  try {
    const deleted = db.transaction(() => {
      const existingSale = db.prepare('SELECT id FROM sales WHERE id = ?').get(saleId);
      if (!existingSale) return false;

      const oldItems = db.prepare('SELECT pid, qty FROM sale_items WHERE sale_id = ?').all(saleId);
      for (const item of oldItems) {
        if (item.pid !== null && item.pid !== undefined) {
          db.prepare('UPDATE products SET stock = ROUND(stock + ?, 2) WHERE id = ?').run(
            Number(item.qty || 0),
            Number(item.pid)
          );
        }
      }

      db.prepare('DELETE FROM sales WHERE id = ?').run(saleId);
      return true;
    })();

    if (!deleted) {
      return res.status(404).json({ error: 'Bill not found.' });
    }

    res.json({ deleted: true, id: saleId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete the bill.' });
  }
});

module.exports = router;