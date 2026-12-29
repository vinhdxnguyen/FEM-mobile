/* Checks of the shell and solid core and of the eight examples against closed-form results and an independent numpy reference.
   Run: node test-core3s.js            (add "all" to run the coarse and fine meshes too) */
'use strict';
var path = require('path'), fs = require('fs');
var src = fs.existsSync(path.join(__dirname, '..', 'src', 'core3s.js')) ? path.join(__dirname, '..', 'src') : path.join(__dirname, 'src');
var F = require(path.join(src, 'core3s.js')), X = require(path.join(src, 'models3s.js'));
var pass = 0, failn = 0, PI = Math.PI, ALLLEVELS = process.argv[2] === 'all';
function ok(name, cond, extra) { if (cond) pass++; else failn++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); }
function close(name, got, want, tol) { var e = Math.abs(got - want) / Math.max(1e-300, Math.abs(want)); ok(name, e <= (tol || 1e-9), 'got ' + got.toPrecision(8) + ' want ' + want.toPrecision(8) + ' rel ' + e.toExponential(2)); }
function rnd(seed) { var s = seed; return function () { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; }
function matvec(K, n, u) { var r = new Float64Array(n); for (var a = 0; a < n; a++) { var s = 0; for (var b = 0; b < n; b++) s += K[a * n + b] * u[b]; r[a] = s; } return r; }
function maxabs(a) { var m = 0; for (var i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; }
function nearest(model, x, y, z) { var P = model.X, best = -1, bd = Infinity; for (var i = 0; i < P.length / 3; i++) { var d = Math.hypot(P[3 * i] - x, P[3 * i + 1] - y, P[3 * i + 2] - z); if (d < bd) { bd = d; best = i; } } return best; }

/* ---------- 1. elements against the independent numpy reference ---------- */
(function () {
  var ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'oracle-elems.json'), 'utf8')), s = ref.shell, h = ref.solid, i, j, c, e, worst;
  var k = F.shellK(Float64Array.from(s.X), s.E, s.nu, s.t, s.kd), km = maxabs(s.K);
  for (worst = 0, i = 0; i < 576; i++) worst = Math.max(worst, Math.abs(k.K[i] - s.K[i]) / km);
  ok('shell stiffness equals the numpy reference', worst < 1e-10, 'largest difference ' + worst.toExponential(2));
  /* mass: rho*t on the movements, rho*t^3/12 on the turns, with the same 4x4 table */
  var M = new Float64Array(576);
  for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) for (c = 0; c < 6; c++) M[(6 * i + c) * 24 + 6 * j + c] = k.mm[i * 4 + j] * (c < 3 ? s.rho * s.t : s.rho * s.t * s.t * s.t / 12);
  for (worst = 0, e = maxabs(s.M), i = 0; i < 576; i++) worst = Math.max(worst, Math.abs(M[i] - s.M[i]) / e);
  ok('shell mass equals the numpy reference', worst < 1e-10, 'largest difference ' + worst.toExponential(2));
  var b = F.solidK(Float64Array.from(h.X), h.E, h.nu); km = maxabs(h.K);
  for (worst = 0, i = 0; i < 576; i++) worst = Math.max(worst, Math.abs(b.K[i] - h.K[i]) / km);
  ok('brick stiffness equals the numpy reference', worst < 1e-10, 'largest difference ' + worst.toExponential(2));
  M = new Float64Array(576);
  for (i = 0; i < 8; i++) for (j = 0; j < 8; j++) for (c = 0; c < 3; c++) M[(3 * i + c) * 24 + 3 * j + c] = b.mm[i * 8 + j] * h.rho;
  for (worst = 0, e = maxabs(h.M), i = 0; i < 576; i++) worst = Math.max(worst, Math.abs(M[i] - h.M[i]) / e);
  ok('brick mass equals the numpy reference', worst < 1e-10, 'largest difference ' + worst.toExponential(2));
  /* an element that only moves or turns as a whole must feel no force */
  var Xs = Float64Array.from(s.X), u = new Float64Array(24), w = [0.3, -0.2, 0.5], t = [0.1, 0.2, -0.3];
  for (i = 0; i < 4; i++) { var p = [Xs[3 * i], Xs[3 * i + 1], Xs[3 * i + 2]]; u.set([w[1] * p[2] - w[2] * p[1] + t[0], w[2] * p[0] - w[0] * p[2] + t[1], w[0] * p[1] - w[1] * p[0] + t[2]], 6 * i); u.set(w, 6 * i + 3); }
  ok('shell element: no force for a rigid motion', maxabs(matvec(k.K, 24, u)) / maxabs(k.K) < 1e-12);
  var Xh = Float64Array.from(h.X); u = new Float64Array(24);
  for (i = 0; i < 8; i++) { var q = [Xh[3 * i], Xh[3 * i + 1], Xh[3 * i + 2]]; u.set([w[1] * q[2] - w[2] * q[1] + t[0], w[2] * q[0] - w[0] * q[2] + t[1], w[0] * q[1] - w[1] * q[0] + t[2]], 3 * i); }
  ok('brick element: no force for a rigid motion', maxabs(matvec(b.K, 24, u)) / maxabs(b.K) < 1e-12);
  var ev = F.jacobi(Float64Array.from(b.K), 24).w.sort(function (x, y) { return x - y; });
  ok('brick element: exactly six zero-energy modes', ev[5] < 1e-9 * ev[23] && ev[6] > 1e-6 * ev[23], 'sixth ' + (ev[5] / ev[23]).toExponential(1) + ' seventh ' + (ev[6] / ev[23]).toExponential(1));
  ev = F.jacobi(Float64Array.from(k.K), 24).w.sort(function (x, y) { return x - y; });
  ok('shell element: exactly six zero-energy modes', Math.abs(ev[5]) < 1e-9 * ev[23] && ev[6] > 1e-9 * ev[23], 'sixth ' + (ev[5] / ev[23]).toExponential(1) + ' seventh ' + (ev[6] / ev[23]).toExponential(1));
})();

/* ---------- 2. patch tests: a constant strain must come out exactly on a distorted mesh ---------- */
function patchSolve(model, exact) {   // hold every boundary node at the exact field, solve the inside
  var D = F.dims(model), nd = D.nd, nt = D.nn * nd, fix = new Uint8Array(nt), U0 = new Float64Array(nt), i, d, inside = model.inside;
  for (i = 0; i < D.nn; i++) { var u = exact(model.X[3 * i], model.X[3 * i + 1], model.X[3 * i + 2]); for (d = 0; d < nd; d++) { if (!inside[i]) { fix[i * nd + d] = 1; U0[i * nd + d] = u[d]; } } }
  var f0 = F.internal(model, U0), Fv = new Float64Array(nt); for (i = 0; i < nt; i++) Fv[i] = fix[i] ? 0 : -f0[i];
  var num = F.numbering(model, fix), A = F.assemble(model, num), x = new Float64Array(num.n), worst = 0, big = 0;
  if (F.factor(A.val, num) >= 0) return Infinity;
  for (i = 0; i < nt; i++) if (num.eq[i] >= 0) x[num.eq[i]] = Fv[i];
  F.backsolve(A.val, num, x);
  for (i = 0; i < D.nn; i++) { var ue = exact(model.X[3 * i], model.X[3 * i + 1], model.X[3 * i + 2]); for (d = 0; d < nd; d++) { var got = fix[i * nd + d] ? U0[i * nd + d] : x[num.eq[i * nd + d]]; worst = Math.max(worst, Math.abs(got - ue[d])); big = Math.max(big, Math.abs(ue[d])); U0[i * nd + d] = got; } }
  return { err: worst / big, U: U0 };
}
(function () {
  var r = rnd(3), M = new X.Mesh('solid'), n = 3, i;
  M.brick('p', [0, 1 / 3, 2 / 3, 1], [0, 1 / 3, 2 / 3, 1], [0, 1 / 3, 2 / 3, 1], function (a, b, c) { var inn = a > 0.01 && a < 0.99 && b > 0.01 && b < 0.99 && c > 0.01 && c < 0.99, j = inn ? 0.08 : 0; return [a + j * (r() - 0.5) * 2, b + j * (r() - 0.5) * 2, c + j * (r() - 0.5) * 2]; }, 0);
  var model = M.done([{ E: 210e9, nu: 0.3, rho: 7850 }]); model.inside = [];
  for (i = 0; i < model.X.length / 3; i++) model.inside.push([0, 1, 2].every(function (d) { return model.X[3 * i + d] > 0.01 && model.X[3 * i + d] < 0.99; }));
  var e = [1e-3, -2e-4, 5e-4, 3e-4, -1e-4, 2e-4];
  var res = patchSolve(model, function (x, y, z) { return [e[0] * x + e[3] / 2 * y + e[5] / 2 * z, e[3] / 2 * x + e[1] * y + e[4] / 2 * z, e[5] / 2 * x + e[4] / 2 * y + e[2] * z]; });
  ok('brick patch test on a distorted mesh', res.err < 1e-10, 'largest error ' + res.err.toExponential(2));
  var c = F.centres(model, res.U), D = [], worst = 0, l = 210e9 * 0.3 / (1.3 * 0.4), mu = 210e9 / 2.6, tr = e[0] + e[1] + e[2];
  var want = [l * tr + 2 * mu * e[0], l * tr + 2 * mu * e[1], l * tr + 2 * mu * e[2], mu * e[3], mu * e[4], mu * e[5]];
  for (i = 0; i < c.length; i++) worst = Math.max(worst, Math.abs(c[i] - want[i % 6]) / 210e9 / 1e-3);
  ok('brick patch test: stresses exact in every element', worst < 1e-10, worst.toExponential(2));

  /* shell: in-plane constant strain, and constant curvature (no shear), on a distorted flat mesh in a skew plane */
  var r2 = rnd(11), Ms = new X.Mesh('shell'), ex = [0.6, 0.48, 0.64], ey = [-0.8, 0.36, 0.48], ez = [0, -0.8, 0.6];
  function to3(x, y) { return [ex[0] * x + ey[0] * y, ex[1] * x + ey[1] * y, ex[2] * x + ey[2] * y]; }
  var flat = {}, cnt = 0;
  Ms.sheet('p', [0, 0.25, 0.5, 0.75, 1], [0, 0.25, 0.5, 0.75, 1], function (a, b) { var inn = a > 0.01 && a < 0.99 && b > 0.01 && b < 0.99, j = inn ? 0.07 : 0, x = a + j * (r2() - 0.5) * 2, y = b + j * (r2() - 0.5) * 2; flat[cnt++] = [x, y, inn]; return to3(x, y); }, 0);
  var sm = Ms.done([{ E: 210e9, nu: 0.3, rho: 7850, t: 0.05 }]); sm.inside = []; for (i = 0; i < cnt; i++) sm.inside.push(flat[i][2]);
  function local(X3) { return [X3[0] * ex[0] + X3[1] * ex[1] + X3[2] * ex[2], X3[0] * ey[0] + X3[1] * ey[1] + X3[2] * ey[2]]; }
  function glob(u, v, w, rx, ry, rz) { return [ex[0] * u + ey[0] * v + ez[0] * w, ex[1] * u + ey[1] * v + ez[1] * w, ex[2] * u + ey[2] * v + ez[2] * w, ex[0] * rx + ey[0] * ry + ez[0] * rz, ex[1] * rx + ey[1] * ry + ez[1] * rz, ex[2] * rx + ey[2] * ry + ez[2] * rz]; }
  var a1 = 1e-3, a2 = -4e-4, a3 = 6e-4;   // exx, eyy, gxy ; the turn about the normal is the rigid part (v,x - u,y)/2
  res = patchSolve(sm, function (x, y, z) { var p = local([x, y, z]); return glob(a1 * p[0] + a3 / 2 * p[1], a3 / 2 * p[0] + a2 * p[1], 0, 0, 0, 0); });
  ok('shell membrane patch test on a distorted mesh', res.err < 1e-10, 'largest error ' + res.err.toExponential(2));
  var k1 = 2e-3, k2 = -1e-3, k3 = 1.5e-3;   // w = (k1 x^2 + k2 y^2 + k3 x y) / 2, rx = w,y  ry = -w,x
  res = patchSolve(sm, function (x, y, z) { var p = local([x, y, z]); return glob(0, 0, (k1 * p[0] * p[0] + k2 * p[1] * p[1] + k3 * p[0] * p[1]) / 2, k2 * p[1] + k3 * p[0] / 2, -(k1 * p[0] + k3 * p[1] / 2), 0); });
  ok('shell bending patch test on a distorted mesh', res.err < 1e-9, 'largest error ' + res.err.toExponential(2));
})();

/* ---------- 3. the solver ---------- */
(function () {
  var ex = X.build('roof', 0), cfg = X.defaults(ex), bc = X.conditions(ex, cfg), model = ex.model, i, j;
  var plain = F.number(model, bc.fix, null), best = F.numbering(model, bc.fix);
  ok('renumbering never costs more than the mesh order', best.work <= plain.work, 'mesh order ' + plain.work.toExponential(2) + ' chosen ' + best.work.toExponential(2));
  /* scramble the node order of the tank: the chosen numbering must bring the cost back down */
  var tk = X.build('tank', 0), tb = X.conditions(tk, X.defaults(tk)), nn = tk.model.X.length / 3, r = rnd(5), perm = [];
  for (i = 0; i < nn; i++) perm.push(i);
  for (i = nn - 1; i > 0; i--) { j = Math.floor(r() * (i + 1)); var t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  var scr = F.number(tk.model, tb.fix, Int32Array.from(perm)), rc = F.numbering(tk.model, tb.fix);
  ok('Cuthill-McKee order beats a scrambled order by far', rc.work < scr.work / 20, 'scrambled ' + scr.work.toExponential(2) + ' chosen ' + rc.work.toExponential(2));
  /* profile solve against a dense solve */
  var num = best, A = F.assemble(model, num), n = num.n, dense = new Float64Array(n * n), rhs = new Float64Array(n), x = new Float64Array(n);
  for (i = 0; i < n; i++) for (j = num.first[i]; j <= i; j++) { dense[i * n + j] = dense[j * n + i] = A.val[num.ptr[i] - num.first[i] + j]; }
  for (i = 0; i < n; i++) rhs[i] = x[i] = Math.sin(i * 0.37) * 1e3;
  ok('profile factorisation succeeds', F.factor(A.val, num) < 0); F.backsolve(A.val, num, x);
  var back = matvec(dense, n, x), worst = 0; for (i = 0; i < n; i++) worst = Math.max(worst, Math.abs(back[i] - rhs[i]));
  ok('profile solve satisfies the equations', worst / 1e3 < 1e-8, 'residual ' + (worst / 1e3).toExponential(2));
  ok('dense Cholesky agrees', F.chol(dense, n)); var y = Float64Array.from(rhs); F.cholSolve(dense, n, y);
  for (worst = 0, i = 0; i < n; i++) worst = Math.max(worst, Math.abs(y[i] - x[i])); ok('profile and dense answers agree', worst / maxabs(x) < 1e-7, (worst / maxabs(x)).toExponential(2));
  /* messages */
  var none = new Uint8Array(bc.fix.length), z = new Float64Array(bc.F.length);
  ok('no support is reported', F.solve(model, none, bc.F).error === 'nosupport');
  ok('no load is reported', F.solve(model, bc.fix, z).error === 'noload');
  var one = new Uint8Array(bc.fix.length); one[0] = 1;
  ok('a model that can still move is reported', F.solve(model, one, bc.F).error === 'unstable');
  ok('too fine a mesh is refused before any work', F.solve(model, bc.fix, bc.F, { cap: 1000 }).error === 'toobig');
  ok('messages are plain sentences', Object.keys(F.MSG).every(function (k) { return /^[A-Z].*\.$/.test(F.MSG[k]); }));
})();

/* ---------- 4. the eight examples against their textbook answers ---------- */
var TOL = {   // allowed difference per check at the normal mesh; coarse meshes get three times as much
  'Sag at the centre': 0.01, 'Bending stress at the centre': 0.02, 'Bending stress at the middle of an edge': 0.06,
  'Sag at a stiffener, mid-span': 0.01, 'Sag between stiffeners, mid-span': 0.04, 'Drop at the middle of a free side': 0.01,
  'Largest bulge of the wall': 0.01, 'Bending moment at the base': 0.02, 'Hoop stress at mid-height': 0.01,
  'Drop of the free end': 0.04, 'Twist of the free end': 0.01, 'Bending stress on top, mid-length': 0.01,
  'Movement of the blade tips': 0.05, 'Movement of the blade tips against the hub': 0.05, 'Largest stress at the hole': 0.02, 'Hoop stress at the bore': 0.015, 'Growth of the bore radius': 0.005 };
function runExample(id, level, change, label) {
  var ex = X.build(id, level), cfg = X.defaults(ex); if (change) change(cfg, ex);
  var res = X.run(ex, cfg), tag = id + (label ? ' (' + label + ')' : '') + ' L' + level;
  if (!res.ok) { ok(tag + ' solves', false, res.msg); return null; }
  ok(tag + ' solves: ' + res.n + ' unknowns, ' + (res.work / 1e6).toFixed(0) + 'M operations, ' + res.ms + ' ms', res.residual < (id === 'turbine' ? 1e-6 : id === 'hull' || id === 'inside' || id === 'mlfloater' ? 1e-5 : 1e-8) && (id === 'hull' || id === 'inside' || id === 'mlfloater' || id === 'turbine' || id === 'rotor' || ex.model.mid || res.work < F.CAP), 'residual ' + res.residual.toExponential(1));
  /* the blade is a long, thin cantilever that narrows to its tip: its equations are worse conditioned, so the balance holds to nearly eight digits, not nine.
     The tower's joint is made of stiff links, a thousand times stiffer than the wall they hold, which costs about three digits more */
  ok(tag + ' supports carry exactly the load', [0, 1, 2].every(function (d) { return Math.abs(res.load[d] + res.react[d]) < (id === 'turbine' || id === 'hull' || id === 'inside' || id === 'mlfloater' ? 1e-4 : id === 'tower' ? 1e-6 : id === 'blade' || id === 'rotor' ? 2e-8 : 1e-9) * res.gross; }));
  if (id !== 'car' && id !== 'shape') ok(tag + ' has checks to show', res.checks.length > 0);   // no textbook has these shapes
  res.checks.forEach(function (c) { var tol = (TOL[c.label] || 0.02) * (level === 0 ? 4 : 1); ok(tag + ' ' + c.label, Math.abs(c.diff) <= tol, 'computed ' + c.fe.toPrecision(5) + ' theory ' + c.ref.toPrecision(5) + ' difference ' + (c.diff * 100).toFixed(2) + ' % (allowed ' + (tol * 100).toFixed(1) + ' %)'); });
  return { ex: ex, cfg: cfg, res: res };
}
var levels = ALLLEVELS ? [0, 1, 2] : [1];
levels.forEach(function (lv) { X.LIST.forEach(function (it) { runExample(it.id, lv, it.id === 'mlfloater' ? function (cfg) { cfg.g = 0; cfg.loads = [{ r: 'Centre column', k: 'f', v: 30e3, d: [0, 1, 0] }]; } : null); }); });   // ML Floater opens afloat under its own weight; pushed instead, it has the checks of the floater it is made from
[{ n: 9, hw: 200, D: 10 }, { n: 21, hw: 420, D: 15 }].forEach(function (o) { var ex = X.build('mlfloater', 1, o), cfg = X.defaults(ex); cfg.g = 0; cfg.loads = [{ r: 'Centre column', k: 'f', v: 30e3, d: [0, 1, 0] }]; var c = X.run(ex, cfg).checks; ok('ML Floater drifts and tilts as theory says, columns of ' + o.D + ' m', c.length === 2 && c.every(function (q) { return Math.abs(q.diff) < 0.02; }), c.map(function (q) { return q.fe.toPrecision(4) + ' ' + q.ref.toPrecision(4); }).join()); });
/* other set-ups that have a textbook answer */
var clamp = runExample('plate', 1, function (cfg) { ['Left edge', 'Right edge', 'Front edge', 'Back edge'].forEach(function (e) { cfg.sup[e] = 'fix'; }); }, 'all edges fixed');
var twist = runExample('box', 1, function (cfg) { cfg.loads[0].v = 0; cfg.loads[1].v = 10e6; }, 'twisting moment');
(function () {
  /* a changed set-up must not claim a textbook answer */
  var ex = X.build('plate', 1), cfg = X.defaults(ex); cfg.sup['Left edge'] = 'fix';
  var r = X.run(ex, cfg); ok('plate with mixed edges: solves and shows no textbook answer', r.ok && r.checks.length === 0);
  cfg = X.defaults(ex); cfg.sup = {}; r = X.run(ex, cfg); ok('plate with no supports: plain message', !r.ok && r.error === 'nosupport');
  cfg = X.defaults(ex); cfg.sup = { 'Left edge': 'ss' }; r = X.run(ex, cfg); ok('plate hinged along one edge only: reported as able to move', !r.ok && r.error === 'unstable');
  cfg = X.defaults(ex); cfg.g = 1; cfg.loads = []; r = X.run(ex, cfg);
  close('plate under its own weight: load is the weight', -r.load[2], 7850 * 0.02 * 4 * 9.81, 1e-9);
  cfg = X.defaults(ex); cfg.loads = [{ r: 'Plate', k: 'f', v: 40e3, d: [0, 0, -1] }]; r = X.run(ex, cfg);
  close('plate: a total force spread over the face equals the same pressure', r.maxU, X.run(ex, X.defaults(ex)).maxU, 1e-9);
  /* stresses scale with the load, movements with 1/E */
  cfg = X.defaults(ex); cfg.loads[0].v *= 3; cfg.mats[0].E *= 2; var r3 = X.run(ex, cfg), r1 = X.run(ex, X.defaults(ex));
  close('plate: three times the load on twice the stiffness moves 1.5 times as far', r3.maxU / r1.maxU, 1.5, 1e-9);
  close('plate: and stresses three times as much', r3.maxVm / r1.maxVm, 3, 1e-6);
  /* every region of every example has what the screen needs */
  X.LIST.forEach(function (it) {
    var e = X.build(it.id, 0), c = X.defaults(e), good = true;
    e.regions.forEach(function (rg) { if (!rg.nodes.length || !(rg.size > 0) || (rg.type === 'edge' ? !rg.segs.length : !(rg.elems || rg.faces).length)) good = false; rg.sup.forEach(function (s) { if (!s.k || !s.label || !s.m) good = false; }); });
    Object.keys(c.sup).forEach(function (nm) { if (!e.byName[nm] || !X.supportOf(e.byName[nm], c.sup[nm])) good = false; });
    c.loads.forEach(function (l) { if (!e.byName[l.r] || e.byName[l.r].loads.indexOf(l.k) < 0) good = false; });
    ok(it.id + ': regions, starting supports and loads are consistent', good);
    if (e.model.mid) return;   // cells of all kinds: see test-shapes.js
    var vol = 0, D = F.dims(e.model), q; for (q = 0; q < D.ne; q++) vol += F.elemK(e.model, q).size;
    ok(it.id + ': every element has a positive size', vol > 0 && (function () { for (q = 0; q < D.ne; q++) if (!(F.elemK(e.model, q).size > 0)) return false; return true; })());
  });
  /* solid meshes are right-handed everywhere (positive volume at every integration point is implied by a positive definite condensed matrix) */
  var hole = X.build('hole', 1), vol = 0, D = F.dims(hole.model), q; for (q = 0; q < D.ne; q++) vol += F.elemK(hole.model, q).size;
  close('plate with a hole: volume is the strip less the hole (as a polygon)', vol, (1.5 * 0.5 - 48 / 2 * 0.05 * 0.05 * Math.sin(2 * PI / 48)) * 0.02, 1e-9);
  var pipe = X.build('pipe', 1); vol = 0; D = F.dims(pipe.model); for (q = 0; q < D.ne; q++) vol += F.elemK(pipe.model, q).size;
  close('thick pipe: volume of the quarter ring (as a polygon)', vol, 0.5 * (1 - 0.25) * 16 * Math.sin(PI / 32) * 0.5, 1e-9);
})();

/* ---------- 5. standard shell tests kept as a guard ---------- */
function custom(kind, build, mats, setup) {
  var M = new X.Mesh(kind); build(M); var model = M.done(mats), nd = kind === 'shell' ? 6 : 3, nn = model.X.length / 3, fix = new Uint8Array(nn * nd), Fv = new Float64Array(nn * nd);
  setup(model, function (test, dofs) { for (var i = 0; i < nn; i++) if (test(model.X[3 * i], model.X[3 * i + 1], model.X[3 * i + 2])) dofs.forEach(function (d) { fix[i * nd + d] = 1; }); }, Fv, fix);
  return { model: model, fix: fix, F: Fv };
}
function near(a, b) { return Math.abs(a - b) < 1e-7; }
function pinched(N, kd) {
  var R = 300, L = 600, c = custom('shell', function (M) { M.sheet('c', X.graded(N, 1), X.graded(N, 1), function (s, r) { return [L / 2 * s, R * Math.sin(PI / 2 * r), R * Math.cos(PI / 2 * r)]; }, 0); }, [{ E: 3e6, nu: 0.3, rho: 1, t: 3 }], function (model, fixn, Fv) {
    fixn(function (x) { return near(x, 0); }, [0, 4, 5]); fixn(function (x) { return near(x, L / 2); }, [1, 2]);
    fixn(function (x, y) { return near(y, 0); }, [1, 3, 5]); fixn(function (x, y, z) { return near(z, 0); }, [2, 3, 4]);
    Fv[nearest(model, 0, 0, R) * 6 + 2] = -0.25;
  });
  if (kd !== undefined) c.model.kd = kd;
  var r = F.solve(c.model, c.fix, c.F); return -r.U[nearest(c.model, 0, 0, R) * 6 + 2] / 1.8248e-5;
}
function hemisphere(N, kd) {
  var R = 10, p0 = 18 * PI / 180, c = custom('shell', function (M) { M.sheet('h', X.graded(N, 1), X.graded(N, 1), function (s, r) { var lon = PI / 2 * s, lat = (PI / 2 - p0) * r; return [R * Math.cos(lat) * Math.cos(lon), R * Math.cos(lat) * Math.sin(lon), R * Math.sin(lat)]; }, 0); }, [{ E: 6.825e7, nu: 0.3, rho: 1, t: 0.04 }], function (model, fixn, Fv, fix) {
    fixn(function (x, y) { return near(y, 0); }, [1, 3, 5]); fixn(function (x) { return near(x, 0); }, [0, 4, 5]);
    var a = nearest(model, R, 0, 0), b = nearest(model, 0, R, 0); Fv[a * 6] = 1; Fv[b * 6 + 1] = -1; fix[a * 6 + 2] = 1;
  });
  if (kd !== undefined) c.model.kd = kd;
  var r = F.solve(c.model, c.fix, c.F); return { v: r.U[nearest(c.model, R, 0, 0) * 6] / 0.0940, warp: r.warp };
}
function roofAt(kd) { var ex = X.build('roof', 1), cfg = X.defaults(ex); ex.model.kd = kd; return X.run(ex, cfg).checks[0].fe; }
(function () {
  var p16 = pinched(16), p32 = pinched(32);
  ok('pinched cylinder, 16 x 16 per eighth: within 8 % of 1.8248e-5', Math.abs(p16 - 1) < 0.08, 'ratio ' + p16.toFixed(4));
  ok('pinched cylinder converges from below', p32 > p16 && Math.abs(p32 - 1) < 0.03, '32 x 32 ratio ' + p32.toFixed(4));
  var h16 = hemisphere(16);
  ok('hemisphere with an 18 degree hole, 16 x 16: within 3 % of 0.0940', Math.abs(h16.v - 1) < 0.03, 'ratio ' + h16.v.toFixed(4) + ', elements out of flat by ' + h16.warp.toExponential(1) + ' m');
  var base = roofAt(0.02), lo = roofAt(0.002), hi = roofAt(0.2);
  ok('roof: ten times less or more drilling stiffness moves the answer under 0.5 %', Math.abs(lo / base - 1) < 0.005 && Math.abs(hi / base - 1) < 0.005, (lo / base).toFixed(5) + ' ' + (hi / base).toFixed(5));
  var pb = pinched(16, 0.02), pl = pinched(16, 0.002), ph = pinched(16, 0.2);
  ok('pinched cylinder: the same for the drilling stiffness', Math.abs(pl / pb - 1) < 0.005 && Math.abs(ph / pb - 1) < 0.005, (pl / pb).toFixed(5) + ' ' + (ph / pb).toFixed(5));
})();

/* ---------- 6. stresses carried from centres to nodes ---------- */
(function () {
  /* a graded brick block under a stress field that is linear in space must be reproduced exactly at every node */
  var M = new X.Mesh('solid'); M.brick('b', X.graded(5, 3), X.graded(4, 0.5), X.graded(3, 2), function (a, b, c) { return [2 * a, b, 0.5 * c]; }, 0);
  var model = M.done([{ E: 1, nu: 0, rho: 1 }]), ex = { model: model, blocks: M.blocks, kind: 'solid' }, nn = model.X.length / 3, U = new Float64Array(nn * 3), i;
  /* with nu = 0 and E = 1: u = x^2/2 gives sxx = x exactly at a centre of a brick with straight sides */
  for (i = 0; i < nn; i++) { var x = model.X[3 * i], y = model.X[3 * i + 1]; U[3 * i] = x * x / 2; U[3 * i + 1] = y * y / 2 * 3; }
  var rec = X.recover(ex, U), worst = 0;
  for (i = 0; i < nn; i++) worst = Math.max(worst, Math.abs(rec.nodal[i * 6] - model.X[3 * i]), Math.abs(rec.nodal[i * 6 + 1] - 3 * model.X[3 * i + 1]));
  ok('a stress that varies in a straight line is exact at every node, edges included', worst < 1e-12, worst.toExponential(2));
  /* a parabola of centre values is carried to both ends exactly (three centres), on uneven spacing */
  var h = [0.1, 0.15, 0.3, 0.2, 0.05], xs = [], pos = 0, vals = new Float64Array(5);
  h.forEach(function (v, k) { xs.push(pos + v / 2); pos += v; vals[k] = 3 * xs[k] * xs[k] - xs[k] + 2; });
  var sp = X.spread(vals, [5, 1, 1], 0, h, false, 1).v;
  close('a curved run of values reaches the first end exactly', sp[0], 2, 1e-12); close('and the last end', sp[5], 3 * pos * pos - pos + 2, 1e-12);
  var w2 = X.spread(Float64Array.from([1, 2, 4, 3]), [4, 1, 1], 0, [1, 1, 1, 1], true, 1).v;
  ok('a run that wraps round takes the mean of the last and the first at the seam', near(w2[0], 2) && near(w2[4], 2) && near(w2[1], 1.5));
  /* the tank wall wraps round: values at the seam must match their neighbours */
  var tk = runExample('tank', 0), v = tk.res.vm, b = tk.ex.blocks[0], ni = b.dim[0], j = 3, seam = v[(b.e0 + j * ni) * 4], next = v[(b.e0 + j * ni + 5) * 4];
  ok('tank: colours run smoothly across the seam of the wall', Math.abs(seam - next) / next < 1e-3, seam.toPrecision(6) + ' ' + next.toPrecision(6));
})();

/* ---------- 7. vibration modes ---------- */
(function () {
  var ex = X.build('plate', 1), cfg = X.defaults(ex), t0 = Date.now(), r = X.runModes(ex, cfg, 10), i;
  ok('plate modes: found and converged in ' + r.iterations + ' rounds, ' + (Date.now() - t0) + ' ms', r.ok && r.converged);
  for (i = 0; i < 4; i++) close('plate mode ' + (i + 1) + ' against plate theory (Hz)', r.modes[i].f, r.refs[i], 0.02);
  for (i = 4; i < 8; i++) close('plate mode ' + (i + 1) + ' against plate theory (Hz)', r.modes[i].f, r.refs[i], 0.05);
  close('plate modes: total mass', r.mass, 7850 * 0.02 * 4, 1e-9);
  ok('plate modes: shapes are scaled to a largest movement of 1', r.modes.every(function (m) { var mx = 0; for (var k = 0; k < m.shape.length / 6; k++) mx = Math.max(mx, Math.hypot(m.shape[6 * k], m.shape[6 * k + 1], m.shape[6 * k + 2])); return Math.abs(mx - 1) < 1e-9; }));
  var r20 = X.runModes(ex, cfg, 20); ok('plate: twenty modes in rising order', r20.ok && r20.modes.length === 20 && r20.modes.every(function (m, k) { return k === 0 || m.f >= r20.modes[k - 1].f - 1e-9; }), 'last ' + r20.modes[19].f.toFixed(1) + ' Hz, ' + r20.iterations + ' rounds');
  /* solid cantilever: first bending mode of a beam, about its weak axis (width 0.2 m) */
  var bx = X.build('beam', 1), bc = X.defaults(bx), rb = X.runModes(bx, bc, 6), E = 210e9, rho = 7850, L = 2;
  var f1 = 1.8751 * 1.8751 / (2 * PI) * Math.sqrt(E * (0.4 * 0.2 * 0.2 * 0.2 / 12) / (rho * 0.08 * L * L * L * L));
  ok('solid cantilever: first mode within 3 % below slender-beam theory', rb.ok && rb.modes[0].f < f1 * 1.005 && rb.modes[0].f > f1 * 0.97, rb.modes[0].f.toFixed(2) + ' Hz against ' + f1.toFixed(2) + ' Hz');
  close('solid cantilever: mass', rb.mass, rho * 2 * 0.2 * 0.4, 1e-9);
  /* a model that is not held: six free-body modes come first and are marked */
  bc.sup = {}; var free = X.runModes(bx, bc, 10), nr = free.modes.filter(function (m) { return m.rigid; }).length;
  ok('solid bar not held: six free-body modes are marked, the seventh bends', free.ok && nr === 6 && !free.modes[6].rigid && free.modes[6].f > 100, nr + ' marked, seventh ' + free.modes[6].f.toFixed(1) + ' Hz');
  var f1ff = 4.7300 * 4.7300 / (2 * PI) * Math.sqrt(E * (0.4 * 0.2 * 0.2 * 0.2 / 12) / (rho * 0.08 * L * L * L * L));
  ok('solid bar not held: first bending mode within 4 % below slender-beam theory', free.modes[6].f < f1ff * 1.005 && free.modes[6].f > f1ff * 0.96, free.modes[6].f.toFixed(1) + ' against ' + f1ff.toFixed(1));
  /* a thick plate: the turn about the normal carries no mass, so no false twisting modes near 250 / t Hz (Srinivas, Mindlin: 0.0930 for h/a = 0.1) */
  [0.2, 0.4].forEach(function (th) {
    var pe = X.build('plate', 1), pc = X.defaults(pe); pc.mats[0].t = th; var pm = X.runModes(pe, pc, 20), Gs = pc.mats[0].E / (2 * (1 + pc.mats[0].nu)), fd = Math.sqrt(12 * F.KD * Gs / pc.mats[0].rho) / (2 * PI * th);
    var bad = pm.ok ? pm.modes.filter(function (m) { return Math.abs(m.f - fd) < 0.03 * fd; }).length : -1;
    ok('plate ' + th * 1e3 + ' mm thick: no twisting mode near ' + fd.toFixed(0) + ' Hz among 20, settled', bad === 0 && pm.converged, bad + ' found');
    if (th === 0.2) { var fm = 0.0930 / th * Math.sqrt(Gs / pc.mats[0].rho) / (2 * PI); close('plate 200 mm thick: first mode against thick-plate theory', pm.modes[0].f, fm, 0.015); }
  });
  /* every example gives ten modes within the work limit */
  X.LIST.forEach(function (it) { var e = X.build(it.id, 1), t1 = Date.now(), m = X.runModes(e, X.defaults(e), 10); ok(it.id + ': ten modes, ' + (m.ok ? m.modes[0].f.toFixed(2) + ' Hz first, ' + m.iterations + ' rounds, ' + (Date.now() - t1) + ' ms' : m.msg), m.ok && m.converged && m.modes[0].f > 0); });
})();

/* ---------- stress components for the colours ---------- */
(function () {
  /* principal stresses of a tensor turned out of its own axes come back */
  var c = Math.cos(0.7), s = Math.sin(0.7), c2 = Math.cos(0.4), s2 = Math.sin(0.4), R = [[c, -s, 0], [s, c, 0], [0, 0, 1]], Q = [[1, 0, 0], [0, c2, -s2], [0, s2, c2]], M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], i, j, k;
  for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) for (k = 0; k < 3; k++) M[i][j] += R[i][k] * Q[k][j];
  var L = [5, 2, -3], T = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) for (k = 0; k < 3; k++) T[i][j] += M[i][k] * L[k] * M[j][k];
  var pr = X.principal([T[0][0], T[1][1], T[2][2], T[0][1], T[1][2], T[2][0]]);
  close('principal stresses of a turned tensor: largest', pr[0], 5, 1e-12); close('principal stresses of a turned tensor: smallest', pr[1], -3, 1e-12);
  var pd = X.principal([3, -1, 2, 0, 0, 0]); ok('principal stresses of a tensor already in its axes', pd[0] === 3 && pd[1] === -1);
  function each(id, fn) { var ex = X.build(id, 1), cfg = X.defaults(ex), r = X.run(ex, cfg); fn(ex, cfg, r); }
  var C6 = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx'];
  function vm6(a) { return F.vonMises3(a); }
  /* turning the shell stresses into x y z keeps the von Mises stress: the larger of the two faces is the one the app colours by */
  ['plate', 'panel', 'roof', 'tank', 'box'].forEach(function (id) {
    each(id, function (ex, cfg, r) {
      var top = C6.map(function (q) { return r.field.get(q, 1).v; }), bot = C6.map(function (q) { return r.field.get(q, -1).v; }), worst = 0, trace = 0;
      var p1t = r.field.get('p1', 1).v, p3t = r.field.get('p3', 1).v;
      for (var i = 0; i < r.vm.length; i++) {
        var a = top.map(function (v) { return v[i]; }), b = bot.map(function (v) { return v[i]; }), m = Math.max(vm6(a), vm6(b));
        worst = Math.max(worst, Math.abs(m - r.vm[i]) / r.maxVm);
        trace = Math.max(trace, Math.abs(a[0] + a[1] + a[2] - p1t[i] - p3t[i]) / r.maxVm);   // the stress square to the face is zero, so the trace is sigma1 + sigma2
      }
      ok(id + ': x y z stresses give back the von Mises stress at every corner', worst < 1e-5, 'off by ' + worst.toExponential(2));
      ok(id + ': x y z stresses keep the sum of the principal stresses', trace < 1e-5, 'off by ' + trace.toExponential(2));
    });
  });
  each('plate', function (ex, cfg, r) {
    var chk = r.checks.filter(function (q) { return /centre/.test(q.label) && /stress/.test(q.label); })[0], xt = r.field.get('xx', 1), xb = r.field.get('xx', -1), xm = r.field.get('xx', 0);
    close('plate: largest sigma xx on the bottom face against the textbook (Timoshenko)', xb.hi, chk.ref, 0.02);
    close('plate: the top face is the mirror of the bottom', xt.lo, -xb.hi, 1e-6);
    ok('plate: no stretching in the middle under pressure', Math.max(Math.abs(xm.hi), Math.abs(xm.lo)) < 1e-6 * xb.hi);
    close('plate: sigma xx and sigma yy alike on a square plate', r.field.get('yy', -1).hi, xb.hi, 1e-6);
    ok('plate: sigma zz, tau yz and tau zx cannot arise, with the reason', /σzz is zero here\. The plate lies flat in the x-y plane/.test(r.field.zero('zz')) && /τyz is zero here/.test(r.field.zero('yz')) && /τzx is zero here/.test(r.field.zero('zx')), r.field.zero('zz'));
    ok('plate: sigma xx, sigma yy and tau xy can arise', !r.field.zero('xx') && !r.field.zero('yy') && !r.field.zero('xy'));
  });
  each('panel', function (ex, cfg, r) { ok('panel: tau yz cannot arise in a deck with stiffeners along x', /τyz is zero everywhere/.test(r.field.zero('yz')) && !r.field.zero('zz') && !r.field.zero('zx'), r.field.zero('yz')); });
  each('tank', function (ex, cfg, r) {
    var chk = r.checks.filter(function (q) { return /Hoop/.test(q.label); })[0], p = r.field.get('p1', 0), hoop = 0;
    /* the hoop stress is the largest principal stress in the middle of the wall at mid-height; find the node there */
    var X3 = ex.model.X, zs = [], i; for (i = 0; i < X3.length / 3; i++) zs.push(X3[3 * i + 2]);
    var zmid = (Math.min.apply(null, zs) + Math.max.apply(null, zs)) / 2;
    ok('tank: nothing in the x y z stresses is left out', !['xx', 'yy', 'zz', 'xy', 'yz', 'zx'].some(function (q) { return r.field.zero(q); }));
    close('tank: largest principal stress in the wall equals the hoop stress check at mid-height', (function () { var best = -1, bd = Infinity; for (var n = 0; n < X3.length / 3; n++) { var d = Math.abs(X3[3 * n + 2] - zmid); if (d < bd - 1e-9) { bd = d; best = n; } } return Math.abs(p.node[best]); })(), chk.fe, 0.08);
  });
  each('pipe', function (ex, cfg, r) {
    var chk = r.checks.filter(function (q) { return /Hoop/.test(q.label); })[0], p1 = r.field.get('p1'), p3 = r.field.get('p3'), pin = chk.ref / ((0.5 * 0.5 + 1) / (1 - 0.5 * 0.5));
    close('pipe: largest principal stress against Lamé hoop stress at the bore', p1.hi, chk.ref, 0.015);
    close('pipe: smallest principal stress against the pressure at the bore', p3.lo, -pin, 0.03);
    ok('pipe: every component can arise in a solid', !['xx', 'yy', 'zz', 'xy', 'yz', 'zx'].some(function (q) { return r.field.zero(q); }));
  });
  each('beam', function (ex, cfg, r) {
    var vm = 0, all = C6.map(function (q) { return r.field.get(q).node; }), nv = ex.model.X.length / 3;
    for (var i = 0; i < nv; i++) vm = Math.max(vm, Math.abs(F.vonMises3(all.map(function (a) { return a[i]; })) - (function () { var m = 0; for (var k = 0; k < r.vm.length; k++) if (ex.model.conn[k] === i) m = r.vm[k]; return m; })()) / r.maxVm);
    ok('solid cantilever: the six components give back the von Mises stress at every node', vm < 1e-5, vm.toExponential(2));
    var chk = r.checks.filter(function (q) { return /top, mid-length/.test(q.label); })[0];
    ok('solid cantilever: sigma xx field matches the mid-length bending check', r.field.get('xx').hi >= chk.ref * 0.99);
  });
  each('hole', function (ex, cfg, r) {
    var chk = r.checks.filter(function (q) { return /hole/.test(q.label); })[0];
    close('plate with a hole: largest sigma xx is the stress at the hole (Peterson)', r.field.get('xx').hi, chk.ref, 0.02);
  });
})();

/* ---------- loads put on single nodes, element edges and element faces ---------- */
(function () {
  function vec(n) { return new Float64Array(n); }
  function diff(a, b) { var m = 0, s = 0; for (var i = 0; i < a.length; i++) { m = Math.max(m, Math.abs(a[i] - b[i])); s = Math.max(s, Math.abs(b[i])); } return m / (s || 1); }
  var ex = X.build('plate', 1), cfg = X.defaults(ex), M = ex.model, P = M.X, L = X.pickList(ex), nd = 6, a = 2, p = 10e3;
  /* pressure on every element face, one by one, pushing down, gives the same forces as the pressure on the named plate */
  var pts = L.faces.map(function (e, i) {
    var R = F.frame4(F.elemX(M, e, 4)).R;
    return { t: 'f', at: [L.fmid[3 * i], L.fmid[3 * i + 1], L.fmid[3 * i + 2]], v: p, d: 'n', s: R[8] > 0 ? -1 : 1 };
  });
  var A = X.conditions(ex, cfg), B = X.conditions(ex, { sup: cfg.sup, loads: [], g: 0, mats: cfg.mats, pts: pts });
  ok('plate: pressure on each element face equals the pressure on the whole plate', diff(B.F, A.F) < 1e-12, diff(B.F, A.F).toExponential(2));
  close('plate: total of the element pressures is p a^2 downwards', -B.total[2], p * a * a, 1e-12);
  var rA = X.run(ex, cfg), rB = X.run(ex, { sup: cfg.sup, loads: [], g: 0, mats: cfg.mats, pts: pts });
  close('plate: same centre deflection either way', rB.U[X.nearestNode(ex, [0, 0, 0]) * 6 + 2], rA.U[X.nearestNode(ex, [0, 0, 0]) * 6 + 2], 1e-9);
  ok('plate: the textbook check is not offered once loads are placed by hand', rB.checks.length === 0 && rA.checks.length > 0);
  /* one element face: p times its area */
  var e0 = X.pickEnt(ex, pts[5]), G = vec(P.length / 3 * nd), tot = X.pickForce(ex, { t: 'f', at: pts[5].at, v: p, d: 'n', s: 1 }, G), q = e0.q;
  var area = Math.hypot(P[3 * q[1]] - P[3 * q[0]], P[3 * q[1] + 1] - P[3 * q[0] + 1]) * Math.hypot(P[3 * q[3]] - P[3 * q[0]], P[3 * q[3] + 1] - P[3 * q[0] + 1]);
  close('plate: pressure on one element face is p times its area', Math.hypot(tot[0], tot[1], tot[2]), p * area, 1e-12);
  ok('plate: the face can be pushed from either side', Math.sign(tot[2]) === -Math.sign(X.pickForce(ex, { t: 'f', at: pts[5].at, v: p, d: 'n', s: -1 }, vec(G.length))[2]));
  var tv = X.pickForce(ex, { t: 'f', at: pts[5].at, v: p, d: [1, 0, 0] }, vec(G.length));
  close('plate: a face load along x is p times the area along x', tv[0], p * area, 1e-12); ok('plate: ... and nothing along z', Math.abs(tv[2]) < 1e-9);
  /* a line load on one element edge: half of q L at each end */
  var E = L.edges, ea = E[0], eb = E[1], mid = [(P[3 * ea] + P[3 * eb]) / 2, (P[3 * ea + 1] + P[3 * eb + 1]) / 2, (P[3 * ea + 2] + P[3 * eb + 2]) / 2], len = Math.hypot(P[3 * ea] - P[3 * eb], P[3 * ea + 1] - P[3 * eb + 1]);
  G = vec(G.length); tot = X.pickForce(ex, { t: 'e', at: mid, v: 5e3, d: [0, 0, -2] }, G);
  close('plate: line load on an element edge totals q L', -tot[2], 5e3 * len, 1e-12);
  close('plate: ... with half at each end', G[ea * 6 + 2], -2.5e3 * len, 1e-12); close('plate: ... and half at the other end', G[eb * 6 + 2], -2.5e3 * len, 1e-12);
  /* a point force along a vector */
  var n0 = X.nearestNode(ex, [0, 0, 0]); G = vec(G.length);
  tot = X.pickForce(ex, { t: 'n', at: [P[3 * n0], P[3 * n0 + 1], P[3 * n0 + 2]], v: 100e3, d: [1, 1, 0] }, G);
  close('plate: 100 kN along (1, 1, 0) is 70.71 kN along x', G[n0 * 6], 100e3 / Math.SQRT2, 1e-12); close('plate: ... and 70.71 kN along y', G[n0 * 6 + 1], 100e3 / Math.SQRT2, 1e-12);
  ok('plate: a spot with no node, edge or face gives nothing', X.pickEnt(ex, { t: 'n', at: [0.123, 0.0456, 0] }) === null && X.pickForce(ex, { t: 'f', at: [5, 5, 5], v: 1, d: 'n' }, vec(G.length)) === null);
  /* a solid: pressure on each skin face of the free end equals the pressure on the named face, pushing into the bar */
  var sx = X.build('beam', 1), sc = X.defaults(sx), SL = X.pickList(sx), fr = sx.byName['Free end'], keys = {};
  fr.faces.forEach(function (q) { keys[q[0] * 6 + q[1]] = 1; });
  var fpts = []; SL.faces.forEach(function (q, i) { if (keys[q[0] * 6 + q[1]]) fpts.push({ t: 'f', at: [SL.fmid[3 * i], SL.fmid[3 * i + 1], SL.fmid[3 * i + 2]], v: 2e6, d: 'n' }); });
  var SA = X.conditions(sx, { sup: sc.sup, loads: [{ r: 'Free end', k: 'p', v: 2e6 }], g: 0, mats: sc.mats }), SB = X.conditions(sx, { sup: sc.sup, loads: [], g: 0, mats: sc.mats, pts: fpts });
  ok('solid: pressure on each face of the free end equals pressure on the named face', fpts.length === fr.faces.length && diff(SB.F, SA.F) < 1e-12, fpts.length + ' faces, ' + diff(SB.F, SA.F).toExponential(2));
  close('solid: it pushes into the bar, p times 0.2 x 0.4 m', -SB.total[0], 2e6 * 0.08, 1e-12);
  var sv = X.conditions(sx, { sup: sc.sup, loads: [{ r: 'Free end', k: 'f', v: 100e3, d: [0, 0, -1] }], g: 0, mats: sc.mats }), sw = X.conditions(sx, { sup: sc.sup, loads: [], g: 0, mats: sc.mats, pts: fpts.map(function (q) { return { t: 'f', at: q.at, v: 100e3 / 0.08, d: [0, 0, -7] }; }) });
  ok('solid: a face load along a vector on every face equals the end force on the named face', diff(sw.F, sv.F) < 1e-12, diff(sw.F, sv.F).toExponential(2));
})();

/* ---------- wind on picked faces, and supports on picked nodes, edges and faces ---------- */
(function () {
  function diff(a, b) { var m = 0, s = 0; for (var i = 0; i < a.length; i++) { m = Math.max(m, Math.abs(a[i] - b[i])); s = Math.max(s, Math.abs(b[i])); } return m / (s || 1); }
  var sx = X.build('beam', 1), sc = X.defaults(sx), SL = X.pickList(sx), BX = sx.model.X, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], i, p = 1000;
  for (i = 0; i < BX.length; i++) { lo[i % 3] = Math.min(lo[i % 3], BX[i]); hi[i % 3] = Math.max(hi[i % 3], BX[i]); }
  var Lx = hi[0] - lo[0], Wy = hi[1] - lo[1], Hz = hi[2] - lo[2];
  function all(wd) { return SL.faces.map(function (q, j) { return { t: 'f', at: [SL.fmid[3 * j], SL.fmid[3 * j + 1], SL.fmid[3 * j + 2]], v: p, d: 'w', wd: wd }; }); }
  function tot(pts) { return X.conditions(sx, { sup: {}, loads: [], g: 0, mats: sc.mats, pts: pts }).total; }
  var T = tot(all([1, 0, 0]));
  close('wind: on every face of the bar, along x it is p times the end area', T[0], p * Wy * Hz, 1e-9);
  ok('wind: ... and nothing across or up', Math.abs(T[1]) < 1e-6 && Math.abs(T[2]) < 1e-6, T.join());
  T = tot(all([1, 1, 0]));
  close('wind: along (1, 1, 0) the x part is p/sqrt2 times the end area', T[0], p * Wy * Hz / Math.SQRT2, 1e-9);
  close('wind: ... and the y part is p/sqrt2 times the side area', T[1], p * Lx * Hz / Math.SQRT2, 1e-9);
  T = tot(all([0, 0, -2]));
  close('wind: blowing down it pushes on the top face only, p times L W', -T[2], p * Lx * Wy, 1e-9);
  var j0 = -1; for (i = 0; i < SL.faces.length; i++) if (Math.abs(SL.fmid[3 * i + 2] - hi[2]) < 1e-9) { j0 = i; break; }
  var top = { t: 'f', at: [SL.fmid[3 * j0], SL.fmid[3 * j0 + 1], SL.fmid[3 * j0 + 2]], v: p, d: 'w', wd: [0, 0, 1] };
  ok('wind: a face that looks away from the wind takes none', X.windOn(sx, top, X.pickEnt(sx, top)).f === 0 && tot([top]).every(function (v) { return Math.abs(v) < 1e-12; }));
  ok('wind: only faces take wind', X.pickForce(sx, { t: 'n', at: [BX[0], BX[1], BX[2]], v: p, d: 'w', wd: [1, 0, 0] }, new Float64Array(BX.length)) === null);
  /* a shell takes the wind on the side that looks into it */
  var ex = X.build('plate', 1), cfg = X.defaults(ex), L = X.pickList(ex), a = 2;
  var wp = L.faces.map(function (e, j) { return { t: 'f', at: [L.fmid[3 * j], L.fmid[3 * j + 1], L.fmid[3 * j + 2]], v: p, d: 'w', wd: [1, 0, -1] }; });
  var PT = X.conditions(ex, { sup: cfg.sup, loads: [], g: 0, mats: cfg.mats, pts: wp }).total;
  close('wind: on the plate, along (1, 0, -1), it pushes down p a^2 / sqrt2', -PT[2], p * a * a / Math.SQRT2, 1e-9);
  ok('wind: ... at right angles to the plate only', Math.abs(PT[0]) < 1e-9 && Math.abs(PT[1]) < 1e-9);
  wp.forEach(function (q) { q.wd = [-1, 0, 1]; });
  close('wind: from the other side it pushes up the same', X.conditions(ex, { sup: cfg.sup, loads: [], g: 0, mats: cfg.mats, pts: wp }).total[2], p * a * a / Math.SQRT2, 1e-9);
  /* supports on picked edges: clamping the four edges one element edge at a time is the same as clamping the named edges */
  var P = ex.model.X, h = a / 2, ps = [];
  for (i = 0; i < L.edges.length; i += 2) {
    var u = L.edges[i], v = L.edges[i + 1], onx = Math.abs(Math.abs(P[3 * u]) - h) < 1e-9 && Math.abs(P[3 * u] - P[3 * v]) < 1e-9, ony = Math.abs(Math.abs(P[3 * u + 1]) - h) < 1e-9 && Math.abs(P[3 * u + 1] - P[3 * v + 1]) < 1e-9;
    if (onx || ony) ps.push({ t: 'e', at: [(P[3 * u] + P[3 * v]) / 2, (P[3 * u + 1] + P[3 * v + 1]) / 2, (P[3 * u + 2] + P[3 * v + 2]) / 2], k: 'fix' });
  }
  var named = { 'Left edge': 'fix', 'Right edge': 'fix', 'Front edge': 'fix', 'Back edge': 'fix' };
  var cA = X.conditions(ex, { sup: named, loads: cfg.loads, g: 0, mats: cfg.mats }), cB = X.conditions(ex, { sup: {}, loads: cfg.loads, g: 0, mats: cfg.mats, psup: ps });
  ok('supports: clamping each boundary element edge holds the same freedoms as the named clamped edges', ps.length > 0 && Array.prototype.every.call(cA.fix, function (f, k) { return f === cB.fix[k]; }), ps.length + ' edges');
  var rA = X.run(ex, { sup: named, loads: cfg.loads, g: 0, mats: cfg.mats }), rB = X.run(ex, { sup: {}, loads: cfg.loads, g: 0, mats: cfg.mats, psup: ps }), c0 = X.nearestNode(ex, [0, 0, 0]);
  close('supports: same centre deflection either way', rB.U[c0 * 6 + 2], rA.U[c0 * 6 + 2], 1e-9);
  ok('supports: no textbook check once supports are placed by hand', rB.checks.length === 0);
  var hz = X.conditions(ex, { sup: {}, loads: [], g: 0, mats: cfg.mats, psup: [{ t: 'n', at: [P[3 * c0], P[3 * c0 + 1], P[3 * c0 + 2]], k: 'z' }] }).fix;
  ok('supports: Hold Z on a node holds only its z', hz[c0 * 6 + 2] === 1 && hz[c0 * 6] === 0 && hz[c0 * 6 + 1] === 0 && hz[c0 * 6 + 3] === 0);
  var sf = X.conditions(sx, { sup: {}, loads: [], g: 0, mats: sc.mats, psup: [{ t: 'f', at: top.at, k: 'fix' }] }).fix, eq = X.pickEnt(sx, top).q;
  ok('supports: a fixed face on a solid holds the three movements of its four nodes', eq.every(function (n) { return sf[3 * n] && sf[3 * n + 1] && sf[3 * n + 2]; }));
})();

console.log('\n' + pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
