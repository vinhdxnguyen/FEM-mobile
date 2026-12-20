// Checks shells and bricks in one model (kind 'joined' in core3s.js): bricks alone and shells alone give the numbers of the solid
// and of the shell model, a plate carried on from a solid block bends as one beam once a seam closes the hinge between them,
// a beam stands on a solid through a joint, and what such a model is refused.
'use strict';
const F = require('../src/core3s.js'), B3 = require('../src/core3d.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function near(a, b, rel, name) { ok(Math.abs(a - b) <= rel * Math.abs(b) + 1e-14, name, 'got ' + a + ' want ' + b); }
const E = 210e9, RHO = 7850, L = 2, b = 0.5, h = 0.1, P = 1000, EI = E * b * h * h * h / 12, G = E / 2;

// nx by ny by nz bricks over lx, ly, lz; z runs from -lz/2 to lz/2
function bricks(nx, ny, nz, lx, ly, lz) {
  const X = [], id = (i, j, k) => (i * (ny + 1) + j) * (nz + 1) + k, c = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) X.push(lx * i / nx, ly * j / ny, -lz / 2 + lz * k / nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) c.push(id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1));
  return { X, c, id };
}
// nx by ny shell elements over lx, ly in the plane z = 0
function plate(nx, ny, lx, ly) {
  const X = [], c = [], id = (i, j) => i * (ny + 1) + j;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) X.push(lx * i / nx, ly * j / ny, 0);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) c.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1));
  return { X, c, id };
}
function ends(X, nd, held) {   // hold x = 0 (the first `held` unknowns of each node), and share P over the nodes at x = L, pushing down
  const nn = X.length / 3, fix = new Uint8Array(nd * nn), Fv = new Float64Array(nd * nn), tip = [];
  for (let n = 0; n < nn; n++) { if (X[3 * n] === 0) for (let k = 0; k < held; k++) fix[nd * n + k] = 1; if (Math.abs(X[3 * n] - L) < 1e-12) tip.push(n); }
  tip.forEach((n) => { Fv[nd * n + 2] = -P / tip.length; });
  return { fix, Fv, tip, nn };
}

// ---------- 1. bricks alone: the numbers of the solid model ----------
{
  const g = bricks(20, 4, 2, L, b, h), mat = [{ E, nu: 0.3, rho: RHO }];
  const ms = { kind: 'solid', X: new Float64Array(g.X), conn: new Int32Array(g.c), mat }, mj = F.join({ X: new Float64Array(g.X), solids: g.c, mat });
  const a3 = ends(g.X, 3, 3), a6 = ends(g.X, 6, 3), rs = F.solve(ms, a3.fix, a3.Fv), rj = F.solve(mj, a6.fix, a6.Fv);
  ok(rs.ok && rj.ok, 'a joined model of bricks alone solves', rj.error);
  ok(mj.kind === 'joined' && mj.nSolid === 160 && mj.nShell === 0 && F.dims(mj).nd === 6 && F.dims(mj).nen === 8, 'eight nodes a row, six unknowns a node');
  let d = 0, m = 0, turn = 0; for (let n = 0; n < a3.nn; n++) for (let k = 0; k < 3; k++) { d = Math.max(d, Math.abs(rs.U[3 * n + k] - rj.U[6 * n + k])); m = Math.max(m, Math.abs(rs.U[3 * n + k])); turn = Math.max(turn, Math.abs(rj.U[6 * n + 3 + k])); }
  ok(d <= 1e-12 * m && turn === 0 && rj.n === rs.n, 'the same movements as the solid model, with the same number of unknowns: the turns of its nodes are held', d / m + ' ' + rj.n + ' ' + rs.n);
  ok(F.turning(mj).every((v) => v === 0) && F.turnsHeld(mj, a6.fix).reduce((s, v) => s + v, 0) === a6.fix.reduce((s, v) => s + v, 0) + 3 * a6.nn, 'no node of a brick turns by itself');
  ok(F.turnsHeld(ms, a3.fix) === a3.fix, 'a solid or shell model is left as it is');
  const ws = new Float64Array(3 * a3.nn), wj = new Float64Array(6 * a6.nn), m1 = F.weight(ms, [0, 0, -9.81], ws), m2 = F.weight(mj, [0, 0, -9.81], wj);
  let dw = 0; for (let n = 0; n < a3.nn; n++) dw = Math.max(dw, Math.abs(ws[3 * n + 2] - wj[6 * n + 2]));
  near(m2, RHO * L * b * h, 1e-9, 'its mass is the mass of the block'); ok(m1 === m2 && dw === 0, 'and its weight is the solid model\'s weight');
  const fs = F.modes(ms, a3.fix, 4), fj = F.modes(mj, a6.fix, 4);
  ok(fs.ok && fj.ok && fj.modes.every((q, i) => Math.abs(q.f - fs.modes[i].f) < 1e-9 * q.f), 'and its vibration modes are the solid model\'s', fj.ok ? fj.modes.map((q) => q.f).join(' ') : fj.error);
  const cs = F.centres(ms, rs.U), cj = F.centres(mj, rj.U); let dc = 0, mc = 0; for (let i = 0; i < cs.length; i++) { dc = Math.max(dc, Math.abs(cs[i] - cj[i])); mc = Math.max(mc, Math.abs(cs[i])); }
  ok(cs.length === cj.length && dc <= 1e-9 * mc, 'and so are the stresses at the centres of its bricks', dc / mc);
}

// ---------- 2. shells alone: the numbers of the shell model ----------
{
  const g = plate(20, 4, L, b), mat = [{ E, nu: 0.3, t: h, rho: RHO }];
  const ms = { kind: 'shell', X: new Float64Array(g.X), conn: new Int32Array(g.c), mat }, mj = F.join({ X: new Float64Array(g.X), shells: g.c, mat });
  const a = ends(g.X, 6, 6), rs = F.solve(ms, a.fix, a.Fv), rj = F.solve(mj, a.fix, a.Fv);
  ok(rs.ok && rj.ok && mj.nShell === 80, 'a joined model of shells alone solves', rj.error);
  let d = 0, m = 0; for (let i = 0; i < rs.U.length; i++) { d = Math.max(d, Math.abs(rs.U[i] - rj.U[i])); m = Math.max(m, Math.abs(rs.U[i])); }
  ok(d <= 1e-10 * m && rj.n === rs.n, 'the same movements and turns as the shell model', d / m);
  ok(F.turning(mj).every((v) => v === 1), 'every node of a shell turns');
  const fs = F.modes(ms, a.fix, 4), fj = F.modes(mj, a.fix, 4);
  ok(fs.ok && fj.ok && fj.modes.every((q, i) => Math.abs(q.f - fs.modes[i].f) < 1e-8 * q.f) && Math.abs(fj.mass - fs.mass) < 1e-9 * fs.mass, 'and the same vibration modes and mass');
  const cs = F.centres(ms, rs.U), cj = F.centres(mj, rj.U); let dc = 0, mc = 0; for (let i = 0; i < cs.length; i++) { dc = Math.max(dc, Math.abs(cs[i] - cj[i])); mc = Math.max(mc, Math.abs(cs[i])); }
  ok(dc <= 1e-9 * mc, 'and the same forces and moments at the centres of its elements', dc / mc);
  const w1 = new Float64Array(a.Fv.length), w2 = new Float64Array(a.Fv.length); near(F.weight(mj, [0, 0, -9.81], w2), F.weight(ms, [0, 0, -9.81], w1), 1e-12, 'and the same weight');
}

// ---------- 3. a plate carried on from a solid block ----------
// the root half in bricks, the outer half a shell on the middle plane, sharing the nodes of that plane where they meet
function half(nxs, ny, nz, seam) {
  const g = bricks(nxs, ny, nz, L / 2, b, h), X = g.X.slice(), sh = [], mid = nz / 2, col = [], edge = [];
  for (let j = 0; j <= ny; j++) { col.push([g.id(nxs, j, mid)]); edge.push(g.id(nxs, j, mid)); }
  for (let i = 1; i <= nxs; i++) for (let j = 0; j <= ny; j++) { X.push(L / 2 + (L / 2) * i / nxs, b * j / ny, 0); col[j].push(X.length / 3 - 1); }
  for (let i = 0; i < nxs; i++) for (let j = 0; j < ny; j++) sh.push(col[j][i], col[j][i + 1], col[j + 1][i + 1], col[j + 1][i]);
  const m = F.join({ X: new Float64Array(X), shells: sh, solids: g.c, mat: [{ E, nu: 0, t: h, rho: RHO }, { E, nu: 0, rho: RHO }], smat: new Uint8Array(sh.length / 4), bmat: new Uint8Array(g.c.length / 8).fill(1) });
  const jts = seam ? F.seam(m, edge) : null, a = ends(X, 6, 3);
  return Object.assign(a, { m, g, edge, jts, mid, nxs, ny, nz });
}
[[10, 4, 2, 0.005], [20, 8, 4, 0.004]].forEach(([nxs, ny, nz, tol]) => {
  const q = half(nxs, ny, nz, true), tag = nxs + ' by ' + ny + ' by ' + nz + ': ', r = F.solve(q.m, q.fix, q.Fv);
  ok(r.ok && r.residual < 1e-7, tag + 'the block with its plate solves', r.error || r.residual);
  if (!r.ok) return;
  let w = 0; q.tip.forEach((n) => { w -= r.U[6 * n + 2] / q.tip.length; });
  const ref = P * L * L * L / (3 * EI) + 1.2 * P * L / (G * b * h);
  near(w, ref, tol, tag + 'the free end drops as one beam of the whole length does');
  ok(q.jts.length === q.ny + 1 && q.jts.every((j) => j.lines.length === q.nz), tag + 'the seam ties every node of the edge to the brick nodes above and below it, through the depth the plate covers');
  const tn = F.turning(q.m); let onSolid = 0; for (let n = 0; n < q.g.X.length / 3; n++) onSolid += tn[n];
  ok(onSolid === (q.nz + 1) * (q.ny + 1), tag + 'only the nodes of the seam turn among those of the block', onSolid);
  // the moment and the shear the plate hands to the block: sum of the forces of the links and of the shell at the seam is the load
  const cen = F.centres(q.m, r.U), ns = q.m.nShell;
  // moment per width in the first row of shell elements: P (L/2 - x) / b about y, x at the element centre
  const x1 = L / 2 + (L / 2) / (2 * nxs); let mx = 0; for (let j = 0; j < q.ny; j++) mx += Math.abs(cen[6 * j + 3]) / q.ny;
  near(mx, P * (L - x1) / b, 0.02, tag + 'the plate carries the moment of the load at its first row of elements');
  // bending stress in the block near the root: top layer of bricks, first column
  const e0 = ns + (0 * q.ny + 0) * q.nz + (q.nz - 1), zc = h / 2 - h / (2 * q.nz), xc = (L / 2) / (2 * nxs);
  near(Math.abs(cen[6 * e0]), P * (L - xc) * zc / (b * h * h * h / 12), 0.05, tag + 'and the block the bending stress of the whole beam at its root');
  // vibration: the first mode of the whole cantilever
  const md = F.modes(q.m, q.fix, 3), f1 = (1.8751 * 1.8751 / (2 * Math.PI)) * Math.sqrt(EI / (RHO * b * h * L * L * L * L));
  ok(md.ok, tag + 'its modes run', md.error);
  if (md.ok) { near(md.modes[0].f, f1, 0.005, tag + 'the first mode is that of the whole beam'); near(md.mass, RHO * b * h * L, 1e-9, tag + 'and the mass is that of block and plate'); }
  // by the sparse factor too
  const r2 = F.solve(q.m, q.fix, q.Fv, { method: 'sparse' }); let d = 0, m = 0; if (r2.ok) for (let i = 0; i < r.U.length; i++) { d = Math.max(d, Math.abs(r.U[i] - r2.U[i])); m = Math.max(m, Math.abs(r.U[i])); }
  ok(r2.ok && r2.solver === 'sparse' && d < 1e-6 * m, tag + 'the sparse factor gives the same answer', r2.ok ? d / m : r2.error);
});
{
  // without the seam the shared nodes are a hinge: the plate can swing about its edge, and the model is turned away
  const q = half(10, 4, 2, false), r = F.solve(q.m, q.fix, q.Fv);
  ok(!r.ok && (r.error === 'unstable' || r.error === 'illcond'), 'without a seam the plate hangs on a hinge, and the model is turned away', r.ok ? 'solved' : r.error);
  // one layer of bricks has no node on the middle plane: the plate's edge then stands between the top and the bottom nodes
  const g = bricks(10, 4, 1, L / 2, b, h), X = g.X.slice(), sh = [], col = [], edge = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 4; j++) { X.push(L / 2 + (L / 2) * i / 10, b * j / 4, 0); (col[j] = col[j] || []).push(X.length / 3 - 1); if (i === 0) edge.push(X.length / 3 - 1); }
  for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) sh.push(col[j][i], col[j][i + 1], col[j + 1][i + 1], col[j + 1][i]);
  const m = F.join({ X: new Float64Array(X), shells: sh, solids: g.c, mat: [{ E, nu: 0, t: h, rho: RHO }, { E, nu: 0, rho: RHO }], smat: new Uint8Array(sh.length / 4), bmat: new Uint8Array(g.c.length / 8).fill(1) });
  const jts = F.seam(m, edge), a = ends(X, 6, 3), r1 = F.solve(m, a.fix, a.Fv);
  ok(r1.ok && jts.every((j) => j.lines.length === 2), 'a plate whose edge shares no node with the block is carried by the seam alone', r1.error);
  if (r1.ok) { let w = 0; a.tip.forEach((n) => { w -= r1.U[6 * n + 2] / a.tip.length; }); near(w, P * L * L * L / (3 * EI) + 1.2 * P * L / (G * b * h), 0.01, 'and drops as the whole beam does'); }
  let threw = false; try { F.seam(m, [a.tip[0]], { reach: 0.01 }); } catch (err) { threw = /no brick node/.test(err.message); }
  ok(threw, 'a seam with no brick node within reach says so');
  threw = false; try { F.seam({ kind: 'shell', X: m.X, conn: new Int32Array(sh), mat: [m.mat[0]] }, edge); } catch (err) { threw = true; }
  ok(threw, 'and a seam is for joined models');
}

// ---------- 4. a beam standing on a solid ----------
{
  // a square column, 0.2 m by 0.2 m: the lower metre in bricks, the upper metre a beam joined to the nodes of its top face
  const a = 0.2, H = 1, g = bricks(3, 3, 12, a, a, H), X = g.X.slice(), top = [];
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) top.push(g.id(i, j, 12));
  X.push(a / 2, a / 2, H / 2); const foot = X.length / 3 - 1; X.push(a / 2, a / 2, H / 2 + H / 2); const midn = X.length / 3 - 1; X.push(a / 2, a / 2, H / 2 + H); const head = X.length / 3 - 1;
  const m = F.join({ X: new Float64Array(X), solids: g.c, mat: [{ E, nu: 0, rho: RHO }] }), sec = B3.box(a, a, a / 2);
  ok(sec && sec.A > 0, 'a solid square section for the beam', JSON.stringify(sec));
  m.lines = [{ kind: 'beam', a: foot, b: midn, sec, E, G, rho: RHO }, { kind: 'beam', a: midn, b: head, sec, E, G, rho: RHO }];
  const jt = F.joint(m, foot, top), nn = X.length / 3, fix = new Uint8Array(6 * nn), Fv = new Float64Array(6 * nn);
  for (let n = 0; n < nn; n++) if (Math.abs(X[3 * n + 2] + H / 2) < 1e-12) for (let k = 0; k < 3; k++) fix[6 * n + k] = 1;
  Fv[6 * head] = P;
  const r = F.solve(m, fix, Fv), I = a * a * a * a / 12, LL = 2 * H, ref = P * LL * LL * LL / (3 * E * I) + 1.2 * P * LL / (G * a * a);
  ok(r.ok, 'the column with its beam solves', r.error);
  if (r.ok) {
    near(r.U[6 * head], ref, 0.02, 'the head moves as one column of the whole height does');
    const jf = F.jointForces(m, r.U, jt); near(Math.hypot(jf.m[0], jf.m[1], jf.m[2]), P * H, 1e-5, 'the joint hands the block the moment of the push'); near(Math.hypot(jf.f[0], jf.f[1], jf.f[2]), P, 1e-5, 'and the push itself');
    const tn = F.turning(m); let on = 0; for (let n = 0; n < nn; n++) on += tn[n];
    ok(on === top.length + 3, 'the nodes of the top face turn with the joint, the others are held', on);
    const md = F.modes(m, fix, 2), f1 = (1.8751 * 1.8751 / (2 * Math.PI)) * Math.sqrt(E * I / (RHO * a * a * LL * LL * LL * LL));
    ok(md.ok && Math.abs(md.modes[0].f - f1) < 0.03 * f1, 'and its first mode is that of the whole column', md.ok ? md.modes[0].f + ' against ' + f1 : md.error);
  }
}

// ---------- 5. what is refused, and what the builder checks ----------
{
  const q = half(10, 4, 2, true), DYN = require('../src/dyn.js'), HT = require('../src/heat.js');
  const tr = DYN.m3s(F, q.m, q.fix, q.Fv, { planOnly: true });
  ok(!tr.ok && tr.error === 'lines', 'a run in time is refused for now', tr.error);
  delete q.m.lines;
  const tr2 = DYN.m3s(F, q.m, q.fix, q.Fv, { planOnly: true }); ok(!tr2.ok && tr2.error === 'joined' && /shells and solids together/.test(tr2.msg), 'also without any link', tr2.error);
  const th = HT.load(q.m, { t0: 20, alpha: [12e-6, 12e-6], even: 60 }, new Float64Array(q.Fv.length));
  ok(th && th.ok === false && th.error === 'joined', 'a temperature load is refused for now', th && th.error);
  let threw = 0;
  try { F.join({ X: q.m.X, shells: [0, 1, 2, 3], mat: [{ E, nu: 0.3, rho: RHO }] }); } catch (err) { threw++; }
  try { F.join({ X: q.m.X, solids: [0, 1, 2, 3, 4, 5, 6, 7], mat: [{ E, nu: 0.3, t: 0.01, rho: RHO }] }); } catch (err) { threw++; }
  ok(threw === 2, 'a shell without a thickness and a brick with one are not taken');
  ok(F.isShell(q.m, 0) && !F.isShell(q.m, q.m.nShell) && F.signature(q.m).indexOf('joined') === 0, 'a row is told by its material');
  // loads: a pressure on the plate, a pressure on the top of the block and a weight per square metre each give their own total
  {
    const z = half(10, 4, 2, true), n6 = z.Fv.length, sum = (v) => { let t = 0; for (let i = 2; i < v.length; i += 6) t += v[i]; return t; };
    const sh = []; for (let e = 0; e < z.m.nShell; e++) sh.push(e);
    const f1 = new Float64Array(n6); F.shellPressure(z.m, sh, 1000, f1);
    near(Math.abs(sum(f1)), 1000 * (L / 2) * b, 1e-9, 'a pressure on the plate of a joined model gives pressure times area');
    const f2 = new Float64Array(n6); F.shellArea(z.m, sh, [0, 0, -50], f2); near(sum(f2), -50 * (L / 2) * b, 1e-9, 'a weight per square metre too');
    const tops = []; for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) tops.push([z.m.nShell + (i * 4 + j) * 2 + 1, 1]);
    const f3 = new Float64Array(n6), ar = F.solidFace(z.m, tops, 'p', 2000, f3);
    near(ar, (L / 2) * b, 1e-9, 'the top of the block has its area'); near(sum(f3), -2000 * (L / 2) * b, 1e-9, 'and a pressure on it pushes down with pressure times area');
    let turnLoad = 0; for (let i = 0; i < n6; i++) if (i % 6 > 2) turnLoad += Math.abs(f1[i]) + Math.abs(f3[i]); ok(turnLoad === 0, 'no load lands on a turn');
    const all = new Float64Array(n6); for (let i = 0; i < n6; i++) all[i] = f1[i] + f3[i];
    const r = F.solve(z.m, z.fix, all); ok(r.ok && Math.abs(r.R.reduce((t, v, i) => t + (i % 6 === 2 ? v : 0), 0) + sum(all)) < 1e-6 * Math.abs(sum(all)), 'and the supports carry them', r.error);
    // a spring to the ground that resists one turn frees that turn alone on a node of bricks
    const zz = half(10, 4, 2, true), nb = zz.g.id(3, 2, 2); zz.m.points = [{ n: nb, k: [0, 0, 0, 0, 5e6, 0] }];
    const hd = F.turnsHeld(zz.m, zz.fix); ok(hd[6 * nb + 3] === 1 && hd[6 * nb + 4] === 0 && hd[6 * nb + 5] === 1 && F.turning(zz.m)[nb] === 0, 'a turning spring frees its own turn of a brick node, and no other');
  }
  const q2 = half(10, 4, 2, true), free = F.solve(q2.m, new Uint8Array(q2.fix.length), q2.Fv);
  ok(!free.ok && free.error === 'nosupport', 'a joined model that nothing holds is told so, though the turns of its bricks are held', free.error);
  const fm = F.modes(q2.m, new Uint8Array(q2.fix.length), 8);
  ok(fm.ok && fm.modes.filter((x) => x.rigid).length === 6, 'and floats in six rigid ways in the modes', fm.ok ? fm.modes.map((x) => x.f.toFixed(2)).join(' ') : fm.error);
}

// ---------- 6. the same, with the bricks carried by a shell model as parts (model.solids) ----------
{
  const q = half(10, 4, 2, false), ns = q.m.nShell, sh = new Int32Array(4 * ns), so = new Int32Array(q.m.conn.subarray(8 * ns));
  for (let e = 0; e < ns; e++) for (let k = 0; k < 4; k++) sh[4 * e + k] = q.m.conn[8 * e + k];
  const m = { kind: 'shell', X: q.m.X, conn: sh, mat: [q.m.mat[0]], solids: { conn: so, mat: [{ E, nu: 0, rho: RHO }] } };
  ok(F.nSolids(m) === 80 && F.hasParts(m) && F.dims(m).nen === 4 && F.dims(m).ne === ns, 'a shell model keeps its own mesh and counts the bricks as parts');
  const j1 = F.seam(q.m, q.edge), j2 = F.seam(m, q.edge);
  ok(j2.length === j1.length && j2.every((j, i) => j.lines.length === j1[i].lines.length), 'the seam finds the same brick nodes');
  const r1 = F.solve(q.m, q.fix, q.Fv), r2 = F.solve(m, q.fix, q.Fv);
  let d = 0, mx = 0; if (r1.ok && r2.ok) for (let i = 0; i < r1.U.length; i++) { d = Math.max(d, Math.abs(r1.U[i] - r2.U[i])); mx = Math.max(mx, Math.abs(r1.U[i])); }
  ok(r1.ok && r2.ok && d <= 1e-12 * mx, 'and it gives the numbers of the joined model', r2.ok ? d / mx : r2.error);
  const f1 = F.modes(q.m, q.fix, 3), f2 = F.modes(m, q.fix, 3);
  ok(f1.ok && f2.ok && f2.modes.every((x, i) => Math.abs(x.f - f1.modes[i].f) < 1e-9 * x.f) && Math.abs(f2.mass - f1.mass) < 1e-9 * f1.mass, 'in the vibration modes and the mass too', f2.ok ? '' : f2.error);
  const w1 = new Float64Array(q.Fv.length), w2 = new Float64Array(q.Fv.length); near(F.weight(m, [0, 0, -9.81], w2), F.weight(q.m, [0, 0, -9.81], w1), 1e-12, 'and in the weight');
  ok(F.signature(m) !== F.signature(Object.assign({}, m, { solids: null })), 'the bricks are part of what makes a model itself');
  // the faces the bricks are drawn with: the outside of the block, on its nodes
  const sk = F.partSkin(m, 0.01); let nf = 0; for (let i = 0; i < sk.kind.length; i++) if (sk.kind[i] === 5) nf++;
  ok(nf === 2 * (10 * 4 + 10 * 2 + 4 * 2) && sk.edge.length > 0, 'the bricks are drawn by their outside faces', nf);
  let outward = true; const cx = L / 4, cy = b / 2;
  for (let i = 0; i < sk.kind.length; i++) if (sk.kind[i] === 5) {
    const v = [0, 1, 2, 3].map((k) => sk.quad[4 * i + k]), P = v.map((k) => [sk.V[3 * k], sk.V[3 * k + 1], sk.V[3 * k + 2]]);
    const u = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]], w = [P[3][0] - P[1][0], P[3][1] - P[1][1], P[3][2] - P[1][2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], c = [(P[0][0] + P[2][0]) / 2 - cx, (P[0][1] + P[2][1]) / 2 - cy, (P[0][2] + P[2][2]) / 2];
    if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] <= 0) outward = false;
  }
  ok(outward, 'each turned to the outside');
  const vm = F.skinStress(m, sk, r2.U, 'vm'), sx = F.skinSolid(m, sk, r2.U, 'xx'), p1 = F.skinSolid(m, sk, r2.U, 'p1'), p3 = F.skinSolid(m, sk, r2.U, 'p3');
  const root = P * L * (h / 2) / (b * h * h * h / 12);
  // without the blocks an example knows, a node takes the mean of the cells round it: with two cells through the depth that is the stress half way out
  ok(vm.sTop > 0.4 * root && vm.sTop < 0.6 * root && vm.sAt >= 0 && m.X[3 * vm.sAt] < 0.2, 'the largest stress of the bricks is the bending stress near the root, as their centres see it', vm.sTop / root);
  ok(Math.abs(sx.hi + sx.lo) < 0.05 * sx.hi && sx.hi > 0.4 * root && p1.hi >= sx.hi - 1e-6 * sx.hi && p3.lo <= sx.lo + 1e-6 * sx.hi, 'pull on top, push below, and the principal stresses outside them', sx.lo + ' ' + sx.hi);
  near(F.stressOf6([3, 0, 0, 4, 0, 0], 'p1'), 5.772001872658765, 1e-9, 'a principal stress by hand'); near(F.stressOf6([1, 2, 3, 0, 0, 0], 'p3'), 1, 1e-12, 'and without shear');
  const DYN = require('../src/dyn.js'); delete m.lines; ok(DYN.m3s(F, m, q.fix, q.Fv, { planOnly: true }).error === 'lines', 'a run in time is refused for now');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
