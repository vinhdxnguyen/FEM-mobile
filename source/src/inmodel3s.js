/* The 3D floater w/ internal: the floater with every plate, stiffener, frame, bulkhead and strut of its inside (the mesh of
   inmesh3s.js), as an example of the plates, shells and solids screen and as the floater of the wind turbine. It stands on the
   water and mooring springs of the other floaters, carries ballast in its pontoons and has its own weight held by the push of the
   water. No DOM. */
var FLOATINEX = (function (FM, I, STRONG, WAVES) {
  'use strict';
  var PI = Math.PI;
  /* the three plate thicknesses, as Parameters names them */
  var MATNAMES = ['Column plates and bulkheads', 'Pontoon plates', 'Ring and web frames'];
  var PART = { center_column: 'Centre column', column: 'Outer column ', pontoon: 'Pontoon ', strut: 'Strut ' };
  var KIND = { shell: 'wall', keel: 'keel plate', flat: 'flats', top: 'top plate', ring: 'ring frames', shell_top: 'deck', shell_bottom: 'bottom', 'shell_side+': 'side', 'shell_side-': 'side', web: 'web frames', bulkhead: 'bulkhead', column_web: 'frames by the column',
    cl_bulkhead: 'bulkhead along the middle', seam: 'plates at the seams', knee: 'knees of the frames', bracket: 'brackets', floor: 'floors', inner_bottom: 'inner bottom', strut_web: 'webs behind the struts' };
  function nice(tag) { var p = tag.split('.'), m = /^(center_column|column|pontoon|strut)(\d?)$/.exec(p[0]); return (PART[m[1]] + m[2]).trim() + ', ' + (KIND[p[1]] || p[1]); }
  /* what each node carries of an area: an element's area shared by its corners */
  function nodeShare(model, elems, nn) {
    var X = model.X, c = model.conn, w = new Float64Array(nn), tot = 0;
    var P = function (i) { return [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; };
    var tri = function (a, b, d) { var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
    elems.forEach(function (e) {
      var n = [c[4 * e], c[4 * e + 1], c[4 * e + 2], c[4 * e + 3]], three = n[2] === n[3], A = tri(P(n[0]), P(n[1]), P(n[2])) + (three ? 0 : tri(P(n[0]), P(n[2]), P(n[3])));
      (three ? n.slice(0, 3) : n).forEach(function (q) { w[q] += A / (three ? 3 : 4); }); tot += A;
    });
    var out = []; for (var i = 0; i < nn; i++) if (w[i] > 0) out.push([i, w[i] / tot]);
    return { nodes: out, area: tot };
  }

  /* H: what the screen's builders share (F the shell core, B3 the beam core and the floater's shape, surface, S_FIX, AFLOAT, draftOf,
     load, onlyLoads, placed). */
  /* Bars drawn so that where they meet nothing parts; the model is the same, only the picture changes (see partSkin's draw).
     Where two bars end at one node at an angle, as the side stiffeners of two pontoons where their walls meet at the hub, each is
     drawn standing off its own plate, so their ends would part: they are drawn on to meet in a mitre. A bar that ends against a
     plate at a slant, as a pontoon's outer stiffener at a round column, a chord meeting a column's wall from inside, or a strut's
     tube against the faces of a round wall, is drawn on to the plate's faces at its node, so no corner of it stands short. */
  function drawJoints(X, conn, beams) {
    var at = function (q) { return [X[3 * q], X[3 * q + 1], X[3 * q + 2]]; }, dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
    var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
    var way = function (n, far) { var p = at(n), q = at(far); return unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]); };
    var set = function (l, k, v) { l.draw = l.draw || {}; l.draw[k] = v; };
    var endsAt = {};
    beams.forEach(function (l) { if (l.kind === 'beam') [[l.a, 'a', l.b], [l.b, 'b', l.a]].forEach(function (t) { (endsAt[t[0]] = endsAt[t[0]] || []).push({ l: l, k: t[1], far: t[2] }); }); });
    Object.keys(endsAt).forEach(function (n) {
      var E = endsAt[n]; if (E.length !== 2) return;
      var w = E.map(function (t) { return way(n, t.far); }), c = dot(w[0], w[1]);
      if (c < -0.995 || c > 0.9) return;   // one bar running on, or folded back
      var o = E.map(function (t) { return unit(t.l.off || [0, 0, 0]); });
      if (!o[0] || !o[1] || dot(o[0], o[1]) < 0.3) return;   // bars on two sides of a wall never meet
      var u = unit([w[0][0] - w[1][0], w[0][1] - w[1][1], w[0][2] - w[1][2]]);
      set(E[0].l, 'm' + E[0].k, u); set(E[1].l, 'm' + E[1].k, [-u[0], -u[1], -u[2]]);
    });
    var faces = {};
    for (var e = 0; e < conn.length / 4; e++) {
      var c4 = [0, 1, 2, 3].map(function (j) { return conn[4 * e + j]; }), cs = c4.filter(function (v, j) { return c4.indexOf(v) === j; }), P = cs.map(at);
      var nv = unit([(P[1][1] - P[0][1]) * (P[P.length - 1][2] - P[0][2]) - (P[1][2] - P[0][2]) * (P[P.length - 1][1] - P[0][1]), (P[1][2] - P[0][2]) * (P[P.length - 1][0] - P[0][0]) - (P[1][0] - P[0][0]) * (P[P.length - 1][2] - P[0][2]), (P[1][0] - P[0][0]) * (P[P.length - 1][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[P.length - 1][0] - P[0][0])]);
      var mid = [0, 1, 2].map(function (j) { return P.reduce(function (s, p) { return s + p[j]; }, 0) / P.length; });
      if (nv) cs.forEach(function (q) { (faces[q] = faces[q] || []).push({ n: nv, mid: mid }); });
    }
    Object.keys(endsAt).forEach(function (n) {
      endsAt[n].forEach(function (t) {
        if (t.l.draw && t.l.draw['m' + t.k]) return;   // drawn on to a mitre already
        if (endsAt[n].some(function (s) { return s !== t && s.l.role === t.l.role; })) return;   // the bar runs on here
        var w = way(n, t.far), F = [];
        (faces[n] || []).forEach(function (f) {
          var c = dot(f.n, w); if (Math.abs(c) < 0.2) return;
          var g = c > 0 ? f.n : [-f.n[0], -f.n[1], -f.n[2]];
          if (!F.some(function (h) { return dot(h.n, g) > 0.99996; })) F.push({ n: g, mid: f.mid });
        });
        if (!F.length) return;
        /* the faces bend towards the bar (it meets the inside of the bend) when one face stands in front of another's plane */
        var p = at(n), inside = F.some(function (f) { return F.some(function (h) { return h !== f && dot(h.n, [f.mid[0] - p[0], f.mid[1] - p[1], f.mid[2] - p[2]]) > 1e-6; }); });
        set(t.l, (inside ? 'n' : 'm') + t.k, F.map(function (f) { return f.n; }));
      });
    });
  }
  /* The stiffeners as they are to be drawn where the mesh carries another number of them than the structure has: every bar at its own place, as points on the plate it stands
     on. A point rides on the nodes of the plate's element round it, each with its share (n, w), and reads its stress from the beams on those nodes. The beams that these
     bars stand for are not drawn. m: the mesh of FLOATMESH (flat: its nodes before the outer columns were widened), conn, blocks and lines: those of the model.
     Gives { sec, count, n (4 a point), w (4 a point), up (3 a point: the way its web stands), bar (where each bar starts, and the end), role (of each bar, one of names), pk (its plate) }. */
  var ON = { vert_stiff: 'shell', keel_stiff: 'keel', top_stiff: 'top', flat_stiff: 'flat', bhd_stiff: 'bulkhead', long_stiff_top: 'shell_top', long_stiff_bottom: 'shell_bottom', 'long_stiff_side+': 'shell_side+', 'long_stiff_side-': 'shell_side-' };
  var places = [];   // the last few, for another height of the webs or another diameter leaves every bar on its element
  function barsOf(m, conn, blocks, lines, inside, B3) {
    var X = m.flat || m.X, T = inside.SECTIONS.stiff_T, ring = I.HULL.rc / 2, key = m.level.h + ' ' + inside.set.n, at = places.filter(function (q) { return q.key === key; })[0];
    if (!at) { at = placesOf(X, conn, blocks, inside, m.level.h); at.key = key; if (places.length > 5) places.shift(); places.push(at); }
    lines.forEach(function (l) { if (l.sec.name === 'stiff_T' && !(Math.abs(Math.hypot(X[3 * l.a], X[3 * l.a + 1]) - ring) < 1e-6 && Math.abs(Math.hypot(X[3 * l.b], X[3 * l.b + 1]) - ring) < 1e-6)) l.drawn = true; });   // not the ring stiffeners in the middle of the round plates
    return Object.assign({}, at, { sec: B3.tee(T.hw, T.tw, T.bf, T.tf), ends: null });
  }
  function placesOf(X, conn, blocks, inside, h) {
    var P = [], W = [], UP = [], bar = [0], role = [], names = [], plates = {}; blocks.forEach(function (b) { plates[b.tag] = b; });
    /* a point of a plate in the plate's own two directions: round a wall and up, or along and across a flat plate */
    function axes(f, kind) {
      var k = +f.member.slice(-1) - 1, a = k >= 0 ? I.HULL.ang[k] * PI / 180 : 0, c = Math.cos(a), s = Math.sin(a), g = f.geometry.p0;
      if (kind === 'shell') { var cx = k >= 0 ? I.HULL.R * c : 0, cy = k >= 0 ? I.HULL.R * s : 0, R = k >= 0 ? I.HULL.ro : I.HULL.rc, t0 = Math.atan2(g[1] - cy, g[0] - cx); return function (x, y, z) { var t = Math.atan2(y - cy, x - cx) - t0; t -= 2 * PI * Math.round(t / (2 * PI)); return [R * t, z, 0]; }; }
      if (kind === 'bulkhead') return function (x, y, z) { return [-s * x + c * y, z, 0]; };
      if (/side/.test(kind)) return function (x, y, z) { return [c * x + s * y, z, 0]; };
      return function (x, y, z) { return [x, y, z - g[2]]; };   // two flats of a column are one block: the third number tells them apart
    }
    /* the shares of the four corners q of an element at the point p, or at the nearest point of it, and how far that is from p */
    function sharesAt(q, p) {
      var u = 0, v = 0, i;
      for (i = 0; i < 8; i++) {
        var a = (1 - u) * (1 - v) / 4, b = (1 + u) * (1 - v) / 4, c = (1 + u) * (1 + v) / 4, d = (1 - u) * (1 + v) / 4, rx = p[0] - a * q[0][0] - b * q[1][0] - c * q[2][0] - d * q[3][0], ry = p[1] - a * q[0][1] - b * q[1][1] - c * q[2][1] - d * q[3][1];
        var xu = ((1 - v) * (q[1][0] - q[0][0]) + (1 + v) * (q[2][0] - q[3][0])) / 4, xv = ((1 - u) * (q[3][0] - q[0][0]) + (1 + u) * (q[2][0] - q[1][0])) / 4, yu = ((1 - v) * (q[1][1] - q[0][1]) + (1 + v) * (q[2][1] - q[3][1])) / 4, yv = ((1 - u) * (q[3][1] - q[0][1]) + (1 + u) * (q[2][1] - q[1][1])) / 4, det = xu * yv - xv * yu;
        if (Math.abs(det) < 1e-9) break; u += (rx * yv - ry * xv) / det; v += (ry * xu - rx * yu) / det; if (!(Math.abs(u) < 9 && Math.abs(v) < 9)) break;
      }
      var w, best = null;
      if (Math.abs(u) <= 1 + 1e-9 && Math.abs(v) <= 1 + 1e-9) return { far: 0, w: [(1 - u) * (1 - v) / 4, (1 + u) * (1 - v) / 4, (1 + u) * (1 + v) / 4, (1 - u) * (1 + v) / 4] };
      for (i = 0; i < 4; i++) {   // outside: the nearest point of its four sides
        var A = q[i], C = q[(i + 1) % 4], dx = C[0] - A[0], dy = C[1] - A[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / l2)) : 0, d2 = Math.hypot(A[0] + t * dx - p[0], A[1] + t * dy - p[1]);
        if (!best || d2 < best.far) { w = [0, 0, 0, 0]; w[i] = 1 - t; w[(i + 1) % 4] = t; best = { far: d2, w: w }; }
      }
      return best;
    }
    inside.features().forEach(function (f) {
      if (f.section !== 'stiff_T' || f.geometry.type !== 'line') return;
      var kind = ON[f.role], b = plates[f.member + '.' + kind], to = axes(f, kind), g = f.geometry, L = Math.hypot(g.p1[0] - g.p0[0], g.p1[1] - g.p0[1], g.p1[2] - g.p0[2]), n = Math.max(1, Math.round(L / h)), near = [], e, j, k;
      var p0 = to(g.p0[0], g.p0[1], g.p0[2]), p1 = to(g.p1[0], g.p1[1], g.p1[2]), lo = [0, 1].map(function (d) { return Math.min(p0[d], p1[d]) - 0.05; }), hi = [0, 1].map(function (d) { return Math.max(p0[d], p1[d]) + 0.05; });
      for (e = b.e0; e < b.e0 + b.ne; e++) {
        var q = [0, 1, 2, 3].map(function (k) { var v = conn[4 * e + k]; return to(X[3 * v], X[3 * v + 1], X[3 * v + 2]); }); if (Math.abs(q[0][2]) > 0.01) continue;
        var xs = q.map(function (c) { return c[0]; }), ys = q.map(function (c) { return c[1]; });
        if (Math.min.apply(null, xs) > hi[0] || Math.max.apply(null, xs) < lo[0] || Math.min.apply(null, ys) > hi[1] || Math.max.apply(null, ys) < lo[1] || Math.max.apply(null, xs) - Math.min.apply(null, xs) > 10 * h) continue; near.push([e, q]);
      }
      var id = names.indexOf(f.member + '.' + f.role); if (id < 0) id = names.push(f.member + '.' + f.role) - 1;
      for (j = 0; j <= n; j++) {
        var t = j / n, p = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t], best = null, at = -1;
        for (k = 0; k < near.length; k++) { var r = sharesAt(near[k][1], p); if (!best || r.far < best.far) { best = r; at = near[k][0]; if (!r.far) break; } }
        for (k = 0; k < 4; k++) { P.push(conn[4 * at + k]); W.push(best.w[k]); } UP.push(f.web_dir[0], f.web_dir[1], f.web_dir[2]);
      }
      bar.push(P.length / 4); role.push(id);
    });
    return { pk: role.map(function (r) { return /^pontoon/.test(names[r]) && !/bhd/.test(names[r]) ? 1 : 0; }), count: role.length, n: new Int32Array(P), w: new Float32Array(W), up: new Float32Array(UP), bar: new Int32Array(bar), role: role, names: names };
  }
  /* The hull itself: its model, blocks, places to tap and plate materials, and what floats it. The wind turbine stands on the same hull:
     it puts its own nodes, plates and parts behind these, so every number kept here still holds in the larger model. */
  function hull(level, H, inside, strong) {   // inside: from FLOATIN.of, the drawing when left out; strong: the drawing's inside reinforced (instrong3s.js)
    var F = H.F, B3 = H.B3, AF = H.AFLOAT, wide = inside && inside.WIDE !== 1 ? { ro: inside.WIDE * B3.GEO.ro, from: inside.TAPER } : null, GEO = wide ? Object.assign({}, B3.GEO, { ro: wide.ro }) : B3.GEO, STEEL = I.STEEL, m = strong ? STRONG.apply(FM.build(level)) : FM.build(level, inside), ne = m.conn.length / 4, nn = m.X.length / 3, i, k;
    /* the elements in the order of their parts, so that each part is one block and its outline is drawn where it meets another */
    var order = []; for (i = 0; i < ne; i++) order.push(i);
    order.sort(function (a, b) { return m.etag[a] - m.etag[b] || m.emat[a] - m.emat[b] || a - b; });   // and the plates of one thickness together
    var conn = new Int32Array(4 * ne), emat = new Uint8Array(ne), etag = new Uint16Array(ne);
    order.forEach(function (e, j) { for (k = 0; k < 4; k++) conn[4 * j + k] = m.conn[4 * e + k]; emat[j] = m.emat[e]; etag[j] = m.etag[e]; });
    var blocks = [], byTag = {};
    for (i = 0; i < ne; i++) {
      if (!i || etag[i] !== etag[i - 1] || emat[i] !== emat[i - 1]) { var t = m.tags[etag[i]], b = { name: nice(t), tag: t, e0: i, ne: 0, mat: emat[i], free: true, index: blocks.length }; if (byTag[t]) b.as = byTag[t].index; else byTag[t] = b; blocks.push(b); }
      blocks[blocks.length - 1].ne++;
    }
    /* a free block: its elements are in no grid, so its nodes run four to an element, corner by corner, for the stresses */
    blocks.forEach(function (b) { b.nodes = conn.slice(4 * b.e0, 4 * (b.e0 + b.ne)); });
    var elemsOf = function (re) { var out = []; blocks.forEach(function (b) { if (re.test(b.tag)) for (var q = 0; q < b.ne; q++) out.push(b.e0 + q); }); return out; };
    var mats = m.mat.map(function (q, j) { return { name: strong ? q.name : MATNAMES[j], t: q.t, E: q.E, nu: q.nu, rho: q.rho, rho0: q.rho0 }; });
    if (strong) mats.forEach(function (q) { q.fixed = true; });   // its thicknesses belong together
    var model = { kind: 'shell', X: m.X, conn: conn, emat: emat, mat: mats, lines: m.lines.slice(), points: [] };
    var beams = model.lines.slice();
    beams.forEach(function (l) { l.f = l.rho / STEEL.rho; });   // each beam's share of steel's density that gives it the drawing's steel
    drawJoints(m.X, conn, beams);
    if (inside) model.bars = barsOf(m, conn, blocks, beams, inside, B3);
    /* the strut ends: tied to their four neighbours on the wall by links a thousand times as stiff as the wall, hidden by it */
    var kLink = 1e3 * STEEL.E * mats[0].t;
    m.ties.forEach(function (q) { F.joint(model, q.centre, q.nodes, { k: kLink }).lines.forEach(function (j) { model.lines[j].inside = true; }); });

    /* The water springs: each column's, for the water it pushes away as it sinks, half way up the pontoons, as on the other floaters.
       It is shared by the wall's nodes round the column there, each by its part of the round and, where no row of nodes lies at that
       height, by the two rows around it in proportion, so the wall carries its force without being made stiffer. The sign stands on
       the column's axis. */
    var zs = GEO.zp, centres = [[0, 0]].concat(I.HULL.ang.map(function (a) { return [GEO.R * Math.cos(a * PI / 180), GEO.R * Math.sin(a * PI / 180)]; }));
    var springs = [], rings = [];
    /* the nodes of column c's wall round it at height z, each with its part of the round (they add to 1) */
    function ringAt(c, z) {
      var cc = centres[c], R = c ? GEO.ro : GEO.rc, on = [], out = [];
      for (var q = 0; q < nn; q++) { var x = m.X[3 * q] - cc[0], y = m.X[3 * q + 1] - cc[1]; if (Math.abs(m.X[3 * q + 2] - z) < 1e-6 && Math.abs(Math.hypot(x, y) - R) < 1e-6) on.push([Math.atan2(y, x), q]); }
      on.sort(function (a, b) { return a[0] - b[0]; });
      on.forEach(function (p, j) { var prev = on[(j + on.length - 1) % on.length][0], next = on[(j + 1) % on.length][0], gap = ((next - prev) % (2 * PI) + 2 * PI) % (2 * PI) || 2 * PI; out.push([p[1], gap / (4 * PI)]); });
      return out;
    }
    centres.forEach(function (cc, c) {
      var Z = c ? m.grid.Z1 : m.grid.Z0, r = 0; while (Z[r + 1] < zs - 1e-9) r++;
      var lo = Z[r], hi = Z[r + 1], f = (zs - lo) / (hi - lo), rows = f < 1e-9 ? [[lo, 1]] : f > 1 - 1e-9 ? [[hi, 1]] : [[lo, 1 - f], [hi, f]], kc = B3.waterSpring(c, AF.rhoW, 0, GEO.ro), ring = [];
      rows.forEach(function (row) { ringAt(c, row[0]).forEach(function (q) { ring.push([q[0], row[1] * q[1]]); }); });
      ring.forEach(function (p, j) { var s = { n: p[0], k: [0, 0, kc * p[1], 0, 0, 0], inside: true }; if (!j) { s.sign = 'water'; s.at = [cc[0], cc[1], zs]; } springs.push(s); });
      rings.push(ring);
    });
    /* the mooring: at each fairlead, sideways, shared by the wall's two nodes above and below it; the sign points away from the centre */
    var fair = [1, 2, 3].map(function (c) {
      var fl = m.points['fairlead' + c], u = [fl.p[0], fl.p[1]], L = Math.hypot(u[0], u[1]);
      fl.nodes.forEach(function (n, j) { var s = { n: n, k: [AF.moor * fl.w[j], AF.moor * fl.w[j], 0, 0, 0, 0], inside: true }; if (!j) { s.sign = 'moor'; s.at = fl.p.slice(); s.out = [u[0] / L, u[1] / L, 0]; } springs.push(s); });
      return fl;
    });

    /* ballast on the pontoons' bottoms, where it rests: what the hull pushes away at its draft, less the steel. The steel follows what
       Parameters sets (thickness and density), so the area of each plate thickness and the beams' lengths are kept. What stands on the
       hull (`above`, kg) takes its part of the ballast's place. */
    var above = 0, areaOf = mats.map(function () { return 0; }), X = m.X;
    for (i = 0; i < ne; i++) {
      var n4 = [conn[4 * i], conn[4 * i + 1], conn[4 * i + 2], conn[4 * i + 3]], P = function (q) { return [X[3 * q], X[3 * q + 1], X[3 * q + 2]]; };
      var tri = function (a, b, d) { var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
      areaOf[emat[i]] += tri(P(n4[0]), P(n4[1]), P(n4[2])) + (n4[2] !== n4[3] ? tri(P(n4[0]), P(n4[2]), P(n4[3])) : 0);
    }
    beams.forEach(function (l) { l.len = Math.hypot(X[3 * l.b] - X[3 * l.a], X[3 * l.b + 1] - X[3 * l.a + 1], X[3 * l.b + 2] - X[3 * l.a + 2]); });
    function steelOf(ms) { var s = 0; ms.forEach(function (q, j) { s += areaOf[j] * q.t * q.rho; }); beams.forEach(function (l) { s += l.rho * l.sec.A * l.len; }); return s; }
    var dry = steelOf(mats);
    function ballastAt(d) { return Math.max(0, AF.rhoW * B3.hullVolume(d, wide) - dry - above); }
    var bottom = nodeShare(model, elemsOf(/^pontoon\d\.shell_bottom$/), nn);
    var bpts = bottom.nodes.map(function (q) { var p = { n: q[0], m: 0, inside: true }; model.points.push(p); return p; });
    function fill(d) { var b = ballastAt(d); bpts.forEach(function (p, j) { p.m = b * bottom.nodes[j][1]; }); return b; }
    fill(20);
    springs.forEach(function (s) { model.points.push(s); });
    /* The push of the still water at the draft d, for a run with the own weight: under each column what that column pushes away, into
       its wall round the keel, as on the other floaters (the keel plates of the drawing are not built to take the water's full head by
       themselves); the rest on the pontoons' bottoms. */
    var keels = centres.map(function (cc, c) { return ringAt(c, GEO.zk); });
    function lift(Fv, cfg) {
      var d = H.draftOf(cfg), gw = AF.rhoW * 9.81, cols = 0;
      keels.forEach(function (kl, c) { var r = c ? GEO.ro : GEO.rc, v = PI * r * r * d; cols += v; kl.forEach(function (q) { Fv[q[0] * 6 + 2] += gw * v * q[1]; }); });
      bottom.nodes.forEach(function (q) { Fv[q[0] * 6 + 2] += gw * (B3.hullVolume(d, wide) - cols) * q[1]; });
    }

    /* The sharp corners of the plates: the three corners by the centre column where the sides of two pontoons meet (their decks and
       bottoms turn round them), and the six lines where a pontoon's side touches its column's wall (the deck between narrows to a
       point). The stress at and next to them grows as the mesh gets finer; Details says so where the largest stress sits there. */
    var hub = H.B3.GEO.pb / 2 / Math.sin(PI / 3), corner = [], near = new Uint8Array(nn);
    for (i = 0; i < nn; i++) {
      var x = m.X[3 * i], y = m.X[3 * i + 1], z = m.X[3 * i + 2];
      if (z < GEO.zk - 1e-6 || z > GEO.zp + GEO.ph / 2 + 1e-6) continue;
      var atHub = Math.abs(Math.hypot(x, y) - hub) < 1e-6 && [0, 120, 240].some(function (a) { return Math.hypot(x - hub * Math.cos(a * PI / 180), y - hub * Math.sin(a * PI / 180)) < 1e-6; });
      var atTouch = centres.slice(1).some(function (cc) { var r = Math.hypot(cc[0], cc[1]), u = [-cc[1] / r, cc[0] / r]; return [1, -1].some(function (sg) { return Math.hypot(x - cc[0] - sg * GEO.ro * u[0], y - cc[1] - sg * GEO.ro * u[1]) < 1e-6; }); });
      if (atHub || atTouch) corner.push(i);
    }
    var isCorner = new Uint8Array(nn); corner.forEach(function (q) { isCorner[q] = 1; });
    for (i = 0; i < ne; i++) { var hit = false; for (k = 0; k < 4; k++) if (isCorner[conn[4 * i + k]]) hit = true; if (hit) for (k = 0; k < 4; k++) near[conn[4 * i + k]] = 1; }
    var sharpNodes = []; for (i = 0; i < nn; i++) if (near[i]) sharpNodes.push(i);
    blocks.forEach(function (b) { if (/^(pontoon\d\.(shell_|web|bulkhead|column_web)|column\d\.shell|center_column\.shell)/.test(b.tag)) b.sharp = sharpNodes; });
    /* the places to tap: the outside of each column and pontoon */
    var regions = [];
    [['Centre column', /^center_column\.(shell|keel|top)$/], ['Outer column 1', /^column1\.(shell|keel|top)$/], ['Outer column 2', /^column2\.(shell|keel|top)$/], ['Outer column 3', /^column3\.(shell|keel|top)$/],
      ['Pontoon 1', /^pontoon1\.shell_/], ['Pontoon 2', /^pontoon2\.shell_/], ['Pontoon 3', /^pontoon3\.shell_/]].forEach(function (q) {
      regions.push(H.surface(model, q[0], blocks.filter(function (b) { return q[1].test(b.tag); }), 1, { loads: ['f'], sup: /column/.test(q[0]) ? [H.S_FIX] : [] }));
    });
    /* What Parameters sets: the plates' thickness moves the stiffeners on them, the steel typed is the steel of the plates and beams
       (each with the share of it that makes this mesh carry the drawing's steel: the shares differ from mesh to mesh, and the settings
       stay when the mesh changes, so they are set here before every run), and the draft sets the ballast. ms: the hull's three
       materials; over: the mass of what stands on it (kg). */
    var share = mats.map(function (q) { return q.rho / q.rho0; });
    function sync(ms, draft, over) {
      ms.forEach(function (q, j) { if (q.rho0 !== undefined && share[j]) q.rho = q.rho0 * share[j]; });
      var m0 = ms[0], rho = m0.rho0 !== undefined ? m0.rho0 : m0.rho;
      beams.forEach(function (l) {
        l.E = m0.E; l.nu = m0.nu; l.rho = rho * l.f;
        if (l.pk !== undefined) { var e = ms[l.pk].t / 2 + l.sec.yc; l.off = [l.up[0] * e, l.up[1] * e, l.up[2] * e]; }
      });
      dry = steelOf(ms); above = over || 0;
      return fill(draft);
    }
    /* The balance of a body on springs. drift(U): how far the fairleads move along y. rise(c, U): how far column c rises, as its water
       spring's ring does. tilt(M): the rise of column 3 over column 2 under a moment M about the fairlead level that lifts it: the
       springs' stiffness against a tilt about x is each spring times the square of its distance from the axis, the rings round each
       column included. */
    var arm = centres[2][1] - centres[3][1], kt = 0;
    springs.forEach(function (s) { var y = m.X[3 * s.n + 1]; kt += s.k[2] * y * y; });
    /* wind, chains and waves on this hull at the one moment of a sea that loads it most (waves3s.js). on(Fv, cfg, weight): adds what they bring, or, with weight, what
       the hull carries in still water, less the weight of the model, which whoever solves adds. */
    function waves(sea) {
      var kept = null, was = '', rim = ringAt(0, GEO.zt).map(function (q) { return q[0]; }), o = { X: m.X, conn: conn, tag: function (e) { return m.tags[etag[e]]; }, rim: rim, design: strong ? 'strong' : 'drawn' };
      return function (Fv, cfg, weight) {
        var key = JSON.stringify(cfg.mats.map(function (q) { return [q.t, q.rho]; })), i, w;
        if (key !== was) {
          var pts = model.points; model.points = []; w = new Float64Array(6 * nn); F.weight(model, [0, 0, 1], w); model.points = pts;
          o.mass = new Float64Array(nn); for (i = 0; i < nn; i++) o.mass[i] = w[6 * i + 2];
          kept = WAVES.load(o, sea); was = key;
        }
        var A = weight ? kept.still : kept.sea; for (i = 0; i < A.length; i++) Fv[i] += A[i];
        if (weight) { w = new Float64Array(6 * nn); F.weight(model, [0, 0, -9.81], w); for (i = 0; i < w.length; i++) Fv[i] -= w[i]; }
      };
    }
    return { waves: waves, model: model, blocks: blocks, regions: regions, mats: mats, ballastAt: ballastAt, dry: dry, lift: lift, sync: sync, fairZ: I.HULL.fair.z,
      rim: ringAt(0, GEO.zt).map(function (q) { return q[0]; }),   // the nodes round the top of the centre column, where a tower stands
      drift: function (U) { var s = 0; fair.forEach(function (fl) { fl.nodes.forEach(function (n, j) { s += U[n * 6 + 1] * fl.w[j] / 3; }); }); return s; },
      rise: function (c, U) { var s = 0, w = 0; rings[c].forEach(function (p) { s += U[p[0] * 6 + 2] * p[1]; w += p[1]; }); return s / w; },
      tilt: function (M) { return M * arm / kt; } };
  }
  /* what the texts of both examples say about the inside at a mesh */
  function lines(level) {
    return level === 2 ? 'At Fine every stiffener has its own line, as in the 0.8 m mesh the design was checked with. ' : 'At ' + (level ? 'Normal' : 'Coarse') + ' two or three stiffeners side by side share one line, which carries the steel and stiffness of all of them; Fine gives each its own. ';
  }
  function steelText() { return Math.round(I.drawnSteel().total / 1e3).toLocaleString('en-US'); }

  /* What the largest stress is held against: the yield strength of AH36, 355 MPa, over the factors of the ABS Rules for Single Point Moorings, 3-2-2/7: 1.11 for plated
     structures in a storm, 1.25 for pull and bending of a member in a storm, 1.43 for plated structures in the sea a unit works in. The design table of IEC 61400-3
     puts the sea with the turbine running and the 50-year storm in the same class, so the lowest is the one to meet in both. Which of them holds is for the one who designs. */
  var LIMITS = [['Yield strength of AH36', 355], ['Storm, plated structure (1.11)', 320], ['Storm, pull and bending of a member such as a strut (1.25)', 284], ['Working conditions, plated structure (1.43)', 248]], NOT = 'Both insides are concepts and not checked designs, and the app itself does not look for buckling: fatigue, welds, gusts, flooding, corrosion, waves that hit the struts or break on the hull, damage and the check of a class society are left out.';
  /* an example of the floater in one of the seas: sea from FLOATWAVES.SEAS */
  function inWaves(level, sea, h, strong) {
    var q = WAVES.SEAS[sea], c = WAVES.CASES[(strong ? 'strong' : 'drawn') + ' ' + sea], on = h.waves(sea), nrel = sea !== 'regular', fine = level === 2, n0 = function (v) { return Math.round(v).toLocaleString('en-US'); };
    var name = nrel ? 'NREL wave load: ' + q.name : q.name + ', 10 s', what = nrel ? n0(c.stiff) + ' MPa in the stiffeners' : (+c.plate.toPrecision(3)) + ' MPa in the plates';
    return { model: h.model, blocks: h.blocks, regions: h.regions, hold: [], mats: h.mats, heat: [0.4, 1000, 12e-6], sync: function (cfg) { h.sync(cfg.mats, 20); }, dry: h.dry,
      store: 'inside ' + (strong ? 'strong ' : 'drawn ') + sea, sub: (strong ? 'Reinforced' : 'As drawn') + ', ' + name,
      afloat: function (Fv, cfg) { on(Fv, cfg, true); }, drive: function (Fv, cfg) { on(Fv, cfg, false); },
      sea: { name: name, head: c.head, stiff: c.stiff, plate: c.plate, limits: LIMITS, x: c.x, nrel: nrel, strong: !!strong },
      def: { sup: {}, loads: [], g: nrel ? 1 : 0 }, checks: function () { return []; },
      text: (strong ? strongText() : 'The inside is that of the drawing. ') +
        (nrel ? 'The load is ' + q.text + ', together with the weight, the ballast, the still water and the chains. The sea state, the masses and the chains are NREL\u2019s (reports TP-5000-76773 and TP-5000-75698), and so is the thrust, from the same turbine\u2019s data; the drag on a parked rotor and on the tower is an assumption. The hull is taken 25 m downwind, where the chains can pull harder than the wind pushes; the rest is carried as a small steady push on the masses. The pressure on each plate and the movement of the hull were worked out for this app, and so was the moment shown: the one that gives the stiffeners their largest expected stress in three hours of this sea, with the waves from the side that loads this inside most, ' + c.head + '\u00b0 from x. ' +
          'The app does not run the three hours. It solves that one moment, so each inside is shown at its own worst moment, and the plates, whose worst moment is another, can reach more than is shown. '
          : 'The load is ' + q.text + ', as in the curves of NREL\u2019s report, along x, at the moment that loads the plates most. The period is a choice of this app. It is the wave alone, without weight and still water, to compare with other programs; Own weight in Load adds the still water. ') +
        'On Fine this gives ' + what + '. ' + (fine ? '' : 'This mesh is coarser: two or three stiffeners share one line, so its largest stress is another one and no better one. Read stresses on Fine. ') +
        (nrel ? 'AH36 steel yields at 355 MPa, and rules ask for a margin: the ABS rules for single point moorings allow 320 MPa in plated structures in a storm and 248 MPa in working conditions, and since the wind turbine standard IEC 61400-3 puts these seas in one class, 248 MPa is the one to meet. ' + (strong ? 'Reinforced stays under it in all three seas on Fine, by the largest stress to expect in three hours; one sea in a few can go some percent higher. That is no proof for its joints: on a mesh twice as fine it reaches 249 MPa, and the stress where parts meet still rises with a finer mesh. Checked for buckling outside the app, with a factor of 1.35 on wind and waves and 1.10 on weight and steel, its struts use 86 % and its plates up to 97 % of what is allowed. Crests can reach the underside of the struts in rated wind, by up to some 0.4 m. Plates of up to 100 mm need a steel that keeps 355 MPa at that thickness. ' : 'The drawing is far above them all. Part of that comes from how a beam ends on one node and grows with a finer mesh, the rest is real. By a check outside the app its struts would buckle in rated wind. ') : '') + NOT + ' The draft is 20 m. Support and Load still work, but the hull is in balance as it is.' };
  }
  function strongText() {
    return 'Reinforced is a stronger inside made for this app, with the same outer shape but for wider and slightly lower struts: a bulkhead along the middle of each pontoon, one more web frame, knees, brackets, heavier stiffeners, floors under the columns, and walls and plates made thicker where the seas load them most. It weighs 5,400 t, 1,479 t or 38 % more than the drawing, and carries that much less ballast. ';
  }
  function build(level, opt, H, inside) {
    var GEO = H.B3.GEO, strong = opt && opt.design === 'strong', h = hull(level, H, inside, strong), ballast = h.ballastAt(20);
    if (opt && opt.load && opt.load !== 'own') return inWaves(level, opt.load, h, strong);
    var ex = plain(level, H, h, ballast, GEO); if (!strong) return ex;
    ex.store = 'inside strong'; ex.sub = 'Reinforced: the 3D Floater with a stronger inside'; ex.text = strongText() + Math.round(ballast / 1e5) / 10 + ' thousand tonnes of ballast on the pontoons\u2019 bottoms let it float at 20 m draft; Water in Parameters sets another draft. It stands on the same water and mooring springs as the floater as drawn, and the two checks are the same balance of a body on springs. ' +
      'With the own weight on, the push of the water is a load too, but it is not laid on the plates as pressure: each column takes its part round the keel and the pontoons the rest on their bottoms. The seas under Load do lay it on the plates, and so they are the ones to judge the two insides by. It is there on the Fine mesh alone, because its parts stand between the stiffeners. ' + NOT; return ex;
  }
  function plain(level, H, h, ballast, GEO) {
    return { dry: h.dry, water: { draft0: 20, range: H.AFLOAT.draft, ballastAt: h.ballastAt }, model: h.model, blocks: h.blocks, regions: h.regions, hold: [], mats: h.mats, heat: [0.4, 1000, 12e-6], ballast: ballast, afloat: h.lift,
      sync: function (cfg) { h.sync(cfg.mats, H.draftOf(cfg)); },
      def: { sup: {}, loads: [{ r: 'Centre column', k: 'f', v: 30e3, d: [0, 1, 0] }], g: 0 },
      text: 'The 3D Floater with its inside: the walls, flats and keel plates of its four columns, the decks, sides, web frames and bulkheads of its three pontoons and the ring frames of its columns as plates of 20 to 32 mm, ' +
        'the 600 T stiffeners and 153 face plates of the drawing as beams set off from the plates they stand on, and the three struts as beams tied to the walls they meet. It is built from a generated design of the inside of this hull, not the published one, and carries the ' + steelText() + ' t of steel of that design. ' +
        lines(level) +
        Math.round(ballast / 1e5) / 10 + ' thousand tonnes of ballast on the pontoons\' bottoms let it float at 20 m draft; Water in Parameters sets another draft, and the ballast follows it. Nothing is held fast, though Support can hold a column: each column stands on a spring for the water it pushes away as it sinks, and the three outer columns are held sideways at the fairleads by soft springs for the mooring, 75 kN/m in all. ' +
        'Each water spring sits on its column half way up the pontoons, where they join it, and is shared by the wall round the column there; on the picture it stands on two waves on the column\'s axis, and a spring from each outer column out to a hatched mark of the sea bed marks its mooring. ' +
        'A push on the centre column makes the hull drift on its mooring and tilt on its water springs, and the two checks are the balance of a body on springs. With the own weight on, the push of the water is a load too: under each column into its wall at the keel, as on the other floaters, and the rest on the pontoons\' bottoms, so the plates are not bent by the water\'s head pressing on them, and the keel plates of the drawing, which have no girders under them, are spared it. Section shows the inside. ' +
        'The floater leaves out the water that moves with the hull and the part of its stability that comes from where its weight sits, so take its tilt and its slow modes as rough.',
      checks: function (cfg, res) {
        var out = [], f = H.load(cfg, 'Centre column', 'f');
        if (!f || !H.onlyLoads(cfg, ['Centre column:f']) || H.placed(cfg) || (cfg.psup && cfg.psup.length) || Object.keys(cfg.sup).length || f.d[0] !== 0 || f.d[1] !== 1 || f.d[2] !== 0) return out;
        /* the push sits at the middle of the column's height: all of it goes to the mooring, and its moment about the fairlead level to
           the two outer columns beside it, each rising as its water spring's ring does */
        out.push({ label: 'Drift of the floater along the push', fe: h.drift(res.U), ref: f.v / (3 * H.AFLOAT.moor), unit: 'mm' });
        out.push({ label: 'Tilt of the floater: rise of the outer column behind the push over the one ahead', fe: h.rise(3, res.U) - h.rise(2, res.U), ref: h.tilt(f.v * ((GEO.zk + GEO.zt) / 2 - h.fairZ)), unit: 'mm' });
        return out;
      } };
  }
  /* the inside for the numbers of the ML Floater example: hw in mm */
  function inside(o) { return I.of({ n: o.n, hw: o.hw / 1000, D: o.D }); }
  return { build: build, hull: hull, inside: inside, lines: lines, steelText: steelText };
})(typeof FLOATMESH !== 'undefined' ? FLOATMESH : require('./inmesh3s.js'), typeof FLOATIN !== 'undefined' ? FLOATIN : require('./inside3s.js'),
  typeof FLOATSTRONG !== 'undefined' ? FLOATSTRONG : require('./instrong3s.js'), typeof FLOATWAVES !== 'undefined' ? FLOATWAVES : require('./waves3s.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FLOATINEX;
