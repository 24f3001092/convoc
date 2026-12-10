// =============================================
// CONVOC — Admin Routes
// routes/admin.js
// All routes require admin/manager role
// =============================================

const router = require('express').Router();
const { db } = require('../database/db');
const { authenticate, isAdmin } = require('../middleware/auth');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

// Apply auth + admin check to ALL admin routes
router.use(authenticate, isAdmin);

// =============================================
// DASHBOARD
// =============================================

// GET /api/admin/dashboard
router.get('/dashboard', (req, res) => {
  try {
    const today = "DATE('now')";
    const thisMonth = "strftime('%Y-%m', 'now')";

    const overview = {
      total_revenue:    db.prepare("SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid'").get().v,
      today_revenue:    db.prepare(`SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid' AND DATE(created_at)=DATE('now')`).get().v,
      month_revenue:    db.prepare(`SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid' AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now')`).get().v,
      total_orders:     db.prepare("SELECT COUNT(*) as v FROM orders").get().v,
      today_orders:     db.prepare("SELECT COUNT(*) as v FROM orders WHERE DATE(created_at)=DATE('now')").get().v,
      pending_orders:   db.prepare("SELECT COUNT(*) as v FROM orders WHERE status='pending'").get().v,
      total_products:   db.prepare("SELECT COUNT(*) as v FROM products WHERE is_active=1").get().v,
      total_customers:  db.prepare("SELECT COUNT(*) as v FROM users WHERE role='customer'").get().v,
      new_quotes:       db.prepare("SELECT COUNT(*) as v FROM corporate_quotes WHERE status='new'").get().v,
      unread_messages:  db.prepare("SELECT COUNT(*) as v FROM contact_messages WHERE status='unread'").get().v,
      newsletter_subs:  db.prepare("SELECT COUNT(*) as v FROM newsletter WHERE is_active=1").get().v,
      low_stock:        db.prepare("SELECT COUNT(*) as v FROM product_variants WHERE stock < 10").get().v,
    };

    const recent_orders = db.prepare(`
      SELECT o.id, o.order_number, o.total, o.status, o.payment_status,
             o.created_at, COALESCE(u.name, o.shipping_name) as customer,
             (SELECT COUNT(*) FROM order_items WHERE order_id=o.id) as items
      FROM orders o LEFT JOIN users u ON o.user_id=u.id
      ORDER BY o.created_at DESC LIMIT 10
    `).all();

    const revenue_chart = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month,
             ROUND(SUM(total),2) as revenue, COUNT(*) as orders
      FROM orders WHERE payment_status='paid'
      GROUP BY month ORDER BY month DESC LIMIT 12
    `).all().reverse();

    const top_products = db.prepare(`
      SELECT p.name, p.slug, SUM(oi.quantity) as sold, SUM(oi.total_price) as revenue
      FROM order_items oi JOIN products p ON oi.product_id=p.id
      JOIN orders o ON oi.order_id=o.id WHERE o.payment_status='paid'
      GROUP BY p.id ORDER BY sold DESC LIMIT 5
    `).all();

    const order_status_breakdown = db.prepare(`
      SELECT status, COUNT(*) as count FROM orders GROUP BY status
    `).all();

    res.json({ success: true, overview, recent_orders, revenue_chart, top_products, order_status_breakdown });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Dashboard failed', error: err.message });
  }
});

// =============================================
// PRODUCTS ADMIN
// =============================================

// GET /api/admin/products — all products with full details
router.get('/products', (req, res) => {
  try {
    const { page = 1, limit = 20, search, category, active } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = [];
    let params = [];
    if (search) { where.push('(p.name LIKE ? OR p.slug LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
    if (category) { where.push('c.slug = ?'); params.push(category); }
    if (active !== undefined) { where.push('p.is_active = ?'); params.push(parseInt(active)); }

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) as c FROM products p LEFT JOIN categories c ON p.category_id=c.id ${whereStr}`).get(...params).c;

    const products = db.prepare(`
      SELECT p.*, c.name as category_name,
             (SELECT url FROM product_images WHERE product_id=p.id AND is_primary=1 LIMIT 1) as image,
             (SELECT COUNT(*) FROM order_items WHERE product_id=p.id) as total_sold
      FROM products p LEFT JOIN categories c ON p.category_id=c.id
      ${whereStr}
      ORDER BY p.created_at DESC LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    res.json({ success: true, products, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// GET /api/admin/products/:id — single product full detail for edit
router.get('/products/:id', (req, res) => {
  try {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    product.images = db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC').all(product.id);
    product.bulk_pricing = db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC').all(product.id);
    product.variants = db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC').all(product.id);
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// POST /api/admin/products — create product
router.post('/products', (req, res) => {
  try {
    const {
      name, slug, category_id, description, fabric, gsm,
      care_instructions, base_price, sale_price, moq, stock,
      is_active = 1, is_featured = 0, has_custom_print = 1,
      weight_grams, bulk_pricing = [], variants = []
    } = req.body;

    if (!name || !slug || !base_price)
      return res.status(400).json({ success: false, message: 'name, slug, base_price are required' });

    const existing = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    if (existing)
      return res.status(409).json({ success: false, message: 'Product slug already exists' });

    const result = db.prepare(`
      INSERT INTO products
        (uuid, name, slug, category_id, description, fabric, gsm, care_instructions,
         base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print, weight_grams)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(), name, slug, category_id || null, description || null,
      fabric || null, gsm || null, care_instructions || null,
      base_price, sale_price || null, moq || 25, stock || 1000,
      is_active, is_featured, has_custom_print, weight_grams || 200
    );

    const productId = result.lastInsertRowid;

    // Insert bulk pricing
    const insertBulk = db.prepare('INSERT INTO bulk_pricing (product_id, min_qty, max_qty, price, label) VALUES (?, ?, ?, ?, ?)');
    bulk_pricing.forEach(bp => insertBulk.run(productId, bp.min_qty, bp.max_qty || null, bp.price, bp.label || null));

    // Insert variants
    const insertVariant = db.prepare('INSERT INTO product_variants (product_id, color_name, color_hex, size, stock, sku) VALUES (?, ?, ?, ?, ?, ?)');
    variants.forEach(v => {
      const sku = v.sku || `${slug}-${v.color_name?.replace(/\s/g, '-')}-${v.size}`.toUpperCase();
      insertVariant.run(productId, v.color_name, v.color_hex, v.size, v.stock || 500, sku);
    });

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    res.status(201).json({ success: true, message: 'Product created', product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create product', error: err.message });
  }
});

// PUT /api/admin/products/:id — update product
router.put('/products/:id', (req, res) => {
  try {
    const {
      name, description, fabric, gsm, care_instructions,
      base_price, sale_price, moq, stock, is_active, is_featured,
      has_custom_print, weight_grams, category_id
    } = req.body;

    db.prepare(`
      UPDATE products SET
        name=?, description=?, fabric=?, gsm=?, care_instructions=?,
        base_price=?, sale_price=?, moq=?, stock=?, is_active=?, is_featured=?,
        has_custom_print=?, weight_grams=?, category_id=?,
        updated_at=datetime('now')
      WHERE id=?
    `).run(
      name, description, fabric, gsm, care_instructions,
      base_price, sale_price || null, moq, stock, is_active, is_featured,
      has_custom_print, weight_grams, category_id || null, req.params.id
    );

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    res.json({ success: true, message: 'Product updated', product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// DELETE /api/admin/products/:id — soft delete
router.delete('/products/:id', (req, res) => {
  db.prepare('UPDATE products SET is_active=0 WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Product deactivated' });
});

// PUT /api/admin/products/:id/bulk-pricing — update bulk pricing
router.put('/products/:id/bulk-pricing', (req, res) => {
  try {
    const { pricing } = req.body; // [{min_qty, max_qty, price, label}]
    db.prepare('DELETE FROM bulk_pricing WHERE product_id=?').run(req.params.id);
    const insert = db.prepare('INSERT INTO bulk_pricing (product_id, min_qty, max_qty, price, label) VALUES (?, ?, ?, ?, ?)');
    pricing.forEach(p => insert.run(req.params.id, p.min_qty, p.max_qty || null, p.price, p.label || null));
    const result = db.prepare('SELECT * FROM bulk_pricing WHERE product_id=? ORDER BY min_qty').all(req.params.id);
    res.json({ success: true, bulk_pricing: result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// POST /api/admin/products/:id/images — add product image
router.post('/products/:id/images', (req, res) => {
  try {
    const { url, alt, is_primary = 0, sort_order = 0 } = req.body;
    if (is_primary) db.prepare('UPDATE product_images SET is_primary=0 WHERE product_id=?').run(req.params.id);
    const result = db.prepare('INSERT INTO product_images (product_id, url, alt, is_primary, sort_order) VALUES (?, ?, ?, ?, ?)').run(req.params.id, url, alt || null, is_primary, sort_order);
    const image = db.prepare('SELECT * FROM product_images WHERE id=?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, image });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// DELETE /api/admin/products/:id/images/:imageId
router.delete('/products/:id/images/:imageId', (req, res) => {
  db.prepare('DELETE FROM product_images WHERE id=? AND product_id=?').run(req.params.imageId, req.params.id);
  res.json({ success: true, message: 'Image removed' });
});

// =============================================
// CATEGORIES ADMIN
// =============================================

// GET /api/admin/categories
router.get('/categories', (req, res) => {
  const categories = db.prepare(`
    SELECT c.*, COUNT(p.id) as product_count
    FROM categories c LEFT JOIN products p ON p.category_id=c.id AND p.is_active=1
    GROUP BY c.id ORDER BY c.sort_order ASC
  `).all();
  res.json({ success: true, categories });
});

// POST /api/admin/categories
router.post('/categories', (req, res) => {
  try {
    const { name, slug, description, image, sort_order = 0 } = req.body;
    if (!name || !slug)
      return res.status(400).json({ success: false, message: 'name and slug required' });

    const result = db.prepare('INSERT INTO categories (name, slug, description, image, sort_order) VALUES (?, ?, ?, ?, ?)').run(name, slug, description || null, image || null, sort_order);
    const cat = db.prepare('SELECT * FROM categories WHERE id=?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, category: cat });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/categories/:id
router.put('/categories/:id', (req, res) => {
  try {
    const { name, description, image, sort_order, is_active } = req.body;
    db.prepare('UPDATE categories SET name=?, description=?, image=?, sort_order=?, is_active=? WHERE id=?')
      .run(name, description || null, image || null, sort_order || 0, is_active ?? 1, req.params.id);
    const cat = db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id);
    res.json({ success: true, category: cat });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// =============================================
// ORDERS ADMIN
// =============================================

// GET /api/admin/orders
router.get('/orders', (req, res) => {
  try {
    const { page = 1, limit = 20, status, payment_status, search, date_from, date_to } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = [];
    let params = [];
    if (status) { where.push('o.status=?'); params.push(status); }
    if (payment_status) { where.push('o.payment_status=?'); params.push(payment_status); }
    if (search) { where.push('(o.order_number LIKE ? OR o.shipping_name LIKE ? OR o.shipping_phone LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    if (date_from) { where.push('DATE(o.created_at) >= ?'); params.push(date_from); }
    if (date_to) { where.push('DATE(o.created_at) <= ?'); params.push(date_to); }

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) as c FROM orders o ${whereStr}`).get(...params).c;

    const orders = db.prepare(`
      SELECT o.*, COALESCE(u.name, o.shipping_name) as customer_name,
             COALESCE(u.email, o.guest_email) as customer_email,
             (SELECT COUNT(*) FROM order_items WHERE order_id=o.id) as item_count
      FROM orders o LEFT JOIN users u ON o.user_id=u.id
      ${whereStr} ORDER BY o.created_at DESC LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    res.json({ success: true, orders, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// GET /api/admin/orders/:id — single order full detail
router.get('/orders/:id', (req, res) => {
  try {
    const order = db.prepare(`
      SELECT o.*, COALESCE(u.name, o.shipping_name) as customer_name,
             u.email as user_email, u.phone as user_phone, u.company
      FROM orders o LEFT JOIN users u ON o.user_id=u.id
      WHERE o.id=?
    `).get(req.params.id);

    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    order.items = db.prepare(`
      SELECT oi.*,
             (SELECT url FROM product_images WHERE product_id=oi.product_id AND is_primary=1 LIMIT 1) as image
      FROM order_items oi WHERE oi.order_id=?
    `).all(order.id);

    order.timeline = db.prepare('SELECT * FROM order_timeline WHERE order_id=? ORDER BY created_at ASC').all(order.id);

    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/orders/:id/status
router.put('/orders/:id/status', (req, res) => {
  try {
    const { status, tracking_id, courier_name, message, estimated_delivery } = req.body;

    const validStatuses = ['pending','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded'];
    if (!validStatuses.includes(status))
      return res.status(400).json({ success: false, message: 'Invalid status' });

    db.prepare(`
      UPDATE orders SET status=?, tracking_id=COALESCE(?,tracking_id),
        courier_name=COALESCE(?,courier_name),
        estimated_delivery=COALESCE(?,estimated_delivery),
        updated_at=datetime('now')
      WHERE id=?
    `).run(status, tracking_id || null, courier_name || null, estimated_delivery || null, req.params.id);

    db.prepare('INSERT INTO order_timeline (order_id, status, message) VALUES (?, ?, ?)').run(req.params.id, status, message || `Order status updated to: ${status}`);

    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
    res.json({ success: true, message: 'Status updated', order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// =============================================
// USERS ADMIN
// =============================================

// GET /api/admin/customers (alias for customer-filtered /users)
router.get('/customers', (req, res) => {
  req.query.role = req.query.role || 'customer';
  const { page = 1, limit = 20, search, role } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  let where = [];
  let params = [];
  if (search) { where.push('(name LIKE ? OR email LIKE ? OR company LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (role) { where.push('role=?'); params.push(role); }
  const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) as c FROM users ${whereStr}`).get(...params).c;
  const users = db.prepare(`
    SELECT u.id, u.uuid, u.name, u.email, u.phone, u.role, u.company,
           u.gst_number, u.is_verified, u.created_at,
           COUNT(o.id) as order_count, COALESCE(SUM(o.total), 0) as total_spent
    FROM users u LEFT JOIN orders o ON o.user_id=u.id AND o.payment_status='paid'
    ${whereStr} GROUP BY u.id ORDER BY u.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, parseInt(limit), offset);
  res.json({ success: true, users, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
});

// GET /api/admin/users
router.get('/users', (req, res) => {
  try {
    const { page = 1, limit = 20, search, role } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = [];
    let params = [];
    if (search) { where.push('(name LIKE ? OR email LIKE ? OR company LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    if (role) { where.push('role=?'); params.push(role); }

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) as c FROM users ${whereStr}`).get(...params).c;

    const users = db.prepare(`
      SELECT u.id, u.uuid, u.name, u.email, u.phone, u.role, u.company,
             u.gst_number, u.is_verified, u.created_at,
             COUNT(o.id) as order_count,
             COALESCE(SUM(o.total), 0) as total_spent
      FROM users u
      LEFT JOIN orders o ON o.user_id=u.id AND o.payment_status='paid'
      ${whereStr}
      GROUP BY u.id
      ORDER BY u.created_at DESC LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    res.json({ success: true, users, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/users/:id/role
router.put('/users/:id/role', (req, res) => {
  try {
    const { role } = req.body;
    if (!['customer', 'admin', 'manager'].includes(role))
      return res.status(400).json({ success: false, message: 'Invalid role' });

    db.prepare('UPDATE users SET role=? WHERE id=?').run(role, req.params.id);
    res.json({ success: true, message: 'User role updated' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// GET /api/admin/customers (alias for customer-filtered /users)
router.get('/customers', (req, res) => {
  req.query.role = req.query.role || 'customer';
  const { page = 1, limit = 20, search, role } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  let where = [];
  let params = [];
  if (search) { where.push('(name LIKE ? OR email LIKE ? OR company LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (role) { where.push('role=?'); params.push(role); }
  const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) as c FROM users ${whereStr}`).get(...params).c;
  const users = db.prepare(`
    SELECT u.id, u.uuid, u.name, u.email, u.phone, u.role, u.company,
           u.gst_number, u.is_verified, u.created_at,
           COUNT(o.id) as order_count, COALESCE(SUM(o.total), 0) as total_spent
    FROM users u LEFT JOIN orders o ON o.user_id=u.id AND o.payment_status='paid'
    ${whereStr} GROUP BY u.id ORDER BY u.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, parseInt(limit), offset);
  res.json({ success: true, users, pagination: { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / parseInt(limit)) } });
});

// GET /api/admin/users/:id — user detail
router.get('/users/:id', (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, uuid, name, email, phone, role, company, gst_number, is_verified, created_at
      FROM users WHERE id=?
    `).get(req.params.id);

    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    user.orders = db.prepare('SELECT id, order_number, total, status, created_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 10').all(user.id);
    user.addresses = db.prepare('SELECT * FROM addresses WHERE user_id=?').all(user.id);
    user.wishlist_count = db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id=?').get(user.id).c;

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// =============================================
// QUOTES ADMIN
// =============================================

// GET /api/admin/quotes
router.get('/quotes', (req, res) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    let where = status ? 'WHERE status=?' : '';
    let params = status ? [status] : [];

    const total = db.prepare(`SELECT COUNT(*) as c FROM corporate_quotes ${where}`).get(...params).c;
    const quotes = db.prepare(`SELECT * FROM corporate_quotes ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, parseInt(limit), offset);

    const statusCounts = db.prepare('SELECT status, COUNT(*) as c FROM corporate_quotes GROUP BY status').all();
    res.json({ success: true, quotes, status_counts: statusCounts, pagination: { total, page: parseInt(page), limit: parseInt(limit) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/quotes/:id
router.put('/quotes/:id', (req, res) => {
  try {
    const { status, quoted_price, notes } = req.body;
    db.prepare(`UPDATE corporate_quotes SET status=?, quoted_price=?, notes=?, assigned_to=?, updated_at=datetime('now') WHERE id=?`)
      .run(status, quoted_price || null, notes || null, req.user.id, req.params.id);
    const quote = db.prepare('SELECT * FROM corporate_quotes WHERE id=?').get(req.params.id);
    res.json({ success: true, quote });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// =============================================
// REVIEWS ADMIN
// =============================================

// GET /api/admin/reviews
router.get('/reviews', (req, res) => {
  try {
    const { approved, page = 1, limit = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    let where = approved !== undefined ? 'WHERE r.is_approved=?' : '';
    let params = approved !== undefined ? [parseInt(approved)] : [];

    const total = db.prepare(`SELECT COUNT(*) as c FROM reviews r ${where}`).get(...params).c;
    const reviews = db.prepare(`
      SELECT r.*, p.name as product_name
      FROM reviews r LEFT JOIN products p ON r.product_id=p.id
      ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    res.json({ success: true, reviews, pagination: { total, page: parseInt(page), limit: parseInt(limit) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/reviews/:id/approve
router.put('/reviews/:id/approve', (req, res) => {
  const { approve } = req.body;
  db.prepare('UPDATE reviews SET is_approved=? WHERE id=?').run(approve ? 1 : 0, req.params.id);

  // Update product rating
  const review = db.prepare('SELECT product_id FROM reviews WHERE id=?').get(req.params.id);
  if (review) {
    const stats = db.prepare('SELECT AVG(rating) as avg, COUNT(*) as cnt FROM reviews WHERE product_id=? AND is_approved=1').get(review.product_id);
    db.prepare('UPDATE products SET rating=?, review_count=? WHERE id=?').run(Math.round(stats.avg * 10) / 10 || 0, stats.cnt || 0, review.product_id);
  }

  res.json({ success: true, message: approve ? 'Review approved' : 'Review rejected' });
});

// DELETE /api/admin/reviews/:id
router.delete('/reviews/:id', (req, res) => {
  db.prepare('DELETE FROM reviews WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Review deleted' });
});

// =============================================
// COUPONS ADMIN
// =============================================

// GET /api/admin/coupons
router.get('/coupons', (req, res) => {
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all();
  res.json({ success: true, coupons });
});

// POST /api/admin/coupons
router.post('/coupons', (req, res) => {
  try {
    const { code, type, value, min_order, max_discount, usage_limit, expires_at } = req.body;
    if (!code || !type || value === undefined)
      return res.status(400).json({ success: false, message: 'code, type, value required' });

    const result = db.prepare(`
      INSERT INTO coupons (code, type, value, min_order, max_discount, usage_limit, expires_at)
      VALUES (UPPER(?), ?, ?, ?, ?, ?, ?)
    `).run(code, type, value, min_order || 0, max_discount || null, usage_limit || null, expires_at || null);

    const coupon = db.prepare('SELECT * FROM coupons WHERE id=?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, coupon });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(409).json({ success: false, message: 'Coupon code already exists' });
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/coupons/:id
router.put('/coupons/:id', (req, res) => {
  try {
    const { is_active, usage_limit, expires_at, value, min_order, max_discount } = req.body;
    db.prepare('UPDATE coupons SET is_active=?, usage_limit=?, expires_at=?, value=?, min_order=?, max_discount=? WHERE id=?')
      .run(is_active ?? 1, usage_limit || null, expires_at || null, value, min_order || 0, max_discount || null, req.params.id);
    const coupon = db.prepare('SELECT * FROM coupons WHERE id=?').get(req.params.id);
    res.json({ success: true, coupon });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// DELETE /api/admin/coupons/:id
router.delete('/coupons/:id', (req, res) => {
  db.prepare('DELETE FROM coupons WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Coupon deleted' });
});

// =============================================
// SETTINGS ADMIN
// =============================================

// GET /api/admin/settings
router.get('/settings', (req, res) => {
  const rows = db.prepare('SELECT * FROM settings ORDER BY key ASC').all();
  const settings = rows.reduce((acc, r) => { acc[r.key] = r.value; return acc; }, {});
  res.json({ success: true, settings, rows });
});

// PUT /api/admin/settings
router.put('/settings', (req, res) => {
  try {
    const { settings } = req.body; // { key: value, ... }
    const upsert = db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`);
    Object.entries(settings).forEach(([k, v]) => upsert.run(k, String(v)));
    res.json({ success: true, message: 'Settings saved' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// =============================================
// CONTACT MESSAGES ADMIN
// =============================================

// GET /api/admin/messages
router.get('/messages', (req, res) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    let where = status ? 'WHERE status=?' : '';
    let params = status ? [status] : [];

    const total = db.prepare(`SELECT COUNT(*) as c FROM contact_messages ${where}`).get(...params).c;
    const messages = db.prepare(`SELECT * FROM contact_messages ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, parseInt(limit), offset);
    const unread = db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status='unread'").get().c;

    res.json({ success: true, messages, unread, pagination: { total, page: parseInt(page), limit: parseInt(limit) } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// PUT /api/admin/messages/:id
router.put('/messages/:id', (req, res) => {
  const { status } = req.body;
  const repliedAt = status === 'replied' ? ", replied_at=datetime('now')" : '';
  db.prepare(`UPDATE contact_messages SET status=?${repliedAt} WHERE id=?`).run(status, req.params.id);
  res.json({ success: true, message: 'Updated' });
});

// =============================================
// PRINT OPTIONS ADMIN
// =============================================

// GET /api/admin/print-options
router.get('/print-options', (req, res) => {
  const opts = db.prepare('SELECT * FROM print_options ORDER BY id ASC').all();
  res.json({ success: true, print_options: opts });
});

// PUT /api/admin/print-options/:id
router.put('/print-options/:id', (req, res) => {
  const { name, description, price_per_unit, max_colors, is_active } = req.body;
  db.prepare('UPDATE print_options SET name=?, description=?, price_per_unit=?, max_colors=?, is_active=? WHERE id=?')
    .run(name, description, price_per_unit, max_colors || null, is_active ?? 1, req.params.id);
  const opt = db.prepare('SELECT * FROM print_options WHERE id=?').get(req.params.id);
  res.json({ success: true, print_option: opt });
});

// =============================================
// AUDIT LOG ADMIN
// =============================================

// GET /api/admin/audit-logs
router.get('/audit-logs', (req, res) => {
  const logs = db.prepare(`
    SELECT al.*, u.name as user_name, u.email as user_email
    FROM audit_logs al LEFT JOIN users u ON al.user_id=u.id
    ORDER BY al.created_at DESC LIMIT 100
  `).all();
  res.json({ success: true, logs });
});

// =============================================
// NEWSLETTER, WISHLISTS & CMS ADMIN
// =============================================
router.get('/newsletter', (req, res) => {
  const subscribers = db.prepare('SELECT * FROM newsletter ORDER BY subscribed_at DESC').all();
  res.json({ success: true, subscribers });
});

router.get('/wishlists', (req, res) => {
  const wishlists = db.prepare(`
    SELECT p.id, p.name, p.slug, p.base_price, COUNT(w.id) as wishlist_count
    FROM wishlists w JOIN products p ON w.product_id=p.id
    GROUP BY p.id ORDER BY wishlist_count DESC
  `).all();
  res.json({ success: true, wishlists });
});

router.get('/banners', (req, res) => {
  res.json({ success: true, banners: db.prepare('SELECT * FROM banners ORDER BY sort_order ASC, id DESC').all() });
});
router.post('/banners', (req, res) => {
  const { title, subtitle, image, link, button_text, position, is_active = 1, sort_order = 0 } = req.body;
  const r = db.prepare('INSERT INTO banners (title, subtitle, image, link, button_text, position, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(title || null, subtitle || null, image || null, link || null, button_text || 'Explore Now', position || 'promo', is_active ? 1 : 0, sort_order);
  res.status(201).json({ success: true, banner: db.prepare('SELECT * FROM banners WHERE id=?').get(r.lastInsertRowid) });
});
router.put('/banners/:id', (req, res) => {
  const { title, subtitle, image, link, button_text, position, is_active = 1, sort_order = 0 } = req.body;
  db.prepare('UPDATE banners SET title=?, subtitle=?, image=?, link=?, button_text=?, position=?, is_active=?, sort_order=? WHERE id=?').run(title || null, subtitle || null, image || null, link || null, button_text || 'Explore Now', position || 'promo', is_active ? 1 : 0, sort_order, req.params.id);
  res.json({ success: true, banner: db.prepare('SELECT * FROM banners WHERE id=?').get(req.params.id) });
});
router.delete('/banners/:id', (req, res) => {
  db.prepare('DELETE FROM banners WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Banner deleted' });
});

router.get('/testimonials', (req, res) => {
  res.json({ success: true, testimonials: db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id DESC').all() });
});
router.post('/testimonials', (req, res) => {
  const { author_name, author_role, company, quote, rating = 5, avatar_url, is_active = 1, sort_order = 0 } = req.body;
  if (!author_name || !quote) return res.status(400).json({ success: false, message: 'author_name and quote required' });
  const r = db.prepare('INSERT INTO testimonials (author_name, author_role, company, quote, rating, avatar_url, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(author_name, author_role || null, company || null, quote, rating, avatar_url || null, is_active ? 1 : 0, sort_order);
  res.status(201).json({ success: true, testimonial: db.prepare('SELECT * FROM testimonials WHERE id=?').get(r.lastInsertRowid) });
});
router.put('/testimonials/:id', (req, res) => {
  const { author_name, author_role, company, quote, rating = 5, avatar_url, is_active = 1, sort_order = 0 } = req.body;
  db.prepare('UPDATE testimonials SET author_name=?, author_role=?, company=?, quote=?, rating=?, avatar_url=?, is_active=?, sort_order=? WHERE id=?').run(author_name, author_role || null, company || null, quote, rating, avatar_url || null, is_active ? 1 : 0, sort_order, req.params.id);
  res.json({ success: true, testimonial: db.prepare('SELECT * FROM testimonials WHERE id=?').get(req.params.id) });
});
router.delete('/testimonials/:id', (req, res) => {
  db.prepare('DELETE FROM testimonials WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Testimonial deleted' });
});

router.get('/brand-partners', (req, res) => {
  res.json({ success: true, brand_partners: db.prepare('SELECT * FROM brand_partners ORDER BY sort_order ASC, id ASC').all() });
});
router.post('/brand-partners', (req, res) => {
  const { name, logo_url, website_url, is_active = 1, sort_order = 0 } = req.body;
  if (!name) return res.status(400).json({ success: false, message: 'name required' });
  const r = db.prepare('INSERT INTO brand_partners (name, logo_url, website_url, is_active, sort_order) VALUES (?, ?, ?, ?, ?)').run(name, logo_url || null, website_url || null, is_active ? 1 : 0, sort_order);
  res.status(201).json({ success: true, partner: db.prepare('SELECT * FROM brand_partners WHERE id=?').get(r.lastInsertRowid) });
});
router.delete('/brand-partners/:id', (req, res) => {
  db.prepare('DELETE FROM brand_partners WHERE id=?').run(req.params.id);
  res.json({ success: true, message: 'Partner deleted' });
});

module.exports = router;
