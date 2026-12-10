// =============================================
// CONVOC Worker — Auth Middleware
// =============================================

import { verifyJwt } from './crypto.js';
import { errResponse } from './http.js';

export async function resolveAuthUser(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || !env.JWT_SECRET) return null;

  try {
    const decoded = await verifyJwt(token, env.JWT_SECRET);
    const user = await env.DB.prepare(
      'SELECT id, uuid, name, email, phone, role, company, gst_number, avatar FROM users WHERE id = ?'
    )
      .bind(decoded.id)
      .first();
    return user || null;
  } catch {
    return null;
  }
}

export async function requireAuth(request, env) {
  const user = await resolveAuthUser(request, env);
  if (!user) {
    return { user: null, response: errResponse('Authentication required', 401) };
  }
  return { user, response: null };
}

export async function requireAdmin(request, env) {
  const { user, response } = await requireAuth(request, env);
  if (response) return { user: null, response };
  if (!['admin', 'manager'].includes(user.role)) {
    return { user: null, response: errResponse('Admin access required', 403) };
  }
  return { user, response: null };
}
