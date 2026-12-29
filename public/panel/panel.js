// لوحة العيادة. /admin/clinic للعيادة الحقيقية (بكلمة سر)، و /try/clinic/panel للتجربة ببيانات وهمية.
import { DAYS, KINDS, add, wd, gap, mins, hhmm, clock, range as rangeOf, on as onDay, free as freeOf, personKey, nextDay, opportunities, report, suggestDays, givers, giftMessage, giftStats } from "/panel/sales.js";
import { INTERESTS, AREAS, matches, sampleAds, sampleMembers, sampleLeads, demo } from "/offers/market.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const DEMO = location.pathname.startsWith("/try/");
const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
const STATUS = { confirmed: "مؤكد", done: "حضر", no_show: "ما حضر", cancelled: "ملغي" };
const SOURCE = { whatsapp: "واتساب", instagram: "انستغرام", messenger: "فيسبوك", facebook: "فيسبوك", tiktok: "تيك توك", website: "الموقع", manual: "الاستقبال", gift: "هدية صديق", demo: "تجربتك", simulator: "تجربة" };
const ICONS = {
  today: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", patients: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5",
  talks: "M4 5h16v11H10l-5 4v-4H4z", sales: "M4 20h16M6 16l4-5 4 3 5-8M15 6h4v4", services: "M5 7h14M5 12h14M5 17h9",
};
const VIEWS = { today: "اليوم", calendar: "التقويم", sales: "المبيعات", patients: "المراجعين", talks: "المحادثات", services: "الخدمات" };

// ---------- تواريخ: كلها نصوص YYYY-MM-DD بتوقيت العيادة ----------
const long = (d) => `${DAYS[wd(d)]} ${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
const weekStart = (d) => add(d, -((wd(d) + 1) % 7)); // الأسبوع يبدي سبت
const shiftMonth = (d, n) => { const x = new Date(`${d.slice(0, 7)}-15T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); };
const money = (n) => (n ? `${Number(n).toLocaleString("en-US")} د.ع` : "");
const stamp = (iso) => new Date(iso).toLocaleString("ar-IQ-u-nu-latn", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Baghdad" });

// ---------- البيانات ----------
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let sids = [];
if (DEMO) {
  sids = store.get("try_clinic_sids", []);
  if (!sids.length) { sids = [Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(36).padStart(2, "0")).join("")]; store.set("try_clinic_sids", sids); }
}
let data, chances = [], tenants = [], tenantId = new URLSearchParams(location.search).get("t") || store.get("clinic_id", "");
const edits = new Map(); // تعديلات البيانات الوهمية تبقى بالصفحة بس
const state = { view: "today", cal: innerWidth < 800 ? "day" : "week", date: "", talk: "", q: "", sales: "chances", kind: "", month: "" };
const local = { contacts: [], recall: null, reviewLink: null, gift: null }; // التجربة: يبقى بالصفحة بس

async function call(url, method = "GET", body) {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "صار خطأ، جرب مرة ثانية");
  return j;
}
const url = (p = "") => (DEMO ? `/demo/clinic${p}?sids=${sids.join(",")}` : `/api/clinic${p}?tenantId=${tenantId}`);
const send = (p, method, body) => call(url(p), method, DEMO ? body : { ...body, tenantId });
async function load() {
  if (DEMO) sids = store.get("try_clinic_sids", sids);
  const d = await call(url());
  for (const list of [d.appointments, d.conversations]) for (const x of list) if (edits.has(x.id)) Object.assign(x, edits.get(x.id));
  d.appointments.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  if (DEMO) d.sales = { ...d.sales, gift: local.gift || d.sales.gift, recall: local.recall || d.sales.recall, reviewLink: local.reviewLink ?? d.sales.reviewLink, contacts: [...d.sales.contacts, ...local.contacts] };
  d.market = DEMO ? { ads: demo.merge("ads", sampleAds()).filter((a) => a.mine), leads: demo.merge("leads", sampleLeads()) } : await call(url("/ads"));
  if (DEMO) d.market.leads = d.market.leads.filter((l) => d.market.ads.some((a) => a.id === l.adId));
  data = d;
  chances = opportunities(d);
  state.date ||= d.now.date;
}
async function change(a, patch) {
  if (!a.sample) return send(`/appointments/${a.id}`, "PUT", patch);
  if (patch.date && !free(patch.date, a).includes(patch.time)) throw new Error("هذا الوقت محجوز أو خارج الدوام");
  edits.set(a.id, { ...edits.get(a.id), ...patch });
}
const mine = (a) => DEMO && !a.sample;
const on = (date) => onDay(data, date);
const range = (date) => rangeOf(data, date);
const free = (date, self) => freeOf(data, date, self);
function patients() {
  const map = new Map();
  for (const a of data.appointments) {
    const key = personKey(a);
    const p = map.get(key) || map.set(key, { key, name: a.name, phone: a.phone, sample: a.sample, list: [] }).get(key);
    p.name = a.name || p.name;
    p.list.push(a);
  }
  const now = data.now.date + data.now.time;
  return [...map.values()].map((p) => ({ ...p, visits: p.list.filter((a) => a.status === "done").length, missed: p.list.filter((a) => a.status === "no_show").length, paid: p.list.filter((a) => a.status === "done").reduce((s, a) => s + a.price, 0), last: p.list.filter((a) => a.status === "done").at(-1), next: p.list.find((a) => a.status === "confirmed" && a.date + a.time >= now) })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}
const patientOf = (a) => patients().find((p) => p.list.some((x) => x.id === a.id));

// ---------- قطع مشتركة ----------
const tag = (a) => (mine(a) ? '<span class="tag mine">من تجربتك</span> ' : "") + `<span class="tag ${a.status}">${STATUS[a.status] || ""}</span>`;
const line = (a, withDate) => `<button type="button" class="line" data-a="${esc(a.id)}"><span class="t">${withDate ? `${+a.date.slice(8)}/${+a.date.slice(5, 7)}` : clock(a.time)}</span><span><b>${esc(withDate ? a.service : a.name || "بدون اسم")}</b><span>${esc(withDate ? clock(a.time) : a.service)}</span></span><span>${tag(a)}</span></button>`;
const talkLine = (c) => `<button type="button" class="line talk${c.id === state.talk ? " on" : ""}" data-c="${esc(c.id)}"><span><b>${esc(c.name || "مراجع جديد")}</b><span>${esc(c.mode === "human" && c.reason ? c.reason : c.last?.text)}</span></span>${c.mode === "human" ? '<span class="tag mine">يحتاج ردك</span>' : `<span class="muted">${SOURCE[c.channel] || ""}</span>`}</button>`;
const waiting = () => data.conversations.filter((c) => c.mode === "human" && c.last?.role !== "staff");

// ---------- الأقسام ----------
const views = {
  today() {
    const t = data.now.date, list = on(t);
    const next = list.filter((a) => a.status === "confirmed").length;
    return `<h1>${long(t)}</h1>
    <div class="nums"><div><strong>${list.length}</strong>مواعيد اليوم</div><div><strong>${next}</strong>بعدهم ما وصلوا</div><div><strong>${waiting().length}</strong>محادثات تنتظرك</div><div><strong>${list.filter((a) => a.status !== "no_show").reduce((s, a) => s + a.price, 0).toLocaleString("en-US")} <small>د.ع</small></strong>المتوقع اليوم</div></div>
    <div class="cols"><section><h2>المواعيد</h2>${list.map((a) => line(a)).join("") || `<p class="empty">${range(t) ? "ماكو مواعيد اليوم." : "اليوم عطلة."}</p>`}</section>
    <section><h2>يحتاج ردك</h2>${waiting().map(talkLine).join("") || '<p class="empty">ماكو شي ينتظرك.</p>'}${chances.some((o) => o.value) ? `<a class="teaser" href="#sales"><span>فرص تنتظر رسالة</span><strong>${money(chances.reduce((n, o) => n + o.value, 0))}</strong></a>` : ""}</section></div>`;
  },
  calendar() {
    const d = state.date, w = weekStart(d), m = `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
    const title = state.cal === "day" ? long(d) : state.cal === "week" ? `${+w.slice(8)} ${MONTHS[+w.slice(5, 7) - 1]} – ${+add(w, 6).slice(8)} ${MONTHS[+add(w, 6).slice(5, 7) - 1]}` : m;
    const small = innerWidth < 800;
    const body = state.cal === "month" ? month(d) : state.cal === "week" && small ? agenda(w) : grid(state.cal === "day" ? [d] : Array.from({ length: 7 }, (_, i) => add(w, i)));
    return `<div class="row between calbar"><div class="row"><button type="button" class="plain arrow" data-go="-1" aria-label="السابق">›</button><button type="button" class="plain arrow" data-go="1" aria-label="التالي">‹</button><button type="button" class="plain" data-go="0">اليوم</button><h1>${title}</h1></div>
    <div class="seg">${[["day", "يوم"], ["week", "أسبوع"], ["month", "شهر"]].map(([k, v]) => `<button type="button" data-cal="${k}" aria-pressed="${state.cal === k}">${v}</button>`).join("")}</div></div>${body}`;
  },
  sales() {
    const tabs = `<div class="seg">${[["chances", "الفرص"], ["gifts", "مراجعين جدد"], ["ads", "الإعلانات"], ["report", "التقرير"], ["setup", "الإعداد"]].map(([k, v]) => `<button type="button" data-sales="${k}" aria-pressed="${state.sales === k}">${v}</button>`).join("")}</div>`;
    return `<div class="row between calbar"><h1>المبيعات</h1>${tabs}</div>${salesViews[state.sales]()}`;
  },
  patients() {
    return `<div class="row between"><h1>المراجعين</h1></div><p style="margin-top:14px"><input class="search" id="q" type="search" placeholder="دوّر بالاسم أو الرقم" aria-label="بحث" value="${esc(state.q)}" /></p><div id="plist">${patientTable()}</div>`;
  },
  talks() {
    const c = data.conversations.find((x) => x.id === state.talk);
    return `<div class="talks${c ? " open" : ""}"><div>${data.conversations.map(talkLine).join("") || '<p class="empty">ماكو محادثات بعد.</p>'}</div>
    <div class="thread">${c ? `<header class="row between"><div><button type="button" class="link back" data-c="">رجوع</button><h2>${esc(c.name || "مراجع جديد")}</h2><span class="muted">${SOURCE[c.channel] || ""}${c.phone ? ` · <bdi dir="ltr">${esc(c.phone)}</bdi>` : ""}</span></div>${c.mode === "human" ? '<button type="button" class="plain" data-mode="bot">رجّع الرد الآلي</button>' : '<button type="button" class="plain" data-mode="human">استلم المحادثة</button>'}</header>
    <div class="msgs" id="msgs">${(c.messages || []).map((x) => `<p class="${esc(x.role)}">${esc(x.text)}${x.role === "note" ? "" : `<small>${x.role === "bot" ? "شتأمر · " : x.role === "staff" ? "الموظف · " : ""}${stamp(x.at)}</small>`}</p>`).join("")}</div>
    <form id="reply"><input id="replyText" autocomplete="off" maxlength="500" placeholder="اكتب رد للمراجع" aria-label="الرد" /><button class="btn">إرسال</button></form>` : '<p class="empty" style="margin:auto">اختار محادثة.</p>'}</div></div>`;
  },
  services() {
    const c = data.clinic, b = data.booking;
    return `<h1>الخدمات والأسعار</h1><div class="prices">${c.services.map((g) => `<section><h2>${esc(g.title)}</h2>${g.items.map((i) => `<p><span>${esc(i.name)}</span><b>${money(i.price)}</b></p>`).join("")}</section>`).join("") || '<p class="empty">ماكو خدمات مكتوبة بعد.</p>'}</div>
    <h1>الدوام</h1><div class="prices"><section>${[6, 0, 1, 2, 3, 4, 5].map((i) => `<p><span>${DAYS[i]}</span><b>${b.days[i] ? `${clock(b.days[i][0])} – ${clock(b.days[i][1])}` : "عطلة"}</b></p>`).join("")}</section>
    <section><p><span>مدة الموعد</span><b>${b.slotMinutes} دقيقة</b></p><p><span>مراجعين بنفس الوقت</span><b>${b.capacity}</b></p>${c.location ? `<p><span>العنوان</span><b>${esc(c.location)}</b></p>` : ""}</section></div>${DEMO ? "" : '<a class="link" href="/admin/">تعديل الخدمات والدوام</a>'}`;
  },
};
const AD = { pending: ["قيد المراجعة", ""], live: ["شغال", "done"], ended: ["منتهي", "cancelled"], rejected: ["مرفوض", "no_show"] };
async function adReach() {
  const f = $("#adForm"), box = $("#reach"); if (!f) return;
  const interest = f.interest.value, areas = [...f.querySelectorAll("[name=areas]:checked")].map((x) => x.value);
  const n = DEMO ? sampleMembers().filter((m) => matches({ interest, areas }, m)).length : (await call(url("/reach") + `&interest=${encodeURIComponent(interest)}&areas=${encodeURIComponent(areas.join("|"))}`)).reach;
  if (box.isConnected) box.textContent = n;
}
function showAdForm() {
  current = null;
  sheet("إعلان جديد", `<form id="adForm"><div class="when"><strong id="reach">…</strong>شخص مهتم يوصله إعلانك</div><label>نوع الخدمة<select name="interest">${INTERESTS.map((i) => `<option>${i}</option>`).join("")}</select></label>
  <label>عنوان الإعلان<input name="title" required maxlength="70" placeholder="مثلاً: أول جلسة ليزر" /></label><label>تفاصيل قصيرة<textarea name="text" rows="2" maxlength="240"></textarea></label>
  <div class="two"><label>السعر<input name="price" type="number" min="0" step="1000" inputmode="numeric" /></label><label>كم يوم؟<input name="days" type="number" min="1" max="60" value="14" /></label></div>
  <details><summary>مناطق محددة</summary><div class="areas">${AREAS.map((a) => `<label><input type="checkbox" name="areas" value="${a}" />${a}</label>`).join("")}</div></details>
  <p class="muted">شتأمر يراجع الإعلان قبل ما ينشره.</p><p class="err" role="alert"></p><button class="btn">أرسل للمراجعة</button></form>`);
  adReach().catch(() => {});
}
function showLead(id) {
  const l = data.market.leads.find((x) => x.id === id), ad = data.market.ads.find((a) => a.id === l?.adId);
  if (!l) return;
  current = { lead: l, name: l.name, phone: l.phone, sample: DEMO };
  sheet(l.name, `<dl><div><dt>طلب</dt><dd><b>${esc(ad?.title)}</b></dd></div>${ad?.price ? `<div><dt>السعر</dt><dd>${money(ad.price)}</dd></div>` : ""}<div><dt>الموبايل</dt><dd>${phoneHtml(l.phone, l.sample)}</dd></div><div><dt>الوقت</dt><dd>${stamp(l.at)}</dd></div></dl>
  <div class="row"><button type="button" class="btn" data-book>احجز له</button>${l.done ? "" : '<button type="button" class="plain" data-lead-done>تواصلت وياه</button>'}</div><p class="err" role="alert"></p>`);
}
const salesViews = {
  ads() {
    const { ads, leads } = data.market, wait = leads.filter((l) => !l.done).length;
    return `<div class="nums three"><div><strong>${ads.filter((a) => a.status === "live").length}</strong>إعلانات شغالة</div><div><strong>${ads.reduce((s, a) => s + (a.views || 0), 0)}</strong>شخص شاف إعلاناتك</div><div><strong>${leads.length}</strong>طلب وصلك${wait ? `<span>${wait} ينتظرون اتصالك</span>` : ""}</div></div>
    <div class="cols"><section><div class="row between"><h2>طلبات الناس</h2></div>${leads.map((l) => `<button type="button" class="line talk" data-lead="${esc(l.id)}"><span><b>${esc(l.name)}</b><span>${esc(ads.find((a) => a.id === l.adId)?.title)}</span></span>${l.done ? '<span class="tag cancelled">تواصلت وياه</span>' : '<span class="tag mine">جديد</span>'}</button>`).join("") || '<p class="empty">بعد ماكو طلبات.</p>'}</section>
    <section><div class="row between"><h2>إعلاناتك</h2><button type="button" class="btn" data-new-ad>إعلان جديد</button></div>${ads.map((a) => `<div class="line talk"><span><b>${esc(a.title)}</b><span>${a.views || 0} مشاهدة · ${leads.filter((l) => l.adId === a.id).length} طلب</span></span><span class="row"><span class="tag ${AD[a.status][1]}">${AD[a.status][0]}</span>${["live", "pending"].includes(a.status) ? `<button type="button" class="link danger" data-stop="${esc(a.id)}">أوقفه</button>` : ""}</span></div>`).join("") || '<p class="empty">ابدأ بأول إعلان.</p>'}
    ${DEMO ? '<a class="teaser" href="/try/offers" target="_blank"><span>شوف الإعلانات بعين الناس</span><strong>افتحها</strong></a><a class="link" style="display:inline-block;margin-top:12px" href="/try/offers/admin" target="_blank">صفحة إدارة المنصة</a>' : ""}</section></div>`;
  },
  gifts() {
    const g = data.sales.gift, s = giftStats(data), list = givers(data);
    if (!g?.title) return '<p class="hint">حدد الهدية اللي ينطيها المراجع لصديقه. <button type="button" class="link" data-sales="setup">حددها هسه</button></p>';
    return `<div class="nums"><div><strong>${s.sent}</strong>بطاقة هدية انرسلت</div><div><strong>${s.booked}</strong>مراجع جديد حجز</div><div><strong>${s.visited}</strong>زاروا العيادة</div><div><strong>${s.paid.toLocaleString("en-US")} <small>د.ع</small></strong>دفعوا بعدها</div></div>
    <div class="cols"><section><h2>انطيهم بطاقة هدية</h2><p class="muted">زاروك بآخر أسبوعين. الهدية: ${esc(g.title)}</p>${list.map((o) => `<button type="button" class="line talk" data-g="${esc(o.key)}"><span><b>${esc(o.name || "بدون اسم")}</b><span>زارك ${o.days ? `قبل ${o.days === 1 ? "يوم" : o.days === 2 ? "يومين" : o.days <= 10 ? `${o.days} أيام` : `${o.days} يوم`}` : "اليوم"}</span></span><span class="tag mine">بطاقة هدية</span></button>`).join("") || '<p class="empty">ماكو زيارات جديدة هسه.</p>'}</section>
    <section><h2>أكثر ناس يجيبون مراجعين</h2>${s.top.map((x) => `<div class="line talk"><span><b>${esc(x.name)}</b><span>${x.count === 1 ? "صديق واحد" : x.count === 2 ? "صديقين" : `${x.count} أصدقاء`}</span></span><b>${money(x.paid)}</b></div>`).join("") || '<p class="empty">بعد ماكو.</p>'}${DEMO ? '<a class="teaser" href="/g/demo" target="_blank"><span>شوف الهدية بعين الصديق</span><strong>افتحها</strong></a>' : ""}</section></div>`;
  },
  chances() {
    const total = chances.reduce((n, o) => n + o.value, 0), next = nextDay(data), empty = next ? freeOf(data, next, null, true).length : 0;
    const kinds = Object.keys(KINDS).filter((k) => chances.some((o) => o.kind === k));
    if (!kinds.includes(state.kind)) state.kind = "";
    const list = chances.filter((o) => (state.kind ? o.kind === state.kind : o.kind !== "review"));
    return `<div class="nums three"><div><strong>${total.toLocaleString("en-US")} <small>د.ع</small></strong>قيمة الفرص هسه</div><div><strong>${chances.filter((o) => o.kind !== "review").length}</strong>مراجعين ينتظرون رسالة</div><div><strong>${empty}</strong>${next ? `وقت فارغ ${gap(data.now.date, next) === 1 ? "باچر" : DAYS[wd(next)]}` : "أوقات فارغة"}</div></div>
    ${data.sales.recall ? "" : '<p class="hint">حدد المدة بين الجلسات، حتى نذكرك بكل مراجع حان موعده. <button type="button" class="link" data-sales="setup">حددها هسه</button></p>'}
    <div class="row chips"><button type="button" class="plain" data-kind="" aria-pressed="${!state.kind}">الكل</button>${kinds.map((k) => `<button type="button" class="plain" data-kind="${k}" aria-pressed="${state.kind === k}">${KINDS[k].label} ${chances.filter((o) => o.kind === k).length}</button>`).join("")}</div>
    ${list.map((o) => `<button type="button" class="line chance" data-o="${esc(o.id)}"><span><b>${esc(o.name || "مراجع جديد")}</b><span>${esc(o.why)}</span></span><b>${money(o.value)}</b><span class="tag">رسالة جاهزة</span></button>`).join("") || '<p class="empty">ماكو فرص هسه. تظهر هنا وحدها.</p>'}`;
  },
  report() {
    const m = (state.month ||= data.now.date.slice(0, 7)), r = report(data, m), top = r.services[0]?.[1] || 1;
    return `<div class="row"><button type="button" class="plain arrow" data-month="-1" aria-label="الشهر السابق">›</button><button type="button" class="plain arrow" data-month="1" aria-label="الشهر التالي"${m >= data.now.date.slice(0, 7) ? " disabled" : ""}>‹</button><h2>${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}</h2></div>
    <div class="nums three"><div><strong>${r.revenue.toLocaleString("en-US")} <small>د.ع</small></strong>دخل الزيارات (${r.visits})</div><div><strong>${r.auto.count}</strong>حجز جابه الرد الآلي<span>${money(r.auto.value)}</span></div><div><strong>${r.missed}%</strong>ما حضروا</div>
    <div><strong>${r.night.count}</strong>حجز والعيادة مسدودة<span>${money(r.night.value)}</span></div><div><strong>${r.back.count}</strong>رجعوا بعد رسالتك<span>${money(r.back.value)}</span></div></div>
    <h2>أكثر الخدمات دخلاً</h2>${r.services.map(([n, v]) => `<div class="bar"><span>${esc(n)}</span><i><b style="width:${(v / top) * 100}%"></b></i><strong>${money(v)}</strong></div>`).join("") || '<p class="empty">ماكو زيارات مكتملة بهذا الشهر.</p>'}
    <p class="muted" style="margin-top:20px">المبالغ محسوبة من أسعار الخدمات بالقائمة.</p>`;
  },
  setup() {
    const saved = data.sales.recall;
    return `<form id="setup"><h2>كل كم يوم يرجع المراجع؟</h2><p class="muted">${saved ? "اترك الخانة فارغة إذا الخدمة ما بيها جلسة ثانية." : "هاي أرقام مقترحة. راجعها ويا الطبيب، وبعدها احفظ."}</p>
    <div class="prices">${data.clinic.services.map((g) => `<section><h2>${esc(g.title)}</h2>${g.items.map((i) => `<label class="days"><span>${esc(i.name)}</span><input type="number" min="0" max="730" inputmode="numeric" name="${esc(i.name)}" value="${(saved ? saved[i.name] : suggestDays(i.name)) || ""}" /> يوم</label>`).join("")}</section>`).join("")}</div>
    <div class="wide"><h2>هدية لصديق</h2><label>الهدية<input id="giftTitle" maxlength="80" placeholder="مثلاً: استشارة مجانية" value="${esc(data.sales.gift?.title)}" /></label><label style="margin-top:10px">صالحة كم يوم؟<input type="number" id="giftDays" min="7" max="180" value="${data.sales.gift?.days || 30}" /></label></div>
    <label class="wide"><h2>رابط التقييم على كوكل</h2><input type="url" id="reviewLink" dir="ltr" placeholder="https://" value="${esc(data.sales.reviewLink)}" /></label><p class="err" role="alert"></p><button class="btn">حفظ</button></form>`;
  },
};
function patientTable() {
  const q = state.q.trim().toLowerCase();
  const list = patients().filter((p) => !q || p.name.toLowerCase().includes(q) || p.phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")));
  return list.length ? `<table><thead><tr><th>المراجع</th><th>الموبايل</th><th>الزيارات</th><th>الموعد الجاي</th><th>المجموع</th></tr></thead><tbody>${list.map((p) => `<tr data-p="${esc(p.key)}"><td><button type="button">${esc(p.name || "بدون اسم")}</button></td><td><bdi dir="ltr">${esc(p.phone)}</bdi></td><td>${p.visits}</td><td>${p.next ? long(p.next.date) : ""}</td><td>${money(p.paid)}</td></tr>`).join("")}</tbody></table>` : '<p class="empty">ماكو نتيجة.</p>';
}
function agenda(w) {
  return Array.from({ length: 7 }, (_, i) => add(w, i)).map((d) => `<section style="margin-bottom:26px"><h2>${long(d)}</h2>${on(d).map((a) => line(a)).join("") || `<p class="muted">${range(d) ? "ماكو مواعيد" : "عطلة"}</p>`}</section>`).join("");
}
function grid(days) {
  const R = days.map(range).filter(Boolean), step = data.booking.slotMinutes, H = Math.max(46, step * 1.5) / step; // بكسل لكل دقيقة
  const ev = days.flatMap(on);
  const from = Math.floor(Math.min(...R.map((r) => r[0]), ...ev.map((a) => mins(a.time)), 1439) / 60) * 60, to = Math.max(...R.map((r) => r[1]), ...ev.map((a) => mins(a.time) + step), from + 60);
  const top = (m) => (m - from) * H + 12, height = (to - from) * H + 24;
  let hours = "";
  for (let m = from; m <= to; m += 60) hours += `<span style="top:${top(m)}px">${clock(hhmm(m))}</span>`;
  const col = (d) => {
    const r = range(d), list = on(d), lanes = {};
    let s = "";
    for (const t of r ? free(d) : []) s += `<button type="button" class="slot" style="top:${top(mins(t))}px;height:${step * H}px" data-new="${d} ${t}" aria-label="موعد جديد ${long(d)} ${clock(t)}">+</button>`;
    for (const a of list) {
      const same = list.filter((x) => x.time === a.time).length, i = (lanes[a.time] = (lanes[a.time] ?? -1) + 1);
      s += `<button type="button" class="ev ${a.status}${mine(a) ? " mine" : ""}" style="top:${top(mins(a.time)) + 1}px;height:${step * H - 3}px;inset-inline-start:calc(${(i / same) * 100}% + 2px);width:calc(${100 / same}% - 5px)" data-a="${esc(a.id)}" aria-label="${esc(`${a.name}، ${a.service}، ${clock(a.time)}، ${STATUS[a.status]}`)}"><b>${esc(a.name || "بدون اسم")}</b><span>${esc(a.service)}</span></button>`;
    }
    if (d === data.now.date && mins(data.now.time) >= from && mins(data.now.time) <= to) s += `<i class="now" style="top:${top(mins(data.now.time))}px"></i>`;
    return `<div class="day${r ? "" : " off"}" style="height:${height}px">${r ? "" : "<p>عطلة</p>"}${s}</div>`;
  };
  const cols = `grid-template-columns:72px repeat(${days.length},minmax(0,1fr))`;
  return `<div class="grid" style="${cols}"><div class="dh" style="border-inline-start:0"></div>${days.map((d) => `<button type="button" class="dh${d === data.now.date ? " today" : ""}" data-day="${d}">${DAYS[wd(d)]}<b>${+d.slice(8)}</b></button>`).join("")}<div class="hours">${hours}</div>${days.map(col).join("")}</div>`;
}
function month(d) {
  const first = d.slice(0, 8) + "01", s = weekStart(first);
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const x = add(s, i);
    if (i >= 35 && x.slice(0, 7) !== d.slice(0, 7)) break;
    const n = on(x).length;
    cells += `<button type="button" data-day="${x}" class="${x.slice(0, 7) !== d.slice(0, 7) ? "out " : ""}${range(x) ? "" : "off "}${x === data.now.date ? "today" : ""}" aria-label="${long(x)}، ${n} مواعيد"><b>${+x.slice(8)}</b>${n ? `<strong>${n}</strong><span>${n === 1 ? "موعد" : "مواعيد"}</span>` : range(x) ? "" : "<span>عطلة</span>"}</button>`;
  }
  return `<div class="month">${[6, 0, 1, 2, 3, 4, 5].map((i) => `<span aria-label="${DAYS[i]}">${["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"][i]}</span>`).join("")}${cells}</div>`;
}

function render(keep) {
  const m = $("#main"), y = m.scrollTop, draft = $("#replyText")?.value, focus = document.activeElement?.id;
  $("#nav").innerHTML = Object.entries(VIEWS).map(([k, v]) => `<a href="#${k}"${k === state.view ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>${v}${k === "talks" && waiting().length ? `<b>${waiting().length}</b>` : ""}</a>`).join("");
  $("#clinicName").textContent = data.clinic.name;
  document.title = `${VIEWS[state.view]} · ${data.clinic.name}`;
  m.innerHTML = views[state.view]();
  if (keep) m.scrollTop = y;
  if (keep && draft && $("#replyText")) $("#replyText").value = draft;
  if (keep && focus) document.getElementById(focus)?.focus();
  const msgs = $("#msgs"); if (msgs) msgs.scrollTop = msgs.scrollHeight;
}
let timer;
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(timer); timer = setTimeout(() => el.classList.remove("on"), 3500); }

// ---------- تفاصيل الموعد، المراجع، والنموذج ----------
const dlg = $("#dlg");
const sheet = (title, html) => { dlg.innerHTML = `<div class="sheet"><div class="row between" style="flex-wrap:nowrap"><h1 id="dlgTitle">${esc(title)}</h1><button type="button" class="x" data-close aria-label="إغلاق">×</button></div>${html}</div>`; dlg.scrollTop = 0; if (!dlg.open) dlg.showModal(); };
const phoneHtml = (p, sample) => (!p ? '<span class="muted">ما مسجل</span>' : sample ? `<bdi dir="ltr">${esc(p)}</bdi>` : `<a href="tel:${esc(p.replace(/[^\d+]/g, ""))}"><bdi dir="ltr">${esc(p)}</bdi></a> · <a target="_blank" rel="noopener" href="https://wa.me/${p.replace(/\D/g, "").replace(/^0/, "964")}">واتساب</a>`);
let current;
function showAppointment(id) {
  const a = (current = data.appointments.find((x) => x.id === id || x.ref === id));
  if (!a) return;
  const p = patientOf(a), others = p.list.filter((x) => x.id !== a.id).reverse().slice(0, 6), end = hhmm(mins(a.time) + data.booking.slotMinutes);
  const talk = data.conversations.find((c) => c.id === a.conversationId);
  const later = a.date + a.time > data.now.date + data.now.time;
  sheet(a.name || "بدون اسم", `<div class="when"><strong>${clock(a.time)} – ${clock(end)}</strong>${long(a.date)}</div>
  <div>${tag(a)}</div>
  <dl><div><dt>الخدمة</dt><dd><b>${esc(a.service)}</b></dd></div>${a.price ? `<div><dt>السعر</dt><dd>${money(a.price)}</dd></div>` : ""}<div><dt>الموبايل</dt><dd>${phoneHtml(a.phone, a.sample)}</dd></div>
  <div><dt>حجز من</dt><dd>${SOURCE[a.source] || esc(a.source)}، ${stamp(a.createdAt)}</dd></div><div><dt>رقم الحجز</dt><dd><bdi dir="ltr">${esc(a.ref)}</bdi></dd></div></dl>
  <label>ملاحظات<textarea id="notes" rows="2" maxlength="500" placeholder="حساسية، تفضيلات…">${esc(a.notes)}</textarea></label>
  <div class="row">${a.status !== "done" && a.date <= data.now.date ? '<button type="button" class="btn" data-set="done">حضر</button>' : ""}${!later && a.status !== "no_show" ? '<button type="button" class="plain" data-set="no_show">ما حضر</button>' : ""}${a.status !== "confirmed" ? '<button type="button" class="plain" data-set="confirmed">رجّعه مؤكد</button>' : '<button type="button" class="plain" data-move>تأجيل</button>'}${a.status !== "cancelled" ? '<button type="button" class="plain danger" data-set="cancelled">إلغاء الموعد</button>' : ""}</div>
  ${talk ? `<button type="button" class="link" data-c="${esc(talk.id)}" style="align-self:flex-start">افتح المحادثة</button>` : ""}<p class="err" role="alert"></p>
  ${others.length ? `<section><h2>مواعيده الثانية</h2>${others.map((x) => line(x, true)).join("")}</section>` : ""}`);
}
function showChance(id) {
  const o = (current = chances.find((x) => x.id === id));
  if (!o) return;
  const wa = o.phone.replace(/\D/g, "").replace(/^0/, "964");
  const talk = o.conversationId && data.conversations.find((c) => c.id === o.conversationId);
  sheet(o.name || "مراجع جديد", `<div><span class="tag">${KINDS[o.kind].label}</span></div>
  <dl><div><dt>السبب</dt><dd>${esc(o.why)}</dd></div>${o.value ? `<div><dt>القيمة</dt><dd>${money(o.value)}</dd></div>` : ""}${o.phone ? `<div><dt>الموبايل</dt><dd><bdi dir="ltr">${esc(o.phone)}</bdi></dd></div>` : ""}</dl>
  <label>الرسالة<textarea id="msg" rows="5" maxlength="500">${esc(o.text)}</textarea></label>
  <div class="row">${talk && o.canReply ? '<button type="button" class="btn" data-send="talk">أرسل بالمحادثة</button>' : wa ? `<button type="button" class="btn" data-send="wa" data-wa="${wa}">افتح بالواتساب</button>` : ""}<button type="button" class="plain" data-send="copy">نسخ الرسالة</button>${o.kind === "review" ? "" : '<button type="button" class="plain" data-book>احجز له</button>'}</div>
  <p class="err" role="alert"></p><div class="row between"><button type="button" class="link" data-mark="${o.kind}">راسلته، شيله من القائمة</button><button type="button" class="link danger" data-mark="stop">لا تراسله أبداً</button></div>`);
}
async function showGift(key) {
  const o = givers(data).find((x) => x.key === key);
  if (!o) return;
  const code = DEMO ? "demo" : (await send("/gift", "POST", { key })).code, link = `${location.origin}/g/${code}`, wa = o.phone.replace(/\D/g, "").replace(/^0/, "964");
  current = { ...o, kind: "gift" };
  sheet(`هدية من ${o.name}`, `<div class="when"><strong>${esc(data.sales.gift.title)}</strong>تكفي 3 أصدقاء، لمدة ${data.sales.gift.days} يوم</div>
  <label>الرسالة<textarea id="msg" rows="8" maxlength="600">${esc(giftMessage(o, data, link))}</textarea></label>
  <div class="row">${wa ? `<button type="button" class="btn" data-send="wa" data-wa="${wa}">افتح بالواتساب</button>` : ""}<button type="button" class="plain" data-send="copy">نسخ الرسالة</button><a class="link" style="display:inline-flex;align-items:center" href="${link}" target="_blank" rel="noopener">شوف الهدية</a></div>
  <p class="err" role="alert"></p><div class="row between"><button type="button" class="link" data-mark="gift">أرسلتها، شيله من القائمة</button><button type="button" class="link danger" data-mark="stop">لا تراسله أبداً</button></div>`);
}
async function mark(o, kind) {
  if (DEMO) local.contacts.push({ key: o.key, kind, at: new Date().toISOString() });
  else await send("/sales", "POST", { contact: { key: o.key, kind } });
}
function showPatient(key) {
  const p = patients().find((x) => x.key === key);
  sheet(p.name || "بدون اسم", `<dl><div><dt>الموبايل</dt><dd>${phoneHtml(p.phone, p.sample)}</dd></div><div><dt>الزيارات</dt><dd>${p.visits}${p.missed ? `، وما حضر ${p.missed}` : ""}</dd></div>${p.paid ? `<div><dt>المجموع</dt><dd>${money(p.paid)}</dd></div>` : ""}${p.next ? `<div><dt>الموعد الجاي</dt><dd>${long(p.next.date)}، ${clock(p.next.time)}</dd></div>` : ""}</dl>
  <button type="button" class="btn" data-again="${esc(p.key)}">موعد جديد له</button><section><h2>كل المواعيد</h2>${[...p.list].reverse().map((a) => line(a, true)).join("")}</section>`);
}
function times(date, self, pick) {
  const list = free(date, self);
  return list.length ? list.map((t) => `<option value="${t}"${t === pick ? " selected" : ""}>${clock(t)}</option>`).join("") : '<option value="">ماكو وقت فارغ</option>';
}
/** self = موعد نأجله، وإلا موعد جديد */
function showForm({ date, time, name = "", phone = "", service = "", self }) {
  date ||= data.now.date;
  for (let i = 0; !free(date, self).length && i < 14 && !time; i++) date = add(date, 1);
  current = self;
  sheet(self ? `تأجيل موعد ${self.name}` : "موعد جديد", `<form id="apt">${self ? "" : `<label>اسم المراجع<input name="name" id="fName" required maxlength="80" value="${esc(name)}" autocomplete="off" /></label><label>الموبايل<input name="phone" id="fPhone" dir="ltr" inputmode="tel" maxlength="20" value="${esc(phone)}" autocomplete="off" /></label>
  <label>الخدمة<select name="service" id="fService">${data.clinic.services.map((g) => `<optgroup label="${esc(g.title)}">${g.items.map((i) => `<option value="${esc(i.name)}"${i.name === service ? " selected" : ""}>${esc(i.name)} · ${money(i.price)}</option>`).join("")}</optgroup>`).join("")}<option value="موعد">غيرها</option></select></label>`}
  <div class="two"><label>اليوم<input type="date" name="date" id="fDate" required min="${data.now.date}" value="${date}" /></label><label>الوقت<select name="time" id="fTime" required>${times(date, self, time)}</select></label></div>
  ${self ? '<p class="muted">التأجيل يتغير باللوحة بس. خبّر المراجع بالوقت الجديد.</p>' : '<label>ملاحظات<textarea name="notes" id="fNotes" rows="2" maxlength="500"></textarea></label>'}
  <p class="err" role="alert"></p><button class="btn">${self ? "ثبّت الوقت الجديد" : "احجز"}</button></form>`);
  if (!self) $("#fName").focus();
}

async function act(fn, done) {
  const buttons = [...dlg.querySelectorAll("button:not([data-close])")];
  buttons.forEach((b) => (b.disabled = true));
  try { await fn(); await load(); render(true); if (done) toast(done); return true; }
  catch (e) { const el = $(".err", dlg); if (dlg.open && el) el.textContent = e.message; else toast(e.message); return false; }
  finally { buttons.forEach((b) => (b.disabled = false)); }
}
async function openTalk(id) {
  state.talk = id;
  if (dlg.open) dlg.close();
  const c = data.conversations.find((x) => x.id === id);
  if (c && !DEMO) c.messages = (await call(`/api/conversations/${id}`)).messages;
  if (state.view !== "talks") location.hash = "talks"; else render();
}
async function talkAction(body) {
  const c = data.conversations.find((x) => x.id === state.talk);
  if (c.sample) {
    const messages = body.text ? [...c.messages, { id: String(Date.now()), role: "staff", text: body.text, at: new Date().toISOString() }] : c.messages;
    edits.set(c.id, { mode: body.text ? "human" : body.mode, messages, last: messages.filter((m) => m.role !== "note").at(-1) });
  } else if (DEMO) await send(`/conversations/${c.id}`, "POST", body);
  else await call(`/api/conversations/${c.id}/${body.text ? "reply" : "mode"}`, "POST", body);
}
async function refreshTalk() {
  const c = data.conversations.find((x) => x.id === state.talk);
  if (c && !DEMO) c.messages = (await call(`/api/conversations/${c.id}`)).messages;
}

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-close],[data-a],[data-c],[data-p],[data-new],[data-day],[data-go],[data-cal],[data-set],[data-move],[data-again],[data-mode],[data-sales],[data-kind],[data-month],[data-o],[data-send],[data-book],[data-mark],[data-g],[data-new-ad],[data-stop],[data-lead],[data-lead-done],#newBtn");
  if (e.target === dlg) return dlg.close();
  if (!el || !data) return;
  const d = el.dataset;
  if ("close" in d) dlg.close();
  else if ("a" in d) showAppointment(d.a);
  else if ("c" in d) openTalk(d.c).catch((x) => toast(x.message));
  else if ("p" in d) showPatient(d.p);
  else if ("new" in d) { const [date, time] = d.new.split(" "); showForm({ date, time }); }
  else if ("day" in d) { state.date = d.day; state.cal = "day"; render(); }
  else if ("cal" in d) { state.cal = d.cal; render(); }
  else if ("go" in d) {
    const n = +d.go;
    if (!n) state.date = data.now.date;
    else if (state.cal === "month") { state.date = shiftMonth(state.date, n) + "-01"; }
    else state.date = add(state.date, state.cal === "week" ? 7 * n : n);
    render();
  }
  else if ("set" in d) { const a = current; if (await act(() => change(a, { status: d.set }), `الموعد: ${STATUS[d.set]}`)) showAppointment(a.id); }
  else if ("move" in d) showForm({ self: current, date: current.date >= data.now.date ? current.date : "", time: "" });
  else if ("again" in d) { const p = patients().find((x) => x.key === d.again); showForm({ name: p.name, phone: p.sample ? "" : p.phone }); }
  else if ("sales" in d) { state.sales = d.sales; state.kind = ""; render(); }
  else if ("kind" in d) { state.kind = d.kind; render(true); }
  else if ("month" in d) { state.month = shiftMonth(state.month, +d.month); render(true); }
  else if ("o" in d) showChance(d.o);
  else if ("newAd" in d) showAdForm();
  else if ("lead" in d) showLead(d.lead);
  else if ("leadDone" in d) { const l = current.lead; if (await act(() => (DEMO ? demo.put("leads", { ...l, done: true }) : send(`/leads/${l.id}`, "PUT", {})), "تم")) dlg.close(); }
  else if ("stop" in d) act(() => (DEMO ? demo.put("ads", { ...data.market.ads.find((a) => a.id === d.stop), status: "ended" }) : send(`/ads/${d.stop}`, "PUT", {})), "وقف الإعلان");
  else if ("g" in d) showGift(d.g).catch((x) => toast(x.message));
  else if ("book" in d) { const o = current; showForm({ name: o.name, phone: o.sample ? "" : o.phone, service: o.service, date: o.slot?.date, time: o.slot?.time }); }
  else if ("mark" in d) { const o = current; if (await act(() => mark(o, d.mark), d.mark === "stop" ? "ما راح يظهر بالفرص بعد" : "انحسب تواصل")) dlg.close(); }
  else if ("send" in d) {
    const o = current, text = $("#msg").value.trim();
    if (!text) return ($(".err", dlg).textContent = "اكتب الرسالة");
    if (d.send === "copy") return navigator.clipboard.writeText(text).then(() => toast("انتسخت"), () => { $("#msg").select(); toast("حددناها، انسخها"); });
    if (d.send === "wa" && !o.sample) window.open(`https://wa.me/${d.wa}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    else if (d.send === "talk" && o.conversationId) { state.talk = o.conversationId; }
    if (await act(async () => { if (d.send === "talk") await talkAction({ text }); await mark(o, o.kind); }, o.sample ? "تجربة: ما انرسل شي حقيقي" : d.send === "talk" ? "انرسلت" : "انفتح الواتساب، اضغط إرسال")) dlg.close();
  }
  else if ("mode" in d) { try { await talkAction({ mode: d.mode }); await load(); await refreshTalk(); render(); } catch (x) { toast(x.message); } }
  else if (el.id === "newBtn") showForm({ date: state.view === "calendar" && state.date > data.now.date ? state.date : "" });
});
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { state.q = e.target.value; $("#plist").innerHTML = patientTable(); }
  if (e.target.id === "fDate" && e.target.value) $("#fTime").innerHTML = times(e.target.value, current, $("#fTime").value);
});
document.addEventListener("change", async (e) => {
  if (e.target.closest("#adForm")) adReach().catch(() => {});
  if (e.target.id === "notes") { const a = current, v = e.target.value; act(() => change(a, { notes: v }), "انحفظت الملاحظة"); }
  if (e.target.id === "clinicSelect") { tenantId = e.target.value; store.set("clinic_id", tenantId); state.talk = ""; await load().then(() => render(), (x) => toast(x.message)); }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (e.target.id === "apt") {
    const f = Object.fromEntries(new FormData(e.target)), self = current;
    if (!f.time) return ($(".err", dlg).textContent = "اختار يوم بيه وقت فارغ");
    if (await act(() => (self ? change(self, f) : send("/appointments", "POST", f)), self ? "تأجل الموعد" : "انحجز الموعد")) { dlg.close(); state.date = f.date; if (state.view === "calendar") render(true); }
  }
  if (e.target.id === "adForm") {
    const f = new FormData(e.target), ad = { ...Object.fromEntries(f), areas: f.getAll("areas") };
    if (await act(() => (DEMO ? demo.put("ads", { ...ad, price: +ad.price || 0, id: `own-${Date.now()}`, clinic: data.clinic.name, place: "المنصور", status: "live", until: new Date(Date.now() + (+ad.days || 14) * 864e5).toISOString(), mine: true, views: 0 }) : send("/ads", "POST", ad)), DEMO ? "انتشر الإعلان بالتجربة" : "وصل للمراجعة")) dlg.close();
  }
  if (e.target.id === "setup") {
    const gift = { title: $("#giftTitle").value.trim(), days: +$("#giftDays").value || 30 };
    const link = $("#reviewLink").value.trim(), recall = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, +v]).filter(([, v]) => v > 0));
    try {
      if (DEMO) Object.assign(local, { recall, reviewLink: link, gift });
      else await send("/sales", "POST", { recall, reviewLink: link, gift });
      await load(); state.sales = "chances"; render(); toast("انحفظ");
    } catch (x) { $(".err", e.target).textContent = x.message; }
  }
  if (e.target.id === "reply") {
    const text = $("#replyText").value.trim();
    if (!text) return;
    $("#replyText").value = "";
    try { await talkAction({ text }); await load(); await refreshTalk(); render(); } catch (x) { $("#replyText").value = text; toast(x.message); }
  }
});
const route = () => { const v = location.hash.slice(1); state.view = VIEWS[v] ? v : "today"; if (data) { render(); $("#main").scrollTop = 0; } };
addEventListener("hashchange", route);
let wide = innerWidth >= 800;
addEventListener("resize", () => { if (wide !== innerWidth >= 800) { wide = !wide; if (data) render(true); } });

(async () => {
  route();
  $("#demoNote").hidden = !DEMO;
  if (DEMO) $("#sideFoot").innerHTML = '<a href="/try/clinic">جرب المحادثة</a>';
  else {
    $("#sideFoot").innerHTML = '<a href="/admin/">الإعدادات</a>';
    tenants = (await call("/api/tenants")).filter((t) => t.booking?.enabled);
    if (!tenants.length) throw new Error("ماكو عيادة مفعل بيها الحجز.");
    if (!tenants.some((t) => t.id === tenantId)) tenantId = (tenants.find((t) => t.type === "clinic") || tenants[0]).id;
    if (tenants.length > 1) { const s = $("#clinicSelect"); s.hidden = false; $("#clinicName").hidden = true; s.innerHTML = tenants.map((t) => `<option value="${esc(t.id)}"${t.id === tenantId ? " selected" : ""}>${esc(t.name)}</option>`).join(""); }
  }
  await load();
  const ref = new URLSearchParams(location.search).get("a"), hit = ref && data.appointments.find((a) => a.ref === ref);
  if (hit) { state.date = hit.date; if (!location.hash) state.view = "calendar"; }
  render();
  if (hit) showAppointment(hit.id);
  setInterval(async () => { // الحجوزات الجديدة تظهر وحدها
    if (document.hidden || dlg.open || (state.view === "sales" && state.sales === "setup") || $("#replyText")?.value) return;
    try { const before = JSON.stringify([data.appointments, data.conversations.map((c) => [c.id, c.at, c.mode])]); await load(); if (before !== JSON.stringify([data.appointments, data.conversations.map((c) => [c.id, c.at, c.mode])])) { await refreshTalk(); render(true); } else if (!DEMO) await refreshTalk(); } catch {}
  }, 10_000);
})().catch((e) => ($("#main").innerHTML = `<p class="empty">${esc(e.message)}</p>`));
