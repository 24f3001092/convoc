// =============================================
// CONVOC Worker — Wishlist Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { requireAuth } from '../lib/auth.js';
import { getBulkPrice } from '../lib/helpers.js';

export async function handleWishlistRoutes(request, env, path) {
  if (!path.startsWith('/api/wishlist')) return null;

  const { user, response } = await requireAuth(request, env);
  if (response) return response;

  const method = request.method;
  const db = env.DB;

  // GET /api/wishlist
  if (method === 'GET' && path === '/api/wishlist') {
    const { results } = await db
      .prepare(
        `SELECT w.id, w.added_at,
                p.id as product_id, p.name, p.slug, p.base_price, p.sale_price, p.moq,
                c.name as category, c.slug as category_slug,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) as image
         FROM wishlists w
         JOIN products p ON w.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE w.user_id = ? AND p.is_active = 1
         ORDER BY w.added_at DESC`
      )
      .bind(user.id)
      .all();

    const items = results || [];
    return jsonResponse({ success: true, count: items.length, items });
  }

  // POST /api/wishlist
  if (method === 'POST' && path === '/api/wishlist') {
    const body = await readJsonBody(request);
    const product_id = parseInt(body.product_id, 10);
    if (!product_id) return errResponse('product_id required', 400);

    const product = await db.prepare('SELECT id FROM products WHERE id = ? AND is_active = 1').bind(product_id).first();
    if (!product) return errResponse('Product not found', 404);

    await db.prepare('INSERT OR IGNORE INTO wishlists (user_id, product_id) VALUES (?, ?)').bind(user.id, product_id).run();
    const count = (await db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id = ?').bind(user.id).first())?.c || 0;
    return jsonResponse({ success: true, message: 'Saved to wishlist', count });
  }

  // POST /api/wishlist/move-to-cart/:productId
  const moveMatch = path.match(/^\/api\/wishlist\/move-to-cart\/(\d+)$/);
  if (method === 'POST' && moveMatch) {
    const prodId = parseInt(moveMatch[1], 10);
    const product = await db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').bind(prodId).first();
    if (!product) return errResponse('Product not found', 404);

    await db.prepare('DELETE FROM wishlists WHERE user_id = ? AND product_id = ?').bind(user.id, prodId).run();

    let cart = await db.prepare('SELECT * FROM carts WHERE user_id = ?').bind(user.id).first();
    if (!cart) {
      const r = await db.prepare('INSERT INTO carts (user_id) VALUES (?)').bind(user.id).run();
      cart = await db.prepare('SELECT * FROM carts WHERE id = ?').bind(r.meta.last_row_id).first();
    }

    const qty = Math.max(1, Number(product.moq || 25));
    const bulkPrice = await getBulkPrice(db, prodId, qty);
    const unitPrice = bulkPrice ?? Number(product.base_price);

    const existing = await db.prepare('SELECT * FROM cart_items WHERE cart_id = ? AND product_id = ?').bind(cart.id, prodId).first();
    if (existing) {
      const newQty = existing.quantity + qty;
      const newBulk = (await getBulkPrice(db, prodId, newQty)) ?? Number(product.base_price);
      await db.prepare('UPDATE cart_items SET quantity = ?, unit_price = ? WHERE id = ?').bind(newQty, newBulk, existing.id).run();
    } else {
      await db
        .prepare('INSERT INTO cart_items (cart_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)')
        .bind(cart.id, prodId, qty, unitPrice)
        .run();
    }

    return jsonResponse({ success: true, message: 'Moved to cart successfully!' });
  }

  // DELETE /api/wishlist/:productId
  const delMatch = path.match(/^\/api\/wishlist\/(\d+)$/);
  if (method === 'DELETE' && delMatch) {
    const prodId = parseInt(delMatch[1], 10);
    await db.prepare('DELETE FROM wishlists WHERE user_id = ? AND product_id = ?').bind(user.id, prodId).run();
    const count = (await db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id = ?').bind(user.id).first())?.c || 0;
    return jsonResponse({ success: true, message: 'Removed from wishlist', count });
  }

  // DELETE /api/wishlist
  if (method === 'DELETE' && path === '/api/wishlist') {
    await db.prepare('DELETE FROM wishlists WHERE user_id = ?').bind(user.id).run();
    return jsonResponse({ success: true, message: 'Wishlist cleared', count: 0 });
  }

  return null;
}
