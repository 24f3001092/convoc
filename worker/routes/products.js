// =============================================
// CONVOC Worker — Products & Catalog Routes
// =============================================

import { jsonResponse, errResponse, readJsonBody } from '../lib/http.js';
import { requireAuth, requireAdmin } from '../lib/auth.js';
import { paginate, slugify, cleanText } from '../lib/helpers.js';

export async function handleProductRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;
  const url = new URL(request.url);

  // GET /api/products/meta/categories
  if (method === 'GET' && path === '/api/products/meta/categories') {
    const { results } = await db
      .prepare(
        `SELECT c.*, COUNT(p.id) as product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
         WHERE c.is_active = 1
         GROUP BY c.id
         ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    return jsonResponse({ success: true, categories: results || [] });
  }

  // GET /api/products/meta/print-options
  if (method === 'GET' && path === '/api/products/meta/print-options') {
    const { results } = await db
      .prepare('SELECT * FROM print_options WHERE is_active = 1 ORDER BY id ASC')
      .all();
    return jsonResponse({ success: true, print_options: results || [] });
  }

  // GET /api/products
  if (method === 'GET' && path === '/api/products') {
    const q = url.searchParams;
    const category = q.get('category');
    const minPrice = q.get('minPrice');
    const maxPrice = q.get('maxPrice');
    const size = q.get('size');
    const color = q.get('color');
    const sort = q.get('sort') || 'created_at_desc';
    const featured = q.get('featured');
    const search = q.get('search');
    const fabric = q.get('fabric');
    const { page, limit, offset } = paginate(q.get('page'), q.get('limit'), 50);

    const where = ['p.is_active = 1'];
    const params = [];

    if (category) {
      const slugs = category.split(',').map(s => s.trim()).filter(Boolean);
      if (slugs.length === 1) {
        where.push('c.slug = ?');
        params.push(slugs[0]);
      } else if (slugs.length > 1) {
        where.push(`c.slug IN (${slugs.map(() => '?').join(',')})`);
        params.push(...slugs);
      }
    }
    if (featured === '1' || featured === 'true') {
      where.push('p.is_featured = 1');
    }
    if (minPrice) {
      where.push('p.base_price >= ?');
      params.push(parseFloat(minPrice));
    }
    if (maxPrice) {
      where.push('p.base_price <= ?');
      params.push(parseFloat(maxPrice));
    }
    if (search) {
      where.push('(p.name LIKE ? OR p.description LIKE ? OR p.fabric LIKE ?)');
      const term = `%${search}%`;
      params.push(term, term, term);
    }
    if (fabric) {
      where.push('p.fabric LIKE ?');
      params.push(`%${fabric}%`);
    }

    let variantFilter = '';
    const variantParams = [];
    if (size || color) {
      const vWhere = [];
      if (size) {
        vWhere.push('size = ?');
        variantParams.push(size);
      }
      if (color) {
        vWhere.push('color_name = ?');
        variantParams.push(color);
      }
      variantFilter = `AND p.id IN (SELECT DISTINCT product_id FROM product_variants WHERE ${vWhere.join(' AND ')})`;
    }

    const sortMap = {
      price_asc: 'p.base_price ASC',
      price_desc: 'p.base_price DESC',
      newest: 'p.created_at DESC, p.id DESC',
      popular: 'p.review_count DESC, p.rating DESC, p.is_featured DESC',
      featured: 'p.is_featured DESC, p.id ASC',
      created_at_desc: 'p.is_featured DESC, p.id DESC',
    };
    const orderBy = sortMap[sort] || sortMap.created_at_desc;
    const whereStr = 'WHERE ' + where.join(' AND ');

    const countRow = await db
      .prepare(
        `SELECT COUNT(DISTINCT p.id) as total
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         ${whereStr} ${variantFilter}`
      )
      .bind(...params, ...variantParams)
      .first();

    const { results: products } = await db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC, id ASC LIMIT 1) as primary_image
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         ${whereStr} ${variantFilter}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .bind(...params, ...variantParams, limit, offset)
      .all();

    const prodList = products || [];
    for (const p of prodList) {
      const [bp, imgs, vars] = await Promise.all([
        db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC').bind(p.id).all(),
        db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC').bind(p.id).all(),
        db.prepare('SELECT DISTINCT color_name, color_hex FROM product_variants WHERE product_id = ?').bind(p.id).all(),
      ]);
      p.bulk_pricing = bp.results || [];
      p.images = imgs.results || [];
      p.colors = vars.results || [];
    }

    const total = countRow?.total || 0;
    return jsonResponse({
      success: true,
      products: prodList,
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  }

  // POST /api/products (Admin create)
  if (method === 'POST' && path === '/api/products') {
    const { user, response } = await requireAdmin(request, env);
    if (response) return response;

    const body = await readJsonBody(request);
    const name = cleanText(body.name, 160);
    const slug = slugify(body.slug || name);
    const basePrice = parseFloat(body.base_price);

    if (!name || !slug || Number.isNaN(basePrice) || basePrice <= 0) {
      return errResponse('Valid name, slug and base_price are required', 400);
    }

    const exists = await db.prepare('SELECT id FROM products WHERE slug = ?').bind(slug).first();
    if (exists) return errResponse('Product slug already exists', 409);

    const res = await db
      .prepare(
        `INSERT INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_featured, has_custom_print)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        name,
        slug,
        body.category_id || null,
        cleanText(body.description, 4000),
        cleanText(body.fabric, 200),
        body.gsm ? parseInt(body.gsm, 10) : null,
        cleanText(body.care_instructions, 1000),
        basePrice,
        body.sale_price ? parseFloat(body.sale_price) : null,
        parseInt(body.moq, 10) || 25,
        parseInt(body.stock, 10) || 1000,
        body.is_featured ? 1 : 0,
        body.has_custom_print === 0 ? 0 : 1
      )
      .run();

    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(res.meta.last_row_id).first();
    return jsonResponse({ success: true, product }, 201);
  }

  // GET /api/products/:id/bulk-price
  const bulkMatch = path.match(/^\/api\/products\/(\d+)\/bulk-price$/);
  if (method === 'GET' && bulkMatch) {
    const prodId = parseInt(bulkMatch[1], 10);
    const quantity = Math.max(1, parseInt(url.searchParams.get('qty') || '1', 10));
    const pricing = await db
      .prepare(
        `SELECT * FROM bulk_pricing
         WHERE product_id = ? AND min_qty <= ? AND (max_qty IS NULL OR max_qty >= ?)
         ORDER BY min_qty DESC LIMIT 1`
      )
      .bind(prodId, quantity, quantity)
      .first();

    if (!pricing) {
      const prod = await db.prepare('SELECT base_price FROM products WHERE id = ?').bind(prodId).first();
      if (!prod) return errResponse('Product not found', 404);
      return jsonResponse({
        success: true,
        quantity,
        unit_price: prod.base_price,
        total: prod.base_price * quantity,
        label: 'Standard unit price',
      });
    }

    return jsonResponse({
      success: true,
      quantity,
      unit_price: pricing.price,
      total: pricing.price * quantity,
      label: pricing.label,
    });
  }

  // POST /api/products/:id/reviews
  const reviewMatch = path.match(/^\/api\/products\/(\d+)\/reviews$/);
  if (method === 'POST' && reviewMatch) {
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    const prodId = parseInt(reviewMatch[1], 10);
    const product = await db.prepare('SELECT id FROM products WHERE id = ? AND is_active = 1').bind(prodId).first();
    if (!product) return errResponse('Product not found', 404);

    const body = await readJsonBody(request);
    const rating = parseInt(body.rating, 10);
    if (!rating || rating < 1 || rating > 5) {
      return errResponse('Rating must be between 1 and 5', 400);
    }

    const purchaseRow = await db
      .prepare(
        `SELECT oi.id FROM order_items oi
         JOIN orders o ON oi.order_id = o.id
         WHERE o.user_id = ? AND oi.product_id = ? AND (o.payment_status = 'paid' OR o.status = 'delivered')
         LIMIT 1`
      )
      .bind(user.id, prodId)
      .first();

    const res = await db
      .prepare(
        `INSERT INTO reviews (product_id, user_id, name, email, rating, title, body, is_verified, is_approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .bind(
        prodId,
        user.id,
        user.name,
        user.email,
        rating,
        cleanText(body.title, 160) || '',
        cleanText(body.body, 2000) || '',
        purchaseRow ? 1 : 0
      )
      .run();

    return jsonResponse(
      { success: true, message: 'Review submitted for moderation', id: res.meta.last_row_id },
      201
    );
  }

  // PUT/DELETE /api/products/:id (Admin)
  const idMatch = path.match(/^\/api\/products\/(\d+)$/);
  if (idMatch && method === 'PUT') {
    const { response } = await requireAdmin(request, env);
    if (response) return response;
    const id = parseInt(idMatch[1], 10);
    const existing = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!existing) return errResponse('Product not found', 404);

    const body = await readJsonBody(request);
    await db
      .prepare(
        `UPDATE products SET
           name = ?, description = ?, fabric = ?, gsm = ?,
           base_price = ?, sale_price = ?, moq = ?, is_active = ?, is_featured = ?,
           updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        cleanText(body.name, 160) ?? existing.name,
        body.description !== undefined ? cleanText(body.description, 4000) : existing.description,
        body.fabric !== undefined ? cleanText(body.fabric, 200) : existing.fabric,
        body.gsm !== undefined ? body.gsm : existing.gsm,
        body.base_price !== undefined ? parseFloat(body.base_price) : existing.base_price,
        body.sale_price !== undefined ? (body.sale_price ? parseFloat(body.sale_price) : null) : existing.sale_price,
        body.moq !== undefined ? parseInt(body.moq, 10) : existing.moq,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
        body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : existing.is_featured,
        id
      )
      .run();
    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    return jsonResponse({ success: true, product });
  }

  if (idMatch && method === 'DELETE') {
    const { response } = await requireAdmin(request, env);
    if (response) return response;
    const id = parseInt(idMatch[1], 10);
    await db.prepare("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?").bind(id).run();
    return jsonResponse({ success: true, message: 'Product deactivated' });
  }

  // GET /api/products/:slug
  const slugMatch = path.match(/^\/api\/products\/([^/]+)$/);
  if (method === 'GET' && slugMatch) {
    const slug = decodeURIComponent(slugMatch[1]);
    const product = await db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE p.slug = ? AND p.is_active = 1`
      )
      .bind(slug)
      .first();

    if (!product) return errResponse('Product not found', 404);

    const [images, bulkPricing, variants, reviews, printOptions, related] = await Promise.all([
      db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC').bind(product.id).all(),
      db.prepare('SELECT * FROM bulk_pricing WHERE product_id = ? ORDER BY min_qty ASC').bind(product.id).all(),
      db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC').bind(product.id).all(),
      db.prepare(
        `SELECT r.*, u.name as user_name FROM reviews r
         LEFT JOIN users u ON r.user_id = u.id
         WHERE r.product_id = ? AND r.is_approved = 1
         ORDER BY r.created_at DESC LIMIT 20`
      ).bind(product.id).all(),
      db.prepare('SELECT * FROM print_options WHERE is_active = 1 ORDER BY id ASC').all(),
      db.prepare(
        `SELECT p.id, p.name, p.slug, p.base_price, p.sale_price, p.moq, p.fabric, p.gsm,
                c.name as category_name, c.slug as category_slug,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY is_primary DESC, sort_order ASC LIMIT 1) as primary_image
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1
         LIMIT 4`
      ).bind(product.category_id, product.id).all(),
    ]);

    product.images = images.results || [];
    product.bulk_pricing = bulkPricing.results || [];
    product.variants = variants.results || [];
    product.reviews = reviews.results || [];
    product.print_options = printOptions.results || [];
    product.related = related.results || [];

    return jsonResponse({ success: true, product });
  }

  return null;
}
