/* Checks of heat transfer and of temperatures as a load, through heat.js and models3s.js as the page uses them, against closed-form answers.
   The element tests against the textbooks are in core-rs/src/heat.rs (cargo test). Run: node test-heat.js */
'use strict';
var path = require('path');
var src = path.join(__dirname, '..', 'src');
global.FEMW = require(path.join(src, 'femcore.js')); global.FEMS = require(path.join(src, 'core3s.js')); global.FEMHeat = require(path.join(src, 'heat.js'));
var H = global.FEMHeat, X = require(path.join(src, 'models3s.js'));
var pass = 0, failn = 0;
function ok(name, cond, extra) { if (cond) pass++; else { failn++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); } }
function close(name, got, want, tol) { var e = Math.abs(got - want) / Math.max(1e-300, Math.abs(want)); ok(name, e <= (tol || 1e-9), 'got ' + got + ' want ' + want + ' rel ' + e.toExponential(2)); }

/* a bar of n bricks along x, 0.1 x 0.1 m across: heat flows along it only, so the answers are those of a wall */
function bar(n, L) {
  var P = [], conn = [], i, j, k;
  for (k = 0; k < 2; k++) for (j = 0; j < 2; j++) for (i = 0; i <= n; i++) P.push(i * L / n, j * 0.1, k * 0.1);
  function id(i, j, k) { return i + (n + 1) * (j + 2 * k); }
  for (i = 0; i < n; i++) conn.push(id(i, 0, 0), id(i + 1, 0, 0), id(i + 1, 1, 0), id(i, 1, 0), id(i, 0, 1), id(i + 1, 0, 1), id(i + 1, 1, 1), id(i, 1, 1));
  return { kind: 'solid', X: new Float64Array(P), conn: new Int32Array(conn), mat: [{ E: 210e9, nu: 0.3, rho: 7850 }], emat: null };
}
var n = 40, L = 1, m = bar(n, L), nn = m.X.length / 3, k = 45, rc = 7850 * 480, A = 0.01, i;
function side(x, T, hc) { for (var q = 0; q < nn; q++) if (Math.abs(m.X[3 * q] - x) < 1e-12) { hc.fix[q] = 1; hc.Td[q] = T; } return hc; }
function blank() { return { mats: [k, rc, 1, 0], fix: new Uint8Array(nn), Td: new Float64Array(nn), pn: new Uint32Array(0), pv: new Float64Array(0) }; }

/* ---------- 1. at rest ---------- */
(function () {
  var hc = side(L, 20, side(0, 100, blank())), r = H.steady(m, hc), worst = 0, q = 0;
  ok('wall between two held temperatures solves', r.ok && r.n === nn - 8, String(r.n));
  for (i = 0; i < nn; i++) worst = Math.max(worst, Math.abs(r.T[i] - (100 - 80 * m.X[3 * i] / L)));
  ok('and the temperature falls in a straight line', worst < 1e-9, 'worst ' + worst);
  for (i = 0; i < nn; i++) if (hc.fix[i] && hc.Td[i] === 100) q += r.R[i];
  close('the heat through it is k A (T1 - T2) / L', q, k * A * 80 / L, 1e-9);
  var fl = H.steady(m, hc).flux; close('and the flow in the material is k (T1 - T2) / L', fl[0], k * 80 / L, 1e-9);
  r = H.steady(m, blank());
  ok('nothing that sets the level: refused with a sentence', !r.ok && r.msg === H.MSG.nolevel, JSON.stringify(r).slice(0, 120));
  r = H.steady(m, side(0, 55, blank()));
  ok('held on one side only: that temperature everywhere', r.ok && Math.abs(r.T[n] - 55) < 1e-7 && Math.abs(r.T[n / 2] - 55) < 1e-7);
})();

/* ---------- 2. in time ---------- */
function exact(t) { var s = 0; for (var j = 0; j < 400; j++) { var b = (2 * j + 1) * Math.PI / 2; s += 4 / ((2 * j + 1) * Math.PI) * Math.sin(b) * Math.exp(-b * b * (k / rc) * t / (L * L)); } return 100 - 80 * s; }
(function () {
  var hc = side(0, 100, blank()), s = H.settle(m, hc), tau = 4 * L * L / (Math.PI * Math.PI * (k / rc));
  ok('the settling time of a wall heated on one side is 4 L^2 / (pi^2 a)', s.ok && Math.abs(s.tau / tau - 1) < 0.03, s.tau + ' vs ' + tau);
  var pl = H.plan(m, hc, { tau: s.tau, level: s.level });
  ok('the plan: five settling times in 200 steps, at most 101 states kept', pl.ok && pl.steps === 200 && Math.abs(pl.len - 5 * s.tau) < 1e-9 * pl.len && pl.frames <= 101 && pl.every === 2 && pl.n === nn - 4, JSON.stringify(pl));
  var p2 = H.plan(m, hc, { tau: s.tau, level: s.level, len: 1000, steps: 50 });
  ok('a length and a step count that were asked for are kept', p2.ok && p2.len === 1000 && p2.steps === 50 && p2.dt === 20 && p2.every === 1 && p2.frames === 51, JSON.stringify(p2));
  var worst = { 1: 0, 0.5: 0 };
  [1, 0.5].forEach(function (th) {
    var run = H.run(m, hc, { T0: 20, tau: s.tau, level: s.level, probes: [n], theta: th, steps: 400 });
    ok('the run starts (rule ' + th + ')', run.ok && run.steps === 400 && run.P[0][0] === 20 && run.lo[0] === 20 && run.hi[0] === 100);
    while (!run.done) run.go(64);
    for (var q = 40; q <= 400; q += 20) worst[th] = Math.max(worst[th], Math.abs(run.P[0][q] - exact(q * run.dt)));
    var st = run.state(), f = run.frame(st.frames - 1);
    ok('its last kept state is the end of the run', st.step === 400 && Math.abs(f[n] - run.P[0][400]) < 1e-4 && Math.abs(st.T[n] - run.P[0][400]) < 1e-12);
    ok('highest and lowest stay between the start and the held temperature', run.lo[400] >= 20 - 1e-9 && run.hi[400] <= 100 + 1e-9 && run.lo[400] > 99);
    run.free();
  });
  ok('the far side follows the series solution within 0.3 of 80 degrees (backward Euler, first order)', worst[1] < 0.3, 'worst ' + worst[1]);
  ok('and within 0.02 with the trapezoidal rule', worst[0.5] < 0.02, 'worst ' + worst[0.5]);
  /* the same run as the second thread sends it, and as the page gathers it */
  var post = [], o = { T0: 20, tau: s.tau, level: s.level, probes: [n] }, end = H.stream(m, hc, o, function (msg) { post.push(msg); });
  var ref = H.run(m, hc, o); while (!ref.done) ref.go(50);
  ok('the stream opens with the plan and ends well', end.ok && !!post[0].begin && post[0].begin.steps === 200 && end.frames === 101, JSON.stringify(post[0]).slice(0, 200));
  var far = H.remote(H.plan(m, hc, { tau: s.tau, level: s.level }), [n]);
  post.forEach(function (msg) { far.feed(msg); }); far.end(end);
  var d = 0, fa = far.frame(57), fb = ref.frame(57); for (i = 0; i < nn; i++) d = Math.max(d, Math.abs(fa[i] - fb[i]));
  ok('the page side holds the same states', far.done && far.state().frames === 101 && d === 0 && far.lo.length === 201 && Math.abs(far.P[0][200] - ref.P[0][200]) < 1e-12 && Math.abs(far.hi[200] - ref.hi[200]) < 1e-12);
  ref.free(); far.free();
  /* nothing sets a level: there is no resting answer, but a run can still be planned from the time heat takes to spread */
  var free = H.plan(m, blank(), {});
  ok('with no level the plan says so and still gives a time scale', free.ok && free.level === false && free.tau > 0, JSON.stringify(free));
})();

/* ---------- 3. the examples, through the app layer ---------- */
X.LIST.forEach(function (e) {
  var ex = X.build(e.id, 0), cfg = X.defaults(ex), Hc = X.heatOf(ex, cfg), a = ex.regions[0].name, b = ex.regions[ex.regions.length - 1].name;
  ok(e.id + ': nothing set is told', X.heatBC(ex, cfg).none === true);
  Hc.bc[a] = { k: 'T', v: 100 }; Hc.bc[b] = { k: 'h', v: 25, ta: 10 };
  var r = X.heatRun(ex, cfg);
  /* heat has no beams, links or point masses yet: a model that carries them is turned away with a plain message */
  if (ex.noHeat) { ok(e.id + ': heat is turned away, since the cells are of all kinds', !r.ok && /wedges, pyramids/.test(r.msg || ''), r.msg); return; }
  if (ex.model.lines || ex.model.points) { ok(e.id + ': heat is turned away, since the model has beams and other parts', !r.ok && /beam|part/i.test(r.msg || ''), r.msg); return; }
  ok(e.id + ': heat at rest solves', r.ok && r.heat === true, r.msg);
  if (!r.ok) return;
  /* the coarse blade has long, narrow elements beside a steep fall of temperature: there the answer may dip under the fluid by about 1 % of the range (0.9 % measured) */
  var dip = e.id === 'blade' ? 0.015 : 0;
  ok(e.id + ': every temperature lies between the fluid and the held part', r.lo >= 10 - 1e-6 - dip * 90 && r.hi <= 100 + 1e-6 && r.hi === 100, r.lo + ' .. ' + r.hi);
  ok(e.id + ': heat comes in at the held part and leaves to the fluid', r.qin > 0 && r.qout < 1e-9 * r.qin + 1e-12 && Math.abs(r.film - r.qin) < 1e-9 * r.qin && r.nT === 1 && r.nH === 1, r.qin + ' ' + r.qout + ' ' + r.film);
  ok(e.id + ': the residual is small', r.residual < 1e-8, String(r.residual));
  /* heat flow in place of the held part: what goes in leaves to the fluid, so the fluid side warms by q / (h A) on average */
  Hc.bc[a] = { k: 'q', v: 500 };
  var r2 = X.heatRun(ex, cfg);
  ok(e.id + ': a heat flow against a fluid solves, warmer than the fluid', r2.ok && r2.lo >= 10 - 1e-6 - dip * (r2.hi - 10) && r2.hi > 10 + 1e-6 && r2.nQ === 1 && Math.abs(r2.film - 500) < 1e-9, r2.msg || (r2.lo + ' ' + r2.film));
  /* in time: ends near the resting answer */
  var pl = X.heatPlan(ex, cfg, {});
  ok(e.id + ': the run in time can be planned', pl.ok && pl.tau > 0 && pl.none === false, pl.msg);
  var run = X.heatTime(ex, cfg, { tau: pl.tau, level: pl.level, steps: 120, len: 8 * pl.tau });
  ok(e.id + ': and started', run.ok, run.msg);
  if (run.ok) {
    while (!run.done) run.go(40);
    ok(e.id + ': after eight settling times it is at the resting answer', Math.abs(run.hi[120] - r2.hi) < 0.01 * (r2.hi - 10) && Math.abs(run.lo[120] - r2.lo) < 0.01 * (r2.hi - 10), run.lo[120] + '..' + run.hi[120] + ' vs ' + r2.lo + '..' + r2.hi);
    ok(e.id + ': from the even start', run.lo[0] === 20 && run.hi[0] === 20 && run.lo[120] >= 10 - 1e-6 - dip * (r2.hi - 10));
    run.free();
  }
  /* as a load */
  Hc.bc[a] = { k: 'T', v: 100 };
  var base = X.run(ex, cfg);
  Hc.on = 1;
  var hot = X.run(ex, cfg);
  ok(e.id + ': Solve takes the temperatures as a load', base.ok && hot.ok && !base.th && !!hot.th && Math.abs(hot.th.lo - r.lo) < 1e-9 && hot.th.hi === 100 && !hot.th.even && !hot.th.given, hot.msg);
  var given = X.run(ex, cfg, { T: r.T });
  var d = 0, top = 0; for (i = 0; i < hot.U.length; i++) { d = Math.max(d, Math.abs(hot.U[i] - given.U[i])); top = Math.max(top, Math.abs(hot.U[i])); }
  ok(e.id + ': temperatures handed over give the same answer as temperatures solved', given.ok && given.th.given && d <= 1e-9 * top, d + ' of ' + top);
  Hc.on = 0;
  var cold = X.run(ex, cfg, { T: new Float64Array(r.T.length).fill(Hc.tref) });
  d = 0; top = 0; for (i = 0; i < base.U.length; i++) { d = Math.max(d, Math.abs(cold.U[i] - base.U[i])); top = Math.max(top, Math.abs(base.U[i])); }
  ok(e.id + ': at the stress-free temperature nothing is added', cold.ok && d <= 1e-9 * top, d + ' of ' + top);
});

/* ---------- 4. growth of a solid: the far end of the cantilever moves by alpha dT L (a little more: the built-in end cannot widen, which pushes material along the beam) ---------- */
(function () {
  var ex = X.build('beam', 1), cfg = X.defaults(ex), Hc = X.heatOf(ex, cfg), P = ex.model.X, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], c, q;
  for (q = 0; q < P.length; q++) { c = q % 3; if (P[q] < lo[c]) lo[c] = P[q]; if (P[q] > hi[c]) hi[c] = P[q]; }
  var ax = 0; for (c = 1; c < 3; c++) if (hi[c] - lo[c] > hi[ax] - lo[ax]) ax = c;
  var len = hi[ax] - lo[ax], base = X.run(ex, cfg);
  Hc.on = 1; Hc.t0 = 70;
  var hot = X.run(ex, cfg), sum = 0, cnt = 0;
  ok('an even temperature needs no heat solve', hot.ok && hot.th.even && hot.th.lo === 70 && hot.th.hi === 70);
  for (q = 0; q < P.length / 3; q++) if (Math.abs(P[3 * q + ax] - hi[ax]) < 1e-9) { sum += hot.U[3 * q + ax] - base.U[3 * q + ax]; cnt++; }
  close('warmed by 50 degrees, the free end moves alpha dT L', sum / cnt, Hc.al * 50 * len, 0.03);
  var dv = Math.abs(hot.maxVm - base.maxVm);
  ok('and the stress of the loads is still there', hot.maxVm > 0 && isFinite(dv));
  Hc.tref = 70;
  var same = X.run(ex, cfg); q = 0; for (c = 0; c < base.U.length; c++) q = Math.max(q, Math.abs(same.U[c] - base.U[c]));
  ok('no difference from the stress-free temperature, no thermal load', same.ok && q <= 1e-9 * base.maxU, String(q));
})();

/* ---------- a run on a solid picks its solver from the rounds its steps take ---------- */
(function () {
  function runOf(id, method) {
    var ex = X.build(id, 2), cfg = X.defaults(ex), Hc = X.heatOf(ex, cfg);
    Hc.bc[ex.regions[0].name] = { k: 'T', v: 100 }; Hc.bc[ex.regions[ex.regions.length - 1].name] = { k: 'h', v: 25, ta: 10 };
    var bc = X.heatBC(ex, cfg); ex.model.mat = cfg.mats;
    var pl = H.plan(ex.model, bc.hc, {}), r = H.run(ex.model, bc.hc, { T0: 20, tau: pl.tau, level: pl.level, method: method }), first = r.solver;
    while (!r.done) r.go(50);
    var st = r.state(), out = { first: first, solver: r.solver, T: Float64Array.from(st.T), its: st.iterations / r.steps, bytes: r.bytes };
    r.free(); return out;
  }
  var a = runOf('hole'), b = runOf('hole', 'cg'), c = runOf('hole', 'sparse'), worst = 0, w2 = 0, q;
  ok('the plate with a hole starts its run with conjugate gradients and moves to the factor', a.first === 'cg' && a.solver === 'sparse', a.first + ' ' + a.solver);
  ok('because its steps take many rounds', b.solver === 'cg' && b.its > 25, String(b.its));
  for (q = 0; q < a.T.length; q++) { worst = Math.max(worst, Math.abs(a.T[q] - b.T[q])); w2 = Math.max(w2, Math.abs(a.T[q] - c.T[q])); }
  ok('and ends on the same temperatures as either solver alone', worst < 1e-5 && w2 < 1e-5, worst + ' ' + w2);
  ok('with the memory of the factor told', a.bytes === c.bytes && a.bytes > b.bytes, a.bytes + ' ' + c.bytes + ' ' + b.bytes);
  var d = runOf('beam');
  ok('the solid beam, a few rounds a step, keeps conjugate gradients', d.solver === 'cg' && d.its < 25, d.solver + ' ' + d.its);
})();

console.log(pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
