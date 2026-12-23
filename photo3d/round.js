/* Photo to 3D: makes a shape truly round about a middle line, as a cup, a bottle or a vase is. Nothing here touches the page, so it also runs in Node.
   core() finds the middle line and the radius at every height in a rough shape. spun() turns any profile, from there or from a traced outline, into a closed surface.
   The wall is worked out on the profile and not on a grid, so it can be as thin as a real glass. */
globalThis.P3DRound = (function () {
  'use strict';
  var E = globalThis.P3DEdit, RAD = Math.PI / 180, ORDER = [[1, 2, 0], [2, 0, 1], [0, 1, 2]], LEVELS = 60, SEG = 72;   // ORDER: for each direction that the middle line can have, the two directions across it and then itself
  function median(L) { if (!L.length) return NaN; L.sort(function (a, b) { return a[0] - b[0]; }); var s = 0, i, h; for (i = 0; i < L.length; i++) s += L[i][1]; for (h = i = 0; i < L.length; i++) { h += L[i][1]; if (h >= s / 2) return L[i][0]; } return L[L.length - 1][0]; }   // [value, weight]
  function middle(L) { L = L.filter(function (x) { return x === x; }).sort(function (a, b) { return a - b; }); return L.length ? L[Math.floor(L.length / 2)] : NaN; }

  /* Every triangle as a point with its direction and size: p along the three directions, n the way it faces, w its area. */
  function points(P, T) {
    var m = T.length / 3, S = { n: m, p: new Float64Array(3 * m), d: new Float64Array(3 * m), w: new Float64Array(m) }, i, k; for (i = 0; i < m; i++) {
      var a = 3 * T[3 * i], b = 3 * T[3 * i + 1], c = 3 * T[3 * i + 2], u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(N[0], N[1], N[2]);
      for (k = 0; k < 3; k++) { S.p[3 * i + k] = (P[a + k] + P[b + k] + P[c + k]) / 3; S.d[3 * i + k] = l ? N[k] / l : 0; } S.w[i] = l / 2;
    } return S;
  }
  /* A straight line through points that may hold some wrong ones: the middle one of all slopes. Gives [value at 0, slope]. */
  function line(X, Y) { var L = [], i, j; for (i = 0; i < X.length; i++) for (j = 0; j < i; j++) if (X[i] !== X[j]) L.push((Y[i] - Y[j]) / (X[i] - X[j])); var q = middle(L) || 0; return [middle(Y.map(function (y, i) { return y - q * X[i]; })) || 0, q]; }

  /* k: the direction of the middle line. from: 'both', '-' or '+', the side that gives the radius (left and right, or below and above for a thing that lies sideways). at: moves the middle line towards the + side, as a part of the width. */
  function core(M, k, from, at) {
    var o = ORDER[k], n = M.V.length / 3, P = new Float64Array(3 * n), i, j, l, S, lo, hi, side = k === 2 ? 1 : 0; for (i = 0; i < n; i++) for (j = 0; j < 3; j++) P[3 * i + j] = M.V[3 * i + o[j]];
    var F = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]; function shift(Q, a, b) { for (var i = 0; i < Q.length; i += 3) { Q[i] -= a; Q[i + 1] -= b; } }   // F: where the start and the three directions go, to find the way back
    function range() { lo = Infinity; hi = -Infinity; for (i = 2; i < P.length; i += 3) { if (P[i] < lo) lo = P[i]; if (P[i] > hi) hi = P[i]; } }
    var b = E.box(P); shift(P, (b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2); shift(F, (b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2);
    /* The middle line: at many heights the middle between opposite sides, a straight line through these, and then the shape is moved and turned so that this line stands in the middle. */
    for (var round = 0; round < 4; round++) {
      S = points(P, M.T); range(); var m = 24, X = [], Y = [[], []], L = []; for (i = 0; i < m; i++) L.push([[], [], [], []]);
      for (i = 0; i < S.n; i++) {
        var x = S.p[3 * i], y = S.p[3 * i + 1], r = Math.hypot(x, y) || 1e-9, z = Math.floor(((S.p[3 * i + 2] - lo) / (hi - lo) - 0.06) / 0.88 * m); if (z < 0 || z >= m || (S.d[3 * i] * x + S.d[3 * i + 1] * y) / r < 0.3) continue;
        if (Math.abs(x) > 0.82 * r) L[z][x > 0 ? 0 : 1].push([r, S.w[i]]); else if (Math.abs(y) > 0.82 * r) L[z][y > 0 ? 2 : 3].push([r, S.w[i]]);
      }
      var A = [[], []]; X = [[], []]; for (i = 0; i < m; i++) for (j = 0; j < 2; j++) { var u = median(L[i][2 * j]), v = median(L[i][2 * j + 1]); if (u === u && v === v) { X[j].push(lo + (0.06 + 0.88 * (i + 0.5) / m) * (hi - lo)); A[j].push((u - v) / 2); } }
      var f = [line(X[0], A[0]), line(X[1], A[1])], q = [f[0][1], f[1][1]], s = Math.hypot(q[0], q[1]); if (s > 0.36) { q[0] *= 0.36 / s; q[1] *= 0.36 / s; s = 0.36; }
      var c0 = (lo + hi) / 2, w = 1 / Math.sqrt(1 + s * s), D = [q[0] * w, q[1] * w, w], off = [f[0][0] + f[0][1] * c0, f[1][0] + f[1][1] * c0];
      [P, F].forEach(function (Q) { for (var i = 0; i < Q.length; i += 3) {   // turned the short way, so that the line D goes straight up
        var a0 = Q[i] - off[0], b0 = Q[i + 1] - off[1], z0 = Q[i + 2] - c0, e = D[0] * a0 + D[1] * b0, g = (e + z0 * (1 + D[2])) / (1 + D[2]);
        Q[i] = a0 - D[0] * g; Q[i + 1] = b0 - D[1] * g; Q[i + 2] = c0 + e + D[2] * z0;
      } });
    }
    S = points(P, M.T); range();
    /* The two ends: the middle one of the highest and of the lowest points all round. */
    var top = new Float64Array(24).fill(-Infinity), low = new Float64Array(24).fill(Infinity); for (i = 0; i < n; i++) { j = Math.floor((Math.atan2(P[3 * i + 1], P[3 * i]) / RAD + 360) % 360 / 15) % 24; top[j] = Math.max(top[j], P[3 * i + 2]); low[j] = Math.min(low[j], P[3 * i + 2]); }
    var za = middle(Array.from(low).filter(isFinite)), zb = middle(Array.from(top).filter(isFinite)), dz = (zb - za) / LEVELS, Z = [], R = [], I = [], all = [], sides = [[], []], front = [], half = Math.max(0.9 * dz, 0.012 * (zb - za));
    for (i = 0; i <= LEVELS; i++) { Z.push(za + i * dz); all.push([]); sides[0].push([]); sides[1].push([]); front.push([]); I.push([]); }
    var floor = [], roof = [];
    for (i = 0; i < S.n; i++) {
      x = S.p[3 * i]; y = S.p[3 * i + 1]; r = Math.hypot(x, y) || 1e-9; z = S.p[3 * i + 2]; var out = (S.d[3 * i] * x + S.d[3 * i + 1] * y) / r, t = side ? y : x; w = S.w[i];
      for (j = Math.max(0, Math.ceil((z - half - za) / dz)); j <= LEVELS && Z[j] <= z + half; j++) if (out > 0.3) { all[j].push([r, w]); if (Math.abs(t) > 0.82 * r) sides[t > 0 ? 1 : 0][j].push([r, w]); else if (Math.abs(t) < 0.57 * r) front[j].push([r, w]); } else if (out < -0.3 && (k === 0 || Math.abs(t) > 0.82 * r)) I[j].push([r, w]);
      if (Math.abs(S.d[3 * i + 2]) > 0.6) (S.d[3 * i + 2] > 0 ? floor : roof).push([z, w, r]);
    }
    var mid = all.map(median), sp = sides[1].map(median), sm = sides[0].map(median), fr = front.map(median), wide = 2 * (Math.max.apply(null, mid.filter(isFinite)) || 0), move = from === 'both' ? 0 : (at || 0) * wide;   // from both sides the middle is where it was found
    if (!(wide > 0)) return null;
    var oval = middle(fr.map(function (v, i) { return v / ((sp[i] + sm[i]) / 2); })) || 1, bias = 1 + (Math.max(0.7, Math.min(1.5, oval)) - 1) * 0.09;   // a shape that is deeper than wide reads a little too wide beside its sides
    for (i = 0; i <= LEVELS; i++) {
      if (from === '+') r = sp[i] / bias - move; else if (from === '-') r = sm[i] / bias + move;
      else if (k === 0) r = mid[i]; else if (sp[i] === sp[i] && sm[i] === sm[i]) r = Math.abs(sp[i] - sm[i]) < 0.1 * (sp[i] + sm[i]) / 2 ? (sp[i] + sm[i]) / 2 / bias : Math.min(sp[i], sm[i]) / bias; else r = mid[i];   // where one side sticks out, a handle for example, the other one counts
      R.push(r > 0 ? r : NaN);
    }
    if (R.every(function (r) { return r !== r; })) return null;
    for (i = 0; i <= LEVELS; i++) if (R[i] !== R[i]) { for (j = 1; j <= LEVELS; j++) { u = R[i - j]; v = R[i + j]; if (u > 0 || v > 0) { R[i] = u > 0 && v > 0 ? (u + v) / 2 : u > 0 ? u : v; break; } } }
    var K = R.map(function (r, i) { return middle(R.slice(Math.max(0, i - 2), i + 3)); });
    for (l = 0; l < 2; l++) K = K.map(function (r, i) { return i === 0 || i === LEVELS ? r : (K[i - 1] + 2 * r + K[i + 1]) / 4; });
    function edge(i) { return function (d) { return i ? LEVELS - d : d; }; }   // the network rounds the edges at both ends off; there the line from just inside goes on
    [0, 1].forEach(function (e) { var at = edge(e), q = (K[at(3)] - K[at(8)]) / 5; for (var d = 0; d < 3; d++) K[at(d)] = Math.max(K[at(d)], Math.min(K[at(3)] + q * (3 - d), 1.1 * K[at(3)])); });
    /* A hollow that the network saw already gives a first guess of the wall and of the open end. */
    var walls = [], seen = 0; for (i = 3; i < LEVELS - 2; i++) { u = median(I[i].filter(function (q) { return q[0] < 0.97 * K[i]; })); if (u > 0.2 * K[i]) { seen++; walls.push(K[i] - u); } }
    function near(L) { return median(L.filter(function (q) { return q[2] < 0.4 * wide / 2; })); }
    var hollow = seen > 0.3 * LEVELS, zf = near(floor), zr = near(roof), up = hollow && !(zf > zb - 0.15 * (zb - za)), down = hollow && !(zr < za + 0.15 * (zb - za));
    var away = 0, sum = 0; for (i = 0; i <= LEVELS; i++) all[i].forEach(function (q) { away += q[1] * Math.min(0.5, Math.abs(q[0] / K[i] - 1)); sum += q[1]; });
    var c = { k: k, side: side, z: Z, r: K, wide: 2 * Math.max.apply(null, K), wall: hollow ? middle(walls) : 0, ends: !hollow ? 's' : up && down ? 'o' : up ? 't' : down ? 'b' : 'c', off: sum ? away / sum : 1, move: move, span: wide, oval: k === 0 ? 1 : Math.max(0.6, Math.min(1.7, oval)) };
    var body = { V: Float32Array.from(P), T: M.T, C: M.C }; if (move) for (i = side; i < body.V.length; i += 3) body.V[i] -= move;
    c.place = function (a, z) {   // a point of the middle line, moved by a towards the + side, in the shape as it was given
      var v = [-F[0], -F[1], z - F[2]], q = [0, 0, 0], p = []; v[side] += a; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) q[i] += (F[3 + 3 * i + j] - F[j]) * v[j]; for (i = 0; i < 3; i++) p[o[i]] = q[i]; return p;
    };
    c.grip = grip(body, c); c.C = colours(body, c); return c;
  }
  function radius(c, z) { var i = (z - c.z[0]) / (c.z[1] - c.z[0]); if (i <= 0) return c.r[0]; if (i >= LEVELS) return c.r[LEVELS]; var a = Math.floor(i); return c.r[a] + (i - a) * (c.r[a + 1] - c.r[a]); }

  /* What sticks out of the round body, a handle for example, as a closed piece of its own. Its ends go straight on into the body; where the wall is thin they are pulled back into it later. */
  function grip(M, c) {
    var b = E.box(M.V), long = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]), h = Math.max(long / 100, Math.sqrt(3 * E.area(M) / 40000)), g = { o: [], h: h, n: [] }, k, i, j, q; for (k = 0; k < 3; k++) { g.o[k] = b.lo[k] - 3 * h; g.n[k] = Math.ceil((b.hi[k] - b.lo[k]) / h) + 7; }
    var F = E.field(M, g, 2 * h), n = g.n, st = [1, n[0], n[0] * n[1]], N = F.length, out = Math.max(2.5 * h, 0.05 * c.wide / 2), cut = 2.5 * h, tag = new Uint8Array(N), stack = [], any = false, x = new Float32Array(n[0]), y = new Float32Array(n[1]), rz = new Float32Array(n[2]);
    for (i = 0; i < n[0]; i++) x[i] = g.o[0] + h * i; for (i = 0; i < n[1]; i++) y[i] = g.o[1] + h * i; for (i = 0; i < n[2]; i++) rz[i] = radius(c, g.o[2] + h * i);
    /* Measured as if the shape were as deep as it is wide, so that a depth which the network got wrong does not count as sticking out. */
    var sx = c.side ? 1 / c.oval : 1, sy = c.side ? 1 : 1 / c.oval; function rho(q) { return Math.hypot(sx * x[q % n[0]], sy * y[Math.floor(q / st[1]) % n[1]]); } function R(q) { return rz[Math.floor(q / st[2])]; }
    for (i = 0; i < N; i++) if (F[i] > 0 && !tag[i] && rho(i) > R(i) + out) {
      var L = [i], far = 0, turn = new Set(); tag[i] = 1; stack.push(i); while (stack.length) { q = stack.pop(); far = Math.max(far, rho(q) - R(q)); turn.add(Math.floor((Math.atan2(y[Math.floor(q / st[1]) % n[1]], x[q % n[0]]) / RAD + 360) / 10) % 36); for (k = 0; k < 6; k++) { j = q + (k & 1 ? st[k >> 1] : -st[k >> 1]); if (F[j] > 0 && !tag[j] && rho(j) > R(j) + out) { tag[j] = 1; stack.push(j); L.push(j); } } }
      if (L.length * h * h * h > 2e-3 * Math.PI * c.wide * c.wide / 4 * (c.z[LEVELS] - c.z[0]) && far > 0.15 * c.wide / 2 && turn.size <= 6) {   // what goes further round is a dent or a bulge and no handle
        any = true; L.forEach(function (q) { tag[q] = 2; }); }
    }
    if (!any) return null; var G = new Float32Array(N).fill(-2 * h), near = new Uint8Array(N);
    for (i = 0; i < N; i++) if (tag[i] === 2) for (var dz = -2; dz <= 2; dz++) for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) near[i + dx + st[1] * dy + st[2] * dz] = 1;
    function at(a, b, c) { var u = (a - g.o[0]) / h, v = (b - g.o[1]) / h, w = (c - g.o[2]) / h, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w); if (i < 0 || j < 0 || k < 0 || i + 1 >= n[0] || j + 1 >= n[1] || k + 1 >= n[2]) return -2 * h; u -= i; v -= j; w -= k; var q = i + st[1] * j + st[2] * k, s = 0; for (var e = 0; e < 8; e++) { var p = q + (e & 1) + (e & 2 ? st[1] : 0) + (e & 4 ? st[2] : 0); s += (e & 1 ? u : 1 - u) * (e & 2 ? v : 1 - v) * (e & 4 ? w : 1 - w) * (near[p] ? F[p] : -2 * h); } return s; }
    for (i = 0; i < N; i++) {
      var r = rho(i), e = R(i) + out + 0.5 * h, real = Math.hypot(x[i % n[0]], y[Math.floor(i / st[1]) % n[1]]); if (r >= e) { if (near[i]) G[i] = F[i]; continue; } if (real < R(i) - cut - 2 * h || r < 1e-6) continue;
      G[i] = Math.min(real - (R(i) - cut), at(x[i % n[0]] * e / r, y[Math.floor(i / st[1]) % n[1]] * e / r, g.o[2] + h * Math.floor(i / st[2])));
    }
    var H = E.skin(G, g, 0); if (!H.T.length) return null; H = E.smooth(H, 2); H.C = E.paint(H, M, 2 * h); H.cut = cut; return H;
  }
  function colours(M, c) { var V = new Float32Array(3 * SEG * (LEVELS + 1)), i, j, p = 0; for (i = 0; i <= LEVELS; i++) for (j = 0; j < SEG; j++) { var a = 2 * Math.PI * j / SEG; V[p++] = c.r[i] * Math.cos(a); V[p++] = c.r[i] * Math.sin(a); V[p++] = c.z[i]; } var b = E.box(M.V); return E.paint({ V: V }, M, Math.max(c.wide / 25, (b.hi[0] - b.lo[0]) / 100, (b.hi[1] - b.lo[1]) / 100, (b.hi[2] - b.lo[2]) / 100)); }

  /* ---------- a profile, spun ----------
     p: [[radius, height], ...] from one end to the other. wall: its thickness, measured square to the surface. ends: 's' solid, 'c' hollow and closed, 't' open at the last end, 'b' open at the first, 'o' open at both.
     Gives { V, T, of: which point of the profile each ring belongs to, inner: the profile of the hollow, or null when the wall fills it }. */
  function spun(p, wall, ends, seg) {
    seg = seg || SEG; var n = p.length, inner = ends === 's' || !(wall > 0) ? null : hollow(p, wall, ends), L = [], open = ends; if (!inner) open = 's'; else if (ends === 'o' && inner.shut) open = 't';
    var a = p.map(function (q, i) { return [q[0], q[1], i]; }), b = inner ? inner.map(function (q) { return [q[0], q[1], Math.max(0, Math.min(n - 1, Math.round(q[2])))]; }) : [], back = b.slice().reverse();
    function mid(q) { return [0, q[1], q[2]]; }
    if (open === 's') L = [[mid(a[0])].concat(a, [mid(a[n - 1])])];
    else if (open === 'c') L = [[mid(a[0])].concat(a, [mid(a[n - 1])]), [mid(back[0])].concat(back, [mid(back[back.length - 1])])];
    else if (open === 't') L = [[mid(a[0])].concat(a, back, [mid(back[back.length - 1])])];
    else if (open === 'b') L = [[mid(back[0])].concat(back, a, [mid(a[n - 1])])];
    else L = [a.concat(back, [a[0]])];
    var V = [], T = [], of = [];
    L.forEach(function (C) {
      var ring = [], i, j; C.forEach(function (q, i) { if (open === 'o' && i === C.length - 1) { ring.push(ring[0]); return; } ring.push(V.length / 3); if (!q[0]) { V.push(0, 0, q[1]); of.push(q[2]); return; } for (j = 0; j < seg; j++) { var t = 2 * Math.PI * j / seg; V.push(q[0] * Math.cos(t), q[0] * Math.sin(t), q[1]); of.push(q[2]); } });
      for (i = 0; i + 1 < C.length; i++) for (j = 0; j < seg; j++) {
        var k = (j + 1) % seg, u = ring[i], v = ring[i + 1], x = !C[i][0], y = !C[i + 1][0]; if (x && y) continue;
        if (x) T.push(u, v + k, v + j); else if (y) T.push(u + j, u + k, v); else T.push(u + j, u + k, v + k, u + j, v + k, v + j);
      }
    });
    return { V: Float64Array.from(V), T: Uint32Array.from(T), of: of, inner: inner, ends: open };
  }
  /* The inside of the wall: at every height the largest radius that keeps the wall's thickness from the outside. */
  function hollow(p, t, ends) {
    var n = p.length, z0 = p[0][1], z1 = p[n - 1][1], shut0 = ends === 't' || ends === 'c', shut1 = ends === 'b' || ends === 'c', a = shut0 ? z0 + t : z0, b = shut1 ? z1 - t : z1, G = [], i, j; if (!(b > a)) return null;
    for (i = 0; i + 1 < n; i++) G.push([p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]]); if (shut0) G.push([0, z0, p[0][0], z0]); if (shut1) G.push([0, z1, p[n - 1][0], z1]);
    function apart(r, z) { var d = Infinity; for (var i = 0; i < G.length; i++) { var g = G[i], x = g[2] - g[0], y = g[3] - g[1], l = x * x + y * y, s = l ? Math.max(0, Math.min(1, ((r - g[0]) * x + (z - g[1]) * y) / l)) : 0; d = Math.min(d, Math.hypot(r - g[0] - s * x, z - g[1] - s * y)); } return d; }
    var L = [[a]]; p.forEach(function (q) { if (q[1] > a + 0.1 * t && q[1] < b - 0.1 * t) L.push([q[1]]); }); L.push([b]);
    for (i = 1; i + 1 < n; i++) {   // where the profile bends, the inside turns at other heights than the outside
      var u = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]], v = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]); if (!lu || !lv || Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.12 * lu * lv) continue;
      var h0 = p[i][1] + t * u[0] / lu, h1 = p[i][1] + t * v[0] / lv; for (j = 0; j <= 5; j++) { var h = h0 + j / 5 * (h1 - h0); if (h > a && h < b) L.push([h]); }
    }
    L.sort(function (x, y) { return x[0] - y[0]; }); L = L.filter(function (q, i) { return !i || i === L.length - 1 || q[0] - L[i - 1][0] > 0.02 * t; }); if (L.length > 1 && L[L.length - 1][0] - L[L.length - 2][0] < 0.02 * t && L.length > 2) L.splice(L.length - 2, 1);
    L = L.map(function (q) {
      for (j = 0; j + 2 < n && p[j + 1][1] < q[0]; j++); var s = (q[0] - p[j][1]) / (p[j + 1][1] - p[j][1] || 1), r = p[j][0] + s * (p[j + 1][0] - p[j][0]);
      for (i = 0; i < 80 && r > 0; i++) { var d = apart(r, q[0]); if (d >= t * 0.9995) break; r -= Math.max(t - d, 1e-3 * t); } return [r, q[0], j + s];
    });
    var least = 0.01 * Math.max.apply(null, p.map(function (q) { return q[0]; })), run = [], best = []; function good(q) { return q[0] > least; }
    if (ends === 'c') { L.forEach(function (q) { if (good(q)) run.push(q); else run = []; if (run.length > best.length) best = run.slice(); }); }
    else if (ends === 'b') { for (i = 0; i < L.length && good(L[i]); i++) best.push(L[i]); } else { for (i = L.length - 1; i >= 0 && good(L[i]); i--) best.unshift(L[i]); if (ends === 'o') best.shut = best.length < L.length; }
    return best.length > 1 ? best : null;
  }

  /* The finished shape. o: { wall, ends, grip: keep what sticks out, wide: how many times as wide, along: where a height of the old shape goes }. */
  function made(c, o) {
    var along = o.along || function (z) { return z; }, f = o.wide || 1, p = c.z.map(function (z, i) { return [c.r[i] * f, along(z)]; }), S = spun(p, o.wall, o.ends), n = S.V.length / 3, H = o.grip && c.grip, m = H ? H.V.length / 3 : 0, V = new Float32Array(3 * (n + m)), C = new Float32Array(3 * (n + m)), T = new Uint32Array(S.T.length + (H ? H.T.length : 0)), d = ORDER[c.k], i, j;
    var seg = SEG, q = 0; for (i = 0; i < n; i++) { var a = Math.round((Math.atan2(S.V[3 * i + 1], S.V[3 * i]) / RAD + 360) % 360 / 360 * seg) % seg, k = 3 * (S.of[i] * seg + a); for (j = 0; j < 3; j++) { V[3 * i + d[j]] = S.V[3 * i + j]; C[3 * i + j] = c.C[k + j]; } }
    T.set(S.T); if (H) {
      var back = Math.min(H.cut * f, S.inner ? o.wall / 2 : Infinity); for (i = 0; i < m; i++) {
        var x = H.V[3 * i] * f, y = H.V[3 * i + 1] * f, z = H.V[3 * i + 2], r = Math.hypot(x, y) || 1e-9, least = radius(c, z) * f - back; if (r < least) { x *= least / r; y *= least / r; }
        V[3 * (n + i) + d[0]] = x; V[3 * (n + i) + d[1]] = y; V[3 * (n + i) + d[2]] = along(z); for (j = 0; j < 3; j++) C[3 * (n + i) + j] = H.C[3 * i + j];
      }
      for (i = 0; i < H.T.length; i++) T[S.T.length + i] = H.T[i] + n;
    }
    return { V: V, T: T, C: C, profile: { k: c.k, ends: S.ends, outer: p, inner: S.inner && S.inner.map(function (q) { return [q[0], q[1]]; }), wall: S.inner ? o.wall : 0, grip: !!H }, full: o.ends !== 's' && !S.inner };
  }
  return { core: core, spun: spun, made: made, radius: radius };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.P3DRound;
