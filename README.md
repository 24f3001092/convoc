# CONVOC — Corporate Apparel E-Commerce Platform

Production-ready corporate apparel e-commerce storefront, interactive 3D & Print Studio customizer, and full-featured Admin CMS built for **Cloudflare Workers + Static Assets + D1 + R2**, with an optional hardened **Node.js / Express + SQLite** local backend.

---

## 1. Project Overview

CONVOC is a corporate and bulk apparel e-commerce platform built for uniform programs, employee kits, event merchandise, and custom-branded teamwear. All prices, tiered bulk discounts, print add-ons, coupons, GST, and payment signatures are computed and verified server-side, while storefront hero sections, promotional banners, products, categories, testimonials, brand partners, footer details, and SEO metadata are dynamically managed from the Admin CMS.

---

## 2. Main Features

- **Customer Storefront (`frontend/index.html`)**: Minimal editorial homepage with announcement bar, blush-pink hero banner, featured categories, featured & latest product grids, Exclusive Offer campaign section, Corporate Solutions & inline RFQ form, database-backed testimonials & brand showcase, newsletter subscription, and responsive mobile drawer.
- **Product Discovery & 3D Detail View**: Live category, colour, size, price-range, search, and sort filters; product detail galleries with Three.js 3D garment view toggle, swatch/size availability, MOQ enforcement, live bulk-pricing tiers, wishlist saving, and verified product reviews.
- **Print Studio Customizer**: Interactive HTML5 2D canvas customizer allowing garment selection, brand text/logo placement, branding method pricing (Screen Print / Embroidery / DTF), and direct cart addition.
- **Cart, Checkout & Order Tracking**: Slide-over cart drawer with server-calculated GST, coupon validation (`WELCOME10`), Razorpay REST Orders + HMAC-SHA256 verification, Corporate Invoice / COD orders, and verified order/quote lookup.
- **Protected Admin & CMS Console (`frontend/admin.html`)**: Role-based dashboard (`admin` / `manager`) with sales analytics, order/quote/customer management, R2 media uploads (`jpg`, `png`, `webp` with magic-byte validation & SVG rejection), coupons, review moderation, audit logs, and live storefront CMS editors.

---

## 3. Technology Stack

- **Frontend**: Semantic HTML5, modular CSS (`Poppins` & `Roboto Mono`), Vanilla JS, Three.js (`r128`)
- **Edge API Runtime**: Cloudflare Workers (`worker/index.js`, zero npm runtime dependencies)
- **Database**: Cloudflare D1 (SQLite-compatible serverless SQL with incremental migrations)
- **Object Storage**: Cloudflare R2 (`MEDIA_BUCKET`)
- **Security & Auth**: WebCrypto PBKDF2-SHA256 password hashing, HS256 JWT tokens, RBAC, sliding-window API rate limits, CORS allowlisting, security headers (`_headers` + API responses)
- **Payments & Email**: Razorpay Orders API + HMAC-SHA256 verification; Resend HTTP API (`RESEND_API_KEY`)
- **Optional Local Node Fallback**: Node.js + Express + `better-sqlite3` (`backend/`)

---

## 4. Architecture Overview

| Layer | Cloudflare Production Stack | Local Node Alternative (`backend/`) |
|---|---|---|
| **Frontend** | Cloudflare Workers Static Assets (`./frontend`) | Any static server or `npx serve frontend` |
| **API Runtime** | Cloudflare Workers (`./worker/index.js`) | Node.js + Express (`./backend/server.js`) |
| **Database** | Cloudflare D1 (`migrations/0001_*.sql`, `0002_*.sql`) | SQLite via `better-sqlite3` |
| **Media Storage** | Cloudflare R2 (`MEDIA_BUCKET` bound to `/api/upload` & `/uploads/*`) | Local filesystem (`backend/uploads/`) |
| **Auth & Security** | PBKDF2-SHA256 + HS256 JWT (WebCrypto), RBAC, rate limiting, CORS | `bcryptjs` + `jsonwebtoken` + `helmet` |
| **Payments** | Razorpay REST API + HMAC-SHA256 verification + Corporate Invoice + COD | Razorpay Node SDK + HMAC-SHA256 |
| **Email** | Resend HTTP API (`RESEND_API_KEY`) — *see SMTP note below* | Nodemailer SMTP |

> **Cloudflare Email Note (SMTP vs Resend):** Cloudflare Workers cannot open raw outbound TCP sockets for SMTP (`nodemailer`). `worker/lib/email.js` uses the **Resend HTTP API** (`RESEND_API_KEY`) over `fetch()`. All other backend functionality runs natively on Cloudflare Workers + D1 + R2.

---

## 5. Repository Structure

```text
convoc/
├── wrangler.jsonc                 # Cloudflare Workers + Static Assets + D1 + R2 config
├── package.json                   # Root scripts (dev, deploy, db:migrate:*, test)
├── .dev.vars.example              # Local Cloudflare Worker secrets template
├── .gitignore                     # Excludes .env, .dev.vars, node_modules, *.db, .wrangler
├── README.md                      # Project documentation & deployment reference
├── DEPLOYMENT.md                  # Step-by-step GitHub -> Cloudflare deployment runbook
├── migrations/
│   ├── 0001_initial_schema.sql    # 21+ D1 tables + indexes
│   └── 0002_seed_defaults.sql     # Categories, print options, products, bulk tiers, variants, CMS defaults
├── worker/
│   ├── index.js                   # Worker entry point (rate limit, CORS, /api/*, /uploads/*, /admin/, ASSETS)
│   ├── lib/                       # auth.js, crypto.js, email.js, helpers.js, http.js, rateLimit.js
│   └── routes/                    # admin, auth, cart, cms, contact, orders, products, quotes, upload, wishlist
├── frontend/
│   ├── index.html                 # Customer storefront
│   ├── admin.html                 # Admin Dashboard & CMS console
│   ├── style.css                  # Responsive white & blush corporate design system
│   ├── api.js                     # Unified ConvocAPI client (same-origin auto-detect)
│   ├── app.js                     # Storefront logic, Three.js 3D viewer, Print Studio, Checkout & Razorpay
│   ├── admin.js                   # Admin CRUD, analytics charts, R2 uploads, CMS editors
│   ├── _headers                   # Static asset security & CSP headers
│   ├── assets/                    # Original hero, category & product studio photography
│   ├── favicon.svg
│   ├── robots.txt
│   └── sitemap.xml
├── backend/                       # Optional local Node.js + Express + better-sqlite3 server
└── tests/
    └── run-tests.js               # Automated API, security & D1 migration tests
```

---

## 6. Local Installation

Prerequisites: **Node.js >= 18** (`>= 20.18` recommended for Wrangler 4), **Python 3** (for local `tests/run-tests.js` SQLite test harness), and **Git**.

```bash
git clone https://github.com/24f3001092/convoc.git
cd convoc
npm install
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` (never commit it) and provide:
- `JWT_SECRET`: random 32+ character hex string (`openssl rand -hex 32`)
- `ADMIN_EMAIL` & `ADMIN_PASSWORD`: initial local administrator bootstrap credentials

---

## 7. Local Development Commands

### Cloudflare Wrangler (Recommended — mirrors production)

```bash
npm run db:migrate:local
npm run dev
```

Open:
- Storefront: `http://127.0.0.1:8787/`
- Admin Console: `http://127.0.0.1:8787/admin`
- Health Check: `http://127.0.0.1:8787/api/health`

### Optional Node.js + Express Local Server

```bash
cd backend
npm install
cp .env.example .env
# Edit backend/.env with strong JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm run dev
```

---

## 8. D1 Database Setup

The Worker expects D1 binding **`DB`** pointing to database **`convoc-db`** in `wrangler.jsonc`:

```bash
npx wrangler d1 create convoc-db
# Put the returned database_id into wrangler.jsonc -> d1_databases[0].database_id
npx wrangler d1 migrations apply convoc-db --remote
```

Migrations are strictly idempotent (`CREATE TABLE IF NOT EXISTS`, `INSERT OR IGNORE`) and are never destructive to live production records. Never place test-only user accounts or test orders into SQL migrations.

---

## 9. R2 Bucket Setup

Product photos, brand logos, banners, and customer avatars upload to Cloudflare R2 via `/api/upload` and serve via `/uploads/*` using Worker binding **`MEDIA_BUCKET`** (`convoc-media`):

```bash
npx wrangler r2 bucket create convoc-media
```

> **Note:** R2 must be enabled once in **Cloudflare Dashboard → R2 Object Storage** before creating `convoc-media`. Until R2 is enabled and the `"r2_buckets"` block in `wrangler.jsonc` is uncommented, static storefront studio imagery (`/assets/*`) and external CMS URLs work normally, while `/api/upload` returns HTTP `503` without affecting catalog, cart, checkout, or CMS features.

Upload security preserves magic-byte verification (JPEG/PNG/WebP only), SVG/HTML script upload rejection, size limits (`MAX_FILE_SIZE`), and `X-Content-Type-Options: nosniff`.

---

## 10. Environment Variables & Secrets Reference

### Public Worker Vars (`wrangler.jsonc` -> `"vars"`)
| Variable | Default | Purpose |
|---|---|---|
| `ENVIRONMENT` | `"production"` | Enforces strict CORS in production |
| `FRONTEND_URL` | `""` | Optional comma-separated allowed external `https://` origins (same-origin works automatically) |
| `JWT_EXPIRES_IN` | `"7d"` | JWT lifetime |
| `MAX_FILE_SIZE` | `"10485760"` | Max upload size in bytes (`10 MB`) |

### Cloudflare Worker Secrets (`npx wrangler secret put <NAME>`)
| Secret | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | Yes | Signs & verifies HS256 JWTs (`>= 32` chars) |
| `ADMIN_EMAIL` | Yes (until 1st admin exists) | Initial admin bootstrap email + contact alert recipient |
| `ADMIN_PASSWORD` | Yes (until 1st admin exists) | Initial admin bootstrap password (`>= 8` chars) |
| `RAZORPAY_KEY_ID` | Optional (for online payments) | Razorpay Key ID (`rzp_test_*` or `rzp_live_*`) |
| `RAZORPAY_KEY_SECRET` | Optional (for online payments) | Razorpay Secret used strictly server-side for order creation & HMAC-SHA256 verification |
| `RESEND_API_KEY` | Optional (for transactional email) | Resend HTTP API key |
| `EMAIL_FROM` | Optional | Verified sender identity, e.g. `CONVOC <orders@yourdomain.com>` |

---

## 11. Admin Bootstrap Instructions

No default administrator account or hardcoded password exists in source code or D1 migrations:

1. Configure `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` as Cloudflare Worker Secrets (production) or `.dev.vars` (local).
2. Navigate to `/admin` (or `/admin.html`) and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
3. Only when the `users` table contains **zero** `admin` rows does login hash `ADMIN_PASSWORD` with PBKDF2-SHA256 and create the first admin account.
4. Once an administrator exists, bootstrap no longer runs, preventing silent password resets or privilege escalation.

---

## 12. Testing Instructions

Run syntax checks and the automated API, security, and D1 migration suite:

```bash
npm test
```

Check individual JS syntax across Worker & Frontend:

```bash
for f in frontend/*.js worker/*.js worker/**/*.js tests/run-tests.js; do node --check "$f"; done
```

---

## 13. GitHub Push Instructions

```bash
git status                              # Confirm NO .env, .dev.vars, *.db, .wrangler, or node_modules
git push -u origin main
```

---

## 14. Cloudflare Production Deployment

Production Worker `convoc-platform` is bound to Cloudflare D1 (`convoc-db`, ID `ef44414d-a3f8-4145-b13c-8df9900c220b`) and serves at `https://convoc-platform.sauravportfolio.workers.dev`.

1. Authenticate Wrangler once (`npx wrangler login` or set `CLOUDFLARE_API_TOKEN`).
2. Provision D1 (`convoc-db`) & R2 (`convoc-media` after enabling R2 in Cloudflare Dashboard), verify `database_id` in `wrangler.jsonc`, and apply remote migrations (`npm run db:migrate:remote`).
3. Configure Worker Secrets (`JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`).
4. Deploy Worker + Static Assets:

```bash
npm run deploy
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) for full details and smoke-test checklists.

---

## 15. Automatic GitHub-to-Cloudflare Deployment Workflow

Cloudflare Workers Builds is connected to `https://github.com/24f3001092/convoc` (`main` branch):

1. Every push to `main` automatically starts a Cloudflare Workers Build.
2. Build command runs `npm test` (validating JS syntax, SQLite D1 migrations, and Worker API/security tests).
3. Deploy command runs `npx wrangler deploy` using `wrangler.jsonc`.
4. Run `npm run db:migrate:remote` deliberately when adding incremental migrations (`migrations/0003_*.sql`) rather than running destructive/dev seeds on build.

---

## 16. Troubleshooting

- **`503` on `/api/auth/login` or Setup Banner on `/admin`**: Ensure `JWT_SECRET` (>= 16 chars, ideally 64-char hex) and `ADMIN_EMAIL` / `ADMIN_PASSWORD` are configured in `.dev.vars` (local) or Worker Secrets (production).
- **Empty catalog or `SQLITE_ERROR` on Worker**: Run `npm run db:migrate:local` (local) or `npx wrangler d1 migrations apply convoc-db --remote` (production) and verify `wrangler.jsonc` `database_id` matches `convoc-db`.
- **`/uploads/*` returns 404 or upload fails**: Confirm `convoc-media` R2 bucket exists and is bound as `MEDIA_BUCKET`.

---

## 17. Security Notes & Secret Rotation

- **Never commit** `.env`, `.dev.vars`, `*.db`, `node_modules/`, or real API keys to Git.
- If a legacy archive (`backend/.env`) ever held plaintext credentials, **rotate `JWT_SECRET`, email credentials (`RESEND_API_KEY`), and Razorpay secrets** immediately before accepting live traffic.
- For production DDoS and brute-force defense, pair the Worker's rate limiter (`worker/lib/rateLimit.js`) with **Cloudflare WAF Rate Limiting Rules** in the Cloudflare dashboard.
- Never trust frontend prices, discount amounts, or payment status; all totals and Razorpay signatures are verified server-side.
