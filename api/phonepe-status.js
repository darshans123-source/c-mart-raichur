// GET /api/phonepe-status?order=<merchantOrderId>
// After the PhonePe redirect, the result is confirmed ONLY here, via the
// Order Status API, including an amount check against the server total.
"use strict";
const pp = require("./_phonepe");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "GET only" });
  }
  if (!pp.originAllowed(req)) return res.status(403).json({ ok: false, error: "Forbidden" });
  if (pp.rateLimited(req, 60)) return res.status(429).json({ ok: false, error: "Too many requests" });
  const code = pp.clean(String((req.query && req.query.order) || ""), 63);
  if (!/^[A-Za-z0-9_-]+$/.test(code)) {
    return res.status(400).json({ ok: false, error: "Invalid order id" });
  }
  const order = await pp.sbGetOrder(code);
  if (!order) return res.status(404).json({ ok: false, error: "Order not found" });
  if (order.fulfilledAt) {
    return res.status(200).json({ ok: true, state: "COMPLETED",
      merchantOrderId: code, total: order.total, paymentStatus: order.paymentStatus });
  }
  if (!pp.isConfigured()) {
    return res.status(503).json({ ok: false, code: "PHONEPE_NOT_CONFIGURED",
      state: order.paymentState || "PENDING", merchantOrderId: code,
      total: order.total, error: "PhonePe payment is not set up yet" });
  }
  let r;
  try {
    r = await pp.fetchOrderStatus(code);
  } catch (e) {
    return res.status(502).json({ ok: false, state: "PENDING",
      merchantOrderId: code, total: order.total,
      error: "Could not reach PhonePe, please check again" });
  }
  const d = (r.data && r.data.data) || r.data || {};
  const state = String(d.state || "").toUpperCase();
  if (!r.ok || !["COMPLETED", "FAILED", "PENDING"].includes(state)) {
    return res.status(200).json({ ok: true, state: "PENDING",
      merchantOrderId: code, total: order.total,
      paymentStatus: order.paymentStatus || "Payment pending" });
  }
  const result = await pp.applyState(order, state,
    d.amount != null ? Number(d.amount) : null, "status");
  return res.status(200).json({
    ok: true, state: result.state, merchantOrderId: code,
    total: order.total, paymentStatus: order.paymentStatus,
    fulfilled: result.fulfilled,
  });
};
