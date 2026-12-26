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

test("خيارات عيادة الزائر بالموقع نفسها على السيرفر", async () => {
  const { cleanClinic } = await import("../src/guest.js");
  const js = fs.readFileSync("public/site/site.js", "utf8");
  for (const [type, all] of Object.entries({ beauty: 4, dental: 4, medical: 4 })) {
    const c = cleanClinic({ name: "عيادة", type });
    assert.equal(c.services.length, all);
    assert.ok(js.includes(JSON.stringify(c.services).replaceAll('","', '", "')), type);
  }
  assert.equal(cleanClinic({ name: "x".repeat(90) }).name.length, 40);
  assert.equal(cleanClinic({ name: "عيادة", from: 99, to: "9" }).from, 14);
});

