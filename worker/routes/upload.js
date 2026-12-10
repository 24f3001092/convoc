// =============================================
// CONVOC Worker — R2 Media Upload & Serving Routes
// =============================================

import { jsonResponse, errResponse } from '../lib/http.js';
import { requireAuth } from '../lib/auth.js';

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf']);
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
]);

function hasValidMagicBytes(bytes, ext) {
  if (!bytes || bytes.length < 4) return false;
  if (ext === 'jpg' || ext === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (ext === 'png') return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (ext === 'gif') return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  if (ext === 'webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (ext === 'pdf') return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  return false;
}

export async function handleUploadRoutes(request, env, path) {
  const method = request.method;
  const url = new URL(request.url);

  // POST /api/upload?type=products|logos|avatars|banners
  if (method === 'POST' && path === '/api/upload') {
    const type = url.searchParams.get('type') || 'products';
    const allowedFolders = {
      product: 'products',
      products: 'products',
      logo: 'logos',
      logos: 'logos',
      avatar: 'avatars',
      avatars: 'avatars',
      banner: 'banners',
      banners: 'banners',
      invoice: 'invoices',
      invoices: 'invoices',
    };
    const folder = allowedFolders[type] || 'products';

    // Admin required for storefront product/banner/invoice/site-logo assets;
    // Authenticated user required for avatar/quote logos
    const { user, response } = await requireAuth(request, env);
    if (response) return response;

    if (['products', 'banners', 'invoices'].includes(folder) && !['admin', 'manager'].includes(user.role)) {
      return errResponse('Admin access required to upload storefront assets', 403);
    }

    if (!env.MEDIA_BUCKET) {
      return errResponse('R2 media storage is not enabled yet. Enable R2 in Cloudflare Dashboard and bind MEDIA_BUCKET.', 503);
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return errResponse('No file uploaded', 400);
    }

    const maxBytes = parseInt(env.MAX_FILE_SIZE || '10485760', 10);
    if (file.size <= 0 || file.size > maxBytes) {
      return errResponse(`File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))}MB`, 413);
    }

    const origName = String(file.name || 'upload.png');
    const ext = origName.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME.has(file.type)) {
      return errResponse('Only JPG, PNG, GIF, WebP images and PDFs are allowed', 400);
    }

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!hasValidMagicBytes(bytes, ext)) {
      return errResponse('File content does not match declared file type', 400);
    }

    const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const key = `${folder}/${filename}`;

    await env.MEDIA_BUCKET.put(key, buf, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    const publicUrl = `${url.origin}/uploads/${key}`;
    return jsonResponse({
      success: true,
      url: publicUrl,
      key,
      filename,
      size: file.size,
      contentType: file.type,
    });
  }

  // GET /uploads/* (serve media from R2)
  if (method === 'GET' && path.startsWith('/uploads/')) {
    if (!env.MEDIA_BUCKET) {
      return errResponse('R2 media storage is not enabled yet. Enable R2 in Cloudflare Dashboard and bind MEDIA_BUCKET.', 503);
    }
    const key = decodeURIComponent(path.replace(/^\/uploads\//, ''));
    if (!key || key.includes('..')) {
      return errResponse('Invalid file path', 400);
    }
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object) {
      return errResponse('File not found', 404);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('ETag', object.httpEtag);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return new Response(object.body, { status: 200, headers });
  }

  return null;
}
