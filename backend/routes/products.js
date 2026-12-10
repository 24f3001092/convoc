// =============================================
// CONVOC — Products Routes
// routes/products.js
// =============================================

const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate, isAdmin } = require('../middleware/auth');

// ─── GET ALL PRODUCTS (with filters) ─────────
// GET /api/products?category=collared-tshirts&minPrice=100&maxPrice=1000&size=M&color=Navy Blue&sort=price_asc&page=1&limit=12&featured=1
router.get('/', (req, res) => {
  try {
    const {
      category, minPrice, maxPrice, size, color,
      sort = 'created_at_desc', page = 1, limit = 12,
      featured, search, fabric
    } = req.query;

    let where = ['p.is_active = 1'];
    let params = [];

    if (category) {
      where.push('c.slug = ?');
      params.push(category);
    }
    if (featured) {
      where.push('p.is_featured = 1');
    }
    if (minPrice) {
      where.push('p.base_price >= ?');
      params.push(parseFloat(minPrice));
    }
    if (maxPrice) {
      where.push('p.base_price <= ?');
      params.push(parseFloat(maxPrice));
    }
    if (search) {
      where.push('(p.name LIKE ? OR p.description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (fabric) {
      where.push('p.fabric LIKE ?');
      params.push(`%${fabric}%`);
    }

    const sortMap = {
      price_asc: 'p.base_price ASC',
      price_desc: 'p.base_price DESC',
      newest: 'p.created_at DESC',
      popular: 'p.review_count DESC, p.rating DESC',
      created_at_desc: 'p.id DESC',
    };
    const orderBy = sortMap[sort] || 'p.id DESC';

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const offset = (parseInt(page) - 1) * parseInt(limit);

    // Filter by size/color via variants
    let variantFilter = '';
    let variantParams = [];
    if (size || color) {
      let vWhere = [];
      if (size) { vWhere.push('v.size = ?'); variantParams.push(size); }
      if (color) { vWhere.push('v.color_name = ?'); variantParams.push(color); }
      variantFilter = `AND p.id IN (SELECT DISTINCT product_id FROM product_variants WHERE ${vWhere.join(' AND ')})`;
    }

    const total = db.prepare(`
      SELECT COUNT(DISTINCT p.id) as total
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      ${whereStr} ${variantFilter}
    `).get([...params, ...variantParams]);

    const products = db.prepare(`
      SELECT p.*, c.name as category_name, c.slug as category_slug,
             (SELECT url FROM product_images WHERE product_id = p.id AND is_primary = 1 LIMIT 1) as primary_image
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      ${whereStr} ${variantFilter}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `).all([...params, ...variantParams, parseInt(limit), offset]);

    // Attach bulk pricing to each product
    const getBulk = db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC');
    products.forEach(p => { p.bulk_pricing = getBulk.all(p.id); });

    res.json({
      success: true,
      products,
      pagination: {
        total: total.total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total.total / parseInt(limit))
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to fetch products', error: err.message });
  }
});

// ─── GET SINGLE PRODUCT ───────────────────────
// GET /api/products/meta/print-options
router.get('/meta/print-options', (req, res) => {
  const print_options = db.prepare('SELECT * FROM print_options WHERE is_active = 1 ORDER BY id ASC').all();
  res.json({ success: true, print_options });
});

// GET /api/products/:slug
router.get('/:slug', (req, res) => {
  try {
    const product = db.prepare(`
      SELECT p.*, c.name as category_name, c.slug as category_slug
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.slug = ? AND p.is_active = 1
    `).get(req.params.slug);

    if (!product)
      return res.status(404).json({ success: false, message: 'Product not found' });

    product.images = db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC').all(product.id);
    product.bulk_pricing = db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC').all(product.id);
    product.variants = db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(product.id);
    product.reviews = db.prepare(`
      SELECT r.*, u.name as user_name FROM reviews r
      LEFT JOIN users u ON r.user_id = u.id
      WHERE r.product_id = ? AND r.is_approved = 1
      ORDER BY r.created_at DESC LIMIT 10
    `).all(product.id);
    product.print_options = db.prepare('SELECT * FROM print_options WHERE is_active = 1').all();

    // Related products
    product.related = db.prepare(`
      SELECT p.id, p.name, p.slug, p.base_price, p.sale_price,
             (SELECT url FROM product_images WHERE product_id = p.id AND is_primary = 1 LIMIT 1) as primary_image
      FROM products p WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1 LIMIT 4
    `).all(product.category_id, product.id);

    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── GET CATEGORIES ───────────────────────────
// GET /api/products/meta/categories
router.get('/meta/categories', (req, res) => {
  const categories = db.prepare(`
    SELECT c.*, COUNT(p.id) as product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
    WHERE c.is_active = 1
    GROUP BY c.id
    ORDER BY c.sort_order ASC
  `).all();
  res.json({ success: true, categories });
});

// ─── GET BULK PRICE FOR PRODUCT ───────────────
// GET /api/products/:id/bulk-price?qty=100
router.get('/:id/bulk-price', (req, res) => {
  try {
    const { qty = 1 } = req.query;
    const quantity = parseInt(qty);

    const pricing = db.prepare(`
      SELECT * FROM bulk_pricing
      WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
      ORDER BY min_qty DESC LIMIT 1
    `).get(req.params.id, quantity, quantity);

    if (!pricing)
      return res.json({ success: true, price: null, message: 'No pricing found for this quantity' });

    res.json({
      success: true,
      quantity,
      unit_price: pricing.price,
      total: pricing.price * quantity,
      label: pricing.label
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── ADMIN: CREATE PRODUCT ───────────────────
// POST /api/products
router.post('/', authenticate, isAdmin, (req, res) => {
  try {
    const { name, slug, category_id, description, fabric, gsm, base_price, sale_price, moq, is_featured } = req.body;

    if (!name || !slug || !base_price)
      return res.status(400).json({ success: false, message: 'name, slug, base_price are required' });

    const uuid = uuidv4();
    const result = db.prepare(`
      INSERT INTO products (uuid, name, slug, category_id, description, fabric, gsm, base_price, sale_price, moq, is_featured)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uuid, name, slug, category_id || null, description || null, fabric || null, gsm || null, base_price, sale_price || null, moq || 25, is_featured || 0);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to create product', error: err.message });
  }
});

// ─── ADMIN: UPDATE PRODUCT ───────────────────
// PUT /api/products/:id
router.put('/:id', authenticate, isAdmin, (req, res) => {
  try {
    const { name, description, fabric, gsm, base_price, sale_price, moq, is_active, is_featured } = req.body;
    db.prepare(`
      UPDATE products SET name = ?, description = ?, fabric = ?, gsm = ?,
      base_price = ?, sale_price = ?, moq = ?, is_active = ?, is_featured = ?,
      updated_at = datetime('now') WHERE id = ?
    `).run(name, description, fabric, gsm, base_price, sale_price, moq, is_active, is_featured, req.params.id);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Update failed', error: err.message });
  }
});

// ─── ADMIN: DELETE PRODUCT ───────────────────
// DELETE /api/products/:id
router.delete('/:id', authenticate, isAdmin, (req, res) => {
  db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: 'Product deactivated' });
});

// ─── ADD REVIEW ───────────────────────────────
// POST /api/products/:id/reviews
router.post('/:id/reviews', authenticate, (req, res) => {
  try {
    const { rating, title, body } = req.body;
    if (!rating || rating < 1 || rating > 5)
      return res.status(400).json({ success: false, message: 'Rating must be 1–5' });

    const user = db.prepare('SELECT name, email FROM users WHERE id = ?').get(req.user.id);
    const result = db.prepare(`
      INSERT INTO reviews (product_id, user_id, name, email, rating, title, body, is_verified)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `).run(req.params.id, req.user.id, user.name, user.email, rating, title || '', body || '');

    res.status(201).json({ success: true, message: 'Review submitted for moderation', id: result.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

module.exports = router;
