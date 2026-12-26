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

// عيادة لمسة الوهمية تبين بالبداية، وبعد ما الزائر يكتب اسم عيادته ترد المحادثة باسمها
const TYPES = {
  beauty: { label: "تجميل", services: ["استشارة تجميل", "ليزر", "تنظيف بشرة", "بوتوكس وفيلر"] },
  dental: { label: "أسنان", services: ["كشف أسنان", "تنظيف", "تبييض", "تقويم"] },
  medical: { label: "طبية", services: ["كشف طبي", "مراجعة", "جلدية", "تغذية"] },
};
const sampleChat = {
  title: "عيادة لمسة",
  note: "عيادة افتراضية",
  slug: $("#demo").dataset.mode,
  log: [{ who: "in", text: "شكد تاخذ جلسة تنظيف الأسنان؟" }, { who: "out", text: "أهلاً وسهلاً. الجلسة حوالي 45 دقيقة. تحب أرتبلك موعد؟" }],
  suggest: ["أريد موعد باچر العصر", "عندي حساسية، يصير أسوي ليزر؟"],
};
const newSid = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
let chat = { ...sampleChat, sid: newSid(), fresh: true };
let busy = false;

function render(typing = false) {
  $("#chat").innerHTML =
    chat.log
      .map((x) => {
        if (x.who === "event") return `<div class="event">${esc(x.text)}</div>`;
        const chips = x.buttons?.length ? `<div class="chips">${x.buttons.map((b) => `<button type="button" data-q="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : "";
        return `<div class="bubble ${x.who}">${esc(x.text)}${chips}</div>`;
      })
      .join("") + (typing ? '<div class="typing" role="status" aria-label="يكتب الآن"><i></i><i></i><i></i></div>' : "");
  $("#chat").scrollTop = $("#chat").scrollHeight;
  $("#chat").querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => send(b.dataset.q)));
  $("#suggest").innerHTML = chat.fresh ? chat.suggest.map((q) => `<button type="button">${esc(q)}</button>`).join("") : "";
  $("#suggest").querySelectorAll("button").forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#demoTitle").textContent = chat.title;
  $("#demoNote").textContent = chat.note;
}

async function ask(c, text) {
  const res = await fetch("/demo/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: c.sid, text, ...(c.clinic ? { clinic: c.clinic } : { slug: c.slug }) }) });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { reply: data.error || "حدث خطأ، حاول مرة ثانية" };
}

async function send(text) {
  text = String(text || "").trim();
  if (!text || busy) return;
  busy = true;
  const c = chat;
  c.fresh = false;
  c.log.push({ who: "in", text });
  render(true);
  try {
    const data = await (window.shtamurPreview || ask)(c, text);
    if (data.reply) c.log.push({ who: "out", text: data.reply, buttons: data.buttons });
    for (const e of data.events || []) c.log.push({ who: "event", text: e.type === "order" ? "سُجّل الموعد، ووصل إشعار إلى العيادة" : "حُوّلت المحادثة إلى فريق العيادة" });
  } catch {
    c.log.push({ who: "out", text: "انقطع الاتصال، حاول مرة ثانية" });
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

// إعداد العيادة: الاسم والتخصص والخدمات والدوام
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? "صباحاً" : h < 15 ? "ظهراً" : h < 18 ? "عصراً" : "مساءً"}`;
const hourOptions = (a, b, sel) => Array.from({ length: b - a + 1 }, (_, i) => a + i).map((h) => `<option value="${h}"${h === sel ? " selected" : ""}>${hourLabel(h)}</option>`).join("");
function showServices(type) {
  $("#c-services").innerHTML = TYPES[type].services.map((s, i) => `<label><input type="checkbox" name="services" value="${i}" checked />${s}</label>`).join("");
}
function startClinic() {
  if (busy) return;
  const f = new FormData($("#clinicForm"));
  const clinic = { name: String(f.get("name")).trim(), type: f.get("type"), services: f.getAll("services").map(Number), from: Number(f.get("from")), to: Number(f.get("to")) };
  if (clinic.name.length < 2) return $("#c-name").focus();
  chat = {
    title: clinic.name,
    note: "تجربة",
    clinic,
    sid: newSid(),
    fresh: true,
    log: [{ who: "out", text: `أهلاً وسهلاً بك في ${clinic.name}. كيف نساعدك؟` }],
    suggest: ["شنو خدماتكم؟", "أريد موعد باچر", "آخذ علاج، تناسبني الجلسة؟"],
  };
  $("#l-biz").value ||= clinic.name;
  render();
  return true;
}
$("#c-types").innerHTML = Object.entries(TYPES).map(([k, t], i) => `<label><input type="radio" name="type" value="${k}"${i ? "" : " checked"} />${t.label}</label>`).join("");
$("#c-types").addEventListener("change", (e) => showServices(e.target.value));
$("#c-from").innerHTML = hourOptions(8, 17, 14);
$("#c-to").innerHTML = hourOptions(18, 23, 21);
showServices("beauty");
$("#clinicForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (startClinic() && matchMedia("(max-width: 800px)").matches) $("#demo").scrollIntoView({ block: "center" });
});
render();

// رابط شخصي لكل عيادة: ‎/?clinic=اسم العيادة&type=beauty|dental|medical
{
  const q = new URLSearchParams(location.search);
  const name = (q.get("clinic") || "").trim().slice(0, 40);
  if (name.length > 1) {
    const type = TYPES[q.get("type")] ? q.get("type") : "beauty";
    $("#c-name").value = name;
    $(`#c-types [value="${type}"]`).checked = true;
    showServices(type);
    startClinic();
  }
}

// الـ 3D يتحمل بعد ما تظهر الصفحة، وبس إذا الجهاز مناسب والحركة شغالة
{
  const root = document.documentElement;
  const go = () => {
    if (root.dataset.d3 || root.dataset.motion !== "on" || navigator.connection?.saveData || !window.WebGL2RenderingContext) return;
    root.dataset.d3 = "loading";
    if (window.shtamurScene) return window.shtamurScene();
    const s = document.createElement("script");
    s.src = "scene.js";
    s.onerror = () => (root.dataset.d3 = "off");
    document.body.append(s);
  };
  const later = () => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 1200 }) : setTimeout(go, 300));
  document.readyState === "complete" ? later() : addEventListener("load", later);
  new MutationObserver(go).observe(root, { attributes: true, attributeFilter: ["data-motion"] });
}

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
