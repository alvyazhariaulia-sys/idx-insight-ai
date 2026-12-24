/* model.js — mengubah data mentah BEI menjadi model analitik */
(function () {
  const RAW = window.BEI_DATA;
  const cols = RAW.stockCols;
  const SECT = RAW.sectors;

  const LAST_M = Math.max(...(RAW.margin || [{ m: 11 }]).map(m => m.m));
  const BULAN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const stocks = RAW.stocks.map(r => {
    const o = {};
    cols.forEach((c, i) => (o[c] = r[i]));
    o.sektorNama = SECT[o.sektor] || 'Lainnya';
    o.prev = +o.prev || 0;
    o.close = +o.close || o.prev;
    o.chg = o.close - o.prev;
    o.pct = o.prev ? (o.chg / o.prev) * 100 : 0;
    o.traded = (o.freq || 0) > 0;
    o.mcap = o.close * (o.shares || 0);
    o.mcapPrev = o.prev * (o.shares || 0);
    o.fNetVol = (o.fBuy || 0) - (o.fSell || 0);
    o.fNet = o.fNetVol * o.close;
    o.fBuyVal = (o.fBuy || 0) * o.close;
    o.fSellVal = (o.fSell || 0) * o.close;
    o.turnover = o.shares ? (o.vol / o.shares) * 100 : 0;          // % saham tercatat
    o.foreignPart = o.vol ? ((o.fBuy || 0) + (o.fSell || 0)) / (2 * o.vol) : 0;
    o.spread = o.bid > 0 && o.offer > 0 ? ((o.offer - o.bid) / ((o.offer + o.bid) / 2)) * 100 : null;
    o.margin = (o.marginMonths || []).includes(LAST_M);
    o.hasLP = o.lp !== null && o.lp !== undefined;
    o.range = o.prev && o.high && o.low ? ((o.high - o.low) / o.prev) * 100 : 0;
    return o;
  });
  const byCode = Object.fromEntries(stocks.map(s => [s.kode, s]));

  const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
  const traded = stocks.filter(s => s.traded);

  const market = {
    count: stocks.length,
    traded: traded.length,
    val: sum(stocks, s => s.val),
    vol: sum(stocks, s => s.vol),
    freq: sum(stocks, s => s.freq),
    mcap: sum(stocks, s => s.mcap),
    mcapPrev: sum(stocks, s => s.mcapPrev),
    nrVal: sum(stocks, s => s.nrVal),
    up: traded.filter(s => s.chg > 0).length,
    down: traded.filter(s => s.chg < 0).length,
    flat: traded.filter(s => s.chg === 0).length,
    notTraded: stocks.length - traded.length,
    fBuy: sum(stocks, s => s.fBuyVal),
    fSell: sum(stocks, s => s.fSellVal),
  };
  market.pct = market.mcapPrev ? (market.mcap / market.mcapPrev - 1) * 100 : 0;
  market.fNet = market.fBuy - market.fSell;
  market.foreignShare = market.val ? (market.fBuy + market.fSell) / (2 * market.val) * 100 : 0;

  const sectors = Object.keys(SECT).map(k => {
    const ss = stocks.filter(s => s.sektor === k);
    const tr = ss.filter(s => s.traded);
    const mcap = sum(ss, s => s.mcap), mcapPrev = sum(ss, s => s.mcapPrev);
    return {
      kode: k, nama: SECT[k], n: ss.length,
      mcap, val: sum(ss, s => s.val), vol: sum(ss, s => s.vol), freq: sum(ss, s => s.freq),
      pct: mcapPrev ? (mcap / mcapPrev - 1) * 100 : 0,
      up: tr.filter(s => s.chg > 0).length, down: tr.filter(s => s.chg < 0).length, flat: tr.filter(s => s.chg === 0).length,
      fNet: sum(ss, s => s.fNet), margin: ss.filter(s => s.margin).length,
    };
  });

  const brokerTotal = RAW.brokers.reduce((a, b) => a + (b[3] || 0), 0);
  const brokers = RAW.brokers.map(b => ({
    kode: b[0], nama: b[1], vol: b[2] || 0, val: b[3] || 0, freq: b[4] || 0,
    share: brokerTotal ? (b[3] / brokerTotal) * 100 : 0,
    avgOrder: b[4] ? b[3] / b[4] : 0,
  })).sort((a, b) => b.val - a.val);
  brokers.forEach((b, i) => (b.rank = i + 1));
  const hhi = brokers.reduce((a, b) => a + b.share * b.share, 0);

  // formatters
  const fmtNum = (n, d = 0) => (n == null || isNaN(n)) ? '–' : n.toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });
  const fmtRp = n => {
    if (n == null || isNaN(n)) return '–';
    const a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 1e12) return s + 'Rp' + fmtNum(a / 1e12, 2) + ' T';
    if (a >= 1e9) return s + 'Rp' + fmtNum(a / 1e9, 1) + ' M';
    if (a >= 1e6) return s + 'Rp' + fmtNum(a / 1e6, 1) + ' jt';
    return s + 'Rp' + fmtNum(a, 0);
  };
  const fmtBig = n => {
    const a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 1e12) return s + fmtNum(a / 1e12, 2) + ' T';
    if (a >= 1e9) return s + fmtNum(a / 1e9, 2) + ' M';
    if (a >= 1e6) return s + fmtNum(a / 1e6, 1) + ' jt';
    if (a >= 1e3) return s + fmtNum(a / 1e3, 1) + ' rb';
    return s + fmtNum(a, 0);
  };
  const fmtPct = (n, d = 2) => (n == null || isNaN(n)) ? '–' : (n > 0 ? '+' : n < 0 ? '−' : '') + fmtNum(Math.abs(n), d) + '%';

  window.M = {
    RAW, SECT, stocks, byCode, traded, market, sectors, brokers, brokerTotal, hhi,
    margin: RAW.margin, asOf: RAW.asOf, lastMarginM: LAST_M, lastMarginLabel: BULAN[LAST_M] + ' 2026', indexEval: RAW.indexEval || {}, lpCount: RAW.lpCount,
    fmtNum, fmtRp, fmtBig, fmtPct, sum,
  };
})();
