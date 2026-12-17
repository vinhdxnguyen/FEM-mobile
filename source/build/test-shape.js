/* Checks of Draw in 3D without a screen: strokes cleaned into lines and arcs, and the drawing read as a box, a sphere or an ellipsoid.
   Run: node test-shape.js */
'use strict';
var path = require('path'), S = require(path.join(__dirname, '..', 'sketch3d', 'shape.js'));
var pass = 0, failn = 0, PI = Math.PI;
function ok(name, cond, extra) { if (cond) pass++; else { failn++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); } }
function close(name, got, want, tol) { ok(name, Math.abs(got - want) <= tol * Math.abs(want), 'got ' + got + ' want ' + want); }
/* a finger: points along fn(0..1) with a wobble of up to j/2 pixels each way */
function hand(fn, n, j, seed) { var s = seed || 1, p = []; function r() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; } for (var i = 0; i <= n; i++) { var q = fn(i / n); p.push([q[0] + r() * j, q[1] + r() * j]); } return p; }
function poly(v, closed) { var pts = closed ? v.concat([v[0]]) : v; return function (t) { var m = pts.length - 1, x = Math.min(m - 1e-9, t * m), i = Math.floor(x), f = x - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }; }
function ring(cx, cy, a, b, turn, tilt) { var c = Math.cos(tilt || 0), s = Math.sin(tilt || 0); return function (t) { var x = a * Math.cos(turn * t), y = b * Math.sin(turn * t); return [cx + x * c - y * s, cy + x * s + y * c]; }; }
function kinds(p) { return p.map(function (m) { return m.k; }).join(','); }
function all() { return Array.prototype.concat.apply([], arguments); }
function boxSketch(j) {
  var c = S.clean, fr = c(hand(poly([[50, 120], [250, 120], [250, 260], [50, 260]], true), 120, j, 2));
  return all(fr, c(hand(poly([[50, 120], [110, 60]]), 20, j, 3)), c(hand(poly([[250, 120], [310, 60]]), 20, j, 4)), c(hand(poly([[250, 260], [310, 200]]), 20, j, 5)),
    c(hand(poly([[110, 60], [310, 60]]), 30, j, 6)), c(hand(poly([[310, 60], [310, 200]]), 30, j, 7)));
}

[0, 3, 6].forEach(function (j) {
  var tag = ' (wobble ' + j + ' px)', p, g;
  /* ---------- strokes ---------- */
  p = S.clean(hand(poly([[50, 50], [250, 80]]), 40, j)); ok('a straight stroke is one line' + tag, kinds(p) === 'line', kinds(p));
  close('  it keeps its length' + tag, S.size(p[0]), Math.hypot(200, 30), 0.04);
  p = S.clean(hand(ring(200, 200, 100, 100, 2), 40, j)); ok('a bent stroke is one arc of a circle' + tag, kinds(p) === 'arc', kinds(p));
  close('  with the radius it was drawn at' + tag, p[0].r, 100, 0.08); close('  and the same sweep' + tag, Math.abs(p[0].da), 2, 0.08);
  p = S.clean(hand(poly([[50, 50], [50, 200], [220, 200]]), 60, j)); ok('a stroke with one corner is two lines' + tag, kinds(p) === 'line,line', kinds(p));
  ok('  that meet at the corner' + tag, Math.hypot(p[0].b[0] - p[1].a[0], p[0].b[1] - p[1].a[1]) < 1e-9 && Math.hypot(p[0].b[0] - 50, p[0].b[1] - 200) < 8);
  p = S.clean(hand(ring(200, 200, 100, 100, 6.4), 80, j)); ok('a closed round stroke is a circle, also when it overshoots' + tag, kinds(p) === 'circle', kinds(p));
  close('  radius' + tag, p[0].r, 100, 0.04);
  p = S.clean(hand(ring(200, 200, 100, 100, 5.9), 80, j)); ok('a round stroke that stops a little short is a circle too' + tag, kinds(p) === 'circle', kinds(p));
  p = S.clean(hand(ring(200, 200, 140, 70, 6.3), 80, j)); ok('a closed oval stroke is an oval' + tag, kinds(p) === 'oval', kinds(p));
  close('  long half-width' + tag, p[0].ra, 140, 0.05); close('  short half-width' + tag, p[0].rb, 70, 0.08);
  ok('  made of four arcs of circles that join without a kink' + tag, p[0].arcs.length === 4 && p[0].arcs.every(function (a, i) {
    var b = p[0].arcs[(i + 1) % 4], e = [a.c[0] + a.r * Math.cos(a.a0 + a.da), a.c[1] + a.r * Math.sin(a.a0 + a.da)], s = [b.c[0] + b.r * Math.cos(b.a0), b.c[1] + b.r * Math.sin(b.a0)];
    return Math.hypot(e[0] - s[0], e[1] - s[1]) < 1e-6 && Math.abs(Math.sin(a.a0 + a.da - b.a0)) < 1e-6; }));
  p = S.clean(hand(poly([[50, 50], [250, 50], [250, 150], [50, 150]], true), 120, j)); ok('a rectangle in one stroke is four lines' + tag, kinds(p) === 'line,line,line,line', kinds(p));
  ok('  with shared corners' + tag, p.every(function (m, i) { var n = p[(i + 1) % 4]; return Math.hypot(m.b[0] - n.a[0], m.b[1] - n.a[1]) < 1e-9; }));
  /* ---------- the guess ---------- */
  g = S.guess(S.clean(hand(ring(200, 200, 100, 100, 6.4), 80, j))); ok('a circle reads as a sphere' + tag, g.k === 'sphere' && g.sure, g.k); close('  as wide as drawn' + tag, g.dims.sphere.x, 200, 0.04);
  g = S.guess(all(S.clean(hand(ring(200, 200, 100, 100, 6.4), 80, j)), S.clean(hand(ring(200, 200, 100, 30, PI), 40, j)))); ok('a circle with an equator line still reads as a sphere' + tag, g.k === 'sphere', g.k);
  g = S.guess(all(S.clean(hand(ring(200, 200, 100, 100, PI), 40, j, 3)), S.clean(hand(function (t) { return ring(200, 200, 100, 100, PI)(1 + t); }, 40, j, 4)))); ok('a circle drawn as two halves reads as a sphere' + tag, g.k === 'sphere', g.k);
  g = S.guess(S.clean(hand(ring(200, 200, 140, 70, 6.3), 80, j))); ok('a lying oval reads as an ellipsoid' + tag, g.k === 'ellipsoid' && g.sure, g.k);
  close('  long along X' + tag, g.dims.ellipsoid.x, 280, 0.05); close('  short along Z' + tag, g.dims.ellipsoid.z, 140, 0.08); ok('  as deep as it is high' + tag, g.dims.ellipsoid.y === g.dims.ellipsoid.z);
  g = S.guess(S.clean(hand(ring(200, 200, 40, 120, 6.3), 80, j))); ok('a standing oval reads as an ellipsoid that stands' + tag, g.k === 'ellipsoid' && g.dims.ellipsoid.z > 2.5 * g.dims.ellipsoid.x, JSON.stringify(g.dims.ellipsoid));
  g = S.guess(S.clean(hand(ring(200, 200, 140, 60, 6.3, 0.5), 80, j))); ok('a tilted oval reads as an ellipsoid' + tag, g.k === 'ellipsoid', g.k); close('  with its own length, not that of its shadow' + tag, g.dims.ellipsoid.x, 280, 0.05);
  g = S.guess(S.clean(hand(poly([[50, 50], [250, 50], [250, 150], [50, 150]], true), 120, j))); ok('a rectangle reads as a box seen from the front' + tag, g.k === 'box' && g.view === 'flat' && g.sure, g.k + ' ' + g.view);
  close('  width' + tag, g.dims.box.x, 200, 0.04); close('  height' + tag, g.dims.box.z, 100, 0.06); close('  depth taken as the smaller of the two' + tag, g.dims.box.y, 100, 0.06);
  g = S.guess(S.clean(hand(function (t) { var a = 2 * PI * t, c = Math.cos(a), s = Math.sin(a); return [200 + 140 * Math.sign(c) * Math.pow(Math.abs(c), 0.25), 200 + 80 * Math.sign(s) * Math.pow(Math.abs(s), 0.25)]; }, 160, j))); ok('a rectangle with rounded corners reads as a box' + tag, g.k === 'box', g.k);
  g = S.guess(boxSketch(j)); ok('a box drawn with its depth reads as a box in 3D' + tag, g.k === 'box' && g.view === '3d' && g.sure, g.k + ' ' + g.view);
  close('  width' + tag, g.dims.box.x, 200, 0.05); close('  height' + tag, g.dims.box.z, 140, 0.05); close('  depth' + tag, g.dims.box.y, Math.hypot(60, 60), 0.08);
  g = S.guess(all(S.clean(hand(poly([[50, 120], [250, 120], [250, 260], [50, 260]], true), 120, j, 2)), S.clean(hand(poly([[50, 120], [110, 60], [310, 60], [310, 200], [250, 260]]), 80, j, 8)), S.clean(hand(poly([[250, 120], [310, 60]]), 20, j, 4))));
  ok('the same box in three strokes, the back edges in one go' + tag, g.k === 'box' && g.view === '3d', g.k + ' ' + g.view); close('  depth' + tag, g.dims.box.y, Math.hypot(60, 60), 0.08);
  g = S.guess(S.clean(hand(poly([0, 1, 2, 3, 4, 5].map(function (i) { return [200 + 100 * Math.cos(i * PI / 3), 200 + 100 * Math.sin(i * PI / 3)]; }), true), 120, j))); ok('a hexagon is a box, not a sphere' + tag, g.k === 'box', g.k);
  g = S.guess(S.clean(hand(poly([[50, 50], [250, 80]]), 40, j))); ok('one line alone is a box, but not a sure one' + tag, g.k === 'box' && !g.sure);
});

/* ---------- edges of the input ---------- */
ok('nothing drawn gives no pieces and no guess', S.clean([]).length === 0 && S.clean(null).length === 0 && S.guess([]) === null && S.guess(null) === null);
ok('a tap is not a stroke', S.clean([[10, 10], [11, 10], [12, 11]]).length === 0);
ok('points that are not numbers are left out', S.clean([[0, 0], [NaN, 5], [100, 0], [200, 1]]).length === 1);
(function () {
  var p = S.clean(hand(poly([[60, 40], [50, 50], [50, 200], [220, 200]]), 70, 0));
  ok('a short hook where the finger lands is dropped', kinds(p) === 'line,line', kinds(p));
  var o = S.oval([0, 0], 100, 40, 0), pts = S.path(o), far = 0, i;
  for (i = 0; i < pts.length; i++) far = Math.max(far, Math.abs(Math.hypot(pts[i][0] / 100, pts[i][1] / 40) - 1));
  ok('the four-arc oval stays within 8 % of the true ellipse', far < 0.08, 'worst ' + far.toFixed(3));
  var mx = 0, my = 0; pts.forEach(function (q) { mx = Math.max(mx, Math.abs(q[0])); my = Math.max(my, Math.abs(q[1])); });
  ok('  and is as long and as wide as asked', Math.abs(mx - 100) < 0.5 && Math.abs(my - 40) < 0.2, mx + ' ' + my);
})();
/* ---------- small, slender, quick and slanted drawings ---------- */
(function () {
  var p, g, d;
  [30, 40, 50, 60, 80].forEach(function (d) {
    p = S.clean(hand(ring(200, 200, d / 2, d / 2, 2 * PI), 60, 0)); g = S.guess(p);
    ok('a small circle of ' + d + ' px is a circle and reads as a sphere', kinds(p) === 'circle' && g.k === 'sphere' && g.sure, kinds(p) + ' ' + g.k);
  });
  [[300, 30], [30, 300], [100, 20], [300, 20]].forEach(function (r) {
    [0, 3].forEach(function (j) {
      p = S.clean(hand(poly([[100, 100], [100 + r[0], 100], [100 + r[0], 100 + r[1]], [100, 100 + r[1]]], true), 200, j, 7)); g = S.guess(p); d = g.dims.box;
      ok('a slender rectangle of ' + r.join(' x ') + ' px is four lines and reads as a box (wobble ' + j + ' px)', kinds(p) === 'line,line,line,line' && g.k === 'box', kinds(p) + ' ' + g.k);
      close('  as long as drawn', Math.max(d.x, d.z), Math.max(r[0], r[1]), 0.04); close('  and as thin', Math.min(d.x, d.z), Math.min(r[0], r[1]), 0.15);
    });
  });
  [[300, 100], [200, 60], [60, 30]].forEach(function (r) {
    p = S.clean(hand(ring(200, 200, r[0] / 2, r[1] / 2, 2 * PI), 80, 0)); ok('an oval of ' + r.join(' x ') + ' px is not taken for a rectangle', kinds(p) === 'oval', kinds(p));
  });
  [8, 10, 12].forEach(function (n) {
    p = S.clean(hand(ring(200, 200, 100, 100, 2 * PI), n, 0)); g = S.guess(p);
    ok('a quick circle of only ' + n + ' points still reads as a sphere', g.k === 'sphere', kinds(p) + ' ' + g.k);
  });
  p = S.clean(hand(poly([[200, 100], [287, 150], [287, 250], [200, 300], [113, 250], [113, 150]], true), 200, 0));
  ok('a six-sided outline with sharp corners stays six lines', kinds(p) === 'line,line,line,line,line,line', kinds(p));
  g = S.guess(S.clean(hand(poly([[100, 100], [300, 100], [310, 140], [110, 140]], true), 160, 0)));
  ok('a rectangle with slightly slanted ends reads as a flat box', g.k === 'box' && g.view === 'flat'); close('  200 px long', g.dims.box.x, 200, 0.02); close('  and 41 px high, the slant not added', g.dims.box.z, 41.2, 0.03);
  g = S.guess(S.clean(hand(poly([[100, 100], [300, 100], [360, 240], [100, 240]], true), 200, 0)));
  ok('a shape with one slanted side is a box, but only as a best guess', g.k === 'box' && !g.sure);
  g = S.guess(S.clean(hand(poly([[100, 240], [300, 240], [200, 80]], true), 200, 0)));
  ok('so is a triangle', g.k === 'box' && !g.sure);
  ok('a box drawn from a corner is still read with confidence', (function () { var q = S.guess(boxSketch(0)); return q.k === 'box' && q.sure && q.view === '3d'; })());
})();
/* ---------- sizes in metres ---------- */
(function () {
  var s = S.sizes('box', { x: 200, y: 90, z: 140 }, 1); ok('sizes: the longest side is 1 m and the others keep their ratio', s.k === 'box' && s.x === 1 && s.y === 0.45 && s.z === 0.7, JSON.stringify(s));
  s = S.sizes('sphere', { x: 190, y: 200, z: 210 }, 2); ok('sizes: a sphere has one size', s.x === 2 && s.y === 2 && s.z === 2);
  s = S.sizes('ellipsoid', { x: 400, y: 20, z: 20 }, 1); ok('sizes: an ellipsoid is no thinner than a fifth of its length', s.x === 1 && s.y === 0.2 && s.z === 0.2, JSON.stringify(s));
  s = S.sizes('box', { x: 400, y: 4, z: 4 }, 1); ok('sizes: a box is no thinner than a twentieth of its length', s.y === 0.05 && s.z === 0.05, JSON.stringify(s));
})();
console.log(pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
