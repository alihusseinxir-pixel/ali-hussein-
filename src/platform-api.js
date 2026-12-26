// واجهات اللوحة الجديدة: القوالب، المنتجات، الحجز، الربط، التعليقات، النشر، وحسابات أصحاب المحلات.
import express from "express";
import { Readable } from "node:stream";
import * as db from "./db.js";
import * as social from "./channels/social.js";
import { TEMPLATES, setupChecklist } from "./templates.js";
import { cleanProduct, parseProducts } from "./products.js";
import { cleanBooking, freeSlots, localDate } from "./booking.js";
import { writeCaptions } from "./brain.js";
import { sendCommentReply } from "./comments.js";
import { publish, refreshPost, cancelPost, markManualDone, PUBLISH_PLATFORMS } from "./publish.js";
import { makeLogin, superOnly } from "./auth.js";

export const publicUrl = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "");
const MAX_UPLOAD = 500 * 1024 * 1024;

export async function syncAccounts(tenant) {
  if (!tenant.social?.profileId) return {};
  const accounts = await social.listAccounts(tenant.social.profileId);
  db.saveTenant({ id: tenant.id, social: { ...db.getTenant(tenant.id).social, accounts } });
  return accounts;
}

export function platformApi() {
  const r = express.Router();
  const wrap = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      if (!res.headersSent) res.status(400).json({ error: e.message });
    }
  };
  const tenantOf = (req) => {
    const t = db.getTenant(req.params.id);
    if (!t) throw new Error("المحل مو موجود");
    return t;
  };

  r.get("/me", (req, res) => res.json({ scope: req.scope, social: social.socialEnabled(), webhook: Boolean(process.env.ZERNIO_WEBHOOK_SECRET) }));
  r.get("/templates", (_req, res) => res.json(Object.entries(TEMPLATES).map(([id, t]) => ({ id, label: t.label }))));

  // ---------- المشروع ----------
  r.get("/tenants/:id/setup", wrap((req) => setupChecklist(tenantOf(req))));
  r.put("/tenants/:id/login", superOnly, wrap((req) => {
    const t = tenantOf(req);
    if (req.body?.remove) return void db.saveTenant({ id: t.id, login: null });
    const login = makeLogin(req.body?.username, req.body?.password, t.id);
    db.saveTenant({ id: t.id, login });
    return { username: login.username };
  }));
  /** نسخ إعدادات محل لمشروع جديد: المعلومات والأسلوب والحجز، بدون الحسابات والزبائن وكلمات السر */
  r.post("/tenants/:id/clone", superOnly, wrap((req) => {
    const t = tenantOf(req);
    const name = String(req.body?.name || "").trim();
    if (!name) throw new Error("اسم المحل الجديد مطلوب");
    const copy = structuredClone({ type: t.type, knowledge: t.knowledge || {}, booking: t.booking || null, commentMode: t.commentMode || "auto", products: (t.products || []).map((p) => cleanProduct({ ...p, id: "" })), learned: t.learned || [] });
    const n = db.saveTenant({ ...copy, name, botEnabled: false, followupEnabled: true, channels: {}, secrets: {}, telegramChatId: "" });
    return { id: n.id };
  }));

  // ---------- المنتجات ----------
  r.put("/tenants/:id/products", wrap((req) => {
    const t = tenantOf(req);
    const current = new Map((t.products || []).map((p) => [p.id, p]));
    // إذا الكمية ما تغيرت باللوحة نخلي كمية السيرفر: ممكن انباع منه والجدول مفتوح
    const list = (Array.isArray(req.body?.products) ? req.body.products : []).map((p) => {
      const now = current.get(p.id);
      return cleanProduct(now && p.stockWas !== undefined && String(p.stock) === String(p.stockWas) ? { ...p, stock: now.stock } : p);
    });
    if (list.length > 2000) throw new Error("الحد 2000 منتج");
    db.saveTenant({ id: t.id, products: list });
    return { products: list };
  }));
  r.post("/tenants/:id/products/import", wrap((req) => {
    const t = tenantOf(req);
    const incoming = parseProducts(req.body?.text);
    if (!incoming.length) throw new Error("ما لگيت منتجات. كل سطر: الاسم | السعر | الكمية | الخيارات | الوصف");
    // نفس الاسم = تحديث، مو تكرار
    const byName = new Map((t.products || []).map((p) => [p.name, p]));
    for (const p of incoming) byName.set(p.name, { ...p, id: byName.get(p.name)?.id || p.id });
    const products = [...byName.values()];
    if (products.length > 2000) throw new Error("الحد 2000 منتج");
    db.saveTenant({ id: t.id, products });
    return { products, imported: incoming.length };
  }));

  // ---------- الحجز ----------
  r.put("/tenants/:id/booking", wrap((req) => {
    const booking = cleanBooking(req.body);
    if (booking.enabled && !Object.keys(booking.days).length) throw new Error("حدد دوام يوم واحد على الأقل");
    db.saveTenant({ id: tenantOf(req).id, booking });
    return booking;
  }));
  r.get("/tenants/:id/slots", wrap((req) => freeSlots(tenantOf(req), String(req.query.date || localDate(Date.now())))));

  // ---------- ربط الحسابات ----------
  r.post("/tenants/:id/connect/:platform", wrap(async (req) => {
    const t = tenantOf(req);
    if (!["instagram", "facebook", "tiktok"].includes(req.params.platform)) throw new Error("هاي المنصة ما تنربط من هنا");
    const profileId = await social.ensureProfile(t);
    db.saveTenant({ id: t.id, social: { ...(t.social || {}), profileId } });
    const base = publicUrl();
    return { url: await social.connectUrl(profileId, req.params.platform, base ? `${base}/connected.html` : "") };
  }));
  r.post("/tenants/:id/accounts/sync", wrap((req) => syncAccounts(tenantOf(req))));
  r.post("/social/webhook", superOnly, wrap(async () => {
    if (!publicUrl()) throw new Error("PUBLIC_URL مو محدد");
    await social.ensureWebhook(`${publicUrl()}/webhook/social`);
  }));

  // ---------- التعليقات ----------
  r.get("/comments", (req, res) => res.json(req.query.tenantId ? db.listComments(req.query.tenantId).slice(0, 200) : []));
  r.post("/comments/:id/send", wrap((req) =>
    sendCommentReply(req.params.id, { publicReply: String(req.body?.publicReply || "").trim().slice(0, 1000), privateMessage: String(req.body?.privateMessage || "").trim().slice(0, 1000) })
  ));
  r.post("/comments/:id/ignore", wrap((req) => db.updateComment(req.params.id, { status: "ignored" })));

  // ---------- النشر ----------
  r.get("/posts", (req, res) => res.json(req.query.tenantId ? db.listPosts(req.query.tenantId).slice(0, 100) : []));
  r.post("/posts", wrap((req) => {
    const t = db.getTenant(req.body?.tenantId);
    if (!t) throw new Error("المحل مو موجود");
    return publish(t, req.body);
  }));
  r.post("/posts/:id/refresh", wrap((req) => refreshPost(req.params.id)));
  r.post("/posts/:id/cancel", wrap((req) => cancelPost(req.params.id)));
  r.post("/posts/:id/done", wrap((req) => markManualDone(req.params.id)));
  r.post("/captions", wrap((req) => {
    const t = db.getTenant(req.body?.tenantId);
    const about = String(req.body?.about || "").trim();
    const platforms = [...new Set(req.body?.platforms || [])].filter((p) => PUBLISH_PLATFORMS.includes(p));
    if (!t) throw new Error("المحل مو موجود");
    if (!about || !platforms.length) throw new Error("اكتب عن شنو الفيديو واختار المنصات");
    return writeCaptions({ tenant: t, about, platforms });
  }));
  // الملف يجي خام بجسم الطلب ويتمرر مباشرة للتخزين
  r.post("/media", wrap((req) => {
    const contentType = (req.get("content-type") || "").split(";")[0];
    const size = Number(req.get("content-length"));
    if (!["video/mp4", "video/quicktime", "image/jpeg", "image/png"].includes(contentType)) throw new Error("النوع لازم MP4 أو MOV أو JPG أو PNG");
    if (!size || size > MAX_UPLOAD) throw new Error("حجم الملف لازم أقل من 500MB");
    let filename = "upload";
    try {
      filename = decodeURIComponent(req.get("x-filename") || "upload").replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-100);
    } catch {}
    return social.uploadMedia({ filename, contentType, size, stream: Readable.toWeb(req) });
  }));
  return r;
}
