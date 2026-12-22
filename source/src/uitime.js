/* Response in time on the phone screen: the sheet where a run is set up, the bar that follows it, and the chart of what came out.
   It serves the 2D sketch (loads, or a wave passing through) and plates, shells and solids (their loads coming on in time).
   A run on plates, shells and solids goes on the second thread (bg.js) where the browser has one; otherwise, and on the sketch,
   it goes in short pieces on timers. Either way the screen stays alive, shows the structure moving and can be stopped. */
var FEMTime = (function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var PI = Math.PI;
  var HOW = [['sudden', 'At once', 'The whole load is put on at the first instant and stays.', ''],
             ['ramp', 'Rising', 'The load grows evenly from nothing to its full size, then stays.', 'Rises over'],
             ['pulse', 'Pulse', 'The load swells to its full size and dies away again, as one push.', 'Lasts'],
             ['harmonic', 'Swinging', 'The load swings back and forth between plus and minus its full size.', 'One swing takes']];
  var O = { how: 'sudden', ps: {}, len: 0, zeta: 2 };   // what was last chosen, kept while the page is open
  var T = null, cur = '', planNow = null, jobNo = 0, playTimer = 0, pending = '';
  function baseOf(name) { return T && T.scr === name ? T.base : SCR[name].base(); }
  function clock() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function num(v, n) { if (!isFinite(v)) return '-'; if (v === 0) return '0'; var s = (+v.toPrecision(n || 3)).toString(); return /e/.test(s) ? (+v.toPrecision(n || 3)).toExponential((n || 3) - 1) : s; }
  function secs(t) { return t < 0.0995 ? num(t * 1000) + ' ms' : num(t) + ' s'; }
  function grp(v) { return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function howOf(id) { for (var i = 0; i < HOW.length; i++) if (HOW[i][0] === id) return HOW[i]; return HOW[0]; }

  /* ---------- the two screens ---------- */
  var SCR = {
    '2d': {
      row: 'oResult', x: function () { return window.FEMSketch && window.FEMSketch.x; },
      ready: function () { var k = window.FEMSketch; return !!(k && k.ui.mode === 'result' && k.ui.result); },
      base: function () { var k = window.FEMSketch; return k && k.ui.result && !k.ui.result.timeNote ? k.ui.result : null; },
      wave: function () { var b = baseOf('2d'); return !!(b && b.sea && (b.sea.fx || b.sea.fy || b.sea.m)); },   // the water is on and reaches a member
      opts: function (o) { var q = { len: o.len, zeta: o.zeta, planOnly: o.planOnly }; if (!this.wave()) { q.how = o.how; q.p = o.p; } return q; },
      make: function (base, o) { return FEM.timeRun(this.x().model(), this.opts(o)); },
      fmt: function (v) { return this.x().fmtU(v); },
      toast: function (m, kind, ms) { this.x().toast(m, null, null, kind || '', ms || 5000); },
      hideToast: function () { this.x().hideToast(); },
      frame: function (t, fi, o) { var p = t.run.picture(fi); this.put(t, p, o); },
      peak: function (t, o) { var p = t.run.peakPicture(); if (o.rescale) this.x().scaleTo(t.top, p.diag); this.put(t, p, o); },
      put: function (t, p, o) { p.span = t.span; p.timeNote = o.note; this.x().show(p); },
      /* the range of every result over the whole run, so the colours and the peak mean the same in every state */
      spans: function (t) {
        var x = this.x(), ids = x.live(), sp = {}, i, n = t.frames, best = { v: 0, id: '', t: 0 };
        ids.forEach(function (id) { sp[id] = [Infinity, -Infinity]; });
        for (i = 0; i <= n; i++) {
          var p = i < n ? t.run.picture(i) : t.run.peakPicture(); x.addStress(p);
          ids.forEach(function (id) { var P = p.peak[id]; if (P.lo < sp[id][0]) sp[id][0] = P.lo; if (P.hi > sp[id][1]) sp[id][1] = P.hi; });
          var vm = p.peak.vm; if (vm && vm.hi > best.v) { best.v = vm.hi; best.t = p.t; }
        }
        ids.forEach(function (id) { if (!isFinite(sp[id][0])) sp[id] = [0, 0]; });
        sp.u = [0, Math.max(t.top, sp.u ? sp.u[1] : 0)];
        t.span = sp; t.vm = best.v > 0 ? best : null;
      },
      end: function (t) { var k = window.FEMSketch; if (k && k.ui.result && k.ui.result.timeNote && t.base && k.ui.mode === 'result') this.x().show(t.base); }
    },
    '3s': {
      row: 'oSResult', x: function () { return window.FEMSketchS && window.FEMSketchS.x; },
      ready: function () { var k = window.FEMSketchS; return !!(k && k.ui.on && k.ui.mode === 'result' && k.ui.result && !k.busy()); },
      base: function () { return this.x().base(); },
      wave: function () { return false; },
      opts: function (o) { return { how: o.how, p: o.p, len: o.len, zeta: o.zeta, planOnly: o.planOnly }; },
      make: function (base, o) { var q = this.opts(o); q.U = base.U; return FEMDyn.m3s(FEMS, window.FEMSketchS.example().model, base.fix, base.F, q); },
      /* the same run on the second thread: { stop() }, or null where there is none */
      far: function (base, o, done, prog) {
        var k = window.FEMSketchS, q = this.opts(o); delete q.planOnly;
        if (typeof FEMBG === 'undefined' || !FEMBG || !FEMBG.can() || !FEMSX.timeBg) return null;
        return FEMSX.timeBg(k.example(), k.cfg(), base, q, FEMBG, done, prog);
      },
      fmt: function (v) { return this.x().fmtR(v, 'u'); },
      toast: function (m, kind, ms) { this.x().toast(m, kind || '', ms || 5000); },
      hideToast: function () { this.x().hideToast(); },
      frame: function (t, fi, o) { this.x().show(t.run.frame(fi), { top: t.top || t.base.maxU, note: o.note, tag: o.tag, quiet: o.quiet }); },
      peak: function (t, o) { this.x().show(t.run.peak().u, { full: true, top: t.top, note: o.note, tag: o.tag, rescale: o.rescale }); },
      spans: function () { },
      end: function () { this.x().end(); }
    }
  };

  /* ---------- the sheet ---------- */
  function pOf(how, T1) { var p = O.ps[how]; return p > 0 ? p : how === 'ramp' ? T1 : how === 'pulse' ? T1 / 2 : how === 'harmonic' ? 2 * T1 : 0; }
  function ask() { var s = SCR[cur], wave = s.wave(), T1 = planNow && planNow.ok ? planNow.T1 : 0; return { how: wave ? 'steady' : O.how, p: wave ? 0 : pOf(O.how, T1), len: O.len > 0 ? O.len : 0, zeta: O.zeta / 100 }; }
  function replan() {
    var s = SCR[cur], base = baseOf(cur), q, p0 = null;
    if (!base) { planNow = null; return; }
    try {
      if (!planNow || !planNow.ok) { q = ask(); q.planOnly = true; q.p = 0; q.how = s.wave() ? 'steady' : 'sudden'; q.len = 0; p0 = s.make(base, q); if (!p0.ok) { planNow = p0; return; } planNow = p0; }
      q = ask(); q.planOnly = true; planNow = s.make(base, q);
    } catch (err) { if (window.console) console.error(err); planNow = { ok: false, msg: 'The run could not be set up.' }; }
  }
  function fill() {
    var s = SCR[cur], wave = s.wave(), pl = planNow, h = howOf(O.how), act = document.activeElement;
    var cold = cur === '2d' && !!window.FEMSketch && window.FEMSketch.state().dloads.some(function (d) { return d.dir === 'temp' && d.t; });
    $('tmWhat').textContent = wave ? 'The wave from Parameters runs through the structure, crest after crest, and the structure answers with its own weight and stiffness. Loads you drew stay on all the time' + (cold ? ', but a change of temperature is left out.' : '.')
      : 'The loads on the structure are put on in time, and the structure answers with its own weight and stiffness. ' + (cold ? 'A change of temperature is left out of the run, so it settles to the answer without it.' : 'The resting answer you see now is what it settles to.');
    $('tmHowBox').hidden = wave;
    Array.prototype.forEach.call(document.querySelectorAll('#tmHow button'), function (b) { b.classList.toggle('on', b.getAttribute('data-how') === O.how); });
    $('tmHowHint').textContent = h[2];
    $('tmPBox').hidden = !h[3]; $('tmPName').textContent = h[3];
    if (!pl || !pl.ok) { $('tmInfo').textContent = pl && pl.msg ? pl.msg : 'Solve first, then set up the run.'; $('tmInfo').className = 'warn'; $('tmRun').disabled = true; return; }
    $('tmRun').disabled = false; $('tmInfo').className = '';
    if ($('tmP') !== act) $('tmP').value = num(pOf(O.how, pl.T1), 4);
    if ($('tmLen') !== act) $('tmLen').value = num(pl.len, 4);
    if ($('tmZeta') !== act) $('tmZeta').value = num(O.zeta, 4);
    $('tmInfo').textContent = 'Its own first period is ' + (cur === '3s' ? 'about ' : '') + secs(pl.T1) + ' (' + num(1 / pl.T1) + ' Hz)' + (pl.Tw ? ', the wave period ' + secs(pl.Tw) : '') + '. The run takes ' + grp(pl.steps) + ' steps of ' + secs(pl.dt) + ' on ' + grp(pl.n) + ' unknowns.' +
      (pl.dt > pl.T1 / 9.5 ? ' The steps are long for this structure: its own swinging will be smoothed out. Follow a shorter time to see it.' : '');
  }
  function open(name) {
    var s = SCR[name]; if (!s || !s.x()) return;
    if (!baseOf(name) || !(s.ready() || (T && T.scr === name))) return;
    if (T && T.scr === name && !T.done) return;                 // a run is going: its bar has Stop
    cur = name; planNow = null; replan(); fill();
    $('backdrop').hidden = false; $('timeS').hidden = false; $('timeS').scrollTop = 0;
  }
  function shut() { $('timeS').hidden = true; $('timeC').hidden = true; }
  function closeSheet() { shut(); $('backdrop').click(); }

  /* ---------- the run ---------- */
  function note(t, at) { return 'This is the state ' + secs(at) + ' into a run in time, not the resting answer. Close the bar below the picture to get the resting answer back.'; }
  function label(t, at, mag) { $('tNow').textContent = 't = ' + secs(at) + (mag >= 0 ? ' · ' + SCR[t.scr].fmt(mag) : ''); }
  function showFrame(fi, quiet) {
    var t = T; if (!t) return;
    fi = Math.max(0, Math.min(t.frames - 1, fi)); t.at = fi; t.onPeak = false;
    var at = fi * t.run.every * t.run.dt, st = Math.min(fi * t.run.every, t.run.G.length - 1);
    SCR[t.scr].frame(t, fi, { note: note(t, at), tag: 't = ' + secs(at), quiet: quiet });
    label(t, at, t.run.G[st]); $('tPos').value = String(fi);
  }
  function showPeak(first) {
    var t = T; if (!t || !t.done) return;
    stopPlay(); t.onPeak = true;
    SCR[t.scr].peak(t, { note: 'This is the state of the largest movement, ' + secs(t.peakT) + ' into a run in time, not the resting answer. Close the bar below the picture to get the resting answer back.', tag: 't = ' + secs(t.peakT), rescale: first });
    label(t, t.peakT, t.top); $('tPos').value = String(Math.min(t.frames - 1, Math.round(t.peakT / (t.run.every * t.run.dt))));
  }
  function stopPlay() { if (playTimer) { clearTimeout(playTimer); playTimer = 0; } if ($('tPlay')) $('tPlay').textContent = 'Play'; }
  function play() {
    var t = T; if (!t || !t.done) return;
    if (playTimer) { stopPlay(); return; }
    var from = t.at >= t.frames - 1 || t.onPeak ? 0 : t.at, t0 = clock(), span = Math.max(3000, Math.min(12000, t.run.len * 1000)), my = t;   // the whole run in 3 to 12 seconds
    $('tPlay').textContent = 'Pause';
    (function tick() {
      if (T !== my) { playTimer = 0; return; }
      var fi = from + Math.floor((clock() - t0) / span * (my.frames - 1));
      if (fi >= my.frames - 1) { showFrame(my.frames - 1); stopPlay(); return; }
      if (fi !== my.at || my.onPeak) showFrame(fi, true);
      playTimer = setTimeout(tick, 40);
    })();
  }
  function bar(name) {
    var b = $('timeBar'), row = $(SCR[name].row);
    if (b.previousElementSibling !== row) row.parentNode.insertBefore(b, row.nextSibling);
    b.hidden = false;
  }
  function barState() {
    var t = T; if (!t) return;
    $('tPlay').hidden = !t.done; $('tPeak').hidden = !t.done; $('tChart').hidden = !t.done; $('tPos').disabled = !t.done;
    $('tClose').textContent = t.done ? 'Close' : 'Stop';
    $('tPos').max = String(Math.max(1, t.done ? t.frames - 1 : t.run.steps)); $('tPos').step = '1';
  }
  function start() {
    var name = cur, s = SCR[name], q = ask();
    shut(); $('backdrop').click();
    left(name);
    var base = s.base(); if (!base) return;
    var my = ++jobNo; pending = name;
    s.toast('Setting up the run in time...', '', 60000);
    if (s.far && startFar(my, name, s, base, q)) return;
    setTimeout(function () { if (my === jobNo) startHere(my, name, s, base, q); }, 30);
  }
  function begin(name, s, base, q, run, setup) {
    T = { scr: name, run: run, base: base, done: false, at: 0, frames: 1, top: 0, peakT: 0, span: null, vm: null, onPeak: false, setup: setup, ms: 0, wave: s.wave(), q: q, job: null, t0: clock() };
    bar(name); barState(); $('tPos').value = '0'; label(T, 0, -1);
  }
  /* the run on the screen's own thread, in short pieces */
  function startHere(my, name, s, base, q) {
    pending = '';
    var run, t0 = clock();
    FEMMeter.start('time');
    try { run = s.make(base, q); } catch (err) { if (window.console) console.error(err); run = { ok: false, msg: 'The run stopped on an unexpected error. Nothing was changed.' }; }
    if (!run.ok) { FEMMeter.stop('failed'); s.toast(run.msg || 'The run could not be set up.', 'warn', 7000); return; }
    begin(name, s, base, q, run, clock() - t0);
    s.toast('Running: step 0 of ' + grp(run.steps), '', 600000);
    go(my, 1, clock());
  }
  /* the run on the second thread: the bar is there at once, with Stop, and the states are shown as they arrive. False when there is no second thread. */
  function startFar(my, name, s, base, q) {
    var pl, job, t0 = clock(), shown = 0, tick = 0;
    try { var qp = {}, k; for (k in q) qp[k] = q[k]; qp.planOnly = true; pl = s.make(base, qp); } catch (err) { if (window.console) console.error(err); return false; }
    if (!pl || !pl.ok) return false;                      // the screen's own thread says why
    function mine() { return my === jobNo && T && T.job === job; }
    function over() { clearInterval(tick); tick = 0; }
    job = s.far(base, q, function (err, r) {
      over();
      if (!mine()) return;
      if (err && err.nostart) {                           // no second thread after all: the same run on the screen's own thread
        T.job = null; left(name, true);
        var again = ++jobNo; pending = name; s.toast('Setting up the run in time...', '', 60000);
        setTimeout(function () { if (again === jobNo) startHere(again, name, s, base, q); }, 30); return;
      }
      T.job = null;
      if (err) { if (err.stopped) { left(name); return; } if (window.console) console.error(err.thrown || err.error); s.toast('The run stopped on an unexpected error. Nothing was changed.', 'warn', 7000); left(name, true); return; }
      if (!r.ok) { s.toast(r.step ? 'The run stopped: the solver could not go on from step ' + grp(r.step) + '.' : (r.msg || 'The run could not be set up.'), 'warn', 8000); left(name, true); return; }
      T.run.end(r); T.ms = clock() - T.t0 - T.setup;
      finish(my);
    }, function (m) {
      if (!mine()) return;
      var t = T, first = !t.run.solver;
      t.run.feed(m);
      if (m.begin) t.setup = clock() - t.t0;
      if (m.stage === 2 && first) { s.toast('Setting up the run in time... ' + (m.value > 0 ? Math.min(99, Math.floor(100 * m.value)) + ' %' : ''), '', 600000); return; }
      if (m.step === undefined) return;
      t.top = Math.max(t.top, m.g || 0);
      if (m.frame !== undefined) t.frames = m.frame + 1;
      if (clock() - shown > 180 && t.frames > 0) {
        var fi = t.frames - 1, at = fi * t.run.every * t.run.dt;
        try { s.frame(t, fi, { note: note(t, at), tag: 't = ' + secs(at), quiet: true }); } catch (err2) { if (window.console) console.error(err2); }
        $('tPos').value = String(m.step); label(t, m.step * t.run.dt, m.g);
        s.toast('Running: step ' + grp(m.step) + ' of ' + grp(t.run.steps), '', 600000);
        shown = clock();
      }
    });
    if (!job) return false;
    pending = '';
    begin(name, s, base, q, FEMDyn.remote(pl), 0);
    T.job = job;
    tick = setInterval(function () { if (!mine()) { over(); return; } if (!T.run.solver) { var sec = Math.round((clock() - T.t0) / 1000); if (sec >= 3) s.toast('Setting up the run in time... (' + sec + ' s)', '', 600000); } }, 1000);
    return true;
  }
  function go(my, cnt, shown) {
    var t = T; if (!t || my !== jobNo) return;
    var s = SCR[t.scr], t0 = clock(), ok;
    try { ok = t.run.go(cnt); } catch (err) { if (window.console) console.error(err); ok = false; }
    var dtm = clock() - t0; t.ms += dtm; FEMMeter.step();
    if (!ok) { FEMMeter.stop('failed'); s.toast('The run stopped: the solver could not go on from step ' + grp(t.run.step()) + '.', 'warn', 8000); left(t.scr, true); return; }
    if (t.run.done) { finish(my); return; }
    var now = clock();
    if (now - shown > 180) {   // the structure as it stands, a few times a second
      var st = t.run.step(), fi = Math.floor(st / t.run.every);
      t.frames = fi + 1; t.top = Math.max(t.top, t.run.G[st] || 0);
      try { SCR[t.scr].frame(t, fi, { note: note(t, st * t.run.dt), tag: 't = ' + secs(st * t.run.dt), quiet: true }); } catch (err2) { if (window.console) console.error(err2); }
      $('tPos').value = String(st); label(t, st * t.run.dt, t.run.G[st]);
      s.toast('Running: step ' + grp(st) + ' of ' + grp(t.run.steps), '', 600000);
      shown = clock();
    }
    cnt = Math.max(1, Math.min(400, Math.round(cnt * 45 / Math.max(dtm, 1))));   // pieces of about 45 ms
    setTimeout(function () { go(my, cnt, shown); }, 0);
  }
  function finish(my) {
    var t = T; if (!t || my !== jobNo) return;
    var s = SCR[t.scr], st = t.run.state();
    FEMMeter.stop('done');   // a run on this thread; one on the second thread has told of its end already
    t.done = true; t.top = st.peak; t.peakT = st.peakStep * t.run.dt; t.frames = Math.max(1, st.frames); t.its = st.iterations; t.bytes = st.bytes;
    try { s.spans(t); } catch (err) { if (window.console) console.error(err); }
    barState(); showPeak(true);
    var ratio = t.run.still > 0 ? t.top / t.run.still : 0;
    s.toast('Largest movement ' + s.fmt(t.top) + ' at ' + secs(t.peakT) + (ratio > 0 ? ': ' + num(ratio) + ' times the resting ' + s.fmt(t.run.still) + '.' : '.') + ' Play shows it move.', '', 9000);
  }
  /* The run on a screen is over: stop it, give its memory back and put the resting answer back. */
  function left(name, keepToast) {
    if (pending && (!name || name === pending)) { jobNo++; try { SCR[pending].hideToast(); } catch (err0) { /* no screen */ } pending = ''; }
    if (!T || (name && T.scr !== name)) return;
    var t = T; T = null; jobNo++; stopPlay();
    if (t.job) { try { t.job.stop(); } catch (err1) { /* already over */ } t.job = null; }   // this also ends the worker and gives its memory back
    if (!t.done) FEMMeter.stop('stopped');
    try { t.run.free(); } catch (err) { /* already gone */ }
    $('timeBar').hidden = true;
    if (!t.done && !keepToast) SCR[t.scr].hideToast();
    try { SCR[t.scr].end(t); } catch (err2) { if (window.console) console.error(err2); }
  }

  /* ---------- the chart ---------- */
  function chart() {
    var t = T; if (!t || !t.done) return;
    var s = SCR[t.scr], G = t.run.G, n = G.length, W = 320, H = 150, L = 6, R = 6, TP = 8, B = 16, top = Math.max(t.top, t.run.still) * 1.08 || 1, len = t.run.len, i;
    function X(k) { return L + (W - L - R) * k / (n - 1); }
    function Y(v) { return TP + (H - TP - B) * (1 - v / top); }
    var cols = W - L - R, per = Math.max(1, Math.ceil(n / (2 * cols))), pts = [];
    for (i = 0; i < n; i += per) { var hi = 0, hk = i; for (var k = i; k < Math.min(n, i + per); k++) if (G[k] >= hi) { hi = G[k]; hk = k; } pts.push(X(hk).toFixed(1) + ',' + Y(hi).toFixed(1)); }
    var ys = Y(t.run.still), pk = Math.round(t.peakT / t.run.dt);
    var svg = '<svg class="tchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Largest movement against time">' +
      '<line class="ax" x1="' + L + '" y1="' + Y(0) + '" x2="' + (W - R) + '" y2="' + Y(0) + '"/>' +
      (t.run.still > 0 ? '<line class="rest" x1="' + L + '" y1="' + ys.toFixed(1) + '" x2="' + (W - R) + '" y2="' + ys.toFixed(1) + '"/>' : '') +
      '<polyline class="curve" points="' + pts.join(' ') + '"/>' +
      '<circle class="pk" cx="' + X(pk).toFixed(1) + '" cy="' + Y(t.top).toFixed(1) + '" r="3.5"/>' +
      '<text class="tl" x="' + L + '" y="' + (H - 3) + '">0</text><text class="tl" x="' + (W - R) + '" y="' + (H - 3) + '" text-anchor="end">' + secs(len) + '</text></svg>';
    var ratio = t.run.still > 0 ? t.top / t.run.still : 0, h = svg;
    h += '<p class="tkey"><span class="k1"></span>Largest movement anywhere in the structure' + (t.run.still > 0 ? '<span class="k2"></span>Resting answer' + (t.wave ? ' (wave held at its worst instant)' : '') : '') + '</p>';
    h += '<p>Largest movement</p><div class="big">' + s.fmt(t.top) + '</div><p>' + secs(t.peakT) + ' into the run' + (ratio > 0 ? ', ' + num(ratio) + ' times the resting ' + s.fmt(t.run.still) : '') + '.</p>';
    if (t.vm) h += '<p>Largest stress (von Mises) over the run: ' + s.x().fmtF(t.vm.v, 'vm') + ', ' + secs(t.vm.t) + ' into the run (read at the kept states).</p>';
    h += '<h3>The run</h3><table>';
    function row(a, b) { h += '<tr><td>' + a + '</td><td>' + b + '</td></tr>'; }
    row('Load', t.wave ? 'Wave of ' + secs(t.run.Tw) + ' passing, eased in over its first period' : howOf(t.run.how)[1] + (t.q.p > 0 ? ', ' + howOf(t.run.how)[3].toLowerCase() + ' ' + secs(t.q.p) : ''));
    row('Own first period', (t.scr === '3s' ? 'about ' : '') + secs(t.run.T1) + ' (' + num(1 / t.run.T1) + ' Hz)');
    row('Followed for', secs(len) + ' in ' + grp(t.run.steps) + ' steps of ' + secs(t.run.dt));
    row('Damping', num(t.run.zeta * 100) + ' % of critical at the first period');
    row('Unknowns', grp(t.run.n));
    if (t.run.solver) row('Solver', { profile: 'factored once (profile)', sparse: 'factored once (sparse)', cg: 'conjugate gradients, ' + num(t.its / t.run.steps) + ' rounds a step', mixed: 'conjugate gradients on a single-precision factor' }[t.run.solver] + ', ' + num(t.bytes / 1e6) + ' MB');
    row('Time taken', num((t.setup + t.ms) / 1000) + ' s (' + num(t.ms / t.run.steps) + ' ms a step)');
    h += '</table><h3>What this is</h3><p>The equations of motion are stepped with Newmark&rsquo;s average-acceleration rule, which stays stable for any step. Damping is of the Rayleigh kind, set at the first period and at five times its frequency. Movements are small and the material stays elastic.' +
      (t.wave ? ' The wave load is the Morison load of the resting answer, followed through the wave period with the water that moves along with the members added to their mass. The members&rsquo; own speed is left out of the drag.' : '') +
      (t.scr === '3s' ? ' The first period is an estimate from the resting shape; it only sets the step and the damping.' : '') + '</p>';
    $('tcBody').innerHTML = h;
    $('backdrop').hidden = false; $('timeC').hidden = false; $('timeC').scrollTop = 0;
  }

  /* ---------- set-up ---------- */
  function add(parent, html, before) { var d = document.createElement('div'); d.innerHTML = html; while (d.firstChild) parent.insertBefore(d.firstChild, before || null); }
  function init() {
    if (!$('oResult') || !$('backdrop') || typeof FEMDyn === 'undefined') return;
    add($('oResult'), '<button id="bTime" class="chip">In time</button>');
    if ($('oSResult')) add($('oSResult'), '<button id="bSTime" class="chip">In time</button>');
    add($('oResult').parentNode, '<div id="timeBar" class="orow" hidden><button id="tPlay" class="chip">Play</button><input id="tPos" type="range" min="0" max="1" value="0" aria-label="Time in the run">' +
      '<span id="tNow" class="resmax"></span><button id="tPeak" class="chip">Peak</button><button id="tChart" class="chip">Chart</button><button id="tClose" class="chip">Close</button></div>', $('oResult').nextSibling);
    add(document.body, '<div id="timeS" class="sheet" hidden><div class="head"><h2>Response in time</h2><button class="btn" data-xt>Done</button></div><p id="tmWhat"></p>' +
      '<div id="tmHowBox"><h3>How the load comes on</h3><div class="seg" id="tmHow" role="group" aria-label="How the load comes on">' + HOW.map(function (h) { return '<button data-how="' + h[0] + '">' + h[1] + '</button>'; }).join('') + '</div><p id="tmHowHint"></p>' +
      '<label class="field" id="tmPBox"><span id="tmPName"></span><input id="tmP" type="number" inputmode="decimal" step="any" min="0"><span class="u">s</span></label></div>' +
      '<h3>The run</h3><label class="field"><span>Follow for</span><input id="tmLen" type="number" inputmode="decimal" step="any" min="0"><span class="u">s</span></label>' +
      '<label class="field"><span>Damping, share of critical</span><input id="tmZeta" type="number" inputmode="decimal" step="any" min="0" max="50"><span class="u">%</span></label>' +
      '<p id="tmInfo"></p><div class="btnrow"><button class="btn primary" id="tmRun">Run</button></div></div>' +
      '<div id="timeC" class="sheet" hidden><div class="head"><h2>The run in time</h2><button class="btn" data-xt>Done</button></div><div id="tcBody"></div></div>');
    $('bTime').addEventListener('click', function () { open('2d'); });
    if ($('bSTime')) $('bSTime').addEventListener('click', function () { open('3s'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-xt]'), function (b) { b.addEventListener('click', closeSheet); });
    $('backdrop').addEventListener('click', shut);
    Array.prototype.forEach.call(document.querySelectorAll('#tmHow button'), function (b) { b.addEventListener('click', function () { O.how = b.getAttribute('data-how'); O.len = 0; replan(); fill(); }); });
    $('tmP').addEventListener('change', function () { var v = parseFloat(this.value); if (v > 0 && isFinite(v)) { O.ps[O.how] = v; O.len = 0; } replan(); fill(); });
    $('tmLen').addEventListener('change', function () { var v = parseFloat(this.value); O.len = v > 0 && isFinite(v) ? v : 0; replan(); fill(); });
    $('tmZeta').addEventListener('change', function () { var v = parseFloat(this.value); if (v >= 0 && v <= 50) O.zeta = v; replan(); fill(); });
    $('tmRun').addEventListener('click', start);
    $('tPlay').addEventListener('click', play);
    $('tPeak').addEventListener('click', function () { showPeak(false); });
    $('tChart').addEventListener('click', chart);
    $('tClose').addEventListener('click', function () { if (T) left(T.scr); });
    $('tPos').addEventListener('input', function () { if (T && T.done) { stopPlay(); showFrame(+this.value); } });
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { if (window.console) console.error(err); }
  return { open: open, left: left, chart: chart, run: function () { return T; }, start: function (name, o) { cur = name; if (o) { if (o.how) O.how = o.how; if (o.p > 0) O.ps[O.how] = o.p; if (o.len >= 0) O.len = o.len; if (o.zeta >= 0) O.zeta = o.zeta; } planNow = null; replan(); start(); }, opts: O, plan: function () { return planNow; } };
})();
