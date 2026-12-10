// =============================================
// CONVOC Worker — Shopping Cart Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { resolveAuthUser } from '../lib/auth.js';
import { getBulkPrice, validateCoupon, cleanText, isSafeUrl } from '../lib/helpers.js';

function resolveGuestSessionId(request) {
  const raw = cleanText(request.headers.get('X-Session-Id'), 80);
  if (!raw || raw === 'guest' || raw.length < 8) {
    return 'sess_' + crypto.randomUUID();
  }
  return raw;
}

async function getOrCreateCart(db, userId, sessionId) {
  let cart = null;
  if (userId) {
    cart = await db.prepare('SELECT * FROM carts WHERE user_id = ?').bind(userId).first();
    if (!cart) {
      const r = await db.prepare('INSERT INTO carts (user_id) VALUES (?)').bind(userId).run();
      cart = await db.prepare('SELECT * FROM carts WHERE id = ?').bind(r.meta.last_row_id).first();
    }
  } else {
    cart = await db.prepare('SELECT * FROM carts WHERE session_id = ? AND user_id IS NULL').bind(sessionId).first();
    if (!cart) {
      const r = await db.prepare('INSERT INTO carts (session_id) VALUES (?)').bind(sessionId).run();
      cart = await db.prepare('SELECT * FROM carts WHERE id = ?').bind(r.meta.last_row_id).first();
    }
  }
  return cart;
}

async function getCartWithItems(db, cartId) {
  const { results } = await db
    .prepare(
      `SELECT ci.*, p.name, p.slug, p.base_price, p.moq,
              c.slug as category_slug,
              v.color_name, v.color_hex, v.size,
              po.name as print_name, po.price_per_unit as print_price,
              (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) as image
       FROM cart_items ci
       JOIN products p ON ci.product_id = p.id
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN product_variants v ON ci.variant_id = v.id
       LEFT JOIN print_options po ON ci.print_option_id = po.id
       WHERE ci.cart_id = ?
       ORDER BY ci.id ASC`
    )
    .bind(cartId)
    .all();

  const items = results || [];
  const subtotal = Math.round(items.reduce((sum, i) => sum + Number(i.unit_price) * Number(i.quantity), 0) * 100) / 100;
  const item_count = items.reduce((s, i) => s + Number(i.quantity), 0);
  return { items, subtotal, item_count };
}

export async function handleCartRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;

  if (!path.startsWith('/api/cart')) return null;

  const user = await resolveAuthUser(request, env);
  const sessionId = resolveGuestSessionId(request);

  // GET /api/cart
  if (method === 'GET' && path === '/api/cart') {
    const cart = await getOrCreateCart(db, user?.id, sessionId);
    const data = await getCartWithItems(db, cart.id);
    return jsonResponse({ success: true, cart_id: cart.id, session_id: sessionId, ...data });
  }

  // POST /api/cart/add
  if (method === 'POST' && path === '/api/cart/add') {
    const body = await readJsonBody(request);
    const product_id = parseInt(body.product_id, 10);
    const variant_id = body.variant_id ? parseInt(body.variant_id, 10) : null;
    const print_option_id = body.print_option_id ? parseInt(body.print_option_id, 10) : null;
    const quantity = Math.max(1, parseInt(body.quantity || '1', 10));
    const print_text = cleanText(body.print_text, 200);
    const print_logo_url = cleanText(body.print_logo_url, 500);
    const custom_note = cleanText(body.custom_note, 500);

    if (print_logo_url && !isSafeUrl(print_logo_url, false)) {
      return errResponse('Invalid print_logo_url', 400);
    }

    if (!product_id) return errResponse('product_id is required', 400);

    const product = await db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').bind(product_id).first();
    if (!product) return errResponse('Product not found', 404);

    if (variant_id) {
      const variant = await db
        .prepare('SELECT id, stock FROM product_variants WHERE id = ? AND product_id = ?')
        .bind(variant_id, product_id)
        .first();
      if (!variant) return errResponse('Selected variant does not belong to this product', 400);
    }

    let printPrice = 0;
    if (print_option_id) {
      const po = await db.prepare('SELECT price_per_unit FROM print_options WHERE id = ? AND is_active = 1').bind(print_option_id).first();
      if (!po) return errResponse('Invalid print option', 400);
      printPrice = Number(po.price_per_unit || 0);
    }

    const cart = await getOrCreateCart(db, user?.id, sessionId);
    const existing = await db
      .prepare(
        `SELECT id, quantity FROM cart_items
         WHERE cart_id = ? AND product_id = ?
           AND COALESCE(variant_id, 0) = COALESCE(?, 0)
           AND COALESCE(print_option_id, 0) = COALESCE(?, 0)
           AND COALESCE(print_text, '') = COALESCE(?, '')`
      )
      .bind(cart.id, product_id, variant_id, print_option_id, print_text || '')
      .first();

    const newQty = (existing?.quantity || 0) + quantity;
    const bulkPrice = await getBulkPrice(db, product_id, newQty);
    const unitPrice = (bulkPrice ?? Number(product.base_price)) + printPrice;

    if (existing) {
      await db
        .prepare('UPDATE cart_items SET quantity = ?, unit_price = ? WHERE id = ?')
        .bind(newQty, unitPrice, existing.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, print_option_id, print_text, print_logo_url, custom_note, unit_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(cart.id, product_id, variant_id, quantity, print_option_id, print_text, print_logo_url, custom_note, unitPrice)
        .run();
    }

    await db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").bind(cart.id).run();
    const data = await getCartWithItems(db, cart.id);
    return jsonResponse({ success: true, message: 'Added to cart', ...data });
  }

  // PUT /api/cart/item/:id
  const itemMatch = path.match(/^\/api\/cart\/item\/(\d+)$/);
  if (itemMatch && method === 'PUT') {
    const itemId = parseInt(itemMatch[1], 10);
    const body = await readJsonBody(request);
    const quantity = parseInt(body.quantity, 10);
    if (!quantity || quantity < 1) return errResponse('Quantity must be at least 1', 400);

    const cart = await getOrCreateCart(db, user?.id, sessionId);
    const item = await db.prepare('SELECT * FROM cart_items WHERE id = ? AND cart_id = ?').bind(itemId, cart.id).first();
    if (!item) return errResponse('Cart item not found', 404);

    const product = await db.prepare('SELECT base_price FROM products WHERE id = ?').bind(item.product_id).first();
    const bulkPrice = await getBulkPrice(db, item.product_id, quantity);
    let printPrice = 0;
    if (item.print_option_id) {
      const po = await db.prepare('SELECT price_per_unit FROM print_options WHERE id = ?').bind(item.print_option_id).first();
      printPrice = Number(po?.price_per_unit || 0);
    }

    const unitPrice = (bulkPrice ?? Number(product.base_price)) + printPrice;
    await db.prepare('UPDATE cart_items SET quantity = ?, unit_price = ? WHERE id = ?').bind(quantity, unitPrice, itemId).run();

    const data = await getCartWithItems(db, cart.id);
    return jsonResponse({ success: true, ...data });
  }

  // DELETE /api/cart/item/:id
  if (itemMatch && method === 'DELETE') {
    const itemId = parseInt(itemMatch[1], 10);
    const cart = await getOrCreateCart(db, user?.id, sessionId);
    const item = await db.prepare('SELECT id FROM cart_items WHERE id = ? AND cart_id = ?').bind(itemId, cart.id).first();
    if (!item) return errResponse('Cart item not found', 404);

    await db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').bind(itemId, cart.id).run();
    const data = await getCartWithItems(db, cart.id);
    return jsonResponse({ success: true, message: 'Item removed', ...data });
  }

  // DELETE /api/cart
  if (method === 'DELETE' && path === '/api/cart') {
    const cart = await getOrCreateCart(db, user?.id, sessionId);
    await db.prepare('DELETE FROM cart_items WHERE cart_id = ?').bind(cart.id).run();
    return jsonResponse({ success: true, message: 'Cart cleared', items: [], subtotal: 0, item_count: 0 });
  }

  // POST /api/cart/coupon
  if (method === 'POST' && path === '/api/cart/coupon') {
    const body = await readJsonBody(request);
    const code = cleanText(body.code, 40);
    if (!code) return errResponse('Coupon code is required', 400);

    const cart = await getOrCreateCart(db, user?.id, sessionId);
    const { subtotal } = await getCartWithItems(db, cart.id);
    const { coupon, discount, error } = await validateCoupon(db, code, subtotal);
    if (error) return errResponse(error, 400);

    return jsonResponse({
      success: true,
      message: `Coupon applied! You save ₹${discount.toFixed(2)}`,
      coupon: { code: coupon.code, type: coupon.type, value: coupon.value, discount },
    });
  }

  return null;
}
