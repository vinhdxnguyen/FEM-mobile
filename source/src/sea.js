/* Water for the 2D sketch: a regular wave and a current acting on the members.
   The sketch is a vertical plane: x along the wave, y up. The sea bed and the still water level are two heights y.
   Wave: linear (Airy) theory for the given depth. With stretching on (Wheeler), the same motion is fitted between the sea bed and
   the moving surface, so members are loaded up to the surface, crests included; off, up to the still water level only.
   Load on a member, per metre and square to it (Morison): rho CM (pi D²/4) a + rho/2 CD D |u| u, with u and a the parts of the water's
   velocity and acceleration square to the member. The member's own movement is left out of u, and nothing acts along a member or on its ends. */
var FEMSea = (function () {
  'use strict';
  var PI = Math.PI, G = 9.80665;
  /* Wave number k for a period T (s) in water of depth h (m): (2 pi / T)² = g k tanh(k h). */
  function waveNumber(T, h) {
    var w = 2 * PI / T, k = w * w / G, i;
    if (!(h > 0) || !isFinite(h)) return k;
    k = w * w / (G * Math.sqrt(Math.tanh(w * w * h / G)));               // close start for any depth
    for (i = 0; i < 30; i++) {
      var th = Math.tanh(k * h), f = G * k * th - w * w, d = G * th + G * k * h * (1 - th * th), dk = f / d;
      k -= dk; if (Math.abs(dk) <= 1e-14 * k) break;
    }
    return k;
  }
  /* Everything that does not change along a run. sea: {swl, bed (m, heights y), H (m), T (s), cur (m/s, with the wave; minus: against it), dir (1 or -1: the way the
     wave runs along x), x0 (m: where the crest stands at phase 0), stretch, D (m), mg (m, marine growth thickness), CD, CM, rho (kg/m³)} */
  function prep(sea) {
    var h = sea.swl - sea.bed, T = sea.T, H = sea.wave === false ? 0 : (sea.H || 0);
    var o = { h: h, swl: sea.swl, bed: sea.bed, H: H, T: T, w: 0, k: 0, dir: sea.dir < 0 ? -1 : 1, x0: sea.x0 || 0, cur: (sea.cur || 0) * (sea.dir < 0 ? -1 : 1), stretch: sea.stretch !== false,
      D: (sea.D || 0) + 2 * (sea.mg || 0), CD: sea.CD, CM: sea.CM, rho: sea.rho || 1025 };
    if (H > 0 && T > 0 && h > 0) { o.w = 2 * PI / T; o.k = waveNumber(T, h); }
    o.len = o.k > 0 ? 2 * PI / o.k : 0;
    o.kh = o.k * h; o.deep = o.kh > 30;                                  // past this cosh overflows nothing yet, but exp is as exact and safer
    return o;
  }
  /* Height of the water surface above the still level at x, at wave phase tau = 2 pi t / T. */
  function eta(o, x, tau) { return o.k > 0 ? o.H / 2 * Math.cos(o.k * o.dir * (x - o.x0) - tau) : 0; }
  /* Water velocity and acceleration at (x, y): [ux, uy, ax, ay]. Null above the water or below the sea bed. */
  function flow(o, x, y, tau) {
    var z = y - o.swl; if (y < o.bed - 1e-9) return null;
    var e = eta(o, x, tau), top = o.stretch ? e : 0;
    if (z > top + 1e-9) return null;
    var ux = o.cur, uy = 0, ax = 0, ay = 0;
    if (o.k > 0) {
      var zz = o.stretch ? (z - e) * o.h / (o.h + e) : z;                // Wheeler: the profile between bed and still level, moved to bed and surface
      var s = o.k * (zz + o.h), ch, sh;
      if (o.deep) { ch = sh = Math.exp(o.k * zz); if (s < 30) { var em = Math.exp(-2 * s); ch *= 1 + em; sh *= 1 - em; } }
      else { var d = Math.sinh(o.kh); ch = Math.cosh(s) / d; sh = Math.sinh(s) / d; }
      var th = o.k * o.dir * (x - o.x0) - tau, c = Math.cos(th), sn = Math.sin(th), A = o.H / 2 * o.w;
      ux += o.dir * A * ch * c; uy = A * sh * sn; ax = o.dir * A * o.w * ch * sn; ay = -A * o.w * sh * c;
    }
    return [ux, uy, ax, ay];
  }
  var GX = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526], GW = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];
  /* The wet stretch of an element as two shares of its length [t0, t1], or null. One crossing of the surface or the bed per element is looked for. */
  function wetPart(o, na, nb, tau, still) {
    var t0 = 0, t1 = 1, ya = na.y, yb = nb.y;
    if (ya < o.bed && yb < o.bed) return null;
    if (ya < o.bed) t0 = (o.bed - ya) / (yb - ya); else if (yb < o.bed) t1 = (o.bed - ya) / (yb - ya);
    function g(t) { var x = na.x + (nb.x - na.x) * t, y = ya + (yb - ya) * t; return (o.stretch && !still ? eta(o, x, tau) : 0) + o.swl - y; }   // above zero: under water
    var ga = g(t0), gb = g(t1);
    if (ga < 0 && gb < 0) return null;
    if (ga < 0 || gb < 0) {
      var lo = t0, hi = t1, flo = ga, i;
      for (i = 0; i < 50; i++) { var mid = (lo + hi) / 2, fm = g(mid); if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid; }
      if (ga < 0) t0 = (lo + hi) / 2; else t1 = (lo + hi) / 2;
    }
    return t1 - t0 > 1e-9 ? [t0, t1] : null;   // a member that only touches the surface is dry
  }
  /* Load on every element at wave phase tau, in N/m square to the element (along its own y: a quarter turn anticlockwise from a to b),
     evened out over the element's whole length so that its total is kept. */
  function elemLoads(mesh, sea, tau, o) {
    o = o || prep(sea);
    var nodes = mesh.nodes, elems = mesh.elems, q = new Float64Array(elems.length), j, g;
    if (!(o.h > 0) || !(o.D > 0)) return q;
    var ar = o.rho * o.CM * PI * o.D * o.D / 4, dr = 0.5 * o.rho * o.CD * o.D;
    for (j = 0; j < elems.length; j++) {
      var el = elems[j]; if (el.dup) continue;
      var na = nodes[el.a], nb = nodes[el.b], wp = wetPart(o, na, nb, tau, false);
      if (!wp) continue;
      var sum = 0, tm = (wp[0] + wp[1]) / 2, th = (wp[1] - wp[0]) / 2;
      for (g = 0; g < 4; g++) {
        var t = tm + th * GX[g], f = flow(o, na.x + (nb.x - na.x) * t, na.y + (nb.y - na.y) * t, tau);
        if (!f) continue;
        var un = -el.s * f[0] + el.c * f[1], an = -el.s * f[2] + el.c * f[3];
        sum += GW[g] * (ar * an + dr * Math.abs(un) * un);
      }
      q[j] = sum * th;                                                   // (wet length / L) x mean over the wet part
    }
    return q;
  }
  /* Sum of the loads of elemLoads over the structure: [Fx, Fy, moment about the sea bed at x = xm] in N and N·m (anticlockwise plus). */
  function total(mesh, q, o, xm) {
    var fx = 0, fy = 0, m = 0, j;
    for (j = 0; j < q.length; j++) {
      if (!q[j]) continue;
      var el = mesh.elems[j], na = mesh.nodes[el.a], nb = mesh.nodes[el.b], f = q[j] * el.L, px = -el.s * f, py = el.c * f;
      fx += px; fy += py; m += ((na.x + nb.x) / 2 - (xm || 0)) * py - ((na.y + nb.y) / 2 - o.bed) * px;
    }
    return [fx, fy, m];
  }
  /* The wave phase (radians) at which the wave pushes hardest along x, looked for over n phases and then refined. */
  function worstPhase(mesh, sea, n, o) {
    o = o || prep(sea); n = n || 36;
    if (!(o.k > 0)) return 0;
    function fx(tau) { return Math.abs(total(mesh, elemLoads(mesh, sea, tau, o), o)[0]); }
    var best = 0, bv = -1, i;
    for (i = 0; i < n; i++) { var v = fx(2 * PI * i / n); if (v > bv) { bv = v; best = i; } }
    var a = 2 * PI * (best - 1) / n, b = 2 * PI * (best + 1) / n, r = (Math.sqrt(5) - 1) / 2;   // golden section between the neighbours
    var c = b - r * (b - a), d = a + r * (b - a), fc = fx(c), fd = fx(d);
    for (i = 0; i < 24; i++) { if (fc > fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = fx(c); } else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = fx(d); } }
    var t = (a + b) / 2; t -= 2 * PI * Math.floor(t / (2 * PI));
    return t;
  }
  /* The element loads over one wave period as a mean and harmonics: q(t) = mean + sum over h of cos[h-1] cos(h w t) + sin[h-1] sin(h w t).
     Sampled at P phases; nh harmonics kept (the drag and the moving surface put energy above the wave's own frequency). */
  function series(mesh, sea, P, nh, o) {
    o = o || prep(sea); P = P || 48; nh = Math.min(nh || 6, Math.floor((P - 1) / 2));
    var ne = mesh.elems.length, mean = new Float64Array(ne), cs = [], sn = [], h, p, j;
    for (h = 0; h < nh; h++) { cs.push(new Float64Array(ne)); sn.push(new Float64Array(ne)); }
    if (!(o.k > 0)) { mean = elemLoads(mesh, sea, 0, o); return { mean: mean, cos: [], sin: [], w: 0 }; }
    for (p = 0; p < P; p++) {
      var tau = 2 * PI * p / P, q = elemLoads(mesh, sea, tau, o);
      for (j = 0; j < ne; j++) mean[j] += q[j] / P;
      for (h = 0; h < nh; h++) { var c = 2 * Math.cos((h + 1) * tau) / P, s = 2 * Math.sin((h + 1) * tau) / P, C = cs[h], S = sn[h]; for (j = 0; j < ne; j++) { C[j] += c * q[j]; S[j] += s * q[j]; } }
    }
    return { mean: mean, cos: cs, sin: sn, w: o.w };
  }
  /* Water that moves with each element when it moves square to itself, kg per metre of its length: rho (CM - 1) pi D²/4 on the part
     below the still water level. */
  function addedMass(mesh, sea, o) {
    o = o || prep(sea);
    var ne = mesh.elems.length, m = new Float64Array(ne), j, ca = o.CM - 1;
    if (!(o.h > 0) || !(o.D > 0) || !(ca > 0)) return m;
    for (j = 0; j < ne; j++) {
      var el = mesh.elems[j]; if (el.dup) continue;
      var wp = wetPart(o, mesh.nodes[el.a], mesh.nodes[el.b], 0, true);
      if (wp) m[j] = o.rho * ca * PI * o.D * o.D / 4 * (wp[1] - wp[0]);
    }
    return m;
  }
  /* Settings as the page keeps them, every value made safe (anything missing or out of range takes its usual value). */
  function clean(q) {
    q = q && typeof q === 'object' ? q : {};
    function num(v, lo, hi, d) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : d; }
    var o = { on: !!q.on, swl: num(q.swl, -1e4, 1e4, 10), bed: num(q.bed, -1e4, 1e4, 0), H: num(q.H, 0, 40, 2), T: num(q.T, 1, 40, 8), cur: num(q.cur, -10, 10, 0),
      dir: q.dir < 0 ? -1 : 1, x0: 0, stretch: q.stretch !== false, D: num(q.D, 0.001, 50, 0.5), mg: num(q.mg, 0, 1, 0), CD: num(q.CD, 0, 5, 0.65), CM: num(q.CM, 0, 5, 1.6), rho: num(q.rho, 100, 2000, 1025) };
    if (!(o.swl > o.bed)) o.bed = o.swl - 10;
    return o;
  }
  return { G: G, clean: clean, waveNumber: waveNumber, prep: prep, eta: eta, flow: flow, elemLoads: elemLoads, total: total, worstPhase: worstPhase, series: series, addedMass: addedMass };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMSea;
