// Checks the solvers of the WebAssembly core against each other: profile (the default for small models),
// sparse direct, conjugate gradients with block Jacobi, conjugate gradients with a single-precision sparse factor ('mixed'),
// and conjugate gradients with multigrid for solids. Also the memory limit, cancelling through the progress hook,
// and vibration modes with the sparse factor.
var path = require('path'), fs = require('fs');
var src = fs.existsSync(path.join(__dirname, '..', 'src', 'core3s.js')) ? path.join(__dirname, '..', 'src') : path.join(__dirname, 'src');
var F = require(path.join(src, 'core3s.js')), W = require(path.join(src, 'femcore.js'));
var pass = 0, failn = 0;
function ok(name, cond, extra) { if (cond) pass++; else failn++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); }
var steel = { E: 210e9, nu: 0.3, t: 0.01, rho: 7850 };

function plate(n) {   // 2 m square plate, edges clamped, pressure on the inside nodes
  var X = [], conn = [], id = function (i, j) { return j * (n + 1) + i; }, i, j;
  for (j = 0; j <= n; j++) for (i = 0; i <= n; i++) X.push(2 * i / n, 2 * j / n, 0);
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) conn.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
  var nn = X.length / 3, fix = new Uint8Array(nn * 6), f = new Float64Array(nn * 6);
  for (var q = 0; q < nn; q++) { var x = X[3 * q], y = X[3 * q + 1]; if (x === 0 || y === 0 || x === 2 || Math.abs(y - 2) < 1e-12 || Math.abs(x - 2) < 1e-12) fix.fill(1, 6 * q, 6 * q + 6); else f[6 * q + 2] = -100; }
  return { m: { kind: 'shell', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 4), mat: [steel] }, fix: fix, f: f };
}
function bar(nx, ny, nz) {   // solid bar 4 x 0.5 x 0.5 m, clamped at x = 0, end load down
  var X = [], conn = [], id = function (i, j, k) { return (k * (ny + 1) + j) * (nx + 1) + i; }, i, j, k;
  for (k = 0; k <= nz; k++) for (j = 0; j <= ny; j++) for (i = 0; i <= nx; i++) X.push(4 * i / nx, 0.5 * j / ny, 0.5 * k / nz);
  for (k = 0; k < nz; k++) for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) conn.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
  var nn = X.length / 3, fix = new Uint8Array(nn * 3), f = new Float64Array(nn * 3);
  for (var q = 0; q < nn; q++) { if (X[3 * q] === 0) fix.fill(1, 3 * q, 3 * q + 3); if (Math.abs(X[3 * q] - 4) < 1e-12) f[3 * q + 2] = -1e3; }
  return { m: { kind: 'solid', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 8), mat: [steel] }, fix: fix, f: f };
}
function diff(a, b) { var d = 0, s = 0; for (var i = 0; i < a.length; i++) { d = Math.max(d, Math.abs(a[i] - b[i])); s = Math.max(s, Math.abs(a[i])); } return d / s; }

[['plate 16 x 16', plate(16)], ['solid bar 16 x 4 x 4', bar(16, 4, 4)]].forEach(function (c) {
  var name = c[0], m = c[1], ref = F.solve(m.m, m.fix, m.f, { method: 'profile' });
  ok(name + ': profile solves', ref.ok && ref.solver === 'profile', ref.error);
  ['sparse', 'cg', 'mixed'].concat(m.m.kind === 'solid' ? ['multigrid'] : []).forEach(function (meth) {
    var r = F.solve(m.m, m.fix, m.f, { method: meth });
    var d = r.ok ? diff(ref.U, r.U) : 1;
    ok(name + ': ' + meth + ' agrees with profile', r.ok && r.solver === meth && d < 1e-8, 'rel ' + d.toExponential(1) + (r.iterations ? ', ' + r.iterations + ' iterations' : ''));
    ok(name + ': ' + meth + ' reactions agree', r.ok && diff(ref.R, r.R) < 1e-7);
  });
  var mx = F.solve(m.m, m.fix, m.f, { method: 'mixed' });
  ok(name + ': the single-precision factor needs only a few steps', mx.ok && mx.iterations <= 10, mx.iterations + ' steps');
  var big = F.solve(m.m, m.fix, m.f, { method: 'sparse', mem: 1000 });
  ok(name + ': refused when the memory allowed is too small', !big.ok && big.error === 'toobig');
});

/* the automatic choice for larger models: shells take the mixed solver, solids multigrid */
(function () {
  var p = plate(60), s = bar(40, 10, 10);
  var rp = F.solve(p.m, p.fix, p.f), rs = F.solve(s.m, s.fix, s.f);
  ok('big plate goes to the mixed solver', rp.ok && rp.solver === 'mixed', rp.solver + ', ' + rp.n + ' unknowns');
  ok('big solid goes to multigrid', rs.ok && rs.solver === 'multigrid', rs.solver + ', ' + rs.n + ' unknowns, ' + rs.iterations + ' iterations');
  var rs2 = F.solve(s.m, s.fix, s.f, { method: 'cg' });
  ok('big solid: multigrid and block Jacobi agree, multigrid in far fewer steps', rs2.ok && diff(rs2.U, rs.U) < 1e-8 && rs.iterations * 5 < rs2.iterations, rs.iterations + ' against ' + rs2.iterations + ' iterations');
  /* both hold half of the matrix; multigrid adds its smaller copies of the model and what carries values between them */
  ok('big solid: the levels of multigrid cost less memory than the matrix itself', rs.bytes < 2 * rs2.bytes, (rs.bytes / 1e6).toFixed(1) + ' MB against ' + (rs2.bytes / 1e6).toFixed(1) + ' MB');
  ok('their residuals are small', rp.residual < 1e-8 && rs.residual < 1e-8, rp.residual.toExponential(1) + ', ' + rs.residual.toExponential(1));
  var rp2 = F.solve(p.m, p.fix, p.f, { method: 'sparse' });
  ok('big plate: mixed and sparse agree', rp2.ok && diff(rp2.U, rp.U) < 1e-8);
  var rp3 = F.solve(p.m, p.fix, p.f, { method: 'profile', cap: Infinity });
  ok('big plate: the sparse factor and matrix take less memory than the profile', rp3.ok && rp2.bytes < rp3.bytes && rp.bytes < rp2.bytes,
    'mixed ' + (rp.bytes / 1e6).toFixed(0) + ' MB, sparse ' + (rp2.bytes / 1e6).toFixed(0) + ' MB, profile ' + (rp3.bytes / 1e6).toFixed(0) + ' MB');
})();

/* multigrid for solids: where it takes over from the profile solver, thin plates made of flat bricks, and too little memory for its levels */
(function () {
  var small = bar(24, 6, 6), mid = bar(44, 9, 9);   // below and above the size where solids change solver, both within reach of the profile solver
  var a = F.solve(small.m, small.fix, small.f), b = F.solve(mid.m, mid.fix, mid.f), b1 = F.solve(mid.m, mid.fix, mid.f, { method: 'profile' });
  ok('a small solid stays with a direct solver', a.ok && (a.solver === 'profile' || a.solver === 'sparse'), a.solver + ', ' + a.n + ' unknowns');
  ok('a medium solid goes to multigrid and agrees with the profile solver', b.ok && b.solver === 'multigrid' && b1.ok && diff(b.U, b1.U) < 1e-8 && diff(b.R, b1.R) < 1e-8,
    b.solver + ', ' + b.n + ' unknowns, rel ' + (b1.ok ? diff(b.U, b1.U).toExponential(1) : '') + ', ' + (b.bytes / 1e6).toFixed(1) + ' MB against ' + (b1.bytes / 1e6).toFixed(1) + ' MB');
  var p = plate(4);
  var sh = F.solve(p.m, p.fix, p.f, { method: 'multigrid' });
  ok('asked for a shell model, multigrid gives way to the automatic choice', sh.ok && sh.solver === 'profile', sh.solver);
  // a plate 3 x 3 x 0.03 m of flat bricks (5 : 5 : 1), three through the thickness, held along one edge, load on the far edge
  var n = 30, X = [], conn = [], id = function (i, j, k) { return (k * (n + 1) + j) * (n + 1) + i; }, i, j, k;
  for (k = 0; k <= 3; k++) for (j = 0; j <= n; j++) for (i = 0; i <= n; i++) X.push(3 * i / n, 3 * j / n, 0.02 * k);
  for (k = 0; k < 3; k++) for (j = 0; j < n; j++) for (i = 0; i < n; i++) conn.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
  var nn = X.length / 3, fix = new Uint8Array(nn * 3), f = new Float64Array(nn * 3);
  for (var q = 0; q < nn; q++) { if (X[3 * q] === 0) fix.fill(1, 3 * q, 3 * q + 3); if (Math.abs(X[3 * q] - 3) < 1e-12) f[3 * q + 2] = -10; }
  var slab = { kind: 'solid', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 8), mat: [steel] };
  var m5 = F.solve(slab, fix, f, { method: 'multigrid' }), m2 = F.solve(slab, fix, f, { method: 'sparse' });
  ok('thin plate of flat bricks: multigrid agrees with the sparse solver', m5.ok && m2.ok && diff(m5.U, m2.U) < 1e-6, m5.ok && m2.ok ? 'rel ' + diff(m5.U, m2.U).toExponential(1) + ', residual ' + m5.residual.toExponential(1) : m5.error);
  ok('thin plate of flat bricks: multigrid settles in a few hundred steps at most, on a fraction of the memory', m5.ok && m5.iterations < 400 && m5.bytes * 3 < m2.bytes,
    m5.iterations + ' iterations, ' + (m5.bytes / 1e6).toFixed(1) + ' MB against ' + (m2.bytes / 1e6).toFixed(1) + ' MB');
  var tight = F.solve(mid.m, mid.fix, mid.f, { method: 'multigrid', mem: b.bytes * 0.8 });
  ok('with too little memory for its levels, multigrid carries on with sweeps alone', tight.ok && tight.solver === 'multigrid' && tight.iterations > b.iterations && diff(tight.U, b1.U) < 1e-8, tight.ok ? tight.iterations + ' against ' + b.iterations + ' iterations' : tight.error);
  var none = F.solve(mid.m, mid.fix, mid.f, { method: 'multigrid', mem: 1000 });
  ok('and is refused when not even the matrix fits', !none.ok && none.error === 'toobig', none.error);
  var calls = 0;
  W.onProgress = function () { calls++; return false; };
  var st = F.solve(mid.m, mid.fix, mid.f, { method: 'multigrid' });
  W.onProgress = null;
  ok('a multigrid solve can be stopped from the progress hook', !st.ok && st.error === 'stopped' && calls > 0, st.error);
})();

/* cancelling through the progress hook */
(function () {
  var s = bar(32, 6, 6), calls = 0;
  W.onProgress = function () { calls++; return false; };
  var r = F.solve(s.m, s.fix, s.f, { method: 'cg' });
  W.onProgress = null;
  ok('a solve can be stopped from the progress hook', !r.ok && r.error === 'stopped' && calls > 0, r.error);
  var r2 = F.solve(s.m, s.fix, s.f, { method: 'cg' });
  ok('and the next solve runs normally', r2.ok);
})();

/* vibration modes: profile and sparse factor give the same frequencies */
(function () {
  var p = plate(12), a = F.modes(p.m, p.fix, 6, { method: 'profile' }), b = F.modes(p.m, p.fix, 6, { method: 'sparse' });
  var okk = a.ok && b.ok, d = 0;
  if (okk) for (var i = 0; i < 6; i++) d = Math.max(d, Math.abs(a.modes[i].f - b.modes[i].f) / a.modes[i].f);
  ok('modes: profile and sparse factor agree', okk && d < 1e-8, okk ? 'rel ' + d.toExponential(1) : (a.error || b.error));
})();

/* a temperature load on a solid large enough for multigrid: the same displacements as the profile solver */
(function () {
  global.FEMW = W; global.FEMS = F; var H = require(path.join(src, 'heat.js'));
  var b = bar(44, 9, 9), nn = b.m.X.length / 3, T = new Float64Array(nn), Fv = new Float64Array(b.f.length);
  for (var q = 0; q < nn; q++) T[q] = 20 + 60 * b.m.X[3 * q] / 4 + 30 * b.m.X[3 * q + 2];   // warmer along the bar and towards the top
  var th = H.load(b.m, { t0: 20, alpha: Float64Array.from([1.2e-5]), T: T }, Fv);
  var a = F.solve(b.m, b.fix, Fv), p = F.solve(b.m, b.fix, Fv, { method: 'profile' });
  ok('a solid heated unevenly: multigrid gives the profile solver\'s displacements', th.ok && a.ok && a.solver === 'multigrid' && p.ok && diff(a.U, p.U) < 1e-8 && diff(a.R, p.R) < 1e-8,
    a.ok && p.ok ? a.solver + ', ' + a.n + ' unknowns, ' + a.iterations + ' iterations, rel ' + diff(a.U, p.U).toExponential(1) : (a.error || p.error));
})();

console.log('\n' + pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
