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

// مشهد العيادة: فيلم مصيّر مسبقاً (web/render) بـ 60 إطار بالثانية. التمرير يختار المشهد، والفيديو يمشي إله بسرعته الطبيعية ويوقف عنده
// ملفين لكل قياس: واحد للأمام وواحد معكوس للرجوع، لأن المتصفحات ما تشغل الفيديو بالعكس بسلاسة
{
  const FILES = { wide: ["film/wide-a-2e3f1eae.mp4", "film/wide-b-3d2cc7f3.mp4"], tall: ["film/tall-a-125cadb5.mp4", "film/tall-b-910a954e.mp4"] };
  const STOPS = [0.1, 2.917, 6.417, 9.317, 12.717]; // ثانية التوقف: الواجهة ثم المشاهد الأربعة. كل وقفة بنص 0.2 ثانية ثابتة
  const FRAME = 1 / 60;
  const root = document.documentElement;
  const hero = document.querySelector(".hero");
  const story = document.querySelector("#story");
  const [ahead, back] = document.querySelectorAll("#stage video");
  let set, live = ahead, want = 0, raf = 0, turning = 0, turns = 0;

  const on = () => root.dataset.motion === "on";
  const last = () => ahead.duration - FRAME;
  const now = () => (live === back ? last() - back.currentTime : ahead.currentTime);

  // رقم المشهد حسب التمرير: 0 الواجهة، 1 إلى 4 القصة
  const scene = () => {
    if (scrollY < hero.offsetHeight * 0.3) return 0;
    const p = -story.getBoundingClientRect().top / (story.offsetHeight - innerHeight);
    return Math.min(4, Math.max(1, Math.floor(p * 4) + 1));
  };

  function words() {
    const early = story.getBoundingClientRect().top > innerHeight * 0.12;
    // على الموبايل اللوجو يمر من مكان الكتابة ببداية المشهد الرابع، فتنتظره
    const passing = set === "tall" && want === 4 && live === ahead && !ahead.paused && now() < STOPS[4] - 1.7;
    const step = String(!on() ? 4 : early || passing ? 0 : Math.max(1, scene()));
    if (story.dataset.step !== step) story.dataset.step = step;
  }

  // المتصفح منع التشغيل (مثل وضع توفير الطاقة) أو ملف الرجوع ما نزل: ننتقل للمشهد مباشرة
  function jump() {
    turning = 0;
    live = ahead;
    show();
    ahead.currentTime = STOPS[want];
  }
  const play = (v) => v.play().catch((e) => { if (e.name === "NotAllowedError") jump(); });
  // الآيفون ما ينزل الفيديو إلا إذا انطلب تشغيله، فنشغله لحظة ونوقفه
  function load(v, src) {
    v.src = src;
    v.load();
    v.play().then(() => { if (v !== live || !raf) v.pause(); }).catch(() => {});
  }
  function show() {
    ahead.style.opacity = live === ahead ? 1 : 0;
    back.style.opacity = live === back ? 1 : 0;
  }

  // تبديل الاتجاه: نجهز نفس الإطار بالفيديو الثاني، وبعد ما يظهر نبدل
  function turn(to) {
    const id = (turning = ++turns), t = now();
    live.pause();
    if (to === back && !back.src) load(back, FILES[set][1]);
    const go = () => {
      to.currentTime = Math.max(0, to === back ? last() - t : t);
      to.addEventListener("seeked", () => {
        if (id !== turning) return;
        live = to;
        turning = 0;
        show();
        run();
      }, { once: true });
    };
    to.readyState >= 1 ? go() : to.addEventListener("loadedmetadata", go, { once: true });
  }

  function run() {
    raf = 0;
    if (!on() || !set || ahead.readyState < 1 || turning) return;
    const t = now(), gap = STOPS[want] - t;
    if (Math.abs(gap) < 0.05 || (!live.paused && (live === ahead ? gap < 0 && gap > -0.12 : gap > 0 && gap < 0.12))) { live.pause(); return words(); }
    const dir = gap > 0 ? ahead : back;
    if (dir !== live) return turn(dir);
    // إذا الزائر سبق الفيلم بأكثر من مشهد نسرّع حتى نلحقه. السرعات أعداد صحيحة حتى تنحذف الإطارات بانتظام والحركة تبقى ناعمة
    const between = STOPS.filter((s) => (s - t) * gap > 0.1 && Math.abs(s - t) < Math.abs(gap) - 0.1).length;
    const rate = between ? 3 : live === back ? 2 : 1;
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

  function start() {
    words();
    if (!on()) { ahead.pause(); back.pause(); return; }
    const fit = innerWidth / innerHeight < 0.9 ? "tall" : "wide";
    if (fit !== set) {
      set = fit;
      turning = 0;
      live = ahead;
      back.removeAttribute("src");
      back.load();
      load(ahead, FILES[set][0]);
      show();
    }
    want = scene();
    if (!raf) run();
  }

  ahead.addEventListener("loadeddata", () => {
    ahead.currentTime = STOPS[(want = scene())];
    ahead.addEventListener("seeked", () => { root.dataset.d3 = "on"; run(); }, { once: true });
  });
  ahead.addEventListener("canplaythrough", () => { if (!back.src) load(back, FILES[set][1]); });
  back.addEventListener("error", () => { if (turning) jump(); });
  let queued = false;
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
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
