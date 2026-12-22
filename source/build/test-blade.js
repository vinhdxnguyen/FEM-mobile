// Checks the turbine blade example: the NACA outline, the mesh at its three levels, its loads, its answers and its place on the page.
'use strict';
const path = require('path');
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
const B = X.BLADE;

// ---------- 1. the NACA four-digit outline ----------
{
  let tmax = 0, tat = 0, cmax = 0, cat = 0;
  for (let i = 0; i <= 2000; i++) {
    const x = i / 2000, u = X.naca4(0.04, 0.4, 0.18, x, true), l = X.naca4(0.04, 0.4, 0.18, x, false), s = X.naca4(0, 0, 0.18, x, true);
    if (2 * s[1] > tmax) { tmax = 2 * s[1]; tat = x; }
    if ((u[1] + l[1]) / 2 > cmax) { cmax = (u[1] + l[1]) / 2; cat = x; }
  }
  near(tmax, 0.18, 2e-3, 'NACA 0018 is 18 % thick'); ok(Math.abs(tat - 0.30) < 0.01, 'thickest at 30 % of the chord', tat);
  near(cmax, 0.04, 2e-3, 'NACA 4418 has 4 % camber'); ok(Math.abs(cat - 0.40) < 0.01, 'most camber at 40 % of the chord', cat);
  const n0 = X.naca4(0.04, 0.4, 0.18, 0, true), t1 = X.naca4(0.04, 0.4, 0.18, 1, true), t2 = X.naca4(0.04, 0.4, 0.18, 1, false);
  ok(Math.hypot(n0[0], n0[1]) < 1e-12, 'the nose is one point');
  ok(Math.hypot(t1[0] - 1, t1[1]) < 1e-9 && Math.hypot(t2[0] - 1, t2[1]) < 1e-9, 'the tail closes', JSON.stringify([t1, t2]));
  const s = X.naca4(0, 0, 0.12, 0.5, true), q = X.naca4(0, 0, 0.12, 0.5, false);
  near(s[1], 0.05294, 2e-3, 'NACA 0012 half thickness at mid-chord is the published 5.294 %, less the little that closing the tail takes'); ok(s[0] === 0.5 && q[1] === -s[1], 'a section with no camber is the same above and below');
}

// ---------- 2. the mesh at the three levels ----------
const want = [[6, 16, 2], [12, 40, 3], [16, 56, 4]];
[0, 1, 2].forEach((lv) => {
  const ex = X.build('blade', lv, { blade: 'plain' }), m = ex.model, nn = m.X.length / 3, ne = m.conn.length / 4, [n, nL, nw] = want[lv];
  ok(ex.kind === 'shell' && ne === (2 * n + nw) * nL, 'level ' + lv + ': ' + ne + ' elements, two skins and the web');
  ok(nn === (2 * n + nw - 1) * (nL + 1), 'level ' + lv + ': ' + nn + ' nodes, so nose, tail and web edges are shared', nn + ' want ' + (2 * n + nw - 1) * (nL + 1));
  // every element: positive area, and its four corners nearly in one plane compared with the wall
  let worst = 0, small = Infinity;
  for (let e = 0; e < ne; e++) {
    const c = [0, 1, 2, 3].map((k) => { const i = m.conn[4 * e + k]; return [m.X[3 * i], m.X[3 * i + 1], m.X[3 * i + 2]]; });
    const d1 = c[2].map((v, i) => v - c[0][i]), d2 = c[3].map((v, i) => v - c[1][i]);
    const nrm = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]], a = Math.hypot(...nrm);
    small = Math.min(small, a / 2);
    const off = Math.abs((c[1][0] - c[0][0]) * nrm[0] + (c[1][1] - c[0][1]) * nrm[1] + (c[1][2] - c[0][2]) * nrm[2]) / a;   // how far corner 2 sits off the plane through the diagonals
    worst = Math.max(worst, off);
  }
  ok(small > 1e-4, 'level ' + lv + ': every element has a real size', small);
  ok(worst < 0.012, 'level ' + lv + ': the twist bends no element out of its plane by more than the wall is thick', (worst * 1000).toFixed(2) + ' mm');
  const names = ex.regions.map((r) => r.name + ':' + r.type).join('|');
  ok(names === 'Root:edge|Tip:edge|Upper skin:face|Lower skin:face', 'level ' + lv + ': root, tip and two skins to tap', names);
  const root = ex.regions[0], tip = ex.regions[1];
  ok(root.nodes.length === 2 * n + nw - 1 && tip.nodes.length === 2 * n + nw - 1, 'level ' + lv + ': the web is held with the root and loaded with the tip');
  ok(root.nodes.every((i) => Math.abs(m.X[3 * i]) < 1e-9) && tip.nodes.every((i) => Math.abs(m.X[3 * i] - B.L) < 1e-9), 'level ' + lv + ': root at 0 and tip at the full span');
});

// ---------- 3. size, loads and answers ----------
{
  const ex = X.build('blade', 1, { blade: 'plain' }), m = ex.model, cfg = X.defaults(ex);
  let ymin = Infinity, ymax = -Infinity, ytmin = Infinity, ytmax = -Infinity;
  for (let i = 0; i < m.X.length / 3; i++) {
    if (Math.abs(m.X[3 * i]) < 1e-9) { ymin = Math.min(ymin, Math.hypot(m.X[3 * i + 1], m.X[3 * i + 2]) * Math.sign(m.X[3 * i + 1])); ymax = Math.max(ymax, Math.hypot(m.X[3 * i + 1], m.X[3 * i + 2]) * Math.sign(m.X[3 * i + 1])); }
    if (Math.abs(m.X[3 * i] - B.L) < 1e-9) { ytmin = Math.min(ytmin, m.X[3 * i + 1]); ytmax = Math.max(ytmax, m.X[3 * i + 1]); }
  }
  ok(Math.abs(ytmax - ytmin - B.c1) < 1e-6, 'the tip chord is 0.8 m and lies flat', ytmax - ytmin);
  ok(ymax - ymin > 2.3 && ymax - ymin < 2.45, 'the root chord is about 2.4 m, turned by the twist', ymax - ymin);
  let res = X.run(ex, cfg);
  ok(res.ok && res.checks.length === 1 && res.checks[0].label === 'Drop of the tip' && Math.abs(res.checks[0].diff) < 0.02, 'the tip drop is within 2 % of beam theory', res.checks.map((c) => c.diff));
  near(res.load[2], -2000, 1e-9, 'the starting load is 2 kN down at the tip');
  // twice the force, twice the drop; half the stiffness, twice the drop
  cfg.loads[0].v = 4000; const r2 = X.run(ex, cfg); near(r2.checks[0].fe, 2 * res.checks[0].fe, 1e-6, 'twice the force gives twice the drop');
  cfg.loads[0].v = 2000; cfg.mats[0].E /= 2; cfg.mats[1].E /= 2; const r3 = X.run(ex, cfg);
  near(r3.checks[0].fe, 2 * res.checks[0].fe, 1e-6, 'half the stiffness gives twice the drop'); near(r3.checks[0].ref, 2 * res.checks[0].ref, 1e-9, 'and beam theory follows');
  // pressure on the lower skin pushes the blade up; own weight is the weight of the walls
  const c2 = X.defaults(ex); c2.loads[0].v = 0; c2.loads[1].v = 1000; const rp = X.run(ex, c2);
  ok(rp.ok && rp.load[2] > 0 && rp.checks.length === 0, 'pressure under the blade lifts it, and claims no textbook value', rp.load);
  const proj = B.L * (B.c0 + B.c1) / 2;
  ok(rp.load[2] > 0.9 * 1000 * proj && rp.load[2] < 1.02 * 1000 * proj, 'the lift is about the pressure times the plan area', rp.load[2] + ' against ' + 1000 * proj);
  const c3 = X.defaults(ex); c3.loads[0].v = 0; c3.g = 1; const rg = X.run(ex, c3);
  let area = [0, 0];
  ex.blocks.forEach((b) => { for (let i = 0; i < b.ne; i++) area[b.mat] += F.shellK(F.elemX(m, b.e0 + i, 4), 1, 0, 1, 0).area; });
  near(-rg.load[2], 9.81 * 1900 * 0.012 * (area[0] + area[1]), 1e-9, 'own weight is the weight of the skin and the web');
  ok(rg.checks.length === 0, 'own weight claims no textbook value');
  // free at the root: nothing holds it
  const c4 = X.defaults(ex); delete c4.sup.Root; ok(X.run(ex, c4).ok === false, 'with the root free, it is not solved');
  // modes: the first is the blade flapping, and a stiffer wall rings higher
  const bc = X.conditions(ex, X.defaults(ex)), md = F.modes(m, bc.fix, 6);
  ok(md.ok && md.modes.length === 6 && md.modes[0].f > 0.5 && md.modes[0].f < 1.5 && md.modes.every((q, i) => i === 0 || q.f >= md.modes[i - 1].f), 'six modes in rising order, the first near 0.9 Hz', md.ok && md.modes.map((q) => q.f.toFixed(2)).join(' '));
}

// ---------- 4. on the page ----------
(async () => {
  const toast = (t) => t.text('toastText');
  let t = H.open({ hash: '#blade', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { blade: { blade: 'plain' } } }) } }); await t.wait(20);
  ok(t.errors.length === 0 && t.S().id === 'blade' && t.ui().on, 'the link ending in #blade opens the blade', t.errors);
  ok(Array.from(t.doc.querySelectorAll('#menu [data-exo]')).some((b) => b.textContent === 'Turbine blade'), 'the menu lists Turbine blade');
  t.click('#toolsS [data-ms="support"]'); t.frame();
  ok(t.api().labels().some((q) => q.r.name === 'Root'), 'Support offers the root');
  t.click('#toolsS [data-ms="load"]'); t.frame();
  const ln = t.api().labels().map((q) => q.r.name).sort().join('|');
  ok(ln === 'Lower skin|Tip|Upper skin', 'Load offers the tip and the two skins', ln);
  ok(t.api().solve() === true && t.ui().result && t.ui().result.checks.length === 1, 'Solve gives a result with its check');
  t.click('#bSDetails');
  ok(/Drop of the tip/.test(t.text('detSBody')) && /beam theory/i.test(t.text('detSBody')), 'Details compare the tip drop with beam theory', t.text('detSBody').slice(0, 400));
  t.click('#detailsS [data-xs]');
  const n1 = t.ex().model.conn.length / 4;
  t.api().level(0); const n0 = t.ex().model.conn.length / 4; t.api().level(2); const n2 = t.ex().model.conn.length / 4;
  ok(n0 === 224 && n1 === 1080 && n2 === 2016, 'coarse, normal and fine meshes: 224, 1080 and 2016 elements', [n0, n1, n2].join(' '));
  ok(t.api().solve() === true && Math.abs(t.ui().result.checks[0].diff) < 0.02, 'the fine mesh solves on the page');
  ok(t.errors.length === 0, 'no errors on the page', t.errors);
  t.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
