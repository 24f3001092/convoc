// =============================================
// CONVOC Worker — Public CMS, Settings & SEO Routes
// =============================================

import { jsonResponse } from '../lib/http.js';
import { getSettingsMap } from '../lib/helpers.js';

export async function handleCmsRoutes(request, env, path) {
  const method = request.method;
  const db = env.DB;

  // GET /api/settings (public site config, hero, contact, social, SEO, footer)
  if (method === 'GET' && path === '/api/settings') {
    const settings = await getSettingsMap(db);
    return jsonResponse({ success: true, settings });
  }

  // GET /api/cms/storefront (single batched payload for fast FCP)
  if (method === 'GET' && path === '/api/cms/storefront') {
    const [settings, banners, testimonials, partners, categories, printOptions] = await Promise.all([
      getSettingsMap(db),
      db.prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all(),
      db.prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all(),
      db.prepare('SELECT * FROM brand_partners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all(),
      db
        .prepare(
          `SELECT c.*, COUNT(p.id) as product_count
           FROM categories c
           LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
           WHERE c.is_active = 1
           GROUP BY c.id
           ORDER BY c.sort_order ASC, c.id ASC`
        )
        .all(),
      db.prepare('SELECT * FROM print_options WHERE is_active = 1 ORDER BY id ASC').all(),
    ]);

    return jsonResponse({
      success: true,
      settings,
      banners: banners.results || [],
      testimonials: testimonials.results || [],
      brand_partners: partners.results || [],
      categories: categories.results || [],
      print_options: printOptions.results || [],
    });
  }

  // GET /api/banners
  if (method === 'GET' && path === '/api/banners') {
    const { results } = await db.prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all();
    return jsonResponse({ success: true, banners: results || [] });
  }

  // GET /api/testimonials
  if (method === 'GET' && path === '/api/testimonials') {
    const { results } = await db.prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id DESC').all();
    return jsonResponse({ success: true, testimonials: results || [] });
  }

  // GET /api/brand-partners
  if (method === 'GET' && path === '/api/brand-partners') {
    const { results } = await db.prepare('SELECT * FROM brand_partners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all();
    return jsonResponse({ success: true, brand_partners: results || [] });
  }

  // GET /sitemap.xml
  if (method === 'GET' && path === '/sitemap.xml') {
    const origin = new URL(request.url).origin;
    const { results: products } = await db.prepare('SELECT slug, updated_at FROM products WHERE is_active = 1').all();
    const urls = [
      `${origin}/`,
      `${origin}/#collections`,
      `${origin}/#corporate`,
      `${origin}/#studio`,
      `${origin}/#about`,
      `${origin}/#contact`,
      ...(products || []).map(p => `${origin}/#product/${encodeURIComponent(p.slug)}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map(u => `  <url><loc>${u}</loc><changefreq>weekly</changefreq></url>`)
      .join('\n')}\n</urlset>`;
    return new Response(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    });
  }

  // GET /robots.txt
  if (method === 'GET' && path === '/robots.txt') {
    const origin = new URL(request.url).origin;
    const body = `User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`;
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
    });
  }

  return null;
}
