// =============================================
// CONVOC — Contact Routes
// routes/contact.js
// =============================================

const router = require('express').Router();
const { db } = require('../database/db');
const { sendContactAlert } = require('../utils/email');

// POST /api/contact — Submit contact form
router.post('/', (req, res) => {
  try {
    const { name, email, phone, company, subject, message } = req.body;

    if (!name || !email || !message)
      return res.status(400).json({ success: false, message: 'name, email and message are required' });

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email))
      return res.status(400).json({ success: false, message: 'Invalid email address' });

    const result = db.prepare(`
      INSERT INTO contact_messages (name, email, phone, company, subject, message)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      name.trim(), email.trim().toLowerCase(),
      phone || null, company || null,
      subject || 'General Enquiry', message.trim()
    );

    sendContactAlert({ name, email, phone, company, subject: subject || 'General Enquiry', message }).catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Message sent successfully! We will respond within 2 hours.',
      id: result.lastInsertRowid
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to send message', error: err.message });
  }
});

// POST /api/contact/newsletter — Newsletter subscription
router.post('/newsletter', (req, res) => {
  try {
    const { email, name } = req.body;
    if (!email)
      return res.status(400).json({ success: false, message: 'Email is required' });

    const existing = db.prepare('SELECT * FROM newsletter WHERE email=?').get(email.toLowerCase().trim());
    if (existing) {
      if (!existing.is_active) {
        db.prepare('UPDATE newsletter SET is_active=1 WHERE email=?').run(email.toLowerCase().trim());
        return res.json({ success: true, message: 'Welcome back! You are subscribed.' });
      }
      return res.json({ success: true, message: 'You are already subscribed!' });
    }

    db.prepare('INSERT INTO newsletter (email, name) VALUES (?, ?)').run(email.toLowerCase().trim(), name || null);
    res.status(201).json({ success: true, message: 'Subscribed successfully! Thank you.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed', error: err.message });
  }
});

// POST /api/contact/newsletter/unsubscribe
router.post('/newsletter/unsubscribe', (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: 'Email required' });
  db.prepare('UPDATE newsletter SET is_active=0 WHERE email=?').run(email.toLowerCase().trim());
  res.json({ success: true, message: 'Unsubscribed successfully.' });
});

module.exports = router;
