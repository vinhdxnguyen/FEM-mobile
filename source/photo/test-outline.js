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

  // ---- an object of many colours on an even, patterned surround: found whole, from the outside in ----
  (function () {
    const W = 400, H = 300, paint = (f) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(x, y), i = 4 * (y * W + x); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } return { data: d, width: W, height: H }; };
    const pack = paint((x, y) => {
      if (x >= 100 && x < 300 && y >= 90 && y < 210) {
        if (Math.hypot((x - 215) / 45, (y - 150) / 30) < 1) return [250, 250, 250];   // a white lid
        if (x >= 112 && x < 150) return [200, 40, 40];                                   // a red band of print
        if (x >= 265 && x < 290 && y >= 100 && y < 130) return [30, 150, 150];           // a teal patch
        return [205, 225, 240];
      }
      return (x + y) % 20 < 2 || (x - y + 400) % 20 < 2 ? [188, 203, 178] : [200, 215, 190];   // a patterned cloth
    });
    const sc = P.scan(pack), o = P.grow(sc, 130, 150), full = 200 * 120;
    ok(!!o && Math.abs(o.area - full) < 0.08 * full, 'printed pack: a touch on its red band finds the whole pack, not the band', o && (o.area / full).toFixed(3));
    ok(o && o.box[0] > 92 && o.box[2] < 308 && o.box[1] > 82 && o.box[3] < 218, 'printed pack: and none of the cloth it lies on', o && JSON.stringify(o.box.map(Math.round)));
    const less = o && P.wider(sc, o, -1);
    ok(!!less && less.area < 0.5 * full, 'printed pack: Take less steps in to the band that was touched', less && (less.area / full).toFixed(3));
    const back = less && P.wider(sc, less, 1);
    ok(!!back && Math.abs(back.area - full) < 0.08 * full, 'printed pack: and Take more leads back out to the whole pack', back && (back.area / full).toFixed(3));
  })();
  // ---- parts that lie a little apart: joined straight across the gap ----
  (function () {
    const W = 400, H = 300, paint = (f) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(x, y), i = 4 * (y * W + x); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } return { data: d, width: W, height: H }; };
    const sc = P.scan(paint((x, y) => {
      if (x >= 150 && x < 250 && y >= 150 && y < 250) return [30, 40, 120];     // the body
      if (x >= 190 && x < 250 && y >= 100 && y < 130) return [245, 245, 245];   // half of a lid, 20 above the body
      if (x >= 150 && x < 190 && y >= 100 && y < 130) return [230, 140, 30];    // the other half, against the first
      if (x >= 320 && x < 360 && y >= 30 && y < 60) return [20, 130, 40];       // something else, far off
      if (x >= 140 && x < 260 && y >= 250 && y < 270) return [120, 20, 20];     // a base against the body
      return [128, 128, 128];
    }));
    const stand = P.grow(sc, 200, 200), body = stand && P.wider(sc, stand, -1), lidAll = P.grow(sc, 220, 115), other = P.grow(sc, 340, 45);
    ok(!!body && !!lidAll && !!other && Math.abs(body.area - 10000) < 400, 'apart: each part is found from a touch', body && body.area.toFixed(0));
    ok(lidAll && Math.abs(lidAll.area - 3000) < 240, 'apart: two halves of different colour that touch are found as one', lidAll && lidAll.area.toFixed(0));
    const lid = lidAll && P.wider(sc, lidAll, -1);
    ok(!!lid && Math.abs(lid.area - 1800) < 200, 'apart: Take less gives the half that was touched', lid && lid.area.toFixed(0));
    ok(P.join(sc, body, other) === null, 'apart: a part that lies far off is not joined');
    const two = lid && P.join(sc, body, lid);
    ok(!!two && two.bridged === true && Math.abs(two.area - 13000) < 520, 'apart: a part 20 above the body is joined, and the gap between them filled', two && two.area.toFixed(0));
    const halfAll = P.grow(sc, 170, 115), half = halfAll && P.wider(sc, halfAll, -1);
    ok(!!half && Math.abs(half.area - 1200) < 200, 'apart: the other half is found alone the same way', half && half.area.toFixed(0));
    const all = two && half && P.join(sc, two, half);
    ok(!!all && Math.abs(all.area - 15000) < 600, 'apart: a part added against the first widens the fill to match', all && all.area.toFixed(0));
    ok(all && all.box[0] > 144 && all.box[2] < 256 && all.box[1] > 94 && all.box[3] < 256, 'apart: the whole is one outline round body and lid', all && JSON.stringify(all.box.map(Math.round)));
    const baseAll = P.grow(sc, 200, 260), base = baseAll && P.wider(sc, baseAll, -1), stood = all && base && P.join(sc, all, base);
    ok(!!stood && !stood.bridged && Math.abs(stood.area - 17400) < 700, 'apart: a base that touches the body is joined as it is, with nothing filled', stood && stood.area.toFixed(0) + ' ' + stood.bridged);
  })();

  // ---- pictures with nothing to find ----
  (function () {
    const flat = { width: 320, height: 240, data: new Uint8ClampedArray(320 * 240 * 4).fill(200) };
    ok(P.scan(flat).objects.length === 0, 'a plain picture has no object');
    ok(P.at(P.scan(flat), 100, 100) === null, 'and a tap on it picks nothing');
    const tiny = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(90) };
    ok(P.scan(tiny).objects.length === 0, 'a picture of a few pixels is taken without an error');
  })();

  // ---- a rough cut-out laid onto the edges of the photo ----
  // rough: the true shape on 320 x 320 dots, soft, with its rim pushed in and out by up to d pixels of the picture, as a small network leaves it
  function rough(T, W, H, d) {
    const n = 320, m = new Float32Array(n * n), c = createCanvas(W, H), g = c.getContext('2d'); g.fillStyle = '#000'; g.beginPath(); T.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill();
    const D = g.getImageData(0, 0, W, H).data, at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : D[4 * (Math.floor(y) * W + Math.floor(x)) + 3] / 255);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const X = (x + 0.5) * W / n, Y = (y + 0.5) * H / n, dx = d * Math.sin(X * 0.021 + 1 + 2 * Math.sin(Y * 0.013)), dy = d * Math.sin(Y * 0.024 + 2 + 2 * Math.sin(X * 0.017)); let s = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += at(X + dx + 2 * i, Y + dy + 2 * j); m[y * n + x] = s / 25;
    }
    return m;
  }
  const rms = (A, B) => Math.sqrt(A.reduce((s, p) => { let b = Infinity; for (let k = 0; k < B.length; k++) b = Math.min(b, segDist(p, B[k], B[(k + 1) % B.length])); return s + b * b; }, 0) / A.length);
  for (const name of ['plate', 'bracket', 'disc', 'slot', 'rounded', 'arch', 'skew', 'faint', 'stripes', 'gusset', 'desk', 'deep']) {
    const img = await pixels(name), T = truth[name].objects[0], m = rough(T, img.width, img.height, 6), a = P.scan(img), b = P.scan(img), n = a.objects.length; b.objects = [];
    const alone = P.cutout(b, m, 320, 320), both = P.cutout(a, m, 320, 320);
    ok(alone && rms(alone.contour, T) < 2, name + ': a cut-out up to 8 pixels off is brought back to the edge', alone && rms(alone.contour, T).toFixed(2));
    ok(both && rms(both.contour, T) < 3 && a.objects[0] === both && a.objects.length <= n && a.objects.every((o, i) => o.id === i + 1), name + ': beside the search it is one object, the first', both && [rms(both.contour, T).toFixed(2), a.objects.length, n]);
  }
  {
    const img = await pixels('dshape'), T = truth.dshape.objects[0], sc = P.scan(img), o = P.cutout(sc, rough(T, img.width, img.height, 2), 320, 320);
    ok(o && o.rings.length === 1, 'a hole that the cut-out does not show comes from the search', o && o.rings.length);
    const two = await pixels('two'), s2 = P.scan(two), right = P.cutout(s2, rough(truth.two.objects[1], two.width, two.height, 4), 320, 320);
    ok(right && s2.objects.length === 2 && s2.objects[0] === right && rms(right.contour, truth.two.objects[1]) < 2, 'of two objects the one the cut-out means comes first, and the other stays', s2.objects.length);
    { // a chair from the front: its thin legs stay in the outline
      const W = 600, H = 1000, c = createCanvas(W, H), g = c.getContext('2d'), row = [[170, 140], [430, 140], [420, 480], [450, 480], [450, 600], [435, 600], [435, 930], [419, 930], [419, 610], [181, 610], [181, 930], [165, 930], [165, 600], [150, 600], [150, 480], [180, 480]];
      g.fillStyle = '#dcd8cf'; g.fillRect(0, 0, W, H); g.fillStyle = '#8a4a2a'; g.beginPath(); row.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.fill(); const o = P.cutout(P.scan(g.getImageData(0, 0, W, H)), rough(row, W, H, 1), 320, 320), S = o && P.sample(o.outline, 48);
      ok(o && apart(row, S) < 9 && apart(o.contour, S) < 9, 'thin legs are not cut short', o && [apart(row, S).toFixed(1), o.outline.pts.length]); }
    ok(P.cutout(P.scan(img), new Float32Array(320 * 320), 320, 320) === null, 'an empty cut-out gives nothing'); ok(P.cutout(P.scan(img), new Float32Array(320 * 320).fill(1), 320, 320) === null, 'nor does a full one');
    // a cluttered picture, where the search by itself has nothing to go by
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, W = 1280, H = 960, c = createCanvas(W, H), g = c.getContext('2d'), col = () => 'rgb(' + [0, 1, 2].map(() => Math.floor(40 + 190 * rnd())).join() + ')';
    g.fillStyle = col(); g.fillRect(0, 0, W, H); for (let i = 0; i < 30; i++) { g.fillStyle = col(); g.fillRect(rnd() * W - 100, rnd() * H - 100, 60 + 300 * rnd(), 60 + 200 * rnd()); }
    const Q = [[380, 260], [860, 200], [980, 640], [700, 800], [330, 700]]; g.save(); g.beginPath(); Q.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.clip(); g.fillStyle = col(); g.fillRect(0, 0, W, H); g.fillStyle = col(); g.fillRect(600, 300, 500, 250); g.restore();
    const s3 = P.scan(g.getImageData(0, 0, W, H)), t0 = Date.now(), found = P.cutout(s3, rough(Q, W, H, 14), 320, 320); ok(found && rms(found.contour, Q) < 5 && Date.now() - t0 < 1500, 'an object of two colours in a cluttered picture is brought to its edges', found && [rms(found.contour, Q).toFixed(1), Date.now() - t0]);
  }

  // ---- white before white: the finder's word, and a finger's ----
  {
    const cup = require('./whitecup')(createCanvas), W = cup.W, H = cup.H, img = cup.canvas.getContext('2d').getImageData(0, 0, W, H);
    const has = (o, Q) => { const S = P.sample(o.outline, 72); let n = 0, k = 0; for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) if (within(Q, x, y)) { n++; if (within(S, x, y)) k++; } return k / n; };
    const within = (Q, x, y) => { let s = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > y) !== (Q[j][1] > y) && x < (Q[j][0] - Q[i][0]) * (y - Q[i][1]) / (Q[j][1] - Q[i][1]) + Q[i][0]) s = !s; return s; };
    const sc = P.scan(img), o = P.cutout(sc, rough(cup.whole, W, H, 3), 320, 320);
    ok(o && has(o, cup.lid) > 0.95 && has(o, cup.straw) > 0.75 && has(o, cup.base) > 0.95, 'a white lid and straw before a white wall stay in the outline', o && [has(o, cup.lid).toFixed(2), has(o, cup.straw).toFixed(2), has(o, cup.base).toFixed(2)]);
    const s2 = P.scan(img), only = P.at(s2, 500, 700); ok(only && has(only, cup.body) > 0.9 && has(only, cup.lid) < 0.2 && has(only, cup.straw) === 0, 'the search by colour leaves the lid and the straw out', only && [has(only, cup.lid), has(only, cup.straw)]);
    const zig = (x0, x1, y0, y1, d) => { const Q = []; for (let y = y0, k = 0; y <= y1; y += d, k++) Q.push(k % 2 ? [x1, y] : [x0, y], k % 2 ? [x0, y] : [x1, y]); return Q; };
    const lid = { path: zig(370, 642, 450, 560, 20), r: 18 }, straw = { path: [[509, 322], [509, 400]], r: 21 }, base = { path: zig(412, 602, 900, 984, 20), r: 20 }, n = s2.objects.length;
    const far = P.paint(s2, only, [straw], true, null); ok(far.why === 'apart' && s2.objects.length === n, 'a stroke that does not touch the object waits');
    const a = P.paint(s2, only, [straw, lid], true, null); ok(!a.why && a.loose.length === 1 && has(a, cup.lid) > 0.9, 'the lid is painted in, the straw still hangs in the air', a.why || [a.loose.length, has(a, cup.lid).toFixed(2)]);
    const b = P.paint(s2, a, [straw, { path: [[509, 390], [509, 440]], r: 21 }], true, null), d = P.paint(s2, b, [base], true, null);
    ok(!b.why && !b.loose.length && has(b, cup.straw) > 0.9 && has(d, cup.base) > 0.93 && has(d, cup.whole) > 0.95, 'then the straw joins, and the base', [has(b, cup.straw).toFixed(2), has(d, cup.base).toFixed(2), has(d, cup.whole).toFixed(2)]);
    ok(s2.objects[0] === d && s2.objects.length === n && s2.objects.every((q, i) => q.id === i + 1), 'it stays one object, the first'); const T = d.touched.reduce((s, v) => s + v, 0); ok(T > 1000 && T < d.px.length, 'what was painted is known', [T, d.px.length]);
    const e = P.paint(s2, d, [{ path: [[509, 300], [509, 412]], r: 40 }], false, null); ok(!e.why && has(e, cup.straw) < 0.3 && has(e, cup.lid) > 0.9, 'the brush rubs out too', has(e, cup.straw));
    ok(P.paint(s2, e, [{ path: zig(300, 700, 280, 1040, 40), r: 60 }], false, null).why === 'nothing' && s2.objects[0] === e, 'but never the whole object');
    const z = P.paint(P.scan(img), null, [{ path: zig(380, 630, 460, 980, 30), r: 26 }], true, null); ok(!z.why && has(z, cup.body) > 0.9, 'an object can be painted from nothing'); ok(P.paint(P.scan(img), null, [{ path: [[500, 500]], r: 3 }], true, null).why === 'nothing', 'a dot is no object');
    const gap = P.scan(img), g1 = P.at(gap, 500, 700), loop = P.paint(gap, g1, [{ path: [[650, 620], [704, 620], [704, 684], [650, 684]], r: 28 }], true, null); const gp = gap.work.p, slit = Math.floor(652 / gp.f) * gp.w + Math.floor(664 / gp.f); ok(!loop.why && loop.px.indexOf(slit) < 0 && loop.touched[slit] === 1 && loop.touched.some((v, i) => !v && i > 0) && !loop.rings.length, 'a slit left between strokes counts as painted, as the outline shows', [loop.why, loop.touched && loop.touched[slit], loop.rings && loop.rings.length]);
    const hand = { o: { pts: cup.body.map((p) => p.slice()), sweep: cup.body.map(() => 0) }, holes: [{ pts: [[450, 700], [550, 700]], sweep: [Math.PI, Math.PI] }], o0: only.outline, holes0: [] }, q = P.paint(P.scan(img), only, [lid], true, hand);
    ok(!q.why && q.rings.length === 1 && has(q, cup.body) > 0.95, 'corners and holes set by hand stay when the brush follows', q.why || q.rings.length);
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
