// C Mart Raichur — free automatic order message to the shop owner.
// POST JSON { message, title } -> sends via whichever free channels are
// configured in Vercel environment variables (keys live ONLY in env,
// never in code or chat):
//   CALLMEBOT_APIKEY  -> free WhatsApp message to the owner (CallMeBot)
//   OWNER_WHATSAPP    -> owner number with country code (default 917676523515)
//   NTFY_TOPIC        -> free push notification via ntfy.sh app
// Returns { ok, channels: ["callmebot", "ntfy"] } — never leaks keys.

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
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, channels: [], error: "POST only" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  const message = body && typeof body.message === "string" ? body.message.trim() : "";
  const title = body && typeof body.title === "string" && body.title.trim()
    ? body.title.trim().slice(0, 100)
    : "New C Mart order";
  if (!message || message.length > 3500) {
    return res.status(400).json({ ok: false, channels: [], error: "message required (max 3500 chars)" });
  }

  const channels = [];
  const jobs = [];

  const apiKey = process.env.CALLMEBOT_APIKEY;
  if (apiKey) {
    const phone = (process.env.OWNER_WHATSAPP || "917676523515").replace(/[^\d]/g, "");
    const url = "https://api.callmebot.com/whatsapp.php?phone=+" + phone
      + "&text=" + encodeURIComponent(message)
      + "&apikey=" + encodeURIComponent(apiKey);
    jobs.push(
      fetchWithTimeout(url, { method: "GET" })
        .then(async (r) => {
          const text = await r.text().catch(() => "");
          // CallMeBot replies 200 with an error sentence on bad key/number.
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
