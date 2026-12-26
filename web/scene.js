// مشهد العيادة ثلاثي الأبعاد: يمشي ويا التمرير، من اللوجو إلى الموعد المثبت.
// المصدر هنا، والملف الجاهز public/site/scene.js ينبني بـ: npm run build:site
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, Shape, ExtrudeGeometry, TubeGeometry, SphereGeometry, PlaneGeometry,
  CylinderGeometry, LatheGeometry, CatmullRomCurve3, Vector2, Vector3, MeshStandardMaterial, MeshPhysicalMaterial, MeshBasicMaterial,
  CanvasTexture, SRGBColorSpace, NeutralToneMapping, PCFShadowMap, DirectionalLight, PointLight, PMREMGenerator, MathUtils,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const root = document.documentElement;
const film = document.querySelector("#film");
const hero = film.querySelector(".hero");
const story = film.querySelector("#story");
const logo = film.querySelector(".scene");
const canvas = document.querySelector("#stage");
const force = new URLSearchParams(location.search).get("3d") === "force";

const { clamp, lerp } = MathUtils;
const seg = (a, b, t) => clamp((t - a) / (b - a), 0, 1);
const ease = (a, b, t) => { const x = seg(a, b, t); return x * x * x * (x * (x * 6 - 15) + 10); };
const back = (a, b, t) => { const x = seg(a, b, t) - 1; return x === -1 ? 0 : 1 + 2.4 * x * x * x + 1.4 * x * x; };
const bounce = (x) => { const n = 7.5625, d = 2.75; return x < 1 / d ? n * x * x : x < 2 / d ? n * (x -= 1.5 / d) * x + 0.75 : x < 2.5 / d ? n * (x -= 2.25 / d) * x + 0.9375 : n * (x -= 2.625 / d) * x + 0.984375; };

const BLUE = "#1b3a9e", GOLD = "#f6b42c", INK = "#111827";

async function start() {
  const fonts = Promise.all([["600", "موعد"], ["700", "موعد"], ["600", "5:30"], ["700", "5:30"]].map(([w, x]) => document.fonts.load(`${w} 60px Alexandria`, x))).catch(() => {});
  await Promise.race([fonts, new Promise((r) => setTimeout(r, 3000))]);
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  scene.background = new Color(BLUE);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const camera = new PerspectiveCamera(30, 1, 0.1, 60);

  // ---------- مواد ----------
  const matte = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.9, ...o });
  const gloss = (color, o = {}) => new MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25, ...o });
  const wallMat = matte(BLUE, { envMapIntensity: 0.55 });
  const white = gloss("#ffffff");
  const gold = gloss(GOLD, { roughness: 0.2, clearcoat: 1, metalness: 0.12 });
  const blue = gloss(BLUE);
  const ink = gloss(INK);
  const add = (geo, mat, [x, y, z] = [0, 0, 0], parent = scene, cast = true) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w, h, d, r, mat, pos, parent) => add(new RoundedBoxGeometry(w, h, d, 5, r), mat, pos, parent);
  const label = (w, h, draw) => {
    const c = document.createElement("canvas");
    c.width = Math.round(w * 520);
    c.height = Math.round(h * 520);
    const g = c.getContext("2d");
    g.scale(520, 520);
    g.direction = "rtl";
    g.textAlign = "center";
    g.textBaseline = "middle";
    draw(g, w, h);
    const map = new CanvasTexture(c);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, transparent: true, toneMapped: false }));
    return m;
  };
  const write = (g, text, x, y, size, color, weight = 600) => { g.fillStyle = color; g.font = `${weight} ${size}px Alexandria, Tahoma, sans-serif`; g.fillText(text, x, y); };

  // ---------- الغرفة ----------
  add(new PlaneGeometry(40, 30), wallMat, [0, 12, -1.2], scene, false);
  add(new PlaneGeometry(40, 20), wallMat, [0, 0, 6], scene, false).rotation.x = -Math.PI / 2;
  box(3.9, 1.06, 0.9, 0.12, white, [-1.0, 0.53, 0]);
  box(4.06, 0.09, 1.04, 0.045, white, [-1.0, 1.08, 0]);
  const TOP = 1.125;
  // ألواح ذهبية رفيعة على واجهة الكاونتر
  for (let i = 0; i < 3; i++) box(0.05, 0.62, 0.04, 0.02, gold, [0.32 + i * 0.16, 0.52, 0.45]);
  // نبتة
  const plant = new Group();
  plant.position.set(-3.5, 0, 0.1);
  scene.add(plant);
  add(new CylinderGeometry(0.3, 0.22, 0.55, 40), white, [0, 0.275, 0], plant);
  const leafMat = matte("#2f8f6b", { roughness: 0.55 });
  for (let i = 0; i < 11; i++) {
    const leaf = add(new SphereGeometry(0.16, 20, 14), leafMat, [0, 0, 0], plant);
    const a = i * 2.4, up = 0.72 + (i % 4) * 0.27, r = 0.13 + (i % 3) * 0.07;
    leaf.scale.set(0.62, 1.9, 0.22);
    leaf.position.set(Math.cos(a) * r, up, Math.sin(a) * r);
    leaf.rotation.set(Math.sin(a) * 0.55, -a, -Math.cos(a) * 0.55);
  }
  // مصابيح معلقة
  const lamps = new Group();
  scene.add(lamps);
  for (const x of [-2.15, -0.6]) {
    add(new CylinderGeometry(0.008, 0.008, 2.4, 6), white, [x, 4.72, -0.3], lamps, false);
    add(new SphereGeometry(0.24, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), white, [x, 3.32, -0.3], lamps, false);
    add(new SphereGeometry(0.1, 24, 16), new MeshBasicMaterial({ color: "#ffe2a0" }), [x, 3.34, -0.3], lamps, false);
  }
  // عبوات عناية
  const bottle = (pts, mat, pos) => add(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), 40), mat, pos);
  bottle([[0, 0], [0.085, 0], [0.095, 0.015], [0.095, 0.24], [0.07, 0.275], [0.032, 0.285], [0.032, 0.36], [0, 0.36]], blue, [0.5, TOP, 0.05]);
  bottle([[0, 0], [0.1, 0], [0.11, 0.015], [0.11, 0.1], [0.115, 0.1], [0.115, 0.16], [0, 0.16]], gold, [0.74, TOP, 0.16]);

  // ---------- الموبايل ----------
  const phone = new Group();
  phone.position.set(0, TOP + 0.37, 0.1);
  phone.rotation.x = -0.1;
  scene.add(phone);
  box(0.4, 0.76, 0.05, 0.024, ink, [0, 0, 0], phone);
  const screenMat = new MeshBasicMaterial({ color: "#26346b", toneMapped: false });
  const screen = new Mesh(new PlaneGeometry(0.35, 0.7), screenMat);
  screen.position.z = 0.027;
  phone.add(screen);
  const glow = new PointLight("#dfe7ff", 0, 4, 1.6);
  glow.position.set(0, 1.75, 0.7);
  scene.add(glow);

  // ---------- شاشة الاستقبال ----------
  const desk = new Group();
  desk.position.set(-1.3, TOP, -0.05);
  desk.rotation.y = 0.12;
  scene.add(desk);
  box(0.36, 0.03, 0.24, 0.015, white, [0, 0.015, 0], desk);
  box(0.07, 0.3, 0.05, 0.02, white, [0, 0.16, -0.05], desk);
  box(1.08, 0.68, 0.05, 0.025, white, [0, 0.62, 0], desk);
  const panel = label(1, 0.6, (g, w, h) => { g.fillStyle = "#edf0f8"; g.fillRect(0, 0, w, h); write(g, "عيادتك", w / 2, 0.11, 0.075, INK, 700); g.fillStyle = "#d3daec"; for (let i = 0; i < 2; i++) { g.beginPath(); g.roundRect(0.1, 0.42 + i * 0.075, 0.8, 0.045, 0.02); g.fill(); } });
  panel.position.set(0, 0.62, 0.0265);
  desk.add(panel);
  const notice = new Group();
  notice.position.set(0, 0.62, 0.045);
  desk.add(notice);
  box(0.84, 0.23, 0.03, 0.014, gold, [0, 0, 0], notice);
  const noticeText = label(0.82, 0.22, (g, w, h) => { write(g, "5:30", w * 0.8, h / 2, 0.092, INK, 700); write(g, "موعد جديد", w * 0.36, h / 2, 0.066, INK); });
  noticeText.position.z = 0.017;
  notice.add(noticeText);

  // ---------- الجدول ----------
  const cal = new Group();
  cal.position.set(-2.55, 2.45, -1.13);
  scene.add(cal);
  box(1.66, 1.3, 0.06, 0.03, white, [0, 0, 0], cal);
  const cell = (c, r) => [-0.57 + c * 0.38, 0.38 - r * 0.38, 0.045];
  const tileGeo = new RoundedBoxGeometry(0.32, 0.32, 0.05, 4, 0.024);
  const tileMat = gloss("#cfd9f7");
  const SLOT = [1, 1];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) if (c !== SLOT[0] || r !== SLOT[1]) add(tileGeo, tileMat, cell(c, r), cal);
  add(new PlaneGeometry(0.32, 0.32), matte("#8fa2dc"), [...cell(...SLOT).slice(0, 2), 0.032], cal, false);
  const tile = add(tileGeo, gold, cell(...SLOT), cal);
  const time = label(0.32, 0.32, (g, w, h) => write(g, "5:30", w / 2, h / 2, 0.105, INK, 700));
  time.position.z = 0.027;
  tile.add(time);

  // ---------- اللوجو ----------
  const U = 2.6 / 440;
  const mark = new Group();
  scene.add(mark);
  const p2 = (x, y) => [(x - 240) * U, (240 - y) * U];
  const extrude = (shape, depth, bevel) => { const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 28 }); g.translate(0, 0, -depth / 2); return g; };
  const logoShape = new Shape();
  {
    const s = logoShape, q = (x, y) => p2(x, y), arc = (cx, cy, a, b) => { const [x, y] = q(cx, cy); s.absarc(x, y, 114 * U, a, b, true); };
    s.moveTo(...q(134, 20));
    s.lineTo(...q(346, 20));
    arc(346, 134, Math.PI / 2, 0);
    s.lineTo(...q(460, 443));
    s.quadraticCurveTo(...q(456, 470), ...q(432, 456));
    s.lineTo(...q(382, 416));
    s.lineTo(...q(134, 416));
    arc(134, 302, -Math.PI / 2, -Math.PI);
    s.lineTo(...q(20, 134));
    arc(134, 134, Math.PI, Math.PI / 2);
  }
  add(extrude(logoShape, 0.2, 0.07), white, [0, 0, 0], mark, false);
  const stroke = (top1, cx, top2) => {
    const pts = [];
    for (let y = top1; y < 276; y += 10) pts.push([cx + 60, y]);
    for (let i = 0; i <= 24; i++) pts.push([cx + 60 * Math.cos((i / 24) * Math.PI), 276 + 60 * Math.sin((i / 24) * Math.PI)]);
    for (let y = 270; y >= top2; y -= 8) pts.push([cx - 60, y]);
    const v = pts.map(([x, y]) => new Vector3(...p2(x, y), 0));
    const curve = new CatmullRomCurve3(v, false, "centripetal");
    add(new TubeGeometry(curve, 90, 27 * U, 24), blue, [0, 0, 0.15], sheen, false);
    for (const e of [v[0], v[v.length - 1]]) add(new SphereGeometry(27 * U, 24, 16), blue, [e.x, e.y, 0.15], sheen, false);
  };
  const sheen = new Group();
  sheen.scale.z = 0.6;
  sheen.position.z = 0.05;
  mark.add(sheen);
  stroke(218, 300, 246);
  stroke(246, 180, 230);
  const DOTS = [[281, 148], [240, 91], [199, 148]].map(([x, y]) => new Vector3(...p2(x, y), 0.2));

  // ---------- فقاعات المحادثة ----------
  const bubble = (w, h, mat, right, text, color) => {
    const g = new Group(), s = new Shape(), r = 0.17, x = w / 2, y = h / 2;
    s.moveTo(-x + r, y); s.lineTo(x - r, y); s.absarc(x - r, y - r, r, Math.PI / 2, 0, true);
    if (right) { s.lineTo(x, -y - 0.12); s.lineTo(x - 0.24, -y); } else { s.lineTo(x, -y + r); s.absarc(x - r, -y + r, r, 0, -Math.PI / 2, true); }
    if (right) { s.lineTo(-x + r, -y); s.absarc(-x + r, -y + r, r, -Math.PI / 2, -Math.PI, true); } else { s.lineTo(-x + 0.24, -y); s.lineTo(-x, -y - 0.12); }
    s.lineTo(-x, y - r); s.absarc(-x + r, y - r, r, Math.PI, Math.PI / 2, true);
    add(extrude(s, 0.07, 0.025), mat, [0, 0, 0], g);
    const l = label(w, h, (c, W, H) => write(c, text, W / 2, H / 2, 0.125, color));
    l.position.z = 0.064;
    g.add(l);
    scene.add(g);
    return g;
  };
  const ask = bubble(1.36, 0.42, white, true, "أريد استشارة بشرة", INK);
  const reply = bubble(1.52, 0.42, gold, false, "متاح غداً 5:30 عصراً", INK);

  // ---------- الكرات الثلاث ----------
  const balls = DOTS.map(() => add(new SphereGeometry(1, 48, 32), gold));

  // ---------- الإضاءة ----------
  const sun = new DirectionalLight("#ffffff", 1);
  sun.position.set(-4.5, 7, 6);
  sun.target.position.set(-1, 1.3, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -3, near: 1, far: 18 });
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const moon = new Color("#b9c8ff"), plain = new Color("#ffffff"), morning = new Color("#ffeed2");

  // ---------- المقاسات والكاميرا ----------
  const HERO_Y = 9;
  let W = 1, H = 1, portrait = false, views = [], ratio = Math.min(devicePixelRatio || 1, matchMedia("(pointer: coarse)").matches ? 1.6 : 2);
  const V = (t, pos, look, ox, oy) => ({ t, pos: new Vector3(...pos), look: new Vector3(...look), ox, oy });
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    portrait = W <= 800;
    lamps.visible = !portrait; // أسلاكها تمر فوگ الكتابة بالموبايل
    // نطابق لوجو الواجهة المرسوم حتى التبديل للـ 3D ما يبين
    let x = 0, y = 0, el = logo;
    while (el && el !== film) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; }
    const lw = logo.offsetWidth, cx = x + lw / 2 - W / 2, cy = y + logo.offsetHeight / 2 - H / 2;
    const d0 = (480 * U * H) / lw / (2 * Math.tan(MathUtils.degToRad(15)));
    const k = portrait ? clamp(0.8 / camera.aspect, 1.2, 1.75) : clamp(1.45 / camera.aspect, 1, 1.5);
    const ox = portrait ? 0 : -W * 0.2, oy = portrait ? H * 0.17 : 0;
    const wide = portrait ? -2.0 : -1.75, z = portrait ? 1.22 : 1;
    views = [
      V(0, [0, HERO_Y, d0], [0, HERO_Y, 0], cx, cy),
      V(0.28, [0, HERO_Y - 0.6, d0 + 0.6], [0, HERO_Y - 0.6, 0], cx, cy),
      V(1.1, [0.5, 2.4, 5.1 * k], [0.05, 2.12, 0], ox, oy),
      V(1.9, [0.2, 2.3, 4.8 * k], [0.05, 2.12, 0], ox, oy),
      V(2.3, [-0.5, 2.05, 4.3 * k * z], [0, 2.14, 0], ox, oy),
      V(2.9, [-0.35, 2.1, 4.1 * k * z], [-0.04, 2.16, 0], ox, oy),
      V(3.25, [-2.2, 2.6, 3.2 * k * z], [-2.55, 2.55, -1.1], ox, oy),
      V(3.85, [-2.4, 2.5, 2.9 * k * z], [-2.55, 2.55, -1.1], ox, oy),
      V(4.35, [wide + 0.5, 2.4, (portrait ? 6.2 : 7.6) * k], [wide, 1.95, 0], ox, oy),
      V(5, [wide - 0.1, 2.3, (portrait ? 5.8 : 7.1) * k], [wide, 1.95, 0], ox, oy),
    ];
    film.style.setProperty("--stage", `${H}px`);
  }
  const look = new Vector3(), tmp = new Vector3(), from = new Vector3(), to = new Vector3();
  let mx = 0, my = 0, px = 0, py = 0;
  if (matchMedia("(pointer: fine)").matches) addEventListener("pointermove", (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });

  function aim(t) {
    let i = 0;
    while (i < views.length - 2 && t > views[i + 1].t) i++;
    const a = views[i], b = views[i + 1], x = ease(a.t, b.t, t);
    camera.position.lerpVectors(a.pos, b.pos, x);
    look.lerpVectors(a.look, b.look, x);
    camera.position.x += px * 0.5;
    camera.position.y -= py * 0.3;
    camera.lookAt(look);
    camera.setViewOffset(W, H, -lerp(a.ox, b.ox, x), -lerp(a.oy, b.oy, x), W, H);
  }

  const R = 0.12, HOME = [[-0.7, TOP + R, 0.28], [-0.44, TOP + R, 0.34], [-0.96, TOP + R, 0.34]];
  function pose(t, now) {
    // اللوجو يصغر ويدخل بالموبايل
    const into = ease(0.22, 1.0, t);
    mark.visible = into < 1;
    const s = lerp(1, 0.05, into);
    mark.scale.setScalar(s);
    mark.position.set(0, lerp(HERO_Y, TOP + 0.4, into), lerp(0, 0.15, into));
    mark.rotation.set(py * 0.35, px * 0.5 + into * Math.PI * 2, 0);
    const lit = ease(0.95, 1.1, t);
    screenMat.color.set("#26346b").lerp(tmpColor.set("#f4f7ff"), lit);
    glow.intensity = lit * 2.2 * (1 - ease(4, 4.4, t));

    // السؤال والجواب
    const askS = back(1.12, 1.4, t) * (1 - ease(2.95, 3.12, t));
    ask.scale.setScalar(Math.max(askS, 0.0001));
    ask.visible = askS > 0.001;
    ask.position.set(0.2, lerp(1.9, 2.72, back(1.12, 1.45, t)) + Math.sin(now * 1.1) * 0.012, 0.12);
    ask.rotation.set(0, -0.08, lerp(-0.25, 0, back(1.12, 1.45, t)));
    const repS = back(2.5, 2.72, t) * (1 - ease(2.95, 3.12, t));
    reply.scale.setScalar(Math.max(repS, 0.0001));
    reply.visible = repS > 0.001;
    reply.position.set(-0.16, 2.13 + Math.sin(now * 1.1 + 1) * 0.012, 0.24);
    reply.rotation.set(0, 0.06, lerp(0.2, 0, back(2.5, 2.72, t)));

    // المربع الذهبي يتحرك لمكانه الفارغ
    const [sx, sy, sz] = cell(...SLOT);
    const slide = ease(3.2, 3.55, t), press = ease(3.55, 3.66, t);
    tile.visible = t > 3.02;
    tile.position.set(lerp(1.35, sx, slide), sy, lerp(0.3, sz, press) - Math.sin(seg(3.6, 3.75, t) * Math.PI) * 0.012);
    tile.scale.setScalar(Math.max(back(3.02, 3.2, t), 0.0001) + Math.sin(seg(3.64, 3.85, t) * Math.PI) * 0.14);

    // الإشعار على شاشة الاستقبال
    desk.scale.setScalar(Math.max(back(3.95, 4.2, t), 0.0001));
    desk.visible = t > 3.95;
    const note = back(4.35, 4.6, t);
    notice.scale.setScalar(Math.max(note, 0.0001));
    notice.visible = note > 0.001;

    // الكرات: نقاط الشين ← الكاونتر ← يكتب الآن ← تدفع الموعد ← فوق الجدول
    balls.forEach((b, i) => {
      const d = i * 0.05;
      from.copy(DOTS[i]).applyEuler(mark.rotation).multiplyScalar(1).add(tmp.set(0, lerp(HERO_Y, HERO_Y - 0.6, ease(0, 0.3, t)), 0));
      if (t < 0.3) from.y = HERO_Y + DOTS[i].y;
      const wave = Math.max(0, Math.sin(now * 2.2 - i * 0.55)) ** 6 * 0.09 * (1 - seg(0, 0.15, t));
      const fall = seg(0.42 + d, 1.08 + d * 0.8, t);
      const y = lerp(HERO_Y + DOTS[i].y, HOME[i][1], bounce(fall));
      const e = ease(0.42 + d, 0.95 + d, t);
      b.position.set(lerp(from.x, HOME[i][0], e), y + wave, lerp(from.z, HOME[i][2], e));
      let r = lerp(31 * U, R, e);
      if (t > 1.9) {
        const up = ease(2.0 + d, 2.2 + d, t), down = ease(2.5 + d * 0.5, 2.72 + d, t);
        const type = Math.max(0, Math.sin(now * 5.2 - i * 0.7)) * 0.1 * up * (1 - down);
        to.set(-0.4 + i * 0.28, 2.1 + type, 0.24);
        b.position.lerp(to, up * (1 - down));
        b.position.y += Math.sin((up < 1 ? up : 0) * Math.PI) * 0.25;
      }
      if (t > 2.95) {
        const go = ease(2.98 + d, 3.2 + d, t);
        to.set(cal.position.x + tile.position.x + 0.3, cal.position.y + sy + (i - 1) * 0.0, -0.8);
        to.y += [0.0, 0.2, -0.2][i];
        to.x += [0.02, 0.13, 0.13][i];
        b.position.lerp(to, go);
        const sit = ease(3.62 + d, 3.86 + d, t);
        to.set(cal.position.x + [0.13, 0, -0.13][i], cal.position.y + 0.65 + R + [0, 0.215, 0][i], -1.1);
        b.position.lerp(to, sit);
        b.position.y += Math.sin(sit * Math.PI) * 0.35;
      }
      b.scale.setScalar(r);
    });

    // من الليل إلى الصبح
    const day = ease(4.0, 4.5, t), stage = ease(0.4, 1, t);
    sun.color.copy(plain).lerp(moon, stage).lerp(morning, day);
    sun.intensity = lerp(lerp(1.2, 1.25, stage), 2.2, day);
    scene.environmentIntensity = lerp(lerp(0.74, 0.62, stage), 0.85, day);
    aim(t);
  }
  const tmpColor = new Color();

  // ---------- التشغيل ----------
  const wanted = () => {
    const y = -film.getBoundingClientRect().top, hh = hero.offsetHeight;
    return y < hh ? clamp(y / hh, 0, 1) : 1 + 4 * clamp((y - hh) / (story.offsetHeight - H), 0, 1);
  };
  let cur = -1, last = 0, raf = 0, seen = true, slow = 0, frames = 0, shown = false;
  const active = () => seen && root.dataset.motion === "on" && !document.hidden;
  function frame(ms) {
    raf = 0;
    if (!active()) return;
    const dt = Math.min((ms - last) / 1000, 0.1);
    const gap = ms - last;
    last = ms;
    const t = wanted();
    cur = cur < 0 ? t : lerp(cur, t, 1 - Math.exp(-dt * 7));
    px = lerp(px, mx, 0.06); py = lerp(py, my, 0.06);
    pose(cur, ms / 1000);
    renderer.render(scene, camera);
    // جهاز بطيء: نقلل الدقة أول، وإذا بقى بطيء نرجع للنسخة الخفيفة
    if (!force && shown && gap < 1000) {
      frames++;
      slow = lerp(slow, gap, 0.08);
      if (frames > 45 && slow > 34) {
        if (ratio > 1) { ratio = Math.max(1, ratio * 0.7); resize(); } else if (slow > 55) return stop();
        frames = 0;
      }
    }
    raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && active()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  function stop() {
    root.dataset.d3 = "off";
    seen = false;
    io.disconnect(); ro.disconnect(); mo.disconnect();
    renderer.dispose();
  }
  const show = () => { shown = true; root.dataset.d3 = root.dataset.motion === "on" ? "on" : "off"; };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); });
  const ro = new ResizeObserver(() => { resize(); wake(); });
  const mo = new MutationObserver(() => { if (shown) root.dataset.d3 = root.dataset.motion === "on" ? "on" : "off"; cur = -1; wake(); });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stop(); });
  resize();
  pose(wanted(), 0);
  await renderer.compileAsync(scene, camera);
  io.observe(film); ro.observe(canvas);
  mo.observe(root, { attributes: true, attributeFilter: ["data-motion"] });
  document.addEventListener("visibilitychange", wake);
  wake();
  // ننتظر رسم اللوجو يكمل، وبعدها ندخل الـ 3D بمكانه
  setTimeout(show, Math.max(0, 2500 - performance.now()));
}

start().catch(() => { root.dataset.d3 = "off"; });
