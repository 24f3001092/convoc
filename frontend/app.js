// =============================================
// CONVOC — Reference-Inspired Storefront Application
// frontend/app.js
// =============================================

const state = {
  settings: {},
  categories: [],
  printOptions: [],
  banners: [],
  testimonials: [],
  partners: [],
  products: [],
  latestProducts: [],
  currentProduct: null,
  selectedColor: null,
  selectedSize: null,
  selectedPrintOptionId: null,
  cart: { items: [], subtotal: 0, item_count: 0 },
  appliedCoupon: null,
  wishlistIds: new Set(),
  user: null,
  paymentConfig: { razorpay_enabled: false, razorpay_key_id: null, methods: ['corporate_invoice', 'cod'] },
  catalogFilters: { category: '', color: '', size: '', maxPrice: 3000, search: '', sort: 'featured', page: 1 },
};

const SIGNATURE_COLORS = [
  { name: 'Navy Blue', hex: '#1a1a2e' },
  { name: 'Forest Green', hex: '#2d5a27' },
  { name: 'Deep Red', hex: '#8b1a1a' },
  { name: 'Gold', hex: '#c8903a' },
  { name: 'Royal Blue', hex: '#1a3a5c' },
  { name: 'Off White', hex: '#ede7d4' },
  { name: 'Charcoal', hex: '#555555' },
  { name: 'Midnight Purple', hex: '#2c1a3c' },
];

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inr(n) {
  return '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
}

function productFallbackImage(categorySlug = '') {
  const s = String(categorySlug || '').toLowerCase();
  if (s.includes('hoodie')) return '/assets/products/hoodie.jpg';
  if (s.includes('jacket')) return '/assets/products/jacket.jpg';
  if (s.includes('round')) return '/assets/products/round-neck.jpg';
  return '/assets/products/polo.jpg';
}

function categoryFallbackImage(categorySlug = '') {
  const s = String(categorySlug || '').toLowerCase();
  if (s.includes('jacket') || s.includes('round')) return '/assets/cat-office.jpg';
  if (s.includes('hoodie')) return '/assets/cat-custom.jpg';
  return '/assets/cat-polos.jpg';
}

function toast(msg) {
  const t = document.getElementById('toaster');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3000);
}

function openModal(title, html, large = false) {
  const box = document.getElementById('modal-box');
  box.classList.toggle('modal-lg', Boolean(large));
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-overlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

// ── NAVIGATION & HASH ROUTING ────────────────────
function go(page, param = null, pushHash = true) {
  document.querySelectorAll('.pg').forEach(p => p.classList.remove('on'));
  const target = document.getElementById('pg-' + page);
  if (target) target.classList.add('on');

  document.querySelectorAll('.navlink').forEach(a => a.classList.toggle('on', a.dataset.p === page));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (pushHash) {
    const hashMap = {
      home: '#home',
      col: '#collections',
      corp: '#corporate',
      studio: '#studio',
      track: '#track',
      account: '#account',
      about: '#about',
      contact: '#contact',
      prod: param ? `#product/${encodeURIComponent(param)}` : '#collections',
    };
    const nextHash = hashMap[page] || '#home';
    if (window.location.hash !== nextHash) history.replaceState(null, '', nextHash);
  }

  if (page === 'col') loadCatalog(1);
  if (page === 'prod' && param) loadProductDetail(param);
  if (page === 'studio') initStudio();
  if (page === 'corp') calcP();
  if (page === 'account') loadAccountPage();
}

function toggleMob() {
  const nav = document.getElementById('mobnav');
  const ham = document.getElementById('ham');
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open);
  ham.setAttribute('aria-expanded', String(open));
  nav.setAttribute('aria-hidden', String(!open));
}
function closeMob() {
  document.getElementById('mobnav').classList.remove('open');
  document.getElementById('ham').setAttribute('aria-expanded', 'false');
  document.getElementById('mobnav').setAttribute('aria-hidden', 'true');
}

// ── CMS HYDRATION ────────────────────────────────
function applyCMS(cms) {
  const s = cms.settings || {};
  state.settings = s;
  state.categories = cms.categories || [];
  state.printOptions = cms.print_options || [];
  state.banners = cms.banners || [];
  state.testimonials = cms.testimonials || [];
  state.partners = cms.brand_partners || [];

  const seoTitle = s.seo_title || `${s.site_name || 'CONVOC'} — Corporate Apparel & Custom Teamwear`;
  const seoDesc = s.seo_description || '';
  document.title = seoTitle;
  document.getElementById('meta-desc')?.setAttribute('content', seoDesc);
  document.getElementById('og-title')?.setAttribute('content', seoTitle);
  document.getElementById('og-desc')?.setAttribute('content', seoDesc);

  const siteName = s.site_name || 'CONVOC';
  const logoImg = document.getElementById('brand-logo-img');
  const wordmark = document.getElementById('brand-wordmark');
  if (s.site_logo_url) {
    logoImg.src = s.site_logo_url;
    logoImg.hidden = false;
  } else {
    logoImg.removeAttribute('src');
    logoImg.hidden = true;
  }
  wordmark.textContent = siteName;
  document.getElementById('footer-brand').textContent = siteName;

  const annBar = document.getElementById('announce-bar');
  if (String(s.announcement_enabled).toLowerCase() === 'true' && s.announcement_text) {
    document.getElementById('announce-text').textContent = s.announcement_text;
    const linkEl = document.getElementById('announce-link');
    if (s.announcement_link) {
      linkEl.href = s.announcement_link;
      linkEl.hidden = false;
      linkEl.onclick = e => {
        if (s.announcement_link.startsWith('#')) {
          e.preventDefault();
          handleHashRoute(s.announcement_link);
        }
      };
    } else {
      linkEl.hidden = true;
    }
    annBar.hidden = false;
  } else {
    annBar.hidden = true;
  }

  // Hero CMS
  if (s.hero_eyebrow) document.getElementById('hero-eyebrow').textContent = s.hero_eyebrow;
  if (s.hero_heading) document.getElementById('hero-heading').textContent = s.hero_heading;
  if (s.hero_description) document.getElementById('hero-description').textContent = s.hero_description;
  if (s.hero_cta_primary_text) document.getElementById('hero-cta-1').textContent = s.hero_cta_primary_text + ' →';
  if (s.hero_cta_secondary_text) document.getElementById('hero-cta-2').textContent = s.hero_cta_secondary_text;
  document.getElementById('hero-img').src = s.hero_image_url || '/assets/hero-corporate.jpg';

  // Exclusive Offer CMS
  if (s.offer_eyebrow) document.getElementById('offer-eyebrow').textContent = s.offer_eyebrow;
  if (s.offer_heading) document.getElementById('offer-heading').textContent = s.offer_heading;
  if (s.offer_description) document.getElementById('offer-description').textContent = s.offer_description;
  if (s.offer_cta_primary_text) document.getElementById('offer-cta-1').textContent = s.offer_cta_primary_text + ' →';
  if (s.offer_cta_secondary_text) document.getElementById('offer-cta-2').textContent = s.offer_cta_secondary_text;
  document.getElementById('offer-img').src = s.offer_image_url || '/assets/offer-branding.jpg';

  // Contact, About & Footer CMS
  if (s.site_phone) document.getElementById('con-phone').textContent = s.site_phone;
  if (s.site_email) document.getElementById('con-email').textContent = s.site_email;
  if (s.corporate_email) document.getElementById('con-corp-email').textContent = s.corporate_email;
  if (s.factory_address) {
    document.getElementById('con-address').textContent = s.factory_address;
    document.getElementById('about-address').textContent = s.factory_address;
  }
  if (s.working_hours) document.getElementById('con-hours').textContent = s.working_hours;
  if (s.gst_number) document.getElementById('about-gst').textContent = s.gst_number;
  if (s.footer_about) document.getElementById('footer-about').textContent = s.footer_about;
  document.getElementById('footer-copy').textContent = `${s.footer_copyright || '© 2026 CONVOC'} · GST: ${s.gst_number || ''}`;

  const socials = [
    { label: 'Instagram', url: s.social_instagram },
    { label: 'LinkedIn', url: s.social_linkedin },
    { label: 'Facebook', url: s.social_facebook },
    { label: 'X / Twitter', url: s.social_twitter },
    { label: 'YouTube', url: s.social_youtube },
  ].filter(x => x.url && /^https?:\/\//i.test(x.url));
  const socHtml = socials
    .map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" class="btn-o btn-sm">${esc(x.label)}</a>`)
    .join('');
  document.getElementById('con-socials').innerHTML = socHtml;
  document.getElementById('footer-socials').innerHTML = socHtml
    .replace(/class="btn-o btn-sm"/g, 'style="color:#FFD6D6;font-size:12px;text-decoration:underline;margin-right:10px"');

  renderCategories();
  renderPromoBanners();
  renderTestimonials();
  renderBrandPartners();
  populateCatalogFilters();
  populateCalculatorOptions();
}

function renderCategories() {
  const grid = document.getElementById('home-categories');
  const footerCats = document.getElementById('footer-cats');
  const cats = state.categories;

  // Map 3 featured visual category cards matching reference layout
  const poloCat = cats.find(c => c.slug.includes('collared') || c.slug.includes('polo'));
  const formalCat = cats.find(c => c.slug.includes('jacket') || c.slug.includes('hoodie'));
  const cards = [
    {
      title: poloCat?.name || 'Corporate Polo T-Shirts',
      sub: `${poloCat?.product_count ?? 0} Styles · Explore →`,
      img: poloCat?.image || '/assets/cat-polos.jpg',
      action: `filterByCategory('${esc(poloCat?.slug || 'collared-tshirts')}')`,
    },
    {
      title: 'Office & Formal Wear',
      sub: `${formalCat?.product_count ?? 0} Styles · Explore →`,
      img: formalCat?.image || '/assets/cat-office.jpg',
      action: `filterByCategory('${esc(formalCat?.slug || 'jackets')}')`,
    },
    {
      title: 'Custom Printed Apparel',
      sub: 'Embroidery, DTF & Screen →',
      img: '/assets/cat-custom.jpg',
      action: `go('studio')`,
    },
  ];

  grid.innerHTML = cards
    .map(
      c => `<article class="cat-card" onclick="${c.action}">
        <img src="${esc(c.img)}" alt="${esc(c.title)}" loading="lazy" decoding="async">
        <div class="cat-caption">
          <h3>${esc(c.title)}</h3>
          <span>${esc(c.sub)}</span>
        </div>
      </article>`
    )
    .join('');

  footerCats.innerHTML = cats
    .map(c => `<button class="flink" onclick="filterByCategory('${esc(c.slug)}')">${esc(c.name)}</button>`)
    .join('');
}

function renderPromoBanners() {
  const sec = document.getElementById('home-promos-sec');
  const grid = document.getElementById('home-promos');
  const promos = state.banners.filter(b => b.is_active);
  if (!promos.length) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;
  grid.innerHTML = promos
    .map(
      b => `<article class="calcbox" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
        ${b.image ? `<img src="${esc(b.image)}" alt="${esc(b.title)}" style="width:120px;height:120px;object-fit:cover;border-radius:8px" loading="lazy">` : ''}
        <div style="flex:1;min-width:200px">
          <span class="mono-tag">${esc(b.position || 'Campaign')}</span>
          <h3 class="h3-card" style="margin:4px 0 6px">${esc(b.title)}</h3>
          ${b.subtitle ? `<p class="body-sm" style="margin-bottom:12px">${esc(b.subtitle)}</p>` : ''}
          ${b.link ? `<button class="btn-p btn-sm" onclick="handleBannerLink('${esc(b.link)}')">${esc(b.button_text || 'Explore')} →</button>` : ''}
        </div>
      </article>`
    )
    .join('');
}

function handleBannerLink(link) {
  if (!link) return;
  if (link.startsWith('#')) handleHashRoute(link);
  else window.open(link, '_blank', 'noopener,noreferrer');
}

function renderTestimonials() {
  const sec = document.getElementById('home-testimonials-sec');
  const el = document.getElementById('home-testimonials');
  if (!state.testimonials.length) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;
  el.innerHTML = state.testimonials
    .map(
      t => `<article class="tcard">
        <div class="tquote-mark">“</div>
        <p class="ttxt">${esc(t.quote)}</p>
        <div class="rating-row" style="justify-content:center">${'★'.repeat(Math.min(5, t.rating || 5))}${'☆'.repeat(Math.max(0, 5 - (t.rating || 5)))}</div>
        <div class="tav">${t.avatar_url ? `<img src="${esc(t.avatar_url)}" alt="${esc(t.author_name)}">` : esc((t.author_name || 'C').slice(0, 2).toUpperCase())}</div>
        <h3 style="font-size:15px;font-weight:600;color:var(--ink)">${esc(t.author_name)}</h3>
        <div class="body-sm" style="font-size:12px;color:var(--muted)">${esc([t.author_role, t.company].filter(Boolean).join(' · '))}</div>
      </article>`
    )
    .join('');
}

function renderBrandPartners() {
  const sec = document.getElementById('home-partners-sec');
  const el = document.getElementById('home-partners');
  if (!state.partners.length) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;
  el.innerHTML = state.partners
    .map(
      p => `<div class="brand-item">
        ${p.logo_url ? `<img src="${esc(p.logo_url)}" alt="${esc(p.name)}" loading="lazy">` : ''}
        <span>${esc(p.name)}</span>
      </div>`
    )
    .join('');
}

function filterByCategory(slug) {
  state.catalogFilters.category = slug;
  go('col');
}

// ── PRODUCT CARDS & CATALOG ──────────────────────
function productCardHtml(p) {
  const wished = state.wishlistIds.has(p.id);
  const hasSale = p.sale_price && Number(p.sale_price) > Number(p.base_price);
  const imgUrl = p.primary_image || productFallbackImage(p.category_slug);
  const swatchDots = (p.colors || [])
    .slice(0, 5)
    .map(c => `<span class="pdot" title="${esc(c.color_name)}" style="background:${esc(c.color_hex)}"></span>`)
    .join('');

  const ratingHtml =
    Number(p.review_count || 0) > 0
      ? `<div class="rating-row">${'★'.repeat(Math.round(Number(p.rating || 5)))}${'☆'.repeat(Math.max(0, 5 - Math.round(Number(p.rating || 5))))} <span style="color:var(--muted);font-size:11px">(${p.review_count})</span></div>`
      : '';

  return `<article class="pcard" onclick="go('prod','${esc(p.slug)}')">
    <div class="pimg">
      <img src="${esc(imgUrl)}" alt="${esc(p.name)}" loading="lazy" decoding="async">
      ${hasSale ? `<span class="pbadge">Save ${Math.round(((p.sale_price - p.base_price) / p.sale_price) * 100)}%</span>` : p.is_featured ? '<span class="pbadge">Featured</span>' : ''}
      <button class="pwish ${wished ? 'on' : ''}" onclick="event.stopPropagation();toggleWishlist(${p.id},this)" aria-label="Save to Wishlist">${wished ? '♥' : '♡'}</button>
    </div>
    <div class="pinfo">
      <h3 class="pname">${esc(p.name)}</h3>
      <div class="pmeta">${esc(p.category_name || 'Apparel')} · MOQ ${p.moq || 25}</div>
      ${ratingHtml}
      ${swatchDots ? `<div class="pswatches">${swatchDots}</div>` : ''}
      <div class="pbot">
        <div>
          <span class="pprice">${inr(p.base_price)}</span>
          ${hasSale ? `<span class="pold">${inr(p.sale_price)}</span>` : ''}
        </div>
        <button class="padd" onclick="event.stopPropagation();quickAddProduct(${p.id},${p.moq || 25})">+ Bag</button>
      </div>
    </div>
  </article>`;
}

async function loadHomeProducts() {
  const featGrid = document.getElementById('hpg');
  const latestGrid = document.getElementById('lpg');
  const skel = Array(4).fill('<div class="pcard"><div class="skeleton" style="aspect-ratio:3/4"></div></div>').join('');
  featGrid.innerHTML = skel;
  latestGrid.innerHTML = skel;
  try {
    const [featRes, latestRes] = await Promise.all([
      API.getProducts({ featured: 1, limit: 8 }),
      API.getProducts({ sort: 'newest', limit: 8 }),
    ]);
    state.products = featRes.products || [];
    state.latestProducts = latestRes.products || [];
    featGrid.innerHTML = state.products.length
      ? state.products.map(productCardHtml).join('')
      : '<p class="body-sm">No featured products published yet.</p>';
    latestGrid.innerHTML = state.latestProducts.length
      ? state.latestProducts.map(productCardHtml).join('')
      : '<p class="body-sm">No products published yet.</p>';
  } catch (err) {
    featGrid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1">Unable to load products: ${esc(err.message)}</div>`;
    latestGrid.innerHTML = '';
  }
}

function populateCatalogFilters() {
  const catBox = document.getElementById('col-cat-filters');
  catBox.innerHTML =
    `<label><input type="radio" name="colcat" value="" ${!state.catalogFilters.category ? 'checked' : ''} onchange="setColCategory('')"> All Collections</label>` +
    state.categories
      .map(
        c => `<label><input type="radio" name="colcat" value="${esc(c.slug)}" ${state.catalogFilters.category === c.slug ? 'checked' : ''} onchange="setColCategory('${esc(c.slug)}')"> ${esc(c.name)} (${c.product_count || 0})</label>`
      )
      .join('');

  const colorBox = document.getElementById('col-color-filters');
  colorBox.innerHTML = SIGNATURE_COLORS.map(
    c => `<button class="sw ${state.catalogFilters.color === c.name ? 'on' : ''}" style="background:${esc(c.hex)}" title="${esc(c.name)}" onclick="toggleColColor('${esc(c.name)}',this)" aria-label="${esc(c.name)}"></button>`
  ).join('');
}

function setColCategory(slug) {
  state.catalogFilters.category = slug;
  loadCatalog(1);
}
function toggleColColor(name, btn) {
  state.catalogFilters.color = state.catalogFilters.color === name ? '' : name;
  document.querySelectorAll('#col-color-filters .sw').forEach(b => b.classList.remove('on'));
  if (state.catalogFilters.color) btn.classList.add('on');
  loadCatalog(1);
}
function toggleColSize(sz, btn) {
  state.catalogFilters.size = sz;
  document.querySelectorAll('#col-size-filters .szb').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  loadCatalog(1);
}
function resetCatalogFilters() {
  state.catalogFilters = { category: '', color: '', size: '', maxPrice: 3000, search: '', sort: 'featured', page: 1 };
  document.getElementById('col-search').value = '';
  document.getElementById('col-max-price').value = 3000;
  document.getElementById('col-price-val').textContent = '₹3,000';
  document.getElementById('col-sort').value = 'featured';
  populateCatalogFilters();
  document.querySelectorAll('#col-size-filters .szb').forEach((b, i) => b.classList.toggle('on', i === 0));
  loadCatalog(1);
}

let catalogTimer = null;
function debouncedLoadCatalog() {
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(() => loadCatalog(1), 240);
}

async function loadCatalog(page = 1) {
  state.catalogFilters.page = page;
  state.catalogFilters.search = document.getElementById('col-search')?.value.trim() || '';
  state.catalogFilters.maxPrice = document.getElementById('col-max-price')?.value || 3000;
  state.catalogFilters.sort = document.getElementById('col-sort')?.value || 'featured';
  populateCatalogFilters();

  const grid = document.getElementById('colpg');
  grid.innerHTML = Array(6).fill('<div class="pcard"><div class="skeleton" style="aspect-ratio:3/4"></div></div>').join('');

  try {
    const res = await API.getProducts({
      category: state.catalogFilters.category,
      color: state.catalogFilters.color,
      size: state.catalogFilters.size,
      maxPrice: state.catalogFilters.maxPrice,
      search: state.catalogFilters.search,
      sort: state.catalogFilters.sort,
      page,
      limit: 12,
    });
    const list = res.products || [];
    document.getElementById('col-count').textContent = res.pagination?.total ?? list.length;
    grid.innerHTML = list.length
      ? list.map(productCardHtml).join('')
      : `<div class="calcbox" style="grid-column:1/-1;text-align:center;padding:52px 20px">
           <h3 class="h3-card" style="margin-bottom:8px">No matching garments found</h3>
           <p class="body-sm" style="margin-bottom:18px">Try clearing one or more filters to browse all CONVOC collections.</p>
           <button class="btn-o" onclick="resetCatalogFilters()">Reset All Filters</button>
         </div>`;

    const pages = res.pagination?.pages || 1;
    const pagEl = document.getElementById('col-pagination');
    pagEl.innerHTML =
      pages > 1
        ? Array.from({ length: pages }, (_, i) => i + 1)
            .map(n => `<button class="szb ${n === page ? 'on' : ''}" onclick="loadCatalog(${n})">${n}</button>`)
            .join('')
        : '';
  } catch (err) {
    grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1">${esc(err.message)}</div>`;
  }
}

// ── PRODUCT DETAIL PAGE ──────────────────────────
async function loadProductDetail(slug) {
  const container = document.getElementById('pd-container');
  container.innerHTML = '<div class="skeleton" style="height:460px"></div><div class="skeleton" style="height:460px"></div>';
  document.getElementById('pd-related-sec').hidden = true;

  try {
    const res = await API.getProduct(slug);
    const p = res.product;
    state.currentProduct = p;

    const colorsMap = new Map();
    for (const v of p.variants || []) {
      if (!colorsMap.has(v.color_name)) colorsMap.set(v.color_name, v.color_hex);
    }
    const colors = Array.from(colorsMap.entries()).map(([name, hex]) => ({ name, hex }));
    state.selectedColor = colors[0]?.name || null;
    const sizes = [...new Set((p.variants || []).map(v => v.size))];
    state.selectedSize = sizes.includes('M') ? 'M' : sizes[0] || null;
    state.selectedPrintOptionId = null;

    const fallbackImg = productFallbackImage(p.category_slug);
    const galleryImgs = (p.images || []).length ? p.images : [{ url: fallbackImg, alt: p.name }];
    const primaryImg = galleryImgs[0].url;
    const hasSale = p.sale_price && Number(p.sale_price) > Number(p.base_price);

    container.innerHTML = `
      <div class="pdl-l">
        <div class="pd-stage" id="pd-stage">
          <div class="pd-mode-toggle">
            <button class="vbtn on" id="pd-btn-photo" onclick="setPdViewMode('photo')">Photo</button>
            <button class="vbtn" id="pd-btn-3d" onclick="setPdViewMode('3d')">3D View</button>
          </div>
          <img id="pd-main-img" src="${esc(primaryImg)}" alt="${esc(p.name)}">
          <canvas id="pvcv" style="display:none"></canvas>
        </div>
        <div class="pthumbs" id="pd-thumbs">
          ${galleryImgs
            .map(
              (im, idx) => `<button class="pthumb ${idx === 0 ? 'on' : ''}" onclick="selectPdImage('${esc(im.url)}',this)"><img src="${esc(im.url)}" alt="${esc(im.alt || p.name)}"></button>`
            )
            .join('')}
          <button class="pthumb" onclick="setPdViewMode('3d')">3D</button>
        </div>
      </div>

      <div>
        <div style="margin-bottom:10px;display:flex;align-items:center;gap:10px">
          <button class="btn-o btn-sm" onclick="go('col')">← Back to Collections</button>
          <span class="mono-tag">${esc(p.category_name || 'Apparel')}</span>
        </div>
        <h1 class="h2-sec" style="font-size:clamp(26px,3.4vw,36px);margin-bottom:8px">${esc(p.name)}</h1>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
          ${p.review_count ? `<span class="rating-row">★ ${p.rating} (${p.review_count} reviews)</span>` : ''}
          <span id="pd-stock-badge" class="sbadge sb-active">In Stock</span>
        </div>

        <div style="font-size:32px;font-weight:700;color:var(--ink);line-height:1.1">
          <span id="pd-unit-price">${inr(p.base_price)}</span>
          ${hasSale ? `<s style="font-size:18px;color:var(--muted);font-weight:400;margin-left:8px">${inr(p.sale_price)}</s>` : ''}
          <span class="body-sm" style="font-weight:400"> / unit (excl. GST)</span>
        </div>

        <div class="bpt">
          <div class="form-label" style="color:var(--accent);margin-bottom:6px">Volume Tier Pricing</div>
          <div id="pd-bulk-rows">
            ${(p.bulk_pricing || [])
              .map(
                bp => `<div class="bpt-row" data-min="${bp.min_qty}" data-max="${bp.max_qty || 9999999}">
                  <span>${esc(bp.label || `${bp.min_qty}+ units`)}</span>
                  <span>${inr(bp.price)} / unit</span>
                </div>`
              )
              .join('')}
          </div>
        </div>

        ${
          colors.length
            ? `<div style="margin-bottom:16px">
                 <div class="form-label" style="margin-bottom:6px">Colour: <span id="pd-col-name" style="color:var(--accent)">${esc(state.selectedColor)}</span></div>
                 <div class="sws" id="pd-colors">
                   ${colors
                     .map(
                       (c, i) => `<button class="sw ${i === 0 ? 'on' : ''}" style="background:${esc(c.hex)}" onclick="selectPdColor('${esc(c.name)}','${esc(c.hex)}',this)" aria-label="${esc(c.name)}"></button>`
                     )
                     .join('')}
                 </div>
               </div>`
            : ''
        }

        ${
          sizes.length
            ? `<div style="margin-bottom:16px">
                 <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                   <span class="form-label">Size: <span id="pd-size-name" style="color:var(--accent)">${esc(state.selectedSize)}</span></span>
                   <button type="button" class="btn-o btn-sm" style="padding:3px 10px" onclick="openSizeGuideModal()">Size Guide</button>
                 </div>
                 <div class="szrow2" id="pd-sizes">
                   ${sizes
                     .map(
                       s => `<button class="szb ${s === state.selectedSize ? 'on' : ''}" onclick="selectPdSize('${esc(s)}',this)">${esc(s)}</button>`
                     )
                     .join('')}
                 </div>
               </div>`
            : ''
        }

        ${
          p.has_custom_print && (p.print_options || []).length
            ? `<div style="margin-bottom:16px">
                 <label class="form-label" style="display:block;margin-bottom:6px">Custom Branding (Optional)</label>
                 <select class="form-select" id="pd-print-opt" onchange="state.selectedPrintOptionId=this.value?parseInt(this.value,10):null;updatePdTotals()">
                   <option value="">Plain Garment (No Printing)</option>
                   ${p.print_options
                     .map(po => `<option value="${po.id}">${esc(po.name)} (+${inr(po.price_per_unit)}/unit)</option>`)
                     .join('')}
                 </select>
               </div>`
            : ''
        }

        <div style="margin-bottom:20px">
          <label class="form-label" style="display:block;margin-bottom:6px">Quantity (MOQ: ${p.moq || 25} units)</label>
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
            <div class="qty-ctrl">
              <button type="button" onclick="stepPdQty(-5)">−</button>
              <input type="number" id="pd-qty" value="${p.moq || 25}" min="1" oninput="updatePdTotals()">
              <button type="button" onclick="stepPdQty(5)">+</button>
            </div>
            <span class="body-sm" style="color:var(--muted)">Bulk tier updates automatically</span>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:18px">
          <button class="btn-p" id="pd-add-btn" onclick="addCurrentProductToCart()">Add to Bag — <span id="pd-line-total">${inr(p.base_price * (p.moq || 25))}</span></button>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn-o" style="flex:1" onclick="go('studio')">Customise in Studio</button>
            <button class="btn-o" id="pd-wish-btn" onclick="toggleWishlist(${p.id},this)">${state.wishlistIds.has(p.id) ? '♥ Saved' : '♡ Save'}</button>
          </div>
        </div>

        <div class="tab-btns">
          <button class="tab-btn on" onclick="switchPdTab('pd-tab-desc',this)">Specifications</button>
          <button class="tab-btn" onclick="switchPdTab('pd-tab-care',this)">Fabric &amp; Care</button>
          <button class="tab-btn" onclick="switchPdTab('pd-tab-ship',this)">Delivery</button>
          <button class="tab-btn" onclick="switchPdTab('pd-tab-rev',this)">Reviews (${(p.reviews || []).length})</button>
        </div>
        <div class="tab-pane on" id="pd-tab-desc">
          <p style="margin-bottom:14px">${esc(p.description || '')}</p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;background:var(--bg-soft);border:1px solid var(--border);border-radius:var(--rs);padding:14px">
            <div><span class="form-label">Fabric</span><div style="color:var(--ink);font-weight:500">${esc(p.fabric || '—')}</div></div>
            <div><span class="form-label">GSM Weight</span><div style="color:var(--ink);font-weight:500">${p.gsm ? `${p.gsm} GSM` : '—'}</div></div>
            <div><span class="form-label">Garment Weight</span><div style="color:var(--ink);font-weight:500">${p.weight_grams ? `${p.weight_grams}g` : '—'}</div></div>
            <div><span class="form-label">MOQ</span><div style="color:var(--ink);font-weight:500">${p.moq || 25} units</div></div>
          </div>
        </div>
        <div class="tab-pane" id="pd-tab-care">
          <p>${esc(p.care_instructions || 'Machine wash cold at 30°C. Do not bleach. Do not iron directly over custom prints or embroidery.')}</p>
        </div>
        <div class="tab-pane" id="pd-tab-ship">
          <p>Standard dispatch: 7–10 working days for custom bulk production. Express 48-hour fulfilment available at checkout. Complimentary shipping on orders above ${esc(state.settings.free_shipping_above || 100)} units.</p>
        </div>
        <div class="tab-pane" id="pd-tab-rev">
          <div id="pd-reviews-list" style="margin-bottom:18px">
            ${
              (p.reviews || []).length
                ? p.reviews
                    .map(
                      r => `<div style="border-bottom:1px solid var(--border);padding:10px 0">
                        <div class="rating-row">${'★'.repeat(r.rating)} <strong style="color:var(--ink);margin-left:6px">${esc(r.title || '')}</strong></div>
                        <p style="margin:4px 0">${esc(r.body || '')}</p>
                        <div style="font-size:12px;color:var(--muted)">— ${esc(r.name)} · ${esc(String(r.created_at || '').slice(0, 10))}</div>
                      </div>`
                    )
                    .join('')
                : '<p class="body-sm">No approved reviews yet for this garment.</p>'
            }
          </div>
          <form onsubmit="submitProductReview(event, ${p.id})" class="calcbox" style="display:flex;flex-direction:column;gap:10px;padding:16px">
            <div class="form-label">Write a Review</div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <select class="form-select" id="rev-rating" style="width:160px">
                <option value="5">5 ★ Excellent</option>
                <option value="4">4 ★ Great</option>
                <option value="3">3 ★ Good</option>
                <option value="2">2 ★ Fair</option>
                <option value="1">1 ★ Poor</option>
              </select>
              <input class="form-input" id="rev-title" placeholder="Headline (optional)" style="flex:1;min-width:160px">
            </div>
            <textarea class="form-input" id="rev-body" placeholder="Share fabric, fit, and print quality feedback..." required></textarea>
            <button type="submit" class="btn-o btn-sm" style="align-self:flex-start">Submit Review</button>
          </form>
        </div>
      </div>
    `;

    initProductDetail3D(colors[0]?.hex || '#1a1a2e');
    updatePdAvailability();
    updatePdTotals();

    if ((p.related || []).length) {
      document.getElementById('pd-related-sec').hidden = false;
      document.getElementById('pd-related-grid').innerHTML = p.related.map(productCardHtml).join('');
    }
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1">${esc(err.message)}</div>`;
  }
}

function setPdViewMode(mode) {
  const img = document.getElementById('pd-main-img');
  const cv = document.getElementById('pvcv');
  const bPhoto = document.getElementById('pd-btn-photo');
  const b3d = document.getElementById('pd-btn-3d');
  if (mode === 'photo' && img && img.getAttribute('src')) {
    img.style.display = 'block';
    cv.style.display = 'none';
    bPhoto?.classList.add('on');
    b3d?.classList.remove('on');
  } else {
    if (img) img.style.display = 'none';
    if (cv) cv.style.display = 'block';
    bPhoto?.classList.remove('on');
    b3d?.classList.add('on');
    resizePd3D();
  }
}

function selectPdImage(url, btn) {
  const img = document.getElementById('pd-main-img');
  if (img) img.src = url;
  document.querySelectorAll('#pd-thumbs .pthumb').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  setPdViewMode('photo');
}

function selectPdColor(name, hex, btn) {
  state.selectedColor = name;
  document.getElementById('pd-col-name').textContent = name;
  document.querySelectorAll('#pd-colors .sw').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  if (pd3dMat) pd3dMat.color.set(hex);
  updatePdAvailability();
}

function selectPdSize(size, btn) {
  state.selectedSize = size;
  document.getElementById('pd-size-name').textContent = size;
  document.querySelectorAll('#pd-sizes .szb').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  updatePdAvailability();
}

function getSelectedVariant() {
  const p = state.currentProduct;
  if (!p || !(p.variants || []).length) return null;
  return (
    p.variants.find(v => v.color_name === state.selectedColor && v.size === state.selectedSize) ||
    p.variants.find(v => v.color_name === state.selectedColor) ||
    p.variants[0]
  );
}

function updatePdAvailability() {
  const badge = document.getElementById('pd-stock-badge');
  const addBtn = document.getElementById('pd-add-btn');
  const p = state.currentProduct;
  if (!badge || !p) return;
  const variant = getSelectedVariant();
  const stock = variant ? Number(variant.stock) : Number(p.stock || 0);
  if (stock <= 0) {
    badge.className = 'sbadge sb-cancelled';
    badge.textContent = 'Out of Stock';
    if (addBtn) addBtn.disabled = true;
  } else if (stock < 25) {
    badge.className = 'sbadge sb-pending';
    badge.textContent = `Low Stock (${stock} left)`;
    if (addBtn) addBtn.disabled = false;
  } else {
    badge.className = 'sbadge sb-active';
    badge.textContent = `In Stock (${stock} ready)`;
    if (addBtn) addBtn.disabled = false;
  }
}

function stepPdQty(delta) {
  const inp = document.getElementById('pd-qty');
  if (!inp) return;
  inp.value = Math.max(1, parseInt(inp.value || '1', 10) + delta);
  updatePdTotals();
}

function updatePdTotals() {
  const p = state.currentProduct;
  if (!p) return;
  const qty = Math.max(1, parseInt(document.getElementById('pd-qty')?.value || '1', 10));
  let unit = Number(p.base_price);
  for (const bp of p.bulk_pricing || []) {
    if (qty >= bp.min_qty && (!bp.max_qty || qty <= bp.max_qty)) {
      unit = Number(bp.price);
    }
  }
  let printPrice = 0;
  if (state.selectedPrintOptionId) {
    const po = (p.print_options || []).find(o => o.id === state.selectedPrintOptionId);
    printPrice = Number(po?.price_per_unit || 0);
  }
  const finalUnit = unit + printPrice;
  document.getElementById('pd-unit-price').textContent = inr(finalUnit);
  document.getElementById('pd-line-total').textContent = inr(finalUnit * qty);

  document.querySelectorAll('#pd-bulk-rows .bpt-row').forEach(row => {
    const min = parseInt(row.dataset.min, 10);
    const max = parseInt(row.dataset.max, 10);
    row.classList.toggle('active', qty >= min && qty <= max);
  });
}

function switchPdTab(id, btn) {
  document.querySelectorAll('#pd-container .tab-btn').forEach(b => b.classList.remove('on'));
  document.querySelectorAll('#pd-container .tab-pane').forEach(p => p.classList.remove('on'));
  btn.classList.add('on');
  document.getElementById(id).classList.add('on');
}

async function addCurrentProductToCart() {
  const p = state.currentProduct;
  if (!p) return;
  const qty = Math.max(1, parseInt(document.getElementById('pd-qty')?.value || '25', 10));
  const variant = getSelectedVariant();
  try {
    const res = await API.addToCart({
      product_id: p.id,
      variant_id: variant?.id || null,
      quantity: qty,
      print_option_id: state.selectedPrintOptionId || null,
    });
    applyCartState(res);
    openCart();
    toast('Added to bag ✓');
  } catch (err) {
    toast(err.message);
  }
}

async function quickAddProduct(productId, moq = 25) {
  try {
    const res = await API.addToCart({ product_id: productId, quantity: moq });
    applyCartState(res);
    openCart();
    toast('Added to bag ✓');
  } catch (err) {
    toast(err.message);
  }
}

async function submitProductReview(e, productId) {
  e.preventDefault();
  if (!API.isLoggedIn()) {
    toast('Please sign in to submit a review');
    openAuthModal('login');
    return;
  }
  try {
    const res = await API.submitReview(productId, {
      rating: parseInt(document.getElementById('rev-rating').value, 10),
      title: document.getElementById('rev-title').value,
      body: document.getElementById('rev-body').value,
    });
    toast(res.message || 'Review submitted for moderation ✓');
    e.target.reset();
  } catch (err) {
    toast(err.message);
  }
}

// ── CART & CHECKOUT ──────────────────────────────
async function syncCart() {
  try {
    const res = await API.getCart();
    if (res.session_id && API.sessionId !== res.session_id) {
      API.sessionId = res.session_id;
      localStorage.setItem('convoc_session', res.session_id);
    }
    applyCartState(res);
  } catch {
    /* ignore */
  }
}

function applyCartState(data) {
  state.cart = {
    items: data.items || [],
    subtotal: Number(data.subtotal || 0),
    item_count: Number(data.item_count || 0),
  };
  renderCart();
}

function renderCart() {
  const badge = document.getElementById('cbadge');
  badge.textContent = state.cart.item_count;
  badge.classList.toggle('on', state.cart.item_count > 0);

  const body = document.getElementById('cdbody');
  const foot = document.getElementById('cdfoot');
  if (!state.cart.items.length) {
    body.innerHTML = `<div style="text-align:center;padding:56px 16px">
      <p class="body-md" style="margin-bottom:14px">Your shopping bag is empty.</p>
      <button class="btn-o btn-sm" onclick="closeCart();go('col')">Explore Collections</button>
    </div>`;
    foot.style.display = 'none';
    return;
  }

  body.innerHTML = state.cart.items
    .map(
      it => `<div class="citem">
        <div class="ci-img"><img src="${esc(it.image || productFallbackImage(it.category_slug))}" alt="${esc(it.name)}"></div>
        <div style="flex:1;min-width:0">
          <div style="font-size:14px;font-weight:600;color:var(--ink)">${esc(it.name)}</div>
          <div class="body-sm" style="font-size:12px;color:var(--muted);margin:2px 0 8px">
            ${[it.color_name, it.size, it.print_name].filter(Boolean).map(esc).join(' · ') || 'Standard'}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div class="qty-ctrl" style="transform:scale(.88);transform-origin:left">
              <button type="button" onclick="updateCartQty(${it.id},${it.quantity - 1})">−</button>
              <input type="number" value="${it.quantity}" min="1" onchange="updateCartQty(${it.id},parseInt(this.value,10)||1)">
              <button type="button" onclick="updateCartQty(${it.id},${it.quantity + 1})">+</button>
            </div>
            <strong style="font-size:15px;color:var(--ink)">${inr(it.unit_price * it.quantity)}</strong>
          </div>
          <button type="button" onclick="removeCartItem(${it.id})" style="background:none;border:none;color:var(--muted);font-size:12px;cursor:pointer;margin-top:4px;text-decoration:underline">Remove</button>
        </div>
      </div>`
    )
    .join('');

  foot.style.display = 'block';
  const disc = state.appliedCoupon?.discount || 0;
  document.getElementById('csub').textContent = inr(state.cart.subtotal);
  const discRow = document.getElementById('cdisc-row');
  if (disc > 0) {
    discRow.style.display = 'flex';
    document.getElementById('cdisc').textContent = '−' + inr(disc);
  } else {
    discRow.style.display = 'none';
  }
  document.getElementById('ctot').textContent = inr(Math.max(0, state.cart.subtotal - disc));
}

async function updateCartQty(itemId, qty) {
  if (qty < 1) return removeCartItem(itemId);
  try {
    const res = await API.updateCartItem(itemId, qty);
    applyCartState(res);
  } catch (err) {
    toast(err.message);
  }
}
async function removeCartItem(itemId) {
  try {
    const res = await API.removeCartItem(itemId);
    applyCartState(res);
    toast('Item removed');
  } catch (err) {
    toast(err.message);
  }
}
async function applyCartCoupon() {
  const code = document.getElementById('cart-coupon-inp').value.trim();
  const msgEl = document.getElementById('cart-coupon-msg');
  if (!code) return;
  try {
    const res = await API.applyCoupon(code);
    state.appliedCoupon = res.coupon;
    msgEl.textContent = res.message;
    msgEl.style.color = 'var(--green)';
    msgEl.style.display = 'block';
    renderCart();
  } catch (err) {
    state.appliedCoupon = null;
    msgEl.textContent = err.message;
    msgEl.style.color = 'var(--red)';
    msgEl.style.display = 'block';
    renderCart();
  }
}

function openCart() {
  document.getElementById('cdrawer').classList.add('on');
  document.getElementById('cmask').classList.add('on');
}
function closeCart() {
  document.getElementById('cdrawer').classList.remove('on');
  document.getElementById('cmask').classList.remove('on');
}

async function openCheckoutModal() {
  if (!state.cart.items.length) return toast('Your bag is empty');
  closeCart();

  let savedAddresses = [];
  if (API.isLoggedIn()) {
    try {
      const addrRes = await API.getAddresses();
      savedAddresses = addrRes.addresses || [];
    } catch {
      /* ignore */
    }
  }
  const defAddr = savedAddresses.find(a => a.is_default) || savedAddresses[0] || {};
  const methods = state.paymentConfig.methods || ['corporate_invoice', 'cod'];

  openModal(
    'Secure Checkout',
    `<form onsubmit="placeOrderSubmit(event)" style="display:flex;flex-direction:column;gap:14px">
      ${
        savedAddresses.length
          ? `<div class="form-group">
               <label class="form-label">Use Saved Address</label>
               <select class="form-select" id="co-saved-addr" onchange="fillCheckoutAddr(this.value)">
                 <option value="">Select saved address...</option>
                 ${savedAddresses.map(a => `<option value="${a.id}">${esc(a.label)} — ${esc(a.name)}, ${esc(a.city)}</option>`).join('')}
               </select>
             </div>`
          : ''
      }
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group"><label class="form-label">Recipient / Company Name *</label><input class="form-input" id="co-name" required value="${esc(defAddr.name || state.user?.name || '')}"></div>
        <div class="form-group"><label class="form-label">Phone *</label><input class="form-input" id="co-phone" required value="${esc(defAddr.phone || state.user?.phone || '')}" placeholder="+91 98765 43210"></div>
        ${!state.user ? `<div class="form-group" style="grid-column:1/-1"><label class="form-label">Email (for order receipt & tracking) *</label><input type="email" class="form-input" id="co-email" required placeholder="orders@company.com"></div>` : ''}
        <div class="form-group" style="grid-column:1/-1"><label class="form-label">Street Address / Line 1 *</label><input class="form-input" id="co-line1" required value="${esc(defAddr.line1 || '')}"></div>
        <div class="form-group"><label class="form-label">Landmark / Line 2</label><input class="form-input" id="co-line2" value="${esc(defAddr.line2 || '')}"></div>
        <div class="form-group"><label class="form-label">City *</label><input class="form-input" id="co-city" required value="${esc(defAddr.city || '')}"></div>
        <div class="form-group"><label class="form-label">State *</label><input class="form-input" id="co-state" required value="${esc(defAddr.state || '')}"></div>
        <div class="form-group"><label class="form-label">Pincode *</label><input class="form-input" id="co-pin" required value="${esc(defAddr.pincode || '')}"></div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="form-group">
          <label class="form-label">Coupon Code</label>
          <input class="form-input" id="co-coupon" value="${esc(state.appliedCoupon?.code || '')}" style="text-transform:uppercase" placeholder="Optional">
        </div>
        <div class="form-group">
          <label class="form-label">Payment Method</label>
          <select class="form-select" id="co-pay-method">
            ${methods.includes('razorpay') ? '<option value="razorpay">Razorpay (UPI / Cards / NetBanking)</option>' : ''}
            <option value="corporate_invoice">Corporate B2B GST Invoice</option>
            <option value="cod">Cash on Delivery</option>
          </select>
        </div>
      </div>

      <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer">
        <input type="checkbox" id="co-express"> 48-Hour Express Dispatch (+${inr(state.settings.express_charge || 500)})
      </label>

      <div class="form-group"><label class="form-label">Order / Branding Notes</label><textarea class="form-input" id="co-notes" style="min-height:64px" placeholder="Size split or GST billing notes..."></textarea></div>

      <div id="co-error"></div>
      <button type="submit" class="btn-p" id="co-submit-btn">Place Order (${state.cart.item_count} units · ${inr(state.cart.subtotal)} subtotal) →</button>
    </form>`,
    true
  );
  window._checkoutSavedAddrs = savedAddresses;
}

function fillCheckoutAddr(addrId) {
  const a = (window._checkoutSavedAddrs || []).find(x => String(x.id) === String(addrId));
  if (!a) return;
  document.getElementById('co-name').value = a.name || '';
  document.getElementById('co-phone').value = a.phone || '';
  document.getElementById('co-line1').value = a.line1 || '';
  document.getElementById('co-line2').value = a.line2 || '';
  document.getElementById('co-city').value = a.city || '';
  document.getElementById('co-state').value = a.state || '';
  document.getElementById('co-pin').value = a.pincode || '';
}

function loadRazorpaySdk() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(window.Razorpay);
    s.onerror = () => reject(new Error('Failed to load Razorpay Checkout SDK'));
    document.head.appendChild(s);
  });
}

async function placeOrderSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('co-submit-btn');
  const errEl = document.getElementById('co-error');
  errEl.innerHTML = '';
  btn.disabled = true;

  try {
    const payMethod = document.getElementById('co-pay-method').value;
    const payload = {
      items: state.cart.items.map(i => ({
        product_id: i.product_id,
        variant_id: i.variant_id || null,
        quantity: i.quantity,
        print_option_id: i.print_option_id || null,
        custom_note: i.custom_note || null,
      })),
      shipping_address: {
        name: document.getElementById('co-name').value.trim(),
        phone: document.getElementById('co-phone').value.trim(),
        email: document.getElementById('co-email')?.value.trim() || state.user?.email || null,
        line1: document.getElementById('co-line1').value.trim(),
        line2: document.getElementById('co-line2').value.trim(),
        city: document.getElementById('co-city').value.trim(),
        state: document.getElementById('co-state').value.trim(),
        pincode: document.getElementById('co-pin').value.trim(),
      },
      coupon_code: document.getElementById('co-coupon').value.trim() || null,
      payment_method: payMethod,
      is_express: document.getElementById('co-express').checked,
      notes: document.getElementById('co-notes').value.trim() || null,
    };

    const res = await API.createOrder(payload);
    state.appliedCoupon = null;
    await syncCart();

    if (payMethod === 'razorpay' && res.razorpay_order && res.razorpay_key_id) {
      await loadRazorpaySdk();
      const rzp = new window.Razorpay({
        key: res.razorpay_key_id,
        amount: res.razorpay_order.amount,
        currency: res.razorpay_order.currency,
        name: state.settings.site_name || 'CONVOC',
        description: `Order ${res.order.order_number}`,
        order_id: res.razorpay_order.id,
        handler: async response => {
          try {
            const vRes = await API.verifyPayment(res.order.id, response);
            showOrderConfirmation(vRes.order || res.order);
          } catch (vErr) {
            toast('Payment verification failed: ' + vErr.message);
          }
        },
        prefill: {
          name: payload.shipping_address.name,
          email: payload.shipping_address.email || '',
          contact: payload.shipping_address.phone,
        },
        theme: { color: '#FF523B' },
      });
      rzp.open();
      btn.disabled = false;
      return;
    }

    showOrderConfirmation(res.order);
  } catch (err) {
    errEl.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    btn.disabled = false;
  }
}

function showOrderConfirmation(order) {
  openModal(
    'Order Confirmed',
    `<div class="alert alert-success">Thank you! Your order <strong>${esc(order.order_number)}</strong> has been recorded.</div>
     <div class="calcres" style="margin-bottom:16px">
       <div class="crrow"><span>Order Number</span><strong style="color:var(--accent)">${esc(order.order_number)}</strong></div>
       <div class="crrow"><span>Status</span><span class="sbadge sb-${esc(order.status)}">${esc(order.status)}</span></div>
       <div class="crrow"><span>Payment</span><span>${esc(order.payment_method)} (${esc(order.payment_status)})</span></div>
       <div class="crrow"><span>GST (${order.gst_percent}%)</span><span>${inr(order.gst_amount)}</span></div>
       <div class="crtot"><span>Total Payable</span><strong style="font-size:20px;color:var(--accent)">${inr(order.total)}</strong></div>
     </div>
     <div style="display:flex;gap:10px;flex-wrap:wrap">
       <button class="btn-p" onclick="closeModal();document.getElementById('track-ord-num').value='${esc(order.order_number)}';go('track')">Track Order →</button>
       <button class="btn-o" onclick="closeModal();go('col')">Continue Shopping</button>
     </div>`
  );
}

// ── WISHLIST ─────────────────────────────────────
async function syncWishlist() {
  if (!API.isLoggedIn()) {
    state.wishlistIds = new Set();
    updateWishlistBadge();
    return;
  }
  try {
    const res = await API.getWishlist();
    state.wishlistIds = new Set((res.items || []).map(i => i.product_id));
    updateWishlistBadge();
  } catch {
    /* ignore */
  }
}

function updateWishlistBadge() {
  const b = document.getElementById('wbadge');
  if (!b) return;
  b.textContent = state.wishlistIds.size;
  b.classList.toggle('on', state.wishlistIds.size > 0);
}

async function toggleWishlist(productId, btn) {
  if (!API.isLoggedIn()) {
    toast('Sign in to save items to your wishlist');
    openAuthModal('login');
    return;
  }
  try {
    if (state.wishlistIds.has(productId)) {
      await API.removeWishlist(productId);
      state.wishlistIds.delete(productId);
      if (btn) {
        btn.classList.remove('on');
        btn.textContent = btn.id === 'pd-wish-btn' ? '♡ Save' : '♡';
      }
      toast('Removed from wishlist');
    } else {
      await API.addWishlist(productId);
      state.wishlistIds.add(productId);
      if (btn) {
        btn.classList.add('on');
        btn.textContent = btn.id === 'pd-wish-btn' ? '♥ Saved' : '♥';
      }
      toast('Saved to wishlist ♥');
    }
    updateWishlistBadge();
  } catch (err) {
    toast(err.message);
  }
}

function openWishlistView() {
  if (!API.isLoggedIn()) return openAuthModal('login');
  go('account');
  setTimeout(() => {
    const btn = document.querySelectorAll('#pg-account .tab-btn')[2];
    if (btn) switchAccountTab('wishlist', btn);
  }, 80);
}

// ── CUSTOMER AUTH & ACCOUNT ──────────────────────
function handleAccountClick() {
  if (API.isLoggedIn() && state.user) go('account');
  else openAuthModal('login');
}

function openAuthModal(mode = 'login') {
  const isReg = mode === 'register';
  openModal(
    isReg ? 'Create Corporate Account' : 'Sign In to CONVOC',
    `<div style="display:flex;gap:8px;margin-bottom:16px">
       <button class="vbtn ${!isReg ? 'on' : ''}" onclick="openAuthModal('login')">Sign In</button>
       <button class="vbtn ${isReg ? 'on' : ''}" onclick="openAuthModal('register')">Register</button>
     </div>
     <form onsubmit="submitAuthForm(event,'${mode}')" style="display:flex;flex-direction:column;gap:12px">
       ${isReg ? '<div class="form-group"><label class="form-label">Full Name *</label><input class="form-input" id="auth-name" required></div>' : ''}
       <div class="form-group"><label class="form-label">Email *</label><input type="email" class="form-input" id="auth-email" required></div>
       <div class="form-group"><label class="form-label">Password *</label><input type="password" class="form-input" id="auth-pass" required minlength="6"></div>
       ${
         isReg
           ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                <div class="form-group"><label class="form-label">Phone</label><input class="form-input" id="auth-phone" placeholder="+91 98765 43210"></div>
                <div class="form-group"><label class="form-label">Company</label><input class="form-input" id="auth-company"></div>
              </div>
              <div class="form-group"><label class="form-label">GSTIN (Optional)</label><input class="form-input" id="auth-gst" style="text-transform:uppercase"></div>`
           : ''
       }
       <div id="auth-err"></div>
       <button type="submit" class="btn-p">${isReg ? 'Create Account →' : 'Sign In →'}</button>
     </form>`
  );
}

async function submitAuthForm(e, mode) {
  e.preventDefault();
  const errEl = document.getElementById('auth-err');
  errEl.innerHTML = '';
  try {
    if (mode === 'register') {
      const res = await API.register({
        name: document.getElementById('auth-name').value.trim(),
        email: document.getElementById('auth-email').value.trim(),
        password: document.getElementById('auth-pass').value,
        phone: document.getElementById('auth-phone').value.trim() || null,
        company: document.getElementById('auth-company').value.trim() || null,
        gst_number: document.getElementById('auth-gst').value.trim() || null,
      });
      state.user = res.user;
      toast('Account created ✓');
    } else {
      const res = await API.login(document.getElementById('auth-email').value.trim(), document.getElementById('auth-pass').value);
      state.user = res.user;
      toast(`Welcome back, ${res.user.name} ✓`);
    }
    updateAuthHeader();
    closeModal();
    await Promise.all([syncCart(), syncWishlist()]);
  } catch (err) {
    errEl.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

function updateAuthHeader() {
  const lbl = document.getElementById('nav-account-label');
  const mobBtn = document.getElementById('mob-account-btn');
  if (state.user) {
    lbl.textContent = state.user.name.split(' ')[0];
    if (mobBtn) mobBtn.textContent = `Account (${state.user.name.split(' ')[0]})`;
  } else {
    lbl.textContent = 'Account';
    if (mobBtn) mobBtn.textContent = 'Account / Sign In';
  }
}

function doCustomerLogout() {
  API.logout();
  state.user = null;
  state.wishlistIds = new Set();
  updateAuthHeader();
  updateWishlistBadge();
  syncCart();
  go('home');
  toast('Signed out');
}

async function loadAccountPage() {
  if (!API.isLoggedIn()) {
    openAuthModal('login');
    go('home');
    return;
  }
  try {
    const prof = await API.getProfile();
    state.user = prof.user;
    document.getElementById('acc-welcome').textContent = `Welcome, ${prof.user.name}`;
    renderAccountProfile(prof.user);
    renderAccountAddresses(prof.user.addresses || []);
    const [ordRes, wishRes] = await Promise.all([API.getMyOrders({ limit: 20 }), API.getWishlist()]);
    renderAccountOrders(ordRes.orders || []);
    renderAccountWishlist(wishRes.items || []);
  } catch (err) {
    toast(err.message);
  }
}

function switchAccountTab(name, btn) {
  document.querySelectorAll('#pg-account .tab-btn').forEach(b => b.classList.remove('on'));
  document.querySelectorAll('#pg-account .tab-pane').forEach(p => p.classList.remove('on'));
  btn.classList.add('on');
  document.getElementById('acc-tab-' + name).classList.add('on');
}

function renderAccountOrders(orders) {
  const el = document.getElementById('acc-tab-orders');
  if (!orders.length) {
    el.innerHTML = `<div class="calcbox"><p class="body-sm" style="margin-bottom:14px">You haven't placed any orders yet.</p><button class="btn-p btn-sm" onclick="go('col')">Start Shopping</button></div>`;
    return;
  }
  el.innerHTML = orders
    .map(
      o => `<div class="calcbox" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
        <div>
          <div class="mono-tag">${esc(o.order_number)}</div>
          <div class="body-sm">${o.item_count} item(s) · ${esc(String(o.created_at).slice(0, 10))} · <span class="sbadge sb-${esc(o.status)}">${esc(o.status)}</span></div>
        </div>
        <div style="display:flex;align-items:center;gap:10px">
          <strong style="font-size:18px;color:var(--ink)">${inr(o.total)}</strong>
          <button class="btn-o btn-sm" onclick="document.getElementById('track-ord-num').value='${esc(o.order_number)}';go('track');trackOrderByNum('${esc(o.order_number)}')">Track</button>
          ${['pending', 'confirmed', 'processing'].includes(o.status) ? `<button class="btn-o btn-sm" onclick="cancelCustomerOrder(${o.id})">Cancel</button>` : ''}
        </div>
      </div>`
    )
    .join('');
}

async function cancelCustomerOrder(id) {
  if (!confirm('Cancel this order?')) return;
  try {
    await API.cancelOrder(id);
    toast('Order cancelled');
    loadAccountPage();
  } catch (err) {
    toast(err.message);
  }
}

function renderAccountAddresses(addresses) {
  const el = document.getElementById('acc-tab-addresses');
  el.innerHTML = `
    <div style="margin-bottom:16px"><button class="btn-p btn-sm" onclick="openAddAddressModal()">+ Add New Address</button></div>
    <div class="grid-2">
      ${
        addresses.length
          ? addresses
              .map(
                a => `<div class="calcbox">
                  <div style="display:flex;justify-content:space-between;margin-bottom:6px">
                    <span class="mono-tag">${esc(a.label)} ${a.is_default ? '· Default' : ''}</span>
                    <button class="btn-o btn-sm" onclick="deleteAccountAddress(${a.id})">Delete</button>
                  </div>
                  <div style="font-weight:600;color:var(--ink)">${esc(a.name)} (${esc(a.phone)})</div>
                  <div class="body-sm">${esc(a.line1)} ${a.line2 ? ', ' + esc(a.line2) : ''}<br>${esc(a.city)}, ${esc(a.state)} ${esc(a.pincode)}</div>
                </div>`
              )
              .join('')
          : '<p class="body-sm">No saved delivery addresses yet.</p>'
      }
    </div>`;
}

function openAddAddressModal() {
  openModal(
    'Add Delivery Address',
    `<form onsubmit="saveNewAddress(event)" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
       <div class="form-group"><label class="form-label">Label</label><input class="form-input" id="na-label" value="Office"></div>
       <div class="form-group"><label class="form-label">Recipient Name *</label><input class="form-input" id="na-name" required></div>
       <div class="form-group"><label class="form-label">Phone *</label><input class="form-input" id="na-phone" required></div>
       <div class="form-group"><label class="form-label">Pincode *</label><input class="form-input" id="na-pin" required></div>
       <div class="form-group" style="grid-column:1/-1"><label class="form-label">Address Line 1 *</label><input class="form-input" id="na-l1" required></div>
       <div class="form-group" style="grid-column:1/-1"><label class="form-label">Line 2</label><input class="form-input" id="na-l2"></div>
       <div class="form-group"><label class="form-label">City *</label><input class="form-input" id="na-city" required></div>
       <div class="form-group"><label class="form-label">State *</label><input class="form-input" id="na-state" required></div>
       <label style="grid-column:1/-1;display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="na-def" checked> Set as default address</label>
       <button type="submit" class="btn-p" style="grid-column:1/-1">Save Address</button>
     </form>`
  );
}

async function saveNewAddress(e) {
  e.preventDefault();
  try {
    await API.addAddress({
      label: document.getElementById('na-label').value,
      name: document.getElementById('na-name').value,
      phone: document.getElementById('na-phone').value,
      pincode: document.getElementById('na-pin').value,
      line1: document.getElementById('na-l1').value,
      line2: document.getElementById('na-l2').value,
      city: document.getElementById('na-city').value,
      state: document.getElementById('na-state').value,
      is_default: document.getElementById('na-def').checked,
    });
    toast('Address saved ✓');
    closeModal();
    loadAccountPage();
  } catch (err) {
    toast(err.message);
  }
}

async function deleteAccountAddress(id) {
  try {
    await API.deleteAddress(id);
    toast('Address deleted');
    loadAccountPage();
  } catch (err) {
    toast(err.message);
  }
}

function renderAccountWishlist(items) {
  const el = document.getElementById('acc-tab-wishlist');
  if (!items.length) {
    el.innerHTML = `<p class="body-sm">Your wishlist is empty.</p>`;
    return;
  }
  el.innerHTML = `<div class="grid-3">${items
    .map(
      i => `<div class="calcbox">
        <div style="font-weight:600;color:var(--ink);margin-bottom:4px">${esc(i.name)}</div>
        <div style="color:var(--accent);font-weight:600;font-size:18px;margin-bottom:12px">${inr(i.base_price)}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn-p btn-sm" onclick="moveWishToCart(${i.product_id})">Move to Bag</button>
          <button class="btn-o btn-sm" onclick="go('prod','${esc(i.slug)}')">View</button>
          <button class="btn-o btn-sm" onclick="removeWishItem(${i.product_id})">Remove</button>
        </div>
      </div>`
    )
    .join('')}</div>`;
}

async function moveWishToCart(productId) {
  try {
    await API.moveToCart(productId);
    await Promise.all([syncCart(), syncWishlist(), loadAccountPage()]);
    openCart();
    toast('Moved to bag ✓');
  } catch (err) {
    toast(err.message);
  }
}

async function removeWishItem(productId) {
  await toggleWishlist(productId);
  loadAccountPage();
}

function renderAccountProfile(u) {
  document.getElementById('acc-tab-profile').innerHTML = `
    <div class="grid-2">
      <form class="calcbox" onsubmit="saveAccountProfile(event)" style="display:flex;flex-direction:column;gap:12px">
        <h3 class="h3-card">Profile Details</h3>
        <div class="form-group"><label class="form-label">Name</label><input class="form-input" id="pr-name" value="${esc(u.name)}"></div>
        <div class="form-group"><label class="form-label">Phone</label><input class="form-input" id="pr-phone" value="${esc(u.phone || '')}"></div>
        <div class="form-group"><label class="form-label">Company</label><input class="form-input" id="pr-company" value="${esc(u.company || '')}"></div>
        <div class="form-group"><label class="form-label">GSTIN</label><input class="form-input" id="pr-gst" value="${esc(u.gst_number || '')}" style="text-transform:uppercase"></div>
        <button type="submit" class="btn-p">Save Profile</button>
      </form>
      <form class="calcbox" onsubmit="saveAccountPassword(event)" style="display:flex;flex-direction:column;gap:12px">
        <h3 class="h3-card">Change Password</h3>
        <div class="form-group"><label class="form-label">Current Password</label><input type="password" class="form-input" id="pw-cur" required></div>
        <div class="form-group"><label class="form-label">New Password</label><input type="password" class="form-input" id="pw-new" required minlength="6"></div>
        <button type="submit" class="btn-o">Update Password</button>
      </form>
    </div>`;
}

async function saveAccountProfile(e) {
  e.preventDefault();
  try {
    const res = await API.updateProfile({
      name: document.getElementById('pr-name').value.trim(),
      phone: document.getElementById('pr-phone').value.trim() || null,
      company: document.getElementById('pr-company').value.trim() || null,
      gst_number: document.getElementById('pr-gst').value.trim() || null,
    });
    state.user = res.user;
    updateAuthHeader();
    toast('Profile updated ✓');
  } catch (err) {
    toast(err.message);
  }
}

async function saveAccountPassword(e) {
  e.preventDefault();
  try {
    await API.changePassword(document.getElementById('pw-cur').value, document.getElementById('pw-new').value);
    e.target.reset();
    toast('Password updated ✓');
  } catch (err) {
    toast(err.message);
  }
}

// ── CORPORATE CALCULATOR, QUOTES & TRACKING ──────
function populateCalculatorOptions() {
  const pt = document.getElementById('pt');
  const ct = document.getElementById('ct');
  if (pt) {
    const list = state.products.length ? state.products : [{ id: 0, name: 'Executive Polo Pro', base_price: 599 }];
    pt.innerHTML = list.map(p => `<option value="${p.base_price}" data-name="${esc(p.name)}">${esc(p.name)} — ${inr(p.base_price)}</option>`).join('');
  }
  if (ct) {
    ct.innerHTML =
      '<option value="0" data-name="None">Plain Garment (None)</option>' +
      state.printOptions.map(po => `<option value="${po.price_per_unit}" data-name="${esc(po.name)}">${esc(po.name)} (+${inr(po.price_per_unit)}/unit)</option>`).join('');
  }
  calcP();
}

function calcP() {
  const slider = document.getElementById('bqr');
  if (!slider) return;
  const qty = parseInt(slider.value, 10);
  document.getElementById('qd').textContent = `${qty} units`;
  const base = parseFloat(document.getElementById('pt')?.value || '599');
  const cust = parseFloat(document.getElementById('ct')?.value || '0');
  let pu = base;
  if (qty >= 500) pu = Math.round(base * 0.61);
  else if (qty >= 100) pu = Math.round(base * 0.72);
  else if (qty >= 50) pu = Math.round(base * 0.84);

  const freeAbove = parseInt(state.settings.free_shipping_above || '100', 10);
  const stdShip = parseFloat(state.settings.standard_shipping_charge || '150');
  const gstPct = parseFloat(state.settings.gst_percent || '5');

  const sub = (pu + cust) * qty;
  const ship = qty >= freeAbove ? 0 : stdShip;
  const gst = Math.round(sub * gstPct) / 100;
  const tot = sub + ship + gst;

  document.getElementById('rb').textContent = inr(pu);
  document.getElementById('rc').textContent = cust ? `+${inr(cust)}/unit` : '₹0';
  document.getElementById('rs').textContent = ship ? inr(ship) : 'FREE';
  document.getElementById('rg').textContent = inr(gst);
  document.getElementById('rt').textContent = inr(tot);
}

function prefillQuoteFromCalc() {
  const ptSel = document.getElementById('pt');
  const ctSel = document.getElementById('ct');
  document.getElementById('q-qty').value = document.getElementById('bqr').value;
  document.getElementById('q-product').value = ptSel.options[ptSel.selectedIndex]?.dataset?.name || '';
  document.getElementById('q-custom').value = ctSel.options[ctSel.selectedIndex]?.dataset?.name || '';
  document.getElementById('q-company').focus();
}

async function submitHomeRFQ(e) {
  e.preventDefault();
  const resEl = document.getElementById('hrfq-res');
  resEl.innerHTML = '';
  try {
    const res = await API.submitQuote({
      company_name: document.getElementById('hrfq-co').value.trim(),
      contact_name: document.getElementById('hrfq-name').value.trim(),
      email: document.getElementById('hrfq-email').value.trim(),
      phone: document.getElementById('hrfq-phone').value.trim(),
      product_type: document.getElementById('hrfq-prod').value.trim() || null,
      quantity: parseInt(document.getElementById('hrfq-qty').value, 10) || null,
      message: document.getElementById('hrfq-msg').value.trim() || null,
    });
    resEl.innerHTML = `<div class="alert alert-success" style="margin:0">${esc(res.message)} Ref: <strong>${esc(res.quote_reference)}</strong></div>`;
    e.target.reset();
  } catch (err) {
    resEl.innerHTML = `<div class="alert alert-error" style="margin:0">${esc(err.message)}</div>`;
  }
}

async function submitCorporateQuote(e) {
  e.preventDefault();
  const resEl = document.getElementById('q-result');
  resEl.innerHTML = '';
  try {
    const res = await API.submitQuote({
      company_name: document.getElementById('q-company').value.trim(),
      contact_name: document.getElementById('q-contact').value.trim(),
      email: document.getElementById('q-email').value.trim(),
      phone: document.getElementById('q-phone').value.trim(),
      product_type: document.getElementById('q-product').value.trim() || null,
      quantity: parseInt(document.getElementById('q-qty').value, 10) || null,
      customisation: document.getElementById('q-custom').value.trim() || null,
      gst_number: document.getElementById('q-gst').value.trim() || null,
      delivery_date: document.getElementById('q-date').value || null,
      budget: document.getElementById('q-budget').value.trim() || null,
      message: document.getElementById('q-msg').value.trim() || null,
    });
    resEl.innerHTML = `<div class="alert alert-success">${esc(res.message)}<br>Reference ID: <strong>${esc(res.quote_reference)}</strong></div>`;
    e.target.reset();
  } catch (err) {
    resEl.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

async function trackOrderSubmit(e) {
  e.preventDefault();
  const num = document.getElementById('track-ord-num').value.trim();
  const contact = document.getElementById('track-ord-contact').value.trim();
  await trackOrderByNum(num, contact);
}

async function trackOrderByNum(num, contact = '') {
  const out = document.getElementById('track-ord-result');
  out.innerHTML = '<div class="skeleton" style="height:100px"></div>';
  try {
    const res = await API.getOrder(num, contact);
    const o = res.order;
    out.innerHTML = `
      <div class="calcres">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <strong style="color:var(--accent)">${esc(o.order_number)}</strong>
          <span class="sbadge sb-${esc(o.status)}">${esc(o.status)}</span>
        </div>
        ${o.tracking_id ? `<div class="body-sm">Tracking: ${esc(o.courier_name || '')} · <strong>${esc(o.tracking_id)}</strong></div>` : ''}
        <div class="body-sm" style="margin-bottom:10px">Total: ${inr(o.total)} · Payment: ${esc(o.payment_status)}</div>
        <div class="form-label" style="margin-bottom:6px">Timeline</div>
        ${(o.timeline || []).map(t => `<div style="font-size:12px;padding:4px 0;border-bottom:1px solid var(--border)"><strong>${esc(t.status)}</strong> — ${esc(t.message || '')} <span style="color:var(--muted)">(${esc(String(t.created_at).slice(0, 16))})</span></div>`).join('')}
      </div>`;
  } catch (err) {
    out.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

async function trackQuoteSubmit(e) {
  e.preventDefault();
  const uuid = document.getElementById('track-quote-uuid').value.trim();
  const out = document.getElementById('track-quote-result');
  try {
    const res = await API.trackQuote(uuid);
    const q = res.quote;
    out.innerHTML = `<div class="calcres">
      <div style="display:flex;justify-content:space-between;margin-bottom:6px"><strong>${esc(q.company_name)}</strong><span class="sbadge sb-${esc(q.status)}">${esc(q.status)}</span></div>
      <div class="body-sm">Contact: ${esc(q.contact_name)} · Qty: ${q.quantity || '—'}</div>
      ${q.quoted_price ? `<div style="color:var(--accent);font-weight:600;margin-top:6px">Quoted Estimate: ${inr(q.quoted_price)}</div>` : ''}
    </div>`;
  } catch (err) {
    out.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

// ── CONTACT, NEWSLETTER, SAMPLE, POLICIES ────────
async function submitContactForm(e) {
  e.preventDefault();
  const out = document.getElementById('c-result');
  out.innerHTML = '';
  try {
    const res = await API.sendMessage({
      name: document.getElementById('c-name').value.trim(),
      email: document.getElementById('c-email').value.trim(),
      phone: document.getElementById('c-phone').value.trim() || null,
      company: document.getElementById('c-company').value.trim() || null,
      subject: document.getElementById('c-subject').value,
      message: document.getElementById('c-message').value.trim(),
    });
    out.innerHTML = `<div class="alert alert-success">${esc(res.message)}</div>`;
    e.target.reset();
  } catch (err) {
    out.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

async function submitNewsletterForm(e, inputId) {
  e.preventDefault();
  const inp = document.getElementById(inputId);
  try {
    const res = await API.subscribe(inp.value.trim());
    toast(res.message);
    inp.value = '';
  } catch (err) {
    toast(err.message);
  }
}

function openSampleModal() {
  openModal(
    'Request Corporate Sample Kit',
    `<p class="body-sm" style="margin-bottom:14px">Evaluate our fabric GSM, stitching finish, and print durability before placing your bulk order.</p>
     <form onsubmit="submitSampleKit(event)" style="display:flex;flex-direction:column;gap:12px">
       <div class="form-group"><label class="form-label">Company Name *</label><input class="form-input" id="sk-co" required></div>
       <div class="form-group"><label class="form-label">Your Name *</label><input class="form-input" id="sk-name" required></div>
       <div class="form-group"><label class="form-label">Email *</label><input type="email" class="form-input" id="sk-email" required></div>
       <div class="form-group"><label class="form-label">Phone *</label><input class="form-input" id="sk-phone" required></div>
       <div class="form-group"><label class="form-label">Garment Styles &amp; Delivery City</label><textarea class="form-input" id="sk-msg" placeholder="e.g. Executive Polo Pro (L), Corporate Hoodie (M) — Bengaluru"></textarea></div>
       <button type="submit" class="btn-p">Request Sample Kit →</button>
     </form>`
  );
}

async function submitSampleKit(e) {
  e.preventDefault();
  try {
    const res = await API.submitQuote({
      company_name: document.getElementById('sk-co').value.trim(),
      contact_name: document.getElementById('sk-name').value.trim(),
      email: document.getElementById('sk-email').value.trim(),
      phone: document.getElementById('sk-phone').value.trim(),
      product_type: 'Sample Kit Request',
      quantity: 1,
      message: document.getElementById('sk-msg').value.trim(),
    });
    closeModal();
    toast(`Sample request logged (${res.quote_reference.slice(0, 8)}) ✓`);
  } catch (err) {
    toast(err.message);
  }
}

function openSizeGuideModal() {
  openModal(
    'Garment Size Guide (Inches)',
    `<table style="width:100%;border-collapse:collapse;font-size:13px">
       <thead><tr style="border-bottom:1px solid var(--border);color:var(--accent)"><th style="padding:8px;text-align:left">Size</th><th style="padding:8px">Chest</th><th style="padding:8px">Length</th><th style="padding:8px">Shoulder</th></tr></thead>
       <tbody>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">XS</td><td style="text-align:center">36"</td><td style="text-align:center">25.5"</td><td style="text-align:center">16.5"</td></tr>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">S</td><td style="text-align:center">38"</td><td style="text-align:center">26.5"</td><td style="text-align:center">17.5"</td></tr>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">M</td><td style="text-align:center">40"</td><td style="text-align:center">27.5"</td><td style="text-align:center">18.2"</td></tr>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">L</td><td style="text-align:center">42"</td><td style="text-align:center">28.5"</td><td style="text-align:center">19"</td></tr>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">XL</td><td style="text-align:center">44"</td><td style="text-align:center">29.5"</td><td style="text-align:center">19.8"</td></tr>
         <tr style="border-bottom:1px solid var(--border)"><td style="padding:8px">XXL</td><td style="text-align:center">46"</td><td style="text-align:center">30.5"</td><td style="text-align:center">20.5"</td></tr>
         <tr><td style="padding:8px">3XL</td><td style="text-align:center">48"</td><td style="text-align:center">31.5"</td><td style="text-align:center">21.2"</td></tr>
       </tbody>
     </table>`
  );
}

function openPolicyModal(kind) {
  const s = state.settings;
  const content = {
    shipping: `<p class="body-sm">Standard corporate production and dispatch takes 7–10 working days across India. Express 48-hour fulfilment is available for select blank/in-stock styles. Free shipping applies automatically on orders of ${esc(s.free_shipping_above || 100)}+ units.</p>`,
    returns: `<p class="body-sm">Non-customised garments may be returned within 7 days of delivery in unworn condition. Customised branded orders are covered by our 100% manufacturing defect and print-quality replacement guarantee.</p>`,
    privacy: `<p class="body-sm">${esc(s.site_name || 'CONVOC')} collects order, GSTIN, and delivery contact information solely to process purchases, generate tax invoices, and provide shipment tracking. Reach us at ${esc(s.site_email || 'hello@convoc.in')} for data requests.</p>`,
  };
  const titles = { shipping: 'Shipping Policy', returns: 'Returns & Quality Guarantee', privacy: 'Privacy Policy' };
  openModal(titles[kind] || 'Policy', content[kind] || '');
}

function openWhatsApp() {
  const num = (state.settings.whatsapp_number || '919876543210').replace(/\D/g, '');
  window.open(`https://wa.me/${num}?text=${encodeURIComponent('Hi CONVOC team, I would like to enquire about corporate apparel.')}`, '_blank', 'noopener,noreferrer');
}

// ── PRINT STUDIO CANVAS ──────────────────────────
const studio = {
  ctx: null,
  color: '#1a1a2e',
  view: 'front',
  elements: [],
  selectedPrintId: null,
  uploadedLogoUrl: null,
};

function initStudio() {
  const cv = document.getElementById('scv');
  if (!cv) return;
  studio.ctx = cv.getContext('2d');

  const prodSel = document.getElementById('studio-product-select');
  if (prodSel && !prodSel.options.length && state.products.length) {
    prodSel.innerHTML = state.products.map(p => `<option value="${p.id}">${esc(p.name)} — ${inr(p.base_price)}</option>`).join('');
  }
  const pmBox = document.getElementById('studio-print-methods');
  if (pmBox && state.printOptions.length) {
    if (!studio.selectedPrintId) studio.selectedPrintId = state.printOptions[0].id;
    pmBox.innerHTML = state.printOptions
      .map(
        po => `<div class="pm ${po.id === studio.selectedPrintId ? 'on' : ''}" onclick="studio.selectedPrintId=${po.id};initStudio()">
          <div style="display:flex;justify-content:space-between">
            <strong style="font-size:13px;color:var(--ink)">${esc(po.name)}</strong>
            <span style="color:var(--accent);font-weight:600">+${inr(po.price_per_unit)}/pc</span>
          </div>
          <div style="font-size:11px;color:var(--muted)">${esc(po.description || '')}</div>
        </div>`
      )
      .join('');
  }
  drawStudio();
}

function drawStudio() {
  const ctx = studio.ctx;
  if (!ctx) return;
  ctx.clearRect(0, 0, 520, 520);

  const bodyShapes = {
    front: [[185, 80], [335, 80], [375, 138], [428, 166], [400, 224], [362, 166], [362, 446], [158, 446], [158, 166], [120, 224], [92, 166], [145, 138]],
    back: [[185, 80], [335, 80], [375, 138], [428, 166], [400, 224], [362, 166], [362, 446], [158, 446], [158, 166], [120, 224], [92, 166], [145, 138]],
    left: [[200, 86], [320, 86], [344, 230], [330, 446], [190, 446], [176, 230]],
    right: [[200, 86], [320, 86], [344, 230], [330, 446], [190, 446], [176, 230]],
  };
  const pts = bodyShapes[studio.view] || bodyShapes.front;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = studio.color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.2)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (studio.view === 'front' || studio.view === 'back') {
    ctx.beginPath();
    ctx.ellipse(260, 92, 34, 20, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.2)';
    ctx.stroke();
  }

  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = 'rgba(255,82,59,.4)';
  ctx.strokeRect(185, 165, 150, 190);
  ctx.restore();

  for (const el of studio.elements) {
    if (el.view !== studio.view) continue;
    if (el.type === 'image' && el.img) {
      const w = 110;
      const h = w * (el.img.height / el.img.width);
      ctx.drawImage(el.img, 260 - w / 2, 180, w, h);
    } else if (el.type === 'text') {
      ctx.font = `600 22px "${el.font}"`;
      ctx.fillStyle = el.color;
      ctx.textAlign = 'center';
      ctx.fillText(el.text, 260, el.y || 310);
    }
  }
}

function setGarmentView(view, btn) {
  studio.view = view;
  document.querySelectorAll('#pg-studio .vbtn').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  drawStudio();
}
function setStudioColor(hex, btn) {
  studio.color = hex;
  document.querySelectorAll('#gcsws .sw').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  drawStudio();
}
async function loadStudioLogo(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const img = new Image();
    img.onload = () => {
      studio.elements.push({ type: 'image', img, view: studio.view });
      drawStudio();
      toast('Logo placed on garment ✓');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);

  if (API.isLoggedIn()) {
    try {
      const up = await API.uploadFile(file, 'logos');
      studio.uploadedLogoUrl = up.url;
    } catch {
      /* preview works offline */
    }
  }
}
function addStudioText() {
  const txt = document.getElementById('stxt').value.trim();
  if (!txt) return toast('Enter text first');
  const font = document.getElementById('sfont').value;
  const color = document.getElementById('stclr').value;
  studio.elements.push({ type: 'text', text: txt, font, color, view: studio.view, y: 315 });
  drawStudio();
  toast('Text placed ✓');
}
function stUndo() {
  studio.elements.pop();
  drawStudio();
}
function stReset() {
  studio.elements = [];
  studio.uploadedLogoUrl = null;
  drawStudio();
}
function downloadStudioPNG() {
  const cv = document.getElementById('scv');
  const a = document.createElement('a');
  a.download = `convoc-custom-${studio.view}.png`;
  a.href = cv.toDataURL('image/png');
  a.click();
}
async function addStudioDesignToCart() {
  const prodId = parseInt(document.getElementById('studio-product-select')?.value || state.products[0]?.id || '1', 10);
  const qty = Math.max(25, parseInt(document.getElementById('studio-qty')?.value || '25', 10));
  const textNotes = studio.elements.filter(e => e.type === 'text').map(e => e.text).join(' | ');
  try {
    const res = await API.addToCart({
      product_id: prodId,
      quantity: qty,
      print_option_id: studio.selectedPrintId || null,
      print_text: textNotes || null,
      print_logo_url: studio.uploadedLogoUrl || null,
      custom_note: `Print Studio (${studio.view}, ${studio.color})`,
    });
    applyCartState(res);
    openCart();
    toast('Customised garment added to bag ✓');
  } catch (err) {
    toast(err.message);
  }
}

// ── THREE.JS 3D PRODUCT GARMENT VIEW ──────────────
let pd3dObj = null;
let pd3dMat = null;

function initProductDetail3D(initialHex = '#1a1a2e') {
  const cv = document.getElementById('pvcv');
  if (!cv || !window.THREE) return;
  const S = new THREE.Scene();
  const w = cv.parentElement?.clientWidth || 420;
  const h = cv.parentElement?.clientHeight || 500;
  const C = new THREE.PerspectiveCamera(44, w / Math.max(h, 1), 0.1, 100);
  C.position.z = 3.1;
  const R = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true });
  R.setSize(w, h);
  R.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const mat = new THREE.MeshPhongMaterial({ color: initialHex, shininess: 32, specular: 0x333333 });
  const G = new THREE.Group();
  G.add(new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.7, 1.32, 32), mat));
  const sh = new THREE.Mesh(new THREE.SphereGeometry(0.66, 32, 32, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  sh.position.y = 0.66;
  G.add(sh);
  const sl1 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.64, 20), mat);
  sl1.position.set(-0.8, 0.36, 0);
  sl1.rotation.z = 0.46;
  G.add(sl1);
  const sl2 = sl1.clone();
  sl2.position.set(0.8, 0.36, 0);
  sl2.rotation.z = -0.46;
  G.add(sl2);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 12, 40), mat);
  collar.position.y = 1.02;
  collar.rotation.x = Math.PI / 2;
  G.add(collar);
  S.add(G);

  S.add(new THREE.AmbientLight(0xffffff, 0.62));
  const kl = new THREE.DirectionalLight(0xffffff, 0.85);
  kl.position.set(2, 3, 2);
  S.add(kl);
  const fl = new THREE.DirectionalLight(0xffd6d6, 0.35);
  fl.position.set(-2, 0, -1);
  S.add(fl);

  let drag = false, lx = 0, ly = 0;
  cv.addEventListener('mousedown', e => { drag = true; lx = e.clientX; ly = e.clientY; });
  window.addEventListener('mouseup', () => { drag = false; });
  cv.addEventListener('mousemove', e => {
    if (!drag) return;
    G.rotation.y += (e.clientX - lx) * 0.013;
    G.rotation.x += (e.clientY - ly) * 0.008;
    lx = e.clientX;
    ly = e.clientY;
  });

  window.addEventListener('resize', resizePd3D);

  (function loop() {
    requestAnimationFrame(loop);
    if (!drag) G.rotation.y += 0.005;
    R.render(S, C);
  })();

  pd3dObj = { mat, R, C, cv };
  pd3dMat = mat;
}

function resizePd3D() {
  if (!pd3dObj) return;
  const w = pd3dObj.cv.parentElement?.clientWidth || pd3dObj.cv.clientWidth || 420;
  const h = pd3dObj.cv.parentElement?.clientHeight || pd3dObj.cv.clientHeight || 500;
  if (!w || !h) return;
  pd3dObj.C.aspect = w / h;
  pd3dObj.C.updateProjectionMatrix();
  pd3dObj.R.setSize(w, h);
}

// ── HASH ROUTER & BOOT ───────────────────────────
function handleHashRoute(hashStr = window.location.hash) {
  const h = String(hashStr || '').replace(/^#/, '');
  if (!h || h === 'home') return go('home', null, false);
  if (h === 'collections') return go('col', null, false);
  if (h === 'corporate') return go('corp', null, false);
  if (h === 'studio') return go('studio', null, false);
  if (h === 'track') return go('track', null, false);
  if (h === 'account') return go('account', null, false);
  if (h === 'about') return go('about', null, false);
  if (h === 'contact') return go('contact', null, false);
  if (h.startsWith('product/')) return go('prod', decodeURIComponent(h.slice(8)), false);
}

async function boot() {
  try {
    const [cms, payCfg] = await Promise.all([
      API.getStorefrontCMS(),
      API.getPaymentConfig().catch(() => ({ razorpay_enabled: false, methods: ['corporate_invoice', 'cod'] })),
    ]);
    state.paymentConfig = payCfg;
    applyCMS(cms);
  } catch (err) {
    toast('Could not reach API server: ' + err.message);
  }

  if (API.isLoggedIn()) {
    try {
      const prof = await API.getProfile();
      state.user = prof.user;
      updateAuthHeader();
    } catch {
      API.logout();
    }
  }

  await Promise.all([loadHomeProducts(), syncCart(), syncWishlist()]);
  populateCalculatorOptions();

  if (window.location.hash) {
    handleHashRoute(window.location.hash);
  }
}

window.addEventListener('hashchange', () => handleHashRoute());
document.addEventListener('DOMContentLoaded', boot);
