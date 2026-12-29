/* FEM Sketch 3D: the ready-made floater. Turn it by touch, add supports and loads, solve, and see the deformed shape over the original.
   Needs FEM3 (core3d.js) and the page of the 2D app around it. It adds its own canvas and controls and leaves the 2D app as it is. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || typeof FEM3 === 'undefined') return;
  var PI = Math.PI, KEY = 'femmobile3d.v1', GEO = FEM3.GEO, MAXPIX = 760000, AZ0 = -0.62, EL0 = 0.44, INS = 0x4000, CEPS = 1e-4;
  function $(id) { return document.getElementById(id); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function trim(v, d) { return (+v.toFixed(d)).toString(); }
  function z3(v) { return Math.abs(v) < 5e-4 ? '0' : f3(v); }   // for the result tables: below half a thousandth of the unit is shown as 0
  function f3(v) { var a = Math.abs(v); if (a < 1e-9) return '0'; return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a >= 0.01 ? v.toFixed(3) : a >= 0.001 ? v.toFixed(4) : v.toExponential(1); }
  function grp(v) { return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var SUP = {
    pin: { name: 'Fixed (pin)', fix: [1, 1, 1, 0, 0, 0] },
    clamp: { name: 'Clamp', fix: [1, 1, 1, 1, 1, 1] },
    roller: { name: 'Roller', fix: [0, 0, 1, 0, 0, 0] },
    hold: { name: 'Sideways hold', fix: [1, 1, 0, 0, 0, 1] },
    water: { name: 'Water spring' },
    moor: { name: 'Mooring spring' }
  };
  var AX = ['X', 'Y', 'Z'], UNIT = { F: 'MN', M: 'MN·m', q: 'kN/m', p: 'kPa' }, KIND = { F: 'Force', M: 'Moment', q: 'Line load', p: 'Pressure' }, RHO_AIR = 1.225;
  var TOPSIDE = 2254, DRAFT0 = 20;   // tower and turbine 1,263 t + 991 t (published); design draft 20 m
  var TOWER = 'c0:6', THRUST = 2.5, ARM = 135, MOOR = 25e3;   // a mooring spring holds its point sideways with 25 kN/m, as on the floater of plates and cells
  var NAME3 = '3D Floater [beam]';   // its name in every menu: the same floater as the plates and cells one, as beams
  /* where a water spring sits on its column: the node half way up the pontoons, where they join the column, the same on every floater.
     Its height changes nothing in how the floater bobs or tilts, only where its force goes into the hull. */
  var WATERAT = ':1';
  var CASES = {
    thrust: { name: 'Thrust, afloat', supports: [['c0:1', 'water'], ['c1:1', 'water'], ['c2:1', 'water'], ['c3:1', 'water'], ['c1:2', 'moor'], ['c2:2', 'moor'], ['c3:2', 'moor']],
      loads: [{ key: TOWER, kind: 'F', axis: 0, val: THRUST }, { key: TOWER, kind: 'M', axis: 1, val: Math.round(THRUST * ARM) }], gravity: false },
    blocks: { name: 'Dry, on keel blocks', supports: [['c1:0', 'roller'], ['c2:0', 'roller'], ['c3:0', 'roller'], ['c1:0', 'hold']], loads: [], gravity: true },
    waves: { name: 'Afloat in waves', supports: [], loads: [], gravity: true, water: true, wave: true },
    empty: { name: 'No supports or loads', supports: [], loads: [], gravity: false }
  };
  var STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  var AMPS = [0.25, 0.5, 1, 2, 4];
  var RAMP = [[44, 123, 182], [0, 166, 202], [72, 190, 120], [245, 200, 70], [215, 25, 28]], LUT = new Uint8Array(768);
  (function () {
    for (var i = 0; i < 256; i++) { var x = i / 255 * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(x)), f = x - k; for (var c = 0; c < 3; c++) LUT[3 * i + c] = Math.round(RAMP[k][c] + (RAMP[k + 1][c] - RAMP[k][c]) * f); }
  })();
  function rampCss(t) { var i = Math.round(clamp(t, 0, 1) * 255); return 'rgb(' + LUT[3 * i] + ',' + LUT[3 * i + 1] + ',' + LUT[3 * i + 2] + ')'; }

  /* materials to choose from: E and G in GPa, density in kg/m3, yield in MPa */
  var MATS = { steel: { name: 'Steel S355', E: 200, G: 79.3, rho: 7850, fy: 355 }, alu: { name: 'Aluminium 5083', E: 70, G: 26.3, rho: 2660, fy: 215 } };
  /* the four groups of members; each has its own wall, material and inside parts */
  var GROUPS = [['cc', 'Centre column', 'the centre column'], ['oc', 'Outer columns', 'one outer column'], ['pon', 'Pontoons', 'one pontoon'], ['st', 'Struts', 'one strut']];
  var LIM = { t: [5, 500], tSt: [3, 400], E: [1, 1000], G: [0.3, 500], rho: [100, 20000], fy: [10, 2000], nS: [0, 72], aS: [1, 2000], nB: [0, 12], tB: [3, 100] };
  var EXAMPLE = { t: 30, nS: 24, aS: 200, nB: 4, tB: 24 };   // a made-up layout that gives about the published steel mass
  function group0(t) { return { t: t, mat: 'steel', E: 200, G: 79.3, rho: 7850, fy: 355, nS: 0, aS: 100, nB: 0, tB: 12 }; }
  function opts0() { return { g: { cc: group0(50), oc: group0(50), pon: group0(50), st: group0(25) }, strut: 'beam', rigid: true }; }
  function matOf(a) { return a.mat === 'own' ? a : MATS[a.mat] || MATS.steel; }
  /* water round the hull: still-water pressure, weight balanced by ballast or by the draft, and a linear wave */
  function water0() { return { on: false, how: 'draft', draft: DRAFT0, ballast: 14500, top: TOPSIDE, rho: 1025, wave: false, H: 6, T: 10, h: 200, dir: 0, phase: 0, CD: 1, CM: 2 }; }
  var WLIM = { draft: [1, 34.9], ballast: [0, 1e6], top: [0, 1e5], rho: [900, 1100], H: [0.01, 40], T: [1, 40], h: [5, 5000], dir: [-360, 360], phase: [-360, 360], CD: [0, 5], CM: [0, 5] };
  function defaults() {
    var s = { v: 1, open: false, opts: opts0(), supports: [], loads: [], dloads: [], floads: [], gravity: false, water: water0(), az: AZ0, el: EL0, mesh: false, unitU: 'mm', unitS: 'MPa', nm: FEMCount.START['3d'], clip: { on: false, axis: 1, pos: 0, sgn: 1 } };
    setCase(s, 'thrust'); return s;
  }
  function setCase(s, id) {
    var c = CASES[id];
    s.supports = c.supports.map(function (q) { return { key: q[0], type: q[1] }; });
    s.loads = c.loads.map(function (q) { return { key: q.key, kind: q.kind, axis: q.axis, val: q.val }; });
    s.dloads = []; s.floads = []; s.gravity = c.gravity;
    if (!s.water) s.water = water0();
    s.water.on = !!c.water; s.water.wave = !!c.wave;
    if (c.water) { s.water.how = 'draft'; s.water.draft = DRAFT0; }
  }
  var S = defaults();
  var ui = { wMore: false, on: false, grp: 'cc', mode: 'view', sup: 'pin', kind: 'F', axis: 0, sign: 1, vec: [1, 1, 0], useVec: false, wat: null, val: { F: 2.5, M: 100, q: 50, p: 1 }, pw: false, wvec: [1, 0, 0], sel3: { on: 'p', way: 'tap', L: { p: [], m: [], f: [] } }, box3: null, rm: { way: 'tap', what: 'both', items: null, src: '' }, result: null, fit: null, elastic: false, scale: 1, anim: 1,
    modes: null, modeIx: 0, amp: 1, field: 'u', ss: null, sc: null, ranges: {}, pin: null, pinAt: -1, pinBox: null, look: null, uLo: 0, maxShown: 0, maxNode: -1, maxNodeDisp: 0, lastAdd: null };
  var cam = { az: S.az, el: S.el, s: 4, ox: 0, oy: 0, fitted: false, auto: true };
  var cv, ov, rctx, ctx, stage, cw = 0, ch = 0, rs = 1, rd = 1, os = 1, soft = false, bw = 0, bh = 0, img = null, zb = null, idb = null, pal, brand0 = '', PIC = window.FEMDraw;   // PIC: the picture and its depth, drawn by draw3.js for both 3D screens
  var M = null, SK = null, keyIx = Object.create(null), memIx = Object.create(null), fIx = Object.create(null), nV = 0, W0 = null, W1 = null, D = null, T = null, X0 = null, Y0 = null, Z0 = null, X1 = null, Y1 = null, Z1 = null, XS = null, YS = null, C = null, CL = false, BB = [[0, 0], [0, 0], [0, 0]];
  var toastTimer = null, raf = 0, animT0 = 0, saveTimer = null, ptrs = {}, gest = null, paused = false, calm = false, busy = false, bgJob = null, glyphCol = null;
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  /* a load's direction: a vector of its own (kept with a positive value), or a sign along one axis */
  function vecOk(d) { return Array.isArray(d) && d.length === 3 && d.every(function (v) { return isFinite(+v) && Math.abs(+v) <= 1e6; }) && Math.hypot(+d[0], +d[1], +d[2]) > 1e-9; }
  function withVec(q, d) { if (vecOk(d) && q.val > 0) q.d = [+d[0], +d[1], +d[2]]; return q; }
  function ldir(q) { if (q.d) { var l = Math.hypot(q.d[0], q.d[1], q.d[2]); return [q.d[0] / l, q.d[1] / l, q.d[2] / l]; } var e = [0, 0, 0]; e[q.axis] = q.val < 0 ? -1 : 1; return e; }
  function vtxt(d) { return '(' + d.map(function (v) { return trim(v, 3); }).join(', ') + ')'; }
  function dirText(q) { return q.d ? 'along ' + vtxt(q.d) : 'along ' + (q.val < 0 ? '−' : '+') + AX[q.axis]; }
  function compText(q, unit) { var e = ldir(q), v = Math.abs(q.val); return AX.map(function (a, i) { return a + ' ' + f3(v * e[i]); }).join(', ') + ' ' + unit; }
  function clock() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  /* a real material has G between E/3 and E/2 (Poisson's ratio 0.5 to 0) */
  function gOk(E, G) { return G >= E / 3 - 1e-9 && G <= E / 2 + 1e-9; }
  function gFor(E) { return +(E * 79.3 / 200).toFixed(2); }

  /* ---------- saved state ---------- */
  function save() { try { S.az = cam.az; S.el = cam.el; localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage may be off */ } }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
  function num(v, lo, hi, dflt) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : dflt; }
  function cleanOpts(o) {
    var out = opts0(); o = o || {};
    if (o.g && typeof o.g === 'object') {
      GROUPS.forEach(function (q) {
        var a = o.g[q[0]] || {}, c = out.g[q[0]], st = q[0] === 'st', tl = st ? LIM.tSt : LIM.t;
        c.t = num(a.t, tl[0], tl[1], c.t);
        ['E', 'G', 'rho', 'fy', 'aS', 'tB'].forEach(function (k) { c[k] = num(a[k], LIM[k][0], LIM[k][1], c[k]); });
        if (!gOk(c.E, c.G)) c.G = gFor(c.E);
        c.mat = a.mat === 'own' || (typeof a.mat === 'string' && has(MATS, a.mat)) ? a.mat : 'steel';
        if (!st) { c.nS = Math.round(num(a.nS, LIM.nS[0], LIM.nS[1], 0)); if (c.nS > 0 && c.nS < 3) c.nS = 3; c.nB = Math.round(num(a.nB, LIM.nB[0], LIM.nB[1], 0)); }
      });
      out.strut = o.strut === 'bar' || o.strut === 'off' ? o.strut : 'beam';
    } else {   // saved by the earlier version: one wall for the hull, one for the struts, one material for all
      var tH = num(o.tHull, 5, 500, 50), tS = num(o.tStrut, 3, 400, 25), E = num(o.E, 1, 1000, 200), G = num(o.G, 0.3, 500, 79.3), rho = num(o.rho, 100, 20000, 7850);
      if (!gOk(E, G)) G = gFor(E);
      var own = !(E === 200 && G === 79.3 && rho === 7850);
      GROUPS.forEach(function (q) { var c = out.g[q[0]]; c.t = q[0] === 'st' ? tS : tH; if (own) { c.mat = 'own'; c.E = E; c.G = G; c.rho = rho; } });
      out.strut = o.struts === false ? 'off' : 'beam';
    }
    out.rigid = o.rigid !== false;
    return out;
  }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!d || d.v !== 1) return;
      S.opts = cleanOpts(d.opts);
      var c = d.clip || {};
      S.clip = { on: c.on === true, axis: c.axis === 0 || c.axis === 2 ? c.axis : 1, pos: num(c.pos, -200, 200, 0), sgn: c.sgn === -1 ? -1 : 1 };
      if (Array.isArray(d.supports)) S.supports = d.supports.filter(function (q) { return q && typeof q.key === 'string' && typeof q.type === 'string' && has(SUP, q.type) && (q.type !== 'water' || q.key.charAt(0) === 'c'); }).map(function (q) { return { key: q.type === 'water' ? q.key.split(':')[0] + WATERAT : q.key, type: q.type }; });
      if (Array.isArray(d.loads)) S.loads = d.loads.filter(function (q) { return q && typeof q.key === 'string' && (q.kind === 'F' || q.kind === 'M') && q.axis >= 0 && q.axis <= 2 && isFinite(+q.val) && Math.abs(+q.val) <= 1e6; }).map(function (q) { return withVec({ key: q.key, kind: q.kind, axis: q.axis | 0, val: +q.val }, q.d); });
      if (Array.isArray(d.dloads)) S.dloads = d.dloads.filter(function (q) { return q && typeof q.member === 'string' && q.axis >= 0 && q.axis <= 2 && isFinite(+q.val) && Math.abs(+q.val) <= 1e6; }).map(function (q) { return withVec({ member: q.member, axis: q.axis | 0, val: +q.val }, q.d); });
      if (Array.isArray(d.floads)) S.floads = d.floads.filter(function (q) { return q && typeof q.f === 'string' && isFinite(+q.val) && +q.val > 0 && +q.val <= 1e6 && (q.d === undefined || vecOk(q.d)); }).map(function (q) { var o = { f: q.f, val: +q.val }; if (q.d !== undefined) o.d = [+q.d[0], +q.d[1], +q.d[2]]; return o; });
      S.water = water0();
      if (d.water && typeof d.water === 'object') { var wq = d.water; S.water.on = wq.on === true; S.water.wave = wq.wave === true; S.water.how = wq.how === 'ballast' ? 'ballast' : 'draft'; Object.keys(WLIM).forEach(function (k) { S.water[k] = num(wq[k], WLIM[k][0], WLIM[k][1], S.water[k]); }); }
      S.unitU = FEMRange.unitOk('u', d.unitU); S.unitS = FEMRange.unitOk('s', d.unitS); S.nm = FEMCount.clean(d.nm, '3d');
      S.gravity = !!d.gravity; S.open = !!d.open; S.mesh = !!d.mesh; S.az = num(d.az, -1e3, 1e3, S.az); S.el = num(d.el, -1.5, 1.5, S.el);
      cam.az = S.az; cam.el = S.el;
    } catch (e) { /* start fresh */ }
  }

  /* ---------- the model and its drawing surface ---------- */
  var MODE_STRUT = 2;   // for vibration modes every strut piece is cut in this many, so that the struts' second bending shapes are right to about a part in a thousand
  function floaterOpts(nStrut) {
    var o = S.opts, g = {};
    GROUPS.forEach(function (q) { var a = o.g[q[0]], m = matOf(a); g[q[0]] = { t: a.t / 1000, E: m.E * 1e9, G: m.G * 1e9, rho: m.rho, nS: a.nS, aS: a.aS / 1e4, nB: a.nB, tB: a.tB / 1000 }; });
    return { g: g, strut: o.strut, rigid: o.rigid, nStrut: nStrut };
  }
  function gKey(m) { return m.type === 'col' ? (m.idx ? 'oc' : 'cc') : m.type === 'pon' ? 'pon' : 'st'; }
  /* the section plane: what lies on its far side is not drawn. It cuts the material, so the cut stays with the hull when it deforms. */
  function setClip() {
    var c = S.clip, a = c.axis, i;
    c.pos = clamp(c.pos, BB[a][0], BB[a][1]);
    CL = !!c.on; if (!CL || !C) return;
    for (i = 0; i < nV; i++) C[i] = c.sgn * (W0[3 * i + a] - c.pos);
  }
  /* the vibration modes being worked out on the second thread are for a floater that is no longer the one on screen */
  function stopModes() {
    if (!bgJob) return;
    bgJob.stop(); bgJob = null; busy = false;
    var t = $('toast3'); if (t && !t.hidden && /^Working out/.test(t.textContent)) hideToast();
  }
  function remodel() {
    stopModes(); lookBack();
    var o = S.opts, i, n0 = S.supports.length + S.loads.length + S.dloads.length + S.floads.length;
    M = FEM3.floater(floaterOpts());
    SK = FEM3.skin(M); keyIx = Object.create(null); memIx = Object.create(null);
    M.nodes.forEach(function (n, k) { keyIx[n.key] = k; });
    M.members.forEach(function (m) { memIx[m.key] = m.id; });
    S.supports = S.supports.filter(function (q) { return keyIx[q.key] !== undefined; });
    S.loads = S.loads.filter(function (q) { return keyIx[q.key] !== undefined; });
    S.dloads = S.dloads.filter(function (q) { return memIx[q.member] !== undefined; });
    /* each face of the hull is named by its member, its kind and its place among them, so a pressure on it keeps its face when the model is made again */
    fIx = Object.create(null); var seen = {};
    SK.faces.forEach(function (f, k) { var mk = (M.members[f.member] || {}).key + '/' + f.kind, j = seen[mk] = (seen[mk] || 0) + 1; f.key = mk + '/' + j; fIx[f.key] = k; f.g = FEM3.faceGeo(SK, f); });
    S.floads = S.floads.filter(function (q) { return fIx[q.f] !== undefined; });
    var L3 = ui.sel3.L; L3.p = L3.p.filter(function (k) { return keyIx[k] !== undefined; }); L3.m = L3.m.filter(function (k) { return memIx[k] !== undefined; }); L3.f = L3.f.filter(function (k) { return fIx[k] !== undefined; });
    nV = SK.V.length; W0 = new Float64Array(3 * nV); W1 = new Float64Array(3 * nV); T = new Float32Array(nV);
    X0 = new Float32Array(nV); Y0 = new Float32Array(nV); Z0 = new Float32Array(nV); X1 = new Float32Array(nV); Y1 = new Float32Array(nV); Z1 = new Float32Array(nV);
    for (i = 0; i < nV; i++) { W0[3 * i] = SK.V[i][0]; W0[3 * i + 1] = SK.V[i][1]; W0[3 * i + 2] = SK.V[i][2]; }
    BB = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
    SK.faces.forEach(function (f) { f.v.forEach(function (v) { for (var a = 0; a < 3; a++) { var w = SK.V[v][a]; if (w < BB[a][0]) BB[a][0] = w; if (w > BB[a][1]) BB[a][1] = w; } }); });
    BB = BB.map(function (q) { return [Math.floor(q[0] * 4) / 4, Math.ceil(q[1] * 4) / 4]; });
    C = new Float32Array(nV); setClip();
    SK.faces.forEach(function (f) {
      var z = 0; f.v.forEach(function (v) { z += SK.V[v][2]; }); z /= f.v.length; f.zc = z; f.wet = z < -0.01;
      f.oid = f.kind === 'bulk' ? 2000 + f.member : f.kind === 'deck' ? 1000 : f.kind === 'keel' ? 1001 : f.kind === 'side' ? 1010 + f.member : f.kind === 'cap' ? 200 + 2 * f.member + (z > 0 ? 1 : 0) : 100 + f.member;
    });
    ui.result = null; ui.modes = null; D = null; ui.pin = ui.pinBox = null; ui.pinAt = -1;
    return n0 - (S.supports.length + S.loads.length + S.dloads.length + S.floads.length);
  }
  function setWet() { var zw = S.water.on && ui.wat ? ui.wat.zwl : S.water.on ? GEO.zk + S.water.draft : 0; SK.faces.forEach(function (f) { f.wet = f.zc < zw - 0.01; }); }
  function applyCase() {
    M.supports = S.supports.map(function (q) {
      var n = keyIx[q.key];
      if (q.type === 'water') return { n: n, type: 'water', k: [0, 0, FEM3.waterSpring(+q.key.charAt(1)), 0, 0, 0] };
      if (q.type === 'moor') return { n: n, type: 'moor', k: [MOOR, MOOR, 0, 0, 0, 0] };
      return { n: n, type: q.type, fix: SUP[q.type].fix };
    });
    M.loads = S.loads.map(function (q) { var f = [0, 0, 0, 0, 0, 0], e = ldir(q), o = q.kind === 'M' ? 3 : 0; for (var a = 0; a < 3; a++) f[o + a] = Math.abs(q.val) * e[a] * 1e6; return { n: keyIx[q.key], f: f }; });
    M.dloads = S.dloads.map(function (q) { var e = ldir(q), v = Math.abs(q.val) * 1e3; return { member: memIx[q.member], w: [v * e[0], v * e[1], v * e[2]] }; });
    M.gravity = S.gravity ? 9.81 : 0;
    M.eloads = []; M.masses = []; M.relief = false; ui.wat = null;
    if (S.water.on) {
      var w = waterState(); if (w.err) return w.err;
      var wl = FEM3.waterLoads(M, { rho: S.water.rho, g: 9.81, zwl: w.zwl, still: true, wave: S.water.wave ? { H: S.water.H, T: S.water.T, h: S.water.h, dir: S.water.dir, phase: S.water.phase } : null, CD: S.water.CD, CM: S.water.CM });
      M.loads = M.loads.concat(wl.loads); M.eloads = wl.eloads; M.masses = w.masses; M.gravity = 9.81;
      M.relief = !S.supports.length;
      w.parts = wl.parts; w.wave = wl.wave; ui.wat = w;
    }
    if (S.floads.length) {   // pressure and wind on faces of the hull, passed to the members they belong to
      var fl = FEM3.faceLoads(M, SK, S.floads.map(function (q) { return { face: fIx[q.f], p: q.val * 1e3, d: q.d || null }; }));
      M.loads = M.loads.concat(fl.loads); M.eloads = M.eloads.concat(fl.eloads);
    }
    return null;
  }
  /* the floater in the water: where the waterline is, the ballast that balances it, and the masses (topside on the centre column, ballast spread along the pontoons) */
  function ballastNodes() {
    var per = {}, L = 0, P = FEM3.prep(M);
    M.members.forEach(function (m) { if (m.type !== 'pon') return; m.elems.forEach(function (ei) { var el = M.elems[ei], l = P[ei].L; L += l; per[el.a] = (per[el.a] || 0) + l / 2; per[el.b] = (per[el.b] || 0) + l / 2; }); });
    return Object.keys(per).map(function (n) { return { n: +n, share: per[n] / L }; });
  }
  function waterState() {
    var W = S.water, g = 9.81, steel = FEM3.steelMass(M), top = W.top * 1000, zwl, ballast, B;
    if (W.how === 'draft') {
      zwl = GEO.zk + W.draft; B = FEM3.buoyancy(M, zwl, W.rho, g); ballast = B / g - steel - top;
      if (ballast < 0) { var z0 = FEM3.waterlineFor(M, (steel + top) * g, W.rho, g); return { err: 'At ' + trim(W.draft, 2) + ' m draft the hull and topside weigh more than the water they push away. With no ballast it floats at ' + (z0 === null ? 'more than the full height' : trim(z0 - GEO.zk, 2) + ' m') + '. Make the draft deeper or the topside lighter.' }; }
    } else {
      ballast = W.ballast * 1000; zwl = FEM3.waterlineFor(M, (steel + top + ballast) * g, W.rho, g);
      if (zwl === null) return { err: 'With this ballast and topside the floater weighs more than all the water the hull can push away, so it would sink. Take some ballast out.' };
      B = FEM3.buoyancy(M, zwl, W.rho, g);
    }
    var masses = [{ n: keyIx[TOWER], m: top }];
    if (ballast > 0) ballastNodes().forEach(function (q) { masses.push({ n: q.n, m: ballast * q.share }); });
    return { zwl: zwl, draft: zwl - GEO.zk, steel: steel, top: top, ballast: ballast, buoy: B, masses: masses };
  }
  /* supports or loads changed: the result goes, the vibration modes of the free hull stay */
  function changed() { rmCancel(); ui.result = null; D = null; if (ui.mode === 'result' || ui.mode === 'modes') ui.mode = 'view'; save(); sync(); draw(); }

  /* ---------- camera ---------- */
  function basis() {
    var ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
    return { r: [-sa, ca, 0], u: [-se * ca, -se * sa, ce], d: [ce * ca, ce * sa, se] };
  }
  function fitView() {
    if (!cw || !nV) return;
    var B = basis(), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, i;
    for (i = 0; i < nV; i++) {
      var x = W0[3 * i] * B.r[0] + W0[3 * i + 1] * B.r[1], y = W0[3 * i] * B.u[0] + W0[3 * i + 1] * B.u[1] + W0[3 * i + 2] * B.u[2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    cam.s = Math.max(0.2, Math.min((cw - 40) / (x1 - x0), (ch - 64) / (y1 - y0)));
    cam.ox = cw / 2 - cam.s * (x0 + x1) / 2; cam.oy = ch / 2 + cam.s * (y0 + y1) / 2; cam.fitted = true; cam.auto = true;
  }
  function zoomAt(x, y, k) {
    var s = clamp(cam.s * k, 0.3, 400); k = s / cam.s; cam.s = s; cam.auto = false;
    cam.ox = x - (x - cam.ox) * k; cam.oy = y - (y - cam.oy) * k;
  }
  function project(W, B, X, Y, Z) {
    var s = cam.s * rs, ox = cam.ox * rs, oy = cam.oy * rs, r = B.r, u = B.u, d = B.d;
    for (var i = 0, j = 0; i < nV; i++, j += 3) {
      var x = W[j], y = W[j + 1], z = W[j + 2];
      X[i] = ox + s * (x * r[0] + y * r[1]); Y[i] = oy - s * (x * u[0] + y * u[1] + z * u[2]); Z[i] = x * d[0] + y * d[1] + z * d[2];
    }
  }

  /* ---------- drawing: the picture (draw3.js), then labels and symbols on top ---------- */
  function palette() {
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    pal = dark ? { dry: [168, 175, 188], wet: [58, 128, 212], inner: [112, 104, 92], bulk: [188, 158, 96], stiff: [226, 204, 150], ghost: [64, 72, 88], text: '#9aa3b2', strong: '#e6e8ec', accent: '#5b8dff', sup: '#2dd4bf', load: '#f87171', halo: '#0e1116', node: '#e6e8ec' }
      : { dry: [205, 210, 218], wet: [66, 142, 224], inner: [170, 160, 142], bulk: [226, 196, 128], stiff: [112, 90, 52], ghost: [208, 213, 221], text: '#6b7280', strong: '#111827', accent: '#2563eb', sup: '#0f766e', load: '#dc2626', halo: '#f6f7f9', node: '#ffffff' };
  }
  /* style: 0 plain (blue under water, grey above), 1 ghost of the original shape, 2 coloured by movement.
     With a section plane the hull is open: the inside of its wall is drawn too, in its own colour, with the bulkheads and stiffeners. */
  function raster(W, X, Y, Z, B, style) {
    var d = B.d, lx = 0.3 * B.r[0] + 0.6 * B.u[0] + 0.74 * d[0], ly = 0.3 * B.r[1] + 0.6 * B.u[1] + 0.74 * d[1], lz = 0.3 * B.r[2] + 0.6 * B.u[2] + 0.74 * d[2];
    var alpha = S.mesh && !CL ? (style === 1 ? 46 : 92) : 255, faces = SK.faces, i, q, n, tone = style === 2;
    PIC.clip(CL ? C : null, CEPS);
    for (i = 0; i < faces.length; i++) {
      var f = faces[i], v = f.v, nx = 0, ny = 0, nz = 0, plate = f.kind === 'bulk'; n = v.length;
      if (plate && !CL) continue;
      for (q = 0; q < n; q++) { var a = 3 * v[q], b = 3 * v[(q + 1) % n]; nx += (W[a + 1] - W[b + 1]) * (W[a + 2] + W[b + 2]); ny += (W[a + 2] - W[b + 2]) * (W[a] + W[b]); nz += (W[a] - W[b]) * (W[a + 1] + W[b + 1]); }
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!(nl > 0)) continue;
      var back = nx * d[0] + ny * d[1] + nz * d[2] <= 0;
      if (back && !CL) continue;
      var lit = (nx * lx + ny * ly + nz * lz) / nl; if (back) lit = -lit;
      var sh = 0.56 + 0.44 * Math.max(0, lit), c = style === 1 ? pal.ghost : plate ? pal.bulk : back ? pal.inner : f.wet ? pal.wet : pal.dry, v0 = v[0], id = back && !plate ? f.oid | INS : f.oid;
      if (style === 1) sh = (back || plate ? 0.8 : 0.86) + 0.14 * sh; else if (style === 2 && (back || plate)) sh *= 0.82;
      if (tone) PIC.toned(LUT, sh, alpha, id); else PIC.flat(c[0] * sh, c[1] * sh, c[2] * sh, alpha, id);
      for (q = 1; q < n - 1; q++) PIC.tri(X, Y, Z, v0, v[q], v[q + 1], T, v0, v[q], v[q + 1]);
    }
    var L = SK.lines;
    for (i = 0; i < L.length; i++) {
      var inn = !!L[i].inner; if (inn && !CL) continue;
      var p = L[i].v[0], p2 = L[i].v[1], dx = X[p2] - X[p], dy = Y[p2] - Y[p], dl = Math.sqrt(dx * dx + dy * dy); if (!(dl > 1e-6)) continue;
      var hw = Math.max((inn ? 0.6 : 0.8) * rs, L[i].w / 2 * cam.s * rs), cs = style === 1 ? pal.ghost : inn ? pal.stiff : pal.dry, k9 = inn ? 1 : 0.9;
      var ox = -dy / dl * hw, oy = dx / dl * hw, lid = (inn ? 3000 : 300) + L[i].member, zo = inn ? 0 : 0.5;
      BXY[0][0] = X[p] + ox; BXY[1][0] = Y[p] + oy; BXY[0][1] = X[p] - ox; BXY[1][1] = Y[p] - oy; BXY[0][2] = X[p2] + ox; BXY[1][2] = Y[p2] + oy; BXY[0][3] = X[p2] - ox; BXY[1][3] = Y[p2] - oy;
      BXY[2][0] = BXY[2][1] = Z[p] + zo; BXY[2][2] = BXY[2][3] = Z[p2] + zo; BXY[3][0] = BXY[3][1] = T[p]; BXY[3][2] = BXY[3][3] = T[p2];
      if (CL) { BXY[4][0] = BXY[4][1] = C[p]; BXY[4][2] = BXY[4][3] = C[p2]; PIC.clip(BXY[4], CEPS); }
      if (tone) PIC.toned(LUT, 0.92, alpha, lid); else PIC.flat(cs[0] * k9, cs[1] * k9, cs[2] * k9, alpha, lid);
      PIC.tri(BXY[0], BXY[1], BXY[2], 0, 1, 2, BXY[3], 0, 1, 2); PIC.tri(BXY[0], BXY[1], BXY[2], 2, 1, 3, BXY[3], 2, 1, 3);
    }
  }
  var BXY = [0, 1, 2, 3, 4].map(function () { return new Float64Array(4); });   // the four corners of a member drawn as a band: x, y, depth, colour value, side of the section plane
  function showing() { return (ui.mode === 'result' && ui.result && D) || (ui.mode === 'modes' && ui.modes && D); }
  function draw() { if (raf || !ui.on) return; if (window.requestAnimationFrame) raf = window.requestAnimationFrame(frame); else raf = setTimeout(frame, 16); }
  function drawNow() { if (raf) { if (window.cancelAnimationFrame) window.cancelAnimationFrame(raf); else clearTimeout(raf); raf = 0; } frame(clock()); }
  function frame(now) {
    raf = 0; if (!ui.on || !img) return;
    now = now || clock();
    var more = !!FLY && flyStep(clock()), B = basis(), def = showing(), i, f = 1;
    if (def) {
      if (ui.mode === 'modes') { if (!calm) { f = Math.sin(2 * PI * (now - animT0) / 1700); more = true; } }
      else if (ui.anim < 1) { ui.anim = calm ? 1 : clamp((now - animT0) / 900, 0, 1); f = 1 - Math.pow(1 - ui.anim, 3); more = more || ui.anim < 1; }
    }
    PIC.clear();
    project(W0, B, X0, Y0, Z0);
    if (def) {
      raster(W0, X0, Y0, Z0, B, 1); PIC.outline(); PIC.marks(0.8, 0.8);
      PIC.layer();
      var k = f * (ui.mode === 'modes' ? ui.modes.size * 0.045 * ui.amp : ui.scale);
      for (i = 0; i < 3 * nV; i++) W1[i] = W0[i] + k * D[i];
      project(W1, B, X1, Y1, Z1);
      raster(W1, X1, Y1, Z1, B, 2); PIC.outline(); PIC.marks(0.55, 0.55);
      XS = X1; YS = Y1;
    } else { raster(W0, X0, Y0, Z0, B, 0); PIC.outline(); PIC.marks(0.55, 0.55); XS = X0; YS = Y0; }
    PIC.show(rctx);
    /* labels and symbols go on their own canvas at the full sharpness of the screen */
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ov.width, ov.height);
    ctx.setTransform(os, 0, 0, os, 0, 0);
    glyphCol = def ? pal.strong : pal.sup;
    overlays(B, def);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (more && !paused) draw();
  }
  function clipText() { return 'Section at ' + AX[S.clip.axis] + ' = ' + trim(S.clip.pos, 2) + ' m'; }
  function sx(v) { return XS[v] / rs; }
  function sy(v) { return YS[v] / rs; }
  function font(px, bold) { ctx.font = (bold ? '600 ' : '') + px + 'px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif'; }
  function label(txt, x, y, col, align) {
    font(12, true); ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = 3.5; ctx.strokeText(txt, x, y); ctx.fillStyle = col; ctx.fillText(txt, x, y);
  }
  function arrow(x0, y0, x1, y1, col, dbl, w) {
    var dx = x1 - x0, dy = y1 - y0, l = Math.sqrt(dx * dx + dy * dy); if (!(l > 0.5)) return; dx /= l; dy /= l;
    function head(x, y, sz) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * sz - dy * sz * 0.5, y - dy * sz + dx * sz * 0.5); ctx.lineTo(x - dx * sz + dy * sz * 0.5, y - dy * sz - dx * sz * 0.5); ctx.closePath(); ctx.fill(); }
    var hs = Math.min(10, l * 0.6);
    ctx.lineCap = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = (w || 2.4) + 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w || 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    head(x1, y1, hs); if (dbl) head(x1 - dx * hs * 0.8, y1 - dy * hs * 0.8, hs);
  }
  function sdirV(B, e) { return [e[0] * B.r[0] + e[1] * B.r[1] + e[2] * B.r[2], -(e[0] * B.u[0] + e[1] * B.u[1] + e[2] * B.u[2]), e[0] * B.d[0] + e[1] * B.d[1] + e[2] * B.d[2]]; }
  function waterTag() { var W = S.water; return 'Water ' + (W.how === 'draft' ? 'at ' + trim(W.draft, 2) + ' m draft' : 'with ' + grp(W.ballast) + ' t ballast') + (W.wave ? ', wave ' + trim(W.H, 2) + ' m, ' + trim(W.T, 2) + ' s' : '') + (S.supports.length ? '' : ', free'); }
  function sdir(B, axis, sign) { var e = [0, 0, 0]; e[axis] = sign; return [e[0] * B.r[0] + e[1] * B.r[1] + e[2] * B.r[2], -(e[0] * B.u[0] + e[1] * B.u[1] + e[2] * B.u[2]), e[0] * B.d[0] + e[1] * B.d[1] + e[2] * B.d[2]]; }
  /* a support drawn with its textbook symbol (FEMSym, the same on every screen), standing on the ground below its point: a pin, a
     clamp as a fixed support, a roller, a sideways hold as a guide that runs up and down, a water spring as a spring on two waves */
  var SYM = { pin: 'pin', clamp: 'fixed', roller: 'roller', hold: 'guide', water: 'water' };
  function glyph(type, x, y, B) {
    if (!SYM[type] || !window.FEMSym) return;
    var dn = B ? sdir(B, 2, -1) : [0, 1], L = Math.hypot(dn[0], dn[1]), dir = L > 0.3 ? [dn[0] / L, dn[1] / L] : [0, 1];   // seen from above, down is down the screen
    FEMSym.draw(ctx, SYM[type], x, y, { dir: dir, col: glyphCol || pal.sup, halo: pal.halo, bg: pal.halo });
  }
  /* a mooring spring: a spring from the wall of its column, at the height of its point, outward from the middle of the floater to a
     hatched mark of the sea bed, as on the floater of plates and cells */
  function moorSign(B, q, x0, y0) {
    if (!window.FEMSym) return;
    var nd = M.nodes[keyIx[q.key]], r = Math.hypot(nd.x, nd.y), u = r > 1e-6 ? [nd.x / r, nd.y / r, 0] : [1, 0, 0], col = q.key.charAt(0) === 'c' ? (q.key.charAt(1) === '0' ? GEO.rc : GEO.ro) : 0;
    var o = sdirV(B, u), d = Math.hypot(o[0], o[1]), x = x0 + cam.s * col * o[0], y = y0 + cam.s * col * o[1];
    FEMSym.draw(ctx, 'spring', x, y, { dir: d < 0.25 ? [1, 0] : [o[0] / d, o[1] / d], col: glyphCol || pal.sup, halo: pal.halo, bg: pal.halo });   // seen end on, it points to the right
  }
  /* true for a node on the side of the section plane that is taken away; its symbols are drawn faint */
  function cutNode(n) { var c = S.clip, q = M.nodes[n]; return CL && !!q && c.sgn * ((c.axis === 0 ? q.x : c.axis === 1 ? q.y : q.z) - c.pos) > 0.01; }
  function overlays(B, def) {
    var i, FAINT = 0.3, modes = ui.mode === 'modes', pick = ui.mode === 'support' || (ui.mode === 'load' && ui.kind !== 'p') || ui.mode === 'erase' || (ui.mode === 'select' && ui.sel3.on === 'p');
    /* the beam model: axes, rigid links, nodes */
    if (S.mesh || (ui.mode === 'load' && ui.kind === 'q') || (ui.mode === 'select' && ui.sel3.on === 'm')) {
      ctx.lineCap = 'round'; ctx.setLineDash([]);
      ctx.strokeStyle = pal.accent; ctx.lineWidth = S.mesh ? 2.2 : 3;
      SK.axes.forEach(function (a) { ctx.globalAlpha = (S.mesh ? 1 : 0.55) * (CL && a.v.every(function (v) { return C[v] > CEPS; }) ? FAINT : 1); ctx.beginPath(); ctx.moveTo(sx(a.v[0]), sy(a.v[0])); ctx.lineTo(sx(a.v[1]), sy(a.v[1])); ctx.lineTo(sx(a.v[2]), sy(a.v[2])); ctx.stroke(); });
      ctx.globalAlpha = 1;
      if (S.mesh) {
        ctx.strokeStyle = pal.text; ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
        SK.links.forEach(function (l) { ctx.globalAlpha = CL && l.v.every(function (v) { return C[v] > CEPS; }) ? FAINT : 1; ctx.beginPath(); ctx.moveTo(sx(l.v[0]), sy(l.v[0])); ctx.lineTo(sx(l.v[1]), sy(l.v[1])); ctx.stroke(); });
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
    }
    if (S.mesh || (pick && !(ui.mode === 'load' && ui.kind === 'q'))) {
      ctx.fillStyle = pal.node; ctx.strokeStyle = S.mesh ? pal.accent : pal.text; ctx.lineWidth = 1.4;
      for (i = 0; i < SK.nodeV.length; i++) { ctx.globalAlpha = cutNode(i) ? FAINT : 1; ctx.beginPath(); ctx.arc(sx(SK.nodeV[i]), sy(SK.nodeV[i]), 3.2, 0, 2 * PI); ctx.fill(); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (!modes) {
      /* supports */
      S.supports.forEach(function (q) { var v = SK.nodeV[keyIx[q.key]]; ctx.globalAlpha = cutNode(keyIx[q.key]) ? FAINT : 1; if (q.type === 'moor') moorSign(B, q, sx(v), sy(v)); else glyph(q.type, sx(v), sy(v), B); });
      ctx.globalAlpha = 1;
      /* line loads */
      S.dloads.forEach(function (q) {
        var id = memIx[q.member], sd = sdirV(B, ldir(q)), l = Math.hypot(sd[0], sd[1]), pts = [], mid;
        SK.axes.forEach(function (a) { if (a.member === id) { if (!pts.length) pts.push(a.v[0]); pts.push(a.v[1], a.v[2]); } });
        if (!pts.length) return; mid = pts[pts.length >> 1];
        ctx.globalAlpha = M.members[id].nodes.every(cutNode) ? FAINT : 1;
        if (l > 0.18) {
          var ux = sd[0] / l * 20, uy = sd[1] / l * 20;
          ctx.strokeStyle = pal.load; ctx.lineWidth = 1.6; ctx.beginPath(); pts.forEach(function (v, k) { if (k) ctx.lineTo(sx(v) - ux, sy(v) - uy); else ctx.moveTo(sx(v) - ux, sy(v) - uy); }); ctx.stroke();
          pts.forEach(function (v) { arrow(sx(v) - ux, sy(v) - uy, sx(v), sy(v), pal.load, false, 1.8); });
          label(f3(Math.abs(q.val)) + ' kN/m', sx(mid) - ux * 1.7, sy(mid) - uy * 1.7, pal.load);
        } else { pts.forEach(function (v) { ctx.fillStyle = pal.load; ctx.beginPath(); ctx.arc(sx(v), sy(v), 3, 0, 2 * PI); ctx.fill(); }); label(f3(Math.abs(q.val)) + ' kN/m ' + (q.d ? vtxt(q.d) : (q.val < 0 ? '−' : '+') + AX[q.axis]), sx(mid), sy(mid) - 14, pal.load); }
      });
      ctx.globalAlpha = 1;
      /* point loads */
      S.loads.forEach(function (q) {
        var v = SK.nodeV[keyIx[q.key]], x = sx(v), y = sy(v), sd = sdirV(B, ldir(q)), l = Math.hypot(sd[0], sd[1]), txt = f3(Math.abs(q.val)) + ' ' + UNIT[q.kind];
        ctx.globalAlpha = cutNode(keyIx[q.key]) ? FAINT : 1;
        if (l < 0.18) {
          ctx.strokeStyle = pal.halo; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * PI); ctx.stroke();
          ctx.strokeStyle = pal.load; ctx.fillStyle = pal.load; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * PI); ctx.stroke();
          if (sd[2] > 0) { ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 2 * PI); ctx.fill(); } else { ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke(); }
          label(txt + ' ' + (q.d ? vtxt(q.d) : (q.val < 0 ? '−' : '+') + AX[q.axis]), x, y - 18, pal.load); return;
        }
        var len = q.kind === 'M' ? 40 : 50, ux = sd[0] / l, uy = sd[1] / l;
        if (q.kind === 'M') { arrow(x, y, x + ux * len, y + uy * len, pal.load, true); label(txt, x + ux * (len + 8) + (ux < -0.3 ? -22 : ux > 0.3 ? 22 : 0), y + uy * (len + 10), pal.load); }
        else { arrow(x - ux * len, y - uy * len, x, y, pal.load, false); label(txt, x - ux * (len + 8) + (ux < -0.3 ? 20 : ux > 0.3 ? -20 : 0), y - uy * (len + 10), pal.load); }
      });
      ctx.globalAlpha = 1;
      /* pressure and wind on faces of the hull; loads that are alike are named once, with how many there are */
      if (S.floads.length) {
        var groups = {};
        S.floads.forEach(function (q) {
          var f = SK.faces[fIx[q.f]]; if (!f || cutFace(f)) return;
          var pr = windOn(q), none = q.d && !(pr > 0), shown = faceShown(f, B), c = f.g.c, cx = 0, cy = 0, k;
          f.v.forEach(function (v) { cx += sx(v) / f.v.length; cy += sy(v) / f.v.length; });
          ctx.beginPath(); f.v.forEach(function (v, j) { if (j) ctx.lineTo(sx(v), sy(v)); else ctx.moveTo(sx(v), sy(v)); }); ctx.closePath();
          if (none || !shown) { ctx.setLineDash([4, 4]); ctx.strokeStyle = pal.load; ctx.lineWidth = 1.2; ctx.globalAlpha = shown ? 1 : 0.5; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
          else { ctx.globalAlpha = 0.3; ctx.fillStyle = pal.load; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = pal.load; ctx.lineWidth = 1.6; ctx.stroke(); }
          var key = none ? 'none' : (q.d ? 'w' : 'p') + presTxt(q.val), g = groups[key] || (groups[key] = { txt: none ? 'no wind' : presTxt(q.val) + (q.d ? ' wind' : ''), xs: [], col: none ? pal.text : pal.load });
          if (none) { if (ui.mode === 'load') g.xs.push([cx, cy - 12]); return; }
          if (!shown) return;
          var sd = sdirV(B, [-f.g.n[0], -f.g.n[1], -f.g.n[2]]), l = Math.hypot(sd[0], sd[1]);
          if (l > 0.18) { var ux = sd[0] / l, uy = sd[1] / l; arrow(cx - ux * 30, cy - uy * 30, cx, cy, pal.load, false, 1.8); g.xs.push([cx - ux * 40, cy - uy * 42]); }
          else { ctx.fillStyle = pal.load; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 2 * PI); ctx.fill(); g.xs.push([cx, cy - 16]); }
        });
        Object.keys(groups).forEach(function (key) {
          var g = groups[key], n = g.xs.length, mx = 0, my = 0, best = null, bd = Infinity; if (!n) return;
          g.xs.forEach(function (q) { mx += q[0] / n; my += q[1] / n; });
          g.xs.forEach(function (q) { var d = Math.hypot(q[0] - mx, q[1] - my); if (d < bd) { bd = d; best = q; } });
          label(n > 1 ? g.txt + ', ' + n + ' faces' : g.txt, best[0], best[1], g.col);
        });
      }
      if (S.gravity || S.water.on) { arrow(18, 14, 18, 36, pal.load, false, 2); label(S.water.on ? 'Own weight, topside and ballast' : 'Own weight', 30, 25, pal.load, 'left'); }
      if (S.water.on) label(waterTag(), 30, 47, pal.load, 'left');
    }
    /* what is selected, in the accent colour, and the box being dragged */
    if (ui.mode === 'select' || ui.mode === 'support' || ui.mode === 'load') {
      var L3 = ui.sel3.L;
      ctx.strokeStyle = pal.accent; ctx.fillStyle = pal.accent; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      L3.f.forEach(function (k) { var f = SK.faces[fIx[k]]; if (!f || cutFace(f)) return; ctx.beginPath(); f.v.forEach(function (v, j) { if (j) ctx.lineTo(sx(v), sy(v)); else ctx.moveTo(sx(v), sy(v)); }); ctx.closePath(); ctx.globalAlpha = faceShown(f, B) ? (ui.mode === 'select' ? 0.32 : 0.16) : 0.08; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 1.6; ctx.stroke(); });
      L3.m.forEach(function (k) { var id = memIx[k]; ctx.lineWidth = 5; ctx.globalAlpha = 0.85; SK.axes.forEach(function (a) { if (a.member === id) { ctx.beginPath(); ctx.moveTo(sx(a.v[0]), sy(a.v[0])); ctx.lineTo(sx(a.v[1]), sy(a.v[1])); ctx.lineTo(sx(a.v[2]), sy(a.v[2])); ctx.stroke(); } }); ctx.globalAlpha = 1; });
      L3.p.forEach(function (k) { var v = SK.nodeV[keyIx[k]]; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(sx(v), sy(v), 8, 0, 2 * PI); ctx.stroke(); });
      if (ui.box3) { var b3 = ui.box3; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeRect(Math.min(b3[0], b3[2]), Math.min(b3[1], b3[3]), Math.abs(b3[2] - b3[0]), Math.abs(b3[3] - b3[1])); ctx.globalAlpha = 0.08; ctx.fillRect(Math.min(b3[0], b3[2]), Math.min(b3[1], b3[3]), Math.abs(b3[2] - b3[0]), Math.abs(b3[3] - b3[1])); ctx.globalAlpha = 1; ctx.setLineDash([]); }
    }
    if (ui.mode === 'erase') drawRm(B);
    ui.pinBox = null; if (def && ui.mode === 'result' && ui.peak && ui.pin) drawPin();
    /* the section plane: its outline round the model, and where it sits */
    if (CL) {
      var ca = S.clip.axis, c1 = (ca + 1) % 3, c2 = (ca + 2) % 3, pd = 1.5;
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.4; ctx.setLineDash([6, 5]); ctx.globalAlpha = 0.7; ctx.beginPath();
      [[BB[c1][0] - pd, BB[c2][0] - pd], [BB[c1][1] + pd, BB[c2][0] - pd], [BB[c1][1] + pd, BB[c2][1] + pd], [BB[c1][0] - pd, BB[c2][1] + pd]].forEach(function (q, k) {
        var p = [0, 0, 0]; p[ca] = S.clip.pos; p[c1] = q[0]; p[c2] = q[1];
        var x = cam.ox + cam.s * (p[0] * B.r[0] + p[1] * B.r[1]), y = cam.oy - cam.s * (p[0] * B.u[0] + p[1] * B.u[1] + p[2] * B.u[2]);
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      label(clipText(), cw / 2, 14, pal.accent);
    }
    /* axes in the corner */
    var cx = 30, cy = ch - 30, cols = ['#dc2626', '#16a34a', '#2563eb'];
    for (i = 0; i < 3; i++) { var a = sdir(B, i, 1); ctx.strokeStyle = cols[i]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + a[0] * 20, cy + a[1] * 20); ctx.stroke(); label(AX[i], cx + a[0] * 28, cy + a[1] * 28, cols[i]); }
    /* colour scale */
    if (def) {
      var w = !modes && ui.sc && ui.sc.f.signed ? 180 : 140, x0 = cw - w - 12, y0 = ch - 22, gr = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      for (i = 0; i <= 4; i++) gr.addColorStop(i / 4, rampCss(i / 4));
      ctx.fillStyle = gr; ctx.fillRect(x0, y0, w, 8);
      if (!modes && ui.sc) {   // a mark at an end says that some values lie beyond it and take its colour
        var fs = fieldOf(ui.field), sc = ui.sc, E = FEMRange.ends(sc), hiT = E.hi + (fs.signed ? '' : ' ' + sc.u), num = function (v) { return FEMRange.num(v * sc.k); };   // both ends of a signed stress and its 0 fill the bar: its unit stands in the title
        label(E.lo, x0, y0 - 9, pal.text, 'left'); label(hiT, x0 + w, y0 - 9, pal.text, 'right');
        if (E.zero >= 0 && FEMRange.zeroFits(ctx, E.lo, hiT, x0, w, x0 + w * E.zero)) label('0', x0 + w * E.zero, y0 - 9, pal.text, 'center');
        if (fs.id !== 'u' || sc.own) label((fs.id === 'u' ? 'Movement' : fs.name + (fs.signed ? ', ' + sc.u + ', plus in tension' : '')) + (sc.own ? ', range set by hand' : ''), x0 + w, y0 - 24, pal.text, 'right');
        if (sc.cut && ui.peak) label(fs.signed ? 'Lowest ' + num(sc.d[0]) + ', highest ' + num(sc.d[1]) : 'Highest ' + num(sc.d[1]) + ' ' + sc.u, x0 + w, y0 - 39, pal.text, 'right');   // the Auto range ends below the largest: what that is
      } else {
        label('0', x0, y0 - 9, pal.text, 'left');
        label(fPk(ui.modes.list[ui.modeIx].peak) + ' /\u221akg', x0 + w, y0 - 9, pal.text, 'right');   // for a mode: the largest movement of the shape at unit modal mass
      }
    }
  }

  /* ---------- the pin on the highest stress (see hotspot.js) ---------- */
  function pinSpot() {
    var i = ui.pin.i, a = XS[i] | 0, b = YS[i] | 0, z = (XS === X1 ? Z1 : Z0)[i];
    return { x: sx(i), y: sy(i), seen: a >= 0 && b >= 0 && a < bw && b < bh && !(CL && C[i] > CEPS) && z >= zb[b * bw + a] - ui.pin.deep };
  }
  function drawPin() {
    var q = pinSpot(), h = FEMHot.PINH, back = !!ui.look && ui.look.i === ui.pin.i, a = fmtR(ui.pin.v, 's'), b = FEMHot.words(back, q.seen, fieldOf(ui.field).signed ? 'largest' : 'highest'), w, x, y;
    if (q.x > -20 && q.x < cw + 20 && q.y > -5 && q.y < ch + 30) FEMHot.pin(ctx, q.x, q.y, q.seen, pal.strong, pal.halo);
    font(12, true); w = Math.max(ctx.measureText(a).width, ctx.measureText(b).width) / 2; x = clamp(q.x, 6 + w, cw - 6 - w); y = q.y - h - 30;
    if (y < 34) y = q.y + 14; y = clamp(y, 34, ch - 76);   // below the pin where there is no room above, and clear of the section's name and the colour scale
    label(a, x, y, pal.strong); label(b, x, y + 14, pal.strong); ui.pinBox = FEMHot.boxes([x - w, y - 8, x + w, y + 22], q.x, q.y);
  }
  /* A tap on the pin turns the view to it; another one goes back to the view, and to the section, from before. */
  function goPin() {
    var L = ui.look, i = ui.pin.i, q = pinSpot(), at = [W0[3 * i], W0[3 * i + 1], W0[3 * i + 2]], to = [W1[3 * i], W1[3 * i + 1], W1[3 * i + 2]], way = null, size = modelSize(), nr = null, T3 = [], P = W0;
    if (L && L.i === i) { goHome(to); sync(); return; }
    var home = L || { cam: { az: cam.az, el: cam.el, s: cam.s, ox: cam.ox, oy: cam.oy, auto: cam.auto }, clip: Object.assign({}, S.clip) };
    if (!(q.seen && CL)) {
      SK.faces.forEach(function (f) { if (!nr && f.kind !== 'bulk' && f.v.indexOf(i) >= 0) nr = f.g.n; if (f.kind !== 'bulk') for (var k = 1; k < f.v.length - 1; k++) T3.push(f.v[0], f.v[k], f.v[k + 1]); });
      way = FEMHot.look({ p: at, n: nr, one: !!nr, d: basis().d, size: size, near: 0.01 * size, box: BB, sets: [{ P: P, T: T3, cut: true }] });
    }
    var c = way && way.clip; home.i = i; ui.look = home;
    if (way && (c || CL)) setSection(c ? { on: true, axis: c.axis, pos: c.at, sgn: c.sgn } : Object.assign({}, S.clip, { on: false }));
    fly({ az: way ? way.az : cam.az, el: way ? way.el : cam.el, s: Math.max(cam.s, Math.min(cw, ch) / (0.3 * size)), x: cw / 2, y: ch / 2, auto: false }, to);
    if (c) toast(FEMHot.INSIDE, '', 6000); else if (!way && !q.seen) toast(FEMHot.NOWAY, '', 5000);
    sync();
  }
  function goHome(to) { var L = ui.look; ui.look = null; setSection(L.clip); fly(L.cam, to); }
  /* Peak: the pin with its value and its tap are there only while this is on. Switched on it marks the highest place nearest the eye; switched off on the way it goes back to the view from before. */
  function setPeak(on) {
    ui.peak = on;
    if (on) { ui.pinAt = -1; placePin(); }
    else if (ui.look) { var i = ui.pin ? ui.pin.i : -1; hideToast(); goHome(i >= 0 ? [W1[3 * i], W1[3 * i + 1], W1[3 * i + 2]] : [0, 0, 0]); }
    sync(); draw();
  }
  function lookBack() { if (ui.look) { S.clip = Object.assign({}, ui.look.clip); Object.assign(cam, ui.look.cam); } ui.look = FLY = null; }   // the view and the section from before the way to the pin come back, at once
  function setSection(c) { S.clip = Object.assign({}, c); setClip(); save(); resizeSoon(); }
  var FLY = null;   // the view on its way to another one
  function fly(v, to) {
    FLY = { step: FEMHot.flight(cam, v, to, clock()), auto: !!v.auto }; cam.auto = false;
    if (calm) { flyStep(Infinity); draw(); } else moving();
  }
  function flyStep(now) {
    if (FLY.step(now)) return true;
    cam.auto = FLY.auto; FLY = null; if (soft) { soft = false; sizes(); } saveSoon(); return false;
  }

  /* ---------- solving and results ---------- */
  function nice(v) { for (var i = STEPS.length - 1; i >= 0; i--) if (STEPS[i] <= v) return STEPS[i]; return STEPS[0]; }
  function modelSize() { return 2 * GEO.R + 2 * GEO.ro; }
  /* skin points on the outside of a column or pontoon (1), on a strut (2), or neither, like inside plates and axis points (0) */
  function partVerts() {
    if (SK.part) return SK.part;
    var o = new Uint8Array(nV);
    SK.lines.forEach(function (l) { var m = M.members[l.member]; if (m && m.type === 'strut' && !l.inner) l.v.forEach(function (v) { o[v] = 2; }); });
    SK.faces.forEach(function (f) { var m = M.members[f.member]; if (m && f.kind !== 'bulk') f.v.forEach(function (v) { o[v] = m.type === 'strut' ? 2 : 1; }); });
    return (SK.part = o);
  }
  /* what the colors show after a solve; the members are beams, so their walls carry σxx along the member and a shear τ in the wall only */
  var ACROSS = ' Each member is a beam, and a beam carries stress along its length (σxx) and shear in its wall (τ), not across it. A shell model of the plates would show it.';
  var FIELDS = [
    { id: 'u', name: 'Movement' },
    { id: 'vm', name: 'von Mises', menu: 'von Mises', short: 'von Mises' },
    { id: 'xx', name: 'σxx along the member', menu: 'σxx along the member', short: 'σxx', signed: true },
    { id: 'tau', name: 'τ shear in the wall', menu: 'τ shear in the wall, from shear force and twisting', short: 'τ' },
    { id: 'p1', name: 'Principal σ1', menu: 'Principal stress, largest σ1', short: 'σ1', signed: true },
    { id: 'p3', name: 'Principal σ3', menu: 'Principal stress, smallest σ3', short: 'σ3', signed: true },
    { id: 'yy', menu: 'σyy across the member', none: 'σyy is zero here.' + ACROSS },
    { id: 'zz', menu: 'σzz across the member', none: 'σzz is zero here.' + ACROSS },
    { id: 'yz', menu: 'τyz across the wall', none: 'τyz is zero here. In a thin wall the shear runs along the wall, which τ shows. Beam theory leaves out shear across the wall thickness.' }];
  function fieldOf(id) { for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].id === id) return FIELDS[i]; return FIELDS[0]; }
  function stressShown() { return ui.field !== 'u' && ui.ss; }
  function resUnit(kd) { return kd === 'u' ? S.unitU : S.unitS; }
  function fmtR(v, kd) { var u = resUnit(kd); return FEMRange.num(v * FEMRange.factor(kd, u)) + ' ' + u; }
  function zR(v, kd) { v *= FEMRange.factor(kd, resUnit(kd)); return Math.abs(v) < 5e-4 ? '0' : FEMRange.num(v); }   // for the result tables
  function mm(v) { return fmtR(v, 'u'); }
  /* the lowest and highest of the result on show, in m or Pa */
  function dataOf() { return ui.field === 'u' ? [ui.uLo, ui.maxShown] : ui.ss ? [ui.ss.lo, ui.ss.hi] : [0, 0]; }
  /* The size of the stress on show that 99 % of the drawn hull stays below: its walls, caps and struts, all of them, whatever is turned away or cut. The bulkheads and
     stiffeners inside are left out, since only a section shows them. Each corner of a face stands for its share of the face's area, a strut for the wall of its tube. */
  function hullPoints() {
    if (SK.shares) return SK.shares;
    var ix = [], W = [];
    SK.faces.forEach(function (f) {
      if (f.kind === 'bulk') return; var n = [0, 0, 0], k, m = f.v.length;
      for (k = 0; k < m; k++) { var a = SK.V[f.v[k]], b = SK.V[f.v[(k + 1) % m]]; n[0] += a[1] * b[2] - a[2] * b[1]; n[1] += a[2] * b[0] - a[0] * b[2]; n[2] += a[0] * b[1] - a[1] * b[0]; }
      f.v.forEach(function (v) { ix.push(v); W.push(Math.hypot(n[0], n[1], n[2]) / 2 / m); });
    });
    SK.lines.forEach(function (l) { if (l.inner) return; var a = SK.V[l.v[0]], b = SK.V[l.v[1]], w = PI * l.w * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2; ix.push(l.v[0], l.v[1]); W.push(w, w); });
    return (SK.shares = { ix: ix, W: W, V: new Float32Array(ix.length) });
  }
  function hot() {
    if (ui.field === 'u' || !ui.ss) return null; if (ui.ss.q !== undefined) return ui.ss.q;
    var H = hullPoints(), i; for (i = 0; i < H.ix.length; i++) H.V[i] = ui.ss.v[H.ix[i]];
    return (ui.ss.q = FEMHot.below(H.V, H.W, H.ix.length));
  }
  /* The point of the drawn hull for the pin: where the largest size is, or at the same place along the member where that lies on its axis. Of alike sides it keeps the one it had, else takes the one nearest the eye. */
  function placePin() {
    ui.pin = null; if (ui.field === 'u' || !ui.ss) { ui.pinAt = -1; return; }
    var s = ui.ss, top = -s.lo > s.hi ? s.lo : s.hi, m = Math.abs(top), H = hullPoints(), d = basis().d, big = 0, at = -1, best = -Infinity, i, v, z; if (!(m > 0)) return;
    for (i = 0; i < H.ix.length; i++) big = Math.max(big, Math.abs(s.v[H.ix[i]]));
    for (i = 0; i < H.ix.length; i++) {
      v = H.ix[i]; z = Math.abs(s.v[v]); if (z >= 0.98 * big && v === ui.pinAt) { at = v; break; } if (z < 0.998 * big) continue;
      z = W0[3 * v] * d[0] + W0[3 * v + 1] * d[1] + W0[3 * v + 2] * d[2]; if (z > best + 1e-6) { best = z; at = v; }
    }
    ui.pinAt = at; if (at >= 0) ui.pin = { i: at, v: top, deep: SK.lines.some(function (l) { return !l.inner && l.v.indexOf(at) >= 0; }) ? 1.5 : 0.3 };   // deep: how far under what is drawn it still counts as seen; a strut is drawn round its axis
  }
  /* the colour scale: the Auto range, the full range or one set by hand for this result (see scale() in ui.js), and the unit */
  function scaleOf() {
    var f = fieldOf(ui.field), kd = FEMRange.kindOf(f.id), u = resUnit(kd), d = dataOf();
    return FEMRange.scale(f, kd, u, d, ui.ranges[f.id], hot());
  }
  function setField(rescale) {
    var r = ui.result; if (!r) return;
    var hw = FEM3.hullWeights(M);
    ui.fit = FEM3.rigidFit(M.nodes, r.U, function (n, i) { return hw[i]; });
    var U = ui.elastic ? ui.fit.U : r.U, i, mx = 0, vx = 0, mh = 0, vh = 0, ms = 0, mn = 0, at = 0, ah = 0, bd = Infinity, bh = Infinity, pt = partVerts();
    D = FEM3.skinMotion(SK, U);
    for (i = 0; i < nV; i++) {
      var m = Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]); T[i] = m; if (m > mx) { mx = m; vx = i; }
      if (pt[i] === 2) { if (m > ms) ms = m; } else if (pt[i] === 1 && m > mh) { mh = m; vh = i; }
    }
    for (i = 0; i < M.nodes.length; i++) {
      var q = Math.hypot(U[6 * i], U[6 * i + 1], U[6 * i + 2]), nd = M.nodes[i], d = Math.hypot(nd.x - SK.V[vx][0], nd.y - SK.V[vx][1], nd.z - SK.V[vx][2]), dh = Math.hypot(nd.x - SK.V[vh][0], nd.y - SK.V[vh][1], nd.z - SK.V[vh][2]);
      if (q > mn) mn = q; if (d < bd) { bd = d; at = i; } if (hw[i] > 0 && dh < bh) { bh = dh; ah = i; }
    }
    var lo = Infinity; for (i = 0; i < nV; i++) if (T[i] < lo) lo = T[i];
    ui.uLo = isFinite(lo) ? lo : 0;
    ui.maxShown = mx; ui.maxNodeDisp = mn; ui.maxNode = at; ui.maxHull = mh; ui.maxHullNode = ah; ui.maxStrut = ms;
    var fu = ui.fit.U, me = 0; for (i = 0; i < M.nodes.length; i++) me = Math.max(me, Math.hypot(fu[6 * i], fu[6 * i + 1], fu[6 * i + 2]));
    ui.maxBend = me;
    if (rescale) ui.scale = mx > 0 ? nice(0.07 * modelSize() / mx) : 1;
    ui.ss = null;
    if (ui.field !== 'u') ui.ss = FEM3.skinStress(SK, r, ui.field);   // color by the stress in the member walls instead of the movement
    var sc = ui.sc = scaleOf(), R = sc.R;   // a signed stress has 0 in the middle of its full range; values beyond the range take the end colours
    placePin();
    for (i = 0; i < nV; i++) T[i] = FEMRange.t(ui.ss ? ui.ss.v[i] : T[i], R);
  }
  function replay() { ui.anim = 0; animT0 = clock(); draw(); }
  function hasWater() { return S.supports.some(function (q) { return q.type === 'water'; }); }
  function eulerLen() { return S.opts.rigid ? GEO.R - GEO.rc - GEO.ro : GEO.R; }
  function eulerLoad() { var L = eulerLen(); return PI * PI * (M.secs[3].E || M.E) * M.secs[3].Iy / (L * L); }
  function yieldOf(m) { return matOf(S.opts.g[gKey(m)]).fy * 1e6; }
  /* signs that the answer is outside what a small-movement, elastic calculation can give */
  function warnings() {
    var r = ui.result, out = [], by = r.memberForces, worst = null;
    M.members.forEach(function (m) { var q = by[m.id]; if (q && q.sig > yieldOf(m) && (!worst || q.sig / yieldOf(m) > by[worst.id].sig / yieldOf(worst))) worst = m; });
    if (worst) out.push('The stress in ' + lower(worst.name) + ' reaches ' + grp(by[worst.id].sig / 1e6) + ' MPa, above the ' + trim(yieldOf(worst) / 1e6, 0) + ' MPa yield of its material. The elastic answer no longer holds there.');
    var st = M.members.filter(function (m) { return m.type === 'strut' && by[m.id] && -by[m.id].N > eulerLoad(); });
    if (st.length) out.push(st[0].name + ' carries more than its Euler buckling load, so it would buckle. This calculation does not show that.');
    if (ui.maxBend > modelSize() / 100 || Math.hypot(ui.fit.r[0], ui.fit.r[1], ui.fit.r[2]) > 0.17) out.push('These movements are large for a small-movement calculation. Take the numbers as rough.');
    return out;
  }
  function solve() {
    blurLoad();
    var r, werr = null;
    try { werr = applyCase(); if (!werr) r = FEMMeter.run('solve', function () { return FEM3.solve(M); }); }
    catch (err) { if (window.console) console.error(err); toast('The calculation stopped on an unexpected error. Nothing was changed.', 'warn', 6000); return false; }
    if (werr) { toast(werr, 'warn', 7000); return false; }
    setWet();
    if (!r.ok) {
      var msg = r.msg;
      if (r.error === 'unstable' && hasWater()) msg = 'Water springs only hold it up. Add mooring springs at the fairleads of the three outer columns, or a Sideways hold on one point, so it cannot drift or turn.';
      toast(msg, 'warn', 6000); return false;
    }
    ui.result = r;
    ui.elastic = hasWater();
    setField(true); ui.mode = 'result'; sync(); resizeSoon(); replay();
    var w = warnings(); if (w.length) toast(w[0] + ' See Details.', 'warn', 7000); else hideToast();
    return true;
  }
  function resizeSoon() { if (window.requestAnimationFrame) window.requestAnimationFrame(resize); else resize(); }
  function setMode(m) {
    if ((m === 'result' && !ui.result) || (m === 'modes' && !ui.modes)) m = 'view';
    if (m === 'modes') { ui.result = null; setModeShape(); }
    if (m !== ui.mode) { rmCancel(); ui.box3 = null; }
    ui.mode = m; sync(); draw(); resizeSoon();
  }
  /* share of the motion (weighted by steel mass) that is in the thin struts: near 1 when only the struts swing */
  function strutShare(shape) {
    var w = new Float64Array(M.nodes.length), i, a = 0, b = 0;
    M.elems.forEach(function (el) { var p = M.nodes[el.a], q = M.nodes[el.b], m = (M.secs[el.sec].rho || M.rho) * M.secs[el.sec].A * Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) / 2; w[el.a] += m; w[el.b] += m; });
    for (i = 0; i < M.nodes.length; i++) { var e = w[i] * (shape[6 * i] * shape[6 * i] + shape[6 * i + 1] * shape[6 * i + 1] + shape[6 * i + 2] * shape[6 * i + 2]); if (M.nodes[i].key.charAt(0) === 's') a += e; b += e; }
    return b > 0 ? a / b : 0;
  }
  function runModes() {
    if (busy) return;
    busy = true; toast('Working out the vibration modes...', '', 20000); var want;
    function fault(err) { busy = false; if (window.console) console.error(err); toast('The calculation stopped on an unexpected error.', 'warn', 6000); }
    setTimeout(function () {
      var Mf, model, from = [], M0 = M; want = S.nm;   // the number as it is when the run starts
      try {
        /* the same hull with finer struts; every node on screen is one of its nodes, and the shapes are read off at those */
        var nS0 = 0; M.members.forEach(function (m) { if (m.type === 'strut') nS0 = m.elems.length; });
        var fix = Object.create(null);
        Mf = nS0 > 1 ? FEM3.floater(floaterOpts(MODE_STRUT * nS0)) : M;
        Mf.nodes.forEach(function (n, k) { fix[n.key] = k; });
        M.nodes.forEach(function (n) { var m = Mf !== M && /^s(\d+):(\d+)$/.exec(n.key); from.push(fix[m ? 's' + m[1] + ':' + MODE_STRUT * m[2] : n.key]); });
        model = { nodes: Mf.nodes, elems: Mf.elems, secs: Mf.secs, E: Mf.E, G: Mf.G, rho: Mf.rho, supports: [] };
      }
      catch (err) { fault(err); return; }
      /* r: what FEM3.modes gave, here or on the second thread */
      function after(r) {
        try {
          var SKf = r.ok && Mf !== M ? FEM3.skin(Mf) : SK;
          if (r.ok) r.modes.forEach(function (q) {
            var sh = new Float64Array(6 * M.nodes.length), i, d;
            /* the largest movement anywhere on the hull surface, taken on the finer model the mode was worked out on (the shape arrives with its largest node movement set to 1) */
            var dm = FEM3.skinMotion(SKf, q.shape), mx = 0, nv = dm.length / 3;
            for (i = 0; i < nv; i++) { var mv = Math.hypot(dm[3 * i], dm[3 * i + 1], dm[3 * i + 2]); if (mv > mx) mx = mv; }
            q.skinMax = mx;
            for (i = 0; i < M.nodes.length; i++) for (d = 0; d < 6; d++) sh[6 * i + d] = q.shape[6 * from[i] + d];
            q.shape = sh;
          });
        }
        catch (err) { fault(err); return; }
        busy = false;
        if (!r.ok) { toast(r.msg, 'warn', 6000); return; }
        var all = r.modes.filter(function (q) { return !q.rigid; }), keep = ui.modes;   // with modes of this hull in hand already, the one on show stays on show
        if (!all.length) { toast('No vibration mode was found.', 'warn'); return; }
        all.forEach(function (q) {
          q.local = strutShare(q.shape) > 0.5;
          /* the largest movement anywhere on the hull surface, for the shape at unit modal mass: what the color scale runs up to */
          q.peak = q.peak * q.skinMax; q.mm = q.peak > 0 ? 1 / (q.peak * q.peak) : 0;
        });
        ui.modes = { all: all, want: want, list: all.slice(0, want), mass: r.mass, size: modelSize(), size3: { nNodes: model.nodes.length, nElems: model.elems.length, nFree: r.nFree }, nRigid: r.modes.length - all.length };
        if (keep) ui.modeIx = Math.min(ui.modeIx, ui.modes.list.length - 1); else { ui.modeIx = 0; ui.amp = 1; }
        hideToast(); if (ui.on) setMode('modes'); if (ui.on && !$('details3').hidden) modeDetails();
      }
      function here() { var r; try { r = FEMMeter.run('modes', function () { return FEM3.modes(model, want + 6); }); } catch (err) { fault(err); return; } after(r); }   // the six free-body motions come first
      /* on the second thread where this browser has one (bg.js), so the screen stays alive; else here, as before */
      var job = typeof FEMBG !== 'undefined' && FEMBG && FEMBG.can() ? FEMBG.run(function () {
        return { m: { kind: 'call', lib: 'FEM3', fn: 'modes', args: [model, want + 6], pick: ['ok', 'error', 'msg', 'modes', 'mass', 'iterations', 'nFree'] } };
      }, function (err, r) {
        if (bgJob !== job) return;   // stopped, or the floater changed
        bgJob = null;
        if (M !== M0 || (err && err.stopped)) { busy = false; return; }
        if (err && err.nostart) { here(); return; }
        if (err) { fault(err.error); return; }
        after(r);
      }) : null;
      if (job) bgJob = job; else here();
    }, 30);
  }
  /* The Modes button: the modes in hand, or a new run when there are none or fewer than the number that is set. */
  function showModes() {
    if (busy) return;
    if (!FEMCount.enough(ui.modes, S.nm)) { runModes(); return; }
    ui.modes.list = ui.modes.all.slice(0, S.nm); ui.modeIx = Math.min(ui.modeIx, ui.modes.list.length - 1); setMode('modes');
  }
  /* Another number of modes. A run under way was for the old number, so it gives way to one for the new. */
  function setCount(n) {
    var run = !!bgJob;
    S.nm = n; save(); stopModes(); sync();
    if (run || ui.mode === 'modes') showModes();
  }
  function setModeShape() {
    var md = ui.modes.list[ui.modeIx], i, mx = 0;
    D = FEM3.skinMotion(SK, md.shape);
    for (i = 0; i < nV; i++) { var m = Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]); T[i] = m; if (m > mx) mx = m; }
    if (mx > 0) for (i = 0; i < nV; i++) { T[i] /= mx; D[3 * i] /= mx; D[3 * i + 1] /= mx; D[3 * i + 2] /= mx; }
    animT0 = clock();
  }

  /* ---------- touch ---------- */
  function pos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function nPtr() { return Object.keys(ptrs).length; }
  function two() { var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; }
  function blurLoad() { var a = document.activeElement; if (a && a.id === 'load3Val') a.blur(); }
  function anchor2() { var t = two(); ui.box3 = null; gest = { kind: 'two', cx: t.cx, cy: t.cy, d: t.d, moved: true }; }
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    blurLoad(); FLY = null;
    if (e.isPrimary && nPtr()) { ptrs = {}; gest = null; still(); }   // a finger whose end never arrived must not turn the next touch into a pinch
    try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
    var p = pos(e); ptrs[e.pointerId] = p;
    if (nPtr() === 1) gest = { kind: (e.button === 2 || e.shiftKey) ? 'pan' : ((ui.mode === 'select' && ui.sel3.way === 'box') || (ui.mode === 'erase' && ui.rm.way === 'box')) && !e.button ? 'box' : 'turn', btn: e.button || 0, x: p[0], y: p[1], x0: p[0], y0: p[1], t: Date.now(), moved: false };
    else anchor2();
    if (e.cancelable) e.preventDefault();
  }
  function onMove(e) {
    if (!(e.pointerId in ptrs) || !gest) return;
    var p = pos(e); ptrs[e.pointerId] = p;
    if (gest.kind === 'wait') return;
    if (gest.kind === 'box') { if (!gest.moved && Math.hypot(p[0] - gest.x0, p[1] - gest.y0) < 6) return; gest.moved = true; ui.box3 = [gest.x0, gest.y0, p[0], p[1]]; draw(); return; }
    if (gest.kind === 'two') {
      if (nPtr() < 2) return;
      var t = two(); cam.ox += t.cx - gest.cx; cam.oy += t.cy - gest.cy; zoomAt(t.cx, t.cy, t.d / gest.d); gest.cx = t.cx; gest.cy = t.cy; gest.d = t.d; moving(); return;
    }
    if (!gest.moved) { if (Math.hypot(p[0] - gest.x0, p[1] - gest.y0) < 8) return; gest.moved = true; gest.x = p[0]; gest.y = p[1]; return; }
    var dx = p[0] - gest.x, dy = p[1] - gest.y; gest.x = p[0]; gest.y = p[1];
    if (gest.kind === 'pan') { cam.ox += dx; cam.oy += dy; cam.auto = false; } else { cam.az -= dx * 0.009; cam.el = clamp(cam.el + dy * 0.009, -1.5, 1.5); }
    moving();
  }
  function onUp(e) {
    if (!(e.pointerId in ptrs)) return;
    delete ptrs[e.pointerId];
    var n = nPtr(); if (n < 2) still();
    if (gest && gest.kind === 'box' && n === 0 && e.type !== 'pointercancel') { var bx = ui.box3; ui.box3 = null; if (gest.moved && bx) { if (ui.mode === 'erase') rmBox(bx); else boxSel(bx); } else tap(gest.x0, gest.y0); draw(); }
    else if (gest && (gest.kind === 'turn' || gest.kind === 'pan') && !gest.moved && !gest.btn && n === 0 && e.type !== 'pointercancel' && Date.now() - gest.t < 800) tap(gest.x0, gest.y0);
    if (n === 0) { gest = null; if (ui.box3) { ui.box3 = null; draw(); } saveSoon(); }
    else if (n === 1) gest = { kind: 'wait' };   // after a pinch the finger that stays down does nothing until it lifts too
    else anchor2();
  }
  function onWheel(e) { var p = pos(e); if (FLY) { FLY = null; still(); } zoomAt(p[0], p[1], Math.exp(-clamp(e.deltaY, -200, 200) * 0.0022)); draw(); saveSoon(); if (e.cancelable) e.preventDefault(); }

  function nearNode(x, y, ok) {
    var best = -1, bd = 34 * 34;
    for (var i = 0; i < SK.nodeV.length; i++) { if (ok && !ok(i)) continue; var v = SK.nodeV[i], d = (sx(v) - x) * (sx(v) - x) + (sy(v) - y) * (sy(v) - y); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function idMember(id) { id &= INS - 1; return id >= 3000 ? id - 3000 : id >= 2000 ? id - 2000 : id >= 1010 ? id - 1010 : id >= 1000 ? -1 : id >= 300 ? id - 300 : id >= 200 ? (id - 200) >> 1 : id >= 100 ? id - 100 : -1; }
  function seenMember(x, y, ok) {
    if (!idb || showing()) return -1;
    var px = Math.round(x * rs), py = Math.round(y * rs), R = Math.round(14 * rs), best = -1, bd = Infinity, strut = -1, sd = Infinity, dx, dy;
    for (dy = -R; dy <= R; dy++) {
      var yy = py + dy; if (yy < 0 || yy >= bh) continue;
      for (dx = -R; dx <= R; dx++) {
        var xx = px + dx, d2 = dx * dx + dy * dy; if (xx < 0 || xx >= bw || d2 > R * R) continue;
        var id = idb[yy * bw + xx] & (INS - 1); if (!id) continue;
        var m = idMember(id); if (m < 0 || (ok && !ok(m))) continue;
        if (id >= 300 && id < 1000) { if (d2 < sd) { sd = d2; strut = m; } } else if (d2 < bd) { bd = d2; best = m; }
      }
    }
    /* a strut is a thin line: it wins when the finger is on it or close to it */
    if (strut >= 0 && (bd > 0 || sd <= 49 * rs * rs)) return strut;
    return best;
  }
  function nearMember(x, y, ok) {
    var seen = seenMember(x, y, ok); if (seen >= 0) return seen;
    var best = -1, bd = 26 * 26;
    SK.axes.forEach(function (a) {
      if (ok && !ok(a.member)) return;
      for (var k = 0; k < 2; k++) {
        var x0 = sx(a.v[k]), y0 = sy(a.v[k]), x1 = sx(a.v[k + 1]), y1 = sy(a.v[k + 1]), dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy, t = l2 > 0 ? clamp(((x - x0) * dx + (y - y0) * dy) / l2, 0, 1) : 0, d = (x - x0 - t * dx) * (x - x0 - t * dx) + (y - y0 - t * dy) * (y - y0 - t * dy);
        if (d < bd) { bd = d; best = a.member; }
      }
    });
    return best;
  }
  /* ---------- selecting points, members and faces of the hull ---------- */
  var SELN = { p: ['point', 'points'], m: ['member', 'members'], f: ['face', 'faces'] };
  function selN(t, n) { return n + ' ' + SELN[t][n === 1 ? 0 : 1]; }
  function selList(t) { return ui.sel3.L[t || ui.sel3.on]; }
  function cutFace(f) { return CL && f.v.every(function (v) { return C[v] > CEPS; }); }
  /* faces that look at the eye and are not cut away; a face of a bulkhead is inside the hull */
  function faceShown(f, B) { return f.kind !== 'bulk' && !cutFace(f) && f.g.n[0] * B.d[0] + f.g.n[1] * B.d[1] + f.g.n[2] * B.d[2] > 1e-6; }
  /* not hidden behind another part: the depth drawn at its centre is its own */
  function faceSeen(f) {
    if (!zb) return true;
    var n = f.v.length, x = 0, y = 0, z = 0; f.v.forEach(function (v) { x += X0[v] / n; y += Y0[v] / n; z += Z0[v] / n; });
    var px = Math.round(x), py = Math.round(y); if (px < 0 || py < 0 || px >= bw || py >= bh) return false;
    return zb[py * bw + px] - z < 0.3;
  }
  function faceHit(x, y, ok) {
    if (!XS || showing()) return -1;
    var B = basis(), best = -1, bz = -Infinity;
    SK.faces.forEach(function (f, k) {
      if (!faceShown(f, B)) return;
      var v = f.v, n = v.length, inside = false, z = 0, a, b;
      for (a = 0, b = n - 1; a < n; b = a++) { var xa = sx(v[a]), ya = sy(v[a]), xb = sx(v[b]), yb = sy(v[b]); if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside; z += Z0[v[a]] / n; }
      if (inside && z > bz) { bz = z; best = k; }
    });
    return best >= 0 && ok && !ok(SK.faces[best]) ? -1 : best;   // the face on top, or none: a face hidden behind it is not reached
  }
  function toggleSel(t, key) {
    var L = selList(t), i = L.indexOf(key);
    if (i >= 0) L.splice(i, 1); else L.push(key);
    return i < 0;
  }
  function selHint() {
    var t = ui.sel3.on;
    if (ui.sel3.way === 'box') return 'Drag a box. The ' + SELN[t][1] + ' that lie fully inside it are added.';
    return t === 'p' ? 'Tap points to select them. Tap one again to drop it.' : t === 'm' ? 'Tap columns, pontoons or struts to select them. Tap one again to drop it.' : 'Tap faces of the hull to select them. Tap one again to drop it.';
  }
  function selLine() {
    var t = ui.sel3.on, L = selList(t); if (!L.length) return selHint();
    if (L.length > 1) return selN(t, L.length) + ' selected';
    if (t === 'p') return M.nodes[keyIx[L[0]]].name + ' selected';
    if (t === 'm') return M.members[memIx[L[0]]].name + ' selected';
    var f = SK.faces[fIx[L[0]]], c = f.g.c; return 'Face of ' + lower(M.members[f.member].name) + ' at x ' + trim(c[0], 1) + ', y ' + trim(c[1], 1) + ', z ' + trim(c[2], 1) + ' m';
  }
  /* every point, member or face that lies fully inside the box */
  function boxSel(bx) {
    var x0 = Math.min(bx[0], bx[2]), x1 = Math.max(bx[0], bx[2]), y0 = Math.min(bx[1], bx[3]), y1 = Math.max(bx[1], bx[3]), t = ui.sel3.on, L = selList(t), n = 0, B = basis();
    function inB(v) { var x = sx(v), y = sy(v); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
    function put(k) { if (L.indexOf(k) < 0) { L.push(k); n++; } }
    if (t === 'p') M.nodes.forEach(function (nd, i) { if (!cutNode(i) && inB(SK.nodeV[i])) put(nd.key); });
    else if (t === 'm') M.members.forEach(function (m) { var pts = []; SK.axes.forEach(function (a) { if (a.member === m.id) pts.push(a.v[0], a.v[1], a.v[2]); }); if (pts.length && pts.every(inB) && !m.nodes.every(cutNode)) put(m.key); });
    else SK.faces.forEach(function (f) { if (faceShown(f, B) && faceSeen(f) && f.v.every(inB)) put(f.key); });
    toast(n ? selN(t, n) + ' added. ' + selN(t, L.length) + ' selected.' : 'Nothing new lies fully inside the box.');
    sync(); draw();
  }
  /* ---------- removing many loads and supports at once: those inside a box, or those on the selection ---------- */
  function rmCancel() { ui.rm.items = null; ui.rm.src = ''; }
  function rmList() {
    var it = ui.rm.items; if (!it) return [];
    return it.filter(function (x) {
      if (ui.rm.what !== 'both' && ui.rm.what !== (x.k === 'sup' ? 'sup' : 'load')) return false;
      return (x.k === 'sup' ? S.supports : x.k === 'load' ? S.loads : x.k === 'dl' ? S.dloads : S.floads).indexOf(x.q) >= 0;
    });
  }
  function rmWords(L) {
    var nl = 0, ns = 0; L.forEach(function (x) { if (x.k === 'sup') ns++; else nl++; });
    var a = []; if (nl) a.push(nl + (nl === 1 ? ' load' : ' loads')); if (ns) a.push(ns + (ns === 1 ? ' support' : ' supports'));
    return a.join(' and ');
  }
  function rmWhatWords() { return ui.rm.what === 'both' ? 'loads or supports' : ui.rm.what === 'sup' ? 'supports' : 'loads'; }
  function rmSay(where) {
    var L = rmList();
    toast(L.length ? rmWords(L) + ' ' + where + '. Press Remove to take ' + (L.length === 1 ? 'it' : 'them') + ' away.' : 'There are no ' + rmWhatWords() + ' ' + where + '.' + ((S.gravity || S.water.on) && ui.rm.what !== 'sup' ? ' The own weight and the water are set with their own switches.' : ''));
  }
  function memPts(id) { var p = []; SK.axes.forEach(function (a) { if (a.member === id) p.push(a.v[0], a.v[1], a.v[2]); }); return p; }
  function rmBox(bx) {
    if (raf) drawNow();
    var x0 = Math.min(bx[0], bx[2]), x1 = Math.max(bx[0], bx[2]), y0 = Math.min(bx[1], bx[3]), y1 = Math.max(bx[1], bx[3]), B = basis(), it = [];
    function inB(v) { var x = sx(v), y = sy(v); return x >= x0 && x <= x1 && y >= y0 && y <= y1; }
    function nodeIn(key) { var i = keyIx[key]; return i !== undefined && !cutNode(i) && inB(SK.nodeV[i]); }
    S.supports.forEach(function (q) { if (nodeIn(q.key)) it.push({ k: 'sup', q: q }); });
    S.loads.forEach(function (q) { if (nodeIn(q.key)) it.push({ k: 'load', q: q }); });
    S.dloads.forEach(function (q) { var id = memIx[q.member], m = M.members[id], p = id === undefined ? [] : memPts(id); if (p.length && p.every(inB) && !m.nodes.every(cutNode)) it.push({ k: 'dl', q: q }); });
    S.floads.forEach(function (q) { var f = SK.faces[fIx[q.f]]; if (f && faceShown(f, B) && faceSeen(f) && f.v.every(inB)) it.push({ k: 'fl', q: q }); });
    ui.rm.items = it; ui.rm.src = 'box'; rmSay('lie fully inside the box'); sync(); draw();
  }
  function rmSel() {
    var L = ui.sel3.L;
    if (!(L.p.length + L.m.length + L.f.length)) { toast('Nothing is selected for this. Use the Select tool to pick points, members or faces first, by tap or with a box.'); return; }
    var it = [];
    S.supports.forEach(function (q) { if (L.p.indexOf(q.key) >= 0) it.push({ k: 'sup', q: q }); });
    S.loads.forEach(function (q) { if (L.p.indexOf(q.key) >= 0) it.push({ k: 'load', q: q }); });
    S.dloads.forEach(function (q) { if (L.m.indexOf(q.member) >= 0) it.push({ k: 'dl', q: q }); });
    S.floads.forEach(function (q) { if (L.f.indexOf(q.f) >= 0) it.push({ k: 'fl', q: q }); });
    ui.rm.items = it; ui.rm.src = 'sel'; rmSay('are on the selection'); sync(); draw();
  }
  function doRm() {
    var L = rmList(); if (!L.length) { rmCancel(); sync(); draw(); return; }
    var w = rmWords(L), before = snap3(), gone = L.map(function (x) { return x.q; });
    function keep(q) { return gone.indexOf(q) < 0; }
    S.supports = S.supports.filter(keep); S.loads = S.loads.filter(keep); S.dloads = S.dloads.filter(keep); S.floads = S.floads.filter(keep);
    removed('Removed ' + w + '.', before);
  }
  /* what Remove would take, in the load colour */
  function drawRm(B) {
    var L = rmList(); if (!L.length) return;
    ctx.strokeStyle = pal.load; ctx.fillStyle = pal.load; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
    L.forEach(function (x) {
      if (x.k === 'fl') { var f = SK.faces[fIx[x.q.f]]; if (!f) return; ctx.beginPath(); f.v.forEach(function (v, j) { if (j) ctx.lineTo(sx(v), sy(v)); else ctx.moveTo(sx(v), sy(v)); }); ctx.closePath(); ctx.globalAlpha = 0.38; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 1.4; ctx.stroke(); return; }
      if (x.k === 'dl') { var id = memIx[x.q.member]; ctx.lineWidth = 7; ctx.globalAlpha = 0.5; SK.axes.forEach(function (a) { if (a.member === id) { ctx.beginPath(); ctx.moveTo(sx(a.v[0]), sy(a.v[0])); ctx.lineTo(sx(a.v[1]), sy(a.v[1])); ctx.lineTo(sx(a.v[2]), sy(a.v[2])); ctx.stroke(); } }); ctx.globalAlpha = 1; return; }
      var i = keyIx[x.q.key]; if (i === undefined) return; var v = SK.nodeV[i];
      ctx.strokeStyle = pal.halo; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(sx(v), sy(v), 12, 0, 2 * PI); ctx.stroke(); ctx.strokeStyle = pal.load; ctx.lineWidth = 2.6; ctx.stroke();
    });
    if (ui.box3) { var b3 = ui.box3; ctx.strokeStyle = pal.accent; ctx.fillStyle = pal.accent; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeRect(Math.min(b3[0], b3[2]), Math.min(b3[1], b3[3]), Math.abs(b3[2] - b3[0]), Math.abs(b3[3] - b3[1])); ctx.setLineDash([]); }
  }
  /* pressure or wind on a face: what it takes, in kPa */
  function windOn(q) { var f = SK.faces[fIx[q.f]]; return FEM3.facePress(f.g, q.val, q.d || null); }
  function presTxt(v) { var a = Math.abs(v) * 1e3, p3 = function (x) { return x >= 1000 ? String(Math.round(x)) : String(+x.toPrecision(3)); }; return a >= 1e6 ? p3(a / 1e6) + ' MPa' : a >= 1e3 ? p3(a / 1e3) + ' kPa' : p3(a) + ' Pa'; }
  function newPress(key) { var q = { f: key, val: ui.val.p }; if (ui.pw) q.d = ui.wvec.slice(); return q; }
  function putPress(keys) {
    keys.forEach(function (k) { S.floads = S.floads.filter(function (q) { return q.f !== k; }); S.floads.push(newPress(k)); });
  }
  function windText() {
    var L = S.floads.filter(function (q) { return q.d && selList('f').indexOf(q.f) >= 0; }), hit = 0;
    if (!L.length) return '';
    L.forEach(function (q) { if (windOn(q) > 0) hit++; });
    return L.length === 1 ? (hit ? 'The face looks into the wind.' : 'The face looks away from the wind, so it takes none.') : hit === L.length ? 'The wind reaches all ' + L.length + ' faces.' : 'The wind reaches ' + hit + ' of the ' + L.length + ' faces. The rest look away from it.';
  }
  /* what the Apply button puts on the selection: forces and moments on points, line loads on members, pressure on faces */
  function applyTarget() { return ui.kind === 'q' ? 'm' : ui.kind === 'p' ? 'f' : 'p'; }
  function applySel() {
    var t = applyTarget(), L = selList(t), val = ui.val[ui.kind];
    if (!L.length) { toast('Select ' + SELN[t][1] + ' first, in Select.'); return; }
    if (ui.kind !== 'p' && ui.useVec && !vecOk(ui.vec)) { toast('The direction vector is zero. Give it at least one value that is not 0.', 'warn'); return; }
    if (ui.kind === 'p' && ui.pw && !vecOk(ui.wvec)) { toast('The wind direction is zero. Give it at least one value that is not 0.', 'warn'); return; }
    if (!(val > 0)) { toast('Enter a load value first.', 'warn'); return; }
    if (t === 'p') L.forEach(function (key) { var np = newLoad({ key: key, kind: ui.kind }, val); S.loads = S.loads.filter(function (q) { return !(q.key === key && q.kind === ui.kind && sameDir(q, np)); }); S.loads.push(np); });
    else if (t === 'm') L.forEach(function (mk) { var nq = newLoad({ member: mk }, val); S.dloads = S.dloads.filter(function (q) { return !(q.member === mk && sameDir(q, nq)); }); S.dloads.push(nq); });
    else putPress(L);
    var w = t === 'f' ? windText() : '';
    toast((ui.kind === 'p' ? (ui.pw ? 'Wind ' : 'Pressure ') + presTxt(val) : KIND[ui.kind] + ' ' + f3(val) + ' ' + UNIT[ui.kind]) + ' on ' + selN(t, L.length) + '.' + (w ? ' ' + w : ''), '', 5000);
    changed();
  }
  function supSel() {
    var L = selList('p'), n = 0, skip = 0;
    if (!L.length) { toast('Select points first, in Select.'); return; }
    L.forEach(function (key) {
      if (ui.sup === 'water') { if (key.charAt(0) !== 'c') { skip++; return; } key = key.split(':')[0] + WATERAT; }
      if (S.supports.some(function (q) { return q.key === key && q.type === ui.sup; })) return;
      S.supports.push({ key: key, type: ui.sup }); n++;
    });
    toast(SUP[ui.sup].name + ' on ' + selN('p', n) + '.' + (skip ? ' A water spring goes on a column, so ' + selN('p', skip) + ' off the columns were left out.' : ''), skip ? 'warn' : '', 5000);
    changed();
  }
  function tap(x, y) {
    if (!XS) return;
    var n, m, key, fk;
    if (ui.mode === 'select') {
      var t3 = ui.sel3.on;
      if (t3 === 'p') { n = nearNode(x, y, function (i) { return !cutNode(i); }); if (n < 0) { toast('Tap one of the points on the model.'); return; } key = M.nodes[n].key; }
      else if (t3 === 'm') { m = nearMember(x, y); if (m < 0) { toast('Tap a column, a pontoon or a strut.'); return; } key = M.members[m].key; }
      else { fk = faceHit(x, y); if (fk < 0) { toast('Tap a face of the hull.'); return; } key = SK.faces[fk].key; }
      var added = toggleSel(t3, key); hideToast();
      if (!added) toast(selN(t3, selList(t3).length) + ' selected.');
      sync(); draw(); return;
    }
    if (ui.mode === 'support') {
      n = nearNode(x, y); if (n < 0) { toast('Tap one of the points on the model.'); return; }
      key = M.nodes[n].key;
      if (ui.sup === 'water') {
        if (key.charAt(0) !== 'c') { toast('A water spring goes on a column. Tap one of the four columns.', 'warn'); return; }
        key = key.split(':')[0] + WATERAT;   // on the column's middle, half way up the pontoons, where they join it
      }
      var ix = -1, la = ui.lastAdd; S.supports.forEach(function (q, k) { if (q.key === key && q.type === ui.sup) ix = k; });
      if (ix >= 0) {
        if (la && la.key === key && la.type === ui.sup && Date.now() - la.t < 700) return;   // a double tap does not undo what the first tap did
        S.supports.splice(ix, 1); ui.lastAdd = null; toast(SUP[ui.sup].name + ' removed from ' + lower(M.nodes[keyIx[key]].name) + '.');
      } else { S.supports.push({ key: key, type: ui.sup }); ui.lastAdd = { key: key, type: ui.sup, t: Date.now() }; toast(SUP[ui.sup].name + ' on ' + lower(M.nodes[keyIx[key]].name) + '.'); }
      changed(); return;
    }
    if (ui.mode === 'load') {
      if (ui.kind === 'w') { toast('Water acts on the whole hull. Change it under Water and waves in Parameters.'); return; }
      if (ui.kind === 'p') {
        if (ui.pw && !vecOk(ui.wvec)) { toast('The wind direction is zero. Give it at least one value that is not 0.', 'warn'); return; }
        if (!(ui.val.p > 0)) { toast('Enter a load value first.', 'warn'); return; }
        fk = faceHit(x, y); if (fk < 0) { toast('Tap a face of the hull.'); return; }
        var fq = newPress(SK.faces[fk].key); putPress([fq.f]);
        toast((ui.pw ? 'Wind ' : 'Pressure ') + presTxt(fq.val) + ' on a face of ' + lower(M.members[SK.faces[fk].member].name) + (ui.pw && !(windOn(fq) > 0) ? '. It looks away from the wind, so it takes none.' : '.'), ui.pw && !(windOn(fq) > 0) ? 'warn' : '');
        changed(); return;
      }
      if (ui.useVec && !vecOk(ui.vec)) { toast('The direction vector is zero. Give it at least one value that is not 0.', 'warn'); return; }
      var val = ui.val[ui.kind];
      if (!(val > 0)) { toast('Enter a load value first.', 'warn'); return; }
      if (ui.kind === 'q') {
        m = nearMember(x, y); if (m < 0) { toast('Tap a column, a pontoon or a strut.'); return; }
        var mk = M.members[m].key, nq = newLoad({ member: mk }, val); S.dloads = S.dloads.filter(function (q) { return !(q.member === mk && sameDir(q, nq)); });
        S.dloads.push(nq);
        toast('Line load ' + f3(val) + ' kN/m ' + dirText(nq) + ' on ' + lower(M.members[m].name) + (nq.d ? ': ' + compText(nq, 'kN/m') : '') + '.');
      } else {
        n = nearNode(x, y); if (n < 0) { toast('Tap one of the points on the model.'); return; }
        key = M.nodes[n].key; var np = newLoad({ key: key, kind: ui.kind }, val); S.loads = S.loads.filter(function (q) { return !(q.key === key && q.kind === ui.kind && sameDir(q, np)); });
        S.loads.push(np);
        toast(KIND[ui.kind] + ' ' + f3(val) + ' ' + UNIT[ui.kind] + (ui.kind === 'M' ? ' about the axis ' : ' ') + dirText(np) + ' on ' + lower(M.nodes[n].name) + (np.d ? ': ' + compText(np, UNIT[ui.kind]) : '') + '.');
      }
      changed(); return;
    }
    if (ui.mode === 'erase') {
      n = nearNode(x, y, function (i) { var k = M.nodes[i].key; return S.loads.some(function (q) { return q.key === k; }) || S.supports.some(function (q) { return q.key === k; }); });
      var before = snap3();
      if (n >= 0) {
        key = M.nodes[n].key;
        if (S.loads.some(function (q) { return q.key === key; })) { S.loads = S.loads.filter(function (q) { return q.key !== key; }); removed('Loads removed from ' + lower(M.nodes[n].name) + '.', before); }
        else { S.supports = S.supports.filter(function (q) { return q.key !== key; }); removed('Supports removed from ' + lower(M.nodes[n].name) + '.', before); }
        return;
      }
      fk = faceHit(x, y, function (f) { return S.floads.some(function (q) { return q.f === f.key; }); });
      if (fk >= 0) { S.floads = S.floads.filter(function (q) { return q.f !== SK.faces[fk].key; }); removed('Pressure removed from a face of ' + lower(M.members[SK.faces[fk].member].name) + '.', before); return; }
      m = nearMember(x, y, function (id) { return S.dloads.some(function (q) { return memIx[q.member] === id; }); });
      if (m >= 0) { S.dloads = S.dloads.filter(function (q) { return memIx[q.member] !== m; }); removed('Line load removed from ' + lower(M.members[m].name) + '.', before); return; }
      toast('Tap a support or a load to remove it.'); return;
    }
    if (ui.mode === 'result' && ui.result && FEMHot.hit(ui.pinBox, x, y)) { goPin(); return; }
    n = nearNode(x, y); if (n < 0) return;
    var nd = M.nodes[n], txt = nd.name + ' (x ' + trim(nd.x, 2) + ', y ' + trim(nd.y, 2) + ', z ' + trim(nd.z, 2) + ' m)';
    if (ui.mode === 'result' && ui.result) { var U = ui.elastic ? ui.fit.U : ui.result.U; txt += ': moves ' + mm(Math.hypot(U[6 * n], U[6 * n + 1], U[6 * n + 2])) + (ui.elastic ? ' from the rigid position' : '');
      if (stressShown()) { var fn = fieldOf(ui.field); txt += '. ' + fn.short + ' ' + fmtR(ui.ss.v[SK.nodeV[n]], 's') + (fn.id === 'tau' || fn.id === 'vm' ? ' at most' : '') + ' round the wall here'; }
    }
    toast(txt);
  }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function newLoad(q, val) { if (ui.useVec) { q.axis = 0; q.val = val; q.d = ui.vec.slice(); } else { q.axis = ui.axis; q.val = ui.sign * val; } return q; }
  function sameDir(a, b) { var x = ldir(a), y = ldir(b); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 1e-9; }

  /* ---------- panels ---------- */
  function toast(msg, kind, ms, undo) {
    var t = $('toast3'); if (!ui.on) return; undo3 = null; t.textContent = ''; t.className = (kind || '') + (undo ? ' act' : ''); t.hidden = false;
    if (undo) { var a = document.createElement('span'), b = document.createElement('button'); a.textContent = msg; b.id = 'b3Undo'; b.textContent = 'Undo'; t.appendChild(a); t.appendChild(b); undo3 = undo; }
    else t.textContent = msg;
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms || 3600);
  }
  function hideToast() { clearTimeout(toastTimer); undo3 = null; var t = $('toast3'); if (t) t.hidden = true; }
  /* what was there before a removal, so the Undo in its message can bring it back */
  var undo3 = null;
  function snap3() { return JSON.stringify({ supports: S.supports, loads: S.loads, dloads: S.dloads, floads: S.floads, gravity: S.gravity, water: S.water.on }); }
  function removed(msg, before) {
    changed();
    toast(msg, '', 7000, function () { var q = JSON.parse(before); S.supports = q.supports; S.loads = q.loads; S.dloads = q.dloads; S.floads = q.floads; S.gravity = q.gravity; S.water.on = q.water; changed(); syncWater(); toast('Brought back.'); });
  }
  /* the mesh for the line under the picture: the floater as Solve takes it, or as the modes on show took it, with finer struts */
  function meshSize() {
    var q = ui.mode === 'modes' && ui.modes ? ui.modes.size3 : FEM3.meshSize({ nodes: M.nodes, elems: M.elems, supports: S.supports.map(function (s) { return { n: keyIx[s.key], fix: (SUP[s.type] || {}).fix }; }) });
    return { parts: [[q.nElems, 'beam', 'beams']], nodes: q.nNodes, free: q.nFree };
  }
  function sync() {
    if (ui.rg) ui.rg.sync();
    FEMMeter.mesh('3d', JSON.stringify([M.nodes.length, M.elems.length, S.supports, ui.mode === 'modes' && ui.modes ? ui.modes.size3.nFree : '']), meshSize);
    each('#tools3 button[data-m3]', function (b) { b.classList.toggle('on', b.getAttribute('data-m3') === ui.mode); });
    $('b3Modes').classList.toggle('on', ui.mode === 'modes'); FEMCount.show('3d', S.nm);
    ['View', 'Select', 'Support', 'Load', 'Erase', 'Result', 'Modes'].forEach(function (n) { $('o3' + n).hidden = n.toLowerCase() !== ui.mode; });
    each('[data-f3]', function (b) { b.classList.toggle('on', b.getAttribute('data-f3') === ui.sel3.on); });
    each('[data-w3]', function (b) { b.classList.toggle('on', b.getAttribute('data-w3') === ui.sel3.way); });
    var nSel = selList().length; $('sel3Txt').textContent = selLine(); $('sel3Txt').className = nSel ? 'resmax' : 'hint'; $('b3SelClr').hidden = !nSel;
    each('[data-e3w]', function (b) { b.classList.toggle('on', b.getAttribute('data-e3w') === ui.rm.way); });
    each('[data-r3w]', function (b) { b.classList.toggle('on', b.getAttribute('data-r3w') === ui.rm.what); });
    var rl = rmList(), L3s = ui.sel3.L;
    $('e3Hint').textContent = ui.rm.items ? (rl.length ? rmWords(rl) + (ui.rm.src === 'box' ? ' inside the box' : ' on the selection') : 'No ' + rmWhatWords() + ' there') : ui.rm.way === 'box' ? 'Drag a box round the loads and supports to remove.' : 'Tap a support or a load to remove it.';
    $('b3RmSel').hidden = !(L3s.p.length + L3s.m.length + L3s.f.length); $('b3Rm').hidden = !rl.length; $('b3Rm').textContent = 'Remove ' + rmWords(rl); $('b3RmNo').hidden = !ui.rm.items;
    var nP = selList('p').length; $('b3SupSel').hidden = !nP; $('b3SupSel').textContent = 'Put on the ' + (nP === 1 ? 'selected point' : nP + ' selected points');
    $('t3Mesh').classList.toggle('on', S.mesh);
    var cl = S.clip, sl = $('clip3Pos');
    $('t3Clip').classList.toggle('on', cl.on); $('clip3').hidden = !cl.on || !(ui.mode === 'view' || ui.mode === 'result' || ui.mode === 'modes'); $('h3View').hidden = cl.on;
    each('[data-ca]', function (b) { b.classList.toggle('on', +b.getAttribute('data-ca') === cl.axis); });
    sl.min = BB[cl.axis][0]; sl.max = BB[cl.axis][1]; sl.step = 0.25; sl.value = cl.pos; sl.setAttribute('aria-valuetext', clipText());
    $('h3Clip').hidden = !cl.on || !!M.inner;
    each('[data-s3]', function (b) { b.classList.toggle('on', b.getAttribute('data-s3') === ui.sup); });
    each('[data-k3]', function (b) { b.classList.toggle('on', b.getAttribute('data-k3') === ui.kind); });
    each('[data-d3]', function (b) { var d = b.getAttribute('data-d3'); b.classList.toggle('on', !ui.useVec && +d.charAt(0) === ui.axis && (d.charAt(1) === '-' ? -1 : 1) === ui.sign); });
    var wk = ui.kind === 'w', pk = ui.kind === 'p', at = applyTarget(), nA = selList(at).length;
    $('l3Val').hidden = wk; $('dirs3').hidden = wk || pk; $('t3Water').hidden = !wk; $('b3WaterP').hidden = !wk;
    $('p3Dir').hidden = !pk; each('[data-pw]', function (b) { b.classList.toggle('on', (b.getAttribute('data-pw') === '1') === ui.pw); });
    $('b3Apply').hidden = wk || !nA; $('b3Apply').textContent = 'Put on the ' + (nA === 1 ? 'selected ' + SELN[at][0] : nA + ' selected ' + SELN[at][1]);
    $('wind3').hidden = !(ui.mode === 'load' && pk && ui.pw);
    if (pk && ui.pw) { [0, 1, 2].forEach(function (i) { var wi = $('w3v' + i); if (document.activeElement !== wi) wi.value = trim(ui.wvec[i], 4); }); var wsp = $('w3Spd'); if (document.activeElement !== wsp) wsp.value = ui.val.p > 0 ? trim(Math.sqrt(2 * ui.val.p * 1e3 / RHO_AIR), 2) : ''; $('w3Txt').textContent = vecOk(ui.wvec) ? (windText() || 'p = ½ · 1.225 · V²') : 'Give the wind direction at least one value that is not 0.'; }
    $('t3Vec').classList.toggle('on', ui.useVec); $('vec3').hidden = !(ui.mode === 'load' && ui.useVec && !wk && !pk);
    $('t3Water').classList.toggle('on', S.water.on); $('t3Water').textContent = S.water.on ? 'In water' : 'Not in water';
    if (!wk) {
      $('load3Unit').textContent = UNIT[ui.kind];
      var inp = $('load3Val'); if (document.activeElement !== inp) inp.value = ui.val[ui.kind] > 0 ? String(ui.val[ui.kind]) : '';
      [0, 1, 2].forEach(function (i) { var vi = $('v3' + i); if (document.activeElement !== vi) vi.value = trim(ui.vec[i], 4); });
      vecLine();
    }
    $('t3Grav').classList.toggle('on', S.gravity || S.water.on);
    $('h3Load').textContent = wk ? (S.water.on ? waterTag() + '. Solve to see the hull in the water.' : 'Switch the water on to put the floater in it.') : ui.kind === 'q' ? 'Tap a member. The load is spread along it.' : pk ? (ui.pw ? 'Tap faces of the hull. Only faces that look into the wind take it.' : 'Tap a face of the hull. The pressure pushes into it.') : ui.kind === 'M' ? 'Tap a point. The moment turns about the chosen axis.' : 'Tap a point on the model.';
    if (ui.result) {
      var fq = fieldOf(ui.field), rs = $('res3Field'); if (rs && rs.value !== ui.field) rs.value = ui.field;
      if (stressShown()) $('res3Max').textContent = fq.signed ? fq.short + ' ' + FEMRange.num(ui.ss.lo * FEMRange.factor('s', S.unitS)) + ' to ' + fmtR(ui.ss.hi, 's') : (fq.id === 'vm' ? 'von Mises up to ' : 'τ up to ') + fmtR(ui.ss.hi, 's');
      else $('res3Max').textContent = ui.elastic ? 'Bending up to ' + mm(ui.maxShown) : 'Largest movement ' + mm(ui.maxShown);
      $('b3Peak').hidden = !(ui.pin || ui.look); $('b3Peak').classList.toggle('on', !!ui.peak); $('b3Peak').setAttribute('aria-pressed', ui.peak ? 'true' : 'false');
      $('res3Scale').textContent = 'shown ×' + trim(ui.scale, 2); $('t3Elastic').classList.toggle('on', ui.elastic);
    }
    if (ui.modes) {
      var md = ui.modes.list[ui.modeIx];
      $('res3Mode').textContent = 'Mode ' + (ui.modeIx + 1) + ' of ' + ui.modes.list.length + ': ' + f3(md.f) + ' Hz'; $('res3Where').textContent = md.local ? 'struts only' : 'whole hull';
      $('res3Amp').textContent = 'swing ×' + trim(ui.amp, 2);
    }
  }
  function vecLine() {
    var c = $('v3Comp'); if (!c) return;
    if (!vecOk(ui.vec)) { c.textContent = 'Give the vector at least one value that is not 0.'; return; }
    var v = ui.val[ui.kind] > 0 ? ui.val[ui.kind] : 0, q = { val: v || 1, d: ui.vec, axis: 0 };
    c.textContent = v ? '= ' + compText(q, UNIT[ui.kind]) : 'Enter a value to see its X, Y and Z parts.';
  }
  function syncEls() { $('m3Els').innerHTML = FEMRef.lines(elements3()); }
  function syncWater() {
    var W = S.water; syncEls();
    $('sw3Water').checked = W.on; $('sw3Wave').checked = W.wave;
    $('w3Main').hidden = !W.on; $('w3WaveF').hidden = !W.wave; $('w3More').hidden = !ui.wMore;
    $('b3WMore').textContent = ui.wMore ? 'Fewer settings' : 'More settings'; $('b3WMore').setAttribute('aria-expanded', ui.wMore ? 'true' : 'false');
    each('[data-wh3]', function (b) { b.classList.toggle('on', b.getAttribute('data-wh3') === W.how); });
    $('f3Draft').hidden = W.how !== 'draft'; $('f3Ballast').hidden = W.how !== 'ballast';
    [['in3Draft', 'draft'], ['in3Ballast', 'ballast'], ['in3Top', 'top'], ['in3WRho', 'rho'], ['in3H', 'H'], ['in3T2', 'T'], ['in3Depth', 'h'], ['in3Dir', 'dir'], ['in3Phase', 'phase'], ['in3CD', 'CD'], ['in3CM', 'CM']].forEach(function (q) { var el = $(q[0]); if (document.activeElement !== el) el.value = trim(W[q[1]], 3); });
    var st = waterState(), txt = 'Steel ' + grp(FEM3.steelMass(M) / 1000) + ' t, topside ' + grp(W.top) + ' t. ';
    if (st.err) txt += st.err;
    else txt += (W.how === 'draft' ? 'The ballast that balances them at this draft: ' + grp(st.ballast / 1000) + ' t.' : 'With this ballast it floats at ' + trim(st.draft, 2) + ' m draft.') + ' Buoyancy ' + f3(st.buoy / 1e6) + ' MN.';
    $('w3Line').textContent = txt;
    var a = FEM3.airy({ H: W.H, T: W.T, h: W.h, dir: W.dir, phase: W.phase }), zw = st.err ? GEO.zk + W.draft : st.zwl, sb = GEO.zs - (M.secs[3] && M.secs[3].D ? M.secs[3].D : 0.91) / 2;
    $('w3Wave').textContent = 'Wavelength ' + f3(a.L) + ' m, steepness H/L 1/' + Math.round(a.L / W.H) + '.' + (W.H / a.L > 1 / 7 ? ' A wave this steep would break; linear wave theory does not hold for it.' : '') + (sb > zw ? ' At this draft the struts are above the still waterline, so they get no wave force.' : '');
  }
  function openSheet(id) { $('backdrop').hidden = false; $(id).hidden = false; $(id).scrollTop = 0; paused = true; }
  function closeSheets() { $('backdrop').hidden = true; $('model3').hidden = true; $('details3').hidden = true;  if (paused) { paused = false; draw(); } }
  function sig3(v) { return String(+v.toPrecision(3)); }
  function massLine() {
    var m = FEM3.steelMass(M) / 1000;
    $('m3Mass').textContent = 'Mass of the hull structure with these values: ' + grp(m) + ' t. Published hull steel mass: 3,914 t.';
    var gi = 0; GROUPS.forEach(function (q, i) { if (q[0] === ui.grp) gi = i; });
    var sc = M.secs[gi], one = 0, n = 0, P = FEM3.prep(M), txt;
    M.members.forEach(function (mb) { if (gKey(mb) !== ui.grp) return; n++; mb.elems.forEach(function (ei) { var p = P[ei]; one += (p.sec.rho || M.rho) * (p.el.mk === undefined ? 1 : p.el.mk) * p.sec.A * p.L; }); });
    txt = 'Cross-section of ' + GROUPS[gi][2] + ': area ' + sig3(sc.A) + ' m\u00b2' + (sc.aStiff ? ', of which stiffeners ' + sig3(sc.aStiff) + ' m\u00b2' : '') + '; second moment of area ' +
      (sc.kind === 'box' ? sig3(sc.Iy) + ' m\u2074 for bending up and down and ' + sig3(sc.Iz) + ' m\u2074 sideways' : sig3(sc.Iy) + ' m\u2074') + '.';
    if (n) txt += ' Mass of ' + GROUPS[gi][2] + ': ' + sig3(one / n / 1000) + ' t' + (sc.vBulk ? ', bulkheads included' : '') + '.';
    else txt += ' The struts are left out of the model now.';
    $('m3Sec').textContent = txt;
  }
  function syncSheet() {
    var o = S.opts, a = o.g[ui.grp], st = ui.grp === 'st';
    each('[data-g3]', function (b) { b.classList.toggle('on', b.getAttribute('data-g3') === ui.grp); });
    $('f3Strut').hidden = !st; $('sel3Strut').value = o.strut; $('in3Inside').hidden = st;
    $('in3T').value = a.t; $('sel3Mat').value = a.mat; $('own3').hidden = a.mat !== 'own';
    $('in3E').value = a.E; $('in3G').value = a.G; $('in3Rho').value = a.rho; $('in3Fy').value = a.fy;
    $('in3NS').value = a.nS; $('in3AS').value = a.aS; $('in3NB').value = a.nB; $('in3TB').value = a.tB;
    $('sw3Rigid').checked = o.rigid; massLine(); syncEls();
  }
  /* what the parts are worked out in as the floater stands, with the way to the theory in the Reference */
  function elements3() {
    var o = S.opts, beam = 'beam elements with two nodes, that stretch, bend, shear and twist', out = [{ part: 'Columns and pontoons', kind: beam, refs: ['tim'] }];
    out.push({ part: 'Struts', kind: o.strut === 'beam' ? beam : o.strut === 'bar' ? 'bars with pinned ends, that carry force along their length only' : 'left out', refs: o.strut === 'beam' ? ['tim'] : o.strut === 'bar' ? ['bar'] : [] });
    if (o.rigid) out.push({ part: 'Inside the columns', kind: 'rigid arms from the axis of a column to the ends of its pontoons and struts', refs: ['link'] });
    if (S.water.on) out.push({ part: 'Water', kind: 'pressure on the hull' + (S.water.wave ? ' with the wave in it' + (o.strut === 'off' ? '' : ', and wave loads on the struts') : ''), refs: S.water.wave ? ['fk', 'airy'].concat(o.strut === 'off' ? [] : ['morison']) : ['fk'] });
    if (hasWater()) out.push({ part: 'Water and mooring', kind: 'springs to the ground', refs: ['float'] });
    return out;
  }
  /* the walls, materials and inside parts in one line, for the result sheets */
  function modelLine() {
    var o = S.opts, w = GROUPS.map(function (q) { return lower(q[1]) + ' ' + trim(o.g[q[0]].t, 1); }).join(', '), mats = [], ins = [], txt;
    function matName(a) { return a.mat === 'own' ? 'own values (E ' + trim(a.E, 1) + ' GPa, ' + grp(a.rho) + ' kg/m\u00b3)' : lower(MATS[a.mat].name); }
    GROUPS.forEach(function (q) { var a = o.g[q[0]]; mats.push(lower(q[1]) + ' ' + matName(a)); if (q[0] !== 'st' && (a.nS || a.nB)) ins.push(lower(q[1]) + ' ' + a.nS + ' stiffeners of ' + trim(a.aS, 1) + ' cm\u00b2 and ' + a.nB + ' bulkheads of ' + trim(a.tB, 1) + ' mm'); });
    var one = GROUPS.every(function (q) { return matName(o.g[q[0]]) === matName(o.g[GROUPS[0][0]]); });
    txt = 'Walls in mm: ' + w + '. Material: ' + (one ? matName(o.g[GROUPS[0][0]]) + ' for all members' : mats.join(', ')) + '.';
    if (ins.length) txt += ' Inside each: ' + ins.join('; ') + '.';
    if (o.strut !== 'beam') txt += o.strut === 'bar' ? ' The struts are bars with pinned ends.' : ' The struts are left out.';
    if (!o.rigid) txt += ' No rigid joints inside the columns.';
    return txt;
  }
  function pct(a, b) { return Math.round(100 * a / b) + '%'; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function metres(v) { return Math.abs(v) < 1e-3 ? '0 m' : f3(Math.abs(v)) + ' m'; }
  function fieldOptions() {
    var h = '<option value="u">Movement</option><optgroup label="Stress in the member walls, x along the member">';
    FIELDS.forEach(function (f) { if (f.id !== 'u') h += '<option value="' + f.id + '">' + f.menu + '</option>'; });
    return h + '</optgroup>';
  }
  function stressTable() {
    var h = '<h3>Stress in the member walls</h3><table><tr><th>Result</th><th>Lowest ' + S.unitS + '</th><th>Highest ' + S.unitS + '</th></tr>';
    FIELDS.forEach(function (f) {
      if (f.id === 'u') return;
      if (f.none) { h += '<tr><td>' + f.menu + '</td><td colspan="2">zero in beam theory</td></tr>'; return; }
      var q = FEM3.skinStress(SK, ui.result, f.id);
      h += '<tr><td>' + f.menu + '</td><td>' + zR(q.lo, 's') + '</td><td>' + zR(q.hi, 's') + '</td></tr>';
    });
    h += '</table><p>Pick one of these above the picture to color the hull by it. Each member is a beam, so its local x runs along the member. σxx comes from the axial force and the bending about both axes at each point of the wall, plus in tension. τ is the shear that runs round the wall, from the shear force and the twisting. Von Mises and the principal stresses combine the two at each point. Stress across the member (σyy, σzz) and shear across the wall (τyz) are zero in beam theory. A strut drawn as a line shows the value round its wall with the largest size. These are nominal values with the stiffeners spread round the wall; they leave out local plate bending and peaks at the joints.</p>';
    return h;
  }
  function details() {
    var r = ui.result, fit = ui.fit, h = '', by = r.memberForces, nd = M.nodes[ui.maxNode];
    warnings().forEach(function (w) { h += '<p class="warn">' + w + '</p>'; });
    if (ui.elastic) {
      h += '<p>Largest bending movement of the columns and pontoons</p><div class="big">' + mm(ui.maxHull) + '</div>';
      h += '<p>on the hull surface near ' + lower(M.nodes[ui.maxHullNode].name) + ', measured from where that point would be if the hull had moved as one rigid body. That rigid motion is the best fit over the columns and pontoons, each point counted by the length of hull it stands for, so it does not depend on how the struts are modelled. ' +
        (S.opts.strut === 'off' ? '' : 'Measured the same way, the struts move up to ' + mm(ui.maxStrut) + '. ') + 'On the beam axes the largest is ' + mm(ui.maxNodeDisp) + '. The picture shows it ×' + trim(ui.scale, 2) + ' larger than life.</p>';
    } else {
      h += '<p>Largest movement</p><div class="big">' + mm(ui.maxShown) + '</div>';
      h += '<p>on the hull surface near ' + lower(nd.name) + '. On the beam axes the largest is ' + mm(ui.maxNodeDisp) + '. The picture shows it ×' + trim(ui.scale, 2) + ' larger than life.</p>';
    }
    if (ui.elastic) {
      var tb = M.nodes[keyIx[TOWER]], cr = cross(fit.r, [tb.x - fit.c[0], tb.y - fit.c[1], tb.z - fit.c[2]]), mv = [fit.t[0] + cr[0], fit.t[1] + cr[1], fit.t[2] + cr[2]];
      var tilt = Math.hypot(fit.r[0], fit.r[1]) * 180 / PI;
      h += '<p>The float motion is taken out of the picture: as a whole the floater tilts ' + f3(tilt) + '°, and the tower base moves ' + metres(Math.hypot(mv[0], mv[1])) + ' sideways and ' + (Math.abs(mv[2]) < 1e-3 ? 'stays at its height' : metres(mv[2]) + (mv[2] < 0 ? ' down' : ' up')) + ' on these supports. Switch off Bending only to see it.</p>';
      if (hasWater()) h += '<p>Take the tilt as rough. The water springs give only the part of the stability that comes from the waterline area. On a real floater the weight sits above the centre of buoyancy, which lowers the stability, the leaning tower adds load, and the mooring holds back a little. So the real tilt is likely larger. The bending of the hull does not depend on this.</p>';
    }
    if (ui.wat) h += waterDetails(r);
    h += '<h3>Members</h3><table><tr><th>Member</th><th>Axial MN</th><th>Bending MN·m</th><th>Stress ' + S.unitS + '</th></tr>';
    M.members.forEach(function (m) { var q = by[m.id]; h += '<tr><td>' + m.name + '</td><td>' + z3(q.N / 1e6) + '</td><td>' + z3(q.M / 1e6) + '</td><td>' + zR(q.sig, 's') + '</td></tr>'; });
    h += '</table><p>Axial: plus is tension. Bending is the largest moment along the member. Stress is the nominal beam stress from axial force and bending with the wall and stiffeners in the model settings; it leaves out local plate bending and joint hot spots.' + (S.opts.strut === 'bar' ? ' A strut that is a bar bends only under a load across it, such as its own weight, like a beam on two pins.' : '') + '</p>';
    h += stressTable();
    var st = M.members.filter(function (m) { return m.type === 'strut' && by[m.id].N < 0; });
    if (st.length) {
      var pcr = eulerLoad();
      h += '<h3>Struts in compression</h3><p>' + st.map(function (m) { return m.name + ' carries ' + f3(-by[m.id].N / 1e6) + ' MN, ' + pct(-by[m.id].N, pcr) + ' of its Euler buckling load'; }).join('. ') + '. Euler load of one strut with pinned ends over ' + trim(eulerLen(), 1) + ' m: ' + f3(pcr / 1e6) + ' MN for the ' + trim(S.opts.g.st.t, 1) + ' mm wall in the model settings.</p>';
    }
    h += '<h3>Support reactions</h3><table><tr><th>Support</th><th>X MN</th><th>Y MN</th><th>Z MN</th></tr>';
    function who(q) { return M.nodes[q.n].name + '<br><span style="color:var(--muted);font-size:12.5px">' + S.supports.filter(function (x) { return keyIx[x.key] === q.n; }).map(function (x) { return SUP[x.type].name; }).join(' + ') + '</span>'; }
    r.reactions.forEach(function (q) { h += '<tr><td>' + who(q) + '</td><td>' + z3(q.r[0] / 1e6) + '</td><td>' + z3(q.r[1] / 1e6) + '</td><td>' + z3(q.r[2] / 1e6) + '</td></tr>'; });
    if (r.relief) h += '<tr><td colspan="4">No supports: the floater is free, and inertia relief balances the loads.</td></tr>';
    h += '<tr><th>' + (r.relief ? 'Inertia forces' : 'Sum of reactions') + '</th><th>' + z3(r.sums.r[0] / 1e6) + '</th><th>' + z3(r.sums.r[1] / 1e6) + '</th><th>' + z3(r.sums.r[2] / 1e6) + '</th></tr>';
    h += '<tr><th>Sum of loads</th><th>' + z3(r.sums.f[0] / 1e6) + '</th><th>' + z3(r.sums.f[1] / 1e6) + '</th><th>' + z3(r.sums.f[2] / 1e6) + '</th></tr></table>';
    var mom = r.reactions.filter(function (q) { return Math.hypot(q.r[3], q.r[4], q.r[5]) > 1e3; });
    if (mom.length) {
      h += '<table><tr><th>Fixing moment</th><th>X MN·m</th><th>Y MN·m</th><th>Z MN·m</th></tr>';
      mom.forEach(function (q) { h += '<tr><td>' + who(q) + '</td><td>' + z3(q.r[3] / 1e6) + '</td><td>' + z3(q.r[4] / 1e6) + '</td><td>' + z3(q.r[5] / 1e6) + '</td></tr>'; });
      h += '</table>';
    }
    h += '<h3>Model</h3><p>' + r.nNodes + ' nodes, ' + r.nElems + ' elements, ' + r.nFree + ' unknowns. ' + modelLine() + '</p>' + FEMRef.lines(elements3());
    h += LIMITS;
    $('det3Body').innerHTML = h; $('det3Title').textContent = 'Results';
  }
  function waterDetails(r) {
    var w = ui.wat, W = S.water, g = 9.81, h = '<h3>In the water</h3>', p = w.parts;
    function row(name, f) { return '<tr><td>' + name + '</td><td>' + z3(f[0] / 1e6) + '</td><td>' + z3(f[1] / 1e6) + '</td><td>' + z3(f[2] / 1e6) + '</td></tr>'; }
    h += '<p>Draft ' + trim(w.draft, 2) + ' m (waterline at z = ' + trim(w.zwl, 2) + ' m), water density ' + grp(W.rho) + ' kg/m&sup3;. Steel ' + grp(w.steel / 1000) + ' t, topside ' + grp(w.top / 1000) + ' t on the centre column, ballast ' + grp(w.ballast / 1000) + ' t spread along the pontoons' + (W.how === 'draft' ? ', worked out so the weight equals the buoyancy at this draft' : '') + '. Buoyancy ' + f3(w.buoy / 1e6) + ' MN = ρ g × ' + grp(w.buoy / (W.rho * g)) + ' m&sup3; under water.</p>';
    if (W.wave) { var a = w.wave; h += '<p>Wave: height ' + trim(a.H, 2) + ' m, period ' + trim(a.T, 2) + ' s, water depth ' + trim(a.h, 1) + ' m, heading ' + trim(a.dir, 1) + '°, phase ' + trim(a.phase, 1) + '° at the centre. Wavelength ' + f3(a.L) + ' m (k = ' + a.k.toPrecision(4) + ' 1/m, from ω&sup2; = g k tanh k h). Struts: CD ' + trim(W.CD, 2) + ', CM ' + trim(W.CM, 2) + '.</p>'; }
    var wt = [0, 0, -(w.steel + w.top + w.ballast) * g], tot = [0, 1, 2].map(function (i) { return p.still.F[i] + p.wave.F[i] + p.morison.F[i] + wt[i]; });
    h += '<table><tr><th>Load</th><th>X MN</th><th>Y MN</th><th>Z MN</th></tr>' + row('Still-water pressure', p.still.F) + (W.wave ? row('Wave pressure on the hull', p.wave.F) + row('Morison on the struts', p.morison.F) : '') + row('Weight: steel, topside, ballast', wt) + '<tr><th>Out of balance</th><th>' + z3(tot[0] / 1e6) + '</th><th>' + z3(tot[1] / 1e6) + '</th><th>' + z3(tot[2] / 1e6) + '</th></tr></table>';
    if (r.relief) { var ac = r.relief.a; h += '<p>Nothing holds the floater, so this out-of-balance load speeds it up: ' + AX.map(function (x, i) { return x + ' ' + f3(ac[i]); }).join(', ') + ' m/s&sup2; and turning ' + AX.map(function (x, i) { return x + ' ' + f3(ac[3 + i]); }).join(', ') + ' rad/s&sup2; about its centre of mass (mass ' + grp(r.relief.mass / 1000) + ' t). That acceleration times the mass of each part is added back as a load, so the whole is in balance, and the movements are measured from where the floater is on average.</p>'; }
    else h += '<p>The supports take the out-of-balance load.</p>';
    return h;
  }
  function fPk(v) { var a = Math.abs(v); if (!isFinite(v)) return '\u2013'; return a >= 1e-4 && a < 1e4 ? String(+v.toPrecision(3)) : v.toExponential(2); }   // three figures
  function modeDetails() {
    var h = '<p>Vibration modes of the hull structure alone, free in the air. Tap a row to watch that mode. ' + FEMCount.WHERE + '</p><table class="modes m3"><tr><th>Mode</th><th>Frequency Hz</th><th>Period s</th><th>Peak 1/&radic;kg</th><th>Modal mass</th><th>Moves</th></tr>';
    ui.modes.list.forEach(function (q, i) { h += '<tr class="pick' + (i === ui.modeIx ? ' cur' : '') + '" data-mi3="' + i + '"><td>' + (i + 1) + '</td><td>' + f3(q.f) + '</td><td>' + f3(1 / q.f) + '</td><td>' + fPk(q.peak) + '</td><td>' + fPk(100 * q.mm / ui.modes.mass) + ' %</td><td>' + (q.local ? 'Struts' : 'Hull') + '</td></tr>'; });
    h += '</table><p><b>Peak</b> is the largest movement anywhere on the hull surface once the mode shape is scaled to unit modal mass (&phi;&#7488;M&phi; = 1, where M also holds the turning inertia of the members), the scaling FE programs usually report. The color scale runs from 0 to this value. <b>Modal mass</b> is 1/peak&sup2;, the mass that moves with the shape when its largest movement is 1, given as a share of the mass of the hull structure. A mode has no size of its own, so neither value is a deflection.</p>';
    h += '<p>The six free-body motions come first and are left out. Modes with the same frequency come in pairs because the hull has three equal arms; any mix of such a pair is a mode too, so the peak and modal mass of a pair can differ from another program\u2019s. In a mode marked Struts, the thin struts swing on their own and the rest of the hull hardly moves; those frequencies depend on the strut wall in the model settings.' + (S.opts.strut === 'bar' ? ' Struts that are bars have no bending of their own, so there are no such modes now.' : '') + '</p>';
    h += '<p>Mass in the model: ' + grp(ui.modes.mass / 1000) + ' t for the hull structure alone, with no ballast, tower, turbine or water moving with the hull. In the water all of those add mass, so the real frequencies are lower than these.</p>';
    $('det3Body').innerHTML = h; $('det3Title').textContent = 'Vibration modes';
  }
  var LIMITS = '<h3>What this model can and cannot show</h3><p>It shows how the hull works as a frame: which members carry a load, how the forces split between pontoons and struts, how much the whole hull bends, and what changes when you alter a wall thickness or leave the struts out.</p>' +
    '<p>Stiffeners count only as extra area spread round the wall, and bulkheads only as mass spread along their member. It cannot show plate stresses, what stiffeners and bulkheads do locally, stress peaks at the joints, buckling of plates or shells, fatigue, or motions in waves. Water pressure and waves come in as a snapshot: the hull is held at its draft, the wave pressure ignores how the hull changes the wave, the columns and pontoons get no drag, and an unsupported floater is balanced by inertia relief. The tilt on water springs is rough and is not the real floating stability. For more you need a shell model and a hydrodynamic analysis.</p>';

  /* ---------- page ---------- */
  var ICON = {
    view: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>',
    support: '<svg viewBox="0 0 24 24"><path d="M12 5l6 10H6z"/><path d="M4 19h16"/></svg>',
    load: '<svg viewBox="0 0 24 24"><path d="M12 3v14"/><path d="m6 12 6 6 6-6"/><path d="M5 21h14"/></svg>',
    erase: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
    select: '<svg viewBox="0 0 24 24"><path d="M4 4h3M11 4h2M4 4v3M4 11v2M4 17v3h3"/><path d="M10 10l10 3.5-4.2 1.6L14 19.5z"/></svg>',
    modes: '<svg viewBox="0 0 24 24"><path d="M2 12c2.5-8 5-8 7.5 0s5 8 7.5 0 3.5-5 5-3"/></svg>',
    solve: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
  };
  /* the 2D menu's own examples, so that every menu offers the same list */
  function add(parent, html, before) { var t = document.createElement('div'); t.innerHTML = html; var out = []; while (t.firstChild) { out.push(t.firstChild); parent.insertBefore(t.firstChild, before || null); } return out; }
  function mount() {
    var app = $('app'), top = $('top');
    stage = $('stage');
    add(top, '<button id="b3Fit" class="ib" aria-label="Fit the model to the screen">' + ICON.fit + '</button><button id="b3Menu" class="ib" aria-label="How to use, examples and reference" aria-controls="menu" aria-expanded="false">' + ICON.menu + '</button>', $('bUndo'));
    add(stage, '<canvas id="cv3" role="img" aria-label="3D view of the floater. Drag to turn, two fingers to move and zoom, tap a point to pick it."></canvas><canvas id="ov3" aria-hidden="true"></canvas>', $('toast'));
    add(document.body, '<div id="toast3" role="status" aria-live="polite" hidden></div>');
    var dirs = ''; [0, 1, 2].forEach(function (a) { dirs += '<button class="chip" data-d3="' + a + '+" aria-label="Along plus ' + AX[a] + '">+' + AX[a] + '</button><button class="chip" data-d3="' + a + '-" aria-label="Along minus ' + AX[a] + '">&minus;' + AX[a] + '</button>'; });
    add(app, '<section id="opts3">' +
      '<div id="o3View" class="orow"><span class="hint" id="h3View">Drag to turn. Two fingers to move and zoom.</span><button id="t3Mesh" class="chip">Beam model</button><button id="t3Clip" class="chip" aria-label="Section: cut the model open with a plane">Section</button><button id="b3Params" class="chip">Parameters</button></div>' +
      '<div id="clip3" class="crow" hidden><div class="seg" role="group" aria-label="The plane cuts across this axis"><button data-ca="0">X</button><button data-ca="1">Y</button><button data-ca="2">Z</button></div>' +
      '<button id="b3Flip" class="chip" aria-label="Show the other side of the cut">Flip</button>' +
      '<div class="cpos"><button id="b3ClipDn" class="cstep" aria-label="Move the plane back 0.25 m">&#8722;</button><input id="clip3Pos" type="range" aria-label="Where the section plane sits"><button id="b3ClipUp" class="cstep" aria-label="Move the plane on 0.25 m">+</button></div>' +
      '<span class="hint" id="h3Clip" hidden>The hull is empty inside. Add stiffeners and bulkheads in Parameters.</span></div>' +
      '<div id="o3Select" class="orow" hidden><div class="seg" role="group" aria-label="What to select"><button data-f3="p">Point</button><button data-f3="m">Member</button><button data-f3="f">Hull face</button></div>' +
      '<div class="seg" role="group" aria-label="How to select"><button data-w3="tap">Tap</button><button data-w3="box">Box</button></div><span class="hint" id="sel3Txt"></span><button id="b3SelClr" class="chip">Clear selection</button></div>' +
      '<div id="o3Support" class="orow" hidden><button class="chip" data-s3="pin">Fixed (pin)</button><button class="chip" data-s3="clamp">Clamp</button><button class="chip" data-s3="roller">Roller</button><button class="chip" data-s3="hold">Sideways hold</button><button class="chip" data-s3="water">Water spring</button><button class="chip" data-s3="moor">Mooring spring</button><button id="b3SupSel" class="chip" hidden></button></div>' +
      '<div id="o3Load" class="orow" hidden><div class="seg"><button data-k3="F">Force</button><button data-k3="M">Moment</button><button data-k3="q">Line</button><button data-k3="p">Pressure</button><button data-k3="w">Water</button></div>' +
      '<label class="val" id="l3Val"><input id="load3Val" type="number" inputmode="decimal" step="any" min="0" aria-label="Load value"><span id="load3Unit">MN</span></label>' +
      '<div class="dirs" id="dirs3">' + dirs + '<button class="chip" id="t3Vec" aria-label="Along a direction vector of your own">Vector</button></div>' +
      '<div class="dirs" id="p3Dir" hidden><button class="chip" data-pw="0" aria-label="Pressure pushing into each face">Normal</button><button class="chip" data-pw="1" aria-label="Wind: pushes only on the faces that look into it">Wind</button></div>' +
      '<button id="b3Apply" class="chip" hidden></button>' +
      '<button id="t3Water" class="chip">In water</button><button id="b3WaterP" class="chip" data-par="water">Parameters</button>' +
      '<button id="t3Grav" class="chip">Own weight</button><span class="hint" id="h3Load"></span></div>' +
      '<div id="vec3" class="crow" hidden><span class="hint">Direction</span>' + AX.map(function (a, i) { return '<label class="val vec"><span>' + a.toLowerCase() + '</span><input id="v3' + i + '" type="number" inputmode="decimal" step="any" aria-label="Direction vector ' + a + '"></label>'; }).join('') + '<span class="hint" id="v3Comp"></span></div>' +
      '<div id="wind3" class="crow" hidden><span class="hint">Wind blows along</span>' + AX.map(function (a, i) { return '<label class="val vec"><span>' + a.toLowerCase() + '</span><input id="w3v' + i + '" type="number" inputmode="decimal" step="any" aria-label="Wind direction ' + a + '"></label>'; }).join('') +
      '<label class="val"><input id="w3Spd" type="number" inputmode="decimal" step="any" min="0" aria-label="Wind speed"><span>m/s</span></label><span class="hint" id="w3Txt"></span></div>' +
      '<div id="o3Erase" class="orow" hidden>' +
      '<div class="seg" role="group" aria-label="How to erase"><button data-e3w="tap">Tap</button><button data-e3w="box">Box</button></div>' +
      '<div class="seg" role="group" aria-label="What to remove"><button data-r3w="load">Loads</button><button data-r3w="sup">Supports</button><button data-r3w="both">Both</button></div>' +
      '<span class="hint" id="e3Hint">Tap a support or a load to remove it.</span>' +
      '<button id="b3RmSel" class="chip" hidden>On the selection</button><button id="b3Rm" class="chip danger" hidden></button><button id="b3RmNo" class="chip" hidden>Cancel</button><button id="b3ClearAll" class="chip">Remove all</button></div>' +
      '<div id="o3Result" class="orow" hidden><select id="res3Field" class="rfield" aria-label="Result to show">' + fieldOptions() + '</select><span class="resmax" id="res3Max"></span><button id="b3Peak" class="chip" aria-pressed="false" hidden>Peak</button><div class="stepper"><button id="b3ScaleDown" aria-label="Smaller deformation">&#8722;</button><span id="res3Scale"></span><button id="b3ScaleUp" aria-label="Larger deformation">+</button></div>' +
      '<button id="t3Elastic" class="chip">Bending only</button><button id="b3Replay" class="chip">Replay</button><button id="rg3RangeBtn" class="chip" hidden>Range</button><button id="b3Details" class="chip">Details</button><button class="chip" data-par>Parameters</button></div>' + FEMRange.rowHtml('rg3') +
      '<div id="o3Modes" class="orow" hidden><div class="stepper"><button id="b3ModePrev" aria-label="Previous mode">&#8249;</button><span id="res3Mode" class="w3"></span><button id="b3ModeNext" aria-label="Next mode">&#8250;</button></div>' +
      '<span class="hint" id="res3Where"></span><div class="stepper"><button id="b3AmpDown" aria-label="Smaller swing">&#8722;</button><span id="res3Amp"></span><button id="b3AmpUp" aria-label="Larger swing">+</button></div><button id="b3ModeList" class="chip">Details</button>' + FEMCount.row('3d') + '<button class="chip" data-par>Parameters</button></div>' +
      '</section><nav id="tools3">' +
      '<button data-m3="view">' + ICON.view + '<span>View</span></button><button data-m3="select">' + ICON.select + '<span>Select</span></button><button data-m3="support">' + ICON.support + '<span>Support</span></button><button data-m3="load">' + ICON.load + '<span>Load</span></button>' +
      '<button data-m3="erase">' + ICON.erase + '<span>Erase</span></button><button id="b3Solve">' + ICON.solve + '<span>Solve</span></button><button id="b3Modes">' + ICON.modes + '<span>Modes</span></button></nav>');
    var P = ' <span class="tag3">published</span>', A = ' <span class="tag3 a">assumed</span>';
    /* Parameters: the cases and values of the floater. The examples are in the menu (☰), the same list on every screen. */
    add(document.body, '<div id="model3" class="sheet" hidden><div class="head"><h2>Parameters</h2><button class="btn" data-x3>Done</button></div>' +
      '<p>A coarse beam model of the UMaine VolturnUS-S floater for the IEA 15 MW turbine: four columns, three pontoons and three struts, drawn as solids.</p><div id="m3Els"></div>' +
      '<h3 id="h3Cases">Ready-made cases</h3><p id="m3Ask" hidden>Start with one of these cases, or with none and add your own. Done keeps the case it has now.</p><div class="btnrow"><button class="btn" data-c3="thrust">Thrust, afloat</button><button class="btn" data-c3="blocks">Dry, on keel blocks</button><button class="btn" data-c3="waves">Afloat in waves</button><button class="btn" data-c3="empty">No supports or loads</button></div>' +
      '<p><b>Thrust, afloat</b>: rotor thrust ' + THRUST + ' MN and its moment ' + Math.round(THRUST * ARM) + ' MN·m at the tower base, a water spring on each column half way up the pontoons and a mooring spring of 25 kN/m sideways at the fairlead of each outer column, as on 3D Floater [cell/plate]. Only the thrust is applied: the weight and the buoyancy that balance in still water are left out, and the tilt it gives is rough. <b>Dry, on keel blocks</b>: the weight of the steel on three blocks under the outer columns, a what-if case, not a design case. <b>Afloat in waves</b>: the floater free in the water at its 20 m draft, with the weight of the steel, ' + grp(TOPSIDE) + ' t of tower and turbine on the centre column and the ballast that balances them, and a 6 m, 10 s wave head-on along +X with its crest at the centre. Nothing holds it, so inertia relief balances the wave load.</p>' +
      '<h3 id="h3Water">Water and waves</h3>' +
      '<p>Two steps: put the floater in the water and say how deep it sits, then add a wave if you want one. The rest have usual values and are under More settings.</p>' +
      '<label class="switch"><span>Floater in the water</span><input id="sw3Water" type="checkbox"></label>' +
      '<div id="w3Main"><h3>How deep it sits</h3>' +
      '<div class="seg g3" role="group" aria-label="How the floater sits in the water"><button data-wh3="draft">Set the draft</button><button data-wh3="ballast">Set the ballast</button></div>' +
      '<label class="field" id="f3Draft"><span class="name3">Draft, keel to waterline</span><input id="in3Draft" type="number" inputmode="decimal" step="any"><span class="u">m</span></label>' +
      '<label class="field" id="f3Ballast"><span class="name3">Ballast in the pontoons</span><input id="in3Ballast" type="number" inputmode="decimal" step="any"><span class="u">t</span></label>' +
      '<p id="w3Line"></p>' +
      '<h3>Wave</h3><label class="switch"><span>A regular wave</span><input id="sw3Wave" type="checkbox"></label>' +
      '<div id="w3WaveF"><label class="field"><span class="name3">Wave height, trough to crest</span><input id="in3H" type="number" inputmode="decimal" step="any"><span class="u">m</span></label>' +
      '<label class="field"><span class="name3">Period</span><input id="in3T2" type="number" inputmode="decimal" step="any"><span class="u">s</span></label>' +
      '<label class="field"><span class="name3">Heading, from +X towards +Y</span><input id="in3Dir" type="number" inputmode="decimal" step="any"><span class="u">&deg;</span></label>' +
      '<p id="w3Wave"></p></div></div>' +
      '<button class="btn" id="b3WMore" aria-expanded="false">More settings</button>' +
      '<div id="w3More" hidden><p>These rarely need changing. The usual values are the example topside, sea water at 1,025 kg/m&sup3;, 200 m deep water, the wave crest at the centre (phase 0), CD 1 and CM 2.</p>' +
      '<label class="field"><span class="name3">Topside mass on the centre column</span><input id="in3Top" type="number" inputmode="decimal" step="any"><span class="u">t</span></label>' +
      '<label class="field"><span class="name3">Water density</span><input id="in3WRho" type="number" inputmode="decimal" step="any"><span class="u">kg/m&sup3;</span></label>' +
      '<label class="field"><span class="name3">Water depth</span><input id="in3Depth" type="number" inputmode="decimal" step="any"><span class="u">m</span></label>' +
      '<label class="field"><span class="name3">Phase at the centre (0 crest, 180 trough)</span><input id="in3Phase" type="number" inputmode="decimal" step="any"><span class="u">&deg;</span></label>' +
      '<label class="field"><span class="name3">Drag coefficient CD on the struts</span><input id="in3CD" type="number" inputmode="decimal" step="any"><span class="u"></span></label>' +
      '<label class="field"><span class="name3">Inertia coefficient CM on the struts</span><input id="in3CM" type="number" inputmode="decimal" step="any"><span class="u"></span></label>' +
      '<button class="btn" id="b3WUsual">Use the usual values</button></div>' +
      '<p>The water pushes on the wetted hull: the still-water pressure ρ g (waterline − z), and with a wave on, the wave pressure on the hull and Morison forces on the struts. The weight of the steel, the topside on the centre column and the ballast in the pontoons are loads too, so the floater is in balance in still water.</p>' +
      '<h3>How it is worked out</h3><p>The draft sets the waterline. With Set the draft, the ballast is what makes the weight equal the buoyancy; with Set the ballast, the waterline is found so that they are equal. The wave is a linear (Airy) wave with ω&sup2; = g k tanh(k h). On the columns and pontoons its pressure is ρ g a cosh(k(z + h)) / cosh(k h) cos θ, added over the wetted surface up to the still waterline. On the struts the force per metre is ρ CM A u&#775; + &frac12; ρ CD D |u| u across the strut, from the water speed u and acceleration u&#775; there. It is a snapshot at one moment of the wave, with the loads held still.</p>' +
      '<p>With no supports, nothing holds the floater, so the loads that do not balance speed up the whole floater, and that acceleration times the mass of each part is added back as a load (inertia relief). Details lists that acceleration. With supports, they take the out-of-balance part instead.</p>' +
      '<p>It leaves out how the hull changes the wave (diffraction and radiation), drag on the columns and pontoons, the wave above the still waterline, the mooring, and the motions of the floater in waves. Take the wave loads as a first look, not a design load.</p>' +
      FEMCount.field('3d') + '<h3>Members and what is inside them</h3>' +
      '<div class="seg g3" role="group" aria-label="Which members the values below are for">' + GROUPS.map(function (q) { return '<button data-g3="' + q[0] + '">' + q[1] + '</button>'; }).join('') + '</div>' +
      '<label class="field" id="f3Strut"><span class="name3">Struts work as</span><select id="sel3Strut"><option value="beam">Beams</option><option value="bar">Bars</option><option value="off">Left out</option></select></label>' +
      '<label class="field"><span class="name3">Wall thickness' + A + '</span><input id="in3T" type="number" inputmode="decimal" step="any" min="0"><span class="u">mm</span></label>' +
      '<label class="field"><span class="name3">Material' + A + '</span><select id="sel3Mat">' + Object.keys(MATS).map(function (k) { return '<option value="' + k + '">' + MATS[k].name + '</option>'; }).join('') + '<option value="own">Own values</option></select></label>' +
      '<div id="own3" hidden><label class="field"><span class="name3">Elastic modulus E</span><input id="in3E" type="number" inputmode="decimal" step="any" min="0"><span class="u">GPa</span></label>' +
      '<label class="field"><span class="name3">Shear modulus G</span><input id="in3G" type="number" inputmode="decimal" step="any" min="0"><span class="u">GPa</span></label>' +
      '<label class="field"><span class="name3">Density</span><input id="in3Rho" type="number" inputmode="decimal" step="any" min="0"><span class="u">kg/m&sup3;</span></label>' +
      '<label class="field"><span class="name3">Yield strength</span><input id="in3Fy" type="number" inputmode="decimal" step="any" min="0"><span class="u">MPa</span></label></div>' +
      '<div id="in3Inside"><label class="field"><span class="name3">Stiffeners along each one' + A + '</span><input id="in3NS" type="number" inputmode="numeric" step="1" min="0"><span class="u"></span></label>' +
      '<label class="field"><span class="name3">Area of one stiffener</span><input id="in3AS" type="number" inputmode="decimal" step="any" min="0"><span class="u">cm&sup2;</span></label>' +
      '<label class="field"><span class="name3">Bulkheads across each one' + A + '</span><input id="in3NB" type="number" inputmode="numeric" step="1" min="0"><span class="u"></span></label>' +
      '<label class="field"><span class="name3">Bulkhead thickness</span><input id="in3TB" type="number" inputmode="decimal" step="any" min="0"><span class="u">mm</span></label></div>' +
      '<p id="m3Sec"></p>' +
      '<div class="btnrow"><button class="btn" id="b3Example">Example stiffeners and bulkheads</button></div>' +
      '<p>The published shape is the outer hull only, so the inside starts empty and the 50 mm wall stands in for plates and stiffeners together. The example puts ' + EXAMPLE.t + ' mm walls, ' + EXAMPLE.nS + ' stiffeners of ' + EXAMPLE.aS + ' cm&sup2; and ' + EXAMPLE.nB + ' bulkheads of ' + EXAMPLE.tB + ' mm in every column and pontoon, for about the same mass of steel. It is a made-up layout to try, not the real design. Its members bend about a sixth more easily and twist about 40% more easily than with the plain 50 mm wall, because stiffeners add nothing to the twisting or shear stiffness. Switch on Section in the View tools to look inside.</p>' +
      '<label class="switch"><span>Rigid joints inside the columns' + A + '</span><input id="sw3Rigid" type="checkbox"></label>' +
      '<p id="m3Mass"></p><button class="btn" id="b3Reset">Back to the starting values</button>' +
      '<h3>Where the values come from</h3><ul class="l3">' +
      '<li>Outer shape' + P + ': centre column 10 m across, three outer columns 12.5 m across at 51.75 m from the centre, keel 20 m below and top 15 m above the waterline, pontoons 12.5 m wide and 7 m high, struts 0.91 m across. From the NREL report TP-5000-76773 and the IEA 15 MW reference model.</li>' +
      '<li>Pontoon ends' + A + ': each pontoon is taken to run from the centre axis to the axis of its outer column, and the part inside a column is not counted.</li>' +
      '<li>Check' + P + ': the volume under water from this shape is 20,206 m&sup3;, the same as in the report.</li>' +
      '<li>Hull wall 50 mm' + A + ': the report gives no plate thickness. 50 mm is the wall in the public RAFT model of this floater. It stands for plates and stiffeners together and gives 3,958 t of steel against 3,914 t published. The real hull is probably somewhat less stiff.</li>' +
      '<li>Strut wall 25 mm' + A + ': the report gives none. Change it to see what it does.</li>' +
      '<li>Stiffeners and bulkheads' + A + ': the report shows none, so both start at 0. If you add them, thin the wall too, or the steel is counted twice. A stiffener counts as extra area spread evenly round the wall, with its own centre 0.2 m inside it, so it adds to the area and to the bending stiffness, but not to the twisting or shear stiffness. A bulkhead counts as mass only, spread along its member. The inside is drawn as a sketch: stiffeners as lines just inside the wall and bulkheads evenly spaced.</li>' +
      '<li>Aluminium 5083' + A + ': E 70 GPa, G 26.3 GPa, 2,660 kg/m&sup3; and yield 215 MPa are typical handbook values for H116 or H321 plate away from welds. Beside a weld, or in the soft O temper, the yield is about 125 MPa. Steel S355 has a nominal yield of 355 MPa up to 16 mm plate, falling to 335 MPa for plate 40 to 63 mm thick, such as the 50 mm wall. Set your own yield under Own values if it matters. The yield only sets when a stress gets a warning.</li>' +
      '<li>Steel E 200 GPa, G 79.3 GPa, 7,850 kg/m&sup3;' + A + ': the report gives these for the tower steel; the hull steel is taken as the same.</li>' +
      '<li>Thrust 2.5 MN' + A + ': worked out from the published thrust coefficient 0.804 at 10.59 m/s on the 240 m rotor, with air at 1.225 kg/m&sup3;. Its moment is that force 135 m above the tower base (hub height 150 m' + P + ').</li>' +
      '<li>Water springs' + A + ': each column is held up by the weight of sea water (1,025 kg/m&sup3;) on its waterline area: 0.79 MN/m for the centre column and 1.23 MN/m for an outer one, acting on the column’s middle half way up the pontoons, where they join it. That is only part of a floater’s real stability, so the tilt is rough.</li>' +
      '<li>Tower and turbine weigh 22.1 MN' + P + ' (1,263 t and 991 t). Add it as a force along &minus;Z on the top of the centre column if you want it.</li></ul>' +
      '<h3>What the model assumes</h3><p>Each member is one line of beam elements with bending, shear, axial and twisting stiffness (Timoshenko beams), small movements, elastic material. Members join rigidly. Inside a column the pontoon and strut ends are tied to the column axis by rigid links, which you can switch off. Struts set to Bars have pinned ends and carry force along their length only. Lengths in metres, forces in MN, line loads in kN/m, movements in mm. Z points up, X from column 1 towards the centre.</p>' +
      LIMITS + '</div>' +
      '<div id="details3" class="sheet" hidden><div class="head"><h2 id="det3Title">Results</h2><button class="btn" data-x3>Done</button></div><div id="det3Body"></div></div>');
    var exRow = document.querySelector('#menu .btnrow');
    if (exRow) add(exRow, '<button class="btn" id="b3Ex">' + NAME3 + '</button>', exRow.firstChild);   // first among the beams
    var how2 = document.querySelector('#menu [data-how]');   // how to use this screen, shown when the menu is opened from it
    if (how2) add(how2.parentNode, '<div data-how="3d" hidden><h3>How to use</h3><ol><li><b>View</b>: drag to turn, two fingers to move and zoom. <b>Section</b> cuts the model open with a plane, and <b>Parameters</b> holds the ready-made cases, the walls and materials, the water and the wave.</li><li><b>Select</b>: choose Point, Member or Face, then tap them one by one or drag a box. Support and Load then work on the selection.</li><li><b>Support</b>: pick a type, then tap a point: fixed, clamp, roller, sideways hold, a water spring (it goes on its column half way up the pontoons) or a mooring spring.</li><li><b>Load</b>: a force or a moment on a point, a line load on a member, a pressure on a face, or the water and its wave.</li><li><b>Erase</b>: tap a support or a load to take it off.</li><li><b>Solve</b> shows the deformed shape coloured by movement or stress, and <b>Modes</b> the natural frequencies and each vibration mode; pick how many beside it or in Parameters, up to 30.</li><li><b>Range</b> under the picture has <b>Auto</b>, which stresses start with: the colours end at the stress that 99 % of the surface stays below, where a peak would else leave everything blue. <b>Full range</b> runs to the highest, or type two numbers. <b>Peak</b>, off to start with, pins the highest stress with its value, which the scale then names too: tap the pin to see it close by, and again to go back.</li></ol></div>', how2.nextSibling);
    /* picked from a menu, the floater asks next for the case to start with: one of the ready-made ones, or none */
    cv = $('cv3'); rctx = cv.getContext('2d'); ov = $('ov3'); ctx = ov.getContext('2d');
  }
  /* a second tap within a few seconds confirms a step that throws work away */
  function again(btn, txt) {
    if (btn._arm) { clearTimeout(btn._arm); btn._arm = 0; btn.textContent = btn._txt; return true; }
    btn._txt = btn.textContent; btn.textContent = txt;
    btn._arm = setTimeout(function () { btn._arm = 0; btn.textContent = btn._txt; }, 3500); return false;
  }
  function setupKey(q) { return JSON.stringify([q.supports.map(function (x) { return x.key + '|' + x.type; }).sort(), q.loads.map(function (x) { return [x.key, x.kind, x.axis, x.val, x.d || ''].join('|'); }).sort(), q.dloads.map(function (x) { return [x.member, x.axis, x.val, x.d || ''].join('|'); }).sort(), (q.floads || []).map(function (x) { return [x.f, x.val, x.d || ''].join('|'); }).sort(), !!q.gravity, !!(q.water && q.water.on), !!(q.water && q.water.on && q.water.wave)]); }
  function custom() { var cur = setupKey(S); return !Object.keys(CASES).some(function (id) { var t = { supports: [], loads: [], dloads: [], floads: [], gravity: false }; setCase(t, id); return setupKey(t) === cur; }); }
  /* a value of the model changed: rebuild it, say what went with it, and solve again if a result was on screen */
  function rebuilt() {
    var was = ui.mode === 'result' && !!ui.result, hadModes = ui.mode === 'modes' && !!ui.modes, lost = remodel(), msg = [];
    massLine(); syncEls(); changed();   // changed() also brings the section controls up to date
    if (was) solve();         // after the solve, so its own notice does not hide the one below
    if (lost > 0) msg.push(lost + (lost === 1 ? ' support or load on the struts was' : ' supports or loads on the struts were') + (S.opts.strut === 'bar' ? ' removed: a bar has no points along it.' : ' removed with them.'));
    if (hadModes) msg.push('The modes were for the old values, so they are closed. Open Modes again to work them out.');
    if (msg.length) toast(msg.join(' ') + (was && warnings().length ? ' The result has a warning: see Details.' : ''), 'warn', 6000);
  }
  function bind() {
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ['touchstart', 'touchmove'].forEach(function (n) { cv.addEventListener(n, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    if ($('b3Ex')) $('b3Ex').addEventListener('click', function () { var was = ui.on; $('backdrop').click(); if (was) return; open(); askCase(); });   // picked again where it already is: the menu only closes
    $('b3Fit').addEventListener('click', function () { if (ui.look) { setSection(ui.look.clip); ui.look = null; sync(); } FLY = null; still(); cam.az = AZ0; cam.el = EL0; fitView(); draw(); saveSoon(); });
    $('b3Menu').addEventListener('click', function () {   // the examples, the same menu as on the other screens, with how to use this one
      each('#menu [data-how]', function (d) { d.hidden = d.getAttribute('data-how') !== '3d'; });
      each('#menu .btnrow .btn', function (b) { var on = b.id === 'b3Ex'; b.classList.toggle('cur', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      openSheet('menu');
    });
    /* Parameters, from the rows of View, Solve and Modes, and from Load with the water picked, where it opens at Water and waves */
    each('#b3Params, #o3Result [data-par], #o3Modes [data-par], #o3Load [data-par]', function (b) { b.addEventListener('click', function () {
      syncSheet(); syncWater(); $('m3Ask').hidden = true; openSheet('model3');
      if (b.getAttribute('data-par') === 'water') { var m = $('model3'), c = $('h3Water'), hd = m.querySelector('.head'); if (c) m.scrollTop = Math.max(0, c.offsetTop - (hd ? hd.offsetHeight : 0) - 8); }
    }); });
    each('#menu [data-close]', function (b) { b.addEventListener('click', closeSheets); });
    $('backdrop').addEventListener('click', closeSheets);
    each('[data-x3]', function (b) { b.addEventListener('click', closeSheets); });
    each('#tools3 button[data-m3]', function (b) { b.addEventListener('click', function () { setMode(b.getAttribute('data-m3')); }); });
    $('b3Solve').addEventListener('click', solve);
    $('b3Modes').addEventListener('click', function () { blurLoad(); showModes(); });
    FEMCount.bind('3d', setCount);
    $('t3Mesh').addEventListener('click', function () { S.mesh = !S.mesh; save(); sync(); draw(); });
    each('[data-s3]', function (b) { b.addEventListener('click', function () { ui.sup = b.getAttribute('data-s3'); sync(); }); });
    each('[data-f3]', function (b) { b.addEventListener('click', function () { ui.sel3.on = b.getAttribute('data-f3'); hideToast(); sync(); draw(); }); });
    each('[data-w3]', function (b) { b.addEventListener('click', function () { ui.sel3.way = b.getAttribute('data-w3'); toast(ui.sel3.way === 'box' ? 'Drag a box to select. Two fingers still move and zoom.' : 'Tap to select. Drag to turn the model.'); sync(); draw(); }); });
    $('b3SelClr').addEventListener('click', function () { ui.sel3.L[ui.sel3.on] = []; toast('Selection cleared.'); sync(); draw(); });
    $('b3SupSel').addEventListener('click', supSel);
    $('b3Apply').addEventListener('click', function () { blurLoad(); applySel(); });
    each('[data-pw]', function (b) { b.addEventListener('click', function () { ui.pw = b.getAttribute('data-pw') === '1'; if (ui.pw) toast('Wind pushes only on the faces that look into it: p times the cosine of the angle, along the face normal.'); sync(); draw(); }); });
    [0, 1, 2].forEach(function (i) { var wi = $('w3v' + i); wi.addEventListener('input', function () { var v = parseFloat(wi.value); ui.wvec[i] = isFinite(v) && Math.abs(v) <= 1e6 ? v : 0; $('w3Txt').textContent = vecOk(ui.wvec) ? 'p = ½ · 1.225 · V²' : 'Give the wind direction at least one value that is not 0.'; }); wi.addEventListener('keydown', function (e) { if (e.key === 'Enter') wi.blur(); }); });
    var wsp3 = $('w3Spd');
    wsp3.addEventListener('input', function () { var v = parseFloat(wsp3.value); if (isFinite(v) && v > 0 && v <= 500) { ui.val.p = +(0.5 * RHO_AIR * v * v / 1e3).toPrecision(6); $('load3Val').value = String(ui.val.p); } });
    wsp3.addEventListener('keydown', function (e) { if (e.key === 'Enter') wsp3.blur(); });
    each('[data-k3]', function (b) { b.addEventListener('click', function () { blurLoad(); ui.kind = b.getAttribute('data-k3'); sync(); draw(); }); });
    each('[data-d3]', function (b) { b.addEventListener('click', function () { var d = b.getAttribute('data-d3'); ui.axis = +d.charAt(0); ui.sign = d.charAt(1) === '-' ? -1 : 1; ui.useVec = false; sync(); }); });
    $('t3Vec').addEventListener('click', function () { ui.useVec = !ui.useVec; sync(); if (ui.useVec) toast('Type the direction as x, y, z. The load acts along it with the value you entered.'); });
    [0, 1, 2].forEach(function (i) { var vi = $('v3' + i); vi.addEventListener('input', function () { var v = parseFloat(vi.value); ui.vec[i] = isFinite(v) && Math.abs(v) <= 1e6 ? v : 0; vecLine(); }); vi.addEventListener('keydown', function (e) { if (e.key === 'Enter') vi.blur(); }); });
    $('t3Water').addEventListener('click', function () { S.water.on = !S.water.on; toast(S.water.on ? waterTag() + '.' + (S.supports.length ? ' The supports take what does not balance.' : ' Nothing holds it, so inertia relief balances it.') : 'The water is taken away.'); changed(); });
    $('sw3Water').addEventListener('change', function () { S.water.on = this.checked; changed(); syncWater(); });
    $('sw3Wave').addEventListener('change', function () { S.water.wave = this.checked; changed(); syncWater(); });
    $('b3WMore').addEventListener('click', function () { ui.wMore = !ui.wMore; syncWater(); });
    $('b3WUsual').addEventListener('click', function () {
      var d = water0(), W = S.water, same = ['top', 'rho', 'h', 'phase', 'CD', 'CM'].every(function (k) { return W[k] === d[k]; });
      if (same) { toast('These are already the usual values.'); return; }
      ['top', 'rho', 'h', 'phase', 'CD', 'CM'].forEach(function (k) { W[k] = d[k]; }); changed(); syncWater(); toast('Topside, density, depth, phase, CD and CM are back to the usual values.');
    });
    each('[data-wh3]', function (b) { b.addEventListener('click', function () {
      var W = S.water, h = b.getAttribute('data-wh3'); if (h === W.how) return;
      var st = waterState(); if (!st.err) { if (h === 'ballast') W.ballast = Math.round(st.ballast / 1000); else W.draft = +st.draft.toFixed(2); }   // start from where it floats now
      W.how = h; changed(); syncWater();
    }); });
    [['in3Draft', 'draft', 'The draft'], ['in3Ballast', 'ballast', 'The ballast'], ['in3Top', 'top', 'The topside mass'], ['in3WRho', 'rho', 'The water density'], ['in3H', 'H', 'The wave height'], ['in3T2', 'T', 'The period'], ['in3Depth', 'h', 'The water depth'], ['in3Dir', 'dir', 'The heading'], ['in3Phase', 'phase', 'The phase'], ['in3CD', 'CD', 'CD'], ['in3CM', 'CM', 'CM']].forEach(function (q) {
      var el = $(q[0]);
      el.addEventListener('change', function () {
        var v = parseFloat(el.value), lim = WLIM[q[1]];
        if (!isFinite(v) || v < lim[0] || v > lim[1]) { toast(q[2] + ' goes from ' + trim(lim[0], 2) + ' to ' + grp(lim[1]) + '.', 'warn'); syncWater(); return; }
        if (q[1] === 'h' && v < GEO.zk * -1) { toast('The water must be deeper than the 20 m keel.', 'warn'); syncWater(); return; }
        S.water[q[1]] = v; changed(); syncWater();
      });
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.blur(); });
    });
    var inp = $('load3Val');
    inp.addEventListener('input', function () { var v = parseFloat(inp.value); ui.val[ui.kind] = isFinite(v) && v > 0 && v <= 1e6 ? v : 0; });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });
    $('t3Grav').addEventListener('click', function () { if (S.water.on) { toast('In the water the weight of the steel, topside and ballast is always a load.'); return; } S.gravity = !S.gravity; toast(S.gravity ? 'The weight of the steel is now a load.' : 'The weight of the steel is left out.'); changed(); });
    each('[data-e3w]', function (b) { b.addEventListener('click', function () { ui.rm.way = b.getAttribute('data-e3w'); rmCancel(); sync(); draw(); toast(ui.rm.way === 'box' ? 'Drag a box: the loads and supports fully inside it are marked, and Remove takes them away. Two fingers still move and zoom.' : 'Tap a support or a load to remove it.'); }); });
    each('[data-r3w]', function (b) { b.addEventListener('click', function () { ui.rm.what = b.getAttribute('data-r3w'); sync(); draw(); }); });
    $('b3RmSel').addEventListener('click', rmSel);
    $('b3Rm').addEventListener('click', doRm);
    $('b3RmNo').addEventListener('click', function () { rmCancel(); sync(); draw(); toast('Nothing was removed.'); });
    $('toast3').addEventListener('click', function (e) { if (e.target && e.target.id === 'b3Undo' && undo3) { var u = undo3; hideToast(); u(); } });
    $('b3ClearAll').addEventListener('click', function () {
      if (!(S.supports.length + S.loads.length + S.dloads.length + S.floads.length) && !S.gravity && !S.water.on) { toast('There is nothing to remove.'); return; }
      if (!again(this, 'Tap again to remove all')) return;
      var before = snap3(); S.supports = []; S.loads = []; S.dloads = []; S.floads = []; S.gravity = false; S.water.on = false; removed('All supports and loads removed.', before);
    });
    $('b3ScaleDown').addEventListener('click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.max(0, i - 1)]; sync(); draw(); });
    $('b3ScaleUp').addEventListener('click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.min(STEPS.length - 1, i + 1)]; sync(); draw(); });
    $('t3Elastic').addEventListener('click', function () { ui.elastic = !ui.elastic; delete ui.ranges.u; setField(true); sync(); replay(); });   // the bending alone is far smaller, so a movement range set by hand would not fit it
    $('b3Replay').addEventListener('click', replay);
    $('b3Peak').addEventListener('click', function () { setPeak(!ui.peak); });
    $('res3Field').addEventListener('change', function () {
      var f = fieldOf(this.value);
      if (f.none) { toast(f.none, '', 7000); this.value = ui.field; return; }
      ui.field = f.id; setField(false); sync(); draw(); hideToast();
    });
    $('b3Details').addEventListener('click', function () { if (ui.result) { details(); openSheet('details3'); } });
    ui.rg = FEMRange.control('rg3', {
      field: function () { return ui.mode === 'result' && ui.result ? fieldOf(ui.field) : null; },
      scale: scaleOf,
      setUnit: function (kd, u) { if (kd === 'u') S.unitU = u; else S.unitS = u; },
      ranges: function () { return ui.ranges; },
      apply: function () { setField(false); save(); sync(); draw(); },
      toast: function (m) { toast(m, '', 6000); }
    });
    $('b3ModePrev').addEventListener('click', function () { var n = ui.modes.list.length; ui.modeIx = (ui.modeIx + n - 1) % n; setModeShape(); sync(); draw(); });
    $('b3ModeNext').addEventListener('click', function () { ui.modeIx = (ui.modeIx + 1) % ui.modes.list.length; setModeShape(); sync(); draw(); });
    $('b3AmpDown').addEventListener('click', function () { ui.amp = AMPS[Math.max(0, AMPS.indexOf(ui.amp) - 1)]; sync(); });
    $('b3AmpUp').addEventListener('click', function () { ui.amp = AMPS[Math.min(AMPS.length - 1, AMPS.indexOf(ui.amp) + 1)]; sync(); });
    $('b3ModeList').addEventListener('click', function () { if (ui.modes) { modeDetails(); openSheet('details3'); } });
    $('det3Body').addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== this && !(el.getAttribute && el.getAttribute('data-mi3') !== null)) el = el.parentNode;
      if (el && el !== this && ui.modes && ui.mode === 'modes') { ui.modeIx = Math.max(0, Math.min(ui.modes.list.length - 1, +el.getAttribute('data-mi3') || 0)); closeSheets(); setModeShape(); sync(); draw(); }
    });
    each('[data-c3]', function (b) { b.addEventListener('click', function () {
      var id = b.getAttribute('data-c3');
      if (custom() && !again(b, 'Tap again to replace yours')) return;
      setCase(S, id); remodel(); closeSheets(); ui.mode = 'view'; changed(); toast(id === 'empty' ? 'Supports and loads cleared.' : CASES[id].name + ' is set up. Press Solve.');
    }); });
    /* the section plane */
    $('t3Clip').addEventListener('click', function () {
      var c = S.clip; c.on = !c.on;
      if (c.on) c.sgn = basis().d[c.axis] >= 0 ? 1 : -1;   // the half towards you is taken away
      if (ui.look) ui.look.clip = Object.assign({}, c);
      setClip(); save(); sync(); draw(); resizeSoon();
    });
    each('[data-ca]', function (b) { b.addEventListener('click', function () {
      var c = S.clip, a = +b.getAttribute('data-ca'); if (a === c.axis) return;
      c.axis = a; c.pos = clamp(a === 2 ? -10 : 0, BB[a][0], BB[a][1]); c.sgn = basis().d[a] >= 0 ? 1 : -1;
      setClip(); save(); sync(); draw();
    }); });
    $('clip3Pos').addEventListener('input', function () { var v = parseFloat(this.value); if (!isFinite(v)) return; S.clip.pos = v; setClip(); this.setAttribute('aria-valuetext', clipText()); draw(); saveSoon(); });
    [['b3ClipDn', -1], ['b3ClipUp', 1]].forEach(function (p) { $(p[0]).addEventListener('click', function () {
      var c = S.clip, lo = BB[c.axis][0], hi = BB[c.axis][1], v = Math.round((c.pos + 0.25 * p[1]) * 4) / 4;
      c.pos = Math.max(lo, Math.min(hi, v)); setClip(); sync(); save(); draw();
    }); });
    $('b3Flip').addEventListener('click', function () { S.clip.sgn = -S.clip.sgn; setClip(); save(); draw(); });
    /* the values of one group of members */
    each('[data-g3]', function (b) { b.addEventListener('click', function () { ui.grp = b.getAttribute('data-g3'); syncSheet(); }); });
    [['in3T', 't'], ['in3E', 'E'], ['in3G', 'G'], ['in3Rho', 'rho'], ['in3Fy', 'fy'], ['in3NS', 'nS'], ['in3AS', 'aS'], ['in3NB', 'nB'], ['in3TB', 'tB']].forEach(function (q) {
      $(q[0]).addEventListener('change', function () {
        var a = S.opts.g[ui.grp], k = q[1], lim = k === 't' && ui.grp === 'st' ? LIM.tSt : LIM[k], whole = k === 'nS' || k === 'nB', v = parseFloat(this.value);
        if (!(isFinite(v) && v >= lim[0] && v <= lim[1]) || (whole && v !== Math.round(v))) { this.value = a[k]; toast('Enter a ' + (whole ? 'whole number' : 'value') + ' between ' + lim[0] + ' and ' + grp(lim[1]) + '.', 'warn'); return; }
        if (k === 'nS' && v > 0 && v < 3) { this.value = a[k]; toast('Use 0, or 3 or more stiffeners. The calculation spreads them evenly round the wall, which one or two cannot be.', 'warn', 6000); return; }
        if (k === 'G' && !gOk(a.E, v)) { this.value = a.G; toast('For a real material G lies between E/3 and E/2: here ' + trim(a.E / 3, 1) + ' to ' + trim(a.E / 2, 1) + ' GPa.', 'warn', 6000); return; }
        a[k] = v;
        if (k === 'E' && !gOk(v, a.G)) { a.G = gFor(v); $('in3G').value = a.G; toast('G is set to ' + a.G + ' GPa to go with this E.'); }
        if (k === 'fy') { save(); return; }   // the yield only sets when a stress gets its warning
        rebuilt();
      });
      $(q[0]).addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
    });
    $('sel3Mat').addEventListener('change', function () {
      var a = S.opts.g[ui.grp], was = matOf(a);
      if (this.value === 'own' && a.mat !== 'own') { a.E = was.E; a.G = was.G; a.rho = was.rho; a.fy = was.fy; }   // own values start from the material that was chosen
      a.mat = this.value === 'own' || has(MATS, this.value) ? this.value : 'steel'; syncSheet(); rebuilt();
    });
    $('sel3Strut').addEventListener('change', function () { S.opts.strut = this.value === 'bar' || this.value === 'off' ? this.value : 'beam'; rebuilt(); });
    $('b3Example').addEventListener('click', function () {
      ['cc', 'oc', 'pon'].forEach(function (k) { var a = S.opts.g[k]; a.t = EXAMPLE.t; a.nS = EXAMPLE.nS; a.aS = EXAMPLE.aS; a.nB = EXAMPLE.nB; a.tB = EXAMPLE.tB; });
      syncSheet(); rebuilt(); toast('Example layout set in every column and pontoon. Switch on Section in the View tools to look inside.', '', 6000);
    });
    $('sw3Rigid').addEventListener('change', function () { S.opts.rigid = this.checked; rebuilt(); });
    $('b3Reset').addEventListener('click', function () { S.opts = opts0(); syncSheet(); rebuilt(); toast('Starting values are back.'); });
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(stage);
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)'), f = function () { palette(); draw(); };
      if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
    }
  }
  function resize() {
    if (!ui.on) return;
    var r = stage.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height); if (w < 2 || h < 2) return;
    var dpr = window.devicePixelRatio || 1, d = clamp(Math.sqrt(MAXPIX / (w * h)), 0.75, clamp(dpr, 1, 2)), o = clamp(dpr, 1, 3);
    if (w === cw && h === ch && d === rd && o === os && img) return;
    /* a turned phone or a new window size fits the model again, unless the view was zoomed or moved by hand */
    var refit = !cam.fitted || (cam.auto && (Math.abs(w - cw) > 40 || Math.abs(h - ch) > 80));
    if (cw && !refit) { cam.ox += (w - cw) / 2; cam.oy += (h - ch) / 2; }
    cw = w; ch = h; rd = d; os = o; ov.width = Math.max(1, Math.round(cw * os)); ov.height = Math.max(1, Math.round(ch * os));
    sizes();
    if (refit) fitView();
    drawNow();   // a canvas is wiped when its size changes, so draw at once
  }
  /* the next step after the floater is picked from a menu: which case to start with */
  function askCase() { if (!ui.on) return; syncSheet(); syncWater(); $('m3Ask').hidden = false; openSheet('model3'); }   // Parameters, at the ready-made cases, which come first in it
  function open() {
    if (window.FEMSketchS && window.FEMSketchS.ui.on) window.FEMSketchS.close();
    if (ui.on) return;
    ui.on = true; $('app').classList.add('m3d'); window.FEMSketch.x.places();
    var b = document.querySelector('#top .brand'); if (b) { brand0 = b.textContent; b.textContent = NAME3; }
    S.open = true; save(); sync(); resize(); draw();
    resizeSoon(); setTimeout(resize, 60); setTimeout(resize, 400);
  }
  /* the picture at its sharpness at rest (rd), or at half of it while the model is moved by hand */
  function sizes() {
    var w = Math.max(1, Math.round(cw * rd)), h = Math.max(1, Math.round(ch * rd));
    rs = soft ? Math.min(rd, Math.max(rd / 2, 0.5)) : rd; bw = Math.max(1, Math.round(cw * rs)); bh = Math.max(1, Math.round(ch * rs));
    cv.width = bw; cv.height = bh;
    var pic = PIC.size(rctx, w, h, bw, bh); img = pic.img; zb = pic.zb; idb = pic.idb;
  }
  /* the view was turned, moved or pinched: the first time, the picture goes to half size, which is drawn at once since the canvas is wiped */
  function moving() { if (soft || !img) { draw(); return; } soft = true; sizes(); drawNow(); }
  /* the moving stopped: the picture is sharp again, and fresh for the next tap */
  function still() { if (soft) { soft = false; sizes(); drawNow(); } }
  /* a closed screen gives its pictures back to the phone; opening it again makes new ones */
  function rest() { soft = false; FLY = null; img = zb = idb = null; PIC.free(); cv.width = cv.height = ov.width = ov.height = 1; }
  function close() {
    if (!ui.on) return;
    if (ui.look) { lookBack(); setClip(); }
    hideToast(); closeSheets();
    ui.on = false; $('app').classList.remove('m3d'); window.FEMSketch.x.places(); rest();
    var b = document.querySelector('#top .brand'); if (b && brand0) b.textContent = brand0;
    S.open = false; save();
    try { if (/^#floater/i.test(location.hash || '') && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* the link keeps its ending */ }
    try { window.dispatchEvent(new Event('resize')); } catch (e2) { /* the 2D app sizes itself on the next resize */ }
    try { if (window.FEMSketch && window.FEMSketch.resume) window.FEMSketch.resume(); } catch (e3) { /* a playing 2D mode starts again on its next tap */ }
  }
  function init() {
    palette(); load(); mount(); remodel(); bind(); sync();
    try { calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { calm = false; }
    if (S.open || /^#floater/i.test(location.hash || '')) open();
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { if (window.console) console.error(err); }
  window.FEMSketch3D = { state: function () { return S; }, ui: ui, cam: cam, open: open, close: close, askCase: askCase, solve: solve, setMode: setMode, tap: tap, fit: fitView, draw: frame, runModes: runModes,
    model: function () { return M; }, skin: function () { return SK; }, pin: function () { return ui.pin && ui.pinBox ? Object.assign({ spot: pinSpot(), box: ui.pinBox }, ui.pin) : null; }, scale: scaleOf, setClip: function (c) { for (var k in c) if (has(S.clip, k)) S.clip[k] = c[k]; setClip(); sync(); }, clipValues: function () { return C; }, box: function () { return BB; }, MATS: MATS, EXAMPLE: EXAMPLE, screen: function (v) { return [sx(v), sy(v)]; }, buffers: function () { return { img: img, idb: idb, zb: zb, bw: bw, bh: bh, rs: rs }; }, FEM3: FEM3, tints: function () { return T; } };
})();
