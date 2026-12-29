/* FEM Sketch: the examples of Machine learning on the plates, shells and solids screen: ML Plate here, and ML Floater in uimlfloater.js.
   Predict shows what the trained model (mlplate.js) makes of the plate on the screen. The solver then works the same plate out by itself, on the second
   thread where there is one, and the row under the picture says how far apart the two are; Model, Solver and Difference switch between them.
   A slider changes the sides, the thickness and the load, and the prediction follows it; the solver checks again when the slider rests.
   Outside what the model has learned nothing is predicted: the row says what is outside, and Solve still works.
   The model file is read when the example is first opened: from the page itself where it is on it, else from the file beside the page.
   What differs from one such example to the other is in its entry of BY: see the end of this file. */
var FEMMLUI = (function () {
  'use strict';
  if (typeof document === 'undefined') return null;
  var REST = 350;   // ms after the last move of the slider that the solver checks
  var WHO = { ml: 'Predicted by the trained model', fe: 'Worked out by the solver', diff: 'Error: model \u2212 solver' };
  var BY = {}, files = {}, now = { sig: '' }, timer = 0, keys = {}, own = false, filled = '', soon = 0, next = null;   // BY: the examples; files: the state of each model file: 'wait', 'here' or 'none'; now: the answers for the example as it is set; keys: what the slider changes in each; next: the value it has gone on to
  function $(id) { return document.getElementById(id); }
  function K() { return window.FEMSketchS; }
  function X() { return K().x; }
  function ex() { return K().example(); }
  function cfg() { return K().cfg(); }
  function clock() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function on() { var k = K(); return !!k && k.ui.on && !!ex() && !!BY[ex().id]; }
  function me() { return BY[ex().id]; }
  function eng() { return me().engine; }
  function file() { return me().file(ex().level); }
  function state() { return file() ? files[file()] || '' : 'here'; }   // a mesh with no model of its own: the engine says so
  function key() { return keys[ex().id] || me().move[0][0]; }
  function n3(v) { return String(+(+v).toPrecision(3)); }
  function pct(a, b) { var v = 100 * (a / b - 1), s = Math.abs(v); return s < 0.005 ? '0 %' : (v < 0 ? '\u2212' : '+') + (s < 0.095 ? s.toFixed(2) : s.toFixed(1)) + ' %'; }
  function ms(t) { return t < 0.095 ? t.toFixed(2) : t < 9.95 ? t.toFixed(1) : String(Math.round(t)); }

  /* ---------- the model file ---------- */
  function fetchModel() {
    var q = me(), f = file(), el = $(q.page(ex().level)); if (!f || files[f] === 'here' || files[f] === 'wait') return;
    try { if (el) { q.engine.take(JSON.parse(el.textContent)); files[f] = 'here'; return; } } catch (x) { if (window.console) console.error(x); files[f] = 'none'; return; }
    if (!window.fetch) { files[f] = 'none'; return; }
    files[f] = 'wait';
    window.fetch(f).then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); }).then(function (d) { q.engine.take(d); files[f] = 'here'; sync(); }).catch(function (x) { if (window.console) console.warn('The trained model could not be read (' + (x && x.message) + ').'); files[f] = 'none'; sync(); });
  }

  /* ---------- the answers for the plate as it is set ---------- */
  function sig() { var c = cfg(), e = ex(); return JSON.stringify([e.level, e.opt, c.sup, c.loads, c.g, c.draft, c.mats, c.pts, c.psup, c.heat && c.heat.on ? c.heat : 0]); }
  function mine() { var s = sig(); if (now.sig !== s) now = { sig: s }; return now; }
  function name(r, who) { r.ml = who !== 'fe'; r.who = WHO[who]; r.kind = who; return r; }
  /* the time of one prediction, up to the movements: a single one is too short for the clock of a phone, so it is done over and over for a few ms */
  function speed(e, q) { var t0 = clock(), n = 0, t; do { eng().predict(e, q); n++; t = clock() - t0; } while (t < 8 && n < 400); return t / n; }
  function guess() {
    var a = mine(), e = ex(), c = cfg(), q; if (a.ml || a.out) return a;
    q = eng().ask(e, c); if (!q.ok) { a.out = q.why; return a; }
    a.q = q; a.ml = name(eng().result(e, c, eng().predict(e, q)), 'ml'); return a;
  }
  function outside(w) { return 'Not predicted: ' + w[0] + (w.length > 1 ? ' (and ' + (w.length - 1) + ' more)' : '') + '. Solve still works it out.'; }
  /* live: while the slider moves */
  function predict(live) {
    if (!on()) return;
    if (state() !== 'here') { fetchModel(); if (state() !== 'here') { if (!live) X().toast(state() === 'wait' ? 'The trained model is still on its way.' : 'The trained model could not be read. Open this example once with a connection; it is then kept for use without one.', 'warn', 6000); sync(); return; } }
    if (K().busy()) return;
    var first = K().ui.mode !== 'result', a = guess();
    if (a.out) { if (!live) X().toast(outside(a.out), 'warn', 8000); sync(); return; }
    X().heatShow(a.ml, false, !live || first);
    clearTimeout(timer); timer = setTimeout(check, live ? REST : 30);
  }
  /* the solver's own answer to the same plate, without taking the picture from what is on show */
  function check() {
    clearTimeout(timer); if (!on() || K().ui.mode !== 'result') return;
    var a = mine(), e = ex(), c = cfg(); if (a.fe || a.busy || !a.ml) return;
    if (K().busy()) { timer = setTimeout(check, REST); return; }
    if (!a.t) a.t = speed(e, a.q);
    function got(r) { a.busy = false; if (r && r.ok) a.fe = name(r, 'fe'); else a.failed = true; if (now === a) sync(); }
    function here() { try { got(FEMMeter.run('solve', function () { return FEMSX.run(e, c); })); } catch (x) { if (window.console) console.error(x); got(null); } }
    a.busy = true;
    var job = X().bgOn() ? FEMSX.runBg(e, c, FEMBG, function (err, r) { if (err && err.nostart) here(); else if (err && err.stopped) { a.busy = false; } else got(err ? null : r); }) : null;
    if (!job) here();
  }
  function show(who) {
    var a = mine();
    if (who === 'ml') { predict(); return; }
    if (who === 'fe') { if (a.fe) X().heatShow(a.fe, false, true); else X().solve(); return; }
    if (!a.fe || !a.ml) return;
    if (!a.diff) a.diff = name(eng().less(ex(), cfg(), a.ml, a.fe), 'diff');
    X().heatShow(a.diff, false, true);
  }

  /* ---------- the slider ---------- */
  function moved(el) {
    var s = me().span(key()), v = +el.value; if (!isFinite(v)) return;
    v = Math.max(s[0], Math.min(s[1], v > s[0] && v < s[1] ? +v.toPrecision(3) : v));
    if (!me().slow) { goTo(v); return; }
    $('mlVal').textContent = me().text(key(), v); next = v; if (!soon) soon = setTimeout(function () { soon = 0; if (on() && next !== null) { var w = next; next = null; goTo(w); } }, 0);
  }
  function goTo(v) { own = true; try { me().put(key(), v); if (state() === 'here') predict(true); else sync(); } finally { own = false; } }
  function step(d) {
    var s = me().span(key()), v0 = me().value(key()), own = me().step, v = own ? own(key(), v0, d) : v0 + d * (s[1] - s[0]) / 40, r = +v.toPrecision(own ? 4 : 3); if (!own && Math.abs(v) < 1e-9 * (s[1] - s[0])) r = 0;
    me().put(key(), r > s[1] || r < s[0] ? Math.max(s[0], Math.min(s[1], v)) : r); if (state() === 'here') predict(true); else sync();
  }

  /* ---------- the rows ---------- */
  function line(a, r) {
    if (state() === 'wait') return 'The trained model is on its way.';
    if (state() === 'none') return 'The trained model could not be read. Open this example once with a connection.';
    if (a.out) return outside(a.out);
    if (!r) return me().idle;
    if (a.ml && a.fe) return 'Model against solver: movement ' + pct(a.ml.maxU, a.fe.maxU) + ', stress ' + pct(a.ml.maxVm, a.fe.maxVm) + '. ' + (a.t ? ms(a.t) + ' ms against ' + ms(Math.max(1, a.fe.ms)) + ' ms.' : '');
    if (a.failed) return 'The solver gave no answer to compare with.';
    return a.ml ? 'The solver is checking it...' : 'Press Model to compare it with the prediction.';
  }
  function sync() {
    var row = $('mlS'); if (!row) return;
    var k = K(), act = on() && (k.ui.mode === 'view' || k.ui.mode === 'result') && !(k.ui.result && (k.ui.result.heat || k.ui.result.timeNote)); row.hidden = $('mlMove').hidden = !act; if (!act) return;
    if (state() === '') fetchModel();
    if (filled !== ex().id) fill();
    var a = mine(), r = k.ui.mode === 'result' ? k.ui.result : null, th = !!(r && r.th), k1 = key(), s = me().span(k1), v = me().value(k1), here = state() === 'here', el = $('mlPos');
    if (r && !r.kind && !th) a.fe = name(r, 'fe');   // Solve was pressed: this is the solver's answer
    if (r && r.kind === 'fe' && !a.ml && here && !a.out) { a.ml = guess().ml; if (a.ml) { if (!a.t) a.t = speed(ex(), a.q); } }
    if (here && !a.ml && !a.out) { var q = eng().ask(ex(), cfg()); if (!q.ok) a.out = q.why; }
    $('bMLPredict').hidden = !!r && !a.out; $('bMLPredict').disabled = !here || !!a.out; $('mlWho').hidden = !r || !!a.out || th;
    Array.prototype.forEach.call(document.querySelectorAll('[data-ml]'), function (b) { var w = b.getAttribute('data-ml'); b.classList.toggle('on', !!r && r.kind === w); b.disabled = w === 'diff' && !(a.ml && a.fe); });
    $('mlLine').textContent = line(a, r);
    el.min = s[0]; el.max = s[1]; el.step = 'any'; if (!own) el.value = v; el.disabled = !(s[1] - s[0] > 1e-9); $('bMLDn').disabled = $('bMLUp').disabled = el.disabled;
    $('mlVal').textContent = me().text(k1, v); el.setAttribute('aria-valuetext', $('mlVal').textContent); $('mlKey').value = k1;
  }
  /* the slider's list of the example that is open */
  function fill() {
    var q = me(); filled = ex().id;
    $('mlKey').innerHTML = q.move.map(function (m) { return '<option value="' + m[0] + '">' + m[1] + '</option>'; }).join('');
  }
  function mount() {
    var t = document.createElement('div');
    t.innerHTML = '<div id="mlS" class="crow" hidden><button id="bMLPredict" class="chip primary">Predict</button><div class="seg" id="mlWho" role="group" aria-label="Whose answer to show"><button data-ml="ml">Model</button><button data-ml="fe">Solver</button><button data-ml="diff">Difference</button></div><span class="hint" id="mlLine" role="status"></span></div>' +
      '<div id="mlMove" class="crow" hidden><select id="mlKey" class="rfield" aria-label="What the slider changes"></select><b id="mlVal"></b>' +
      '<div class="cpos"><button id="bMLDn" class="cstep" aria-label="Less">&#8722;</button><input id="mlPos" type="range" aria-label="Value"><button id="bMLUp" class="cstep" aria-label="More">+</button></div></div>';
    while (t.firstChild) $('optsS').appendChild(t.firstChild);
    $('bMLPredict').addEventListener('click', function () { predict(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ml]'), function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-ml')); }); });
    $('mlKey').addEventListener('change', function () { keys[ex().id] = this.value; sync(); });
    $('mlPos').addEventListener('input', function () { moved(this); });
    $('bMLDn').addEventListener('click', function () { step(-1); }); $('bMLUp').addEventListener('click', function () { step(1); });
    if (on()) sync();
  }

  /* ---------- the sheet with the details ---------- */
  function details(r) { return me().details(r, mine()); }
  function tr(c, tag) { return '<tr>' + c.map(function (x) { return '<' + (tag || 'td') + '>' + x + '</' + (tag || 'td') + '>'; }).join('') + '</tr>'; }
  function plateDetails(r, a) {
    var M = FEMML.model(), h = '', q = a.q, R, E, L;
    if (!M) return '';
    if (a.out) return '<h3>The trained model</h3><p class="warn">' + outside(a.out) + '</p>';
    if (!a.ml) return '';
    var d = a.fe && (a.diff || (a.diff = name(FEMML.less(ex(), cfg(), a.ml, a.fe), 'diff')));
    h += '<h3>The trained model beside the solver</h3><table>' + tr(['', 'Model', 'Solver', 'Diff.'], 'th') +
      tr(['Largest movement', X().fmtR(a.ml.maxU, 'u'), a.fe ? X().fmtR(a.fe.maxU, 'u') : '', a.fe ? pct(a.ml.maxU, a.fe.maxU) : '']) +
      tr(['Largest stress (von Mises)', X().fmtR(a.ml.maxVm, 's'), a.fe ? X().fmtR(a.fe.maxVm, 's') : '', a.fe ? pct(a.ml.maxVm, a.fe.maxVm) : '']) +
      (a.fe && a.t ? tr(['Time to the movements', ms(a.t) + ' ms', ms(Math.max(1, a.fe.ms)) + ' ms', Math.max(1, Math.round(Math.max(1, a.fe.ms) / a.t)) + ' × faster']) : '') + '</table>' +
      '<p>' + (d ? 'Nowhere on the plate are the two movements further apart than ' + n3(100 * d.maxU / a.fe.maxU) + ' % of the largest. ' : '') + 'The model learned from the Normal mesh' + (ex().level === 1 ? ', the one on the screen, so the difference is its own error.' : '. The solver is on another mesh here, so part of the difference is that of the two meshes.') + ' The stresses take as long after a prediction as after a solve: they are worked out from the movements in the same way.</p>';
    if (r.kind === 'fe') return h;
    R = M.range; L = M.learned; E = M.errors;
    h += '<h3>What it was asked</h3><table>' + tr(['', 'This plate', 'It has learned'], 'th') + tr(['Short side over long, r = b / a', n3(q.r), n3(R.r[0]) + ' to 1']) +
      tr(['Slenderness, τ = (t / b) √(0.7 / (1 − ν))', n3(q.tau), 'up to ' + n3(R.tau[1])]) + tr(['Loaded part of the sides', n3(100 * q.lx) + ' % and ' + n3(100 * q.ly) + ' %', n3(100 * R.part[0]) + ' to 100 %']) +
      tr(['Edges', ['none', 'one', 'both'][q.kx] + ' of the short edges and ' + ['none', 'one', 'both'][q.ky] + ' of the long ones fixed', 'simply supported or fixed']) + '</table>' +
      '<p>Outside this it gives no answer, because nothing says how wrong it would be there.</p>' +
      '<h3>How it works</h3><p>With P the whole load and D = E t³ / 12 (1 − ν²), the movement is w = w* P b² / D. The load, the size and E are exact by that rule and were not learned. w* is a sum of shapes of a vibrating beam, φ<sub>m</sub> across times ψ<sub>n</sub> along the plate, ' + M.ny + ' × ' + M.nx + ' of them, and the two turns are sums of their slopes.</p>' +
      '<p>Each shape alone would move by h<sub>mn</sub> = r l<sub>mn</sub> / (r⁴ a<sub>n</sub> + 2 r² b<sub>m</sub> b<sub>n</sub> + a<sub>m</sub>), where l<sub>mn</sub> is the mean of the shape over the loaded part. The network adds how the shapes work together: c = h + s · Wᵀ( g(r, τ, edges) · Lᵀh ), with g a network of two hidden layers of ' + L.hidden + '. It is linear in the load, as K u = f is.</p>' +
      '<h3>How it was trained</h3><p>' + X().grp(L.plates) + ' plates drawn at random were solved with this app’s own solver, and the ' + X().grp(L.numbers) + ' numbers of the network were fitted to them in ' + L.seconds + ' s on a computer. The app only reads the result.' + (E ? ' On ' + X().grp(E.plates) + ' plates it had never seen, the largest movement was off by ' + E.movement[0] + ' % in the middle of the list, by ' + E.movement[1] + ' % or less in 95 of 100, and by ' + E.movement[2] + ' % at worst. For the largest stress it was ' + E.stress[0] + ' %, ' + E.stress[1] + ' % and ' + E.stress[2] + ' %.' : '') + '</p>';
    return h;
  }

  /* ---------- the entry of an example ----------
     engine: { take, ask, predict, result, less, model }; file(level), page(level): the name of the model file for a size of the mesh and of the element of the page that holds it; idle: the row before anything is asked;
     move, span, value, put, text: the slider, step(k, v, way): the next value beside v, where a fortieth of the way is not it; slow: only the latest value is worked out while it moves. */
  var MOVE = [['x', 'Load, along x'], ['y', 'Load, along y'], ['lx', 'Load, length in x'], ['ly', 'Load, length in y'], ['a', 'Side along x'], ['b', 'Side along y'], ['t', 'Thickness']];
  /* the values the slider goes through: those the model has learned, for the plate as it is */
  function span(k) {
    var o = ex().opt, m = cfg().mats[0], R = state() === 'here' ? FEMML.model().range : { r: [1 / 3, 1], tau: [0, 0.1], part: [0.1, 1] }, r = R.r[0], short = Math.min(o.a, o.b);
    if (k === 'x') return [-(o.a - o.lx) / 2, (o.a - o.lx) / 2];
    if (k === 'y') return [-(o.b - o.ly) / 2, (o.b - o.ly) / 2];
    if (k === 'lx') return [o.a * R.part[0], o.a];
    if (k === 'ly') return [o.b * R.part[0], o.b];
    if (k === 'a') return [o.b * r, o.b / r];
    if (k === 'b') return [o.a * r, o.a / r];
    return [Math.max(1e-4, 0.002 * short), R.tau[1] * short / Math.sqrt(0.7 / (1 - m.nu))];
  }
  function value(k) { return k === 't' ? cfg().mats[0].t : ex().opt[k]; }
  function put(k, v) {   // the load keeps its place and its share of the plate when a side changes
    var o = ex().opt, n = {}, f;
    if (k === 't') { cfg().mats[0].t = v; X().changed(2); return; }
    n[k] = v;
    if (k === 'a') { f = v / o.a; n.x = o.x * f; n.lx = o.lx * f; } else if (k === 'b') { f = v / o.b; n.y = o.y * f; n.ly = o.ly * f; }
    X().nums(n);
  }
  BY.mlplate = {
    engine: FEMML, file: function () { return 'ml-plate.json'; }, page: function () { return 'mlPlateModel'; },
    move: MOVE, span: span, value: value, put: put, text: function (k, v) { return k === 't' ? n3(v * 1000) + ' mm' : n3(v) + ' m'; }, details: plateDetails,
    idle: 'A trained model predicts this plate, and the solver checks it.'
  };

  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount(); } catch (e) { if (window.console) console.error(e); }
  /* both answers for the example as it is set, and in auto where the Auto range of each stress ends for both (see scaleOf in ui3s.js) */
  function pair() { if (!on()) return null; var a = mine(); if (!a.auto) a.auto = {}; return a; }
  return { on: on, pair: pair, sync: sync, predict: function () { predict(); }, details: details, show: show, check: check, state: function () { return { file: state(), now: now, key: key() }; }, move: function (k, v) { keys[ex().id] = k; me().put(k, v); predict(true); },
    BY: BY, tools: { X: X, ex: ex, cfg: cfg, n3: n3, pct: pct, ms: ms, tr: tr, outside: outside, name: name } };
})();
