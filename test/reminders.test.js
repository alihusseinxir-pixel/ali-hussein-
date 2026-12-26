// تذكير المواعيد بدون إنترنت: سيرفر وهمي يمثل واتساب و Claude.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const H = 3600_000;
let sent = [], claude = [], script = [], failSend = false;
const mock = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const json = JSON.parse(raw || "{}");
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/v1/messages")) {
      claude.push(json);
      const next = script.shift() || { content: [{ type: "text", text: "تدلل" }], stop_reason: "end_turn" };
      return res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: json.model, usage: { input_tokens: 1, output_tokens: 1 }, ...next }));
    }
    if (failSend) return (res.statusCode = 400), res.end("{}");
    sent.push(json);
    res.end("{}");
  });
});
let db, rem, booking, engine, base, server, T, now, n = 0;

before(async () => {
  await new Promise((r) => mock.listen(0, r));
  const u = `http://127.0.0.1:${mock.address().port}`;
  Object.assign(process.env, { NODE_ENV: "test", DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "raddbot-r-")), ANTHROPIC_API_KEY: "k", ANTHROPIC_BASE_URL: u, META_GRAPH_URL: u, WHATSAPP_TOKEN: "wt", ADMIN_PASSWORD: "p", REPLY_DEBOUNCE_MS: "5", CRON_TOKEN: "cron" });
  delete process.env.SUPABASE_URL;
  delete process.env.WHATSAPP_PROVIDER;
  const app = (await import("../src/server.js")).default;
  db = await import("../src/db.js");
  rem = await import("../src/reminders.js");
  booking = await import("../src/booking.js");
  engine = await import("../src/engine.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); mock.close(); });
beforeEach(() => {
  sent = []; claude = []; script = []; failSend = false;
  db._resetForTests();
  const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ["10:00", "21:00"]]));
  T = db.saveTenant({ name: "عيادة النور", type: "clinic", knowledge: {}, channels: { whatsapp: "PN1" }, booking: booking.cleanBooking({ enabled: true, slotMinutes: 30, capacity: 1, leadMinutes: 0, days, reminders: { enabled: true } }) });
  now = booking.at(booking.localDate(Date.now() + 24 * H), "17:00"); // باجر الساعة 5، حتى الوقت ثابت
});

/** موعد انحجز قبل bookedAgo ساعة، وباقي عليه left ساعة */
function appt({ left = 23, bookedAgo = 72, lastMsgAgo = 72, channel = "whatsapp", customerId = "9647701234567", phone = "07701234567", ...rest } = {}) {
  const c = db.getOrCreateConversation({ tenantId: T.id, channel, customerId, customerName: "سارة" });
  const m = db.addMessage({ conversationId: c.id, role: "customer", text: "احجزلي", externalId: "x" + ++n });
  db.updateMessage(m.id, { at: new Date(now - lastMsgAgo * H).toISOString() });
  const bookingAt = now + left * H;
  const o = db.addOrder({ tenantId: T.id, conversationId: c.id, channel, customerId, kind: "appointment", status: "confirmed", summary: "فلر", customer_name: "سارة", phone, bookingAt, when: booking.describe(booking.localDate(bookingAt), booking.localTime(bookingAt)), ...rest });
  db.updateOrder(o.id, { createdAt: new Date(now - bookedAgo * H).toISOString() });
  return { o, c };
}
const say = (text, customerId = "9647701234567") => engine.handleIncoming({ channel: "whatsapp", accountId: "PN1", customerId, text, externalId: "in" + ++n });
const toolUse = (input) => ({ content: [{ type: "tool_use", id: "t1", name: "manage_appointment", input }], stop_reason: "tool_use" });

test("بعد 24 ساعة: قالب معتمد بالاسم والعيادة والوقت، بدون نوع الجلسة، ومرة وحدة", async () => {
  const { o } = appt();
  assert.equal(await rem.runReminders(now), 1);
  assert.equal(await rem.runReminders(now + H / 6), 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "9647701234567");
  assert.equal(sent[0].type, "template");
  assert.equal(sent[0].template.name, "appointment_reminder");
  const params = sent[0].template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(params.slice(0, 2), ["سارة", "عيادة النور"]);
  assert.match(params[2], /باجر .*4:00 مساءً/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /فلر/);
  assert.equal(db.getOrder(o.id).attendance, "asked");
});

test("المحادثة مفتوحة: رسالة عادية بأزرار", async () => {
  appt({ lastMsgAgo: 5 });
  await rem.runReminders(now);
  assert.equal(sent[0].type, "interactive");
  assert.deepEqual(sent[0].interactive.action.buttons.map((b) => b.reply.title), [rem.CONFIRM, rem.MOVE, rem.CANCEL]);
});

test("ما نذكر: ملغي، حجز قبل شوية، بعيد، بنص الليل، التذكير طافي، محادثة تجربة", async () => {
  appt({ status: "cancelled" });
  appt({ bookedAgo: 0.5, customerId: "9647701111111" });
  appt({ left: 40, customerId: "9647702222222" });
  appt({ channel: "simulator", customerId: "s" });
  assert.equal(rem.dueReminders(now).length, 0);
  appt({ customerId: "9647703333333" });
  assert.equal(rem.dueReminders(now).length, 1);
  assert.equal(rem.dueReminders(now + 7 * H).length, 0); // 12 بالليل
  T.booking.reminders.enabled = false;
  assert.equal(rem.dueReminders(now).length, 0);
});

test("التذكير الثاني: قبل ساعتين، واللي أكد ما نسأله مرة ثانية", async () => {
  const { o } = appt({ left: 1.5, lastMsgAgo: 2, reminder1At: "x", attendance: "confirmed" });
  assert.equal(await rem.runReminders(now), 1);
  assert.equal(sent[0].type, "text");
  assert.ok(db.getOrder(o.id).reminder2At);
});

test("زر التأكيد وزر الإلغاء يتسجلون بدون ذكاء اصطناعي، والوقت يفرغ", async () => {
  const { o } = appt();
  await rem.runReminders(now);
  let r = await say(rem.CONFIRM);
  assert.match(r.reply, /تأكد موعدك/);
  assert.equal(db.getOrder(o.id).attendance, "confirmed");
  const date = booking.localDate(o.bookingAt), time = booking.localTime(o.bookingAt);
  assert.ok(!booking.freeSlots(T, date).slots.includes(time));
  r = await say(rem.CANCEL);
  assert.equal(db.getOrder(o.id).status, "cancelled");
  assert.ok(booking.freeSlots(T, date).slots.includes(time));
  assert.equal(claude.length, 0);
});

test("موظف ماسك المحادثة: الجواب يتسجل وما نرد آلياً", async () => {
  const { o, c } = appt();
  await rem.runReminders(now);
  db.updateConversation(c.id, { mode: "human" });
  sent = [];
  assert.equal(await say(rem.CONFIRM), null);
  assert.equal(db.getOrder(o.id).attendance, "confirmed");
  assert.equal(sent.length, 0);
});

test("موعدين لنفس الرقم: الزر ما يلغي واحد بالغلط، يكمل الذكاء الاصطناعي", async () => {
  const a = appt(), b = appt({ left: 22 });
  await rem.runReminders(now);
  await say(rem.CANCEL);
  assert.equal(db.getOrder(a.o.id).status, "confirmed");
  assert.equal(db.getOrder(b.o.id).status, "confirmed");
  assert.equal(claude.length, 1);
  assert.match(JSON.stringify(claude[0].system), new RegExp(a.o.id.slice(-6)));
});

test("التأجيل: الموعد ينتقل والتذكير يرجع من جديد، والوقت المحجوز مرفوض", async () => {
  const { o, c } = appt();
  await rem.runReminders(now);
  const date = booking.localDate(now + 72 * H);
  script = [toolUse({ appointment_id: o.id.slice(-6), action: "reschedule", date, time: "11:00" })];
  await say(rem.MOVE);
  let x = db.getOrder(o.id);
  assert.equal(x.bookingAt, booking.at(date, "11:00"));
  assert.equal(x.reminder1At, null);
  assert.equal(db.listOrders(T.id).length, 1);
  appt({ customerId: "9647709999999", bookingAt: booking.at(date, "12:00") });
  const r = await rem.manageAppointment(T, c, { appointment_id: o.id, action: "reschedule", date, time: "12:00" });
  assert.equal(r.ok, false);
  assert.equal(db.getOrder(o.id).bookingAt, booking.at(date, "11:00"));
});

test("زبون ما يگدر يلمس موعد غيره", async () => {
  const { o } = appt();
  const other = db.getOrCreateConversation({ tenantId: T.id, channel: "whatsapp", customerId: "9647700000000" });
  const r = await rem.manageAppointment(T, other, { appointment_id: o.id.slice(-6), action: "cancel" });
  assert.equal(r.ok, false);
  assert.equal(db.getOrder(o.id).status, "confirmed");
});

test("حجز من انستغرام: التذكير يروح واتساب، وجوابه يوصل لنفس الموعد", async () => {
  const { o } = appt({ channel: "instagram", customerId: "ig77" });
  await rem.runReminders(now);
  assert.equal(sent[0].to, "9647701234567");
  await say(rem.CONFIRM);
  assert.equal(db.getOrder(o.id).attendance, "confirmed");
});

test("بدون رقم أو الإرسال فشل: الموعد ينعلّم «يحتاج اتصال»", async () => {
  const a = appt({ channel: "instagram", customerId: "ig1", phone: "0770" });
  assert.equal(await rem.runReminders(now), 0);
  assert.equal(db.getOrder(a.o.id).attendance, "needs_call");
  failSend = true;
  const b = appt();
  assert.equal(await rem.runReminders(now), 0);
  assert.equal(db.getOrder(b.o.id).attendance, "needs_call");
});

test("أرقام الموبايل", () => {
  assert.equal(rem.waNumber("0770 123 4567"), "9647701234567");
  assert.equal(rem.waNumber("٠٧٧٠١٢٣٤٥٦٧"), "9647701234567");
  assert.equal(rem.waNumber("+974 5512 3456"), "97455123456");
  assert.equal(rem.waNumber("0770"), null);
});

test("اللوحة: الإعدادات تنحفظ وتنضبط، والحضور ينحسب، والمهمة المجدولة تشتغل", async () => {
  const headers = { "content-type": "application/json", authorization: "Basic " + Buffer.from("admin:p").toString("base64") };
  const put = async (url, body) => { const r = await fetch(base + url, { method: "PUT", headers, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const b = (await put(`/api/tenants/${T.id}/booking`, { ...T.booking, reminders: { enabled: true, hoursBefore: 500, secondHours: 0, template: "Bad Name!" } })).data;
  assert.deepEqual(b.reminders, { enabled: true, hoursBefore: 72, secondHours: 0, template: "appointment_reminder" });
  now = Date.now();
  const a = appt({ left: -2 }), c = appt({ left: -3 });
  assert.equal((await put(`/api/orders/${a.o.id}`, { status: "no_show" })).status, 200);
  await put(`/api/orders/${c.o.id}`, { status: "done" });
  const stats = db.analytics(T.id).appointments;
  assert.equal(stats.noShow, 1);
  assert.equal(stats.attended, 1);
  const cron = await (await fetch(base + "/cron/followups", { method: "POST", headers: { "x-cron-token": "cron" } })).json();
  assert.equal(cron.reminders, 0);
});
