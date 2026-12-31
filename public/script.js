/**
 * Dewan Computer - Frontend Connected to Node.js + Express REST API
 */

'use strict';

const SHOP_INFO = {
  name: 'Dewan Computer',
  brandRed: 'Dewan',
  brandBlue: 'Computer',
  address: 'Kacharigath Bazar, Dohar, Dhaka',
  phone: '01640809945',
  email: 'abirdewan0164080@gmail.com',
};

/* ==========================================================================
   1. DOM & FORMATTING UTILITIES
   ========================================================================== */
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const Utils = {
  currency: (amount) => 'Tk ' + Number(amount || 0).toLocaleString('en-US'),
  number: (num) => Number(num || 0).toLocaleString('en-US'),
  amount: (num) => {
    const val = Number(num || 0);
    return Number.isInteger(val) ? String(val) : val.toFixed(2);
  },
  escapeHtml: (str) =>
    String(str ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char])),
  formatDate: (isoString) =>
    new Date(isoString).toLocaleString('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  formatShortDate: (isoString) => {
    const d = new Date(isoString || Date.now());
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  },
  showToast: (message, ms = 2600) => {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(Utils._toastTimer);
    Utils._toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
  },
};

/**
 * Small modal that asks for an amount of money.
 * window.prompt() does not work in Electron, so this is used instead of prompt().
 * Resolves to a number (> 0) if confirmed, or null if cancelled / invalid.
 */
Utils.askAmount = function askAmount({ title, hint = '', defaultValue = '' }) {
  return new Promise((resolve) => {
    if (!document.getElementById('askStyle')) {
      const style = document.createElement('style');
      style.id = 'askStyle';
      style.textContent = `
        .ask-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:2000;padding:16px}
        .ask-box{background:var(--bg-surface,#fff);color:var(--text-primary,#111);border-radius:12px;padding:20px;width:min(92vw,380px);box-shadow:0 10px 40px rgba(0,0,0,.3)}
        .ask-box h3{margin:0 0 6px;font-size:1.05rem}
        .ask-box p{margin:0 0 12px;font-size:.9rem;opacity:.8}
        .ask-box input{width:100%;box-sizing:border-box;padding:10px 12px;font-size:1rem;border:1px solid #bbb;border-radius:8px;margin-bottom:14px}
        .ask-actions{display:flex;justify-content:flex-end;gap:8px}
      `;
      document.head.appendChild(style);
    }

    const overlay = document.createElement('div');
    overlay.className = 'ask-overlay';
    overlay.innerHTML = `
      <div class="ask-box" role="dialog" aria-modal="true">
        <h3>${Utils.escapeHtml(title)}</h3>
        <p>${Utils.escapeHtml(hint)}</p>
        <input type="number" min="0" step="any" inputmode="decimal" value="${Utils.escapeHtml(defaultValue)}">
        <div class="ask-actions">
          <button type="button" class="btn btn-secondary" data-act="cancel">Cancel</button>
          <button type="button" class="btn btn-primary" data-act="ok">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const input = overlay.querySelector('input');
    const close = (value) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve(value);
    };
    const submit = () => {
      const n = Number(input.value);
      close(Number.isFinite(n) && n > 0 ? n : null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
      else if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    };

    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(null);
    });
    overlay.querySelector('[data-act="ok"]').addEventListener('click', submit);
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));

    input.focus();
    input.select();
  });
};

/* ==========================================================================
   2. API CLIENT & APPLICATION STATE
   ========================================================================== */
const API = {
  async request(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      /* server did not return JSON */
    }
    if (!res.ok) {
      throw new Error((data && data.error) || 'Server request failed');
    }
    return data;
  },

  getState: () => API.request('/api/state'),
  updateShopName: (name) =>
    API.request('/api/shop', { method: 'PUT', body: JSON.stringify({ name }) }),
  backup: () => API.request('/api/backup', { method: 'POST' }),

  addProduct: (payload) =>
    API.request('/api/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateProduct: (id, payload) =>
    API.request(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProduct: (id) =>
    API.request(`/api/products/${id}`, { method: 'DELETE' }),

  createSale: (payload) =>
    API.request('/api/sales', { method: 'POST', body: JSON.stringify(payload) }),
  updateSale: (id, payload) =>
    API.request(`/api/sales/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSale: (id) =>
    API.request(`/api/sales/${id}`, { method: 'DELETE' }),

  collectDue: (id, amount) =>
    API.request(`/api/customers/${id}/collect-due`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),
  deleteCustomer: (id) =>
    API.request(`/api/customers/${id}`, { method: 'DELETE' }),
};

const Store = {
  db: {
    name: SHOP_INFO.name,
    products: [],
    sales: [],
    customers: [],
  },
  cart: [],
  editingSaleId: null,
  reportLimit: 100, // how many recent bills the Sales Report shows (older ones via "Show more")
  dueByCustomer: new Map(),
  boughtByCustomer: new Map(),

  // Per-customer totals are computed once per sync (not once per customer per render)
  rebuildIndexes() {
    const due = new Map();
    const bought = new Map();
    for (const sale of this.db.sales) {
      if (sale.cid === null || sale.cid === undefined) continue;
      due.set(sale.cid, (due.get(sale.cid) || 0) + (sale.total - sale.paid));
      bought.set(sale.cid, (bought.get(sale.cid) || 0) + sale.total);
    }
    this.dueByCustomer = due;
    this.boughtByCustomer = bought;
  },

  async sync() {
    try {
      const state = await API.getState();
      this.db = { ...this.db, ...state };
      this.rebuildIndexes();
      // The default name is set only when the database has no name at all
      if (!this.db.name) {
        this.db.name = SHOP_INFO.name;
        API.updateShopName(SHOP_INFO.name).catch(() => {});
      }
    } catch (err) {
      console.error('Failed to sync with backend:', err);
      Utils.showToast('Could not connect to the server!');
    }
  },

  getCustomerDue(customerId) {
    return this.dueByCustomer.get(customerId) || 0;
  },
};

/* ==========================================================================
   3. NAVIGATION & SHOP HEADER MODULE
   ========================================================================== */
const HeaderNav = {
  init() {
    $$('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });
  },

  switchTab(tabId) {
    $$('.nav-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.tab === tabId));
    });
    $$('.tab-section').forEach((section) => {
      section.classList.toggle('active', section.id === tabId);
    });
    App.renderAll();
  },
};

/* ==========================================================================
   4. BILLING & POS CART MODULE
   ========================================================================== */
const DEFAULT_CUSTOMER_HINT =
  'Type a saved customer name or phone number to auto-fill their details.';

const BillingModule = {
  init() {
    $('#cName').addEventListener('input', () => this.handleCustomerLookup('name'));
    $('#cPhone').addEventListener('input', () => this.handleCustomerLookup('phone'));

    $('#iName').addEventListener('input', () => this.handleProductInput());
    $('#iAdd').addEventListener('click', () => this.addItemToCart());

    ['#iName', '#iPrice', '#iQty'].forEach((selector) => {
      $(selector).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.addItemToCart();
        }
      });
    });

    ['#bDisc', '#bPaid'].forEach((selector) => {
      $(selector).addEventListener('input', () => this.renderCart());
    });

    $('#bClear').addEventListener('click', () => this.resetForm());
    $('#bCancelEdit').addEventListener('click', () => this.resetForm());
    $('#bSave').addEventListener('click', () => this.completeSale(false));
    $('#bSavePrint').addEventListener('click', () => this.completeSale(true));
  },

  loadSaleForEdit(sale) {
    if (!sale) return;

    Store.editingSaleId = sale.id;
    Store.cart = (sale.items || []).map((item) => ({
      pid: item.pid ?? null,
      name: item.name,
      price: Number(item.price || 0),
      buy: Number(item.buy || 0),
      qty: Number(item.qty || 1),
    }));

    const cust = sale.cust || {};
    $('#cName').value = cust.name || '';
    $('#cPhone').value = cust.phone || '';
    $('#cAddr').value = cust.addr || '';

    const knownCustomer =
      (sale.cid && Store.db.customers.find((c) => c.id === sale.cid)) ||
      Store.db.customers.find(
        (c) => (cust.phone && c.phone === cust.phone) || (cust.name && c.name === cust.name)
      );

    if (knownCustomer) {
      const due = Store.getCustomerDue(knownCustomer.id);
      $('#cStatusBadge').textContent = 'Existing customer';
      $('#cStatusBadge').className = 'badge badge-accent';
      $('#cInfo').textContent =
        due > 0
          ? `Saved customer. Current due: ${Utils.currency(due)}`
          : 'Saved customer. No current due.';
    } else {
      $('#cStatusBadge').textContent = 'New customer';
      $('#cStatusBadge').className = 'badge badge-neutral';
      $('#cInfo').textContent = DEFAULT_CUSTOMER_HINT;
    }

    $('#bDisc').value = Number(sale.disc || 0);
    $('#bPaid').value = Number(sale.paid || 0);

    this.render();
    Utils.showToast(`Bill #${sale.id} loaded for editing.`);
  },

  handleCustomerLookup(field) {
    const val = (field === 'name' ? $('#cName').value : $('#cPhone').value).trim();
    if (!val) {
      $('#cStatusBadge').textContent = 'New customer';
      $('#cStatusBadge').className = 'badge badge-neutral';
      return;
    }

    const match = Store.db.customers.find((c) =>
      field === 'name' ? c.name === val : c.phone === val
    );

    if (match) {
      this.fillCustomer(match);
    }
  },

  fillCustomer(customer) {
    $('#cName').value = customer.name || '';
    $('#cPhone').value = customer.phone || '';
    $('#cAddr').value = customer.addr || '';

    const due = Store.getCustomerDue(customer.id);
    const badge = $('#cStatusBadge');
    badge.textContent = 'Existing customer';
    badge.className = 'badge badge-accent';

    $('#cInfo').textContent =
      due > 0
        ? `Saved customer. Previous due: ${Utils.currency(due)}`
        : 'Saved customer. No previous due.';
  },

  handleProductInput() {
    const name = $('#iName').value.trim();
    const product = Store.db.products.find((p) => p.name === name);
    const hint = $('#iHint');

    if (product) {
      hint.textContent = `In stock: ${Utils.number(product.stock)}`;
      $('#iPrice').value = product.sell;
    } else if (name) {
      hint.textContent = 'Item not in stock list';
    } else {
      hint.textContent = '';
    }
  },

  addItemToCart() {
    const name = $('#iName').value.trim();
    const priceVal = $('#iPrice').value;
    const qtyVal = parseFloat($('#iQty').value);

    if (!name) {
      Utils.showToast('Please enter the item name.');
      $('#iName').focus();
      return;
    }
    if (priceVal === '' || isNaN(Number(priceVal))) {
      Utils.showToast('Please enter a valid price.');
      $('#iPrice').focus();
      return;
    }

    const stockProduct = Store.db.products.find((p) => p.name === name);
    Store.cart.push({
      pid: stockProduct ? stockProduct.id : null,
      name,
      price: Math.max(0, Number(priceVal)),
      buy: stockProduct ? stockProduct.buy : 0,
      qty: Math.max(0.01, qtyVal || 1),
    });

    $('#iName').value = '';
    $('#iPrice').value = '';
    $('#iQty').value = 1;
    $('#iHint').textContent = '';
    $('#iName').focus();

    this.renderCart();
  },

  updateCartItem(index, field, rawValue) {
    if (!Store.cart[index]) return;
    if (rawValue === '') {
      Store.cart[index][field] = field === 'qty' ? 1 : 0;
      this.renderCart();
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    if (field === 'qty') {
      Store.cart[index].qty = parsed > 0 ? parsed : 1;
    } else {
      Store.cart[index].price = Math.max(0, parsed);
    }
    this.renderCart();
  },

  removeCartItem(index) {
    Store.cart.splice(index, 1);
    this.renderCart();
  },

  calculateTotals() {
    const subtotal = Store.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const discount = Math.min(Math.max(0, Number($('#bDisc').value) || 0), subtotal);
    const total = subtotal - discount;
    const paidRaw = $('#bPaid').value;
    const paid = paidRaw === '' ? total : Math.max(0, Number(paidRaw));

    return { subtotal, discount, total, paid };
  },

  resetForm() {
    Store.editingSaleId = null;
    Store.cart = [];
    $('#bDisc').value = 0;
    $('#bPaid').value = '';
    $('#cName').value = '';
    $('#cPhone').value = '';
    $('#cAddr').value = '';
    $('#cStatusBadge').textContent = 'New customer';
    $('#cStatusBadge').className = 'badge badge-neutral';
    $('#cInfo').textContent = DEFAULT_CUSTOMER_HINT;
    this.render();
  },

  syncEditUi() {
    const isEditing = Store.editingSaleId !== null && Store.editingSaleId !== undefined;
    const banner = $('#editBillBanner');
    if (banner) {
      banner.hidden = !isEditing;
      if (isEditing) {
        $('#editBillTitle').textContent = `Bill #${Store.editingSaleId} is in edit mode`;
      }
    }

    $('#cartHeading').textContent = isEditing ? `Memo / Bill #${Store.editingSaleId} (Editing)` : 'Current Memo / Bill';
    $('#bSave').textContent = isEditing ? 'Update' : 'Save';
    $('#bSavePrint').innerHTML = isEditing
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>Update &amp; Print`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>Save &amp; Print`;
  },

  async completeSale(shouldPrint) {
    if (!Store.cart.length) {
      Utils.showToast('No items have been added to the bill yet!');
      return;
    }

    const totals = this.calculateTotals();
    const custName = $('#cName').value.trim();
    const custPhone = $('#cPhone').value.trim();
    const paidNow = Math.min(totals.paid, totals.total);

    // A due amount needs an identified customer, otherwise it can never be collected
    if (totals.total - paidNow > 0.005 && !custName && !custPhone) {
      Utils.showToast('To leave a due amount, enter the customer name or phone number.');
      $('#cName').focus();
      return;
    }

    const payload = {
      cust: {
        name: custName,
        phone: custPhone,
        addr: $('#cAddr').value.trim(),
      },
      items: Store.cart,
      disc: totals.discount,
      total: totals.total,
      paid: paidNow,
    };

    const editingId = Store.editingSaleId;

    try {
      const saleRecord =
        editingId !== null && editingId !== undefined
          ? await API.updateSale(editingId, payload)
          : await API.createSale(payload);

      await Store.sync();
      ReceiptModule.show(saleRecord);
      this.resetForm();
      App.renderAll();
      Utils.showToast(
        editingId !== null && editingId !== undefined
          ? `Bill #${saleRecord.id} updated successfully!`
          : 'Bill saved successfully!'
      );

      if (shouldPrint) {
        setTimeout(() => ReceiptModule.print(), 300);
      }
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    this.renderLists();
    this.renderCart();
  },

  // Autocomplete lists (customers / products): rebuilt only when the bill tab is shown
  renderLists() {
    $('#nameList').innerHTML = Store.db.customers
      .map((c) => `<option value="${Utils.escapeHtml(c.name)}" label="${Utils.escapeHtml(c.phone || '')}">`)
      .join('');
    $('#phoneList').innerHTML = Store.db.customers
      .filter((c) => c.phone)
      .map((c) => `<option value="${Utils.escapeHtml(c.phone)}" label="${Utils.escapeHtml(c.name)}">`)
      .join('');
    $('#prodList').innerHTML = Store.db.products
      .map(
        (p) =>
          `<option value="${Utils.escapeHtml(p.name)}" label="${Utils.currency(p.sell)} (Stock: ${Utils.number(p.stock)})">`
      )
      .join('');
  },

  // Cart + totals: cheap, rebuilt on every keystroke
  renderCart() {
    this.syncEditUi();

    $('#cartCount').textContent = `${Utils.number(Store.cart.length)} items`;

    const cartBody = $('#cartBody');
    if (!Store.cart.length) {
      cartBody.innerHTML =
        '<tr><td colspan="5" class="empty-state">No items in the bill yet. Enter an item name and price on the left to add it.</td></tr>';
    } else {
      cartBody.innerHTML = Store.cart
        .map(
          (item, idx) => `
        <tr>
          <td>
            <strong>${Utils.escapeHtml(item.name)}</strong>
            ${item.pid ? '' : '<span class="badge badge-warn" style="margin-left:6px">Not in stock list</span>'}
          </td>
          <td class="num">
            <input type="number" min="0" step="any" value="${item.price}"
              onchange="BillingModule.updateCartItem(${idx}, 'price', this.value)">
          </td>
          <td class="num">
            <input type="number" min="0.01" step="any" value="${item.qty}"
              onchange="BillingModule.updateCartItem(${idx}, 'qty', this.value)">
          </td>
          <td class="num"><strong>${Utils.currency(item.price * item.qty)}</strong></td>
          <td class="center">
            <button type="button" class="btn-danger-icon" onclick="BillingModule.removeCartItem(${idx})" title="Remove">✕</button>
          </td>
        </tr>`
        )
        .join('');
    }

    const { subtotal, discount, total, paid } = this.calculateTotals();
    const diff = total - paid;
    const isDue = diff > 0;

    $('#totals').innerHTML = `
      <div class="summary-row"><span>Subtotal</span><span>${Utils.currency(subtotal)}</span></div>
      <div class="summary-row"><span>Discount</span><span>− ${Utils.currency(discount)}</span></div>
      <div class="summary-row grand-total"><span>Total Payable</span><span>${Utils.currency(total)}</span></div>
      <div class="summary-row"><span>Cash Paid</span><span>${Utils.currency(paid)}</span></div>
      <div class="summary-row ${isDue ? 'text-due' : ''}">
        <span>${isDue ? 'Due' : 'Change'}</span>
        <span>${Utils.currency(Math.abs(diff))}</span>
      </div>
    `;
  },
};

/* ==========================================================================
   5. RECEIPT & PRINTING MODULE
   ========================================================================== */
const ReceiptModule = {
  init() {
    $('#bPrint').addEventListener('click', () => this.print());
    $('#bCloseReceipt').addEventListener('click', () => {
      $('#receiptPanel').hidden = true;
    });
  },

  show(sale) {
    const cust = sale.cust || {};
    const due = Math.max(0, Number(sale.total || 0) - Number(sale.paid || 0));
    const dueText = due < 0.005 ? '0' : Utils.amount(due);

    // Total = sum of all item amounts (before discount); sale.total is the amount after discount
    const itemsTotal = Math.round(
      sale.items.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0), 0) * 100
    ) / 100;
    const discount = Math.max(0, Number(sale.disc || 0));

    // Payment status stamp: PAID (nothing due), PARTIAL (some paid, some due), UNPAID (nothing paid)
    const status =
      due < 0.005
        ? { label: 'PAID', cls: 'paid' }
        : Number(sale.paid || 0) > 0.005
          ? { label: 'PARTIAL', cls: 'partial' }
          : { label: 'UNPAID', cls: 'unpaid' };

    const rowsHtml = sale.items
      .map(
        (item, idx) => `
      <tr class="item-row">
        <td class="col-sl">${idx + 1}</td>
        <td class="col-desc">${Utils.escapeHtml(item.name)}</td>
        <td class="col-qty">${Utils.amount(item.qty)}</td>
        <td class="col-rate">${Utils.amount(item.price)}</td>
        <td class="col-amt">${Utils.amount(item.price * item.qty)}</td>
      </tr>`
      )
      .join('');

    $('#receipt').innerHTML = `
      <div class="inv-header">
        <div class="inv-brand">
          <span class="brand-red">${Utils.escapeHtml(SHOP_INFO.brandRed)}</span>
          <span class="brand-blue">${Utils.escapeHtml(SHOP_INFO.brandBlue)}</span>
        </div>
        <div class="inv-date">Date: ${Utils.escapeHtml(Utils.formatShortDate(sale.date))}</div>
      </div>

      <div class="inv-meta">
        <div>${Utils.escapeHtml(SHOP_INFO.address)}</div>
        <div>Phone No: ${Utils.escapeHtml(SHOP_INFO.phone)}</div>
        <div>E-mail: ${Utils.escapeHtml(SHOP_INFO.email)}</div>
      </div>

      <div class="inv-bill-to-title">Billed to:</div>
      <div class="inv-customer-grid">
        <div class="inv-cust-left">
          <div>Name : ${Utils.escapeHtml(cust.name || '')}</div>
          <div>Address: ${Utils.escapeHtml(cust.addr || '')}</div>
        </div>
        <div class="inv-cust-right">
          <div>Phone No: ${Utils.escapeHtml(cust.phone || '')}</div>
        </div>
      </div>

      <table class="inv-table">
        <thead>
          <tr>
            <th class="col-sl">SL</th>
            <th class="col-desc">Item Description</th>
            <th class="col-qty">Quantity</th>
            <th class="col-rate">Rate</th>
            <th class="col-amt">Total Amount</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="inv-summary-row">
            <td colspan="3" rowspan="4" class="inv-blank-cell">
              <div class="inv-stamp inv-stamp-${status.cls}">${status.label}</div>
            </td>
            <td class="inv-summary-label">Total</td>
            <td class="inv-summary-val">${Utils.amount(itemsTotal)}</td>
          </tr>
          <tr class="inv-summary-row">
            <td class="inv-summary-label">Discount</td>
            <td class="inv-summary-val">${Utils.amount(discount)}</td>
          </tr>
          <tr class="inv-summary-row">
            <td class="inv-summary-label">Paid:</td>
            <td class="inv-summary-val">${Utils.amount(sale.paid)}</td>
          </tr>
          <tr class="inv-summary-row">
            <td class="inv-summary-label">Due</td>
            <td class="inv-summary-val">${dueText}</td>
          </tr>
        </tbody>
      </table>

      <div class="inv-sign-row">
        <div class="inv-sign-box">
          <div class="inv-sign-line"></div>
          <div class="inv-sign-text">Signature</div>
        </div>
      </div>

      <div class="inv-thank-you">May Allah reward you with goodness.</div>
    `;

    const panel = $('#receiptPanel');
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  print() {
    window.print(); // paper size (A4) is set in style.css via @page
  },
};

/* ==========================================================================
   6. CUSTOMERS MODULE
   ========================================================================== */
const CustomerModule = {
  selectForBilling(index) {
    HeaderNav.switchTab('bill');
    BillingModule.fillCustomer(Store.db.customers[index]);
  },

  async collectDue(index) {
    const customer = Store.db.customers[index];
    if (!customer) return;

    const totalDue = Store.getCustomerDue(customer.id);
    if (!(totalDue > 0)) {
      Utils.showToast('This customer has no due amount.');
      return;
    }

    // prompt() does not work in Electron, so a custom modal is used
    const amount = await Utils.askAmount({
      title: `Collect Due — ${customer.name || customer.phone || 'Customer'}`,
      hint: `Total due: ${Utils.currency(totalDue)}. How much was collected?`,
      defaultValue: String(Math.round(totalDue * 100) / 100),
    });

    if (!(amount > 0)) return;

    try {
      await API.collectDue(customer.id, amount);
      await Store.sync();
      App.renderAll();
      Utils.showToast('Due payment recorded successfully.');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  async deleteCustomer(index) {
    const customer = Store.db.customers[index];
    if (!confirm(`Remove "${customer.name}" from the list? (Past bill records will be kept.)`)) {
      return;
    }

    try {
      await API.deleteCustomer(customer.id);
      await Store.sync();
      App.renderAll();
      Utils.showToast('Customer removed from the list.');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    const tbody = $('#custBody');
    if (!Store.db.customers.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" class="empty-state">No customers saved yet. They will appear here when you create a bill with a customer name.</td></tr>';
      return;
    }

    tbody.innerHTML = Store.db.customers
      .map((cust, idx) => {
        const due = Store.getCustomerDue(cust.id);
        const totalBought = Store.boughtByCustomer.get(cust.id) || 0;

        return `
        <tr>
          <td><strong>${Utils.escapeHtml(cust.name || '—')}</strong></td>
          <td>${Utils.escapeHtml(cust.phone || '—')}</td>
          <td>${Utils.escapeHtml(cust.addr || '—')}</td>
          <td class="num">${Utils.currency(totalBought)}</td>
          <td class="num ${due > 0 ? 'text-due' : ''}">${Utils.currency(due)}</td>
          <td class="right" style="white-space:nowrap">
            <button type="button" class="btn btn-secondary btn-sm" onclick="CustomerModule.selectForBilling(${idx})">Create Bill</button>
            ${
              due > 0
                ? `<button type="button" class="btn btn-primary btn-sm" onclick="CustomerModule.collectDue(${idx})">Collect Due</button>`
                : ''
            }
            <button type="button" class="btn-danger-icon" onclick="CustomerModule.deleteCustomer(${idx})" title="Delete">✕</button>
          </td>
        </tr>`;
      })
      .join('');
  },
};

/* ==========================================================================
   7. INVENTORY & STOCK MODULE
   ========================================================================== */
const InventoryModule = {
  init() {
    $('#pAdd').addEventListener('click', () => this.addProduct());
  },

  async addProduct() {
    const name = $('#pName').value.trim();
    if (!name) {
      Utils.showToast('Enter the product name.');
      $('#pName').focus();
      return;
    }

    try {
      await API.addProduct({
        name,
        buy: Number($('#pBuy').value) || 0,
        sell: Number($('#pSell').value) || 0,
        stock: Number($('#pStock').value) || 0, // decimal stock (e.g. 2.5 kg) is kept as is
      });

      ['#pName', '#pBuy', '#pSell', '#pStock'].forEach((sel) => ($(sel).value = ''));
      await Store.sync();
      App.renderAll();
      Utils.showToast('New product added to stock.');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  async updateProduct(index, field, value) {
    const product = Store.db.products[index];
    try {
      await API.updateProduct(product.id, { [field]: Math.max(0, Number(value) || 0) });
      await Store.sync();
      this.render();
      Utils.showToast('Updated');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  async deleteProduct(index) {
    const product = Store.db.products[index];
    if (!confirm(`Delete product "${product.name}" from the list?`)) return;

    try {
      await API.deleteProduct(product.id);
      await Store.sync();
      App.renderAll();
      Utils.showToast('Product deleted.');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    $('#totalProdBadge').textContent = `${Utils.number(Store.db.products.length)} products`;
    const tbody = $('#stockBody');

    if (!Store.db.products.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="empty-state">No products added yet. Add a new product above.</td></tr>';
      return;
    }

    tbody.innerHTML = Store.db.products
      .map(
        (prod, idx) => `
        <tr>
          <td><strong>${Utils.escapeHtml(prod.name)}</strong></td>
          <td class="num">
            <input type="number" min="0" step="any" value="${prod.buy}"
              onchange="InventoryModule.updateProduct(${idx}, 'buy', this.value)">
          </td>
          <td class="num">
            <input type="number" min="0" step="any" value="${prod.sell}"
              onchange="InventoryModule.updateProduct(${idx}, 'sell', this.value)">
          </td>
          <td class="num">
            <input type="number" min="0" step="any" value="${prod.stock}" class="${prod.stock <= 5 ? 'input-low' : ''}"
              onchange="InventoryModule.updateProduct(${idx}, 'stock', this.value)">
          </td>
          <td class="right">
            <button type="button" class="btn-danger-icon" onclick="InventoryModule.deleteProduct(${idx})" title="Delete">✕</button>
          </td>
        </tr>`
      )
      .join('');
  },
};

/* ==========================================================================
   8. SALES REPORT MODULE
   ========================================================================== */
const ReportModule = {
  reprintSale(index) {
    HeaderNav.switchTab('bill');
    ReceiptModule.show(Store.db.sales[index]);
  },

  editSale(index) {
    const sale = Store.db.sales[index];
    if (!sale) return;
    HeaderNav.switchTab('bill');
    BillingModule.loadSaleForEdit(sale);
  },

  async deleteSale(index) {
    const sale = Store.db.sales[index];
    if (!sale) return;

    const custName = (sale.cust && (sale.cust.name || sale.cust.phone)) || 'Walk-in customer';
    if (!confirm(`Delete bill #${sale.id} (${custName}, ${Utils.currency(sale.total)})? Totals and stock will be adjusted automatically.`)) {
      return;
    }

    try {
      await API.deleteSale(sale.id);
      if (Store.editingSaleId === sale.id) {
        BillingModule.resetForm();
      }
      await Store.sync();
      App.renderAll();
      Utils.showToast(`Bill #${sale.id} deleted and totals updated.`);
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    const todayStr = new Date().toDateString();
    const todaySales = Store.db.sales.filter(
      (sale) => new Date(sale.date).toDateString() === todayStr
    );

    const sumBy = (arr, fn) => arr.reduce((acc, item) => acc + fn(item), 0);
    const calcProfit = (arr) =>
      sumBy(
        arr,
        (sale) =>
          sale.items.reduce((sum, item) => sum + (item.price - item.buy) * item.qty, 0) -
          sale.disc
      );

    const kpis = [
      { label: "Today's Total Sales", value: Utils.currency(sumBy(todaySales, (s) => s.total)), cls: '' },
      { label: "Today's Net Profit", value: Utils.currency(calcProfit(todaySales)), cls: 'kpi-profit' },
      { label: 'Total Sales (All Time)', value: Utils.currency(sumBy(Store.db.sales, (s) => s.total)), cls: '' },
      { label: 'Total Due', value: Utils.currency(sumBy(Store.db.sales, (s) => s.total - s.paid)), cls: 'kpi-due' },
    ];

    $('#stats').innerHTML = kpis
      .map(
        (k) => `
      <div class="kpi-card ${k.cls}">
        <span class="kpi-label">${k.label}</span>
        <div class="kpi-value">${k.value}</div>
      </div>`
      )
      .join('');

    const tbody = $('#salesBody');
    if (!Store.db.sales.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No sales recorded yet.</td></tr>';
      return;
    }

    const visibleSales = Store.db.sales.slice(0, Store.reportLimit);
    const remaining = Store.db.sales.length - visibleSales.length;
    const moreRow =
      remaining > 0
        ? `<tr><td colspan="5" class="center"><button type="button" class="btn btn-secondary btn-sm" onclick="ReportModule.showMore()">Show more (${Utils.number(remaining)} older bills)</button></td></tr>`
        : '';

    tbody.innerHTML = visibleSales
      .map((sale, idx) => {
        const due = sale.total - sale.paid;
        const custLabel = (sale.cust && (sale.cust.name || sale.cust.phone)) || 'Walk-in customer';
        return `
        <tr>
          <td>${Utils.formatDate(sale.date)}</td>
          <td><strong>${Utils.escapeHtml(custLabel)}</strong></td>
          <td class="num"><strong>${Utils.currency(sale.total)}</strong></td>
          <td class="num ${due > 0 ? 'text-due' : ''}">${Utils.currency(due)}</td>
          <td class="right" style="white-space:nowrap">
            <button type="button" class="btn btn-secondary btn-sm" onclick="ReportModule.reprintSale(${idx})">Receipt</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="ReportModule.editSale(${idx})">Edit</button>
            <button type="button" class="btn-danger-icon" onclick="ReportModule.deleteSale(${idx})" title="Delete bill">✕</button>
          </td>
        </tr>`;
      })
      .join('') + moreRow;
  },

  showMore() {
    Store.reportLimit += 100;
    this.render();
  },
};

/* ==========================================================================
   9. BACKUP MODULE
   ========================================================================== */
const BackupModule = {
  init() {
    const header = $('.app-header') || $('header');
    if (!header) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'bBackup';
    btn.className = 'btn btn-secondary btn-sm';
    btn.textContent = 'Backup';
    btn.title = 'Saves a copy of your data in the backups folder next to shop.db';
    btn.addEventListener('click', () => this.run(btn));
    header.appendChild(btn);
  },

  async run(btn) {
    btn.disabled = true;
    try {
      const result = await API.backup();
      Utils.showToast(`Backup created in: ${result.dir}`, 7000);
    } catch (err) {
      Utils.showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  },
};

/* ==========================================================================
   10. APPLICATION BOOTSTRAP
   ========================================================================== */
const App = {
  async init() {
    await Store.sync();
    HeaderNav.init();
    BillingModule.init();
    ReceiptModule.init();
    InventoryModule.init();
    BackupModule.init();
    this.renderAll();
  },

  // Only the tab that is on screen is rendered; switchTab() renders the others when opened
  renderAll() {
    const active = document.querySelector('.tab-section.active');
    const id = active ? active.id : 'bill';
    if (id === 'cust') CustomerModule.render();
    else if (id === 'stock') InventoryModule.render();
    else if (id === 'report') ReportModule.render();
    else BillingModule.render();
  },
};

window.BillingModule = BillingModule;
window.CustomerModule = CustomerModule;
window.InventoryModule = InventoryModule;
window.ReportModule = ReportModule;

App.init();