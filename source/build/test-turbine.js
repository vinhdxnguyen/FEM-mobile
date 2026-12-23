// Checks the wind turbine example: the rotor grown to blades of 117 m, a shaft, the nacelle as a mass and a tapered steel tower,
// each part in its own kind of element, with the tower as beams or as solid cells. The model both ways at its three levels, its
// answers against beam theory, the balance of moments that a warped shell element must keep, its modes, and its place on the page.
'use strict';
const F = require('../src/core3s.js'), X = require('../src/models3s.js'), H = require('./harnessS.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-12, name, 'got ' + a + ' want ' + b); }
async function until(f) { for (let i = 0; i < 3000; i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; }
const PLAIN = { blades: 'plain', hub: 'plain', tower: 'beam' };   // the parts without their insides; test-inwind.js has the ones with
const HT = 129.582, HUB_UP = 5.418, STEEL_RHO = 7850, SHELLS = [744, 3456, 6432], HUB = [24, 192, 450], TOWER = [384, 960, 1920], BEAMS = [8, 16, 24];
// how far the top of outer column 1 moves: its node of the frame, or, where its deck is held by its own plates and that node stands
// apart (`follow`), the mean of its deck ring
const topMove = (ex, U) => { const n = ex.hull.at['c1:6'], f = (ex.follow || []).find((q) => q.n === n), ns = f ? f.to : [n], v = [0, 1, 2].map((d) => ns.reduce((a, i) => a + U[6 * i + d], 0) / ns.length); return Math.hypot(v[0], v[1], v[2]); };

// ---------- 1. the list knows the parts ----------
{
  const it = X.LIST.filter((x) => x.id === 'turbine')[0];
  ok(it && it.title === 'Wind turbine' && it.opts.map((o) => o.key + '=' + o.choices.map((c) => c[0]).join('/')).join() === 'blades=inside/plain,hub=inside/plain,tower=inside/beam/solid,floater=inside/beam/plates/solid/none' && it.opts.every((o) => o.choices.every((c) => c.length === 2)), 'the turbine is in the list, with a choice for its blades, its hub, its tower and its floater, the inside first');
  ok(it.parts.map((p) => p.join(':')).join() === 'Shaft:Beam,Nacelle:Mass', 'and names the kind of its other parts');
  const o0 = X.build('turbine', 0).opt, o1 = X.build('turbine', 0, { floater: 'none', tower: 'solid', hub: 'plain' }).opt, o2 = X.build('turbine', 0, { tower: 'paper', roof: 1 }).opt;
  ok(JSON.stringify(o0) === JSON.stringify({ blades: 'inside', hub: 'inside', tower: 'inside', floater: 'inside' }) && o1.floater === 'none' && o1.tower === 'solid' && o1.hub === 'plain' && o1.blades === 'inside' && o2.tower === 'inside', 'with nothing asked for every part has its inside, and a choice that is not offered falls back to that');
  ok(X.LIST.filter((x) => x.opts).map((x) => x.id).join() === 'blade,tower,rotor,turbine,hull,inside,car,shape' && JSON.stringify(X.build('plate', 1).opt) === '{}', 'only the turbine, its parts, the floater and the shapes have such a choice');
}

// ---------- 1b. the blade and the hub of the reference turbine (IEA 15 MW, NREL/TP-5000-75698, Table 2-1, Table 5-1, section 2.1) ----------
[0, 1, 2].forEach((lv) => {
  const ex = X.build('turbine', lv, { ...PLAIN, floater: 'none' }), m = ex.model, P = m.X, cfg = X.defaults(ex), tag = 'level ' + lv + ': ';
  const pt = (n) => [P[3 * n], P[3 * n + 1], P[3 * n + 2]], d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const area = (i) => { const q = [0, 1, 2, 3].map((k) => pt(m.conn[4 * i + k])), x = (u, v) => Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]), s = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; return (x(s(q[1], q[0]), s(q[3], q[0])) + x(s(q[3], q[2]), s(q[1], q[2]))) / 2; };
  let blades = 0, fits = 0; for (let i = 0; i < m.conn.length / 4; i++) { const mt = cfg.mats[m.emat[i]], w = area(i) * mt.t * mt.rho; if (m.emat[i] < 2) blades += w; else if (m.emat[i] === 2) fits += w; }
  near(blades / 3, 65.25e3, 0.01, tag + 'each blade weighs what the blade of the reference turbine weighs, 65 t');
  // the hub cells: a block as stiff as steel, but with its fittings as heavy as the hub of the reference turbine
  let hubV = 0; const sc = m.solids.conn, tet = (a, b, c, d) => { const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]), w = [0, 1, 2].map((k) => d[k] - a[k]); return Math.abs(u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6; };
  for (let e = 0; e < sc.length / 8; e++) if (m.solids.emat[e] === 0) { const h = Array.from(sc.slice(8 * e, 8 * e + 8)).map(pt); hubV += tet(h[0], h[1], h[3], h[4]) + tet(h[1], h[2], h[3], h[6]) + tet(h[1], h[4], h[5], h[6]) + tet(h[3], h[4], h[6], h[7]) + tet(h[1], h[3], h[4], h[6]); }
  near(hubV * m.solids.mat[0].rho + fits, 190e3, 1e-9, tag + 'the hub with its three root fittings weighs 190 t');
  ok(m.solids.mat[0].E === m.solids.mat[1].E && m.solids.mat[0].rho < 0.2 * m.solids.mat[1].rho, tag + 'it is as stiff as the steel of the tower, and lighter, as a hollow hub is', m.solids.mat[0].rho);
  // the first blade: its root a circle 5.2 m across at 3.97 m from the axis, its widest chord 5.77 m at 27.2 m along it, its tip 117 m out
  const up = ex.blocks.filter((b) => b.name === 'Blade 1 upper skin')[0], lo = ex.blocks.filter((b) => b.name === 'Blade 1 lower skin')[0], n = up.dim[0], nL = up.dim[1], O = pt(ex.hub);
  const row = (b, j) => Array.from({ length: n + 1 }, (_, i) => pt(b.nodes[j * (n + 1) + i]));
  const ring = row(up, 0).concat(row(lo, 0)), mid = [0, 1, 2].map((k) => (ring[0][k] + ring[n][k]) / 2), rad = ring.map((q) => d3(q, mid));   // half way from the tail to the nose
  ok(Math.max(...rad) - Math.min(...rad) < 1e-6 && Math.abs(rad[0] - 2.6) < 1e-6, tag + 'the root of a blade is round, 5.2 m across', Math.min(...rad) + ' ' + Math.max(...rad));
  const along = (q) => q[2] - O[2], r0 = along(mid);   // the first blade stands straight up from the hub
  ok(Math.abs(r0 - 7.94 / 2) < 1e-6, tag + 'and stands 3.97 m from the axis of the hub, which is 7.94 m across', r0);
  let best = 0, at = -1; for (let j = 0; j <= nL; j++) { const c = d3(row(up, j)[0], row(up, j)[n]); if (c > best + 1e-9) { best = c; at = along(row(up, j)[0]) - r0; } }
  ok(Math.abs(best - 5.77) < 1e-6 && Math.abs(at - 27.2) < 1e-6, tag + 'its widest chord is 5.77 m, 27.2 m out from the root', best + ' at ' + at);
  ok(Math.abs(along(row(up, nL)[0]) - r0 - 117) < 1e-6, tag + 'and its tip 117 m out');
});

// ---------- 2. the model, both ways, at the three levels ----------
function towerVolume() { let v = 0; const N = 2000; for (let i = 0; i < N; i++) { const a = (i + 0.5) / N, D = 10 - 3.5 * a, t = 0.06 - 0.03 * a; v += Math.PI * (D - t) * t * HT / N; } return v; }
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'none' }), m = ex.model, tag = tw + ' tower, level ' + lv + ': ', solid = tw === 'solid';
  const beams = m.lines.filter((l) => l.kind === 'beam').length;
  ok(m.kind === 'shell' && m.conn.length / 4 === SHELLS[lv] && F.nSolids(m) === HUB[lv] + (solid ? TOWER[lv] : 0) && beams === (solid ? 2 : BEAMS[lv] + 2), tag + 'plates, solid cells and beams are counted as planned', m.conn.length / 4 + ' ' + F.nSolids(m) + ' ' + beams);
  ok(ex.mats.length === 4 && !!ex.mats[3].fixed === solid && m.points.length === 1 && m.points[0].n === ex.top && m.points[0].m === 630.888e3, tag + 'the nacelle is one mass at the top of the tower, as heavy as that of the reference turbine without its hub');
  near(m.X[3 * ex.top + 2], HT, 1e-12, tag + 'the tower is 129.6 m high, from 15 m to 144.582 m on the floater as in the report of the floater');
  near(m.X[3 * ex.hub + 2], HT + HUB_UP, 1e-12, tag + 'and the hub stands 5.418 m above its top: at 150 m on the floater, the height of the reference turbine\'s hub');
  ok(Math.abs(m.X[3 * ex.hub + 1] + 11.35 - 2.75) < 1e-9, tag + 'its middle 11.35 m upwind of the tower, its back face 2.75 m behind that', m.X[3 * ex.hub + 1]);
  // every cell is the right way round; the cells of the tower hold the steel of the round tube
  let bad = 0, vt = 0; const sc = m.solids.conn, em = m.solids.emat;
  for (let e = 0; e < sc.length / 8; e++) {
    const P = []; for (let k = 0; k < 8; k++) P.push([m.X[3 * sc[8 * e + k]], m.X[3 * sc[8 * e + k] + 1], m.X[3 * sc[8 * e + k] + 2]]);
    const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b = [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]], c = [P[4][0] - P[0][0], P[4][1] - P[0][1], P[4][2] - P[0][2]];
    const v = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    if (!(v > 0)) bad++;
    if (em[e] === 1) vt += F.solidK(F.elemX({ X: m.X, conn: sc, kind: 'solid' }, e, 8), 1, 0.3).vol;
  }
  ok(bad === 0, tag + 'every solid cell is the right way round', bad);
  if (solid) near(vt, towerVolume(), 2e-3, tag + 'the many-sided tower holds the steel of the round one');
  ok(ex.regions.some((r) => r.name === 'Tower foot' && r.sup.length > 0) && ex.regions.filter((r) => /^Tip /.test(r.name)).length === 3 && ex.regions.some((r) => r.name === 'Tower') === !solid, tag + 'the foot can be held and the tips loaded');
}));

// ---------- 3. a warped shell element must not resist being turned as a whole ----------
{
  const Xe = Float64Array.from([0, 0, 0.05, 2, 0, -0.05, 2.1, 1.5, 0.06, -0.1, 1.4, -0.06]), k = F.shellK(Xe, 210e9, 0.3, 0.02).K;
  ok(F.shellK(Xe, 210e9, 0.3, 0.02).f.warp > 0.04, 'the trial element is warped');
  let worst = 0, scale = 0; for (let i = 0; i < 576; i++) scale = Math.max(scale, Math.abs(k[i]));
  [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.5, 0.8]].forEach((om) => {
    const u = new Float64Array(24);
    for (let i = 0; i < 4; i++) { const r = [Xe[3 * i] - 0.7, Xe[3 * i + 1] + 0.4, Xe[3 * i + 2] - 3]; u[6 * i] = om[1] * r[2] - om[2] * r[1]; u[6 * i + 1] = om[2] * r[0] - om[0] * r[2]; u[6 * i + 2] = om[0] * r[1] - om[1] * r[0]; u[6 * i + 3] = om[0]; u[6 * i + 4] = om[1]; u[6 * i + 5] = om[2]; }
    for (let i = 0; i < 24; i++) { let s = 0; for (let j = 0; j < 24; j++) s += k[i * 24 + j] * u[j]; worst = Math.max(worst, Math.abs(s)); }
  });
  ok(worst < 1e-8 * scale, 'a warped element gives no force when it is turned as a whole', worst / scale);
}

// ---------- 4. the answers ----------
const tolTop = { beam: [0.02, 0.01, 0.01], solid: [0.025, 0.015, 0.015] }, tolTip = [0.09, 0.04, 0.03], runs = {};
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'none' }), cfg = X.defaults(ex), r = X.run(ex, cfg), m = ex.model, tag = tw + ' tower, level ' + lv + ': ';
  ok(r.ok && r.checks.length === 2, tag + 'it solves and shows two checks', r.error);
  if (!r.ok) return;
  runs[tw + lv] = { top: r.checks[0].fe, tip: r.checks[1].fe };
  ok(Math.abs(r.checks[0].diff) < tolTop[tw][lv], tag + 'the tower top moves as beam theory says', (r.checks[0].diff * 100).toFixed(2) + ' %');
  ok(Math.abs(r.checks[1].diff) < tolTip[lv] && r.checks[1].diff > 0, tag + 'the tips move as beam theory says, a little more for the give of the hub', (r.checks[1].diff * 100).toFixed(2) + ' %');
  // the foot carries the thrust and its moment: 3 forces of 2 kN at the height of the hub, 135 m above it
  let fy = 0, mx = 0, my = 0, mz = 0; const nn = m.X.length / 3;
  for (let i = 0; i < nn; i++) { const x = m.X[3 * i], y = m.X[3 * i + 1], z = m.X[3 * i + 2], f = [r.R[6 * i], r.R[6 * i + 1], r.R[6 * i + 2]]; fy += f[1]; mx += y * f[2] - z * f[1] + r.R[6 * i + 3]; my += z * f[0] - x * f[2] + r.R[6 * i + 4]; mz += x * f[1] - y * f[0] + r.R[6 * i + 5]; }
  near(fy, -6000, 1e-4, tag + 'the foot carries the thrust');
  near(mx, 6000 * (HT + HUB_UP), 1e-4, tag + 'and the whole moment of the thrust about the foot');
  ok(Math.abs(my) < 1e-4 * 6000 * (HT + HUB_UP) && Math.abs(mz) < 1e-4 * 6000 * (HT + HUB_UP), tag + 'with no moment about the other two axes', my + ' ' + mz);
  ok(r.solid6 && r.maxVm > 0 && isFinite(r.maxVm), tag + 'the solid cells have their stresses');
}));
[0, 1, 2].forEach((lv) => { const a = runs['beam' + lv], b = runs['solid' + lv]; if (!a || !b) return; near(b.top, a.top, 0.02, 'level ' + lv + ': the tower top moves alike with beams and with solid cells'); near(b.tip, a.tip, 2e-3, 'level ' + lv + ': and so do the blade tips'); });
{
  // the tower wall typed for the beams: twice the wall, about half the movement, and the check follows
  const ex = X.build('turbine', 1, { ...PLAIN, tower: 'beam', floater: 'none' }), cfg = X.defaults(ex), r1 = X.run(ex, cfg); cfg.mats[3].t *= 2; const r2 = X.run(ex, cfg);
  ok(r2.ok && r2.checks.length === 2 && Math.abs(r2.checks[0].diff) < 0.01 && r2.checks[0].fe < 0.52 * r1.checks[0].fe && r2.checks[0].fe > 0.48 * r1.checks[0].fe, 'a tower wall twice as thick moves about half as far, and theory follows', r2.checks[0].fe / r1.checks[0].fe);
  cfg.mats[3].t /= 2; cfg.sup['Tower foot'] = 'free'; ok(!X.run(ex, cfg).ok, 'with the foot let go it does not solve');
  const c3 = X.defaults(ex); c3.loads[0].v = 5e3; const r3 = X.run(ex, c3); ok(r3.ok && r3.checks.length === 0, 'unequal tip forces solve and claim no textbook answer');
  // its own weight: the load is the weight of all its parts
  const c4 = X.defaults(ex); c4.g = 1; c4.loads.forEach((l) => { l.v = 0; }); const r4 = X.run(ex, c4), md = X.runModes(ex, X.defaults(ex), 1);
  ok(r4.ok && md.ok, 'it solves under its own weight'); if (r4.ok && md.ok) near(-r4.load[2], md.mass * 9.81, 1e-6, 'and the load is the weight of blades, hub, shaft, nacelle and tower');
  if (md.ok) ok(md.mass > 2.15e6 && md.mass < 2.35e6, 'which is about 2,230 t', md.mass);
  // a softer steel typed for the tower counts for beams and for solid cells alike
  ['beam', 'solid'].forEach((tw) => {
    const e2 = X.build('turbine', 0, { ...PLAIN, tower: tw, floater: 'none' }), a = X.defaults(e2), ra = X.run(e2, a), b = X.defaults(e2); b.mats[3].E /= 2; const rb = X.run(e2, b);
    ok(rb.ok && rb.checks.length === 2 && Math.abs(rb.checks[0].diff) < 0.025 && rb.checks[0].fe > 1.9 * ra.checks[0].fe && rb.checks[0].fe < 2.1 * ra.checks[0].fe, tw + ' tower: half the stiffness of its steel, twice the movement of its top', rb.checks[0].fe / ra.checks[0].fe);
  });
}

// ---------- 4b. afloat: the floater of the 3D floater screen as beams, on water and mooring springs ----------
const B3 = require('../src/core3d.js'), RHOW = 1025, MOOR = 25e3;
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  if (lv === 2 && tw === 'solid') return;   // the fine solid tower afloat adds nothing to these checks but time
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'beam' }), cfg = X.defaults(ex), m = ex.model, tag = 'afloat, ' + tw + ' tower, level ' + lv + ': ', nP = [3, 5, 8][lv], nS = [2, 4, 6][lv];
  const beams = m.lines.filter((l) => l.kind === 'beam').length, hullBeams = 4 * 6 + 3 * nP + 3 * nS;
  ok(beams === hullBeams + 2 + (tw === 'solid' ? 0 : BEAMS[lv]), tag + 'four columns, three pontoons and three struts as beams under the tower', beams);
  ok(!ex.regions.some((r) => r.name === 'Tower foot') && Object.keys(cfg.sup).length === 0 && ex.regions.filter((r) => /column|Pontoon/.test(r.name)).length === 7, tag + 'nothing is held fast, and columns and pontoons can be loaded');
  const springs = m.points.filter((p) => p.k), water = springs.filter((p) => p.k[2] > 0), moor = springs.filter((p) => p.k[0] > 0);
  let kz = 0; water.forEach((p) => { kz += p.k[2]; });
  ok(water.length === 4 && moor.length === 3 && moor.every((p) => p.k[0] === MOOR && p.k[1] === MOOR && Math.abs(m.X[3 * p.n + 2] + 14) < 1e-9) && water.every((p) => Math.abs(m.X[3 * p.n + 2] + 16.5) < 1e-9), tag + 'a water spring on each column half way up the pontoons, a sideways hold at three fairleads');
  near(kz, RHOW * 9.81 * Math.PI * (25 + 3 * 6.25 * 6.25), 1e-12, tag + 'the water springs are the waterline areas times the weight of sea water');
  // it floats: the ballast makes the whole weigh what the hull pushes away
  const wv = new Float64Array(m.X.length * 2); F.weight(m, [0, 0, -1], wv); let mass = 0; for (let i = 2; i < wv.length; i += 6) mass -= wv[i];
  near(mass, RHOW * B3.hullVolume(), 1e-9, tag + 'with its ballast the turbine weighs what the hull pushes away at 20 m draft');
  ok(ex.ballast > 13.5e6 && ex.ballast < 15e6 && m.points.filter((p) => p.inside).length >= 3 * nP, tag + 'about 14,500 t of ballast, inside the pontoons', ex.ballast);
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 3, tag + 'it solves on its springs and shows three checks', r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[0].ref - 0.08) < 1e-12, tag + 'the mooring takes the thrust: 80 mm of drift', r.checks[0].diff);
  ok(Math.abs(r.checks[1].diff) < 1e-3 && r.checks[1].fe > 0, tag + 'the two outer columns beside the wind take its moment', r.checks[1].diff);
  ok(Math.abs(r.checks[2].diff) < tolTip[lv] && r.checks[2].diff > 0, tag + 'the blade tips move against the hub as with the foot held', (r.checks[2].diff * 100).toFixed(2) + ' %');
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross), tag + 'the springs carry the load', r.load.join(' ') + ' | ' + r.react.join(' '));
  if (lv > 0) return;
  // its own weight comes with the push of the water: the two balance, and the hull hardly moves
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  ok(r2.ok && r2.checks.length === 0 && Math.abs(r2.load[2]) < 1e-6 * r2.gross && r2.gross > 0.5 * mass * 9.81, tag + 'under its own weight the push of the water balances it', r2.ok ? r2.load[2] + ' of ' + r2.gross : r2.error);
  if (r2.ok) ok(Math.abs(r2.U[ex.hull.at['c0:4'] * 6 + 2]) < 0.2, tag + 'and the waterline of the centre column stays within 0.2 m', r2.U[ex.hull.at['c0:4'] * 6 + 2]);
  // the slow modes of a body on springs, against the whole mass on the springs
  const bc = X.conditions(ex, cfg), st = F.modesBegin(m, bc.fix, 10); let q; do { q = F.modesRound(st); } while (!q); const md = F.modesEnd(st);
  ok(st.conv && st.it <= 25 && md.modes.every((z) => !z.rigid), tag + 'ten modes settle, and none is taken for a free movement', st.it);
  near(md.mass, mass, 1e-9, tag + 'the modes count the same mass');
  near(md.modes[0].f, Math.sqrt(3 * MOOR / mass) / (2 * Math.PI), 0.01, tag + 'the slowest is the drift on the mooring, about 104 s');
  ok(md.modes.some((z) => Math.abs(z.f - Math.sqrt(kz / mass) / (2 * Math.PI)) < 0.01 * z.f), tag + 'the bob up and down on the water springs is among them, about 13.5 s', md.modes.map((z) => z.f.toFixed(4)).join(' '));
  const s2 = F.modesBegin(m, bc.fix, 20); do { q = F.modesRound(s2); } while (!q); const m20 = F.modesEnd(s2);
  ok(s2.conv && m20.modes.every((z) => !z.rigid) && md.modes.every((z, i) => Math.abs(z.f - m20.modes[i].f) < 1e-3 * z.f), tag + 'twenty modes begin with the same ten, the slow drift among them', m20.modes.slice(0, 3).map((z) => z.f.toFixed(5)).join(' '));
}));

// ---------- 4c. the floater as plates: columns and pontoons meshed, a bulkhead ring at every node of the frame ----------
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  if (lv > 0 && tw === 'solid') return;
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'plates' }), cfg = X.defaults(ex), m = ex.model, c = m.conn, tag = 'plates, ' + tw + ' tower, level ' + lv + ': ', nP = [3, 5, 8][lv], nS = [2, 4, 6][lv], np = 2 * ([4, 6, 8][lv] + [3, 4, 6][lv]);
  const ref = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'beam' });
  // the mesh of the hull: one closed piece, the pontoons joined to the centre column and to their outer columns
  const cnt = new Map(); let hullE = 0, bad = 0;
  for (let i = 0; i < c.length / 4; i++) {
    if (m.emat[i] !== 4) continue; hullE++;
    const q = [c[4 * i], c[4 * i + 1], c[4 * i + 2], c[4 * i + 3]]; if (new Set(q).size < 4) bad++;
    for (let k = 0; k < 4; k++) { const a = q[k], b = q[(k + 1) % 4], key = a < b ? a + '_' + b : b + '_' + a; cnt.set(key, (cnt.get(key) || 0) + 1); }
  }
  let free = 0, many = 0; cnt.forEach((v) => { if (v === 1) free++; if (v > 2) many++; });
  ok(hullE === [1797, 2616, 7272][lv] && c.length / 4 === ref.model.conn.length / 4 + hullE && bad === 0, tag + 'the hull is ' + hullE + ' shell elements beside the rotor', hullE);
  ok(np > 0 && free === 0 && many === 2 * [24, 24, 48][lv] + 3 * (2 * [1, 1, 2][lv] + 2 * [3, 4, 6][lv]) + 3 * ([24, 24, 48][lv] + 2 * [3, 4, 6][lv]), tag + 'its mesh is one closed body, and three plates meet only on the walls of the columns and along the three bulkheads', free + ' ' + many);
  ok(cfg.mats.length === 5 && cfg.mats[4].name === 'Floater wall' && cfg.mats[4].t === 0.05 && cfg.mats[4].E === ex.hull.fl.E && ex.hull.fl.secs[0].t === 0.05, tag + 'its wall is the 50 mm steel of the frame, a material of its own');
  const beams = m.lines.filter((l) => l.kind === 'beam').length;
  ok(beams === 3 * nS + 2 + (tw === 'solid' ? 0 : BEAMS[lv]) && ex.hull.joints.length === 4 * 7 - 3 + 3 * (nP - 1), tag + 'only the struts of the floater are beams, and every node of the frame but the first and the last of each pontoon and the decks of the outer columns holds a ring of the wall', beams + ' ' + ex.hull.joints.length);
  ok(ex.hull.joints.every((j) => j.lines.every((q) => m.lines[q].inside === true && m.lines[q].kind === 'link')) && ex.regions.filter((r) => /column|Pontoon/.test(r.name)).every((r) => r.type === 'face' && r.elems.length > 0), tag + 'the bulkheads stay out of the picture, and columns and pontoons are faces to load');
  // the ties of the joined hull, as in the floater hull example: every mass, spring and push of the water reaches the model, and the sharp corners are marked
  {
    const nn = m.X.length / 3, up = new Int32Array(nn).map((_, i) => i), root = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }, join = (a, b) => { up[root(a)] = root(b); };
    for (let i = 0; i < c.length / 4; i++) for (let k = 1; k < 4; k++) join(c[4 * i], c[4 * i + k]);
    if (m.solids) for (let i = 0; i < m.solids.conn.length / 8; i++) for (let k = 1; k < 8; k++) join(m.solids.conn[8 * i], m.solids.conn[8 * i + k]);
    m.lines.forEach((l) => join(l.a, l.b));
    const Fv = new Float64Array(nn * 6); ex.afloat(Fv); const loaded = new Set(); m.points.forEach((p) => loaded.add(p.n)); for (let i = 0; i < nn; i++) if (Fv[6 * i + 2]) loaded.add(i);
    let off = 0; loaded.forEach((n) => { if (root(n) !== root(ex.top)) off++; });
    ok(loaded.size > 20 && off === 0 && ex.blocks.filter((b) => b.sharp).length === 12, tag + 'every mass, spring and push of the water is tied into the model, and the twelve sharp corners of the hull are marked', loaded.size + ' ' + off);
  }
  const wv = new Float64Array(m.X.length * 2); F.weight(m, [0, 0, -1], wv); let mass = 0; for (let i = 2; i < wv.length; i += 6) mass -= wv[i];
  near(mass, 1025 * B3.hullVolume(), 1e-9, tag + 'with its ballast it weighs what the hull pushes away');
  ok(ex.ballast > 13.5e6 && ex.ballast < ref.ballast, tag + 'a little less ballast than with beams, for the decks and keel plates', ex.ballast + ' ' + ref.ballast);
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 3 && r.residual < 5e-6, tag + 'it solves on its springs', r.ok ? r.residual : r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[1].diff) < 1e-3 && Math.abs(r.checks[2].diff) < tolTip[lv], tag + 'drift, tilt and blade tips as with beams', r.checks.map((q) => (q.diff * 100).toFixed(3)).join(' '));
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross), tag + 'the springs carry the load');
  if (lv === 2 || tw === 'solid') return;
  // the hull of plates against the hull of beams: the centre column held, an outer column pushed down and sideways
  const drop = (e, d) => { const q = X.defaults(e); q.sup['Centre column'] = 'fix'; q.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: d }]; const z = X.run(e, q); return z.ok ? topMove(e, z.U) : NaN; };
  const dn = drop(ex, [0, 0, -1]) / drop(ref, [0, 0, -1]), sd = drop(ex, [0, 1, 0]) / drop(ref, [0, 1, 0]);
  ok(dn > 1.1 && dn < 1.25, tag + 'an outer column pushed down sinks more than on the hull of beams, by 10 to 25 %', dn.toFixed(4));
  ok(sd > 1.1 && sd < 1.2, tag + 'and pushed sideways it gives way more than on the hull of beams, by 10 to 20 %', sd.toFixed(4));
  const md = X.runModes(ex, cfg, 10), mr = X.runModes(ref, X.defaults(ref), 10);
  ok(md.ok && mr.ok && md.modes.every((z) => !z.rigid) && md.modes.every((z, i) => Math.abs(z.f - mr.modes[i].f) < 0.02 * mr.modes[i].f), tag + 'its ten slowest modes are those of the hull of beams, within 2 %', md.ok ? md.modes.map((z) => z.f.toFixed(4)).join(' ') : md.error);
  if (lv > 0) return;
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  ok(r2.ok && Math.abs(r2.load[2]) < 1e-6 * r2.gross && Math.abs(r2.U[ex.hull.at['c0:4'] * 6 + 2]) < 0.2, tag + 'under its own weight the push of the water balances it', r2.ok ? r2.load[2] + ' of ' + r2.gross : r2.error);
}));

// ---------- 4d. the floater as solid cells: one cell through the wall, both layers of a ring tied to the node of the frame ----------
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  if (lv > 0 && tw === 'solid') return;
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'solid' }), cfg = X.defaults(ex), m = ex.model, sc = m.solids.conn, P = m.X, tag = 'solid floater, ' + tw + ' tower, level ' + lv + ': ', nP = [3, 5, 8][lv], nS = [2, 4, 6][lv];
  const ref = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'beam' });
  ok(ex.opt.floater === 'solid' && m.conn.length === ref.model.conn.length, tag + 'it builds, with no shell element more than the rotor has');
  // the cells of the hull: right-handed, and closed wall to wall
  const cnt = new Map(); let cells = 0, wrong = 0, vol = 0;
  for (let i = 0; i < sc.length / 8; i++) {
    if (m.solids.emat[i] !== 2) continue; cells++;
    const p = (k) => [P[3 * sc[8 * i + k]], P[3 * sc[8 * i + k] + 1], P[3 * sc[8 * i + k] + 2]], o = p(0), a = p(1), b = p(3), c = p(4), u = [0, 1, 2].map((d) => a[d] - o[d]), v = [0, 1, 2].map((d) => b[d] - o[d]), w = [0, 1, 2].map((d) => c[d] - o[d]);
    const tp = (u[1] * v[2] - u[2] * v[1]) * w[0] + (u[2] * v[0] - u[0] * v[2]) * w[1] + (u[0] * v[1] - u[1] * v[0]) * w[2]; if (!(tp > 0)) wrong++; vol += tp;
    F.FACE.forEach((f) => { const key = f.map((j) => sc[8 * i + j]).sort((x, y) => x - y).join('_'); cnt.set(key, (cnt.get(key) || 0) + 1); });
  }
  let many = 0; cnt.forEach((v) => { if (v > 2) many++; });
  ok(cells === [1797, 2616, 7272][lv] && wrong === 0 && many === 6 * [3, 4, 6][lv], tag + 'the hull is ' + cells + ' solid cells, one for each plate of the plates hull, all the right way round, and three share a face only along the six lines where a side of a pontoon runs on into its outer column', cells + ' ' + wrong + ' ' + many);
  near(vol, 555, 0.01, tag + 'about 555 cubic metres of steel in its wall, whatever the mesh');
  ok(m.solids.mat.length === 3 && m.solids.mat[2].name === 'Floater' && m.solids.mat[2].E === ex.hull.fl.E && cfg.mats[4].name === 'Floater wall' && cfg.mats[4].fixed === true, tag + 'its steel is the frame\'s, and its wall is not typed');
  const beams = m.lines.filter((l) => l.kind === 'beam').length;
  ok(beams === 3 * nS + 2 + (tw === 'solid' ? 0 : BEAMS[lv]) && ex.hull.joints.length === 4 * 7 - 3 + 3 * (nP - 1) && ex.hull.ties.length > 300 && ex.hull.joints.concat(ex.hull.ties).every((j) => j.lines.every((q) => m.lines[q].inside === true)), tag + 'only the struts of the floater are beams, every node of the frame but the ends of the pontoons holds both layers of a ring, and welds tie the cells where plates meet at an angle', beams + ' ' + ex.hull.joints.length);
  ok(ex.regions.filter((r) => /column|Pontoon/.test(r.name)).length === 7 && ex.regions.filter((r) => /column/.test(r.name)).every((r) => r.line && r.sup.length === 1), tag + 'columns and pontoons are loaded and held at their bulkheads');
  const wv = new Float64Array(m.X.length * 2); F.weight(m, [0, 0, -1], wv); let mass = 0; for (let i = 2; i < wv.length; i += 6) mass -= wv[i];
  near(mass, 1025 * B3.hullVolume(), 1e-9, tag + 'with its ballast it weighs what the hull pushes away');
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 3 && r.residual < 5e-6, tag + 'it solves on its springs', r.ok ? r.residual : r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[1].diff) < 1e-3 && Math.abs(r.checks[2].diff) < tolTip[lv], tag + 'drift, tilt and blade tips as with beams', r.checks.map((q) => (q.diff * 100).toFixed(3)).join(' '));
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross), tag + 'the springs carry the load');
  const ringN = ex.hull.skin.rings['c1:3'][0];
  ok(r.solid6 && [0, 1, 2, 3, 4, 5].every((q) => isFinite(r.solid6[ringN * 6 + q])), tag + 'the cells of the hull have their stresses at the nodes');
  if (tw === 'solid') return;
  // against the hull of beams: the centre column held, an outer column pushed down and sideways. The cells are joined as the
  // plates are, so they give more than the beams with their rigid arms, as the plates do.
  const drop = (e, d) => { const q = X.defaults(e); q.sup['Centre column'] = 'fix'; q.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: d }]; const z = X.run(e, q); return z.ok ? topMove(e, z.U) : NaN; };
  const dz = drop(ex, [0, 0, -1]) / drop(ref, [0, 0, -1]), dy = drop(ex, [0, 1, 0]) / drop(ref, [0, 1, 0]);
  ok(dz > 1.1 && dz < 1.3, tag + 'an outer column pushed down sinks 10 to 30 % more than on the hull of beams, as on plates', dz.toFixed(4));
  ok(dy > 1.05 && dy < 1.2, tag + 'and pushed sideways it gives way 5 to 20 % more', dy.toFixed(4));
  if (lv === 2) return;
  const md = X.runModes(ex, cfg, 10), mr = X.runModes(ref, X.defaults(ref), 10);
  ok(md.ok && mr.ok && md.modes.every((z) => !z.rigid) && md.modes.every((z, i) => Math.abs(z.f - mr.modes[i].f) < 0.02 * mr.modes[i].f), tag + 'its ten slowest modes are those of the hull of beams, within 2 %', md.ok ? md.modes.map((z) => z.f.toFixed(4)).join(' ') : md.error);
  if (lv > 0) return;
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  ok(r2.ok && Math.abs(r2.load[2]) < 1e-6 * r2.gross && Math.abs(r2.U[ex.hull.at['c0:4'] * 6 + 2]) < 0.2, tag + 'under its own weight the push of the water balances it', r2.ok ? r2.load[2] + ' of ' + r2.gross : r2.error);
}));

// ---------- 4e. the floater with its inside: the tower on the hull of the 3D floater w/ internal, part for part as in that example ----------
const weigh = (m) => { const n = m.X.length / 3, w = new Float64Array(6 * n), o = new Float64Array(n); F.weight(m, [0, 0, -1], w); let s = 0; for (let i = 0; i < n; i++) { o[i] = -w[6 * i + 2]; s += o[i]; } return { n: o, sum: s }; };
[0, 1, 2].forEach((lv) => ['beam', 'solid'].forEach((tw) => {
  if (lv === 2 && tw === 'solid') return;
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw }), cfg = X.defaults(ex), m = ex.model, alone = X.build('inside', lv), a = alone.model, bare = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'none' }), tag = 'with its inside, ' + tw + ' tower, level ' + lv + ': ';
  const nA = a.X.length, eA = a.conn.length / 4, lA = a.lines.length, same = (p, q, n) => { for (let i = 0; i < n; i++) if (p[i] !== q[i]) return false; return true; }, part = (l) => JSON.stringify([l.kind, l.a, l.b, l.off, l.sec]);
  // the hull is that example's: the same nodes, plates and beams, in front, and the turbine behind it
  ok(same(m.X, a.X, nA) && same(m.conn, a.conn, 4 * eA) && a.lines.every((l, i) => part(l) === part(m.lines[i])), tag + 'its hull has the nodes, plates, stiffeners and struts of the floater w/ internal, each under its own number');
  ok(m.conn.length / 4 === eA + SHELLS[lv] && F.nSolids(m) === HUB[lv] + (tw === 'solid' ? TOWER[lv] : 0) && m.lines.filter((l) => l.kind === 'beam').length === a.lines.filter((l) => l.kind === 'beam').length + 2 + (tw === 'solid' ? 0 : BEAMS[lv]), tag + 'and the turbine adds its own plates, cells and beams', m.conn.length / 4 + ' ' + m.lines.length);
  ok(cfg.mats.map((q) => q.name).join() === ['Skin', 'Web', 'Root fitting', 'Tower wall at the foot'].concat(alone.mats.map((q) => q.name)).join() && Array.from({ length: eA }, (_, i) => m.emat[i] === a.emat[i] + 4).every((q) => q), tag + 'every plate of the hull keeps its material, after those of the turbine', cfg.mats.map((q) => q.name).join());
  const reg = ex.regions.map((r) => r.name);
  ok(alone.regions.every((r) => reg.indexOf(r.name) >= 0) && ['Tip 1', 'Tip 2', 'Tip 3'].every((r) => reg.indexOf(r) >= 0) && reg.indexOf('Tower foot') < 0 && !Object.keys(cfg.sup).length && ex.regions.filter((r) => /^Tip /.test(r.name)).every((r) => r.loads.length && r.nodes.every((n) => 3 * n >= nA)), tag + 'columns, pontoons and blade tips can be loaded, and nothing is held fast', reg.join());
  // the foot of the tower: a node on the axis at the top of the centre column, joined all round to the wall the tower stands on
  const top = ex.hull.top, rim = ex.hull.rim, tied = new Set(); m.lines.forEach((l) => { if (l.kind === 'link' && (l.a === top || l.b === top)) tied.add(l.a === top ? l.b : l.a); });
  ok(Math.hypot(m.X[3 * top], m.X[3 * top + 1]) < 1e-9 && m.X[3 * top + 2] === 15 && rim.length >= 12 && rim.every((n) => tied.has(n) && Math.abs(m.X[3 * n + 2] - 15) < 1e-9 && Math.abs(Math.hypot(m.X[3 * n], m.X[3 * n + 1]) - 5) < 1e-6), tag + 'the tower stands on the wall of the centre column, 10 m across at 15 m above the water', rim.length + ' ' + tied.size);
  // it weighs what the hull pushes away; the ballast is that of the floater alone less what stands on it
  const w = weigh(m); near(w.sum, RHOW * B3.hullVolume(), 1e-12, tag + 'with its ballast it weighs what the hull pushes away at 20 m draft');
  near(alone.ballast - ex.ballast, weigh(bare.model).sum, 1e-9, tag + 'the ballast gives way to the weight of blades, hub, nacelle and tower');
  // every mass, spring and push of the water is tied into one body
  {
    const nn = m.X.length / 3, up = new Int32Array(nn).map((_, i) => i), root = (q) => { while (up[q] !== q) { up[q] = up[up[q]]; q = up[q]; } return q; }, join = (p, q) => { up[root(p)] = root(q); };
    for (let i = 0; i < m.conn.length / 4; i++) for (let k = 1; k < 4; k++) join(m.conn[4 * i], m.conn[4 * i + k]);
    for (let i = 0; i < m.solids.conn.length / 8; i++) for (let k = 1; k < 8; k++) join(m.solids.conn[8 * i], m.solids.conn[8 * i + k]);
    m.lines.forEach((l) => join(l.a, l.b));
    const Fv = new Float64Array(nn * 6); ex.afloat(Fv, cfg); let off = 0, push = 0; for (let i = 0; i < nn; i++) { if (w.n[i] || Fv[6 * i + 2]) { if (root(i) !== root(top)) off++; } push += Fv[6 * i + 2]; }
    m.points.forEach((p) => { if (root(p.n) !== root(top)) off++; });
    ok(off === 0, tag + 'every part, mass, spring and push of the water is tied into one body', off); near(push, w.sum * 9.81, 1e-9, tag + 'and the water pushes up with its weight');
  }
  const r = X.run(ex, cfg);
  ok(r.ok && r.checks.length === 3 && r.residual < 1e-6, tag + 'it solves on its springs', r.ok ? r.residual : r.error);
  if (!r.ok) return;
  ok(Math.abs(r.checks[0].diff) < 1e-5 && Math.abs(r.checks[1].diff) < 1e-3 && Math.abs(r.checks[2].diff) < tolTip[lv], tag + 'it drifts 80 mm, tilts as a body on its springs does, and its blade tips move as with the foot held', r.checks.map((q) => (q.diff * 100).toFixed(4)).join(' '));
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-5 * r.gross), tag + 'the springs carry the load', r.load.join(' ') + ' | ' + r.react.join(' '));
  if (lv === 2 && !process.env.FINE) return;
  // the slow modes against a stiff body with the same mass on the same springs: the drift, the turn about the upright axis and the bob
  const md = X.runModes(ex, cfg, 10), per = (k, q) => Math.sqrt(k / q) / (2 * Math.PI); let Iz = 0, Kz = 0, Kv = 0, cx = 0, cy = 0;
  for (let i = 0; i < w.n.length; i++) { cx += w.n[i] * m.X[3 * i] / w.sum; cy += w.n[i] * m.X[3 * i + 1] / w.sum; }
  for (let i = 0; i < w.n.length; i++) Iz += w.n[i] * (Math.pow(m.X[3 * i] - cx, 2) + Math.pow(m.X[3 * i + 1] - cy, 2));
  m.points.forEach((p) => { if (p.k) { const x = m.X[3 * p.n] - cx, y = m.X[3 * p.n + 1] - cy; Kz += p.k[0] * y * y + p.k[1] * x * x; Kv += p.k[2]; } });
  ok(md.ok && md.converged && md.iterations <= 8 && md.modes.every((z) => !z.rigid), tag + 'ten modes settle in a few rounds, and none is taken for a free movement', md.ok ? md.iterations : md.error);
  if (!md.ok) return;
  near(md.modes[0].f, per(3 * MOOR, w.sum), 0.002, tag + 'the slowest is the drift on the mooring, 104 s'); near(md.modes[2].f, per(Kz, Iz), 0.005, tag + 'then the turn about the upright axis on the mooring, 54 s');
  ok(md.modes.some((z) => Math.abs(z.f - per(Kv, w.sum)) < 0.005 * z.f), tag + 'and the bob on the water springs, 13.5 s, is among them', md.modes.map((z) => z.f.toFixed(4)).join(' '));
  if (tw === 'solid' || lv > 1) return;
  // the hull holds as in its own example: the centre column held, an outer column pushed
  const give = (e, d) => { const q = X.defaults(e); q.sup['Centre column'] = 'fix'; q.loads = [{ r: 'Outer column 1', k: 'f', v: 1e6, d: d }]; const z = X.run(e, q), n = e.byName['Outer column 1'].nodes; return z.ok ? n.reduce((s, i) => s + U3(z.U, i, d), 0) / n.length : NaN; }, U3 = (U, i, d) => U[6 * i] * d[0] + U[6 * i + 1] * d[1] + U[6 * i + 2] * d[2];
  [[0, 0, -1], [0, 1, 0]].forEach((d) => near(give(ex, d), give(alone, d), 1e-3, tag + 'with the centre column held, an outer column pushed along ' + d + ' gives way as on the floater alone'));
  // its own weight: the push of the water balances it, and it hardly tilts
  const c2 = X.defaults(ex); c2.g = 1; c2.loads.forEach((l) => { l.v = 0; }); const r2 = X.run(ex, c2);
  ok(r2.ok && r2.residual < 1e-6 && Math.abs(r2.load[2]) < 1e-9 * r2.gross && Math.abs(r2.U[6 * top + 2]) < 0.2, tag + 'under its own weight the push of the water balances it', r2.ok ? r2.load[2] + ' of ' + r2.gross + ', top ' + r2.U[6 * top + 2] : r2.error);
  // whatever is typed for a plate, the tower or a blade, and whatever draft is set, the ballast makes up the weight
  [[(q) => { q.mats[4].t *= 1.3; }, 20], [(q) => { q.mats[3].t *= 1.5; }, 20], [(q) => { q.mats[0].rho *= 1.4; q.mats[1].t *= 1.5; }, 20], [(q) => { q.mats[5].rho *= 1.1; q.mats[2].t *= 2; }, 17], [() => {}, 22]].forEach((k, i) => {
    const q = X.defaults(ex); k[0](q); q.draft = k[1]; X.conditions(ex, q); near(weigh(ex.model).sum, RHOW * B3.hullVolume(k[1]), 1e-9, tag + 'typed plates, tower, blades and draft, case ' + (i + 1) + ': the whole still weighs what the hull pushes away');
  });
  X.conditions(ex, X.defaults(ex)); near(weigh(ex.model).sum, w.sum, 1e-12, tag + 'and the settings it started with bring its weight back');
}));

// ---------- 5. the modes ----------
function modes(tw, lv, want) {
  const ex = X.build('turbine', lv, { ...PLAIN, tower: tw, floater: 'none' }), bc = X.conditions(ex, X.defaults(ex)), st = F.modesBegin(ex.model, bc.fix, want); let r;
  if (!st.ok) return { ok: false };
  do { r = F.modesRound(st); } while (!r);
  const res = F.modesEnd(st); return { ok: res.ok !== false, f: res.modes.map((q) => q.f), rounds: st.it, settled: st.conv };
}
{
  const b6 = modes('beam', 0, 6), s6 = modes('solid', 0, 6), s10 = modes('solid', 0, 10), b1 = modes('beam', 1, 6), s1 = modes('solid', 1, 6);
  ok(b6.ok && b6.settled && b6.rounds <= 12, 'the modes settle with the tower as beams', b6.rounds);
  ok(s6.ok && s6.settled && s6.rounds <= 25 && s10.settled && s10.rounds <= 25, 'and with the tower as solid cells, whose thin cells set the first shift far too high', s6.rounds + ' ' + s10.rounds);
  ok(s6.f.every((f, i) => Math.abs(f - s10.f[i]) < 1e-4 * s10.f[i]), 'six modes asked for are the first six of ten', s6.f.join(' ') + ' | ' + s10.f.join(' '));
  ok(b6.f.every((f, i) => Math.abs(f - s6.f[i]) < 0.01 * f), 'beams and solid cells give the same frequencies within 1 %', b6.f.join(' ') + ' | ' + s6.f.join(' '));
  ok(Math.abs(b6.f[2] - b6.f[0]) < 0.03 * b6.f[0] && b6.f[3] > 1.4 * b6.f[0], 'the first three modes are the three blades flapping, the tower follows well above', b6.f.join(' '));
  const s20 = modes('solid', 0, 20), fl = (() => { const ex = X.build('turbine', 0, { ...PLAIN, tower: 'solid', floater: 'none' }), md = X.runModes(ex, X.defaults(ex), 20); return md.ok ? md.modes.filter((q) => q.rigid).length : -1; })();
  ok(s20.settled && s10.f.every((f, i) => Math.abs(f - s20.f[i]) < 1e-4 * f) && fl === 0, 'twenty modes begin with the same ten, and none is taken for a free movement of the whole', s20.rounds + ' ' + fl);
  ok(b1.settled && s1.settled && Math.abs(b1.f[0] - 0.153) < 0.003 && Math.abs(b1.f[3] - 0.245) < 0.006 && Math.abs(s1.f[3] - b1.f[3]) < 0.003, 'on the normal mesh: blades at 0.15 Hz, the tower with its rotor near 0.25 Hz', b1.f.join(' ') + ' | ' + s1.f.join(' '));
}

// ---------- 6. on the page ----------
(async () => {
  const toast = (t) => { const e = t.doc.getElementById('toastS'); return e.hidden ? '' : e.textContent; };
  const parts = (t) => t.doc.getElementById('partsS');
  let t = H.open({ hash: '#turbine', storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, ov: 3, opt: { turbine: PLAIN } }) } }); await t.wait(10); t.frame();
  ok(t.ex().id === 'turbine' && t.ex().title === 'Wind turbine' && t.ex().opt.tower === 'beam' && t.ex().opt.floater === 'inside' && t.ex().level === 1 && t.errors.length === 0, 'the page opens on the turbine from its link, on the floater w/ internal, with the tower as beams', t.errors.join('|'));
  t.click('#bSParams'); await t.wait(10);
  ok(/9,960 shell elements/.test(t.text('meshSInfo')) && /5,820 beams/.test(t.text('meshSInfo')) && /132 springs to the ground/.test(t.text('meshSInfo')) && /58,482 unknowns/.test(t.text('meshSInfo')), 'the mesh line counts the plates and stiffeners of the hull with the turbine', t.text('meshSInfo'));
  ok(parts(t).querySelector('[data-po^="floater"].on').textContent === 'W/ internal' && t.doc.querySelectorAll('#matS [data-mat^="t"]').length === 7 && /thousand|14,5\d\d t/.test(t.text('waterSLine')) && !t.hidden('waterS'), 'Parts shows the floater, its three plate thicknesses can be typed, and Water sets its draft', t.text('waterSLine'));
  // solved on the page: the checks, the balance and the ballast in Details
  t.click('#modelS [data-xs]'); t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'on the floater w/ internal it solves on the page', toast(t)); t.frame();
  ok(t.ui().result.checks.length === 3 && t.ui().result.checks.slice(0, 2).every((q) => Math.abs(q.diff) < 1e-3) && t.errors.length === 0, 'with the drift and the tilt of a body on springs', t.errors.join('|'));
  t.click('#bSDetails'); { const b = t.text('detSBody'); ok(/The ballast inside the hull, 14,567 t in all, sits on 702 nodes and is not drawn/.test(b) && /The dark block is a mass of 631 t:/.test(b) && !/NaN|undefined|Infinity/.test(b), 'Details names the nacelle as the drawn mass and gives the ballast as one sum', b.slice(b.indexOf('The dark block'), b.indexOf('The dark block') + 160)); } t.click('#detailsS [data-xs]');
  ok(t.api().modes(6) === true && Math.abs(t.ui().modes.list[0].f - 0.00957) < 2e-5 && t.ui().modes.nRigid === 0, 'and Modes begins with the slow drift', toast(t)); t.frame(); ok(t.errors.length === 0, 'drawn without an error', t.errors.join('|'));
  // a thickness typed for the hull is the hull's: the wall of another floater does not take it
  t.click('#bSParams'); await t.wait(10); t.setInput('#matS [data-mat="t4"]', '40', 'change'); ok(Math.abs(t.cfg().mats[4].t - 0.04) < 1e-12, 'a plate of the hull can be typed');
  t.click('#partsS [data-po="floater:plates"]'); ok(t.ex().opt.floater === 'plates' && t.cfg().mats[4].name === 'Floater wall' && t.cfg().mats[4].t === 0.05, 'and the wall of the simpler hull keeps its own', JSON.stringify(t.cfg().mats[4]));
  // a page saved before this floater was there: its choice is given up once, then what is chosen holds
  const old = {}; for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); old[k] = t.win.localStorage.getItem(k); }
  { const k = Object.keys(old).filter((q) => /3s/.test(q))[0], d = JSON.parse(old[k]); d.id = 'turbine'; d.opt = { turbine: { floater: 'plates', tower: 'solid' } };
    const load = async (ov) => { if (ov) d.ov = ov; else delete d.ov; const u = H.open({ hash: '#turbine', storage: { [k]: JSON.stringify(d) } }); await u.wait(10); const o = Object.assign({}, u.ex().opt), e = u.errors.length; u.close(); return o.floater + ' ' + o.tower + ' ' + e; };
    const a = await load(0), b = await load(2), c = await load(3); ok(a === 'inside inside 0' && b === 'plates inside 0' && c === 'plates solid 0', 'a page saved before a part had its inside opens on that part w/ internal once; saved since, it keeps what was chosen', a + ' | ' + b + ' | ' + c); }
  t.click('#partsS [data-po="floater:beam"]');
  ok(/69 beams/.test(t.text('meshSInfo')) && /7 springs to the ground/.test(t.text('meshSInfo')), 'the mesh line counts the beams of the floater and its springs', t.text('meshSInfo'));
  // own weight on the page: the weight is added where the run is worked out, the push of the water comes with it
  const keep = JSON.parse(JSON.stringify(t.cfg().loads));
  t.cfg().g = 1; t.cfg().loads.forEach((l) => { l.v = 0; }); t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'afloat under its own weight alone it solves on the page', toast(t));
  { const r = t.ui().result;
  ok(r && Math.abs(r.load[2]) < 1e-6 * r.gross && r.gross > 1e8 && Math.abs(r.U[t.ex().hull.at['c0:4'] * 6 + 2]) < 0.2, 'and the push of the water balances the weight there too', r ? r.load[2] + ' of ' + r.gross : '');
  }
  t.cfg().g = 0; t.cfg().loads = keep; t.api().edit && t.api().edit();
  t.click('#partsS [data-po="floater:none"]');
  ok(t.ex().opt.floater === 'none' && t.cfg().sup['Tower foot'] === 'fix', 'a tap on None takes the floater away and holds the foot of the tower');
  const rows = Array.from(parts(t).querySelectorAll('.part')).map((r) => r.firstChild.textContent + ':' + (r.querySelector('b') ? r.querySelector('b').textContent : Array.from(r.querySelectorAll('button')).map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('/')));
  ok(!parts(t).hidden && rows.join() === 'Shaft:Beam,Nacelle:Mass,Blades:W/ internal/Plates*,Hub:W/ internal/Solid block*,Tower:W/ internal/Beam*/Solid cells,Floater:W/ internal/Beam/Plates/Solid cells/None*', 'the sheet lists the parts, each with its kind of element or its choices', rows.join());
  ok(/3,456 shell elements/.test(t.text('meshSInfo')) && /18 beams/.test(t.text('meshSInfo')) && /192 solid cells/.test(t.text('meshSInfo')) && /1 mass/.test(t.text('meshSInfo')), 'the mesh line counts plates, beams, solid cells and the mass', t.text('meshSInfo'));
  ok(t.doc.querySelectorAll('#matS [data-mat^="t"]').length === 4 && /Tower wall at the foot/.test(t.doc.getElementById('matS').textContent), 'the wall of the tower can be typed');
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'it solves on the page');
  let r = t.ui().result; t.frame();
  ok(r.checks.length === 2 && Math.abs(r.checks[0].diff) < 0.01 && Math.abs(r.checks[1].diff) < 0.04 && t.errors.length === 0, 'with its two checks', t.errors.join('|'));
  t.click('#bSDetails'); let body = t.text('detSBody');
  ok(/Movement of the tower top/.test(body) && /Movement of the blade tips against the hub/.test(body) && /Beams and other parts/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details shows them, and the beams');
  t.click('#detailsS [data-xs]');
  // the tower as solid cells: the model is built again, the result follows, the choice is kept
  t.click('#bSParams'); await t.wait(10);
  t.click('#partsS [data-po="tower:solid"]');
  ok(t.ex().opt.tower === 'solid' && t.S().opt.turbine.tower === 'solid' && /1,152 solid cells/.test(t.text('meshSInfo')) && /2 beams,/.test(t.text('meshSInfo')), 'a tap on Solid cells builds the tower in cells', t.text('meshSInfo'));
  ok(parts(t).querySelector('[data-po^="tower"].on').textContent === 'Solid cells' && t.doc.querySelectorAll('#matS [data-mat^="t"]').length === 3 && t.cfg().mats.length === 4, 'the button shows it, and the wall of the tower is no longer typed');
  ok(await until(() => !!t.ui().result && !t.api().busy()), 'the result on show is worked out again');
  r = t.ui().result; t.click('#modelS [data-xs]'); t.frame();
  ok(r.checks.length === 2 && Math.abs(r.checks[0].diff) < 0.015 && r.solid6 && t.cfg().sup['Tower foot'] === 'fix' && t.cfg().loads.filter((l) => l.v).length === 3 && t.errors.length === 0, 'with the same supports and loads, and the check of the tower top', t.errors.join('|'));
  t.click('#bSDetails'); body = t.text('detSBody');
  ok(/1,152 solid cells/.test(body) && /Stress in the solid cells \(von Mises\)/.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details counts the cells of hub and tower');
  t.click('#detailsS [data-xs]');
  t.api().level(0); await until(() => !!t.ui().result && !t.api().busy());
  ok(t.ex().opt.tower === 'solid' && t.ex().level === 0 && t.ex().model.solids.conn.length / 8 === 24 + 384, 'another mesh keeps the choice');
  ok(t.api().modes(6) === true && t.ui().mode === 'modes' && Math.abs(t.ui().modes.list[0].f - 0.151) < 0.003 && Math.abs(t.ui().modes.list[3].f - 0.245) < 0.006, 'Modes gives the flapping blades and the tower', toast(t) + ' ' + (t.ui().modes ? t.ui().modes.list.map((q) => q.f.toFixed(3)).join(' ') : ''));
  t.frame(); ok(t.errors.length === 0, 'and draws them', t.errors.join('|'));
  // the choice comes back with the page
  const store = {}; for (let i = 0; i < t.win.localStorage.length; i++) { const k = t.win.localStorage.key(i); store[k] = t.win.localStorage.getItem(k); }
  t.close();
  t = H.open({ hash: '#turbine', storage: store }); await t.wait(10); t.frame();
  ok(t.ex().opt.tower === 'solid' && t.ex().opt.floater === 'none' && t.errors.length === 0, 'the page comes back with the tower and the floater as they were left', t.errors.join('|'));
  t.click('#bSParams'); await t.wait(10); t.click('#partsS [data-po="tower:beam"]');
  ok(t.ex().opt.tower === 'beam' && t.ex().model.lines.filter((l) => l.kind === 'beam').length === 10 && toast(t) === '', 'and goes back to beams at a tap, with nothing lost and nothing said');
  // a wall typed for the tower is kept while the tower is cells; a load on the beams has no place on the cells, and the page says so
  t.setInput('#matS [data-mat="t3"]', '80', 'change');
  t.cfg().loads.push({ r: 'Tower', k: 'f', v: 1e3, d: [0, 1, 0] }); t.api().changed(2);
  t.click('#partsS [data-po="tower:solid"]');
  ok(t.cfg().mats[3].t === 0.08 && !t.cfg().loads.some((l) => l.r === 'Tower') && /One load or support was taken off/.test(toast(t)), 'a load on the tower beams is taken off with a word, the typed wall stays', toast(t) + ' ' + t.cfg().mats[3].t);
  t.click('#partsS [data-po="tower:beam"]');
  ok(t.cfg().mats[3].t === 0.08 && /80/.test(t.doc.querySelector('#matS [data-mat="t3"]').value), 'and counts again when the tower is beams');
  // a part built anew that cannot take the hold it had gets its own back, so the model is never left with nothing held
  {
    const ex0 = t.ex(), foot = ex0.byName['Tower foot'], kinds = ['pin', 'roll', 'sym'].filter((k) => X.supportOf(foot, k));
    if (ex0.opt.tower === 'solid' && kinds.length) {
      t.cfg().sup['Tower foot'] = kinds[0]; t.click('#partsS [data-po="tower:beam"]');
      ok(Object.keys(t.cfg().sup).length >= 1 && t.cfg().sup['Tower foot'], 'a tower built anew keeps its foot held when it cannot take the hold it had', JSON.stringify(t.cfg().sup));
      t.click('#partsS [data-po="tower:solid"]');
    }
  }
  // afloat again: the checks of a body on springs, the springs in the balance, and the slow modes on show
  t.click('#partsS [data-po="floater:beam"]');
  ok(t.ex().opt.floater === 'beam' && !t.cfg().sup['Tower foot'] && /7 springs to the ground/.test(t.text('meshSInfo')), 'a tap on Beam puts the floater back', t.text('meshSInfo'));
  t.click('#modelS [data-xs]');
  t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'afloat it solves on the page', toast(t));
  r = t.ui().result; t.frame();
  ok(r && r.checks.length === 3 && Math.abs(r.checks[0].diff) < 1e-3 && Math.abs(r.checks[1].diff) < 1e-3 && t.errors.length === 0, 'with the drift and the tilt of a body on springs', t.errors.join('|'));
  t.click('#bSDetails'); body = t.text('detSBody');
  ok(/Drift of the floater along the wind/.test(body) && /Carried by supports/.test(body) && /Y6\.006\.00/.test(body.replace(/\s+/g, '')) && !/NaN|undefined|Infinity/.test(body), 'Details shows them, and the springs carrying the thrust', body.slice(body.indexOf('Loads and supports'), body.indexOf('Loads and supports') + 120));
  t.click('#detailsS [data-xs]');
  ok(t.api().modes(10) === true && t.ui().mode === 'modes' && Math.abs(t.ui().modes.list[0].f - 0.0096) < 0.0004 && t.ui().modes.list.length === 10 && t.ui().modes.nRigid === 0, 'Modes shows ten modes, the slow drift on the mooring first', toast(t) + ' ' + (t.ui().modes ? t.ui().modes.list.map((z) => z.f.toFixed(4)).join(' ') : ''));
  t.frame(); ok(t.errors.length === 0, 'and draws it', t.errors.join('|'));
  // the floater as plates on the page
  t.click('#partsS [data-po="floater:plates"]');
  ok(t.ex().opt.floater === 'plates' && /Floater wall/.test(t.text('matS')) && /stiff links/.test(t.text('meshSInfo')) && t.errors.length === 0, 'a tap on Plates meshes the floater, with a wall of its own to type', t.text('meshSInfo') + t.errors.join('|'));
  t.click('#modelS [data-xs]'); t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'on plates it solves on the page', toast(t));
  ok(t.ui().result && t.ui().result.checks.length === 3 && Math.abs(t.ui().result.checks[0].diff) < 1e-3 && Math.abs(t.ui().result.checks[1].diff) < 1e-3, 'with the same drift and tilt');
  t.frame(); ok(t.errors.length === 0, 'and draws it', t.errors.join('|'));
  // the floater as solid cells on the page
  t.click('#bSParams'); await t.wait(10); t.click('#partsS [data-po="floater:solid"]');
  { const nSol = t.ex().model.solids.conn.length / 8, hub = [24, 192, 450][t.ex().level], hullC = [1797, 2616, 7272][t.ex().level], twr = t.ex().opt.tower === 'solid' ? [384, 960, 1920][t.ex().level] : 0;
    ok(t.ex().opt.floater === 'solid' && nSol === hub + twr + hullC && t.text('meshSInfo').indexOf(nSol.toLocaleString('en-US') + ' solid cells') >= 0 && !/Floater wall thickness/.test(t.text('matS')) && t.errors.length === 0, 'a tap on Solid cells meshes the floater in cells, and its wall is not typed', t.text('meshSInfo') + t.errors.join('|'));
  }
  t.click('#modelS [data-xs]'); ok(await until(() => !!t.ui().result && !t.api().busy()), 'on solid cells it solves on the page', toast(t));
  ok(t.ui().result && t.ui().result.checks.length === 3 && Math.abs(t.ui().result.checks[0].diff) < 1e-3 && Math.abs(t.ui().result.checks[1].diff) < 1e-3, 'with the same drift and tilt');
  t.frame(); ok(t.errors.length === 0, 'and draws the hull by the faces of its cells', t.errors.join('|'));
  t.click('#bSDetails'); body = t.text('detSBody');
  ok(/solid cells/i.test(body) && !/NaN|undefined|Infinity/.test(body), 'Details names the solid cells and shows no broken number', body.slice(0, 200));
  t.click('#detailsS [data-xs]');
  ok(t.api().modes(10) === true && t.ui().modes.list.length === 10 && Math.abs(t.ui().modes.list[0].f - 0.0096) < 0.0004, 'and its modes begin with the slow drift', toast(t));
  t.frame(); ok(t.errors.length === 0, 'drawn without an error', t.errors.join('|'));
  t.click('#bSParams'); await t.wait(10); t.click('#partsS [data-po="floater:beam"]'); t.click('#modelS [data-xs]');
  ok(t.ex().opt.floater === 'beam' && t.cfg().mats.length === 4 && t.ex().model.solids.mat.length === 2, 'a tap on Beam brings the frame back');
  // a column held fast: the checks of a floating body step aside, and it still solves
  t.cfg().sup['Centre column'] = 'fix'; t.api().solve(); ok(await until(() => !!t.ui().result && !t.api().busy()), 'with the centre column held it solves', toast(t));
  ok(t.ui().result && t.ui().result.checks.length === 0 && Math.abs(t.ui().result.U[t.ex().hull.at['c0:4'] * 6 + 1]) < 1e-12, 'and the column stays where it is');
  delete t.cfg().sup['Centre column'];
  t.api().pick('plate'); await t.wait(10);
  ok(parts(t).hidden && parts(t).innerHTML === '', 'an example of one part shows no list of parts');
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + (e && e.stack || e)); process.exit(1); });
