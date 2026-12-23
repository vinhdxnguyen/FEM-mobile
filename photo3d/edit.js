/* Photo to 3D: changes a shape by hand. Nothing here touches the page, so it also runs in Node.
   A shape is { V: points, T: triangles, C: colours }, standing upright: depth, width and height are its directions 0, 1 and 2.
   Taking thin bits away, filling holes and mirroring work on a field of distances round the shape, and one closed surface is made from it again.
   Smoothing and stretching only move the points, so what was closed stays closed. */
globalThis.P3DEdit = (function () {
  'use strict';
  function box(V) { var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], i, k; for (i = 0; i < V.length; i++) { k = i % 3; if (V[i] < lo[k]) lo[k] = V[i]; if (V[i] > hi[k]) hi[k] = V[i]; } return { lo: lo, hi: hi }; }

  /* ---------- how far a point is from a triangle ---------- */
  function apart(V, a, b, c, x, y, z) {   // squared; the regions of the triangle in turn: corners, sides, inside
    var ax = V[a], ay = V[a + 1], az = V[a + 2], ux = V[b] - ax, uy = V[b + 1] - ay, uz = V[b + 2] - az, wx = V[c] - ax, wy = V[c + 1] - ay, wz = V[c + 2] - az, px = x - ax, py = y - ay, pz = z - az;
    var d1 = ux * px + uy * py + uz * pz, d2 = wx * px + wy * py + wz * pz, s = 0, t = 0, uu = ux * ux + uy * uy + uz * uz, uw = ux * wx + uy * wy + uz * wz, ww = wx * wx + wy * wy + wz * wz;
    var d3 = d1 - uu, d4 = d2 - uw, d5 = d1 - uw, d6 = d2 - ww, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d1 <= 0 && d2 <= 0) { /* corner a */ }
    else if (d3 >= 0 && d4 <= d3) s = 1;
    else if (d6 >= 0 && d5 <= d6) t = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) s = d1 / (d1 - d3);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) t = d2 / (d2 - d6);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { t = (d4 - d3) / (d4 - d3 + (d5 - d6)); s = 1 - t; }
    else { var q = va + vb + vc; if (q) { s = vb / q; t = vc / q; } }
    px -= s * ux + t * wx; py -= s * uy + t * wy; pz -= s * uz + t * wz; return px * px + py * py + pz * pz;
  }

  /* ---------- the field: how deep each point of a grid lies in the shape, below zero outside ----------
     g: { o: where the grid starts, h: its step, n: its points in the three directions }. Beyond reach the field stays at that value. */
  function field(M, g, reach) {
    var V = M.V, T = M.T, n = g.n, h = g.h, o = g.o, N = n[0] * n[1] * n[2], st = [1, n[0], n[0] * n[1]], D = new Float32Array(N).fill(Infinity), near = new Int32Array(N).fill(-1), i, j, k, t, q, front = [], next, p;
    function pos(c) { return [o[0] + h * (c % n[0]), o[1] + h * (Math.floor(c / st[1]) % n[1]), o[2] + h * Math.floor(c / st[2])]; }
    for (t = 0; t < T.length; t += 3) {   // close by: every triangle against the points round it
      var a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2], lo = [0, 0, 0], hi = [0, 0, 0], out = false;
      for (k = 0; k < 3; k++) { lo[k] = Math.max(0, Math.ceil((Math.min(V[a + k], V[b + k], V[c + k]) - o[k]) / h - 1.01)); hi[k] = Math.min(n[k] - 1, Math.floor((Math.max(V[a + k], V[b + k], V[c + k]) - o[k]) / h + 1.01)); if (hi[k] < lo[k]) out = true; }
      if (out) continue;
      for (k = lo[2]; k <= hi[2]; k++) for (j = lo[1]; j <= hi[1]; j++) for (i = lo[0]; i <= hi[0]; i++) { q = i + st[1] * j + st[2] * k; var d = apart(V, a, b, c, o[0] + h * i, o[1] + h * j, o[2] + h * k); if (d < D[q]) { if (near[q] < 0) front.push(q); D[q] = d; near[q] = t; } }
    }
    for (var step = 1; step < Math.ceil(reach / h) + 1 && front.length; step++) {   // further out: a point asks the triangles that its neighbours are nearest to
      next = [];
      for (p = 0; p < front.length; p++) {
        q = front[p]; t = near[q]; var x = q % n[0], y = Math.floor(q / st[1]) % n[1], z = Math.floor(q / st[2]);
        for (k = 0; k < 6; k++) {
          var e = k >> 1, up = k & 1, at = e === 0 ? x : e === 1 ? y : z; if (up ? at + 1 >= n[e] : at < 1) continue; var r = q + (up ? st[e] : -st[e]); if (near[r] === t) continue;
          var w = pos(r), v = apart(V, 3 * T[t], 3 * T[t + 1], 3 * T[t + 2], w[0], w[1], w[2]); if (v < D[r] * 0.9999) { if (v < reach * reach) next.push(r); D[r] = v; near[r] = t; }
        }
      }
      front = next;
    }
    /* inside or outside: along each line of the grid that goes up, by what it passes through; the lines are moved a hair so they never meet an edge */
    var ox = o[0] + h * 1.37e-4, oy = o[1] + h * 2.11e-4, cross = new Map();
    for (t = 0; t < T.length; t += 3) {
      var A = 3 * T[t], B = 3 * T[t + 1], C = 3 * T[t + 2], ux = V[B] - V[A], uy = V[B + 1] - V[A + 1], wx = V[C] - V[A], wy = V[C + 1] - V[A + 1], det = ux * wy - uy * wx; if (!det) continue;
      var i0 = Math.max(0, Math.ceil((Math.min(V[A], V[B], V[C]) - ox) / h)), i1 = Math.min(n[0] - 1, Math.floor((Math.max(V[A], V[B], V[C]) - ox) / h)), j0 = Math.max(0, Math.ceil((Math.min(V[A + 1], V[B + 1], V[C + 1]) - oy) / h)), j1 = Math.min(n[1] - 1, Math.floor((Math.max(V[A + 1], V[B + 1], V[C + 1]) - oy) / h));
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        var X = ox + h * i, Y = oy + h * j, c0 = (V[B] - X) * (V[C + 1] - Y) - (V[B + 1] - Y) * (V[C] - X), c1 = (V[C] - X) * (V[A + 1] - Y) - (V[C + 1] - Y) * (V[A] - X), c2 = (V[A] - X) * (V[B + 1] - Y) - (V[A + 1] - Y) * (V[B] - X);
        if (!(c0 > 0 && c1 > 0 && c2 > 0 || c0 < 0 && c1 < 0 && c2 < 0)) continue;
        q = i + st[1] * j; if (!cross.has(q)) cross.set(q, []); cross.get(q).push([(c0 * V[A + 2] + c1 * V[B + 2] + c2 * V[C + 2]) / (c0 + c1 + c2), det > 0 ? -1 : 1]);
      }
    }
    var F = new Float32Array(N); for (q = 0; q < N; q++) F[q] = -Math.min(reach, Math.sqrt(D[q]));
    cross.forEach(function (L, q) { L.sort(function (a, b) { return a[0] - b[0]; }); var m = 0, s = 0; for (var k = 0; k < n[2]; k++) { var z = o[2] + h * k; while (m < L.length && L[m][0] <= z) s += L[m++][1]; if (s) F[q + st[2] * k] = -F[q + st[2] * k]; } });
    return F;
  }

  /* The closed surface where a field passes a value: one point in every cell it runs through, and a face on every side it crosses. */
  function skin(F, g, level) {
    var n = g.n, st = [1, n[0], n[0] * n[1]], no = new Int32Array(n[0] * n[1] * n[2]).fill(-1), V = [], T = [], G = new Float64Array(8), i, j, k, e, d; level = level || 0;
    function f(i, j, k) { var v = F[i + j * st[1] + k * st[2]] - level; return i <= 0 || j <= 0 || k <= 0 || i >= n[0] - 1 || j >= n[1] - 1 || k >= n[2] - 1 ? Math.min(-1e-3 * g.h, v) : v; }
    for (k = 0; k + 1 < n[2]; k++) for (j = 0; j + 1 < n[1]; j++) for (i = 0; i + 1 < n[0]; i++) {
      var m = 0; for (e = 0; e < 8; e++) { G[e] = f(i + (e & 1), j + (e >> 1 & 1), k + (e >> 2)); if (G[e] > 0) m |= 1 << e; }
      if (m === 0 || m === 255) continue; var x = 0, y = 0, z = 0, c = 0;
      for (e = 0; e < 8; e++) for (d = 0; d < 3; d++) { var u = e | 1 << d; if (u === e || (G[e] > 0) === (G[u] > 0)) continue; var t = G[e] / (G[e] - G[u]); x += (e & 1) + (d === 0 ? t : 0); y += (e >> 1 & 1) + (d === 1 ? t : 0); z += (e >> 2) + (d === 2 ? t : 0); c++; }
      no[i + j * st[1] + k * st[2]] = V.length / 3; V.push(g.o[0] + g.h * (i + x / c), g.o[1] + g.h * (j + y / c), g.o[2] + g.h * (k + z / c));
    }
    for (k = 0; k + 1 < n[2]; k++) for (j = 0; j + 1 < n[1]; j++) for (i = 0; i + 1 < n[0]; i++) { var a = f(i, j, k) > 0; for (d = 0; d < 3; d++) {
      if (!(d === 0 ? j && k : d === 1 ? i && k : i && j)) continue; if (a === f(i + (d === 0), j + (d === 1), k + (d === 2)) > 0) continue;
      var u1 = st[(d + 1) % 3], w1 = st[(d + 2) % 3], q = i + j * st[1] + k * st[2], p0 = no[q - u1 - w1], p1 = no[q - w1], p2 = no[q], p3 = no[q - u1]; if (a) T.push(p0, p1, p2, p0, p2, p3); else T.push(p3, p2, p1, p3, p1, p0);
    } }
    return { V: Float32Array.from(V), T: Uint32Array.from(T) };
  }
  function largest(M) {   // the largest connected piece, by its number of triangles
    var n = M.V.length / 3, up = new Int32Array(n), cnt = new Int32Array(n), i, best = 0; for (i = 0; i < n; i++) up[i] = i;
    function top(x) { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; }
    for (i = 0; i < M.T.length; i += 3) { var a = top(M.T[i]); up[top(M.T[i + 1])] = a; up[top(M.T[i + 2])] = a; }
    for (i = 0; i < M.T.length; i += 3) cnt[top(M.T[i])]++; for (i = 0; i < n; i++) if (cnt[i] > cnt[best]) best = i;
    var no = new Int32Array(n).fill(-1), V = [], T = []; for (i = 0; i < M.T.length; i++) { var v = M.T[i]; if (top(v) !== best) continue; if (no[v] < 0) { no[v] = V.length / 3; V.push(M.V[3 * v], M.V[3 * v + 1], M.V[3 * v + 2]); } T.push(no[v]); }
    return { V: Float32Array.from(V), T: Uint32Array.from(T) };
  }
  /* Colours for new points: those of the nearest point of the old shape. flip: { k, at, sign } looks on the kept side of a mirror. */
  function paint(M, old, h, flip) {
    var b = box(old.V), n = [0, 1, 2].map(function (k) { return Math.floor((b.hi[k] - b.lo[k]) / h) + 1; }), head = new Int32Array(n[0] * n[1] * n[2]).fill(-1), link = new Int32Array(old.V.length / 3), i, k, r, C = new Float32Array(M.V.length), p = [0, 0, 0], c = [0, 0, 0];
    for (i = 0; i < link.length; i++) { r = 0; for (k = 2; k >= 0; k--) r = r * n[k] + Math.min(n[k] - 1, Math.floor((old.V[3 * i + k] - b.lo[k]) / h)); link[i] = head[r]; head[r] = i; }
    for (i = 0; i < M.V.length; i += 3) {
      for (k = 0; k < 3; k++) { p[k] = M.V[i + k]; if (flip && k === flip.k && (p[k] - flip.at) * flip.sign < 0) p[k] = 2 * flip.at - p[k]; c[k] = Math.max(0, Math.min(n[k] - 1, Math.floor((p[k] - b.lo[k]) / h))); }
      var best = -1, far = Infinity; for (r = 1; r < 40; r = 2 * r + 1) {
        for (var z = Math.max(0, c[2] - r); z <= Math.min(n[2] - 1, c[2] + r); z++) for (var y = Math.max(0, c[1] - r); y <= Math.min(n[1] - 1, c[1] + r); y++) for (var x = Math.max(0, c[0] - r); x <= Math.min(n[0] - 1, c[0] + r); x++) for (var q = head[x + n[0] * (y + n[1] * z)]; q >= 0; q = link[q]) { var d = Math.pow(old.V[3 * q] - p[0], 2) + Math.pow(old.V[3 * q + 1] - p[1], 2) + Math.pow(old.V[3 * q + 2] - p[2], 2); if (d < far) { far = d; best = q; } }
        if (best >= 0) break;
      }
      for (k = 0; k < 3; k++) C[i + k] = best < 0 ? 0.6 : old.C[3 * best + k];
    }
    return C;
  }

  function area(M) { var s = 0, V = M.V, T = M.T, i; for (i = 0; i < T.length; i += 3) { var a = 3 * T[i], b = 3 * T[i + 1], c = 3 * T[i + 2], ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2]; s += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2; } return s; }

  function volume(M) { var s = 0, V = M.V, T = M.T, i; for (i = 0; i < T.length; i += 3) { var a = 3 * T[i], b = 3 * T[i + 1], c = 3 * T[i + 2]; s += V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) + V[a + 1] * (V[b + 2] * V[c] - V[b] * V[c + 2]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]); } return s / 6; }

  /* ---------- the changes that make a new surface ----------
     thin and fill: 0 or a thickness as a part of the longest side. mirror: null or { k: 0 or 1, sign: 1 keeps the front or the right side, -1 the other, at: the place of the mirror, 0 to 1 }.
     The step of the grid is a hundredth of the longest side, or wider where that would give more than about 40,000 triangles. Gives null when nothing would be left. */
  function remade(M, ch, fine) {
    if (!ch.thin && !ch.fill && !ch.mirror && !ch.smooth) return M;
    var b = box(M.V), long = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]), h = Math.max(long / (fine || 100), Math.sqrt(3 * area(M) / 40000)), r = ch.thin ? Math.max(0.25 * h, ch.thin * long / 2 - 0.6 * h) : 0, s = ch.fill * long / 2, pad = s + 3 * h, m = ch.mirror, lo = [], n = [], k, i, F, G, q;
    for (k = 0; k < 3; k++) {
      var a = b.lo[k] - pad, z = b.hi[k] + pad;
      if (m && m.k === k) { var at = b.lo[k] + m.at * (b.hi[k] - b.lo[k]), half = Math.ceil((m.sign > 0 ? z - at : at - a) / h); lo[k] = at - (half - 0.5) * h; n[k] = 2 * half; }   // the mirror lies midway between two points, so every point has its twin
      else { n[k] = Math.ceil((z - a) / h) + 1; lo[k] = a; }
    }
    var g = { o: lo, h: h, n: n }; F = field(M, g, Math.max(2 * h, 1.75 * r + h, s + h));
    if (r > 0) {   // what is thinner than 2 r has nothing left r deep; what is left grows back, a little further than it shrank so that corners stay sharp. The points of the grid can miss the deepest place by 0.6 of a step, which r allows for, so what is thicker than was asked always stays
      var core = skin(F, g, r); if (!core.T.length) return null; G = field(largest(core), g, 1.75 * r + Math.max(2 * h, s + h)); for (i = 0; i < F.length; i++) F[i] = Math.min(F[i], G[i] + 1.75 * r);
    }
    if (s > 0) { G = field(skin(F, g, -s), g, s + 2 * h); for (i = 0; i < F.length; i++) F[i] = Math.max(F[i], G[i] - s); }
    if (m) {
      var st = m.k ? n[0] : 1, len = n[m.k]; for (i = 0; i < F.length; i++) { q = Math.floor(i / st) % len; if (m.sign > 0 ? q < len / 2 : q >= len / 2) F[i] = F[i + st * (len - 1 - 2 * q)]; }
    }
    var S = largest(skin(F, g, 0)); if (!S.T.length) return null; S.C = paint(S, M, 2 * h, m && { k: m.k, at: b.lo[m.k] + m.at * (b.hi[m.k] - b.lo[m.k]), sign: m.sign }); return S;
  }

  /* ---------- the changes that move points ---------- */
  function smooth(M, times) {   // each round pulls the points towards their neighbours and then pushes them back a little more, so the shape does not shrink
    if (!times) return M; var n = M.V.length / 3, V = Float64Array.from(M.V), W = new Float64Array(3 * n), cnt = new Float64Array(n), T = M.T, i, k, r, f;
    for (i = 0; i < T.length; i++) cnt[T[i]] += 2;
    for (r = 0; r < 2 * times; r++) {
      W.fill(0); for (i = 0; i < T.length; i += 3) { var a = 3 * T[i], b = 3 * T[i + 1], c = 3 * T[i + 2]; for (k = 0; k < 3; k++) { var x = V[a + k], y = V[b + k], z = V[c + k]; W[a + k] += y + z; W[b + k] += x + z; W[c + k] += x + y; } }
      f = r % 2 ? -0.53 : 0.5; for (i = 0; i < 3 * n; i++) { k = Math.floor(i / 3); if (cnt[k]) V[i] += f * (W[i] / cnt[k] - V[i]); }
    }
    return { V: Float32Array.from(V), T: T, C: M.C };
  }
  /* parts: [{ k: direction, a, b: from where to where, 0 to 1 of that size, by: times as long }], one after the other, and then the whole: [depth, width, height] times.
     Along its direction a point only ever moves in step with its neighbours, so nothing folds. */
  function stretched(M, parts, whole) {
    var V = Float32Array.from(M.V), k, i;
    parts.forEach(function (p) {
      if (p.by === 1 || p.b <= p.a) return; var lo = Infinity, hi = -Infinity; for (i = p.k; i < V.length; i += 3) { if (V[i] < lo) lo = V[i]; if (V[i] > hi) hi = V[i]; }
      var a = lo + p.a * (hi - lo), b = lo + p.b * (hi - lo), d = (b - a) * (p.by - 1); for (i = p.k; i < V.length; i += 3) if (V[i] > a) V[i] = V[i] < b ? a + (V[i] - a) * p.by : V[i] + d;
    });
    for (k = 0; k < 3; k++) if (whole[k] !== 1) for (i = k; i < V.length; i += 3) V[i] *= whole[k];
    return { V: V, T: M.T, C: M.C };
  }
  return { box: box, volume: volume, area: area, paint: paint, field: field, skin: skin, largest: largest, remade: remade, smooth: smooth, stretched: stretched };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.P3DEdit;
