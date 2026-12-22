/* FEM Sketch: the model behind the ML Plate example. It has learned from plates that the solver worked out (source/ml) and predicts the movement and the
   two turns at every node of such a plate without solving anything; the stresses then come from those movements as they do after a solve. No DOM.

   What it is given:  r = b / a, short side over long;  tau = (t / b) sqrt(0.7 / (1 - nu));  how the four edges are held;  where the load is.
   What is exact by scaling, not learned:  w = w* P b^2 / D,  P the whole load,  D = E t^3 / 12 (1 - nu^2).  So any size, load and E will do.
   The answer is a sum of shapes of a vibrating beam, phi_m across times psi_n along the plate:
     l_mn = mean of phi_m psi_n over the loaded rectangle,   h_mn = r l_mn / (r^4 a_n + 2 r^2 b_m b_n + a_m)   (what the shape would do if it were alone)
     c = [h, h, h, 0] + s * W'( g(r, tau, edges) * L'(h / e) )                                                (g: a network with two hidden layers)
   for the movement and the two slopes; a few sines in w and one slope more, sin(pi xi), stand for what the shear in the plate adds.
   A plate is first turned and mirrored so that its long side is along x and of two opposite edges held in two ways the fixed one comes first.
   Outside what it has learned it does not answer: ask(ex, cfg) says why. */
var FEMML = (function (X) {
  'use strict';
  var M = null, EDGE = ['Left edge', 'Right edge', 'Front edge', 'Back edge'];

  /* ---------- the model file ---------- */
  function whole(p) {   // numbers of 16 bits with one factor for each column
    var s = typeof atob === 'function' ? atob(p.data) : Buffer.from(p.data, 'base64').toString('latin1'), n = p.shape[1], out = new Float32Array(s.length / 2), i, v;
    for (i = 0; i < out.length; i++) { v = s.charCodeAt(2 * i) | s.charCodeAt(2 * i + 1) << 8; out[i] = (v > 32767 ? v - 65536 : v) * p.scale[i % n]; }
    return { v: out, rows: p.shape[0], cols: n };
  }
  /* The shapes on a mesh of `to` elements a side: those of the model's own mesh, every second node, or with nodes put in between on the cubic through the four nearest. */
  function onMesh(v, cols, n, to) {
    var out = new Float64Array((to + 1) * cols), i, k, c;
    for (i = 0; i <= to; i++) {
      var u = i * n / to, j = Math.max(1, Math.min(n - 2, Math.floor(u + 1e-9))), f = u - j;
      var w = [-f * (f - 1) * (f - 2) / 6, (f + 1) * (f - 1) * (f - 2) / 2, -(f + 1) * f * (f - 2) / 2, (f + 1) * f * (f - 1) / 6];
      for (c = 0; c < cols; c++) for (k = 0; k < 4; k++) out[i * cols + c] += w[k] * v[(j - 1 + k) * cols + c];
    }
    return out;
  }
  function take(d) {
    var q = { n: d.n, nx: d.along, ny: d.across, k: d.sines, m: Math.max(d.along, d.across), range: d.range, learned: d.learned, errors: d.errors || null, beams: d.beams, g: d.g.map(function (l) { return { W: whole(l.W), b: l.b }; }), e: d.e, s: d.s, L: whole(d.L), W: whole(d.W), at: {} };
    M = q; return q;
  }
  function shapes(to) {   // kept for each mesh once asked for
    if (M.at[to]) return M.at[to];
    var i, k, S = new Float64Array((to + 1) * M.k); for (i = 0; i <= to; i++) for (k = 0; k < M.k; k++) S[i * M.k + k] = Math.sin(Math.PI * (k + 1) * i / to);
    function first(v, cols, keep) { var out = new Float64Array(v.length / cols * keep); for (var j = 0; j < out.length; j++) out[j] = v[Math.floor(j / keep) * cols + j % keep]; return out; }
    return (M.at[to] = { S: S, b: M.beams.map(function (b) {   // along the plate and across it, values and slopes
      var A = onMesh(b.A, M.m, M.n, to), B = onMesh(b.B, M.m + 1, M.n, to);
      return { ax: first(A, M.m, M.nx), bx: first(B, M.m + 1, M.nx + 1), ay: first(A, M.m, M.ny), by: first(B, M.m + 1, M.ny + 1) };
    }) });
  }

  /* ---------- the question: is this plate one of those it has learned? ---------- */
  function f3(v) { return String(+v.toPrecision(3)); }
  /* { ok, why: what is outside, in words, r, tau, the plate as the model wants it, and how it was turned and mirrored to get there } */
  function ask(ex, cfg) {
    var why = [], o = ex.opt, m = cfg.mats[0], swap = o.b > o.a, a = swap ? o.b : o.a, b = swap ? o.a : o.b, R = M.range, ed = [], p = 0;
    EDGE.forEach(function (e) { var k = cfg.sup[e]; ed.push(k === 'fix' ? 1 : 0); if (k !== 'fix' && k !== 'ss') why.push('the ' + e.toLowerCase() + ' is free, and it has learned plates held on all four edges'); });
    cfg.loads.forEach(function (l) { if (l.k === 'p') p = l.v; });
    if (!(p > 0)) why.push('there is no pressure on the plate');
    if (cfg.g || (cfg.pts || []).length || (cfg.heat && cfg.heat.on)) why.push('there is a load beside the pressure (own weight, a placed load or temperatures), and it has learned one pressure on one rectangle');
    if ((cfg.psup || []).length) why.push('there is a support beside the four edges');
    var r = b / a, tau = m.t / b * Math.sqrt(0.7 / (1 - m.nu)), lx = swap ? o.ly / o.b : o.lx / o.a, ly = swap ? o.lx / o.a : o.ly / o.b, x = swap ? o.y / o.b : o.x / o.a, y = swap ? o.x / o.a : o.y / o.b, tiny = 1e-6;
    if (r < R.r[0] - tiny) why.push('the long side is ' + f3(a / b) + ' times the short one, and it has learned up to ' + f3(1 / R.r[0]) + ' times');
    if (tau > R.tau[1] + tiny) why.push('the plate is ' + f3(1000 * m.t) + ' mm thick, and for this size it has learned up to ' + f3(1000 * R.tau[1] * b / Math.sqrt(0.7 / (1 - m.nu))) + ' mm');
    if (Math.min(lx, ly) < R.part[0] - tiny) why.push('a side of the loaded rectangle is ' + f3(100 * Math.min(lx, ly)) + ' % of the plate\u2019s, and it has learned ' + f3(100 * R.part[0]) + ' % and more');
    if (swap) ed = [ed[2], ed[3], ed[0], ed[1]];
    var fx = !ed[0] && !!ed[1], fy = !ed[2] && !!ed[3];
    return { ok: !why.length, why: why, r: r, tau: tau, a: a, b: b, swap: swap, fx: fx, fy: fy, x: 0.5 + (fx ? -x : x), y: 0.5 + (fy ? -y : y), lx: lx, ly: ly, kx: ed[0] + ed[1], ky: ed[2] + ed[3], P: p * o.lx * o.ly, D: m.E * m.t * m.t * m.t / (12 * (1 - m.nu * m.nu)) };
  }

  /* ---------- the answer ---------- */
  /* the mean of each shape over the length l round c, with the shapes straight between the nodes as those of the elements are */
  function means(A, c, l) {
    var n = M.n, m = M.m, u = Math.max(0, c - l / 2) * n, v = Math.min(1, c + l / 2) * n, out = new Float64Array(m), e, k;
    for (e = Math.min(n - 1, Math.floor(u)); e < n && e < v; e++) { var p = Math.max(0, u - e), q = Math.min(1, v - e), w = (q * q - p * p) / 2; for (k = 0; k < m; k++) out[k] += (A[e * m + k] * (q - p - w) + A[(e + 1) * m + k] * w) / n; }
    for (k = 0; k < m; k++) out[k] /= l;
    return out;
  }
  function layer(x, l, last) {   // one layer of the small network
    var W = l.W.v, nc = l.W.cols, out = new Float64Array(l.b), i, j;
    for (i = 0; i < x.length; i++) for (j = 0; j < nc; j++) out[j] += x[i] * W[i * nc + j];
    if (!last) for (j = 0; j < nc; j++) out[j] /= 1 + Math.exp(-out[j]);
    return out;
  }
  function coefficients(q) {
    var nx = M.nx, ny = M.ny, X_ = M.beams[q.kx], Y_ = M.beams[q.ky], lx = means(X_.A, q.x, q.lx), ly = means(Y_.A, q.y, q.ly), h = new Float64Array(nx * ny), r = q.r, r2 = r * r, t = q.tau / M.range.tau[1], i, j, k, c = new Float64Array(M.s.length);
    for (i = 0; i < ny; i++) for (j = 0; j < nx; j++) h[i * nx + j] = r * ly[i] * lx[j] / (r2 * r2 * X_.a[j] + 2 * r2 * X_.b[j] * Y_.b[i] + Y_.a[i]);
    var x = [3 * r - 2, 2.25 * r2 - 1.25, 1 / r - 2, 2 * t * t - 1]; for (i = 0; i < 9; i++) x.push(i === 3 * q.kx + q.ky ? 1.5 : -0.5);
    var g = layer(layer(layer(x, M.g[0]), M.g[1]), M.g[2], true), H = M.L.cols, u = new Float64Array(H), L = M.L.v, W = M.W.v, nc = M.W.cols;
    for (i = 0; i < nx * ny; i++) { var hi = h[i] / M.e[i]; for (k = 0; k < H; k++) u[k] += hi * L[i * H + k]; }
    for (k = 0; k < H; k++) { var gu = g[k] * u[k]; for (j = 0; j < nc; j++) c[j] += gu * W[k * nc + j]; }
    for (j = 0; j < nc; j++) c[j] *= M.s[j];
    var cx = nx * ny, cy = cx + ny * (nx + 1);   // where the coefficients of the two slopes start; each has one slope more, in front
    for (i = 0; i < ny; i++) for (j = 0; j < nx; j++) { var v = h[i * nx + j]; c[i * nx + j] += v; c[cx + i * (nx + 1) + j + 1] += v; c[cy + (i + 1) * nx + j] += v; }
    return c;
  }
  /* out += U c V' at every node: U (rows x p) across, c (p x q) starting at `at`, V (rows x q) along */
  function sum(out, U, p, c, at, V, q, rows) {
    var T = new Float64Array(q), i, j, k, l, s;
    for (j = 0; j < rows; j++) {
      T.fill(0); for (k = 0; k < p; k++) { s = U[j * p + k]; for (l = 0; l < q; l++) T[l] += s * c[at + k * q + l]; }
      for (i = 0; i < rows; i++) { s = 0; for (l = 0; l < q; l++) s += T[l] * V[i * q + l]; out[j * rows + i] += s; }
    }
  }
  /* The movements and turns of every node, six a node, as the solver gives them. q: what ask() returned. */
  function predict(ex, q) {
    var c = coefficients(q), n = ex.blocks[0].dim[0], N = n + 1, sh = shapes(n), x = sh.b[q.kx], y = sh.b[q.ky], nx = M.nx, ny = M.ny, w = new Float64Array(N * N), u = new Float64Array(N * N), v = new Float64Array(N * N);
    var cx = nx * ny, cy = cx + ny * (nx + 1), cs = cy + (ny + 1) * nx;
    sum(w, y.ay, ny, c, 0, x.ax, nx, N); sum(u, y.ay, ny, c, cx, x.bx, nx + 1, N); sum(v, y.by, ny + 1, c, cy, x.ax, nx, N); sum(w, sh.S, M.k, c, cs, sh.S, M.k, N);
    var U = new Float64Array(6 * N * N), node = ex.blocks[0].nodes, z = q.P * q.b * q.b / q.D, i, j;
    for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
      var I = q.swap ? j : i, J = q.swap ? i : j, k = (q.fy ? n - J : J) * N + (q.fx ? n - I : I), o = 6 * node[j * N + i];   // where this node lies in the plate as the model has it
      var su = (q.fx ? -z : z) * u[k] / q.a, sv = (q.fy ? -z : z) * v[k] / q.b;   // the slopes along its long and its short side
      U[o + 2] = -z * w[k]; U[o + 3] = -(q.swap ? su : sv); U[o + 4] = q.swap ? sv : su;
    }
    return U;
  }
  /* The result for the movements U with everything the screen shows: the stresses are worked out from them as after a solve. */
  function result(ex, cfg, U) {
    var bc = X.conditions(ex, cfg);
    return X.state(ex, cfg, { ok: true, nd: bc.nd, fix: bc.fix, F: bc.F, load: bc.total, gross: bc.gross }, U);
  }
  /* The model's result less the solver's: the movements and stresses of the difference, and at each corner how far apart the two von Mises stresses are. */
  function less(ex, cfg, a, b) {
    var U = a.U.map(function (v, i) { return v - b.U[i]; }), r = result(ex, cfg, U), i, top = 0, at = -1;
    for (i = 0; i < r.vm.length; i++) { r.vm[i] = Math.abs(a.vm[i] - b.vm[i]); if (r.vm[i] > top) { top = r.vm[i]; at = ex.model.conn[i]; } }
    r.maxVm = top; r.maxVmAt = at; return r;
  }
  return { take: take, ready: function () { return !!M; }, model: function () { return M; }, ask: ask, predict: predict, result: result, less: less, drop: function () { M = null; } };
})(typeof FEMSX !== 'undefined' ? FEMSX : require('./models3s.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FEMML;
