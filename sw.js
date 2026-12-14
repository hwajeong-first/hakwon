// 휴대폰 앱(PWA)용: 화면 파일만 저장해 두고, 학습 데이터는 항상 새로 받아와요.
// 앱을 고친 뒤 배포할 때 VERSION 숫자를 하나 올려 주세요.
const VERSION = 'v1';
const FILES = [
  './', './index.html', './style.css', './config.js', './manifest.webmanifest',
  './js/app.js', './js/core.js', './js/family.js', './js/teacher.js', './js/admin.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 새 버전을 먼저 받아보고, 인터넷이 안 되면 저장해 둔 화면을 보여줌
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request)),
  );
});
