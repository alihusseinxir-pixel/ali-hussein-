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

// مشهد العيادة: فيلم مصيّر مسبقاً (web/render) بـ 60 إطار بالثانية. التمرير يختار المشهد، والفيديو يمشي إله ويوقف عنده
// ملفين لكل قياس: للأمام، ومعكوس للرجوع بضعف السرعة (المتصفحات ما تشغل الفيديو بالعكس)
// كل ملف ينزل كامل قبل ما يشتغل، حتى ما يوقف بنص الحركة ينتظر الإنترنت
{
  const FILES = { wide: ["film/wide-a-47f4c931.mp4", "film/wide-b-d0da45d2.mp4"], tall: ["film/tall-a-6b64e298.mp4", "film/tall-b-ae5cfe9c.mp4"] };
  const STOPS = [0.1, 2.917, 6.417, 9.317, 12.717]; // ثانية التوقف: الواجهة ثم المشاهد الأربعة. كل وقفة بنص 0.2 ثانية ثابتة
  const END = 768 / 60;
  const root = document.documentElement;
  const stage = document.querySelector("#stage");
  const hero = document.querySelector(".hero");
  const story = document.querySelector("#story");
  const films = {}; // فيلم لكل قياس: { name, box, ahead, back, live }
  let film, want = 0, raf = 0, turning = 0, turns = 0;

  const on = () => root.dataset.motion === "on";
  const fit = () => (innerWidth / innerHeight <= 0.8 ? "tall" : "wide");
  const now = () => (film.live === film.back ? END - film.back.currentTime * 2 : film.ahead.currentTime);

  // رقم المشهد حسب التمرير: 0 الواجهة، 1 إلى 4 القصة
  const scene = () => {
    if (scrollY < hero.offsetHeight * 0.3) return 0;
    const p = -story.getBoundingClientRect().top / (story.offsetHeight - innerHeight);
    return Math.min(4, Math.max(1, Math.floor(p * 4) + 1));
  };

  function words() {
    const early = story.getBoundingClientRect().top > innerHeight * 0.12;
    // على الموبايل اللوجو يمر من مكان الكتابة ببداية المشهد الرابع، فتنتظره
    const passing = film?.name === "tall" && want === 4 && film.live === film.ahead && !film.ahead.paused && now() < STOPS[4] - 1.7;
    // فيلم القياس الجديد بعده ينزل: الكتابة تنتظره حتى ما تجي فوق صورة قياس ثاني
    const swapping = film && film.name !== fit();
    const step = String(!on() ? 4 : early || passing || swapping ? 0 : Math.max(1, scene()));
    if (story.dataset.step !== step) story.dataset.step = step;
  }

  const once = (v, name) => new Promise((ok, no) => {
    v.addEventListener(name, ok, { once: true });
    v.addEventListener("error", no, { once: true });
  });

  // ينزل الملف كامل ويجهزه للعرض
  async function load(v, src) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(src);
    const ready = once(v, "loadeddata");
    v.src = URL.createObjectURL(await res.blob());
    // الآيفون ما يجهز الفيديو إلا إذا انطلب تشغيله، فنشغله لحظة ونوقفه
    v.play().then(() => v.pause()).catch(() => {});
    await ready;
    v.pause();
  }
  async function seek(v, t) {
    const done = once(v, "seeked");
    v.currentTime = t;
    await done;
  }

  function make(name) {
    const box = document.createElement("div");
    box.className = name;
    const [ahead, back] = [0, 1].map(() => {
      const v = document.createElement("video");
      v.muted = v.playsInline = true;
      v.setAttribute("muted", "");
      v.setAttribute("playsinline", "");
      v.preload = "auto";
      v.tabIndex = -1;
      box.append(v);
      return v;
    });
    stage.append(box);
    const f = (films[name] = { name, box, ahead, back, live: ahead, canBack: false });
    f.ready = load(ahead, FILES[name][0]);
    f.ready
      .then(() => load(back, FILES[name][1]))
      .then(() => {
        f.canBack = true;
        // على الكمبيوتر النافذة ممكن تتصغر لقياس الموبايل، فنجهز فيلمه مسبقاً حتى التبديل يصير فوراً
        if (name === "wide" && !films.tall && matchMedia("(pointer: fine)").matches && !navigator.connection?.saveData) make("tall");
      })
      .catch(() => {});
    f.ready.catch(() => { box.remove(); delete films[name]; });
    return f;
  }

  function face(f, v) {
    f.live = v;
    f.ahead.style.opacity = v === f.ahead ? 1 : 0;
    f.back.style.opacity = v === f.back ? 1 : 0;
  }

  // ننتقل للمشهد مباشرة: إذا المتصفح منع التشغيل (مثل وضع توفير الطاقة) أو ملف الرجوع بعده ما نزل
  function jump() {
    turning = 0;
    film.live.pause();
    face(film, film.ahead);
    film.ahead.currentTime = STOPS[want];
  }
  const play = (v) => v.play().catch((e) => { if (e.name === "NotAllowedError") jump(); });

  // تبديل الاتجاه: نجهز نفس الإطار بالفيديو الثاني، وبعد ما يظهر نبدل
  async function turn(to) {
    const f = film, id = (turning = ++turns), t = now();
    f.live.pause();
    if (to === f.back && !f.canBack) return jump();
    await seek(to, Math.max(0, to === f.back ? (END - t) / 2 : t)).catch(() => {});
    if (id !== turning || f !== film) return;
    turning = 0;
    face(f, to);
    run();
  }

  function run() {
    raf = 0;
    if (!on() || !film || turning) return;
    const { live, ahead, back } = film;
    const t = now(), gap = STOPS[want] - t;
    if (Math.abs(gap) < 0.05 || (!live.paused && (live === ahead ? gap < 0 && gap > -0.12 : gap > 0 && gap < 0.12))) { live.pause(); return words(); }
    const dir = gap > 0 ? ahead : back;
    if (dir !== live) return void turn(dir);
    // إذا الزائر سبق الفيلم بأكثر من مشهد نضاعف السرعة حتى نلحقه. عدد صحيح حتى تنحذف الإطارات بانتظام
    const between = STOPS.some((s) => (s - t) * gap > 0.1 && Math.abs(s - t) < Math.abs(gap) - 0.1);
    const rate = between ? 2 : 1;
    if (live.playbackRate !== rate) live.playbackRate = rate;
    if (live.paused) play(live);
    words();
    raf = requestAnimationFrame(run);
  }

  function update() {
    words();
    const s = scene();
    if (s === want) return;
    want = s;
    if (!raf) run();
  }

  // يختار فيلم القياس الحالي. الفيلم القديم يبقى ظاهر لحد ما الجديد يجهز على نفس المشهد
  async function start() {
    words();
    if (!on()) { film?.live.pause(); return; }
    want = scene();
    const name = fit();
    if (film?.name === name) { if (!raf) run(); return; }
    const next = films[name] || make(name);
    try {
      await next.ready;
      next.live.pause();
      face(next, next.ahead);
      await seek(next.ahead, STOPS[want]);
    } catch { return; }
    if (!on() || fit() !== name || film === next) return;
    film?.live.pause();
    turning = 0;
    film = next;
    words();
    for (const f of Object.values(films)) f.box.classList.toggle("shown", f === next);
    root.dataset.d3 = "on";
    want = scene();
    if (!raf) run();
  }

  let queued = false, resized;
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
  addEventListener("resize", () => { clearTimeout(resized); resized = setTimeout(start, 120); });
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
