import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { rebrandSales, SALES_TENANT } from "../src/seed.js";

test("محل المبيعات القديم يتبدل اسمه، وتعديلات اللوحة تبقى", () => {
  const old = { id: "s1", name: "رد — نظام الرد الآلي", knowledge: { description: "رد: نظام يرد على رسائل", menu: "سعر معدل: 99,000", faq: "ج: الرد العادي جملة ثابتة. رد يفهم السؤال" } };
  const n = rebrandSales(old);
  assert.equal(n.name, "شتأمر");
  assert.equal(n.knowledge.description, "شتأمر: نظام يرد على رسائل");
  assert.equal(n.knowledge.menu, "سعر معدل: 99,000");
  assert.match(n.knowledge.faq, /شتأمر يفهم/);
  assert.equal(rebrandSales({ ...old, ...n }), null);
  assert.equal(rebrandSales(SALES_TENANT), null);
});

test("الموقع للعيادات والمراكز بس: بدون أسعار وبدون كلمة محل", () => {
  const text = fs.readFileSync("public/site/index.html", "utf8").replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(text, /محل|زبون|دينار|\d{2,3},000/);
});

test("ملفات مشهد العيادة موجودة، وأسماء الفيديوهات مطابقة لمحتواها", () => {
  const page = fs.readFileSync("public/site/site.js", "utf8") + fs.readFileSync("public/site/index.html", "utf8");
  const files = [...new Set([...page.matchAll(/film\/[\w-]+\.(?:mp4|webp)/g)].map((m) => m[0]))];
  assert.equal(files.filter((f) => f.endsWith(".mp4")).length, 6);
  for (const f of files) {
    const buf = fs.readFileSync(`public/site/${f}`);
    if (!f.endsWith(".mp4")) continue;
    // الاسم من المحتوى لأن المتصفح يحفظ الملف سنة، والفهرس (moov) بالبداية حتى يشتغل قبل ما يكمل التنزيل
    assert.ok(f.includes(createHash("sha256").update(buf).digest("hex").slice(0, 8)), f);
    assert.ok(buf.indexOf("moov") > 0 && buf.indexOf("moov") < buf.indexOf("mdat"), f);
  }
});

test("روابط site.css و site.js بيها رقم نسختها الحالية", () => {
  const html = fs.readFileSync("public/site/index.html", "utf8");
  for (const f of ["site.css", "site.js"]) {
    const v = createHash("sha256").update(fs.readFileSync(`public/site/${f}`)).digest("hex").slice(0, 8);
    assert.ok(html.includes(`${f}?v=${v}`), `بدّل رقم ${f} بـ index.html إلى ${v}`);
  }
});
