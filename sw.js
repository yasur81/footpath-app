// Keeps the app working with no signal. Change VERSION after editing any file.
const VERSION = 'footpath-v1';
const FILES = ['./', 'index.html', 'style.css', 'geo.js', 'zip.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const OPTIONAL = 'OSTN15_NTv2_OSGBtoETRS.gsb';
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(async c => {
  await c.addAll(FILES);
  await c.add(OPTIONAL).catch(() => {});
}).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('footpath-') && k !== VERSION).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
