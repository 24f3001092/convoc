// =============================================
// CONVOC BACKEND — Main Express Server
// server.js  |  Run: node server.js
// =============================================

require('dotenv').config();
const express    = require('express');
const cors       = require('cors');
const helmet     = require('helmet');
const morgan     = require('morgan');
const compression= require('compression');
const rateLimit  = require('express-rate-limit');
const multer     = require('multer');
const path       = require('path');
const fs         = require('fs');

// --- Init DB (creates tables + seeds data) ---
const { initializeDatabase, seedDefaultData, db } = require('./database/db');
const { authenticate } = require('./middleware/auth');
initializeDatabase();
seedDefaultData();

// --- Import all route files ------------------
const authRoutes     = require('./routes/auth');
const productRoutes  = require('./routes/products');
const cartRoutes     = require('./routes/cart');
const orderRoutes    = require('./routes/orders');
const quotesRoutes   = require('./routes/quotes');
const contactRoutes  = require('./routes/contact');
const wishlistRoutes = require('./routes/wishlist');
const adminRoutes    = require('./routes/admin');

const app  = express();
const PORT = process.env.PORT || 5000;

// --- Upload folders --------------------------
const UPLOAD_PATH = process.env.UPLOAD_PATH || './uploads';
['', 'products', 'logos', 'avatars', 'invoices', 'banners'].forEach(sub => {
  const dir = path.join(UPLOAD_PATH, sub);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// --- Security --------------------------------
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) return cb(null, true);
    if (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return cb(null, true);
    }
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','PATCH','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization','X-Session-Id']
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use('/uploads', express.static(path.resolve(UPLOAD_PATH), {
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

// --- Rate Limiting ---------------------------
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max: parseInt(process.env.RATE_LIMIT_MAX || '200'),
  message: { success: false, message: 'Too many requests. Try again later.' }
});
const authLimiter = rateLimit({ windowMs: 15*60*1000, max: 10, message: { success: false, message: 'Too many attempts. Try again in 15 min.' } });
app.use('/api', limiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// --- File upload endpoint --------------------
const UPLOAD_FOLDERS = { product: 'products', products: 'products', logo: 'logos', logos: 'logos', avatar: 'avatars', avatars: 'avatars', banner: 'banners', banners: 'banners', invoice: 'invoices', invoices: 'invoices' };
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const sub = UPLOAD_FOLDERS[req.query.type] || 'products';
    cb(null, path.join(UPLOAD_PATH, sub));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE || '10485760') },
  fileFilter: (req, file, cb) => {
    const extOk = /\.(jpg|jpeg|png|gif|webp|pdf)$/i.test(path.extname(file.originalname));
    const mimeOk = /^(image\/(jpeg|png|gif|webp)|application\/pdf)$/i.test(file.mimetype);
    (extOk && mimeOk) ? cb(null, true) : cb(new Error('Only JPG, PNG, GIF, WebP images and PDFs allowed'));
  }
});

app.post('/api/upload', authenticate, (req, res, next) => {
  const sub = UPLOAD_FOLDERS[req.query.type] || 'products';
  if (['products', 'banners', 'invoices'].includes(sub) && !['admin', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Admin access required to upload storefront assets' });
  }
  next();
}, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });
  const sub = UPLOAD_FOLDERS[req.query.type] || 'products';
  const url = `${req.protocol}://${req.get('host')}/uploads/${sub}/${req.file.filename}`;
  res.json({ success: true, url, filename: req.file.filename, size: req.file.size });
});

// --- API Routes ------------------------------
app.use('/api/auth',     authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart',     cartRoutes);
app.use('/api/orders',   orderRoutes);
app.use('/api/quotes',   quotesRoutes);
app.use('/api/contact',  contactRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/admin',    adminRoutes);

// --- Health check ----------------------------
app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'OK', service: 'CONVOC Backend API', version: '1.0.0', timestamp: new Date().toISOString() });
});

// --- Public settings & CMS -------------------
app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  res.json({ success: true, settings: rows.reduce((a, r) => { a[r.key] = r.value; return a; }, {}) });
});

app.get('/api/cms/storefront', (req, res) => {
  const settingsRows = db.prepare('SELECT key, value FROM settings').all();
  const settings = settingsRows.reduce((a, r) => { a[r.key] = r.value; return a; }, {});
  const banners = db.prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all();
  const testimonials = db.prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all();
  const brand_partners = db.prepare('SELECT * FROM brand_partners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all();
  const categories = db.prepare(`
    SELECT c.*, COUNT(p.id) as product_count
    FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
    WHERE c.is_active = 1 GROUP BY c.id ORDER BY c.sort_order ASC, c.id ASC
  `).all();
  const print_options = db.prepare('SELECT * FROM print_options WHERE is_active = 1 ORDER BY id ASC').all();
  res.json({ success: true, settings, banners, testimonials, brand_partners, categories, print_options });
});

app.get('/api/banners', (req, res) => {
  res.json({ success: true, banners: db.prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all() });
});

app.get('/api/testimonials', (req, res) => {
  res.json({ success: true, testimonials: db.prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all() });
});

app.get('/api/brand-partners', (req, res) => {
  res.json({ success: true, brand_partners: db.prepare('SELECT * FROM brand_partners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all() });
});

// --- 404 / Error handlers --------------------
app.use((req, res) => res.status(404).json({ success: false, message: `${req.method} ${req.path} not found` }));
app.use((err, req, res, next) => {
  console.error('ERROR:', err.message);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: 'File too large. Max 10MB.' });
  res.status(err.status || 500).json({ success: false, message: err.message || 'Internal server error' });
});

// --- Start -----------------------------------
app.listen(PORT, () => {
  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║     CONVOC BACKEND API  — RUNNING        ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║  URL:  http://localhost:${PORT}              ║`);
  console.log('║  DB:   SQLite -> database/convoc.db      ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log('║  /api/auth      /api/products            ║');
  console.log('║  /api/cart      /api/orders              ║');
  console.log('║  /api/quotes    /api/contact             ║');
  console.log('║  /api/wishlist  /api/admin               ║');
  console.log('║  /api/health    /api/upload              ║');
  console.log('╚══════════════════════════════════════════╝\n');
});

module.exports = app;
