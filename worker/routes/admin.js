// =============================================
// CONVOC Worker — Admin Management & CMS Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody, getClientIp } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { paginate, slugify, cleanText, logAudit, isSafeUrl } from '../lib/helpers.js';

export async function handleAdminRoutes(request, env, path) {
  if (!path.startsWith('/api/admin')) return null;

  const { user, response } = await requireAdmin(request, env);
  if (response) return response;

  const method = request.method;
  const db = env.DB;
  const url = new URL(request.url);
  const ip = getClientIp(request);

  // ── DASHBOARD ────────────────────────────────
  if (method === 'GET' && path === '/api/admin/dashboard') {
    const [
      revTotal,
      revToday,
      revMonth,
      ordTotal,
      ordToday,
      ordPending,
      prodTotal,
      custTotal,
      quotesNew,
      msgsUnread,
      subsTotal,
      lowStock,
      recentOrders,
      revChart,
      topProducts,
      statusBreakdown,
    ] = await Promise.all([
      db.prepare("SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid'").first(),
      db.prepare("SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid' AND DATE(created_at)=DATE('now')").first(),
      db.prepare("SELECT COALESCE(SUM(total),0) as v FROM orders WHERE payment_status='paid' AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now')").first(),
      db.prepare('SELECT COUNT(*) as v FROM orders').first(),
      db.prepare("SELECT COUNT(*) as v FROM orders WHERE DATE(created_at)=DATE('now')").first(),
      db.prepare("SELECT COUNT(*) as v FROM orders WHERE status='pending'").first(),
      db.prepare('SELECT COUNT(*) as v FROM products WHERE is_active=1').first(),
      db.prepare("SELECT COUNT(*) as v FROM users WHERE role='customer'").first(),
      db.prepare("SELECT COUNT(*) as v FROM corporate_quotes WHERE status='new'").first(),
      db.prepare("SELECT COUNT(*) as v FROM contact_messages WHERE status='unread'").first(),
      db.prepare('SELECT COUNT(*) as v FROM newsletter WHERE is_active=1').first(),
      db.prepare('SELECT COUNT(*) as v FROM product_variants WHERE stock < 10').first(),
      db
        .prepare(
          `SELECT o.id, o.order_number, o.total, o.status, o.payment_status,
                  o.created_at, COALESCE(u.name, o.shipping_name) as customer,
                  (SELECT COUNT(*) FROM order_items WHERE order_id=o.id) as items
           FROM orders o LEFT JOIN users u ON o.user_id=u.id
           ORDER BY o.created_at DESC LIMIT 10`
        )
        .all(),
      db
        .prepare(
          `SELECT strftime('%Y-%m', created_at) as month,
                  ROUND(SUM(total),2) as revenue, COUNT(*) as orders
           FROM orders WHERE payment_status='paid'
           GROUP BY month ORDER BY month DESC LIMIT 12`
        )
        .all(),
      db
        .prepare(
          `SELECT p.name, p.slug, SUM(oi.quantity) as sold, SUM(oi.total_price) as revenue
           FROM order_items oi
           JOIN products p ON oi.product_id=p.id
           JOIN orders o ON oi.order_id=o.id
           WHERE o.payment_status='paid'
           GROUP BY p.id ORDER BY sold DESC LIMIT 5`
        )
        .all(),
      db.prepare('SELECT status, COUNT(*) as count FROM orders GROUP BY status').all(),
    ]);

    return jsonResponse({
      success: true,
      overview: {
        total_revenue: revTotal?.v || 0,
        today_revenue: revToday?.v || 0,
        month_revenue: revMonth?.v || 0,
        total_orders: ordTotal?.v || 0,
        today_orders: ordToday?.v || 0,
        pending_orders: ordPending?.v || 0,
        total_products: prodTotal?.v || 0,
        total_customers: custTotal?.v || 0,
        new_quotes: quotesNew?.v || 0,
        unread_messages: msgsUnread?.v || 0,
        newsletter_subs: subsTotal?.v || 0,
        low_stock: lowStock?.v || 0,
      },
      recent_orders: recentOrders.results || [],
      revenue_chart: (revChart.results || []).reverse(),
      top_products: topProducts.results || [],
      order_status_breakdown: statusBreakdown.results || [],
    });
  }

  // ── PRODUCTS ─────────────────────────────────
  if (method === 'GET' && path === '/api/admin/products') {
    const q = url.searchParams;
    const { page, limit, offset } = paginate(q.get('page'), q.get('limit'), 100);
    const search = q.get('search');
    const category = q.get('category');
    const active = q.get('active');

    const where = [];
    const params = [];
    if (search) {
      where.push('(p.name LIKE ? OR p.slug LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category) {
      where.push('c.slug = ?');
      params.push(category);
    }
    if (active === '0' || active === '1') {
      where.push('p.is_active = ?');
      params.push(parseInt(active, 10));
    }
    const whereStr = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await db
      .prepare(`SELECT COUNT(*) as c FROM products p LEFT JOIN categories c ON p.category_id=c.id ${whereStr}`)
      .bind(...params)
      .first();

    const { results: products } = await db
      .prepare(
        `SELECT p.*, c.name as category_name,
                (SELECT url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) as image,
                (SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE product_id=p.id) as total_sold
         FROM products p LEFT JOIN categories c ON p.category_id=c.id
         ${whereStr}
         ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = totalRow?.c || 0;
    return jsonResponse({
      success: true,
      products: products || [],
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  }

  const prodIdMatch = path.match(/^\/api\/admin\/products\/(\d+)$/);
  if (method === 'GET' && prodIdMatch) {
    const id = parseInt(prodIdMatch[1], 10);
    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!product) return errResponse('Product not found', 404);
    const [images, bulkPricing, variants] = await Promise.all([
      db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC').bind(id).all(),
      db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC').bind(id).all(),
      db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC').bind(id).all(),
    ]);
    product.images = images.results || [];
    product.bulk_pricing = bulkPricing.results || [];
    product.variants = variants.results || [];
    return jsonResponse({ success: true, product });
  }

  if (method === 'POST' && path === '/api/admin/products') {
    const body = await readJsonBody(request);
    const name = cleanText(body.name, 160);
    const slug = slugify(body.slug || name);
    const basePrice = parseFloat(body.base_price);

    if (!name || !slug || Number.isNaN(basePrice) || basePrice <= 0) {
      return errResponse('Valid name, slug, and base_price are required', 400);
    }
    const existing = await db.prepare('SELECT id FROM products WHERE slug = ?').bind(slug).first();
    if (existing) return errResponse('Product slug already exists', 409);

    const res = await db
      .prepare(
        `INSERT INTO products
           (uuid, name, slug, category_id, description, fabric, gsm, care_instructions,
            base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print, weight_grams)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        name,
        slug,
        body.category_id ? parseInt(body.category_id, 10) : null,
        cleanText(body.description, 4000),
        cleanText(body.fabric, 200),
        body.gsm ? parseInt(body.gsm, 10) : null,
        cleanText(body.care_instructions, 1000),
        basePrice,
        body.sale_price ? parseFloat(body.sale_price) : null,
        parseInt(body.moq, 10) || 25,
        parseInt(body.stock, 10) || 1000,
        body.is_active === 0 ? 0 : 1,
        body.is_featured ? 1 : 0,
        body.has_custom_print === 0 ? 0 : 1,
        parseInt(body.weight_grams, 10) || 200
      )
      .run();

    const productId = res.meta.last_row_id;

    // Seed default bulk tiers if none supplied
    const tiers =
      Array.isArray(body.bulk_pricing) && body.bulk_pricing.length
        ? body.bulk_pricing
        : [
            { min_qty: 25, max_qty: 49, price: basePrice, label: '25-49 units' },
            { min_qty: 50, max_qty: 99, price: Math.round(basePrice * 0.84), label: '50-99 units' },
            { min_qty: 100, max_qty: 499, price: Math.round(basePrice * 0.72), label: '100-499 units' },
            { min_qty: 500, max_qty: null, price: Math.round(basePrice * 0.61), label: '500+ units' },
          ];

    for (const bp of tiers) {
      await db
        .prepare('INSERT INTO bulk_pricing (product_id, min_qty, max_qty, price, label) VALUES (?, ?, ?, ?, ?)')
        .bind(productId, bp.min_qty, bp.max_qty || null, bp.price, bp.label || null)
        .run();
    }

    if (Array.isArray(body.variants) && body.variants.length) {
      for (const v of body.variants) {
        const sku = v.sku || `${slug}-${String(v.color_name).replace(/\s+/g, '-')}-${v.size}`.toUpperCase();
        await db
          .prepare('INSERT OR IGNORE INTO product_variants (product_id, color_name, color_hex, size, stock, sku) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(productId, v.color_name, v.color_hex, v.size, v.stock || 500, sku)
          .run();
      }
    } else {
      // Create starter corporate variants so colour/size pickers work immediately
      const starterColors = [
        { name: 'Navy Blue', hex: '#1a1a2e' },
        { name: 'Charcoal', hex: '#555555' },
        { name: 'Off White', hex: '#ede7d4' },
      ];
      for (const c of starterColors) {
        for (const s of ['S', 'M', 'L', 'XL', 'XXL']) {
          const sku = `${slug}-${c.name.toLowerCase().replace(/\s+/g, '-')}-${s}`.toUpperCase();
          await db
            .prepare('INSERT OR IGNORE INTO product_variants (product_id, color_name, color_hex, size, stock, sku) VALUES (?, ?, ?, ?, 500, ?)')
            .bind(productId, c.name, c.hex, s, sku)
            .run();
        }
      }
    }

    if (body.primary_image) {
      await db
        .prepare('INSERT INTO product_images (product_id, url, alt, is_primary, sort_order) VALUES (?, ?, ?, 1, 0)')
        .bind(productId, cleanText(body.primary_image, 500), name)
        .run();
    }

    await logAudit(db, { userId: user.id, action: 'CREATE_PRODUCT', tableName: 'products', recordId: productId, newValues: { name, slug, basePrice }, ip });
    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(productId).first();
    return jsonResponse({ success: true, message: 'Product created', product }, 201);
  }

  if (method === 'PUT' && prodIdMatch) {
    const id = parseInt(prodIdMatch[1], 10);
    const existing = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!existing) return errResponse('Product not found', 404);

    const body = await readJsonBody(request);
    const newName = body.name !== undefined ? cleanText(body.name, 160) : existing.name;
    const newBase = body.base_price !== undefined && !Number.isNaN(parseFloat(body.base_price)) ? parseFloat(body.base_price) : existing.base_price;

    await db
      .prepare(
        `UPDATE products SET
           name=?, description=?, fabric=?, gsm=?, care_instructions=?,
           base_price=?, sale_price=?, moq=?, stock=?, is_active=?, is_featured=?,
           has_custom_print=?, weight_grams=?, category_id=?,
           updated_at=datetime('now')
         WHERE id=?`
      )
      .bind(
        newName,
        body.description !== undefined ? cleanText(body.description, 4000) : existing.description,
        body.fabric !== undefined ? cleanText(body.fabric, 200) : existing.fabric,
        body.gsm !== undefined ? (body.gsm ? parseInt(body.gsm, 10) : null) : existing.gsm,
        body.care_instructions !== undefined ? cleanText(body.care_instructions, 1000) : existing.care_instructions,
        newBase,
        body.sale_price !== undefined ? (body.sale_price ? parseFloat(body.sale_price) : null) : existing.sale_price,
        body.moq !== undefined ? parseInt(body.moq, 10) : existing.moq,
        body.stock !== undefined ? parseInt(body.stock, 10) : existing.stock,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
        body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : existing.is_featured,
        body.has_custom_print !== undefined ? (body.has_custom_print ? 1 : 0) : existing.has_custom_print,
        body.weight_grams !== undefined ? parseInt(body.weight_grams, 10) : existing.weight_grams,
        body.category_id !== undefined ? (body.category_id ? parseInt(body.category_id, 10) : null) : existing.category_id,
        id
      )
      .run();

    await logAudit(db, { userId: user.id, action: 'UPDATE_PRODUCT', tableName: 'products', recordId: id, newValues: { name: newName, base_price: newBase }, ip });
    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    return jsonResponse({ success: true, message: 'Product updated', product });
  }

  if (method === 'DELETE' && prodIdMatch) {
    const id = parseInt(prodIdMatch[1], 10);
    await db.prepare("UPDATE products SET is_active=0, updated_at=datetime('now') WHERE id=?").bind(id).run();
    await logAudit(db, { userId: user.id, action: 'DEACTIVATE_PRODUCT', tableName: 'products', recordId: id, ip });
    return jsonResponse({ success: true, message: 'Product deactivated' });
  }

  // PUT /api/admin/products/:id/bulk-pricing
  const bpMatch = path.match(/^\/api\/admin\/products\/(\d+)\/bulk-pricing$/);
  if (method === 'PUT' && bpMatch) {
    const id = parseInt(bpMatch[1], 10);
    const body = await readJsonBody(request);
    const pricing = Array.isArray(body.pricing) ? body.pricing : [];
    await db.prepare('DELETE FROM bulk_pricing WHERE product_id=?').bind(id).run();
    for (const p of pricing) {
      await db
        .prepare('INSERT INTO bulk_pricing (product_id, min_qty, max_qty, price, label) VALUES (?, ?, ?, ?, ?)')
        .bind(id, parseInt(p.min_qty, 10), p.max_qty ? parseInt(p.max_qty, 10) : null, parseFloat(p.price), cleanText(p.label, 80))
        .run();
    }
    const { results } = await db.prepare('SELECT * FROM bulk_pricing WHERE product_id=? ORDER BY min_qty').bind(id).all();
    return jsonResponse({ success: true, bulk_pricing: results || [] });
  }

  // POST /api/admin/products/:id/images
  const imgPostMatch = path.match(/^\/api\/admin\/products\/(\d+)\/images$/);
  if (method === 'POST' && imgPostMatch) {
    const id = parseInt(imgPostMatch[1], 10);
    const body = await readJsonBody(request);
    if (!body.url || !isSafeUrl(body.url, false)) return errResponse('Valid image url is required', 400);
    if (body.is_primary) {
      await db.prepare('UPDATE product_images SET is_primary=0 WHERE product_id=?').bind(id).run();
    }
    const res = await db
      .prepare('INSERT INTO product_images (product_id, url, alt, is_primary, sort_order) VALUES (?, ?, ?, ?, ?)')
      .bind(id, cleanText(body.url, 500), cleanText(body.alt, 200), body.is_primary ? 1 : 0, parseInt(body.sort_order, 10) || 0)
      .run();
    const image = await db.prepare('SELECT * FROM product_images WHERE id=?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, image }, 201);
  }

  // DELETE /api/admin/products/:id/images/:imageId
  const imgDelMatch = path.match(/^\/api\/admin\/products\/(\d+)\/images\/(\d+)$/);
  if (method === 'DELETE' && imgDelMatch) {
    const prodId = parseInt(imgDelMatch[1], 10);
    const imgId = parseInt(imgDelMatch[2], 10);
    await db.prepare('DELETE FROM product_images WHERE id=? AND product_id=?').bind(imgId, prodId).run();
    return jsonResponse({ success: true, message: 'Image removed' });
  }

  // ── CATEGORIES ───────────────────────────────
  if (method === 'GET' && path === '/api/admin/categories') {
    const { results } = await db
      .prepare(
        `SELECT c.*, COUNT(p.id) as product_count
         FROM categories c LEFT JOIN products p ON p.category_id=c.id AND p.is_active=1
         GROUP BY c.id ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    return jsonResponse({ success: true, categories: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/categories') {
    const body = await readJsonBody(request);
    const name = cleanText(body.name, 100);
    const slug = slugify(body.slug || name);
    if (!name || !slug) return errResponse('name and slug required', 400);

    const res = await db
      .prepare('INSERT INTO categories (name, slug, description, image, sort_order) VALUES (?, ?, ?, ?, ?)')
      .bind(name, slug, cleanText(body.description, 500), cleanText(body.image, 500), parseInt(body.sort_order, 10) || 0)
      .run();
    const cat = await db.prepare('SELECT * FROM categories WHERE id=?').bind(res.meta.last_row_id).first();
    await logAudit(db, { userId: user.id, action: 'CREATE_CATEGORY', tableName: 'categories', recordId: cat.id, newValues: { name, slug }, ip });
    return jsonResponse({ success: true, category: cat }, 201);
  }

  const catMatch = path.match(/^\/api\/admin\/categories\/(\d+)$/);
  if (method === 'PUT' && catMatch) {
    const id = parseInt(catMatch[1], 10);
    const existing = await db.prepare('SELECT * FROM categories WHERE id=?').bind(id).first();
    if (!existing) return errResponse('Category not found', 404);
    const body = await readJsonBody(request);
    await db
      .prepare('UPDATE categories SET name=?, description=?, image=?, sort_order=?, is_active=? WHERE id=?')
      .bind(
        cleanText(body.name, 100) || existing.name,
        body.description !== undefined ? cleanText(body.description, 500) : existing.description,
        body.image !== undefined ? cleanText(body.image, 500) : existing.image,
        body.sort_order !== undefined ? parseInt(body.sort_order, 10) : existing.sort_order,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
        id
      )
      .run();
    const category = await db.prepare('SELECT * FROM categories WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, category });
  }

  if (method === 'DELETE' && catMatch) {
    const id = parseInt(catMatch[1], 10);
    await db.prepare('UPDATE categories SET is_active=0 WHERE id=?').bind(id).run();
    return jsonResponse({ success: true, message: 'Category deactivated' });
  }

  // ── ORDERS ───────────────────────────────────
  if (method === 'GET' && path === '/api/admin/orders') {
    const q = url.searchParams;
    const { page, limit, offset } = paginate(q.get('page'), q.get('limit'), 100);
    const status = q.get('status');
    const paymentStatus = q.get('payment_status');
    const search = q.get('search');

    const where = [];
    const params = [];
    if (status) {
      where.push('o.status=?');
      params.push(status);
    }
    if (paymentStatus) {
      where.push('o.payment_status=?');
      params.push(paymentStatus);
    }
    if (search) {
      where.push('(o.order_number LIKE ? OR o.shipping_name LIKE ? OR o.shipping_phone LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    const whereStr = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM orders o ${whereStr}`).bind(...params).first();
    const { results: orders } = await db
      .prepare(
        `SELECT o.*, COALESCE(u.name, o.shipping_name) as customer_name,
                COALESCE(u.email, o.guest_email) as customer_email,
                (SELECT COUNT(*) FROM order_items WHERE order_id=o.id) as item_count
         FROM orders o LEFT JOIN users u ON o.user_id=u.id
         ${whereStr} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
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

  const ordMatch = path.match(/^\/api\/admin\/orders\/(\d+)$/);
  if (method === 'GET' && ordMatch) {
    const id = parseInt(ordMatch[1], 10);
    const order = await db
      .prepare(
        `SELECT o.*, COALESCE(u.name, o.shipping_name) as customer_name,
                COALESCE(u.email, o.guest_email) as user_email, u.phone as user_phone, u.company
         FROM orders o LEFT JOIN users u ON o.user_id=u.id WHERE o.id=?`
      )
      .bind(id)
      .first();
    if (!order) return errResponse('Order not found', 404);
    const [items, timeline] = await Promise.all([
      db
        .prepare(
          `SELECT oi.*, (SELECT url FROM product_images WHERE product_id=oi.product_id ORDER BY is_primary DESC LIMIT 1) as image
           FROM order_items oi WHERE oi.order_id=?`
        )
        .bind(id)
        .all(),
      db.prepare('SELECT * FROM order_timeline WHERE order_id=? ORDER BY created_at ASC').bind(id).all(),
    ]);
    order.items = items.results || [];
    order.timeline = timeline.results || [];
    return jsonResponse({ success: true, order });
  }

  const ordStatusMatch = path.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
  if (method === 'PUT' && ordStatusMatch) {
    const id = parseInt(ordStatusMatch[1], 10);
    const existingOrder = await db.prepare('SELECT id FROM orders WHERE id=?').bind(id).first();
    if (!existingOrder) return errResponse('Order not found', 404);
    const body = await readJsonBody(request);
    const validStatuses = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
    if (!validStatuses.includes(body.status)) return errResponse('Invalid status', 400);

    const paymentStatus = ['pending', 'paid', 'failed', 'refunded'].includes(body.payment_status) ? body.payment_status : null;

    await db
      .prepare(
        `UPDATE orders SET
           status=?,
           payment_status=COALESCE(?, payment_status),
           tracking_id=COALESCE(?, tracking_id),
           courier_name=COALESCE(?, courier_name),
           estimated_delivery=COALESCE(?, estimated_delivery),
           updated_at=datetime('now')
         WHERE id=?`
      )
      .bind(
        body.status,
        paymentStatus,
        cleanText(body.tracking_id, 100),
        cleanText(body.courier_name, 100),
        cleanText(body.estimated_delivery, 60),
        id
      )
      .run();

    await db
      .prepare('INSERT INTO order_timeline (order_id, status, message) VALUES (?, ?, ?)')
      .bind(id, body.status, cleanText(body.message, 500) || `Order status updated to: ${body.status}`)
      .run();

    await logAudit(db, { userId: user.id, action: 'UPDATE_ORDER_STATUS', tableName: 'orders', recordId: id, newValues: { status: body.status }, ip });
    const order = await db.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, message: 'Status updated', order });
  }

  // ── USERS & CUSTOMERS ────────────────────────
  if (method === 'GET' && (path === '/api/admin/users' || path === '/api/admin/customers')) {
    const q = url.searchParams;
    const { page, limit, offset } = paginate(q.get('page'), q.get('limit'), 100);
    const search = q.get('search');
    const role = q.get('role') || (path === '/api/admin/customers' ? 'customer' : '');
    const where = [];
    const params = [];
    if (search) {
      where.push('(u.name LIKE ? OR u.email LIKE ? OR u.company LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (role) {
      where.push('u.role=?');
      params.push(role);
    }
    const whereStr = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM users u ${whereStr}`).bind(...params).first();
    const { results: users } = await db
      .prepare(
        `SELECT u.id, u.uuid, u.name, u.email, u.phone, u.role, u.company,
                u.gst_number, u.is_verified, u.created_at,
                COUNT(o.id) as order_count,
                COALESCE(SUM(o.total), 0) as total_spent
         FROM users u
         LEFT JOIN orders o ON o.user_id=u.id AND o.payment_status='paid'
         ${whereStr}
         GROUP BY u.id
         ORDER BY u.created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = totalRow?.c || 0;
    return jsonResponse({ success: true, users: users || [], pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) } });
  }

  const userRoleMatch = path.match(/^\/api\/admin\/users\/(\d+)\/role$/);
  if (method === 'PUT' && userRoleMatch) {
    const id = parseInt(userRoleMatch[1], 10);
    const body = await readJsonBody(request);
    if (!['customer', 'admin', 'manager'].includes(body.role)) return errResponse('Invalid role', 400);
    if (id === user.id && body.role !== 'admin') return errResponse('Cannot demote your own admin account', 400);

    const upd = await db.prepare("UPDATE users SET role=?, updated_at=datetime('now') WHERE id=?").bind(body.role, id).run();
    if ((upd.meta?.changes || 0) === 0) return errResponse('User not found', 404);
    await logAudit(db, { userId: user.id, action: 'UPDATE_USER_ROLE', tableName: 'users', recordId: id, newValues: { role: body.role }, ip });
    return jsonResponse({ success: true, message: 'User role updated' });
  }

  const userMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
  if (method === 'GET' && userMatch) {
    const id = parseInt(userMatch[1], 10);
    const u = await db
      .prepare('SELECT id, uuid, name, email, phone, role, company, gst_number, is_verified, created_at FROM users WHERE id=?')
      .bind(id)
      .first();
    if (!u) return errResponse('User not found', 404);
    const [orders, addresses, wish] = await Promise.all([
      db.prepare('SELECT id, order_number, total, status, created_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 10').bind(id).all(),
      db.prepare('SELECT * FROM addresses WHERE user_id=?').bind(id).all(),
      db.prepare('SELECT COUNT(*) as c FROM wishlists WHERE user_id=?').bind(id).first(),
    ]);
    u.orders = orders.results || [];
    u.addresses = addresses.results || [];
    u.wishlist_count = wish?.c || 0;
    return jsonResponse({ success: true, user: u });
  }

  // ── QUOTES ───────────────────────────────────
  if (method === 'GET' && path === '/api/admin/quotes') {
    const { page, limit, offset } = paginate(url.searchParams.get('page'), url.searchParams.get('limit'), 100);
    const status = url.searchParams.get('status');
    const where = status ? 'WHERE status=?' : '';
    const params = status ? [status] : [];
    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM corporate_quotes ${where}`).bind(...params).first();
    const { results: quotes } = await db
      .prepare(`SELECT * FROM corporate_quotes ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all();
    const { results: statusCounts } = await db.prepare('SELECT status, COUNT(*) as c FROM corporate_quotes GROUP BY status').all();
    return jsonResponse({ success: true, quotes: quotes || [], status_counts: statusCounts || [], pagination: { total: totalRow?.c || 0, page, limit } });
  }

  const quoteMatch = path.match(/^\/api\/admin\/quotes\/(\d+)$/);
  if (method === 'PUT' && quoteMatch) {
    const id = parseInt(quoteMatch[1], 10);
    const body = await readJsonBody(request);
    if (!['new', 'contacted', 'quoted', 'won', 'lost'].includes(body.status)) return errResponse('Invalid quote status', 400);
    await db
      .prepare("UPDATE corporate_quotes SET status=?, quoted_price=?, notes=?, assigned_to=?, updated_at=datetime('now') WHERE id=?")
      .bind(body.status, body.quoted_price ? parseFloat(body.quoted_price) : null, cleanText(body.notes, 2000), user.id, id)
      .run();
    const quote = await db.prepare('SELECT * FROM corporate_quotes WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, quote });
  }

  // ── REVIEWS ──────────────────────────────────
  if (method === 'GET' && path === '/api/admin/reviews') {
    const { page, limit, offset } = paginate(url.searchParams.get('page'), url.searchParams.get('limit'), 100);
    const approved = url.searchParams.get('approved');
    const where = approved === '0' || approved === '1' ? 'WHERE r.is_approved=?' : '';
    const params = approved === '0' || approved === '1' ? [parseInt(approved, 10)] : [];
    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM reviews r ${where}`).bind(...params).first();
    const { results: reviews } = await db
      .prepare(
        `SELECT r.*, p.name as product_name
         FROM reviews r LEFT JOIN products p ON r.product_id=p.id
         ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();
    return jsonResponse({ success: true, reviews: reviews || [], pagination: { total: totalRow?.c || 0, page, limit } });
  }

  const revApproveMatch = path.match(/^\/api\/admin\/reviews\/(\d+)\/approve$/);
  if (method === 'PUT' && revApproveMatch) {
    const id = parseInt(revApproveMatch[1], 10);
    const body = await readJsonBody(request);
    await db.prepare('UPDATE reviews SET is_approved=? WHERE id=?').bind(body.approve ? 1 : 0, id).run();
    const review = await db.prepare('SELECT product_id FROM reviews WHERE id=?').bind(id).first();
    if (review) {
      const stats = await db
        .prepare('SELECT COALESCE(AVG(rating),0) as avg, COUNT(*) as cnt FROM reviews WHERE product_id=? AND is_approved=1')
        .bind(review.product_id)
        .first();
      await db
        .prepare('UPDATE products SET rating=?, review_count=? WHERE id=?')
        .bind(Math.round((stats?.avg || 0) * 10) / 10, stats?.cnt || 0, review.product_id)
        .run();
    }
    return jsonResponse({ success: true, message: body.approve ? 'Review approved' : 'Review rejected' });
  }

  const revDelMatch = path.match(/^\/api\/admin\/reviews\/(\d+)$/);
  if (method === 'DELETE' && revDelMatch) {
    const id = parseInt(revDelMatch[1], 10);
    const review = await db.prepare('SELECT product_id FROM reviews WHERE id=?').bind(id).first();
    await db.prepare('DELETE FROM reviews WHERE id=?').bind(id).run();
    if (review) {
      const stats = await db
        .prepare('SELECT COALESCE(AVG(rating),0) as avg, COUNT(*) as cnt FROM reviews WHERE product_id=? AND is_approved=1')
        .bind(review.product_id)
        .first();
      await db
        .prepare('UPDATE products SET rating=?, review_count=? WHERE id=?')
        .bind(Math.round((stats?.avg || 0) * 10) / 10, stats?.cnt || 0, review.product_id)
        .run();
    }
    return jsonResponse({ success: true, message: 'Review deleted' });
  }

  // ── COUPONS ──────────────────────────────────
  if (method === 'GET' && path === '/api/admin/coupons') {
    const { results } = await db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all();
    return jsonResponse({ success: true, coupons: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/coupons') {
    const body = await readJsonBody(request);
    const code = cleanText(body.code, 40)?.toUpperCase();
    if (!code || !['percent', 'flat', 'free_ship'].includes(body.type) || body.value === undefined) {
      return errResponse('Valid code, type and value required', 400);
    }
    const dup = await db.prepare('SELECT id FROM coupons WHERE UPPER(code)=UPPER(?)').bind(code).first();
    if (dup) return errResponse('Coupon code already exists', 409);

    const res = await db
      .prepare('INSERT INTO coupons (code, type, value, min_order, max_discount, usage_limit, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(
        code,
        body.type,
        parseFloat(body.value) || 0,
        parseFloat(body.min_order) || 0,
        body.max_discount ? parseFloat(body.max_discount) : null,
        body.usage_limit ? parseInt(body.usage_limit, 10) : null,
        cleanText(body.expires_at, 40) || null
      )
      .run();
    const coupon = await db.prepare('SELECT * FROM coupons WHERE id=?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, coupon }, 201);
  }

  const couponMatch = path.match(/^\/api\/admin\/coupons\/(\d+)$/);
  if (method === 'PUT' && couponMatch) {
    const id = parseInt(couponMatch[1], 10);
    const body = await readJsonBody(request);
    await db
      .prepare('UPDATE coupons SET is_active=?, usage_limit=?, expires_at=?, value=?, min_order=?, max_discount=? WHERE id=?')
      .bind(
        body.is_active ? 1 : 0,
        body.usage_limit ? parseInt(body.usage_limit, 10) : null,
        cleanText(body.expires_at, 40) || null,
        parseFloat(body.value) || 0,
        parseFloat(body.min_order) || 0,
        body.max_discount ? parseFloat(body.max_discount) : null,
        id
      )
      .run();
    const coupon = await db.prepare('SELECT * FROM coupons WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, coupon });
  }

  if (method === 'DELETE' && couponMatch) {
    await db.prepare('DELETE FROM coupons WHERE id=?').bind(parseInt(couponMatch[1], 10)).run();
    return jsonResponse({ success: true, message: 'Coupon deleted' });
  }

  // ── SETTINGS (CMS & BUSINESS INFO) ───────────
  if (method === 'GET' && path === '/api/admin/settings') {
    const { results } = await db.prepare('SELECT * FROM settings ORDER BY key ASC').all();
    const settings = (results || []).reduce((acc, r) => {
      acc[r.key] = r.value;
      return acc;
    }, {});
    return jsonResponse({ success: true, settings, rows: results || [] });
  }

  if (method === 'PUT' && path === '/api/admin/settings') {
    const body = await readJsonBody(request);
    const settings = body.settings || {};
    const urlKeys = new Set([
      'site_logo_url', 'hero_image_url', 'announcement_link',
      'social_instagram', 'social_linkedin', 'social_facebook', 'social_twitter', 'social_youtube',
    ]);
    for (const [k, v] of Object.entries(settings)) {
      const cleanKey = cleanText(k, 80);
      if (!cleanKey || !/^[a-z0-9_]{2,64}$/.test(cleanKey)) continue;
      const strVal = v === null || v === undefined ? '' : String(v).trim();
      if (urlKeys.has(cleanKey) && strVal && !isSafeUrl(strVal, cleanKey === 'announcement_link')) {
        return errResponse(`Invalid URL for ${cleanKey}`, 400);
      }
      await db
        .prepare(
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`
        )
        .bind(cleanKey, strVal)
        .run();
    }
    await logAudit(db, { userId: user.id, action: 'UPDATE_SETTINGS', tableName: 'settings', newValues: Object.keys(settings), ip });
    return jsonResponse({ success: true, message: 'Settings saved' });
  }

  // ── BANNERS CMS ──────────────────────────────
  if (method === 'GET' && path === '/api/admin/banners') {
    const { results } = await db.prepare('SELECT * FROM banners ORDER BY sort_order ASC, id DESC').all();
    return jsonResponse({ success: true, banners: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/banners') {
    const body = await readJsonBody(request);
    if (!isSafeUrl(body.image, false) || !isSafeUrl(body.link, true)) {
      return errResponse('Invalid banner URL', 400);
    }
    const res = await db
      .prepare('INSERT INTO banners (title, subtitle, image, link, button_text, position, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        cleanText(body.title, 200),
        cleanText(body.subtitle, 400),
        cleanText(body.image, 500),
        cleanText(body.link, 500),
        cleanText(body.button_text, 60) || 'Explore Now',
        cleanText(body.position, 40) || 'promo',
        body.is_active === 0 ? 0 : 1,
        parseInt(body.sort_order, 10) || 0
      )
      .run();
    const banner = await db.prepare('SELECT * FROM banners WHERE id=?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, banner }, 201);
  }

  const bannerMatch = path.match(/^\/api\/admin\/banners\/(\d+)$/);
  if (method === 'PUT' && bannerMatch) {
    const id = parseInt(bannerMatch[1], 10);
    const body = await readJsonBody(request);
    await db
      .prepare('UPDATE banners SET title=?, subtitle=?, image=?, link=?, button_text=?, position=?, is_active=?, sort_order=? WHERE id=?')
      .bind(
        cleanText(body.title, 200),
        cleanText(body.subtitle, 400),
        cleanText(body.image, 500),
        cleanText(body.link, 500),
        cleanText(body.button_text, 60) || 'Explore Now',
        cleanText(body.position, 40) || 'promo',
        body.is_active ? 1 : 0,
        parseInt(body.sort_order, 10) || 0,
        id
      )
      .run();
    const banner = await db.prepare('SELECT * FROM banners WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, banner });
  }

  if (method === 'DELETE' && bannerMatch) {
    await db.prepare('DELETE FROM banners WHERE id=?').bind(parseInt(bannerMatch[1], 10)).run();
    return jsonResponse({ success: true, message: 'Banner deleted' });
  }

  // ── TESTIMONIALS CMS ─────────────────────────
  if (method === 'GET' && path === '/api/admin/testimonials') {
    const { results } = await db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id DESC').all();
    return jsonResponse({ success: true, testimonials: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/testimonials') {
    const body = await readJsonBody(request);
    if (!body.author_name || !body.quote) return errResponse('Author name and quote are required', 400);
    const res = await db
      .prepare('INSERT INTO testimonials (author_name, author_role, company, quote, rating, avatar_url, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        cleanText(body.author_name, 120),
        cleanText(body.author_role, 120),
        cleanText(body.company, 160),
        cleanText(body.quote, 1000),
        Math.min(5, Math.max(1, parseInt(body.rating, 10) || 5)),
        cleanText(body.avatar_url, 500),
        body.is_active === 0 ? 0 : 1,
        parseInt(body.sort_order, 10) || 0
      )
      .run();
    const testimonial = await db.prepare('SELECT * FROM testimonials WHERE id=?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, testimonial }, 201);
  }

  const testMatch = path.match(/^\/api\/admin\/testimonials\/(\d+)$/);
  if (method === 'PUT' && testMatch) {
    const id = parseInt(testMatch[1], 10);
    const body = await readJsonBody(request);
    await db
      .prepare('UPDATE testimonials SET author_name=?, author_role=?, company=?, quote=?, rating=?, avatar_url=?, is_active=?, sort_order=? WHERE id=?')
      .bind(
        cleanText(body.author_name, 120),
        cleanText(body.author_role, 120),
        cleanText(body.company, 160),
        cleanText(body.quote, 1000),
        Math.min(5, Math.max(1, parseInt(body.rating, 10) || 5)),
        cleanText(body.avatar_url, 500),
        body.is_active ? 1 : 0,
        parseInt(body.sort_order, 10) || 0,
        id
      )
      .run();
    const testimonial = await db.prepare('SELECT * FROM testimonials WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, testimonial });
  }

  if (method === 'DELETE' && testMatch) {
    await db.prepare('DELETE FROM testimonials WHERE id=?').bind(parseInt(testMatch[1], 10)).run();
    return jsonResponse({ success: true, message: 'Testimonial deleted' });
  }

  // ── BRAND PARTNERS CMS ───────────────────────
  if (method === 'GET' && path === '/api/admin/brand-partners') {
    const { results } = await db.prepare('SELECT * FROM brand_partners ORDER BY sort_order ASC, id ASC').all();
    return jsonResponse({ success: true, brand_partners: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/brand-partners') {
    const body = await readJsonBody(request);
    if (!body.name) return errResponse('Partner name is required', 400);
    if (!isSafeUrl(body.logo_url, false) || !isSafeUrl(body.website_url, false)) {
      return errResponse('Invalid partner URL', 400);
    }
    const res = await db
      .prepare('INSERT INTO brand_partners (name, logo_url, website_url, is_active, sort_order) VALUES (?, ?, ?, ?, ?)')
      .bind(cleanText(body.name, 120), cleanText(body.logo_url, 500), cleanText(body.website_url, 500), body.is_active === 0 ? 0 : 1, parseInt(body.sort_order, 10) || 0)
      .run();
    const partner = await db.prepare('SELECT * FROM brand_partners WHERE id=?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, partner }, 201);
  }

  const partnerMatch = path.match(/^\/api\/admin\/brand-partners\/(\d+)$/);
  if (method === 'DELETE' && partnerMatch) {
    await db.prepare('DELETE FROM brand_partners WHERE id=?').bind(parseInt(partnerMatch[1], 10)).run();
    return jsonResponse({ success: true, message: 'Partner deleted' });
  }

  // ── MESSAGES ─────────────────────────────────
  if (method === 'GET' && path === '/api/admin/messages') {
    const { page, limit, offset } = paginate(url.searchParams.get('page'), url.searchParams.get('limit'), 100);
    const status = url.searchParams.get('status');
    const where = status ? 'WHERE status=?' : '';
    const params = status ? [status] : [];
    const totalRow = await db.prepare(`SELECT COUNT(*) as c FROM contact_messages ${where}`).bind(...params).first();
    const { results: messages } = await db
      .prepare(`SELECT * FROM contact_messages ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all();
    const unread = (await db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status='unread'").first())?.c || 0;
    return jsonResponse({ success: true, messages: messages || [], unread, pagination: { total: totalRow?.c || 0, page, limit } });
  }

  const msgMatch = path.match(/^\/api\/admin\/messages\/(\d+)$/);
  if (method === 'PUT' && msgMatch) {
    const id = parseInt(msgMatch[1], 10);
    const body = await readJsonBody(request);
    if (!['unread', 'read', 'replied'].includes(body.status)) return errResponse('Invalid status', 400);
    if (body.status === 'replied') {
      await db.prepare("UPDATE contact_messages SET status=?, replied_at=datetime('now') WHERE id=?").bind(body.status, id).run();
    } else {
      await db.prepare('UPDATE contact_messages SET status=? WHERE id=?').bind(body.status, id).run();
    }
    return jsonResponse({ success: true, message: 'Updated' });
  }

  // ── NEWSLETTER ───────────────────────────────
  if (method === 'GET' && path === '/api/admin/newsletter') {
    const { results } = await db.prepare('SELECT * FROM newsletter ORDER BY subscribed_at DESC').all();
    return jsonResponse({ success: true, subscribers: results || [] });
  }

  // ── WISHLIST ANALYTICS ───────────────────────
  if (method === 'GET' && path === '/api/admin/wishlists') {
    const { results } = await db
      .prepare(
        `SELECT p.id, p.name, p.slug, p.base_price, COUNT(w.id) as wishlist_count
         FROM wishlists w
         JOIN products p ON w.product_id = p.id
         GROUP BY p.id
         ORDER BY wishlist_count DESC`
      )
      .all();
    return jsonResponse({ success: true, wishlists: results || [] });
  }

  // ── PRINT OPTIONS ────────────────────────────
  if (method === 'GET' && path === '/api/admin/print-options') {
    const { results } = await db.prepare('SELECT * FROM print_options ORDER BY id ASC').all();
    return jsonResponse({ success: true, print_options: results || [] });
  }

  const printOptMatch = path.match(/^\/api\/admin\/print-options\/(\d+)$/);
  if (method === 'PUT' && printOptMatch) {
    const id = parseInt(printOptMatch[1], 10);
    const body = await readJsonBody(request);
    await db
      .prepare('UPDATE print_options SET name=?, description=?, price_per_unit=?, max_colors=?, is_active=? WHERE id=?')
      .bind(
        cleanText(body.name, 100),
        cleanText(body.description, 400),
        parseFloat(body.price_per_unit) || 0,
        body.max_colors ? parseInt(body.max_colors, 10) : null,
        body.is_active ? 1 : 0,
        id
      )
      .run();
    const opt = await db.prepare('SELECT * FROM print_options WHERE id=?').bind(id).first();
    return jsonResponse({ success: true, print_option: opt });
  }

  // ── AUDIT LOGS ───────────────────────────────
  if (method === 'GET' && path === '/api/admin/audit-logs') {
    const { results } = await db
      .prepare(
        `SELECT al.*, u.name as user_name, u.email as user_email
         FROM audit_logs al LEFT JOIN users u ON al.user_id=u.id
         ORDER BY al.created_at DESC LIMIT 100`
      )
      .all();
    return jsonResponse({ success: true, logs: results || [] });
  }

  return null;
}
