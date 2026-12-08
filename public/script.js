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
  currency: (amount) => '৳ ' + Number(amount || 0).toLocaleString('bn-BD'),
  number: (num) => Number(num || 0).toLocaleString('bn-BD'),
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
    new Date(isoString).toLocaleString('bn-BD', {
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
  showToast: (message) => {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(Utils._toastTimer);
    Utils._toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  },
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
      /* সার্ভার JSON দেয়নি */
    }
    if (!res.ok) {
      throw new Error((data && data.error) || 'সার্ভার অনুরোধ ব্যর্থ হয়েছে');
    }
    return data;
  },

  getState: () => API.request('/api/state'),
  updateShopName: (name) =>
    API.request('/api/shop', { method: 'PUT', body: JSON.stringify({ name }) }),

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

  async sync() {
    try {
      const state = await API.getState();
      this.db = { ...this.db, ...state };
      if (!this.db.name || this.db.name !== SHOP_INFO.name) {
        this.db.name = SHOP_INFO.name;
        API.updateShopName(SHOP_INFO.name).catch(() => {});
      }
    } catch (err) {
      console.error('Failed to sync with backend:', err);
      Utils.showToast('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে!');
    }
  },

  getCustomerDue(customerId) {
    return this.db.sales
      .filter((sale) => sale.cid === customerId)
      .reduce((sum, sale) => sum + (sale.total - sale.paid), 0);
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
      $(selector).addEventListener('input', () => this.render());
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
      $('#cStatusBadge').textContent = 'পুরাতন ক্রেতা';
      $('#cStatusBadge').className = 'badge badge-accent';
      $('#cInfo').textContent =
        due > 0
          ? `সংরক্ষিত ক্রেতা। বর্তমান বকেয়া রয়েছে: ${Utils.currency(due)}`
          : 'সংরক্ষিত ক্রেতা। বর্তমান কোনো বকেয়া নেই।';
    } else {
      $('#cStatusBadge').textContent = 'নতুন ক্রেতা';
      $('#cStatusBadge').className = 'badge badge-neutral';
      $('#cInfo').textContent = 'আগের ক্রেতার নাম বা মোবাইল লিখলে বাকি তথ্য স্বয়ংক্রিয়ভাবে চলে আসবে।';
    }

    $('#bDisc').value = Number(sale.disc || 0);
    $('#bPaid').value = Number(sale.paid || 0);

    this.render();
    Utils.showToast(`বিল #${sale.id} এডিটের জন্য লোড হয়েছে।`);
  },

  handleCustomerLookup(field) {
    const val = (field === 'name' ? $('#cName').value : $('#cPhone').value).trim();
    if (!val) {
      $('#cStatusBadge').textContent = 'নতুন ক্রেতা';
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
    badge.textContent = 'পুরাতন ক্রেতা';
    badge.className = 'badge badge-accent';

    $('#cInfo').textContent =
      due > 0
        ? `সংরক্ষিত ক্রেতা। পূর্বের বকেয়া রয়েছে: ${Utils.currency(due)}`
        : 'সংরক্ষিত ক্রেতা। পূর্বের কোনো বকেয়া নেই।';
  },

  handleProductInput() {
    const name = $('#iName').value.trim();
    const product = Store.db.products.find((p) => p.name === name);
    const hint = $('#iHint');

    if (product) {
      hint.textContent = `স্টকে মজুদ: ${Utils.number(product.stock)} টি`;
      $('#iPrice').value = product.sell;
    } else if (name) {
      hint.textContent = 'স্টকের বাইরের পণ্য';
    } else {
      hint.textContent = '';
    }
  },

  addItemToCart() {
    const name = $('#iName').value.trim();
    const priceVal = $('#iPrice').value;
    const qtyVal = parseFloat($('#iQty').value);

    if (!name) {
      Utils.showToast('অনুগ্রহ করে পণ্যের নাম লিখুন।');
      $('#iName').focus();
      return;
    }
    if (priceVal === '' || isNaN(Number(priceVal))) {
      Utils.showToast('পণ্যের সঠিক দাম লিখুন।');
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

    this.render();
  },

  updateCartItem(index, field, rawValue) {
    if (!Store.cart[index]) return;
    if (rawValue === '') {
      Store.cart[index][field] = field === 'qty' ? 1 : 0;
      this.render();
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    if (field === 'qty') {
      Store.cart[index].qty = parsed > 0 ? parsed : 1;
    } else {
      Store.cart[index].price = Math.max(0, parsed);
    }
    this.render();
  },

  removeCartItem(index) {
    Store.cart.splice(index, 1);
    this.render();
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
    $('#cStatusBadge').textContent = 'নতুন ক্রেতা';
    $('#cStatusBadge').className = 'badge badge-neutral';
    $('#cInfo').textContent = 'আগের ক্রেতার নাম বা মোবাইল লিখলে বাকি তথ্য স্বয়ংক্রিয়ভাবে চলে আসবে।';
    this.render();
  },

  syncEditUi() {
    const isEditing = Store.editingSaleId !== null && Store.editingSaleId !== undefined;
    const banner = $('#editBillBanner');
    if (banner) {
      banner.hidden = !isEditing;
      if (isEditing) {
        $('#editBillTitle').textContent = `বিল #${Store.editingSaleId} এডিট মোডে আছে`;
      }
    }

    $('#cartHeading').textContent = isEditing ? `মেমো / বিল #${Store.editingSaleId} (এডিট)` : 'বর্তমান মেমো / বিল';
    $('#bSave').textContent = isEditing ? 'আপডেট করুন' : 'সংরক্ষণ';
    $('#bSavePrint').innerHTML = isEditing
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>আপডেট ও প্রিন্ট`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>সংরক্ষণ ও প্রিন্ট`;
  },

  async completeSale(shouldPrint) {
    if (!Store.cart.length) {
      Utils.showToast('বিলে এখনো কোনো পণ্য যোগ করা হয়নি!');
      return;
    }

    const totals = this.calculateTotals();
    const payload = {
      cust: {
        name: $('#cName').value.trim(),
        phone: $('#cPhone').value.trim(),
        addr: $('#cAddr').value.trim(),
      },
      items: Store.cart,
      disc: totals.discount,
      total: totals.total,
      paid: Math.min(totals.paid, totals.total),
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
          ? `বিল #${saleRecord.id} সফলভাবে আপডেট হয়েছে!`
          : 'বিল সার্ভারে সংরক্ষিত হয়েছে!'
      );

      if (shouldPrint) {
        setTimeout(() => ReceiptModule.print(), 300);
      }
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    this.syncEditUi();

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
          `<option value="${Utils.escapeHtml(p.name)}" label="${Utils.currency(p.sell)} (স্টক: ${Utils.number(p.stock)})">`
      )
      .join('');

    $('#cartCount').textContent = `${Utils.number(Store.cart.length)} টি পণ্য`;

    const cartBody = $('#cartBody');
    if (!Store.cart.length) {
      cartBody.innerHTML =
        '<tr><td colspan="5" class="empty-state">বিলে এখনো কোনো পণ্য নেই। বাম পাশ থেকে পণ্যের নাম ও দাম লিখে যোগ করুন।</td></tr>';
    } else {
      cartBody.innerHTML = Store.cart
        .map(
          (item, idx) => `
          <tr>
            <td>
              <strong>${Utils.escapeHtml(item.name)}</strong>
              ${item.pid ? '' : '<span class="badge badge-warn" style="margin-left:6px">স্টকের বাইরে</span>'}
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
              <button type="button" class="btn-danger-icon" onclick="BillingModule.removeCartItem(${idx})" title="সরান">✕</button>
            </td>
          </tr>`
        )
        .join('');
    }

    const { subtotal, discount, total, paid } = this.calculateTotals();
    const diff = total - paid;
    const isDue = diff > 0;

    $('#totals').innerHTML = `
      <div class="summary-row"><span>মোট মূল্য</span><span>${Utils.currency(subtotal)}</span></div>
      <div class="summary-row"><span>ছাড় (ডিসকাউন্ট)</span><span>− ${Utils.currency(discount)}</span></div>
      <div class="summary-row grand-total"><span>সর্বমোট প্রদেয়</span><span>${Utils.currency(total)}</span></div>
      <div class="summary-row"><span>নগদ জমা</span><span>${Utils.currency(paid)}</span></div>
      <div class="summary-row ${isDue ? 'text-due' : ''}">
        <span>${isDue ? 'বকেয়া (বাকি)' : 'ফেরত (চেঞ্জ)'}</span>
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
    const dueText = due === 0 ? '000' : Utils.amount(due);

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

      <div class="inv-bill-to-title">Built in to:</div>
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
            <td colspan="3" rowspan="3" class="inv-blank-cell"></td>
            <td class="inv-summary-label">Total</td>
            <td class="inv-summary-val">${Utils.amount(sale.total)}</td>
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

      <div class="inv-thank-you">Thank You</div>
    `;

    const panel = $('#receiptPanel');
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  print() {
    let pageStyle = $('#pageStyle');
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'pageStyle';
      document.head.appendChild(pageStyle);
    }

    pageStyle.textContent =
      $('#pSize').value === '80'
        ? '@page{size:80mm auto;margin:3mm}@media print{#receipt{width:74mm!important;max-width:74mm!important;padding:8px!important;font-size:11px}}'
        : '@page{size:A4;margin:12mm}@media print{#receipt{width:100%!important;max-width:none!important;padding:10px!important}}';

    window.print();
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
    const totalDue = Store.getCustomerDue(customer.id);
    const input = prompt(`কত টাকা বকেয়া আদায় হলো? (মোট বাকি: ${Utils.currency(totalDue)})`);
    const amount = Number(input);

    if (!(amount > 0)) return;

    try {
      await API.collectDue(customer.id, amount);
      await Store.sync();
      App.renderAll();
      Utils.showToast('বকেয়া টাকা সফলভাবে সমন্বয় করা হয়েছে।');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  async deleteCustomer(index) {
    const customer = Store.db.customers[index];
    if (!confirm(`"${customer.name}"-কে তালিকা থেকে মুছে ফেলবেন? (আগের বিলের হিসাব সংরক্ষিত থাকবে)`)) {
      return;
    }

    try {
      await API.deleteCustomer(customer.id);
      await Store.sync();
      App.renderAll();
      Utils.showToast('ক্রেতা তালিকা থেকে মুছে ফেলা হয়েছে।');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    const tbody = $('#custBody');
    if (!Store.db.customers.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" class="empty-state">এখনো কোনো ক্রেতা সংরক্ষিত নেই। ক্রেতার নাম দিয়ে বিল তৈরি করলে এখানে জমা হবে।</td></tr>';
      return;
    }

    tbody.innerHTML = Store.db.customers
      .map((cust, idx) => {
        const due = Store.getCustomerDue(cust.id);
        const totalBought = Store.db.sales
          .filter((s) => s.cid === cust.id)
          .reduce((sum, s) => sum + s.total, 0);

        return `
          <tr>
            <td><strong>${Utils.escapeHtml(cust.name || '—')}</strong></td>
            <td>${Utils.escapeHtml(cust.phone || '—')}</td>
            <td>${Utils.escapeHtml(cust.addr || '—')}</td>
            <td class="num">${Utils.currency(totalBought)}</td>
            <td class="num ${due > 0 ? 'text-due' : ''}">${Utils.currency(due)}</td>
            <td class="right" style="white-space:nowrap">
              <button type="button" class="btn btn-secondary btn-sm" onclick="CustomerModule.selectForBilling(${idx})">বিল করুন</button>
              ${
                due > 0
                  ? `<button type="button" class="btn btn-primary btn-sm" onclick="CustomerModule.collectDue(${idx})">বাকি আদায়</button>`
                  : ''
              }
              <button type="button" class="btn-danger-icon" onclick="CustomerModule.deleteCustomer(${idx})" title="মুছুন">✕</button>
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
      Utils.showToast('পণ্যের নাম লিখুন।');
      $('#pName').focus();
      return;
    }

    try {
      await API.addProduct({
        name,
        buy: Number($('#pBuy').value) || 0,
        sell: Number($('#pSell').value) || 0,
        stock: parseInt($('#pStock').value, 10) || 0,
      });

      ['#pName', '#pBuy', '#pSell', '#pStock'].forEach((sel) => ($(sel).value = ''));
      await Store.sync();
      App.renderAll();
      Utils.showToast('নতুন পণ্য স্টকে যোগ করা হয়েছে।');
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
      Utils.showToast('তথ্য আপডেট হয়েছে');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  async deleteProduct(index) {
    const product = Store.db.products[index];
    if (!confirm(`"${product.name}" পণ্যটি তালিকা থেকে মুছে ফেলবেন?`)) return;

    try {
      await API.deleteProduct(product.id);
      await Store.sync();
      App.renderAll();
      Utils.showToast('পণ্যটি মুছে ফেলা হয়েছে।');
    } catch (err) {
      Utils.showToast(err.message);
    }
  },

  render() {
    $('#totalProdBadge').textContent = `${Utils.number(Store.db.products.length)} টি পণ্য`;
    const tbody = $('#stockBody');

    if (!Store.db.products.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="empty-state">এখনো কোনো পণ্য যোগ করা হয়নি। উপর থেকে নতুন পণ্য যোগ করুন।</td></tr>';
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
              <input type="number" min="0" value="${prod.stock}" class="${prod.stock <= 5 ? 'input-low' : ''}"
                onchange="InventoryModule.updateProduct(${idx}, 'stock', this.value)">
            </td>
            <td class="right">
              <button type="button" class="btn-danger-icon" onclick="InventoryModule.deleteProduct(${idx})" title="মুছুন">✕</button>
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

    const custName = (sale.cust && (sale.cust.name || sale.cust.phone)) || 'সাধারণ ক্রেতা';
    if (!confirm(`বিল #${sale.id} (${custName}, ${Utils.currency(sale.total)}) মুছে ফেলবেন? মোট হিসাব ও স্টক স্বয়ংক্রিয়ভাবে ঠিক হয়ে যাবে।`)) {
      return;
    }

    try {
      await API.deleteSale(sale.id);
      if (Store.editingSaleId === sale.id) {
        BillingModule.resetForm();
      }
      await Store.sync();
      App.renderAll();
      Utils.showToast(`বিল #${sale.id} মুছে ফেলা হয়েছে এবং হিসাব আপডেট হয়েছে।`);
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
      { label: 'আজকের মোট বিক্রি', value: Utils.currency(sumBy(todaySales, (s) => s.total)), cls: '' },
      { label: 'আজকের নিট লাভ', value: Utils.currency(calcProfit(todaySales)), cls: 'kpi-profit' },
      { label: 'সর্বমোট বিক্রি', value: Utils.currency(sumBy(Store.db.sales, (s) => s.total)), cls: '' },
      { label: 'মোট বকেয়া (বাকি)', value: Utils.currency(sumBy(Store.db.sales, (s) => s.total - s.paid)), cls: 'kpi-due' },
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
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">এখনো কোনো বিক্রয়ের হিসাব নেই।</td></tr>';
      return;
    }

    tbody.innerHTML = Store.db.sales
      .map((sale, idx) => {
        const due = sale.total - sale.paid;
        const custLabel = (sale.cust && (sale.cust.name || sale.cust.phone)) || 'সাধারণ ক্রেতা';
        return `
          <tr>
            <td>${Utils.formatDate(sale.date)}</td>
            <td><strong>${Utils.escapeHtml(custLabel)}</strong></td>
            <td class="num"><strong>${Utils.currency(sale.total)}</strong></td>
            <td class="num ${due > 0 ? 'text-due' : ''}">${Utils.currency(due)}</td>
            <td class="right" style="white-space:nowrap">
              <button type="button" class="btn btn-secondary btn-sm" onclick="ReportModule.reprintSale(${idx})">রসিদ</button>
              <button type="button" class="btn btn-primary btn-sm" onclick="ReportModule.editSale(${idx})">এডিট</button>
              <button type="button" class="btn-danger-icon" onclick="ReportModule.deleteSale(${idx})" title="বিল মুছুন">✕</button>
            </td>
          </tr>`;
      })
      .join('');
  },
};

/* ==========================================================================
 9. APPLICATION BOOTSTRAP
 ========================================================================== */
const App = {
  async init() {
    await Store.sync();
    HeaderNav.init();
    BillingModule.init();
    ReceiptModule.init();
    InventoryModule.init();
    this.renderAll();
  },

  renderAll() {
    BillingModule.render();
    CustomerModule.render();
    InventoryModule.render();
    ReportModule.render();
  },
};

window.BillingModule = BillingModule;
window.CustomerModule = CustomerModule;
window.InventoryModule = InventoryModule;
window.ReportModule = ReportModule;

App.init();