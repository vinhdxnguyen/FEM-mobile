// Checks the brick for thin walls (core-rs/src/wall3s.rs), the beams that sit on it (seat and beamTie in core3s.js) and plates turned into cells (thick3s.js):
// textbook shells beside the plates and the plain brick, beams on two and on four nodes, and walls that meet at corners, at joints and in a blade's tail.
'use strict';
const F = require('../src/core3s.js'), B = require('../src/core3d.js'), TH = require('../src/thick3s.js'), X3 = require('../src/models3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const PI = Math.PI, hyp = Math.hypot, near = (a, b, r) => Math.abs(a - b) <= r * Math.abs(b);

// ---------- 1. textbook shells: plates, plain bricks and bricks for thin walls on one middle surface ----------
/* nu x nv cells on the points P(i, j) with the ways through the wall N(i, j); round: closed in i */
function sheet(nu, nv, P, N, t, mat, round) {
  const w = round ? nu : nu + 1, id = (i, j) => (round ? i % nu : i) + w * j, mid = [], dir = [], q = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < w; i++) { mid.push(P(i, j)); dir.push(N(i, j)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) q.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  const nn = mid.length, X = new Float64Array(6 * nn); mid.forEach((p, n) => p.forEach((v, k) => { X[3 * n + k] = v - dir[n][k] * t / 2; X[3 * (nn + n) + k] = v + dir[n][k] * t / 2; }));
  const solid = (wall) => ({ kind: 'solid', X, conn: Int32Array.from(q.flatMap((e) => e.concat(e.map((n) => n + nn)))), emat: new Uint8Array(q.length), mat: [Object.assign({ wall }, mat)] });
  return { nn, plates: { kind: 'shell', X: Float64Array.from(mid.flat()), conn: Int32Array.from(q.flat()), emat: new Uint8Array(q.length), mat: [Object.assign({ t }, mat)] }, brick: solid(false), wall: solid(true) };
}
/* hold(n): the movements x y z (and turns a b c of a plate) held on both faces, X Y Z on one of them; load(n): a force. Gives the middle's movement at a node. */
function solved(g, kind, hold, load) {
  const sh = kind === 'plates', nd = sh ? 6 : 3, nn = g.nn, fix = new Uint8Array(6 * nn), f = new Float64Array(6 * nn);
  for (let n = 0; n < nn; n++) {
    const h = hold(n); 'xyzabc'.split('').forEach((c, k) => { if (!h.includes(c)) return; if (sh) fix[6 * n + k] = 1; else if (k < 3) fix[3 * n + k] = fix[3 * (nn + n) + k] = 1; }); 'XYZ'.split('').forEach((c, k) => { if (h.includes(c)) fix[nd * n + k] = 1; });
    const p = load(n); if (p) for (let k = 0; k < 3; k++) if (sh) f[6 * n + k] = p[k]; else f[3 * n + k] = f[3 * (nn + n) + k] = p[k] / 2;
  }
  const r = F.solve(g[kind], fix, f); if (!r.ok) throw new Error(kind + ': ' + r.msg);
  return (n, k) => sh ? r.U[6 * n + k] : (r.U[3 * n + k] + r.U[3 * (nn + n) + k]) / 2;
}
const KINDS = ['plates', 'brick', 'wall'];
{ // a free ring of the outer column's wall, 0.8 m wide, pulled at two opposite points: it grows by (pi / 4 - 2 / pi) P R^3 / (E I)
  const R = 6.25, t = 0.032, b = 0.8, E = 200e9, P = 1000, ref = (PI / 4 - 2 / PI) * P * R ** 3 / (E * b * t ** 3 / 12), got = {};
  for (const n of [24, 48]) {
    const ang = (i) => 2 * PI * i / n, g = sheet(n, 1, (i, j) => [R * Math.cos(ang(i)), R * Math.sin(ang(i)), b * j], (i) => [Math.cos(ang(i)), Math.sin(ang(i)), 0], t, { E, nu: 0.3, rho: 7850 }, true);
    got[n] = KINDS.map((k) => { const u = solved(g, k, (q) => { const i = q % n; return (i % (n / 2) === 0 ? 'y' : '') + (i % (n / 2) === n / 4 ? 'x' : '') + (q < n && i % (n / 4) === 0 ? 'Z' : ''); }, (q) => q % n === 0 ? [P / 2, 0, 0] : q % n === n / 2 ? [-P / 2, 0, 0] : null); return (u(0, 0) + u(n, 0) - u(n / 2, 0) - u(n + n / 2, 0)) / 2 / ref; });
  }
  ok(got[24][2] > 0.96 && got[24][2] < 1.001 && got[48][2] > 0.99 && got[48][2] < 1.001, 'ring: the brick for thin walls gives 97 % of the answer on 24 cells and 99 % on 48', JSON.stringify(got));
  ok(got[24][1] < 0.25 && got[48][1] < 0.9 && got[24][2] > 0.97 && got[24][2] < 1 && got[48][2] > 0.99, 'ring: the plain brick locks, the plates and the brick for thin walls do not', JSON.stringify(got));
}
{ // a hemisphere with a hole, pulled and pushed at its rim: 0.093
  const R = 10, n = 8, at = (i, j) => { const a = PI / 2 * i / n, b = 72 * PI / 180 * j / n; return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; }, g = sheet(n, n, (i, j) => at(i, j).map((v) => v * R), at, 0.04, { E: 6.825e7, nu: 0.3, rho: 1 });
  const v = KINDS.map((k) => solved(g, k, (q) => { const i = q % (n + 1); return (i === 0 ? 'yac' : '') + (i === n ? 'xbc' : '') + (q === 0 ? 'Z' : ''); }, (q) => q === 0 ? [1, 0, 0] : q === n ? [0, -1, 0] : null)(0, 0) / 0.093);
  ok(near(v[2], 1, 0.02) && near(v[0], 1, 0.02) && v[1] < 0.2, 'hemisphere on 8 x 8 cells', v.join(' '));
}
{ // a pinched cylinder between end plates: 1.8248e-5
  const R = 300, n = 16, ang = (i) => PI / 2 * i / n, g = sheet(n, n, (i, j) => [R * Math.sin(ang(i)), 300 * j / n, R * Math.cos(ang(i))], (i) => [Math.sin(ang(i)), 0, Math.cos(ang(i))], 3, { E: 3e6, nu: 0.3, rho: 1 });
  const v = KINDS.map((k) => -solved(g, k, (q) => { const i = q % (n + 1), j = Math.floor(q / (n + 1)); return (i === 0 ? 'xbc' : '') + (i === n ? 'zab' : '') + (j === 0 ? 'yac' : '') + (j === n ? 'xz' : ''); }, (q) => q === 0 ? [0, 0, -0.25] : null)(0, 2) / 1.8248e-5);
  ok(near(v[2], v[0], 0.005) && v[2] > 0.92 && v[2] < 1, 'pinched cylinder on 16 x 16 cells, as the plates give it', v.join(' '));
}
for (const t of [0.01, 0.001]) { // a clamped square plate on cells of uneven shape: 0.00126532 q a^4 / D
  const n = 8, D = 200e9 * t ** 3 / 12 / 0.91; let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) / 2 / n; }, off = Array.from({ length: (n + 1) ** 2 }, (_, q) => { const i = q % (n + 1), j = (q / (n + 1)) | 0; return i && j && i < n && j < n && !(i === n / 2 && j === n / 2) ? [rnd(), rnd()] : [0, 0]; });
  const g = sheet(n, n, (i, j) => [i / n + off[j * (n + 1) + i][0], j / n + off[j * (n + 1) + i][1], 0], () => [0, 0, 1], t, { E: 200e9, nu: 0.3, rho: 1 }), f = new Float64Array(6 * g.nn); F.shellPressure(g.plates, Array.from({ length: n * n }, (_, e) => e), 1000, f);
  const v = KINDS.map((k) => solved(g, k, (q) => { const i = q % (n + 1), j = (q / (n + 1)) | 0; return i === 0 || j === 0 || i === n || j === n ? 'xyzabc' : ''; }, (q) => [0, 0, f[6 * q + 2]])((n / 2) * (n + 2), 2) / (1.26532 / D));
  ok(near(v[2], v[0], 0.005) && v[2] > 0.96 && v[2] < 1.01 && v[1] < (t === 0.01 ? 0.5 : 0.05), 'clamped plate, uneven cells, a/t ' + 1 / t, v.join(' '));
}
{ // stresses on the faces: a wide strip bent into an arc by turned ends, E t / 2 k / (1 - nu^2)
  const L = 4, n = 4, t = 0.02, k = 1e-3, g = sheet(n, 1, (i, j) => [L * i / n, j, 0], () => [0, 0, 1], t, { E: 200e9, nu: 0.3, rho: 1 }), U = new Float64Array(6 * g.nn); for (let q = 0; q < 2 * g.nn; q++) { const x = g.wall.X[3 * q], z = g.wall.X[3 * q + 2]; U[3 * q] = -z * k * x; U[3 * q + 2] = k * x * x / 2; }
  const s = F.faces(g.wall, U), c = 200e9 / 0.91 * t / 2 * k; let bad = 0; for (let e = 0; e < n; e++) [[0, c], [1, 0.3 * c], [2, 0], [6, -c], [7, -0.3 * c], [8, 0]].forEach(([q, w]) => { bad = Math.max(bad, Math.abs(s[12 * e + q] - w) / c); }); ok(bad < 1e-6, 'an even bend: the stresses on both faces, and none across the wall', bad);
  const cen = F.centres(g.wall, U); ok(cen.length === 18 * n && s.every((v, i) => v === cen[6 * n + i]), 'centres() carries them behind its own'); ok(F.centres(g.brick, U).length === 6 * n, 'and nothing more for plain bricks');
}

// ---------- 2. beams on nodes that do not turn ----------
{ // two square corners and a pair of nodes, in space
  const X = Float64Array.from([0, 0, 0, 0.03, 0, 0, 0, 0, 0.02, 0.03, 0, 0.02, 0, 0.9, 0.1, 0.031, 0.9, 0.1, 0.4, 1.7, 0.1, 0.4, 1.7, 0.13, 0.43, 1.7, 0.1, 0.43, 1.7, 0.13].map((v, i) => v + [5, -3, 2][i % 3]));
  const sec = B.tee(0.3, 0.012, 0.1, 0.016), base = { kind: 'beam', sec, E: 2e11, nu: 0.3, rho: 7850, up: [0, 0, 1], off: [0, 0, 0.2] }, on4 = [0, 1, 2, 3], on2 = [4, 5], onB = [6, 7, 8, 9];
  for (const on of [[on4, onB], [on4, on2], [on2, onB]]) {
    const m = { kind: 'solid', X, conn: new Int32Array(0), mat: [{ E: 1, nu: 0, rho: 0 }], lines: [Object.assign({}, base, { a: on[0][0], b: on[1][0], on })] }, q = F.linePart(m, m.lines[0]), w = q.w, ids = on[0].concat(on[1]); ok(!F.lineFault(m, m.lines[0]) && w === 3 * ids.length, 'a beam on ' + on[0].length + ' and ' + on[1].length + ' nodes', F.lineFault(m, m.lines[0]));
    const top = Math.max(...Array.from(q.K).map(Math.abs)); let worst = 0, mass = 0, sym = 0;
    for (let c = 0; c < 6; c++) { const u = ids.flatMap((n) => { const p = [X[3 * n], X[3 * n + 1], X[3 * n + 2]]; return [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, -p[2], p[1]], [p[2], 0, -p[0]], [-p[1], p[0], 0]][c]; }); for (let i = 0; i < w; i++) { let s = 0; for (let j = 0; j < w; j++) { s += q.K[w * i + j] * u[j]; if (c === 0) mass += u[i] * q.M[w * i + j] * u[j]; } worst = Math.max(worst, Math.abs(s) / top); } }
    for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) sym = Math.max(sym, Math.abs(q.K[w * i + j] - q.K[w * j + i]) / top);
    ok(worst < 1e-9 && sym < 1e-12, 'it moves and turns as a whole for free', worst + ' ' + sym); ok(near(mass, 7850 * sec.A * q.L, 1e-9), 'and has its whole mass', mass);
    const Fw = new Float64Array(X.length), tot = F.weight(m, [0, 0, -9.81], Fw), c = F.lineVec(X, m.lines[0]); let fz = 0, my = 0; for (let n = 0; n < X.length / 3; n++) { fz += Fw[3 * n + 2]; my += (X[3 * n] - 5) * Fw[3 * n + 2] - (X[3 * n + 2] - 2) * Fw[3 * n]; }
    const mid = [0, 1, 2].map((k) => (on[0].reduce((s, n) => s + X[3 * n + k], 0) / on[0].length) + c[k] / 2); ok(near(tot, 7850 * sec.A * q.L, 1e-12) && near(fz, -9.81 * tot, 1e-9) && near(my, -(mid[0] - 5) * 9.81 * tot, 1e-6), 'its weight reaches the nodes with the right moment', fz + ' ' + my + ' ' + (mid[0] - 5) * 9.81 * tot);
  }
  const f = (l) => F.lineFault({ kind: 'solid', X, conn: new Int32Array(0), mat: [], lines: [] }, Object.assign({}, base, l));
  ok(/two to ten/.test(f({ a: 0, b: 4, on: [[0], [4, 5]] })) && /two to ten/.test(f({ a: 0, b: 4, on: [[0, 1], [1, 4]] })) && /two to ten/.test(f({ a: 1, b: 4, on: [[0, 1], [4, 5]] })) && /runs along it/.test(f({ a: 0, b: 6, on: [[0, 5], [6, 9]], off: undefined, up: [1, 0, 0] })) && /several nodes/.test(f({ a: 0, b: 4 })) && /only a beam on a solid/.test(F.lineFault({ kind: 'shell', X, conn: new Int32Array(0), mat: [], lines: [] }, Object.assign({}, base, { a: 0, b: 4, on: [[0, 1], [4, 5]] }))), 'what cannot be is refused');
}
{ // a strip of plate with a T on it, held at one end: a beam on plates, a beam on bricks, and the T's web and flange drawn as plates too
  const L = 6, b = 0.8, n = 24, mb = 4, t = 0.02, E = 200e9, mat = { E, nu: 0.3, rho: 7850 }, g = sheet(n, mb, (i, j) => [L * i / n, b * (j / mb - 0.5), 0], () => [0, 0, 1], t, mat), sec = B.tee(0.3, 0.012, 0.1, 0.016), e = t / 2 + sec.yc, w = n + 1, row = mb / 2 * w;
  const X = Array.from(g.plates.X), conn = Array.from(g.plates.conn), emat = Array.from(g.plates.emat), add = (from, at, m) => { const to = Array.from({ length: w }, (_, i) => { X.push(L * i / n, at[0], at[1]); return X.length / 3 - 1; }); for (let i = 0; i < n; i++) { conn.push(from[i], from[i + 1], to[i + 1], to[i]); emat.push(m); } return to; };
  const top = t / 2 + 0.3 - 0.008; let web = Array.from({ length: w }, (_, i) => row + i); for (let k = 1; k <= 4; k++) web = add(web, [0, top * k / 4], 1); for (const s of [-1, 1]) add(add(web, [s * 0.025, top], 2), [s * 0.05, top], 2);
  g.drawn = { kind: 'shell', X: Float64Array.from(X), conn: Int32Array.from(conn), emat: Uint8Array.from(emat), mat: [t, 0.012, 0.016].map((t) => Object.assign({ t }, mat)) };
  g.plates.lines = []; g.wall.lines = []; for (let i = 0; i < n; i++) { const a = row + i, l = { kind: 'beam', a, b: a + 1, sec, E, nu: 0.3, rho: 7850, up: [0, 0, 1], off: [0, 0, e] }; g.plates.lines.push(l); g.wall.lines.push(Object.assign({}, l, { on: [[a, a + g.nn], [a + 1, a + 1 + g.nn]] })); }
  const work = {}, hz = {}; for (const kind of ['plates', 'wall', 'drawn']) {
    const m = g[kind], nn = m.X.length / 3, nd = kind === 'wall' ? 3 : 6, fix = new Uint8Array(6 * nn); for (let q = 0; q < nn; q++) if (m.X[3 * q] < 1e-9) for (let c = 0; c < nd; c++) fix[nd * q + c] = 1;
    work[kind] = [[0, 0, 1, 1], [0, 1, 0, 1], [0, 0, 1, 0]].map(([, y, z, even]) => { const f = new Float64Array(6 * nn); for (let j = 0; j <= mb; j++) { const q = j * w + n, p = 1000 * (j % mb ? 1 : 0.5) * (even ? 1 : j - mb / 2); [0, y * p, z * p].forEach((v, k) => { if (nd === 6) f[6 * q + k] = v; else f[3 * q + k] = f[3 * (q + g.nn) + k] = v / 2; }); } const r = F.solve(m, fix, f); if (!r.ok) throw new Error(r.msg); let s = 0; r.U.forEach((u, i) => { s += u * f[i]; }); return s; });
    hz[kind] = F.modes(m, fix, 4).modes.map((q) => q.f);
  }
  ok(near(work.wall[0], work.plates[0], 0.005) && near(work.wall[1], work.plates[1], 0.006), 'a stiffened strip bent out of its plane and pushed sideways moves as in plates', JSON.stringify(work));
  ok(near(work.wall[2], work.drawn[2], 0.03) && near(hz.wall[0], hz.drawn[0], 0.06), 'and turns under a twist as the strip whose stiffener is drawn', JSON.stringify([work, hz]));
}
{ // walls alone, without a beam: a sparse factor, not multigrid
  const n = 60, R = 6.25, g = sheet(n, 40, (i, j) => { const a = 2 * PI * i / n; return [R * Math.cos(a), R * Math.sin(a), j / 2]; }, (i) => [Math.cos(2 * PI * i / n), Math.sin(2 * PI * i / n), 0], 0.032, { E: 200e9, nu: 0.3, rho: 7850 }, true), fix = new Uint8Array(6 * g.nn), f = new Float64Array(6 * g.nn);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) fix[3 * i + k] = fix[3 * (g.nn + i) + k] = 1; f[3 * (g.nn - n)] = 1e4; const r = F.solve(g.wall, fix, f), q = F.solve(g.brick, fix, f); ok(r.ok && /sparse|mixed/.test(r.solver) && q.ok && q.solver === 'multigrid', 'cells of thin walls go to the sparse factor, plain bricks to multigrid as before', r.solver + ' ' + q.solver);
}

// ---------- 3. plates turned into cells ----------
/* a box of plates, 2 x 1 x 1 m, n faces a metre; inner: a wall across its middle as well */
function box(n, inner) {
  const X = [], key = new Map(), conn = [], id = (p) => { const k = p.map((v) => Math.round(v * 1e6)).join(); if (!key.has(k)) { key.set(k, X.length / 3); X.push(...p); } return key.get(k); };
  const side = (o, a, b, na, nb) => { for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) conn.push(...[[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, v]) => id([0, 1, 2].map((k) => o[k] + a[k] * u / n + b[k] * v / n)))); };
  const x = [1, 0, 0], y = [0, 1, 0], z = [0, 0, 1], N = 2 * n;
  side([0, 0, 0], y, x, n, N); side([0, 0, 1], x, y, N, n); side([0, 0, 0], x, z, N, n); side([0, 1, 0], z, x, n, N); side([0, 0, 0], z, y, n, n); side([2, 0, 0], y, z, n, n); if (inner) side([1, 0, 0], y, z, n, n);
  return { X: Float64Array.from(X), conn: Int32Array.from(conn) };
}
{ const vol = (m) => { let v = 0, least = Infinity; for (let e = 0; e < m.conn.length / 8; e++) { const c = Array.from(m.conn.subarray(8 * e, 8 * e + 8)); const p = c.map((k) => [m.X[3 * k], m.X[3 * k + 1], m.X[3 * k + 2]]); let w = 0; F.FACE.forEach((f) => { for (const t of [[0, 1, 2], [0, 2, 3]]) { const [a, b, d] = t.map((k) => p[f[k]]); w += (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6; } }); v += w; least = Math.min(least, w); } return [v, least]; };
  for (const [n, t, inner] of [[10, 0.02, false], [10, 0.005, false], [10, 0.02, true]]) {
    const g = box(n, inner), nn = g.X.length / 3, ne = g.conn.length / 4, name = 'a box ' + t * 1e3 + ' mm' + (inner ? ' with a wall across it' : ''), sh = { kind: 'shell', X: g.X, conn: g.conn, mat: [{ E: 210e9, nu: 0.3, rho: 7850, t }], emat: new Uint8Array(ne) }, s = TH.solidOf(sh, F);
    const want = (2 + t) * (1 + t) ** 2 - (2 - t) * (1 - t) ** 2 + (inner ? t * (1 - t) ** 2 : 0), [v, least] = vol(s.model); ok(near(v, want, 1e-9) && least > 0, name + ': its cells fill the steel, corners and joints included, and no more', v + ' ' + want + ' ' + least);
    const fix = new Uint8Array(6 * nn), f = new Float64Array(6 * nn); for (let i = 0; i < nn; i++) if (g.X[3 * i + 2] < 1e-9) for (let d = 0; d < 6; d++) fix[6 * i + d] = 1; F.shellArea(sh, Array.from({ length: ne }, (_, e) => e).filter((e) => [0, 1, 2, 3].every((k) => g.X[3 * g.conn[4 * e + k] + 2] > 1 - 1e-9)), [0, 0, -1e4], f);
    const a = F.solve(sh, fix, f), b = F.solve(s.model, s.hold(fix), s.force(f)), V = s.move(b.U); let wa = 0, wb = 0; f.forEach((q, i) => { wa += q * a.U[i]; wb += q * V[i]; }); ok(near(wb, wa, inner ? 0.02 : 0.008), name + ': pressed on top it gives as much as in plates', [wa, wb]);
    const load = s.force(f), sum = [0, 0, 0]; load.forEach((q, i) => { sum[i % 3] += q; }); ok(Math.abs(sum[2] + 2e4) < 1e-6 && Math.abs(sum[0]) + Math.abs(sum[1]) < 1e-6, name + ': the load comes over whole', sum);
  }
}
/* the blade and the floater in cells, against the same in plates */
for (const [id, opt, base, level, tol] of [['blade', { blade: 'cells' }, { blade: 'inside' }, 1, { u: 0.016, vm: 0.03, f: 0.035 }], ['inside', { walls: 'cells' }, {}, 0, { u: 0.005, vm: 0.05, f: 0.02 }]]) {
  const run = (o) => { const ex = X3.build(id, level, o), cfg = X3.defaults(ex); if (id === 'inside') cfg.g = 1; const r = X3.run(ex, cfg); if (!r.ok) throw new Error(r.msg); return { ex, cfg, r, m: X3.runModes(ex, cfg, 5).modes.map((q) => q.f) }; }, A = run(base), B = run(opt), r = B.r;
  ok(B.ex.kind === 'solid' && near(r.maxU, A.r.maxU, tol.u) && near(r.maxVm, A.r.maxVm, tol.vm), id + ' in cells moves and is stressed as in plates', [A.r.maxU, r.maxU, A.r.maxVm, r.maxVm]);
  ok(B.m.every((f, i) => near(f, A.m[i], tol.f)), id + ': and swings as in plates', JSON.stringify([A.m, B.m]));
  ok([0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-4 * r.gross) && r.checks.every((c) => Math.abs(c.diff) < 0.03), id + ': its forces balance and its checks hold', JSON.stringify(r.checks.map((c) => c.diff)));
  if (id === 'blade') { const c = B.cfg; c.mats.forEach((q) => { q.E *= 2; }); const r2 = X3.run(B.ex, c); ok(near(r2.maxU, r.maxU / 2, 0.05), 'blade: a stiffer material typed in reaches the cells', r2.maxU); }
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
