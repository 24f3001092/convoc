// =============================================
// CONVOC Worker — Auth & Customer Account Routes
// =============================================

import { hashPassword, verifyPassword, signJwt } from '../lib/crypto.js';
import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { requireAuth } from '../lib/auth.js';
import { isValidEmail, isValidPhone, isValidGST, cleanText } from '../lib/helpers.js';

async function mergeGuestCart(db, userId, sessionId) {
  if (!sessionId || sessionId === 'guest') return;
  const guestCart = await db.prepare('SELECT id FROM carts WHERE session_id = ? AND user_id IS NULL').bind(sessionId).first();
  if (!guestCart) return;

  let userCart = await db.prepare('SELECT id FROM carts WHERE user_id = ?').bind(userId).first();
  if (!userCart) {
    await db.prepare('UPDATE carts SET user_id = ?, session_id = NULL WHERE id = ?').bind(userId, guestCart.id).run();
    return;
  }

  const { results: guestItems } = await db.prepare('SELECT * FROM cart_items WHERE cart_id = ?').bind(guestCart.id).all();
  for (const gi of guestItems || []) {
    const existing = await db
      .prepare(
        `SELECT id, quantity FROM cart_items
         WHERE cart_id = ? AND product_id = ? AND COALESCE(variant_id, 0) = COALESCE(?, 0) AND COALESCE(print_option_id, 0) = COALESCE(?, 0)`
      )
      .bind(userCart.id, gi.product_id, gi.variant_id, gi.print_option_id)
      .first();

    if (existing) {
      await db.prepare('UPDATE cart_items SET quantity = quantity + ? WHERE id = ?').bind(gi.quantity, existing.id).run();
    } else {
      await db
        .prepare(
          `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, print_option_id, print_text, print_logo_url, custom_note, unit_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(userCart.id, gi.product_id, gi.variant_id, gi.quantity, gi.print_option_id, gi.print_text, gi.print_logo_url, gi.custom_note, gi.unit_price)
        .run();
    }
  }
  await db.prepare('DELETE FROM carts WHERE id = ?').bind(guestCart.id).run();
}

export async function handleAuthRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;

  // GET /api/auth/admin-status (safe readiness check; exposes zero credentials)
  if (method === 'GET' && path === '/api/auth/admin-status') {
    const adminRow = await db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").first();
    return jsonResponse({
      success: true,
      admin_exists: (adminRow?.c || 0) > 0,
      bootstrap_configured: Boolean(env.ADMIN_EMAIL && env.ADMIN_PASSWORD && String(env.ADMIN_PASSWORD).length >= 8),
      jwt_configured: Boolean(env.JWT_SECRET && String(env.JWT_SECRET).length >= 16),
    });
  }

  // POST /api/auth/register
  if (method === 'POST' && path === '/api/auth/register') {
    if (!env.JWT_SECRET || String(env.JWT_SECRET).length < 16) {
      return errResponse('Server authentication secret (JWT_SECRET) is not configured', 503);
    }
    const body = await readJsonBody(request);
    const name = cleanText(body.name, 120);
    const email = cleanText(body.email, 160)?.toLowerCase();
    const phone = cleanText(body.phone, 24);
    const password = String(body.password || '');
    const company = cleanText(body.company, 160);
    const gst_number = cleanText(body.gst_number, 20)?.toUpperCase() || null;

    if (!name || !email || !password) {
      return errResponse('Name, email and password are required', 400);
    }
    if (!isValidEmail(email)) {
      return errResponse('Please enter a valid email address', 400);
    }
    if (password.length < 6) {
      return errResponse('Password must be at least 6 characters', 400);
    }
    if (phone && !isValidPhone(phone)) {
      return errResponse('Please enter a valid phone number', 400);
    }
    if (gst_number && !isValidGST(gst_number)) {
      return errResponse('Invalid GSTIN format', 400);
    }

    const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
      return errResponse('Email already registered', 409);
    }

    const hash = await hashPassword(password);
    const uuid = crypto.randomUUID();
    const res = await db
      .prepare(
        `INSERT INTO users (uuid, name, email, phone, password, company, gst_number)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(uuid, name, email, phone || null, hash, company || null, gst_number)
      .run();

    const userId = res.meta.last_row_id;
    const sessionId = request.headers.get('X-Session-Id');
    await mergeGuestCart(db, userId, sessionId);

    const user = await db
      .prepare('SELECT id, uuid, name, email, phone, role, company, gst_number FROM users WHERE id = ?')
      .bind(userId)
      .first();

    const token = await signJwt({ id: user.id, role: user.role }, env.JWT_SECRET, env.JWT_EXPIRES_IN || '7d');
    return jsonResponse({ success: true, message: 'Account created successfully', token, user }, 201);
  }

  // POST /api/auth/login
  if (method === 'POST' && path === '/api/auth/login') {
    if (!env.JWT_SECRET || String(env.JWT_SECRET).length < 16) {
      return errResponse('Server authentication secret (JWT_SECRET) is not configured', 503);
    }
    const body = await readJsonBody(request);
    const email = cleanText(body.email, 160)?.toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      return errResponse('Email and password required', 400);
    }

    let user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();

    // Secure first-time admin bootstrap from Worker Secrets ONLY when zero admins exist in D1
    const adminCountRow = await db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").first();
    const adminExists = (adminCountRow?.c || 0) > 0;

    if (!adminExists && env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
      const configuredAdminEmail = env.ADMIN_EMAIL.toLowerCase().trim();
      if (email === configuredAdminEmail && password === env.ADMIN_PASSWORD) {
        if (user) {
          return errResponse(
            'A customer account already uses ADMIN_EMAIL. Use a dedicated ADMIN_EMAIL secret to bootstrap the first administrator.',
            409
          );
        }
        const hash = await hashPassword(password);
        const res = await db
          .prepare(
            `INSERT INTO users (uuid, name, email, phone, password, role, is_verified)
             VALUES (?, 'CONVOC Admin', ?, NULL, ?, 'admin', 1)`
          )
          .bind(crypto.randomUUID(), email, hash)
          .run();
        user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(res.meta.last_row_id).first();
      }
    }

    if (!user) {
      if (!adminExists && (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD)) {
        return errResponse(
          'No administrator account exists yet and ADMIN_EMAIL / ADMIN_PASSWORD secrets are not configured.',
          503
        );
      }
      return errResponse('Invalid email or password', 401);
    }

    const valid = await verifyPassword(password, user.password);
    if (!valid) {
      return errResponse('Invalid email or password', 401);
    }

    const sessionId = request.headers.get('X-Session-Id');
    await mergeGuestCart(db, user.id, sessionId);

    const token = await signJwt({ id: user.id, role: user.role }, env.JWT_SECRET, env.JWT_EXPIRES_IN || '7d');
    const { password: _, reset_token: __, ...safeUser } = user;
    return jsonResponse({ success: true, message: 'Login successful', token, user: safeUser });
  }

  // GET /api/auth/me
  if (method === 'GET' && path === '/api/auth/me') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;
    return jsonResponse({ success: true, user });
  }

  // GET /api/auth/profile
  if (method === 'GET' && path === '/api/auth/profile') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const fullUser = await db
      .prepare('SELECT id, uuid, name, email, phone, role, company, gst_number, avatar, created_at FROM users WHERE id = ?')
      .bind(user.id)
      .first();
    const { results: addresses } = await db
      .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC')
      .bind(user.id)
      .all();
    const orderCount = (await db.prepare('SELECT COUNT(*) as c FROM orders WHERE user_id = ?').bind(user.id).first())?.c || 0;
    const wishCount = (await db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id = ?').bind(user.id).first())?.c || 0;

    return jsonResponse({
      success: true,
      user: { ...fullUser, addresses: addresses || [], orderCount, wishCount },
    });
  }

  // PUT /api/auth/profile
  if (method === 'PUT' && path === '/api/auth/profile') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const body = await readJsonBody(request);
    const name = cleanText(body.name, 120) || user.name;
    const phone = body.phone ? cleanText(body.phone, 24) : null;
    const company = body.company ? cleanText(body.company, 160) : null;
    const gst_number = body.gst_number ? cleanText(body.gst_number, 20).toUpperCase() : null;

    if (phone && !isValidPhone(phone)) return errResponse('Invalid phone number', 400);
    if (gst_number && !isValidGST(gst_number)) return errResponse('Invalid GSTIN format', 400);

    await db
      .prepare(
        `UPDATE users SET name = ?, phone = ?, company = ?, gst_number = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(name, phone, company, gst_number, user.id)
      .run();

    const updated = await db
      .prepare('SELECT id, uuid, name, email, phone, role, company, gst_number, avatar FROM users WHERE id = ?')
      .bind(user.id)
      .first();
    return jsonResponse({ success: true, message: 'Profile updated', user: updated });
  }

  // PUT /api/auth/change-password
  if (method === 'PUT' && path === '/api/auth/change-password') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const body = await readJsonBody(request);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');

    const row = await db.prepare('SELECT password FROM users WHERE id = ?').bind(user.id).first();
    const ok = await verifyPassword(currentPassword, row?.password);
    if (!ok) return errResponse('Current password is incorrect', 400);
    if (newPassword.length < 6) return errResponse('New password must be at least 6 characters', 400);

    const hash = await hashPassword(newPassword);
    await db.prepare("UPDATE users SET password = ?, updated_at = datetime('now') WHERE id = ?").bind(hash, user.id).run();
    return jsonResponse({ success: true, message: 'Password changed successfully' });
  }

  // GET /api/auth/addresses
  if (method === 'GET' && path === '/api/auth/addresses') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;
    const { results: addresses } = await db
      .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC')
      .bind(user.id)
      .all();
    return jsonResponse({ success: true, addresses: addresses || [] });
  }

  // POST /api/auth/addresses
  if (method === 'POST' && path === '/api/auth/addresses') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const body = await readJsonBody(request);
    const label = cleanText(body.label, 40) || 'Office';
    const name = cleanText(body.name, 120);
    const phone = cleanText(body.phone, 24);
    const line1 = cleanText(body.line1, 240);
    const line2 = cleanText(body.line2, 240);
    const city = cleanText(body.city, 100);
    const state = cleanText(body.state, 100);
    const pincode = cleanText(body.pincode, 16);
    const isDefault = body.is_default ? 1 : 0;

    if (!name || !phone || !line1 || !city || !state || !pincode) {
      return errResponse('Name, phone, address line 1, city, state, and pincode are required', 400);
    }

    if (isDefault) {
      await db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').bind(user.id).run();
    }

    const res = await db
      .prepare(
        `INSERT INTO addresses (user_id, label, name, phone, line1, line2, city, state, pincode, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(user.id, label, name, phone, line1, line2 || null, city, state, pincode, isDefault)
      .run();

    const address = await db.prepare('SELECT * FROM addresses WHERE id = ?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, message: 'Address added', address }, 201);
  }

  // PUT /api/auth/addresses/:id
  const addrMatch = path.match(/^\/api\/auth\/addresses\/(\d+)$/);
  if (addrMatch && method === 'PUT') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const id = parseInt(addrMatch[1], 10);
    const existing = await db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!existing) return errResponse('Address not found', 404);

    const body = await readJsonBody(request);
    const isDefault = body.is_default ? 1 : 0;
    if (isDefault) {
      await db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').bind(user.id).run();
    }

    await db
      .prepare(
        `UPDATE addresses SET label = ?, name = ?, phone = ?, line1 = ?, line2 = ?, city = ?, state = ?, pincode = ?, is_default = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        cleanText(body.label, 40) || existing.label,
        cleanText(body.name, 120) || existing.name,
        cleanText(body.phone, 24) || existing.phone,
        cleanText(body.line1, 240) || existing.line1,
        body.line2 !== undefined ? cleanText(body.line2, 240) : existing.line2,
        cleanText(body.city, 100) || existing.city,
        cleanText(body.state, 100) || existing.state,
        cleanText(body.pincode, 16) || existing.pincode,
        isDefault,
        id,
        user.id
      )
      .run();

    const address = await db.prepare('SELECT * FROM addresses WHERE id = ?').bind(id).first();
    return jsonResponse({ success: true, message: 'Address updated', address });
  }

  // DELETE /api/auth/addresses/:id
  if (addrMatch && method === 'DELETE') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;
    const id = parseInt(addrMatch[1], 10);
    await db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    return jsonResponse({ success: true, message: 'Address deleted' });
  }

  return null;
}
