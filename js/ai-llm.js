/* ai-llm.js — konektor Large Language Model (Gemini, Groq, OpenAI, OpenRouter, Claude).
   Pola "retrieval-augmented": dashboard menyusun konteks data ringkas (+ detail saham yang
   disebut di pertanyaan), lalu LLM menjawab hanya berdasarkan konteks itu. */
(function () {
  const { stocks, byCode, traded, market, sectors, brokers, margin, fmtNum, fmtRp, fmtPct } = M;

  const PROVIDERS = {
    local: { label: 'AI Lokal' },
    gemini: { label: 'Google Gemini', model: 'gemini-flash-latest', keyUrl: 'https://aistudio.google.com/apikey' },
    groq: { label: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys' },
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyUrl: 'https://platform.openai.com/api-keys' },
    openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', keyUrl: 'https://openrouter.ai/keys' },
    anthropic: { label: 'Anthropic Claude', model: 'claude-haiku-5-5', keyUrl: 'https://console.anthropic.com/' },
  };

  const LS = 'idxinsight.ai';
  const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
  const save = cfg => { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch { /* storage diblokir */ } };

  const compact = s => `${s.kode}|${s.nama}|${s.sektorNama}|close ${s.close}|${fmtPct(s.pct)}|nilai ${fmtRp(s.val)}|mcap ${fmtRp(s.mcap)}|net asing ${fmtRp(s.fNet)}`;

  function buildContext(question) {
    const top = (arr, f, n = 10) => [...arr].sort(f).slice(0, n).map(compact).join('\n');
    const tick = AILocal.findTickers(question);
    const km = AILocal.kmeans(4);
    const lines = [
      `TANGGAL DATA: ${M.asOf} (${M.source === 'yahoo' ? `harga & volume dari Yahoo Finance; nilai transaksi estimasi; data asing, frekuensi & broker dari IDX per ${M.flowAsOf}` : 'Ringkasan Saham & Broker BEI'}).`,
      window.Insight ? `SENTIMEN: ${Insight.sentiment.label} (${Insight.sentiment.score}/100). IHSG ${fmtNum(Insight.ihsg.val, 2)} (${fmtPct(Insight.ihsg.pct)}; 1 minggu ${fmtPct(Insight.ihsg.w1, 1)}; 1 bulan ${fmtPct(Insight.ihsg.m1, 1)}). Penggerak: ${Insight.movers.up.slice(0, 5).map(m => m.s.kode + ' ' + fmtNum(m.pts, 1) + ' poin').join(', ')}. Penekan: ${Insight.movers.down.slice(0, 5).map(m => m.s.kode + ' ' + fmtNum(m.pts, 1) + ' poin').join(', ')}.` : '',
      `PASAR: ${market.count} saham, ${market.traded} ditransaksikan. Kapitalisasi ${fmtRp(market.mcap)} (${fmtPct(market.pct)} vs hari sebelumnya). Nilai ${fmtRp(market.val)}, volume ${fmtNum(market.vol)} lembar, frekuensi ${market.freq == null ? 'n/a' : fmtNum(market.freq)}. Naik ${market.up}, turun ${market.down}, tetap ${market.flat}. Estimasi net asing ${fmtRp(market.fNet)}.`,
      'SEKTOR (nama|%|nilai|mcap|naik/tetap/turun|net asing):',
      ...sectors.map(s => `${s.nama}|${fmtPct(s.pct)}|${fmtRp(s.val)}|${fmtRp(s.mcap)}|${s.up}/${s.flat}/${s.down}|${fmtRp(s.fNet)}`),
      'TOP GAINERS:', top(traded, (a, b) => b.pct - a.pct),
      'TOP LOSERS:', top(traded, (a, b) => a.pct - b.pct),
      'TERAKTIF (nilai):', top(traded, (a, b) => b.val - a.val),
      'KAPITALISASI TERBESAR:', top(stocks, (a, b) => b.mcap - a.mcap),
      'NET BUY ASING:', top(stocks, (a, b) => b.fNet - a.fNet, 8),
      'NET SELL ASING:', top(stocks, (a, b) => a.fNet - b.fNet, 8),
      'BROKER TOP 10 (kode|nama|nilai beli+jual|pangsa|frek):',
      ...brokers.slice(0, 10).map(b => `${b.kode}|${b.nama}|${fmtRp(b.val)}|${fmtNum(b.share, 2)}%|${b.freq}`),
      'DAFTAR EFEK MARGIN 2026 (bulan|total|baru|keluar):',
      ...margin.map(m => `${m.label}|${m.total}|${m.baru.length} (${m.baru.slice(0, 12).join(',')})|${m.keluar.length} (${m.keluar.join(',')})`),
      `SHORT SELLING: ${margin.filter(m => m.short.length).map(m => m.label + ' = ' + m.short.join(',')).join('; ') || '-'}; ${margin[margin.length - 1].label}: ${margin[margin.length - 1].short.join(',') || 'tidak ada'}.`,
      ...(M.indexEval.LQ45 ? [`EVALUASI LQ45 (${M.indexEval.LQ45.eval}, efektif ${M.indexEval.LQ45.periode}): keluar ${M.indexEval.LQ45.keluar.join(',')}; baru ${(M.indexEval.LQ45.baru || []).join(',') || '-'}. Bobot terbesar: ${[...M.indexEval.LQ45.members].sort((a, b) => b[2] - a[2]).slice(0, 8).map(m => m[0] + ' ' + m[2] + '%').join(', ')}.`] : []),
      'KLASTER K-MEANS (k=4):', ...km.clusters.map(c => `${c.name}: ${c.size} saham, contoh ${c.top.join(',')}`),
      'ANOMALI TERATAS:', ...AILocal.anomalies.slice(0, 8).map(a => `${a.s.kode} ${a.why.join('; ')}`),
    ];
    const H = window.BEI_HISTORY || {};
    if ((H.dates || []).length > 20) {
      const D = H.dates, I = H.ihsg, n = D.length - 1, at = k => I[Math.max(0, n - k)];
      lines.push(`TREN IHSG (Yahoo Finance, s.d. ${D[n]}): penutupan ${I[n]}; 1 bulan lalu ${at(21)}; 3 bulan lalu ${at(63)}; awal periode (${D[0]}) ${I[0]}. USD/IDR terakhir ${(H.usdidr || [])[n] ?? '-'}.`);
    }
    if (tick.length) {
      lines.push('DETAIL SAHAM YANG DITANYAKAN:');
      tick.slice(0, 5).forEach(t => {
        const s = byCode[t];
        lines.push(`${compact(s)}|prev ${s.prev}|open ${s.open}|high ${s.high}|low ${s.low}|vol ${s.vol}|frek ${s.freq}|beli asing ${s.fBuy} lbr|jual asing ${s.fSell} lbr|bid ${s.bid}/${s.bidVol}|offer ${s.offer}/${s.offerVol}|papan ${s.papan}|LQ45 ${s.lq45 ? 'ya' : 'tidak'}|margin bulan ${s.marginMonths.join(',')}|LP ${s.hasLP ? 'ya' : 'tidak'}|skor likuiditas ${(AILocal.scoreOf[t] || {}).score ?? '-'}`);
      });
    }
    return lines.join('\n');
  }

  const SYSTEM = `Kamu adalah analis Business Intelligence pasar modal Indonesia di dashboard "IDX Insight AI".
Jawab dalam Bahasa Indonesia yang ringkas dan jelas. Gunakan HANYA data pada KONTEKS; jika data tidak tersedia katakan terus terang.
Format: paragraf pendek, bullet, atau tabel markdown sederhana. Sebutkan angka dengan satuan (Rp, %, T = triliun, M = miliar).
Jangan memberi rekomendasi beli/jual; boleh memberi interpretasi data dan catatan risiko.`;

  async function ask(cfg, history, question) {
    const ctx = buildContext(question);
    const userMsg = `KONTEKS DATA:\n${ctx}\n\nPERTANYAAN: ${question}`;
    const msgs = [...history.slice(-6), { role: 'user', content: userMsg }];
    const p = cfg.provider, key = cfg.key, model = cfg.model || PROVIDERS[p].model;
    let res, data;
    if (p === 'gemini') {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: msgs.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { temperature: 0.3 },
        }),
      });
      data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || res.statusText);
      return data.candidates?.[0]?.content?.parts?.map(x => x.text).join('') || '(jawaban kosong)';
    }
    if (p === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model, max_tokens: 1200, system: SYSTEM, messages: msgs }),
      });
      data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || res.statusText);
      return data.content?.map(x => x.text || '').join('') || '(jawaban kosong)';
    }
    // OpenAI-compatible: openai, groq, openrouter
    res = await fetch(PROVIDERS[p].base + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, temperature: 0.3, messages: [{ role: 'system', content: SYSTEM }, ...msgs] }),
    });
    data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || res.statusText);
    return data.choices?.[0]?.message?.content || '(jawaban kosong)';
  }

  async function listModels(cfg) {
    const p = cfg.provider, key = cfg.key;
    if (p === 'gemini') {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
      const d = await r.json(); if (!r.ok) throw new Error(d.error?.message || r.statusText);
      return (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''));
    }
    if (p === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
      const d = await r.json(); if (!r.ok) throw new Error(d.error?.message || r.statusText);
      return (d.data || []).map(m => m.id);
    }
    if (PROVIDERS[p].base) {
      const r = await fetch(PROVIDERS[p].base + '/models', { headers: { Authorization: 'Bearer ' + key } });
      const d = await r.json(); if (!r.ok) throw new Error(d.error?.message || r.statusText);
      return (d.data || []).map(m => m.id).sort();
    }
    return [];
  }

  window.AILLM = { PROVIDERS, load, save, ask, listModels, buildContext };
})();
