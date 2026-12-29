/* The 3D Floater with its inside as a mesh: the plates as shell elements (a few of three corners, where straight lines meet a round
   wall), the stiffeners, face plates and struts as beams on the plates' lines, set off along their webs. Built from FLOATIN at one of
   three sizes. At Fine every stiffener has its own line, as in floatFEM's 0.8 m mesh, and the whole has no more nodes than that mesh
   (one pontoon side stiffener moves 0.19 m up onto the column flat's row, so that no thin row runs round the columns); at Normal and
   Coarse the mesh keeps every second or third line, and each stiffener between them is shared by its two neighbours in proportion, so
   its steel stays. Column 1, pontoon 1 and strut 1 are built once in their own axes and laid down three times, turned.
   With other values of the inside (FLOATIN.of) the lines stay those of the drawing at every size, whatever the number of stiffeners, and carry
   them in proportion: what changes between two floaters is then the floater and not its mesh. Another diameter of the outer columns moves the
   nodes of the finished mesh (see `widen`). No DOM. */
var FLOATMESH = (function (DRAWING, B3) {
  'use strict';
  var I = DRAWING;   // the inside at hand, set by build
  var PI = Math.PI, sqrt = Math.sqrt, abs = Math.abs, D2R = PI / 180, H = I.HULL;
  var LEVELS = [{ step: 3, h: 2.4 }, { step: 2, h: 1.6 }, { step: 1, h: 0.8 }];
  var NEAR = 0.35;   // a filled-in station closer than this part of the size to the end of a line is left out
  var FILL1 = 0.875; // at Fine, the outer columns' rows above the pontoons (no stiffener runs round there) are this far apart
  var PIECES = 12;   // a strut's pieces: its beams are cubic, so a dozen give its first bending modes
  var MATS = [0.032, 0.028, 0.020];   // the plate thicknesses: one material each

  /* ---------- nodes, elements and beams ---------- */
  /* Points a millionth of a metre apart are one node. The nodes are looked up by their place in millionths, in a table of whole numbers. */
  function Store() { this.P = []; this.K = []; this.T = new Int32Array(4096).fill(-1); }
  function slot(x, y, z, mask) { var h = Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(z, 0xC2B2AE3D); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); return (h ^ (h >>> 13)) & mask; }
  Store.prototype.find = function (x, y, z) {   // the node at these millionths, or -1
    var T = this.T, K = this.K, mask = T.length - 1, h = slot(x, y, z, mask), i;
    while ((i = T[h]) >= 0) { if (K[3 * i] === x && K[3 * i + 1] === y && K[3 * i + 2] === z) return i; h = (h + 1) & mask; }
    return -1;
  };
  Store.prototype.grow = function () {
    var T = this.T = new Int32Array(2 * this.T.length).fill(-1), K = this.K, mask = T.length - 1;
    for (var i = 0; i < K.length / 3; i++) { var h = slot(K[3 * i], K[3 * i + 1], K[3 * i + 2], mask); while (T[h] >= 0) h = (h + 1) & mask; T[h] = i; }
  };
  Store.prototype.node = function (p) {
    var kx = Math.round(p[0] * 1e6) + 0, ky = Math.round(p[1] * 1e6) + 0, kz = Math.round(p[2] * 1e6) + 0, i = this.find(kx, ky, kz), P = this.P;
    if (i >= 0) return i;
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
      if (!dx && !dy && !dz) continue;
      i = this.find(kx + dx, ky + dy, kz + dz);
      if (i >= 0 && Math.hypot(P[3 * i] - p[0], P[3 * i + 1] - p[1], P[3 * i + 2] - p[2]) < 2e-6) return i;
    }
    i = P.length / 3; P.push(p[0], p[1], p[2]); this.K.push(kx, ky, kz);
    if (2 * i >= this.T.length) this.grow();
    else { var T = this.T, mask = T.length - 1, h = slot(kx, ky, kz, mask); while (T[h] >= 0) h = (h + 1) & mask; T[h] = i; }
    return i;
  };
  Store.prototype.at = function (i) { return [this.P[3 * i], this.P[3 * i + 1], this.P[3 * i + 2]]; };

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(a) { var n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; }

  function Mesh(level) {
    this.L = level; this.S = new Store(); this.conn = []; this.emat = []; this.etag = []; this.lines = []; this.tags = []; this.tagIx = {};
    this.ties = []; this.points = {}; this.secs = {}; this.id = '1'; this.turn = function (p) { return p; };
  }
  /* The same mesh seen from axes turned about z by k times -120 degrees (k = 1, 2: columns 2 and 3): a part built in column 1's axes
     lands turned, its nodes shared with whatever already sits there. The turn is exact, so the three copies meet node for node. */
  Mesh.prototype.view = function (k) {
    var c = k ? -0.5 : 1, s = k === 1 ? -sqrt(3) / 2 : k === 2 ? sqrt(3) / 2 : 0, S = this.S, V = Object.create(this);
    var fw = function (p) { return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]; }, bw = function (p) { return [c * p[0] + s * p[1], -s * p[0] + c * p[1], p[2]]; };
    V.S = { node: function (p) { return S.node(fw(p)); }, at: function (i) { return bw(S.at(i)); } };
    V.id = String(k + 1); V.turn = fw;
    return V;
  };
  Mesh.prototype.tag = function (name) { var t = this.tagIx[name]; if (t === undefined) { t = this.tagIx[name] = this.tags.length; this.tags.push(name); } return t; };
  /* an element of three or four nodes, turned so that its normal points along `want` (a vector, or a function of its centre) */
  Mesh.prototype.elem = function (n, t, tag, want) {
    var S = this.S, p = n.map(function (q) { return S.at(q); }), nr, c;
    if (n.length === 4) nr = cross(sub(p[2], p[0]), sub(p[3], p[1])); else nr = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    c = [0, 0, 0]; p.forEach(function (q) { c[0] += q[0] / p.length; c[1] += q[1] / p.length; c[2] += q[2] / p.length; });
    var w = typeof want === 'function' ? want(c) : want;
    if (w && dot(nr, w) < 0) n = n.length === 4 ? [n[0], n[3], n[2], n[1]] : [n[0], n[2], n[1]];
    if (n.length === 3) n = [n[0], n[1], n[2], n[2]];
    this.conn.push(n[0], n[1], n[2], n[3]); this.emat.push(MATS.indexOf(t)); this.etag.push(this.tag(tag));
  };
  /* a section of the sheets, carrying w stiffeners at once */
  Mesh.prototype.sec = function (name, w) {
    var key = name + ':' + w, s = this.secs[key];
    if (s) return s;
    var T = I.SECTIONS.stiff_T, b = name === 'stiff_T' ? B3.tee(T.hw, T.tw, T.bf, T.tf) : name === 'face_plate' ? B3.flat(0.3, 0.02) : B3.tube(0.91, 0.02);
    if (w !== 1) ['A', 'Iy', 'Iz', 'J', 'Asy', 'Asz'].forEach(function (k) { b[k] *= w; });
    b.n = w; b.name = name;
    return (this.secs[key] = b);
  };
  /* a beam from node a to node b: `up` is its web's direction, and its axis is set off along it by half the plate plus its centroid */
  Mesh.prototype.beam = function (a, b, name, w, up, plateT, tag) {
    if (!(w > 1e-9) || a === b) return;
    up = this.turn(up);
    var s = this.sec(name, w), e = name === 'strut_pipe' ? 0 : plateT / 2 + s.yc, l = { kind: 'beam', a: a, b: b, sec: s, E: I.STEEL.E, nu: I.STEEL.nu, rho: I.STEEL.rho, up: up, role: tag };
    if (e) { l.off = [up[0] * e, up[1] * e, up[2] * e]; if (plateT) l.pk = MATS.indexOf(plateT); }   // pk: the thickness it stands on
    this.lines.push(l);
  };

  /* ---------- lists of positions ---------- */
  function sortU(a, tol) { a = a.slice().sort(function (p, q) { return p - q; }); var o = []; a.forEach(function (x) { if (!o.length || x - o[o.length - 1] > tol) o.push(x); }); return o; }
  /* fixed positions with the gaps between them split into n = round(gap / h) equal parts */
  function filled(fixed, h) {
    var a = sortU(fixed, 1e-9), o = [a[0]];
    for (var i = 1; i < a.length; i++) { var g = a[i] - a[i - 1], n = Math.max(1, Math.round(g / h)); for (var k = 1; k <= n; k++) o.push(k === n ? a[i] : a[i - 1] + g * k / n); }
    return o;
  }
  function norm360(a) { a %= 360; return a < 0 ? a + 360 : a; }
  /* angles round a wall of radius R: fixed ones (those within `merge` metres of arc as one; `soft` ones dropped when within `room`
     of another), the gaps split into round(arc / h) parts; sorted from 0 */
  function ring(R, fixed, soft, h, merge, room) {
    var a = sortU(fixed.map(norm360), 1e-9), k = [];
    a.forEach(function (x) { if (!k.length || (x - k[k.length - 1]) * D2R * R >= merge) k.push(x); });
    if (k.length > 1 && (360 - k[k.length - 1] + k[0]) * D2R * R < merge) k.pop();
    (soft || []).map(norm360).forEach(function (s) {
      var close = k.some(function (x) { var d = abs(x - s); d = Math.min(d, 360 - d); return d * D2R * R < room; });
      if (!close) k.push(s);
    });
    k.sort(function (p, q) { return p - q; });
    var out = [];
    k.forEach(function (x, i) {
      var y = i + 1 < k.length ? k[i + 1] : k[0] + 360, n = Math.max(1, Math.round((y - x) * D2R * R / h));
      for (var j = 0; j < n; j++) out.push(norm360(x + (y - x) * j / n));
    });
    return out.sort(function (p, q) { return p - q; });
  }
  function angIx(list, a) { a = norm360(a); for (var i = 0; i < list.length; i++) { var d = abs(list[i] - a); if (Math.min(d, 360 - d) < 1e-6) return i; } return -1; }
  function posIx(list, x) { for (var i = 0; i < list.length; i++) if (abs(list[i] - x) < 1e-6) return i; return -1; }
  /* stiffeners at `src` positions, each shared by the two `targets` around it in proportion (all to the nearest one outside them) */
  function share(targets, src) {
    return src.map(function (c) {
      if (c <= targets[0] + 1e-9) return [[0, 1]];
      if (c >= targets[targets.length - 1] - 1e-9) return [[targets.length - 1, 1]];
      for (var k = 0; k + 1 < targets.length; k++) {
        var a = targets[k], b = targets[k + 1];
        if (abs(c - a) < 1e-9) return [[k, 1]];
        if (c > a && c < b) { if (abs(c - b) < 1e-9) return [[k + 1, 1]]; return [[k, (b - c) / (b - a)], [k + 1, (c - a) / (b - a)]]; }
      }
      return [[targets.length - 1, 1]];
    });
  }
  function shareAng(targets, src) {   // the same round a wall: targets sorted angles from 0, wrapping
    return src.map(function (c) {
      c = norm360(c);
      for (var k = 0; k < targets.length; k++) {
        var a = targets[k], b = k + 1 < targets.length ? targets[k + 1] : targets[0] + 360, cc = c < a ? c + 360 : c;
        if (abs(cc - a) < 1e-7) return [[k, 1]];
        if (cc > a && cc < b) { if (abs(cc - b) < 1e-7) return [[(k + 1) % targets.length, 1]]; return [[k, (b - cc) / (b - a)], [(k + 1) % targets.length, (cc - a) / (b - a)]]; }
      }
      return [[0, 1]];
    });
  }

  /* the share of the stretch a..b that lies inside c..d */
  function cover(a, b, c, d) { return b > a ? Math.max(0, Math.min(b, d) - Math.max(a, c)) / (b - a) : 0; }
  /* How many stiffeners the stretch a..b of target line k carries. Each source stiffener is shared by its targets (`shares`), each
     along the part of its own stretch (src[s] = [from, to]) that the target line also covers (tgt[k]); a part that one target does not
     reach goes to the other one, so no steel is lost where the lines are of different lengths. */
  function carried(a, b, k, shares, src, tgt) {
    var w = 0;
    shares.forEach(function (list, s) {
      if (!list.some(function (t) { return t[0] === k; })) return;   // not a neighbour of this line
      var S = src[s], K = tgt[k];
      list.forEach(function (t) {
        if (t[0] === k) w += t[1] * cover(a, b, Math.max(S[0], K[0]), Math.min(S[1], K[1]));
        else { var O = tgt[t[0]]; if (S[0] < O[0]) w += t[1] * cover(a, b, Math.max(S[0], K[0]), Math.min(O[0], K[1])); if (S[1] > O[1]) w += t[1] * cover(a, b, Math.max(O[1], K[0]), Math.min(S[1], K[1])); }
      });
    });
    return w;
  }

  /* ---------- meshing a strip between two chains of nodes ----------
     P and Q run the same way; P[0]-Q[0] and P[end]-Q[end] close it (either may be one node). Triangles are laid along it, each new
     side the shorter of the two choices, and two in a row become a quad where the quad is well shaped. */
  function area2(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
  /* the shape of an element in the plane: 1 for a square, less as it gets worse; 0 when it is turned over or not convex.
     A triangle counts at most 0.6, so that a fair quad is taken before it. */
  function quality(pts, sg) {
    var k = pts.length, mn = 180, mx = 0;
    for (var i = 0; i < k; i++) {
      var p = pts[(i + k - 1) % k], o = pts[i], n = pts[(i + 1) % k];
      if (!(sg * area2(p, o, n) > 0)) return 0;
      var u = [p[0] - o[0], p[1] - o[1]], v = [n[0] - o[0], n[1] - o[1]];
      var ang = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))))) / D2R;
      mn = Math.min(mn, ang); mx = Math.max(mx, ang);
    }
    return k === 3 ? 0.6 * mn / 60 : Math.min(mn, 180 - mx) / 90;
  }
  /* The elements between two chains: the best path from (0, 0) to the ends, each step a triangle (one chain on by one) or a quad (both
     on by one), chosen so that the worst element is as good as can be, then with the fewest triangles. */
  function zipTris(P, Q, xy) {
    var m = P.length, n = Q.length, loop = P.concat(Q.slice().reverse()), A = 0, k, i, j;
    for (k = 0; k < loop.length; k++) { var a = xy(loop[k]), b = xy(loop[(k + 1) % loop.length]); A += a[0] * b[1] - a[1] * b[0]; }
    var sg = A >= 0 ? 1 : -1, pp = P.map(xy), qq = Q.map(xy), N = m * n;
    function score(ids, pts) {   // an element given by its nodes, or a step that adds nothing (a corner where the chains meet)
      var u = [], up = [];
      ids.forEach(function (id, q) { if (u.indexOf(id) < 0) { u.push(id); up.push(pts[q]); } });
      if (u.length < 3) return { q: Infinity, k: 0 };
      return { q: quality(up, sg), k: u.length };
    }
    /* Each side is measured once, from the chain's own nodes or across (i of P to j of Q), and so is the angle of a corner that a triangle and
       the quad share: the sums are those of quality, on the same numbers. */
    var lp = new Float64Array(m), lq = new Float64Array(n), lx = new Float64Array(N).fill(-1);
    for (i = 0; i + 1 < m; i++) lp[i] = Math.hypot(pp[i + 1][0] - pp[i][0], pp[i + 1][1] - pp[i][1]);
    for (j = 0; j + 1 < n; j++) lq[j] = Math.hypot(qq[j + 1][0] - qq[j][0], qq[j + 1][1] - qq[j][1]);
    function across(i, j) { var t = i * n + j; if (lx[t] < 0) lx[t] = Math.hypot(pp[i][0] - qq[j][0], pp[i][1] - qq[j][1]); return lx[t]; }
    function turns(p, o, q) { return sg * area2(p, o, q) > 0; }
    function corner(p, o, q, hp, hq) { return Math.acos(Math.max(-1, Math.min(1, ((p[0] - o[0]) * (q[0] - o[0]) + (p[1] - o[1]) * (q[1] - o[1])) / (hp * hq)))) / D2R; }
    /* the best way to each step so far: got, its worst quality, its triangles and the sum of its qualities, and the move that led there (1 along P, 2 along Q, 3 both) */
    var got = new Uint8Array(N), wMin = new Float64Array(N), wTri = new Int32Array(N), wSum = new Float64Array(N), way = new Uint8Array(N);
    got[0] = 1; wMin[0] = Infinity;
    function take(c, t, mv, q, k) {   // from step c to step t with an element of k nodes (0: none) and quality q
      if (!(q > 0)) return;
      var min = Math.min(wMin[c], q), tri = wTri[c] + (k === 3 ? 1 : 0), sum = wSum[c] + (k ? q : 0);
      if (got[t]) { var a = Math.round(min * 20), b = Math.round(wMin[t] * 20); if (a !== b ? a < b : tri !== wTri[t] ? tri > wTri[t] : !(sum > wSum[t])) return; }
      got[t] = 1; wMin[t] = min; wTri[t] = tri; wSum[t] = sum; way[t] = mv;
    }
    for (i = 0; i < m; i++) for (j = 0; j < n; j++) {
      var c = i * n + j, up = i + 1 < m, on = j + 1 < n, sc; if (!got[c]) continue;
      var na = P[i], nb = up ? P[i + 1] : -1, nd = Q[j], ne = on ? Q[j + 1] : -2, pa = pp[i], pb = pp[i + 1], pd = qq[j], pe = qq[j + 1];   // the four corners in turn: a, b along P, then e, d along Q
      if (na === nd || na === nb || na === ne || nb === nd || nb === ne || nd === ne) {   // the chains meet here
        if (up) { sc = score([na, nb, nd], [pa, pb, pd]); take(c, c + n, 1, sc.q, sc.k); }
        if (on) { sc = score([na, ne, nd], [pa, pe, pd]); take(c, c + 1, 2, sc.q, sc.k); }
        if (up && on) { sc = score([na, nb, ne, nd], [pa, pb, pe, pd]); take(c, c + n + 1, 3, sc.q, sc.k); }
        continue;
      }
      var ad = across(i, j), atA = -1, atD = -1, g1, g2, mn;   // atA: the angle at a from d to b, atD: at d from e to a
      if (up && turns(pd, pa, pb) && turns(pa, pb, pd) && turns(pb, pd, pa)) {
        atA = corner(pd, pa, pb, ad, lp[i]); g1 = corner(pa, pb, pd, lp[i], across(i + 1, j)); g2 = corner(pb, pd, pa, across(i + 1, j), ad);
        mn = Math.min(180, atA, g1, g2); take(c, c + n, 1, 0.6 * mn / 60, 3);
      }
      if (on && turns(pd, pa, pe) && turns(pa, pe, pd) && turns(pe, pd, pa)) {
        g1 = corner(pd, pa, pe, ad, across(i, j + 1)); g2 = corner(pa, pe, pd, across(i, j + 1), lq[j]); atD = corner(pe, pd, pa, lq[j], ad);
        mn = Math.min(180, g1, g2, atD); take(c, c + 1, 2, 0.6 * mn / 60, 3);
      }
      if (up && on && turns(pd, pa, pb) && turns(pa, pb, pe) && turns(pb, pe, pd) && turns(pe, pd, pa)) {
        if (atA < 0) atA = corner(pd, pa, pb, ad, lp[i]);
        if (atD < 0) atD = corner(pe, pd, pa, lq[j], ad);
        g1 = corner(pa, pb, pe, lp[i], across(i + 1, j + 1)); g2 = corner(pb, pe, pd, across(i + 1, j + 1), lq[j]);
        take(c, c + n + 1, 3, Math.min(Math.min(180, atA, g1, g2, atD), 180 - Math.max(0, atA, g1, g2, atD)) / 90, 4);
      }
    }
    if (!got[N - 1]) throw new Error('mesh: a strip could not be filled');
    var els = [];
    i = m - 1; j = n - 1;
    while (i || j) {   // back along the moves, each giving its element
      var mv = way[i * n + j]; if (mv & 1) i--; if (mv & 2) j--;
      var el = (mv === 1 ? [P[i], P[i + 1], Q[j]] : mv === 2 ? [P[i], Q[j + 1], Q[j]] : [P[i], P[i + 1], Q[j + 1], Q[j]]).filter(function (id, q, all) { return all.indexOf(id) === q; });
      if (el.length > 2) els.push(el);
    }
    return els.reverse();
  }
  /* a strip, cut into pieces at links (pairs of indices into P and Q that must be element sides) */
  function strip(P, Q, links, xy) {
    var cuts = [[0, 0]].concat(links || []).concat([[P.length - 1, Q.length - 1]]), out = [];
    for (var c = 0; c + 1 < cuts.length; c++) {
      var a = cuts[c], b = cuts[c + 1];
      if (b[0] === a[0] && b[1] === a[1]) continue;
      out = out.concat(zipTris(P.slice(a[0], b[0] + 1), Q.slice(a[1], b[1] + 1), xy));
    }
    return out;
  }
  /* A link inside one chain (a frame that runs from one node of Q to another): the loop it closes off is meshed on its own and Q
     takes the link as a side. Gives the new Q. */
  function shortcut(Q, a, b, xy, emit) {
    if (b < a) { var t = a; a = b; b = t; }
    var pa = xy(Q[a]), pb = xy(Q[b]), mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], m = a + 1, far = -1;
    for (var k = a + 1; k < b; k++) { var p = xy(Q[k]), dd = Math.hypot(p[0] - mid[0], p[1] - mid[1]); if (dd > far) { far = dd; m = k; } }
    var A = Q.slice(a, m + 1), B = Q.slice(m, b + 1).reverse();
    emit(strip(A, B, [], xy));
    return Q.slice(0, a + 1).concat(Q.slice(b));
  }

  /* ---------- the parts ---------- */
  /* the lines across a pontoon that carry its deck longitudinals: the drawing's 15, or every second or third of them */
  function keptU(L) { return DRAWING.longU().filter(function (u, j) { return (j + 1 - 8) % L.step === 0; }); }

  /* a column's wall: angles x rows of quads, with the vertical stiffeners shared onto its angle lines */
  function wall(M, name, c, R, TH, Z, srcAng) {
    var S = M.S, W = Z.map(function (z) { return TH.map(function (a) { return S.node([c[0] + R * Math.cos(a * D2R), c[1] + R * Math.sin(a * D2R), z]); }); });
    var out = function (p) { return [p[0] - c[0], p[1] - c[1], 0]; };
    for (var iz = 0; iz + 1 < Z.length; iz++) for (var ia = 0; ia < TH.length; ia++) {
      var ib = (ia + 1) % TH.length;
      M.elem([W[iz][ia], W[iz][ib], W[iz + 1][ib], W[iz + 1][ia]], 0.032, name + '.shell', out);
    }
    var w = TH.map(function () { return 0; });
    shareAng(TH, srcAng).forEach(function (sh) { sh.forEach(function (q) { w[q[0]] += q[1]; }); });
    TH.forEach(function (a, ia) {
      var up = [-Math.cos(a * D2R), -Math.sin(a * D2R), 0];
      for (var iz = 0; iz + 1 < Z.length; iz++) M.beam(W[iz][ia], W[iz + 1][ia], 'stiff_T', w[ia], up, 0.032, name + '.vert_stiff');
    });
    return W;
  }
  /* a ring frame: from the wall in by DEEP, one element across (the shell's membrane bends exactly in its own plane, so one is
     enough), with a face plate round its inner edge */
  function ringFrame(M, name, c, R, TH, wallRow, z) {
    var S = M.S, r = R - I.DEEP, inner = TH.map(function (a) { return S.node([c[0] + r * Math.cos(a * D2R), c[1] + r * Math.sin(a * D2R), z]); });
    for (var ia = 0; ia < TH.length; ia++) { var ib = (ia + 1) % TH.length; M.elem([wallRow[ia], wallRow[ib], inner[ib], inner[ia]], 0.020, name + '.ring', [0, 0, 1]); }
    TH.forEach(function (a, ia) {
      var b = TH[(ia + 1) % TH.length] + (ia + 1 === TH.length ? 360 : 0), am = (a + b) / 2 * D2R;
      M.beam(inner[ia], inner[(ia + 1) % TH.length], 'face_plate', 1, [-Math.cos(am), -Math.sin(am), 0], 0, name + '.face_plate');
    });
  }

  /* column 1: its wall, discs with their chords, ring frames; gives its nodes by angle and row */
  function outerColumn(M, G) {
    var L = M.L, name = 'column' + M.id, cx = -H.R, c = [cx, 0], R = H.ro, TH = G.TH1, Z = G.Z1, S = M.S;
    var W = wall(M, name, c, R, TH, Z, I.outerAngles());
    I.LEVELS.outer.rings.forEach(function (z) { ringFrame(M, name, c, R, TH, W[posIx(Z, z)], z); });
    /* the discs: strips between the kept chords, and the two pieces beyond the outermost */
    var O = G.Ukept, allO = I.longU(), d = 2 * R / Math.max(2, Math.round(2 * R / L.h));
    [['keel', H.keel, 1], ['flat', -18.25, 1], ['flat', -13.0, 1], ['top', H.top, -1]].forEach(function (disc) {
      var z = disc[1], iz = posIx(Z, z), row = W[iz], up = [0, 0, disc[2]], xy = function (n) { var p = S.at(n); return [p[0], p[1]]; };
      var wn = function (a) { var k = angIx(TH, a); if (k < 0) throw new Error('mesh: no wall line at ' + a); return row[k]; };
      function chord(o) {   // east (towards the tower) to west, at y = -o
        var hh = sqrt(R * R - o * o), e = wn(-Math.asin(o / R) / D2R), w = wn(180 + Math.asin(o / R) / D2R), out = [e];
        var xs = [];
        for (var k = Math.floor(hh / d); k >= -Math.floor(hh / d); k--) { var x = k * d; if (x < hh - NEAR * L.h && x > -hh + NEAR * L.h) xs.push(x); }
        if (!xs.length) xs.push(0);
        if (hh - xs[0] > 1.4 * d) xs.unshift((hh + xs[0]) / 2);                          // no end piece much longer than the grid
        if (xs[xs.length - 1] + hh > 1.4 * d) xs.push((xs[xs.length - 1] - hh) / 2);
        xs.forEach(function (x) { out.push(S.node([cx + x, -o, z])); });
        out.push(w); return out;
      }
      function arcNodes(a0, a1) {   // wall nodes strictly between angles a0 and a1, going from a0 the short way to a1 (a1 may be a0 +- up to 360)
        var out = [], dir = a1 > a0 ? 1 : -1;
        TH.forEach(function (a, k) {
          var t = a; while (t < Math.min(a0, a1)) t += 360; while (t > Math.max(a0, a1)) t -= 360;
          if (t > Math.min(a0, a1) + 1e-7 && t < Math.max(a0, a1) - 1e-7) out.push([t, row[k]]);
        });
        out.sort(function (p, q) { return dir * (p[0] - q[0]); });
        return out.map(function (q) { return q[1]; });
      }
      var C = O.map(chord), tag = name + '.' + disc[0], put = function (els) { els.forEach(function (n) { M.elem(n, 0.032, tag, up); }); };
      for (var j = 0; j + 1 < O.length; j++) {
        var ea = -Math.asin(O[j] / R) / D2R, eb = -Math.asin(O[j + 1] / R) / D2R, wa = 180 + Math.asin(O[j] / R) / D2R, wb = 180 + Math.asin(O[j + 1] / R) / D2R;
        var Q = [C[j][0]].concat(arcNodes(ea, eb), C[j + 1], arcNodes(wb, wa), [C[j][C[j].length - 1]]);
        put(strip(C[j], Q, [], xy));
      }
      /* beyond the first chord (towards +y) and the last (towards -y): the wall's arc from its east end round to its west end */
      var o0 = O[0], e0 = -Math.asin(o0 / R) / D2R, w0 = 180 + Math.asin(o0 / R) / D2R;
      put(strip(C[0], [C[0][0]].concat(arcNodes(e0, w0), [C[0][C[0].length - 1]]), [], xy));
      var on = O[O.length - 1], en = -Math.asin(on / R) / D2R, wn2 = -180 + Math.asin(on / R) / D2R, Cn = C[O.length - 1];
      put(strip(Cn, [Cn[0]].concat(arcNodes(en, wn2), [Cn[Cn.length - 1]]), [], xy));
      /* the chords as beams: each of the 15 shared onto the kept ones, along the stretch it covers */
      var sh = share(O, allO), half = function (o) { var e = sqrt(R * R - o * o); return [-e, e]; }, srcI = allO.map(half), tgtI = O.map(half);
      O.forEach(function (o, k) {
        var ch = C[k];
        for (var q = 0; q + 1 < ch.length; q++) {
          var x0 = S.at(ch[q])[0] - cx, x1 = S.at(ch[q + 1])[0] - cx, w = carried(Math.min(x0, x1), Math.max(x0, x1), k, sh, srcI, tgtI);
          M.beam(ch[q], ch[q + 1], 'stiff_T', w, up, 0.032, name + '.' + disc[0] + '_stiff');
        }
      });
    });
    return W;
  }

  /* the centre column: wall, ring frames, and discs of spokes round an inner ring, its core an O-grid */
  function centreColumn(M, G) {
    var L = M.L, name = 'center_column', c = [0, 0], R = H.rc, TH = G.TH0, Z = G.Z0, S = M.S, N = TH.length;
    var W = wall(M, name, c, R, TH, Z, I.centreAngles());
    I.LEVELS.centre.rings.forEach(function (z) { ringFrame(M, name, c, R, TH, W[posIx(Z, z)], z); });
    var ri = R / 2, nr = Math.max(2, Math.round((R - ri) / L.h)), spokes = G.spokes;
    [['keel', H.keel, 1], ['flat', -13.0, 1], ['top', H.top, -1]].forEach(function (disc) {
      var z = disc[1], up = [0, 0, disc[2]], tag = name + '.' + disc[0], rows = [W[posIx(Z, z)]];
      for (var k = 1; k <= nr; k++) { var r = R - (R - ri) * k / nr; rows.push(TH.map(function (a) { return S.node([r * Math.cos(a * D2R), r * Math.sin(a * D2R), z]); })); }
      for (k = 0; k < nr; k++) for (var ia = 0; ia < N; ia++) { var ib = (ia + 1) % N; M.elem([rows[k][ia], rows[k][ib], rows[k + 1][ib], rows[k + 1][ia]], 0.032, tag, up); }
      /* The core: a four-sided patch inside the inner ring, its corners on the ring's lines nearest 45, 135, 225 and 315 degrees.
         At Normal and Coarse the patch takes the ring's count and one layer of quads joins them. At Fine, where every one of the
         wall's stiffeners has its line and the ring's nodes are 0.44 m apart, the patch is ns x ns at about the size and the layer
         between is filled from both sides (a few three-corner pieces, inside the ring stiffener where the disc is calm). */
      var inner = rows[nr], a = Math.ceil(N / 4), b = N / 2 - a, i0 = 0, best = 1e9, ns = Math.max(1, Math.round(ri / L.h));
      TH.forEach(function (t, i) { var dd = abs(norm360(t - 45)); dd = Math.min(dd, 360 - dd); if (dd < best) { best = dd; i0 = i; } });
      var corner = [i0, (i0 + a) % N, (i0 + a + b) % N, (i0 + 2 * a + b) % N], hs = 0.5 * ri * Math.SQRT2, cp = corner.map(function (q) { var t = TH[q] * D2R; return [hs * Math.cos(t), hs * Math.sin(t)]; });
      var zip = L.step === 1 && a > ns, side = zip ? [ns, ns, ns, ns] : [a, b, a, b], Nq = 2 * (side[0] + side[1]), sq = [], q, i;
      for (var sd = 0; sd < 4; sd++) for (q = 0; q < side[sd]; q++) { var f = q / side[sd], p0 = cp[sd], p1 = cp[(sd + 1) % 4]; sq.push([p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f]); }
      var sqn = sq.map(function (p) { return S.node([p[0], p[1], z]); });
      if (zip) {
        var xy = function (n) { var pt = S.at(n); return [pt[0], pt[1]]; }, ringSide = [a, b, a, b];
        for (sd = 0; sd < 4; sd++) {
          var Pc = [], Qc = [];
          for (q = 0; q <= ringSide[sd]; q++) Pc.push(inner[(corner[sd] + q) % N]);
          for (q = 0; q <= ns; q++) Qc.push(sqn[(sd * ns + q) % Nq]);
          zipTris(Pc, Qc, xy).forEach(function (n) { M.elem(n, 0.032, tag, up); });
        }
      } else for (q = 0; q < N; q++) { i = (i0 + q) % N; var i2 = (i0 + q + 1) % N; M.elem([inner[i], inner[i2], sqn[(q + 1) % N], sqn[q]], 0.032, tag, up); }
      a = side[0]; b = side[1];
      /* the patch by transfinite interpolation over its four sides: (u along sides 0 and 2, v along sides 3 and 1) */
      var g = [];
      for (var v = 0; v <= b; v++) {
        g.push([]);
        for (var u = 0; u <= a; u++) {
          var bot = sq[u], top = sq[(2 * a + b - u) % Nq], lef = sq[(Nq - v) % Nq], rig = sq[a + v];
          var C00 = sq[0], C10 = sq[a], C11 = sq[a + b], C01 = sq[2 * a + b], fu = u / a, fv = v / b;
          var x = (1 - fv) * bot[0] + fv * top[0] + (1 - fu) * lef[0] + fu * rig[0] - ((1 - fu) * (1 - fv) * C00[0] + fu * (1 - fv) * C10[0] + fu * fv * C11[0] + (1 - fu) * fv * C01[0]);
          var y = (1 - fv) * bot[1] + fv * top[1] + (1 - fu) * lef[1] + fu * rig[1] - ((1 - fu) * (1 - fv) * C00[1] + fu * (1 - fv) * C10[1] + fu * fv * C11[1] + (1 - fu) * fv * C01[1]);
          g[v].push(S.node([x, y, z]));
        }
      }
      for (v = 0; v < b; v++) for (u = 0; u < a; u++) M.elem([g[v][u], g[v][u + 1], g[v + 1][u + 1], g[v + 1][u]], 0.032, tag, up);
      /* the spokes, from the inner ring to the wall, and the ring stiffener round the inner ring */
      var onSpoke = spokes.map(function () { return 0; }); shareAng(spokes, everySecond(I.centreAngles())).forEach(function (l) { l.forEach(function (s) { onSpoke[s[0]] += s[1]; }); });
      spokes.forEach(function (t, q) { var ia2 = angIx(TH, t); for (var k2 = 0; k2 < nr; k2++) M.beam(rows[k2 + 1][ia2], rows[k2][ia2], 'stiff_T', onSpoke[q], up, 0.032, tag + '_stiff'); });
      for (q = 0; q < N; q++) M.beam(inner[q], inner[(q + 1) % N], 'stiff_T', 1, up, 0.032, tag + '_stiff');
    });
    return W;
  }

  /* pontoon 1, in its own axes s, u, v: decks, sides, web frames, bulkhead, partial frames and longitudinals */
  function pontoon(M, G, W0, W1) {
    var L = M.L, name = 'pontoon' + M.id, S = M.S, w = H.pb / 2, hh = H.ph / 2, pp = I.partials(), sc = I.hubCorner(), sT = H.R;
    var P = function (s, u, v) { return [-s, -u, H.pz + v]; }, U = G.U, SS = G.SS, ZP = G.ZP, VP = ZP.map(function (z) { return z - H.pz; });
    var uA = H.rc * Math.sin(PI / 3), T60 = Math.tan(PI / 3), st = I.stations(), frames = st.map(function (s) { return { s: s, lo: 0 }; });
    frames.push({ s: pp.open.s, lo: pp.open.u - 1e-9 }, { s: pp.plate.s, lo: pp.plate.u - 1e-6 });
    function mandatory(s, u) { for (var k = 0; k < frames.length; k++) if (abs(frames[k].s - s) < 1e-6 && abs(u) >= frames[k].lo) return true; return false; }
    function wallNode(Wn, TH, Z, a, z) { var k = angIx(TH, a), r = posIx(Z, z); if (k < 0 || r < 0) throw new Error('mesh: no wall node at ' + a + ', ' + z); return Wn[r][k]; }
    var cAng = function (u) { return norm360(Math.atan2(-u, -sqrt(H.rc * H.rc - u * u)) / D2R); };   // where a line at u meets the centre wall
    var oAng = function (u) { return norm360(-Math.asin(u / H.ro) / D2R); };                         // and the outer wall
    function deck(v) {
      var z = H.pz + v, top = v > 0, lines = [];
      /* each line: its nodes from the centre to the outer column, with their s */
      U.forEach(function (u) {
        var a, sA, e, sE, au = abs(u);
        if (au >= w - 1e-9) { sA = sc; a = S.node(P(sc, u, v)); e = wallNode(W1, G.TH1, G.Z1, oAng(u), z); sE = sT; }
        else {
          if (au < uA) { sA = sqrt(H.rc * H.rc - u * u); a = wallNode(W0, G.TH0, G.Z0, cAng(u), z); } else { sA = au / T60; a = S.node(P(sA, u, v)); }
          sE = I.longTo(u); e = wallNode(W1, G.TH1, G.Z1, oAng(u), z);
        }
        var nodes = [a], ss = [sA];
        SS.forEach(function (s) { if (s > sA + 1e-9 && s < sE - 1e-9 && (mandatory(s, u) || (s - sA >= NEAR * L.h && sE - s >= NEAR * L.h))) { nodes.push(S.node(P(s, u, v))); ss.push(s); } });
        nodes.push(e); ss.push(sE);
        lines.push({ u: u, n: nodes, s: ss });
      });
      /* the boundary at the centre (seams and the centre wall's arc) and at the outer column (its arc), ordered by u */
      var startB = [], endB = [];
      lines.forEach(function (l) { if (abs(l.u) >= uA) startB.push({ u: l.u, n: l.n[0] }); });
      startB.push({ u: -uA, n: wallNode(W0, G.TH0, G.Z0, 120, z) }, { u: uA, n: wallNode(W0, G.TH0, G.Z0, 240, z) });
      G.TH0.forEach(function (a, k) { var aa = norm360(a); if (aa > 120 + 1e-7 && aa < 240 - 1e-7) startB.push({ u: -H.rc * Math.sin(aa * D2R), n: W0[posIx(G.Z0, z)][k] }); });
      G.TH1.forEach(function (a, k) { var aa = norm360(a); if (aa <= 90 + 1e-7 || aa >= 270 - 1e-7) endB.push({ u: -H.ro * Math.sin(aa * D2R), n: W1[posIx(G.Z1, z)][k] }); });
      [startB, endB].forEach(function (B) { B.sort(function (p, q) { return p.u - q.u; }); });
      function between(B, ua, ub) { return B.filter(function (q) { return q.u > ua + 1e-6 && q.u < ub - 1e-6; }).map(function (q) { return q.n; }); }
      var xy = function (n) { var p = S.at(n); return [-p[0], -p[1]]; }, up = [0, 0, top ? 1 : -1], tag = name + '.shell_' + (top ? 'top' : 'bottom');
      var put = function (els) { els.forEach(function (n) { M.elem(n, 0.028, tag, up); }); };
      for (var k = 0; k + 1 < lines.length; k++) {
        var la = lines[k], lb = lines[k + 1], Pn = la.n, cs = between(startB, la.u, lb.u), ce = between(endB, la.u, lb.u).reverse();
        var Q = [Pn[0]].concat(cs, lb.n, ce, [Pn[Pn.length - 1]]);
        var qs = [NaN].concat(cs.map(function () { return NaN; }), lb.s, ce.map(function () { return NaN; }), [NaN]), off = 1 + cs.length;
        /* a frame that the strip's inner side meets on its own: the plate partial frame from the outer wall's arc to the side */
        ce.forEach(function (n, q) {
          var sx = -S.at(n)[0], uq = -S.at(n)[1];
          if (abs(abs(lb.u) - w) < 1e-9 && abs(sx - pp.plate.s) < 1e-6 && abs(abs(uq) - pp.plate.u) < 1e-6) {
            var j = lb.s.findIndex(function (s) { return abs(s - pp.plate.s) < 1e-9; });
            if (j >= 0) { var before = Q.length; Q = shortcut(Q, off + j, off + lb.n.length + q, xy, put); var cut = before - Q.length; qs.splice(off + j + 1, cut); }
          }
        });
        var links = [];
        la.s.forEach(function (s, i) {
          if (!i || i === la.s.length - 1) return;
          for (var j = 1; j < Q.length - 1; j++) if (abs(qs[j] - s) < 1e-9 && mandatory(s, la.u) && mandatory(s, lb.u)) { links.push([i, j]); break; }
        });
        /* links from the inner side to an arc node of the same frame (the plate frame on the -u side) */
        la.s.forEach(function (s, i) {
          if (abs(s - pp.plate.s) > 1e-9 || abs(abs(la.u) - w) > 1e-9) return;
          for (var j = 1; j < Q.length - 1; j++) { var p = S.at(Q[j]); if (abs(-p[0] - pp.plate.s) < 1e-6 && abs(abs(p[1]) - pp.plate.u) < 1e-6) links.push([i, j]); }
        });
        links.sort(function (p, q) { return p[0] - q[0] || p[1] - q[1]; });
        put(strip(Pn, Q, links, xy));
      }
      /* the longitudinals: the 15 of the sheets shared onto the deck's lines, each along the stretch it covers */
      /* shared onto the inner lines only: a line where the deck meets a side already has the side's stiffness */
      var allU = I.longU(), inner = lines.slice(1, -1), sh = share(inner.map(function (l) { return l.u; }), allU), web = [0, 0, top ? -1 : 1];
      var srcI = allU.map(function (u) { return [I.longFrom(u), I.longTo(u)]; }), tgtI = inner.map(function (l) { return [l.s[0], l.s[l.s.length - 1]]; });
      inner.forEach(function (l, k) {
        for (var q = 0; q + 1 < l.n.length; q++) {
          var wt = carried(l.s[q], l.s[q + 1], k, sh, srcI, tgtI);
          M.beam(l.n[q], l.n[q + 1], 'stiff_T', wt, web, 0.028, name + '.long_stiff_' + (top ? 'top' : 'bottom'));
        }
      });
      return lines;
    }
    var D = { top: deck(hh), bot: deck(-hh) };
    function atS(lines, k, s) { var l = lines[k], j = l.s.findIndex(function (x) { return abs(x - s) < 1e-9; }); if (j < 0) throw new Error('mesh: no deck node at ' + s); return l.n[j]; }
    /* the sides: the side line's stations by the rows, from the hub corner to where the side touches the outer column */
    var allV = G.sideV, shV = share(VP.slice(1, -1), allV), sides = {};   // onto the inner rows only, as on the decks
    [[U.length - 1, 1, '+'], [0, -1, '-']].forEach(function (q) {
      var k = q[0], sg = q[1], u = sg * w, sl = D.top[k].s, tag = name + '.shell_side' + q[2], grid = [];
      if (sl.join() !== D.bot[k].s.join()) throw new Error('mesh: the two decks differ at the side');
      VP.forEach(function (v, iv) {
        grid.push(sl.map(function (s, i) {
          if (iv === 0) return D.bot[k].n[i]; if (iv === VP.length - 1) return D.top[k].n[i];
          if (i === sl.length - 1) return wallNode(W1, G.TH1, G.Z1, oAng(u), ZP[iv]);
          return S.node(P(s, u, v));
        }));
      });
      for (var iv = 0; iv + 1 < VP.length; iv++) for (var i = 0; i + 1 < sl.length; i++) M.elem([grid[iv][i], grid[iv][i + 1], grid[iv + 1][i + 1], grid[iv + 1][i]], 0.028, tag, [0, -sg, 0]);
      var webDir = [0, sg, 0];
      VP.forEach(function (v, iv) {
        var wt = 0; shV.forEach(function (list) { list.forEach(function (t) { if (t[0] + 1 === iv) wt += t[1]; }); });
        for (var i = 0; i + 1 < sl.length; i++) M.beam(grid[iv][i], grid[iv][i + 1], 'stiff_T', wt, webDir, 0.028, name + '.long_stiff_side' + q[2]);
      });
      sides[q[2]] = { grid: grid, s: sl };
    });
    function sideAt(sg, s) { var sd = sides[sg > 0 ? '+' : '-'], i = sd.s.findIndex(function (x) { return abs(x - s) < 1e-9; }); if (i < 0) throw new Error('mesh: no side node at ' + s); return sd.grid.map(function (r) { return r[i]; }); }
    /* a block of m layers between an outer edge (nodes) and an inner edge (points), straight between them */
    function block(outer, innerPts, m, tag, t, want) {
      var S2 = S, rows = [outer];
      for (var k = 1; k <= m; k++) rows.push(outer.map(function (n, i) { var p = S2.at(n), q = innerPts[i], f = k / m; return S2.node([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f]); }));
      for (k = 0; k < m; k++) for (var i = 0; i + 1 < outer.length; i++) M.elem([rows[k][i], rows[k][i + 1], rows[k + 1][i + 1], rows[k + 1][i]], t, tag, want);
      return rows;
    }
    var m = 1, a = w - I.DEEP, b = hh - I.DEEP, normS = [-1, 0, 0];
    function faceAlong(nodes, up, tag) { for (var i = 0; i + 1 < nodes.length; i++) M.beam(nodes[i], nodes[i + 1], 'face_plate', 1, up, 0, tag); }
    st.forEach(function (s, kf) {
      var botN = U.map(function (u, k) { return atS(D.bot, k, s); }), topN = U.map(function (u, k) { return atS(D.top, k, s); });
      if (kf + 1 === 6) {   // the bulkhead: the whole section, with its stiffeners on the deck lines
        var grid = VP.map(function (v, iv) { return U.map(function (u, k) { if (iv === 0) return botN[k]; if (iv === VP.length - 1) return topN[k]; if (k === 0) return sideAt(-1, s)[iv]; if (k === U.length - 1) return sideAt(1, s)[iv]; return S.node(P(s, u, v)); }); });
        for (var iv = 0; iv + 1 < VP.length; iv++) for (var k = 0; k + 1 < U.length; k++) M.elem([grid[iv][k], grid[iv][k + 1], grid[iv + 1][k + 1], grid[iv + 1][k]], 0.032, name + '.bulkhead', normS);
        var shB = share(U.slice(1, -1), I.longU());
        U.forEach(function (u, k2) { var wt = 0; shB.forEach(function (list) { list.forEach(function (t) { if (t[0] + 1 === k2) wt += t[1]; }); }); for (var iv2 = 0; iv2 + 1 < VP.length; iv2++) M.beam(grid[iv2][k2], grid[iv2 + 1][k2], 'stiff_T', wt, [-1, 0, 0], 0.032, name + '.bhd_stiff'); });
        return;
      }
      var tag = name + '.web', mapU = function (u) { return -a + (u + w) * 2 * a / (2 * w); }, mapV = function (v) { return -b + (v + hh) * 2 * b / (2 * hh); };
      var right = sideAt(1, s), left = sideAt(-1, s);
      var rb = block(botN, U.map(function (u) { return P(s, mapU(u), -b); }), m, tag, 0.020, normS);
      var rt = block(topN, U.map(function (u) { return P(s, mapU(u), b); }), m, tag, 0.020, normS);
      var rr = block(right, VP.map(function (v) { return P(s, a, mapV(v)); }), m, tag, 0.020, normS);
      var rl = block(left, VP.map(function (v) { return P(s, -a, mapV(v)); }), m, tag, 0.020, normS);
      faceAlong(rb[m], [0, 0, 1], name + '.face_plate'); faceAlong(rt[m], [0, 0, -1], name + '.face_plate');
      faceAlong(rr[m], [0, 1, 0], name + '.face_plate'); faceAlong(rl[m], [0, -1, 0], name + '.face_plate');
    });
    /* the partial frames by the outer column: an open C beside each side, and a plate from the column's wall to the side */
    [1, -1].forEach(function (sg) {
      var s = pp.open.s, u0 = pp.open.u, ks = [], tag = name + '.column_web';
      U.forEach(function (u, k) { if (sg * u >= u0 - 1e-9) ks.push(k); });
      if (sg < 0) ks.reverse();
      var mapC = function (au) { return u0 + (au - u0) * (a - u0) / (w - u0); }, mapV = function (v) { return -b + (v + hh) * 2 * b / (2 * hh); };
      var topO = ks.map(function (k) { return atS(D.top, k, s); }), botO = ks.map(function (k) { return atS(D.bot, k, s); }), side = sideAt(sg, s);
      var rt = block(topO, ks.map(function (k) { return P(s, sg * mapC(abs(U[k])), b); }), m, tag, 0.020, normS);
      var rb = block(botO, ks.map(function (k) { return P(s, sg * mapC(abs(U[k])), -b); }), m, tag, 0.020, normS);
      var rs = block(side, VP.map(function (v) { return P(s, sg * a, mapV(v)); }), m, tag, 0.020, normS);
      var inward = [0, sg, 0];   // towards the centre line (u along -y)
      faceAlong(rt.map(function (r) { return r[0]; }), inward, name + '.face_plate');
      faceAlong(rt[m], [0, 0, -1], name + '.face_plate'); faceAlong(rs[m], inward, name + '.face_plate'); faceAlong(rb[m], [0, 0, 1], name + '.face_plate');
      faceAlong(rb.map(function (r) { return r[0]; }), inward, name + '.face_plate');
      /* the plate frame: one element across, from the wall to the side */
      var sp = pp.plate.s, inner = ZP.map(function (z) { return wallNode(W1, G.TH1, G.Z1, oAng(sg * pp.plate.u), z); }), outer = sideAt(sg, sp);
      for (var iv = 0; iv + 1 < ZP.length; iv++) M.elem([inner[iv], outer[iv], outer[iv + 1], inner[iv + 1]], 0.020, tag, normS);
    });
  }

  /* strut 1: a tube from the centre column's wall to column 1's, in pieces; its ends tied to the wall nodes round them */
  function strut(M, G, W0, W1) {
    var S = M.S, z = H.strutZ, a = W0[posIx(G.Z0, z)][angIx(G.TH0, 180)], b = W1[posIx(G.Z1, z)][angIx(G.TH1, 0)], name = 'strut' + M.id;
    var pa = S.at(a), pb = S.at(b), n = PIECES, prev = a, k;
    for (k = 1; k <= n; k++) { var q = k === n ? b : S.node([pa[0] + (pb[0] - pa[0]) * k / n, pa[1] + (pb[1] - pa[1]) * k / n, z]); M.beam(prev, q, 'strut_pipe', 1, [0, 0, 1], 0, name + '.brace'); prev = q; }
    /* each end is tied to its four neighbours on the wall's lines, one each way (floatFEM's rigid spider of four) */
    [[W0, posIx(G.Z0, z), angIx(G.TH0, 180)], [W1, posIx(G.Z1, z), angIx(G.TH1, 0)]].forEach(function (e) {
      var Wn = e[0], r = e[1], c = e[2], N = Wn[r].length, centre = Wn[r][c];
      var near = [Wn[r][(c + 1) % N], Wn[r + 1][c], Wn[r][(c + N - 1) % N], Wn[r - 1][c]];
      M.ties.push({ centre: centre, nodes: near, role: name });
    });
    M.points[name] = [a, b];
    /* The fairlead sits on the wall's line at 180 degrees between two rows: what is hung on it is shared by the two nodes around it
       in proportion, so its total and its height stay. */
    var fz = H.fair.z, Z = G.Z1, r = 0; while (Z[r + 1] < fz - 1e-9) r++;
    var lo = W1[r][angIx(G.TH1, 180)], hi = W1[r + 1][angIx(G.TH1, 180)], f = (fz - Z[r]) / (Z[r + 1] - Z[r]);
    M.points['fairlead' + M.id] = { p: M.turn([-H.fair.r, 0, fz]), nodes: f < 1e-9 ? [lo] : f > 1 - 1e-9 ? [hi] : [lo, hi], w: f < 1e-9 || f > 1 - 1e-9 ? [1] : [1 - f, f] };
  }

  function everySecond(a) { return a.filter(function (x, i) { return i % 2 === 0; }); }
  /* the lines the whole mesh shares: wall angles and rows, deck lines and stations */
  function grid(L) {
    var h = L.h, R1 = H.ro, R0 = H.rc, pp = I.partials(), Uk = keptU(L), loc = L.step > 1 ? 0.8 : 0, G = { Ukept: Uk };
    G.U = sortU(Uk.concat([-H.pb / 2, H.pb / 2], L.step === 1 ? [] : [-pp.open.u, pp.open.u]), 1e-9);
    var inner = G.U.filter(function (u) { return abs(u) < H.pb / 2 - 1e-9; });   // the deck lines that meet the walls
    var ap = Math.atan2(pp.plate.u, H.R - pp.plate.s) / D2R, fixed1 = [0, 180, 90, 270, ap, -ap];
    inner.forEach(function (u) { var t = Math.asin(u / R1) / D2R; fixed1.push(-t, 180 + t); });
    G.TH1 = L.step === 1 ? DRAWING.outerAngles() : ring(R1, fixed1, loc ? [loc / R1 / D2R, -loc / R1 / D2R] : [], h, 0.04, 0.4);
    var spokes = everySecond(DRAWING.centreAngles()), fixed0 = spokes.concat([0, 120, 240, 60, 180, 300]);
    H.ang.forEach(function (ph) { inner.forEach(function (u) { if (abs(u) < R0 * Math.sin(PI / 3)) fixed0.push(ph + Math.asin(u / R0) / D2R); }); });
    var soft0 = []; if (loc) [60, 180, 300].forEach(function (a) { soft0.push(a + loc / R0 / D2R, a - loc / R0 / D2R); });
    G.TH0 = L.step === 1 ? DRAWING.centreAngles() : ring(R0, fixed0, soft0, h, 0.04, 0.4);
    if (G.TH0.length % 2) {   // the core of the discs needs an even count: split the widest gap in each third, so the three stay alike
      var wi = 0, wg = 0; G.TH0.forEach(function (a, i) { var g = (i + 1 < G.TH0.length ? G.TH0[i + 1] : G.TH0[0] + 360) - a; if (a < 120 - 1e-9 && g > wg + 1e-9) { wg = g; wi = i; } });
      var mid = G.TH0[wi] + wg / 2;
      G.TH0 = G.TH0.concat([mid, mid + 120, mid + 240].map(norm360)).sort(function (p, q) { return p - q; });
    }
    G.spokes = spokes;
    /* The pontoons' side stiffeners: at Fine each has its own row round the outer columns, and the one 0.19 m below the column
       flat's row (z -18.25) moves up onto it, so that no thin row runs round the columns; at Normal and Coarse they are shared. */
    var rowsV = DRAWING.sideV().map(function (v) { return L.step === 1 && abs(H.pz + v + 18.25) < 0.25 ? -18.25 - H.pz : v; });
    var zs = rowsV.map(function (v) { return H.pz + v; });
    G.sideV = I === DRAWING ? rowsV : I.sideV();
    /* the fairlead needs no row of its own (see strut) */
    var f1 = [H.keel, -18.25, -13, -6, 0, 1, 8, H.strutZ, H.top].concat(L.step === 1 ? zs : []).concat(loc ? [H.strutZ - loc] : []);
    G.Z1 = filled(f1, L.step === 1 ? FILL1 : h);   // at Fine every row below the pontoons' tops is fixed, so FILL1 acts above them only
    G.ZP = G.Z1.filter(function (z) { return z <= -13 + 1e-9; });
    var f0 = [H.keel, -15, -13, -10, -5, 0, 5, 10, H.strutZ, H.top].concat(loc ? [H.strutZ - loc] : []);
    G.Z0 = filled(f0, h);
    G.SS = filled([I.hubCorner()].concat(I.stations(), [pp.open.s, pp.plate.s, H.R]), h);
    return G;
  }

  /* The mesh of the whole floater: the centre column, then column, pontoon and strut 1 laid down three times, turned by 0, -120 and
     -240 degrees. Each copy sees the centre column's lines in its own axes. level: 0 Coarse, 1 Normal, 2 Fine; inside: from FLOATIN.of, the drawing when left out. */
  function build(level, inside) { I = inside || DRAWING; try { return whole(level); } finally { I = DRAWING; } }
  function whole(level) {
    var L = LEVELS[level], M = new Mesh(L), G = grid(L), W0 = centreColumn(M, G);
    [0, 1, 2].forEach(function (k) {
      var V = M.view(k), Gk = Object.create(G);
      Gk.TH0 = G.TH0.map(function (a) { return norm360(a + 120 * k); });
      var W1 = outerColumn(V, Gk);
      pontoon(V, Gk, W0, W1);
      strut(V, Gk, W0, W1);
    });
    var out = { X: Float64Array.from(M.S.P), conn: Int32Array.from(M.conn), emat: Uint8Array.from(M.emat), etag: Uint16Array.from(M.etag), tags: M.tags,
      mat: MATS.map(function (t) { return { name: 'Steel ' + Math.round(t * 1000) + ' mm', t: t, E: I.STEEL.E, nu: I.STEEL.nu, rho: I.STEEL.rho, rho0: I.STEEL.rho }; }),
      lines: M.lines, ties: M.ties, points: M.points, grid: G, level: L };
    return I.WIDE === 1 ? fullSteel(out) : widen(fullSteel(out), I.WIDE);
  }

  /* Outer columns of another diameter, f times the drawing's, on the same mesh: every node of an outer column, and of the end of its pontoon beside it, moves
     away from the column's axis or towards it in that share, level by level. The pontoon stays as wide as the column where the two meet, as in the drawing, and
     its last two bays run from there back to the width it has. So the number of parts stays, and stiffeners and frames stand further apart round a wider column.
     The densities are those of the drawing's mesh (see fullSteel): straight sides cover the same share of a round wall whatever its size. */
  function widen(m, f) {
    var X = m.X, R = H.R, s0 = I.TAPER, s1 = R - H.ro, w = sqrt(3) / 2, C = [1, -0.5, -0.5], S = [0, -w, w], i, k, moved = new Uint8Array(X.length / 3);
    function to(p) {
      var x = p[0], y = p[1]; for (k = 0; k < 3; k++) {
        var s = -(C[k] * x + S[k] * y), u = -(C[k] * y - S[k] * x); if (s <= s0 + 1e-9 || abs(u) > s) continue;
        if (s < s1) { var g = (s - s0) / (s1 - s0); s = s0 + g * (R - f * H.ro - s0); u *= 1 + (f - 1) * g; } else { s = R + f * (s - R); u *= f; }
        return [S[k] * u - C[k] * s, -C[k] * u - S[k] * s, p[2]];
      }
      return null;
    }
    m.flat = X.slice();
    for (i = 0; i < moved.length; i++) { var q = to([X[3 * i], X[3 * i + 1], X[3 * i + 2]]); if (q) { X[3 * i] = q[0]; X[3 * i + 1] = q[1]; moved[i] = 1; } }
    Object.keys(m.points).forEach(function (n) { var p = m.points[n]; if (p.p) p.p = to(p.p) || p.p; });
    m.lines.forEach(function (l) {   // a web stays square to its bar where a pontoon's side now runs at a slant
      if (!moved[l.a] && !moved[l.b]) return;
      var e = unit([X[3 * l.b] - X[3 * l.a], X[3 * l.b + 1] - X[3 * l.a + 1], X[3 * l.b + 2] - X[3 * l.a + 2]]), c = dot(l.up, e); if (abs(c) < 1e-12) return;
      l.up = unit([l.up[0] - c * e[0], l.up[1] - c * e[1], l.up[2] - c * e[2]]); if (l.off) { var d = Math.hypot(l.off[0], l.off[1], l.off[2]); l.off = [l.up[0] * d, l.up[1] * d, l.up[2] * d]; }
    });
    return m;
  }

  /* Straight-sided elements on a round plate cover a little less than the plate (and a deck that meets a round wall a little more),
     and a face plate round a ring is a little shorter than the ring. So that the mesh carries the drawing's steel at every size, each
     plate thickness and each kind of beam gets the density that makes its mass the drawing's: within 0.15 % of steel's at Fine and
     0.75 % at Coarse. Stiffness is left as it is. rho0 keeps steel's own. */
  function fullSteel(m) {
    var exact = I.drawnSteel().groups, copies = { center_column: 1, column: 3, pontoon: 3, strut: 3 }, X = m.X, ne = m.conn.length / 4;
    var want = function (tag) { var g = tag.replace(/^(column|pontoon|strut)\d\./, '$1.'); return exact[g].kg / copies[g.split('.')[0]]; };
    var P = function (i) { return [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; }, area3 = function (a, b, c) { return 0.5 * Math.hypot.apply(null, cross(sub(b, a), sub(c, a))); };
    var has = m.mat.map(function () { return 0; }), wants = m.mat.map(function () { return 0; }), seen = {};
    for (var e = 0; e < ne; e++) {
      var n = [m.conn[4 * e], m.conn[4 * e + 1], m.conn[4 * e + 2], m.conn[4 * e + 3]], k = m.emat[e], tag = m.tags[m.etag[e]];
      has[k] += m.mat[k].t * m.mat[k].rho * (area3(P(n[0]), P(n[1]), P(n[2])) + (n[2] !== n[3] ? area3(P(n[0]), P(n[2]), P(n[3])) : 0));
      if (seen[tag] === undefined) { seen[tag] = k; wants[k] += want(tag); }
      else if (seen[tag] !== k) throw new Error('mesh: ' + tag + ' has two thicknesses, so its steel cannot be set by one');
    }
    m.mat.forEach(function (q, k) { if (has[k] > 0) q.rho *= wants[k] / has[k]; });
    var roles = {};
    m.lines.forEach(function (l) { var r = roles[l.role] || (roles[l.role] = { has: 0, lines: [] }); r.has += l.rho * l.sec.A * Math.hypot.apply(null, sub(P(l.b), P(l.a))); r.lines.push(l); });
    Object.keys(roles).forEach(function (r) { var f = want(r) / roles[r].has; roles[r].lines.forEach(function (l) { l.rho *= f; }); });
    return m;
  }

  return { LEVELS: LEVELS, MATS: MATS, build: build, grid: grid, filled: filled, ring: ring, share: share, shareAng: shareAng, strip: strip, zipTris: zipTris };
})(typeof FLOATIN !== 'undefined' ? FLOATIN : require('./inside3s.js'), typeof FEM3 !== 'undefined' ? FEM3 : require('./core3d.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FLOATMESH;
