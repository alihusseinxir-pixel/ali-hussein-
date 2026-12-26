import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rebrandSales, PROSPECTS, SALES_TENANT } from "../src/seed.js";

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

test("تجربة الموقع إلها عيادة وهمية على السيرفر", () => {
  const html = fs.readFileSync("public/site/index.html", "utf8");
  const modes = [...html.matchAll(/data-mode="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(modes, ["clinic"]);
  for (const m of modes) assert.ok(PROSPECTS.find((p) => p.slug === m)?.brand.sample, m);
});

test("الموقع للعيادات والمراكز بس: بدون أسعار وبدون كلمة محل", () => {
  const text = fs.readFileSync("public/site/index.html", "utf8").replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(text, /محل|زبون|دينار|\d{2,3},000/);
});
