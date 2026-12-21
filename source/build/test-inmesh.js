// Checks the mesh of the whole 3D Floater with its inside (inmesh3s.js) at its three sizes. Every element is well formed, the plates
// meet one another (the only open sides are the edges that carry face plates), every stiffener lies on a side of the plates, the
// three turned copies are alike, the steel is the drawing's, each strut's ends are tied to four wall nodes, the fairleads are where
// the drawing has them, Fine has no more unknowns than floatFEM's 0.8 m mesh, Normal fits a phone, and the whole moves as one piece
// in its six rigid modes.
'use strict';
const M = require('../src/inmesh3s.js'), I = require('../src/inside3s.js'), F = require('../src/core3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]);
const exact = I.steel(I.build().features).groups, copies = { center_column: 1, column: 3, pontoon: 3, strut: 3 };
const NAMES = ['Coarse', 'Normal', 'Fine'], FLOATFEM = 130884, PHONE = 50000;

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
    const t = m.tags[m.etag[e]]; steel[t] = (steel[t] || 0) + A * m.mat[m.emat[e]].t * I.STEEL.rho;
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
  ok(alike, tag + 'columns, pontoons and struts 2 and 3 are copies of 1');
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
  m.lines.forEach((l) => { steel[l.role] = (steel[l.role] || 0) + len(sub(P(l.b), P(l.a))) * l.sec.A * I.STEEL.rho; });
  let tot = 0, want = 0, worstG = 0, worstK = '';
  Object.keys(steel).forEach((t) => {
    const g = t.replace(/^(column|pontoon|strut)\d\./, '$1.'), e = exact[g].kg / copies[g.split('.')[0]], d = steel[t] / e - 1;
    tot += steel[t]; want += e; if (Math.abs(d) > Math.abs(worstG)) { worstG = d; worstK = t; }
    ok(Math.abs(d) < (/stiff|face|brace/.test(t) ? 0.02 : 0.025), tag + 'steel of ' + t + ' as drawn, within 2 to 2.5 % (round walls are faceted)', (d * 100).toFixed(2) + ' %');
  });
  ok(Math.abs(tot / want - 1) < 0.005, tag + 'steel of the whole floater within 0.5 % of the drawing', ((tot / want - 1) * 100).toFixed(3) + ' %');
  ok(Math.abs(want - I.steel(I.build().features).total) < 1, tag + 'every group of the drawing is in the mesh');
  /* ---------- 5. the struts' ends ---------- */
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
  /* ---------- 6. one piece: six rigid modes, then it bends ---------- */
  const used = new Set(m.conn); m.lines.forEach((l) => { used.add(l.a); used.add(l.b); });
  ok(used.size === X.length / 3, tag + 'every node belongs to an element or a beam');
  if (lv === 2) ok(6 * used.size <= FLOATFEM, tag + 'no more unknowns than floatFEM\'s 0.8 m mesh (' + FLOATFEM + ')', 6 * used.size);
  if (lv === 1) ok(6 * used.size <= PHONE, tag + 'small enough for a phone (' + PHONE + ' unknowns)', 6 * used.size);
  if (lv < 2) {
    m.ties.forEach((q) => F.joint(model, q.centre, q.nodes));
    const md = F.modes(model, new Uint8Array(model.X.length * 2), 8);
    ok(md.ok && md.modes.slice(0, 6).every((q) => q.f < 1e-3) && md.modes[6].f > 1, tag + 'free in the air it has six rigid modes, then bends', md.ok ? md.modes.map((q) => q.f.toFixed(3)).join(' ') : md.error);
  }
  console.log('  ' + tag + ne + ' plate elements (' + tri + ' of three corners), ' + m.lines.length + ' beams, ' + used.size + ' nodes, ' + 6 * used.size + ' unknowns; steel ' + ((tot / want - 1) * 100).toFixed(2) + ' % (' + worstK + ' ' + (worstG * 100).toFixed(2) + ' %)');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
