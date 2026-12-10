-- =============================================
-- CONVOC D1 Migration 0002: Default Catalog & CMS Settings
-- Note: Admin user is NOT hardcoded here. It is securely
-- bootstrapped from Worker Secrets (ADMIN_EMAIL / ADMIN_PASSWORD)
-- on first admin login or via /api/auth/bootstrap-admin.
-- =============================================

INSERT OR IGNORE INTO categories (name, slug, description, sort_order) VALUES
  ('Collared T-Shirts', 'collared-tshirts', 'Premium pique polo collared t-shirts engineered for executive comfort', 1),
  ('Round Neck T-Shirts', 'round-neck', 'Ring-spun cotton and performance crew necks for modern teams', 2),
  ('Hoodies', 'hoodies', 'Heavyweight fleece and varsity zip hoodies for corporate gifting', 3),
  ('Jackets', 'jackets', 'All-weather corporate outerwear and insulated shells', 4),
  ('Polos', 'polos', 'Signature tailored polos for hospitality, tech, and enterprise teams', 5);

INSERT OR IGNORE INTO print_options (name, slug, description, price_per_unit, max_colors, is_active) VALUES
  ('Screen Print', 'screen-print', 'Crisp Pantone-matched ink printing ideal for bold chest and back artwork', 80, 6, 1),
  ('DTF Print', 'dtf-print', 'Full-colour high-definition direct-to-film transfers with soft hand-feel', 120, NULL, 1),
  ('Embroidery', 'embroidery', 'High-density multi-thread stitched branding for executive longevity', 150, 12, 1);

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-exec-polo-pro', 'Executive Polo Pro', 'executive-polo-pro', c.id,
       'Tailored 220 GSM combed pique cotton polo featuring double-needle felled seams, anti-curl rib-knit collar, and a refined 3-button placket.',
       '100% Combed Pique Cotton', 220, 'Machine wash cold at 30°C. Do not bleach. Tumble dry low. Steam or iron inside out.', 599, 899, 25, 1000, 1, 1, 1
FROM categories c WHERE c.slug = 'collared-tshirts';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-classic-round-neck', 'Classic Round Neck', 'classic-round-neck', c.id,
       'Breathable 180 GSM bio-washed ring-spun cotton crew neck with reinforced shoulder tape for everyday team uniforms and onboarding kits.',
       '100% Bio-Washed Ring-Spun Cotton', 180, 'Machine wash cold at 30°C. Line dry in shade. Do not iron directly on print.', 349, 499, 25, 1000, 1, 1, 1
FROM categories c WHERE c.slug = 'round-neck';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-corporate-hoodie', 'Corporate Hoodie', 'corporate-hoodie', c.id,
       'Structured 320 GSM brushed cotton-poly fleece hoodie with double-lined hood, kangaroo pocket, and heavy-gauge ribbed cuffs.',
       '80% Cotton 20% Polyester Fleece', 320, 'Gentle machine wash cold inside out. Lay flat to dry. Do not dry clean.', 1299, 1699, 25, 1000, 1, 1, 1
FROM categories c WHERE c.slug = 'hoodies';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-premium-polo-elite', 'Premium Polo Elite', 'premium-polo-elite', c.id,
       'Performance-grade 240 GSM pique polo engineered with moisture-wicking micro-channels and concealed placket hardware.',
       '100% Performance Pique', 240, 'Machine wash cold. Quick-dry finish; avoid fabric softeners.', 749, NULL, 25, 1000, 1, 0, 1
FROM categories c WHERE c.slug = 'collared-tshirts';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-tech-dry-fit-tee', 'Tech Dry-Fit Tee', 'tech-dry-fit-tee', c.id,
       'Featherweight 160 GSM technical micro-mesh tee designed for marathons, offsites, and active field teams.',
       '100% Micro-Mesh Polyester', 160, 'Machine wash cold. Hang dry. Do not iron.', 449, 599, 25, 1000, 1, 1, 1
FROM categories c WHERE c.slug = 'round-neck';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-winter-jacket-pro', 'Winter Jacket Pro', 'winter-jacket-pro', c.id,
       'Weather-resistant corporate shell jacket with soft micro-fleece lining, storm-flap zip closure, and internal chest pocket.',
       'Water-Resistant Polyester Shell, Fleece Lining', 400, 'Spot clean or gentle cold wash. Line dry only.', 1799, 2499, 25, 1000, 1, 0, 1
FROM categories c WHERE c.slug = 'jackets';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-pique-polo-signature', 'Pique Polo Signature', 'pique-polo-signature', c.id,
       '220 GSM heritage pique polo with tonal embroidered collar tipping, reinforced side vents, and tailored silhouette.',
       '100% Pique Cotton', 220, 'Machine wash cold at 30°C. Warm iron on reverse.', 649, NULL, 25, 1000, 1, 0, 1
FROM categories c WHERE c.slug = 'polos';

INSERT OR IGNORE INTO products (uuid, name, slug, category_id, description, fabric, gsm, care_instructions, base_price, sale_price, moq, stock, is_active, is_featured, has_custom_print)
SELECT 'prod-varsity-zip-hoodie', 'Varsity Zip Hoodie', 'varsity-zip-hoodie', c.id,
       'Full-zip 300 GSM loopback fleece jacket with contrast trim and antique brass zipper for premium team merchandise.',
       '80% Cotton 20% Polyester Loopback', 300, 'Machine wash cold with zip closed. Do not bleach.', 1499, 1999, 25, 1000, 1, 0, 1
FROM categories c WHERE c.slug = 'hoodies';

-- Bulk pricing tiers for every product
INSERT OR IGNORE INTO bulk_pricing (product_id, min_qty, max_qty, price, label)
SELECT id, 25, 49, base_price, '25-49 units' FROM products
WHERE id NOT IN (SELECT DISTINCT product_id FROM bulk_pricing WHERE min_qty = 25);

INSERT OR IGNORE INTO bulk_pricing (product_id, min_qty, max_qty, price, label)
SELECT id, 50, 99, ROUND(base_price * 0.84), '50-99 units' FROM products
WHERE id NOT IN (SELECT DISTINCT product_id FROM bulk_pricing WHERE min_qty = 50);

INSERT OR IGNORE INTO bulk_pricing (product_id, min_qty, max_qty, price, label)
SELECT id, 100, 499, ROUND(base_price * 0.72), '100-499 units' FROM products
WHERE id NOT IN (SELECT DISTINCT product_id FROM bulk_pricing WHERE min_qty = 100);

INSERT OR IGNORE INTO bulk_pricing (product_id, min_qty, max_qty, price, label)
SELECT id, 500, NULL, ROUND(base_price * 0.61), '500+ units' FROM products
WHERE id NOT IN (SELECT DISTINCT product_id FROM bulk_pricing WHERE min_qty = 500);

-- Product variants (8 signature corporate colours x 7 sizes)
WITH colors(color_name, color_hex) AS (
  VALUES
    ('Navy Blue', '#1a1a2e'),
    ('Forest Green', '#2d5a27'),
    ('Deep Red', '#8b1a1a'),
    ('Gold', '#c8903a'),
    ('Royal Blue', '#1a3a5c'),
    ('Off White', '#ede7d4'),
    ('Charcoal', '#555555'),
    ('Midnight Purple', '#2c1a3c')
),
sizes(size) AS (
  VALUES ('XS'),('S'),('M'),('L'),('XL'),('XXL'),('3XL')
)
INSERT OR IGNORE INTO product_variants (product_id, color_name, color_hex, size, stock, sku)
SELECT p.id, c.color_name, c.color_hex, s.size, 500,
       UPPER(p.slug || '-' || REPLACE(LOWER(c.color_name), ' ', '-') || '-' || s.size)
FROM products p
CROSS JOIN colors c
CROSS JOIN sizes s;

-- Default coupons
INSERT OR IGNORE INTO coupons (code, type, value, min_order, is_active) VALUES
  ('WELCOME10', 'percent', 10, 1000, 1),
  ('BULK20', 'percent', 20, 5000, 1),
  ('FLAT500', 'flat', 500, 3000, 1),
  ('FREESHIP', 'free_ship', 0, 500, 1),
  ('CONVOC15', 'percent', 15, 2000, 1);

-- Editable Website & Business Settings (all configurable in Admin Dashboard)
INSERT OR IGNORE INTO settings (key, value, type) VALUES
  ('site_name', 'CONVOC', 'string'),
  ('site_tagline', 'Premium Corporate Apparel', 'string'),
  ('site_logo_url', '', 'string'),
  ('announcement_enabled', 'true', 'boolean'),
  ('announcement_text', 'Complimentary logo digitisation on bulk orders of 100+ units · Pan-India GST Invoicing', 'string'),
  ('announcement_link', '#corporate', 'string'),
  ('hero_eyebrow', 'Corporate Tailoring & Merchandise', 'string'),
  ('hero_heading', 'Elevate Your Identity. Wear Your Brand.', 'string'),
  ('hero_description', 'Premium corporate apparel, custom branding and bulk clothing solutions designed for teams and businesses.', 'string'),
  ('hero_image_url', '/assets/hero-corporate.jpg', 'string'),
  ('hero_cta_primary_text', 'Explore Collection', 'string'),
  ('hero_cta_secondary_text', 'Request Bulk Quote', 'string'),
  ('offer_eyebrow', 'Exclusively Engineered by CONVOC', 'string'),
  ('offer_heading', 'Made for Teams. Designed for Your Brand.', 'string'),
  ('offer_description', 'Custom embroidery, DTF & Pantone screen printing with tiered bulk pricing starting from 25 units and full GST invoicing.', 'string'),
  ('offer_image_url', '/assets/offer-branding.jpg', 'string'),
  ('offer_cta_primary_text', 'Explore Customization', 'string'),
  ('offer_cta_secondary_text', 'Request a Quote', 'string'),
  ('seo_title', 'CONVOC — Premium Corporate Apparel & Custom Teamwear', 'string'),
  ('seo_description', 'India''s corporate apparel platform for custom polos, t-shirts, hoodies and jackets. Bulk tier pricing from 25 units, live 3D studio, and GST invoicing.', 'string'),
  ('site_email', 'hello@convoc.in', 'string'),
  ('corporate_email', 'corporate@convoc.in', 'string'),
  ('site_phone', '+91 98765 43210', 'string'),
  ('whatsapp_number', '919876543210', 'string'),
  ('factory_address', '45 Kattoor Road, Tiruppur, Tamil Nadu 641604, India', 'string'),
  ('working_hours', 'Mon–Sat · 9:00 AM – 7:00 PM IST', 'string'),
  ('gst_number', '33AAACC1234A1Z5', 'string'),
  ('gst_percent', '5', 'number'),
  ('min_order_qty', '25', 'number'),
  ('free_shipping_above', '100', 'number'),
  ('standard_shipping_charge', '150', 'number'),
  ('express_charge', '500', 'number'),
  ('currency', 'INR', 'string'),
  ('social_instagram', '', 'string'),
  ('social_linkedin', '', 'string'),
  ('social_facebook', '', 'string'),
  ('social_twitter', '', 'string'),
  ('social_youtube', '', 'string'),
  ('footer_about', 'Premium corporate apparel, custom branding, and tiered bulk fulfilment crafted in Tiruppur for modern organisations.', 'string'),
  ('footer_copyright', '© 2026 CONVOC Clothing Pvt. Ltd. · Made in India', 'string');
