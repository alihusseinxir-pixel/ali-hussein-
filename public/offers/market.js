// منصة العروض: القوائم والمطابقة. نفس الملف للسيرفر والصفحات.
export const INTERESTS = ["ليزر", "عناية بالبشرة", "بوتوكس وفيلر", "شعر", "أسنان", "جلدية"];
export const AREAS = ["المنصور", "الكرادة", "الجادرية", "زيونة", "الأعظمية", "الكاظمية", "الحارثية", "اليرموك", "العامرية", "السيدية", "الدورة", "البياع", "شارع فلسطين", "بغداد الجديدة", "مدينة الصدر", "بغداد، منطقة ثانية", "البصرة", "أربيل", "نينوى", "النجف", "كربلاء", "بابل", "كركوك", "السليمانية", "دهوك", "الأنبار", "ديالى", "صلاح الدين", "واسط", "ميسان", "ذي قار", "المثنى", "القادسية"];
/** الإعلان يوصل بس للي مهتم بنفس الموضوع وبنفس المنطقة. بدون مناطق = الكل */
export const matches = (ad, m) => m.interests.includes(ad.interest) && (!ad.areas?.length || ad.areas.includes(m.area));
export const phoneOk = (p) => /^07\d{9}$/.test(String(p || "").replace(/[\s-]/g, "").replace(/^(\+|00)?964/, "0"));
export const cleanPhone = (p) => String(p || "").replace(/[\s-]/g, "").replace(/^(\+|00)?964/, "0");
export const isLive = (ad, now = Date.now()) => ad.status === "live" && Date.parse(ad.until) > now;

// ---------- بيانات وهمية لصفحات التجربة ----------
const days = (n) => new Date(Date.now() + n * 864e5).toISOString();
export const sampleAds = () => [
  { id: "s1", clinic: "عيادة رونق الياسمين", place: "المنصور", interest: "ليزر", title: "أول جلسة ليزر للإبط", text: "جلسة وحدة لكل شخص، بموعد مسبق.", price: 10000, areas: [], status: "live", until: days(12), mine: true, views: 184, sample: true },
  { id: "s2", clinic: "عيادة رونق الياسمين", place: "المنصور", interest: "عناية بالبشرة", title: "هايدرافيشل ويا استشارة", text: "الاستشارة عند الطبيب ضمن السعر.", price: 65000, areas: ["المنصور", "اليرموك", "الحارثية"], status: "live", until: days(6), mine: true, views: 97, sample: true },
  { id: "s3", clinic: "مركز تجريبي للأسنان", place: "الكرادة", interest: "أسنان", title: "فحص وتنظيف أسنان", text: "ياخذ حوالي نص ساعة.", price: 35000, areas: [], status: "live", until: days(20), sample: true },
  { id: "s4", clinic: "مركز تجريبي للشعر", place: "زيونة", interest: "شعر", title: "كشف تساقط الشعر", text: "كشف عند طبيب الجلدية.", price: 20000, areas: [], status: "live", until: days(9), sample: true },
  { id: "s5", clinic: "مركز تجريبي للشعر", place: "زيونة", interest: "ليزر", title: "ليزر الساقين", text: "الحجز بأيام الأحد والاثنين.", price: 50000, areas: [], status: "pending", until: days(25), sample: true },
];
const NAMES = ["سارة", "مريم", "زينب", "نور", "رقية", "حسين", "دعاء", "آية", "مصطفى", "هبة", "شهد", "علي", "رنا", "تبارك", "يوسف", "ضحى"];
export function sampleMembers() {
  let x = 41;
  const r = (n) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), Math.floor((x / 2 ** 32) * n));
  return Array.from({ length: 640 }, (_, i) => ({ id: `m${i}`, name: NAMES[r(NAMES.length)], phone: `0770 000 ${String(1000 + i)}`, area: AREAS[r(4) ? r(15) : r(AREAS.length)], interests: INTERESTS.filter(() => r(5) < 2).concat(INTERESTS[r(6)]).filter((v, j, a) => a.indexOf(v) === j), at: days(-r(300) / 10) })).sort((a, b) => b.at.localeCompare(a.at));
}
export const sampleLeads = () => [{ id: "l1", adId: "s1", name: "نورهان سعد", phone: "0770 000 0301", at: days(-0.1), sample: true }, { id: "l2", adId: "s2", name: "عمر فلاح", phone: "0770 000 0302", at: days(-0.6), sample: true }, { id: "l3", adId: "s1", name: "رغد ياسين", phone: "0770 000 0303", at: days(-1.2), done: true, sample: true }];
// التجربة كلها بمتصفح الزائر: الإعلان من اللوحة يظهر بصفحة الناس، والطلب يرجع للوحة
export const demo = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(`try_market_${k}`)) || []; } catch { return []; } },
  set: (k, v) => { try { localStorage.setItem(`try_market_${k}`, JSON.stringify(v)); } catch {} },
  merge: (k, sample) => { const own = demo.get(k), ids = new Set(own.map((x) => x.id)); return [...own, ...sample.filter((x) => !ids.has(x.id))]; },
  put: (k, item) => demo.set(k, [item, ...demo.get(k).filter((x) => x.id !== item.id)]),
};
