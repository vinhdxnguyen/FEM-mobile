// Checks the parts that join two nodes of a shell or solid model: beams, rods, springs and stiff links, in static runs.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 210e9, NU = 0.3, G = E / (2 * (1 + NU)), STEEL = { E: E, nu: NU, t: 0.01, rho: 7850 };

// a row of nodes from p to q in n steps
function row(p, q, n) { const X = new Float64Array(3 * (n + 1)); for (let i = 0; i <= n; i++) for (let d = 0; d < 3; d++) X[3 * i + d] = p[d] + (q[d] - p[d]) * i / n; return X; }
function chain(n, part) { const l = []; for (let i = 0; i < n; i++) l.push(Object.assign({ a: i, b: i + 1 }, part)); return l; }
function hold(fix, node, nd, which) { for (let d = 0; d < nd; d++) if (!which || which.indexOf(d) >= 0) fix[nd * node + d] = 1; }
function shellOf(X, lines) { return { kind: 'shell', X: X, conn: new Int32Array(0), mat: [STEEL], lines: lines }; }
function solidOf(X, lines) { return { kind: 'solid', X: X, conn: new Int32Array(0), mat: [STEEL], lines: lines }; }

// ---------- 1. a beam held at one end, standing alone ----------
{
  const L = 5, sec = B.tube(0.2, 0.01), P = 1000;
  for (const n of [1, 4, 10]) {
    const m = shellOf(row([0, 0, 0], [L, 0, 0], n), chain(n, { kind: 'beam', sec: sec, E: E, nu: NU }));
    const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
    const bend = P * L * L * L / (3 * E * sec.Iy) + P * L / (G * sec.Asz);
    let f = new Float64Array(6 * (n + 1)); f[6 * n + 2] = -P;
    let r = F.solve(m, fix, f);
    ok(r.ok && r.solver === 'profile', n + ' beams: the run goes through by the profile solver', r.error);
    near(r.U[6 * n + 2], -bend, 1e-9, n + ' beams: the tip drops as a beam with shear does');
    near(r.U[6 * n + 4], P * L * L / (2 * E * sec.Iy), 1e-9, n + ' beams: the tip turns by P L2 / 2EI');
    near(r.R[2], P, 1e-9, n + ' beams: the held end pushes back with the load');
    near(r.R[4], -P * L, 1e-9, n + ' beams: and with the moment P L');
    ok(r.nLines === n && r.nElems === 0, n + ' beams: the result counts the parts');
    const lf = F.lineForces(m, r.U);
    near(Math.abs(lf[0].f[2]), P, 1e-9, n + ' beams: the first beam carries the shear P');
    near(Math.abs(lf[0].f[4]), P * L, 1e-9, n + ' beams: and the moment P L at the held end');
    f = new Float64Array(6 * (n + 1)); f[6 * n + 1] = P; r = F.solve(m, fix, f);
    near(r.U[6 * n + 1], bend, 1e-9, n + ' beams: the same sideways');
    f = new Float64Array(6 * (n + 1)); f[6 * n] = P; r = F.solve(m, fix, f);
    near(r.U[6 * n], P * L / (E * sec.A), 1e-9, n + ' beams: a pull stretches it by P L / EA');
    near(F.lineForces(m, r.U)[n - 1].N, P, 1e-9, n + ' beams: and every beam carries the pull');
    f = new Float64Array(6 * (n + 1)); f[6 * n + 3] = P; r = F.solve(m, fix, f);
    near(r.U[6 * n + 3], P * L / (G * sec.J), 1e-9, n + ' beams: a twist turns it by T L / GJ');
  }
}

// ---------- 2. the same beam leaning in space, with a box section that has a strong and a weak way ----------
{
  const L = 4, n = 6, sec = B.box(0.1, 0.3, 0.008), P = 2000, ax = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const up = [0, 0, 1], q = [L * ax[0], L * ax[1], L * ax[2]];
  const m = shellOf(row([0, 0, 0], q, n), chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, up: up }));
  const R = B.rotOf(ax, up), ey = [R[3], R[4], R[5]], ez = [R[6], R[7], R[8]];
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
  const along = (U, v) => U[6 * n] * v[0] + U[6 * n + 1] * v[1] + U[6 * n + 2] * v[2];
  let f = new Float64Array(6 * (n + 1)); for (let d = 0; d < 3; d++) f[6 * n + d] = P * ez[d];
  let r = F.solve(m, fix, f);
  near(along(r.U, ez), P * L * L * L / (3 * E * sec.Iy) + P * L / (G * sec.Asz), 1e-8, 'leaning beam: the strong way bends on Iy');
  ok(Math.abs(along(r.U, ey)) < 1e-9 * Math.abs(along(r.U, ez)), 'leaning beam: and does not drift sideways');
  f = new Float64Array(6 * (n + 1)); for (let d = 0; d < 3; d++) f[6 * n + d] = P * ey[d];
  r = F.solve(m, fix, f);
  near(along(r.U, ey), P * L * L * L / (3 * E * sec.Iz) + P * L / (G * sec.Asy), 1e-8, 'leaning beam: the weak way bends on Iz');
  ok(sec.Iy > 3 * sec.Iz, 'leaning beam: the section really has two different ways');
}

// a beam standing straight up, along the direction its section's "up" leans to when none is given
{
  const L = 3, n = 3, sec = B.box(0.1, 0.3, 0.008), P = 500;
  const m = shellOf(row([0, 0, 0], [0, 0, L], n), chain(n, { kind: 'beam', sec: sec, E: E, nu: NU }));
  const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
  const R = B.rotOf([0, 0, 1], [0, 0, 1]), ey = [R[3], R[4], R[5]], ez = [R[6], R[7], R[8]];
  for (const way of [[ey, sec.Iz, sec.Asy, 'weak'], [ez, sec.Iy, sec.Asz, 'strong']]) {
    const f = new Float64Array(6 * (n + 1)); for (let d = 0; d < 3; d++) f[6 * n + d] = P * way[0][d];
    for (const method of ['profile', 'sparse']) {
      const r = F.solve(m, fix, f, { method: method });
      ok(r.ok && r.solver === method, 'standing beam: solved by ' + method, r.error);
      near(r.U[6 * n] * way[0][0] + r.U[6 * n + 1] * way[0][1], P * L * L * L / (3 * E * way[1]) + P * L / (G * way[2]), 1e-8, 'standing beam: bends the ' + way[3] + ' way as theory says (' + method + ')');
    }
  }
  const f = new Float64Array(6 * (n + 1)); f[6 * n + 2] = P;
  near(F.solve(m, fix, f).U[6 * n + 2], P * L / (E * sec.A), 1e-9, 'standing beam: a pull along it stretches it');
}

// ---------- 3. own weight of beams and rods ----------
{
  const L = 6, sec = B.tube(0.3, 0.012), g = 9.81, w = 7850 * sec.A * g;
  for (const n of [1, 3]) {
    const m = shellOf(row([0, 0, 0], [L, 0, 0], n), chain(n, { kind: 'beam', sec: sec, E: E, nu: NU, rho: 7850 }));
    const fix = new Uint8Array(6 * (n + 1)); hold(fix, 0, 6);
    const f = new Float64Array(6 * (n + 1)), mass = F.weight(m, [0, 0, -g], f), r = F.solve(m, fix, f);
    near(mass, 7850 * sec.A * L, 1e-12, n + ' beams: the weight counts the steel of the beams');
    near(r.U[6 * n + 2], -(w * L * L * L * L / (8 * E * sec.Iy) + w * L * L / (2 * G * sec.Asz)), 1e-9, n + ' beams: the tip drops under own weight as w L4 / 8EI with shear');
    near(r.R[2], w * L, 1e-9, n + ' beams: the held end carries the whole weight');
  }
  const m = solidOf(row([0, 0, 0], [0, 0, 3], 1), [{ kind: 'rod', a: 0, b: 1, A: 0.002, E: E, rho: 7850 }]);
  const f = new Float64Array(6), mass = F.weight(m, [0, 0, -g], f);
  near(mass, 7850 * 0.002 * 3, 1e-12, 'rod: the weight counts its steel');
  near(f[2] + f[5], -mass * g, 1e-12, 'rod: half its weight on each end');
}

// ---------- 4. rods on a solid model: a two-bar truss ----------
{
  // feet at (-1, 0, 0) and (1, 0, 0), top at (0, 0, 1): each rod leans at 45 degrees
  const X = new Float64Array([-1, 0, 0, 1, 0, 0, 0, 0, 1]), A = 0.001, P = 5000, L = Math.SQRT2;
  const m = solidOf(X, [{ kind: 'rod', a: 0, b: 2, A: A, E: E }, { kind: 'rod', a: 1, b: 2, A: A, E: E }]);
  const fix = new Uint8Array(9); hold(fix, 0, 3); hold(fix, 1, 3); fix[7] = 1;
  const f = new Float64Array(9); f[8] = -P;
  const r = F.solve(m, fix, f), N = -P / Math.SQRT2;
  ok(r.ok, 'truss: the run goes through', r.error);
  near(r.U[8], -P * L / (E * A), 1e-10, 'truss: the top drops by P L / EA');
  const lf = F.lineForces(m, r.U);
  near(lf[0].N, N, 1e-10, 'truss: each rod is pushed with P / root 2');
  near(lf[1].N, N, 1e-10, 'truss: both the same');
  near(lf[0].ext, N * L / (E * A), 1e-10, 'truss: and gets shorter by N L / EA');
  near(r.R[2] + r.R[5], P, 1e-10, 'truss: the feet carry the load');
  f[8] = 0; f[6] = P;
  const s = F.solve(m, fix, f), ls = F.lineForces(m, s.U);
  near(ls[0].N, P / Math.SQRT2, 1e-10, 'truss: pushed sideways, one rod is pulled');
  near(ls[1].N, -P / Math.SQRT2, 1e-10, 'truss: and the other pushed');
}

// ---------- 5. springs ----------
{
  const k1 = 2000, k2 = 500, P = 30;
  for (const kind of ['solid', 'shell']) {
    const nd = kind === 'shell' ? 6 : 3, X = row([0, 0, 0], [2, 0, 0], 2), lines = [{ kind: 'spring', a: 0, b: 1, k: k1 }, { kind: 'spring', a: 1, b: 2, k: k2 }];
    const m = kind === 'shell' ? shellOf(X, lines) : solidOf(X, lines);
    const fix = new Uint8Array(3 * nd).fill(1); fix[nd] = 0; fix[2 * nd] = 0;
    const f = new Float64Array(3 * nd); f[2 * nd] = P;
    for (const method of [undefined, 'profile', 'sparse', 'cg', 'mixed']) {
      const r = F.solve(m, fix, f, { method: method });
      ok(r.ok && r.solver === (method === 'sparse' ? 'sparse' : 'profile'), kind + ': springs are always factored, asked for ' + method, r.solver || r.error);
      near(r.U[2 * nd], P / k1 + P / k2, 1e-12, kind + ': two springs in a row give way by P / k1 + P / k2 (' + method + ')');
      near(r.R[0], -P, 1e-10, kind + ': the held end pulls back (' + method + ')');
    }
    lines[1].k = 1000;
    near(F.solve(m, fix, f).U[2 * nd], P / k1 + P / 1000, 1e-12, kind + ': a changed spring is taken up by the next run');
  }
  // two nodes in one place: the spring holds in every direction
  const m = solidOf(new Float64Array([1, 2, 3, 1, 2, 3]), [{ kind: 'spring', a: 0, b: 1, k: 400 }]);
  const fix = new Uint8Array(6); hold(fix, 0, 3);
  const r = F.solve(m, fix, new Float64Array([0, 0, 0, 4, -8, 12]));
  ok(r.ok, 'spring of no length: the run goes through', r.error);
  near(r.U[3], 0.01, 1e-12, 'spring of no length: x'); near(r.U[4], -0.02, 1e-12, 'spring of no length: y'); near(r.U[5], 0.03, 1e-12, 'spring of no length: z');
  near(F.lineForces(m, r.U)[0].N, 400 * Math.hypot(0.01, 0.02, 0.03), 1e-12, 'spring of no length: its force');
}

// ---------- 6. a stiff link: an arm on the tip of a beam ----------
{
  const L = 5, n = 5, sec = B.tube(0.2, 0.01), P = 1000, arm = 0.8;
  const X = new Float64Array(3 * (n + 2)); X.set(row([0, 0, 0], [L, 0, 0], n)); X[3 * (n + 1)] = L; X[3 * (n + 1) + 1] = arm;
  const lines = chain(n, { kind: 'beam', sec: sec, E: E, nu: NU }); lines.push({ kind: 'link', a: n, b: n + 1 });
  const m = shellOf(X, lines), fix = new Uint8Array(6 * (n + 2)); hold(fix, 0, 6);
  const f = new Float64Array(6 * (n + 2)); f[6 * (n + 1) + 2] = -P;   // down, at the end of the arm: bends and twists the beam
  const r = F.solve(m, fix, f);
  ok(r.ok, 'link: the run goes through', r.error);
  const bend = P * L * L * L / (3 * E * sec.Iy) + P * L / (G * sec.Asz), twist = P * arm * L / (G * sec.J);
  near(r.U[6 * n + 2], -bend, 1e-6, 'link: the beam tip drops as under the same load');
  near(r.U[6 * n + 3], -twist, 1e-6, 'link: and twists by the load times the arm');
  near(r.U[6 * (n + 1) + 2], -bend - twist * arm, 1e-4, 'link: the end of the arm drops by the tip drop plus the twist times the arm');
  near(r.U[6 * (n + 1) + 3], r.U[6 * n + 3], 1e-4, 'link: the arm turns with the tip');
  near(r.R[2], P, 1e-8, 'link: the held end carries the load');
  near(r.R[3], P * arm, 1e-8, 'link: and the twisting moment');
  const lf = F.lineForces(m, r.U)[n];
  near(Math.abs(lf.f[2]) + Math.abs(lf.f[1]), P, 1e-6, 'link: the link passes the load on');
  const rs = F.solve(m, fix, f, { method: 'sparse' });
  ok(rs.ok && rs.solver === 'sparse', 'link: the sparse factor takes beams and a link too', rs.error);
  near(rs.U[6 * (n + 1) + 2], r.U[6 * (n + 1) + 2], 1e-7, 'link: with the same answer');
  near(rs.R[3], P * arm, 1e-7, 'link: and the same hold');
  // a link that is given its own stiffness, and one far too soft to be a link, to see that the number is used
  lines[n].k = 1e3;
  ok(Math.abs(F.solve(m, fix, f).U[6 * (n + 1) + 2]) > 1.5 * (bend + twist * arm), 'link: a soft link gives way');
  ok(F.LINK >= 1e3, 'link: a link is thousands of times stiffer than what it joins');
}

// ---------- 7. with a shell mesh: a spring under a plate, and a beam along a strip ----------
function strip(L, b, nx, ny, t) {
  const X = new Float64Array(3 * (nx + 1) * (ny + 1)), conn = new Int32Array(4 * nx * ny), id = (i, j) => i * (ny + 1) + j;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { X[3 * id(i, j)] = L * i / nx; X[3 * id(i, j) + 1] = b * (j / ny - 0.5); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) conn.set([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)], 4 * (i * ny + j));
  return { kind: 'shell', X: X, conn: conn, mat: [{ E: E, nu: 0, t: t, rho: 7850 }], id: id, nn: (nx + 1) * (ny + 1) };
}
{
  // a plate held along two edges, a load in the middle; then the same with a spring under the load down to a held node
  const nx = 8, ny = 8, m = strip(2, 2, nx, ny, 0.02), mid = m.id(nx / 2, ny / 2), P = 1000;
  const fix0 = new Uint8Array(6 * m.nn); for (let j = 0; j <= ny; j++) { hold(fix0, m.id(0, j), 6); hold(fix0, m.id(nx, j), 6); }
  const f0 = new Float64Array(6 * m.nn); f0[6 * mid + 2] = -P;
  const free = F.solve(m, fix0, f0), c = -free.U[6 * mid + 2] / P;
  ok(free.ok && c > 0, 'plate: the plate alone gives way under the load', free.error);
  const X = new Float64Array(3 * (m.nn + 1)); X.set(m.X); X.set([m.X[3 * mid], m.X[3 * mid + 1], -1], 3 * m.nn);
  for (const k of [1 / c, 10 / c]) {
    const mm = { kind: 'shell', X: X, conn: m.conn, mat: m.mat, lines: [{ kind: 'spring', a: mid, b: m.nn, k: k }] };
    const fix = new Uint8Array(6 * (m.nn + 1)); fix.set(fix0); hold(fix, m.nn, 6);
    const f = new Float64Array(6 * (m.nn + 1)); f.set(f0);
    for (const method of ['profile', 'sparse']) {
      const r = F.solve(mm, fix, f, { method: method });
      ok(r.ok && r.solver === method, 'plate on a spring: solved by ' + method, r.error);
      near(-r.U[6 * mid + 2], P * c / (1 + k * c), 1e-8, 'plate on a spring: plate and spring share the load as their stiffness says (' + method + ')');
      near(F.lineForces(mm, r.U)[0].N, -P * k * c / (1 + k * c), 1e-8, 'plate on a spring: the spring is pushed with its share (' + method + ')');
      near(r.R[6 * m.nn + 2], P * k * c / (1 + k * c), 1e-8, 'plate on a spring: and hands it to its foot (' + method + ')');
      let sum = 0; for (let i = 0; i <= m.nn; i++) sum += r.R[6 * i + 2];
      near(sum, P, 1e-8, 'plate on a spring: all the holds together carry the load (' + method + ')');
    }
  }
}
{
  // a strip held at one end with a beam along its middle line on the same nodes: the two bend together, their stiffness adds
  const L = 2, b = 0.2, t = 0.02, nx = 20, ny = 2, m = strip(L, b, nx, ny, t), sec = B.box(0.04, 0.06, 0.004), P = 100;
  const fix = new Uint8Array(6 * m.nn); for (let j = 0; j <= ny; j++) hold(fix, m.id(0, j), 6);
  const f = new Float64Array(6 * m.nn); f[6 * m.id(nx, 1) + 2] = -P;
  const alone = F.solve(m, fix, f), Is = b * t * t * t / 12;
  near(-alone.U[6 * m.id(nx, 1) + 2], P * L * L * L / (3 * E * Is), 0.01, 'strip: alone it bends as a beam of its own section');
  m.lines = []; for (let i = 0; i < nx; i++) m.lines.push({ kind: 'beam', a: m.id(i, 1), b: m.id(i + 1, 1), sec: sec, E: E, nu: 0 });
  const both = F.solve(m, fix, f);
  ok(both.ok, 'strip with a beam: the run goes through', both.error);
  near(-both.U[6 * m.id(nx, 1) + 2], P * L * L * L / (3 * E * (Is + sec.Iy)), 0.01, 'strip with a beam: the stiffness of strip and beam adds up');
  const lf = F.lineForces(m, both.U);
  near(Math.abs(lf[0].f[4]), P * L * sec.Iy / (Is + sec.Iy) * (1 - 0.5 / nx), 0.02, 'strip with a beam: the beam takes its share of the moment');
  ok(both.nLines === nx && both.nElems === nx * ny, 'strip with a beam: elements and parts are both counted');
  const sp = F.solve(m, fix, f, { method: 'sparse' });
  ok(sp.ok && sp.solver === 'sparse', 'strip with a beam: the sparse factor takes it too', sp.error);
  near(sp.U[6 * m.id(nx, 1) + 2], both.U[6 * m.id(nx, 1) + 2], 1e-8, 'strip with a beam: with the same answer');
  // an arm on a stiff link from the middle of the strip's end: the load at its far end lands on the strip as force and moment
  const arm = 0.3, X2 = new Float64Array(3 * (m.nn + 1)); X2.set(m.X); X2.set([L + arm, 0, 0], 3 * m.nn);
  const tip = m.id(nx, 1), ml = { kind: 'shell', X: X2, conn: m.conn, mat: m.mat, lines: m.lines.concat([{ kind: 'link', a: tip, b: m.nn }]) };
  const fx2 = new Uint8Array(6 * (m.nn + 1)); fx2.set(fix);
  const f2 = new Float64Array(6 * (m.nn + 1)); f2[6 * m.nn + 2] = -P;
  const la = F.solve(ml, fx2, f2), EI = E * (Is + sec.Iy);
  ok(la.ok, 'link on a shell mesh: the run goes through', la.error);
  near(-la.U[6 * tip + 2], P * L * L * L / (3 * EI) + P * arm * L * L / (2 * EI), 0.01, 'link on a shell mesh: the strip end drops under the force and the moment the arm brings');
  near(-la.U[6 * m.nn + 2], -la.U[6 * tip + 2] + arm * la.U[6 * tip + 4], 1e-4, 'link on a shell mesh: the far end of the arm follows as a rigid arm');
  let ry = 0, rm = 0; for (let j = 0; j <= ny; j++) { ry += la.R[6 * m.id(0, j) + 2]; rm += la.R[6 * m.id(0, j) + 4]; }
  near(ry, P, 1e-7, 'link on a shell mesh: the held end carries the load');
  // a thicker wall makes the link stiffer in step, on the same model
  const k0 = F.linePart(ml, ml.lines[nx]).k; m.mat[0].t = 5 * t; const k1 = F.linePart(ml, ml.lines[nx]).k; m.mat[0].t = t;
  ok(k1 > k0, 'link on a shell mesh: its stiffness follows the wall it joins', k0 + ' ' + k1);
  const again = F.solve({ kind: 'shell', X: m.X, conn: m.conn, mat: m.mat }, fix, f);
  near(again.U[6 * m.id(nx, 1) + 2], alone.U[6 * m.id(nx, 1) + 2], 1e-12, 'strip: without the beam the old answer comes back');
}

// ---------- 8. what is refused ----------
{
  const sec = B.tube(0.2, 0.01), X = row([0, 0, 0], [1, 0, 0], 1), fix3 = new Uint8Array([1, 1, 1, 0, 1, 1]), f3 = new Float64Array([0, 0, 0, 1, 0, 0]);
  const no = (lines, name) => { const r = F.solve(solidOf(X, lines), fix3, f3); ok(!r.ok && r.error === 'badline' && r.at === 0 && r.why && r.msg, name, r.error); };
  no([{ kind: 'beam', a: 0, b: 1, sec: sec, E: E }], 'a beam between nodes of a solid is refused');
  no([{ kind: 'link', a: 0, b: 1 }], 'a link between nodes of a solid is refused');
  no([{ kind: 'spring', a: 0, b: 1, k: 0 }], 'a spring of no stiffness is refused');
  no([{ kind: 'spring', a: 0, b: 0, k: 5 }], 'a part from a node to itself is refused');
  no([{ kind: 'rod', a: 0, b: 7, A: 1, E: 1 }], 'a part to a node that is not there is refused');
  no([{ kind: 'rod', a: 0, b: 1, A: 0, E: E }], 'a rod of no area is refused');
  no([{ kind: 'rope', a: 0, b: 1 }], 'an unknown kind of part is refused');
  const fix6 = new Uint8Array(12); hold(fix6, 0, 6); const f6 = new Float64Array(12); f6[8] = 1;
  const b0 = F.solve(shellOf(X, [{ kind: 'beam', a: 0, b: 1, sec: { A: 1, Iy: 0, Iz: 1, J: 1 }, E: E }]), fix6, f6);
  ok(!b0.ok && b0.error === 'badline', 'a beam without a full section is refused', b0.error);
  const same = F.solve(shellOf(new Float64Array(6), [{ kind: 'beam', a: 0, b: 1, sec: sec, E: E }]), fix6, f6);
  ok(!same.ok && same.error === 'badline', 'a beam of no length is refused', same.error);
  const loose = F.solve(shellOf(row([0, 0, 0], [2, 0, 0], 2), [{ kind: 'beam', a: 0, b: 1, sec: sec, E: E }]), new Uint8Array(18).fill(0).map((v, i) => i < 6 ? 1 : 0), (() => { const f = new Float64Array(18); f[8] = 1; return f; })());
  ok(!loose.ok && loose.error === 'unstable', 'a node that nothing holds or joins is reported as loose', loose.error);
  ok(F.solve(shellOf(X, []), fix6, f6).error === 'empty', 'a model with neither elements nor parts is empty');
  // vibration modes with such parts wait for their own step
  const m = strip(1, 0.2, 4, 1, 0.01); m.lines = [{ kind: 'spring', a: 0, b: 5, k: 100 }];
  const md = F.modes(m, new Uint8Array(6 * m.nn), 3);
  ok(!md.ok && md.error === 'lines' && md.msg, 'vibration modes with such parts are refused for now', md.error);
  const DYN = require('../src/dyn.js'), fx = new Uint8Array(6 * m.nn); hold(fx, 0, 6); hold(fx, 1, 6);
  const fl = new Float64Array(6 * m.nn); fl[6 * (m.nn - 1) + 2] = -10;
  const tr = DYN.m3s(F, m, fx, fl, { planOnly: true });
  ok(!tr.ok && tr.error === 'lines' && tr.msg, 'a run in time with such parts is refused for now', tr.error);
  const HT = require('../src/heat.js'), th = HT.load(m, { t0: 20, alpha: [12e-6], even: 60 }, new Float64Array(6 * m.nn));
  ok(th && th.ok === false && th.error === 'lines', 'a temperature load on a model with such parts is refused for now', th && th.error);
  delete m.lines;
  ok(HT.load(m, { t0: 20, alpha: [12e-6], even: 60 }, new Float64Array(6 * m.nn)).ok, 'and still works without them');
  ok(F.modes(m, new Uint8Array(6 * m.nn), 3).ok, 'and the modes still run without them');
  ok(DYN.m3s(F, m, fx, fl, { planOnly: true }).ok, 'and so does a run in time');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
