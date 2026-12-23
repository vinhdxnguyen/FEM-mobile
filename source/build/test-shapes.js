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

/* ---------- 3. bending, twisting, weight ---------- */
const MAT = { E: 210e9, nu: 0.3, rho: 7850, t: 0 };
{ const L = 4, a = 0.35, b = 0.25, T = block([L, 1, 1], a, b), ax = turn([1, 0, 0], a, b), up = turn([0, 0, 1], a, b), sy = turn([0, 1, 0], a, b), dot = (X, i, v) => X[3 * i] * v[0] + X[3 * i + 1] * v[1] + X[3 * i + 2] * v[2];
  for (const h of [0.5, 0.25]) {
    SH.surface({ soup: T }, 1); const f = SH.fill(h), m = model(f, MAT), X = m.X, nn = X.length / 3, fix = new Uint8Array(3 * nn), name = 'a slanted bar, cells of ' + h + ' m: ', K = new Set(Array.from({ length: m.conn.length / 8 }, (_, e) => F.cellKind(m.conn, e)));
    ok(K.has(8) && K.has(6) && K.has(4), name + 'cells of several kinds', [...K]); for (let i = 0; i < nn; i++) if (dot(X, i, ax) < 1e-6) fix[3 * i] = fix[3 * i + 1] = fix[3 * i + 2] = 1;
    // its own weight, across the bar
    const g = up.map((v) => -9.81 * v), Fv = new Float64Array(3 * nn), kg = F.weight(m, g, Fv); ok(near(kg, 7850 * 4, 0.012), name + 'its mass', kg); const r = F.solve(m, fix, Fv); let s = 0, n = 0; for (let i = 0; i < nn; i++) if (dot(X, i, ax) > L - 1e-6) { s += dot(r.U, i, up); n++; }
    const q = 7850 * 9.81, want = q * L ** 4 / (8 * 210e9 / 12) + q * L * L / (2 * (5 / 6) * 210e9 / 2.6); ok(r.ok && near(-s / n, want, 0.03), name + 'the end sags as in beam theory', [-s / n, want]);
    const R = [0, 0, 0]; for (let i = 0; i < 3 * nn; i++) R[i % 3] += r.R[i]; ok(Math.hypot(...R.map((v, k) => v + g[k] * kg)) < 1e-6 * 9.81 * kg, name + 'the hold carries the weight', R);
    // the bending stress in the middle of the bar, at its top
    const cen = F.centres(m, r.U), at = 6 * m.conn.length / 8, M = q * (L / 2) ** 2 / 2, sm = M / (1 / 6); let worst = 0, k = 0; for (let i = 0; i < m.nc; i++) if (Math.abs(dot(X, i, ax) - L / 2) < 0.3 && dot(X, i, up) > 1 - 1e-6 && Math.abs(dot(X, i, sy) - 0.5) < 0.3) { const o = at + 6 * i, S = cen.subarray(o, o + 6), x = dot(X, i, ax), along = S[0] * ax[0] ** 2 + S[1] * ax[1] ** 2 + S[2] * ax[2] ** 2 + 2 * (S[3] * ax[0] * ax[1] + S[4] * ax[1] * ax[2] + S[5] * ax[2] * ax[0]); worst = Math.max(worst, Math.abs(along - sm * ((L - x) / (L / 2)) ** 2) / sm); k++; }
    ok(k > 0 && worst < (h > 0.3 ? 0.15 : 0.08), name + 'the stress at its top', [k, worst]);
  }
  // free in space: six modes at rest, the first of bending as a free beam has it, with the shear and turning of its sections
  SH.surface({ soup: block([8, 0.5, 0.5], a, b) }, 1); const m = model(SH.fill(0.2), MAT), md = F.modes(m, new Uint8Array(m.X.length), 8), f0 = 4.73004 ** 2 / (2 * PI * 64) * Math.sqrt(210e9 * (0.5 ** 4 / 12) / (7850 * 0.25)); ok(md.ok && md.modes.slice(0, 6).every((q) => q.rigid) && !md.modes[6].rigid && md.modes[6].f < f0 && md.modes[6].f > 0.96 * f0, 'a bar in space: six ways to move freely, then bending', JSON.stringify(md.modes.map((q) => +q.f.toFixed(3))) + ' ' + f0); }
{ // a constant strain is met to the last digits by cells of all kinds
  SH.surface({ soup: SH.net((x, y, z) => Math.hypot(x, y, z) - 0.5, [-0.6, -0.6, -0.6], [0.6, 0.6, 0.6], 0.05) }, 1); const m = model(SH.fill(0.16), MAT), nn = m.X.length / 3, A = [1e-3, 2e-4, -3e-4, 1e-4, -5e-4, 4e-4, 2e-4, -1e-4, 7e-4], U = new Float64Array(3 * nn), skin = new Uint8Array(nn); for (let i = 0; i < nn; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) U[3 * i + r] += A[3 * r + c] * m.X[3 * i + c];
  X3.outside(m).forEach(([e, f]) => F.faceNodes(m, e, f).forEach((n) => { skin[n] = 1; })); const KU = F.internal(m, U); let far = 0, top = 0; for (let i = 0; i < 3 * nn; i++) { top = Math.max(top, Math.abs(KU[i])); if (!skin[i / 3 | 0]) far = Math.max(far, Math.abs(KU[i])); } ok(far < 1e-9 * top, 'a constant strain leaves every node inside at rest', far / top);
  const c = F.centres(m, U), l = 210e9 * 0.3 / (1.3 * 0.4), mu = 210e9 / 2.6, tr = l * (A[0] + A[4] + A[8]), S = [tr + 2 * mu * A[0], tr + 2 * mu * A[4], tr + 2 * mu * A[8], mu * (A[1] + A[3]), mu * (A[5] + A[7]), mu * (A[2] + A[6])], o = 6 * m.conn.length / 8; let off = 0; for (let i = 0; i < m.nc; i++) for (let k = 0; k < 6; k++) off = Math.max(off, Math.abs(c[o + 6 * i + k] - S[k])); ok(off < 1e-8 * Math.abs(S[0]), 'and gives the same stress at every node', off); }

/* ---------- 4. the examples ---------- */
for (const [opt, level] of [[{}, 0], [{ body: 'wall' }, 0]]) {
  const ex = X3.build('car', level, opt), cfg = X3.defaults(ex), r = X3.run(ex, cfg), n = 'car ' + JSON.stringify(opt); ok(r.ok && r.maxVm > 0 && [0, 1, 2].every((d) => Math.abs(r.load[d] + r.react[d]) < 1e-6 * r.gross), n + ': solves and balances', r.ok ? r.react : r.msg);
  const [w, h] = [ex.regions.filter((q) => q.name === 'Bottom')[0], ex.regions.filter((q) => q.name === 'Top')[0]]; ok(w && h && cfg.sup.Bottom === 'fix' && cfg.loads[0].r === 'Top', n + ': held at the wheels, loaded on the roof', ex.regions.map((q) => q.name).join());
}
{ const T = block([200, 40, 30], 0.2, 0.1); ok(X3.shapeFile('bar.stl', binary(T)) === '' && near(X3.shapeSpan(), 0.2, 0.05), 'a file of one\'s own is taken'); const by = (o) => X3.build('shape', 0, o), mm = by({ unit: 'mm' }), cm = by({ unit: 'cm' }); ok(mm.file === 'bar.stl' && near(cm.shape.surface.volume, 1e3 * mm.shape.surface.volume, 1e-9) && near(mm.shape.surface.volume, 2.4e-4, 1e-5), 'in the unit that is picked', [mm.shape.surface.volume, cm.shape.surface.volume]);
  const w = by({ as: 'wall', t: 2 }), r = X3.run(w, X3.defaults(w)); ok(w.plates && w.shape.t === 0.002 && r.ok, 'as a thin wall'); let v = 0; const m = w.model; v = F.weight(m, [0, 0, 0], new Float64Array(m.X.length)) / 7850; ok(near(v, w.shape.surface.area * 0.002, 0.02), 'with the steel of its skin', [v, w.shape.surface.area * 0.002]);
  X3.shapeFile('', null); ok(X3.build('shape', 0, {}).file === '', 'and given back'); }
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
