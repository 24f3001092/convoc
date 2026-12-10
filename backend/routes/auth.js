// =============================================
// CONVOC — Auth Routes
// routes/auth.js
// =============================================

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { generateToken, authenticate } = require('../middleware/auth');

// ─── REGISTER ────────────────────────────────
// POST /api/auth/register
router.post('/register', (req, res) => {
  try {
    const { name, email, phone, password, company, gst_number } = req.body;

    if (!name || !email || !password)
      return res.status(400).json({ success: false, message: 'Name, email and password are required' });

    if (password.length < 6)
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase().trim());
    if (existing)
      return res.status(409).json({ success: false, message: 'Email already registered' });

    const hash = bcrypt.hashSync(password, 10);
    const uuid = uuidv4();

    const result = db.prepare(`
      INSERT INTO users (uuid, name, email, phone, password, company, gst_number)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(uuid, name.trim(), email.toLowerCase().trim(), phone || null, hash, company || null, gst_number || null);

    const user = db.prepare('SELECT id, uuid, name, email, phone, role, company FROM users WHERE id = ?').get(result.lastInsertRowid);
    const token = generateToken(user.id);

    res.status(201).json({ success: true, message: 'Account created successfully', token, user });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Registration failed', error: err.message });
  }
});

// ─── LOGIN ────────────────────────────────────
// POST /api/auth/login
router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return res.status(400).json({ success: false, message: 'Email and password required' });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase().trim());
    if (!user)
      return res.status(401).json({ success: false, message: 'Invalid email or password' });

    const valid = bcrypt.compareSync(password, user.password);
    if (!valid)
      return res.status(401).json({ success: false, message: 'Invalid email or password' });

    const token = generateToken(user.id);
    const { password: _, reset_token: __, ...safeUser } = user;

    res.json({ success: true, message: 'Login successful', token, user: safeUser });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Login failed', error: err.message });
  }
});

// ─── GET CURRENT USER (/me) ──────────────────
// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  res.json({ success: true, user: req.user });
});

// GET /api/auth/admin-status
router.get('/admin-status', (req, res) => {
  const adminCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get().c;
  res.json({
    success: true,
    admin_exists: adminCount > 0,
    bootstrap_configured: Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD),
    jwt_configured: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16),
  });
});

// ─── GET PROFILE ─────────────────────────────
// GET /api/auth/profile
router.get('/profile', authenticate, (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, uuid, name, email, phone, role, company, gst_number, avatar, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);

    const addresses = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC').all(req.user.id);
    const orderCount = db.prepare('SELECT COUNT(*) as c FROM orders WHERE user_id = ?').get(req.user.id).c;
    const wishCount = db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id = ?').get(req.user.id).c;

    res.json({ success: true, user: { ...user, addresses, orderCount, wishCount } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to get profile', error: err.message });
  }
});

// ─── UPDATE PROFILE ───────────────────────────
// PUT /api/auth/profile
router.put('/profile', authenticate, (req, res) => {
  try {
    const { name, phone, company, gst_number } = req.body;
    db.prepare(`
      UPDATE users SET name = ?, phone = ?, company = ?, gst_number = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name || req.user.name, phone || null, company || null, gst_number || null, req.user.id);

    const user = db.prepare('SELECT id, uuid, name, email, phone, role, company, gst_number FROM users WHERE id = ?').get(req.user.id);
    res.json({ success: true, message: 'Profile updated', user });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Update failed', error: err.message });
  }
});

// ─── CHANGE PASSWORD ─────────────────────────
// PUT /api/auth/change-password
router.put('/change-password', authenticate, (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = db.prepare('SELECT password FROM users WHERE id = ?').get(req.user.id);

    if (!bcrypt.compareSync(currentPassword, user.password))
      return res.status(400).json({ success: false, message: 'Current password is incorrect' });

    if (newPassword.length < 6)
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });

    const hash = bcrypt.hashSync(newPassword, 10);
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, req.user.id);

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── ADD ADDRESS ─────────────────────────────
// POST /api/auth/addresses
router.post('/addresses', authenticate, (req, res) => {
  try {
    const { label, name, phone, line1, line2, city, state, pincode, is_default } = req.body;

    if (is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.id);
    }

    const result = db.prepare(`
      INSERT INTO addresses (user_id, label, name, phone, line1, line2, city, state, pincode, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, label || 'Home', name, phone, line1, line2 || null, city, state, pincode, is_default ? 1 : 0);

    const address = db.prepare('SELECT * FROM addresses WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ success: true, message: 'Address added', address });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// ─── GET ADDRESSES ────────────────────────────
// GET /api/auth/addresses
router.get('/addresses', authenticate, (req, res) => {
  const addresses = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC').all(req.user.id);
  res.json({ success: true, addresses });
});

// ─── DELETE ADDRESS ───────────────────────────
// DELETE /api/auth/addresses/:id
router.delete('/addresses/:id', authenticate, (req, res) => {
  db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ success: true, message: 'Address deleted' });
});

module.exports = router;
