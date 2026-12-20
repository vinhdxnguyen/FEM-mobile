// Checks the things that sit on a single node of a shell or solid model: a mass, and springs to the ground, in static runs.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 210e9, NU = 0.3, G = E / (2 * (1 + NU)), STEEL = { E: E, nu: NU, t: 0.01, rho: 7850 };
function row(p, q, n) { const X = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++) for (let d = 0; d < 3; d++) X[3 * i + d] = p[d] + (q[d] - p[d]) * i / n; return X; }
function chain(n, part) { const l = []; for (let i = 0; i < n; i++) l.push(Object.assign({ a: i, b: i + 1 }, part)); return l; }
function hold(fix, node, nd) { for (let d = 0; d < nd; d++) fix[nd * node + d] = 1; }

// ---------- 1. one node on springs to the ground ----------
{
  const m = { kind: 'solid', X: new Float64Array([0, 0, 0]), conn: new Int32Array(0), mat: [STEEL], points: [{ n: 0, k: 2500 }] };
  let r = F.solve(m, new Uint8Array(3), new Float64Array([5, -10, 20]));
  ok(r.ok && r.nPoints === 1, 'a node on a spring: solves with nothing held', r.error);
  near(r.U[0], 0.002, 1e-12, 'a node on a spring: x'); near(r.U[1], -0.004, 1e-12, 'a node on a spring: y'); near(r.U[2], 0.008, 1e-12, 'a node on a spring: z');
  const pf = F.pointForces(m, r.U)[0];
  near(pf.f[0], -5, 1e-12, 'a node on a spring: the ground pushes back with the load, x'); near(pf.f[2], -20, 1e-12, 'a node on a spring: and z');
  m.points[0].k = [1000, 2000, 4000];
  r = F.solve(m, new Uint8Array(3), new Float64Array([5, -10, 20]));
  near(r.U[0], 0.005, 1e-12, 'three springs: each direction has its own, x'); near(r.U[1], -0.005, 1e-12, 'three springs: y'); near(r.U[2], 0.005, 1e-12, 'three springs: z');
  m.points[0].k = [1000, 2000, 0];
  r = F.solve(m, new Uint8Array(3), new Float64Array([5, -10, 20]));
  ok(!r.ok && r.error === 'unstable', 'a direction without a spring is reported as not held', r.error);
  r = F.solve(m, new Uint8Array([0, 0, 1]), new Float64Array([5, -10, 20]));
  ok(r.ok, 'a support and springs hold together', r.error);
  near(r.R[2], -20, 1e-12, 'a support and springs: the support takes its direction');
  near(F.pointForces(m, r.U)[0].f[1], 10, 1e-12, 'a support and springs: the spring takes its own');
}

// ---------- 2. a beam standing on springs alone ----------
{
  const L = 6, n = 6, sec = B.tube(0.3, 0.012), P = 4000, k = 2e6, kr = 5e4;
  const lines = chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, rho: 7850 });
  const m = { kind: 'shell', X: row([0, 0, 0], [L, 0, 0], n), conn: new Int32Array(0), mat: [STEEL], lines: lines,
    points: [{ n: 0, k: [k, k, k, kr, 0, 0] }, { n: n, k: [k, k, k] }] };
  const fix = new Uint8Array(6 * (n + 1)), f = new Float64Array(6 * (n + 1)); f[6 * (n / 2) + 2] = -P;
  for (const method of ['profile', 'sparse']) {
    const r = F.solve(m, fix, f, { method: method });
    ok(r.ok && r.solver === method, 'beam on springs: solved by ' + method + ' with no support at all', r.error);
    near(-r.U[6 * (n / 2) + 2], P / (2 * k) + P * L * L * L / (48 * E * sec.Iy) + P * L / (4 * G * sec.Asz), 1e-8, 'beam on springs: the middle drops by the springs and the bending (' + method + ')');
    near(-r.U[2], P / (2 * k), 1e-8, 'beam on springs: each end sinks by half the load over its spring (' + method + ')');
    const pf = F.pointForces(m, r.U);
    near(pf[0].f[2], P / 2, 1e-8, 'beam on springs: each spring carries half the load (' + method + ')');
    near(pf[0].f[2] + pf[1].f[2], P, 1e-9, 'beam on springs: together they carry all of it (' + method + ')');
    ok(Math.abs(pf[0].f[3]) < 1e-6 * P, 'beam on springs: the spring against turning carries nothing under this load');
  }
  // a load off the beam's line twists it: the turning spring takes the moment
  const g = new Float64Array(6 * (n + 1)); g[6 * n + 3] = 300;
  const t = F.solve(m, fix, g);
  near(F.pointForces(m, t.U)[0].f[3], -300, 1e-8, 'beam on springs: a twist goes into the spring that holds the turning');
  near(t.U[6 * n + 3], 300 / kr + 300 * L / (G * sec.J), 1e-8, 'beam on springs: and turns the far end by the spring and the tube');
  // without the turning spring the beam can spin about its own line
  m.points[0].k = [k, k, k];
  const spin = F.solve(m, fix, f);
  ok(!spin.ok && spin.error === 'unstable', 'beam on springs: left free to spin, it is reported as not held', spin.error);
  m.points = [];
  ok(F.solve(m, fix, f).error === 'nosupport', 'beam on springs: with no spring and no support it asks for a support');
}

// ---------- 3. a mass on a node ----------
{
  const L = 4, n = 4, sec = B.tube(0.2, 0.01), g = 9.81, mt = 350;
  const m = { kind: 'shell', X: row([0, 0, 0], [L, 0, 0], n), conn: new Int32Array(0), mat: [STEEL], lines: chain(n, { kind: 'beam', sec: sec, E: E, nu: NU }), points: [{ n: n, m: mt }] };
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
  const f = new Float64Array(6 * (n + 1)), mass = F.weight(m, [0, 0, -g], f);
  near(mass, mt, 1e-12, 'mass on a beam: the weight counts the mass (the beams here are given no density)');
  near(f[6 * n + 2], -mt * g, 1e-12, 'mass on a beam: it weighs m g on its node');
  const r = F.solve(m, fix, f);
  near(-r.U[6 * n + 2], mt * g * L * L * L / (3 * E * sec.Iy) + mt * g * L / (G * sec.Asz), 1e-9, 'mass on a beam: the tip drops under the weight of the mass');
  near(r.R[2], mt * g, 1e-9, 'mass on a beam: the held end carries it');
  ok(F.pointForces(m, r.U)[0].f === null, 'mass on a beam: a mass alone has no spring force');
  m.lines.forEach((l) => { l.rho = 7850; });
  const f2 = new Float64Array(6 * (n + 1));
  near(F.weight(m, [0, 0, -g], f2), mt + 7850 * sec.A * L, 1e-12, 'mass on a beam: with steel beams the weight is beams plus mass');
  const side = new Float64Array(6 * (n + 1)); F.weight(m, [2, 0, 0], side);
  near(side[6 * n], 2 * (mt + 7850 * sec.A * L / n / 2), 1e-12, 'mass on a beam: gravity in another direction pulls the mass that way');
}

// ---------- 4. with meshes: a plate on four corner springs, a block on four springs ----------
{
  const nx = 6, a = 2, id = (i, j) => i * (nx + 1) + j, nn = (nx + 1) * (nx + 1), X = new Float64Array(3 * nn), conn = new Int32Array(4 * nx * nx);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nx; j++) { X[3 * id(i, j)] = a * i / nx; X[3 * id(i, j) + 1] = a * j / nx; }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nx; j++) conn.set([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)], 4 * (i * nx + j));
  const k = 5e5, P = 800, corners = [id(0, 0), id(nx, 0), id(nx, nx), id(0, nx)];
  const m = { kind: 'shell', X: X, conn: conn, mat: [{ E: E, nu: NU, t: 0.02, rho: 7850 }], points: corners.map((c) => ({ n: c, k: k })) };
  const mid = id(nx / 2, nx / 2), f = new Float64Array(6 * nn); f[6 * mid + 2] = -P;
  for (const method of ['profile', 'sparse']) {
    const r = F.solve(m, new Uint8Array(6 * nn), f, { method: method });
    ok(r.ok && r.solver === method, 'plate on corner springs: solved by ' + method + ' with nothing held', r.error);
    const pf = F.pointForces(m, r.U); let sum = 0;
    pf.forEach((p, i) => { sum += p.f[2]; near(p.f[2], P / 4, 1e-7, 'plate on corner springs: corner ' + i + ' carries a quarter (' + method + ')'); });
    near(sum, P, 1e-8, 'plate on corner springs: the four carry the load (' + method + ')');
    near(-r.U[6 * corners[0] + 2], P / (4 * k), 1e-7, 'plate on corner springs: each corner sinks by its share over the spring (' + method + ')');
    ok(-r.U[6 * mid + 2] > P / (4 * k), 'plate on corner springs: the middle sinks more, as the plate bends');
  }
  // own weight of the plate with a mass in the middle: the springs carry both
  m.points.push({ n: mid, m: 40 });
  const w = new Float64Array(6 * nn), mass = F.weight(m, [0, 0, -9.81], w), r = F.solve(m, new Uint8Array(6 * nn), w);
  near(mass, 7850 * a * a * 0.02 + 40, 1e-9, 'plate on corner springs: the weight is plate plus mass');
  let sum = 0; F.pointForces(m, r.U).forEach((p) => { if (p.f) sum += p.f[2]; });
  near(sum, mass * 9.81, 1e-8, 'plate on corner springs: the springs carry the plate and the mass');
}
{
  const X = new Float64Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1]), k = 3e7, P = 6000;
  const m = { kind: 'solid', X: X, conn: new Int32Array([0, 1, 2, 3, 4, 5, 6, 7]), mat: [{ E: E, nu: 0, t: 0, rho: 7850 }], points: [0, 1, 2, 3].map((n) => ({ n: n, k: [k, k, k] })) };
  const f = new Float64Array(24); for (let n = 4; n < 8; n++) f[3 * n + 2] = -P / 4;
  const r = F.solve(m, new Uint8Array(24), f);
  ok(r.ok && r.nElems === 1 && r.nPoints === 4, 'block on springs: solves with nothing held', r.error);
  near(-r.U[2], P / (4 * k), 1e-9, 'block on springs: its foot sinks by the load over the four springs');
  near(-r.U[3 * 4 + 2], P / (4 * k) + P / E, 1e-9, 'block on springs: its top by that and the squeeze of the block');
  let sum = 0; F.pointForces(m, r.U).forEach((p) => { sum += p.f[2]; });
  near(sum, P, 1e-10, 'block on springs: the springs carry the load');
  const w = new Float64Array(24);
  near(F.weight(m, [0, 0, -9.81], w), 7850, 1e-12, 'block on springs: the weight of the block is unchanged by its springs');
  m.points[0].k = [k, k, 2 * k];
  ok(Math.abs(F.solve(m, new Uint8Array(24), f).U[2]) < Math.abs(r.U[2]), 'block on springs: a changed spring is taken up by the next run');
}

// ---------- 5. what is refused ----------
{
  const X = new Float64Array([0, 0, 0, 1, 0, 0]), base = () => ({ kind: 'solid', X: X, conn: new Int32Array(0), mat: [STEEL], lines: [{ kind: 'spring', a: 0, b: 1, k: 100 }] });
  const no = (pt, name) => { const m = base(); m.points = [pt]; const r = F.solve(m, new Uint8Array([1, 1, 1, 0, 1, 1]), new Float64Array([0, 0, 0, 1, 0, 0])); ok(!r.ok && r.error === 'badpoint' && r.at === 0 && r.why && r.msg, name, r.error); };
  no({ n: 5, k: 10 }, 'a point on a node that is not there is refused');
  no({ n: 0, k: -1 }, 'a spring below zero is refused');
  no({ n: 0, k: [1, 2] }, 'two springs are neither one, three nor six');
  no({ n: 0, k: [1, 1, 1, 5, 0, 0] }, 'a spring on the turning of a solid node is refused');
  no({ n: 0, m: -3 }, 'a mass below zero is refused');
  no({ n: 0 }, 'a point with neither mass nor spring is refused');
  no({ n: 0, k: 0 }, 'a spring of zero alone is refused');
  const fine = base(); fine.points = [{ n: 1, k: [0, 0, 0, 0, 0, 0], m: 2 }];
  ok(F.solve(fine, new Uint8Array([1, 1, 1, 0, 1, 1]), new Float64Array([0, 0, 0, 1, 0, 0])).ok, 'a mass with springs of zero is a mass');
  // modes, runs in time and heat wait for their own steps
  const nx = 4, nn = 2 * (nx + 1), Xs = new Float64Array(3 * nn), conn = new Int32Array(4 * nx);
  for (let i = 0; i <= nx; i++) for (let j = 0; j < 2; j++) { Xs[3 * (2 * i + j)] = i / nx; Xs[3 * (2 * i + j) + 1] = 0.2 * j; }
  for (let i = 0; i < nx; i++) conn.set([2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1], 4 * i);
  const m = { kind: 'shell', X: Xs, conn: conn, mat: [STEEL], points: [{ n: nn - 1, m: 5 }] };
  const fx = new Uint8Array(6 * nn); hold(fx, 0, 6); hold(fx, 1, 6);
  const fl = new Float64Array(6 * nn); fl[6 * (nn - 1) + 2] = -10;
  ok(F.solve(m, fx, fl).ok, 'a strip with a mass on it solves');
  const md = F.modes(m, fx, 3);
  ok(!md.ok && md.error === 'lines' && /point masses/.test(md.msg), 'vibration modes with a point mass are refused for now', md.error);
  const DYN = require('../src/dyn.js'), HT = require('../src/heat.js');
  ok(DYN.m3s(F, m, fx, fl, { planOnly: true }).error === 'lines', 'a run in time with a point mass is refused for now');
  ok(HT.load(m, { t0: 20, alpha: [12e-6], even: 60 }, new Float64Array(6 * nn)).error === 'lines', 'a temperature load with a point mass is refused for now');
  delete m.points;
  ok(F.modes(m, fx, 3).ok && DYN.m3s(F, m, fx, fl, { planOnly: true }).ok, 'and all of them run without it');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
