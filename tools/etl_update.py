"""Perbarui data/data.js dari file resmi BEI terbaru.

Pemakaian (semua argumen opsional, isi yang tersedia saja):
  python tools/etl_update.py --saham Ringkasan_Saham-YYYYMMDD.xlsx --broker Ringkasan_Broker-YYYYMMDD.xlsx \
      --daftar Daftar_Saham-YYYYMMDD.xlsx --lp Daftar_Efek_Liquidity_Provider-YYYYMMDD.xlsx \
      --margin Lamp_Peng_Margin_<Bulan>.xlsx --bulan 12 \
      --lq45 "Lamp LQ45.xlsx" --idx80 "Lamp IDX80.xlsx" --eval "Insidental Nov 2026" \
      --lq45-prev "Lamp LQ45 mayor.xlsx" --eval-prev "Mayor Okt 2026"
Data yang tidak diberikan tetap memakai isi data.js lama.
"""
import argparse, json, os, re
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JS = os.path.join(ROOT, 'data', 'data.js')
BLN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
CODE = re.compile(r'^[A-Z][A-Z0-9\-]{2,9}$')


def rows(p):
    wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
    return list(wb.worksheets[0].iter_rows(values_only=True))


def read_js():
    t = open(DATA_JS, encoding='utf-8').read()
    return json.loads(t[t.index('=') + 1:].rstrip().rstrip(';'))


def codes(ws):
    out, sec = [], 0
    for row in ws.iter_rows(values_only=True):
        cells = list(row)
        if any(isinstance(c, str) and 'Shortsell' in c for c in cells): sec = 1
        for i, c in enumerate(cells):
            if isinstance(c, (int, float)) and i + 1 < len(cells) and isinstance(cells[i + 1], str) and CODE.match(cells[i + 1].strip()):
                st = cells[i + 3] if i + 3 < len(cells) else None
                out.append((cells[i + 1].strip(), (cells[i + 2] or '').strip() if isinstance(cells[i + 2], str) else '', st or '', sec)); break
    return out


def index_lamp(p):
    """Lampiran evaluasi indeks: konstituen (kode, free float, bobot pasca, keterangan) + yang keluar."""
    R = rows(p)
    meta = {}
    for r in R[:8]:
        if r[1] and isinstance(r[1], str) and r[6] and isinstance(r[6], str):
            meta[r[1].strip()] = r[6].replace(':', '').strip()
    mem, out, mode = [], [], 'mem'
    for r in R:
        if r[1] and isinstance(r[1], str) and 'keluar' in r[1].lower(): mode = 'out'
        if isinstance(r[1], (int, float)) and isinstance(r[2], str) and CODE.match(r[2]):
            if mode == 'mem':
                w = r[8] if isinstance(r[8], (int, float)) else None
                mem.append([r[2], r[3], round(w * 100, 3) if w is not None else None, (r[9] or r[6] or '').strip() if isinstance(r[9] or r[6], str) else ''])
            else:
                out.append(r[2])
    return {'periode': meta.get('Periode Efektif Konsituen', ''), 'members': mem, 'keluar': out}


def main():
    ap = argparse.ArgumentParser()
    for k in ['saham', 'broker', 'daftar', 'lp', 'margin', 'lq45', 'idx80', 'lq45-prev', 'eval', 'eval-prev']: ap.add_argument('--' + k)
    ap.add_argument('--bulan', type=int)
    a = ap.parse_args()
    data = read_js()
    cols = data['stockCols']
    old = {r[0]: dict(zip(cols, r)) for r in data['stocks']}

    ds = {}
    if a.daftar:
        for x in rows(a.daftar)[1:]:
            if x[1]: ds[x[1]] = {'listed': x[3], 'board': x[5]}
    lp = None
    if a.lp:
        lp = {}
        for x in rows(a.lp)[1:]:
            if x[0] and x[3] == '-': lp[x[0]] = x[5] if x[5] and x[5] != '-' else ''
        data['lpCount'] = len(lp)

    lq = ix = None
    evals = data.get('indexEval', {})
    if a.lq45:
        e = index_lamp(a.lq45); e['eval'] = a.eval or ''; evals['LQ45'] = e; lq = {m[0] for m in e['members']}
    if a.idx80:
        e = index_lamp(a.idx80); e['eval'] = a.eval or ''; evals['IDX80'] = e; ix = {m[0] for m in e['members']}
    if getattr(a, 'lq45_prev'):
        e = index_lamp(a.lq45_prev); evals['LQ45_prev'] = {'eval': getattr(a, 'eval_prev') or '', 'periode': e['periode'], 'keluar': e['keluar'],
                                                            'baru': [m[0] for m in e['members'] if m[3].lower() == 'baru']}
    if lq is not None and 'LQ45_prev' in evals:
        prev_set = None
        if getattr(a, 'lq45_prev'):
            prev_set = {m[0] for m in index_lamp(a.lq45_prev)['members']}
        if prev_set: evals['LQ45']['baru'] = sorted(lq - prev_set)
    data['indexEval'] = evals

    newm = None
    if a.margin and a.bulan:
        wb = openpyxl.load_workbook(a.margin, read_only=True, data_only=True)
        b = codes(wb['1.b']); am = codes(wb['1.a']); d = codes(wb['1.d']); e = codes(wb['1.e'])
        f = codes(wb['1.f']) if '1.f' in wb.sheetnames else []
        bonds = len(codes(wb['2.c'])) if '2.c' in wb.sheetnames else 0
        sbn = len(codes(wb['2.a & 2.b'])) if '2.a & 2.b' in wb.sheetnames else 0
        etf = [c for c in b if c[0].startswith(('X', 'R-'))]
        entry = {'m': a.bulan, 'label': f'{BLN[a.bulan]} 2026', 'total': len(b), 'saham': len(b) - len(etf), 'etf': len(etf),
                 'baru': [c[0] for c in b if str(c[2]).strip().lower() == 'baru'], 'keluar': [c[0] for c in am if c[3] == 0],
                 'ssKeluar': [c[0] for c in am if c[3] == 1], 'lq45': len(d), 'idx80': len(e), 'short': [c[0] for c in f],
                 'obligasi': bonds, 'sbn': sbn}
        data['margin'] = [m for m in data['margin'] if m['m'] != a.bulan] + [entry]
        data['margin'].sort(key=lambda m: m['m'])
        newm = {c[0] for c in b}

    if a.saham:
        R = rows(a.saham); H = R[0]; st = []
        asof = None
        for x in R[1:]:
            d = dict(zip(H, x))
            k = d.get('Kode Saham')
            if not k: continue
            asof = asof or d.get('Tanggal Perdagangan Terakhir')
            o = old.get(k, {})
            rem = d.get('Remarks') or ''
            months = list(o.get('marginMonths') or [])
            if newm is not None:
                months = [m for m in months if m != a.bulan] + ([a.bulan] if k in newm else [])
            st.append([k, d['Nama Perusahaan'], rem[14:15] or o.get('sektor') or '?',
                       ds.get(k, {}).get('board', o.get('papan', '')), ds.get(k, {}).get('listed', o.get('tglCatat', '')),
                       d['Sebelumnya'] or 0, d['Open Price'], d['Tertinggi'], d['Terendah'], d['Penutupan'] or 0, d['Selisih'],
                       d['Volume'], d['Nilai'], d['Frekuensi'], d['Listed Shares'], d['Foreign Buy'], d['Foreign Sell'],
                       d['Bid'], d['Bid Volume'], d['Offer'], d['Offer Volume'], d['Non Regular Value'],
                       (1 if k in lq else 0) if lq is not None else o.get('lq45', 0),
                       (1 if k in ix else 0) if ix is not None else o.get('idx80', 0),
                       sorted(months), (lp.get(k) if k in lp else None) if lp is not None else o.get('lp')])
        data['stocks'] = st
        if asof: data['asOf'] = asof
    if a.broker:
        data['brokers'] = [[x[1], x[2], x[3], x[4], x[5]] for x in rows(a.broker)[1:] if x[1]]
    open(DATA_JS, 'w', encoding='utf-8').write('window.BEI_DATA=' + json.dumps(data, ensure_ascii=False, separators=(',', ':'), default=str) + ';')
    print('asOf', data['asOf'], '| saham', len(data['stocks']), '| broker', len(data['brokers']), '| margin bulan', [m['m'] for m in data['margin']],
          '| LQ45', sum(r[22] for r in data['stocks']), '| IDX80', sum(r[23] for r in data['stocks']), '| LP', data.get('lpCount'))


if __name__ == '__main__':
    main()
