// =============================================
// CONVOC — Cloudflare Worker Entry Point
// Handles /api/*, /uploads/* (R2), /sitemap.xml,
// /robots.txt, and delegates static files to ASSETS.
// =============================================

import { buildCorsHeaders, errResponse, getClientIp, jsonResponse } from './lib/http.js';
import { checkRateLimit } from './lib/rateLimit.js';
import { handleAuthRoutes } from './routes/auth.js';
import { handleProductRoutes } from './routes/products.js';
import { handleCartRoutes } from './routes/cart.js';
import { handleOrderRoutes } from './routes/orders.js';
import { handleQuoteRoutes } from './routes/quotes.js';
import { handleContactRoutes } from './routes/contact.js';
import { handleWishlistRoutes } from './routes/wishlist.js';
import { handleCmsRoutes } from './routes/cms.js';
import { handleUploadRoutes } from './routes/upload.js';
import { handleAdminRoutes } from './routes/admin.js';

function withCors(response, corsHeaders) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = buildCorsHeaders(request, env);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      // Rate limit API endpoints
      if (path.startsWith('/api/')) {
        const ip = getClientIp(request);
        const isAuthMutation =
          request.method === 'POST' &&
          (path === '/api/auth/login' || path === '/api/auth/register');

        const limit = isAuthMutation
          ? checkRateLimit(`auth:${ip}`, 15, 15 * 60 * 1000)
          : checkRateLimit(`api:${ip}`, 300, 15 * 60 * 1000);

        if (!limit.allowed) {
          return withCors(
            errResponse('Too many requests. Please try again shortly.', 429, {
              retry_after: limit.retryAfter,
            }),
            { ...cors, 'Retry-After': String(limit.retryAfter) }
          );
        }
      }

      // Health endpoint
      if (request.method === 'GET' && path === '/api/health') {
        let dbOk = false;
        try {
          await env.DB.prepare('SELECT 1').first();
          dbOk = true;
        } catch {
          dbOk = false;
        }
        return withCors(
          jsonResponse({
            success: true,
            status: dbOk ? 'OK' : 'DEGRADED',
            service: 'CONVOC Cloudflare Worker API',
            version: '2.0.0',
            database: dbOk ? 'connected' : 'error',
            r2_media: Boolean(env.MEDIA_BUCKET),
            razorpay_configured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
            timestamp: new Date().toISOString(),
          }),
          cors
        );
      }

      // R2 media uploads & serving
      if (path === '/api/upload' || path.startsWith('/uploads/')) {
        const res = await handleUploadRoutes(request, env, path);
        if (res) return withCors(res, cors);
      }

      // SEO & CMS routes
      if (
        path === '/api/settings' ||
        path === '/api/cms/storefront' ||
        path === '/api/banners' ||
        path === '/api/testimonials' ||
        path === '/api/brand-partners' ||
        path === '/sitemap.xml' ||
        path === '/robots.txt'
      ) {
        const res = await handleCmsRoutes(request, env, path);
        if (res) return withCors(res, cors);
      }

      // API route dispatchers
      const handlers = [
        handleAuthRoutes,
        handleProductRoutes,
        handleCartRoutes,
        handleOrderRoutes,
        handleQuoteRoutes,
        handleContactRoutes,
        handleWishlistRoutes,
        handleAdminRoutes,
      ];

      for (const handler of handlers) {
        const res = await handler(request, env, path);
        if (res) return withCors(res, cors);
      }

      // API 404 fallback
      if (path.startsWith('/api/')) {
        return withCors(errResponse(`${request.method} ${path} not found`, 404), cors);
      }

      // Serve static frontend assets via Cloudflare Workers Static Assets
      if (env.ASSETS) {
        // Rewrite /admin/ (trailing slash) to /admin so Assets serves admin.html instead of SPA fallback
        if (path === '/admin/') {
          const adminUrl = new URL('/admin', request.url);
          return env.ASSETS.fetch(new Request(adminUrl, request));
        }
        return env.ASSETS.fetch(request);
      }

      return new Response('Not Found', { status: 404 });
    } catch (err) {
      console.error('Worker unhandled error:', err);
      const status = err.status || 500;
      const message = status < 500 ? err.message : 'Internal server error';
      return withCors(errResponse(message, status), cors);
    }
  },
};
