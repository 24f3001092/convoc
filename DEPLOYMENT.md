# CONVOC — GitHub & Cloudflare Production Deployment Guide

Follow these 10 steps to push the repository to GitHub and deploy the full-stack application to **Cloudflare Workers (Static Assets + API), D1, and R2** with automatic CI/CD deployments on every push.

---

## 1. Create a GitHub Repository

1. Sign in to GitHub and create a new **public or private** repository named `convoc`.
2. Do **not** initialize it with a conflicting README or `.gitignore`.

## 2. Push the Complete Project

Verify no secrets, `node_modules`, or `.db` files are staged before pushing:

```bash
cd convoc
git init
git add .
git status   # Confirm NO .env, .dev.vars, *.db, or node_modules appear
git commit -m "feat: CONVOC redesigned storefront, admin CMS, and Cloudflare Workers/D1/R2 stack"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/convoc.git
git push -u origin main
```

## 3. Create the Cloudflare D1 Database & R2 Bucket

Install/authenticate Wrangler once from your machine (or via Cloudflare Dashboard):

```bash
npx wrangler login

# Create D1 database
npx wrangler d1 create convoc-db
```

Copy the `database_id` printed by Wrangler and update `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "convoc-db",
    "database_id": "<PASTE_YOUR_REAL_D1_DATABASE_ID>",
    "migrations_dir": "migrations"
  }
]
```

Create the R2 bucket for persistent product photos, logos, avatars, and banners:

```bash
npx wrangler r2 bucket create convoc-media
```

Apply the database schema and default catalog/CMS seed to remote D1:

```bash
npx wrangler d1 migrations apply convoc-db --remote
```

Commit and push the updated `wrangler.jsonc`:

```bash
git add wrangler.jsonc
git commit -m "chore: bind production D1 database_id"
git push
```

## 4. Connect GitHub Repository to Cloudflare

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Workers → Import a repository**.
2. Authorize Cloudflare's GitHub App and select `convoc`.

## 5. Configure Build & Deployment Settings

In the Cloudflare Workers Git integration screen:

- **Project name**: `convoc-platform` (matches `wrangler.jsonc`)
- **Production branch**: `main`
- **Build command**: *(leave blank, or `npx wrangler d1 migrations apply convoc-db --remote` if you run automatic migrations with a scoped API token)*
- **Deploy command**: `npx wrangler deploy`
- **Root directory**: `/` (or the subfolder if placed inside a monorepo)

## 6. Verify D1 and R2 Bindings in Cloudflare Dashboard

Under **Workers & Pages → `convoc-platform` → Settings → Bindings**, confirm:
- **D1 Database**: Variable name `DB` → `convoc-db`
- **R2 Bucket**: Variable name `MEDIA_BUCKET` → `convoc-media`

## 7. Configure Production Environment Variables & Secrets

Never store secrets in `wrangler.jsonc`. Set them securely via Wrangler or **Cloudflare Dashboard → Settings → Variables and Secrets**:

```bash
# Required secrets
npx wrangler secret put JWT_SECRET          # 64-char random hex string
npx wrangler secret put ADMIN_EMAIL         # e.g. admin@convoc.in
npx wrangler secret put ADMIN_PASSWORD      # Strong unique password

# Optional: Razorpay live/test keys
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET

# Optional: Transactional email via Resend HTTP API
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_FROM          # e.g. CONVOC <orders@yourdomain.com>
```

> **Note:** If you only connect `FRONTEND_URL` as a custom domain (e.g. `https://convoc.in`), set `FRONTEND_URL` in Worker Variables to `https://convoc.in`. Same-origin requests work automatically even when `FRONTEND_URL` is empty.

## 8. Deploy the Worker & Frontend

Trigger the deployment from Cloudflare Dashboard or run:

```bash
npx wrangler deploy
```

Wrangler uploads `./frontend` to Cloudflare Workers Static Assets and deploys `worker/index.js` globally.

## 9. Verify the Production Website

After deployment completes, run this verification checklist against your live URL (`https://convoc-platform.<subdomain>.workers.dev` or custom domain):

- [ ] `GET /api/health` returns `status: "OK"`, `database: "connected"`, `r2_media: true`.
- [ ] Homepage loads with announcement bar, hero, categories, featured products, and 3D viewer.
- [ ] Collections page filters by category, colour, size, price, and search.
- [ ] Product Detail page shows bulk pricing tiers, colour/size availability, and Add to Bag.
- [ ] Customer registration, login, saved address creation, wishlist, and logout work.
- [ ] Cart drawer updates quantities, validates coupon codes (`WELCOME10`), and completes checkout.
- [ ] Razorpay Checkout modal opens & verifies signature (if Razorpay keys configured), or Corporate Invoice / COD creates a confirmed order.
- [ ] Order tracking works with Order Number + phone/email.
- [ ] Corporate Quote form creates a quote UUID and is trackable on Track Order page.
- [ ] Contact form and Newsletter subscription succeed and persist in D1.
- [ ] `/admin.html` signs in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, loads analytics, edits products, uploads product images to R2, and updates Hero/Logo/Banners/Testimonials/SEO dynamically on the storefront.
- [ ] `GET /sitemap.xml` and `GET /robots.txt` return valid responses.

## 10. Confirm Automatic Deployment on GitHub Push

1. Make a small commit (e.g., update a comment in `README.md`) and `git push origin main`.
2. Open **Cloudflare Dashboard → Workers & Pages → `convoc-platform` → Deployments** and verify a new build & deployment triggers automatically from your commit hash.

---

## 11. Database Backups & Recovery Strategy (Cloudflare D1 & R2)

1. **D1 Time Travel (Point-in-Time Recovery)**:
   - Cloudflare D1 automatically maintains continuous 30-day (Paid) / 7-day (Free) point-in-time bookmarks.
   - Check available restore points:
     ```bash
     npx wrangler d1 time-travel info convoc-db
     ```
   - Restore to a specific timestamp or bookmark before a bad change:
     ```bash
     npx wrangler d1 time-travel restore convoc-db --timestamp="2026-12-10T09:00:00Z"
     ```
2. **Scheduled Logical SQL Exports**:
   - Export a full SQL snapshot prior to any manual schema change:
     ```bash
     npx wrangler d1 export convoc-db --remote --output=backup-$(date +%F).sql
     ```
3. **Migration Safety Rules**:
   - Always add new schema changes as incremental files (`migrations/0003_*.sql`).
   - Never run `DROP TABLE` or `DELETE` without taking a `d1 export` first.
   - Seed migrations (`0002_seed_defaults.sql`) use `INSERT OR IGNORE` so re-running or applying on existing records preserves live data.
4. **R2 Media Durability**:
   - Product images, logos, avatars, and banners stored in `convoc-media` live outside the Worker bundle and persist across all code deployments and rollbacks.

---

## 12. Secret Rotation Checklist

Because the original `convoc-full.zip` contained a `backend/.env` file with non-default `JWT_SECRET` and `EMAIL_PASS` values:

1. **Rotate `JWT_SECRET`**: Generate a fresh 64-char hex secret (`openssl rand -hex 32`) and set it via `npx wrangler secret put JWT_SECRET`. (Invalidates any previously signed tokens.)
2. **Rotate `EMAIL_PASS` / Email Provider Key**: Revoke the old SMTP app password from the original `.env` and issue a fresh `RESEND_API_KEY` (`npx wrangler secret put RESEND_API_KEY`).
3. **Set Strong `ADMIN_EMAIL` & `ADMIN_PASSWORD`**: Set unique production admin bootstrap credentials via `wrangler secret put` and change the admin password after initial login if needed.
4. **Configure Live Razorpay Secrets**: Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` via `wrangler secret put` (use `rzp_test_*` for staging, `rzp_live_*` for production).
5. **Restrict CORS in Production**: If deploying a separate custom frontend origin, set `FRONTEND_URL` in Worker Variables to your exact `https://` origin.

