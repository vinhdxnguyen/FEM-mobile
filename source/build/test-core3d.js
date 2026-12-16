/* Checks of the 3D core against closed-form results. Run: node test-core3d.js */
'use strict';
var path = require('path');
var F = require(path.join(__dirname, '..', 'src', 'core3d.js'));
var pass = 0, failn = 0, PI = Math.PI;
function ok(name, cond, extra) { if (cond) pass++; else failn++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); }
function close(name, got, want, tol) { var e = Math.abs(got - want) / Math.max(1e-300, Math.abs(want)); ok(name, e <= (tol || 1e-9), 'got ' + got.toPrecision(8) + ' want ' + want.toPrecision(8) + ' rel ' + e.toExponential(2)); }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function unit(a) { var n = Math.sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; }
var CL = [1, 1, 1, 1, 1, 1];

var E = 200e9, G = 79.3e9;

/* 1. cantilever in a skew direction, load in each local plane, with shear */
(function () {
  var s = F.box(0.3, 0.5, 0.02), L = 3, ex = unit([1, 2, 2]), vref = [0, 0, 1];
  var ey = unit(cross(vref, ex)), ez = cross(ex, ey), P = 1e4, n = 4, nodes = [], elems = [], i;
  for (i = 0; i <= n; i++) nodes.push({ x: ex[0] * L * i / n, y: ex[1] * L * i / n, z: ex[2] * L * i / n });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0, vref: vref });
  function run(dir) {
    var m = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: n, f: [P * dir[0], P * dir[1], P * dir[2], 0, 0, 0] }] };
    var r = F.solve(m); if (!r.ok) throw new Error(r.msg);
    return { d: dot([r.U[6 * n], r.U[6 * n + 1], r.U[6 * n + 2]], dir), r: r };
  }
  var a = run(ez), b = run(ey), c = run(ex);
  close('cantilever, load along local z (Iy, Asz)', a.d, P * L * L * L / (3 * E * s.Iy) + P * L / (G * s.Asz));
  close('cantilever, load along local y (Iz, Asy)', b.d, P * L * L * L / (3 * E * s.Iz) + P * L / (G * s.Asy));
  close('cantilever, axial', c.d, P * L / (E * s.A));
  close('cantilever, fixing moment', a.r.memberForces[0].M, P * L, 1e-9);
  var rr = a.r.reactions[0].r; close('cantilever, reaction balances load', Math.hypot(rr[0] + P * ez[0], rr[1] + P * ez[1], rr[2] + P * ez[2]) + P, P, 1e-9);
  /* one element only: the Timoshenko element is exact for end loads */
  var m1 = { nodes: [nodes[0], nodes[n]], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: vref }], secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [P * ez[0], P * ez[1], P * ez[2], 0, 0, 0] }] };
  var r1 = F.solve(m1); close('cantilever, one element is exact', dot([r1.U[6], r1.U[7], r1.U[8]], ez), P * L * L * L / (3 * E * s.Iy) + P * L / (G * s.Asz));
  /* midpoint of the one-element solution from the interpolation */
  var mid = F.field(r1.P[0], r1.U, 0.5), xm = L / 2;
  close('interpolated deflection at mid-length', dot(mid, ez), P * xm * xm * (3 * L - xm) / (6 * E * s.Iy) + P * xm / (G * s.Asz));
  /* uniform load on the cantilever */
  var w = 2e3, m2 = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [], dloads: [{ member: 0, w: [w * ez[0], w * ez[1], w * ez[2]] }] };
  var r2 = F.solve(m2); close('cantilever, uniform load', dot([r2.U[6 * n], r2.U[6 * n + 1], r2.U[6 * n + 2]], ez), w * Math.pow(L, 4) / (8 * E * s.Iy) + w * L * L / (2 * G * s.Asz));
  close('cantilever, uniform load fixing moment', r2.memberForces[0].M, w * L * L / 2);
})();

/* 2. rigid arm beyond a flexible cantilever */
(function () {
  var s = F.tube(0.4, 0.01), L = 2.5, a = 1.2, P = 5e3;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: L + a, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0, rb: [-a, 0, 0], vref: [0, 0, 1] }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [0, 0, -P, 0, 0, 0] }] };
  var r = F.solve(m), EI = E * s.Iy;
  close('rigid arm beyond a cantilever', -r.U[8], P * L * L * L / (3 * EI) + P * a * L * L / EI + P * a * a * L / EI + P * L / (G * s.Asz));
  close('rigid arm, moment at the wall', r.memberForces[0].M, P * (L + a));
})();

/* 3. L-bracket with torsion */
(function () {
  var s = F.tube(0.3, 0.012), a = 2, b = 1.5, P = 3e3;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: a, y: 0, z: 0 }, { x: a, y: b, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0 }, { a: 1, b: 2, sec: 0, member: 1 }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }], loads: [{ n: 2, f: [0, 0, -P, 0, 0, 0] }] };
  var r = F.solve(m), EI = E * s.Iy;
  close('L-bracket tip deflection (bending, torsion, shear)', -r.U[14], P * a * a * a / (3 * EI) + P * b * b * b / (3 * EI) + P * b * b * a / (G * s.J) + P * (a + b) / (G * s.Asz));
  close('L-bracket torque in the first leg', r.memberForces[0].T, P * b);
})();

/* 4. sway stiffness of a column fixed against rotation at both ends */
(function () {
  var s = F.tube(12.5, 0.05), L = 7, P = 1e6;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: L }], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: [1, 0, 0] }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }, { n: 1, fix: [0, 0, 1, 1, 1, 1] }], loads: [{ n: 1, f: [P, 0, 0, 0, 0, 0] }] };
  var r = F.solve(m), phi = 12 * E * s.Iy / (G * s.Asy * L * L);
  close('sway stiffness 12EI/(L^3(1+phi))', P / r.U[6], 12 * E * s.Iy / (L * L * L * (1 + phi)));
  ok('shear matters for this stocky column (phi = ' + phi.toFixed(2) + ')', phi > 1);
})();

/* 5. floater: published checks, rigid-body modes, symmetry, balance */
(function () {
  var fl = F.floater({ E: 210e9, G: 80.77e9 });
  console.log('     floater: ' + fl.nodes.length + ' nodes, ' + fl.elems.length + ' elements');
  close('hull volume below the waterline vs published 20,206 m3', F.hullVolume(), 20206, 2e-4);
  var mass = F.steelMass(fl); ok('steel mass within 3% of published 3,914 t: ' + (mass / 1000).toFixed(0) + ' t', Math.abs(mass / 3.914e6 - 1) < 0.03);
  /* K * rigid body = 0 : solve with supports nowhere is refused, so test through a statically determinate hold */
  var P = F.prep(fl), N = fl.nodes.length, ND = 6 * N;
  var K = new Float64Array(ND * ND);
  P.forEach(function (p) {
    for (var a = 0; a < 12; a++) for (var b = 0; b < 12; b++) { var s = 0; for (var i = 0; i < 12; i++) for (var j = 0; j < 12; j++) s += p.B[i * 12 + a] * p.kl[i * 12 + j] * p.B[j * 12 + b]; K[p.dof[a] * ND + p.dof[b]] += s; }
  });
  var worst = 0, kmax = 0, d, i, j;
  for (i = 0; i < ND; i++) kmax = Math.max(kmax, K[i * ND + i]);
  for (d = 0; d < 6; d++) {
    var v = new Float64Array(ND);
    for (i = 0; i < N; i++) { var n = fl.nodes[i], e = [0, 0, 0]; e[d % 3] = 1; if (d < 3) { v[6 * i + d] = 1; } else { var c = cross(e, [n.x, n.y, n.z]); v[6 * i] = c[0]; v[6 * i + 1] = c[1]; v[6 * i + 2] = c[2]; v[6 * i + d] = 1; } }
    for (i = 0; i < ND; i++) { var s2 = 0; for (j = 0; j < ND; j++) s2 += K[i * ND + j] * v[j]; worst = Math.max(worst, Math.abs(s2)); }
  }
  ok('K times the six rigid-body motions is zero (' + (worst / kmax).toExponential(1) + ' of the largest stiffness)', worst / kmax < 1e-9);

  /* quay: pins at the three outer keels, self weight; vertical reactions equal by symmetry and sum to the weight */
  fl.supports = [1, 2, 3].map(function (c) { return { n: fl.col[c][0], fix: [1, 1, 1, 0, 0, 0] }; });
  fl.gravity = 9.81;
  var r = F.solve(fl); ok('quay case solves', r.ok, r.msg || '');
  var rz = r.reactions.map(function (q) { return q.r[2]; });
  close('quay: reactions sum to the steel weight', rz[0] + rz[1] + rz[2], mass * 9.81, 1e-9);
  close('quay: three equal reactions', rz[0], rz[1], 1e-8); close('quay: three equal reactions (2)', rz[1], rz[2], 1e-8);
  var c0 = fl.col[0][6]; ok('quay: centre column moves straight down', Math.abs(r.U[6 * c0]) < 1e-9 && Math.abs(r.U[6 * c0 + 1]) < 1e-9 && r.U[6 * c0 + 2] < 0, 'uz ' + (r.U[6 * c0 + 2] * 1000).toFixed(2) + ' mm');
  var sN = [0, 1, 2].map(function (k) { return r.memberForces[fl.members.filter(function (m) { return m.type === 'strut' && m.idx === k; })[0].id].N; });
  close('quay: equal strut forces', sN[0], sN[1], 1e-7); close('quay: equal strut forces (2)', sN[1], sN[2], 1e-7);
  console.log('     quay: strut force ' + (sN[0] / 1e6).toFixed(3) + ' MN, largest sag ' + (Math.min.apply(null, Array.from(r.U).filter(function (v, q) { return q % 6 === 2; })) * 1000).toFixed(2) + ' mm');

  /* unstable models are refused, not solved */
  fl.supports = [{ n: fl.col[0][0], fix: [1, 1, 1, 0, 0, 0] }];
  var u = F.solve(fl); ok('one pin is refused as unstable', !u.ok && u.error === 'unstable');
  fl.supports = [0, 1, 2, 3].map(function (c) { var k = [0, 0, F.waterSpring(c), 0, 0, 0]; return { n: fl.col[c][4], k: k }; });
  u = F.solve(fl); ok('water springs alone are refused (free to drift and yaw)', !u.ok && u.error === 'unstable');
  fl.supports = []; u = F.solve(fl); ok('no supports is refused', !u.ok && u.error === 'nosupport');
})();

/* 6. the reviewer's cross-check: thrust 2.4 MN and 324 MN.m at the tower base, afloat */
(function () {
  var fl = F.floater({ E: 210e9, G: 80.77e9 });
  fl.supports = [0, 1, 2, 3].map(function (c) { return { n: fl.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; });
  fl.supports.push({ n: fl.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  fl.loads = [{ n: fl.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r = F.solve(fl); ok('thrust afloat solves', r.ok, r.msg || '');
  var by = {}; fl.members.forEach(function (m) { by[m.type + m.idx] = r.memberForces[m.id]; });
  console.log('     struts N (MN): ' + [0, 1, 2].map(function (k) { return (by['strut' + k].N / 1e6).toFixed(2); }).join(' / ') + '   reviewer: +4.85 / -2.32 / -2.32');
  console.log('     pontoon M (MN.m): ' + [0, 1, 2].map(function (k) { return (by['pon' + k].M / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 93 / 46 / 46');
  console.log('     pontoon nominal stress (MPa): ' + [0, 1, 2].map(function (k) { return (by['pon' + k].sig / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 18');
  var fit = F.rigidFit(fl.nodes, r.U), mx = 0, me = 0, i;
  for (i = 0; i < fl.nodes.length; i++) { mx = Math.max(mx, Math.hypot(r.U[6 * i], r.U[6 * i + 1], r.U[6 * i + 2])); me = Math.max(me, Math.hypot(fit.U[6 * i], fit.U[6 * i + 1], fit.U[6 * i + 2])); }
  console.log('     pitch ' + (fit.r[1] * 180 / PI).toFixed(2) + ' deg, largest movement ' + mx.toFixed(2) + ' m, elastic part ' + (me * 1000).toFixed(1) + ' mm   reviewer: 4.5 deg, 4.1 m, 24 mm');
  ok('strut 1 force within 10% of the reviewer', Math.abs(by.strut0.N / 4.85e6 - 1) < 0.1);
  ok('strut 2 force within 10% of the reviewer', Math.abs(by.strut1.N / -2.32e6 - 1) < 0.1);
  var root = [0, 1, 2].map(function (k) { var m = fl.members.filter(function (q) { return q.type === 'pon' && q.idx === k; })[0], f = r.P[m.elems[0]].f; return Math.hypot(f[4], f[5]); });
  console.log('     pontoon M at the centre column (MN.m): ' + root.map(function (v) { return (v / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 93 / 46 / 46');
  ok('pontoon 1 root moment within 3% of the reviewer', Math.abs(root[0] / 93e6 - 1) < 0.03);
  ok('pontoon 2 root moment within 3% of the reviewer', Math.abs(root[1] / 46e6 - 1) < 0.03);
  close('struts 2 and 3 equal', by.strut1.N, by.strut2.N, 1e-6);
  /* hand check of the heel: moment about y over the waterplane stiffness */
  var kth = 0; [1, 2, 3].forEach(function (c) { var x = fl.nodes[fl.col[c][4]].x; kth += F.waterSpring(c) * x * x; });
  var Mtot = 324e6 + 2.4e6 * (15 - (-14));
  close('pitch angle vs M / sum(k x^2)', fit.r[1], Mtot / kth, 0.02);
  ok('vertical reactions sum to zero (' + r.sums.r[2].toExponential(1) + ' N)', Math.abs(r.sums.r[2]) < 1e-6 * 2.4e6);
  close('horizontal reaction balances the thrust', -r.sums.r[0], 2.4e6, 1e-9);

  /* without struts, and without rigid joint zones */
  var f2 = F.floater({ E: 210e9, G: 80.77e9, struts: false }); f2.supports = [0, 1, 2, 3].map(function (c) { return { n: f2.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; }); f2.supports.push({ n: f2.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  f2.loads = [{ n: f2.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r2 = F.solve(f2); console.log('     no struts: pontoon 1 M ' + (r2.memberForces[f2.members.filter(function (m) { return m.type === 'pon'; })[0].id].M / 1e6).toFixed(0) + ' MN.m   reviewer: 244');
  var f3 = F.floater({ E: 210e9, G: 80.77e9, rigid: false }); f3.supports = [0, 1, 2, 3].map(function (c) { return { n: f3.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; }); f3.supports.push({ n: f3.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  f3.loads = [{ n: f3.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r3 = F.solve(f3); console.log('     no rigid zones: pontoon 1 M ' + (r3.memberForces[f3.members.filter(function (m) { return m.type === 'pon'; })[0].id].M / 1e6).toFixed(0) + ' MN.m   reviewer: 126');
})();

/* 7. vibration: free-free beam, cantilever, and the dry floater */
(function () {
  var s = F.tube(0.2, 0.008), L = 6, n = 12, nodes = [], elems = [], i, rho = 7850;
  for (i = 0; i <= n; i++) nodes.push({ x: L * i / n, y: 0, z: 0 });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0 });
  var sNoShear = Object.assign({}, s, { Asy: 0, Asz: 0 });
  var m = { nodes: nodes, elems: elems, secs: [sNoShear], E: E, G: G, rho: rho, supports: [] };
  var r = F.modes(m, 10); ok('free-free modes solve', r.ok, r.msg || '');
  var nr = r.modes.filter(function (q) { return q.rigid; }).length; ok('six free-body modes found: ' + nr, nr === 6);
  var f1 = r.modes[6].f, ref = 4.730041 * 4.730041 / (2 * PI * L * L) * Math.sqrt(E * s.Iy / (rho * s.A));
  /* rotary inertia lowers it slightly; slender tube so within 0.5% */
  close('free-free beam first bending frequency', f1, ref, 5e-3);
  close('mode mass total equals the beam mass', r.mass, rho * s.A * L, 1e-12);
  m.supports = [{ n: 0, fix: CL }];
  var rc = F.modes(m, 4), refc = 1.875104 * 1.875104 / (2 * PI * L * L) * Math.sqrt(E * s.Iy / (rho * s.A));
  close('cantilever first frequency', rc.modes[0].f, refc, 2e-3);
  ok('cantilever has no free-body mode', !rc.modes[0].rigid);
  /* peak = largest node movement of the shape at unit modal mass; for a slender uniform beam the first bending mode of a cantilever and of a free beam both carry a quarter of the mass */
  var mb = rho * s.A * L;
  close('cantilever: modal mass from the peak is a quarter of the beam mass', 1 / (rc.modes[0].peak * rc.modes[0].peak) / mb, 0.25, 1e-2);
  close('free beam: modal mass from the peak is a quarter of the beam mass', 1 / (r.modes[6].peak * r.modes[6].peak) / mb, 0.25, 1e-2);
  ok('every mode reports a peak', r.modes.every(function (q) { return q.peak > 0 && isFinite(q.peak); }));

  var fl = F.floater({ E: 210e9, G: 80.77e9 }), t0 = Date.now();
  var rf = F.modes(fl, 14), dt = Date.now() - t0;
  var el = rf.modes.filter(function (q) { return !q.rigid; }).map(function (q) { return q.f.toFixed(2); });
  console.log('     dry floater, free in space: ' + rf.modes.filter(function (q) { return q.rigid; }).length + ' free-body modes, then ' + el.join(', ') + ' Hz   (' + dt + ' ms, ' + rf.iterations + ' iterations)   reviewer: 2.62 pair, 3.41-3.50, 4.2, 4.6');
  ok('floater has six free-body modes', rf.modes.filter(function (q) { return q.rigid; }).length === 6);
  ok('first hull mode near the reviewer 2.62 Hz', Math.abs(rf.modes[6].f / 2.62 - 1) < 0.1);
  ok('first two hull modes are a pair', Math.abs(rf.modes[6].f / rf.modes[7].f - 1) < 1e-4);
})();

/* 8. drawing surface */
(function () {
  var fl = F.floater(), sk = F.skin(fl);
  console.log('     surface: ' + sk.V.length + ' vertices, ' + sk.faces.length + ' faces, ' + sk.lines.length + ' strut pieces, ' + sk.stations.length + ' stations');
  /* a rigid-body motion of the whole model moves every vertex rigidly */
  var U = new Float64Array(6 * fl.nodes.length), w = [0.01, -0.02, 0.015], t = [0.3, -0.1, 0.2];
  fl.nodes.forEach(function (n, i) { var c = cross(w, [n.x, n.y, n.z]); U[6 * i] = t[0] + c[0]; U[6 * i + 1] = t[1] + c[1]; U[6 * i + 2] = t[2] + c[2]; U[6 * i + 3] = w[0]; U[6 * i + 4] = w[1]; U[6 * i + 5] = w[2]; });
  var D = F.skinMotion(sk, U), worst = 0;
  sk.V.forEach(function (p, i) { var c = cross(w, p); worst = Math.max(worst, Math.hypot(D[3 * i] - t[0] - c[0], D[3 * i + 1] - t[1] - c[1], D[3 * i + 2] - t[2] - c[2])); });
  ok('surface follows a rigid-body motion exactly (' + worst.toExponential(1) + ' m)', worst < 1e-12);
  /* every face faces outwards: its normal points away from the member axis; closed-volume check by the divergence theorem */
  var vol = 0;
  sk.faces.forEach(function (f) { for (var q = 1; q < f.v.length - 1; q++) { var a = sk.V[f.v[0]], b = sk.V[f.v[q]], c = sk.V[f.v[q + 1]]; vol += dot(a, cross(b, c)) / 6; } });
  /* the cuts round the outer columns and the underside of the centre column are hidden joints with no faces: add them back by hand */
  var G = F.GEO, hidden = 3 * (2 * G.R - PI * G.ro) * G.ro * G.ph / 3 + (-(G.zk + G.ph)) * 20 / 2 * Math.sin(2 * PI / 20) * G.rc * G.rc / 3;
  console.log('     volume enclosed by the drawn faces: ' + (vol + hidden).toFixed(0) + ' m3 (solid outer shape on the drawing: 26,986; the drawn columns are 20-sided)');
  ok('drawn faces close a volume within 1.5% of the drawing', Math.abs((vol + hidden) / 26985.82 - 1) < 0.015);
})();

/* 9. points raised by the independent review */
(function () {
  /* largest stress in a round tube: the two bending moments add as a resultant, whatever the direction of the load */
  var s = F.tube(1.2, 0.02), L = 6, P = 4e4, c = Math.SQRT1_2;
  function tip(f) { var r = F.solve({ nodes: [{ x: 0, y: 0, z: 0 }, { x: L, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0 }], secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: f }] }); return r.memberForces[0]; }
  var a = tip([0, 0, -P, 0, 0, 0]), b = tip([0, P * c, -P * c, 0, 0, 0]), want = P * L * 0.6 / s.Iy;
  close('tube stress, load along one axis', a.sig, want);
  close('tube stress, same load turned 45 degrees gives the same stress', b.sig, want);
  var sb = F.box(0.4, 0.6, 0.02);
  var rb = F.solve({ nodes: [{ x: 0, y: 0, z: 0 }, { x: L, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: [0, 0, 1] }], secs: [sb], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [0, P, -P, 0, 0, 0] }] });
  close('box stress, corner value with bending about both axes', rb.memberForces[0].sig, P * L * sb.cz / sb.Iy + P * L * sb.cy / sb.Iz);
  /* sign of the axial force: pull is plus, push is minus */
  close('axial force, pull is plus', tip([P, 0, 0, 0, 0, 0]).N, P);
  close('axial force, push is minus', tip([-P, 0, 0, 0, 0, 0]).N, -P);

  /* a rigid block on three springs: a load at a known point gives a known sinking and tilt */
  var k = 2e6, R = 3, big = F.tube(2, 0.5), nodes = [{ x: 0, y: 0, z: 0 }], elems = [], sup = [], q;
  for (q = 0; q < 3; q++) { var an = 2 * PI * q / 3; nodes.push({ x: R * Math.cos(an), y: R * Math.sin(an), z: 0 }); elems.push({ a: 0, b: q + 1, sec: 0, member: q }); sup.push({ n: q + 1, k: [0, 0, k, 0, 0, 0] }); }
  sup.push({ n: 0, fix: [1, 1, 0, 0, 0, 1] });
  var W = 9e4, Mo = 6e4, rs = F.solve({ nodes: nodes, elems: elems, secs: [big], E: E * 1e4, G: G * 1e4, rho: 7850, supports: sup, loads: [{ n: 0, f: [0, 0, -W, 0, Mo, 0] }] });
  ok('block on three springs solves', rs.ok, rs.msg);
  close('block on springs sinks by W / 3k', -rs.U[2], W / (3 * k), 1e-6);
  close('block on springs tilts by M / (k sum x^2)', rs.U[4], Mo / (k * 1.5 * R * R), 1e-6);
  close('springs carry the weight (block 10,000 times stiffer than steel, so to 1e-6)', rs.sums.r[2], W, 1e-6);
  /* the rigid-body fit recovers a known movement and leaves nothing over */
  var fl = F.floater(), U = new Float64Array(6 * fl.nodes.length), w = [0.004, -0.007, 0.002], t = [0.5, -0.2, 0.1], cg = [0, 0, 0];
  fl.nodes.forEach(function (n) { cg[0] += n.x / fl.nodes.length; cg[1] += n.y / fl.nodes.length; cg[2] += n.z / fl.nodes.length; });
  fl.nodes.forEach(function (n, i) { var cr = cross(w, [n.x - cg[0], n.y - cg[1], n.z - cg[2]]); for (var d = 0; d < 3; d++) { U[6 * i + d] = t[d] + cr[d]; U[6 * i + 3 + d] = w[d]; } });
  var fit = F.rigidFit(fl.nodes, U), worst = 0;
  for (q = 0; q < U.length; q++) worst = Math.max(worst, Math.abs(fit.U[q]));
  ok('rigid-body fit recovers a known movement (left over ' + worst.toExponential(1) + ')', worst < 1e-12 && Math.hypot(fit.t[0] - t[0], fit.t[1] - t[1], fit.t[2] - t[2]) < 1e-12 && Math.hypot(fit.r[0] - w[0], fit.r[1] - w[1], fit.r[2] - w[2]) < 1e-12);

  /* steel is not counted twice when the joints are not rigid */
  close('steel mass, rigid joints', F.steelMass(F.floater()) / 1e3, 3958.0, 2e-5);
  close('steel mass, joints not rigid', F.steelMass(F.floater({ rigid: false })) / 1e3, F.steelMass(F.floater()) / 1e3, 1e-9);
  var mr = F.modes(F.floater({ rigid: false }), 8);
  close('mode mass total, joints not rigid', mr.mass / 1e3, F.steelMass(F.floater()) / 1e3, 1e-9);

  /* free-body modes are told apart from real ones at extreme material values too */
  [[200e9, 79.3e9], [200e9, 0.5e9], [1000e9, 400e9], [1e9, 0.4e9], [200e9, 5e9], [70e9, 26e9]].forEach(function (eg) {
    var m = F.floater({ E: eg[0], G: eg[1] }), r = F.modes(m, 14), nr = r.modes.filter(function (x) { return x.rigid; }).length, el = r.modes.filter(function (x) { return !x.rigid; });
    ok('E ' + eg[0] / 1e9 + ' GPa, G ' + eg[1] / 1e9 + ' GPa: six free-body modes and ' + el.length + ' real ones from ' + (el[0] ? el[0].f.toPrecision(3) : '-') + ' Hz', nr === 6 && el.length >= 8 && el[0].f > 0);
  });
})();

/* 10. mass matrix with shear: stocky pinned-pinned tube against the closed-form Timoshenko frequency */
(function () {
  var s = F.tube(12.5, 0.05), L = 35, n = 16, rho = 7850, nodes = [], elems = [], i;
  for (i = 0; i <= n; i++) nodes.push({ x: L * i / n, y: 0, z: 0 });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0 });
  var m = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: rho, supports: [{ n: 0, fix: [1, 1, 1, 1, 0, 0] }, { n: n, fix: [0, 1, 1, 0, 0, 0] }] };
  var r = F.modes(m, 6), k = PI / L, kg = G * s.Asz;
  var A2 = rho * rho * s.Iy * s.A / kg, B2 = rho * s.A + rho * s.Iy * k * k + rho * E * s.Iy * s.A * k * k / kg, C2 = E * s.Iy * Math.pow(k, 4);
  var om2 = (B2 - Math.sqrt(B2 * B2 - 4 * A2 * C2)) / (2 * A2), ref = Math.sqrt(om2) / (2 * PI), eb = k * k / (2 * PI) * Math.sqrt(E * s.Iy / (rho * s.A));
  console.log('     stocky tube 12.5 m across, 35 m long, pinned at both ends: ' + r.modes[0].f.toFixed(3) + ' Hz, closed form with shear ' + ref.toFixed(3) + ' Hz (slender-beam formula ' + eb.toFixed(2) + ' Hz)');
  close('stocky pinned-pinned tube, first frequency with shear and rotary inertia', r.modes[0].f, ref, 2e-3);
})();

/* 11. bars: force along the length only, pinned ends */
(function () {
  /* two bars to an apex with a load on it */
  var s = F.tube(0.3, 0.01), P = 5e4, h = 3, b = 2, L = Math.hypot(b, h), sn = h / L;
  var m = { nodes: [{ x: -b, y: 0, z: 0 }, { x: b, y: 0, z: 0 }, { x: 0, y: 0, z: h }], elems: [{ a: 0, b: 2, sec: 0, member: 0, bar: true }, { a: 1, b: 2, sec: 0, member: 1, bar: true }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }, { n: 1, fix: CL }, { n: 2, fix: [0, 1, 0, 1, 1, 1] }], loads: [{ n: 2, f: [0, 0, -P, 0, 0, 0] }] };
  var r = F.solve(m); if (!r.ok) throw new Error(r.msg);
  close('two-bar truss, apex goes down by P L / (2 E A sin²)', -r.U[14], P * L / (2 * E * s.A * sn * sn));
  close('two-bar truss, bar force P / (2 sin)', r.memberForces[0].N, -P / (2 * sn));
  ok('two-bar truss, no bending in a bar', Math.abs(r.memberForces[0].M) < 1e-9 * P && Math.abs(r.memberForces[1].M) < 1e-9 * P);
  close('two-bar truss, stress is force over area', r.memberForces[1].sig, P / (2 * sn) / s.A);
  /* a bar on its side under a load across it: carried to the ends like a beam on two pins */
  var w = 3e3, Lb = 8, m2 = { nodes: [{ x: 0, y: 0, z: 0 }, { x: Lb, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0, bar: true }], secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }, { n: 1, fix: CL }], loads: [], dloads: [{ member: 0, w: [0, 0, -w] }] };
  var r2 = F.solve(m2); if (!r2.ok) throw new Error(r2.msg);
  close('bar under a load across it, moment at the middle w L² / 8', r2.memberForces[0].M, w * Lb * Lb / 8);
  close('bar under a load across it, the ends carry w L', r2.sums.r[2], w * Lb);
  ok('bar under a load across it, no fixing moments at the ends', Math.abs(r2.reactions[0].r[4]) < 1e-6 && Math.abs(r2.reactions[1].r[4]) < 1e-6);
  close('bar under a load across it, stress from the moment', r2.memberForces[0].sig, w * Lb * Lb / 8 * 0.15 / s.Iy);
  /* a row of bars held at one end: the first frequency along its length is sqrt(E / rho) / 4L */
  var n = 16, Lr = 10, nodes = [], elems = [], sup = [{ n: 0, fix: CL }], i;
  for (i = 0; i <= n; i++) nodes.push({ x: Lr * i / n, y: 0, z: 0 });
  for (i = 0; i < n; i++) { elems.push({ a: i, b: i + 1, sec: 0, member: 0, bar: true }); sup.push({ n: i + 1, fix: [0, 1, 1, 1, 1, 1] }); }
  var mr = F.modes({ nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: 7850, supports: sup }, 3);
  close('row of bars, first frequency along the length', mr.modes[0].f, Math.sqrt(E / 7850) / (4 * Lr), 1e-3);
  close('row of bars, mass', mr.mass, 7850 * s.A * Lr);
})();

/* 12. the floater's members: walls, materials, stiffeners, bulkheads, struts as bars */
(function () {
  var f0 = F.floater(), g0 = { cc: { t: 0.05 }, oc: { t: 0.05 }, pon: { t: 0.05 }, st: { t: 0.025 } }, fg = F.floater({ g: g0 }), i, same = true;
  for (i = 0; i < 4; i++) ['A', 'Iy', 'Iz', 'J', 'Asy', 'Asz'].forEach(function (k) { if (f0.secs[i][k] !== fg.secs[i][k]) same = false; });
  ok('the same walls given per group give the same sections', same && fg.inner === null && f0.inner === null && F.steelMass(fg) === F.steelMass(f0) && fg.elems.length === 51);
  var f1 = F.floater({ g: { oc: { t: 0.03 } } });
  ok('a wall for one group changes that group only', f1.secs[1].A < f0.secs[1].A && f1.secs[0].A === f0.secs[0].A && f1.secs[2].A === f0.secs[2].A && f1.secs[3].A === f0.secs[3].A);
  /* stiffeners spread round the wall */
  var tb = F.tube(10, 0.03), A0 = tb.A, I0 = tb.Iy, J0 = tb.J, As0 = tb.Asy, nS = 24, aS = 0.02, rr = 5 - 0.03 - F.STIFF_IN, sum = 0, k;
  F.stiffen(tb, nS, aS);
  for (k = 0; k < nS; k++) sum += aS * Math.pow(rr * Math.sin(2 * PI * k / nS), 2);
  close('stiffeners in a tube: area', tb.A - A0, nS * aS);
  close('stiffeners in a tube: second moment equals the sum over the stiffeners', tb.Iy - I0, sum);
  ok('stiffeners in a tube: both axes alike, twist and shear areas unchanged', Math.abs(tb.Iz - tb.Iy) < 1e-12 && tb.J === J0 && tb.Asy === As0 && Math.abs(tb.aStiff - nS * aS) < 1e-15);
  var bx = F.box(12.5, 7, 0.03), Iy0 = bx.Iy, Iz0 = bx.Iz, bb = 12.5 - 2 * (0.03 + F.STIFF_IN), hh = 7 - 2 * (0.03 + F.STIFF_IN), per = 2 * (bb + hh), lam = 40 * 0.015 / per, N = 200000, sy = 0, sz = 0;
  F.stiffen(bx, 40, 0.015);
  for (k = 0; k < N; k++) {   // walk round the line the stiffeners sit on
    var d = (k + 0.5) / N * per, y, z;
    if (d < bb) { y = -bb / 2 + d; z = -hh / 2; } else if (d < bb + hh) { y = bb / 2; z = -hh / 2 + d - bb; } else if (d < 2 * bb + hh) { y = bb / 2 - (d - bb - hh); z = hh / 2; } else { y = -bb / 2; z = hh / 2 - (d - 2 * bb - hh); }
    sy += lam * per / N * z * z; sz += lam * per / N * y * y;
  }
  close('stiffeners in a box: bending up and down', bx.Iy - Iy0, sy, 1e-6);
  close('stiffeners in a box: bending sideways', bx.Iz - Iz0, sz, 1e-6);
  /* bulkheads: mass only */
  var fb = F.floater({ g: { cc: { nB: 4, tB: 0.02 }, pon: { nB: 3, tB: 0.015 } } });
  close('bulkheads in the centre column and the pontoons: mass', F.steelMass(fb) - F.steelMass(f0), 7850 * (4 * PI * 4.95 * 4.95 * 0.02 + 3 * 3 * (12.5 - 0.1) * (7 - 0.1) * 0.015), 1e-9);
  ok('bulkheads add no stiffness', fb.secs[0].A === f0.secs[0].A && fb.secs[0].Iy === f0.secs[0].Iy && fb.secs[2].Iz === f0.secs[2].Iz && fb.inner.cc.nB === 4 && fb.inner.pon.nB === 3 && fb.inner.oc.nB === 0);
  var mb = F.modes(fb, 8); close('mode mass total with bulkheads', mb.mass, F.steelMass(fb), 1e-9);
  /* stiffeners in the floater: mass and stiffness */
  var fs = F.floater({ g: { oc: { nS: 24, aS: 0.02 } } });
  close('stiffeners in the outer columns: mass', F.steelMass(fs) - F.steelMass(f0), 3 * 24 * 0.02 * 35 * 7850, 1e-9);
  ok('stiffeners in the outer columns: stiffer in bending, only there', fs.secs[1].Iy > f0.secs[1].Iy * 1.2 && fs.secs[0].Iy === f0.secs[0].Iy && fs.inner.oc.nS === 24);
  /* materials per group */
  var fm = F.floater({ g: { pon: { E: 70e9, G: 26.3e9, rho: 2660 } } });
  ok('a material for one group', fm.secs[2].E === 70e9 && fm.secs[2].G === 26.3e9 && fm.secs[2].rho === 2660 && !fm.secs[0].E && !fm.secs[1].rho);
  close('aluminium pontoons: mass', F.steelMass(f0) - F.steelMass(fm), 3 * f0.secs[2].A * 40.5 * (7850 - 2660), 1e-9);
  /* half the stiffness everywhere: twice the movement, frequencies down by sqrt(2) */
  function held(m) { var key = function (q) { return m.nodes.findIndex(function (n) { return n.key === q; }); }; m.supports = [{ n: key('c1:0'), fix: CL }, { n: key('c2:0'), fix: CL }, { n: key('c3:0'), fix: CL }]; m.loads = [{ n: key('c0:6'), f: [1e6, 0, 0, 0, 0, 0] }]; return m; }
  var half = {}; ['cc', 'oc', 'pon', 'st'].forEach(function (q) { half[q] = { E: 100e9, G: 39.65e9 }; });
  var ra = F.solve(held(F.floater())), rb = F.solve(held(F.floater({ g: half }))), tn = 6 * f0.nodes.findIndex(function (n) { return n.key === 'c0:6'; });
  close('half the stiffness in every group: twice the movement', rb.U[tn], 2 * ra.U[tn], 1e-9);
  var ma = F.modes(F.floater(), 10).modes.filter(function (q) { return !q.rigid; }), mh = F.modes(F.floater({ g: half }), 10).modes.filter(function (q) { return !q.rigid; });
  close('half the stiffness in every group: frequencies down by the root of two', mh[0].f, ma[0].f / Math.SQRT2, 1e-6);
  /* struts as bars and left out */
  var fbar = F.floater({ strut: 'bar' }), foff = F.floater({ strut: 'off' });
  ok('struts as bars: one bar each between the columns', fbar.elems.length === 42 && fbar.nodes.length === 40 && fbar.elems.filter(function (e) { return e.bar; }).length === 3 && fbar.members.length === 10 && fbar.opts.strut === 'bar');
  close('struts as bars: same steel', F.steelMass(fbar), F.steelMass(f0), 1e-12);
  ok('struts left out', foff.members.length === 7 && foff.opts.strut === 'off' && F.floater({ struts: false }).members.length === 7);
  var rbar = F.solve(held(fbar)), rbeam = ra, sN = function (m, r, k) { return r.memberForces[m.members.find(function (q) { return q.key === k; }).id]; };
  close('struts as bars: nearly the same strut force as beams', sN(fbar, rbar, 'strut0').N, sN(f0, rbeam, 'strut0').N, 0.02);
  ok('struts as bars: no bending in them', Math.abs(sN(fbar, rbar, 'strut0').M) < 1e-3 && Math.abs(sN(f0, rbeam, 'strut0').M) > 1);
  var mbar = F.modes(F.floater({ strut: 'bar' }), 12); ok('struts as bars: six free-body modes, then real ones', mbar.modes.filter(function (q) { return q.rigid; }).length === 6 && mbar.modes[6].f > 1 && Math.abs(mbar.mass - F.steelMass(fbar)) < 1e-6 * mbar.mass, mbar.modes[6].f.toFixed(3) + ' Hz');
  /* what the section view draws inside */
  var sk0 = F.skin(f0), fx = F.floater({ g: { cc: { nS: 8, aS: 0.01, nB: 2, tB: 0.02 }, oc: { nS: 6, aS: 0.01, nB: 1, tB: 0.02 }, pon: { nS: 10, aS: 0.01, nB: 3, tB: 0.02 } } }), skx = F.skin(fx);
  var bulk = skx.faces.filter(function (q) { return q.kind === 'bulk'; }), inner = skx.lines.filter(function (q) { return q.inner; }), okIx = true;
  ok('an empty hull has nothing drawn inside', sk0.faces.every(function (q) { return q.kind !== 'bulk'; }) && sk0.lines.every(function (q) { return !q.inner; }));
  bulk.forEach(function (q) { q.v.forEach(function (ix) { if (!(ix >= 0 && ix < skx.V.length)) okIx = false; }); });
  inner.forEach(function (q) { q.v.forEach(function (ix) { if (!(ix >= 0 && ix < skx.V.length)) okIx = false; }); });
  ok('bulkheads and stiffeners are drawn inside: ' + bulk.length + ' plate faces, ' + inner.length + ' stiffener lines', bulk.length === 2 + 3 * 1 + 3 * 3 && inner.length >= 8 + 3 * 6 + 3 * 10 && okIx && skx.vs.length === skx.V.length);
  var far = 0; inner.forEach(function (q) { if (fx.members[q.member].type !== 'col') return; var c = fx.nodes[fx.members[q.member].nodes[0]]; q.v.forEach(function (ix) { var p = skx.V[ix], d = Math.hypot(p[0] - c.x, p[1] - c.y); far = Math.max(far, d); }); });
  ok('column stiffeners lie inside the wall', far > 3 && far < 6.25 - 0.3, far.toFixed(3));
  var D = F.skinMotion(skx, new Float64Array(6 * fx.nodes.length).fill(0).map(function (v, ix) { return ix % 6 === 2 ? 0.5 : 0; })), flat = true;
  for (i = 0; i < skx.V.length; i++) if (Math.abs(D[3 * i + 2] - 0.5) > 1e-12 || Math.abs(D[3 * i]) > 1e-12) flat = false;
  ok('the inside parts move with the hull', flat);
})();

// 13. the weighted rigid fit
{
  const m = F.floater({}), w = F.hullWeights(m), N = m.nodes.length;
  const U = new Float64Array(6 * N); m.nodes.forEach((n, i) => { U[6 * i] = 0.1 + 0.02 * n.z; U[6 * i + 1] = -0.05; U[6 * i + 2] = -0.02 * n.x; U[6 * i + 4] = 0.02; });
  const a = F.rigidFit(m.nodes, U), b = F.rigidFit(m.nodes, U, () => 1), c = F.rigidFit(m.nodes, U, (n, i) => w[i]);
  ok('13 a weight of one for every node is the plain fit', Math.max(...a.U.map((x, i) => Math.abs(x - b.U[i]))) < 1e-12);
  ok('13 a rigid motion is found exactly with hull weights', Math.max(...c.U.map(Math.abs)) < 1e-9 && Math.abs(c.r[1] - 0.02) < 1e-12, Math.max(...c.U.map(Math.abs)));
  const sum = w.reduce((x, y) => x + y, 0), len = m.elems.filter((e) => m.members[e.member].type !== 'strut').reduce((x, e) => { const p = m.nodes[e.a], q = m.nodes[e.b]; return x + Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z); }, 0);
  close('13 the weights add up to the length of columns and pontoons', sum, len, 1e-12);
  ok('13 strut-only nodes weigh nothing', m.members.filter((x) => x.type === 'strut').every((x) => x.nodes.slice(1, -1).every((n) => w[n] === 0)));
  const m8 = F.floater({ nStrut: 8 }), w8 = F.hullWeights(m8);
  close('13 and the hull weights do not change with the strut division', w8.reduce((x, y) => x + y, 0), sum, 1e-12);
}
// 14. stress in the member walls against hand results
{
  const L = 10, P = 1e5;
  function cant(sec, n, bar) {
    const nodes = [], elems = [];
    for (let i = 0; i <= n; i++) nodes.push({ x: L * i / n, y: 0, z: 0, key: 'n' + i });
    for (let i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0, bar: bar });
    return { nodes, elems, secs: [sec], members: [{ id: 0, elems: elems.map((e, i) => i) }], E: 200e9, G: 79e9, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [], dloads: [], gravity: 0 };
  }
  const tb = F.tube(1, 0.02), rm = 0.49;
  let m = cant(tb, 4); m.loads = [{ n: 4, f: [0, 0, -P, 0, 0, 0] }];
  let r = F.solve(m), q = F.sectionAt(r, 0, 0);
  close('14 tip load: moment at the root is P L', q.My, P * L, 1e-9);
  close('14 tip load: top fibre at the root in tension, M c / I', F.wallStress(tb, q, 0, 0.5)[0], P * L * 0.5 / tb.Iy, 1e-9);
  close('14 tip load: bottom fibre the same in compression', F.wallStress(tb, q, 0, -0.5)[0], -P * L * 0.5 / tb.Iy, 1e-9);
  close('14 tip load: shear in a thin tube at the side, V / (pi r t)', Math.abs(F.wallStress(tb, q, 0.5, 0)[1]), P / (PI * rm * 0.02), 1e-9);
  close('14 tip load: moment part way along', F.sectionAt(r, 1, 0.5).My, P * (L - 3.75), 1e-9);
  m = cant(tb, 4); m.dloads = [{ member: 0, w: [0, 0, -1e4] }]; r = F.solve(m); q = F.sectionAt(r, 0, 0.5);
  close('14 line load: moment w (L-x)^2 / 2', q.My, 1e4 * 8.75 * 8.75 / 2, 1e-9);
  close('14 line load: shear w (L-x)', -q.Vz, 1e4 * 8.75, 1e-9);
  m = cant(tb, 2); m.loads = [{ n: 2, f: [0, 0, 0, P, 0, 0] }]; r = F.solve(m);
  close('14 twisting: tau = T / (2 pi r^2 t)', F.wallStress(tb, F.sectionAt(r, 0, 0.3), 0.5, 0)[1], P / (2 * PI * rm * rm * 0.02), 1e-9);
  m = cant(tb, 2); m.loads = [{ n: 2, f: [P, 0, 0, 0, 0, 0] }]; r = F.solve(m);
  close('14 pull: sigma = N / A everywhere', F.wallStress(tb, F.sectionAt(r, 1, 0.7), 0.3, 0.4)[0], P / tb.A, 1e-9);
  m = cant(tb, 1, true); m.supports.push({ n: 1, fix: CL }); m.dloads = [{ member: 0, w: [0, 0, -1e4] }]; r = F.solve(m);
  close('14 a bar under a load across it bends w L^2 / 8 at mid length', -F.sectionAt(r, 0, 0.5).My, 1e4 * L * L / 8, 1e-9);
  const bx = F.box(2, 1, 0.02); m = cant(bx, 2); m.loads = [{ n: 2, f: [0, P, 0, 0, 0, 0] }]; r = F.solve(m); q = F.sectionAt(r, 0, 0);
  close('14 box, sideways tip load: side plate in tension, M (b/2) / Iz', F.wallStress(bx, q, -1, 0)[0], P * L * 1 / bx.Iz, 1e-9);
  close('14 box: sideways shear in the deck plate, V / Asy', Math.abs(F.wallStress(bx, q, 0, 0.5)[1]), P / bx.Asy, 1e-9);
  // the floater: the stress on the hull surface follows the member results
  const fl = F.floater({ E: 210e9, G: 80.77e9 });
  fl.supports = [1, 2, 3].map((c) => ({ n: fl.col[c][0], fix: [1, 1, 1, 0, 0, 0] })); fl.supports.push({ n: fl.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  fl.loads = [{ n: fl.col[0][4], f: [0, 0, -5e6, 0, 0, 0] }]; fl.gravity = 9.81;
  r = F.solve(fl);
  const sk = F.skin(fl), msig = Math.max(...Object.values(r.memberForces).map((x) => x.sig)), vm = F.skinStress(sk, r, 'vm'), xx = F.skinStress(sk, r, 'xx'), p1 = F.skinStress(sk, r, 'p1'), p3 = F.skinStress(sk, r, 'p3');
  ok('14 floater: a stress at every surface point', vm.v.length === sk.V.length && Array.from(vm.v).every(isFinite));
  close('14 floater: largest von Mises on the surface is the largest member stress', vm.hi, msig, 0.03);
  close('14 floater: largest size of sigma xx too', Math.max(xx.hi, -xx.lo), msig, 0.03);
  ok('14 floater: sigma1 >= sigma xx >= sigma3 at every point', Array.from(xx.v).every((v, i) => p1.v[i] >= v - 1 && p3.v[i] <= v + 1));
  ok('14 floater: von Mises is at least the size of sigma xx', Array.from(xx.v).every((v, i) => vm.v[i] >= Math.abs(v) - 1));
  const fb = F.floater({ E: 210e9, G: 80.77e9, strut: 'bar' }); fb.supports = fl.supports; fb.loads = fl.loads; fb.gravity = 9.81;
  const rb = F.solve(fb), vb = F.skinStress(F.skin(fb), rb, 'vm');
  close('14 floater with bar struts: von Mises peak follows the member results', vb.hi, Math.max(...Object.values(rb.memberForces).map((x) => x.sig)), 0.03);
}
/* 15. water: the Airy wave, wave pressure on a vertical cylinder, Morison force on a pile, buoyancy = weight, inertia relief */
{
  const rho = 1025, g = 9.81, H = 6, T = 10, h = 200, a = H / 2;
  const w = F.airy({ H, T, h, dir: 0, phase: 0 });
  close('15 Airy wave: w^2 = g k tanh(k h)', w.w * w.w, g * w.k * Math.tanh(w.k * h), 1e-12);
  close('15 Airy wave, deep water: wavelength g T^2 / (2 pi)', w.L, g * T * T / (2 * PI), 1e-6);
  const ws = F.airy({ H: 2, T: 8, h: 20 });
  close('15 Airy wave, 20 m depth: w^2 = g k tanh(k h)', ws.w * ws.w, g * ws.k * Math.tanh(ws.k * 20), 1e-12);
  // Froude-Krylov force on a vertical cylinder from the surface down to depth d: Fx = -rho g a r 2 pi J1(kr) sin(phase) (sinh kh - sinh k(h-d)) / (k cosh kh)
  function J1(x) { let s = 0, f = 1; for (let m = 0; m < 30; m++) { if (m) f *= m; s += Math.pow(-1, m) / (f * f * (m + 1)) * Math.pow(x / 2, 2 * m + 1); } return s; }
  const r = 6.25, d = 20;
  [90, 37].forEach((ph) => {
    const wv = F.airy({ H, T, h, dir: 0, phase: ph }), k = wv.k;
    const res = F.surfaceForce([{ cyl: { c: [0, 0], r, z0: -d, z1: 15 } }], (x, y, z) => rho * wv.at(x, y, z, 0).p, 0);
    const want = -rho * g * a * r * 2 * PI * J1(k * r) * Math.sin(ph * PI / 180) * (Math.sinh(k * h) - Math.sinh(k * (h - d))) / (k * Math.cosh(k * h));
    close('15 wave pressure on a 12.5 m column, phase ' + ph + ': closed form with J1', res.F[0], want, 1e-6);
  });
  // Morison on one vertical pile, D = 2 m in 30 m of water, CD 1, CM 2
  const D = 2, dp = 30, n = 30, nodes = [], elems = [], members = [{ id: 0, key: 'strut0', type: 'strut', name: 'Pile', idx: 0, elems: [], nodes: [] }];
  for (let i = 0; i <= n; i++) nodes.push({ x: 0, y: 0, z: -dp + (dp + 5) * i / n });
  for (let i = 0; i < n; i++) { elems.push({ a: i, b: i + 1, sec: 0, member: 0, ra: [0, 0, 0], rb: [0, 0, 0], vref: [1, 0, 0] }); members[0].elems.push(i); }
  const pile = { nodes, elems, members, secs: [F.tube(D, 0.02)] };
  const wk = F.airy({ H, T, h }), k = wk.k, om = wk.w, Ap = PI * D * D / 4;
  const Wd = F.waterLoads(pile, { rho, g, zwl: 0, still: false, wave: { H, T, h, dir: 0, phase: 0 }, CD: 1, CM: 2 });
  close('15 Morison drag on a pile under the crest: 1/2 rho CD D (a w)^2 integral of cosh^2/sinh^2', Wd.parts.morison.F[0],
    0.5 * rho * D * (a * om) ** 2 * ((Math.sinh(2 * k * h) - Math.sinh(2 * k * (h - dp))) / (4 * k) + dp / 2) / Math.sinh(k * h) ** 2, 1e-6);
  const Wi = F.waterLoads(pile, { rho, g, zwl: 0, still: false, wave: { H, T, h, dir: 0, phase: 90 }, CD: 1, CM: 2 });
  close('15 Morison inertia on a pile at the zero crossing: rho CM A a w^2 integral of cosh/sinh', -Wi.parts.morison.F[0],
    rho * 2 * Ap * a * om * om * (Math.sinh(k * h) - Math.sinh(k * (h - dp))) / (k * Math.sinh(k * h)), 1e-6);
  const Wst = F.waterLoads(pile, { rho, g, zwl: 0, still: true, wave: null });
  close('15 still water on the pile: lift = rho g A d', Wst.parts.still.F[2], rho * g * Ap * dp, 1e-9);
  // the floater: buoyancy from the wetted surface equals rho g times its volume; afloat it balances its weight
  const fl = F.floater({}), zwl = 0;
  const B = F.buoyancy(fl, zwl, rho, g), V = F.hullVolume(fl);
  close('15 floater: buoyancy at 20 m draft = rho g V', B, rho * g * V, 1e-4);
  const Ws = F.waterLoads(fl, { rho, g, zwl, still: true });
  close('15 floater: still-water pressure over the hull adds up to the buoyancy', Ws.parts.still.F[2], B, 1e-6);
  ok('15 floater: still water gives no sideways force or moment', Math.hypot(Ws.parts.still.F[0], Ws.parts.still.F[1]) < 1e-6 * B && Math.hypot(...Ws.parts.still.M) < 1e-6 * B * 50);
  const steel = F.steelMass(fl), top = 2250e3, ballast = B / g - steel - top;
  const masses = [{ n: fl.col[0][6], m: top }], per = {}; let Lp = 0;
  const Pp = F.prep(fl);
  fl.members.filter((q) => q.type === 'pon').forEach((pm) => pm.elems.forEach((ei) => { const el = fl.elems[ei], L = Pp[ei].L; Lp += L; per[el.a] = (per[el.a] || 0) + L / 2; per[el.b] = (per[el.b] || 0) + L / 2; }));
  Object.keys(per).forEach((nn) => masses.push({ n: +nn, m: ballast * per[nn] / Lp }));
  { const zf = F.waterlineFor(fl, (steel + top + ballast) * g, rho, g); ok('15 floater: waterline found from the weight is the 20 m draft', Math.abs(zf) < 1e-4, 'waterline ' + zf.toExponential(2) + ' m'); }
  const Ww = F.waterLoads(fl, { rho, g, zwl, still: true, wave: { H: 10, T: 12, h: 200, dir: 30, phase: 60 }, CD: 1, CM: 2 });
  Object.assign(fl, { loads: Ww.loads, eloads: Ww.eloads, gravity: g, masses, relief: true });
  const rr = F.solve(fl);
  ok('15 floater afloat in waves with no supports: solved by inertia relief', rr.ok && !!rr.relief);
  const tot = [0, 0, 0].map((_, i) => Ww.parts.still.F[i] + Ww.parts.wave.F[i] + Ww.parts.morison.F[i]);
  tot[2] -= (steel + top + ballast) * g;
  close('15 inertia relief: mass times acceleration equals the unbalanced load (x)', rr.relief.mass * rr.relief.a[0], tot[0], 1e-6);
  close('15 inertia relief: mass times acceleration equals the unbalanced load (z)', rr.relief.mass * rr.relief.a[2], tot[2], 1e-6);
  ok('15 inertia relief: loads plus inertia add up to zero', Math.hypot(...rr.sums.f.map((v, i) => v + rr.sums.r[i])) < 1e-6 * B);
  delete fl.relief; ok('15 floater with no supports and no inertia relief is still refused', !F.solve(fl).ok);
}

/* 16. pressure and wind on faces of the drawn hull, passed to the frame */
{
  var fm = F.floater({ E: 210e9, G: 80.77e9 }), sk = F.skin(fm), G = F.GEO, P = F.prep(fm);
  var c1 = fm.members.find(function (m) { return m.type === 'col' && m.idx === 1; }).id;
  function totals(o) {   // force and moment about the origin of what was passed to the frame
    var Ft = [0, 0, 0], Mt = [0, 0, 0];
    o.loads.forEach(function (l) { var nd = fm.nodes[l.n], x = [nd.x, nd.y, nd.z], m = cross(x, l.f.slice(0, 3)); for (var d = 0; d < 3; d++) { Ft[d] += l.f[d]; Mt[d] += m[d] + l.f[3 + d]; } });
    o.eloads.forEach(function (l) { var p = P[l.e], f = l.w.map(function (v) { return v * p.L; }), c = [0, 1, 2].map(function (d) { return (p.pa[d] + p.pb[d]) / 2; }), m = cross(c, f); for (var d = 0; d < 3; d++) { Ft[d] += f[d]; Mt[d] += m[d]; } });
    return { F: Ft, M: Mt };
  }
  var all = [], walls = [], wallH = 0;
  sk.faces.forEach(function (f, i) { if (f.member === c1 && f.kind !== 'bulk') { all.push({ face: i, p: 1000 }); if (f.kind === 'wall') walls.push(i); } });
  var o = F.faceLoads(fm, sk, all);
  ok('16 a closed column under the same pressure all round takes no net force', Math.hypot(...o.F) < 1e-6 * 1000 * G.ro * G.ro);
  var t = totals(o); ok('16 what reaches the frame adds up to the face forces', Math.hypot(t.F[0] - o.F[0], t.F[1] - o.F[1], t.F[2] - o.F[2]) < 1e-6 && Math.hypot(t.M[0] - o.M[0], t.M[1] - o.M[1], t.M[2] - o.M[2]) < 1e-5);
  var zl = Infinity, zh = -Infinity; walls.forEach(function (i) { sk.faces[i].v.forEach(function (v) { zl = Math.min(zl, sk.V[v][2]); zh = Math.max(zh, sk.V[v][2]); }); }); wallH = zh - zl;
  var w = F.faceLoads(fm, sk, walls.map(function (i) { return { face: i, p: 1000, d: [1, 0, 0] }; }));
  close('16 wind on a round column: p r h pi/2 (faces that look into the wind only)', w.F[0], 1000 * G.ro * wallH * Math.PI / 2, 0.01);
  ok('16 and only along the wind', Math.abs(w.F[1]) < 1e-6 * w.F[0] && Math.abs(w.F[2]) < 1e-6 * w.F[0]);
  var tw = totals(w); ok('16 the wind on the column reaches the frame whole, moments included', Math.hypot(tw.F[0] - w.F[0], tw.F[1] - w.F[1], tw.F[2] - w.F[2]) < 1e-6 * w.F[0] && Math.hypot(tw.M[0] - w.M[0], tw.M[1] - w.M[1], tw.M[2] - w.M[2]) < 1e-6 * w.F[0] * 100);
  var one = walls.find(function (i) { return F.faceGeo(sk, sk.faces[i]).n[0] > 0.9; }), g1 = F.faceGeo(sk, sk.faces[one]);
  ok('16 a face that looks away from the wind takes none', F.faceLoads(fm, sk, [{ face: one, p: 1000, d: [1, 0, 0] }]).F.every(function (v) { return v === 0; }));
  var pn = F.faceLoads(fm, sk, [{ face: one, p: 1000 }]);
  close('16 a pressure pushes into the face, p A', -dot(pn.F, g1.n), 1000 * g1.A, 1e-12);
  var deck = sk.faces.findIndex(function (f) { return f.kind === 'deck'; }), gd = F.faceGeo(sk, sk.faces[deck]);
  ok('16 a deck face looks up', gd.n[2] > 0.99);
  var dk = F.faceLoads(fm, sk, [{ face: deck, p: 2000, d: [0, 0, -1] }]); close('16 wind blowing down on a deck face is p A, down', -dk.F[2], 2000 * gd.A, 1e-12);
  var fs = JSON.parse(JSON.stringify(fm)); fs.supports = [0, 1, 2, 3].map(function (c) { return { n: fm.col[c][0], fix: [1, 1, 1, 1, 1, 1] }; });
  fs.loads = w.loads; fs.eloads = w.eloads; var r = F.solve(fs);
  ok('16 the floater held at its column feet solves under wind on a column', r.ok && Math.hypot(r.sums.f[0] + r.sums.r[0], r.sums.f[1] + r.sums.r[1], r.sums.f[2] + r.sums.r[2]) < 1e-6 * w.F[0]);
  close('16 and the reactions balance the wind', -r.sums.r[0], w.F[0], 1e-9);
}
console.log('\n' + pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
