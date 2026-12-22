/* FEM Sketch core: shape fitting, meshing, a 2D frame solver and its vibration modes.
   Pure functions, no DOM. Units inside solve() and modes(): metres, newtons, pascals, kilograms.
   The banded factorisation, solves and products run in the WebAssembly core (core-rs/src/band.rs). */
var FEM = (function () {
  'use strict';
  var WA = typeof FEMW !== 'undefined' ? FEMW : require('./femcore.js');
  var SEA = typeof FEMSea !== 'undefined' ? FEMSea : require('./sea.js');
  var DYN = typeof FEMDyn !== 'undefined' ? FEMDyn : require('./dyn.js');
  var hyp = Math.hypot, PI = Math.PI;

  function dist(a, b) { return hyp(a[0] - b[0], a[1] - b[1]); }
  function pathLen(P) { var s = 0; for (var i = 1; i < P.length; i++) s += dist(P[i], P[i - 1]); return s; }

  /* Evenly spaced copy of a stroke, so slow parts of a finger stroke don't outweigh fast parts. */
  function resample(P, n) {
    var L = pathLen(P);
    if (P.length < 2 || !(L > 0)) return P.map(function (p) { return [p[0], p[1]]; });
    var step = L / (n - 1), out = [[P[0][0], P[0][1]]], d = 0, prev = [P[0][0], P[0][1]];
    for (var i = 1; i < P.length; i++) {
      var cur = P[i], seg = dist(prev, cur);
      while (seg > 0 && d + seg >= step && out.length < n - 1) {
        var t = (step - d) / seg;
        prev = [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
        out.push([prev[0], prev[1]]);
        seg = dist(prev, cur); d = 0;
      }
      d += seg; prev = [cur[0], cur[1]];
    }
    out.push([P[P.length - 1][0], P[P.length - 1][1]]);
    return out;
  }

  /* Ramer-Douglas-Peucker simplification. */
  function rdp(P, eps) {
    var n = P.length;
    if (n < 3) return P.map(function (p) { return [p[0], p[1]]; });
    var keep = new Uint8Array(n); keep[0] = 1; keep[n - 1] = 1;
    var stack = [[0, n - 1]];
    while (stack.length) {
      var se = stack.pop(), s = se[0], e = se[1], a = P[s], b = P[e];
      var dx = b[0] - a[0], dy = b[1] - a[1], L = hyp(dx, dy), md = -1, mi = -1;
      for (var i = s + 1; i < e; i++) {
        var d = L > 0 ? Math.abs((P[i][0] - a[0]) * dy - (P[i][1] - a[1]) * dx) / L : dist(P[i], a);
        if (d > md) { md = d; mi = i; }
      }
      if (md > eps && mi > 0) { keep[mi] = 1; stack.push([s, mi]); stack.push([mi, e]); }
    }
    var out = [];
    for (var k = 0; k < n; k++) if (keep[k]) out.push([P[k][0], P[k][1]]);
    return out;
  }

  /* Best straight line through points (total least squares). */
  function fitLine(P) {
    var n = P.length, mx = 0, my = 0, i;
    for (i = 0; i < n; i++) { mx += P[i][0]; my += P[i][1]; }
    mx /= n; my /= n;
    var sxx = 0, sxy = 0, syy = 0;
    for (i = 0; i < n; i++) { var dx = P[i][0] - mx, dy = P[i][1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    var th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(th), uy = Math.sin(th);
    var tmin = Infinity, tmax = -Infinity, dev = 0, sq = 0;
    for (i = 0; i < n; i++) {
      var ex = P[i][0] - mx, ey = P[i][1] - my, t = ex * ux + ey * uy, d = Math.abs(-ex * uy + ey * ux);
      sq += d * d;
      if (d > dev) dev = d; if (t < tmin) tmin = t; if (t > tmax) tmax = t;
    }
    var t0 = (P[0][0] - mx) * ux + (P[0][1] - my) * uy, t1 = (P[n - 1][0] - mx) * ux + (P[n - 1][1] - my) * uy;
    var ta = t1 >= t0 ? tmin : tmax, tb = t1 >= t0 ? tmax : tmin;
    return { a: [mx + ta * ux, my + ta * uy], b: [mx + tb * ux, my + tb * uy], dev: dev, rms: Math.sqrt(sq / n), len: Math.abs(tb - ta) };
  }

  /* Best circle through points (algebraic least squares), with how far round the stroke goes. */
  function fitCircle(P) {
    var n = P.length, mx = 0, my = 0, i;
    if (n < 3) return null;
    for (i = 0; i < n; i++) { mx += P[i][0]; my += P[i][1]; }
    mx /= n; my /= n;
    var Suu = 0, Suv = 0, Svv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
    for (i = 0; i < n; i++) {
      var u = P[i][0] - mx, v = P[i][1] - my;
      Suu += u * u; Suv += u * v; Svv += v * v; Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u;
    }
    var det = Suu * Svv - Suv * Suv;
    if (!(Math.abs(det) > 1e-12 * (Suu + Svv) * (Suu + Svv))) return null;
    var b1 = 0.5 * (Suuu + Suvv), b2 = 0.5 * (Svvv + Svuu);
    var uc = (b1 * Svv - b2 * Suv) / det, vc = (Suu * b2 - Suv * b1) / det;
    var r = Math.sqrt(uc * uc + vc * vc + (Suu + Svv) / n), cx = mx + uc, cy = my + vc;
    var ss = 0, acc = 0, amin = 0, amax = 0, prev = null;
    for (i = 0; i < n; i++) {
      var dx = P[i][0] - cx, dy = P[i][1] - cy, dr = hyp(dx, dy) - r; ss += dr * dr;
      var a = Math.atan2(dy, dx);
      if (prev !== null) {
        var da = a - prev; while (da > PI) da -= 2 * PI; while (da < -PI) da += 2 * PI;
        acc += da; if (acc < amin) amin = acc; if (acc > amax) amax = acc;
      }
      prev = a;
    }
    return { cx: cx, cy: cy, r: r, rms: Math.sqrt(ss / n), sweep: acc, coverage: amax - amin };
  }

  function circlePts(c, r, n, phase) {
    var out = [], p0 = phase || 0;
    for (var i = 0; i < n; i++) { var a = p0 + 2 * PI * i / n; out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); }
    return out;
  }

  /* Circular arc from A to B that turns through `sweep` radians (positive = anticlockwise). */
  function arcThrough(A, B, sweep) {
    var dx = B[0] - A[0], dy = B[1] - A[1], c = hyp(dx, dy);
    var lim = 1.9 * PI; if (sweep > lim) sweep = lim; if (sweep < -lim) sweep = -lim;
    if (!(c > 0) || Math.abs(sweep) < 1e-3) return null;
    var h = (c / 2) / Math.tan(sweep / 2);
    var cx = (A[0] + B[0]) / 2 + (-dy / c) * h, cy = (A[1] + B[1]) / 2 + (dx / c) * h;
    var r = hyp(A[0] - cx, A[1] - cy), a0 = Math.atan2(A[1] - cy, A[0] - cx);
    var n = Math.max(4, Math.ceil(Math.abs(sweep) / (2 * PI / 64))), pts = [];
    for (var i = 0; i <= n; i++) { var a = a0 + sweep * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    pts[0] = [A[0], A[1]]; pts[n] = [B[0], B[1]];
    return { c: [cx, cy], r: r, pts: pts };
  }

  /* Decide what a finger stroke looks like. P in any length unit, px = that unit per screen pixel. */
  function recognize(P, px) {
    var n = P.length, Lp = pathLen(P);
    var out = { guess: 'free', pathLen: Lp, line: null, circle: null, arc: null, poly: null, free: null };
    if (n < 2 || !(Lp > 0)) return out;
    var R = resample(P, 64), chord = dist(P[0], P[n - 1]);
    var ln = fitLine(R);
    if (ln.len > 0) out.line = { a: ln.a, b: ln.b };
    var isLine = ln.len > 0 && ln.dev <= Math.max(0.10 * ln.len, 4 * px) && ln.len >= 0.75 * Lp;
    var c = fitCircle(R), isCircle = false, isArc = false;
    if (c && isFinite(c.r) && c.r >= 8 * px && c.r <= 50 * Lp) {
      var rel = c.rms / c.r;
      if (rel <= 0.30) out.circle = { c: [c.cx, c.cy], r: c.r };
      if (c.coverage >= 0.25 * PI && c.coverage < 1.9 * PI && rel <= 0.12) {
        var a0 = Math.atan2(R[0][1] - c.cy, R[0][0] - c.cx), a1 = a0 + c.sweep;
        out.arc = {
          a: [c.cx + c.r * Math.cos(a0), c.cy + c.r * Math.sin(a0)],
          b: [c.cx + c.r * Math.cos(a1), c.cy + c.r * Math.sin(a1)], sweep: c.sweep
        };
      }
    }
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, i;
    for (i = 0; i < n; i++) {
      if (P[i][0] < minx) minx = P[i][0]; if (P[i][0] > maxx) maxx = P[i][0];
      if (P[i][1] < miny) miny = P[i][1]; if (P[i][1] > maxy) maxy = P[i][1];
    }
    var diag = hyp(maxx - minx, maxy - miny);
    if (!out.circle && diag > 16 * px) out.circle = { c: [(minx + maxx) / 2, (miny + maxy) / 2], r: (maxx - minx + maxy - miny) / 4 };
    var gap = Math.max(14 * px, 0.12 * diag), isClosed = chord <= gap && Lp > 4 * chord;
    if (c && out.circle && isFinite(c.r) && c.r >= 8 * px && c.r <= 50 * Lp) {
      var rel2 = c.rms / c.r;
      if ((c.coverage >= 1.7 * PI || (isClosed && c.coverage >= 1.4 * PI)) && rel2 <= 0.22) isCircle = true;
      else if (out.arc && c.coverage >= 0.35 * PI && rel2 <= 0.07) isArc = true;
    }

    /* as drawn: a light clean-up only */
    var eps = 1.5 * px, F = rdp(P, eps);
    while (F.length > 60) { eps *= 1.5; F = rdp(P, eps); }
    var closed = isClosed && F.length >= 4;
    if (closed) {
      if (dist(F[0], F[F.length - 1]) <= gap) F = F.slice(0, F.length - 1);
      if (F.length < 3) closed = false;
    }
    if (F.length >= 2 && Lp > 6 * px) out.free = { pts: F, closed: closed };

    /* a few straight sides drawn in one go (an L, a portal, a rectangle) */
    var C = rdp(R, Math.max(0.05 * diag, 6 * px)), cClosed = isClosed && C.length >= 4, isPoly = false, sides = 0, polyRms = Infinity;
    if (cClosed && dist(C[0], C[C.length - 1]) <= gap) C = C.slice(0, C.length - 1);
    if (cClosed && C.length < 3) cClosed = false;
    /* drop vertices that sit on a straight run (the simplifier can leave one mid-side) */
    var ce = 0.7 * Math.max(0.05 * diag, 6 * px), again = true;
    while (again && C.length > (cClosed ? 3 : 2)) {
      again = false;
      for (var vi = cClosed ? 0 : 1; vi < (cClosed ? C.length : C.length - 1); vi++) {
        var pa = C[(vi - 1 + C.length) % C.length], pb = C[(vi + 1) % C.length], pv = C[vi];
        var ex = pb[0] - pa[0], ey = pb[1] - pa[1], el2 = ex * ex + ey * ey;
        var tt = el2 > 0 ? ((pv[0] - pa[0]) * ex + (pv[1] - pa[1]) * ey) / el2 : 0;
        if (tt > 0 && tt < 1 && hyp(pv[0] - pa[0] - tt * ex, pv[1] - pa[1] - tt * ey) <= ce) { C.splice(vi, 1); again = true; break; }
      }
    }
    sides = cClosed ? C.length : C.length - 1;
    if (sides >= 2 && sides <= 6) {
      var minSide = Infinity, ssq = 0, m = cClosed ? C.length : C.length - 1, k;
      for (k = 0; k < m; k++) minSide = Math.min(minSide, dist(C[k], C[(k + 1) % C.length]));
      for (i = 0; i < R.length; i++) {
        var best = Infinity;
        for (k = 0; k < m; k++) {
          var a = C[k], b = C[(k + 1) % C.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
          var t = L2 > 0 ? ((R[i][0] - a[0]) * dx + (R[i][1] - a[1]) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
          var d = hyp(R[i][0] - a[0] - t * dx, R[i][1] - a[1] - t * dy); if (d < best) best = d;
        }
        ssq += best * best;
      }
      polyRms = Math.sqrt(ssq / R.length);
      if (polyRms <= Math.max(0.018 * diag, 3 * px) && minSide >= 10 * px) { isPoly = true; out.poly = { pts: C, closed: cClosed }; }
    }
    var relc = c && c.r > 0 ? c.rms / c.r : 1;
    if (isCircle && isPoly && cClosed && sides <= 6 && relc > 0.04) isCircle = false;   // corners, not a round shape
    if (isArc && isPoly && !cClosed && sides <= 3 && c && polyRms < 0.5 * c.rms) isArc = false;   // a sharp bend, not a curve
    if (isLine && isPoly && !cClosed && sides === 2 && polyRms < 0.3 * ln.rms && ln.dev > Math.max(0.05 * ln.len, 6 * px)) isLine = false;   // a shallow roof
    out.guess = isLine ? 'line' : isCircle ? 'circle' : isArc ? 'arc' : isPoly ? 'poly' : 'free';
    return out;
  }

  /* ---------- geometry to segments ---------- */
  function buildSegs(prims) {
    var segs = [], minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, i, j;
    for (i = 0; i < prims.length; i++) {
      var Q = prims[i].pts;
      for (j = 0; j < Q.length; j++) {
        if (Q[j][0] < minx) minx = Q[j][0]; if (Q[j][0] > maxx) maxx = Q[j][0];
        if (Q[j][1] < miny) miny = Q[j][1]; if (Q[j][1] > maxy) maxy = Q[j][1];
      }
    }
    var diag = isFinite(minx) ? hyp(maxx - minx, maxy - miny) : 1;
    if (!(diag > 0)) diag = 1;
    var tol = diag * 1e-5;
    for (i = 0; i < prims.length; i++) {
      var pr = prims[i], P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, plen = 0;
      for (j = 0; j < m; j++) plen += dist(P[j], P[(j + 1) % n]);
      for (j = 0; j < m; j++) {
        var a = P[j], b = P[(j + 1) % n], L = dist(a, b);
        if (L <= 3 * tol) continue;
        segs.push({ a: a, b: b, L: L, prim: pr.id, kind: pr.kind, i: j, m: m, closed: !!pr.closed, plen: plen, splits: [] });
      }
    }
    return { segs: segs, tol: tol, diag: diag };
  }

  /* Find where segments meet or cross. Records split positions on each segment, returns the points. */
  function crossAll(segs, tol) {
    var out = [], n = segs.length;
    for (var i = 0; i < n; i++) {
      var s1 = segs[i], ax = s1.a[0], ay = s1.a[1], rx = s1.b[0] - ax, ry = s1.b[1] - ay;
      var x1a = Math.min(ax, s1.b[0]) - tol, x1b = Math.max(ax, s1.b[0]) + tol, y1a = Math.min(ay, s1.b[1]) - tol, y1b = Math.max(ay, s1.b[1]) + tol;
      for (var j = i + 1; j < n; j++) {
        var s2 = segs[j];
        if (s1.prim === s2.prim) {
          var di = Math.abs(s1.i - s2.i);
          if (di === 1 || (s1.closed && di === s1.m - 1)) continue;
        }
        var cx = s2.a[0], cy = s2.a[1], ex = s2.b[0], ey = s2.b[1];
        if (Math.max(cx, ex) < x1a || Math.min(cx, ex) > x1b || Math.max(cy, ey) < y1a || Math.min(cy, ey) > y1b) continue;
        var sx = ex - cx, sy = ey - cy, den = rx * sy - ry * sx, qx = cx - ax, qy = cy - ay;
        if (Math.abs(den) > 1e-9 * s1.L * s2.L) {
          var t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den, tt = tol / s1.L, tu = tol / s2.L;
          if (t < -tt || t > 1 + tt || u < -tu || u > 1 + tu) continue;
          t = t < 0 ? 0 : t > 1 ? 1 : t; u = u < 0 ? 0 : u > 1 ? 1 : u;
          s1.splits.push(t); s2.splits.push(u); out.push([ax + t * rx, ay + t * ry]);
        } else {
          if (Math.abs(qx * ry - qy * rx) / s1.L > tol) continue;           // parallel, apart
          var L1 = s1.L * s1.L, L2 = s2.L * s2.L, e1 = tol / s1.L, e2 = tol / s2.L;
          var t0 = (qx * rx + qy * ry) / L1, t1 = ((qx + sx) * rx + (qy + sy) * ry) / L1;
          if (t0 > e1 && t0 < 1 - e1) { s1.splits.push(t0); out.push([cx, cy]); }
          if (t1 > e1 && t1 < 1 - e1) { s1.splits.push(t1); out.push([ex, ey]); }
          var u0 = (-qx * sx - qy * sy) / L2, u1 = ((rx - qx) * sx + (ry - qy) * sy) / L2;
          if (u0 > e2 && u0 < 1 - e2) { s2.splits.push(u0); out.push([ax, ay]); }
          if (u1 > e2 && u1 < 1 - e2) { s2.splits.push(u1); out.push([s1.b[0], s1.b[1]]); }
        }
      }
    }
    return out;
  }

  /* Points where separate pieces of the sketch touch or cross (used for snapping and node dots). */
  function junctions(prims) {
    var G = buildSegs(prims), J = crossAll(G.segs, G.tol), out = [], seen = {};
    for (var i = 0; i < J.length; i++) {
      var k = Math.round(J[i][0] / (G.tol * 4)) + ',' + Math.round(J[i][1] / (G.tol * 4));
      if (!seen[k]) { seen[k] = 1; out.push(J[i]); }
    }
    return out;
  }

  /* ---------- mesh ---------- */
  function buildMesh(model, fine) {
    var G = buildSegs(model.prims), segs = G.segs, tol = G.tol, mt = 30 * tol, tolA = 20 * tol;
    crossAll(segs, tol);
    function attach(x, y) {
      for (var i = 0; i < segs.length; i++) {
        var s = segs[i], rx = s.b[0] - s.a[0], ry = s.b[1] - s.a[1];
        var t = ((x - s.a[0]) * rx + (y - s.a[1]) * ry) / (s.L * s.L);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (hyp(x - (s.a[0] + t * rx), y - (s.a[1] + t * ry)) <= tolA) s.splits.push(t);
      }
    }
    var k;
    for (k = 0; k < model.supports.length; k++) attach(model.supports[k].x, model.supports[k].y);
    for (k = 0; k < model.ploads.length; k++) attach(model.ploads[k].x, model.ploads[k].y);
    /* a load on one span of a member: cut the member where the span starts and ends */
    var cums = {};
    for (k = 0; k < (model.prims || []).length; k++) cums[model.prims[k].id] = primCum(model.prims[k]);
    for (k = 0; k < (model.dloads || []).length; k++) {
      var dl0 = model.dloads[k]; if (!(dl0.s0 >= 0) || !(dl0.s1 >= 0) || !cums[dl0.prim]) continue;
      [dl0.s0, dl0.s1].forEach(function (sv) {
        segs.forEach(function (sg) { if (sg.prim !== dl0.prim) return; var c0 = cums[sg.prim][sg.i], t0 = (sv - c0) / sg.L; if (t0 > 1e-9 && t0 < 1 - 1e-9) sg.splits.push(t0); });
      });
    }

    var nodes = [], cell = mt * 2, hash = new Map();
    function getNode(x, y) {
      var ix = Math.floor(x / cell), iy = Math.floor(y / cell);
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
        var arr = hash.get((ix + dx) + ',' + (iy + dy));
        if (arr) for (var q = 0; q < arr.length; q++) { var nd = nodes[arr[q]]; if (hyp(nd.x - x, nd.y - y) <= mt) return arr[q]; }
      }
      var id = nodes.length; nodes.push({ x: x, y: y });
      var kk = ix + ',' + iy, a = hash.get(kk); if (!a) { a = []; hash.set(kk, a); } a.push(id);
      return id;
    }
    var elems = [], seen = new Map();
    function addElem(a, b, prim, sp) {
      var na = nodes[a], nb = nodes[b], L = hyp(nb.x - na.x, nb.y - na.y);
      var key = a < b ? a + '_' + b : b + '_' + a, dup = seen.has(key); seen.set(key, 1);
      elems.push({ a: a, b: b, L: L, c: (nb.x - na.x) / L, s: (nb.y - na.y) / L, prim: prim, dup: dup, p: 0, q: 0, sp: sp });
    }
    for (var si = 0; si < segs.length; si++) {
      var s = segs[si], ts = s.splits.slice().sort(function (x, y) { return x - y; }), u = [0], e = mt / s.L;
      for (k = 0; k < ts.length; k++) if (ts[k] > u[u.length - 1] + e && ts[k] < 1 - e) u.push(ts[k]);
      u.push(1);
      var straight = s.kind === 'line' || s.kind === 'free';
      var hmax = fine ? G.diag / (fine > 1 ? fine : 32) : straight ? G.diag / 8 : Infinity;   // same pieces get the same cuts, so members drawn on top of each other are seen as one
      for (k = 0; k < u.length - 1; k++) {
        var t0 = u[k], t1 = u[k + 1], len = (t1 - t0) * s.L;
        var nsub = isFinite(hmax) && hmax > 0 ? Math.max(1, Math.ceil(len / hmax - 1e-6)) : 1;
        if (fine && straight && s.m <= 8) nsub = Math.max(nsub, len >= G.diag / 50 ? 4 : len >= G.diag / 200 ? 2 : 1);   // a short member still needs a few pieces to bend in its own modes
        var prev = getNode(s.a[0] + (s.b[0] - s.a[0]) * t0, s.a[1] + (s.b[1] - s.a[1]) * t0), tp = t0, cb = cums[s.prim] ? cums[s.prim][s.i] : 0;
        for (var q = 1; q <= nsub; q++) {
          var t = q === nsub ? t1 : t0 + (t1 - t0) * q / nsub;
          var nd = getNode(s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t);
          if (nd !== prev) addElem(prev, nd, s.prim, cb + (tp + t) / 2 * s.L);   // sp: where the middle of the element sits along its member
          prev = nd; tp = t;
        }
      }
    }
    function find(x, y) {
      var best = -1, bd = tolA + mt;
      for (var i = 0; i < nodes.length; i++) { var d = hyp(nodes[i].x - x, nodes[i].y - y); if (d <= bd) { bd = d; best = i; } }
      return best;
    }
    return { nodes: nodes, elems: elems, tol: tol, diag: G.diag, find: find };
  }

  /* Length along a member up to each of its points: cum[j] is the distance from the first point to point j. */
  function primCum(pr) {
    var P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, c = [0];
    for (var j = 0; j < m; j++) c.push(c[j] + dist(P[j], P[(j + 1) % n]));
    return c;
  }
  /* Where a point sits along a member, as a length from its first point, or -1 if it is not on it. */
  function primPos(pr, x, y, tol) {
    var P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, c = primCum(pr), best = -1, bd = tol;
    for (var j = 0; j < m; j++) {
      var a = P[j], b = P[(j + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      var t = L2 > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      var d = hyp(x - a[0] - t * dx, y - a[1] - t * dy);
      if (d <= bd) { bd = d; best = c[j] + t * Math.sqrt(L2); }
    }
    return best;
  }
  /* A span is the part of a member between two of its joints; s0 > s1 means it runs on past the start of a closed member. */
  function inSpan(sp, s0, s1) { return s0 <= s1 ? sp > s0 && sp < s1 : sp > s0 || sp < s1; }

  /* Reverse Cuthill-McKee node order, to keep the stiffness matrix narrow. */
  function rcmOrder(N, elems) {
    var adj = [], i;
    for (i = 0; i < N; i++) adj.push([]);
    for (i = 0; i < elems.length; i++) { if (elems[i].dup) continue; adj[elems[i].a].push(elems[i].b); adj[elems[i].b].push(elems[i].a); }
    var deg = adj.map(function (a) { return a.length; }), vis = new Uint8Array(N), order = [], cand = [];
    for (i = 0; i < N; i++) cand.push(i);
    cand.sort(function (x, y) { return deg[x] - deg[y]; });
    function byDeg(x, y) { return deg[x] - deg[y]; }
    for (var ci = 0; ci < N; ci++) {
      var st = cand[ci]; if (vis[st]) continue;
      var q = [st], head = 0; vis[st] = 1;
      while (head < q.length) {
        var v = q[head++]; order.push(v);
        var nb = adj[v].slice().sort(byDeg);
        for (var k = 0; k < nb.length; k++) if (!vis[nb[k]]) { vis[nb[k]] = 1; q.push(nb[k]); }
      }
    }
    return order.reverse();
  }

  /* Global 6x6 stiffness of a frame element (axial + bending), row-major array of 36. */
  function elemK(el, E, A, I) {
    var L = el.L, c = el.c, s = el.s, a = E * A / L, b = 12 * E * I / (L * L * L), d = 6 * E * I / (L * L), f = 4 * E * I / L, g = 2 * E * I / L;
    var k11 = a * c * c + b * s * s, k12 = (a - b) * c * s, k22 = a * s * s + b * c * c, ds = d * s, dc = d * c;
    return [
      k11, k12, -ds, -k11, -k12, -ds,
      k12, k22, dc, -k12, -k22, dc,
      -ds, dc, f, ds, -dc, g,
      -k11, -k12, ds, k11, k12, ds,
      -k12, -k22, -dc, k12, k22, -dc,
      -ds, dc, g, ds, -dc, f
    ];
  }

  function signedArea(P) {
    var s = 0, n = P.length;
    for (var i = 0; i < n; i++) { var a = P[i], b = P[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; }
    return s / 2;
  }

  var MSG = {
    empty: 'Draw a structure first: drag a finger to sketch a line or a circle.',
    nosupport: 'Add at least one support: choose Support, then tap a point on the structure.',
    coldonly: 'A run in time needs a load other than a change of temperature, which is left out of it. Add a point or surface load.',
    noload: 'Add a load: choose Load, then tap a point for a point load or a member for a surface load or a change of temperature.',
    unstable: 'The structure can still slide or spin freely, so it has no single answer. Add a clamp, or more supports.',
    floating: 'One part of the sketch is not joined to anything that is supported. Join it to the rest, or give it its own support.',
    illcond: 'This sketch mixes very large and very small or very thin parts, so the numbers cannot be trusted. Remove tiny pieces or use a stiffer section.',
    nomove: 'Every point of this sketch is held, so nothing is left to vibrate. Remove a support.',
    toobig: 'This sketch is too large, or has too many members that are nearly alike, to work out its vibration modes here. Try a simpler sketch.'
  };
  function fail(code, at) { return { ok: false, error: code, msg: MSG[code], at: at || null }; }

  /* Supports as held movements, three per node: x, y and turning. */
  function holds(model, mesh) {
    var fix = new Uint8Array(3 * mesh.nodes.length), sup = [], lost = 0, nfix = 0, i;
    for (i = 0; i < model.supports.length; i++) {
      var sp = model.supports[i], n = mesh.find(sp.x, sp.y);
      if (n < 0) { lost++; continue; }
      sup.push({ s: sp, n: n });
      if (sp.type === 'pin' || sp.type === 'clamp') { fix[3 * n] = 1; fix[3 * n + 1] = 1; }
      if (sp.type === 'clamp') fix[3 * n + 2] = 1;
      if (sp.type === 'rollerY') fix[3 * n + 1] = 1;
      if (sp.type === 'rollerX') fix[3 * n] = 1;
    }
    for (i = 0; i < fix.length; i++) nfix += fix[i];
    return { fix: fix, sup: sup, lost: lost, nfix: nfix };
  }

  /* Every joint is rigid, so a piece can only move as a whole. Counts the ways the pieces can still slide or spin,
     and remembers the first piece that can. */
  function looseness(mesh, fix) {
    var nodes = mesh.nodes, elems = mesh.elems, N = nodes.length, par = new Int32Array(N), i, j, k, free = 0, bad = null, loose = [];
    for (i = 0; i < N; i++) par[i] = i;
    function root(a0) { while (par[a0] !== a0) { par[a0] = par[par[a0]]; a0 = par[a0]; } return a0; }
    for (j = 0; j < elems.length; j++) { var ra = root(elems[j].a), rb = root(elems[j].b); if (ra !== rb) par[ra] = rb; }
    var pieces = {}, pk;
    for (i = 0; i < N; i++) { pk = root(i); (pieces[pk] || (pieces[pk] = [])).push(i); }
    for (pk in pieces) {
      var mem = pieces[pk], basis = [], x0 = nodes[mem[0]].x, y0 = nodes[mem[0]].y, held = 0, freeNode = -1, sc = mesh.diag;
      for (i = 0; i < mem.length; i++) {
        var mn = mem[i], rows = [];
        if (fix[3 * mn]) rows.push([1, 0, -(nodes[mn].y - y0) / sc]);
        if (fix[3 * mn + 1]) rows.push([0, 1, (nodes[mn].x - x0) / sc]);
        if (fix[3 * mn + 2]) rows.push([0, 0, 1]);
        if (!rows.length && freeNode < 0) freeNode = mn;
        held += rows.length;
        for (k = 0; k < rows.length && basis.length < 3; k++) {
          var rw = rows[k], bi;
          for (bi = 0; bi < basis.length; bi++) { var dp = rw[0] * basis[bi][0] + rw[1] * basis[bi][1] + rw[2] * basis[bi][2]; rw[0] -= dp * basis[bi][0]; rw[1] -= dp * basis[bi][1]; rw[2] -= dp * basis[bi][2]; }
          var rn = Math.sqrt(rw[0] * rw[0] + rw[1] * rw[1] + rw[2] * rw[2]);
          if (rn > 1e-7) basis.push([rw[0] / rn, rw[1] / rn, rw[2] / rn]);
        }
      }
      if (basis.length < 3) {
        free += 3 - basis.length; loose.push({ mem: mem, x0: x0, y0: y0, sc: sc, basis: basis });
        if (!bad) { var fnode = nodes[freeNode >= 0 ? freeNode : mem[0]]; bad = { code: held ? 'unstable' : 'floating', at: [fnode.x, fnode.y] }; }
      }
    }
    return { free: free, bad: bad, loose: loose };
  }

  /* The free-body motions that the loose pieces still have, as arrays over the unknowns, orthonormal in the mass sense (R, with MR = M R),
     and for each of them one unknown to hold still so that the stiffness can be factored (hold). Null when they cannot be built. */
  function freeMotions(mesh, loose, eq, neq, MB) {
    var nodes = mesh.nodes, R = [], MR = [], hold = [], p, i, k, c, cc, d, pass;
    function dot(u, v) { var t = 0; for (var z = 0; z < neq; z++) t += u[z] * v[z]; return t; }
    for (p = 0; p < loose.length; p++) {
      var L = loose[p], all = L.basis.slice(), vecs = [], need = 3 - L.basis.length;
      while (vecs.length < need) {                      // directions (slide x, slide y, spin) that no support of this piece stops
        var best = null, bestN = 0;
        for (c = 0; c < 3; c++) {
          var v = [0, 0, 0]; v[c] = 1;
          for (pass = 0; pass < 2; pass++) for (k = 0; k < all.length; k++) { d = v[0] * all[k][0] + v[1] * all[k][1] + v[2] * all[k][2]; v[0] -= d * all[k][0]; v[1] -= d * all[k][1]; v[2] -= d * all[k][2]; }
          var vn = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
          if (vn > bestN) { bestN = vn; best = [v[0] / vn, v[1] / vn, v[2] / vn]; }
        }
        if (!best) return null;
        vecs.push(best); all.push(best);
      }
      var eqs = [], scl = [], cols = [], work = [], base = R.length;
      for (i = 0; i < L.mem.length; i++) for (k = 0; k < 3; k++) { var e = eq[3 * L.mem[i] + k]; if (e >= 0) { eqs.push(e); scl.push(k === 2 ? L.sc : 1); } }
      for (c = 0; c < need; c++) {
        var r = new Float64Array(neq), ta = vecs[c][0], tb = vecs[c][1], tw = vecs[c][2] / L.sc;
        for (i = 0; i < L.mem.length; i++) {
          var nd = L.mem[i], e0 = eq[3 * nd], e1 = eq[3 * nd + 1], e2 = eq[3 * nd + 2];
          if (e0 >= 0) r[e0] = ta - tw * (nodes[nd].y - L.y0);
          if (e1 >= 0) r[e1] = tb + tw * (nodes[nd].x - L.x0);
          if (e2 >= 0) r[e2] = tw;
        }
        cols.push(r); work.push(Float64Array.from(r));
      }
      for (c = 0; c < need; c++) {                      // the unknowns to hold: largest entries first, as in elimination with full pivoting
        var bi = -1, bc = -1, bv = 0;
        for (cc = c; cc < need; cc++) for (i = 0; i < eqs.length; i++) { var val = Math.abs(work[cc][eqs[i]]) * scl[i]; if (val > bv) { bv = val; bi = i; bc = cc; } }
        if (bi < 0) return null;
        var sw = work[c]; work[c] = work[bc]; work[bc] = sw;
        var pe = eqs[bi], pv = work[c][pe];
        hold.push(pe);
        for (cc = c + 1; cc < need; cc++) { var fq = work[cc][pe] / pv; for (i = 0; i < eqs.length; i++) work[cc][eqs[i]] -= fq * work[c][eqs[i]]; work[cc][pe] = 0; }
      }
      for (c = 0; c < need; c++) {
        var rc = cols[c], mr = new Float64Array(neq);
        for (pass = 0; pass < 2; pass++) for (k = base; k < R.length; k++) { d = dot(rc, MR[k]); var rk = R[k]; for (i = 0; i < eqs.length; i++) rc[eqs[i]] -= d * rk[eqs[i]]; }
        MB.mul(rc, mr);
        var nn = dot(rc, mr);
        if (!(nn > 0) || !isFinite(nn)) return null;
        nn = 1 / Math.sqrt(nn);
        for (i = 0; i < neq; i++) { rc[i] *= nn; mr[i] *= nn; }
        R.push(rc); MR.push(mr);
      }
    }
    return { R: R, MR: MR, hold: hold };
  }

  function dofsOf(el, dof) { dof[0] = 3 * el.a; dof[1] = dof[0] + 1; dof[2] = dof[0] + 2; dof[3] = 3 * el.b; dof[4] = dof[3] + 1; dof[5] = dof[3] + 2; }

  /* Global 6x6 mass of a frame element (no rotary inertia of the section), row-major array of 36.
     Across the member it is the consistent matrix of the cubic shape. Along the member it is the mean of the consistent and the lumped matrix:
     that takes the leading error out of the two-node bar, so its frequencies are off by (kh)^4/480 where the consistent one is off by (kh)^2/24.
     The price: the values no longer come down on the exact ones from above only.
     ma: water that moves with the member when it moves across itself, kg/m (none along it). */
  function elemM(el, rhoA, ma) {
    var L = el.L, c = el.c, s = el.s, m = rhoA * L, k = (ma ? m + ma * L : m) / 420, ml = new Float64Array(36), T = new Float64Array(36), tmp = new Float64Array(36), out = new Float64Array(36), i, j, q, acc;
    function set(r, cc, v) { ml[r * 6 + cc] = v; ml[cc * 6 + r] = v; }
    set(0, 0, 5 * m / 12); set(3, 3, 5 * m / 12); set(0, 3, m / 12);
    set(1, 1, 156 * k); set(1, 2, 22 * L * k); set(1, 4, 54 * k); set(1, 5, -13 * L * k);
    set(2, 2, 4 * L * L * k); set(2, 4, 13 * L * k); set(2, 5, -3 * L * L * k);
    set(4, 4, 156 * k); set(4, 5, -22 * L * k); set(5, 5, 4 * L * L * k);
    T[0] = c; T[1] = s; T[6] = -s; T[7] = c; T[14] = 1; T[21] = c; T[22] = s; T[27] = -s; T[28] = c; T[35] = 1;
    for (i = 0; i < 6; i++) for (j = 0; j < 6; j++) { acc = 0; for (q = 0; q < 6; q++) acc += ml[i * 6 + q] * T[q * 6 + j]; tmp[i * 6 + j] = acc; }
    for (i = 0; i < 6; i++) for (j = 0; j < 6; j++) { acc = 0; for (q = 0; q < 6; q++) acc += T[q * 6 + i] * tmp[q * 6 + j]; out[i * 6 + j] = acc; }
    return out;
  }

  /* Numbers the free movements and builds the banded matrices (lower band, row-major): stiffness always, mass when rhoA is given. */
  function assemble(mesh, fix, E, A, I, rhoA, ma) {
    var elems = mesh.elems, N = mesh.nodes.length, ND = 3 * N, i, j, k, el, a2, b2;
    var order = rcmOrder(N, elems), eq = new Int32Array(ND).fill(-1), neq = 0;
    for (i = 0; i < N; i++) { var nd = order[i]; for (k = 0; k < 3; k++) if (!fix[3 * nd + k]) eq[3 * nd + k] = neq++; }
    var bw = 0, dof = [0, 0, 0, 0, 0, 0];
    for (j = 0; j < elems.length; j++) {
      if (elems[j].dup) continue; dofsOf(elems[j], dof);
      var lo = Infinity, hi = -Infinity;
      for (k = 0; k < 6; k++) { var q = eq[dof[k]]; if (q >= 0) { if (q < lo) lo = q; if (q > hi) hi = q; } }
      if (hi - lo > bw) bw = hi - lo;
    }
    var W = bw + 1, K = new Float64Array(neq * W), M = rhoA ? new Float64Array(neq * W) : null;
    for (j = 0; j < elems.length; j++) {
      el = elems[j]; if (el.dup) continue; dofsOf(el, dof);
      var ke = elemK(el, E, A, I), me = M ? elemM(el, rhoA, ma ? ma[j] : 0) : null;
      for (a2 = 0; a2 < 6; a2++) {
        var I1 = eq[dof[a2]]; if (I1 < 0) continue;
        for (b2 = 0; b2 < 6; b2++) {
          var J1 = eq[dof[b2]]; if (J1 < 0 || J1 > I1) continue;
          K[I1 * W + J1 - I1 + bw] += ke[a2 * 6 + b2];
          if (M) M[I1 * W + J1 - I1 + bw] += me[a2 * 6 + b2];
        }
      }
    }
    var nodeOfEq = new Int32Array(neq);
    for (i = 0; i < ND; i++) if (eq[i] >= 0) nodeOfEq[eq[i]] = (i / 3) | 0;
    return { eq: eq, neq: neq, bw: bw, K: K, M: M, nodeOfEq: nodeOfEq };
  }

  /* A symmetric banded matrix (lower band, row-major, width bw + 1) held in the WebAssembly core, so that it is copied in once
     and then factored, solved with and multiplied without leaving it. Call free() when done. */
  function Band(K, neq, bw) { this.neq = neq; this.bw = bw; var p = WA.put(K, 'f64'); this.h = WA.x.band_new(neq, bw, p); WA.done(); }
  Band.prototype.free = function () { if (this.h >= 0) { WA.x.band_free(this.h); this.h = -1; } };
  /* Cholesky in place. Returns -1, or the row where the matrix stopped being safely positive. d0 = its diagonal before. */
  Band.prototype.chol = function (d0) { var p = WA.put(d0, 'f64'), r = WA.x.band_chol(this.h, p); WA.done(); return r; };
  /* Solves with the factor, in place. */
  Band.prototype.solve = function (x) { var p = WA.put(x, 'f64'); WA.x.band_solve(this.h, p); WA.write(p, null, x); WA.done(); };
  /* y = A x for the unfactored matrix. */
  Band.prototype.mul = function (x, y) { var px = WA.put(x, 'f64'), py = WA.block(this.neq); WA.x.band_mul(this.h, px, py); WA.write(py, null, y); WA.done(); };

  /* The moved shape sampled along one element: [x, y, dx, dy, size] at NS + 1 points. */
  function sampleElem(el, nodes, U, dof, E, A, I, NS) {
    var c = el.c, s = el.s, Le = el.L, k, sm = [];
    var u1 = c * U[dof[0]] + s * U[dof[1]], v1 = -s * U[dof[0]] + c * U[dof[1]], r1 = U[dof[2]];
    var u2 = c * U[dof[3]] + s * U[dof[4]], v2 = -s * U[dof[3]] + c * U[dof[4]], r2 = U[dof[5]];
    var na = nodes[el.a], nb = nodes[el.b];
    for (k = 0; k <= NS; k++) {
      var xi = k / NS, x2 = xi * xi, x3 = x2 * xi;
      var v = (1 - 3 * x2 + 2 * x3) * v1 + Le * (xi - 2 * x2 + x3) * r1 + (3 * x2 - 2 * x3) * v2 + Le * (x3 - x2) * r2
        + el.q * Le * Le * Le * Le * x2 * (1 - xi) * (1 - xi) / (24 * E * I);
      var uu = (1 - xi) * u1 + xi * u2 + el.p * Le * Le * xi * (1 - xi) / (2 * E * A);
      var dx = uu * c - v * s, dy = uu * s + v * c;
      sm.push([na.x + (nb.x - na.x) * xi, na.y + (nb.y - na.y) * xi, dx, dy, hyp(dx, dy)]);
    }
    return sm;
  }

  /* Inner forces along one element at NS + 1 points: [N, V, M] in N and N·m, in the element's own axes (x from end a to end b, y a quarter turn
     anticlockwise from x). N is plus in tension. M turns anticlockwise on the face that looks towards b, so it is plus when the side at +y is
     squeezed. V acts along +y on that face. They come from the element's end forces, f = k u minus the loads moved to its ends, and from the
     loads along it, so they are exact for these elements. */
  function forcesElem(el, U, dof, E, A, I, NS) {
    var c = el.c, s = el.s, L = el.L, k, fs = [];
    var u1 = c * U[dof[0]] + s * U[dof[1]], v1 = -s * U[dof[0]] + c * U[dof[1]], r1 = U[dof[2]];
    var u2 = c * U[dof[3]] + s * U[dof[4]], v2 = -s * U[dof[3]] + c * U[dof[4]], r2 = U[dof[5]];
    var a = E * A / L, b = 12 * E * I / (L * L * L), d = 6 * E * I / (L * L), f = 4 * E * I / L, g = 2 * E * I / L;
    var f0 = a * (u1 - u2) - el.p * L / 2 + (el.tn || 0);                    // end forces on the element at end a: along x, along y, turning; a warmed element that cannot grow is squeezed
    var f1 = b * (v1 - v2) + d * (r1 + r2) - el.q * L / 2;
    var f2 = d * (v1 - v2) + f * r1 + g * r2 - el.q * L * L / 12;
    for (k = 0; k <= NS; k++) {
      var x = L * k / NS;
      fs.push([-f0 - el.p * x, -f1 - el.q * x, -f2 + f1 * x + el.q * x * x / 2]);
    }
    return fs;
  }

  /* Beam stresses in Pa from N, V, M (N, N·m) for a section of area A, second moment I and outer fibre c from its centre, the same on both sides.
     ax: axial N/A, plus in tension. bend: bending |M|c/I at the outer fibre. top, low: the highest and the lowest normal stress across the
     section, axial plus and minus bending, plus in tension. sh: the shear force over the whole area, |V|/A, an average. vm: von Mises from the
     larger normal stress and that shear stress together, sqrt(sx² + 3 sh²); the two peak at different places in a real section, so it errs
     on the high side. */
  function beamStress(N, V, M, A, I, c) {
    var ax = N / A, bend = Math.abs(M) * c / I, sh = Math.abs(V) / A, sx = Math.abs(ax) + bend, top = ax + bend, low = ax - bend, r = Math.sqrt(ax * ax / 4 + sh * sh);
    /* principal stresses: at an outer fibre the shear is zero, so they are sigma x and 0; at the centre line sigma x = N/A meets the shear */
    return { ax: ax, bend: bend, top: top, low: low, sh: sh, vm: Math.sqrt(sx * sx + 3 * sh * sh),
      p1: Math.max(0, top, low, ax / 2 + r), p3: Math.min(0, top, low, ax / 2 - r) };
  }

  var SEA_DIV = 24, TIME_DIV = 32;
  /* The loads of a model as forces on the nodes of a mesh (three per node), in N and N·m. The loads along members are also left on the
     elements (p along, q across, N/m), where the inner forces need them; elements are cleared of earlier loads first.
     seaQ: loads across the elements from the water (N/m), or null.
     A change of temperature of a member (a load along it with dir 'temp' and t in degrees) is left on its elements as tn = E A alpha t, the
     force in N that holds a warmed element at its length, and pushes its two ends apart with that force. cold: leave the temperatures out. */
  function loadVec(model, mesh, seaQ, cold) {
    var nodes = mesh.nodes, elems = mesh.elems, ND = 3 * nodes.length, lost = 0, i, j, el;
    for (j = 0; j < elems.length; j++) { elems[j].p = 0; elems[j].q = 0; elems[j].tn = 0; }
    var F = new Float64Array(ND), any = false, sumFx = 0, sumFy = 0;
    for (i = 0; i < model.ploads.length; i++) {
      var pl = model.ploads[i], pn = mesh.find(pl.x, pl.y);
      if (pn < 0) { lost++; continue; }
      F[3 * pn] += pl.fx * 1e3; F[3 * pn + 1] += pl.fy * 1e3; F[3 * pn + 2] += pl.m * 1e3;
      sumFx += pl.fx * 1e3; sumFy += pl.fy * 1e3;
      if (pl.fx || pl.fy || pl.m) any = true;
    }
    var byId = {};
    for (i = 0; i < model.prims.length; i++) byId[model.prims[i].id] = model.prims[i];
    for (i = 0; i < model.dloads.length; i++) {
      var dl = model.dloads[i], pr = byId[dl.prim];
      if (!pr || !dl.w) continue;
      var w = dl.w * 1e3, orient = 1, wx = 0, wy = 0, span = dl.s0 >= 0 && dl.s1 >= 0;
      if (dl.dir === 'normal') { if (pr.closed) orient = signedArea(pr.pts) > 0 ? -1 : 1; }
      else if (dl.dir === 'vec') { var dln = dl.d ? hyp(dl.d[0], dl.d[1]) : 0; if (!(dln > 0)) continue; wx = w * dl.d[0] / dln; wy = w * dl.d[1] / dln; }
      else if (dl.dir === 'down') wy = -w; else if (dl.dir === 'up') wy = w; else if (dl.dir === 'right') wx = w; else if (dl.dir === 'left') wx = -w;
      for (j = 0; j < elems.length; j++) {
        el = elems[j]; if (el.prim !== dl.prim) continue;
        if (span && !inSpan(el.sp, dl.s0, dl.s1)) continue;
        if (dl.dir === 'normal') el.q += w * orient;
        else { el.p += wx * el.c + wy * el.s; el.q += -wx * el.s + wy * el.c; }
        any = true;
      }
    }
    if (seaQ) for (j = 0; j < elems.length; j++) if (seaQ[j]) { elems[j].q += seaQ[j]; any = true; }
    var EAa = model.E * model.A * (model.alpha > 0 ? model.alpha : 0);
    if (EAa && !cold) for (i = 0; i < model.dloads.length; i++) {
      var tl = model.dloads[i]; if (tl.dir !== 'temp' || !isFinite(tl.t) || !tl.t || !byId[tl.prim]) continue;
      for (j = 0; j < elems.length; j++) { el = elems[j]; if (el.prim !== tl.prim || el.dup) continue; el.tn += EAa * tl.t; any = true; }
    }
    if (EAa && !cold) {   // a warmed member drawn over another: where its own piece was dropped as a copy, the piece that was kept takes the change, unless it has one of its own
      var kept = {}, own = {}, key = function (e2) { return e2.a < e2.b ? e2.a + ',' + e2.b : e2.b + ',' + e2.a; };
      for (j = 0; j < elems.length; j++) if (!elems[j].dup) { kept[key(elems[j])] = elems[j]; if (elems[j].tn) own[key(elems[j])] = 1; }
      for (i = 0; i < model.dloads.length; i++) {
        tl = model.dloads[i]; if (tl.dir !== 'temp' || !isFinite(tl.t) || !tl.t || !byId[tl.prim]) continue;
        for (j = 0; j < elems.length; j++) { el = elems[j]; if (el.prim !== tl.prim || !el.dup) continue; var tw = kept[key(el)]; if (tw && !own[key(el)] && !tw.tn) { tw.tn = EAa * tl.t; any = true; } }
      }
    }
    for (j = 0; j < elems.length; j++) {
      el = elems[j]; if (!el.tn) continue;
      F[3 * el.a] -= el.tn * el.c; F[3 * el.a + 1] -= el.tn * el.s; F[3 * el.b] += el.tn * el.c; F[3 * el.b + 1] += el.tn * el.s;
    }
    for (j = 0; j < elems.length; j++) {
      el = elems[j]; if (!el.p && !el.q) continue;
      var L = el.L, fa = el.p * L / 2, ft = el.q * L / 2, fm = el.q * L * L / 12;
      var gx = el.c * fa - el.s * ft, gy = el.s * fa + el.c * ft;
      F[3 * el.a] += gx; F[3 * el.a + 1] += gy; F[3 * el.a + 2] += fm;
      F[3 * el.b] += gx; F[3 * el.b + 1] += gy; F[3 * el.b + 2] -= fm;
      sumFx += 2 * gx; sumFy += 2 * gy;
    }
    return { F: F, any: any, sumFx: sumFx, sumFy: sumFy, lost: lost };
  }

  function meshOf(model) { return buildMesh(model, model.sea && model.sea.on ? SEA_DIV : 0); }
  /* The size of what solve works on, without solving: { nNodes, nElems, neq (the movements and turns that are free) }, or null where there is nothing to work on. */
  function meshSize(model) {
    if (!model.prims.length) return null;
    var mesh = meshOf(model), n = 0; if (!mesh.elems.length) return null;
    holds(model, mesh).fix.forEach(function (f) { if (!f) n++; });
    return { nNodes: mesh.nodes.length, nElems: mesh.elems.filter(function (e) { return !e.dup; }).length, neq: n };
  }
  /* Solve. model: {prims, supports, ploads (kN, kN·m), dloads (kN/m, or dir 'temp' with t in degrees), E (Pa), A (m²), I (m⁴), alpha (expansion per degree, optional), sea (optional: water, see sea.js; phase in degrees, or 'max'
     for the phase at which the wave pushes hardest along x)} */
  function solve(model) {
    if (!model.prims.length) return fail('empty');
    var mesh = meshOf(model), nodes = mesh.nodes, elems = mesh.elems, N = nodes.length, i, j, k, el;   // under water the load changes along a member, so the pieces are shorter
    if (!elems.length) return fail('empty');
    var E = model.E, A = model.A, I = model.I, ND = 3 * N;

    var H = holds(model, mesh), fix = H.fix, sup = H.sup, lost = H.lost;
    if (!H.nfix) return fail('nosupport');

    var sea = model.sea && model.sea.on ? model.sea : null, seaQ = null, seaOut = null;
    if (sea) {
      var so = SEA.prep(sea), tau = sea.phase === undefined || sea.phase === null || sea.phase === 'max' ? SEA.worstPhase(mesh, sea, 36, so) : sea.phase * PI / 180;
      seaQ = SEA.elemLoads(mesh, sea, tau, so);
      var st = SEA.total(mesh, seaQ, so, 0);
      seaOut = { phase: tau * 180 / PI, fx: st[0] / 1e3, fy: st[1] / 1e3, m: st[2] / 1e3, len: so.len, depth: so.h };
    }
    var LV = loadVec(model, mesh, seaQ), F = LV.F, sumFx = LV.sumFx, sumFy = LV.sumFy;
    lost += LV.lost;
    if (!LV.any) return fail('noload');

    var loose = looseness(mesh, fix);
    if (loose.bad) return fail(loose.bad.code, loose.bad.at);

    var S = assemble(mesh, fix, E, A, I, 0), eq = S.eq, neq = S.neq, bw = S.bw, W = bw + 1, K = S.K, a2, b2, dof = [0, 0, 0, 0, 0, 0];
    if (!neq) return fail('noload');
    var x = new Float64Array(neq), d0 = new Float64Array(neq);
    for (i = 0; i < ND; i++) if (eq[i] >= 0) x[eq[i]] = F[i];
    for (i = 0; i < neq; i++) d0[i] = K[i * W + bw];
    var KB = new Band(K, neq, bw), badRow = KB.chol(d0);
    K = S.K = null;
    if (badRow >= 0) { KB.free(); var bn = nodes[S.nodeOfEq[badRow]]; return fail('illcond', [bn.x, bn.y]); }
    KB.solve(x); KB.free();
    var U = new Float64Array(ND), maxNode = 0;
    for (i = 0; i < ND; i++) if (eq[i] >= 0) U[i] = x[eq[i]];
    for (i = 0; i < N; i++) { var mg = hyp(U[3 * i], U[3 * i + 1]); if (!(mg <= maxNode)) maxNode = mg; }
    if (!isFinite(maxNode)) return fail('illcond');

    /* reactions, and the deformed shape sampled along every element */
    var Gf = new Float64Array(ND), NS = 8, maxDisp = 0, maxAt = [nodes[0].x, nodes[0].y], maxVec = [0, 0];
    for (j = 0; j < elems.length; j++) {
      el = elems[j]; if (el.dup) continue; dofsOf(el, dof);
      var ke2 = elemK(el, E, A, I);
      for (a2 = 0; a2 < 6; a2++) { var acc = 0; for (b2 = 0; b2 < 6; b2++) acc += ke2[a2 * 6 + b2] * U[dof[b2]]; Gf[dof[a2]] += acc; }
      var sm = sampleElem(el, nodes, U, dof, E, A, I, NS);
      for (k = 0; k <= NS; k++) if (sm[k][4] > maxDisp) { maxDisp = sm[k][4]; maxAt = [sm[k][0], sm[k][1]]; maxVec = [sm[k][2], sm[k][3]]; }
      el.sm = sm; el.fs = forcesElem(el, U, dof, E, A, I, NS);
    }
    var reactions = [], seenN = {}, sumRx = 0, sumRy = 0;
    for (i = 0; i < sup.length; i++) {
      var sn = sup[i].n;
      if (seenN[sn]) continue; seenN[sn] = 1;
      var rx = fix[3 * sn] ? Gf[3 * sn] - F[3 * sn] : 0, ry = fix[3 * sn + 1] ? Gf[3 * sn + 1] - F[3 * sn + 1] : 0, rm = fix[3 * sn + 2] ? Gf[3 * sn + 2] - F[3 * sn + 2] : 0;
      sumRx += rx; sumRy += ry;
      reactions.push({ x: nodes[sn].x, y: nodes[sn].y, type: sup[i].s.type, rx: rx / 1e3, ry: ry / 1e3, m: rm / 1e3 });
    }
    return {
      ok: true, nodes: nodes, elems: elems, U: U, maxDisp: maxDisp, maxAt: maxAt, maxVec: maxVec, reactions: reactions,
      sums: { fx: sumFx / 1e3, fy: sumFy / 1e3, rx: sumRx / 1e3, ry: sumRy / 1e3 }, diag: mesh.diag, nNodes: N,
      nElems: elems.filter(function (e2) { return !e2.dup; }).length, neq: neq, lost: lost, sea: seaOut
    };
  }

  /* Loads across the elements (N/m, evened out over each) as forces on the nodes, three per node. */
  function acrossToNodes(mesh, q) {
    var F = new Float64Array(3 * mesh.nodes.length), elems = mesh.elems, j;
    for (j = 0; j < elems.length; j++) {
      if (!q[j]) continue;
      var el = elems[j], L = el.L, ft = q[j] * L / 2, fm = q[j] * L * L / 12, gx = -el.s * ft, gy = el.c * ft;
      F[3 * el.a] += gx; F[3 * el.a + 1] += gy; F[3 * el.a + 2] += fm;
      F[3 * el.b] += gx; F[3 * el.b + 1] += gy; F[3 * el.b + 2] -= fm;
    }
    return F;
  }
  /* Response in time of a 2D frame: how it moves while its loads change, with its own mass and damping at work.
     model: as for solve, plus rho (kg/m³). o: {
       how   what the drawn loads do in time: 'steady' (there all along), 'sudden' (put on at once), 'ramp', 'pulse' or 'harmonic' (see dyn.js),
       p     the seconds that go with ramp, pulse and harmonic,
       len   seconds to follow (a sensible length when left out), zeta: damping ratio (0.02 when left out),
       cap   most steps, maxFrames: most states kept for the pictures, planOnly: only work out the own period and the plan }
     With water on (model.sea.on) a wave runs through the structure in time, let in smoothly over its first period, and the water that
     moves with the wet members adds to their mass. Its load is followed up to the sixth multiple of the wave frequency.
     Damping is Rayleigh damping set to zeta at the first own frequency and at five times that.
     Gives { ok: false, ... } as solve does, or a run:
       T1 own first period (s), dt, steps, every, len, alpha, beta, n (unknowns), still (largest movement at rest under the same loads, for comparison),
       go(k)        take k more steps; false when a step failed
       done         true at the end
       T, G, PX, PY times, the largest movement of any node, and the movement of the watched node (at: where it is) along x and y, step by step
       state()      numbers of the run so far: peak (largest movement), peakStep, frames
       picture(i)   kept state i as a result that draws like one from solve (no reactions); frames are every `every` steps
       peakPicture() the state when the movement was largest
       free()       give the memory back */
  function timeRun(model, o) {
    o = o || {};
    if (!model.prims || !model.prims.length) return fail('empty');
    if (!(model.E > 0 && model.A > 0 && model.I > 0 && model.rho > 0 && isFinite(model.E * model.A * model.I * model.rho))) return fail('illcond');
    var mesh = buildMesh(model, TIME_DIV), nodes = mesh.nodes, elems = mesh.elems, N = nodes.length, ND = 3 * N, i, j, k;
    if (!elems.length) return fail('empty');
    var E = model.E, A = model.A, I = model.I, rhoA = model.rho * A;
    var H = holds(model, mesh), fix = H.fix, used = new Uint8Array(N);
    if (!H.nfix) return fail('nosupport');
    for (j = 0; j < elems.length; j++) if (!elems[j].dup) { used[elems[j].a] = 1; used[elems[j].b] = 1; }
    for (i = 0; i < N; i++) if (!used[i]) { fix[3 * i] = 1; fix[3 * i + 1] = 1; fix[3 * i + 2] = 1; }
    var loose = looseness(mesh, fix);
    if (loose.bad) return fail(loose.bad.code, loose.bad.at);
    var sea = model.sea && model.sea.on ? model.sea : null, so = sea ? SEA.prep(sea) : null;
    var ma = sea && sea.mass !== false ? SEA.addedMass(mesh, sea, so) : null;
    var S = assemble(mesh, fix, E, A, I, rhoA, ma), eq = S.eq, neq = S.neq, bw = S.bw, W = bw + 1;
    if (!neq) return fail('nomove');
    function toEq(F) { var x = new Float64Array(neq); for (var z = 0; z < ND; z++) if (eq[z] >= 0) x[eq[z]] = F[z]; return x; }
    var LV = loadVec(model, mesh, null, true), Fs = toEq(LV.F), how;   // a change of temperature is slow: it is left out of a run in time
    var ser = sea && (so.k > 0 || so.cur) ? SEA.series(mesh, sea, 48, 6, so) : null;
    if (ser) { var anyW = false; for (j = 0; j < ser.mean.length && !anyW; j++) anyW = ser.mean[j] !== 0 || (ser.cos.length && (ser.cos[0][j] !== 0 || ser.sin[0][j] !== 0)); if (!anyW) ser = null; }
    if (!LV.any && !ser) return fail((model.dloads || []).some(function (d) { return d.dir === 'temp' && d.t; }) ? 'coldonly' : 'noload');
    how = o.how || (ser ? 'steady' : 'sudden');   // with water at work the drawn loads stay on and the wave passes

    /* the resting shape under a load, the first own frequency, and a load that stands for the whole run (for the comparison at rest) */
    var d0 = new Float64Array(neq);
    for (i = 0; i < neq; i++) d0[i] = S.K[i * W + bw];
    var KB = new Band(S.K, neq, bw), MB = new Band(S.M, neq, bw), bad = KB.chol(d0);
    if (bad >= 0) { KB.free(); MB.free(); var bn = nodes[S.nodeOfEq[bad]]; return fail('illcond', [bn.x, bn.y]); }
    var ref = Float64Array.from(Fs);
    if (ser) { var qw = so.k > 0 ? SEA.elemLoads(mesh, sea, SEA.worstPhase(mesh, sea, 36, so), so) : ser.mean, fw = toEq(acrossToNodes(mesh, qw)); for (i = 0; i < neq; i++) ref[i] += fw[i]; }
    var uref = Float64Array.from(ref); KB.solve(uref);
    var still = 0, watch = 0;
    for (i = 0; i < N; i++) { var e0 = eq[3 * i], e1 = eq[3 * i + 1], mg = hyp(e0 >= 0 ? uref[e0] : 0, e1 >= 0 ? uref[e1] : 0); if (mg > still) { still = mg; watch = i; } }
    var x = Float64Array.from(uref), y = new Float64Array(neq), z = new Float64Array(neq), w = new Float64Array(neq), w2 = 0, last = 0;
    for (k = 0; k < 60; k++) {
      MB.mul(x, y); z.set(y); KB.solve(z); MB.mul(z, w);
      var zy = 0, zw = 0; for (i = 0; i < neq; i++) { zy += z[i] * y[i]; zw += z[i] * w[i]; }
      if (!(zw > 0)) break;
      w2 = zy / zw; var sc = 1 / Math.sqrt(zw); for (i = 0; i < neq; i++) x[i] = z[i] * sc;
      if (Math.abs(w2 - last) <= 1e-7 * w2) break;
      last = w2;
    }
    var u0 = null;
    if (how === 'steady' && LV.any) { u0 = Float64Array.from(Fs); KB.solve(u0); }
    KB.free(); MB.free();
    if (!(w2 > 0) || !isFinite(w2)) return fail('illcond');
    var w1 = Math.sqrt(w2), T1 = 2 * PI / w1;

    var Tw = ser && so.k > 0 ? so.T : 0, Tl = Tw ? Tw / 3 : how === 'harmonic' ? o.p : how === 'pulse' ? 2 * o.p : 0;   // the drag puts load at three times the wave frequency
    var len = o.len > 0 ? o.len : Tw ? 6 * Tw : how === 'harmonic' ? Math.max(12 * o.p, 10 * T1) : how === 'pulse' ? o.p + 10 * T1 : how === 'ramp' ? o.p + 10 * T1 : 10 * T1;
    var pl = DYN.plan(T1, Tl, len, o.cap || 4000, o.maxFrames || 240);
    var zeta = o.zeta >= 0 ? o.zeta : 0.02, rd = DYN.rayleigh(zeta, w1, 5 * w1);
    if (o.planOnly) return { ok: true, T1: T1, Tw: Tw, wave: !!ser, how: how, len: pl.steps * pl.dt, steps: pl.steps, dt: pl.dt, still: still, n: neq };
    var loads = [];
    if (LV.any) loads.push({ shape: Fs, f: DYN.timeFn(how, o.p) });
    if (ser) {
      var rise = DYN.easeIn(Tw || Math.min(len / 4, 2 * T1)), ww = ser.w;
      loads.push({ shape: toEq(acrossToNodes(mesh, ser.mean)), f: rise });
      ser.cos.forEach(function (c, h) {
        var hw = (h + 1) * ww;
        loads.push({ shape: toEq(acrossToNodes(mesh, c)), f: function (t) { return rise(t) * Math.cos(hw * t); } });
        loads.push({ shape: toEq(acrossToNodes(mesh, ser.sin[h])), f: function (t) { return rise(t) * Math.sin(hw * t); } });
      });
    }
    var groups = new Int32Array(2 * N);
    for (i = 0; i < N; i++) { groups[2 * i] = eq[3 * i]; groups[2 * i + 1] = eq[3 * i + 1]; }
    var probes = [], pmap = [-1, -1];
    for (k = 0; k < 2; k++) if (eq[3 * watch + k] >= 0) { pmap[k] = probes.length; probes.push(eq[3 * watch + k]); }
    var run = new DYN.Run({ kind: 'band', K: S.K, M: S.M, neq: neq, bw: bw, dt: pl.dt, alpha: rd.alpha, beta: rd.beta, loads: loads, u0: u0, probes: probes, groups: groups, gs: 2, every: pl.every, maxFrames: pl.frames });
    S.K = S.M = null;
    if (!run.ok) { var bn2 = run.at >= 0 && run.at < neq ? nodes[S.nodeOfEq[run.at]] : null; return fail('illcond', bn2 ? [bn2.x, bn2.y] : null); }
    var nEl = elems.filter(function (e2) { return !e2.dup; }).length, dof = [0, 0, 0, 0, 0, 0], NS = 4;
    function picture(ue, t) {
      var U = new Float64Array(ND), els = [], maxDisp = 0, maxAt = [nodes[0].x, nodes[0].y], maxVec = [0, 0], q, c;
      for (q = 0; q < ND; q++) if (eq[q] >= 0) U[q] = ue[eq[q]];
      for (q = 0; q < elems.length; q++) {
        var el = elems[q], e2 = { a: el.a, b: el.b, L: el.L, c: el.c, s: el.s, prim: el.prim, dup: el.dup, p: 0, q: 0, sp: el.sp };
        els.push(e2); if (el.dup) continue; dofsOf(e2, dof);
        var sm = sampleElem(e2, nodes, U, dof, E, A, I, NS);
        for (c = 0; c <= NS; c++) if (sm[c][4] > maxDisp) { maxDisp = sm[c][4]; maxAt = [sm[c][0], sm[c][1]]; maxVec = [sm[c][2], sm[c][3]]; }
        e2.sm = sm; e2.fs = forcesElem(e2, U, dof, E, A, I, NS);
      }
      return { ok: true, nodes: nodes, elems: els, U: U, maxDisp: maxDisp, maxAt: maxAt, maxVec: maxVec, reactions: [], sums: { fx: 0, fy: 0, rx: 0, ry: 0 }, diag: mesh.diag, nNodes: N, nElems: nEl, lost: LV.lost + H.lost, t: t,
        seaTau: Tw ? 2 * PI * t / Tw : undefined, seaAmp: Tw ? rise(t) : undefined };
    }
    var R = {
      ok: true, T1: T1, dt: pl.dt, steps: pl.steps, every: pl.every, len: pl.steps * pl.dt, alpha: rd.alpha, beta: rd.beta, zeta: zeta, n: neq, still: still, how: how, wave: !!ser, Tw: Tw,
      at: [nodes[watch].x, nodes[watch].y], lost: LV.lost + H.lost, diag: mesh.diag, nNodes: N, nElems: nEl, done: false, failed: false,
      T: run.T, G: run.G, PX: pmap[0] >= 0 ? run.P[pmap[0]] : null, PY: pmap[1] >= 0 ? run.P[pmap[1]] : null,
      go: function (cnt) {
        cnt = Math.min(cnt, pl.steps - run.step);
        if (cnt > 0 && !run.steps(cnt)) { R.failed = true; R.done = true; return false; }
        R.done = run.step >= pl.steps; return true;
      },
      step: function () { return run.step; },
      state: function () { return run.state(); },
      picture: function (fi) { return picture(run.frame(fi), fi * pl.every * pl.dt); },
      peakPicture: function () { var st = run.state(); return picture(run.peak().u, st.peakStep * pl.dt); },
      free: function () { run.free(); }
    };
    return R;
  }

  /* Symmetric dense eigenproblem by Jacobi rotations. A is n x n row-major and is overwritten. Returns values and vectors (columns of V). */
  function jacobiEig(A, n) {
    var V = new Float64Array(n * n), i, p, q, sweep;
    for (i = 0; i < n; i++) V[i * n + i] = 1;
    for (sweep = 0; sweep < 60; sweep++) {
      var off = 0, dg = 0;
      for (p = 0; p < n; p++) { dg += A[p * n + p] * A[p * n + p]; for (q = p + 1; q < n; q++) off += A[p * n + q] * A[p * n + q]; }
      if (!(off > 1e-30 * dg)) break;
      for (p = 0; p < n; p++) for (q = p + 1; q < n; q++) {
        var apq = A[p * n + q]; if (apq === 0) continue;
        var th = (A[q * n + q] - A[p * n + p]) / (2 * apq), t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (i = 0; i < n; i++) { var aip = A[i * n + p], aiq = A[i * n + q]; A[i * n + p] = c * aip - s * aiq; A[i * n + q] = s * aip + c * aiq; }
        for (i = 0; i < n; i++) { var api = A[p * n + i], aqi = A[q * n + i]; A[p * n + i] = c * api - s * aqi; A[q * n + i] = s * api + c * aqi; }
        for (i = 0; i < n; i++) { var vip = V[i * n + p], viq = V[i * n + q]; V[i * n + p] = c * vip - s * viq; V[i * n + q] = s * vip + c * viq; }
      }
    }
    var w = new Float64Array(n);
    for (i = 0; i < n; i++) w[i] = A[i * n + i];
    return { w: w, V: V };
  }

  /* Vibration modes: the lowest natural frequencies and their shapes.
     model: {prims, supports, E (Pa), A (m²), I (m⁴), rho (kg/m³)}; loads play no part. want = how many modes.
     Method: consistent mass for bending and the mean of consistent and lumped mass along the member, then subspace iteration on K x = w² M x with the banded Cholesky factor.
     A sketch that is not fully held also has free-body motions at 0 Hz. Those are known exactly from the geometry: they are counted (nrig),
     kept out of every vector, and K is factored with one unknown held for each of them, which changes nothing for vectors that carry none of them.
     Each mode comes with err, an estimate of how far its w² may still be off (as a fraction); converged says all are within 1e-5.
     Each mode also comes with
       peak    the largest movement of the shape when it is scaled to unit modal mass (the integral of rho A |shape|² is 1), in 1/sqrt(kg);
       mm      1 / peak², in kg: the modal mass of the shape when its largest movement is 1;
       rot     the part that the turning of the cross-sections would add to that modal mass (rho I theta², left out here). Slender-beam theory
               holds while it is small; with shear deformation, which is a few times larger again, the frequency is too high by a few times rot.
     A large sketch gets fewer modes than were asked for (dropped says how many): the count is first cut to what the rounds allowed can settle,
     and a mode that has still not settled at the end is left out with all above it, down to MIN_KEEP.
     A sketch too large for that on the finer mesh is solved on the coarser one for MIN_KEEP modes (coarse is then true). */
  var MODE_DIV = 48, MODE_DIV_COARSE = 32, MIN_KEEP = 6, NEED = 14;
  function modes(model, want, div) {
    if (div > 1) return modesAt(model, want, div, 0);
    var r = modesAt(model, want, MODE_DIV, NEED);
    if (!r.ok && r.heavy) {
      var r2 = modesAt(model, Math.min(Math.floor(want) || MIN_KEEP, MIN_KEEP), MODE_DIV_COARSE, 0);
      if (r2.ok) { r2.coarse = true; r2.dropped = Math.max(0, r.asked - r2.modes.length); r2.asked = r.asked; r2.why = r.why; }   // why fewer: 'size' = too much work for a phone, 'unsettled' = the values would not settle
      return r2;
    }
    return r;
  }
  /* One mesh (pieces no longer than the sketch's size / div). need = the rounds that must be affordable, or 0 to take the count as asked. */
  function modesAt(model, want, div, need) {
    var live = [];
    try { return modesIn(model, want, div, need, live); } finally { live.forEach(function (b) { b.free(); }); }
  }
  function modesIn(model, want, div, need, live) {
    if (!model.prims || !model.prims.length) return fail('empty');
    if (!(model.E > 0 && model.A > 0 && model.I > 0 && model.rho > 0 && isFinite(model.E * model.A * model.I * model.rho))) return fail('illcond');
    model = { prims: model.prims, supports: model.supports || [], ploads: [], dloads: [], E: model.E, A: model.A, I: model.I, rho: model.rho };   // loads play no part, not even in where the nodes go
    var mesh = buildMesh(model, div > 1 ? div : MODE_DIV_COARSE), nodes = mesh.nodes, elems = mesh.elems, N = nodes.length, ND = 3 * N, i, j, k, a, b, it;
    if (!elems.length) return fail('empty');
    var E = model.E, A = model.A, I = model.I, rhoA = model.rho * A;
    var H = holds(model, mesh), used = new Uint8Array(N);
    for (j = 0; j < elems.length; j++) if (!elems[j].dup) { used[elems[j].a] = 1; used[elems[j].b] = 1; }
    for (i = 0; i < N; i++) if (!used[i]) { H.fix[3 * i] = 1; H.fix[3 * i + 1] = 1; H.fix[3 * i + 2] = 1; }   // a speck too short to carry an element has no stiffness and no mass: it plays no part
    var LS = looseness(mesh, H.fix), nrig = LS.free;
    var S = assemble(mesh, H.fix, E, A, I, rhoA), eq = S.eq, neq = S.neq, bw = S.bw, W = bw + 1, K = S.K, M = S.M;
    if (neq - nrig < 1) return fail('nomove');
    want = Math.max(1, Math.min(Math.floor(want) || 6, neq - nrig));
    var asked = want;
    /* The page stands still while this runs, so the work is capped: none at all if setting up alone would take seconds,
       and otherwise as many rounds as fit in about the same time on any phone (counted in multiplications, not on a clock, so that every device gives the same answer). */
    if (neq * W * W > 1e9 || nrig * nrig * neq > 1e9) return heavy(fail('toobig'), asked, 'size');
    function width(w) { return Math.min(neq - nrig, Math.max(2 * w, w + 8)); }
    function rounds(w) { var qq = width(w); return Math.floor(1e9 / (qq * neq * (6 * W + 4 * nrig + 3 * qq))); }
    if (need) {
      while (want > MIN_KEEP && rounds(want) < need + Math.max(0, 0.6 * (want - 20))) want--;   // a long list takes a few rounds more to settle
      if (rounds(want) < need) return heavy(fail('toobig'), asked, 'size');
    }
    var q = width(want), CAP = Math.max(2, Math.min(300, rounds(want)));

    var MB = new Band(M, neq, bw); live.push(MB); M = S.M = null;
    var FM = nrig ? freeMotions(mesh, LS.loose, eq, neq, MB) : { R: [], MR: [], hold: [] };
    if (!FM || FM.R.length !== nrig) return fail('illcond');
    var R = FM.R, MR = FM.MR, hold = FM.hold;
    var Kf = new Float64Array(K), d0 = new Float64Array(neq);
    for (i = 0; i < neq; i++) d0[i] = K[i * W + bw];
    for (j = 0; j < hold.length; j++) {                 // hold that unknown: clear its row and column, keep its diagonal
      var hq = hold[j];
      for (k = Math.max(0, hq - bw); k < hq; k++) Kf[hq * W + k - hq + bw] = 0;
      for (k = hq + 1; k <= Math.min(neq - 1, hq + bw); k++) Kf[k * W + hq - k + bw] = 0;
    }
    var KB = new Band(K, neq, bw); live.push(KB); K = S.K = null;
    var KfB = new Band(Kf, neq, bw); live.push(KfB); Kf = null;
    var badRow = KfB.chol(d0);
    if (badRow >= 0) { var bn = nodes[S.nodeOfEq[badRow]]; return fail('illcond', [bn.x, bn.y]); }

    var seed = 0x2545f491;
    function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296 - 0.5; }   // xorshift, whole numbers only
    function dot(u, v) { var s = 0; for (var z = 0; z < neq; z++) s += u[z] * v[z]; return s; }
    function clean(y) { for (var pass = 0; pass < 2; pass++) for (var r = 0; r < nrig; r++) { var cf = dot(y, MR[r]), rr = R[r]; if (cf !== 0) for (var z = 0; z < neq; z++) y[z] -= cf * rr[z]; } }
    var X = [], Y = [], MY = [], KY = new Float64Array(neq), mu = new Float64Array(q), prev = null, done = false;
    for (j = 0; j < q; j++) { var v0 = new Float64Array(neq); for (i = 0; i < neq; i++) v0[i] = rnd(); clean(v0); X.push(v0); Y.push(new Float64Array(neq)); MY.push(new Float64Array(neq)); }
    var Kr = new Float64Array(q * q), eps = 2.220446049250313e-16, TARGET = 1e-9, ROUGH = 1e-5, REFUSE = 0.02;   // on the square of the frequency: above ROUGH a value is marked as rough, above REFUSE nothing is shown
    var est = new Float64Array(want).fill(Infinity), noise = new Float64Array(want), drop = new Float64Array(want), atFloor = new Uint8Array(want);
    for (it = 1; it <= CAP && !done; it++) {
      var shaken = false;
      /* one inverse step for every vector, then make the set orthonormal in the mass sense (Gram-Schmidt, twice) */
      for (j = 0; j < q; j++) {
        var y = Y[j]; MB.mul(X[j], y);
        for (k = 0; k < hold.length; k++) y[hold[k]] = 0;
        KfB.solve(y); clean(y);
        for (var tries = 0; tries < 3; tries++) {
          MB.mul(y, MY[j]);
          var n0 = dot(y, MY[j]);
          for (var pass = 0; pass < 2; pass++) for (k = 0; k < j; k++) { var cf = dot(y, MY[k]), yk = Y[k]; for (i = 0; i < neq; i++) y[i] -= cf * yk[i]; }
          MB.mul(y, MY[j]);
          var n1 = dot(y, MY[j]);
          if (n1 > 1e-20 * n0 && isFinite(n1)) { var sc = 1 / Math.sqrt(n1), my = MY[j]; for (i = 0; i < neq; i++) { y[i] *= sc; my[i] *= sc; } break; }
          for (i = 0; i < neq; i++) y[i] = rnd();   // this vector added nothing new: start it again
          clean(y); shaken = true;
        }
      }
      /* the small problem in that subspace */
      for (b = 0; b < q; b++) { KB.mul(Y[b], KY); for (a = 0; a < q; a++) Kr[a * q + b] = dot(Y[a], KY); }
      for (a = 0; a < q; a++) for (b = a + 1; b < q; b++) { var av = 0.5 * (Kr[a * q + b] + Kr[b * q + a]); Kr[a * q + b] = av; Kr[b * q + a] = av; }
      var ev = jacobiEig(Kr, q), idx = [];
      for (a = 0; a < q; a++) idx.push(a);
      idx.sort(function (u, v) { return ev.w[u] - ev.w[v]; });
      for (b = 0; b < q; b++) {
        var xb = X[b], col = idx[b]; for (i = 0; i < neq; i++) xb[i] = 0;
        for (a = 0; a < q; a++) { var co = ev.V[a * q + col], ya = Y[a]; if (co !== 0) for (i = 0; i < neq; i++) xb[i] += co * ya[i]; }
        mu[b] = ev.w[col];
      }
      /* In exact arithmetic every one of these values can only fall from one round to the next.
         So a value that rises, or stands still, has reached what rounding allows, and the size of its wobble says how much that is. */
      if (prev && !shaken) {
        done = true;
        for (b = 0; b < want; b++) {
          var ch = (mu[b] - prev[b]) / Math.abs(mu[b]);
          if (!isFinite(ch)) { est[b] = Infinity; done = false; continue; }
          var mag = Math.abs(ch);
          if (!atFloor[b]) {
            var rate = drop[b] > 0 ? mag / drop[b] : 0.5;
            if (ch >= -4 * eps) {      // two readings of what is still missing: the one from the last fall, and the one from how little it moved now. Both hold, so the smaller one counts.
              atFloor[b] = 1;
              if (rate < 1) est[b] = Math.min(est[b], mag * Math.max(1, rate / (1 - Math.min(0.999, rate))));
            }
            else { rate = Math.min(0.999, rate); est[b] = mag * Math.max(1, rate / (1 - rate)); drop[b] = mag; if (!(est[b] <= TARGET)) done = false; }
          }
          if (atFloor[b] && mag > noise[b]) noise[b] = mag;
        }
      } else if (shaken) { for (b = 0; b < want; b++) drop[b] = 0; }
      prev = Float64Array.from(mu);
    }
    it--;

    /* modes that the rounds did not reach are left out, from the first such one up, but never below MIN_KEEP */
    var keep = want;
    if (!done) for (b = 0; b < want; b++) if (!atFloor[b] && !(est[b] <= TARGET)) { keep = Math.max(Math.min(want, MIN_KEEP), b); break; }

    /* the wanted shapes, sampled along every element and sized so the largest movement is 1 */
    var NS = 8, dof = [0, 0, 0, 0, 0, 0], list = [], U = new Float64Array(ND), mass = 0, nEl = 0, change = 0, floorMax = 0, cut = false, rhoI = model.rho * I;
    for (j = 0; j < elems.length; j++) if (!elems[j].dup) { mass += rhoA * elems[j].L; nEl++; }
    for (b = 0; b < keep; b++) {
      var xv = X[b], lam = mu[b], big = 0, bigAt = 0;
      for (i = 0; i < neq; i++) if (Math.abs(xv[i]) > big) { big = Math.abs(xv[i]); bigAt = i; }
      var sgn = xv[bigAt] < 0 ? -1 : 1, shape = [], mx = 0, at = [nodes[0].x, nodes[0].y], gm = 0, gr = 0;
      for (i = 0; i < ND; i++) U[i] = eq[i] >= 0 ? sgn * xv[eq[i]] : 0;
      for (j = 0; j < elems.length; j++) {
        var el = elems[j]; if (el.dup) continue; dofsOf(el, dof);
        var sm = sampleElem(el, nodes, U, dof, E, A, I, NS);
        for (k = 0; k <= NS; k++) if (sm[k][4] > mx) { mx = sm[k][4]; at = [sm[k][0], sm[k][1]]; }
        shape.push(sm);
        var gi = shapeMass(el, U, dof); gm += rhoA * gi[0]; gr += rhoI * gi[1];
      }
      if (!(mx > 0) || !isFinite(mx) || !isFinite(lam) || !(gm > 0)) return fail('illcond');
      for (j = 0; j < shape.length; j++) for (k = 0; k <= NS; k++) { shape[j][k][2] /= mx; shape[j][k][3] /= mx; shape[j][k][4] /= mx; }
      var w2 = lam > 0 ? lam : 0, om = Math.sqrt(w2);
      var err = lam > 0 ? Math.max(noise[b], isFinite(est[b]) ? est[b] : atFloor[b] ? 0 : 1) : 1;
      if (!done && !atFloor[b] && !(est[b] <= TARGET)) {      // the rounds ran out before this one settled. Among many near-equal values the estimate is known to come out too small, so it is widened and the value is marked.
        err = Math.max(10 * err, 1e-4); cut = true;
      } else if (err > floorMax) floorMax = err;
      if (err > change) change = err;
      list.push({ f: om / (2 * PI), w: om, T: om > 0 ? 2 * PI / om : Infinity, shape: shape, at: at, err: err, rough: !(err <= ROUGH), peak: mx / Math.sqrt(gm), mm: gm / (mx * mx), rot: gr / gm });
    }
    if (!(change <= REFUSE)) return heavy(fail(floorMax <= REFUSE ? 'toobig' : 'illcond'), asked, 'unsettled');      // more than about 1 % is open on a frequency: better no number than that one
    return {
      ok: true, modes: list, nrig: nrig, nodes: nodes, elems: elems, diag: mesh.diag, nNodes: N, nElems: nEl, neq: neq, lost: H.lost, mass: mass,
      iters: it, converged: change <= ROUGH, change: change, cut: cut, asked: asked, dropped: asked - keep, why: keep < asked ? (want < asked ? 'size' : 'unsettled') : '', div: div, cap: CAP
    };
  }
  function heavy(r, want, why) { r.heavy = true; r.asked = want; r.why = why; return r; }

  /* For one element and one set of node movements U: the integral over its length of (movement)², and of (turning of the cross-section)².
     Across the member both come from the element's cubic shape. */
  function shapeMass(el, U, dof) {
    var c = el.c, s = el.s, L = el.L;
    var u1 = c * U[dof[0]] + s * U[dof[1]], v1 = -s * U[dof[0]] + c * U[dof[1]], r1 = U[dof[2]];
    var u2 = c * U[dof[3]] + s * U[dof[4]], v2 = -s * U[dof[3]] + c * U[dof[4]], r2 = U[dof[5]];
    var a1 = L * r1, a2 = L * r2, dv = v1 - v2;
    var ax = L * (u1 * u1 + u2 * u2) / 2;      // along the member the values at the nodes are the good ones, so they are summed as they stand; the straight line between them would lose (kh)²/6
    var bd = L / 420 * (156 * (v1 * v1 + v2 * v2) + 108 * v1 * v2 + 4 * (a1 * a1 + a2 * a2) - 6 * a1 * a2 + 44 * (v1 * a1 - v2 * a2) + 26 * (v2 * a1 - v1 * a2));
    var th = (36 * dv * dv + 6 * dv * (a1 + a2) + 4 * (a1 * a1 + a2 * a2) - 2 * a1 * a2) / (30 * L);
    return [ax + bd, th];
  }

  return {
    dist: dist, pathLen: pathLen, resample: resample, rdp: rdp, fitLine: fitLine, fitCircle: fitCircle, circlePts: circlePts,
    arcThrough: arcThrough, recognize: recognize, junctions: junctions, buildMesh: buildMesh, primCum: primCum, primPos: primPos, inSpan: inSpan, elemK: elemK, elemM: elemM, meshSize: meshSize, solve: solve, timeRun: timeRun, beamStress: beamStress, modes: modes, signedArea: signedArea, MODE_DIV: MODE_DIV
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEM;
