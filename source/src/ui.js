/* FEM Sketch user interface: touch drawing, supports, loads, solve, results, vibration modes. */
/* The colour range and the units of the results, shared by the 2D, the plates, shells and solids, and the floater screens.
   Values are kept in m and Pa; a unit only changes how they are shown and typed. */
var FEMRange = (function () {
  'use strict';
  var UNITS = { u: [['mm', 1e3], ['m', 1]], s: [['MPa', 1e-6], ['kPa', 1e-3], ['Pa', 1]] };
  function kindOf(id) { return id === 'u' ? 'u' : 's'; }
  function unitOk(kd, u) { return UNITS[kd].some(function (q) { return q[0] === u; }) ? u : UNITS[kd][0][0]; }
  function factor(kd, u) { var L = UNITS[kd]; for (var i = 0; i < L.length; i++) if (L[i][0] === u) return L[i][1]; return L[0][1]; }
  function num(x) {   // three figures, thousands grouped
    x = +(+x).toPrecision(12); var a = Math.abs(x); if (!isFinite(x)) return '–'; if (a < 1e-9) return '0';
    if (a >= 1e4 && a < 1e15) return (x < 0 ? '-' : '') + Math.round(a).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return a >= 100 ? x.toFixed(0) : a >= 10 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : a >= 1e-3 ? String(+x.toPrecision(3)) : x.toExponential(1);
  }
  function plain(x) { return x === 0 ? '0' : String(+x.toPrecision(4)); }   // for a box to type in
  /* the full range of a result: 0 to the largest, or the larger size either way on both sides of 0 for a signed one */
  function auto(signed, lo, hi) { var m = signed ? Math.max(-lo, hi) : hi; if (!(m > 0)) m = 1; return signed ? [-m, m] : [0, m]; }
  /* The colour scale of a result. d: its lowest and highest value; want: undefined, 'full' for its full range, or the two ends typed by hand;
     q: the size that 99 % of the drawn surface stays below, for a result that can have the Auto range (null for one that cannot).
     Auto ends at q, on both sides of 0 for a signed result, where the largest size is more than 1.5 times q; else nothing stands out and it is the full range.
     held: it ended at q a moment ago, while a slider moves: it then goes back only under 1.35, so that the colours do not jump to and fro. */
  function scale(f, kd, u, d, want, q, held) {
    var hand = Array.isArray(want), can = q !== null && q !== undefined, F = auto(!!f.signed, d[0], d[1]), cut = !hand && can && want !== 'full' && q > 0 && F[1] > (held ? 1.35 : 1.5) * q;
    return { f: f, kd: kd, u: u, k: factor(kd, u), d: d, R: hand ? want.slice() : cut ? [f.signed ? -q : 0, q] : F, own: hand, can: can, how: hand ? 'hand' : can && want !== 'full' ? 'auto' : 'full', cut: cut };
  }
  function t(v, R) { var x = (v - R[0]) / (R[1] - R[0]); return x < 0 ? 0 : x > 1 ? 1 : x; }
  function fmt(v, kd, u) { u = unitOk(kd, u); return num(v * factor(kd, u)) + ' ' + u; }
  /* the words at the two ends of the colour bar; a mark shows that some values lie beyond that end and take its colour */
  function ends(c) {
    var k = c.k, R = c.R, d = c.d, e = 1e-9 * Math.abs(R[1] - R[0]), z = R[0] < 0 && R[1] > 0 ? -R[0] / (R[1] - R[0]) : -1;
    return { lo: (d[0] < R[0] - e ? '\u2264 ' : '') + num(R[0] * k), hi: (d[1] > R[1] + e ? '\u2265 ' : '') + num(R[1] * k),
      zero: z > 0.2 && z < 0.8 ? z : -1, out: d[0] < R[0] - e || d[1] > R[1] + e };
  }
  /* whether a 0 fits on the colour bar between the two end words, in the font they were written in */
  function zeroFits(ctx, lo, hi, x0, w, zx) {
    var a = ctx.measureText(lo).width, b = ctx.measureText(hi).width, z = ctx.measureText('0').width / 2;
    return x0 + a + 6 < zx - z && zx + z < x0 + w - b - 6;
  }
  function rowHtml(p) {   // a form, so that the keyboard's Go key applies it too
    var box = function (s, lab, aria) { return '<label class="rr"><span>' + lab + '</span><input id="' + p + s + '" type="text" inputmode="text" enterkeyhint="go" autocomplete="off" spellcheck="false" aria-label="' + aria + '"></label>'; };
    return '<form id="' + p + 'Range" class="orow rrow" novalidate hidden>' +
      '<span class="rgrp"><select id="' + p + 'Unit" aria-label="Unit of the result"></select>' + box('Min', 'From', 'Value at the first colour') + box('Max', 'to', 'Value at the last colour') + '</span>' +
      '<span class="rgrp"><button id="' + p + 'Apply" type="submit" class="chip primary">Apply</button><button id="' + p + 'Auto" type="button" class="chip" hidden>Auto</button><button id="' + p + 'Full" type="button" class="chip">Full range</button></span></form>';
  }
  /* o: field() the result on show, or null when none shows; scale() the colour scale of the result on show, as scale() above gives it; setUnit(kind, u) keeps the unit;
     ranges() what was chosen for each result, by its key or else its id; apply() shows the result again; toast(text) */
  function control(p, o) {
    var open = false;
    function el(s) { return document.getElementById(p + s); }
    function cur() { return o.field() ? o.scale() : null; }
    function keyOf(c) { return c.f.key || c.f.id; }
    function fill(all) {
      var c = cur(); if (!c) return;
      var sel = el('Unit'), opts = UNITS[c.kd].map(function (q) { return q[0]; }).join('|');
      if (sel.getAttribute('data-k') !== opts) { sel.innerHTML = UNITS[c.kd].map(function (q) { return '<option value="' + q[0] + '">' + q[0] + '</option>'; }).join(''); sel.setAttribute('data-k', opts); }
      sel.value = c.u;
      ['Min', 'Max'].forEach(function (s, i) { var b = el(s); if (all || document.activeElement !== b) b.value = plain(c.R[i] * c.k); });
      el('Auto').hidden = !c.can; el('Full').disabled = !c.can && !c.own;   // with Auto there are two to choose from, and the one in use is lit
      [['Auto', 'auto'], ['Full', 'full']].forEach(function (q) { var on = c.can && c.how === q[1]; el(q[0]).classList.toggle('on', on); el(q[0]).setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    function numIn(t) { t = String(t).trim().replace(/\u2212/g, '-').replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? parseFloat(t) : NaN; }   // a comma or a long minus also reads
    function commit() {
      var c = cur(); if (!c) return;
      var a = numIn(el('Min').value), b = numIn(el('Max').value);
      if (!isFinite(a) || !isFinite(b)) { o.toast('Type a number in both boxes. The colours are as they were.'); fill(true); return; }
      if (!(b > a)) { o.toast('The top of the range has to be above the bottom. The colours are as they were.'); fill(true); return; }
      var e = 1e-9 * (c.R[1] - c.R[0]) * c.k; if (Math.abs(a - c.R[0] * c.k) <= e && Math.abs(b - c.R[1] * c.k) <= e) return;   // the boxes as they were
      o.ranges()[keyOf(c)] = [a / c.k, b / c.k]; o.apply(); fill(true);
    }
    function sync() {
      var on = !!o.field();
      el('RangeBtn').hidden = !on; el('RangeBtn').classList.toggle('on', open);
      el('Range').hidden = !(on && open);
      if (on && open) fill(false);
    }
    el('RangeBtn').addEventListener('click', function () { open = !open; sync(); });
    el('Unit').addEventListener('change', function () { var c = cur(); if (!c) return; o.setUnit(c.kd, unitOk(c.kd, this.value)); o.apply(); fill(true); });
    el('Range').addEventListener('submit', function (e) { e.preventDefault(); var f = document.activeElement; if (f && f.blur && el('Range').contains(f)) f.blur(); commit(); });   // Apply, or Go on the keyboard
    ['Min', 'Max'].forEach(function (s) { el(s).addEventListener('change', commit); });
    function choose(full) { var c = cur(); if (!c) return; if (full && c.can) o.ranges()[keyOf(c)] = 'full'; else delete o.ranges()[keyOf(c)]; o.apply(); fill(true); }
    el('Auto').addEventListener('click', function () { choose(false); }); el('Full').addEventListener('click', function () { choose(true); });
    return { cur: cur, sync: sync, fill: fill, isOpen: function () { return open; } };
  }
  return { UNITS: UNITS, zeroFits: zeroFits, kindOf: kindOf, unitOk: unitOk, factor: factor, num: num, auto: auto, scale: scale, t: t, fmt: fmt, ends: ends, rowHtml: rowHtml, control: control };
})();
/* How many vibration modes to work out: one setting with one range for the 2D ('2d'), the floater ('3d') and the plates, shells and solids ('s')
   screens. It shows in the row of Modes and in Parameters. Each screen keeps its own number, for the next example and the next visit. */
var FEMCount = (function () {
  'use strict';
  var MIN = 1, MAX = 30, START = { '2d': 20, '3d': 20, s: 10 };   // START: the number until the user picks one
  var WHERE = 'Choose how many beside Parameters under the picture, up to ' + MAX + '.';   // for the lists of modes
  function clean(v, scr) { return typeof v === 'number' && v >= MIN && v <= MAX && v % 1 === 0 ? v : START[scr]; }   // a saved number, or anything else in its place
  function list(scr, cls, words) {
    var h = '<select class="' + cls + '" data-nm="' + scr + '" aria-label="Number of vibration modes">', i;
    for (i = MIN; i <= MAX; i++) h += '<option value="' + i + '">' + i + (words ? i === 1 ? ' mode' : ' modes' : '') + '</option>';
    return h + '</select>';
  }
  function row(scr) { return list(scr, 'rfield', true); }
  function field(scr) { return '<h3>Vibration modes</h3><label class="field"><span>Number of modes (for Modes)</span>' + list(scr, '', false) + '</label>'; }
  function each(scr, fn) { Array.prototype.forEach.call(document.querySelectorAll('[data-nm="' + scr + '"]'), fn); }
  function bind(scr, set) { each(scr, function (el) { el.addEventListener('change', function () { set(clean(+el.value, scr)); }); }); }
  function show(scr, n) { each(scr, function (el) { el.value = String(n); }); }
  /* whether the modes in hand (R.all: every one that was worked out, R.want: how many were asked for) hold n of them, or as many of n as there are */
  function enough(R, n) { return !!R && (n <= R.all.length || n <= R.want); }
  return { MIN: MIN, MAX: MAX, START: START, WHERE: WHERE, clean: clean, row: row, field: field, bind: bind, show: show, enough: enough };
})();
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var hyp = Math.hypot, PI = Math.PI;
  var OPTSKEY = 'femmobile.controls';                                               // '0' when the controls under the drawing are hidden

  var S = { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 };          // the sketch
  var cfg = { E: 210, A: 28.5, I: 1943, rho: 7850, rhoSet: true, h: 20, hSet: true, al: 12, field: 'u', unitU: 'mm', unitS: 'MPa', grid: 0.5, gridSnap: true, askFit: true, nm: FEMCount.START['2d'], sea: FEMSea.clean(null) }; // GPa, cm2, cm4, kg/m3, cm, the result shown, m, how many modes
  var view = { s: 40, ox: 0, oy: 0, ready: false };                                // px per metre, origin on screen
  var ui = { ranges: {}, mode: 'draw', lastEdit: 'draw', sup: 'pin', kind: 'point', pVal: 10, pDir: 'down', qVal: 5, qDir: 'down', tVal: 30, pick: 'member', vec: [1, 1], sel: { on: 'point', way: 'tap', P: [], E: [] }, box: null, rm: { way: 'tap', what: 'both', items: null, src: '' },
    pending: null, result: null, readout: null, flash: null, anim: 1, scale: 1,
    modes: null, mi: 0, mAmp: 1, play: true, phase: 0 };                           // vibration modes: results, which one, drawn size, moving or held
  var undo = [], redo = [], ver = 0, cache = { ver: -1, keys: [], J: [] };
  var cv, ctx, stage, cw = 0, ch = 0, dpr = 1, pal;
  var ptrs = new Map(), gest = null, lock = false, stroke = null, toastTimer = null;

  var SUPN = { pin: 'Fixed support (pin)', clamp: 'Clamp', rollerY: 'Roller', rollerX: 'Side roller' };
  var PRESETS = [['Steel beam IPE 200', 210, 28.5, 1943, 7850, 5, 20, 12], ['Steel tube 100 x 100 x 5', 210, 18.7, 279, 7850, 5, 10, 12],
    ['Aluminium tube 50 x 50 x 3', 70, 5.64, 20.8, 2700, 5, 5, 23], ['Timber 100 x 200 mm', 11, 200, 6667, 420, 19, 20, 5], ['Concrete 300 x 300 mm', 30, 900, 67500, 2400, 3, 30, 10]];   // name, E GPa, A cm2, I cm4, density kg/m3, E / (shear stiffness per area): only for the estimate of how far slender-beam theory is off, depth cm: the outer fibre is half of it from the centre, thermal expansion in millionths per degree
  function alOf(E) { return E > 150 ? 12 : E > 50 ? 23 : E > 20 ? 10 : 5; }   // the expansion of a material known only by its stiffness: steel, aluminium, concrete, timber
  /* What a result can be coloured by. key: the value in FEM.beamStress, or 'u' for the movement. signed: the colours run from the most negative
     to the most positive value with 0 in the middle; otherwise from 0 to the largest. */
  var FIELDS = [
    { id: 'u', menu: 'Movement', name: 'Movement' },
    { id: 'vm', menu: 'von Mises', name: 'von Mises stress', group: 1 },
    { id: 'top', menu: 'σxx along the member, highest fibre', name: 'σxx, highest fibre', signed: true, group: 1 },
    { id: 'low', menu: 'σxx along the member, lowest fibre', name: 'σxx, lowest fibre', signed: true, group: 1 },
    { id: 'ax', menu: 'σxx axial part N/A', name: 'σxx axial part N/A', signed: true, group: 1 },
    { id: 'bend', menu: 'σxx bending part M/W', name: 'σxx bending part M/W', group: 1 },
    { id: 'sh', menu: 'τxy shear V/A', name: 'τxy shear V/A', group: 1 },
    { id: 'syy', menu: 'σyy across the member', group: 1, none: 'σyy is zero in a beam. Beam theory takes the fibres to pull and push only along the member, never across it. σxx shows the stress along it.' },
    { id: 'szz', menu: 'σzz out of the plane', group: 1, none: 'σzz is zero here. A 2D frame works in the x-y plane, and beam theory has no normal stress out of that plane.' },
    { id: 'tyz', menu: 'τyz', group: 1, none: 'τyz is zero here. It would come from twisting or from loads out of the x-y plane, and a 2D frame has neither.' },
    { id: 'tzx', menu: 'τzx', group: 1, none: 'τzx is zero here. It would come from twisting or from loads out of the x-y plane, and a 2D frame has neither.' },
    { id: 'p1', menu: 'Principal stress, largest σ1', name: 'Largest principal stress σ1', signed: true, group: 1 },
    { id: 'p3', menu: 'Principal stress, smallest σ3', name: 'Smallest principal stress σ3', signed: true, group: 1 }];
  var LIVE = FIELDS.filter(function (f) { return !f.none; });   // the results that can be shown
  function fieldOf(id) { for (var i = 0; i < LIVE.length; i++) if (LIVE[i].id === id) return LIVE[i]; return LIVE[0]; }
  function anyField(id) { for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].id === id) return FIELDS[i]; return null; }
  var SHEAR_K = 5;   // the same ratio for values typed in by hand: a steel I-section or tube
  var MODE_SIZE = 0.08, MODE_BEAT = 1.8;   // drawn movement as a share of the sketch's size, seconds per swing on screen
  var STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

  /* ---------- small helpers ---------- */
  function palette() {
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    pal = dark ? { bg: '#0e1116', minor: '#171c24', major: '#232a35', axis: '#3a4454', member: '#e6e8ec', ghost: '#6b7482', text: '#9aa3b2',
      accent: '#5b8dff', sup: '#2dd4bf', load: '#f87171', raw: 'rgba(91,141,255,.5)', bubble: 'rgba(30,35,44,.96)', bubbleText: '#e6e8ec', water: 'rgba(91,141,255,.14)', surf: '#5b8dff', bed: '#b08968' }
      : { bg: '#f6f7f9', minor: '#eceef2', major: '#dde1e7', axis: '#c3c9d3', member: '#1f2937', ghost: '#9aa3b2', text: '#6b7280',
        accent: '#2563eb', sup: '#0f766e', load: '#dc2626', raw: 'rgba(37,99,235,.42)', bubble: 'rgba(255,255,255,.97)', bubbleText: '#111827', water: 'rgba(37,99,235,.09)', surf: '#2563eb', bed: '#8a6a45' };
  }
  function w2s(p) { return [view.ox + p[0] * view.s, view.oy - p[1] * view.s]; }
  function s2w(x, y) { return [(x - view.ox) / view.s, (view.oy - y) / view.s]; }
  function gridR(v) { return Math.round(Math.round(v / cfg.grid) * cfg.grid * 1e6) / 1e6; }
  function trim(v, d) { return (+v.toFixed(d)).toString(); }
  function fLen(v) { return trim(v, 2) + ' m'; }
  function f3(v) { var a = Math.abs(v); if (a < 1e-9) return '0'; return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a >= 0.01 ? v.toFixed(3) : v.toExponential(1); }
  function f4(v) { var a = Math.abs(v); if (!isFinite(v)) return '\u2013'; if (a < 1e-12) return '0'; return a >= 1000 ? v.toFixed(0) : a >= 1e-3 ? String(+v.toPrecision(4)) : v.toExponential(2); }   // four figures, for frequencies
  function fHz(m) {
    if (!m.rough) return f4(m.f);
    var dg = Math.max(1, Math.min(3, Math.floor(-Math.log10(m.err))));
    return '\u2248 ' + (m.f >= 1e-3 && m.f < 1e6 ? String(+m.f.toPrecision(dg)) : m.f.toExponential(dg - 1));
  }
  function fPk(v) { var a = Math.abs(v); if (!isFinite(v)) return '\u2013'; return a >= 1e-4 && a < 1e4 ? String(+v.toPrecision(3)) : v.toExponential(2); }   // three figures, for the peak of a mode shape
  /* How much too high slender-beam theory puts a mode, as a fraction of its frequency. rot is the share that the turning of the cross-sections
     would add to the modal mass; shear deformation adds about E/(kG) times as much again, taken as 5 here (a steel I-section). */
  function shearK() { var k = SHEAR_K; PRESETS.forEach(function (p) { if (p[1] === cfg.E && p[2] === cfg.A && p[3] === cfg.I) k = p[5]; }); return k; }
  /* How far slender-beam theory puts a mode too high: with shear and rotary inertia, w² falls by about 1 + (1 + E/kG) * (rotary share), exact to first order for a pinned beam */
  function tooHigh(m) { return Math.sqrt(1 + (1 + shearK()) * (m.rot || 0)) - 1; }
  function stars(m) { var t = tooHigh(m); return t > 0.2 ? ' **' : t > 0.03 ? ' *' : ''; }
  function primLen(pr) { var P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, s = 0; for (var j = 0; j < m; j++) s += FEM.dist(P[j], P[(j + 1) % n]); return s; }
  function bounds() {
    var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    S.prims.forEach(function (pr) { pr.pts.forEach(function (p) { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; }); });
    return isFinite(a) ? { x0: a, y0: b, x1: c, y1: d, diag: hyp(c - a, d - b) } : null;
  }

  /* ---------- snapping ---------- */
  function topo() {
    if (cache.ver !== ver) {
      cache.ver = ver; cache.J = FEM.junctions(S.prims);
      var k = [], mid = [];
      S.prims.forEach(function (pr) {
        var P = pr.pts, n = P.length;
        if (pr.kind === 'line') { k.push(P[0], P[1]); mid.push([(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]); }
        else if (pr.kind === 'circle') k.push(P[0], P[n >> 2], P[n >> 1], P[(3 * n) >> 2]);
        else if (pr.kind === 'free' && n <= 8) P.forEach(function (p) { k.push(p); });
        else if (!pr.closed) k.push(P[0], P[n - 1]);
        else k.push(P[0]);
      });
      cache.J.forEach(function (p) { k.push(p); });
      S.supports.forEach(function (s) { k.push([s.x, s.y]); });
      S.ploads.forEach(function (l) { k.push([l.x, l.y]); });
      cache.pts = k; cache.keys = k.concat(mid);   // pts: the joints a box can take; keys add the middle of each straight line, which a tap can take
    }
    return cache;
  }
  function nearestKey(w, r) {
    var keys = topo().keys, best = null;
    for (var i = 0; i < keys.length; i++) { var d = hyp(keys[i][0] - w[0], keys[i][1] - w[1]); if (d <= r && (!best || d < best.d)) best = { p: keys[i], d: d }; }
    return best;
  }
  /* Closest point on the sketch. On circles and arcs it lands on a vertex unless raw is set. */
  function nearestGeom(w, r, raw) {
    var best = null;
    for (var i = 0; i < S.prims.length; i++) {
      var pr = S.prims[i], P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, round = !raw && (pr.kind === 'circle' || pr.kind === 'arc');
      for (var j = 0; j < m; j++) {
        var a = P[j], b = P[(j + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        var t = L2 > 0 ? ((w[0] - a[0]) * dx + (w[1] - a[1]) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        var px = a[0] + t * dx, py = a[1] + t * dy, d = hyp(w[0] - px, w[1] - py);
        if (d <= r && (!best || d < best.d)) {
          if (round) { var vx = t < 0.5 ? a : b; if (hyp(w[0] - vx[0], w[1] - vx[1]) <= r) { px = vx[0]; py = vx[1]; } }
          best = { p: [px, py], d: d, prim: pr, a: a, b: b };
        }
      }
    }
    return best;
  }
  function snapNew(w) {
    var px = 1 / view.s, k = nearestKey(w, 16 * px);
    if (k) return { p: [k.p[0], k.p[1]], how: 'key' };
    var g = nearestGeom(w, 12 * px);
    if (g) { var q = gridAlong(g); return { p: [q[0], q[1]], how: 'geom' }; }
    if (cfg.gridSnap) return { p: [gridR(w[0]), gridR(w[1])], how: 'grid' };
    return { p: [w[0], w[1]], how: 'none' };
  }
  /* The hit point moved to the grid along a level or upright member. */
  function gridAlong(g) {
    var p = g.p, a = g.a, b = g.b, v;
    if (cfg.gridSnap && (g.prim.kind === 'line' || g.prim.kind === 'free')) {
      if (Math.abs(a[1] - b[1]) < 1e-9) { v = gridR(p[0]); if (v >= Math.min(a[0], b[0]) && v <= Math.max(a[0], b[0])) { p = [v, a[1]]; p.onGrid = true; } }
      else if (Math.abs(a[0] - b[0]) < 1e-9) { v = gridR(p[1]); if (v >= Math.min(a[1], b[1]) && v <= Math.max(a[1], b[1])) { p = [a[0], v]; p.onGrid = true; } }
    }
    return p;
  }
  /* A point on the structure near a tap, for supports and point loads. */
  function pickPoint(w) {
    var px = 1 / view.s, k = nearestKey(w, 22 * px), g = nearestGeom(w, 22 * px), p = g ? gridAlong(g) : null;
    if (k && p && p.onGrid && hyp(p[0] - w[0], p[1] - w[1]) + 6 * px < k.d) return [p[0], p[1]];   // a grid point on the member that is clearly nearer the finger
    return k ? [k.p[0], k.p[1]] : p ? [p[0], p[1]] : null;
  }

  /* ---------- turning a stroke into geometry ---------- */
  var ALIGN = Math.sin(4 * PI / 180);
  function alignPair(A, B, aFree, bFree) {
    var dx = B[0] - A[0], dy = B[1] - A[1], L = hyp(dx, dy);
    if (!(L > 0)) return;
    if (Math.abs(dy) / L < ALIGN) { if (bFree) B[1] = A[1]; else if (aFree) A[1] = B[1]; }
    else if (Math.abs(dx) / L < ALIGN) { if (bFree) B[0] = A[0]; else if (aFree) A[0] = B[0]; }
  }
  function isFree(s) { return s.how === 'none' || s.how === 'grid'; }
  function makeLine(a, b) {
    var sa = snapNew(a), sb = snapNew(b), A = sa.p, B = sb.p;
    alignPair(A, B, isFree(sa), isFree(sb));
    if (FEM.dist(A, B) < 1e-6) return null;
    return [{ kind: 'line', pts: [A, B], closed: false }];
  }
  function makePoly(pts, closed) {
    var V = pts.map(snapNew), n = V.length, out = [], i;
    for (i = 1; i < n; i++) alignPair(V[i - 1].p, V[i].p, false, isFree(V[i]));
    if (closed && n > 2) alignPair(V[0].p, V[n - 1].p, false, isFree(V[n - 1]) && Math.abs(V[n - 1].p[1] - V[n - 2].p[1]) > 1e-9 && Math.abs(V[n - 1].p[0] - V[n - 2].p[0]) > 1e-9);
    var m = closed ? n : n - 1;
    for (i = 0; i < m; i++) { var A = V[i].p, B = V[(i + 1) % n].p; if (FEM.dist(A, B) > 1e-6) out.push({ kind: 'line', pts: [[A[0], A[1]], [B[0], B[1]]], closed: false }); }
    return out.length ? out : null;
  }
  function makeCircle(c, r) {
    var px = 1 / view.s, k = nearestKey(c, 16 * px), C = k ? [k.p[0], k.p[1]] : cfg.gridSnap ? [gridR(c[0]), gridR(c[1])] : [c[0], c[1]];
    var keys = topo().keys, best = null, R = r, phase = 0;
    for (var i = 0; i < keys.length; i++) { var d = Math.abs(FEM.dist(keys[i], C) - r); if (d <= 12 * px && (!best || d < best.d)) best = { d: d, q: keys[i] }; }
    if (best && FEM.dist(best.q, C) > 1e-6) { R = FEM.dist(best.q, C); phase = Math.atan2(best.q[1] - C[1], best.q[0] - C[0]); }
    else if (cfg.gridSnap) { var g = cfg.grid / 2; R = Math.max(g, Math.round(r / g) * g); }
    if (!(R > 1e-6)) return null;
    var pts = FEM.circlePts(C, R, 64, phase);
    if (best && phase) pts[0] = [best.q[0], best.q[1]];
    return [{ kind: 'circle', pts: pts, closed: true, c: C, r: R }];
  }
  function makeArc(a, b, sweep) {
    var A = snapNew(a).p, B = snapNew(b).p, arc = FEM.arcThrough(A, B, sweep);
    if (!arc || FEM.dist(A, B) < 1e-6) return null;
    return [{ kind: 'arc', pts: arc.pts, closed: false, c: arc.c, r: arc.r }];
  }
  function makeFree(pts, closed) {
    var P = pts.map(function (p) { return [p[0], p[1]]; }), px = 1 / view.s;
    if (!closed) [0, P.length - 1].forEach(function (i) {
      var k = nearestKey(P[i], 16 * px), g = k ? null : nearestGeom(P[i], 12 * px);
      if (k) P[i] = [k.p[0], k.p[1]]; else if (g) P[i] = g.p;
    });
    if (!(primLen({ pts: P, closed: !!closed }) > 4 * px)) return null;
    return [{ kind: 'free', pts: P, closed: !!closed }];
  }
  function describe(arr, choice) {
    var pr = arr[0];
    if (choice === 'line') return 'Straight line, ' + fLen(primLen(pr)) + '.';
    if (choice === 'circle') return 'Circle, radius ' + fLen(pr.r) + '.';
    if (choice === 'arc') return 'Arc, radius ' + fLen(pr.r) + '.';
    if (choice === 'poly') return arr.length + ' straight members.';
    return 'Kept as drawn.';
  }
  function finishStroke(sp) {
    var px = 1 / view.s, P = sp.map(function (p) { return s2w(p[0], p[1]); });
    if (P.length < 2 || FEM.pathLen(P) < 10 * px) { if (!ui.pending) toast('Drag your finger to draw a line or a circle.'); return; }
    if (ui.pending) { applyPending(ui.pending.guess); hideToast(); }
    var rec = FEM.recognize(P, px), o = {};
    if (rec.line) o.line = makeLine(rec.line.a, rec.line.b);
    if (rec.circle) o.circle = makeCircle(rec.circle.c, rec.circle.r);
    if (rec.arc) o.arc = makeArc(rec.arc.a, rec.arc.b, rec.arc.sweep);
    if (rec.poly) o.poly = makePoly(rec.poly.pts, rec.poly.closed);
    if (rec.free) o.free = makeFree(rec.free.pts, rec.free.closed);
    var g = rec.guess;
    if (!o[g]) g = o.free ? 'free' : o.line ? 'line' : null;
    if (!g) { toast(rec.guess === 'line' && cfg.gridSnap ? 'Too short for the grid. Zoom in, or turn Grid snap off.' : 'That stroke is too small to use. Try a longer one.'); return; }
    ui.pending = { raw: P, guess: g, o: o, sweep: rec.arc ? rec.arc.sweep : 0 };
    if (cfg.askFit) { showFit(); syncAll(); } else applyPending(g);
  }
  var FITQ = {
    line: ['Looks like a straight line', 'Straighten it?', 'Straighten'],
    circle: ['Looks like a circle', 'Fit it to a true circle?', 'Fit circle'],
    arc: ['Looks like an arc', 'Smooth it into a clean arc?', 'Fit arc'],
    poly: ['Looks like straight sides', 'Straighten them?', 'Straighten'],
    free: ['Not clearly a line or a circle', 'Keep it as drawn?', 'Keep as drawn']
  };
  function showFit() {
    var pd = ui.pending, g = pd.guess, q = FITQ[g], pr = pd.o[g][0], dim = '';
    if (g === 'line') dim = ' (' + fLen(primLen(pr)) + ')';
    else if (g === 'circle' || g === 'arc') dim = ' (radius ' + fLen(pr.r) + ')';
    $('fitText').textContent = q[0] + dim + '. ' + q[1];
    var box = $('fitBtns'); box.textContent = '';
    function add(label, cls, fn) { var b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = label; b.addEventListener('click', fn); box.appendChild(b); }
    add(q[2], 'primary', function () { applyPending(g); });
    if (g !== 'free' && pd.o.free) add('Keep as drawn', '', function () { applyPending('free'); });
    // up to two other readings of the stroke, the likeliest first
    var alt = g === 'line' ? ['poly'] : g === 'circle' ? ['poly'] : g === 'poly' ? ['line', 'circle'] : g === 'arc' ? (Math.abs(pd.sweep || 0) >= 1.25 * Math.PI ? ['circle', 'line', 'poly'] : ['line', 'poly', 'circle']) : ['line', 'circle'];
    var ALT = { line: 'Straight line', circle: 'Circle', poly: 'Straight sides' }, shown = 0;
    alt.forEach(function (k) {
      if (shown >= 2 || !pd.o[k] || (k === 'poly' && g === 'arc' && pd.o.poly.length > 3)) return;
      shown++; add(ALT[k], '', function () { applyPending(k); });
    });
    add('Discard', 'ghost', function () { ui.pending = null; hideFit(); syncAll(); draw(); });
    var ys = 0; pd.raw.forEach(function (q) { ys += w2s(q)[1]; });
    $('fit').classList.toggle('top', ys / pd.raw.length > ch * 0.55);   // the card goes to the half of the screen the stroke is not in
    $('fit').hidden = false;
  }
  function hideFit() { $('fit').hidden = true; }
  function applyPending(choice) {
    var pd = ui.pending; if (!pd) return;
    var arr = pd.o[choice]; ui.pending = null; hideFit();
    if (!arr || !arr.length) { toast('That shape is too small here.'); syncAll(); draw(); return; }
    var fresh = arr.filter(function (pr) { return pr.kind !== 'line' || !S.prims.some(function (q) { return q.kind === 'line' && ((same2(q.pts[0], pr.pts[0]) && same2(q.pts[1], pr.pts[1])) || (same2(q.pts[0], pr.pts[1]) && same2(q.pts[1], pr.pts[0]))); }); });
    if (!fresh.length) { toast('That member is already there.'); syncAll(); draw(); return; }
    arr = fresh;
    commit(function () { arr.forEach(function (pr) { pr.id = S.nextId++; S.prims.push(pr); }); });
    toast(describe(arr, choice), 'Undo', doUndo);
  }

  /* ---------- changes, undo ---------- */
  function commit(fn) { undo.push(JSON.stringify(S)); if (undo.length > 80) undo.shift(); redo.length = 0; fn(); changed(); }
  function changed() {
    ver++; ui.result = null; ui.modes = null; ui.readout = null; ui.flash = null; pruneSel(); rmCancel();
    if (ui.mode === 'result' || ui.mode === 'modes') setMode(ui.lastEdit || 'draw');
    save(); syncAll(); draw();
  }
  /* ---------- start again: empty the whole sketch in one step that Undo brings back ---------- */
  function clearAll() {
    ui.pending = null; hideFit();
    clearSel(); commit(function () { S = { prims: [], supports: [], ploads: [], dloads: [], nextId: 1 }; });
    ui.ranges = {}; closeSheets(); setMode('draw'); view.s = 40; view.ox = cw / 2; view.oy = ch * 0.58; draw(); toast('Sketch cleared.', 'Undo', doUndo);
  }
  var armClear = 0, armAt = 0;   // the Erase row's Clear all waits for a second tap; a touch on the drawing, another tool or a pause calls it off
  function disarmClear() { if (!armClear) return; clearTimeout(armClear); armClear = 0; var b = $('bClearAll'); b.textContent = 'Clear all'; b.classList.remove('on'); }
  function doUndo() { if (ui.pending) { ui.pending = null; hideFit(); hideToast(); syncAll(); draw(); return; } if (!undo.length) return; redo.push(JSON.stringify(S)); S = JSON.parse(undo.pop()); ui.pending = null; hideFit(); hideToast(); changed(); }
  function doRedo() { if (ui.pending || !redo.length) return; undo.push(JSON.stringify(S)); S = JSON.parse(redo.pop()); ui.pending = null; hideFit(); hideToast(); changed(); }
  function cleanup() {
    var ids = {}, b = bounds(), tol = 1e-4 * Math.max(b ? b.diag : 0, 1e-9);
    S.prims.forEach(function (p) { ids[p.id] = 1; });
    S.dloads = S.dloads.filter(function (d) { return ids[d.prim]; });
    function on(x, y) { var g = nearestGeom([x, y], Infinity, true); return !!g && g.d <= tol; }
    S.supports = S.supports.filter(function (s) { return on(s.x, s.y); });
    S.ploads = S.ploads.filter(function (l) { return on(l.x, l.y); });
  }
  function save() { try { localStorage.setItem('femmobile.v1', JSON.stringify({ S: S, cfg: cfg })); } catch (e) { /* storage may be off */ } }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem('femmobile.v1') || 'null');
      if (d && d.S && Array.isArray(d.S.prims) && Array.isArray(d.S.supports) && Array.isArray(d.S.ploads) && Array.isArray(d.S.dloads)) S = d.S;
      if (d && d.cfg) ['E', 'A', 'I', 'grid'].forEach(function (k) { if (d.cfg[k] > 0) cfg[k] = +d.cfg[k]; });
      if (d && d.cfg) cfg.sea = FEMSea.clean(d.cfg.sea);
      if (d && d.cfg) cfg.nm = FEMCount.clean(d.cfg.nm, '2d');
      if (d && d.cfg && d.cfg.al > 0 && isFinite(d.cfg.al)) cfg.al = +d.cfg.al;
      else if (d && d.cfg) { cfg.al = alOf(cfg.E); PRESETS.forEach(function (p) { if (p[1] === cfg.E && p[2] === cfg.A && p[3] === cfg.I) cfg.al = p[7]; }); }   // saved before the expansion existed: take the preset's, or the usual one for a material this stiff
      if (d && d.cfg && d.cfg.rho > 0) { cfg.rho = +d.cfg.rho; cfg.rhoSet = d.cfg.rhoSet !== false; }
      else if (d && d.cfg) {      // saved before density existed: take the preset's, and if no preset fits, say so the first time Modes is used
        cfg.rhoSet = false;
        PRESETS.forEach(function (p) { if (p[1] === cfg.E && p[2] === cfg.A && p[3] === cfg.I) { cfg.rho = p[4]; cfg.rhoSet = true; } });
      }
      if (d && d.cfg && d.cfg.h > 0) { cfg.h = +d.cfg.h; cfg.hSet = d.cfg.hSet !== false; }
      else if (d && d.cfg) {      // saved before the section depth existed: take the preset's, and if no preset fits, say so the first time a stress is shown
        cfg.hSet = false;
        PRESETS.forEach(function (p) { if (p[1] === cfg.E && p[2] === cfg.A && p[3] === cfg.I) { cfg.h = p[6]; cfg.hSet = true; } });
      }
      if (d && d.cfg && typeof d.cfg.field === 'string') cfg.field = fieldOf(d.cfg.field).id;
      if (d && d.cfg) { cfg.unitU = FEMRange.unitOk('u', d.cfg.unitU); cfg.unitS = FEMRange.unitOk('s', d.cfg.unitS); }
      if (d && d.cfg) ['gridSnap', 'askFit'].forEach(function (k) { if (typeof d.cfg[k] === 'boolean') cfg[k] = d.cfg[k]; });
      if (!(S.nextId > 0)) S.nextId = 1;
      S.prims.forEach(function (p) { if (p.id >= S.nextId) S.nextId = p.id + 1; });
    } catch (e) { /* start empty */ }
  }

  /* ---------- taps ---------- */
  function samePt(a, x, y) { return hyp(a.x - x, a.y - y) < 1e-6; }
  function same2(a, b) { return hyp(a[0] - b[0], a[1] - b[1]) < 1e-6; }
  function tapSupport(w) {
    var p = pickPoint(w);
    if (!p) { toast('Tap a point on the structure to place the support.'); return; }
    var ex = S.supports.filter(function (s) { return samePt(s, p[0], p[1]); })[0];
    if (ex && ex.type === ui.sup) { toast(SUPN[ui.sup] + ' is already here. Use Erase to remove it.'); return; }
    commit(function () { if (ex) ex.type = ui.sup; else S.supports.push({ id: S.nextId++, x: p[0], y: p[1], type: ui.sup }); });
    toast(SUPN[ui.sup] + (ex ? ' replaced the support here.' : ' added.'), 'Undo', doUndo);
  }
  /* A point load (or moment) set on l: a vector replaces both parts, an arrow sets its own part and keeps the other. */
  function setPL(l, v, d, dv) {
    if (d === 'vec') { var f = parts(v, dv); l.fx = f[0]; l.fy = f[1]; l.d = dv.slice(); return; }
    if (d !== 'cw' && d !== 'ccw') delete l.d;
    if (d === 'down') l.fy = -v; else if (d === 'up') l.fy = v; else if (d === 'right') l.fx = v; else if (d === 'left') l.fx = -v; else if (d === 'ccw') l.m = v; else l.m = -v;
  }
  function plText(v, d, dv) { return d === 'vec' ? 'Point load of ' + trim(v, 3) + ' kN along ' + vtxt(dv) + ' (' + partsText(v, dv, 'kN') + ')' : (d === 'cw' || d === 'ccw' ? 'Moment of ' + trim(v, 3) + ' kN·m' : 'Point load of ' + trim(v, 3) + ' kN'); }
  /* a direction of your own: (x, y), used as given and scaled to the value */
  function vecOk(d) { return Array.isArray(d) && d.length === 2 && isFinite(d[0]) && isFinite(d[1]) && hyp(d[0], d[1]) > 1e-12; }
  function vtxt(d) { return '(' + trim(d[0], 3) + ', ' + trim(d[1], 3) + ')'; }
  function parts(v, d) { var n = hyp(d[0], d[1]); return [v * d[0] / n, v * d[1] / n]; }
  function partsText(v, d, u) { var f = parts(v, d); return 'x ' + trim(f[0], 3) + ', y ' + trim(f[1], 3) + ' ' + u; }
  function tapPoint(w) {
    var p = pickPoint(w), v = ui.pVal, d = ui.pDir;
    if (!p) { toast('Tap a point on the structure to place the load.'); return; }
    if (!(v > 0)) { toast('Enter a load value above zero first.'); return; }
    if (d === 'vec' && !vecOk(ui.vec)) { toast('The direction vector is zero. Give it at least one value that is not 0.'); return; }
    var ex = S.ploads.filter(function (l) { return samePt(l, p[0], p[1]); })[0], dv = ui.vec.slice();
    commit(function () {
      var l = ex; if (!l) { l = { id: S.nextId++, x: p[0], y: p[1], fx: 0, fy: 0, m: 0 }; S.ploads.push(l); }
      setPL(l, v, d, dv);
    });
    toast(d === 'vec' ? 'Point load of ' + trim(v, 3) + ' kN along ' + vtxt(dv) + ' added: ' + partsText(v, dv, 'kN') + '.' : (d === 'cw' || d === 'ccw' ? 'Moment of ' + trim(v, 3) + ' kN·m' : 'Point load of ' + trim(v, 3) + ' kN') + ' added.', 'Undo', doUndo);
  }
  /* The joints along a member, as lengths from its first point: its ends and corners, where it meets another member, and supports and point loads on it. */
  function spanCuts(pr) {
    var b0 = bounds(), tol = 1e-6 * Math.max(1, b0 ? b0.diag : 1), L = primLen(pr), cuts = [], n = pr.pts.length;
    function on(q) { var s = FEM.primPos(pr, q[0], q[1], tol * 10); if (s >= 0) cuts.push(pr.closed && s >= L - tol ? 0 : s); }
    if (!pr.closed) { cuts.push(0, L); }
    if (pr.kind === 'line' || (pr.kind === 'free' && n <= 8)) { var c = FEM.primCum(pr); c.forEach(function (v) { if (!pr.closed || v < L - tol) cuts.push(v); }); }
    topo().J.forEach(on); S.supports.forEach(function (q) { on([q.x, q.y]); }); S.ploads.forEach(function (q) { on([q.x, q.y]); });
    cuts.sort(function (a, b) { return a - b; });
    var u = []; cuts.forEach(function (v) { if (!u.length || v - u[u.length - 1] > tol) u.push(v); });
    return { u: u, L: L, tol: tol };
  }
  /* Every span of a member. None when it has no joints along it, so it is loaded as a whole. */
  function spansOf(pr) {
    var c = spanCuts(pr), u = c.u, out = [], i;
    if (pr.closed) { if (u.length < 2) return out; for (i = 0; i < u.length; i++) out.push({ s0: u[i], s1: u[(i + 1) % u.length] }); return out; }
    if (u.length < 3) return out;
    for (i = 0; i < u.length - 1; i++) out.push({ s0: u[i], s1: u[i + 1] });
    return out;
  }
  /* The span of a member round a point on it: from the joint before to the joint after. */
  function spanAt(pr, p) {
    var c = spanCuts(pr), u = c.u, L = c.L, tol = c.tol, pos = FEM.primPos(pr, p[0], p[1], 1e-3 * Math.max(1, L));
    if (pos < 0) return null;
    if (pr.closed) { if (u.length < 2) return null; for (var i = 0; i < u.length; i++) { var a = u[i], b = u[(i + 1) % u.length]; if (FEM.inSpan(pos, a, b) || pos === a) return { s0: a, s1: b }; } return null; }
    for (var k = 0; k < u.length - 1; k++) if (pos >= u[k] - tol && pos <= u[k + 1] + tol) return u[k] < tol && u[k + 1] > L - tol ? null : { s0: u[k], s1: u[k + 1] };
    return null;
  }
  /* The point at a length s along a member. */
  function ptAt(pr, s) {
    var P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, c = FEM.primCum(pr);
    for (var j = 0; j < m; j++) if (s <= c[j + 1] + 1e-12 || j === m - 1) { var a = P[j], b = P[(j + 1) % n], d = c[j + 1] - c[j], t = d > 0 ? Math.max(0, Math.min(1, (s - c[j]) / d)) : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    return P[0];
  }
  /* The points along a span (or the whole member), in order: its two ends and the corners between. */
  function spanPts(pr, s0, s1) {
    var P = pr.pts, n = P.length, c = FEM.primCum(pr), L = c[c.length - 1], out = [];
    if (s0 === undefined) { out = P.map(function (q) { return q; }); if (pr.closed) out.push(P[0]); return out; }
    function run(a, b) { out.push(ptAt(pr, a)); for (var j = 0; j < c.length; j++) if (c[j] > a + 1e-9 && c[j] < b - 1e-9) out.push(P[j % n]); out.push(ptAt(pr, b)); }
    if (s0 <= s1) run(s0, s1);
    else { run(s0, L); out.pop(); run(0, s1); }
    return out;
  }
  function sameSpan(q, sp) { return sp ? q.s0 !== undefined && Math.abs(q.s0 - sp.s0) < 1e-9 && Math.abs(q.s1 - sp.s1) < 1e-9 : q.s0 === undefined; }
  function tapSurface(w) {
    var g = nearestGeom(w, 22 / view.s, true), v = ui.qVal, d = ui.qDir;
    if (!g) { toast('Tap a line, arc or circle to load it along its length.'); return; }
    if (!(v > 0)) { toast('Enter a load value above zero first.'); return; }
    if (d === 'vec' && !vecOk(ui.vec)) { toast('The direction vector is zero. Give it at least one value that is not 0.'); return; }
    var sp = ui.pick === 'span' ? spanAt(g.prim, g.p) : null, dv = ui.vec.slice();
    var ex = S.dloads.filter(function (q) { return q.dir !== 'temp' && q.prim === g.prim.id && sameSpan(q, sp); })[0];
    if (ex && ex.dir === d && Math.abs(Math.abs(ex.w) - v) < 1e-12 && (d !== 'vec' || (ex.d && ex.d[0] === dv[0] && ex.d[1] === dv[1]))) {
      if (d !== 'normal') { toast('This load is already on that ' + (sp ? 'span' : 'member') + '. Use Erase to remove it.'); return; }
      commit(function () { ex.w = -ex.w; });
      toast('Load flipped to the other side.', 'Undo', doUndo); return;
    }
    commit(function () {
      var q = ex; if (!q) { q = { id: S.nextId++, prim: g.prim.id, w: v, dir: d }; if (sp) { q.s0 = sp.s0; q.s1 = sp.s1; } S.dloads.push(q); }
      else { q.w = ex.dir === d && ex.w < 0 && d === 'normal' ? -v : v; q.dir = d; }
      if (d === 'vec') q.d = dv; else delete q.d;
    });
    var where = sp ? ' on the span from ' + trim(sp.s0, 2) + ' to ' + trim(sp.s1, 2) + ' m along the member' : ui.pick === 'span' ? ' on the whole member (it has no joints along it)' : '';
    toast('Surface load of ' + trim(v, 3) + ' kN/m' + (d === 'vec' ? ' along ' + vtxt(dv) + ' (' + partsText(v, dv, 'kN/m') + ')' : '') + ' added' + where + (d === 'normal' ? '. Tap again to flip its side.' : '.'), 'Undo', doUndo);
  }
  /* A change of temperature of whole members: one entry per member among the loads along members, with dir 'temp' and t in degrees. */
  function tempText(t) { return (t > 0 ? '+' : t < 0 ? '\u2212' : '') + trim(Math.abs(t), 2) + ' \u00b0C'; }
  function isTemp(d) { return d.dir === 'temp'; }
  function tempOn(ids, what) {
    var v = ui.tVal;
    if (!isFinite(v) || !v || Math.abs(v) > 2000) { toast('Enter a change of temperature first, such as 30 or -20, at most 2000 either way.'); return; }
    if (!ids.length) { toast('Draw a member first.'); return; }
    commit(function () {
      ids.forEach(function (id) {
        var q = S.dloads.filter(function (x) { return isTemp(x) && x.prim === id; })[0];
        if (!q) { q = { id: S.nextId++, prim: id, dir: 'temp' }; S.dloads.push(q); }
        q.t = v;
      });
    });
    toast('Temperature change of ' + tempText(v) + ' put on ' + what + '. It stresses a member only where something stops it from growing or shrinking.', 'Undo', doUndo);
  }
  function tapTemp(w) {
    var g = nearestGeom(w, 22 / view.s, true);
    if (!g) { toast('Tap a line, arc or circle to warm or cool it.'); return; }
    var ex = S.dloads.filter(function (q) { return isTemp(q) && q.prim === g.prim.id; })[0];
    if (ex && ex.t === ui.tVal) { toast('This member already has that change of temperature. Use Erase to remove it.'); return; }
    tempOn([g.prim.id], 'the member');
  }
  function tempAll() { tempOn(S.prims.map(function (p) { return p.id; }), S.prims.length === 1 ? 'the member' : 'all ' + nOf(S.prims.length, 'member')); }
  function tapErase(w) {
    var px = 1 / view.s, best = null;
    S.supports.forEach(function (s, i) { var d = hyp(s.x - w[0], s.y - w[1]); if (d <= 24 * px && (!best || d < best.d)) best = { d: d, t: 'sup', i: i }; });
    S.ploads.forEach(function (l, i) { var d = hyp(l.x - w[0], l.y - w[1]); if (d <= 24 * px && (!best || d < best.d)) best = { d: d, t: 'pl', i: i }; });
    if (best) {
      commit(function () { if (best.t === 'sup') S.supports.splice(best.i, 1); else S.ploads.splice(best.i, 1); });
      toast(best.t === 'sup' ? 'Support removed.' : 'Point load removed.', 'Undo', doUndo); return;
    }
    var g = nearestGeom(w, 22 * px, true);
    if (!g) { toast('Nothing there. Tap right on a line, support or load.'); return; }
    var pos = FEM.primPos(g.prim, g.p[0], g.p[1], 1e-3 * Math.max(1, primLen(g.prim)));
    function hit(d) { return d.prim === g.prim.id && (d.s0 === undefined || FEM.inSpan(pos, d.s0 - 1e-9, d.s1 + 1e-9)); }
    var has = S.dloads.some(hit);
    if (has) {
      var gone = S.dloads.filter(hit), onlyT = gone.every(isTemp), mixed = !onlyT && gone.some(isTemp);
      commit(function () { S.dloads = S.dloads.filter(function (d) { return !hit(d); }); });
      toast((onlyT ? 'Temperature change' : mixed ? 'Surface load and temperature change' : 'Surface load') + ' removed. Tap the member again to remove it too.', 'Undo', doUndo); return;
    }
    commit(function () { S.prims = S.prims.filter(function (p) { return p.id !== g.prim.id; }); cleanup(); });
    toast('Removed.', 'Undo', doUndo);
  }
  /* ---------- the selection: points, members and spans that a support or load is then put on in one step ---------- */
  var SELW = { point: ['point', 'points'], member: ['member', 'members'], span: ['span', 'spans'] };
  function nOf(n, w) { return n + ' ' + SELW[w][n === 1 ? 0 : 1]; }
  function selE(span) { return ui.sel.E.filter(function (e) { return span ? e.s0 !== undefined : e.s0 === undefined; }); }
  function selParts(withP) {
    var s = ui.sel, a = [], nm = selE(false).length, ns = selE(true).length;
    if (withP && s.P.length) a.push(nOf(s.P.length, 'point'));
    if (ns) a.push(nOf(ns, 'span'));
    if (nm) a.push(nOf(nm, 'member'));
    return a.join(' and ');
  }
  function selText() { var t = selParts(true); return t ? t + ' selected' : ''; }
  function selHint() {
    var w = SELW[ui.sel.on][1];
    return ui.sel.way === 'box' ? 'Drag a box: it takes the ' + w + ' that lie fully inside it. Tap one to drop it.' : 'Tap ' + w + ' to select them. Tap one again to drop it.';
  }
  function sameE(a, b) { return a.prim === b.prim && (a.s0 === undefined ? b.s0 === undefined : b.s0 !== undefined && Math.abs(a.s0 - b.s0) < 1e-9 && Math.abs(a.s1 - b.s1) < 1e-9); }
  function idxP(p) { for (var i = 0; i < ui.sel.P.length; i++) if (same2(ui.sel.P[i], p)) return i; return -1; }
  function idxE(e) { for (var i = 0; i < ui.sel.E.length; i++) if (sameE(ui.sel.E[i], e)) return i; return -1; }
  /* A whole member and one of its spans are never both selected, so nothing is loaded twice. */
  function addE(e) {
    if (idxE(e) >= 0) return false;
    ui.sel.E = ui.sel.E.filter(function (q) { return q.prim !== e.prim || (e.s0 !== undefined && q.s0 !== undefined); });
    ui.sel.E.push(e); return true;
  }
  function addP(p) { if (idxP(p) >= 0) return false; ui.sel.P.push([p[0], p[1]]); return true; }
  function tapSelect(w) {
    var s = ui.sel, i;
    if (s.on === 'point') {
      var p = pickPoint(w);
      if (!p) { toast('Tap a point on the structure to select it.'); return; }
      i = idxP(p);
      if (i >= 0) s.P.splice(i, 1); else addP(p);
      toast((i >= 0 ? 'Dropped. ' : 'Selected. ') + (selText() || 'Nothing is selected.')); syncAll(); draw(); return;
    }
    var g = nearestGeom(w, 22 / view.s, true);
    if (!g) { toast('Tap a line, arc or circle to select it.'); return; }
    var e = { prim: g.prim.id }, sp = s.on === 'span' ? spanAt(g.prim, g.p) : null, whole = s.on === 'span' && !sp;
    if (sp) { e.s0 = sp.s0; e.s1 = sp.s1; }
    i = idxE(e);
    if (i >= 0) s.E.splice(i, 1); else addE(e);
    toast((i >= 0 ? 'Dropped. ' : whole ? 'This member has no joints along it, so all of it is selected. ' : 'Selected. ') + (selText() || 'Nothing is selected.'));
    syncAll(); draw();
  }
  /* Everything of the chosen kind that lies fully inside the box from a to b (screen points) joins the selection. */
  function boxSelect(a, b) {
    var p0 = s2w(a[0], a[1]), p1 = s2w(b[0], b[1]), x0 = Math.min(p0[0], p1[0]), x1 = Math.max(p0[0], p1[0]), y0 = Math.min(p0[1], p1[1]), y1 = Math.max(p0[1], p1[1]), n = 0, on = ui.sel.on;
    function inside(q) { return q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1; }
    function allIn(P) { return P.every(inside); }
    if (on === 'point') topo().pts.forEach(function (q) { if (inside(q) && addP(q)) n++; });
    else S.prims.forEach(function (pr) {
      var sps = on === 'span' ? spansOf(pr) : [];
      if (!sps.length) { if (allIn(spanPts(pr)) && addE({ prim: pr.id })) n++; return; }
      sps.forEach(function (sp) { if (allIn(spanPts(pr, sp.s0, sp.s1)) && addE({ prim: pr.id, s0: sp.s0, s1: sp.s1 })) n++; });
    });
    toast(n ? 'Added ' + nOf(n, on) + '. ' + selText() + '.' : 'No ' + SELW[on][0] + ' lies fully inside the box.' + (selText() ? ' ' + selText() + '.' : ''));
    syncAll(); draw();
  }
  function clearSel() { ui.sel.P = []; ui.sel.E = []; ui.box = null; }
  /* After an edit: drop what is no longer on the structure. */
  function pruneSel() {
    var s = ui.sel; if (!s.P.length && !s.E.length) return;
    var ids = {}, b = bounds(), tol = 1e-4 * Math.max(b ? b.diag : 0, 1e-9);
    S.prims.forEach(function (pr) { ids[pr.id] = pr; });
    s.P = s.P.filter(function (p) { var g = nearestGeom(p, Infinity, true); return !!g && g.d <= tol; });
    s.E = s.E.filter(function (e) { var pr = ids[e.prim]; return !!pr && (e.s0 === undefined || Math.max(e.s0, e.s1) <= primLen(pr) + tol); });
  }
  function needSel(what) { toast('Nothing is selected for this. Use the Select tool to pick ' + what + ' first, by tap or with a box.'); }
  function supSel() {
    var P = ui.sel.P, n = 0;
    if (!P.length) { needSel('points'); return; }
    P.forEach(function (p) { var ex = S.supports.filter(function (q) { return samePt(q, p[0], p[1]); })[0]; if (!ex || ex.type !== ui.sup) n++; });
    if (!n) { toast(SUPN[ui.sup] + ' is already on every selected point.'); return; }
    commit(function () {
      P.forEach(function (p) { var ex = S.supports.filter(function (q) { return samePt(q, p[0], p[1]); })[0]; if (ex) ex.type = ui.sup; else S.supports.push({ id: S.nextId++, x: p[0], y: p[1], type: ui.sup }); });
    });
    toast(SUPN[ui.sup] + ' put on ' + nOf(P.length, 'point') + '.', 'Undo', doUndo);
  }
  function loadSel() {
    if (ui.kind === 'temp') {
      var ids = []; ui.sel.E.forEach(function (e) { if (ids.indexOf(e.prim) < 0) ids.push(e.prim); });
      if (!ids.length) { needSel('members'); return; }
      tempOn(ids, nOf(ids.length, 'member')); return;
    }
    var pt = ui.kind === 'point', v = pt ? ui.pVal : ui.qVal, d = pt ? ui.pDir : ui.qDir, dv = ui.vec.slice(), P = ui.sel.P.slice(), E = ui.sel.E.slice();
    if (pt ? !P.length : !E.length) { needSel(pt ? 'points' : 'members or spans'); return; }
    if (!(v > 0)) { toast('Enter a load value above zero first.'); return; }
    if (d === 'vec' && !vecOk(dv)) { toast('The direction vector is zero. Give it at least one value that is not 0.'); return; }
    commit(function () {
      if (pt) P.forEach(function (p) {
        var l = S.ploads.filter(function (q) { return samePt(q, p[0], p[1]); })[0];
        if (!l) { l = { id: S.nextId++, x: p[0], y: p[1], fx: 0, fy: 0, m: 0 }; S.ploads.push(l); }
        setPL(l, v, d, dv);
      });
      else E.forEach(function (e) {
        var sp = e.s0 === undefined ? null : e, q = S.dloads.filter(function (x) { return x.dir !== 'temp' && x.prim === e.prim && sameSpan(x, sp); })[0];
        if (!q) { q = { id: S.nextId++, prim: e.prim }; if (sp) { q.s0 = sp.s0; q.s1 = sp.s1; } S.dloads.push(q); }
        q.w = v; q.dir = d; if (d === 'vec') q.d = dv.slice(); else delete q.d;
      });
    });
    toast(pt ? plText(v, d, dv) + ' put on ' + nOf(P.length, 'point') + '.' : 'Surface load of ' + trim(v, 3) + ' kN/m' + (d === 'vec' ? ' along ' + vtxt(dv) + ' (' + partsText(v, dv, 'kN/m') + ')' : '') + ' put on ' + selParts(false) + '.', 'Undo', doUndo);
  }
  /* ---------- removing many loads and supports at once: those inside a box, or those on the selection ---------- */
  var RMW = { load: ['load', 'loads'], sup: ['support', 'supports'] };
  function rmOf(k) { return k === 'sup' ? 'sup' : 'load'; }
  /* what is marked for removal and still there, of the kind chosen on the row */
  function rmList() {
    var it = ui.rm.items; if (!it) return [];
    var have = { sup: {}, pl: {}, dl: {} };
    S.supports.forEach(function (q) { have.sup[q.id] = 1; }); S.ploads.forEach(function (q) { have.pl[q.id] = 1; }); S.dloads.forEach(function (q) { have.dl[q.id] = 1; });
    return it.filter(function (x) { return have[x.k][x.id] && (ui.rm.what === 'both' || ui.rm.what === rmOf(x.k)); });
  }
  function rmWords(L) {
    var nl = 0, ns = 0; L.forEach(function (x) { if (x.k === 'sup') ns++; else nl++; });
    var a = []; if (nl) a.push(nl + ' ' + RMW.load[nl === 1 ? 0 : 1]); if (ns) a.push(ns + ' ' + RMW.sup[ns === 1 ? 0 : 1]);
    return a.join(' and ');
  }
  function rmWhatWords() { return ui.rm.what === 'both' ? 'loads or supports' : RMW[ui.rm.what][1]; }
  function rmSay(where) {
    var L = rmList();
    toast(L.length ? rmWords(L) + ' ' + where + '. Press Remove to take ' + (L.length === 1 ? 'it' : 'them') + ' away.' : 'There are no ' + rmWhatWords() + ' ' + where + '.');
  }
  function rmBox(a, b) {
    var p0 = s2w(a[0], a[1]), p1 = s2w(b[0], b[1]), x0 = Math.min(p0[0], p1[0]), x1 = Math.max(p0[0], p1[0]), y0 = Math.min(p0[1], p1[1]), y1 = Math.max(p0[1], p1[1]), it = [], ids = {};
    function inside(q) { return q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1; }
    S.prims.forEach(function (pr) { ids[pr.id] = pr; });
    S.supports.forEach(function (q) { if (inside([q.x, q.y])) it.push({ k: 'sup', id: q.id }); });
    S.ploads.forEach(function (q) { if (inside([q.x, q.y])) it.push({ k: 'pl', id: q.id }); });
    S.dloads.forEach(function (q) { var pr = ids[q.prim]; if (pr && spanPts(pr, q.s0, q.s1).every(inside)) it.push({ k: 'dl', id: q.id }); });
    ui.rm.items = it; ui.rm.src = 'box'; rmSay('lie fully inside the box'); syncAll(); draw();
  }
  /* a surface load is on the selection when the selected members and spans cover all of it */
  function dlOnSel(d) {
    var pr = null; S.prims.forEach(function (q) { if (q.id === d.prim) pr = q; }); if (!pr) return false;
    var mine = ui.sel.E.filter(function (e) { return e.prim === d.prim; });
    if (!mine.length) return false;
    if (mine.some(function (e) { return e.s0 === undefined; })) return true;
    function inAny(pos) { return mine.some(function (e) { return FEM.inSpan(pos, e.s0 - 1e-9, e.s1 + 1e-9); }); }
    var L = primLen(pr);
    if (d.s0 === undefined) { var all = spansOf(pr); return all.length > 0 && all.every(function (sp) { return mine.some(function (e) { return sameE(e, { prim: d.prim, s0: sp.s0, s1: sp.s1 }); }); }); }
    var len = d.s0 <= d.s1 ? d.s1 - d.s0 : d.s1 + L - d.s0, at = function (u) { var v = d.s0 + len * u; return v >= L ? v - L : v; };
    return [0.002, 0.25, 0.5, 0.75, 0.998].every(function (u) { return inAny(at(u)); });
  }
  function rmSel() {
    var P = ui.sel.P, it = [];
    if (!P.length && !ui.sel.E.length) { needSel('points, members or spans'); return; }
    function onP(q) { return P.some(function (p) { return samePt(q, p[0], p[1]); }); }
    S.supports.forEach(function (q) { if (onP(q)) it.push({ k: 'sup', id: q.id }); });
    S.ploads.forEach(function (q) { if (onP(q)) it.push({ k: 'pl', id: q.id }); });
    S.dloads.forEach(function (q) { if (dlOnSel(q)) it.push({ k: 'dl', id: q.id }); });
    ui.rm.items = it; ui.rm.src = 'sel'; rmSay('are on the selection'); syncAll(); draw();
  }
  function rmCancel() { ui.rm.items = null; ui.rm.src = ''; }
  function doRm() {
    var L = rmList(); if (!L.length) { rmCancel(); syncAll(); draw(); return; }
    var gone = { sup: {}, pl: {}, dl: {} }, w = rmWords(L); L.forEach(function (x) { gone[x.k][x.id] = 1; });
    commit(function () {
      S.supports = S.supports.filter(function (q) { return !gone.sup[q.id]; });
      S.ploads = S.ploads.filter(function (q) { return !gone.pl[q.id]; });
      S.dloads = S.dloads.filter(function (q) { return !gone.dl[q.id]; });
    });
    toast('Removed ' + w + '.', 'Undo', doUndo);
  }
  function tapResult(sp) {
    var r = ui.result, best = null, sc = ui.scale;
    if (!r) return;
    r.elems.forEach(function (el) {
      if (!el.sm) return;
      el.sm.forEach(function (q, k) {
        var p = w2s([q[0] + q[2] * sc, q[1] + q[3] * sc]), p0 = w2s([q[0], q[1]]);
        var d = Math.min(hyp(p[0] - sp[0], p[1] - sp[1]), hyp(p0[0] - sp[0], p0[1] - sp[1]));
        if (d <= 30 && (!best || d < best.d)) best = { d: d, q: q, el: el, k: k };
      });
    });
    ui.readout = best ? best.q : null; ui.readAt = best ? { el: best.el, k: best.k } : null; draw();
  }
  function handleTap(sp) {
    var w = s2w(sp[0], sp[1]);
    if (ui.mode === 'select') tapSelect(w);
    else if (ui.mode === 'support') tapSupport(w);
    else if (ui.mode === 'load') { if (ui.kind === 'point') tapPoint(w); else if (ui.kind === 'temp') tapTemp(w); else tapSurface(w); }
    else if (ui.mode === 'erase') tapErase(w);
    else if (ui.mode === 'result') tapResult(sp);
  }

  /* ---------- drawing ---------- */
  function seg(x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  function pathOf(pts, closed) {
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) { var p = w2s(pts[i]); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
    if (closed) ctx.closePath();
  }
  function label(txt, x, y, color, align, size) {
    ctx.font = (size || 11) + 'px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    if (!align || align === 'center') { var hw = ctx.measureText(txt).width / 2 + 4; if (2 * hw < cw) x = Math.max(hw, Math.min(cw - hw, x)); }
    y = Math.max(9, Math.min(ch - 9, y));
    ctx.lineWidth = 3; ctx.strokeStyle = pal.bg; ctx.lineJoin = 'round'; ctx.strokeText(txt, x, y);
    ctx.fillStyle = color; ctx.fillText(txt, x, y);
  }
  function arrow(x, y, dx, dy, len, txt) {   // head at (x,y), pointing along (dx,dy) on screen
    var tx = x - dx * len, ty = y - dy * len, h = 8;
    seg(tx, ty, x, y);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * h - dy * h * 0.5, y - dy * h + dx * h * 0.5); ctx.lineTo(x - dx * h + dy * h * 0.5, y - dy * h - dx * h * 0.5); ctx.closePath(); ctx.fill();
    if (txt) {
      var c = ctx.fillStyle, lw = ctx.lineWidth;
      if (dy === 0) label(txt, (x + tx) / 2, y - 11, c); else label(txt, tx, ty - dy * 10, c);
      ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = lw;
    }
  }
  function gridSteps() {
    var mi = STEPS[STEPS.length - 1], i;
    for (i = 0; i < STEPS.length; i++) if (STEPS[i] >= cfg.grid - 1e-9 && STEPS[i] * view.s >= 10) { mi = STEPS[i]; break; }
    var MJ = [1, 5, 10, 50, 100, 500, 1000, 5000], ma = mi * 10;
    for (i = 0; i < MJ.length; i++) if (MJ[i] > mi && MJ[i] * view.s >= 44) { ma = MJ[i]; break; }
    return [mi, ma];
  }
  function drawGrid() {
    var st = gridSteps(), a = s2w(0, ch), b = s2w(cw, 0);
    [[st[0], pal.minor], [st[1], pal.major]].forEach(function (g) {
      var step = g[0], k, p;
      ctx.strokeStyle = g[1]; ctx.lineWidth = 1; ctx.beginPath();
      for (k = Math.ceil(a[0] / step); k * step <= b[0]; k++) { p = Math.round(view.ox + k * step * view.s) + 0.5; ctx.moveTo(p, 0); ctx.lineTo(p, ch); }
      for (k = Math.ceil(a[1] / step); k * step <= b[1]; k++) { p = Math.round(view.oy - k * step * view.s) + 0.5; ctx.moveTo(0, p); ctx.lineTo(cw, p); }
      ctx.stroke();
    });
  }
  function drawScaleBar() {
    var L = STEPS[0], i;
    for (i = 0; i < STEPS.length; i++) { L = STEPS[i]; if (L * view.s >= 56) break; }
    var x = 12, y = ch - 12, wpx = L * view.s;
    ctx.strokeStyle = pal.text; ctx.lineWidth = 1.5; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + wpx, y); ctx.lineTo(x + wpx, y - 5); ctx.stroke();
    label(trim(L, 2) + ' m', x + wpx / 2, y - 9, pal.text);
  }
  function drawMembers(ghost) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (ghost) { ctx.strokeStyle = pal.ghost; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); }
    else { ctx.strokeStyle = pal.member; ctx.lineWidth = 3; ctx.setLineDash([]); }
    S.prims.forEach(function (pr) { pathOf(pr.pts, pr.closed); ctx.stroke(); });
    ctx.setLineDash([]);
    if (ghost) return;
    ctx.fillStyle = pal.member;
    function dot(p) { var q = w2s(p); ctx.beginPath(); ctx.arc(q[0], q[1], 3.4, 0, 2 * PI); ctx.fill(); }
    S.prims.forEach(function (pr) { if (!pr.closed) { dot(pr.pts[0]); dot(pr.pts[pr.pts.length - 1]); } });
    topo().J.forEach(dot);
  }
  function drawLabels() {
    S.prims.forEach(function (pr) {
      if (pr.kind === 'line') {
        var a = w2s(pr.pts[0]), b = w2s(pr.pts[1]), L = hyp(b[0] - a[0], b[1] - a[1]);
        if (L < 52) return;
        var nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
        label(fLen(primLen(pr)), (a[0] + b[0]) / 2 + nx * 12, (a[1] + b[1]) / 2 + ny * 12, pal.text);
      } else if (pr.kind === 'circle' && pr.r * view.s > 26) {
        var c = w2s(pr.c); label('r ' + fLen(pr.r), c[0], c[1], pal.text);
      }
    });
  }
  function supDir(s) {
    for (var i = 0; i < S.prims.length; i++) {
      var pr = S.prims[i], P = pr.pts, n = P.length, v = null;
      if (pr.closed || n < 2) continue;
      if (hyp(P[0][0] - s.x, P[0][1] - s.y) < 1e-6) v = [P[1][0] - P[0][0], P[1][1] - P[0][1]];
      else if (hyp(P[n - 1][0] - s.x, P[n - 1][1] - s.y) < 1e-6) v = [P[n - 2][0] - P[n - 1][0], P[n - 2][1] - P[n - 1][1]];
      if (v) { var L = hyp(v[0], v[1]); if (L > 0) return [v[0] / L, -v[1] / L]; }
    }
    return null;
  }
  function drawSupports() {
    S.supports.forEach(function (s) {
      var p = w2s([s.x, s.y]), x = p[0], y = p[1], k;
      ctx.strokeStyle = pal.sup; ctx.fillStyle = pal.sup; ctx.setLineDash([]); ctx.lineCap = 'round';
      if (s.type === 'clamp') {
        var d = supDir(s);
        if (!d) { if (window.FEMSym) FEMSym.draw(ctx, 'fixed', x, y, { dir: [0, 1], col: pal.sup, bg: pal.bg }); return; }   // with no member to lean on, it stands on the ground below
        var nx = -d[1], ny = d[0];
        ctx.lineWidth = 4; seg(x - nx * 15, y - ny * 15, x + nx * 15, y + ny * 15);
        ctx.lineWidth = 1.5;
        for (k = -2; k <= 2; k++) { var bx = x + nx * k * 6.5, by = y + ny * k * 6.5; seg(bx, by, bx - d[0] * 8 + nx * 4, by - d[1] * 8 + ny * 4); }
        return;
      }
      var ux = 0, uy = 1; if (s.type === 'rollerX') { ux = -1; uy = 0; }
      var vx = -uy, vy = ux, H = 15, B = 10, g = H;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ux * H + vx * B, y + uy * H + vy * B); ctx.lineTo(x + ux * H - vx * B, y + uy * H - vy * B); ctx.closePath();
      ctx.fillStyle = pal.bg; ctx.fill(); ctx.stroke();
      if (s.type !== 'pin') {
        [-5, 5].forEach(function (o) { ctx.beginPath(); ctx.arc(x + ux * (H + 4) + vx * o, y + uy * (H + 4) + vy * o, 3, 0, 2 * PI); ctx.stroke(); });
        g = H + 8;
      }
      seg(x + ux * g + vx * 15, y + uy * g + vy * 15, x + ux * g - vx * 15, y + uy * g - vy * 15);
      if (s.type === 'pin') { ctx.lineWidth = 1.5; for (k = -2; k <= 2; k++) { var hx = x + ux * g + vx * k * 6.5, hy = y + uy * g + vy * k * 6.5; seg(hx, hy, hx + ux * 6 - vx * 4, hy + uy * 6 - vy * 4); } }
      ctx.fillStyle = pal.sup; ctx.beginPath(); ctx.arc(x, y, 3, 0, 2 * PI); ctx.fill();
    });
  }
  function drawPloads(faded) {
    ctx.globalAlpha = faded ? 0.55 : 1; ctx.setLineDash([]); ctx.lineCap = 'round';
    S.ploads.forEach(function (l) {
      var p = w2s([l.x, l.y]);
      ctx.strokeStyle = pal.load; ctx.fillStyle = pal.load; ctx.lineWidth = 2.5;
      var fl = hyp(l.fx, l.fy);
      if (l.d && fl > 0) arrow(p[0], p[1], l.fx / fl, -l.fy / fl, 46, trim(fl, 3) + ' kN');
      else {
        if (l.fy) arrow(p[0], p[1], 0, l.fy > 0 ? -1 : 1, 46, trim(Math.abs(l.fy), 3) + ' kN');
        if (l.fx) arrow(p[0], p[1], l.fx > 0 ? 1 : -1, 0, 46, trim(Math.abs(l.fx), 3) + ' kN');
      }
      if (l.m) {
        var ccw = l.m > 0, r = 17, a0 = ccw ? 0.25 * PI : -0.25 * PI, a1 = ccw ? -1.25 * PI : 1.25 * PI;
        ctx.beginPath(); ctx.arc(p[0], p[1], r, a0, a1, ccw); ctx.stroke();
        var ex = p[0] + r * Math.cos(a1), ey = p[1] + r * Math.sin(a1), tx = ccw ? Math.sin(a1) : -Math.sin(a1), ty = ccw ? -Math.cos(a1) : Math.cos(a1);
        ctx.beginPath(); ctx.moveTo(ex + tx * 5, ey + ty * 5); ctx.lineTo(ex - tx * 4 - ty * 5, ey - ty * 4 + tx * 5); ctx.lineTo(ex - tx * 4 + ty * 5, ey - ty * 4 - tx * 5); ctx.closePath(); ctx.fill();
        label(trim(Math.abs(l.m), 3) + ' kN·m', p[0], p[1] + r + 12, pal.load);
      }
    });
    ctx.globalAlpha = 1;
  }
  function drawDloads(faded) {
    ctx.globalAlpha = faded ? 0.5 : 1; ctx.setLineDash([]); ctx.lineCap = 'round';
    S.dloads.forEach(function (d) {
      var pr = S.prims.filter(function (p) { return p.id === d.prim; })[0];
      if (!pr) return;
      if (isTemp(d)) { var tp = w2s(ptAt(pr, primLen(pr) / 2)); label('\u0394T ' + tempText(d.t), tp[0], tp[1] - 15, pal.load); return; }   // a change of temperature: its value at the middle of the member
      var P = pr.pts, n = P.length, m = pr.closed ? n : n - 1, plen = primLen(pr) * view.s, span = d.s0 !== undefined, off = span ? d.s0 * view.s : 0;
      var total = span ? ((d.s1 >= d.s0 ? d.s1 - d.s0 : d.s1 + primLen(pr) - d.s0) * view.s) : plen, cnt = Math.max(2, Math.min(60, Math.round(total / 24))), whole = pr.closed && !span;
      var orient = pr.closed ? (FEM.signedArea(P) > 0 ? -1 : 1) : 1, sgn = d.w < 0 ? -1 : 1, H = 17, tails = [], dirs = [], j = 0, acc = 0, q;
      var vl = d.dir === 'vec' && d.d ? hyp(d.d[0], d.d[1]) : 0;
      ctx.strokeStyle = pal.load; ctx.fillStyle = pal.load; ctx.lineWidth = 1.5;
      for (q = 0; q <= cnt; q++) {
        if (whole && q === cnt) break;
        var target = off + total * q / cnt, a, b, sl;
        if (pr.closed && target > plen) { target -= plen; if (j >= m - 1 && acc > target) { j = 0; acc = 0; } }
        if (target < acc) { j = 0; acc = 0; }
        while (true) { a = w2s(P[j % n]); b = w2s(P[(j + 1) % n]); sl = hyp(b[0] - a[0], b[1] - a[1]); if (acc + sl >= target - 1e-6 || j >= m - 1) break; acc += sl; j++; }
        var t = sl > 0 ? Math.min(1, Math.max(0, (target - acc) / sl)) : 0, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, dx, dy;
        if (d.dir === 'normal') { var wx = P[(j + 1) % n][0] - P[j % n][0], wy = P[(j + 1) % n][1] - P[j % n][1], wl = hyp(wx, wy) || 1; dx = -wy / wl * orient * sgn; dy = -(wx / wl) * orient * sgn; }
        else if (vl > 0) { dx = d.d[0] / vl; dy = -d.d[1] / vl; }
        else { dx = d.dir === 'right' ? 1 : d.dir === 'left' ? -1 : 0; dy = d.dir === 'down' ? 1 : d.dir === 'up' ? -1 : 0; }
        arrow(x, y, dx, dy, H, null); tails.push([x - dx * H, y - dy * H]); dirs.push([dx, dy]);
      }
      ctx.beginPath(); tails.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); if (whole) ctx.closePath(); ctx.stroke();
      var txt = trim(Math.abs(d.w), 3) + ' kN/m';
      if (whole) { var cx = 0, cy = 0; P.forEach(function (p) { var s = w2s(p); cx += s[0] / n; cy += s[1] / n; }); label(txt, cx, cy + (pr.kind === 'circle' ? 17 : 0), pal.load); }
      else { var mi = Math.floor(tails.length / 2), mt = tails[mi]; label(txt, mt[0] - dirs[mi][0] * 12, mt[1] - dirs[mi][1] * 11, pal.load); }
    });
    ctx.globalAlpha = 1;
  }
  var RAMP = [[44, 123, 182], [0, 166, 202], [72, 190, 120], [245, 200, 70], [215, 25, 28]];
  function ramp(t) {
    t = t < 0 ? 0 : t > 1 ? 1 : t; var x = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i, a = RAMP[i], b = RAMP[i + 1];
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * f) + ',' + Math.round(a[1] + (b[1] - a[1]) * f) + ',' + Math.round(a[2] + (b[2] - a[2]) * f) + ')';
  }
  function bubble(lines, x, y) {
    ctx.font = '12px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif';
    var w = 0, h = lines.length * 16 + 10, i;
    for (i = 0; i < lines.length; i++) w = Math.max(w, ctx.measureText(lines[i]).width);
    w += 16; var bx = Math.max(6, Math.min(cw - w - 6, x - w / 2)), by = y - h - 12; if (by < 6) by = y + 14;
    ctx.fillStyle = pal.bubble; ctx.strokeStyle = pal.major; ctx.lineWidth = 1; ctx.setLineDash([]);
    ctx.beginPath(); ctx.rect(bx, by, w, h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.bubbleText; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (i = 0; i < lines.length; i++) ctx.fillText(lines[i], bx + 8, by + 13 + i * 16);
  }
  /* Stresses at every point where the shape is sampled, for the section in Parameters (Pa), and where each result is highest, lowest and largest. */
  function addStress(r) {
    var A = cfg.A * 1e-4, I = cfg.I * 1e-8, c = cfg.h / 200;
    r.h = cfg.h; r.peak = {};
    LIVE.forEach(function (f) { r.peak[f.id] = { hi: -Infinity, lo: Infinity, v: 0, hiAt: null, loAt: null, vAt: null }; });
    r.elems.forEach(function (el) {
      if (!el.fs) return;
      el.ss = el.fs.map(function (q) { return FEM.beamStress(q[0], q[1], q[2], A, I, c); });
      for (var k = 0; k < el.ss.length; k++) {
        LIVE.forEach(function (f) {
          var v = fieldVal(el, k, f.id), P = r.peak[f.id], at = { el: el, k: k };
          if (v > P.hi) { P.hi = v; P.hiAt = at; }
          if (v < P.lo) { P.lo = v; P.loAt = at; }
          if (!P.vAt || Math.abs(v) > Math.abs(P.v)) { P.v = v; P.vAt = at; }
        });
      }
    });
  }
  function fieldVal(el, k, id) { return id === 'u' ? el.sm[k][4] : el.ss[k][id]; }
  /* The value a result reports and where: the highest, the lowest, or the largest either way for the axial stress. */
  function peakOf(r, f) { var P = r.peak[f.id]; return f.id === 'low' || f.id === 'p3' ? [P.lo, P.loAt] : f.id === 'ax' ? [P.v, P.vAt] : [P.hi, P.hiAt]; }
  /* The colour scale of a result: the range set by hand for it, or its full range, and the unit it is shown in. */
  function scaleOf(r, f) {
    var P = r.peak[f.id], kd = FEMRange.kindOf(f.id), d = r.span && r.span[f.id] ? r.span[f.id] : [P.lo, P.hi];   // a state from a run in time keeps the range of the whole run
    return FEMRange.scale(f, kd, unitOf(kd), d, ui.ranges[f.id], null);
  }
  function unitOf(kd) { return kd === 'u' ? cfg.unitU : cfg.unitS; }
  function fmtF(v, f) { var kd = FEMRange.kindOf(f.id), u = unitOf(kd); return FEMRange.num(v * FEMRange.factor(kd, u)) + ' ' + u; }
  function fmtU(v) { return fmtF(v, { id: 'u' }); }
  var PEAKW = { u: 'Largest movement', vm: 'Largest von Mises', top: 'Highest σxx', low: 'Lowest σxx', ax: 'Largest axial σxx', bend: 'Largest bending σxx', sh: 'Largest shear τxy', p1: 'Largest σ1', p3: 'Smallest σ3' };
  function peakText(r) { var f = fieldOf(cfg.field); return PEAKW[f.id] + ' ' + fmtF(peakOf(r, f)[0], f); }
  function drawResult(r) {
    var sc = ui.scale * ui.anim, f = fieldOf(cfg.field), C = scaleOf(r, f), i;
    function tOf(v) { return FEMRange.t(v, C.R); }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.setLineDash([]);
    r.elems.forEach(function (el) {
      var sm = el.sm; if (!sm) return;
      for (var k = 0; k < sm.length - 1; k++) {
        var a = w2s([sm[k][0] + sm[k][2] * sc, sm[k][1] + sm[k][3] * sc]), b = w2s([sm[k + 1][0] + sm[k + 1][2] * sc, sm[k + 1][1] + sm[k + 1][3] * sc]);
        ctx.strokeStyle = ramp(tOf((fieldVal(el, k, f.id) + fieldVal(el, k + 1, f.id)) / 2)); seg(a[0], a[1], b[0], b[1]);
      }
    });
    var pk = peakOf(r, f), q0 = f.id === 'u' || !pk[1] ? [r.maxAt[0], r.maxAt[1], r.maxVec[0], r.maxVec[1]] : pk[1].el.sm[pk[1].k];
    var mp = w2s([q0[0] + q0[2] * sc, q0[1] + q0[3] * sc]);
    ctx.strokeStyle = ramp(tOf(pk[0])); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mp[0], mp[1], 7, 0, 2 * PI); ctx.stroke();
    var up = q0[3] > Math.abs(q0[2]) * 0.5 ? mp[1] > 40 : mp[1] > ch - 40;
    if (!ui.readout) label((f.signed ? '' : 'max ') + fmtF(pk[0], f), mp[0], mp[1] + (up ? -19 : 19), pal.member, 'center', 12);
    /* colour legend, with the name of the result under it */
    var lw = 120, lx = cw - lw - 12, ly = 12, g = ctx.createLinearGradient(lx, 0, lx + lw, 0);
    for (i = 0; i <= 4; i++) g.addColorStop(i / 4, ramp(i / 4));
    ctx.fillStyle = g; ctx.fillRect(lx, ly, lw, 8);
    var E = FEMRange.ends(C);   // a mark at an end says that some values lie beyond it and take its colour
    var hiT = E.hi + (f.signed ? '' : ' ' + C.u);
    label(E.lo, lx, ly + 18, pal.text, 'left'); label(hiT, lx + lw, ly + 18, pal.text, 'right');
    if (E.zero >= 0 && FEMRange.zeroFits(ctx, E.lo, hiT, lx, lw, lx + lw * E.zero)) label('0', lx + lw * E.zero, ly + 18, pal.text, 'center');
    label(f.name + (f.signed ? ', ' + C.u + ', plus in tension' : '') + (C.own ? ', range set by hand' : ''), lx + lw, ly + 34, pal.text, 'right', 11);
    if (ui.readout) {
      var q = ui.readout, p = w2s([q[0] + q[2] * sc, q[1] + q[3] * sc]), at = ui.readAt;
      ctx.fillStyle = pal.member; ctx.beginPath(); ctx.arc(p[0], p[1], 4.5, 0, 2 * PI); ctx.fill();
      if (f.id === 'u' || !at || !at.el.ss) bubble(['moved ' + fmtU(q[4]), 'sideways ' + fmtU(q[2]), 'up ' + fmtU(q[3])], p[0], p[1]);
      else {
        var fs = at.el.fs[at.k];
        bubble([f.name + ' ' + fmtF(fieldVal(at.el, at.k, f.id), f), 'axial force ' + f3(fs[0] / 1e3) + ' kN' + (fs[0] > 0 ? ' (tension)' : fs[0] < 0 ? ' (compression)' : ''),
          'shear force ' + f3(Math.abs(fs[1]) / 1e3) + ' kN', 'bending moment ' + f3(Math.abs(fs[2]) / 1e3) + ' kN·m'], p[0], p[1]);
      }
    }
  }
  /* One vibration mode: its shape swinging about the original sketch. Segments are grouped by colour so a frame is a few strokes. */
  var NB = 12;
  function modeGroups(md) {
    if (md.groups) return md.groups;
    var g = [], i;
    for (i = 0; i < NB; i++) g.push([]);
    md.shape.forEach(function (sm) {
      for (var k = 0; k < sm.length - 1; k++) {
        var t = (sm[k][4] + sm[k + 1][4]) / 2, b = Math.max(0, Math.min(NB - 1, Math.floor(t * NB)));
        g[b].push(sm[k][0], sm[k][1], sm[k][2], sm[k][3], sm[k + 1][0], sm[k + 1][1], sm[k + 1][2], sm[k + 1][3]);
      }
    });
    md.groups = g; return g;
  }
  function modeAmp(R) { return ui.mAmp * MODE_SIZE * Math.max(R.diag, 1e-9); }
  function drawModeShape(R) {
    var md = R.modes[ui.mi]; if (!md) return;
    var amp = modeAmp(R) * (ui.play ? Math.sin(ui.phase) : 1), g = modeGroups(md), s = view.s, ox = view.ox, oy = view.oy, b, i;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.setLineDash([]);
    for (b = 0; b < NB; b++) {
      var q = g[b]; if (!q.length) continue;
      ctx.strokeStyle = ramp((b + 0.5) / NB); ctx.beginPath();
      for (i = 0; i < q.length; i += 8) {
        ctx.moveTo(ox + (q[i] + q[i + 2] * amp) * s, oy - (q[i + 1] + q[i + 3] * amp) * s);
        ctx.lineTo(ox + (q[i + 4] + q[i + 6] * amp) * s, oy - (q[i + 5] + q[i + 7] * amp) * s);
      }
      ctx.stroke();
    }
    label('Mode ' + (ui.mi + 1) + ' of ' + R.modes.length + ':  ' + fHz(md) + ' Hz' + stars(md), 12, 17, pal.member, 'left', 13);
    var lw = 96, lx = cw - lw - 12, ly = 12, gr = ctx.createLinearGradient(lx, 0, lx + lw, 0);
    for (i = 0; i <= 4; i++) gr.addColorStop(i / 4, ramp(i / 4));
    ctx.fillStyle = gr; ctx.fillRect(lx, ly, lw, 8);
    label('0', lx, ly + 18, pal.text, 'left'); label(fPk(md.peak) + ' /\u221akg', lx + lw, ly + 18, pal.text, 'right');   // the shape at unit modal mass: the list explains it
  }
  function drawPending() {
    var pd = ui.pending; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.raw; ctx.lineWidth = 2.5; ctx.setLineDash([]); pathOf(pd.raw, false); ctx.stroke();
    var arr = pd.o[pd.guess];
    if (arr && pd.guess !== 'free') { ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]); arr.forEach(function (pr) { pathOf(pr.pts, pr.closed); ctx.stroke(); }); ctx.setLineDash([]); }
  }
  /* The selection in the accent colour: full on the Select tool, fainter on Support and Load where it is put to use, and not at all elsewhere. */
  function drawSel() {
    var s = ui.sel, full = ui.mode === 'select', i;
    if (ui.box && (full || ui.mode === 'erase')) {
      var a = ui.box[0], b = ui.box[1];
      ctx.fillStyle = pal.raw; ctx.globalAlpha = 0.35; ctx.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); ctx.globalAlpha = 1;
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); ctx.setLineDash([]);
    }
    if (ui.mode === 'erase') { drawRm(); return; }
    if (!full && ui.mode !== 'support' && ui.mode !== 'load') return;
    if (!s.P.length && !s.E.length) return;
    var ids = {}; S.prims.forEach(function (pr) { ids[pr.id] = pr; });
    ctx.globalAlpha = full ? 0.55 : 0.3; ctx.strokeStyle = pal.accent; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
    s.E.forEach(function (e) {
      var pr = ids[e.prim]; if (!pr) return;
      var Q = spanPts(pr, e.s0, e.s1).map(w2s);
      ctx.beginPath(); Q.forEach(function (q, k) { if (k) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.stroke();
    });
    ctx.globalAlpha = full ? 1 : 0.6; ctx.lineWidth = 2.5;
    for (i = 0; i < s.P.length; i++) { var q = w2s(s.P[i]); ctx.beginPath(); ctx.arc(q[0], q[1], 9, 0, 2 * PI); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  /* what Remove would take, ringed in the load colour */
  function drawRm() {
    var L = rmList(); if (!L.length) return;
    var by = { sup: {}, pl: {}, dl: {} }, ids = {}; L.forEach(function (x) { by[x.k][x.id] = 1; }); S.prims.forEach(function (pr) { ids[pr.id] = pr; });
    ctx.strokeStyle = pal.load; ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.35; ctx.lineWidth = 10;
    S.dloads.forEach(function (q) { var pr = ids[q.prim]; if (!by.dl[q.id] || !pr) return; var Q = spanPts(pr, q.s0, q.s1).map(w2s); ctx.beginPath(); Q.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.stroke(); });
    ctx.globalAlpha = 1; ctx.lineWidth = 2.5;
    S.supports.concat(S.ploads).forEach(function (q) { if (!by.sup[q.id] && !by.pl[q.id]) return; var p = w2s([q.x, q.y]); ctx.beginPath(); ctx.arc(p[0], p[1], 14, 0, 2 * PI); ctx.stroke(); });
  }
  /* A finger can move more often than the screen shows a new picture, so its moves ask for one repaint a frame. Any other draw() in the
     meantime (the finger lifts, the size changes) shows the newest state at once and takes the place of the one that waits. */
  var drawDue = 0;
  function drawSoon() {
    if (!window.requestAnimationFrame) draw();
    else if (!drawDue) drawDue = window.requestAnimationFrame(function () { drawDue = 0; draw(); });
  }
  function draw() {
    if (drawDue) { window.cancelAnimationFrame(drawDue); drawDue = 0; }
    if (!ctx || cw < 2 || ch < 2) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; ctx.setLineDash([]);
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, cw, ch);
    drawGrid(); drawSea();
    var res = ui.mode === 'result' ? ui.result : null, vib = ui.mode === 'modes' ? ui.modes : null;
    drawMembers(!!res || !!vib);
    if (!res && !vib) drawLabels();
    if (vib) { drawSupports(); drawModeShape(vib); }   // loads play no part in vibration modes, so they are not drawn
    else { drawDloads(!!res); drawSupports(); drawPloads(!!res); }
    if (res) drawResult(res);
    if (!res && !vib) drawSel();
    if (ui.pending) drawPending();
    if (stroke && stroke.length > 1) {
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
      ctx.beginPath(); stroke.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.stroke();
    }
    if (ui.flash && Date.now() < ui.flash.until) { var f = w2s(ui.flash.p); ctx.strokeStyle = pal.load; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(f[0], f[1], 16, 0, 2 * PI); ctx.stroke(); }
    drawScaleBar();
    if (!S.prims.length && !stroke && !ui.pending) {
      label('Draw a line or a circle with your finger', cw / 2, ch / 2 - 12, pal.text, 'center', 16);
      label('or open the menu at the top right for an example', cw / 2, ch / 2 + 14, pal.text, 'center', 13);
    }
  }

  /* The water of the offshore settings: the sea bed, and the surface with its wave as it stands in the result on show. */
  function drawSea() {
    var q = cfg.sea; if (!q || !q.on) return;
    var o = FEMSea.prep(q), r = ui.mode === 'result' ? ui.result : null, tau = r && r.seaTau !== undefined ? r.seaTau : 0, amp = r && r.seaAmp !== undefined ? r.seaAmp : 1, x, yb = w2s([0, q.bed])[1];
    ctx.beginPath();
    for (x = 0; x <= cw + 6; x += 6) { var y = w2s([0, q.swl + amp * FEMSea.eta(o, s2w(x, 0)[0], tau)])[1]; if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.strokeStyle = pal.surf; ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.stroke();
    ctx.lineTo(cw + 6, yb); ctx.lineTo(0, yb); ctx.closePath(); ctx.fillStyle = pal.water; ctx.fill();
    ctx.strokeStyle = pal.bed; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, yb); ctx.lineTo(cw, yb); ctx.stroke();
    if (ui.mode !== 'result' && ui.mode !== 'modes') { label('Still water y = ' + trim(q.swl, 2) + ' m', 8, w2s([0, q.swl])[1] - 8, pal.surf, 'left', 12); label('Sea bed y = ' + trim(q.bed, 2) + ' m', 8, yb + 14, pal.bed, 'left', 12); }
  }

  /* ---------- view ---------- */
  function resize() {
    var r = stage.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
    if (w < 2 || h < 2) return;
    var d = Math.min(3, window.devicePixelRatio || 1);
    if (w === cw && h === ch && d === dpr) return;
    var turned = view.ready && Math.abs(w - cw) > 80;
    cw = w; ch = h; dpr = d; cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    if (turned) { if (S.prims.length) zoomFit(); else { view.ox = cw / 2; view.oy = ch * 0.58; } }
    if (!view.ready) { view.ready = true; if (S.prims.length) zoomFit(); else { view.ox = cw / 2; view.oy = ch * 0.58; } }
    draw();
  }
  function zoomFit() {
    var b = bounds();
    if (!b || cw < 2) { view.s = 40; view.ox = cw / 2; view.oy = ch * 0.58; return; }
    var pad = 64, w = b.x1 - b.x0, h = b.y1 - b.y0, s = Math.min(w > 0 ? (cw - 2 * pad) / w : 1e9, h > 0 ? (ch - 2 * pad) / h : 1e9);
    var top = Math.max(300, Math.min(2000, 180 / Math.max(b.diag, 1e-9)));   // a part the size of a hand still fills a good piece of the screen
    view.s = Math.max(6, Math.min(top, isFinite(s) && s < 1e8 ? s : 40));
    view.ox = cw / 2 - (b.x0 + b.x1) / 2 * view.s; view.oy = ch / 2 + (b.y0 + b.y1) / 2 * view.s;
  }

  /* ---------- pointer input ---------- */
  function evPos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function two() { var it = ptrs.values(), a = it.next().value, b = it.next().value; return [a, b]; }
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button) return;
    disarmClear();
    if (e.cancelable) e.preventDefault();
    if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) document.activeElement.blur();
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    hideToast();
    if (gest && gest.type === 'stroke' && stroke && ptrs.size === 1 && !ptrs.has(e.pointerId) && e.isPrimary !== true && (Date.now() - gest.t0 > 250 || strokeLen() > 40)) return;
    if (e.isPrimary === true && ptrs.size) { ptrs.clear(); gest = null; stroke = null; lock = false; }   // a first finger while old ones are still listed: they were lost
    var p = evPos(e); ptrs.set(e.pointerId, p);
    if (ptrs.size === 1 && !lock) {
      if (ui.mode === 'draw') { stroke = [p]; gest = { type: 'stroke', id: e.pointerId, t0: Date.now() }; }
      else gest = { type: (ui.mode === 'select' && ui.sel.way === 'box') || (ui.mode === 'erase' && ui.rm.way === 'box') ? 'box' : 'tap', id: e.pointerId, start: p, last: p };
    } else if (ptrs.size >= 2) { stroke = null; lock = true; startPinch(); }
    draw();
  }
  function strokeLen() { var L = 0; for (var i = 1; i < stroke.length; i++) L += hyp(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]); return L; }
  function startPinch() {
    var t = two(); ui.box = null;
    gest = { type: 'pinch', d0: Math.max(1, hyp(t[0][0] - t[1][0], t[0][1] - t[1][1])), s0: view.s,
      w0: s2w((t[0][0] + t[1][0]) / 2, (t[0][1] + t[1][1]) / 2) };
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId)) return;
    if (e.cancelable) e.preventDefault();
    var p = evPos(e); ptrs.set(e.pointerId, p);
    if (!gest) return;
    if (gest.type === 'pinch') {
      if (ptrs.size < 2) return;
      var t = two(), d = Math.max(1, hyp(t[0][0] - t[1][0], t[0][1] - t[1][1])), mx = (t[0][0] + t[1][0]) / 2, my = (t[0][1] + t[1][1]) / 2;
      view.s = Math.max(4, Math.min(2000, gest.s0 * d / gest.d0));
      view.ox = mx - gest.w0[0] * view.s; view.oy = my + gest.w0[1] * view.s;
    } else if (gest.type === 'stroke' && e.pointerId === gest.id && stroke) {
      var list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
      if (list && list.length > 1) list.forEach(function (c) { stroke.push(evPos(c)); }); else stroke.push(p);
    } else if (e.pointerId === gest.id) {
      if (gest.type === 'box') { if (gest.moved || hyp(p[0] - gest.start[0], p[1] - gest.start[1]) > 9) { gest.moved = true; ui.box = [gest.start, p]; } }
      if (gest.type === 'tap' && hyp(p[0] - gest.start[0], p[1] - gest.start[1]) > 9) gest.type = 'pan';
      if (gest.type === 'pan') { view.ox += p[0] - gest.last[0]; view.oy += p[1] - gest.last[1]; }
      gest.last = p;
    }
    drawSoon();
  }
  function onUp(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    var g = gest, up = e.type === 'pointerup';
    if (g && g.type === 'pinch') { if (ptrs.size < 2) gest = null; else startPinch(); }
    else if (g && e.pointerId === g.id) {
      gest = null;
      if (g.type === 'stroke') { var sp = stroke; stroke = null; if (up && sp) finishStroke(sp); }
      else if (g.type === 'tap' && up) handleTap(g.start);
      else if (g.type === 'box') { ui.box = null; if (up) { if (g.moved) { if (ui.mode === 'erase') rmBox(g.start, evPos(e)); else boxSelect(g.start, evPos(e)); } else handleTap(g.start); } }
    }
    if (ptrs.size === 0) lock = false;
    draw();
  }
  function onWheel(e) {
    disarmClear();
    e.preventDefault();
    var p = evPos(e), w = s2w(p[0], p[1]);
    view.s = Math.max(4, Math.min(2000, view.s * Math.exp(-e.deltaY * 0.0015)));
    view.ox = p[0] - w[0] * view.s; view.oy = p[1] + w[1] * view.s; draw();
  }

  /* ---------- panels ---------- */
  function toast(msg, btn, fn, kind, ms) {
    var t = $('toast'), b = $('toastBtn');
    $('toastText').textContent = msg; t.className = kind || ''; t.hidden = false;
    b.hidden = !btn; b.textContent = btn || ''; b.onclick = btn ? function () { hideToast(); fn(); } : null;
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms || 3600);
  }
  function hideToast() { clearTimeout(toastTimer); $('toast').hidden = true; }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  var SEAIN = [['seaSwl', 'swl', 1], ['seaBed', 'bed', 1], ['seaH', 'H', 1], ['seaT', 'T', 1], ['seaCur', 'cur', 1], ['seaD', 'D', 1], ['seaMg', 'mg', 1000], ['seaCd', 'CD', 1], ['seaCm', 'CM', 1]];   // box, value, shown as so many of it
  function syncAll() {
    disarmClear(); FEMMeter.mesh('2d', [ver, ui.mode, ui.modes ? ui.modes.neq : '', cfg.sea && cfg.sea.on ? JSON.stringify(cfg.sea) : ''].join(), meshSize);
    $('bUndo').disabled = !undo.length && !ui.pending; $('bRedo').disabled = !redo.length || !!ui.pending;
    each('#tools button[data-mode]', function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === ui.mode); });
    ['Draw', 'Select', 'Support', 'Load', 'Erase', 'Result', 'Modes'].forEach(function (n) { $('o' + n).hidden = n.toLowerCase() !== ui.mode; });
    each('[data-sel]', function (b) { b.classList.toggle('on', b.getAttribute('data-sel') === ui.sel.on); });
    each('[data-way]', function (b) { b.classList.toggle('on', b.getAttribute('data-way') === ui.sel.way); });
    var st = selText(); $('selTxt').textContent = st || selHint(); $('bSelClr').hidden = !st;
    var np = ui.sel.P.length, ne = ui.sel.E.length;
    each('[data-ew]', function (b) { b.classList.toggle('on', b.getAttribute('data-ew') === ui.rm.way); });
    each('[data-rw]', function (b) { b.classList.toggle('on', b.getAttribute('data-rw') === ui.rm.what); });
    var rl = rmList();
    $('eraseHint').textContent = ui.rm.items ? (rl.length ? rmWords(rl) + (ui.rm.src === 'box' ? ' inside the box' : ' on the selection') : 'No ' + rmWhatWords() + ' there') : ui.rm.way === 'box' ? 'Drag a box round the loads and supports to remove.' : 'Tap a line, circle, support or load to remove it.';
    $('bRmSel').hidden = !(np + ne); $('bRm').hidden = !rl.length; $('bRm').textContent = 'Remove ' + rmWords(rl); $('bRmNo').hidden = !ui.rm.items;
    $('bSupSel').hidden = !np; $('bSupSel').textContent = 'Put on ' + nOf(np, 'point');
    var lp = ui.kind === 'point' ? np : ne;
    $('bLoadSel').hidden = !lp; $('bLoadSel').textContent = 'Put on ' + (ui.kind === 'point' ? nOf(np, 'point') : ui.kind === 'temp' ? 'the selected members' : selParts(false));
    $('bModes').classList.toggle('on', ui.mode === 'modes');
    $('tSnap').classList.toggle('on', cfg.gridSnap); $('tSnap').textContent = 'Grid snap ' + trim(cfg.grid, 2) + ' m';
    each('[data-sup]', function (b) { b.classList.toggle('on', b.getAttribute('data-sup') === ui.sup); });
    each('[data-kind]', function (b) { b.classList.toggle('on', b.getAttribute('data-kind') === ui.kind); });
    var dir = ui.kind === 'point' ? ui.pDir : ui.qDir;
    each('[data-dir]', function (b) { var f = b.getAttribute('data-for'); b.hidden = !!f && f !== ui.kind; b.classList.toggle('on', b.getAttribute('data-dir') === dir); });
    var temp = ui.kind === 'temp';
    $('dirs').hidden = temp; $('bTempAll').hidden = !temp;
    $('loadUnit').textContent = temp ? '\u00b0C' : ui.kind === 'surface' ? 'kN/m' : (dir === 'cw' || dir === 'ccw') ? 'kN·m' : 'kN';
    var inp = $('loadVal'), val = ui.kind === 'point' ? ui.pVal : temp ? ui.tVal : ui.qVal;
    if (temp) inp.removeAttribute('min'); else inp.setAttribute('min', '0');   // a change of temperature may be a cooling
    inp.setAttribute('aria-label', temp ? 'Change of temperature' : 'Load value');
    if (document.activeElement !== inp) inp.value = (temp ? val : val > 0) ? String(val) : '';
    $('pick2').hidden = ui.kind !== 'surface';
    each('[data-pick]', function (b) { b.classList.toggle('on', b.getAttribute('data-pick') === ui.pick); });
    $('vec2').hidden = !(ui.mode === 'load' && dir === 'vec' && !temp);
    if (document.activeElement !== $('v2x')) $('v2x').value = trim(ui.vec[0], 4);
    if (document.activeElement !== $('v2y')) $('v2y').value = trim(ui.vec[1], 4);
    vecLine();
    if (ui.result) { $('resMax').textContent = peakText(ui.result); $('resScale').textContent = 'shown ×' + trim(ui.scale, 2); $('resField').value = cfg.field; }
    if (ui.rg) ui.rg.sync();
    FEMCount.show('2d', cfg.nm);
    if (ui.modes) {
      var md = ui.modes.modes[ui.mi], nm = ui.modes.modes.length;
      $('modeLab').textContent = 'Mode ' + (ui.mi + 1) + ' of ' + nm; $('modeFreq').textContent = fHz(md) + ' Hz' + stars(md);
      $('bModePrev').disabled = nm < 2; $('bModeNext').disabled = nm < 2;
      $('modeAmp').textContent = 'size ×' + trim(ui.mAmp, 2); $('bPlay').textContent = ui.play ? 'Pause' : 'Play';
    }
    var q = cfg.sea, act = document.activeElement;
    $('swSea').checked = q.on; $('seaBox').hidden = !q.on; $('swStretch').checked = q.stretch; $('seaDir').value = String(q.dir);
    SEAIN.forEach(function (d) { var el = $(d[0]); if (el !== act) el.value = String(+(q[d[1]] * d[2]).toPrecision(6)); });
    if (q.on) { var so = FEMSea.prep(q), wl = so.len, steep = wl > 0 ? q.H / wl : 0, brk = wl > 0 && (steep > 0.142 * Math.tanh(so.kh) || q.H > 0.78 * so.h);
      $('seaInfo').textContent = (wl > 0 ? 'The wave is ' + trim(wl, 1) + ' m long in ' + trim(so.h, 1) + ' m of water.' + (brk ? ' A wave this high would break there: linear wave theory no longer describes it.' : '') : 'No wave: the current alone loads the members.');
      $('seaInfo').className = brk ? 'warn' : ''; }
    $('swAsk').checked = cfg.askFit; $('swSnap').checked = cfg.gridSnap; $('selGrid').value = String(cfg.grid);
    $('inE').value = cfg.E; $('inA').value = cfg.A; $('inI').value = cfg.I; $('inRho').value = cfg.rho; $('inH').value = cfg.h; $('inAl').value = cfg.al;
    var pi = -1; PRESETS.forEach(function (p, i) { if (p[1] === cfg.E && p[2] === cfg.A && p[3] === cfg.I && p[4] === cfg.rho && p[6] === cfg.h && p[7] === cfg.al) pi = i; });
    $('preset').value = String(pi);
    if (!$('params2').hidden) syncEx();
  }
  function vecLine() {
    var v = ui.kind === 'point' ? ui.pVal : ui.qVal, u = ui.kind === 'point' ? 'kN' : 'kN/m';
    $('v2Comp').textContent = !vecOk(ui.vec) ? 'Give the vector at least one value that is not 0.' : v > 0 ? '= ' + partsText(v, ui.vec, u) : 'Enter a value to see its x and y parts.';
  }
  function setMode(m) {
    if (m !== 'draw' && ui.pending) applyPending(ui.pending.guess);
    if (m !== 'result' && window.FEMTime) window.FEMTime.left('2d');
    if (m !== 'result' && m !== 'modes') { ui.result = null; ui.modes = null; ui.readout = null; ui.lastEdit = m; }
    if (m !== ui.mode) { rmCancel(); ui.box = null; }
    ui.mode = m; syncAll(); resize(); draw();
  }
  function niceNear(x) { var e = Math.floor(Math.log10(x)), m = x / Math.pow(10, e); return +((m >= 7 ? 10 : m >= 3.2 ? 5 : m >= 1.4 ? 2 : 1) * Math.pow(10, e)).toPrecision(3); }
  function niceStep(v, up) {
    var e = Math.floor(Math.log10(v) + 1e-9), m = Math.round(v / Math.pow(10, e));
    if (up) { m = m < 2 ? 2 : m < 5 ? 5 : 10; } else { m = m > 5 ? 5 : m > 2 ? 2 : m > 1 ? 1 : 0.5; }
    return +(m * Math.pow(10, e)).toPrecision(3);
  }
  function animate() {
    var raf = window.requestAnimationFrame, t0 = null;
    if (!raf) { ui.anim = 1; draw(); return; }
    ui.anim = 0;
    raf(function tick(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / 700); ui.anim = 1 - Math.pow(1 - k, 3); draw();
      if (k < 1 && ui.mode === 'result') raf(tick); else { ui.anim = 1; draw(); }
    });
  }
  function depthNote() { toast('No section depth was saved with these values, so ' + trim(cfg.h, 2) + ' cm is used for the stresses. You can change it in Parameters.', null, null, 'warn', 6500); cfg.hSet = true; save(); }
  function setField(id) {
    cfg.field = fieldOf(id).id; save(); syncAll();
    if (ui.result) details(ui.result);
    if (cfg.field !== 'u' && !cfg.hSet) depthNote();
    draw();
  }
  /* the mesh for the line under the picture: of the modes on show, which take shorter pieces, or else of what Solve works on */
  function meshSize() {
    var q = ui.mode === 'modes' && ui.modes || ui.mode === 'result' && ui.result && ui.result.neq !== undefined && ui.result || FEM.meshSize(modelNow());
    return q && { parts: [[q.nElems, 'beam', 'beams']], nodes: q.nNodes, free: q.neq };
  }
  /* The sketch as the core takes it. The water goes with it only while it is switched on. */
  function modelNow() { return { prims: S.prims, supports: S.supports, ploads: S.ploads, dloads: S.dloads, E: cfg.E * 1e9, A: cfg.A * 1e-4, I: cfg.I * 1e-8, alpha: cfg.al * 1e-6, rho: cfg.rho, sea: cfg.sea && cfg.sea.on ? cfg.sea : null }; }
  /* A state from a run in time takes the place of the result on show. */
  function showState(r) {
    r.E = cfg.E; r.A = cfg.A; r.I = cfg.I; addStress(r); if (r.sea && r.seaTau === undefined) r.seaTau = r.sea.phase * PI / 180;
    ui.result = r; ui.modes = null; ui.readout = null; ui.readAt = null; ui.anim = 1; ui.mode = 'result';
    $('resMax').textContent = peakText(r); draw();
  }
  function seaChanged() { cfg.sea = FEMSea.clean(cfg.sea); save(); syncAll(); if (ui.mode === 'result') doSolve(); else draw(); }
  function doSolve() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (ui.pending) applyPending(ui.pending.guess);
    if (!(cfg.E > 0 && cfg.A > 0 && cfg.I > 0 && cfg.h > 0)) { toast('Check the material and section values in Parameters: they must be above zero.', null, null, 'warn', 6000); return; }
    if (window.FEMTime) window.FEMTime.left('2d');
    var r;
    try { r = FEMMeter.run('solve', function () { return FEM.solve(modelNow()); }); }
    catch (err) { r = { ok: false, msg: 'The solver hit a problem: ' + (err && err.message) }; }
    if (!r.ok) {
      if (ui.mode === 'result') setMode(ui.lastEdit || 'draw');      // the result on screen no longer belongs to these values
      toast(r.msg, null, null, 'warn', 6500);
      if (r.at) { ui.flash = { p: r.at, until: Date.now() + 4000 }; setTimeout(draw, 4100); }
      draw(); return;
    }
    hideToast();
    r.E = cfg.E; r.A = cfg.A; r.I = cfg.I; r.al = cfg.al; r.nTemp = S.dloads.filter(function (d) { return isTemp(d) && d.t; }).length; addStress(r); if (r.sea) r.seaTau = r.sea.phase * PI / 180;   // the wave is drawn at the instant it was solved for
    ui.result = r; ui.modes = null; ui.readout = null; ui.readAt = null;
    ui.scale = r.maxDisp > 0 ? niceNear(Math.max(1e-6, 0.13 * Math.max(r.diag, 1e-9) / r.maxDisp)) : 1;
    ui.mode = 'result'; syncAll(); resize(); details(r); animate();
    if (r.lost) toast(r.lost === 1 ? '1 support or load is not on the structure and was left out.' : r.lost + ' supports or loads are not on the structure and were left out.', null, null, 'warn', 6000);
    else if (cfg.field !== 'u' && !cfg.hSet) depthNote();
    else if (r.maxDisp > 0.2 * r.diag) toast('This moves a lot for its size. The method assumes small movements, so treat the numbers as rough.', null, null, 'warn', 6000);
  }
  /* ---------- vibration modes ---------- */
  var modeLoop = 0;
  function runModes() {
    var raf = window.requestAnimationFrame;
    if (!raf || modeLoop) return;
    var last = null;
    modeLoop = raf(function tick(t) {
      if (ui.mode !== 'modes' || !ui.modes || !ui.play || !$('backdrop').hidden || /(^|\s)(m3[ds]|mph)(\s|$)/.test($('app').className)) { modeLoop = 0; return; }   // nothing to animate, or a sheet, a 3D screen or Photo covers it
      if (last !== null) ui.phase += Math.max(0, Math.min(0.1, (t - last) / 1000)) * 2 * PI / MODE_BEAT;
      last = t; draw();
      modeLoop = raf(tick);
    });
  }
  function showMode(i) {
    var R = ui.modes; if (!R) return;
    var n = R.modes.length; ui.mi = ((i % n) + n) % n;
    syncAll(); modeDetails(R); draw(); runModes();
  }
  function doModes(keep, held) {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (ui.pending) applyPending(ui.pending.guess);
    if (!(cfg.E > 0 && cfg.A > 0 && cfg.I > 0 && cfg.rho > 0)) { toast('Check the material and section values in Parameters: they must be above zero.', null, null, 'warn', 6000); return; }
    var r;
    try { r = FEMMeter.run('modes', function () { return FEM.modes({ prims: S.prims, supports: S.supports, ploads: S.ploads, dloads: S.dloads, E: cfg.E * 1e9, A: cfg.A * 1e-4, I: cfg.I * 1e-8, rho: cfg.rho }, cfg.nm); }); }
    catch (err) { r = { ok: false, msg: 'The solver hit a problem: ' + (err && err.message) }; }
    if (!r.ok) {
      if (ui.mode === 'modes') setMode(ui.lastEdit || 'draw');      // the modes on screen no longer belong to these values
      toast(r.msg, null, null, 'warn', 6500);
      if (r.at) { ui.flash = { p: r.at, until: Date.now() + 4000 }; setTimeout(draw, 4100); }
      draw(); return;
    }
    hideToast();
    r.E = cfg.E; r.A = cfg.A; r.I = cfg.I; r.rho = cfg.rho;
    if (held && held.all.length > r.modes.length) { held.asked = r.asked; held.why = r.why; useModes(held, r.asked); r = held; } else r.all = r.modes;   // the longer list of the same sketch stays
    r.want = cfg.nm; r.most = r.asked;
    keep = keep === true && !!ui.modes;
    ui.modes = r; ui.result = null; ui.readout = null;
    ui.mi = keep && ui.mi < r.modes.length ? ui.mi : 0;
    if (!keep) { ui.play = true; ui.mAmp = 1; ui.phase = 0; }
    ui.mode = 'modes'; syncAll(); resize(); modeDetails(r); draw(); runModes();
    var notes = [], warn = false;
    if (r.lost) { notes.push(r.lost === 1 ? '1 support is not on the structure and was left out.' : r.lost + ' supports are not on the structure and were left out.'); warn = true; }
    if (!r.converged) { notes.push(r.cut ? SLOW : ROUGH); warn = true; }
    if (r.dropped > 0) notes.push(FEWER(r));
    if (!cfg.rhoSet) { notes.push('No density was saved with this section, so ' + trim(cfg.rho, 1) + ' kg/m\u00b3 is used. You can change it in Parameters.'); cfg.rhoSet = true; save(); }
    if (r.nrig && !keep) notes.push(S.supports.length ? 'Not fully held: ' + freeText(r.nrig) + ' left out of the list.' : 'No supports, so these are the modes of the structure floating free. ' + freeText(r.nrig) + ' left out of the list.');
    if (notes.length) toast(notes.join(' '), null, null, warn ? 'warn' : '', 4000 + 2500 * notes.length);
  }
  /* the first n of the modes in hand */
  function useModes(R, n) { R.modes = R.all.slice(0, n); R.asked = n; R.dropped = Math.max(0, n - R.all.length); R.converged = R.modes.every(function (m) { return !m.rough; }); }
  /* Another number of modes: fewer than are in hand are shown at once, for more the work is done again. */
  function setCount(n) {
    var R = ui.modes;
    cfg.nm = n; save();
    if (R && FEMCount.enough(R, n)) { useModes(R, Math.min(n, R.most)); ui.mi = Math.min(ui.mi, R.modes.length - 1); modeDetails(R); draw(); }
    else if (R) doModes(true, R);
    syncAll();
  }
  var ROUGH = 'Rounding limits how exactly this sketch can be solved, so the frequencies marked \u2248 are rough.';
  var SLOW = 'This sketch is large or has many members that are nearly alike, so the frequencies marked \u2248 are rough.';
  function FEWER(r) { var n = r.modes.length; return r.why === 'size' ? 'This sketch is large, so ' + (n === 1 ? 'the first mode is' : 'the first ' + n + ' modes are') + ' shown and not ' + r.asked + '.' : 'Only the first ' + n + ' of ' + r.asked + ' modes settled for this sketch, so ' + (n === 1 ? 'that one is' : 'those are') + ' shown.'; }
  function freeText(n) { return n === 1 ? '1 free-body motion at 0 Hz is' : n + ' free-body motions at 0 Hz are'; }
  function modeDetails(r) {
    var h = '<p>Lowest natural frequencies. Tap a row to watch that mode. ' + FEMCount.WHERE + '</p>';
    var star = 0;
    h += '<table class="modes"><tr><th>Mode</th><th>Frequency Hz</th><th>Period s</th><th>Peak 1/&radic;kg</th><th>Modal mass</th></tr>';
    r.modes.forEach(function (m, i) {
      var st = stars(m); if (st) star = Math.max(star, st.length - 1);
      h += '<tr class="pick' + (i === ui.mi ? ' cur' : '') + '" data-mi="' + i + '"><td>' + (i + 1) + '</td><td>' + fHz(m) + st + '</td><td>' + (m.rough ? '' : f4(m.T)) + '</td><td>' + fPk(m.peak) + '</td><td>' + fPk(100 * m.mm / r.mass) + ' %</td></tr>';
    });
    h += '</table>';
    h += '<p><b>Peak</b> is the largest movement of the mode shape once the shape is scaled to unit modal mass (&int;&rho;A&phi;&sup2; = 1 over all members), the scaling FE programs usually report. The color bar runs from 0 to this value. <b>Modal mass</b> is 1/peak&sup2;, the mass that moves with the shape when its largest movement is 1, given as a share of the total mass. A mode has no size of its own, so neither value is a deflection.</p>';
    if (star) h += '<p>* Slender-beam theory puts this mode too high, likely by more than 3 %' + (star > 1 ? ' (** by more than 20 %)' : '') + ': the shape bends over lengths that are short next to the depth of the section, where shear deformation and the turning of the cross-sections count. ' + (shearK() === SHEAR_K ? 'The estimate assumes a steel I-section or tube.' : 'The estimate uses a shear stiffness typical of the chosen section.') + ' Starred modes may also come in a different order in the real structure.</p>';
    if (r.dropped > 0) h += '<p>' + FEWER(r) + '</p>';
    if (!r.converged) h += '<p class="warn">' + (r.cut ? SLOW : ROUGH + ' Very short pieces next to long ones, or a very thin section, cause this.') + '</p>';
    if (r.nrig) h += '<p>This sketch is not fully held, so it can also move without bending. ' + freeText(r.nrig) + ' left out of the list.</p>';
    h += '<h3>Model</h3><p>' + r.nNodes + ' nodes and ' + r.nElems + ' beam elements. E = ' + trim(r.E, 3) + ' GPa, A = ' + trim(r.A, 3) + ' cm&sup2;, I = ' + trim(r.I, 3) + ' cm&#8308;, density ' + trim(r.rho, 1) + ' kg/m&sup3; for every member. Total mass ' + f4(r.mass) + ' kg.</p>';
    h += '<p>Only the members\' own mass is counted, and loads play no part. Modes are in the plane of the sketch. Slender-beam theory is used (no shear deformation or rotary inertia), so short, deep members and the higher modes come out too high. Four figures of that model are shown, and the last one can be off by a unit or two.</p>' + FEMRef.lines(elements2().slice(0, 1).concat({ part: 'The modes', kind: 'consistent mass and subspace iteration', refs: ['modes', 'mass'] }));
    $('detTitle').textContent = 'Vibration modes'; $('detBody').innerHTML = h;
  }
  function details(r) {
    $('detTitle').textContent = 'Results';
    var su = cfg.unitS, sk = FEMRange.factor('s', su);
    var h = (r.timeNote ? '<p class="warn">' + r.timeNote + '</p>' : '') + '<p>Largest movement</p><div class="big">' + fmtU(r.maxDisp) + '</div>';
    h += '<p>at x = ' + trim(r.maxAt[0], 2) + ' m, y = ' + trim(r.maxAt[1], 2) + ' m. The drawing shows it ×' + trim(ui.scale, 2) + ' larger than life.</p>';
    if (r.sea) h += '<h3>Wave and current load</h3><p>Sideways ' + f3(r.sea.fx) + ' kN and upward ' + f3(r.sea.fy) + ' kN on the wet members, turning ' + f3(r.sea.m) + ' kN·m about the sea bed at x = 0 (anticlockwise is plus). ' +
      (r.sea.len > 0 ? 'The wave is ' + trim(r.sea.len, 1) + ' m long in ' + trim(r.sea.depth, 1) + ' m of water and stands at the instant of its largest sideways push (phase ' + trim(r.sea.phase, 0) + '°).' : 'No wave: the current alone.') + ' Morison loads with the values in Parameters; the members&rsquo; own movement and the forces along a member are left out.</p>';
    if (!r.timeNote) h += '<h3>Support reactions</h3><table><tr><th>Support at (x, y) m</th><th>Rx kN</th><th>Ry kN</th><th>M kN·m</th></tr>';
    if (!r.timeNote) r.reactions.forEach(function (q) {
      h += '<tr><td>' + SUPN[q.type] + ' (' + trim(q.x, 2) + ', ' + trim(q.y, 2) + ')</td><td>' + f3(q.rx) + '</td><td>' + f3(q.ry) + '</td><td>' + (q.type === 'clamp' ? f3(q.m) : '&ndash;') + '</td></tr>';
    });
    if (!r.timeNote) h += '<tr><th>Sum of reactions</th><th>' + f3(r.sums.rx) + '</th><th>' + f3(r.sums.ry) + '</th><th></th></tr>';
    if (!r.timeNote) h += '<tr><th>Sum of loads</th><th>' + f3(r.sums.fx) + '</th><th>' + f3(r.sums.fy) + '</th><th></th></tr></table>';
    h += '<h3>Stresses</h3><table><tr><th>Result</th><th>' + su + '</th><th>at (x, y) m</th></tr>';
    LIVE.forEach(function (f) {
      if (f.id === 'u') return;
      var pk = peakOf(r, f), q = pk[1] ? pk[1].el.sm[pk[1].k] : null;
      h += '<tr' + (f.id === cfg.field ? ' class="cur"' : '') + '><td>' + PEAKW[f.id] + '</td><td>' + FEMRange.num(pk[0] * sk) + '</td><td>' + (q ? '(' + trim(q[0], 2) + ', ' + trim(q[1], 2) + ')' : '&ndash;') + '</td></tr>';
    });
    h += '</table><p>Every member is a beam with the section in Parameters, with its outer fibres h/2 = ' + trim(r.h / 2, 3) + ' cm above and below its centre. Stresses are in each member&rsquo;s own axes: x along it, y across it in the plane of the frame, z out of that plane. ' +
      '<b>&sigma;xx</b> is the stress along the member: the axial force over the area, plus or minus the bending moment over W = 2I/h = ' + trim(2 * r.I / r.h, 4) + ' cm&sup3;. Highest and lowest are the two outer fibres of a cross-section, plus in tension. ' +
      '<b>&tau;xy</b> is the shear force over the whole area, an average; in an I-beam the web carries most of it, so its real peak is higher. ' +
      '<b>Von Mises</b> is &radic;(&sigma;xx&sup2; + 3&tau;xy&sup2;) with the larger outer-fibre &sigma;xx and that shear. In a real section the two peak at different heights, so it errs on the high side. ' +
      '<b>Principal stresses</b> &sigma;1 and &sigma;3 are the largest and smallest of &sigma;xx and 0 at the outer fibres, where the shear is zero, and of the axial stress with the shear at the centre line. ' +
      '&sigma;yy, &sigma;zz, &tau;yz and &tau;zx are zero in a 2D frame: beam fibres act only along the member, and nothing twists it or loads it out of its plane. Peaks at joints, holes and load points are not shown.</p>';
    h += '<h3>Model</h3><p>' + r.nNodes + ' nodes and ' + r.nElems + ' beam elements. E = ' + trim(r.E, 3) + ' GPa, A = ' + trim(r.A, 3) + ' cm&sup2;, I = ' + trim(r.I, 3) + ' cm&#8308;, depth h = ' + trim(r.h, 3) + ' cm for every member.</p>' + FEMRef.lines(elements2().concat(r.timeNote ? { part: 'The run in time', kind: 'Newmark\u2019s method with Rayleigh damping', refs: ['newmark'] } : []));
    if (r.nTemp && !r.timeNote) h += '<h3>Temperature</h3><p>' + (r.nTemp === 1 ? '1 member has' : r.nTemp + ' members have') + ' a change of temperature. A member grows by ' + trim(r.al, 2) + ' millionths of its length for every degree it warms, and shrinks as much when it cools. ' +
      'Where supports or other members stop that, it is squeezed or pulled, by up to E &times; expansion &times; change = ' + FEMRange.num(r.E * r.al * 1e-3) + ' MPa for every degree when it cannot move at all. A member that is free to grow moves and carries no stress from it. ' +
      'The change is the same through the depth of the member, so it does not bend it by itself. A run in time leaves it out.</p>';
    $('detBody').innerHTML = h;
  }
  function openSheet(id) { $('backdrop').hidden = false; $(id).hidden = false; }
  /* ---------- the three places at the top left: the 2D sketch, 3D and Photo ----------
     The class of #app says which one is on the screen: m3d or m3s for a 3D screen, mph for Photo, none for the sketch. The 3D screens call
     places() when they open or close, whatever the way there. last3: the 3D screen seen last, where the 3D button leads back to. */
  var last3 = '', PLACE = 'femmobile.place', LAST3 = 'femmobile.place3';
  try { last3 = localStorage.getItem(LAST3) === 'FEMSketchS' ? 'FEMSketchS' : ''; } catch (e) { /* 3D opens on the floater */ }
  function keepPlace(photo) { try { if (photo) localStorage.setItem(PLACE, 'photo'); else localStorage.removeItem(PLACE); } catch (e) { /* the next visit opens on the sketch */ } }
  function places() {
    var c = $('app').classList, d3 = c.contains('m3s') ? 'FEMSketchS' : c.contains('m3d') ? 'FEMSketch3D' : '', at;
    if (d3 && d3 !== last3) { last3 = d3; try { localStorage.setItem(LAST3, d3); } catch (e) { /* kept until the page is closed */ } }
    if (d3 && c.contains('mph')) { c.remove('mph'); keepPlace(false); window.FEMSketch.x.photo.hush(); }   // an example picked from the menu of Photo
    at = d3 ? '3d' : c.contains('mph') ? 'photo' : '2d';
    each('#places button', function (b) { var on = b.getAttribute('data-place') === at; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    return at;
  }
  function go(to) {
    if (places() === to) return;
    [window.FEMSketchS, window.FEMSketch3D].forEach(function (X) { if (X && X.ui && X.ui.on) X.close(); });
    $('app').classList.toggle('mph', to === 'photo'); keepPlace(to === 'photo');
    var X = window[last3] || window.FEMSketch3D || window.FEMSketchS, ph = window.FEMSketch.x.photo;
    if (to === '3d' && X) X.open();
    if (ph) { if (to === 'photo') ph.home(); else ph.hush(); }
    places(); runModes();
  }
  /* The menu has three parts, How to use, Add examples and Reference. It opens on its three buttons alone. A tap on one shows that part, and closing the menu folds all away again. */
  function menuTab(tab) {
    each('#menuTabs button', function (b) { var on = b.getAttribute('data-tab') === tab; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    each('#menu [data-pane]', function (d) { d.hidden = d.getAttribute('data-pane') !== tab; });
    $('menu').scrollTop = 0;
    if (tab === 'ref') FEMRef.read(); else if (!tab) { FEMRef.closed(); each('[aria-controls="menu"]', function (b) { b.setAttribute('aria-expanded', 'false'); }); }
  }
  function closeSheets() { $('backdrop').hidden = true; $('menu').hidden = true; menuTab(''); $('params2').hidden = true; $('details').hidden = true; $('bClear').textContent = 'Clear the whole sketch'; runModes(); }
  var ringPts = FEM.circlePts([0, 0], 1.5, 64, -PI / 2); ringPts[0] = [0, -1.5]; ringPts[32] = [0, 1.5];
  var EX = {
    cantilever: { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [4, 0]], closed: false }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }],
      ploads: [{ id: 3, x: 4, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [], nextId: 4 },
    portal: { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [0, 3]], closed: false }, { id: 2, kind: 'line', pts: [[0, 3], [5, 3]], closed: false }, { id: 3, kind: 'line', pts: [[5, 3], [5, 0]], closed: false }],
      supports: [{ id: 4, x: 0, y: 0, type: 'pin' }, { id: 5, x: 5, y: 0, type: 'pin' }], ploads: [{ id: 6, x: 0, y: 3, fx: 10, fy: 0, m: 0 }], dloads: [{ id: 7, prim: 2, w: 5, dir: 'down' }], nextId: 8 },
    ring: { prims: [{ id: 1, kind: 'circle', pts: ringPts, closed: true, c: [0, 0], r: 1.5 }], supports: [{ id: 2, x: 0, y: -1.5, type: 'clamp' }],
      ploads: [{ id: 3, x: 0, y: 1.5, fx: 0, fy: -20, m: 0 }], dloads: [], nextId: 4 },
    /* offshore: a steel tube of 1 m across and 25 mm wall, fixed in the sea bed, standing 10 m out of 20 m of water */
    pile: { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [0, 30]], closed: false }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }], ploads: [], dloads: [], nextId: 3,
      cfg: { E: 210, A: 765.8, I: 910600, rho: 7850, h: 100, al: 12 }, sea: { on: true, swl: 20, bed: 0, H: 4, T: 8, cur: 0.5, dir: 1, D: 1, mg: 0, CD: 0.65, CM: 1.6, stretch: true } }
  };
  /* what each example is, for Parameters */
  var EXTEXT = {
    cantilever: ['Cantilever', 'A beam of 4 m, clamped at its left end, with 10 kN down on its tip.'],
    portal: ['Portal frame', 'Two columns of 3 m and a beam of 5 m between them, joined rigidly, on two pins. 10 kN pushes the top left corner to the side and 5 kN/m presses on the beam.'],
    ring: ['Ring', 'A ring 3 m across, clamped at its lowest point, with 20 kN down on its top. The circle is worked out as 64 straight pieces.'],
    pile: ['Pile in waves', 'A steel tube 1 m across with a 25 mm wall, clamped in the sea bed. It stands in 20 m of water and 10 m out of it, in a wave of 4 m and 8 s with a current of 0.5 m/s.']
  };
  /* the example on the sheet, as long as its members, supports, loads and water are as they came, or '' */
  function exampleNow() {
    function key(q, w) { return JSON.stringify([q.prims, q.supports, q.ploads, q.dloads, w && w.on ? [w.swl, w.bed, w.H, w.T, w.cur, w.D] : 0]); }
    var k = key(S, cfg.sea); return S.prims.length ? Object.keys(EX).filter(function (n) { return key(EX[n], EX[n].sea) === k; })[0] || '' : '';
  }
  /* what the members are worked out in, with the way to the theory in the Reference */
  function elements2() {
    var out = [{ part: exampleNow() === 'pile' ? 'The pile' : exampleNow() ? 'Every member' : 'Every line, arc and circle', kind: 'beam elements with two nodes, that stretch and bend, without shear deformation', refs: ['eb'] }];
    if (cfg.sea && cfg.sea.on) out.push({ part: 'Waves and current', kind: 'loads on the wet part, from the speed and the acceleration of the water', refs: ['morison', 'airy'] });
    return out;
  }
  function syncEx() { var n = exampleNow(); $('ex2').innerHTML = (n ? '<h3>' + EXTEXT[n][0] + '</h3><p>' + EXTEXT[n][1] + '</p>' : '') + FEMRef.lines(elements2()); }
  function loadExample(name) {
    var ex = EX[name]; if (!ex) return;
    ui.pending = null; hideFit(); ui.ranges = {}; clearSel();
    commit(function () { S = JSON.parse(JSON.stringify(ex)); delete S.cfg; delete S.sea; });
    if (ex.cfg) { Object.keys(ex.cfg).forEach(function (k) { cfg[k] = ex.cfg[k]; }); cfg.rhoSet = true; cfg.hSet = true; }
    var q = FEMSea.clean(ex.sea || cfg.sea); if (!ex.sea) q.on = false;   // the other examples stand on dry land
    cfg.sea = q; save(); syncAll();
    closeSheets(); setMode('draw'); zoomFit(); draw();
    if (ex.sea) toast('A steel pile in 20 m of water, with its own section. Solve shows the worst instant of the wave; In time lets the wave pass.', null, null, '', 8000);
    else toast('Example loaded. Press Solve to see it deform, or Modes to see it vibrate.', 'Undo', doUndo);
  }
  function bind() {
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ['touchstart', 'touchmove'].forEach(function (n) { cv.addEventListener(n, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    ['gesturestart', 'gesturechange'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); }); });
    each('#tools button[data-mode]', function (b) { b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); }); });
    $('bSolve').addEventListener('click', doSolve);
    $('bModes').addEventListener('click', function () { doModes(false); });
    $('bModePrev').addEventListener('click', function () { showMode(ui.mi - 1); });
    $('bModeNext').addEventListener('click', function () { showMode(ui.mi + 1); });
    $('bAmpUp').addEventListener('click', function () { ui.mAmp = Math.min(20, niceStep(ui.mAmp, true)); syncAll(); draw(); });
    $('bAmpDown').addEventListener('click', function () { ui.mAmp = Math.max(0.1, niceStep(ui.mAmp, false)); syncAll(); draw(); });
    $('bPlay').addEventListener('click', function () { ui.play = !ui.play; if (ui.play) ui.phase = PI / 2; syncAll(); draw(); runModes(); });   // held = shown at full swing, so moving again starts from there
    $('bModeList').addEventListener('click', function () { if (ui.modes) { modeDetails(ui.modes); openSheet('details'); } });
    $('detBody').addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== this && !(el.getAttribute && el.getAttribute('data-mi') !== null)) el = el.parentNode;
      if (el && el !== this && ui.modes) { closeSheets(); showMode(+el.getAttribute('data-mi')); }
    });
    each('#places button', function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-place')); }); });
    $('bUndo').addEventListener('click', doUndo); $('bRedo').addEventListener('click', doRedo);
    $('bFit').addEventListener('click', function () { disarmClear(); zoomFit(); draw(); });
    /* the menu holds the examples, the same on every screen, and how to use the screen it is opened from; the values are in Parameters */
    $('bMenu').addEventListener('click', function () { var how = places() === 'photo' ? 'photo' : '2d'; each('#menu [data-how]', function (d) { d.hidden = d.getAttribute('data-how') !== how; }); each('#menu .btn.cur', function (b) { b.classList.remove('cur'); b.removeAttribute('aria-current'); }); openSheet('menu'); });
    each('#menuTabs button', function (b) { b.addEventListener('click', function () { menuTab(b.getAttribute('data-tab')); }); });
    each('#bParams, #oResult [data-par], #oModes [data-par]', function (b) { b.addEventListener('click', function () { syncAll(); syncEx(); openSheet('params2'); }); });   // in the rows of Draw, Solve and Modes
    $('backdrop').addEventListener('click', closeSheets);
    /* The top bar stays in sight above the open menu. A tap on it then only closes the menu, like a tap beside it: a second tap on the menu button, or one on a button next to it, which does nothing else. */
    $('top').addEventListener('click', function (e) {
      if (!$('menu').hidden) { e.stopPropagation(); $('backdrop').click(); return; }
      each('[aria-controls="menu"]', function (b) { if (b.contains(e.target)) b.setAttribute('aria-expanded', 'true'); });
    }, true);
    each('[data-close]', function (b) { b.addEventListener('click', closeSheets); });
    function setSnap(v) { cfg.gridSnap = v; save(); syncAll(); }
    $('tSnap').addEventListener('click', function () { setSnap(!cfg.gridSnap); toast(cfg.gridSnap ? 'New shapes snap to the ' + trim(cfg.grid, 2) + ' m grid.' : 'Grid snap is off.'); });
    each('[data-sel]', function (b) { b.addEventListener('click', function () { ui.sel.on = b.getAttribute('data-sel'); syncAll(); draw(); toast(selHint()); }); });
    each('[data-way]', function (b) { b.addEventListener('click', function () { ui.sel.way = b.getAttribute('data-way'); syncAll(); draw(); toast(selHint()); }); });
    $('bSelClr').addEventListener('click', function () { clearSel(); syncAll(); draw(); toast('Selection cleared.'); });
    $('bSupSel').addEventListener('click', supSel);
    each('[data-ew]', function (b) { b.addEventListener('click', function () { ui.rm.way = b.getAttribute('data-ew'); syncAll(); toast(ui.rm.way === 'box' ? 'Drag a box: the loads and supports fully inside it are marked, and Remove takes them away. Two fingers still move and zoom.' : 'Tap a line, circle, support or load to remove it.'); }); });
    each('[data-rw]', function (b) { b.addEventListener('click', function () { ui.rm.what = b.getAttribute('data-rw'); syncAll(); draw(); }); });
    $('bRmSel').addEventListener('click', rmSel);
    $('bRm').addEventListener('click', doRm);
    $('bRmNo').addEventListener('click', function () { rmCancel(); syncAll(); draw(); toast('Nothing was removed.'); });
    $('bLoadSel').addEventListener('click', function () { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); loadSel(); });
    $('bTempAll').addEventListener('click', function () { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); tempAll(); });
    each('[data-sup]', function (b) { b.addEventListener('click', function () { ui.sup = b.getAttribute('data-sup'); syncAll(); toast('Tap a point on the structure to place it.'); }); });
    each('[data-kind]', function (b) { b.addEventListener('click', function () { ui.kind = b.getAttribute('data-kind'); if (document.activeElement === $('loadVal')) $('loadVal').blur(); syncAll(); toast(ui.kind === 'point' ? 'Tap a point on the structure.' : ui.kind === 'temp' ? 'Type the change of temperature, then tap a member to warm or cool it, or press All members.' : 'Tap a line, arc or circle to load it along its length.'); }); });
    each('[data-dir]', function (b) { b.addEventListener('click', function () { if (ui.kind === 'point') ui.pDir = b.getAttribute('data-dir'); else ui.qDir = b.getAttribute('data-dir'); syncAll(); }); });
    $('loadVal').addEventListener('input', function () { var v = parseFloat(this.value); if (ui.kind === 'temp') { ui.tVal = isFinite(v) ? v : 0; return; } v = v > 0 ? v : 0; if (ui.kind === 'point') ui.pVal = v; else ui.qVal = v; vecLine(); });
    each('[data-pick]', function (b) { b.addEventListener('click', function () { ui.pick = b.getAttribute('data-pick'); syncAll(); toast(ui.pick === 'span' ? 'Tap a member: the load goes on the span between the joints round that point.' : 'Tap a member: the load goes along all of it.'); }); });
    ['v2x', 'v2y'].forEach(function (id, i) { var el = $(id); el.addEventListener('input', function () { var v = parseFloat(el.value); ui.vec[i] = isFinite(v) && Math.abs(v) <= 1e6 ? v : 0; vecLine(); }); el.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.blur(); }); });
    $('loadVal').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
    $('bScaleUp').addEventListener('click', function () { ui.scale = niceStep(ui.scale, true); ui.anim = 1; syncAll(); if (ui.result) details(ui.result); draw(); });
    $('bScaleDown').addEventListener('click', function () { ui.scale = niceStep(ui.scale, false); ui.anim = 1; syncAll(); if (ui.result) details(ui.result); draw(); });
    $('bReplay').addEventListener('click', animate);
    document.querySelector('#oModes [data-par]').insertAdjacentHTML('beforebegin', FEMCount.row('2d'));
    $('nmBox').innerHTML = FEMCount.field('2d');
    FEMCount.bind('2d', setCount);
    $('oResult').insertAdjacentHTML('afterend', FEMRange.rowHtml('rg'));
    ui.rg = FEMRange.control('rg', {
      field: function () { return ui.mode === 'result' && ui.result ? fieldOf(cfg.field) : null; },
      scale: function () { return scaleOf(ui.result, fieldOf(cfg.field)); },
      setUnit: function (kd, u) { if (kd === 'u') cfg.unitU = u; else cfg.unitS = u; },
      ranges: function () { return ui.ranges; },
      apply: function () { save(); syncAll(); if (ui.result) details(ui.result); draw(); },
      toast: function (m) { toast(m, null, null, 'warn'); }
    });
    var rf = $('resField');
    var grp = document.createElement('optgroup'); grp.label = 'Stress, member axes: x along, y across';
    FIELDS.forEach(function (f) { var o = document.createElement('option'); o.value = f.id; o.textContent = f.menu; (f.group ? grp : rf).appendChild(o); });
    rf.appendChild(grp);
    rf.addEventListener('change', function () {
      var f = anyField(rf.value);
      if (f && f.none) { rf.value = cfg.field; toast(f.none, null, null, 'warn', 7000); return; }   // a stress a beam does not have: say why, and keep the picture
      setField(rf.value);
    });
    $('bDetails').addEventListener('click', function () { if (ui.result) { details(ui.result); openSheet('details'); } });
    each('[data-ex]', function (b) { b.addEventListener('click', function () {
      go('2d');   // picked from the menu of a 3D screen or of Photo: back to the sketch first
      loadExample(b.getAttribute('data-ex'));
    }); });
    var sel = $('preset');
    PRESETS.forEach(function (p, i) { var o = document.createElement('option'); o.value = String(i); o.textContent = p[0]; sel.appendChild(o); });
    var oc = document.createElement('option'); oc.value = '-1'; oc.textContent = 'Custom values'; sel.appendChild(oc);
    function again(massOnly) { if (ui.mode === 'modes') doModes(true); else if (ui.mode === 'result' && !massOnly) doSolve(); }   // a result on screen follows the new values; density plays no part in the static one
    sel.addEventListener('change', function () { var p = PRESETS[+sel.value]; if (p) { cfg.E = p[1]; cfg.A = p[2]; cfg.I = p[3]; cfg.rho = p[4]; cfg.rhoSet = true; cfg.h = p[6]; cfg.hSet = true; cfg.al = p[7]; save(); syncAll(); again(); } });
    [['inE', 'E'], ['inA', 'A'], ['inI', 'I'], ['inRho', 'rho'], ['inH', 'h'], ['inAl', 'al']].forEach(function (q) {
      $(q[0]).addEventListener('change', function () { var v = parseFloat(this.value); if (v > 0 && isFinite(v)) { cfg[q[1]] = v; if (q[1] === 'rho') cfg.rhoSet = true; if (q[1] === 'h') cfg.hSet = true; save(); } syncAll(); if (v > 0 && isFinite(v)) again(q[1] === 'rho'); });
    });
    $('swSea').addEventListener('change', function () { cfg.sea.on = this.checked; seaChanged(); });
    $('swStretch').addEventListener('change', function () { cfg.sea.stretch = this.checked; seaChanged(); });
    $('seaDir').addEventListener('change', function () { cfg.sea.dir = +this.value < 0 ? -1 : 1; seaChanged(); });
    SEAIN.forEach(function (d) { $(d[0]).addEventListener('change', function () { var v = parseFloat(this.value), bad = d[1] === 'swl' && !(v > cfg.sea.bed) ? 'The water level must lie above the sea bed.' : d[1] === 'bed' && !(v < cfg.sea.swl) ? 'The sea bed must lie below the water level.' : '';
      if (!isFinite(v) || bad) { syncAll(); if (bad && isFinite(v)) toast(bad, null, null, 'warn', 5000); return; }   // the box goes back, and nothing is solved again
      cfg.sea[d[1]] = v / d[2]; seaChanged(); }); });
    $('swAsk').addEventListener('change', function () { cfg.askFit = this.checked; save(); });
    $('swSnap').addEventListener('change', function () { setSnap(this.checked); });
    $('selGrid').addEventListener('change', function () { var v = parseFloat(this.value); if (v > 0) { cfg.grid = v; save(); syncAll(); draw(); } });
    $('bClear').addEventListener('click', function () {
      if (this.textContent.indexOf('again') < 0) { this.textContent = 'Tap again to clear everything'; return; }
      clearAll();
    });
    $('bClearAll').addEventListener('click', function () {
      if (!(S.prims.length + S.supports.length + S.ploads.length + S.dloads.length)) { disarmClear(); toast('Nothing to clear.'); return; }
      if (!armClear) { this.textContent = 'Tap again to clear'; this.classList.add('on'); armAt = Date.now(); armClear = setTimeout(disarmClear, 3500); return; }
      if (Date.now() - armAt < 400) return;   // a double tap is one tap made twice, not a yes
      disarmClear(); clearAll();
    });
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
    /* The strip above the controls hides or shows them on all three screens; the list that picks the result, or the mode, stays (app.css).
       The choice is kept for the next visit. */
    var bo = $('bOpts');
    var showOpts = function (show) {
      $('app').classList.toggle('noopts', !show); bo.setAttribute('aria-expanded', show ? 'true' : 'false');
      bo.lastChild.textContent = show ? 'Hide controls' : 'Show controls';
    };
    bo.addEventListener('click', function () {
      var show = $('app').classList.contains('noopts'), a = document.activeElement;
      if (!show && a && a !== bo && a.blur) a.blur();   // a box being typed in is not left open, with its keyboard, behind hidden controls
      showOpts(show);
      try { localStorage.setItem(OPTSKEY, show ? '1' : '0'); } catch (e) { /* storage may be off */ }
      /* each screen sizes its own canvas to the new room at once, so no frame is drawn stretched */
      try { window.dispatchEvent(new Event('resize')); } catch (e) { resize(); }
    });
    try { if (localStorage.getItem(OPTSKEY) === '0') showOpts(false); } catch (e) { /* storage may be off */ }
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)'), f = function () { palette(); draw(); };
      if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
    }
  }
  function showError(msg) {
    var d = $('err'); if (!d) { d = document.createElement('div'); d.id = 'err'; document.body.appendChild(d); d.addEventListener('click', function () { d.hidden = true; }); }
    d.textContent = 'Something went wrong in the app: ' + msg + ' (tap to hide)'; d.hidden = false;
  }
  window.addEventListener('error', function (e) { showError(e && e.message ? e.message : 'unknown error'); });
  function init() {
    cv = $('cv'); stage = $('stage'); ctx = cv.getContext('2d');
    palette(); load(); bind(); setMode('draw');
    if (window.requestAnimationFrame) window.requestAnimationFrame(resize);
    setTimeout(resize, 60); setTimeout(resize, 400);
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { showError(err && err.message); }
  /* An outline from a photo joins the sketch as members: o = { pts: [[x, y], ...] in metres, sweep: [...] }, side k from pts[k] to the next
     point and back to the first at the end; sweep 0 is a straight side, any other value the angle an arc turns through, anticlockwise when
     positive. It lands to the right of what is already drawn. Returns how many members it added. */
  function addOutline(o) {
    if (!o || !o.pts || o.pts.length < 2) return 0;
    if (ui.pending) applyPending(ui.pending.guess);   // a stroke that still waits for its answer is kept, as on leaving Draw
    var b = bounds(), n = o.pts.length, x1 = -Infinity, dx = 0, dy = 0, arr = [], k, P;
    if (b) {
      o.pts.forEach(function (p) { if (p[0] > x1) x1 = p[0]; });
      dx = Math.ceil((b.x1 + Math.max(cfg.grid, 0.2 * Math.max(x1, b.x1 - b.x0))) / cfg.grid) * cfg.grid; dy = Math.round(b.y0 / cfg.grid) * cfg.grid;
    }
    P = o.pts.map(function (p) { return [p[0] + dx, p[1] + dy]; });
    if (n === 2 && Math.abs(Math.abs(o.sweep[0]) - Math.PI) < 1e-6 && Math.abs(o.sweep[0] - o.sweep[1]) < 1e-6) {
      var C = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], R = FEM.dist(P[0], P[1]) / 2;
      if (R > 1e-6) arr.push({ kind: 'circle', pts: FEM.circlePts(C, R, 64, Math.atan2(P[0][1] - C[1], P[0][0] - C[0])), closed: true, c: C, r: R });
    } else for (k = 0; k < n; k++) {
      var A = P[k], B = P[(k + 1) % n], arc = o.sweep[k] ? FEM.arcThrough([A[0], A[1]], [B[0], B[1]], o.sweep[k]) : null;
      if (FEM.dist(A, B) < 1e-6) continue;
      arr.push(arc ? { kind: 'arc', pts: arc.pts, closed: false, c: arc.c, r: arc.r } : { kind: 'line', pts: [[A[0], A[1]], [B[0], B[1]]], closed: false });
    }
    if (!arr.length) return 0;
    closeSheets();
    commit(function () { arr.forEach(function (pr) { pr.id = S.nextId++; S.prims.push(pr); }); });
    setMode('draw'); zoomFit(); draw();
    toast('Photo outline added as ' + (arr.length === 1 ? '1 member' : arr.length + ' members') + '. Now set supports and loads.', 'Undo', doUndo, '', 6000);
    return arr.length;
  }
  window.FEMSketch = { menuTab: menuTab, elements: elements2, state: function () { return S; }, ui: ui, view: view, cfg: cfg, FEM: FEM, resume: runModes, example: loadExample, fields: FIELDS, draw: draw,
    x: { model: modelNow, show: showState, addStress: addStress, live: function () { return LIVE.map(function (f) { return f.id; }); }, toast: toast, hideToast: hideToast, fmtU: fmtU, fmtF: function (v, id) { return fmtF(v, fieldOf(id)); }, solve: doSolve, sync: syncAll, addOutline: addOutline, places: places, go: go,
         scaleTo: function (top, diag) { if (top > 0) { ui.scale = niceNear(Math.max(1e-6, 0.13 * Math.max(diag, 1e-9) / top)); $('resScale').textContent = 'shown ×' + trim(ui.scale, 2); } } } };
  if (window.__PWA__) {
    var ob = $('offBox'), os = $('offState');
    if (ob) ob.hidden = false;
    var say = function (t) { if (os) os.textContent = t; };
    if ('serviceWorker' in navigator && window.top === window.self) {
      say('Saving a copy on this device...');
      navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; })
        .then(function () { say('A copy is saved on this device, so the app also opens with no connection.'); })
        .catch(function () { say('This browser could not save a copy here, so the app needs a connection to open.'); });
    } else say('This browser cannot save a copy here, so the app needs a connection to open.');
  }
})();
