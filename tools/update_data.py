"""
update_data.py — dijalankan otomatis oleh GitHub Actions setiap hari bursa.

1. Ringkasan Saham & Ringkasan Broker terbaru dari idx.co.id
   (endpoint GetStockSummary / GetBrokerSummary, sumber yang sama dengan file Excel
   di menu "Ringkasan Perdagangan" BEI). Memakai curl_cffi supaya lolos Cloudflare.
   Kalau gagal (misalnya diblokir), data lama tetap dipakai, dashboard tidak rusak.
2. Riwayat harga 1 tahun IHSG (^JKSE), saham LQ45 (.JK) dan kurs USD/IDR
   dari Yahoo Finance (yfinance) untuk halaman "Tren IHSG & LQ45".
3. Daftar efek margin, LQ45 dan liquidity provider tetap dari file pengumuman BEI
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

    lq45 = [r[0] for r in data['stocks'] if r[22]]
    try:
        h = update_history(lq45)
        hist.update(h)
        status['yahoo'] = 'ok'
    except Exception as e:
        status['yahoo'] = f'gagal: {e}'
        log('Yahoo', status['yahoo'])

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
