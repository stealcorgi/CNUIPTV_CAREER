/* 오프라인 대비: 인터넷이 끊겨도 마지막으로 받은 화면 파일과 포스터 이미지로 계속 재생 */
var CACHE = 'tv-agent-v1';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var same = url.origin === self.location.origin;
  var poster = /(^|\.)drive\.google\.com$|googleusercontent\.com$/.test(url.hostname) && /thumbnail|\/d\//.test(url.href);
  if (!same && !poster) return;                       // 재생목록(API)은 플레이어가 직접 localStorage에 보관
  var key = same ? url.origin + url.pathname : req.url;
  e.respondWith(
    fetch(req).then(function (res) {
      if (res.ok || res.type === 'opaque') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(key, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(key).then(function (hit) { return hit || Response.error(); });
    })
  );
});
