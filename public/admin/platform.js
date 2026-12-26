// شاشات المنصة: التعليقات، النشر، المنتجات، الحجز، الربط، وحسابات أصحاب المحلات.
// يتحمل قبل app.js ويستخدم دواله ($, esc, api, tenant...) وقت التشغيل.
(() => {
  const el = (s) => document.querySelector(s);
  const PLAT = { instagram: "انستغرام", facebook: "فيسبوك", tiktok: "تيك توك", snapchat: "سناب شات" };
  const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const COMMENT_STATUS = { new: "جديد", pending: "ينتظرك", sending: "جاي ينرسل", replied: "انرد عليه", ignored: "متروك", failed: "ما انرسل" };
  const POST_STATUS = { sending: "جاي ينرسل", scheduled: "مجدول", publishing: "جاي ينشر", published: "منشور", partial: "نزل ببعض المنصات", failed: "ما نزل", manual: "ينتظر نشرك", cancelled: "ملغي" };
  const LEG = { pending: "بالانتظار", processing: "جاي يتجهز", uploading: "جاي يرتفع", published: "✓ نزل", failed: "ما نزل", cancelled: "ملغي", manual: "انشره يدوي", done: "✓ نشرته" };
  let me = { scope: null, social: false };
  let filledFor = null;

  const say = (sel, text, ok = true) => {
    const x = el(sel);
    x.textContent = text;
    x.classList.toggle("error", !ok);
    if (ok) setTimeout(() => x.textContent === text && (x.textContent = ""), 3500);
  };
  /** يشغل طلب من زر: يقفل الزر ويعرض الخطأ مكانه */
  async function act(btn, state, fn) {
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (e) {
      say(state, e.message, false);
    } finally {
      if (btn) btn.disabled = false;
    }
  }
  const keepTenant = (t) => (tenants = tenants.map((x) => (x.id === t.id ? { ...x, ...t } : x)));
  const safeUrl = (u) => (/^https:\/\//.test(u || "") ? esc(u) : "");

  window.platformInit = async () => {
    const [m, templates] = await Promise.all([api("/me"), api("/templates")]);
    me = m;
    document.body.classList.toggle("owner", Boolean(me.scope));
    const options = templates.map((t) => `<option value="${t.id}">${esc(t.label)}</option>`).join("");
    el("#ntType").innerHTML = options;
    el("#profileForm").type.innerHTML = options;
    el("#profileForm").type.disabled = Boolean(me.scope);
    const off = me.scope ? "هاي الخدمة بعدها ما مفعلة لمحلك. تواصل ويه مزود النظام." : "حتى تشتغل لازم مفتاح ZERNIO_API_KEY بإعدادات السيرفر.";
    for (const s of ["#publishOff", "#socialOff"]) {
      el(s).textContent = off;
      el(s).hidden = me.social;
    }
  };

  // ---------- مشروع جديد ----------
  window.askNewTenant = () =>
    new Promise((resolve) => {
      const d = el("#newTenant");
      el("#ntName").value = "";
      d.returnValue = "cancel";
      d.onclose = async () => {
        const name = el("#ntName").value.trim();
        if (d.returnValue !== "ok" || !name) return resolve(null);
        try {
          resolve((await api("/tenants", { method: "POST", body: { name, type: el("#ntType").value } })).id);
        } catch (e) {
          alert(e.message);
          resolve(null);
        }
      };
      d.showModal();
    });

  // ---------- تعبئة الشاشات من بيانات المحل ----------
  window.platformFill = (t) => {
    const changed = filledFor !== t.id;
    filledFor = t.id;
    el("#commentMode").value = t.commentMode || "auto";
    if (changed) {
      renderProducts(t.products || []);
      fillBooking(t);
      renderPlatforms(t);
      lastComments = lastPosts = "";
      el("#commentsList").innerHTML = el("#postsList").innerHTML = "";
    }
    renderAccounts(t);
    el("#loginForm").username.value = t.login?.username || "";
    el("#loginForm").password.value = "";
    el("#loginRemove").hidden = !t.login;
    loadSetup();
  };

  async function loadSetup() {
    const list = await api(`/tenants/${tenantId}/setup`).catch(() => []);
    const left = list.filter((x) => !x.ok).length;
    el("#setupBox").innerHTML = `<strong>${left ? `باقي ${left} خطوات حتى يصير المحل جاهز` : "✓ المحل جاهز للتشغيل"}</strong>
      <ul>${list.map((x) => `<li class="${x.ok ? "ok" : ""}">${x.ok ? "✓" : "○"} ${esc(x.label)}</li>`).join("")}</ul>`;
  }

  // ---------- المنتجات ----------
  const FIELDS = ["name", "price", "stock", "options", "description"];
  const LABELS = { name: "اسم المنتج", price: "السعر", stock: "الكمية", options: "الخيارات", description: "الوصف" };
  let dirty = false;
  function row(p = {}) {
    const tr = document.createElement("tr");
    tr.dataset.id = p.id || "";
    tr.dataset.stock = p.stock ?? "";
    tr.innerHTML =
      FIELDS.map((f) => `<td><input data-f="${f}" aria-label="${LABELS[f]}" ${f === "price" || f === "stock" ? 'inputmode="numeric" class="num"' : ""} value="${esc(p[f] ?? "")}" ${f === "stock" ? 'placeholder="متوفر دائماً"' : ""} /></td>`).join("") +
      `<td><button type="button" class="ghost small danger" aria-label="حذف المنتج">حذف</button></td>`;
    if (p.stock === 0) tr.classList.add("out");
    tr.querySelector("button").onclick = () => {
      tr.remove();
      dirty = true;
      say("#prodState", "اضغط حفظ حتى يثبت الحذف");
    };
    return tr;
  }
  function renderProducts(list) {
    dirty = false;
    const body = el("#prodTable tbody");
    body.replaceChildren(...list.map(row));
    if (!list.length) body.append(row());
  }
  el("#prodTable").addEventListener("input", () => (dirty = true));
  el("#prodAdd").onclick = () => {
    const tr = row();
    el("#prodTable tbody").append(tr);
    tr.querySelector("input").focus();
  };
  el("#prodSave").onclick = (e) =>
    act(e.target, "#prodState", async () => {
      const products = [...document.querySelectorAll("#prodTable tbody tr")]
        .map((tr) => ({ id: tr.dataset.id, stockWas: tr.dataset.stock, ...Object.fromEntries([...tr.querySelectorAll("[data-f]")].map((i) => [i.dataset.f, i.value])) }))
        .filter((p) => FIELDS.some((f) => p[f].trim()));
      const r = await api(`/tenants/${tenantId}/products`, { method: "PUT", body: { products } });
      keepTenant({ id: tenantId, products: r.products });
      renderProducts(r.products);
      say("#prodState", "✓ انحفظ");
    });
  el("#prodImport").onclick = (e) =>
    act(e.target, "#prodState", async () => {
      if (dirty) throw new Error("احفظ تعديلات الجدول أول");
      const r = await api(`/tenants/${tenantId}/products/import`, { method: "POST", body: { text: el("#prodText").value } });
      el("#prodText").value = "";
      keepTenant({ id: tenantId, products: r.products });
      renderProducts(r.products);
      say("#prodState", `✓ انضاف أو تحدث ${r.imported} منتج`);
    });

  // ---------- الحجز ----------
  el("#bookingDays").innerHTML = DAYS.map(
    (d, i) => `<div class="day"><label class="check"><input type="checkbox" data-day="${i}" /> ${d}</label>
      <input type="time" data-open="${i}" aria-label="${d} من" value="16:00" /><span>لـ</span><input type="time" data-close="${i}" aria-label="${d} لحد" value="21:00" /></div>`
  ).join("");
  function fillBooking(t) {
    const b = t.booking || {}, f = el("#bookingForm");
    f.enabled.checked = Boolean(b.enabled);
    f.slotMinutes.value = b.slotMinutes ?? 30;
    f.capacity.value = b.capacity ?? 1;
    f.leadMinutes.value = b.leadMinutes ?? 60;
    f.remind.checked = Boolean(b.reminders?.enabled);
    f.hoursBefore.value = b.reminders?.hoursBefore ?? 24;
    f.secondHours.value = b.reminders?.secondHours ?? 2;
    f.template.value = b.reminders?.template ?? "appointment_reminder";
    DAYS.forEach((_, i) => {
      const r = b.days?.[i];
      f.querySelector(`[data-day="${i}"]`).checked = Boolean(r);
      if (r) [f.querySelector(`[data-open="${i}"]`).value, f.querySelector(`[data-close="${i}"]`).value] = r;
    });
  }
  el("#bookingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    act(e.submitter, "#bookingState", async () => {
      const days = {};
      DAYS.forEach((_, i) => {
        if (f.querySelector(`[data-day="${i}"]`).checked) days[i] = [f.querySelector(`[data-open="${i}"]`).value, f.querySelector(`[data-close="${i}"]`).value];
      });
      const booking = await api(`/tenants/${tenantId}/booking`, {
        method: "PUT",
        body: { enabled: f.enabled.checked, slotMinutes: f.slotMinutes.value, capacity: f.capacity.value, leadMinutes: f.leadMinutes.value, maxDays: tenant().booking?.maxDays, days, reminders: { enabled: f.remind.checked, hoursBefore: f.hoursBefore.value, secondHours: f.secondHours.value, template: f.template.value } },
      });
      keepTenant({ id: tenantId, booking });
      say("#bookingState", "✓ انحفظ");
    });
  });

  // ---------- الربط ----------
  function renderAccounts(t) {
    const acc = t.social?.accounts || {};
    el("#socialAccounts").innerHTML = Object.entries(PLAT)
      .map(([p, name]) => {
        const a = acc[p];
        const state = a ? (a.ok ? `✓ ${esc(a.username || a.name || "مربوط")}` : "⚠️ انقطع، اربطه من جديد") : p === "snapchat" ? "ينتشر يدوي: النظام يجهزلك الفيديو والنص" : "مو مربوط";
        const btns = p === "snapchat" ? "" : `<button type="button" class="ghost small" data-connect="${p}">${a?.ok ? "إعادة ربط" : "ربط"}</button><button type="button" class="ghost small" data-link="${p}">نسخ رابط الربط</button>`;
        return `<div class="acc"><strong>${name}</strong><span class="${a?.ok ? "good" : "muted"}">${state}</span><span class="acc-btns">${btns}</span></div>`;
      })
      .join("");
    document.querySelectorAll("[data-connect],[data-link]").forEach(
      (b) =>
        (b.onclick = () => {
          // نفتح النافذة قبل الطلب حتى المتصفح ما يمنعها
          const w = b.dataset.connect ? window.open("", "_blank") : null;
          act(b, "#socialState", async () => {
            try {
              const { url } = await api(`/tenants/${tenantId}/connect/${b.dataset.connect || b.dataset.link}`, { method: "POST" });
              if (w) return void (w.location = url);
              await navigator.clipboard.writeText(url);
              say("#socialState", "✓ انتسخ الرابط، دزه لصاحب المحل");
            } catch (e) {
              w?.close();
              throw e;
            }
          });
        })
    );
  }
  el("#syncBtn").onclick = (e) =>
    act(e.target, "#socialState", async () => {
      await api(`/tenants/${tenantId}/accounts/sync`, { method: "POST" });
      await loadTenants();
      renderAccounts(tenant());
      renderPlatforms(tenant());
      say("#socialState", "✓ تحدثت");
    });
  el("#hookBtn").onclick = (e) =>
    act(e.target, "#socialState", async () => {
      await api("/social/webhook", { method: "POST" });
      say("#socialState", "✓ الاستلام مفعل");
    });
  el("#loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    act(e.submitter, "#loginState", async () => {
      const login = await api(`/tenants/${tenantId}/login`, { method: "PUT", body: { username: f.username.value, password: f.password.value } });
      keepTenant({ id: tenantId, login });
      f.password.value = "";
      el("#loginRemove").hidden = false;
      say("#loginState", "✓ انحفظ");
    });
  });
  el("#loginRemove").onclick = (e) =>
    act(e.target, "#loginState", async () => {
      await api(`/tenants/${tenantId}/login`, { method: "PUT", body: { remove: true } });
      keepTenant({ id: tenantId, login: null });
      el("#loginForm").reset();
      el("#loginRemove").hidden = true;
      say("#loginState", "✓ انلغى");
    });
  el("#cloneBtn").onclick = async () => {
    const name = prompt("اسم المشروع الجديد (ينسخ المعلومات والمنتجات والحجز، بدون الزبائن والحسابات):");
    if (!name) return;
    try {
      tenantId = (await api(`/tenants/${tenantId}/clone`, { method: "POST", body: { name } })).id;
      localStorage.setItem("tenantId", tenantId);
      await loadTenants();
      fillProfile();
    } catch (e) {
      alert(e.message);
    }
  };

  // ---------- التعليقات ----------
  let lastComments = "";
  el("#commentMode").onchange = async (e) => {
    await api(`/tenants/${tenantId}`, { method: "PUT", body: { commentMode: e.target.value } }).catch((x) => alert(x.message));
    keepTenant({ id: tenantId, commentMode: e.target.value });
  };
  el("#commentFilter").onchange = () => ((lastComments = ""), loadComments());
  async function loadComments(show = true) {
    const forId = tenantId;
    const all = await api(`/comments?tenantId=${forId}`);
    if (forId !== tenantId) return;
    const waiting = all.filter((c) => ["pending", "failed"].includes(c.status)).length;
    el("#commentsBadge").hidden = !waiting;
    el("#commentsBadge").textContent = waiting;
    const box = el("#commentsList");
    const key = JSON.stringify(all);
    // ما نعيد الرسم والموظف جاي يكتب رد
    if (!show || key === lastComments || (box.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA")) return;
    lastComments = key;
    const f = el("#commentFilter").value;
    const list = all.filter((c) => !f || c.status === f || (f === "pending" && c.status === "failed"));
    box.innerHTML = list.length
      ? list
          .map((c) => {
            const open = ["new", "pending", "failed", "ignored"].includes(c.status);
            const url = safeUrl(c.post?.url);
            return `<div class="card" data-c="${c.id}"><h4><span>${esc(c.author?.name || "زبون")}</span><span><span class="tag">${PLAT[c.platform] || esc(c.platform)}</span> <span class="tag ${["pending", "failed"].includes(c.status) ? "human" : ""}">${COMMENT_STATUS[c.status] || ""}</span></span></h4>
            <div class="sum">${esc(c.text)}</div>
            <div class="muted">${c.post?.caption ? `على: ${esc(c.post.caption.slice(0, 80))} · ` : ""}${fmtTime(c.at)}${url ? ` · <a href="${url}" target="_blank" rel="noopener">فتح المنشور</a>` : ""}</div>
            ${c.reason ? `<div class="muted">⚠️ ${esc(c.reason)}</div>` : ""}
            ${
              open
                ? `<label>الرد العلني<textarea data-pub ${c.publicSent ? "disabled" : ""}>${esc(c.publicReply || "")}</textarea></label>
                  ${c.platform === "tiktok" ? "" : `<label>رسالة خاصة (اختياري)<textarea data-priv>${esc(c.privateMessage || "")}</textarea></label>`}
                  <div class="actions"><button type="button" class="small" data-send>إرسال</button>${c.status === "ignored" ? "" : '<button type="button" class="ghost small" data-ignore>اتركه</button>'}</div>`
                : `${c.publicReply ? `<div class="reply">💬 ${esc(c.publicReply)}</div>` : ""}${c.privateSent ? `<div class="reply">✉️ بالخاص: ${esc(c.privateMessage)}</div>` : ""}`
            }</div>`;
          })
          .join("")
      : '<div class="empty">ماكو تعليقات هنا. بعد ما تربط الحسابات، كل تعليق جديد يظهر بهذا المكان.</div>';
    box.querySelectorAll("[data-c]").forEach((card) => {
      const go = (path, body) => async (e) => {
        e.target.disabled = true;
        e.target.focus();
        try {
          const r = await api(`/comments/${card.dataset.c}/${path}`, { method: "POST", body: body?.() });
          if (r.status === "failed") alert(r.reason);
        } catch (x) {
          alert(x.message);
        }
        lastComments = "";
        loadComments();
      };
      const send = card.querySelector("[data-send]"), ignore = card.querySelector("[data-ignore]");
      if (send) send.onclick = go("send", () => ({ publicReply: card.querySelector("[data-pub]").value, privateMessage: card.querySelector("[data-priv]")?.value || "" }));
      if (ignore) ignore.onclick = go("ignore");
    });
  }

  // ---------- النشر ----------
  let media = null, uploading = null, lastPosts = "";
  const chosen = () => [...document.querySelectorAll("#pubPlatforms input:checked")].map((i) => i.value);
  function renderPlatforms(t) {
    const acc = t.social?.accounts || {};
    el("#pubPlatforms").innerHTML = Object.entries(PLAT)
      .map(([p, n]) => {
        const manual = p === "snapchat" && !acc.snapchat?.ok;
        const ready = acc[p]?.ok || manual;
        return `<label class="plat ${ready ? "" : "off"}"><input type="checkbox" value="${p}" ${ready ? "" : "disabled"} ${acc[p]?.ok ? "checked" : ""} /> ${n}<small>${acc[p]?.ok ? esc(acc[p].username || "مربوط") : manual ? "نجهزه وتنشره انت" : "مو مربوط"}</small></label>`;
      })
      .join("");
    syncForm();
  }
  function syncForm() {
    el("#consentRow").hidden = !chosen().includes("tiktok");
    document.querySelectorAll("#pubCaptions label").forEach((l) => (l.hidden = !chosen().includes(l.dataset.p)));
    el("#pubBtn").textContent = el("#pubWhen").value ? "جدولة النشر" : "انشر هسه";
  }
  el("#pubPlatforms").onchange = el("#pubWhen").oninput = syncForm;
  const pubError = (m) => {
    el("#pubError").textContent = m || "";
    el("#pubError").hidden = !m;
  };
  function probe(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file), video = file.type.startsWith("video");
      const m = document.createElement(video ? "video" : "img");
      const done = () => resolve({ node: m, duration: video && Number.isFinite(m.duration) ? m.duration : 0, width: m.videoWidth || m.naturalWidth || 0, height: m.videoHeight || m.naturalHeight || 0 });
      if (video) {
        m.controls = m.playsInline = true;
        m.onloadedmetadata = done;
      } else m.onload = done;
      m.onerror = done;
      m.src = url;
    });
  }
  function upload(file) {
    return new Promise((resolve, reject) => {
      const x = (uploading = new XMLHttpRequest());
      x.open("POST", "/api/media");
      x.setRequestHeader("Content-Type", file.type);
      x.setRequestHeader("X-Filename", encodeURIComponent(file.name));
      x.upload.onprogress = (e) => (el("#upProgress").value = (e.loaded / e.total) * 100);
      x.onload = () => {
        let d = {};
        try {
          d = JSON.parse(x.responseText);
        } catch {}
        x.status < 300 && d.url ? resolve(d) : reject(new Error(d.error || "ما ارتفع الملف"));
      };
      x.onerror = () => reject(new Error("الاتصال انقطع، ارفع الملف مرة ثانية"));
      x.onabort = () => reject(null);
      x.send(file);
    });
  }
  async function pick(file) {
    if (!file) return;
    pubError("");
    if (!["video/mp4", "video/quicktime", "image/jpeg", "image/png"].includes(file.type)) return pubError("النوع لازم MP4 أو MOV أو JPG أو PNG");
    if (file.size > 500 * 1024 * 1024) return pubError("الملف أكبر من 500MB");
    uploading?.abort();
    media = null;
    const info = await probe(file);
    el("#preview").replaceChildren(info.node);
    el("#preview").hidden = el("#upProgress").hidden = false;
    el("#upProgress").value = 0;
    el("#dropText").textContent = `جاي يرتفع: ${file.name}`;
    try {
      const r = await upload(file);
      media = { url: r.url, type: file.type.startsWith("video") ? "video" : "image", mimeType: file.type, size: file.size, duration: info.duration, width: info.width, height: info.height };
      el("#dropText").textContent = `✓ ارتفع: ${file.name} (اضغط حتى تبدله)`;
    } catch (e) {
      if (!e) return; // انلغى لأن المستخدم اختار ملف ثاني
      el("#dropText").textContent = "ما ارتفع، اختار الملف مرة ثانية";
      pubError(e.message);
    }
    el("#upProgress").hidden = true;
  }
  el("#mediaFile").onchange = (e) => {
    pick(e.target.files[0]);
    e.target.value = "";
  };
  for (const ev of ["dragover", "dragleave", "drop"])
    el("#drop").addEventListener(ev, (e) => {
      e.preventDefault();
      el("#drop").classList.toggle("over", ev === "dragover");
      if (ev === "drop") pick(e.dataTransfer.files[0]);
    });
  el("#aiCaption").onclick = (e) =>
    act(e.target, "#capState", async () => {
      el("#capState").textContent = "جاي يكتب...";
      const captions = await api("/captions", { method: "POST", body: { tenantId, about: el("#pubAbout").value, platforms: chosen() } });
      el("#pubCaptions").innerHTML = Object.entries(captions).map(([p, c]) => `<label data-p="${esc(p)}">نص ${PLAT[p] || esc(p)}<textarea>${esc(c)}</textarea></label>`).join("");
      say("#capState", "✓ جاهز، عدل عليه مثل ما تحب");
    });
  el("#publishForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    pubError("");
    if (!media) return pubError(el("#upProgress").hidden ? "ارفع فيديو أو صورة أولاً" : "انتظر يكمل رفع الملف");
    const btn = el("#pubBtn"), when = el("#pubWhen").value;
    btn.disabled = true;
    try {
      await api("/posts", {
        method: "POST",
        body: {
          tenantId, media, platforms: chosen(), about: el("#pubAbout").value, caption: el("#pubCaption").value,
          captions: Object.fromEntries([...document.querySelectorAll("#pubCaptions label:not([hidden])")].map((l) => [l.dataset.p, l.querySelector("textarea").value.trim()])),
          format: e.target.format.value, consent: el("#pubConsent").checked,
          scheduledFor: when ? new Date(when).toISOString() : null,
        },
      });
      e.target.reset();
      media = null;
      el("#pubCaptions").innerHTML = "";
      el("#preview").hidden = true;
      el("#dropText").textContent = "اختار الفيديو أو الصورة، أو اسحبها هنا";
      renderPlatforms(tenant());
    } catch (x) {
      pubError(x.message);
    }
    btn.disabled = false;
    loadPosts();
  });
  async function loadPosts() {
    const forId = tenantId;
    const list = await api(`/posts?tenantId=${forId}`);
    const key = JSON.stringify(list);
    if (key === lastPosts || forId !== tenantId) return;
    lastPosts = key;
    const box = el("#postsList");
    box.innerHTML = list.length
      ? list
          .map((p) => {
            const manual = p.platforms.find((x) => x.status === "manual");
            const media = safeUrl(p.media?.url);
            return `<div class="card" data-p="${p.id}"><h4><span>${esc((p.about || p.caption || "منشور").slice(0, 60))}</span><span class="tag">${POST_STATUS[p.status] || ""}</span></h4>
            <div class="muted">${p.scheduledFor ? `موعده ${fmtTime(p.scheduledFor)}` : fmtTime(p.createdAt)}</div>
            <ul class="legs">${p.platforms.map((x) => `<li><strong>${PLAT[x.platform]}</strong> ${LEG[x.status] || esc(x.status)}${safeUrl(x.url) ? ` · <a href="${safeUrl(x.url)}" target="_blank" rel="noopener">فتح</a>` : ""}${x.error ? `<div class="error">${esc(x.error)}</div>` : ""}</li>`).join("")}</ul>
            <div class="actions">${manual ? `<a class="btn small" href="${media}" target="_blank" rel="noopener">فتح الملف</a><button type="button" class="ghost small" data-copy="${esc(manual.caption)}">نسخ النص</button><button type="button" class="ghost small" data-act="done">✓ نشرته بسناب</button>` : ""}
            ${p.status === "scheduled" ? '<button type="button" class="ghost small danger" data-act="cancel">إلغاء</button>' : ""}
            ${["publishing", "sending", "partial"].includes(p.status) && p.socialId ? '<button type="button" class="ghost small" data-act="refresh">تحديث الحالة</button>' : ""}</div></div>`;
          })
          .join("")
      : '<div class="empty">ماكو منشورات بعد. ارفع أول فيديو وينزل على كل المنصات المربوطة.</div>';
    box.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => (await navigator.clipboard.writeText(b.dataset.copy), (b.textContent = "✓ انتسخ"))));
    box.querySelectorAll("[data-act]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          await api(`/posts/${b.closest("[data-p]").dataset.p}/${b.dataset.act}`, { method: "POST" }).catch((e) => alert(e.message));
          b.disabled = false;
          loadPosts();
        })
    );
  }

  window.platformRefresh = async (active) => {
    if (!tenantId) return;
    await loadComments(active === "comments");
    if (active === "publish") await loadPosts();
    // الكميات تتغير ويه الطلبات: نحدث الجدول إذا ماكو تعديل مفتوح
    if (active === "products" && !dirty && !el("#prodTable").contains(document.activeElement)) {
      const before = JSON.stringify(tenant()?.products || []);
      await loadTenants();
      const now = tenant()?.products || [];
      if (!dirty && JSON.stringify(now) !== before) renderProducts(now);
    }
  };
})();
