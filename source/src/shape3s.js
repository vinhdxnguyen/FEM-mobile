/* Shapes of any form: a closed surface of triangles, read from an STL file or drawn here, is filled with cells by the mesher (hexmesh.rs): bricks inside,
   wedges, pyramids and tetrahedra where the surface cuts through them. The mesher is a WebAssembly module of its own (mesh-rs/), started when a shape is first meshed:
   the single page holds it as text, the published one reads femmesh.wasm beside it. Gives solid models as core3s.js takes them. */
var FSH = (function () {
  'use strict';
  var W = null, FILE = 'femmesh.wasm';
  function start(bytes) {
    var x = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports; W = { x: x, view: function (i) { return new Float64Array(x.memory.buffer, x.out_ptr(i), x.out_len(i)); }, out: function (i) { return x.out_len(i) ? W.view(i).slice() : new Float64Array(0); } };
  }
  /* Is the mesher at hand? It is started here where its bytes come with the page. */
  function ready() {
    if (W) return true; var b = '', el = typeof document !== 'undefined' ? document.getElementById('femMesh') : null;
    if (el) b = el.textContent.trim(); else if (typeof document === 'undefined' && typeof require === 'function') b = require('./femmesh-wasm.js'); if (!b) return false;
    if (typeof Buffer !== 'undefined' && Buffer.from) start(new Uint8Array(Buffer.from(b, 'base64'))); else { var s = atob(b), o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); start(o); } return true;
  }
  /* Fetch it: done(true) once it is ready, done(false) when it could not be read. */
  function load(done) { if (ready()) { done(true); return; } fetch(FILE).then(function (r) { if (!r.ok) throw r.status; return r.arrayBuffer(); }).then(function (b) { start(new Uint8Array(b)); }).then(function () { done(true); }, function () { done(false); }); }
  var abs = Math.abs, max = Math.max, min = Math.min;

  /* ---------- drawing a closed surface from a function ----------
     f(x, y, z) is below zero inside. One point in every box of the grid that the surface passes through, at the mean of where it crosses the box's edges;
     four boxes round a crossed edge make two triangles. Nine numbers a triangle, all looking outwards. */
  function net(f, lo, hi, h) {
    var n = [0, 1, 2].map(function (k) { return Math.ceil((hi[k] - lo[k]) / h) + 1; }), sx = 1, sy = n[0], sz = n[0] * n[1], v = new Float32Array(sz * n[2]), at = new Int32Array(v.length).fill(-1), P = [], out = [], i, j, k, q;
    for (k = 0; k < n[2]; k++) for (j = 0; j < n[1]; j++) for (i = 0; i < n[0]; i++) v[k * sz + j * sy + i] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    var C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (k = 0; k < n[2] - 1; k++) for (j = 0; j < n[1] - 1; j++) for (i = 0; i < n[0] - 1; i++) {
      var o = k * sz + j * sy + i, p = [0, 0, 0], c = 0;
      for (q = 0; q < 12; q++) { var A = C[E[q][0]], B = C[E[q][1]], a = v[o + A[0] + A[1] * sy + A[2] * sz], b = v[o + B[0] + B[1] * sy + B[2] * sz]; if (a < 0 !== b < 0) { var t = a / (a - b); for (var d = 0; d < 3; d++) p[d] += A[d] + t * (B[d] - A[d]); c++; } }
      if (c) { at[o] = P.length; P.push([lo[0] + (i + p[0] / c) * h, lo[1] + (j + p[1] / c) * h, lo[2] + (k + p[2] / c) * h]); }
    }
    var st = [sx, sy, sz], tri = function (a, b, c) { [a, b, c].forEach(function (m) { out.push(P[m][0], P[m][1], P[m][2]); }); };
    for (k = 1; k < n[2] - 1; k++) for (j = 1; j < n[1] - 1; j++) for (i = 1; i < n[0] - 1; i++) for (q = 0; q < 3; q++) {
      var e = k * sz + j * sy + i, g = v[e] < 0; if (g === v[e + st[q]] < 0) continue;
      var u = st[(q + 1) % 3], w = st[(q + 2) % 3], r = [at[e], at[e - u], at[e - u - w], at[e - w]]; if (!g) r.reverse();
      tri(r[0], r[1], r[2]); tri(r[0], r[2], r[3]);
    }
    return new Float64Array(out);
  }
  /* A flat shape stood up: f(x, z) is below zero inside its outline, and it is `wide` along y, from -wide to 0. The outline is met exactly on the sides of a grid of triangles. */
  function slab(f, lo, hi, h, wide) {
    var nx = Math.ceil((hi[0] - lo[0]) / h), nz = Math.ceil((hi[1] - lo[1]) / h), out = [], i, j;
    function at(q) { return [lo[0] + q[0] * h, lo[1] + q[1] * h]; }
    function cut(a, b, sa) { var s = 0, e = 1; for (var k = 0; k < 40; k++) { var m = (s + e) / 2; if (f(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) < 0 === sa) s = m; else e = m; } return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]; }
    function put(p, y) { out.push(p[0], y, p[1]); }
    function one(T) {
      var p = T.map(at), w = p.map(function (q) { return f(q[0], q[1]) < 0; }), R = [], on = [], k;
      for (k = 0; k < 3; k++) { var l = (k + 1) % 3; if (w[k]) R.push(p[k]); if (w[k] !== w[l]) { var back = T[k][0] > T[l][0] || (T[k][0] === T[l][0] && T[k][1] > T[l][1]), c = back ? cut(p[l], p[k], w[l]) : cut(p[k], p[l], w[k]); R.push(c); if (w[k]) on[0] = c; else on[1] = c; } }
      for (k = 1; k + 1 < R.length; k++) { put(R[0], -wide); put(R[k], -wide); put(R[k + 1], -wide); put(R[0], 0); put(R[k + 1], 0); put(R[k], 0); }
      if (on.length === 2) { var a = on[0], b = on[1]; put(a, 0); put(b, 0); put(b, -wide); put(a, 0); put(b, -wide); put(a, -wide); }
    }
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) { one([[i, j], [i + 1, j], [i + 1, j + 1]]); one([[i, j], [i + 1, j + 1], [i, j + 1]]); }
    return new Float64Array(out);
  }
  function bar(x, z, cx, cz, a, b) { var u = abs(x - cx) - a, v = abs(z - cz) - b; return min(max(u, v), 0) + Math.hypot(max(u, 0), max(v, 0)); }   // the distance to a rectangle about (cx, cz), half sizes a and b
  /* the distance to an outline of straight pieces, below zero inside */
  function outline(P, x, y) {
    var d = Infinity, s = 1, n = P.length;
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = x - P[i][0], wy = y - P[i][1], t = max(0, min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), bx = wx - ex * t, by = wy - ey * t; d = min(d, bx * bx + by * by);
      var a = y >= P[i][1], b = y < P[j][1], c = ex * wy > ey * wx; if ((a && b && c) || (!a && !b && !c)) s = -s;
    }
    return s * Math.sqrt(d);
  }
  function smax(a, b, k) { var h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k / 4; }
  function smin(a, b, k) { return -smax(-a, -b, k); }
  function mix(z, T) { for (var i = 0; i + 1 < T.length; i++) if (z < T[i + 1][0]) { var t = max(0, (z - T[i][0]) / (T[i + 1][0] - T[i][0])); return T[i][1] + t * (T[i + 1][1] - T[i][1]); } return T[T.length - 1][1]; }

  /* A car, drawn for this app: no make or model. 4.4 m long, 1.8 m wide and 1.45 m high, the front towards +x, the wheels on z = 0. The side view is an outline,
     the width comes from the height, the wheel arches are cut out and the wheels sit on short axles. */
  var CAR = { side: [[-2.14, 0.32], [-2.2, 0.62], [-2.12, 0.94], [-1.5, 1.0], [-0.95, 1.38], [-0.4, 1.45], [0.2, 1.43], [1.0, 1.0], [1.9, 0.84], [2.17, 0.66], [2.16, 0.32], [1.95, 0.2], [-1.95, 0.2]], wide: [[0.2, 0.84], [0.55, 0.9], [0.8, 0.89], [1.0, 0.82], [1.45, 0.62]], axle: [-1.33, 1.33], r: 0.31, arch: 0.43, deep: 0.5 };
  function carAt(x, y, z) {
    var a = abs(y), ends = 0.1 * max(0, abs(x) - 1.6) / 0.6, b = smax(outline(CAR.side, x, z), (a - mix(z, CAR.wide) + ends) * 0.94, 0.12), w = Infinity;
    CAR.axle.forEach(function (c) {
      var r = Math.hypot(x - c, z - CAR.r); b = smax(b, min(CAR.arch - r, a - CAR.deep), 0.03);
      w = min(w, smax(r - CAR.r, abs(a - 0.75) - 0.11, 0.04), smax(r - 0.13, abs(a - 0.55) - 0.15, 0.02));
    });
    return smax(smin(b, w, 0.02), 0.03 - z, 0.004);   // the tyres stand on flats
  }
  function car(h) { return net(carAt, [-2.3, -1.0, -0.05], [2.3, 1.0, 1.55], h || 0.035); }

  /* ---------- a surface to a mesh ---------- */
  var MADE = 0;   // how many surfaces and meshes were asked for: the core keeps the last of each, and what `fill` gives is the one it keeps while its `id` is this
  var TURN = 34 * Math.PI / 180;   // the turn from which a side that stands alone is an edge
  /* src: { soup: nine numbers a triangle } or { stl: the bytes of a file }, scale: what a length of it is in metres. Gives { v, t, triangles, open, crowded, parts, turned, dropped, rim, volume, area, lo, hi }, or null for no triangles. */
  function surface(src, scale) {
    ready(); MADE++; var from = src.stl || src.soup, size = from.byteLength, p = W.x.walloc(size); new (src.stl ? Uint8Array : Float64Array)(W.x.memory.buffer, p, from.length).set(from);
    var n = 1; if (src.stl) n = W.x.stl_open(p, size); else W.x.shape_put(p, from.length); W.x.wfree(p, size); if (n <= 0) return null;
    if (!W.x.shape_join(1e-6, scale || 1)) return null;
    var r = W.out(2), o = { v: W.out(0), t: Uint32Array.from(W.view(1)) }; ['triangles', 'open', 'crowded', 'parts', 'turned', 'dropped', 'rim', 'volume', 'area'].forEach(function (k, i) { o[k] = r[i]; });
    o.lo = [r[9], r[10], r[11]]; o.hi = [r[12], r[13], r[14]]; o.src = src; o.scale = scale; return o;
  }
  /* How much of the surface has less than `size` of material behind it: { share: of the area, least } */
  function thin(size) {
    W.x.shape_thick(size); var th = W.view(0), ar = W.view(1), all = 0, low = 0, least = size; for (var i = 0; i < th.length; i++) { all += ar[i]; if (th[i] < size * 0.999) { low += ar[i]; if (th[i] < least) least = th[i]; } }
    return { share: low / all, least: least };
  }
  function taken() {
    var i = W.out(4), o = { X: W.out(0), conn: Int32Array.from(W.view(1)), mid: Int32Array.from(W.view(2)), good: Float32Array.from(W.view(3)), nc: i[0] };
    o.info = { corners: i[0], cells: i[1], hex: i[2], wedge: i[3], pyramid: i[4], tet: i[5], hexVolume: i[6], volume: i[7], left: i[8], peeled: i[9], mended: i[10], bridged: i[11] }; return o;
  }
  /* Fill the surface last given with cells of `size`; edges are kept where it turns by `turn` radians or more: { X, conn, mid, nc: nodes at corners, good: how well each cell is shaped, info } or null with `why`. */
  function fill(size, most, turn) { MADE++; var c = W.x.shape_fill(size, most || 400000, turn || TURN); if (c) return { why: c === 1 ? 'many' : 'none' }; var o = taken(); o.id = MADE; W.x.out_clear(); return o; }
  /* The mesh that `fill` gave last with smaller cells in a zone. z: { at: points as x y z and how far the zone reaches round each, one after the other, edge: how far it reaches round the edges of the
     shape, 0 for not there, times: 2 for half the size, 4 for a quarter in the inner half of the zone }. As `fill` gives it, with
       ties: { n: nodes in the middle of the sides and faces of larger cells, which go with the nodes `to` from start[i] to start[i + 1], as much with each as `w` says }
       inner: the faces along these seams, by their corners' numbers in order, joined with _: each belongs to one cell alone and is still no skin. */
  function finer(z, most) {
    var c = zone(z, function (p, n) { return W.x.shape_finer(p, n, z.edge || 0, z.times, most || 400000); }); if (c) return { why: c === 1 ? 'many' : 'none' };
    var o = taken(), f = W.view(9), i; o.ties = { n: Uint32Array.from(W.view(5)), start: Uint32Array.from(W.view(6)), to: Uint32Array.from(W.view(7)), w: W.out(8) }; o.inner = new Set(); for (i = 0; i < f.length; i += 4) o.inner.add(f[i] + '_' + f[i + 1] + '_' + f[i + 2] + (f[i + 3] < 0 ? '' : '_' + f[i + 3])); W.x.out_clear(); return o;
  }
  /* About how many cells and nodes of its own that would have, or null when no mesh is at hand */
  function kept(id) { return id === MADE; }
  function ask(z) { zone(z, function (p, n) { W.x.shape_finer_ask(p, n, z.edge || 0, z.times); }); var o = W.out(0); return o.length ? { cells: o[0], nodes: o[1] } : null; }
  function zone(z, f) { var a = Float64Array.from(z.at || []), b = Math.max(8, a.byteLength), p = W.x.walloc(b); new Float64Array(W.x.memory.buffer, p, a.length).set(a); var r = f(p, a.length / 4); W.x.wfree(p, b); return r; }
  /* The surface last given as faces of about `size`: { X, conn: four nodes a face, the last twice for three corners, good } or { why }. */
  function skin(size, most, turn) {
    var c = W.x.shape_skin(size, most || 400000, turn || TURN); if (c) return { why: c === 1 ? 'many' : 'none' };
    var o = { X: W.out(0), conn: Int32Array.from(W.view(1)), good: Float32Array.from(W.view(2)) }; W.x.out_clear(); return o;
  }
  return { net: net, slab: slab, bar: bar, smin: smin, smax: smax, car: car, carAt: carAt, ready: ready, load: load, surface: surface, thin: thin, fill: fill, finer: finer, kept: kept, ask: ask, skin: skin };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FSH;
