// Checks the vibration modes of shell and solid models that carry beams, rods, springs, links, point masses and springs to the ground.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 210e9, NU = 0.3, G = E / (2 * (1 + NU)), RHO = 7850, STEEL = { E: E, nu: NU, t: 0.01, rho: RHO }, TWO_PI = 2 * Math.PI;
function row(p, q, n) { const X = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++) for (let d = 0; d < 3; d++) X[3 * i + d] = p[d] + (q[d] - p[d]) * i / n; return X; }
function chain(n, part) { const l = []; for (let i = 0; i < n; i++) l.push(Object.assign({ a: i, b: i + 1 }, part)); return l; }
function hold(fix, node, nd) { for (let d = 0; d < nd; d++) fix[nd * node + d] = 1; }
const freqs = (r) => r.modes.map((q) => q.f);
// the same beams in the app's own frame solver, which has its own assembly and a dense eigen solver
function frame(X, n, sec, held, masses, springs) {
  const nodes = []; for (let i = 0; i <= n; i++) nodes.push({ x: X[3 * i], y: X[3 * i + 1], z: X[3 * i + 2] });
  const sup = (held || []).map((h) => ({ n: h, fix: [1, 1, 1, 1, 1, 1] })).concat((springs || []).map((s) => ({ n: s.n, k: s.k })));
  return { nodes: nodes, elems: chain(n, { sec: 0 }), secs: [sec], E: E, G: G, rho: RHO, masses: masses || [], supports: sup };
}

// ---------- 1. a mass on springs to the ground ----------
{
  const k = [400, 900, 2500], mass = 4;
  const m = { kind: 'solid', X: new Float64Array(3), conn: new Int32Array(0), mat: [STEEL], points: [{ n: 0, m: mass, k: k }] };
  for (const method of ['profile', 'sparse']) {
    const r = F.modes(m, new Uint8Array(3), 3, { method: method });
    ok(r.ok && r.converged, 'mass on springs: the modes run (' + method + ')', r.error);
    k.forEach((kk, j) => near(r.modes[j].f, Math.sqrt(kk / mass) / TWO_PI, 1e-6, 'mass on springs: mode ' + (j + 1) + ' swings at root k over m (' + method + ')'));
    near(r.mass, mass, 1e-12, 'mass on springs: the mass of the model is the point mass (' + method + ')');
  }
  // on a shell node the mass can also be hard to turn
  const s = { kind: 'shell', X: new Float64Array(3), conn: new Int32Array(0), mat: [STEEL], points: [{ n: 0, m: 10, I: [2, 2, 5], k: [1000, 1000, 1000, 80, 80, 80] }] };
  const r = F.modes(s, new Uint8Array(6), 6), f = freqs(r).sort((a, b) => a - b);
  ok(r.ok, 'mass that is hard to turn: the modes run', r.error);
  near(f[0], Math.sqrt(80 / 5) / TWO_PI, 1e-6, 'mass that is hard to turn: turning about z, root of kr over Iz');
  near(f[1], Math.sqrt(80 / 2) / TWO_PI, 1e-6, 'mass that is hard to turn: turning about x or y');
  near(f[2], f[1], 1e-6, 'mass that is hard to turn: the same about x and about y');
  near(f[5], Math.sqrt(1000 / 10) / TWO_PI, 1e-6, 'mass that is hard to turn: moving, root of k over m');
}

// ---------- 2. a beam held at one end ----------
{
  const L = 10, n = 16, sec = B.tube(0.1, 0.005), X = row([0, 0, 0], [L, 0, 0], n);
  const m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [STEEL], lines: chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, rho: RHO }) };
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
  const r = F.modes(m, fix, 8), f = freqs(r), c = Math.sqrt(E * sec.Iy / (RHO * sec.A)) / (TWO_PI * L * L);
  ok(r.ok && r.converged, 'beam: the modes run', r.error);
  near(r.mass, RHO * sec.A * L, 1e-10, 'beam: the mass of the model is the steel of the beams');
  [1.8751041, 4.6940911, 7.8547574].forEach((b, j) => {
    near(f[2 * j], b * b * c, 0.004, 'beam: bending mode ' + (j + 1) + ' sits on the classic slender-beam value');
    near(f[2 * j + 1], f[2 * j], 1e-6, 'beam: and comes twice, a round tube bending the same both ways');
  });
  const ref = B.modes(frame(X, n, sec, [0]), 8);
  ok(ref.ok, 'beam: the frame solver solves the same beams', ref.error);
  for (let j = 0; j < 8; j++) near(f[j], ref.modes[j].f, 1e-6, 'beam: mode ' + (j + 1) + ' agrees with the frame solver');
  const rs = F.modes(m, fix, 8, { method: 'sparse' });
  for (let j = 0; j < 8; j++) near(rs.modes[j].f, f[j], 1e-6, 'beam: mode ' + (j + 1) + ' is the same by the sparse factor');
  // the first shape is the bending shape: the tip moves most, the held end not at all
  const sh = r.modes[0].shape, tip = Math.hypot(sh[6 * n + 1], sh[6 * n + 2]);
  near(tip, 1, 1e-9, 'beam: the first shape has its largest movement, set to 1, at the tip');
  ok(Math.hypot(sh[1], sh[2]) === 0, 'beam: and none at the held end');

  // a heavy mass on the tip: one swing, the spring of the beam under the mass plus a share of the beam's own mass
  const mt = 2000; m.points = [{ n: n, m: mt }];
  const rm = F.modes(m, fix, 4), kb = 1 / (L * L * L / (3 * E * sec.Iy) + L / (G * sec.Asz));
  near(rm.modes[0].f, Math.sqrt(kb / (mt + 33 / 140 * RHO * sec.A * L)) / TWO_PI, 0.002, 'beam with a tip mass: the first mode is the mass on the beam as a spring');
  near(rm.mass, mt + RHO * sec.A * L, 1e-10, 'beam with a tip mass: the mass of the model counts both');
  const refm = B.modes(frame(X, n, sec, [0], [{ n: n, m: mt }]), 4);
  for (let j = 0; j < 4; j++) near(rm.modes[j].f, refm.modes[j].f, 1e-6, 'beam with a tip mass: mode ' + (j + 1) + ' agrees with the frame solver');
  ok(rm.modes[0].f < 0.3 * f[0], 'beam with a tip mass: the mass slows the beam down');
}

// beams given no density, with one mass on the tip: only the three movements of the mass can swing, so there are three modes
{
  const L = 3, n = 4, sec = B.box(0.1, 0.3, 0.008), mt = 500;
  const m = { kind: 'shell', X: row([0, 0, 0], [L, 0, 0], n), conn: new Int32Array(0), mat: [STEEL], lines: chain(n, { kind: 'beam', sec: sec, E: E, nu: NU }), points: [{ n: n, m: mt }] };
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
  for (const method of ['profile', 'sparse']) {
    const r = F.modes(m, fix, 6, { method: method });
    ok(r.ok && r.converged && r.modes.length === 3, 'weightless beam with a tip mass: three modes are found, however many are asked for (' + method + ')', r.ok ? r.modes.length : r.error);
    near(r.modes[0].f, Math.sqrt(1 / (mt * (L * L * L / (3 * E * sec.Iz) + L / (G * sec.Asy)))) / TWO_PI, 1e-6, 'weightless beam with a tip mass: the weak way first (' + method + ')');
    near(r.modes[1].f, Math.sqrt(1 / (mt * (L * L * L / (3 * E * sec.Iy) + L / (G * sec.Asz)))) / TWO_PI, 1e-6, 'weightless beam with a tip mass: then the strong way (' + method + ')');
    near(r.modes[2].f, Math.sqrt(E * sec.A / (L * mt)) / TWO_PI, 1e-6, 'weightless beam with a tip mass: then along the beam (' + method + ')');
  }
}

// ---------- 3. a beam with nothing held, on two springs to the ground ----------
{
  const L = 4, n = 8, sec = B.tube(0.4, 0.02), X = row([0, 0, 0], [L, 0, 0], n), k = 2e5, kr = 1e4, mb = RHO * sec.A * L;
  const m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [STEEL], lines: chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, rho: RHO }),
    points: [{ n: 0, k: [k, k, k, kr, 0, 0] }, { n: n, k: [k, k, k] }] };
  const r = F.modes(m, new Uint8Array(6 * (n + 1)), 6), f = freqs(r);
  ok(r.ok && r.converged, 'beam on springs: the modes run with nothing held', r.error);
  // the beam is far stiffer than its springs: it moves as one piece, up and down, sideways and along itself on 2k
  const bounce = Math.sqrt(2 * k / mb) / TWO_PI;
  ok(f.filter((v) => Math.abs(v - bounce) < 0.002 * bounce).length === 3, 'beam on springs: three modes are the whole beam on its two springs, root of 2k over m', f.join(' '));
  const ref = B.modes(frame(X, n, sec, [], [], [{ n: 0, k: [k, k, k, kr, 0, 0] }, { n: n, k: [k, k, k, 0, 0, 0] }]), 6);
  for (let j = 0; j < 6; j++) near(f[j], ref.modes[j].f, 1e-5, 'beam on springs: mode ' + (j + 1) + ' agrees with the frame solver');
  // without the springs the beam floats: six modes of no stiffness come first, marked as such
  delete m.points;
  const free = F.modes(m, new Uint8Array(6 * (n + 1)), 8);
  ok(free.ok && free.modes.slice(0, 6).every((q) => q.rigid) && !free.modes[6].rigid, 'beam left floating: six modes of moving as a whole, then the first bending', free.modes.map((q) => q.f.toFixed(2)).join(' '));
  const slender = 4.7300407 * 4.7300407 * Math.sqrt(E * sec.Iy / (RHO * sec.A)) / (TWO_PI * L * L);
  ok(free.modes[6].f < slender && free.modes[6].f > 0.93 * slender, 'beam left floating: its first bending mode sits a little under the classic free beam value, as a stocky beam should', free.modes[6].f + ' against ' + slender);
  near(free.modes[7].f, free.modes[6].f, 1e-6, 'beam left floating: and comes twice, as for any round tube');
}

// ---------- 4. rods and springs on a solid model ----------
{
  const L = 3, n = 20, A = 0.002, X = row([0, 0, 0], [L, 0, 0], n);
  const m = { kind: 'solid', X: X, conn: new Int32Array(0), mat: [STEEL], lines: chain(n, { kind: 'rod', A: A, E: E, rho: RHO }) };
  const fix = new Uint8Array(3 * (n + 1)); for (let i = 0; i <= n; i++) { fix[3 * i + 1] = 1; fix[3 * i + 2] = 1; } fix[0] = 1;
  const r = F.modes(m, fix, 3), c = Math.sqrt(E / RHO);
  ok(r.ok, 'rod: the modes run', r.error);
  near(r.modes[0].f, c / (4 * L), 0.001, 'rod: held at one end it rings along itself at c over 4 L');
  near(r.modes[1].f, 3 * c / (4 * L), 0.005, 'rod: and next at three times that');
  near(r.mass, RHO * A * L, 1e-10, 'rod: the mass of the model is the steel of the rods');
  // two masses joined by a spring, floating along x: they swing against each other
  const two = { kind: 'solid', X: new Float64Array([0, 0, 0, 1, 0, 0]), conn: new Int32Array(0), mat: [STEEL], lines: [{ kind: 'spring', a: 0, b: 1, k: 6000 }], points: [{ n: 0, m: 2 }, { n: 1, m: 3 }] };
  const t = F.modes(two, new Uint8Array([0, 1, 1, 0, 1, 1]), 2);
  ok(t.ok && t.modes[0].rigid, 'two masses on a spring: the first mode is both moving together', t.error);
  near(t.modes[1].f, Math.sqrt(6000 * (1 / 2 + 1 / 3)) / TWO_PI, 1e-6, 'two masses on a spring: the second is the two against each other');
  near(t.modes[1].shape[0] / t.modes[1].shape[3], -3 / 2, 1e-6, 'two masses on a spring: the lighter one moves more, the other way');
}

// ---------- 5. a stiff link carries a mass out on an arm ----------
{
  const L = 3, n = 6, a = 0.6, sec = B.tube(0.15, 0.008), mt = 800;
  const X = new Float64Array(3 * (n + 2)); X.set(row([0, 0, 0], [L, 0, 0], n)); X[3 * (n + 1)] = L + a;
  const lines = chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, rho: 100 }); lines.push({ kind: 'link', a: n, b: n + 1 });   // a beam far lighter than the mass it carries
  const m = { kind: 'shell', X: X, conn: new Int32Array(0), mat: [STEEL], lines: lines, points: [{ n: n + 1, m: mt }] };
  const fix = new Uint8Array(6 * (n + 2)); hold(fix, 0, 6);
  const r = F.modes(m, fix, 2);
  ok(r.ok, 'mass on an arm: the modes run', r.error);
  const give = (L * L * L / 3 + L * L * a + L * a * a) / (E * sec.Iy) + L / (G * sec.Asz);
  near(r.modes[0].f, Math.sqrt(1 / (mt * give)) / TWO_PI, 0.001, 'mass on an arm: the beam gives more under a mass that sits beyond its tip');
  const sh = r.modes[0].shape, d = Math.hypot(sh[6 * (n + 1) + 1], sh[6 * (n + 1) + 2]) - Math.hypot(sh[6 * n + 1], sh[6 * n + 2]), turn = Math.hypot(sh[6 * n + 4], sh[6 * n + 5]);
  near(d, turn * a, 1e-3, 'mass on an arm: the arm stays straight, turning with the tip');
  // the shift that lets floating models be solved is set by the beams, not by the far stiffer link
  ok(r.shift < 0.01 * Math.pow(TWO_PI * r.modes[0].f, 2), 'mass on an arm: the stiff link does not lift the shift above the first mode', r.shift);
  // a mass tens of thousands of times heavier than the beam that carries it is still found
  m.lines.forEach((l) => { if (l.kind === 'beam') l.rho = 1; });
  const light = F.modes(m, fix, 2);
  ok(light.ok && light.converged, 'mass on an arm: a beam of next to no weight still gives its modes', light.error);
  near(light.modes[0].f, Math.sqrt(1 / (mt * give)) / TWO_PI, 1e-5, 'mass on an arm: and then the mass alone sets the first mode');
  // nearly all the mass in one point, the rest a millionth of it: the modes say they cannot be trusted, and give no numbers
  m.lines.forEach((l) => { if (l.kind === 'beam') l.rho = 1e-3; });
  const lone = F.modes(m, fix, 2);
  ok(lone.ok ? Math.abs(lone.modes[0].f / (Math.sqrt(1 / (mt * give)) / TWO_PI) - 1) < 0.001 : lone.error === 'illcond', 'mass on an arm: with next to no other mass the answer is either right or refused', lone.ok ? lone.modes[0].f : lone.error);
}

// ---------- 6. with a shell mesh ----------
{
  const L = 2, b = 0.2, t = 0.02, nx = 20, ny = 2, id = (i, j) => i * (ny + 1) + j, nn = (nx + 1) * (ny + 1);
  const X = new Float64Array(3 * nn), conn = new Int32Array(4 * nx * ny);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { X[3 * id(i, j)] = L * i / nx; X[3 * id(i, j) + 1] = b * (j / ny - 0.5); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) conn.set([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)], 4 * (i * ny + j));
  const m = { kind: 'shell', X: X, conn: conn, mat: [{ E: E, nu: 0, t: t, rho: RHO }] };
  const fix = new Uint8Array(6 * nn); for (let j = 0; j <= ny; j++) hold(fix, id(0, j), 6);
  const Is = b * t * t * t / 12, ms = RHO * b * t, c1 = 1.8751041 * 1.8751041 / (TWO_PI * L * L);
  const alone = F.modes(m, fix, 3);
  near(alone.modes[0].f, c1 * Math.sqrt(E * Is / ms), 0.01, 'strip: alone it swings as a beam of its own section');
  // a beam along its middle line on the same nodes: stiffness and mass both add
  const sec = B.box(0.04, 0.06, 0.004);
  m.lines = []; for (let i = 0; i < nx; i++) m.lines.push({ kind: 'beam', a: id(i, 1), b: id(i + 1, 1), sec: sec, E: E, nu: 0, rho: RHO });
  for (const method of ['profile', 'sparse']) {
    const both = F.modes(m, fix, 3, { method: method });
    ok(both.ok && both.converged, 'strip with a beam: the modes run (' + method + ')', both.error);
    near(both.modes[0].f, c1 * Math.sqrt(E * (Is + sec.Iy) / (ms + RHO * sec.A)), 0.01, 'strip with a beam: stiffness and mass of strip and beam add up (' + method + ')');
    near(both.mass, (ms + RHO * sec.A) * L, 1e-9, 'strip with a beam: the mass of the model counts both (' + method + ')');
  }
  // a heavy mass spread over the three tip nodes, and the tip on a soft spring to the ground
  delete m.lines; const mt = 300;
  m.points = [0, 1, 2].map((j) => ({ n: id(nx, j), m: mt * [0.25, 0.5, 0.25][j] }));
  const kb = 3 * E * Is / (L * L * L), heavy = F.modes(m, fix, 2);
  near(heavy.modes[0].f, Math.sqrt(kb / (mt + 33 / 140 * ms * L)) / TWO_PI, 0.01, 'strip with a tip mass: the mass on the strip as a spring');
  m.points.push({ n: id(nx, 1), k: [0, 0, 3 * kb] });
  const sprung = F.modes(m, fix, 2);
  near(sprung.modes[0].f, Math.sqrt(4 * kb / (mt + 33 / 140 * ms * L)) / TWO_PI, 0.02, 'strip with a tip mass: a spring to the ground under the tip stiffens it');
  delete m.points;
  near(F.modes(m, fix, 3).modes[0].f, alone.modes[0].f, 1e-9, 'strip: without the parts the old answer comes back');
}

// ---------- 7. what still waits, and what is refused ----------
{
  const m = { kind: 'solid', X: new Float64Array([0, 0, 0, 1, 0, 0]), conn: new Int32Array(0), mat: [STEEL], lines: [{ kind: 'spring', a: 0, b: 1, k: 100 }] };
  const none = F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1);
  ok(!none.ok && none.error === 'illcond', 'a model whose parts have no mass at all has no modes to find', none.error);
  m.points = [{ n: 1, m: -1 }];
  const bad = F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1);
  ok(!bad.ok && bad.error === 'badpoint', 'a point that cannot be used is refused by the modes too', bad.error);
  m.points = [{ n: 1, m: 2, k: '100' }];
  ok(F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1).error === 'badpoint', 'springs given as text are refused');
  m.points = [{ n: 1, m: '2' }];
  ok(F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1).error === 'badpoint', 'a mass given as text is refused');
  m.points = [{ n: 1, m: 2, I: 1 }];
  ok(F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1).error === 'badpoint', 'a turning inertia on a solid node is refused');
  m.points = [{ n: 1, m: 2 }];
  const one = F.modes(m, new Uint8Array([1, 1, 1, 0, 1, 1]), 1);
  near(one.modes[0].f, Math.sqrt(100 / 2) / TWO_PI, 1e-6, 'and with a mass it swings');
  const st = F.solve(m, new Uint8Array(6), new Float64Array([0, 0, 0, 1, 0, 0]));
  ok(!st.ok && st.error === 'nosupport', 'a mass alone does not hold a model: a static run still asks for a support', st.error);
  const DYN = require('../src/dyn.js');
  ok(DYN.m3s(F, m, new Uint8Array([1, 1, 1, 0, 1, 1]), new Float64Array([0, 0, 0, 1, 0, 0]), { planOnly: true }).error === 'lines', 'a run in time with such parts still waits for its own step');
  ok(F.modes({ kind: 'solid', X: new Float64Array(3), conn: new Int32Array(0), mat: [STEEL] }, new Uint8Array(3), 1).error === 'empty', 'a model with nothing in it is empty');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
