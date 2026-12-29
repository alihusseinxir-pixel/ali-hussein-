// اختبار كامل بدون إنترنت: سيرفر وهمي يمثل Claude وواتساب، ونتأكد من:
// استلام الويبهوك ← تكوين الطلب للنموذج ← تنفيذ الأدوات ← إرسال الرد للواتساب ← التحويل لموظف.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const claudeCalls = [];
const sent = [];
const rpcCalls = [];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const warmCalls = [];
let script = []; // الردود الوهمية من Claude بالترتيب

// نفس الرد بس على دفعات، مثل ما يرجعه Claude بالبث
async function sse(res, msg) {
  res.setHeader("content-type", "text/event-stream");
  const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
  ev("message_start", { message: { ...msg, content: [], stop_reason: null } });
  for (const [index, b] of msg.content.entries()) {
    ev("content_block_start", { index, content_block: b.type === "text" ? { type: "text", text: "" } : { ...b, input: {} } });
    const parts = b.type === "text" ? b.text.match(/[^]{1,12}/g) : [JSON.stringify(b.input)];
    for (const p of parts) {
      ev("content_block_delta", { index, delta: b.type === "text" ? { type: "text_delta", text: p } : { type: "input_json_delta", partial_json: p } });
      await new Promise((r) => setTimeout(r, 5));
    }
    ev("content_block_stop", { index });
  }
  ev("message_delta", { delta: { stop_reason: msg.stop_reason }, usage: { output_tokens: 1 } });
  ev("message_stop", {});
  res.end();
}

const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const json = body ? JSON.parse(body) : {};
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/v23.0/MEDIA1") {
      return res.end(JSON.stringify({ url: `http://127.0.0.1:${mock.address().port}/media/file`, mime_type: "image/png" }));
    }
    if (req.method === "GET" && req.url === "/media/file") {
      if (req.headers.authorization !== "Bearer wa-token") return (res.statusCode = 401), res.end();
      res.setHeader("content-type", "image/png");
      return res.end(PNG);
    }
    if (req.url.startsWith("/rest/v1/rpc/")) {
      rpcCalls.push({ fn: req.url.split("/").pop(), json, apikey: req.headers.apikey });
      if (json.p_token !== "store-token") return (res.statusCode = 401), res.end("{}");
      return res.end(req.url.endsWith("raddbot_load") ? "null" : "");
    }
    if (req.url.startsWith("/v1/messages")) {
      claudeCalls.push({ json, headers: req.headers });
      if (json.max_tokens === 0) return warmCalls.push(json), res.end(JSON.stringify({ id: "w", type: "message", role: "assistant", content: [], stop_reason: "max_tokens", usage: {} }));
      const next = script.shift() || { content: [{ type: "text", text: "تدلل" }], stop_reason: "end_turn" };
      const msg = { id: "msg_x", type: "message", role: "assistant", model: json.model, usage: { input_tokens: 1, output_tokens: 1 }, ...next };
      if (json.stream) return sse(res, msg);
      return res.end(JSON.stringify(msg));
    }
    if (req.url.includes("/messages")) {
      sent.push({ url: req.url, json, auth: req.headers.authorization, d360: req.headers["d360-api-key"] });
      return res.end(JSON.stringify({ messages: [{ id: "wamid.out" }] }));
    }
    res.statusCode = 404;
    res.end("{}");
  });
});

let base, app, server;
const SECRET = "app-secret";

before(async () => {
  await new Promise((r) => mock.listen(0, r));
  const mockUrl = `http://127.0.0.1:${mock.address().port}`;
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "raddbot-")),
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: mockUrl,
    META_GRAPH_URL: mockUrl,
    WHATSAPP_TOKEN: "wa-token",
    META_APP_SECRET: SECRET,
    META_VERIFY_TOKEN: "verify-me",
    REPLY_DEBOUNCE_MS: "50",
    SUPABASE_URL: mockUrl,
    SUPABASE_KEY: "sb-key",
    STORAGE_TOKEN: "store-token",
  });
  delete process.env.ADMIN_PASSWORD;
  app = (await import("../src/server.js")).default;
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server?.close();
  mock.close();
});

const json = (r) => r.json();
const post = (url, body, headers = {}) =>
  fetch(base + url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const waitFor = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("timeout");
};
const signed = (body) => {
  const raw = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  return fetch(base + "/webhook", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: raw });
};
const waMsg = (id, from, text) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ value: { metadata: { phone_number_id: "PN1" }, contacts: [{ wa_id: from, profile: { name: "حسين" } }], messages: [{ id, from, type: "text", text: { body: text } }] } }] }],
});

test("التحقق من الويبهوك", async () => {
  assert.equal(await (await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=77")).text(), "77");
  assert.equal((await fetch(base + "/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=77")).status, 403);
  assert.equal((await post("/webhook", waMsg("x", "1", "hi"), { "x-hub-signature-256": "sha256=bad" })).status, 401);
});

test("رسالة واتساب ← طلب أكل ← رد يوصل للزبون", async () => {
  const [tenant] = await json(await fetch(base + "/api/tenants"));
  await fetch(base + "/api/tenants/" + tenant.id, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ channels: { whatsapp: "PN1" } }) });

  script = [
    {
      stop_reason: "tool_use",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "tool_use", id: "tu_1", name: "create_request", input: { kind: "order", summary: "2 نفر تكة لحم = 18,000", customer_name: "حسين", phone: "", address: "الجادرية", when: "", notes: "" } },
      ],
    },
    { stop_reason: "end_turn", content: [{ type: "text", text: "**تم** انسجل طلبك 🌹 المجموع 20,000 ويه التوصيل." }] },
  ];
  const r = await signed(waMsg("wamid.A", "9647700000001", "اريد نفرين تكة للجادرية"));
  assert.equal(r.status, 200);

  await waitFor(() => sent.length >= 1);
  assert.equal(sent[0].url, "/v23.0/PN1/messages");
  assert.equal(sent[0].auth, "Bearer wa-token");
  assert.equal(sent[0].json.to, "9647700000001");
  assert.equal(sent[0].json.text.body, "*تم* انسجل طلبك 🌹 المجموع 20,000 ويه التوصيل."); // Markdown ينضبط لواتساب

  // شكل الطلب المرسل لـ Claude
  const first = claudeCalls[0].json;
  assert.equal(first.model, "claude-opus-5-5");
  assert.equal(first.fallbacks, "default");
  assert.deepEqual(first.thinking, { type: "adaptive" });
  assert.match(first.system[0].text, /بيت الكبة/);
  assert.match(first.system[0].text, /تكة لحم/);
  assert.ok(first.system[0].cache_control);
  assert.match(claudeCalls[0].headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  // الطلب الثاني يحمل نتيجة الأداة وكتلة التفكير بدون تعديل
  const second = claudeCalls[1].json.messages;
  assert.equal(second.at(-2).content[0].type, "thinking");
  assert.equal(second.at(-1).content[0].type, "tool_result");

  const orders = await json(await fetch(base + "/api/orders?tenantId=" + tenant.id));
  assert.equal(orders.length, 1);
  assert.equal(orders[0].address, "الجادرية");

  // نفس الرسالة إذا انعادت من Meta ما تنعالج مرتين
  await signed(waMsg("wamid.A", "9647700000001", "اريد نفرين تكة للجادرية"));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(sent.length, 1);
});

test("تحويل لموظف يوقف الرد الآلي، والموظف يرد من اللوحة", async () => {
  sent.length = 0;
  script = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_2", name: "handoff_to_human", input: { reason: "شكوى: الأكل وصل بارد", urgency: "normal" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "حقك علينا، موظف راح يتواصل وياك هسه." }] },
  ];
  await signed(waMsg("wamid.B", "9647700000002", "الاكل وصل بارد!!"));
  await waitFor(() => sent.length >= 1);

  const convs = await json(await fetch(base + "/api/conversations"));
  const conv = convs.find((c) => c.customerId === "9647700000002");
  assert.equal(conv.mode, "human");

  const callsBefore = claudeCalls.length;
  await signed(waMsg("wamid.C", "9647700000002", "وينكم؟"));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(claudeCalls.length, callsBefore, "ما لازم النظام يرد بعد التحويل");
  assert.equal(sent.length, 1);

  await post(`/api/conversations/${conv.id}/reply`, { text: "هلا عيني، راح نبدلك الطلب" });
  assert.equal(sent.at(-1).json.text.body, "هلا عيني، راح نبدلك الطلب");
});

test("رسائل متتالية تنجمع برد واحد", async () => {
  sent.length = 0;
  const callsBefore = claudeCalls.length;
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "هلا بيك، نفتح 12 الظهر" }] }];
  await signed(waMsg("wamid.D1", "9647700000003", "هلو"));
  await signed(waMsg("wamid.D2", "9647700000003", "شوكت تفتحون؟"));
  await waitFor(() => sent.length >= 1);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(claudeCalls.length - callsBefore, 1);
  const lastTurn = claudeCalls.at(-1).json.messages.at(-1);
  assert.deepEqual(lastTurn.content.map((b) => b.text), ["هلو", "شوكت تفتحون؟"]);
});

test("المحلات ما تختلط: كل محل يشوف معلوماته بس", async () => {
  const clinic = await json(await post("/api/tenants", { name: "عيادة الشفاء", type: "clinic", channels: { whatsapp: "PN2" }, knowledge: { hours: "من 4 العصر لـ 9" } }));
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "الدوام من 4 العصر" }] }];
  await signed({ ...waMsg("wamid.E", "9647700000004", "شوكت الدوام؟"), entry: [{ changes: [{ value: { metadata: { phone_number_id: "PN2" }, contacts: [], messages: [{ id: "wamid.E", from: "9647700000004", type: "text", text: { body: "شوكت الدوام؟" } }] } }] }] });
  await waitFor(() => claudeCalls.at(-1).json.system[0].text.includes("عيادة الشفاء"));
  const sys = claudeCalls.at(-1).json.system[0].text;
  assert.doesNotMatch(sys, /بيت الكبة|تكة/);
  assert.match(sys, /ممنوع التشخيص/);
  assert.ok(clinic.id);
});

test("البيانات تنحفظ على Supabase", async () => {
  assert.equal(rpcCalls[0].fn, "raddbot_load");
  await waitFor(() => rpcCalls.some((c) => c.fn === "raddbot_save" && c.json.p_data.tenants.some((t) => t.name === "عيادة الشفاء")), 4000);
  assert.equal(rpcCalls.at(-1).apikey, "sb-key");
});

test("البيع: حساب السعر، حفظ الزبون، السلة، والمتابعة التلقائية", async () => {
  const { runFollowups } = await import("../src/followup.js");
  sent.length = 0;
  script = [
    {
      stop_reason: "tool_use",
      content: [
        { type: "tool_use", id: "q1", name: "quote_order", input: { items: [{ name: "تكه لحم", qty: 2 }, { name: "حمص", qty: 1 }], delivery_fee: 2000 } },
        { type: "tool_use", id: "r1", name: "remember_customer", input: { name: "مصطفى", phone: "", address: "الجادرية", preferences: "ما ياكل حار" } },
      ],
    },
    { stop_reason: "end_turn", content: [{ type: "text", text: "المجموع 22,500 ويه التوصيل. أسجلك؟" }] },
  ];
  await signed(waMsg("wamid.S1", "9647700000009", "نفرين تكة وحمص للجادرية شكد؟"));
  await waitFor(() => sent.length >= 1);
  const toolResults = claudeCalls.at(-1).json.messages.at(-1).content;
  assert.match(toolResults[0].content, /المجموع = 22,500 دينار/);

  let conv = (await json(await fetch(base + "/api/conversations"))).find((c) => c.customerId === "9647700000009");
  assert.equal(conv.stage, "quoted");
  assert.equal(conv.cart.total, 22500);
  assert.equal(conv.profile.preferences, "ما ياكل حار");
  // داخل نفس الرد التعليمات ثابتة (كتل التفكير مربوطة بيها)، ومعلومات الزبون توصل بالرسالة الجاية
  assert.deepEqual(claudeCalls.at(-1).json.system, claudeCalls.at(-2).json.system);

  // بعد ساعة بدون رد: متابعة وحدة بس
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "هلا مصطفى، بعدك تريد التكة؟ أسجلها هسه؟" }] }];
  const later = Date.now() + 61 * 60 * 1000;
  assert.equal(await runFollowups(later), 1);
  assert.equal(sent.at(-1).json.text.body, "هلا مصطفى، بعدك تريد التكة؟ أسجلها هسه؟");
  assert.equal(await runFollowups(later + 1000), 0, "المتابعة ما تتكرر");

  // الزبون يأكد بعد المتابعة
  script = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "c1", name: "create_request", input: { kind: "order", summary: "2 تكة لحم + حمص", total: 22500, customer_name: "مصطفى", phone: "", address: "الجادرية", when: "", notes: "بدون حار", upsell_accepted: true } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "انسجل طلبك 🌹" }] },
  ];
  await signed(waMsg("wamid.S2", "9647700000009", "إي سجل"));
  await waitFor(() => sent.at(-1).json.text.body === "انسجل طلبك 🌹");
  assert.match(claudeCalls.at(-2).json.system[1].text, /مصطفى/);
  conv = (await json(await fetch(base + "/api/conversations"))).find((c) => c.customerId === "9647700000009");
  assert.equal(conv.stage, "ordered");
  assert.equal(conv.profile.orderCount, 1);
  assert.equal(conv.profile.totalSpent, 22500);

  const a = await json(await fetch(`${base}/api/analytics?tenantId=${conv.tenantId}`));
  assert.ok(a.revenue >= 22500);
  assert.equal(a.followupWins, 1);
  assert.ok(a.upsellRate > 0);
});

test("رابط المتابعة المجدولة محمي", async () => {
  assert.equal((await post("/cron/followups", {})).status, 401);
});

test("صورة من واتساب توصل لـ Claude كصورة، والرد بأزرار يوصل كأزرار", async () => {
  sent.length = 0;
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "هذا مشكل المشويات، يكفي 3-4 بـ 30,000. أسجلك؟\n[زر: ✅ أكد الطلب]\n[زر: ✏️ أغير شي]" }] }];
  await signed({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { metadata: { phone_number_id: "PN1" }, contacts: [], messages: [{ id: "wamid.IMG", from: "9647700000020", type: "image", image: { id: "MEDIA1", caption: "اريد هذا" } }] } }] }],
  });
  await waitFor(() => sent.length >= 1);
  const userTurn = claudeCalls.at(-1).json.messages.at(-1).content;
  assert.equal(userTurn[0].type, "image");
  assert.equal(userTurn[0].source.media_type, "image/png");
  assert.equal(userTurn[0].source.data, PNG.toString("base64"));
  assert.equal(userTurn[1].text, "اريد هذا");

  const out = sent.at(-1).json;
  assert.equal(out.type, "interactive");
  assert.equal(out.interactive.body.text, "هذا مشكل المشويات، يكفي 3-4 بـ 30,000. أسجلك؟");
  assert.deepEqual(out.interactive.action.buttons.map((b) => b.reply.title), ["✅ أكد الطلب", "✏️ أغير شي"]);

  // ضغطة الزر ترجع كنص عادي
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "تمام" }] }];
  await signed({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { metadata: { phone_number_id: "PN1" }, contacts: [], messages: [{ id: "wamid.BTN", from: "9647700000020", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b0", title: "✅ أكد الطلب" } } }] } }] }],
  });
  await waitFor(() => sent.length >= 2);
  const turn = claudeCalls.at(-1).json.messages.at(-1).content;
  assert.equal(turn.at(-1).text, "✅ أكد الطلب");
});

test("النظام يتعلم من رد الموظف ومن التصحيح", async () => {
  const convs = await json(await fetch(base + "/api/conversations"));
  const conv = convs.find((c) => c.customerId === "9647700000020");
  // تصحيح رد النظام
  const msgs = (await json(await fetch(base + "/api/conversations/" + conv.id))).messages;
  const botMsg = msgs.find((m) => m.role === "bot" && m.text.startsWith("هذا مشكل"));
  const ex = await json(await post(`/api/conversations/${conv.id}/correct`, { messageId: botMsg.id, text: "هذا مشكل المشويات بـ 30,000، بس عرض العائلة أوفر لك بـ 35,000 وياه كبة وحمص وسلطة ومشروبات" }));
  assert.equal(ex.customer, "اريد هذا");
  assert.equal(ex.source, "correction");

  // رد موظف
  await post(`/api/conversations/${conv.id}/reply`, { text: "هلا عيني، الطلب طالع هسه 🌹" });
  const [tenant] = await json(await fetch(base + "/api/tenants"));
  assert.equal(tenant.learned[0].reply, "هلا عيني، الطلب طالع هسه 🌹");
  assert.equal(tenant.learned[1].source, "correction");

  // الأمثلة توصل للنموذج بالتعليمات
  await post(`/api/conversations/${conv.id}/mode`, { mode: "bot" });
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "تدلل" }] }];
  const before = claudeCalls.length;
  await signed(waMsg("wamid.L1", "9647700000021", "شنو عندكم عروض؟"));
  await waitFor(() => claudeCalls.length > before);
  assert.match(claudeCalls.at(-1).json.system[0].text, /ردود حقيقية من موظفينا/);
  assert.match(claudeCalls.at(-1).json.system[0].text, /عرض العائلة أوفر لك/);
});

test("التقرير اليومي يستخدم مخرجات منظمة وينحفظ", async () => {
  const [tenant] = await json(await fetch(base + "/api/tenants"));
  script = [
    {
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ summary: "يوم زين", score: 8, wins: ["طلب تكة"], lost: [{ customer: "علي", reason: "ما رديت على صورة", fix: "" }], unanswered: ["عدكم بيتزا؟"], knowledge_suggestions: ["أضف البيتزا إذا موجودة"] }) }],
    },
  ];
  const r = await json(await post("/api/report", { tenantId: tenant.id }));
  assert.equal(r.score, 8);
  assert.deepEqual(r.unanswered, ["عدكم بيتزا؟"]);
  const req = claudeCalls.at(-1).json;
  assert.equal(req.output_config.format.type, "json_schema");
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  const [after] = await json(await fetch(base + "/api/tenants"));
  assert.equal(after.reports[0].summary, "يوم زين");
});

test("واتساب عبر الشريك 360dialog: مفتاح بالرابط وإرسال بمفتاح D360", async () => {
  const mockUrl = process.env.META_GRAPH_URL;
  Object.assign(process.env, { WHATSAPP_PROVIDER: "360dialog", D360_URL: mockUrl, WEBHOOK_KEY: "hook-key" });
  try {
    const before = sent.length;
    const bad = await post("/webhook?key=wrong-key", waMsg("wamid.Q1", "9647700000099", "هلو"));
    assert.equal(bad.status, 401);
    script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "هلا بيك 🌹" }] }];
    const ok = await post("/webhook?key=hook-key", waMsg("wamid.Q2", "9647700000099", "هلو"));
    assert.equal(ok.status, 200);
    await waitFor(() => sent.length > before);
    const m = sent.at(-1);
    assert.equal(m.url, "/messages");
    assert.equal(m.d360, "wa-token");
    assert.equal(m.auth, undefined);
    assert.equal(m.json.to, "9647700000099");
  } finally {
    delete process.env.WHATSAPP_PROVIDER; delete process.env.D360_URL; delete process.env.WEBHOOK_KEY;
  }
});

test("نموذج الموقع: اسم العيادة والتخصص ونوع الحجز والرقم تكفي", async () => {
  const bad = await post("/demo/lead", { business: "عيادة النخيل", phone: "abc" });
  assert.equal(bad.status, 400);
  const ok = await post("/demo/lead", { business: "عيادة النخيل", type: "أسنان", want: "مكالمة", phone: "0770 000 0000" });
  assert.equal(ok.status, 200);
  const o = (await import("../src/db.js")).listOrders().find((x) => x.channel === "website");
  assert.equal(o.summary, "طلب مكالمة: عيادة النخيل · أسنان");
  assert.equal(o.customer_name, "عيادة النخيل");
});

test("تجربة العيادة: الأوقات الفارغة جاهزة، والرد يظهر وهو ينكتب، والحجز يثبت", async () => {
  const info = await json(await fetch(base + "/demo/info/clinic"));
  assert.equal(info.kind, "clinic");
  assert.match(info.menu, /هايدرافيشل: 75,000/);
  assert.match(info.tagline, /وهمية/);

  const chat = async (text, sessionId) => {
    const r = await post("/demo/chat", { slug: "clinic", sessionId, text, stream: true });
    assert.match(r.headers.get("content-type"), /ndjson/);
    return (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
  };
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "عدنا أوقات فارغة العصر، أي ساعة تناسبك؟\n[زر: الساعة 4]\n[زر: الساعة 5]" }] }];
  const lines = await chat("أريد موعد باچر العصر", "clinica");
  const last = lines.pop();
  assert.ok(lines.length > 2, "الرد لازم يوصل على دفعات");
  assert.ok(lines.every((l) => !l.text.includes("[")), "أسطر الأزرار ما تظهر للمراجع");
  assert.equal(last.reply, "عدنا أوقات فارغة العصر، أي ساعة تناسبك؟");
  assert.deepEqual(last.buttons, ["الساعة 4", "الساعة 5"]);
  const call = claudeCalls.at(-1).json;
  assert.equal(call.output_config.effort, "low");
  assert.deepEqual(warmCalls.length, 1);
  for (const k of ["tools", "thinking", "output_config", "model"]) assert.deepEqual(warmCalls[0][k], call[k]);
  assert.deepEqual(warmCalls[0].system[0], call.system[0]);
  assert.match(call.system[1].text, /<الأوقات_الفارغة>/);
  assert.doesNotMatch(call.system[0].text, /<الأوقات_الفارغة>\n/); // المتغير يبقى خارج الجزء المخزن

  const { nextFreeDay } = await import("../src/booking.js");
  const { prospectTenant } = await import("../src/seed.js");
  const { date, slots } = nextFreeDay(prospectTenant("clinic"), new Date().toISOString().slice(0, 10), { test: true });
  script = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "b1", name: "book_appointment", input: { date, time: slots[0], service: "هايدرافيشل", customer_name: "تجربة", phone: "07700000000", notes: "" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "انحجز موعدك" }] },
  ];
  const end = (await chat("إي احجزلي", "clinicb")).pop();
  assert.equal(end.reply, "انحجز موعدك");
  assert.equal(end.events[0].type, "order");

  // الأداة تجيب الرد وياها: خطوة وحدة بدل ثنتين، والحجز الفاشل ما يندز إله تأكيد
  const book = (time) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "b2", name: "book_appointment", input: { date, time, service: "هايدرافيشل", customer_name: "تجربة", phone: "", notes: "", reply_to_customer: "تم، موعدك ثابت." } }] });
  let n = claudeCalls.length;
  script = [book(slots[1])];
  assert.match((await chat("احجزلي", "clinicc")).pop().reply, /^تم، موعدك ثابت\.\nرقم الحجز: \w{6}$/);
  assert.equal(claudeCalls.length, n + 1);
  script = [book("03:00"), { stop_reason: "end_turn", content: [{ type: "text", text: "هذا الوقت مو متوفر" }] }];
  assert.equal((await chat("احجزلي", "clinicd")).pop().reply, "هذا الوقت مو متوفر");
});

test("لوحة العيادة: الموعد من المحادثة يظهر بالتقويم، والموظف يضيف ويأجل ويلغي", async () => {
  const sid = "panelvisitor01", q = `?sids=${sid}`;
  const load = async (query = q) => json(await fetch(`${base}/demo/clinic${query}`));
  const api = async (method, p, body, query = q) => { const r = await fetch(`${base}/demo/clinic${p}${query}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { ...(await r.json()), code: r.status }; };
  const { nextFreeDay } = await import("../src/booking.js");
  const { prospectTenant } = await import("../src/seed.js");
  const { date, slots } = nextFreeDay(prospectTenant("clinic"), new Date().toISOString().slice(0, 10), { test: true });
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "p1", name: "book_appointment", input: { date, time: slots[4], service: "هايدرافيشل", customer_name: "ليلى", phone: "07700000000", notes: "", reply_to_customer: "تم" } }] }];
  await (await post("/demo/chat", { slug: "clinic", sessionId: sid, text: "احجزلي" })).json();

  const d = await load();
  const a = d.appointments.find((x) => !x.sample);
  assert.deepEqual([a.name, a.date, a.time, a.price, a.status], ["ليلى", date, slots[4], 75000, "confirmed"]);
  assert.ok(d.appointments.some((x) => x.sample));
  assert.equal(d.conversations.find((c) => c.id === a.conversationId).messages.length, 2);
  // زائر ثاني ما يشوف بياناته ولا يگدر يعدلها
  const other = await load("?sids=someoneelse99");
  assert.ok(other.appointments.every((x) => x.sample) && other.conversations.every((x) => x.sample));
  assert.equal((await api("PUT", `/appointments/${a.id}`, { status: "done" }, "?sids=someoneelse99")).code, 404);

  const moved = await api("PUT", `/appointments/${a.id}`, { date, time: slots[6] });
  assert.equal(moved.time, slots[6]);
  assert.equal((await api("PUT", `/appointments/${a.id}`, { time: "03:00" })).code, 400);
  assert.equal((await api("PUT", `/appointments/${a.id}`, { status: "no_show" })).status, "no_show");
  assert.equal((await api("POST", "/appointments", { name: "", date, time: slots[0] })).code, 400);
  assert.equal((await api("POST", "/appointments", { name: "مراجع اتصل", service: "كشف جلدية", date, time: slots[0] })).price, 25000);

  // العيادة الحقيقية من /api: الحجز اليدوي يحترم السعة، والملغي ما يرجع إذا وقته انحجز
  const real = await json(await post("/api/tenants", { name: "عيادة حقيقية", type: "clinic", knowledge: { menu: "كشفية: 25,000" } }));
  const free = nextFreeDay(real, date);
  const make = (name) => post("/api/clinic/appointments", { tenantId: real.id, name, service: "كشفية", date: free.date, time: free.slots[0] });
  const first = await json(await make("أول"));
  assert.equal((await make("ثاني")).status, 400);
  const put = (body) => fetch(`${base}/api/clinic/appointments/${first.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenantId: real.id, ...body }) });
  assert.equal((await put({ status: "cancelled" })).status, 200);
  assert.equal((await make("ثاني")).status, 200);
  assert.equal((await put({ status: "confirmed" })).status, 400);
  assert.equal((await json(await fetch(`${base}/api/clinic?tenantId=${real.id}`))).appointments.length, 2);
});

test("قسم المبيعات: يلگى الفرص، ما يزعج المراجع مرتين، ويحسب الدخل", async () => {
  const { opportunities, report, suggestDays } = await import("../public/panel/sales.js");
  const { interestOf } = await import("../src/clinic.js");
  const { parseMenu } = await import("../src/pricing.js");
  const menu = parseMenu("- ليزر الإبط: 20,000\n- ليزر الجسم كامل: 120,000\n- بوتوكس الجبهة: 150,000\n- كشف جلدية: 25,000");
  const said = (text) => interestOf(menu, [{ role: "customer", text, at: "x" }]);
  assert.deepEqual([said("بيش ليزر الابط؟").service, said("شگد الليزر عدكم").service, said("شگد الليزر عدكم").price, said("البوتوكس بيش").price, said("وين موقعكم")], ["ليزر الإبط", "ليزر", 20000, 150000, null]);

  const now = Date.parse("2026-12-29T09:00:00Z"), iso = (d) => new Date(now - d * 864e5).toISOString();
  const a = (name, service, price, date, status, x = {}) => ({ id: name + date, name, phone: "", service, price, date, time: "15:00", status, source: "instagram", createdAt: iso(40), createdLocal: "2026-12-01T23:00", conversationId: "", ...x });
  const data = {
    clinic: { name: "عيادة" }, booking: { slotMinutes: 30, capacity: 1, days: { 0: ["14:00", "21:00"], 1: ["14:00", "21:00"], 2: ["14:00", "21:00"], 3: ["14:00", "21:00"] } }, now: { date: "2026-12-29", time: "12:00" },
    sales: { recall: { ليزر: 30 }, contacts: [{ key: "حديث", kind: "recall", at: iso(2) }, { key: "ممنوع", kind: "stop", at: iso(300) }, { key: "راجع", kind: "recall", at: iso(10) }] },
    appointments: [a("حان", "ليزر", 20, "2026-11-20", "done"), a("مبكر", "ليزر", 20, "2026-12-20", "done"), a("حديث", "ليزر", 20, "2026-11-20", "done"), a("ممنوع", "ليزر", 20, "2026-11-20", "done"), a("غايب", "كشف", 25, "2026-10-01", "done"), a("ما حضر", "كشف", 25, "2026-12-27", "no_show"),
      a("عنده موعد", "ليزر", 20, "2026-11-20", "done"), a("عنده موعد", "ليزر", 20, "2026-12-30", "confirmed"), a("راجع", "ليزر", 20, "2026-12-23", "done", { createdAt: iso(8), createdLocal: "2026-12-21T15:00" })],
    conversations: [{ id: "c1", name: "سائل", phone: "", mode: "bot", channel: "instagram", interest: { service: "بوتوكس", price: 150, at: iso(0.2) } }, { id: "c2", name: "طبي", phone: "", mode: "human", interest: { service: "بوتوكس", price: 150, at: iso(0.2) } }],
  };
  const list = opportunities(data, now);
  assert.deepEqual(Object.fromEntries(list.map((o) => [o.name, o.kind])), { سائل: "asked", "ما حضر": "no_show", غايب: "lapsed", حان: "recall" });
  assert.equal(new Set(list.map((o) => o.slot.date + o.slot.time)).size, 4);
  assert.match(list[0].text, /بوتوكس.*باچر/);
  const r = report(data, "2026-12");
  assert.deepEqual([r.revenue, r.back.count, r.back.value, r.missed], [40, 1, 20, 33]);
  assert.equal(r.night.count, 3);
  assert.equal(suggestDays("كشف جلدية"), 0);

  const real = await json(await post("/api/tenants", { name: "عيادة مبيعات", type: "clinic", knowledge: { menu: "ليزر: 20,000" } }));
  const save = (body) => post("/api/clinic/sales", { tenantId: real.id, ...body });
  assert.equal((await save({ reviewLink: "javascript:alert(1)" })).status, 400);
  assert.equal((await save({ recall: { ليزر: 28, غريب: 5 }, reviewLink: "https://g.page/x" })).status, 200);
  await save({ contact: { key: "7700000000", kind: "stop" } });
  const saved = (await json(await fetch(`${base}/api/clinic?tenantId=${real.id}`))).sales;
  assert.deepEqual([saved.recall, saved.reviewLink, saved.contacts[0].kind], [{ ليزر: 28 }, "https://g.page/x", "stop"]);
});

test("المتابعة التلقائية تشمل مراجع العيادة اللي سأل وما حجز، مرة وحدة", async () => {
  const db = await import("../src/db.js");
  const { dueConversations } = await import("../src/followup.js");
  const t = await json(await post("/api/tenants", { name: "عيادة متابعة", type: "clinic", knowledge: { menu: "بوتوكس: 150,000" } }));
  const make = (id, text, patch) => {
    const c = db.getOrCreateConversation({ tenantId: t.id, channel: "instagram", customerId: id });
    db.addMessage({ conversationId: c.id, role: "customer", text });
    db.addMessage({ conversationId: c.id, role: "bot", text: "جواب" });
    if (patch) db.updateConversation(c.id, patch);
    return c.id;
  };
  const yes = make("f1", "شگد البوتوكس؟"), location = make("f2", "وين موقعكم؟"), booked = make("f3", "أريد بوتوكس", { stage: "ordered" }), human = make("f4", "بوتوكس وآني حامل", { mode: "human" });
  const due = dueConversations(Date.now() + 2 * 3600_000).map((d) => d.conversation.id);
  assert.ok(due.includes(yes));
  for (const id of [location, booked, human]) assert.ok(!due.includes(id));
  db.updateConversation(yes, { followupSentAt: new Date().toISOString() });
  assert.ok(!dueConversations(Date.now() + 2 * 3600_000).some((d) => d.conversation.id === yes));
});

test("هدية لصديق: رابط من مراجع زار، والصديق يحجز، والعيادة تشوف النتيجة", async () => {
  const db = await import("../src/db.js");
  const { nextFreeDay } = await import("../src/booking.js");
  const { giftStats, givers } = await import("../public/panel/sales.js");
  const t = await json(await post("/api/tenants", { name: "عيادة هدايا", type: "clinic", knowledge: { menu: "ليزر: 20,000\nاستشارة: 15,000" } }));
  const old = (name, phone, status = "done") => db.addOrder({ tenantId: t.id, channel: "manual", kind: "appointment", status, summary: "ليزر", total: 0, customer_name: name, phone, bookingAt: Date.now() - 864e5, notes: "" });
  old("سارة أحمد", "07701111111"), old("ملغي", "07702222222", "cancelled");
  const make = (key) => post("/api/clinic/gift", { tenantId: t.id, key });
  assert.equal((await make("7701111111")).status, 400); // الهدية ما محددة بعد
  await post("/api/clinic/sales", { tenantId: t.id, gift: { title: "استشارة <b>مجانية</b>", days: 30 } });
  assert.equal((await make("7702222222")).status, 404);
  const { code } = await json(await make("7701111111"));
  assert.equal((await json(await make("7701111111"))).code, code);

  const html = await (await fetch(`${base}/g/${code}`)).text();
  assert.ok(html.includes("هدية إلك من سارة") && !html.includes("أحمد") && !html.includes("<b>مجانية") && !html.includes("{{"));
  assert.equal((await fetch(`${base}/g/nothing`)).status, 404);
  const info = await json(await fetch(`${base}/gift/${code}/info`));
  assert.ok(info.days.length && !JSON.stringify(info).includes("7701111111"));
  const { date, slots } = nextFreeDay(db.getTenant(t.id), "");
  const book = (phone, i, x = {}) => post(`/gift/${code}/book`, { name: "صديق", phone, date, time: slots[i], ...x });
  assert.equal((await book("12", 0)).status, 400);
  assert.equal((await book("07703333333", 0, { time: "03:00" })).status, 400);
  assert.equal((await book("07703333333", 0)).status, 200);
  assert.equal((await book("07703333333", 1)).status, 400); // نفس الرقم
  assert.equal((await book("07704444444", 0)).status, 400); // الوقت انحجز
  assert.equal((await book("07701111111", 1)).status, 200);
  assert.equal((await book("07705555555", 2)).status, 200);
  assert.equal((await book("07706666666", 3)).status, 400); // ثلاث أصدقاء بس

  const load = async () => json(await fetch(`${base}/api/clinic?tenantId=${t.id}`));
  let d = await load();
  const friend = d.appointments.find((a) => a.phone === "07703333333");
  assert.deepEqual([friend.source, friend.price, friend.gift], ["gift", 0, code]);
  assert.match(d.appointments.find((a) => a.gift && a.phone === "07701111111").notes, /مراجع سابق/);
  assert.equal(givers(d).length, 1);
  db.updateOrder(friend.id, { status: "done" });
  old("صديق", "07703333333");
  await post("/api/clinic/sales", { tenantId: t.id, contact: { key: "7701111111", kind: "gift" } });
  d = await load();
  const s = giftStats(d);
  assert.deepEqual([s.sent, s.opens, s.booked, s.visited, s.paid, s.top[0].name], [1, 1, 3, 1, 20000, "سارة"]);
  assert.ok(!givers(d).some((o) => o.key === "7701111111"));
});

test("منصة العروض: موافقة الشخص أول، والعيادة تشوف رقم اللي طلب بس", async () => {
  const db = await import("../src/db.js");
  const req = async (method, p, body, token) => { const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { "x-member": token } : {}) }, body: body && JSON.stringify(body) }); return { code: r.status, ...(await r.json()) }; };
  const person = { name: "نور", phone: "+964 770 111 2222", area: "المنصور", interests: ["ليزر", "غريب"], adult: true, consent: true };
  assert.equal((await req("POST", "/offers/join", person)).code, 403); // مقفولة لحد ما المدير يفتحها
  assert.deepEqual(await req("GET", "/offers/data"), { code: 200, open: false });
  for (const u of ["/offers", "/try/offers", "/try/offers/admin"]) assert.match(await (await fetch(base + u)).text(), /offers\/market\.js/);
  await req("PUT", "/api/market", { open: true });
  for (const bad of [{ consent: false }, { adult: false }, { phone: "123" }, { area: "المريخ" }, { interests: [] }]) assert.equal((await req("POST", "/offers/join", { ...person, ...bad })).code, 400);
  const { token } = await req("POST", "/offers/join", person);
  assert.ok(!JSON.stringify(db.market()).includes(token));
  assert.deepEqual([db.market().members[0].phone, db.market().members[0].interests], ["07701112222", ["ليزر"]]);

  const t = await json(await post("/api/tenants", { name: "عيادة إعلان", type: "clinic", knowledge: { menu: "ليزر: 20,000" } }));
  const other = await json(await post("/api/tenants", { name: "عيادة ثانية", type: "clinic", knowledge: { menu: "ليزر: 20,000" } }));
  const near = await req("POST", "/api/clinic/ads", { tenantId: t.id, interest: "ليزر", title: "عرض", price: 10000, areas: ["المنصور"], days: 7 });
  await req("POST", "/api/clinic/ads", { tenantId: t.id, interest: "ليزر", title: "بعيد", areas: ["البصرة"] });
  assert.equal((await req("GET", `/api/clinic/reach?tenantId=${t.id}&interest=${encodeURIComponent("ليزر")}&areas=`)).reach, "أقل من 5");
  assert.equal((await req("GET", "/offers/data", null, token)).ads.length, 0); // ينتظر الموافقة
  for (const a of db.market().ads) await req("PUT", `/api/market/ads/${a.id}`, { status: "live" });
  const ad = near.ads[0];
  let mine = await req("GET", "/offers/data", null, token);
  assert.deepEqual(mine.ads.map((a) => a.title), ["عرض"]);
  await req("GET", "/offers/data", null, token);

  let clinic = await req("GET", `/api/clinic/ads?tenantId=${t.id}`);
  assert.equal(clinic.ads.find((a) => a.id === ad.id).views, 1); // مشاهدة وحدة لكل شخص
  assert.ok(!JSON.stringify(clinic).includes("07701112222"));
  assert.equal((await req("POST", "/offers/want", { adId: ad.id })).code, 401);
  await req("POST", "/offers/want", { adId: ad.id }, token), await req("POST", "/offers/want", { adId: ad.id }, token);
  clinic = await req("GET", `/api/clinic/ads?tenantId=${t.id}`);
  assert.deepEqual(clinic.leads.map((l) => l.phone), ["07701112222"]);
  assert.equal((await req("GET", `/api/clinic/ads?tenantId=${other.id}`)).leads.length, 0);
  assert.equal((await req("PUT", `/api/clinic/leads/${clinic.leads[0].id}`, { tenantId: other.id })).code, 404);
  assert.equal((await req("PUT", `/api/clinic/ads/${ad.id}`, { tenantId: other.id })).code, 404);

  // صاحب العيادة ما يوصل لقائمة الناس
  const { makeLogin } = await import("../src/auth.js");
  db.saveTenant({ id: t.id, login: makeLogin("marketowner", "password-1", t.id) });
  const owner = (p) => fetch(base + p, { headers: { authorization: `Basic ${Buffer.from("marketowner:password-1").toString("base64")}` } });
  assert.equal((await owner("/api/market")).status, 403);
  assert.equal((await owner("/admin/market")).status, 403);
  assert.equal((await owner("/api/clinic/ads")).status, 200);

  await req("PUT", "/api/market", { open: false });
  assert.equal((await req("DELETE", "/offers/me", null, token)).code, 200);
  assert.ok(!JSON.stringify(db.market()).includes("07701112222"));
});
