/* ai-local.js — AI yang berjalan 100% di browser:
   K-Means clustering, deteksi anomali (robust z-score), AI scoring,
   generator narasi otomatis (NLG), dan mesin tanya-jawab berbasis intent. */
(function () {
  const { stocks, byCode, traded, market, sectors, brokers, margin, fmtNum, fmtRp, fmtPct, fmtBig, hhi } = M;

  // ---------- util statistik ----------
  const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) || 1; };
  const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

  // ---------- K-Means ----------
  const FEATS = [
    { key: 'logVal', label: 'Nilai transaksi (log)', f: s => Math.log10(s.val + 1) },
    { key: 'pct', label: 'Perubahan harga %', f: s => Math.max(-25, Math.min(35, s.pct)) },
    { key: 'logFreq', label: 'Frekuensi (log)', f: s => Math.log10((s.freq ?? s.freqIdx ?? 0) + 1) },
    { key: 'turn', label: 'Turnover (log)', f: s => Math.log10(s.turnover + 1e-4) },
    { key: 'foreign', label: 'Partisipasi asing', f: s => s.foreignPart },
  ];
  const universe = traded.filter(s => s.val > 0);
  const Xraw = universe.map(s => FEATS.map(F => F.f(s)));
  const mu = FEATS.map((_, j) => mean(Xraw.map(r => r[j])));
  const sd = FEATS.map((_, j) => std(Xraw.map(r => r[j])) || 1);
  const X = Xraw.map(r => r.map((v, j) => (v - mu[j]) / sd[j]));
  const d2 = (a, b) => a.reduce((t, v, i) => t + (v - b[i]) ** 2, 0);

  function kmeans(k, iters = 60) {
    const rand = rng(42 + k);
    const C = [X[Math.floor(rand() * X.length)].slice()];
    while (C.length < k) { // k-means++
      const dist = X.map(x => Math.min(...C.map(c => d2(x, c))));
      let r = rand() * dist.reduce((a, b) => a + b, 0), i = 0;
      while ((r -= dist[i]) > 0 && i < X.length - 1) i++;
      C.push(X[i].slice());
    }
    let lab = new Array(X.length).fill(0);
    for (let it = 0; it < iters; it++) {
      let moved = false;
      lab = X.map((x, i) => { let b = 0, bd = Infinity; C.forEach((c, j) => { const d = d2(x, c); if (d < bd) { bd = d; b = j; } }); if (b !== lab[i]) moved = true; return b; });
      for (let j = 0; j < k; j++) {
        const pts = X.filter((_, i) => lab[i] === j);
        if (pts.length) C[j] = FEATS.map((_, f) => mean(pts.map(p => p[f])));
      }
      if (!moved && it > 0) break;
    }
    const inertia = X.reduce((t, x, i) => t + d2(x, C[lab[i]]), 0);
    // penamaan klaster otomatis berdasarkan profil centroid (satuan z-score)
    const clusters = C.map((c, j) => {
      const members = universe.filter((_, i) => lab[i] === j);
      return { id: j, c, members, size: members.length, liq: c[0] + c[2] };
    });
    const liqs = clusters.map(c => c.liq), maxL = Math.max(...liqs), minL = Math.min(...liqs);
    const NAMES = {
      up: ['Momentum Naik', 'Harga naik tajam dibanding pasar — sering menjadi incaran trader jangka pendek.'],
      down: ['Tekanan Jual', 'Harga terkoreksi jauh lebih dalam dibanding pasar.'],
      big: ['Big Cap Likuid', 'Nilai & frekuensi transaksi tertinggi — saham penggerak pasar.'],
      thin: ['Kurang Likuid', 'Transaksi tipis dan jarang; risiko likuiditas tinggi.'],
      foreign: ['Favorit Asing', 'Partisipasi investor asing paling tinggi.'],
      turn: ['Turnover Tinggi', 'Perputaran saham tinggi relatif terhadap jumlah saham tercatat.'],
      mid: ['Likuiditas Menengah', 'Aktivitas transaksi sedang, pergerakan harga mendekati rata-rata pasar.'],
    };
    const usedN = {};
    clusters.forEach(cl => {
      const c = cl.c; let key;
      if (c[1] > 0.8) key = 'up'; else if (c[1] < -0.8) key = 'down';
      else if (cl.liq === maxL) key = 'big'; else if (cl.liq === minL) key = 'thin';
      else if (c[4] > 0.6) key = 'foreign'; else if (c[3] > 0.6) key = 'turn'; else key = 'mid';
      (usedN[key] = usedN[key] || []).push(cl);
      cl.name = NAMES[key][0]; cl.desc = NAMES[key][1];
    });
    Object.entries(usedN).forEach(([key, arr]) => {
      if (arr.length < 2) return;
      const m = key === 'up' ? c => c.c[1] : key === 'down' ? c => -c.c[1] : c => c.liq;
      arr.sort((a, b) => m(b) - m(a)).forEach((c, i) => (c.name += i === 0 ? ' (Kuat)' : arr.length > 2 ? ` (Moderat ${i})` : ' (Moderat)'));
    });
    clusters.forEach(c => {
      c.avgPct = mean(c.members.map(s => s.pct));
      c.val = c.members.reduce((a, s) => a + s.val, 0);
      c.avgForeign = mean(c.members.map(s => s.foreignPart)) * 100;
      c.top = [...c.members].sort((a, b) => b.val - a.val).slice(0, 6).map(s => s.kode);
    });
    const assign = {};
    universe.forEach((s, i) => (assign[s.kode] = lab[i]));
    return { k, clusters, assign, inertia };
  }

  // ---------- Anomali (robust z / MAD) ----------
  function robustZ(vals) {
    const m = median(vals), mad = median(vals.map(v => Math.abs(v - m))) || 1e-9;
    return vals.map(v => (0.6745 * (v - m)) / mad);
  }
  const tLog = universe.map(s => Math.log10(s.turnover + 1e-4));
  const zT = robustZ(tLog), zP = robustZ(universe.map(s => Math.abs(s.pct)));
  const anomalies = universe.map((s, i) => {
    const score = Math.max(zT[i], zP[i]);
    const why = [];
    if (zT[i] > 3.5) why.push('turnover ' + fmtNum(s.turnover, 2) + '% (tidak biasa)');
    if (zP[i] > 3.5) why.push('harga ' + fmtPct(s.pct));
    return { s, zT: zT[i], zP: zP[i], score, why };
  }).filter(a => a.score > 3.5).sort((a, b) => b.score - a.score);

  // ---------- Skor likuiditas ----------
  const pr = (arr, v) => arr.filter(x => x <= v).length / arr.length; // percentile rank
  const valsSorted = universe.map(s => s.val), freqs = universe.map(s => s.freq ?? s.freqIdx ?? 0);
  const scores = universe.map(s => {
    const pv = pr(valsSorted, s.val), pf = pr(freqs, s.freq ?? s.freqIdx ?? 0);
    const sp = s.spread == null ? 0 : Math.max(0, 1 - s.spread / 5);
    const score = Math.round(100 * (0.35 * pv + 0.25 * pf + 0.15 * sp + 0.1 * (s.margin ? 1 : 0) + 0.1 * (s.lq45 ? 1 : 0) + 0.05 * (s.hasLP ? 1 : 0)));
    return { s, score, grade: score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 50 ? 'C' : score >= 35 ? 'D' : 'E' };
  }).sort((a, b) => b.score - a.score);
  const scoreOf = Object.fromEntries(scores.map(x => [x.s.kode, x]));

  // ---------- Narasi otomatis (Natural Language Generation) ----------
  function narrative() {
    const I = window.Insight;
    const g = [...traded].sort((a, b) => b.pct - a.pct), l = [...traded].sort((a, b) => a.pct - b.pct);
    const act = [...traded].sort((a, b) => b.val - a.val);
    const secs = [...sectors].sort((a, b) => b.pct - a.pct);
    const fb = [...stocks].sort((a, b) => b.fNet - a.fNet), fs = [...stocks].sort((a, b) => a.fNet - b.fNet);
    const top5val = market.val ? act.slice(0, 5).reduce((a, s) => a + s.val, 0) / market.val * 100 : 0;
    const ml = margin[margin.length - 1], m0 = margin[0];
    const out = [];
    const x = I && I.ihsg;
    if (x && x.val) {
      const arah = x.pct > 0.5 ? 'menguat' : x.pct > 0 ? 'naik tipis' : x.pct > -0.5 ? 'turun tipis' : 'melemah';
      const ma = x.aboveMA20 == null ? '' : x.aboveMA20 && x.aboveMA50 ? ', masih di atas rata-rata 20 dan 50 hari' : x.aboveMA20 ? ', di atas rata-rata 20 hari tapi masih di bawah rata-rata 50 hari' : x.aboveMA50 === false ? ', di bawah rata-rata 20 dan 50 hari' : ', di bawah rata-rata 20 hari';
      out.push(`IHSG ${arah} **${fmtPct(x.pct)}** ke level **${fmtNum(x.val, 2)}** pada **${I.tgl(x.date)}**${x.estimated ? ' (perkiraan, data Yahoo untuk indeks belum terbit)' : ''}. Dalam sepekan IHSG ${fmtPct(x.w1, 1)} dan sebulan ${fmtPct(x.m1, 1)}${ma}.`);
    } else {
      out.push(`Pada perdagangan **${M.asOf}**, kapitalisasi pasar seluruh saham bergerak **${fmtPct(market.pct)}** menjadi **${fmtRp(market.mcap)}**.`);
    }
    if (I) {
      const S = I.sentiment;
      out.push(`Sentimen pasar **${S.label.toLowerCase()}** dengan skor **${S.score}/100**: **${market.up}** saham naik, **${market.down}** turun, dan **${market.flat}** tetap${I.lq45.n ? `, sementara **${fmtNum(I.lq45.above20, 0)}%** saham LQ45 berada di atas rata-rata 20 harinya` : ''}.`);
      const L = I.liquidity;
      out.push(`Nilai transaksi${L.estimated ? ' (estimasi dari volume Yahoo)' : ''} sekitar **${fmtRp(market.val)}**${L.ratio ? `, atau **${fmtNum(L.ratio * 100, 0)}%** dari rata-rata 20 hari` : ''}. Lima saham teraktif (${act.slice(0, 5).map(s => s.kode).join(', ')}) menyerap **${fmtNum(top5val, 1)}%** dari total nilai.`);
      const up = I.movers.up.slice(0, 3), dn = I.movers.down.slice(0, 3);
      if (up.length && dn.length) out.push(`Penggerak utama indeks: ${up.map(m => `**${m.s.kode}** (${m.pts > 0 ? '+' : ''}${fmtNum(m.pts, 1)} poin)`).join(', ')}. Penekan terbesar: ${dn.map(m => `**${m.s.kode}** (${fmtNum(m.pts, 1)} poin)`).join(', ')}.`);
    }
    out.push(`Sektor terkuat adalah **${secs[0].nama}** (${fmtPct(secs[0].pct)}), sedangkan **${secs[secs.length - 1].nama}** paling lemah (${fmtPct(secs[secs.length - 1].pct)}).`);
    if (M.flowStale) out.push(`Data asing terakhir dari IDX (**${M.flowAsOf}**) mencatat estimasi net ${market.fNet >= 0 ? 'buy' : 'sell'} **${fmtRp(Math.abs(market.fNet))}**, terbesar di **${fb[0].kode}** dan distribusi di **${fs[0].kode}**. Data asing hari ini belum tersedia karena IDX membatasi akses otomatis.`);
    else out.push(`Investor asing mencatat estimasi **net ${market.fNet >= 0 ? 'buy' : 'sell'} ${fmtRp(Math.abs(market.fNet))}**, dengan akumulasi terbesar di **${fb[0].kode}** (${fmtRp(fb[0].fNet)}) dan distribusi terbesar di **${fs[0].kode}** (${fmtRp(fs[0].fNet)}).`);
    const q = I && I.quality(); if (q) out.push(`**Cara membacanya:** ${q}`);
    out.push(`Top gainer **${g[0].kode}** (${fmtPct(g[0].pct)}), top loser **${l[0].kode}** (${fmtPct(l[0].pct)}); model deteksi anomali menandai **${anomalies.length}** saham dengan aktivitas tidak biasa.`);
    out.push(`Daftar efek margin ${ml.total >= m0.total ? 'bertambah' : 'berkurang'} dari **${m0.total}** (${m0.label}) menjadi **${ml.total}** efek (${ml.label}); bulan terakhir ada **${ml.baru.length}** efek baru dan **${ml.keluar.length}** keluar.`);
    return out;
  }

  // ---------- Markdown mini ----------
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function md(text) {
    const lines = esc(text).split('\n'); let html = '', inList = false, tbl = [];
    const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/(^|\s)\*(\S.*?)\*(?=\s|$)/g, '$1<i>$2</i>');
    const flushT = () => {
      if (!tbl.length) return;
      const rows = tbl.filter(r => !/^\|\s*:?-{2,}/.test(r)).map(r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
      html += '<table><thead><tr>' + rows[0].map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.slice(1).map(r => '<tr>' + r.map(c => `<td${/^[−+\-]?[\d.,]+\s?(%|T|M|jt|rb)?$|^Rp/.test(c) ? ' class="num"' : ''}>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      tbl = [];
    };
    for (const l of lines) {
      if (/^\s*\|/.test(l)) { if (inList) { html += '</ul>'; inList = false; } tbl.push(l.trim()); continue; }
      flushT();
      if (/^\s*[-*•]\s+/.test(l)) { if (!inList) { html += '<ul>'; inList = true; } html += '<li>' + inline(l.replace(/^\s*[-*•]\s+/, '')) + '</li>'; continue; }
      if (inList) { html += '</ul>'; inList = false; }
      if (/^#{1,4}\s/.test(l)) html += '<h3>' + inline(l.replace(/^#+\s/, '')) + '</h3>';
      else if (l.trim()) html += '<p>' + inline(l) + '</p>';
    }
    flushT(); if (inList) html += '</ul>';
    return html;
  }

  // ---------- Mesin tanya-jawab lokal (intent-based) ----------
  const tbl = (rows, head) => ['| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|', ...rows.map(r => '| ' + r.join(' | ') + ' |')].join('\n');
  const stockRow = s => [`**${s.kode}**`, s.nama.replace(/ Tbk\.?/, ''), fmtNum(s.close), fmtPct(s.pct), fmtRp(s.val)];
  const H = ['Kode', 'Nama', 'Harga', '%', 'Nilai'];
  const nFrom = (q, d = 10) => { const m = q.match(/\b(\d{1,2})\b/); return m ? Math.min(30, Math.max(1, +m[1])) : d; };

  function findTickers(q) {
    const words = q.toUpperCase().match(/\b[A-Z]{4}\b/g) || [];
    return [...new Set(words)].filter(w => byCode[w]);
  }
  function findSector(q) {
    const ql = q.toLowerCase();
    const alias = { energi: 'A', tambang: 'A', batubara: 'A', 'barang baku': 'B', material: 'B', industri: 'C', perindustrian: 'C', 'konsumen primer': 'D', 'non-primer': 'E', 'non primer': 'E', ritel: 'E', kesehatan: 'F', farmasi: 'F', rumah: 'F', bank: 'G', keuangan: 'G', perbankan: 'G', properti: 'H', 'real estat': 'H', teknologi: 'I', tech: 'I', infrastruktur: 'J', telekom: 'J', transportasi: 'K', logistik: 'K' };
    for (const [k, v] of Object.entries(alias)) if (ql.includes(k)) return v;
    return null;
  }

  function describeStock(s) {
    const sc = scoreOf[s.kode];
    const parts = [`### ${s.kode} — ${s.nama}`,
      `Sektor **${s.sektorNama}**, papan **${s.papan || '–'}**. Harga ditutup **${fmtNum(s.close)}** (${fmtPct(s.pct)}) dari ${fmtNum(s.prev)}; rentang ${fmtNum(s.low)}–${fmtNum(s.high)}.`,
      `Nilai transaksi **${fmtRp(s.val)}**, volume ${fmtBig(s.vol)} lembar${s.freq != null ? `, ${fmtNum(s.freq)} kali` : ''}. Kapitalisasi **${fmtRp(s.mcap)}**.`,
      `Asing${M.flowStale ? ` (data IDX ${M.flowAsOf})` : ''}: beli ${fmtBig(s.fBuy)} vs jual ${fmtBig(s.fSell)} lembar → estimasi **net ${s.fNet >= 0 ? 'buy' : 'sell'} ${fmtRp(Math.abs(s.fNet))}**.`,
      `Status: ${s.margin ? `**efek margin** (${M.lastMarginLabel})` : 'bukan efek margin'}${s.lq45 ? ', termasuk daftar **LQ45**' : ''}${s.hasLP ? ', memiliki **liquidity provider**' : ''}. Tercatat di daftar margin ${s.marginMonths.length}/${margin.length} bulan tahun 2026.`];
    if (sc) parts.push(`Skor likuiditas AI: **${sc.score}/100 (grade ${sc.grade})**.`);
    const an = anomalies.find(a => a.s.kode === s.kode);
    if (an) parts.push(`⚠️ Terdeteksi **anomali**: ${an.why.join(', ')}.`);
    return parts.join('\n');
  }

  function answer(q) {
    const ql = q.toLowerCase();
    const n = nFrom(q);
    const tick = findTickers(q);
    const sec = findSector(q);
    if (tick.length >= 2 && /banding|vs|versus|compare/.test(ql)) {
      const ss = tick.map(t => byCode[t]);
      return 'Perbandingan saham:\n' + tbl(ss.map(s => [`**${s.kode}**`, fmtNum(s.close), fmtPct(s.pct), fmtRp(s.val), fmtRp(s.mcap), fmtRp(s.fNet), (scoreOf[s.kode] || {}).score ?? '–']), ['Kode', 'Harga', '%', 'Nilai', 'Kapitalisasi', 'Net asing', 'Skor']);
    }
    if (tick.length) return tick.slice(0, 3).map(t => describeStock(byCode[t])).join('\n\n');
    if (/ihsg|tren|kurs|usd|rupiah/.test(ql)) {
      const H = window.BEI_HISTORY || {}, D = H.dates || [];
      if (D.length < 20) return 'Data tren IHSG belum tersedia. Data ini diisi otomatis oleh GitHub Actions setiap hari bursa.';
      const I = H.ihsg, n = D.length - 1, r = k => fmtPct((I[n] / I[Math.max(0, n - k)] - 1) * 100);
      const y = D.findIndex(d => d.startsWith(D[n].slice(0, 4)));
      return `IHSG ditutup **${fmtNum(I[n], 2)}** pada ${D[n]} (Yahoo Finance). Perubahan 1 bulan **${r(21)}**, 3 bulan **${r(63)}**, YTD **${fmtPct((I[n] / I[y] - 1) * 100)}**, dan sejak ${D[0]} **${fmtPct((I[n] / I[0] - 1) * 100)}**.` +
        ((H.usdidr || []).length ? ` Kurs USD/IDR terakhir **Rp${fmtNum(H.usdidr[n], 0)}**.` : '') + `\n\nData diperbarui otomatis: ${H.updatedAt || '–'}.`;
    }
    if (/broker|sekuritas|anggota bursa/.test(ql)) {
      const top = brokers.slice(0, n);
      return `Broker dengan nilai transaksi terbesar (${M.asOf}). Nilai broker menghitung sisi beli + jual, total ${fmtRp(M.brokerTotal)}. Indeks konsentrasi HHI = **${fmtNum(hhi, 0)}** (${hhi < 1500 ? 'pasar tidak terkonsentrasi' : hhi < 2500 ? 'cukup terkonsentrasi' : 'sangat terkonsentrasi'}).\n` +
        tbl(top.map(b => [b.rank, `**${b.kode}**`, b.nama, fmtRp(b.val), fmtNum(b.share, 2) + '%', fmtNum(b.freq)]), ['#', 'Kode', 'Nama', 'Nilai', 'Pangsa', 'Frek']);
    }
    if (/asing|foreign/.test(ql)) {
      const sell = /jual|sell|lepas|distribusi/.test(ql);
      const pool = sec ? stocks.filter(s => s.sektor === sec) : stocks;
      const arr = [...pool].sort((a, b) => sell ? a.fNet - b.fNet : b.fNet - a.fNet).slice(0, n);
      return `Estimasi **net ${sell ? 'sell' : 'buy'} asing** terbesar${sec ? ' di sektor ' + M.SECT[sec] : ''}. Total pasar: net ${market.fNet >= 0 ? 'buy' : 'sell'} ${fmtRp(Math.abs(market.fNet))}, partisipasi asing ±${fmtNum(market.foreignShare, 1)}% dari nilai transaksi.\n` +
        tbl(arr.map(s => [`**${s.kode}**`, s.nama.replace(/ Tbk\.?/, ''), fmtPct(s.pct), fmtRp(s.fNet)]), ['Kode', 'Nama', '%', 'Net asing']);
    }
    if (/margin|short/.test(ql)) {
      const ml = margin[margin.length - 1];
      if (/short/.test(ql)) {
        const ss = margin.filter(m => m.short.length);
        return ss.length ? `Efek short selling hanya muncul di **${ss.map(m => m.label).join(', ')}**: ${ss[0].short.join(', ')}. Pada ${ml.label} kelimanya dikeluarkan dari daftar short selling (${ml.ssKeluar.join(', ')}), sehingga saat ini **tidak ada** efek yang dapat ditransaksikan secara short selling.` : 'Tidak ada efek short selling pada periode data.';
      }
      return `Jumlah efek margin per bulan 2026:\n` + tbl(margin.map(m => [m.label, m.total, m.saham, m.etf, m.baru.length, m.keluar.length]), ['Bulan', 'Total', 'Saham', 'ETF', 'Baru', 'Keluar']) +
        `\nEfek baru ${ml.label}: ${ml.baru.join(', ') || '–'}.\nKeluar ${ml.label}: ${ml.keluar.join(', ') || '–'}.`;
    }
    if (/anomali|aneh|tidak biasa|unusual|uma/.test(ql))
      return `Model robust z-score menemukan **${anomalies.length}** saham beraktivitas tidak biasa. Teratas:\n` + tbl(anomalies.slice(0, n).map(a => [`**${a.s.kode}**`, fmtPct(a.s.pct), fmtNum(a.s.turnover, 2) + '%', fmtNum(a.score, 1), a.why.join('; ')]), ['Kode', '%', 'Turnover', 'Skor', 'Alasan']);
    if (/klaster|cluster|segmen/.test(ql)) {
      const km = kmeans(4);
      return 'Hasil K-Means (k=4):\n' + km.clusters.map(c => `- **${c.name}** — ${c.size} saham, rata-rata ${fmtPct(c.avgPct)}; contoh: ${c.top.join(', ')}. ${c.desc}`).join('\n');
    }
    if (/sektor|sector/.test(ql) && !sec) {
      const arr = [...sectors].sort((a, b) => b.pct - a.pct);
      return 'Kinerja sektor (bobot kapitalisasi):\n' + tbl(arr.map(s => [s.nama, fmtPct(s.pct), fmtRp(s.val), fmtRp(s.mcap), `${s.up}/${s.flat}/${s.down}`]), ['Sektor', '%', 'Nilai', 'Kapitalisasi', 'Naik/Tetap/Turun']);
    }
    let pool = sec ? traded.filter(s => s.sektor === sec) : traded;
    if (/lq45/.test(ql)) pool = pool.filter(s => s.lq45);
    const scope = (sec ? ' di sektor **' + M.SECT[sec] + '**' : '') + (/lq45/.test(ql) ? ' (LQ45)' : '');
    if (/gainer|naik|menguat|terbaik|top/.test(ql) && !/nilai|aktif|ramai/.test(ql))
      return `Saham dengan kenaikan tertinggi${scope}:\n` + tbl([...pool].sort((a, b) => b.pct - a.pct).slice(0, n).map(stockRow), H);
    if (/loser|turun|melemah|anjlok|terburuk/.test(ql))
      return `Saham dengan penurunan terdalam${scope}:\n` + tbl([...pool].sort((a, b) => a.pct - b.pct).slice(0, n).map(stockRow), H);
    if (/nilai|aktif|ramai|likuid|transaksi/.test(ql))
      return `Saham teraktif berdasarkan nilai${scope}:\n` + tbl([...pool].sort((a, b) => b.val - a.val).slice(0, n).map(stockRow), H);
    if (/kapitalisasi|market cap|terbesar|big cap/.test(ql))
      return `Saham dengan kapitalisasi terbesar${scope}:\n` + tbl([...(sec ? stocks.filter(s => s.sektor === sec) : stocks)].sort((a, b) => b.mcap - a.mcap).slice(0, n).map(s => [`**${s.kode}**`, s.nama.replace(/ Tbk\.?/, ''), fmtNum(s.close), fmtPct(s.pct), fmtRp(s.mcap)]), ['Kode', 'Nama', 'Harga', '%', 'Kapitalisasi']);
    if (/skor|likuiditas|rekomendasi|bagus/.test(ql))
      return `Saham dengan skor likuiditas AI tertinggi${scope} (bukan rekomendasi beli/jual):\n` + tbl(scores.filter(x => !sec || x.s.sektor === sec).slice(0, n).map(x => [`**${x.s.kode}**`, x.s.sektorNama, x.score, x.grade]), ['Kode', 'Sektor', 'Skor', 'Grade']);
    if (sec) { const s = sectors.find(x => x.kode === sec); return `Sektor **${s.nama}**: ${s.n} emiten, kapitalisasi ${fmtRp(s.mcap)} (${fmtPct(s.pct)}), nilai transaksi ${fmtRp(s.val)}, naik/tetap/turun ${s.up}/${s.flat}/${s.down}, net asing ${fmtRp(s.fNet)}.\nTeraktif:\n` + tbl(pool.sort((a, b) => b.val - a.val).slice(0, 5).map(stockRow), H); }
    if (/ringkas|kondisi|pasar|summary|hari ini|gimana|bagaimana/.test(ql)) return narrative().join('\n\n');
    return 'Saya belum menangkap maksud pertanyaannya. Coba tanyakan misalnya:\n- "top 10 gainers sektor energi"\n- "saham apa yang paling banyak dijual asing?"\n- "bandingkan BBCA vs BBRI"\n- "broker terbesar"\n- "berapa efek margin bulan ini?"\n- "saham dengan aktivitas tidak biasa"\n\nAtau isi API key LLM di panel pengaturan untuk pertanyaan bebas.';
  }

  window.AILocal = { FEATS, universe, kmeans, anomalies, scores, scoreOf, narrative, md, answer, findTickers, describeStock };
})();
