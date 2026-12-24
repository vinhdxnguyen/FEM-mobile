// The full 3D object: the finder, the choice after a photo and the lists in the app, then the page of its own in full3d/, with stand-ins for the
// trained networks, the browser's store and its workers. The real networks run only in a real browser: see source/photo/README.md.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { loadImage, createCanvas } = require('@napi-rs/canvas');
const { open } = require('./harness');
const fake = require('./fake-idb');
const ROOT = path.join(__dirname, '..', '..'), PICS = path.join(__dirname, '..', 'photo', 'pictures'), PWA = path.join(__dirname, 'dist', 'pwa', 'index.html');
const truth = JSON.parse(fs.readFileSync(path.join(PICS, 'truth.json'), 'utf8'));
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function till(f, ms) { const end = Date.now() + (ms || 4000); while (Date.now() < end) { try { if (f()) return true; } catch (e) { /* not there yet */ } await wait(5); } return false; }
const RECT = { left: 0, top: 40, right: 390, bottom: 440, width: 390, height: 400, x: 0, y: 40 };
async function picture(name) {
  const im = await loadImage(path.join(PICS, name + '.jpg')), c = createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, im.width, im.height); return { img: { data: d.data, width: im.width, height: im.height }, pic: c, image: im };
}
// what the finder says of a shape: 1 inside, 0 outside, soft at the rim, on n x n dots over the whole picture
function maskOf(P, W, H, n, grow) {
  const c = createCanvas(n, n), g = c.getContext('2d'); g.scale(n / W, n / H); g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = g.strokeStyle = '#000'; g.lineJoin = 'round'; g.lineWidth = 2 * grow; g.fill(); if (grow) g.stroke();
  const d = g.getImageData(0, 0, n, n).data, m = new Float32Array(n * n); for (let i = 0; i < n * n; i++) m[i] = d[4 * i + 3] / 255; return m;
}
async function app(opts) {
  opts = opts || {}; const bases = opts.bases || new Map(), seen = { workers: [], went: [], helpers: [] };
  const t = open(Object.assign({ each: true, file: PWA, before(w) {
    if (!opts.noStore) w.indexedDB = fake(bases, opts.idb);
    w.Worker = function (url, o) { const me = this; me.url = url; me.type = o && o.type; seen.workers.push(me); me.terminate = () => { me.gone = true; }; me.postMessage = (d) => { me.got = d; if (opts.finder) opts.finder(me, d); }; };
    if (opts.image) w.createImageBitmap = () => Promise.resolve(opts.image);
    Object.defineProperty(w.navigator, 'serviceWorker', { value: { ready: Promise.resolve({}), register: (u) => { seen.helpers.push(u); return Promise.resolve({ active: {} }); } }, configurable: true });
    if (opts.offline) { Object.defineProperty(w.navigator, 'onLine', { value: false, configurable: true }); w.caches = { match: () => Promise.resolve(opts.saved ? {} : undefined) }; }
  } }, opts.more));
  const was = t.win.Element.prototype.getBoundingClientRect; t.win.Element.prototype.getBoundingClientRect = function () { return this.id === 'phCv' || this.id === 'phStage' ? RECT : was.call(this); };
  t.seen = seen; t.bases = bases; t.ph = () => t.api().x.photo; t.st = () => t.ph().state(); t.shown = (id) => { for (let e = t.doc.getElementById(id); e; e = e.parentElement) if (e.hidden) return false; return true; };
  t.kept = () => { const b = bases.get('femmobile-full3d'); return b ? b.get('kept') : new Map(); };
  await till(() => t.ph()); t.ph().leave = (to) => seen.went.push(to);
  t.add = () => { const i = t.doc.getElementById('phFile'); Object.defineProperty(i, 'files', { get: () => [{ name: 'a.jpg', type: 'image/jpeg', slice: (a, b) => 'head ' + a + ' ' + b }], configurable: true }); i.dispatchEvent(new t.win.Event('change', { bubbles: true })); };
  return t;
}
const F_in = (t, q) => t.win.FEMSolid.inside(t.win.FEMPhoto.sample(t.st().o, 72), q[0], q[1]);
(async () => {
  // ---------- A. a photo in the app: the finder, and the choice ----------
  const pic = await picture('bracket'), T = truth.bracket.objects[0], W = 640, H = 480, near320 = maskOf(T, W, H, 320, 4);
  let hold = null, t = await app({ image: pic.image, finder: (w) => { hold = w; } });
  await wait(80);
  ok(t.errors.length === 0, 'no load errors', t.errors);
  t.click('#plP'); await wait(20);
  ok(t.shown('phFirst') && /20 MB/.test(t.text('phFirst')), 'the first download is told before any photo');
  ok(t.shown('phHome') && /490 MB/.test(t.text('phHome')) && !t.shown('phKept'), 'Photo says what the full 3D object needs');
  ok(t.seen.helpers.indexOf('full3d/sw.js') >= 0 && t.seen.workers.filter((w) => /cut/.test(w.url)).length === 0, 'opening Photo starts the helper of the folder and downloads no network', t.seen);
  t.add(); await till(() => hold);
  ok(hold.url === 'full3d/cut.js' && hold.type === 'module' && hold.got.px.length === 4 * 320 * 320, 'the photo goes to the finder at its size');
  ok(t.st().step === 'busy' && /20 MB/.test(t.text('phHint')) && t.shown('phSkip'), 'the first time the download is named and can be skipped', t.text('phHint'));
  hold.onmessage({ data: { say: 'here' } }); ok(!t.shown('phSkip'), 'skipping is not offered while it only looks');
  ok(/^Looking/.test(t.text('phHint')) && t.win.localStorage.getItem('femmobile.finder') === '1', 'then it looks');
  hold.onmessage({ data: { m: near320, share: 0.2 } }); await till(() => t.st().step === 'kind');
  ok(hold.gone, 'the finder is closed afterwards, which gives its memory back');
  ok(t.st().step === 'kind' && t.shown('phFlat') && t.shown('phFull') && t.shown('phFix') && !t.shown('phNext') && t.shown('phBack'), 'the choice shows', t.st().step);
  ok(t.st().obj === t.st().net && t.st().o.pts.length === 6, 'the bracket is found, with its six sides', t.st().o.pts.length);
  t.click('#phBack'); ok(t.st().step === 'pick', 'Back leads to picking another object');
  t.click('#phOther'); const P = t.win.FEMPhoto;
  t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFlat');
  ok(t.st().step === 'correct' && t.shown('phTools'), 'Flat part leads to the outline');
  t.click('#phNext'); ok(t.st().step === 'size', 'then to the length');
  t.click('#phBack'); t.click('#phBack'); ok(t.st().step === 'kind', 'and Back twice to the choice');
  // ---------- B. the full 3D object: what is handed over ----------
  t.click('#phFull'); await till(() => t.seen.went.length);
  ok(t.seen.went[0] === 'full3d/' && t.hidden('photo'), 'the page of the full 3D object opens', t.seen.went);
  let d = t.kept().get('photo');
  ok(d && d.w === W && d.h === H && d.px.length === 4 * W * H, 'the photo waits for it');
  const alpha = (x, y) => d.px[4 * (y * W + x) + 3];
  ok(alpha(240, 200) === 255 && alpha(5, 5) === 0 && alpha(400, 150) === 0, 'with the object cut out', [alpha(240, 200), alpha(5, 5), alpha(400, 150)]);
  ok(d.px[4 * (5 * W + 5)] > 100, 'and the ground still in its colours, so that the outline can be corrected later');
  await wait(20); ok(t.shown('phHalfRow') && t.shown('phKept') && !t.shown('phFullRow'), 'in the app it is listed as not finished');
  // an outline changed by hand is what counts
  t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFix');
  ok(t.st().step === 'correct', 'the outline can be corrected for it');
  t.click('#phHole'); let q = [235, 160], v = t.ph().view, cv = t.doc.getElementById('phCv');
  const tap = (p) => ['pointerdown', 'pointerup'].forEach((k) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + p[0] * v.k, clientY: RECT.top + v.oy + p[1] * v.k }); Object.defineProperty(e, 'pointerId', { value: 1 }); cv.dispatchEvent(e); });
  tap(q); ok(t.st().holes.length === 1, 'a hole is put in', t.text('phNote'));
  t.click('#phHole'); t.click('#phNext'); ok(t.st().step === 'kind', 'Next leads back to the choice');
  t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo');
  ok(alpha(235, 160) === 0 && alpha(240, 230) === 255 && alpha(5, 5) === 0, 'the hole is open in the cut-out', [alpha(235, 160), alpha(240, 230)]);
  { const R = t.st() ? 0 : d.outline.holes[0].o.pts, r = R ? Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]) / 2 : 0; let open = 0, all = 0; for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) if (Math.hypot(x, y) < r - 2) { all++; if (alpha(Math.round((R[0][0] + R[1][0]) / 2) + x, Math.round((R[0][1] + R[1][1]) / 2) + y) === 0) open++; } ok(all > 50 && open === all, 'all of it', [open, all]); }
  ok(!('head' in d) && Object.keys(d).join() === 'px,w,h,made,by,outline' && /^the network\. Then corrected/.test(d.by) && d.outline.holes.length === 1, 'nothing else of the file goes along but the outline', Object.keys(d));
  { // away from the hole every dot of the rim is as soft as the finder said, which is between the dots of its answer
    const m = maskOf(T, W, H, 320, 4), at = (x, y) => { const u = Math.max(0, Math.min(318.999, (x + 0.5) * 320 / W - 0.5)), v = Math.max(0, Math.min(318.999, (y + 0.5) * 320 / H - 0.5)), a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, o = b * 320 + a; return (m[o] * (1 - f) + m[o + 1] * f) * (1 - g) + (m[o + 320] * (1 - f) + m[o + 321] * f) * g; };
    let worst = 0, softs = 0; for (let y = 300; y < 420; y++) for (let x = 200; x < 500; x++) { const s = at(x, y); worst = Math.max(worst, Math.abs(alpha(x, y) / 255 - s)); if (s > 0.1 && s < 0.9) softs++; } ok(softs > 300 && worst < 0.01, 'and away from the change the rim is the one the finder gave', [softs, worst]); }
  { // the finder's rim lies well outside; what is cut off by hand leaves nothing behind
    t.ph().open(pic.img, pic.pic, { m: maskOf(T, W, H, 320, 7), w: 320, h: 320 }); t.click('#phFix'); const o = t.st().o, far = o.pts.map((p, i) => [p[0], i]).filter((x) => x[0] > 370).map((x) => x[1]);
    t.st().hist.push({ s: '{}', obj: t.st().obj }); t.st().own = true; far.forEach((i) => { o.pts[i] = [330 + (o.pts[i][1] - 340) * -0.09, o.pts[i][1]]; }); t.click('#phNext'); t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); let left = 0; for (let y = 0; y < H; y++) for (let x = 370; x < W; x++) if (alpha(x, y) > 12) left++; ok(left === 0 && alpha(250, 340) === 255, 'a part that is cut off by hand is gone with its rim', left); }
  { // before any change by hand the network sees the photo as the finder cut it out, with the parts that it was only half sure of, as on the test page
    const B = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], m = maskOf(T, W, H, 320, 4), thin = maskOf(B(300, 20, 312, 100), W, H, 320, 0), off = maskOf(B(560, 60, 600, 110), W, H, 320, 0); for (let i = 0; i < m.length; i++) m[i] = Math.max(m[i], 0.4 * thin[i], 0.7 * off[i]);
    const at = (x, y) => { const u = Math.max(0, Math.min(318.999, (x + 0.5) * 320 / W - 0.5)), v = Math.max(0, Math.min(318.999, (y + 0.5) * 320 / H - 0.5)), a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, o = b * 320 + a; return Math.round(255 * ((m[o] * (1 - f) + m[o + 1] * f) * (1 - g) + (m[o + 320] * (1 - f) + m[o + 321] * f) * g)); };
    const worst = () => { let w = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w = Math.max(w, Math.abs(alpha(x, y) - at(x, y))); return w; }, send = async () => { t.seen.went.length = 0; if (t.st().step === 'correct') t.click('#phNext'); t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); };
    const cv = t.doc.getElementById('phCv'), drag = (Q) => { const v = t.ph().view; [['pointerdown', Q[0]], ...Q.slice(1).map((q) => ['pointermove', q]), ['pointerup', Q[Q.length - 1]]].forEach(([k, q]) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + q[0] * v.k, clientY: RECT.top + v.oy + q[1] * v.k }); Object.defineProperty(e, 'pointerId', { value: 1 }); cv.dispatchEvent(e); }); };
    const F2 = () => ({ m: m.slice(), w: 320, h: 320, net: true }); t.ph().open(pic.img, pic.pic, F2()); ok(t.st().veil && /what is grey is left out/.test(t.text('phHint')), 'the choice shows what is left out'); await send();
    ok(worst() <= 1 && alpha(306, 60) > 95 && alpha(580, 85) > 170 && d.by === 'the network.', 'what the finder said goes in as it is, a half-sure part and one that stands apart too', [worst(), alpha(306, 60), alpha(580, 85)]);
    let same = true; for (let i = 0; i < d.px.length; i++) if (i % 4 !== 3 && Math.abs(d.px[i] - pic.img.data[i]) > 1) same = false; ok(same, 'with the photo in its own colours');
    t.ph().open(pic.img, pic.pic, F2()); t.click('#phFix'); t.click('#phSimpler'); t.click('#phSquare'); await send(); ok(worst() <= 1, 'Simpler and Square up are for the flat part', worst());
    { // a corner that is dragged changes the cut-out beside it and nowhere else, whatever was pressed before or after
      const all = () => { const A = new Uint8Array(W * H); for (let i = 0; i < A.length; i++) A[i] = d.px[4 * i + 3]; return A; }, apart = (A, B) => { let n = 0; for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - B[i]) > 25) n++; return n; };
      const pull = () => { const o = t.st().o, i = o.pts.map((q, i) => [Math.hypot(q[0] - 472, q[1] - 378), i]).sort((a, b) => a[0] - b[0])[0][1], q = o.pts[i]; drag([q, [q[0] - 15, q[1] - 12], [q[0] - 30, q[1] - 24]]); }, W0 = [];
      for (const seq of [[], ['pull'], ['#phSquare', 'pull', '#phSquare'], ['pull', '#phSquare'], ['#phMore', 'pull'], ['#phSimpler', 'pull', '#phSquare']]) { t.ph().open(pic.img, pic.pic, F2()); t.click('#phFix'); seq.forEach((s) => (s === 'pull' ? pull() : t.click(s))); await send(); W0.push(all()); }
      const moved = apart(W0[0], W0[1]), off = W0.slice(2).map((A) => apart(A, W0[1])); kept = W0.slice(2).map((A) => apart(A, W0[0])); ok(moved > 3000 && kept.every((n) => n > 0.4 * moved) && off.slice(1).every((n) => n < 0.3 * moved), 'a dragged corner counts, whatever was pressed before or after, and the rest stays', [moved, kept, off]); }       // dragged on an outline that was turned level, it lies a little elsewhere
    t.ph().open(pic.img, pic.pic, F2()); t.click('#phFix'); ok(/takes all that is not grey/.test(t.text('phNote')), 'beside the outline it says what counts', t.text('phNote')); const o1 = JSON.stringify(t.st().o); t.click('#phErase'); drag([[580, 50], [580, 120]]); drag([[570, 50], [595, 120], [560, 120], [600, 50]]); const n1 = t.st().hist.length;
    ok(n1 >= 1 && JSON.stringify(t.st().o) === o1, 'a part outside the outline can be rubbed out, and the outline stays', n1); drag([[620, 300], [620, 320]]); ok(t.st().hist.length === n1, 'where nothing is, nothing happens'); await send(); ok(alpha(580, 85) === 0 && alpha(306, 60) > 95 && /Then corrected by hand/.test(d.by), 'and it is gone from the cut-out, the other one not', [alpha(580, 85), alpha(306, 60)]);
    t.ph().open(pic.img, pic.pic, F2()); t.click('#phFix'); t.click('#phErase'); drag([[580, 50], [580, 120]]); const n2 = t.st().hist.length; for (let i = 0; i < n2; i++) t.click('#phUndo'); await send(); ok(n2 === 1 && worst() <= 1, 'Undo brings all of it back', [n2, worst()]);
    t.ph().open(pic.img, pic.pic, F2()); t.click('#phFix'); t.click('#phPaint'); drag([[306, 200], [306, 30]]); await send(); ok(alpha(306, 60) === 255 && alpha(580, 85) > 170, 'and a half-sure part can be painted sure', [alpha(306, 60), alpha(580, 85)]); }
  { // a hole that the search sees and the finder fills
    const ds = await picture('dshape'), D = truth.dshape.objects[0]; t.ph().open(ds.img, ds.pic, { m: maskOf(D, W, H, 320, 1), w: 320, h: 320 }); ok(t.st().holes.length === 1 && t.st().holes[0].on, 'a hole of the photo is marked'); const c = t.st().holes[0].o.pts, mx = Math.round((c[0][0] + c[1][0]) / 2), my = Math.round((c[0][1] + c[1][1]) / 2);
    t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); ok(alpha(mx, my) === 255 && alpha(200, 250) === 255, 'for the flat part: the cut-out has it as the finder said', alpha(mx, my));
    t.ph().open(ds.img, ds.pic, { m: maskOf(D, W, H, 320, 1), w: 320, h: 320 }); t.click('#phFix'); t.click('#phErase'); const v = t.ph().view; ['pointerdown', 'pointerup'].forEach((k) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + mx * v.k, clientY: RECT.top + v.oy + my * v.k }); Object.defineProperty(e, 'pointerId', { value: 1 }); t.doc.getElementById('phCv').dispatchEvent(e); }); t.click('#phNext'); t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); ok(alpha(mx, my) === 0 && alpha(200, 250) === 255, 'and the brush opens it there', alpha(mx, my)); }
  t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFix'); t.click('#phHole'); v = t.ph().view; tap(q); t.click('#phNext'); t.seen.went.length = 0; t.click('#phFull'); ok(t.st().step === 'busy' && /^Opening/.test(t.text('phHint')) && t.text('phTitle') === 'Full 3D object', 'on its way it says where to', t.text('phHint')); await till(() => t.seen.went.length); d = t.kept().get('photo');
  // Cancel while it is on its way
  t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.seen.went.length = 0; t.click('#phFull'); t.click('#phCancel'); await wait(60); ok(t.seen.went.length === 0 && t.st() === null && !t.kept().has('photo'), 'Cancel stops it on its way, and nothing of the photo stays', [t.seen.went, [...t.kept().keys()]]); t.kept().set('photo', d);
  // ---------- C. back to correct it ----------
  const bases = t.bases, o0 = JSON.stringify(d.outline.o); t.close();
  bases.get('femmobile-full3d').get('kept').set('go', { to: 'outline', at: Date.now() }); t = await app({ bases }); await till(() => t.st());
  ok(t.st() && t.st().step === 'correct' && t.api().x.places() === 'photo', 'Correct the outline comes back to the same photo');
  ok(JSON.stringify(t.st().o) === o0 && t.st().holes.length === 1, 'with the outline and the hole as they were');
  await wait(20); ok(!t.kept().has('go'), 'once');
  { t.click('#phCancel'); const back = async (at) => { t.kept().set('go', { to: 'outline', at }); const e = new t.win.Event('pageshow'); e.persisted = true; t.win.dispatchEvent(e); await wait(40); };
    await back(Date.now() - 3600000); ok(t.st() === null && !t.kept().has('go'), 'a way back from long ago is not taken'); await back(Date.now()); ok(t.st() && t.st().step === 'correct', 'a page that the browser held in the background comes back to the outline too'); }
  t.click('#phNext'); t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo');
  ok(alpha(235, 160) === 0 && alpha(240, 230) === 255, 'and it goes on with the same cut-out');
  { // there and back again: a hole of the hand is left out, and then taken in once more
    const back = async () => { t.kept().set('go', { to: 'outline', at: Date.now() }); const e = new t.win.Event('pageshow'); e.persisted = true; t.win.dispatchEvent(e); await till(() => t.st() && t.st().step === 'correct'); }, hit = () => { const v = t.ph().view; ['pointerdown', 'pointerup'].forEach((k) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + 235 * v.k, clientY: RECT.top + v.oy + 160 * v.k }); Object.defineProperty(e, 'pointerId', { value: 1 }); t.doc.getElementById('phCv').dispatchEvent(e); }); }, on = async () => { t.click('#phNext'); t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); };
    await back(); hit(); ok(t.st().holes.length === 1 && !t.st().holes[0].on, 'back again the hole is left out'); await on(); ok(alpha(235, 160) === 255, 'and it is filled in the cut-out', alpha(235, 160)); await back(); hit(); await on(); ok(alpha(235, 160) === 0 && d.outline.holes[0].on, 'taken in once more it is open', alpha(235, 160)); }
  // the lists
  t.kept().set('shape', { V: 1 }); t.kept().set('about', { width: '18 cm', height: '9 cm', depth: '7 cm' }); t.click('#pl2'); t.click('#plP'); await wait(20);
  ok(t.shown('phFullRow') && t.text('phFullTxt') === 'Full 3D object: 18 cm wide, 9 cm high, 7 cm deep.', 'a finished one is listed with its sizes', t.text('phFullTxt'));
  t.seen.went.length = 0; t.click('#bFull3'); await till(() => t.seen.went.length); ok(t.seen.went[0] === 'full3d/#open', 'Open shows it');
  t.click('#bFullRm'); await till(() => !t.kept().has('shape'));
  ok(!t.kept().has('shape') && !t.kept().has('about') && t.kept().has('photo'), 'Remove takes it off the device at once'); await wait(20);
  ok(!t.shown('phFullRow') && t.shown('phHalfRow') && t.shown('toastP'), 'and off the list, with Undo');
  t.click('#toastP button'); await till(() => t.kept().has('about')); await wait(20); ok(t.kept().get('shape').V === 1 && t.shown('phFullRow'), 'Undo brings it back');
  t.click('#bHalfRm'); await till(() => !t.kept().has('photo')); await wait(20); ok(!t.shown('phHalfRow') && t.shown('phFullRow'), 'the unfinished one can be removed too');
  t.kept().set('about', { width: '100%', height: '80%', depth: '70%' }); t.click('#pl2'); t.click('#plP'); await wait(20); ok(/without a typed length/.test(t.text('phFullTxt')), 'without a typed length no size is claimed', t.text('phFullTxt'));
  ok(t.errors.length === 0, 'no errors in the app', t.errors); t.close();
  // ---------- C2. a white lid before a white wall: the brush ----------
  {
    const cup = require('../photo/whitecup')(createCanvas), img = { data: cup.canvas.getContext('2d').getImageData(0, 0, cup.W, cup.H).data, width: cup.W, height: cup.H }, K = 1024 / cup.H;
    const share = (Q) => { const M = maskOf(Q, cup.W, cup.H, 320, 0); let n = 0, s = 0; for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) if (M[y * 320 + x] === 1) { n++; s += d.px[4 * (Math.floor((y + 0.5) * d.h / 320) * d.w + Math.floor((x + 0.5) * d.w / 320)) + 3] / 255; } return s / n; };
    const sent = async () => { t.seen.went.length = 0; if (t.st().step === 'correct') t.click('#phNext'); t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); };
    const drag = (Q) => { const v = t.ph().view, cv = t.doc.getElementById('phCv'); [['pointerdown', Q[0]], ...Q.slice(1).map((q) => ['pointermove', q]), ['pointerup', Q[Q.length - 1]]].forEach(([k, q]) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + q[0] * v.k, clientY: RECT.top + v.oy + q[1] * v.k }); Object.defineProperty(e, 'pointerId', { value: 1 }); cv.dispatchEvent(e); }); };
    const size = (v) => { const e = t.doc.getElementById('phReach'); e.value = v; e.dispatchEvent(new t.win.Event('input', { bubbles: true })); e.dispatchEvent(new t.win.Event('change', { bubbles: true })); };
    t = await app({ image: cup.canvas, finder: (w) => setTimeout(() => w.onmessage({ data: { m: maskOf(cup.whole, cup.W, cup.H, 320, 0), share: 0.2 } }), 5) }); await wait(60); t.click('#plP'); t.add(); await till(() => t.st() && t.st().step === 'kind');
    ok(t.hidden('phNote') && !t.shown('phRetry'), 'with the finder there is nothing to warn of', t.text('phNote')); await sent();
    ok(share(cup.lid) > 0.97 && share(cup.straw) > 0.93 && share(cup.base) > 0.97 && share([[20, 20], [300, 20], [300, 600], [20, 600]]) === 0, 'the lid, the straw and the base go into the 3D shape', [share(cup.lid), share(cup.straw), share(cup.base)].map((v) => v.toFixed(3))); t.close();
    let n = 0; t = await app({ image: cup.canvas, finder: (w) => setTimeout(() => w.onmessage({ data: ++n < 3 ? { bad: 'Out of memory' } : { m: maskOf(cup.whole, cup.W, cup.H, 320, 0), share: 0.2 } }), 5) }); await wait(60); t.click('#plP'); t.add(); await till(() => t.st() && t.st().step === 'kind');
    ok(n === 2 && /because memory ran out/.test(t.text('phNote')) && t.shown('phRetry'), 'a finder that fails twice is told with its reason', t.text('phNote')); t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo');
    ok(share(cup.lid) < 0.2 && share(cup.straw) === 0, 'the colours alone lose the lid and the straw', [share(cup.lid), share(cup.straw)]);
    t.add(); await till(() => t.st() && t.st().step === 'kind' && t.shown('phFix')); ok(n === 3 && t.st().net, 'the next photo asks the finder again'); t.click('#phCancel');
    n = 0; t.add(); await till(() => n === 2 && t.st() && t.st().step === 'kind'); t.click('#phRetry'); ok(t.st().step === 'busy', 'Try again looks once more'); await till(() => t.st().step === 'kind'); ok(n === 3 && t.st().net && t.hidden('phNote') && !t.shown('phRetry'), 'and the object is found'); t.click('#phCancel');
    // by hand, from the colours alone
    n = 0; t.add(); await till(() => n === 2 && t.st() && t.st().step === 'kind'); t.click('#phFix'); ok(t.shown('phPaint') && t.shown('phErase') && !t.shown('phBrush') && /Brush: add/.test(t.text('phHint')), 'the brush is offered with the outline', t.text('phHint'));
    t.click('#phPaint'); ok(t.shown('phBrush') && !t.shown('phSimpler') && !t.shown('phHole') && t.shown('phStop') && t.doc.getElementById('phPaint').classList.contains('on'), 'with the brush in hand only what goes with it shows');
    size(8); const r = 8 / t.ph().view.k, was = t.st().o.pts.length, body = t.st().obj; drag([[509, 330], [509, 350], [509, 380]]);
    ok(t.st().loose.length === 1 && t.st().obj === body && /yellow does not touch/.test(t.text('phNote')), 'a stroke in the air waits, and that is said', t.text('phNote'));
    drag([[375, 540], [640, 540], [640, 505], [375, 505], [375, 470], [640, 470]]); ok(t.st().loose.length === 1 && t.st().obj !== body, 'the lid is painted in');
    drag([[509, 380], [509, 440]]); ok(t.st().loose.length === 0 && t.hidden('phNote') === false && !/yellow/.test(t.text('phNote')), 'the straw joins it');
    const all = t.st().obj; t.click('#phErase'); drag([[509, 306], [509, 400]]); ok(t.st().obj !== all && t.st().brush === 'erase', 'the brush rubs out'); t.click('#phUndo'); ok(t.st().obj === all, 'Undo brings it back');
    for (let i = 0; i < 3; i++) t.click('#phUndo'); ok(t.st().obj === body && !t.st().loose.length && t.st().o.pts.length === was && t.st().scan.objects.filter((q) => q === body).length === 1, 'Undo leads all the way back', [t.st().hist.length, t.st().o.pts.length, was]);
    t.click('#phPaint'); drag([[375, 540], [640, 540], [640, 505], [375, 505], [375, 470], [640, 470]]); drag([[509, 480], [509, 330]]); t.click('#phStop'); ok(!t.st().brush && t.shown('phSimpler') && !t.shown('phBrush'), 'Stop painting puts the brush down');
    const S = t.win.FEMPhoto.sample(t.st().o, 72); await sent();
    { const A = maskOf(S, cup.W, cup.H, 320, 0); let off = 0, area = 0; for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) { const a = d.px[4 * (Math.floor((y + 0.5) * d.h / 320) * d.w + Math.floor((x + 0.5) * d.w / 320)) + 3] / 255; area += A[y * 320 + x]; off += Math.abs(a - A[y * 320 + x]); } ok(off / area < 0.03, 'what the screen shows is what is built', (off / area).toFixed(4)); }
    ok(share(cup.lid) > 0.9 && share(cup.straw) > 0.75 && /Then corrected by hand/.test(d.by), 'the painted lid and straw go into the 3D shape', [share(cup.lid).toFixed(3), share(cup.straw).toFixed(3), d.by]);
    // a part painted onto what the finder found
    ok(/^the colours alone\. .*Out of memory/.test(d.by), 'and the report gets the reason word for word', d.by);
    n = 5; t.add(); await till(() => t.st() && t.st().step === 'kind' && t.st().net); t.click('#phFix'); t.click('#phPaint'); size(8); drag([[640, 600], [760, 600], [760, 740], [640, 740]]); t.click('#phStop'); await sent();
    ok(share([[700, 590], [750, 590], [750, 610], [700, 610]]) > 0.97 && share(cup.lid) > 0.97 && share([[690, 650], [718, 650], [718, 690], [690, 690]]) < 0.03, 'a handle can be painted onto what the finder found, with its gap', [share([[700, 590], [750, 590], [750, 610], [700, 610]]), share([[690, 650], [718, 650], [718, 690], [690, 690]])]);
    ok(t.errors.length === 0, 'no errors with the brush', t.errors); t.close();
    // the brush beside everything else
    {
      const P2 = truth.dshape.objects[0], pd = await picture('dshape'), pt = await picture('two'), pp = await picture('plate'), F2 = (T, im, g) => ({ m: maskOf(T, im.img.width, im.img.height, 320, g), w: 320, h: 320, net: true });
      t = await app({}); await wait(60); t.click('#plP');
      t.ph().open(pd.img, pd.pic, F2(P2, pd, 2)); t.click('#phFix'); ok(t.st().holes.length === 1, 'a hole that the finder filled is there'); t.click('#phPaint'); size(4); const b = t.st().obj.box; drag([[b[0] + 2, b[1] + (b[3] - b[1]) / 2], [b[0] - 6, b[1] + (b[3] - b[1]) / 2]]);
      ok(t.st().obj.touched && t.st().holes.length === 1 && t.st().holes[0].on, 'and a dab of the brush leaves it', t.st().holes.length); const h0 = t.st().hist.length, mid = [(b[0] + b[2]) / 2, b[3] - 8]; drag([[-200, -200], [-150, -200]]); ok(t.st().hist.length === h0 && !t.st().loose.length, 'a stroke beside the picture does nothing');
      { const v = t.ph().view, cv = t.doc.getElementById('phCv'), ev = (k, q, id) => { const e = new t.win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: RECT.left + v.ox + q[0] * v.k, clientY: RECT.top + v.oy + q[1] * v.k }); Object.defineProperty(e, 'pointerId', { value: id }); cv.dispatchEvent(e); }; ev('pointerdown', [10, 10], 1); ev('pointerdown', [80, 80], 2); ev('pointercancel', [80, 80], 2); ok(t.st().drag && t.st().drag.id === 1, 'a second finger does not end the stroke'); ev('pointercancel', [10, 10], 1); ok(!t.st().drag, 'its own does'); }
      drag([[30, 30], [40, 30]]); ok(t.st().loose.length === 1, 'a stroke in the air'); t.click('#phErase'); drag([mid, [mid[0] + 10, mid[1]]]); ok(t.st().loose.length === 1, 'erasing elsewhere leaves it waiting'); t.click('#phStop'); ok(!t.st().loose.length && /left out/.test(t.text('phNote')), 'putting the brush down leaves it out, and says so', t.text('phNote')); t.click('#phUndo'); ok(t.st().loose.length === 1 && t.st().brush === 'add', 'Undo shows it again, with the brush');
      t.click('#phCancel');
      // holes put in by hand
      const PL = truth.plate.objects[0], o4 = () => { t.ph().open(pp.img, pp.pic, F2(PL, pp, 2)); t.click('#phFix'); }; o4(); const q = t.st().obj.box, at = (x, y) => [q[0] + x * (q[2] - q[0]), q[1] + y * (q[3] - q[1])], r = (id) => t.click(id);
      r('#phHole'); drag([at(0.3, 0.5)]); drag([at(0.7, 0.5)]); r('#phHole'); const N = t.st().holes.length; ok(N >= 2 && t.st().holes.filter((h) => h.own).length === 2, 'two holes by hand', N); r('#phSquare'); r('#phPaint'); size(5); drag([at(0.5, 0.02), at(0.5, -0.05)]); ok(t.st().holes.length === N, 'squared up and painted there are still as many holes', [t.st().holes.length, N]);
      size(16); drag([at(0.24, 0.5), at(0.36, 0.5)]); size(16); drag([at(0.26, 0.45), at(0.34, 0.45)]); drag([at(0.26, 0.55), at(0.34, 0.55)]); ok(t.st().holes.length === N - 1, 'a hole can be painted shut', [t.st().holes.length, N]); r('#phErase'); size(16); drag([at(0.7, 0.5), at(0.7, 1.1)]); ok(t.st().holes.length === N - 2, 'and rubbed open to the edge', [t.st().holes.length, N]); r('#phCancel');
      // Paint it by hand starts from nothing, also after another object was picked
      t.ph().open(pt.img, pt.pic); const w1 = t.st().scan.objects[0], w2 = truth.two.objects.map((T) => T.reduce((s, p) => [s[0] + p[0] / T.length, s[1] + p[1] / T.length], [0, 0])); if (t.st().step === 'pick') drag([w2[0]]); r('#phFlat'); r('#phBack'); r('#phBack'); r('#phDraw'); size(20); drag([w2[1], [w2[1][0] + 60, w2[1][1]], [w2[1][0] + 60, w2[1][1] + 50]]);
      ok(t.st().step === 'correct' && t.st().obj !== w1 && !t.st().obj.root && !t.st().hist.length && F_in(t, w2[1]), 'painting by hand makes an object of its own'); r('#phNext'); ok(t.st().step === 'kind', 'and then the choice comes', t.st().step); r('#phFlat'); r('#phNext'); ok(t.st().step === 'size', 'a flat part goes on to its length'); r('#phCancel'); ok(t.errors.length === 0, 'no errors', t.errors); t.close();
      // back from the full 3D object: what found the object is remembered, and a painted outline is not offered to be thrown away
      n = 0; t = await app({ image: cup.canvas, bases: new Map([['femmobile-full3d', new Map([['kept', new Map([['go', { to: 'outline', at: Date.now() }], ['photo', Object.assign({}, d, { by: 'the colours alone. The tool that finds the object did not run, because memory ran out. This is it. (Out of memory)' })]])]])]]) }); await till(() => t.st() && t.st().step === 'correct');
      t.click('#phNext'); ok(/did not run, because memory ran out/.test(t.text('phNote')) && !/Out of memory/.test(t.text('phNote')), 'back from the full 3D object the warning is still there', t.text('phNote')); t.click('#phFix'); t.click('#phPaint'); size(8); drag([[500, 480], [600, 480]]); t.click('#phNext'); ok(t.hidden('phNote') && !t.shown('phRetry'), 'after a correction by hand it is gone', t.text('phNote')); t.seen.went.length = 0; t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); ok(/^the colours alone.*Out of memory\) Then corrected by hand\.$/.test(d.by), 'and the report still says what found it', d.by); t.close();
    }
    // nothing at all is found: the whole object by hand
    const blank = createCanvas(600, 800), bg = blank.getContext('2d'); bg.fillStyle = '#e4e4e6'; bg.fillRect(0, 0, 600, 800);
    t = await app({ image: blank, finder: (w) => setTimeout(() => w.onmessage({ data: { m: new Float32Array(320 * 320), share: 0 } }), 5) }); await wait(60); t.click('#plP'); t.add(); await till(() => t.st() && t.st().step === 'pick');
    ok(/saw none/.test(t.text('phNote')) && t.shown('phDraw') && !t.shown('phRetry'), 'when the finder sees nothing, that is said and painting is offered', t.text('phNote')); t.click('#phDraw'); size(20); drag([[200, 300], [400, 300], [400, 500], [200, 500], [200, 400], [400, 400]]);
    ok(t.st().step === 'correct' && t.st().o && t.st().brush === 'add' && t.errors.length === 0, 'the whole object can be painted', t.errors); t.close();
  }
  // ---------- D. without the finder, without a connection, without a store ----------
  t = await app({ image: pic.image, finder: (w) => setTimeout(() => w.onmessage({ data: { bad: 'no connection' } }), 5) }); await wait(60); t.click('#plP'); t.add(); await till(() => t.st() && t.st().step === 'kind');
  ok(t.st().step === 'kind' && !t.st().net && /did not run, because it could not be downloaded/.test(t.text('phNote')) && /can miss parts/.test(t.text('phNote')) && t.shown('phRetry') && t.seen.workers.length === 2, 'when the finder does not run, not the second time either, the app looks by itself and says so', t.text('phNote'));
  t.click('#phFix'); t.click('#phBack'); ok(/did not run/.test(t.text('phNote')), 'and goes on saying so');
  t.click('#phFull'); await till(() => t.seen.went.length); d = t.kept().get('photo'); ok(alpha(240, 230) === 255 && alpha(400, 150) === 0 && /^the colours alone\. .*no connection/.test(d.by), 'and its outline is the cut-out, with the reason for the report', d.by); t.close();
  t = await app({ image: pic.image, finder: () => {} }); await wait(60); t.click('#plP'); t.add(); await till(() => t.seen.workers.length); t.click('#phSkip'); await till(() => t.st() && t.st().step === 'kind');
  ok(t.st().step === 'kind' && t.seen.workers[0].gone && /went on without/.test(t.text('phNote')) && t.shown('phRetry'), 'the download can be skipped, and what that means is said'); t.add(); await till(() => t.seen.workers.length === 2); t.click('#phCancel'); ok(t.st() === null && t.seen.workers[1].gone, 'Cancel ends the finder too'); t.close();
  t = await app({ offline: true }); await wait(60); t.click('#plP'); t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFull'); await till(() => t.st().step === 'kind');
  ok(t.seen.went.length === 0 && /needs a connection/.test(t.text('toastP')), 'with no connection it says so and stays', t.text('toastP')); t.close();
  t = await app({ offline: true, saved: true }); await wait(60); t.click('#plP'); t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFull'); await till(() => t.seen.went.length); ok(t.seen.went.length === 1, 'with the page kept it opens without a connection'); t.close();
  { const lim = {}, bs = new Map(); t = await app({ bases: bs, idb: lim }); await wait(60); t.click('#plP'); await wait(20); t.kept().set('photo', { old: 1 }); t.kept().set('run', { old: 2 }); lim.full = true; t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFull'); await till(() => t.st().step === 'kind' && !t.hidden('phNote'));
    ok(t.seen.went.length === 0 && /free space/.test(t.text('phNote')) && t.kept().get('run').old === 2, 'a full device is told, and what was unfinished before stays', t.text('phNote')); t.close(); }
  t = await app({ idb: { none: true } }); await wait(60); t.click('#plP'); t.ph().open(pic.img, pic.pic, { m: near320, w: 320, h: 320 }); t.click('#phFull'); await till(() => t.st().step === 'kind');
  ok(t.seen.went.length === 0 && /did not let the app keep the photo/.test(t.text('phNote')), 'a browser that keeps nothing is told', t.text('phNote')); ok(t.errors.length === 0, 'no errors there', t.errors); t.close();
  // a picture that is cut out already needs no finder
  const cut = createCanvas(W, H), cg = cut.getContext('2d'); cg.beginPath(); T.forEach((p, i) => (i ? cg.lineTo(p[0], p[1]) : cg.moveTo(p[0], p[1]))); cg.closePath(); cg.clip(); cg.drawImage(pic.pic, 0, 0);
  t = await app({ image: cut, finder: () => {} }); await wait(60); t.click('#plP'); t.add(); await till(() => t.st() && t.st().step === 'kind'); ok(t.seen.workers.length === 0 && t.st().net && t.st().o.pts.length === 6, 'a picture with a see-through ground is taken as it is', t.st().o.pts.length); t.close();
  // the single file has no folder beside it
  t = await app({ image: pic.image, more: { file: undefined } }); await wait(60); t.click('#plP'); ok(!t.shown('phFirst') && !/490/.test(Array.from(t.doc.querySelectorAll('#phHome > :not([hidden])')).map((e) => e.textContent).join('')), 'the single file does not offer it');
  t.add(); await till(() => t.st() && t.st().step === 'correct'); ok(t.st().step === 'correct' && t.seen.workers.length === 0, 'and goes straight to the outline'); t.close();

  // ---------- E. the page in full3d/ ----------
  const html = fs.readFileSync(path.join(ROOT, 'full3d', 'index.html'), 'utf8'), light = fs.readFileSync(path.join(ROOT, 'photo3d', 'light', 'page.js'), 'utf8'), from = (n) => new RegExp("\\b" + n + " = '([^']+)'").exec(light)[1], NET = from('NET');
  { const mine = fs.readFileSync(path.join(ROOT, 'full3d', 'page.js'), 'utf8'), cutter = fs.readFileSync(path.join(ROOT, 'full3d', 'cut.js'), 'utf8'); ok(mine.indexOf("'" + NET + "'") > 0 && cutter.indexOf("'" + from('CUT') + "'") > 0 && mine.indexOf("'" + from('LIB') + "'") > 0, 'the addresses are the ones of the test page, so what it downloaded is found'); }
  const files = Array.from(html.matchAll(/<script src="([^"]+)"/g)).map((m) => m[1]);
  // a network file with one weight of 20 MB in the file beside it
  const vi = (n) => { const o = []; do { const x = n % 128; n = Math.floor(n / 128); o.push(n ? x + 128 : x); } while (n); return o; }, fld = (id, b) => vi(id * 8 + 2).concat(vi(b.length), Array.from(b)), str = (s) => Buffer.from(s), pair = (k, v) => fld(13, fld(1, str(k)).concat(fld(2, str(v))));
  const plan = Uint8Array.from(fld(7, fld(5, fld(8, str('w')).concat(pair('location', 'w'), pair('offset', '0'), pair('length', '20000000')))));
  // a lying cylinder as the shape that the network builds
  function shapeOf() { const V = [], F = [], C = [], n = 24, m = 6; for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; V.push(0.3 * Math.cos(a), 0.3 * Math.sin(a), -0.5 + j / m); } const b = V.length / 3; V.push(0, 0, -0.5, 0, 0, 0.5);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const p = j * n + i, q = j * n + (i + 1) % n; F.push(p, q, q + n, p, q + n, p + n); } for (let i = 0; i < n; i++) { F.push(b, (i + 1) % n, i, b + 1, m * n + i, m * n + (i + 1) % n); } for (let i = 0; i < V.length; i++) C.push(0.5);
    return { V: Float32Array.from(V), T: Uint32Array.from(F), C: Float32Array.from(C) }; }
  function page(o) {
    o = o || {}; const errors = [], vc = new VirtualConsole(), seen = { workers: [], asked: [], back: 0, helpers: [] }, own = new Map(); vc.on('jsdomError', (e) => { if (!/navigation|Not implemented/.test(String(e))) errors.push(String(e && e.stack || e)); }); vc.on('error', (e) => errors.push(String(e)));
    const dom = new JSDOM(html.replace(/<script src[^>]*><\/script>/g, '').replace(/<link rel="stylesheet"[^>]*>/, ''), { url: 'https://app.test/full3d/' + (o.hash || ''), referrer: 'https://app.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc }), w = dom.window;
    w.indexedDB = fake(o.bases, o.idb); if (o.shut) { const all = w.indexedDB, none = fake(new Map(), { none: true }); w.indexedDB = { open: (n) => (n === 'photo3d' ? none : all).open(n) }; } w.crossOriginIsolated = o.isolated !== false; w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
    if (o.session) Object.keys(o.session).forEach((k) => w.sessionStorage.setItem(k, o.session[k])); if (o.local) Object.keys(o.local).forEach((k) => w.localStorage.setItem(k, o.local[k]));
    w.fetch = (u, q) => { seen.asked.push([u, q && q.headers && q.headers.Range]); if (o.net) { const r = o.net(u, q); if (r) return r; } const m = /bytes=(\d+)-(\d+)/.exec(q && q.headers && q.headers.Range || ''); return Promise.resolve({ ok: true, status: m ? 206 : 200, arrayBuffer: () => Promise.resolve(m ? new ArrayBuffer(+m[2] - +m[1] + 1) : /triplane_q8.onnx$/.test(u) ? plan.buffer.slice(0) : new ArrayBuffer(8)) }); };
    w.Worker = function (url) { const me = this; me.url = url; seen.workers.push(me); me.terminate = () => { me.gone = true; }; me.postMessage = (d) => { me.got = d; if (o.work) o.work(me, d); }; };
    w.HTMLCanvasElement.prototype.getContext = function (k) { if (k !== '2d') return null; let c = own.get(this); if (!c) { c = createCanvas(this.width || 300, this.height || 150); own.set(this, c); } return c.getContext('2d'); };
    if (o.gpu) Object.defineProperty(w.navigator, 'gpu', { value: { requestAdapter: () => Promise.resolve({}) } }); if (o.locks) Object.defineProperty(w.navigator, 'locks', { value: o.locks }); if (o.agent) Object.defineProperty(w.navigator, 'userAgent', { value: o.agent }); if (o.standalone) Object.defineProperty(w.navigator, 'standalone', { value: true });
    files.forEach((f) => w.eval(fs.readFileSync(path.join(ROOT, 'full3d', f), 'utf8') + '\n//# sourceURL=' + f));
    const $ = (id) => w.document.getElementById(id), p = { w, $, errors, seen, dom, shown: (id) => { for (let e = $(id); e; e = e.parentElement) if (e.hidden) return false; return true; }, text: (id) => $(id).textContent, click: (id) => $(id).dispatchEvent(new w.MouseEvent('click', { bubbles: true })) };
    if (o.find) w.FEMFind = o.find; w.history.pushState(null, ''); w.history.back = () => { seen.back++; }; return p;
  }
  ok(files.every((f) => fs.existsSync(path.join(ROOT, 'full3d', f))), 'every file the page asks for is there', files);
  const swFiles = JSON.parse(/FILES = (\[[^\]]+\])/.exec(fs.readFileSync(path.join(ROOT, 'full3d', 'sw.js'), 'utf8'))[1].replace(/'/g, '"'));
  ok(files.every((f) => swFiles.indexOf(f) >= 0) && swFiles.every((f) => f === './' || fs.existsSync(path.join(ROOT, 'full3d', f))), 'and its helper keeps the same files', swFiles);
  const fresh = () => { const m = new Map(), k = new Map(); k.set('photo', d); m.set('femmobile-full3d', new Map([['kept', k]])); return m; };
  const finish = (w) => { w.onmessage({ data: { say: 'Part 1 of 2', part: 0.1 } }); w.onmessage({ data: { M: shapeOf(), memory: 2e8 } }); };
  let b = fresh(), p = page({ bases: b, work: (w) => setTimeout(() => finish(w), 5) }), keptOf = (m) => m.get('femmobile-full3d').get('kept');
  await till(() => p.shown('two') && p.text('size'));
  ok(p.shown('two') && !p.shown('busy') && !p.shown('three') && p.seen.asked.length === 0, 'the page shows the object and downloads nothing by itself', p.seen.asked);
  ok(/about 490 MB, downloaded once/.test(p.text('size')) && /photo stays on this device/.test(p.text('size')) && /no sign of an earlier download/.test(p.text('size')) && p.text('go') === 'Download 490 MB and build it the slow way', 'the size is told, and that it is not the photo', p.text('size'));
  ok(/does not show how deep/.test(p.text('two')) && /corner and a little above/.test(p.text('two')), 'and what one photo cannot show');
  ok(!p.shown('other') && !p.shown('last') && !/Home Screen/.test(p.text('size')), 'nothing else is offered', [p.shown('other'), p.shown('last')]);
  p.click('go'); await till(() => p.shown('three'), 8000);
  ok(p.seen.asked.length === 4 && p.seen.asked[2][1] === 'bytes=0-16777215' && p.seen.asked[3][1] === 'bytes=16777216-19999999', 'the network comes in pieces', p.seen.asked.map((a) => a[1]));
  const net = b.get('photo3d').get('bytes'); ok(net.has(NET + 'triplane_q8.onnx.data#1') && net.has(NET + 'decoder.onnx'), 'and is kept under the names that the test pages use', [...net.keys()]);
  const g = p.seen.workers[0]; const old = fs.readFileSync(path.join(ROOT, 'photo3d', 'page.js'), 'utf8'), set = (n) => +new RegExp('\\b' + n + ' = ([0-9.e]+)').exec(old)[1]; ok(g.url === 'slow.js' && /^import '..\/photo3d\/work.js';$/m.test(fs.readFileSync(path.join(ROOT, 'full3d', 'slow.js'), 'utf8')) && g.got.threads === 1 && g.got.many === undefined && g.got.most === set('MOST') && g.got.R === set('GRID') && g.got.end === 20000000 && g.gone, 'it is built the slow way, with the calculation and the settings of the first test page', g.got && [g.got.threads, g.got.many, g.got.R]);
  ok(p.shown('three') && p.shown('foot') && !p.shown('busy') && p.$('three').querySelector('h2').textContent === 'The shape', 'the shape shows, with Done');
  ok(['size', 'part', 'mirror', 'round', 'clean', 'up'].every((k) => p.$('tabs').querySelector('[data-v="' + k + '"]')), 'with all of its controls, Round too');
  await till(() => keptOf(b).has('about') && !keptOf(b).has('photo')); ok(keptOf(b).has('shape') && !keptOf(b).has('photo') && !keptOf(b).has('run'), 'it is kept, and the photo is let go', [...keptOf(b).keys()]);
  ok(/%$/.test(keptOf(b).get('about').width), 'without a length its sizes are parts of the longest side', keptOf(b).get('about'));
  { const m = keptOf(b).get('mesh'); ok(m && m.mm === 0 && m.V.length === keptOf(b).get('shape').V.length && m.T.length === keptOf(b).get('shape').T.length, 'it is kept for the mesher too, without a real size so far', m && m.mm); }
  p.click('mesh'); ok(p.shown('ask') && /one length you know/.test(p.text('ask')) && p.w.document.activeElement === p.$('long') && p.seen.back === 0 && !keptOf(b).has('go'), 'Mesh asks for a length first');
  p.$('long').value = '20'; p.$('long').dispatchEvent(new p.w.Event('input')); p.$('long').dispatchEvent(new p.w.Event('change')); await till(() => /cm/.test(keptOf(b).get('about').width));
  ok(keptOf(b).get('about').width === '20 cm', 'a typed length is kept with it', keptOf(b).get('about'));
  await till(() => keptOf(b).get('mesh').mm); { const m = keptOf(b).get('mesh'), lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; m.V.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v * m.mm); hi[i % 3] = Math.max(hi[i % 3], v * m.mm); });
    const say = (v) => parseFloat(p.text(v)) * 10, off = ['width', 'depth', 'height'].map((k, i) => (hi[i] - lo[i]) / say(k)); ok(!p.shown('ask') && off.every((v) => Math.abs(v - 1) < 0.01), 'with it the mesher gets millimetres: x across, y into the depth, z up', off);
    let vol = 0; for (let i = 0; i < m.T.length; i += 3) { const [a, c, e] = [0, 1, 2].map((q) => [0, 1, 2].map((r) => m.V[3 * m.T[i + q] + r])); vol += (a[0] * (c[1] * e[2] - c[2] * e[1]) + a[1] * (c[2] * e[0] - c[0] * e[2]) + a[2] * (c[0] * e[1] - c[1] * e[0])) / 6; } const sh = shapeOf(); let v0 = 0; for (let i = 0; i < sh.T.length; i += 3) { const [a, c, e] = [0, 1, 2].map((q) => [0, 1, 2].map((r) => sh.V[3 * sh.T[i + q] + r])); v0 += (a[0] * (c[1] * e[2] - c[2] * e[1]) + a[1] * (c[2] * e[0] - c[0] * e[2]) + a[2] * (c[0] * e[1] - c[1] * e[0])) / 6; } ok(Math.abs(vol / v0 - 1) < 0.01, 'not turned inside out or mirrored', vol / v0); }
  p.click('done'); await till(() => p.seen.back); ok(p.seen.back === 1, 'Done leads back to the app'); ok(p.errors.length === 0, 'no errors on the page', p.errors); p.w.close();
  // opened again from the list, with another photo waiting
  keptOf(b).set('photo', d); p = page({ bases: b, hash: '#open' }); await till(() => p.shown('three')); ok(p.shown('three') && !p.shown('two') && p.text('width') === '20 cm', 'Open shows the kept shape, whatever photo waits', p.text('width'));
  p.click('away'); await till(() => !keptOf(b).has('shape')); ok(!keptOf(b).has('about') && !keptOf(b).has('mesh') && p.shown('gone'), 'Remove takes it away'); p.click('back'); await till(() => keptOf(b).has('mesh')); ok(keptOf(b).has('shape') && p.shown('three'), 'Undo brings it back');
  p.click('mesh'); await till(() => p.seen.back); ok(p.seen.back === 1 && keptOf(b).get('go').to === 'mesh', 'Mesh leads to the app, which goes on from there'); p.w.close();
  keptOf(b).delete('mesh'); keptOf(b).delete('go'); p = page({ bases: b, hash: '#mesh' }); await till(() => p.seen.back); ok(p.seen.back === 1 && keptOf(b).get('go').m.mm > 0 && keptOf(b).get('go').to === 'mesh' && p.w.location.hash === '#open', 'a shape kept before is made ready and sent on by itself, once', p.w.location.hash); ok(p.errors.length === 0, 'no errors there', p.errors); p.w.close();
  // the network is there: no download. With the shape there, it says what will be replaced
  p = page({ bases: b }); await till(() => p.shown('two') && p.text('size')); for (let i = 0; i < 30; i++) net.set(NET + 'triplane_q8.onnx.data#' + i, new ArrayBuffer(8)); p.w.close();
  p = page({ bases: b, work: () => {} }); await till(() => p.shown('two') && p.text('size') && p.shown('over')); ok(/already on this device/.test(p.text('size')) && p.text('go') === 'Build it the slow way' && p.shown('over'), 'a device that has the network downloads nothing', p.text('size'));
  p.click('go'); await till(() => p.seen.workers.length); ok(p.seen.asked.length === 0 && p.seen.workers.length === 1, 'indeed nothing'); 
  p.seen.workers[0].onmessage({ data: { say: 'Part 3 of 30', part: 0.1 } }); ok(p.text('stage') === 'Part 3 of 30' && p.$('bar').value === 0.1 && !p.shown('foot'), 'progress shows', p.text('stage'));
  // the phone closes the page in the middle
  const local = {}; for (let i = 0; i < p.w.localStorage.length; i++) { const k = p.w.localStorage.key(i); local[k] = p.w.localStorage.getItem(k); } const id = p.seen.workers[0].got.id; keptOf(b).set('run', { id, next: 3, have: { x: { type: 'float32', data: new Float32Array(1), dims: [1] } }, image: p.seen.workers[0].got.image }); p.w.close();
  ok(local['femmobile.full.at'] === 'Part 3 of 30' && !local['femmobile.full.left'], 'where it was is written down', local);
  p = page({ bases: b, local, work: (w) => setTimeout(() => finish(w), 5) }); await till(() => p.shown('last')); ok(/closed the page at "Part 3 of 30"/.test(p.text('lastText')) && p.shown('on'), 'opened again, it says what happened', p.text('lastText'));
  await till(() => p.seen.workers.length, 4000); ok(p.seen.workers[0].url === 'work.js' && p.seen.workers[0].got.many === 32 && p.seen.workers[0].got.most === 16e6 && p.seen.workers[0].got.from && p.seen.workers[0].got.from.next === 3, 'and goes on by itself from the last finished part'); await till(() => p.shown('three')); await till(() => !keptOf(b).has('run') && !keptOf(b).has('photo')); ok(p.shown('three') && !keptOf(b).has('run'), 'to the shape'); p.w.close();
  // closed in the middle, and the network gone since: nothing is downloaded without a tap on its size
  keptOf(b).set('photo', d); keptOf(b).set('run', { id, next: 3, have: {}, image: 1 }); const parts = [...net.keys()].filter((k) => /#/.test(k)), was = parts.map((k) => net.get(k)); parts.forEach((k) => net.delete(k));
  p = page({ bases: b, local, work: () => {} }); await till(() => p.shown('last') && p.shown('on') && /490/.test(p.text('on'))); await wait(1700); ok(p.seen.asked.length === 0 && p.seen.workers.length === 0 && p.text('on') === 'Download 490 MB and go on', 'without the network it does not go on by itself, and the button names the size', p.text('on')); p.w.close();
  parts.forEach((k, i) => { if (i < 26) net.set(k, was[i]); }); p = page({ bases: b }); await till(() => p.shown('two') && p.text('size')); ok(/and 50 MB are missing/.test(p.text('size')) && p.text('go') === 'Download 50 MB and build it the slow way', 'a download that was cut short says what is left', p.text('size')); p.w.close(); parts.forEach((k, i) => net.set(k, was[i]));
  // out of memory in the middle: what was finished stays
  p = page({ bases: b, isolated: false, work: (w) => setTimeout(() => w.onmessage({ data: { bad: 'Out of memory' } }), 5) }); await till(() => p.shown('two') && p.text('size')); p.click('on'); await till(() => p.shown('fail') && p.shown('last')); ok(keptOf(b).has('run') && p.shown('on') && p.shown('two') && /Close other apps/.test(p.text('badHelp')), 'after a failure it can go on from the last finished part', p.text('lastText')); p.w.close();
  // another tab is building
  p = page({ bases: b, local, locks: { query: () => Promise.resolve({ held: [{ name: 'femmobile-full3d' }] }), request: (n, o, f) => Promise.resolve(f(null)) } }); await till(() => p.shown('none')); ok(/another tab/.test(p.text('none')) && p.w.localStorage.getItem('femmobile.full.at') === 'Part 3 of 30', 'a second tab leaves the first one alone', p.text('none')); p.w.close();
  // the words about the last picture are not told of a new one
  keptOf(b).delete('run'); p = page({ bases: b, local: Object.assign({}, local, { 'femmobile.full.of': '1' }) }); await till(() => p.shown('two') && p.text('size')); await wait(20); ok(!p.shown('last'), 'a new photo is not greeted with where the last one stopped', p.text('lastText'));
  // pressed twice, and another photo handed over by a second tab meanwhile
  p.w.close(); { let held = 0; const locks = { query: () => Promise.resolve({ held: [] }), request: (n, o, f) => new Promise((ok) => setTimeout(() => { if (held) { ok(f(null)); return; } held++; Promise.resolve(f({})).then(() => { held--; ok(); }); }, 5)) };
    p = page({ bases: b, isolated: false, locks, work: (w) => setTimeout(() => finish(w), 40) }); await till(() => p.shown('two') && p.text('size')); p.click('go'); p.click('go'); await till(() => p.seen.workers.length); keptOf(b).set('photo', Object.assign({}, d, { made: 1 })); await till(() => p.shown('three')); await wait(60); ok(p.seen.workers.length === 1 && !p.shown('fail'), 'two presses build once'); ok(keptOf(b).get('photo') && keptOf(b).get('photo').made === 1 && !keptOf(b).has('run') && held === 0, 'a photo that came meanwhile is left'); ok(p.w.document.activeElement === p.$('three').querySelector('h2'), 'the finished shape takes the focus'); p.w.close(); keptOf(b).set('photo', d); }
  // left by hand: it waits for a tap
  keptOf(b).set('photo', d); keptOf(b).set('run', { id, next: 5, have: {}, image: 1 }); p = page({ bases: b, local: Object.assign({}, local, { 'femmobile.full.left': '1' }) }); await till(() => p.shown('last')); await wait(1700); ok(/It was left at/.test(p.text('lastText')) && p.seen.workers.length === 0, 'left by hand, it waits', p.text('lastText')); p.click('on'); await till(() => p.seen.workers.length); ok(p.seen.workers[0].got.from.next === 5, 'and goes on with a tap'); p.w.close();
  // a half-way state of another photo is not used
  keptOf(b).set('run', { id: id + 1, next: 5, have: {}, image: 1 }); p = page({ bases: b }); await till(() => p.shown('two') && p.text('size')); await wait(20); ok(!p.shown('last') && !keptOf(b).has('run'), 'what belongs to another photo is let go'); p.w.close();
  // the slow way was closed by the phone: the lighter way is offered, and waits for a tap; there several threads fail and one goes on
  p = page({ bases: b, local: Object.assign({}, local, { 'femmobile.full.way': 'slow' }), work: (w, m) => setTimeout(() => (m.threads > 1 ? w.onmessage({ data: { bad: 'worker threads did not start' } }) : finish(w)), 5) }); Object.defineProperty(p.w.navigator, 'hardwareConcurrency', { value: 8 }); await till(() => p.shown('last') && p.shown('on')); await wait(1700); ok(p.seen.workers.length === 0 && p.text('on') === 'Build it the lighter way' && /closed the page at "Part 3 of 30"/.test(p.text('lastText')) && /needs less memory/.test(p.text('lastText')), 'after the slow way was closed by the phone, the lighter one is offered', [p.text('on'), p.text('lastText')]); p.click('on'); await till(() => p.shown('three')); ok(p.seen.workers.length === 2 && p.seen.workers[0].got.threads === 4 && p.seen.workers[1].got.threads === 1, 'when several threads fail, one goes on', p.seen.workers.map((w) => w.got.threads)); await till(() => !keptOf(b).has('photo')); await wait(20); p.w.close();
  keptOf(b).set('photo', d); p = page({ bases: b, isolated: false, work: (w) => setTimeout(() => w.onmessage({ data: { bad: 'The network saw no solid object in this picture.' } }), 5) }); await till(() => p.shown('two') && p.text('size')); p.click('go'); await till(() => p.shown('fail')); ok(p.seen.workers[0].got.threads === 1, 'without the two headers it runs on one thread'); ok(/no solid object/.test(p.text('bad')) && /another photo/.test(p.text('badHelp')) && p.shown('two') && keptOf(b).has('photo'), 'a failure says what to do, and the photo stays', p.text('badHelp')); p.w.close();
  // the slow way runs out of memory: the same offer
  p = page({ bases: b, isolated: false, work: (w) => setTimeout(() => (w.url === 'slow.js' ? w.onmessage({ data: { bad: 'Out of memory' } }) : finish(w)), 5) }); await till(() => p.shown('two') && p.text('size')); ok(!p.shown('last'), 'at first there is one way'); p.click('go'); await till(() => p.shown('fail') && p.shown('last')); ok(p.text('on') === 'Build it the lighter way' && p.shown('go'), 'after the slow way failed, the lighter one is offered too', p.text('on')); { const l2 = {}; for (let i = 0; i < p.w.localStorage.length; i++) { const k = p.w.localStorage.key(i); l2[k] = p.w.localStorage.getItem(k); } const q = page({ bases: b, local: l2 }); await till(() => q.shown('last') && q.shown('on') && q.text('on') !== 'Go on from there'); ok(q.text('on') === 'Build it the lighter way' && /^You can build it the lighter way/.test(q.text('lastText')) && q.$('last').querySelector('h2').textContent === 'The slow way stopped last time', 'also when the page is opened again', q.text('lastText')); q.w.close(); }
  p.click('on'); await till(() => p.shown('three')); ok(p.seen.workers.length === 2 && p.seen.workers[1].url === 'work.js' && !p.seen.workers[1].got.from && !p.w.localStorage.getItem('femmobile.full.short'), 'and builds it'); await till(() => !keptOf(b).has('photo')); await wait(20); p.w.close(); keptOf(b).set('photo', d);
  // a computer with a graphics chip: the slow way stays the first choice
  p = page({ bases: b, gpu: true }); await till(() => p.shown('two') && p.text('size')); ok(p.text('go') === 'Build it the slow way' && p.shown('other') && /graphics chip/.test(p.text('other')), 'the graphics chip is the second choice', p.text('other')); p.w.close();
  // the app could not run the finder: it is tried once more on this page
  { const poor = Object.assign({}, d, { by: 'the colours alone. The tool that finds the object did not run, because memory ran out. (Out of memory)', made: 77 }), some = fresh(); some.get('femmobile-full3d').get('kept').set('photo', poor); let n = 0; const whole = new Uint8ClampedArray(poor.px.length).fill(255);
    p = page({ bases: some, find: (q) => { n++; return Promise.resolve({ px: whole, w: q.w, h: q.h, made: q.made, by: 'the network, on the page of the full 3D object.' }); } }); await till(() => p.shown('two') && p.text('size')); ok(n === 1 && !p.shown('busy') && keptOf(some).get('photo').px === whole && !keptOf(some).get('photo').outline, 'where the app went by the colours alone, the finder is tried again here', [n, keptOf(some).get('photo').by]); const c0 = p.$('seen').getContext('2d').getImageData(256, 256, 1, 1).data; ok(c0[3] === 255, 'and what it found is shown'); p.w.close();
    keptOf(some).set('photo', poor); n = 9; p = page({ bases: some, find: (q) => Promise.resolve({ px: new Uint8ClampedArray(whole.length), w: q.w, h: q.h, made: q.made, by: 'x' }) }); await till(() => p.shown('two') && p.text('size')); ok(keptOf(some).get('photo').px === poor.px, 'an answer with nothing in it does not take the place of the photo'); p.w.close(); n = 1;
    keptOf(some).set('photo', poor); p = page({ bases: some, local: { 'femmobile.full.sought': '77' }, find: () => { n++; return Promise.resolve(null); } }); await till(() => p.shown('two') && p.text('size')); ok(n === 1, 'once for each photo'); p.w.close();
    p = page({ bases: some, find: () => { n++; return Promise.reject(new Error('Out of memory')); } }); await till(() => p.shown('two') && p.text('size')); ok(n === 2 && keptOf(some).get('photo').px === poor.px && p.shown('go'), 'where it does not run here either, the page goes on with what there is'); p.w.close();
    for (const by of [poor.by + ' Then corrected by hand.', 'the colours alone. You went on without the tool that finds the object.', 'the colours alone. The tool that finds the object saw none in this photo.', 'the network.']) { keptOf(some).set('photo', Object.assign({}, poor, { by })); p = page({ bases: some, find: () => { n++; return Promise.resolve(null); } }); await till(() => p.shown('two') && p.text('size')); p.w.close(); } ok(n === 2, 'and never against what a hand did or asked for', n); }
  { const finder = fs.readFileSync(path.join(ROOT, 'full3d', 'find.js'), 'utf8'); ok(finder.indexOf("'" + from('CUT') + "'") > 0 && finder.indexOf(from('LIB') + 'ort.wasm.min.mjs') > 0, 'it takes the same files as the test page'); }
  // why the network has to be downloaded
  { const told = async (o) => { const q = page(Object.assign({ bases: fresh() }, o)); await till(() => q.shown('two') && q.text('size')); const s = q.text('size'), l = q.$('log').value; q.w.close(); ok(s.length < 420 && l.indexOf('MB missing') > 0, 'short, and in the report too', [s.length, l]); return s; };
    ok(/is no longer here/.test(await told({ local: { 'photo3d-log': '   1.0 s  The network was already here' } })), 'it was here, as the first test page wrote down'); ok(/is no longer here/.test(await told({ local: { 'femmobile.full.net': 'here' } })), 'or as this page did');
    { const q = page({ bases: fresh(), local: { 'femmobile.full.log': '  61.0 s  Shape ready after 1 min' } }); await till(() => q.shown('two') && q.text('size')); ok(q.w.localStorage.getItem('femmobile.full.net') === 'here' && !/Shape ready/.test(q.w.localStorage.getItem('femmobile.full.log')), 'which is remembered, as the report is written over'); q.w.close(); }
    { const two = fresh(); two.set('photo3d', new Map([['bytes', new Map([[NET + 'decoder.onnx', new ArrayBuffer(8)]])]])); const s = await told({ bases: two, local: { 'femmobile.full.net': 'lost' } }); ok(/did not keep it last time/.test(s) && !/then kept here|Part of it/.test(s), 'with only the small files here it is not called a part', s); }
    ok(/did not keep it last time/.test(await told({ local: { 'femmobile.full.net': 'lost' } })), 'the browser kept nothing'); ok(/You deleted it/.test(await told({ local: { 'femmobile.full.net': 'gone' } })), 'it was deleted by hand');
    let shut = page({ bases: fresh(), shut: true, local: { 'femmobile.full.at': 'Part 2 of 12' } }); await till(() => shut.w.sessionStorage.getItem('femmobile.full.store')); await wait(20); ok(shut.w.sessionStorage.getItem('femmobile.full.store') === '1' && !shut.shown('two') && shut.w.localStorage.getItem('femmobile.full.at') === 'Part 2 of 12', 'a store that does not open is tried once more with the page'); shut.w.close();
    shut = page({ bases: fresh(), shut: true, session: { 'femmobile.full.store': '1' } }); await till(() => shut.shown('two') && shut.text('size')); ok(/does not open its storage/.test(shut.text('size')) && !/then kept here/.test(shut.text('size')), 'and is not taken for an empty one', shut.text('size')); shut.w.close(); }
  // a browser that does not keep the shape
  const lost = fresh(), lim = {}; p = page({ bases: lost, idb: lim, work: (w) => setTimeout(() => finish(w), 5) }); await till(() => p.shown('two') && p.text('size')); lim.full = true; p.click('go'); await till(() => p.shown('three') && p.shown('unkept')); await wait(30); ok(p.shown('unkept') && keptOf(lost).has('photo') && !keptOf(lost).has('shape'), 'a shape that cannot be kept is told, and the photo stays', [...keptOf(lost).keys()]); p.w.close();
  // the ways in and out
  p = page({ bases: new Map() }); await till(() => p.shown('none')); ok(/no photo here yet/.test(p.text('none')), 'without a photo and a shape it says where to go'); p.w.close();
  p = page({ bases: new Map(), hash: '#open' }); await till(() => p.shown('none')); ok(/no longer on this device/.test(p.text('none')), 'a shape that is gone is told'); p.w.close();
  const home = fresh(); p = page({ bases: home, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', standalone: true }); p.w.navigator.gpu = { requestAdapter: () => Promise.resolve({}) }; await till(() => p.shown('two') && p.text('size')); ok(/Home Screen keeps its own files/.test(p.text('size')) && !p.shown('other'), 'on the Home Screen of an iPhone it tells why, and offers the processor only', [p.text('size'), p.shown('other')]);
  p.click('fix'); await till(() => p.seen.back); ok((keptOf(home).get('go') || {}).to === 'outline' && p.seen.back === 1, 'Correct the outline leads back to it'); p.w.close();
  p = page({ bases: b }); await till(() => p.shown('two') && p.shown('drop') === false); p.w.document.querySelector('details').open = true; await till(() => !p.$('drop').hidden); p.click('drop'); ok(net.has(NET + 'decoder.onnx') && /Tap again/.test(p.text('drop')), 'deleting the network asks once more'); p.click('drop'); await till(() => [...net.keys()].every((k) => k.indexOf(NET) !== 0)); ok([...net.keys()].every((k) => k.indexOf(NET) !== 0) && keptOf(b).has('photo'), 'then it goes, and the photo stays'); await till(() => p.w.localStorage.getItem('femmobile.full.net') === 'gone'); ok(p.w.localStorage.getItem('femmobile.full.net') === 'gone', 'and that is remembered'); ok(p.errors.length === 0, 'no errors', p.errors); p.w.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test itself stopped:', e); process.exit(1); });
