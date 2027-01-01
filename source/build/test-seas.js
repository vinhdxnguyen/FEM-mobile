// Checks the reinforced inside (instrong3s.js) and the seas (waves3s.js) of the 3D floater w/ internal: the parts and the steel, that no node hangs loose, that every
// load is in balance with itself, that still water carries what the floater weighs, and the largest stresses against those worked out beforehand.
// Run: node test-seas.js
'use strict';
const S = '../src/'; global.FEMW = require(S + 'femcore.js'); global.FEMS = require(S + 'core3s.js'); global.FEM3 = require(S + 'core3d.js'); global.FEMHeat = require(S + 'heat.js');
const X = require(S + 'models3s.js'), F = global.FEMS, FM = require(S + 'inmesh3s.js'), ST = require(S + 'instrong3s.js'), W = require(S + 'waves3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const near = (a, b, r) => Math.abs(a - b) <= r * Math.abs(b), top = (ex, r) => X.barTop(ex, r) / 1e6, size = (m) => [m.X.length / 3, m.conn.length / 4, m.lines.length].join();
// ---------- the inside ----------
{ const a = FM.build(2), was = JSON.stringify([size(a), a.ties, a.lines.slice(0, 50)]), b = ST.apply(a), P = (i) => [b.X[3 * i], b.X[3 * i + 1], b.X[3 * i + 2]];
  ok(JSON.stringify([size(a), a.ties, a.lines.slice(0, 50)]) === was, 'the drawing is left as it is');
  ok(size(b) === '23885,25977,23549', 'nodes, plates and bars', size(b));
  const used = new Uint8Array(b.X.length / 3); b.conn.forEach((n) => { used[n] = 1; }); let loose = 0; b.lines.forEach((l) => { used[l.a] |= 2; used[l.b] |= 2; }); for (const u of used) if (!u) loose++; ok(loose === 0, 'no node stands alone', loose);
  let thin = Infinity, flatT = 0; const seen = new Set(); let twice = 0;
  for (let e = 0; e < b.conn.length / 4; e++) { const n = [0, 1, 2, 3].map((j) => b.conn[4 * e + j]).filter((v, j, q) => q.indexOf(v) === j), k = n.slice().sort((x, y) => x - y).join(); if (seen.has(k)) twice++; seen.add(k); const p = n.map(P); for (let j = 0; j < n.length; j++) { const q = p[(j + 1) % n.length]; thin = Math.min(thin, Math.hypot(p[j][0] - q[0], p[j][1] - q[1], p[j][2] - q[2])); } if (n.length < 3) flatT++; }
  ok(twice === 0 && flatT === 0 && thin > 0.05, 'no plate twice and none folded to a line', [twice, flatT, thin].join());
  ok(b.lines.every((l) => l.kind !== 'beam' || (l.a !== l.b && (!l.up || Math.abs(Math.hypot(...l.up) - 1) < 1e-9))), 'every bar has a length and a way up');
  const out = (m) => { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.X.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.X[i]); hi[i % 3] = Math.max(hi[i % 3], m.X[i]); } return lo.concat(hi).map((v) => v.toFixed(6)).join(); }; ok(out(a) === out(b), 'the outside is as large as it was'); }
// ---------- the seas ----------
const nn = (ex) => ex.model.X.length / 3;
for (const [design, steel] of [['drawn', 3920.9], ['strong', 4891.8]]) {
  const own = X.build('inside', 2, { design }); ok(near(own.dry / 1e3, steel, 1e-4), design + ': its steel', own.dry / 1e3);
  const c0 = X.defaults(own); c0.g = 1; c0.loads = []; const r0 = X.run(own, c0), want = design === 'drawn' ? [813.5, 175.4] : [116.7, 125.6]; ok(near(top(own, r0), want[0], 1e-3) && near(r0.maxVm / 1e6, want[1], 1e-3), design + ': under its own weight', top(own, r0) + ' ' + r0.maxVm / 1e6);
  for (const sea of ['rated', 'strong', 'storm', 'regular']) {
    const ex = X.build('inside', 2, { design, load: sea }), cfg = X.defaults(ex), name = design + ' ' + sea, q = W.CASES[name]; ex.sync(cfg); ex.model.mat = cfg.mats;
    const n6 = 6 * nn(ex), still = new Float64Array(n6), drive = new Float64Array(n6); F.weight(ex.model, [0, 0, -9.81], still); ex.afloat(still, cfg); ex.drive(drive, cfg);
    const a = W.sum(ex.model.X, still), b = W.sum(ex.model.X, drive), arm = 50;
    ok(a.slice(0, 3).every((v) => Math.abs(v) < 1e3) && a.slice(3).every((v) => Math.abs(v) < arm * 1e4), name + ': still water, weight, ballast and chains are in balance', a.map((v) => v.toFixed(0)).join());
    ok(b.slice(0, 2).every((v) => Math.abs(v) < 4e5) && Math.abs(b[2]) < 1e3 && b.slice(3, 5).every((v) => Math.abs(v) < arm * 1e4), name + ': and so is what the sea adds, but for the pull the springs of the mooring take', b.map((v) => v.toFixed(0)).join());
    const r = X.run(ex, cfg); ok(r.ok && near(top(ex, r), q.stiff, 0.011) && near(r.maxVm / 1e6, q.plate, 0.003), name + ': the largest stresses', r.ok ? [top(ex, r), q.stiff, r.maxVm / 1e6, q.plate].join(' ') : r.error);
  }
}
// ---------- a coarser mesh, and another steel ----------
{ const ex = X.build('inside', 1, { load: 'rated' }), cfg = X.defaults(ex), r = X.run(ex, cfg); ok(r.ok && top(ex, r) > 1500 && /coarser/.test(ex.text), 'a sea on Normal says that it is coarser', top(ex, r));
  cfg.mats.forEach((m) => { m.E *= 0.5; }); const r2 = X.run(ex, cfg); ok(near(top(ex, r2), top(ex, r), 0.05) && r2.maxU > r.maxU * 1.001, 'half the stiffness: other movements, about the same stresses', top(ex, r2)); }
ok(X.build('inside', 0, { design: 'strong' }).level === 2 && X.build('inside', 0, { design: 'strong', walls: 'cells' }).opt.walls === 'plates' && X.build('inside', 0, { walls: 'cells' }).kind === 'solid', 'Reinforced is there on Fine and as shells alone');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
