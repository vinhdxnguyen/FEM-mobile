/* FEM Sketch: the status box under the picture. Its first line says what the solver takes on this device: the time of the run, the solver's memory
   and its speed. Its second line is the size of the mesh. A tap hides the box and gives its room to the picture; a small button in the strip under
   it brings it back. The choice holds on every screen and is kept for the next visit.

   The three figures of a run are measured here, while it goes:
     time     from the start of the run to its answer.
     memory   what the solver's core has taken from the browser. It can only grow while the core lives, so it is the most the run took. A run that
              fits in what an earlier one had taken shows the most it had in use at once instead.
     speed    the arithmetic the solver did over the time that took it, both counted in the core (core-rs/src/meter.rs).
   What a page cannot see is left out, not guessed: the clock and the load of the processor, the memory the device has left, and the memory of
   the page around the solver.

   Runs on the second thread tell of themselves through bg.js (FEMBG.watch). A run on the page's own thread is put between start and stop,
   or handed to run(kind, work). The mesh comes from the screen itself: mesh(screen, key, count), where the key changes whenever the mesh may have, and
   count() gives { parts: [[number, 'shell', 'shells'], ...], nodes, free } or null. It is only asked for when the box has to show it. */
var FEMMeter = (function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  var KEY = 'femmobile.meter', TICK = 200, SHORT = 20;   // SHORT: ms of arithmetic under which a phone's clock, which may step by 1 ms, cannot tell a speed
  var NAME = { solve: 'Solve', modes: 'Modes', time: 'In time', heat: 'Heat', heattime: 'Heat in time' };
  var KIND = { solveS: 'solve', modesS: 'modes', timeS: 'time', heatS: 'heat', heatTimeS: 'heattime', call: 'modes' };   // the jobs of bg.js
  var run = null, last = null, far = 0, shown = true, timer = 0, box = {}, size = {}, looking = 0, meshText = '';

  function clock() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function near() { return typeof FEMW !== 'undefined' && FEMW ? FEMW.x.memory.buffer.byteLength : 0; }   // the core on the page, in bytes
  function begin(kind, held) { run = { kind: kind, t0: clock(), held: held, mem: 0, ops: 0, ms: 0, how: '' }; clearInterval(timer); timer = setInterval(paint, TICK); paint(); }
  function take(q) { if (!run) return; run.mem = Math.max(run.mem, q.held > run.held ? q.held : q.most); run.ops = q.ops; run.ms = q.ms; }
  function end(how) {
    if (!run) return;
    run.time = clock() - run.t0; run.how = how;
    if (how && (how !== 'failed' || run.ops)) last = run;   // no run after all where the page takes the job over, or where the solver turned it down before any work: a sketch without a support
    run = null;
    clearInterval(timer); timer = 0; paint();
  }

  /* ---------- the words ---------- */
  function mb(b) { var v = b / 1e6; return (v < 9.95 ? v.toFixed(1) : String(Math.round(v))) + ' MB'; }
  function secs(ms) { var s = ms / 1000; return ms < 99.5 ? Math.max(1, Math.round(ms)) + ' ms' : s < 99.95 ? s.toFixed(1) + ' s' : Math.floor(Math.round(s) / 60) + ' min ' + Math.round(s) % 60 + ' s'; }
  function speed(r) { return r.ms >= SHORT && r.ops > 0 ? (r.ops / r.ms / 1e6).toFixed(1) + ' GFLOP/s' : ''; }
  function words() {
    var r = run || last;
    if (!r) return { time: 'No run yet', timev: '', mem: 'Solver memory', memv: mb(near() + far), speed: '', speedv: '' };
    var n = NAME[r.kind] || 'Run', v = speed(r);
    return { time: r.how === 'stopped' ? 'Stopped at' : r.how === 'failed' ? n + ' failed at' : n, timev: secs(run ? clock() - r.t0 : r.time),
      mem: run ? 'Memory' : 'Memory peak', memv: r.mem ? mb(r.mem) : '…', speed: v || run ? '' : 'too short for a speed', speedv: v };
  }
  function put(el, label, value) { el.firstChild.textContent = label + (label && value ? ' ' : ''); el.lastChild.textContent = value; }
  function paint() {
    if (!box.line) return;
    var w = words();
    if (shown) { put(box.time, w.time, w.timev); put(box.mem, w.mem, w.memv); put(box.speed, w.speed, w.speedv); }
    box.root.classList.toggle('busy', !!run);
    if (box.now) box.now.textContent = 'Right now the solver holds ' + mb(near() + far) + '.' + (last && !run ? ' Last run: ' + [(NAME[last.kind] || 'Run') + (last.how === 'done' ? '' : ' (' + last.how + ')') + ' ' + secs(last.time), 'memory peak ' + mb(last.mem), speed(last)].filter(Boolean).join(', ') + '.' : '');
  }

  /* ---------- the mesh ---------- */
  function grp(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function thou(n, from) { return n < 1000 ? String(n) : n < 999500 ? (n / 1000).toFixed(n < from ? 1 : 0) + 'k' : (n / 1e6).toFixed(2) + 'M'; }
  function short(n) { return thou(n, 99950); }
  function shorter(n) { return thou(n, 9950); }
  function meshWords(q, num) {
    if (!q) return 'No mesh yet: nothing is drawn';
    return q.parts.concat([[q.nodes, 'node', 'nodes'], [q.free, 'unknown', 'unknowns']]).map(function (p) { return num(p[0]) + '\u00a0' + (p[0] === 1 ? p[1] : p[2]).replace(' ', '\u00a0'); }).join(' \u00b7 ');
  }
  function screen() { var c = ' ' + document.getElementById('app').className + ' '; return c.indexOf(' m3s ') >= 0 ? '3s' : c.indexOf(' m3d ') >= 0 ? '3d' : '2d'; }
  /* full numbers where they fit in one line, thousands as k where that makes them fit, with a decimal if there is room for it, and else full numbers on two lines */
  function look() {
    looking = 0; if (!box.mesh || !shown) return;
    var s = size[screen()]; if (!s) return;
    if (!s.done) { try { s.val = s.count(); } catch (e) { s.val = null; if (window.console) console.error(e); } s.done = true; }
    meshText = meshWords(s.val, grp); box.mesh.className = '';
    if (![grp, short, shorter].some(function (num) { box.mesh.textContent = meshWords(s.val, num); return box.mesh.scrollWidth <= box.mesh.clientWidth; })) { box.mesh.textContent = meshText; box.mesh.className = 'two'; }
  }
  function lookSoon() { if (!looking) looking = setTimeout(look, 30); }
  function mesh(name, key, count) { var s = size[name]; if (!s || s.key !== key) size[name] = { key: key, count: count, done: false, val: null }; lookSoon(); }

  /* ---------- the box and its button ---------- */
  function show(on) {
    shown = !!on; box.line.hidden = !shown; box.back.hidden = shown;
    if (box.sw) box.sw.checked = shown;
    paint(); look();
  }
  function choose(on) {
    show(on);
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* storage may be off */ }
    try { window.dispatchEvent(new Event('resize')); } catch (e2) { /* the picture sizes itself on the next resize */ }   // each screen sizes its picture to the new room at once
  }
  function mount() {
    box.root = document.getElementById('meter'); if (!box.root) return;
    box.line = document.getElementById('mLine'); box.back = document.getElementById('bMeter');
    var a = document.getElementById('mRun').children; box.time = a[0]; box.mem = a[1]; box.speed = a[2]; box.mesh = document.getElementById('mMesh');
    box.now = document.getElementById('mNow'); box.sw = document.getElementById('swMeter');
    box.line.addEventListener('click', function () { choose(false); });
    box.back.addEventListener('click', function () { choose(true); });
    if (box.sw) box.sw.addEventListener('change', function () { choose(box.sw.checked); });
    window.addEventListener('resize', lookSoon);   // a turn of the phone, and a screen that closes over another
    var on = true; try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* storage may be off */ }
    show(on);
  }

  /* ---------- the runs ---------- */
  function start(kind) { if (typeof FEMW === 'undefined' || !FEMW) return; FEMW.restart(); begin(kind, near()); run.near = true; }
  function stop(how) { if (!run || !run.near) return; take(FEMW.meter()); end(how); }
  function step() { if (run && run.near) take(FEMW.meter()); }
  /* a run on the page's own thread, from start to end; r.ok false: it gave no answer */
  function work(kind, fn) { var r, ok = false; start(kind); try { r = fn(); ok = true; return r; } finally { stop(ok && !(r && r.ok === false) ? 'done' : 'failed'); } }
  /* what bg.js tells: a job begins, what it is, what it takes so far, how it ended, and what its worker holds */
  if (typeof FEMBG !== 'undefined' && FEMBG) FEMBG.watch({
    begin: function () { begin('', far); },
    kind: function (k) { if (run && !run.near) { run.kind = KIND[k] || ''; run.held = far; paint(); } },
    take: function (q) { far = q.held; if (run && !run.near) take(q); },
    end: function (how) { if (run && !run.near) end(how); },
    holds: function (bytes) { far = bytes; paint(); }
  });
  mount();
  return { start: start, step: step, stop: stop, run: work, mesh: mesh, meshText: function () { return meshText; }, show: choose, shown: function () { return shown; }, words: words, last: function () { return last; }, now: function () { return { page: near(), worker: far, run: run }; } };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMMeter;
