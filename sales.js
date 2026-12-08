// 10 BUNZ admin: 📊 sales report tab. Uses globals from admin.html (call, $, fmtIQD, esc, toast).
// Times are Baghdad local. A "business day" runs 05:00 → 04:59, so orders after midnight count for the night before.
(function () {
  const HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4];
  const bi = h => (h - 5 + 24) % 24; // business-order index of a clock hour
  const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const WD_ORDER = [6, 0, 1, 2, 3, 4, 5]; // Saturday first
  const hl = h => { const p = h < 12 ? 'ص' : 'م'; const x = h % 12 || 12; return x + p; };
  const hRange = h => hl(h) + '–' + hl((h + 1) % 24);
  const iso = d => d.toISOString().slice(0, 10);
  const addD = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const diffD = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const wdOf = s => new Date(s + 'T12:00:00Z').getUTCDay();
  const dShort = s => { const [, m, d] = s.split('-'); return +d + '/' + +m; };
  const k = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n));
  const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;

  const S = window.SALES = { preset: 'all', from: null, to: null, h1: 10, h2: 5, raw: null, key: '' };

  function parse(r) {
    const [ts, total, fee, type, zone, source, status, phone, items] = r;
    const date = ts.slice(0, 10), h = +ts.slice(11, 13);
    const bday = h < 5 ? addD(date, -1) : date;
    return { ts, total: +total || 0, fee: +fee || 0, type, zone, source, status, phone, items: items || [], h, bday, wd: wdOf(bday) };
  }

  function presetRange(p, today, first) {
    if (p === 'today') return [today, today];
    if (p === 'yest') return [addD(today, -1), addD(today, -1)];
    if (p === '7') return [addD(today, -6), today];
    if (p === '30') return [addD(today, -29), today];
    if (p === 'month') return [today.slice(0, 8) + '01', today];
    if (p === 'lastmonth') { const f = addD(today.slice(0, 8) + '01', -1); return [f.slice(0, 8) + '01', f]; }
    return [first || today, today];
  }

  async function load() {
    const fetchFrom = S.from && S.preset !== 'all' ? addD(S.from, -(diffD(S.from, S.to) + 1)) : null; // previous period too, for comparison
    const key = fetchFrom + '|' + S.to;
    if (S.raw && S.key === key) return;
    const r = await call('bunz_admin_sales', { d_from: fetchFrom, d_to: S.to });
    S.first = r.first_day; S.today = r.today; S.raw = (r.orders || []).map(parse); S.key = key;
  }

  function inHours(o) { const a = bi(S.h1), b = S.h2 === 5 ? 24 : bi(S.h2), x = bi(o.h); return x >= a && x < b; }

  // ---------- charts (plain SVG, RTL: first item on the right) ----------
  let TT;
  function tip(e, html) {
    if (!TT) { TT = document.createElement('div'); TT.className = 'ctip'; document.body.appendChild(TT); }
    if (!html) { TT.style.display = 'none'; return; }
    TT.innerHTML = html; TT.style.display = 'block';
    const x = Math.min(e.clientX + 12, innerWidth - TT.offsetWidth - 8), y = e.clientY - TT.offsetHeight - 12;
    TT.style.left = Math.max(8, x) + 'px'; TT.style.top = (y < 8 ? e.clientY + 16 : y) + 'px';
  }
  function bindTips(root) {
    root.querySelectorAll('[data-tip]').forEach(el => {
      el.onmousemove = e => tip(e, el.dataset.tip);
      el.onmouseleave = () => tip(null, '');
      el.onclick = e => { tip(e, el.dataset.tip); setTimeout(() => tip(null, ''), 2500); };
    });
  }
  function bars(data, opt = {}) {
    // data: [{label, value, tip, mark}] ; mark: 'hi' | 'lo'
    const n = data.length, W = 520, H = opt.h || 210, pl = 8, pr = 44, pt = 22, pb = 26;
    const max = Math.max(1, ...data.map(d => d.value));
    const step = (W - pl - pr) / n, bw = Math.max(2, Math.min(38, step - 3));
    const y = v => pt + (H - pt - pb) * (1 - v / max);
    const ticks = [0, .5, 1].map(t => max * t);
    const every = Math.ceil(n / (opt.maxLabels || 10));
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">`;
    ticks.forEach(t => s += `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#e3e7f2"/><text x="${W - pr + 6}" y="${y(t) + 4}" class="ax" text-anchor="start">${k(t)}</text>`);
    data.forEach((d, i) => {
      const cx = W - pr - step * (i + .5), x = cx - bw / 2, top = y(d.value), h = Math.max(0, H - pb - top);
      const fill = d.mark === 'hi' ? '#2c318b' : d.mark === 'lo' ? '#e5484d' : '#7d84d8';
      if (h > 0) s += `<path d="M${x},${H - pb} V${top + Math.min(4, h)} q0,-${Math.min(4, h)} ${Math.min(4, bw / 2)},-${Math.min(4, h)} H${x + bw - Math.min(4, bw / 2)} q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, h)} V${H - pb} Z" fill="${fill}"/>`;
      if (d.mark && d.value > 0) s += `<text x="${cx}" y="${top - 6}" class="vl" text-anchor="middle">${k(d.value)}</text>`;
      if (i % every === 0) s += `<text x="${cx}" y="${H - 8}" class="ax" text-anchor="middle">${esc(d.label)}</text>`;
      s += `<rect x="${cx - step / 2}" y="${pt - 10}" width="${step}" height="${H - pt - pb + 10}" fill="transparent" data-tip="${esc(d.tip)}"/>`;
    });
    return s + `<line x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}" stroke="#c9cfe3"/></svg>`;
  }
  function markHiLo(data, onlyOpen) {
    const c = data.filter(d => onlyOpen ? d.open : true);
    if (c.length < 2) return data;
    const hi = c.reduce((a, b) => b.value > a.value ? b : a), lo = c.reduce((a, b) => b.value < a.value ? b : a);
    if (hi.value > 0) hi.mark = 'hi';
    if (lo !== hi) lo.mark = 'lo';
    return data;
  }
  function heat(cells, maxV) {
    // cells[wd][hourIdx] = {n, v}
    let s = '<div class="heat"><table><tr><th></th>' + HOURS.filter(h => inHours({ h })).map(h => `<th>${hl(h)}</th>`).join('') + '</tr>';
    WD_ORDER.forEach(w => {
      s += `<tr><th>${WD[w]}</th>` + HOURS.filter(h => inHours({ h })).map(h => {
        const c = cells[w][h], a = c.n ? .12 + .88 * c.n / maxV : 0;
        return `<td data-tip="${esc(WD[w] + ' · ' + hRange(h) + '<br><b>' + c.n + ' طلب</b> · ' + fmtIQD(c.v))}" style="background:${c.n ? `rgba(44,49,139,${a.toFixed(2)})` : '#f4f6fb'};color:${a > .55 ? '#fff' : '#2c318b'}">${c.n || ''}</td>`;
      }).join('') + '</tr>';
    });
    return s + '</table></div>';
  }

  // ---------- page ----------
  window.salesTab = async function () {
    const v = $('view');
    if (!S.raw) v.innerHTML = '<div class="card muted">... جاري تحميل المبيعات</div>';
    if (!S.today) { const r = await call('bunz_admin_sales', { d_from: '2999-01-01', d_to: '2999-01-01' }); S.first = r.first_day; S.today = r.today; }
    if (S.preset !== 'custom') [S.from, S.to] = presetRange(S.preset, S.today, S.first);
    await load();
    draw();
  };

  function draw() {
    const v = $('view');
    const all = S.raw.filter(o => inHours(o));
    const cur = all.filter(o => o.bday >= S.from && o.bday <= S.to);
    const ok = cur.filter(o => o.status !== 'cancelled'), canc = cur.filter(o => o.status === 'cancelled');
    const nDays = diffD(S.from, S.to) + 1;
    const prevFrom = addD(S.from, -nDays), prevTo = addD(S.from, -1);
    const prev = S.preset === 'all' ? null : all.filter(o => o.bday >= prevFrom && o.bday <= prevTo && o.status !== 'cancelled');
    const sum = (l, f = o => o.total) => l.reduce((a, o) => a + f(o), 0);
    const sales = sum(ok), fees = sum(ok, o => o.fee), cnt = ok.length;
    const pSales = prev ? sum(prev) : null;
    const cust = new Set(ok.map(o => o.phone)).size;
    const hoursAll = S.h1 === 10 && S.h2 === 5;
    const label = S.from === S.to ? S.from : S.from + ' ← ' + S.to;

    // per day
    const byDay = {};
    for (let d = S.from; d <= S.to; d = addD(d, 1)) byDay[d] = { v: 0, n: 0 };
    ok.forEach(o => { byDay[o.bday].v += o.total; byDay[o.bday].n++; });
    const days = Object.entries(byDay).map(([d, x]) => ({ label: dShort(d), value: x.v, open: true, tip: `${WD[wdOf(d)]} ${d}<br><b>${fmtIQD(x.v)}</b> · ${x.n} طلب`, d, n: x.n }));
    markHiLo(days, true);
    // per hour
    const byH = {}; HOURS.forEach(h => byH[h] = { v: 0, n: 0 });
    ok.forEach(o => { if (byH[o.h]) { byH[o.h].v += o.total; byH[o.h].n++; } });
    const hrs = HOURS.filter(h => inHours({ h })).map(h => ({ label: hl(h), value: byH[h].v, open: h !== 4, h, n: byH[h].n, tip: `${hRange(h)}<br><b>${fmtIQD(byH[h].v)}</b> · ${byH[h].n} طلب<br>${sales ? Math.round(byH[h].v / sales * 100) : 0}% من المبيعات` }));
    markHiLo(hrs, true);
    // per weekday (average per day of that weekday)
    const wdCount = [0, 0, 0, 0, 0, 0, 0], wdV = [0, 0, 0, 0, 0, 0, 0], wdN = [0, 0, 0, 0, 0, 0, 0];
    Object.keys(byDay).forEach(d => wdCount[wdOf(d)]++);
    ok.forEach(o => { wdV[o.wd] += o.total; wdN[o.wd]++; });
    const wds = WD_ORDER.map(w => ({ label: WD[w], value: wdCount[w] ? wdV[w] / wdCount[w] : 0, open: wdCount[w] > 0, w, tip: `${WD[w]} (${wdCount[w]} مرة بالفترة)<br>المعدل: <b>${fmtIQD(wdCount[w] ? wdV[w] / wdCount[w] : 0)}</b><br>${wdCount[w] ? (wdN[w] / wdCount[w]).toFixed(1) : 0} طلب باليوم` }));
    markHiLo(wds, true);
    // heatmap
    const cells = {}; WD_ORDER.forEach(w => { cells[w] = {}; HOURS.forEach(h => cells[w][h] = { n: 0, v: 0 }); });
    ok.forEach(o => { if (cells[o.wd][o.h]) { cells[o.wd][o.h].n++; cells[o.wd][o.h].v += o.total; } });
    const maxCell = Math.max(1, ...WD_ORDER.flatMap(w => HOURS.map(h => cells[w][h].n)));
    // items / zones / sources
    const items = {}; ok.forEach(o => o.items.forEach(([n, q, t]) => { items[n] = items[n] || { q: 0, v: 0 }; items[n].q += q; items[n].v += t; }));
    const topItems = Object.entries(items).sort((a, b) => b[1].q - a[1].q);
    const zones = {}; ok.forEach(o => { const z = o.type === 'pickup' ? '🏃 استلام من المطعم' : (o.zone || 'بدون منطقة'); zones[z] = zones[z] || { n: 0, v: 0 }; zones[z].n++; zones[z].v += o.total; });
    const srcName = c => { if (!c) return 'مباشر (رابط الموقع)'; const x = (D && D.sources || []).find(z => z.code === c); if (x) return x.name; return c.startsWith('other:') ? c.slice(6) : c; };
    const srcs = {}; ok.forEach(o => { const s = srcName(o.source); srcs[s] = srcs[s] || { n: 0, v: 0 }; srcs[s].n++; srcs[s].v += o.total; });

    // insights
    const tips = [];
    const hiH = hrs.find(d => d.mark === 'hi'), loH = hrs.find(d => d.mark === 'lo');
    if (hiH && sales) tips.push(`🔥 أقوى وقت: <b>${hRange(hiH.h)}</b> — ${Math.round(hiH.value / sales * 100)}% من المبيعات (${hiH.n} طلب).`);
    const top3 = [...hrs].sort((a, b) => b.value - a.value).slice(0, 3).filter(d => d.value > 0);
    if (top3.length === 3 && sales) tips.push(`⏰ أفضل 3 ساعات (${top3.map(d => hl(d.h)).join('، ')}) تجيب ${Math.round(sum(top3, d => d.value) / sales * 100)}% من المبيعات.`);
    if (loH) tips.push(`🧊 أضعف وقت: <b>${hRange(loH.h)}</b> (${loH.n} طلب) — مكان مناسب لعرض الساعات الهادئة.`);
    const hiW = wds.find(d => d.mark === 'hi'), loW = wds.find(d => d.mark === 'lo');
    if (hiW && nDays >= 7) tips.push(`📅 أقوى يوم بالأسبوع: <b>${WD[hiW.w]}</b> (معدل ${fmtIQD(hiW.value)})، وأضعف يوم: <b>${WD[loW.w]}</b> (معدل ${fmtIQD(loW.value)}).`);
    const hiD = days.find(d => d.mark === 'hi');
    if (hiD && nDays > 1) tips.push(`🏆 أعلى يوم مبيعات: <b>${WD[wdOf(hiD.d)]} ${hiD.d}</b> بـ ${fmtIQD(hiD.value)} (${hiD.n} طلب).`);
    const zeroDays = days.filter(d => !d.value).length;
    if (zeroDays && nDays > 1) tips.push(`⚠️ ${zeroDays} يوم بدون ولا طلب بهاي الفترة.`);
    if (prev && pSales !== null) { const p = pct(sales, pSales); if (p !== null) tips.push(`${p >= 0 ? '📈' : '📉'} مقارنة بالفترة اللي قبلها (${prevFrom} ← ${prevTo}): ${p >= 0 ? 'زيادة' : 'نقص'} <b>${Math.abs(p)}%</b> (${fmtIQD(pSales)} ← ${fmtIQD(sales)}).`); }

    const chg = (a, b) => { const p = b === null ? null : pct(a, b); return p === null ? '' : `<span class="chg ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`; };
    const opt = (h, sel) => `<option value="${h}"${h === sel ? ' selected' : ''}>${hl(h)}</option>`;
    const PR = [['today', 'اليوم'], ['yest', 'أمس'], ['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوم'], ['month', 'هذا الشهر'], ['lastmonth', 'الشهر الماضي'], ['all', 'من البداية']];
    const tbl = (rows, head) => `<table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table>`;

    v.innerHTML = `
      <div class="card">
        <div class="chips">${PR.map(([k2, t]) => `<button class="chip${S.preset === k2 ? ' on' : ''}" data-p="${k2}">${t}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px">
          <label style="margin:0">من يوم</label><input type="date" class="i" id="sfrom" value="${S.from}" min="${S.first || ''}" max="${S.today}" style="width:auto">
          <label style="margin:0">إلى يوم</label><input type="date" class="i" id="sto" value="${S.to}" min="${S.first || ''}" max="${S.today}" style="width:auto">
        </div>
        <div class="row" style="margin-top:8px">
          <label style="margin:0">من ساعة</label><select class="i" id="sh1" style="width:auto">${HOURS.map(h => opt(h, S.h1)).join('')}</select>
          <label style="margin:0">إلى ساعة</label><select class="i" id="sh2" style="width:auto">${HOURS.slice(1).concat(5).map(h => opt(h, S.h2)).join('')}</select>
          ${hoursAll ? '' : '<button class="btn s" id="shall">كل الأوقات</button>'}
          <button class="btn s" id="scsv">📊 تنزيل Excel</button>
        </div>
        <div class="muted" style="margin-top:6px">الفترة: <b>${label}</b> (${nDays} يوم)${hoursAll ? '' : ` · الوقت: <b>${hl(S.h1)} ← ${hl(S.h2)}</b>`} · طلبات بعد نص الليل تنحسب على اليوم اللي قبله. الطلبات الملغية ما تنحسب.</div>
      </div>
      <div class="stats">
        <div class="stat"><small>المبيعات</small><div>${fmtIQD(sales)}</div>${chg(sales, pSales)}</div>
        <div class="stat"><small>عدد الطلبات</small><div>${cnt}</div>${prev ? chg(cnt, prev.length) : ''}</div>
        <div class="stat"><small>معدل الطلب</small><div>${fmtIQD(cnt ? sales / cnt : 0)}</div></div>
        <div class="stat"><small>معدل المبيعات باليوم</small><div>${fmtIQD(sales / nDays)}</div></div>
        <div class="stat"><small>بدون أجور التوصيل</small><div>${fmtIQD(sales - fees)}</div><span class="muted">توصيل: ${fmtIQD(fees)}</span></div>
        <div class="stat"><small>زبائن مختلفين</small><div>${cust}</div></div>
        <div class="stat"><small>ملغية</small><div>${canc.length}</div><span class="muted">${fmtIQD(sum(canc))}</span></div>
      </div>
      ${tips.length ? `<div class="card"><h2>💡 شنو تكول الأرقام</h2>${tips.map(t => `<div class="ins">${t}</div>`).join('')}</div>` : ''}
      ${cnt ? `
      <div class="card"><h2>📆 المبيعات يوم بيوم</h2><div class="muted">الأزرق الغامق = أعلى يوم · الأحمر = أقل يوم. اضغط على أي عمود حتى تشوف التفاصيل.</div>${bars(days, { maxLabels: 8 })}</div>
      <div class="card"><h2>⏰ المبيعات حسب الساعة</h2><div class="muted">مجموع مبيعات كل ساعة خلال الفترة.</div>${bars(hrs)}</div>
      <div class="card"><h2>🗓️ معدل المبيعات حسب يوم الأسبوع</h2><div class="muted">معدل اليوم الواحد (مو المجموع)، حتى تكون المقارنة عادلة.</div>${bars(wds, { h: 190 })}</div>
      <div class="card"><h2>🔥 خريطة الزحمة (يوم × ساعة)</h2><div class="muted">الرقم = عدد الطلبات. كلما يغمق اللون الطلبات أكثر.</div>${heat(cells, maxCell)}</div>
      <div class="grid2">
        <div class="card"><h2>🍔 الأكثر مبيعاً</h2><div style="max-height:360px;overflow:auto">${tbl(topItems.map(([n, x], i) => `<tr><td>${i + 1}. ${esc(n)}</td><td><b>${x.q}</b></td><td>${fmtIQD(x.v)}</td></tr>`), ['الأيتم', 'العدد', 'المبلغ'])}</div></div>
        <div class="card"><h2>📍 المناطق</h2><div style="max-height:360px;overflow:auto">${tbl(Object.entries(zones).sort((a, b) => b[1].v - a[1].v).map(([z, x]) => `<tr><td>${esc(z)}</td><td><b>${x.n}</b></td><td>${fmtIQD(x.v)}</td></tr>`), ['المنطقة', 'طلبات', 'مبيعات'])}</div></div>
      </div>
      <div class="card"><h2>📣 منين إجت الطلبات</h2>${tbl(Object.entries(srcs).sort((a, b) => b[1].v - a[1].v).map(([z, x]) => `<tr><td>${esc(z)}</td><td><b>${x.n}</b></td><td>${fmtIQD(x.v)}</td><td>${Math.round(x.v / sales * 100)}%</td></tr>`), ['المصدر', 'طلبات', 'مبيعات', 'النسبة'])}</div>
      ` : '<div class="card muted">ماكو طلبات بهاي الفترة أو بهذا الوقت.</div>'}`;

    bindTips(v);
    v.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { S.preset = b.dataset.p; salesTab(); });
    const setDates = () => { let a = $('sfrom').value, b = $('sto').value; if (!a || !b) return; if (a > b) [a, b] = [b, a]; S.preset = 'custom'; S.from = a; S.to = b; salesTab(); };
    $('sfrom').onchange = setDates; $('sto').onchange = setDates;
    const setH = () => { let a = +$('sh1').value, b = +$('sh2').value; if ((b === 5 ? 24 : bi(b)) <= bi(a)) { toast('ساعة النهاية لازم تكون بعد البداية'); return draw(); } S.h1 = a; S.h2 = b; draw(); };
    $('sh1').onchange = setH; $('sh2').onchange = setH;
    if ($('shall')) $('shall').onclick = () => { S.h1 = 10; S.h2 = 5; draw(); };
    $('scsv').onclick = () => {
      const rows = [['التاريخ والوقت', 'يوم العمل', 'اليوم', 'المبلغ', 'التوصيل', 'النوع', 'المنطقة', 'المصدر', 'الحالة', 'الرقم', 'الأيتمات']].concat(cur.map(o => [o.ts.replace('T', ' '), o.bday, WD[o.wd], o.total, o.fee, o.type === 'pickup' ? 'استلام' : 'توصيل', o.zone || '', srcName(o.source), o.status === 'cancelled' ? 'ملغي' : 'تم', o.phone, o.items.map(([n, q]) => q + '× ' + n).join(' + ')]));
      const csv = '﻿' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `10bunz-sales-${S.from}_${S.to}.csv`; a.click();
    };
  }
})();
