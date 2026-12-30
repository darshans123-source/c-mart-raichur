// POST /api/phonepe-webhook — PhonePe S2S callback (SHA auth).
// Configure in PhonePe Business Dashboard → Developer Settings → Webhook:
// URL https://www.cmartonline.in/api/phonepe-webhook, auth type SHA,
// username/password = PHONEPE_WEBHOOK_USERNAME / PHONEPE_WEBHOOK_PASSWORD
// (same values in Vercel env). PhonePe sends
// Authorization: SHA256(username:password). Fulfilment is idempotent:
// an order is fulfilled (and the shop notified) exactly once.
"use strict";
const crypto = require("crypto");
const pp = require("./_phonepe");

function verifyAuth(req) {
  const user = process.env.PHONEPE_WEBHOOK_USERNAME || "";
  const pass = process.env.PHONEPE_WEBHOOK_PASSWORD || "";
  if (!user || !pass) return false;
  const expected = crypto.createHash("sha256")
    .update(user + ":" + pass).digest("hex");
  const got = String(req.headers.authorization || "").trim().toLowerCase()
    .replace(/^sha256\s*/, "");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(got, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "POST only" });
  }
  if (!verifyAuth(req)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  const body = pp.parseBody(req) || {};
  const payload = body.payload || {};
  const code = pp.clean(String(payload.merchantOrderId || ""), 63);
  const state = String(payload.state || "").toUpperCase();
  if (!code || !["COMPLETED", "FAILED", "PENDING"].includes(state)) {
    return res.status(200).json({ ok: true, ignored: true });
  }
  const order = await pp.sbGetOrder(code);
  if (!order) return res.status(200).json({ ok: true, ignored: true, reason: "unknown order" });
  if (order.fulfilledAt) {
    return res.status(200).json({ ok: true, state: "COMPLETED", alreadyFulfilled: true });
  }
  // Cross-check with the Order Status API before fulfilling when possible;
  // a verified webhook + matching amount still counts if the API is down.
  let finalState = state;
  let amount = payload.amount != null ? Number(payload.amount) : null;
  if (state === "COMPLETED" && pp.isConfigured()) {
    try {
      const r = await pp.fetchOrderStatus(code);
      const d = (r.data && r.data.data) || r.data || {};
      const apiState = String(d.state || "").toUpperCase();
      if (r.ok && ["COMPLETED", "FAILED", "PENDING"].includes(apiState)) {
        finalState = apiState;
        if (d.amount != null) amount = Number(d.amount);
      }
    } catch (e) { /* fall through with verified webhook data */ }
  }
  const result = await pp.applyState(order, finalState, amount, "webhook");
  return res.status(200).json({ ok: true, state: result.state,
    fulfilled: result.fulfilled, alreadyFulfilled: result.already });
};
