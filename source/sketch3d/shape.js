/* FEM Sketch, Draw in 3D: what a finger sketch means. No DOM, so it runs in Node for the tests as well.
   clean(points) turns one stroke into straight lines and arcs of circles. guess(pieces) reads the cleaned drawing
   as a box, a sphere or an ellipsoid and gives its proportions. Points are [x, y] in screen pixels, y down. */
var FEMShape = (function () {
  'use strict';
  var PI = Math.PI, abs = Math.abs, hypot = Math.hypot;
  var CORNER = 0.5;         // a turn of more than about 30 degrees within a short stretch is a corner
  var SAME = 0.3;           // two straight pieces within about 17 degrees of each other are one line
  var SMOOTH = 0.45;        // two arcs that meet within about 25 degrees of each other are one arc
  var STRAIGHT = 0.06;      // a piece that stays within 6 % of its length from its chord is a straight line
  var JITTER = 5;           // pixels a finger wobbles without meaning it
  var ROUND = 0.8;          // a closed curve whose short width is at least 0.8 of its long one is a circle
  var FULL = 0.87;          // a closed stroke this wide near its ends, against its middle, is a rectangle
  var jit = JITTER;         // the wobble allowed in the stroke being cleaned: less for a small closed shape

  function dist(a, b) { return hypot(a[0] - b[0], a[1] - b[1]); }
  function wrap(a) { while (a > PI) a -= 2 * PI; while (a <= -PI) a += 2 * PI; return a; }
  function len(p) { var s = 0; for (var i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; }
  function box(p) {
    var lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    p.forEach(function (q) { for (var k = 0; k < 2; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; } });
    return { lo: lo, hi: hi, w: hi[0] - lo[0], h: hi[1] - lo[1], d: hypot(hi[0] - lo[0], hi[1] - lo[1]) };
  }
  /* n points at even steps along the path */
  function resample(p, n) {
    var L = len(p), out = [p[0].slice()], step = L / (n - 1), need = step, i = 1, a = p[0];
    while (i < p.length && out.length < n - 1) {
      var b = p[i], d = dist(a, b);
      if (d >= need && d > 0) { var t = need / d; a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; out.push(a); need = step; }
      else { need -= d; a = b; i++; }
    }
    out.push(p[p.length - 1].slice());
    return out;
  }
  function tidy(p) {
    var out = [];
    (p || []).forEach(function (q) { if (q && isFinite(q[0]) && isFinite(q[1]) && (!out.length || dist(out[out.length - 1], q) > 0.5)) out.push([+q[0], +q[1]]); });
    return out;
  }

  /* ---------- corners ---------- */
  /* each point averaged with its neighbours, so that a wobble of the finger is not read as a corner */
  function smooth(q, closed) {
    var n = q.length, out = [], w = 2;
    for (var i = 0; i < n; i++) {
      if (!closed && (i < w || i >= n - w)) { out.push(q[i]); continue; }
      var x = 0, y = 0; for (var j = -w; j <= w; j++) { var p = q[(((i + j) % n) + n) % n]; x += p[0]; y += p[1]; }
      out.push([x / (2 * w + 1), y / (2 * w + 1)]);
    }
    return out;
  }
  /* indexes of the points where the stroke turns sharply; on a closed stroke the points are taken round and round */
  function corners(raw, closed, step) {
    var q = smooth(raw, closed), n = q.length, k = Math.max(2, Math.round(0.035 * n), Math.ceil(14 / step)), turn = new Float64Array(n), i, list = [];
    k = Math.min(k, Math.max(2, Math.floor(n / 6)));
    // a small circle turns this much over the same stretch with no corner in it, so a corner has to turn clearly more
    var lim = closed ? Math.max(CORNER, 1.4 * 2 * PI * k / n) : CORNER;
    function at(j) { return closed ? q[((j % n) + n) % n] : q[j]; }
    for (i = closed ? 0 : k; i < (closed ? n : n - k); i++) {
      var a = at(i - k), b = at(i), c = at(i + k);
      turn[i] = abs(wrap(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])));
      if (turn[i] > lim) list.push(i);
    }
    list.sort(function (x, y) { return turn[y] - turn[x]; });
    var keep = [];
    list.forEach(function (j) {
      for (var m = 0; m < keep.length; m++) { var d = abs(keep[m] - j); if (closed) d = Math.min(d, n - d); if (d < 2 * k) return; }
      keep.push(j);
    });
    keep.top = keep.length ? turn[keep[0]] : 0;   // the sharpest turn found
    return keep.sort(function (x, y) { return x - y; });
  }

  /* ---------- one piece between two corners: a line or an arc ---------- */
  function circle3(a, b, c) {
    var d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (abs(d) < 1e-9) return null;
    var a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
    var x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
    return { c: [x, y], r: hypot(a[0] - x, a[1] - y) };
  }
  function line(a, b) { return { k: 'line', a: a.slice(), b: b.slice() }; }
  /* the arc from a to b that passes through m */
  function arc(a, b, m) {
    var o = circle3(a, m, b); if (!o) return line(a, b);
    var a0 = Math.atan2(a[1] - o.c[1], a[0] - o.c[0]), am = wrap(Math.atan2(m[1] - o.c[1], m[0] - o.c[0]) - a0), da = wrap(Math.atan2(b[1] - o.c[1], b[0] - o.c[0]) - a0);
    if (am > 0 && da <= 0) da += 2 * PI; else if (am < 0 && da >= 0) da -= 2 * PI;
    return { k: 'arc', a: a.slice(), b: b.slice(), c: o.c, r: o.r, a0: a0, da: da };
  }
  function piece(p) {
    var a = p[0], b = p[p.length - 1], L = len(p), c = dist(a, b), dev = 0, i;
    if (c < 1e-6) return null;
    for (i = 1; i < p.length - 1; i++) dev = Math.max(dev, abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / c);
    if (dev <= Math.max(STRAIGHT * L, jit)) return line(a, b);
    // the middle of the piece, measured along it, averaged with its neighbours so that one wobble does not set the arc
    var half = L / 2, s = 0, m = p[Math.floor(p.length / 2)];
    for (i = 1; i < p.length; i++) { var d = dist(p[i - 1], p[i]); if (s + d >= half) { var t = d > 0 ? (half - s) / d : 0; m = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]; break; } s += d; }
    return arc(a, b, m);
  }
  /* where two straight lines cross, if that is close to the corner the finger made */
  function meet(l1, l2, near, tol) {
    var d1 = [l1.b[0] - l1.a[0], l1.b[1] - l1.a[1]], d2 = [l2.b[0] - l2.a[0], l2.b[1] - l2.a[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
    if (abs(den) < 1e-9) return near;
    var t = ((l2.a[0] - l1.a[0]) * d2[1] - (l2.a[1] - l1.a[1]) * d2[0]) / den, x = [l1.a[0] + d1[0] * t, l1.a[1] + d1[1] * t];
    return dist(x, near) <= tol ? x : near;
  }
  /* the straight line that fits the points best, cut where the first and the last point fall on it */
  function fitLine(p) {
    var n = p.length, cx = 0, cy = 0, sxx = 0, syy = 0, sxy = 0, i;
    for (i = 0; i < n; i++) { cx += p[i][0]; cy += p[i][1]; } cx /= n; cy /= n;
    for (i = 0; i < n; i++) { var x = p[i][0] - cx, y = p[i][1] - cy; sxx += x * x; syy += y * y; sxy += x * y; }
    var th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = [Math.cos(th), Math.sin(th)];
    function on(q) { var t = (q[0] - cx) * u[0] + (q[1] - cy) * u[1]; return [cx + u[0] * t, cy + u[1] * t]; }
    return line(on(p[0]), on(p[n - 1]));
  }

  /* ---------- a closed curve with no corners: a circle, or an oval made of four arcs ---------- */
  function axes(p) {
    var n = p.length, cx = 0, cy = 0, sxx = 0, syy = 0, sxy = 0, i;
    for (i = 0; i < n; i++) { cx += p[i][0]; cy += p[i][1]; } cx /= n; cy /= n;
    for (i = 0; i < n; i++) { var x = p[i][0] - cx, y = p[i][1] - cy; sxx += x * x; syy += y * y; sxy += x * y; }
    var th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = [Math.cos(th), Math.sin(th)], v = [-u[1], u[0]], lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (i = 0; i < n; i++) { var s = (p[i][0] - cx) * u[0] + (p[i][1] - cy) * u[1], t = (p[i][0] - cx) * v[0] + (p[i][1] - cy) * v[1]; lo[0] = Math.min(lo[0], s); hi[0] = Math.max(hi[0], s); lo[1] = Math.min(lo[1], t); hi[1] = Math.max(hi[1], t); }
    var ms = (lo[0] + hi[0]) / 2, mt = (lo[1] + hi[1]) / 2, c = [cx + u[0] * ms + v[0] * mt, cy + u[1] * ms + v[1] * mt], ra = (hi[0] - lo[0]) / 2, rb = (hi[1] - lo[1]) / 2;
    if (rb > ra) { var w = ra; ra = rb; rb = w; th += PI / 2; }
    return { c: c, ra: ra, rb: rb, ang: wrap(th) };
  }
  /* The four arcs of an oval with half-axes ra >= rb: a small arc at each end and a large one along each side, meeting without a kink. */
  function oval(c, ra, rb, ang) {
    var r1 = rb * rb / ra, r2 = ra * (ra + rb) / (2 * rb), phi = Math.atan2(r2 - rb, ra - r1), cs = Math.cos(ang), sn = Math.sin(ang);
    function w(x, y) { return [c[0] + x * cs - y * sn, c[1] + x * sn + y * cs]; }
    var arcs = [
      { c: w(ra - r1, 0), r: r1, a0: ang - phi, da: 2 * phi },
      { c: w(0, rb - r2), r: r2, a0: ang + phi, da: PI - 2 * phi },
      { c: w(r1 - ra, 0), r: r1, a0: ang + PI - phi, da: 2 * phi },
      { c: w(0, r2 - rb), r: r2, a0: ang + PI + phi, da: PI - 2 * phi }];
    return { k: 'oval', c: c.slice(), ra: ra, rb: rb, ang: ang, arcs: arcs };
  }
  function round(p) {
    var o = axes(p);
    if (o.rb >= ROUND * o.ra) { var r = 0; p.forEach(function (q) { r += dist(q, o.c); }); return { k: 'circle', c: o.c, r: r / p.length }; }
    return oval(o.c, o.ra, o.rb, o.ang);
  }

  /* A closed stroke that stays as wide towards its ends as it is in the middle is a rectangle, even when its corners were
     drawn too round or too close together to be found one by one. An oval narrows to about 0.7 there. Returns the four sides, or null. */
  function rect(p) {
    var o = axes(p), u = [Math.cos(o.ang), Math.sin(o.ang)], mid = 0, nm = 0, end = 0, ne = 0;
    if (!(o.rb > 0)) return null;
    p.forEach(function (q) {
      var x = q[0] - o.c[0], y = q[1] - o.c[1], s = abs(x * u[0] + y * u[1]) / o.ra, t = abs(y * u[0] - x * u[1]);
      if (s < 0.3) { mid += t; nm++; } else if (s >= 0.5 && s < 0.85) { end += t; ne++; }
    });
    if (nm < 2 || ne < 2 || !(mid > 0) || end / ne < FULL * mid / nm) return null;
    var hb = (mid + end) / (nm + ne), U = [u[0] * o.ra, u[1] * o.ra], V = [-u[1] * hb, u[0] * hb];
    var c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (g) { return [o.c[0] + g[0] * U[0] + g[1] * V[0], o.c[1] + g[0] * U[1] + g[1] * V[1]]; });
    return c.map(function (q, j) { return line(q, c[(j + 1) % 4]); });
  }

  /* ---------- one stroke ---------- */
  /* Where a stroke that comes back on itself closes: its end may stop short of the start or run past it. */
  function closing(q, D) {
    var n = q.length, m = Math.max(2, Math.round(0.2 * n)), best = Infinity, bi = 0, bj = n - 1, i, j;
    for (i = 0; i < m; i++) for (j = n - m; j < n; j++) { var d = dist(q[i], q[j]); if (d < best) { best = d; bi = i; bj = j; } }
    if (best > 0.18 * D) return null;
    var loop = q.slice(bi, bj + 1);
    return len(loop) >= 1.9 * box(loop).d ? loop : null;
  }
  function clean(points) {
    var p = tidy(points); if (p.length < 2) return [];
    var L = len(p); if (L < 12) return [];
    var q = resample(p, Math.max(24, Math.min(200, Math.round(L / 3)))), D = box(q).d, loop = closing(q, D), cs, parts = [], i;
    jit = JITTER;
    if (loop) {
      L = len(loop); q = resample(loop, Math.max(24, Math.min(200, Math.round(L / 3)))); q.pop();   // the last point is the first one again
      jit = Math.min(JITTER, Math.max(2.5, 0.05 * box(q).d));
      var made = ring(q, L, D), sides = made.length >= 4 && made.every(function (m) { return m.k === 'line'; });
      return (!sides && rect(q)) || made;
    }
    cs = corners(q, false, L / q.length); cs.unshift(0); cs.push(q.length - 1);
    for (i = 0; i + 1 < cs.length; i++) parts.push(q.slice(cs[i], cs[i + 1] + 1));
    // a short hook where the finger landed or lifted is not part of the drawing
    var hook = Math.max(10, 0.08 * L);
    while (parts.length > 1 && len(parts[0]) < hook) parts.shift();
    while (parts.length > 1 && len(parts[parts.length - 1]) < hook) parts.pop();
    return join(settle(parts, false), false, D);
  }
  /* the pieces of a stroke that closes on itself */
  function ring(q, L, D) {
    var n = q.length, cs = corners(q, true, L / n), parts = [], i;
    // no corner, or many gentle ones all round as a quick circle of few points has
    if (cs.length < 2 || (cs.length >= 7 && cs.top < 1)) return [round(q)];
    for (i = 0; i < cs.length; i++) { var a = cs[i], b = cs[(i + 1) % cs.length], seg = []; for (var j = a; ; j = (j + 1) % n) { seg.push(q[j]); if (j === b && seg.length > 1) break; } parts.push(seg); }
    parts = settle(parts, true);
    // no real corners: the join of the two ends, or the tight end of an oval, often looks like one
    if (parts.length < 3 && !parts.some(function (s) { var m = fit(s); return m && m.k === 'line'; })) return [round(q)];
    return join(parts, true, D);
  }
  function fit(s) { var m = piece(s); return m && m.k === 'line' && s.length > 3 ? fitLine(s) : m; }
  /* the way a piece is heading where it starts (end 0) or where it stops (end 1) */
  function heading(m, end) {
    if (m.k === 'line') return Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]);
    var t = m.a0 + (end ? m.da : 0), sg = m.da >= 0 ? 1 : -1;
    return Math.atan2(sg * Math.cos(t), -sg * Math.sin(t));
  }
  /* Two neighbours that carry straight on into each other were split by a wobble, not by a corner: make them one piece again. */
  function settle(parts, closed) {
    for (;;) {
      var made = parts.map(fit), n = parts.length, hit = -1, i;
      if (n < 2) return parts;
      for (i = 0; i < (closed ? n : n - 1) && hit < 0; i++) {
        var m1 = made[i], m2 = made[(i + 1) % n]; if (!m1 || !m2 || m1.k !== m2.k) continue;
        var turn = abs(wrap(heading(m2, 0) - heading(m1, 1)));
        if (m1.k === 'line' ? turn < SAME : turn < SMOOTH && m1.da * m2.da > 0) hit = i;
      }
      if (hit < 0) return parts;
      var j = (hit + 1) % n, both = parts[hit].concat(parts[j].slice(1));
      if (j === 0) parts = [both].concat(parts.slice(1, n - 1)); else parts.splice(hit, 2, both);
    }
  }
  /* the pieces of one stroke, with neighbouring straight lines brought to a shared corner */
  function join(parts, closed, D) {
    var made = parts.map(fit), n = made.length, i, out = [];
    for (i = 0; i < (closed ? n : n - 1); i++) {
      var m1 = made[i], m2 = made[(i + 1) % n]; if (!m1 || !m2) continue;
      var c = parts[i][parts[i].length - 1], x = m1.k === 'line' && m2.k === 'line' ? meet(m1, m2, c, 0.15 * D) : c;
      made[i] = move(m1, parts[i], null, x); made[(i + 1) % n] = move(m2, parts[(i + 1) % n], x, null);
    }
    made.forEach(function (m) { if (m && (m.k !== 'line' || dist(m.a, m.b) > 1)) out.push(m); });
    return out;
  }
  function move(m, pts, a, b) {
    var na = a || m.a, nb = b || m.b;
    if (m.k === 'line') return line(na, nb);
    return arc(na, nb, mid(pts));
  }
  function mid(p) {
    var half = len(p) / 2, s = 0;
    for (var i = 1; i < p.length; i++) { var d = dist(p[i - 1], p[i]); if (s + d >= half) { var t = d > 0 ? (half - s) / d : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]; } s += d; }
    return p[Math.floor(p.length / 2)];
  }

  /* ---------- drawing and measuring a piece ---------- */
  function arcPts(o, out) {
    var n = Math.max(2, Math.ceil(abs(o.da) / 0.12));
    for (var i = 0; i <= n; i++) { var t = o.a0 + o.da * i / n; out.push([o.c[0] + o.r * Math.cos(t), o.c[1] + o.r * Math.sin(t)]); }
    return out;
  }
  /* the points to draw a piece through */
  function path(m) {
    if (m.k === 'line') return [m.a, m.b];
    if (m.k === 'arc') return arcPts(m, []);
    if (m.k === 'circle') return arcPts({ c: m.c, r: m.r, a0: 0, da: 2 * PI }, []);
    var out = []; m.arcs.forEach(function (o) { arcPts(o, out); }); return out;
  }
  function size(m) { return m.k === 'line' ? dist(m.a, m.b) : m.k === 'arc' ? abs(m.da) * m.r : m.k === 'circle' ? 2 * PI * m.r : len(path(m)); }

  /* ---------- the whole drawing ---------- */
  function hull(p) {
    var q = p.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), lo = [], up = [], i;
    function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    for (i = 0; i < q.length; i++) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q[i]) <= 0) lo.pop(); lo.push(q[i]); }
    for (i = q.length - 1; i >= 0; i--) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q[i]) <= 0) up.pop(); up.push(q[i]); }
    lo.pop(); up.pop(); return lo.concat(up);
  }
  /* the ellipse that has the same middle and the same spread as the area inside a closed outline */
  function spread(h) {
    var A = 0, cx = 0, cy = 0, ixx = 0, iyy = 0, ixy = 0, n = h.length, i;
    for (i = 0; i < n; i++) {
      var a = h[i], b = h[(i + 1) % n], c = a[0] * b[1] - b[0] * a[1];
      A += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c;
      iyy += (a[0] * a[0] + a[0] * b[0] + b[0] * b[0]) * c; ixx += (a[1] * a[1] + a[1] * b[1] + b[1] * b[1]) * c;
      ixy += (a[0] * b[1] + 2 * a[0] * a[1] + 2 * b[0] * b[1] + b[0] * a[1]) * c;
    }
    A /= 2; if (abs(A) < 1e-9) return null;
    cx /= 6 * A; cy /= 6 * A;
    var vx = iyy / (12 * A) - cx * cx, vy = ixx / (12 * A) - cy * cy, vxy = ixy / (24 * A) - cx * cy, th = 0.5 * Math.atan2(2 * vxy, vx - vy);
    var u = [Math.cos(th), Math.sin(th)], lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    h.forEach(function (q) { var s = (q[0] - cx) * u[0] + (q[1] - cy) * u[1], t = -(q[0] - cx) * u[1] + (q[1] - cy) * u[0]; lo[0] = Math.min(lo[0], s); hi[0] = Math.max(hi[0], s); lo[1] = Math.min(lo[1], t); hi[1] = Math.max(hi[1], t); });
    var ra = (hi[0] - lo[0]) / 2, rb = (hi[1] - lo[1]) / 2, ms = (lo[0] + hi[0]) / 2, mt = (lo[1] + hi[1]) / 2, c = [cx + u[0] * ms - u[1] * mt, cy + u[1] * ms + u[0] * mt];
    if (rb > ra) { var w = ra; ra = rb; rb = w; th += PI / 2; u = [Math.cos(th), Math.sin(th)]; }
    var dev = 0;
    if (ra > 0 && rb > 0) h.forEach(function (q) { var s = ((q[0] - c[0]) * u[0] + (q[1] - c[1]) * u[1]) / ra, t = (-(q[0] - c[0]) * u[1] + (q[1] - c[1]) * u[0]) / rb; dev = Math.max(dev, abs(hypot(s, t) - 1)); });
    return { c: c, ra: ra, rb: rb, ang: wrap(th), dev: dev };
  }
  /* the straight lines sorted into the directions they run in; a direction and its opposite are the same */
  function directions(lines, total) {
    var groups = [];
    lines.slice().sort(function (a, b) { return b.L - a.L; }).forEach(function (l) {
      var best = null, bd = 0.32;   // about 18 degrees
      groups.forEach(function (g) { var d = abs(wrap(2 * (l.t - g.t))) / 2; if (d < bd) { bd = d; best = g; } });
      if (!best) { groups.push({ t: l.t, L: l.L, list: [l.L], sx: Math.cos(2 * l.t) * l.L, sy: Math.sin(2 * l.t) * l.L }); return; }
      best.list.push(l.L); best.L += l.L; best.sx += Math.cos(2 * l.t) * l.L; best.sy += Math.sin(2 * l.t) * l.L; best.t = Math.atan2(best.sy, best.sx) / 2;
    });
    return groups.filter(function (g) { return g.L >= 0.12 * total; }).sort(function (a, b) { return b.L - a.L; });
  }
  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
  function steep(t) { return abs(Math.sin(t)); }   // 1 for a line straight up the screen, 0 for one straight across

  /* What the drawing looks like. Returns null for an empty drawing, else
     { k: 'box' | 'sphere' | 'ellipsoid', sure, view: 'flat' | '3d' | '', dims: { box, sphere, ellipsoid } } where each dims entry is
     { x, y, z } in pixels: x across the picture, z up it, y into it. The other two shapes are filled in too, for a change of mind. */
  function guess(pieces) {
    var pts = [], lines = [], Ls = 0, Lc = 0;
    (pieces || []).forEach(function (m) {
      path(m).forEach(function (q) { pts.push(q); });
      if (m.k === 'line') { var L = dist(m.a, m.b); Ls += L; lines.push({ L: L, t: Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]) }); } else Lc += size(m);
    });
    if (pts.length < 2 || Ls + Lc < 12) return null;
    var bb = box(pts), h = hull(pts), e = h.length >= 3 ? spread(h) : null, share = Ls / (Ls + Lc);
    var w = Math.max(bb.w, 1), ht = Math.max(bb.h, 1);
    if (!e) e = { ra: Math.max(w, ht) / 2, rb: Math.max(1, Math.min(w, ht) / 2), ang: w >= ht ? 0 : PI / 2, dev: 1 };
    e.rb = Math.max(e.rb, 1);
    var flatish = abs(Math.cos(e.ang)) >= abs(Math.sin(e.ang)), d = e.ra + e.rb;
    var dims = { box: { x: w, y: Math.min(w, ht), z: ht }, sphere: { x: d, y: d, z: d },
      ellipsoid: flatish ? { x: 2 * e.ra, y: 2 * e.rb, z: 2 * e.rb } : { x: 2 * e.rb, y: 2 * e.rb, z: 2 * e.ra } };
    var out = { k: 'box', sure: false, view: '', dims: dims, share: share };
    if (share < 0.5) {
      out.k = e.rb >= ROUND * e.ra ? 'sphere' : 'ellipsoid';
      out.sure = share < 0.3 && e.dev < 0.2;
      return out;
    }
    var g = directions(lines, Ls);
    if (g.length >= 3) {
      g = g.slice(0, 3).sort(function (a, b) { return steep(b.t) - steep(a.t); });   // the steepest group is the height
      var up = g[0], across = steep(g[1].t) <= steep(g[2].t) ? g[1] : g[2], deep = across === g[1] ? g[2] : g[1];
      dims.box = { x: median(across.list), y: median(deep.list), z: median(up.list) };
      // a box seen from a corner shows every direction at least twice; a triangle or a slanted side does not
      out.view = '3d'; out.sure = share > 0.6 && g.every(function (x) { return x.list.length >= 2; });
    } else if (g.length === 2) {
      var a = steep(g[0].t) <= steep(g[1].t) ? g[0] : g[1], b = a === g[0] ? g[1] : g[0];
      // each side is measured square to the other pair of sides, so a slanted side does not add to it
      var sn = Math.max(0.3, abs(Math.sin(a.t - b.t))), ex = extent(pts, b.t + PI / 2) / sn, ez = extent(pts, a.t + PI / 2) / sn;
      dims.box = { x: ex, y: Math.min(ex, ez), z: ez };
      out.view = 'flat'; out.sure = share > 0.6;
    }
    return out;
  }
  function extent(pts, t) { var u = [Math.cos(t), Math.sin(t)], lo = Infinity, hi = -Infinity; pts.forEach(function (q) { var s = q[0] * u[0] + q[1] * u[1]; if (s < lo) lo = s; if (s > hi) hi = s; }); return Math.max(1, hi - lo); }

  /* Pixel proportions to sizes in metres: the longest side becomes `longest`, the others keep their ratio but no side is
     thinner than a fifth of the longest for a round shape or a twentieth for a box, so the mesh stays sound. */
  function sizes(k, d, longest) {
    var m = Math.max(d.x, d.y, d.z), s = (longest || 1) / m, least = (k === 'box' ? 0.05 : 0.2) * (longest || 1);
    function r(v) { return +Math.max(least, v * s).toPrecision(2); }
    if (k === 'sphere') return { k: k, x: r(m), y: r(m), z: r(m) };
    return { k: k, x: r(d.x), y: r(d.y), z: r(d.z) };
  }

  return { clean: clean, guess: guess, path: path, sizes: sizes, size: size, oval: oval, hull: hull };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMShape;
