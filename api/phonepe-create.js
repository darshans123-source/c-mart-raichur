// POST /api/phonepe-create — create a PhonePe Standard Checkout v2 payment.
// Amount is calculated on the server from the catalog (paise); the browser
// only sends product ids/variants/quantities + delivery details.
"use strict";
const pp = require("./_phonepe");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "POST only" });
  }
  if (!pp.originAllowed(req)) return res.status(403).json({ ok: false, error: "Forbidden" });
  if (pp.rateLimited(req, 20)) return res.status(429).json({ ok: false, error: "Too many requests, please wait" });
  if (!pp.isConfigured()) {
    return res.status(503).json({ ok: false, code: "PHONEPE_NOT_CONFIGURED",
      error: "PhonePe payment is not set up yet. Please call the shop to order." });
  }
  const body = pp.parseBody(req);
  if (!body) return res.status(400).json({ ok: false, error: "Invalid request" });
  const c = body.customer || {};
  const cust = {
    name: pp.clean(c.name, 60), phone: pp.clean(c.phone, 10),
    address: pp.clean(c.address, 300), area: pp.clean(c.area, 80),
    landmark: pp.clean(c.landmark, 120), pincode: pp.clean(c.pincode, 6),
    note: pp.clean(c.note, 200),
  };
  if (!cust.name || !cust.address || !cust.area) {
    return res.status(400).json({ ok: false, error: "Please fill name, address and area" });
  }
  if (!/^[6-9]\d{9}$/.test(cust.phone)) {
    return res.status(400).json({ ok: false, error: "Enter a valid 10-digit mobile number" });
  }
  if (!/^584\d{3}$/.test(cust.pincode)) {
    return res.status(400).json({ ok: false, error: "Delivery is in Raichur city limits (pincode 584xxx)" });
  }

  let priced;
  try {
    priced = await pp.priceCart(body.items);
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.message || "Invalid cart" });
  }
  const amountPaise = Math.round(priced.total * 100);
  if (amountPaise < 100) return res.status(400).json({ ok: false, error: "Amount too small" });

  const merchantOrderId = pp.newMerchantOrderId();
  const loc = body.location && Number(body.location.lat) && Number(body.location.lng)
    ? { lat: Number(body.location.lat), lng: Number(body.location.lng) } : null;
  const order = {
    code: merchantOrderId, phone: cust.phone, name: cust.name,
    address: cust.address, area: cust.area, landmark: cust.landmark,
    pincode: cust.pincode, note: cust.note,
    paymentStatus: "Payment pending", paymentState: "PENDING",
    paymentMode: "phonepe", paymentMethod: "PhonePe",
    items: priced.lines, subtotal: priced.subtotal, fee: priced.fee,
    total: priced.total, amountPaise, status: 0,
    placedAt: new Date().toISOString(), location: loc,
    deliveryTomorrow: !!body.deliveryTomorrow,
    deliveryDay: pp.clean(body.deliveryDay, 20),
    deliveryDate: pp.clean(body.deliveryDate, 40),
    phonepeEnv: pp.config().env,
  };
  // Save first: status/webhook must find the order even if the customer
  // closes the tab on the PhonePe page.
  await pp.sbSaveOrder(order);

  const redirectUrl = pp.siteOrigin(req)
    + "/?payment=phonepe&order=" + encodeURIComponent(merchantOrderId);
  let r;
  try {
    r = await pp.phonepeFetch("/checkout/v2/pay", {
      method: "POST",
      body: JSON.stringify({
        merchantOrderId,
        amount: amountPaise,
        expireAfter: 1200,
        metaInfo: { udf1: cust.phone, udf2: "C Mart Raichur" },
        paymentFlow: {
          type: "PG_CHECKOUT",
          message: "C Mart Raichur order " + merchantOrderId,
          merchantUrls: { redirectUrl },
        },
      }),
    });
  } catch (e) {
    order.paymentStatus = "Payment failed";
    order.paymentState = "FAILED";
    await pp.sbSaveOrder(order);
    return res.status(502).json({ ok: false, error: "Could not reach PhonePe. Please try again." });
  }
  const redirect = r.data && (r.data.redirectUrl
    || (r.data.data && r.data.data.redirectUrl));
  if (!r.ok || !redirect) {
    order.paymentStatus = "Payment failed";
    order.paymentState = "FAILED";
    order.phonepeError = pp.clean(
      (r.data && (r.data.message || r.data.code)) || ("HTTP " + r.status), 200);
    await pp.sbSaveOrder(order);
    return res.status(502).json({ ok: false,
      error: "PhonePe could not start this payment. Please try again." });
  }
  order.phonepeOrderId = pp.clean(r.data.orderId || "", 80) || undefined;
  await pp.sbSaveOrder(order);
  return res.status(200).json({
    ok: true, merchantOrderId, orderId: order.phonepeOrderId || null,
    amountPaise, total: priced.total, redirectUrl: redirect,
  });
};
