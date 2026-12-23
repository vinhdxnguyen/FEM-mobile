// Checks the mesher as the page uses it (shape3s.js with femmesh.wasm) and the cells it makes (kind 3 in core-rs/src/model3s.rs): shapes read from STL files, what is
// refused, how well the cells fill a shape, and bending, twisting, weight and vibration of meshes of all kinds of cells. usage: node test-shapes.js
'use strict';
const SH = require('../src/shape3s.js'), F = require('../src/core3s.js'), X3 = require('../src/models3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const near = (a, b, r) => Math.abs(a - b) <= r * Math.abs(b), PI = Math.PI;

/* ---------- surfaces made here ---------- */
const turn = (p, a, b) => { const [x, y, z] = p, c = Math.cos(a), s = Math.sin(a), u = x * c - z * s, w = x * s + z * c, d = Math.cos(b), e = Math.sin(b); return [u, y * d - w * e, y * e + w * d]; };
function block(l, a, b) {   // a box from 0 to l, turned
  const P = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => turn(p.map((v, k) => v * l[k]), a || 0, b || 0)), out = [];
  [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]].forEach((f) => { [[0, 1, 2], [0, 2, 3]].forEach((t) => t.forEach((k) => out.push(...P[f[k]]))); }); return Float64Array.from(out);
}
function binary(T, head) { const n = T.length / 9, b = Buffer.alloc(84 + 50 * n); b.write(head || 'made by a test'); b.writeUInt32LE(n, 80); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) b.writeFloatLE(T[9 * i + k], 96 + 50 * i + 4 * k); return new Uint8Array(b); }
function text(T) { let s = 'solid made by a test\n'; for (let i = 0; i < T.length; i += 9) s += ' facet normal 0 0 0\n  outer loop\n' + [0, 3, 6].map((k) => '   vertex ' + T[i + k] + ' ' + T[i + k + 1].toExponential() + ' ' + T[i + k + 2] + '\n').join('') + '  endloop\n endfacet\n'; return new Uint8Array(Buffer.from(s + 'endsolid\n')); }
const model = (m, mat) => ({ kind: 'solid', X: m.X, conn: m.conn, mid: m.mid, nc: m.nc, emat: new Uint8Array(m.conn.length / 8), mat: [mat] });

/* ---------- 1. files ---------- */
{ const T = block([30, 20, 10], 0.4, 0.3), s = SH.surface({ stl: binary(T) }, 0.001), t = SH.surface({ stl: text(T) }, 0.001), u = SH.surface({ stl: binary(T, 'solid in name alone') }, 0.001);
  [s, t, u].forEach((q, i) => ok(q && q.triangles === 12 && !q.open && q.parts === 1 && near(q.volume, 6e-6, 1e-5) && near(q.area, 2.2e-3, 1e-5), ['a binary file', 'a text file', 'a binary file that begins with solid'][i] + ' is read, in millimetres', q && [q.triangles, q.open, q.volume]));
  const back = T.slice(); for (const i of [0, 5]) { const a = 9 * i; for (let k = 0; k < 3; k++) { const v = back[a + k]; back[a + k] = back[a + 3 + k]; back[a + 3 + k] = v; } } const r = SH.surface({ soup: back }, 0.001); ok(r.turned === 2 && near(r.volume, 6e-6, 1e-9), 'triangles that look the wrong way are turned round', [r.turned, r.volume]);
  const other = new Float64Array(T.length); for (let i = 0; i < T.length; i += 9) for (let k = 0; k < 3; k++) { other[i + k] = T[i + 3 + k]; other[i + 3 + k] = T[i + k]; other[i + 6 + k] = T[i + 6 + k]; } const inside = SH.surface({ soup: other }, 1); ok(inside.volume > 0, 'and a surface that is inside out as a whole', inside.volume);
  ok(SH.surface({ stl: new Uint8Array([1, 2, 3]) }, 1) === null && SH.surface({ stl: new Uint8Array(Buffer.from('hello, this is no surface at all')) }, 1) === null, 'what is no STL file is refused');
  const hole = SH.surface({ soup: T.subarray(9) }, 1); ok(hole.open === 3, 'a surface with a hole is known as open', hole.open); ok(/surface is open: 3 sides/.test(X3.shapeFile('hole.stl', binary(T.subarray(9)))), 'and refused with the reason');
  ok(/No triangles/.test(X3.shapeFile('x.stl', new Uint8Array(100))), 'an empty file is refused with the reason'); }

/* ---------- 2. how the cells fill a shape ---------- */
function filled(name, soup, h, volume, least, bricks, round) {
  const s = SH.surface({ soup }, 1), m = SH.fill(h), i = m.info, X = m.X, c = m.conn; ok(!m.why && near(i.volume, volume || s.volume, round ? 0.03 : 0.012), name + ': the cells have its volume', [i.volume, volume || s.volume]);
  ok(Math.min(...m.good) > least && i.hexVolume / i.volume > bricks, name + ': none is folded and most of the volume is in bricks', [Math.min(...m.good), i.hexVolume / i.volume]);
  // every face belongs to two cells or to the skin, and the skin closes
  const faces = new Map(); for (let e = 0; e < c.length / 8; e++) for (let f = 0; f < 6; f++) { const n = [...new Set(F.FACE[f].map((k) => c[8 * e + k]))]; if (n.length < 3) continue; const k = n.slice().sort((a, b) => a - b).join(); faces.set(k, (faces.get(k) || []).concat([n])); }
  const side = new Map(); let two = true; faces.forEach((l) => { if (l.length > 2) two = false; if (l.length === 1) l[0].forEach((a, k) => { const b = l[0][(k + 1) % l[0].length], q = a < b ? a + '_' + b : b + '_' + a; side.set(q, (side.get(q) || 0) + (a < b ? 1 : -1)); }); });
  ok(two && [...side.values()].every((v) => v === 0), name + ': they fit together face to face, and the skin closes'); const used = new Uint8Array(X.length / 3); c.forEach((n) => { used[n] = 1; }); m.mid.forEach((n) => { used[n] = 1; }); ok(used.every(Number), name + ': no node is left over'); return m; }
filled('a turned block', block([1, 0.6, 0.4], 0.5, 0.3), 0.08, 0.24, 0.1, 0.6);
filled('a straight block', block([1, 0.6, 0.4]), 0.1, 0.24, 0.99, 0.999);
filled('a ball', SH.net((x, y, z) => Math.hypot(x, y, z) - 0.5, [-0.6, -0.6, -0.6], [0.6, 0.6, 0.6], 0.04), 0.08, 0, 0.1, 0.7, true);
filled('a ring', SH.net((x, y, z) => Math.hypot(Math.hypot(x, y) - 0.5, z) - 0.2, [-0.8, -0.8, -0.3], [0.8, 0.8, 0.3], 0.031), 0.07, 0, 0.1, 0.6, true);   // a round surface is met at the corners and cut straight between them
{ SH.surface({ soup: block([1, 1, 0.05]) }, 1); const t = SH.thin(0.1), u = SH.thin(0.04); ok(t.share > 0.9 && near(t.least, 0.05, 1e-6) && u.share === 0, 'a plate thinner than a cell is known as thin', [t, u]); }

/* ---------- 2b. near the edges of a drawing ---------- */
function drum(n, r, l, a, b) {   // a cylinder of n flat sides, each two triangles as long as it is, as a drawing program writes it
  const out = [], P = (i, z) => turn([r * Math.cos(2 * PI * i / n), r * Math.sin(2 * PI * i / n), z], a, b), put = (...q) => q.forEach((p) => out.push(...p)); const rim = [], rise = [];
  for (let i = 0; i < n; i++) { put(P(i, 0), P(i + 1, 0), P(i + 1, l)); put(P(i, 0), P(i + 1, l), P(i, l)); put(P(i, l), P(i + 1, l), turn([0, 0, l], a, b)); put(P(i + 1, 0), P(i, 0), turn([0, 0, 0], a, b)); rim.push([P(i, 0), P(i + 1, 0)], [P(i, l), P(i + 1, l)]); rise.push([P(i, 0), P(i, l)]); }
  return { soup: Float64Array.from(out), rim, rise };
}
// how much of some straight lines the corners of the cells follow: the share of the places along them with a corner on the line within 0.9 h; `off`: how much is left out at the ends
function follows(m, lines, h, off) {
  const X = m.X, sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; let hit = 0, all = 0; const on = [];
  for (let i = 0; i < m.nc; i++) { const p = [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; if (lines.some(([a, b]) => { const d = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), d) / dot(d, d))); return Math.hypot(...p.map((v, k) => v - a[k] - t * d[k])) < 1e-6; })) on.push(p); }
  for (const [a, b] of lines) { const d = sub(b, a), L = Math.hypot(...d), n = Math.max(1, Math.ceil((L - 2 * off) / (h / 4))); for (let k = 0; k <= n; k++) { const t = (off + (L - 2 * off) * k / n) / L, q = a.map((v, j) => v + t * d[j]); all++; if (on.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.9 * h)) hit++; } }
  return hit / all;
}
for (const n of [12, 24, 48]) for (const h of [0.2, 0.13, 0.09]) {   // cells wider than the flat sides, and narrower: the round face stays round and its two rims stay sharp
  const d = drum(n, 0.5, 1.4, 0.4, 0.3); SH.surface({ soup: d.soup }, 1); const m = SH.fill(h), rim = follows(m, d.rim, h, 0), rise = follows(m, d.rise, h, 1.5 * h);
  ok(rim > 0.97 && rise < 0.35, 'a drum of ' + n + ' sides, cells of ' + h + ': its rims are followed and the joins of its sides are not', [rim, rise]); ok(Math.min(...m.good) > 0.25, 'and no cell is badly shaped', Math.min(...m.good));
}
for (const h of [0.1, 0.07]) { const T = block([1, 0.6, 0.4], 0.5, 0.3), P = (x, y, z) => turn([x, y * 0.6, z * 0.4], 0.5, 0.3), l = []; for (const u of [0, 1]) for (const v of [0, 1]) l.push([P(0, u, v), P(1, u, v)], [P(u, 0, v), P(u, 1, v)], [P(u, v, 0), P(u, v, 1)]); SH.surface({ soup: T }, 1); const m = SH.fill(h), f = follows(m, l, h, 0); ok(f > 0.97 && Math.min(...m.good) > 0.25, 'the twelve edges of a turned block are followed, cells of ' + h, [f, Math.min(...m.good)]); }
{ // the app's own shapes: no badly shaped cell on any mesh, and a finer mesh is no worse than a coarser one
  for (const [id, opt] of [['shape', { sample: 'pipe' }], ['shape', { sample: 'bracket' }], ['shape', { sample: 'bridge' }], ['car', {}]]) {
    const low = [0, 1, 2].map((level) => { const g = X3.build(id, level, opt).shape.good; return [Math.min(...g), g.filter((v) => v < 0.5).length / g.length]; });
    ok(low.every((q) => q[0] >= 0.3) && low[2][1] <= low[1][1] + 0.005, (opt.sample || id) + ': the cells are well shaped on all three meshes, on the finest too', low);
  }
}

{ // the settings of the mesh: a size of one's own, what it is expected to give, and the turn that makes an edge
  const W = require('../src/femcore.js'), free = (ex) => F.turnsHeld(ex.model, X3.conditions(ex, X3.defaults(ex), true).fix).reduce((n, f) => n + !f, 0), off = [];
  for (const [id, opt] of [['shape', { sample: 'pipe' }], ['shape', { sample: 'bracket' }], ['shape', { sample: 'bridge' }], ['car', {}], ['car', { body: 'wall' }]]) { const ex = X3.build(id, 1, opt), n = free(ex); for (const k of [0.75, 1.35]) { const h = ex.shape.size * k, e = X3.expect(ex, h, n), y = X3.build(id, 1, Object.assign({ h: h * 1e3 }, opt)); off.push(y.shape.size === h ? Math.max(Math.abs(e.cells / y.good.length - 1), Math.abs(e.unknowns / free(y) - 1)) : 9); } }
  ok(off.every((v) => v < 0.25) && off.reduce((a, b) => a + b) / off.length < 0.1, 'the cells and unknowns of a size are foreseen', off.map((v) => +v.toFixed(3)));
  const ex = X3.build('shape', 1, {}), cfg = X3.defaults(ex), e = X3.expect(ex, ex.shape.size, free(ex)); W.restart(); X3.run(ex, cfg); const s = W.meter().most; W.restart(); X3.runModes(ex, cfg, 10); const m = W.meter().most; ok(near(e.solve, s, 0.4) && near(e.modes, m, 0.4), 'and the memory', [e.solve, s, e.modes, m]);
  const low = X3.expect(ex, 0.001, free(ex)).least * 1e3, at = X3.build('shape', 1, { h: low * 1.08 }), too = X3.build('shape', 1, { h: low * 0.8 }); ok(at.opt.h > 0 && at.good.length > 45000 && too.opt.h === 0 && /more cells than a phone can take/.test(too.note), 'the least size is the least that can be had, and one too small gives the mesh back', [low, at.good.length, too.note]);
  ok(X3.build('shape', 1, { sample: 'bridge', h: 9, of: 'pipe' }).opt.h === 0, 'a size typed for one shape does not go with another'); const far = X3.shaped(ex.model).reduce((a, v, i) => Math.max(a, Math.abs(v - ex.good[i])), 0); ok(far < 1e-6, 'the page and the mesher measure the shape of a cell alike', far);
  const d = drum(8, 0.5, 1.4, 0.4, 0.3), rise = (turn) => { SH.surface({ soup: d.soup }, 1); return follows(SH.fill(0.09, 0, turn * PI / 180), d.rise, 0.09, 0.135); }; ok(rise(34) > 0.97 && rise(50) < 0.35, 'sides that meet at 45 degrees are edges from 34 degrees on, and none from 50', [rise(34), rise(50)]);
  const c = drum(36, 0.5, 1.4, 0.4, 0.3); for (const t of [5, 34, 60]) { SH.surface({ soup: c.soup }, 1); const q = SH.fill(0.13, 0, t * PI / 180); ok(follows(q, c.rim, 0.13, 0) > 0.97 && follows(q, c.rise, 0.13, 0.2) < 0.35 && Math.min(...q.good) > 0.25, 'a drum of 36 flat sides stays round with an edge angle of ' + t, [follows(q, c.rim, 0.13, 0), follows(q, c.rise, 0.13, 0.2), Math.min(...q.good)]); }
}

/* ---------- 3. bending, twisting, weight ---------- */
const MAT = { E: 210e9, nu: 0.3, rho: 7850, t: 0 };
{ const L = 4, a = 0.35, b = 0.25, T = block([L, 1, 1], a, b), ax = turn([1, 0, 0], a, b), up = turn([0, 0, 1], a, b), sy = turn([0, 1, 0], a, b), dot = (X, i, v) => X[3 * i] * v[0] + X[3 * i + 1] * v[1] + X[3 * i + 2] * v[2];
  for (const h of [0.5, 0.25]) {
    SH.surface({ soup: T }, 1); const f = SH.fill(h), m = model(f, MAT), X = m.X, nn = X.length / 3, fix = new Uint8Array(3 * nn), name = 'a slanted bar, cells of ' + h + ' m: ', K = new Set(Array.from({ length: m.conn.length / 8 }, (_, e) => F.cellKind(m.conn, e)));
    ok(K.has(8) && K.has(6) && K.has(4), name + 'cells of several kinds', [...K]); for (let i = 0; i < nn; i++) if (dot(X, i, ax) < 1e-6) fix[3 * i] = fix[3 * i + 1] = fix[3 * i + 2] = 1;
    // its own weight, across the bar
    const g = up.map((v) => -9.81 * v), Fv = new Float64Array(3 * nn), kg = F.weight(m, g, Fv); ok(near(kg, 7850 * 4, 0.012), name + 'its mass', kg); const r = F.solve(m, fix, Fv); let s = 0, n = 0; for (let i = 0; i < nn; i++) if (dot(X, i, ax) > L - 1e-6) { s += dot(r.U, i, up); n++; }
    const q = 7850 * 9.81, want = q * L ** 4 / (8 * 210e9 / 12) + q * L * L / (2 * (5 / 6) * 210e9 / 2.6); ok(r.ok && near(-s / n, want, h > 0.3 ? 0.05 : 0.03), name + 'the end sags as in beam theory', [-s / n, want]);
    const R = [0, 0, 0]; for (let i = 0; i < 3 * nn; i++) R[i % 3] += r.R[i]; ok(Math.hypot(...R.map((v, k) => v + g[k] * kg)) < 1e-6 * 9.81 * kg, name + 'the hold carries the weight', R);
    // the bending stress in the middle of the bar, at its top
    const cen = F.centres(m, r.U), at = 6 * m.conn.length / 8, M = q * (L / 2) ** 2 / 2, sm = M / (1 / 6); let worst = 0, k = 0; for (let i = 0; i < m.nc; i++) if (Math.abs(dot(X, i, ax) - L / 2) < (h > 0.3 ? 0.55 : 0.3) && dot(X, i, up) > 1 - 1e-6 && Math.abs(dot(X, i, sy) - 0.5) < 0.3) { const o = at + 6 * i, S = cen.subarray(o, o + 6), x = dot(X, i, ax), along = S[0] * ax[0] ** 2 + S[1] * ax[1] ** 2 + S[2] * ax[2] ** 2 + 2 * (S[3] * ax[0] * ax[1] + S[4] * ax[1] * ax[2] + S[5] * ax[2] * ax[0]); worst = Math.max(worst, Math.abs(along - sm * ((L - x) / (L / 2)) ** 2) / sm); k++; }
    ok(k > 0 && worst < (h > 0.3 ? 0.15 : 0.08), name + 'the stress at its top', [k, worst]);
  }
  // free in space: six modes at rest, the first of bending as a free beam has it, with the shear and turning of its sections
  SH.surface({ soup: block([8, 0.5, 0.5], a, b) }, 1); const m = model(SH.fill(0.2), MAT), md = F.modes(m, new Uint8Array(m.X.length), 8), f0 = 4.73004 ** 2 / (2 * PI * 64) * Math.sqrt(210e9 * (0.5 ** 4 / 12) / (7850 * 0.25)); ok(md.ok && md.modes.slice(0, 6).every((q) => q.rigid) && !md.modes[6].rigid && md.modes[6].f < f0 && md.modes[6].f > 0.95 * f0, 'a bar in space: six ways to move freely, then bending', JSON.stringify(md.modes.map((q) => +q.f.toFixed(3))) + ' ' + f0); }
{ // a constant strain is met to the last digits by cells of all kinds
  SH.surface({ soup: SH.net((x, y, z) => Math.hypot(x, y, z) - 0.5, [-0.6, -0.6, -0.6], [0.6, 0.6, 0.6], 0.05) }, 1); const m = model(SH.fill(0.16), MAT), nn = m.X.length / 3, A = [1e-3, 2e-4, -3e-4, 1e-4, -5e-4, 4e-4, 2e-4, -1e-4, 7e-4], U = new Float64Array(3 * nn), skin = new Uint8Array(nn); for (let i = 0; i < nn; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) U[3 * i + r] += A[3 * r + c] * m.X[3 * i + c];
  X3.outside(m).forEach(([e, f]) => F.faceNodes(m, e, f).forEach((n) => { skin[n] = 1; })); const KU = F.internal(m, U); let far = 0, top = 0; for (let i = 0; i < 3 * nn; i++) { top = Math.max(top, Math.abs(KU[i])); if (!skin[i / 3 | 0]) far = Math.max(far, Math.abs(KU[i])); } ok(far < 1e-9 * top, 'a constant strain leaves every node inside at rest', far / top);
  const c = F.centres(m, U), l = 210e9 * 0.3 / (1.3 * 0.4), mu = 210e9 / 2.6, tr = l * (A[0] + A[4] + A[8]), S = [tr + 2 * mu * A[0], tr + 2 * mu * A[4], tr + 2 * mu * A[8], mu * (A[1] + A[3]), mu * (A[5] + A[7]), mu * (A[2] + A[6])], o = 6 * m.conn.length / 8; let off = 0; for (let i = 0; i < m.nc; i++) for (let k = 0; k < 6; k++) off = Math.max(off, Math.abs(c[o + 6 * i + k] - S[k])); ok(off < 1e-8 * Math.abs(S[0]), 'and gives the same stress at every node', off); }

/* ---------- 4. the examples ---------- */
for (const [opt, level] of [[{}, 0], [{ body: 'wall' }, 0]]) {
  const ex = X3.build('car', level, opt), cfg = X3.defaults(ex), r = X3.run(ex, cfg), n = 'car ' + JSON.stringify(opt); ok(r.ok && r.maxVm > 0 && [0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-6 * r.gross), n + ': solves and balances', r.ok ? r.react : r.msg);
  const [w, h] = [ex.regions.filter((q) => q.name === 'Bottom')[0], ex.regions.filter((q) => q.name === 'Top')[0]]; ok(w && h && cfg.sup.Bottom === 'fix' && cfg.loads[0].r === 'Top', n + ': held at the wheels, loaded on the roof', ex.regions.map((q) => q.name).join());
}
{ // where the largest stress sits, and whether it is one to judge by
  const peak = [0, 1, 2].map((level) => { const ex = X3.build('shape', level, { sample: 'pipe' }), r = X3.run(ex, X3.defaults(ex)); return [r.maxVm / 1e6, r.peak.off / 1e6, r.peak.hold, r.peak.good]; });
  ok(peak.every((q) => q[2] && q[3] > 0.3) && peak[2][0] < 55, 'pipe: the largest stress is known to sit beside the rigid hold, in no badly shaped cell', peak); ok(peak.every((q) => near(q[1], 30, 0.03)), 'and two cells away from it the largest is the same on all three meshes', peak);
  const ex = X3.build('shape', 0, { sample: 'pipe' }), r = X3.run(ex, X3.defaults(ex)), c = ex.model.conn; ex.shape.good.forEach((g, e) => { if (c.subarray(8 * e, 8 * e + 8).includes(r.maxVmAt)) ex.shape.good[e] = 0.2; }); ok(near(X3.run(ex, X3.defaults(ex)).peak.good, 0.2, 1e-6), 'a badly shaped cell there is told');
  const b = X3.build('shape', 0, { sample: 'bracket' }), q = X3.run(b, X3.defaults(b)).peak; ok(!q.hold && q.good > 0.3 && q.offAt === -1, 'bracket: its largest stress is away from the hold', q);
}
{ const T = block([200, 40, 30], 0.2, 0.1); ok(X3.shapeFile('bar.stl', binary(T)) === '' && near(X3.shapeSpan(), 0.2, 0.05), 'a file of one\'s own is taken'); const by = (o) => X3.build('shape', 0, o), mm = by({ unit: 'mm' }), cm = by({ unit: 'cm' }); ok(mm.file === 'bar.stl' && near(cm.shape.surface.volume, 1e3 * mm.shape.surface.volume, 1e-9) && near(mm.shape.surface.volume, 2.4e-4, 1e-5), 'in the unit that is picked', [mm.shape.surface.volume, cm.shape.surface.volume]);
  const w = by({ as: 'wall', t: 2 }), r = X3.run(w, X3.defaults(w)); ok(w.plates && w.shape.t === 0.002 && r.ok, 'as a thin wall'); let v = 0; const m = w.model; v = F.weight(m, [0, 0, 0], new Float64Array(m.X.length)) / 7850; ok(near(v, w.shape.surface.area * 0.002, 0.02), 'with the steel of its skin', [v, w.shape.surface.area * 0.002]);
  X3.shapeFile('', null); ok(X3.build('shape', 0, {}).file === '', 'and given back'); }
/* ---------- 5. finer cells in some places ---------- */
{ const make = (sample, q, h) => X3.build('shape', 1, { sample, h: h || 0, finer: q }), own = (m) => m.X.length / 3 - (m.ties ? m.ties.n.length : 0), sum = (a) => a.reduce((x, y) => x + y, 0), volume = (m) => F.weight(m, [0, 0, 0], new Float64Array(m.X.length)) / m.mat[0].rho;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), base = make('bracket'), none = make('bracket', { near: '', by: 4, reach: 9, spot: [[0, 0, 0]] }); ok(!base.model.ties && same(base.model.X, none.model.X) && same(base.model.conn, none.model.conn) && !none.shape.fine, 'with no place picked the mesh is as it was');
  // the skin is closed, a tied node lies where its weights put it, and none of the cells is badly shaped
  for (const [sample, q, h] of [['bracket', { near: 'e', by: 2 }], ['bracket', { near: 'e', by: 4 }, 8], ['pipe', { near: 'h', by: 2, holds: ['Left end (low x)'] }], ['bridge', { near: 's', by: 4, reach: 700, spot: [[5, 0, 1]] }]]) {
    const ex = make(sample, q, h), b = make(sample, null, h), m = ex.model, t = m.ties, name = sample + ', finer near ' + q.near + ' by ' + q.by + ': '; ok(ex.good.length > b.good.length && t.n.length > 0 && ex.shape.base.cells === b.good.length && !ex.note, name + 'more cells, with nodes tied at the change of size', [ex.good.length, b.good.length, ex.note]);
    ok(Math.min(...ex.good) >= Math.min(0.3, Math.min(...b.good)), name + 'no cell below 0.3', Math.min(...ex.good)); ok(ex.good.length < X3.MOST && near(volume(m), volume(b.model), 0.01), name + 'the same volume', [volume(m), volume(b.model)]);
    let off = 0, one = 0; const free = new Uint8Array(m.X.length / 3).fill(1); t.n.forEach((n) => { free[n] = 0; }); let last = true;
    t.n.forEach((n, i) => { let w = 0; const p = [0, 0, 0]; for (let k = t.start[i]; k < t.start[i + 1]; k++) { w += t.w[k]; if (!free[t.to[k]]) last = false; for (let d = 0; d < 3; d++) p[d] += t.w[k] * m.X[3 * t.to[k] + d]; } one = Math.max(one, Math.abs(w - 1)); off = Math.max(off, Math.hypot(p[0] - m.X[3 * n], p[1] - m.X[3 * n + 1], p[2] - m.X[3 * n + 2])); });
    ok(last && one < 1e-6 && off < 1e-6 * ex.shape.size * 100, name + 'each tied node hangs on free ones and lies where they put it', [last, one, off / ex.shape.size]);
    // the skin of a closed body: its faces, each with its area and direction, sum to nothing
    const S = [0, 0, 0]; X3.outside(m).forEach(([e, f]) => { const p = F.FACE[f].map((k) => 3 * m.conn[8 * e + k]).map((o) => [m.X[o], m.X[o + 1], m.X[o + 2]]), u = [0, 1, 2].map((d) => p[2][d] - p[0][d]), v = [0, 1, 2].map((d) => p[3][d] - p[1][d]); S[0] += u[1] * v[2] - u[2] * v[1]; S[1] += u[2] * v[0] - u[0] * v[2]; S[2] += u[0] * v[1] - u[1] * v[0]; }); ok(Math.hypot(...S) < 1e-3 * ex.shape.surface.area, name + 'its skin closes', S);
    const cfg = X3.defaults(ex), r = X3.run(ex, cfg), r0 = X3.run(b, X3.defaults(b)); ok(r.ok && [0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-6 * r.gross) && near(r.gross, r0.gross, 0.01), name + 'solves and balances', r.ok ? [r.load, r.react] : r.msg); ok(near(r.maxU, r0.maxU, h ? 0.04 : 0.02) , name + 'moves as the coarser mesh does', [r.maxU, r0.maxU]);
    let gap = 0; t.n.forEach((n, i) => { for (let d = 0; d < 3; d++) { let u = 0; for (let k = t.start[i]; k < t.start[i + 1]; k++) u += t.w[k] * r.U[3 * t.to[k] + d]; gap = Math.max(gap, Math.abs(u - r.U[3 * n + d])); } }); ok(gap < 1e-6 * r.maxU, name + 'nothing opens between the two sizes', gap / r.maxU); }
  // the forecast, and the places in words
  const cfg = X3.defaults(base), q = X3.finerOf({ near: 'le', by: 2, holds: X3.heldAt(cfg), loads: X3.loadedAt(cfg) }); ok(q.near === 'el' && q.holds.join() === 'Bottom' && q.loads.join() === 'Top' && X3.finerOf({ near: 'x', by: 3, reach: -1, spot: 'no' }).near === '', 'what is wanted is read, in one order', q);
  const free = 3 * own(base.model), say = X3.expect(base, base.shape.size, free, q), got = make('bracket', q); ok(near(say.cells, got.good.length, 0.15) && near(say.unknowns, 3 * own(got.model), 0.25) && say.more > 0, 'and what it would take is said before', [say.cells, got.good.length, say.unknowns, 3 * own(got.model)]); ok(/Near the edges and loads the cells are half as wide/.test(got.text), 'the text of the shape says it', got.text);
  const l = make('bracket', { near: 'e', by: 4, reach: 60 }); ok(/more than 60,000 cells/.test(l.note) && !l.shape.fine && l.good.length === base.good.length, 'too many cells are refused in words and the mesh stays', l.note); ok(/No cell lies/.test(make('bracket', { near: 's', by: 2, spot: [[9, 9, 9]] }).note) && /no spot/.test(make('bracket', { near: 's', by: 2 }).note), 'and so is a place where nothing is');
  // a hold set on a node that is tied, or on one that is not, holds it
  { const ex = make('bracket', { near: 's', by: 2, reach: 20, spot: [[0.0260286, -0.034, 0.0830562]] }), m = ex.model, skin = new Set(); X3.outside(m).forEach(([e, f]) => F.FACE[f].forEach((k) => skin.add(m.conn[8 * e + k]))); const n = Array.from(m.ties.n).filter((v) => v < m.nc && skin.has(v))[0], cfg = X3.defaults(ex); cfg.psup = [{ t: 'n', at: Array.from(m.X.slice(3 * n, 3 * n + 3)), k: 'fix' }];
    const r = X3.run(ex, cfg), r0 = X3.run(ex, X3.defaults(ex)), move = (q) => Math.hypot(q.U[3 * n], q.U[3 * n + 1], q.U[3 * n + 2]); ok(r.ok && move(r0) > 1e-6 && move(r) < 1e-12 && [0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-6 * r.gross), 'a hold set on a node between the two sizes holds it', [move(r0), move(r), r.load, r.react]); }
  // free in space: the six modes at rest, and the first others as the even mesh has them
  const c = X3.build('car', 0, {}), d = X3.build('car', 0, { finer: { near: 's', by: 2, spot: [[c.model.X[0], c.model.X[1], c.model.X[2]]] } }), md = [c, d].map((x) => F.modes(x.model, new Uint8Array(x.model.X.length), 9)); ok(d.model.ties && md.every((x) => x.ok) && md[1].modes.slice(0, 6).every((x) => x.rigid) && !md[1].modes[6].rigid && [6, 7, 8].every((k) => near(md[1].modes[k].f, md[0].modes[k].f, 0.02)), 'a free car vibrates as before with finer cells in one place', md.map((x) => x.ok ? x.modes.slice(5).map((k) => k.f) : x.msg)); }
{ // a known peak: a plate pulled at its ends with a hole of a tenth of its length. The cells are finer near the hole alone, and the peak is that of cells of half the size all over, for a fraction of the unknowns
  const L = 0.2, W = 0.1, T = 0.02, R = 0.01, soup = SH.slab((x, z) => Math.max(SH.bar(x, z, L / 2, W / 2, L / 2, W / 2), R - Math.hypot(x - L / 2, z - W / 2)), [-0.00213, -0.00187], [L + 0.003, W + 0.003], 0.0021, T); X3.shapeFile('plate.stl', binary(soup));
  const pull = (h, finer) => { const ex = X3.build('shape', 1, { unit: 'm', h, finer }), m = ex.model, cfg = X3.defaults(ex); cfg.g = 0; cfg.sup = { 'Left end (low x)': 'fix' }; cfg.loads = [{ r: 'Right end (high x)', k: 'f', v: 20e3, d: [1, 0, 0] }]; const r = X3.run(ex, cfg); let top = 0; for (let i = 0; i < m.nc; i++) if (Math.hypot(m.X[3 * i] - L / 2, m.X[3 * i + 2] - W / 2) < 1.6 * R) top = Math.max(top, r.rec.nodal[6 * i]); return [top * W * T / 20e3, m.X.length - 3 * (m.ties ? m.ties.n.length : 0)]; };
  const wide = pull(5), local = pull(5, { near: 's', by: 2, reach: 15, spot: [[L / 2, -T / 2, W / 2]] }), fine = pull(2.5), quarter = pull(5, { near: 's', by: 4, reach: 30, spot: [[L / 2, -T / 2, W / 2]] }); ok(near(quarter[0], 3.34, 0.01) && quarter[1] < fine[1] / 2, 'and at a quarter of the size it has settled', quarter); ok(near(fine[0], 3.14, 0.02) && near(local[0], fine[0], 0.03) && wide[0] < 0.9 * fine[0] && local[1] < fine[1] / 5, 'the peak at a hole: finer cells there give it with a fraction of the unknowns', [wide, local, fine]); console.log('peak at a hole, stress over pull and unknowns:', JSON.stringify([wide, local, fine, quarter])); X3.shapeFile('', null); }
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
