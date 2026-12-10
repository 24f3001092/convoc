// =============================================
// CONVOC Worker — Corporate Quotes Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { cleanText, isValidEmail, isValidPhone, isValidGST } from '../lib/helpers.js';
import { sendQuoteAck } from '../lib/email.js';

export async function handleQuoteRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;

  // POST /api/quotes
  if (method === 'POST' && path === '/api/quotes') {
    const body = await readJsonBody(request);
    const company_name = cleanText(body.company_name, 160);
    const contact_name = cleanText(body.contact_name, 120);
    const email = cleanText(body.email, 160)?.toLowerCase();
    const phone = cleanText(body.phone, 24);
    const gst_number = body.gst_number ? cleanText(body.gst_number, 20).toUpperCase() : null;

    if (!company_name || !contact_name || !email || !phone) {
      return errResponse('company_name, contact_name, email and phone are required', 400);
    }
    if (!isValidEmail(email)) return errResponse('Invalid email address', 400);
    if (!isValidPhone(phone)) return errResponse('Invalid phone number', 400);
    if (gst_number && !isValidGST(gst_number)) return errResponse('Invalid GSTIN format', 400);

    const uuid = crypto.randomUUID();
    const res = await db
      .prepare(
        `INSERT INTO corporate_quotes
           (uuid, company_name, contact_name, email, phone, gst_number, product_type, quantity, customisation, budget, delivery_date, message, logo_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        uuid,
        company_name,
        contact_name,
        email,
        phone,
        gst_number,
        cleanText(body.product_type, 120),
        body.quantity ? parseInt(body.quantity, 10) : null,
        cleanText(body.customisation, 120),
        cleanText(body.budget, 80),
        cleanText(body.delivery_date, 40),
        cleanText(body.message, 2000),
        cleanText(body.logo_url, 500)
      )
      .run();

    const quote = await db.prepare('SELECT * FROM corporate_quotes WHERE id = ?').bind(res.meta.last_row_id).first();
    await sendQuoteAck(env, quote);

    return jsonResponse(
      {
        success: true,
        message: 'Quote request received! Our corporate team will respond within 2 hours.',
        quote_reference: uuid,
        quote,
      },
      201
    );
  }

  // GET /api/quotes/track/:uuid
  const trackMatch = path.match(/^\/api\/quotes\/track\/([^/]+)$/);
  if (method === 'GET' && trackMatch) {
    const uuid = decodeURIComponent(trackMatch[1]);
    const quote = await db
      .prepare('SELECT uuid, company_name, contact_name, product_type, quantity, status, created_at, quoted_price FROM corporate_quotes WHERE uuid = ?')
      .bind(uuid)
      .first();
    if (!quote) return errResponse('Quote not found', 404);
    return jsonResponse({ success: true, quote });
  }

  return null;
}
