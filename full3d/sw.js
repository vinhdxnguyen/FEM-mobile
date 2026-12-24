/* Full 3D object: the helper of this folder. The app's own helper, one folder up, is left as it is.
   It gives the files of this site that these pages use the headers that a page needs before the browser lets it use several processor threads at once,
   and keeps a copy of them, so that a finished shape also opens with no connection. With a connection the newest files are always taken. */
var KEPT = 'fem-full3d', WAIT = 4000, FILES = ['./', 'keep.js', 'page.js', 'slow.js', 'work.js', 'cut.js', 'find.js', '../photo3d/shape.css', '../photo3d/size.js', '../photo3d/edit.js', '../photo3d/round.js', '../photo3d/shape.js', '../photo3d/net.js', '../photo3d/store.js', '../photo3d/work.js', '../photo3d/light/net.js', '../photo3d/light/store.js', '../photo3d/light/work.js'];
self.addEventListener('install', function (e) {
  self.skipWaiting();
  var all = caches.open(KEPT).then(function (c) { return Promise.all(FILES.map(function (f) { return fetch(f, { cache: 'no-cache' }).then(function (r) { if (r.ok) return c.put(f, r); }); })); }).catch(function () { /* they are kept when they are first used */ });
  e.waitUntil(Promise.race([all, new Promise(function (ok) { setTimeout(ok, 2500); })]));   // a slow file must not keep the page waiting for its helper
});
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
function headed(r) {
  if (!r || r.type === 'opaqueredirect' || !r.ok) return r;
  var h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
function saved(q) { return caches.open(KEPT).then(function (c) { return c.match(q, { ignoreSearch: true }); }); }
self.addEventListener('fetch', function (e) {
  var q = e.request; if (q.method !== 'GET' || new URL(q.url).origin !== self.location.origin) return;
  var net = fetch(q.mode === 'navigate' ? new Request(q.url, { cache: 'no-cache', redirect: 'manual', credentials: 'same-origin' }) : new Request(q, { cache: 'no-cache' })).then(function (r) {
    if (!r.ok) return r; var twin = r.clone(); return caches.open(KEPT).then(function (c) { return c.put(q.url.split(/[?#]/)[0], twin); }).then(function () { return r; }, function () { return r; });
  });
  e.waitUntil(net.catch(function () { /* told below */ }));
  e.respondWith(new Promise(function (ok, no) {   // without a connection, or on one that stalls, the kept copy answers
    var late = setTimeout(function () { saved(q).then(function (r) { if (r) ok(headed(r)); }); }, WAIT);
    net.then(function (r) { clearTimeout(late); ok(headed(r)); }, function (x) { clearTimeout(late); saved(q).then(function (r) { if (r) ok(headed(r)); else no(x); }); });
  }));
});
