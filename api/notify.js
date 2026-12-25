// C Mart Raichur — free automatic order message to the shop owner.
// Keys live ONLY in Vercel env (CALLMEBOT_APIKEY, OWNER_WHATSAPP,
// NTFY_TOPIC), never in code/chat. security-fix: origin check,
// rate limit, payload validation, no CORS (same-origin only).

const hits = new Map(); // ip -> [timestamps] best-effort in-memory
const ALLOWED_ORIGINS = [
  "https://www.cmartonline.in",
  "https://cmartonline.in",
  "https://c-mart-raichur.vercel.app",
];

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 10; // max 10 order alerts / 10 min / IP
}

async function fetchWithTimeout(url, options, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 8000);
  try {
    return await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, channels: [], error: "POST only" });
  }
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  const fromSite = ALLOWED_ORIGINS.includes(origin)
    || ALLOWED_ORIGINS.some((o) => referer.startsWith(o + "/"));
  if (!fromSite) {
    return res.status(403).json({ ok: false, channels: [], error: "Forbidden" });
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
    .split(",")[0].trim();
  if (rateLimited(ip)) {
    return res.status(429).json({ ok: false, channels: [], error: "Too many requests" });
  }
  const ctype = String(req.headers["content-type"] || "");
  if (!ctype.includes("application/json")) {
    return res.status(415).json({ ok: false, channels: [], error: "JSON only" });
  }

  let body = req.body;
  if (typeof body === "string") {
    if (body.length > 8192) return res.status(413).json({ ok: false, channels: [], error: "Too large" });
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  const clean = (v, max) => typeof v === "string"
    ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max)
    : "";
  const message = clean(body && body.message, 3500);
  const title = clean(body && body.title, 100).replace(/[\r\n]+/g, " ") || "New C Mart order";
  if (!message) {
    return res.status(400).json({ ok: false, channels: [], error: "message required (max 3500 chars)" });
  }

  const channels = [];
  const jobs = [];

  const apiKey = process.env.CALLMEBOT_APIKEY;
  if (apiKey) {
    const phone = (process.env.OWNER_WHATSAPP || "917676523515").replace(/[^0-9]/g, "");
    const url = "https://api.callmebot.com/whatsapp.php?phone=+" + phone
      + "&text=" + encodeURIComponent(message)
      + "&apikey=" + encodeURIComponent(apiKey);
    jobs.push(
      fetchWithTimeout(url, { method: "GET" })
        .then(async (r) => {
          const text = await r.text().catch(() => "");
          if (r.ok && !/error|invalid|not allowed/i.test(text)) channels.push("callmebot");
        })
        .catch(() => {})
    );
  }

  const topic = process.env.NTFY_TOPIC;
  if (topic && /^[A-Za-z0-9_-]{8,64}$/.test(topic)) {
    jobs.push(
      fetchWithTimeout("https://ntfy.sh/" + topic, {
        method: "POST",
        headers: { "Title": title, "Priority": "high", "Tags": "shopping_cart" },
        body: message,
      })
        .then((r) => { if (r.ok) channels.push("ntfy"); })
        .catch(() => {})
    );
  }

  await Promise.all(jobs);
  return res.status(200).json({ ok: channels.length > 0, channels });
};
