"""Ekstrak angka penting dari PDF "IDX Daily Statistics" (BEI) menjadi data/daily_stats.js.

Pemakaian:
  python tools/parse_daily_stats.py FOLDER_PDF [FOLDER_PDF ...]
Butuh `pdftotext` (poppler-utils). File lama di data/daily_stats.js dipertahankan,
hari baru ditambahkan / ditimpa berdasarkan tanggal.
"""
import json, os, re, subprocess, sys, glob, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'daily_stats.js')
NUM = r'[+-]?[\d,]+(?:\.\d+)?'
MONTHS = {m: i + 1 for i, m in enumerate(['January', 'February', 'March', 'April', 'May', 'June', 'July',
                                         'August', 'September', 'October', 'November', 'December'])}
SECTOR_KEY = {'Energy': 'A', 'Basic Materials': 'B', 'Industrials': 'C', 'Consumer Non-Cyclicals': 'D',
              'Consumer Cyclicals': 'E', 'Healthcare': 'F', 'Financials': 'G', 'Properties & Real Estate': 'H',
              'Technology': 'I', 'Infrastructures': 'J', 'Transportation & Logistic': 'K'}


def f(s):
    return float(s.replace(',', ''))


def pages(path):
    txt = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True, check=True).stdout
    return txt.split('\f')


def parse(path):
    P = pages(path)
    p1 = P[0]
    m = re.search(r'IDX DAILY STATISTICS\s+\w+,\s+(\d{1,2}) (\w+) (\d{4})', p1)
    date = datetime.date(int(m.group(3)), MONTHS[m.group(2)], int(m.group(1))).isoformat()
    d = {'date': date}
    m = re.search(r'Trading Day (\d+)', p1); d['tradingDay'] = int(m.group(1)) if m else None
    m = re.search(r'([\d,]+\.\d{3})\s+(' + NUM + r')\s+\((' + NUM + r')%\)', p1)
    d['ihsg'], d['chg'], d['pct'] = f(m.group(1)), f(m.group(2)), f(m.group(3))
    m = re.search(r'Previous.*?([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{3})', p1, re.S)
    d['prev'], d['high'], d['low'] = f(m.group(1)), f(m.group(2)), f(m.group(3))
    d['volume'] = f(re.search(r'([\d,]+)\s*\(million shares\)', p1).group(1))      # juta lembar
    m = re.search(r'Value\s*\n\s*([\d,]+)\s+([\d,]+)', p1); d['value'] = f(m.group(1))  # miliar Rp
    d['freq'] = f(re.search(r'([\d,]+)\s*\(thousand times\)', p1).group(1))        # ribu kali
    m = re.search(r'^\s*RG\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)', '\n'.join(P), re.M)
    d['valueRG'] = round(f(m.group(2)) / 1e9, 1) if m else None                    # miliar Rp, pasar reguler
    m = re.search(r'IDX Market Cap\s*\n\s*([\d,]+)\s+([\d,]+)', p1); d['mcap'] = f(m.group(1))  # triliun Rp
    m = re.search(r'USD/IDR BI = ([\d,]+)', p1); d['usdidr'] = f(m.group(1)) if m else None

    p2 = P[1]
    m = re.search(r'NET FOREIGN.*?(' + NUM + r')\s+(' + NUM + r')', p2, re.S)
    d['netForeign'], d['netForeignYtd'] = f(m.group(1)), f(m.group(2))             # miliar Rp
    m = re.search(r'\(million USD\)\s*\n?.*?\n?\s*(' + NUM + r')\s+(' + NUM + r')\s+(\d+\.\d{2})\s+(\d+\.\d{2})', p2, re.S)
    if not m:
        m = re.search(r'(' + NUM + r')\s+(' + NUM + r')\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s*\n', p2)
    d['per'], d['pbv'] = (f(m.group(3)), f(m.group(4))) if m else (None, None)
    m = re.search(r'Avg\. Volume.*?\n\s*([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)', p2, re.S)
    if m: d['avgValueYtd'] = f(m.group(2))

    all_txt = '\n'.join(P)
    m = re.search(r'By Number\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)', all_txt)
    d['breadth'] = [int(m.group(i)) for i in range(1, 6)] if m else None  # >2%, 0..2%, tetap, 0..-2%, <-2%

    # Kinerja indeks (featured, sektor, syariah, dll.)
    idx_page = next((p for p in P if 'INDEX PERFORMANCE' in p), '')
    idx = {}
    for m in re.finditer(r'((?:\[[A-K]\] )?[A-Za-z][\w&\-\./() ]*?)\s{2,}(\d+)\s+([\d,]+\.\d{3})\s+(' + NUM + r')%\s+(' + NUM + r')%', idx_page):
        name = m.group(1).strip()
        idx[name] = [f(m.group(3)), f(m.group(4)), f(m.group(5))]  # nilai, % hari ini, % YTD
    d['indices'] = idx
    d['sectors'] = {}
    for k, v in idx.items():
        sm = re.match(r'\[([A-K])\]', k)
        if sm: d['sectors'][sm.group(1)] = v

    # Perbandingan indeks dunia
    wp = next((p for p in P if 'WORLD INDEX COMPARISON' in p), '')
    world = {}
    for m in re.finditer(r'^[ \t]*([A-Z][A-Za-z ]+?)[ \t]{2,}(.+?)[ \t]{2,}([\d,]+\.\d{3})\s+(' + NUM + r')%\s+(' + NUM + r')%', wp, re.M):
        world[m.group(1).strip()] = [m.group(2).strip(), f(m.group(3)), f(m.group(4)), f(m.group(5))]
    d['world'] = world

    # Top leaders / laggards hari ini (kontribusi poin IHSG)
    lp = next((p for p in P if 'Top Leaders' in p), '')
    lead, lag = [], []
    seg = lp.split('Top Leaders', 1)[-1]
    for line in seg.splitlines():
        grp = re.findall(r'([A-Z]{4})\s+(' + NUM + r'%?)\s+(' + NUM + r'%?)', line)
        if len(grp) < 3: continue
        pts = lambda g: f(g[1]) if not g[1].endswith('%') else f(g[2])
        lead.append([grp[0][0], pts(grp[0])]); lag.append([grp[2][0], pts(grp[2])])
    d['leaders'], d['laggards'] = lead, lag

    # Top saham by value (miliar Rp)
    p3 = next((p for p in P if 'TOP STOCKS' in p and 'By Value' in p), '')
    tv = []
    sv = p3.split('By Value', 1)[-1].split('By Frequency', 1)[0]
    for m in re.finditer(r'^\s*([A-Z]{4})\s+([\d,]+)\s+([\d.]+)%', sv, re.M):
        tv.append([m.group(1), f(m.group(2))])
    d['topValue'] = tv[:10]
    return d


def load_existing():
    if not os.path.exists(OUT):
        return {}
    t = open(OUT, encoding='utf-8').read()
    j = json.loads(t[t.index('=') + 1:].rstrip().rstrip(';'))
    return {x['date']: x for x in j.get('days', [])}


def main(folders):
    days = load_existing()
    files = []
    for fo in folders:
        files += glob.glob(os.path.join(fo, '**', '*.pdf'), recursive=True) if os.path.isdir(fo) else [fo]
    ok = bad = 0
    for p in sorted(files):
        try:
            d = parse(p); days[d['date']] = d; ok += 1
        except Exception as e:
            bad += 1; print('[lewati]', os.path.basename(p), e)
    out = {'source': 'IDX Daily Statistics (idx.co.id)', 'updatedAt': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC'),
           'days': [days[k] for k in sorted(days)]}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, 'w', encoding='utf-8').write('window.BEI_STATS=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';')
    print(f'{ok} PDF terbaca, {bad} gagal, total {len(out["days"])} hari -> {OUT}')


if __name__ == '__main__':
    main(sys.argv[1:] or ['.'])
