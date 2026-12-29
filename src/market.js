// منصة العروض: الناس يسجلون بموافقتهم، والعيادة تعلن للمهتمين بدون ما تشوف أسماءهم ولا أرقامهم.
// العيادة تاخذ الاسم والرقم بس من الشخص اللي طلب عرضها.
import crypto from "node:crypto";
import * as db from "./db.js";
import { filledOnly } from "./templates.js";
import { INTERESTS, AREAS, matches, phoneOk, cleanPhone, isLive } from "../public/offers/market.js";

const fail = (message, code = 400) => Object.assign(new Error(message), { code });
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const pick = (list, allowed) => [...new Set(Array.isArray(list) ? list : [])].filter((x) => allowed.includes(x));

export const isOpen = () => Boolean(db.market().open);
export const setOpen = (open) => { db.market().open = Boolean(open); db.touch(); };

// ---------- الناس ----------
export const memberBy = (token) => (token ? db.market().members.find((m) => m.token === hash(token)) || null : null);
function profile(input) {
  const interests = pick(input.interests, INTERESTS);
  if (!interests.length) throw fail("اختار شي واحد يهمك على الأقل");
  if (!AREAS.includes(input.area)) throw fail("اختار منطقتك");
  return { interests, area: input.area };
}
export function join(input) {
  const p = profile(input), name = text(input.name, 60);
  if (!name) throw fail("اكتب اسمك");
  if (!phoneOk(input.phone)) throw fail("اكتب رقم موبايل عراقي صحيح");
  if (input.adult !== true) throw fail("التسجيل لعمر 18 أو أكثر");
  if (input.consent !== true) throw fail("نحتاج موافقتك حتى نحفظ معلوماتك");
  const token = crypto.randomBytes(24).toString("base64url"), at = new Date().toISOString();
  db.market().members.push({ id: db.newId("mem"), token: hash(token), name, phone: cleanPhone(input.phone), ...p, consentAt: at, at, seen: [] });
  db.touch();
  return token;
}
export function editMember(m, input) { Object.assign(m, profile(input)); db.touch(); }
export function removeMember(id) {
  const k = db.market();
  if (!k.members.some((m) => m.id === id)) throw fail("مو موجود", 404);
  k.members = k.members.filter((m) => m.id !== id);
  k.leads = k.leads.filter((l) => l.memberId !== id);
  db.touch();
}
const publicAd = (ad) => { const t = db.getTenant(ad.tenantId); return { id: ad.id, clinic: t?.name || "", place: filledOnly(t?.knowledge?.location), interest: ad.interest, title: ad.title, text: ad.text, price: ad.price, until: ad.until }; };
export function offersFor(m) {
  const k = db.market(), ads = k.ads.filter((a) => isLive(a) && db.getTenant(a.tenantId) && matches(a, m));
  const fresh = ads.filter((a) => !m.seen.includes(a.id));
  if (fresh.length) {
    for (const a of fresh) a.views = (a.views || 0) + 1;
    m.seen = [...m.seen, ...fresh.map((a) => a.id)].slice(-500);
    db.touch();
  }
  return { me: { name: m.name, area: m.area, interests: m.interests }, ads: ads.map((a) => ({ ...publicAd(a), asked: k.leads.some((l) => l.adId === a.id && l.memberId === m.id) })).reverse() };
}
export function want(m, adId) {
  const k = db.market(), ad = k.ads.find((a) => a.id === adId);
  if (!ad || !isLive(ad)) throw fail("هذا العرض انتهى", 404);
  if (k.leads.some((l) => l.adId === ad.id && (l.memberId === m.id || l.phone === m.phone))) return null;
  const lead = { id: db.newId("led"), adId: ad.id, tenantId: ad.tenantId, memberId: m.id, name: m.name, phone: m.phone, at: new Date().toISOString(), done: false };
  k.leads.push(lead);
  db.touch();
  return { lead, ad };
}

// ---------- العيادة ----------
/** عدد بس. الأعداد الصغيرة ما تنعرض حتى ما ينعرف منو الشخص */
export function reach(interest, areas) {
  const n = new Set(db.market().members.filter((m) => matches({ interest, areas: pick(areas, AREAS) }, m)).map((m) => m.phone)).size;
  return n && n < 5 ? "أقل من 5" : n;
}
export function clinicAds(tenant) {
  const k = db.market();
  return {
    ads: k.ads.filter((a) => a.tenantId === tenant.id).reverse().map((a) => ({ ...a, tenantId: undefined, status: a.status === "live" && !isLive(a) ? "ended" : a.status })),
    leads: k.leads.filter((l) => l.tenantId === tenant.id).reverse().slice(0, 500).map(({ id, adId, name, phone, at, done }) => ({ id, adId, name, phone, at, done })),
  };
}
export function createAd(tenant, input) {
  const title = text(input.title, 70);
  if (!INTERESTS.includes(input.interest)) throw fail("اختار نوع الخدمة");
  if (!title) throw fail("اكتب عنوان الإعلان");
  const k = db.market();
  if (k.ads.filter((a) => a.tenantId === tenant.id && (a.status === "pending" || isLive(a))).length >= 10) throw fail("عندك 10 إعلانات شغالة. أوقف واحد أول");
  const length = Math.min(60, Math.max(1, Math.round(Number(input.days) || 14)));
  k.ads.push({ id: db.newId("ad"), tenantId: tenant.id, interest: input.interest, title, text: text(input.text, 240), price: Math.max(0, Math.round(Number(input.price) || 0)), areas: pick(input.areas, AREAS), days: length, until: new Date(Date.now() + length * 864e5).toISOString(), status: "pending", views: 0, at: new Date().toISOString() });
  db.touch();
}
export function stopAd(tenant, id) {
  const ad = db.market().ads.find((a) => a.id === id && a.tenantId === tenant.id);
  if (!ad) throw fail("الإعلان مو موجود", 404);
  ad.status = "ended";
  db.touch();
}
export function closeLead(tenant, id) {
  const lead = db.market().leads.find((l) => l.id === id && l.tenantId === tenant.id);
  if (!lead) throw fail("الطلب مو موجود", 404);
  lead.done = true;
  db.touch();
}

// ---------- الإدارة ----------
export function overview() {
  const k = db.market();
  return { open: isOpen(), members: k.members.map(({ id, name, phone, area, interests, at }) => ({ id, name, phone, area, interests, at })).reverse(), ads: k.ads.map((a) => ({ ...publicAd(a), areas: a.areas, status: a.status === "live" && !isLive(a) ? "ended" : a.status, views: a.views, leads: k.leads.filter((l) => l.adId === a.id).length })).reverse() };
}
export function reviewAd(id, status) {
  const ad = db.market().ads.find((a) => a.id === id);
  if (!ad) throw fail("الإعلان مو موجود", 404);
  if (!["live", "rejected"].includes(status)) throw fail("حالة غير معروفة");
  // المدة تبدي من الموافقة، حتى الانتظار ما ينحسب على العيادة
  if (status === "live" && ad.status === "pending") ad.until = new Date(Date.now() + ad.days * 864e5).toISOString();
  ad.status = status;
  db.touch();
}
