// Builds the single-file app: dist/index.html (and a PWA bundle in dist/pwa/).
const fs = require('fs');
const path = require('path');
const here = path.join(__dirname, '..', 'src');
const src = fs.existsSync(path.join(here, 'template.html')) ? here : '/home/user/fem/src';   // the folder beside this one, as in the repository
const out = path.join(__dirname, 'dist');
const rd = (f) => fs.readFileSync(path.join(src, f), 'utf8');
// The page's scripts are made smaller before they go in: comments and spaces out, names inside functions shortened (terser, mangle only).
// No expression is rewritten, so every calculation is the same code as in src/. The tests run on this built page.
// FEM_PLAIN=1 node build.js keeps the scripts as written, for reading or debugging the built page.
let small = (code) => code;
if (!process.env.FEM_PLAIN) {
  try {
    const { minify_sync } = require('terser');
    small = (code) => { const r = minify_sync(code, { compress: false, mangle: true }); if (r.error) throw r.error; return r.code; };
  } catch (e) { if (e && e.code !== 'MODULE_NOT_FOUND') throw e; console.log('terser is not installed: the scripts go in as written (npm install in this folder to get the smaller page)'); }
}
const wasm = rd('femcore-wasm.js') + '\n' + small(rd('femcore-pick.js')) + '\n';   // the WebAssembly core comes first, then the check that this browser can run it, then its loader
const basic = require(path.join(src, 'femcore-basic.js'));   // the core for browsers without vector instructions: on the single page as plain text, in the PWA a file beside the page that only those browsers load
const mesher = require(path.join(src, 'femmesh-wasm.js'));   // the mesher of shapes: on the single page as text, in the PWA a file beside the page that is read when a shape is meshed
const tpl = rd('template.html'), css = rd('app.css') + '\n' + rd('app3d.css') + '\n' + rd('app3s.css') + '\n' + rd('apptime.css') + '\n' + rd('appheat.css') + '\n' + rd('meter.css') + '\n' + rd('appref.css') + '\n' + rd('appphoto.css');
// The calculation code of each part goes in a script element of its own with an id: the background worker (bg.js) is started
// from the text of those elements, so the page holds that code once and still is a single file.
const coreA = small(rd('femcore.js') + '\n' + rd('sea.js') + '\n' + rd('dyn.js') + '\n' + rd('core.js'));   // waves and time-stepping come before the core that uses them
const main = small(rd('bg.js') + '\n' + rd('meter.js') + '\n' + rd('symbols.js') + '\n' + rd('uiref.js') + '\n' + rd('ui.js'));   // the line with what a run takes, the symbols of supports and the Reference, shared by every screen
const coreB = small(rd('core3d.js')), js3 = small(rd('draw3.js') + '\n' + rd('hotspot.js') + '\n' + rd('ui3d.js'));   // the renderer of both 3D screens, then the ready-made 3D floater
const coreC = small(rd('core3s.js') + '\n' + rd('heat.js')), jsS = small(rd('inside3s.js') + '\n' + rd('inmesh3s.js') + '\n' + rd('instrong3s.js') + '\n' + rd('waves3s-data.js') + '\n' + rd('waves3s.js') + '\n' + rd('inmodel3s.js') + '\n' + rd('inwind3s.js') + '\n' + rd('shape3s.js') + '\n' + rd('thick3s.js') + '\n' + rd('models3s.js') + '\n' + rd('mlplate.js') + '\n' + rd('mlfloater.js') + '\n' + rd('ui3s.js'));   // plates, shells and solids, and their temperatures
const jsH = small(rd('uiheat.js'));   // the Heat tool of plates, shells and solids
const jsM = small(rd('uiml.js') + '\n' + rd('uimlfloater.js')), trained = rd('ml-plate.json'), floaters = rd('ml-floater.json'), floaters1 = rd('ml-floater-normal.json');   // the examples of Machine learning and their trained models: on the single page as plain text, in the PWA a file for each beside the page that is read when its example is opened
const reference = require('./reference').make(rd('reference.txt')).html;   // the theories and formulas: on the single page as plain text, in the PWA a file beside the page that is read when Reference is opened
const part = (id, code) => '\n</script>\n<script' + (id ? ' id="' + id + '"' : '') + '>\n' + code;
const photo = (f) => fs.readFileSync(path.join(__dirname, '..', 'photo', f), 'utf8');
const jsP = small([fs.readFileSync(path.join(__dirname, '..', '..', 'full3d', 'keep.js'), 'utf8'), photo('outline.js'), photo('solid.js'), rd('tomesh.js'), rd('uimodel.js'), rd('uiphoto.js')].join('\n'));   // a start from a photo: what the app and the full 3D object keep for each other, the outline search, the solid with its sizes, the 3D model on the screen, and the steps
const jsT = small(rd('uitime.js'));   // the response in time, on the sketch and on plates, shells and solids
function build(headExtra, pre) {
  // function replacements so that "$" sequences in the sources are left alone
  return tpl.replace('<!--HEAD_EXTRA-->', () => headExtra)
    .replace('/*CSS*/', () => css)
    // the floater code goes in a script element of its own, so a fault in one part cannot stop the other from loading
    .replace('/*JS*/', () => pre + wasm + part('femCoreA', coreA) + part('', main) + part('femCoreB', coreB) + part('', js3) + part('femCoreC', coreC) + part('', jsS) + part('', jsT) + part('', jsH) + part('', jsM) + part('', jsP));
}
fs.mkdirSync(path.join(out, 'pwa'), { recursive: true });
const single = build('<script type="text/plain" id="femCoreBasic">' + basic + '</script><script type="text/plain" id="femMesh">' + mesher + '</script><script type="application/json" id="mlPlateModel">' + trained + '</script><script type="application/json" id="mlFloaterModel">' + floaters + '</script><script type="application/json" id="mlFloaterNormal">' + floaters1 + '</script><script type="text/html" id="refText">' + reference + '</script>', '');
if (/<\/script/i.test(wasm + coreA + main + coreB + js3 + coreC + jsS + jsT + jsH + jsM + jsP + trained + floaters + floaters1 + reference)) throw new Error('script close tag inside the sources');
fs.writeFileSync(path.join(out, 'index.html'), single);

// PWA variant: same app plus a manifest and a service worker so it can be saved to the home screen.
const head = '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="fem-sketch-180.png?v=3">\n<link rel="icon" href="fem-sketch-icon.svg?v=3" type="image/svg+xml">\n<link rel="icon" href="fem-sketch-32.png?v=3" sizes="32x32" type="image/png">';

fs.writeFileSync(path.join(out, 'pwa', 'manifest.webmanifest'), JSON.stringify({
  name: 'FEM Sketch', short_name: 'FEM Sketch', start_url: './', scope: './', display: 'standalone',
  background_color: '#f6f7f9', theme_color: '#2563eb',
  icons: [{ src: 'fem-sketch-192.png', sizes: '192x192', type: 'image/png' }, { src: 'fem-sketch-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }]
}, null, 1));
const crypto = require('crypto');
const pwaHtml = build(head, 'window.__PWA__=true;\n');
fs.writeFileSync(path.join(out, 'pwa', 'index.html'), pwaHtml);
const probe = /probe = (\[[^\]]+\])/.exec(rd('femcore-pick.js'))[1].replace(/ /g, '');
const swSrc = `// Keeps a copy of the app on the device so it opens with no connection.
// With a connection it loads the newest version and refreshes the saved copy; without one, or on a very slow one, it uses the saved copy.
const CACHE = 'fem-mobile-__VER__';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'fem-sketch-180.png', 'fem-sketch-192.png', 'fem-sketch-512.png', 'fem-sketch-icon.svg', 'fem-sketch-32.png', 'ml-plate.json', 'femmesh.wasm', 'reference.html'];
// A browser without vector instructions also needs the core that works without them (see femcore-pick.js in the sources).
if (typeof WebAssembly === 'object' && !WebAssembly.validate(new Uint8Array(__PROBE__))) FILES.push('femcore-basic.js');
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
`.replace('__PROBE__', () => probe);
const ver = crypto.createHash('sha1').update(pwaHtml + swSrc + basic + trained + floaters + floaters1 + reference).digest('hex').slice(0, 10);   // the page, its spare core, the trained models, the Reference and the worker together, so a change to any of them replaces the saved copy
fs.writeFileSync(path.join(out, 'pwa', 'sw.js'), swSrc.replace('__VER__', ver));

// Icons: the deformed beam over its original line.
const { createCanvas } = require('@napi-rs/canvas');
function icon(size) {
  const c = createCanvas(size, size), g = c.getContext('2d'), k = size / 512;
  g.scale(k, k);
  g.fillStyle = '#2563eb'; g.fillRect(0, 0, 512, 512);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 14; g.setLineDash([26, 26]);
  g.beginPath(); g.moveTo(120, 210); g.lineTo(400, 210); g.stroke();
  g.setLineDash([]); g.strokeStyle = '#fff'; g.lineWidth = 26;
  g.beginPath(); g.moveTo(120, 210);
  for (let i = 1; i <= 40; i++) { const t = i / 40; g.lineTo(120 + 280 * t, 210 + 120 * (3 * t * t - t * t * t) / 2); }
  g.stroke();
  g.fillStyle = '#fff'; g.fillRect(92, 140, 28, 190);                 // the clamped end
  g.beginPath(); g.moveTo(400, 372); g.lineTo(400, 420); g.moveTo(380, 400); g.lineTo(400, 424); g.lineTo(420, 400); g.lineWidth = 16; g.stroke();   // the load arrow at the tip
  return c.toBuffer('image/png');
}
[180, 192, 512].forEach((n) => fs.writeFileSync(path.join(out, 'pwa', 'fem-sketch-' + n + '.png'), icon(n)));
fs.copyFileSync(path.join(src, 'femcore-basic.js'), path.join(out, 'pwa', 'femcore-basic.js'));
['ml-plate.json', 'ml-floater.json', 'ml-floater-normal.json'].forEach((f) => fs.copyFileSync(path.join(src, f), path.join(out, 'pwa', f)));
fs.writeFileSync(path.join(out, 'pwa', 'femmesh.wasm'), Buffer.from(mesher, 'base64'));
fs.writeFileSync(path.join(out, 'pwa', 'reference.html'), reference);
['fem-sketch-icon.svg', 'fem-sketch-32.png'].forEach((f) => fs.copyFileSync(path.join(__dirname, f), path.join(out, 'pwa', f)));   // the browser tab and bookmark icon, the same beam with rounded corners
console.log('built', single.length, 'bytes');

// A folder and a zip ready to upload to a GitHub repository.
(function () {
  const { execFileSync } = require('child_process');
  const zip = path.join(out, 'fem-sketch-github.zip');
  try { fs.unlinkSync(zip); } catch (e) { /* first build */ }
  fs.copyFileSync(path.join(__dirname, 'site-README.md'), path.join(out, 'pwa', 'README.md'));   // the how-to that travels with the files of the app
  execFileSync('zip', ['-j', '-q', '-X', zip, 'index.html', 'sw.js', 'manifest.webmanifest', 'fem-sketch-180.png', 'fem-sketch-192.png', 'fem-sketch-512.png', 'fem-sketch-icon.svg', 'fem-sketch-32.png', 'femcore-basic.js', 'ml-plate.json', 'ml-floater.json', 'ml-floater-normal.json', 'femmesh.wasm', 'reference.html', 'README.md'], { cwd: path.join(out, 'pwa') });
  const root = path.join(__dirname, '..', '..'); if (fs.existsSync(path.join(root, 'full3d'))) execFileSync('zip', ['-r', '-q', '-X', zip, 'full3d', 'photo3d'], { cwd: root });   // the full 3D object, which stands beside the page as it is, with the files of the test page that it uses
})();
