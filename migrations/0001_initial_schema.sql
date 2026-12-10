-- =============================================
-- CONVOC D1 Migration 0001: Initial Schema
-- Preserves all 21 original tables + CMS tables
-- =============================================

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid          TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  phone         TEXT,
  password      TEXT NOT NULL,
  role          TEXT DEFAULT 'customer' CHECK(role IN ('customer','admin','manager')),
  is_verified   INTEGER DEFAULT 0,
  gst_number    TEXT,
  company       TEXT,
  avatar        TEXT,
  reset_token   TEXT,
  reset_expires TEXT,
  created_at    TEXT DEFAULT (datetime('now')),
  updated_at    TEXT DEFAULT (datetime('now'))
);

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

CREATE TABLE IF NOT EXISTS products (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid             TEXT UNIQUE NOT NULL,
  name             TEXT NOT NULL,
  slug             TEXT UNIQUE NOT NULL,
  category_id      INTEGER REFERENCES categories(id),
  description      TEXT,
  fabric           TEXT,
  gsm              INTEGER,
  care_instructions TEXT,
  base_price       REAL NOT NULL,
  sale_price       REAL,
  moq              INTEGER DEFAULT 25,
  stock            INTEGER DEFAULT 1000,
  is_active        INTEGER DEFAULT 1,
  is_featured      INTEGER DEFAULT 0,
  has_custom_print INTEGER DEFAULT 1,
  rating           REAL DEFAULT 0,
  review_count     INTEGER DEFAULT 0,
  weight_grams     INTEGER DEFAULT 200,
  model_3d_file    TEXT,
  created_at       TEXT DEFAULT (datetime('now')),
  updated_at       TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  alt         TEXT,
  is_primary  INTEGER DEFAULT 0,
  sort_order  INTEGER DEFAULT 0
);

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

CREATE TABLE IF NOT EXISTS bulk_pricing (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  min_qty     INTEGER NOT NULL,
  max_qty     INTEGER,
  price       REAL NOT NULL,
  label       TEXT
);

CREATE TABLE IF NOT EXISTS print_options (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  slug           TEXT NOT NULL UNIQUE,
  description    TEXT,
  price_per_unit REAL NOT NULL,
  max_colors     INTEGER,
  is_active      INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS carts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
  session_id  TEXT,
  created_at  TEXT DEFAULT (datetime('now')),
  updated_at  TEXT DEFAULT (datetime('now'))
);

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

CREATE TABLE IF NOT EXISTS coupons (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT UNIQUE NOT NULL,
  type         TEXT DEFAULT 'percent' CHECK(type IN ('percent','flat','free_ship')),
  value        REAL NOT NULL,
  min_order    REAL DEFAULT 0,
  max_discount REAL,
  usage_limit  INTEGER,
  used_count   INTEGER DEFAULT 0,
  is_active    INTEGER DEFAULT 1,
  expires_at   TEXT,
  created_at   TEXT DEFAULT (datetime('now'))
);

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

CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  variant_id   INTEGER REFERENCES product_variants(id),
  product_name TEXT NOT NULL,
  color        TEXT,
  size         TEXT,
  quantity     INTEGER NOT NULL,
  unit_price   REAL NOT NULL,
  print_option TEXT,
  print_price  REAL DEFAULT 0,
  total_price  REAL NOT NULL,
  custom_note  TEXT
);

CREATE TABLE IF NOT EXISTS order_timeline (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  message    TEXT,
  location   TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wishlists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  added_at   TEXT DEFAULT (datetime('now')),
  UNIQUE(user_id, product_id)
);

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

CREATE TABLE IF NOT EXISTS corporate_quotes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid          TEXT UNIQUE NOT NULL,
  company_name  TEXT NOT NULL,
  contact_name  TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT NOT NULL,
  gst_number    TEXT,
  product_type  TEXT,
  quantity      INTEGER,
  customisation TEXT,
  budget        TEXT,
  delivery_date TEXT,
  message       TEXT,
  logo_url      TEXT,
  status        TEXT DEFAULT 'new' CHECK(status IN ('new','contacted','quoted','won','lost')),
  assigned_to   INTEGER REFERENCES users(id),
  quoted_price  REAL,
  notes         TEXT,
  created_at    TEXT DEFAULT (datetime('now')),
  updated_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  phone      TEXT,
  company    TEXT,
  subject    TEXT,
  message    TEXT NOT NULL,
  status     TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied')),
  replied_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS newsletter (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  name          TEXT,
  is_active     INTEGER DEFAULT 1,
  source        TEXT DEFAULT 'website',
  subscribed_at TEXT DEFAULT (datetime('now'))
);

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

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  type       TEXT DEFAULT 'string',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id),
  action     TEXT NOT NULL,
  table_name TEXT,
  record_id  INTEGER,
  old_values TEXT,
  new_values TEXT,
  ip_address TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- CMS: Testimonials (admin-managed, zero hardcoded fake reviews)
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

-- CMS: Brand Partners (admin-managed, shown only when real entries exist)
CREATE TABLE IF NOT EXISTS brand_partners (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  logo_url    TEXT,
  website_url TEXT,
  is_active   INTEGER DEFAULT 1,
  sort_order  INTEGER DEFAULT 0,
  created_at  TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_slug     ON products(slug);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_featured ON products(is_featured);
CREATE INDEX IF NOT EXISTS idx_orders_user       ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_number     ON orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_status     ON orders(status);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart   ON cart_items(cart_id);
CREATE INDEX IF NOT EXISTS idx_reviews_product   ON reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_variants_product  ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_users_email       ON users(email);
