// Tests of the photo outline on the saved pictures in pictures/ (made by make-pictures.js, which also wrote the true outlines).
// Run from this folder: node test-outline.js     It needs the build folder's packages (npm install in ../build) to read the JPEG files.
const fs = require('fs');
const path = require('path');
const { loadImage, createCanvas } = require('../build/node_modules/@napi-rs/canvas');
const P = require('./outline.js');
const dir = path.join(__dirname, 'pictures');
const truth = JSON.parse(fs.readFileSync(path.join(dir, 'truth.json'), 'utf8'));

let pass = 0, fail = 0;
function ok(cond, name, extra) { if (cond) pass++; else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? '   ' + extra : '')); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; let t = L2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
// the furthest that any point of the closed row A lies from the closed row B
function apart(A, B) { let w = 0; for (const p of A) { let b = Infinity; for (let k = 0; k < B.length; k++) b = Math.min(b, segDist(p, B[k], B[(k + 1) % B.length])); w = Math.max(w, b); } return w; }
function middle(T) { let x = 0, y = 0; T.forEach((p) => { x += p[0]; y += p[1]; }); return [x / T.length, y / T.length]; }
async function pixels(name) {
  const im = await loadImage(path.join(dir, name + '.jpg')), c = createCanvas(im.width, im.height), g = c.getContext('2d');
  g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height);
}
function arcs(o) { return o.sweep.filter((s) => s !== 0).length; }

(async () => {
  // ---- lines and arcs through a contour that is known exactly ----
  (function () {
    const row = (pts, step) => { const C = []; pts.forEach((a, k) => { const b = pts[(k + 1) % pts.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); for (let i = 0; i < n; i++) C.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); }); return C; };
    const box = P.fit(row([[10, 20], [210, 20], [210, 120], [10, 120]], 1), 2, 1);
    ok(box.pts.length === 4 && arcs(box) === 0, 'an exact rectangle gives 4 straight sides', JSON.stringify(box));
    ok(apart(box.pts, [[10, 20], [210, 20], [210, 120], [10, 120]]) < 0.5, 'its corners are the true corners');
    const ring = []; for (let i = 0; i < 400; i++) ring.push([100 + 60 * Math.cos(i * Math.PI / 200), 80 + 60 * Math.sin(i * Math.PI / 200)]);
    const circ = P.fit(ring, 2, 1);
    ok(circ.pts.length === 2 && near(Math.abs(circ.sweep[0]), Math.PI, 1e-9) && near(Math.abs(circ.sweep[1]), Math.PI, 1e-9), 'an exact circle gives two half turns');
    ok(near(Math.hypot(circ.pts[1][0] - circ.pts[0][0], circ.pts[1][1] - circ.pts[0][1]), 120, 0.5), 'with the true diameter');
    const stad = []; let i;
    for (i = 0; i < 200; i++) stad.push([100 + i, 50]);
    for (i = 0; i < 160; i++) stad.push([300 + 50 * Math.sin(i * Math.PI / 160), 100 - 50 * Math.cos(i * Math.PI / 160)]);
    for (i = 0; i < 200; i++) stad.push([300 - i, 150]);
    for (i = 0; i < 160; i++) stad.push([100 - 50 * Math.sin(i * Math.PI / 160), 100 + 50 * Math.cos(i * Math.PI / 160)]);
    const slot = P.fit(stad, 2, 1);
    ok(slot.pts.length === 4 && arcs(slot) === 2, 'an exact slot gives 2 straight sides and 2 arcs', JSON.stringify(slot));
    ok(slot.sweep.filter((s) => s).every((s) => near(Math.abs(s), Math.PI, 0.12)), 'each arc is a half turn', JSON.stringify(slot.sweep));
    ok(apart(P.sample(slot, 96), stad) < 1 && apart(stad, P.sample(slot, 96)) < 1, 'and the outline lies on the contour');
    const a = P.arcOf([0, 0], [10, 0], Math.PI);
    ok(near(a.c[0], 5, 1e-9) && near(a.c[1], 0, 1e-9) && near(a.r, 5, 1e-9), 'arcOf: a half turn has its centre in the middle of the chord');
  })();

  // ---- the saved pictures ----
  const scans = {};
  for (const name of Object.keys(truth)) {
    const T = truth[name], e = T.expect, sc = P.scan(await pixels(name)); scans[name] = sc;
    ok(sc.version === 1 && sc.unit === 'px' && sc.width === T.width && sc.height === T.height, name + ': the result names its version, unit and size');
    if (e.busy) continue;   // a busy picture is searched from a touched spot, further down
    ok(sc.objects.length === e.objects, name + ': ' + e.objects + ' object(s) found', 'found ' + sc.objects.length);
    if (e.merged) continue;
    T.objects.forEach((t, ti) => {
      const m = middle(t), o = sc.objects.find((q) => q.box[0] < m[0] && m[0] < q.box[2] && q.box[1] < m[1] && m[1] < q.box[3]);
      ok(!!o, name + ' #' + (ti + 1) + ': the object at its true place is found'); if (!o) return;
      const cutOne = o.cut, S = P.sample(o.outline, 96), diag = Math.hypot(o.box[2] - o.box[0], o.box[3] - o.box[1]);
      if (cutOne) return;
      const off = Math.max(apart(S, t), apart(t, S)), most = (e.hard ? 0.025 : 0.015) * diag;
      ok(off <= most, name + ' #' + (ti + 1) + ': the outline lies within ' + (e.hard ? '2.5' : '1.5') + '% of the true one', (100 * off / diag).toFixed(2) + '%');
      ok(o.err <= o.tol, name + ' #' + (ti + 1) + ': the outline follows the traced edge within its own tolerance', o.err.toFixed(2) + ' of ' + o.tol.toFixed(2));
      if (T.objects.length === 1 && !e.hard) {
        if (e.sides !== undefined) ok(o.outline.pts.length === e.sides, name + ': ' + e.sides + ' sides', 'got ' + o.outline.pts.length);
        if (e.arcs !== undefined) ok(arcs(o.outline) === e.arcs, name + ': ' + e.arcs + ' arcs', 'got ' + arcs(o.outline));
        if (e.circle) ok(o.outline.pts.length === 2 && near(Math.abs(o.outline.sweep[0]), Math.PI, 1e-9), name + ': found as a circle');
        if (e.holes !== undefined) ok(o.holes === e.holes, name + ': ' + e.holes + ' hole(s) counted', 'got ' + o.holes);
      }
    });
    if (e.cut !== undefined) ok(sc.objects.filter((o) => o.cut).length === e.cut, name + ': ' + e.cut + ' object(s) marked as cut by the edge of the picture');
    if (e.cut !== undefined) ok(!sc.objects[0].cut && sc.objects[sc.objects.length - 1].cut, name + ': whole objects are listed before cut ones');
  }

  // ---- more than one object: the pick by a tap ----
  (function () {
    const sc = scans.two, T = truth.two.objects;
    T.forEach((t, k) => { const m = middle(t), o = P.at(sc, m[0], m[1]); ok(o && o.box[0] < m[0] && m[0] < o.box[2], 'two: a tap on object ' + (k + 1) + ' picks that object'); });
    ok(P.at(sc, 20, 20) === null, 'two: a tap on the bare table picks nothing');
    ok(sc.objects.length === 2, 'two: such taps add nothing to the list');
    const three = scans.three; ok(P.at(three, 170, 170).outline.pts.length === 2, 'three: a tap on the disc picks the disc');
  })();
  // two objects that touch come out as one; a tap can still take the part of one colour
  (function () {
    const sc = scans.touch, whole = sc.objects[0], before = sc.objects.length;
    ok(whole.box[2] - whole.box[0] > 330, 'touch: the two touching objects are found as one');
    const disc = P.part(sc, 440, 240);
    ok(disc && disc.picked && disc.outline.pts.length === 2, 'touch: the colour under a tap on the disc gives the disc alone', disc && JSON.stringify(disc.outline));
    ok(disc && near(Math.hypot(disc.outline.pts[1][0] - disc.outline.pts[0][0], disc.outline.pts[1][1] - disc.outline.pts[0][1]), 180, 6), 'touch: with its true diameter');
    const block = P.part(sc, 200, 240);
    ok(block && block.box[2] < 380 && block.box[0] < 156, 'touch: and on the block gives the part of the block that shows', block && JSON.stringify(block.box));
    ok(sc.objects.length === before + 2, 'touch: both are added to the list');
    ok(P.part(sc, 20, 20) === null, 'touch: the colour of the bare table gives nothing');
  })();

  // ---- a busy picture: the object is found from a touched spot, by the edges round it, and built up from its parts ----
  (function () {
    const sc = scans.room, T = truth.room.objects, far = (o, t) => { const S = P.sample(o.outline, 96); return Math.max(apart(S, t), apart(t, S)) / Math.hypot(o.box[2] - o.box[0], o.box[3] - o.box[1]); };
    const start = sc.objects.length, body = P.grow(sc, 330, 259);
    ok(!!body && body.picked && !body.cut, 'room: a touch on the body of the mug finds it, whole');
    ok(body && far(body, T[0]) < 0.03, 'room: its outline lies within 3% of the true one, for all the shading across it', body && (100 * far(body, T[0])).toFixed(2) + '%');
    const again = P.grow(sc, 290, 300);
    ok(again && Math.abs(again.area - body.area) < 0.04 * body.area, 'room: a touch elsewhere on the body finds the same piece', again && (again.area / body.area).toFixed(3));
    sc.objects.splice(sc.objects.indexOf(again), 1);
    const base = P.grow(sc, 330, 389);
    ok(!!base && base.box[1] > 350 && base.box[3] < 420, 'room: a touch on the base finds the base alone', base && JSON.stringify(base.box.map(Math.round)));
    ok(sc.objects.length === start + 2, 'room: each find is added to the list');
    const stool = P.grow(sc, 115, 192);
    ok(!!stool && stool.box[2] < 180, 'room: a touch on the stool behind finds the stool');
    ok(P.join(sc, body, stool) === null && sc.objects.indexOf(stool) >= 0, 'room: two finds that lie apart are not joined');
    const mug = P.join(sc, body, base);
    ok(!!mug && far(mug, T[2]) < 0.03, 'room: body and base joined give the outline of both, within 3%', mug && (100 * far(mug, T[2])).toFixed(2) + '%');
    ok(mug && sc.objects.indexOf(mug) >= 0 && sc.objects.indexOf(body) < 0 && sc.objects.indexOf(base) < 0, 'room: the joined object takes the place of its parts in the list');
    ok(mug && P.at(sc, 330, 259) === mug && P.at(sc, 330, 389) === mug, 'room: a tap on either part now picks the whole');
    ok(P.wider(sc, mug, 1) === null && P.wider(sc, mug, -1) === null, 'room: a joined object has no wider or narrower find');
    const more = P.wider(sc, stool, 1), less = P.wider(sc, stool, -1);
    ok((more === null || more.area > stool.area) && (less === null || less.area < stool.area), 'room: a wider find is larger and a narrower one smaller, where there is one');
    ok(P.grow(sc, -5, 100) === null && P.grow(sc, 100, 9999) === null, 'room: a spot outside the picture finds nothing');
  })();
  // ---- the touched-spot search on plain drawn shapes: the steepest edge there is, and a thin object ----
  (function () {
    const W = 400, H = 300, plain = (inside) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = inside(x, y) ? 15 : 245, i = 4 * (y * W + x); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return { data: d, width: W, height: H }; };
    const disc = P.grow(P.scan(plain((x, y) => Math.hypot(x - 200, y - 150) < 70)), 200, 150), full = Math.PI * 70 * 70;
    ok(!!disc && Math.abs(disc.area - full) < 0.06 * full, 'a black disc on white is found from a touch, though its edge is as steep as an edge gets', disc && (disc.area / full).toFixed(3));
    const bar = P.grow(P.scan(plain((x, y) => x >= 80 && x < 320 && y >= 148 && y < 152)), 200, 150);
    ok(!!bar && bar.box[2] - bar.box[0] > 220 && bar.box[3] - bar.box[1] < 12, 'a thin bar is found whole, not trimmed away as a tail', bar && JSON.stringify(bar.box.map(Math.round)));
  })();

  // ---- squaring up, and the outline in metres ----
  (function () {
    const o = scans.plate.objects[0].outline, q = P.square(o);
    let straight = true; q.pts.forEach((a, k) => { const b = q.pts[(k + 1) % q.pts.length]; if (Math.abs(b[0] - a[0]) > 1e-9 && Math.abs(b[1] - a[1]) > 1e-9) straight = false; });
    ok(straight, 'square: the plate that lies 7 degrees askew gets level and plumb sides', JSON.stringify(q.pts));
    const w = Math.max(...q.pts.map((p) => p[0])) - Math.min(...q.pts.map((p) => p[0])), h = Math.max(...q.pts.map((p) => p[1])) - Math.min(...q.pts.map((p) => p[1]));
    ok(near(w, 300, 5) && near(h, 170, 5), 'square: and keeps its true size of 300 by 170', w.toFixed(1) + ' by ' + h.toFixed(1));
    ok(o.pts[0][1] !== o.pts[1][1] && q.sweep.length === o.sweep.length, 'square: the outline given is left as it was');
    const skew = P.square(scans.skew.objects[0].outline);
    ok(skew.pts.some((a, k) => { const b = skew.pts[(k + 1) % 4]; return Math.abs(b[0] - a[0]) > 1 && Math.abs(b[1] - a[1]) > 1; }), 'square: a side that truly slants stays slanted');
    const d = scans.dshape.objects[0].outline, m = P.toMetres(d, 0.001), xs = m.pts.map((p) => p[0]), ys = m.pts.map((p) => p[1]);
    ok(m.version === 1 && m.unit === 'm', 'toMetres: names its version and unit');
    ok(near(Math.min(...xs), 0, 1e-9) && near(Math.min(...ys), 0, 1e-9), 'toMetres: the lower left corner is at (0, 0)');
    ok(near(Math.max(...ys) - Math.min(...ys), 0.22, 0.004), 'toMetres: 220 pixels at 1 mm each are 0.22 m', (Math.max(...ys) - Math.min(...ys)).toFixed(4));
    ok(m.sweep.every((s, k) => s === -d.sweep[k] || (s === 0 && d.sweep[k] === 0)), 'toMetres: y points up, so every arc turns the other way');
    const top = d.pts.reduce((a, b) => (b[1] < a[1] ? b : a)), topM = m.pts[d.pts.indexOf(top)];
    ok(near(topM[1], Math.max(...ys), 1e-9), 'toMetres: the top of the picture is the top of the drawing');
  })();

  // ---- pictures with nothing to find ----
  (function () {
    const flat = { width: 320, height: 240, data: new Uint8ClampedArray(320 * 240 * 4).fill(200) };
    ok(P.scan(flat).objects.length === 0, 'a plain picture has no object');
    ok(P.at(P.scan(flat), 100, 100) === null, 'and a tap on it picks nothing');
    const tiny = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(90) };
    ok(P.scan(tiny).objects.length === 0, 'a picture of a few pixels is taken without an error');
  })();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
