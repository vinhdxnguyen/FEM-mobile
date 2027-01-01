// The Reference part of the menu, held against the code. Three things are checked:
//   1. every entry says where it is used, has a source, and every link inside it leads somewhere;
//   2. the formulas, typed in again here as reference.txt has them, give the numbers of the app's own core;
//   3. the lines that say what the parts of an example are worked out in fit the model that is solved, for every example and every choice under Parts.
// How the screens show it is in test-ui-reference.js.   usage: node test-reference.js
'use strict';
const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src'), at = (f) => require(path.join(src, f));
global.FEMW = at('femcore.js'); global.FEM3 = at('core3d.js'); global.FEMS = at('core3s.js'); global.FEMDyn = at('dyn.js'); global.FEMHeat = at('heat.js'); global.FEMSea = at('sea.js');
const FEM = at('core.js'), F3 = global.FEM3, FS = global.FEMS, SEA = global.FEMSea, DYN = global.FEMDyn, HEAT = global.FEMHeat, X = at('models3s.js'), WIN = at('inwind3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
function close(got, want, name, tol) { ok(Math.abs(got - want) <= (tol || 1e-9) * Math.max(Math.abs(want), 1e-300), name, 'got ' + got + ', the formula gives ' + want); }
function same(got, want, name, tol) { let top = 0, far = 0; for (let i = 0; i < want.length; i++) top = Math.max(top, Math.abs(want[i])); for (let i = 0; i < want.length; i++) far = Math.max(far, Math.abs(got[i] - want[i])); ok(got.length === want.length && far <= (tol || 1e-9) * top, name, 'largest difference ' + far / top); }
const { PI, sqrt, sin, cos, tanh, cosh, sinh, exp, abs, hypot } = Math;

/* ---------- small tables ---------- */
const zeros = (n, m) => Array.from({ length: n }, () => new Array(m).fill(0));
const mul = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const tr = (A) => A[0].map((_, j) => A.map((r) => r[j]));
const plus = (A, B, k) => A.map((r, i) => r.map((v, j) => v + (k === undefined ? 1 : k) * B[i][j]));
const flat = (A) => [].concat(...A);
function solve(A, b) {   // Gauss with pivots; b: a table
  const n = A.length, M = A.map((r, i) => r.concat(b[i])), m = M[0].length;
  for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (abs(M[j][i]) > abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const f = M[j][i] / M[i][i]; if (f) for (let k = i; k < m; k++) M[j][k] -= f * M[i][k]; } }
  return M.map((r, i) => r.slice(n).map((v) => v / r[i]));
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => a.map((v) => v / hypot(...a));
const g2 = 1 / sqrt(3), GP = [-g2, g2];

/* ==================== 1. the text ==================== */
const R = require('./reference.js').make(fs.readFileSync(path.join(src, 'reference.txt'), 'utf8')), byId = {}; R.entries.forEach((e) => { byId[e.id] = e; });
ok(R.entries.length >= 30 && Object.keys(byId).length === R.entries.length, 'some thirty entries, each with a name of its own', R.entries.length);
R.entries.forEach((e) => {
  ok(e.name && e.what && e.group && e.use, e.id + ': has a name, a line on what it is, a group and where it is used');
  ok(e.sources > 0, e.id + ': has a source');
  e.links.forEach((l) => ok(byId[l], e.id + ': its link leads to an entry', l));
});
ok((R.html.match(/data-ref="([a-z0-9]+)"/g) || []).every((q) => byId[q.slice(10, -1)]), 'every link of the page leads to an entry');
{ const h = R.html, count = (re) => (h.match(re) || []).length;
  ['div', 'span', 'p', 'details', 'summary', 'ul', 'li', 'table', 'b', 'button', 'a'].forEach((t) => ok(count(new RegExp('<' + t + '[ >]', 'g')) === count(new RegExp('</' + t + '>', 'g')), 'the page closes every <' + t + '>', count(new RegExp('<' + t + '[ >]', 'g')) + ' ' + count(new RegExp('</' + t + '>', 'g'))));
  ok(!/\\[a-z]|undefined|NaN|\$/.test(h.replace(/aria-label="[^"]*"/g, '')), 'no mark is left as it was typed', (h.replace(/aria-label="[^"]*"/g, '').match(/.{20}(\\[a-z]|undefined|NaN|\$).{20}/) || [])[0]);
  ok(count(/href="(?!https:\/\/doi\.org\/10\.)/g) === 0, 'the only links that leave the app go to doi.org'); }

/* ==================== 2. the formulas ==================== */
/* eb: the frame element of the 2D sketch */
const kb = (E, I, L, f) => { const c = E * I / (L * L * L * (1 + f)); return [[12, 6 * L, -12, 6 * L], [6 * L, (4 + f) * L * L, -6 * L, (2 - f) * L * L], [-12, -6 * L, 12, -6 * L], [6 * L, (2 - f) * L * L, -6 * L, (4 + f) * L * L]].map((r) => r.map((v) => v * c)); };
const mb = (m, L) => [[156, 22 * L, 54, -13 * L], [22 * L, 4 * L * L, 13 * L, -3 * L * L], [54, 13 * L, 156, -22 * L], [-13 * L, -3 * L * L, -22 * L, 4 * L * L]].map((r) => r.map((v) => v * m * L / 420));
function plane(ka, kt, c, s) {   // from (u1 u2) and (v1 t1 v2 t2) to the six of the frame, turned by c and s
  const K = zeros(6, 6), a = [0, 3], b = [1, 2, 4, 5], T = [[c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1]];
  ka.forEach((r, i) => r.forEach((v, j) => { K[a[i]][a[j]] = v; })); kt.forEach((r, i) => r.forEach((v, j) => { K[b[i]][b[j]] = v; }));
  return mul(tr(T), mul(K, T));
}
const E = 210e9, A = 28.5e-4, I = 1943e-8, L = 1.7, RHO = 7850, el = { L: L, c: 0.6, s: 0.8 };
same(FEM.elemK(el, E, A, I), flat(plane([[E * A / L, -E * A / L], [-E * A / L, E * A / L]], kb(E, I, L, 0), 0.6, 0.8)), 'eb: the stiffness of a member of the sketch');
same(Array.from(FEM.elemM(el, RHO * A, 0)), flat(plane([[5, 1], [1, 5]].map((r) => r.map((v) => v * RHO * A * L / 12)), mb(RHO * A, L), 0.6, 0.8)), 'mass: the mass of a member of the sketch');
same(Array.from(FEM.elemM(el, RHO * A, 300)), flat(plane([[5, 1], [1, 5]].map((r) => r.map((v) => v * RHO * A * L / 12)), mb(RHO * A + 300, L), 0.6, 0.8)), 'mass: with water that moves along with it');
{ // a clamped beam under an even load and a force at its tip: the shape between the nodes, with the sag of a clamped piece, and the forces inside
  const Lb = 4, q = 3e3, P = 5e3, r = FEM.solve({ prims: [{ id: 1, kind: 'line', pts: [[0, 0], [Lb, 0]], closed: false }], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: Lb, y: 0, fx: 0, fy: -P / 1e3, m: 0 }], dloads: [{ prim: 1, w: q / 1e3, dir: 'down' }], E, A, I });
  ok(r.ok, 'eb: a beam of the sketch solves', r.msg); close(r.maxDisp, P * Lb ** 3 / (3 * E * I) + q * Lb ** 4 / (8 * E * I), 'eb: its tip under a force and an even load');
  const c = 0.1, st = FEM.beamStress(8e3, -5e3, 7e3, A, I, c), n = 8e3 / A, m = 7e3 * c / I, t = 5e3 / A;
  close(st.top, n + m, 'bstress: the upper of the two outer fibres'); close(st.low, n - m, 'bstress: the lower'); close(st.vm, sqrt((abs(n) + m) ** 2 + 3 * t * t), 'bstress: von Mises of a member of the sketch');
  const s1 = Math.max(n + m, n - m, 0, n / 2 + sqrt(n * n / 4 + t * t)), s3 = Math.min(n + m, n - m, 0, n / 2 - sqrt(n * n / 4 + t * t)), all = Object.keys(st).map((k) => st[k]);
  ok(all.some((v) => abs(v - s1) < 1e-6 * abs(s1)) && all.some((v) => abs(v - s3) < 1e-6 * abs(s3)), 'bstress: the principal stresses of a member of the sketch', JSON.stringify(st)); }

/* sect: the sections */
{ const D = 2.4, t = 0.03, ro = D / 2, ri = ro - t, s = F3.tube(D, t), b = 12.5, h = 7, bm = b - t, hm = h - t, x = F3.box(b, h, t), T = F3.tee(0.4, 0.012, 0.15, 0.02), f = F3.flat(0.15, 0.02);
  same([s.A, s.Iy, s.Iz, s.J, s.Asy, s.Asz], [PI * (ro ** 2 - ri ** 2), PI / 4 * (ro ** 4 - ri ** 4), PI / 4 * (ro ** 4 - ri ** 4), PI / 2 * (ro ** 4 - ri ** 4), PI * (ro ** 2 - ri ** 2) / 2, PI * (ro ** 2 - ri ** 2) / 2], 'sect: a tube');
  same([x.A, x.J, x.Asy, x.Asz], [b * h - (b - 2 * t) * (h - 2 * t), 2 * t * bm ** 2 * hm ** 2 / (bm + hm), 2 * bm * t, 2 * hm * t], 'sect: a box'); close(x.J, 4 * (bm * hm) ** 2 / (2 * (bm + hm) / t), 'sect: its torsion is Bredt’s'); close(x.Iy, (b * h ** 3 - (b - 2 * t) * (h - 2 * t) ** 3) / 12, 'sect: its bending');
  same([T.J, T.Asy, T.Asz], [(0.4 * 0.012 ** 3 + 0.15 * 0.02 ** 3) / 3, 5 / 6 * 0.15 * 0.02, 0.4 * 0.012], 'sect: a T'); same([f.J, f.Asy], [0.15 * 0.02 ** 3 * (1 / 3 - 0.21 * 0.02 / 0.15 * (1 - 0.02 ** 4 / (12 * 0.15 ** 4))), 5 / 6 * 0.15 * 0.02], 'sect: a flat bar');
  const w = F3.tube(12.5, 0.05), a0 = w.A, i0 = w.Iy; F3.stiffen(w, 90, 0.008); close(w.A - a0, 90 * 0.008, 'sect: stiffeners in a tube, area'); close(w.Iy - i0, 90 * 0.008 * (6.25 - 0.05 - 0.2) ** 2 / 2, 'sect: stiffeners in a tube, bending'); close(w.J, 2 * i0, 'sect: and they leave the torsion as it is');

  /* tim: the beam of the 3D screens, in its own axes, and on rigid arms */
  const G = E / 2.6, Lb = 5.3, phi = (i, as) => 12 * E * i / (G * as * Lb * Lb), K = zeros(12, 12), M = zeros(12, 12), put = (O, k, d, sg) => k.forEach((r, i) => r.forEach((v, j) => { O[d[i]][d[j]] += v * sg[i] * sg[j]; })), Z = [1, 5, 7, 11], Y = [2, 4, 8, 10], up = [1, 1, 1, 1], down = [1, -1, 1, -1];
  function shape(f, xi) { const d = 1 + f, q = xi, v = [(1 - 3 * q * q + 2 * q ** 3 + f * (1 - q)) / d, Lb * (q - 2 * q * q + q ** 3 + f * (q - q * q) / 2) / d, (3 * q * q - 2 * q ** 3 + f * q) / d, Lb * (q ** 3 - q * q - f * (q - q * q) / 2) / d],
    v1 = [(-6 * q + 6 * q * q - f) / d / Lb, (1 - 4 * q + 3 * q * q + f * (1 - 2 * q) / 2) / d, (6 * q - 6 * q * q + f) / d / Lb, (3 * q * q - 2 * q - f * (1 - 2 * q) / 2) / d], v3 = [12 / d / Lb ** 3, 6 / d / Lb ** 2, -12 / d / Lb ** 3, 6 / d / Lb ** 2]; return [v, v1.map((g, i) => g + f * Lb * Lb / 12 * v3[i])]; }
  function massOf(a, i, f) { const o = zeros(4, 4), P = [[-0.9061798459386640, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889], [0.5384693101056831, 0.4786286704993665], [0.9061798459386640, 0.2369268850561891]]; P.forEach((p) => { const s = shape(f, (1 + p[0]) / 2), w = p[1] * Lb / 2 * RHO; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r][c] += w * (a * s[0][r] * s[0][c] + i * s[1][r] * s[1][c]); }); return o; }
  put(K, [[1, -1], [-1, 1]].map((r) => r.map((v) => v * E * x.A / Lb)), [0, 6], [1, 1]); put(K, [[1, -1], [-1, 1]].map((r) => r.map((v) => v * G * x.J / Lb)), [3, 9], [1, 1]); put(K, kb(E, x.Iz, Lb, phi(x.Iz, x.Asy)), Z, up); put(K, kb(E, x.Iy, Lb, phi(x.Iy, x.Asz)), Y, down);
  const kl = F3.kLocal(Lb, E, G, x); same(Array.from(kl.k), flat(K), 'tim: the stiffness of a beam of the 3D screens');
  put(M, [[2, 1], [1, 2]].map((r) => r.map((v) => v * RHO * x.A * Lb / 6)), [0, 6], [1, 1]); put(M, [[2, 1], [1, 2]].map((r) => r.map((v) => v * RHO * (x.Iy + x.Iz) * Lb / 6)), [3, 9], [1, 1]); put(M, massOf(x.A, x.Iz, phi(x.Iz, x.Asy)), Z, up); put(M, massOf(x.A, x.Iy, phi(x.Iy, x.Asz)), Y, down);
  same(Array.from(F3.mLocal(Lb, RHO, x, kl.py, kl.pz)), flat(M), 'mass: a beam of the 3D screens, with the turning of its sections');
  const r = [0.3, -0.7, 1.1], ra = [0, 0, 0], u = [0.2, -0.1, 0.4], th = [0.05, 0.3, -0.2], B = F3.elemB([1, 0, 0, 0, 1, 0, 0, 0, 1], r, ra), v = cross(th, r); same([0, 1, 2].map((i) => [0, 1, 2].reduce((s, j) => s + B[12 * i + j] * u[j] + B[12 * i + 3 + j] * th[j], 0)), u.map((q, i) => q + v[i]), 'tim: an end on a rigid arm moves as u + θ × r');

  /* bstress: the walls of the 3D beams */
  const q = { N: 1e6, Vy: 2e5, Vz: -3e5, T: 4e5, My: 6e5, Mz: -5e5 }, a = 0.7, rm = ro - t / 2, y = ro * cos(a), z = ro * sin(a), wt = F3.wallStress(s, q, y, z);
  close(wt[0], q.N / s.A - q.Mz * y / s.Iz + q.My * z / s.Iy, 'bstress: along the wall of a tube'); close(wt[1], (q.Vz * cos(a) - q.Vy * sin(a)) / (PI * rm * t) + q.T / (2 * PI * rm * rm * t), 'bstress: the shear round a tube', 1e-3);
  const wb = F3.wallStress(x, q, b / 2, 0.3), tw = q.T / (2 * bm * hm * t); ok([1, -1].some((g) => abs(abs(wb[1]) - abs(q.Vz / x.Asz + g * tw)) < 1e-9 * abs(wb[1])), 'bstress: the shear in the side of a box', wb[1] + ' ' + (q.Vz / x.Asz + tw) + ' ' + (q.Vz / x.Asz - tw));
  close(F3.stressOf('vm', [3e6, 2e6]), sqrt(9e12 + 12e12), 'bstress: von Mises in a wall'); close(F3.stressOf('p1', [3e6, 2e6]), 1.5e6 + sqrt(9e12 / 4 + 4e12), 'bstress: the largest principal stress'); close(F3.stressOf('p3', [3e6, 2e6]), 1.5e6 - sqrt(9e12 / 4 + 4e12), 'bstress: the smallest'); }

/* shell and lam: the flat element from its parts, on a crooked quadrilateral in space. Q: { A, B, D (3 x 3), S (2 x 2), kd } */
function flatShell(P, Q) {
  const p = [0, 1, 2, 3].map((i) => P.slice(3 * i, 3 * i + 3)), sub = (a, b) => a.map((v, i) => v - b[i]), n = unit(cross(sub(p[2], p[0]), sub(p[3], p[1]))), e0 = sub(p[1].map((v, i) => v + p[2][i]), p[0].map((v, i) => v + p[3][i])), e1 = unit(e0.map((v, i) => v - dot(e0, n) * n[i])), e2 = cross(n, e1), c = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k] + p[3][k]) / 4);
  const x = p.map((q) => dot(sub(q, c), e1)), y = p.map((q) => dot(sub(q, c), e2)), xi = [-1, 1, 1, -1], et = [-1, -1, 1, 1];
  const sh = (s, t) => { const N = xi.map((v, i) => (1 + v * s) * (1 + et[i] * t) / 4), ds = xi.map((v, i) => v * (1 + et[i] * t) / 4), dt = et.map((v, i) => v * (1 + xi[i] * s) / 4), J = [[0, 0], [0, 0]]; for (let i = 0; i < 4; i++) { J[0][0] += ds[i] * x[i]; J[0][1] += ds[i] * y[i]; J[1][0] += dt[i] * x[i]; J[1][1] += dt[i] * y[i]; } const j = J[0][0] * J[1][1] - J[0][1] * J[1][0], inv = [[J[1][1] / j, -J[0][1] / j], [-J[1][0] / j, J[0][0] / j]]; return { N, ds, dt, J, j, inv, dx: ds.map((v, i) => inv[0][0] * v + inv[0][1] * dt[i]), dy: ds.map((v, i) => inv[1][0] * v + inv[1][1] * dt[i]) }; };
  /* the shear along the element's own directions at a point: g_xi = w,xi + x,xi θy − y,xi θx, and so for eta */
  const own = (s, t, k) => { const h = sh(s, t), r = new Array(24).fill(0), d = k ? h.dt : h.ds; for (let i = 0; i < 4; i++) { r[6 * i + 2] = d[i]; r[6 * i + 3] = -h.J[k][1] * h.N[i]; r[6 * i + 4] = h.J[k][0] * h.N[i]; } return r; };
  const top = own(0, 1, 0), bot = own(0, -1, 0), rig = own(1, 0, 1), lef = own(-1, 0, 1), c0 = sh(0, 0), K = zeros(24, 24), Kua = zeros(24, 4), Kaa = zeros(4, 4), T = zeros(6, 6);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { T[i][j] = Q.A[i][j]; T[i][3 + j] = T[3 + i][j] = Q.B[i][j]; T[3 + i][3 + j] = Q.D[i][j]; }
  GP.forEach((t) => GP.forEach((s) => {
    const h = sh(s, t), B = zeros(6, 24), Ba = zeros(6, 4), Bs = zeros(2, 24), rd = [new Array(24).fill(0)], w = h.j;
    for (let i = 0; i < 4; i++) {
      const o = 6 * i; B[0][o] = h.dx[i]; B[1][o + 1] = h.dy[i]; B[2][o] = h.dy[i]; B[2][o + 1] = h.dx[i];   // the membrane
      B[3][o + 4] = h.dx[i]; B[4][o + 3] = -h.dy[i]; B[5][o + 4] = h.dy[i]; B[5][o + 3] = -h.dx[i];   // the curvatures
      rd[0][o + 5] = h.N[i]; rd[0][o] = h.dy[i] / 2; rd[0][o + 1] = -h.dx[i] / 2; }   // θz − ½(∂v/∂x − ∂u/∂y)
    for (let k = 0; k < 24; k++) { const a = (1 + t) / 2 * top[k] + (1 - t) / 2 * bot[k], b = (1 + s) / 2 * rig[k] + (1 - s) / 2 * lef[k]; Bs[0][k] = h.inv[0][0] * a + h.inv[0][1] * b; Bs[1][k] = h.inv[1][0] * a + h.inv[1][1] * b; }
    [[-2 * s, 0], [0, -2 * t]].forEach((d, k) => { const gx = (c0.inv[0][0] * d[0] + c0.inv[0][1] * d[1]) * c0.j / h.j, gy = (c0.inv[1][0] * d[0] + c0.inv[1][1] * d[1]) * c0.j / h.j; Ba[0][k] = gx; Ba[2][k] = gy; Ba[1][2 + k] = gy; Ba[2][2 + k] = gx; });
    const add = (O, L1, D, R1) => { const q = mul(tr(L1), mul(D, R1)); q.forEach((r, i) => r.forEach((v, j) => { O[i][j] += v * w; })); };
    add(K, B, T, B); add(Kua, B, T, Ba); add(Kaa, Ba, T, Ba); add(K, Bs, Q.S, Bs); add(K, rd, [[Q.kd]], rd);
  }));
  const KK = plus(K, mul(Kua, solve(Kaa, tr(Kua))), -1);
  /* the corners of the mean plane hang on arms along the normal, then the axes are turned to those of the model */
  const Tg = zeros(24, 24); for (let i = 0; i < 4; i++) { const d = dot(sub(p[i], c), n), R = [e1, e2, n], W = [[0, -d, 0], [d, 0, 0], [0, 0, 0]]; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) { Tg[6 * i + r][6 * i + k] = R[r][k]; Tg[6 * i + 3 + r][6 * i + 3 + k] = R[r][k]; for (let m = 0; m < 3; m++) Tg[6 * i + r][6 * i + 3 + k] += W[r][m] * R[m][k]; } }
  return { K: mul(tr(Tg), mul(KK, Tg)), e1, e2, n };
}
const iso = (Em, nu, t, kd) => { const m = Em * t / (1 - nu * nu), D = Em * t ** 3 / (12 * (1 - nu * nu)), P = [[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]], G = Em / (2 * (1 + nu)); return { A: P.map((r) => r.map((v) => v * m)), B: zeros(3, 3), D: P.map((r) => r.map((v) => v * D)), S: [[5 / 6 * G * t, 0], [0, 5 / 6 * G * t]], kd: kd * G * t }; };
{ const plain = [0, 0, 0, 2, 0.2, 0, 2.3, 1.7, 0, -0.2, 1.4, 0], r = FS.shellK(Float64Array.from(plain), E, 0.3, 0.05); same(Array.from(r.K), flat(flatShell(plain, iso(E, 0.3, 0.05, 0.02)).K), 'shell: the stiffness of a crooked flat plate, MITC4 with the extra shapes and the turn about the normal', 1e-9);
  const sp = [1, 2, 0.5, 2.6, 2.4, 1.6, 2.1, 3.7, 2.5, 0.4, 3.1, 1.2], n = unit(cross([sp[6] - sp[0], sp[7] - sp[1], sp[8] - sp[2]], [sp[9] - sp[3], sp[10] - sp[4], sp[11] - sp[5]])), c = [0, 1, 2].map((k) => (sp[k] + sp[3 + k] + sp[6 + k] + sp[9 + k]) / 4), even = sp.slice(); for (let i = 0; i < 4; i++) { const d = dot(sp.slice(3 * i, 3 * i + 3).map((v, k) => v - c[k]), n); for (let k = 0; k < 3; k++) even[3 * i + k] -= d * n[k]; }
  same(Array.from(FS.shellK(Float64Array.from(even), E, 0.3, 0.05).K), flat(flatShell(even, iso(E, 0.3, 0.05, 0.02)).K), 'shell: the same in any position in space', 1e-9);
  same(Array.from(FS.shellK(Float64Array.from(sp), E, 0.3, 0.05).K), flat(flatShell(sp, iso(E, 0.3, 0.05, 0.02)).K), 'shell: with its four corners out of one plane, on arms along the normal', 1e-9);
  close(FS.KD, 0.02, 'shell: the drilling factor'); }

/* hex8 */
function brick(P, Em, nu) {
  const xi = [-1, 1, 1, -1, -1, 1, 1, -1], et = [-1, -1, 1, 1, -1, -1, 1, 1], ze = [-1, -1, -1, -1, 1, 1, 1, 1], lam = Em * nu / ((1 + nu) * (1 - 2 * nu)), mu = Em / (2 * (1 + nu)), D = zeros(6, 6);
  for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) D[i][j] = lam + (i === j ? 2 * mu : 0); D[3 + i][3 + i] = mu; }   // xx yy zz xy yz zx, the last three as angles
  const inv3 = (J) => { const c = [cross(J[1], J[2]), cross(J[2], J[0]), cross(J[0], J[1])], d = dot(J[0], c[0]); return { j: d, m: [0, 1, 2].map((r) => [0, 1, 2].map((k) => c[k][r] / d)) }; };
  const jac = (a, b, c) => { const d = xi.map((v, i) => [v * (1 + et[i] * b) * (1 + ze[i] * c) / 8, et[i] * (1 + v * a) * (1 + ze[i] * c) / 8, ze[i] * (1 + v * a) * (1 + et[i] * b) / 8]), J = zeros(3, 3); d.forEach((q, i) => { for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) J[r][k] += q[r] * P[3 * i + k]; }); return Object.assign(inv3(J), { d }); };
  const rows = (g) => [[g[0], 0, 0], [0, g[1], 0], [0, 0, g[2]], [g[1], g[0], 0], [0, g[2], g[1]], [g[2], 0, g[0]]], turn = (m, d) => [0, 1, 2].map((r) => m[r][0] * d[0] + m[r][1] * d[1] + m[r][2] * d[2]);
  const c0 = jac(0, 0, 0), K = zeros(24, 24), Kua = zeros(24, 9), Kaa = zeros(9, 9);
  GP.forEach((a) => GP.forEach((b) => GP.forEach((c) => {
    const h = jac(a, b, c), B = zeros(6, 24), Ba = zeros(6, 9); h.d.forEach((d, i) => rows(turn(h.m, d)).forEach((r, q) => r.forEach((v, k) => { B[q][3 * i + k] = v; })));
    [[-2 * a, 0, 0], [0, -2 * b, 0], [0, 0, -2 * c]].forEach((d, i) => rows(turn(c0.m, d).map((v) => v * c0.j / h.j)).forEach((r, q) => r.forEach((v, k) => { Ba[q][3 * i + k] = v; })));
    [[K, B, B], [Kua, B, Ba], [Kaa, Ba, Ba]].forEach((q) => mul(tr(q[1]), mul(D, q[2])).forEach((r, i) => r.forEach((v, j) => { q[0][i][j] += v * h.j; })));
  })));
  return plus(K, mul(Kua, solve(Kaa, tr(Kua))), -1);
}
{ const P = [0, 0, 0, 1.2, 0.1, 0, 1.1, 0.9, 0.1, -0.1, 1, 0, 0.1, 0, 0.8, 1, 0.1, 0.9, 1.2, 1.1, 1, 0, 0.9, 0.7]; same(Array.from(FS.solidK(Float64Array.from(P), E, 0.3).K), flat(brick(P, E, 0.3)), 'hex8: the stiffness of a crooked brick with nine extra shapes', 1e-9);
  const s = [3e6, -1e6, 2e6, 4e6, -2e6, 1e6], vm = sqrt(((s[0] - s[1]) ** 2 + (s[1] - s[2]) ** 2 + (s[2] - s[0]) ** 2) / 2 + 3 * (s[3] ** 2 + s[4] ** 2 + s[5] ** 2)), q = (s[0] + s[1] + s[2]) / 3, S = [[s[0] - q, s[3], s[5]], [s[3], s[1] - q, s[4]], [s[5], s[4], s[2] - q]], p = sqrt(flat(S).reduce((a, v) => a + v * v, 0) / 6), f = Math.acos(dot(S[0], cross(S[1], S[2])) / (2 * p ** 3)) / 3;
  close(FS.stressOf6(s, 'vm'), vm, 'vm: von Mises of a solid'); close(FS.stressOf6(s, 'p1'), q + 2 * p * cos(f), 'vm: the largest principal stress of a solid'); close(FS.stressOf6(s, 'p3'), q + 2 * p * cos(f + 2 * PI / 3), 'vm: the smallest'); close(FS.vonMises2(3e6, -1e6, 2e6), sqrt(9e12 + 3e12 + 1e12 + 12e12), 'vm: von Mises in the plane of a shell'); }

/* lam: the tables of a stack of layers, and the element with them, as the blade w/ internal has them */
function stackOf(list, z0) {   // list: [{ E1, E2, nu, G12, G13, G23, t }, ...] from the bottom up
  const O = { A: zeros(3, 3), B: zeros(3, 3), D: zeros(3, 3), S: [] }, L1 = []; let z = z0;
  list.forEach((l) => { const n21 = l.nu * l.E2 / l.E1, d = 1 - l.nu * n21, Q = [[l.E1 / d, l.nu * l.E2 / d, 0], [l.nu * l.E2 / d, l.E2 / d, 0], [0, 0, l.G12]], a = z, b = z + l.t; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { O.A[i][j] += Q[i][j] * (b - a); O.B[i][j] += Q[i][j] * (b * b - a * a) / 2; O.D[i][j] += Q[i][j] * (b ** 3 - a ** 3) / 3; } L1.push({ Q, a, b, G: [l.G13, l.G23] }); z = b; });
  [0, 1].forEach((k) => { const zn = O.B[k][k] / O.A[k][k]; let g = 0, sum = 0; L1.forEach((l) => { const n = 400, h = (l.b - l.a) / n, G = (x) => g - l.Q[k][k] * ((x * x - l.a * l.a) / 2 - zn * (x - l.a)); for (let i = 0; i < n; i++) { const a = l.a + i * h; sum += h / 6 * (G(a) ** 2 + 4 * G(a + h / 2) ** 2 + G(a + h) ** 2) / l.G[k]; } g = G(l.b); }); O.S.push((O.D[k][k] - O.B[k][k] ** 2 / O.A[k][k]) ** 2 / sum); });
  return O;
}
{ const ex = X.build('blade', 0, { blade: 'inside' }), m = ex.model, lam = m.lam, P = WIN.plies(ex.mats), r = 0.35, la = WIN.layersAt('cap', r), list = la.list.map((l) => Object.assign({}, P[l[0]], { t: l[1] * P[l[0]].f })), T = list.reduce((s, l) => s + l.t, 0), want = stackOf(list, -T), got = WIN.stack(la.list.map((l) => [P[l[0]], l[1] * P[l[0]].f]), -T, la.probe).v, four = (M) => [M[0][0], M[0][1], M[1][1], M[2][2]];
  same(got.slice(0, 4), four(want.A), 'lam: A of the spar cap, 35 % out'); same(got.slice(4, 8), four(want.B), 'lam: B, about the outside of the blade'); same(got.slice(8, 12), four(want.D), 'lam: D'); same(got.slice(12, 14), want.S, 'lam: the shear across the thickness', 1e-7);
  const one = stackOf([{ E1: E, E2: E, nu: 0.3, G12: E / 2.6, G13: E / 2.6, G23: E / 2.6, t: 0.04 }], -0.02); same(one.S, [5 / 6 * E / 2.6 * 0.04, 5 / 6 * E / 2.6 * 0.04], 'lam: one material gives (5/6) G t', 1e-7);
  const rec = WIN.stack(la.list.map((l) => [P[l[0]], l[1] * P[l[0]].f]), -T, la.probe).rec, NM = [2e5, -1e5, 5e4, 3e4, 1e4, -2e4], ABD = zeros(6, 6); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { ABD[i][j] = want.A[i][j]; ABD[i][3 + j] = ABD[3 + i][j] = want.B[i][j]; ABD[3 + i][3 + j] = want.D[i][j]; }
  const e = solve(ABD, NM.map((v) => [v])).map((v) => v[0]), out = []; let z = -T; const zs = list.map((l) => { const q = [z, z + l.t]; z += l.t; return q; });
  [[la.probe[0], (q) => q[1]], [la.probe[1], (q) => (q[0] + q[1]) / 2], [la.probe[2], (q) => q[0]]].forEach((q) => { const l = list[q[0]], zz = q[1](zs[q[0]]), n21 = l.nu * l.E2 / l.E1, d = 1 - l.nu * n21, x = [0, 1, 2].map((k) => e[k] + zz * e[3 + k]); out.push((l.E1 * x[0] + l.nu * l.E2 * x[1]) / d, (l.nu * l.E2 * x[0] + l.E2 * x[1]) / d, l.G12 * x[2]); });
  same([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => NM.reduce((s, v, k) => s + rec[6 * i + k] * v, 0)), out, 'lam: back to the stresses of three layers', 1e-7);
  /* one layered element of the blade, as the core has it */
  const el0 = lam.of.findIndex((v) => v), i = lam.of[el0] - 1, S = lam.sets.slice(20 * i, 20 * i + 20), pts = []; for (let k = 0; k < 4; k++) pts.push(...Array.from(m.X.slice(3 * m.conn[4 * el0 + k], 3 * m.conn[4 * el0 + k] + 3)));
  const f0 = flatShell(pts, iso(1, 0.3, 1, 0)), c = dot([S[16], S[17], S[18]], f0.e1), s = dot([S[16], S[17], S[18]], f0.e2), h = hypot(c, s), C = c / h, N = s / h, Te = [[C * C, N * N, C * N], [N * N, C * C, -C * N], [-2 * C * N, 2 * C * N, C * C - N * N]], tab = (o) => mul(tr(Te), mul([[S[o], S[o + 1], 0], [S[o + 1], S[o + 2], 0], [0, 0, S[o + 3]]], Te)), Rs = [[C, N], [-N, C]];
  const mine = flatShell(pts, { A: tab(0), B: tab(4), D: tab(8), S: mul(tr(Rs), mul([[S[12], 0], [0, S[13]]], Rs)), kd: 0.02 * S[3] }).K;
  const small = { kind: 'shell', X: Float64Array.from(pts), conn: Int32Array.from([0, 1, 2, 3]), mat: m.mat, emat: Uint8Array.from([0]), lam: { of: Uint16Array.from([1]), n: 1, sets: S, rec: lam.rec.slice(54 * i, 54 * i + 54), t: lam.t.slice(i, i + 1), serial: 1 } }, fix = new Uint8Array(24), F = new Float64Array(24), free = []; for (let k = 0; k < 24; k++) if (k < 12) fix[k] = 1; else { free.push(k); F[k] = 1e3 * (k % 5 - 2); }
  const rs = FS.solve(small, fix, F), u = solve(free.map((a) => free.map((b) => mine[a][b])), free.map((a) => [F[a]])); ok(rs.ok, 'lam: one layered element solves', rs.msg); if (rs.ok) same(free.map((k) => rs.U[k]), u.map((v) => v[0]), 'lam: and moves as the formulas say', 1e-7); }

/* sizes: what a tied node takes from the side of the larger cell it lies on */
{ const ex = X.build('car', 0, { finer: { near: 'l', by: 2, loads: ['Top'] } }), t = ex.model.ties, side = [[0.5, 0.5], [0.75, 0.25], [0.75, 0.375, -0.125]], hits = [0, 0, 0]; let odd = 0;
  t.n.forEach((n, i) => { const w = Array.from(t.w.slice(t.start[i], t.start[i + 1])).sort((a, b) => b - a); if (w.length > 3 || (w.length === 3 && w[2] > 0)) return; const k = side.findIndex((q) => q.length === w.length && q.every((v, j) => abs(v - w[j]) < 1e-12)); if (k >= 0) hits[k]++; else odd++; });   // the others lie within a face
  ok(odd === 0 && hits[0] > 0 && hits[2] > 0, 'sizes: a node on a side goes with it by 1/2 and 1/2, or by 3/8, 3/4 and -1/8 a quarter along', [odd, hits]); }

/* mass of plates and bricks: ρt and ρt³/12 with ∫ Ni Nj dA, ρ ∫ Ni Nj dV */
{ const a = 2, b = 1.5, k = FS.shellK(Float64Array.from([0, 0, 0, a, 0, 0, a, b, 0, 0, b, 0]), E, 0.3, 0.05), tab = [[4, 2, 1, 2], [2, 4, 2, 1], [1, 2, 4, 2], [2, 1, 2, 4]].map((r) => r.map((v) => v * a * b / 36)); same(Array.from(k.mm), flat(tab), 'mass: the table of a plate'); }

/* airy, morison: the water of the sketch */
{ const H = 4, T = 8, h = 20, D = 1.1, g = SEA.G, sea = { on: true, swl: 20, bed: 0, H, T, cur: 0.5, dir: 1, x0: 0, stretch: true, D: 1, mg: 0.05, CD: 0.65, CM: 1.6, rho: 1025 }, w = 2 * PI / T; let k = w * w / g; for (let i = 0; i < 200; i++) k = 0.5 * k + 0.5 * w * w / (g * tanh(k * h));
  close(g, 9.80665, 'airy: g on the sketch'); close(SEA.waveNumber(T, h), k, 'airy: the wave number, ω² = g k tanh kh');
  function water(x, y, tau, stretch) { const th = k * x - tau, eta = H / 2 * cos(th), z = y - 20, zz = stretch ? (z - eta) * h / (h + eta) : z, a = H * w / 2; return [0.5 + a * cosh(k * (zz + h)) / sinh(k * h) * cos(th), a * sinh(k * (zz + h)) / sinh(k * h) * sin(th), a * w * cosh(k * (zz + h)) / sinh(k * h) * sin(th), -a * w * sinh(k * (zz + h)) / sinh(k * h) * cos(th)]; }
  same(SEA.flow(SEA.prep(Object.assign({}, sea, { stretch: false })), 3, 14, 0.8), water(3, 14, 0.8, false), 'airy: the water under the wave'); same(SEA.flow(SEA.prep(sea), 3, 14, 0.8), water(3, 14, 0.8, true), 'airy: with Wheeler’s stretching');
  /* one upright element under water: the mean of four Gauss points */
  const mesh = { nodes: [{ x: 0, y: 6 }, { x: 0, y: 9 }], elems: [{ a: 0, b: 1, L: 3, c: 0, s: 1 }] }, q = SEA.elemLoads(mesh, sea, 0.8)[0], P = [[-0.8611363115940526, 0.3478548451374538], [-0.3399810435848563, 0.6521451548625461], [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538]]; let s = 0; P.forEach((p) => { const f = water(0, 7.5 + 1.5 * p[0], 0.8, true); s += p[1] / 2 * (1025 * 1.6 * PI * D * D / 4 * f[2] + 0.5 * 1025 * 0.65 * D * abs(f[0]) * f[0]); });
  close(abs(q), abs(s), 'morison: the force on a metre of a pile'); close(SEA.addedMass(mesh, sea)[0], 1025 * 0.6 * PI * D * D / 4, 'morison: the water that moves with it');
  const W = F3.airy({ H: 6, T: 10, h: 200, dir: 30, phase: 40 }), kk = W.k, ww = 2 * PI / 10, zp = -12, th = kk * (5 * cos(PI / 6) + 7 * sin(PI / 6)) - 40 * PI / 180, p = W.at(5, 7, -12, 0); close(9.81 * kk * tanh(kk * 200), ww * ww, 'airy: the wave number on the floater, with g = 9.81');
  same([p.p, p.eta, hypot(p.u[0], p.u[1]) * Math.sign(p.u[0]), p.u[2], p.du[2]], [9.81 * 3 * cosh(kk * (zp + 200)) / cosh(kk * 200) * cos(th), 3 * cos(th), 3 * ww * cosh(kk * (zp + 200)) / sinh(kk * 200) * cos(th), 3 * ww * sinh(kk * (zp + 200)) / sinh(kk * 200) * sin(th), -3 * ww * ww * sinh(kk * (zp + 200)) / sinh(kk * 200) * cos(th)], 'airy: pressure and water of the floater’s wave'); }

/* float, bar: the springs under the columns */
close(F3.waterSpring(0), 1025 * 9.81 * PI * F3.GEO.rc ** 2, 'float: the centre column'); close(F3.waterSpring(1), 1025 * 9.81 * PI * F3.GEO.ro ** 2, 'float: an outer column'); ok(abs(F3.waterSpring(0) / 1e6 - 0.79) < 0.005 && abs(F3.waterSpring(1) / 1e6 - 1.23) < 0.005, 'float: the two values the text names', F3.waterSpring(0) + ' ' + F3.waterSpring(1));
ok(FS.LINK === 1000, 'link: a thousand times the stiffest neighbour');

/* newmark: Rayleigh damping, the step, the shapes of a load, and a run of one member against the rule taken by hand */
{ const w1 = 12, z = 0.02, w2 = 60, r = DYN.rayleigh(z, w1); same([r.alpha, r.beta], [2 * z * w1 * w2 / (w1 + w2), 2 * z / (w1 + w2)], 'newmark: Rayleigh damping at ω1 and 5 ω1'); close(DYN.plan(0.5, 0.2, 10, 1e6).dt, 0.1 / 20, 'newmark: the step, a twentieth of half the load’s period', 1e-2); close(DYN.plan(0.5, 0, 10, 1e6).dt, 0.5 / 20, 'newmark: or of the first own period', 1e-2);
  same([DYN.timeFn('ramp', 2)(0.5), DYN.timeFn('ramp', 2)(3), DYN.timeFn('pulse', 2)(0.5), DYN.timeFn('pulse', 2)(2.5), DYN.timeFn('harmonic', 2)(0.3), DYN.easeIn(4)(1)], [0.25, 1, sin(PI / 4), 0, sin(0.3 * PI), (1 - cos(PI / 4)) / 2], 'newmark: the shapes of a load in time');
  const a = 0.4, b = 0.002, dt = 0.01, K = [[5e3, -2e3], [-2e3, 3e3]], M = [[4, 1], [1, 3]], Fo = [70, -20], C = plus(M.map((r) => r.map((v) => v * a)), K, b), f = (t) => sin(3 * t), run = new DYN.Run({ kind: 'dense', K: Float64Array.from(flat(K)), M: Float64Array.from(flat(M)), n: 2, neq: 2, dt, alpha: a, beta: b, loads: [{ shape: Float64Array.from(Fo), f }], probes: [0, 1], groups: Int32Array.from([0, 1]), gs: 1, every: 1, maxFrames: 200 });
  if (run.ok) {
    let u = [0, 0], v = [0, 0], c = [0, 0]; const S = plus(plus(M, C, dt / 2), K, dt * dt / 4), at2 = (A2, x) => A2.map((r) => r[0] * x[0] + r[1] * x[1]), hist = [];
    for (let n = 1; n <= 100; n++) { const up = u.map((q, i) => q + dt * v[i] + dt * dt / 4 * c[i]), vp = v.map((q, i) => q + dt / 2 * c[i]), kc = at2(C, vp), ku = at2(K, up), c1 = solve(S, Fo.map((q, i) => [q * f(n * dt) - kc[i] - ku[i]])).map((q) => q[0]); u = up.map((q, i) => q + dt * dt / 4 * c1[i]); v = vp.map((q, i) => q + dt / 2 * c1[i]); c = c1; hist.push(u); }
    run.steps(100); const fr = run.frame ? run.frame(100) : null, end = fr || (run.state && run.state().u); ok(!!end, 'newmark: the run gives its last state', Object.keys(run).join()); if (end) same([end[0], end[1]], hist[99], 'newmark: a hundred steps by hand', 1e-6);
  } else ok(false, 'newmark: a small run starts', JSON.stringify(run)); }

/* modes: ω of one clamped element of the sketch from its 2 x 2, K φ = ω² M φ */
{ const Lb = 3, r = FEM.modes({ prims: [{ id: 1, kind: 'line', pts: [[0, 0], [Lb, 0]], closed: false }], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [], dloads: [], E, A, I, rho: RHO }, 1), n = r.nElems, h = Lb / n, N = 2 * n; let K = zeros(N + 2, N + 2), M = zeros(N + 2, N + 2); for (let e = 0; e < n; e++) { const k = kb(E, I, h, 0), m = mb(RHO * A, h); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { K[2 * e + i][2 * e + j] += k[i][j]; M[2 * e + i][2 * e + j] += m[i][j]; } }
  K = K.slice(2).map((q) => q.slice(2)); M = M.slice(2).map((q) => q.slice(2)); let x = K.map((_, i) => [i % 2 ? 0 : (i / N) ** 2]), w2 = 0; for (let it = 0; it < 30; it++) { const y = solve(K, mul(M, x)), a = mul(tr(y), mul(K, y))[0][0], b = mul(tr(y), mul(M, y))[0][0]; w2 = a / b; x = y.map((v) => [v[0] / sqrt(b)]); }
  const f = r.modes ? r.modes[0].f : r.f[0]; close(f, sqrt(w2) / (2 * PI), 'modes: the first frequency of a clamped beam with the matrices of the text', 1e-7); }

/* heat: one row of bricks held at 100 and 0 degrees with a film; heatt: the settling time and one step of the rule */
{ const n = 6, len = 0.6, P = [], conn = []; for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i <= n; i++) P.push(i * len / n, j * 0.1, k * 0.1); const id = (i, j, k) => i + (n + 1) * (j + 2 * k); for (let i = 0; i < n; i++) conn.push(id(i, 0, 0), id(i + 1, 0, 0), id(i + 1, 1, 0), id(i, 1, 0), id(i, 0, 1), id(i + 1, 0, 1), id(i + 1, 1, 1), id(i, 1, 1));
  const model = { kind: 'solid', X: Float64Array.from(P), conn: Int32Array.from(conn), mat: [{ E, nu: 0.3, rho: RHO }], emat: null }, nn = P.length / 3, k = 45, rc = 7850 * 480, hc = { mats: [k, rc, 1, 0], fix: new Uint8Array(nn), Td: new Float64Array(nn), pn: new Uint32Array(0), pv: new Float64Array(0) }; for (let q = 0; q < nn; q++) if (P[3 * q] < 1e-9) { hc.fix[q] = 1; hc.Td[q] = 100; }
  /* along the bar alone: conductance k A / h between slices, capacity gathered at the slices */
  const A1 = 0.01, h = len / n, K = zeros(n, n), C = new Array(n).fill(rc * A1 * h); C[n - 1] /= 2; for (let i = 0; i < n; i++) { K[i][i] += k * A1 / h; if (i < n - 1) { K[i][i] += k * A1 / h; K[i][i + 1] = K[i + 1][i] = -k * A1 / h; } }
  const psi = solve(K, C.map((v) => [v])).map((v) => v[0]), tau = C.reduce((s, c, i) => s + c * psi[i] ** 2, 0) / C.reduce((s, c, i) => s + c * psi[i], 0), st = HEAT.settle(model, hc); close(st.tau, tau, 'heatt: the settling time', 1e-9);
  [1, 0.5].forEach((th) => { const dt = tau / 40, steps = 20, r = HEAT.run(model, hc, { len: dt * steps, steps, theta: th, T0: 0 }); let T = new Array(n).fill(0); const Q = K.map((_, i) => i ? 0 : k * A1 / h * 100); for (let s = 0; s < steps; s++) { const b = T.map((v, i) => [C[i] / dt * v - (1 - th) * K[i].reduce((q, kv, j) => q + kv * T[j], 0) + Q[i]]); T = solve(K.map((q, i) => q.map((v, j) => th * v + (i === j ? C[i] / dt : 0))), b).map((v) => v[0]); }
    while (!r.done && r.go(5)); const end = r.state().T; ok(r.done && !r.failed, 'heatt: the run ends'); same(T.map((_, i) => end[id(i + 1, 0, 0)]), T, 'heatt: ' + steps + ' steps with θ = ' + th, 1e-5); });
  const al = 12e-6, th = HEAT.thermal(model, [al], new Float64Array(nn).fill(50)), end = Array.from({ length: nn }, (_, i) => i).filter((i) => P[3 * i] > len - 1e-9).reduce((s, i) => s + th.F[3 * i], 0); close(end, E / (1 - 2 * 0.3) * al * 50 * A1, 'thermal: the push of a warm solid on its end, E/(1 − 2ν) α ΔT'); }

/* flange */
{ const z = 26, d = 0.08, W = WIN.wallAt(z), t = Math.max(W.t, WIN.wallAt(z - 0.01).t), D = W.D - t, Md = 1.35 * 1.5 * 2.457e6 * (135 - z), c = 2 * d, fy = 315e6 / 1.1; let G = WIN.RNA; WIN.CANS.forEach((q) => { const f = Math.max(0, Math.min(1, (q[1] - z) / (q[1] - q[0]))); G += f * PI * (q[2] + q[3]) / 2 * q[4] / 1e3 * (q[1] - q[0]) * 7850; });
  const Z = c * (4 * Md / (PI * D * D) - 0.9 * G * 9.81 / (PI * D)), b = t / 2 + 1.75 * d, Mw = c * t * t / 4 * fy * (1 - (Z / (c * t * fy)) ** 2), h = WIN.flangeOf(z, 80).h; close(Mw + (c - 1.075 * d) * h * h / 4 * fy, Z * b, 'flange: the hinge rule gives the height of the flange at 26 m'); }

/* the theory beside the examples in Details */
{ const run = (id, opt, set) => { const ex = X.build(id, 1, opt), cfg = X.defaults(ex); if (set) set(cfg); const r = X.run(ex, cfg); return { ex, cfg, r, c: r.checks }; };
  let q = run('plate'), m = q.cfg.mats[0], D = m.E * m.t ** 3 / 12 / (1 - m.nu ** 2), a = 2, p = q.cfg.loads[0].v; close(q.c[0].ref, 0.00406 * p * a ** 4 / D, 'kplate: the simply held square plate', 2e-3);
  q = run('plate', null, (c) => { Object.keys(c.sup).forEach((k) => { c.sup[k] = 'fix'; }); }); close(q.c[0].ref, 0.00127 * p * a ** 4 / D, 'kplate: the fixed one', 6e-3);
  q = run('mlplate'); m = q.cfg.mats[0]; D = m.E * m.t ** 3 / 12 / (1 - m.nu ** 2); { const o = q.ex.opt, x0 = o.a / 2 + o.x, y0 = o.b / 2 + o.y, P = q.cfg.loads[0].v; let w = 0; for (let i = 1; i < 160; i++) for (let j = 1; j < 160; j++) w += sin(i * PI * x0 / o.a) * sin(i * PI * o.lx / 2 / o.a) * sin(j * PI * y0 / o.b) * sin(j * PI * o.ly / 2 / o.b) / (i * j * (i * i / o.a ** 2 + j * j / o.b ** 2) ** 2) * sin(i * PI * x0 / o.a) * sin(j * PI * y0 / o.b); close(q.c[0].ref, 16 * P / PI ** 6 / D * w, 'kplate: Navier’s series for ML Plate, under the middle of the load', 1e-3); }
  q = run('beam'); m = q.cfg.mats[0]; { const L1 = 2, b = 0.2, h = 0.4, Fz = q.cfg.loads[0].v, kap = 10 * (1 + m.nu) / (12 + 11 * m.nu), G = m.E / (2 * (1 + m.nu)); close(abs(q.c[0].ref), abs(Fz) * L1 ** 3 / (3 * m.E * b * h ** 3 / 12) + abs(Fz) * L1 / (kap * G * b * h), 'kbeam: the solid cantilever with Cowper’s factor'); }
  q = run('hole'); { const w = 0.5, d = 0.1, t = 0.02, s = 1 - d / w, Kt = 2 + 0.284 * s - 0.6 * s * s + 1.32 * s ** 3, rr = q.c[0].ref, F = q.r.gross ? Math.max(...Array.from(q.r.load || []).map(abs)) : 0; const l = q.cfg.loads[0]; const guess = [l.v * w / (w - d) * Kt, l.v / ((w - d) * t) * Kt]; ok(guess.some((v) => abs(v / rr - 1) < 1e-9), 'ksolid: the hole in a strip', rr + ' ' + guess.join() + ' ' + F); }
  q = run('pipe'); m = q.cfg.mats[0]; { const k = q.c[0].ref / q.cfg.loads[0].v, ra = q.c[1].ref * m.E / q.cfg.loads[0].v / (k + m.nu); ok(k > 1 && ra > 0, 'ksolid: the thick pipe'); const R2 = q.ex.model.X, rs = []; for (let i = 0; i < R2.length; i += 3) rs.push(hypot(R2[i], R2[i + 1])); const ri = Math.min(...rs), ro = Math.max(...rs); close(k, (ro * ro + ri * ri) / (ro * ro - ri * ri), 'ksolid: Lamé at the bore', 1e-6); close(ra, ri, 'ksolid: the growth of the bore', 1e-6); }
  q = run('tank'); m = q.cfg.mats[0]; { const refs = q.c.map((c) => c.ref); ok(refs.length >= 2 && refs.every((v) => isFinite(v)), 'kshell: the tank has its theory', refs.join()); const P = q.ex.model.X; let ra = 0, hh = 0; for (let i = 0; i < P.length; i += 3) { ra = Math.max(ra, hypot(P[i], P[i + 1])); hh = Math.max(hh, P[i + 2]); } const g = 1025 * 9.81, be = (3 * (1 - m.nu ** 2) / (ra * ra * m.t * m.t)) ** 0.25, M0 = g * ra * hh * m.t / sqrt(12 * (1 - m.nu ** 2)) * (1 - 1 / (be * hh)); ok(refs.some((v) => abs(abs(v) / M0 - 1) < 1e-6), 'kshell: the bending at the foot of the tank', refs.join() + ' against ' + M0); }
  q = run('roof'); ok(q.c.some((c) => abs(abs(c.ref) - 0.3024 * 0.3048) < 1e-6), 'kshell: the roof, 0.3024 ft', q.c.map((c) => c.ref).join());
  q = run('hull'); { const f = q.cfg.loads.filter((l) => l.v)[0] || (q.cfg.pts || [])[0]; ok(q.c.some((c) => abs(c.ref - f.v / 75e3) < 1e-9 * c.ref), 'float: the drift, F over the three mooring springs', q.c.map((c) => c.ref).join() + ' ' + f.v / 75e3); } }

/* ml: the numbers behind the prediction, from the file, with the formulas of the text */
{ const ML = at('mlplate.js'), d = JSON.parse(fs.readFileSync(path.join(src, 'ml-plate.json'), 'utf8')); ML.take(d); ok(d.along === 20 && d.across === 14 && d.sines === 6, 'ml: 14 shapes across, 20 along and 6 x 6 sines', [d.across, d.along, d.sines].join()); const M = ML.model(); ok(M.W.rows === 128 || M.L.cols === 128, 'ml: 128 products', [M.L.cols, M.W.cols].join()); ok(M.g.length === 3 && M.g[0].b.length === 32 && M.g[1].b.length === 32 && M.g[2].b.length === 128, 'ml: a network of two layers of 32'); ok(M.range.r[0] === 1 / 3 && M.range.r[1] === 1 && M.range.tau[1] === 0.1 && M.range.part[0] === 0.1, 'ml: what it has seen', JSON.stringify(M.range));
  const ex = X.build('mlplate', 1), cfg = X.defaults(ex), a = ML.ask(ex, cfg), m = cfg.mats[0], o = ex.opt; close(a.D, m.E * m.t ** 3 / 12 / (1 - m.nu ** 2), 'ml: D'); close(a.r, Math.min(o.a, o.b) / Math.max(o.a, o.b), 'ml: r = b/a'); close(a.tau, m.t / Math.min(o.a, o.b) * sqrt(0.7 / (1 - m.nu)), 'ml: τ'); close(a.P, cfg.loads[0].v * o.lx * o.ly, 'ml: the whole load'); }

/* mlf: the same for the floater. The network, its two ends of the draft and the push, put together here as the text has them */
for (const lv of [1, 2]) { const ML = at('mlfloater.js'), d = JSON.parse(fs.readFileSync(path.join(src, ['', 'ml-floater-normal.json', 'ml-floater.json'][lv]), 'utf8')), text = byId.mlf, L = d.learned; ML.take(d); const M = ML.model(lv); ok(d.level === lv, 'mlf: each file knows its mesh'); ok(M.S.length === 101 && M.T.length === 2 * 13 && d.W1.shape.join() === '20,192' && d.W2.shape.join() === '192,192' && d.W3.shape.join() === '192,192' && d.W4.shape.join() === '192,215' && !d.W5 && d.Q.shape.join() === '49,215', 'mlf: 101 and 13 shapes, 20 numbers in, three layers of 192, 215 numbers out', [d.W1.shape, d.W3.shape, d.Q.shape].join());
  ok(L.solved === 4032 && L.corners === 832 && L.floaters === 3628 && L.steps === 40000 && L.batch === 256 && L.rate === 0.003 && L.numbers === 129959, 'mlf: how it was trained', JSON.stringify(L)); const R = M.range; ok(R.n.join() === '9,21' && R.hw.join() === '200,420' && R.D.join() === '10,15' && R.t1.join() === '0.02,0.05' && R.t2.join() === '0.018,0.045' && R.t3.join() === '0.012,0.035' && R.E.join() === '70000000000,220000000000', 'mlf: what it has seen', JSON.stringify(R));
  const p = [13, 280, 11.4, 0.036, 0.022, 0.026, 150e9], z = [p[0] / 6 - 2.5, (p[1] - 310) / 110, (p[2] - 12.5) / 2.5, Math.log(p[3] / 0.0316) / 0.46, Math.log(p[4] / 0.0285) / 0.46, Math.log(p[5] / 0.0205) / 0.535, (200e9 / p[6] - 1.88) / 0.98], x = z.concat(Array.from({ length: 13 }, (_, i) => (i === 4) - 1 / 13)), two = []; for (let i = 0; i < 7; i++) for (let j = i; j < 7; j++) two.push(z[i] * z[j]);
  const mul = (v, W) => Array.from({ length: W.cols }, (_, k) => v.reduce((t, q, i) => t + q * W.v[i * W.cols + k], 0)), s = (v) => v.map((q) => q / (1 + Math.exp(-q))), add = (a, b) => a.map((v, i) => v + b[i]), h = mul(s(add(mul(s(add(mul(s(add(mul(x, M.W[0]), d.b1)), M.W[1]), d.b2)), M.W[2]), d.b3)), M.W[3]), side = mul([1].concat(x, two), M.Q), g = d.grow.map((l) => Math.exp([1].concat(z, two).reduce((t, v, i) => t + v * l[i], 0)));
  const c = h.map((v, k) => g[k < 101 ? 0 : k < 202 ? 1 : 2] * (d.mean[k] + d.sd[k] * (v + side[k]))), got = ML.amounts(p); same(Array.from(got.a).concat(Array.from(got.b), Array.from(got.c)), c, 'mlf: the amounts of the shapes', 1e-9);
  const ex = X.build('mlfloater', lv, { n: 13, hw: 280, D: 11.4 }), cfg = X.defaults(ex); cfg.mats.forEach((m, j) => { m.t = p[3 + j]; m.E = p[6]; }); const at2 = (dr) => { cfg.draft = dr; return ML.predict(ex, ML.ask(ex, cfg)); }, u = [7.5, 20, 34.5].map(at2), w = (20 - 7.5) / 27; same(Array.from(u[1]).slice(0, 6000), u[0].slice(0, 6000).map((v, i) => (1 - w) * v + w * u[2][i]), 'mlf: between the two ends of the draft', 1e-9); ok(!!text, 'mlf: the entry'); }

/* ==================== 3. the lines of the examples ==================== */
{ const says = (l, id) => l.some((q) => q.refs[0] === id); let models = 0;
  X.LIST.forEach((it) => {
    ok(byId[X.AGAINST[it.id]] || it.mesher, it.id + ': the theory beside it in Details has an entry', X.AGAINST[it.id]);
    let combos = [{}]; if (it.id === 'car') combos.push({ finer: { near: 'l', by: 2, loads: ['Top'] } }); (it.opts || []).forEach((o) => { combos = [].concat(...combos.map((c) => o.choices.map((v) => Object.assign({}, c, { [o.key]: v[0] })))); });
    combos.forEach((c) => {
      const ex = X.build(it.id, 0, c), l = X.elements(ex), m = ex.model, name = it.id + ' ' + JSON.stringify(c); models++;
      ok(l.length > 0 && l.every((q) => q.part && q.kind && q.refs.length && q.refs.every((r) => byId[r])), name + ': every line has a part, a kind of element and a theory that is in the Reference');
      ok(new Set(l.map((q) => q.part)).size === l.length, name + ': no part comes twice', l.map((q) => q.part).join('|'));
      const nl = m.lam ? Array.from(m.lam.of).filter((v) => v).length : 0, ns = m.kind === 'shell' ? m.conn.length / 4 : 0, cells = m.kind === 'solid' ? m.conn.length / 8 : m.solids ? m.solids.conn.length / 8 : 0, li = m.lines || [], has = (k) => li.some((q) => q.kind === k);
      const cfg = X.defaults(ex), masses = (m.points || []).filter((p) => p.m > 0).length, ground = !!ex.water || !!ex.sea;
      const want = { shell: ns > nl, lam: nl > 0 && !ex.plates, hex8: cells > 0 && !m.mid, mixed: !!m.mid && !ex.plates, sizes: !!m.ties, wall: !!ex.plates, tim: has('beam'), link: has('link') || (!!ex.plates && has('beam')), bar: masses > 0, float: ground };
      Object.keys(want).forEach((k) => ok(says(l, k) === want[k], name + ': ' + (want[k] ? 'says' : 'does not say') + ' ' + k, l.map((q) => q.refs[0]).join()));
      ok(li.every((q) => ['beam', 'link'].indexOf(q.kind) >= 0 || (q.kind === 'rod' && q.inside)), name + ': no other kind of line element is in it', Array.from(new Set(li.map((q) => q.kind))).join());
      const off = li.some((q) => q.kind === 'beam' && q.off); ok(l.some((q) => /set off/.test(q.kind)) === off, name + ': beams that stand off their plate are said to');
      ok(says(l, 'bar') === false || l.some((q) => /^masses/.test(q.kind)) === (masses > 1), name + ': one mass or several', masses);
      ok(!!cfg, name);
    });
  });
  ok(models > 60, 'every choice was looked at', models); }

console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
