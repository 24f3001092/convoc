// =============================================
// CONVOC — Orders & Payment Routes
// routes/orders.js
// =============================================

const router = require('express').Router();
const { db } = require('../database/db');
const { authenticate, optionalAuth } = require('../middleware/auth');
const crypto = require('crypto');

const { generateOrderNumber } = require('../utils/helpers');
const { sendOrderConfirmation } = require('../utils/email');

let Razorpay;
try {
  Razorpay = require('razorpay');
} catch (e) {
  console.warn('⚠️  Razorpay not installed. Payment features disabled.');
}

const razorpay = (Razorpay && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  ? new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    })
  : null;

// GET /api/orders/payment-config
router.get('/payment-config', (req, res) => {
  const configured = Boolean(razorpay && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  res.json({
    success: true,
    razorpay_enabled: configured,
    razorpay_key_id: configured ? process.env.RAZORPAY_KEY_ID : null,
    methods: configured ? ['razorpay', 'corporate_invoice', 'cod'] : ['corporate_invoice', 'cod'],
  });
});

// ─── Helper: Calculate order totals ──────────
function calculateTotals(items, couponCode, isExpress) {
  const subtotal = Math.round(items.reduce((s, i) => s + i.unit_price * i.quantity, 0) * 100) / 100;

  let discount = 0;
  let coupon = null;
  if (couponCode) {
    coupon = db.prepare(`
      SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1
      AND (expires_at IS NULL OR expires_at = '' OR expires_at > datetime('now'))
      AND (usage_limit IS NULL OR used_count < usage_limit)
    `).get(couponCode);
    if (!coupon) throw Object.assign(new Error('Invalid or expired coupon code'), { status: 400 });
    if (subtotal < (coupon.min_order || 0)) {
      throw Object.assign(new Error(`Minimum order of ₹${coupon.min_order} required for ${coupon.code}`), { status: 400 });
    }
    if (coupon.type === 'percent') discount = (subtotal * coupon.value) / 100;
    else if (coupon.type === 'flat') discount = Math.min(coupon.value, subtotal);
    if (coupon.max_discount) discount = Math.min(discount, coupon.max_discount);
    discount = Math.round(discount * 100) / 100;
  }

  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  const freeShipQty = parseInt(db.prepare("SELECT value FROM settings WHERE key = 'free_shipping_above'").get()?.value || '100');
  const stdShip = parseFloat(db.prepare("SELECT value FROM settings WHERE key = 'standard_shipping_charge'").get()?.value || '150');
  const expressCharge = parseFloat(db.prepare("SELECT value FROM settings WHERE key = 'express_charge'").get()?.value || '500');
  const shipping = coupon?.type === 'free_ship' ? 0 : (isExpress ? expressCharge : (totalQty >= freeShipQty ? 0 : stdShip));
  const afterDiscount = Math.max(0, subtotal - discount);
  const gstPercent = parseFloat(db.prepare("SELECT value FROM settings WHERE key = 'gst_percent'").get()?.value || '5');
  const gst = Math.round(afterDiscount * gstPercent) / 100;
  const total = Math.round((afterDiscount + shipping + gst) * 100) / 100;

  return { subtotal, discount, shipping, gst, gstPercent, total };
}

// ─── CREATE ORDER ─────────────────────────────
// POST /api/orders
router.post('/', optionalAuth, async (req, res) => {
  try {
    const {
      items, // [{product_id, variant_id, quantity, print_option_id}]
      shipping_address,
      coupon_code,
      payment_method = 'razorpay',
      is_express = false,
      notes
    } = req.body;

    if (!items?.length)
      return res.status(400).json({ success: false, message: 'No items in order' });

    if (!shipping_address?.name || !shipping_address?.phone || !shipping_address?.line1)
      return res.status(400).json({ success: false, message: 'Shipping address required' });

    // Validate and price items
    const orderedItems = items.map(item => {
      const product = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(item.product_id);
      if (!product) throw new Error(`Product ${item.product_id} not found`);

      const bulkPrice = db.prepare(`
        SELECT price FROM bulk_pricing
        WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
        ORDER BY min_qty DESC LIMIT 1
      `).get(item.product_id, item.quantity, item.quantity);

      const printOption = item.print_option_id
        ? db.prepare('SELECT * FROM print_options WHERE id = ?').get(item.print_option_id)
        : null;

      const unitPrice = (bulkPrice?.price || product.base_price) + (printOption?.price_per_unit || 0);
      const variant = item.variant_id ? db.prepare('SELECT * FROM product_variants WHERE id = ?').get(item.variant_id) : null;

      return {
        product_id: product.id,
        variant_id: item.variant_id || null,
        product_name: product.name,
        color: variant?.color_name || null,
        size: variant?.size || null,
        quantity: item.quantity,
        unit_price: unitPrice,
        print_option: printOption?.name || null,
        print_price: printOption?.price_per_unit || 0,
        total_price: unitPrice * item.quantity,
      };
    });

    const totals = calculateTotals(orderedItems, coupon_code, is_express);
    const orderNumber = generateOrderNumber();

    const orderResult = db.prepare(`
      INSERT INTO orders (
        order_number, user_id, guest_email, guest_phone,
        subtotal, discount, coupon_code, shipping_charge,
        gst_amount, gst_percent, total,
        payment_method,
        shipping_name, shipping_phone, shipping_address,
        shipping_city, shipping_state, shipping_pincode,
        is_express, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderNumber,
      req.user?.id || null,
      !req.user ? (shipping_address.email || null) : null,
      !req.user ? shipping_address.phone : null,
      totals.subtotal, totals.discount, coupon_code || null,
      totals.shipping, totals.gst, totals.gstPercent, totals.total,
      payment_method,
      shipping_address.name, shipping_address.phone,
      `${shipping_address.line1}${shipping_address.line2 ? ', ' + shipping_address.line2 : ''}`,
      shipping_address.city, shipping_address.state, shipping_address.pincode,
      is_express ? 1 : 0, notes || null
    );

    const orderId = orderResult.lastInsertRowid;

    // Insert order items
    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, variant_id, product_name, color, size, quantity, unit_price, print_option, print_price, total_price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    orderedItems.forEach(item => {
      insertItem.run(orderId, item.product_id, item.variant_id, item.product_name, item.color, item.size, item.quantity, item.unit_price, item.print_option, item.print_price, item.total_price);
    });

    // Order timeline
    db.prepare(`INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'pending', 'Order placed successfully')`).run(orderId);

    // Update coupon usage
    if (coupon_code) {
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = UPPER(?)').run(coupon_code);
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);

    // Create Razorpay payment order if method is razorpay
    let razorpayOrder = null;
    if (payment_method === 'razorpay' && razorpay) {
      razorpayOrder = await razorpay.orders.create({
        amount: Math.round(totals.total * 100), // paise
        currency: 'INR',
        receipt: orderNumber,
        notes: { order_id: orderId, order_number: orderNumber }
      });
      db.prepare('UPDATE orders SET razorpay_order_id = ? WHERE id = ?').run(razorpayOrder.id, orderId);
    }

    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      order: { ...order, items: orderedItems },
      razorpay_order: razorpayOrder,
      totals
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create order', error: err.message });
  }
});

// ─── VERIFY PAYMENT ───────────────────────────
// POST /api/orders/:id/verify-payment
router.post('/:id/verify-payment', optionalAuth, (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature)
      return res.status(400).json({ success: false, message: 'Incomplete payment verification payload' });
    if (!process.env.RAZORPAY_KEY_SECRET)
      return res.status(500).json({ success: false, message: 'Razorpay secret not configured' });

    const existingOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!existingOrder) return res.status(404).json({ success: false, message: 'Order not found' });
    if (existingOrder.razorpay_order_id !== razorpay_order_id)
      return res.status(400).json({ success: false, message: 'Razorpay order ID mismatch' });
    if (existingOrder.payment_status === 'paid')
      return res.json({ success: true, message: 'Payment already verified', order: existingOrder });

    const expectedSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expectedSig.length !== String(razorpay_signature).length ||
        !crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(String(razorpay_signature)))) {
      return res.status(400).json({ success: false, message: 'Payment verification failed' });
    }

    db.prepare(`
      UPDATE orders SET
        payment_status = 'paid', status = 'confirmed',
        razorpay_payment_id = ?, razorpay_signature = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(razorpay_payment_id, razorpay_signature, req.params.id);

    db.prepare(`INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'confirmed', 'Payment received. Order confirmed.')`).run(req.params.id);

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    res.json({ success: true, message: 'Payment verified! Order confirmed.', order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Verification failed', error: err.message });
  }
});

// ─── GET USER ORDERS ─────────────────────────
// GET /api/orders (user's own orders)
router.get('/', authenticate, (req, res) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = 'user_id = ?';
    let params = [req.user.id];
    if (status) { where += ' AND status = ?'; params.push(status); }

    const total = db.prepare(`SELECT COUNT(*) as c FROM orders WHERE ${where}`).get(...params).c;
    const orders = db.prepare(`
      SELECT o.*,
        (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as item_count
      FROM orders o
      WHERE ${where}
      ORDER BY o.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    res.json({ success: true, orders, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── GET SINGLE ORDER ─────────────────────────
// GET /api/orders/:orderNumber
router.get('/:orderNumber', optionalAuth, (req, res) => {
  try {
    const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.orderNumber);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    // Check ownership or verified guest contact
    const isAdminUser = req.user && ['admin', 'manager'].includes(req.user.role);
    const isOwner = req.user && order.user_id && order.user_id === req.user.id;
    const verifyContact = (req.query.contact || '').trim().toLowerCase();
    const matchesGuest = verifyContact && (
      (order.guest_email && order.guest_email.toLowerCase() === verifyContact) ||
      (order.shipping_phone && order.shipping_phone.replace(/\s+/g, '') === verifyContact.replace(/\s+/g, ''))
    );
    if (!isAdminUser && !isOwner && !matchesGuest)
      return res.status(403).json({ success: false, message: 'Please sign in or provide order phone/email to view order details' });

    order.items = db.prepare(`
      SELECT oi.*,
        (SELECT url FROM product_images WHERE product_id = oi.product_id AND is_primary = 1 LIMIT 1) as image
      FROM order_items oi WHERE oi.order_id = ?
    `).all(order.id);

    order.timeline = db.prepare('SELECT * FROM order_timeline WHERE order_id = ? ORDER BY created_at ASC').all(order.id);

    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── CANCEL ORDER ─────────────────────────────
// POST /api/orders/:id/cancel
router.post('/:id/cancel', authenticate, (req, res) => {
  try {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (order.user_id !== req.user.id) return res.status(403).json({ success: false, message: 'Access denied' });

    const cancellableStatuses = ['pending', 'confirmed', 'processing'];
    if (!cancellableStatuses.includes(order.status))
      return res.status(400).json({ success: false, message: `Cannot cancel order in '${order.status}' status` });

    db.prepare("UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    db.prepare("INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'cancelled', 'Order cancelled by customer')").run(req.params.id);

    res.json({ success: true, message: 'Order cancelled successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── ADMIN: UPDATE ORDER STATUS ───────────────
// PUT /api/orders/:id/status
router.put('/:id/status', authenticate, (req, res) => {
  try {
    const { authenticate: _, isAdmin } = require('../middleware/auth');
    const { status, tracking_id, courier_name, message } = req.body;

    if (!['admin', 'manager'].includes(req.user.role))
      return res.status(403).json({ success: false, message: 'Admin required' });

    db.prepare(`
      UPDATE orders SET status = ?,
        tracking_id = COALESCE(?, tracking_id),
        courier_name = COALESCE(?, courier_name),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(status, tracking_id || null, courier_name || null, req.params.id);

    db.prepare('INSERT INTO order_timeline (order_id, status, message) VALUES (?, ?, ?)')
      .run(req.params.id, status, message || `Order status updated to ${status}`);

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    res.json({ success: true, message: 'Order status updated', order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── ADMIN: GET ALL ORDERS ────────────────────
// GET /api/orders/admin/all
router.get('/admin/all', authenticate, (req, res) => {
  try {
    if (!['admin', 'manager'].includes(req.user.role))
      return res.status(403).json({ success: false, message: 'Admin required' });

    const { page = 1, limit = 20, status, search } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = [];
    let params = [];
    if (status) { where.push('o.status = ?'); params.push(status); }
    if (search) { where.push('(o.order_number LIKE ? OR o.shipping_name LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const total = db.prepare(`SELECT COUNT(*) as c FROM orders o ${whereStr}`).get(...params).c;
    const orders = db.prepare(`
      SELECT o.*, u.name as user_name, u.email as user_email,
        (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as item_count
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      ${whereStr}
      ORDER BY o.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    // Dashboard stats
    const stats = db.prepare(`
      SELECT
        COUNT(*) as total_orders,
        SUM(CASE WHEN status = 'delivered' THEN total ELSE 0 END) as revenue,
        COUNT(CASE WHEN DATE(created_at) = DATE('now') THEN 1 END) as today_orders,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending_orders
      FROM orders
    `).get();

    res.json({ success: true, orders, stats, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

module.exports = router;
