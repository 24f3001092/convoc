// =============================================
// CONVOC — Wishlist Routes
// routes/wishlist.js
// =============================================

const router = require('express').Router();
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

// All wishlist routes require login
router.use(authenticate);

// GET /api/wishlist — get user's wishlist
router.get('/', (req, res) => {
  try {
    const items = db.prepare(`
      SELECT w.id, w.added_at,
             p.id as product_id, p.name, p.slug, p.base_price, p.sale_price,
             c.name as category,
             (SELECT url FROM product_images WHERE product_id=p.id AND is_primary=1 LIMIT 1) as image
      FROM wishlists w
      JOIN products p ON w.product_id=p.id
      LEFT JOIN categories c ON p.category_id=c.id
      WHERE w.user_id=?
      ORDER BY w.added_at DESC
    `).all(req.user.id);

    res.json({ success: true, count: items.length, items });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// POST /api/wishlist — add to wishlist
router.post('/', (req, res) => {
  try {
    const { product_id } = req.body;
    if (!product_id) return res.status(400).json({ success: false, message: 'product_id required' });

    const product = db.prepare('SELECT id FROM products WHERE id=? AND is_active=1').get(product_id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    db.prepare('INSERT OR IGNORE INTO wishlists (user_id, product_id) VALUES (?, ?)').run(req.user.id, product_id);
    const count = db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id=?').get(req.user.id).c;
    res.json({ success: true, message: 'Added to wishlist ❤️', count });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// DELETE /api/wishlist/:productId — remove from wishlist
router.delete('/:productId', (req, res) => {
  try {
    db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?').run(req.user.id, req.params.productId);
    const count = db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id=?').get(req.user.id).c;
    res.json({ success: true, message: 'Removed from wishlist', count });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// DELETE /api/wishlist — clear all wishlist
router.delete('/', (req, res) => {
  db.prepare('DELETE FROM wishlists WHERE user_id=?').run(req.user.id);
  res.json({ success: true, message: 'Wishlist cleared' });
});

// POST /api/wishlist/move-to-cart/:productId
router.post('/move-to-cart/:productId', (req, res) => {
  try {
    const product = db.prepare('SELECT * FROM products WHERE id=? AND is_active=1').get(req.params.productId);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    // Remove from wishlist
    db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?').run(req.user.id, req.params.productId);

    // Add to cart
    let cart = db.prepare('SELECT * FROM carts WHERE user_id=?').get(req.user.id);
    if (!cart) {
      const r = db.prepare('INSERT INTO carts (user_id) VALUES (?)').run(req.user.id);
      cart = db.prepare('SELECT * FROM carts WHERE id=?').get(r.lastInsertRowid);
    }

    const qty = Math.max(1, product.moq || 25);
    const existing = db.prepare('SELECT * FROM cart_items WHERE cart_id=? AND product_id=?').get(cart.id, req.params.productId);
    if (existing) {
      db.prepare('UPDATE cart_items SET quantity=quantity+? WHERE id=?').run(qty, existing.id);
    } else {
      db.prepare('INSERT INTO cart_items (cart_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)').run(cart.id, req.params.productId, qty, product.base_price);
    }

    res.json({ success: true, message: 'Moved to cart successfully!' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

module.exports = router;
