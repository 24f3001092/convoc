// =============================================
// CONVOC — Unified Frontend API Connector
// Supports Cloudflare Workers (same-origin) & local Node/Wrangler dev
// =============================================

class ConvocAPI {
  constructor(baseURL) {
    const inferredOrigin =
      typeof window !== 'undefined' && window.location && /^https?:$/i.test(window.location.protocol)
        ? window.location.origin
        : 'http://localhost:8787';
    this.base = (baseURL !== undefined ? baseURL : (window.CONVOC_API_URL ?? inferredOrigin)).replace(/\/+$/, '');
    this.token = localStorage.getItem('convoc_token') || null;
    this.sessionId = localStorage.getItem('convoc_session') || this._makeSession();
  }

  _makeSession() {
    const id = 'sess_' + Math.random().toString(36).slice(2) + Date.now();
    localStorage.setItem('convoc_session', id);
    return id;
  }

  setToken(token) {
    this.token = token || null;
    if (token) localStorage.setItem('convoc_token', token);
    else localStorage.removeItem('convoc_token');
  }

  _headers(extra = {}) {
    const h = {
      'Content-Type': 'application/json',
      'X-Session-Id': this.sessionId,
      ...extra,
    };
    if (this.token) h['Authorization'] = 'Bearer ' + this.token;
    return h;
  }

  async _req(method, path, body = null) {
    const opts = { method, headers: this._headers() };
    if (body !== null && body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(this.base + path, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = { success: false, message: `HTTP ${res.status}` };
    }
    if (!res.ok) {
      const err = new Error(data.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ── HEALTH & CMS ────────────────────────────
  health()                  { return this._req('GET', '/api/health'); }
  getStorefrontCMS()        { return this._req('GET', '/api/cms/storefront'); }
  getSettings()             { return this._req('GET', '/api/settings'); }
  getBanners()              { return this._req('GET', '/api/banners'); }
  getTestimonials()         { return this._req('GET', '/api/testimonials'); }
  getBrandPartners()        { return this._req('GET', '/api/brand-partners'); }

  // ── AUTH & ACCOUNT ──────────────────────────
  async register(payload) {
    const d = await this._req('POST', '/api/auth/register', payload);
    if (d.token) this.setToken(d.token);
    return d;
  }
  async login(email, password) {
    const d = await this._req('POST', '/api/auth/login', { email, password });
    if (d.token) this.setToken(d.token);
    return d;
  }
  logout() {
    this.setToken(null);
  }
  isLoggedIn()              { return Boolean(this.token); }
  getMe()                   { return this._req('GET', '/api/auth/me'); }
  getAdminStatus()          { return this._req('GET', '/api/auth/admin-status'); }
  getProfile()              { return this._req('GET', '/api/auth/profile'); }
  updateProfile(data)       { return this._req('PUT', '/api/auth/profile', data); }
  changePassword(cur, next) { return this._req('PUT', '/api/auth/change-password', { currentPassword: cur, newPassword: next }); }
  getAddresses()            { return this._req('GET', '/api/auth/addresses'); }
  addAddress(data)          { return this._req('POST', '/api/auth/addresses', data); }
  updateAddress(id, data)   { return this._req('PUT', `/api/auth/addresses/${id}`, data); }
  deleteAddress(id)         { return this._req('DELETE', `/api/auth/addresses/${id}`); }

  // ── PRODUCTS ────────────────────────────────
  getProducts(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    const q = new URLSearchParams(clean).toString();
    return this._req('GET', `/api/products${q ? '?' + q : ''}`);
  }
  getProduct(slug)          { return this._req('GET', `/api/products/${encodeURIComponent(slug)}`); }
  getCategories()           { return this._req('GET', '/api/products/meta/categories'); }
  getPrintOptions()         { return this._req('GET', '/api/products/meta/print-options'); }
  getBulkPrice(id, qty)     { return this._req('GET', `/api/products/${id}/bulk-price?qty=${qty}`); }
  submitReview(id, data)    { return this._req('POST', `/api/products/${id}/reviews`, data); }

  // ── CART ────────────────────────────────────
  getCart()                 { return this._req('GET', '/api/cart'); }
  addToCart(data)           { return this._req('POST', '/api/cart/add', data); }
  updateCartItem(id, qty)   { return this._req('PUT', `/api/cart/item/${id}`, { quantity: qty }); }
  removeCartItem(id)        { return this._req('DELETE', `/api/cart/item/${id}`); }
  clearCart()               { return this._req('DELETE', '/api/cart'); }
  applyCoupon(code)         { return this._req('POST', '/api/cart/coupon', { code }); }

  // ── ORDERS & PAYMENTS ───────────────────────
  getPaymentConfig()        { return this._req('GET', '/api/orders/payment-config'); }
  createOrder(data)         { return this._req('POST', '/api/orders', data); }
  verifyPayment(id, data)   { return this._req('POST', `/api/orders/${id}/verify-payment`, data); }
  getMyOrders(params = {})  {
    const q = new URLSearchParams(params).toString();
    return this._req('GET', `/api/orders${q ? '?' + q : ''}`);
  }
  getOrder(orderNum, contact = '') {
    const q = contact ? `?contact=${encodeURIComponent(contact)}` : '';
    return this._req('GET', `/api/orders/${encodeURIComponent(orderNum)}${q}`);
  }
  cancelOrder(id)           { return this._req('POST', `/api/orders/${id}/cancel`); }

  // ── QUOTES & CONTACT ────────────────────────
  submitQuote(data)         { return this._req('POST', '/api/quotes', data); }
  trackQuote(uuid)          { return this._req('GET', `/api/quotes/track/${encodeURIComponent(uuid)}`); }
  sendMessage(data)         { return this._req('POST', '/api/contact', data); }
  subscribe(email, name)    { return this._req('POST', '/api/contact/newsletter', { email, name }); }
  unsubscribe(email)        { return this._req('POST', '/api/contact/newsletter/unsubscribe', { email }); }

  // ── WISHLIST ────────────────────────────────
  getWishlist()             { return this._req('GET', '/api/wishlist'); }
  addWishlist(product_id)   { return this._req('POST', '/api/wishlist', { product_id }); }
  removeWishlist(productId) { return this._req('DELETE', `/api/wishlist/${productId}`); }
  moveToCart(productId)     { return this._req('POST', `/api/wishlist/move-to-cart/${productId}`); }

  // ── FILE UPLOAD ─────────────────────────────
  async uploadFile(file, type = 'products') {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${this.base}/api/upload?type=${encodeURIComponent(type)}`, {
      method: 'POST',
      headers: {
        'X-Session-Id': this.sessionId,
        ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}),
      },
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Upload failed');
    return data;
  }

  // ── ADMIN ───────────────────────────────────
  adminDashboard()                   { return this._req('GET', '/api/admin/dashboard'); }
  adminGetProducts(p = {})           { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/products${q ? '?' + q : ''}`); }
  adminGetProduct(id)                { return this._req('GET', `/api/admin/products/${id}`); }
  adminCreateProduct(data)           { return this._req('POST', '/api/admin/products', data); }
  adminUpdateProduct(id, data)       { return this._req('PUT', `/api/admin/products/${id}`, data); }
  adminDeleteProduct(id)             { return this._req('DELETE', `/api/admin/products/${id}`); }
  adminUpdateBulkPricing(id, pricing){ return this._req('PUT', `/api/admin/products/${id}/bulk-pricing`, { pricing }); }
  adminAddProductImage(id, data)     { return this._req('POST', `/api/admin/products/${id}/images`, data); }
  adminDeleteProductImage(id, imgId) { return this._req('DELETE', `/api/admin/products/${id}/images/${imgId}`); }
  adminGetCategories()               { return this._req('GET', '/api/admin/categories'); }
  adminCreateCategory(data)          { return this._req('POST', '/api/admin/categories', data); }
  adminUpdateCategory(id, data)      { return this._req('PUT', `/api/admin/categories/${id}`, data); }
  adminDeleteCategory(id)            { return this._req('DELETE', `/api/admin/categories/${id}`); }
  adminGetOrders(p = {})             { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/orders${q ? '?' + q : ''}`); }
  adminGetOrder(id)                  { return this._req('GET', `/api/admin/orders/${id}`); }
  adminUpdateOrderStatus(id, data)   { return this._req('PUT', `/api/admin/orders/${id}/status`, data); }
  adminGetUsers(p = {})              { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/users${q ? '?' + q : ''}`); }
  adminGetCustomers(p = {})          { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/customers${q ? '?' + q : ''}`); }
  adminUpdateUserRole(id, role)      { return this._req('PUT', `/api/admin/users/${id}/role`, { role }); }
  adminGetQuotes(p = {})             { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/quotes${q ? '?' + q : ''}`); }
  adminUpdateQuote(id, data)         { return this._req('PUT', `/api/admin/quotes/${id}`, data); }
  adminGetMessages(p = {})           { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/messages${q ? '?' + q : ''}`); }
  adminUpdateMessage(id, status)     { return this._req('PUT', `/api/admin/messages/${id}`, { status }); }
  adminGetCoupons()                  { return this._req('GET', '/api/admin/coupons'); }
  adminCreateCoupon(data)            { return this._req('POST', '/api/admin/coupons', data); }
  adminUpdateCoupon(id, data)        { return this._req('PUT', `/api/admin/coupons/${id}`, data); }
  adminDeleteCoupon(id)              { return this._req('DELETE', `/api/admin/coupons/${id}`); }
  adminGetReviews(p = {})            { const q = new URLSearchParams(p).toString(); return this._req('GET', `/api/admin/reviews${q ? '?' + q : ''}`); }
  adminApproveReview(id, approve)    { return this._req('PUT', `/api/admin/reviews/${id}/approve`, { approve }); }
  adminDeleteReview(id)              { return this._req('DELETE', `/api/admin/reviews/${id}`); }
  adminGetNewsletter()               { return this._req('GET', '/api/admin/newsletter'); }
  adminGetWishlists()                { return this._req('GET', '/api/admin/wishlists'); }
  adminGetBanners()                  { return this._req('GET', '/api/admin/banners'); }
  adminCreateBanner(data)            { return this._req('POST', '/api/admin/banners', data); }
  adminUpdateBanner(id, data)        { return this._req('PUT', `/api/admin/banners/${id}`, data); }
  adminDeleteBanner(id)              { return this._req('DELETE', `/api/admin/banners/${id}`); }
  adminGetTestimonials()             { return this._req('GET', '/api/admin/testimonials'); }
  adminCreateTestimonial(data)       { return this._req('POST', '/api/admin/testimonials', data); }
  adminUpdateTestimonial(id, data)   { return this._req('PUT', `/api/admin/testimonials/${id}`, data); }
  adminDeleteTestimonial(id)         { return this._req('DELETE', `/api/admin/testimonials/${id}`); }
  adminGetBrandPartners()            { return this._req('GET', '/api/admin/brand-partners'); }
  adminCreateBrandPartner(data)      { return this._req('POST', '/api/admin/brand-partners', data); }
  adminDeleteBrandPartner(id)        { return this._req('DELETE', `/api/admin/brand-partners/${id}`); }
  adminGetPrintOptions()             { return this._req('GET', '/api/admin/print-options'); }
  adminUpdatePrintOption(id, data)   { return this._req('PUT', `/api/admin/print-options/${id}`, data); }
  adminGetSettings()                 { return this._req('GET', '/api/admin/settings'); }
  adminUpdateSettings(settings)      { return this._req('PUT', '/api/admin/settings', { settings }); }
  adminGetAuditLogs()                { return this._req('GET', '/api/admin/audit-logs'); }
}

window.API = new ConvocAPI();
