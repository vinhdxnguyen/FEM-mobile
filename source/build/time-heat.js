/* Times heat at rest, heat in time and the temperature load on plates and blocks of medium size, with the WebAssembly core in Node.
   Run: node time-heat.js [sparse|cg]   (the solver is picked by the core when none is named) */
'use strict';
var path = require('path'), src = path.join(__dirname, '..', 'src');
global.FEMW = require(path.join(src, 'femcore.js')); global.FEMS = require(path.join(src, 'core3s.js'));
var H = require(path.join(src, 'heat.js')), FS = global.FEMS, W = global.FEMW, METHOD = process.argv[2] || '';
var steel = { E: 210e9, nu: 0.3, t: 0.01, rho: 7850 }, K = 45, RC = 7850 * 480, AL = 12e-6;
function now() { return Number(process.hrtime.bigint()) / 1e6; }
function plate(n) {
  var X = [], conn = [], i, j; function id(i, j) { return j * (n + 1) + i; }
  for (j = 0; j <= n; j++) for (i = 0; i <= n; i++) X.push(2 * i / n, 2 * j / n, 0);
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) conn.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
  var nn = X.length / 3, fix = new Uint8Array(nn * 6), hf = new Uint8Array(nn), Td = new Float64Array(nn), pv = [];
  for (i = 0; i < nn; i++) { var x = X[3 * i], y = X[3 * i + 1]; if (x === 0 || y === 0 || Math.abs(y - 2) < 1e-12 || Math.abs(x - 2) < 1e-12) fix.fill(1, 6 * i, 6 * i + 6); if (x === 0 && y <= 0.5) { hf[i] = 1; Td[i] = 100; } }   // a quarter of one edge is held hot
  var pn = [];
  for (i = 0; i < conn.length / 4; i++) if (X[3 * conn[4 * i]] >= 1.5) { pn.push(conn[4 * i], conn[4 * i + 1], conn[4 * i + 2], conn[4 * i + 3]); pv.push(4, 25, 25 * 20, 0); }   // the far quarter of one face passes heat to air at 20 degrees
  return { name: 'Square plate, ' + n + ' × ' + n + ' shells', m: { kind: 'shell', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 4), mat: [steel] }, fix: fix, nd: 6,
    hc: { mats: [K, RC, steel.t, 0], fix: hf, Td: Td, pn: Uint32Array.from(pn), pv: Float64Array.from(pv) } };
}
function cube(n) {
  var X = [], conn = [], i, j, k, pn = [], pv = []; function id(i, j, k) { return (k * (n + 1) + j) * (n + 1) + i; }
  for (k = 0; k <= n; k++) for (j = 0; j <= n; j++) for (i = 0; i <= n; i++) X.push(i / n, j / n, k / n);
  for (k = 0; k < n; k++) for (j = 0; j < n; j++) for (i = 0; i < n; i++) conn.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
  var nn = X.length / 3, fix = new Uint8Array(nn * 3), hf = new Uint8Array(nn), Td = new Float64Array(nn);
  for (i = 0; i < nn; i++) if (X[3 * i + 2] === 0) { fix.fill(1, 3 * i, 3 * i + 3); if (X[3 * i] <= 0.3 && X[3 * i + 1] <= 0.3) { hf[i] = 1; Td[i] = 100; } }   // a patch of the base is held hot
  for (j = 0; j < n; j++) for (i = Math.floor(n / 2); i < n; i++) { pn.push(id(i, j, n), id(i + 1, j, n), id(i + 1, j + 1, n), id(i, j + 1, n)); pv.push(4, 25, 25 * 20, 0); }   // half the far face passes heat to air
  return { name: 'Solid block, ' + n + ' × ' + n + ' × ' + n + ' bricks', m: { kind: 'solid', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: new Uint8Array(conn.length / 8), mat: [steel] }, fix: fix, nd: 3,
    hc: { mats: [K, RC, 1, 0], fix: hf, Td: Td, pn: Uint32Array.from(pn), pv: Float64Array.from(pv) } };
}
var cases = [plate(96), plate(150), cube(20), cube(30)];
if (process.argv[3] === 'more') cases.push(plate(250), cube(40));
console.log('| Model | Temperatures | At rest | Run in time: setting up | each step | Memory of the heat solve | Temperature load | Stress unknowns |');
console.log('|---|---|---|---|---|---|---|---|');
cases.forEach(function (c) {
  var o = METHOD ? { method: METHOD } : {}, t0 = now(), r = H.steady(c.m, c.hc, o), tS = now() - t0;
  if (!r.ok) { console.log(c.name + ': ' + r.msg); return; }
  var pl = H.plan(c.m, c.hc, {});
  t0 = now(); var run = H.run(c.m, c.hc, { T0: 20, tau: pl.tau, level: pl.level, steps: 200, method: METHOD || undefined }), tSet = now() - t0;
  t0 = now(); while (!run.done) run.go(10); var tRun = now() - t0, st = run.state(), its = st.iterations, rb = st.bytes, sol = run.solver; run.free();
  var dT = new Float64Array(r.T.length), i; for (i = 0; i < dT.length; i++) dT[i] = r.T[i] - 20;
  t0 = now(); var th = H.thermal(c.m, [AL], dT), tTh = now() - t0;
  var nmech = 0; for (i = 0; i < c.fix.length; i++) if (!c.fix[i]) nmech++;
  function s(ms) { return ms < 995 ? (ms < 10 ? ms.toFixed(1) : ms.toFixed(0)) + ' ms' : (ms / 1000).toFixed(1) + ' s'; }
  console.log('| ' + c.name + ' | ' + r.n.toLocaleString('en') + ' | ' + s(tS) + ' (' + r.solver + (r.iterations ? ', ' + r.iterations + ' rounds' : '') + ') | ' + s(tSet) + ' | ' + s(tRun / 200) + ' (' + sol + (sol === 'cg' ? ', ' + (its / 200).toFixed(0) + ' rounds' : '') + ') | ' +
    (Math.max(r.bytes, rb) / 1e6).toFixed(1) + ' MB | ' + s(tTh) + ' | ' + nmech.toLocaleString('en') + ' |');
  if (!th.F || th.F.length !== c.fix.length) console.log('  (the temperature load has the wrong size)');
});
console.log('core memory at the end: ' + (W.x.memory.buffer.byteLength / 1e6).toFixed(0) + ' MB');
