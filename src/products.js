// مخزون المنتجات: النظام يعرف شنو موجود وشنو خلص، وينقص الكمية كل ما ينسجل طلب.
import crypto from "node:crypto";
import * as db from "./db.js";
import { normalize, fmt } from "./pricing.js";

const PROMPT_LIMIT = 60; // أكثر من هيچ يصير البحث بالأداة بدل ما نحمل القائمة كلها

const num = (v) => {
  const s = String(v ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[,٬\s]/g, "");
  return s === "" || Number.isNaN(Number(s)) ? null : Number(s);
};

/** stock فارغ = متوفر دائماً (ما نحسب كمية) */
export function cleanProduct(p) {
  const name = String(p.name || "").trim().slice(0, 120);
  const price = num(p.price);
  const stock = num(p.stock);
  if (!name) throw new Error("اسم المنتج مطلوب");
  if (price === null || price < 0) throw new Error(`سعر «${name}» مو صحيح`);
  if (stock !== null && (stock < 0 || !Number.isInteger(stock))) throw new Error(`كمية «${name}» مو صحيحة`);
  return {
    id: /^prd_[a-z0-9]+$/.test(p.id || "") ? p.id : `prd_${crypto.randomBytes(5).toString("hex")}`,
    name, price, stock,
    options: String(p.options || "").trim().slice(0, 300),
    description: String(p.description || "").trim().slice(0, 500),
  };
}

/** كل سطر: الاسم | السعر | الكمية | الدرجات/المقاسات | الوصف (أو أعمدة منسوخة من إكسل) */
export function parseProducts(text) {
  return String(text || "").split("\n").map((l) => l.trim()).filter(Boolean)
    .map((line) => {
      const [name, price, stock, options, description] = line.split(line.includes("\t") ? "\t" : "|").map((x) => x.trim());
      return { name, price, stock, options, description };
    })
    .filter((p, i) => !(i === 0 && num(p.price) === null)) // سطر العناوين
    .map(cleanProduct);
}

export const available = (p) => p.stock === null || p.stock === undefined || p.stock > 0;
const line = (p) =>
  `- ${p.name}: ${fmt(p.price)}${available(p) ? "" : " (خلصان حالياً)"}${p.options ? ` | الخيارات: ${p.options}` : ""}${p.description ? ` | ${p.description}` : ""}`;

export function productsPrompt(products = []) {
  if (!products.length) return "";
  if (products.length <= PROMPT_LIMIT)
    return `## المنتجات والمخزون (محدثة لحظياً)\n${products.map(line).join("\n")}\nالمنتج المكتوب عليه «خلصان» مو متوفر: گول بصراحة واقترح أقرب بديل متوفر. غيره متوفر. للكمية المضبوطة استخدم search_products.`;
  return `## المنتجات والمخزون\nعدنا ${products.length} منتج. قبل ما تگول موجود أو مو موجود أو تذكر سعر، استخدم search_products.`;
}

export function searchProducts(products = [], query) {
  const words = normalize(query).split(" ").filter((w) => w.length > 1);
  const hits = products
    .map((p) => {
      const hay = normalize(`${p.name} ${p.options} ${p.description}`);
      return { p, score: words.filter((w) => hay.includes(w)).length + (normalize(p.name).includes(normalize(query)) ? 2 : 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || Number(available(b.p)) - Number(available(a.p)))
    .slice(0, 8);
  if (!hits.length) return "ماكو منتج بهذا الاسم عندنا. گول للزبون بصراحة، أو جرب كلمة ثانية (نوع المنتج أو الماركة).";
  return hits.map(({ p }) => `${line(p)} | الكمية: ${p.stock ?? "متوفر"}`).join("\n");
}

/** يتأكد إن الكمية تكفي. يرجع نص المشكلة أو "" */
export function shortage(products = [], lines = []) {
  const need = {};
  for (const l of lines) if (l.productId) need[l.productId] = (need[l.productId] || 0) + l.qty;
  const bad = [];
  for (const [id, qty] of Object.entries(need)) {
    const p = products.find((x) => x.id === id);
    if (!p) bad.push("منتج بالسلة انحذف من القائمة، احسب الطلب من جديد");
    else if (p.stock !== null && p.stock !== undefined && p.stock < qty) bad.push(p.stock ? `${p.name}: باقي ${p.stock} بس` : `${p.name}: خلصان`);
  }
  return bad.join("، ");
}

/** direction = -1 عند الطلب، +1 عند الإلغاء */
export function moveStock(tenantId, lines = [], direction) {
  const t = db.getTenant(tenantId);
  if (!t?.products?.length || !lines.some((l) => l.productId)) return;
  const products = t.products.map((p) => {
    const qty = lines.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty, 0);
    return qty && p.stock !== null && p.stock !== undefined ? { ...p, stock: Math.max(0, p.stock + direction * qty) } : p;
  });
  db.saveTenant({ id: tenantId, products });
}

