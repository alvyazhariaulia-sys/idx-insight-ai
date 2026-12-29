/* app.js — UI, routing, chart, dan interaksi dashboard */
(function () {
  const { stocks, byCode, traded, market, sectors, brokers, margin, fmtNum, fmtRp, fmtPct, fmtBig } = M;
  const $ = s => document.querySelector(s);
  const el = (id) => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = n => String(n || '').replace(/\s*Tbk\.?\s*$/i, '');

  // ---------- Tema ----------
  const root = document.documentElement;
  const savedTheme = (() => { try { return localStorage.getItem('idxinsight.theme'); } catch { return null; } })();
  root.dataset.theme = savedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const css = n => getComputedStyle(root).getPropertyValue(n).trim();

  // ---------- Warna ----------
  const hex2rgb = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  const mix = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const divColor = (pct, lim = 5) => { const t = Math.max(-1, Math.min(1, pct / lim)); return t >= 0 ? mix(css('--mid'), css('--up'), t) : mix(css('--mid'), css('--down'), -t); };
  const series = i => css('--series-' + (i + 1));
  const pctClass = v => v > 0 ? 'up' : v < 0 ? 'down' : '';

  // ---------- Chart registry ----------
  const charts = {};
  function base() {
    const t1 = css('--text-primary'), t2 = css('--text-secondary'), g = css('--grid');
    return {
      textStyle: { fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: t2 },
      animationDuration: 500,
      tooltip: { backgroundColor: css('--surface-1'), borderColor: css('--border'), textStyle: { color: t1, fontSize: 12.5 }, extraCssText: 'box-shadow:0 4px 14px rgba(0,0,0,.12);border-radius:8px;' },
      grid: { left: 8, right: 24, top: 28, bottom: 8, containLabel: true },
      _axis: { axisLine: { lineStyle: { color: g } }, axisTick: { show: false }, splitLine: { lineStyle: { color: g } }, axisLabel: { color: t2 } },
    };
  }
  function mk(id, opt, onClick) {
    const dom = el(id); if (!dom) return;
    if (charts[id]) charts[id].dispose();
    const c = echarts.init(dom, null, { renderer: 'canvas' });
    const b = base(); const ax = b._axis; delete b._axis;
    const fixAxis = a => a && (Array.isArray(a) ? a.map(x => ({ ...ax, ...x })) : { ...ax, ...a });
    const o = { ...b, ...opt, tooltip: { ...b.tooltip, ...(opt.tooltip || {}) } };
    if (opt.xAxis) o.xAxis = fixAxis(opt.xAxis);
    if (opt.yAxis) o.yAxis = fixAxis(opt.yAxis);
    [o.xAxis, o.yAxis].forEach(ax2 => (Array.isArray(ax2) ? ax2 : [ax2]).forEach(x => { if (x) x.axisLabel = { ...(ax.axisLabel || {}), ...(x.axisLabel || {}), hideOverlap: true }; }));
    if (opt.legend) o.legend = { textStyle: { color: css('--text-secondary') }, icon: 'roundRect', itemWidth: 12, itemHeight: 10, ...opt.legend };
    if (innerWidth < 640 && o.grid && !Array.isArray(o.grid) && o.series && o.series.some(x => x.label && x.label.show && x.label.position === 'right')) o.grid = { ...o.grid, right: Math.max(o.grid.right || 0, 64) };
    c.setOption(o);
    if (onClick) c.on('click', onClick);
    charts[id] = c;
    return c;
  }
  addEventListener('resize', () => Object.values(charts).forEach(c => c.resize()));
  const barEnd = (horizontal) => ({ borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] });

  // ---------- Tabel generik ----------
  function table(target, cols, rows, opt = {}) {
    const box = typeof target === 'string' ? el(target) : target;
    let sortKey = opt.sortKey, dir = opt.dir || -1;
    const draw = () => {
      let data = rows;
      if (sortKey) { const c = cols.find(x => x.key === sortKey); const f = c.sort || (r => r[c.key]); data = [...rows].sort((a, b) => { const x = f(a), y = f(b); return (typeof x === 'string' ? x.localeCompare(y) : (x ?? -Infinity) - (y ?? -Infinity)) * dir; }); }
      if (opt.limit) data = data.slice(0, opt.limit);
      box.innerHTML = `<table><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''} ${sortKey === c.key ? (dir > 0 ? 'asc' : 'desc') : ''}" ${opt.sortable !== false ? `data-sort="${c.key}"` : ''}>${c.label}</th>`).join('')}</tr></thead><tbody>` +
        data.map((r, i) => `<tr class="${opt.onRow ? 'click' : ''}" data-i="${rows.indexOf(r)}">${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.fmt ? c.fmt(r, i) : esc(r[c.key])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
      if (opt.sortable !== false) box.querySelectorAll('th[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; dir = sortKey === k ? -dir : -1; sortKey = k; draw(); });
      if (opt.onRow) box.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => opt.onRow(rows[+tr.dataset.i]));
    };
    draw();
  }
  const codeCell = s => `<span class="code">${esc(s.kode)}</span> <span class="nm">${esc(short(s.nama))}</span>`;
  const pctCell = v => `<span class="${pctClass(v)}">${fmtPct(v)}</span>`;
  const kpi = (lbl, val, sub = '', cls = '') => `<div class="kpi"><div class="lbl">${lbl}</div><div class="val ${cls}">${val}</div><div class="sub">${sub}</div></div>`;
  const miniStockTable = (id, rows) => table(id, [
    { key: 'kode', label: 'Saham', fmt: codeCell },
    { key: 'close', label: 'Harga', num: true, fmt: s => fmtNum(s.close) },
    { key: 'pct', label: '%', num: true, fmt: s => pctCell(s.pct) },
    { key: 'val', label: 'Nilai', num: true, fmt: s => fmtRp(s.val) },
  ], rows, { sortable: false, onRow: s => openStock(s.kode) });

  // ---------- Halaman ----------
  const TITLES = { overview: 'Ringkasan Pasar', sektor: 'Analisis Sektor', asing: 'Aliran Dana Asing', broker: 'Aktivitas Broker', margin: 'Margin & Short Selling', screener: 'Screener Saham', ailab: 'AI Lab — Machine Learning', tren: 'Tren IHSG & LQ45', statistik: 'Statistik Harian BEI', asisten: 'Asisten AI', tentang: 'Tentang & Referensi' };
  const rendered = new Set();
  const pages = {};

  pages.overview = () => {
    const I = window.Insight;
    renderHero();
    const yahoo = M.source === 'yahoo';
    el('kpis').innerHTML = [
      kpi('Kapitalisasi pasar', fmtRp(market.mcap), `<span class="${pctClass(market.pct)}">${fmtPct(market.pct)}</span> vs hari sebelumnya`),
      kpi('Nilai transaksi', fmtRp(market.val), yahoo ? 'estimasi dari volume × harga' : `Non-reguler ${fmtRp(market.nrVal)}`),
      kpi('Volume', fmtBig(market.vol) + ' lbr', `${fmtNum(market.vol / 100)} lot`),
      yahoo ? kpi('Saham ditransaksikan', fmtNum(market.traded), `dari ${market.count} saham tercatat`)
        : kpi('Frekuensi', fmtNum(market.freq) + '×', `${market.traded} saham ditransaksikan`),
      kpi('Naik / Turun', `<span class="up">${market.up}</span> / <span class="down">${market.down}</span>`, `${market.flat} tetap · ${market.notTraded} tidak aktif`),
      kpi('Net asing (estimasi)', fmtRp(market.fNet), M.flowStale ? `data IDX ${esc(M.flowAsOf)}` : `Partisipasi ±${fmtNum(market.foreignShare, 1)}%`, pctClass(market.fNet)),
    ].join('');

    // --- AI summary + stempel waktu ---
    el('aiSummary').innerHTML = AILocal.md(AILocal.narrative().join('\n\n'));
    el('aiStamp').innerHTML = `<span class="live-dot"></span> diperbarui otomatis ${esc(M.RAW.updatedAt || HIST.updatedAt || '')} · data ${esc(M.asOf)}`;

    // --- Sentimen (gauge + komponen) ---
    const S = I.sentiment, scol = S.score >= 60 ? css('--up') : S.score <= 40 ? css('--down') : css('--series-4');
    el('sentDate').textContent = 'data ' + M.asOf;
    mk('chSent', {
      tooltip: { show: false },
      series: [{ type: 'gauge', startAngle: 200, endAngle: -20, min: 0, max: 100, radius: '100%', center: ['50%', '62%'],
        progress: { show: true, width: 14, roundCap: true, itemStyle: { color: scol } },
        axisLine: { lineStyle: { width: 14, color: [[1, css('--surface-2')]] }, roundCap: true },
        pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
        anchor: { show: false }, title: { offsetCenter: [0, '28%'], color: scol, fontSize: 15, fontWeight: 700 },
        detail: { offsetCenter: [0, '-6%'], formatter: '{value}', color: css('--text-primary'), fontSize: 34, fontWeight: 750 },
        data: [{ value: S.score, name: S.label }] }],
    });
    el('sentComp').innerHTML = S.comp.map(c => `<div class="sc-row" title="${esc(c.note)}"><div class="sc-top"><span>${esc(c.label)}</span><b>${c.score}</b></div>
      <div class="sc-bar"><i style="width:${c.score}%;background:${c.score >= 60 ? css('--up') : c.score <= 40 ? css('--down') : css('--series-4')}"></i></div>
      <div class="sc-sub">${esc(c.desc)}${c.note ? ` · <em>${esc(c.note)}</em>` : ''}</div></div>`).join('');
    const q = I.quality(); el('sentQ').innerHTML = q ? `<b>Cara membacanya:</b> ${esc(q)}` : '';

    // --- Penggerak IHSG ---
    const mv = [...I.movers.down.slice(0, 7).reverse(), ...I.movers.up.slice(0, 7).reverse()];
    mk('chMovers', {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const x = mv[p[0].dataIndex]; return `<b>${x.s.kode}</b> ${esc(short(x.s.nama))}<br>Kontribusi <b>${x.pts > 0 ? '+' : ''}${fmtNum(x.pts, 2)}</b> poin<br>Harga ${fmtPct(x.s.pct)}`; } },
      grid: { left: 8, right: 44, top: 8, bottom: 4, containLabel: true },
      xAxis: { type: 'value', axisLabel: { formatter: v => fmtNum(v, 0) } }, yAxis: { type: 'category', data: mv.map(x => x.s.kode) },
      series: [{ type: 'bar', barMaxWidth: 14, data: mv.map(x => ({ value: +x.pts.toFixed(2), itemStyle: { color: x.pts >= 0 ? css('--up') : css('--down'), borderRadius: x.pts >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
        label: { show: true, position: 'right', color: css('--text-secondary'), fontSize: 11, formatter: p => (p.value > 0 ? '+' : '') + fmtNum(p.value, 1) } }],
    }, p => openStock(mv[p.dataIndex].s.kode));

    // --- Breadth ---
    el('breadthDate').textContent = 'data ' + M.asOf;
    const bd = [['Naik', market.up, css('--up')], ['Tetap', market.flat, css('--mid')], ['Turun', market.down, css('--down')], ['Tidak aktif', market.notTraded, css('--surface-2')]];
    mk('chBreadth', {
      legend: { top: 0, left: 0 }, grid: { left: 8, right: 8, top: 30, bottom: 0, containLabel: true },
      tooltip: { trigger: 'item', formatter: p => `${p.seriesName}: <b>${p.value}</b> saham (${fmtNum(p.value / market.count * 100, 1)}%)` },
      xAxis: { type: 'value', max: market.count, show: false }, yAxis: { type: 'category', data: ['Saham'], show: false },
      series: bd.map(([nm, v, c]) => ({ name: nm, type: 'bar', stack: 'b', data: [v], barWidth: 34, itemStyle: { color: c, borderColor: css('--surface-1'), borderWidth: 2, borderRadius: 4 }, label: { show: v > 40, color: css('--text-primary'), formatter: `${v}` } })),
    });
    const L = I.lq45, adr = market.down ? market.up / market.down : null;
    const bs = (lbl, v, sub, cls = '') => `<div class="bs"><span>${lbl}</span><b class="${cls}">${v}</b><small>${sub}</small></div>`;
    el('breadthStats').innerHTML = [
      bs('Rasio naik/turun', adr == null ? '–' : fmtNum(adr, 2), adr == null ? '' : adr >= 1 ? 'lebih banyak yang naik' : 'lebih banyak yang turun', adr >= 1 ? 'up' : 'down'),
      bs('LQ45 di atas MA20', L.n ? fmtNum(L.above20, 0) + '%' : '–', L.n ? `${L.n} saham` : 'menunggu riwayat', L.above20 >= 50 ? 'up' : 'down'),
      bs('LQ45 di atas MA50', L.n ? fmtNum(L.above50, 0) + '%' : '–', 'tren menengah', L.above50 >= 50 ? 'up' : 'down'),
      bs('Puncak / dasar 52 minggu', L.n ? `<span class="up">${L.newHi}</span> / <span class="down">${L.newLo}</span>` : '–', 'saham LQ45'),
    ].join('');

    drawTreemap();
    const sp = [...sectors].sort((a, b) => a.pct - b.pct);
    mk('chSectorPerf', {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtPct(v) },
      grid: { left: 8, right: 48, top: 8, bottom: 4, containLabel: true },
      xAxis: { type: 'value', axisLabel: { formatter: v => v + '%' } }, yAxis: { type: 'category', data: sp.map(s => s.nama) },
      series: [{ type: 'bar', barMaxWidth: 16, name: 'Perubahan', data: sp.map(s => ({ value: +s.pct.toFixed(2), itemStyle: { color: s.pct >= 0 ? css('--up') : css('--down'), borderRadius: s.pct >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })), label: { show: true, position: 'right', color: css('--text-secondary'), formatter: p => fmtPct(p.value) } }],
    });

    // --- Top movers (tab) ---
    const pool = traded.filter(s => s.prev >= 50 && s.val >= 1e8); // abaikan saham yang terlalu sepi (< Rp100 jt)
    const MV = {
      gain: [() => [...pool].sort((a, b) => b.pct - a.pct), 'pct'],
      lose: [() => [...pool].sort((a, b) => a.pct - b.pct), 'pct'],
      val: [() => [...traded].sort((a, b) => b.val - a.val), 'val'],
      vol: [() => [...traded].sort((a, b) => b.vol - a.vol), 'vol'],
      rng: [() => [...pool].filter(s => s.val > 1e9).sort((a, b) => b.range - a.range), 'range'],
    };
    const drawMovers = t => {
      const [f, k] = MV[t];
      table('tblMovers', [
        { key: 'kode', label: 'Saham', fmt: codeCell },
        { key: 'close', label: 'Harga', num: true, fmt: s => fmtNum(s.close) },
        { key: 'pct', label: '%', num: true, fmt: s => pctCell(s.pct) },
        k === 'vol' ? { key: 'vol', label: 'Volume', num: true, fmt: s => fmtBig(s.vol) }
          : k === 'range' ? { key: 'range', label: 'Rentang', num: true, fmt: s => fmtNum(s.range, 1) + '%' }
            : { key: 'val', label: 'Nilai', num: true, fmt: s => fmtRp(s.val) },
      ], f().slice(0, 10), { sortable: false, onRow: s => openStock(s.kode) });
    };
    el('moverTabs').querySelectorAll('button').forEach(b => b.onclick = () => {
      el('moverTabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawMovers(b.dataset.t);
    });
    drawMovers('gain');
  };

  function drawTreemap() {
    const size = el('tmSize').value, scope = el('tmScope').value;
    let pool = stocks.filter(s => s[size] > 0);
    if (scope === 'lq45') pool = pool.filter(s => s.lq45);
    if (scope === 'margin') pool = pool.filter(s => s.margin);
    const data = sectors.map(sec => ({
      name: sec.nama,
      children: pool.filter(s => s.sektor === sec.kode).sort((a, b) => b[size] - a[size]).map(s => ({ name: s.kode, value: s[size], pct: s.pct, nama: s.nama, itemStyle: { color: divColor(s.pct) } })),
    })).filter(x => x.children.length);
    mk('chTreemap', {
      tooltip: { formatter: p => p.data.pct === undefined ? `<b>${esc(p.name)}</b><br>${size === 'mcap' ? 'Kapitalisasi' : 'Nilai'}: ${fmtRp(p.value)}` : `<b>${p.name}</b> · ${esc(short(p.data.nama))}<br>${size === 'mcap' ? 'Kapitalisasi' : 'Nilai'}: ${fmtRp(p.value)}<br>Perubahan: <b>${fmtPct(p.data.pct)}</b>` },
      series: [{
        type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, width: '100%', height: '100%', top: 0, left: 0,
        upperLabel: { show: true, height: 20, color: css('--text-primary'), fontWeight: 600, fontSize: 12 },
        label: { show: true, formatter: p => `${p.name}\n${fmtPct(p.data.pct, 1)}`, color: '#111', fontSize: 11, lineHeight: 13, overflow: 'truncate' },
        itemStyle: { borderColor: css('--surface-1'), borderWidth: 1, gapWidth: 1 },
        levels: [{ itemStyle: { borderColor: css('--surface-1'), borderWidth: 3, gapWidth: 3 } }, { itemStyle: { borderColor: css('--surface-2'), gapWidth: 1, borderWidth: 0 }, upperLabel: { show: true } }, { itemStyle: { gapWidth: 1 } }],
        data,
      }],
    }, p => { if (p.data && p.data.pct !== undefined) openStock(p.name); });
  }
  el('tmSize').onchange = drawTreemap; el('tmScope').onchange = drawTreemap;

  pages.sektor = () => {
    const sv = [...sectors].sort((a, b) => a.val - b.val);
    mk('chSectorVal', { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: fmtRp }, xAxis: { type: 'value', axisLabel: { formatter: v => fmtBig(v) } }, yAxis: { type: 'category', data: sv.map(s => s.nama) },
      series: [{ type: 'bar', name: 'Nilai transaksi', barMaxWidth: 16, data: sv.map(s => s.val), itemStyle: { color: series(0), ...barEnd(true) }, label: { show: true, position: 'right', color: css('--text-secondary'), formatter: p => fmtRp(p.value) } }] });
    const sc = [...sectors].sort((a, b) => a.mcap - b.mcap);
    mk('chSectorCap', { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: fmtRp }, xAxis: { type: 'value', axisLabel: { formatter: v => fmtBig(v) } }, yAxis: { type: 'category', data: sc.map(s => s.nama) },
      series: [{ type: 'bar', name: 'Kapitalisasi', barMaxWidth: 16, data: sc.map(s => s.mcap), itemStyle: { color: series(0), ...barEnd(true) }, label: { show: true, position: 'right', color: css('--text-secondary'), formatter: p => fmtRp(p.value) } }] });
    const sb = [...sectors].sort((a, b) => (a.up - a.down) - (b.up - b.down));
    mk('chSectorBreadth', {
      legend: { top: 0 }, grid: { left: 8, right: 24, top: 34, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'value' }, yAxis: { type: 'category', data: sb.map(s => s.nama) },
      series: [['Naik', 'up', '--up'], ['Tetap', 'flat', '--mid'], ['Turun', 'down', '--down']].map(([n, k, c]) => ({ name: n, type: 'bar', stack: 's', barMaxWidth: 18, data: sb.map(s => s[k]), itemStyle: { color: css(c), borderColor: css('--surface-1'), borderWidth: 1 } })),
    });
    table('tblSector', [
      { key: 'nama', label: 'Sektor', fmt: s => `<b>${esc(s.nama)}</b>` },
      { key: 'n', label: 'Emiten', num: true },
      { key: 'pct', label: '% (cap-weighted)', num: true, fmt: s => pctCell(s.pct) },
      { key: 'mcap', label: 'Kapitalisasi', num: true, fmt: s => fmtRp(s.mcap) },
      { key: 'val', label: 'Nilai', num: true, fmt: s => fmtRp(s.val) },
      { key: 'freq', label: 'Frekuensi', num: true, fmt: s => M.flowStale ? '–' : fmtNum(s.freq) },
      { key: 'fNet', label: 'Net asing', num: true, fmt: s => `<span class="${pctClass(s.fNet)}">${fmtRp(s.fNet)}</span>` },
      { key: 'margin', label: 'Efek margin', num: true },
    ], sectors, { sortKey: 'mcap' });
  };

  pages.asing = () => {
    el('kpisForeign').innerHTML = [
      kpi('Beli asing (estimasi)', fmtRp(market.fBuy)), kpi('Jual asing (estimasi)', fmtRp(market.fSell)),
      kpi('Net asing', fmtRp(market.fNet), market.fNet >= 0 ? 'Net buy' : 'Net sell', pctClass(market.fNet)),
      kpi('Partisipasi asing', fmtNum(market.foreignShare, 1) + '%', 'dari nilai transaksi'),
      kpi('Saham net buy / net sell', `${stocks.filter(s => s.fNet > 0).length} / ${stocks.filter(s => s.fNet < 0).length}`),
    ].join('');
    const fb = [...stocks].sort((a, b) => b.fNet - a.fNet).slice(0, 15).reverse();
    const fs = [...stocks].sort((a, b) => a.fNet - b.fNet).slice(0, 15).reverse();
    const fopt = (arr, color, sign) => ({ tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const s = byCode[p[0].name]; return `<b>${s.kode}</b> ${esc(short(s.nama))}<br>Net: <b>${fmtRp(s.fNet)}</b><br>Harga ${fmtPct(s.pct)}`; } },
      xAxis: { type: 'value', axisLabel: { formatter: v => fmtBig(v) } }, yAxis: { type: 'category', data: arr.map(s => s.kode) },
      series: [{ type: 'bar', barMaxWidth: 14, data: arr.map(s => Math.abs(s.fNet) * sign), itemStyle: { color, ...barEnd(true) }, label: { show: true, position: 'right', color: css('--text-secondary'), formatter: p => fmtRp(p.value) } }] });
    mk('chFBuy', fopt(fb, css('--up'), 1), p => openStock(p.name));
    mk('chFSell', fopt(fs, css('--down'), 1), p => openStock(p.name));
    const sf = [...sectors].sort((a, b) => a.fNet - b.fNet);
    mk('chFSector', { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: fmtRp }, xAxis: { type: 'value', axisLabel: { formatter: v => fmtBig(v) } }, yAxis: { type: 'category', data: sf.map(s => s.nama) },
      series: [{ type: 'bar', name: 'Net asing', barMaxWidth: 16, data: sf.map(s => ({ value: s.fNet, itemStyle: { color: s.fNet >= 0 ? css('--up') : css('--down'), borderRadius: s.fNet >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })) }] });
  };

  pages.broker = () => {
    const top10 = brokers.slice(0, 10).reduce((a, b) => a + b.share, 0);
    el('kpisBroker').innerHTML = [
      kpi('Broker aktif', brokers.filter(b => b.val > 0).length), kpi('Total nilai (beli+jual)', fmtRp(M.brokerTotal), '≈ 2 × nilai pasar'),
      kpi('Pangsa 10 broker teratas', fmtNum(top10, 1) + '%'), kpi('Indeks HHI', fmtNum(M.hhi, 0), M.hhi < 1500 ? 'Tidak terkonsentrasi' : 'Terkonsentrasi'),
      kpi('Broker #1', brokers[0].kode, `${esc(brokers[0].nama)} · ${fmtNum(brokers[0].share, 1)}%`),
    ].join('');
    const t20 = brokers.slice(0, 20).reverse();
    mk('chBroker', { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const b = brokers.find(x => x.kode === p[0].name); return `<b>${b.kode}</b> ${esc(b.nama)}<br>Nilai ${fmtRp(b.val)} (${fmtNum(b.share, 2)}%)<br>Frekuensi ${fmtNum(b.freq)}`; } },
      xAxis: { type: 'value', axisLabel: { formatter: v => fmtBig(v) } }, yAxis: { type: 'category', data: t20.map(b => b.kode) },
      series: [{ type: 'bar', barMaxWidth: 14, data: t20.map(b => b.val), itemStyle: { color: series(0), ...barEnd(true) }, label: { show: true, position: 'right', color: css('--text-secondary'), formatter: p => fmtNum(brokers.find(x => x.val === p.value).share, 1) + '%' } }] });
    let cum = 0; const cumD = brokers.map(b => (cum += b.share, +cum.toFixed(2)));
    const r50 = cumD.findIndex(v => v >= 50) + 1, r80 = cumD.findIndex(v => v >= 80) + 1;
    mk('chBrokerConc', { tooltip: { trigger: 'axis', formatter: p => `${p[0].name} broker teratas menguasai <b>${fmtNum(p[0].value, 1)}%</b> nilai` },
      xAxis: { type: 'category', name: 'Peringkat broker', nameLocation: 'middle', nameGap: 26, data: brokers.map(b => b.rank), boundaryGap: false, axisLabel: { interval: 9 } }, yAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
      grid: { left: 8, right: 24, top: 20, bottom: 30, containLabel: true },
      series: [{ type: 'line', data: cumD, symbol: 'none', lineStyle: { width: 2, color: series(0) }, areaStyle: { color: series(0), opacity: .12 },
        markLine: { symbol: 'none', lineStyle: { color: css('--text-muted'), type: 'dashed' }, label: { color: css('--text-secondary'), formatter: p => p.data.lbl }, data: [{ xAxis: r50 - 1, lbl: `50% nilai → ${r50} broker`, label: { position: 'insideEndTop' } }, { xAxis: r80 - 1, lbl: `80% nilai → ${r80} broker`, label: { position: 'insideMiddleTop' } }] } }] });
    const act = brokers.filter(b => b.freq > 0);
    mk('chBrokerScatter', { tooltip: { formatter: p => { const b = act[p.dataIndex]; return `<b>${b.kode}</b> ${esc(b.nama)}<br>Frekuensi ${fmtNum(b.freq)}<br>Rata-rata/order ${fmtRp(b.avgOrder)}`; } },
      grid: { left: 8, right: 24, top: 40, bottom: 30, containLabel: true },
      xAxis: { type: 'log', name: 'Frekuensi (log)', nameLocation: 'middle', nameGap: 26 }, yAxis: { type: 'log', name: 'Nilai rata-rata per transaksi (log)', nameTextStyle: { align: 'left' }, axisLabel: { formatter: v => fmtBig(v) } },
      series: [{ type: 'scatter', data: act.map(b => [b.freq, b.avgOrder, b.val]), symbolSize: d => Math.max(8, Math.sqrt(d[2] / M.brokerTotal) * 120), itemStyle: { color: series(0), opacity: .75, borderColor: css('--surface-1'), borderWidth: 2 },
        label: { show: true, position: 'top', fontSize: 10, color: css('--text-secondary'), formatter: p => act[p.dataIndex].rank <= 12 ? act[p.dataIndex].kode : '' } }] });
    table('tblBroker', [
      { key: 'rank', label: '#', num: true }, { key: 'kode', label: 'Kode', fmt: b => `<b>${b.kode}</b>` }, { key: 'nama', label: 'Nama' },
      { key: 'val', label: 'Nilai', num: true, fmt: b => fmtRp(b.val) }, { key: 'share', label: 'Pangsa', num: true, fmt: b => fmtNum(b.share, 2) + '%' },
      { key: 'vol', label: 'Volume', num: true, fmt: b => fmtBig(b.vol) }, { key: 'freq', label: 'Frekuensi', num: true, fmt: b => fmtNum(b.freq) },
      { key: 'avgOrder', label: 'Rata-rata/transaksi', num: true, fmt: b => fmtRp(b.avgOrder) },
    ], brokers, { sortKey: 'val' });
  };

  pages.margin = () => {
    const ml = margin[margin.length - 1], m0 = margin[0];
    el('kpisMargin').innerHTML = [
      kpi('Efek margin ' + ml.label, ml.total, `${ml.saham} saham · ${ml.etf} ETF`),
      kpi('Perubahan YTD', `<span class="${pctClass(ml.total - m0.total)}">${ml.total - m0.total > 0 ? '+' : ml.total - m0.total < 0 ? '−' : ''}${Math.abs(ml.total - m0.total)}</span>`, `dari ${m0.total} (${m0.label})`),
      kpi('Masuk / keluar ' + ml.label, `${ml.baru.length} / ${ml.keluar.length}`),
      kpi('LQ45 (lamp. 1.d)', ml.lq45, `IDX80 di luar LQ45: ${ml.idx80}`),
      kpi('Efek short selling', ml.short.length, ml.ssKeluar.length ? `${ml.ssKeluar.length} dikeluarkan bulan ini` : ''),
      kpi('Liquidity provider aktif', M.lpCount, `efek (per ${esc(M.asOf)})`),
    ].join('');
    const labels = margin.map(m => m.label.replace(' 2026', ''));
    mk('chMarginTotal', { legend: { top: 0 }, grid: { left: 8, right: 24, top: 34, bottom: 8, containLabel: true }, tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: labels, boundaryGap: false }, yAxis: { type: 'value', min: 0 },
      series: [
        { name: 'Total efek', type: 'line', data: margin.map(m => m.total), lineStyle: { width: 2, color: series(0) }, itemStyle: { color: series(0) }, symbolSize: 8, label: { show: true, position: 'top', color: css('--text-secondary'), fontSize: 11, formatter: p => (p.dataIndex === 0 || p.dataIndex === margin.length - 1 || p.dataIndex === 6) ? p.value : '' } },
        { name: 'Saham', type: 'line', data: margin.map(m => m.saham), lineStyle: { width: 2, color: series(1) }, itemStyle: { color: series(1) }, symbolSize: 8 },
        { name: 'ETF', type: 'line', data: margin.map(m => m.etf), lineStyle: { width: 2, color: series(2) }, itemStyle: { color: series(2) }, symbolSize: 8 },
      ] });
    mk('chMarginFlow', { legend: { top: 0 }, grid: { left: 8, right: 24, top: 34, bottom: 8, containLabel: true }, tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: labels }, yAxis: { type: 'value' },
      series: [
        { name: 'Masuk (baru)', type: 'bar', data: margin.map(m => m.baru.length), itemStyle: { color: series(0), ...barEnd() }, barGap: '15%', barMaxWidth: 18 },
        { name: 'Keluar', type: 'bar', data: margin.map(m => m.keluar.length), itemStyle: { color: series(1), ...barEnd() }, barMaxWidth: 18 },
      ] });
    const ms = [...sectors].sort((a, b) => a.margin - b.margin);
    el('marginSectorTitle').textContent = `Efek Margin per Sektor (${M.lastMarginLabel})`;
    mk('chMarginSector', { tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const s = ms[p[0].dataIndex]; return `<b>${esc(s.nama)}</b><br>${s.margin} dari ${s.n} emiten (${fmtNum(s.margin / s.n * 100, 0)}%)`; } },
      xAxis: { type: 'value' }, yAxis: { type: 'category', data: ms.map(s => s.nama) },
      series: [{ type: 'bar', barMaxWidth: 16, data: ms.map(s => s.margin), itemStyle: { color: series(0), ...barEnd(true) }, label: { show: true, position: 'right', color: css('--text-secondary') } }] });
    const mS = stocks.filter(s => s.margin), nS = stocks.filter(s => !s.margin);
    const share = f => [M.sum(mS, f), M.sum(nS, f)];
    const rowsS = [['Jumlah emiten', share(() => 1)], ['Kapitalisasi', share(s => s.mcap)], ['Nilai transaksi', share(s => s.val)], ['Frekuensi', share(s => s.freq)]].reverse();
    mk('chMarginShare', { legend: { top: 0 }, grid: { left: 8, right: 24, top: 34, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtNum(v, 1) + '%' },
      xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } }, yAxis: { type: 'category', data: rowsS.map(r => r[0]) },
      series: [['Efek margin', 0, series(0)], ['Bukan margin', 1, css('--mid')]].map(([n, i, c]) => ({ name: n, type: 'bar', stack: 'x', barMaxWidth: 22, data: rowsS.map(r => +(r[1][i] / (r[1][0] + r[1][1]) * 100).toFixed(1)), itemStyle: { color: c, borderColor: css('--surface-1'), borderWidth: 2 }, label: { show: true, color: i ? css('--text-primary') : '#fff', formatter: p => p.value + '%' } })) });
    el('marginLog').innerHTML = [...margin].reverse().map(m => `<div><b>${m.label}</b> — total ${m.total}<br><span class="up">+ Masuk (${m.baru.length}):</span> ${m.baru.join(', ') || '–'}<br><span class="down">− Keluar (${m.keluar.length}):</span> ${m.keluar.join(', ') || '–'}</div>`).join('');
    const ss = margin.filter(m => m.short.length);
    el('shortInfo').innerHTML = AILocal.md(ss.length
      ? `Sepanjang ${margin[0].label.replace(' 2026', '')}–${ml.label}, daftar efek **short selling** hanya terisi pada **${ss.map(m => m.label).join(', ')}** dengan ${ss[0].short.length} saham: ${ss[0].short.map(k => `**${k}**`).join(', ')}.\n\n${(() => { const k = margin.find(m => m.ssKeluar.length); return k ? `Pada pengumuman **${k.label}**, saham tersebut dikeluarkan (${k.ssKeluar.join(', ')}). ` : ''; })()}Per **${ml.label}**, ${ml.short.length ? `efek short selling: ${ml.short.join(', ')}` : 'lampiran 1.f menyatakan *tidak terdapat* efek yang dapat ditransaksikan secara short selling'}.\n\nSelain saham, efek jaminan margin juga mencakup **${ml.sbn}** seri SBN dan **${ml.obligasi}** seri obligasi korporasi (rating minimal A+).`
      : 'Tidak ada efek short selling.');
  };

  // ---------- Screener ----------
  pages.screener = () => {
    const sSel = el('fSector'), bSel = el('fBoard');
    if (sSel.options.length === 1) {
      sectors.forEach(s => sSel.add(new Option(s.nama, s.kode)));
      [...new Set(stocks.map(s => s.papan).filter(Boolean))].sort().forEach(b => bSel.add(new Option(b, b)));
      ['fSearch', 'fSector', 'fBoard', 'fFlag'].forEach(id => el(id).addEventListener('input', runScreener));
      el('fExport').onclick = exportCSV;
    }
    runScreener();
  };
  let screenRows = [];
  function runScreener() {
    const q = el('fSearch').value.trim().toLowerCase(), sec = el('fSector').value, bd = el('fBoard').value, fl = el('fFlag').value;
    screenRows = stocks.filter(s => (!q || s.kode.toLowerCase().includes(q) || s.nama.toLowerCase().includes(q)) && (!sec || s.sektor === sec) && (!bd || s.papan === bd) &&
      (!fl || (fl === 'traded' && s.traded) || (fl === 'margin' && s.margin) || (fl === 'lq45' && s.lq45) || (fl === 'lp' && s.hasLP) || (fl === 'fbuy' && s.fNet > 0)));
    el('fCount').textContent = `${screenRows.length} dari ${stocks.length} saham · klik baris untuk detail · klik judul kolom untuk mengurutkan`;
    table('tblScreener', [
      { key: 'kode', label: 'Saham', fmt: codeCell, sort: s => s.kode },
      { key: 'sektorNama', label: 'Sektor', fmt: s => esc(s.sektorNama) },
      { key: 'close', label: 'Harga', num: true, fmt: s => fmtNum(s.close) },
      { key: 'pct', label: '%', num: true, fmt: s => pctCell(s.pct) },
      { key: 'val', label: 'Nilai', num: true, fmt: s => fmtRp(s.val) },
      { key: 'freq', label: 'Frek', num: true, fmt: s => fmtNum(s.freq) },
      { key: 'mcap', label: 'Kapitalisasi', num: true, fmt: s => fmtRp(s.mcap) },
      { key: 'fNet', label: 'Net asing', num: true, fmt: s => `<span class="${pctClass(s.fNet)}">${fmtRp(s.fNet)}</span>` },
      { key: 'score', label: 'Skor AI', num: true, sort: s => (AILocal.scoreOf[s.kode] || {}).score ?? -1, fmt: s => AILocal.scoreOf[s.kode] ? `<span class="score">${AILocal.scoreOf[s.kode].score}</span>` : '–' },
      { key: 'tags', label: 'Status', sortable: false, sort: s => (s.margin ? 2 : 0) + (s.lq45 ? 1 : 0), fmt: s => (s.margin ? '<span class="tag m">Margin</span>' : '') + (s.lq45 ? '<span class="tag l">LQ45</span>' : '') + (s.hasLP ? '<span class="tag">LP</span>' : '') },
    ], screenRows, { sortKey: 'mcap', onRow: s => openStock(s.kode) });
  }
  function exportCSV() {
    const head = ['kode', 'nama', 'sektor', 'papan', 'prev', 'close', 'pct', 'vol', 'val', 'freq', 'mcap', 'fNet', 'margin', 'lq45', 'lp', 'skorAI'];
    const lines = [head.join(','), ...screenRows.map(s => [s.kode, `"${s.nama}"`, `"${s.sektorNama}"`, s.papan, s.prev, s.close, s.pct.toFixed(2), s.vol, s.val, s.freq, s.mcap, Math.round(s.fNet), s.margin ? 1 : 0, s.lq45, s.hasLP ? 1 : 0, (AILocal.scoreOf[s.kode] || {}).score ?? ''].join(','))];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = 'screener-idx-' + M.asOf.replace(/\s/g, '') + '.csv'; a.click();
  }

  // ---------- AI Lab ----------
  const SYMBOLS = ['circle', 'rect', 'triangle', 'diamond', 'pin', 'roundRect'];
  pages.ailab = () => {
    drawClusters();
    const A = AILocal.anomalies, setA = new Set(A.map(a => a.s.kode));
    const U = AILocal.universe;
    mk('chAnomaly', { legend: { top: 0, right: 0 }, grid: { left: 8, right: 24, top: 44, bottom: 30, containLabel: true },
      tooltip: { formatter: p => { const s = byCode[p.data[2]]; return `<b>${s.kode}</b> ${esc(short(s.nama))}<br>Turnover ${fmtNum(s.turnover, 3)}%<br>Harga ${fmtPct(s.pct)}`; } },
      xAxis: { type: 'value', name: 'z turnover', nameLocation: 'middle', nameGap: 26 }, yAxis: { type: 'value', name: 'z |perubahan harga|', nameTextStyle: { align: 'left' } },
      series: [
        { name: 'Normal', type: 'scatter', symbolSize: 6, itemStyle: { color: css('--text-muted'), opacity: .45 }, data: [] },
        { name: 'Anomali', type: 'scatter', symbolSize: 9, itemStyle: { color: series(1), borderColor: css('--surface-1'), borderWidth: 2 }, data: A.map(a => [+a.zT.toFixed(2), +a.zP.toFixed(2), a.s.kode]),
          label: { show: true, position: 'right', fontSize: 10, color: css('--text-secondary'), formatter: p => p.dataIndex < 10 ? p.data[2] : '' },
          markLine: { symbol: 'none', silent: true, lineStyle: { color: css('--text-muted'), type: 'dashed' }, label: { color: css('--text-muted'), formatter: 'ambang 3,5', position: 'insideEndTop' }, data: [{ xAxis: 3.5 }, { yAxis: 3.5 }] } },
      ] }, p => p.data && openStock(p.data[2]));
    // koordinat normal yang sebenarnya
    const zt = {}, zp = {};
    (() => { // hitung ulang z untuk semua titik agar sebaran normal terlihat
      const med = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
      const rz = v => { const m = med(v), mad = med(v.map(x => Math.abs(x - m))) || 1e-9; return v.map(x => 0.6745 * (x - m) / mad); };
      const a = rz(U.map(s => Math.log10(s.turnover + 1e-4))), b = rz(U.map(s => Math.abs(s.pct)));
      U.forEach((s, i) => { zt[s.kode] = a[i]; zp[s.kode] = b[i]; });
    })();
    charts.chAnomaly.setOption({ series: [{ data: U.filter(s => !setA.has(s.kode)).map(s => [+zt[s.kode].toFixed(2), +zp[s.kode].toFixed(2), s.kode]) }] });
    table('anomalyTbl', [
      { key: 'kode', label: 'Saham', fmt: a => codeCell(a.s), sort: a => a.s.kode }, { key: 'pct', label: '%', num: true, fmt: a => pctCell(a.s.pct), sort: a => a.s.pct },
      { key: 'turn', label: 'Turnover', num: true, fmt: a => fmtNum(a.s.turnover, 3) + '%', sort: a => a.s.turnover }, { key: 'val', label: 'Nilai', num: true, fmt: a => fmtRp(a.s.val), sort: a => a.s.val },
      { key: 'score', label: 'Skor', num: true, fmt: a => fmtNum(a.score, 1) }, { key: 'why', label: 'Alasan', fmt: a => esc(a.why.join('; ')) },
    ], A, { sortKey: 'score', limit: 25, onRow: a => openStock(a.s.kode) });
    table('scoreTbl', [
      { key: 'rank', label: '#', num: true, fmt: (x, i) => i + 1, sort: x => x.score }, { key: 'kode', label: 'Saham', fmt: x => codeCell(x.s), sort: x => x.s.kode },
      { key: 'sek', label: 'Sektor', fmt: x => esc(x.s.sektorNama), sort: x => x.s.sektorNama }, { key: 'val', label: 'Nilai', num: true, fmt: x => fmtRp(x.s.val), sort: x => x.s.val },
      { key: 'spr', label: 'Spread', num: true, fmt: x => x.s.spread == null ? '–' : fmtNum(x.s.spread, 2) + '%', sort: x => x.s.spread ?? 99 },
      { key: 'score', label: 'Skor', num: true, fmt: x => `<span class="score">${x.score}</span>` }, { key: 'grade', label: 'Grade' },
    ], AILocal.scores, { sortKey: 'score', limit: 30, onRow: x => openStock(x.s.kode) });
  };
  function drawClusters() {
    const km = AILocal.kmeans(+el('kSel').value);
    const U = AILocal.universe;
    mk('chCluster', {
      legend: { top: 0, right: 0 }, grid: { left: 8, right: 24, top: 44, bottom: 30, containLabel: true },
      tooltip: { formatter: p => { const s = byCode[p.data[2]]; return `<b>${s.kode}</b> ${esc(short(s.nama))}<br>Klaster: <b>${p.seriesName}</b><br>Nilai ${fmtRp(s.val)} · ${fmtPct(s.pct)}`; } },
      xAxis: { type: 'log', name: 'Nilai transaksi (Rp, skala log)', nameLocation: 'middle', nameGap: 26, axisLabel: { formatter: v => fmtBig(v) } },
      yAxis: { type: 'value', name: 'Perubahan harga %', nameTextStyle: { align: 'left' }, min: v => Math.floor(Math.max(v.min, -30) / 5) * 5, max: v => Math.ceil(Math.min(v.max, 40) / 5) * 5 },
      series: km.clusters.map((c, i) => ({ name: c.name, type: 'scatter', symbol: SYMBOLS[i], symbolSize: 8, itemStyle: { color: series(i), opacity: .85, borderColor: css('--surface-1'), borderWidth: 1 },
        data: c.members.map(s => [s.val, +s.pct.toFixed(2), s.kode]) })),
    }, p => openStock(p.data[2]));
    table('clusterTbl', [
      { key: 'name', label: 'Klaster', fmt: c => `<span class="swatch" style="background:${series(km.clusters.indexOf(c))}"></span><b>${esc(c.name)}</b>` },
      { key: 'size', label: 'Jumlah', num: true }, { key: 'avgPct', label: 'Rata-rata %', num: true, fmt: c => pctCell(c.avgPct) },
      { key: 'val', label: 'Total nilai', num: true, fmt: c => fmtRp(c.val) }, { key: 'avgForeign', label: 'Partisipasi asing', num: true, fmt: c => fmtNum(c.avgForeign, 1) + '%' },
      { key: 'desc', label: 'Interpretasi AI', fmt: c => esc(c.desc) + `<br><span class="muted small">Contoh: ${c.top.join(', ')}</span>` },
    ], km.clusters, { sortKey: 'val' });
    el('clusterTbl').querySelectorAll('td').forEach(td => td.style.whiteSpace = 'normal');
  }
  el('kSel').onchange = drawClusters;

  // ---------- Detail saham ----------
  function openStock(kode) {
    const s = byCode[kode]; if (!s) return;
    const sc = AILocal.scoreOf[kode];
    el('drawerBody').innerHTML = `
      <div class="muted small">${esc(s.sektorNama)} · Papan ${esc(s.papan || '–')} · tercatat ${esc(s.tglCatat || '–')}</div>
      <h2 style="font-size:22px;margin:4px 0 2px">${s.kode} <span class="${pctClass(s.pct)}" style="font-size:16px">${fmtNum(s.close)} (${fmtPct(s.pct)})</span></h2>
      <div class="muted">${esc(s.nama)}</div>
      <div style="margin:10px 0">${s.margin ? '<span class="tag m">Efek Margin</span>' : ''}${s.lq45 ? '<span class="tag l">LQ45</span>' : ''}${s.hasLP ? '<span class="tag">Liquidity Provider' + (s.lp ? ' · ' + esc(s.lp) : '') + '</span>' : ''}${sc ? `<span class="tag">Skor AI ${sc.score} (${sc.grade})</span>` : ''}</div>
      <div class="chart short" id="chDetail"></div>
      <div class="dgrid">
        <div><span>Sebelumnya</span><b>${fmtNum(s.prev)}</b></div><div><span>Open</span><b>${fmtNum(s.open)}</b></div>
        <div><span>Tertinggi</span><b>${fmtNum(s.high)}</b></div><div><span>Terendah</span><b>${fmtNum(s.low)}</b></div>
        <div><span>Volume</span><b>${fmtBig(s.vol)}</b></div><div><span>Nilai</span><b>${fmtRp(s.val)}</b></div>
        <div><span>Frekuensi${M.flowStale ? ' (' + esc(M.flowAsOf) + ')' : ''}</span><b>${fmtNum(s.freq ?? s.freqIdx)}</b></div><div><span>Kapitalisasi</span><b>${fmtRp(s.mcap)}</b></div>
        <div><span>Bid</span><b>${s.bid ? `${fmtNum(s.bid)} × ${fmtBig(s.bidVol)}` : '–'}</b></div><div><span>Offer</span><b>${s.offer ? `${fmtNum(s.offer)} × ${fmtBig(s.offerVol)}` : '–'}</b></div>
        <div><span>Beli asing${M.flowStale ? ' (' + esc(M.flowAsOf) + ')' : ''}</span><b>${fmtBig(s.fBuy)} lbr</b></div><div><span>Jual asing</span><b>${fmtBig(s.fSell)} lbr</b></div>
        <div><span>Net asing (est.)</span><b class="${pctClass(s.fNet)}">${fmtRp(s.fNet)}</b></div><div><span>Turnover</span><b>${fmtNum(s.turnover, 3)}%</b></div>
      </div>
      <div class="small muted">Riwayat daftar efek margin 2026</div>
      <div class="months">${margin.map(m => `<span class="${s.marginMonths.includes(m.m) ? 'on' : ''}">${m.label.replace(' 2026', '')}</span>`).join('')}</div>
      <div class="card ai-card" style="margin:0"><div class="prose small">${AILocal.md(AILocal.describeStock(s).split('\n').slice(1).join('\n'))}</div>
      <button class="btn" id="askAbout">✦ Tanya Asisten AI tentang ${s.kode}</button></div>`;
    el('drawer').hidden = false;
    mk('chDetail', { grid: { left: 8, right: 70, top: 10, bottom: 8, containLabel: true }, tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: [M.asOf] }, yAxis: { type: 'value', scale: true },
      series: [{ type: 'candlestick', barMaxWidth: 46, data: [[s.open || s.prev, s.close, s.low || s.close, s.high || s.close]], itemStyle: { color: css('--up'), color0: css('--down'), borderColor: css('--up'), borderColor0: css('--down') },
        markLine: { symbol: 'none', lineStyle: { color: css('--text-muted'), type: 'dashed' }, label: { color: css('--text-secondary'), formatter: 'Prev {c}' }, data: [{ yAxis: s.prev }] } }] });
    el('askAbout').onclick = () => { el('drawer').hidden = true; location.hash = 'asisten'; setTimeout(() => sendChat(`Bagaimana kondisi saham ${s.kode}?`), 60); };
  }
  el('drawer').addEventListener('click', e => { if (e.target.hasAttribute('data-close')) el('drawer').hidden = true; });
  addEventListener('keydown', e => { if (e.key === 'Escape') el('drawer').hidden = true; });

  // ---------- Asisten AI ----------
  let cfg = Object.assign({ provider: 'local', key: '', model: '' }, AILLM.load());
  const history = [];
  function syncSettings() {
    el('prov').value = cfg.provider; el('apiKey').value = cfg.key || ''; el('model').value = cfg.model || '';
    const P = AILLM.PROVIDERS[cfg.provider];
    el('model').placeholder = P.model || '—';
    el('apiKey').disabled = el('model').disabled = cfg.provider === 'local';
    el('aiMode').textContent = 'Mode: ' + (cfg.provider === 'local' || !cfg.key ? 'AI Lokal' : P.label);
    el('aiMsg').innerHTML = P.keyUrl ? `Dapatkan API key: <a href="${P.keyUrl}" target="_blank" rel="noopener">${P.keyUrl.replace('https://', '')}</a>` : '';
  }
  el('prov').onchange = () => { cfg.provider = el('prov').value; cfg.model = ''; syncSettings(); };
  el('saveAi').onclick = () => { cfg.key = el('apiKey').value.trim(); cfg.model = el('model').value.trim(); AILLM.save(cfg); syncSettings(); el('aiMsg').textContent = 'Tersimpan di browser ini.'; };
  el('listModels').onclick = async () => {
    cfg.key = el('apiKey').value.trim(); if (!cfg.key || cfg.provider === 'local') { el('aiMsg').textContent = 'Isi API key dulu.'; return; }
    el('aiMsg').textContent = 'Mengambil daftar model…';
    try { const ms = await AILLM.listModels(cfg); el('modelList').innerHTML = ms.map(m => `<option value="${esc(m)}">`).join(''); el('aiMsg').textContent = `${ms.length} model tersedia — klik kolom Model untuk memilih.`; }
    catch (e) { el('aiMsg').textContent = 'Gagal: ' + e.message; }
  };
  function addMsg(role, html, meta) {
    const d = document.createElement('div'); d.className = 'msg ' + role;
    d.innerHTML = html + (meta ? `<div class="meta">${meta}</div>` : '');
    el('chatLog').appendChild(d); el('chatLog').scrollTop = 1e9; return d;
  }
  async function sendChat(q) {
    q = (q || '').trim(); if (!q) return;
    addMsg('user', esc(q)); el('chatInput').value = '';
    const useLLM = cfg.provider !== 'local' && cfg.key;
    if (!useLLM) { const a = AILocal.answer(q); addMsg('bot', AILocal.md(a), 'AI Lokal · analitik di browser'); return; }
    const t = addMsg('bot', '<span class="typing">Sedang menganalisis data…</span>');
    try {
      const a = await AILLM.ask(cfg, history, q);
      history.push({ role: 'user', content: q }, { role: 'assistant', content: a });
      t.innerHTML = AILocal.md(a) + `<div class="meta">${esc(AILLM.PROVIDERS[cfg.provider].label)} · ${esc(cfg.model || AILLM.PROVIDERS[cfg.provider].model)} · konteks dari data dashboard</div>`;
    } catch (e) {
      t.innerHTML = `<p class="down">Gagal memanggil ${esc(AILLM.PROVIDERS[cfg.provider].label)}: ${esc(e.message)}</p><p>Jawaban dari AI Lokal:</p>` + AILocal.md(AILocal.answer(q));
    }
    el('chatLog').scrollTop = 1e9;
  }
  pages.asisten = () => {
    syncSettings();
    if (!el('chatLog').children.length) {
      addMsg('bot', AILocal.md(`Halo! Saya asisten AI untuk data BEI per **${M.asOf}**. Tanyakan apa saja tentang pasar, sektor, saham tertentu, asing, broker, atau daftar efek margin 2026.`));
      el('suggest').innerHTML = ['Bagaimana kondisi pasar hari ini?', 'Top 10 gainers sektor energi', 'Saham apa yang paling banyak dijual asing?', 'Bandingkan BBCA vs BBRI', 'Broker terbesar', 'Berapa efek margin per bulan?', 'Saham dengan aktivitas tidak biasa', 'Segmentasi saham dengan klaster']
        .map(s => `<button type="button">${s}</button>`).join('');
      el('suggest').querySelectorAll('button').forEach(b => b.onclick = () => sendChat(b.textContent));
    }
  };
  el('chatForm').onsubmit = e => { e.preventDefault(); sendChat(el('chatInput').value); };

  // ---------- Tentang ----------
  pages.tentang = () => {
    el('aboutContent').innerHTML = AILocal.md(`## IDX Insight AI
Dashboard Business Intelligence berbasis AI untuk data Bursa Efek Indonesia, dibangun sebagai **Progressive Web App (PWA)** murni JavaScript — bisa di-install, berjalan offline, dan tidak memerlukan server backend.

### Sumber data (file resmi BEI)
- **Ringkasan Saham ${M.asOf}** — ${stocks.length} saham${M.source === 'yahoo' ? ': harga & volume dari Yahoo Finance (otomatis); frekuensi, asing, bid/offer dari IDX per ' + M.flowAsOf : ': OHLC, volume, nilai, frekuensi, saham tercatat, beli/jual asing, bid/offer'}.
- **Ringkasan Broker ${M.idxAsOf}** — ${brokers.length} anggota bursa: volume, nilai, frekuensi.
- **Daftar Saham terbaru** — papan pencatatan & tanggal pencatatan.
- **Daftar Efek Liquidity Provider terbaru** — ${M.lpCount} efek dengan LP aktif.
- **Pengumuman Daftar Efek Margin & Short Selling** — ${margin.length} pengumuman (${margin[0].label.replace(' 2026', '')}–${margin[margin.length - 1].label}), lampiran 1.a–1.f dan 2.a–2.c.
- **Pengumuman Evaluasi Indeks LQ45 & IDX80** — evaluasi mayor Okt 2026 dan insidental Nov 2026 (konstituen, free float, bobot).
- **IDX Daily Statistics** — ${(window.BEI_STATS || { days: [] }).days.length} PDF statistik harian resmi BEI.
- Sektor diturunkan dari kode klasifikasi **IDX-IC** pada kolom *Remarks*.

### Fitur AI
- **AI Lokal (tanpa internet/API key)**: K-Means clustering (k-means++), deteksi anomali robust z-score (MAD), skor likuiditas, Natural Language Generation untuk ringkasan otomatis, dan mesin tanya-jawab berbasis intent.
- **LLM opsional**: Google Gemini, Groq, OpenAI, OpenRouter, atau Anthropic Claude. Dashboard menyusun konteks data (retrieval-augmented) lalu LLM menjawab berdasarkan data tersebut.

### Referensi dashboard dari berbagai negara
| Contoh | Negara | Yang diadopsi |
|---|---|---|
| Finviz Market Map | Amerika Serikat | Treemap: luas = kapitalisasi, warna = % perubahan, dikelompokkan per sektor |
| TradingView Stock Heatmap | Global | Pilihan ukuran kotak (kapitalisasi / nilai transaksi) & cakupan indeks |
| SET Market Statistics — Investor Type | Thailand | Panel aliran dana asing & statistik efek yang dijaminkan di akun margin |
| Infront Broker Statistics (Stockholm, Kopenhagen, Helsinki, Madrid, Toronto) | Eropa & Kanada | Ranking bar chart broker & pangsa pasar |
| World Federation of Exchanges statistics | Global | KPI ringkas: kapitalisasi, nilai, jumlah emiten |
| Konsep "Bloomberg + Tableau dengan LLM" (Kensho) & riset dashboard Gemini/Groq | AS & India | Tanya data dengan bahasa natural |

### Cara menjalankan
- Cara cepat: buka **index.html** langsung di browser (Chrome/Edge/Firefox). Semua fitur dashboard & AI Lokal berjalan.
- Mode PWA penuh (install + offline): jalankan **start-server.bat** (Windows) atau **start-server.sh** (Mac/Linux), lalu buka http://localhost:8080.

*Catatan: dashboard ini untuk tujuan edukasi/analisis data, bukan rekomendasi investasi. Nilai asing adalah estimasi (volume × harga penutupan).*`);
    const links = [['Finviz — Stock Market Maps', 'https://finviz.com/blog/new-stock-market-maps-for-market-cap-52-week-highs-lows-themes-and-insider-trading'], ['TradingView — Heatmaps', 'https://in.tradingview.com/support/solutions/43000766446'], ['SET Thailand — Market Statistics', 'https://www.set.or.th/en/market/statistics/'], ['Infront — Broker Statistics', 'https://infront-professional-terminal.helpcenter.infront.co/en/infront-professional-terminal/8.7.200/broker-statistics'], ['World Federation of Exchanges — Statistics', 'https://www.world-exchanges.org/our-work/statistics'], ['Compound — Financial Data Querying via LLMs', 'https://compound.vc/thesis/thesis/financial-data-querying-via-llms']];
    el('aboutContent').insertAdjacentHTML('beforeend', '<h3>Tautan referensi</h3><ul>' + links.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a></li>`).join('') + '</ul>');
  };

  // ---------- Tren IHSG & LQ45 (data harian, diperbarui otomatis oleh GitHub Actions) ----------
  const HIST = window.BEI_HISTORY || {};
  let trenRange = '6M';
  const RANGES = { '1M': 21, '3M': 63, '6M': 126, 'YTD': 'ytd', '1Y': 9999 };
  function rangeStart(dates, r) {
    if (r === 'ytd') { const y = dates[dates.length - 1].slice(0, 4); const i = dates.findIndex(d => d.startsWith(y)); return Math.max(0, i); }
    return Math.max(0, dates.length - 1 - r);
  }
  const retPct = (arr, i0) => { let a = null, b = null; for (let i = i0; i < arr.length; i++) if (arr[i] != null) { a = arr[i]; break; } for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) { b = arr[i]; break; } return a && b ? (b / a - 1) * 100 : null; };
  const lastVal = arr => { for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i]; return null; };
  const fmtTgl = s => { const [y, m, d] = s.split('-'); return `${+d} ${['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][+m]} ${y}`; };

  pages.tren = () => {
    const D = HIST.dates || [];
    if (D.length < 5) {
      el('trenBody').innerHTML = `<div class="card prose"><h3>Data tren belum tersedia</h3><p>Halaman ini diisi otomatis oleh <b>GitHub Actions</b> setiap hari bursa pukul 17.30 WIB, mengambil riwayat harga IHSG, saham LQ45, dan kurs USD/IDR dari Yahoo Finance.</p><p>Kalau baru saja di-deploy, buka tab <b>Actions</b> di repository GitHub, pilih <b>Update data &amp; deploy</b>, lalu klik <b>Run workflow</b>. Sekitar 2 menit kemudian halaman ini terisi.</p><p class="muted small">Status terakhir: ${esc(JSON.stringify(HIST.status || {}))}</p></div>`;
      return;
    }
    const N = D.length - 1, ih = HIST.ihsg;
    const prevI = (() => { for (let i = N - 1; i >= 0; i--) if (ih[i] != null) return ih[i]; return null; })();
    const chg1d = prevI ? (lastVal(ih) / prevI - 1) * 100 : null;
    const r = k => retPct(ih, rangeStart(D, RANGES[k]));
    const fx = HIST.usdidr || [];
    el('kpisTren').innerHTML = [
      kpi('IHSG terakhir', fmtNum(lastVal(ih), 2), `<span class="${pctClass(chg1d)}">${fmtPct(chg1d)}</span> · ${fmtTgl(D[N])}`),
      kpi('IHSG 1 bulan', `<span class="${pctClass(r('1M'))}">${fmtPct(r('1M'))}</span>`),
      kpi('IHSG YTD', `<span class="${pctClass(r('YTD'))}">${fmtPct(r('YTD'))}</span>`),
      kpi('IHSG 1 tahun', `<span class="${pctClass(r('1Y'))}">${fmtPct(r('1Y'))}</span>`),
      kpi('USD/IDR', fx.length ? 'Rp' + fmtNum(lastVal(fx), 0) : '–', fx.length ? `1 bulan ${fmtPct(retPct(fx, rangeStart(D, 21)))}` : ''),
      kpi('Data diperbarui', esc((HIST.updatedAt || '–').split(' ')[0]), esc((HIST.updatedAt || '').split(' ').slice(1).join(' ')) + ' · otomatis via GitHub Actions'),
    ].join('');
    el('trenRange').innerHTML = Object.keys(RANGES).map(k => `<button type="button" class="${k === trenRange ? 'on' : ''}" data-r="${k}">${k === '1M' ? '1B' : k === '3M' ? '3B' : k === '6M' ? '6B' : k === '1Y' ? '1T' : 'YTD'}</button>`).join('');
    el('trenRange').querySelectorAll('button').forEach(b => b.onclick = () => { trenRange = b.dataset.r; pages.tren(); });
    const i0 = rangeStart(D, RANGES[trenRange]);
    const dd = D.slice(i0), yy = ih.slice(i0);
    mk('chIhsg', { grid: { left: 8, right: 24, top: 20, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', formatter: p => `${fmtTgl(p[0].axisValue)}<br>IHSG <b>${fmtNum(p[0].value, 2)}</b>` },
      xAxis: { type: 'category', data: dd, boundaryGap: false, axisLabel: { formatter: v => fmtTgl(v).replace(/ \d{4}$/, '') } },
      yAxis: { type: 'value', scale: true, axisLabel: { formatter: v => fmtNum(v) } },
      series: [{ type: 'line', data: yy, symbol: 'none', connectNulls: true, lineStyle: { width: 2, color: series(0) }, areaStyle: { color: series(0), opacity: .1 } }] });
    if (fx.length) mk('chFx', { grid: { left: 8, right: 24, top: 20, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', formatter: p => `${fmtTgl(p[0].axisValue)}<br>USD/IDR <b>Rp${fmtNum(p[0].value, 0)}</b>` },
      xAxis: { type: 'category', data: dd, boundaryGap: false, axisLabel: { formatter: v => fmtTgl(v).replace(/ \d{4}$/, '') } },
      yAxis: { type: 'value', scale: true, axisLabel: { formatter: v => fmtNum(v) } },
      series: [{ type: 'line', data: fx.slice(i0), symbol: 'none', connectNulls: true, lineStyle: { width: 2, color: series(1) } }] });
    const rows = Object.entries(HIST.stocks || {}).map(([k, arr]) => ({ kode: k, s: byCode[k], last: lastVal(arr),
      r1: retPct(arr, rangeStart(D, 21)), r3: retPct(arr, rangeStart(D, 63)), ytd: retPct(arr, rangeStart(D, 'ytd')), r12: retPct(arr, 0), rr: retPct(arr, i0) }))
      .filter(x => x.rr != null);
    const sorted = [...rows].sort((a, b) => a.rr - b.rr);
    el('chLq45').style.height = Math.max(320, sorted.length * 18 + 40) + 'px';
    mk('chLq45', { grid: { left: 8, right: 48, top: 10, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `<b>${p[0].name}</b><br>Return ${fmtPct(p[0].value)}` },
      xAxis: { type: 'value', axisLabel: { formatter: v => v + '%' } }, yAxis: { type: 'category', data: sorted.map(x => x.kode) },
      series: [{ type: 'bar', barMaxWidth: 12, data: sorted.map(x => ({ value: +x.rr.toFixed(2), itemStyle: { color: x.rr >= 0 ? css('--up') : css('--down'), borderRadius: x.rr >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
        label: { show: true, position: 'right', fontSize: 10, color: css('--text-secondary'), formatter: p => fmtPct(p.value, 1) } }] },
      p => openStock(p.name));
    el('lq45Title').textContent = `Return saham LQ45 · periode ${trenRange === '1M' ? '1 bulan' : trenRange === '3M' ? '3 bulan' : trenRange === '6M' ? '6 bulan' : trenRange === 'YTD' ? 'YTD' : '1 tahun'}`;
    table('tblTren', [
      { key: 'kode', label: 'Saham', fmt: x => x.s ? codeCell(x.s) : `<span class="code">${x.kode}</span>` },
      { key: 'last', label: 'Harga terakhir', num: true, fmt: x => fmtNum(x.last) },
      { key: 'r1', label: '1 bulan', num: true, fmt: x => pctCell(x.r1) },
      { key: 'r3', label: '3 bulan', num: true, fmt: x => pctCell(x.r3) },
      { key: 'ytd', label: 'YTD', num: true, fmt: x => pctCell(x.ytd) },
      { key: 'r12', label: '1 tahun', num: true, fmt: x => pctCell(x.r12) },
    ], rows, { sortKey: 'ytd', onRow: x => x.s && openStock(x.kode) });
  };

  // ---------- Statistik Harian BEI (PDF IDX Daily Statistics) ----------
  const STATS = window.BEI_STATS || { days: [] };
  const SD = STATS.days || [];
  const SECT_EN = { A: 'Energi', B: 'Barang Baku', C: 'Perindustrian', D: 'Konsumen Primer', E: 'Konsumen Non-Primer', F: 'Kesehatan', G: 'Keuangan', H: 'Properti', I: 'Teknologi', J: 'Infrastruktur', K: 'Transportasi' };
  pages.statistik = () => {
    if (SD.length < 2) { el('statBody').innerHTML = '<div class="card prose"><h3>Statistik harian belum tersedia</h3><p>Jalankan <code>python tools/parse_daily_stats.py FOLDER_PDF</code> atau tunggu workflow GitHub Actions mengambil PDF IDX Daily Statistics terbaru.</p></div>'; return; }
    const L = SD[SD.length - 1], F0 = SD[0], dates = SD.map(d => d.date), lbl = d => fmtTgl(d).replace(/ \d{4}$/, '');
    const chgP = (L.ihsg / F0.prev - 1) * 100, nf = SD.reduce((a, d) => a + d.netForeign, 0);
    const avgVal = SD.reduce((a, d) => a + (d.valueRG ?? d.value), 0) / SD.length;
    el('statRangeLbl').textContent = `${SD.length} hari bursa · ${fmtTgl(F0.date)} – ${fmtTgl(L.date)}`;
    el('kpisStat').innerHTML = [
      kpi('IHSG penutupan', fmtNum(L.ihsg, 2), `<span class="${pctClass(L.pct)}">${fmtPct(L.pct)}</span> · ${fmtTgl(L.date)}`),
      kpi('IHSG selama periode', `<span class="${pctClass(chgP)}">${fmtPct(chgP)}</span>`, `dari ${fmtNum(F0.prev, 2)} · YTD ${fmtPct((L.indices['IDX Composite (IHSG)'] || [])[2])}`),
      kpi('Net asing periode', `<span class="${pctClass(nf)}">${fmtRp(nf * 1e9)}</span>`, `YTD ${fmtRp(L.netForeignYtd * 1e9)}`),
      kpi('Rata-rata nilai reguler', fmtRp(avgVal * 1e9), `per hari · ${SD.length} hari`),
      kpi('PER / PBV pasar', `${fmtNum(L.per, 2)}× / ${fmtNum(L.pbv, 2)}×`, `awal periode ${fmtNum(F0.per, 2)}× / ${fmtNum(F0.pbv, 2)}×`),
      kpi('USD/IDR (kurs BI)', 'Rp' + fmtNum(L.usdidr), `kapitalisasi ${fmtRp(L.mcap * 1e12)}`),
    ].join('');
    const up = css('--up'), dn = css('--down');
    mk('chStatIhsg', { grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' }, formatter: p => { const d = SD[p[0].dataIndex]; return `<b>${fmtTgl(d.date)}</b> · hari ke-${d.tradingDay}<br>Penutupan <b>${fmtNum(d.ihsg, 2)}</b> (${fmtPct(d.pct)})<br>Tertinggi ${fmtNum(d.high, 2)} · Terendah ${fmtNum(d.low, 2)}<br>Nilai ${fmtRp(d.value * 1e9)} · Net asing ${fmtRp(d.netForeign * 1e9)}`; } },
      xAxis: { type: 'category', data: dates, axisLabel: { formatter: lbl } }, yAxis: { type: 'value', scale: true, axisLabel: { formatter: v => fmtNum(v) } },
      series: [{ type: 'candlestick', data: SD.map(d => [d.prev, d.ihsg, d.low, d.high]), barMaxWidth: 14,
        itemStyle: { color: up, color0: dn, borderColor: up, borderColor0: dn } }] });
    mk('chStatForeign', { grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${fmtTgl(p[0].axisValue)}<br>Net asing <b>${fmtRp(p[0].value * 1e9)}</b>` },
      xAxis: { type: 'category', data: dates, axisLabel: { formatter: lbl } }, yAxis: { type: 'value', axisLabel: { formatter: v => fmtNum(v) } },
      series: [{ type: 'bar', barMaxWidth: 16, data: SD.map(d => ({ value: d.netForeign, itemStyle: { color: d.netForeign >= 0 ? up : dn, borderRadius: d.netForeign >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4] } })) }] });
    mk('chStatValue', { legend: { top: 0, left: 0 }, grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtRp(v * 1e9) },
      xAxis: { type: 'category', data: dates, axisLabel: { formatter: lbl } }, yAxis: { type: 'value', axisLabel: { formatter: v => fmtNum(v) } },
      series: [
        { name: 'Pasar reguler', type: 'bar', stack: 'v', barMaxWidth: 16, data: SD.map(d => d.valueRG ?? d.value), itemStyle: { color: series(0), borderColor: css('--surface-1'), borderWidth: 1 } },
        { name: 'Negosiasi & tunai', type: 'bar', stack: 'v', barMaxWidth: 16, data: SD.map(d => d.valueRG != null ? Math.max(0, +(d.value - d.valueRG).toFixed(1)) : 0), itemStyle: { color: series(1), borderRadius: [4, 4, 0, 0], borderColor: css('--surface-1'), borderWidth: 1 } }] });
    const keys = Object.keys(SECT_EN), heat = [];
    SD.forEach((d, i) => keys.forEach((k, j) => { const v = d.sectors[k]; if (v) heat.push({ value: [i, j, v[1]], itemStyle: { color: divColor(v[1], 3), borderColor: css('--surface-1'), borderWidth: 2, borderRadius: 3 } }); }));
    mk('chStatSector', { grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true },
      tooltip: { formatter: p => { const d = SD[p.value[0]], k = keys[p.value[1]], v = d.sectors[k]; return `<b>${SECT_EN[k]}</b> · ${fmtTgl(d.date)}<br>Indeks ${fmtNum(v[0], 2)}<br>Hari ini <b>${fmtPct(v[1])}</b> · YTD ${fmtPct(v[2])}`; } },
      xAxis: { type: 'category', data: dates, axisLabel: { formatter: lbl }, splitLine: { show: false } }, yAxis: { type: 'category', data: keys.map(k => SECT_EN[k]), inverse: true, splitLine: { show: false } },
      series: [{ type: 'heatmap', data: heat, label: { show: SD.length <= 25, fontSize: 9, color: '#111', formatter: p => fmtNum(p.value[2], 1) } }] });
    el('chStatSector').style.height = '380px'; charts.chStatSector.resize();
    const bNames = ['Naik > 2%', 'Naik 0–2%', 'Tetap', 'Turun 0–2%', 'Turun > 2%'];
    const bCol = [up, mix(css('--mid'), up, .45), css('--mid'), mix(css('--mid'), dn, .45), dn];
    mk('chStatBreadth', { legend: { top: 0, left: 0 }, grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: dates, axisLabel: { formatter: lbl } }, yAxis: { type: 'value' },
      series: bNames.map((n, i) => ({ name: n, type: 'bar', stack: 'b', barMaxWidth: 16, data: SD.map(d => d.breadth ? d.breadth[i] : null), itemStyle: { color: bCol[i], borderColor: css('--surface-1'), borderWidth: 1 } })) });
    const pts = {}; SD.forEach(d => [...(d.leaders || []), ...(d.laggards || [])].forEach(([k, v]) => (pts[k] = (pts[k] || 0) + v)));
    const mv = Object.entries(pts).sort((a, b) => b[1] - a[1]); const sel = [...mv.slice(0, 8), ...mv.slice(-8)].filter((x, i, a) => a.findIndex(y => y[0] === x[0]) === i).sort((a, b) => a[1] - b[1]);
    mk('chStatMovers', { grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `<b>${p[0].name}</b><br>${p[0].value > 0 ? '+' : ''}${fmtNum(p[0].value, 2)} poin IHSG` },
      xAxis: { type: 'value' }, yAxis: { type: 'category', data: sel.map(x => x[0]) },
      series: [{ type: 'bar', barMaxWidth: 12, data: sel.map(([, v]) => ({ value: +v.toFixed(2), itemStyle: { color: v >= 0 ? up : dn, borderRadius: v >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
        label: { show: true, position: 'right', fontSize: 10, color: css('--text-secondary'), formatter: p => fmtNum(p.value, 1) } }] }, p => byCode[p.name] && openStock(p.name));
    el('chStatMovers').style.height = Math.max(320, sel.length * 20 + 30) + 'px'; charts.chStatMovers.resize();
    const W = (SD.slice().reverse().find(d => d.world && d.world.Indonesia) || {}).world || {};
    const asean = ['Indonesia', 'Malaysia', 'Philippines', 'Singapore', 'Thailand', 'Vietnam'].filter(k => W[k]).map(k => [k, W[k][3]]).sort((a, b) => a[1] - b[1]);
    el('aseanDate').textContent = 'per ' + fmtTgl(L.date);
    mk('chStatAsean', { grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtPct(v) },
      xAxis: { type: 'value', axisLabel: { formatter: v => v + '%' } }, yAxis: { type: 'category', data: asean.map(x => ({ Indonesia: 'Indonesia', Malaysia: 'Malaysia', Philippines: 'Filipina', Singapore: 'Singapura', Thailand: 'Thailand', Vietnam: 'Vietnam' }[x[0]])) },
      series: [{ type: 'bar', barMaxWidth: 14, data: asean.map(([k, v]) => ({ value: v, itemStyle: { color: k === 'Indonesia' ? series(0) : css('--mid'), borderRadius: v >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
        label: { show: true, position: 'right', fontSize: 11, color: css('--text-secondary'), formatter: p => fmtPct(p.value, 1) } }] });
    mk('chStatVal', { legend: { top: 0, left: 0 }, grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      tooltip: { trigger: 'axis', valueFormatter: v => fmtNum(v, 2) + '×' },
      xAxis: { type: 'category', data: dates, boundaryGap: false, axisLabel: { formatter: lbl } }, yAxis: { type: 'value', scale: true },
      series: [{ name: 'PER', type: 'line', data: SD.map(d => d.per), symbol: 'none', lineStyle: { width: 2, color: series(0) }, itemStyle: { color: series(0) } }] });
    const EV = M.indexEval || {};
    if (EV.LQ45) {
      const L45 = EV.LQ45, P = EV.LQ45_prev, I80 = EV.IDX80;
      el('idxEvalLbl').textContent = `evaluasi ${L45.eval} · efektif ${L45.periode}`;
      const tag = (arr, cls) => arr && arr.length ? arr.map(k => `<span class="tag ${cls}">${k}</span>`).join('') : '<span class="muted small">–</span>';
      el('idxEvalChips').innerHTML = `<div><b>LQ45 ${esc(L45.eval)}</b> · keluar ${tag(L45.keluar, 'out')} masuk ${tag(L45.baru, 'in')}</div>` +
        (P ? `<div><b>LQ45 ${esc(P.eval)}</b> · keluar ${tag(P.keluar, 'out')} masuk ${tag(P.baru, 'in')}</div>` : '') +
        (I80 ? `<div><b>IDX80 ${esc(L45.eval)}</b> · keluar ${tag(I80.keluar, 'out')} masuk ${tag(I80.members.filter(m => /baru/i.test(m[3])).map(m => m[0]), 'in')}</div>` : '');
      const mem = L45.members.filter(m => m[2] != null);
      const bySec = {}; mem.forEach(m => { const s = byCode[m[0]]; const k = s ? s.sektorNama : 'Lainnya'; (bySec[k] = bySec[k] || []).push(m); });
      mk('chLqWeight', { tooltip: { formatter: p => p.data.ff !== undefined ? `<b>${p.name}</b> · ${esc(short((byCode[p.name] || {}).nama || ''))}<br>Bobot <b>${fmtNum(p.value, 2)}%</b><br>Free float ${fmtNum(p.data.ff * 100, 1)}% · ${esc(p.data.ket)}` : `<b>${esc(p.name)}</b><br>Total bobot ${fmtNum(p.value, 2)}%` },
        series: [{ type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, width: '100%', height: '100%', top: 0, left: 0,
          upperLabel: { show: true, height: 20, color: css('--text-primary'), fontWeight: 600, fontSize: 12 },
          label: { show: true, formatter: p => `${p.name}\n${fmtNum(p.value, 1)}%`, color: '#fff', fontSize: 11 },
          levels: [{ itemStyle: { borderColor: css('--surface-1'), borderWidth: 3, gapWidth: 3 } }, { itemStyle: { borderColor: css('--surface-2'), gapWidth: 1 }, upperLabel: { show: true } }],
          data: Object.entries(bySec).map(([k, arr]) => ({ name: k, children: arr.map(m => ({ name: m[0], value: m[2], ff: m[1], ket: m[3], itemStyle: { color: mix(css('--surface-2'), series(0), .45 + .55 * Math.min(1, m[2] / 8)) } })) })) }] },
        p => p.data && p.data.ff !== undefined && byCode[p.name] && openStock(p.name));
      el('chLqWeight').style.height = '380px'; charts.chLqWeight.resize();
    } else el('idxEvalCard').hidden = true;
    table('tblStat', [
      { key: 'date', label: 'Tanggal', fmt: d => fmtTgl(d.date), sort: d => d.date },
      { key: 'ihsg', label: 'IHSG', num: true, fmt: d => fmtNum(d.ihsg, 2) },
      { key: 'pct', label: '%', num: true, fmt: d => pctCell(d.pct) },
      { key: 'value', label: 'Nilai total', num: true, fmt: d => fmtRp(d.value * 1e9) },
      { key: 'freq', label: 'Frekuensi', num: true, fmt: d => fmtNum(d.freq * 1000) },
      { key: 'netForeign', label: 'Net asing', num: true, fmt: d => `<span class="${pctClass(d.netForeign)}">${fmtRp(d.netForeign * 1e9)}</span>` },
      { key: 'per', label: 'PER', num: true, fmt: d => fmtNum(d.per, 2) },
      { key: 'pbv', label: 'PBV', num: true, fmt: d => fmtNum(d.pbv, 2) },
      { key: 'usdidr', label: 'USD/IDR', num: true, fmt: d => fmtNum(d.usdidr) },
    ], SD, { sortKey: 'date' });
  };

  // ---------- Hero IHSG, ticker, status auto update ----------
  function nextUpdate(now = new Date()) {
    // jadwal workflow: Senin–Jumat 10.30 UTC (17.30 WIB)
    const d = new Date(now); d.setUTCHours(10, 30, 0, 0);
    if (d <= now) d.setUTCDate(d.getUTCDate() + 1);
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
    const w = new Date(d.getTime() + 7 * 3600e3);
    const hari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][w.getUTCDay()];
    return `${hari}, ${w.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][w.getUTCMonth()]} · 17.30 WIB (+cadangan)`;
  }
  const chip = (txt, cls = '') => `<span class="chip ${cls}">${txt}</span>`;
  function renderHero() {
    const D = HIST.dates || [], ih = HIST.ihsg || [];
    const has = D.length >= 5, hasS = SD.length >= 2;
    const useStats = hasS && (!has || SD[SD.length - 1].date >= D[D.length - 1]);
    if (has || hasS) {
      let last, c1, cAbs, tgl, chips;
      if (useStats) {
        const L = SD[SD.length - 1]; last = L.ihsg; c1 = L.pct; cAbs = L.chg; tgl = L.date;
        const per = (L.ihsg / SD[0].prev - 1) * 100;
        chips = [chip(`${SD.length} hari <b class="${pctClass(per)}">${fmtPct(per, 1)}</b>`), chip(`YTD <b class="${pctClass((L.indices['IDX Composite (IHSG)'] || [])[2])}">${fmtPct((L.indices['IDX Composite (IHSG)'] || [])[2], 1)}</b>`),
          chip(`Asing <b class="${pctClass(L.netForeign)}">${fmtRp(L.netForeign * 1e9)}</b>`), chip(`PER <b>${fmtNum(L.per, 2)}×</b>`), chip(`USD/IDR <b>${fmtNum(L.usdidr)}</b>`)].join('');
        el('heroLbl').textContent = 'IHSG · data resmi IDX Daily Statistics';
      } else {
        const N = D.length - 1; last = lastVal(ih); tgl = D[N];
        let prev = null; for (let i = N - 1; i >= 0; i--) if (ih[i] != null) { prev = ih[i]; break; }
        c1 = prev ? (last / prev - 1) * 100 : null; cAbs = prev ? last - prev : null;
        const r = k => retPct(ih, rangeStart(D, RANGES[k]));
        chips = ['1M', '3M', 'YTD', '1Y'].map(k => chip(`${{ '1M': '1B', '3M': '3B', YTD: 'YTD', '1Y': '1T' }[k]} <b class="${pctClass(r(k))}">${fmtPct(r(k), 1)}</b>`)).join('') +
          ((HIST.usdidr || []).length ? chip(`USD/IDR <b>${fmtNum(lastVal(HIST.usdidr), 0)}</b>`) : '');
      }
      el('heroVal').textContent = fmtNum(last, 2);
      el('heroSub').innerHTML = `<span class="${pctClass(c1)}">${cAbs >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(cAbs), 2)} (${fmtPct(c1)})</span> · penutupan ${fmtTgl(tgl)}${(HIST.estimated || []).includes(tgl) && !useStats ? ' · <em>perkiraan</em>' : ''}`;
      el('heroChips').innerHTML = chips;
      let xs, ys;
      if (has && D.length >= 60) { const i0 = rangeStart(D, 63); xs = D.slice(i0); ys = ih.slice(i0); }
      else if (hasS) { xs = SD.map(d => d.date); ys = SD.map(d => d.ihsg); }
      else { xs = D; ys = ih; }
      const firstY = ys.find(v => v != null), lastY = lastVal(ys);
      const col = lastY >= firstY ? css('--up') : css('--down');
      mk('chHeroSpark', { grid: { left: 0, right: 0, top: 6, bottom: 0 }, animation: false,
        tooltip: { trigger: 'axis', formatter: p => `${fmtTgl(p[0].axisValue)}<br>IHSG <b>${fmtNum(p[0].value, 2)}</b>` },
        xAxis: { type: 'category', data: xs, show: false, boundaryGap: false }, yAxis: { type: 'value', scale: true, show: false },
        series: [{ type: 'line', data: ys, symbol: 'none', connectNulls: true, lineStyle: { width: 2, color: col },
          areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: col + '55' }, { offset: 1, color: col + '00' }]) } }] });
      el('chHeroSpark').onclick = () => (location.hash = useStats ? 'statistik' : 'tren');
    } else {
      el('heroLbl').textContent = 'Kapitalisasi pasar BEI';
      el('heroVal').textContent = fmtRp(market.mcap);
      el('heroSub').innerHTML = `<span class="${pctClass(market.pct)}">${fmtPct(market.pct)}</span> vs hari sebelumnya · ${esc(M.asOf)}`;
      el('heroChips').innerHTML = chip('Grafik IHSG muncul setelah update otomatis pertama');
      el('chHeroSpark').innerHTML = '<div class="spark-empty">IHSG 3 bulan<br><small>menunggu update data</small></div>';
    }
    const st = Object.assign({}, M.RAW.updateStatus || {}, HIST.status || {});
    const shortD = t => String(t || '').replace(/ \d{4}$/, '');
    const yahooPx = M.source === 'yahoo';
    el('heroStatus').innerHTML = `<div class="hs-title">⟳ Auto update</div>
      <div class="hs-row"><span>Diperbarui</span><b>${esc(HIST.updatedAt || M.RAW.updatedAt || '–')}</b></div>
      <div class="hs-row"><span>Berikutnya</span><b>${nextUpdate()}</b></div>
      <div class="hs-row"><span>Harga saham</span>${chip(`● ${yahooPx ? 'Yahoo' : 'IDX'} · ${esc(shortD(M.asOf))}`, 'ok')}</div>
      <div class="hs-row"><span>Riwayat IHSG</span>${st.yahoo === 'ok' ? chip(`● Yahoo · ${esc(shortD(window.Insight.tgl(window.Insight.ihsg.date)))}`, 'ok') : chip('● pakai data terakhir', 'warn')}</div>
      <div class="hs-row"><span>Asing &amp; broker</span>${chip(`● IDX · ${esc(shortD(M.idxAsOf))}`, M.flowStale ? 'warn' : 'ok')}</div>
      <div class="hs-row"><span>Daily Statistics</span>${SD.length ? chip(`● ${SD.length} hari s.d. ${fmtTgl(SD[SD.length - 1].date).replace(/ \d{4}$/, '')}`, st.stats === 'ok' ? 'ok' : 'warn') : chip('● belum ada', 'warn')}</div>`;
    renderTicker();
  }
  function renderTicker() {
    const D = HIST.dates || [], H = HIST.stocks || {};
    let items;
    if (D.length >= 2 && Object.keys(H).length) {
      items = Object.entries(H).map(([k, a]) => { const n = a.length - 1; return { k, p: a[n], c: a[n - 1] ? (a[n] / a[n - 1] - 1) * 100 : 0 }; }).filter(x => x.p != null);
    } else items = stocks.filter(s => s.lq45).map(s => ({ k: s.kode, p: s.close, c: s.pct }));
    items.sort((a, b) => a.k.localeCompare(b.k));
    const html = items.map(x => `<a class="tk" href="#" data-k="${x.k}"><b>${x.k}</b> ${fmtNum(x.p)} <span class="${pctClass(x.c)}">${x.c > 0 ? '▲' : x.c < 0 ? '▼' : '■'} ${fmtPct(x.c)}</span></a>`).join('');
    const tr = el('tickerTrack'); tr.innerHTML = html + html;
    tr.style.animationDuration = Math.max(40, items.length * 2.2) + 's';
    tr.querySelectorAll('.tk').forEach(a => a.onclick = e => { e.preventDefault(); if (byCode[a.dataset.k]) openStock(a.dataset.k); });
  }
  // cek data baru tiap 15 menit selama aplikasi terbuka
  async function checkNewData() {
    if (!navigator.onLine || !location.protocol.startsWith('http')) return;
    try {
      const t = await fetch('data/history.js?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : '');
      const m = t.match(/"updatedAt":\s*"([^"]+)"/);
      if (m && m[1] !== HIST.updatedAt) el('newData').hidden = false;
    } catch { }
  }
  el('newDataBtn').onclick = () => location.reload();
  setInterval(checkNewData, 15 * 60e3);
  setTimeout(checkNewData, 20e3);

  // ---------- Catatan sumber data per halaman ----------
  function srcNote(page) {
    const n = el('srcNote'); if (!n) return;
    let t = '';
    if (M.flowStale) {
      if (page === 'asing' || page === 'broker') t = `Data ${page === 'asing' ? 'asing' : 'broker'} per <b>${esc(M.flowAsOf)}</b> (sumber IDX). IDX membatasi akses otomatis dari server cloud, jadi bagian ini diperbarui saat script laptop dijalankan atau file BEI diunggah.`;
      else if (['overview', 'sektor', 'screener'].includes(page)) t = `Harga &amp; volume per <b>${esc(M.asOf)}</b> dari Yahoo Finance (otomatis). Frekuensi dan data asing memakai data IDX terakhir (<b>${esc(M.flowAsOf)}</b>). Nilai transaksi adalah estimasi.`;
    }
    n.innerHTML = t ? `<span class="sn-ic">ⓘ</span><span>${t}</span>` : ''; n.hidden = !t;
  }

  // ---------- Router ----------
  function show(page) {
    if (!pages[page]) page = 'overview';
    document.querySelectorAll('.page').forEach(p => (p.hidden = p.id !== 'page-' + page));
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
    el('pageTitle').textContent = TITLES[page];
    srcNote(page);
    el('sidebar').classList.remove('open');
    if (!rendered.has(page)) { pages[page](); rendered.add(page); }
    else Object.values(charts).forEach(c => c.resize());
    scrollTo(0, 0);
  }
  addEventListener('hashchange', () => show(location.hash.slice(1)));
  el('menuBtn').onclick = () => el('sidebar').classList.toggle('open');
  el('themeBtn').onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('idxinsight.theme', root.dataset.theme); } catch { }
    Object.keys(charts).forEach(k => { charts[k].dispose(); delete charts[k]; });
    const cur = location.hash.slice(1) || 'overview';
    rendered.clear(); if (cur !== 'asisten') pages[cur] ? (pages[cur](), rendered.add(cur)) : 0; else rendered.add('asisten');
    if (!el('drawer').hidden) el('drawer').hidden = true;
  };
  el('asOf').textContent = M.asOf;
  if (M.RAW.updatedAt) { const u = el('updPill'); u.hidden = false; u.textContent = '⟳ Update ' + M.RAW.updatedAt; u.title = 'Data diperbarui otomatis oleh GitHub Actions. Status: ' + JSON.stringify(M.RAW.updateStatus || {}); }

  // ---------- PWA ----------
  const net = () => { el('netStatus').textContent = navigator.onLine ? '● Online' : '● Offline'; el('netStatus').classList.toggle('off', !navigator.onLine); };
  addEventListener('online', net); addEventListener('offline', net); net();
  let deferred;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; el('installBtn').hidden = false; });
  el('installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; el('installBtn').hidden = true; };
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });

  show(location.hash.slice(1) || 'overview');
  window.IDXApp = { openStock, sendChat };
})();
