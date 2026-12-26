// تخزين بسيط بملف JSON — يكفي للنسخة الأولى (عشرات المحلات وآلاف المحادثات).
// لما يكبر المشروع نبدله بـ PostgreSQL بدون ما نغير باقي الكود، لأن كل الوصول يمر من هنا.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = process.env.DATA_DIR || path.resolve("data");
const DB_FILE = path.join(DATA_DIR, "db.json");

const empty = () => ({ tenants: [], conversations: [], messages: [], orders: [], comments: [], posts: [] });

let state = load();
let saveTimer = null;

// ---------- تخزين دائم على Supabase (اختياري) ----------
// السيرفرات المجانية تمسح الملفات كل ما تعيد التشغيل، فنحفظ نسخة بقاعدة بيانات Supabase.
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;
const SB_TOKEN = process.env.STORAGE_TOKEN;
const remote = () => Boolean(SB_URL && SB_KEY && SB_TOKEN);

async function rpc(fn, args) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: SB_TOKEN, ...args }),
  });
  if (!res.ok) throw new Error(`Supabase ${fn} ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/** يحمل البيانات من Supabase عند التشغيل (إذا مربوط) */
export async function init() {
  if (!remote()) return;
  const data = await rpc("raddbot_load", {});
  if (data) state = { ...empty(), ...data };
  console.log(`☁️  البيانات محملة من Supabase (${state.tenants.length} محل، ${state.conversations.length} محادثة)`);
}

let remoteTimer = null;
let remoteSaving = Promise.resolve();
function persistRemote() {
  if (!remote()) return;
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    remoteSaving = remoteSaving
      .then(() => rpc("raddbot_save", { p_data: state }))
      .catch((e) => console.error("[db] فشل الحفظ على Supabase:", e.message));
  }, 1000);
}
export async function flushRemote() {
  if (!remote()) return;
  clearTimeout(remoteTimer);
  await remoteSaving;
  await rpc("raddbot_save", { p_data: state }).catch((e) => console.error("[db]", e.message));
}

function load() {
  try {
    return { ...empty(), ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) };
  } catch {
    return empty();
  }
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 50);
  persistRemote();
}

export function flush() {
  clearTimeout(saveTimer);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, DB_FILE); // كتابة ذرية حتى الملف ما يخرب إذا انطفى السيرفر
}

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
const now = () => new Date().toISOString();

// ---------- المحلات (Tenants) ----------
export function listTenants() {
  return state.tenants;
}
export function getTenant(id) {
  return state.tenants.find((t) => t.id === id) || null;
}
/** يلقى المحل حسب رقم الواتساب أو صفحة الفيسبوك أو حساب الانستغرام اللي وصلت عليه الرسالة */
export function findTenantByChannel(channel, accountId) {
  return (
    state.tenants.find((t) => (t.channels?.[channel] || "") === String(accountId)) || null
  );
}
/** حساب مربوط عن طريق الوسيط (فيسبوك، انستغرام، تيك توك...) */
export function findTenantBySocialAccount(accountId) {
  if (!accountId) return null;
  return state.tenants.find((t) => Object.values(t.social?.accounts || {}).some((a) => a.id === accountId)) || null;
}
export function saveTenant(data) {
  const existing = data.id && getTenant(data.id);
  if (existing) {
    Object.assign(existing, data, { updatedAt: now() });
    persist();
    return existing;
  }
  const t = { botEnabled: true, channels: {}, ...data, id: newId("biz"), createdAt: now(), updatedAt: now() };
  state.tenants.push(t);
  persist();
  return t;
}
export function deleteTenant(id) {
  state.tenants = state.tenants.filter((t) => t.id !== id);
  const convIds = new Set(state.conversations.filter((c) => c.tenantId === id).map((c) => c.id));
  state.conversations = state.conversations.filter((c) => c.tenantId !== id);
  state.messages = state.messages.filter((m) => !convIds.has(m.conversationId));
  state.orders = state.orders.filter((o) => o.tenantId !== id);
  state.comments = state.comments.filter((c) => c.tenantId !== id);
  state.posts = state.posts.filter((p) => p.tenantId !== id);
  persist();
}

// ---------- المحادثات ----------
export function getOrCreateConversation({ tenantId, channel, customerId, customerName }) {
  let c = state.conversations.find(
    (x) => x.tenantId === tenantId && x.channel === channel && x.customerId === customerId
  );
  if (!c) {
    c = {
      id: newId("conv"),
      tenantId,
      channel,
      customerId,
      customerName: customerName || "",
      mode: "bot", // bot = النظام يرد | human = موظف ماسك المحادثة
      handoffReason: "",
      unread: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    state.conversations.push(c);
  } else if (customerName && !c.customerName) {
    c.customerName = customerName;
  }
  persist();
  return c;
}
export function getConversation(id) {
  return state.conversations.find((c) => c.id === id) || null;
}
export function updateConversation(id, patch) {
  const c = getConversation(id);
  if (!c) return null;
  Object.assign(c, patch, { updatedAt: now() });
  persist();
  return c;
}
export function listConversations(tenantId) {
  return state.conversations
    .filter((c) => !tenantId || c.tenantId === tenantId)
    .map((c) => {
      const msgs = state.messages.filter((m) => m.conversationId === c.id);
      return { ...c, lastMessage: msgs[msgs.length - 1] || null };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// ---------- الرسائل ----------
/** role: customer | bot | staff | note (ملاحظة داخلية ما توصل للزبون) */
export function addMessage({ conversationId, role, text, externalId, media, buttons }) {
  if (externalId && state.messages.some((m) => m.externalId === externalId)) return null; // ميتا أحياناً تعيد نفس الرسالة
  const m = { id: newId("msg"), conversationId, role, text, externalId: externalId || null, at: now() };
  if (media) m.media = media;
  if (buttons?.length) m.buttons = buttons;
  state.messages.push(m);
  const c = getConversation(conversationId);
  if (c) {
    c.updatedAt = m.at;
    if (role === "customer") c.unread = (c.unread || 0) + 1;
  }
  persist();
  return m;
}
export function listMessages(conversationId, limit = 200) {
  return state.messages.filter((m) => m.conversationId === conversationId).slice(-limit);
}

// ---------- الطلبات والحجوزات ----------
export function addOrder(data) {
  const o = { id: newId("ord"), status: "new", ...data, createdAt: now() };
  state.orders.push(o);
  persist();
  return o;
}
export function listOrders(tenantId) {
  return state.orders
    .filter((o) => !tenantId || o.tenantId === tenantId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function updateOrder(id, patch) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return null;
  Object.assign(o, patch);
  persist();
  return o;
}

export const getOrder = (id) => state.orders.find((x) => x.id === id) || null;

// ---------- التعليقات ----------
const MAX_COMMENTS = 3000; // نحتفظ بالأحدث حتى تبقى البيانات خفيفة
export function addComment(data) {
  if (state.comments.some((c) => c.externalId === data.externalId)) return null;
  const c = { id: newId("cmt"), ...data, at: now() };
  state.comments.push(c);
  if (state.comments.length > MAX_COMMENTS) state.comments = state.comments.slice(-MAX_COMMENTS);
  persist();
  return c;
}
export const getComment = (id) => state.comments.find((c) => c.id === id) || null;
export const listComments = (tenantId) => state.comments.filter((c) => c.tenantId === tenantId).reverse();
export function updateComment(id, patch) {
  const c = getComment(id);
  if (!c) return null;
  Object.assign(c, patch);
  persist();
  return c;
}

// ---------- المنشورات ----------
export function addPost(data) {
  const p = { id: newId("pst"), ...data, createdAt: now() };
  state.posts.push(p);
  persist();
  return p;
}
export const getPost = (id) => state.posts.find((p) => p.id === id) || null;
export const listPosts = (tenantId) => state.posts.filter((p) => p.tenantId === tenantId).reverse();
export const findPostBySocialId = (tenantId, socialId) =>
  (socialId && state.posts.find((p) => p.socialId === socialId && (!tenantId || p.tenantId === tenantId))) || null;
export function updatePost(id, patch) {
  const p = getPost(id);
  if (!p) return null;
  Object.assign(p, patch);
  persist();
  return p;
}

export function _resetForTests() {
  state = empty();
}

// ---------- الإحصائيات ----------
/** قنوات التجربة (من اللوحة ومن موقع البيع) ما تنحسب بالإحصائيات */
export const TEST_CHANNELS = new Set(["simulator", "demo"]);
/** المواعيد اللي وقتها ضمن الفترة: كم واحد حضر، وكم واحد ما إجا */
function appointmentStats(tenantId, since) {
  const all = state.orders.filter((o) => o.tenantId === tenantId && !TEST_CHANNELS.has(o.channel) && o.kind === "appointment" && o.bookingAt);
  const past = all.filter((o) => o.bookingAt >= since && o.bookingAt <= Date.now());
  const count = (list, f) => list.filter(f).length;
  return {
    reminded: count(all, (o) => o.reminderSent && o.bookingAt >= since),
    confirmed: count(all, (o) => o.attendance === "confirmed" && o.bookingAt >= since),
    cancelledEarly: count(all, (o) => o.cancelledBy === "customer" && o.bookingAt >= since),
    attended: count(past, (o) => o.status === "done"),
    noShow: count(past, (o) => o.status === "no_show"),
  };
}
export function analytics(tenantId, days = 30) {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const convs = state.conversations.filter((c) => c.tenantId === tenantId && !TEST_CHANNELS.has(c.channel) && Date.parse(c.createdAt) >= since);
  const orders = state.orders.filter((o) => o.tenantId === tenantId && !TEST_CHANNELS.has(o.channel) && Date.parse(o.createdAt) >= since && o.status !== "cancelled");
  const convIds = new Set(convs.map((c) => c.id));
  const orderedConvs = new Set(orders.map((o) => o.conversationId).filter((id) => convIds.has(id)));
  const msgs = state.messages.filter((m) => convIds.has(m.conversationId));
  const revenue = orders.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const followups = convs.filter((c) => c.followupSentAt);
  const byChannel = {};
  for (const c of convs) byChannel[c.channel] = (byChannel[c.channel] || 0) + 1;
  const returning = new Set(convs.filter((c) => (c.profile?.orderCount || 0) > 1).map((c) => c.id)).size;
  return {
    days,
    conversations: convs.length,
    orders: orders.length,
    conversion: convs.length ? orderedConvs.size / convs.length : 0,
    revenue,
    avgOrder: orders.length ? Math.round(revenue / orders.length) : 0,
    upsellRate: orders.length ? orders.filter((o) => o.upsell_accepted).length / orders.length : 0,
    handoffs: convs.filter((c) => c.stage === "handoff" || c.mode === "human").length,
    followupsSent: followups.length,
    followupWins: orders.filter((o) => o.afterFollowup).length,
    returningCustomers: returning,
    botMessages: msgs.filter((m) => m.role === "bot").length,
    byChannel,
    comments: state.comments.filter((c) => c.tenantId === tenantId && Date.parse(c.at) >= since).length,
    commentsReplied: state.comments.filter((c) => c.tenantId === tenantId && Date.parse(c.at) >= since && c.status === "replied").length,
    appointments: appointmentStats(tenantId, since),
    postsPublished: state.posts.filter((p) => p.tenantId === tenantId && Date.parse(p.createdAt) >= since && ["published", "partial"].includes(p.status)).length,
  };
}

export function getMessage(id) {
  return state.messages.find((m) => m.id === id) || null;
}
export function updateMessage(id, patch) {
  const m = getMessage(id);
  if (!m) return null;
  Object.assign(m, patch);
  persist();
  return m;
}

// ---------- التعلم من الموظفين ----------
const MAX_LEARNED = 25;
/** يحفظ مثال (سؤال الزبون ← الرد الصحيح) حتى النظام يقلده */
export function addLearnedExample(tenantId, example) {
  const t = getTenant(tenantId);
  if (!t || !example.customer || !example.reply) return null;
  t.learned = [{ id: newId("ex"), at: now(), ...example }, ...(t.learned || [])].slice(0, MAX_LEARNED);
  persist();
  return t.learned[0];
}
export function removeLearnedExample(tenantId, exampleId) {
  const t = getTenant(tenantId);
  if (!t) return;
  t.learned = (t.learned || []).filter((e) => e.id !== exampleId);
  persist();
}
export function addReport(tenantId, report) {
  const t = getTenant(tenantId);
  if (!t) return null;
  t.reports = [{ id: newId("rep"), at: now(), ...report }, ...(t.reports || [])].slice(0, 14);
  persist();
  return t.reports[0];
}
