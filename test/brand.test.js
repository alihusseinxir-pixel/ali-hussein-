import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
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

test("ملفات مشهد العيادة موجودة وفهرسها مطابق", () => {
  const js = fs.readFileSync("public/site/site.js", "utf8");
  const files = [...js.matchAll(/"(film\/(?:wide|tall)-\w+\.bin)"/g)].map((m) => m[1]);
  assert.equal(files.length, 2);
  for (const f of files) {
    const buf = fs.readFileSync(`public/site/${f}`);
    const head = buf.readUInt32LE(0);
    const { times, order, sizes } = JSON.parse(buf.subarray(4, 4 + head));
    assert.ok(times[0] === 0 && times.at(-1) === 5 && times.every((t, i) => !i || t > times[i - 1]), f);
    assert.deepEqual([...order].sort((a, b) => a - b), times.map((_, i) => i));
    assert.equal(4 + head + sizes.reduce((a, b) => a + b, 0), buf.length);
    assert.equal(buf.subarray(4 + head + 8, 4 + head + 12).toString(), "WEBP");
  }
});
