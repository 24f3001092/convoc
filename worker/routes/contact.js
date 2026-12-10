// =============================================
// CONVOC Worker — Contact & Newsletter Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { cleanText, isValidEmail } from '../lib/helpers.js';
import { sendContactAlert } from '../lib/email.js';

export async function handleContactRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;

  // POST /api/contact
  if (method === 'POST' && path === '/api/contact') {
    const body = await readJsonBody(request);
    const name = cleanText(body.name, 120);
    const email = cleanText(body.email, 160)?.toLowerCase();
    const message = cleanText(body.message, 4000);

    if (!name || !email || !message) {
      return errResponse('name, email and message are required', 400);
    }
    if (!isValidEmail(email)) {
      return errResponse('Invalid email address', 400);
    }

    const res = await db
      .prepare(
        `INSERT INTO contact_messages (name, email, phone, company, subject, message)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        name,
        email,
        cleanText(body.phone, 24),
        cleanText(body.company, 160),
        cleanText(body.subject, 160) || 'General Enquiry',
        message
      )
      .run();

    await sendContactAlert(env, {
      name,
      email,
      phone: body.phone,
      company: body.company,
      subject: body.subject || 'General Enquiry',
      message,
    });

    return jsonResponse(
      {
        success: true,
        message: 'Message sent successfully! We will respond within 2 hours.',
        id: res.meta.last_row_id,
      },
      201
    );
  }

  // POST /api/contact/newsletter
  if (method === 'POST' && path === '/api/contact/newsletter') {
    const body = await readJsonBody(request);
    const email = cleanText(body.email, 160)?.toLowerCase();
    const name = cleanText(body.name, 120);

    if (!email || !isValidEmail(email)) {
      return errResponse('Please enter a valid email address', 400);
    }

    const existing = await db.prepare('SELECT * FROM newsletter WHERE email = ?').bind(email).first();
    if (existing) {
      if (!existing.is_active) {
        await db.prepare('UPDATE newsletter SET is_active = 1 WHERE email = ?').bind(email).run();
        return jsonResponse({ success: true, message: 'Welcome back! You are subscribed.' });
      }
      return jsonResponse({ success: true, message: 'You are already subscribed!' });
    }

    await db.prepare('INSERT INTO newsletter (email, name, source) VALUES (?, ?, ?)').bind(email, name, 'website').run();
    return jsonResponse({ success: true, message: 'Subscribed successfully! Thank you.' }, 201);
  }

  // POST /api/contact/newsletter/unsubscribe
  if (method === 'POST' && path === '/api/contact/newsletter/unsubscribe') {
    const body = await readJsonBody(request);
    const email = cleanText(body.email, 160)?.toLowerCase();
    if (!email) return errResponse('Email required', 400);
    await db.prepare('UPDATE newsletter SET is_active = 0 WHERE email = ?').bind(email).run();
    return jsonResponse({ success: true, message: 'Unsubscribed successfully.' });
  }

  return null;
}
