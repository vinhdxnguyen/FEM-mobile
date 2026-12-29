/* FEM Sketch 3D core: a small 3D frame solver (two-node Timoshenko beams with rigid end offsets),
   vibration modes, and the ready-made floater model with its drawing surface.
   Pure functions, no DOM. Units inside: metres, newtons, pascals, kilograms.
   The dense factorisation, the eigen solver and the subspace iteration run in the WebAssembly core (core-rs/src/frame3d.rs). */
var FEM3 = (function () {
  'use strict';
  var W = typeof FEMW !== 'undefined' ? FEMW : require('./femcore.js');
  var PI = Math.PI, sqrt = Math.sqrt, abs = Math.abs;

  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vlen(a) { return sqrt(dot(a, a)); }
  function unit(a) { var n = vlen(a); return [a[0] / n, a[1] / n, a[2] / n]; }

  /* ---------- thin-walled sections ----------
     Local axes: x along the member, y sideways, z "up" (set by the element's reference vector).
     Iy resists bending in the x-z plane, Iz in the x-y plane. Asy and Asz are the shear areas. */
  function tube(D, t) {
    var ro = D / 2, ri = Math.max(0, ro - t), A = PI * (ro * ro - ri * ri), I = PI / 4 * (ro * ro * ro * ro - ri * ri * ri * ri);
    return { kind: 'tube', D: D, t: t, A: A, Iy: I, Iz: I, J: 2 * I, Asy: A / 2, Asz: A / 2, cy: ro, cz: ro };
  }
  function box(b, h, t) {   // b wide (local y), h high (local z), same wall all round
    var bi = b - 2 * t, hi = h - 2 * t, bm = b - t, hm = h - t;
    return { kind: 'box', b: b, h: h, t: t, A: b * h - bi * hi, Iy: (b * h * h * h - bi * hi * hi * hi) / 12, Iz: (h * b * b * b - hi * bi * bi * bi) / 12,
      J: 2 * t * bm * bm * hm * hm / (bm + hm), Asy: 2 * bm * t, Asz: 2 * hm * t, cy: b / 2, cz: h / 2 };
  }

  /* Open sections that stand on a plate, such as stiffeners. Local z runs along the web, from the plate towards the free edge, so a
     beam of one of these takes the web direction as its "up"; the beam's axis is the centroid, yc above the plate. */
  function tee(hw, tw, bf, tf) {   // a web hw x tw with a flange bf x tf on its free edge
    var aw = hw * tw, af = bf * tf, A = aw + af, yc = (aw * hw / 2 + af * (hw + tf / 2)) / A;
    var Iy = tw * hw * hw * hw / 12 + aw * (hw / 2 - yc) * (hw / 2 - yc) + bf * tf * tf * tf / 12 + af * (hw + tf / 2 - yc) * (hw + tf / 2 - yc);
    return { kind: 'T', hw: hw, tw: tw, bf: bf, tf: tf, yc: yc, A: A, Iy: Iy, Iz: hw * tw * tw * tw / 12 + tf * bf * bf * bf / 12,
      J: (hw * tw * tw * tw + bf * tf * tf * tf) / 3, Asy: af * 5 / 6, Asz: aw, cy: bf / 2, cz: Math.max(yc, hw + tf - yc) };
  }
  function flat(b, t) {   // a flat bar b wide (local y), t thick along z: a face plate on the free edge of a web
    var r = t / b;
    return { kind: 'flat', b: b, t: t, yc: t / 2, A: b * t, Iy: b * t * t * t / 12, Iz: t * b * b * b / 12, J: b * t * t * t * (1 / 3 - 0.21 * r * (1 - r * r * r * r / 12)),
      Asy: b * t * 5 / 6, Asz: b * t * 5 / 6, cy: b / 2, cz: t / 2 };
  }

  /* ---------- element matrices ---------- */
  /* The four functions below fill the array given as their last argument, when there is one, so that a model of twenty thousand beams
     does not leave a hundred thousand small arrays behind. */
  function room(a) { if (!a) return new Float64Array(144); a.fill(0); return a; }
  /* Local 12x12 stiffness, DOF order u v w rx ry rz at end 1 then end 2. Exact for a Timoshenko beam. */
  function kLocal(L, E, G, s, into) {
    var k = room(into);
    function set(i, j, v) { k[i * 12 + j] = v; k[j * 12 + i] = v; }
    var ea = E * s.A / L, gj = G * s.J / L;
    set(0, 0, ea); set(0, 6, -ea); set(6, 6, ea);
    set(3, 3, gj); set(3, 9, -gj); set(9, 9, gj);
    var py = s.Asy > 0 ? 12 * E * s.Iz / (G * s.Asy * L * L) : 0, pz = s.Asz > 0 ? 12 * E * s.Iy / (G * s.Asz * L * L) : 0;
    var a = 12 * E * s.Iz / (L * L * L * (1 + py)), b = 6 * E * s.Iz / (L * L * (1 + py)), c = (4 + py) * E * s.Iz / (L * (1 + py)), d = (2 - py) * E * s.Iz / (L * (1 + py));
    set(1, 1, a); set(1, 5, b); set(1, 7, -a); set(1, 11, b);
    set(5, 5, c); set(5, 7, -b); set(5, 11, d);
    set(7, 7, a); set(7, 11, -b); set(11, 11, c);
    a = 12 * E * s.Iy / (L * L * L * (1 + pz)); b = 6 * E * s.Iy / (L * L * (1 + pz)); c = (4 + pz) * E * s.Iy / (L * (1 + pz)); d = (2 - pz) * E * s.Iy / (L * (1 + pz));
    set(2, 2, a); set(2, 4, -b); set(2, 8, -a); set(2, 10, -b);
    set(4, 4, c); set(4, 8, b); set(4, 10, d);
    set(8, 8, a); set(8, 10, b); set(10, 10, c);
    return { k: k, py: py, pz: pz };
  }
  /* Local 12x12 consistent mass with rotary inertia, from the same shape functions as the stiffness (so shear is in them: py, pz as in kLocal). */
  var GX = [0.0694318442029737, 0.3300094782075719, 0.6699905217924281, 0.9305681557970263], GW = [0.1739274225687269, 0.3260725774312731, 0.3260725774312731, 0.1739274225687269];
  var MV = new Float64Array(4), MT = new Float64Array(4), D_Z = [1, 5, 7, 11], D_Y = [2, 4, 8, 10], S_Z = [1, 1, 1, 1], S_Y = [1, -1, 1, -1];
  function mPlane(m, L, rho, A, phi, dof, sg, I) {   // bending in one plane, Gauss point by Gauss point
    for (var g = 0; g < 4; g++) {
      var x = GX[g], x2 = x * x, x3 = x2 * x, d = 1 + phi, w = GW[g] * L * rho, i, j;
      MV[0] = (1 - 3 * x2 + 2 * x3 + phi * (1 - x)) / d; MV[1] = L * (x - 2 * x2 + x3 + phi * (x - x2) / 2) / d; MV[2] = (3 * x2 - 2 * x3 + phi * x) / d; MV[3] = L * (-x2 + x3 - phi * (x - x2) / 2) / d;
      MT[0] = 6 * (x2 - x) / L / d; MT[1] = (1 - 4 * x + 3 * x2 + phi * (1 - x)) / d; MT[2] = 6 * (x - x2) / L / d; MT[3] = (3 * x2 - 2 * x + phi * x) / d;
      for (i = 0; i < 4; i++) for (j = i; j < 4; j++) {
        var v = w * (A * MV[i] * MV[j] + I * MT[i] * MT[j]) * sg[i] * sg[j]; m[dof[i] * 12 + dof[j]] += v; if (i !== j) m[dof[j] * 12 + dof[i]] += v;
      }
    }
  }
  function mLocal(L, rho, s, py, pz, into) {
    var m = room(into), mt = rho * s.A * L, jp = rho * (s.Iy + s.Iz) * L;
    m[0] = mt / 3; m[6] = m[72] = mt / 6; m[78] = mt / 3;
    m[39] = jp / 3; m[45] = m[111] = jp / 6; m[117] = jp / 3;
    mPlane(m, L, rho, s.A, py || 0, D_Z, S_Z, s.Iz);
    mPlane(m, L, rho, s.A, pz || 0, D_Y, S_Y, s.Iy);
    return m;
  }
  /* A bar carries force along its length only: its ends are pinned, so it has no bending, shear or twisting stiffness. */
  function kBar(L, E, s) {
    var k = new Float64Array(144), ea = E * s.A / L;
    k[0] = ea; k[6] = -ea; k[6 * 12] = -ea; k[6 * 12 + 6] = ea;
    return k;
  }
  /* Its mass moves with the straight line between its ends, in all three directions. */
  function mBar(L, rho, s) {
    var m = new Float64Array(144), mt = rho * s.A * L, d;
    for (d = 0; d < 3; d++) { m[d * 12 + d] = mt / 3; m[d * 12 + 6 + d] = mt / 6; m[(6 + d) * 12 + d] = mt / 6; m[(6 + d) * 12 + 6 + d] = mt / 3; }
    return m;
  }
  /* Rows of the result are the local x, y, z axes in global coordinates. */
  function rotOf(ex, vref) {
    var ey = cross(vref, ex), n = vlen(ey);
    if (!(n > 1e-9)) { ey = cross(abs(ex[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], ex); n = vlen(ey); }
    ey = [ey[0] / n, ey[1] / n, ey[2] / n];
    var ez = cross(ex, ey);
    return [ex[0], ex[1], ex[2], ey[0], ey[1], ey[2], ez[0], ez[1], ez[2]];
  }
  /* Local end DOFs of the elastic part = B * global DOFs of the two nodes (rotation plus rigid end offsets). */
  function elemB(R, ra, rb, into) {
    var B = room(into), e, i, j;
    for (e = 0; e < 2; e++) {
      var r = e ? rb : ra, o = 6 * e, M = [0, r[2], -r[1], -r[2], 0, r[0], r[1], -r[0], 0];   // M*theta = theta x r
      for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) {
        B[(o + i) * 12 + o + j] = R[i * 3 + j];
        B[(o + 3 + i) * 12 + o + 3 + j] = R[i * 3 + j];
        B[(o + i) * 12 + o + 3 + j] = R[i * 3] * M[j] + R[i * 3 + 1] * M[3 + j] + R[i * 3 + 2] * M[6 + j];
      }
    }
    return B;
  }
  /* B' * A * B for a 12x12 array A and a B as elemB lays it out: each end by itself, its turnings after its movements. Only the terms
     that can be other than zero are added up, in the order of the full sum, so the result is the full sum to the last bit. */
  var TT = new Float64Array(144);
  function btab(B, A, into) {
    var T = TT, out = into || new Float64Array(144), i, j, o, a, q;
    for (i = 0; i < 144; i += 12) for (o = 0; o < 12; o += 6) {
      a = i + o; var a0 = A[a], a1 = A[a + 1], a2 = A[a + 2], a3 = A[a + 3], a4 = A[a + 4], a5 = A[a + 5];
      for (j = o; j < o + 3; j++) { q = 12 * o + j; T[i + j] = 0 + a0 * B[q] + a1 * B[q + 12] + a2 * B[q + 24]; }
      for (; j < o + 6; j++) { q = 12 * o + j; T[i + j] = 0 + a0 * B[q] + a1 * B[q + 12] + a2 * B[q + 24] + a3 * B[q + 36] + a4 * B[q + 48] + a5 * B[q + 60]; }
    }
    for (o = 0; o < 12; o += 6) {
      a = 12 * o;
      for (i = o; i < o + 6; i++) {
        q = a + i; var b0 = B[q], b1 = B[q + 12], b2 = B[q + 24];
        if (i < o + 3) for (j = 0; j < 12; j++) out[12 * i + j] = 0 + b0 * T[a + j] + b1 * T[a + 12 + j] + b2 * T[a + 24 + j];
        else { var b3 = B[q + 36], b4 = B[q + 48], b5 = B[q + 60]; for (j = 0; j < 12; j++) out[12 * i + j] = 0 + b0 * T[a + j] + b1 * T[a + 12 + j] + b2 * T[a + 24 + j] + b3 * T[a + 36 + j] + b4 * T[a + 48 + j] + b5 * T[a + 60 + j]; }
      }
    }
    return out;
  }
  /* Everything the solver needs to know about each element. */
  function prep(model) {
    var out = [], Z = [0, 0, 0];
    for (var i = 0; i < model.elems.length; i++) {
      var el = model.elems[i], na = model.nodes[el.a], nb = model.nodes[el.b], ra = el.ra || Z, rb = el.rb || Z, s = model.secs[el.sec];
      var pa = [na.x + ra[0], na.y + ra[1], na.z + ra[2]], pb = [nb.x + rb[0], nb.y + rb[1], nb.z + rb[2]];
      var d = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], L = vlen(d), R = rotOf([d[0] / L, d[1] / L, d[2] / L], el.vref || [0, 0, 1]);
      var E = s.E || model.E, G = s.G || model.G, kl = el.bar ? { k: kBar(L, E, s), py: 0, pz: 0 } : kLocal(L, E, G, s), B = elemB(R, ra, rb);
      out.push({ el: el, i: i, L: L, R: R, B: B, kl: kl.k, py: kl.py, pz: kl.pz, sec: s, pa: pa, pb: pb, E: E, G: G, bar: !!el.bar,
        dof: [6 * el.a, 6 * el.a + 1, 6 * el.a + 2, 6 * el.a + 3, 6 * el.a + 4, 6 * el.a + 5, 6 * el.b, 6 * el.b + 1, 6 * el.b + 2, 6 * el.b + 3, 6 * el.b + 4, 6 * el.b + 5] });
    }
    return out;
  }

  /* ---------- dense symmetric solver ---------- */
  function cholesky(A, n) {   // in place, lower triangle; returns the index of a bad pivot or -1
    var p = W.put(A, 'f64'), bad = W.x.dense_chol_tol(p, n, 1e-12); W.write(p, null, A); W.done(); return bad;
  }
  function cholSolve(A, n, x) {
    var pa = W.put(A, 'f64'), px = W.put(x, 'f64'); W.x.dense_chol_solve(pa, n, px, 0, 1, n); W.write(px, null, x); W.done();
  }
  /* Eigenvalues and vectors of a small symmetric matrix (cyclic Jacobi). Vectors are the columns of V. */
  function jacobi(A, n) {
    var p = W.put(A, 'f64'); W.x.dense_jacobi(p, n, 1e-26, 60); W.write(p, null, A); W.done();
    return { w: Array.from(W.out(0)), V: W.out(1) };
  }

  var MSG = {
    empty: 'There is no model to solve.',
    nosupport: 'Add at least one support: choose Support, then tap a point on the model.',
    noload: 'Add a load: choose Load, then tap a point on the model, or switch on the own weight.',
    unstable: 'The model can still slide or turn as a whole, so it has no single answer. Add supports until it is held in every direction.',
    illcond: 'The numbers cannot be trusted for this combination of values. Check the wall thicknesses and the material in the model settings.'
  };
  function fail(code, at) { return { ok: false, error: code, msg: MSG[code], at: at === undefined ? -1 : at }; }

  /* Which DOFs are held, and by what. */
  function holds(model) {
    var ND = 6 * model.nodes.length, fix = new Uint8Array(ND), spr = new Float64Array(ND), i, d;
    (model.supports || []).forEach(function (s) {
      for (d = 0; d < 6; d++) { if (s.fix && s.fix[d]) fix[6 * s.n + d] = 1; if (s.k && s.k[d] > 0) spr[6 * s.n + d] += s.k[d]; }
    });
    for (i = 0; i < ND; i++) if (fix[i]) spr[i] = 0;
    return { fix: fix, spr: spr };
  }
  /* Every joint is rigid, so a connected piece can only move as a whole: check that what holds it stops all six ways. */
  function looseNode(model, H) {
    var nodes = model.nodes, N = nodes.length, par = new Int32Array(N), i, k, d;
    for (i = 0; i < N; i++) par[i] = i;
    function root(a) { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }
    model.elems.forEach(function (el) { var a = root(el.a), b = root(el.b); if (a !== b) par[a] = b; });
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    nodes.forEach(function (n) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); z0 = Math.min(z0, n.z); z1 = Math.max(z1, n.z); });
    var sc = Math.max(1e-9, Math.hypot(x1 - x0, y1 - y0, z1 - z0)), pieces = {}, pk;
    for (i = 0; i < N; i++) { pk = root(i); (pieces[pk] || (pieces[pk] = [])).push(i); }
    for (pk in pieces) {
      var mem = pieces[pk], basis = [], c = nodes[mem[0]], any = false;
      for (i = 0; i < mem.length; i++) {
        var n = mem[i], r = [(nodes[n].x - c.x) / sc, (nodes[n].y - c.y) / sc, (nodes[n].z - c.z) / sc];
        for (d = 0; d < 6; d++) {
          if (!H.fix[6 * n + d] && !(H.spr[6 * n + d] > 0)) continue;
          any = true;
          var e = [0, 0, 0], row; e[d % 3] = 1;
          if (d < 3) { var rc = cross(r, e); row = [e[0], e[1], e[2], rc[0], rc[1], rc[2]]; } else row = [0, 0, 0, e[0], e[1], e[2]];
          for (k = 0; k < basis.length; k++) { var dp = 0, q; for (q = 0; q < 6; q++) dp += row[q] * basis[k][q]; for (q = 0; q < 6; q++) row[q] -= dp * basis[k][q]; }
          var rn = 0; for (k = 0; k < 6; k++) rn += row[k] * row[k]; rn = sqrt(rn);
          if (rn > 1e-7 && basis.length < 6) basis.push(row.map(function (v) { return v / rn; }));
        }
      }
      if (basis.length < 6) return { node: mem[0], any: any };
    }
    return null;
  }
  /* Global stiffness (dense) with the springs on its diagonal, the load vector, and optionally the mass matrix. */
  function assemble(model, P, H, wantM) {
    var N = model.nodes.length, ND = 6 * N, K = new Float64Array(ND * ND), M = wantM ? new Float64Array(ND * ND) : null, i, a, b;
    P.forEach(function (p) {
      var ke = btab(p.B, p.kl), me = wantM ? btab(p.B, p.bar ? mBar(p.L, rhoOf(model, p), p.sec) : mLocal(p.L, rhoOf(model, p), p.sec, p.py, p.pz)) : null;
      for (a = 0; a < 12; a++) for (b = 0; b < 12; b++) { K[p.dof[a] * ND + p.dof[b]] += ke[a * 12 + b]; if (me) M[p.dof[a] * ND + p.dof[b]] += me[a * 12 + b]; }
    });
    for (i = 0; i < ND; i++) if (H.spr[i] > 0) K[i * ND + i] += H.spr[i];
    if (wantM) (model.masses || []).forEach(function (m) { for (var d = 0; d < 3; d++) M[(6 * m.n + d) * ND + 6 * m.n + d] += m.m; });
    return { K: K, M: M, ND: ND };
  }
  /* Density of an element. el.mk (0..1) thins it where part of the element's length lies inside another member, so that steel is not counted twice. */
  function rhoOf(model, p) { return (p.sec.rho || model.rho) * (p.el.mk === undefined ? 1 : p.el.mk); }
  /* Uniform loads on the elastic length of each element, as N/m in global axes. */
  function lineLoads(model, P) {
    var W = P.map(function () { return [0, 0, 0]; }), any = false;
    (model.dloads || []).forEach(function (d) {
      P.forEach(function (p, i) { if (p.el.member === d.member) { W[i][0] += d.w[0]; W[i][1] += d.w[1]; W[i][2] += d.w[2]; if (d.w[0] || d.w[1] || d.w[2]) any = true; } });
    });
    (model.eloads || []).forEach(function (d) { var w = W[d.e]; if (!w) return; w[0] += d.w[0]; w[1] += d.w[1]; w[2] += d.w[2]; if (d.w[0] || d.w[1] || d.w[2]) any = true; });
    if (model.gravity > 0) P.forEach(function (p, i) { W[i][2] -= rhoOf(model, p) * p.sec.A * model.gravity; any = true; });
    return { W: W, any: any };
  }
  function fixedEnd(p, w) {   // equivalent end loads of a uniform load, in the element's local axes
    var R = p.R, L = p.L, wl = [R[0] * w[0] + R[1] * w[1] + R[2] * w[2], R[3] * w[0] + R[4] * w[1] + R[5] * w[2], R[6] * w[0] + R[7] * w[1] + R[8] * w[2]];
    var h = L / 2, m = p.bar ? 0 : L * L / 12;   // a bar has pinned ends: it passes a load across it to its ends as forces only
    return [wl[0] * h, wl[1] * h, wl[2] * h, 0, -wl[2] * m, wl[1] * m, wl[0] * h, wl[1] * h, wl[2] * h, 0, wl[2] * m, -wl[1] * m];
  }

  /* The size of what solve works on, without solving, as in its result: nNodes, nElems and nFree (the movements and turns that are free). */
  function meshSize(model) { var n = 0; holds(model).fix.forEach(function (f) { if (!f) n++; }); return { nNodes: model.nodes.length, nElems: model.elems.length, nFree: n }; }
  /* Solve. model: {nodes, elems, secs, E, G, rho, supports:[{n, fix[6], k[6]}], loads:[{n, f[6]}], dloads:[{member, w[3]}], gravity} */
  function solve(model) {
    var nodes = model.nodes, N = nodes.length, i, j, k;
    if (!N || !model.elems.length) return fail('empty');
    var H = holds(model), P = prep(model), ND = 6 * N, nheld = 0;
    for (i = 0; i < ND; i++) if (H.fix[i] || H.spr[i] > 0) nheld++;
    var relief = !nheld && !!model.relief;   // nothing holds it: balance the loads by the model's own inertia (inertia relief)
    if (!nheld && !relief) return fail('nosupport');
    var F = new Float64Array(ND), any = false, sumF = [0, 0, 0];
    (model.loads || []).forEach(function (l) { for (var d = 0; d < 6; d++) { F[6 * l.n + d] += l.f[d]; if (l.f[d]) any = true; if (d < 3) sumF[d] += l.f[d]; } });
    if (model.gravity > 0) (model.masses || []).forEach(function (m) { F[6 * m.n + 2] -= m.m * model.gravity; sumF[2] -= m.m * model.gravity; if (m.m) any = true; });   // weight of added masses
    var LL = lineLoads(model, P), F0 = [];
    P.forEach(function (p, e) {
      var w = LL.W[e]; if (!w[0] && !w[1] && !w[2]) { F0.push(null); return; }
      var f0 = fixedEnd(p, w); F0.push(f0);
      for (var a = 0; a < 12; a++) { var s = 0; for (var b = 0; b < 12; b++) s += p.B[b * 12 + a] * f0[b]; F[p.dof[a]] += s; }
      for (var d = 0; d < 3; d++) sumF[d] += w[d] * p.L;
    });
    if (!any && !LL.any) return fail('noload');
    var loose = relief ? null : looseNode(model, H);
    if (loose) return fail('unstable', loose.node);

    var AS = assemble(model, P, H, relief), K = AS.K, map = new Int32Array(ND).fill(-1), n = 0, IR = null;
    if (relief) {
      /* Inertia relief: the rigid-body acceleration a that the loads would give the free model, from (Phi' M Phi) a = Phi' F.
         The model is then loaded by F - M Phi a, which is in balance, and the shape is the one with no rigid-body part (Phi' M U = 0). */
      var cg = [0, 0, 0], mt = 0, Mm = AS.M;
      P.forEach(function (p) { var me = rhoOf(model, p) * p.sec.A * p.L; mt += me; for (var d = 0; d < 3; d++) cg[d] += me * (p.pa[d] + p.pb[d]) / 2; });
      (model.masses || []).forEach(function (m) { var nd = model.nodes[m.n]; mt += m.m; cg[0] += m.m * nd.x; cg[1] += m.m * nd.y; cg[2] += m.m * nd.z; });
      if (!(mt > 0)) return fail('nosupport');
      cg = [cg[0] / mt, cg[1] / mt, cg[2] / mt];
      var Phi = rigidModes(model, cg), MP = new Float64Array(ND * 6), mR = new Float64Array(36), fR = new Float64Array(6), a, b, c2;
      for (i = 0; i < ND; i++) for (c2 = 0; c2 < 6; c2++) { var acc = 0; for (j = 0; j < ND; j++) { var mij = Mm[i * ND + j]; if (mij) acc += mij * Phi[j * 6 + c2]; } MP[i * 6 + c2] = acc; }
      for (a = 0; a < 6; a++) { for (b = 0; b < 6; b++) { var sab = 0; for (i = 0; i < ND; i++) sab += Phi[i * 6 + a] * MP[i * 6 + b]; mR[a * 6 + b] = sab; } var fa = 0; for (i = 0; i < ND; i++) fa += Phi[i * 6 + a] * F[i]; fR[a] = fa; }
      var mRc = Float64Array.from(mR); if (cholesky(mRc, 6) >= 0) return fail('illcond');
      var acc6 = Float64Array.from(fR); cholSolve(mRc, 6, acc6);
      for (i = 0; i < ND; i++) { var s2 = 0; for (c2 = 0; c2 < 6; c2++) s2 += MP[i * 6 + c2] * acc6[c2]; F[i] -= s2; }
      /* K + alpha (M Phi) mR^-1 (M Phi)': stiff against rigid motion only, so the solution keeps Phi' M U = 0 */
      var mRi = new Float64Array(36), tr = 0, trq = 0;
      for (a = 0; a < 6; a++) { var col = new Float64Array(6); col[a] = 1; cholSolve(mRc, 6, col); for (b = 0; b < 6; b++) mRi[b * 6 + a] = col[b]; }
      var Q = new Float64Array(ND * 6);
      for (i = 0; i < ND; i++) for (b = 0; b < 6; b++) { var sq = 0; for (a = 0; a < 6; a++) sq += MP[i * 6 + a] * mRi[a * 6 + b]; Q[i * 6 + b] = sq; }
      for (i = 0; i < ND; i++) { tr += K[i * ND + i]; for (b = 0; b < 6; b++) trq += Q[i * 6 + b] * MP[i * 6 + b]; }
      var alpha = trq > 0 ? tr / trq : 1;
      for (i = 0; i < ND; i++) for (j = 0; j < ND; j++) { var sk = 0; for (b = 0; b < 6; b++) sk += Q[i * 6 + b] * MP[j * 6 + b]; if (sk) K[i * ND + j] += alpha * sk; }
      IR = { a: Array.from(acc6), cg: cg, mass: mt, inertia: [-fR[0], -fR[1], -fR[2]] };
    }
    for (i = 0; i < ND; i++) if (!H.fix[i]) map[i] = n++;
    var U = new Float64Array(ND);
    if (n) {
      var A = new Float64Array(n * n), x = new Float64Array(n);
      for (i = 0; i < ND; i++) { if (map[i] < 0) continue; x[map[i]] = F[i]; for (j = 0; j < ND; j++) if (map[j] >= 0) A[map[i] * n + map[j]] = K[i * ND + j]; }
      var pA = W.put(A, 'f64'), px = W.put(x, 'f64'), bad = W.x.f3_solve(pA, n, px);
      W.write(px, null, x); W.done(); A = null;
      if (bad >= 0) { for (i = 0; i < ND; i++) if (map[i] === bad) break; return fail('illcond', (i / 6) | 0); }
      for (i = 0; i < ND; i++) if (map[i] >= 0) U[i] = x[map[i]];
    }
    for (i = 0; i < ND; i++) if (!isFinite(U[i])) return fail('illcond');

    /* what each support carries */
    var reactions = [], sumR = [0, 0, 0], seen = {};
    (model.supports || []).forEach(function (s) {
      if (seen[s.n]) return; seen[s.n] = 1;
      var r = [0, 0, 0, 0, 0, 0];
      for (var d = 0; d < 6; d++) {
        var q = 6 * s.n + d;
        if (H.fix[q]) { var acc = -F[q]; for (j = 0; j < ND; j++) acc += K[q * ND + j] * U[j]; r[d] = acc; }
        else if (H.spr[q] > 0) r[d] = -H.spr[q] * U[q];
        if (d < 3) sumR[d] += r[d];
      }
      reactions.push({ n: s.n, type: s.type, r: r });
    });
    if (IR) sumR = IR.inertia.slice();   // with inertia relief the loads are balanced by the inertia forces, shown where reactions would be
    var res = { ok: true, model: model, P: P, U: U, F0: F0, reactions: reactions, sums: { f: sumF, r: sumR }, nNodes: N, nElems: P.length, nFree: n, relief: IR };
    memberForces(res);
    return res;
  }
  /* End forces of every element in its own axes, and the largest values per member. */
  function memberForces(res) {
    var U = res.U, byMember = {};
    res.P.forEach(function (p, e) {
      var ul = new Float64Array(12), f = new Float64Array(12), a, b, s, f0 = res.F0[e];
      for (a = 0; a < 12; a++) { s = 0; for (b = 0; b < 12; b++) s += p.B[a * 12 + b] * U[p.dof[b]]; ul[a] = s; }
      for (a = 0; a < 12; a++) { s = 0; for (b = 0; b < 12; b++) s += p.kl[a * 12 + b] * ul[b]; f[a] = s - (f0 ? f0[a] : 0); }
      p.ul = ul; p.f = f;
      var sec = p.sec, m = byMember[p.el.member] || (byMember[p.el.member] = { N: 0, V: 0, M: 0, T: 0, sig: 0 });
      [[-f[0], f[1], f[2], f[3], f[4], f[5]], [f[6], f[7], f[8], f[9], f[10], f[11]]].forEach(function (q) {
        var Mr = Math.hypot(q[4], q[5]), V = Math.hypot(q[1], q[2]);
        var sig = abs(q[0]) / sec.A + (sec.kind === 'tube' ? Mr * sec.cy / sec.Iy : abs(q[4]) * sec.cz / sec.Iy + abs(q[5]) * sec.cy / sec.Iz);
        if (abs(q[0]) > abs(m.N)) m.N = q[0];
        if (V > m.V) m.V = V; if (Mr > m.M) m.M = Mr; if (abs(q[3]) > m.T) m.T = abs(q[3]); if (sig > m.sig) m.sig = sig;
      });
      if (p.bar && f0) {   // a load across a bar bends it like a beam on two pins: w L^2 / 8 at mid length
        var wb = Math.hypot(f0[1], f0[2]) * 2 / p.L, Mm = wb * p.L * p.L / 8, Nm = (f[6] - f[0]) / 2, sm = abs(Nm) / sec.A + Mm * sec.cy / sec.Iy;
        if (Mm > m.M) m.M = Mm; if (sm > m.sig) m.sig = sm;
      }
    });
    res.memberForces = byMember;
  }

  /* Displacement and rotation (global) at a point xi (0..1) of the elastic part of a prepared element, for nodal values U. */
  function field(p, U, xi) {
    var ul = new Float64Array(12), a, b, s, L = p.L;
    for (a = 0; a < 12; a++) { s = 0; for (b = 0; b < 12; b++) s += p.B[a * 12 + b] * U[p.dof[b]]; ul[a] = s; }
    if (p.bar) {   // a bar stays straight between its ends
      var lb = [(1 - xi) * ul[0] + xi * ul[6], (1 - xi) * ul[1] + xi * ul[7], (1 - xi) * ul[2] + xi * ul[8]], Rb = p.R;
      return [Rb[0] * lb[0] + Rb[3] * lb[1] + Rb[6] * lb[2], Rb[1] * lb[0] + Rb[4] * lb[1] + Rb[7] * lb[2], Rb[2] * lb[0] + Rb[5] * lb[1] + Rb[8] * lb[2], 0, 0, 0];
    }
    function bend(phi, v1, t1, v2, t2) {
      var x2 = xi * xi, x3 = x2 * xi, d = 1 + phi;
      return [((1 - 3 * x2 + 2 * x3 + phi * (1 - xi)) * v1 + L * (xi - 2 * x2 + x3 + phi * (xi - x2) / 2) * t1 + (3 * x2 - 2 * x3 + phi * xi) * v2 + L * (-x2 + x3 - phi * (xi - x2) / 2) * t2) / d,
        (6 * (x2 - xi) / L * v1 + (1 - 4 * xi + 3 * x2 + phi * (1 - xi)) * t1 + 6 * (xi - x2) / L * v2 + (3 * x2 - 2 * xi + phi * xi) * t2) / d];
    }
    var by = bend(p.py, ul[1], ul[5], ul[7], ul[11]), bz = bend(p.pz, ul[2], -ul[4], ul[8], -ul[10]);
    var l = [(1 - xi) * ul[0] + xi * ul[6], by[0], bz[0], (1 - xi) * ul[3] + xi * ul[9], -bz[1], by[1]], R = p.R;
    return [R[0] * l[0] + R[3] * l[1] + R[6] * l[2], R[1] * l[0] + R[4] * l[1] + R[7] * l[2], R[2] * l[0] + R[5] * l[1] + R[8] * l[2],
      R[0] * l[3] + R[3] * l[4] + R[6] * l[5], R[1] * l[3] + R[4] * l[4] + R[7] * l[5], R[2] * l[3] + R[5] * l[4] + R[8] * l[5]];
  }

  /* Best-fit motion of the whole model as a rigid body, and what is left when it is taken out. */
  /* The rigid motion that fits the node movements best, and what is left when it is taken out at every node.
     use: optional function (node, index) that picks the nodes the fit is made on; without it, or if it picks none, all nodes. */
  /* Best-fit rigid motion. weight(node, i) is optional: how much each node counts (0 leaves it out); without it every node counts once. */
  function rigidFit(nodes, U, weight) {
    var N = nodes.length, c = [0, 0, 0], i, j, k, n = 0, wt = new Float64Array(N);
    for (i = 0; i < N; i++) { var wi = weight ? +weight(nodes[i], i) : 1; wt[i] = wi > 0 ? wi : 0; n += wt[i]; }
    if (!(n > 0)) { wt.fill(1); n = N; }
    for (i = 0; i < N; i++) if (wt[i]) { c[0] += wt[i] * nodes[i].x / n; c[1] += wt[i] * nodes[i].y / n; c[2] += wt[i] * nodes[i].z / n; }
    var A = new Float64Array(36), b = new Float64Array(6);
    for (i = 0; i < N; i++) {
      if (!wt[i]) continue;
      var r = [nodes[i].x - c[0], nodes[i].y - c[1], nodes[i].z - c[2]];
      for (var d = 0; d < 3; d++) {
        var e = [0, 0, 0]; e[d] = 1; var rc = cross(r, e), row = [e[0], e[1], e[2], rc[0], rc[1], rc[2]];
        for (j = 0; j < 6; j++) { b[j] += wt[i] * row[j] * U[6 * i + d]; for (k = 0; k < 6; k++) A[j * 6 + k] += wt[i] * row[j] * row[k]; }
      }
    }
    if (cholesky(A, 6) >= 0) return { t: [0, 0, 0], r: [0, 0, 0], c: c, U: U };
    cholSolve(A, 6, b);
    var t = [b[0], b[1], b[2]], w = [b[3], b[4], b[5]], Ue = new Float64Array(U.length);
    for (i = 0; i < N; i++) {
      var q = cross(w, [nodes[i].x - c[0], nodes[i].y - c[1], nodes[i].z - c[2]]);
      for (j = 0; j < 3; j++) { Ue[6 * i + j] = U[6 * i + j] - t[j] - q[j]; Ue[6 * i + 3 + j] = U[6 * i + 3 + j] - w[j]; }
    }
    return { t: t, r: w, c: c, U: Ue };
  }

  /* Vibration modes by subspace iteration. Returns the lowest `want` modes, including free-body ones if the model is not held.
     Each shape is sized so that its largest node movement is 1; peak is that largest movement when the shape is scaled to unit modal mass instead, in 1/sqrt(kg). */
  function modes(model, want) {
    var nodes = model.nodes, N = nodes.length, i, j, k, it;
    if (!N || !model.elems.length) return fail('empty');
    var H = holds(model), P = prep(model), AS = assemble(model, P, H, true), ND = AS.ND, map = new Int32Array(ND).fill(-1), n = 0;
    for (i = 0; i < ND; i++) if (!H.fix[i]) map[i] = n++;
    if (!n) return fail('empty');
    var A = new Float64Array(n * n), M = new Float64Array(n * n), tk = 0, tm = 0;
    for (i = 0; i < ND; i++) { if (map[i] < 0) continue; for (j = 0; j < ND; j++) if (map[j] >= 0) { A[map[i] * n + map[j]] = AS.K[i * ND + j]; M[map[i] * n + map[j]] = AS.M[i * ND + j]; } }
    for (i = 0; i < n; i++) { tk += A[i * n + i]; tm += M[i * n + i]; }
    var sig = 1e-7 * tk / tm;
    for (i = 0; i < n * n; i++) A[i] += sig * M[i];
    want = Math.min(want || 10, n);
    var q = Math.min(n, Math.max(2 * want, want + 8));
    var pA = W.put(A, 'f64'), pM = W.put(M, 'f64'), code = W.x.f3_modes(pA, pM, n, want, q, sig);
    W.done(); A = M = null;
    if (code) return fail('illcond');
    var mu = W.out(0), X = W.out(1); it = W.out(2)[0] - 1;
    var out = [], total = 0;
    P.forEach(function (p) { total += rhoOf(model, p) * p.sec.A * p.L; });
    (model.masses || []).forEach(function (m) { total += m.m; });
    for (j = 0; j < want; j++) {
      var lam = mu[j] - sig, sh = new Float64Array(ND), mx = 0;
      for (i = 0; i < ND; i++) if (map[i] >= 0) sh[i] = X[map[i] * q + j];
      for (i = 0; i < N; i++) mx = Math.max(mx, Math.hypot(sh[6 * i], sh[6 * i + 1], sh[6 * i + 2]));
      if (mx > 0) for (i = 0; i < ND; i++) sh[i] /= mx;
      var free = lam < 1e-4 * sig;
      out.push({ f: sqrt(Math.max(0, lam)) / (2 * PI), lam: lam, shape: sh, rigid: free, peak: mx });
    }
    return { ok: true, model: model, P: P, modes: out, mass: total, iterations: it + 1, nFree: n };
  }

  /* ---------- the ready-made floater ---------- */
  var GEO = { rc: 5, ro: 6.25, R: 51.75, zk: -20, zt: 15, zp: -16.5, pb: 12.5, ph: 7, zs: 14.545, ds: 0.91, ang: [180, 60, -60], colz: [-20, -16.5, -14, -7, 0, 7.5, 15] };
  var ZN = ['keel', 'pontoon level', 'fairlead level', '7 m under water', 'waterline', '7.5 m above water', 'top'];
  function arm(k) { var a = GEO.ang[k] * PI / 180; return [Math.cos(a), Math.sin(a), 0]; }
  /* Stiffeners that run along a member, spread evenly round the inside of its wall: n of them, each with area a (m2).
     They add to the area and to the bending stiffness, not to the twisting or shear stiffness. Their own centres sit STIFF_IN inside the inner face of the wall. */
  var STIFF_IN = 0.2, STIFF_DRAW = 0.4, STRUT_N = 4;
  function stiffen(sec, n, a) {
    var dA = n * a; if (!(dA > 0)) return sec;
    if (sec.kind === 'tube') { var r = Math.max(0, sec.D / 2 - sec.t - STIFF_IN), dI = dA * r * r / 2; sec.Iy += dI; sec.Iz += dI; }
    else {
      var b = Math.max(0, sec.b - 2 * sec.t - 2 * STIFF_IN), h = Math.max(0, sec.h - 2 * sec.t - 2 * STIFF_IN), per = 2 * (b + h), lam = per > 0 ? dA / per : 0;
      sec.Iy += lam * (b * h * h / 2 + h * h * h / 6); sec.Iz += lam * (h * b * b / 2 + b * b * b / 6);
    }
    sec.A += dA; sec.aStiff = dA;
    return sec;
  }
  /* o: {tHull, tStrut (m), E, G (Pa), rho, struts, rigid, nPon, nStrut, strut, g}
     strut: 'beam' (the default), 'bar' (pinned ends, force along the strut only) or 'off'.
     g: {cc, oc, pon, st}, the centre column, the outer columns, the pontoons and the struts, each {t (m), E, G (Pa), rho, nS, aS (m2), nB, tB (m)}:
     its own wall and material, nS stiffeners of area aS along each member, and nB bulkheads tB thick across it (their mass is spread along the member).
     What g leaves out comes from tHull, tStrut, E, G and rho. */
  function floater(o) {
    o = o || {};
    var tH = o.tHull > 0 ? o.tHull : 0.05, tS = o.tStrut > 0 ? o.tStrut : 0.025, rigid = o.rigid !== false, nP = o.nPon || 5;
    var kind = o.struts === false ? 'off' : o.strut === 'bar' || o.strut === 'off' ? o.strut : 'beam', struts = kind !== 'off', bar = kind === 'bar', nS = bar ? 1 : (o.nStrut || STRUT_N);
    var secs = [tube(2 * GEO.rc, tH), tube(2 * GEO.ro, tH), box(GEO.pb, GEO.ph, tH), tube(GEO.ds, tS)];
    var GK = ['cc', 'oc', 'pon', 'st'], lens = [GEO.zt - GEO.zk, GEO.zt - GEO.zk, GEO.R - GEO.rc - GEO.ro, 0], inner = { cc: { nS: 0, nB: 0 }, oc: { nS: 0, nB: 0 }, pon: { nS: 0, nB: 0 } }, any = false;
    GK.forEach(function (key, i) {
      var q = o.g && o.g[key]; if (!q) return;
      var s = q.t > 0 ? (i === 2 ? box(GEO.pb, GEO.ph, q.t) : tube(i === 0 ? 2 * GEO.rc : i === 1 ? 2 * GEO.ro : GEO.ds, q.t)) : secs[i];
      if (q.E > 0) s.E = q.E; if (q.G > 0) s.G = q.G; if (q.rho > 0) s.rho = q.rho;
      if (i < 3) {
        var ns = q.nS > 0 && q.aS > 0 ? Math.round(q.nS) : 0, nb = q.nB > 0 && q.tB > 0 ? Math.round(q.nB) : 0;
        if (ns) stiffen(s, ns, q.aS);
        if (nb) {   // the plates that close the member off inside: mass only, spread along the member
          var hole = s.kind === 'tube' ? PI * (s.D / 2 - s.t) * (s.D / 2 - s.t) : (s.b - 2 * s.t) * (s.h - 2 * s.t);
          s.vBulk = nb * hole * q.tB; s.rho = (s.rho || (o.rho > 0 ? o.rho : 7850)) * (1 + s.vBulk / (s.A * lens[i]));
        }
        inner[key] = { nS: ns, nB: nb }; if (ns || nb) any = true;
      }
      secs[i] = s;
    });
    var nodes = [], elems = [], members = [], col = [], c, k, j;
    function member(type, name, idx) { var m = { id: members.length, key: type + idx, type: type, name: name, idx: idx, elems: [], nodes: [] }; members.push(m); return m; }
    function node(x, y, z, name, m, key) { nodes.push({ x: x, y: y, z: z, name: name, key: key, member: m.id }); m.nodes.push(nodes.length - 1); return nodes.length - 1; }
    function thin(n, j) { var le = GEO.R / n, inC = Math.max(0, Math.min(le, GEO.rc - (j - 1) * le)), inO = Math.max(0, Math.min(le, j * le - (GEO.R - GEO.ro))); elems[elems.length - 1].mk = Math.max(0, 1 - (inC + inO) / le); }
    function elem(a, b, sec, m, ra, rb, vref) { elems.push({ a: a, b: b, sec: sec, member: m.id, ra: ra || [0, 0, 0], rb: rb || [0, 0, 0], vref: vref }); m.elems.push(elems.length - 1); }
    for (c = 0; c < 4; c++) {
      var e = c ? arm(c - 1) : [0, 0, 0], cx = c ? GEO.R * e[0] : 0, cy = c ? GEO.R * e[1] : 0, nm = c ? 'Outer column ' + c : 'Centre column', m = member('col', nm, c), ids = [];
      for (j = 0; j < GEO.colz.length; j++) ids.push(node(cx, cy, GEO.colz[j], nm + ', ' + (c === 0 && j === 6 ? 'top (tower base)' : c === 0 && j === 2 ? '14 m under water' : ZN[j]), m, 'c' + c + ':' + j));
      for (j = 0; j < ids.length - 1; j++) elem(ids[j], ids[j + 1], c ? 1 : 0, m, null, null, [1, 0, 0]);
      col.push(ids);
    }
    for (k = 0; k < 3; k++) {
      var e2 = arm(k), r1 = rigid ? GEO.rc : 0, r2 = rigid ? GEO.R - GEO.ro : GEO.R;
      var mp = member('pon', 'Pontoon ' + (k + 1), k), prev = col[0][1];
      for (j = 1; j <= nP; j++) {
        var r = r1 + (r2 - r1) * j / nP, cur = j === nP ? col[k + 1][1] : node(r * e2[0], r * e2[1], GEO.zp, 'Pontoon ' + (k + 1) + ', ' + r.toFixed(1) + ' m from the centre', mp, 'p' + k + ':' + j);
        elem(prev, cur, 2, mp, j === 1 ? [r1 * e2[0], r1 * e2[1], 0] : null, j === nP ? [(r2 - GEO.R) * e2[0], (r2 - GEO.R) * e2[1], 0] : null, [0, 0, 1]);
        if (!rigid) thin(nP, j);
        prev = cur;
      }
      mp.r1 = r1; mp.r2 = r2;
      if (!struts) continue;
      var ms = member('strut', 'Strut ' + (k + 1), k), dz = GEO.zs - GEO.zt; prev = col[0][6];
      for (j = 1; j <= nS; j++) {
        var rs = r1 + (r2 - r1) * j / nS, cs = j === nS ? col[k + 1][6] : node(rs * e2[0], rs * e2[1], GEO.zs, 'Strut ' + (k + 1) + ', ' + rs.toFixed(1) + ' m from the centre', ms, 's' + k + ':' + j);
        elem(prev, cs, 3, ms, j === 1 ? [r1 * e2[0], r1 * e2[1], dz] : null, j === nS ? [(r2 - GEO.R) * e2[0], (r2 - GEO.R) * e2[1], dz] : null, [0, 0, 1]);
        if (bar) elems[elems.length - 1].bar = true;
        if (!rigid) thin(nS, j);
        prev = cs;
      }
      ms.r1 = r1; ms.r2 = r2;
    }
    return { nodes: nodes, elems: elems, secs: secs, members: members, col: col, E: o.E > 0 ? o.E : 200e9, G: o.G > 0 ? o.G : 79.3e9, rho: o.rho > 0 ? o.rho : 7850,
      supports: [], loads: [], dloads: [], gravity: 0, inner: any ? inner : null, opts: { tHull: tH, tStrut: tS, rigid: rigid, struts: struts, strut: kind } };
  }
  function steelMass(model) { var m = 0; prep(model).forEach(function (p) { m += rhoOf(model, p) * p.sec.A * p.L; }); return m; }
  /* Volume of the outer shape below the waterline at a draft d (keel to waterline, m; the drawn 20 m if left out): the columns, plus
     the Y of pontoons outside the column footprints, up to the waterline or their deck. */
  function hullVolume(d, wide) {   // wide { ro, from }: outer columns of another radius, and where the pontoons start to run out to their width
    var ro = wide ? wide.ro : GEO.ro, draft = typeof d === 'number' ? d : -GEO.zk, cols = PI * GEO.rc * GEO.rc * draft + 3 * PI * ro * ro * draft, w = GEO.pb, hub = sqrt(3) / 4 * w * w, s0 = w / (2 * sqrt(3));
    var plan = hub + 3 * w * (GEO.R - s0) - PI * GEO.rc * GEO.rc - 3 * PI * ro * ro / 2;
    if (wide) plan += 3 * (2 * ro - w) * ((GEO.R - ro - wide.from) / 2 + ro);
    return cols + plan * Math.min(GEO.ph, draft);
  }
  function waterSpring(c, rhoW, g, ro) { var r = c ? ro || GEO.ro : GEO.rc; return (rhoW || 1025) * (g || 9.81) * PI * r * r; }   // N/m per column

  /* ---------- drawing surface that follows the beams ----------
     Every vertex is tied to a station: a node (moves rigidly with it) or a point of an element's elastic part. */
  function skin(model) {
    var P = prep(model), V = [], vs = [], stations = [], faces = [], lines = [], axes = [], links = [], nodeV = [], NS = 20, k, j, i;
    var stKey = {};
    function stNode(n) { var key = 'n' + n; if (stKey[key] === undefined) { stKey[key] = stations.length; stations.push({ n: n, p: [model.nodes[n].x, model.nodes[n].y, model.nodes[n].z] }); } return stKey[key]; }
    function stElem(e, xi) {
      var key = 'e' + e + '_' + xi.toFixed(4); if (stKey[key] === undefined) { var p = P[e]; stKey[key] = stations.length; stations.push({ e: e, xi: xi, p: [p.pa[0] + (p.pb[0] - p.pa[0]) * xi, p.pa[1] + (p.pb[1] - p.pa[1]) * xi, p.pa[2] + (p.pb[2] - p.pa[2]) * xi] }); }
      return stKey[key];
    }
    function vert(p, st) { V.push(p); vs.push(st); return V.length - 1; }
    function face(v, inside, member, kind) {   // vertex order is made anticlockwise seen from outside
      var n = [0, 0, 0], c = [0, 0, 0], q;
      for (q = 0; q < v.length; q++) { var a = V[v[q]], b = V[v[(q + 1) % v.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); c[0] += a[0] / v.length; c[1] += a[1] / v.length; c[2] += a[2] / v.length; }
      if (n[0] * (c[0] - inside[0]) + n[1] * (c[1] - inside[1]) + n[2] * (c[2] - inside[2]) < 0) v = [v[0]].concat(v.slice(1).reverse());   // the first vertex stays first: faces are drawn as a fan from it
      faces.push({ v: v, member: member, kind: kind });
    }
    /* station on a member's line at a distance s from its first node along a straight member */
    function along(m, s, origin, dir) {
      var first = model.elems[m.elems[0]], last = model.elems[m.elems[m.elems.length - 1]];
      for (var q = 0; q < m.elems.length; q++) {
        var p = P[m.elems[q]], sa = (p.pa[0] - origin[0]) * dir[0] + (p.pa[1] - origin[1]) * dir[1] + (p.pa[2] - origin[2]) * dir[2], sb = sa + p.L;
        if (s >= sa - 1e-9 && s <= sb + 1e-9) return stElem(m.elems[q], Math.min(1, Math.max(0, (s - sa) / p.L)));
        if (q === 0 && s < sa) return stNode(first.a);
      }
      return stNode(last.b);
    }
    model.nodes.forEach(function (n, idx) { nodeV.push(vert([n.x, n.y, n.z], stNode(idx))); });

    /* columns */
    model.members.forEach(function (m) {
      if (m.type !== 'col') return;
      var c = m.idx, r = c ? GEO.ro : GEO.rc, base = model.nodes[m.nodes[0]], zs = c ? GEO.colz.slice() : [GEO.zk + GEO.ph, -7, 0, 7.5, 15], rings = [];
      zs.forEach(function (z) {
        var st = along(m, z - GEO.zk, [base.x, base.y, GEO.zk], [0, 0, 1]), ring = [];
        for (j = 0; j < NS; j++) { var a = 2 * PI * (j + 0.5) / NS; ring.push(vert([base.x + r * Math.cos(a), base.y + r * Math.sin(a), z], st)); }
        rings.push(ring);
      });
      for (k = 0; k < rings.length - 1; k++) for (j = 0; j < NS; j++)
        face([rings[k][j], rings[k][(j + 1) % NS], rings[k + 1][(j + 1) % NS], rings[k + 1][j]], [base.x, base.y, (zs[k] + zs[k + 1]) / 2], m.id, 'wall');
      face(rings[rings.length - 1].slice(), [base.x, base.y, 0], m.id, 'cap');
      if (c) face(rings[0].slice(), [base.x, base.y, 0], m.id, 'cap');
      /* what is inside, seen only through a section: bulkheads as plates across the column, stiffeners as lines along its wall */
      var inn = model.inner && model.inner[c ? 'oc' : 'cc'];
      if (inn && inn.nB) for (k = 1; k <= inn.nB; k++) {
        var zq = zs[0] + (zs[zs.length - 1] - zs[0]) * k / (inn.nB + 1), sq = along(m, zq - GEO.zk, [base.x, base.y, GEO.zk], [0, 0, 1]), disc = [];
        for (j = 0; j < NS; j++) { var aq = 2 * PI * (j + 0.5) / NS; disc.push(vert([base.x + 0.99 * r * Math.cos(aq), base.y + 0.99 * r * Math.sin(aq), zq], sq)); }
        faces.push({ v: disc, member: m.id, kind: 'bulk' });
      }
      if (inn && inn.nS) for (k = 0; k < inn.nS; k++) (function (ak) {
        var pv = -1;
        zs.forEach(function (z) {
          var v = vert([base.x + (r - STIFF_DRAW) * Math.cos(ak), base.y + (r - STIFF_DRAW) * Math.sin(ak), z], along(m, z - GEO.zk, [base.x, base.y, GEO.zk], [0, 0, 1]));
          if (pv >= 0) lines.push({ v: [pv, v], member: m.id, w: 0.3, inner: true });
          pv = v;
        });
      })(2 * PI * (k + 0.5) / inn.nS);
    });
    /* pontoons: one Y-shaped box, cut round the outer columns */
    var hw = GEO.pb / 2, s0 = GEO.pb / (2 * sqrt(3)), zb = GEO.zk, zt = GEO.zk + GEO.ph, cn = model.col[0][1], hubT = [], hubB = [];
    model.members.forEach(function (m) {
      if (m.type !== 'pon') return;
      var e = arm(m.idx), nrm = [-e[1], e[0], 0], S = [s0], sEnd = GEO.R - GEO.ro, n = Math.max(2, Math.round((sEnd - Math.max(s0, m.r1)) / 4.05)), outer = model.col[m.idx + 1][1], rings = [];
      if (m.r1 > s0 + 0.2) S.push(m.r1);
      for (j = 1; j <= n; j++) S.push(Math.max(s0, m.r1) + (sEnd - Math.max(s0, m.r1)) * j / n);
      S.forEach(function (s) {
        var st = s <= m.r1 + 1e-9 ? stNode(cn) : s >= m.r2 - 1e-9 ? stNode(outer) : along(m, s, [0, 0, GEO.zp], e), ring = [];
        [[hw, zt], [-hw, zt], [-hw, zb], [hw, zb]].forEach(function (q) { ring.push(vert([s * e[0] + q[0] * nrm[0], s * e[1] + q[0] * nrm[1], q[1]], st)); });
        rings.push(ring);
      });
      hubT.push(rings[0][0], rings[0][1]); hubB.push(rings[0][3], rings[0][2]);
      var innP = model.inner && model.inner.pon, stAt = function (s) { return s <= m.r1 + 1e-9 ? stNode(cn) : s >= m.r2 - 1e-9 ? stNode(outer) : along(m, s, [0, 0, GEO.zp], e); };
      if (innP && innP.nB) for (j = 1; j <= innP.nB; j++) {
        var sb = GEO.rc + (sEnd - GEO.rc) * j / (innP.nB + 1), stp = stAt(sb), pl = [];
        [[hw, zt], [-hw, zt], [-hw, zb], [hw, zb]].forEach(function (q) { pl.push(vert([sb * e[0] + 0.99 * q[0] * nrm[0], sb * e[1] + 0.99 * q[0] * nrm[1], GEO.zp + 0.99 * (q[1] - GEO.zp)], stp)); });
        faces.push({ v: pl, member: m.id, kind: 'bulk' });
      }
      if (innP && innP.nS) {
        var bi = 2 * (hw - STIFF_DRAW), hi = GEO.ph - 2 * STIFF_DRAW, per = 2 * (bi + hi);
        for (j = 0; j < innP.nS; j++) (function (u) {
          var yy, zz, pv = -1;
          if (u < bi) { yy = -bi / 2 + u; zz = hi / 2; } else if (u < bi + hi) { yy = bi / 2; zz = hi / 2 - (u - bi); } else if (u < 2 * bi + hi) { yy = bi / 2 - (u - bi - hi); zz = -hi / 2; } else { yy = -bi / 2; zz = -hi / 2 + (u - 2 * bi - hi); }
          S.forEach(function (s) {
            var v = vert([s * e[0] + yy * nrm[0], s * e[1] + yy * nrm[1], GEO.zp + zz], stAt(s));
            if (pv >= 0) lines.push({ v: [pv, v], member: m.id, w: 0.3, inner: true });
            pv = v;
          });
        })(per * (j + 0.5) / innP.nS);
      }
      var so = stNode(outer), endRing = [], cxy = [GEO.R * e[0], GEO.R * e[1]], arcT = [], arcB = [];
      [[hw, zt], [-hw, zt], [-hw, zb], [hw, zb]].forEach(function (q) { endRing.push(vert([cxy[0] + q[0] * nrm[0], cxy[1] + q[0] * nrm[1], q[1]], so)); });
      for (j = 1; j < 8; j++) {   // the cut round the column, from one tangent point to the other; the middle point touches the last ring
        var a = -PI / 2 + PI * j / 8, px = cxy[0] - GEO.ro * Math.cos(a) * e[0] + GEO.ro * Math.sin(a) * nrm[0], py = cxy[1] - GEO.ro * Math.cos(a) * e[1] + GEO.ro * Math.sin(a) * nrm[1];
        arcT.push(vert([px, py, zt], so)); arcB.push(vert([px, py, zb], so));
      }
      for (k = 0; k < rings.length - 1; k++) {
        var mid = [(S[k] + S[k + 1]) / 2 * e[0], (S[k] + S[k + 1]) / 2 * e[1], GEO.zp], A = rings[k], B = rings[k + 1], lastSeg = k === rings.length - 2;
        face(lastSeg ? [A[0], A[1], B[1], arcT[3], B[0]] : [A[0], A[1], B[1], B[0]], mid, m.id, 'deck');
        face(lastSeg ? [A[3], A[2], B[2], arcB[3], B[3]] : [A[3], A[2], B[2], B[3]], mid, m.id, 'keel');
        face([A[0], B[0], B[3], A[3]], mid, m.id, 'side'); face([A[1], B[1], B[2], A[2]], mid, m.id, 'side');
      }
      var L = rings[rings.length - 1], mid2 = [(sEnd + 1) * e[0], (sEnd + 1) * e[1], GEO.zp], inT = [mid2[0], mid2[1], zt - 1], inB = [mid2[0], mid2[1], zb + 1];
      face([L[0], endRing[0], endRing[3], L[3]], mid2, m.id, 'side'); face([L[1], endRing[1], endRing[2], L[2]], mid2, m.id, 'side');
      /* the two corners left beside the column, each a fan from its corner */
      face([L[1], endRing[1], arcT[0], arcT[1], arcT[2], arcT[3]], inT, m.id, 'deck'); face([L[0], arcT[3], arcT[4], arcT[5], arcT[6], endRing[0]], inT, m.id, 'deck');
      face([L[2], endRing[2], arcB[0], arcB[1], arcB[2], arcB[3]], inB, m.id, 'keel'); face([L[3], arcB[3], arcB[4], arcB[5], arcB[6], endRing[3]], inB, m.id, 'keel');
    });
    if (hubT.length === 6) {
      var order = function (list) { return list.slice().sort(function (a, b) { return Math.atan2(V[a][1], V[a][0]) - Math.atan2(V[b][1], V[b][0]); }); };
      face(order(hubT), [0, 0, zt - 1], model.members[0].id, 'deck'); face(order(hubB), [0, 0, zb + 1], model.members[0].id, 'keel');
    }
    /* struts as lines with a real width */
    model.members.forEach(function (m) {
      if (m.type !== 'strut') return;
      var prev = -1;
      m.elems.forEach(function (ei, q) {
        [0, 0.5, 1].forEach(function (xi) {
          if (xi === 0 && q > 0) return;
          var st = stElem(ei, xi), v = vert(stations[st].p.slice(), st);
          if (prev >= 0) lines.push({ v: [prev, v], member: m.id, w: GEO.ds });
          prev = v;
        });
      });
    });
    /* the analysis model: element axes and rigid links */
    P.forEach(function (p, ei) {
      var a = vert(p.pa.slice(), stElem(ei, 0)), mdl = vert(stations[stElem(ei, 0.5)].p.slice(), stElem(ei, 0.5)), b = vert(p.pb.slice(), stElem(ei, 1));
      axes.push({ v: [a, mdl, b], member: p.el.member, e: ei });
      if (vlen(p.el.ra) > 1e-9) links.push({ v: [nodeV[p.el.a], a] });
      if (vlen(p.el.rb) > 1e-9) links.push({ v: [nodeV[p.el.b], b] });
    });
    return { V: V, vs: vs, stations: stations, faces: faces, lines: lines, axes: axes, links: links, nodeV: nodeV, P: P };
  }
  /* Movement of every vertex of the surface for nodal values U: returns [dx, dy, dz] per vertex (not scaled). */
  function skinMotion(sk, U) {
    var sm = sk.stations.map(function (st) {
      if (st.n !== undefined) return [U[6 * st.n], U[6 * st.n + 1], U[6 * st.n + 2], U[6 * st.n + 3], U[6 * st.n + 4], U[6 * st.n + 5]];
      return field(sk.P[st.e], U, st.xi);
    });
    var D = new Float64Array(3 * sk.V.length);
    for (var i = 0; i < sk.V.length; i++) {
      var m = sm[sk.vs[i]], p = sk.V[i], c = sk.stations[sk.vs[i]].p, r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      D[3 * i] = m[0] + m[4] * r[2] - m[5] * r[1]; D[3 * i + 1] = m[1] + m[5] * r[0] - m[3] * r[2]; D[3 * i + 2] = m[2] + m[3] * r[1] - m[4] * r[0];
    }
    return D;
  }

  /* ---------- stress in the member walls ----------
     A member is a beam, so its wall carries σxx along the member and a shear τ in the wall; stress across the member is zero in beam theory.
     Section forces at a distance x from end a, taken as what the part beyond x does to the part before it, in the element's local axes. */
  function sectionAt(res, e, xi) {
    var p = res.P[e], f = p.f, f0 = res.F0[e], x = xi * p.L, w = f0 ? [2 * f0[0] / p.L, 2 * f0[1] / p.L, 2 * f0[2] / p.L] : [0, 0, 0];
    return { N: -f[0] - w[0] * x, Vy: -f[1] - w[1] * x, Vz: -f[2] - w[2] * x, T: -f[3],
      My: -f[4] - x * f[2] - x * x / 2 * w[2], Mz: -f[5] + x * f[1] + x * x / 2 * w[1] };
  }
  /* σxx and the shear τ along the wall (signed, anticlockwise round the section seen from end b) at the wall point (y, z) */
  function wallStress(sec, q, y, z) {
    var sx = q.N / sec.A - q.Mz * y / sec.Iz + q.My * z / sec.Iy, tau;
    if (sec.kind === 'box') {
      var t = sec.t, bm = sec.b - t, hm = sec.h - t, tT = q.T / (2 * bm * hm * t);
      if (abs(z) / sec.h >= abs(y) / sec.b) tau = (z >= 0 ? -1 : 1) * q.Vy / sec.Asy + tT;   // deck or keel plate: the sideways shear
      else tau = (y >= 0 ? 1 : -1) * q.Vz / sec.Asz + tT;                                     // side plate: the up and down shear
    } else if (sec.kind === 'T') {   // y, z from the centroid; the flange is the part above the web
      if (z > sec.hw - sec.yc + sec.tf / 4) tau = q.Vy / sec.Asy + q.T * sec.tf / sec.J;
      else tau = q.Vz / sec.Asz + q.T * sec.tw / sec.J;
    } else if (sec.kind === 'flat') {
      tau = 1.5 * q.Vy / sec.A + q.T * sec.t / sec.J;
    } else {
      var r = Math.max(1e-6, sec.D / 2 - sec.t / 2), c = PI * r * r * sec.t, h = Math.hypot(y, z), cy = h > 1e-9 ? y / h * r : r, cz = h > 1e-9 ? z / h * r : 0;
      tau = (-q.Vy * cz + q.Vz * cy) / c + q.T / (2 * c);
    }
    return [sx, tau];
  }
  var SFIELDS = ['vm', 'xx', 'tau', 'p1', 'p3'];
  function stressOf(id, s) {
    var sx = s[0], t = s[1], R = sqrt(sx * sx / 4 + t * t);
    return id === 'vm' ? sqrt(sx * sx + 3 * t * t) : id === 'xx' ? sx : id === 'tau' ? abs(t) : id === 'p1' ? sx / 2 + R : sx / 2 - R;
  }
  /* The stress at every vertex of the surface, for one of SFIELDS, in Pa. A vertex on a member's axis, like a strut drawn as a line,
     takes the value round its wall with the largest size. Returns {v, hi, lo, hiAt, loAt}. */
  function skinStress(sk, res, id) {
    var model = res.model, nV = sk.V.length, mem = new Int32Array(nV).fill(-1), out = new Float32Array(nV), hi = -Infinity, lo = Infinity, hiAt = -1, loAt = -1, i, k;
    function own(list) { list.forEach(function (f) { f.v.forEach(function (v) { if (mem[v] < 0) mem[v] = f.member; }); }); }   // the first member drawn through a vertex owns it
    own(sk.faces); own(sk.lines); own(sk.axes);
    var cache = {};
    function pick(v) {   // element and place along it for a vertex
      var st = sk.stations[sk.vs[v]];
      if (st.e !== undefined) return [st.e, st.xi];
      var m = model.members[mem[v]], list = m ? m.elems : model.elems.map(function (el, q) { return q; }), best = null, bd = Infinity;
      list.forEach(function (e) { var el = model.elems[e]; if (!best && (el.a === st.n || el.b === st.n)) best = [e, el.a === st.n ? 0 : 1]; });
      if (best) return best;
      list.forEach(function (e) {   // a node the member does not reach: the nearer end of its nearest element
        var p = res.P[e];
        [0, 1].forEach(function (xi) { var c = xi ? p.pb : p.pa, d = Math.hypot(sk.V[v][0] - c[0], sk.V[v][1] - c[1], sk.V[v][2] - c[2]); if (d < bd) { bd = d; best = [e, xi]; } });
      });
      return best;
    }
    for (i = 0; i < nV; i++) {
      var pk = pick(i); if (!pk) continue;
      var e = pk[0], xi = pk[1], p = res.P[e], key = e + '_' + xi, q = cache[key] || (cache[key] = sectionAt(res, e, xi));
      var c = [p.pa[0] + (p.pb[0] - p.pa[0]) * xi, p.pa[1] + (p.pb[1] - p.pa[1]) * xi, p.pa[2] + (p.pb[2] - p.pa[2]) * xi];
      var d = [sk.V[i][0] - c[0], sk.V[i][1] - c[1], sk.V[i][2] - c[2]], R = p.R, y = R[3] * d[0] + R[4] * d[1] + R[5] * d[2], z = R[6] * d[0] + R[7] * d[1] + R[8] * d[2], val;
      if (Math.hypot(y, z) < 1e-6) {   // on the axis: the worst point round the wall
        var sec = p.sec, ry = sec.kind === 'box' ? sec.b / 2 : sec.D / 2, rz = sec.kind === 'box' ? sec.h / 2 : sec.D / 2;
        val = 0;
        for (k = 0; k < 24; k++) {
          var a = 2 * PI * k / 24, cy = Math.cos(a), cz = Math.sin(a);
          if (sec.kind === 'box') { var sc = 1 / Math.max(abs(cy), abs(cz)); cy *= sc; cz *= sc; }
          var w = stressOf(id, wallStress(sec, q, cy * ry, cz * rz)); if (abs(w) > abs(val)) val = w;
        }
      } else val = stressOf(id, wallStress(p.sec, q, y, z));
      out[i] = val;
      if (val > hi) { hi = val; hiAt = i; } if (val < lo) { lo = val; loAt = i; }
    }
    return { v: out, hi: hi, lo: lo, hiAt: hiAt, loAt: loAt, mem: mem };
  }
  /* Weight per node for the rigid fit: the length of column and pontoon it stands for (half of each element on it). Struts count 0,
     so the fit does not change with how finely the struts are divided or whether they are bars. */
  function hullWeights(model) {
    var w = new Float64Array(model.nodes.length);
    model.elems.forEach(function (e) {
      var m = model.members[e.member]; if (!m || m.type === 'strut') return;
      var a = model.nodes[e.a], b = model.nodes[e.b], L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      w[e.a] += L / 2; w[e.b] += L / 2;
    });
    return w;
  }
  /* ---------- water: still-water pressure, a linear (Airy) wave, and Morison forces on slender members ----------
     Airy wave: height H (m), period T (s), water depth h (m), heading dir (degrees, the way the wave travels, from +X towards +Y)
     and phase (degrees): the crest is at the origin for phase 0 and moves along the heading as the phase grows.
     Depth below the still water level zwl is z' = z - zwl. Everything is linear: kinematics and pressure are taken up to the still water level. */
  function airy(o) {
    var g = o.g || 9.81, H = +o.H || 0, T = +o.T, h = +o.h, w = 2 * PI / T, k = w * w / g, i;
    for (i = 0; i < 60; i++) { var th = Math.tanh(k * h), f = g * k * th - w * w, df = g * th + g * k * h * (1 - th * th); var dk = f / df; k -= dk; if (abs(dk) < 1e-14 * k) break; }
    var b = (o.dir || 0) * PI / 180, ph = (o.phase || 0) * PI / 180, a = H / 2, c = [Math.cos(b), Math.sin(b)];
    /* cosh(k(z'+h))/cosh(kh) and the like, written so that deep water does not overflow */
    function ratios(zp) {
      var e1 = Math.exp(k * zp), e2 = Math.exp(-k * (zp + 2 * h)), d = 1 + Math.exp(-2 * k * h), s = 1 - Math.exp(-2 * k * h);
      return { ch: (e1 + e2) / d, cs: (e1 + e2) / s, ss: (e1 - e2) / s };   // cosh/cosh(kh), cosh/sinh(kh), sinh/sinh(kh)
    }
    return { k: k, L: 2 * PI / k, w: w, a: a, H: H, T: T, h: h, dir: o.dir || 0, phase: o.phase || 0, c: c, g: g,
      /* at a point: dynamic pressure per unit density p/rho (m2/s2), velocity u and acceleration du (m/s, m/s2), surface height eta */
      at: function (x, y, z, zwl) {
        var zp = Math.max(-h, z - zwl), th = k * (x * c[0] + y * c[1]) - ph, C = Math.cos(th), S = Math.sin(th), r = ratios(zp);
        var uh = a * w * r.cs * C, wz = a * w * r.ss * S, ah = a * w * w * r.cs * S, az = -a * w * w * r.ss * C;
        return { p: g * a * r.ch * C, u: [uh * c[0], uh * c[1], wz], du: [ah * c[0], ah * c[1], az], eta: a * C };
      } };
  }
  /* Pressure integrated over simple surfaces. Each piece calls back with sample points (x, outward normal, area, tag).
     cyl: vertical cylinder wall {c:[x,y], r, z0, z1, skip(x,y,z)}; disc: {c:[x,y,z], r, up (+1 normal up, -1 down), skip}; rect: {o, u, v, n, nu, nv, skip};
     tri: {a, b, c, n, skip}. Cuts at the still water level zwl (nothing above it is wet). */
  var GL4 = [[-0.8611363115940526, 0.3478548451374538], [-0.3399810435848563, 0.6521451548625461], [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538]];
  function zParts(z0, z1, cuts, dz) {   // pieces of [z0, z1] split at the cuts and at most dz long
    var pts = [z0, z1].concat((cuts || []).filter(function (z) { return z > z0 && z < z1; })).sort(function (a, b) { return a - b; }), out = [], i, j;
    for (i = 0; i < pts.length - 1; i++) { var a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil((b - a) / dz)); if (b - a < 1e-12) continue; for (j = 0; j < n; j++) out.push([a + (b - a) * j / n, a + (b - a) * (j + 1) / n]); }
    return out;
  }
  function samples(prim, zwl, cb, opt) {
    var NT = (opt && opt.nt) || 48, H = (opt && opt.h) || 0.35, i, j, q;
    if (prim.cyl) {
      var C = prim.cyl, top = Math.min(C.z1, zwl); if (top <= C.z0) return;
      zParts(C.z0, top, C.cuts, (opt && opt.dz) || 1).forEach(function (pc) {
        for (q = 0; q < 4; q++) {
          var z = (pc[0] + pc[1]) / 2 + GL4[q][0] * (pc[1] - pc[0]) / 2, wz = GL4[q][1] * (pc[1] - pc[0]) / 2;
          for (j = 0; j < NT; j++) {
            var th = 2 * PI * (j + 0.5) / NT, nx = Math.cos(th), ny = Math.sin(th), x = C.c[0] + C.r * nx, y = C.c[1] + C.r * ny;
            if (C.skip && C.skip(x, y, z)) continue;
            cb([x, y, z], [nx, ny, 0], C.r * 2 * PI / NT * wz, prim.tag);
          }
        }
      });
    } else if (prim.disc) {
      var D = prim.disc; if (D.c[2] > zwl) return;
      var NR = 6;
      for (i = 0; i < NR; i++) {
        var r0 = D.r * i / NR, r1 = D.r * (i + 1) / NR;
        for (q = 0; q < 4; q++) {
          var rr = (r0 + r1) / 2 + GL4[q][0] * (r1 - r0) / 2, wr = GL4[q][1] * (r1 - r0) / 2 * rr;
          for (j = 0; j < NT; j++) {
            var t2 = 2 * PI * (j + 0.5) / NT, px = D.c[0] + rr * Math.cos(t2), py = D.c[1] + rr * Math.sin(t2);
            if (D.skip && D.skip(px, py, D.c[2])) continue;
            cb([px, py, D.c[2]], [0, 0, D.up], wr * 2 * PI / NT, prim.tag);
          }
        }
      }
    } else if (prim.rect) {
      /* o + s u + t v, s and t in 0..1; vertical walls are cut at zwl along v when v is vertical */
      var R = prim.rect, lu = vlen(R.u), lv = vlen(R.v), nu = Math.max(1, Math.ceil(lu / H)), nv = Math.max(1, Math.ceil(lv / H)), t1 = 1;
      if (abs(R.v[2]) > 1e-12 && abs(R.u[2]) < 1e-12) { t1 = Math.min(1, (zwl - R.o[2]) / R.v[2]); if (R.v[2] < 0) t1 = 1; if (t1 <= 0) return; nv = Math.max(1, Math.ceil(lv * t1 / H)); }
      else if (abs(R.u[2]) < 1e-12 && abs(R.v[2]) < 1e-12 && R.o[2] > zwl) return;
      var da = lu * lv * t1 / (nu * nv);
      function at(s1, t2) { return [R.o[0] + s1 * R.u[0] + t2 * R.v[0], R.o[1] + s1 * R.u[1] + t2 * R.v[1], R.o[2] + s1 * R.u[2] + t2 * R.v[2]]; }
      for (i = 0; i < nu; i++) for (j = 0; j < nv; j++) {
        var sa = i / nu, sb = (i + 1) / nu, ta = j / nv * t1, tb = (j + 1) / nv * t1;
        if (R.skip) {   // a cell that a cut-out crosses is split 4 x 4
          var ks = [at(sa, ta), at(sb, ta), at(sa, tb), at(sb, tb), at((sa + sb) / 2, (ta + tb) / 2)].map(function (x) { return R.skip(x[0], x[1], x[2]) ? 1 : 0; }), sk = ks[0] + ks[1] + ks[2] + ks[3] + ks[4];
          if (sk === 5) continue;
          if (sk > 0) { for (var a2 = 0; a2 < 4; a2++) for (var b2 = 0; b2 < 4; b2++) { var xx = at(sa + (sb - sa) * (a2 + 0.5) / 4, ta + (tb - ta) * (b2 + 0.5) / 4); if (!R.skip(xx[0], xx[1], xx[2])) cb(xx, R.n, da / 16, prim.tag); } continue; }
        }
        cb(at((sa + sb) / 2, (ta + tb) / 2), R.n, da, prim.tag);
      }
    } else if (prim.tri) {
      var T = prim.tri; if (T.a[2] > zwl) return;
      var e1 = [T.b[0] - T.a[0], T.b[1] - T.a[1], T.b[2] - T.a[2]], e2 = [T.c[0] - T.a[0], T.c[1] - T.a[1], T.c[2] - T.a[2]], area = vlen(cross(e1, e2)) / 2;
      var n = Math.max(1, Math.ceil(Math.max(vlen(e1), vlen(e2)) / H)) * (T.skip ? 4 : 1), dA = area / (n * n);
      for (i = 0; i < n; i++) for (j = 0; j < n - i; j++) {
        for (var kk = 0; kk < 2; kk++) {
          if (kk === 1 && i + j >= n - 1) continue;
          var u = (i + (kk ? 2 : 1) / 3) / n, v = (j + (kk ? 2 : 1) / 3) / n, x3 = [T.a[0] + u * e1[0] + v * e2[0], T.a[1] + u * e1[1] + v * e2[1], T.a[2] + u * e1[2] + v * e2[2]];
          if (T.skip && T.skip(x3[0], x3[1], x3[2])) continue;
          cb(x3, T.n, dA, prim.tag);
        }
      }
    }
  }
  /* The wetted outer surface of the floater as simple pieces, each tagged with what carries it:
     {m: member id} (spread onto the nearest element of that member) or {n: node} (put on that node). */
  function hullPieces(model) {
    var G = GEO, zb = G.zk, zd = G.zk + G.ph, hw = G.pb / 2, s0 = G.pb / (2 * sqrt(3)), out = [], k, colM = [], ponM = [];
    if (!model.col) return out;   // not the floater: no hull, only slender members
    model.members.forEach(function (m) { if (m.type === 'col') colM[m.idx] = m.id; if (m.type === 'pon') ponM[m.idx] = m.id; });
    function inBox(k2, x, y, z) {   // inside the box of pontoon k2 (its plan from s0 to R, and its height)
      var e = arm(k2), s = x * e[0] + y * e[1], t = -x * e[1] + y * e[0];
      return z >= zb - 1e-9 && z <= zd + 1e-9 && s >= s0 - 1e-9 && s <= G.R + 1e-9 && abs(t) <= hw + 1e-9;
    }
    function inDisc(c, x, y) { var e = c ? arm(c - 1) : [0, 0, 0], cx = c ? G.R * e[0] : 0, cy = c ? G.R * e[1] : 0, r = c ? G.ro : G.rc; return (x - cx) * (x - cx) + (y - cy) * (y - cy) < r * r; }
    function inOuter(x, y) { return inDisc(1, x, y) || inDisc(2, x, y) || inDisc(3, x, y); }
    var cuts = G.colz.concat([zd]);
    for (var c = 0; c < 4; c++) {
      var e = c ? arm(c - 1) : [0, 0, 0], cx = c ? G.R * e[0] : 0, cy = c ? G.R * e[1] : 0, r = c ? G.ro : G.rc, node0 = model.col[c][0], nodeT = model.col[c][G.colz.length - 1];
      out.push({ cyl: { c: [cx, cy], r: r, z0: c ? zb : zd, z1: G.zt, cuts: cuts, skip: c ? (function (kk) { return function (x, y, z) { return inBox(kk, x, y, z); }; })(c - 1) : null }, tag: { m: colM[c], part: 'col' } });
      if (c) out.push({ disc: { c: [cx, cy, zb], r: r, up: -1 }, tag: { n: node0, part: 'col' } });
      out.push({ disc: { c: [cx, cy, G.zt], r: r, up: 1 }, tag: { n: nodeT, part: 'col' } });
    }
    for (k = 0; k < 3; k++) {
      var a = arm(k), nr = [-a[1], a[0], 0], L = G.R - s0, o1 = [s0 * a[0] - hw * nr[0], s0 * a[1] - hw * nr[1]], u = [L * a[0], L * a[1], 0], v = [2 * hw * nr[0], 2 * hw * nr[1], 0];
      var tagP = { m: ponM[k], part: 'pon' };
      out.push({ rect: { o: [o1[0], o1[1], zb], u: u, v: v, n: [0, 0, -1], skip: function (x, y) { return inOuter(x, y); } }, tag: tagP });                                   // keel
      out.push({ rect: { o: [o1[0], o1[1], zd], u: u, v: v, n: [0, 0, 1], skip: function (x, y) { return inOuter(x, y) || inDisc(0, x, y); } }, tag: tagP });                // deck
      out.push({ rect: { o: [s0 * a[0] + hw * nr[0], s0 * a[1] + hw * nr[1], zb], u: u, v: [0, 0, G.ph], n: nr }, tag: tagP });                                                 // the two sides
      out.push({ rect: { o: [s0 * a[0] - hw * nr[0], s0 * a[1] - hw * nr[1], zb], u: u, v: [0, 0, G.ph], n: [-nr[0], -nr[1], 0] }, tag: tagP });
    }
    /* the middle triangle where the three pontoons meet; its corners are the inner corners of the boxes */
    var V = [0, 1, 2].map(function (q) { var a2 = arm(q), n2 = [-a2[1], a2[0]]; return [s0 * a2[0] + hw * n2[0], s0 * a2[1] + hw * n2[1]]; });
    var tagH = { n: model.col[0][1], part: 'pon' };
    out.push({ tri: { a: [V[0][0], V[0][1], zb], b: [V[1][0], V[1][1], zb], c: [V[2][0], V[2][1], zb], n: [0, 0, -1] }, tag: tagH });
    out.push({ tri: { a: [V[0][0], V[0][1], zd], b: [V[1][0], V[1][1], zd], c: [V[2][0], V[2][1], zd], n: [0, 0, 1], skip: function (x, y) { return inDisc(0, x, y); } }, tag: tagH });
    return out;
  }
  /* Total force and moment (about the origin) of -p n dA over pieces, for a pressure function pf(x, y, z) (Pa). For checks and the draft. */
  function surfaceForce(pieces, pf, zwl, opt) {
    var F = [0, 0, 0], M = [0, 0, 0], A = 0;
    pieces.forEach(function (pc) {
      samples(pc, zwl, function (x, n, dA) {
        var p = pf(x[0], x[1], x[2]); A += dA; if (!p) return;
        var f = [-p * n[0] * dA, -p * n[1] * dA, -p * n[2] * dA], m = cross(x, f);
        F[0] += f[0]; F[1] += f[1]; F[2] += f[2]; M[0] += m[0]; M[1] += m[1]; M[2] += m[2];
      }, opt);
    });
    return { F: F, M: M, A: A };
  }
  /* The flat, level pieces of the hull (height, area, +1 facing up or -1 down) and the struts (height of mid point, volume): enough for the still-water lift at any level. */
  function levelPieces(model) {
    var key = JSON.stringify(model.opts || {}) + model.nodes.length;
    if (model._lvl && model._lvl.key === key) return model._lvl;
    var flat = [];
    hullPieces(model).forEach(function (pc) {
      if (pc.cyl || (pc.rect && abs(pc.rect.n[2]) < 0.5)) return;
      var z = pc.disc ? pc.disc.c[2] : pc.rect ? pc.rect.o[2] : pc.tri.a[2], up = pc.disc ? pc.disc.up : pc.rect ? pc.rect.n[2] : pc.tri.n[2], A = 0;
      samples(pc, Infinity, function (x, n, dA) { A += dA; });
      flat.push({ z: z, A: A, up: up });
    });
    var struts = [];
    prep(model).forEach(function (p) { var m = model.members[p.el.member]; if (m && m.type === 'strut') struts.push({ z: (p.pa[2] + p.pb[2]) / 2, V: PI * p.sec.D * p.sec.D / 4 * p.L }); });
    Object.defineProperty(model, '_lvl', { value: { key: key, flat: flat, struts: struts }, enumerable: false, configurable: true, writable: true });
    return model._lvl;
  }
  /* Upward still-water force on the hull (N) with the still water at zwl. Upright walls give no lift. */
  function buoyancy(model, zwl, rho, g) {
    var L = levelPieces(model), F = 0;
    L.flat.forEach(function (q) { if (q.z <= zwl) F += -q.up * rho * g * (zwl - q.z) * q.A; });
    L.struts.forEach(function (q) { if (q.z <= zwl) F += rho * g * q.V; });
    return F;
  }
  /* The still water level at which the hull carries weight W (N); null if it would sink. */
  function waterlineFor(model, W, rho, g) {
    var lo = GEO.zk, hi = GEO.zt, i;
    if (buoyancy(model, hi, rho, g) < W) return null;
    for (i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (buoyancy(model, mid, rho, g) < W) lo = mid; else hi = mid; if (hi - lo < 1e-6) break; }
    return (lo + hi) / 2;
  }
  /* Water loads on the floater, as nodal loads and a uniform load per element (global, N and N/m), ready for solve().
     o: {rho, g, zwl, still (true: still-water pressure), wave: {H, T, h, dir, phase} or null, CD, CM (Morison on struts)}.
     Returns {loads: [{n, f[6]}], eloads: [{e, w[3]}], parts: {still, wave, morison}: each {F, M} about the origin, wave (the Airy values)}. */
  /* Forces at points of the model, passed on to its frame: a point that belongs to a node goes to that node (with the moment of its offset);
     a point on a member goes to the nearest element of that member, as a load spread along it and a moment shared by its two ends. */
  function lumper(model, P) {
    var N = model.nodes.length, nodal = new Float64Array(6 * N), eF = P.map(function () { return [0, 0, 0]; }), eM = P.map(function () { return [0, 0, 0]; }), byMember = {};
    P.forEach(function (p, e) { (byMember[p.el.member] || (byMember[p.el.member] = [])).push(e); });
    function toNode(n, x, f) { var nd = model.nodes[n], r = [x[0] - nd.x, x[1] - nd.y, x[2] - nd.z], m = cross(r, f); for (var d = 0; d < 3; d++) { nodal[6 * n + d] += f[d]; nodal[6 * n + 3 + d] += m[d]; } }
    function toMember(mid, x, f) {
      var list = byMember[mid], best = -1, bd = Infinity, bt = 0, i;
      for (i = 0; i < list.length; i++) {
        var p = P[list[i]], d = [p.pb[0] - p.pa[0], p.pb[1] - p.pa[1], p.pb[2] - p.pa[2]], t = ((x[0] - p.pa[0]) * d[0] + (x[1] - p.pa[1]) * d[1] + (x[2] - p.pa[2]) * d[2]) / (p.L * p.L);
        var tc = Math.max(0, Math.min(1, t)), q = [p.pa[0] + tc * d[0] - x[0], p.pa[1] + tc * d[1] - x[1], p.pa[2] + tc * d[2] - x[2]], dd = dot(q, q);
        if (dd < bd - 1e-12) { bd = dd; best = list[i]; bt = t; }
      }
      var pb = P[best];
      if (bt < -1e-9 && best === list[0]) { toNode(pb.el.a, x, f); return; }
      if (bt > 1 + 1e-9 && best === list[list.length - 1]) { toNode(pb.el.b, x, f); return; }
      var c = [(pb.pa[0] + pb.pb[0]) / 2, (pb.pa[1] + pb.pb[1]) / 2, (pb.pa[2] + pb.pb[2]) / 2], m = cross([x[0] - c[0], x[1] - c[1], x[2] - c[2]], f);
      for (var d2 = 0; d2 < 3; d2++) { eF[best][d2] += f[d2]; eM[best][d2] += m[d2]; }
    }
    function out() {
      var loads = [], eloads = [];
      for (var n = 0; n < N; n++) { var f = Array.prototype.slice.call(nodal, 6 * n, 6 * n + 6); if (f.some(function (v) { return v !== 0; })) loads.push({ n: n, f: f }); }
      P.forEach(function (p, e) {
        var F = eF[e]; if (F[0] || F[1] || F[2]) eloads.push({ e: e, w: [F[0] / p.L, F[1] / p.L, F[2] / p.L] });
        var M = eM[e]; if (M[0] || M[1] || M[2]) { loads.push({ n: p.el.a, f: [0, 0, 0, M[0] / 2, M[1] / 2, M[2] / 2] }); loads.push({ n: p.el.b, f: [0, 0, 0, M[0] / 2, M[1] / 2, M[2] / 2] }); }
      });
      return { loads: loads, eloads: eloads };
    }
    return { toNode: toNode, toMember: toMember, out: out, byMember: byMember };
  }
  /* A face of the drawn hull: its outward unit normal, area and centre. */
  function faceGeo(sk, f) {
    var v = f.v, V = sk.V, n = [0, 0, 0], c = [0, 0, 0], q;
    for (q = 0; q < v.length; q++) { var a = V[v[q]], b = V[v[(q + 1) % v.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); c[0] += a[0] / v.length; c[1] += a[1] / v.length; c[2] += a[2] / v.length; }
    var l = vlen(n); return { n: l > 0 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0], A: l / 2, c: c };
  }
  /* The pressure a face takes: p pushing into it; with a wind direction d only a face that looks into the wind takes it, p max(0, -n.d). */
  function facePress(g, p, d) { if (!d) return p; var l = vlen(d), c = l > 0 ? -dot(g.n, d) / l : 0; return c > 1e-9 ? p * c : 0; }   // a face along the wind, to rounding, takes none
  /* Pressures on faces of the drawn hull, passed to the frame. items: [{face, p (Pa), d (wind direction, or none for pressure normal to the face)}] */
  function faceLoads(model, sk, items) {
    var P = prep(model), L = lumper(model, P), F = [0, 0, 0], Mo = [0, 0, 0];
    items.forEach(function (it) {
      var f = sk.faces[it.face]; if (!f) return;
      var g = faceGeo(sk, f), pr = facePress(g, it.p, it.d); if (!(pr > 0)) return;
      var fv = [-pr * g.A * g.n[0], -pr * g.A * g.n[1], -pr * g.A * g.n[2]], m = cross(g.c, fv);
      L.toMember(f.member, g.c, fv); for (var d = 0; d < 3; d++) { F[d] += fv[d]; Mo[d] += m[d]; }
    });
    var o = L.out(); o.F = F; o.M = Mo; return o;
  }
  function waterLoads(model, o) {
    var P = prep(model), N = model.nodes.length, rho = o.rho || 1025, g = o.g || 9.81, zwl = o.zwl, wv = o.wave && o.wave.H > 0 ? airy({ H: o.wave.H, T: o.wave.T, h: o.wave.h, dir: o.wave.dir, phase: o.wave.phase, g: g }) : null;
    var LU = lumper(model, P), byMember = LU.byMember, toNode = LU.toNode, toMember = LU.toMember;
    var parts = { still: { F: [0, 0, 0], M: [0, 0, 0] }, wave: { F: [0, 0, 0], M: [0, 0, 0] }, morison: { F: [0, 0, 0], M: [0, 0, 0] } };
    function sum(part, x, f) { var m = cross(x, f); for (var d = 0; d < 3; d++) { part.F[d] += f[d]; part.M[d] += m[d]; } }
    function put(tag, x, f) { if (tag.n !== undefined) toNode(tag.n, x, f); else toMember(tag.m, x, f); }
    /* the hull: still-water and wave pressure on its surface */
    hullPieces(model).forEach(function (pc) {
      samples(pc, zwl, function (x, n, dA, tag) {
        if (o.still !== false) { var ps = rho * g * (zwl - x[2]); if (ps) { var fs = [-ps * n[0] * dA, -ps * n[1] * dA, -ps * n[2] * dA]; put(tag, x, fs); sum(parts.still, x, fs); } }
        if (wv) { var pd = rho * wv.at(x[0], x[1], x[2], zwl).p; if (pd) { var fd = [-pd * n[0] * dA, -pd * n[1] * dA, -pd * n[2] * dA]; put(tag, x, fd); sum(parts.wave, x, fd); } }
      });
    });
    /* struts: slender tubes. Still water: lift across the strut per metre and the pressure on its two ends. Waves: Morison, with CM taking in the wave pressure. */
    var CD = o.CD === undefined ? 1 : o.CD, CM = o.CM === undefined ? 2 : o.CM;
    model.members.forEach(function (m) {
      if (m.type !== 'strut') return;
      var list = byMember[m.id]; if (!list) return;
      list.forEach(function (e, qi) {
        var p = P[e], D = p.sec.D, A = PI * D * D / 4, t = [(p.pb[0] - p.pa[0]) / p.L, (p.pb[1] - p.pa[1]) / p.L, (p.pb[2] - p.pa[2]) / p.L];
        var za = p.pa[2], zb2 = p.pb[2], s0 = 0, s1 = 1;   // the wet part of the element, up to still water
        if (za > zwl && zb2 > zwl) return;
        if (za > zwl) s0 = (za - zwl) / (za - zb2); else if (zb2 > zwl) s1 = (zwl - za) / (zb2 - za);
        for (var q = 0; q < 4; q++) {
          var xi = s0 + (s1 - s0) * (0.5 + GL4[q][0] / 2), wl = GL4[q][1] / 2 * p.L * (s1 - s0), x = [p.pa[0] + xi * (p.pb[0] - p.pa[0]), p.pa[1] + xi * (p.pb[1] - p.pa[1]), p.pa[2] + xi * (p.pb[2] - p.pa[2])];
          if (o.still !== false) { var zt = t[2], fs = [-rho * g * A * zt * t[0] * wl, -rho * g * A * zt * t[1] * wl, rho * g * A * (1 - zt * zt) * wl]; put({ m: m.id }, x, fs); sum(parts.still, x, fs); }
          if (wv) {
            var kin = wv.at(x[0], x[1], x[2], zwl), un = kin.u.slice(), an = kin.du.slice(), uu = dot(kin.u, t), aa = dot(kin.du, t), d;
            for (d = 0; d < 3; d++) { un[d] -= uu * t[d]; an[d] -= aa * t[d]; }
            var sp = vlen(un), fm = [0, 0, 0];
            for (d = 0; d < 3; d++) fm[d] = (rho * CM * A * an[d] + 0.5 * rho * CD * D * sp * un[d]) * wl;
            put({ m: m.id }, x, fm); sum(parts.morison, x, fm);
          }
        }
        [[0, list[0] === e ? -1 : 0], [1, list[list.length - 1] === e ? 1 : 0]].forEach(function (end) {   // the closed ends of the strut
          if (!end[1]) return;
          var x = end[0] ? p.pb : p.pa; if (x[2] > zwl) return;
          var pr = (o.still !== false ? rho * g * (zwl - x[2]) : 0) + (wv ? rho * wv.at(x[0], x[1], x[2], zwl).p : 0), f = [-pr * A * end[1] * t[0], -pr * A * end[1] * t[1], -pr * A * end[1] * t[2]];
          toNode(end[0] ? p.el.b : p.el.a, x, f); sum(wv && o.still === false ? parts.wave : parts.still, x, f);
        });
      });
    });
    var lo = LU.out();
    return { loads: lo.loads, eloads: lo.eloads, parts: parts, wave: wv, zwl: zwl };
  }
  /* Rigid-body motions of the nodes (6 columns), about point c. */
  function rigidModes(model, c) {
    var N = model.nodes.length, ND = 6 * N, Phi = new Float64Array(ND * 6), i, d;
    for (i = 0; i < N; i++) {
      var r = [model.nodes[i].x - c[0], model.nodes[i].y - c[1], model.nodes[i].z - c[2]];
      for (d = 0; d < 3; d++) Phi[(6 * i + d) * 6 + d] = 1;
      /* rotation about X, Y, Z: u = theta x r */
      Phi[(6 * i + 1) * 6 + 3] = -r[2]; Phi[(6 * i + 2) * 6 + 3] = r[1];
      Phi[(6 * i) * 6 + 4] = r[2]; Phi[(6 * i + 2) * 6 + 4] = -r[0];
      Phi[(6 * i) * 6 + 5] = -r[1]; Phi[(6 * i + 1) * 6 + 5] = r[0];
      for (d = 0; d < 3; d++) Phi[(6 * i + 3 + d) * 6 + 3 + d] = 1;
    }
    return Phi;
  }

  return { hullWeights: hullWeights, tube: tube, box: box, tee: tee, flat: flat, kLocal: kLocal, mLocal: mLocal, rotOf: rotOf, elemB: elemB, btab: btab, wallStress: wallStress, stressOf: stressOf, prep: prep, meshSize: meshSize, solve: solve, modes: modes, field: field, rigidFit: rigidFit, holds: holds,
    floater: floater, airy: airy, samples: samples, hullPieces: hullPieces, surfaceForce: surfaceForce, buoyancy: buoyancy, waterlineFor: waterlineFor, waterLoads: waterLoads, faceLoads: faceLoads, faceGeo: faceGeo, facePress: facePress, rigidModes: rigidModes, stiffen: stiffen, STIFF_IN: STIFF_IN, STRUT_N: STRUT_N, steelMass: steelMass, hullVolume: hullVolume, waterSpring: waterSpring, skin: skin, skinMotion: skinMotion, skinStress: skinStress, sectionAt: sectionAt, wallStress: wallStress, SFIELDS: SFIELDS, GEO: GEO, arm: arm, MSG: MSG,
    cholesky: cholesky, cholSolve: cholSolve, jacobi: jacobi };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEM3;
