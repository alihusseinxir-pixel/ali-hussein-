// تجربة الموقع باسم عيادة الزائر: نبني عيادة مؤقتة من اختياراته.
// النص الحر الوحيد هو الاسم، والباقي من قوائم ثابتة، حتى محد يكتب تعليمات للنظام من الموقع.
import crypto from "node:crypto";
import * as db from "./db.js";

const TYPES = {
  beauty: { label: "عيادة تجميل", services: ["استشارة تجميل", "ليزر", "تنظيف بشرة", "بوتوكس وفيلر"] },
  dental: { label: "عيادة أسنان", services: ["كشف أسنان", "تنظيف", "تبييض", "تقويم"] },
  medical: { label: "عيادة طبية", services: ["كشف طبي", "مراجعة", "جلدية", "تغذية"] },
};
const TTL = 2 * 3600_000;
const hour = (v, min, max, def) => (Number.isInteger(v) && v >= min && v <= max ? v : def);
const hh = (h) => `${String(h).padStart(2, "0")}:00`;

export function cleanClinic(c) {
  const type = Object.hasOwn(TYPES, c?.type) ? c.type : "beauty";
  const name = String(c?.name || "").replace(/[^\p{L}\p{M}\p{N} .&'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  if (name.length < 2) return null;
  const all = TYPES[type].services;
  const picked = all.filter((_, i) => Array.isArray(c.services) && c.services.includes(i));
  return { name, type, services: picked.length ? picked : all, from: hour(c.from, 8, 17, 14), to: hour(c.to, 18, 23, 21) };
}

export function guestTenant(input, sid) {
  const c = cleanClinic(input);
  if (!c || !sid) return null;
  const id = db.GUEST + crypto.createHash("sha256").update(JSON.stringify([c, sid])).digest("hex").slice(0, 16);
  const found = db.getTenant(id);
  if (found) {
    found.seenAt = Date.now();
    return found;
  }
  db.pruneGuests(TTL, 200);
  const days = Object.fromEntries([0, 1, 2, 3, 4, 6].map((d) => [d, [hh(c.from), hh(c.to)]]));
  return db.addGuestTenant({
    id,
    seenAt: Date.now(),
    name: c.name,
    type: "clinic",
    botEnabled: true,
    followupEnabled: false,
    channels: {},
    products: [],
    booking: { enabled: true, slotMinutes: 60, capacity: 2, leadMinutes: 60, maxDays: 30, days },
    knowledge: {
      description: `${TYPES[c.type].label}. هاي محادثة تجربة من موقع شتأمر.`,
      hours: `يومياً عدا الجمعة، من ${hh(c.from)} إلى ${hh(c.to)}.`,
      menu: c.services.map((s) => `- ${s}`).join("\n"),
      faq: "س: شكد السعر؟\nج: الأسعار يأكدها فريق العيادة. تحب أرتبلك موعد؟\n\nس: عندي حساسية أو حمل أو آخذ علاج، تناسبني الجلسة؟\nج: هذا يقرره الطبيب. نحول سؤالك إله، أو نحجزلك استشارة.\n\nس: وين موقعكم؟\nج: العنوان يدزه إلك فريق العيادة.",
      policies: "لا تذكر أي سعر ولا عنوان ولا اسم طبيب، لأنهم مو مكتوبين هنا.",
    },
  });
}
