// «هدية لصديق»: كل مراجع زار العيادة ياخذ رابط هدية، يدزه لصديقه، والصديق يحجز منه مباشرة.
import crypto from "node:crypto";
import * as db from "./db.js";
import { filledOnly } from "./templates.js";
import { createAppointment } from "./clinic.js";
import { personKey } from "../public/panel/sales.js";
import { freeSlots, localDate } from "./booking.js";

const DAY = 86_400_000;
const PER_CARD = 3; // كل بطاقة لثلاث أصدقاء
const fail = (message, code = 400) => Object.assign(new Error(message), { code });
export const DEMO_GIFT = { title: "استشارة تجميل مجانية", days: 30 };
const keyOf = (o) => personKey({ phone: o.phone, name: o.customer_name, id: o.id });
/** الاسم الأول بس يظهر للصديق */
export const firstName = (name) => String(name || "").trim().split(/\s+/).slice(0, /^(عبد|أبو|ابو|أم|ام)\s/.test(String(name).trim()) ? 2 : 1).join(" ");

export function giftFor(tenant, key) {
  if (!tenant.sales?.gift?.title) throw fail("اكتب الهدية من الإعداد أول");
  const visit = db.listOrders(tenant.id).find((o) => o.bookingAt && o.status === "done" && keyOf(o) === key);
  if (!visit) throw fail("الهدية لمراجع زار العيادة", 404);
  const gifts = tenant.sales.gifts || [];
  const old = gifts.find((g) => g.key === key && Date.now() - Date.parse(g.at) < (tenant.sales.gift.days / 2) * DAY);
  if (old) return old;
  const gift = { code: crypto.randomBytes(6).toString("base64url"), key, name: firstName(visit.customer_name), at: new Date().toISOString(), opens: 0 };
  db.saveTenant({ id: tenant.id, sales: { ...tenant.sales, gifts: [...gifts, gift].slice(-5000) } });
  return gift;
}

export function findGift(code, demoTenant) {
  if (code === "demo") return demoTenant ? { tenant: demoTenant, gift: { code, name: "سارة" }, offer: DEMO_GIFT, demo: true } : null;
  for (const tenant of db.listTenants()) {
    const gift = tenant.sales?.gifts?.find((g) => g.code === code);
    if (gift) return tenant.sales.gift?.title ? { tenant, gift, offer: tenant.sales.gift } : null;
  }
  return null;
}
const bookings = ({ tenant, gift }) => db.listOrders(tenant.id).filter((o) => o.gift === gift.code && o.status !== "cancelled");
function closed(f) {
  if (f.demo) return "";
  if (Date.now() - Date.parse(f.gift.at) > f.offer.days * DAY) return "انتهت مدة هاي الهدية";
  if (bookings(f).length >= PER_CARD) return "هاي الهدية انحجزت كلها";
  return "";
}

export function giftInfo(f, clinicName) {
  if (!f.demo) {
    f.gift.opens = (f.gift.opens || 0) + 1;
    db.saveTenant({ id: f.tenant.id, sales: f.tenant.sales });
  }
  const days = [];
  for (let i = 0; i <= 14 && days.length < 6; i++) {
    const date = localDate(Date.now() + i * DAY), { slots } = freeSlots(f.tenant, date, { test: !!f.demo });
    if (slots.length) days.push({ date, slots });
  }
  return { from: f.gift.name, title: f.offer.title, clinic: clinicName, location: filledOnly(f.tenant.knowledge?.location), closed: closed(f), days, demo: !!f.demo };
}

export function bookGift(f, input, customerId = "") {
  const reason = closed(f);
  if (reason) throw fail(reason);
  const phone = String(input.phone || "").replace(/\D/g, "").slice(-10);
  if (phone.length < 9) throw fail("اكتب رقم موبايل صحيح");
  if (!f.demo && bookings(f).some((o) => keyOf(o) === phone)) throw fail("هذا الرقم حجز هاي الهدية");
  // الصديق يحجز ضمن أوقات الحجز العادية، مو أوقات الموظف
  if (!freeSlots(f.tenant, input.date, { test: !!f.demo }).slots.includes(input.time)) throw fail("هذا الوقت انحجز، اختار غيره");
  // ما نگول للصديق إذا الرقم مسجل، بس العيادة تعرف
  const known = db.listOrders(f.tenant.id).some((o) => o.bookingAt && !db.TEST_CHANNELS.has(o.channel) && keyOf(o) === phone);
  const order = createAppointment(f.tenant, { ...input, service: `هدية: ${f.offer.title}`, notes: `هدية من ${f.gift.name}${known && !f.demo ? ". هذا الرقم مراجع سابق" : ""}` }, { channel: f.demo ? "demo" : "gift", customerId });
  return db.updateOrder(order.id, { gift: f.gift.code });
}
