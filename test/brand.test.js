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

test("كل صور مشهد العيادة موجودة", () => {
  const js = fs.readFileSync("public/site/site.js", "utf8");
  for (const set of ["wide", "tall"]) {
    const times = JSON.parse(js.match(new RegExp(`${set}: (\\[.*?\\])`))[1]);
    assert.ok(times.every((t, i) => !i || t > times[i - 1]), set);
    times.forEach((_, i) => assert.ok(fs.existsSync(`public/site/film/${set}-${String(i).padStart(3, "0")}.webp`), `${set} ${i}`));
  }
});
