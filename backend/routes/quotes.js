// =============================================
// CONVOC — Corporate Quotes Routes
// routes/quotes.js
// =============================================

const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

const { sendQuoteAck } = require('../utils/email');

// POST /api/quotes — Submit a corporate quote request
router.post('/', (req, res) => {
  try {
    const {
      company_name, contact_name, email, phone,
      gst_number, product_type, quantity,
      customisation, budget, delivery_date, message, logo_url
    } = req.body;

    if (!company_name || !contact_name || !email || !phone)
      return res.status(400).json({ success: false, message: 'company_name, contact_name, email and phone are required' });

    const uuid = uuidv4();
    const result = db.prepare(`
      INSERT INTO corporate_quotes
        (uuid, company_name, contact_name, email, phone,
         gst_number, product_type, quantity, customisation,
         budget, delivery_date, message, logo_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuid, company_name, contact_name, email, phone,
      gst_number || null, product_type || null, quantity || null,
      customisation || null, budget || null,
      delivery_date || null, message || null, logo_url || null
    );

    const quote = db.prepare('SELECT * FROM corporate_quotes WHERE id=?').get(result.lastInsertRowid);
    sendQuoteAck(quote).catch(() => {});
    res.status(201).json({
      success: true,
      message: 'Quote request received! Our team will contact you within 2 hours.',
      quote_reference: uuid,
      quote
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to submit quote', error: err.message });
  }
});

// GET /api/quotes/:uuid — Track quote status (public)
router.get('/track/:uuid', (req, res) => {
  const quote = db.prepare('SELECT uuid, company_name, contact_name, status, created_at, quoted_price FROM corporate_quotes WHERE uuid=?').get(req.params.uuid);
  if (!quote) return res.status(404).json({ success: false, message: 'Quote not found' });
  res.json({ success: true, quote });
});

module.exports = router;


// =============================================
// CONVOC — Contact Routes
// routes/contact.js
// =============================================
// Exported below as second module
