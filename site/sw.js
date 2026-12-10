// 화면(index.html)과 피드 데이터는 네트워크 먼저(안 되면 마지막으로 받은 것), 아이콘 같은 껍데기는 캐시 먼저.
// 화면을 크게 바꿔서 옛 화면과 새 데이터가 안 맞을 수 있으면 SHELL 이름의 숫자를 올린다.
const SHELL = 'mf-shell-v3', DATA = 'mf-data-v1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'lib/flat.mjs'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const networkFirst = (req, cacheName, key = req) => fetch(req)
  .then((r) => { if (r.ok) { const c = r.clone(); caches.open(cacheName).then((d) => d.put(key, c)); } return r; })
  .catch(() => caches.open(cacheName).then((d) => d.match(key)));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  if (url.pathname.includes('/data/')) { e.respondWith(networkFirst(e.request, DATA, url.origin + url.pathname)); return; }
  if (e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
    e.respondWith(networkFirst(e.request, SHELL)); return;
  }
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
