/* NREL wave loads on the 3D floater w/ internal: wind, chains and waves together, at the one moment of a sea that loads the floater most, laid on its plates as
   pressure. No DOM.

   From NREL (TP-5000-76773, the VolturnUS-S floater; TP-5000-75698, the 15 MW turbine): the sea states (height, period, peak factor) and winds, the masses, the chains, the rated thrust.
   Worked out for this model, outside the app: the pressure of the waves on every plate, with the waves the hull throws back and makes itself (linear theory in
   200 m of water, with the free panel code Capytaine), how the hull then moves, and, for each sea, the largest stress in three hours and the wave that most
   likely gives it. Assumed: the drag of the parked rotor and of the tower, the damping by drag, 25 m of drift.

   What is kept of a sea is small (waves3s-data.js): how high and in which phase each of 18 waves is at that moment, the pressure of the thrown back and the
   made waves on 3,156 panels, and how the hull lies and speeds up. From it `load` lays the forces on any mesh of this floater:
     the sea on the outside, still and with waves; the ballast on the inside of the pontoons, as a liquid that is pressed about when the hull speeds up;
     the weight and the inertia of steel, concrete, tower, rotor and nacelle; the pull of the chains at the fairleads; thrust and drag through the tower's foot.
   All of them together are in balance, so the water springs of the model carry next to nothing. */
var FLOATWAVES = (function (I, DATA) {
  'use strict';
  var PI = Math.PI, D2R = PI / 180, H = I.HULL, ANG = H.ang, G = 9.81, RHO = 1025, DEPTH = 200, ZK = -20, ZD = -13, TOP = 15, MIDS = H.rc + 6 * (H.R - H.ro - H.rc) / 11;   // MIDS: where the bulkhead across a pontoon stands
  /* masses in kg and heights in m: rotor and nacelle, tower, its foot; concrete on the keels of the outer columns; sea water in the pontoons of the drawing */
  var RNA = [991e3, 150], TOWER = [1263e3, 55.9227331916189, 1407543364.56], FOOT = [100e3, 15], CONCRETE = 2540e3, WATER = 11300e3, STEEL = 3920.9e3, DRAG = 1.2e6;
  var SEAS = {
    rated: { name: 'rated wind, 8.5 m', text: 'the sea of DLC 1.6 near rated wind: waves of 8.5 m significant height and 13.1 s peak period, with the full thrust of the rotor, 2.46 MN' },
    strong: { name: 'strong wind, 9.8 m', text: 'the sea of DLC 1.6 at 16 m/s and above: waves of 9.8 m significant height and 14.1 s peak period, with a thrust of 1.19 MN' },
    storm: { name: '50-year storm, 10.7 m', text: 'the sea of DLC 6.1: waves of 10.7 m significant height and 14.2 s peak period, in a wind of 47.5 m/s with the rotor parked' },
    regular: { name: 'Regular wave, 1 m', text: 'one regular wave of 1 m amplitude and 10 s' }
  };
  var panels = null;
  function ints(t) { var s = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('latin1'), v = new Int16Array(s.length / 2), i; for (i = 0; i < v.length; i++) v[i] = s.charCodeAt(2 * i) | s.charCodeAt(2 * i + 1) << 8; return v; }
  /* where the panels lie, those of one part of the hull after another */
  function panelsOf() {
    if (panels) return panels; var at = ints(DATA.at), from = 0; panels = { at: at, of: {} };
    DATA.tags.forEach(function (g, i) { panels.of[g] = [from, from + DATA.n[i]]; from += DATA.n[i]; }); return panels;
  }
  function turn(k) { var a = ANG[k] * D2R; return [Math.cos(a), Math.sin(a)]; }

  /* What is wet: for every plate its middle, area and corners; outside the sea (n: the normal into it) and inside the ballast (tank: 0 the middle one, 1 to 3 the
     outer part of each pontoon; nt the normal into it). X, conn: the mesh; tag(e): the part a plate belongs to. */
  function surface(X, conn, tag) {
    var ne = conn.length / 4, s = { ne: ne, c: new Float64Array(3 * ne), a: new Float64Array(ne), sea: new Uint8Array(ne), n: new Float64Array(3 * ne), wet: [], flat: [], keel: [], near: new Int32Array(4 * ne), share: new Float64Array(4 * ne) }, e, d, j;
    for (e = 0; e < ne; e++) {
      var q = [conn[4 * e], conn[4 * e + 1], conn[4 * e + 2], conn[4 * e + 3]], three = q[2] === q[3], P = q.map(function (i) { return [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; }), nc = three ? 3 : 4, c = [0, 0, 0], u = [], v = [];
      for (d = 0; d < 3; d++) { for (j = 0; j < nc; j++) c[d] += P[j][d] / nc; u[d] = three ? P[1][d] - P[0][d] : P[2][d] - P[0][d]; v[d] = three ? P[2][d] - P[0][d] : P[3][d] - P[1][d]; s.c[3 * e + d] = c[d]; }
      var w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(w[0], w[1], w[2]), un = w.map(function (x) { return x / l; }); s.a[e] = l / 2;
      var g = tag(e).split('.'), m = g[0], r = g[1], k = +m.slice(-1) - 1, o = null, z = c[2], cs;
      if (m === 'center_column' || /^column/.test(m)) {
        cs = m === 'center_column' ? [0, 0] : turn(k).map(function (x) { return x * H.R; }); var dx = c[0] - cs[0], dy = c[1] - cs[1];
        if (r === 'shell') {
          o = un[0] * dx + un[1] * dy < 0 ? un.map(function (x) { return -x; }) : un;
          if (z < ZD && (m === 'center_column' || dx * cs[0] + dy * cs[1] < 0)) { s.wet.push([e, m === 'center_column' ? 0 : k + 1, o]); o = null; }   // the part of the wall inside a pontoon has ballast on one side only
        } else if (r === 'keel') { o = [0, 0, -1]; s.flat.push(e); if (m !== 'center_column') s.keel.push(e); }
      } else if (/^pontoon/.test(m)) {
        cs = turn(k); var along = c[0] * cs[0] + c[1] * cs[1], tank = along < MIDS ? 0 : k + 1;
        if (r === 'shell_top') o = [0, 0, 1]; else if (r === 'shell_bottom') o = [0, 0, -1];
        else if (/^shell_side/.test(r)) o = un[0] * (c[0] - along * cs[0]) + un[1] * (c[1] - along * cs[1]) < 0 ? un.map(function (x) { return -x; }) : un;
        else if (r === 'bulkhead') { s.wet.push([e, 0, [-cs[0], -cs[1], 0]], [e, k + 1, [cs[0], cs[1], 0]]); }   // ballast on both of its sides
        if (o) { s.wet.push([e, tank, o.map(function (x) { return -x; })]); if (/_(top|bottom)$/.test(r)) s.flat.push(e); }
      }
      if (o) { s.sea[e] = z < 0 ? 1 : 0; for (d = 0; d < 3; d++) s.n[3 * e + d] = o[d]; }
    }
    /* each wet plate takes the panels' pressure from the four nearest panels of its own part */
    var L = panelsOf();
    for (e = 0; e < ne; e++) {
      if (!s.sea[e]) continue; var R = L.of[tag(e)], best = [Infinity, Infinity, Infinity, Infinity], who = [0, 0, 0, 0], tot = 0, i; if (!R) { s.sea[e] = 2; continue; }
      for (i = R[0]; i < R[1]; i++) {
        var h = Math.hypot(L.at[3 * i] / 500 - s.c[3 * e], L.at[3 * i + 1] / 500 - s.c[3 * e + 1], L.at[3 * i + 2] / 500 - s.c[3 * e + 2]); if (h >= best[3]) continue;
        for (j = 3; j > 0 && best[j - 1] > h; j--) { best[j] = best[j - 1]; who[j] = who[j - 1]; } best[j] = h; who[j] = i;
      }
      for (j = 0; j < 4; j++) tot += best[j] = 1 / Math.pow(best[j] + 0.05, 2);
      for (j = 0; j < 4; j++) { s.near[4 * e + j] = who[j]; s.share[4 * e + j] = best[j] / tot; }
    }
    /* the ballast: how much room each tank has, and the middle of it */
    s.room = [0, 0, 0, 0]; s.wet.forEach(function (q) { s.room[q[1]] -= s.a[q[0]] * q[2][2] * s.c[3 * q[0] + 2]; }); s.room = s.room.map(Math.abs);
    s.mid = [0, 1, 2, 3].map(function (t) { var a = 0, x = 0, y = 0; s.wet.forEach(function (q) { if (q[1] !== t || !/shell_bottom$/.test(tag(q[0]))) return; a += s.a[q[0]]; x += s.a[q[0]] * s.c[3 * q[0]]; y += s.a[q[0]] * s.c[3 * q[0] + 1]; }); return [x / a, y / a]; });
    return s;
  }

  /* The forces at the nodes, six a node. o: X, conn, tag, mass (the steel at each node, kg), rim (the nodes round the top of the centre column), design ('drawn' or 'strong').
     Gives { still: weight and ballast in still water, sea: what wind, chains and waves add }. */
  function load(o, sea) {
    var X = o.X, conn = o.conn, nn = X.length / 3, s = o.wet || (o.wet = surface(X, conn, o.tag)), q = DATA.cases[o.design + ' ' + sea], i, k, e, d, steel = 0;
    for (i = 0; i < nn; i++) steel += o.mass[i];
    var water = WATER - (steel - STEEL), all = s.room[0] + s.room[1] + s.room[2] + s.room[3], level = ZK + 7 * water / (RHO * all), own = Float64Array.from(o.mass), ak = 0;
    function corners(e, f) { var t = conn[4 * e + 2] === conn[4 * e + 3] ? 3 : 4; for (var j = 0; j < t; j++) f(conn[4 * e + j], 1 / t); }
    s.keel.forEach(function (e) { ak += s.a[e]; }); s.keel.forEach(function (e) { corners(e, function (n, w) { own[n] += CONCRETE * s.a[e] / ak * w; }); });
    function push(F, e, p, n) { corners(e, function (c, w) { for (d = 0; d < 3; d++) F[6 * c + d] += p * s.a[e] * n[d] * w; }); }
    function outside(F, p) { for (var e = 0; e < s.ne; e++) if (s.sea[e]) push(F, e, -p(e), [s.n[3 * e], s.n[3 * e + 1], s.n[3 * e + 2]]); }
    /* force f and moment m about the middle of the top of the centre column, as the wall of a tube hands them on */
    var rim = o.rim.map(function (n) { return [Math.atan2(X[3 * n + 1], X[3 * n]), n]; }).sort(function (a, b) { return a[0] - b[0]; });
    function foot(F, f, m) {
      rim.forEach(function (r, j) {
        var wrap = function (a) { return Math.atan2(Math.sin(a), Math.cos(a)); }, g = (Math.abs(wrap(rim[(j + 1) % rim.length][0] - r[0])) + Math.abs(wrap(r[0] - rim[(j + rim.length - 1) % rim.length][0]))) / (4 * PI), c = Math.cos(r[0]), v = Math.sin(r[0]), t = 2 * (-v * f[0] + c * f[1]) + m[2] / H.rc;
        F[6 * r[1] + 2] += g * (f[2] + 2 * (m[0] * v - m[1] * c) / H.rc); F[6 * r[1]] -= g * t * v; F[6 * r[1] + 1] += g * t * c;
      });
    }
    /* what the masses do when the hull speeds up by a (three along, three about the origin); standing still under gravity is a = [0, 0, g, 0, 0, 0] */
    function inertia(F, a) {
      for (var n = 0; n < nn; n++) { var x = X[3 * n], y = X[3 * n + 1], z = X[3 * n + 2], m = own[n]; F[6 * n] -= m * (a[0] + a[4] * z - a[5] * y); F[6 * n + 1] -= m * (a[1] + a[5] * x - a[3] * z); F[6 * n + 2] -= m * (a[2] + a[3] * y - a[4] * x); }
      var zm = -(level - ZK) / 2 + level, at = s.mid.map(function (c) { return [a[0] + a[4] * zm - a[5] * c[1], a[1] + a[5] * c[0] - a[3] * zm, a[2] + a[3] * c[1] - a[4] * c[0]]; });
      s.wet.forEach(function (w) { var e = w[0], b = at[w[1]], c = s.mid[w[1]], z = s.c[3 * e + 2], p = z > level ? 0 : -RHO * (z - level) * b[2]; p -= RHO * (level - ZK) / 7 * ((s.c[3 * e] - c[0]) * b[0] + (s.c[3 * e + 1] - c[1]) * b[1]); push(F, e, -p, w[2]); });
      var f = [0, 0, 0], mo = [0, 0, 0];
      [RNA, TOWER, FOOT].forEach(function (b) { var z = b[1], g = [-b[0] * (a[0] + a[4] * z), -b[0] * (a[1] - a[3] * z), -b[0] * a[2]], up = z - TOP; for (d = 0; d < 3; d++) f[d] += g[d]; mo[0] += -up * g[1] - (b[2] || 0) * a[3]; mo[1] += up * g[0] - (b[2] || 0) * a[4]; });
      foot(F, f, mo);
    }
    /* the hull moved by x in its water: the head on its plates, and its weight that now leans */
    function lean(x) { return function (e) { return -RHO * G * (x[2] + x[3] * s.c[3 * e + 1] - x[4] * s.c[3 * e]); }; }
    function tilted(x, a) { return [a[0] - G * x[4], a[1] + G * x[3], a[2], a[3], a[4], a[5]]; }
    function chains(F, L) {
      L.forEach(function (f, k) {
        var u = turn(k), R = H.R + H.ro, p = [R * u[0], R * u[1], H.fair.z], on = [], near = [];
        for (i = 0; i < nn; i++) { var r = Math.hypot(X[3 * i] - p[0], X[3 * i + 1] - p[1], X[3 * i + 2] - p[2]); if (r < 3 && Math.abs(Math.hypot(X[3 * i] - H.R * u[0], X[3 * i + 1] - H.R * u[1]) - H.ro) < 1e-3) { near.push([r, i]); if (r < 1.3) on.push(i); } }
        if (!on.length) on = near.sort(function (a, b) { return a[0] - b[0]; }).slice(0, 2).map(function (a) { return a[1]; });
        var c = [0, 0, 0]; on.forEach(function (n) { for (d = 0; d < 3; d++) c[d] += X[3 * n + d] / on.length; }); var b = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], m = [b[1] * f[2] - b[2] * f[1], b[2] * f[0] - b[0] * f[2], b[0] * f[1] - b[1] * f[0]];
        on.forEach(function (n) { for (d = 0; d < 3; d++) { F[6 * n + d] += f[d] / on.length; F[6 * n + 3 + d] += m[d] / on.length; } });
      });
    }
    var S = new Float64Array(6 * nn), W = new Float64Array(6 * nn), q0 = DATA.still[o.design], lean0 = lean(q0.x);
    inertia(S, tilted(q0.x, [q0.a[0], q0.a[1], q0.a[2] + G, q0.a[3], q0.a[4], q0.a[5]])); outside(S, function (e) { return -RHO * G * s.c[3 * e + 2] + lean0(e); }); chains(S, DATA.line0);
    if (!q) return { still: S, sea: W };
    inertia(W, tilted(q.x, q.a)); if (q.line) chains(W, q.line); if (q.f) foot(W, q.f, q.m);
    var b = q.head * D2R, cb = Math.cos(b), sb = Math.sin(b), p = ints(q.p), lw = lean(q.x), flat = new Uint8Array(s.ne), af = 0, ks = DATA.w.map(function (w) { var k = w * w / G; for (var j = 0; j < 60; j++) k = w * w / G / Math.tanh(k * DEPTH); return k; });
    s.flat.forEach(function (e) { if (s.sea[e]) { flat[e] = 1; af += s.a[e]; } });
    outside(W, function (e) {
      var x = s.c[3 * e], y = s.c[3 * e + 1], z = s.c[3 * e + 2], v = lw(e), j; for (j = 0; j < 4; j++) v += q.s * s.share[4 * e + j] * p[s.near[4 * e + j]];
      q.c.forEach(function (c, j) { var k = ks[j], a = RHO * G * Math.exp(k * z) * (1 + Math.exp(-2 * k * (z + DEPTH))) / (1 + Math.exp(-2 * k * DEPTH)), t = k * (x * cb + y * sb); v += a * (c[0] * Math.cos(t) - c[1] * Math.sin(t)); });   // the waves themselves
      if (flat[e]) v -= DRAG / af * (q.v[2] + q.v[3] * y - q.v[4] * x) * s.n[3 * e + 2];   // the drag on decks and bottoms
      return v;
    });
    return { still: S, sea: W };
  }
  /* The force of F and its moment about the origin. */
  function sum(X, F) { var r = [0, 0, 0, 0, 0, 0]; for (var i = 0; i < X.length / 3; i++) { var x = X[3 * i], y = X[3 * i + 1], z = X[3 * i + 2], a = F[6 * i], b = F[6 * i + 1], c = F[6 * i + 2]; r[0] += a; r[1] += b; r[2] += c; r[3] += F[6 * i + 3] + y * c - z * b; r[4] += F[6 * i + 4] + z * a - x * c; r[5] += F[6 * i + 5] + x * b - y * a; } return r; }
  return { SEAS: SEAS, CASES: DATA.cases, load: load, sum: sum, surface: surface };
})(typeof FLOATIN !== 'undefined' ? FLOATIN : require('./inside3s.js'), typeof FLOATSEAS !== 'undefined' ? FLOATSEAS : require('./waves3s-data.js'));
if (typeof module !== 'undefined' && module.exports) module.exports = FLOATWAVES;
