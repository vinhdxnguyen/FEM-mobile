// Checks the offline worker's logic with stand-ins for the browser's cache and network.
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
function ok(c, n, x) { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : x); } }
const ORIGIN = 'https://someone.example/app/';
function world(net) {
  const stores = new Map(), handlers = {};
  const abs = (u) => new URL(typeof u === 'string' ? u : u.url, ORIGIN).href;
  class Res { constructor(body, okv) { this.body = body; this.ok = okv !== false; } clone() { return new Res(this.body, this.ok); } static error() { return new Res('NETERR', false); } }
  const cacheOf = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name); return {
    addAll: (list) => Promise.all(list.map((u) => net(abs(u)).then((r) => { if (!r.ok) throw new Error('bad ' + u); m.set(abs(u), r); }))),
    put: (req, r) => { m.set(abs(req), r); return Promise.resolve(); } }; };
  const caches = {
    open: (n) => Promise.resolve(cacheOf(n)), keys: () => Promise.resolve([...stores.keys()]), delete: (n) => Promise.resolve(stores.delete(n)),
    match: (req) => { const u = abs(req).split('?')[0]; for (const m of stores.values()) if (m.has(u)) return Promise.resolve(m.get(u)); return Promise.resolve(undefined); }
  };
  const self = { location: new URL('sw.js', ORIGIN), addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() } };
  const ctx = { self, caches, fetch: (req) => net(abs(req)), Response: Res, URL, setTimeout, clearTimeout, Promise, console };
  vm.runInNewContext(fs.readFileSync('dist/pwa/sw.js', 'utf8').replace('const WAIT = 3000', 'const WAIT = 60'), ctx);
  const fire = (type, extra) => { let p; const e = Object.assign({ waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }, extra); handlers[type](e); return p; };
  return { stores, fire, Res, get: (url, method, mode) => fire('fetch', { request: { url: new URL(url, ORIGIN).href, method: method || 'GET', mode: mode || 'no-cors' } }) };
}
(async () => {
  const files = { '': 'APP v1', 'index.html': 'APP v1', 'manifest.webmanifest': 'M', 'fem-sketch-180.png': 'I', 'fem-sketch-192.png': 'I', 'fem-sketch-512.png': 'I', 'fem-sketch-icon.svg': 'I', 'fem-sketch-32.png': 'I', 'ml-plate.json': 'MODEL', 'ml-floater.json': 'FLOATERS', 'femmesh.wasm': 'MESHER', 'reference.html': 'THEORY' };
  let mode = 'online', body = 'APP v1';
  const net = (u) => new Promise((res, rej) => {
    const rel = u.replace(ORIGIN, '').split('?')[0];
    if (mode === 'offline') return rej(new Error('offline'));
    if (mode === 'hang') return;                                   // never answers
    class R { constructor(b, o) { this.body = b; this.ok = o; } clone() { return new R(this.body, this.ok); } }
    if (!(rel in files)) return res(new R('404', false));
    res(new R(rel === '' || rel === 'index.html' ? body : files[rel], true));
  });
  const w = world(net);
  await w.fire('install');
  const name = [...w.stores.keys()][0];
  ok(w.stores.size === 1 && /^fem-mobile-[0-9a-f]{10}$/.test(name) && w.stores.get(name).size === 11, 'install saves all eleven files', [...w.stores.keys()]);
  w.stores.set('fem-mobile-old', new Map([['x', 1]])); w.stores.set('someone-elses', new Map()); w.stores.set('fem-sketch-0123456789', new Map());
  await w.fire('activate');
  ok(!w.stores.has('fem-mobile-old') && w.stores.has('someone-elses') && w.stores.has(name), 'activate removes only this app\'s older copies');
  ok(w.stores.has('fem-sketch-0123456789'), 'activate leaves the JavaScript app\'s copy on the same site alone');
  ok((await w.get('')).body === 'APP v1', 'online: page comes from the network');
  body = 'APP v2';
  ok((await w.get('')).body === 'APP v2', 'online: a newer page is shown at once');
  await new Promise((r) => setTimeout(r, 5));
  ok(!w.stores.get(name).has(ORIGIN + 'ml-floater.json') && (await w.get('ml-floater.json')).body === 'FLOATERS', 'the large models wait until they are asked for');
  await new Promise((r) => setTimeout(r, 5));
  mode = 'offline';
  ok((await w.get('')).body === 'APP v2', 'offline: the page opens from the saved copy, and it is the newest one seen');
  ok((await w.get('index.html?source=pwa')).body === 'APP v2', 'offline: index.html with a query still opens');
  ok((await w.get('fem-sketch-192.png')).body === 'I', 'offline: icon from the saved copy');
  ok((await w.get('ml-plate.json')).body === 'MODEL' && (await w.get('ml-floater.json')).body === 'FLOATERS', 'offline: the trained models from the saved copy, the large one since it was first used');
  ok((await w.get('ml-floater-normal.json')).ok === false, 'offline: a model that was never opened is reported missing');
  ok((await w.get('femmesh.wasm')).body === 'MESHER', 'offline: the mesher from the saved copy');
  ok((await w.get('reference.html')).body === 'THEORY', 'offline: the Reference from the saved copy');
  ok((await w.get('some/other/page', 'GET', 'navigate')).body === 'APP v2', 'offline: opening an unknown page falls back to the app');
  const pic = await w.get('fem-sketch-180.png?v=9');
  ok(pic.body === 'I', 'offline: an icon with a version query still comes from the saved copy');
  const lost = await w.get('missing.png?v=2');
  ok(lost.ok === false && lost.body !== 'APP v2', 'offline: a picture that is not saved is reported missing, never answered with the page');
  mode = 'hang';
  const t0 = Date.now(), r = await w.get('');
  ok(r.body === 'APP v2' && Date.now() - t0 < 1000, 'a stalled connection falls back to the saved copy after the wait');
  // ---------- the helper of the full 3D object's folder, which is another one ----------
  {
    const stores = new Map(), handlers = {}, base = ORIGIN + 'full3d/', all = (u) => new URL(typeof u === 'string' ? u : u.url, base).href; let up = true; const asked = [];
    const cache = (n) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n); return { put: (q, r) => { m.set(all(q), r); return Promise.resolve(); }, match: (q) => { const r = m.get(all(q).split('?')[0]); return Promise.resolve(r && r.clone()); } }; };
    class Req { constructor(q, o) { this.url = all(q); this.cache = o && o.cache; } }
    const self = { location: new URL('sw.js', base), addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim: () => Promise.resolve() } };
    vm.runInNewContext(fs.readFileSync('../../full3d/sw.js', 'utf8').replace('WAIT = 4000', 'WAIT = 60'), { self, setTimeout, clearTimeout, URL, Headers, Response, Request: Req, Promise, caches: { open: (n) => Promise.resolve(cache(n)) }, fetch: (q, o) => { asked.push([all(q), q.cache || (o && o.cache)]); if (up === 'hang') return new Promise(() => {}); return up ? Promise.resolve(new Response('NEW ' + all(q).slice(ORIGIN.length), { status: /missing/.test(all(q)) ? 404 : 200 })) : Promise.reject(new Error('offline')); } });
    const fire = async (type, extra) => { const ps = []; let ans; handlers[type](Object.assign({ waitUntil: (x) => ps.push(x), respondWith: (x) => { ans = x; } }, extra)); const r = ans && await ans; await Promise.race([Promise.all(ps), new Promise((ok) => setTimeout(ok, 100))]); return r; };
    const get = (u, mode) => fire('fetch', { request: { url: all(u), method: 'GET', mode: mode || 'no-cors' } }), three = (r) => [r.headers.get('Cross-Origin-Opener-Policy'), r.headers.get('Cross-Origin-Embedder-Policy'), r.headers.get('Cross-Origin-Resource-Policy')].join();
    await fire('install'); const n = [...stores.keys()]; ok(n.length === 1 && n[0] === 'fem-full3d' && n[0].indexOf('fem-mobile-') !== 0 && stores.get(n[0]).size === 18, 'the folder keeps its files in a store of its own, which the app does not clear', n);
    let r = await get('./', 'navigate'); ok(await r.text() === 'NEW full3d/' && three(r) === 'same-origin,require-corp,same-origin', 'its page gets the headers for several threads', three(r));
    r = await get('../photo3d/shape.js?v=9'); ok(three(r) === 'same-origin,require-corp,same-origin' && asked[asked.length - 1][1] === 'no-cache', 'its files too, and always the newest');
    r = await get('missing.js'); ok(r.status === 404, 'a missing file stays missing'); up = false;
    r = await get('./', 'navigate'); ok(await r.text() === 'NEW full3d/' && three(r) === 'same-origin,require-corp,same-origin', 'without a connection the page opens from its copy, with the headers');
    r = await get('../photo3d/shape.js?v=10'); ok(await r.text() === 'NEW photo3d/shape.js?v=9', 'a file with another version number still comes from the copy');
    up = 'hang'; r = await get('./', 'navigate'); ok(await r.text() === 'NEW full3d/', 'nor does it wait for a connection that stalls'); up = false;
    let lost = false; await get('missing.js').catch(() => { lost = true; }); ok(lost, 'what was never kept fails'); ok((await fire('fetch', { request: { url: 'https://other.example/x', method: 'GET' } })) === undefined, 'other sites are left alone');
  }
  let answered = false; w.get('missing.png').then(() => { answered = true; });
  await new Promise((r) => setTimeout(r, 200));
  ok(!answered, 'a stalled connection never answers a picture that is not saved with the page');
  mode = 'online';
  ok(w.get('', 'POST') === undefined, 'non-GET requests are left alone');
  ok(w.get('https://elsewhere.example/x') === undefined, 'requests to other sites are left alone');
  const miss = await w.get('nope.png');
  ok(miss.ok === false && miss.body === '404', 'online: a missing file is reported as missing, not cached');
  await new Promise((r) => setTimeout(r, 5));
  ok(![...w.stores.get(name).keys()].some((k) => /nope/.test(k)), 'failed answers are not saved');
  // install fails cleanly when a file is missing
  const w2 = world((u) => Promise.resolve({ ok: !/fem-sketch-512/.test(u), clone() { return this; } }));
  let threw = false; try { await w2.fire('install'); } catch (e) { threw = true; }
  ok(threw, 'install fails if a file is missing, so no half-saved copy is reported as ready');
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
