// Checks the ML Floater example without a screen: the floater itself beside the one it is made from, the rules that are exact and not learned (draft, push, the three
// equal parts, the balance of a rigid body), and the trained model against the solver, on floaters it has never seen and at the ends of its ranges. usage: node test-mlfloater.js
'use strict';
const { app, draw, compare } = require('../ml/floater-check.js'), D = require('../ml/floater-data.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const A = app(), { X, ML } = A, DRAWN = [15, 300, 12.5, 0.032, 0.028, 0.020, 200e9];
const floater = (p, lv, set) => { const f = D.floater(X, p || DRAWN, lv === undefined ? 2 : lv); if (set) set(f.cfg); return f; }, solve = (f) => X.run(f.ex, f.cfg), U = (f) => { const q = ML.ask(f.ex, f.cfg); if (!q.ok) throw new Error(q.why.join('; ')); return ML.predict(f.ex, q); };
const push = (v, t) => ({ r: 'Centre column', k: 'f', v, d: [Math.cos(t), Math.sin(t), 0] }), far = (a, b) => { let v = 0, m = 0; for (let i = 0; i < a.length; i++) if (i % 6 < 3) { v = Math.max(v, Math.abs(a[i] - b[i])); m = Math.max(m, Math.abs(b[i])); } return v / m; };

/* ---------- the floater ---------- */
{ // as drawn it is the 3D floater w/ internal
  for (const lv of [1, 2]) { const a = floater(null, lv), b = X.build('inside', lv), r = solve(a), s = X.run(b, Object.assign(X.defaults(b), { g: 1, loads: [] })); ok(Math.abs(r.maxU / s.maxU - 1) < 1e-9 && Math.abs(r.maxVm / s.maxVm - 1) < 1e-9 && a.ex.model.X.length === b.model.X.length, 'as drawn it answers as the 3D floater w/ internal does', [r.maxU, s.maxU, r.maxVm, s.maxVm].join());
  ok(Math.abs(X.barTop(a.ex, r) / X.barTop(b, s) - 1) < 1e-9 && X.barTop(a.ex, r) > r.maxVm, 'its stiffeners too', X.barTop(a.ex, r)); ok(r.load && Math.abs(r.load[2] - r.react[2] * -1) < 1e-3 * 1e7, 'the loads and the springs are in balance', r.load[2] + ' ' + r.react[2]); }
  const a = floater(), r = solve(a); ok(X.LIST.find((q) => q.id === 'mlfloater').level === 2, 'it opens on Fine');
  // whatever the values: the same nodes in the same order, and more steel where there is more of it
  const n9 = floater([9, 300, 12.5, 0.032, 0.028, 0.020, 200e9]), n21 = floater([21, 300, 12.5, 0.032, 0.028, 0.020, 200e9]), bars = (f) => f.ex.model.bars.bar.length - 1; ok([n9, n21].every((f) => f.ex.model.X.length === a.ex.model.X.length && f.ex.model.conn.every((v, i) => v === a.ex.model.conn[i])), 'the mesh keeps its lines whatever the number of stiffeners');
  ok(bars(n9) < bars(a) && bars(a) < bars(n21), 'the picture has as many stiffeners as asked', [bars(n9), bars(a), bars(n21)].join()); const u9 = solve(n9).maxU, u21 = solve(n21).maxU; ok(u9 > r.maxU && r.maxU > u21, 'fewer stiffeners let it bend more', [u9, r.maxU, u21].join());
}
{ // the inside is the drawing's, part for part, and stays whole whatever the values: only what the user sets changes
  const I = require('../src/inside3s.js'), FM = require('../src/inmesh3s.js'), near = I.of({ n: 15, hw: 0.3 + 1e-9, D: 12.5 + 1e-9 }), F0 = I.features(), F1 = near.features(), numbers = (g) => { const o = [], w = (v) => { if (typeof v === 'number') o.push(v); else if (v && typeof v === 'object') Object.keys(v).sort().forEach((k) => w(v[k])); }; w(g); return o; }, same = (a, b) => { const x = numbers(a), y = numbers(b); return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 1e-6); };
  ok(near !== I && F0.length === 853 && F1.length === 853 && F0.every((f, i) => f.role === F1[i].role && f.member === F1[i].member && f.section === F1[i].section && f.thickness === F1[i].thickness && same(f.geometry, F1[i].geometry)), 'at the values of the drawing its inside is the drawing\'s: 853 parts, each in its place');
  for (const lv of [0, 1, 2]) { const a = FM.build(lv), b = FM.build(lv, near), steel = (m) => m.lines.reduce((s, l) => s + l.sec.A * Math.hypot(...[0, 1, 2].map((k) => m.X[3 * l.a + k] - m.X[3 * l.b + k])), 0); ok(a.lines.length === b.lines.length && a.conn.every((v, i) => v === b.conn[i]) && a.X.every((v, i) => Math.abs(v - b.X[i]) < 1e-8) && a.lines.every((l, i) => l.a === b.lines[i].a && l.b === b.lines[i].b && l.role === b.lines[i].role) && Math.abs(steel(a) / steel(b) - 1) < 1e-6, 'and so is its mesh, level ' + lv, [a.lines.length, steel(a) / steel(b) - 1].join()); }
  const kinds = (f) => f.filter((q) => q.section !== 'stiff_T').map((q) => q.member + q.role + q.section + q.thickness).sort().join(), bars = (f, r) => f.filter((q) => q.section === 'stiff_T' && q.role === r).length;
  for (let n = 9; n <= 21; n++) { const f = I.of({ n, hw: 0.25, D: 14 }).features(); ok(kinds(f) === kinds(F0) && bars(f, 'long_stiff_top') === 3 * n && bars(f, 'long_stiff_bottom') === 3 * n && bars(f, 'bhd_stiff') === 3 * n, n + ' stiffeners: every plate, frame, bulkhead, face plate and strut is still there', [f.length, bars(f, 'long_stiff_top')].join()); }
}
{ const q = X.build('mlfloater', 0, { n: 11.6, hw: 250, D: 'x' }).opt; ok(q.n === 12 && q.hw === 250 && q.D === 12.5, 'a count is a whole number, and a value that cannot be is left at its start', JSON.stringify(q)); }

/* ---------- the rules that are not learned ---------- */
{
  const p = [12, 260, 13.4, 0.04, 0.024, 0.017, 110e9], at = (d) => floater(p, 2, (c) => { c.draft = d; }), s = [9, 20, 31].map((d) => solve(at(d)).U), line = s[0].map((v, i) => v + (s[2][i] - v) / 2); ok(far(line, s[1]) < 1e-9, 'solver: the answer is a straight line in the draft', far(line, s[1]));
  const m = [9, 20, 31].map((d) => U(at(d))), lin = m[0].map((v, i) => v + (m[2][i] - v) / 2); ok(far(lin, m[1]) < 1e-9, 'model: the same', far(lin, m[1]));
  const base = floater(p), one = floater(p, 2, (c) => { c.loads = [push(4e5, 0.7)]; }), two = floater(p, 2, (c) => { c.loads = [push(8e5, 0.7)]; }), [u0, u1, u2] = [base, one, two].map(U); ok(far(u2.map((v, i) => v - u1[i]), u1.map((v, i) => v - u0[i])) < 1e-9, 'model: twice the push is twice the answer');
  // a push turned by 120 degrees is the same answer turned
  const t = D.thirds(floater().ex.model.X), g = (a) => U(floater(p, 2, (c) => { c.g = 0; c.loads = [push(1e6, a)]; })), a = g(0.3), b = g(0.3 + 2 * Math.PI / 3), C = -0.5, S = Math.sqrt(3) / 2, home = []; for (let i = 0; i < t.nn; i++) { (home[t.of[i]] = home[t.of[i]] || [])[t.turn[i]] = i; } let off = 0, top = 0;
  home.forEach((h) => { if (h.length < 3) return; for (let k = 0; k < 3; k++) { const i = 6 * h[k], j = 6 * h[(k + 1) % 3]; off = Math.max(off, Math.abs(C * a[i] - S * a[i + 1] - b[j]), Math.abs(S * a[i] + C * a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2])); top = Math.max(top, Math.hypot(a[i], a[i + 1])); } }); ok(off < 1e-9 * top && t.list.length === ML.model(2).third, 'model: a push turned by 120 degrees gives the same answer, turned', off / top);
  // loads and springs are in balance after a prediction as after a solve
  const f = floater(p, 2, (c) => { c.loads = [push(2e6, 1.1)]; c.draft = 14; }), u = U(f), sum = [0, 0, 0]; f.ex.model.points.forEach((q) => { if (q.k) for (let d = 0; d < 3; d++) sum[d] -= q.k[d] * u[6 * q.n + d]; }); ok(Math.abs(sum[0] / (2e6 * Math.cos(1.1)) + 1) < 1e-6 && Math.abs(sum[1] / (2e6 * Math.sin(1.1)) + 1) < 1e-6 && Math.abs(sum[2]) < 1, 'model: the mooring holds just the push', sum.join());
}

/* ---------- the model against the solver ---------- */
for (const lv of [1, 2]) {
const M = ML.model(lv), on = ['', 'Normal: ', 'Fine: '][lv];
ok(M.errors && M.errors.floaters >= 300 && M.errors.movement[1] < 0.5 && M.errors.movement[2] < 1.5 && M.errors.stress[1] < 1.5 && M.errors.stress[2] < 4 && M.errors.bars[1] < 3 && M.errors.spot.length === 3, on + 'the file says how good the model is', JSON.stringify(M.errors));
ok(M.learned.solved - M.learned.floaters >= 100 && M.S.length === 101 && M.T.length === 26 && M.W[0].rows === 20 && M.b.length === 3 && M.W[3].cols === 215, on + 'the file holds the network that the Reference tells of', JSON.stringify(M.learned));
{
  const e = []; for (let i = 0; i < 40; i++) e.push(compare(A, draw(X, i, 91, lv))); const at = (k, p) => e.map((q) => q[k]).sort((a, b) => a - b)[Math.min(e.length - 1, Math.floor(p * e.length))];
  ok(at(0, 0.5) < 0.2 && at(0, 1) < 1.5 && at(1, 0.5) < 0.5 && at(1, 1) < 4 && at(2, 0.5) < 1 && at(2, 1) < 6 && at(3, 1) < 4, on + '40 floaters of another draw, all values at once', [0, 1, 2, 3].map((k) => at(k, 0.5).toFixed(2) + ' ' + at(k, 1).toFixed(2)).join(' | '));
}
{ // the ends of the ranges, all at once: 16 of the 256 corners, those of an orthogonal array
  const R = D.RANGE, K = ['n', 'hw', 'D', 't1', 't2', 't3', 'E'], worst = [0, 0, 0, 0], where = [];
  for (let i = 0; i < 16; i++) { const b = [i & 1, i >> 1 & 1, i >> 2 & 1, i >> 3 & 1], s = [b[0], b[1], b[2], b[3], b[0] ^ b[1] ^ b[2], b[1] ^ b[2] ^ b[3], b[0] ^ b[2] ^ b[3], b[0] ^ b[1] ^ b[3]], f = floater(K.map((k, j) => (k === 'n' ? D.N : R[k])[s[j]]), lv, (c) => { c.draft = [7.5, 34.5][s[7]]; }), e = compare(A, f); for (let k = 0; k < 4; k++) if (e[k] > worst[k]) { worst[k] = e[k]; where[k] = s.join(''); } }
  ok(worst[0] < 2 && worst[1] < 4 && worst[2] < 8 && worst[3] < 2, on + 'at the ends of all the ranges', worst.map((v, k) => v.toFixed(2) + ' at ' + where[k]).join(' | '));
}
}

/* ---------- outside what it has learned it says so ---------- */
{
  const why = (set, lv) => { const f = floater(null, lv, set), q = ML.ask(f.ex, f.cfg); return q.ok ? '' : q.why.join('; '); }, mats = (k, v) => (c) => c.mats.forEach((m) => { m[k] = v; if (k === 'rho' && m.rho0 !== undefined) m.rho0 = v; });
  ok(why() === '' && why((c) => { c.draft = 7.5; }) === '' && why((c) => { c.draft = 34.5; }) === '' && why(mats('E', 70e9)) === '' && why(mats('E', 220e9)) === '', 'the ends of the range are in it');
  ok(/learned on the Fine and the Normal mesh, and this is the Coarse/.test(why(null, 0)) && why(null, 1) === '', 'a mesh without a model, and Normal, which has its own', why(null, 0) + why(null, 1)); ok(/ratio is 0\.25.*learned 0\.3 only/.test(why(mats('nu', 0.25))), 'another Poisson\'s ratio', why(mats('nu', 0.25))); ok(/density is 8000/.test(why(mats('rho', 8000))), 'another density', why(mats('rho', 8000)));
  ok(/E is 60 GPa.*70 to 220 GPa/.test(why(mats('E', 60e9))), 'too soft', why(mats('E', 60e9))); ok(/more than one elastic modulus/.test(why((c) => { c.mats[1].E = 210e9; })), 'two materials'); ok(/pontoon plates are 50 mm.*18 to 45 mm/.test(why((c) => { c.mats[1].t = 0.05; })), 'too thick', why((c) => { c.mats[1].t = 0.05; }));
  ok(/held/.test(why((c) => { c.sup['Centre column'] = 'fix'; })), 'held at a part', why((c) => { c.sup['Centre column'] = 'fix'; })); ok(/not level/.test(why((c) => { c.loads = [{ r: 'Centre column', k: 'f', v: 1e5, d: [0, 0, -1] }]; })), 'a push that is not level'); ok(/no load/.test(why((c) => { c.g = 0; })), 'no load'); ok(/single node/.test(why((c) => { c.pts = [{ t: 'n', at: [0, 0, 0], v: 1, d: [0, 0, -1] }]; })), 'a load of its own'); ok(/temperatures/.test(why((c) => { c.heat = { on: 1, bc: {} }; })), 'heat');
}
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
