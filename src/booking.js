// الحجز التلقائي: يعرف الأوقات الفارغة من جدول المحل، ويثبت الموعد بدون ما يحجز نفس الوقت مرتين.
import * as db from "./db.js";

// العراق وقطر والسعودية والكويت كلها +03:00 بدون توقيت صيفي
const OFFSET = process.env.BUSINESS_UTC_OFFSET || "+03:00";
const MIN = 60_000, DAY = 24 * 60 * MIN;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DAY_NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export const at = (date, time) => Date.parse(`${date}T${time}:00${OFFSET}`);
const shift = () => at("1970-01-01", "00:00") * -1;
export const localDate = (ms) => new Date(ms + shift()).toISOString().slice(0, 10);
export const localTime = (ms) => new Date(ms + shift()).toISOString().slice(11, 16);
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

export function cleanBooking(b = {}) {
  const int = (v, def, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || def)));
  const days = {};
  for (let d = 0; d < 7; d++) {
    const r = b.days?.[d];
    if (r && HHMM.test(r[0]) && HHMM.test(r[1]) && r[0] !== r[1]) days[d] = [r[0], r[1]];
  }
  return {
    enabled: Boolean(b.enabled),
    slotMinutes: int(b.slotMinutes, 30, 10, 480),
    capacity: int(b.capacity, 1, 1, 200),
    leadMinutes: int(b.leadMinutes, 60, 0, 10080),
    maxDays: int(b.maxDays, 30, 1, 120),
    days,
    reminders: cleanReminders(b.reminders),
  };
}

/** التذكير: الأول قبل الموعد بيوم عادة، والثاني (0 = بدونه) قبله بساعتين */
export function cleanReminders(r = {}) {
  const num = (v, def, min, max) => (v === "" || v == null || Number.isNaN(Number(v)) ? def : Math.min(max, Math.max(min, Math.round(Number(v)))));
  const hoursBefore = num(r?.hoursBefore, 24, 3, 72);
  return {
    enabled: Boolean(r?.enabled),
    hoursBefore,
    secondHours: Math.min(hoursBefore - 1, num(r?.secondHours, 2, 0, 12)),
    template: /^[a-z0-9_]{1,512}$/.test(r?.template || "") ? r.template : "appointment_reminder",
  };
}

export const bookedAt = (tenantId, test, startMs) =>
  db.listOrders(tenantId).filter((o) => o.bookingAt === startMs && o.status !== "cancelled" && db.TEST_CHANNELS.has(o.channel) === test).length;

/** يرجع { slots: ["10:00", ...], reason } */
export function freeSlots(tenant, date, { test = false, now = Date.now() } = {}) {
  const b = tenant.booking;
  if (!b?.enabled) return { slots: [], reason: "الحجز مو مفعل" };
  if (!validDate(date)) return { slots: [], reason: "التاريخ لازم بصيغة YYYY-MM-DD" };
  if (at(date, "00:00") > now + b.maxDays * DAY) return { slots: [], reason: `الحجز مفتوح لحد ${b.maxDays} يوم بس` };
  const range = b.days[weekday(date)];
  if (!range) return { slots: [], reason: `${DAY_NAMES[weekday(date)]} ماكو دوام` };
  const open = at(date, range[0]);
  let close = at(date, range[1]);
  if (close <= open) close += DAY; // دوام يعبر نص الليل
  const slots = [];
  for (let s = open; s + b.slotMinutes * MIN <= close; s += b.slotMinutes * MIN) {
    if (s < now + b.leadMinutes * MIN) continue;
    if (bookedAt(tenant.id, test, s) < b.capacity) slots.push(localTime(s));
  }
  return { slots, reason: slots.length ? "" : "كل الأوقات محجوزة أو فاتت بهذا اليوم" };
}

/** أول يوم بيه وقت فارغ بعد التاريخ المطلوب */
export function nextFreeDay(tenant, date, opts = {}) {
  const from = validDate(date) ? at(date, "12:00") : opts.now || Date.now();
  for (let i = 1; i <= 14; i++) {
    const d = localDate(from + i * DAY);
    const { slots } = freeSlots(tenant, d, opts);
    if (slots.length) return { date: d, slots };
  }
  return null;
}

/** يرجع وقت البداية بالملي ثانية إذا الموعد فارغ، أو null */
export function slotStart(tenant, date, time, opts) {
  if (!HHMM.test(time || "") || !freeSlots(tenant, date, opts).slots.includes(time)) return null;
  const range = tenant.booking.days[weekday(date)];
  const ms = at(date, time);
  return ms < at(date, range[0]) ? ms + DAY : ms;
}

export const describe = (date, time) => `${DAY_NAMES[weekday(date)]} ${date} الساعة ${time}`;
export const today = (now = Date.now()) => localDate(now);
