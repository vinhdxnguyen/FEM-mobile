/* FEM-mobile: heat on the plates, shells and solids screen.
   Heat, in the View row, opens a row of its own: tap a named edge or face and hold it at a temperature, put a heat flow through it
   or let it pass heat to a fluid. Solve heat shows the temperatures at rest, In time how they get there from an even start, and
   Use in Solve adds the temperatures to the loads of the stress solve. The work is done by heat.js through models3s.js, on the
   second thread where the browser has one. */
var FEMHeatUI = (function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function K() { return window.FEMSketchS; }
  function X() { return K().x; }
  function ex() { return K().example(); }
  function cfg() { return K().cfg(); }
  function Hc() { return FEMSX.heatOf(ex(), cfg()); }
  function clock() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function num(v) { return FEMRange.num(v); }
  function grp(v) { return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function plain(v) { return v === 0 ? '0' : String(+(+v).toPrecision(6)); }
  function numIn(t) { t = String(t).trim().replace(/−/g, '-').replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? parseFloat(t) : NaN; }   // a comma or a long minus also reads
  /* a length of time in the unit that reads best: heat takes seconds in a thin plate and days in a thick wall */
  var TU = [[86400, 'days'], [3600, 'h'], [60, 'min'], [1, 's']];
  function unitFor(t) { return t >= 172800 ? TU[0] : t >= 7200 ? TU[1] : t >= 120 ? TU[2] : TU[3]; }
  function secs(t) { if (t > 0 && t < 0.0995) return num(t * 1000) + ' ms'; var u = unitFor(t); return num(t / u[0]) + ' ' + u[1]; }
  var DEG = ' °C', UNIT = { T: '°C', q: 'W, plus in', h: 'W/m²K' };
  var O = { len: 0, steps: 200, theta: 1 };   // the run in time: seconds to follow (0: five times the settling time), steps, rule
  var T = null, jobNo = 0, pending = false, playTimer = 0, planNow = null, lenUnit = TU[3], armT = 0;

  /* ---------- the set-up row ---------- */
  function sel() { var k = K(); return k.ui.mode === 'heat' ? X().region(k.ui.sel) : null; }
  function setKind(kd) {
    var r = sel(); if (!r) return;
    var h = Hc(), b = h.bc[r.name];
    if (kd === 'none') { if (!b) return; delete h.bc[r.name]; }
    else { if (b && b.k === kd) return; h.bc[r.name] = kd === 'T' ? { k: 'T', v: h.t0 + 80 } : kd === 'q' ? { k: 'q', v: 1000 } : { k: 'h', v: 25, ta: h.t0 }; }
    X().changed(1);
  }
  function setVal(box, fluid) {
    var r = sel(), b = r ? Hc().bc[r.name] : null; if (!b) return;
    var v = numIn(box.value), ok, msg;
    if (fluid || b.k === 'T') { ok = v >= -273 && v <= 5000; msg = 'A temperature has to lie between −273 and 5,000 °C.'; }
    else if (b.k === 'q') { ok = isFinite(v) && Math.abs(v) <= 1e12; msg = 'Type the heat flow through this part in watts. A minus takes heat out.'; }
    else { ok = v >= 0 && v <= 1e7; msg = 'The film coefficient has to lie between 0 and 10,000,000 W/m²K.'; }
    if (!ok) { X().toast(msg, 'warn', 5000); box.value = plain(fluid ? b.ta : b.v); return; }
    if ((fluid ? b.ta : b.v) === v) return;
    if (fluid) b.ta = v; else b.v = v;
    X().changed(1);
  }
  function disarm() { if (!armT) return; clearTimeout(armT); armT = 0; var b = $('bHClear'); b.textContent = 'Clear heat'; b.classList.remove('on'); }
  function clearAll() {
    var b = $('bHClear');
    if (!armT) { b.textContent = 'Tap again to clear'; b.classList.add('on'); armT = setTimeout(disarm, 4000); return; }   // two taps: there is no way back
    disarm(); var h = Hc(), n = Object.keys(h.bc).length; h.bc = {}; h.on = 0; K().ui.sel = null; X().changed(1);
    X().toast(n === 1 ? 'The heat set-up of 1 part is gone.' : 'The heat set-up of ' + n + ' parts is gone.');
  }
  function useIt() {
    var h = Hc(); h.on = h.on ? 0 : 1; X().changed(1);
    X().toast(!h.on ? 'Solve leaves the temperatures out again.' : 'Solve now adds the temperatures to the loads.' + (FEMSX.heatBC(ex(), cfg()).none ? ' Nothing heats or cools the structure yet, so it is ' + num(h.t0) + DEG + ' everywhere.' : ''), '', 6000);
  }
  function none() { var b = FEMSX.heatBC(ex(), cfg()); return b.none; }
  function solveHeat() {
    if (none()) { X().toast('Nothing heats or cools the structure yet. Tap a named edge or face first.', 'warn', 5000); return; }
    X().solve({ heat: 1 });
  }
  /* the stresses that the temperatures at rest cause: the same as turning Use in Solve on and pressing Solve */
  function stressOf() { var h = Hc(); if (!h.on) { h.on = 1; X().changed(1); } X().solve(); }

  /* ---------- the values of the material ---------- */
  var HV = { k: [1e-3, 1e4, 1, 'The conductivity has to lie between 0.001 and 10,000 W/m·K.'], c: [1, 1e5, 1, 'The specific heat has to lie between 1 and 100,000 J/kg·K.'],
    al: [0, 1e-3, 1e6, 'The expansion per degree has to lie between 0 and 1,000 millionths.'], q: [-1e12, 1e12, 1, 'Type the heat made inside in W/m³.'],
    t0: [-273, 5000, 1, 'A temperature has to lie between −273 and 5,000 °C.'], tref: [-273, 5000, 1, 'A temperature has to lie between −273 and 5,000 °C.'] };
  function fillVals() { var h = Hc(); each('[data-hv]', function (b) { var k = b.getAttribute('data-hv'); if (document.activeElement !== b) b.value = plain(h[k] * HV[k][2]); }); }
  function setHv(box) {
    var k = box.getAttribute('data-hv'), q = HV[k], h = Hc(), v = numIn(box.value) / q[2];
    if (!(v >= q[0] && v <= q[1])) { X().toast(q[3], 'warn', 5000); box.value = plain(h[k] * q[2]); return; }
    if (h[k] === v) return;
    h[k] = v; X().changed(1);
  }

  /* ---------- sheets ---------- */
  function openS(id) { $('backdrop').hidden = false; $(id).hidden = false; $(id).scrollTop = 0; }
  function shut() { ['heatS', 'heatT', 'heatC'].forEach(function (id) { if ($(id)) $(id).hidden = true; }); }
  function closeSheet() { shut(); $('backdrop').click(); }

  /* ---------- the run in time: its plan ---------- */
  function replan() {
    var q = { len: O.len, steps: O.steps };
    if (planNow && planNow.ok) { q.tau = planNow.tau; q.level = planNow.level; }   // the settling time is worked out once: it costs a solve
    try { planNow = FEMSX.heatPlan(ex(), cfg(), q); } catch (err) { if (window.console) console.error(err); planNow = { ok: false, msg: 'The run could not be set up.' }; }
    if (planNow.ok && !(O.len > 0)) lenUnit = unitFor(planNow.len);
  }
  function fillTime() {
    var h = Hc(), p = planNow;
    $('htWhat').textContent = 'The whole structure starts at ' + num(h.t0) + DEG + '. What is set under Heat comes on at the first instant and stays.';
    each('#htRule button', function (b) { b.classList.toggle('on', +b.getAttribute('data-th') === O.theta); });
    $('htRuleHint').textContent = O.theta === 1 ? 'Steady: each step is damped, so a sudden start never overshoots. The safe choice.' : 'Finer: more accurate for the same steps, but it can ripple for a few steps after a sudden start.';
    $('htLenU').textContent = lenUnit[1];
    if (document.activeElement !== $('htSteps')) $('htSteps').value = String(p && p.ok ? p.steps : O.steps);
    $('htRun').disabled = !(p && p.ok);
    if (!p) { $('htInfo').textContent = 'Working out how fast the structure settles...'; return; }
    if (!p.ok) { $('htInfo').textContent = p.msg || 'The run could not be set up.'; return; }
    if (document.activeElement !== $('htLen')) $('htLen').value = plain(+(p.len / lenUnit[0]).toPrecision(3));
    $('htInfo').textContent = (p.level ? 'Left alone, the structure closes about two thirds of the gap to its resting temperatures in ' + secs(p.tau) + '.' : 'Nothing sets a resting temperature, so the structure keeps warming or cooling. Heat takes about ' + secs(p.tau) + ' to spread through it.') +
      ' The run takes ' + grp(p.steps) + ' steps of ' + secs(p.dt) + ' and keeps ' + grp(p.frames) + ' states to look at.';
  }
  function openTime() {
    var k = K(); if (!k || !k.ui.on) return;
    if (T && !T.done) return;                                   // a run is going: its bar has Stop
    if (k.busy()) { X().toast('Wait for the calculation to end, or stop it.', 'warn'); return; }
    if (none()) { X().toast('Nothing heats or cools the structure yet. Tap a named edge or face first.', 'warn', 5000); return; }
    planNow = null; fillTime(); openS('heatT');
    var my = ++jobNo;
    setTimeout(function () { if (my !== jobNo || $('heatT').hidden) return; replan(); fillTime(); }, 30);   // the sheet is up before the work
  }

  /* ---------- the run ---------- */
  function note(at) { return 'These are the temperatures ' + secs(at) + ' into a run in time, not the ones at rest. Close the bar below the picture to leave the run.'; }
  function reach(t, st) { var lo = t.run.lo[st], hi = t.run.hi[st]; if (lo < t.gLo) t.gLo = lo; if (hi > t.gHi) t.gHi = hi; }
  function showFrame(fi, quiet) {
    var t = T; if (!t) return;
    var u = t.run.frame(fi); if (!u) return;
    var st = Math.min(fi * t.run.every, t.run.steps), at = st * t.run.dt, lo = t.run.lo[st], hi = t.run.hi[st];
    if (!(lo <= hi)) { lo = Infinity; hi = -Infinity; for (var i = 0; i < u.length; i++) { if (u[i] < lo) lo = u[i]; if (u[i] > hi) hi = u[i]; } }
    t.at = fi;
    X().heatShow({ heat: true, T: u, lo: lo, hi: hi, span: [Math.min(t.gLo, lo), Math.max(t.gHi, hi)], timeNote: note(at), timeTag: 't = ' + secs(at), at: at, frame: fi }, quiet);
    $('hNow').textContent = 't = ' + secs(at) + ' · ' + num(lo) + ' to ' + num(hi) + DEG;
    if (quiet) $('resHMax').textContent = 'Temperature ' + num(lo) + ' to ' + num(hi) + DEG;
  }
  function stopPlay() { if (playTimer) { clearTimeout(playTimer); playTimer = 0; } if ($('hPlay')) $('hPlay').textContent = 'Play'; }
  function play() {
    var t = T; if (!t || !t.done) return;
    if (playTimer) { stopPlay(); return; }
    var fi = t.at >= t.frames - 1 ? 0 : t.at;
    $('hPlay').textContent = 'Pause';
    (function tick() {
      if (T !== t) return;
      showFrame(fi, true); $('hPos').value = String(fi);
      if (fi >= t.frames - 1) { stopPlay(); return; }
      fi++; playTimer = setTimeout(tick, Math.max(40, Math.round(6000 / t.frames)));   // the whole run in about six seconds
    })();
  }
  function barState() {
    var t = T; if (!t) return;
    $('hPlay').hidden = !t.done; $('hStress').hidden = !t.done; $('hChart').hidden = !t.done; $('hPos').disabled = !t.done;
    $('hClose').textContent = t.done ? 'Close' : 'Stop';
    $('hPos').max = String(Math.max(1, t.done ? t.frames - 1 : t.run.steps)); $('hPos').step = '1';
  }
  function begin(base, q, run, setup) {
    T = { run: run, base: base, q: q, done: false, at: 0, frames: 1, gLo: Infinity, gHi: -Infinity, setup: setup, ms: 0, job: null, t0: clock() };
    $('heatBar').hidden = false; barState(); $('hPos').value = '0'; $('hNow').textContent = 't = 0';
  }
  function start() {
    var k = K(); if (!k || !k.ui.on) return false;
    shut(); if (!$('backdrop').hidden) $('backdrop').click();
    var ui = k.ui, base = ui.result && ui.result.heat && !ui.result.timeNote ? ui.result : T ? T.base : null, probe = ui.mode === 'result' && ui.result && ui.result.heat ? ui.probe : -1;
    left();
    if (none()) { X().toast('Nothing heats or cools the structure yet. Tap a named edge or face first.', 'warn', 5000); return false; }
    if (!planNow || !planNow.ok) { planNow = null; replan(); } else replan();
    var pl = planNow; if (!pl.ok) { X().toast(pl.msg || 'The run could not be set up.', 'warn', 7000); return false; }
    var q = { len: pl.len, steps: pl.steps, theta: O.theta, tau: pl.tau, level: pl.level, probes: probe >= 0 ? [probe] : [] };
    var my = ++jobNo; pending = true;
    X().toast('Setting up the run in time...', '', 60000);
    if (startFar(my, base, q, pl)) return true;
    setTimeout(function () { if (my === jobNo) startHere(my, base, q); }, 30);
    return true;
  }
  /* the run on the screen's own thread, in short pieces */
  function startHere(my, base, q) {
    pending = false;
    var run, t0 = clock();
    FEMMeter.start('heattime');
    try { run = FEMSX.heatTime(ex(), cfg(), q); } catch (err) { if (window.console) console.error(err); run = { ok: false, msg: 'The run stopped on an unexpected error. Nothing was changed.' }; }
    if (!run.ok) { FEMMeter.stop('failed'); X().toast(run.msg || 'The run could not be set up.', 'warn', 7000); return; }
    begin(base, q, run, clock() - t0); reach(T, 0);
    X().toast('Running: step 0 of ' + grp(run.steps), '', 600000);
    go(my, 1, clock());
  }
  function go(my, cnt, shown) {
    var t = T; if (!t || my !== jobNo) return;
    var t0 = clock(), ok, s0 = t.run.step(), i;
    try { ok = t.run.go(cnt); } catch (err) { if (window.console) console.error(err); ok = false; }
    var dtm = clock() - t0, st = t.run.step(); t.ms += dtm; FEMMeter.step();
    if (!ok) { FEMMeter.stop('failed'); X().toast('The run stopped: the solver could not go on from step ' + grp(st) + '.', 'warn', 8000); left(true); return; }
    for (i = s0 + 1; i <= st; i++) reach(t, i);
    if (t.run.done) { finish(my); return; }
    if (clock() - shown > 180) {   // the temperatures as they stand, a few times a second
      var fi = Math.floor(st / t.run.every); t.frames = fi + 1;
      try { showFrame(fi, true); } catch (err2) { if (window.console) console.error(err2); }
      $('hPos').value = String(st);
      X().toast('Running: step ' + grp(st) + ' of ' + grp(t.run.steps), '', 600000);
      shown = clock();
    }
    cnt = Math.max(1, Math.min(400, Math.round(cnt * 45 / Math.max(dtm, 1))));   // pieces of about 45 ms
    setTimeout(function () { go(my, cnt, shown); }, 0);
  }
  /* the run on the second thread: the bar is there at once, with Stop, and the states are shown as they arrive. False where there is no second thread. */
  function startFar(my, base, q, pl) {
    if (!X().bgOn() || typeof FEMBG === 'undefined') return false;
    var job, shown = 0;
    function mine() { return my === jobNo && T && T.job === job; }
    job = FEMSX.heatTimeBg(ex(), cfg(), q, FEMBG, function (err, r) {
      if (!mine()) return;
      if (err && err.nostart) {                             // no second thread after all: the same run on the screen's own thread
        T.job = null; left(true);
        var again = ++jobNo; pending = true; X().toast('Setting up the run in time...', '', 60000);
        setTimeout(function () { if (again === jobNo) startHere(again, base, q); }, 30); return;
      }
      T.job = null;
      if (err) { if (err.stopped) { left(); return; } if (window.console) console.error(err.thrown || err.error); X().toast('The run stopped on an unexpected error. Nothing was changed.', 'warn', 7000); left(true); return; }
      if (!r.ok) { X().toast(r.step ? 'The run stopped: the solver could not go on from step ' + grp(r.step) + '.' : (r.msg || 'The run could not be set up.'), 'warn', 8000); left(true); return; }
      T.run.end(r); T.ms = clock() - T.t0 - T.setup;
      finish(my);
    }, function (m) {
      if (!mine()) return;
      var t = T;
      t.run.feed(m);
      if (m.begin) t.setup = clock() - t.t0;
      if (m.stage === 2 && !t.run.solver) { X().toast('Setting up the run in time... ' + (m.value > 0 ? Math.min(99, Math.floor(100 * m.value)) + ' %' : ''), '', 600000); return; }
      if (m.step === undefined) return;
      reach(t, m.step);
      if (m.frame !== undefined) t.frames = m.frame + 1;
      if (clock() - shown > 180 && t.frames > 0) {
        try { showFrame(t.frames - 1, true); } catch (err2) { if (window.console) console.error(err2); }
        $('hPos').value = String(m.step);
        X().toast('Running: step ' + grp(m.step) + ' of ' + grp(t.run.steps), '', 600000);
        shown = clock();
      }
    });
    if (!job) return false;
    pending = false;
    begin(base, q, FEMHeat.remote(pl, q.probes), 0);
    T.job = job;
    return true;
  }
  function finish(my) {
    var t = T; if (!t || my !== jobNo) return;
    var st = t.run.state(), i;
    FEMMeter.stop('done');
    t.done = true; t.frames = Math.max(1, st.frames); t.its = st.iterations; t.bytes = st.bytes;
    for (i = 0; i < t.run.lo.length; i++) if (t.run.lo[i] <= t.run.hi[i]) reach(t, i);
    barState(); $('hPos').value = String(t.frames - 1); showFrame(t.frames - 1, false);
    var e = t.run.steps, b = t.base, far = b ? Math.max(Math.abs(t.run.hi[e] - b.hi), Math.abs(t.run.lo[e] - b.lo)) : 0;
    X().toast('After ' + secs(t.run.len) + ': ' + num(t.run.lo[e]) + ' to ' + num(t.run.hi[e]) + DEG + '.' + (b ? (far <= 0.01 * Math.max(b.hi - b.lo, 1e-9) ? ' That is the resting answer.' : ' At rest: ' + num(b.lo) + ' to ' + num(b.hi) + DEG + '.') : '') + ' Play shows it change.', '', 9000);
  }
  /* The run is over: stop it, give its memory back, and put back what was on show before it. */
  function left(keepToast) {
    if (pending) { jobNo++; pending = false; try { X().hideToast(); } catch (err0) { /* no screen */ } }
    if (!T) return;
    var t = T; T = null; jobNo++; stopPlay();
    if (t.job) { try { t.job.stop(); } catch (err1) { /* already over */ } t.job = null; }   // this also ends the worker and gives its memory back
    if (!t.done) FEMMeter.stop('stopped');
    try { t.run.free(); } catch (err) { /* already gone */ }
    $('heatBar').hidden = true;
    if (!t.done && !keepToast) X().hideToast();
    try { X().heatEnd(t.base); } catch (err2) { if (window.console) console.error(err2); }
  }
  /* the stresses of the instant on show: its temperatures are the load */
  function stressNow() {
    var t = T; if (!t || !t.done) return;
    var u = t.run.frame(t.at); if (!u) return;
    X().solve({ T: Float64Array.from(u) });
  }

  /* ---------- the chart of a run ---------- */
  function chart() {
    var t = T; if (!t || !t.done) return;
    var r = t.run, n = r.lo.length, W = 320, H = 150, L = 6, R = 6, TP = 8, B = 16, lo = t.gLo, hi = t.gHi, i;
    if (!(hi - lo > 1e-9)) { lo -= 0.5; hi += 0.5; }
    var pad = 0.06 * (hi - lo), y0 = lo - pad, y1 = hi + pad;
    function Xp(k) { return L + (W - L - R) * k / (n - 1); }
    function Yp(v) { return TP + (H - TP - B) * (1 - (v - y0) / (y1 - y0)); }
    function line(a) { var per = Math.max(1, Math.ceil(n / (2 * (W - L - R)))), p = []; for (i = 0; i < n; i += per) p.push(Xp(i).toFixed(1) + ',' + Yp(a[i]).toFixed(1)); if ((n - 1) % per) p.push(Xp(n - 1).toFixed(1) + ',' + Yp(a[n - 1]).toFixed(1)); return p.join(' '); }
    var P = r.P && r.P[0] && r.P[0].length === n ? r.P[0] : null;
    var svg = '<svg class="tchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Highest and lowest temperature against time">' +
      '<line class="ax" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '"/>' +
      (t.base ? '<line class="rest" x1="' + L + '" y1="' + Yp(t.base.hi).toFixed(1) + '" x2="' + (W - R) + '" y2="' + Yp(t.base.hi).toFixed(1) + '"/><line class="rest" x1="' + L + '" y1="' + Yp(t.base.lo).toFixed(1) + '" x2="' + (W - R) + '" y2="' + Yp(t.base.lo).toFixed(1) + '"/>' : '') +
      '<polyline class="curve" points="' + line(r.hi) + '"/><polyline class="curve low" points="' + line(r.lo) + '"/>' + (P ? '<polyline class="curve pt" points="' + line(P) + '"/>' : '') +
      '<text class="tl" x="' + L + '" y="' + (H - 3) + '">0</text><text class="tl" x="' + (W - R) + '" y="' + (H - 3) + '" text-anchor="end">' + secs(r.len) + '</text>' +
      '<text class="tl" x="' + (L + 2) + '" y="' + (TP + 8) + '">' + num(hi) + DEG + '</text><text class="tl" x="' + (L + 2) + '" y="' + (H - B - 4) + '">' + num(lo) + DEG + '</text></svg>';
    var e = r.steps, h = svg;
    h += '<p class="tkey"><span class="k1"></span>Highest and lowest temperature in the structure' + (P ? '<span class="k3"></span>The point you tapped' : '') + (t.base ? '<span class="k2"></span>At rest' : '') + '</p>';
    h += '<p>After ' + secs(r.len) + '</p><div class="big">' + num(r.lo[e]) + ' to ' + num(r.hi[e]) + DEG + '</div>';
    if (P) h += '<p>The point you tapped (' + X().where(r.probes[0]) + ') went from ' + num(P[0]) + ' to ' + num(P[e]) + DEG + '.</p>';
    if (t.base) h += '<p>At rest the temperatures run from ' + num(t.base.lo) + ' to ' + num(t.base.hi) + DEG + '.</p>';
    h += '<h3>The run</h3><table>';
    function row(a, b) { h += '<tr><td>' + a + '</td><td>' + b + '</td></tr>'; }
    row('Start', num(Hc().t0) + DEG + ' everywhere, with the heating and cooling put on at once');
    row(r.level ? 'Settling time' : 'Time for heat to spread', 'about ' + secs(r.tau));
    row('Followed for', secs(r.len) + ' in ' + grp(r.steps) + ' steps of ' + secs(r.dt));
    row('Rule', t.q.theta === 1 ? 'backward Euler (steady)' : 'trapezoidal (finer)');
    row('Unknowns', grp(r.n));
    if (r.solver) row('Solver', ({ sparse: 'factored once (sparse)', cg: 'conjugate gradients, ' + num(t.its / r.steps) + ' rounds a step' }[r.solver] || r.solver) + ', ' + num(t.bytes / 1e6) + ' MB');
    row('Time taken', num((t.setup + t.ms) / 1000) + ' s (' + num(t.ms / r.steps) + ' ms a step)');
    h += '</table><h3>What this is</h3><p>The heat equation is stepped with the rule above, with the heat that each node can store gathered at the node. Both rules stay stable for any step. The heating and cooling do not change during the run, and the heat values do not change with temperature. <b>Stress now</b>, in the bar, solves the stresses with the temperatures of the instant on show as the load.</p>';
    $('hcBody').innerHTML = h; openS('heatC');
  }

  /* ---------- the details of the temperatures on show ---------- */
  function details(r) {
    var h = '', Tn = r.T, i, loAt = r.loAt, hiAt = r.hiAt, hc = Hc();
    if (r.timeNote) h += '<p class="warn">' + r.timeNote + '</p>';
    if (!(loAt >= 0) || !(hiAt >= 0)) { loAt = 0; hiAt = 0; for (i = 1; i < Tn.length; i++) { if (Tn[i] < Tn[loAt]) loAt = i; if (Tn[i] > Tn[hiAt]) hiAt = i; } }
    h += '<p>Highest temperature</p><div class="big">' + num(r.hi) + DEG + '</div><p>at ' + X().where(hiAt) + '.</p>';
    h += '<p>Lowest temperature</p><div class="big">' + num(r.lo) + DEG + '</div><p>at ' + X().where(loAt) + '. Tap a point of the picture to read its temperature.</p>';
    if (r.timeNote) return h + theory('heatt') + LIMITS;
    h += '<h3>Where the heat goes</h3><table><tr><th></th><th>Heat W</th></tr>';
    function row(a, v) { h += '<tr><td>' + a + '</td><td>' + num(v) + '</td></tr>'; }
    if (r.nT) { row('In through the parts held at a temperature', r.qin); row('Out through the parts held at a temperature', r.qout); }
    if (r.nQ) row('Heat flows that were set (plus in)', r.qflow);
    if (hc.q) row('Made inside', r.qgen);
    if (r.nH) row('Passed to the fluids (minus: taken from them)', r.film);
    h += '</table><p>At rest the heat that comes in goes out again, so the lines balance. The largest heat flow in the material is ' + num(r.maxFlux) + ' W/m².</p>';
    h += '<h3>The calculation</h3><p>' + grp(r.n) + ' unknown temperatures, one for every node that is not held, solved in ' + grp(r.ms) + ' ms on this device' + (r.solver ? ' (' + ({ sparse: 'factored, sparse', cg: 'conjugate gradients, ' + grp(r.iterations) + ' rounds' }[r.solver] || r.solver) + ')' : '') + '. Conductivity ' + num(hc.k) + ' W/m·K.' +
      (X().shell() ? ' A plate or shell has one temperature through its thickness, and a fluid touches one of its faces.' : '') + '</p>' + theory();
    return h + LIMITS;
  }
  /* the lines that lead to the Reference */
  function theory(more) { return FEMRef.lines([{ part: 'Heat', kind: 'conduction through the same elements, with one temperature at each node', refs: ['heat'].concat(more || []) }]); }
  var LIMITS = '<h3>What this can and cannot show</h3><p>It shows how heat spreads by conduction through the material, with parts held at a temperature, heat flows and heat passed to a fluid by a film coefficient. It does not show radiation, flow of the fluid itself, melting, or heat values that change with temperature. The colours are the temperatures at the nodes. Use it to learn and to compare, not to approve a design.</p>';

  /* ---------- the rows, as the screen stands ---------- */
  function sync() {
    var k = K(); if (!k || !$('oSHeat') || !k.example()) return;
    var ui = k.ui, r = ui.result, hot = ui.mode === 'result' && !!(r && r.heat), on = X().heatSet();
    $('oSHeat').hidden = ui.mode !== 'heat'; $('oSHeatRes').hidden = !hot; $('heatBar').hidden = !T;
    $('bSHeat').classList.toggle('on', on);
    if (ui.mode !== 'heat') disarm();
    if (ui.mode === 'heat') {
      var h = Hc(), reg = X().region(ui.sel), b = reg ? h.bc[reg.name] || null : null, n = Object.keys(h.bc).length;
      $('hSHeat').hidden = !!reg; $('selSHeat').hidden = !reg; $('kindH').hidden = !reg;
      $('hSHeat').textContent = n ? 'Tap a named edge or face to change how it is heated or cooled.' : 'Tap a named edge or face to heat or cool it.';
      if (reg) { $('selSHeat').textContent = reg.name; each('#kindH button', function (q) { q.classList.toggle('on', q.getAttribute('data-hk') === (b ? b.k : 'none')); }); }
      $('valHWrap').hidden = !b; $('valH2Wrap').hidden = !(b && b.k === 'h');
      if (b) {
        $('heatUnit').textContent = UNIT[b.k];
        if (document.activeElement !== $('heatVal')) $('heatVal').value = plain(b.v);
        if (b.k === 'h' && document.activeElement !== $('heatTa')) $('heatTa').value = plain(b.ta);
      }
      $('tHUse').classList.toggle('on', !!h.on); $('tHUse').setAttribute('aria-pressed', h.on ? 'true' : 'false');
      $('bHClear').hidden = !n;
    }
    if (hot) {
      $('resHMax').textContent = 'Temperature ' + num(r.lo) + ' to ' + num(r.hi) + DEG;
      $('bHStress').hidden = !!r.timeNote; $('bHTime2').hidden = !!r.timeNote;
    }
  }

  /* ---------- set-up ---------- */
  function add(parent, html, before) { var d = document.createElement('div'); d.innerHTML = html; while (d.firstChild) parent.insertBefore(d.firstChild, before || null); }
  function box(id, aria) { return '<input id="' + id + '" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" spellcheck="false" aria-label="' + aria + '">'; }
  function field(name, key, unit) { return '<label class="field"><span>' + name + '</span><input data-hv="' + key + '" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" spellcheck="false"><span class="u">' + unit + '</span></label>'; }
  function init() {
    if (!$('oSResult') || !$('bSHeat') || !$('backdrop') || typeof FEMSX === 'undefined' || !FEMSX.heatRun || typeof FEMHeat === 'undefined') return;
    add($('oSResult').parentNode, '<div id="oSHeat" class="orow" hidden><span class="hint" id="hSHeat"></span><span class="resmax" id="selSHeat" hidden></span>' +
      '<div class="seg" id="kindH" role="group" aria-label="What this part does to the heat" hidden><button data-hk="none">None</button><button data-hk="T">Temperature</button><button data-hk="q">Heat flow</button><button data-hk="h">Fluid</button></div>' +
      '<label class="val" id="valHWrap" hidden>' + box('heatVal', 'Value') + '<span id="heatUnit"></span></label>' +
      '<label class="val" id="valH2Wrap" hidden><span>fluid at</span>' + box('heatTa', 'Temperature of the fluid') + '<span>°C</span></label>' +
      '<button id="bHSolve" class="chip primary">Solve heat</button><button id="bHTime" class="chip">In time</button><button id="tHUse" class="chip" aria-pressed="false" aria-label="Use the temperatures as a load in Solve">Use in Solve</button>' +
      '<button id="bHVals" class="chip">Heat values</button><button id="bHClear" class="chip danger" hidden>Clear heat</button></div>' +
      '<div id="oSHeatRes" class="orow" hidden><span class="resmax" id="resHMax"></span><button id="bHStress" class="chip primary">Stress from this</button><button id="bHTime2" class="chip">In time</button><button id="bHDetails" class="chip">Details</button><button id="bHBack" class="chip">Heat set-up</button></div>' +
      '<div id="heatBar" class="orow" hidden><button id="hPlay" class="chip">Play</button><input id="hPos" type="range" min="0" max="1" value="0" aria-label="Time in the run">' +
      '<span id="hNow" class="resmax"></span><button id="hStress" class="chip">Stress now</button><button id="hChart" class="chip">Chart</button><button id="hClose" class="chip">Close</button></div>', $('oSResult'));
    add(document.body, '<div id="heatS" class="sheet" hidden><div class="head"><h2>Heat values</h2><button class="btn" data-xh>Done</button></div>' +
      '<p>One set of heat values for the whole structure. The density is the one under Examples and values.</p>' +
      field('Conductivity k', 'k', 'W/m·K') + field('Specific heat c', 'c', 'J/kg·K') + field('Expansion per degree α', 'al', '10⁻⁶/K') + field('Heat made inside', 'q', 'W/m³') +
      '<h3>Temperatures</h3>' + field('Everywhere, before heating or cooling', 't0', '°C') + field('Free of stress at', 'tref', '°C') +
      '<p>The first is where a run in time starts, and what the whole structure has when nothing heats or cools it. The second is the temperature at which the structure was built or fitted: only the difference from it causes stress.</p>' +
      '<h3>How to use</h3><ol><li>Tap a named edge or face. <b>Temperature</b> holds it at a value, <b>Heat flow</b> puts that many watts through it, and <b>Fluid</b> lets it pass heat to a fluid at a temperature, with a film coefficient (about 5 to 25 W/m²K in still air, 500 to 10,000 in water).</li>' +
      '<li><b>Solve heat</b> shows the temperatures at rest. <b>In time</b> follows them from the even start.</li><li><b>Use in Solve</b> adds the temperatures to the loads, so Solve shows the stresses they cause together with the loads you set.</li></ol></div>' +
      '<div id="heatT" class="sheet" hidden><div class="head"><h2>Temperatures in time</h2><button class="btn" data-xh>Done</button></div><p id="htWhat"></p>' +
      '<label class="field"><span>Follow for</span>' + box('htLen', 'Time to follow') + '<span class="u" id="htLenU">s</span></label>' +
      '<label class="field"><span>Steps</span><input id="htSteps" type="number" inputmode="numeric" step="1" min="10" max="5000"><span class="u"></span></label>' +
      '<div class="seg" id="htRule" role="group" aria-label="Stepping rule"><button data-th="1">Steady</button><button data-th="0.5">Finer</button></div><p id="htRuleHint"></p>' +
      '<p id="htInfo"></p><div class="btnrow"><button class="btn primary" id="htRun">Run</button></div></div>' +
      '<div id="heatC" class="sheet" hidden><div class="head"><h2>The run in time</h2><button class="btn" data-xh>Done</button></div><div id="hcBody"></div></div>');
    each('[data-xh]', function (b) { b.addEventListener('click', closeSheet); });
    $('backdrop').addEventListener('click', function () { shut(); jobNo += pending || T ? 0 : 1; });   // a plan still being worked out for the sheet is dropped
    each('#kindH button', function (b) { b.addEventListener('click', function () { setKind(b.getAttribute('data-hk')); }); });
    $('heatVal').addEventListener('change', function () { setVal(this, false); });
    $('heatTa').addEventListener('change', function () { setVal(this, true); });
    ['heatVal', 'heatTa', 'htLen', 'htSteps'].forEach(function (id) { $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter' && this.blur) this.blur(); }); });
    $('bHSolve').addEventListener('click', solveHeat);
    $('bHTime').addEventListener('click', openTime); $('bHTime2').addEventListener('click', openTime);
    $('tHUse').addEventListener('click', useIt);
    $('bHVals').addEventListener('click', function () { fillVals(); openS('heatS'); });
    $('bHClear').addEventListener('click', clearAll);
    $('bHStress').addEventListener('click', stressOf);
    $('bHDetails').addEventListener('click', function () { X().sheet(); });
    $('bHBack').addEventListener('click', function () { X().setMode('heat'); });
    $('heatS').addEventListener('change', function (e) { if (e.target.getAttribute && e.target.getAttribute('data-hv')) setHv(e.target); });
    $('heatS').addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.blur) e.target.blur(); });
    each('#htRule button', function (b) { b.addEventListener('click', function () { O.theta = +b.getAttribute('data-th'); fillTime(); }); });
    $('htLen').addEventListener('change', function () { var v = numIn(this.value); O.len = v > 0 ? v * lenUnit[0] : 0; replan(); fillTime(); });
    $('htSteps').addEventListener('change', function () { var v = Math.round(parseFloat(this.value)); if (v >= 10 && v <= 5000) O.steps = v; replan(); fillTime(); });
    $('htRun').addEventListener('click', start);
    $('hPlay').addEventListener('click', play);
    $('hStress').addEventListener('click', stressNow);
    $('hChart').addEventListener('click', chart);
    $('hClose').addEventListener('click', function () { left(); });
    $('hPos').addEventListener('input', function () { if (T && T.done) { stopPlay(); showFrame(+this.value, false); } });
    sync();
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { if (window.console) console.error(err); }
  return { sync: sync, left: left, details: details, open: openTime, chart: chart, run: function () { return T; }, opts: O, plan: function () { return planNow; },
    start: function (o) { if (o) { if (o.len >= 0) O.len = o.len; if (o.steps > 0) O.steps = o.steps; if (o.theta > 0) O.theta = o.theta; } planNow = null; return start(); } };
})();
