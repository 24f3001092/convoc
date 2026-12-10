// =============================================
// CONVOC DATABASE — SQLite Schema & Connection
// database/db.js
// =============================================

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './database/convoc.db';

// Ensure database directory exists
const dbDir = path.dirname(path.resolve(DB_PATH));
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.resolve(DB_PATH));

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// =============================================
// CREATE ALL TABLES
// =============================================
function initializeDatabase() {
  db.exec(`

    -- ==================== USERS ====================
    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid        TEXT UNIQUE NOT NULL,
      name        TEXT NOT NULL,
      email       TEXT UNIQUE NOT NULL,
      phone       TEXT,
      password    TEXT NOT NULL,
      role        TEXT DEFAULT 'customer' CHECK(role IN ('customer','admin','manager')),
      is_verified INTEGER DEFAULT 0,
      gst_number  TEXT,
      company     TEXT,
      avatar      TEXT,
      reset_token TEXT,
      reset_expires TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      updated_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== ADDRESSES ====================
    CREATE TABLE IF NOT EXISTS addresses (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label       TEXT DEFAULT 'Home',
      name        TEXT NOT NULL,
      phone       TEXT NOT NULL,
      line1       TEXT NOT NULL,
      line2       TEXT,
      city        TEXT NOT NULL,
      state       TEXT NOT NULL,
      pincode     TEXT NOT NULL,
      country     TEXT DEFAULT 'India',
      is_default  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== CATEGORIES ====================
    CREATE TABLE IF NOT EXISTS categories (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE,
      slug        TEXT NOT NULL UNIQUE,
      description TEXT,
      image       TEXT,
      is_active   INTEGER DEFAULT 1,
      sort_order  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== PRODUCTS ====================
    CREATE TABLE IF NOT EXISTS products (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid            TEXT UNIQUE NOT NULL,
      name            TEXT NOT NULL,
      slug            TEXT UNIQUE NOT NULL,
      category_id     INTEGER REFERENCES categories(id),
      description     TEXT,
      fabric          TEXT,
      gsm             INTEGER,
      care_instructions TEXT,
      base_price      REAL NOT NULL,
      sale_price      REAL,
      moq             INTEGER DEFAULT 25,
      stock           INTEGER DEFAULT 1000,
      is_active       INTEGER DEFAULT 1,
      is_featured     INTEGER DEFAULT 0,
      has_custom_print INTEGER DEFAULT 1,
      rating          REAL DEFAULT 0,
      review_count    INTEGER DEFAULT 0,
      weight_grams    INTEGER DEFAULT 200,
      model_3d_file   TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now'))
    );

    -- ==================== PRODUCT IMAGES ====================
    CREATE TABLE IF NOT EXISTS product_images (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      url         TEXT NOT NULL,
      alt         TEXT,
      is_primary  INTEGER DEFAULT 0,
      sort_order  INTEGER DEFAULT 0
    );

    -- ==================== PRODUCT VARIANTS ====================
    CREATE TABLE IF NOT EXISTS product_variants (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      color_name  TEXT NOT NULL,
      color_hex   TEXT NOT NULL,
      size        TEXT NOT NULL CHECK(size IN ('XS','S','M','L','XL','XXL','3XL','4XL')),
      price_extra REAL DEFAULT 0,
      stock       INTEGER DEFAULT 500,
      sku         TEXT UNIQUE
    );

    -- ==================== BULK PRICING ====================
    CREATE TABLE IF NOT EXISTS bulk_pricing (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      min_qty     INTEGER NOT NULL,
      max_qty     INTEGER,
      price       REAL NOT NULL,
      label       TEXT
    );

    -- ==================== PRINT OPTIONS ====================
    CREATE TABLE IF NOT EXISTS print_options (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      slug        TEXT NOT NULL UNIQUE,
      description TEXT,
      price_per_unit REAL NOT NULL,
      max_colors  INTEGER,
      is_active   INTEGER DEFAULT 1
    );

    -- ==================== CARTS ====================
    CREATE TABLE IF NOT EXISTS carts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
      session_id  TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      updated_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== CART ITEMS ====================
    CREATE TABLE IF NOT EXISTS cart_items (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      cart_id         INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      product_id      INTEGER NOT NULL REFERENCES products(id),
      variant_id      INTEGER REFERENCES product_variants(id),
      quantity        INTEGER NOT NULL DEFAULT 1,
      print_option_id INTEGER REFERENCES print_options(id),
      print_text      TEXT,
      print_logo_url  TEXT,
      custom_note     TEXT,
      unit_price      REAL NOT NULL,
      added_at        TEXT DEFAULT (datetime('now'))
    );

    -- ==================== COUPONS ====================
    CREATE TABLE IF NOT EXISTS coupons (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      code            TEXT UNIQUE NOT NULL,
      type            TEXT DEFAULT 'percent' CHECK(type IN ('percent','flat','free_ship')),
      value           REAL NOT NULL,
      min_order       REAL DEFAULT 0,
      max_discount    REAL,
      usage_limit     INTEGER,
      used_count      INTEGER DEFAULT 0,
      is_active       INTEGER DEFAULT 1,
      expires_at      TEXT,
      created_at      TEXT DEFAULT (datetime('now'))
    );

    -- ==================== ORDERS ====================
    CREATE TABLE IF NOT EXISTS orders (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number        TEXT UNIQUE NOT NULL,
      user_id             INTEGER REFERENCES users(id),
      guest_email         TEXT,
      guest_phone         TEXT,
      status              TEXT DEFAULT 'pending' CHECK(status IN (
                            'pending','confirmed','processing',
                            'packed','shipped','out_for_delivery',
                            'delivered','cancelled','refunded'
                          )),
      subtotal            REAL NOT NULL,
      discount            REAL DEFAULT 0,
      coupon_code         TEXT,
      shipping_charge     REAL DEFAULT 0,
      gst_amount          REAL DEFAULT 0,
      gst_percent         REAL DEFAULT 5,
      total               REAL NOT NULL,
      payment_status      TEXT DEFAULT 'pending' CHECK(payment_status IN ('pending','paid','failed','refunded')),
      payment_method      TEXT,
      razorpay_order_id   TEXT,
      razorpay_payment_id TEXT,
      razorpay_signature  TEXT,
      shipping_name       TEXT,
      shipping_phone      TEXT,
      shipping_address    TEXT,
      shipping_city       TEXT,
      shipping_state      TEXT,
      shipping_pincode    TEXT,
      tracking_id         TEXT,
      courier_name        TEXT,
      estimated_delivery  TEXT,
      is_bulk_order       INTEGER DEFAULT 0,
      is_express          INTEGER DEFAULT 0,
      notes               TEXT,
      invoice_number      TEXT,
      invoice_url         TEXT,
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT DEFAULT (datetime('now'))
    );

    -- ==================== ORDER ITEMS ====================
    CREATE TABLE IF NOT EXISTS order_items (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id        INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id      INTEGER NOT NULL REFERENCES products(id),
      variant_id      INTEGER REFERENCES product_variants(id),
      product_name    TEXT NOT NULL,
      color           TEXT,
      size            TEXT,
      quantity        INTEGER NOT NULL,
      unit_price      REAL NOT NULL,
      print_option    TEXT,
      print_price     REAL DEFAULT 0,
      total_price     REAL NOT NULL,
      custom_note     TEXT
    );

    -- ==================== ORDER TIMELINE ====================
    CREATE TABLE IF NOT EXISTS order_timeline (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status      TEXT NOT NULL,
      message     TEXT,
      location    TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== WISHLISTS ====================
    CREATE TABLE IF NOT EXISTS wishlists (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      added_at    TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, product_id)
    );

    -- ==================== REVIEWS ====================
    CREATE TABLE IF NOT EXISTS reviews (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      order_id    INTEGER REFERENCES orders(id),
      name        TEXT NOT NULL,
      email       TEXT,
      rating      INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      title       TEXT,
      body        TEXT,
      images      TEXT,
      is_verified INTEGER DEFAULT 0,
      is_approved INTEGER DEFAULT 0,
      helpful     INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== CORPORATE QUOTES ====================
    CREATE TABLE IF NOT EXISTS corporate_quotes (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid            TEXT UNIQUE NOT NULL,
      company_name    TEXT NOT NULL,
      contact_name    TEXT NOT NULL,
      email           TEXT NOT NULL,
      phone           TEXT NOT NULL,
      gst_number      TEXT,
      product_type    TEXT,
      quantity        INTEGER,
      customisation   TEXT,
      budget          TEXT,
      delivery_date   TEXT,
      message         TEXT,
      logo_url        TEXT,
      status          TEXT DEFAULT 'new' CHECK(status IN ('new','contacted','quoted','won','lost')),
      assigned_to     INTEGER REFERENCES users(id),
      quoted_price    REAL,
      notes           TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now'))
    );

    -- ==================== CONTACT MESSAGES ====================
    CREATE TABLE IF NOT EXISTS contact_messages (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      email       TEXT NOT NULL,
      phone       TEXT,
      company     TEXT,
      subject     TEXT,
      message     TEXT NOT NULL,
      status      TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied')),
      replied_at  TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== NEWSLETTER ====================
    CREATE TABLE IF NOT EXISTS newsletter (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      email       TEXT UNIQUE NOT NULL,
      name        TEXT,
      is_active   INTEGER DEFAULT 1,
      source      TEXT DEFAULT 'website',
      subscribed_at TEXT DEFAULT (datetime('now'))
    );

    -- ==================== BANNERS ====================
    CREATE TABLE IF NOT EXISTS banners (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT,
      subtitle    TEXT,
      image       TEXT,
      link        TEXT,
      button_text TEXT DEFAULT 'Shop Now',
      position    TEXT DEFAULT 'hero',
      is_active   INTEGER DEFAULT 1,
      sort_order  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== SETTINGS ====================
    CREATE TABLE IF NOT EXISTS settings (
      key         TEXT PRIMARY KEY,
      value       TEXT,
      type        TEXT DEFAULT 'string',
      updated_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== AUDIT LOGS ====================
    CREATE TABLE IF NOT EXISTS audit_logs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER REFERENCES users(id),
      action      TEXT NOT NULL,
      table_name  TEXT,
      record_id   INTEGER,
      old_values  TEXT,
      new_values  TEXT,
      ip_address  TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== TESTIMONIALS ====================
    CREATE TABLE IF NOT EXISTS testimonials (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      author_name TEXT NOT NULL,
      author_role TEXT,
      company     TEXT,
      quote       TEXT NOT NULL,
      rating      INTEGER DEFAULT 5 CHECK(rating BETWEEN 1 AND 5),
      avatar_url  TEXT,
      is_active   INTEGER DEFAULT 1,
      sort_order  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== BRAND PARTNERS ====================
    CREATE TABLE IF NOT EXISTS brand_partners (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      logo_url    TEXT,
      website_url TEXT,
      is_active   INTEGER DEFAULT 1,
      sort_order  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    -- ==================== INDEXES ====================
    CREATE INDEX IF NOT EXISTS idx_products_slug       ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_category   ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_featured   ON products(is_featured);
    CREATE INDEX IF NOT EXISTS idx_orders_user         ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_number       ON orders(order_number);
    CREATE INDEX IF NOT EXISTS idx_orders_status       ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_cart_items_cart     ON cart_items(cart_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_product     ON reviews(product_id);
    CREATE INDEX IF NOT EXISTS idx_variants_product    ON product_variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_users_email         ON users(email);

  `);

  console.log('✅ Database schema initialized successfully');
}

// =============================================
// SEED DEFAULT DATA
// =============================================
function seedDefaultData() {
  const bcrypt = require('bcryptjs');
  const { v4: uuidv4 } = require('uuid');

  // Seed categories
  const cats = [
    { name: 'Collared T-Shirts', slug: 'collared-tshirts', description: 'Premium pique polo collared t-shirts' },
    { name: 'Round Neck T-Shirts', slug: 'round-neck', description: 'Classic round neck cotton t-shirts' },
    { name: 'Hoodies', slug: 'hoodies', description: 'Warm fleece & cotton hoodies' },
    { name: 'Jackets', slug: 'jackets', description: 'Corporate & casual jackets' },
    { name: 'Polos', slug: 'polos', description: 'Premium polo shirts for corporates' },
  ];

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, slug, description) VALUES (?, ?, ?)
  `);
  cats.forEach(c => insertCat.run(c.name, c.slug, c.description));

  // Seed print options
  const prints = [
    { name: 'Screen Print', slug: 'screen-print', description: 'Best for flat bold designs, 1–6 colours', price: 80, max_colors: 6 },
    { name: 'DTF Print', slug: 'dtf-print', description: 'Full colour photo-quality direct to film', price: 120, max_colors: null },
    { name: 'Embroidery', slug: 'embroidery', description: 'Premium stitched logo, most durable', price: 150, max_colors: 12 },
  ];

  const insertPrint = db.prepare(`
    INSERT OR IGNORE INTO print_options (name, slug, description, price_per_unit, max_colors)
    VALUES (?, ?, ?, ?, ?)
  `);
  prints.forEach(p => insertPrint.run(p.name, p.slug, p.description, p.price, p.max_colors));

  // Seed products
  const getCatId = db.prepare('SELECT id FROM categories WHERE slug = ?');

  const products = [
    {
      name: 'Executive Polo Pro', slug: 'executive-polo-pro',
      catSlug: 'collared-tshirts', base_price: 599, sale_price: 899,
      description: 'Premium 220 GSM pique cotton polo. Double-needle stitching, rib-knit collar, 3-button placket.',
      fabric: '100% Pique Cotton', gsm: 220, is_featured: 1
    },
    {
      name: 'Classic Round Neck', slug: 'classic-round-neck',
      catSlug: 'round-neck', base_price: 349, sale_price: 499,
      description: 'Comfortable 180 GSM ring-spun cotton round neck. Perfect for casual corporate wear.',
      fabric: '100% Ring-Spun Cotton', gsm: 180, is_featured: 1
    },
    {
      name: 'Corporate Hoodie', slug: 'corporate-hoodie',
      catSlug: 'hoodies', base_price: 1299, sale_price: 1699,
      description: '320 GSM fleece hoodie with kangaroo pocket and ribbed cuffs. Premium warmth for corporate events.',
      fabric: '80% Cotton 20% Polyester Fleece', gsm: 320, is_featured: 1
    },
    {
      name: 'Premium Polo Elite', slug: 'premium-polo-elite',
      catSlug: 'collared-tshirts', base_price: 749, sale_price: null,
      description: 'Elite-grade 240 GSM performance pique polo with moisture-wicking technology.',
      fabric: '100% Performance Pique', gsm: 240, is_featured: 0
    },
    {
      name: 'Tech Dry-Fit Tee', slug: 'tech-dry-fit-tee',
      catSlug: 'round-neck', base_price: 449, sale_price: 599,
      description: '160 GSM polyester dry-fit t-shirt. Moisture-wicking, lightweight, ideal for active corporate events.',
      fabric: '100% Polyester', gsm: 160, is_featured: 1
    },
    {
      name: 'Winter Jacket Pro', slug: 'winter-jacket-pro',
      catSlug: 'jackets', base_price: 1799, sale_price: 2499,
      description: 'Corporate winter jacket with fleece lining and zip closure. Perfect for outdoor events.',
      fabric: 'Shell: Polyester, Lining: Fleece', gsm: 400, is_featured: 0
    },
    {
      name: 'Pique Polo Signature', slug: 'pique-polo-signature',
      catSlug: 'polos', base_price: 649, sale_price: null,
      description: '220 GSM signature pique polo with embossed buttons and side slits for comfort.',
      fabric: '100% Pique Cotton', gsm: 220, is_featured: 0
    },
    {
      name: 'Varsity Zip Hoodie', slug: 'varsity-zip-hoodie',
      catSlug: 'hoodies', base_price: 1499, sale_price: 1999,
      description: 'Full-zip varsity hoodie with contrast lining. Perfect for tech company branded merchandise.',
      fabric: '80% Cotton 20% Polyester', gsm: 300, is_featured: 0
    },
  ];

  const insertProduct = db.prepare(`
    INSERT OR IGNORE INTO products
    (uuid, name, slug, category_id, description, fabric, gsm, base_price, sale_price, is_featured, has_custom_print)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertBulk = db.prepare(`
    INSERT OR IGNORE INTO bulk_pricing (product_id, min_qty, max_qty, price, label)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertVariant = db.prepare(`
    INSERT OR IGNORE INTO product_variants (product_id, color_name, color_hex, size, sku)
    VALUES (?, ?, ?, ?, ?)
  `);

  const colors = [
    { name: 'Navy Blue', hex: '#1a1a2e' },
    { name: 'Forest Green', hex: '#2d5a27' },
    { name: 'Deep Red', hex: '#8b1a1a' },
    { name: 'Gold', hex: '#c8903a' },
    { name: 'Royal Blue', hex: '#1a3a5c' },
    { name: 'Off White', hex: '#ede7d4' },
    { name: 'Charcoal', hex: '#555555' },
    { name: 'Midnight Purple', hex: '#2c1a3c' },
  ];
  const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];

  products.forEach(p => {
    const catRow = getCatId.get(p.catSlug);
    const catId = catRow ? catRow.id : null;
    const uuid = uuidv4();

    insertProduct.run(uuid, p.name, p.slug, catId, p.description, p.fabric, p.gsm, p.base_price, p.sale_price, p.is_featured);

    const prod = db.prepare('SELECT id FROM products WHERE slug = ?').get(p.slug);
    if (!prod) return;

    // Bulk pricing
    insertBulk.run(prod.id, 25, 49, p.base_price, '25–49 units');
    insertBulk.run(prod.id, 50, 99, Math.round(p.base_price * 0.84), '50–99 units');
    insertBulk.run(prod.id, 100, 499, Math.round(p.base_price * 0.72), '100–499 units');
    insertBulk.run(prod.id, 500, null, Math.round(p.base_price * 0.61), '500+ units');

    // Variants
    colors.forEach(c => {
      sizes.forEach(s => {
        const sku = `${p.slug}-${c.name.toLowerCase().replace(/\s/g, '-')}-${s}`.toUpperCase();
        insertVariant.run(prod.id, c.name, c.hex, s, sku);
      });
    });
  });

  // Seed admin user only if ADMIN_EMAIL & ADMIN_PASSWORD are provided (or in non-production dev)
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (adminEmail && adminPassword) {
    const adminPw = bcrypt.hashSync(adminPassword, 10);
    db.prepare(`
      INSERT OR IGNORE INTO users (uuid, name, email, phone, password, role, is_verified)
      VALUES (?, 'CONVOC Admin', ?, '+91 98765 43210', ?, 'admin', 1)
    `).run(uuidv4(), adminEmail, adminPw);
  }

  // Seed coupons
  const coupons = [
    { code: 'WELCOME10', type: 'percent', value: 10, min_order: 1000 },
    { code: 'BULK20', type: 'percent', value: 20, min_order: 5000 },
    { code: 'FLAT500', type: 'flat', value: 500, min_order: 3000 },
    { code: 'FREESHIP', type: 'free_ship', value: 0, min_order: 500 },
    { code: 'CONVOC15', type: 'percent', value: 15, min_order: 2000 },
  ];
  const insertCoupon = db.prepare(`
    INSERT OR IGNORE INTO coupons (code, type, value, min_order)
    VALUES (?, ?, ?, ?)
  `);
  coupons.forEach(c => insertCoupon.run(c.code, c.type, c.value, c.min_order));

  // Seed settings
  const settings = [
    { key: 'site_name', value: 'CONVOC' },
    { key: 'site_tagline', value: 'Premium Corporate Apparel' },
    { key: 'site_logo_url', value: '' },
    { key: 'announcement_enabled', value: 'true' },
    { key: 'announcement_text', value: 'Complimentary logo digitisation on bulk orders of 100+ units · Pan-India GST Invoicing' },
    { key: 'announcement_link', value: '#corporate' },
    { key: 'hero_eyebrow', value: 'Corporate Tailoring & Merchandise' },
    { key: 'hero_heading', value: 'Elevate Your Identity. Wear Your Brand.' },
    { key: 'hero_description', value: 'Premium corporate apparel, custom branding and bulk clothing solutions designed for teams and businesses.' },
    { key: 'hero_image_url', value: '/assets/hero-corporate.jpg' },
    { key: 'hero_cta_primary_text', value: 'Explore Collection' },
    { key: 'hero_cta_secondary_text', value: 'Request Bulk Quote' },
    { key: 'offer_eyebrow', value: 'Exclusively Engineered by CONVOC' },
    { key: 'offer_heading', value: 'Made for Teams. Designed for Your Brand.' },
    { key: 'offer_description', value: 'Custom embroidery, DTF & Pantone screen printing with tiered bulk pricing starting from 25 units and full GST invoicing.' },
    { key: 'offer_image_url', value: '/assets/offer-branding.jpg' },
    { key: 'offer_cta_primary_text', value: 'Explore Customization' },
    { key: 'offer_cta_secondary_text', value: 'Request a Quote' },
    { key: 'seo_title', value: 'CONVOC — Premium Corporate Apparel & Custom Teamwear' },
    { key: 'seo_description', value: 'India\'s corporate apparel platform for custom polos, t-shirts, hoodies and jackets. Bulk tier pricing from 25 units, live 3D studio, and GST invoicing.' },
    { key: 'site_email', value: 'hello@convoc.in' },
    { key: 'corporate_email', value: 'corporate@convoc.in' },
    { key: 'site_phone', value: '+91 98765 43210' },
    { key: 'whatsapp_number', value: '919876543210' },
    { key: 'factory_address', value: '45 Kattoor Road, Tiruppur, Tamil Nadu 641604, India' },
    { key: 'working_hours', value: 'Mon–Sat · 9:00 AM – 7:00 PM IST' },
    { key: 'gst_number', value: '33AAACC1234A1Z5' },
    { key: 'gst_percent', value: '5' },
    { key: 'free_shipping_above', value: '100', type: 'unit_qty' },
    { key: 'standard_shipping_charge', value: '150' },
    { key: 'express_charge', value: '500' },
    { key: 'min_order_qty', value: '25' },
    { key: 'currency', value: 'INR' },
    { key: 'social_instagram', value: '' },
    { key: 'social_linkedin', value: '' },
    { key: 'social_facebook', value: '' },
    { key: 'social_twitter', value: '' },
    { key: 'social_youtube', value: '' },
    { key: 'footer_about', value: 'Premium corporate apparel, custom branding, and tiered bulk fulfilment crafted in Tiruppur for modern organisations.' },
    { key: 'footer_copyright', value: '© 2026 CONVOC Clothing Pvt. Ltd. · Made in India' },
  ];
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
  `);
  settings.forEach(s => insertSetting.run(s.key, s.value));

  console.log('✅ Default data seeded successfully');
}

module.exports = { db, initializeDatabase, seedDefaultData };
