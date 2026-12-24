/* From Photo to the mesher: a kept model, flat part or full 3D object, is handed to Your own shape on the 3D screen as the bytes of an STL file in millimetres, so it is
   checked, filled, held, loaded and solved like any other shape there. Nothing here changes the kept model. */
var FEMToMesh = (function () {
  'use strict';
  var MM = 1e-3;
  /* The bytes of an STL file. V: points, T: three of them for each triangle, seen from outside, k: what a length is multiplied by to give millimetres. */
  function stl(V, T, k) {
    var n = T.length / 3, b = new ArrayBuffer(84 + 50 * n), d = new DataView(b), i, c, q, o = 84, P = Float32Array.from(V, function (v) { return v * k; }); d.setUint32(80, n, true);
    for (i = 0; i < n; i++, o += 50) {
      var a = 3 * T[3 * i], e = 3 * T[3 * i + 1], f = 3 * T[3 * i + 2], u = [P[e] - P[a], P[e + 1] - P[a + 1], P[e + 2] - P[a + 2]], w = [P[f] - P[a], P[f + 1] - P[a + 1], P[f + 2] - P[a + 2]];
      var N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(N[0], N[1], N[2]) || 1;
      for (q = 0; q < 3; q++) { d.setFloat32(o + 4 * q, N[q] / l, true); for (c = 0; c < 3; c++) d.setFloat32(o + 12 + 12 * c + 4 * q, P[[a, e, f][c] + q], true); }
    }
    return new Uint8Array(b);
  }
  /* The size of the cells to start with, in metres, for the surface that the mesher holds: at, and h the same, or 0 where the size it would choose itself suits.
     A wall is met well by cells as wide as it is thick. Up to twice as wide they still bend right where the wall lies along the axes, as the depth of a flat part does (`flat`),
     but not where it is curved or slanted, as the side of a cup: there they leave out most of it. Wider ones tear it, and the answer is worth nothing. So a thin model starts
     finer, as far as a phone can take it. weak: even then the cells are too wide. */
  var WHOLE = 14000, EASY = 8000, MOST = 21000, WIDE = 1.9, NODES = 80000, FULL = 32000, HELD = 110000, LIMIT = 60000;       // FULL and HELD where a whole part would be missing otherwise, LIMIT: the mesher's own
  function cells(s, h) { return Math.max(s.volume / (h * h * h), s.area / (2 * h * h)); }      // about how many
  function size(s, flat) {
    var wide = flat ? WIDE : 1, a = 1e-9, b = 1e9, i, h, own; for (i = 0; i < 90; i++) { h = Math.sqrt(a * b); if (s.volume / (h * h * h) + 2 * s.area / (h * h) > WHOLE) a = h; else b = h; } own = h = b;   // as Normal has it for a shape
    while (FSH.thin(h).share > 0.05 && cells(s, h / 1.1) <= EASY) h /= 1.1;
    while (FSH.thin(h / wide).share > 0.02 && cells(s, h / 1.1) <= MOST) h /= 1.1;
    return { h: h < own ? h : 0, at: h, weak: FSH.thin(h / wide).share > 0.02 };
  }
  /* how many bodies hang together in a mesh of cells with eight corners */
  function bodies(conn) {
    var up = new Int32Array(conn.reduce(function (m, v) { return v > m ? v : m; }, 0) + 1), on = new Uint8Array(up.length), i, a, b, n = 0; for (i = 0; i < up.length; i++) up[i] = i;
    function top(i) { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }
    for (i = 0; i < conn.length; i++) { on[conn[i]] = 1; a = top(conn[i - i % 8]); b = top(conn[i]); if (a !== b) up[b] = a; }
    for (i = 0; i < up.length; i++) if (on[i] && up[i] === i) n++; return n;
  }
  /* How much of the surface s lies more than two cells of size h away from every node X of its mesh, as a part of its area: a leg, a rod or a foot that is missing. It can be the whole
     leg of a chair and still be a small part of its volume. */
  function gone(s, X, h) {
    var r = 2 * h, q = 4 * h * h, M = new Map(), n = [0, 0, 0], all = 0, out = 0, i, c, k, a, b, o = s.lo;
    for (c = 0; c < 3; c++) n[c] = Math.floor((s.hi[c] - o[c]) / r) + 5;
    function at(v, c) { return Math.floor((v - o[c]) / r) + 2; }
    for (i = 0; i < X.length; i += 3) { k = (at(X[i + 2], 2) * n[1] + at(X[i + 1], 1)) * n[0] + at(X[i], 0); a = M.get(k); if (a) a.push(i); else M.set(k, [i]); }
    function met(x, y, z) {
      var u = at(x, 0), v = at(y, 1), w = at(z, 2), d, e, f, g, l, j; for (d = 0; d < 27; d++) {
        j = (d + 13) % 27; g = M.get(((w + (j / 9 | 0) - 1) * n[1] + v + (j / 3 | 0) % 3 - 1) * n[0] + u + j % 3 - 1); if (!g) continue;      // its own place first
        for (l = 0; l < g.length; l++) { e = X[g[l]] - x; f = X[g[l] + 1] - y; j = X[g[l] + 2] - z; if (e * e + f * f + j * j <= q) return true; }
      } return false;
    }
    for (i = 0; i < s.t.length; i += 3) {
      var A = 3 * s.t[i], B = 3 * s.t[i + 1], C = 3 * s.t[i + 2], V = s.v, p = [0, 0, 0], w = [0, 0, 0], N = [0, 0, 0], big = 0, area, m;
      for (c = 0; c < 3; c++) { p[c] = V[B + c] - V[A + c]; w[c] = V[C + c] - V[A + c]; } for (c = 0; c < 3; c++) N[c] = p[(c + 1) % 3] * w[(c + 2) % 3] - p[(c + 2) % 3] * w[(c + 1) % 3];
      area = Math.hypot(N[0], N[1], N[2]) / 2; all += area; big = Math.max(Math.hypot(p[0], p[1], p[2]), Math.hypot(w[0], w[1], w[2]), Math.hypot(w[0] - p[0], w[1] - p[1], w[2] - p[2]));
      m = Math.max(1, Math.ceil(big / r));       // a large triangle is looked at in m x m small ones
      for (a = 0; a < m; a++) for (b = 0; b < 2 * (m - a) - 1; b++) {
        var e1 = (a + (b % 2 ? 2 : 1) / 3) / m, e2 = ((b >> 1) + (b % 2 ? 2 : 1) / 3) / m; if (!met(V[A] + e1 * p[0] + e2 * w[0], V[A + 1] + e1 * p[1] + e2 * w[1], V[A + 2] + e1 * p[2] + e2 * w[2])) out += area / (m * m);
      }
    }
    return all ? out / all : 0;
  }
  /* The mesh tried out: where more than 3% of the model is left out, a thin part such as a leg is missing, or a thin link is lost and it comes apart, the cells are made smaller, as far as
     a phone can take it. Gives what size() does with lost, gone, apart, part (one is missing) and shut (narrow gaps are closed), or { why } where there is no mesh. */
  function plan(s, flat, turn) {
    var z = size(s, flat), k, f; for (k = 0; ; k++) {
      f = FSH.fill(z.at, 2000000, turn); if (f.why) return { why: f.why };
      z.lost = 1 - f.info.volume / s.volume; z.gone = gone(s, f.X, z.at); z.apart = bodies(f.conn) > s.parts; z.shut = f.info.bridged > 0.02 * f.info.cells; z.cells = f.info.cells;
      z.part = z.apart || (z.gone > 1e-4 && (!flat || z.lost > 5e-3));       // the sharp tip of a flat part is next to nothing of its volume, and no part of its own
      if (!(z.lost > 0.03 || z.part) || k > 4 || cells(s, z.at / 1.2) > (z.part ? FULL : MOST) || f.X.length / 3 * 1.5 > (z.part ? HELD : NODES) || z.cells * 1.8 > LIMIT) return z;
      z.h = z.at = z.at / 1.2;
    }
  }
  /* m: { name, V, T, k as above, flat }. say(words): what is told while Photo is still on show, refused(words): why the model could not be meshed, still(): is it still asked for? */
  var busy = false;
  function open(m, say, refused, still) {
    if (busy) return; busy = true;
    var X = window.FEMSketchS, x = X.x;
    function go() {
      busy = false; if (still && !still()) return;
      var bytes = stl(m.V, m.T, m.k), S = X.state(), o = Object.assign({}, S.opt.shape, { unit: 'mm', as: 'solid', h: 0, finer: null, of: 'file' }), s = null, z, why, ex, now;
      try { s = FSH.surface({ stl: bytes }, MM); } catch (e) { /* told as a gap */ }       // tried out before anything on the 3D screen is touched
      if (!s || s.open) { refused(m.flat ? 'This flat part does not close all round, so it cannot be filled with cells. Open it and check its sides and holes.' : 'This object has gaps in its surface, so it cannot be filled with cells. Open it, use Clean up and try again.'); return; }
      z = plan(s, m.flat, o.ang ? o.ang * Math.PI / 180 : 0);
      if (z.why) { refused(z.why === 'many' ? 'This model is so thin for its size that it needs more cells than a phone can take. Make it thicker and try again.' : 'This model is too thin to be filled with cells. Make it thicker and try again.'); return; }
      try { why = FEMSX.shapeFile(m.name, bytes); } catch (e) { why = 'It could not be read.'; }
      if (why) { refused('This model could not be filled with cells. ' + why); return; }
      o.h = z.h ? +(z.h / MM).toPrecision(3) : 0; S.opt.shape = o; delete S.cfg['shape file']; delete S.cfg['shape file cells']; S.level = 1;
      X.pick('shape'); X.open(); X.fit(); ex = X.example();
      if (!ex || ex.file !== m.name) { why = ex && ex.note; window.FEMSketch.x.go('photo'); refused('This model could not be filled with cells. ' + (why || '')); return; }
      now = ' in Parameters. It is ' + +(ex.shape.size / MM).toPrecision(2) + ' mm now.';
      if (z.weak) x.toast('This model is very thin for its size, and cells that a phone can take are too wide for it. Do not rely on its results.', 'warn', 12000);
      else if (z.apart) x.toast('A thin link of this model got lost between the cells, and it came apart. Make the link thicker, or type a smaller Cell size' + now, 'warn', 12000);
      else if (z.part) x.toast('A thin part of this model, such as a leg, is too narrow for the cells and is missing, whole or in part. Make it thicker, or type a smaller Cell size' + now, 'warn', 12000);
      else if (z.lost > 0.03) x.toast(Math.round(100 * z.lost) + ' % of this model is too narrow for the cells and was left out. Type a smaller Cell size' + now, 'warn', 12000);
      else if (z.shut) x.toast('Some gaps in this model are too narrow for the cells and are closed. To open them, type a smaller Cell size' + now, 'warn', 12000);
      else if (ex.note) x.toast(ex.note, 'warn', 12000);
      else x.toast(x.grp(ex.shape.info.cells) + ' cells. It stands on its lowest faces and is made of steel: Support, Load and Parameters change that. Photo takes you back.', '', 9000);
    }
    say('Meshing the model...');
    setTimeout(function () { try { if (!FEMSX.mesher('shape', function (ok) { if (ok) go(); else { busy = false; if (!still || still()) refused('The mesher could not be read. Check the connection and try again.'); } })) go(); } catch (e) { busy = false; refused('This model could not be meshed on this device. ' + (e && e.message || '')); } }, 40);   // the words come first
  }
  return { stl: stl, size: size, plan: plan, gone: gone, bodies: bodies, open: open };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMToMesh;
