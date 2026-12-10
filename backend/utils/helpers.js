// =============================================
// CONVOC — Shared Helpers
// utils/helpers.js
// =============================================

// ── ORDER NUMBER ─────────────────────────────
function generateOrderNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  const rand = Math.floor(Math.random() * 90000) + 10000;
  return `CVOC-${ymd}-${rand}`;
}

// ── INVOICE NUMBER ────────────────────────────
function generateInvoiceNumber() {
  const d = new Date();
  const yr = d.getFullYear().toString().slice(-2);
  const mo = String(d.getMonth()+1).padStart(2,'0');
  const rand = Math.floor(Math.random() * 9000) + 1000;
  return `INV/${yr}-${parseInt(yr)+1}/${mo}/${rand}`;
}

// ── SLUGIFY ───────────────────────────────────
function slugify(text) {
  return text.toString().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

// ── FORMAT CURRENCY ───────────────────────────
function formatINR(amount) {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

// ── BULK PRICE LOOKUP ─────────────────────────
function getBulkPrice(db, productId, quantity) {
  const pricing = db.prepare(`
    SELECT price FROM bulk_pricing
    WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
    ORDER BY min_qty DESC LIMIT 1
  `).get(productId, quantity, quantity);
  return pricing?.price || null;
}

// ── CALCULATE ORDER TOTALS ────────────────────
function calcOrderTotals(db, items, couponCode, isExpress) {
  const subtotal = items.reduce((s, i) => s + i.unit_price * i.quantity, 0);

  let discount = 0;
  let couponType = null;
  if (couponCode) {
    const c = db.prepare(`
      SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1
      AND (expires_at IS NULL OR expires_at > datetime('now'))
      AND (usage_limit IS NULL OR used_count < usage_limit)
    `).get(couponCode);
    if (c) {
      couponType = c.type;
      if (c.type === 'percent') {
        discount = (subtotal * c.value) / 100;
        if (c.max_discount) discount = Math.min(discount, c.max_discount);
      } else if (c.type === 'flat') {
        discount = Math.min(c.value, subtotal);
      }
    }
  }

  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  const freeShipThreshold = parseInt(db.prepare("SELECT value FROM settings WHERE key='free_shipping_above'").get()?.value || '100');
  const expressCharge = parseInt(db.prepare("SELECT value FROM settings WHERE key='express_charge'").get()?.value || '500');
  const gstPercent = parseFloat(db.prepare("SELECT value FROM settings WHERE key='gst_percent'").get()?.value || '5');

  const isFreeShip = couponType === 'free_ship' || totalQty >= freeShipThreshold;
  const shipping = isExpress ? expressCharge : (isFreeShip ? 0 : 150);
  const afterDiscount = Math.max(0, subtotal - discount);
  const gst = Math.round(afterDiscount * gstPercent) / 100;
  const total = Math.round((afterDiscount + shipping + gst) * 100) / 100;

  return { subtotal, discount, shipping, gst, gstPercent, total };
}

// ── VALIDATE EMAIL ────────────────────────────
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ── VALIDATE PHONE (India) ────────────────────
function isValidPhone(phone) {
  return /^(\+91)?[6-9]\d{9}$/.test(phone.replace(/\s/g,''));
}

// ── VALIDATE GST (India) ──────────────────────
function isValidGST(gst) {
  return /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}[Z]{1}[A-Z\d]{1}$/.test(gst);
}

// ── PAGINATE HELPER ───────────────────────────
function paginate(page, limit) {
  const p = Math.max(1, parseInt(page) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit) || 20));
  return { page: p, limit: l, offset: (p - 1) * l };
}

// ── SANITIZE STRING ───────────────────────────
function sanitize(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/[<>'"]/g, '').trim();
}

module.exports = {
  generateOrderNumber,
  generateInvoiceNumber,
  slugify,
  formatINR,
  getBulkPrice,
  calcOrderTotals,
  isValidEmail,
  isValidPhone,
  isValidGST,
  paginate,
  sanitize,
};
