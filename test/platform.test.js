// المنصة الموحدة بدون إنترنت: سيرفر وهمي يمثل Claude و Zernio، ونتأكد من التعليقات والرسائل والنشر والمخزون والحجز والصلاحيات.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const claude = [], z = [];
let script = [], failPrivate = false;
const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    let json = null;
    try { json = JSON.parse(raw.toString()); } catch {}
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/v1/messages")) {
      claude.push(json);
      const next = script.shift() || { content: [{ type: "text", text: "تدلل" }], stop_reason: "end_turn" };
      return res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: json.model, usage: { input_tokens: 1, output_tokens: 1 }, ...next }));
    }
    const url = decodeURIComponent(req.url);
    z.push({ method: req.method, url, json, size: raw.length, auth: req.headers.authorization, type: req.headers["content-type"] });
    if (url.includes("/private-replies") && failPrivate) return (res.statusCode = 400), res.end(JSON.stringify({ error: { message: "outside window" } }));
    if (url === "/v2/media/uploads") return res.end(JSON.stringify({ id: "up1", uploadUrl: `http://127.0.0.1:${mock.address().port}/put/up1`, url: "https://cdn.example/v.mp4" }));
    if (url === "/v2/profiles" && req.method === "POST") return res.end(JSON.stringify({ id: "prof1" }));
    if (url.startsWith("/v2/profiles")) return res.end(JSON.stringify({ data: [] }));
    if (url.startsWith("/v2/accounts")) return res.end(JSON.stringify({ data: [{ id: "acc_new", platform: "instagram", username: "newshop", status: "active", isActive: true }] }));
    if (url === "/v2/connections") return res.end(JSON.stringify({ authUrl: "https://auth.example/go" }));
    if (url === "/v2/posts") return res.end(JSON.stringify({ id: "zp" + z.length, status: "publishing", platforms: json.platforms.map((p) => ({ platform: p.platform, status: "pending" })) }));
    res.end(JSON.stringify({ id: "ok" }));
  });
});

let base, server, db, A, B;
const KEY = Buffer.from("super-secret-key");
const auth = (u, p) => ({ authorization: "Basic " + Buffer.from(`${u}:${p}`).toString("base64") });
const ADMIN = auth("admin", "root-pass");
const call = async (method, url, body, headers = ADMIN) => {
  const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let data = t;
  try { data = JSON.parse(t); } catch {}
  return { status: r.status, data };
};
let evN = 0;
const hook = (type, data, { key = KEY, ts = Math.floor(Date.now() / 1000) } = {}) => {
  const raw = JSON.stringify({ id: "ev" + ++evN, type, apiVersion: 2, data });
  const id = "wh" + evN;
  const sig = "v1," + crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64");
  return fetch(base + "/webhook/social", { method: "POST", headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sig }, body: raw });
};
const waitFor = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("timeout");
};
const says = (o) => ({ content: [{ type: "text", text: JSON.stringify(o) }], stop_reason: "end_turn" });
const decision = (o = {}) => says({ intent: "price", action: "reply", public_reply: "سعره 18,000 ومتوفر", private_message: "هلا بيك، تحب أحجزلك واحد؟", needs_human: false, ...o });
const comment = (id, over = {}, acc = "ig1") => ({ object: { id: `${acc}:post1:${id}`, platform: "instagram", message: "بيش؟", from: { id: "u" + id, name: "سارة", isOwner: false }, ...over }, post: { platformPostId: "post1", content: "سيروم فيتامين سي", permalink: "https://instagram.com/p/1" } });
const tool = (name, input) => ({ content: [{ type: "tool_use", id: "t" + Math.random(), name, input }], stop_reason: "tool_use" });
const byExt = (t, id) => db.listComments(t.id).find((c) => c.externalId.endsWith(":" + id));

before(async () => {
  await new Promise((r) => mock.listen(0, r));
  const u = `http://127.0.0.1:${mock.address().port}`;
  Object.assign(process.env, {
    NODE_ENV: "test", DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "raddbot-p-")), ANTHROPIC_API_KEY: "k", ANTHROPIC_BASE_URL: u,
    ZERNIO_API_URL: u + "/v2", ZERNIO_API_KEY: "zk", ZERNIO_WEBHOOK_SECRET: "whsec_" + KEY.toString("base64"), ADMIN_PASSWORD: "root-pass", REPLY_DEBOUNCE_MS: "30", PUBLIC_URL: "https://shop.example",
  });
  delete process.env.SUPABASE_URL;
  const app = (await import("../src/server.js")).default;
  db = await import("../src/db.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = (await call("POST", "/api/tenants", { name: "روز", type: "cosmetics" })).data;
  B = (await call("POST", "/api/tenants", { name: "ركن", type: "cafe" })).data;
  db.saveTenant({ id: A.id, social: { profileId: "pA", accounts: { instagram: { id: "ig1", username: "rose", ok: true }, facebook: { id: "fb1", ok: true }, tiktok: { id: "tt1", ok: true } } } });
});
after(() => { server?.close(); mock.close(); });

test("القوالب: كل نوع مشروع يبدأ بهيكله، والحقول الفارغة ما توصل للنموذج", async () => {
  assert.match(A.knowledge.delivery, /✍️/);
  assert.equal(B.booking.enabled, true);
  await call("POST", "/api/simulate", { tenantId: A.id, text: "هلو" });
  const sys = JSON.stringify(claude.at(-1).system);
  assert.match(sys, /نوع البشرة/);
  assert.doesNotMatch(sys, /✍️/);
  assert.doesNotMatch(sys, /نوع المحل: كوفي/);
  const setup = (await call("GET", `/api/tenants/${A.id}/setup`)).data;
  assert.ok(setup.some((x) => !x.ok));
});

test("ويبهوك السوشيال: التوقيع الغلط والقديم مرفوض", async () => {
  assert.equal((await hook("comment.received", comment("bad"), { key: Buffer.from("x") })).status, 401);
  assert.equal((await hook("comment.received", comment("old"), { ts: 1000 })).status, 401);
  assert.equal(db.listComments(A.id).length, 0);
});

test("تعليق ← رد علني + رسالة خاصة، ومرة وحدة بس", async () => {
  script = [decision()];
  await hook("comment.received", comment("c1"));
  const c = await waitFor(() => byExt(A, "c1")?.status === "replied" && byExt(A, "c1"));
  assert.ok(c.publicSent && c.privateSent);
  assert.ok(z.some((x) => x.url === "/v2/comments/ig1:post1:c1/replies" && x.json.text === "سعره 18,000 ومتوفر" && x.auth === "Bearer zk"));
  assert.ok(z.some((x) => x.url === "/v2/comments/ig1:post1:c1/private-replies"));
  const conv = db.listConversations(A.id).find((x) => x.customerId === "uc1");
  assert.equal(conv.channel, "instagram");
  const n = z.length;
  await hook("comment.received", comment("c1"));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(z.length, n);
});

test("تعليق صاحب الصفحة ما ينرد عليه", async () => {
  const n = claude.length;
  await hook("comment.received", comment("own", { from: { id: "me", isOwner: true } }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(claude.length, n);
});

test("تيك توك: رد علني بدون رسالة خاصة", async () => {
  script = [decision()];
  await hook("comment.received", comment("t1", { platform: "tiktok" }, "tt1"));
  const c = await waitFor(() => byExt(A, "t1")?.status === "replied" && byExt(A, "t1"));
  assert.ok(!c.privateSent);
  assert.ok(!z.some((x) => x.url.includes("tt1") && x.url.includes("private")));
});

test("وضع الموافقة: يكتب وينتظر، وبعدها ينرسل بضغطة. وفشل الخاص ما يلغي العلني", async () => {
  await call("PUT", `/api/tenants/${A.id}`, { commentMode: "approve" });
  script = [decision()];
  const n = z.length;
  await hook("comment.received", comment("a1"));
  const c = await waitFor(() => byExt(A, "a1")?.status === "pending" && byExt(A, "a1"));
  assert.equal(z.length, n);
  failPrivate = true;
  const r = await call("POST", `/api/comments/${c.id}/send`, { publicReply: "معدل", privateMessage: "خاص" });
  failPrivate = false;
  assert.equal(r.data.status, "replied");
  assert.match(r.data.reason, /outside window/);
  assert.equal((await call("POST", `/api/comments/${c.id}/send`, { publicReply: "مرة ثانية" })).status, 400);
  await call("PUT", `/api/tenants/${A.id}`, { commentMode: "auto" });
});

test("رسالة تيك توك ← رد عن طريق نفس المحادثة", async () => {
  script = [{ content: [{ type: "text", text: "هلا بيك 🌹" }], stop_reason: "end_turn" }];
  await hook("message.received", { object: { id: "m1", platform: "tiktok", accountId: "tt1", conversationId: "cv1", direction: "incoming", message: "هلو", senderId: "s1", senderName: "علي" }, conversation: { participantId: "s1" } });
  const s = await waitFor(() => z.find((x) => x.url === "/v2/messages"));
  assert.equal(s.json.conversationId, "cv1");
  assert.match(s.json.message, /هلا/);
});

test("المخزون: الاستيراد، الخلصان، الطلب ينقص، والإلغاء يرجع", async () => {
  const imp = await call("POST", `/api/tenants/${A.id}/products/import`, { text: "الاسم | السعر | الكمية\nسيروم | 18,000 | ٢ | 30 مل\nروج أحمر | 9000 | 0" });
  assert.equal(imp.data.products.length, 2);
  const order = (qty) => tool("create_request", { kind: "order", summary: `${qty} سيروم`, customer_name: "سارة", phone: "0770", address: "بغداد", when: "", notes: "", total: qty * 18000, upsell_accepted: false });
  const cart = (qty) => tool("quote_order", { items: [{ name: "سيروم", qty }], delivery_fee: 0 });
  script = [
    order(2), // بدون حساب: ينرفض
    cart(5), order(5), // أكثر من الموجود: ينرفض
    cart(2), order(2),
    { content: [{ type: "text", text: "انسجل" }], stop_reason: "end_turn" },
  ];
  await hook("message.received", { object: { id: "m2", platform: "instagram", accountId: "ig1", conversationId: "cv2", direction: "incoming", message: "أريد سيروم", senderId: "s2" }, conversation: { participantId: "s2" } });
  const o = await waitFor(() => db.listOrders(A.id)[0]);
  assert.equal(db.listOrders(A.id).length, 1);
  assert.equal(o.summary, "2 سيروم");
  const stock = () => db.getTenant(A.id).products.find((p) => p.name === "سيروم").stock;
  assert.equal(stock(), 0);
  await call("PUT", `/api/orders/${o.id}`, { status: "cancelled" });
  assert.equal(stock(), 2);
  await call("PUT", `/api/orders/${o.id}`, { status: "confirmed" });
  assert.equal(stock(), 0);
  // اللوحة كانت مفتوحة على كمية قديمة: الحفظ ما يرجعها
  const p = db.getTenant(A.id).products[0];
  await call("PUT", `/api/tenants/${A.id}/products`, { products: [{ ...p, price: "19000", stock: "2", stockWas: "2" }] });
  assert.deepEqual([db.getTenant(A.id).products[0].price, stock()], [19000, 0]);
});

test("الحجز: ما ينحجز نفس الوقت مرتين", async () => {
  const { localDate, freeSlots } = await import("../src/booking.js");
  await call("PUT", `/api/tenants/${B.id}/booking`, { enabled: true, slotMinutes: 60, capacity: 1, leadMinutes: 0, days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ["18:00", "01:00"]])) });
  db.saveTenant({ id: B.id, social: { accounts: { instagram: { id: "ig2", ok: true } } } });
  const date = localDate(Date.now() + 2 * 86400_000);
  assert.equal(freeSlots(db.getTenant(B.id), date).slots.length, 7);
  const input = { service: "طاولة", date, time: "19:00", customer_name: "علي", phone: "0770", notes: "", total: 0, upsell_accepted: false };
  for (const s of ["b1", "b2"]) {
    script = [tool("book_appointment", input), { content: [{ type: "text", text: "تم" }], stop_reason: "end_turn" }];
    const n = claude.length;
    await hook("message.received", { object: { id: s, platform: "instagram", accountId: "ig2", conversationId: s, direction: "incoming", message: "احجزلي", senderId: s }, conversation: { participantId: s } });
    await waitFor(() => claude.length >= n + 2);
  }
  assert.equal(db.listOrders(B.id).length, 1);
  assert.ok(!freeSlots(db.getTenant(B.id), date).slots.includes("19:00"));
});

test("النشر: رفع مرة وحدة ← كل المنصات، وسناب يدوي، والحالة تتحدث", async () => {
  const up = await fetch(base + "/api/media", { method: "POST", headers: { ...ADMIN, "content-type": "video/mp4", "x-filename": encodeURIComponent("فيديو.mp4") }, body: Buffer.alloc(5000, 1) });
  assert.equal((await up.json()).url, "https://cdn.example/v.mp4");
  assert.equal(z.find((x) => x.url === "/put/up1").size, 5000);
  assert.equal((await fetch(base + "/api/media", { method: "POST", headers: { ...ADMIN, "content-type": "text/html" }, body: "x" })).status, 400);

  const media = { url: "https://cdn.example/v.mp4", type: "video", mimeType: "video/mp4", size: 5000, duration: 20, width: 1080, height: 1920 };
  const input = { tenantId: A.id, media, platforms: ["instagram", "facebook", "tiktok", "snapchat"], caption: "جديدنا", captions: { tiktok: "تيك" }, about: "سيروم" };
  assert.match((await call("POST", "/api/posts", input)).data.error, /تيك توك تطلب تأكيدك/);
  assert.match((await call("POST", "/api/posts", { ...input, consent: true, media: { ...media, duration: 700 } })).data.error, /تيك توك: مدة/);
  const p = (await call("POST", "/api/posts", { ...input, consent: true })).data;
  const sent = z.filter((x) => x.url === "/v2/posts").at(-1).json;
  assert.deepEqual(sent.platforms.map((x) => x.accountId), ["ig1", "fb1", "tt1"]);
  assert.equal(sent.platforms[1].platformOptions.contentType, "reel");
  assert.equal(sent.platforms[2].customContent, "تيك");
  assert.equal(p.platforms.find((x) => x.platform === "snapchat").status, "manual");
  await hook("post.partial", { object: { id: p.socialId, platforms: [{ platform: "instagram", status: "published", platformPostUrl: "https://instagram.com/p/9" }, { platform: "facebook", status: "published" }, { platform: "tiktok", status: "failed", error: { message: "limit" } }] } });
  const q = await waitFor(() => db.getPost(p.id).status === "partial" && db.getPost(p.id));
  assert.equal(q.platforms.find((x) => x.platform === "tiktok").error, "limit");
  assert.equal((await call("POST", `/api/posts/${p.id}/done`)).data.platforms.find((x) => x.platform === "snapchat").status, "done");
});

test("صاحب المحل: يشوف محله بس وما يغير الربط", async () => {
  await call("PUT", `/api/tenants/${A.id}/login`, { username: "rose", password: "rose-pass-1" });
  const O = auth("rose", "rose-pass-1");
  const g = (m, u, b) => call(m, u, b, O);
  const list = (await g("GET", "/api/tenants")).data;
  assert.deepEqual(list.map((t) => t.id), [A.id]);
  assert.deepEqual(list[0].login, { username: "rose" });
  assert.equal((await g("GET", `/api/orders?tenantId=${B.id}`)).data.every((o) => o.tenantId === A.id), true);
  const bConv = db.listConversations(B.id)[0].id, bOrder = db.listOrders(B.id)[0].id;
  for (const [m, u] of [["GET", `/api/conversations/${bConv}`], ["PUT", `/api/orders/${bOrder}`], ["PUT", `/api/tenants/${B.id}`], ["PUT", `/api/tenants/${B.id}/products`], ["DELETE", `/api/tenants/${A.id}`], ["POST", "/api/tenants"], ["POST", `/api/tenants/${A.id}/clone`], ["PUT", `/api/tenants/${A.id}/login`], ["POST", "/api/social/webhook"]])
    assert.equal((await g(m, u, m === "GET" ? undefined : { name: "x", status: "done" })).status, 403, `${m} ${u}`);
  await g("PUT", `/api/tenants/${A.id}`, { name: "روز ٢", type: "clinic", channels: { whatsapp: "HACK" }, secrets: { pageToken: "x" }, telegramChatId: "9" });
  const t = db.getTenant(A.id);
  assert.deepEqual([t.name, t.type, t.channels?.whatsapp || "", t.telegramChatId || ""], ["روز ٢", "cosmetics", "", ""]);
  await g("POST", "/api/simulate", { tenantId: B.id, text: "هلو" });
  assert.ok(!db.listConversations(B.id).some((c) => c.channel === "simulator"));
  assert.equal((await call("GET", "/api/me", undefined, auth("rose", "wrong"))).status, 401);
  assert.equal((await call("GET", "/api/me", undefined, {})).status, 401);
});

test("نسخ المشروع: المعلومات تنتقل، الحسابات والدخول لا", async () => {
  const { id } = (await call("POST", `/api/tenants/${A.id}/clone`, { name: "فرع جديد" })).data;
  const t = db.getTenant(id);
  assert.equal(t.products.length, 1);
  assert.notEqual(t.products[0].id, db.getTenant(A.id).products[0].id);
  assert.ok(!t.login && !t.social && !t.botEnabled);
});

test("ربط حساب: رابط، وأول رسالة من حساب جديد تعرف محلها لحالها", async () => {
  assert.equal((await call("POST", `/api/tenants/${B.id}/connect/instagram`)).data.url, "https://auth.example/go");
  assert.equal(z.findLast((x) => x.url === "/v2/connections").json.redirectUrl, "https://shop.example/connected.html");
  await hook("account.connected", { object: { id: "acc_new" } });
  await waitFor(() => db.getTenant(B.id).social.accounts?.instagram?.id === "acc_new");
});
