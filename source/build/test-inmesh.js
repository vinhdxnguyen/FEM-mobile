// Checks the mesh of the whole 3D Floater with its inside (inmesh3s.js) at its three sizes. Every element is well formed, the plates
// meet one another (the only open sides are the edges that carry face plates), every stiffener lies on a side of the plates, the
// three turned copies are alike, the steel is the drawing's, each strut's ends are tied to four wall nodes, the fairleads are where
// the drawing has them, Fine has no more unknowns than floatFEM's 0.8 m mesh, Normal fits a phone, and at Coarse and Normal the whole
// moves as one piece in its six rigid modes (Fine takes a quarter of a minute: run it with FINE=1).
'use strict';
const M = require('../src/inmesh3s.js'), I = require('../src/inside3s.js'), F = require('../src/core3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]);
const exact = I.steel(I.build().features).groups, copies = { center_column: 1, column: 3, pontoon: 3, strut: 3 };
const NAMES = ['Coarse', 'Normal', 'Fine'], FLOATFEM = 130884, PHONE = 50000;
/* floatFEM's 0.8 m mesh (the drawing's sheet 8): its steel, centre of gravity, inertia about it (kg m2) and first frequency pair */
const REF = { t: 3918.3994, cgz: -9.041960, I: [3.619738e9, 3.619738e9, 6.276471e9], f1: 1.4608 };
/* mass, centre of gravity and inertia about it: each plate exactly over its two triangles, each beam along its own axis (set off) */
function massProps(m, plateRho) {
  const X = m.X, P = (i) => [X[3 * i], X[3 * i + 1], X[3 * i + 2]], s1 = [0, 0, 0], s2 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let mt = 0;
  const add = (pts, mm, w) => { mt += mm; for (let i = 0; i < 3; i++) { s1[i] += mm * pts.reduce((s, q) => s + q[i], 0) / pts.length; for (let j = 0; j < 3; j++) s2[i][j] += mm * w(i, j); } };
  const tri = (a, b, c, rt) => add([a, b, c], rt * len(cr(sub(b, a), sub(c, a))) / 2, (i, j) => (a[i] * a[j] + b[i] * b[j] + c[i] * c[j] + (a[i] + b[i] + c[i]) * (a[j] + b[j] + c[j])) / 12);
  for (let e = 0; e < m.conn.length / 4; e++) {
    const n = m.conn.slice(4 * e, 4 * e + 4), q = m.mat[m.emat[e]], rt = q.t * (plateRho ? plateRho(q) : q.rho);
    tri(P(n[0]), P(n[1]), P(n[2]), rt); if (n[2] !== n[3]) tri(P(n[0]), P(n[2]), P(n[3]), rt);
  }
  m.lines.forEach((l) => { const o = l.off || [0, 0, 0], a = P(l.a).map((v, i) => v + o[i]), b = P(l.b).map((v, i) => v + o[i]); add([a, b], (plateRho ? I.STEEL.rho : l.rho) * l.sec.A * len(sub(b, a)), (i, j) => (2 * a[i] * a[j] + 2 * b[i] * b[j] + a[i] * b[j] + b[i] * a[j]) / 6); });
  const cg = s1.map((v) => v / mt), J = [0, 1, 2].map((i) => [0, 1, 2].map((j) => s2[i][j] - mt * cg[i] * cg[j])), tr = J[0][0] + J[1][1] + J[2][2];
  return { t: mt / 1000, cg: cg, I: [0, 1, 2].map((i) => tr - J[i][i]) };
}

[0, 1, 2].forEach((lv) => {
  const m = M.build(lv), X = m.X, ne = m.conn.length / 4, tag = NAMES[lv] + ': ', P = (i) => [X[3 * i], X[3 * i + 1], X[3 * i + 2]];
  /* ---------- 1. the elements ---------- */
  let flat = 0, tri = 0, worst = 180, widest = 0;
  const steel = {}, ec = new Map(), key = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
  for (let e = 0; e < ne; e++) {
    const n = Array.from(m.conn.slice(4 * e, 4 * e + 4)), three = n[2] === n[3], k = three ? 3 : 4, p = n.slice(0, k).map(P);
    if (new Set(n.slice(0, k)).size !== k) flat++;
    const A = three ? len(cr(sub(p[1], p[0]), sub(p[2], p[0]))) / 2 : len(cr(sub(p[2], p[0]), sub(p[3], p[1]))) / 2;
    if (!(A > 1e-4)) flat++;
    if (three) tri++;
    for (let i = 0; i < k; i++) { const a = sub(p[(i + k - 1) % k], p[i]), b = sub(p[(i + 1) % k], p[i]); const an = Math.acos((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b))) * 180 / Math.PI; worst = Math.min(worst, an); widest = Math.max(widest, an); }
    const t = m.tags[m.etag[e]]; steel[t] = (steel[t] || 0) + A * m.mat[m.emat[e]].t * m.mat[m.emat[e]].rho;
    for (let i = 0; i < 4; i++) { const a = n[i], b = n[(i + 1) % 4]; if (a !== b) ec.set(key(a, b), (ec.get(key(a, b)) || 0) + 1); }
  }
  ok(flat === 0, tag + 'every element has distinct corners and an area', flat);
  /* floatFEM's 0.8 m mesh has 2.9 % of three corners; coarser meshes have more, as the discs' few chords meet the round walls */
  ok(tri <= [0.07, 0.06, 0.03][lv] * ne, tag + 'three-corner plates stay few (at most ' + [7, 6, 3][lv] + ' %)', tri + ' of ' + ne);
  ok(worst >= 4, tag + 'no corner sharper than 4 degrees (the sharpest sit where a side touches a round wall)', worst.toFixed(2));
  ok(widest <= 170, tag + 'no corner wider than 170 degrees', widest.toFixed(2));
  /* ---------- 2. the plates meet: the only open sides carry face plates ---------- */
  const face = new Set(); m.lines.forEach((l) => { if (/face_plate/.test(l.role)) face.add(key(l.a, l.b)); });
  let open = 0, faceShut = 0;
  ec.forEach((c, k) => { if (c === 1 && !face.has(k)) open++; });
  face.forEach((k) => { if (ec.get(k) !== 1) faceShut++; });
  ok(open === 0, tag + 'no open side but the face plates\' edges', open);
  ok(faceShut === 0, tag + 'every face plate runs along a free edge', faceShut);
  const seen = new Map(); let twins = 0;
  for (let i = 0; i < X.length / 3; i++) { const k = P(i).map((v) => Math.round(v * 1e4)).join(','); if (seen.has(k)) twins++; seen.set(k, i); }
  ok(twins === 0, tag + 'no two nodes in one place (the copies share their seams)', twins);
  /* the three copies are alike: as many elements and beams of each kind */
  const per = {}; for (let e = 0; e < ne; e++) { const t = m.tags[m.etag[e]]; per[t] = (per[t] || 0) + 1; }
  m.lines.forEach((l) => { per[l.role] = (per[l.role] || 0) + 1; });
  const alike = Object.keys(per).filter((t) => /^(column|pontoon|strut)1\./.test(t)).every((t) => [2, 3].every((k) => per[t.replace('1.', k + '.')] === per[t]));
  ok(alike, tag + 'columns, pontoons and struts 2 and 3 have as many pieces as 1');
  /* and each piece of copy 1 has its image turned by -120 degrees in copy 2: the same nodes, kind, section, web and offset */
  const turn = (p) => [-0.5 * p[0] + Math.sqrt(3) / 2 * p[1], -Math.sqrt(3) / 2 * p[0] - 0.5 * p[1], p[2]], at = new Map(), cell = (p) => p.map((v) => Math.round(v * 1e4)).join(',');
  for (let i = 0; i < X.length / 3; i++) at.set(cell(P(i)), i);
  const img = (i) => { const j = at.get(cell(turn(P(i)))); return j === undefined ? -1 : j; }, els = new Map();
  for (let e = 0; e < ne; e++) els.set(Array.from(new Set(m.conn.slice(4 * e, 4 * e + 4))).sort((a, b) => a - b).join(','), m.tags[m.etag[e]]);
  let noImg = 0, noBeam = 0;
  for (let e = 0; e < ne; e++) {
    const t = m.tags[m.etag[e]]; if (!/^(column|pontoon)1\./.test(t)) continue;
    const n = Array.from(new Set(m.conn.slice(4 * e, 4 * e + 4))).map(img);
    if (n.some((j) => j < 0) || els.get(n.sort((a, b) => a - b).join(',')) !== t.replace('1.', '2.')) noImg++;
  }
  const beams = new Map(); m.lines.forEach((l) => { const k = key(l.a, l.b) + ':' + l.role; if (!beams.has(k)) beams.set(k, []); beams.get(k).push(l); });
  m.lines.forEach((l) => {
    if (!/^(column|pontoon|strut)1\./.test(l.role)) return;
    const a = img(l.a), b = img(l.b), u = turn(l.up), o = l.off && turn(l.off), cand = a < 0 || b < 0 ? [] : beams.get(key(a, b) + ':' + l.role.replace('1.', '2.')) || [];
    if (!cand.some((q) => len(sub(q.up, u)) < 1e-9 && !!q.off === !!o && (!o || len(sub(q.off, o)) < 1e-9) && q.sec.name === l.sec.name && Math.abs(q.sec.A - l.sec.A) < 1e-15)) noBeam++;
  });
  ok(noImg === 0, tag + 'every plate element of column 1 and pontoon 1 has its turned image in column 2 and pontoon 2', noImg);
  ok(noBeam === 0, tag + 'every beam of copy 1 has its turned image in copy 2, its web and offset turned with it', noBeam);
  /* ---------- 3. the stiffeners lie on the plates' sides, set off along their webs ---------- */
  const offEdge = m.lines.filter((l) => !/strut/.test(l.role) && !ec.has(key(l.a, l.b))).length;
  ok(offEdge === 0, tag + 'every stiffener and face plate lies on a side of the plates', offEdge);
  const model = { kind: 'shell', X: X, conn: m.conn, emat: m.emat, mat: m.mat, lines: m.lines.slice() };
  ok(m.lines.every((l) => !F.lineFault(model, l)), tag + 'every beam is sound (its offset along its web)');
  ok(m.lines.filter((l) => /stiff/.test(l.role)).every((l) => Math.abs(len(l.off) - (/column|center/.test(l.role) && !/pontoon/.test(l.role) || /bhd/.test(l.role) ? 0.016 : 0.014) - I.PROPS.stiff_T.yc) < 1e-12),
    tag + 'stiffeners sit half their plate plus their centroid off it (0.2146 m on 32 mm, 0.2126 m on 28 mm)');
  const skew = m.lines.filter((l) => { if (!l.off) return false; const d = sub(P(l.b), P(l.a)); return Math.abs(d[0] * l.off[0] + d[1] * l.off[1] + d[2] * l.off[2]) > 1e-9 * len(d) * len(l.off); }).length;
  ok(skew === 0, tag + 'every offset stands square to its beam', skew);
  /* ---------- 4. the steel ---------- */
  m.lines.forEach((l) => { steel[l.role] = (steel[l.role] || 0) + len(sub(P(l.b), P(l.a))) * l.sec.A * l.rho; });
  let tot = 0, want = 0, worstG = 0, worstK = '';
  Object.keys(steel).forEach((t) => {
    const g = t.replace(/^(column|pontoon|strut)\d\./, '$1.'), e = exact[g].kg / copies[g.split('.')[0]], d = steel[t] / e - 1;
    tot += steel[t]; want += e; if (Math.abs(d) > Math.abs(worstG)) { worstG = d; worstK = t; }
    ok(Math.abs(d) < (/stiff|face|brace/.test(t) ? 0.02 : 0.025), tag + 'steel of ' + t + ' as drawn, within 2 to 2.5 % (round walls are faceted)', (d * 100).toFixed(2) + ' %');
  });
  ok(Math.abs(tot / want - 1) < 1e-9, tag + 'steel of the whole floater is the drawing\'s, to the gram', ((tot / want - 1) * 100).toFixed(6) + ' %');
  ok(m.mat.every((q) => q.rho0 === I.STEEL.rho && Math.abs(q.rho / q.rho0 - 1) < 0.0075) && m.lines.every((l) => Math.abs(l.rho / I.STEEL.rho - 1) < 0.0075),
    tag + 'densities stay within 0.75 % of steel\'s, which each keeps as rho0', m.mat.map((q) => q.rho.toFixed(1)).join(' / '));
  ok(Math.abs(want - I.steel(I.build().features).total) < 1, tag + 'every group of the drawing is in the mesh');
  /* ---------- 5. mass, centre of gravity and inertia against floatFEM's mesh ---------- */
  const mp = massProps(m), dI = mp.I.map((v, i) => v / REF.I[i] - 1);
  ok(Math.abs(mp.cg[0]) < 1e-6 && Math.abs(mp.cg[1]) < 1e-6 && Math.abs(mp.cg[2] - REF.cgz) < 0.01, tag + 'centre of gravity on the axis, within 1 cm of floatFEM\'s z -9.042', mp.cg[2].toFixed(4));
  ok(dI.every((d) => Math.abs(d) < 0.005), tag + 'inertia about the centre of gravity within 0.5 % of floatFEM\'s', dI.map((d) => (d * 100).toFixed(2) + ' %').join(' '));
  if (lv === 2) {   // before the densities are raised, Fine's straight-sided plates carry what floatFEM's do
    const raw = massProps(m, () => I.STEEL.rho);
    ok(Math.abs(raw.t / REF.t - 1) < 1e-4 && Math.abs(raw.cg[2] - REF.cgz) < 0.002 && raw.I.every((v, i) => Math.abs(v / REF.I[i] - 1) < 5e-4),
      tag + 'at steel\'s own density, mass, centre of gravity and inertia are floatFEM\'s mesh\'s', raw.t.toFixed(2) + ' t, z ' + raw.cg[2].toFixed(4) + ', ' + raw.I.map((v) => (v / 1e9).toFixed(4)).join(' '));
  }
  /* ---------- 6. the struts' ends and the fairleads ---------- */
  ok(m.ties.length === 6 && m.ties.every((q) => q.nodes.length === 4 && q.nodes.every((n) => len(sub(P(n), P(q.centre))) < 1)), tag + 'each end of the three struts is tied to its four neighbours on the wall, as in floatFEM', m.ties.map((q) => q.nodes.length).join('/'));
  [1, 2, 3].forEach((k) => {
    const brace = m.lines.filter((l) => l.role === 'strut' + k + '.brace'), ends = m.points['strut' + k].map(P);
    ok(brace.length >= 10 && Math.abs(brace.reduce((s, l) => s + len(sub(P(l.b), P(l.a))), 0) - 40.5) < 1e-9, tag + 'strut ' + k + ' runs 40.5 m in ten pieces or more', brace.length);
    ok(Math.abs(Math.hypot(ends[0][0], ends[0][1]) - 5) < 1e-9 && Math.abs(Math.hypot(ends[1][0], ends[1][1]) - 45.5) < 1e-9 && ends.every((q) => Math.abs(q[2] - 14.545) < 1e-9), tag + 'strut ' + k + ' runs from the centre wall to its column at z 14.545');
    const fl = m.points['fairlead' + k], ang = [180, 60, 300][k - 1] * Math.PI / 180, ns = fl.nodes.map(P);
    ok(Math.abs(fl.p[0] - 58 * Math.cos(ang)) < 1e-9 && Math.abs(fl.p[1] - 58 * Math.sin(ang)) < 1e-9 && fl.p[2] === -14, tag + 'fairlead ' + k + ' at r 58, z -14, ' + [180, 60, 300][k - 1] + ' degrees');
    const wsum = fl.w.reduce((a, b) => a + b, 0), zc = ns.reduce((a, q, i) => a + q[2] * fl.w[i], 0);
    ok(Math.abs(wsum - 1) < 1e-12 && Math.abs(zc + 14) < 1e-9 && ns.every((q) => Math.hypot(q[0] - fl.p[0], q[1] - fl.p[1]) < 1e-9), tag + 'fairlead ' + k + ' shared by the wall nodes above and below it, its total and height kept');
  });
  /* ---------- 7. one piece: six rigid modes, then it bends ---------- */
  const used = new Set(m.conn); m.lines.forEach((l) => { used.add(l.a); used.add(l.b); });
  ok(used.size === X.length / 3, tag + 'every node belongs to an element or a beam');
  if (lv === 2) ok(6 * used.size <= FLOATFEM, tag + 'no more unknowns than floatFEM\'s 0.8 m mesh (' + FLOATFEM + ')', 6 * used.size);
  if (lv === 1) ok(6 * used.size <= PHONE, tag + 'small enough for a phone (' + PHONE + ' unknowns)', 6 * used.size);
  if (lv < 2 || process.env.FINE) {
    m.ties.forEach((q) => F.joint(model, q.centre, q.nodes));
    const md = F.modes(model, new Uint8Array(model.X.length * 2), 8);
    ok(md.ok && md.modes.slice(0, 6).every((q) => q.f < 1e-3) && md.modes[6].f > 1, tag + 'free in the air it has six rigid modes, then bends', md.ok ? md.modes.map((q) => q.f.toFixed(3)).join(' ') : md.error);
    /* the first pair (the columns swaying on the pontoons) against floatFEM's 1.461 Hz: coarser meshes are a little stiffer */
    const lim = [0.06, 0.03, 0.02][lv], d1 = md.ok ? [md.modes[6].f, md.modes[7].f].map((f) => f / REF.f1 - 1) : [1, 1];
    ok(d1.every((d) => Math.abs(d) < lim) && md.ok && Math.abs(md.modes[6].f / md.modes[7].f - 1) < 1e-3, tag + 'first frequency pair within ' + lim * 100 + ' % of floatFEM\'s 1.461 Hz', d1.map((d) => (d * 100).toFixed(2) + ' %').join(' '));
  }
  console.log('  ' + tag + ne + ' plate elements (' + tri + ' of three corners), ' + m.lines.length + ' beams, ' + used.size + ' nodes, ' + 6 * used.size + ' unknowns; steel ' + ((tot / want - 1) * 100).toFixed(2) + ' % (' + worstK + ' ' + (worstG * 100).toFixed(2) + ' %)');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
