// 앱 껍데기는 캐시, 피드 데이터는 네트워크 먼저(안 되면 마지막으로 받은 것)
const SHELL = 'mf-shell-v1', DATA = 'mf-data-v1';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  if (url.pathname.includes('/data/')) {
    const key = url.origin + url.pathname;
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(DATA).then((d) => d.put(key, c)); return r; })
      .catch(() => caches.open(DATA).then((d) => d.match(key))));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((r) => { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); return r; }).catch(() => hit);
    return hit || net;
  }));
});
