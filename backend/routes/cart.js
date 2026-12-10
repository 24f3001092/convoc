// =============================================
// CONVOC — Cart Routes
// routes/cart.js
// =============================================

const router = require('express').Router();
const { db } = require('../database/db');
const { authenticate, optionalAuth } = require('../middleware/auth');

// Helper: get or create cart
function getOrCreateCart(userId, sessionId) {
  let cart;
  if (userId) {
    cart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(userId);
    if (!cart) {
      const r = db.prepare('INSERT INTO carts (user_id) VALUES (?)').run(userId);
      cart = db.prepare('SELECT * FROM carts WHERE id = ?').get(r.lastInsertRowid);
    }
  } else {
    cart = db.prepare('SELECT * FROM carts WHERE session_id = ?').get(sessionId);
    if (!cart) {
      const r = db.prepare('INSERT INTO carts (session_id) VALUES (?)').run(sessionId);
      cart = db.prepare('SELECT * FROM carts WHERE id = ?').get(r.lastInsertRowid);
    }
  }
  return cart;
}

// Helper: get cart with items
function getCartWithItems(cartId) {
  const items = db.prepare(`
    SELECT ci.*, p.name, p.slug, p.base_price,
           v.color_name, v.color_hex, v.size,
           po.name as print_name,
           (SELECT url FROM product_images WHERE product_id = p.id AND is_primary = 1 LIMIT 1) as image
    FROM cart_items ci
    JOIN products p ON ci.product_id = p.id
    LEFT JOIN product_variants v ON ci.variant_id = v.id
    LEFT JOIN print_options po ON ci.print_option_id = po.id
    WHERE ci.cart_id = ?
  `).all(cartId);

  const subtotal = items.reduce((sum, i) => sum + (i.unit_price * i.quantity), 0);
  return { items, subtotal, item_count: items.reduce((s, i) => s + i.quantity, 0) };
}

// ─── GET CART ─────────────────────────────────
// GET /api/cart
router.get('/', optionalAuth, (req, res) => {
  try {
    const sessionId = req.headers['x-session-id'] || 'guest';
    const cart = getOrCreateCart(req.user?.id, sessionId);
    const data = getCartWithItems(cart.id);
    res.json({ success: true, cart_id: cart.id, ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── ADD TO CART ──────────────────────────────
// POST /api/cart/add
router.post('/add', optionalAuth, (req, res) => {
  try {
    const { product_id, variant_id, quantity = 1, print_option_id, print_text, print_logo_url, custom_note } = req.body;

    if (!product_id) return res.status(400).json({ success: false, message: 'product_id required' });

    const product = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(product_id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    const sessionId = req.headers['x-session-id'] || 'guest';
    const cart = getOrCreateCart(req.user?.id, sessionId);

    // Get bulk price for quantity
    const bulkPrice = db.prepare(`
      SELECT price FROM bulk_pricing
      WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
      ORDER BY min_qty DESC LIMIT 1
    `).get(product_id, quantity, quantity);

    const unitPrice = bulkPrice ? bulkPrice.price : product.base_price;
    const printPrice = print_option_id
      ? (db.prepare('SELECT price_per_unit FROM print_options WHERE id = ?').get(print_option_id)?.price_per_unit || 0)
      : 0;

    // Check if same item already in cart
    const existing = db.prepare(`
      SELECT id, quantity FROM cart_items
      WHERE cart_id = ? AND product_id = ? AND (variant_id IS ? OR variant_id = ?)
    `).get(cart.id, product_id, variant_id || null, variant_id || null);

    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = quantity + ?, unit_price = ? WHERE id = ?')
        .run(quantity, unitPrice + printPrice, existing.id);
    } else {
      db.prepare(`
        INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, print_option_id, print_text, print_logo_url, custom_note, unit_price)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(cart.id, product_id, variant_id || null, quantity, print_option_id || null, print_text || null, print_logo_url || null, custom_note || null, unitPrice + printPrice);
    }

    // Update cart timestamp
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);

    const data = getCartWithItems(cart.id);
    res.json({ success: true, message: 'Added to cart', ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── UPDATE CART ITEM ────────────────────────
// PUT /api/cart/item/:id
router.put('/item/:id', optionalAuth, (req, res) => {
  try {
    const { quantity } = req.body;
    if (!quantity || quantity < 1)
      return res.status(400).json({ success: false, message: 'Quantity must be at least 1' });

    const item = db.prepare('SELECT * FROM cart_items WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });

    const sessionId = req.headers['x-session-id'] || 'guest';
    const callerCart = getOrCreateCart(req.user?.id, sessionId);
    if (item.cart_id !== callerCart.id) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    // Recalculate bulk price + print price
    const bulkPrice = db.prepare(`
      SELECT price FROM bulk_pricing
      WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
      ORDER BY min_qty DESC LIMIT 1
    `).get(item.product_id, quantity, quantity);

    const product = db.prepare('SELECT base_price FROM products WHERE id = ?').get(item.product_id);
    const printPrice = item.print_option_id
      ? (db.prepare('SELECT price_per_unit FROM print_options WHERE id = ?').get(item.print_option_id)?.price_per_unit || 0)
      : 0;
    const unitPrice = (bulkPrice ? bulkPrice.price : product.base_price) + printPrice;

    db.prepare('UPDATE cart_items SET quantity = ?, unit_price = ? WHERE id = ?').run(quantity, unitPrice, req.params.id);

    const cart = db.prepare('SELECT * FROM carts WHERE id = ?').get(item.cart_id);
    const data = getCartWithItems(cart.id);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── REMOVE CART ITEM ────────────────────────
// DELETE /api/cart/item/:id
router.delete('/item/:id', optionalAuth, (req, res) => {
  try {
    const item = db.prepare('SELECT * FROM cart_items WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });

    const sessionId = req.headers['x-session-id'] || 'guest';
    const callerCart = getOrCreateCart(req.user?.id, sessionId);
    if (item.cart_id !== callerCart.id) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    db.prepare('DELETE FROM cart_items WHERE id = ?').run(req.params.id);
    const data = getCartWithItems(item.cart_id);
    res.json({ success: true, message: 'Item removed', ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── CLEAR CART ───────────────────────────────
// DELETE /api/cart
router.delete('/', optionalAuth, (req, res) => {
  try {
    const sessionId = req.headers['x-session-id'] || 'guest';
    const cart = getOrCreateCart(req.user?.id, sessionId);
    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
    res.json({ success: true, message: 'Cart cleared', items: [], subtotal: 0, item_count: 0 });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── APPLY COUPON ─────────────────────────────
// POST /api/cart/coupon
router.post('/coupon', optionalAuth, (req, res) => {
  try {
    const { code } = req.body;
    const coupon = db.prepare(`
      SELECT * FROM coupons
      WHERE UPPER(code) = UPPER(?) AND is_active = 1
      AND (expires_at IS NULL OR expires_at > datetime('now'))
      AND (usage_limit IS NULL OR used_count < usage_limit)
    `).get(code);

    if (!coupon)
      return res.status(404).json({ success: false, message: 'Invalid or expired coupon code' });

    const sessionId = req.headers['x-session-id'] || 'guest';
    const cart = getOrCreateCart(req.user?.id, sessionId);
    const { subtotal } = getCartWithItems(cart.id);

    if (subtotal < coupon.min_order)
      return res.status(400).json({ success: false, message: `Minimum order of ₹${coupon.min_order} required for this coupon` });

    let discount = 0;
    if (coupon.type === 'percent') {
      discount = (subtotal * coupon.value) / 100;
      if (coupon.max_discount) discount = Math.min(discount, coupon.max_discount);
    } else if (coupon.type === 'flat') {
      discount = coupon.value;
    }

    res.json({
      success: true,
      message: `Coupon applied! You save ₹${discount.toFixed(2)}`,
      coupon: { code: coupon.code, type: coupon.type, value: coupon.value, discount }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

module.exports = router;


// =============================================
// CONVOC — Orders Routes
// routes/orders.js
// =============================================
// NOTE: Export this separately in your app
// This is combined in one file for convenience
