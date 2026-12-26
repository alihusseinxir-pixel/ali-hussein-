// الدخول: المدير (انت) يشوف كل المحلات، وصاحب المحل يدخل بحسابه ويشوف محله بس.
import crypto from "node:crypto";
import * as db from "./db.js";

const sha = (s) => crypto.createHash("sha256").update(s).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

export function makeLogin(username, password, tenantId) {
  const u = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(u) || u === "admin") throw new Error("اسم المستخدم: 3 لـ 30 حرف إنگليزي أو رقم");
  if (String(password || "").length < 8) throw new Error("كلمة السر لازم 8 أحرف أو أكثر");
  if (db.listTenants().some((t) => t.id !== tenantId && t.login?.username === u)) throw new Error("اسم المستخدم مأخوذ");
  const salt = crypto.randomBytes(16).toString("hex");
  return { username: u, salt, hash: crypto.scryptSync(password, salt, 32).toString("hex") };
}

const verified = new Map(); // حتى ما نعيد scrypt مع كل طلب من اللوحة
function checkTenant(t, password) {
  const key = sha(`${t.login.hash}:${password}`).toString("hex");
  if (verified.has(key)) return true;
  const ok = crypto.timingSafeEqual(crypto.scryptSync(password, t.login.salt, 32), Buffer.from(t.login.hash, "hex"));
  if (ok) {
    if (verified.size > 500) verified.clear();
    verified.set(key, true);
  }
  return ok;
}

// حد للمحاولات الغلط: 20 كل ربع ساعة لكل IP
const fails = new Map();
const WINDOW = 15 * 60_000;
export const clientIp = (req) => (req.get("x-forwarded-for") || req.ip || "").split(",").pop().trim(); // آخر قيمة يضيفها Render

/** يحط req.scope = null للمدير، أو رقم المحل لصاحبه */
export function adminAuth(req, res, next) {
  const pass = process.env.ADMIN_PASSWORD;
  req.scope = null;
  if (!pass) {
    // بدون كلمة سر = تشغيل محلي فقط. على الإنترنت نقفل اللوحة حتى ما يدخلها أحد
    if (process.env.NODE_ENV === "production") return res.status(503).send("ADMIN_PASSWORD مو محددة");
    if (!req.get("authorization")) return next();
  }
  const ip = clientIp(req);
  const recent = (fails.get(ip) || []).filter((t) => Date.now() - t < WINDOW);
  if (recent.length >= 20) return res.status(429).send("محاولات هواي، جرب بعد ربع ساعة");

  const header = req.get("authorization") || "";
  const raw = Buffer.from(header.split(" ")[1] || "", "base64").toString();
  const i = raw.indexOf(":");
  const user = raw.slice(0, Math.max(0, i)).trim().toLowerCase();
  const given = i < 0 ? "" : raw.slice(i + 1);
  if (given && pass && same(given, pass)) return next();
  const t = given && db.listTenants().find((x) => x.login?.username === user);
  if (t && checkTenant(t, given)) {
    req.scope = t.id;
    return next();
  }
  if (header) {
    if (fails.size > 5000) fails.clear();
    fails.set(ip, [...recent, Date.now()]);
  }
  res.set("WWW-Authenticate", 'Basic realm="raddbot"').sendStatus(401);
}

export const superOnly = (req, res, next) => (req.scope ? res.status(403).json({ error: "هاي الصلاحية للمدير بس" }) : next());
