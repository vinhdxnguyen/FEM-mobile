/* Response in time: the page's side of the Newmark steps in the WebAssembly core (core-rs/src/transient.rs).
   The core solves M a + C v + K u = F(t) with C = alpha M + beta K, average acceleration rule: stable for any step, no numerical damping.
   F(t) is a sum of load shapes, each with its own factor in time. One matrix is factored once; a step is one product and one solve.
   A run is taken in slices (steps(n)), so that the page can draw and be stopped between them. */
var FEMDyn = (function () {
  'use strict';
  var WA = typeof FEMW !== 'undefined' ? FEMW : require('./femcore.js');
  var PI = Math.PI;
  /* Rayleigh damping that gives the damping ratio zeta at the two angular frequencies w1 and w2 (and less between them, more outside). */
  function rayleigh(zeta, w1, w2) {
    if (!(zeta > 0) || !(w1 > 0)) return { alpha: 0, beta: 0 };
    if (!(w2 > w1)) w2 = 5 * w1;
    return { alpha: 2 * zeta * w1 * w2 / (w1 + w2), beta: 2 * zeta / (w1 + w2) };
  }
  /* How a load changes in time, as a factor on its size. kind:
     steady   there all along (the run starts from the resting shape under it)
     sudden   put on at once at t = 0 and kept
     ramp     rises evenly over p seconds, then stays
     pulse    half a sine wave lasting p seconds, then nothing
     harmonic sin(2 pi t / p), swinging for good
     Every kind but steady is 0 at t = 0, so a run that starts at rest starts with no acceleration either. */
  function timeFn(kind, p) {
    if (kind === 'sudden') return function (t) { return t > 0 ? 1 : 0; };
    if (kind === 'ramp') return function (t) { return p > 0 ? Math.min(1, t / p) : (t > 0 ? 1 : 0); };
    if (kind === 'pulse') return function (t) { return t < p ? Math.sin(PI * t / p) : 0; };
    if (kind === 'harmonic') return function (t) { return Math.sin(2 * PI * t / p); };
    return function () { return 1; };
  }
  /* A smooth rise from 0 to 1 over tr seconds: waves are let in this way, so that the start does not ring. */
  function easeIn(tr) { return function (t) { return t >= tr ? 1 : 0.5 * (1 - Math.cos(PI * t / tr)); }; }

  /* A run. o: {
       kind 'band' (K, M lower bands, neq, bw) | 'dense' (K, M full, n) | 'm3s' (h: model handle, fix, method, mem, rtol),
       dt, alpha, beta,
       loads [{ shape: Float64Array over the unknowns, f: function (t) }],
       u0 (optional start shape),
       probes [unknown numbers], groups Int32Array (gs unknowns per point, -1 for none), gs,
       every (keep every so many states), maxFrames }
     Gives { ok } or { ok: false, code, at }. */
  function Run(o) {
    var x = WA.x, h, n, k;
    if (o.kind === 'band') { n = o.neq; h = x.tr_band(o.neq, o.bw, WA.put(o.K, 'f64'), WA.put(o.M, 'f64'), o.dt, o.alpha || 0, o.beta || 0); WA.done(); }
    else if (o.kind === 'dense') { n = o.n; h = x.tr_dense(o.n, WA.put(o.K, 'f64'), WA.put(o.M, 'f64'), o.dt, o.alpha || 0, o.beta || 0); WA.done(); }
    else { n = o.fix.length; h = x.tr_m3s(o.h, WA.put(o.fix, 'u8'), o.dt, o.alpha || 0, o.beta || 0, o.method || 0, o.mem || 0, o.rtol || 0); WA.done(); }
    h = Number(h);
    this.ok = h >= 0; this.h = h; this.n = n; this.dt = o.dt; this.step = 0;
    if (!this.ok) { var e = WA.out(2); this.code = o.kind === 'm3s' ? -h : 6; this.at = o.kind === 'm3s' ? e[0] : -1 - h; this.h = -1; return; }
    if (o.kind === 'm3s') { var info = WA.out(2); this.method = info[1]; this.bytes = info[2]; }
    var L = o.loads || [], np = L.length, pats = new Float64Array(np * n);
    for (k = 0; k < np; k++) pats.set(L[k].shape, k * n);
    x.tr_loads(h, np, WA.put(pats, 'f64')); WA.done();
    this.fns = L.map(function (l) { return l.f; });
    var probes = o.probes || [], groups = o.groups || new Int32Array(0), gs = o.gs || 1;
    x.tr_watch(h, WA.put(Uint32Array.from(probes), 'u32'), probes.length, putI32(groups), groups.length / gs, gs, o.every || 0, o.maxFrames || 0); WA.done();
    x.tr_start(h, o.u0 ? WA.put(o.u0, 'f64') : 0, 0, 0); WA.done();
    this.np = np; this.nprobe = probes.length; this.every = o.every || 0;
    this.T = [0]; this.G = [0]; this.P = probes.map(function (q) { return [o.u0 ? o.u0[q] : 0]; });
    if (o.u0 && groups.length) { var g0 = 0; for (k = 0; k < groups.length; k += gs) { var s = 0; for (var c = 0; c < gs; c++) { var q = groups[k + c]; if (q >= 0) s += o.u0[q] * o.u0[q]; } if (s > g0) g0 = s; } this.G[0] = Math.sqrt(g0); }
  }
  function putI32(a) { var p = WA.put(new Uint32Array(a.buffer, a.byteOffset, a.length), 'u32'); return p; }
  /* Take nsteps more steps. False when the core could not go on. Adds to T (times), G (largest movement) and P (one list per probe). */
  Run.prototype.steps = function (nsteps) {
    var np = this.np, tab = new Float64Array(nsteps * np), j, k, w = this.nprobe + 2;
    for (j = 0; j < nsteps; j++) { var t = (this.step + j + 1) * this.dt; for (k = 0; k < np; k++) tab[j * np + k] = this.fns[k](t); }
    var rc = WA.x.tr_run(this.h, nsteps, WA.put(tab, 'f64')); WA.done();
    if (rc) return false;
    var hst = WA.out(0);
    for (j = 0; j < nsteps; j++) { this.T.push((this.step + j + 1) * this.dt); for (k = 0; k < this.nprobe; k++) this.P[k].push(hst[j * w + k]); this.G.push(hst[j * w + this.nprobe]); }
    this.step += nsteps;
    return true;
  };
  /* { u, v, a, step, peak, peakStep, peakGroup, frames, iterations, bytes, method } */
  Run.prototype.state = function () {
    WA.x.tr_state(this.h); var s = WA.out(3);
    return { u: WA.out(0), v: WA.out(1), a: WA.out(2), step: s[0], peak: s[1], peakStep: s[2], peakGroup: s[3], frames: s[4], iterations: s[5], bytes: s[6], method: s[7] };
  };
  /* { u: the state when the movement was largest, env: the largest movement of every point over the run } */
  Run.prototype.peak = function () { WA.x.tr_peak(this.h); return { u: WA.out(0), env: WA.out(1) }; };
  /* Kept state i (the start is 0; then every `every` steps). */
  Run.prototype.frame = function (i) { WA.x.tr_frame(this.h, i); return WA.out(0); };
  Run.prototype.free = function () { if (this.h >= 0) { WA.x.tr_free(this.h); this.h = -1; } };

  /* A sensible plan for a run. T1: the structure's own first period (s). Tl: the shortest period of the loads that matters (s), or 0.
     len: how long to follow (s). cap: most steps. Gives { dt, steps, every, frames }: about 20 steps to the shorter period, stretched to fit the cap. */
  function plan(T1, Tl, len, cap, maxFrames) {
    var Ts = T1 > 0 && Tl > 0 ? Math.min(T1, Tl / 2) : T1 > 0 ? T1 : Tl, dt = Ts / 20;
    cap = cap || 4000; maxFrames = maxFrames || 240;
    var steps = Math.max(20, Math.ceil(len / dt - 1e-9));
    if (steps > cap) { steps = cap; }
    dt = len / steps;
    var every = Math.max(1, Math.ceil(steps / maxFrames));
    return { dt: dt, steps: steps, every: every, frames: Math.floor(steps / every) + 1 };
  }
  /* Response in time of a plate, shell or solid model (FS: the core of core3s.js). fix and F as for its solve; F is the load at full size.
     o: { U (the resting answer under F, worked out here when left out), how ('sudden' | 'ramp' | 'pulse' | 'harmonic'), p (s), len (s), zeta,
          cap (most steps), frameBytes (memory for the kept states), method, mem, rtol }
     The first own period is estimated from the resting shape (Rayleigh's quotient with the masses gathered in the nodes): close when the
     load bends the structure the way it likes to swing, and never too long. It only sets the step and the damping.
     Gives { ok: false, error } or a run: T1, dt, steps, every, len, n (unknowns that move), still (largest movement at rest), node (the watched node),
     go(k), done, T, G, P (the watched node's three movements), state(), frame(i), peak(), free(), solver, bytes. */
  var CODES = [null, 'empty', 'nosupport', 'noload', 'held', 'unstable', 'illcond', 'toobig', 'stopped', null, 'lines'], SOLVER = [null, 'profile', 'sparse', 'cg', 'mixed'];
  function m3s(FS, model, fix, F, o) {
    o = o || {};
    if (FS.hasParts(model)) return { ok: false, error: 'lines', msg: FS.MSG.lines };
    if (model.kind === 'joined') return { ok: false, error: 'joined', msg: FS.MSG.joined };
    var D = FS.dims(model), nd = D.nd, nn = D.nn, nt = nn * nd, i, k, U = o.U;
    if (!U) { var st = FS.solve(model, fix, F, { method: o.method, mem: o.mem }); if (!st.ok) return st; U = st.U; }
    var mF = new Float64Array(nt); FS.weight(model, [1, 0, 0], mF);
    var uf = 0, umu = 0, still = 0, node = 0, free = 0;
    for (i = 0; i < nt; i++) { uf += U[i] * F[i]; if (!fix[i]) free++; }
    for (i = 0; i < nn; i++) { var q = i * nd, m2 = U[q] * U[q] + U[q + 1] * U[q + 1] + U[q + 2] * U[q + 2]; umu += mF[q] * m2; if (m2 > still) { still = m2; node = i; } }
    still = Math.sqrt(still);
    if (!(uf > 0) || !(umu > 0)) return { ok: false, error: 'noload', msg: FS.MSG.noload };
    var w1 = Math.sqrt(uf / umu), T1 = 2 * PI / w1, how = o.how || 'sudden', p = o.p > 0 ? o.p : T1;
    var Tl = how === 'harmonic' ? p : how === 'pulse' ? 2 * p : 0;
    var len = o.len > 0 ? o.len : how === 'harmonic' ? Math.max(8 * p, 5 * T1) : how === 'sudden' ? 5 * T1 : p + 4 * T1;
    var maxF = Math.max(2, Math.min(o.maxFrames || 200, Math.floor((o.frameBytes || 32e6) / (4 * nt))));
    var pl = plan(T1, Tl, len, o.cap || 2000, maxF), zeta = o.zeta >= 0 ? o.zeta : 0.02, rd = rayleigh(zeta, w1, 5 * w1);
    if (o.planOnly) return { ok: true, T1: T1, how: how, p: p, len: pl.steps * pl.dt, steps: pl.steps, dt: pl.dt, every: pl.every, zeta: zeta, still: still, node: node, n: free };
    var groups = new Int32Array(3 * nn);
    for (i = 0; i < nn; i++) for (k = 0; k < 3; k++) groups[3 * i + k] = i * nd + k;
    var run = new Run({ kind: 'm3s', h: FS.handle(model), fix: fix, method: o.method ? SOLVER.indexOf(o.method) : 0, mem: o.mem, rtol: o.rtol, dt: pl.dt, alpha: rd.alpha, beta: rd.beta,
      loads: [{ shape: F, f: timeFn(how, p) }], probes: [node * nd, node * nd + 1, node * nd + 2], groups: groups, gs: 3, every: o.stream ? 0 : pl.every, maxFrames: o.stream ? 0 : pl.frames });   // a streamed run keeps no states: its caller takes them as they come
    if (!run.ok) { var c = CODES[run.code] || 'illcond'; return { ok: false, error: c, msg: FS.MSG[c] }; }
    var R = {
      ok: true, T1: T1, dt: pl.dt, steps: pl.steps, every: pl.every, len: pl.steps * pl.dt, alpha: rd.alpha, beta: rd.beta, zeta: zeta, n: free, still: still, node: node, how: how, p: p,
      solver: SOLVER[run.method], bytes: run.bytes, done: false, failed: false, T: run.T, G: run.G, P: run.P,
      go: function (cnt) { cnt = Math.min(cnt, pl.steps - run.step); if (cnt > 0 && !run.steps(cnt)) { R.failed = true; R.done = true; return false; } R.done = run.step >= pl.steps; return true; },
      step: function () { return run.step; }, state: function () { return run.state(); }, frame: function (fi) { return run.frame(fi); }, peak: function () { return run.peak(); }, free: function () { run.free(); }
    };
    return R;
  }
  /* The same run from start to end for a caller on another thread. post(message, memory to hand over) is called with
       { begin: { solver, bytes } } once the run is set up,
       { frame, step, g, u } for every state to keep as it is reached (u: the movements in single precision; frame 0 is the start), and
       { step, g } a few times a second in between (g: the largest movement at that step).
     Nothing is kept here, so the states are in memory once, with the caller. Gives the closing message:
     { ok, G, P, peak, peakStep, frames, iterations, bytes, solver, u (the state of the largest movement), env } or { ok: false, error, msg }. */
  function m3sStream(FS, model, fix, F, o, post) {
    var q = {}, k; for (k in o) q[k] = o[k]; q.stream = true; q.planOnly = false;
    var run = m3s(FS, model, fix, F, q);
    if (!run.ok) return { ok: false, error: run.error, msg: run.msg };
    post({ begin: { solver: run.solver, bytes: run.bytes } });
    var st = 0, cnt = 1, nf = 0, last = Date.now();
    function keep() { var u = new Float32Array(run.state().u); post({ frame: nf++, step: st, g: run.G[st], u: u }, [u.buffer]); last = Date.now(); }
    keep();
    while (!run.done) {
      var take = Math.min(cnt, run.every - st % run.every, run.steps - st), t0 = Date.now();
      if (!run.go(take)) break;
      var ms = Date.now() - t0; st = run.step();
      if (st % run.every === 0) keep(); else if (Date.now() - last > 150) { post({ step: st, g: run.G[st] }); last = Date.now(); }
      cnt = Math.max(1, Math.min(400, Math.round(take * 50 / Math.max(ms, 1))));   // pieces of about 50 ms
    }
    if (run.failed) { run.free(); return { ok: false, error: 'illcond', msg: FS.MSG.illcond, step: st }; }
    var s = run.state(), pk = run.peak(), out = { ok: true, G: Float64Array.from(run.G), P: run.P.map(function (a) { return Float64Array.from(a); }), peak: s.peak, peakStep: s.peakStep, frames: nf,
      iterations: s.iterations, bytes: s.bytes, solver: run.solver, u: pk.u, env: new Float32Array(pk.env) };
    run.free();
    return out;
  }
  /* The page's side of such a run: it is made from the plan (m3s with planOnly), fed the messages as they come, and then reads like a run made here.
     feed(message) takes a progress message, end(closing message) the last one. */
  function remote(pl) {
    var fr = [], st = 0, fin = null, R = {
      ok: true, far: true, T1: pl.T1, dt: pl.dt, steps: pl.steps, every: pl.every, len: pl.len, zeta: pl.zeta, n: pl.n, still: pl.still, node: pl.node, how: pl.how, p: pl.p,
      solver: '', bytes: 0, done: false, failed: false, T: [0], G: [0], P: [],
      feed: function (m) {
        if (m.begin) { R.solver = m.begin.solver; R.bytes = m.begin.bytes; }
        if (m.frame !== undefined) fr[m.frame] = m.u;
        if (m.step !== undefined && m.step >= st) { st = m.step; R.G[st] = m.g; }
      },
      end: function (r) {
        var i; fin = r; st = pl.steps; R.G = Array.prototype.slice.call(r.G); R.P = r.P; R.T = []; for (i = 0; i <= pl.steps; i++) R.T.push(i * pl.dt);
        R.solver = r.solver; R.bytes = r.bytes; R.done = true;
      },
      go: function () { return true; },
      step: function () { return st; },
      state: function () { return { step: st, peak: fin ? fin.peak : 0, peakStep: fin ? fin.peakStep : 0, frames: fr.length, iterations: fin ? fin.iterations : 0, bytes: R.bytes }; },
      frame: function (i) { return fr[i]; },
      peak: function () { return { u: fin.u, env: fin.env }; },
      free: function () { fr = []; fin = null; }
    };
    return R;
  }
  return { Run: Run, rayleigh: rayleigh, timeFn: timeFn, easeIn: easeIn, plan: plan, m3s: m3s, m3sStream: m3sStream, remote: remote };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMDyn;
