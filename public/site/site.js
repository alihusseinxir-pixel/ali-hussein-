// التجربة الحية (محلات وهمية من seed.js) + نموذج طلب التجربة المجانية
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// intro: مثال ثابت يبين بأول المحادثة، ما ينرسل للسيرفر
const MODES = {
  clinic: {
    title: "عيادة لمسة",
    intro: [["in", "هلو، بيش تنظيف الأسنان؟"], ["out", "هلا بيك! تنظيف الأسنان بـ 40,000 دينار، والجلسة حوالي 45 دقيقة. تحب أشوفلك موعد؟"]],
    suggest: ["إي، باچر العصر", "بيش تنظيف البشرة؟", "وين موقعكم؟", "عندي حساسية، يصير أسوي ليزر؟"],
  },
  cosmetics: {
    title: "روز بيوتي",
    intro: [["in", "بشرتي دهنية وتلمع هواي"], ["out", "هلا بيج! للبشرة الدهنية أنصحج بمرطب جل خفيف بـ 14,000، خفيف وما يلمع. تستخدمين غسول هسه؟"]],
    suggest: ["موجود كريم أساس درجة 120؟", "أريد سيروم فيتامين سي", "شكد التوصيل للبصرة؟", "المنتجات أصلية؟"],
  },
  cafe: {
    title: "كوفي ركن",
    intro: [["in", "شنو عدكم بارد ومو حلو هواي؟"], ["out", "هلا بيك! عدنا كولد برو بـ 6,000 وآيس أمريكانو بـ 4,500. تحب وياه كيكة التمر؟"]],
    suggest: ["أريد أحجز طاولة لـ 5 باچر الساعة 7", "شنو أكثر شي ينطلب؟", "عدكم حليب لوز؟", "توصلون للمنصور؟"],
  },
};

let mode = "clinic";
let busy = false;
const sessions = {};
const logs = { clinic: [], cosmetics: [], cafe: [] };
const sid = () => (sessions[mode] ||= Math.random().toString(36).slice(2, 12) + Date.now().toString(36));

function render(typing = false) {
  const m = MODES[mode];
  const log = logs[mode];
  const all = [...m.intro.map(([who, text]) => ({ who, text })), ...log];
  $("#chat").innerHTML =
    all
      .map((x) => {
        if (x.who === "event") return `<div class="event">${esc(x.text)}</div>`;
        const chips = x.buttons?.length ? `<div class="chips">${x.buttons.map((b) => `<button type="button" data-q="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : "";
        return `<div class="bubble ${x.who}">${esc(x.text)}${chips}</div>`;
      })
      .join("") + (typing ? '<div class="typing">يكتب الآن…</div>' : "");
  $("#chat").scrollTop = $("#chat").scrollHeight;
  $("#chat").querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => send(b.dataset.q)));
  $("#suggest").innerHTML = log.length ? "" : m.suggest.map((q) => `<button type="button">${esc(q)}</button>`).join("");
  $("#suggest").querySelectorAll("button").forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#demoTitle").textContent = m.title;
}

async function ask(slug, text) {
  const res = await fetch("/demo/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: sid(), text, slug }) });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { reply: data.error || "صار خطأ، جرب مرة ثانية" };
}

async function send(text) {
  text = String(text || "").trim();
  if (!text || busy) return;
  busy = true;
  const m = mode;
  logs[m].push({ who: "in", text });
  render(true);
  try {
    const data = await (window.shtamurPreview || ask)(m, text);
    if (data.reply) logs[m].push({ who: "out", text: data.reply, buttons: data.buttons });
    for (const e of data.events || []) {
      if (e.type === "order") logs[m].push({ who: "event", text: "انسجل باللوحة، ووصل إشعار لصاحب المحل" });
      else logs[m].push({ who: "event", text: "المحادثة تحولت لموظف المحل" });
    }
  } catch {
    logs[m].push({ who: "out", text: "الاتصال انقطع، جرب مرة ثانية" });
  }
  busy = false;
  render();
}

$("#chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy) return;
  const v = $("#chatInput").value;
  $("#chatInput").value = "";
  send(v);
});
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    if (busy) return;
    mode = t.dataset.mode;
    document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-pressed", String(x === t)));
    render();
  })
);
render();

$("#leadForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector("button[type=submit]");
  const msg = $("#leadMsg");
  btn.disabled = true;
  msg.className = "lead-msg w2";
  msg.textContent = "جاي يرسل…";
  try {
    if (window.shtamurPreview) throw new Error("هاي معاينة. النموذج يستلم الطلبات بعد نشر الموقع.");
    const res = await fetch("/demo/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "صار خطأ، جرب مرة ثانية");
    msg.classList.add("ok");
    msg.textContent = "وصلنا طلبك، ونتواصل وياك على الواتساب.";
    f.reset();
  } catch (err) {
    msg.classList.add("err");
    msg.textContent = err.message;
  }
  btn.disabled = false;
});
