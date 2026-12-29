/* insight.js — indikator turunan untuk Ringkasan Pasar & narasi AI
   ATM (Amati, Tiru, Modifikasi):
   - Sentimen pasar 5 komponen   -> fitur "Market Sentiment" Tuntun Sekuritas
   - Penggerak IHSG (poin indeks) -> "Top Movers" kontribusi IHSG
   - Breadth LQ45 di atas MA      -> panel "Market breadth" TradingView
   - Cara membaca pasar sore hari -> IHSG + foreign flow + nilai transaksi (gaya Stockbit) */
(function () {
  const { stocks, traded, market, fmtNum, fmtRp, fmtPct } = M;
  const H = window.BEI_HISTORY || {};
  const SD = (window.BEI_STATS || { days: [] }).days || [];
  const D = H.dates || [], IH = H.ihsg || [];
  const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const BLN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const tgl = s => { if (!s) return '–'; const [y, m, d] = s.split('-'); return `${+d} ${BLN[+m]} ${y}`; };

  // ---------- IHSG: pilih sumber paling baru (Yahoo history vs IDX Daily Statistics) ----------
  const series = [];
  D.forEach((d, i) => { if (IH[i] != null) series.push([d, IH[i]]); });
  const sdLast = SD.length ? SD[SD.length - 1] : null;
  if (sdLast && (!series.length || sdLast.date > series[series.length - 1][0])) {
    SD.forEach(x => { if (!series.length || x.date > series[series.length - 1][0]) series.push([x.date, x.ihsg]); });
  }
  const n = series.length;
  const val = n ? series[n - 1][1] : null, prevV = n > 1 ? series[n - 2][1] : null;
  const back = k => (n > k ? series[n - 1 - k][1] : null);
  const ret = k => (val && back(k) ? (val / back(k) - 1) * 100 : null);
  const ma = k => (n >= k ? mean(series.slice(n - k).map(x => x[1])) : null);
  const ma20 = ma(20), ma50 = ma(50);
  const yr = series.slice(-250).map(x => x[1]);
  const ihsg = {
    date: n ? series[n - 1][0] : null, val, prev: prevV,
    chg: val && prevV ? val - prevV : null, pct: ret(1),
    w1: ret(5), m1: ret(21), m3: ret(63),
    ma20, ma50, aboveMA20: ma20 ? val > ma20 : null, aboveMA50: ma50 ? val > ma50 : null,
    hi52: yr.length ? Math.max(...yr) : null, lo52: yr.length ? Math.min(...yr) : null,
    estimated: (H.estimated || []).includes(n ? series[n - 1][0] : ''),
    series,
  };
  ihsg.fromHi = ihsg.hi52 ? (val / ihsg.hi52 - 1) * 100 : null;

  // ---------- Breadth LQ45 dari riwayat harga ----------
  const lq = Object.entries(H.stocks || {}).map(([k, a]) => {
    const v = a.filter(x => x != null); const L = v.length;
    if (L < 21) return null;
    const last = v[L - 1], m20 = mean(v.slice(L - 20)), m50 = L >= 50 ? mean(v.slice(L - 50)) : null;
    const w = v.slice(-250);
    return { k, last, up20: last > m20, up50: m50 ? last > m50 : null, hi: last >= Math.max(...w), lo: last <= Math.min(...w) };
  }).filter(Boolean);
  const pctOf = f => lq.length ? lq.filter(f).length / lq.length * 100 : null;
  const lq45 = { n: lq.length, above20: pctOf(x => x.up20), above50: pctOf(x => x.up50), newHi: lq.filter(x => x.hi).length, newLo: lq.filter(x => x.lo).length };

  // ---------- Likuiditas vs rata-rata 20 hari (nilai reguler, IDX Daily Statistics) ----------
  const hist20 = SD.filter(x => x.date < (M.asOfISO || '9999')).slice(-20).map(x => (x.valueRG || x.value) * 1e9).filter(Boolean);
  const avg20 = mean(hist20);
  const todayVal = market.val; // GetStockSummary 'Value' = nilai pasar reguler
  const liquidity = { today: todayVal, avg20, ratio: avg20 ? todayVal / avg20 : null, estimated: M.source === 'yahoo' };

  // ---------- Penggerak IHSG: kontribusi poin dari perubahan kapitalisasi ----------
  const basePrev = ihsg.prev || (val && market.pct != null ? val / (1 + market.pct / 100) : null);
  const contrib = traded.map(s => ({ s, pts: market.mcapPrev && basePrev ? (s.mcap - s.mcapPrev) / market.mcapPrev * basePrev : 0 }))
    .filter(x => x.pts);
  const movers = {
    up: [...contrib].sort((a, b) => b.pts - a.pts).slice(0, 10),
    down: [...contrib].sort((a, b) => a.pts - b.pts).slice(0, 10),
  };

  // ---------- Sentimen pasar 0–100 ----------
  const comp = [];
  const add = (key, label, score, desc, w = 1, note = '') => { if (score != null && !isNaN(score)) comp.push({ key, label, score: Math.round(clamp(score)), desc, w, note }); };
  const adv = market.up + market.down;
  add('breadth', 'Breadth (naik vs turun)', adv ? market.up / adv * 100 : null, `${market.up} naik · ${market.down} turun`);
  add('momentum', 'Momentum IHSG vs MA20', ma20 ? 50 + (val / ma20 - 1) * 1000 : null, ma20 ? `IHSG ${fmtPct((val / ma20 - 1) * 100, 1)} dari MA20` : '');
  add('trend', 'Tren LQ45 (di atas MA20)', lq45.above20, lq45.n ? `${fmtNum(lq45.above20, 0)}% dari ${lq45.n} saham` : '');
  add('liquidity', 'Likuiditas vs rata-rata 20 hari', liquidity.ratio ? 50 + (liquidity.ratio - 1) * 100 : null, liquidity.ratio ? `${fmtNum(liquidity.ratio * 100, 0)}% dari rata-rata` : '', 1, liquidity.estimated ? 'nilai transaksi estimasi' : '');
  add('foreign', 'Aliran dana asing', 50 + market.fNet / 2e10, `net ${market.fNet >= 0 ? 'buy' : 'sell'} ${fmtRp(Math.abs(market.fNet))}`, M.flowStale ? 0.5 : 1, M.flowStale ? `data IDX ${M.flowAsOf}` : '');
  const wsum = comp.reduce((a, c) => a + c.w, 0);
  const score = wsum ? Math.round(comp.reduce((a, c) => a + c.score * c.w, 0) / wsum) : 50;
  const sentiment = { score, label: score >= 60 ? 'Positif' : score <= 40 ? 'Negatif' : 'Netral', comp };

  // ---------- Cara membaca kualitas pergerakan (IHSG + asing + transaksi) ----------
  function quality() {
    const up = (ihsg.pct ?? market.pct) >= 0;
    const ramai = liquidity.ratio ? liquidity.ratio >= 1 : null;
    if (M.flowStale) {
      if (ramai == null) return null;
      return up ? (ramai ? 'Kenaikan terjadi saat transaksi lebih ramai dari biasanya, tanda minat beli cukup luas.' : 'Kenaikan terjadi saat transaksi lebih sepi dari biasanya, jadi belum tentu bertahan.')
        : (ramai ? 'Penurunan terjadi saat transaksi ramai, tanda tekanan jual cukup kuat.' : 'Penurunan terjadi saat transaksi sepi, tekanan jualnya relatif terbatas.');
    }
    const buy = market.fNet >= 0;
    if (up && buy) return 'IHSG naik bersama net buy asing' + (ramai ? ' dan transaksi ramai, jadi kenaikannya tergolong berkualitas.' : ', meski transaksi belum terlalu ramai.');
    if (up && !buy) return 'IHSG naik tapi asing justru net sell, jadi waspadai pantulan semu.';
    if (!up && !buy) return 'IHSG turun dan asing net sell, tanda tekanan pasar masih kuat.';
    return 'IHSG turun walau asing net buy, ada akumulasi di tengah tekanan jual lokal.';
  }

  window.Insight = { ihsg, lq45, liquidity, movers, sentiment, quality, tgl };
})();
