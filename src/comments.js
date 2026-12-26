// التعليقات: يقرأ التعليق ويه نص المنشور، يرد عليه علناً، ويفتح محادثة خاصة ويه الزبون (فيسبوك وانستغرام).
import * as db from "./db.js";
import { aiEnabled, decideComment } from "./brain.js";
import { replyToComment, privateReply, toChannel } from "./channels/social.js";
import { notifyText } from "./notify.js";

const PRIVATE_OK = new Set(["facebook", "instagram"]); // تيك توك ما تسمح برسالة خاصة من تعليق بمنطقتنا
const MAX_PER_AUTHOR_POST = 3; // حتى ما ندخل بدوامة ردود ويه نفس الشخص
const PLATFORM_AR = { facebook: "فيسبوك", instagram: "انستغرام", tiktok: "تيك توك" };

export async function handleComment(tenant, incoming) {
  if (incoming.author.isOwner) return null;
  const { externalId, accountId, ...rest } = incoming;
  const platform = rest.platform || Object.entries(tenant.social?.accounts || {}).find(([, a]) => a.id === accountId)?.[0] || "";
  const mode = tenant.commentMode || "auto"; // auto | approve | off
  const before = db.listComments(tenant.id).filter((c) => c.author.id && c.author.id === rest.author.id && c.post.platformPostId === rest.post.platformPostId && c.status === "replied").length;
  const c = db.addComment({ ...rest, platform, externalId, tenantId: tenant.id, status: "new" });
  if (!c) return null; // مكرر
  if (!tenant.botEnabled || mode === "off") return c;
  if (before >= MAX_PER_AUTHOR_POST) return db.updateComment(c.id, { status: "pending", reason: "الشخص علق هواي على نفس المنشور، خليناها إلك" });
  if (!aiEnabled()) return db.updateComment(c.id, { status: "pending", reason: "ماكو مفتاح Claude" });

  let d;
  try {
    const own = db.findPostBySocialId(tenant.id, rest.post.socialId);
    d = await decideComment({ tenant, comment: c, about: own?.about || "", canMessage: PRIVATE_OK.has(platform) });
  } catch (err) {
    console.error("[comments]", err.message);
    return db.updateComment(c.id, { status: "pending", reason: `ما گدر النظام يكتب رد: ${err.message}` });
  }
  if (db.getComment(c.id)?.status !== "new") return db.getComment(c.id); // الموظف سبقنا وتصرف بيه من اللوحة
  const draft = { publicReply: d.public_reply.trim(), privateMessage: PRIVATE_OK.has(platform) ? d.private_message.trim() : "", intent: d.intent };
  if (d.needs_human) {
    notifyText(tenant, `🔔 تعليق يحتاجك - ${tenant.name}\n${PLATFORM_AR[platform] || platform} · ${c.author.name || "زبون"}\n«${c.text}»${c.post.url ? `\n${c.post.url}` : ""}`).catch((e) => console.error("[notify]", e.message));
  }
  if (d.action === "ignore" || (!draft.publicReply && !draft.privateMessage))
    return db.updateComment(c.id, { ...draft, status: d.needs_human ? "pending" : "ignored" });
  if (mode === "approve") return db.updateComment(c.id, { ...draft, status: "pending" });
  return sendCommentReply(c.id, draft);
}

/** يرسل الرد (تلقائي أو بعد موافقة صاحب المحل) */
export async function sendCommentReply(commentId, { publicReply = "", privateMessage = "", intent } = {}) {
  const c = db.getComment(commentId);
  if (!c) throw new Error("التعليق مو موجود");
  if (["replied", "sending"].includes(c.status)) throw new Error("انرد على هذا التعليق من قبل");
  const tenant = db.getTenant(c.tenantId);
  db.updateComment(c.id, { status: "sending" });
  const patch = { publicReply, privateMessage, ...(intent ? { intent } : {}), reason: "" };
  const problems = [];

  if (publicReply) {
    if (c.publicSent) patch.publicSent = true;
    else
      try {
        await replyToComment(c.externalId, publicReply);
        patch.publicSent = true;
      } catch (err) {
        problems.push(`الرد العلني ما انرسل: ${err.message}`);
      }
  }
  if (privateMessage && PRIVATE_OK.has(c.platform) && !c.privateSent) {
    try {
      await privateReply(c.externalId, privateMessage);
      patch.privateSent = true;
      // نحفظ الرسالة بمحادثة الزبون، فمن يجاوب بالخاص النظام يعرف عن شنو يحچي
      if (c.author.id) {
        const conv = db.getOrCreateConversation({ tenantId: tenant.id, channel: toChannel(c.platform), customerId: c.author.id, customerName: c.author.name });
        db.updateConversation(conv.id, { via: "social" });
        db.addMessage({ conversationId: conv.id, role: "customer", text: `(تعليق على منشور${c.post.caption ? ` «${c.post.caption.slice(0, 120)}»` : ""}) ${c.text}` });
        db.addMessage({ conversationId: conv.id, role: "bot", text: privateMessage });
        db.updateConversation(conv.id, { unread: 0 });
      }
    } catch (err) {
      problems.push(`الرسالة الخاصة ما انرسلت: ${err.message}`);
    }
  }
  patch.status = patch.publicSent || patch.privateSent ? "replied" : "failed";
  patch.reason = problems.join(" · ");
  return db.updateComment(c.id, patch);
}
