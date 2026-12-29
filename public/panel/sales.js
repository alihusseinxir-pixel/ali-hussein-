// حسابات اللوحة: التواريخ، الأوقات الفارغة، فرص المبيعات، والتقرير. دوال صافية بدون صفحة، حتى تنفحص بالاختبارات.
export const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const D = (d) => new Date(`${d}T12:00:00Z`);
export const add = (d, n) => new Date(+D(d) + n * 864e5).toISOString().slice(0, 10);
export const wd = (d) => D(d).getUTCDay();
export const gap = (a, b) => Math.round((D(b) - D(a)) / 864e5);
export const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const clock = (t) => { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3, 5)} ${h < 12 ? "ص" : "م"}`; };

export function range(data, date) {
  const r = data.booking.days[wd(date)];
  if (!r) return null;
  const s = mins(r[0]), e = mins(r[1]);
  return [s, e <= s ? 1440 : e];
}
export const on = (data, date) => data.appointments.filter((a) => a.date === date && a.status !== "cancelled");
/** أوقات الموظف: كل وقت ضمن الدوام بعده بيه مكان. empty = ولا موعد بيه */
export function free(data, date, self, empty) {
  const r = range(data, date), step = data.booking.slotMinutes, out = [];
  if (!r || date < data.now.date) return out;
  const day = on(data, date);
  for (let m = r[0]; m + step <= r[1]; m += step) {
    const t = hhmm(m);
    if (date === data.now.date && m + step <= mins(data.now.time)) continue;
    if (day.filter((a) => a.time === t && a.id !== self?.id).length < (empty ? 1 : data.booking.capacity)) out.push(t);
  }
  return out;
}
/** المراجع = رقم الموبايل، أو الاسم إذا ماكو رقم */
export const personKey = (x) => String(x.phone || "").replace(/\D/g, "").slice(-10) || x.name || x.id;

// ---------- الفرص ----------
export const KINDS = {
  asked: { label: "سأل وما حجز", why: (o) => `سأل عن ${o.service}` },
  no_show: { label: "ما حضر", why: (o) => `ما حضر موعد ${o.service}` },
  recall: { label: "حان موعده", why: (o) => `آخر ${o.service} قبل ${o.days} يوم` },
  lapsed: { label: "غايب", why: (o) => `آخر زيارة قبل ${o.days} يوم` },
  review: { label: "طلب تقييم", why: (o) => `زارك ${o.days ? (o.days === 1 ? "البارحة" : "قبل يومين") : "اليوم"}` },
};
// اقتراح أولي للمدة بين الجلسات. العيادة هي اللي تعتمدها أو تغيرها.
export const suggestDays = (name) => ({ ليزر: 30, بوتوكس: 120, فيلر: 270, هايدرافيشل: 30, تقشير: 30, ميزوثيرابي: 30, بلازما: 30 }[Object.keys({ ليزر: 1, بوتوكس: 1, فيلر: 1, هايدرافيشل: 1, تقشير: 1, ميزوثيرابي: 1, بلازما: 1 }).find((k) => name.includes(k))] || (/تنظيف.*(سن|أسنان)/.test(name) ? 180 : /تنظيف/.test(name) ? 30 : 0));
const QUIET = 7; // ما نزعج نفس المراجع مرتين بالأسبوع
const LAPSED = 60;

export function opportunities(data, nowMs = Date.now()) {
  const { date: today, time } = data.now, now = today + time;
  const { recall, contacts = [] } = data.sales || {};
  const people = new Map();
  for (const a of data.appointments) {
    const k = personKey(a);
    if (!people.has(k)) people.set(k, []);
    people.get(k).push(a);
  }
  const hush = new Set(contacts.filter((c) => c.kind === "stop" || nowMs - Date.parse(c.at) < QUIET * 864e5).map((c) => c.key));
  const found = new Map();
  const push = (key, kind, x) => { if (!hush.has(key) && !found.has(key)) found.set(key, { id: `${kind}:${key}`, key, kind, ...x }); };

  for (const c of data.conversations) {
    if (!c.interest || c.mode === "human") continue;
    const age = nowMs - Date.parse(c.interest.at);
    if (age < 36e5 || age > 14 * 864e5) continue;
    const key = personKey(c), list = people.get(key) || [];
    if (data.appointments.some((a) => a.conversationId === c.id && a.createdAt >= c.interest.at) || list.some((a) => a.createdAt >= c.interest.at || (a.status === "confirmed" && a.date + a.time >= now))) continue;
    push(key, "asked", { name: c.name, phone: c.phone, service: c.interest.service, value: c.interest.price, conversationId: c.id, channel: c.channel, canReply: age < 23 * 36e5, sample: c.sample });
  }
  for (const [key, all] of people) {
    const list = [...all].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (list.some((a) => a.status === "confirmed" && a.date + a.time >= now)) continue;
    const info = (a, x) => ({ name: a.name, phone: a.phone, service: a.service, value: a.price, days: gap(a.date, today), sample: a.sample, conversationId: a.conversationId, ...x });
    const last = list.filter((a) => a.status !== "cancelled").at(-1);
    if (last?.status === "no_show" && gap(last.date, today) <= 30) { push(key, "no_show", info(last)); continue; }
    const done = list.filter((a) => a.status === "done"), latest = done.at(-1);
    if (!latest) continue;
    // آخر جلسة من كل خدمة إلها مدة
    const due = Object.values(Object.fromEntries(done.map((a) => [a.service, a]))).filter((a) => recall?.[a.service] && gap(a.date, today) >= recall[a.service]).sort((a, b) => b.price - a.price)[0];
    if (due) push(key, "recall", info(due));
    else if (gap(latest.date, today) >= LAPSED && !recall?.[latest.service]) push(key, "lapsed", info(latest));
  }
  for (const [key, all] of people) {
    const seen = all.find((a) => a.status === "done" && gap(a.date, today) >= 0 && gap(a.date, today) <= 2);
    if (seen) push(key, "review", { name: seen.name, phone: seen.phone, service: seen.service, value: 0, days: gap(seen.date, today), sample: seen.sample, conversationId: seen.conversationId });
  }
  const list = [...found.values()].sort((a, b) => b.value - a.value);
  const slots = nextSlots(data, list.filter((o) => o.kind !== "review").length);
  let i = 0;
  for (const o of list) {
    if (o.kind !== "review" && slots.length) o.slot = slots[i++ % slots.length];
    o.why = KINDS[o.kind].why(o);
    o.text = message(o, data);
  }
  return list;
}
/** أول يوم دوام بعد اليوم بيه أوقات فارغة */
export function nextDay(data) {
  for (let i = 1; i <= 14; i++) if (range(data, add(data.now.date, i))) return add(data.now.date, i);
  return "";
}
/** كل مراجع ينعرض عليه وقت غير الثاني */
function nextSlots(data, need) {
  const out = [];
  for (let i = 1; i <= 14 && out.length < need; i++) {
    const d = add(data.now.date, i);
    for (const t of free(data, d, null, true).filter((x) => x.endsWith(":00"))) out.push({ date: d, time: t });
  }
  return out;
}
export function message(o, data) {
  const hi = `هلا ${o.name ? `${o.name} ` : ""}🌹 وياك ${data.clinic.name}.`;
  const day = o.slot && (gap(data.now.date, o.slot.date) === 1 ? "باچر" : `يوم ${DAYS[wd(o.slot.date)]}`);
  const offer = o.slot ? ` عدنا مكان ${day} الساعة ${clock(o.slot.time)}، يناسبك؟` : " نحددلك موعد؟";
  if (o.kind === "asked") return `${hi} سألتنا عن ${o.service}.${offer}`;
  if (o.kind === "no_show") return `${hi} ما گدرنا نشوفك بموعد ${o.service}، إن شاء الله المانع خير. نرتبلك وقت ثاني؟${o.slot ? ` عدنا مكان ${day} الساعة ${clock(o.slot.time)}.` : ""}`;
  if (o.kind === "recall") return `${hi} مرّ ${o.days} يوم على آخر جلسة ${o.service}، وصار وقت المراجعة.${offer}`;
  if (o.kind === "lapsed") return `${hi} صار فترة ما شفناك، ونتمنى تكون بخير.${offer}`;
  return `${hi} شكراً لزيارتك. رأيك يهمنا، تگدر تكتبه هنا: ${data.sales?.reviewLink || "[رابط التقييم]"}`;
}

// ---------- هدية لصديق ----------
/** المراجعين اللي زاروا خلال آخر أسبوعين وما أخذوا بطاقة هدية بآخر 3 أشهر */
export function givers(data, nowMs = Date.now()) {
  const { contacts = [], gift } = data.sales || {}, out = new Map();
  if (!gift?.title) return [];
  const busy = new Set(contacts.filter((c) => c.kind === "stop" || nowMs - Date.parse(c.at) < (c.kind === "gift" ? 90 : QUIET) * 864e5).map((c) => c.key));
  for (const a of data.appointments) {
    const key = personKey(a), days = gap(a.date, data.now.date);
    if (a.status === "done" && days >= 0 && days <= 14 && !busy.has(key) && (!out.has(key) || out.get(key).days > days)) out.set(key, { key, name: a.name, phone: a.phone, days, sample: a.sample });
  }
  return [...out.values()].sort((a, b) => a.days - b.days);
}
export const giftMessage = (o, data, link) => `هلا ${o.name} 🌹 شكراً لزيارتك ${data.clinic.name}.\nإلك هدية تنطيها لشخص تحبه: ${data.sales.gift.title} 🎁\nدزله هذا الرابط ويختار وقته بنفسه:\n${link}`;
export function giftStats(data) {
  const { contacts = [], gifts = [] } = data.sales || {};
  const came = data.appointments.filter((a) => a.gift && a.status !== "cancelled"), first = new Map();
  for (const a of data.appointments) { const k = personKey(a); if (!first.has(k) || first.get(k).createdAt > a.createdAt) first.set(k, a); }
  const paid = (list) => data.appointments.filter((a) => a.status === "done" && !a.gift && list.some((g) => personKey(g) === personKey(a) && first.get(personKey(a)).gift)).reduce((s, a) => s + a.price, 0);
  return {
    sent: contacts.filter((c) => c.kind === "gift").length, opens: gifts.reduce((s, g) => s + (g.opens || 0), 0), booked: came.length, visited: came.filter((a) => a.status === "done").length, paid: paid(came),
    top: gifts.map((g) => { const l = came.filter((a) => a.gift === g.code); return { name: g.name, count: l.length, paid: paid(l) }; }).filter((g) => g.count).sort((a, b) => b.count - a.count || b.paid - a.paid).slice(0, 5),
  };
}

// ---------- التقرير ----------
export function report(data, month) {
  const sum = (l) => l.reduce((s, a) => s + a.price, 0);
  const inMonth = data.appointments.filter((a) => a.date.startsWith(month));
  const done = inMonth.filter((a) => a.status === "done");
  const auto = inMonth.filter((a) => !["manual", "gift"].includes(a.source) && a.status !== "cancelled");
  const outside = (a) => { const [d, t] = a.createdLocal.split("T"), r = range(data, d); return !r || mins(t) < r[0] || mins(t) >= r[1]; };
  const contacts = (data.sales?.contacts || []).filter((c) => !["stop", "review", "gift"].includes(c.kind));
  // رجع = حجز خلال 14 يوم بعد ما تواصلنا وياه
  const back = inMonth.filter((a) => a.status !== "cancelled" && contacts.some((c) => c.key === personKey(a) && a.createdAt > c.at && Date.parse(a.createdAt) - Date.parse(c.at) < 14 * 864e5));
  const ended = done.length + inMonth.filter((a) => a.status === "no_show").length;
  const services = {};
  for (const a of done) services[a.service] = (services[a.service] || 0) + a.price;
  return {
    revenue: sum(done), visits: done.length, auto: { count: auto.length, value: sum(auto) }, night: { count: auto.filter(outside).length, value: sum(auto.filter(outside)) }, back: { count: back.length, value: sum(back) },
    missed: ended ? Math.round(((ended - done.length) / ended) * 100) : 0, services: Object.entries(services).sort((a, b) => b[1] - a[1]).slice(0, 6),
  };
}
