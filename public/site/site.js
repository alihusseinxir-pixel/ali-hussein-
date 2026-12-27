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

// مشهد العيادة (مصيّر مسبقاً بـ web/render، 60 إطار بالثانية)
// الموبايل (شاشة طولية): كل مشهد شاشة مستقلة وياها مقطعها القصير، يشتغل من توصله. التمرير طبيعي، وما أكو شي ينتظر شي
// الكمبيوتر: الشاشة تثبت، والتمرير يختار المشهد، والفيلم يمشي إله ويوقف عنده
{
  const root = document.documentElement;
  const story = document.querySelector("#story");
  const tall = matchMedia("(max-aspect-ratio: 8/10)");
  const on = () => root.dataset.motion === "on";

  // الملف ينزل كامل قبل ما يشتغل، حتى ما يوقف بنص الحركة ينتظر الإنترنت
  async function file(src) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(src);
    return URL.createObjectURL(await res.blob());
  }

  // ---------- الموبايل ----------
  const phone = (() => {
    const clips = [...story.querySelectorAll(".clip video")].map((v) => ({ v, li: v.closest("li"), seen: false, ready: false, played: false }));
    let started = false;

    // المتصفح منع الفيديو (الآيفون بوضع توفير الطاقة): صورة بداية المشهد تتحول بنعومة لصورة نهايته
    function stills(c) {
      if (!c.imgs) {
        c.imgs = [c.v.getAttribute("poster"), c.v.dataset.end].map((src) => {
          const img = new Image();
          img.alt = "";
          img.src = src;
          return img;
        });
        c.v.pause();
        c.v.replaceWith(...c.imgs);
      }
      setTimeout(() => c.imgs[1].classList.toggle("on", c.seen), 350);
    }

    function play(c) {
      if (!on() || !tall.matches || !c.ready || !c.seen || c.played) return;
      c.played = true;
      if (c.imgs) return stills(c);
      c.v.currentTime = 0;
      c.v.play().catch((e) => { if (e.name === "NotAllowedError") stills(c); });
      setTimeout(() => { if (c.seen && !c.imgs && c.v.currentTime === 0) stills(c); }, 1500);
    }

    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const c = clips.find((x) => x.li === e.target);
        c.seen = e.intersectionRatio >= 0.5;
        if (e.isIntersecting) play(c);
        else { c.v.pause(); c.played = false; c.imgs?.[1].classList.remove("on"); }
      }
    }, { threshold: [0, 0.5] });

    return {
      async start() {
        if (started) return;
        started = true;
        for (const c of clips) watch.observe(c.li);
        for (const c of clips) {
          c.v.src = await file(c.v.dataset.src).catch(() => c.v.dataset.src);
          c.ready = true;
          play(c);
        }
      },
      stop() { for (const c of clips) c.v.pause(); },
    };
  })();

  // ---------- الكمبيوتر ----------
  const desk = (() => {
    // للأمام، ومعكوس للرجوع بضعف السرعة (المتصفحات ما تشغل الفيديو بالعكس)
    const FILES = ["film/wide-a-47f4c931.mp4", "film/wide-b-d0da45d2.mp4"];
    const STILLS = ["film/wide-000.webp", "film/stop1.webp", "film/stop2.webp", "film/stop3.webp", "film/stop4.webp"];
    const STOPS = [0.1, 2.917, 6.417, 9.317, 12.717]; // ثانية التوقف: الواجهة ثم المشاهد الأربعة. كل وقفة بنص 0.2 ثانية ثابتة
    const END = 768 / 60;
    const stage = document.querySelector("#stage");
    const hero = document.querySelector(".hero");
    let active = false, made = false, ready = false, canBack = false, covered = true;
    let ahead, back, live, stills, want = 0, raf = 0, turning = 0, turns = 0;

    const now = () => (live === back ? END - back.currentTime * 2 : ahead.currentTime);
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const once = (v, name) => new Promise((ok, no) => {
      v.addEventListener(name, ok, { once: true });
      v.addEventListener("error", no, { once: true });
    });

    // رقم المشهد حسب التمرير: 0 الواجهة، 1 إلى 4 القصة
    const scene = () => {
      if (scrollY < hero.offsetHeight * 0.3) return 0;
      const p = -story.getBoundingClientRect().top / (story.offsetHeight - innerHeight);
      return Math.min(4, Math.max(1, Math.floor(p * 4) + 1));
    };
    function words() {
      const early = story.getBoundingClientRect().top > innerHeight * 0.12;
      const step = String(early ? 0 : Math.max(1, scene()));
      if (story.dataset.step !== step) story.dataset.step = step;
    }

    // صورة ثابتة لكل مشهد: تبين من البداية لحد ما ينزل الفيلم، ومن الزائر يعبر أكثر من مشهد مرة وحدة
    const still = (n) => stills.forEach((img, i) => img.classList.toggle("on", i === n));

    function make() {
      made = true;
      stills = STILLS.map((src) => {
        const img = new Image();
        img.alt = "";
        img.src = src;
        stage.append(img);
        return img;
      });
      [ahead, back] = [0, 1].map(() => {
        const v = document.createElement("video");
        v.muted = v.playsInline = true;
        v.preload = "auto";
        v.tabIndex = -1;
        stage.append(v);
        return v;
      });
      face(ahead);
      load(ahead, FILES[0])
        .then(() => { ready = true; if (active) leap(); return load(back, FILES[1]); })
        .then(() => { canBack = true; })
        .catch(() => {});
    }
    async function load(v, src) {
      const url = await file(src);
      const loaded = once(v, "loadeddata");
      v.src = url;
      // الآيباد ما يجهز الفيديو إلا إذا انطلب تشغيله، فنشغله لحظة ونوقفه
      v.play().then(() => v.pause()).catch(() => {});
      await loaded;
      v.pause();
    }
    async function seek(v, t) {
      const done = once(v, "seeked");
      v.currentTime = t;
      await done;
    }
    function face(v) {
      live = v;
      ahead.style.opacity = v === ahead ? 1 : 0;
      back.style.opacity = v === back ? 1 : 0;
    }

    // ننتقل للمشهد بتلاشي ناعم بدون ما نمر على اللي بينهم
    let leaping = false;
    async function leap() {
      covered = true;
      turning = 0;
      still(want);
      if (!ready || leaping) return;
      leaping = true;
      live.pause();
      let n;
      do {
        n = want;
        await wait(380);
        face(ahead);
        await seek(ahead, STOPS[n]).catch(() => {});
      } while (n !== want);
      leaping = covered = false;
      still(-1);
      run();
    }

    // تبديل الاتجاه: نجهز نفس الإطار بالفيديو الثاني، وبعد ما يظهر نبدل
    async function turn(to) {
      const id = (turning = ++turns), t = now();
      live.pause();
      await seek(to, Math.max(0, to === back ? (END - t) / 2 : t)).catch(() => {});
      if (id !== turning) return;
      turning = 0;
      face(to);
      run();
    }

    function run() {
      raf = 0;
      if (!active || covered || turning) return;
      const t = now(), gap = STOPS[want] - t;
      if (Math.abs(gap) < 0.05 || (!live.paused && (live === ahead ? gap < 0 && gap > -0.12 : gap > 0 && gap < 0.12))) return live.pause();
      if (STOPS.some((s) => (s - t) * Math.sign(gap) > 0.1 && Math.abs(s - t) < Math.abs(gap) - 0.1)) return void leap();
      const to = gap > 0 ? ahead : back;
      if (to !== live) return void (to === back && !canBack ? leap() : turn(to));
      if (live.paused) live.play().catch((e) => { if (e.name === "NotAllowedError") leap(); });
      raf = requestAnimationFrame(run);
    }

    return {
      update() {
        if (!active) return;
        words();
        const s = scene();
        if (s === want) return;
        want = s;
        if (covered) leap();
        else if (!raf) run();
      },
      start() {
        want = scene();
        words();
        if (active) return;
        active = true;
        if (!made) make();
        leap();
      },
      stop() {
        active = false;
        live?.pause();
      },
    };
  })();

  function start() {
    const wide = on() && !tall.matches;
    root.dataset.d3 = wide ? "on" : "off";
    if (wide) { phone.stop(); desk.start(); return; }
    desk.stop();
    story.dataset.step = 4;
    on() ? phone.start() : phone.stop();
  }

  let queued = false;
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; desk.update(); }); } }, { passive: true });
  addEventListener("resize", () => desk.update());
  tall.addEventListener("change", start);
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
