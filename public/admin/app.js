// لوحة التحكم — JavaScript بسيط بدون أي مكتبات
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtTime = (iso) => new Date(iso).toLocaleString("ar-IQ", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });

const KNOWLEDGE_FIELDS = [
  ["description", "نبذة عن المحل", "مطعم أكلات عراقية بالكرادة..."],
  ["hours", "أوقات الدوام", "يومياً من 12 الظهر لـ 12 بالليل"],
  ["location", "الموقع والعنوان", "المنطقة، أقرب نقطة دالة، رابط اللوكيشن"],
  ["contact", "أرقام التواصل", ""],
  ["delivery", "التوصيل (المناطق والأسعار والوقت)", ""],
  ["menu", "المنيو / الخدمات والأسعار", "كل صنف بسطر: الاسم: السعر"],
  ["bestsellers", "الأكثر طلباً (النظام يرشحها بثقة)", "1. تكة لحم: أكثر شي ينطلب..."],
  ["upsell", "اقتراحات مكملة (شنو يقترح ويه شنو)", "ويه المشويات: حمص + لبن\nإذا 3 أشخاص أو أكثر: عرض العائلة"],
  ["offers", "العروض الحالية", ""],
  ["faq", "أسئلة متكررة وأجوبتها", "س: ...\nج: ..."],
  ["policies", "السياسات (الدفع، الإلغاء، الاسترجاع)", ""],
  ["extra", "ملاحظات إضافية للنظام", "مثلاً: لا تعطي خصومات، الدكتور ما يداوم الثلاثاء..."],
  ["examples", "أمثلة على ردودكم (حتى يقلد أسلوبكم)", "زبون: ...\nاحنا: ..."],
];
const CHANNEL_NAMES = { whatsapp: "واتساب", messenger: "ماسنجر", instagram: "انستغرام", tiktok: "تيك توك", website: "الموقع", demo: "عرض", simulator: "تجربة" };
const ORDER_KINDS = { order: "طلب", appointment: "موعد", reservation: "حجز", other: "طلب" };
const STAGES = { browsing: "يستفسر", quoted: "شاف السعر", ordered: "طلب ✓", handoff: "عند موظف" };
const ORDER_STATUS = { new: "جديد", confirmed: "مؤكد", done: "منتهي", cancelled: "ملغي" };
const VISIT_STATUS = { new: "جديد", confirmed: "محجوز", done: "حضر", no_show: "ما حضر", cancelled: "ملغي" };
const ATTENDANCE = { asked: "⏳ انسأل وما جاوب", confirmed: "✅ أكد حضوره", declined: "❌ اعتذر", needs_call: "📞 يحتاج اتصال" };
const statusesOf = (o) => (o.kind === "appointment" ? VISIT_STATUS : ORDER_STATUS);

let tenants = [];
let tenantId = localStorage.getItem("tenantId");
let openConvId = null;
let simCustomer = "sim-" + Math.random().toString(36).slice(2, 8);

async function api(path, opts = {}) {
  const res = await fetch("/api" + path, {
    ...opts,
    headers: { "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const tenant = () => tenants.find((t) => t.id === tenantId);

// ---------- التبويبات ----------
document.querySelectorAll("#tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
    refresh();
  })
);

// ---------- الحالة ----------
async function loadStatus() {
  const s = await api("/status");
  window.socialOn = s.social;
  const pill = (ok, on, off) => `<span class="pill ${ok ? "" : "off"}">${ok ? on : off}</span>`;
  $("#statusBar").innerHTML =
    pill(s.ai, "🧠 الذكاء الاصطناعي شغال", "⚠️ وضع تجريبي (ماكو مفتاح Claude)") +
    pill(s.whatsapp, "واتساب مربوط", "واتساب مو مربوط") +
    pill(s.social, "السوشيال مفعل", "السوشيال مو مفعل") +
    (s.telegram ? pill(true, "إشعارات تلغرام", "") : "");
}

// ---------- المحلات ----------
async function loadTenants() {
  tenants = await api("/tenants");
  if (!tenant()) tenantId = tenants[0]?.id || null;
  $("#tenantSelect").innerHTML = tenants.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("");
  if (tenantId) $("#tenantSelect").value = tenantId;
}
$("#tenantSelect").addEventListener("change", (e) => {
  tenantId = e.target.value;
  localStorage.setItem("tenantId", tenantId);
  openConvId = null;
  fillProfile();
  refresh();
});
$("#newTenantBtn").addEventListener("click", async () => {
  const created = await window.askNewTenant();
  if (!created) return;
  tenantId = created;
  localStorage.setItem("tenantId", tenantId);
  await loadTenants();
  fillProfile();
  document.querySelector('[data-tab="profile"]').click();
});

// ---------- معلومات المحل ----------
$("#knowledgeFields").innerHTML = KNOWLEDGE_FIELDS.map(
  ([k, label, ph]) => `<label>${label}<textarea name="k_${k}" placeholder="${esc(ph)}"></textarea></label>`
).join("");

function fillProfile() {
  const t = tenant();
  if (!t) return;
  const f = $("#profileForm");
  f.name.value = t.name;
  f.type.value = t.type || "other";
  f.botEnabled.checked = t.botEnabled !== false;
  f.followupEnabled.checked = t.followupEnabled !== false;
  for (const [k] of KNOWLEDGE_FIELDS) f["k_" + k].value = t.knowledge?.[k] || "";
  renderLearned(t);
  window.platformFill(t);
  const c = $("#connectForm");
  c.ch_whatsapp.value = t.channels?.whatsapp || "";
  c.ch_messenger.value = t.channels?.messenger || "";
  c.ch_instagram.value = t.channels?.instagram || "";
  c.telegramChatId.value = t.telegramChatId || "";
  c.sec_whatsappToken.value = "";
  c.sec_pageToken.value = "";
  c.sec_whatsappToken.placeholder = c.sec_pageToken.placeholder = t.hasSecrets ? "•••• محفوظ" : "";
}
$("#profileForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const knowledge = Object.fromEntries(KNOWLEDGE_FIELDS.map(([k]) => [k, f["k_" + k].value]));
  await api("/tenants/" + tenantId, { method: "PUT", body: { name: f.name.value, type: f.type.value, botEnabled: f.botEnabled.checked, followupEnabled: f.followupEnabled.checked, knowledge } });
  await loadTenants();
  $("#profileSaved").textContent = "✓ انحفظ";
  setTimeout(() => ($("#profileSaved").textContent = ""), 2500);
});
$("#deleteTenantBtn").addEventListener("click", async () => {
  if (!confirm(`متأكد تريد تحذف «${tenant()?.name}» وكل محادثاته؟`)) return;
  await api("/tenants/" + tenantId, { method: "DELETE" });
  tenantId = null;
  await loadTenants();
  fillProfile();
});
$("#connectForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const c = e.target;
  await api("/tenants/" + tenantId, {
    method: "PUT",
    body: {
      channels: { whatsapp: c.ch_whatsapp.value.trim(), messenger: c.ch_messenger.value.trim(), instagram: c.ch_instagram.value.trim() },
      telegramChatId: c.telegramChatId.value.trim(),
      secrets: { whatsappToken: c.sec_whatsappToken.value.trim(), pageToken: c.sec_pageToken.value.trim() },
    },
  });
  await loadTenants();
  fillProfile();
  $("#connectSaved").textContent = "✓ انحفظ";
  setTimeout(() => ($("#connectSaved").textContent = ""), 2500);
});
$("#webhookUrl").textContent = location.origin + "/webhook";

// ---------- المحادثات ----------
async function loadConversations() {
  if (!tenantId) return;
  const list = await api("/conversations?tenantId=" + tenantId);
  const unread = list.reduce((n, c) => n + (c.unread || 0), 0);
  $("#unreadBadge").hidden = !unread;
  $("#unreadBadge").textContent = unread;
  $("#convList").innerHTML = list.length
    ? list
        .map(
          (c) => `<div class="conv-item ${c.id === openConvId ? "active" : ""}" data-id="${c.id}">
      <div class="top"><span>${esc(c.customerName || c.customerId)}</span>
        <span>${c.mode === "human" ? '<span class="tag human">موظف</span>' : ""} <span class="tag">${CHANNEL_NAMES[c.channel] || c.channel}</span>
        ${c.stage && STAGES[c.stage] ? `<span class="tag">${STAGES[c.stage]}</span>` : ""}
        ${c.unread ? `<span class="badge">${c.unread}</span>` : ""}</span></div>
      <div class="last">${esc(c.lastMessage?.text || "")}</div></div>`
        )
        .join("")
    : '<div class="empty">ماكو محادثات بعد. جرب من تبويب «جرّب كزبون».</div>';
  document.querySelectorAll(".conv-item").forEach((el) => el.addEventListener("click", () => openConversation(el.dataset.id)));
}

function renderMessages(container, messages, { correctable = false, onButton = null } = {}) {
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 60;
  const label = { customer: "الزبون", bot: "🤖 الرد الآلي", staff: "👤 موظف", note: "" };
  container.innerHTML = messages
    .map((m) => {
      const img = m.media?.startsWith("image") ? '<div class="img-tag">🖼️ صورة</div>' : "";
      const text = m.media?.startsWith("image") && m.text === "[صورة]" ? "" : esc(m.text);
      const btns = m.buttons?.length
        ? `<div class="chips">${m.buttons.map((b) => `<button type="button" class="chip" data-btn="${esc(b)}">${esc(b)}</button>`).join("")}</div>`
        : "";
      const fix = m.corrected
        ? `<div class="fixed">✏️ التصحيح: ${esc(m.corrected)}</div>`
        : correctable && m.role === "bot"
          ? `<button type="button" class="link" data-fix="${m.id}">✏️ صحح هذا الرد</button>`
          : "";
      return `<div class="msg ${m.role}">${img}${text}${btns}${fix}<small>${label[m.role]} · ${fmtTime(m.at)}</small></div>`;
    })
    .join("");
  if (onButton) container.querySelectorAll("[data-btn]").forEach((b) => (b.onclick = () => onButton(b.dataset.btn)));
  container.querySelectorAll("[data-fix]").forEach(
    (b) =>
      (b.onclick = async () => {
        const text = prompt("اكتب الرد الصحيح. النظام راح يتعلمه للمرات الجاية (ما ينرسل للزبون):");
        if (!text) return;
        await api(`/conversations/${openConvId}/correct`, { method: "POST", body: { messageId: b.dataset.fix, text } });
        openConversation(openConvId);
        loadTenants();
      })
  );
  if (atBottom) container.scrollTop = container.scrollHeight;
}

async function openConversation(id) {
  openConvId = id;
  const { conversation: c, messages } = await api("/conversations/" + id);
  const human = c.mode === "human";
  $("#convHeader").classList.remove("muted");
  $("#convHeader").innerHTML = `<strong>${esc(c.customerName || c.customerId)}</strong>
    <span class="tag">${CHANNEL_NAMES[c.channel] || c.channel}</span>
    ${human ? `<span class="tag human">موظف ماسك المحادثة</span> <span class="muted">${esc(c.handoffReason || "")}</span>` : '<span class="tag">الرد الآلي شغال</span>'}
    <button class="ghost small" id="modeBtn" style="margin-inline-start:auto">${human ? "🤖 رجّع الرد الآلي" : "👤 استلم المحادثة"}</button>
    ${profileLine(c)}`;
  $("#modeBtn").onclick = async () => {
    await api(`/conversations/${id}/mode`, { method: "POST", body: { mode: human ? "bot" : "human" } });
    openConversation(id);
  };
  renderMessages($("#convMessages"), messages, { correctable: true });
  $("#staffForm").hidden = false;
  loadConversations();
}
$("#staffForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("#staffText").value.trim();
  if (!text || !openConvId) return;
  $("#staffText").value = "";
  try {
    await api(`/conversations/${openConvId}/reply`, { method: "POST", body: { text } });
  } catch (err) {
    alert("ما انرسلت: " + err.message);
  }
  openConversation(openConvId);
});

function profileLine(c) {
  const p = c.profile || {};
  const bits = [
    p.name && `👤 ${esc(p.name)}`,
    p.phone && `📞 ${esc(p.phone)}`,
    p.address && `📍 ${esc(p.address)}`,
    p.preferences && `💡 ${esc(p.preferences)}`,
    p.orderCount && `🧾 ${p.orderCount} طلب (${Number(p.totalSpent || 0).toLocaleString("en-US")} د.ع)`,
    c.cart?.total && c.stage === "quoted" && `🛒 سلة: ${Number(c.cart.total).toLocaleString("en-US")} د.ع`,
  ].filter(Boolean);
  return bits.length ? `<div class="profile-box">${bits.join(" · ")}</div>` : "";
}

function renderLearned(t) {
  const list = t.learned || [];
  $("#learnedList").innerHTML = list.length
    ? list
        .map(
          (e) => `<div class="card"><div><strong>الزبون:</strong> ${esc(e.customer)}</div><div><strong>الرد الصحيح:</strong> ${esc(e.reply)}</div>
        ${e.wrong ? `<div class="muted">بدل: ${esc(e.wrong)}</div>` : ""}<div class="actions"><span class="tag">${e.source === "correction" ? "تصحيح" : "رد موظف"}</span>
        <button type="button" class="ghost small danger" data-del-ex="${e.id}">حذف</button></div></div>`
        )
        .join("")
    : '<div class="empty">بعد ماكو. كل ما موظف يرد أو تصحح رد من المحادثات، يظهر هنا ويتعلمه النظام.</div>';
  document.querySelectorAll("[data-del-ex]").forEach(
    (b) =>
      (b.onclick = async () => {
        await api(`/tenants/${tenantId}/learned/${b.dataset.delEx}`, { method: "DELETE" });
        await loadTenants();
        fillProfile();
      })
  );
}

function renderReport(r) {
  if (!r) return ($("#reportBox").innerHTML = '<div class="empty">ماكو تقرير بعد. التقرير يوصل كل يوم الساعة 9 بالليل، أو اضغط الزر.</div>');
  const list = (title, items) => (items?.length ? `<h4>${title}</h4><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  $("#reportBox").innerHTML = `<div class="card">
    <div class="muted">${fmtTime(r.at)} · آخر ${r.hours} ساعة ${r.score ? `· التقييم ${r.score}/10` : ""}</div>
    <p>${esc(r.summary)}</p>
    ${list("✅ اللي نجح", r.wins)}
    ${list("❌ زبائن ضاعوا", (r.lost || []).map((l) => `${l.customer}: ${l.reason}${l.fix ? ` ← ${l.fix}` : ""}`))}
    ${list("❓ أسئلة ما عرفنا نجاوبها", r.unanswered)}
    ${list("📝 أضف لمعلومات المحل", r.knowledge_suggestions)}
  </div>`;
}
$("#reportBtn").addEventListener("click", async () => {
  $("#reportBtn").disabled = true;
  $("#reportBtn").textContent = "جاي يحلل المحادثات...";
  try {
    renderReport(await api("/report", { method: "POST", body: { tenantId, includeSimulator: $("#reportSim").checked } }));
    await loadTenants();
  } catch (e) {
    alert(e.message);
  }
  $("#reportBtn").disabled = false;
  $("#reportBtn").textContent = "سوي تقرير هسه";
});

// ---------- الإحصائيات ----------
async function loadStats() {
  if (!tenantId) return;
  const a = await api("/analytics?tenantId=" + tenantId);
  const pct = (x) => Math.round(x * 100) + "%";
  const num = (x) => Number(x).toLocaleString("en-US");
  const cards = [
    ["المحادثات", num(a.conversations), "زبائن تواصلوا"],
    ["الطلبات", num(a.orders), "اللي سجلها النظام"],
    ["نسبة التحويل", pct(a.conversion), "محادثات صارت طلب"],
    ["الإيرادات", num(a.revenue) + " د.ع", "مجموع الطلبات"],
    ["متوسط الطلب", num(a.avgOrder) + " د.ع", ""],
    ["قبول الاقتراحات", pct(a.upsellRate), "طلبات زادت باقتراح من النظام"],
    ["رسائل المتابعة", num(a.followupsSent), `${num(a.followupWins)} منها صارت طلب`],
    ["زبائن راجعين", num(a.returningCustomers), "طلبوا أكثر من مرة"],
    ["تحويل لموظف", num(a.handoffs), ""],
    ["ردود النظام", num(a.botMessages), "رسائل ما احتاجت موظف"],
    ["التعليقات", num(a.comments), `${num(a.commentsReplied)} انرد عليها`],
    ...(tenant()?.booking?.enabled
      ? [
          ["تذكيرات المواعيد", num(a.appointments.reminded), `${num(a.appointments.confirmed)} أكدوا، ${num(a.appointments.cancelledEarly)} اعتذروا قبل الموعد`],
          ["حضروا", num(a.appointments.attended), `${num(a.appointments.noShow)} ما حضروا`],
        ]
      : []),
    ["منشورات نزلت", num(a.postsPublished), ""],
  ];
  renderReport(tenant()?.reports?.[0]);
  $("#statsCards").innerHTML = cards
    .map(([l, v, h]) => `<div class="stat"><div class="l">${l}</div><div class="v">${v}</div>${h ? `<div class="h">${h}</div>` : ""}</div>`)
    .join("");
}

// ---------- الطلبات ----------
async function loadOrders() {
  if (!tenantId) return;
  const orders = await api("/orders?tenantId=" + tenantId);
  $("#ordersList").innerHTML = orders.length
    ? orders
        .map(
          (o) => `<div class="card"><h4><span>${ORDER_KINDS[o.kind] || "طلب"} · ${esc(o.customer_name)}</span><span class="tag">${statusesOf(o)[o.status] || o.status}</span></h4>
      <div class="sum">${esc(o.summary)}</div>${o.total ? `<div><strong>${Number(o.total).toLocaleString("en-US")} د.ع</strong>${o.upsell_accepted ? ' <span class="tag">🔥 قبل اقتراح</span>' : ""}</div>` : ""}
      ${o.phone ? `<div>📞 ${esc(o.phone)}</div>` : ""}${o.address ? `<div>📍 ${esc(o.address)}</div>` : ""}${o.when ? `<div>🕒 ${esc(o.when)}</div>` : ""}${ATTENDANCE[o.attendance] ? `<div>${ATTENDANCE[o.attendance]}</div>` : ""}${o.notes ? `<div>📝 ${esc(o.notes)}</div>` : ""}
      <div class="muted">${CHANNEL_NAMES[o.channel] || o.channel} · ${fmtTime(o.createdAt)}</div>
      <div class="actions">${Object.entries(statusesOf(o))
        .filter(([k]) => k !== o.status)
        .map(([k, v]) => `<button class="ghost small" data-order="${o.id}" data-status="${k}">${v}</button>`)
        .join("")}</div></div>`
        )
        .join("")
    : '<div class="empty">ماكو طلبات بعد.</div>';
  document.querySelectorAll("[data-order]").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        await api("/orders/" + b.dataset.order, { method: "PUT", body: { status: b.dataset.status } });
      } catch (e) {
        alert(e.message);
      }
      loadOrders();
    })
  );
}

// ---------- المحاكي ----------
const simLog = [];
function renderSim(typing) {
  renderMessages($("#simMessages"), simLog, { onButton: (b) => sendSim(b) });
  if (typing) $("#simMessages").insertAdjacentHTML("beforeend", '<div class="typing">جاي يكتب...</div>');
  $("#simMessages").scrollTop = $("#simMessages").scrollHeight;
}
$("#simForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#simText").value.trim();
  $("#simText").value = "";
  if (text) sendSim(text);
});
$("#simImage").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (file.size > 4.5 * 1024 * 1024) return alert("الصورة كبيرة، لازم أقل من 4.5MB");
  const base64 = await new Promise((r) => {
    const fr = new FileReader();
    fr.onload = () => r(String(fr.result).split(",")[1]);
    fr.readAsDataURL(file);
  });
  sendSim($("#simText").value.trim(), { base64, mediaType: file.type });
  $("#simText").value = "";
});
async function sendSim(text, image) {
  if (!tenantId) return;
  simLog.push({ role: "customer", text: text || "[صورة]", media: image ? "image" : null, at: new Date().toISOString() });
  renderSim(true);
  try {
    const r = await api("/simulate", { method: "POST", body: { tenantId, customerId: simCustomer, text, image } });
    if (r.reply) simLog.push({ role: "bot", text: r.reply, buttons: r.buttons, at: new Date().toISOString() });
    for (const a of r.actions || [])
      if (a.type === "order" || a.type === "handoff")
        simLog.push({ role: "note", text: a.type === "order" ? `🧾 انسجل طلب: ${a.order.summary}` : `🔔 تحويل لموظف: ${a.reason}`, at: new Date().toISOString() });
  } catch (err) {
    simLog.push({ role: "note", text: "⚠️ " + err.message, at: new Date().toISOString() });
  }
  renderSim(false);
}
$("#simReset").addEventListener("click", () => {
  simCustomer = "sim-" + Math.random().toString(36).slice(2, 8);
  simLog.length = 0;
  renderSim(false);
});

// ---------- تحديث دوري ----------
async function refresh() {
  try {
    const active = document.querySelector("#tabs button.active").dataset.tab;
    if (active === "inbox") {
      await loadConversations();
      if (openConvId) {
        const { messages } = await api("/conversations/" + openConvId);
        renderMessages($("#convMessages"), messages, { correctable: true });
      }
    } else {
      await loadConversations(); // حتى يتحدث عداد غير المقروء
      if (active === "orders") await loadOrders();
      if (active === "stats") await loadStats();
      await window.platformRefresh(active);
    }
  } catch (e) {
    console.error(e);
  }
}

(async function init() {
  await window.platformInit();
  await Promise.all([loadStatus(), loadTenants()]);
  fillProfile();
  refresh();
  setInterval(refresh, 4000);
})();
