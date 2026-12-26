// زر متحرك/ثابت
{
  const root = document.documentElement;
  const btn = document.querySelector("#motion");
  const label = () => (btn.textContent = root.dataset.motion === "on" ? "إيقاف الحركة" : "تشغيل الحركة");
  btn.addEventListener("click", () => {
    root.dataset.motion = root.dataset.motion === "on" ? "off" : "on";
    try { localStorage.setItem("motion", root.dataset.motion); } catch {}
    label();
  });
  label();
}

// قصة الموعد: بالنسخة المتحركة تتقدم ويا التمرير، وبالثابتة كلها ظاهرة
{
  const story = document.querySelector("#story");
  let queued = false;
  const step = () => {
    queued = false;
    const r = story.getBoundingClientRect();
    const p = -r.top / (r.height - innerHeight);
    story.dataset.step = document.documentElement.dataset.motion === "on" ? Math.min(4, Math.max(1, Math.floor(p * 4) + 1)) : 4;
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(step); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  new MutationObserver(step).observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  step();
}

// التجربة الحية (عيادة وهمية من seed.js) + نموذج طلب التجربة المجانية
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// intro: مثال ثابت يبين بأول المحادثة، ما ينرسل للسيرفر
const MODES = {
  clinic: {
    title: "عيادة لمسة",
    intro: [["in", "شكد تاخذ جلسة تنظيف الأسنان؟"], ["out", "أهلاً وسهلاً. الجلسة حوالي 45 دقيقة. تحب أرتبلك موعد؟"]],
    suggest: ["أريد موعد باچر العصر", "عندي حساسية، يصير أسوي ليزر؟"],
  },
};

const mode = document.querySelector("[data-mode]").dataset.mode;
let busy = false;
const sessions = {};
const logs = { [mode]: [] };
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
      .join("") + (typing ? '<div class="typing" role="status" aria-label="يكتب الآن"><i></i><i></i><i></i></div>' : "");
  $("#chat").scrollTop = $("#chat").scrollHeight;
  $("#chat").querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => send(b.dataset.q)));
  $("#suggest").innerHTML = log.length ? "" : m.suggest.map((q) => `<button type="button">${esc(q)}</button>`).join("");
  $("#suggest").querySelectorAll("button").forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#demoTitle").textContent = m.title;
}

async function ask(slug, text) {
  const res = await fetch("/demo/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: sid(), text, slug }) });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { reply: data.error || "حدث خطأ، حاول مرة ثانية" };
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
      if (e.type === "order") logs[m].push({ who: "event", text: "سُجّل الموعد، ووصل إشعار إلى العيادة" });
      else logs[m].push({ who: "event", text: "حُوّلت المحادثة إلى فريق العيادة" });
    }
  } catch {
    logs[m].push({ who: "out", text: "انقطع الاتصال، حاول مرة ثانية" });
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
render();

$("#leadForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector("button[type=submit]");
  const msg = $("#leadMsg");
  btn.disabled = true;
  msg.className = "lead-msg";
  msg.textContent = "جارٍ الإرسال…";
  try {
    if (window.shtamurPreview) throw new Error("هذه معاينة. النموذج يستلم الطلبات بعد نشر الموقع.");
    const res = await fetch("/demo/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "حدث خطأ، حاول مرة ثانية");
    msg.classList.add("ok");
    msg.textContent = "وصلنا طلبك، وسنتواصل معك على الواتساب.";
    f.reset();
  } catch (err) {
    msg.classList.add("err");
    msg.textContent = err.message;
  }
  btn.disabled = false;
});
