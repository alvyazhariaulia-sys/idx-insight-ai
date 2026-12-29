/* Service worker: app shell cache-first (bisa offline), file data network-first (selalu ambil update terbaru) */
const CACHE = 'idx-insight-v8';
const ASSETS = ['./', './index.html', './css/style.css', './js/model.js', './js/insight.js', './js/ai-local.js', './js/ai-llm.js', './js/app.js',
  './data/data.js', './data/history.js', './data/daily_stats.js', './vendor/echarts.min.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // panggilan API LLM tidak di-cache
  const put = res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; };
  if (url.pathname.includes('/data/')) { // data harian: coba jaringan dulu, kalau offline pakai cache
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(put).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(put)));
});
