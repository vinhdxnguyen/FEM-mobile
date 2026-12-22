/* FEM Sketch heat: temperatures in the plates, shells and solids of core3s.js, at rest and in time, and what a temperature
   field does to the structure (the thermal load of a stress solve). One unknown per node. The numbers are worked out in the
   WebAssembly core (core-rs/src/heat.rs); this file passes the work on. No DOM, so it also runs on the second thread.
   Units inside: metres, seconds, watts, joules, degrees (C or K: only differences and the fluid temperatures matter).

   hc, the heat side of a model:
     mats   four numbers per material: conductivity k (W/m K), density x specific heat (J/m3 K), thickness (m, shells), heat made inside (W/m3)
     emat   the material of every element, where it is not the model's own (layered plates have one for each laminate)
     fix    Uint8Array(nn): 1 where the temperature is held;  Td  Float64Array(nn): the held temperatures
     pn     Uint32Array(4 per piece): the nodes of each piece of surface where heat crosses (two used for a shell edge)
     pv     Float64Array(4 per piece): nodes used (2 or 4), film coefficient h (W/m2 K), heat in per area h*Tfluid + q (W/m2), width (m, edges) */
var FEMHeat = (function () {
  'use strict';
  var W = typeof FEMW !== 'undefined' ? FEMW : require('./femcore.js');
  var FS = typeof FEMS !== 'undefined' ? FEMS : require('./core3s.js');
  var MEM = 1.2e9;
  var CODE = [null, 'empty', 'nolevel', 'noload', 'held', 'unstable', 'illcond', 'toobig', 'stopped', 'badelem'];
  var SOLVER = [null, 'profile', 'sparse', 'cg'];
  var MSG = {
    nolevel: 'Nothing sets the level of the temperature yet. Hold a temperature on an edge or face, or let one cool to a fluid.',
    illcond: 'The temperatures could not be worked out: the heat values of this model are too far apart for the solver.',
    toobig: 'This model is too large for the memory at hand. Use a coarser mesh.',
    stopped: 'Stopped.',
    badelem: 'An element of the mesh is turned inside out or has no size, so the temperatures cannot be worked out.',
    empty: 'There is no model to work on.'
  };
  function fail(code) { var c = CODE[code] || 'illcond'; return { ok: false, error: c, msg: MSG[c] || MSG.illcond }; }
  function meth(o) { return o && o.method ? Math.max(0, SOLVER.indexOf(o.method)) : 0; }
  /* Beams, rods, springs, links and the things on single nodes carry no heat and do not grow with it yet: a model that has them is turned away, not half worked out. */
  function lined(model) { return FS.hasParts(model) ? { ok: false, error: 'lines', msg: FS.MSG.lines } : model.kind === 'joined' ? { ok: false, error: 'joined', msg: FS.MSG.joined } : null; }
  /* the core's copy of the heat model; free it with W.x.ht_free */
  function make(model, hc, mats, pv) {
    var D = FS.dims(model), m = mats || hc.mats, em = hc.emat || model.emat;
    var h = W.x.ht_new(model.kind === 'shell' ? 0 : 1, D.nn, D.ne, W.put(model.X, 'f64'), W.put(model.conn, 'u32'), em ? W.put(em, 'u32') : 0, m.length / 4, W.put(m, 'f64'));
    W.done();
    var np = hc.pn ? hc.pn.length / 4 : 0, dropped = 0;
    if (np) { dropped = W.x.ht_surf(h, np, W.put(hc.pn, 'u32'), W.put(pv || hc.pv, 'f64')); W.done(); }
    return { h: h, nn: D.nn, ne: D.ne, dropped: dropped };
  }
  /* Temperatures at rest. Gives { ok, T, R (heat to put in at each held node to hold it, W; minus: taken out), flux (W/m2 at the element
     centres, three each), cap (J/K gathered at each node), n, solver, iterations, bytes, ms } or { ok: false, error, msg }. */
  function steady(model, hc, opt) {
    var no = lined(model); if (no) return no;
    var t0 = Date.now(), M = make(model, hc), o = opt || {};
    var code = W.x.ht_solve(M.h, W.put(hc.fix, 'u8'), W.put(hc.Td, 'f64'), meth(o), o.mem || MEM, o.rtol || 0); W.done();
    if (code) { W.x.ht_free(M.h); return fail(code); }
    var T = W.out(0), R = W.out(1), s = W.out(2);
    W.x.ht_flux(M.h, W.put(T, 'f64')); W.done();
    var flux = W.out(0), cap = W.out(1);
    W.x.ht_free(M.h);
    return { ok: true, T: T, R: R, flux: flux, cap: cap, residual: s[0], n: s[1], solver: SOLVER[s[2]], iterations: s[3], bytes: s[4], dropped: M.dropped, ms: Date.now() - t0 };
  }
  /* How long the model takes to settle: the time in which the slowest pattern of temperature falls to 1/e (s).
     It is read from one solve with the heat capacity as the heat input (one step of inverse iteration from an even field),
     which lands within a few per cent for the shapes tried. Without anything that sets the level there is no such time,
     and the time for heat to cross the model is given instead. */
  function settle(model, hc, opt) {
    var no = lined(model); if (no) return no;
    var D = FS.dims(model), i, o = opt || {}, level = false, X = model.X;
    for (i = 0; i < D.nn && !level; i++) if (hc.fix[i]) level = true;
    if (hc.pv) for (i = 0; i < hc.pv.length && !level; i += 4) if (hc.pv[i + 1] > 0) level = true;
    if (level) {
      var mats = Float64Array.from(hc.mats), pv = hc.pv ? Float64Array.from(hc.pv) : null;
      for (i = 0; i < mats.length; i += 4) mats[i + 3] = mats[i + 1];
      if (pv) for (i = 0; i < pv.length; i += 4) pv[i + 2] = 0;
      var M = make(model, hc, mats, pv);
      var code = W.x.ht_solve(M.h, W.put(hc.fix, 'u8'), W.put(new Float64Array(D.nn), 'f64'), meth(o), o.mem || MEM, o.rtol || 0); W.done();
      if (code) { W.x.ht_free(M.h); return fail(code); }
      var psi = W.out(0); W.x.ht_flux(M.h, W.put(psi, 'f64')); W.done();
      var cap = W.out(1), a = 0, b = 0; W.x.ht_free(M.h);
      for (i = 0; i < D.nn; i++) if (!hc.fix[i]) { a += cap[i] * psi[i]; b += cap[i] * psi[i] * psi[i]; }
      if (a > 0 && b > 0) return { ok: true, tau: b / a, level: true };
    }
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], k;
    for (i = 0; i < X.length; i++) { k = i % 3; if (X[i] < lo[k]) lo[k] = X[i]; if (X[i] > hi[k]) hi[k] = X[i]; }
    var L = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), diff = hc.mats[0] / hc.mats[1];
    return { ok: true, tau: L * L / (Math.PI * Math.PI * diff), level: false };
  }
  /* The plan of a run in time. o: { tau (from settle, worked out here when left out), len (s; 5 tau when left out), steps (200),
     maxFrames (101), frameBytes (32e6) }. Gives { ok, tau, level, len, steps, dt, every, frames, n }. */
  function plan(model, hc, o) {
    o = o || {};
    var D = FS.dims(model), st = o.tau > 0 ? { ok: true, tau: o.tau, level: o.level !== false } : settle(model, hc, o), i, n = 0;
    if (!st.ok) return st;
    for (i = 0; i < D.nn; i++) if (!hc.fix[i]) n++;
    var len = o.len > 0 ? o.len : 5 * st.tau, steps = Math.max(10, Math.min(5000, Math.round(o.steps > 0 ? o.steps : 200)));
    var maxF = Math.max(2, Math.min(o.maxFrames || 101, Math.floor((o.frameBytes || 32e6) / (4 * D.nn))));
    var every = Math.max(1, Math.ceil(steps / (maxF - 1)));
    steps = every * Math.ceil(steps / every);
    return { ok: true, tau: st.tau, level: st.level, len: len, steps: steps, dt: len / steps, every: every, frames: steps / every + 1, n: n };
  }
  function startField(nn, T0) { var a = new Float64Array(nn), i; if (typeof T0 === 'number') a.fill(T0); else if (T0) for (i = 0; i < nn; i++) a[i] = T0[i]; return a; }
  /* A run in time from the temperatures T0 (a number, or one per node). The heat inputs and held temperatures of hc are put on at
     the first instant and stay. o as for plan, and: theta (1: backward Euler, never overshoots; 0.5: trapezoidal, finer but can
     ripple after a sudden change), probes (nodes to list at every step), keep (false: keep no states here), method, mem, rtol.
     Gives { ok: false, error, msg } or a run: dt, steps, every, len, tau, n, solver, bytes, lo and hi (lowest and highest temperature
     at every step), P (one list per probe), go(k), step(), done, state(), frame(i), free(). */
  function run(model, hc, o) {
    o = o || {};
    var pl = plan(model, hc, o); if (!pl.ok) return pl;
    var M = make(model, hc), theta = o.theta > 0 && o.theta <= 1 ? o.theta : 1, x = W.x;
    var t = Number(x.ht_run_new(M.h, W.put(hc.fix, 'u8'), W.put(hc.Td, 'f64'), pl.dt, theta, meth(o), o.mem || MEM, o.rtol || 0)); W.done();
    if (t < 0) { x.ht_free(M.h); return fail(-t); }
    var info = W.out(2), probes = Uint32Array.from(o.probes || []), np = probes.length, T0 = startField(M.nn, o.T0), keep = o.keep !== false, i, st = 0;
    x.ht_start(t, W.put(probes, 'u32'), np, keep ? pl.every : 0, keep ? pl.frames : 0, W.put(T0, 'f64')); W.done();
    var lo0 = Infinity, hi0 = -Infinity;
    for (i = 0; i < M.nn; i++) { var v = hc.fix[i] ? hc.Td[i] : T0[i]; if (v < lo0) lo0 = v; if (v > hi0) hi0 = v; }
    var R = {
      ok: true, dt: pl.dt, steps: pl.steps, every: pl.every, len: pl.len, tau: pl.tau, level: pl.level, n: pl.n, theta: theta, solver: SOLVER[info[1]], bytes: info[2], done: false, failed: false,
      lo: [lo0], hi: [hi0], P: Array.from(probes).map(function (q) { return [hc.fix[q] ? hc.Td[q] : T0[q]]; }), probes: Array.from(probes),
      go: function (cnt) {
        cnt = Math.min(cnt, pl.steps - st);
        if (cnt > 0) {
          if (x.ht_run(t, cnt)) { R.failed = true; R.done = true; return false; }
          var h = W.out(0), w = np + 2, j, k;
          for (j = 0; j < cnt; j++) { for (k = 0; k < np; k++) R.P[k].push(h[j * w + k]); R.lo.push(h[j * w + np]); R.hi.push(h[j * w + np + 1]); }
          st += cnt;
        }
        R.done = st >= pl.steps; return true;
      },
      step: function () { return st; },
      state: function () { x.ht_state(t); var s = W.out(1); R.solver = SOLVER[s[4]] || R.solver; R.bytes = s[3]; return { T: W.out(0), step: s[0], frames: s[1], iterations: s[2], bytes: s[3] }; },   // a run on a solid may move to the factor after three steps
      frame: function (fi) { x.ht_frame(t, fi); return Float32Array.from(W.out(0)); },
      free: function () { if (t >= 0) { x.ht_run_free(t); x.ht_free(M.h); t = -1; } }
    };
    return R;
  }
  /* The same run from start to end for a caller on another thread. post(message, memory to hand over) is called with
       { begin: { solver, bytes, and the plan: dt, steps, every, len, tau, level, n } } once the run is set up,
       { frame, step, lo, hi, u } for every state to keep as it is reached (u: the temperatures in single precision; frame 0 is the start), and
       { step, lo, hi } a few times a second in between.
     Nothing is kept here, so the states are in memory once, with the caller.
     Gives the closing message { ok, lo, hi, P, frames, iterations, bytes, solver, T (the last state) } or { ok: false, error, msg }. */
  function stream(model, hc, o, post) {
    var q = {}, k; for (k in o) q[k] = o[k]; q.keep = false;
    var r = run(model, hc, q);
    if (!r.ok) return { ok: false, error: r.error, msg: r.msg };
    post({ begin: { solver: r.solver, bytes: r.bytes, dt: r.dt, steps: r.steps, every: r.every, len: r.len, tau: r.tau, level: r.level, n: r.n } });
    var st = 0, cnt = 1, nf = 0, last = Date.now();
    function keepNow() { var u = new Float32Array(r.state().T); post({ frame: nf++, step: st, lo: r.lo[st], hi: r.hi[st], u: u }, [u.buffer]); last = Date.now(); }
    keepNow();
    while (!r.done) {
      var take = Math.min(cnt, r.every - st % r.every, r.steps - st), t0 = Date.now();
      if (!r.go(take)) break;
      var ms = Date.now() - t0; st = r.step();
      if (st % r.every === 0) keepNow(); else if (Date.now() - last > 150) { post({ step: st, lo: r.lo[st], hi: r.hi[st] }); last = Date.now(); }
      cnt = Math.max(1, Math.min(400, Math.round(take * 50 / Math.max(ms, 1))));   // pieces of about 50 ms
    }
    if (r.failed) { r.free(); return { ok: false, error: 'illcond', msg: MSG.illcond, step: st }; }
    var s = r.state(), out = { ok: true, lo: Float64Array.from(r.lo), hi: Float64Array.from(r.hi), P: r.P.map(function (a) { return Float64Array.from(a); }), frames: nf, iterations: s.iterations, bytes: s.bytes, solver: r.solver, T: s.T };
    r.free();
    return out;
  }
  /* The page's side of such a run: made from the plan, fed the messages as they come, and then read like a run made here. */
  function remote(pl, probes) {
    var fr = [], st = 0, fin = null, R = {
      ok: true, far: true, dt: pl.dt, steps: pl.steps, every: pl.every, len: pl.len, tau: pl.tau, level: pl.level, n: pl.n, solver: '', bytes: 0, done: false, failed: false, lo: [], hi: [], P: [], probes: probes || [],
      feed: function (m) {
        if (m.begin) { R.solver = m.begin.solver; R.bytes = m.begin.bytes; }
        if (m.frame !== undefined) fr[m.frame] = m.u;
        if (m.step !== undefined && m.step >= st) { st = m.step; R.lo[st] = m.lo; R.hi[st] = m.hi; }
      },
      end: function (r) { fin = r; st = pl.steps; R.lo = Array.prototype.slice.call(r.lo); R.hi = Array.prototype.slice.call(r.hi); R.P = r.P; R.solver = r.solver; R.bytes = r.bytes; R.done = true; },
      go: function () { return true; },
      step: function () { return st; },
      state: function () { return { T: fin ? fin.T : null, step: st, frames: fr.length, iterations: fin ? fin.iterations : 0, bytes: R.bytes }; },
      frame: function (i) { return fr[i]; },
      free: function () { fr = []; fin = null; }
    };
    return R;
  }
  /* What the temperatures do to the structure. alpha: the expansion per degree of every material; dT: every node's temperature
     above the one at which the structure is free of stress. Gives { F: forces over all the unknowns of the model, to add to its loads,
     cen: what to take off the centre values of FEMS.centres afterwards (six per element) }. A shell takes the temperature of its
     middle surface: it stretches, and does not bend from a difference between its two faces. */
  function thermal(model, alpha, dT) {
    var h = FS.handle(model);
    W.x.m3s_thermal(h, W.put(alpha, 'f64'), alpha.length, W.put(dT, 'f64')); W.done();
    return { F: W.out(0), cen: W.out(1) };
  }
  /* The temperatures as a load on the stress solve. hd: { t0 (free of stress at this temperature), alpha (per material), and one of
     T (temperatures given), even (one temperature everywhere) or hc (work them out at rest) }. Adds the forces to Fv.
     Gives { ok, T, cen, t0, even, given, ms } or the failure of the heat solve. */
  function load(model, hd, Fv, opt) {
    var no = lined(model); if (no) return no;
    var nn = FS.dims(model).nn, T = hd.T, t0 = Date.now(), i, st = null;
    if (!T && hd.even !== undefined) { T = new Float64Array(nn); T.fill(hd.even); }
    if (!T) { st = steady(model, hd.hc, opt); if (!st.ok) return st; T = st.T; }
    var dT = new Float64Array(nn); for (i = 0; i < nn; i++) dT[i] = T[i] - hd.t0;
    var th = thermal(model, hd.alpha, dT);
    for (i = 0; i < Fv.length; i++) Fv[i] += th.F[i];
    return { ok: true, T: T, cen: th.cen, t0: hd.t0, even: hd.even !== undefined && !hd.T, given: !!hd.T, ms: Date.now() - t0 };
  }
  return { load: load, steady: steady, settle: settle, plan: plan, run: run, stream: stream, remote: remote, thermal: thermal, MSG: MSG };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMHeat;
