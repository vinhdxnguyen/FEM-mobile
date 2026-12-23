/* Photo to 3D: gives this folder's own files the two headers that a page needs before the browser lets it use several processor threads at once. Nothing is kept here. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var q = e.request; if (q.method !== 'GET' || new URL(q.url).origin !== self.location.origin) return;
  e.respondWith(fetch(q).then(function (r) {
    if (!r.ok || r.type === 'opaqueredirect') return r;
    var h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  }));
});
