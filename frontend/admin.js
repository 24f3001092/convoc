// =============================================
// CONVOC — Admin Dashboard Controller
// frontend/admin.js
// =============================================

const adminApi = new ConvocAPI();
adminApi.token = localStorage.getItem('convoc_admin_token') || null;
adminApi.setToken = function (t) {
  this.token = t || null;
  if (t) localStorage.setItem('convoc_admin_token', t);
  else localStorage.removeItem('convoc_admin_token');
};
const _origReq = adminApi._req.bind(adminApi);
adminApi._req = async function (method, path, body = null) {
  try {
    return await _origReq(method, path, body);
  } catch (err) {
    if ((err.status === 401 || err.status === 403) && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/admin-status')) {
      handleExpiredSession(err.status === 403 ? 'Administrator privileges required.' : 'Session expired. Please sign in again.');
    }
    throw err;
  }
};

function handleExpiredSession(msg = 'Session expired. Please sign in again.') {
  adminApi.setToken(null);
  const shell = document.getElementById('admin-shell');
  const login = document.getElementById('login-screen');
  if (shell) shell.hidden = true;
  if (login) login.style.display = 'flex';
  const errEl = document.getElementById('login-err');
  if (errEl) errEl.innerHTML = `<div class="alert alert-error">${esc(msg)}</div>`;
}

let adminCategories = [];
let adminQuotesCache = [];
let adminMessagesCache = [];
let adminCouponsCache = [];
let adminBannersCache = [];
let adminTestimonialsCache = [];

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inr(n) {
  return '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
}

function toast(msg) {
  const t = document.getElementById('toaster');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('show'), 3200);
}

function openAdminModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-overlay').classList.add('open');
}

function closeAdminModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

function toggleAdminSidebar() {
  document.getElementById('admin-side').classList.toggle('open');
}

function updateClock() {
  const el = document.getElementById('topbar-time');
  if (el) el.textContent = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}
setInterval(updateClock, 10000);
updateClock();

// ── AUTHENTICATION ───────────────────────────────
async function doAdminLogin(e) {
  e.preventDefault();
  const errEl = document.getElementById('login-err');
  const btn = document.getElementById('admin-login-btn');
  errEl.innerHTML = '';
  if (btn) btn.disabled = true;
  try {
    const email = document.getElementById('admin-email').value.trim();
    const pass = document.getElementById('admin-pass').value;
    const res = await adminApi.login(email, pass);
    if (!['admin', 'manager'].includes(res.user?.role)) {
      adminApi.setToken(null);
      throw new Error('This account does not have administrator privileges');
    }
    showAdminShell(res.user);
    toast('Signed in ✓');
  } catch (err) {
    errEl.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function doAdminLogout() {
  adminApi.setToken(null);
  document.getElementById('admin-shell').hidden = true;
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('login-err').innerHTML = '';
  checkAdminSetupStatus();
}

function showAdminShell(user) {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('admin-shell').hidden = false;
  document.getElementById('admin-name').textContent = user.name || 'Admin';
  document.getElementById('admin-role-lbl').textContent = user.role || 'admin';
  document.getElementById('admin-email-lbl').textContent = user.email || '';
  loadDashboard();
}

async function showAdminPage(page, navBtn) {
  document.querySelectorAll('.admin-main .pg').forEach(p => p.classList.remove('on'));
  document.getElementById('pg-' + page)?.classList.add('on');
  document.querySelectorAll('.admin-nav-btn').forEach(b => b.classList.remove('on'));
  if (navBtn) navBtn.classList.add('on');
  if (window.innerWidth <= 900) document.getElementById('admin-side').classList.remove('open');

  const titles = {
    dashboard: 'Analytics',
    products: 'Products & Media',
    categories: 'Categories',
    'print-options': 'Branding Options',
    reviews: 'Customer Reviews',
    orders: 'Orders Management',
    quotes: 'Corporate Quotes',
    coupons: 'Coupons',
    users: 'Customers & Roles',
    messages: 'Contact Enquiries',
    newsletter: 'Newsletter Subscribers',
    wishlists: 'Wishlist Demand',
    'cms-content': 'Hero & Brand Content',
    banners: 'Promotional Banners',
    testimonials: 'Client Testimonials',
    partners: 'Brand Partners',
    settings: 'Business & SEO Settings',
    audit: 'Audit Logs',
  };
  document.getElementById('page-title').textContent = titles[page] || page;

  const loaders = {
    dashboard: loadDashboard,
    products: loadAdminProducts,
    categories: loadAdminCategories,
    'print-options': loadPrintOptions,
    reviews: loadAdminReviews,
    orders: loadAdminOrders,
    quotes: loadAdminQuotes,
    coupons: loadAdminCoupons,
    users: loadAdminUsers,
    messages: loadAdminMessages,
    newsletter: loadAdminNewsletter,
    wishlists: loadAdminWishlists,
    'cms-content': loadAdminSettings,
    banners: loadAdminBanners,
    testimonials: loadAdminTestimonials,
    partners: loadAdminPartners,
    settings: loadAdminSettings,
    audit: loadAdminAudit,
  };
  if (loaders[page]) {
    try {
      await loaders[page]();
    } catch (err) {
      toast(err.message || 'Failed to load section');
    }
  }
}

// ── ANALYTICS DASHBOARD ──────────────────────────
async function loadDashboard() {
  try {
    const d = await adminApi.adminDashboard();
    const o = d.overview || {};
    document.getElementById('s-revenue').textContent = inr(o.total_revenue);
    document.getElementById('s-month-rev').textContent = `This month: ${inr(o.month_revenue)} · Today: ${inr(o.today_revenue)}`;
    document.getElementById('s-orders').textContent = o.total_orders || 0;
    document.getElementById('s-pending-sub').textContent = `Pending: ${o.pending_orders || 0} · Today: ${o.today_orders || 0}`;
    document.getElementById('s-users').textContent = o.total_customers || 0;
    document.getElementById('s-subs-sub').textContent = `Newsletter: ${o.newsletter_subs || 0}`;
    document.getElementById('s-products').textContent = o.total_products || 0;
    document.getElementById('s-quotes-sub').textContent = `New Quotes: ${o.new_quotes || 0} · Low stock: ${o.low_stock || 0}`;

    document.getElementById('pending-badge').textContent = o.pending_orders || 0;
    document.getElementById('quote-badge').textContent = o.new_quotes || 0;
    document.getElementById('msg-badge').textContent = o.unread_messages || 0;

    // Revenue bar chart
    const chartEl = document.getElementById('rev-chart');
    const chart = d.revenue_chart || [];
    if (!chart.length) {
      chartEl.innerHTML = '<div class="body-sm" style="margin:auto">No paid order revenue recorded yet.</div>';
    } else {
      const max = Math.max(...chart.map(c => Number(c.revenue || 0)), 1);
      chartEl.innerHTML = chart
        .map(c => {
          const pct = Math.max(8, Math.round((Number(c.revenue) / max) * 100));
          return `<div class="chart-col" title="${esc(c.month)}: ${inr(c.revenue)} (${c.orders} orders)">
            <div style="font-size:10px;color:var(--accent);font-weight:600">${inr(c.revenue)}</div>
            <div class="chart-bar" style="height:${pct}%"></div>
            <div style="font-size:10px;color:var(--muted)">${esc(c.month)}</div>
          </div>`;
        })
        .join('');
    }

    // Breakdown
    const bdEl = document.getElementById('dash-breakdown');
    const statuses = d.order_status_breakdown || [];
    const tops = d.top_products || [];
    bdEl.innerHTML = `
      <div style="margin-bottom:14px">
        <div class="form-label" style="margin-bottom:8px">Orders by Status</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${statuses.length ? statuses.map(s => `<span class="sbadge sb-${esc(s.status)}">${esc(s.status)}: ${s.count}</span>`).join('') : '<span class="body-sm">No orders yet</span>'}
        </div>
      </div>
      <div>
        <div class="form-label" style="margin-bottom:8px">Top Paid Products</div>
        ${tops.length ? tops.map(t => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px solid var(--border)"><span>${esc(t.name)} (${t.sold} units)</span><span style="color:var(--accent);font-weight:600">${inr(t.revenue)}</span></div>`).join('') : '<span class="body-sm">No paid product sales yet</span>'}
      </div>`;

    document.getElementById('recent-orders-tb').innerHTML =
      (d.recent_orders || [])
        .map(
          r => `<tr>
            <td style="color:var(--accent);font-family:var(--fm);font-size:11px;font-weight:500">${esc(r.order_number)}</td>
            <td>${esc(r.customer || '—')}</td>
            <td>${r.items}</td>
            <td style="color:var(--ink);font-weight:600">${inr(r.total)}</td>
            <td><span class="sbadge sb-${esc(r.payment_status)}">${esc(r.payment_status)}</span></td>
            <td><span class="sbadge sb-${esc(r.status)}">${esc(r.status)}</span></td>
            <td>${esc(String(r.created_at || '').slice(0, 10))}</td>
          </tr>`
        )
        .join('') || '<tr><td colspan="7" style="text-align:center">No orders yet</td></tr>';
  } catch (err) {
    toast(err.message);
  }
}

// ── PRODUCTS & IMAGE UPLOADS ─────────────────────
async function loadAdminProducts() {
  try {
    const [catRes, res] = await Promise.all([
      adminApi.adminGetCategories(),
      adminApi.adminGetProducts({
        search: document.getElementById('prod-search')?.value || '',
        active: document.getElementById('prod-active-filter')?.value || '',
        limit: 100,
      }),
    ]);
    adminCategories = catRes.categories || [];
    document.getElementById('products-tb').innerHTML =
      (res.products || [])
        .map(
          p => `<tr>
            <td>
              <div style="display:flex;align-items:center;gap:10px">
                ${p.image ? `<img src="${esc(p.image)}" alt="" style="width:38px;height:38px;object-fit:cover;border-radius:6px;border:1px solid var(--border)">` : ''}
                <div><strong style="color:var(--ink)">${esc(p.name)}</strong><div style="font-size:11px;color:var(--muted)">${esc(p.slug)}</div></div>
              </div>
            </td>
            <td>${esc(p.category_name || '—')}</td>
            <td style="color:var(--accent);font-weight:600">${inr(p.base_price)}</td>
            <td>${p.stock}</td>
            <td>${p.total_sold || 0}</td>
            <td>${p.is_featured ? '<span class="sbadge sb-new">Featured</span>' : '—'}</td>
            <td><span class="sbadge ${p.is_active ? 'sb-active' : 'sb-inactive'}">${p.is_active ? 'Active' : 'Inactive'}</span></td>
            <td><div style="display:flex;gap:6px">
              <button class="act-btn" onclick="openProductModal(${p.id})">Edit / Media</button>
              <button class="act-btn danger" onclick="deactivateProduct(${p.id})">Deactivate</button>
            </div></td>
          </tr>`
        )
        .join('') || '<tr><td colspan="8" style="text-align:center">No products</td></tr>';
  } catch (err) {
    toast(err.message);
  }
}

async function openProductModal(id = null) {
  let prod = null;
  if (id) {
    const res = await adminApi.adminGetProduct(id);
    prod = res.product;
  }
  if (!adminCategories.length) {
    const c = await adminApi.adminGetCategories();
    adminCategories = c.categories || [];
  }

  const imgsHtml = (prod?.images || [])
    .map(
      im => `<div class="img-chip">
        <img src="${esc(im.url)}" alt="">
        <div style="padding:4px;display:flex;justify-content:space-between;align-items:center;font-size:10px">
          <span>${im.is_primary ? 'Primary' : ''}</span>
          <button type="button" class="act-btn danger" style="padding:2px 6px" onclick="deleteProdImage(${prod.id},${im.id})">✕</button>
        </div>
      </div>`
    )
    .join('');

  const tiers = prod?.bulk_pricing || [
    { min_qty: 25, max_qty: 49, price: prod?.base_price || 599, label: '25-49 units' },
    { min_qty: 50, max_qty: 99, price: '', label: '50-99 units' },
    { min_qty: 100, max_qty: 499, price: '', label: '100-499 units' },
    { min_qty: 500, max_qty: '', price: '', label: '500+ units' },
  ];

  openAdminModal(
    prod ? `Edit Product — ${prod.name}` : 'Create Product',
    `<form onsubmit="saveAdminProduct(event, ${prod?.id || 'null'})" style="display:flex;flex-direction:column;gap:14px">
       <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
         <div class="form-group"><label class="form-label">Product Name *</label><input class="form-input" id="pf-name" required value="${esc(prod?.name || '')}"></div>
         <div class="form-group"><label class="form-label">URL Slug *</label><input class="form-input" id="pf-slug" value="${esc(prod?.slug || '')}" ${prod ? 'readonly' : ''} placeholder="auto-generated-from-name"></div>
         <div class="form-group"><label class="form-label">Category</label>
           <select class="form-select" id="pf-cat">
             <option value="">Uncategorized</option>
             ${adminCategories.map(c => `<option value="${c.id}" ${prod?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
           </select>
         </div>
         <div class="form-group"><label class="form-label">Base Price (₹) *</label><input type="number" step="0.01" class="form-input" id="pf-price" required value="${prod?.base_price ?? ''}"></div>
         <div class="form-group"><label class="form-label">MRP / Compare Price (₹)</label><input type="number" step="0.01" class="form-input" id="pf-sale" value="${prod?.sale_price ?? ''}"></div>
         <div class="form-group"><label class="form-label">Stock Units</label><input type="number" class="form-input" id="pf-stock" value="${prod?.stock ?? 1000}"></div>
         <div class="form-group"><label class="form-label">MOQ</label><input type="number" class="form-input" id="pf-moq" value="${prod?.moq ?? 25}"></div>
         <div class="form-group"><label class="form-label">GSM</label><input type="number" class="form-input" id="pf-gsm" value="${prod?.gsm ?? 220}"></div>
         <div class="form-group" style="grid-column:1/-1"><label class="form-label">Fabric Composition</label><input class="form-input" id="pf-fabric" value="${esc(prod?.fabric || '')}"></div>
         <div class="form-group" style="grid-column:1/-1"><label class="form-label">Description</label><textarea class="form-input" id="pf-desc">${esc(prod?.description || '')}</textarea></div>
         <div class="form-group"><label class="form-label">Featured</label>
           <select class="form-select" id="pf-feat"><option value="0" ${!prod?.is_featured ? 'selected' : ''}>No</option><option value="1" ${prod?.is_featured ? 'selected' : ''}>Yes</option></select>
         </div>
         <div class="form-group"><label class="form-label">Status</label>
           <select class="form-select" id="pf-active"><option value="1" ${prod?.is_active !== 0 ? 'selected' : ''}>Active</option><option value="0" ${prod?.is_active === 0 ? 'selected' : ''}>Inactive</option></select>
         </div>
       </div>

       ${
         prod
           ? `<div style="border-top:1px solid var(--border);padding-top:14px">
                <div class="form-label" style="margin-bottom:8px">Product Images (R2 / Local Upload)</div>
                <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
                  <input type="file" id="pf-img-file" accept="image/*" style="font-size:12px">
                  <label style="font-size:12px"><input type="checkbox" id="pf-img-primary" checked> Set Primary</label>
                  <button type="button" class="btn-o btn-sm" onclick="uploadAndAttachProdImg(${prod.id})">Upload Image</button>
                </div>
                <div class="img-grid" id="pf-img-grid">${imgsHtml || '<span class="body-sm">No uploaded photos yet</span>'}</div>
              </div>
              <div style="border-top:1px solid var(--border);padding-top:14px">
                <div class="form-label" style="margin-bottom:8px">Bulk Pricing Tiers</div>
                <div id="pf-tiers" style="display:flex;flex-direction:column;gap:8px">
                  ${tiers
                    .map(
                      t => `<div style="display:grid;grid-template-columns:1fr 1fr 1fr 1.2fr;gap:8px" class="tier-row">
                        <input type="number" class="form-input t-min" placeholder="Min" value="${t.min_qty}">
                        <input type="number" class="form-input t-max" placeholder="Max (blank=∞)" value="${t.max_qty ?? ''}">
                        <input type="number" class="form-input t-pr" placeholder="₹ Price" value="${t.price}">
                        <input type="text" class="form-input t-lbl" placeholder="Label" value="${esc(t.label || '')}">
                      </div>`
                    )
                    .join('')}
                </div>
              </div>`
           : '<div class="alert alert-info">Save product first to upload multiple gallery images and customize bulk pricing tiers.</div>'
       }

       <button type="submit" class="btn-p">Save Product ✓</button>
     </form>`
  );
}

async function uploadAndAttachProdImg(prodId) {
  const file = document.getElementById('pf-img-file')?.files?.[0];
  if (!file) return toast('Choose an image first');
  try {
    const up = await adminApi.uploadFile(file, 'products');
    await adminApi.adminAddProductImage(prodId, {
      url: up.url,
      is_primary: document.getElementById('pf-img-primary').checked ? 1 : 0,
    });
    toast('Image uploaded ✓');
    openProductModal(prodId);
    loadAdminProducts();
  } catch (err) {
    toast(err.message);
  }
}

async function deleteProdImage(prodId, imgId) {
  try {
    await adminApi.adminDeleteProductImage(prodId, imgId);
    toast('Image removed');
    openProductModal(prodId);
    loadAdminProducts();
  } catch (err) {
    toast(err.message);
  }
}

async function saveAdminProduct(e, id) {
  e.preventDefault();
  const name = document.getElementById('pf-name').value.trim();
  const payload = {
    name,
    slug: document.getElementById('pf-slug').value.trim() || name.toLowerCase().replace(/\s+/g, '-'),
    category_id: document.getElementById('pf-cat').value || null,
    base_price: parseFloat(document.getElementById('pf-price').value),
    sale_price: document.getElementById('pf-sale').value ? parseFloat(document.getElementById('pf-sale').value) : null,
    stock: parseInt(document.getElementById('pf-stock').value, 10) || 1000,
    moq: parseInt(document.getElementById('pf-moq').value, 10) || 25,
    gsm: document.getElementById('pf-gsm').value ? parseInt(document.getElementById('pf-gsm').value, 10) : null,
    fabric: document.getElementById('pf-fabric').value.trim() || null,
    description: document.getElementById('pf-desc').value.trim() || null,
    is_featured: parseInt(document.getElementById('pf-feat').value, 10),
    is_active: parseInt(document.getElementById('pf-active').value, 10),
  };

  try {
    if (id) {
      await adminApi.adminUpdateProduct(id, payload);
      const tierRows = Array.from(document.querySelectorAll('#pf-tiers .tier-row'))
        .map(row => ({
          min_qty: parseInt(row.querySelector('.t-min').value, 10),
          max_qty: row.querySelector('.t-max').value ? parseInt(row.querySelector('.t-max').value, 10) : null,
          price: parseFloat(row.querySelector('.t-pr').value),
          label: row.querySelector('.t-lbl').value.trim(),
        }))
        .filter(t => t.min_qty && t.price > 0);
      if (tierRows.length) await adminApi.adminUpdateBulkPricing(id, tierRows);
    } else {
      await adminApi.adminCreateProduct(payload);
    }
    toast('Product saved ✓');
    closeAdminModal();
    loadAdminProducts();
  } catch (err) {
    toast(err.message);
  }
}

async function deactivateProduct(id) {
  if (!confirm('Deactivate this product?')) return;
  await adminApi.adminDeleteProduct(id);
  toast('Product deactivated');
  loadAdminProducts();
}

// ── CATEGORIES ───────────────────────────────────
async function loadAdminCategories() {
  const res = await adminApi.adminGetCategories();
  adminCategories = res.categories || [];
  document.getElementById('categories-tb').innerHTML = adminCategories
    .map(
      c => `<tr>
        <td><strong style="color:var(--ink)">${esc(c.name)}</strong></td>
        <td>${esc(c.slug)}</td>
        <td>${c.product_count}</td>
        <td>${c.sort_order}</td>
        <td><span class="sbadge ${c.is_active ? 'sb-active' : 'sb-inactive'}">${c.is_active ? 'Active' : 'Inactive'}</span></td>
        <td><button class="act-btn" onclick="openCategoryModal(${c.id})">Edit</button></td>
      </tr>`
    )
    .join('');
}

function openCategoryModal(id = null) {
  const cat = id ? adminCategories.find(c => c.id === id) : null;
  openAdminModal(
    cat ? 'Edit Category' : 'Add Category',
    `<form onsubmit="saveAdminCategory(event, ${cat?.id || 'null'})" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Name *</label><input class="form-input" id="cat-name" required value="${esc(cat?.name || '')}"></div>
       ${!cat ? '<div class="form-group"><label class="form-label">Slug</label><input class="form-input" id="cat-slug" placeholder="auto-from-name"></div>' : ''}
       <div class="form-group"><label class="form-label">Description</label><textarea class="form-input" id="cat-desc">${esc(cat?.description || '')}</textarea></div>
       <div class="form-group">
         <label class="form-label">Category Image URL</label>
         <input class="form-input" id="cat-img" value="${esc(cat?.image || '')}">
         <input type="file" accept="image/*" style="margin-top:6px;font-size:12px" onchange="uploadSettingImage(this,'cat-img','products')">
       </div>
       <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
         <div class="form-group"><label class="form-label">Sort Order</label><input type="number" class="form-input" id="cat-sort" value="${cat?.sort_order ?? 0}"></div>
         <div class="form-group"><label class="form-label">Status</label><select class="form-select" id="cat-active"><option value="1" ${cat?.is_active !== 0 ? 'selected' : ''}>Active</option><option value="0" ${cat?.is_active === 0 ? 'selected' : ''}>Inactive</option></select></div>
       </div>
       <button type="submit" class="btn-p">Save Category ✓</button>
     </form>`
  );
}

async function saveAdminCategory(e, id) {
  e.preventDefault();
  const name = document.getElementById('cat-name').value.trim();
  const payload = {
    name,
    description: document.getElementById('cat-desc').value.trim(),
    image: document.getElementById('cat-img').value.trim() || null,
    sort_order: parseInt(document.getElementById('cat-sort').value, 10) || 0,
    is_active: parseInt(document.getElementById('cat-active').value, 10),
  };
  if (!id) payload.slug = document.getElementById('cat-slug').value.trim() || name.toLowerCase().replace(/\s+/g, '-');
  try {
    if (id) await adminApi.adminUpdateCategory(id, payload);
    else await adminApi.adminCreateCategory(payload);
    toast('Category saved ✓');
    closeAdminModal();
    loadAdminCategories();
  } catch (err) {
    toast(err.message);
  }
}

// ── PRINT OPTIONS ────────────────────────────────
async function loadPrintOptions() {
  const res = await adminApi.adminGetPrintOptions();
  const list = res.print_options || [];
  document.getElementById('print-options-tb').innerHTML = list
    .map(
      p => `<tr>
        <td><strong style="color:var(--ink)">${esc(p.name)}</strong></td>
        <td>${esc(p.description || '')}</td>
        <td style="color:var(--accent);font-weight:600">${inr(p.price_per_unit)}</td>
        <td>${p.max_colors || 'Unlimited'}</td>
        <td><span class="sbadge ${p.is_active ? 'sb-active' : 'sb-inactive'}">${p.is_active ? 'Active' : 'Inactive'}</span></td>
        <td><button class="act-btn" onclick="openPrintOptModal(${p.id},'${esc(p.name)}','${esc(p.description || '')}',${p.price_per_unit},${p.max_colors || 'null'},${p.is_active})">Edit</button></td>
      </tr>`
    )
    .join('');
}

function openPrintOptModal(id, name, desc, price, maxColors, active) {
  openAdminModal(
    'Edit Branding Method',
    `<form onsubmit="savePrintOpt(event,${id})" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Name</label><input class="form-input" id="po-name" value="${esc(name)}" required></div>
       <div class="form-group"><label class="form-label">Description</label><input class="form-input" id="po-desc" value="${esc(desc)}"></div>
       <div class="form-group"><label class="form-label">Price / Unit (₹)</label><input type="number" class="form-input" id="po-price" value="${price}" required></div>
       <div class="form-group"><label class="form-label">Max Colors (optional)</label><input type="number" class="form-input" id="po-colors" value="${maxColors || ''}"></div>
       <div class="form-group"><label class="form-label">Status</label><select class="form-select" id="po-act"><option value="1" ${active ? 'selected' : ''}>Active</option><option value="0" ${!active ? 'selected' : ''}>Inactive</option></select></div>
       <button type="submit" class="btn-p">Save Method</button>
     </form>`
  );
}

async function savePrintOpt(e, id) {
  e.preventDefault();
  await adminApi.adminUpdatePrintOption(id, {
    name: document.getElementById('po-name').value.trim(),
    description: document.getElementById('po-desc').value.trim(),
    price_per_unit: parseFloat(document.getElementById('po-price').value),
    max_colors: document.getElementById('po-colors').value ? parseInt(document.getElementById('po-colors').value, 10) : null,
    is_active: parseInt(document.getElementById('po-act').value, 10),
  });
  toast('Print option updated ✓');
  closeAdminModal();
  loadPrintOptions();
}

// ── ORDERS ───────────────────────────────────────
async function loadAdminOrders() {
  const res = await adminApi.adminGetOrders({
    search: document.getElementById('ord-search')?.value || '',
    status: document.getElementById('ord-status')?.value || '',
    payment_status: document.getElementById('ord-pay')?.value || '',
    limit: 50,
  });
  document.getElementById('orders-tb').innerHTML =
    (res.orders || [])
      .map(
        o => `<tr>
          <td style="color:var(--accent);font-family:var(--fm);font-size:11px;font-weight:500">${esc(o.order_number)}</td>
          <td>${esc(o.customer_name || '—')}</td>
          <td>${o.item_count}</td>
          <td style="color:var(--ink);font-weight:600">${inr(o.total)}</td>
          <td><span class="sbadge sb-${esc(o.payment_status)}">${esc(o.payment_status)}</span></td>
          <td><span class="sbadge sb-${esc(o.status)}">${esc(o.status)}</span></td>
          <td>${esc(String(o.created_at || '').slice(0, 10))}</td>
          <td><div style="display:flex;gap:6px">
            <button class="act-btn" onclick="viewAdminOrder(${o.id})">View</button>
            <button class="act-btn" onclick="openOrderStatusModal(${o.id},'${esc(o.status)}','${esc(o.payment_status)}')">Status</button>
          </div></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="8" style="text-align:center">No orders</td></tr>';
}

async function viewAdminOrder(id) {
  const res = await adminApi.adminGetOrder(id);
  const o = res.order;
  openAdminModal(
    `Order ${o.order_number}`,
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
       <div><div class="form-label">Customer</div><div>${esc(o.customer_name)} (${esc(o.user_email || o.guest_email || o.shipping_phone)})</div></div>
       <div><div class="form-label">Total</div><div style="color:var(--accent);font-size:22px;font-weight:700">${inr(o.total)}</div></div>
       <div><div class="form-label">Shipping</div><div class="body-sm">${esc(o.shipping_address)}<br>${esc(o.shipping_city)}, ${esc(o.shipping_state)} ${esc(o.shipping_pincode)}</div></div>
       <div><div class="form-label">Tracking</div><div class="body-sm">${esc(o.courier_name || 'Not assigned')} ${esc(o.tracking_id || '')}</div></div>
     </div>
     <div class="table-wrap"><table>
       <thead><tr><th>Product</th><th>Variant</th><th>Print</th><th>Qty</th><th>Price</th></tr></thead>
       <tbody>${(o.items || []).map(i => `<tr><td>${esc(i.product_name)}</td><td>${esc(i.color || '—')} / ${esc(i.size || '—')}</td><td>${esc(i.print_option || 'None')}</td><td>${i.quantity}</td><td>${inr(i.total_price)}</td></tr>`).join('')}</tbody>
     </table></div>`
  );
}

function openOrderStatusModal(id, curStatus, curPay) {
  const statuses = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
  const pays = ['pending', 'paid', 'failed', 'refunded'];
  openAdminModal(
    'Update Order Status',
    `<form onsubmit="saveAdminOrderStatus(event,${id})" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Fulfilment Status</label><select class="form-select" id="os-status">${statuses.map(s => `<option value="${s}" ${s === curStatus ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
       <div class="form-group"><label class="form-label">Payment Status</label><select class="form-select" id="os-pay">${pays.map(p => `<option value="${p}" ${p === curPay ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
       <div class="form-group"><label class="form-label">Tracking ID</label><input class="form-input" id="os-track"></div>
       <div class="form-group"><label class="form-label">Courier Name</label><input class="form-input" id="os-courier" placeholder="Delhivery / BlueDart"></div>
       <div class="form-group"><label class="form-label">Timeline Note</label><input class="form-input" id="os-msg"></div>
       <button type="submit" class="btn-p">Update Order ✓</button>
     </form>`
  );
}

async function saveAdminOrderStatus(e, id) {
  e.preventDefault();
  await adminApi.adminUpdateOrderStatus(id, {
    status: document.getElementById('os-status').value,
    payment_status: document.getElementById('os-pay').value,
    tracking_id: document.getElementById('os-track').value.trim() || null,
    courier_name: document.getElementById('os-courier').value.trim() || null,
    message: document.getElementById('os-msg').value.trim() || null,
  });
  toast('Order updated ✓');
  closeAdminModal();
  loadAdminOrders();
  loadDashboard();
}

// ── QUOTES, COUPONS, USERS, REVIEWS, MESSAGES ────
async function loadAdminQuotes() {
  const res = await adminApi.adminGetQuotes({ status: document.getElementById('quote-status')?.value || '', limit: 50 });
  adminQuotesCache = res.quotes || [];
  document.getElementById('quotes-tb').innerHTML =
    adminQuotesCache
      .map(
        q => `<tr>
          <td><strong style="color:var(--ink)">${esc(q.company_name)}</strong></td>
          <td>${esc(q.contact_name)}<div style="font-size:11px;color:var(--muted)">${esc(q.phone)}</div></td>
          <td>${esc(q.product_type || '—')}</td>
          <td>${q.quantity || '—'}</td>
          <td><span class="sbadge sb-${esc(q.status)}">${esc(q.status)}</span></td>
          <td style="color:var(--accent);font-weight:600">${q.quoted_price ? inr(q.quoted_price) : '—'}</td>
          <td>${esc(String(q.created_at || '').slice(0, 10))}</td>
          <td><button class="act-btn" onclick="openQuoteModal(${q.id})">Update</button></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="8" style="text-align:center">No quotes</td></tr>';
}

function openQuoteModal(id) {
  const q = adminQuotesCache.find(x => x.id === id);
  if (!q) return;
  openAdminModal(
    `Quote — ${q.company_name}`,
    `<p class="body-sm" style="margin-bottom:14px">${esc(q.message || '')}</p>
     <form onsubmit="saveAdminQuote(event,${id})" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Status</label><select class="form-select" id="qu-status">${['new', 'contacted', 'quoted', 'won', 'lost'].map(s => `<option value="${s}" ${s === q.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
       <div class="form-group"><label class="form-label">Quoted Amount (₹)</label><input type="number" class="form-input" id="qu-price" value="${q.quoted_price || ''}"></div>
       <div class="form-group"><label class="form-label">Internal Notes</label><textarea class="form-input" id="qu-notes">${esc(q.notes || '')}</textarea></div>
       <button type="submit" class="btn-p">Save Quote ✓</button>
     </form>`
  );
}

async function saveAdminQuote(e, id) {
  e.preventDefault();
  await adminApi.adminUpdateQuote(id, {
    status: document.getElementById('qu-status').value,
    quoted_price: document.getElementById('qu-price').value || null,
    notes: document.getElementById('qu-notes').value.trim() || null,
  });
  toast('Quote updated ✓');
  closeAdminModal();
  loadAdminQuotes();
}

async function loadAdminCoupons() {
  const res = await adminApi.adminGetCoupons();
  adminCouponsCache = res.coupons || [];
  document.getElementById('coupons-tb').innerHTML = adminCouponsCache
    .map(
      c => `<tr>
        <td style="color:var(--accent);font-family:var(--fm);font-weight:600">${esc(c.code)}</td>
        <td>${esc(c.type)}</td>
        <td>${c.type === 'percent' ? c.value + '%' : c.type === 'flat' ? inr(c.value) : 'Free Shipping'}</td>
        <td>${inr(c.min_order)}</td>
        <td>${c.used_count}${c.usage_limit ? '/' + c.usage_limit : ''}</td>
        <td>${esc(c.expires_at || 'Never')}</td>
        <td><span class="sbadge ${c.is_active ? 'sb-active' : 'sb-inactive'}">${c.is_active ? 'Active' : 'Inactive'}</span></td>
        <td><button class="act-btn danger" onclick="deleteAdminCoupon(${c.id})">Delete</button></td>
      </tr>`
    )
    .join('');
}

function openCouponModal() {
  openAdminModal(
    'Create Coupon',
    `<form onsubmit="saveAdminCoupon(event)" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
       <div class="form-group"><label class="form-label">Code *</label><input class="form-input" id="cf-code" required style="text-transform:uppercase"></div>
       <div class="form-group"><label class="form-label">Type</label><select class="form-select" id="cf-type"><option value="percent">Percent (%)</option><option value="flat">Flat (₹)</option><option value="free_ship">Free Shipping</option></select></div>
       <div class="form-group"><label class="form-label">Value *</label><input type="number" class="form-input" id="cf-val" required value="10"></div>
       <div class="form-group"><label class="form-label">Min Order (₹)</label><input type="number" class="form-input" id="cf-min" value="1000"></div>
       <div class="form-group"><label class="form-label">Max Discount (₹)</label><input type="number" class="form-input" id="cf-max"></div>
       <div class="form-group"><label class="form-label">Usage Limit</label><input type="number" class="form-input" id="cf-lim"></div>
       <button type="submit" class="btn-p" style="grid-column:1/-1">Create Coupon ✓</button>
     </form>`
  );
}

async function saveAdminCoupon(e) {
  e.preventDefault();
  try {
    await adminApi.adminCreateCoupon({
      code: document.getElementById('cf-code').value.trim().toUpperCase(),
      type: document.getElementById('cf-type').value,
      value: parseFloat(document.getElementById('cf-val').value),
      min_order: parseFloat(document.getElementById('cf-min').value) || 0,
      max_discount: document.getElementById('cf-max').value ? parseFloat(document.getElementById('cf-max').value) : null,
      usage_limit: document.getElementById('cf-lim').value ? parseInt(document.getElementById('cf-lim').value, 10) : null,
    });
    toast('Coupon created ✓');
    closeAdminModal();
    loadAdminCoupons();
  } catch (err) {
    toast(err.message);
  }
}

async function deleteAdminCoupon(id) {
  if (!confirm('Delete this coupon?')) return;
  await adminApi.adminDeleteCoupon(id);
  toast('Deleted');
  loadAdminCoupons();
}

async function loadAdminUsers() {
  const res = await adminApi.adminGetUsers({
    search: document.getElementById('user-search')?.value || '',
    role: document.getElementById('user-role')?.value || '',
    limit: 50,
  });
  document.getElementById('users-tb').innerHTML = (res.users || [])
    .map(
      u => `<tr>
        <td><strong style="color:var(--ink)">${esc(u.name)}</strong></td>
        <td>${esc(u.email)}</td>
        <td>${esc(u.company || '—')}</td>
        <td>${u.order_count}</td>
        <td style="color:var(--accent);font-weight:600">${inr(u.total_spent)}</td>
        <td><span class="sbadge ${u.role === 'admin' ? 'sb-new' : 'sb-confirmed'}">${esc(u.role)}</span></td>
        <td>${esc(String(u.created_at || '').slice(0, 10))}</td>
        <td><button class="act-btn" onclick="openRoleModal(${u.id},'${esc(u.role)}','${esc(u.name)}')">Role</button></td>
      </tr>`
    )
    .join('');
}

function openRoleModal(id, role, name) {
  openAdminModal(
    `Role — ${name}`,
    `<form onsubmit="saveUserRole(event,${id})" style="display:flex;flex-direction:column;gap:12px">
       <select class="form-select" id="ur-sel">
         <option value="customer" ${role === 'customer' ? 'selected' : ''}>Customer</option>
         <option value="manager" ${role === 'manager' ? 'selected' : ''}>Manager</option>
         <option value="admin" ${role === 'admin' ? 'selected' : ''}>Admin</option>
       </select>
       <button type="submit" class="btn-p">Update Role ✓</button>
     </form>`
  );
}

async function saveUserRole(e, id) {
  e.preventDefault();
  try {
    await adminApi.adminUpdateUserRole(id, document.getElementById('ur-sel').value);
    toast('Role updated ✓');
    closeAdminModal();
    loadAdminUsers();
  } catch (err) {
    toast(err.message);
  }
}

async function loadAdminReviews() {
  const approved = document.getElementById('rev-filter')?.value;
  const res = await adminApi.adminGetReviews(approved !== '' ? { approved } : {});
  document.getElementById('reviews-tb').innerHTML =
    (res.reviews || [])
      .map(
        r => `<tr>
          <td>${esc(r.product_name || '—')}</td>
          <td>${esc(r.name)}</td>
          <td style="color:var(--accent)">${'★'.repeat(r.rating)}</td>
          <td>${esc(r.body || '—')}</td>
          <td><span class="sbadge ${r.is_approved ? 'sb-active' : 'sb-pending'}">${r.is_approved ? 'Approved' : 'Pending'}</span></td>
          <td>${esc(String(r.created_at || '').slice(0, 10))}</td>
          <td><div style="display:flex;gap:6px">
            <button class="act-btn" onclick="toggleReviewApprove(${r.id},${!r.is_approved})">${r.is_approved ? 'Hide' : 'Approve'}</button>
            <button class="act-btn danger" onclick="deleteAdminReview(${r.id})">Delete</button>
          </div></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="7" style="text-align:center">No reviews yet</td></tr>';
}

async function toggleReviewApprove(id, approve) {
  await adminApi.adminApproveReview(id, approve);
  toast('Review updated ✓');
  loadAdminReviews();
}
async function deleteAdminReview(id) {
  await adminApi.adminDeleteReview(id);
  toast('Review deleted');
  loadAdminReviews();
}

async function loadAdminMessages() {
  const res = await adminApi.adminGetMessages({ status: document.getElementById('msg-status')?.value || '', limit: 50 });
  adminMessagesCache = res.messages || [];
  document.getElementById('messages-tb').innerHTML =
    adminMessagesCache
      .map(
        m => `<tr>
          <td><strong style="color:var(--ink)">${esc(m.name)}</strong></td>
          <td>${esc(m.email)}</td>
          <td>${esc(m.company || '—')}</td>
          <td>${esc(m.subject || 'General')}</td>
          <td><span class="sbadge sb-${esc(m.status)}">${esc(m.status)}</span></td>
          <td>${esc(String(m.created_at || '').slice(0, 10))}</td>
          <td><div style="display:flex;gap:6px">
            <button class="act-btn" onclick="viewAdminMsg(${m.id})">Read</button>
            <button class="act-btn" onclick="markAdminMsg(${m.id},'replied')">Replied</button>
          </div></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="7" style="text-align:center">No messages</td></tr>';
}

function viewAdminMsg(id) {
  const m = adminMessagesCache.find(x => x.id === id);
  if (!m) return;
  if (m.status === 'unread') adminApi.adminUpdateMessage(id, 'read').then(loadAdminMessages);
  openAdminModal(
    `Enquiry from ${m.name}`,
    `<div class="body-sm" style="margin-bottom:12px">Email: ${esc(m.email)} · Phone: ${esc(m.phone || '—')} · Company: ${esc(m.company || '—')}</div>
     <div style="background:var(--surface);padding:16px;border-radius:8px;white-space:pre-wrap;margin-bottom:16px">${esc(m.message)}</div>
     <button class="btn-p btn-sm" onclick="markAdminMsg(${m.id},'replied');closeAdminModal()">Mark as Replied ✓</button>`
  );
}

async function markAdminMsg(id, status) {
  await adminApi.adminUpdateMessage(id, status);
  toast('Updated ✓');
  loadAdminMessages();
}

async function loadAdminNewsletter() {
  const res = await adminApi.adminGetNewsletter();
  const subs = res.subscribers || [];
  document.getElementById('sub-count').textContent = `${subs.length} total`;
  document.getElementById('newsletter-tb').innerHTML =
    subs
      .map(
        s => `<tr>
          <td style="color:var(--ink);font-weight:500">${esc(s.email)}</td>
          <td>${esc(s.name || '—')}</td>
          <td>${esc(s.source || 'website')}</td>
          <td><span class="sbadge ${s.is_active ? 'sb-active' : 'sb-inactive'}">${s.is_active ? 'Subscribed' : 'Unsubscribed'}</span></td>
          <td>${esc(String(s.subscribed_at || '').slice(0, 10))}</td>
        </tr>`
      )
      .join('') || '<tr><td colspan="5" style="text-align:center">No subscribers yet</td></tr>';
}

async function loadAdminWishlists() {
  const res = await adminApi.adminGetWishlists();
  document.getElementById('wishlists-tb').innerHTML =
    (res.wishlists || [])
      .map(w => `<tr><td><strong style="color:var(--ink)">${esc(w.name)}</strong></td><td>${esc(w.slug)}</td><td>${inr(w.base_price)}</td><td style="color:var(--accent);font-weight:600">${w.wishlist_count}</td></tr>`)
      .join('') || '<tr><td colspan="4" style="text-align:center">No wishlist entries yet</td></tr>';
}

// ── CMS EDITORS (SETTINGS, BANNERS, TESTIMONIALS, PARTNERS) ──
async function loadAdminSettings() {
  const res = await adminApi.adminGetSettings();
  const s = res.settings || {};
  document.querySelectorAll('[data-setting]').forEach(el => {
    const key = el.dataset.setting;
    if (s[key] !== undefined) el.value = s[key];
  });
}

async function saveCmsGroup(e) {
  e.preventDefault();
  const settings = {};
  e.target.querySelectorAll('[data-setting]').forEach(el => {
    settings[el.dataset.setting] = el.value;
  });
  await adminApi.adminUpdateSettings(settings);
  toast('Website content & settings saved ✓');
}

async function uploadSettingImage(input, targetInputId, type) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const res = await adminApi.uploadFile(file, type);
    document.getElementById(targetInputId).value = res.url;
    toast('Image uploaded ✓');
  } catch (err) {
    toast(err.message);
  }
}

async function loadAdminBanners() {
  const res = await adminApi.adminGetBanners();
  adminBannersCache = res.banners || [];
  document.getElementById('banners-tb').innerHTML =
    adminBannersCache
      .map(
        b => `<tr>
          <td><strong style="color:var(--ink)">${esc(b.title || '—')}</strong></td>
          <td>${esc(b.position)}</td>
          <td>${esc(b.link || '—')}</td>
          <td><span class="sbadge ${b.is_active ? 'sb-active' : 'sb-inactive'}">${b.is_active ? 'Active' : 'Hidden'}</span></td>
          <td><div style="display:flex;gap:6px">
            <button class="act-btn" onclick="openBannerModal(${b.id})">Edit</button>
            <button class="act-btn danger" onclick="deleteBanner(${b.id})">Delete</button>
          </div></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="5" style="text-align:center">No promotional banners created</td></tr>';
}

function openBannerModal(id = null) {
  const b = id ? adminBannersCache.find(x => x.id === id) : null;
  openAdminModal(
    b ? 'Edit Promotional Banner' : 'Add Promotional Banner',
    `<form onsubmit="saveBanner(event,${b?.id || 'null'})" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Headline *</label><input class="form-input" id="bn-title" required value="${esc(b?.title || '')}"></div>
       <div class="form-group"><label class="form-label">Subtitle</label><input class="form-input" id="bn-sub" value="${esc(b?.subtitle || '')}"></div>
       <div class="form-group">
         <label class="form-label">Image URL</label>
         <input class="form-input" id="bn-img" value="${esc(b?.image || '')}">
         <input type="file" accept="image/*" style="margin-top:6px;font-size:12px" onchange="uploadSettingImage(this,'bn-img','banners')">
       </div>
       <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
         <div class="form-group"><label class="form-label">Target Link</label><input class="form-input" id="bn-link" value="${esc(b?.link || '#collections')}"></div>
         <div class="form-group"><label class="form-label">Button Text</label><input class="form-input" id="bn-btn" value="${esc(b?.button_text || 'Shop Now')}"></div>
         <div class="form-group"><label class="form-label">Status</label><select class="form-select" id="bn-act"><option value="1" ${b?.is_active !== 0 ? 'selected' : ''}>Active</option><option value="0" ${b?.is_active === 0 ? 'selected' : ''}>Hidden</option></select></div>
         <div class="form-group"><label class="form-label">Sort Order</label><input type="number" class="form-input" id="bn-sort" value="${b?.sort_order ?? 0}"></div>
       </div>
       <button type="submit" class="btn-p">Save Banner ✓</button>
     </form>`
  );
}

async function saveBanner(e, id) {
  e.preventDefault();
  const payload = {
    title: document.getElementById('bn-title').value.trim(),
    subtitle: document.getElementById('bn-sub').value.trim(),
    image: document.getElementById('bn-img').value.trim() || null,
    link: document.getElementById('bn-link').value.trim() || null,
    button_text: document.getElementById('bn-btn').value.trim() || 'Explore',
    position: 'promo',
    is_active: parseInt(document.getElementById('bn-act').value, 10),
    sort_order: parseInt(document.getElementById('bn-sort').value, 10) || 0,
  };
  if (id) await adminApi.adminUpdateBanner(id, payload);
  else await adminApi.adminCreateBanner(payload);
  toast('Banner saved ✓');
  closeAdminModal();
  loadAdminBanners();
}

async function deleteBanner(id) {
  await adminApi.adminDeleteBanner(id);
  toast('Banner deleted');
  loadAdminBanners();
}

async function loadAdminTestimonials() {
  const res = await adminApi.adminGetTestimonials();
  adminTestimonialsCache = res.testimonials || [];
  document.getElementById('testimonials-tb').innerHTML =
    adminTestimonialsCache
      .map(
        t => `<tr>
          <td><strong style="color:var(--ink)">${esc(t.author_name)}</strong></td>
          <td>${esc(t.company || '—')}</td>
          <td style="max-width:280px">${esc(t.quote)}</td>
          <td style="color:var(--accent)">${'★'.repeat(t.rating || 5)}</td>
          <td><span class="sbadge ${t.is_active ? 'sb-active' : 'sb-inactive'}">${t.is_active ? 'Active' : 'Hidden'}</span></td>
          <td><div style="display:flex;gap:6px">
            <button class="act-btn" onclick="openTestimonialModal(${t.id})">Edit</button>
            <button class="act-btn danger" onclick="deleteTestimonial(${t.id})">Delete</button>
          </div></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="6" style="text-align:center">No testimonials yet (homepage section stays hidden until added)</td></tr>';
}

function openTestimonialModal(id = null) {
  const t = id ? adminTestimonialsCache.find(x => x.id === id) : null;
  openAdminModal(
    t ? 'Edit Testimonial' : 'Add Client Testimonial',
    `<form onsubmit="saveTestimonial(event,${t?.id || 'null'})" style="display:flex;flex-direction:column;gap:12px">
       <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
         <div class="form-group"><label class="form-label">Author Name *</label><input class="form-input" id="ts-name" required value="${esc(t?.author_name || '')}"></div>
         <div class="form-group"><label class="form-label">Role</label><input class="form-input" id="ts-role" value="${esc(t?.author_role || '')}"></div>
         <div class="form-group"><label class="form-label">Company</label><input class="form-input" id="ts-co" value="${esc(t?.company || '')}"></div>
         <div class="form-group"><label class="form-label">Rating</label><select class="form-select" id="ts-rat">${[5, 4, 3, 2, 1].map(r => `<option value="${r}" ${t?.rating === r ? 'selected' : ''}>${r} Stars</option>`).join('')}</select></div>
       </div>
       <div class="form-group"><label class="form-label">Quote *</label><textarea class="form-input" id="ts-quote" required>${esc(t?.quote || '')}</textarea></div>
       <div class="form-group"><label class="form-label">Status</label><select class="form-select" id="ts-act"><option value="1" ${t?.is_active !== 0 ? 'selected' : ''}>Active</option><option value="0" ${t?.is_active === 0 ? 'selected' : ''}>Hidden</option></select></div>
       <button type="submit" class="btn-p">Save Testimonial ✓</button>
     </form>`
  );
}

async function saveTestimonial(e, id) {
  e.preventDefault();
  const payload = {
    author_name: document.getElementById('ts-name').value.trim(),
    author_role: document.getElementById('ts-role').value.trim() || null,
    company: document.getElementById('ts-co').value.trim() || null,
    rating: parseInt(document.getElementById('ts-rat').value, 10),
    quote: document.getElementById('ts-quote').value.trim(),
    is_active: parseInt(document.getElementById('ts-act').value, 10),
  };
  if (id) await adminApi.adminUpdateTestimonial(id, payload);
  else await adminApi.adminCreateTestimonial(payload);
  toast('Testimonial saved ✓');
  closeAdminModal();
  loadAdminTestimonials();
}

async function deleteTestimonial(id) {
  await adminApi.adminDeleteTestimonial(id);
  toast('Deleted');
  loadAdminTestimonials();
}

async function loadAdminPartners() {
  const res = await adminApi.adminGetBrandPartners();
  const list = res.brand_partners || [];
  document.getElementById('partners-tb').innerHTML =
    list
      .map(
        p => `<tr>
          <td><strong style="color:var(--ink)">${esc(p.name)}</strong></td>
          <td>${p.logo_url ? `<img src="${esc(p.logo_url)}" style="height:26px">` : 'Text Badge'}</td>
          <td>${esc(p.website_url || '—')}</td>
          <td><span class="sbadge ${p.is_active ? 'sb-active' : 'sb-inactive'}">${p.is_active ? 'Active' : 'Hidden'}</span></td>
          <td><button class="act-btn danger" onclick="deletePartner(${p.id})">Delete</button></td>
        </tr>`
      )
      .join('') || '<tr><td colspan="5" style="text-align:center">No brand partners added (homepage showcase stays hidden until added)</td></tr>';
}

function openPartnerModal() {
  openAdminModal(
    'Add Brand Partner',
    `<form onsubmit="savePartner(event)" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Client / Partner Name *</label><input class="form-input" id="bp-name" required></div>
       <div class="form-group">
         <label class="form-label">Logo URL (optional)</label>
         <input class="form-input" id="bp-logo">
         <input type="file" accept="image/*" style="margin-top:6px;font-size:12px" onchange="uploadSettingImage(this,'bp-logo','logos')">
       </div>
       <div class="form-group"><label class="form-label">Website URL (optional)</label><input class="form-input" id="bp-web"></div>
       <button type="submit" class="btn-p">Add Partner ✓</button>
     </form>`
  );
}

async function savePartner(e) {
  e.preventDefault();
  await adminApi.adminCreateBrandPartner({
    name: document.getElementById('bp-name').value.trim(),
    logo_url: document.getElementById('bp-logo').value.trim() || null,
    website_url: document.getElementById('bp-web').value.trim() || null,
  });
  toast('Partner added ✓');
  closeAdminModal();
  loadAdminPartners();
}

async function deletePartner(id) {
  await adminApi.adminDeleteBrandPartner(id);
  toast('Deleted');
  loadAdminPartners();
}

async function loadAdminAudit() {
  const res = await adminApi.adminGetAuditLogs();
  document.getElementById('audit-tb').innerHTML =
    (res.logs || [])
      .map(
        l => `<tr>
          <td>${esc(l.user_name || 'System')}</td>
          <td style="color:var(--ink);font-family:var(--fm);font-size:11px;font-weight:500">${esc(l.action)}</td>
          <td>${esc(l.table_name || '—')}</td>
          <td>${l.record_id || '—'}</td>
          <td>${esc(l.ip_address || '—')}</td>
          <td>${esc(String(l.created_at || '').slice(0, 16))}</td>
        </tr>`
      )
      .join('') || '<tr><td colspan="6" style="text-align:center">No audit logs yet</td></tr>';
}

// ── BOOTSTRAP ADMIN SESSION CHECK ────────────────
async function checkAdminSetupStatus() {
  const banner = document.getElementById('admin-setup-banner');
  if (!banner) return;
  try {
    const st = await adminApi.getAdminStatus();
    if (!st.jwt_configured) {
      banner.innerHTML = '<div class="alert alert-error"><strong>Setup Required:</strong> <code>JWT_SECRET</code> is not configured. Add it to <code>.dev.vars</code> (local) or Cloudflare Worker Secrets (production).</div>';
    } else if (!st.admin_exists && !st.bootstrap_configured) {
      banner.innerHTML = '<div class="alert alert-info"><strong>Initial Admin Setup:</strong> No administrator exists yet. Set <code>ADMIN_EMAIL</code> and <code>ADMIN_PASSWORD</code> in <code>.dev.vars</code> (local) or Cloudflare Worker Secrets, then sign in once to initialize your admin account.</div>';
    } else if (!st.admin_exists && st.bootstrap_configured) {
      banner.innerHTML = '<div class="alert alert-info">Sign in with your configured <code>ADMIN_EMAIL</code> &amp; <code>ADMIN_PASSWORD</code> to initialize the first administrator account.</div>';
    } else {
      banner.innerHTML = '';
    }
  } catch {
    banner.innerHTML = '<div class="alert alert-error">Unable to reach CONVOC API. Verify Wrangler or backend server is running.</div>';
  }
}

(async function bootAdmin() {
  if (!adminApi.token) {
    await checkAdminSetupStatus();
    return;
  }
  try {
    const me = await adminApi.getMe();
    if (!['admin', 'manager'].includes(me.user?.role)) {
      handleExpiredSession('This account does not have administrator privileges.');
      return;
    }
    showAdminShell(me.user);
  } catch {
    adminApi.setToken(null);
    await checkAdminSetupStatus();
  }
})();
