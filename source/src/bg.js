/* FEM Sketch background solving: runs the long calculations on a second thread (a Web Worker), so the screen keeps
   answering to touch while a model is solved. The page stays one file: the worker is started from the text of the
   calculation scripts that are already on the page (the script elements named in CORE), and it is handed the WebAssembly
   core already compiled, so nothing is downloaded and nothing is stored twice.
   Large arrays go across by handing their memory over (no copy). Stopping a job ends the worker, which also gives its
   memory back; the next job starts a new one. A worker is also ended after a large job and after a minute without work,
   so its memory does not stay taken. Where a worker cannot be started the callers fall back to solving on the
   page's own thread, as before. */
var FEMBG = (function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  var CORE = ['femCoreA', 'femCoreB', 'femCoreC'];   // the script elements with the calculation code, in loading order
  var START = 4000;       // ms a new worker has to answer before the page gives up on workers and solves on its own thread
  var KEEP = 32 << 20;    // a worker whose core memory has grown past this is ended after its job, so the memory goes back to the phone
  var IDLE = 60000;       // ms after its last job that a smaller worker is ended too; the next job starts a new one in a moment
  var eye = null;         // who is told what the jobs take while they run (meter.js), see watch below
  var w = null, gen = 0, ready = false, dead = false, job = null, seq = 0, startTimer = 0, idleTimer = 0, sentBytes = false, hid = false, why = '';

  /* ---------- the worker's side: this function's text is run inside the worker, after the calculation scripts ---------- */
  function workerSide(self, W, FEM, FEM3, FEMS, FEMDyn, FEMHeat) {
    var curS = null, pid = 0, last = 0, lastStage = -1, told = 0;
    /* what the job takes so far: told with every sign of progress, and as soon as the core has had to take a few per cent more memory */
    function tell() { var q = W.meter(); told = q.held; q.t = 'm'; q.id = pid; self.postMessage(q); }
    W.onGrow = function () { if (W.x.memory.buffer.byteLength > 1.03 * told) tell(); };
    function pass(msg, tr) { msg.t = 'p'; msg.id = pid; self.postMessage(msg, tr || []); tell(); }   // a piece of a run in time
    /* progress from the core: 1 setting up, 2 factorising (value: share done), 3 iterating (value: steps). Passed on a few times a second at most. */
    W.onProgress = function (stage, value) {
      var now = Date.now();
      if (stage !== lastStage || now - last >= 120) { lastStage = stage; last = now; self.postMessage({ t: 'p', id: pid, stage: stage, value: value }); tell(); }
      return true;
    };
    function modelS(d) {   // the model's arrays come only when they have changed; the materials come every time
      if (d.model) curS = d.model;
      if (!curS) throw new Error('no model');
      curS.mat = d.mat; curS.kd = d.kd;
      return curS;
    }
    var JOBS = {
      /* plates, shells and solids: own weight, the solve, and the values at the element centres */
      solveS: function (d) {
        var m = modelS(d), t0 = Date.now(), res, cen = null, th = null, tr = [d.fix.buffer, d.F.buffer];
        if (d.g) FEMS.weight(m, d.g, d.F);
        if (d.heat) { th = FEMHeat.load(m, d.heat, d.F); if (!th.ok) return { r: { res: th } }; tr.push(th.T.buffer, th.cen.buffer); }   // the temperatures first: they are a load
        res = FEMS.solve(m, d.fix, d.F, d.opt || undefined); res.ms = Date.now() - t0;
        if (res.ok) { cen = FEMS.centres(m, res.U); tr.push(res.U.buffer, res.R.buffer, cen.buffer); }
        return { r: { res: res, cen: cen, fix: d.fix, F: d.F, th: th }, tr: tr };
      },
      /* temperatures at rest, with the heat flow at the element centres */
      heatS: function (d) {
        var res = FEMHeat.steady(modelS(d), d.hc, d.opt || undefined);
        return { r: { res: res }, tr: res.ok ? [res.T.buffer, res.R.buffer, res.flux.buffer, res.cap.buffer] : [] };
      },
      /* temperatures in time: the plan and the kept states come as progress while it runs (see stream in heat.js) */
      heatTimeS: function (d) {
        var r = FEMHeat.stream(modelS(d), d.hc, d.opt, pass);
        return { r: r, tr: r.ok ? [r.lo.buffer, r.hi.buffer, r.T.buffer] : [] };
      },
      /* their vibration modes: the shapes come back as one block, in single precision */
      modesS: function (d) {
        var m = modelS(d), t0 = Date.now(), st = FEMS.modesBegin(m, d.fix, d.want, d.opt || undefined), r;
        if (!st.ok) return { r: { res: st } };
        do {
          r = FEMS.modesRound(st);
          if (r === 'illcond') return { r: { res: { ok: false, error: 'illcond', msg: FEMS.MSG.illcond } } };
          pass({ round: st.it });
        } while (!r);
        r = FEMS.modesEnd(st, true); r.ms = Date.now() - t0;
        var nt = r.modes.length ? r.modes[0].shape.length : 0;
        r.modes.forEach(function (q) { q.shape = null; });   // the page makes its views on the block again
        return { r: { res: r, nt: nt }, tr: [r.shapes.buffer] };
      },
      /* their response in time: the kept states come as progress while it runs (see m3sStream in dyn.js), the histories and the peak at the end */
      timeS: function (d) {
        var m = modelS(d), r = FEMDyn.m3sStream(FEMS, m, d.fix, d.F, d.opt, pass);
        return { r: r, tr: r.ok ? [r.G.buffer, r.u.buffer, r.env.buffer] : [] };
      },
      /* any other calculation whose values and result are plain data: lib 'FEM' (2D frames) or 'FEM3' (the floater) */
      call: function (d) {
        var lib = d.lib === 'FEM' ? FEM : d.lib === 'FEM3' ? FEM3 : null;
        if (!lib || typeof lib[d.fn] !== 'function') throw new Error('no such calculation');
        var r = lib[d.fn].apply(null, d.args || []), out = r, i;
        if (d.pick && r) { out = {}; for (i = 0; i < d.pick.length; i++) if (r[d.pick[i]] !== undefined) out[d.pick[i]] = r[d.pick[i]]; }   // only the parts the page asked for come back
        return { r: out };
      }
    };
    self.onmessage = function (e) {
      var d = e.data, o;
      if (!d || d.t !== 'job') return;
      pid = d.id; last = 0; lastStage = -1; told = 0; W.restart();
      try { o = JOBS[d.kind](d); tell(); self.postMessage({ t: 'done', id: d.id, r: o.r, mem: W.x.memory.buffer.byteLength }, o.tr || []); }
      catch (x) { self.postMessage({ t: 'err', id: d.id, msg: String((x && x.message) || x) }); }
    };
    self.postMessage({ t: 'ready', held: W.x.memory.buffer.byteLength });
  }

  function can() {
    return !dead && typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' &&
      typeof FEMW !== 'undefined' && !!FEMW.mod;
  }
  function source() {
    var parts = [], i, el;
    for (i = 0; i < CORE.length; i++) { el = document.getElementById(CORE[i]); if (!el || !el.textContent) return ''; parts.push(el.textContent); }
    /* the first message brings the compiled core (or its bytes); the scripts then load exactly as they do on the page */
    return 'self.onmessageerror=function(){self.postMessage({t:"bytes"});};\n' +
      'self.onmessage=function(e){if(!e.data||!e.data.core){self.postMessage({t:"bytes"});return;}self.onmessage=null;var FEMCORE_MOD=e.data.core;try{\n' +
      parts.join('\n;\n') + '\n;(' + workerSide.toString() + ')(self,FEMW,typeof FEM!=="undefined"?FEM:null,typeof FEM3!=="undefined"?FEM3:null,typeof FEMS!=="undefined"?FEMS:null,typeof FEMDyn!=="undefined"?FEMDyn:null,typeof FEMHeat!=="undefined"?FEMHeat:null);\n' +
      '}catch(x){self.postMessage({t:"fail",msg:String((x&&x.message)||x)});}};';
  }
  function drop() {
    if (w) { w.onmessage = w.onerror = null; try { w.terminate(); } catch (x) { /* already gone */ } w = null; }
    ready = false; clearTimeout(startTimer); clearTimeout(idleTimer);
    if (eye) eye.holds(0);
  }
  /* workers do not work here: every job from now on runs on the page's own thread */
  function giveUp(reason) {
    var j = job; dead = true; job = null; drop(); why = reason || 'no answer';
    if (window.console && console.warn) console.warn('Solving stays on the page: the background worker could not be used (' + why + ').');
    if (j) { if (eye) eye.end(''); j.done({ nostart: true }); }   // not a run after all: the page does it
  }
  function fault(msg) {   // after a fault the core's state in the worker cannot be trusted, so the worker goes
    var j = job; job = null; drop();
    if (j) { if (eye) eye.end('failed'); j.done({ error: msg || 'worker fault' }); }
  }
  function start() {
    var src = source(), url, me;
    if (!src) { dead = true; return false; }
    try {
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      try { me = new Worker(url); } finally { setTimeout(function () { try { URL.revokeObjectURL(url); } catch (x) { /* nothing to free */ } }, 30000); }
    } catch (x) { dead = true; return false; }
    w = me; gen++; ready = false; sentBytes = false;
    me.onmessage = function (e) {
      var d = e.data, j;
      if (me !== w || !d) return;
      if (d.t === 'ready') { ready = true; clearTimeout(startTimer); if (eye) eye.holds(d.held); if (job && !job.sent) send(job); }
      else if (d.t === 'bytes') { if (sentBytes) giveUp('the core could not be passed on'); else { sentBytes = true; try { me.postMessage({ core: FEMW.bytes() }); } catch (x) { giveUp('the core could not be passed on'); } } }   // this browser cannot pass the compiled core on
      else if (d.t === 'fail') giveUp(d.msg);
      else if (d.t === 'm') { if (eye && job && job.id === d.id) eye.take(d); }
      else if (d.t === 'p') { if (job && job.id === d.id && job.prog) job.prog(d); }
      else if (d.t === 'err') { if (job && job.id === d.id) fault(d.msg); }
      else if (d.t === 'done') {
        j = job; if (!j || j.id !== d.id) return;
        job = null; if (eye) eye.end(lost(d.r) ? 'failed' : 'done');
        if (d.mem > KEEP || document.hidden) drop(); else idleTimer = setTimeout(function () { if (me === w && !job) drop(); }, IDLE);
        j.done(null, d.r, { mem: d.mem });
      }
    };
    me.onerror = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      if (me !== w) return;
      if (ready) fault(e && e.message); else giveUp(e && e.message);
    };
    /* a page that was in the background meanwhile had its timers and its worker held up together, so it gets a second wait */
    hid = !!document.hidden;
    (function arm() { startTimer = setTimeout(function () { if (me !== w || ready) return; if (hid || document.hidden) { hid = false; arm(); } else giveUp(); }, START); })();
    try { me.postMessage({ core: FEMW.mod }); }
    catch (x) { sentBytes = true; try { me.postMessage({ core: FEMW.bytes() }); } catch (y) { dead = true; drop(); return false; } }
    return true;
  }
  function send(j) {
    var o, m, k;
    j.sent = true;
    try {
      o = j.build(gen); m = { t: 'job', id: j.id };
      for (k in o.m) m[k] = o.m[k];
      if (eye) eye.kind(m.kind);
      w.postMessage(m, o.tr || []);
    } catch (x) {
      if (job === j) job = null;
      drop(); if (eye) eye.end('failed');
      setTimeout(function () { j.done({ error: String((x && x.message) || x) }); }, 0);
    }
  }
  /* Start a job. build(gen) gives { m: the message, tr: the memory to hand over }; gen changes whenever the worker is a new one,
     so the caller knows what it still holds. done(err, result, { mem: the worker's core memory in bytes }) is called once: err.nostart means no worker could be started
     (do the work on the page instead), err.error is a fault in the calculation, err.stopped that another job took its place. prog(p) brings progress.
     Returns { stop() }, or null when workers are not available here. One job runs at a time: a new one takes the place of the one under way. */
  function run(build, done, prog) {
    if (!can()) return null;
    if (job) { var old = job; stop(); setTimeout(function () { old.done({ stopped: true }); }, 0); }
    if (!w && !start()) return null;
    clearTimeout(idleTimer);
    var j = { id: ++seq, build: build, done: done, prog: prog, sent: false };
    job = j; if (eye) eye.begin();
    if (ready) send(j);
    return { stop: function () { if (job === j) stop(); } };
  }
  function stop() { var was = !!job; job = null; drop(); if (was && eye) eye.end('stopped'); }
  /* a job that came back without an answer: its result, or the part of it that says so, has ok: false */
  function lost(r) { return !!r && (r.ok === false || (!!r.res && r.res.ok === false)); }
  /* a page in the background keeps no idle worker */
  document.addEventListener('visibilitychange', function () { if (document.hidden) { hid = true; if (!job) drop(); } });

  return { run: run, can: can, stop: stop,
    /* watch({ begin(), kind(name of the job), take({ held, most, ops, ms }), end('done' | 'failed' | 'stopped', or '' when the page does the job after all),
       holds(bytes the worker holds, 0 when it is gone) }) */
    watch: function (o) { eye = o; }, busy: function () { return !!job; }, info: function () { return { alive: !!w, ready: ready, gen: gen, dead: dead, why: why }; },
    tune: function (o) { if (o.keep !== undefined) KEEP = o.keep; if (o.idle !== undefined) IDLE = o.idle; if (o.start !== undefined) START = o.start; } };   // for the tests
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMBG;
