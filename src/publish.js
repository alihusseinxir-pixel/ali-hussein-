// النشر: صاحب المحل يرفع الفيديو مرة وحدة هنا، والنظام ينشره على كل المنصات المربوطة (هسه أو بموعد).
import * as db from "./db.js";
import * as social from "./channels/social.js";
import { notifyText } from "./notify.js";
import { localDate } from "./booking.js";

export const PUBLISH_PLATFORMS = ["instagram", "facebook", "tiktok", "snapchat"];
const NAME = { instagram: "انستغرام", facebook: "فيسبوك", tiktok: "تيك توك", snapchat: "سناب شات" };
const CAPTION_LIMIT = { instagram: 2200, facebook: 5000, tiktok: 2200, snapchat: 160 };
const MB = 1024 * 1024;

/** حدود كل منصة، نفحصها قبل الرفع حتى صاحب المحل يعرف المشكلة فوراً */
export function checkMedia(platform, m, format) {
  const isVideo = m.type === "video", d = Number(m.duration) || 0, size = Number(m.size) || 0;
  const p = [];
  const between = (min, max) => {
    if (isVideo && d && (d < min || d > max)) p.push(`مدة الفيديو ${Math.round(d)} ثانية، والمسموح من ${min} لـ ${max} ثانية`);
  };
  if (platform === "instagram") {
    between(3, format === "story" ? 60 : 900);
    if (isVideo && size > (format === "story" ? 100 : 300) * MB) p.push(`حجم الفيديو أكبر من ${format === "story" ? 100 : 300}MB`);
    if (!isVideo && !["image/jpeg", "image/png"].includes(m.mimeType)) p.push("الصورة لازم JPG أو PNG");
  }
  if (platform === "facebook" && format === "story") between(3, 60);
  if (platform === "tiktok") {
    if (format === "story") p.push("تيك توك ما تدعم الستوري من النظام");
    between(3, 600);
  }
  if (platform === "snapchat") {
    between(5, 60);
    if (isVideo && m.mimeType !== "video/mp4") p.push("سناب يقبل MP4 بس");
    if (isVideo && size > 500 * MB) p.push("حجم الفيديو أكبر من 500MB");
  }
  if (isVideo && !["video/mp4", "video/quicktime"].includes(m.mimeType)) p.push("نوع الفيديو لازم MP4 أو MOV");
  return [...new Set(p)].map((x) => `${NAME[platform]}: ${x}`);
}

export function platformOptions(platform, m, format) {
  if (platform === "instagram") return format === "story" ? { contentType: "story" } : {};
  if (platform === "facebook") {
    if (format === "story") return { contentType: "story" };
    const vertical = m.height > m.width;
    return m.type === "video" && vertical && m.duration >= 3 && m.duration <= 90 ? { contentType: "reel" } : {};
  }
  if (platform === "tiktok")
    return {
      privacyLevel: "PUBLIC_TO_EVERYONE",
      allowComment: true,
      ...(m.type === "video" ? { allowDuet: true, allowStitch: true } : {}),
      commercialContentType: "brand_organic", // المحل يروج لنفسه، وتيك توك تطلب الإفصاح
      contentPreviewConfirmed: true,
      expressConsentGiven: true,
    };
  return { contentType: format !== "story" && m.type === "video" ? "spotlight" : "story" };
}

export async function publish(tenant, input) {
  const caption = String(input.caption || "").trim();
  const captions = input.captions || {};
  const about = String(input.about || "").trim().slice(0, 500);
  const format = input.format === "story" ? "story" : "feed";
  const m = input.media || {};
  const platforms = [...new Set(input.platforms || [])].filter((p) => PUBLISH_PLATFORMS.includes(p));
  if (!platforms.length) throw new Error("اختار منصة وحدة على الأقل");
  if (!/^https:\/\//.test(m.url || "") || !["video", "image"].includes(m.type)) throw new Error("ارفع فيديو أو صورة أولاً");
  if (platforms.includes("tiktok") && input.consent !== true) throw new Error("تيك توك تطلب تأكيدك إنك شفت الفيديو وتوافق على نشره");

  const media = { url: m.url, type: m.type, mimeType: String(m.mimeType || ""), size: Number(m.size) || 0, duration: Number(m.duration) || 0, width: Number(m.width) || 0, height: Number(m.height) || 0 };
  const problems = platforms.flatMap((p) => checkMedia(p, media, format));
  const accounts = tenant.social?.accounts || {};
  for (const p of platforms) {
    if (p !== "snapchat" && !accounts[p]?.ok) problems.push(`${NAME[p]}: الحساب مو مربوط، اربطه من تبويب «الربط»`);
    const text = String(captions[p] || caption);
    if (p !== "snapchat" && text.length > CAPTION_LIMIT[p]) problems.push(`${NAME[p]}: النص أطول من ${CAPTION_LIMIT[p]} حرف`);
  }
  let when = null;
  if (input.scheduledFor) {
    when = Date.parse(input.scheduledFor);
    if (Number.isNaN(when)) problems.push("وقت النشر مو صحيح");
    else if (when < Date.now() + 2 * 60_000) problems.push("وقت النشر لازم بالمستقبل");
  }
  if (problems.length) throw new Error(problems.join("\n"));

  // سناب ما فاتحة النشر عن طريق وسيطنا لهسه: إذا الحساب مو مربوط نجهزله الملف والنص وينشره صاحب المحل بضغطة
  const auto = platforms.filter((p) => p !== "snapchat" || accounts.snapchat?.ok);
  const post = db.addPost({
    tenantId: tenant.id, caption, about, format, media,
    scheduledFor: when ? new Date(when).toISOString() : null,
    status: auto.length ? "sending" : "manual",
    platforms: platforms.map((p) => ({ platform: p, caption: String(captions[p] || caption), status: auto.includes(p) ? "pending" : "manual", url: "", error: "" })),
  });

  if (auto.length) {
    try {
      const r = await social.createPost(
        {
          content: caption || String(captions[auto[0]] || ""),
          mediaItems: [{ type: media.type, url: media.url, ...(media.mimeType ? { mimeType: media.mimeType } : {}) }],
          platforms: auto.map((p) => ({
            platform: p,
            accountId: accounts[p].id,
            ...(captions[p] ? { customContent: String(captions[p]).slice(0, CAPTION_LIMIT[p]) } : p === "snapchat" ? { customContent: caption.slice(0, 160) } : {}),
            platformOptions: platformOptions(p, media, format),
          })),
          ...(when ? { scheduledFor: new Date(when).toISOString() } : { publishNow: true }),
          metadata: { tenantId: tenant.id, postId: post.id },
        },
        post.id
      );
      db.updatePost(post.id, { socialId: r.id });
      applyPostUpdate(r);
    } catch (err) {
      db.updatePost(post.id, {
        status: "failed",
        platforms: post.platforms.map((x) => (auto.includes(x.platform) ? { ...x, status: "failed", error: err.message } : x)),
      });
      throw new Error(`ما انشر: ${err.message}`);
    }
  }
  if (post.platforms.some((x) => x.status === "manual")) {
    const x = post.platforms.find((y) => y.status === "manual");
    notifyText(tenant, `👻 سناب شات - ${tenant.name}\nالفيديو جاهز، انشره يدوي${when ? ` يوم ${localDate(when)}` : ""}:\n${media.url}\n\nالنص:\n${x.caption}`).catch((e) => console.error("[notify]", e.message));
  }
  return db.getPost(post.id);
}

/** تحديث الحالة من الويبهوك أو من القراءة المباشرة */
export function applyPostUpdate(remote) {
  // الويبهوك ممكن يوصل قبل ما نحفظ رقم المنشور، فنعتمد على رقمنا المحفوظ بالـ metadata
  const post = db.findPostBySocialId(null, remote?.id) || db.getPost(remote?.metadata?.postId);
  if (!post || !Array.isArray(remote.platforms)) return null;
  const platforms = post.platforms.map((x) => {
    const leg = remote.platforms.find((l) => l.platform === x.platform);
    if (!leg || x.status === "manual" || x.status === "done") return x;
    return { ...x, status: leg.status, url: leg.platformPostUrl || x.url, error: leg.error?.message || "" };
  });
  const st = platforms.filter((x) => !["manual", "done"].includes(x.status)).map((x) => x.status);
  const all = (s) => st.every((x) => x === s);
  const status = !st.length ? "manual" : all("published") ? "published" : all("failed") ? "failed" : all("cancelled") ? "cancelled"
    : st.every((x) => ["published", "failed", "cancelled"].includes(x)) ? "partial"
    : post.scheduledFor && Date.parse(post.scheduledFor) > Date.now() ? "scheduled" : "publishing";
  const failedNow = platforms.filter((x, i) => x.status === "failed" && post.platforms[i].status !== "failed");
  const updated = db.updatePost(post.id, { platforms, status });
  if (failedNow.length) {
    const tenant = db.getTenant(post.tenantId);
    if (tenant) notifyText(tenant, `⚠️ منشور ما نزل - ${tenant.name}\n${failedNow.map((x) => `${NAME[x.platform]}: ${x.error || "سبب غير معروف"}`).join("\n")}`).catch(() => {});
  }
  return updated;
}

export async function refreshPost(id) {
  const post = db.getPost(id);
  if (!post?.socialId) return post;
  applyPostUpdate(await social.getPost(post.socialId));
  return db.getPost(id);
}

export async function cancelPost(id) {
  const post = db.getPost(id);
  if (!post) throw new Error("المنشور مو موجود");
  if (post.status !== "scheduled") throw new Error("بس المنشور المجدول ينلغي من هنا");
  await social.deletePost(post.socialId);
  return db.updatePost(id, { status: "cancelled", platforms: post.platforms.map((x) => ({ ...x, status: "cancelled" })) });
}

export function markManualDone(id) {
  const post = db.getPost(id);
  if (!post) throw new Error("المنشور مو موجود");
  return db.updatePost(id, {
    status: post.status === "manual" ? "published" : post.status,
    platforms: post.platforms.map((x) => (x.status === "manual" ? { ...x, status: "done" } : x)),
  });
}
