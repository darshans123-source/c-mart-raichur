# C Mart Raichur — Ordering Website

Blinkit/Flipkart-style single-store ordering website for **C Mart, Raichur** (Shop Smart Save More), built as one self-contained `index.html` — no build step, no dependencies. All product photos, the shop logo and the UPI QR are embedded in the file.

**Live site: https://www.cmartonline.in** (custom domain; https://c-mart-raichur.vercel.app also works, canonical/OG/JSON-LD point to cmartonline.in)

## Deploy on Vercel

1. Import this GitHub repo in Vercel (framework preset: **Other**).
2. No build command, no output directory change — Vercel serves `index.html` directly.
3. Every push to the main branch auto-deploys.

## Supabase database (free)

- Project `c-mart-raichur` — database ONLY for `orders` + `customers` (jsonb `data`), RLS with anon policies. Products live in GitHub code (built-in catalog in `index.html`) — no product database sync, database stays small.
- Client uses the anon/public key only (safe with RLS); never put the service_role key or DB password in code/chat.
- Syncs: customer name + phone only (no address/GPS in customers table), every order + payment/status updates. Admin product add/edit/hide/delete stays device-local + Export/Import JSON; permanent product changes go in GitHub code.
- Stays on-device: cart, wishlist, Admin PIN, categories/settings edits (Export/Import JSON moves those).
- Offline/database-down fallback: localStorage keeps working; WhatsApp order flow unchanged.

## Features

- Mobile-first storefront matching the approved preview: glass deep-green/gold header with wide logo, SVG icons (no emoji), category strip + grid, 3 moving offer banners, Deals of the day, Best sellers, per-category rails, trust strip
- Categories (serial order): Personal Care, Baby Care, Perfumes, Fashion, Grocery, Toys, Electronics, Smart Gadgets, Home Appliances (Small), Watches, Footwear, Sunglasses, Sports & Fitness, Food & Health, Pet Store, Furnishing, Auto Accessories, Appliances, Home Decor. Empty categories show "Products coming soon"; products live in GitHub code, Supabase stores orders + customers only.
- Listing with category chips, sort (Popular / price / discount), Offers-only + In-stock filters, working Wishlist
- Product page: offers box, Raichur pincode delivery check (584xxx), quantity, similar products, sticky Add to Cart / Buy Now
- Product pages with offers, quantity, Add to Cart / Buy Now, similar products
- Cart with bill details, free-delivery progress (₹99 fee below ₹999, FREE at ₹999+, minimum order ₹99)
- **₹1 Test Product** (search "test", Grocery & Staples) for payment testing: test-only cart has FREE delivery and no minimum order (total ₹1 × qty); mixed carts use normal fee rules
- **PhonePe Payment Gateway only (Standard Checkout v2)** — checkout button **Pay with PhonePe** redirects to PhonePe; amount calculated on the server in paise; after redirect the result is confirmed via the Order Status API (amount checked) + SHA-verified webhook; COMPLETED fulfils once and alerts the shop (ntfy/CallMeBot), FAILED keeps the cart for retry, PENDING keeps checking. No other gateway, no UPI QR/link, no Cash on Delivery. See PhonePe section below.
- Orders saved to the **free Supabase database** (orders table) + on the customer's phone (localStorage backup) with order code + My Orders lookup (phone + code); Admin Orders loads database orders merged with this device, status changes sync back
- **Customer login through mobile number** (header Login / bottom Profile): name + 10-digit mobile, no OTP/password; session saved on device (`cmart_customer`), checkout auto-fills name/phone/address, My Orders shows that number's orders, logout in Profile; customer name + phone only sync to Supabase customers table (address/GPS stay in order record + device) via `window.CMART_DB.saveCustomer/saveOrder` (anon public key + RLS, graceful offline fallback to localStorage)
- **GPS location with permission** ("Use my location" in header delivery area, checkout and login/profile): browser permission prompt, reverse-geocoded area/city/pincode auto-fill, saved on device + in the order record, Google Maps link included in the WhatsApp order; within ~15 km of Raichur shows delivery available, outside warns to call the store (manual address always works; location used only for delivery)
- Order confirmation shows PhonePe payment result (successful / failed / pending) with order code
- C MART Assistant (rule-based, answers only from the catalog): product prices in English / Roman Kannada / Hindi, offers, delivery, timings, budget grocery lists
- STORE OPEN/CLOSED auto by shop hours (10 am–9:30 pm IST, editable in Admin Settings)
- **Full Admin** — separate link **https://www.cmartonline.in/admin** (also footer → Admin login; 6–8 digit PIN set on first visit, PIN required every unlock):
  - Dashboard: today's orders, live/hidden products, categories, low stock
  - Products: search, add new product (photo upload auto-resized, or pick an existing photo), edit name/category/price/MRP/unit/stock/description/best-seller, hide/show, delete
  - Categories: add, rename, hide/show (hiding a category hides its products)
  - Orders: database + same-device orders merged, status Placed/Confirmed/Packed/Out for delivery/Delivered/Cancelled, "WhatsApp customer" confirm-message button per order
  - Settings: shop phone, WhatsApp number, UPI ID, delivery fee, free-delivery threshold, minimum order, delivery timing text, shop open/close hours — applied across storefront, cart, checkout, assistant and WhatsApp links
  - Catalog backup: export/import Admin edits as JSON, reset to original catalog
  - Admin edits save in that device's localStorage until a database (Supabase) is connected — export/import moves them between phones
- Admin **Customers** (footer → Admin login → PIN → Customers): users who login with phone number appear automatically from Supabase `customers` merged with this device — name + phone (only fields stored per customer), address/GPS from latest order if present, last login/updated, order count/history per phone, search by name/phone/area, WhatsApp/Call buttons. Privacy note in Admin: shop delivery/service use only.
- Admin **New Order Alert**: while Admin is open/unlocked, the site checks Supabase orders every 15 seconds; a new order shows a big **NEW ORDER!** popup (amount, items, name, phone, address, payment method) with View Order / WhatsApp Customer / Dismiss, a loud repeating warning sound (max ~30s, stops on dismiss), vibration on supported phones, and a red NEW badge count on the Orders tab. Browser sound needs one first tap: tap **Enable order sound (test)** once after opening Admin; Sound ON/OFF toggle in Admin. Seen order codes are remembered on that device so old orders do not alert again.
- Admin **Payments** (Admin → UPI Payments tab): orders show PhonePe payment status (Paid via PhonePe / Payment pending / Payment failed) synced from the server verification
- Full SEO + GEO (2026-12-24): keyword title/description (C Mart, cmart, cmartonline.in, online shopping/grocery/supermarket/kirana/general store Raichur, all 19 categories, product types, Kannada script + transliteration), geo meta (IN-KA, Raichur 16.2076,77.3463 area-level), hreflang en-in/kn-in, OG/Twitter, canonical www.cmartonline.in, JSON-LD @graph (Store/LocalBusiness/GroceryStore with geo, hours 10:00–21:30, telephone, areaServed Raichur, departments; WebSite+SearchAction `?q=`; WebPage; BreadcrumbList; category ItemList; FAQPage), visible keyword content + FAQ section on home, `robots.txt` + `sitemap.xml`. Indexing/ranking is Google's decision — submit sitemap in Google Search Console for cmartonline.in as next step.

## Shop details

- Phone / WhatsApp: 7676523515
- Hours: 10 am–9:30 pm (all days)
- Delivery: Raichur city limits, 11 am–7 pm
- Cancellation after delivery: ₹99 deducted, balance refunded in 2 working days

## Updating products

**Fast GitHub-live workflow (product add/update + image):** Admin (footer → Admin login → PIN → Add Product / Edit) → fill name, price, MRP, category, unit, description + photo → tap **Send for GitHub Live** → WhatsApp opens to Darshan 63621 53234 with all product details → attach the product image separately in that WhatsApp chat → Astra/Darshan adds/updates it in GitHub code (`DATA` JSON in `index.html`, photos as base64 data URIs) and pushes → Vercel redeploys → product page + image live for all customers fast. Saving in Admin alone is instant preview on that device only (Export/Import JSON moves edits between phones); products stay out of Supabase — database only orders + customers.

---

Designed by Darshan — AI Developer · Contact 63621 53234

Ultra-smooth scrolling: momentum rails with proximity snap, GPU sticky glass header/bottom nav, lighter backdrop blur for less repaint jank, independent category sidebar scroll, reduced-motion respected.

Payment flow: Pay with PhonePe → PhonePe Standard Checkout → return to site → server confirms via Order Status API + webhook → order confirmed only on COMPLETED with matching amount.

## Free automatic order message (CallMeBot + ntfy)

On PhonePe COMPLETED (verified server-side, exactly once), the shop gets the order alert automatically
(Vercel serverless function). If a free channel is configured, the order reaches
the shop automatically, and WhatsApp also opens direct with the order message.
If nothing is configured, the normal WhatsApp open flow works unchanged.
**Keys live only in Vercel environment variables — never in code or chat.**

### Option A — CallMeBot free WhatsApp (owner number)
1. On callmebot.com open the WhatsApp API page and note the current bot number
   (slots are limited; if the number is hidden/full, wait and retry later).
2. Owner (7676523515) saves that bot number in contacts and sends it on WhatsApp:
   `I allow callmebot to send me messages`
3. The bot replies with an **APIKEY**. Do not share it in chat/code.
4. Vercel → project c-mart-raichur → Settings → Environment Variables:
   add `CALLMEBOT_APIKEY` = that key (Production), optionally
   `OWNER_WHATSAPP` = `917676523515`. Redeploy.

### Option B — ntfy free push notification (backup)
1. Pick a long random topic name (it acts like a password), e.g. `cmart-orders-<random>`.
2. Owner installs the free **ntfy** app (Play Store) and subscribes to that topic.
3. Vercel env: add `NTFY_TOPIC` = the topic. Redeploy.

Both can be on together. Test: place a small order, pay, tap Payment Done —
confirmation shows "order sent to the shop automatically".

## Security notes
- No secrets in repo: CallMeBot/ntfy keys only in Vercel env. Supabase anon key in page is public by design (RLS); service_role key must never be in code/chat.
- Admin PIN is stored only as a salted SHA-256 hash on the device, with 5-try lockout. It is a device lock, not server auth.
- /api/notify: same-origin only, rate-limited, JSON payload validated, no CORS.
- Security headers + CSP in vercel.json; /admin is noindex.
- Database hardening pending: move orders/customers reads behind a server API with secret key in Vercel env, then tighten Supabase RLS so anon cannot read orders/customers.

## PhonePe Payment Gateway (Standard Checkout v2) — ONLY gateway

Adapted to this site's real stack: static `index.html` frontend + Vercel
serverless Node functions as the backend (no React/Express rewrite needed;
same security model — secrets and amount calculation stay on the server).
Checked against the official PhonePe docs (developer.phonepe.com,
Standard Checkout website integration): OAuth token, `POST /checkout/v2/pay`,
`GET /checkout/v2/order/{merchantOrderId}/status`, SHA256 webhook auth.

### Folder structure (payment files)
```
index.html                  checkout button + PhonePe return handling
api/phonepe-create.js       POST: server amount (paise) -> create payment -> redirectUrl
api/phonepe-status.js       GET: Order Status API verify (state + amount)
api/phonepe-webhook.js      POST: SHA256(username:password) verify, idempotent fulfil
api/_phonepe.js             OAuth token cache, catalog pricing, order state, shop alert
api/_catalog.json           server price list generated from the built-in catalog
.env.example                env names only, no secrets
```

### How it works
1. Customer taps **Pay with PhonePe**. Browser sends only product
   ids/variants/quantities + delivery details to `/api/phonepe-create`.
2. Server prices the cart from `api/_catalog.json` merged with Admin
   product overrides in Supabase (browser prices are never trusted),
   applies delivery/minimum/test rules, converts total to **paise**,
   saves the order as Payment pending, gets/caches the OAuth token
   (reused until `expires_at`, refreshed on 401), creates the payment
   with a unique `merchantOrderId` and redirects the customer to PhonePe.
3. PhonePe redirects back to `/?payment=phonepe&order=<id>`. The site
   polls `/api/phonepe-status`, which calls the Order Status API and
   checks the returned amount equals the server amount.
   COMPLETED = paid + order confirmed + cart cleared; FAILED = not
   confirmed, cart kept for retry; PENDING = keep checking.
4. Webhook `checkout.order.completed/failed` is verified with
   `Authorization: SHA256(username:password)` (constant-time compare),
   cross-checked with the Status API, and fulfilment is claimed
   atomically in Supabase (`fulfilledAt` still null) so the same order
   can never be fulfilled or alerted twice.
5. Sandbox by default. Production = env change only (below).

### Setup commands / steps
No packages to install (Node built-ins + fetch only). In Vercel →
project **c-mart-raichur** → Settings → Environment Variables, add
(Production + Preview), then redeploy:
```
PHONEPE_CLIENT_ID=<from PhonePe Business Dashboard → Developer Settings>
PHONEPE_CLIENT_SECRET=<same place, never in code/chat>
PHONEPE_CLIENT_VERSION=<same place>
PHONEPE_ENV=sandbox
PHONEPE_WEBHOOK_USERNAME=<you choose; same in dashboard webhook>
PHONEPE_WEBHOOK_PASSWORD=<you choose; same in dashboard webhook>
```
PhonePe Business Dashboard → Developer Settings → Webhook: add
`https://www.cmartonline.in/api/phonepe-webhook`, auth type **SHA**,
same username/password, events `checkout.order.completed` and
`checkout.order.failed`.
Go live: replace the three client values with production credentials,
set `PHONEPE_ENV=production`, update the production webhook, redeploy.

### Test steps (sandbox)
1. Set sandbox env values above, redeploy, open https://www.cmartonline.in
2. Search `test`, add the ₹1 Test Product, login, checkout,
   tap **Pay with PhonePe** → PhonePe sandbox checkout opens (₹1.00).
3. Pay with PhonePe's sandbox test instrument → return to site →
   "Payment successful" + order code; Admin → Orders shows
   **Paid via PhonePe**; shop alert (ntfy/CallMeBot) arrives once.
4. Repeat and cancel/fail on PhonePe → "Payment failed", cart kept.
5. Webhook retry/duplicate delivery → still one fulfilment, one alert.
Without the env credentials the button honestly shows
"PhonePe payment is not set up yet" and no other gateway is offered.
