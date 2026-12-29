import fs from "node:fs";
import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import * as db from "./db.js";
import * as whatsapp from "./channels/whatsapp.js";
import * as meta from "./channels/meta.js";
import { handleIncoming, staffReply } from "./engine.js";
import { aiEnabled, warmUp } from "./brain.js";
import { seedIfEmpty, demoTenant, salesTenant, prospectTenant, prospectBrand } from "./seed.js";
import { notifyText } from "./notify.js";
import { runFollowups, startFollowupLoop } from "./followup.js";
import { generateReport, runDailyReports } from "./report.js";
import { correctBotReply } from "./engine.js";
import { adminAuth, clientIp, superOnly } from "./auth.js";
import { platformApi, syncAccounts } from "./platform-api.js";
import { validSocialSignature, parseSocialEvent, socialEnabled } from "./channels/social.js";
import { handleComment } from "./comments.js";
import { applyPostUpdate } from "./publish.js";
import { TEMPLATES } from "./templates.js";
import { moveStock, shortage } from "./products.js";
import { giftFor, findGift, giftInfo, bookGift, DEMO_GIFT } from "./gift.js";
import * as market from "./market.js";
import { panelData, createAppointment, changeAppointment, appointmentView, sampleData, saveSales } from "./clinic.js";

const app = express();
const PORT = Number(process.env.PORT || 3000);

// نحتفظ بالجسم الخام حتى نتحقق من توقيع Meta
app.use(express.json({ limit: "8mb", verify: (req, _res, buf) => (req.rawBody = buf) }));

app.get("/health", (_req, res) => res.json({ ok: true, ai: aiEnabled() }));

// ================= Webhook واحد لكل منصات Meta =================
// واتساب + ماسنجر + انستغرام كلهم يوصلون هنا
app.get("/webhook", (req, res) => {
  const ok =
    req.query["hub.mode"] === "subscribe" &&
    process.env.META_VERIFY_TOKEN &&
    req.query["hub.verify_token"] === process.env.META_VERIFY_TOKEN;
  if (ok) return res.status(200).send(req.query["hub.challenge"]);
  res.sendStatus(403);
});

function validSignature(req) {
  // 360dialog ما يوقّع الرسائل: نحمي الويبهوك بمفتاح سري بالرابط ‎/webhook?key=...
  const shared = process.env.WEBHOOK_KEY;
  if (shared && req.query.key) {
    const a = Buffer.from(String(req.query.key)), b = Buffer.from(shared);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const secret = process.env.META_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; // بالتجربة المحلية نسمح، بالإنتاج لازم السر
  const sig = req.get("x-hub-signature-256") || "";
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(req.rawBody || "").digest("hex");
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

app.post("/webhook", (req, res) => {
  if (!validSignature(req)) return res.sendStatus(401);
  res.sendStatus(200); // Meta تريد رد سريع، والشغل يكمل بالخلفية
  const items = [...whatsapp.parseWebhook(req.body), ...meta.parseWebhook(req.body)];
  for (const it of items) handleIncoming(it).catch((e) => console.error("[webhook]", e));
});

// فيسبوك وانستغرام وتيك توك عن طريق الوسيط: رسائل + تعليقات + حالة النشر
app.post("/webhook/social", (req, res) => {
  if (!validSocialSignature(req)) return res.sendStatus(401);
  res.sendStatus(200);
  handleSocialEvent(req.body).catch((e) => console.error("[social]", e));
});
let lastSync = 0;
async function handleSocialEvent(ev) {
  const x = parseSocialEvent(ev);
  if (x.kind === "post") return void applyPostUpdate(x.post);
  const accountId = x.incoming?.accountId || x.comment?.accountId;
  const unknown = accountId && !db.findTenantBySocialAccount(accountId);
  if (x.kind === "account" || (unknown && Date.now() - lastSync > 60_000)) {
    lastSync = Date.now(); // حساب جديد انربط هسه: نحدث الحسابات
    for (const t of db.listTenants().filter((t) => t.social?.profileId)) await syncAccounts(t).catch((e) => console.error("[social] sync", e.message));
  }
  if (x.kind === "message") return handleIncoming(x.incoming);
  if (x.kind === "comment") {
    const tenant = db.findTenantBySocialAccount(accountId);
    if (!tenant) return console.warn(`[social] تعليق على حساب غير مربوط: ${accountId}`);
    return handleComment(tenant, x.comment);
  }
}

// ================= المتابعة الدورية =================
// السيرفر المجاني ينام، فمهمة مجدولة خارجية (Supabase cron) تنادي هذا الرابط كل 10 دقايق
function cronAuth(req, res, next) {
  const token = process.env.CRON_TOKEN;
  const given = req.get("x-cron-token") || "";
  if (!token || given.length !== token.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token)))
    return res.sendStatus(401);
  next();
}
app.post("/cron/followups", cronAuth, async (_req, res) => res.json({ sent: await runFollowups() }));
app.post("/cron/report", cronAuth, async (_req, res) => {
  res.json({ started: true }); // التقرير ياخذ وقت، نرد فوراً ونكمل
  runDailyReports().catch((e) => console.error("[report]", e));
});

// ================= لوحة التحكم =================
const api = express.Router();
api.use(adminAuth);

// صاحب المحل يشوف محله بس: كل طلب لازم يخص محله، وأي مسار غير معروف مرفوض
const OWNER_FIELDS = ["name", "knowledge", "botEnabled", "followupEnabled", "commentMode"];
api.use((req, res, next) => {
  if (!req.scope) return next();
  const deny = () => res.status(403).json({ error: "ما عندك صلاحية" });
  const [root, id, sub] = req.path.split("/").filter(Boolean);
  if (["tenants", "conversations", "orders", "comments", "posts"].includes(root) && id) {
    const owner = root === "tenants" ? id : { conversations: db.getConversation, orders: db.getOrder, comments: db.getComment, posts: db.getPost }[root](id)?.tenantId;
    if (owner !== req.scope) return deny();
    if (root === "tenants" && !sub) {
      if (req.method !== "PUT") return deny();
      req.body = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => OWNER_FIELDS.includes(k)));
    }
    return next();
  }
  if (!["me", "status", "templates", "tenants", "conversations", "orders", "comments", "posts", "clinic", "analytics", "report", "simulate", "captions", "media"].includes(root)) return deny();
  if (root === "tenants" && req.method !== "GET") return deny();
  req.query.tenantId = req.scope;
  if (req.method !== "GET" && root !== "media") req.body = { ...(req.body || {}), tenantId: req.scope };
  next();
});
api.use(platformApi());

// نخفي التوكنات الخاصة من اللوحة
const publicTenant = (t) => ({ ...t, secrets: undefined, login: t.login ? { username: t.login.username } : null, hasSecrets: Boolean(t.secrets && Object.values(t.secrets).some(Boolean)) });

api.get("/status", (_req, res) =>
  res.json({
    ai: aiEnabled(),
    model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
    social: socialEnabled(),
    whatsapp: Boolean(process.env.WHATSAPP_TOKEN),
    metaPages: Boolean(process.env.META_PAGE_TOKEN),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    webhookSecured: Boolean(process.env.META_APP_SECRET),
  })
);

api.get("/tenants", (req, res) => res.json(db.listTenants().filter((t) => !req.scope || t.id === req.scope).map(publicTenant)));
api.post("/tenants", (req, res) => {
  const { name, type, knowledge, channels, botEnabled, telegramChatId, secrets } = req.body || {};
  if (!name) return res.status(400).json({ error: "اسم المحل مطلوب" });
  // القالب يعبي هيكل المعلومات وإعداد الحجز، وصاحب المحل يكمل التفاصيل
  const tpl = structuredClone(TEMPLATES[type] || TEMPLATES.other);
  res.json(publicTenant(db.saveTenant({ name, type: type || "other", knowledge: knowledge || tpl.knowledge, booking: tpl.booking || null, products: [], commentMode: "auto", channels: channels || {}, botEnabled: botEnabled !== false, telegramChatId: telegramChatId || "", secrets: secrets || {} })));
});
api.put("/tenants/:id", (req, res) => {
  const t = db.getTenant(req.params.id);
  if (!t) return res.sendStatus(404);
  const patch = {};
  for (const k of ["name", "type", "knowledge", "channels", "botEnabled", "followupEnabled", "commentMode", "telegramChatId"])
    if (k in (req.body || {})) patch[k] = req.body[k];
  if (req.body?.secrets) {
    // الحقل الفارغ يعني "لا تغيّر"
    patch.secrets = { ...(t.secrets || {}) };
    for (const [k, v] of Object.entries(req.body.secrets)) if (v) patch.secrets[k] = v;
  }
  res.json(publicTenant(db.saveTenant({ ...patch, id: t.id })));
});
api.delete("/tenants/:id", (req, res) => {
  db.deleteTenant(req.params.id);
  res.json({ ok: true });
});

api.get("/conversations", (req, res) => res.json(db.listConversations(req.query.tenantId)));
api.get("/conversations/:id", (req, res) => {
  const c = db.getConversation(req.params.id);
  if (!c) return res.sendStatus(404);
  db.updateConversation(c.id, { unread: 0 });
  res.json({ conversation: c, messages: db.listMessages(c.id, 500) });
});
api.post("/conversations/:id/mode", (req, res) => {
  const mode = req.body?.mode === "human" ? "human" : "bot";
  const c = db.updateConversation(req.params.id, { mode, ...(mode === "bot" ? { handoffReason: "", urgency: "" } : {}) });
  if (!c) return res.sendStatus(404);
  db.addMessage({ conversationId: c.id, role: "note", text: mode === "human" ? "👤 موظف استلم المحادثة" : "🤖 رجع الرد الآلي" });
  res.json(c);
});
api.post("/conversations/:id/reply", async (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "الرسالة فارغة" });
  try {
    db.updateConversation(req.params.id, { mode: "human" }); // الموظف رد = هو ماسك المحادثة
    res.json(await staffReply(req.params.id, text));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

api.post("/report", async (req, res) => {
  try {
    res.json(await generateReport(req.body?.tenantId, { hours: Number(req.body?.hours) || 24, includeSimulator: Boolean(req.body?.includeSimulator) }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
api.post("/conversations/:id/correct", (req, res) => {
  try {
    res.json(correctBotReply(req.params.id, req.body?.messageId, String(req.body?.text || "").trim()));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
api.delete("/tenants/:id/learned/:exId", (req, res) => {
  db.removeLearnedExample(req.params.id, req.params.exId);
  res.json({ ok: true });
});

api.get("/analytics", (req, res) => res.json(db.analytics(req.query.tenantId, Number(req.query.days) || 30)));

api.get("/orders", (req, res) => res.json(db.listOrders(req.query.tenantId)));
api.put("/orders/:id", (req, res) => {
  const o = db.getOrder(req.params.id);
  const status = req.body?.status;
  if (!o) return res.sendStatus(404);
  if (!["new", "confirmed", "done", "cancelled"].includes(status)) return res.status(400).json({ error: "حالة غير معروفة" });
  // الإلغاء يرجع الكمية للمخزون، والرجوع عن الإلغاء ينقصها
  if (o.items?.length && !db.TEST_CHANNELS.has(o.channel) && (o.status === "cancelled") !== (status === "cancelled")) {
    const missing = status === "cancelled" ? "" : shortage(db.getTenant(o.tenantId)?.products, o.items);
    if (missing) return res.status(400).json({ error: `الكمية ما تكفي: ${missing}` });
    moveStock(o.tenantId, o.items, status === "cancelled" ? 1 : -1);
  }
  res.json(db.updateOrder(o.id, { status }));
});

// لوحة العيادة. صاحب العيادة يوصل لعيادته بس (tenantId ينفرض عليه فوق)
const clinicOf = (req) => db.getTenant(req.method === "GET" ? req.query.tenantId : req.body?.tenantId);
const clinicRoute = (fn) => (req, res) => {
  const t = clinicOf(req);
  if (!t) return res.status(404).json({ error: "العيادة مو موجودة" });
  try {
    res.json(fn(t, req));
  } catch (e) {
    res.status(e.code || 500).json({ error: e.message });
  }
};
api.get("/clinic", clinicRoute((t) => panelData(t)));
api.post("/clinic/appointments", clinicRoute((t, req) => appointmentView(t, createAppointment(t, req.body))));
const adsOf = (t) => market.clinicAds(t);
api.get("/clinic/ads", clinicRoute(adsOf));
api.get("/clinic/reach", clinicRoute((_t, req) => ({ reach: market.reach(String(req.query.interest || ""), String(req.query.areas || "").split("|")) })));
api.post("/clinic/ads", clinicRoute((t, req) => {
  market.createAd(t, req.body);
  return adsOf(t);
}));
api.put("/clinic/ads/:id", clinicRoute((t, req) => (market.stopAd(t, req.params.id), adsOf(t))));
api.put("/clinic/leads/:id", clinicRoute((t, req) => (market.closeLead(t, req.params.id), adsOf(t))));
// إدارة المنصة: للمدير بس، لأن بيها أرقام الناس
const marketRoute = (fn) => (req, res) => {
  try {
    fn(req);
    res.json(market.overview());
  } catch (e) {
    res.status(e.code || 500).json({ error: e.message });
  }
};
api.get("/market", superOnly, marketRoute(() => {}));
api.put("/market", superOnly, marketRoute((req) => market.setOpen(req.body?.open === true)));
api.put("/market/ads/:id", superOnly, marketRoute((req) => market.reviewAd(req.params.id, req.body?.status)));
api.delete("/market/members/:id", superOnly, marketRoute((req) => market.removeMember(req.params.id)));
api.post("/clinic/gift", clinicRoute((t, req) => ({ code: giftFor(t, String(req.body?.key || "")).code })));
api.post("/clinic/sales", clinicRoute((t, req) => saveSales(t, req.body)));
api.put("/clinic/appointments/:id", clinicRoute((t, req) => appointmentView(t, changeAppointment(t, db.getOrder(req.params.id), req.body))));

// المحاكي: تجرب كأنك زبون بدون واتساب
api.post("/simulate", async (req, res) => {
  const { tenantId, customerId = "test-customer", text, image } = req.body || {};
  if (!tenantId || (!text && !image)) return res.status(400).json({ error: "tenantId و text مطلوبة" });
  try {
    const result = await handleIncoming({
      channel: "simulator",
      tenantId,
      customerId,
      customerName: "زبون تجريبي",
      text: text || "[صورة]",
      image: image?.base64 ? { base64: image.base64, mediaType: image.mediaType } : null,
    });
    res.json({ ok: true, reply: result?.reply || null, buttons: result?.buttons || [], actions: result?.actions || [] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.use("/api", api);

// ================= موقع البيع العام + التجربة الحية =================
// حد للاستخدام حتى ما أحد يصرف رصيد Claude: لكل IP، ولكل يوم
const hits = new Map();
const DEMO_PER_IP_HOUR = Number(process.env.DEMO_PER_IP_HOUR || 25);
const DEMO_PER_DAY = Number(process.env.DEMO_PER_DAY || 400);
let dayKey = "", dayCount = 0;
function demoLimit(req, res, next) {
  const ip = clientIp(req);
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dayKey) (dayKey = today), (dayCount = 0);
  if (list.length >= DEMO_PER_IP_HOUR || dayCount >= DEMO_PER_DAY)
    return res.status(429).json({ error: "وصلت حد التجربة لهسه. اترك رقمك ونتواصل وياك 🌹" });
  list.push(now);
  hits.set(ip, list);
  dayCount++;
  if (hits.size > 5000) hits.clear();
  next();
}

app.post("/demo/chat", demoLimit, async (req, res) => {
  const { sessionId, text, mode, slug } = req.body || {};
  const clean = String(text || "").trim().slice(0, 500);
  const sid = String(sessionId || "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
  const tenant = slug ? prospectTenant(String(slug)) : mode === "sales" ? salesTenant() : demoTenant();
  if (!clean || !sid || !tenant) return res.status(400).json({ error: "رسالة فارغة" });
  // stream: سطر JSON لكل تحديث، حتى الرد يظهر وهو ينكتب
  const live = req.body.stream === true;
  const line = (o) => res.write(JSON.stringify(o) + "\n");
  if (live) {
    res.set({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
    res.flushHeaders();
  }
  const done = (status, o) => (live ? (line({ done: true, ...o }), res.end()) : res.status(status).json(o));
  try {
    const result = await handleIncoming({ channel: "demo", tenantId: tenant.id, customerId: `demo-${sid}`, customerName: "", text: clean, onText: live ? (text) => line({ text }) : undefined });
    if (!result?.reply && slug) {
      const c = db.listConversations(tenant.id).find((x) => x.customerId === `demo-${sid}`);
      if (c?.mode === "human") return done(200, { reply: "", buttons: [], events: [{ type: "handoff_active" }] });
    }
    if (!result?.reply) return done(503, { error: "التجربة الحية متوقفة مؤقتاً، جرب بعد شوية أو اترك رقمك تحت ونتواصل وياك 🌹" });
    // أحداث تبين لصاحب المحل شنو يصير وراء الكواليس (طلب انسجل، تحويل لموظف)
    const events = (result.actions || [])
      .map((a) =>
        a.type === "order"
          ? { type: "order", ref: a.order.external?.orderNo ? `${a.order.external.orderNo}` : a.order.id.slice(-6), panel: Boolean(a.order.external), track: a.order.external?.track || "", summary: a.order.summary || "", total: a.order.total || 0 }
          : a.type === "handoff"
            ? { type: "handoff" }
            : null
      )
      .filter(Boolean);
    done(200, { reply: result.reply, buttons: result.buttons || [], events });
  } catch (e) {
    console.error("[demo]", e.message);
    done(500, { error: "صار خطأ، جرب مرة ثانية" });
  }
});

// صفحة تجربة باسم محل حقيقي: /try/10bunz
app.get("/demo/info/:slug", (req, res) => {
  const brand = prospectBrand(req.params.slug);
  const t = prospectTenant(req.params.slug);
  if (!brand || !t) return res.status(404).json({ error: "غير موجود" });
  if (brand.kind === "clinic") warmUp(t).catch((e) => console.error("[warm]", e.message));
  res.json({ ...brand, hours: t.knowledge?.hours || "", location: t.knowledge?.location || "", ...(brand.kind === "clinic" ? { menu: t.knowledge?.menu || "" } : {}) });
});
const offersPage = (file) => (_req, res) => res.sendFile(path.resolve(`public/offers/${file}`), { headers: { "Cache-Control": "no-cache" } });
app.get(["/offers", "/try/offers"], offersPage("index.html"));
app.get("/try/:slug", (req, res) => (prospectBrand(req.params.slug) ? res.sendFile(path.resolve("public/try/index.html")) : res.redirect("/")));

// لوحة التجربة: بيانات وهمية + مواعيد ومحادثات نفس الزائر بس (sid رقم عشوائي عند متصفحه)
app.get("/try/clinic/panel", (_req, res) => res.sendFile(path.resolve("public/panel/index.html"), { headers: { "Cache-Control": "no-cache" } }));
const sidsOf = (v) => new Set(String(v || "").split(",").slice(0, 20).map((s) => s.replace(/[^a-z0-9]/gi, "").slice(0, 24)).filter((s) => s.length >= 12).map((s) => `demo-${s}`));
const panelHits = new Map();
const demoPanel = (fn) => (req, res) => {
  const t = prospectTenant("clinic");
  if (req.method !== "GET") {
    const ip = clientIp(req), list = (panelHits.get(ip) || []).filter((x) => Date.now() - x < 3600_000);
    if (list.length >= 60) return res.status(429).json({ error: "وصلت حد التجربة لهسه، جرب بعد ساعة" });
    if (panelHits.size > 5000) panelHits.clear();
    panelHits.set(ip, [...list, Date.now()]);
  }
  try {
    res.json(fn(t, sidsOf(req.query.sids), req));
  } catch (e) {
    res.status(e.code || 500).json({ error: e.message });
  }
};
const visitor = (mine) => {
  if (!mine.size) throw Object.assign(new Error("افتح الصفحة من جديد"), { code: 400 });
  return [...mine][0];
};
app.get("/demo/clinic", demoPanel((t, mine) => {
  const real = panelData(t, { mine }), sample = sampleData(t);
  return { ...real, clinic: { ...real.clinic, name: prospectBrand("clinic").title }, appointments: [...real.appointments, ...sample.appointments], conversations: [...real.conversations, ...sample.conversations], sales: { ...real.sales, contacts: sample.contacts, gift: DEMO_GIFT, gifts: sample.gifts } };
}));
app.post("/demo/clinic/appointments", demoPanel((t, mine, req) => appointmentView(t, createAppointment(t, req.body || {}, { channel: "demo", customerId: visitor(mine) }))));
app.put("/demo/clinic/appointments/:id", demoPanel((t, mine, req) => {
  const o = db.getOrder(req.params.id);
  return appointmentView(t, changeAppointment(t, o && mine.has(o.customerId) ? o : null, req.body || {}));
}));
// منصة العروض: صفحة الناس. مقفولة لحد ما المدير يفتح التسجيل
app.get("/try/offers/admin", offersPage("admin.html"));
app.get("/offers/market.js", offersPage("market.js"));
const joinHits = new Map();
const offers = (fn, needMember = true) => (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const m = market.memberBy(req.get("x-member"));
    // الحذف يبقى شغال حتى لو التسجيل مقفول
    if (!market.isOpen() && req.method !== "DELETE") return req.method === "GET" ? res.json({ open: false }) : res.status(403).json({ error: "التسجيل مقفول هسه" });
    if (needMember && !m) return res.status(401).json({ error: "سجل من جديد" });
    res.json(fn(req, m) || { ok: true });
  } catch (e) {
    res.status(e.code || 500).json({ error: e.code ? e.message : "صار خطأ، جرب مرة ثانية" });
  }
};
app.get("/offers/data", offers((_req, m) => ({ open: true, ...(m ? market.offersFor(m) : {}) }), false));
app.post("/offers/join", offers((req) => {
  const ip = clientIp(req), list = (joinHits.get(ip) || []).filter((x) => Date.now() - x < 3600_000);
  if (list.length >= 30) throw Object.assign(new Error("محاولات هواية، جرب بعد ساعة"), { code: 429 });
  if (joinHits.size > 5000) joinHits.clear();
  joinHits.set(ip, [...list, Date.now()]);
  return { token: market.join(req.body || {}) };
}, false));
app.put("/offers/me", offers((req, m) => market.editMember(m, req.body || {})));
app.delete("/offers/me", offers((_req, m) => market.removeMember(m.id)));
app.post("/offers/want", offers((req, m) => {
  const hit = market.want(m, req.body?.adId);
  const t = hit && db.getTenant(hit.ad.tenantId);
  if (t) notifyText(t, `📣 طلب جديد من إعلانك «${hit.ad.title}»\n${hit.lead.name} · ${hit.lead.phone}`).catch((e) => console.error("[notify]", e.message));
}));

// هدية لصديق: صفحة عامة يفتحها الصديق من رابط المراجع
const giftHtml = fs.readFileSync(path.resolve("public/gift/index.html"), "utf8");
const htmlEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const giftOf = (req) => findGift(String(req.params.code).slice(0, 24), prospectTenant("clinic"));
const giftClinic = (f) => (f.demo ? prospectBrand("clinic").title : f.tenant.name);
app.get("/g/:code", (req, res) => {
  const f = giftOf(req);
  const v = f
    ? { title: `هدية إلك من ${f.gift.name} 🎁`, description: `${f.offer.title} · ${giftClinic(f)}`, from: `هدية إلك من ${f.gift.name}`, gift: f.offer.title, clinic: giftClinic(f) }
    : { title: "هدية", description: "", from: "", gift: "الرابط مو صحيح", clinic: "" };
  v.origin = `https://${req.get("host")}`;
  res.status(f ? 200 : 404).set("Cache-Control", "no-cache").type("html").send(giftHtml.replace(/\{\{(\w+)\}\}/g, (_, k) => htmlEsc(v[k])));
});
app.use("/gift", express.static(path.resolve("public/gift"), { index: false }));
app.get("/gift/:code/info", (req, res) => {
  const f = giftOf(req);
  if (!f) return res.status(404).json({ error: "الرابط مو صحيح" });
  res.set("Cache-Control", "no-store").json(giftInfo(f, giftClinic(f)));
});
const giftHits = new Map();
app.post("/gift/:code/book", (req, res) => {
  const ip = clientIp(req), list = (giftHits.get(ip) || []).filter((x) => Date.now() - x < 3600_000);
  if (list.length >= 20) return res.status(429).json({ error: "محاولات هواية، جرب بعد ساعة" });
  if (giftHits.size > 5000) giftHits.clear();
  giftHits.set(ip, [...list, Date.now()]);
  const f = giftOf(req);
  if (!f) return res.status(404).json({ error: "الرابط مو صحيح" });
  try {
    const order = bookGift(f, req.body || {}, f.demo ? [...sidsOf(req.body?.sid)][0] || "demo-gift" : "");
    if (!f.demo) notifyText(f.tenant, `🎁 مراجع جديد من هدية ${f.gift.name}\n${order.customer_name} · ${order.phone}\n${order.when}\n${f.offer.title}`).catch((e) => console.error("[notify]", e.message));
    res.json({ ref: order.id.slice(-6) });
  } catch (e) {
    res.status(e.code || 500).json({ error: e.code ? e.message : "صار خطأ، جرب مرة ثانية" });
  }
});

// رد الموظف بالتجربة ينحفظ بالمحادثة بس، وما يتعلم منه النظام لأن الزائر مو موظف
app.post("/demo/clinic/conversations/:id", demoPanel((t, mine, req) => {
  const c = db.getConversation(req.params.id);
  if (!c || c.tenantId !== t.id || !mine.has(c.customerId)) throw Object.assign(new Error("المحادثة مو موجودة"), { code: 404 });
  const text = String(req.body?.text || "").trim().slice(0, 500);
  const mode = text || req.body?.mode === "human" ? "human" : "bot";
  db.updateConversation(c.id, { mode, unread: 0, ...(mode === "bot" ? { handoffReason: "", urgency: "" } : {}) });
  if (text) db.addMessage({ conversationId: c.id, role: "staff", text });
  return { ok: true };
}));

app.post("/demo/lead", demoLimit, async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // فخ للبوتات
  const field = (k, n = 120) => String(b[k] || "").trim().slice(0, n);
  const lead = { name: field("name"), business: field("business"), type: field("type", 40), city: field("city", 60), phone: field("phone", 30), notes: field("notes", 500) };
  const want = ["استشارة", "مكالمة"].includes(b.want) ? `طلب ${b.want}` : "طلب تجربة مجانية";
  lead.name ||= lead.business; // نموذج الموقع يطلب اسم العيادة بس
  if (!lead.name || !/^[+\d\s-]{7,20}$/.test(lead.phone)) return res.status(400).json({ error: "اكتب الاسم ورقم موبايل صحيح" });
  const sales = salesTenant();
  if (!sales) return res.status(500).json({ error: "غير متاح" });
  const order = db.addOrder({
    tenantId: sales.id,
    channel: "website",
    kind: "appointment",
    summary: `${want}: ${[lead.business || "عيادة", lead.type, lead.city].filter(Boolean).join(" · ")}`,
    customer_name: lead.name,
    phone: lead.phone,
    address: lead.city,
    when: "",
    notes: lead.notes,
    total: 0,
    upsell_accepted: false,
  });
  notifyText(sales, `🎯 زبون محتمل جديد من الموقع\n${lead.name} · ${lead.phone}\n${order.summary}${lead.notes ? `\n${lead.notes}` : ""}`).catch(() => {});
  res.json({ ok: true });
});

app.get("/admin", (req, res, next) => (req.originalUrl.split("?")[0] === "/admin" ? res.redirect("/admin/") : next()));
app.get("/admin/market", adminAuth, superOnly, (_req, res) => res.sendFile(path.resolve("public/offers/admin.html"), { headers: { "Cache-Control": "no-cache" } }));
app.get("/admin/clinic", adminAuth, (_req, res) => res.sendFile(path.resolve("public/panel/index.html"), { headers: { "Cache-Control": "no-cache" } }));
app.use("/panel", express.static(path.resolve("public/panel"), { index: false, setHeaders: (res) => res.set("Cache-Control", "no-cache") }));
app.use("/admin", adminAuth, express.static(path.resolve("public/admin")));
app.use("/film", express.static(path.resolve("public/site/film"), { maxAge: "365d", immutable: true })); // أسماء ملفات المشهد تتغير ويا محتواها
// الصفحة وملفاتها تنسأل عنها كل مرة، حتى ما تبقى نسخة قديمة بموبايل الزائر بعد أي تحديث
app.use("/", express.static(path.resolve("public/site"), { setHeaders: (res) => res.set("Cache-Control", "no-cache") }));

await db.init();
seedIfEmpty();
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, async () => {
    db.flush();
    await db.flushRemote();
    process.exit(0);
  });

if (process.env.NODE_ENV !== "test") {
  startFollowupLoop();
  app.listen(PORT, () => {
    console.log(`✅ السيرفر شغال: http://localhost:${PORT}`);
    console.log(aiEnabled() ? "🧠 Claude مفعل" : "⚠️  ماكو ANTHROPIC_API_KEY — النظام بالوضع التجريبي (ردود بسيطة)");
  });
}

export default app;
