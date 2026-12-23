/* Photo to 3D: corrects a shape with the outlines of two or three photos of the same thing.
   One photo cannot tell how deep a thing is. A second one from the side shows it, so the shape is stretched and bent until its rim, seen from where each photo was taken,
   lies on the outline in that photo. Where the photos were taken from is not known either: it is found together with the shape.
   Nothing is learned here and nothing is looked up: it is a search for the least squares of the distances between the rims and the outlines.
   The shape stands upright: x towards the camera of the first photo, y to its right, z up. */
globalThis.P3DViews = (function () {
  'use strict';
  var RAD = Math.PI / 180;
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  /* ---------- what is seen ---------- */
  /* The outline of the thing in a photo: points on the edge between thing and background with the direction that points away from the thing. solid(x, y) from 0 to 1 at each dot.
     Lengths are parts of the focal length, measured from the middle of the photo, y up, so that a photo's size no longer matters. */
  function outline(A, w, h, focal, many) {
    var L = [], x, y, k; function f(x, y) { return x < 0 || y < 0 || x >= w || y >= h ? 0 : A[y * w + x]; }
    for (y = -1; y < h; y++) for (x = -1; x < w; x++) {
      var a = f(x, y), b = f(x + 1, y), c = f(x, y + 1), d = f(x + 1, y + 1), on = (a > 0.5) + (b > 0.5) + (c > 0.5) + (d > 0.5); if (!on || on === 4) continue;
      var sx = 0, sy = 0, n = 0; [[a, b, 0, 0, 1, 0], [c, d, 0, 1, 1, 0], [a, c, 0, 0, 0, 1], [b, d, 1, 0, 0, 1]].forEach(function (q) { if ((q[0] > 0.5) === (q[1] > 0.5)) return; var t = (0.5 - q[0]) / (q[1] - q[0]); sx += q[2] + t * q[4]; sy += q[3] + t * q[5]; n++; });
      var gx = 0, gy = 0; for (k = -1; k <= 2; k++) { gx += f(x - 1, y + k) + f(x, y + k) - f(x + 1, y + k) - f(x + 2, y + k); gy += f(x + k, y - 1) + f(x + k, y) - f(x + k, y + 1) - f(x + k, y + 2); }
      var l = Math.hypot(gx, gy); if (!l) continue; L.push([(x + 0.5 + sx / n - w / 2) / focal, -(y + 0.5 + sy / n - h / 2) / focal, gx / l, -gy / l]);
    }
    if (many && L.length > many) { var step = L.length / many; L = Array.from({ length: many }, function (_, i) { return L[Math.floor((i + 0.5) * step)]; }); }
    return L;
  }
  function frame(L) { var b = [9, 9, -9, -9]; L.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); return { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0], h: b[3] - b[1], box: b }; }

  /* ---------- a camera ----------
     r, u, b: its right, its up, and from the thing back to the camera. at: where the middle of the thing is seen by it, in its own directions. */
  function camera(turn, up, lean) {
    var a = turn * RAD, e = up * RAD, b = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], r = [-Math.sin(a), Math.cos(a), 0], u = cross(b, r), c = Math.cos((lean || 0) * RAD), s = Math.sin((lean || 0) * RAD);
    return { r: r.map(function (v, i) { return c * v + s * u[i]; }), u: u.map(function (v, i) { return c * v - s * r[i]; }), b: b, at: [0, 0, 0], f: 1 };
  }
  function seen(c, X) { var d = c.at[2] - dot(c.b, X); return [c.f * (dot(c.r, X) + c.at[0]) / d, c.f * (dot(c.u, X) + c.at[1]) / d, d]; }
  function spun(c, w) {   // turned a little about its own three directions
    var l = Math.hypot(w[0], w[1], w[2]); if (!l) return c; var k = w.map(function (v) { return v / l; }), C = Math.cos(l), S = Math.sin(l), M = [c.r, c.u, c.b], R = [0, 1, 2].map(function (i) { return [0, 1, 2].map(function (j) { return (i === j ? C : 0) + (1 - C) * k[i] * k[j] + S * (i === j ? 0 : (j - i + 3) % 3 === 1 ? -k[3 - i - j] : k[3 - i - j]); }); });
    var N = R.map(function (q) { return [0, 1, 2].map(function (j) { return q[0] * M[0][j] + q[1] * M[1][j] + q[2] * M[2][j]; }); }), r = unit(N[0]), b = unit(cross(r, N[1])); return { r: r, b: b, u: cross(b, r), at: c.at.slice(), f: c.f };
  }
  function angles(c) { return { turn: Math.atan2(c.b[1], c.b[0]) / RAD, up: Math.asin(Math.max(-1, Math.min(1, c.b[2]))) / RAD }; }
  /* Moves the camera to where the shape fills the same frame as the thing does in the photo. */
  function placed(c, V, F) {
    var i, n = V.length / 3, s = Math.max(1, Math.floor(n / 1500)), k, d = 0; for (i = 0; i < n; i += s) d = Math.max(d, dot(c.b, [V[3 * i], V[3 * i + 1], V[3 * i + 2]])); if (!(c.at[2] > d)) c.at = [0, 0, d + 3];
    for (k = 0; k < 12; k++) {
      var b = [9e9, 9e9, -9e9, -9e9]; for (i = 0; i < n; i += s) { var p = seen(c, [V[3 * i], V[3 * i + 1], V[3 * i + 2]]); if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; }
      var g = Math.sqrt((b[2] - b[0]) * (b[3] - b[1]) / F.w / F.h), z = Math.max(1.05 * d, c.at[2] * g); c.at[0] += (F.x - (b[0] + b[2]) / 2) * c.at[2] / c.f; c.at[1] += (F.y - (b[1] + b[3]) / 2) * c.at[2] / c.f; c.at[0] *= z / c.at[2]; c.at[1] *= z / c.at[2]; c.at[2] = z;
    }
    return c;
  }

  /* ---------- the rim of the shape ----------
     The shape is drawn as a shadow, N dots across the frame F. Each dot on the edge of the shadow gives a point of the shape: of all its points that are seen close by, the one that lies furthest out. */
  function rim(V, T, c, F, N) {
    var n = V.length / 3, P = new Float32Array(2 * n), i, j, k, s = N * 0.72 / Math.max(F.w, F.h), x0 = N / 2 - s * F.x, y0 = N / 2 - s * F.y, own = new Uint8Array(N * N), head = new Int32Array(N * N).fill(-1), next = new Int32Array(n), L = [];
    for (i = 0; i < n; i++) { var X = V[3 * i], Y = V[3 * i + 1], Z = V[3 * i + 2], d = c.at[2] - c.b[0] * X - c.b[1] * Y - c.b[2] * Z; P[2 * i] = x0 + s * c.f * (c.r[0] * X + c.r[1] * Y + c.r[2] * Z + c.at[0]) / d; P[2 * i + 1] = y0 + s * c.f * (c.u[0] * X + c.u[1] * Y + c.u[2] * Z + c.at[1]) / d; }
    for (i = 0; i < T.length; i += 3) {
      var a = T[i], b = T[i + 1], q = T[i + 2], ax = P[2 * a], ay = P[2 * a + 1], bx = P[2 * b], by = P[2 * b + 1], qx = P[2 * q], qy = P[2 * q + 1], A = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
      var xa = Math.max(0, Math.ceil(Math.min(ax, bx, qx) - 0.5)), xb = Math.min(N - 1, Math.floor(Math.max(ax, bx, qx) - 0.5)), ya = Math.max(0, Math.ceil(Math.min(ay, by, qy) - 0.5)), yb = Math.min(N - 1, Math.floor(Math.max(ay, by, qy) - 0.5)); if (!A) continue; if (A < 0) { var t = bx; bx = qx; qx = t; t = by; by = qy; qy = t; }
      for (j = ya; j <= yb; j++) for (k = xa; k <= xb; k++) {
        var x = k + 0.5, y = j + 0.5; if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0 || (qx - bx) * (y - by) - (qy - by) * (x - bx) < 0 || (ax - qx) * (y - qy) - (ay - qy) * (x - qx) < 0) continue;
        own[j * N + k] = 1;
      }
    }
    function on(x, y) { return x >= 0 && y >= 0 && x < N && y < N ? own[y * N + x] : 0; }
    for (i = 0; i < n; i++) { j = Math.floor(P[2 * i]); k = Math.floor(P[2 * i + 1]); if (j >= 0 && k >= 0 && j < N && k < N) { next[i] = head[k * N + j]; head[k * N + j] = i; } }
    for (j = 0; j < N; j++) for (k = 0; k < N; k++) {
      if (!own[j * N + k] || on(k - 1, j) + on(k + 1, j) + on(k, j - 1) + on(k, j + 1) === 4) continue;
      var u = 0, v = 0, p, r; for (p = -2; p <= 2; p++) for (r = -2; r <= 2; r++) if (on(k + p, j + r)) { u -= p; v -= r; } var l = Math.hypot(u, v); if (!l) continue; u /= l; v /= l;
      var best = -1e9, m = -1, X = k + 0.5, Y = j + 0.5; for (p = Math.max(0, k - 2); p <= Math.min(N - 1, k + 2); p++) for (r = Math.max(0, j - 2); r <= Math.min(N - 1, j + 2); r++) for (var h = head[r * N + p]; h >= 0; h = next[h]) {
        var dx = P[2 * h] - X, dy = P[2 * h + 1] - Y, e = dx * u + dy * v; if (Math.abs(dy * u - dx * v) < 0.8 && e < 1.6 && e > best) { best = e; m = h; }
      }
      if (m < 0 || best < -1.5) continue;
      L.push([(P[2 * m] - x0) / s, (P[2 * m + 1] - y0) / s, u, v, m]);
    }
    return { L: L, own: own, x0: x0, y0: y0, s: s, N: N };
  }
  /* For each point of A the nearest of B that faces the same way. */
  function pairs(A, B, size) {
    var o = [], i, j; for (i = 0; i < A.length; i++) { var a = A[i], best = Infinity, m = -1; for (j = 0; j < B.length; j++) { var b = B[j], c = a[2] * b[2] + a[3] * b[3]; if (c < 0.2) continue; var x = a[0] - b[0], y = a[1] - b[1], d = x * x + y * y + 0.004 * size * size * (1 - c); if (d < best) { best = d; m = j; } } o.push(m); } return o;
  }

  /* ---------- least squares ---------- */
  function solve(A, b, n) {   // A: symmetric, all above zero; only its lower half is used
    var i, j, k, s; for (j = 0; j < n; j++) { s = A[j * n + j]; for (k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k]; if (!(s > 0)) return null; var d = A[j * n + j] = Math.sqrt(s); for (i = j + 1; i < n; i++) { s = A[i * n + j]; if (s === 0 && i > j + 1) { var any = false; for (k = 0; k < j; k++) if (A[i * n + k] !== 0) { any = true; break; } if (!any) continue; } for (k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k]; A[i * n + j] = s / d; } }
    for (i = 0; i < n; i++) { s = b[i]; for (k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; } for (i = n - 1; i >= 0; i--) { s = b[i]; for (k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; } return b;
  }
  /* The soft lattice: G points along each direction round the shape as it was, each with a small move of its own. A point of the shape follows the 27 nearest of them smoothly. */
  var G = 6;
  function weights(x) { var t = Math.max(0, Math.min(G - 2 - 1e-6, x * (G - 2))), i = Math.floor(t), u = t - i; return [i, 0.5 * (1 - u) * (1 - u), 0.5 + u - u * u, 0.5 * u * u]; }
  /* by: how much longer each side gets. skew: the same along a direction between depth and width, for a thing that was seen from a corner. */
  function bent(V, S) {
    var o = new Float32Array(V.length), i, a, b, c; for (i = 0; i < V.length; i += 3) {
      var m = [0, 0, 0]; if (S.U) { var X = weights((V[i] - S.lo[0]) / S.size[0]), Y = weights((V[i + 1] - S.lo[1]) / S.size[1]), Z = weights((V[i + 2] - S.lo[2]) / S.size[2]); for (a = 0; a < 3; a++) for (b = 0; b < 3; b++) for (c = 0; c < 3; c++) { var w = X[a + 1] * Y[b + 1] * Z[c + 1], q = 3 * ((X[0] + a) + G * ((Y[0] + b) + G * (Z[0] + c))); m[0] += w * S.U[q]; m[1] += w * S.U[q + 1]; m[2] += w * S.U[q + 2]; } }
      var x = V[i] - S.mid[0], y = V[i + 1] - S.mid[1]; o[i] = S.mid[0] + x * S.by[0] + y * S.skew + m[0]; o[i + 1] = S.mid[1] + y * S.by[1] + x * S.skew + m[1]; o[i + 2] = S.mid[2] + (V[i + 2] - S.mid[2]) * S.by[2] + m[2];
    } return o;
  }

  /* One step of the search. o: { V, T } the shape as it was; S: how it is bent; C: cameras; O: outlines; soft: how far the shape may bend, 0 for only its three sizes. */
  function step(o, S, C, O, opt) {
    var W = bent(o.V, S), m = 4 + 7 * C.length, n = m + (opt.soft ? 3 * G * G * G : 0), A = new Float64Array(n * n), g = new Float64Array(n), J = new Float64Array(n), off = 0, all = 0, i, j, k;
    C.forEach(function (c, q) {
      var F = O[q].F, size = Math.max(F.w, F.h), R = rim(W, o.T, c, F, opt.N), L = R.L, B = O[q].L; if (!L.length || !B.length) { off += 0.2; all += 1; return; }
      var a = pairs(L, B, size), b = pairs(B, L, size), list = []; a.forEach(function (j, i) { if (j >= 0) list.push([L[i], B[j], 1 / L.length]); }); b.forEach(function (i, j) { if (i >= 0) list.push([L[i], B[j], 1 / B.length]); });
      list.forEach(function (e) {
        var p = e[0], t = e[1], v = p[4], nx = t[2], ny = t[3], far = (p[0] - t[0]) * nx + (p[1] - t[1]) * ny, r = far / size, side = Math.hypot(p[0] - t[0], p[1] - t[1]) / size, w = e[2] * O[q].w / (1 + side * side / opt.wide / opt.wide) / (1 + side * side / opt.wide / opt.wide); off += e[2] * Math.min(side, 0.2); all += e[2];
        var X = [W[3 * v], W[3 * v + 1], W[3 * v + 2]], d = c.at[2] - dot(c.b, X), px = p[0], py = p[1], at = 4 + 7 * q, h = c.f / d / size, use = [];
        // how the seen point moves when the point of the shape moves
        var D = [0, 1, 2].map(function (k) { return h * (nx * c.r[k] + ny * c.u[k]) + (nx * px + ny * py) / d / size * c.b[k]; });
        var x = dot(c.r, X), y = dot(c.u, X), z = dot(c.b, X), dr = h * nx, du = h * ny, db = (nx * px + ny * py) / d / size;
        J[at] = dr * 0 - du * z + db * y; J[at + 1] = dr * z - db * x; J[at + 2] = -dr * y + du * x; J[at + 3] = dr; J[at + 4] = du; J[at + 5] = -db; J[at + 6] = (nx * px + ny * py) / size;
        for (k = 0; k < 3; k++) { J[k] = D[k] * (o.V[3 * v + k] - S.mid[k]) * S.by[k]; use.push(k); } J[3] = D[0] * (o.V[3 * v + 1] - S.mid[1]) + D[1] * (o.V[3 * v] - S.mid[0]); use.push(3); for (k = 0; k < 7; k++) use.push(at + k);
        if (opt.soft) { var P = weights((o.V[3 * v] - S.lo[0]) / S.size[0]), Q = weights((o.V[3 * v + 1] - S.lo[1]) / S.size[1]), Z = weights((o.V[3 * v + 2] - S.lo[2]) / S.size[2]); for (var a1 = 0; a1 < 3; a1++) for (var b1 = 0; b1 < 3; b1++) for (var c1 = 0; c1 < 3; c1++) { var ww = P[a1 + 1] * Q[b1 + 1] * Z[c1 + 1], s = m + 3 * ((P[0] + a1) + G * ((Q[0] + b1) + G * (Z[0] + c1))); for (k = 0; k < 3; k++) { J[s + k] = ww * D[k]; use.push(s + k); } } }
        for (i = 0; i < use.length; i++) { var u = use[i], ju = w * J[u]; g[u] -= ju * r; for (j = 0; j < use.length; j++) if (use[j] <= u) A[u * n + use[j]] += ju * J[use[j]]; }
      });
    });
    function hold(i, value, w) { A[i * n + i] += w; g[i] -= w * value; }   // keeps an unknown near where it started
    var L3 = S.by.map(Math.log), mean = (L3[0] + L3[1] + L3[2]) / 3; for (i = 0; i < 3; i++) { for (j = 0; j <= i; j++) A[i * n + j] += 1; g[i] -= 3 * mean; } hold(2, L3[2], opt.sizes[2]);
    // what one photo tells least is how deep the thing is as seen from there, so the shape may change easily along that direction and less across it
    var t1 = C[0].start.turn * RAD, c0 = Math.cos(t1), s0 = Math.sin(t1); [[[c0 * c0, s0 * s0, 2 * c0 * s0], opt.sizes[0]], [[s0 * s0, c0 * c0, -2 * c0 * s0], opt.sizes[1]], [[-c0 * s0, c0 * s0, c0 * c0 - s0 * s0], opt.skew]].forEach(function (q) {
      var at = [0, 1, 3], e = q[0], v = e[0] * L3[0] + e[1] * L3[1] + e[2] * S.skew; at.forEach(function (u, i) { g[u] -= q[1] * v * e[i]; at.forEach(function (w, j) { if (w <= u) A[u * n + w] += q[1] * e[i] * e[j]; }); });
    });
    C.forEach(function (c, q) { var at = 4 + 7 * q, e = angles(c), s = c.start; hold(at, 0, 1e-6); hold(at + 1, 0, 1e-6); hold(at + 2, 0, 1e-6);
      // turning about the camera's right changes how high it looks from; about its up, the turn
      hold(at, (e.up - (c.high === undefined ? s.up : c.high)) * RAD, c.high === undefined ? opt.up : 0.1); var dt = ((e.turn - s.turn + 540) % 360 - 180) * RAD, ce = Math.max(0.3, Math.cos(e.up * RAD)); hold(at + 1, -dt * ce, q ? opt.quarter : opt.turn); hold(at + 2, -Math.asin(Math.max(-1, Math.min(1, c.r[2] / ce))), opt.lean);
      for (k = 3; k < 6; k++) hold(at + k, 0, 1e-7); hold(at + 6, Math.log(c.f), c.sure ? 1e3 : opt.focal); });
    if (opt.soft) for (var z = 0; z < G; z++) for (var y = 0; y < G; y++) for (var x = 0; x < G; x++) { var me = x + G * (y + G * z), at3 = [x, y, z], st = [1, G, G * G]; for (k = 0; k < 3; k++) { var iu = m + 3 * me + k; hold(iu, S.U ? S.U[3 * me + k] : 0, opt.soft * 1e-3);
      for (var d3 = 0; d3 < 3; d3++) { if (at3[d3] + 1 < G) link(iu, iu + 3 * st[d3], opt.soft * 0.05); if (at3[d3] + 2 < G) bend(iu, iu + 3 * st[d3], iu + 6 * st[d3], opt.soft); } } }
    function val(i) { return S.U ? S.U[i - m] : 0; }
    function add(i, j, v) { if (i >= j) A[i * n + j] += v; else A[j * n + i] += v; }
    function link(a, b, w) { var r = val(b) - val(a); add(a, a, w); add(b, b, w); add(a, b, -w); g[a] += w * r; g[b] -= w * r; }
    function bend(a, b, c, w) { var r = val(a) - 2 * val(b) + val(c); add(a, a, w); add(b, b, 4 * w); add(c, c, w); add(a, b, -2 * w); add(b, c, -2 * w); add(a, c, w); g[a] -= w * r; g[b] += 2 * w * r; g[c] -= w * r; }
    for (i = 0; i < n; i++) A[i * n + i] = A[i * n + i] * 1.001 + 1e-9;
    if (!solve(A, g, n)) return null;
    var most = 0; for (i = 0; i < 3; i++) most = Math.max(most, Math.abs(g[i])); C.forEach(function (c, q) { for (k = 0; k < 3; k++) most = Math.max(most, Math.abs(g[4 + 7 * q + k])); }); var t = Math.min(1, 0.25 / most);
    var S2 = { skew: S.skew + t * g[3], by: S.by.map(function (v, i) { return v * Math.exp(t * g[i]); }), mid: S.mid, lo: S.lo, size: S.size, U: opt.soft ? new Float64Array(3 * G * G * G).map(function (_, i) { return (S.U ? S.U[i] : 0) + t * g[m + i]; }) : S.U };
    var C2 = C.map(function (c, q) { var a = 4 + 7 * q, w = spun(c, [t * g[a], t * g[a + 1], t * g[a + 2]]); w.at = [c.at[0] + t * g[a + 3], c.at[1] + t * g[a + 4], Math.max(0.3, c.at[2] + t * g[a + 5])]; w.f = c.f * Math.exp(t * g[a + 6]); w.start = c.start; w.sure = c.sure; w.high = c.high; return w; });
    return { S: S2, C: C2, off: off / all, most: most };
  }
  /* What a phone writes into its photos. mm: the focal length that a film camera would need for the same view, 0 when it is not told.
     up: from how high above the level the camera looked down, in degrees, where the phone told how it was held (an iPhone writes which way was down). b: the start of the file. */
  function lens(b) {
    var o = { mm: 0, up: undefined };
    try {
      var d = new DataView(b), p = 2, n = d.byteLength; if (d.getUint16(0) !== 0xFFD8) return o;
      while (p + 10 < n && d.getUint8(p) === 0xFF) {
        if (d.getUint16(p) === 0xFFE1 && d.getUint32(p + 4) === 0x45786966) {
          var t = p + 10, le = d.getUint16(t) === 0x4949, deeper = 0, own = 0, dir = function (at, little, seen) { for (var i = 0, k = Math.min(400, d.getUint16(at, little)); i < k; i++) { var e = at + 2 + 12 * i; seen(d.getUint16(e, little), e); } };
          dir(t + d.getUint32(t + 4, le), le, function (id, e) { if (id === 0x8769) deeper = d.getUint32(e + 8, le); });
          if (deeper) dir(t + deeper, le, function (id, e) { if (id === 0xA405) { var v = d.getUint16(e + 8, le); if (v > 5 && v < 1000) o.mm = v; } if (id === 0x927C) own = t + d.getUint32(e + 8, le); });
          if (own && d.getUint32(own) === 0x4170706C && d.getUint32(own + 4) === 0x6520694F) dir(own + 14, false, function (id, e) {   // three fractions: across the screen, along it, and out of it
            if (id !== 8 || d.getUint16(e + 2) !== 10 || d.getUint32(e + 4) !== 3) return; var q = own + d.getUint32(e + 8), g = [0, 1, 2].map(function (k) { return d.getInt32(q + 8 * k) / d.getInt32(q + 8 * k + 4); }), l = Math.hypot(g[0], g[1], g[2]);
            if (l > 0.8 && l < 1.2) o.up = Math.asin(Math.max(-1, Math.min(1, -g[2] / l))) / RAD;
          });
          return o;
        }
        p += 2 + d.getUint16(p + 2);
      }
    } catch (e) { /* cut short, or written in another way */ } return o;
  }
  /* The focal length in dots of a photo of w x h dots; mm: as lens() tells it. Without it the main lens of a phone is taken. */
  function focal(w, h, mm) { return (mm || 26) / Math.hypot(36, 24) * Math.hypot(w, h); }

  /* The whole search. M: the shape as it was built, not upright yet; ms: the ways it may stand, each as the nine numbers that bring it upright, the likeliest first. They tell where the first photo was taken from too.
     views: [{ L: its outline, sure: is the focal length known, up: from how high it was taken, in degrees, if the phone told it, turns: how many degrees further round to look for it }], the first photo first. A quarter turn is taken as the likeliest.
     Gives the way that was chosen (m), how the upright shape is bent (S), the cameras (C), and how far the rims are off the outlines as a part of the size, before (was) and after (off) the bending. */
  function turned(V, m) { var o = new Float32Array(V.length), i; for (i = 0; i < V.length; i += 3) { var x = V[i], y = V[i + 1], z = V[i + 2]; o[i] = m[0] * x + m[1] * y + m[2] * z; o[i + 1] = m[3] * x + m[4] * y + m[5] * z; o[i + 2] = m[6] * x + m[7] * y + m[8] * z; } return o; }
  function fit(M, ms, views, opt) {
    opt = opt || {}; var O = views.map(function (v) { return { L: v.L, F: frame(v.L), w: v.w || 1 }; }), base = Object.assign({ N: 72, wide: 0.12, sizes: [2e-4, 3e-3, 3e-3], skew: 3e-3, up: 3e-4, turn: 1e-4, quarter: 1e-4, lean: 1e-2, focal: 3e-2, soft: 0 }, opt.base);
    function off(a, b) { return a.off - b.off; }
    function run(t, many, set) { var p = Object.assign({}, base, set), S = t.S, C = t.C, k, r, o = Infinity; for (k = 0; k < many; k++) { r = step(t.o, S, C, O, p); if (!r) break; S = r.S; C = r.C; o = r.off; if (r.most < 2e-4) break; } return { m: t.m, o: t.o, S: S, C: C, off: o }; }
    function begin(m) {
      var V = turned(M.V, m), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], i; for (i = 0; i < V.length; i++) { lo[i % 3] = Math.min(lo[i % 3], V[i]); hi[i % 3] = Math.max(hi[i % 3], V[i]); }
      return { m: m, o: { V: V, T: M.T }, S: { skew: 0, by: [1, 1, 1], mid: lo.map(function (v, k) { return (v + hi[k]) / 2; }), lo: lo, size: lo.map(function (v, k) { return Math.max(1e-6, hi[k] - v); }), U: null } };
    }
    function ready(t, c, q, d) { var F = O[q].F, a = angles(c).turn - (d ? d - (d > 0 ? 90 : -90) : 0); c = spun(c, [Math.atan(F.y), -Math.atan(F.x), 0]); c.start = angles(c); if (d) c.start.turn = a; c.sure = views[q].sure; c.high = views[q].up; return placed(c, t.o.V, F); }
    // several places to start from, because the side can be the left or the right one: first the two quarter turns for each way it may stand, then more turns for the two best
    function starts(t, from, to) {
      var m = t.m, one = { r: [m[1], m[4], m[7]], u: [m[2], m[5], m[8]], b: [m[0], m[3], m[6]], at: [0, 0, 3], f: 1 }, a = angles(one), sets = [[one]];
      views.forEach(function (v, q) { if (q) sets = sets.reduce(function (l, s) { return l.concat(v.turns.slice(from, to).map(function (d) { var c = camera(a.turn + d, v.up === undefined ? a.up : v.up, 0); c.d = d; return s.concat([c]); })); }, []); });
      return sets.map(function (C) { return run({ m: t.m, o: t.o, S: t.S, C: C.map(function (c, q) { return ready(t, c, q, c.d); }) }, 7, { N: 56, wide: 0.2 }); });
    }
    var ways = ms.map(begin), tried = ways.reduce(function (l, t) { return l.concat(starts(t, 0, 2)); }, []).sort(off), good = []; tried.forEach(function (t) { if (good.indexOf(t.m) < 0 && good.length < 2) good.push(t.m); });
    if (views.length > 1) ways.forEach(function (t) { if (good.indexOf(t.m) >= 0) tried = tried.concat(starts(t, 2)); });
    var best = tried.sort(off).slice(0, 3).map(function (t) { return run(t, 12, {}); }).sort(off)[0], stiff = run(best, 12, { N: 160, wide: 0.06 }), soft = stiff;
    (opt.soft || [3e-2, 1e-2, 3e-3, 1e-3]).forEach(function (l) { soft = run(soft, 4, { N: 160, wide: 0.05, soft: l }); });
    return { m: soft.m, S: soft.S, C: soft.C, off: soft.off, was: stiff.off, stiff: stiff.S, tried: tried.map(function (t) { return [ms.indexOf(t.m), t.off]; }) };
  }
  return { fit: fit, lens: lens, focal: focal, outline: outline, frame: frame, camera: camera, seen: seen, spun: spun, angles: angles, placed: placed, rim: rim, pairs: pairs, bent: bent, step: step, solve: solve };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.P3DViews;
else if (typeof document === 'undefined' && typeof importScripts === 'function') onmessage = function (e) {   // the search takes a few seconds, so it can run beside the page
  var d = e.data, r; try { r = P3DViews.fit(d.M, d.ms, d.views, d.opt); postMessage({ m: r.m, S: r.S, C: r.C, off: r.off, was: r.was }); } catch (x) { postMessage({ bad: String(x && x.message || x) }); }
};
