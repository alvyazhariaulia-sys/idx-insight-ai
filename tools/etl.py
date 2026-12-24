import openpyxl, glob, os, json, re, datetime
U='/mnt/user-data/uploads/'
SECT={'A':'Energi','B':'Barang Baku','C':'Perindustrian','D':'Konsumen Primer','E':'Konsumen Non-Primer',
'F':'Kesehatan','G':'Keuangan','H':'Properti & Real Estat','I':'Teknologi','J':'Infrastruktur','K':'Transportasi & Logistik'}
def rows(p, sheet=None):
    wb=openpyxl.load_workbook(p,read_only=True,data_only=True)
    ws=wb[sheet] if sheet else wb.worksheets[0]
    return list(ws.iter_rows(values_only=True)), wb
# daftar saham
ds={}
r,_=rows(U+'36444446-Daftar_Saham__-_20261123.xlsx')
for x in r[1:]:
    if x[1]: ds[x[1]]={'listed':x[3],'board':x[5]}
# LP
lp={}
r,_=rows(U+'6b2fd135-Daftar_Efek_Liquidity_Provider-20261123.xlsx')
for x in r[1:]:
    if x[0] and x[3]=='-': lp[x[0]]=x[5] if x[5] and x[5]!='-' else ''
# margin months
MON={'Januari':1,'Februari':2,'Maret':3,'April':4,'Mei':5,'Juni':6,'Juli':7,'Agustus':8,'September':9,'Oktober':10,'November':11}
files={}
for p in glob.glob('raw/**/Lamp*.xlsx',recursive=True):
    n=os.path.basename(p)
    for k,v in MON.items():
        if k in n: files[v]=p
CODE=re.compile(r'^[A-Z][A-Z0-9\-]{2,9}$')
def codes(ws, startcol=None):
    out=[];sec=0
    for row in ws.iter_rows(values_only=True):
        cells=[c for c in row]
        for i,c in enumerate(cells):
            if isinstance(c,str) and 'Shortsell' in c: sec=1
        for i,c in enumerate(cells):
            if isinstance(c,(int,float)) and i+1<len(cells) and isinstance(cells[i+1],str) and CODE.match(cells[i+1].strip()):
                st=cells[i+3] if i+3<len(cells) else None
                out.append((cells[i+1].strip(), (cells[i+2] or '').strip(), st or '', sec)); break
    return out
margin=[]; memb={}
for m in sorted(files):
    wb=openpyxl.load_workbook(files[m],read_only=True,data_only=True)
    b=codes(wb['1.b']); a=codes(wb['1.a']); d=codes(wb['1.d']); e=codes(wb['1.e'])
    f=codes(wb['1.f']) if '1.f' in wb.sheetnames else []
    bonds=0
    if '2.c' in wb.sheetnames: bonds=len(codes(wb['2.c']))
    sbn=len(codes(wb['2.a & 2.b'])) if '2.a & 2.b' in wb.sheetnames else 0
    stocks=[c for c in b if not c[0].startswith(('X','R-'))]
    etf=[c for c in b if c[0].startswith(('X','R-'))]
    margin.append({'m':m,'label':['','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov'][m]+' 2026',
      'total':len(b),'saham':len(stocks),'etf':len(etf),'baru':[c[0] for c in b if str(c[2]).strip().lower()=='baru'],
      'keluar':[c[0] for c in a if c[3]==0],'ssKeluar':[c[0] for c in a if c[3]==1],
      'lq45':len(d),'idx80':len(e),'short':[c[0] for c in f],'obligasi':bonds,'sbn':sbn})
    for c in b: memb.setdefault(c[0],[]).append(m)
    if m==11: lq={c[0] for c in d}; ix={c[0] for c in e}
    print(m, len(b), len(a), len(d), len(e), len(f), bonds, sbn, sum(1 for c in b if str(c[2]).lower()=='baru'))
# ringkasan saham
r,_=rows(U+'5535bee2-Ringkasan_Saham-20261120.xlsx')
H=r[0]; st=[]
for x in r[1:]:
    d=dict(zip(H,x))
    if not d['Kode Saham']: continue
    k=d['Kode Saham']; rem=d['Remarks'] or ''
    prev=d['Sebelumnya'] or 0; close=d['Penutupan'] or 0
    st.append([k,d['Nama Perusahaan'],rem[14:15] or '?',ds.get(k,{}).get('board',''),ds.get(k,{}).get('listed',''),
      prev,d['Open Price'],d['Tertinggi'],d['Terendah'],close,d['Selisih'],d['Volume'],d['Nilai'],d['Frekuensi'],
      d['Listed Shares'],d['Foreign Buy'],d['Foreign Sell'],d['Bid'],d['Bid Volume'],d['Offer'],d['Offer Volume'],
      d['Non Regular Value'], 1 if k in lq else 0, 1 if k in ix else 0, memb.get(k,[]), lp.get(k) if k in lp else None])
r,_=rows(U+'0ff25128-Ringkasan_Broker-20261120.xlsx')
br=[[x[1],x[2],x[3],x[4],x[5]] for x in r[1:] if x[1]]
out={'asOf':'20 Nov 2026','sectors':SECT,
 'stockCols':['kode','nama','sektor','papan','tglCatat','prev','open','high','low','close','chg','vol','val','freq','shares','fBuy','fSell','bid','bidVol','offer','offerVol','nrVal','lq45','idx80','marginMonths','lp'],
 'stocks':st,'brokers':br,'margin':margin,'lpCount':len(lp)}
os.makedirs('app/data',exist_ok=True)
open('app/data/data.js','w').write('window.BEI_DATA='+json.dumps(out,ensure_ascii=False,separators=(',',':'),default=str)+';')
print(len(st),len(br),len(lp), os.path.getsize('app/data/data.js'))
