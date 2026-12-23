/* FEM Sketch model from an outline: a flat outline with its holes gets a depth and becomes a closed solid, and its sizes can be changed.
   Pure functions, no DOM and no page state. Lengths in metres, x to the right, y up, the lower left corner of the outline at (0, 0).

   A part is data only, so it can be saved as it is:
     { v: 1, kind: 'extrude', unit: 'm', o: { pts, sweep }, holes: [{ pts, sweep }, ...], depth }
   o and every hole are outlines as outline.js has them: side k runs from pts[k] to pts[k + 1], the last one back to pts[0]; sweep[k] is 0
   for a straight side, else the angle an arc turns through, anticlockwise when positive. The outline runs anticlockwise, a hole clockwise.
   depth is null until it is typed: a photo cannot show it. kind leaves room for other ways to make a solid, such as an outline spun round an axis.

   fromPhoto(o, holes, k)      the part of an outline in picture points, k metres to a point.
   sizes(part)                 what can be changed: [{ key, name, of, v }, ...], see there.
   change(part, key, v, keep)  { part } with that size set to v, or { why } in plain words, with most, the largest size there is room for, where that is known. keep: the whole outline is scaled.
   check(part)                 '' when the part is sound, else what is wrong.
   surface(part, perTurn)      the closed surface as triangles { X, tri, face, faces }: what a mesher takes, wherever a model comes from.
   measure(surface)            { volume, area, closed } of any such surface.
   volume(part), area(part), box(o)   exact, with true arcs.
   lean(o)                     how far an outline leans, for a photo that was not held level. */
var FEMSolid = (function () {
  'use strict';
  var P = typeof FEMPhoto !== 'undefined' ? FEMPhoto : require('./outline.js');
  var PI = Math.PI, hyp = Math.hypot, abs = Math.abs;
  var LO = 1e-4, HI = 1e4;   // the smallest and the largest size taken, in m
  var TURN = 72;             // the points on a full turn of an arc: the check looks at the same points as the surface has

  /* ---------- outlines ---------- */
  function copy(o) { return { pts: o.pts.map(function (p) { return [p[0], p[1]]; }), sweep: o.sweep.slice() }; }
  function next(o, k) { return o.pts[(k + 1) % o.pts.length]; }
  function chord(o, k) { var a = o.pts[k], b = next(o, k); return hyp(b[0] - a[0], b[1] - a[1]); }
  function radius(o, k) { var s = abs(Math.sin(o.sweep[k] / 2)); return s > 0 ? chord(o, k) / (2 * s) : Infinity; }
  /* one full circle: two half turns */
  function ring(o) { return o.pts.length === 2 && abs(abs(o.sweep[0]) - PI) < 1e-6 && abs(o.sweep[0] - o.sweep[1]) < 1e-6; }
  /* the area inside, plus when the outline runs anticlockwise */
  function signed(o) {
    var s = 0, k;
    for (k = 0; k < o.pts.length; k++) {
      var a = o.pts[k], b = next(o, k), w = o.sweep[k]; s += (a[0] * b[1] - b[0] * a[1]) / 2;
      if (w) { var r = radius(o, k); s += r * r / 2 * (w - Math.sin(w)); }   // the piece between the chord and the arc
    }
    return s;
  }
  function turned(o) {   // the same outline the other way round
    var n = o.pts.length, q = { pts: [], sweep: [] }, k;
    for (k = 0; k < n; k++) { q.pts.push(o.pts[(n - k) % n].slice()); q.sweep.push(-o.sweep[n - 1 - k] || 0); }
    return q;
  }
  function wound(o, way) { return signed(o) * way < 0 ? turned(o) : copy(o); }
  /* how far side k reaches along the direction u: [from, to], with the bulge of an arc */
  function reach(o, k, u) {
    var a = o.pts[k], b = next(o, k), sa = a[0] * u[0] + a[1] * u[1], sb = b[0] * u[0] + b[1] * u[1], lo = Math.min(sa, sb), hi = Math.max(sa, sb), w = o.sweep[k], arc = w ? P.arcOf(a, b, w) : null;
    if (!arc) return [lo, hi];
    var up = Math.atan2(u[1], u[0]), c = arc.c[0] * u[0] + arc.c[1] * u[1], i;
    for (i = 0; i < 2; i++) {   // the points of the circle furthest along u and against it, where the arc passes them
      var t = (up + i * PI - arc.a0) * (w > 0 ? 1 : -1); t -= 2 * PI * Math.floor(t / (2 * PI));
      if (t <= abs(w)) { var s = c + (i ? -arc.r : arc.r); if (s < lo) lo = s; if (s > hi) hi = s; }
    }
    return [lo, hi];
  }
  function span(o, u) { var lo = Infinity, hi = -Infinity, k; for (k = 0; k < o.pts.length; k++) { var r = reach(o, k, u); if (r[0] < lo) lo = r[0]; if (r[1] > hi) hi = r[1]; } return [lo, hi]; }
  function box(o) { var x = span(o, [1, 0]), y = span(o, [0, 1]); return { x0: x[0], x1: x[1], y0: y[0], y1: y[1], w: x[1] - x[0], h: y[1] - y[0] }; }
  function move(o, dx, dy) { return { pts: o.pts.map(function (p) { return [p[0] + dx, p[1] + dy]; }), sweep: o.sweep.slice() }; }
  function scaled(o, k) { return { pts: o.pts.map(function (p) { return [p[0] * k, p[1] * k]; }), sweep: o.sweep.slice() }; }
  function middle(o) { var b = box(o); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; }

  /* How far the outline leans, as an angle between -45 and 45 degrees: the way of most of its straight sides, seen from level or plumb. Sides within
     3 degrees of each other count as one way, so that a slanted side does not pull the others along. 0 where it is not plain: where no way has most
     of the length, where other sides are there but none stands square to that way, or beyond 15 degrees. */
  function lean(o) {
    var S = [], all = 0, best = null, k, q = PI / 2;
    for (k = 0; k < o.pts.length; k++) if (!o.sweep[k]) { var a = o.pts[k], b = next(o, k), t = Math.atan2(b[1] - a[1], b[0] - a[0]), l = chord(o, k); S.push({ t: t - q * Math.round(t / q), up: Math.round(t / q) & 1, l: l }); all += l; }
    S.forEach(function (s) {
      var sum = 0, off = 0, two = [0, 0]; S.forEach(function (r) { var d = r.t - s.t; d -= q * Math.round(d / q); if (abs(d) < 0.053) { sum += r.l; off += r.l * d; two[r.up] += r.l; } });
      var w = { t: s.t + off / sum, l: sum, sure: Math.min(two[0], two[1]) > 0.05 * all || sum > 0.98 * all }; if (!best || w.l > best.l * 1.001) best = w;
    });
    return best && best.l > 0.5 * all && best.sure && abs(best.t) < 0.262 ? best.t : 0;
  }

  /* ---------- a part ---------- */
  function same(p) { return { v: 1, kind: p.kind, unit: 'm', o: copy(p.o), holes: p.holes.map(copy), depth: p.depth }; }
  /* the lower left corner of the outline goes to (0, 0), and the holes with it */
  function home(p) { var b = box(p.o), tiny = 1e-12 * (b.w + b.h); if (abs(b.x0) < tiny && abs(b.y0) < tiny) return p; p.o = move(p.o, -b.x0, -b.y0); p.holes = p.holes.map(function (h) { return move(h, -b.x0, -b.y0); }); return p; }
  function fromPhoto(o, holes, k) {
    function up(q) { return { pts: q.pts.map(function (p) { return [p[0] * k, -p[1] * k]; }), sweep: q.sweep.map(function (s) { return -s || 0; }) }; }   // y runs down in a picture
    return home({ v: 1, kind: 'extrude', unit: 'm', o: wound(up(o), 1), holes: (holes || []).map(function (h) { return wound(up(h), -1); }), depth: null });
  }
  /* A part from what was saved, or null where it is not one. */
  function read(d) {
    function good(o) { return o && Array.isArray(o.pts) && Array.isArray(o.sweep) && o.pts.length >= 2 && o.pts.length <= 400 && o.pts.length === o.sweep.length && o.pts.every(function (p) { return Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]) && p[0] !== null && p[1] !== null; }) && o.sweep.every(function (s) { return typeof s === 'number' && abs(s) < 2 * PI; }); }
    try {
      if (!d || d.v !== 1 || d.kind !== 'extrude' || !good(d.o) || !Array.isArray(d.holes) || d.holes.length > 500 || !d.holes.every(good) || !(d.depth > 0)) return null;
      var p = home({ v: 1, kind: 'extrude', unit: 'm', o: wound(d.o, 1), holes: d.holes.map(function (h) { return wound(h, -1); }), depth: +d.depth });
      return check(p) ? null : p;
    } catch (e) { return null; }
  }

  /* ---------- the sizes ----------
     key: 'w' width, 'h' height, 'd' depth; 's3' the length of straight side 3 or the radius of round side 3 (counted from 0); 'c2' the diameter
     of round hole 2, 'a2' and 'b2' the width and height of a hole of another shape, 'x2' and 'y2' how far the middle of hole 2 lies from the
     left and from the bottom. of: 'all', 'side 3' or 'hole 2', the thing the size belongs to. v is null for a depth not typed yet. */
  function sizes(p) {
    var b = box(p.o), out = [{ key: 'w', name: 'Width', of: 'all', v: b.w }, { key: 'h', name: 'Height', of: 'all', v: b.h }, { key: 'd', name: 'Depth', of: 'all', v: p.depth }], k;
    for (k = 0; k < p.o.pts.length; k++) out.push({ key: 's' + k, name: p.o.sweep[k] ? 'Radius' : 'Length', of: 'side ' + k, v: p.o.sweep[k] ? radius(p.o, k) : chord(p.o, k) });
    p.holes.forEach(function (h, i) {
      var q = box(h), m = middle(h), of = 'hole ' + i;
      if (ring(h)) out.push({ key: 'c' + i, name: 'Diameter', of: of, v: q.w }); else out.push({ key: 'a' + i, name: 'Width', of: of, v: q.w }, { key: 'b' + i, name: 'Height', of: of, v: q.h });
      out.push({ key: 'x' + i, name: 'From the left', of: of, v: m[0] }, { key: 'y' + i, name: 'From the bottom', of: of, v: m[1] });
    });
    return out;
  }
  function sizeOf(p, key) { var s = sizes(p).filter(function (q) { return q.key === key; })[0]; return s ? s.v : NaN; }

  /* ---------- changing a size ----------
     The rule: what lies before the length that changes stays, what lies beyond it moves along, and between the two the straight parts take
     up the change. Round parts and holes keep their size: a stretch of the length that an arc or a hole reaches over is carried along as it is.
     Where round parts reach over all of it, as across the end of a slot, all of it grows evenly and every arc keeps the angle it turns
     through. Seen along the length this is a map that only ever goes forward, so straight sides cannot come to cross each other. */
  /* q = { o, holes } stretched by d along u between s0 and s1. Returns null where the round parts leave no room to shrink that much. free: only
     where there is a straight part to take the change. */
  function stretch(q, u, s0, s1, d, free) {
    var L = s1 - s0, solid = [], i, k;
    function covers(o) { var out = []; for (k = 0; k < o.pts.length; k++) if (o.sweep[k]) out.push(reach(o, k, u)); return out; }
    solid = covers(q.o);
    /* the open stretches between s0 and s1 that nothing in the list reaches over; a sliver, as a slightly crooked outline leaves, does not count */
    function open(list) {
      var S = list.map(function (r) { return [Math.max(s0, r[0]), Math.min(s1, r[1])]; }).filter(function (r) { return r[1] > r[0]; }).sort(function (a, b) { return a[0] - b[0]; }), at = s0, out = [];
      S.forEach(function (r) { if (r[0] - at > 0.025 * L) out.push([at, r[0]]); if (r[1] > at) at = r[1]; });
      if (s1 - at > 0.025 * L) out.push([at, s1]);
      return out;
    }
    function sum(G) { return G.reduce(function (t, g) { return t + g[1] - g[0]; }, 0); }
    var G = open(solid.concat(q.holes.map(function (h) { return span(h, u); }))), F = sum(G), least = 0.002 * L;
    if (!G.length || F + d < least) { G = open(solid); F = sum(G); }   // the holes cannot be kept clear: they move with what is round them
    if (!G.length) { if (free) return null; G = [[s0, s1]]; F = L; }
    if (F + d < least) return null;
    function f(s) { if (s <= s0) return 0; if (s >= s1) return d; var t = 0; for (i = 0; i < G.length; i++) t += Math.max(0, Math.min(s, G[i][1]) - G[i][0]); return d * t / F; }   // how far a point at s goes
    function go(p, m) { var t = f(m[0] * u[0] + m[1] * u[1]); return [p[0] + t * u[0], p[1] + t * u[1]]; }
    return { o: { pts: q.o.pts.map(function (p) { return go(p, p); }), sweep: q.o.sweep.slice() }, holes: q.holes.map(function (h) { var m = middle(h), n = go(m, m); return move(h, n[0] - m[0], n[1] - m[1]); }) };
  }
  /* the outline as wide (ax 0) or as high (ax 1) as v. Arcs may bulge past the corners that move, so it takes a few goes. */
  function extent(q, ax, v, free) {
    var u = ax ? [0, 1] : [1, 0], i;
    for (i = 0; i < 40; i++) { var s = span(q.o, u), d = v - (s[1] - s[0]); if (abs(d) <= 1e-12 * v) break; q = stretch(q, u, s[0], s[1], d, free); if (!q) return null; }
    return abs(span(q.o, u)[1] - span(q.o, u)[0] - v) < 1e-6 * v ? q : null;
  }
  function dir(a, b) { var l = hyp(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
  /* The rounding of a corner: an arc that runs on from one straight side into the next. Returns the corner it rounds off, the ways of the two
     sides, the angle between them and how much of each side is there to take, or null for any other arc. */
  function corner(o, k) {
    var n = o.pts.length, w = o.sweep[k]; if (n < 3 || !w || abs(w) > 0.95 * PI) return null;
    var i = (k + n - 1) % n, j = (k + 1) % n; if (o.sweep[i] || o.sweep[j]) return null;
    var a0 = o.pts[i], a = o.pts[k], b = o.pts[j], b1 = o.pts[(j + 1) % n], d1 = dir(a0, a), d2 = dir(b, b1), den = d1[0] * d2[1] - d1[1] * d2[0], phi = Math.atan2(den, d1[0] * d2[0] + d1[1] * d2[1]);
    if (abs(den) < 0.17 || phi * w < 0 || abs(phi - w) > 0.5) return null;
    var t = ((b[0] - a0[0]) * d2[1] - (b[1] - a0[1]) * d2[0]) / den, V = [a0[0] + t * d1[0], a0[1] + t * d1[1]];
    return { at: V, d1: d1, d2: d2, phi: phi, room: Math.min(t, (b1[0] - V[0]) * d2[0] + (b1[1] - V[1]) * d2[1]) };
  }

  function change(p, key, v, keep) {
    var kind = key.charAt(0), i = parseInt(key.slice(1), 10), q = same(p), was = sizeOf(p, key), r;
    if (!(v > 0) || !isFinite(v)) return { why: 'Type a size above zero.' };
    if (v < LO || v > HI) return { why: 'That size is outside what the app takes, 0.1 mm to 10 km.' };
    if (kind === 'd') { q.depth = v; return { part: q }; }
    if (was !== was) return { why: 'That size is not there any more.' };
    if (keep && kind !== 'x' && kind !== 'y') { q.o = scaled(q.o, v / was); q.holes = q.holes.map(function (h) { return scaled(h, v / was); }); return done(q, p); }
    if (ring(p.o) && (kind === 'w' || kind === 'h' || kind === 's')) {   // a disc has one size: its holes keep theirs and move along
      var by = v / was; q.o = scaled(p.o, by); q.holes = p.holes.map(function (g) { var c = middle(g); return move(g, c[0] * (by - 1), c[1] * (by - 1)); }); return done(q, p);
    }
    if (kind === 'w' || kind === 'h') {
      var ax = kind === 'w' ? 0 : 1, B = box(p.o), other = ax ? B.w : B.h;
      r = extent(q, ax, v); if (!r) return { why: tight(p, v > was) };
      /* a round end that grew has pushed the other size out: the straight parts give that back, where there are any */
      if (abs((ax ? box(r.o).w : box(r.o).h) - other) > 1e-9 * other) { var back = extent(r, 1 - ax, other, true), again = back && extent(back, ax, v); if (again && abs((ax ? box(again.o).w : box(again.o).h) - other) < 1e-6 * other) r = again; }
      q.o = r.o; q.holes = r.holes; return done(q, p);
    }
    if (kind === 's') {
      var a = p.o.pts[i], b = next(p.o, i), u, s0, L = chord(p.o, i), c = p.o.sweep[i] ? corner(p.o, i) : null;
      if (c) {
        var t = v * Math.tan(abs(c.phi) / 2), n = q.o.pts.length;
        if (t > c.room * (1 - 1e-3)) return { why: 'That radius does not fit between the two sides beside it.', most: c.room / Math.tan(abs(c.phi) / 2) * 0.998 };
        q.o.pts[i] = [c.at[0] - t * c.d1[0], c.at[1] - t * c.d1[1]]; q.o.pts[(i + 1) % n] = [c.at[0] + t * c.d2[0], c.at[1] + t * c.d2[1]]; q.o.sweep[i] = c.phi;
        return done(q, p);
      }
      u = dir(a, b); s0 = a[0] * u[0] + a[1] * u[1];
      r = stretch(q, u, s0, s0 + L, p.o.sweep[i] ? L * (v / was - 1) : v - L);   // the ends of an arc go apart in step with its radius
      if (!r) return { why: tight(p, v > was) };
      q.o = r.o; q.holes = r.holes; return done(q, p);
    }
    var h = q.holes[i], m = middle(h);
    if (kind === 'x') q.holes[i] = move(h, v - m[0], 0);
    else if (kind === 'y') q.holes[i] = move(h, 0, v - m[1]);
    else {
      if (kind === 'c') h = scaled(h, v / was); else { r = extent({ o: h, holes: [] }, kind === 'a' ? 0 : 1, v); if (!r) return { why: tight({ o: h }, v > was) }; h = r.o; }
      var m1 = middle(h); q.holes[i] = move(h, m[0] - m1[0], m[1] - m1[1]);   // a hole grows round its middle
    }
    return done(q, p);
  }
  function tight(p, up) { return up ? 'Only round parts make up this size, so there is no straight part to stretch. Tap a round side and change its radius, or turn on Keep proportions.' : p.o.sweep.some(function (s) { return s; }) ? 'The round parts leave no room for a size that small. Make their radius smaller first, or turn on Keep proportions.' : 'That size is too small for this outline.'; }
  function done(q, p) { var why = check(home(q)); return why ? { why: why } : { part: q }; }

  /* ---------- is it sound ---------- */
  function cross(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
  function off(p, a, b) { var x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0; return hyp(p[0] - a[0] - t * x, p[1] - a[1] - t * y); }
  function meet(a, b, c, d, e) {   // do the stretches a-b and c-d cross, or come closer than e
    if (Math.max(a[0], b[0]) + e < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) + e < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) + e < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) + e < Math.min(a[1], b[1])) return false;
    return (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) || Math.min(off(a, c, d), off(b, c, d), off(c, a, b), off(d, a, b)) < e;
  }
  function crosses(A, B, e) { for (var i = 0; i < A.length; i++) for (var j = 0; j < B.length; j++) if (meet(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length], e)) return true; return false; }
  function knotted(A, e) {
    var n = A.length, i, j;
    for (i = 0; i < n; i++) {
      var a = A[i], b = A[(i + 1) % n], c = A[(i + 2) % n], l1 = hyp(b[0] - a[0], b[1] - a[1]), l2 = hyp(c[0] - b[0], c[1] - b[1]);
      if (abs(cross(a, b, c)) <= 1e-7 * l1 * l2 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return true;   // it turns back on itself
      for (j = i + 2; j < n; j++) if ((j + 1) % n !== i && meet(a, b, A[j], A[(j + 1) % n], e)) return true;
    }
    return false;
  }
  function inside(A, x, y) {
    var c = false;
    for (var i = 0, j = A.length - 1; i < A.length; j = i++) if ((A[i][1] > y) !== (A[j][1] > y) && x < (A[j][0] - A[i][0]) * (y - A[i][1]) / (A[j][1] - A[i][1]) + A[i][0]) c = !c;
    return c;
  }
  function check(p) {
    var B = box(p.o), S, H, i, j, k, most = Math.max(B.w, B.h), e = 1e-6 * most;   // e: the thinnest wall, a millionth of the size
    if (!(B.w >= LO && B.h >= LO && B.w <= HI && B.h <= HI)) return 'The outline has no usable size.';
    for (k = 0; k < p.o.pts.length; k++) if (chord(p.o, k) < 1e-5 * most) return 'A side would shrink to nothing.';
    S = P.sample(p.o, TURN);
    if (knotted(S, e)) return 'The outline would cross itself.';
    H = p.holes.map(function (h) { return P.sample(h, TURN); });
    for (i = 0; i < H.length; i++) {
      if (knotted(H[i], e)) return 'Hole ' + (i + 1) + ' would cross itself.';
      if (!inside(S, H[i][0][0], H[i][0][1]) || crosses(S, H[i], e)) return 'Hole ' + (i + 1) + ' would run over the edge.';
      for (j = 0; j < i; j++) if (crosses(H[i], H[j], e) || inside(H[i], H[j][0][0], H[j][0][1]) || inside(H[j], H[i][0][0], H[i][0][1])) return 'Hole ' + (j + 1) + ' and hole ' + (i + 1) + ' would run into each other.';
    }
    return '';
  }

  /* ---------- the closed surface ---------- */
  /* Triangles that fill the space between the first ring and the others. All: one row of points, rings: for each ring the numbers of its points in
     it, the outer one anticlockwise and the holes clockwise. Every hole is first joined to the ring round it by a cut, then ears are taken off.
     Typed sizes put many points on one line, where rounding would decide what lies on which side. So the triangles are chosen on points moved by
     a billionth of the size, each its own way, among which no three lie on a line. The points of the surface stay where they are. */
  function fill(pts, rings) {
    var L = rings[0].slice(), i, far0 = pts.reduce(function (m, p) { return Math.max(m, abs(p[0]), abs(p[1])); }, 0), all = pts.map(function (p, n) { return [p[0] + 1e-9 * far0 * Math.sin(12.9898 * n + 1), p[1] + 1e-9 * far0 * Math.sin(78.233 * n + 2)]; });
    var H = rings.slice(1).map(function (r) { var b = 0; r.forEach(function (n, q) { if (all[n][0] > all[r[b]][0]) b = q; }); return { r: r, b: b, x: all[r[b]][0] }; }).sort(function (a, b) { return b.x - a.x; });
    H.forEach(function (h) {
      var m = all[h.r[h.b]], best = Infinity, at = -1, I = null, n = L.length;
      for (i = 0; i < n; i++) {   // straight on to the right from the hole's outermost point: the first side of the ring that is met
        var a = all[L[i]], b = all[L[(i + 1) % n]]; if (a[1] > m[1] || b[1] < m[1] || a[1] === b[1]) continue;   // the ring runs up there, with the inside on its left
        var x = a[0] + (b[0] - a[0]) * (m[1] - a[1]) / (b[1] - a[1]);
        if (x >= m[0] && x < best) { best = x; I = [x, m[1]]; at = a[1] === m[1] ? i : b[1] === m[1] ? (i + 1) % n : a[0] > b[0] ? i : (i + 1) % n; }
      }
      if (at < 0) throw new Error('a hole lies outside its outline');
      var V = all[L[at]], tan = Infinity, far = Infinity, pick = at;
      if (V[0] !== I[0] || V[1] !== I[1]) for (i = 0; i < n; i++) {   // a corner of the ring may stand in the way of that point: then the one nearest to the line is taken
        var c = all[L[i]]; if (i === at || (c[0] === V[0] && c[1] === V[1]) || c[0] < m[0]) continue;
        var s1 = cross(m, I, c), s2 = cross(I, V, c), s3 = cross(V, m, c); if (!((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0))) continue;
        if (cross(all[L[(i + n - 1) % n]], c, all[L[(i + 1) % n]]) > 0) continue;   // a corner that points inward only
        var g = abs(c[1] - m[1]) / (c[0] - m[0] || 1e-300), e = hyp(c[0] - m[0], c[1] - m[1]); if (g < tan || (g === tan && e < far)) { tan = g; far = e; pick = i; }
      }
      /* where the ring passes that point twice, along an earlier cut, the pass is taken that looks toward the hole */
      for (i = 0; i < n; i++) if (all[L[i]][0] === all[L[pick]][0] && all[L[i]][1] === all[L[pick]][1] && within(all[L[(i + n - 1) % n]], all[L[i]], all[L[(i + 1) % n]], m)) { pick = i; break; }
      var turn = h.r.slice(h.b).concat(h.r.slice(0, h.b + 1));
      L = L.slice(0, pick + 1).concat(turn, L.slice(pick));
    });
    function within(a, v, b, m) { return cross(a, v, b) > 0 ? cross(a, v, m) > 0 && cross(v, b, m) > 0 : cross(a, v, m) > 0 || cross(v, b, m) > 0; }
    /* Can the corner v between a and b be taken off? p and q: the corners before a and after b. Where the ring passes one place twice, along a cut,
       only the pass whose inside the new side runs through counts, which the last line sees to. */
    function ear(p, a, v, b, q) {
      var A = all[a], V = all[v], B = all[b], i; if (cross(A, V, B) <= 0) return false;
      for (i = 0; i < L.length; i++) {
        var c = all[L[i]]; if (L[i] === a || L[i] === v || L[i] === b) continue;
        if (cross(A, V, c) >= 0 && cross(V, B, c) >= 0 && cross(B, A, c) >= 0) return false;
      }
      return within(all[p], A, V, B) && within(V, B, all[q], A);
    }
    var out = [], idle = 0, j, k; i = 0;
    while (L.length > 3) {
      var n = L.length; i %= n; j = (i + n - 1) % n; k = (i + 1) % n;
      if (ear(L[(j + n - 1) % n], L[j], L[i], L[k], L[(k + 1) % n])) { out.push(L[j], L[i], L[k]); L.splice(i, 1); idle = 0; }   // on past the next corner, so that the triangles do not all meet in one
      else if (++idle > n) throw new Error('the outline cannot be filled');
      i++;
    }
    out.push(L[0], L[1], L[2]);
    return out;
  }
  /* x to the right, z up as the photo has it, y into the depth: the front face at y = 0, the back at y = depth. Triangles run anticlockwise seen
     from outside. face gives for each triangle its place in faces: { name, of } with of 'front', 'back', 'side 3' or 'hole 2'. */
  function surface(p, perTurn) {
    var N = perTurn || TURN, all = [], rings = [], owner = [], faces = [{ name: 'Front', of: 'front' }, { name: 'Back', of: 'back' }], tri = [], face = [], i;
    [p.o].concat(p.holes).forEach(function (o, ri) {
      var r = [], k;
      if (ri) faces.push({ name: 'Hole ' + ri, of: 'hole ' + (ri - 1) });
      for (k = 0; k < o.pts.length; k++) {
        if (!ri) faces.push({ name: 'Side ' + (k + 1), of: 'side ' + k });
        P.sample({ pts: [o.pts[k], next(o, k)], sweep: [o.sweep[k], 0] }, N).slice(0, -1).forEach(function (q) { r.push(all.length); all.push(q); owner.push(faces.length - 1); });
      }
      rings.push(r);
    });
    var n = all.length, X = new Float64Array(6 * n), T = fill(all, rings);
    for (i = 0; i < n; i++) { X[3 * i] = X[3 * (n + i)] = all[i][0]; X[3 * (n + i) + 1] = p.depth || 0; X[3 * i + 2] = X[3 * (n + i) + 2] = all[i][1]; }
    for (i = 0; i < T.length; i += 3) { tri.push(T[i], T[i + 1], T[i + 2]); face.push(0); }
    for (i = 0; i < T.length; i += 3) { tri.push(n + T[i], n + T[i + 2], n + T[i + 1]); face.push(1); }
    rings.forEach(function (r) { r.forEach(function (a, q) { var b = r[(q + 1) % r.length]; tri.push(a, n + a, n + b, a, n + b, b); face.push(owner[a], owner[a]); }); });
    return { X: X, tri: Int32Array.from(tri), face: Int16Array.from(face), faces: faces, front: rings };
  }
  /* closed: every side of every triangle is shared with one other that runs along it the other way */
  function measure(s) {
    var X = s.X, T = s.tri, V = 0, A = 0, E = new Map(), i, k, n = X.length / 3, closed = T.length > 0;
    for (i = 0; i < T.length; i += 3) {
      var a = 3 * T[i], b = 3 * T[i + 1], c = 3 * T[i + 2], ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      A += hyp(nx, ny, nz) / 2; V += (X[a] * nx + X[a + 1] * ny + X[a + 2] * nz) / 6;
      for (k = 0; k < 3; k++) { var e = T[i + k] * n + T[i + (k + 1) % 3]; if (E.has(e)) closed = false; E.set(e, 1); }
    }
    E.forEach(function (q, e) { if (!E.has((e % n) * n + Math.floor(e / n))) closed = false; });
    return { volume: V, area: A, closed: closed };
  }
  function area(p) { return signed(p.o) + p.holes.reduce(function (t, h) { return t + signed(h); }, 0); }
  function volume(p) { return p.depth > 0 ? area(p) * p.depth : 0; }

  return { fromPhoto: fromPhoto, read: read, sizes: sizes, change: change, check: check, surface: surface, measure: measure, area: area, volume: volume, box: box, ring: ring, middle: middle, inside: inside, lean: lean };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMSolid;
