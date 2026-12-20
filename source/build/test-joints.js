// Checks joints: one node, such as the end of a beam, tied to a ring or a patch of shell nodes with stiff links.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 210e9, NU = 0.3, G = E / (2 * (1 + NU)), RHO = 7850, TWO_PI = 2 * Math.PI;

// a round tube of shell elements along x, from x0 over the length L: nc nodes round, nz elements along
function tube(D, t, L, nc, nz, x0) {
  const r = (D - t) / 2, nn = nc * (nz + 1), X = new Float64Array(3 * nn), conn = new Int32Array(4 * nc * nz), id = (i, j) => j * nc + (i % nc);
  for (let j = 0; j <= nz; j++) for (let i = 0; i < nc; i++) { const a = TWO_PI * i / nc; X[3 * id(i, j)] = x0 + L * j / nz; X[3 * id(i, j) + 1] = r * Math.cos(a); X[3 * id(i, j) + 2] = r * Math.sin(a); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nc; i++) conn.set([id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)], 4 * (j * nc + i));
  const m = { kind: 'shell', X: X, conn: conn, mat: [{ E: E, nu: NU, t: t, rho: RHO }] };
  m.ring = (j) => { const a = []; for (let i = 0; i < nc; i++) a.push(id(i, j)); return a; };
  return m;
}
function beamsFrom(m, from, p, q, n, sec) { let prev = from; for (let k = 1; k <= n; k++) { const b = F.addNode(m, [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n, p[2] + (q[2] - p[2]) * k / n]); m.lines.push({ kind: 'beam', a: prev, b: b, sec: sec, E: E, nu: NU, rho: RHO }); prev = b; } return prev; }
function holdNodes(m, nodes) { const fix = new Uint8Array(2 * m.X.length); nodes.forEach((n) => { for (let d = 0; d < 6; d++) fix[6 * n + d] = 1; }); return fix; }
function load(m, node, d, P) { const f = new Float64Array(2 * m.X.length); f[6 * node + d] = P; return f; }

const D = 0.5, t = 0.01, L1 = 5, L2 = 5, L = L1 + L2, P = 1e4, sec = B.tube(D, t);
const WAYS = [['bending', 2, P * L * L * L / (3 * E * sec.Iy) + P * L / (G * sec.Asz)], ['a pull', 0, P * L / (E * sec.A)], ['a twist', 3, P * L / (G * sec.J)]];

// a tube held at x = 0, joined at its far ring to a beam of the same section that runs on to x = L
function half(nc, nz) {
  const m = tube(D, t, L1, nc, nz, 0), c = F.addNode(m, [L1, 0, 0]), jt = F.joint(m, c, m.ring(nz)), tip = beamsFrom(m, c, [L1, 0, 0], [L, 0, 0], 10, sec);
  return { m: m, jt: jt, c: c, tip: tip, fix: holdNodes(m, m.ring(0)) };
}
// the same length all in shell elements, loaded through a joint on its end ring
function whole(nc, nz) {
  const m = tube(D, t, L, nc, 2 * nz, 0), c = F.addNode(m, [L, 0, 0]); F.joint(m, c, m.ring(2 * nz));
  return { m: m, tip: c, fix: holdNodes(m, m.ring(0)) };
}

// ---------- 1. a shell tube carried on by a beam, against one continuous beam and against the tube all in shells ----------
{
  const errs = {};
  for (const nc of [16, 24, 32]) {
    const h = half(nc, nc * 5 / 4), w = nc === 24 ? whole(nc, nc * 5 / 4) : null;
    WAYS.forEach((way) => {
      const r = F.solve(h.m, h.fix, load(h.m, h.tip, way[1], P));
      ok(r.ok, nc + ' round: ' + way[0] + ' solves', r.error);
      const e = r.U[6 * h.tip + way[1]] / way[2] - 1; (errs[way[0]] = errs[way[0]] || []).push(Math.abs(e));
      ok(Math.abs(e) < (nc === 16 ? 0.03 : nc === 24 ? 0.013 : 0.007), nc + ' round: under ' + way[0] + ' the end moves as one continuous beam would', (100 * e).toFixed(2) + ' %');
      if (w) {
        const rw = F.solve(w.m, w.fix, load(w.m, w.tip, way[1], P));
        near(r.U[6 * h.tip + way[1]], rw.U[6 * w.tip + way[1]], way[1] === 3 ? 0.012 : 0.006, nc + ' round: under ' + way[0] + ' half tube and half beam move as the tube all in shells');
      }
      if (way[1] === 2) {
        const jf = F.jointForces(h.m, r.U, h.jt);
        near(jf.f[2], P, 1e-6, nc + ' round: the joint passes the whole force on to the tube');
        near(jf.m[1], -P * L2, 1e-6, nc + ' round: and the moment of the force about the joint');
        ok(Math.abs(jf.f[0]) + Math.abs(jf.f[1]) + Math.abs(jf.m[0]) + Math.abs(jf.m[2]) < 1e-6 * P * L2, nc + ' round: and nothing in the other directions');
        ok(jf.most > 0 && jf.most < P * L2, nc + ' round: the largest force in one link is given', jf.most);
        let rz = 0; h.m.ring(0).forEach((n) => { rz += r.R[6 * n + 2]; });
        near(rz, -P, 1e-6, nc + ' round: the held ring carries the load');
      }
    });
  }
  ok(errs.bending[2] < errs.bending[1] && errs.bending[1] < errs.bending[0], 'a finer tube comes closer to the beam', errs.bending.join(' '));
  ok(errs['a twist'][2] < errs['a twist'][0], 'in twisting too', errs['a twist'].join(' '));
}

// ---------- 2. the ring moves as one rigid piece, by both solvers ----------
{
  const h = half(24, 30), f = load(h.m, h.tip, 2, P); f[6 * h.tip + 3] = 0.2 * P;
  const r = F.solve(h.m, h.fix, f, { method: 'profile' }), s = F.solve(h.m, h.fix, f, { method: 'sparse' });
  ok(r.ok && s.ok && s.solver === 'sparse', 'both solvers take a model with a joint', r.error || s.error);
  near(s.U[6 * h.tip + 2], r.U[6 * h.tip + 2], 1e-6, 'with the same answer at the end of the beam');
  const U = r.U, c = h.c, th = [U[6 * c + 3], U[6 * c + 4], U[6 * c + 5]]; let worst = 0, big = 0;
  h.m.ring(30).forEach((n) => {
    const rr = [h.m.X[3 * n] - h.m.X[3 * c], h.m.X[3 * n + 1] - h.m.X[3 * c + 1], h.m.X[3 * n + 2] - h.m.X[3 * c + 2]];
    const want = [U[6 * c] + th[1] * rr[2] - th[2] * rr[1], U[6 * c + 1] + th[2] * rr[0] - th[0] * rr[2], U[6 * c + 2] + th[0] * rr[1] - th[1] * rr[0]];
    for (let d = 0; d < 3; d++) { worst = Math.max(worst, Math.abs(U[6 * n + d] - want[d])); big = Math.max(big, Math.abs(want[d])); worst = Math.max(worst, Math.abs(U[6 * n + 3 + d] - th[d]) * D / 2); }
  });
  ok(worst < 1e-4 * big, 'every node of the ring moves and turns with the centre, as on a rigid flange', worst / big);
}

// ---------- 3. the other way round: a beam held at its root, carried on by a shell tube ----------
{
  const nc = 24, nz = 30, m = tube(D, t, L2, nc, nz, L1); m.lines = [];
  const root = F.addNode(m, [0, 0, 0]), c = beamsFrom(m, root, [0, 0, 0], [L1, 0, 0], 10, sec); F.joint(m, c, m.ring(0));
  const tip = F.addNode(m, [L, 0, 0]); F.joint(m, tip, m.ring(nz));
  const fix = holdNodes(m, [root]);
  WAYS.forEach((way) => {
    const r = F.solve(m, fix, load(m, tip, way[1], P));
    near(r.U[6 * tip + way[1]], way[2], 0.013, 'beam first, tube after: under ' + way[0] + ' the end moves as one continuous beam would');
    if (way[1] === 2) near(r.R[6 * root + 4], P * L, 1e-6, 'beam first, tube after: the held root carries the moment P L');
  });
}

// ---------- 4. vibration modes of the joined model ----------
{
  const h = half(24, 30), r = F.modes(h.m, h.fix, 4);
  ok(r.ok && r.converged, 'the modes of the joined model run', r.error);
  // all in beams, for comparison
  const X = new Float64Array(3 * 21); for (let i = 0; i <= 20; i++) X[3 * i] = L * i / 20;
  const lines = []; for (let i = 0; i < 20; i++) lines.push({ kind: 'beam', a: i, b: i + 1, sec: sec, E: E, nu: NU, rho: RHO });
  const bm = { kind: 'shell', X: X, conn: new Int32Array(0), mat: h.m.mat, lines: lines }, bf = new Uint8Array(6 * 21); for (let d = 0; d < 6; d++) bf[d] = 1;
  const rb = F.modes(bm, bf, 4);
  near(r.modes[0].f, rb.modes[0].f, 0.012, 'first bending mode: half tube and half beam swing as the beam alone');
  near(r.modes[1].f, r.modes[0].f, 1e-3, 'it comes twice, as for any round tube');
  near(r.modes[2].f, rb.modes[2].f, 0.02, 'second bending mode: the same');
  near(r.mass, rb.mass, 0.012, 'the mass of the joined model is that of the beam alone');
  const w = whole(24, 30), rw = F.modes(w.m, w.fix, 2);
  near(r.modes[0].f, rw.modes[0].f, 0.008, 'first bending mode: as the tube all in shells');
}

// ---------- 5. a column standing on a plate, joined to a patch of its nodes ----------
{
  const a = 2, n = 20, tp = 0.02, hgt = 1.5, id = (i, j) => i * (n + 1) + j, P2 = 2000, col = B.tube(0.12, 0.006);
  function plate() {
    const nn = (n + 1) * (n + 1), X = new Float64Array(3 * nn), conn = new Int32Array(4 * n * n);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { X[3 * id(i, j)] = a * (i / n - 0.5); X[3 * id(i, j) + 1] = a * (j / n - 0.5); }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) conn.set([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)], 4 * (i * n + j));
    const edge = []; for (let i = 0; i <= n; i++) edge.push(id(i, 0), id(i, n), id(0, i), id(n, i));
    return { m: { kind: 'shell', X: X, conn: conn, mat: [{ E: E, nu: NU, t: tp, rho: RHO }], lines: [] }, edge: edge };
  }
  function column(radius) {
    const p = plate(), m = p.m, mid = id(n / 2, n / 2);
    let foot = mid, jt = null;
    if (radius > 0) jt = F.joint(m, mid, F.nodesNear(m, [0, 0, 0], radius));   // the column stands on the plate's own middle node, which is tied to its neighbours
    const top = beamsFrom(m, foot, [0, 0, 0], [0, 0, hgt], 6, col);
    const r = F.solve(m, holdNodes(m, p.edge), load(m, top, 0, P2));
    return { m: m, r: r, top: top, jt: jt, sway: r.ok ? r.U[6 * top] : NaN };
  }
  const point = column(0), small = column(0.11), wide = column(0.21), stiff = P2 * hgt * hgt * hgt / (3 * E * col.Iy) + P2 * hgt / (G * col.Asz);
  ok(point.r.ok && small.r.ok && wide.r.ok, 'column on a plate: all three ways of joining solve', point.r.error || small.r.error || wide.r.error);
  ok(small.jt.lines.length === 4 && wide.jt.lines.length === 12, 'column on a plate: the patch takes the nodes within its radius', small.jt.lines.length + ' ' + wide.jt.lines.length);
  ok(point.sway > small.sway && small.sway > wide.sway && wide.sway > stiff, 'column on a plate: a wider patch gives a firmer foot, and none is firmer than a rigid floor', [point.sway, small.sway, wide.sway, stiff].join(' '));
  ok(point.sway > 1.3 * wide.sway, 'column on a plate: on a single node the column leans far more than on a patch', point.sway / wide.sway);
  const jf = F.jointForces(wide.m, wide.r.U, wide.jt);
  ok(Math.abs(jf.f[0]) > 0.3 * P2 && Math.abs(jf.f[0]) < P2, 'column on a plate: the links hand part of the push to the neighbours, the middle node keeps the rest', jf.f[0]);
  ok(Math.abs(jf.m[1]) > 0.5 * P2 * hgt && Math.abs(jf.m[1]) < 1.001 * P2 * hgt, 'column on a plate: and most of the moment, which one node could not take', jf.m[1] / (P2 * hgt));
}

// ---------- 6. the helpers themselves ----------
{
  const m = tube(D, t, 1, 8, 2, 0), before = m.X.length / 3, c = F.addNode(m, [1, 0, 0]);
  ok(c === before && m.X.length === 3 * (before + 1) && m.X[3 * c] === 1, 'addNode puts a node at the end of the list and gives its number');
  const near1 = F.nodesNear(m, [1, 0, 0], 0.3);
  ok(near1.length === 8 && near1.indexOf(c) < 0, 'nodesNear gives the nodes of the mesh in reach, and leaves out a node no element uses', near1.join(' '));
  const nearest = F.nodesNear(m, [1, 0.3, 0], 0.5);
  ok(nearest[0] === m.ring(2)[0], 'nodesNear gives the nearest first', nearest.join(' '));
  ok(F.nodesNear(m, [50, 0, 0], 0.3).length === 0, 'nodesNear gives nothing when nothing is in reach');
  const jt = F.joint(m, c, m.ring(2).concat(m.ring(2)).concat([c]));
  ok(jt.lines.length === 8 && m.lines.length === 8 && m.lines.every((l) => l.kind === 'link' && l.a === c), 'joint adds one link for each node of the ring, once, and none to the centre itself');
  const soft = F.joint(tube(D, t, 1, 8, 2, 0), 0, [1, 2], { k: 5e6 });
  ok(soft.lines.length === 2, 'joint takes a stiffness of its own');
  const thrown = (fn) => { try { fn(); return false; } catch (e) { return /joint/.test(e.message); } };
  ok(thrown(() => F.joint({ kind: 'solid', X: new Float64Array(24), conn: new Int32Array(8), mat: m.mat }, 0, [1])), 'joint is refused on a solid model');
  ok(thrown(() => F.joint(m, c, [])), 'joint is refused without a ring');
  ok(thrown(() => F.joint(m, c, [c])), 'joint is refused when the ring is only the centre');
  const m2 = tube(D, t, 1, 8, 2, 0), c2 = F.addNode(m2, [m2.X[0], m2.X[1], m2.X[2]]);
  ok(thrown(() => F.joint(m2, c2, [0])), 'joint is refused when a ring node sits on the centre');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
