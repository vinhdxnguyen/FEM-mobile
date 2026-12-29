/* FEM Sketch shells and solids core: a flat four-node shell element (MITC4 bending and shear, a membrane with incompatible modes,
   a small drilling stiffness), an eight-node brick with incompatible modes, solvers (profile, sparse direct with minimum degree,
   conjugate gradients), loads, stresses at element centres, and vibration modes. The numbers are worked out in the WebAssembly
   core (core-rs/, loaded by femcore.js); this file keeps the same functions as before and passes the work on. No DOM.
   Units inside: metres, newtons, pascals, kilograms. */
var FEMS = (function () {
  'use strict';
  var W = typeof FEMW !== 'undefined' ? FEMW : require('./femcore.js');
  var sqrt = Math.sqrt, abs = Math.abs, GP = 1 / sqrt(3);
  var KD = 0.02;      // drilling stiffness as a share of G*t: results move by well under 1 % between 0.002 and 0.2
  var CAP = 1.2e9;    // largest profile factorisation; larger models go to the sparse direct solver (shells) or conjugate gradients (solids)
  var MEM = 1.2e9;    // largest working memory a solve may take, in bytes
  var XI = [-1, 1, 1, -1], ET = [-1, -1, 1, 1];
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(a) { var n = sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; }

  /* ---------- small dense helpers (in the core) ---------- */
  function chol(A, n) { var p = W.put(A, 'f64'), ok = W.x.dense_chol(p, n) === 1; W.write(p, null, A); W.done(); return ok; }
  function cholSolve(A, n, x, o, st) { o = o || 0; st = st || 1; var pa = W.put(A, 'f64'), px = W.put(x, 'f64'); W.x.dense_chol_solve(pa, n, px, o, st, x.length); W.write(px, null, x); W.done(); }
  /* Eigenvalues and vectors of a small symmetric matrix (cyclic Jacobi). Vectors are the columns of V. A is changed as before. */
  function jacobi(A, n) { var p = W.put(A, 'f64'); W.x.dense_jacobi(p, n, 1e-28, 60); W.write(p, null, A); W.done(); return { w: Array.from(W.out(0)), V: W.out(1) }; }

  /* ---------- the shell element ---------- */
  function frame4(X) {
    var n = unit(cross([X[6] - X[0], X[7] - X[1], X[8] - X[2]], [X[9] - X[3], X[10] - X[4], X[11] - X[5]]));
    var e1 = [X[3] + X[6] - X[0] - X[9], X[4] + X[7] - X[1] - X[10], X[5] + X[8] - X[2] - X[11]], dp = dot(e1, n);
    e1 = unit([e1[0] - dp * n[0], e1[1] - dp * n[1], e1[2] - dp * n[2]]);
    var e2 = cross(n, e1), c = [(X[0] + X[3] + X[6] + X[9]) / 4, (X[1] + X[4] + X[7] + X[10]) / 4, (X[2] + X[5] + X[8] + X[11]) / 4], x = [], y = [], warp = 0;
    for (var i = 0; i < 4; i++) {
      var r = [X[3 * i] - c[0], X[3 * i + 1] - c[1], X[3 * i + 2] - c[2]];
      x.push(dot(r, e1)); y.push(dot(r, e2)); warp = Math.max(warp, abs(dot(r, n)));
    }
    return { R: [e1[0], e1[1], e1[2], e2[0], e2[1], e2[2], n[0], n[1], n[2]], x: x, y: y, c: c, warp: warp };
  }
  /* Shape functions and their derivatives at (xi, et) of a flat quad with corner coordinates x, y. */
  function sh4(xi, et, x, y) {
    var N = [], dx = [], de = [], i, a = 0, b = 0, c = 0, d = 0;
    for (i = 0; i < 4; i++) {
      N.push(0.25 * (1 + XI[i] * xi) * (1 + ET[i] * et)); dx.push(0.25 * XI[i] * (1 + ET[i] * et)); de.push(0.25 * ET[i] * (1 + XI[i] * xi));
      a += dx[i] * x[i]; b += dx[i] * y[i]; c += de[i] * x[i]; d += de[i] * y[i];
    }
    var det = a * d - b * c, Nx = [], Ny = [];
    for (i = 0; i < 4; i++) { Nx.push((d * dx[i] - b * de[i]) / det); Ny.push((-c * dx[i] + a * de[i]) / det); }
    return { N: N, dx: dx, de: de, J: [a, b, c, d], det: det, Nx: Nx, Ny: Ny };
  }
  function bad() { throw new Error('element is badly shaped'); }
  function shellK(X, E, nu, t, kd) {
    if (kd === undefined) kd = KD;
    var p = W.put(X, 'f64'); W.x.shell_k(p, E, nu, t, kd); W.done();
    var m = W.out(2); if (m[2] !== 1) bad();
    return { K: W.out(0), mm: W.out(1), area: m[0], f: { R: Array.from(m.subarray(3, 12)), x: Array.from(m.subarray(12, 16)), y: Array.from(m.subarray(16, 20)), c: Array.from(m.subarray(20, 23)), warp: m[1] } };
  }
  /* The areas of some elements of a shell model, in the order they are listed. */
  function shellAreas(model, elems) {
    var n = elems.length, x = new Float64Array(12 * n), c = model.conn, X = model.X, i, k;
    for (i = 0; i < n; i++) for (k = 0; k < 4; k++) { var a = 3 * c[4 * elems[i] + k], o = 12 * i + 3 * k; x[o] = X[a]; x[o + 1] = X[a + 1]; x[o + 2] = X[a + 2]; }
    W.x.shell_areas(W.put(x, 'f64'), n); W.done();
    var A = W.out(0); for (i = 0; i < n; i++) if (!(A[i] > 0)) bad();
    return A;
  }
  /* Membrane forces N (N/m), moments M (N) and shear forces Q (N/m) at the centre of a shell element, in its local axes, for global nodal values ue (24). */
  function shellCentre(X, ue, E, nu, t) {
    var p = W.put(X, 'f64'), q = W.put(ue, 'f64'); W.x.shell_centre(p, q, E, nu, t); W.done();
    var v = W.out(0); return { N: Array.from(v.subarray(0, 3)), M: Array.from(v.subarray(3, 6)), Q: Array.from(v.subarray(6, 8)), R: Array.from(v.subarray(8, 17)) };
  }

  /* ---------- the brick element ---------- */
  function solidK(X, E, nu) {
    var p = W.put(X, 'f64'); W.x.solid_k(p, E, nu); W.done();
    var m = W.out(2); if (m[2] !== 1) bad();
    return { K: W.out(0), mm: W.out(1), vol: m[0] };
  }
  /* Stress (xx, yy, zz, xy, yz, zx) at the centre of a brick for nodal values ue (24). The incompatible modes add nothing there. */
  function solidCentre(X, ue, E, nu) { var p = W.put(X, 'f64'), q = W.put(ue, 'f64'); W.x.solid_centre(p, q, E, nu); W.done(); return Array.from(W.out(0)); }

  /* ---------- the model ----------
     model: { kind: 'shell' | 'solid', X: Float64Array(3*nn), conn: Int32Array(nen*ne), mat: [{E, nu, rho, t}], emat: Uint8Array(ne) }
     A shell node has six unknowns (three movements, three rotations), a brick node three. The core keeps a copy of the
     last model it was given; it is made again whenever the nodes, elements or materials change. */
  /* Layered shells: model.lam = { of: for each element 0, or the number of its laminate counted from 1, n, sets: twenty numbers for each
     laminate (its stiffness, mass and the way its layers run, as core-rs/src/lam3s.rs reads them), rec: 54 numbers for each, that turn the forces and
     moments of the shell into the stresses of three of its layers, t: its thickness, serial: counted up when any of it changes }. The material that emat names for
     such an element is only the entry it is listed under. The core gets one material for each laminate, behind those of the model. */
  function lamMats(model, mats) { var L = model.lam; for (var i = 0; i < L.n; i++) mats.push(L.sets[20 * i] / L.t[i], 0.3, L.t[i], L.sets[20 * i + 14] / L.t[i]); }
  function lamEmat(model, first) { var L = model.lam, n = L.of.length, out = new Uint32Array(n); for (var e = 0; e < n; e++) out[e] = L.of[e] ? first + L.of[e] - 1 : model.emat ? model.emat[e] : 0; return out; }
  /* The stresses of three layers of the layered element e from its forces and moments v (six, in the element's axes, from place o on): nine numbers into `out` from
     place p on, xx yy xy in the element's axes for the outer skin, the layer in the middle and the inner skin. R: the element's axes. */
  function layerStress(model, e, v, o, R, out, p) {
    var L = model.lam, i = L.of[e] - 1, d = 20 * i + 16, S = L.sets, r = 54 * i, q = L.rec, c = S[d] * R[0] + S[d + 1] * R[1] + S[d + 2] * R[2], s = S[d] * R[3] + S[d + 1] * R[4] + S[d + 2] * R[5], h = Math.hypot(c, s), f = [], k, j;
    if (h > 1e-9) { c /= h; s /= h; } else { c = 1; s = 0; }
    for (k = 0; k < 6; k += 3) { var x = v[o + k], y = v[o + k + 1], t = v[o + k + 2]; f.push(c * c * x + s * s * y + 2 * c * s * t, s * s * x + c * c * y - 2 * c * s * t, c * s * (y - x) + (c * c - s * s) * t); }
    for (k = 0; k < 3; k++) {
      var w = [0, 0, 0]; for (j = 0; j < 6; j++) { w[0] += q[r + 18 * k + j] * f[j]; w[1] += q[r + 18 * k + 6 + j] * f[j]; w[2] += q[r + 18 * k + 12 + j] * f[j]; }
      out[p + 3 * k] = c * c * w[0] + s * s * w[1] - 2 * c * s * w[2]; out[p + 3 * k + 1] = s * s * w[0] + c * c * w[1] + 2 * c * s * w[2]; out[p + 3 * k + 2] = c * s * (w[0] - w[1]) + (c * c - s * s) * w[2];
    }
  }
  /* Solids of cells of all kinds: a model of kind 'solid' with `mid`, twelve numbers a cell behind its eight of conn. A wedge, a pyramid or a tetrahedron is a brick
     some of whose corners have come together: a b c c d e f f, a b c d p p p p, a b c c p p p p. mid names the nodes in the middle of the cell's sides, in the order of
     SIDES, and its first corner where a side has none. All sides of the cells that are no bricks have one, and so has a brick on the sides it shares with
     them. These nodes stand behind those of the corners in X; the pictures leave them out.
     Where cells of two sizes meet, `ties` says which nodes go with others, and `inner` which faces along these seams are no skin (see `finer` in shape3s.js). */
  var SIDES = { 8: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]], 6: [[0, 1], [1, 2], [2, 0], [4, 5], [5, 6], [6, 4], [0, 4], [1, 5], [2, 6]], 5: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [2, 4], [3, 4]], 4: [[0, 1], [1, 2], [2, 0], [0, 4], [1, 4], [2, 4]] };
  function cellKind(c, e) { var a = 8 * e; return c[a + 4] === c[a + 7] ? (c[a + 2] === c[a + 3] ? 4 : 5) : c[a + 2] === c[a + 3] ? 6 : 8; }
  /* The nodes of one of the six faces (FACE) of a solid cell: its corners, each once, and the middles of its sides. */
  function faceNodes(model, e, f) {
    var c = model.conn, out = [], k; for (k = 0; k < 4; k++) { var n = c[8 * e + FACE[f][k]]; if (out.indexOf(n) < 0) out.push(n); }
    if (model.mid) { var co = out.slice(), s = SIDES[cellKind(c, e)]; s.forEach(function (q, i) { var m = model.mid[12 * e + i]; if (m !== c[8 * e] && co.indexOf(c[8 * e + q[0]]) >= 0 && co.indexOf(c[8 * e + q[1]]) >= 0) out.push(m); }); }
    return out;
  }
  function dims(model) { var nen = model.kind === 'shell' ? 4 : 8; return { nen: nen, nd: model.kind === 'shell' || model.kind === 'joined' ? 6 : 3, nn: model.X.length / 3, ne: model.conn.length / nen }; }
  /* Shells and bricks in one model (kind 'joined'): every row of conn has eight nodes. A brick fills its row; a shell has its four nodes
     twice. The material tells them apart: a shell's has a thickness, a brick's has none. Every node has six unknowns, as in a shell
     model, so beams, links and joints work on it as they do there. A brick moves its nodes and does not turn them: the turns of a
     node that no shell, beam or link reaches have no stiffness, and solve and the modes hold them (see `turnsHeld`).
     join({ X, shells: nodes four by four, solids: nodes eight by eight, mat: [...], smat: material of each shell, bmat: of each brick }). */
  function join(o) {
    var sh = o.shells || [], so = o.solids || [], ns = sh.length / 4, nb = so.length / 8, conn = new Int32Array(8 * (ns + nb)), emat = new Uint8Array(ns + nb), i, k;
    for (i = 0; i < ns; i++) { for (k = 0; k < 8; k++) conn[8 * i + k] = sh[4 * i + (k & 3)]; emat[i] = o.smat ? o.smat[i] : 0; if (!(Number(o.mat[emat[i]].t) > 0)) throw new Error('join: a shell needs a material with a thickness'); }
    for (i = 0; i < nb; i++) { for (k = 0; k < 8; k++) conn[8 * (ns + i) + k] = so[8 * i + k]; emat[ns + i] = o.bmat ? o.bmat[i] : 0; if (Number(o.mat[emat[ns + i]].t) > 0) throw new Error('join: a brick takes a material without a thickness'); }
    return { kind: 'joined', X: o.X, conn: conn, emat: emat, mat: o.mat, nShell: ns, nSolid: nb };
  }
  function isShell(model, e) { return model.kind === 'shell' || (model.kind === 'joined' && Number(model.mat[model.emat ? model.emat[e] : 0].t) > 0); }
  /* In a joined model: which nodes can turn (1), because a shell, a beam or a stiff link reaches them. A beam or a link gives its
     end a stiffness against turning only through its other end, so one that stands alone on a node of bricks is hinged there and
     can spin about its own line: join it to the bricks with a joint over several nodes (`joint`, `seam`). */
  function turning(model) {
    var D = dims(model), on = new Uint8Array(D.nn), e, k, i;
    for (e = 0; e < D.ne; e++) if (isShell(model, e)) for (k = 0; k < 4; k++) on[model.conn[D.nen * e + k]] = 1;
    for (i = 0; i < nLines(model); i++) { var l = model.lines[i]; if (l && (l.kind === 'beam' || l.kind === 'link') && l.a >= 0 && l.a < D.nn && l.b >= 0 && l.b < D.nn) { on[l.a] = 1; on[l.b] = 1; } }
    return on;
  }
  /* The supports of a joined model with the turns that nothing stiffens held as well; any other model: fix as it is. */
  function turnsHeld(model, fix) {
    if (model.ties) { var held = Uint8Array.from(fix), t = model.ties.n, j; for (j = 0; j < t.length; j++) held[3 * t[j]] = held[3 * t[j] + 1] = held[3 * t[j] + 2] = 1; return held; }   // a tied node has no unknowns of its own
    if (model.kind !== 'joined' && !nSolids(model)) return fix;
    var on = turning(model), out = Uint8Array.from(fix), free = {}, n, k, i;
    // a spring to the ground that resists a turn frees that one turn of its node
    for (i = 0; i < nPoints(model); i++) { var p = model.points[i], ks = p && pointSpring(p, 6); if (ks) for (k = 3; k < 6; k++) if (ks[k] > 0) free[6 * p.n + k] = true; }
    for (n = 0; n < on.length; n++) if (!on[n]) for (k = 3; k < 6; k++) if (!free[6 * n + k]) out[6 * n + k] = 1;
    return out;
  }
  /* How many ways a model can still move as one rigid body with the unknowns marked in `fix` held: 6 when nothing holds it, 0 when it is
     held, or stands on enough springs to the ground. Every such way is a mode at 0 Hz, before the first vibration. A support on a node that
     nothing is joined to holds nothing, and neither does a held turn of a node that nothing stiffens. */
  function freeMotions(model, fix) {
    var D = dims(model), X = model.X, nd = D.nd, on = new Uint8Array(D.nn), tn = nd === 6 ? turning(model) : on, G = new Float64Array(36), c = [0, 0, 0], L = 0, m = 0, i, j, k, a, free = 6;
    for (i = 0; i < model.conn.length; i++) on[model.conn[i]] = 1;
    for (i = 0; i < 8 * nSolids(model); i++) on[model.solids.conn[i]] = 1;
    for (i = 0; i < nLines(model); i++) { on[model.lines[i].a] = 1; on[model.lines[i].b] = 1; }
    for (i = 0; i < D.nn; i++) if (on[i]) { m++; for (k = 0; k < 3; k++) c[k] += X[3 * i + k]; }
    for (k = 0; k < 3; k++) c[k] /= m || 1;
    for (i = 0; i < D.nn; i++) if (on[i]) L = Math.max(L, Math.hypot(X[3 * i] - c[0], X[3 * i + 1] - c[1], X[3 * i + 2] - c[2]));
    /* what the held unknown d of node n sees of the six motions: three moves, and three turns about the middle, measured at the far end */
    function hold(n, d) {
      var r = [0, 0, 0, 0, 0, 0], p = (d + 1) % 3, q = (d + 2) % 3;
      if (d > 2) { if (!tn[n]) return; r[d] = 1; } else { r[d] = 1; r[3 + p] = (X[3 * n + q] - c[q]) / (L || 1); r[3 + q] = -(X[3 * n + p] - c[p]) / (L || 1); }
      for (var u = 0; u < 6; u++) for (var v = 0; v < 6; v++) G[6 * u + v] += r[u] * r[v];
    }
    for (i = 0; i < D.nn; i++) if (on[i]) for (k = 0; k < nd; k++) if (fix[i * nd + k]) hold(i, k);
    for (i = 0; i < nPoints(model); i++) { var pt = model.points[i], ks = on[pt.n] ? pointSpring(pt, nd) : null; if (ks) for (k = 0; k < nd; k++) if (ks[k] > 0) hold(pt.n, k); }
    /* the rank of G, taking the largest left on the diagonal each time */
    var top = 0; for (k = 0; k < 6; k++) top = Math.max(top, G[7 * k]);
    for (j = 0; j < 6 && top > 0; j++) {
      a = 0; for (k = 1; k < 6; k++) if (G[7 * k] > G[7 * a]) a = k;
      var g = G[7 * a]; if (!(g > 1e-9 * top)) break;
      free--; var row = G.slice(6 * a, 6 * a + 6);
      for (i = 0; i < 6; i++) for (k = 0; k < 6; k++) G[6 * i + k] -= row[i] * row[k] / g;
    }
    return free;
  }
  function elemX(model, e, nen) {
    var X = new Float64Array(3 * nen), c = model.conn, P = model.X, row = dims(model).nen;   // a shell of a joined model sits on the first four of its row of eight
    for (var i = 0; i < nen; i++) { var n = c[e * row + i]; X[3 * i] = P[3 * n]; X[3 * i + 1] = P[3 * n + 1]; X[3 * i + 2] = P[3 * n + 2]; }
    return X;
  }
  var last = null;
  /* Two 32-bit hashes of everything in a list of plain objects (the parts of a model), from the bits of every number, so that the
     smallest change is seen without writing the list out as text. */
  var HF = new Float64Array(1), HU = new Uint32Array(HF.buffer);
  function hashWord(h, w) { h[0] = Math.imul(h[0] ^ w, 0x01000193) >>> 0; h[1] = Math.imul(h[1] ^ w, 0x5bd1e995) >>> 0; h[1] = (h[1] ^ (h[1] >>> 15)) >>> 0; }
  function hashOf(v, h) {
    if (typeof v === 'number') { HF[0] = v; hashWord(h, 1); hashWord(h, HU[0]); hashWord(h, HU[1]); return h; }
    if (typeof v === 'string') { hashWord(h, 2); for (var i = 0; i < v.length; i++) hashWord(h, v.charCodeAt(i)); hashWord(h, v.length); return h; }
    if (typeof v === 'boolean') { hashWord(h, v ? 3 : 4); return h; }
    if (v === null || v === undefined) { hashWord(h, 5); return h; }
    if (Array.isArray(v) || ArrayBuffer.isView(v)) { hashWord(h, 6); for (var j = 0; j < v.length; j++) hashOf(v[j], h); hashWord(h, v.length); return h; }
    hashWord(h, 7);
    for (var k in v) { hashOf(k, h); hashOf(v[k], h); }
    hashWord(h, 8);
    return h;
  }
  /* The parts of a model share few sections and few names, so within one text each of those is worked through once and then stands for itself. */
  var KNOWN = null;
  function known(v, h) { var q = KNOWN.get(v); if (!q) { q = hashOf(v, [0x811c9dc5, 0x9747b28c]); KNOWN.set(v, q); } hashWord(h, q[0]); hashWord(h, q[1]); }
  function hashText(list) {
    var h = [0x811c9dc5, 0x9747b28c], i, k; KNOWN = new Map();
    for (i = 0; i < list.length; i++) {
      var l = list[i]; hashWord(h, 7);
      if (l === null || typeof l !== 'object') hashOf(l, h);
      else for (k in l) { var v = l[k]; known(k, h); if (typeof v === 'string' || (v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v))) known(v, h); else hashOf(v, h); }
    }
    hashWord(h, list.length); KNOWN = null;
    return h[0].toString(36) + '.' + h[1].toString(36);
  }
  function signature(model) {
    var s = model.kind + '|' + model.kd + '|', i, h = 0, X = model.X, c = model.conn;
    for (i = 0; i < X.length; i++) h = (h * 31 + X[i] * 1e6 + i) % 1e15;
    for (i = 0; i < c.length; i++) h = (h * 17 + c[i] + 1) % 1e15;
    if (model.emat) for (i = 0; i < model.emat.length; i++) h = (h * 13 + model.emat[i] + 1) % 1e15;
    if (model.mid) for (i = 0; i < model.mid.length; i++) h = (h * 19 + model.mid[i] + 1) % 1e15;
    if (model.ties) for (i = 0; i < model.ties.to.length; i++) h = (h * 23 + model.ties.to[i] + 1) % 1e15;
    return s + X.length + '|' + c.length + '|' + h + '|' + model.mat.map(function (m) { return [m.E, m.nu, m.t, m.rho].join(',') + (m.wall ? ',w' : ''); }).join(';') + (nLines(model) ? '|l' + model.lines.length + ',' + hashText(model.lines) : '') + (nPoints(model) ? '|p' + model.points.length + ',' + hashText(model.points) : '') + (nSolids(model) ? '|s' + model.solids.conn.length + ',' + Array.prototype.reduce.call(model.solids.conn, function (h, v) { return (h * 17 + v + 1) % 1e15; }, 0) + ',' + JSON.stringify(model.solids.mat) + (model.solids.emat ? Array.prototype.join.call(model.solids.emat, '') : '') : '') + (model.lam ? '|y' + model.lam.n + ',' + hashText([{ of: model.lam.of, sets: model.lam.sets }]) : '');
  }
  /* Bricks of a thin wall, one through its thickness: a material marked `wall` gives its bricks the way of core-rs/src/wall3s.rs, which bends
     and curves as a shell does. Nodes 0 to 3 of such a brick lie on one face of the wall, 4 to 7 on the other. 1 for each such material. */
  function wallMats(model) { return model.mat.concat(nSolids(model) ? model.solids.mat : []).map(function (m) { return m.wall ? 1 : 0; }); }
  function makeModel(model) {
    var D = dims(model), mats = [], h;
    model.mat.forEach(function (m) { mats.push(Number(m.E), Number(m.nu), model.kind === 'solid' ? Number(m.t) : Number(m.t) || 0, Number(m.rho)); });
    var lam = (model.kind === 'shell' || model.mid) && model.lam ? model.lam : null, first = 0;
    if (nSolids(model)) {   // shells with bricks beside them: one joined model for the core, the shells first
      var nb = nSolids(model), sc = model.solids.conn, c8 = new Uint32Array(8 * (D.ne + nb)), em = new Uint32Array(D.ne + nb), e, k;
      for (e = 0; e < D.ne; e++) { for (k = 0; k < 8; k++) c8[8 * e + k] = model.conn[4 * e + (k & 3)]; em[e] = model.emat ? model.emat[e] : 0; }
      if (lam) { first = model.mat.length + model.solids.mat.length; em.set(lamEmat(model, first)); }
      for (e = 0; e < nb; e++) { for (k = 0; k < 8; k++) c8[8 * (D.ne + e) + k] = sc[8 * e + k]; em[D.ne + e] = model.mat.length + (model.solids.emat ? model.solids.emat[e] : 0); }
      model.solids.mat.forEach(function (m) { mats.push(Number(m.E), Number(m.nu), 0, Number(m.rho)); });
      if (lam) lamMats(model, mats);
      h = W.x.m3s_new(2, D.nn, D.ne + nb, W.put(model.X, 'f64'), W.put(c8, 'u32'), W.put(em, 'u32'), mats.length / 4, W.put(mats, 'f64'), model.kd === undefined ? KD : Number(model.kd));
    } else {
      if (lam) { first = model.mat.length; lamMats(model, mats); }
      var all = model.conn; if (model.mid) { all = new Uint32Array(20 * D.ne); for (var a = 0; a < D.ne; a++) { all.set(model.conn.subarray(8 * a, 8 * a + 8), 20 * a); all.set(model.mid.subarray(12 * a, 12 * a + 12), 20 * a + 8); } }
      var px = W.put(model.X, 'f64'), pc = W.put(all, 'u32'), pe = lam ? W.put(lamEmat(model, first), 'u32') : model.emat ? W.put(model.emat, 'u32') : 0, pm = W.put(mats, 'f64');
      h = W.x.m3s_new(model.kind === 'shell' ? 0 : model.kind === 'joined' ? 2 : model.mid ? 3 : 1, D.nn, D.ne, px, pc, pe, mats.length / 4, pm, model.kd === undefined ? KD : Number(model.kd));
    }
    if (lam) W.x.m3s_lam(h, first, lam.n, W.put(lam.sets, 'f64'));
    var tie = model.ties; if (tie && tie.n.length && W.x.m3s_tie(h, tie.n.length, W.put(tie.n, 'u32'), W.put(tie.start, 'u32'), W.put(tie.to, 'u32'), W.put(tie.w, 'f64'))) throw new Error('the seams between cells of two sizes cannot be tied');
    var wm = wallMats(model); if (lam && model.mid) for (var wl = 0; wl < lam.n; wl++) wm.push(1);
    if (wm.some(Number)) W.x.m3s_wall(h, wm.length, W.put(wm, 'u8'));
    W.done();
    var n = nLines(model);
    if (n) {   // a few hundred at a time, so that the stiffnesses of all of them are never held twice
      var ref = linkRef(model), sets = [], i;   // by the nodes a part joins: 2, and for a beam that sits on several 4 to 20
      for (i = 0; i < n; i++) { var on = model.lines[i].on, jn = on ? on[0].length + on[1].length : 2; (sets[jn] = sets[jn] || []).push(i); }
      sets.forEach(function (ids, per) {
        var nx = per * D.nd, nq = nx * nx, most = Math.min(ids.length, 256), nodes = new Uint32Array(per * most), ks = new Float64Array(most * nq), ms = new Float64Array(most * nq), i0;
        for (i0 = 0; i0 < ids.length; i0 += most) {
          var c = Math.min(most, ids.length - i0), any = false;
          for (i = 0; i < c; i++) {
            var q = linePart(model, model.lines[ids[i0 + i]], ref, false, ROOM);
            if (q.on) nodes.set(q.on[0].concat(q.on[1]), per * i); else { nodes[2 * i] = q.a; nodes[2 * i + 1] = q.b; }
            ks.set(q.K, i * nq);
            if (q.M) { ms.set(q.M, i * nq); any = true; } else ms.fill(0, i * nq, (i + 1) * nq);
          }
          W.x.m3s_ext(h, c, per, W.put(c < most ? nodes.subarray(0, per * c) : nodes, 'u32'), W.put(c < most ? ks.subarray(0, c * nq) : ks, 'f64'), any ? W.put(c < most ? ms.subarray(0, c * nq) : ms, 'f64') : 0); W.done();
        }
      });
    }
    var np = nPoints(model);
    if (np) {
      var nd = D.nd, pn = new Uint32Array(np), pk = new Float64Array(np * nd * nd), pm = new Float64Array(np * nd * nd);
      model.points.forEach(function (pt, j) {
        var k = pointSpring(pt, nd), mi = pointMass(pt, nd), d; pn[j] = pt.n;
        for (d = 0; d < nd; d++) { if (k) pk[j * nd * nd + d * (nd + 1)] = k[d]; pm[j * nd * nd + d * (nd + 1)] = mi[d]; }
      });
      W.x.m3s_ext(h, np, 1, W.put(pn, 'u32'), W.put(pk, 'f64'), W.put(pm, 'f64')); W.done();
    }
    return h;
  }

  /* ---------- things on a single node: a mass, and springs to the ground ----------
     model.points: [{ n (node number), m (kg), I, k }]. Each may be left out.
       m  a mass that rides on the node: it weighs m times g under own weight, and swings with the node in the vibration modes.
       I  on a shell model, how hard the mass is to turn (kg m2): one number for all three axes, or [Ix, Iy, Iz]. Without it the mass has no size.
       k  springs from the node to the ground along the model's axes, in N/m: one number for all three directions, or [kx, ky, kz].
          On a shell model [kx, ky, kz, krx, kry, krz] also holds the node's turning (N m per radian).
     Springs to the ground hold a model as supports do; a model may stand on them alone. */
  function nPoints(model) { return model.points ? model.points.length : 0; }
  /* Bricks beside the shells of a shell model: model.solids = { conn: nodes eight by eight, mat: [{ E, nu, rho }], emat: material of each
     (optional) }. The core gets the two as one joined model (see `join`); the screen keeps the shells as its mesh and draws the bricks
     as it draws the other parts. */
  function nSolids(model) { return model.kind === 'shell' && model.solids && model.solids.conn ? model.solids.conn.length / 8 : 0; }
  function hasParts(model) { return nLines(model) + nPoints(model) + nSolids(model) > 0; }
  /* The springs of a point over the nd unknowns of its node, or null when it has none. */
  function pointSpring(pt, nd) {
    var k = pt.k, out = new Float64Array(nd), any = false, d;
    if (k === undefined || k === null) return null;
    if (typeof k === 'number') { out[0] = out[1] = out[2] = k; any = k > 0; }
    else for (d = 0; d < nd && d < k.length; d++) { out[d] = Number(k[d]) || 0; if (out[d] > 0) any = true; }
    return any ? out : null;
  }
  /* The mass of a point over the nd unknowns of its node: m on the three movements, I on the three turnings of a shell node. */
  function pointMass(pt, nd) {
    var out = new Float64Array(nd), m = Number(pt.m) || 0, d;
    out[0] = out[1] = out[2] = m;
    if (nd === 6 && pt.I !== undefined && pt.I !== null) for (d = 0; d < 3; d++) out[3 + d] = typeof pt.I === 'number' ? pt.I : Number(pt.I[d]) || 0;
    return out;
  }
  function pointFault(model, pt) {
    var D = dims(model), d;
    if (!pt || !(pt.n >= 0 && pt.n < D.nn) || pt.n % 1) return 'it must sit on a node of the model';
    if (pt.m !== undefined && !(typeof pt.m === 'number' && pt.m >= 0 && isFinite(pt.m))) return 'a mass is a number, not below zero';
    if (pt.k !== undefined && pt.k !== null) {
      if (typeof pt.k === 'number') { if (!(pt.k >= 0 && isFinite(pt.k))) return 'a spring cannot be below zero'; }
      else if (typeof pt.k !== 'object') return 'its springs are one number, three or six';
      else {
        if (!(pt.k.length === 3 || pt.k.length === 6)) return 'its springs are one number, three or six';
        if (pt.k.length === 6 && D.nd !== 6 && (pt.k[3] || pt.k[4] || pt.k[5])) return 'a node of a solid does not turn, so a spring cannot hold its turning';
        for (d = 0; d < pt.k.length; d++) if (!(pt.k[d] >= 0 && isFinite(pt.k[d]))) return 'a spring cannot be below zero';
      }
    }
    if (pt.I !== undefined && pt.I !== null) {
      if (D.nd !== 6) return 'a node of a solid does not turn, so a mass on it has no turning inertia';
      if (typeof pt.I === 'number') { if (!(pt.I >= 0 && isFinite(pt.I))) return 'a turning inertia cannot be below zero'; }
      else if (typeof pt.I !== 'object') return 'its turning inertia is one number or three';
      else { if (pt.I.length !== 3) return 'its turning inertia is one number or three'; for (d = 0; d < 3; d++) if (!(pt.I[d] >= 0 && isFinite(pt.I[d]))) return 'a turning inertia cannot be below zero'; }
      if (!(pt.m > 0)) return 'a turning inertia needs a mass';
    }
    return pt.m > 0 || pointSpring(pt, D.nd) ? null : 'it needs a mass or a spring';
  }
  /* What the ground gives back through every point's springs for nodal values U: f over the unknowns of its node
     (forces, and on a shell model moments), null where the point has no spring. With the reactions R they balance the loads. */
  function pointForces(model, U) {
    var nd = dims(model).nd, out = [];
    for (var i = 0; i < nPoints(model); i++) {
      var pt = model.points[i], k = pointSpring(pt, nd), f = null;
      if (k) { f = new Float64Array(nd); for (var d = 0; d < nd; d++) f[d] = -k[d] * U[nd * pt.n + d]; }
      out.push({ n: pt.n, f: f });
    }
    return out;
  }

  /* ---------- parts between two nodes: beams, rods, springs and stiff links ----------
     model.lines: [{ kind, a, b, ... }], a and b being node numbers of the same model. They add to the mesh and may also stand alone.
       'beam'   sec (a section as FEM3.tube or FEM3.box gives it: A, Iy, Iz, J, Asy, Asz), E, nu or G, rho,
                up (the direction the section's own "up" leans to; z when left out). Shell models only: a beam end turns with its node.
                off [x, y, z] (optional): where the beam's axis runs, from its two nodes, held there by rigid arms. A stiffener on a plate has
                its nodes on the plate and its axis at its centroid, half the plate's thickness plus yc out along its web.
                on [[...], [...]] (solids of thin walls): the nodes that each end sits on, a and b being the first of each. Nodes of bricks do
                not turn, so an end sits on the two nodes that lie across the wall from each other, and where plates meet on all
                those of the corner they share: it runs through the middle of them and moves and turns as they do (see `seat`).
                whole (true): for ends on three nodes or more, that take every turn from them, as at the end of a strut.
       'rod'    A, E, rho: pull and push along its line, nothing else.
       'spring' k (N/m) along its line; when both ends sit in one place, k in every direction.
       'link'   holds its two ends as one rigid piece. k (N/m) says how stiff; left out, it is LINK times the stiffest part it meets.
                Shell models only. */
  var LINK = 1e3;   // a thousand times stiffer than what it joins: the give of a link is then far below the error of any mesh, and the solver keeps its precision
  function nLines(model) { return model.lines ? model.lines.length : 0; }
  function beams() { return typeof FEM3 !== 'undefined' ? FEM3 : require('./core3d.js'); }
  /* The stiffness the stiff links are measured against: the stiffest of the walls, beams, rods and springs of the model. */
  function linkRef(model) {
    var r = 0, i, X = model.X;
    if (model.conn.length && model.kind === 'shell') model.mat.forEach(function (m) { if (m.t > 0) r = Math.max(r, Number(m.E) * Number(m.t)); });
    if (model.conn.length && model.kind === 'joined') {   // a shell counts as E t, a brick as E times the length of its first edge
      var c = model.conn, ne = c.length / 8;
      for (i = 0; i < ne; i++) {
        var mt = model.mat[model.emat ? model.emat[i] : 0], a = c[8 * i], b = c[8 * i + 1];
        r = Math.max(r, Number(mt.E) * (Number(mt.t) > 0 ? Number(mt.t) : Math.hypot(X[3 * b] - X[3 * a], X[3 * b + 1] - X[3 * a + 1], X[3 * b + 2] - X[3 * a + 2])));
      }
    }
    for (i = 0; i < nSolids(model); i++) {
      var sm = model.solids.mat[model.solids.emat ? model.solids.emat[i] : 0], sa = model.solids.conn[8 * i], sb = model.solids.conn[8 * i + 1];
      r = Math.max(r, Number(sm.E) * Math.hypot(X[3 * sb] - X[3 * sa], X[3 * sb + 1] - X[3 * sa + 1], X[3 * sb + 2] - X[3 * sa + 2]));
    }
    for (i = 0; i < nLines(model); i++) {
      var l = model.lines[i], dv = lineVec(X, l), L = Math.hypot(dv[0], dv[1], dv[2]);
      if (l.kind === 'spring') r = Math.max(r, Number(l.k));
      else if (l.kind === 'beam' && L > 0) r = Math.max(r, Number(l.E) * l.sec.A / L);
      else if (l.kind === 'rod' && L > 0) r = Math.max(r, Number(l.E) * Number(l.A) / L);
    }
    return r > 0 ? r : 1;
  }
  function mid(X, on) { var x = 0, y = 0, z = 0, m = on.length, k; for (k = 0; k < m; k++) { var q = 3 * on[k]; x += X[q] / m; y += X[q + 1] / m; z += X[q + 2] / m; } return [x, y, z]; }
  /* From end a to end b of a line part; an end on several nodes is the middle of them. */
  function lineVec(X, l) {
    if (l.on === undefined) return [X[3 * l.b] - X[3 * l.a], X[3 * l.b + 1] - X[3 * l.a + 1], X[3 * l.b + 2] - X[3 * l.a + 2]];
    var a = mid(X, l.on[0]), b = mid(X, l.on[1]); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  }
  /* The seat of a beam end on nodes that move and do not turn. With r_i the place of node i from the middle of them, the end moves by the mean
     u = sum u_i / m and turns by the one turn that fits their movements best, theta = inv(J) sum r_i x u_i, J = sum (r_i . r_i) I - r_i r_i'.
     Forces go the other way by the same table, so a force and a moment on the end reach the nodes whole.
     Two nodes p and q across a wall, d = X_q - X_p, n = d / |d|: theta = n x (u_q - u_p) / |d|, two turns, about the lines in the wall. The third,
     about n, they cannot give; n is then set. `beamTie` finds it. Gives { T: six rows (u, theta) over the 3 m movements, n }. */
  function seat(X, on) {
    var m = on.length, w = 3 * m, G = new Float64Array(6 * w), n = [0, 0, 0], two = seatInto(X, on, G, 0, w, n), T = [];
    for (var i = 0; i < 6; i++) T.push(G.subarray(i * w, i * w + w));
    return { T: T, n: two ? n : null };
  }
  /* The six rows of a seat into the table G of rows of w numbers, from place o on (which must hold zeros); n takes the normal. True on two nodes. */
  var SR = new Float64Array(30);
  function seatInto(X, on, G, o, w, n) {
    var m = on.length, cx = 0, cy = 0, cz = 0, r = SR, k, q, a00 = 0, a01 = 0, a02 = 0, a11 = 0, a12 = 0, a22 = 0, f = 1 / m;
    for (k = 0; k < m; k++) { q = 3 * on[k]; cx += X[q] * f; cy += X[q + 1] * f; cz += X[q + 2] * f; }
    for (k = 0; k < m; k++) { q = 3 * on[k]; r[3 * k] = X[q] - cx; r[3 * k + 1] = X[q + 1] - cy; r[3 * k + 2] = X[q + 2] - cz; }
    if (m === 2) {   // r x u has no part along n, so J is one number here
      var dx = r[3] - r[0], dy = r[4] - r[1], dz = r[5] - r[2], t = sqrt(dx * dx + dy * dy + dz * dz); n[0] = dx / t; n[1] = dy / t; n[2] = dz / t; a00 = a11 = a22 = 2 / (t * t);
    } else {
      var xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
      for (k = 0; k < w && k < 3 * m; k += 3) { var x = r[k], y = r[k + 1], z = r[k + 2]; xx += x * x; yy += y * y; zz += z * z; xy += x * y; yz += y * z; zx += z * x; }
      var j0 = yy + zz, j1 = zz + xx, j2 = xx + yy, c0 = j1 * j2 - yz * yz, c1 = xy * j2 + yz * zx, c2 = xy * yz + j1 * zx, det = j0 * c0 - xy * c1 - zx * c2;   // J = [j0 -xy -zx; -xy j1 -yz; -zx -yz j2]
      a00 = c0 / det; a01 = c1 / det; a02 = c2 / det; a11 = (j0 * j2 - zx * zx) / det; a12 = (j0 * yz + xy * zx) / det; a22 = (j0 * j1 - xy * xy) / det;
    }
    for (k = 0; k < m; k++) {
      var rx = r[3 * k], ry = r[3 * k + 1], rz = r[3 * k + 2], c = o + 3 * k, u = c + 3 * w;
      G[c] = f; G[c + w + 1] = f; G[c + 2 * w + 2] = f;
      // r x e_x = (0, rz, -ry), r x e_y = (-rz, 0, rx), r x e_z = (ry, -rx, 0)
      G[u] = a01 * rz - a02 * ry; G[u + 1] = a02 * rx - a00 * rz; G[u + 2] = a00 * ry - a01 * rx; u += w;
      G[u] = a11 * rz - a12 * ry; G[u + 1] = a12 * rx - a01 * rz; G[u + 2] = a01 * ry - a11 * rx; u += w;
      G[u] = a12 * rz - a22 * ry; G[u + 1] = a22 * rx - a02 * rz; G[u + 2] = a02 * ry - a12 * rx;
    }
    return m === 2;
  }
  /* A beam whose ends sit on several nodes: G (twelve rows of w) gives the movements and turns of both ends from the movements of the nodes of a, then of b.
     The turn of an end about the normal n of the plate the beam stands on is not taken from the nodes: two of them cannot give it, and the
     four of a corner would clamp the beam sideways. It comes from the line that the beam's axis runs on. With o the way from the seats to the axis,
     v = u_b + theta_b x o - u_a - theta_a x o, e the beam's direction and L its length,
         n . theta = n . (e x v) / L + (e . n) (e . theta),   theta = the turn of the seat + phi t   at both ends,
     where t is the line that the seat's turn lacks: the one through its two nodes, or n itself, taken out of the turn of a seat on more. These are two
     equations for the two phi. It is right for any turn of the whole. The beam then does not resist being
     bent in the plane of its plate, which is far stiffer that way than the beam; its pull, its bending out of that plane and its twist are
     all there. (With phi left free, the ends of a beam that runs beside the edge of its plate, as a face plate does, would turn away and the beam
     would lose most of its pull.) */
  function beamTie(X, l, ax, L, G) {
    var ma = 3 * l.on[0].length, w = ma + 3 * l.on[1].length, n = [[0, 0, 0], [0, 0, 0]], t = [[0, 0, 0], [0, 0, 0]], ex = ax[0], ey = ax[1], ez = ax[2], o = l.off || AT0, up = l.up || UPZ, e, j, k; G.fill(0);
    if (l.whole) { seatInto(X, l.on[0], G, 0, w, n[0]); seatInto(X, l.on[1], G, 6 * w + ma, w, n[1]); return w; }   // ends on three nodes or more that take every turn from them
    for (e = 0; e < 2; e++) {   // n: the normal of the plate the beam's web stands on, t: the line about which the seat gives no turn, or gives one that is not wanted
      var two = seatInto(X, l.on[e], G, e ? 6 * w + ma : 0, w, t[e]), d = up[0] * ex + up[1] * ey + up[2] * ez, h = 0; for (k = 0; k < 3; k++) { n[e][k] = up[k] - d * ax[k]; h += n[e][k] * n[e][k]; } h = sqrt(h); for (k = 0; k < 3; k++) n[e][k] /= h;
      if (!two || !(h > 0.1)) for (k = 0; k < 3; k++) { if (h > 0.1) t[e][k] = n[e][k]; else n[e][k] = t[e][k]; } else if (abs(dot(n[e], t[e])) < 0.5) for (k = 0; k < 3; k++) n[e][k] = t[e][k];
      if (!two) for (j = 0; j < w; j++) { var g = (e ? 9 : 3) * w + j, s = G[g] * t[e][0] + G[g + w] * t[e][1] + G[g + 2 * w] * t[e][2]; G[g] -= s * t[e][0]; G[g + w] -= s * t[e][1]; G[g + 2 * w] -= s * t[e][2]; }
    }
    var na = n[0], nb = n[1], da = t[0], db = t[1], ea = dot(ax, na), eb = dot(ax, nb), ca = cross(na, ax), cb = cross(nb, ax), ta = cross(da, o), tb = cross(db, o), A = 3 * w, C = 9 * w; for (k = 0; k < 3; k++) { ca[k] /= L; cb[k] /= L; }   // n . (e x v) / L = (n x e) . v / L
    var m00 = dot(na, da) - ea * dot(ax, da) + dot(ca, ta), m01 = -dot(ca, tb), m10 = dot(cb, ta), m11 = dot(nb, db) - eb * dot(ax, db) - dot(cb, tb), det = m00 * m11 - m01 * m10;
    for (j = 0; j < w; j++) {
      var a0 = G[A + j], a1 = G[A + w + j], a2 = G[A + 2 * w + j], b0 = G[C + j], b1 = G[C + w + j], b2 = G[C + 2 * w + j];
      var t0 = b0 - a0, t1 = b1 - a1, t2 = b2 - a2, v0 = G[6 * w + j] - G[j] + t1 * o[2] - t2 * o[1], v1 = G[7 * w + j] - G[w + j] + t2 * o[0] - t0 * o[2], v2 = G[8 * w + j] - G[2 * w + j] + t0 * o[1] - t1 * o[0];
      var r0 = ca[0] * v0 + ca[1] * v1 + ca[2] * v2 + ea * (ex * a0 + ey * a1 + ez * a2) - na[0] * a0 - na[1] * a1 - na[2] * a2, r1 = cb[0] * v0 + cb[1] * v1 + cb[2] * v2 + eb * (ex * b0 + ey * b1 + ez * b2) - nb[0] * b0 - nb[1] * b1 - nb[2] * b2;
      var pa = (m11 * r0 - m01 * r1) / det, pb = (m00 * r1 - m10 * r0) / det;
      G[A + j] = a0 + pa * da[0]; G[A + w + j] = a1 + pa * da[1]; G[A + 2 * w + j] = a2 + pa * da[2]; G[C + j] = b0 + pb * db[0]; G[C + w + j] = b1 + pb * db[1]; G[C + 2 * w + j] = b2 + pb * db[2];
    }
    return w;
  }
  /* o = A B and o = G' M G for a 12 x 12 A or M and a B or G of twelve rows of w */
  function mulG(A, B, w, o) { o.fill(0); for (var i = 0; i < 12; i++) for (var k = 0; k < 12; k++) { var v = A[12 * i + k], a = w * i, b = w * k; if (v !== 0) for (var j = 0; j < w; j++) o[a + j] += v * B[b + j]; } return o; }
  var MG = {};
  function turnG(G, M, w, o) { var T = mulG(M, G, w, MG[w] || (MG[w] = new Float64Array(12 * w))); o.fill(0); for (var k = 0; k < 12; k++) for (var i = 0; i < w; i++) { var v = G[w * k + i], a = w * i, b = w * k; if (v !== 0) for (var j = 0; j < w; j++) o[a + j] += v * T[b + j]; } return o; }
  /* The nodes that the two ends of a beam sit on: two or four each, all different. */
  function onFine(on, nn) {
    return Array.isArray(on) && on.length === 2 && on.every(function (l) { return Array.isArray(l) && l.length >= 2 && l.length <= 10 && l.every(function (n, i) { return n >= 0 && n < nn && n % 1 === 0 && l.indexOf(n) === i; }); });
  }
  /* What is wrong with a line part, in a few words, or null when it can be used. */
  function lineFault(model, l) {
    var D = dims(model), X = model.X;
    if (!l || !(l.a >= 0 && l.a < D.nn && l.b >= 0 && l.b < D.nn) || l.a % 1 || l.b % 1 || l.a === l.b) return 'its two ends must be two nodes of the model';
    if (l.on !== undefined) {
      if (l.kind !== 'beam' || D.nd !== 3) return 'only a beam on a solid can sit on several nodes';
      if (!onFine(l.on, D.nn) || l.on[0][0] !== l.a || l.on[1][0] !== l.b) return 'each of its ends must sit on two to ten nodes of the model';
    }
    var dv = lineVec(X, l), L = Math.hypot(dv[0], dv[1], dv[2]);
    if (l.on !== undefined && L > 0) for (var e = 0; e < 2; e++) if (l.on[e].length === 2 && !l.whole) {
      var p2 = 3 * l.on[e][0], q2 = 3 * l.on[e][1], n0 = X[q2] - X[p2], n1 = X[q2 + 1] - X[p2 + 1], n2 = X[q2 + 2] - X[p2 + 2];
      if (!(abs(n0 * dv[0] + n1 * dv[1] + n2 * dv[2]) < 0.9 * L * Math.hypot(n0, n1, n2))) return 'a beam on a thin wall runs along it, not out of it';
    }
    if (l.off !== undefined && l.kind !== 'beam') return 'only a beam can be set off its nodes';
    if (l.kind === 'spring') return l.k > 0 && isFinite(l.k) ? null : 'a spring needs a stiffness above zero';
    if (!(L > 0)) return 'its two ends sit in one place';
    if (l.kind === 'rod') return l.E > 0 && l.A > 0 && isFinite(l.E * l.A) ? null : 'a rod needs a material and an area';
    if (l.kind !== 'beam' && l.kind !== 'link') return 'it is not a beam, a rod, a spring or a link';
    if (D.nd !== 6 && l.on === undefined) return 'a beam or a stiff link needs nodes that can turn: on a solid, use a rod or a spring, or a beam that sits on several nodes';
    if (l.off !== undefined) {
      if (!(l.off && l.off.length === 3 && isFinite(l.off[0] + l.off[1] + l.off[2]))) return 'the offset of a beam is three numbers';
      /* a stiffener stands on its plate: its axis is out along its web, which is its own up (local z) */
      var sk = l.sec && l.sec.kind, Rz = beams().rotOf([dv[0] / L, dv[1] / L, dv[2] / L], l.up || [0, 0, 1]);
      if ((sk === 'T' || sk === 'flat') && !(l.off[0] * Rz[6] + l.off[1] * Rz[7] + l.off[2] * Rz[8] > 0)) return 'a stiffener is set off along its web, the way its up points';
    }
    if (l.kind === 'link') return l.k === undefined || (l.k > 0 && isFinite(l.k)) ? null : 'a link needs a stiffness above zero';
    var s = l.sec;
    return s && l.E > 0 && s.A > 0 && s.Iy > 0 && s.Iz > 0 && s.J > 0 && isFinite(l.E * s.A * s.Iy * s.Iz * s.J) ? null : 'a beam needs a material and a section';
  }
  /* Everything about one line part: its length and axes, and its stiffness K over the unknowns of its two nodes in the model's axes.
     Beams and links also keep kl (the 12 by 12 in their own axes) and B (own end values = B times the nodes' values).
     A beam or a rod with a density also gives M, its mass in the layout of K; springs and links weigh nothing.
     ref: what linkRef gives for this model, when the caller has it already. use: arrays to work in (ROOM), for a caller that is done with
     K, M, B and kl before it asks for the next part; without it each part has its own. noK: leave K out, for a caller that reads only
     B and kl (R is always the part's own). */
  var ROOM = { K: new Float64Array(144), M: new Float64Array(144), B: new Float64Array(144), kl: new Float64Array(144), ml: new Float64Array(144) }, ROOMS = {}, NONE = {}, AT0 = [0, 0, 0], UPZ = [0, 0, 1];
  function roomG(w) { return { G: new Float64Array(12 * w), B: new Float64Array(12 * w), K: new Float64Array(w * w), M: new Float64Array(w * w) }; }
  function linePart(model, l, ref, noMass, use, noK) {
    var why = lineFault(model, l); if (why) throw new Error('line part: ' + why);
    var D = dims(model), nd = D.nd, nx = 2 * nd, X = model.X, beam = l.kind === 'beam' || l.kind === 'link', K = beam ? null : new Float64Array(nx * nx), i, j;
    use = use || NONE;
    var d = lineVec(X, l), L = Math.hypot(d[0], d[1], d[2]);
    var ax = L > 0 ? [d[0] / L, d[1] / L, d[2] / L] : null, out = { kind: l.kind, a: l.a, b: l.b, L: L, ax: ax, K: K };
    if (l.kind === 'rod' || l.kind === 'spring') {
      var k = l.kind === 'rod' ? Number(l.E) * Number(l.A) / L : Number(l.k);
      for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) {
        var v = ax ? k * ax[i] * ax[j] : (i === j ? k : 0);
        K[i * nx + j] = v; K[(nd + i) * nx + nd + j] = v; K[i * nx + nd + j] = -v; K[(nd + i) * nx + j] = -v;
      }
      out.k = k;
      if (l.kind === 'rod' && l.rho > 0 && !noMass) {   // its mass moves with the straight line between its ends, in all three directions
        var mt = Number(l.rho) * Number(l.A) * L, M = out.M = new Float64Array(nx * nx);
        for (i = 0; i < 3; i++) { M[i * nx + i] = mt / 3; M[(nd + i) * nx + nd + i] = mt / 3; M[i * nx + nd + i] = mt / 6; M[(nd + i) * nx + i] = mt / 6; }
      }
      return out;
    }
    var B3 = beams(), Z = l.kind === 'beam' && l.off ? l.off : AT0, R = B3.rotOf(ax, l.up || UPZ), kl;
    out.R = R; out.B = B3.elemB(R, Z, Z, use.B);
    if (l.kind === 'beam') {
      var kb = B3.kLocal(L, Number(l.E), l.G !== undefined ? Number(l.G) : Number(l.E) / (2 * (1 + (l.nu === undefined ? 0.3 : Number(l.nu)))), l.sec, use.kl); kl = kb.k;
      if (l.rho > 0 && !noMass) out.M = B3.btab(out.B, B3.mLocal(L, Number(l.rho), l.sec, kb.py, kb.pz, use.ml), use.M);
    } else { var kk = l.k === undefined ? LINK * (ref || linkRef(model)) : Number(l.k); kl = B3.kLocal(L, 1, 1, { A: kk * L, Iy: kk * L * L * L / 12, Iz: kk * L * L * L / 12, J: kk * L * L * L / 3, Asy: 0, Asz: 0 }, use.kl).k; out.k = kk; }
    out.kl = kl;
    if (!noK || l.on !== undefined) out.K = B3.btab(out.B, kl, use.K);
    if (l.on !== undefined) {   // the same beam over the movements of the nodes its ends sit on
      var wd = 3 * (l.on[0].length + l.on[1].length), wide = use.K ? ROOMS[wd] || (ROOMS[wd] = roomG(wd)) : roomG(wd);
      out.on = l.on; out.G = wide.G; out.w = beamTie(X, l, ax, L, wide.G);
      out.B = mulG(out.B, wide.G, wd, wide.B); out.K = turnG(wide.G, out.K, wd, wide.K); if (out.M) out.M = turnG(wide.G, out.M, wd, wide.M);
    }
    return out;
  }
  /* What every line part carries for nodal values U. N is the pull along the part (push when negative), ext how much longer it got
     (a spring whose ends sit in one place has no line: its N and ext are how far the ends moved apart, never negative).
     Beams and links also give f: the twelve forces and moments on their two ends in their own axes (x along the part, from a to b). */
  function lineForces(model, U) {
    var nd = dims(model).nd, out = [], ref = nLines(model) ? linkRef(model) : 1;
    for (var e = 0; e < nLines(model); e++) {
      var q = linePart(model, model.lines[e], ref, true, ROOM, true), i, j, s;
      if (!q.kl) {
        var ext = 0;
        if (q.ax) for (i = 0; i < 3; i++) ext += q.ax[i] * (U[nd * q.b + i] - U[nd * q.a + i]);
        else ext = Math.hypot(U[nd * q.b] - U[nd * q.a], U[nd * q.b + 1] - U[nd * q.a + 1], U[nd * q.b + 2] - U[nd * q.a + 2]);
        out.push({ kind: q.kind, L: q.L, N: q.k * ext, ext: ext });
        continue;
      }
      var ue = new Float64Array(12), ul = new Float64Array(12), f = new Float64Array(12);
      var wd = q.on ? q.w : 12;
      if (q.on) { ue = []; q.on[0].concat(q.on[1]).forEach(function (n) { ue.push(U[3 * n], U[3 * n + 1], U[3 * n + 2]); }); }
      else for (i = 0; i < 6; i++) { ue[i] = U[6 * q.a + i]; ue[6 + i] = U[6 * q.b + i]; }
      for (i = 0; i < 12; i++) { s = 0; for (j = 0; j < wd; j++) s += q.B[i * wd + j] * ue[j]; ul[i] = s; }
      for (i = 0; i < 12; i++) { s = 0; for (j = 0; j < 12; j++) s += q.kl[i * 12 + j] * ul[j]; f[i] = s; }
      out.push({ kind: q.kind, L: q.L, N: f[6], ext: ul[6] - ul[0], f: f, R: q.R });
    }
    return out;
  }
  /* ---------- joints: one node tied to a ring or a patch of nodes ----------
     A beam ends in a single node, a wall is many nodes. Tying the beam to one node of the wall would put its whole force and
     moment on a point, which no thin wall can take: the stress there grows without end as the mesh is refined, and the wall
     gives no firm hold against turning. A joint ties the beam's end node to several nodes of the wall with stiff links, so that
     they move as one rigid piece, as the flange or the end plate of a real joint does. */
  /* Add a node at p = [x, y, z] that belongs to no element yet. Gives its number. */
  function addNode(model, p) { return addNodes(model, [p])[0]; }
  /* Add a node at each of these points in one go, so the coordinates are copied once. Gives their numbers, in the same order. */
  function addNodes(model, pts) {
    if (!pts.length) return [];
    var n = model.X.length / 3, X = new Float64Array(3 * (n + pts.length));
    X.set(model.X);
    var out = pts.map(function (p, i) { var o = 3 * (n + i); X[o] = p[0]; X[o + 1] = p[1]; X[o + 2] = p[2]; return n + i; });
    model.X = X;
    return out;
  }
  /* The nodes of the mesh within r of the point p (nodes that only line parts use are left out), nearest first. */
  function nodesNear(model, p, r) {
    var X = model.X, used = new Uint8Array(X.length / 3), out = [], i;
    for (i = 0; i < model.conn.length; i++) used[model.conn[i]] = 1;
    for (i = 0; i < used.length; i++) if (used[i]) { var d = Math.hypot(X[3 * i] - p[0], X[3 * i + 1] - p[1], X[3 * i + 2] - p[2]); if (d <= r) out.push([d, i]); }
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    return out.map(function (q) { return q[1]; });
  }
  /* Tie the node `centre` to every node of `ring` with stiff links (shell models). A ring node that sits on the centre itself
     cannot take a link and is refused. Gives { centre, lines: the numbers of the links in model.lines }. opt.k sets their stiffness. */
  function joint(model, centre, ring, opt) {
    if (dims(model).nd !== 6) throw new Error('joint: a joint needs nodes that can turn, so it is for shell and joined models');
    if (!ring || !ring.length) throw new Error('joint: there is no node to tie to');
    if (!model.lines) model.lines = [];
    var out = { centre: centre, lines: [] }, X = model.X, seen = {}, i;
    for (i = 0; i < ring.length; i++) {
      var b = ring[i];
      if (b === centre || seen[b]) continue;
      if (!(Math.hypot(X[3 * b] - X[3 * centre], X[3 * b + 1] - X[3 * centre + 1], X[3 * b + 2] - X[3 * centre + 2]) > 0)) throw new Error('joint: a node of the ring sits on the centre');
      seen[b] = 1;
      var l = { kind: 'link', a: centre, b: b }; if (opt && opt.k !== undefined) l.k = opt.k;
      out.lines.push(model.lines.length); model.lines.push(l);
    }
    if (!out.lines.length) throw new Error('joint: there is no node to tie to');
    return out;
  }
  /* Where a shell meets bricks in a joined model, sharing nodes alone leaves a hinge: the bricks hold the shell's edge in place and
     do not stop it turning. A seam closes it: every node of `nodes` (nodes of the shell's edge) is tied by stiff links to the brick
     nodes that lie under the shell's own thickness there, in line with its normal; where the bricks are larger than that, to the
     nearest one on each side. So the edge turns as the solid under it does, and hands its moment to the whole depth it covers.
     opt.reach limits how far such a node may be (default: no limit), opt.k sets the stiffness. Gives the joints, one a node. */
  function seam(model, nodes, opt) {
    if (model.kind !== 'joined' && !nSolids(model)) throw new Error('seam: it joins a shell to bricks, so it is for models that have both');
    opt = opt || {};
    var X = model.X, c = model.conn, row = dims(model).nen, ne = c.length / row, nn = X.length / 3, nrm = new Float64Array(3 * nn), thick = new Float64Array(nn), solid = new Uint8Array(nn), e, k, out = [];
    for (e = 0; e < 8 * nSolids(model); e++) solid[model.solids.conn[e]] = 1;
    for (e = 0; e < ne; e++) {
      if (!isShell(model, e)) { for (k = 0; k < 8; k++) solid[c[8 * e + k]] = 1; continue; }
      var a = c[row * e], b = c[row * e + 1], d = c[row * e + 2], f = c[row * e + 3], te = Number(model.mat[model.emat ? model.emat[e] : 0].t);
      var p = [X[3 * d] - X[3 * a], X[3 * d + 1] - X[3 * a + 1], X[3 * d + 2] - X[3 * a + 2]], q = [X[3 * f] - X[3 * b], X[3 * f + 1] - X[3 * b + 1], X[3 * f + 2] - X[3 * b + 2]];
      var n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], s = Math.hypot(n[0], n[1], n[2]) || 1;
      for (k = 0; k < 4; k++) { var m = c[row * e + k], sg = nrm[3 * m] * n[0] + nrm[3 * m + 1] * n[1] + nrm[3 * m + 2] * n[2] < 0 ? -1 : 1; nrm[3 * m] += sg * n[0] / s; nrm[3 * m + 1] += sg * n[1] / s; nrm[3 * m + 2] += sg * n[2] / s; if (te > thick[m]) thick[m] = te; }
    }
    var bricks = []; for (k = 0; k < nn; k++) if (solid[k]) bricks.push(k);
    for (var i = 0; i < nodes.length; i++) {
      var A = nodes[i], nl = Math.hypot(nrm[3 * A], nrm[3 * A + 1], nrm[3 * A + 2]), best = [-1, -1], bd = [Infinity, Infinity], under = [], foot = 0.525 * thick[A];
      if (!(nl > 0)) throw new Error('seam: node ' + A + ' is not on a shell');
      var ax = X[3 * A], ay = X[3 * A + 1], az = X[3 * A + 2], n0 = nrm[3 * A], n1 = nrm[3 * A + 1], n2 = nrm[3 * A + 2], far = [Infinity, Infinity];   // far: a square of the distance past which a node on that side cannot count any more
      for (var h = 0; h < bricks.length; h++) {
        var B = bricks[h]; if (B === A) continue;
        var r0 = X[3 * B] - ax, r1 = X[3 * B + 1] - ay, r2 = X[3 * B + 2] - az, dn = r0 * n0 + r1 * n1 + r2 * n2, dd = r0 * r0 + r1 * r1 + r2 * r2;
        if (dd > far[dn > 0 ? 0 : 1] || dn * dn < 0.8 * dd * nl * nl) continue;   // clearly too far, or clearly off the normal: both with room to spare, so the test below decides every close case
        var L = Math.hypot(r0, r1, r2);
        if (!(L > 0) || (opt.reach && L > opt.reach)) continue;
        var cs = dn / (L * nl), side = cs > 0 ? 0 : 1;
        if (!(Math.abs(cs) > 0.9)) continue;
        if (L <= foot) under.push(B);
        if (L < bd[side]) { bd[side] = L; best[side] = B; far[side] = 1.000001 * Math.max(L, foot) * Math.max(L, foot); }
      }
      // the nearest on each side, unless it is far beyond the other side's: then that side has no brick next to the shell
      var near = Math.min(bd[0], bd[1]), ring = under.slice(); best.forEach(function (v, sd) { if (v >= 0 && !(bd[sd] <= foot) && bd[sd] <= 2.5 * near) ring.push(v); });
      if (!ring.length) throw new Error('seam: no brick node lies beside node ' + A + ' along the normal of its shell');
      out.push(joint(model, A, ring, opt));
    }
    return out;
  }
  /* What a joint passes on for nodal values U: the force and the moment about its centre that its links put on the ring together,
     in the model's axes, and the largest force in a single link. lf: what lineForces gives for this same U, when the caller has it already. */
  function jointForces(model, U, jt, lf) {
    var all = lf || lineForces(model, U), X = model.X, f = [0, 0, 0], m = [0, 0, 0], most = 0, c = jt.centre, i, d;
    for (i = 0; i < jt.lines.length; i++) {
      var q = all[jt.lines[i]], l = model.lines[jt.lines[i]], R = q.R, fb = [0, 0, 0], mb = [0, 0, 0];
      // the link's own end forces at b (entries 6 to 11) act on the link; the ring gets the opposite. Turn them to the model's axes.
      for (d = 0; d < 3; d++) { fb[d] = -(R[d] * q.f[6] + R[3 + d] * q.f[7] + R[6 + d] * q.f[8]); mb[d] = -(R[d] * q.f[9] + R[3 + d] * q.f[10] + R[6 + d] * q.f[11]); }
      var r = [X[3 * l.b] - X[3 * c], X[3 * l.b + 1] - X[3 * c + 1], X[3 * l.b + 2] - X[3 * c + 2]], rxf = cross(r, fb);
      for (d = 0; d < 3; d++) { f[d] += fb[d]; m[d] += mb[d] + rxf[d]; }
      most = Math.max(most, Math.hypot(fb[0], fb[1], fb[2]));
    }
    return { f: f, m: m, most: most };
  }
  /* ---------- how the parts look ----------
     A beam drawn as a line says nothing about its size, and beside a meshed wall it misleads. So every part gets a surface of
     its own, made of four-cornered faces on points that ride on the part's nodes: a beam or a rod as the tube or box of its
     section, a link or a spring as a thin stick, a mass as a small block, a spring to the ground as a short leg under its node; a mass or a spring marked `inside` a part is not drawn.
     Gives { nv, V (the points, 3 each), node (the node each point rides on), quad (4 points each, anticlockwise from outside),
     ql (the line part of each face, or -1 - point number), kind (0 beam or rod, 1 link, 2 spring, 3 mass, 4 leg, per face),
     end (0 or 1: which end of its part a point sits on), wy, wz (where on the section's wall a beam's point sits) }.
     rig, rigs: for a point of a beam that sits on several nodes the number of its end in `rigs`, a list of those nodes; -1 for any other point.
     thin: the half width of sticks, legs and blocks, in metres (they have no size of their own).
     A beam may say how its body is drawn past its two nodes, where it runs on into another part: draw { a, b } lengthens it by so many
     metres beyond each end, and { va, vb } shorten that by so much for each metre a point sits off the middle of the section, which
     cuts the end to a point as where three boxes meet. { ma, mb }, a unit vector at either end, is the plane through the node that
     the body runs on to where it meets another beam at an angle, so the two meet in a mitre: ma is the beam's own way in at end a
     less the other's way in, made one long. Either may also be a list of planes through the node, such as the faces of a wall a bar
     ends against from outside its bend, and the body runs on to the farthest of them; { na, nb } is such a list where the bar meets
     the inside of the bend, and the body runs on to the nearest. The body is only lengthened, never cut short. These change the
     picture only.
     model.bars: T bars drawn beside the beams, each point of them on a few nodes of a plate (see barsOf in inmodel3s.js); a beam marked `drawn` is one they stand for. */
  function partSkin(model, thin) {
    var X = model.X, nd = dims(model).nd, V = [], node = [], rig = [], rigs = [], end = [], wy = [], wz = [], quad = [], ql = [], kind = [], NS = 12, i, k;
    function pt(n, off, e, y, z, g) { var c = g === undefined ? [X[3 * n], X[3 * n + 1], X[3 * n + 2]] : rigs[g].c; V.push(c[0] + off[0], c[1] + off[1], c[2] + off[2]); rig.push(g === undefined ? -1 : g); node.push(n); end.push(e); wy.push(y || 0); wz.push(z || 0); return node.length - 1; }
    function tubeOf(l, i, ring, kd, open) {   // ring: [[y, z], ...] round the section, anticlockwise seen from end b; open: a strip, not closed
      var d = lineVec(X, l), L = Math.hypot(d[0], d[1], d[2]); if (!(L > 0)) return;
      var R = beams().rotOf([d[0] / L, d[1] / L, d[2] / L], l.up || [0, 0, 1]), A = [], Bv = [], q, dr = l.draw, o = l.kind === 'beam' && l.off ? l.off : [0, 0, 0];
      var mit = function (m, s, w) {   // how far a point at w off the node runs on to the plane m through it (s: 1 at end a, -1 at end b)
        var c = s * (m[0] * d[0] + m[1] * d[1] + m[2] * d[2]) / L; return c > 0.2 ? (m[0] * w[0] + m[1] * w[1] + m[2] * w[2]) / c : NaN;
      }, runOn = function (m, s, w, near) {   // to the plane m, or to the farthest (nearest) of a list of planes; never back
        var ms = typeof m[0] === 'number' ? [m] : m, e = NaN;
        for (var j = 0; j < ms.length; j++) { var q = mit(ms[j], s, w); if (q === q) e = e === e ? (near ? Math.min(e, q) : Math.max(e, q)) : q; }
        return e > 0 ? Math.min(e, 1) : 0;
      };
      var ga, gb; if (l.on) { ga = rigs.push({ on: l.on[0], c: mid(X, l.on[0]) }) - 1; gb = rigs.push({ on: l.on[1], c: mid(X, l.on[1]) }) - 1; }
      for (q = 0; q < ring.length; q++) {
        var y = ring[q][0], z = ring[q][1], off = [o[0] + R[3] * y + R[6] * z, o[1] + R[4] * y + R[7] * z, o[2] + R[5] * y + R[8] * z];
        var ea = dr ? (Number(dr.a) || 0) - (Number(dr.va) || 0) * Math.abs(y) + (dr.ma ? runOn(dr.ma, 1, off) : 0) + (dr.na ? runOn(dr.na, 1, off, true) : 0) : 0, eb = dr ? (Number(dr.b) || 0) - (Number(dr.vb) || 0) * Math.abs(y) + (dr.mb ? runOn(dr.mb, -1, off) : 0) + (dr.nb ? runOn(dr.nb, -1, off, true) : 0) : 0;
        A.push(pt(l.a, [off[0] - ea * d[0] / L, off[1] - ea * d[1] / L, off[2] - ea * d[2] / L], 0, y, z, ga)); Bv.push(pt(l.b, [off[0] + eb * d[0] / L, off[1] + eb * d[1] / L, off[2] + eb * d[2] / L], 1, y, z, gb));
      }
      for (q = 0; q < (open ? ring.length - 1 : ring.length); q++) { var r = (q + 1) % ring.length; quad.push(A[q], A[r], Bv[r], Bv[q]); ql.push(i); kind.push(kd); }
    }
    function round(r, n) { var out = []; for (var q = 0; q < n; q++) out.push([r * Math.cos(2 * Math.PI * q / n), r * Math.sin(2 * Math.PI * q / n)]); return out; }
    function block(n, c, h, id, kd) {   // a box about the point c (given from node n), half sizes h
      var P = [], q, CX = [-1, 1, 1, -1], CY = [-1, -1, 1, 1], F6 = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      for (q = 0; q < 8; q++) P.push(pt(n, [c[0] + CX[q & 3] * h[0], c[1] + CY[q & 3] * h[1], c[2] + (q & 4 ? h[2] : -h[2])], 0));
      for (q = 0; q < 6; q++) { quad.push(P[F6[q][0]], P[F6[q][1]], P[F6[q][2]], P[F6[q][3]]); ql.push(id); kind.push(kd); }
    }
    for (i = 0; i < nLines(model); i++) {
      var l = model.lines[i]; if (lineFault(model, l)) continue;
      if (l.drawn) continue;    // bars of the structure are drawn in its place
      if (l.inside) continue;   // a link inside a closed part, such as the ring of a bulkhead in a hull of plates, is not drawn
      if (l.kind === 'beam') {
        var s = l.sec;
        if (s.kind === 'T') { var zb = -s.yc, zt = s.hw - s.yc, zf = zt + s.tf / 2; tubeOf(l, i, [[0, zb], [0, zt]], 0, true); tubeOf(l, i, [[-s.bf / 2, zf], [s.bf / 2, zf]], 0, true); }   // its web and its flange
        else if (s.kind === 'flat') tubeOf(l, i, [[-s.b / 2, 0], [s.b / 2, 0]], 0, true);
        else if (s.kind === 'box') tubeOf(l, i, l.draw && (l.draw.va || l.draw.vb) ? [[s.b / 2, s.h / 2], [0, s.h / 2], [-s.b / 2, s.h / 2], [-s.b / 2, -s.h / 2], [0, -s.h / 2], [s.b / 2, -s.h / 2]] : [[s.b / 2, s.h / 2], [-s.b / 2, s.h / 2], [-s.b / 2, -s.h / 2], [s.b / 2, -s.h / 2]], 0);
        else tubeOf(l, i, round(s.kind === 'tube' ? s.D / 2 : Math.sqrt(s.A / Math.PI), NS), 0);
      }
      else if (l.kind === 'rod') tubeOf(l, i, round(Math.max(thin, Math.sqrt(Number(l.A) / Math.PI)), 8), 0);
      else tubeOf(l, i, round(l.kind === 'spring' ? 1.6 * thin : thin, l.kind === 'spring' ? 4 : 3), l.kind === 'link' ? 1 : 2);
    }
    for (i = 0; i < nPoints(model); i++) {
      var p = model.points[i]; if (pointFault(model, p)) continue;
      if (p.m > 0 && !p.inside) block(p.n, [0, 0, 0], [5 * thin, 5 * thin, 5 * thin], -1 - i, 3);   // a mass inside a part, such as ballast, is not drawn
      if (pointSpring(p, nd) && !p.inside) { block(p.n, [0, 0, -6 * thin], [1.2 * thin, 1.2 * thin, 6 * thin], -1 - i, 4); block(p.n, [0, 0, -12.6 * thin], [6 * thin, 6 * thin, 0.6 * thin], -1 - i, 4); }
    }
    var bars = model.bars, on = null, foot = null, q;   // foot: how far the web is drawn off its plate in the enlarged shape alone, where its foot would otherwise show through a plate that folds between two points
    if (bars) {   // two strips each, the web and the flange, from point to point
      on = node.map(function () { return -1; }); foot = V.map(function () { return 0; });
      for (i = 0; i < bars.count; i++) {
        var s0 = bars.sec, z0 = -s0.yc, z1 = s0.hw - s0.yc, zf = z1 + s0.tf / 2, last = null, up = null;
        for (var j = bars.bar[i]; j < bars.bar[i + 1]; j++) {
          var c = [0, 0, 0], nb0 = bars.n[4 * j], bw = -1, jd = j + 1 < bars.bar[i + 1] ? j : j - 1, dir = [0, 0, 0], P4 = [];
          for (k = 0; k < 4; k++) { var bn = bars.n[4 * j + k], ww = bars.w[4 * j + k]; if (ww > bw) { bw = ww; nb0 = bn; } for (q = 0; q < 3; q++) { c[q] += ww * X[3 * bn + q]; dir[q] += bars.w[4 * jd + 4 + k] * X[3 * bars.n[4 * jd + 4 + k] + q] - bars.w[4 * jd + k] * X[3 * bars.n[4 * jd + k] + q]; } }
          up = [bars.up[3 * j], bars.up[3 * j + 1], bars.up[3 * j + 2]]; var side = [up[1] * dir[2] - up[2] * dir[1], up[2] * dir[0] - up[0] * dir[2], up[0] * dir[1] - up[1] * dir[0]], sl = Math.hypot(side[0], side[1], side[2]) || 1, e0 = model.mat[bars.pk[i]].t / 2 + s0.yc;
          [[0, z0], [0, z1], [-s0.bf / 2, zf], [s0.bf / 2, zf]].forEach(function (yz, a) { var h = e0 + yz[1], f = a ? 0 : 0.4 * s0.hw; foot.push(f * up[0], f * up[1], f * up[2]); V.push(c[0] + up[0] * h + side[0] / sl * yz[0], c[1] + up[1] * h + side[1] / sl * yz[0], c[2] + up[2] * h + side[2] / sl * yz[0]); rig.push(-1); node.push(nb0); end.push(0); wy.push(yz[0]); wz.push(yz[1]); on.push(j); P4.push(node.length - 1); });
          if (last) { quad.push(last[0], last[1], P4[1], P4[0], last[2], last[3], P4[3], P4[2]); ql.push(-1, -1); kind.push(0, 0); }
          last = P4;
        }
      }
    }
    /* bricks beside the shells: their outside faces (a face that only one brick has), on the nodes themselves; kind 5 */
    var edge = [], nb = nSolids(model);
    if (nb) {
      var sc = model.solids.conn, once = new Map(), at = new Map(), es = new Set(), e, f, key;
      for (e = 0; e < nb; e++) for (f = 0; f < 6; f++) {
        key = FACE[f].map(function (j) { return sc[8 * e + j]; }).sort(function (a, b) { return a - b; }).join(',');
        once.set(key, once.has(key) ? null : [e, f]);
      }
      var sv = function (n) { var v = at.get(n); if (v === undefined) { v = pt(n, [0, 0, 0], 0); at.set(n, v); } return v; };
      once.forEach(function (hit) {
        if (!hit) return;
        var c4 = FACE[hit[1]].map(function (j) { return sv(sc[8 * hit[0] + j]); });
        quad.push(c4[0], c4[1], c4[2], c4[3]); ql.push(-1 - nPoints(model) - hit[0]); kind.push(5);
        for (k = 0; k < 4; k++) { var a = c4[k], b = c4[(k + 1) % 4], ek = a < b ? a + '_' + b : b + '_' + a; if (!es.has(ek)) { es.add(ek); edge.push(a, b); } }
      });
    }
    return { nv: node.length, V: new Float32Array(V), node: new Int32Array(node), rig: new Int32Array(rig), rigs: rigs, end: new Uint8Array(end), wy: new Float32Array(wy), wz: new Float32Array(wz),
      quad: new Int32Array(quad), ql: new Int32Array(ql), kind: new Uint8Array(kind), edge: new Int32Array(edge), on: on ? new Int32Array(on) : null, foot: foot ? Float32Array.from({ length: V.length }, function (z, i) { return foot[i] || 0; }) : null };
  }
  /* What each point of the drawn bars reads its stress from: the ends of the beams of its own kind on its nodes, averaged at each node, in the shares of the nodes that have such
     beams. A point with none beside it (at a plate's rim) reads what the nearest point of its bar does. */
  function barEnds(model) {
    var B = model.bars; if (B.ends) return B.ends;
    var slots = new Map(), list = [], np = B.n.length / 4, at = new Int32Array(4 * np).fill(-1), w = new Float32Array(4 * np), from = new Int32Array(np), i, j, k;
    model.lines.forEach(function (l, q) { if (l.drawn) [[l.a, 0], [l.b, 1]].forEach(function (e) { var key = l.role + '|' + e[0], s = slots.get(key); if (s === undefined) { s = list.length; slots.set(key, s); list.push([]); } list[s].push(q, e[1]); }); });
    for (i = 0; i < B.count; i++) {
      var good = [];
      for (j = B.bar[i]; j < B.bar[i + 1]; j++) {
        var sum = 0; from[j] = j;
        for (k = 0; k < 4; k++) { var s = slots.get(B.names[B.role[i]] + '|' + B.n[4 * j + k]); if (s !== undefined && B.w[4 * j + k] > 1e-6) { at[4 * j + k] = s; w[4 * j + k] = B.w[4 * j + k]; sum += w[4 * j + k]; } }
        if (sum > 1e-3) { good.push(j); for (k = 0; k < 4; k++) w[4 * j + k] /= sum; } else from[j] = -1;
      }
      for (j = B.bar[i]; j < B.bar[i + 1]; j++) if (from[j] < 0) from[j] = good.reduce(function (a, g) { return a < 0 || Math.abs(g - j) < Math.abs(a - j) ? g : a; }, -1);
    }
    return (B.ends = { list: list, at: at, w: w, from: from });
  }
  /* The stresses of the bricks beside the shells, smoothed from their centres to their nodes: six a node (xx yy zz xy yz zx, Pa),
     NaN at a node that no brick has. */
  function solidNodal(model, U, cen) {
    var nb = nSolids(model), D = dims(model), out = new Float64Array(6 * D.nn).fill(NaN); if (!nb) return out;
    cen = cen || centres(model, U); var cnt = new Uint16Array(D.nn), sc = model.solids.conn, e, k, j, n;
    for (e = 0; e < nb; e++) for (k = 0; k < 8; k++) { n = sc[8 * e + k]; if (!cnt[n]) for (j = 0; j < 6; j++) out[6 * n + j] = 0; cnt[n]++; for (j = 0; j < 6; j++) out[6 * n + j] += cen[6 * (D.ne + e) + j]; }
    for (n = 0; n < D.nn; n++) if (cnt[n] > 1) for (j = 0; j < 6; j++) out[6 * n + j] /= cnt[n];
    return out;
  }
  var COMP6 = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx'];
  /* One result out of six stresses: 'vm', a component, or the largest ('p1') or smallest ('p3') principal stress. */
  function stressOf6(s, id) {
    var c = COMP6.indexOf(id); if (c >= 0) return s[c];
    if (id === 'vm') return vonMises3(s);
    var a = s[0], b = s[1], cc = s[2], d = s[3], e = s[4], f = s[5], off = d * d + e * e + f * f, q = (a + b + cc) / 3;
    if (off <= 1e-24 * (a * a + b * b + cc * cc + 1e-300)) return id === 'p1' ? Math.max(a, b, cc) : Math.min(a, b, cc);
    var p = sqrt(((a - q) * (a - q) + (b - q) * (b - q) + (cc - q) * (cc - q) + 2 * off) / 6);
    var A = (a - q) / p, B = (b - q) / p, C = (cc - q) / p, Dd = d / p, Ee = e / p, Ff = f / p;
    var r = (A * (B * C - Ee * Ee) - Dd * (Dd * C - Ee * Ff) + Ff * (Dd * Ee - B * Ff)) / 2, phi = Math.acos(Math.max(-1, Math.min(1, r))) / 3;
    return id === 'p1' ? q + 2 * p * Math.cos(phi) : q + 2 * p * Math.cos(phi + 2 * Math.PI / 3);
  }
  /* A result on the faces of the bricks drawn by partSkin: its value at every point of the surface (NaN off the bricks), the lowest
     and the highest, and the nodes they are at. id as in stressOf6. S6: the stresses at the nodes when they are already worked out. */
  function skinSolid(model, sk, U, id, S6) {
    var out = new Float32Array(sk.nv).fill(NaN), lo = Infinity, hi = -Infinity, loAt = -1, hiAt = -1, q, k;
    if (!nSolids(model)) return { v: out, lo: 0, hi: 0, loAt: -1, hiAt: -1 };
    S6 = S6 || solidNodal(model, U);
    for (q = 0; q < sk.ql.length; q++) if (sk.kind[q] === 5) for (k = 0; k < 4; k++) {
      var v = sk.quad[4 * q + k]; if (out[v] === out[v]) continue;
      var n = sk.node[v], x = stressOf6(S6.subarray(6 * n, 6 * n + 6), id); out[v] = x;
      if (x < lo) { lo = x; loAt = n; } if (x > hi) { hi = x; hiAt = n; }
    }
    return { v: out, lo: isFinite(lo) ? lo : 0, hi: isFinite(hi) ? hi : 0, loAt: loAt, hiAt: hiAt };
  }
  /* How far every point of that surface moves for nodal values U (3 each): it rides on its node and turns with it.
     U may hold nd values per node (a result) or be a mode shape in the same layout. */
  function skinMotion(model, sk, U) {
    var nd = dims(model).nd, X = model.X, D = new Float32Array(3 * sk.nv);
    var ends = sk.rigs.map(function (g) { var T = g.T || (g.T = seat(X, g.on).T); return T.map(function (row) { var s = 0; g.on.forEach(function (n, k) { s += row[3 * k] * U[nd * n] + row[3 * k + 1] * U[nd * n + 1] + row[3 * k + 2] * U[nd * n + 2]; }); return s; }); });
    for (var v = 0; v < sk.nv; v++) {
      var n = sk.node[v], o = nd * n, ux = U[o], uy = U[o + 1], uz = U[o + 2];
      if (sk.on && sk.on[v] >= 0) {   // a drawn bar: what each of its nodes would carry it along, in their shares
        var B = model.bars, j = 4 * sk.on[v]; ux = uy = uz = 0;
        for (var h = 0; h < 4; h++) {
          var wh = B.w[j + h], m = B.n[j + h], q = nd * m, sx = sk.V[3 * v] - X[3 * m], sy = sk.V[3 * v + 1] - X[3 * m + 1], sz = sk.V[3 * v + 2] - X[3 * m + 2]; if (!wh) continue;
          ux += wh * (U[q] + U[q + 4] * sz - U[q + 5] * sy); uy += wh * (U[q + 1] + U[q + 5] * sx - U[q + 3] * sz); uz += wh * (U[q + 2] + U[q + 3] * sy - U[q + 4] * sx);
        }
        D[3 * v] = ux; D[3 * v + 1] = uy; D[3 * v + 2] = uz; continue;
      }
      if (sk.rig[v] >= 0) {
        var g = ends[sk.rig[v]], c = sk.rigs[sk.rig[v]].c, px = sk.V[3 * v] - c[0], py = sk.V[3 * v + 1] - c[1], pz = sk.V[3 * v + 2] - c[2];
        ux = g[0] + g[4] * pz - g[5] * py; uy = g[1] + g[5] * px - g[3] * pz; uz = g[2] + g[3] * py - g[4] * px;
      }
      else if (nd === 6) { var rx = sk.V[3 * v] - X[3 * n], ry = sk.V[3 * v + 1] - X[3 * n + 1], rz = sk.V[3 * v + 2] - X[3 * n + 2], a = U[o + 3], b = U[o + 4], c = U[o + 5]; ux += b * rz - c * ry; uy += c * rx - a * rz; uz += a * ry - b * rx; }
      D[3 * v] = ux; D[3 * v + 1] = uy; D[3 * v + 2] = uz;
    }
    return D;
  }
  /* The largest von Mises stress in the wall of any beam, at both its ends and at the points of its section that partSkin draws, the part it is in and which end of it (0 or 1). lf: what lineForces gives. */
  function beamTop(model, lf) {
    var B3 = beams(), top = 0, at = -1, end = 0;
    (model.lines || []).forEach(function (l, i) {
      if (l.kind !== 'beam' || !l.sec.kind || l.inside) return;
      var s = l.sec, e = lf[i].f, pts = s.kind === 'T' ? [[0, -s.yc], [0, s.hw - s.yc], [-s.bf / 2, s.hw - s.yc + s.tf / 2], [s.bf / 2, s.hw - s.yc + s.tf / 2]] : s.kind === 'flat' ? [[-s.b / 2, 0], [s.b / 2, 0]] : s.kind === 'tube' ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (q) { return [s.D / 2 * Math.cos(Math.PI * q / 6), s.D / 2 * Math.sin(Math.PI * q / 6)]; }) : [];
      [0, lf[i].L].forEach(function (x) { pts.forEach(function (p) { var v = B3.stressOf('vm', B3.wallStress(s, { N: -e[0], Vy: -e[1], Vz: -e[2], T: -e[3], My: -e[4] - x * e[2], Mz: -e[5] + x * e[1] }, p[0], p[1])); if (v > top) { top = v; at = i; end = x > 0 ? 1 : 0; } }); });
    });
    return { top: top, at: at, end: end };
  }
  /* The stress in the wall of every beam and rod for nodal values U, at the points of the surface: id is 'vm' (von Mises),
     'xx' (along the part) or 'tau' (shear in the wall), in Pa. Points of links, springs, masses and legs get NaN: they have no wall.
     Also gives the largest von Mises value of any beam or rod and the part it is in.
     lf: what lineForces gives for this same U, when the caller has it already. */
  function skinStress(model, sk, U, id, S6, lf) {
    lf = lf || lineForces(model, U);
    var B3 = beams(), out = new Float32Array(sk.nv).fill(NaN), per = new Int32Array(sk.nv).fill(-1), top = 0, topAt = -1, topEnd = 0, q, k;
    for (q = 0; q < sk.ql.length; q++) if (sk.kind[q] === 0) for (k = 0; k < 4; k++) per[sk.quad[4 * q + k]] = sk.ql[q];
    for (var v = 0; v < sk.nv; v++) {
      var i = per[v]; if (i < 0) continue;
      var l = model.lines[i], f = lf[i], s;
      if (l.kind === 'rod') s = [f.N / Number(l.A), 0];
      else {
        var x = sk.end[v] ? f.L : 0, e = f.f, sec = l.sec.kind ? l.sec : { kind: 'tube', D: 2 * Math.sqrt(l.sec.A / Math.PI), t: Math.sqrt(l.sec.A / Math.PI), A: l.sec.A, Iy: l.sec.Iy, Iz: l.sec.Iz };
        s = B3.wallStress(sec, { N: -e[0], Vy: -e[1], Vz: -e[2], T: -e[3], My: -e[4] - x * e[2], Mz: -e[5] + x * e[1] }, sk.wy[v], sk.wz[v]);
      }
      var vm = B3.stressOf('vm', s); if (vm > top) { top = vm; topAt = i; }
      out[v] = id === 'vm' ? vm : B3.stressOf(id === 'xx' ? 'xx' : 'tau', s);
    }
    if (sk.on) {   // the drawn bars: what the beams on their nodes carry, for one bar
      var E = barEnds(model), B = model.bars, G = new Float64Array(6 * E.list.length);
      E.list.forEach(function (li, j) { for (var a = 0; a < li.length; a += 2) { var l = model.lines[li[a]], e = lf[li[a]].f, x = li[a + 1] ? lf[li[a]].L : 0, g = 1 / ((l.sec.n || 1) * li.length / 2); [-e[0], -e[1], -e[2], -e[3], -e[4] - x * e[2], -e[5] + x * e[1]].forEach(function (z, c) { G[6 * j + c] += g * z; }); } });
      var bt = beamTop(model, lf); top = bt.top; topAt = bt.at; topEnd = bt.end;   // the largest is that of the beams themselves, as they are solved
      for (v = 0; v < sk.nv; v++) {
        if (sk.on[v] < 0) continue; var j = E.from[sk.on[v]], F6 = [0, 0, 0, 0, 0, 0]; if (j < 0) continue;
        for (k = 0; k < 4; k++) if (E.at[4 * j + k] >= 0) for (q = 0; q < 6; q++) F6[q] += E.w[4 * j + k] * G[6 * E.at[4 * j + k] + q];
        s = B3.wallStress(B.sec, { N: F6[0], Vy: F6[1], Vz: F6[2], T: F6[3], My: F6[4], Mz: F6[5] }, sk.wy[v], sk.wz[v]); out[v] = B3.stressOf(id === 'vm' ? 'vm' : id === 'xx' ? 'xx' : 'tau', s);
      }
    }
    var sTop = 0, sAt = -1;
    if (id === 'vm' && nSolids(model)) { var ss = skinSolid(model, sk, U, 'vm', S6); for (v = 0; v < sk.nv; v++) if (ss.v[v] === ss.v[v]) out[v] = ss.v[v]; sTop = ss.hi; sAt = ss.hiAt; }
    return { v: out, top: top, topAt: topAt, topEnd: topEnd, sTop: sTop, sAt: sAt };
  }
  /* The first line part or point that cannot be used, as a refusal to solve; null when all are fine. */
  function linesRefused(model) {
    var i, why;
    for (i = 0; i < nLines(model); i++) { why = lineFault(model, model.lines[i]); if (why) return fail('badline', { at: i, why: why }); }
    for (i = 0; i < nPoints(model); i++) { why = pointFault(model, model.points[i]); if (why) return fail('badpoint', { at: i, why: why }); }
    return null;
  }
  /* The core's copy of this model (made again only when something changed). */
  function handle(model) {
    var sig = signature(model);
    if (last && last.model === model && last.sig === sig) return last.h;
    if (last) W.x.m3s_free(last.h);
    last = { model: model, sig: sig, h: makeModel(model) };
    return last.h;
  }
  function checked(h) { if (W.x.m3s_bad(h)) bad(); }
  function massTable(model, e) { var sh = isShell(model, e), p = W.put(elemX(model, e, sh ? 4 : 8), 'f64'); W.x.elem_mm(sh ? 0 : 1, p); W.done(); return W.out(0); }
  function elemK(model, e) {
    var h = handle(model); W.x.m3s_elem(h, e); checked(h);
    var m = W.out(2);
    return { K: W.out(0), mm: W.out(1), mt: m[0], mr: m[1], nz: model.kind === 'shell' ? [m[2], m[3], m[4]] : null, size: m[5], warp: m[6] };
  }

  /* ---------- numbering and the profile ---------- */
  function numOut() {
    var eq = Int32Array.from(W.out(0)), first = Int32Array.from(W.out(1)), ptr = W.out(2), s = W.out(3);
    return { eq: eq, n: s[0], first: first, ptr: ptr, size: s[1], work: s[2] };
  }
  /* Equation numbers for the unknowns that are not held, following a node order, and the profile of the matrix. */
  function number(model, fix, order) { var h = handle(model), pf = W.put(fix, 'u8'), po = order ? W.put(order, 'u32') : 0; W.x.m3s_number(h, pf, po, 0); W.done(); return numOut(); }
  /* The cheaper of the model's own node order and the Cuthill-McKee order. */
  function numbering(model, fix) { var h = handle(model), pf = W.put(fix, 'u8'); W.x.m3s_number(h, pf, 0, 1); W.done(); return numOut(); }
  /* Profile storage: row i holds columns first[i] .. i. */
  function assemble(model, num, shift) {
    var h = handle(model), pe = W.put(num.eq, 'f64'), pf = W.put(num.first, 'f64'), pp = W.put(num.ptr, 'f64');
    W.x.m3s_assemble(h, pe, pf, pp, num.n, shift || 0, shift === undefined ? 0 : 1); W.done(); checked(h);
    return { val: W.out(0), mass: shift === undefined ? null : [], warp: W.out(1)[0] };
  }
  /* L D L' in place. Returns -1, or the equation whose pivot is not safely positive. */
  function factor(val, num) {
    var pv = W.put(val, 'f64'), pf = W.put(num.first, 'f64'), pp = W.put(num.ptr, 'f64'), r = W.x.sky_factor(pv, pf, pp, num.n);
    W.write(pv, null, val); W.done(); return Number(r);
  }
  function backsolve(val, num, x, o) {   // x[o .. o+n-1] in place
    o = o || 0; var sub = x.subarray ? x.subarray(o, o + num.n) : x.slice(o, o + num.n);
    var pv = W.put(val, 'f64'), pf = W.put(num.first, 'f64'), pp = W.put(num.ptr, 'f64'), px = W.put(sub, 'f64');
    W.x.sky_backsolve(pv, pf, pp, num.n, px);
    var r = W.read(px, num.n); W.done();
    for (var i = 0; i < num.n; i++) x[o + i] = r[i];
  }

  var MSG = {
    empty: 'There is no model to solve.',
    nosupport: 'Add at least one support: choose Support, then tap an edge or a face.',
    noload: 'Add a load: choose Load, then tap a named edge or face, or switch on Own weight.',
    held: 'The load sits only where the structure is held, so nothing moves. Free that edge or face, or put the load somewhere else.',
    unstable: 'The model can still slide or turn as a whole, so it has no single answer. Hold it in every direction.',
    illcond: 'The answer cannot be trusted: the supports may not hold the structure firmly, or the values are extreme. Hold more edges or faces, then check the thickness and the material.',
    toobig: 'This mesh is too fine to solve on a phone. Choose a coarser mesh.'
  };
  function fail(code, extra) { var r = { ok: false, error: code, msg: MSG[code] }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }
  var CODE = [null, 'empty', 'nosupport', 'noload', 'held', 'unstable', 'illcond', 'toobig', 'stopped', null, 'lines'];
  MSG.stopped = 'The calculation was stopped.';
  MSG.joined = 'A model of shells and solids together cannot take part in this kind of run yet.';
  MSG.lines = 'Beams, rods, springs, links, point masses and springs to the ground cannot take part in this kind of run yet.';
  MSG.badline = 'A beam, rod, spring or link cannot be used as it is set.';
  MSG.badpoint = 'A point mass or a spring to the ground cannot be used as it is set.';
  var METHOD = [null, 'profile', 'sparse', 'cg', 'mixed', 'multigrid'];

  /* Forces in the nodes that go with nodal values U (K times U), element by element. */
  function internal(model, U) { var h = handle(model), p = W.put(U, 'f64'); W.x.m3s_internal(h, p); W.done(); checked(h); return W.out(0); }
  /* Solve K U = F with the unknowns marked in `fix` held at zero. fix: Uint8Array, F: Float64Array, both over all unknowns.
     opt: { cap (largest profile work, else refused), method ('profile' | 'sparse' | 'cg'), mem (bytes) } */
  function solve(model, fix, F, opt) {
    opt = opt || {};
    var D = dims(model);
    if (!D.nn || (!D.ne && !hasParts(model))) return fail('empty');
    var no = linesRefused(model); if (no) return no;
    if (model.kind === 'joined' || nSolids(model)) {   // the turns held for the bricks are no support: a model nothing else holds is told so
      var heldAny = false, i; for (i = 0; i < fix.length && !heldAny; i++) if (fix[i]) heldAny = true;
      for (i = 0; i < nPoints(model) && !heldAny; i++) if (pointSpring(model.points[i], 6)) heldAny = true;
      if (!heldAny) return fail('nosupport');
    }
    var h = handle(model), pf = W.put(turnsHeld(model, fix), 'u8'), pF = W.put(F, 'f64');
    var code = W.x.m3s_solve(h, pf, pF, opt.cap || 0, METHOD.indexOf(opt.method || null) > 0 ? METHOD.indexOf(opt.method) : 0, opt.mem || MEM, opt.rtol || 0);
    W.done(); checked(h);
    var s = W.out(2);
    if (code) {
      var c = CODE[code];
      if (c === 'toobig') return fail(c, { work: s[1], n: s[0] });
      if (c === 'unstable') return fail(c, s[0] >= 0 ? { at: s[0] } : { at: -1 });
      if (c === 'illcond') return s[1] > 0 ? fail(c, { residual: s[1] }) : fail(c);
      return fail(c);
    }
    return { ok: true, U: W.out(0), R: W.out(1), residual: s[0], n: s[1], work: s[2], size: s[3], nNodes: D.nn, nElems: D.ne, nLines: nLines(model), nPoints: nPoints(model), warp: s[4], solver: METHOD[s[5]], iterations: s[6], bytes: s[7] };
  }

  /* ---------- loads ---------- */
  /* Pressure on shell elements: p(x, y, z) in Pa, acting along the element's own normal (its local z). 2x2 points, so a pressure that varies is taken properly. */
  function shellPressure(model, elems, p, F) {
    for (var q = 0; q < elems.length; q++) {
      var e = elems[q], X = elemX(model, e, 4), f = frame4(X), n = [f.R[6], f.R[7], f.R[8]], g, i, row = dims(model).nen;
      for (g = 0; g < 4; g++) {
        var s = sh4(XI[g] * GP, ET[g] * GP, f.x, f.y), pt = [0, 0, 0];
        for (i = 0; i < 4; i++) { pt[0] += s.N[i] * X[3 * i]; pt[1] += s.N[i] * X[3 * i + 1]; pt[2] += s.N[i] * X[3 * i + 2]; }
        var pv = (typeof p === 'function' ? p(pt[0], pt[1], pt[2]) : p) * s.det;
        for (i = 0; i < 4; i++) { var nd = model.conn[e * row + i] * 6; F[nd] += s.N[i] * pv * n[0]; F[nd + 1] += s.N[i] * pv * n[1]; F[nd + 2] += s.N[i] * pv * n[2]; }
      }
    }
  }
  /* A force per unit area with a fixed direction on shell elements (for example the weight of a roof per square metre): w = [wx, wy, wz] in Pa. */
  function shellArea(model, elems, w, F) {
    for (var q = 0; q < elems.length; q++) {
      var e = elems[q], mm = massTable(model, e), i, j, row = dims(model).nen;   // the integrals of Ni*Nj
      for (i = 0; i < 4; i++) { var s = 0; for (j = 0; j < 4; j++) s += mm[i * 4 + j]; var nd = model.conn[e * row + i] * 6; F[nd] += s * w[0]; F[nd + 1] += s * w[1]; F[nd + 2] += s * w[2]; }
    }
  }
  /* The four corner nodes of face f (0..5) of a brick, in an order that turns anticlockwise seen from outside. */
  var FACE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
  /* Load on brick faces. faces: [[element, face], ...]. kind 'p': pressure p (Pa, or a function of x, y, z) pushing into the solid; kind 't': a force per unit area [tx, ty, tz]. Returns the area. */
  function solidFace(model, faces, kind, val, F) {
    var area = 0, nd = dims(model).nd;
    if (model.mid) {   // cells of all kinds: the core shares the load out over corners and middles
      var hm = handle(model), ef = new Uint32Array(2 * faces.length); faces.forEach(function (q, i) { ef[2 * i] = q[0]; ef[2 * i + 1] = q[1]; });
      var pv0 = kind === 'p', fn = typeof val === 'function', one = function (list, v) { W.x.m3s_press(hm, list.length / 2, W.put(list, 'u32'), pv0 ? 0 : 1, pv0 ? v : v[0], pv0 ? 0 : v[1], pv0 ? 0 : v[2]); W.done(); var f = W.view(0), i; for (i = 0; i < f.length; i++) if (f[i]) F[i] += f[i]; area += W.view(1)[0]; };
      if (!fn) one(ef, val); else faces.forEach(function (q) { var n = [], p = [0, 0, 0]; for (var k = 0; k < 4; k++) { var c = model.conn[8 * q[0] + FACE[q[1]][k]]; if (n.indexOf(c) < 0) n.push(c); } n.forEach(function (c) { for (var k = 0; k < 3; k++) p[k] += model.X[3 * c + k] / n.length; }); one([q[0], q[1]], val(p[0], p[1], p[2])); });   // a pressure that varies is taken at the middle of each face
      return area;
    }
    for (var q = 0; q < faces.length; q++) {
      var e = faces[q][0], fc = FACE[faces[q][1]], n = [], P = [], g, i, k;
      for (i = 0; i < 4; i++) { n.push(model.conn[e * 8 + fc[i]]); P.push([model.X[3 * n[i]], model.X[3 * n[i] + 1], model.X[3 * n[i] + 2]]); }
      for (g = 0; g < 4; g++) {
        var xi = XI[g] * GP, et = ET[g] * GP, N = [], a = [0, 0, 0], b = [0, 0, 0], pt = [0, 0, 0];
        for (i = 0; i < 4; i++) {
          N.push(0.25 * (1 + XI[i] * xi) * (1 + ET[i] * et));
          for (k = 0; k < 3; k++) { a[k] += 0.25 * XI[i] * (1 + ET[i] * et) * P[i][k]; b[k] += 0.25 * ET[i] * (1 + XI[i] * xi) * P[i][k]; pt[k] += N[i] * P[i][k]; }
        }
        var c = cross(a, b), dA = sqrt(dot(c, c)), t;
        if (kind === 'p') { var pv = typeof val === 'function' ? val(pt[0], pt[1], pt[2]) : val; t = [-pv * c[0], -pv * c[1], -pv * c[2]]; } else t = [val[0] * dA, val[1] * dA, val[2] * dA];
        for (i = 0; i < 4; i++) for (k = 0; k < 3; k++) F[n[i] * nd + k] += N[i] * t[k];
        area += dA;
      }
    }
    return area;
  }
  /* A force spread evenly along a chain of nodes (an edge): total [fx, fy, fz] in N. Works for shells (6 unknowns per node) and bricks (3). */
  function edgeForce(model, chain, total, F) {
    var nd = dims(model).nd, X = model.X, L = 0, i, k, len = [];
    for (i = 0; i < chain.length - 1; i++) { var a = chain[i], b = chain[i + 1], l = Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]); len.push(l); L += l; }
    if (!(L > 0)) { if (chain.length) for (k = 0; k < 3; k++) F[chain[0] * nd + k] += total[k]; return 0; }
    for (i = 0; i < len.length; i++) for (k = 0; k < 3; k++) { var h = total[k] * len[i] / L / 2; F[chain[i] * nd + k] += h; F[chain[i + 1] * nd + k] += h; }
    return L;
  }
  /* Weight: the mass of every element times g = [gx, gy, gz] (m/s2). */
  function weight(model, g, F) {
    var h = handle(model); W.x.m3s_weight(h, g[0], g[1], g[2]);
    var f = W.out(0), mass = W.out(1)[0];
    for (var i = 0; i < f.length; i++) F[i] += f[i];
    /* beams and rods: half the weight on each end; a beam also turns its ends as an evenly loaded beam does */
    var nd = dims(model).nd;
    for (var e = 0; e < nLines(model); e++) {
      var l = model.lines[e], A = l.kind === 'beam' ? l.sec.A : l.kind === 'rod' ? Number(l.A) : 0, rho = Number(l.rho) || 0;
      if (!(A * rho > 0) || lineFault(model, l)) continue;
      var X = model.X, dl = lineVec(X, l), Ll = Math.hypot(dl[0], dl[1], dl[2]);
      var q = { L: Ll, ax: [dl[0] / Ll, dl[1] / Ll, dl[2] / Ll] }, w = [rho * A * g[0], rho * A * g[1], rho * A * g[2]], d;
      mass += rho * A * q.L;
      if (l.on !== undefined) {   // the same forces and moments on its two ends, handed to the nodes they sit on
        var tq = linePart(model, l, 1, true, ROOM), fe = new Float64Array(12), mq = cross(q.ax, w), mz = l.off ? cross(l.off, w) : [0, 0, 0];
        for (d = 0; d < 3; d++) { fe[d] = fe[6 + d] = w[d] * q.L / 2; fe[3 + d] = mz[d] * q.L / 2 + mq[d] * q.L * q.L / 12; fe[9 + d] = mz[d] * q.L / 2 - mq[d] * q.L * q.L / 12; }
        l.on[0].concat(l.on[1]).forEach(function (n, h) { for (var c = 0; c < 3; c++) for (var b = 0; b < 12; b++) F[nd * n + c] += tq.G[tq.w * b + 3 * h + c] * fe[b]; });
        continue;
      }
      for (d = 0; d < 3; d++) { F[nd * l.a + d] += w[d] * q.L / 2; F[nd * l.b + d] += w[d] * q.L / 2; }
      if (l.kind === 'beam') { var m = cross(q.ax, w); for (d = 0; d < 3; d++) { F[6 * l.a + 3 + d] += m[d] * q.L * q.L / 12; F[6 * l.b + 3 + d] -= m[d] * q.L * q.L / 12; } }
      if (l.kind === 'beam' && l.off) { var mo = cross(l.off, w); for (d = 0; d < 3; d++) { F[6 * l.a + 3 + d] += mo[d] * q.L / 2; F[6 * l.b + 3 + d] += mo[d] * q.L / 2; } }   // its weight hangs on the arms
    }
    for (e = 0; e < nPoints(model); e++) {
      var pt = model.points[e];
      if (!(pt.m > 0) || pointFault(model, pt)) continue;
      mass += Number(pt.m);
      for (d = 0; d < 3; d++) F[nd * pt.n + d] += Number(pt.m) * g[d];
    }
    return mass;
  }
  /* ---------- values at element centres ---------- */
  /* Shell: six numbers per element (Nx, Ny, Nxy, Mx, My, Mxy in the element's axes). Brick: the six stresses in global axes. */
  /* With cells of thin walls among the materials the stresses on the faces of every element (`faces`, twelve each) follow behind these. */
  function centres(model, U) {
    var h = handle(model), p = W.put(U, 'f64');
    if (model.mid) {   // cells of all kinds: behind the centres of the cells the stresses at the nodes, six each, evened out over the cells round them
      W.x.m3s_stress(h, p); W.done(); checked(h); var sn = W.out(0), sc = W.out(1), sw = wallMats(model).some(Number) ? faces(model, U) : [], so = new Float64Array(sc.length + sn.length + sw.length), si; for (si = 0; si < sn.length; si++) if (sn[si] !== sn[si]) sn[si] = 0; so.set(sc); so.set(sn, sc.length); so.set(sw, sc.length + sn.length); return so;   // and behind those the two faces of the cells of thin walls
    }
    W.x.m3s_centres(h, p); W.done(); checked(h); var c = W.out(0);
    if (!wallMats(model).some(Number)) return c;
    var f = faces(model, U), o = new Float64Array(c.length + f.length); o.set(c); o.set(f, c.length); return o;
  }
  /* The stresses on the two faces of the bricks of thin walls: twelve numbers an element, xx yy zz xy yz zx on the face of its nodes 0 to 3, then
     on that of 4 to 7; zeros for other elements. */
  function faces(model, U) { var h = handle(model), p = W.put(U, 'f64'); W.x.m3s_faces(h, p); W.done(); checked(h); return W.out(0); }
  function vonMises3(s) { return sqrt(0.5 * ((s[0] - s[1]) * (s[0] - s[1]) + (s[1] - s[2]) * (s[1] - s[2]) + (s[2] - s[0]) * (s[2] - s[0])) + 3 * (s[3] * s[3] + s[4] * s[4] + s[5] * s[5])); }
  function vonMises2(sx, sy, txy) { return sqrt(sx * sx - sx * sy + sy * sy + 3 * txy * txy); }

  /* ---------- vibration modes ----------
     Subspace iteration on K + shift*M (the small shift lets a model that is not held be solved too).
     modesBegin sets it up, modesRound does one round and says whether it is finished, modesEnd gives the result,
     so a screen can stay alive between rounds. modes() runs them in one go. The state lives in the core. */
  function modesBegin(model, fix, want, opt) {
    var D = dims(model);
    if (!D.nn || (!D.ne && !hasParts(model))) return fail('empty');
    var no = linesRefused(model); if (no) return no;
    opt = opt || {};
    var h = makeModel(model), pf = W.put(turnsHeld(model, fix), 'u8');
    var code = W.x.m3s_modes_begin(h, pf, want || 10, opt.cap || 0, METHOD.indexOf(opt.method || null) > 0 ? METHOD.indexOf(opt.method) : 0, opt.mem || MEM, opt.tol || 1e-6, opt.maxIt || 40);
    W.done();
    if (W.x.m3s_bad(h)) { W.x.m3s_free(h); bad(); }
    var s = W.out(2);
    if (code) { W.x.m3s_free(h); var c = CODE[code]; if (c === 'toobig') return fail(c, { work: s[1], n: s[0] }); return fail(c); }
    return { ok: true, h: h, D: D, n: s[0], work: s[1], sig: s[2], total: s[3], want: s[4], q: s[5], it: 0, conv: false };
  }
  /* One round. Returns true when the wanted modes have settled (or the rounds are used up), 'illcond' if the numbers broke down. */
  function modesRound(st) {
    var r = W.x.m3s_modes_round(st.h);
    if (r !== 0 && r !== 1) { W.x.m3s_free(st.h); st.h = -1; return 'illcond'; }
    st.it++;
    return r === 1;
  }
  /* single: the shapes come in single precision, for a screen that only draws them. They are read where the core holds them, with no
     copy in double precision on the way; every other number is the same. */
  function modesEnd(st, single) {
    W.x.m3s_modes_end(st.h);
    var mu = W.out(0), s = W.out(2), sh = single ? null : W.out(1), nd = st.D.nd, nt = st.D.nn * nd, out = [], i, j;
    W.x.m3s_free(st.h); st.h = -1; st.it = s[0]; st.conv = s[1] === 1; st.sig = s[4];   // the shift may have moved during the rounds
    var held = single ? W.view(1) : sh; if (single) sh = new Float32Array(held.length);
    for (j = 0; j < st.want; j++) {
      var lam = mu[j] - st.sig, shp = held.subarray(j * nt, (j + 1) * nt), to = sh.subarray(j * nt, (j + 1) * nt), mx = 0;   // views on the one block of shapes: no second copy
      for (i = 0; i < st.D.nn; i++) mx = Math.max(mx, Math.hypot(shp[nd * i], shp[nd * i + 1], shp[nd * i + 2]));
      if (mx > 0) for (i = 0; i < nt; i++) to[i] = shp[i] / mx; else if (single) to.set(shp);
      /* the vectors have unit modal mass: with the largest movement set to 1 the modal mass becomes 1 / mx^2 */
      out.push({ f: sqrt(Math.max(0, lam)) / (2 * Math.PI), lam: lam, shape: to, rigid: lam < 1e-4 * st.sig, mgen: mx > 0 ? 1 / (mx * mx) : 0, peak: mx });   // peak: the largest movement at unit modal mass, in 1/sqrt(kg)
    }
    return { ok: true, modes: out, shapes: sh, mass: st.total, iterations: st.it, converged: st.conv, n: st.n, work: st.work, shift: st.sig };
  }
  function modes(model, fix, want, opt) {
    var st = modesBegin(model, fix, want, opt), r;
    if (!st.ok) return st;
    do { r = modesRound(st); if (r === 'illcond') return fail('illcond'); } while (!r);
    return modesEnd(st, !!(opt && opt.single));
  }

  return { SIDES: SIDES, seat: seat, cellKind: cellKind, faceNodes: faceNodes, KD: KD, CAP: CAP, MEM: MEM, MSG: MSG, shellK: shellK, shellCentre: shellCentre, solidK: solidK, solidCentre: solidCentre, frame4: frame4, FACE: FACE,
    shellAreas: shellAreas,
    dims: dims, lamEmat: lamEmat, layerStress: layerStress, signature: signature, LINK: LINK, linePart: linePart, lineVec: lineVec, lineForces: lineForces, lineFault: lineFault, hasParts: hasParts, join: join, seam: seam, nSolids: nSolids, solidNodal: solidNodal, skinSolid: skinSolid, stressOf6: stressOf6, isShell: isShell, turning: turning, turnsHeld: turnsHeld, freeMotions: freeMotions, pointFault: pointFault, pointForces: pointForces, addNode: addNode, addNodes: addNodes, nodesNear: nodesNear, joint: joint, jointForces: jointForces, partSkin: partSkin, skinMotion: skinMotion, skinStress: skinStress, beamTop: beamTop, elemX: elemX, elemK: elemK, handle: handle, number: number, numbering: numbering, assemble: assemble, factor: factor, backsolve: backsolve,
    solve: solve, internal: internal, modes: modes, modesBegin: modesBegin, modesRound: modesRound, modesEnd: modesEnd, shellPressure: shellPressure, shellArea: shellArea, solidFace: solidFace, edgeForce: edgeForce, weight: weight,
    centres: centres, faces: faces, wallMats: wallMats, vonMises2: vonMises2, vonMises3: vonMises3, chol: chol, cholSolve: cholSolve, jacobi: jacobi };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMS;
