# C Mart Raichur — Ordering Website

Blinkit/Flipkart-style single-store ordering website for **C Mart, Raichur** (Shop Smart Save More), built as one self-contained `index.html` — no build step, no dependencies. All product photos, the shop logo and the UPI QR are embedded in the file.

## Deploy on Vercel

1. Import this GitHub repo in Vercel (framework preset: **Other**).
2. No build command, no output directory change — Vercel serves `index.html` directly.
3. Every push to the main branch auto-deploys.

## Features

- Mobile-first storefront matching the approved preview: glass deep-green/gold header with wide logo, SVG icons (no emoji), category strip + grid, 3 moving offer banners, Deals of the day, Best sellers, per-category rails, trust strip
- Listing with category chips, sort (Popular / price / discount), Offers-only + In-stock filters, working Wishlist
- Product page: offers box, Raichur pincode delivery check (584xxx), quantity, similar products, sticky Add to Cart / Buy Now
- Product pages with offers, quantity, Add to Cart / Buy Now, similar products
- Cart with bill details, free-delivery progress (₹99 fee below ₹999, FREE at ₹999+, minimum order ₹99)
- **Prepaid UPI checkout only** — dynamic QR with total amount auto-filled, UPI ID copy; payment FIRST: one tap "Pay ₹X" saves the order (Payment pending) and opens the UPI app with the exact total; when the customer returns to the site after payment, WhatsApp opens direct to the shop with the full order automatically (big "Payment done → Send order on WhatsApp" fallback button for QR-scan/popup-blocked; no UTR entry; customer taps Send in WhatsApp; shop verifies payment in bank — website cannot detect UPI success without a gateway); ordering is blocked while the store is closed
- Orders saved on the customer's phone (localStorage) with order code + My Orders lookup (phone + code)
- **Customer login through mobile number** (header Login / bottom Profile): name + 10-digit mobile, no OTP/password; session saved on device (`cmart_customer`), checkout auto-fills name/phone/address, My Orders shows that number's orders, logout in Profile; `window.CMART_DB.saveCustomer/saveOrder` hooks ready for Supabase sync
- **GPS location with permission** ("Use my location" in header delivery area, checkout and login/profile): browser permission prompt, reverse-geocoded area/city/pincode auto-fill, saved with customer profile, Google Maps link included in the WhatsApp order; within ~15 km of Raichur shows delivery available, outside warns to call the store (manual address always works; location used only for delivery)
- Fallback WhatsApp/UPI buttons on order confirmation if either app did not open automatically (shop WhatsApp 7676523515)
- C MART Assistant (rule-based, answers only from the catalog): product prices in English / Roman Kannada / Hindi, offers, delivery, timings, budget grocery lists
- STORE OPEN/CLOSED auto by shop hours (10 am–9:30 pm IST, editable in Admin Settings)
- **Full Admin** (footer → Admin login, 6–8 digit PIN set on first visit):
  - Dashboard: today's orders, live/hidden products, categories, low stock
  - Products: search, add new product (photo upload auto-resized, or pick an existing photo), edit name/category/price/MRP/unit/stock/description/best-seller, hide/show, delete
  - Categories: add, rename, hide/show (hiding a category hides its products)
  - Orders: same-device orders, status Placed/Confirmed/Packed/Out for delivery/Delivered/Cancelled, "WhatsApp customer" confirm-message button per order
  - Settings: shop phone, WhatsApp number, UPI ID, delivery fee, free-delivery threshold, minimum order, delivery timing text, shop open/close hours — applied across storefront, cart, checkout, assistant and WhatsApp links
  - Catalog backup: export/import Admin edits as JSON, reset to original catalog
  - Admin edits save in that device's localStorage until a database (Supabase) is connected — export/import moves them between phones
- SEO meta + LocalBusiness structured data

## Shop details

- Phone / WhatsApp: 7676523515
- Hours: 10 am–9:30 pm (all days)
- Delivery: Raichur city limits, 11 am–7 pm
- Cancellation after delivery: ₹99 deducted, balance refunded in 2 working days

## Updating products

Use the in-site Admin (footer → Admin login) to add/edit products, categories and settings — edits apply immediately on that device and can be exported/imported as JSON. The original catalog lives in the `DATA` JSON near the top of the `<script>` in `index.html`; editing it and pushing redeploys via Vercel. Product photos are base64 data URIs.

---

Designed by Darshan — AI Developer · Contact 63621 53234

Ultra-smooth scrolling: momentum rails with proximity snap, GPU sticky glass header/bottom nav, lighter backdrop blur for less repaint jank, independent category sidebar scroll, reduced-motion respected.

Payment verification: after Pay (UPI app) or QR scan, customer taps the big green "✓ Payment Done — Send on WhatsApp" button (also under the checkout QR); order + GPS Maps link go to owner WhatsApp, status "Payment to verify" (shop verifies in bank, no UTR).
