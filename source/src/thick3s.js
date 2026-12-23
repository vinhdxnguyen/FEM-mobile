/* A structure of plates, given as plate elements on shared nodes, turned into solid cells: one layer of bricks (hex8) for every plate, wedges where a plate
   element has three corners, and a small core of cells along every line where three plates or more meet. No DOM. */
var FTHICK = (function () {
  'use strict';
  var BLUNT = 0.7;   // two plates that meet at less than this (radians) leave a blunt edge
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function unit(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  /* The place d nearest to nothing that lies on all the planes n . d = h as well as may be: planes that look nearly the same way count as one,
     and no corner runs out further than `far`. */
  function corner(N, H, Wt, far) {
    var A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0], w = 0, i, j, k, q;
    for (q = 0; q < N.length; q++) { for (i = 0; i < 3; i++) { b[i] += Wt[q] * H[q] * N[q][i]; for (j = 0; j < 3; j++) A[3 * i + j] += Wt[q] * N[q][i] * N[q][j]; } w += Wt[q]; }
    for (i = 0; i < 9; i++) A[i] /= w; for (i = 0; i < 3; i++) b[i] /= w;
    // the three own directions of A, by turns of Jacobi
    var V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (k = 0; k < 12; k++) { var off = 0; for (i = 0; i < 2; i++) for (j = i + 1; j < 3; j++) { var a = A[3 * i + j]; if (Math.abs(a) < 1e-15) continue; off = 1; var t = (A[4 * j] - A[4 * i]) / (2 * a), s = (t < 0 ? -1 : 1) / (Math.abs(t) + Math.sqrt(t * t + 1)), c = 1 / Math.sqrt(s * s + 1), x, y; s *= c;
      for (q = 0; q < 3; q++) { x = A[3 * q + i]; y = A[3 * q + j]; A[3 * q + i] = c * x - s * y; A[3 * q + j] = s * x + c * y; } for (q = 0; q < 3; q++) { x = A[3 * i + q]; y = A[3 * j + q]; A[3 * i + q] = c * x - s * y; A[3 * j + q] = s * x + c * y; } for (q = 0; q < 3; q++) { x = V[3 * q + i]; y = V[3 * q + j]; V[3 * q + i] = c * x - s * y; V[3 * q + j] = s * x + c * y; } } if (!off) break; }
    var d = [0, 0, 0]; for (k = 0; k < 3; k++) { var l = A[4 * k]; if (l < 0.02) continue; var p = (b[0] * V[k] + b[1] * V[3 + k] + b[2] * V[6 + k]) / l; for (i = 0; i < 3; i++) d[i] += p * V[3 * i + k]; }
    var n = Math.sqrt(dot(d, d)); if (n > far) d = [d[0] * far / n, d[1] * far / n, d[2] * far / n];
    /* where the surface folds sharply the planes may have no such place: then the way that all of them look along best, if there is one */
    var low = Infinity, h = 0; for (q = 0; q < N.length; q++) { if (!(H[q] > 0)) return d; low = Math.min(low, dot(N[q], d) / H[q]); h += H[q] / N.length; } if (low > 0.35) return d;
    var u = unit(N.reduce(function (t, m) { return [t[0] + m[0], t[1] + m[1], t[2] + m[2]]; }, [0, 0, 0])), best = u, top = -1;
    for (k = 0; k < 60; k++) { var at = 0, v = Infinity; for (q = 0; q < N.length; q++) { var z = dot(N[q], u); if (z < v) { v = z; at = q; } } if (v > top) { top = v; best = u; } var f = 0.5 / (1 + 0.2 * k); u = unit([u[0] + f * N[at][0], u[1] + f * N[at][1], u[2] + f * N[at][2]]); }
    if (!(top > Math.max(0.02, low))) return d; f = Math.min(h / Math.max(top, 0.4), far); return [best[0] * f, best[1] * f, best[2] * f];
  }

  /* o: { X: the nodes, conn: four a plate element (the last one twice for three corners), up, down: how far the wall reaches from the plane of the nodes along
     the element's normal and against it, one number each for every element }.
     Gives { X, conn: eight a cell, from: for each cell the plate element it stands for, or -1 for a cell of a core, by: for a core cell an element beside it, rooms: for each node the nodes that
     stand for it now, start: where a node's begin in it, bad: the plates that would fold }. Cells 0 .. ne - 1 are the plates in their order. */
  function thicken(o) {
    var X = o.X, c = o.conn, ne = c.length / 4, nn = X.length / 3, e, i, j, k, n, P = function (q) { return [X[3 * q], X[3 * q + 1], X[3 * q + 2]]; };
    var nc = new Uint8Array(ne), nor = [], cen = [];
    for (e = 0; e < ne; e++) { nc[e] = c[4 * e + 3] === c[4 * e + 2] ? 3 : 4; var p = [0, 1, 2, nc[e] - 1].map(function (q) { return P(c[4 * e + q]); }); nor.push(unit(nc[e] === 3 ? cross(sub(p[1], p[0]), sub(p[2], p[0])) : cross(sub(p[2], p[0]), sub(p[3], p[1])))); cen.push([0, 1, 2].map(function (q) { var s = 0; for (var h = 0; h < nc[e]; h++) s += p[h][q]; return s / nc[e]; })); }
    function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    /* the corners by node: every one has two sides, up and down, numbered 2 (4 e + k) and one more */
    var cnt = new Int32Array(nn + 1), at; for (e = 0; e < ne; e++) for (k = 0; k < nc[e]; k++) cnt[c[4 * e + k] + 1]++; for (i = 0; i < nn; i++) cnt[i + 1] += cnt[i];
    at = cnt.slice(); var inc = new Int32Array(cnt[nn]); for (e = 0; e < ne; e++) for (k = 0; k < nc[e]; k++) inc[at[c[4 * e + k]]++] = 4 * e + k;
    var par = new Int32Array(8 * ne), tied = [], blunt = new Map(), tails = []; for (i = 0; i < par.length; i++) par[i] = i; for (i = 0; i < nn; i++) tied.push([]); var root = function (q) { while (par[q] !== q) q = par[q] = par[par[q]]; return q; }, one = function (a, b) { a = root(a); b = root(b); if (a !== b) par[Math.max(a, b)] = Math.min(a, b); };
    /* the lines between nodes, with the plates on them in the order they stand round the line */
    var lines = new Map(); for (e = 0; e < ne; e++) for (k = 0; k < nc[e]; k++) { var a = c[4 * e + k], b = c[4 * e + (k + 1) % nc[e]], key = Math.min(a, b) * nn + Math.max(a, b), l = lines.get(key); if (!l) lines.set(key, l = []); l.push(4 * e + k); }
    var joints = [], open = 0;
    lines.forEach(function (l, key) {
      if (l.length < 2) { open++; return; } var a = Math.floor(key / nn), b = key % nn, ax = unit(sub(P(b), P(a))), u = null, v = null;
      var S = l.map(function (q) {
        var e = q >> 2, k = q & 3, same = c[4 * e + k] === a, k2 = (k + 1) % nc[e], w = sub(cen[e], P(a)), h = dot(w, ax); w = unit([w[0] - h * ax[0], w[1] - h * ax[1], w[2] - h * ax[2]]); if (!u) { u = w; v = cross(ax, u); }
        // turning about the line from this plate on, the side met first: its up side where the turn goes along its normal
        return { a: Math.atan2(dot(w, v), dot(w, u)), ahead: dot(nor[e], cross(ax, w)) > 0 ? 0 : 1, ka: 2 * (4 * e + (same ? k : k2)), kb: 2 * (4 * e + (same ? k2 : k)), e: e };
      }).sort(function (x, y) { return x.a - y.a; }), m = S.length;
      for (var i = 0; i < m; i++) {
        var s = S[i], t = S[(i + 1) % m], gap = i + 1 < m ? t.a - s.a : t.a - s.a + 2 * Math.PI;
        if (m === 2 && gap > 2 * Math.PI - BLUNT) { var into2 = unit([0, 1, 2].map(function (h) { return cen[s.e][h] + cen[t.e][h] - X[3 * a + h] - X[3 * b + h]; })); [a, b].forEach(function (h) { blunt.set(h, (blunt.get(h) || [0, 0, 0]).map(function (v, i) { return v + into2[i]; })); }); tails.push([s, t]); continue; }   // two plates that close up on each other, as at the tail of a blade: the edge is left blunt, each keeps its own outer corner, and a core like the glue there joins them
        tied[a].push([s.ka + s.ahead, t.ka + 1 - t.ahead, ax, b]); tied[b].push([s.kb + s.ahead, t.kb + 1 - t.ahead, [-ax[0], -ax[1], -ax[2]], a]);
      }
      if (m > 2) joints.push({ a: a, b: b, S: S });
    });
    /* The sides that look into one room are one. Where a plate ends in the middle of others, the room runs round its end and has both its sides: it is cut
       in two on the far side of the end, and the slit that opens there is filled afterwards. */
    var slits = [];
    for (n = 0; n < nn; n++) {
      var T = tied[n], join = function () { for (var i = cnt[n]; i < cnt[n + 1]; i++) par[2 * inc[i]] = 2 * inc[i], par[2 * inc[i] + 1] = 2 * inc[i] + 1; T.forEach(function (q) { one(q[0], q[1]); }); }; join();
      for (var guard = 0; guard < 8; guard++) {
        var bad = -1; for (i = cnt[n]; i < cnt[n + 1] && bad < 0; i++) if (root(2 * inc[i]) === root(2 * inc[i] + 1)) bad = inc[i]; if (bad < 0) break;
        var into = unit(sub(cen[bad >> 2], P(n))), cut = -1, least = Infinity, rr = root(2 * bad); T.forEach(function (q, i) { if (root(q[0]) !== rr) return; var v = dot(q[2], into); if (v < least) { least = v; cut = i; } }); if (cut < 0) break;
        slits.push({ n: n, a: T[cut][0], b: T[cut][1], to: T[cut][3] }); T.splice(cut, 1); join();
      }
    }
    /* one node for every room between the plates round a node */
    var id = new Int32Array(8 * ne).fill(-1), NX = [], start = new Int32Array(nn + 1), rooms = [], pinched = 0;
    for (n = 0; n < nn; n++) {
      start[n] = rooms.length; var R = new Map(), far = 0, size = Infinity;
      for (i = cnt[n]; i < cnt[n + 1]; i++) { e = inc[i] >> 2; k = inc[i] & 3; far = Math.max(far, o.up[e], o.down[e]);
        var p0 = P(n), pa = sub(P(c[4 * e + (k + 1) % nc[e]]), p0), pb = sub(P(c[4 * e + (k + nc[e] - 1) % nc[e]]), p0), wide = Math.acos(Math.max(-1, Math.min(1, dot(unit(pa), unit(pb)))));
        if (root(2 * inc[i]) === root(2 * inc[i] + 1)) pinched++;
        for (j = 0; j < 2; j++) { var r = root(2 * inc[i] + j), g = R.get(r); if (!g) R.set(r, g = { N: [], H: [], W: [], S: [] }); g.N.push(j ? [-nor[e][0], -nor[e][1], -nor[e][2]] : nor[e]); g.H.push(j ? o.down[e] : o.up[e]); g.W.push(wide); g.S.push(2 * inc[i] + j); } }
      var core = null; if (blunt.has(n)) R.forEach(function (g) { if (!core || g.N.length > core.N.length) core = g; });   // at a blunt edge the room inside comes first, the outer corners a wall's thickness from it
      if (core) { var inw = unit(blunt.get(n)); core.d = [far / 2 * inw[0], far / 2 * inw[1], far / 2 * inw[2]]; }
      R.forEach(function (g) { var d = g.d || corner(g.N, g.H, g.W, 3 * far); if (core && g !== core && g.S.length < core.S.length) { d = [0, 0, 0]; g.S.forEach(function (s) { var e = s >> 3, t = (o.up[e] + o.down[e]) * (s & 1 ? -0.5 : 0.5) / g.S.length; for (var k = 0; k < 3; k++) d[k] += t * nor[e][k]; }); }
        g.S.forEach(function (s) {   // not further into a narrow plate than a third of its width
          var e = s >> 3, k = (s >> 1) & 3, z = P(n); [(k + 1) % nc[e], (k + nc[e] - 1) % nc[e]].forEach(function (h) { var w = sub(P(c[4 * e + h]), z), l = Math.sqrt(dot(w, w)), v = dot(d, w) / l, m = v - l / 3; if (m > 0) for (var q = 0; q < 3; q++) d[q] -= m * w[q] / l; });
        });
        var q = NX.length / 3; NX.push(X[3 * n] + d[0], X[3 * n + 1] + d[1], X[3 * n + 2] + d[2]); rooms.push(q); g.S.forEach(function (s) { id[s] = q; }); });
    }
    start[nn] = rooms.length;
    var out = [], from = [], by = [];
    for (e = 0; e < ne; e++) { for (j = 1; j >= 0; j--) for (k = 0; k < 4; k++) out.push(id[2 * (4 * e + Math.min(k, nc[e] - 1)) + j]); from.push(e); by.push(e); }
    /* the cores along the lines where plates meet, and what is left at the nodes where such lines meet */
    var ends = new Map(), dropped = 0;
    function row(a, e) {   // a core that is folded or as good as flat is left out: it is no larger than the walls are thick
      if (new Set(a).size < 4 || !stands(a)) { dropped++; return; } for (var q = 0; q < 8; q++) out.push(a[q]); from.push(-1); by.push(e); }
    var AT = [[0, 1, 3, 4], [1, 2, 0, 5], [2, 3, 1, 6], [3, 0, 2, 7], [4, 7, 5, 0], [5, 4, 6, 1], [6, 5, 7, 2], [7, 6, 4, 3]];
    function stands(a, least) {
      var p = a.map(function (v) { return [NX[3 * v], NX[3 * v + 1], NX[3 * v + 2]]; });
      return AT.every(function (r) { var o = a[r[0]], z = r.slice(1).map(function (i) { return a[i]; }); if (z.indexOf(o) >= 0 || z[0] === z[1] || z[1] === z[2] || z[0] === z[2]) return true; var u = z.map(function (v, i) { return sub(p[r[i + 1]], p[r[0]]); }); return dot(cross(u[0], u[1]), u[2]) > (least || 2e-3) * Math.sqrt(dot(u[0], u[0]) * dot(u[1], u[1]) * dot(u[2], u[2])); });
    }
    function same(a, b) { return a.length === b.length && a.every(function (q) { return b.indexOf(q) >= 0; }); }
    joints.forEach(function (J) {
      // the rooms in turn round the line at both ends, seen along it from a to b
      var A = J.S.map(function (s) { return id[s.ka + s.ahead]; }), B = J.S.map(function (s) { return id[s.kb + s.ahead]; }), m = A.length, e = J.S[0].e;
      if (m === 4) row(A.concat(B), e); else for (var i = 1; i + 1 < m; i++) row([A[0], A[i], A[i + 1], A[i + 1], B[0], B[i], B[i + 1], B[i + 1]], e);
      [[J.a, A, 1], [J.b, B, -1]].forEach(function (t) { var u = t[1].filter(function (q, i, l) { return l.indexOf(q) === i; }); if (u.length < 3) return; if (t[2] < 0) u = u.slice().reverse(); var l = ends.get(t[0]); if (!l) ends.set(t[0], l = { F: [], e: e }); l.F.push(u); });
    });
    tails.forEach(function (t) {
      var s = t[0], u = t[1], w = function (k) { var m = id[s[k] + 1 - s.ahead], a = id[s[k] + s.ahead], b = id[u[k] + 1 - u.ahead]; return [m, a, b, b]; }, A = w('ka'), B = w('kb'); if (A[1] === A[2] && B[1] === B[2]) return; if (B[1] === B[2]) { var C = A; A = B; B = C; } if (A[1] === A[2]) { solid([A[0], B[0], B[1], A[1]], B[2], s.e); return; }   // where the tail opens out, the core runs to a point
      row(stands(A.concat(B)) ? A.concat(B) : B.concat(A), s.e);
    });
    ends.forEach(function (q, n) {   // the faces that close the cores' ends, each seen from inside the rest of the node: two that are one and the same leave nothing between them
      var F = q.F.filter(function (f, i) { return !q.F.some(function (g, j) { return j !== i && same(f, g); }); }); if (F.length < 3) return;
      var all = []; F.forEach(function (f) { f.forEach(function (v) { if (all.indexOf(v) < 0) all.push(v); }); }); var quads = F.filter(function (f) { return f.length === 4; }), tris = F.filter(function (f) { return f.length === 3; });
      if (all.length === 8 && quads.length === 6) {   // a brick: a face and the corners over it
        var f = quads[0], over = f.map(function (v, i) { var w = -1; quads.forEach(function (g) { var j = g.indexOf(v); if (g === f || j < 0) return; [g[(j + 1) % 4], g[(j + 3) % 4]].forEach(function (z) { if (f.indexOf(z) < 0) w = z; }); }); return w; });
        if (over.indexOf(-1) < 0) { row(turnOver(f, over), q.e); return; }
      }
      var m = [0, 0, 0]; all.forEach(function (v) { for (var d = 0; d < 3; d++) m[d] += NX[3 * v + d] / all.length; }); var mid = NX.length / 3, had = out.length; NX.push(m[0], m[1], m[2]);
      F.forEach(function (f) { for (var i = 1; i + 1 < f.length; i++) { var g = f.length === 4 ? f : [f[0], f[i], f[i + 1]], b = g.map(function (v) { return [NX[3 * v] - m[0], NX[3 * v + 1] - m[1], NX[3 * v + 2] - m[2]]; }); var vol = dot(cross(b[0], b[1]), b[2]) + (g.length === 4 ? dot(cross(b[0], b[2]), b[3]) : 0); if (vol > 0) g = g.slice().reverse(); else vol = -vol; if (vol > 1e-12 * 1) { row(g.length === 4 ? [g[0], g[1], g[2], g[3], mid, mid, mid, mid] : [g[0], g[1], g[2], g[2], mid, mid, mid, mid], q.e); } if (f.length === 4) break; } });
      if (out.length === had) NX.length -= 3;
    });
    /* the slits: from a cut room to the next node behind the plate's end, a pyramid on the face of the plate at one side */
    slits.forEach(function (q) {
      var p = id[q.a], r = id[q.b]; if (p === r) return; var e = q.a >> 3, k = (q.a >> 1) & 3, j = q.a & 1, w = c[4 * e + (k + 1) % nc[e]] === q.to ? (k + 1) % nc[e] : (k + nc[e] - 1) % nc[e];
      solid([p, id[2 * (4 * e + w) + j], id[2 * (4 * e + w) + 1 - j], id[2 * (4 * e + k) + 1 - j]], r, e);
    });
    function solid(f, top, e) { var p = f.map(function (v) { return [NX[3 * v] - NX[3 * top], NX[3 * v + 1] - NX[3 * top + 1], NX[3 * v + 2] - NX[3 * top + 2]]; }), vol = dot(cross(p[0], p[1]), p[2]) + dot(cross(p[0], p[2]), p[3]); if (new Set(f.concat(top)).size < 5) return; if (vol > 0) f = f.slice().reverse(); row(f.concat([top, top, top, top]), e); }
    function turnOver(f, g) { var p = function (v) { return [NX[3 * v], NX[3 * v + 1], NX[3 * v + 2]]; }, o = p(f[0]); return dot(cross(sub(p(f[1]), o), sub(p(f[3]), o)), sub(p(g[0]), o)) > 0 ? f.concat(g) : f.slice().reverse().concat(g.slice().reverse()); }
    var bad = []; for (e = 0; e < ne; e++) if (!stands(out.slice(8 * e, 8 * e + 8), 0.02)) bad.push(e);   // plates that fold as they are thickened
    return { bad: bad, X: Float64Array.from(NX), conn: Int32Array.from(out), from: Int32Array.from(from), by: Int32Array.from(by), rooms: Int32Array.from(rooms), start: start, joints: joints.length, open: open, pinched: pinched, dropped: dropped };
  }
  /* A skin of faces (X, conn as in shape3s.js) without those that would fold as walls of thickness t: { X, conn, out: how many were left out }. */
  function clean(X, conn, t) {
    var c = Array.from(conn), n = 0;
    for (var k = 0; k < 6; k++) {
      var h = new Float64Array(c.length / 4).fill(t / 2), b = thicken({ X: X, conn: c, up: h, down: h }).bad; if (!b.length) break;
      var bad = new Set(b); c = c.filter(function (v, i) { return !bad.has(i >> 2); }); n += b.length;
    }
    /* what hangs on the rest by no side, or is a scrap of it, goes too */
    var m = c.length / 4, par = [], side = new Map(), size = new Map(), r, e; function root(q) { while (par[q] !== q) q = par[q] = par[par[q]]; return q; } for (e = 0; e < m; e++) par.push(e);
    for (e = 0; e < m; e++) for (k = 0; k < 4; k++) { var a = c[4 * e + k], d = c[4 * e + (k + 1) % 4]; if (a === d) continue; var key = Math.min(a, d) * 1e7 + Math.max(a, d), f = side.get(key); if (f === undefined) side.set(key, e); else { a = root(e); d = root(f); par[Math.max(a, d)] = Math.min(a, d); } }
    for (e = 0; e < m; e++) { r = root(e); size.set(r, (size.get(r) || 0) + 1); } c = c.filter(function (v, i) { var s = size.get(root(i >> 2)) >= 0.01 * m; if (!s && !(i & 3)) n++; return s; });
    var id = new Int32Array(X.length / 3).fill(-1), P = [], q = c.map(function (v) { if (id[v] < 0) { id[v] = P.length / 3; P.push(X[3 * v], X[3 * v + 1], X[3 * v + 2]); } return id[v]; });
    return { X: Float64Array.from(P), conn: Int32Array.from(q), out: n };
  }

  /* The faces of a skin in sheets: two faces on one side belong together where they turn by less than `angle`. The numbers of the faces of each sheet. */
  function sheets(X, conn, angle) {
    var ne = conn.length / 4, N = [], par = [], first = new Map(), e, k, out = [], at = new Map(), least = Math.cos(angle); function root(q) { while (par[q] !== q) q = par[q] = par[par[q]]; return q; }
    for (e = 0; e < ne; e++) { var p = [0, 1, 2, 3].map(function (q) { var n = 3 * conn[4 * e + q]; return [X[n], X[n + 1], X[n + 2]]; }); N.push(unit(cross([p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]], [p[3][0] - p[1][0], p[3][1] - p[1][1], p[3][2] - p[1][2]]))); par.push(e); }
    for (e = 0; e < ne; e++) for (k = 0; k < 4; k++) { var a = conn[4 * e + k], b = conn[4 * e + (k + 1) % 4]; if (a === b) continue; var key = Math.min(a, b) * 1e7 + Math.max(a, b), f = first.get(key); if (f === undefined) first.set(key, e); else if (dot(N[e], N[f]) > least) { a = root(e); b = root(f); if (a !== b) par[Math.max(a, b)] = Math.min(a, b); } }
    for (e = 0; e < ne; e++) { var r = root(e); if (!at.has(r)) { at.set(r, out.length); out.push([]); } out[at.get(r)].push(e); }
    return out;
  }

  /* ---------- a shell model of core3s.js as one of solid cells ----------
     The same structure, loads and holds: the plates become cells; a beam sits on the nodes that now stand for its two (`on`); a mass or a spring is shared by them. A node that
     only beams have cannot turn any more, so four nodes held apart by stiff rods stand for it. Links, which tie the end of a beam to the wall round it, become seats: the beam
     sits on all their nodes. Gives { model, cells: what thicken gives, on: for each node of the shell those that stand for it, force(F): loads over the shell's unknowns, six a node,
     on the cells' nodes, move(U): the other way, movements and turns of the shell's nodes, hold(fix) }. */
  var GLUE = { E: 4e9, nu: 0.35, rho: 1200 };   // what joins the parts of a layered blade
  var HOLD = 0.25, STAR = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  function solidOf(m, F) {
    var pairs = [], ne = m.conn.length / 4, nn = m.X.length / 3, up = new Float64Array(ne), down = new Float64Array(ne), e, i, j, k, lam = m.lam || null;
    for (e = 0; e < ne; e++) { var li = lam && lam.of[e] ? lam.of[e] - 1 : -1, z = li < 0 ? 0 : lam.mid[li]; up[e] = (li < 0 ? m.mat[m.emat ? m.emat[e] : 0].t : lam.t[li]) / 2 + z; down[e] = up[e] - 2 * z; }
    var s = thicken({ X: m.X, conn: m.conn, up: up, down: down }), X = Array.from(s.X), nc = s.conn.length / 8, on = [], lines = [], points = [], hub = {}, count = {};
    for (i = 0; i < nn; i++) on.push(Array.from(s.rooms.subarray(s.start[i], s.start[i + 1])));
    var links = (m.lines || []).filter(function (l) { return l.kind === 'link'; }), rest = (m.lines || []).filter(function (l) { return l.kind !== 'link'; });
    links.forEach(function (l) { [l.a, l.b].forEach(function (n) { count[n] = (count[n] || 0) + 1; }); });
    links.forEach(function (l) { var c = count[l.a] >= count[l.b] ? l.a : l.b; (hub[c] = hub[c] || []).push(c === l.a ? l.b : l.a); });   // the links gather round the node they share
    for (i = 0; i < nn; i++) if (!on[i].length) {   // a node of beams alone
      var q = X.length / 3; STAR.forEach(function (v) { X.push(m.X[3 * i] + HOLD * v[0], m.X[3 * i + 1] + HOLD * v[1], m.X[3 * i + 2] + HOLD * v[2]); });
      on[i] = [q, q + 1, q + 2, q + 3]; for (j = 0; j < 4; j++) for (k = j + 1; k < 4; k++) lines.push({ kind: 'rod', a: q + j, b: q + k, A: 0.05, E: 2e11, rho: 0, inside: true });
    }
    var sit = on.map(function (l, i) { return hub[i] ? hub[i].reduce(function (a, o) { return a.concat(on[o]); }, l).slice(0, 10) : l; });
    rest.forEach(function (l) {
      var o = Object.assign({}, l), at = l.off ? on : sit; pairs.push([l, o]); var A = at[l.a], B = at[l.b]; if (l.kind === 'beam') { o.on = [A, B]; if (A.length > 2 && B.length > 2 && !l.off) o.whole = true; } o.a = A[0]; o.b = B[0]; lines.push(o);
    });
    function spots() { points.length = 0; (m.points || []).forEach(function (p) {
      var l = on[p.n], n = l.length; l.forEach(function (q, h) { var o = Object.assign({}, p, { n: q }); delete o.I; if (p.m) o.m = p.m / n; if (p.k !== undefined && p.k !== null) o.k = typeof p.k === 'number' ? p.k / n : [p.k[0] / n, p.k[1] / n, p.k[2] / n]; if (h) { delete o.sign; delete o.at; delete o.out; o.inside = true; } points.push(o); });
    }); }
    spots();
    var nm = m.mat.length, emat = new Uint8Array(nc), mid = new Int32Array(12 * nc), mats = m.mat.map(function (q) { return Object.assign({}, q, { wall: true, t: 0 }); }).concat(m.mat.map(function (q) { return Object.assign({}, q, lam ? GLUE : {}, { name: q.name + ', joints', t: 0 }); }));
    for (e = 0; e < nc; e++) { emat[e] = (m.emat ? m.emat[s.by[e]] : 0) + (s.from[e] < 0 ? nm : 0); mid.fill(s.conn[8 * e], 12 * e, 12 * e + 12); }
    var model = { kind: 'solid', X: Float64Array.from(X), conn: s.conn, mid: mid, nc: X.length / 3, emat: emat, mat: mats, lines: lines, points: points };
    if (lam) { var L = model.lam = { of: new Uint32Array(nc), n: lam.n, sets: Float64Array.from(lam.sets), rec: lam.rec, t: lam.t, mid: lam.mid, serial: lam.serial }; L.of.set(lam.of); layers(); }
    function layers() { L.sets.set(lam.sets); L.rec = lam.rec; L.serial = lam.serial; for (var i = 0; i < lam.n; i++) about(L.sets, 20 * i, lam.mid[i]); }
    var T = on.map(function (l) { return F.seat(model.X, l).T; });
    function each(i, r, f) { on[i].forEach(function (q, h) { for (var d = 0; d < 3; d++) f(3 * q + d, T[i][r][3 * h + d]); }); }
    /* the shell's materials, water and masses as they stand now, taken over: the thicknesses stay those it was made with */
    function sync() {
      m.mat.forEach(function (q, i) { [0, nm].forEach(function (o) { if (o && lam) return; ['E', 'nu', 'rho'].forEach(function (k) { mats[i + o][k] = q[k]; }); }); }); model.mat = mats;
      pairs.forEach(function (p) { ['E', 'nu', 'rho', 'A', 'sec', 'off'].forEach(function (k) { if (p[0][k] !== undefined) p[1][k] = p[0][k]; }); }); spots(); if (lam) layers();
    }
    return { model: model, cells: s, on: on, sync: sync,
      force: function (Fv) { var o = new Float64Array(model.X.length); for (var i = 0; i < nn; i++) for (var r = 0; r < 6; r++) { var f = Fv[6 * i + r]; if (f) each(i, r, function (q, w) { o[q] += f * w; }); } return o; },
      move: function (U) { var o = new Float64Array(6 * nn); for (var i = 0; i < nn; i++) for (var r = 0; r < 6; r++) each(i, r, function (q, w) { o[6 * i + r] += U[q] * w; }); return o; },
      hold: function (fix) { var o = new Uint8Array(model.X.length); for (var i = 0; i < nn; i++) for (var d = 0; d < 3; d++) if (fix[6 * i + d]) on[i].forEach(function (q) { o[3 * q + d] = 1; }); return o; } };
  }
  /* The tables of a laminate about a plane z further along the normal than before: B - z A, D - 2 z B + z z A. */
  function about(S, o, z) { for (var k = 0; k < 4; k++) { var a = S[o + k], b = S[o + 4 + k]; S[o + 4 + k] = b - z * a; S[o + 8 + k] += z * z * a - 2 * z * b; } }
  return { thicken: thicken, clean: clean, sheets: sheets, corner: corner, solidOf: solidOf };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FTHICK;
