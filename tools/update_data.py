"""
update_data.py — dijalankan otomatis oleh GitHub Actions setiap hari bursa.

1. Ringkasan Saham & Ringkasan Broker terbaru dari idx.co.id
   (endpoint GetStockSummary / GetBrokerSummary). Data paling lengkap (frekuensi,
   asing, broker), tapi IDX memblokir server GitHub (HTTP 403). Dari laptop di
   jaringan Indonesia biasanya berhasil, lihat tools/update_lokal.bat.
2. Harga harian SEMUA saham BEI (.JK) dari Yahoo Finance. Dipakai kalau datanya
   lebih baru daripada data IDX terakhir, jadi Ringkasan Pasar, sektor, peta pasar,
   screener dan top movers tetap ter-update otomatis di cloud. Frekuensi, asing dan
   broker tetap memakai data IDX terakhir (disimpan di idxFlow beserta tanggalnya).
3. Riwayat harga 1 tahun IHSG (^JKSE), saham LQ45 dan kurs USD/IDR dari Yahoo.
4. Daftar efek margin, LQ45 dan liquidity provider tetap dari file pengumuman BEI
   (diolah tools/etl.py), karena BEI hanya merilisnya dalam bentuk lampiran bulanan.

Pemakaian:  python tools/update_data.py            (dari folder paling atas repo)
"""
import json, os, re, sys, datetime as dt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JS = os.path.join(ROOT, 'data', 'data.js')
HIST_JS = os.path.join(ROOT, 'data', 'history.js')
WIB = dt.timezone(dt.timedelta(hours=7))
BULAN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']


def log(*a):
    print('[update]', *a, flush=True)


def read_js(path, var):
    if not os.path.exists(path):
        return None
    s = open(path, encoding='utf-8').read().strip()
    s = s[s.index('=') + 1:].rstrip(';')
    return json.loads(s)


def write_js(path, var, obj):
    with open(path, 'w', encoding='utf-8') as f:
        f.write(f'window.{var}=' + json.dumps(obj, ensure_ascii=False, separators=(',', ':'), default=str) + ';')


def tgl_label(d):
    return f'{d.day} {BULAN[d.month]} {d.year}'


# ---------------------------------------------------------------- IDX
def idx_session():
    from curl_cffi import requests
    s = requests.Session(impersonate='chrome')
    s.headers.update({'Referer': 'https://www.idx.co.id/id/data-pasar/ringkasan-perdagangan/ringkasan-saham/',
                      'Accept': 'application/json, text/plain, */*'})
    s.get('https://www.idx.co.id/id', timeout=30)  # ambil cookie Cloudflare
    return s


def idx_get(s, name, date):
    url = f'https://www.idx.co.id/primary/TradingSummary/{name}?length=9999&start=0&date={date:%Y%m%d}'
    r = s.get(url, timeout=60)
    if r.status_code != 200:
        raise RuntimeError(f'{name} HTTP {r.status_code}')
    return r.json().get('data') or []


def num(v):
    try:
        return float(v) if v not in (None, '') else 0
    except (TypeError, ValueError):
        return 0


def stock_rows(raw, old_by_code):
    """Ubah JSON GetStockSummary ke format baris data.js (urutan stockCols)."""
    rows = []
    for d in raw:
        k = (d.get('StockCode') or '').strip()
        if not k:
            continue
        old = old_by_code.get(k)
        rem = d.get('Remarks') or ''
        sektor = rem[14:15] if len(rem) > 14 and rem[14:15].isalpha() else (old[2] if old else '?')
        g = lambda key: num(d.get(key))
        rows.append([
            k, d.get('StockName') or (old[1] if old else k), sektor,
            old[3] if old else '', old[4] if old else '',
            g('Previous'), g('OpenPrice'), g('High'), g('Low'), g('Close'), g('Change'),
            g('Volume'), g('Value'), g('Frequency'), g('ListedShares'),
            g('ForeignBuy'), g('ForeignSell'), g('Bid'), g('BidVolume'), g('Offer'), g('OfferVolume'),
            g('NonRegularValue'),
            old[22] if old else 0, old[23] if old else 0, old[24] if old else [], old[25] if old else None,
        ])
    return rows


def broker_rows(raw):
    return [[d.get('IDFirm'), d.get('FirmName'), num(d.get('Volume')), num(d.get('Value')), num(d.get('Frequency'))]
            for d in raw if d.get('IDFirm')]


def update_idx(data, today):
    old_by_code = {r[0]: r for r in data['stocks']}
    s = idx_session()
    for back in range(0, 8):  # cari hari bursa terakhir yang datanya sudah terbit
        d = today - dt.timedelta(days=back)
        if d.weekday() >= 5:
            continue
        raw = idx_get(s, 'GetStockSummary', d)
        if len(raw) > 100:
            stocks = stock_rows(raw, old_by_code)
            brokers = broker_rows(idx_get(s, 'GetBrokerSummary', d))
            data['stocks'] = stocks
            if brokers:
                data['brokers'] = brokers
            data['asOf'] = tgl_label(d)
            data['asOfISO'] = d.isoformat()
            data['source'] = 'idx'
            data['idxAsOf'] = tgl_label(d)
            data.pop('idxFlow', None)
            log(f'IDX OK: {len(stocks)} saham, {len(brokers)} broker, tanggal {d}')
            return True
    raise RuntimeError('tidak ada data IDX 8 hari terakhir')


# ---------------------------------------------------------------- Yahoo
def close_series(df, ticker):
    import pandas as pd
    if isinstance(df.columns, pd.MultiIndex):
        if ticker not in df.columns.get_level_values(0):
            return None
        col = df[ticker]['Close']
    else:
        col = df['Close']
    return col


def update_history(lq45_codes):
    import yfinance as yf
    tickers = ['^JKSE', 'IDR=X'] + [c + '.JK' for c in lq45_codes]
    df = yf.download(tickers, period='1y', interval='1d', group_by='ticker', auto_adjust=False,
                     progress=False, threads=True)
    ihsg = close_series(df, '^JKSE')
    if ihsg is None or ihsg.dropna().empty:
        raise RuntimeError('data ^JKSE kosong')
    ihsg = ihsg.dropna()
    now = dt.datetime.now(WIB)
    if now.hour * 60 + now.minute < 16 * 60 + 15:  # bar hari ini belum final
        ihsg = ihsg[[x.date() < now.date() for x in ihsg.index]]
    idx = ihsg.index
    dates = [d.strftime('%Y-%m-%d') for d in idx]
    r2 = lambda v: None if v != v else round(float(v), 2)  # NaN -> None
    out = {'dates': dates, 'ihsg': [r2(v) for v in ihsg], 'usdidr': [], 'stocks': {}}
    fx = close_series(df, 'IDR=X')
    if fx is not None:
        out['usdidr'] = [r2(v) for v in fx.reindex(idx).ffill()]
    for c in lq45_codes:
        s = close_series(df, c + '.JK')
        if s is not None and s.dropna().size > 20:
            out['stocks'][c] = [r2(v) for v in s.reindex(idx).ffill()]
    log(f'Yahoo OK: {len(dates)} hari, {len(out["stocks"])} saham LQ45')
    return out


BULAN_IDX = {b: i for i, b in enumerate(BULAN) if b}


def parse_label(lbl):
    """'23 Des 2026' -> date"""
    try:
        d, m, y = str(lbl).split()
        return dt.date(int(y), BULAN_IDX[m], int(d))
    except Exception:
        return None


def ohlcv(df, ticker):
    import pandas as pd
    if isinstance(df.columns, pd.MultiIndex):
        if ticker not in df.columns.get_level_values(0):
            return None
        sub = df[ticker]
    else:
        sub = df
    sub = sub.dropna(subset=['Close'])
    return sub if len(sub) else None


def update_market_yahoo(data):
    """Harga harian semua saham dari Yahoo. Kembalikan tanggal data (date) atau None."""
    import yfinance as yf
    from collections import Counter
    codes = [r[0] for r in data['stocks']]
    per = {}
    for i in range(0, len(codes), 150):
        chunk = codes[i:i + 150]
        df = yf.download([c + '.JK' for c in chunk], period='15d', interval='1d', group_by='ticker',
                         auto_adjust=False, progress=False, threads=True)
        for c in chunk:
            sub = ohlcv(df, c + '.JK')
            if sub is not None and len(sub) >= 2:
                per[c] = sub
    if len(per) < 300:
        raise RuntimeError(f'data Yahoo hanya {len(per)} saham')
    now = dt.datetime.now(WIB)
    open_today = now.hour * 60 + now.minute < 16 * 60 + 15   # sebelum 16.15 WIB bar hari ini belum final
    if open_today:  # buang bar hari ini (masih berjalan), pakai hari bursa terakhir yang sudah tutup
        per = {c: sub[[x.date() < now.date() for x in sub.index]] for c, sub in per.items()}
        per = {c: sub for c, sub in per.items() if len(sub) >= 2}
    last_dates = Counter(sub.index[-1].date() for sub in per.values())
    D = last_dates.most_common(1)[0][0]
    cur = parse_label(data.get('asOf'))
    if cur and D <= cur:
        log(f'Yahoo: data {D} tidak lebih baru dari {cur}, harga saham tidak diubah')
        return None
    # simpan data asing/frekuensi/broker IDX terakhir sebelum baris saham ditimpa
    if data.get('source', 'idx') == 'idx':
        data['idxAsOf'] = data.get('asOf')
        data['idxFlow'] = {'asOf': data.get('asOf'), 'cols': ['kode', 'fBuy', 'fSell', 'freq', 'close', 'nrVal', 'vol', 'val'],
                           'rows': [[r[0], r[15], r[16], r[13], r[9], r[21], r[11], r[12]] for r in data['stocks']]}
    n_ok = 0
    for r in data['stocks']:
        sub = per.get(r[0])
        if sub is None:
            continue
        ds = [x.date() for x in sub.index]
        if D in ds:
            j = ds.index(D)
            if j == 0:
                continue
            row, prev = sub.iloc[j], float(sub['Close'].iloc[j - 1])
            o, h, l, c = (float(row[k]) for k in ('Open', 'High', 'Low', 'Close'))
            v = float(row.get('Volume') or 0)
        else:  # tidak ada bar untuk tanggal D: dianggap tidak ditransaksikan
            prev = c = float(sub['Close'].iloc[-1]); o = h = l = 0.0; v = 0.0
        r[5], r[6], r[7], r[8], r[9] = round(prev), round(o), round(h), round(l), round(c)
        r[10] = r[9] - r[5]
        r[11] = int(v)
        r[12] = int(round(v * ((h + l + c) / 3 if v else 0)))      # estimasi nilai transaksi
        r[13] = 0                                                   # frekuensi tidak tersedia di Yahoo
        r[15] = r[16] = 0
        r[17] = r[18] = r[19] = r[20] = 0
        r[21] = 0
        n_ok += 1
    data['asOf'] = tgl_label(D)
    data['asOfISO'] = D.isoformat()
    data['source'] = 'yahoo'
    log(f'Yahoo market OK: {n_ok} saham, tanggal {D}')
    return D


def patch_ihsg(hist, D, data):
    """Pastikan IHSG punya titik untuk tanggal D (Yahoo kadang telat untuk ^JKSE)."""
    if not D or not hist.get('dates'):
        return
    iso = D.isoformat()
    if hist['dates'][-1] >= iso:
        return
    val = None
    try:
        import yfinance as yf
        h = yf.Ticker('^JKSE').history(period='10d', interval='1d', auto_adjust=False)
        for idx_, row in h.iterrows():
            if idx_.date() == D:
                val = round(float(row['Close']), 2)
    except Exception as e:
        log('patch IHSG gagal:', e)
    est = False
    if val is None:  # perkiraan dari perubahan kapitalisasi seluruh saham
        cap = sum(r[9] * (r[14] or 0) for r in data['stocks'])
        capp = sum(r[5] * (r[14] or 0) for r in data['stocks'])
        prev = next((x for x in reversed(hist['ihsg']) if x is not None), None)
        if cap and capp and prev:
            val, est = round(prev * cap / capp, 2), True
    if val is None:
        return
    hist['dates'].append(iso)
    hist['ihsg'].append(val)
    for k in ('usdidr',):
        if hist.get(k):
            hist[k].append(hist[k][-1])
    for k, arr in (hist.get('stocks') or {}).items():
        r = next((x for x in data['stocks'] if x[0] == k), None)
        arr.append(r[9] if r and r[9] else (arr[-1] if arr else None))
    if est:
        hist.setdefault('estimated', []).append(iso)
    log(f'IHSG {iso} = {val}{" (estimasi)" if est else ""}')


# ---------------------------------------------------------------- main
def update_daily_stats():
    """Unduh PDF IDX Daily Statistics yang belum ada lalu ekstrak angkanya."""
    import tempfile
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import parse_daily_stats as P
    have = set(P.load_existing())
    s = idx_session()
    r = s.get('https://www.idx.co.id/primary/Statistic/GetStatistic?type=daily&lang=id&keyword=', timeout=60)
    if r.status_code != 200:
        raise RuntimeError(f'GetStatistic HTTP {r.status_code}')
    todo = [x for x in r.json() if x.get('date') and x['date'] not in have and x.get('file')]
    tmp = tempfile.mkdtemp()
    for x in todo[:40]:
        pdf = s.get(x['file'], timeout=120)
        if pdf.status_code == 200 and pdf.content[:4] == b'%PDF':
            open(os.path.join(tmp, f"ds_{x['date']}.pdf"), 'wb').write(pdf.content)
    if todo:
        P.main([tmp])
    return len(todo)


def main():
    now = dt.datetime.now(WIB)
    data = read_js(DATA_JS, 'BEI_DATA')
    hist = read_js(HIST_JS, 'BEI_HISTORY') or {}
    status = {}

    try:
        update_idx(data, now.date())
        status['idx'] = 'ok'
    except Exception as e:  # diblokir / format berubah -> pakai data lama
        status['idx'] = f'gagal: {e}'
        log('IDX', status['idx'])

    D = None
    try:
        D = update_market_yahoo(data)
        status['yahooMarket'] = 'ok'
    except Exception as e:
        status['yahooMarket'] = f'gagal: {e}'
        log('Yahoo market', status['yahooMarket'])

    lq45 = [r[0] for r in data['stocks'] if r[22]]
    try:
        h = update_history(lq45)
        hist.update(h)
        hist['estimated'] = []
        status['yahoo'] = 'ok'
    except Exception as e:
        status['yahoo'] = f'gagal: {e}'
        log('Yahoo', status['yahoo'])
    try:
        patch_ihsg(hist, D or parse_label(data.get('asOf')), data)
    except Exception as e:
        log('patch IHSG', e)

    try:
        n = update_daily_stats()
        status['stats'] = 'ok'
        log('Daily Statistics baru:', n)
    except Exception as e:
        status['stats'] = f'gagal: {e}'
        log('Stats', status['stats'])

    data['updatedAt'] = now.strftime('%Y-%m-%d %H:%M WIB')
    data['updateStatus'] = status
    hist['updatedAt'] = data['updatedAt']
    hist['status'] = status
    write_js(DATA_JS, 'BEI_DATA', data)
    write_js(HIST_JS, 'BEI_HISTORY', hist)
    log('selesai', status)
    # gagal total hanya kalau dua-duanya gagal, supaya workflow tetap deploy data lama
    return 0


if __name__ == '__main__':
    sys.exit(main())
