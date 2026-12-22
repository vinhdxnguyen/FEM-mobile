// Checks the insides of the wind turbine (inwind3s.js): the layers of the blades and what a stack of layers does, the hub and the tower in cells, the
// blade, the rotor and the tower by themselves against beam theory and against the published turbine, and every choice of parts in the whole turbine.
// The page side is in test-ui-inwind.js, the plain parts in test-blade.js, test-rotor.js, test-tower.js and test-turbine.js.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), W = require('../src/inwind3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }

// ---------- 1. a stack of layers ----------
{
  const G = 210e9 / 2.6, steel = { E1: 210e9, E2: 210e9, G12: G, G13: G, G23: G, nu: 0.3, rho: 7850 }, t = 0.02, one = W.stack([[steel, t]], -t / 2, [0, 0, 0]), d = 210e9 / (1 - 0.09);
  near(one.v[0], d * t, 1e-12, 'one layer of steel stretches as a plate'); near(one.v[8], d * t * t * t / 12, 1e-12, 'and bends as one'); near(one.v[12], 5 / 6 * G * t, 1e-9, 'and shears over five sixths of its thickness');
  ok(Math.abs(one.v[4]) < 1e-6 * one.v[0] * t, 'about its middle, stretching does not bend it');
  const four = W.stack([[steel, t / 4], [steel, t / 4], [steel, t / 4], [steel, t / 4]], -t / 2, [3, 1, 0]);
  ok(four.v.every((v, i) => Math.abs(v - one.v[i]) < 1e-9 * (Math.abs(one.v[i]) + (i < 12 ? one.v[8] : 1))), 'four thin layers of one steel are the one plate');
  // a soft core between two thin skins: the shear goes through the core, nearly evenly, over the distance between the middles of the skins
  const core = { E1: 1e5, E2: 1e5, G12: 5e7, G13: 5e7, G23: 5e7, nu: 0.3, rho: 60 }, s = 0.002, c = 0.05, sw = W.stack([[steel, s], [core, c], [steel, s]], -(c + 2 * s) / 2, [2, 1, 0]);
  near(sw.v[12], 5e7 * (c + s) * (c + s) / c, 0.01, 'a sandwich shears in its core'); near(sw.v[8], d * s * (c + s) * (c + s) / 2, 0.01, 'and bends on its skins');
  // the stress of a layer from the force of the plate: 1 MN/m along the first way on the one plate
  near(one.rec[0], 1 / t, 1e-9, 'a pull is spread over the thickness'); near(one.rec[3], 6 / (t * t), 1e-9, 'a moment pulls the top, six over the thickness squared');
}

// ---------- 2. the sections of the blade against the published ones ----------
// stretching, bending flapwise and edgewise (N, N m2) and mass per metre at parts of the length, from the stiffness and inertia matrices of the turbine's data file
const PUB = [[0.1, 2.73e10, 5.04e10, 7.19e10, 1695], [0.2, 2.05e10, 2.11e10, 3.58e10, 669], [0.3, 2.14e10, 1.33e10, 2.78e10, 484], [0.4, 2.16e10, 8.54e9, 2.0e10, 434], [0.5, 1.99e10, 4.89e9, 1.41e10, 378], [0.6, 1.75e10, 2.65e9, 7.74e9, 307], [0.7, 1.41e10, 1.34e9, 2.82e9, 224], [0.8, 7.31e9, 4.57e8, 1.08e9, 129]];
{
  const ms = W.layerMats(), P = W.plies(ms);
  PUB.forEach((q) => { const s = W.section(q[0], P), c = (s.Iaa + s.Iss) / 2, h = Math.hypot((s.Iaa - s.Iss) / 2, s.Ias), at = ' at ' + q[0] * 100 + ' % of the length';
    near(s.EA, q[1], 0.12, 'stretching' + at); near(c - h, q[2], 0.11, 'bending flapwise' + at); near(c + h, q[3], 0.16, 'bending edgewise' + at); near(s.m, q[4], 0.1, 'mass' + at); });
  near(W.bladeMass(ms), 65.25e3, 0.05, 'the blade weighs within a twentieth of the published 65.25 t');
  const f = W.bladeModes(ms, 4, F); [0.519, 0.719, 1.57, 2.287].forEach((v, i) => near(f[i], v, 0.03, 'frequency ' + (i + 1) + ' of the blade as a beam against the same beam with the published stiffness and mass'));
  // twice as stiff a fibre in the caps and the frequencies rise; a layer twice as thick weighs twice as much
  const m2 = W.layerMats(); m2[1].t *= 2; const a = W.section(0.5, P), b = W.section(0.5, W.plies(m2)); ok(b.EA > 1.6 * a.EA && b.m > 1.2 * a.m, 'a cap typed twice as thick is stiffer and heavier');
  // an even beam against the textbook: 1.8751^2 and 4.6941^2 over 2 pi
  const even = W.beamModes(() => ({ Iaa: 2e9, Iss: 2e9, Ias: 0, m: 300 }), 50, 4, 0, F), base = Math.sqrt(2e9 / 300) / (2500 * 2 * Math.PI);
  near(even[0], 1.8751 * 1.8751 * base, 1e-3, 'the beam program gives the first frequency of an even beam'); near(even[2], 4.6941 * 4.6941 * base, 1e-3, 'and the second'); near(even[1], even[0], 1e-6, 'each both ways');
}

// ---------- 3. the cells of the hub and of the tower ----------
const FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
function solid(P, conn, tag) {   // every cell the right way round, and one closed skin: the cells share whole faces and leave no slit
  const n = conn.length / 8, once = new Map(); let least = Infinity;
  for (let e = 0; e < n; e++) {
    const p = (i) => [0, 1, 2].map((d) => P[3 * conn[8 * e + i] + d]), NB = [[1, 3, 4], [2, 0, 5], [3, 1, 6], [0, 2, 7], [7, 5, 0], [4, 6, 1], [5, 7, 2], [6, 4, 3]];
    for (let i = 0; i < 8; i++) { const o = p(i), u = NB[i].map((j) => p(j).map((v, d) => v - o[d])), l = u.map((v) => Math.hypot(...v)); least = Math.min(least, (u[0][0] * (u[1][1] * u[2][2] - u[1][2] * u[2][1]) - u[0][1] * (u[1][0] * u[2][2] - u[1][2] * u[2][0]) + u[0][2] * (u[1][0] * u[2][1] - u[1][1] * u[2][0])) / (l[0] * l[1] * l[2])); }
    FACES.forEach((f) => { const k = f.map((i) => conn[8 * e + i]).sort((a, b) => a - b).join(); once.set(k, once.has(k) ? null : f.map((i) => conn[8 * e + i])); });
  }
  const sides = new Map(); once.forEach((f) => { if (f) f.forEach((a, i) => { const b = f[(i + 1) % 4], k = Math.min(a, b) + '_' + Math.max(a, b); sides.set(k, (sides.get(k) || 0) + 1); }); });
  let slit = 0; sides.forEach((c) => { if (c % 2) slit++; });
  ok(least > 0.25, tag + 'no cell is turned over or flat', least); ok(slit === 0, tag + 'the cells fit face to face', slit + ' open sides');
}
[0, 1, 2].forEach((lv) => {
  const tag = 'level ' + lv + ', ', ex = X.build('rotor', lv), m = ex.model, sc = m.solids, v = [0, 0]; solid(m.X, sc.conn, tag + 'hub: ');
  for (let e = 0; e < sc.conn.length / 8; e++) v[sc.emat[e]] += W.cellVolume(m.X, sc.conn, e);
  const iron = v[0] * 7200 / 1e3, rings = v[1] * 7850 / 1e3; ok(iron > 140 && iron < 155 && rings > 29 && rings < 32, tag + 'the hub weighs 180 t with its bearings, under the published 190 t', iron.toFixed(1) + ' ' + rings.toFixed(1));
  let far = 0, bd = 0; for (const n of new Set(sc.conn)) far = Math.max(far, Math.hypot(m.X[3 * n], m.X[3 * n + 1], m.X[3 * n + 2])); near(far, Math.hypot(W.HUB.R, W.HUB.arm[2]), 1e-6, tag + 'and reaches out to the outer edge of its bearings');
  ex.regions.filter((r) => /^Tip/.test(r.name)).forEach((r) => { const n = r.nodes[0]; bd = Math.max(bd, Math.hypot(m.X[3 * n], m.X[3 * n + 2])); }); near(bd, 120.97, 1e-3, tag + 'the blades reach 121 m from the axis');
  const tw = X.build('tower', lv), t = tw.model; solid(t.X, t.solids.conn, tag + 'tower: ');
  const wall = tw.solidBlocks[0]; let vw = 0, vf = 0; for (let e = 0; e < t.solids.conn.length / 8; e++) { const q = W.cellVolume(t.X, t.solids.conn, e); if (e < wall.ne) vw += q; else vf += q; }
  near(vw * 7850, W.wallMass(7850), 0.003, tag + 'the wall weighs what the published table gives'); near(W.wallMass(7850), 1263e3, 0.015, tag + 'which is the published tower to a hundredth');
  ok(vf * 7850 / 1e3 > 70 && vf * 7850 / 1e3 < 95 && tw.solidBlocks.length === 7 && tw.blocks.length === 5, tag + 'six flanges and five platforms', (vf * 7850 / 1e3).toFixed(1) + ' t ' + tw.solidBlocks.length + ' ' + tw.blocks.length);
  const zs = []; for (let k = 0; k <= wall.dim[2]; k++) zs.push(t.X[3 * wall.nodes[k * 2 * (wall.dim[0] + 1)] + 2]); const up = Math.sign(zs[1] - zs[0]); ok(zs.every((z, k) => !k || up * (z - zs[k - 1]) > 0.05) && Math.min(...zs) === 0 && Math.abs(Math.max(...zs) - 129.582) < 1e-9, tag + 'its rows run from foot to top in order', zs.join());
});
W.JOINTS.forEach((q) => { const f = W.flangeOf(Math.min(q[0], 129.57), q[1]); ok(f.use < 0.9 && f.w > 0.2 && f.w < 0.45 && f.h > 0.09 && f.h < 0.2, 'the bolts of the flange at ' + q[0] + ' m hold', JSON.stringify(f)); });

// ---------- 4. the parts by themselves ----------
[0, 1, 2].forEach((lv) => {
  const tag = 'level ' + lv + ', ';
  ['blade', 'rotor', 'tower'].forEach((id) => {
    const ex = X.build(id, lv), cfg = X.defaults(ex), r = X.run(ex, cfg); if (!r.ok) { ok(false, tag + id + ' solves', r.msg); return; }
    ok(r.checks.length === (id === 'rotor' ? 1 : 2) && r.checks.every((c) => Math.abs(c.diff) < 0.022), tag + id + ': beam theory within 2.2 %', r.checks.map((c) => c.label + ' ' + (100 * c.diff).toFixed(2)).join(' | '));
    ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-6 * r.gross), tag + id + ': the supports carry the load');
    const m = X.runModes(ex, cfg, 6); ok(m.ok && m.converged && m.refs && m.refs.every((f, i) => Math.abs(m.modes[i].f / f - 1) < 0.075), tag + id + ': its first frequencies beside those of the beam', m.modes.map((q) => q.f.toFixed(3)) + ' | ' + m.refs.map((f) => f.toFixed(3)));
    if (id === 'blade') {
      near(m.mass, 65.25e3, 0.06, tag + 'the mesh of the blade weighs as the published blade, a little over'); near(m.modes[0].f, 0.555, 0.08, tag + 'first flapwise frequency beside the published 0.555 Hz'); near(m.modes[1].f, 0.642, 0.08, tag + 'first edgewise beside 0.642 Hz');
      // the normals of the skin point out of the blade, along the whole length
      let bad = 0; ex.blocks.slice(0, 10).forEach((b, q) => { for (let e = 0; e < b.ne; e++) { const o = ex.blocks[9 - q], f = F.frame4(F.elemX(ex.model, b.e0 + e, 4)), j = (e / b.dim[0]) | 0, g = F.frame4(F.elemX(ex.model, o.e0 + j * o.dim[0], 4)); if (j / b.dim[1] > 0.15 && (q === 2 || q === 7) && f.R[6] * (f.c[0] - g.c[0]) + f.R[7] * (f.c[1] - g.c[1]) + f.R[8] * (f.c[2] - g.c[2]) <= 0) bad++; } }); ok(bad === 0, tag + 'the outsides look out', bad);
      // the forces the movements call for are the loads: the layers in the solve and in the forces are the same
      const Q = F.internal(ex.model, r.U); let off = 0, top = 0; for (let i = 0; i < Q.length; i++) if (!r.fix[i]) { off = Math.max(off, Math.abs(Q[i] - r.F[i])); top = Math.max(top, Math.abs(r.F[i])); } ok(off < 1e-5 * top, tag + 'movements and forces are in balance at every node', off + ' of ' + top);
    }
  });
});
{   // a push on the tips alone is compared at 90 % of the length; other loads have no check
  const ex = X.build('blade', 1), c = X.defaults(ex); c.loads = [{ r: 'Tip', k: 'f', v: 1e5, d: [0, 0, -1] }]; const r = X.run(ex, c); ok(r.checks.length === 2 && /^Drop of the blade at 90 %/.test(r.checks[0].label) && Math.abs(r.checks[0].diff) < 0.03 && r.checks[0].fe > 0, 'a push down on the tip', JSON.stringify(r.checks));
  c.loads.push({ r: 'Lower skin', k: 'f', v: 1e5, d: [0, 0, 1] }); ok(X.run(ex, c).checks.length === 0, 'two pushes have no textbook value');
  const e2 = X.build('rotor', 0), c2 = X.defaults(e2); c2.loads = [1, 2, 3].map((q) => ({ r: 'Tip ' + q, k: 'f', v: 1e5, d: [0, 1, 0] })); const r2 = X.run(e2, c2); ok(r2.checks.length === 1 && Math.abs(r2.checks[0].diff) < 0.03, 'equal pushes on the three tips of the rotor', JSON.stringify(r2.checks));
  // the stresses of the layers: the carbon carries most, the skins less, the foam next to nothing; the picture has the largest of the three
  c.loads = X.defaults(ex).loads; const q = X.run(ex, c), up = ex.blocks[7], side = ex.blocks[6], mid = (b, l) => { let s = 0; const v = q.rec.layers[b.index]; for (let k = 0; k < 4; k++) s += Math.abs(v[(4 * 8 * b.dim[0] + k) * 9 + 3 * l + 1]) / 4; return s; };
  ok(mid(up, 1) > 2 * mid(up, 0) && mid(side, 1) < 0.02 * mid(side, 0), 'the carbon carries more than its skins and the foam next to nothing', [mid(up, 1), mid(up, 0), mid(side, 1), mid(side, 0)].map((v) => (v / 1e6).toFixed(2)).join());
  const o = q.field.get('p3', 1), k = q.field.get('p3', 0); ok(o.lo > k.lo && q.maxVm >= Math.max(-o.lo, -k.lo) * 0.8 && q.maxVmE > 1e11, 'the face picked for the picture picks the layer, and the largest stress is in the carbon', o.lo + ' ' + k.lo + ' ' + q.maxVm + ' ' + q.maxVmE);
}
{   // what is typed for one layer is that layer's alone
  const ex = X.build('blade', 0), a = X.defaults(ex), r0 = X.run(ex, a), b = X.defaults(ex); b.mats[1].E *= 2; const r1 = X.run(ex, b); ok(r1.maxU < 0.75 * r0.maxU && r1.maxU > 0.5 * r0.maxU && Math.abs(r1.checks[0].diff) < 0.03, 'twice as stiff a carbon nearly halves the movement, as beam theory has it', r0.maxU + ' ' + r1.maxU);
  const c = X.defaults(ex); c.mats.forEach((m) => { m.E *= 2; }); near(X.run(ex, c).maxU, r0.maxU / 2, 0.02, 'twice as stiff everywhere, the gelcoat apart, halves it'); const again = X.run(ex, a); near(again.maxU, r0.maxU, 1e-12, 'and the first values give the first answer again');
  const g0 = X.runModes(ex, a, 1).mass, d = X.defaults(ex); d.mats[0].rho *= 2; ok(X.runModes(ex, d, 1).mass > 1.3 * g0, 'a heavier glass makes a heavier blade');
}
{   // warm all over it grows and is free of stress; temperatures at rest; a run in time that swings about the answer at rest
  const ex = X.build('blade', 0), c = X.defaults(ex), h = X.heatOf(ex, c), P = ex.model.X, n = ex.byName.Root.nodes[0]; c.loads.forEach((l) => { l.v = 0; }); c.sup = {}; c.psup = [{ t: 'n', at: [P[3 * n], P[3 * n + 1], P[3 * n + 2]], k: 'fix', lv: 0 }]; h.on = 1; h.t0 = 120;
  const r = X.run(ex, c); ok(r.ok && r.maxVm < 0.02 * 28.7e9 * 12e-6 * 100, 'warmed evenly and held at one point it has next to no stress', r.maxVm); near(r.maxU, 117 * 12e-6 * 100, 0.01, 'and grows by its length');
  const c2 = X.defaults(ex); X.heatOf(ex, c2).bc = { Root: { k: 'T', v: 60 }, Tip: { k: 'T', v: 0 } }; const q = X.heatRun(ex, c2); ok(q.ok && Math.abs(q.lo) < 1e-9 && Math.abs(q.hi - 60) < 1e-9, 'heat runs from the root to the tip'); near(q.qin, q.qout, 1e-6, 'as much in as out');
}

// ---------- the number of unknowns that the screen shows is the solver's ----------
for (const id of ['blade', 'tower', 'rotor', 'turbine', 'hull', 'beam']) { const ex = X.build(id, 0), c = X.defaults(ex), n = F.turnsHeld(ex.model, X.conditions(ex, c, true).fix).reduce((k, v) => k + (v ? 0 : 1), 0), r = X.run(ex, c); ok(r.ok && n === r.n, id + ': as many unknowns counted as solved', n + ' and ' + r.n); }

// ---------- 5. the whole turbine, part by part ----------
{
  let n = 0, worst = 0, most = 0; const bad = [];
  for (const blades of ['inside', 'plain']) for (const hub of ['inside', 'plain']) for (const tower of ['inside', 'beam', 'solid']) for (const floater of ['inside', 'beam', 'plates', 'solid', 'none']) {
    const ex = X.build('turbine', 0, { blades, hub, tower, floater }), cfg = X.defaults(ex), r = X.run(ex, cfg), name = [blades, hub, tower, floater].join('/'); n++;
    if (!r.ok) { bad.push(name + ': ' + r.msg); continue; }
    worst = Math.max(worst, ...r.checks.map((c) => Math.abs(c.diff))); most = Math.max(most, Math.abs(r.react[1] + r.load[1]) / r.gross); if (r.checks.length !== (floater === 'none' ? 2 : 3)) bad.push(name + ': ' + r.checks.length + ' checks');
    if (floater !== 'none') { cfg.loads.forEach((l) => { l.v = 0; }); cfg.g = 1; const g = X.run(ex, cfg); if (!g.ok || !(Math.abs(g.load[2]) < 2e-4 * g.gross)) bad.push(name + ': floats with ' + (g.ok ? g.load[2] / g.gross : g.msg)); }
  }
  ok(n === 60 && bad.length === 0, 'all sixty choices of parts solve, and float at rest under their own weight', bad.join(' | ')); ok(worst < 0.05, 'within a twentieth of the checks', worst); ok(most < 2e-5, 'the load is carried to the end', most);
}
{
  const ex = X.build('turbine', 1), cfg = X.defaults(ex), m = X.runModes(ex, cfg, 10), f = m.modes.map((q) => q.f); ok(m.ok && f[0] > 0.009 && f[2] < 0.02 && f[3] > 0.05 && f[5] < 0.08, 'six slow ways to float', f.slice(0, 6).map((v) => v.toFixed(4)).join());
  ok(f.slice(6).every((v) => v > 0.39 && v < 0.5), 'then tower and blades together', f.slice(6).map((v) => v.toFixed(3)).join());
  /* the published frequencies of the tower on this floater, 0.496 and 0.483 Hz, stand beside those of a tower whose rotor and hull do not give */
  const stiff = X.defaults(ex); stiff.mats.forEach((q) => { if (q.part === 'Blades' || q.part === 'Floater') q.E *= 100; }); const s = X.runModes(ex, stiff, 8).modes.map((q) => q.f); ok(s[6] > 0.47 && s[7] < 0.55, 'with stiff blades and a stiff hull the tower swings at the published half a hertz', s.map((v) => v.toFixed(3)).join());
  near(ex.ballast + 0, 14.4e6, 0.02, 'with 14 thousand tonnes of ballast'); const heavy = X.defaults(ex); heavy.g = 1; heavy.loads.forEach((l) => { l.v = 0; }); heavy.mats.forEach((q) => { if (q.part !== 'Floater') q.rho *= 1.2; }); const g = X.run(ex, heavy); ok(Math.abs(g.load[2]) < 2e-4 * g.gross, 'heavier blades, hub and tower are met by less ballast', g.load[2] / g.gross);
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
