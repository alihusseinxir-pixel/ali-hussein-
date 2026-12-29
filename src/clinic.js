// لوحة العيادة: مواعيد ومراجعين ومحادثات بشكل جاهز للعرض. نفس اللوحة تشتغل للعيادة الحقيقية ولصفحة التجربة.
import * as db from "./db.js";
import { parseMenu, matchItem } from "./pricing.js";
import { filledOnly } from "./templates.js";
import { at, localDate, localTime, slotStart, freeSlots, describe } from "./booking.js";

export const VISIT_STATUS = ["confirmed", "done", "no_show", "cancelled"];
const fail = (message, code = 400) => Object.assign(new Error(message), { code });

/** الخدمات مجموعات مثل ما مكتوبة: عنوان، وتحته «- الخدمة: السعر» */
export function serviceGroups(menu) {
  const groups = [];
  for (const line of filledOnly(menu).split("\n")) {
    const [item] = parseMenu(line);
    if (item) {
      if (!groups.length) groups.push({ title: "", items: [] });
      groups.at(-1).items.push({ name: item.name, price: item.price });
    } else if (line.trim()) groups.push({ title: line.trim().replace(/[:：]$/, ""), items: [] });
  }
  return groups.filter((g) => g.items.length);
}

export function appointmentView(tenant, o) {
  const menu = parseMenu(filledOnly(tenant.knowledge?.menu));
  const found = matchItem(menu, o.summary);
  const sure = found && (found.key.includes(matchKey(o.summary)) || matchKey(o.summary).includes(found.base));
  return {
    id: o.id, ref: o.id.slice(-6), name: o.customer_name || "", phone: o.phone || "", service: o.summary || "",
    price: Number(o.total) || (sure ? found.price : 0), date: localDate(o.bookingAt), time: localTime(o.bookingAt),
    status: o.status === "new" ? "confirmed" : o.status, notes: o.notes || "", source: o.channel, createdAt: o.createdAt, conversationId: o.conversationId || "",
  };
}
const matchKey = (s) => parseMenu(`${String(s || "").replace(/[:：=]/g, " ")}: 1`)[0]?.key || "\0";

const conversationView = (c) => ({
  id: c.id, name: c.profile?.name || c.customerName || "", phone: c.profile?.phone || "", channel: c.channel, mode: c.mode, reason: c.handoffReason || "",
  urgent: c.urgency === "high", unread: c.unread || 0, at: c.updatedAt, last: c.lastMessage ? { role: c.lastMessage.role, text: c.lastMessage.text } : null,
});

/** mine: بصفحة التجربة نعرض بس محادثات ومواعيد نفس الزائر */
export function panelData(tenant, { mine } = {}) {
  const own = (x) => !mine || mine.has(x.customerId);
  const b = tenant.booking || {};
  return {
    clinic: { id: tenant.id, name: tenant.name, hours: filledOnly(tenant.knowledge?.hours), location: filledOnly(tenant.knowledge?.location), policies: filledOnly(tenant.knowledge?.policies), services: serviceGroups(tenant.knowledge?.menu) },
    booking: { slotMinutes: b.slotMinutes || 30, capacity: b.capacity || 1, days: b.days || {} },
    now: { date: localDate(Date.now()), time: localTime(Date.now()) },
    appointments: db.listOrders(tenant.id).filter((o) => o.bookingAt && own(o)).map((o) => appointmentView(tenant, o)),
    conversations: db.listConversations(tenant.id).filter((c) => c.lastMessage && own(c)).slice(0, 200).map((c) => ({ ...conversationView(c), ...(mine ? { messages: messagesView(c.id) } : {}) })),
  };
}
export const messagesView = (id) => db.listMessages(id, 500).map(({ id, role, text, at }) => ({ id, role, text, at }));

// الموظف يگدر يحجز بأي وقت ضمن الدوام، حتى الوقت الجاري هسه
const staffTenant = (t) => ({ ...t, booking: { ...t.booking, leadMinutes: -(t.booking?.slotMinutes || 30), maxDays: 365 } });
function slot(tenant, date, time, test) {
  if (!tenant.booking?.enabled) throw fail("الحجز مو مفعل لهاي العيادة");
  const t = staffTenant(tenant);
  const ms = slotStart(t, date, time, { test });
  if (!ms) throw fail(freeSlots(t, date, { test }).reason || "هذا الوقت محجوز أو خارج الدوام");
  return ms;
}
const text = (v, n) => String(v ?? "").trim().slice(0, n);

export function createAppointment(tenant, input, { channel = "manual", customerId = "" } = {}) {
  const name = text(input.name, 80), phone = text(input.phone, 30);
  if (!name) throw fail("اكتب اسم المراجع");
  if (phone && !/^[+\d\s-]{7,20}$/.test(phone)) throw fail("رقم الموبايل مو صحيح");
  const bookingAt = slot(tenant, input.date, input.time, db.TEST_CHANNELS.has(channel));
  return db.addOrder({
    tenantId: tenant.id, channel, customerId, kind: "appointment", status: "confirmed", summary: text(input.service, 120) || "موعد", total: 0,
    customer_name: name, phone, address: "", when: describe(input.date, input.time), bookingAt, notes: text(input.notes, 500), upsell_accepted: false,
  });
}

export function changeAppointment(tenant, order, input) {
  if (!order?.bookingAt || order.tenantId !== tenant.id) throw fail("الموعد مو موجود", 404);
  const test = db.TEST_CHANNELS.has(order.channel);
  const patch = {};
  if (input.status !== undefined) {
    if (!VISIT_STATUS.includes(input.status)) throw fail("حالة غير معروفة");
    patch.status = input.status;
  }
  const date = input.date || localDate(order.bookingAt), time = input.time || localTime(order.bookingAt);
  const moved = date !== localDate(order.bookingAt) || time !== localTime(order.bookingAt);
  // الموعد الملغي ممكن وقته انحجز لغيره
  const revived = order.status === "cancelled" && patch.status && patch.status !== "cancelled" && order.bookingAt > Date.now();
  if (moved || revived) {
    patch.bookingAt = slot(tenant, date, time, test);
    patch.when = describe(date, time);
  }
  if (input.notes !== undefined) patch.notes = text(input.notes, 500);
  return db.updateOrder(order.id, patch);
}

// ---------- بيانات وهمية للوحة التجربة ----------
const PEOPLE = ["سارة أحمد", "مريم علي", "زينب حسن", "نور محمد", "رقية كريم", "حسين عباس", "دعاء سالم", "آية جاسم", "مصطفى رعد", "هبة قاسم", "شهد وليد", "علي ماجد", "رنا فاضل", "تبارك حيدر"];
const NOTES = ["", "", "", "أول زيارة", "تفضل العصر", "بشرة حساسة", ""];
function random(seed) {
  let x = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (n) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), Math.floor((x / 2 ** 32) * n));
}

/** تتولد من التاريخ، فتبقى نفسها كل ما تنفتح اللوحة وما تنحفظ بقاعدة البيانات */
export function sampleData(tenant, now = Date.now()) {
  const DAY = 86_400_000, step = tenant.booking.slotMinutes * 60_000;
  const services = serviceGroups(tenant.knowledge.menu).flatMap((g) => g.items);
  const appointments = [];
  for (let i = -21; i <= 14; i++) {
    const date = localDate(now + i * DAY);
    const range = tenant.booking.days[new Date(`${date}T12:00:00Z`).getUTCDay()];
    if (!range) continue;
    const r = random(date + tenant.id.length);
    const slots = Math.floor((at(date, range[1]) - at(date, range[0])) / step);
    const used = new Set(), seen = new Set();
    for (let k = 6 + r(4) - (i > 5 ? 4 : 0); k > 0; k--) {
      const s = r(slots), p = r(PEOPLE.length);
      if (used.has(s) || seen.has(p)) continue;
      used.add(s), seen.add(p);
      const ms = at(date, range[0]) + s * step, sv = services[r(services.length)], luck = r(100);
      const past = ms + step < now;
      const id = `sample-${date}-${s}`;
      appointments.push({
        id, ref: (0x100000 + r(0xefffff)).toString(16), sample: true, name: PEOPLE[p], phone: `0770 000 00${String(p + 10)}`, service: sv.name, price: sv.price, date, time: localTime(ms),
        status: past ? (luck < 86 ? "done" : luck < 94 ? "no_show" : "cancelled") : luck > 95 ? "cancelled" : "confirmed",
        notes: NOTES[r(NOTES.length)], source: ["whatsapp", "instagram", "instagram", "messenger", "manual"][r(5)], createdAt: new Date(Math.min(ms - (1 + r(4)) * DAY, now - r(300) * 60_000)).toISOString(), conversationId: "",
      });
    }
  }
  const thread = (id, p, channel, mode, reason, minutes, lines) => {
    const messages = lines.map(([role, t], n) => ({ id: `${id}-${n}`, role, text: t, at: new Date(now - (minutes + (lines.length - n)) * 60_000).toISOString() }));
    const last = messages.filter((m) => m.role !== "note").at(-1);
    return { id, sample: true, name: PEOPLE[p], phone: `0770 000 00${p + 10}`, channel, mode, reason, urgent: false, unread: mode === "human" ? 1 : 0, at: messages.at(-1).at, last, messages };
  };
  return {
    appointments,
    conversations: [
      thread("sample-c1", 0, "instagram", "human", "المراجعة حامل وتسأل عن الليزر، يحتاج رأي الطبيب", 12, [["customer", "هلو، آني حامل بالشهر الرابع، يصير أسوي ليزر؟"], ["bot", "أهلاً وسهلاً 🌹 هذا السؤال يقرره الطبيب. حولته إله، وموظف العيادة يتواصل وياچ قريباً."], ["note", "تحولت المحادثة لموظف"]]),
      thread("sample-c2", 5, "whatsapp", "bot", "", 95, [["customer", "بيش تنظيف البشرة؟"], ["bot", "تنظيف البشرة العميق 45,000 دينار، وياخذ حوالي 45 دقيقة. تحب أحجزلك؟"], ["customer", "بعدين إن شاء الله"], ["bot", "براحتك 🌹 إحنا موجودين بأي وقت."]]),
    ],
  };
}
