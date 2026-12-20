# C Mart Raichur — Ordering Website

Blinkit/Flipkart-style single-store ordering website for **C Mart, Raichur** (Shop Smart Save More), built as one self-contained `index.html` — no build step, no dependencies. All product photos, the shop logo and the UPI QR are embedded in the file.

## Deploy on Vercel

1. Import this GitHub repo in Vercel (framework preset: **Other**).
2. No build command, no output directory change — Vercel serves `index.html` directly.
3. Every push to the main branch auto-deploys.

## Features

- Mobile-first storefront: moving offer banner, category strip, Deals of the day, per-category rails, search, sort chips
- Product pages with offers, quantity, Add to Cart / Buy Now, similar products
- Cart with bill details, free-delivery progress (₹99 fee below ₹999, FREE at ₹999+, minimum order ₹99)
- **Prepaid UPI checkout only** — Canara Bank QR + UPI ID with copy button, UTR entry required
- Orders saved on the customer's phone (localStorage) with order code + My Orders lookup (phone + code)
- **"WhatsApp la order kalsi"** button on order confirmation — sends the full order to the shop WhatsApp (7676523515)
- C MART Assistant (rule-based, answers only from the catalog): product prices in English / Roman Kannada / Hindi, offers, delivery, timings, budget grocery lists
- STORE OPEN/CLOSED auto by shop hours (10 am–9 pm, Sunday 10 am–8 pm IST)
- Admin-lite (footer → Admin login): set a 6–8 digit PIN on first visit, view orders placed on that device, update order status
- SEO meta + LocalBusiness structured data

## Shop details

- Phone / WhatsApp: 7676523515
- Hours: 10 am–9 pm · Sunday 10 am–8 pm
- Delivery: Raichur city limits, 11 am–7 pm
- Cancellation after delivery: ₹99 deducted, balance refunded in 2 working days

## Updating products

Catalog data lives in the `DATA` JSON near the top of the `<script>` in `index.html` (categories, products, settings). Edit name/price/MRP/stock there and push — Vercel redeploys automatically. Product photos are base64 data URIs in the same JSON.

---

Designed by Darshan — AI Developer · Contact 63621 53234
