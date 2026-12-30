// C Mart Raichur — PhonePe Payment Gateway, Standard Checkout v2 ONLY.
// Adapted to this site's stack: static index.html + Vercel serverless
// functions (no React/Express rewrite). Secrets live ONLY in Vercel env:
//   PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET, PHONEPE_CLIENT_VERSION,
//   PHONEPE_ENV (sandbox|production, default sandbox),
//   PHONEPE_WEBHOOK_USERNAME, PHONEPE_WEBHOOK_PASSWORD,
//   optional SITE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY /
//   SUPABASE_ANON_KEY (falls back to the public anon key already in the page).
// Official docs: developer.phonepe.com/payment-gateway/website-integration/
//   standard-checkout — OAuth token, POST /checkout/v2/pay,
//   GET /checkout/v2/order/{merchantOrderId}/status, SHA256 webhook auth.
"use strict";
const crypto = require("crypto");
const CATALOG = require("./_catalog.json");

const ALLOWED_ORIGINS = [
  "https://www.cmartonline.in",
  "https://cmartonline.in",
  "https://c-mart-raichur.vercel.app",
];
const SB_URL = (process.env.SUPABASE_URL || "https://zujioihuhocukthfumdw.supabase.co").replace(/\/$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY
  || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp1amlvaWh1aG9jdWt0aGZ1bWR3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgxMDU3OTUsImV4cCI6MjExMzY4MTc5NX0.6ixD6goa5hT0eTXg-FGajmmFY-rx-ysdMwTFL5HI3S0";

// Shop rules (mirror index.html defaults; Admin device-local settings do
// not reach the server, so these are the server source of truth).
const RULES = { deliveryFee: 99, freeAbove: 999, minOrder: 99, testProductId: 9999 };

function config() {
  const env = String(process.env.PHONEPE_ENV || "sandbox").toLowerCase() === "production"
    ? "production" : "sandbox";
  return {
    env,
    clientId: process.env.PHONEPE_CLIENT_ID || "",
    clientSecret: process.env.PHONEPE_CLIENT_SECRET || "",
    clientVersion: process.env.PHONEPE_CLIENT_VERSION || "",
    tokenUrl: env === "production"
      ? "https://api.phonepe.com/apis/identity-manager/v1/oauth/token"
      : "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token",
    apiBase: env === "production"
      ? "https://api.phonepe.com/apis/pg"
      : "https://api-preprod.phonepe.com/apis/pg-sandbox",
  };
}
function isConfigured() {
  const c = config();
  return !!(c.clientId && c.clientSecret && c.clientVersion);
}

async function fetchWithTimeout(url, options, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    return await fetch(url, Object.assign({}, options || {}, { signal: ctrl.signal }));
  } finally { clearTimeout(timer); }
}

// ---- OAuth token: fetched on the server, cached, reused until expiry ----
let tokenCache = { value: "", expiresAtMs: 0, env: "" };
let tokenInFlight = null;
async function getToken(force) {
  const c = config();
  if (!isConfigured()) throw new Error("PHONEPE_NOT_CONFIGURED");
  const now = Date.now();
  if (!force && tokenCache.value && tokenCache.env === c.env
      && tokenCache.expiresAtMs - now > 60000) return tokenCache.value;
  if (tokenInFlight && !force) return tokenInFlight;
  tokenInFlight = (async () => {
    const body = new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      client_version: c.clientVersion,
      grant_type: "client_credentials",
    });
    const r = await fetchWithTimeout(c.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.access_token) {
      throw new Error("PHONEPE_TOKEN_FAILED_" + r.status);
    }
    // expires_at is epoch seconds in the v2 response; fall back to 30 min.
    const expMs = data.expires_at
      ? Number(data.expires_at) * (Number(data.expires_at) < 1e12 ? 1000 : 1)
      : now + 30 * 60 * 1000;
    tokenCache = { value: data.access_token, expiresAtMs: expMs, env: c.env };
    return data.access_token;
  })();
  try { return await tokenInFlight; } finally { tokenInFlight = null; }
}

async function phonepeFetch(path, options) {
  const c = config();
  let token = await getToken(false);
  const call = (t) => fetchWithTimeout(c.apiBase + path, Object.assign({}, options, {
    headers: Object.assign({
      "Content-Type": "application/json",
      Authorization: "O-Bearer " + t,
    }, (options && options.headers) || {}),
  }));
  let r = await call(token);
  if (r.status === 401) { // token expired/revoked early: refresh once
    token = await getToken(true);
    r = await call(token);
  }
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

// ---- Supabase orders/products (REST) ----
function sbHeaders(extra) {
  return Object.assign({
    apikey: SB_KEY, Authorization: "Bearer " + SB_KEY,
    "Content-Type": "application/json",
  }, extra || {});
}
async function sbGetOrder(code) {
  const r = await fetchWithTimeout(
    SB_URL + "/rest/v1/orders?id=eq." + encodeURIComponent(code) + "&select=id,phone,data",
    { headers: sbHeaders() });
  if (!r.ok) return null;
  const rows = await r.json().catch(() => []);
  return rows && rows[0] ? rows[0].data : null;
}
async function sbSaveOrder(order) {
  const r = await fetchWithTimeout(SB_URL + "/rest/v1/orders", {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify({ id: order.code, phone: order.phone || null, data: order }),
  });
  return r.ok;
}
// Atomic fulfil claim: PATCH only while fulfilledAt is still null, so two
// webhook/status calls racing can never fulfil (or notify) twice.
async function sbClaimFulfil(order) {
  const url = SB_URL + "/rest/v1/orders?id=eq." + encodeURIComponent(order.code)
    + "&data->>fulfilledAt=is.null";
  const r = await fetchWithTimeout(url, {
    method: "PATCH",
    headers: sbHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify({ phone: order.phone || null, data: order }),
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length === 1;
}
async function sbProductOverrides() {
  try {
    const r = await fetchWithTimeout(
      SB_URL + "/rest/v1/products?select=id,data&limit=1000",
      { headers: sbHeaders() });
    if (!r.ok) return {};
    const rows = await r.json().catch(() => []);
    const out = {};
    (Array.isArray(rows) ? rows : []).forEach((row) => {
      if (row && row.data && row.data.kind !== "category") out[+row.id] = row.data;
    });
    return out;
  } catch (e) { return {}; }
}

// ---- Server-side amount: prices come from the catalog + Admin overrides,
// never from the browser. Returns rupees; caller converts to paise. ----
async function priceCart(items) {
  if (!Array.isArray(items) || !items.length || items.length > 60) {
    throw new Error("Cart is empty");
  }
  const overrides = await sbProductOverrides();
  const byId = {};
  CATALOG.forEach((p) => { byId[p.id] = p; });
  const lines = [];
  for (const it of items) {
    const id = Number(it && it.id);
    const qty = Math.floor(Number(it && it.qty));
    if (!Number.isInteger(id) || !(qty >= 1 && qty <= 20)) {
      throw new Error("Invalid cart item");
    }
    const ov = overrides[id];
    if (ov && ov.deleted) throw new Error("A product in your cart is no longer available");
    const base = byId[id];
    const prod = Object.assign({}, base || {}, (ov && ov.product) || {});
    if (!prod.name || !(Number(prod.price) > 0)) throw new Error("Unknown product in cart");
    if (prod.active === false) throw new Error(prod.name + " is currently unavailable");
    let price = Math.round(Number(prod.price));
    let label = prod.variant || "1 pc";
    const variants = Array.isArray(prod.variants) && prod.variants.length > 1
      ? prod.variants : null;
    if (variants) {
      const wanted = String((it && it.variant) || "").trim();
      const v = variants.find((x) => x.label === wanted)
        || variants.find((x) => x.price === price) || variants[0];
      price = Math.round(Number(v.price));
      label = v.label;
    }
    if (!(price >= 1)) throw new Error("Invalid product price");
    lines.push({ id, name: prod.name, variant: label, price, qty });
  }
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const testOnly = lines.every((l) => l.id === RULES.testProductId);
  if (!testOnly && subtotal < RULES.minOrder) {
    throw new Error("Minimum order is ₹" + RULES.minOrder);
  }
  const normal = subtotal - lines.filter((l) => l.id === RULES.testProductId)
    .reduce((a, l) => a + l.price * l.qty, 0);
  const fee = testOnly ? 0 : (normal >= RULES.freeAbove ? 0 : RULES.deliveryFee);
  return { lines, subtotal, fee, total: subtotal + fee };
}

function newMerchantOrderId() {
  return "CM" + Date.now().toString(36).toUpperCase()
    + crypto.randomBytes(3).toString("hex").toUpperCase();
}

// ---- Shop notification on fulfilment (ntfy / CallMeBot, env keys only).
// This is an order alert, not a payment method; PhonePe is the only gateway.
function orderMessage(order) {
  const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
  const lines = ["✨ C MART — NEW ORDER (PhonePe PAID) ✨",
    "🧾 Order code: " + order.code, "--------------------------", "PRODUCTS:"];
  (order.items || []).forEach((it, i) => lines.push(
    (i + 1) + ". " + it.name + " (" + it.variant + ")\n    "
    + it.qty + " x " + inr(it.price) + " = " + inr(it.price * it.qty)));
  lines.push("--------------------------",
    "Item total: " + inr(order.subtotal),
    "Delivery: " + (order.fee === 0 ? "FREE" : inr(order.fee)),
    "TOTAL PAID (PhonePe): " + inr(order.total), "",
    "👤 Name: " + order.name, "📱 Mobile: " + order.phone,
    "📍 Address: " + order.address + ", " + order.area
      + (order.landmark ? ", near " + order.landmark : "") + " — " + order.pincode);
  if (order.location && order.location.lat && order.location.lng) {
    lines.push("🗺️ Location: https://www.google.com/maps?q="
      + order.location.lat + "," + order.location.lng);
  }
  if (order.note) lines.push("📝 Note: " + order.note);
  return lines.join("\n");
}
async function notifyShop(order) {
  const message = orderMessage(order);
  const jobs = [];
  const topic = process.env.NTFY_TOPIC;
  if (topic && /^[A-Za-z0-9_-]{8,64}$/.test(topic)) {
    jobs.push(fetchWithTimeout("https://ntfy.sh/" + topic, {
      method: "POST",
      headers: { Title: "New C Mart order " + order.code + " · PhonePe paid",
        Priority: "high", Tags: "shopping_cart" },
      body: message,
    }, 8000).catch(() => {}));
  }
  const apiKey = process.env.CALLMEBOT_APIKEY;
  if (apiKey) {
    const phone = (process.env.OWNER_WHATSAPP || "917676523515").replace(/[^0-9]/g, "");
    jobs.push(fetchWithTimeout("https://api.callmebot.com/whatsapp.php?phone=+"
      + phone + "&text=" + encodeURIComponent(message)
      + "&apikey=" + encodeURIComponent(apiKey), { method: "GET" }, 8000).catch(() => {}));
  }
  await Promise.all(jobs);
}

// ---- Apply a verified PhonePe state to an order. Amount must match the
// server-calculated amount; COMPLETED fulfils exactly once. ----
async function applyState(order, state, amountPaise, source) {
  const expected = Number(order.amountPaise || Math.round(Number(order.total) * 100));
  if (amountPaise != null && Number(amountPaise) !== expected) {
    order.paymentState = "AMOUNT_MISMATCH";
    order.paymentStatus = "Payment amount mismatch — shop to check";
    order.paymentCheckedAt = new Date().toISOString();
    await sbSaveOrder(order);
    return { state: "AMOUNT_MISMATCH", fulfilled: false, already: false };
  }
  if (state === "COMPLETED") {
    if (order.fulfilledAt) return { state, fulfilled: true, already: true };
    order.paymentState = "COMPLETED";
    order.paymentStatus = "Paid via PhonePe";
    order.paymentMethod = "PhonePe";
    order.paidAt = order.paidAt || new Date().toISOString();
    order.fulfilledAt = new Date().toISOString();
    order.fulfilledVia = source || "status";
    const claimed = await sbClaimFulfil(order);
    if (!claimed) {
      // Lost the race (or row missing): re-read to report the true state.
      const fresh = await sbGetOrder(order.code);
      if (fresh && fresh.fulfilledAt) return { state, fulfilled: true, already: true };
      await sbSaveOrder(order); // row was missing; save without notify dup risk
      return { state, fulfilled: true, already: false, unclaimed: true };
    }
    await notifyShop(order);
    return { state, fulfilled: true, already: false };
  }
  if (state === "FAILED") {
    if (!order.fulfilledAt) {
      order.paymentState = "FAILED";
      order.paymentStatus = "Payment failed";
      order.paymentCheckedAt = new Date().toISOString();
      await sbSaveOrder(order);
    }
    return { state, fulfilled: !!order.fulfilledAt, already: !!order.fulfilledAt };
  }
  // PENDING or anything else: keep waiting, never fulfil.
  if (!order.fulfilledAt) {
    order.paymentState = "PENDING";
    order.paymentStatus = "Payment pending";
    order.paymentCheckedAt = new Date().toISOString();
    await sbSaveOrder(order);
  }
  return { state: "PENDING", fulfilled: !!order.fulfilledAt, already: !!order.fulfilledAt };
}

async function fetchOrderStatus(merchantOrderId) {
  const r = await phonepeFetch(
    "/checkout/v2/order/" + encodeURIComponent(merchantOrderId) + "/status",
    { method: "GET" });
  return r;
}

// ---- HTTP helpers ----
function originAllowed(req) {
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  return ALLOWED_ORIGINS.includes(origin)
    || ALLOWED_ORIGINS.some((o) => referer.startsWith(o + "/"));
}
function siteOrigin(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const origin = req.headers.origin || "";
  return ALLOWED_ORIGINS.includes(origin) ? origin : "https://www.cmartonline.in";
}
const hits = new Map();
function rateLimited(req, max) {
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > (max || 30);
}
function parseBody(req) {
  let body = req.body;
  if (typeof body === "string") {
    if (body.length > 32768) return null;
    try { body = JSON.parse(body); } catch (e) { return null; }
  }
  return body && typeof body === "object" ? body : null;
}
function clean(v, max) {
  return typeof v === "string"
    ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max || 200)
    : "";
}

module.exports = {
  config, isConfigured, getToken, phonepeFetch, fetchOrderStatus,
  sbGetOrder, sbSaveOrder, priceCart, newMerchantOrderId, applyState,
  originAllowed, siteOrigin, rateLimited, parseBody, clean, RULES,
};
