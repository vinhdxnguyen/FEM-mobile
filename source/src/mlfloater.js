/* FEM Sketch: the model behind the ML Floater example. It has learned from floaters that the solver worked out (source/ml) and predicts the movement and the
   turns at every node of such a floater without solving anything; the stresses then come from those movements as they do after a solve. No DOM.

   What it is given:  n, hw, D (stiffeners across a pontoon, the height of their webs, the diameter of the outer columns), the three plate thicknesses, E.
   What is exact, not learned:
     the draft: the loads of own weight, ballast and still water are a + d b for the draft d, so U lies on the straight line between its values at the ends, 7.5 and 34.5 m;
     a level push P on the centre column: U grows as P, and a push in another direction is the same answer turned by 120 degrees and added up;
     the floater as a rigid body: how far it drifts, sinks and tilts follows from the balance of the loads and the springs once its change of shape is known.
   What is learned is the change of shape, times E, as a sum of shapes of the floater:
     c = m(x) (W3 s(W2 s(W1 x)) + Q q(x))      (a network with two hidden layers, see floater-train.py)       U = R q + (1 / E) sum c_k S_k
   The floater is three times the same part, so each shape is kept for one third of it and for the few nodes in the middle of the round plates that have no equals.
   Outside what it has learned it does not answer: ask(ex, cfg) says why.
   There is a model for the Fine mesh, on which the example opens, and one for Normal. Each knows its own mesh and no other, so there is none for Coarse. */
var FEMMLF = (function (X, PLATES) {
  'use strict';
  var KEPT = {}, M = null, C3 = [1, -0.5, -0.5], S3 = [0, Math.sqrt(3) / 2, -Math.sqrt(3) / 2];

  /* ---------- the floater as a rigid body ---------- */
  /* the movement at the node of the six motions q: along x, y, z and about x, y, z through the origin */
  function addRigid(U, Xn, q) {
    for (var i = 0; i < Xn.length / 3; i++) {
      var x = Xn[3 * i], y = Xn[3 * i + 1], z = Xn[3 * i + 2], o = 6 * i;
      U[o] += q[0] + q[4] * z - q[5] * y; U[o + 1] += q[1] + q[5] * x - q[3] * z; U[o + 2] += q[2] + q[3] * y - q[4] * x; U[o + 3] += q[3]; U[o + 4] += q[4]; U[o + 5] += q[5];
    }
  }
  function six(A, b) {   // A q = b
    var n = 6, i, j, k; A = A.map(function (r, i) { return r.concat(b[i]); });
    for (i = 0; i < n; i++) { var p = i; for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; var t = A[i]; A[i] = A[p]; A[p] = t; for (j = i + 1; j < n; j++) { var f = A[j][i] / A[i][i]; for (k = i; k <= n; k++) A[j][k] -= f * A[i][k]; } }
    var q = []; for (i = n - 1; i >= 0; i--) { q[i] = A[i][n]; for (j = i + 1; j < n; j++) q[i] -= A[i][j] * q[j]; q[i] /= A[i][i]; } return q;
  }
  function rows(x, y, z) { return [[1, 0, 0, 0, z, -y], [0, 1, 0, -z, 0, x], [0, 0, 1, y, -x, 0]]; }
  /* the motions that put the springs in balance with the loads. load: their force and their moment about the origin */
  function balance(ex, U, load) {
    var A = [0, 0, 0, 0, 0, 0].map(function () { return [0, 0, 0, 0, 0, 0]; }), b = load.slice(), Xn = ex.model.X;
    ex.model.points.forEach(function (p) {
      if (!p.k) return; var R = rows(Xn[3 * p.n], Xn[3 * p.n + 1], Xn[3 * p.n + 2]), d, i, j;
      for (d = 0; d < 3; d++) if (p.k[d]) for (i = 0; i < 6; i++) { b[i] -= p.k[d] * R[d][i] * U[6 * p.n + d]; for (j = 0; j < 6; j++) A[i][j] += p.k[d] * R[d][i] * R[d][j]; }
    });
    return six(A, b);
  }
  /* the motions that come closest to U at all nodes: what is left without them is the change of shape */
  function bodyOf(Xn, U) {
    var A = [0, 0, 0, 0, 0, 0].map(function () { return [0, 0, 0, 0, 0, 0]; }), b = [0, 0, 0, 0, 0, 0], n, d, i, j;
    for (n = 0; n < Xn.length / 3; n++) { var R = rows(Xn[3 * n], Xn[3 * n + 1], Xn[3 * n + 2]); for (d = 0; d < 3; d++) for (i = 0; i < 6; i++) { b[i] += R[d][i] * U[6 * n + d]; for (j = 0; j < 6; j++) A[i][j] += R[d][i] * R[d][j]; } }
    return six(A, b);
  }
  var MID = -2.5;   // the push sits at the middle of the centre column's height
  /* The three thirds W laid down, each turned to its place, and the floater set where its springs balance the loads. t: for each node of the mesh the one of the third that
     stands for it (of) and by how many times 120 degrees it is turned from that (turn). F: the level push on the centre column [along x, along y] in N. */
  function spreadOut(ex, t, W, F) {
    var Xn = ex.model.X, U = new Float64Array(2 * Xn.length), i, d, k;
    for (i = 0; i < t.nn; i++) {
      k = t.turn[i]; var w = W[k], o = 6 * t.of[i], c = C3[k], s = S3[k];
      for (d = 0; d < 6; d += 3) { U[6 * i + d] = c * w[o + d] - s * w[o + d + 1]; U[6 * i + d + 1] = s * w[o + d] + c * w[o + d + 1]; U[6 * i + d + 2] = w[o + d + 2]; }
    }
    addRigid(U, Xn, balance(ex, U, [F[0], F[1], 0, -MID * F[1], MID * F[0], 0]));
    return U;
  }
  /* ---------- the model file ---------- */
  function bytes(t) { var s = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('latin1'), b = new Uint8Array(s.length), i; for (i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; }
  function int16(t) { var b = bytes(t), v = new Int16Array(b.length / 2), i; for (i = 0; i < v.length; i++) v[i] = b[2 * i] | b[2 * i + 1] << 8; return v; }
  function table(p) { var v = int16(p.data), n = p.shape[1], out = new Float64Array(v.length), i; for (i = 0; i < v.length; i++) out[i] = v[i] * p.scale[i % n]; return { v: out, rows: p.shape[0], cols: n }; }
  /* a shape: each node is the one before it in the tree carried along as a rigid body, and a small step (see pack in floater-train.py) */
  function shape(p, up, dx) {
    var b = bytes(p.data), n = up.length, U = new Float64Array(6 * n), out = new Float32Array(6 * n), at = 0, i, d;
    function half() { var v = b[at >> 1] >> 4 * (at & 1) & 15; at++; return v; }
    function next() {
      var v = half(), k; if (v < 8) return v; if (v > 8) return v - 16;
      v = half(); v |= half() << 4; if (v !== 128) return v > 128 ? v - 256 : v;
      for (v = 0, k = 0; k < 24; k += 4) v |= half() << k; return v > 8388607 ? v - 16777216 : v;
    }
    for (i = 0; i < n; i++) {
      var o = 6 * i, q = 6 * up[i], x = dx[3 * i] / 1000, y = dx[3 * i + 1] / 1000, z = dx[3 * i + 2] / 1000;
      if (q >= 0) { var a = U[q + 3], c = U[q + 4], e = U[q + 5]; U[o] = U[q] + c * z - e * y; U[o + 1] = U[q + 1] + e * x - a * z; U[o + 2] = U[q + 2] + a * y - c * x; U[o + 3] = a; U[o + 4] = c; U[o + 5] = e; }
      for (d = 0; d < 6; d++) {
        U[o + d] += next() * p.step * (d < 3 ? 1 : 20);
      }
    }
    out.set(U); return out;
  }
  function list(d, k) { var o = [], i = 1; while (d[k + i]) o.push(d[k + i++]); return o; }   // W1, W2 ... as they stand in the file, one more than the hidden layers
  function take(d) {
    var up = int16(d.tree), dx = int16(d.dx), p = int16(d.parts), t = { nn: p.length, of: new Int32Array(p.length), turn: new Uint8Array(p.length), list: [] }, i;
    for (i = 0; i < p.length; i++) { t.of[i] = Math.floor(p[i] / 3); t.turn[i] = p[i] % 3; if (t.of[i] === t.list.length) t.list.push(i); }
    M = { level: d.level, parts: t, nodes: d.nodes, third: d.third, range: d.range, learned: d.learned, errors: d.errors || null, S: d.shapes.map(function (p) { return shape(p, up, dx); }), T: d.pushes.map(function (p) { return shape(p, up, dx); }),
      W: list(d, 'W').map(table), b: list(d, 'b'), skip: !!d.skip, Q: table(d.Q), grow: d.grow, mean: d.mean, sd: d.sd };
    return (KEPT[d.level] = M);
  }

  /* ---------- the question: is this floater one of those it has learned? ---------- */
  function f3(v) { return String(+(+v).toPrecision(3)); }
  var STEEL = { nu: 0.3, rho: 7850 }, PLATE = ['The column plates and bulkheads are', 'The pontoon plates are', 'The ring and web frames are'];
  function weigh(m) { return m.rho0 !== undefined ? m.rho0 : m.rho; }
  function low(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  /* the model for a size of the mesh, at hand from here on */
  function model(level) { if (level !== undefined) M = KEPT[level] || null; return M; }
  /* { ok, why: what is outside, in words, p: the seven values, draft, on: whether own weight and water act, F: the push along x and y } */
  function ask(ex, cfg) {
    if (!model(ex.level)) return { ok: false, why: ['the model has learned on the Fine and the Normal mesh, and this is the ' + ['Coarse', 'Normal', 'Fine'][ex.level] + ' one'] };
    var why = [], o = ex.opt, R = M.range, m = cfg.mats, F = [0, 0], d = cfg.draft === undefined ? 20 : cfg.draft, tiny = 1e-6;
    function out(v, r, t) { if (v < r[0] * (1 - tiny) || v > r[1] * (1 + tiny)) why.push(t(f3)); }
    if (m.some(function (q) { return Math.abs(q.nu - STEEL.nu) > tiny; })) why.push('Poisson\u2019s ratio is ' + f3(m[0].nu) + ', and it has learned ' + STEEL.nu + ' only');
    if (m.some(function (q) { return Math.abs(weigh(q) / STEEL.rho - 1) > tiny; })) why.push('the density is ' + f3(weigh(m[0])) + ' kg/m\u00b3, and it has learned ' + STEEL.rho + ' only');
    if (m.some(function (q) { return Math.abs(q.E / m[0].E - 1) > tiny; })) why.push('the parts have more than one elastic modulus, and it has learned one for all');
    out(m[0].E, R.E, function () { return 'E is ' + f3(m[0].E / 1e9) + ' GPa, and it has learned ' + f3(R.E[0] / 1e9) + ' to ' + f3(R.E[1] / 1e9) + ' GPa'; });
    m.forEach(function (q, j) { var r = R['t' + (j + 1)]; out(q.t, r, function () { return low(PLATE[j]) + ' ' + f3(1e3 * q.t) + ' mm thick, and it has learned ' + f3(1e3 * r[0]) + ' to ' + f3(1e3 * r[1]) + ' mm'; }); });
    if (Object.keys(cfg.sup).some(function (k) { return cfg.sup[k] && cfg.sup[k] !== 'free'; }) || (cfg.psup || []).length) why.push('a part of the floater is held, and it has learned one that only its water and mooring springs hold');
    if (cfg.heat && cfg.heat.on) why.push('temperatures act as a load');
    if ((cfg.pts || []).some(function (p) { return p.v > 0; })) why.push('there is a load on a single node, edge or face, and it has learned own weight, water and a push on the centre column');
    cfg.loads.forEach(function (l) {
      if (!l.v) return; if (l.r === 'Centre column' && l.k === 'f' && Math.abs(l.d[2]) < 1e-9) { F[0] += l.v * l.d[0]; F[1] += l.v * l.d[1]; return; }
      why.push(l.r === 'Centre column' && l.k === 'f' ? 'the push on the centre column is not level' : 'there is a load on ' + low(l.r) + ', and beside own weight and water it has learned a push on the centre column alone');
    });
    if (!cfg.g && !F[0] && !F[1]) why.push('there is no load: turn the own weight on or push the centre column');
    if (ex.sync) { ex.model.mat = m; ex.sync(cfg); }
    if (cfg.g && !(ex.water.ballastAt(d) > 0)) why.push('the steel alone is heavier than the water pushed away at this draft');
    return { ok: !why.length, why: why, p: [o.n, o.hw, o.D, m[0].t, m[1].t, m[2].t, m[0].E], draft: d, on: !!cfg.g, F: F };
  }

  /* ---------- the answer ---------- */
  function layer(x, W, b) { var nc = W.cols, out = new Float64Array(b), i, j; for (i = 0; i < x.length; i++) for (j = 0; j < nc; j++) out[j] += x[i] * W.v[i * nc + j]; for (j = 0; j < nc; j++) out[j] /= 1 + Math.exp(-out[j]); return out; }
  /* how much of each shape: for own weight, water and ballast at 7.5 m of draft and at 34.5 m, and for a push of 1 N */
  var ENDS = [7.5, 34.5];
  function amounts(p) {
    var x = [p[0] / 6 - 2.5, (p[1] - 310) / 110, (p[2] - 12.5) / 2.5, Math.log(p[3] / 0.0316) / 0.46, Math.log(p[4] / 0.0285) / 0.46, Math.log(p[5] / 0.0205) / 0.535, (200e9 / p[6] - 1.88) / 0.98], z = x.slice(), f, i, j, k, out, n = M.S.length, m = M.T.length / 2;
    for (i = 0; i < 13; i++) z.push((p[0] - 9 === i ? 1 : 0) - 1 / 13);
    f = [1].concat(z); for (i = 0; i < 7; i++) for (j = i; j < 7; j++) f.push(x[i] * x[j]);
    var y = z, W = M.W[M.W.length - 1], Q = M.Q; M.b.forEach(function (b, k) { var h = layer(y, M.W[k], b); y = M.skip && k ? h.map(function (v, i) { return v + y[i]; }) : h; }); out = new Float64Array(W.cols);
    for (i = 0; i < y.length; i++) for (k = 0; k < W.cols; k++) out[k] += y[i] * W.v[i * W.cols + k];
    for (i = 0; i < f.length; i++) for (k = 0; k < Q.cols; k++) out[k] += f[i] * Q.v[i * Q.cols + k];
    var s7 = [1].concat(x, f.slice(21)), g = M.grow.map(function (l) { return Math.exp(l.reduce(function (s, v, i) { return s + v * s7[i]; }, 0)); });
    for (k = 0; k < out.length; k++) out[k] = (out[k] * M.sd[k] + M.mean[k]) * g[k < n ? 0 : k < 2 * n ? 1 : 2];
    return { a: out.subarray(0, n), b: out.subarray(n, 2 * n), c: out.subarray(2 * n, 2 * n + m) };
  }
  /* The movements and turns of every node, six a node, as the solver gives them. q: what ask() returned. */
  function predict(ex, q) {
    model(ex.level); var t = M.parts, m = 6 * t.list.length, c = amounts(q.p), n = M.S.length, w = (q.draft - ENDS[0]) / (ENDS[1] - ENDS[0]), f = 200e9 / q.p[6], base = new Float64Array(m), px = null, py, k;
    function add(out, S, v) { for (var j = 0; j < m; j++) out[j] += v * S[j]; }
    if (q.on) for (k = 0; k < n; k++) add(base, M.S[k], f * ((1 - w) * c.a[k] + w * c.b[k]));
    if (q.F[0] || q.F[1]) { px = new Float64Array(m); py = new Float64Array(m); for (k = 0; k < c.c.length; k++) { add(px, M.T[2 * k], f * c.c[k]); add(py, M.T[2 * k + 1], f * c.c[k]); } }
    return spreadOut(ex, t, [0, 1, 2].map(function (k) {
      if (!px) return base; var fx = C3[k] * q.F[0] + S3[k] * q.F[1], fy = -S3[k] * q.F[0] + C3[k] * q.F[1], out = base.slice(); add(out, px, fx); add(out, py, fy); return out;
    }), q.F);
  }
  /* The result with everything the screen shows, as after a solve. Nothing is held here, so the loads are not needed again: ask() has set the plates, E and the ballast. */
  function result(ex, cfg, U) { return X.state(ex, cfg, { ok: true, nd: 6, fix: new Uint8Array(U.length), F: new Float64Array(U.length), load: [0, 0, 0], gross: 0 }, U); }
  return { take: take, ready: function (level) { return !!KEPT[level]; }, model: model, ask: ask, amounts: amounts, predict: predict, result: result, less: PLATES.less, drop: function () { KEPT = {}; M = null; }, addRigid: addRigid, balance: balance, bodyOf: bodyOf };
})(typeof FEMSX !== 'undefined' ? FEMSX : require('./models3s.js'), typeof FEMML !== 'undefined' ? FEMML : require('./mlplate.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FEMMLF;
