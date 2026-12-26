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

// وقت المشهد حسب التمرير: 0 إلى 1 الواجهة، 1 إلى 5 مشاهد القصة الأربعة
const hero = document.querySelector(".hero");
const story = document.querySelector("#story");
const filmTime = () => {
  const h = hero.offsetHeight;
  const u = scrollY < h ? scrollY / h : 1 + (4 * (scrollY - h)) / (story.offsetHeight - innerHeight);
  // حركات الكاميرا تاخذ مسافة تمرير أطول من اللقطات الثابتة، حتى تكون هادئة: [التمرير، وقت المشهد]
  const map = [[0, 0], [0.1, 0.3], [1.05, 1.1], [2, 2], [2.45, 2.35], [3, 3.02], [3.6, 3.45], [4, 4.02], [4.62, 4.55], [5, 5]];
  const i = Math.max(1, map.findIndex(([x]) => x >= u));
  const [[x0, t0], [x1, t1]] = u >= 5 ? map.slice(-2) : [map[i - 1], map[i]];
  return Math.min(5, Math.max(0, t0 + ((u - x0) / (x1 - x0)) * (t1 - t0)));
};

// كتابة القصة: بالنسخة المتحركة تتبدل ويا المشهد، وبالثابتة كلها ظاهرة
{
  let queued = false;
  const step = () => {
    queued = false;
    const t = filmTime();
    // على الموبايل اللوجو يمر من مكان الكتابة ببداية المشهد الرابع، فتنتظره
    const passing = innerWidth / innerHeight < 0.9 && t > 4.02 && t < 4.4;
    const early = story.getBoundingClientRect().top > innerHeight * 0.12;
    story.dataset.step = document.documentElement.dataset.motion !== "on" ? 4 : early || passing ? 0 : Math.min(4, Math.max(1, Math.floor(t)));
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(step); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  new MutationObserver(step).observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  step();
}

// مشهد العيادة: صور مصيّرة مسبقاً (web/render) تتبدل ويا التمرير. كل قياس بملف واحد: 4 بايت طول الفهرس، ثم الفهرس JSON {times, order, sizes}، ثم الصور من الخشن للناعم
{
  const FILES = { wide: "film/wide-48e59e0e.bin", tall: "film/tall-ad899cf9.bin" };
  const root = document.documentElement;
  const canvas = document.querySelector("#stage");
  const ctx = canvas.getContext("2d", { alpha: false });
  const MAX_DECODING = 6;
  let set, times, blobs, bitmaps, pos = -1, speed = 0, raf = 0, last = 0, settled = 0, run = 0, decoding = 0;

  // تنزيل بطلب واحد مستمر: المشهد يشتغل من أول صور توصل، والباقي ينعّمه وهو ينزل
  async function load(id, tries = 3) {
    try {
      const res = await fetch(FILES[set]);
      if (!res.ok) throw new Error(res.status);
      const reader = res.body.getReader();
      let parts = [], have = 0, index = null, next = 0;
      const take = (n) => {
        const out = new Uint8Array(n);
        let at = 0;
        while (at < n) {
          const p = parts[0], m = Math.min(p.length, n - at);
          out.set(p.subarray(0, m), at);
          at += m;
          if (m === p.length) parts.shift(); else parts[0] = p.subarray(m);
        }
        have -= n;
        return out;
      };
      let head = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (id !== run) return reader.cancel();
        if (value) { parts.push(value); have += value.length; }
        if (!head && have >= 4) head = new DataView(take(4).buffer).getUint32(0, true);
        if (head && !index && have >= head) { index = JSON.parse(new TextDecoder().decode(take(head))); times = index.times; }
        while (index && next < index.sizes.length && have >= index.sizes[next]) blobs[index.order[next]] = new Blob([take(index.sizes[next++])], { type: "image/webp" });
        if (index) wake();
        if (done) break;
      }
      if (!index || next < index.sizes.length) throw new Error("ناقص");
    } catch {
      if (id === run && tries > 1) setTimeout(() => id === run && load(id, tries - 1), 1500);
    }
  }

  const target = () => {
    const t = filmTime();
    let a = 0, b = times.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (times[m] <= t) a = m; else b = m; }
    return a + (t - times[a]) / (times[b] - times[a]);
  };

  // نفك الصور قبل وقتها باتجاه الحركة، وإذا الحركة سريعة نفك كل ثاني أو ثالث صورة
  function prepare(to) {
    const ahead = set === "tall" ? 10 : 14, at = Math.round(pos), dir = Math.abs(to - pos) > 0.5 ? Math.sign(to - pos) : 0;
    const stride = Math.max(1, Math.round(Math.abs(speed)));
    for (const [k, b] of bitmaps) if (Math.abs(k - at) > ahead * stride + 4) { b?.close(); bitmaps.delete(k); }
    const list = [at];
    const base = Math.round(at / stride) * stride; // نفس المضاعفات كل مرة، حتى ما ينعاد الفك
    for (let k = 1; k <= ahead; k++) dir ? list.push(base + dir * k * stride) : list.push(at + k, at - k);
    const map = bitmaps;
    for (const want of list) {
      if (decoding >= MAX_DECODING) return;
      let k = Math.min(times.length - 1, Math.max(0, want));
      // قبل ما يكمل التنزيل نستعمل أقرب صورة وصلت
      if (!blobs[k]) for (let d = 1; d < times.length; d++) { if (blobs[k - d]) { k -= d; break; } if (blobs[k + d]) { k += d; break; } }
      if (!blobs[k] || map.has(k)) continue;
      map.set(k, null);
      decoding++;
      createImageBitmap(blobs[k]).then(
        (b) => { if (map === bitmaps && map.has(k)) map.set(k, b); else b.close(); },
        () => map.delete(k),
      ).finally(() => { decoding--; wake(); });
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
    const i = Math.floor(pos), A = bitmaps.get(i), B = bitmaps.get(i + 1);
    if (A && (B || pos === i)) {
      paint(A, 1);
      if (pos - i > 0.01) paint(B, pos - i);
    } else {
      let near = null, best = Infinity;
      for (const [k, b] of bitmaps) if (b && Math.abs(k - pos) < best) { best = Math.abs(k - pos); near = b; }
      if (!near) return;
      paint(near, 1);
    }
    root.dataset.d3 = "on";
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    let to = target();
    if (pos < 0) pos = to;
    // من يوقف التمرير نستقر على صورة كاملة وحدة حتى تبقى حادة
    settled = Math.abs(to - pos) < 0.6 ? settled + dt : 0;
    if (settled > 0.12) to = Math.round(to);
    const before = pos;
    pos += (to - pos) * (1 - Math.exp(-dt * 16));
    const still = Math.abs(to - pos) < 0.01;
    if (still) pos = to;
    speed = pos - before;
    prepare(to);
    draw();
    if (!still || settled <= 0.12) wake();
  }
  const wake = () => { if (!raf && times && root.dataset.motion === "on") raf = requestAnimationFrame(frame); };

  function start() {
    if (root.dataset.motion !== "on" || !window.createImageBitmap) return;
    const want = innerWidth / innerHeight < 0.9 ? "tall" : "wide";
    // الرسم بدقة الصور نفسها يكفي، وأخف على كارت الشاشة
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.max(1, 1600 / canvas.clientWidth));
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; ctx.imageSmoothingQuality = "high"; }
    if (want !== set) {
      bitmaps?.forEach((b) => b?.close());
      set = want; times = null; blobs = []; bitmaps = new Map(); pos = -1;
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
