// C Mart — Admin product/category photo upload to GitHub repo img/.
// Supabase keeps only small data (phone, size/price, image PATH);
// image bytes live in GitHub so customer fetches stay tiny (egress).
// Secrets ONLY in Vercel env: GITHUB_TOKEN (fine-grained, Contents
// read/write on darshans123-source/c-mart-raichur only) and
// ADMIN_UPLOAD_KEY (server-only session signing secret; owner uses PIN).
// Never put either value in code or chat.
const crypto = require("crypto");

const ALLOWED_ORIGINS = [
  "https://www.cmartonline.in",
  "https://cmartonline.in",
  "https://c-mart-raichur.vercel.app",
];
const REPO = process.env.GITHUB_REPO || "darshans123-source/c-mart-raichur";
const BRANCH = process.env.GITHUB_BRANCH || "main";
const MAX_BYTES = 307200; // 300 KB, matches client compression cap

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 30; // max 30 uploads / 10 min / IP
}

function hasSession(req) {
  const m = String(req.headers.cookie || "").match(/(?:^|;\s*)cm_admin_session=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split(".");
  if (!exp || !sig || +exp < Date.now()) return false;
  const key = crypto.createHash("sha256").update("cmart-store:" + process.env.ADMIN_UPLOAD_KEY).digest();
  return safeEqual(sig, crypto.createHmac("sha256", key).update("cmart-admin:" + exp).digest("hex"));
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  if (!ba.length || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function validImage(mime, buf) {
  if (mime === "image/webp")
    return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  if (mime === "image/jpeg")
    return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === "image/png")
    return buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG";
  return false;
}

async function gh(path, options) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await fetch("https://api.github.com" + path, {
      ...options,
      signal: ctrl.signal,
      headers: {
        Authorization: "Bearer " + process.env.GITHUB_TOKEN,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "c-mart-admin-upload",
        ...(options && options.headers ? options.headers : {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "POST only" });
  }
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  const fromSite = ALLOWED_ORIGINS.includes(origin)
    || ALLOWED_ORIGINS.some((o) => referer.startsWith(o + "/"));
  if (!fromSite) return res.status(403).json({ ok: false, error: "Forbidden" });

  if (!process.env.GITHUB_TOKEN || !process.env.ADMIN_UPLOAD_KEY)
    return res.status(501).json({ ok: false, error: "NOT_CONFIGURED" });
  if (!hasSession(req) && !safeEqual(req.headers["x-admin-upload-key"], process.env.ADMIN_UPLOAD_KEY))
    return res.status(401).json({ ok: false, error: "Admin PIN login needed" });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
    .split(",")[0].trim();
  if (rateLimited(ip)) return res.status(429).json({ ok: false, error: "Too many uploads" });

  let body = req.body;
  if (typeof body === "string") {
    if (body.length > 600000) return res.status(413).json({ ok: false, error: "Too large" });
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  const kind = body && body.kind === "category" ? "category" : "product";
  const id = Math.abs(Math.round(+((body && body.id) || 0)));
  const image = body && typeof body.image === "string" ? body.image : "";
  const m = image.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
  if (!id || !m) return res.status(400).json({ ok: false, error: "Bad image" });
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > MAX_BYTES || !validImage(m[1], buf))
    return res.status(400).json({ ok: false, error: "Bad image" });

  // Immutable content-addressed name: same photo -> same file, no dupes.
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);
  const path = "img/admin-" + kind + "-" + id + "-" + hash + ".txt";
  const apiPath = "/repos/" + REPO + "/contents/" + path;

  try {
    const existing = await gh(apiPath + "?ref=" + encodeURIComponent(BRANCH), { method: "GET" });
    if (existing.ok) return res.status(200).json({ ok: true, img: path, existing: true });

    const put = await gh(apiPath, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Admin " + kind + " photo " + id + " (C Mart)",
        // Existing img/*.txt convention: data URI text, lazy-loaded by site.
        content: Buffer.from(image, "utf8").toString("base64"),
        branch: BRANCH,
      }),
    });
    if (!put.ok) return res.status(502).json({ ok: false, error: "Upload failed" });
    return res.status(200).json({ ok: true, img: path });
  } catch (e) {
    return res.status(502).json({ ok: false, error: "Upload failed" });
  }
};
