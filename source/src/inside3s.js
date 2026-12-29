/* The 3D Floater with its inside: the Standard internal structure that floatFEM generates for the VolturnUS-S semi-submersible
   (a generated design, not the published internals). Every plate, stiffener, face plate, strut and hard point is a feature with its
   exact geometry, built here from the rules and values of the structure's drawing sheets.
   Axes: origin on the tower axis at the still-water line, z up, x = surge, column 1 on -x. Units: m, kg. No DOM.
   FLOATIN is the drawing as it stands. FLOATIN.of({ n, hw, D }) is the same structure with other values: n T stiffeners side by side across
   a pontoon's deck (15; every other row of T stiffeners keeps the same spacing), hw their web's height (0.3 m), D the outer columns' diameter (12.5 m). */
var FLOATIN = (function () {
  'use strict';
  function make(set) {
  var PI = Math.PI, sqrt = Math.sqrt, abs = Math.abs, D2R = PI / 180;

  /* ---------- the values of the sheets ---------- */
  var STEEL = { name: 'AH36', E: 200e9, nu: 0.3, rho: 7850, yield: 355e6 };
  var HULL = {
    keel: -20, top: 15,
    R: 51.75,                       // the outer columns' axes, from the tower axis
    rc: 5.0, ro: 6.25,              // radii of the centre column and the outer columns (mid-surface of the wall)
    pb: 12.5, ph: 7.0, pz: -16.5,   // pontoon width, height and the level of its axis
    strutZ: 14.545,                 // the struts' axis
    fair: { r: 58.0, z: -14.0 },    // the fairleads (points only)
    ang: [180, 60, 300]             // columns 1, 2, 3; column k + 1 is column 1 turned about z by -120 k degrees
  };
  var THICK = {
    centre: { shell: 0.032, keel: 0.032, top: 0.032, flat: 0.032, ring: 0.020 },
    outer: { shell: 0.032, keel: 0.032, top: 0.032, flat: 0.032, ring: 0.020 },
    pontoon: { shell: 0.028, bulkhead: 0.032, web: 0.020, column_web: 0.020 }
  };
  var LEVELS = {
    centre: { flats: [-13.0], rings: [-15, -10, -5, 0, 5, 10] },
    outer: { flats: [-18.25, -13.0], rings: [-6, 1, 8] }
  };
  var DEEP = 1.0;           // depth of every ring frame, web frame and partial frame, from the wall in
  var GAP = 16 / (set.n + 1);   // the stiffeners' spacing over that of the drawing
  var SPACING = 0.8 * GAP;  // stiffener spacing that the gaps between fixed points are split by
  var MERGE = 0.04;         // fixed points closer than this (arc length) count as one
  var NLONG = set.n, NSIDE = Math.round(9 / GAP) - 1, NBAY = 11, BULKHEAD_K = 6;   // deck and side longitudinals; bays between the column walls; the bulkhead's station
  /* The bulkhead station: the structure asks for mid-span (s 25.250); stations 5 and 6 are equally far from it, and floatFEM's
     round-off chose 6. The partial frames beside the outer column: an open one at the end of the clear span, and a plate one bay further. */

  /* the sections of the lines; local y = the web direction (from the plate towards the free edge), z = lateral */
  var SECTIONS = {
    stiff_T: { type: 'T', hw: set.hw, tw: 0.012, bf: 0.100, tf: 0.016 },
    face_plate: { type: 'flat', b: 0.300, t: 0.020 },
    strut_pipe: { type: 'pipe', D: 0.910, t: 0.020 }
  };
  /* A, yc (centroid from the plate along y), Iz (bending in the web's plane), Iy (lateral), J, shear areas Asy, Asz, as on sheet 7 */
  function props(s) {
    if (s.type === 'T') {
      var aw = s.hw * s.tw, af = s.bf * s.tf, A = aw + af, yc = (aw * s.hw / 2 + af * (s.hw + s.tf / 2)) / A;
      var Iz = s.tw * s.hw * s.hw * s.hw / 12 + aw * (s.hw / 2 - yc) * (s.hw / 2 - yc) + s.bf * s.tf * s.tf * s.tf / 12 + af * (s.hw + s.tf / 2 - yc) * (s.hw + s.tf / 2 - yc);
      return { A: A, yc: yc, Iz: Iz, Iy: s.hw * s.tw * s.tw * s.tw / 12 + s.tf * s.bf * s.bf * s.bf / 12, J: (s.hw * s.tw * s.tw * s.tw + s.bf * s.tf * s.tf * s.tf) / 3, Asy: aw, Asz: af * 5 / 6 };
    }
    if (s.type === 'flat') {
      var r = s.t / s.b;
      return { A: s.b * s.t, yc: s.t / 2, Iz: s.b * s.t * s.t * s.t / 12, Iy: s.t * s.b * s.b * s.b / 12, J: s.b * s.t * s.t * s.t * (1 / 3 - 0.21 * r * (1 - r * r * r * r / 12)), Asy: s.b * s.t * 5 / 6, Asz: s.b * s.t * 5 / 6 };
    }
    var d = s.D - 2 * s.t, Ap = PI * (s.D * s.D - d * d) / 4, I = PI * (s.D * s.D * s.D * s.D - d * d * d * d) / 64;
    return { A: Ap, yc: 0, Iz: I, Iy: I, J: 2 * I, Asy: Ap / 2, Asz: Ap / 2 };
  }
  var PROPS = {}; Object.keys(SECTIONS).forEach(function (k) { PROPS[k] = props(SECTIONS[k]); });

  /* ---------- small geometry ---------- */
  function rotZ(p, deg) { var a = deg * D2R, c = Math.cos(a), s = Math.sin(a); return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]; }
  function ang360(x, y) { var a = Math.atan2(y, x) / D2R; return a < 0 ? a + 360 : a; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { return sqrt(dot(a, a)); }
  function unit(a) { var n = norm(a); return [a[0] / n, a[1] / n, a[2] / n]; }

  /* Angles round a wall: the fixed points first, those closer than MERGE of arc taken as one, then every gap split into
     n = round(gap / SPACING) equal parts. Angles in degrees, counter-clockwise from +x seen from above, from the seam on. */
  function placeAngles(R, fixed, seam) {
    var a = fixed.map(function (x) { return ((x - seam) % 360 + 360) % 360; }).sort(function (p, q) { return p - q; }), keep = [];
    a.forEach(function (x) { if (!keep.length || (x - keep[keep.length - 1]) * D2R * R >= MERGE) keep.push(x); });
    if (keep.length > 1 && (360 - keep[keep.length - 1] + keep[0]) * D2R * R < MERGE) keep.pop();
    var out = [];
    keep.forEach(function (x, i) {
      var y = i + 1 < keep.length ? keep[i + 1] : keep[0] + 360, n = Math.max(1, Math.round((y - x) * D2R * R / SPACING));
      for (var j = 0; j < n; j++) out.push(x + (y - x) * j / n);
    });
    return out.map(function (x) { return (x + seam) % 360; });
  }

  /* the offsets of the deck longitudinals across a pontoon (u), and of the side longitudinals up a side (v) */
  function longU() { var o = []; for (var j = 1; j <= NLONG; j++) o.push(-HULL.pb / 2 + j * HULL.pb / (NLONG + 1)); return o; }
  function sideV() { var o = []; for (var m = 1; m <= NSIDE; m++) o.push(-HULL.ph / 2 + m * HULL.ph / (NSIDE + 1)); return o; }
  /* the stations along a pontoon: s from the tower axis; the bays split the clear span between the column walls */
  function stations() { var s0 = HULL.rc, s1 = HULL.R - HULL.ro, o = []; for (var k = 1; k < NBAY; k++) o.push(s0 + k * (s1 - s0) / NBAY); return o; }
  /* where the hub seams cut the decks: the bisector between two pontoons, u = s tan 60 */
  var T60 = Math.tan(PI / 3);
  function hubCorner() { return HULL.pb / 2 / T60; }   // s of the hub corner, where the side walls start
  /* where a deck longitudinal at u starts (centre column wall or hub seam) and ends (outer column wall) */
  function longFrom(u) { var a = abs(u); return a < HULL.rc * Math.sin(PI / 3) ? sqrt(HULL.rc * HULL.rc - u * u) : a / T60; }
  function longTo(u) { return HULL.R - sqrt(HULL.ro * HULL.ro - u * u); }
  /* the partial frames beside the outer column */
  function partials() {
    var st = stations(), bay = st[1] - st[0], sOpen = HULL.R - HULL.ro, sPlate = sOpen + bay, dx = HULL.R - sPlate;
    return { open: { s: sOpen, u: HULL.pb / 4 }, plate: { s: sPlate, u: sqrt(HULL.ro * HULL.ro - dx * dx) } };
  }

  /* ---------- the features ---------- */
  function feature(dim, member, role, geometry, o) {
    var f = { dim: dim, member: member, role: role, thickness: null, section: null, attach_t: 0, orient: {}, geometry: geometry };
    if (o) for (var k in o) f[k] = o[k];
    if (dim === 1) f.offset = f.attach_t / 2 + PROPS[f.section].yc;
    return f;
  }
  function plate(member, role, t, loops) { return feature(2, member, role, { type: 'plane', loops: loops }, { thickness: t }); }
  function line(member, role, sec, p0, p1, web, attach, orient) {
    return feature(1, member, role, { type: 'line', p0: p0, p1: p1 }, { section: sec, attach_t: attach || 0, orient: orient || { type: 'vector', v: web }, web_dir: web });
  }
  function circle(c, r, start) { return { type: 'circle', center: c, radius: r, normal: [0, 0, 1], start: start }; }
  function circleLine(member, role, sec, c, r, start, attach, orient) { return feature(1, member, role, circle(c, r, start), { section: sec, attach_t: attach || 0, orient: orient }); }
  function seg(p0, p1) { return { type: 'line', p0: p0, p1: p1 }; }
  function arc(c, r, a0, a1, z) {   // from angle a0 to a1 (degrees, counter-clockwise when a1 > a0) about centre c
    var am = (a0 + a1) / 2, P = function (a) { return [c[0] + r * Math.cos(a * D2R), c[1] + r * Math.sin(a * D2R), z]; };
    return { type: 'arc', start: P(a0), mid: P(am), end: P(a1), center: [c[0], c[1], z], radius: r };
  }
  function poly(pts) { var L = []; for (var i = 0; i < pts.length; i++) L.push(seg(pts[i], pts[(i + 1) % pts.length])); return L; }

  /* The angles of the vertical stiffeners: of column 1 (about its own axis) and of the centre column. */
  function outerAngles() {
    var R = HULL.ro, fixed = [0, 180], pp = partials();   // the seam (and the strut's end), the fairlead
    longU().forEach(function (u) { var a = Math.asin(u / R) / D2R; fixed.push(a, 180 - a); });   // the ends of the chords on the discs
    fixed.push(90, 270);                                                                           // where the pontoon's sides touch the wall
    var dx = HULL.R - pp.plate.s, ap = Math.atan2(pp.plate.u, dx) / D2R; fixed.push(ap, -ap);       // the plate partial frames
    return placeAngles(R, fixed, 0).sort(function (a, b) { return a - b; });
  }
  function centreAngles() {
    var R = HULL.rc, fixed = [180, 0, 120, 240, 60, 300];   // the seam; the hub seams; the struts
    HULL.ang.forEach(function (ph) {
      longU().forEach(function (u) { if (abs(u) < R * Math.sin(PI / 3)) fixed.push(ph + Math.asin(u / R) / D2R); });
    });
    return placeAngles(R, fixed, 180).sort(function (a, b) { return a - b; });
  }

  function centreColumn(out) {
    var m = 'center_column', R = HULL.rc, T = THICK.centre, c = [0, 0], th = centreAngles(), H = HULL.top - HULL.keel;
    var seamAt = function (r, z) { return [-r, 0, z]; };
    out.push(feature(2, m, 'shell', { type: 'cylinder', base_center: [0, 0, HULL.keel], radius: R, height: H, seam: seamAt(R, HULL.keel), axis: [0, 0, 1] }, { thickness: T.shell }));
    var discs = [['keel', HULL.keel, 1], ['top', HULL.top, -1]].concat(LEVELS.centre.flats.map(function (z) { return ['flat', z, 1]; }));
    discs.forEach(function (d) { out.push(plate(m, d[0], T[d[0]], [[circle([0, 0, d[1]], R, seamAt(R, d[1]))]])); });
    LEVELS.centre.rings.forEach(function (z) {
      out.push(plate(m, 'ring', T.ring, [[circle([0, 0, z], R, seamAt(R, z))], [circle([0, 0, z], R - DEEP, seamAt(R - DEEP, z))]]));
      out.push(circleLine(m, 'face_plate', 'face_plate', [0, 0, z], R - DEEP, seamAt(R - DEEP, z), 0, { type: 'radial_in', center: c }));
    });
    th.forEach(function (a) {
      var e = [Math.cos(a * D2R), Math.sin(a * D2R), 0];
      out.push(line(m, 'vert_stiff', 'stiff_T', [R * e[0], R * e[1], HULL.keel], [R * e[0], R * e[1], HULL.top], [-e[0], -e[1], 0], T.shell, { type: 'radial_in', center: c }));
    });
    /* the spokes: every second vertical angle, from half the radius to the wall; and a ring stiffener at half the radius */
    var spokes = th.filter(function (a, i) { return i % 2 === 0; }), ri = R / 2;
    discs.forEach(function (d) {
      var role = d[0] + '_stiff', web = [0, 0, d[2]];
      spokes.forEach(function (a) { var e = [Math.cos(a * D2R), Math.sin(a * D2R)]; out.push(line(m, role, 'stiff_T', [ri * e[0], ri * e[1], d[1]], [R * e[0], R * e[1], d[1]], web, T[d[0]])); });
      out.push(circleLine(m, role, 'stiff_T', [0, 0, d[1]], ri, [ri, 0, d[1]], T[d[0]], { type: 'vector', v: web }));
    });
    return { angles: th, spokes: spokes };
  }

  /* column 1, about its own axis at (-R, 0) */
  function outerColumn(out) {
    var m = 'column1', R = HULL.ro, T = THICK.outer, cx = -HULL.R, c = [cx, 0], th = outerAngles(), H = HULL.top - HULL.keel;
    var seamAt = function (r, z) { return [cx + r, 0, z]; };
    out.push(feature(2, m, 'shell', { type: 'cylinder', base_center: [cx, 0, HULL.keel], radius: R, height: H, seam: seamAt(R, HULL.keel), axis: [0, 0, 1] }, { thickness: T.shell }));
    var discs = [['keel', HULL.keel, 1], ['top', HULL.top, -1]].concat(LEVELS.outer.flats.map(function (z) { return ['flat', z, 1]; }));
    discs.forEach(function (d) { out.push(plate(m, d[0], T[d[0]], [[circle([cx, 0, d[1]], R, seamAt(R, d[1]))]])); });
    LEVELS.outer.rings.forEach(function (z) {
      out.push(plate(m, 'ring', T.ring, [[circle([cx, 0, z], R, seamAt(R, z))], [circle([cx, 0, z], R - DEEP, seamAt(R - DEEP, z))]]));
      out.push(circleLine(m, 'face_plate', 'face_plate', [cx, 0, z], R - DEEP, seamAt(R - DEEP, z), 0, { type: 'radial_in', center: c }));
    });
    th.forEach(function (a) {
      var e = [Math.cos(a * D2R), Math.sin(a * D2R), 0];
      out.push(line(m, 'vert_stiff', 'stiff_T', [cx + R * e[0], R * e[1], HULL.keel], [cx + R * e[0], R * e[1], HULL.top], [-e[0], -e[1], 0], T.shell, { type: 'radial_in', center: c }));
    });
    /* chords on the discs: parallel to pontoon 1's axis (180 deg), at the deck longitudinals' offsets, measured along 270 deg */
    discs.forEach(function (d) {
      var role = d[0] + '_stiff', web = [0, 0, d[2]];
      longU().forEach(function (o) {
        var h = sqrt(R * R - o * o);
        out.push(line(m, role, 'stiff_T', [cx + h, -o, d[1]], [cx - h, -o, d[1]], web, T[d[0]]));
      });
    });
    return { angles: th };
  }

  /* pontoon 1, in its own axes: s from the tower axis along (-1, 0, 0), u along (0, -1, 0), v up from the pontoon's axis */
  function pontoon(out) {
    var m = 'pontoon1', T = THICK.pontoon, w = HULL.pb / 2, h = HULL.ph / 2, d = DEEP;
    var P = function (s, u, v) { return [-s, -u, HULL.pz + v]; }, S = [-1, 0, 0], U = [0, -1, 0], V = [0, 0, 1];
    var sc = hubCorner(), sA = HULL.rc / 2, uA = HULL.rc * Math.sin(PI / 3), sT = HULL.R, st = stations(), pp = partials();
    /* the decks: a hub seam from the centre column's wall to the hub corner, a side to where it touches the outer column, the
       column's half circle facing the tower (two arcs), the other side, the other hub seam, and the centre column's arc */
    function deck(v) {
      var z = HULL.pz + v, oc = [-HULL.R, 0];
      return [arc([0, 0], HULL.rc, 120, 240, z), seg(P(sA, uA, v), P(sc, w, v)), seg(P(sc, w, v), P(sT, w, v)),
        arc(oc, HULL.ro, -90, 0, z), arc(oc, HULL.ro, 0, 90, z), seg(P(sT, -w, v), P(sc, -w, v)), seg(P(sc, -w, v), P(sA, -uA, v))];
    }
    out.push(plate(m, 'shell_top', T.shell, [deck(h)]));
    out.push(plate(m, 'shell_bottom', T.shell, [deck(-h)]));
    [['shell_side+', w], ['shell_side-', -w]].forEach(function (q) { out.push(plate(m, q[0], T.shell, [poly([P(sc, q[1], -h), P(sT, q[1], -h), P(sT, q[1], h), P(sc, q[1], h)])])); });
    st.forEach(function (s, k) {
      var outer = poly([P(s, w, -h), P(s, -w, -h), P(s, -w, h), P(s, w, h)]);
      if (k + 1 === BULKHEAD_K) {
        out.push(plate(m, 'bulkhead', T.bulkhead, [outer]));
        longU().forEach(function (u) { out.push(line(m, 'bhd_stiff', 'stiff_T', P(s, u, -h), P(s, u, h), S, T.bulkhead)); });
        return;
      }
      var a = w - d, b = h - d;
      out.push(plate(m, 'web', T.web, [outer, poly([P(s, a, -b), P(s, -a, -b), P(s, -a, b), P(s, a, b)])]));
      /* face plates round the opening, their webs into it: the outward normal of the web plate at that edge */
      out.push(line(m, 'face_plate', 'face_plate', P(s, -a, -b), P(s, a, -b), V));
      out.push(line(m, 'face_plate', 'face_plate', P(s, a, -b), P(s, a, b), mul(U, -1)));
      out.push(line(m, 'face_plate', 'face_plate', P(s, a, b), P(s, -a, b), mul(V, -1)));
      out.push(line(m, 'face_plate', 'face_plate', P(s, -a, b), P(s, -a, -b), U));
    });
    /* the partial frames beside the outer column, on both sides: an open C-shaped web, and a plate from the column wall to the side */
    [1, -1].forEach(function (sg) {
      var s = pp.open.s, u0 = pp.open.u, a = w - d, b = h - d, Q = function (u, v) { return P(s, sg * u, v); }, in_ = mul(U, -sg);
      out.push(plate(m, 'column_web', T.column_web, [poly([Q(u0, -h), Q(w, -h), Q(w, h), Q(u0, h), Q(u0, b), Q(a, b), Q(a, -b), Q(u0, -b)])]));
      out.push(line(m, 'face_plate', 'face_plate', Q(u0, h), Q(u0, b), in_));
      out.push(line(m, 'face_plate', 'face_plate', Q(u0, b), Q(a, b), mul(V, -1)));
      out.push(line(m, 'face_plate', 'face_plate', Q(a, b), Q(a, -b), in_));
      out.push(line(m, 'face_plate', 'face_plate', Q(a, -b), Q(u0, -b), V));
      out.push(line(m, 'face_plate', 'face_plate', Q(u0, -b), Q(u0, -h), in_));
      var sp = pp.plate.s, up = pp.plate.u;
      out.push(plate(m, 'column_web', T.column_web, [poly([P(sp, sg * up, -h), P(sp, sg * w, -h), P(sp, sg * w, h), P(sp, sg * up, h)])]));
    });
    /* the longitudinals: on the decks, between the column walls or hub seams; on the sides, from the hub corner to the column */
    longU().forEach(function (u) {
      out.push(line(m, 'long_stiff_top', 'stiff_T', P(longFrom(u), u, h), P(longTo(u), u, h), mul(V, -1), T.shell));
      out.push(line(m, 'long_stiff_bottom', 'stiff_T', P(longFrom(u), u, -h), P(longTo(u), u, -h), V, T.shell));
    });
    sideV().forEach(function (v) {
      out.push(line(m, 'long_stiff_side+', 'stiff_T', P(sc, w, v), P(sT, w, v), mul(U, -1), T.shell));
      out.push(line(m, 'long_stiff_side-', 'stiff_T', P(sc, -w, v), P(sT, -w, v), U, T.shell));
    });
  }

  function strut(out) {
    var z = HULL.strutZ, a = [-HULL.rc, 0, z], b = [-(HULL.R - HULL.ro), 0, z];
    out.push(line('strut1', 'brace', 'strut_pipe', a, b, [0, 0, 1], 0));
    out.push(feature(0, 'strut1', 'brace_end_a', { type: 'point', xyz: a }));
    out.push(feature(0, 'strut1', 'brace_end_b', { type: 'point', xyz: b }));
    out.push(feature(0, 'fairlead1', 'fairlead', { type: 'point', xyz: [-HULL.fair.r, 0, HULL.fair.z] }));
  }

  /* a feature turned about the tower axis, with its member renamed */
  function turned(f, deg, member) {
    var g = JSON.parse(JSON.stringify(f.geometry)), P = function (p) { return p ? rotZ(p, deg) : p; };
    ['p0', 'p1', 'xyz', 'center', 'start', 'mid', 'end', 'base_center', 'seam'].forEach(function (k) { if (g[k]) g[k] = P(g[k]); });
    if (g.loops) g.loops = g.loops.map(function (L) { return L.map(function (q) { var r = {}; for (var k in q) r[k] = Array.isArray(q[k]) && q[k].length === 3 ? P(q[k]) : q[k]; return r; }); });
    var o = {}; for (var k in f) o[k] = f[k];
    o.member = member; o.geometry = g;
    if (f.web_dir) o.web_dir = P(f.web_dir);
    if (f.orient && f.orient.type === 'vector') o.orient = { type: 'vector', v: P(f.orient.v) };
    if (f.orient && f.orient.type === 'radial_in') { var cc = P([f.orient.center[0], f.orient.center[1], 0]); o.orient = { type: 'radial_in', center: [cc[0], cc[1]] }; }
    return o;
  }

  /* ---------- measures: areas, lengths and centroids ---------- */
  var GL = [[-0.9739065285171717, 0.0666713443086881], [-0.8650633666889845, 0.1494513491505806], [-0.6794095682990244, 0.2190863625159820], [-0.4333953941292472, 0.2692667193099963], [-0.1488743389816312, 0.2955242247147529],
    [0.1488743389816312, 0.2955242247147529], [0.4333953941292472, 0.2692667193099963], [0.6794095682990244, 0.2190863625159820], [0.8650633666889845, 0.1494513491505806], [0.9739065285171717, 0.0666713443086881]];
  /* a segment as a path: point and tangent for t in [0, 1] */
  function path(q) {
    if (q.type === 'line') return function (t) { return { p: add3(q.p0, mul(sub(q.p1, q.p0), t)), d: sub(q.p1, q.p0) }; };
    var c = q.center, r = q.radius, e1, n, a2;
    if (q.type === 'circle') { e1 = unit(sub(q.start, c)); n = unit(q.normal); a2 = 2 * PI; }
    else {
      e1 = unit(sub(q.start, c)); n = unit(cross(sub(q.start, c), sub(q.mid, c)));
      var e2a = cross(n, e1), ve = sub(q.end, c); a2 = Math.atan2(dot(ve, e2a), dot(ve, e1)); if (a2 <= 0) a2 += 2 * PI;
    }
    var e2 = cross(n, e1);
    return function (t) {
      var a = a2 * t, ca = Math.cos(a), sa = Math.sin(a);
      return { p: add3(c, add3(mul(e1, r * ca), mul(e2, r * sa))), d: add3(mul(e1, -r * sa * a2), mul(e2, r * ca * a2)) };
    };
  }
  /* sum of f(point, tangent) dt over a segment, by Gauss-Legendre on 32 pieces */
  function integ(q, f) {
    var p = path(q), n = q.type === 'line' ? 1 : 32, s = 0;
    for (var i = 0; i < n; i++) GL.forEach(function (g) { var t = (i + (g[0] + 1) / 2) / n, r = p(t); s += f(r.p, r.d) * g[1] / 2 / n; });
    return s;
  }
  function measureOf(f) {
    var g = f.geometry;
    if (g.type === 'point') return { measure: null, centroid: null };
    if (g.type === 'line') return { measure: norm(sub(g.p1, g.p0)), centroid: mul(add3(g.p0, g.p1), 0.5) };
    if (g.type === 'circle') return { measure: 2 * PI * g.radius, centroid: g.center.slice() };
    if (g.type === 'cylinder') return { measure: 2 * PI * g.radius * g.height, centroid: add3(g.base_center, mul(g.axis, g.height / 2)) };
    /* a plane plate: area and centroid by Green's theorem in the plate's own 2D axes; the first loop is the outline, the rest holes */
    var sm = []; g.loops[0].forEach(function (q) { var p = path(q); for (var i = 0; i < 16; i++) sm.push(p(i / 16).p); });
    var o = sm[0], nrm = [0, 0, 0];
    for (var i = 0; i < sm.length; i++) nrm = add3(nrm, cross(sub(sm[i], o), sub(sm[(i + 1) % sm.length], o)));   // Newell
    nrm = unit(nrm);
    var e1 = abs(nrm[2]) < 0.9 ? unit(cross([0, 0, 1], nrm)) : [1, 0, 0], e2 = cross(nrm, e1), Atot = 0, Mx = 0, My = 0;
    g.loops.forEach(function (L, li) {
      var A = 0, mx = 0, my = 0;
      L.forEach(function (q) {
        A += integ(q, function (p, dp) { var x = dot(sub(p, o), e1), y = dot(sub(p, o), e2); return (x * dot(dp, e2) - y * dot(dp, e1)) / 2; });
        mx += integ(q, function (p, dp) { var x = dot(sub(p, o), e1); return x * x / 2 * dot(dp, e2); });
        my += integ(q, function (p, dp) { var y = dot(sub(p, o), e2); return -y * y / 2 * dot(dp, e1); });
      });
      var sg = (A < 0 ? -1 : 1) * (li ? -1 : 1);   // whichever way a loop runs: the outline adds, a hole takes away
      Atot += sg * A; Mx += sg * mx; My += sg * my;
    });
    return { measure: Atot, centroid: add3(o, add3(mul(e1, Mx / Atot), mul(e2, My / Atot))) };
  }

  /* ---------- the whole structure ---------- */
  function build() {
    var one = [], out = [], info = {};
    info.centre = centreColumn(out);
    info.outer = outerColumn(one);
    pontoon(one);
    strut(one);
    [0, -120, 120].forEach(function (deg, k) {
      one.forEach(function (f) { var n = f.member.replace(/1$/, String(k + 1)); out.push(deg ? turned(f, deg, n) : f); });
    });
    out.forEach(function (f, i) { var m = measureOf(f); f.id = i; f.measure = m.measure; f.centroid = m.centroid; });
    return { features: out, info: info };
  }
  /* steel by family and role: plates as area x thickness, lines as length x section area */
  function steel(features) {
    var g = {}, plates = 0, beams = 0;
    features.forEach(function (f) {
      if (f.dim === 0) return;
      var fam = f.member.replace(/\d$/, ''), key = fam + '.' + f.role, kg = f.dim === 2 ? f.measure * f.thickness * STEEL.rho : f.measure * PROPS[f.section].A * STEEL.rho;
      var e = g[key] || (g[key] = { kind: f.dim === 2 ? 'plate' : 'beam', n: 0, measure: 0, kg: 0 });
      e.n++; e.measure += f.measure; e.kg += kg;
      if (f.dim === 2) plates += kg; else beams += kg;
    });
    return { groups: g, plates: plates, beams: beams, total: plates + beams };
  }
  /* the steel of the whole drawing, worked out once: it is the same at every mesh size. For reading only. */
  var drawn = null, all = null;
  function features() { return all || (all = build().features); }
  function drawnSteel() { return drawn || (drawn = steel(features())); }

  return { set: set, WIDE: set.D / 12.5, TAPER: stations()[8], of: of, STEEL: STEEL, HULL: HULL, THICK: THICK, LEVELS: LEVELS, SECTIONS: SECTIONS, PROPS: PROPS, props: props, DEEP: DEEP, SPACING: SPACING,
    longU: longU, sideV: sideV, stations: stations, partials: partials, longFrom: longFrom, longTo: longTo, hubCorner: hubCorner,
    outerAngles: outerAngles, centreAngles: centreAngles, placeAngles: placeAngles, build: build, features: features, steel: steel, drawnSteel: drawnSteel, measureOf: measureOf, turned: turned };
  }
  /* The structure with other values than the drawing's; those left out stay. The last few are kept, because the screen asks for them again and again. */
  var START = { n: 15, hw: 0.300, D: 12.5 }, kept = [], DRAWING = make(START);
  function of(set) {
    var s = {}, k; for (k in START) s[k] = set && set[k] !== undefined ? +set[k] : START[k];
    function same(I) { return I.set.n === s.n && I.set.hw === s.hw && I.set.D === s.D; }
    if (same(DRAWING)) return DRAWING;
    for (k = 0; k < kept.length; k++) if (same(kept[k])) return kept[k];
    if (kept.length > 7) kept.shift();
    kept.push(make(s)); return kept[kept.length - 1];
  }
  return DRAWING;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FLOATIN;
