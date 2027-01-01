/* Reinforced: a stronger inside for the 3D floater w/ internal. The drawing's inside (inmesh3s.js, at Fine) stays and plates, stiffeners and brackets are added
   to it, node on node, where the drawing is overloaded under the NREL wave loads (waves3s.js); some of its plates and stiffeners are heavier. The
   outer shape stays, but for the three struts, which are wider and sit a little lower. It is a concept and not a checked design. No DOM.
     in the pontoons      a bulkhead along the middle from column to column with a pillar at every frame, one more web frame near the centre column, thicker web
                          frames with knees in the corners of their openings, plates along the seams between the pontoons, brackets where the stiffeners of
                          deck, bottom and seams end, heavier stiffeners, thicker plates beside the centre column and most of all where two pontoons meet;
     in the columns       floors between the keel plate and the plate above it, with stiffeners; an inner bottom in the centre column, a thicker wall, and
                          stiffeners across the middle of its flat; the outer walls thicker at the foot and thinner above it;
     elsewhere            plates of decks, sides, bulkheads and tops a little thinner where the drawing has steel to spare;
     at the struts        wider and thicker tubes, a ring frame and deep webs behind their ends, a thicker wall there.
   It needs the lines of the Fine mesh, where every stiffener has its own: the other two sizes have no nodes for it. */
var FLOATSTRONG = (function (I, B3) {
  'use strict';
  var PI = Math.PI, D2R = PI / 180, H = I.HULL, ANG = H.ang, RHO = I.STEEL.rho, RO = H.ro, RC = H.rc, R = H.R, S1 = R - RO, BAY = (S1 - RC) / 11, LINE = 0.78125;   // LINE: from one stiffener of a pontoon's deck to the next
  /* plates, in metres */
  var T = { middle: 0.022, middleHub: 0.060, middleEnd: 0.030, seam: 0.030, web: 0.025, knee: 0.025, bracket: 0.025, bracketOut: 0.016, floor: 0.018, floorC: 0.022, inner: 0.025, ring: 0.055, ringMid: 0.028, strutWeb: 0.040, strutWebC: 0.085, hub: 0.042, corner: 0.065,
    wallStrutC: 0.070, wallEndC: 0.100, wallStrut: 0.060, flatEnd: 0.045 };
  /* and those of the drawing that are another thickness; the walls by height, from, to, thickness */
  var PLATE = { 'pontoon.column_web': 0.025, 'pontoon.bulkhead': 0.020, 'pontoon.shell_top': 0.026, 'pontoon.shell_side+': 0.026, 'pontoon.shell_side-': 0.026, 'column.flat': 0.036, 'column.keel': 0.028, 'column.top': 0.025 };
  var WALL = { column: [[-20, -13, 0.038], [-13, -4.5, 0.030], [-4.5, 15, 0.028]], center_column: [[-20, -6, 0.052], [-6, 15, 0.046]] };
  /* T sections: web height, web, flange width, flange */
  var S = { middle: [0.25, 0.012, 0.10, 0.016], pillar: [0.40, 0.014, 0.20, 0.020], floor: [0.15, 0.010, 0.075, 0.010], core: [0.30, 0.016, 0.14, 0.022], vertC: [0.35, 0.016, 0.18, 0.025], strut: [0.35, 0.020, 0.25, 0.030], vertLow: [0.44, 0.020, 0.18, 0.038], vertMid: [0.38, 0.014, 0.16, 0.024] };
  var HEAVIER = { 'pontoon.long_stiff_top': [0.45, 0.016, 0.14, 0.032], 'pontoon.long_stiff_bottom': [0.35, 0.014, 0.15, 0.024], 'pontoon.long_stiff_side+': [0.40, 0.016, 0.12, 0.036], 'pontoon.long_stiff_side-': [0.40, 0.016, 0.12, 0.036], 'pontoon.bhd_stiff': [0.35, 0.014, 0.15, 0.022],
    'column.flat_stiff': [0.42, 0.016, 0.15, 0.030], 'column.top_stiff': [0.36, 0.016, 0.12, 0.028], 'column.keel_stiff': [0.35, 0.014, 0.12, 0.022], 'center_column.flat_stiff': [0.32, 0.022, 0.07, 0.028] };
  /* face plates: width, thickness */
  var FACE = [0.30, 0.020], FACESTRUT = [0.20, 0.090], FACEEND = [0.45, 0.100], FACEMID = [0.40, 0.035], TUBE = [1.80, 0.045];
  /* the plate each kind of stiffener stands on */
  var ON = { vert_stiff: 'shell', keel_stiff: 'keel', top_stiff: 'top', flat_stiff: 'flat', bhd_stiff: 'bulkhead', long_stiff_top: 'shell_top', long_stiff_bottom: 'shell_bottom', 'long_stiff_side+': 'shell_side+', 'long_stiff_side-': 'shell_side-' };

  /* m: what FLOATMESH.build gives at Fine. Gives the same kind of thing with the added parts. */
  function apply(m) {
    var ne0 = m.conn.length / 4, X = Array.from(m.X), conn = Array.from(m.conn), tag = [], thick = [], rho = [], lines = m.lines.map(function (l) { return Object.assign({}, l); }), e, k;
    for (e = 0; e < ne0; e++) { tag.push(m.tags[m.etag[e]]); thick.push(m.mat[m.emat[e]].t); rho.push(m.mat[m.emat[e]].rho); }
    var key = function (x, y, z) { return Math.round(x * 2e3) + ',' + Math.round(y * 2e3) + ',' + Math.round(z * 2e3); }, map = new Map();
    for (k = 0; k < X.length / 3; k++) map.set(key(X[3 * k], X[3 * k + 1], X[3 * k + 2]), k);
    function find(p) { var a = p.map(function (v) { return Math.round(v * 2e3); }); for (var i = -1; i < 2; i++) for (var j = -1; j < 2; j++) for (var q = -1; q < 2; q++) { var n = map.get((a[0] + i) + ',' + (a[1] + j) + ',' + (a[2] + q)); if (n !== undefined) return n; } return -1; }
    function must(p, what) { var i = find(p); if (i < 0) throw new Error('reinforced: no node for ' + what); return i; }
    function node(p) { var i = find(p); if (i < 0) { i = X.length / 3; X.push(p[0], p[1], p[2]); map.set(key(p[0], p[1], p[2]), i); } return i; }
    function at(i) { return [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; }
    function corners(e) { return [conn[4 * e], conn[4 * e + 1], conn[4 * e + 2], conn[4 * e + 3]]; }
    function distinct(n) { return n.filter(function (v, i) { return n.indexOf(v) === i; }); }
    function name(n) { return n.slice().sort(function (a, b) { return a - b; }).join(); }
    function pair(a, b) { return Math.min(a, b) + '_' + Math.max(a, b); }
    var have = new Set(); for (e = 0; e < ne0; e++) have.add(name(distinct(corners(e))));
    function plate(n, t, g) { n = distinct(n); if (n.length < 3) return; var q = name(n); if (have.has(q)) return; have.add(q); conn.push(n[0], n[1], n[2], n.length === 4 ? n[3] : n[2]); tag.push(g); thick.push(t); rho.push(RHO); }
    /* tp: the thickness of the plate it stands on */
    function beam(a, b, sec, up, tp, role) { lines.push({ kind: 'beam', a: a, b: b, sec: Object.assign({}, sec), E: I.STEEL.E, nu: I.STEEL.nu, rho: RHO, up: up, tp: tp, role: role }); }
    function tee(q) { return Object.assign(B3.tee(q[0], q[1], q[2], q[3]), { n: 1, name: 'stiff_T' }); }
    function flat(q) { return Object.assign(B3.flat(q[0], q[1]), { n: 1, name: 'face_plate' }); }
    function grid(cols, t, g) { for (var i = 0; i + 1 < cols.length; i++) for (var j = 0; j + 1 < cols[i].length; j++) plate([cols[i][j], cols[i + 1][j], cols[i + 1][j + 1], cols[i][j + 1]], t, g); }
    /* pontoon k's own axes: P(s, u, z) the point at s along it, u across and z up; L the way back */
    function axes(k) {
      var a = ANG[k] * D2R, c = Math.cos(a), s = Math.sin(a);
      return { P: function (S, u, z) { return [S * c - u * s, S * s + u * c, z]; }, L: function (p) { return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]]; }, u: [-s, c, 0], s: [c, s, 0] };
    }
    var byTag = {}; tag.forEach(function (g, e) { (byTag[g] = byTag[g] || []).push(e); });
    function nodesOf(g) { var z = new Set(); (byTag[g] || []).forEach(function (e) { corners(e).forEach(function (n) { z.add(n); }); }); return Array.from(z); }
    function up3(a, b) { return a - b; }
    var wall = Array.from(new Set([].concat(nodesOf('center_column.shell'), nodesOf('column1.shell'), nodesOf('column2.shell'), nodesOf('column3.shell')))), onWall = new Set(wall);
    function rowsOf(x, y) { var r = []; wall.forEach(function (i) { if (Math.hypot(X[3 * i] - x, X[3 * i + 1] - y) < 1e-3 && X[3 * i + 2] <= -13 + 1e-6) r.push(+X[3 * i + 2].toFixed(6)); }); return Array.from(new Set(r)).sort(up3); }
    /* the heights of the rows at the centre column, at an outer one and at a web frame: ten each, from -20 to -13 */
    var Zc = rowsOf(-RC, 0), Zo = rowsOf(-S1, 0), Zf = [-20, -19, 1, 2, 3, 4, 5, 6, -14, -13].map(function (v) { return v > 0 ? -19 + 5 * v / 7 : v; });
    var LAST = Zc.length - 1, face = flat(FACE), faceS = flat(FACESTRUT);

    ANG.forEach(function (_, k) {
      var Q = axes(k), p = 'pontoon' + (k + 1), set = function (g) { return nodesOf(p + g).map(function (i) { return [i, Q.L(at(i))]; }); }, top = set('.shell_top'), bot = set('.shell_bottom');
      var s0 = top.filter(function (q) { return Math.abs(q[1][1]) < 1e-4; }).map(function (q) { return q[1][0]; }).sort(up3), st = [], i;
      for (i = 1; i < 11; i++) st.push(RC + i * BAY);
      var frames = st.filter(function (_, j) { return j !== 5; });   // the sixth station is the bulkhead across
      /* one more web frame between the centre column and the first of the drawing */
      var across = Array.from(new Set(top.filter(function (q) { return Math.abs(q[1][0] - st[0]) < 1e-4; }).map(function (q) { return +q[1][1].toFixed(5); }))).sort(up3);
      var extra = s0.filter(function (s) { return s > 6 && s < 8.2 && across.every(function (u) { return find(Q.P(s, u, -13)) >= 0 && find(Q.P(s, u, -20)) >= 0; }); }).sort(function (a, b) { return Math.abs(a - 6.85) - Math.abs(b - 6.85); })[0];
      if (extra === undefined) throw new Error('reinforced: no place for the added frame');
      frames.push(extra);
      var mu = function (u) { return u * 5.25 / 6.25; }, mv = function (v) { return v * 2.5 / 3.5; }, V = Zo.map(function (z) { return z + 16.5; }), inn = function (u, v) { return node(Q.P(extra, mu(u), -16.5 + mv(v))); };
      [[across.map(function (u) { return node(Q.P(extra, u, -20)); }), across.map(function (u) { return inn(u, -3.5); }), [0, 0, 1]], [across.map(function (u) { return node(Q.P(extra, u, -13)); }), across.map(function (u) { return inn(u, 3.5); }), [0, 0, -1]],
        [V.map(function (v) { return must(Q.P(extra, 6.25, -16.5 + v), 'the frame'); }), V.map(function (v) { return inn(6.25, v); }), Q.u.map(function (v) { return -v; })], [V.map(function (v) { return must(Q.P(extra, -6.25, -16.5 + v), 'the frame'); }), V.map(function (v) { return inn(-6.25, v); }), Q.u]].forEach(function (r) {
        grid([r[0], r[1]], T.web, p + '.web'); for (var i = 0; i + 1 < r[1].length; i++) beam(r[1][i], r[1][i + 1], face, r[2], 0, p + '.face_plate');
      });
      /* the bulkhead along the middle, its rows running from those of one column to those of the other through those of the frames */
      var hold = [[s0[0], Zc]].concat(frames.map(function (s) { return [s, Zf]; }), [[st[5], Zo], [s0[s0.length - 1], Zo]]).sort(function (a, b) { return a[0] - b[0]; });
      var cols = s0.map(function (s) {
        var i = 0; while (i + 2 < hold.length && hold[i + 1][0] < s - 1e-6) i++;
        var a = hold[i], b = hold[i + 1], f = (s - a[0]) / (b[0] - a[0]);
        return a[1].map(function (z, j) { var q = Q.P(s, 0, z + (b[1][j] - z) * f); return j === 0 || j === LAST ? must(q, 'the middle bulkhead') : node(q); });
      });
      grid(cols, T.middle, p + '.cl_bulkhead');
      var bar = tee(S.middle), post = tee(S.pillar);
      for (i = 0; i + 1 < cols.length; i++) for (var j = 1; j < LAST; j++) beam(cols[i][j], cols[i + 1][j], bar, Q.u, T.middle, p + '.cl_stiff');
      frames.forEach(function (s) { var c = cols[s0.findIndex(function (v) { return Math.abs(v - s) < 1e-4; })]; for (var j = 0; j + 1 < c.length; j++) beam(c[j], c[j + 1], post, Q.u.map(function (v) { return -v; }), T.middle, p + '.pillar'); });
      /* knees in the corners of the frames' openings, and where the middle bulkhead crosses them */
      var W = V.map(mv), mid = across.findIndex(function (u) { return Math.abs(u) < 1e-4; }) + 1;
      frames.forEach(function (s) {
        [1, -1].forEach(function (sz) {
          [1, -1].forEach(function (su) {
            var c = must(Q.P(s, su * 5.25, -16.5 + sz * 2.5), 'a knee'), a = must(Q.P(s, su * mu(across[across.length - 2]), -16.5 + sz * 2.5), 'a knee'), b = must(Q.P(s, su * 5.25, -16.5 + (sz > 0 ? W[W.length - 2] : W[1])), 'a knee');
            plate([c, a, b], T.knee, p + '.knee');
            var A = at(a), B = at(b), C = at(c), m = [0, 1, 2].map(function (d) { return (A[d] + B[d]) / 2 - C[d]; }), ax = [0, 1, 2].map(function (d) { return B[d] - A[d]; }), l = Math.hypot(ax[0], ax[1], ax[2]), t = m.reduce(function (q, v, d) { return q + v * ax[d] / l; }, 0), up = m.map(function (v, d) { return v - t * ax[d] / l; }), ul = Math.hypot(up[0], up[1], up[2]);
            beam(a, b, face, up.map(function (v) { return v / ul; }), 0, p + '.face_plate');
            plate([must(Q.P(s, 0, -16.5 + sz * 2.5), 'a knee'), must(Q.P(s, su * mu(across[mid]), -16.5 + sz * 2.5), 'a knee'), must(Q.P(s, 0, sz > 0 ? Zf[7] : Zf[2]), 'a knee')], T.knee, p + '.knee');
          });
        });
      });
      /* brackets where the stiffeners of bottom and deck end on the columns' walls */
      [[T.bracket, 0, Zc], [T.bracketOut, 1, Zo]].forEach(function (w) {
        [[bot, w[2][1]], [top, w[2][LAST - 1]]].forEach(function (q) {
          Array.from(new Set(q[0].map(function (n) { return n[1][1]; }).filter(function (u) { return Math.abs(u) < 5.9 && Math.abs(Math.round(u / LINE) * LINE - u) < 1e-3; }).map(function (u) { return Math.round(u / LINE); }))).forEach(function (j) {
            if (!j) return; var u = j * LINE, l = q[0].filter(function (n) { return Math.abs(n[1][1] - u) < 1e-3; }).sort(function (a, b) { return a[1][0] - b[1][0]; }); if (!w[1] && Math.abs(u) > 4.33) return;
            var a = w[1] ? l[l.length - 1] : l[0], nx = w[1] ? l[l.length - 2] : l[1]; plate([a[0], nx[0], must([X[3 * a[0]], X[3 * a[0] + 1], q[1]], 'a bracket')], w[0], p + '.bracket');
          });
        });
      });
    });
    /* plates along the seams between two pontoons, from the centre column to the corner where their sides meet */
    var corner = RO / Math.sin(PI / 3), rs = [RC, 6 * LINE / Math.sin(PI / 3), 7 * LINE / Math.sin(PI / 3), corner], bar = tee(S.middle);
    [0, 120, 240].forEach(function (a) {
      var c = Math.cos(a * D2R), s = Math.sin(a * D2R), i, j;
      var cols = rs.map(function (r, i) { return Zc.map(function (z, j) { var q = [r * c, r * s, z + (Zo[j] - z) * (r - RC) / (corner - RC)]; return j === 0 || j === LAST || i === 0 || i === 3 ? must(q, 'a seam') : node(q); }); });
      grid(cols, T.seam, 'pontoon1.seam');
      for (i = 0; i < 3; i++) for (j = 1; j < LAST; j++) beam(cols[i][j], cols[i + 1][j], bar, [-s, c, 0], T.seam, 'pontoon1.cl_stiff');
    });
    ANG.forEach(function (_, k) {   // and brackets where the outer stiffeners of deck and bottom start on them
      var Q = axes(k), p = 'pontoon' + (k + 1);
      [['.shell_bottom', 1], ['.shell_top', LAST - 1]].forEach(function (w) {
        var set = nodesOf(p + w[0]).map(function (i) { return [i, Q.L(at(i))]; });
        [-7, -6, 6, 7].forEach(function (j) {
          var u = j * LINE, l = set.filter(function (q) { return Math.abs(q[1][1] - u) < 1e-3; }).sort(function (a, b) { return a[1][0] - b[1][0]; }), a = l[0][0], r = Math.hypot(X[3 * a], X[3 * a + 1]), z = Zc[w[1]] + (Zo[w[1]] - Zc[w[1]]) * (r - RC) / (corner - RC);
          plate([a, l[1][0], must([X[3 * a], X[3 * a + 1], z], 'a bracket of a seam')], T.bracket, p + '.bracket');
        });
      });
    });
    /* floors: plates that stand on the edges of a round keel, zs the heights of their rows */
    function edgesOf(g) { var E = new Map(); byTag[g].forEach(function (e) { var n = distinct(corners(e)); n.forEach(function (a, i) { var b = n[(i + 1) % n.length]; E.set(pair(a, b), [a, b]); }); }); return Array.from(E.values()); }
    var stood = new Set(), small = tee(S.floor);
    function stand(a, b, zs, g) {
      var t = g === 'center_column.floor' ? T.floorC : T.floor, A = at(a), B = at(b), col = function (q) { return zs.map(function (z, j) { return j ? node([q[0], q[1], z]) : find([q[0], q[1], z]); }); };
      grid([col(A), col(B)], t, g);
      [[A, B], [B, A]].forEach(function (w) {
        var P = w[0], N = w[1], c = col(P), q = c[0] + '_' + c[1], d = Math.hypot(N[0] - P[0], N[1] - P[1]); if (stood.has(q)) return; stood.add(q); if (onWall.has(c[0])) return;
        for (var j = 0; j + 1 < c.length; j++) beam(c[j], c[j + 1], small, [-(N[1] - P[1]) / d, (N[0] - P[0]) / d, 0], t, g.split('.')[0] + '.floor_stiff');
      });
    }
    (function () {   // the centre column: an inner bottom and floors under it
      var g = 'center_column.floor', zs = [Zc[0], Zc[1], Zc[2]], kn = nodesOf('center_column.keel'), E = edgesOf('center_column.keel'), r = function (i) { return Math.hypot(X[3 * i], X[3 * i + 1]); };
      byTag['center_column.keel'].forEach(function (e) { plate(corners(e).map(function (i) { return node([X[3 * i], X[3 * i + 1], zs[2]]); }), T.inner, 'center_column.inner_bottom'); });
      var ring = new Set(kn.filter(function (i) { return Math.abs(r(i) - RC / 2) < 1e-3; })), core = new Set(kn.filter(function (i) { return r(i) < RC / 2 - 1e-3; })), ribs = new Set(lines.filter(function (l) { return l.role === 'center_column.keel_stiff'; }).map(function (l) { return pair(l.a, l.b); }));
      E.forEach(function (q) { var a = q[0], b = q[1]; if ((ring.has(a) && ring.has(b)) || (core.has(a) && core.has(b)) || ribs.has(pair(a, b))) stand(a, b, zs, g); });
      var best = new Map();   // from the middle to the ring of stiffeners, the straightest edge of each point
      E.forEach(function (q) {
        var a = q[0], b = q[1]; if (core.has(b) && ring.has(a)) { a = q[1]; b = q[0]; } if (!(core.has(a) && ring.has(b))) return;
        var A = at(a), B = at(b), d = Math.hypot(B[0] - A[0], B[1] - A[1]), c = ((B[0] - A[0]) * A[0] + (B[1] - A[1]) * A[1]) / d / r(a); if (!best.has(a) || best.get(a)[1] < c) best.set(a, [b, c]);
      });
      best.forEach(function (v, a) { stand(a, v[0], zs, g); });
    })();
    ANG.forEach(function (_, k) {   // the outer columns: along every second stiffener of the keel plate, and three across
      var Q = axes(k), c = 'column' + (k + 1), g = c + '.floor', zs = [Zo[0], Zo[1], Zo[2]], E = edgesOf(c + '.keel'), nds = nodesOf(c + '.keel'), d = 2 * RO / Math.round(2 * RO / 0.8);
      var L = function (i) { var q = Q.L(at(i)); return [q[0] - R, q[1]]; }, line = function (u) { var j = Math.round(u / LINE); return Math.abs(u - j * LINE) < 1e-3 ? j : null; };
      E.forEach(function (q) { var i = line(L(q[0])[1]), j = line(L(q[1])[1]); if (i !== null && i === j && i % 2 === 0) stand(q[0], q[1], zs, g); });
      [-4, 0, 4].forEach(function (kx) {
        var on = nds.filter(function (i) { return Math.abs(L(i)[0] - kx * d) < 1e-3; }), set = new Set(on);
        E.forEach(function (q) { if (set.has(q[0]) && set.has(q[1])) stand(q[0], q[1], zs, g); });
        [1, -1].forEach(function (sg) {   // and on to the wall at both ends
          var n = on.sort(function (a, b) { return sg * (L(b)[1] - L(a)[1]); })[0], A = L(n), best = null; if (Math.hypot(A[0], A[1]) > RO - 1e-3) return;
          E.forEach(function (q) { var a = q[0], b = q[1]; if (b === n) { a = q[1]; b = q[0]; } if (a !== n) return; var B = L(b); if (Math.hypot(B[0], B[1]) < RO - 0.01) return; var v = sg * (B[1] - A[1]) / Math.hypot(B[0] - A[0], B[1] - A[1]); if (!best || v > best[1]) best = [b, v]; });
          if (best) stand(n, best[0], zs, g);
        });
      });
    });
    /* plates of another thickness than the drawing's, and the thicker ones of the pontoons beside the centre column */
    function middle(e) { var n = corners(e); return [0, 1, 2].map(function (d) { return (X[3 * n[0] + d] + X[3 * n[1] + d] + X[3 * n[2] + d] + X[3 * n[3] + d]) / 4; }); }
    tag.forEach(function (g, e) {
      var r = g.split('.')[1], q = PLATE[g.replace(/\d/, '')], c; if (r === 'web') thick[e] = T.web; if (q) thick[e] = q;
      if (/^pontoon\d\.shell_/.test(g)) { c = middle(e); if (Math.hypot(c[0], c[1]) < 10) thick[e] = T.hub; if ([0, 120, 240].some(function (a) { return Math.hypot(c[0] - corner * Math.cos(a * D2R), c[1] - corner * Math.sin(a * D2R)) < 1.3; })) thick[e] = T.corner; }
      if (r === 'cl_bulkhead') { c = middle(e); if (Math.hypot(c[0], c[1]) < RC + BAY) thick[e] = T.middleHub; else if (axes(+g.charAt(7) - 1).L(c)[0] > 43) thick[e] = T.middleEnd; }
      if (/^column\d\.flat$/.test(g)) { c = axes(+g.charAt(6) - 1).L(middle(e)); if (c[2] < -18 && c[0] > 47.5 && c[0] < 50.5 && Math.abs(c[1]) > 4.8) thick[e] = Math.max(thick[e], T.flatEnd); }   // where a side of the pontoon ends on the flat
    });
    /* stiffeners across the middle of the centre column's flat, which the drawing leaves bare: along the edges of its core and on to the ring of stiffeners round it */
    (function () {
      var g = 'center_column.flat', r = function (i) { return Math.hypot(X[3 * i], X[3 * i + 1]); }, bar = tee(S.core), best = new Map(), put = function (a, b) { if (Math.abs(X[3 * a + 2] + 13) < 1e-3) beam(a, b, bar, [0, 0, 1], thick[byTag[g][0]], g + '_core'); };
      edgesOf(g).forEach(function (q) {
        var a = q[0], b = q[1], ca = r(a) < RC / 2 - 1e-3, cb = r(b) < RC / 2 - 1e-3; if (ca && cb) { put(a, b); return; } if (cb) { a = q[1]; b = q[0]; } if (!(ca || cb) || Math.abs(r(b) - RC / 2) > 1e-3) return;
        var A = at(a), B = at(b), d = Math.hypot(B[0] - A[0], B[1] - A[1]), c = ((B[0] - A[0]) * A[0] + (B[1] - A[1]) * A[1]) / d / r(a); if (!best.has(a) || best.get(a)[1] < c) best.set(a, [b, c]);
      });
      best.forEach(function (v, a) { if (v[1] > 0.7) put(a, v[0]); });
    })();
    /* under the struts' ends: a ring frame round each column */
    var ZC = 13.787, ZO = 13.61;   // the rows of the walls the struts end on
    [['center_column', 0, 0, RC, ZC]].concat(ANG.map(function (a, k) { return ['column' + (k + 1), R * Math.cos(a * D2R), R * Math.sin(a * D2R), RO, ZO]; })).forEach(function (q) {
      var cx = q[1], cy = q[2], f = (q[3] - 1) / q[3], an = function (i) { return Math.atan2(X[3 * i + 1] - cy, X[3 * i] - cx); };
      var w = wall.filter(function (i) { return Math.abs(Math.hypot(X[3 * i] - cx, X[3 * i + 1] - cy) - q[3]) < 1e-3 && Math.abs(X[3 * i + 2] - q[4]) < 0.05; }).sort(function (a, b) { return an(a) - an(b); });
      if (w.length < 20) throw new Error('reinforced: no row for a ring frame');
      var z = X[3 * w[0] + 2], inn = w.map(function (i) { return node([cx + (X[3 * i] - cx) * f, cy + (X[3 * i + 1] - cy) * f, z]); });
      w.forEach(function (i, j) { var n = (j + 1) % w.length, m = [cx - (X[3 * inn[j]] + X[3 * inn[n]]) / 2, cy - (X[3 * inn[j] + 1] + X[3 * inn[n] + 1]) / 2], d = Math.hypot(m[0], m[1]); plate([i, w[n], inn[n], inn[j]], T.ring, q[0] + '.ring'); beam(inn[j], inn[n], faceS, [m[0] / d, m[1] / d, 0], 0, q[0] + '.face_plate'); });
    });
    /* deep webs behind the walls beside the struts' ends; the one on the strut's own line comes last, below */
    function web(col, inn, t, up, g) { grid([col, inn], t, g + '.strut_web'); for (var j = 0; j + 1 < inn.length; j++) beam(inn[j], inn[j + 1], faceS, up, 0, g + '.strut_face'); }
    function low(a, b) { return X[3 * a + 2] - X[3 * b + 2]; }
    ANG.forEach(function (a0) {
      var W = wall.filter(function (i) { return Math.abs(Math.hypot(X[3 * i], X[3 * i + 1]) - RC) < 1e-3 && X[3 * i + 2] > 10 - 1e-3; }), dg = function (i) { var d = Math.atan2(X[3 * i + 1], X[3 * i]) / D2R - a0; return d - 360 * Math.round(d / 360); };
      var near = Array.from(new Set(W.map(function (i) { return +dg(i).toFixed(3); }))).filter(function (d) { return Math.abs(d) > 0.01; });
      [1, -1].forEach(function (sg) {
        var d = near.filter(function (v) { return v * sg > 0; }).sort(function (a, b) { return Math.abs(a) - Math.abs(b); })[0], a = (a0 + d) * D2R, c = Math.cos(a), q = Math.sin(a), col = W.filter(function (i) { return Math.abs(dg(i) - d) < 0.01; }).sort(low);
        var end = nodesOf('center_column.top').filter(function (i) { var r = Math.hypot(X[3 * i], X[3 * i + 1]); return r > 3.7 && r < 4.5 && Math.abs(X[3 * i] * q - X[3 * i + 1] * c) < 1e-3 && X[3 * i] * c + X[3 * i + 1] * q > 0; })[0]; if (end === undefined) throw new Error('reinforced: no node for a web under the top plate');
        web(col, col.map(function (i, j) { return j === col.length - 1 ? end : node([4 * c, 4 * q, X[3 * i + 2]]); }), T.strutWebC, [-c, -q, 0], 'center_column');
      });
    });
    ANG.forEach(function (_, k) {
      var Q = axes(k), g = 'column' + (k + 1), W = wall.map(function (i) { return [i, Q.L(at(i))]; }).filter(function (q) { return Math.abs(Math.hypot(q[1][0] - R, q[1][1]) - RO) < 1e-3 && q[1][0] < R && q[1][2] > 8 - 1e-3; });
      var dg = function (q) { return Math.atan2(q[1][1], R - q[1][0]) / D2R; }, ds = Array.from(new Set(W.map(function (q) { return +dg(q).toFixed(3); }))).filter(function (d) { return Math.abs(d) > 0.01; }), tops = nodesOf(g + '.top').map(function (i) { return [i, Q.L(at(i))]; });
      [1, -1].forEach(function (sg) {
        var d = ds.filter(function (v) { return v * sg > 0; }).sort(function (a, b) { return Math.abs(a) - Math.abs(b); })[0], col = W.filter(function (q) { return Math.abs(dg(q) - d) < 0.01; }).sort(function (a, b) { return a[1][2] - b[1][2]; }).map(function (q) { return q[0]; }), s = R - (RO - 1) * Math.cos(d * D2R), u = (RO - 1) * Math.sin(d * D2R);
        var end = tops.map(function (q) { return [q[0], Math.hypot(q[1][0] - s, q[1][1] - u), q[1]]; }).filter(function (q) { return Math.hypot(q[2][0] - R, q[2][1]) < 5.9; }).sort(function (a, b) { return a[1] - b[1]; })[0]; if (!end || end[1] > 0.6) throw new Error('reinforced: no node for a web under the top plate');
        web(col, col.map(function (i, j) { return j === col.length - 1 ? end[0] : node(Q.P(s, u, X[3 * i + 2])); }), T.strutWeb, Q.s.slice(), g);
      });
    });
    /* the walls: by height, and thicker where the struts and the tower land */
    tag.forEach(function (g, e) {
      if (!/^(center_)?column\d?\.shell$/.test(g)) return; var c = middle(e), q;
      WALL[g.charAt(1) === 'e' ? 'center_column' : 'column'].forEach(function (w) { if (c[2] > w[0] && c[2] < w[1]) thick[e] = w[2]; });
      if (g.charAt(1) === 'e') { if (c[2] > 8) thick[e] = T.wallStrutC; if (c[2] > 10 && ANG.some(function (_, k) { var p = axes(k).L(c); return p[0] > 4.6 && Math.abs(p[1]) < 1.7; })) thick[e] = T.wallEndC; }
      else if (c[2] > 8) { q = axes(+g.charAt(6) - 1).L(c); if (q[0] < R - RO * Math.cos(50 * D2R)) thick[e] = T.wallStrut; }
    });
    /* heavier stiffeners and face plates */
    function z(l, f) { return f(X[3 * l.a + 2], X[3 * l.b + 2]); }
    function level(l, h, by) { return Math.abs(X[3 * l.a + 2] - h) < by && Math.abs(X[3 * l.b + 2] - h) < by; }
    lines.forEach(function (l) {
      if (l.kind !== 'beam') return; var part = (l.role || '').replace(/\d/, ''), r = (l.role || '').split('.'), q = HEAVIER[part], f = null, s, old = l.sec.name;
      if (part === 'center_column.vert_stiff') q = z(l, Math.min) > 5 - 1e-3 ? S.strut : S.vertC;
      else if (part === 'column.vert_stiff') {
        if (z(l, Math.max) < -13 + 1e-3) q = S.vertLow;
        else if (z(l, Math.min) > -13 - 1e-3 && z(l, Math.max) < -6 + 1e-3) q = S.vertMid;
        else if (z(l, Math.min) > 8 - 1e-3) { s = axes(+r[0].charAt(6) - 1).L(at(l.a)); if (s[0] < R - RO * Math.cos(35 * D2R)) q = S.strut; }
      } else if (part === 'column.face_plate') {
        if (level(l, 8, 0.3)) f = FACEMID;   // the ring frame the webs behind the struts' ends stand on
        else if (level(l, ZO, 0.06)) { s = [axes(+r[0].charAt(6) - 1)].map(function (Q) { var a = Q.L(at(l.a)), b = Q.L(at(l.b)); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; })[0]; if (s[0] < R && Math.abs(s[1]) < 2.5) f = FACEEND; }   // and beside the end itself
      }
      if (q) l.sec = tee(q); else if (f) l.sec = flat(f); else if (r[1] === 'brace') l.sec = Object.assign(B3.tube(TUBE[0], TUBE[1]), { n: 1 }); else return;
      l.sec.name = old;
    });
    tag.forEach(function (g, e) { if (/^column\d\.ring$/.test(g) && Math.abs(X[3 * conn[4 * e] + 2] - 8) < 0.3) thick[e] = T.ringMid; });
    /* the stiffeners on the pontoons' middle line give way to the bulkhead there */
    lines = lines.filter(function (l) { var q = /^pontoon(\d)\.long_stiff_(top|bottom)$/.exec(l.role || ''), A; if (!q) return true; A = axes(+q[1] - 1); return !(Math.abs(A.L(at(l.a))[1]) < 1e-3 && Math.abs(A.L(at(l.b))[1]) < 1e-3); });
    /* the struts sit lower, on a row of the walls with a ring frame behind it */
    var ties = m.ties.map(function (q) { return { centre: q.centre, nodes: q.nodes.slice() }; });
    ANG.forEach(function (_, k) {
      var Q = axes(k), role = 'strut' + (k + 1) + '.brace', braces = lines.filter(function (l) { return l.role === role; });
      function row(s, r, z0) {
        var ax = s === RC ? 0 : R, w = wall.map(function (i) { return [i, Q.L(at(i))]; }).filter(function (q) { return Math.abs(Math.hypot(q[1][0] - ax, q[1][1]) - r) < 1e-3; }), line = w.filter(function (q) { return Math.abs(q[1][1]) < 1e-3 && Math.abs(q[1][0] - s) < 1e-3; }).sort(function (a, b) { return a[1][2] - b[1][2]; });
        var j = line.reduce(function (b, q, i) { return Math.abs(q[1][2] - z0) < Math.abs(line[b][1][2] - z0) ? i : b; }, 0), c = line[j], lv = w.filter(function (q) { return Math.abs(q[1][2] - c[1][2]) < 1e-4 && Math.abs(q[1][0] - s) < 1; }).sort(function (a, b) { return a[1][1] - b[1][1]; }), i = lv.findIndex(function (q) { return q[0] === c[0]; });
        return { c: c[0], n: [lv[i - 1][0], lv[i + 1][0], line[j + 1][0], line[j - 1][0]] };
      }
      var ends = [row(RC, RC, ZC), row(S1, RO, ZO)], old = ends.map(function (q, j) { var s = j ? S1 : RC; return ties.filter(function (t) { var p = Q.L(at(t.centre)); return Math.abs(p[1]) < 1e-3 && Math.abs(p[0] - s) < 1e-3; })[0]; });
      if (!old[0] || !old[1]) throw new Error('reinforced: a strut has no ends');
      var was = [old[0].centre, old[1].centre], zA = X[3 * ends[0].c + 2], zB = X[3 * ends[1].c + 2], inner = new Set();
      braces.forEach(function (l) { [l.a, l.b].forEach(function (i) { if (was.indexOf(i) < 0) inner.add(i); }); }); inner.forEach(function (i) { X[3 * i + 2] = zA + (zB - zA) * (Q.L(at(i))[0] - RC) / (S1 - RC); });
      var sw = function (i) { return i === was[0] ? ends[0].c : i === was[1] ? ends[1].c : i; }; braces.forEach(function (l) { l.a = sw(l.a); l.b = sw(l.b); });
      old.forEach(function (t, j) { t.centre = ends[j].c; t.nodes = ends[j].n; });
      /* and a deep web on each strut's own line, from the ring frame of the drawing to the top plate */
      [[RC, -1, 10, 'center_column', T.strutWebC], [S1, 1, 8, 'column' + (k + 1), T.strutWeb]].forEach(function (q) {
        var col = wall.filter(function (i) { var p = Q.L(at(i)); return Math.abs(p[1]) < 1e-3 && Math.abs(p[0] - q[0]) < 1e-3 && p[2] >= q[2] - 1e-6; }).sort(low), far = function (p) { return (p[1][0] - q[0]) * q[1]; };
        var end = nodesOf(q[3] + '.top').map(function (i) { return [i, Q.L(at(i))]; }).filter(function (p) { return Math.abs(p[1][1]) < 1e-3 && far(p) > 0.5 && far(p) < 1.3; }).sort(function (a, b) { return Math.abs(far(a) - 1) - Math.abs(far(b) - 1); })[0]; if (!end) throw new Error('reinforced: no node for a web under the top plate');
        web(col, col.map(function (i, j) { return j === col.length - 1 ? end[0] : node(Q.P(q[0] + q[1], 0, X[3 * i + 2])); }), q[4], Q.s.map(function (v) { return v * q[1]; }), q[3]);
      });
    });
    /* a stiffener whose line a deep web has taken is gone */
    var taken = new Set(); tag.forEach(function (g, e) { if (/strut_web$/.test(g)) { var n = distinct(corners(e)); n.forEach(function (a, i) { taken.add(pair(a, n[(i + 1) % n.length])); }); } });
    lines = lines.filter(function (l) { return !(/(vert|top)_stiff$/.test(l.role || '') && taken.has(pair(l.a, l.b))); });

    /* every bar set off from the plate it stands on: half of the plate under this piece of it, and its own middle. Where the plate changes beside the bar, the thicker side counts */
    var most = {}, under = new Map(); tag.forEach(function (g, e) { most[g] = Math.max(most[g] || 0, thick[e]); corners(e).forEach(function (n) { var q = n + g; under.set(q, Math.max(under.get(q) || 0, thick[e])); }); });
    lines.forEach(function (l) {
      if (l.kind !== 'beam' || !l.up || l.sec.kind === 'tube') return; var r = l.role.split('.'), g = r[0] + '.' + ON[r[1]], t = Math.min(under.get(l.a + g) || 9, under.get(l.b + g) || 9), d = (l.tp !== undefined ? l.tp : !ON[r[1]] ? 0 : t < 9 ? t : most[g] || 0) / 2 + l.sec.yc;
      l.off = [l.up[0] * d, l.up[1] * d, l.up[2] * d]; delete l.pk; delete l.tp; delete l.draw;
    });
    /* one material for each thickness; the drawing's plates keep the density that makes up for the straight sides of their elements */
    var mats = [], of = {}, tags = m.tags.slice(), emat = new Uint8Array(tag.length), etag = new Uint16Array(tag.length);
    tag.forEach(function (g, e) {
      var q = thick[e] + ':' + rho[e], i = tags.indexOf(g); if (i < 0) i = tags.push(g) - 1;
      if (of[q] === undefined) { of[q] = mats.length; mats.push({ name: (rho[e] === RHO ? 'Added plates of ' : 'Plates of ') + Math.round(1e3 * thick[e]) + ' mm' + (mats.some(function (o) { return o.t === thick[e] && (o.rho === RHO) === (rho[e] === RHO); }) ? ' ' + mats.length : ''), t: thick[e], E: I.STEEL.E, nu: I.STEEL.nu, rho: rho[e], rho0: RHO, fixed: true }); }
      emat[e] = of[q]; etag[e] = i;
    });
    return { X: Float64Array.from(X), conn: Int32Array.from(conn), emat: emat, etag: etag, tags: tags, mat: mats, lines: lines, ties: ties, points: m.points, grid: m.grid, level: m.level };
  }
  return { apply: apply };
})(typeof FLOATIN !== 'undefined' ? FLOATIN : require('./inside3s.js'), typeof FEM3 !== 'undefined' ? FEM3 : require('./core3d.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FLOATSTRONG;
