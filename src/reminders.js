// تذكير المواعيد: نذكّر المراجع قبل موعده، ونسجل جوابه (يأكد، يأجل، يلغي)، والملغي يفرغ وقته لغيره.
// إذا المراجع راسلنا خلال 24 ساعة نكمل بنفس المحادثة. بعدها المنصات تمنع الرسائل العادية،
// فنرسل قالب واتساب معتمد من Meta، وإذا واتساب مو مربوط نبلغ العيادة تتصل بيه.
import * as db from "./db.js";
import { deliver, tokenFor } from "./engine.js";
import { sendTemplate } from "./channels/whatsapp.js";
import { notifyText } from "./notify.js";
import { localDate, localTime, DAY_NAMES, slotStart, describe } from "./booking.js";

const HOUR = 3600_000;
const WINDOW_MS = 23 * HOUR;
const QUIET = [9, 22]; // ما نزعج المراجع قبل 9 الصبح أو بعد 10 بالليل
export const CONFIRM = "أأكد الحضور", MOVE = "أريد أأجله", CANCEL = "ألغي الموعد";
const BUTTONS = [CONFIRM, MOVE, CANCEL];

/** يحول الرقم لصيغة واتساب الدولية: 0770 123 4567 ← 9647701234567 */
export function waNumber(phone) {
  const latin = String(phone || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  let d = latin.replace(/\D/g, "").replace(/^00/, "");
  if (/^07\d{9}$/.test(d)) d = "964" + d.slice(1);
  else if (/^7\d{9}$/.test(d)) d = "964" + d;
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}

/** «باجر الأربعاء 30/12 الساعة 4:30 مساءً» */
export function friendlyWhen(ms, now = Date.now()) {
  const date = localDate(ms), [h, m] = localTime(ms).split(":").map(Number);
  const rel = date === localDate(now) ? "اليوم " : date === localDate(now + 24 * HOUR) ? "باجر " : "";
  const [, mo, d] = date.split("-").map(Number);
  const day = DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()];
  return `${rel}${day} ${d}/${mo} الساعة ${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "صباحاً" : "مساءً"}`;
}

const isUpcoming = (o, now) => o.kind === "appointment" && o.bookingAt > now && ["new", "confirmed"].includes(o.status);

/** المواعيد الجاية لصاحب هاي المحادثة بس (حتى محد يلغي موعد غيره) */
export function upcomingFor(conversation, now = Date.now()) {
  return db
    .listOrders(conversation.tenantId)
    .filter((o) => isUpcoming(o, now) && (o.conversationId === conversation.id || o.reminderConversationId === conversation.id))
    .sort((a, b) => a.bookingAt - b.bookingAt);
}

export function dueReminders(now = Date.now()) {
  const hour = Number(localTime(now).slice(0, 2));
  if (hour < QUIET[0] || hour >= QUIET[1]) return [];
  const due = [];
  for (const o of db.listOrders()) {
    if (!isUpcoming(o, now) || db.TEST_CHANNELS.has(o.channel)) continue;
    const tenant = db.getTenant(o.tenantId);
    const r = tenant?.booking?.reminders;
    if (!r?.enabled || tenant.botEnabled === false) continue;
    const left = o.bookingAt - now;
    // المدة بين الحجز والموعد: اللي حجز قبل شوية ما يحتاج تذكير بنفس اللحظة
    const notice = o.bookingAt - Date.parse(o.bookedAt || o.createdAt);
    const second = r.secondHours * HOUR;
    if (second && left <= second) {
      if (!o.reminder2At && notice > second + HOUR) due.push({ tenant, order: o, stage: 2 });
    } else if (left <= r.hoursBefore * HOUR && !o.reminder1At && notice > r.hoursBefore * HOUR) {
      due.push({ tenant, order: o, stage: 1 });
    }
  }
  return due;
}

const lastCustomerAt = (conversationId) => {
  const m = db.listMessages(conversationId, 500).filter((x) => x.role === "customer").at(-1);
  return m ? Date.parse(m.at) : 0;
};

/** يرجع طريقة الوصول: chat = المحادثة مفتوحة، template = قالب واتساب، أو null */
function route(tenant, order, now) {
  for (const id of [order.reminderConversationId, order.conversationId]) {
    const c = id && db.getConversation(id);
    if (c && now - lastCustomerAt(c.id) < WINDOW_MS) return { via: "chat", conversation: c };
  }
  const to = waNumber(order.phone);
  if (!to || !tenant.channels?.whatsapp || !tokenFor(tenant, "whatsapp")) return null;
  return { via: "template", to, conversation: db.getOrCreateConversation({ tenantId: tenant.id, channel: "whatsapp", customerId: to, customerName: order.customer_name }) };
}

async function callPatient(tenant, order, why) {
  await notifyText(tenant, `📞 اتصل بالمراجع - ${tenant.name}\n${why}\nالاسم: ${order.customer_name}\nالموبايل: ${order.phone || "ما مكتوب"}\nالموعد: ${order.when}`).catch((e) => console.error("[notify]", e.message));
}

export async function sendReminder({ tenant, order, stage }, now = Date.now()) {
  // نعلّم قبل الإرسال حتى ما يوصل مرتين
  db.updateOrder(order.id, { [`reminder${stage}At`]: new Date(now).toISOString() });
  const confirmed = order.attendance === "confirmed";
  const r = route(tenant, order, now);
  if (!r) {
    if (!confirmed) {
      db.updateOrder(order.id, { attendance: "needs_call" });
      if (stage === 1 || !order.reminder1At) await callPatient(tenant, order, "التذكير ما يوصله تلقائياً (واتساب مو مربوط أو الرقم ناقص).");
    }
    return false;
  }
  const when = friendlyWhen(order.bookingAt, now);
  // ما نذكر نوع الجلسة: الرسالة ممكن يشوفها غير المراجع
  const text = `هلا ${order.customer_name} 🌹 نذكرك بموعدك بـ${tenant.name}: ${when}.${confirmed ? " ننتظرك." : "\nتگدر تجي؟"}`;
  const buttons = confirmed ? [] : BUTTONS;
  db.updateOrder(order.id, { reminderConversationId: r.conversation.id, ...(confirmed ? {} : { attendance: "asked" }) });
  try {
    if (r.via === "chat") await deliver(tenant, r.conversation, text, buttons);
    else
      await sendTemplate({
        accountId: tenant.channels.whatsapp,
        customerId: r.to,
        token: tokenFor(tenant, "whatsapp"),
        name: tenant.booking.reminders.template,
        params: [order.customer_name, tenant.name, when],
      });
  } catch (err) {
    console.error("[reminder]", err.message);
    db.addMessage({ conversationId: r.conversation.id, role: "note", text: `⚠️ التذكير ما وصل: ${err.message}` });
    if (!confirmed) {
      db.updateOrder(order.id, { attendance: "needs_call" });
      await callPatient(tenant, order, "التذكير فشل بالإرسال.");
    }
    return false;
  }
  db.addMessage({ conversationId: r.conversation.id, role: "bot", text, buttons });
  db.addMessage({ conversationId: r.conversation.id, role: "note", text: "⏰ تذكير موعد تلقائي" });
  db.updateOrder(order.id, { reminderSent: true });
  if (stage === 2 && order.reminder1At && !confirmed) await callPatient(tenant, order, "الموعد قريب وبعده ما أكد حضوره.");
  return true;
}

export async function runReminders(now = Date.now()) {
  let sent = 0;
  for (const item of dueReminders(now)) if (await sendReminder(item, now)) sent++;
  return sent;
}

// ---------- جواب المراجع ----------
export async function manageAppointment(tenant, conversation, { appointment_id, action, date, time }, now = Date.now()) {
  const mine = upcomingFor(conversation, now);
  const order = mine.find((o) => o.id.slice(-6) === appointment_id || o.id === appointment_id);
  if (!order) return { ok: false, result: "ماكو موعد جاي بهذا الرقم لهذا الزبون. إذا يگول عنده موعد، حوله لموظف." };
  if (action === "confirm") {
    db.updateOrder(order.id, { attendance: "confirmed" });
    return { ok: true, order, result: `تأكد حضوره: ${order.when}.` };
  }
  if (action === "cancel") {
    db.updateOrder(order.id, { status: "cancelled", attendance: "declined", cancelledBy: "customer" });
    await notifyText(tenant, `❌ موعد انلغى - ${tenant.name}\n${order.customer_name} · ${order.phone || ""}\nالوقت الفارغ: ${order.when}`).catch((e) => console.error("[notify]", e.message));
    return { ok: true, order, result: `انلغى الموعد: ${order.when}. اعرض عليه وقت ثاني إذا يحب.` };
  }
  if (action !== "reschedule") return { ok: false, result: "الإجراء غير معروف." };
  const bookingAt = slotStart(db.getTenant(tenant.id), date, time, { test: db.TEST_CHANNELS.has(conversation.channel), now });
  if (!bookingAt) return { ok: false, result: "الوقت الجديد مو متوفر، والموعد القديم بعده محجوز. استخدم check_availability." };
  const old = order.when, when = describe(date, time);
  db.updateOrder(order.id, { bookingAt, when, status: "confirmed", bookedAt: new Date(now).toISOString(), attendance: null, reminder1At: null, reminder2At: null, moves: (order.moves || 0) + 1 });
  await notifyText(tenant, `🔁 موعد تأجل - ${tenant.name}\n${order.customer_name} · ${order.phone || ""}\nمن: ${old}\nلـ: ${when}`).catch((e) => console.error("[notify]", e.message));
  return { ok: true, order, result: `تغير الموعد من ${old} إلى ${when}.` };
}

/**
 * ضغطة «أأكد» أو «ألغي» نسجلها مباشرة بدون ذكاء اصطناعي.
 * التأجيل، والكلام الحر، واللي عنده أكثر من موعد: يكمل وياهم الذكاء الاصطناعي بأداة manage_appointment.
 */
export async function answerReminder(tenant, conversation, text) {
  const action = { [CONFIRM]: "confirm", [CANCEL]: "cancel" }[String(text || "").trim()];
  if (!action) return null;
  const mine = upcomingFor(conversation);
  if (mine.length !== 1 || !mine[0].reminderSent) return null;
  const r = await manageAppointment(tenant, conversation, { appointment_id: mine[0].id, action });
  if (!r.ok) return null;
  db.addMessage({ conversationId: conversation.id, role: "note", text: action === "confirm" ? `✅ المراجع أكد: ${r.order.when}` : `❌ المراجع لغى: ${r.order.when}` });
  return action === "confirm"
    ? `تمام، تأكد موعدك ${friendlyWhen(r.order.bookingAt)}. ننتظرك 🌹`
    : "انلغى موعدك، ولا يهمك 🌹 إذا تحب نحجزلك وقت ثاني، گلي أي يوم يناسبك.";
}
