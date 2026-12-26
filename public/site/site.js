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
    // على الموبايل اللوجو يمر من مكان الكتابة ببداية المشهد الرابع، فتنتظره
    const passing = innerWidth / innerHeight < 0.9 && p > 0.755 && p < 0.85;
    story.dataset.step = document.documentElement.dataset.motion !== "on" ? 4 : r.top > innerHeight * 0.12 || passing ? 0 : Math.min(4, Math.max(1, Math.floor(p * 4) + 1));
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(step); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  new MutationObserver(step).observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  step();
}

// مشهد العيادة: صور مصيّرة مسبقاً (web/render) تتبدل ويا التمرير. الرقم = وقت كل صورة: 0 إلى 1 الواجهة، 1 إلى 5 مشاهد القصة الأربعة
{
  const SETS = {
    wide: [0.0, 0.302, 0.484, 0.56, 0.614, 0.658, 0.696, 0.728, 0.758, 0.784, 0.81, 0.834, 0.858, 0.88, 0.904, 0.928, 0.956, 0.99, 1.048, 1.242, 1.304, 1.364, 1.444, 1.558, 1.668, 1.8, 2.024, 2.068, 2.096, 2.118, 2.136, 2.154, 2.172, 2.19, 2.21, 2.23, 2.252, 2.282, 2.372, 2.442, 2.508, 2.584, 2.662, 2.718, 2.774, 2.86, 2.924, 3.038, 3.098, 3.126, 3.146, 3.166, 3.184, 3.202, 3.222, 3.242, 3.266, 3.292, 3.318, 3.348, 3.386, 3.444, 3.55, 3.614, 3.668, 3.716, 3.764, 3.86, 4.046, 4.088, 4.112, 4.132, 4.15, 4.168, 4.184, 4.202, 4.218, 4.236, 4.256, 4.276, 4.3, 4.324, 4.354, 4.392, 4.45, 4.654, 4.804, 5.0],
    tall: [0.0, 0.374, 0.522, 0.598, 0.656, 0.702, 0.742, 0.778, 0.812, 0.844, 0.876, 0.908, 0.944, 0.99, 1.136, 1.28, 1.354, 1.47, 1.64, 1.846, 2.052, 2.096, 2.128, 2.156, 2.188, 2.222, 2.262, 2.368, 2.452, 2.53, 2.646, 2.716, 2.804, 2.892, 2.974, 3.102, 3.14, 3.17, 3.198, 3.228, 3.26, 3.302, 3.338, 3.388, 3.464, 3.592, 3.666, 3.74, 3.892, 4.094, 4.144, 4.182, 4.218, 4.252, 4.29, 4.332, 4.386, 4.482, 4.756, 5.0],
  };
  const root = document.documentElement;
  const canvas = document.querySelector("#stage");
  const ctx = canvas.getContext("2d", { alpha: false });
  const hero = document.querySelector(".hero");
  const story = document.querySelector("#story");
  const NEAR = 7; // عدد الصور المفكوكة حول الموضع الحالي، حتى الذاكرة تبقى خفيفة
  let set, times, blobs, bitmaps, pos = -1, raf = 0, last = 0, settled = 0, run = 0;

  // الموضع المطلوب كرقم صورة عشري
  const target = () => {
    const y = scrollY, h = hero.offsetHeight, s = story.offsetHeight - innerHeight;
    const t = Math.min(5, Math.max(0, y < h ? y / h : 1 + (4 * (y - h)) / s));
    let i = 0;
    while (i < times.length - 2 && times[i + 1] < t) i++;
    return i + (t - times[i]) / (times[i + 1] - times[i]);
  };

  // من الخشن للناعم: القصة تشتغل بعد أول كم صورة، والباقي يكمل بالخلفية
  async function load(id) {
    const n = times.length, order = [];
    for (const k of [16, 8, 4, 2, 1]) for (let i = 0; i < n; i += k) if (!order.includes(i)) order.push(i);
    const name = set, mine = blobs;
    const worker = async () => {
      while (order.length && id === run) {
        const i = order.shift();
        try {
          const res = await fetch(`film/${name}-${String(i).padStart(3, "0")}.webp`);
          if (!res.ok) continue;
          mine[i] = await res.blob();
          wake();
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }

  function keepNear(i) {
    for (const k of bitmaps.keys()) if (Math.abs(k - i) > NEAR + 3) { bitmaps.get(k)?.close?.(); bitmaps.delete(k); }
    const map = bitmaps;
    for (let d = 0; d <= NEAR; d++) for (const k of d ? [i + d, i - d] : [i]) {
      if (!blobs[k] || map.has(k)) continue;
      map.set(k, null);
      createImageBitmap(blobs[k]).then((b) => { if (map === bitmaps && map.has(k)) { map.set(k, b); wake(); } else b.close(); }, () => map.delete(k));
    }
  }

  function paint(b, alpha) {
    const { width: w, height: h } = canvas;
    const s = Math.max(w / b.width, h / b.height);
    const i = Math.min(times.length - 2, Math.floor(pos));
    const end = Math.min(1, Math.max(0, (times[i] + (pos - i) * (times[i + 1] - times[i]) - 4) / 0.45)); // اللقطة الأخيرة تتثبت من فوق حتى يبين اللوجو كامل
    ctx.globalAlpha = alpha;
    // إذا الشاشة أضيق من الصورة نقص من جهة الكتابة، مو من جهة المشهد
    ctx.drawImage(b, (w - b.width * s) * (set === "wide" ? 0.25 : 0.5), (h - b.height * s) * (set === "wide" ? 0.55 - 0.3 * end : 0.8), b.width * s, b.height * s);
  }

  function draw() {
    const i = Math.floor(pos);
    let a = i, b = i + 1;
    while (a > 0 && !bitmaps.get(a)) a--;
    while (b < times.length - 1 && !bitmaps.get(b)) b++;
    const A = bitmaps.get(a), B = bitmaps.get(b);
    if (!A && !B) return;
    if (A) paint(A, 1);
    const mix = (pos - a) / (b - a);
    if (B && (!A || mix > 0.001)) paint(B, A ? mix : 1);
    root.dataset.d3 = "on";
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    let to = target();
    if (pos < 0) pos = to;
    // من يوقف التمرير نستقر على صورة كاملة وحدة حتى تبقى حادة
    settled = Math.abs(to - pos) < 0.6 ? settled + dt : 0;
    if (settled > 0.12) to = Math.round(to);
    pos += (to - pos) * (1 - Math.exp(-dt * 9));
    const still = Math.abs(to - pos) < 0.004;
    if (still) pos = to;
    keepNear(Math.round(pos));
    draw();
    if (!still || settled <= 0.12) wake();
  }
  const wake = () => { if (!raf && set && root.dataset.motion === "on") raf = requestAnimationFrame(frame); };

  function start() {
    if (root.dataset.motion !== "on" || !window.createImageBitmap) return;
    const want = innerWidth / innerHeight < 0.9 ? "tall" : "wide";
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.imageSmoothingQuality = "high";
    if (want !== set) {
      bitmaps?.forEach((b) => b?.close());
      set = want; times = SETS[set]; blobs = []; bitmaps = new Map(); pos = -1;
      load(++run);
    }
    wake();
  }
  addEventListener("scroll", () => { settled = 0; wake(); }, { passive: true });
  addEventListener("resize", start);
  new MutationObserver(start).observe(root, { attributes: true, attributeFilter: ["data-motion"] });
  start();
}

// نموذج حجز الاستشارة أو المكالمة
const $ = (s) => document.querySelector(s);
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
