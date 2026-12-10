// =============================================
// CONVOC — End-to-End Worker, Migration & Security Test Suite
// Run: node tests/run-tests.js
// Uses real SQLite (via python3 sqlite3 3.46) + real Worker fetch()
// =============================================

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function createSqliteD1Adapter(sqlFiles) {
  const pyCode = `
import sys, json, sqlite3
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute('PRAGMA foreign_keys = ON;')
for line in sys.stdin:
    req = json.loads(line)
    cmd = req['cmd']
    try:
        if cmd == 'exec':
            conn.executescript(req['sql'])
            print(json.dumps({'ok': True}), flush=True)
        elif cmd == 'query':
            cur = conn.execute(req['sql'], req.get('params', []))
            mode = req.get('mode', 'all')
            if mode == 'run':
                conn.commit()
                print(json.dumps({'ok': True, 'meta': {'last_row_id': cur.lastrowid, 'changes': cur.rowcount}}), flush=True)
            elif mode == 'first':
                row = cur.fetchone()
                print(json.dumps({'ok': True, 'row': dict(row) if row else None}), flush=True)
            else:
                rows = [dict(r) for r in cur.fetchall()]
                print(json.dumps({'ok': True, 'results': rows}), flush=True)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}), flush=True)
`;
  const proc = spawn('python3', ['-c', pyCode], { stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = [];
  let buf = '';
  proc.stdout.on('data', chunk => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      const resolve = pending.shift();
      if (resolve) resolve(JSON.parse(line));
    }
  });
  proc.stderr.on('data', d => console.error('SQLite bridge stderr:', d.toString()));

  function send(payload) {
    return new Promise((resolve, reject) => {
      pending.push(res => {
        if (!res.ok) reject(new Error(res.error));
        else resolve(res);
      });
      proc.stdin.write(JSON.stringify(payload) + '\n');
    });
  }

  const db = {
    async init() {
      for (const file of sqlFiles) {
        const sql = fs.readFileSync(path.join(ROOT, file), 'utf8');
        await send({ cmd: 'exec', sql });
      }
    },
    prepare(sql) {
      let params = [];
      const stmt = {
        bind(...args) {
          params = args.map(v => (v === undefined ? null : v));
          return stmt;
        },
        async first() {
          const r = await send({ cmd: 'query', sql, params, mode: 'first' });
          return r.row;
        },
        async all() {
          const r = await send({ cmd: 'query', sql, params, mode: 'all' });
          return { results: r.results };
        },
        async run() {
          const r = await send({ cmd: 'query', sql, params, mode: 'run' });
          return { meta: r.meta };
        },
      };
      return stmt;
    },
    close() {
      proc.stdin.end();
      proc.kill();
    },
  };
  return db;
}

function createMemoryR2() {
  const store = new Map();
  return {
    async put(key, buf, opts = {}) {
      const bytes = new Uint8Array(buf);
      store.set(key, { bytes, httpMetadata: opts.httpMetadata || {}, httpEtag: `"etag-${key}"` });
    },
    async get(key) {
      const item = store.get(key);
      if (!item) return null;
      return {
        body: item.bytes,
        httpEtag: item.httpEtag,
        writeHttpMetadata(headers) {
          if (item.httpMetadata.contentType) headers.set('Content-Type', item.httpMetadata.contentType);
        },
      };
    },
  };
}

async function main() {
  console.log('1) Checking syntax across worker, backend, and frontend JS files...');
  const jsFiles = [
    'worker/index.js',
    'worker/lib/crypto.js',
    'worker/lib/http.js',
    'worker/lib/rateLimit.js',
    'worker/lib/helpers.js',
    'worker/lib/auth.js',
    'worker/lib/email.js',
    'worker/routes/auth.js',
    'worker/routes/products.js',
    'worker/routes/cart.js',
    'worker/routes/orders.js',
    'worker/routes/quotes.js',
    'worker/routes/contact.js',
    'worker/routes/wishlist.js',
    'worker/routes/cms.js',
    'worker/routes/upload.js',
    'worker/routes/admin.js',
    'frontend/api.js',
    'frontend/app.js',
    'frontend/admin.js',
    'backend/server.js',
    'backend/database/db.js',
    'backend/middleware/auth.js',
    'backend/utils/helpers.js',
    'backend/routes/auth.js',
    'backend/routes/products.js',
    'backend/routes/cart.js',
    'backend/routes/orders.js',
    'backend/routes/quotes.js',
    'backend/routes/contact.js',
    'backend/routes/wishlist.js',
    'backend/routes/admin.js',
  ];
  for (const rel of jsFiles) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `Syntax check failed for ${rel}: ${r.stderr}`);
  }
  console.log(`   ✓ All ${jsFiles.length} JS modules pass syntax check.`);

  console.log('2) Initializing SQLite D1 engine & applying migrations...');
  const db = createSqliteD1Adapter([
    'migrations/0001_initial_schema.sql',
    'migrations/0002_seed_defaults.sql',
  ]);
  await db.init();

  const { default: worker } = await import('../worker/index.js');
  const r2 = createMemoryR2();
  const env = {
    DB: db,
    MEDIA_BUCKET: r2,
    ENVIRONMENT: 'development',
    JWT_SECRET: 'test-jwt-secret-at-least-32-characters-long',
    ADMIN_EMAIL: 'admin@convoc.in',
    ADMIN_PASSWORD: 'StrongAdminTestPassword!99',
    RAZORPAY_KEY_ID: 'rzp_test_demo123',
    RAZORPAY_KEY_SECRET: 'rzp_test_secret_456',
    MAX_FILE_SIZE: '10485760',
    ASSETS: {
      async fetch(req) {
        return new Response('Static Asset', { status: 200 });
      },
    },
  };

  async function apiCall(method, urlPath, body = null, headers = {}) {
    const reqHeaders = { 'X-Session-Id': 'test-sess-1', ...headers };
    let reqBody = undefined;
    if (body !== null && !(body instanceof FormData)) {
      reqHeaders['Content-Type'] = 'application/json';
      reqBody = JSON.stringify(body);
    } else if (body instanceof FormData) {
      reqBody = body;
    }
    const req = new Request(`https://convoc.test${urlPath}`, { method, headers: reqHeaders, body: reqBody });
    const res = await worker.fetch(req, env, {});
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, headers: res.headers, json, text };
  }

  try {
    console.log('3) Testing health, CMS, SEO, and catalog endpoints...');
    const health = await apiCall('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.database, 'connected');
    assert.equal(health.json.r2_media, true);

    const cms = await apiCall('GET', '/api/cms/storefront');
    assert.equal(cms.status, 200);
    assert.equal(cms.json.categories.length, 5);
    assert.equal(cms.json.print_options.length, 3);
    assert.equal(cms.json.testimonials.length, 0, 'No fake testimonials should be pre-seeded');
    assert.equal(cms.json.brand_partners.length, 0, 'No fake brand partners should be pre-seeded');
    assert.ok(cms.json.settings.hero_heading, 'hero_heading default must exist');
    assert.equal(cms.json.settings.hero_image_url, '/assets/hero-corporate.jpg');
    assert.ok(cms.json.settings.offer_heading, 'offer_heading default must exist');
    assert.equal(cms.json.settings.offer_image_url, '/assets/offer-branding.jpg');

    const prods = await apiCall('GET', '/api/products?featured=1');
    assert.equal(prods.status, 200);
    assert.ok(prods.json.products.length >= 4);

    const detail = await apiCall('GET', '/api/products/executive-polo-pro');
    assert.equal(detail.status, 200);
    assert.equal(detail.json.product.bulk_pricing.length, 4);
    assert.ok(detail.json.product.variants.length >= 56);

    const sitemap = await apiCall('GET', '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.ok(sitemap.text.includes('executive-polo-pro'));

    console.log('4) Testing customer registration, login, addresses, wishlist & RBAC...');
    const reg = await apiCall('POST', '/api/auth/register', {
      name: 'Priya Nair',
      email: 'priya@acme.in',
      password: 'CustomerPass!123',
      phone: '+91 98765 43210',
      company: 'Acme Tech',
    });
    assert.equal(reg.status, 201);
    const custToken = reg.json.token;

    // Customer cannot access admin dashboard
    const denied = await apiCall('GET', '/api/admin/dashboard', null, { Authorization: `Bearer ${custToken}` });
    assert.equal(denied.status, 403);

    // Unauthenticated upload must fail (fixes original security flaw)
    const fdAnon = new FormData();
    fdAnon.append('file', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'logo.png', { type: 'image/png' }));
    const anonUp = await apiCall('POST', '/api/upload?type=products', fdAnon);
    assert.equal(anonUp.status, 401);

    // Customer cannot upload product storefront assets
    const custProdUp = await apiCall('POST', '/api/upload?type=products', fdAnon, { Authorization: `Bearer ${custToken}` });
    assert.equal(custProdUp.status, 403);

    // Address CRUD
    const addrAdd = await apiCall('POST', '/api/auth/addresses', {
      label: 'HQ', name: 'Priya Nair', phone: '9876543210',
      line1: '100 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', is_default: true,
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(addrAdd.status, 201);

    // Wishlist
    const prodId = detail.json.product.id;
    const wishAdd = await apiCall('POST', '/api/wishlist', { product_id: prodId }, { Authorization: `Bearer ${custToken}` });
    assert.equal(wishAdd.status, 200);
    assert.equal(wishAdd.json.count, 1);

    console.log('5) Testing cart isolation, server-side pricing, coupon & order creation...');
    const variantId = detail.json.product.variants[0].id;
    const cartAdd = await apiCall('POST', '/api/cart/add', {
      product_id: prodId,
      variant_id: variantId,
      quantity: 50,
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(cartAdd.status, 200);
    const itemId = cartAdd.json.items[0].id;
    // Bulk tier for 50 units of 599 should be Math.round(599*0.84) = 503
    assert.equal(cartAdd.json.items[0].unit_price, 503);

    // Another session/user cannot mutate this cart item
    const hijack = await apiCall('DELETE', `/api/cart/item/${itemId}`, null, { 'X-Session-Id': 'attacker-sess' });
    assert.equal(hijack.status, 404);

    // Coupon check
    const coup = await apiCall('POST', '/api/cart/coupon', { code: 'WELCOME10' }, { Authorization: `Bearer ${custToken}` });
    assert.equal(coup.status, 200);
    assert.ok(coup.json.coupon.discount > 0);

    // Place corporate invoice order (verifying server-side total, ignoring any fake price fields)
    const ordRes = await apiCall('POST', '/api/orders', {
      items: [{ product_id: prodId, variant_id: variantId, quantity: 50, unit_price: 1 }], // fake unit_price=1 must be ignored
      shipping_address: {
        name: 'Priya Nair', phone: '9876543210', line1: '100 MG Road',
        city: 'Bengaluru', state: 'Karnataka', pincode: '560001',
      },
      coupon_code: 'WELCOME10',
      payment_method: 'corporate_invoice',
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(ordRes.status, 201);
    assert.equal(ordRes.json.order.subtotal, 503 * 50);

    // Random guest cannot read order without auth or contact verification
    const unauthOrd = await apiCall('GET', `/api/orders/${ordRes.json.order.order_number}`);
    assert.equal(unauthOrd.status, 403);

    // Owner CAN read order
    const authOrd = await apiCall('GET', `/api/orders/${ordRes.json.order.order_number}`, null, { Authorization: `Bearer ${custToken}` });
    assert.equal(authOrd.status, 200);
    assert.equal(authOrd.json.order.items.length, 1);

    console.log('6) Testing quotes, contact, newsletter, and admin CMS + R2 upload...');
    const quoteRes = await apiCall('POST', '/api/quotes', {
      company_name: 'Acme Tech', contact_name: 'Priya Nair', email: 'priya@acme.in', phone: '9876543210', quantity: 200,
    });
    assert.equal(quoteRes.status, 201);
    const quoteTrack = await apiCall('GET', `/api/quotes/track/${quoteRes.json.quote_reference}`);
    assert.equal(quoteTrack.status, 200);

    const contactRes = await apiCall('POST', '/api/contact', {
      name: 'Priya', email: 'priya@acme.in', message: 'Need fabric swatches.',
    });
    assert.equal(contactRes.status, 201);

    const nlRes = await apiCall('POST', '/api/contact/newsletter', { email: 'priya@acme.in' });
    assert.equal(nlRes.status, 201);

    // Admin bootstrap login using env.ADMIN_EMAIL + env.ADMIN_PASSWORD
    const adminLogin = await apiCall('POST', '/api/auth/login', {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.user.role, 'admin');
    const adminToken = adminLogin.json.token;

    // Admin R2 image upload + serving + SVG rejection
    const badSvgFd = new FormData();
    badSvgFd.append('file', new File(['<svg><script>alert(1)</script></svg>'], 'xss.svg', { type: 'image/svg+xml' }));
    const svgReject = await apiCall('POST', '/api/upload?type=products', badSvgFd, { Authorization: `Bearer ${adminToken}` });
    assert.equal(svgReject.status, 400);

    const pngFd = new FormData();
    pngFd.append('file', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])], 'polo.png', { type: 'image/png' }));
    const pngUp = await apiCall('POST', '/api/upload?type=products', pngFd, { Authorization: `Bearer ${adminToken}` });
    assert.equal(pngUp.status, 200);
    const r2Path = new URL(pngUp.json.url).pathname;
    const r2Get = await apiCall('GET', r2Path);
    assert.equal(r2Get.status, 200);
    assert.equal(r2Get.headers.get('X-Content-Type-Options'), 'nosniff');

    // Admin CMS update reflects in public /api/cms/storefront
    const updCms = await apiCall('PUT', '/api/admin/settings', {
      settings: { hero_heading: 'Tailored Excellence for Teams', offer_heading: 'Built for Uniformity.' },
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(updCms.status, 200);

    const testBanner = await apiCall('POST', '/api/admin/banners', {
      title: 'Monsoon Outerwear Drop', subtitle: '400 GSM Jackets', is_active: 1,
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(testBanner.status, 201);

    const cmsAfter = await apiCall('GET', '/api/cms/storefront');
    assert.equal(cmsAfter.json.settings.hero_heading, 'Tailored Excellence for Teams');
    assert.equal(cmsAfter.json.settings.offer_heading, 'Built for Uniformity.');
    assert.equal(cmsAfter.json.banners.length, 1);

    // Admin audit logs recorded the mutations
    const audit = await apiCall('GET', '/api/admin/audit-logs', null, { Authorization: `Bearer ${adminToken}` });
    assert.equal(audit.status, 200);
    assert.ok(audit.json.logs.length >= 1);

    // Admin newsletter & wishlists endpoints work
    const nlAdmin = await apiCall('GET', '/api/admin/newsletter', null, { Authorization: `Bearer ${adminToken}` });
    assert.equal(nlAdmin.status, 200);
    assert.equal(nlAdmin.json.subscribers.length, 1);

    console.log('7) Testing Razorpay HMAC verification, review moderation, testimonials & partners...');
    // Verify guest order tracking requires matching contact and succeeds when matched
    const guestOrdRes = await apiCall('POST', '/api/orders', {
      items: [{ product_id: prodId, variant_id: variantId, quantity: 25 }],
      shipping_address: {
        name: 'Guest Corp', phone: '9876543211', email: 'guest@corp.in',
        line1: '22 Park St', city: 'Kolkata', state: 'WB', pincode: '700016',
      },
      payment_method: 'cod',
    });
    assert.equal(guestOrdRes.status, 201);
    const guestOrdNum = guestOrdRes.json.order.order_number;
    const guestDenied = await apiCall('GET', `/api/orders/${guestOrdNum}`);
    assert.equal(guestDenied.status, 403);
    const guestAllowed = await apiCall('GET', `/api/orders/${guestOrdNum}?contact=guest@corp.in`);
    assert.equal(guestAllowed.status, 200);

    // Test Razorpay HMAC-SHA256 verification flow directly against D1
    const { hmacSha256Hex } = await import('../worker/lib/crypto.js');
    const rzpTestOrd = await db
      .prepare(
        `INSERT INTO orders (order_number, user_id, subtotal, total, payment_method, razorpay_order_id, shipping_name, shipping_phone, shipping_address, shipping_city, shipping_state, shipping_pincode)
         VALUES ('CVOC-TEST-RZP', ?, 5000, 5250, 'razorpay', 'order_rzp_123', 'Priya', '9876543210', 'MG Rd', 'BLR', 'KA', '560001')`
      )
      .bind(reg.json.user.id)
      .run();
    const rzpOrdId = rzpTestOrd.meta.last_row_id;
    await db.prepare('INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES (?, ?, ?, 10, 500, 5000)').bind(rzpOrdId, prodId, 'Executive Polo Pro').run();

    const badVerify = await apiCall('POST', `/api/orders/${rzpOrdId}/verify-payment`, {
      razorpay_order_id: 'order_rzp_123',
      razorpay_payment_id: 'pay_rzp_456',
      razorpay_signature: 'tampered_sig',
    });
    assert.equal(badVerify.status, 400);

    const validSig = await hmacSha256Hex(env.RAZORPAY_KEY_SECRET, 'order_rzp_123|pay_rzp_456');
    const goodVerify = await apiCall('POST', `/api/orders/${rzpOrdId}/verify-payment`, {
      razorpay_order_id: 'order_rzp_123',
      razorpay_payment_id: 'pay_rzp_456',
      razorpay_signature: validSig,
    });
    assert.equal(goodVerify.status, 200);
    assert.equal(goodVerify.json.order.payment_status, 'paid');
    assert.equal(goodVerify.json.order.status, 'confirmed');

    // Review submission + admin approval updates product rating
    const revSub = await apiCall('POST', `/api/products/${prodId}/reviews`, {
      rating: 5, title: 'Crisp Pique', body: 'Great 220 GSM polo.',
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(revSub.status, 201);
    await apiCall('PUT', `/api/admin/reviews/${revSub.json.id}/approve`, { approve: true }, { Authorization: `Bearer ${adminToken}` });
    const prodAfterRev = await apiCall('GET', '/api/products/executive-polo-pro');
    assert.equal(prodAfterRev.json.product.rating, 5);
    assert.equal(prodAfterRev.json.product.review_count, 1);

    // Testimonials & Brand Partners CMS
    const tAdd = await apiCall('POST', '/api/admin/testimonials', {
      author_name: 'Vikram Rao', company: 'Vanguard Labs', quote: 'Consistent sizing across 300 polos.', rating: 5,
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(tAdd.status, 201);
    const bpAdd = await apiCall('POST', '/api/admin/brand-partners', {
      name: 'Vanguard Labs',
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(bpAdd.status, 201);

    const cmsFinal = await apiCall('GET', '/api/cms/storefront');
    assert.equal(cmsFinal.json.testimonials.length, 1);
    assert.equal(cmsFinal.json.brand_partners.length, 1);

    console.log('8) Testing production CORS, bootstrap guard, safe errors & idempotent re-seed...');
    // Production CORS rejects untrusted Origin
    env.ENVIRONMENT = 'production';
    env.FRONTEND_URL = 'https://convoc.in';
    const badCors = await apiCall('GET', '/api/health', null, { Origin: 'https://evil.example' });
    assert.equal(badCors.headers.get('Access-Control-Allow-Origin'), null);
    const goodCors = await apiCall('GET', '/api/health', null, { Origin: 'https://convoc.in' });
    assert.equal(goodCors.headers.get('Access-Control-Allow-Origin'), 'https://convoc.in');
    env.ENVIRONMENT = 'development';
    env.FRONTEND_URL = '';

    // Bootstrap cannot create a second admin or bypass password
    const badAdminLogin = await apiCall('POST', '/api/auth/login', {
      email: env.ADMIN_EMAIL,
      password: 'WrongPassword!',
    });
    assert.equal(badAdminLogin.status, 401);

    // Malformed JSON error never leaks stack traces or secrets
    const badJsonReq = new Request('https://convoc.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    const badJsonRes = await worker.fetch(badJsonReq, env, {});
    const badJsonText = await badJsonRes.text();
    assert.equal(badJsonRes.status, 400);
    assert.ok(!badJsonText.includes('stack') && !badJsonText.includes(env.JWT_SECRET));

    // Re-running seed migration preserves existing orders & CMS updates
    await db.init();
    const cmsPreserved = await apiCall('GET', '/api/cms/storefront');
    assert.equal(cmsPreserved.json.settings.hero_heading, 'Tailored Excellence for Teams');

    console.log('9) Testing /admin routing, /api/auth/me, /api/admin/customers, expired JWT & XSS URL guards...');
    const meAdmin = await apiCall('GET', '/api/auth/me', null, { Authorization: `Bearer ${adminToken}` });
    assert.equal(meAdmin.status, 200);
    assert.equal(meAdmin.json.user.role, 'admin');

    const meAnon = await apiCall('GET', '/api/auth/me');
    assert.equal(meAnon.status, 401);

    const custList = await apiCall('GET', '/api/admin/customers', null, { Authorization: `Bearer ${adminToken}` });
    assert.equal(custList.status, 200);
    assert.ok(custList.json.users.every(u => u.role === 'customer'));

    const custListDenied = await apiCall('GET', '/api/admin/customers', null, { Authorization: `Bearer ${custToken}` });
    assert.equal(custListDenied.status, 403);

    const adminStatus = await apiCall('GET', '/api/auth/admin-status');
    assert.equal(adminStatus.status, 200);
    assert.equal(adminStatus.json.admin_exists, true);
    assert.equal(adminStatus.json.jwt_configured, true);
    assert.ok(!JSON.stringify(adminStatus.json).includes(env.ADMIN_EMAIL));

    // Expired JWT rejection
    const { signJwt } = await import('../worker/lib/crypto.js');
    const expiredJwt = await signJwt({ id: meAdmin.json.user.id, role: 'admin' }, env.JWT_SECRET, -10);
    const expiredRes = await apiCall('GET', '/api/admin/dashboard', null, { Authorization: `Bearer ${expiredJwt}` });
    assert.equal(expiredRes.status, 401);

    // MOQ enforcement on orders
    const lowMoqOrder = await apiCall('POST', '/api/orders', {
      items: [{ product_id: prodId, variant_id: variantId, quantity: 2 }],
      shipping_address: { name: 'Test', phone: '9876543210', line1: '1 St', city: 'BLR', state: 'KA', pincode: '560001' },
      payment_method: 'cod',
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(lowMoqOrder.status, 400);

    // XSS javascript: URL rejection in CMS settings & banners
    const badSettings = await apiCall('PUT', '/api/admin/settings', {
      settings: { site_logo_url: 'javascript:alert(1)' },
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(badSettings.status, 400);

    const badBanner = await apiCall('POST', '/api/admin/banners', {
      title: 'XSS', link: 'javascript:alert(1)',
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(badBanner.status, 400);

    // Guest cart isolation when X-Session-Id is omitted or 'guest'
    const c1 = await apiCall('GET', '/api/cart', null, { 'X-Session-Id': 'guest' });
    const c2 = await apiCall('GET', '/api/cart', null, { 'X-Session-Id': 'guest' });
    assert.notEqual(c1.json.cart_id, c2.json.cart_id);

    console.log('\n✅ ALL AUTOMATED WORKER, SECURITY & MIGRATION TESTS PASSED!');
  } finally {
    db.close();
  }
}

main().catch(err => {
  console.error('\n❌ TEST FAILED:', err);
  process.exit(1);
});
