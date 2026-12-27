// Работа без интернета: все файлы кладутся в кэш разом при установке и отдаются только из него —
// так не бывает смеси старых и новых файлов. Новая версия = новый VERSION: браузер увидит,
// что sw.js изменился, скачает весь набор файлов заново, и при следующем открытии будет новая версия.
const VERSION = 'v10';
const FILES = ['./', 'index.html', 'app.js', 'store.js', 'db.js', 'learn.js', 'srs.js', 'quiz.js', 'pron.js', 'sfx.js', 'translate.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(hit => hit ?? fetch(e.request)));
});
