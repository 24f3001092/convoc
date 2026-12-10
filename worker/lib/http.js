// =============================================
// CONVOC Worker — HTTP, CORS & Security Headers
// =============================================

export function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const configured = (env.FRONTEND_URL || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (origin) {
    const reqUrl = new URL(request.url);
    if (origin === reqUrl.origin) {
      allowOrigin = origin;
    } else if (configured.includes(origin) || configured.includes('*')) {
      allowOrigin = origin;
    } else if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) && env.ENVIRONMENT !== 'production') {
      allowOrigin = origin;
    } else if (configured.length === 0) {
      // Allow configured frontend or same-origin; if FRONTEND_URL is unset, mirror localhost during dev
      allowOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ? origin : '';
    }
  }

  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Session-Id',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };

  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function errResponse(message, status = 400, extra = {}) {
  return jsonResponse({ success: false, message, ...extra }, status);
}

export async function readJsonBody(request, maxBytes = 1024 * 1024) {
  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (contentLength > maxBytes) {
    throw Object.assign(new Error('Request payload too large'), { status: 413 });
  }
  const text = await request.text();
  if (!text) return {};
  if (text.length > maxBytes) {
    throw Object.assign(new Error('Request payload too large'), { status: 413 });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON request body'), { status: 400 });
  }
}
