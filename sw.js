// Keeps a copy of the app on the device so it opens with no connection.
// With a connection it loads the newest version and refreshes the saved copy; without one, or on a very slow one, it uses the saved copy.
const CACHE = 'fem-mobile-cbf86c8bb4';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'fem-sketch-180.png', 'fem-sketch-192.png', 'fem-sketch-512.png', 'fem-sketch-icon.svg', 'fem-sketch-32.png', 'ml-plate.json', 'femmesh.wasm', 'reference.html'];
// A browser without vector instructions also needs the core that works without them (see femcore-pick.js in the sources).
if (typeof WebAssembly === 'object' && !WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))) FILES.push('femcore-basic.js');
// The two models of ML Floater are large, so they wait until that example is first opened. From then on they are kept too, like every file the app loads.
const WAIT = 3000;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.indexOf('fem-mobile-') === 0 && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function isPage(u) { const p = new URL(u).pathname, base = new URL('./', self.location).pathname; return p === base || p === base + 'index.html'; }
// Only a page opening falls back to the saved app; a picture or other file that is not saved stays missing, so it is never answered with the page.
function saved(req, page) { return caches.match(req, { ignoreSearch: true }).then((hit) => hit || (page ? caches.match('index.html') : undefined)); }
function newest(req) {
  const page = req.mode === 'navigate' || isPage(req.url);
  return new Promise((resolve) => {
    let done = false;
    const give = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => { saved(req, page).then(give); }, WAIT);   // with nothing saved it keeps waiting for the network
    fetch(req).then((res) => {
      clearTimeout(timer);
      if (res && res.ok) {
        const copy = res.clone(), twin = isPage(req.url) ? res.clone() : null;
        caches.open(CACHE).then((c) => { if (twin) { c.put('./', copy); c.put('index.html', twin); } else c.put(req, copy); });   // the page is kept under both of its addresses
      }
      give(res);
    }).catch(() => { clearTimeout(timer); saved(req, page).then((hit) => give(hit || Response.error())); });
  });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(newest(req));
});
