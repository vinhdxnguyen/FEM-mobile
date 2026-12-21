// Checks the inside of the 3D Floater as features (inside3s.js) against the structure's drawing sheets: the counts of every family
// and role, the stiffener angles of sheets 3 and 4, and the steel by family and role of sheet 8. Given the path of the design's
// structure_spec.json (argument or FLOATIN_SPEC), it also checks every one of the 853 features against it: geometry, size,
// thickness or section, web direction and offset.
'use strict';
const fs = require('fs'), path = require('path');
const I = require('../src/inside3s.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }

const B = I.build(), F = B.features;

// ---------- 1. counts ----------
const count = {}; F.forEach((f) => { const k = f.member + ' ' + f.role; count[k] = (count[k] || 0) + 1; });
ok(F.length === 853, '853 features', F.length);
ok(F.filter((f) => f.dim === 2).length === 88 && F.filter((f) => f.dim === 1).length === 756 && F.filter((f) => f.dim === 0).length === 9, '88 plates, 756 lines, 9 points');
const per = {
  pontoon: { shell_top: 1, shell_bottom: 1, 'shell_side+': 1, 'shell_side-': 1, web: 9, bulkhead: 1, column_web: 4, face_plate: 46, bhd_stiff: 15, long_stiff_top: 15, long_stiff_bottom: 15, 'long_stiff_side+': 8, 'long_stiff_side-': 8 },
  column: { shell: 1, keel: 1, top: 1, flat: 2, ring: 3, face_plate: 3, vert_stiff: 48, keel_stiff: 15, top_stiff: 15, flat_stiff: 30 },
  strut: { brace: 1, brace_end_a: 1, brace_end_b: 1 }, fairlead: { fairlead: 1 }
};
[1, 2, 3].forEach((n) => Object.keys(per).forEach((fam) => Object.keys(per[fam]).forEach((r) => ok(count[fam + n + ' ' + r] === per[fam][r], fam + n + ' ' + r + ' count', count[fam + n + ' ' + r]))));
const cc = { shell: 1, keel: 1, top: 1, flat: 1, ring: 6, face_plate: 6, vert_stiff: 36, keel_stiff: 19, top_stiff: 19, flat_stiff: 19 };
Object.keys(cc).forEach((r) => ok(count['center_column ' + r] === cc[r], 'center_column ' + r + ' count', count['center_column ' + r]));

// ---------- 2. the stiffener angles: sheets 3 and 4 (printed to 0.001 deg) ----------
const SHEET3 = [0, 7.181, 14.478, 22.024, 30, 38.682, 48.59, 54.818, 61.045, 65.738, 73.825, 81.913, 90, 97.239, 104.478, 111.716, 118.955, 125.182, 131.41, 141.318, 150, 157.976, 165.522, 172.819,
  180, 187.181, 194.478, 202.024, 210, 218.682, 228.59, 234.818, 241.045, 248.284, 255.522, 262.761, 270, 278.087, 286.175, 294.262, 298.955, 305.182, 311.41, 321.318, 330, 337.976, 345.522, 352.819];
const SHEET4 = [0, 8.625, 21.318, 32.047, 41.79, 51.011, 60, 68.989, 78.21, 87.953, 98.682, 111.375, 120, 128.625, 141.318, 152.047, 161.79, 171.011, 180, 188.989, 198.21, 207.953, 218.682, 231.375,
  240, 248.625, 261.318, 272.047, 281.79, 291.011, 300, 308.989, 318.21, 327.953, 338.682, 351.375];
const SPOKES = [0, 21.318, 41.79, 60, 78.21, 98.682, 120, 141.318, 161.79, 180, 198.21, 218.682, 240, 261.318, 281.79, 300, 318.21, 338.682];
function sameAngles(got, want, name) {
  let worst = 0; if (got.length === want.length) got.forEach((a, i) => { worst = Math.max(worst, Math.abs(a - want[i])); });
  ok(got.length === want.length && worst <= 0.0005 + 1e-9, name, got.length + ' angles, worst ' + worst.toFixed(6) + ' deg');
}
sameAngles(I.outerAngles(), SHEET3, 'outer column: the 48 vertical stiffener angles of sheet 3');
sameAngles(I.centreAngles(), SHEET4, 'centre column: the 36 vertical stiffener angles of sheet 4');
sameAngles(B.info.centre.spokes, SPOKES, 'centre column: the 18 spoke angles of sheet 4');
const ST = [8.682, 12.364, 16.045, 19.727, 23.409, 27.091, 30.773, 34.455, 38.136, 41.818];
ok(I.stations().every((s, i) => Math.abs(s - ST[i]) <= 0.0005), 'pontoon stations of sheet 5');
const pp = I.partials();
ok(Math.abs(pp.open.s - 45.5) < 1e-12 && Math.abs(pp.plate.s - 49.182) <= 0.0005 && Math.abs(pp.plate.u - 5.698) <= 0.0005 && pp.open.u === 3.125, 'partial frames of sheet 6');
const LT = [[3.157, 48.724], [2.706, 47.616], [3.121, 46.871], [3.903, 46.337], [4.417, 45.956], [4.75, 45.698], [4.939, 45.549], [5, 45.5]];
ok(I.longU().every((u, j) => { const r = LT[j < 8 ? j : 14 - j]; return Math.abs(I.longFrom(u) - r[0]) <= 0.0005 && Math.abs(I.longTo(u) - r[1]) <= 0.0005; }), 'deck longitudinals: where they start and end (sheet 5)');
const P = I.PROPS;
ok(Math.abs(P.stiff_T.A - 0.0052) < 1e-12 && Math.abs(P.stiff_T.yc - 0.1986) < 5e-5 && Math.abs(P.stiff_T.Iz - 5.4687e-5) < 5e-10 && Math.abs(P.stiff_T.Iy - 1.3765e-6) < 5e-11 && Math.abs(P.stiff_T.J - 3.0933e-7) < 5e-12, 'stiff_T section values of sheet 7');
ok(Math.abs(P.face_plate.J - 7.664e-7) < 5e-12 && Math.abs(P.strut_pipe.A - 0.05592) < 5e-7 && Math.abs(P.strut_pipe.Iz - 5.5396e-3) < 5e-8, 'face_plate and strut_pipe section values of sheet 7');

// ---------- 3. steel by family and role: sheet 8 ----------
const SHEET8 = {
  'center_column.face_plate': [6, 150.80, 7.103], 'center_column.flat_stiff': [19, 60.71, 2.478], 'center_column.keel_stiff': [19, 60.71, 2.478], 'center_column.top_stiff': [19, 60.71, 2.478],
  'center_column.vert_stiff': [36, 1260.00, 51.433], 'center_column.flat': [1, 78.54, 19.729], 'center_column.keel': [1, 78.54, 19.729], 'center_column.ring': [6, 169.65, 26.634],
  'center_column.shell': [1, 1099.56, 276.209], 'center_column.top': [1, 78.54, 19.729], 'column.face_plate': [9, 296.88, 13.983], 'column.flat_stiff': [90, 926.95, 37.838],
  'column.keel_stiff': [45, 463.47, 18.919], 'column.top_stiff': [45, 463.47, 18.919], 'column.vert_stiff': [144, 5040.00, 205.733], 'column.flat': [6, 736.31, 184.961],
  'column.keel': [3, 368.16, 92.481], 'column.ring': [9, 325.15, 51.049], 'column.shell': [3, 4123.34, 1035.783], 'column.top': [3, 368.16, 92.481],
  'pontoon.bhd_stiff': [45, 315.00, 12.858], 'pontoon.face_plate': [138, 904.50, 42.602], 'pontoon.long_stiff_bottom': [45, 1920.06, 78.377], 'pontoon.long_stiff_side+': [24, 1155.40, 47.163],
  'pontoon.long_stiff_side-': [24, 1155.40, 47.163], 'pontoon.long_stiff_top': [45, 1920.06, 78.377], 'pontoon.bulkhead': [3, 262.50, 65.940], 'pontoon.column_web': [12, 90.68, 14.238],
  'pontoon.shell_bottom': [3, 1610.35, 353.955], 'pontoon.shell_side+': [3, 1010.97, 222.212], 'pontoon.shell_side-': [3, 1010.97, 222.212], 'pontoon.shell_top': [3, 1610.35, 353.955],
  'pontoon.web': [27, 945.00, 148.365], 'strut.brace': [3, 121.50, 53.335]
};
const S = I.steel(F);
ok(Object.keys(S.groups).length === Object.keys(SHEET8).length, 'the 34 families and roles of sheet 8', Object.keys(S.groups).length);
Object.keys(SHEET8).forEach((k) => {
  const g = S.groups[k], w = SHEET8[k];
  ok(g && g.n === w[0] && Math.abs(g.measure - w[1]) <= 0.005 + 1e-9 && Math.abs(g.kg / 1000 - w[2]) <= 0.0005 + 1e-9, 'sheet 8: ' + k, g ? g.n + ' ' + g.measure.toFixed(3) + ' ' + (g.kg / 1000).toFixed(4) : 'missing');
});
ok(Math.abs(S.plates / 1000 - 3199.662) <= 0.0005 && Math.abs(S.beams / 1000 - 721.238) <= 0.0005 && Math.abs(S.total / 1000 - 3920.899) <= 0.0005, 'sheet 8: plates 3,199.662 t, lines 721.238 t, total 3,920.899 t',
  (S.plates / 1000).toFixed(4) + ' ' + (S.beams / 1000).toFixed(4) + ' ' + (S.total / 1000).toFixed(4));

// ---------- 4. feature by feature against structure_spec.json ----------
const specPath = process.argv[2] || process.env.FLOATIN_SPEC;
const worst = {};
if (specPath && fs.existsSync(specPath)) {
  const spec = JSON.parse(fs.readFileSync(path.resolve(specPath), 'utf8'));
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const keyOf = (f) => f.member + ' ' + f.role;
  const anchor = (f) => f.centroid || f.geometry.xyz;
  function note(role, what, v) { const k = role + ' ' + what; worst[k] = Math.max(worst[k] || 0, v); }
  function ends(g) { return g.type === 'line' ? [g.p0, g.p1] : null; }
  function verts(g) { const v = []; (g.loops || []).forEach((L) => L.forEach((q) => { if (q.type !== 'circle') v.push(q.p0 || q.start, q.p1 || q.end); })); return v; }
  function rounds(g) { const v = []; (g.loops || []).forEach((L) => L.forEach((q) => { if (q.type === 'circle') v.push([q.center[0], q.center[1], q.center[2] + 1e3 * q.radius]); })); return v; }
  function onOutline(p, h) {
    let m = Infinity;
    h.loops.forEach((L) => L.forEach((q) => {
      if (q.type === 'line') { const d = [q.p1[0] - q.p0[0], q.p1[1] - q.p0[1], q.p1[2] - q.p0[2]], L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        let t = ((p[0] - q.p0[0]) * d[0] + (p[1] - q.p0[1]) * d[1] + (p[2] - q.p0[2]) * d[2]) / L2; t = Math.max(0, Math.min(1, t));
        m = Math.min(m, d3(p, [q.p0[0] + t * d[0], q.p0[1] + t * d[1], q.p0[2] + t * d[2]])); }
      else m = Math.min(m, Math.abs(d3(p, q.center) - q.radius));
    }));
    return m;
  }
  function setDist(a, b) { let w = 0; a.forEach((p) => { let m = Infinity; b.forEach((q) => { m = Math.min(m, d3(p, q)); }); w = Math.max(w, m); }); return w; }
  const byKey = {}; F.forEach((f) => { (byKey[keyOf(f)] = byKey[keyOf(f)] || []).push(f); });
  const theirs = {}; spec.features.forEach((f) => { (theirs[keyOf(f)] = theirs[keyOf(f)] || []).push(f); });
  ok(spec.features.length === F.length, 'as many features as the spec', spec.features.length + ' ' + F.length);
  Object.keys(theirs).forEach((k) => {
    const mine = (byKey[k] || []).slice(), want = theirs[k];
    ok(mine.length === want.length, k + ': count as in the spec', mine.length + ' ' + want.length);
    want.forEach((t) => {
      /* the nearest of mine with the same member and role; lines and points by their ends, the others by the centroid */
      let best = -1, bd = Infinity;
      mine.forEach((f, i) => {
        const e1 = ends(f.geometry), e2 = ends(t.geometry);
        const dd = e1 && e2 ? Math.min(d3(e1[0], e2[0]) + d3(e1[1], e2[1]), d3(e1[0], e2[1]) + d3(e1[1], e2[0])) : d3(anchor(f), anchor(t));
        if (dd < bd) { bd = dd; best = i; }
      });
      if (best < 0) { ok(false, k + ': nothing to match'); return; }
      const f = mine.splice(best, 1)[0], role = (t.member.replace(/\d$/, '')) + '.' + t.role;
      if (t.dim === 0) { note(role, 'point', d3(f.geometry.xyz, t.geometry.xyz)); return; }
      note(role, 'centroid', d3(f.centroid, t.centroid));
      note(role, 'size (rel)', Math.abs(f.measure - t.measure) / t.measure);
      ok(f.thickness === t.thickness && f.section === t.section && Math.abs((f.attach_t || 0) - (t.attach_t || 0)) < 1e-12, k + ': thickness, section and the plate it stands on', JSON.stringify([f.thickness, f.section, f.attach_t, t.thickness, t.section, t.attach_t]));
      ok(f.geometry.type === t.geometry.type, k + ': kind of geometry', f.geometry.type + ' ' + t.geometry.type);
      if (t.dim === 1) {
        note(role, 'offset', Math.abs(f.offset - t.offset));
        if (t.web_dir) note(role, 'web direction', d3(f.web_dir, t.web_dir));
        ok((f.orient && f.orient.type) === (t.orient && t.orient.type), k + ': kind of web direction', JSON.stringify([f.orient, t.orient]));
        if (t.orient && t.orient.type === 'radial_in') note(role, 'web centre', Math.hypot(f.orient.center[0] - t.orient.center[0], f.orient.center[1] - t.orient.center[1]));
        if (t.orient && t.orient.type === 'vector') note(role, 'web direction', d3(f.orient.v, t.orient.v));
      }
      const g = f.geometry, h = t.geometry;
      if (h.type === 'line') note(role, 'line ends', bd);
      if (h.type === 'circle') { note(role, 'circle centre', d3(g.center, h.center)); note(role, 'radius', Math.abs(g.radius - h.radius)); }
      if (h.type === 'cylinder') { note(role, 'cylinder base', d3(g.base_center, h.base_center)); note(role, 'radius', Math.abs(g.radius - h.radius) + Math.abs(g.height - h.height)); note(role, 'seam', d3(g.seam, h.seam)); }
      if (h.type === 'plane') {
        /* every corner of the spec is one of mine, and every corner of mine lies on the spec's outline (the spec may join two arcs into one) */
        const a = verts(g), b = verts(h);
        note(role, 'outline corners', Math.max(setDist(b, a), a.reduce((w, p) => Math.max(w, onOutline(p, h)), 0)));
        const ra = rounds(g), rb = rounds(h);
        ok(ra.length === rb.length, k + ': circles in the outline as in the spec');
        if (ra.length) note(role, 'outline circles', Math.max(setDist(ra, rb), setDist(rb, ra)));
        ok(g.loops.length === h.loops.length, k + ': loops (holes) as in the spec');
      }
    });
  });
  /* tolerances: lengths to 1e-6 m (the spec carries floatFEM's round-off), sizes to 1e-9 of themselves, directions to 1e-9 */
  Object.keys(worst).sort().forEach((k) => {
    const lim = /rel/.test(k) ? 1e-9 : /direction/.test(k) ? 1e-9 : 1e-6;
    ok(worst[k] <= lim, 'against the spec, ' + k, worst[k].toExponential(2) + ' > ' + lim);
  });
  const all = Object.keys(worst).reduce((m, k) => (/rel/.test(k) ? m : Math.max(m, worst[k])), 0), rel = Object.keys(worst).reduce((m, k) => (/rel/.test(k) ? Math.max(m, worst[k]) : m), 0);
  console.log('against structure_spec.json: largest difference ' + all.toExponential(2) + ' m (or of a direction), largest size difference ' + rel.toExponential(2) + ' of the size');
  const g = spec.groups; let gw = 0; Object.keys(g).forEach((k) => { gw = Math.max(gw, Math.abs(S.groups[k].kg - g[k].mass_kg)); });
  ok(gw < 1e-3, 'steel of every family and role as in the spec, within a gram', gw.toExponential(2) + ' kg');
  ok(Math.abs(S.total - spec.steel_mass_cad_kg.total) < 1e-3, 'total steel as in the spec, within a gram', (S.total - spec.steel_mass_cad_kg.total).toExponential(2) + ' kg');
} else console.log('(no structure_spec.json given: the feature-by-feature check is left out)');

console.log('steel: plates ' + (S.plates / 1000).toFixed(3) + ' t, lines ' + (S.beams / 1000).toFixed(3) + ' t, total ' + (S.total / 1000).toFixed(3) + ' t');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
