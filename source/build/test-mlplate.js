// Checks the ML Plate example without a screen: the plate itself against Navier's series and the square plate, the rules that take load, size and stiffness out,
// and the trained model against the solver, on plates it has never seen, however they are turned or mirrored, on every mesh. usage: node test-mlplate.js
'use strict';
const fs = require('fs'), path = require('path'), { app, draw, compare, random } = require('../ml/plate-check.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const { X, ML } = app(), F = global.FEMS, M = ML.model(), E = ['Left edge', 'Right edge', 'Front edge', 'Back edge'];
const plate = (o, lv, ed, set) => { const ex = X.build('mlplate', lv, o), cfg = X.defaults(ex); (ed || '').split('').forEach((c, i) => { cfg.sup[E[i]] = c === 'f' ? 'fix' : 'ss'; }); if (set) set(cfg); return { ex, cfg }; };
const U = (p) => ML.predict(p.ex, ML.ask(p.ex, p.cfg)), solve = (p) => X.run(p.ex, p.cfg), top = (a, k) => { let m = 0; for (let i = k; i < a.length; i += 6) m = Math.max(m, Math.abs(a[i])); return m; };

/* ---------- the plate ---------- */
for (const lv of [0, 1, 2]) {
  const p = plate(null, lv), r = solve(p); ok(r.ok && r.checks.length === 2 && Math.abs(r.checks[0].diff) < [0.01, 0.003, 0.002][lv] && Math.abs(r.checks[1].diff) < [0.05, 0.02, 0.01][lv], 'level ' + lv + ': against Navier\'s series', r.checks.map((c) => c.diff.toFixed(4)).join());
  ok(Math.abs(r.load[2] + 50e3 * 0.9 * 0.6) < 1e-6 && Math.abs(r.react[2] - 27e3) < 1e-3, 'the load is the pressure times its rectangle, and the supports carry it', r.load[2] + ' ' + r.react[2]);
}
{ // with the load over the whole of a 2 x 2 plate it is the square plate, on the mesh they share
  const a = plate({ a: 2, b: 2, x: 0, y: 0, lx: 2, ly: 2 }, 0, '', (c) => { c.loads[0].v = 10e3; }), sq = X.build('plate', 1), cs = X.defaults(sq), r = solve(a), s = X.run(sq, cs);
  ok(Math.abs(r.maxU / s.maxU - 1) < 1e-9 && Math.abs(r.maxVm / s.maxVm - 1) < 1e-9 && Math.abs(r.checks[0].ref / s.checks[0].ref - 1) < 1e-4, 'a square plate under an even load is the Square plate example', r.maxU / s.maxU - 1);
  // a rectangle that does not follow the mesh: moment of the nodal forces about both axes, and halves that add up to the whole
  const o = { a: 3, b: 2, x: 0.37, y: -0.41, lx: 0.83, ly: 0.29 }, one = plate(o, 1), c = X.conditions(one.ex, one.cfg), P = one.ex.model.X; let mx = 0, my = 0, f = 0; for (let i = 0; i < P.length / 3; i++) { f += c.F[6 * i + 2]; mx += c.F[6 * i + 2] * P[3 * i]; my += c.F[6 * i + 2] * P[3 * i + 1]; }
  ok(Math.abs(f + 50e3 * 0.83 * 0.29) < 1e-7 && Math.abs(mx / f - 0.37) < 1e-12 && Math.abs(my / f + 0.41) < 1e-12, 'the nodal forces have the size and the place of the pressure', [f, mx / f, my / f].join());
  const h1 = plate(Object.assign({}, o, { x: 0.37 - 0.2075, lx: 0.415 }), 1), h2 = plate(Object.assign({}, o, { x: 0.37 + 0.2075, lx: 0.415 }), 1), A = X.conditions(h1.ex, h1.cfg).F, B = X.conditions(h2.ex, h2.cfg).F; let far = 0; c.F.forEach((v, i) => { far = Math.max(far, Math.abs(v - A[i] - B[i])); }); ok(far < 1e-9, 'two halves of the load add up to the whole', far);
  const u1 = U(h1), u2 = U(h2), u = U(one); far = 0; u.forEach((v, i) => { far = Math.max(far, Math.abs(v - u1[i] - u2[i])); }); ok(far < 1e-9 * top(u, 2) + 1e-12, 'and so do the predictions: the model is linear in the load, as the plate is', far / top(u, 2));
}
{ const o = X.build('mlplate', 0, { a: 2, b: 1, x: 5, y: -3, lx: 0.5, ly: 7 }).opt; ok(o.x === 0.75 && o.y === 0 && o.ly === 1 && o.lx === 0.5, 'a load that hangs over the edge is brought back on the plate', JSON.stringify(o)); }
{ const o = X.build('mlplate', 0, { a: 'x', b: -1, lx: 0, ly: null }).opt; ok(o.a === 3 && o.b === 2 && o.lx === 0.9 && o.ly === 0.6, 'numbers that cannot be are left at their start', JSON.stringify(o)); }

/* ---------- the rules that are not learned ---------- */
{
  const o = { a: 3, b: 2, x: 0.5, y: 0.3, lx: 0.9, ly: 0.6 }, base = plate(o, 1, 'fssf'), r0 = solve(base), D = (m) => m.E * m.t ** 3 / 12 / (1 - m.nu ** 2), m0 = base.cfg.mats[0];
  const big = plate({ a: 15, b: 10, x: 2.5, y: 1.5, lx: 4.5, ly: 3 }, 1, 'fssf', (c) => { c.mats[0].t = 0.1; c.mats[0].E = 70e9; c.loads[0].v = 9e3; }), r1 = solve(big), k = (9e3 * 25 / (50e3)) * 25 / D(big.cfg.mats[0]) * D(m0);
  ok(Math.abs(r1.maxU / r0.maxU / k - 1) < 1e-8, 'solver: w D / (P b^2) stays when the size, the load and E change', r1.maxU / r0.maxU / k - 1);
  const nu = plate(o, 1, 'fssf', (c) => { c.mats[0].nu = 0.1; c.mats[0].t = 0.02 * Math.sqrt(0.9 / 0.7); }), r2 = solve(nu); ok(Math.abs(r2.maxU * D(nu.cfg.mats[0]) / (r0.maxU * D(m0)) - 1) < 2e-4, 'solver: and when Poisson\'s ratio changes at the same tau', r2.maxU * D(nu.cfg.mats[0]) / (r0.maxU * D(m0)) - 1);
  const u0 = U(base), ub = U(big); ok(Math.abs(top(ub, 2) / top(u0, 2) / k - 1) < 1e-10, 'model: the same', top(ub, 2) / top(u0, 2) / k - 1);
}

/* ---------- the model against the solver ---------- */
ok(M.errors && M.errors.plates >= 1000 && M.errors.movement[0] < 0.2 && M.errors.movement[1] < 1 && M.errors.stress[0] < 0.6 && M.errors.stress[1] < 3, 'the file says how good the model is', JSON.stringify(M.errors));
{
  const e = []; for (let i = 0; i < 160; i++) e.push(compare(X, ML, draw(X, M.range, random(424243 + i * 7919), 1)));
  const at = (k, p) => e.map((q) => q[k]).sort((a, b) => a - b)[Math.min(e.length - 1, Math.floor(p * e.length))];
  ok(at(0, 0.5) < 0.2 && at(0, 0.95) < 1.2 && at(1, 0.5) < 0.8 && at(1, 0.95) < 4 && at(2, 0.95) < 2.5, '160 plates of another draw', [at(0, 0.5), at(0, 0.95), at(0, 1), at(1, 0.5), at(1, 0.95), at(1, 1), at(2, 0.95)].map((v) => v.toFixed(2)).join());
}
{ // every way to hold the four edges, lying and standing, on each mesh; and mirrored and turned plates give mirrored and turned answers
  let worst = 0, sides = 0; const o = { a: 2.6, b: 1.7, x: 0.4, y: -0.25, lx: 0.8, ly: 0.7 }, t = { a: 1.7, b: 2.6, x: -0.25, y: 0.4, lx: 0.7, ly: 0.8 };
  for (let k = 0; k < 16; k++) {
    const ed = [0, 1, 2, 3].map((i) => (k >> i & 1 ? 'f' : 's')).join(''), a = plate(o, 1, ed), r = solve(a), u = U(a), n = 33, nd = (e) => e.ex.blocks[0].nodes; let far = 0; for (let i = 2; i < u.length; i += 6) far = Math.max(far, Math.abs(u[i] - r.U[i])); worst = Math.max(worst, far / r.maxU);
    const b = plate(t, 1, ed[2] + ed[3] + ed[0] + ed[1]), v = U(b), c = plate(Object.assign({}, o, { x: -0.4 }), 1, ed[1] + ed[0] + ed[2] + ed[3]), w = U(c), rb = solve(b);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = 6 * nd(a)[j * n + i], q = 6 * nd(b)[i * n + j], s = 6 * nd(c)[j * n + n - 1 - i];
      sides = Math.max(sides, Math.abs(u[p + 2] - v[q + 2]) / r.maxU, Math.abs(u[p + 3] + v[q + 4]) / top(u, 3), Math.abs(u[p + 4] + v[q + 3]) / top(u, 4));   // x and y change places: a turn about one becomes minus a turn about the other
      if ((ed[0] === ed[1])) continue;   // held alike on both sides, the two may be worked out from different ends
      sides = Math.max(sides, Math.abs(u[p + 2] - w[s + 2]) / r.maxU, Math.abs(u[p + 4] + w[s + 4]) / top(u, 4));
    }
    let f2 = 0; for (let i = 2; i < v.length; i += 6) f2 = Math.max(f2, Math.abs(v[i] - rb.U[i])); worst = Math.max(worst, f2 / rb.maxU);
  }
  ok(worst < 0.015, 'all 16 ways to hold the edges, lying and standing: nowhere further off', (100 * worst).toFixed(2) + ' %'); ok(sides < 1e-10, 'turned and mirrored plates give turned and mirrored answers', sides);
  for (const lv of [0, 2]) { const p = plate(o, lv, 'fsfs'), r = solve(p), u = U(p); let far = 0; for (let i = 2; i < u.length; i += 6) far = Math.max(far, Math.abs(u[i] - r.U[i])); const m = ML.result(p.ex, p.cfg, u); ok(far / r.maxU < 0.015 && Math.abs(m.maxVm / r.maxVm - 1) < [0.12, 0.05][lv / 2], 'on the ' + ['Coarse', '', 'Fine'][lv] + ' mesh too', (far / r.maxU).toFixed(4) + ' ' + (m.maxVm / r.maxVm - 1).toFixed(4)); }
}
{ const p = plate({ a: 2.6, b: 1.7, x: 0.4, y: -0.25, lx: 0.8, ly: 0.7 }, 1, 'fsfs'), r = solve(p), m = ML.result(p.ex, p.cfg, U(p)), d = ML.less(p.ex, p.cfg, m, r); let far = 0; m.vm.forEach((v, i) => { far = Math.max(far, Math.abs(Math.abs(v - r.vm[i]) - d.vm[i])); });
  ok(d.maxU < 0.015 * r.maxU && far < 1 && d.maxVm > 0 && d.maxVm < 0.2 * r.maxVm, 'the difference is that of the two', d.maxU / r.maxU + ' ' + far); }

/* ---------- outside what it has learned it says so ---------- */
{
  const why = (o, ed, set) => { const p = plate(o, 0, ed, set), q = ML.ask(p.ex, p.cfg); return q.ok ? '' : q.why.join('; '); };
  ok(why(null) === '' && why({ a: 6, b: 2, lx: 0.6, ly: 0.2, x: 0, y: 0 }) === '' && why({ a: 2, b: 6, lx: 0.2, ly: 0.6, x: 0, y: 0 }) === '', 'the ends of the range are in it');
  ok(/long side is 3\.5 times.*up to 3 times/.test(why({ a: 7, b: 2, lx: 2, ly: 1 })), 'too long', why({ a: 7, b: 2, lx: 2, ly: 1 }));
  ok(/300 mm thick.*up to 200 mm/.test(why(null, '', (c) => { c.mats[0].t = 0.3; })), 'too thick', why(null, '', (c) => { c.mats[0].t = 0.3; }));
  ok(/5 % of the plate.*10 % and more/.test(why({ a: 2, b: 2, lx: 0.1, ly: 1 })), 'a load on too small a part');
  ok(/left edge is free/.test(why(null, '', (c) => { delete c.sup['Left edge']; })), 'a free edge');
  ok(/beside the pressure/.test(why(null, '', (c) => { c.g = 1; })) && /beside the pressure/.test(why(null, '', (c) => { c.pts = [{ t: 'n', at: [0, 0, 0], v: 1, d: [0, 0, -1] }]; })) && /beside the pressure/.test(why(null, '', (c) => { c.heat = { on: 1, bc: {} }; })), 'another load');
  ok(/support beside/.test(why(null, '', (c) => { c.psup = [{ t: 'n', at: [0, 0, 0], k: 'z' }]; })), 'another support'); ok(/no pressure/.test(why(null, '', (c) => { c.loads = []; })), 'no load');
}
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
