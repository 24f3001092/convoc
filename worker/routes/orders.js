// =============================================
// CONVOC Worker — Orders & Razorpay REST Routes
// =============================================

import { hmacSha256Hex, timingSafeEqual } from '../lib/crypto.js';
import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { requireAuth, requireAdmin, resolveAuthUser } from '../lib/auth.js';
import {
  generateOrderNumber,
  getBulkPrice,
  calcOrderTotals,
  cleanText,
  paginate,
  isValidEmail,
  isValidPhone,
} from '../lib/helpers.js';
import { sendOrderConfirmation } from '../lib/email.js';

async function createRazorpayOrder(env, amountInr, receipt, notes) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  const auth = btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`);
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(amountInr * 100),
      currency: 'INR',
      receipt,
      notes,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Razorpay order error: ${errText}`);
  }
  return res.json();
}

export async function handleOrderRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;
  const url = new URL(request.url);

  if (!path.startsWith('/api/orders')) return null;

  // GET /api/orders/payment-config (public Razorpay Key ID only, never secret)
  if (method === 'GET' && path === '/api/orders/payment-config') {
    const configured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
    return jsonResponse({
      success: true,
      razorpay_enabled: configured,
      razorpay_key_id: configured ? env.RAZORPAY_KEY_ID : null,
      methods: configured ? ['razorpay', 'corporate_invoice', 'cod'] : ['corporate_invoice', 'cod'],
    });
  }

  // GET /api/orders/admin/all (Admin only — placed before /:orderNumber)
  if (method === 'GET' && path === '/api/orders/admin/all') {
    const { response } = await requireAdmin(request, env);
    if (response) return response;

    const { page, limit, offset } = paginate(url.searchParams.get('page'), url.searchParams.get('limit'), 50);
    const status = url.searchParams.get('status');
    const search = url.searchParams.get('search');

    const where = [];
    const params = [];
    if (status) {
      where.push('o.status = ?');
      params.push(status);
    }
    if (search) {
      where.push('(o.order_number LIKE ? OR o.shipping_name LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    const whereStr = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM orders o ${whereStr}`).bind(...params).first();
    const { results: orders } = await db
      .prepare(
        `SELECT o.*, u.name as user_name, u.email as user_email,
                (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as item_count
         FROM orders o
         LEFT JOIN users u ON o.user_id = u.id
         ${whereStr}
         ORDER BY o.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const stats = await db
      .prepare(
        `SELECT
           COUNT(*) as total_orders,
           COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total ELSE 0 END), 0) as revenue,
           COUNT(CASE WHEN DATE(created_at) = DATE('now') THEN 1 END) as today_orders,
           COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending_orders
         FROM orders`
      )
      .first();

    const total = totalRow?.c || 0;
    return jsonResponse({
      success: true,
      orders: orders || [],
      stats,
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  }

  // POST /api/orders — Create order with strict server-side pricing
  if (method === 'POST' && path === '/api/orders') {
    const user = await resolveAuthUser(request, env);
    const body = await readJsonBody(request);
    const items = Array.isArray(body.items) ? body.items : [];
    const addr = body.shipping_address || {};
    const couponCode = cleanText(body.coupon_code, 40);
    const paymentMethod = ['razorpay', 'corporate_invoice', 'cod'].includes(body.payment_method)
      ? body.payment_method
      : 'razorpay';
    const isExpress = Boolean(body.is_express);
    const notes = cleanText(body.notes, 1000);

    if (items.length === 0) return errResponse('No items in order', 400);
    if (!addr.name || !addr.phone || !addr.line1 || !addr.city || !addr.state || !addr.pincode) {
      return errResponse('Complete shipping address is required', 400);
    }
    if (!isValidPhone(addr.phone)) return errResponse('Invalid shipping phone number', 400);
    if (!user && addr.email && !isValidEmail(addr.email)) {
      return errResponse('Invalid guest email address', 400);
    }

    if (paymentMethod === 'razorpay' && (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET)) {
      return errResponse('Online Razorpay payment is not configured on this server. Please choose Corporate Invoice or COD.', 400);
    }

    const orderedItems = [];
    for (const item of items) {
      const prodId = parseInt(item.product_id, 10);
      const qty = parseInt(item.quantity, 10);
      if (!prodId || !qty || qty < 1) {
        return errResponse('Each item must have valid product_id and quantity', 400);
      }

      const product = await db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').bind(prodId).first();
      if (!product) return errResponse(`Product ${prodId} not found`, 404);
      const minOrderQty = Math.max(1, Number(product.moq || 1));
      if (qty < minOrderQty) {
        return errResponse(`Minimum order quantity for ${product.name} is ${minOrderQty} units`, 400);
      }
      if (qty > Number(product.stock || 0)) {
        return errResponse(`Insufficient stock for ${product.name}`, 400);
      }

      let variant = null;
      if (item.variant_id) {
        variant = await db
          .prepare('SELECT * FROM product_variants WHERE id = ? AND product_id = ?')
          .bind(parseInt(item.variant_id, 10), prodId)
          .first();
        if (!variant) return errResponse(`Invalid variant for ${product.name}`, 400);
        if (qty > Number(variant.stock || 0)) {
          return errResponse(`Insufficient stock for ${product.name} (${variant.color_name}/${variant.size})`, 400);
        }
      }

      let printOption = null;
      if (item.print_option_id) {
        printOption = await db
          .prepare('SELECT * FROM print_options WHERE id = ? AND is_active = 1')
          .bind(parseInt(item.print_option_id, 10))
          .first();
        if (!printOption) return errResponse('Invalid print option selected', 400);
      }

      const bulkPrice = await getBulkPrice(db, prodId, qty);
      const unitPrice = (bulkPrice ?? Number(product.base_price)) + Number(printOption?.price_per_unit || 0);

      orderedItems.push({
        product_id: product.id,
        variant_id: variant?.id || null,
        product_name: product.name,
        color: variant?.color_name || null,
        size: variant?.size || null,
        quantity: qty,
        unit_price: unitPrice,
        print_option: printOption?.name || null,
        print_price: Number(printOption?.price_per_unit || 0),
        total_price: Math.round(unitPrice * qty * 100) / 100,
        custom_note: cleanText(item.custom_note, 500),
      });
    }

    const totals = await calcOrderTotals(db, orderedItems, couponCode, isExpress);
    const totalQty = orderedItems.reduce((s, i) => s + i.quantity, 0);
    const orderNumber = generateOrderNumber();
    const guestEmail = !user ? cleanText(addr.email, 160)?.toLowerCase() || null : null;

    const orderRes = await db
      .prepare(
        `INSERT INTO orders (
           order_number, user_id, guest_email, guest_phone,
           subtotal, discount, coupon_code, shipping_charge,
           gst_amount, gst_percent, total,
           payment_method, shipping_name, shipping_phone, shipping_address,
           shipping_city, shipping_state, shipping_pincode,
           is_bulk_order, is_express, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        orderNumber,
        user?.id || null,
        guestEmail,
        !user ? cleanText(addr.phone, 24) : null,
        totals.subtotal,
        totals.discount,
        totals.appliedCoupon,
        totals.shipping,
        totals.gst,
        totals.gstPercent,
        totals.total,
        paymentMethod,
        cleanText(addr.name, 120),
        cleanText(addr.phone, 24),
        `${cleanText(addr.line1, 240)}${addr.line2 ? ', ' + cleanText(addr.line2, 240) : ''}`,
        cleanText(addr.city, 100),
        cleanText(addr.state, 100),
        cleanText(addr.pincode, 16),
        totalQty >= 25 ? 1 : 0,
        isExpress ? 1 : 0,
        notes
      )
      .run();

    const orderId = orderRes.meta.last_row_id;

    for (const item of orderedItems) {
      await db
        .prepare(
          `INSERT INTO order_items (order_id, product_id, variant_id, product_name, color, size, quantity, unit_price, print_option, print_price, total_price, custom_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          orderId,
          item.product_id,
          item.variant_id,
          item.product_name,
          item.color,
          item.size,
          item.quantity,
          item.unit_price,
          item.print_option,
          item.print_price,
          item.total_price,
          item.custom_note
        )
        .run();
    }

    await db
      .prepare(`INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'pending', 'Order placed successfully')`)
      .bind(orderId)
      .run();

    if (totals.appliedCoupon) {
      await db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = UPPER(?)').bind(totals.appliedCoupon).run();
    }

    let razorpayOrder = null;
    if (paymentMethod === 'razorpay') {
      razorpayOrder = await createRazorpayOrder(env, totals.total, orderNumber, {
        order_id: String(orderId),
        order_number: orderNumber,
      });
      await db.prepare('UPDATE orders SET razorpay_order_id = ? WHERE id = ?').bind(razorpayOrder.id, orderId).run();
    } else {
      // Reserve stock atomically for COD / Corporate Invoice orders
      for (const item of orderedItems) {
        const stockUpd = await db
          .prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
          .bind(item.quantity, item.product_id, item.quantity)
          .run();
        if ((stockUpd.meta?.changes || 0) === 0) {
          return errResponse(`Insufficient stock while placing order for ${item.product_name}`, 409);
        }
        if (item.variant_id) {
          await db
            .prepare('UPDATE product_variants SET stock = MAX(0, stock - ?) WHERE id = ?')
            .bind(item.quantity, item.variant_id)
            .run();
        }
      }
    }

    // Clear caller's cart if requested or if items came from cart
    if (body.clear_cart !== false) {
      const sessionId = request.headers.get('X-Session-Id') || 'guest';
      const cart = user
        ? await db.prepare('SELECT id FROM carts WHERE user_id = ?').bind(user.id).first()
        : await db.prepare('SELECT id FROM carts WHERE session_id = ? AND user_id IS NULL').bind(sessionId).first();
      if (cart) {
        await db.prepare('DELETE FROM cart_items WHERE cart_id = ?').bind(cart.id).run();
      }
    }

    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (paymentMethod !== 'razorpay') {
      await sendOrderConfirmation(env, order, orderedItems, user?.email || guestEmail);
    }

    return jsonResponse(
      {
        success: true,
        message: 'Order created successfully',
        order: { ...order, items: orderedItems },
        razorpay_order: razorpayOrder,
        razorpay_key_id: paymentMethod === 'razorpay' ? env.RAZORPAY_KEY_ID : null,
        totals,
      },
      201
    );
  }

  // POST /api/orders/:id/verify-payment
  const verifyMatch = path.match(/^\/api\/orders\/(\d+)\/verify-payment$/);
  if (method === 'POST' && verifyMatch) {
    const orderId = parseInt(verifyMatch[1], 10);
    const body = await readJsonBody(request);
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return errResponse('Incomplete payment verification payload', 400);
    }
    if (!env.RAZORPAY_KEY_SECRET) {
      return errResponse('Razorpay secret not configured', 500);
    }

    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return errResponse('Order not found', 404);
    if (order.razorpay_order_id !== razorpay_order_id) {
      return errResponse('Order ID mismatch during payment verification', 400);
    }
    if (order.payment_status === 'paid') {
      return jsonResponse({ success: true, message: 'Payment already verified', order });
    }

    const expectedSig = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, `${razorpay_order_id}|${razorpay_payment_id}`);
    if (!timingSafeEqual(expectedSig, razorpay_signature)) {
      return errResponse('Payment signature verification failed', 400);
    }

    const paidUpd = await db
      .prepare(
        `UPDATE orders SET
           payment_status = 'paid', status = 'confirmed',
           razorpay_payment_id = ?, razorpay_signature = ?,
           updated_at = datetime('now')
         WHERE id = ? AND payment_status != 'paid'`
      )
      .bind(razorpay_payment_id, razorpay_signature, orderId)
      .run();

    if ((paidUpd.meta?.changes || 0) === 0) {
      const currentOrder = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
      return jsonResponse({ success: true, message: 'Payment already verified', order: currentOrder });
    }

    await db
      .prepare(`INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'confirmed', 'Payment verified via Razorpay. Order confirmed.')`)
      .bind(orderId)
      .run();

    const { results: orderItems } = await db.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(orderId).all();
    for (const item of orderItems || []) {
      await db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?').bind(item.quantity, item.product_id).run();
      if (item.variant_id) {
        await db.prepare('UPDATE product_variants SET stock = MAX(0, stock - ?) WHERE id = ?').bind(item.quantity, item.variant_id).run();
      }
    }

    const updatedOrder = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    let email = updatedOrder.guest_email;
    if (!email && updatedOrder.user_id) {
      const u = await db.prepare('SELECT email FROM users WHERE id = ?').bind(updatedOrder.user_id).first();
      email = u?.email;
    }
    await sendOrderConfirmation(env, updatedOrder, orderItems || [], email);

    return jsonResponse({ success: true, message: 'Payment verified! Order confirmed.', order: updatedOrder });
  }

  // POST /api/orders/:id/cancel
  const cancelMatch = path.match(/^\/api\/orders\/(\d+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const orderId = parseInt(cancelMatch[1], 10);
    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return errResponse('Order not found', 404);
    if (order.user_id !== user.id && !['admin', 'manager'].includes(user.role)) {
      return errResponse('Access denied', 403);
    }

    if (!['pending', 'confirmed', 'processing'].includes(order.status)) {
      return errResponse(`Cannot cancel order in '${order.status}' status`, 400);
    }

    await db.prepare("UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").bind(orderId).run();
    await db
      .prepare("INSERT INTO order_timeline (order_id, status, message) VALUES (?, 'cancelled', 'Order cancelled by customer')")
      .bind(orderId)
      .run();

    return jsonResponse({ success: true, message: 'Order cancelled successfully' });
  }

  // PUT /api/orders/:id/status (Admin only)
  const statusMatch = path.match(/^\/api\/orders\/(\d+)\/status$/);
  if (method === 'PUT' && statusMatch) {
    const { response } = await requireAdmin(request, env);
    if (response) return response;

    const orderId = parseInt(statusMatch[1], 10);
    const body = await readJsonBody(request);
    const validStatuses = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
    if (!validStatuses.includes(body.status)) return errResponse('Invalid status', 400);

    await db
      .prepare(
        `UPDATE orders SET status = ?,
           tracking_id = COALESCE(?, tracking_id),
           courier_name = COALESCE(?, courier_name),
           updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(body.status, cleanText(body.tracking_id, 100), cleanText(body.courier_name, 100), orderId)
      .run();

    await db
      .prepare('INSERT INTO order_timeline (order_id, status, message) VALUES (?, ?, ?)')
      .bind(orderId, body.status, cleanText(body.message, 500) || `Order status updated to ${body.status}`)
      .run();

    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    return jsonResponse({ success: true, message: 'Order status updated', order });
  }

  // GET /api/orders (Authenticated customer's orders)
  if (method === 'GET' && path === '/api/orders') {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const { page, limit, offset } = paginate(url.searchParams.get('page'), url.searchParams.get('limit'), 50);
    const status = url.searchParams.get('status');

    let where = 'user_id = ?';
    const params = [user.id];
    if (status) {
      where += ' AND status = ?';
      params.push(status);
    }

    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM orders WHERE ${where}`).bind(...params).first();
    const { results: orders } = await db
      .prepare(
        `SELECT o.*, (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as item_count
         FROM orders o
         WHERE ${where}
         ORDER BY o.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = totalRow?.c || 0;
    return jsonResponse({
      success: true,
      orders: orders || [],
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  }

  // GET /api/orders/:orderNumber (Owner, Admin, or Guest with matching phone/email query)
  const orderNumMatch = path.match(/^\/api\/orders\/([^/]+)$/);
  if (method === 'GET' && orderNumMatch) {
    const orderNumber = decodeURIComponent(orderNumMatch[1]);
    const user = await resolveAuthUser(request, env);
    const order = await db.prepare('SELECT * FROM orders WHERE order_number = ?').bind(orderNumber).first();
    if (!order) return errResponse('Order not found', 404);

    const isAdmin = user && ['admin', 'manager'].includes(user.role);
    const isOwner = user && order.user_id && order.user_id === user.id;
    const verifyContact = (url.searchParams.get('contact') || '').trim().toLowerCase();
    const matchesGuest =
      verifyContact &&
      ((order.guest_email && order.guest_email.toLowerCase() === verifyContact) ||
        (order.shipping_phone && order.shipping_phone.replace(/\s+/g, '') === verifyContact.replace(/\s+/g, '')));

    if (!isAdmin && !isOwner && !matchesGuest) {
      return errResponse('Please sign in or provide the order phone/email to view full order details', 403);
    }

    const [itemsRes, timelineRes] = await Promise.all([
      db
        .prepare(
          `SELECT oi.*,
                  (SELECT url FROM product_images WHERE product_id = oi.product_id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) as image
           FROM order_items oi WHERE oi.order_id = ?`
        )
        .bind(order.id)
        .all(),
      db.prepare('SELECT * FROM order_timeline WHERE order_id = ? ORDER BY created_at ASC').bind(order.id).all(),
    ]);

    order.items = itemsRes.results || [];
    order.timeline = timelineRes.results || [];
    return jsonResponse({ success: true, order });
  }

  return null;
}
