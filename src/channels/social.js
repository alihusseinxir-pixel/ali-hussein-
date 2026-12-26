// بوابة موحدة لفيسبوك وانستغرام وتيك توك (وسناب من يفتحوه) عبر Zernio API v2.
// ليش وسيط: Meta مسكرة صفحة المطورين على العراق، وتيك توك تطلب تدقيق طويل لكل تطبيق.
// الوسيط عنده الموافقات الرسمية، وصاحب المحل يربط حسابه بضغطة. الوثائق: https://docs.zernio.com
import crypto from "node:crypto";

const BASE = () => process.env.ZERNIO_API_URL || "https://api.zernio.com/v2";
export const socialEnabled = () => Boolean(process.env.ZERNIO_API_KEY);

// أسماء المنصات عندنا: فيسبوك كرسائل = messenger
export const toChannel = (platform) => (platform === "facebook" ? "messenger" : platform);
export const SOCIAL_PLATFORMS = ["instagram", "facebook", "tiktok", "snapchat", "whatsapp"];

async function call(method, path, { body, key } = {}) {
  if (!socialEnabled()) throw new Error("ZERNIO_API_KEY مو محدد بالسيرفر");
  const res = await fetch(BASE() + path, {
    method,
    signal: AbortSignal.timeout(60_000),
    headers: {
      Authorization: `Bearer ${process.env.ZERNIO_API_KEY}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(method === "POST" ? { "Idempotency-Key": key || crypto.randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const e = data?.error;
    const err = new Error(typeof e === "string" ? e : e?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = e?.code || "";
    throw err;
  }
  return data;
}

// ---------- الويبهوك ----------
/** توقيع Standard Webhooks: HMAC-SHA256 على «id.timestamp.body» */
export function validSocialSignature(req, now = Date.now()) {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  if (!secret) return false;
  const id = req.get("webhook-id") || "";
  const ts = req.get("webhook-timestamp") || "";
  if (!id || !/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const hmacKey = secret.startsWith("whsec_") ? Buffer.from(secret.slice(6), "base64") : Buffer.from(secret);
  const expected = crypto.createHmac("sha256", hmacKey).update(`${id}.${ts}.`).update(req.rawBody || "").digest();
  return (req.get("webhook-signature") || "").split(" ").some((part) => {
    const [v, sig = ""] = part.split(",");
    const given = Buffer.from(sig, "base64");
    return v === "v1" && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

/** يرجع { kind: "message"|"comment"|"post"|"account"|null, ... } بصيغتنا الموحدة */
export function parseSocialEvent(ev) {
  const data = ev?.data || {};
  const o = data.object;
  if (!o || ev.test) return { kind: null };

  if (ev.type === "message.received") {
    if (o.direction === "outgoing" || ev.dataTruncated || data.metadata?.standby) return { kind: null };
    const att = o.attachments?.[0];
    const isImage = att?.type === "image" && att.url;
    const text = o.message || data.metadata?.postbackTitle || (isImage ? "[صورة]" : att ? `[${att.type}]` : "");
    if (!text) return { kind: null };
    return {
      kind: "message",
      incoming: {
        via: "social",
        channel: toChannel(o.platform),
        accountId: o.accountId,
        customerId: data.conversation?.participantId || o.senderId || o.conversationId,
        customerName: o.senderName || "",
        socialConversationId: o.conversationId,
        text,
        externalId: `social:${o.accountId}:${o.id}`,
        mediaType: o.message ? null : att?.type,
        image: isImage ? { url: att.url } : null,
      },
    };
  }

  if (ev.type === "comment.received") {
    if (ev.dataTruncated || !o.message) return { kind: null };
    // المعرف: {accountId}:{platformPostId}:{platformCommentId}
    const accountId = decodeURIComponent(String(o.id).split(":")[0]);
    return {
      kind: "comment",
      comment: {
        externalId: o.id,
        accountId,
        platform: o.platform || "",
        text: o.message,
        author: { id: o.from?.id || "", name: o.from?.name || o.from?.username || "", isOwner: Boolean(o.from?.isOwner) },
        isReply: Boolean(o.parentId),
        post: {
          socialId: data.post?.id || null,
          platformPostId: data.post?.platformPostId || "",
          caption: data.post?.content || "",
          url: data.post?.permalink || "",
        },
      },
    };
  }

  if (/^post\.(published|failed|partial|cancelled)$/.test(ev.type)) return { kind: "post", post: o };
  if (/^account\.(connected|disconnected)$/.test(ev.type)) return { kind: "account" };
  return { kind: null };
}

// ---------- الرسائل والتعليقات ----------
const TEXT_LIMIT = { instagram: 1000, messenger: 2000, whatsapp: 4096, tiktok: 1000 };

/** يقسم النص الطويل عند نهاية سطر أو كلمة */
export function splitText(text, limit) {
  const parts = [];
  let rest = String(text).trim();
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit / 2) cut = limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export async function sendSocialMessage({ conversationId, channel, text, buttons = [] }) {
  const quick = channel !== "tiktok" && buttons.length > 0;
  // تيك توك ما بيها أزرار: نكتب الخيارات كنص
  const full = !quick && buttons.length ? `${text}\n\n${buttons.map((b) => `▫️ ${b}`).join("\n")}` : text;
  const parts = splitText(full, TEXT_LIMIT[channel] || 1000);
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1;
    await call("POST", "/messages", {
      body: {
        conversationId,
        message: part,
        ...(quick && last ? { quickReplies: buttons.slice(0, 3).map((b) => ({ title: b.slice(0, 20), payload: b.slice(0, 200) })) } : {}),
      },
    });
  }
}

export const replyToComment = (commentId, text) =>
  call("POST", `/comments/${encodeURIComponent(commentId)}/replies`, { body: { text }, key: `reply-${hash(commentId + text)}` });

/** رسالة خاصة لصاحب التعليق: فيسبوك وانستغرام بس، ومرة وحدة لكل تعليق */
export const privateReply = (commentId, text) =>
  call("POST", `/comments/${encodeURIComponent(commentId)}/private-replies`, { body: { text }, key: `private-${hash(commentId)}` });

const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 32);

// ---------- النشر ----------
export const createPost = (body, key) => call("POST", "/posts", { body, key });
export const getPost = (id) => call("GET", `/posts/${encodeURIComponent(id)}`);
export const deletePost = (id) => call("DELETE", `/posts/${encodeURIComponent(id)}`);

/** يمرر الملف من المتصفح للتخزين مباشرة (stream) بدون ما يتحمل بذاكرة السيرفر */
export async function uploadMedia({ filename, contentType, size, stream }) {
  const up = await call("POST", "/media/uploads", { body: { filename, contentType, size } });
  const res = await fetch(up.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(size) },
    body: stream,
    duplex: "half",
  });
  if (!res.ok) throw new Error(`فشل رفع الملف (${res.status})`);
  await call("POST", `/media/uploads/${encodeURIComponent(up.id)}/complete`);
  return { url: up.url };
}

// ---------- ربط الحسابات ----------
export async function ensureProfile(tenant) {
  if (tenant.social?.profileId) return tenant.social.profileId;
  const found = await call("GET", `/profiles?externalId=${encodeURIComponent(tenant.id)}`);
  if (found?.data?.[0]?.id) return found.data[0].id;
  const p = await call("POST", "/profiles", {
    body: { name: tenant.name.slice(0, 60), externalId: tenant.id, timezone: process.env.BUSINESS_TIMEZONE || "Asia/Baghdad" },
    key: `profile-${tenant.id}`,
  });
  return p.id;
}

/** يرجع رابط تسجيل الدخول اللي يفتحه صاحب المحل حتى يربط حسابه */
export async function connectUrl(profileId, platform, redirectUrl) {
  const c = await call("POST", "/connections", { body: { platform, profileId, hostedSelection: true, ...(redirectUrl ? { redirectUrl } : {}) } });
  if (!c.authUrl) throw new Error("المنصة ما رجعت رابط دخول");
  return c.authUrl;
}

export async function listAccounts(profileId) {
  const r = await call("GET", `/accounts?profileId=${encodeURIComponent(profileId)}&limit=100`);
  const out = {};
  for (const a of r?.data || []) {
    if (!SOCIAL_PLATFORMS.includes(a.platform) || a.isEnabled === false) continue;
    const ok = a.status === "connected" && !a.needsReconnection;
    if (out[a.platform]?.ok && !ok) continue;
    out[a.platform] = { id: a.id, username: a.username || "", name: a.displayName || "", ok };
  }
  return out;
}

export const WEBHOOK_EVENTS = [
  "message.received", "comment.received",
  "post.published", "post.failed", "post.partial", "post.cancelled",
  "account.connected", "account.disconnected",
];
/** يسجل الويبهوك مرة وحدة لكل النظام (ويحدثه إذا تغير الرابط أو السر) */
export async function ensureWebhook(url) {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  if (!secret) throw new Error("ZERNIO_WEBHOOK_SECRET مو محدد");
  const list = await call("GET", "/webhooks");
  const body = { name: "raddbot", url, secret, events: WEBHOOK_EVENTS, isActive: true };
  const mine = (list?.data || []).find((w) => w.name === "raddbot");
  return mine ? call("PATCH", `/webhooks/${encodeURIComponent(mine.id)}`, { body }) : call("POST", "/webhooks", { body });
}
