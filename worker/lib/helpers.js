// =============================================
// CONVOC Worker — Shared Business Logic & Validators
// =============================================

export function generateOrderNumber() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rand = Math.floor(10000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000));
  return `CVOC-${ymd}-${rand}`;
}

export function generateInvoiceNumber() {
  const d = new Date();
  const yr = d.getUTCFullYear().toString().slice(-2);
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const rand = Math.floor(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
  return `INV/${yr}-${parseInt(yr, 10) + 1}/${mo}/${rand}`;
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPhone(phone) {
  if (typeof phone !== 'string') return false;
  const cleaned = phone.replace(/[\s\-()]/g, '');
  return /^(\+91)?[6-9]\d{9}$/.test(cleaned) || /^\+\d{8,15}$/.test(cleaned);
}

export function isValidGST(gst) {
  return typeof gst === 'string' && /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/.test(gst.trim().toUpperCase());
}

export function cleanText(str, maxLen = 2000) {
  if (str === null || str === undefined) return null;
  return String(str).trim().slice(0, maxLen);
}

export function isSafeUrl(url, allowHash = true) {
  if (!url) return true;
  const s = String(url).trim();
  if (!s) return true;
  if (allowHash && s.startsWith('#')) return true;
  if (s.startsWith('/') && !s.startsWith('//')) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function paginate(pageRaw, limitRaw, maxLimit = 100) {
  const page = Math.max(1, parseInt(pageRaw, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(limitRaw, 10) || 20));
  return { page, limit, offset: (page - 1) * limit };
}

export async function getBulkPrice(db, productId, quantity) {
  const row = await db
    .prepare(
      `SELECT price FROM bulk_pricing
       WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
       ORDER BY min_qty DESC LIMIT 1`
    )
    .bind(productId, quantity, quantity)
    .first();
  return row ? Number(row.price) : null;
}

export async function getSettingsMap(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of results || []) map[r.key] = r.value;
  return map;
}

export async function validateCoupon(db, couponCode, subtotal) {
  if (!couponCode) return { coupon: null, discount: 0, error: null };
  const coupon = await db
    .prepare(
      `SELECT * FROM coupons
       WHERE UPPER(code) = UPPER(?) AND is_active = 1
         AND (expires_at IS NULL OR expires_at = '' OR expires_at > datetime('now'))
         AND (usage_limit IS NULL OR used_count < usage_limit)`
    )
    .bind(String(couponCode).trim())
    .first();

  if (!coupon) {
    return { coupon: null, discount: 0, error: 'Invalid or expired coupon code' };
  }
  if (subtotal < Number(coupon.min_order || 0)) {
    return {
      coupon: null,
      discount: 0,
      error: `Minimum order of ₹${coupon.min_order} required for ${coupon.code}`,
    };
  }

  let discount = 0;
  if (coupon.type === 'percent') {
    discount = (subtotal * Number(coupon.value)) / 100;
    if (coupon.max_discount) discount = Math.min(discount, Number(coupon.max_discount));
  } else if (coupon.type === 'flat') {
    discount = Math.min(Number(coupon.value), subtotal);
  }
  discount = Math.round(discount * 100) / 100;

  return { coupon, discount, error: null };
}

export async function calcOrderTotals(db, items, couponCode, isExpress) {
  const subtotal = Math.round(
    items.reduce((sum, i) => sum + Number(i.unit_price) * Number(i.quantity), 0) * 100
  ) / 100;

  const { coupon, discount, error: couponError } = await validateCoupon(db, couponCode, subtotal);
  if (couponCode && couponError) {
    throw Object.assign(new Error(couponError), { status: 400 });
  }

  const settings = await getSettingsMap(db);
  const freeShipQty = parseInt(settings.free_shipping_above || '100', 10);
  const standardShipping = parseFloat(settings.standard_shipping_charge || '150');
  const expressCharge = parseFloat(settings.express_charge || '500');
  const gstPercent = parseFloat(settings.gst_percent || '5');

  const totalQty = items.reduce((s, i) => s + Number(i.quantity), 0);
  const isFreeShip = coupon?.type === 'free_ship' || totalQty >= freeShipQty;
  const shipping = isExpress ? expressCharge : isFreeShip ? 0 : standardShipping;
  const afterDiscount = Math.max(0, subtotal - discount);
  const gst = Math.round(afterDiscount * gstPercent) / 100;
  const total = Math.round((afterDiscount + shipping + gst) * 100) / 100;

  return { subtotal, discount, shipping, gst, gstPercent, total, appliedCoupon: coupon?.code || null };
}

export async function logAudit(db, { userId = null, action, tableName = null, recordId = null, oldValues = null, newValues = null, ip = null }) {
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs (user_id, action, table_name, record_id, old_values, new_values, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        userId,
        action,
        tableName,
        recordId,
        oldValues ? JSON.stringify(oldValues) : null,
        newValues ? JSON.stringify(newValues) : null,
        ip
      )
      .run();
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}
